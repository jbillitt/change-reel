//! Skin, cloth and hair pictures, loaded from the people folder into two texture arrays.
use std::{collections::HashMap, error::Error, fs, io::Cursor};
use wgpu::{util::DeviceExt, *};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

/// Layers of one size, numbered from 1 so 0 can mean "no picture".
pub struct Layers { size: u32, format: TextureFormat, names: HashMap<String, u32>, data: Vec<Vec<u8>> }

fn load(name: &str, size: u32) -> Result<Vec<u8>> {
    if name.contains("..") || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-/".contains(&b)) { return Err(format!("bad picture name {name}").into()); }
    let path = crate::people::folder().join(format!("{name}.webp"));
    let bytes = fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut image = image_webp::WebPDecoder::new(Cursor::new(bytes))?;
    let (w, h) = image.dimensions();
    let mut raw = vec![0; image.output_buffer_size().ok_or("oversized picture")?];
    image.read_image(&mut raw)?;
    let channels = if image.has_alpha() { 4 } else { 3 };
    if w != h || !w.is_power_of_two() { return Err(format!("{name}: pictures are square powers of two").into()); }
    // Smaller pictures are enlarged by repetition, so one array holds them all.
    let (w, size) = (w as usize, size as usize);
    if w > size { return Err(format!("{name}: larger than {size}").into()); }
    let k = size / w;
    let mut out = vec![255u8; size * size * 4];
    for (i, px) in out.chunks_exact_mut(4).enumerate() {
        let at = channels * ((i / size / k) * w + (i % size) / k);
        px[..channels].copy_from_slice(&raw[at..at + channels]);
    }
    Ok(out)
}

/// Half-size steps. Colour is weighted by cover, so hair does not fade to its background.
fn mips(top: Vec<u8>, size: u32) -> Vec<u8> {
    let (mut out, mut last, mut n) = (top.clone(), top, size as usize);
    while n > 1 {
        let half = n / 2;
        let mut next = vec![0u8; half * half * 4];
        for y in 0..half {
            for x in 0..half {
                let (mut sum, mut cover) = ([0u32; 3], 0u32);
                for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                    let p = &last[4 * ((2 * y + dy) * n + 2 * x + dx)..][..4];
                    let a = p[3] as u32 + 1;
                    for k in 0..3 { sum[k] += p[k] as u32 * a; }
                    cover += a;
                }
                let q = &mut next[4 * (y * half + x)..][..4];
                for k in 0..3 { q[k] = (sum[k] / cover) as u8; }
                q[3] = ((cover - 4) / 4).min(255) as u8;
            }
        }
        out.extend_from_slice(&next);
        last = next;
        n = half;
    }
    out
}

impl Layers {
    pub fn new(size: u32, format: TextureFormat) -> Self { Self { size, format, names: HashMap::new(), data: vec![] } }
    pub fn layer(&mut self, name: &str) -> f32 {
        let next = self.names.len() as u32 + 1;
        *self.names.entry(name.into()).or_insert(next) as f32
    }
    pub fn get(&self, name: &str) -> f32 { self.names.get(name).map_or(0.0, |&n| n as f32) }
    pub fn upload(&mut self, device: &Device, queue: &Queue) -> Result<TextureView> {
        let mut names: Vec<(&String, &u32)> = self.names.iter().collect();
        names.sort_by_key(|n| n.1);
        let size = if names.is_empty() { 1 } else { self.size };
        // Decoding is most of a world's start-up, and each picture is independent.
        self.data = std::thread::scope(|s| {
            let jobs: Vec<_> = names.iter().map(|(name, _)| s.spawn(move || load(name, size).map(|p| mips(p, size)).map_err(|e| e.to_string()))).collect();
            jobs.into_iter().map(|j| j.join().map_err(|_| "picture loader stopped".to_string())?).collect::<std::result::Result<Vec<_>, String>>()
        })?;
        if self.data.is_empty() { self.data.push(vec![255; 4]); }
        let texture = device.create_texture_with_data(queue, &TextureDescriptor {
            label: Some("pictures"),
            size: Extent3d { width: size, height: size, depth_or_array_layers: self.data.len() as u32 },
            mip_level_count: size.ilog2() + 1, sample_count: 1, dimension: TextureDimension::D2, format: self.format,
            usage: TextureUsages::TEXTURE_BINDING, view_formats: &[],
        }, util::TextureDataOrder::LayerMajor, &std::mem::take(&mut self.data).concat());
        Ok(texture.create_view(&TextureViewDescriptor { dimension: Some(TextureViewDimension::D2Array), ..Default::default() }))
    }
}
