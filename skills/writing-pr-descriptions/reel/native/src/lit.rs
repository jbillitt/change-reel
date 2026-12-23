use crate::troupe::{Muster, Troupe, View, CELLS, DETAILS};
use std::sync::{mpsc, Arc, Mutex};
use std::{error::Error, ops::Range};
use wgpu::{util::DeviceExt, *};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const HDR: TextureFormat = TextureFormat::Rgba16Float;
const DISPLAY: TextureFormat = TextureFormat::Rgba8UnormSrgb;
const DEPTH: TextureFormat = TextureFormat::Depth32Float;
const MSAA: u32 = 4;
/// Object block in lit.wgsl: model, tint, surface, emission, crowd, crowd look, crowd motion, pictures and dye.
const OBJECT_FLOATS: usize = 48;
const OBJECT_BYTES: u64 = OBJECT_FLOATS as u64 * 4;
/// A crowd draw sets the top bit of instance_index: 11 bits name the object, 20 bits the member.
const CROWD: u32 = 1 << 31;
const CROWD_MEMBERS: u32 = 1 << 20;
const CROWD_OBJECTS: usize = 1 << 11;

#[derive(serde::Deserialize)]
pub struct Mesh {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub color: [f32; 3],
    pub metalness: f32,
    pub roughness: f32,
    pub clearcoat: f32,
    pub opacity: f32,
    pub wood: f32,
    #[serde(default)]
    pub finish: u8,
    /// Casts no shadow: a ceiling, or a wall that steps aside for the camera, must not put the key light out.
    #[serde(default)]
    pub ghost: bool,
    /// Reuse an earlier mesh's triangles, so a crowd of one shape costs one upload.
    #[serde(default)]
    pub of: Option<usize>,
    /// A fixed model matrix: scenery that never moves, so samples carry only what does.
    #[serde(default)]
    pub model: Option<[f32; 16]>,
    /// Draw this shape many times, each member placed and varied on the GPU.
    #[serde(default)]
    pub crowd: Option<Crowd>,
    /// A surface of one of the world's people: built and posed by people.rs.
    #[serde(default)]
    pub figure: Option<crate::people::Part>,
    /// Pictures from the people folder: colour, and relief as a normal map.
    #[serde(default)]
    pub picture: Option<String>,
    #[serde(default)]
    pub relief: Option<String>,
    /// The picture's alpha cuts the shape out (hair, lashes, brows).
    #[serde(default)]
    pub cutout: bool,
    /// The picture's own average colour, and how far the mesh colour replaces it (0 keeps the picture).
    #[serde(default)]
    pub dye: [f32; 4],
    /// Round the edges of a box this much, in its own metres.
    #[serde(default)]
    pub bevel: f32,
    /// A rigid thing a crowd carries: its triangles in each of the crowd's three poses, as model matrices.
    #[serde(default)]
    pub poses: Vec<[f32; 16]>,
}

/// The people of one world and the proportions of the rig that moves them.
#[derive(serde::Deserialize)]
pub struct Cast {
    pub actors: Vec<crate::people::Actor>,
    pub rig: crate::people::Rig,
    /// People a crowd is made of: each stands still in three poses (waiting, then two to move between).
    #[serde(default)]
    pub extras: Vec<Extra>,
}

#[derive(serde::Deserialize)]
pub struct Extra {
    #[serde(flatten)]
    pub actor: crate::people::Actor,
    pub poses: Vec<crate::people::Pose>,
}

/// One draw call for up to a million members: the shader lays them out from these numbers.
#[derive(serde::Deserialize, Clone, Copy)]
#[serde(default)]
pub struct Crowd {
    pub count: u32,
    /// 0 field (a sunflower spiral from the centre), 1 stands, 2 stream, 3 cloud, 4 heap.
    pub layout: u8,
    pub spacing: f32,
    /// Columns of the stands or lanes of the stream.
    pub extent: f32,
    /// Length of the stream.
    pub length: f32,
    pub seed: f32,
    pub variation: f32,
    pub bob: f32,
    pub speed: f32,
    /// Every `of`th member is this figure, from the `which`th; 0 when all are.
    pub of: u32,
    pub which: u32,
    /// How far apart the vertices of a figure may be, in metres.
    pub cell: f32,
    /// How fast an excited member moves between its two poses.
    pub pace: f32,
    /// Members dress each in their own colours.
    pub mixed: bool,
}

impl Default for Crowd {
    fn default() -> Self {
        Self { count: 0, layout: 0, spacing: 1.0, extent: 1.0, length: 20.0, seed: 0.0, variation: 0.5, bob: 0.0, speed: 1.0, of: 0, which: 0, cell: 0.05, pace: 9.0, mixed: false }
    }
}

#[derive(serde::Deserialize)]
pub struct Sample {
    pub camera: [f32; 16],
    pub eye: [f32; 3],
    pub models: Vec<[f32; 16]>,
    pub glow: Vec<f32>,
    #[serde(default)]
    pub light: Light,
    /// Crowd mesh, its clock in seconds, how many members are shown and how high they bounce.
    #[serde(default)]
    pub crowds: Vec<(usize, f32, f32, f32)>,
    /// One pose for each person in the world.
    #[serde(default)]
    pub people: Vec<crate::people::Pose>,
}

/// The set's lighting and the film's grade, per sample so a world can animate them.
/// The defaults reproduce the original studio table.
#[derive(serde::Deserialize, Clone)]
#[serde(default)]
pub struct Light {
    pub key: [f32; 3],
    pub key_color: [f32; 3],
    pub rim: [f32; 3],
    pub rim_color: [f32; 3],
    pub ground: [f32; 3],
    pub above: [f32; 3],
    pub zenith: [f32; 3],
    pub horizon: [f32; 3],
    pub fog: [f32; 2],
    pub sun: f32,
    pub stars: f32,
    pub studio: f32,
    pub sky_reflect: f32,
    pub exposure: f32,
    pub shadow: [f32; 4],
    pub bloom: f32,
    pub warmth: f32,
    pub contrast: f32,
    pub saturation: f32,
    pub vignette: f32,
    pub grain: f32,
    pub seed: f32,
    pub bars: f32,
    /// Up to four practical lights: position, range, then linear colour times intensity.
    pub lamps: Vec<[f32; 7]>,
    /// A drawn look over the lit picture; all zero is plain film.
    pub outline: f32,
    pub cel: f32,
    pub palette: f32,
    pub paper: f32,
    /// Display-space (sRGB) colours: the outline ink and the palette's dark, middle and light stops.
    pub ink: [f32; 3],
    pub shade: [f32; 3],
    pub mid: [f32; 3],
    pub highlight: [f32; 3],
    pub tilt: f32,
    pub scanlines: f32,
    pub ruled: f32,
    pub halftone: f32,
    pub misregister: f32,
    /// Ambient occlusion strength; zero skips its depth prepass.
    pub occlusion: f32,
    /// The rim is a kicker behind the subject: keep its highlight off floors and table tops.
    pub kicker: f32,
    /// Dust in the air that shows the key light as shafts; zero skips the march.
    pub haze: f32,
    /// Cloud cover, 0 to 1.
    pub clouds: f32,
    /// Distance to the focal plane, and the lens strength in pixels per unit of 1/distance; zero is a pinhole.
    pub focus: f32,
    pub lens: f32,
}

impl Default for Light {
    fn default() -> Self {
        Self {
            key: [-0.48, 0.64, 0.6],
            key_color: [1.38, 0.97, 0.62],
            rim: [7.0, 3.0, -4.0],
            rim_color: [0.24, 0.44, 0.64],
            // sRGB, as authored; the original linear 0.08/0.33/0.012 tones.
            ground: [0.3133, 0.2321, 0.1756],
            above: [0.6097, 0.5749, 0.5371],
            zenith: [0.1121, 0.0861, 0.0702],
            horizon: [0.1121, 0.0861, 0.0702],
            fog: [13.0, 24.0],
            sun: 0.0,
            stars: 0.0,
            studio: 1.0,
            sky_reflect: 0.0,
            exposure: 1.0,
            shadow: [0.0, 0.0, 0.0, 7.0],
            bloom: 0.0,
            warmth: 0.0,
            contrast: 0.0,
            saturation: 1.0,
            vignette: 0.56,
            grain: 0.0,
            seed: 0.0,
            bars: 0.0,
            lamps: vec![],
            outline: 0.0,
            cel: 0.0,
            palette: 0.0,
            paper: 0.0,
            ink: [0.08, 0.08, 0.09],
            shade: [0.0; 3],
            mid: [0.5; 3],
            highlight: [1.0; 3],
            tilt: 0.0,
            scanlines: 0.0,
            ruled: 0.0,
            halftone: 0.0,
            misregister: 0.0,
            occlusion: 0.0,
            kicker: 0.0,
            clouds: 0.0,
            focus: 0.0,
            lens: 0.0,
            haze: 0.0,
        }
    }
}

const CAMERA_FLOATS: usize = 140;

fn invert(m: &[f32; 16]) -> [f32; 16] {
    let mut inv = [0.0f32; 16];
    inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15]
        + m[9] * m[7] * m[14]
        + m[13] * m[6] * m[11]
        - m[13] * m[7] * m[10];
    inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15]
        - m[8] * m[7] * m[14]
        - m[12] * m[6] * m[11]
        + m[12] * m[7] * m[10];
    inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15]
        + m[8] * m[7] * m[13]
        + m[12] * m[5] * m[11]
        - m[12] * m[7] * m[9];
    inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14]
        - m[8] * m[6] * m[13]
        - m[12] * m[5] * m[10]
        + m[12] * m[6] * m[9];
    inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15]
        - m[9] * m[3] * m[14]
        - m[13] * m[2] * m[11]
        + m[13] * m[3] * m[10];
    inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15]
        + m[8] * m[3] * m[14]
        + m[12] * m[2] * m[11]
        - m[12] * m[3] * m[10];
    inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15]
        - m[8] * m[3] * m[13]
        - m[12] * m[1] * m[11]
        + m[12] * m[3] * m[9];
    inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14]
        + m[8] * m[2] * m[13]
        + m[12] * m[1] * m[10]
        - m[12] * m[2] * m[9];
    inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15]
        + m[5] * m[3] * m[14]
        + m[13] * m[2] * m[7]
        - m[13] * m[3] * m[6];
    inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15]
        - m[4] * m[3] * m[14]
        - m[12] * m[2] * m[7]
        + m[12] * m[3] * m[6];
    inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15]
        + m[4] * m[3] * m[13]
        + m[12] * m[1] * m[7]
        - m[12] * m[3] * m[5];
    inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14]
        - m[4] * m[2] * m[13]
        - m[12] * m[1] * m[6]
        + m[12] * m[2] * m[5];
    inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11]
        - m[5] * m[3] * m[10]
        - m[9] * m[2] * m[7]
        + m[9] * m[3] * m[6];
    inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11]
        + m[4] * m[3] * m[10]
        + m[8] * m[2] * m[7]
        - m[8] * m[3] * m[6];
    inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11]
        - m[4] * m[3] * m[9]
        - m[8] * m[1] * m[7]
        + m[8] * m[3] * m[5];
    inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10]
        + m[4] * m[2] * m[9]
        + m[8] * m[1] * m[6]
        - m[8] * m[2] * m[5];
    let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
    let k = if det.abs() > 1e-20 { 1.0 / det } else { 0.0 };
    inv.map(|v| v * k)
}

fn linear(c: [f32; 3]) -> [f32; 3] {
    c.map(|c| {
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    })
}

/// The Camera uniform of lit.wgsl, in its field order.
fn camera_block(sample: &Sample, weight: f32, size: Extent3d) -> [f32; CAMERA_FLOATS] {
    let l = &sample.light;
    let mut c = [0.0f32; CAMERA_FLOATS];
    c[..16].copy_from_slice(&sample.camera);
    c[16..32].copy_from_slice(&invert(&sample.camera));
    let mut put = |at: usize, v: [f32; 3], w: f32| {
        c[at..at + 3].copy_from_slice(&v);
        c[at + 3] = w;
    };
    let norm = |v: [f32; 3]| {
        let n = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-6);
        v.map(|x| x / n)
    };
    put(32, sample.eye, weight);
    put(36, norm(l.key), l.shadow[3]);
    put(40, l.key_color, l.exposure);
    put(44, norm(l.rim), l.studio);
    put(48, l.rim_color, l.sky_reflect);
    put(52, linear(l.ground), l.sun);
    put(56, linear(l.above), l.stars);
    put(60, linear(l.zenith), l.fog[0]);
    put(64, linear(l.horizon), l.fog[1]);
    put(68, [l.shadow[0], l.shadow[1], l.shadow[2]], l.bloom);
    put(72, [l.warmth, l.contrast, l.saturation], l.vignette);
    put(76, [l.grain, l.seed, l.bars], l.lamps.len().min(4) as f32);
    put(
        80,
        [size.width as f32, size.height as f32, l.kicker.clamp(0.0, 1.0)],
        l.occlusion.clamp(0.0, 2.0),
    );
    for (i, lamp) in l.lamps.iter().take(4).enumerate() {
        put(84 + i * 8, [lamp[0], lamp[1], lamp[2]], lamp[3]);
        put(88 + i * 8, [lamp[4], lamp[5], lamp[6]], 0.0);
    }
    drop(put);
    c[91] = l.clouds.clamp(0.0, 1.0);
    let mut put = |at: usize, v: [f32; 3], w: f32| {
        c[at..at + 3].copy_from_slice(&v);
        c[at + 3] = w;
    };
    put(116, [l.outline, l.cel, l.palette], l.paper);
    put(120, l.ink, l.tilt);
    put(124, l.shade, l.haze.clamp(0.0, 2.0));
    put(128, l.mid, l.focus.max(0.0));
    put(132, l.highlight, l.lens.max(0.0));
    put(136, [l.scanlines, l.ruled, l.halftone], l.misregister);
    c
}

#[derive(Clone)]
struct Draw {
    vertices: Range<u32>,
    /// A crowd of people: which troupe, and its triangles at each detail.
    troupe: Option<(usize, [Range<u32>; DETAILS])>,
    /// Set for a figure: its triangles, by index into the shared vertices.
    index: Option<Range<u32>>,
    instances: Range<u32>,
    center: [f32; 3],
}

impl Draw {
    fn vertex(&self) -> u32 { self.vertices.start }
}

/// The compute pass that poses people, and what it reads.
struct Posing {
    wardrobe: crate::people::Wardrobe,
    /// How many of them move; the rest are extras, already posed.
    live: usize,
    pipeline: ComputePipeline,
    group: BindGroup,
    groups: u32,
    palette: Buffer,
    face: Buffer,
}

struct Stage {
    pipeline: RenderPipeline,
    group: BindGroup,
}

impl Stage {
    fn bind<'a>(&'a self, pass: &mut RenderPass<'a>) {
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.group, &[]);
    }
}

struct Gpu { device: Arc<Device>, queue: Arc<Queue> }

/// One device for the whole film, so its worlds can share pictures.
fn gpu() -> Result<&'static Gpu> {
    static GPU: std::sync::OnceLock<std::result::Result<Gpu, String>> = std::sync::OnceLock::new();
    GPU.get_or_init(|| {
        let adapter = pollster::block_on(Instance::default().request_adapter(&RequestAdapterOptions {
            power_preference: PowerPreference::HighPerformance,
            ..Default::default()
        }))
        .ok_or("no WebGPU adapter available")?;
        let (device, queue) = pollster::block_on(adapter.request_device(&DeviceDescriptor::default(), None)).map_err(|e| e.to_string())?;
        Ok(Gpu { device: Arc::new(device), queue: Arc::new(queue) })
    }).as_ref().map_err(|e| e.clone().into())
}

pub struct Library { skins: crate::textures::Layers, cloths: crate::textures::Layers, views: [TextureView; 2] }

pub struct Renderer {
    device: Arc<Device>,
    queue: Arc<Queue>,
    size: Extent3d,
    pitch: u32,
    output: Texture,
    /// Readback buffers not in flight: a frame takes one, and its worker returns it after copying out.
    spare: Arc<Mutex<Vec<Buffer>>>,
    bytes: u64,
    shadow: TextureView,
    color: TextureView,
    depth: TextureView,
    resolved: TextureView,
    exposure: TextureView,
    /// Ambient occlusion: a half-size single-sample depth prepass, then the pass that reads it.
    prepass: TextureView,
    cavity: TextureView,
    occlude: Stage,
    sky: Stage,
    glass: Stage,
    accumulate: Stage,
    /// The exposed frame after the lens blur, which bloom and the display read.
    soft: TextureView,
    defocus: Stage,
    display: Stage,
    /// The bloom pyramid: half, quarter ... resolution levels, and the passes that fill them in order.
    levels: Vec<TextureView>,
    bloom: Vec<Glow>,
    vertices: Buffer,
    /// Picture coordinates and vertex paint, which never move.
    looks: Buffer,
    index: Buffer,
    posing: Option<Posing>,
    camera: Buffer,
    objects: Buffer,
    /// Every sample's camera and objects, uploaded once per frame and copied in before each sample's passes.
    upload: Buffer,
    /// The solid draw lists never change: recorded once, replayed every pass (shadow, then main).
    bundles: [RenderBundle; 3],
    /// The same passes for crowds of people, solid and cut out: who is drawn changes with every sample.
    people: [[Stage; 2]; 3],
    troupes: Vec<Troupe>,
    crowded: Vec<(u32, bool)>,
    musters: Vec<Muster>,
    roll: Buffer,
    data: Vec<[f32; OBJECT_FLOATS]>,
    draws: Vec<Draw>,
    transparent: Vec<u32>,
    moving: Vec<usize>,
}

impl Renderer {
    /// The pictures every world of a film uses, decoded and sent to the GPU once.
    pub fn library<'a>(meshes: impl Iterator<Item = &'a Mesh>) -> Result<Library> {
        let gpu = gpu()?;
        let mut skins = crate::textures::Layers::new(2048, TextureFormat::Rgba8UnormSrgb);
        let mut cloths = crate::textures::Layers::new(1024, TextureFormat::Rgba8Unorm);
        for m in meshes {
            if let Some(name) = &m.picture { if m.finish == 12 { skins.layer(name) } else { cloths.layer(name) }; }
            if let Some(name) = &m.relief { cloths.layer(name); }
        }
        let (a, b) = (skins.upload(&gpu.device, &gpu.queue)?, cloths.upload(&gpu.device, &gpu.queue)?);
        Ok(Library { skins, cloths, views: [a, b] })
    }

    pub fn new(width: u32, height: u32, meshes: Vec<Mesh>, cast: Option<Cast>, library: &Library) -> Result<Self> {
        let Gpu { device, queue } = gpu()?;
        let limits = device.limits();
        if width == 0 || height == 0 || width.max(height) > limits.max_texture_dimension_2d {
            return Err("invalid film dimensions".into());
        }
        let pitch = (width * 4).next_multiple_of(COPY_BYTES_PER_ROW_ALIGNMENT);
        let bytes = u64::from(pitch) * u64::from(height);
        if bytes > limits.max_buffer_size
            || meshes.len() > limits.max_storage_buffer_binding_size as usize / OBJECT_BYTES as usize
        {
            return Err("film exceeds GPU buffer limits".into());
        }

        let mut vertices = Vec::new();
        let mut data: Vec<[f32; OBJECT_FLOATS]> = Vec::new();
        let mut draws: Vec<Draw> = Vec::new();
        let mut solid = Vec::new();
        let mut casting = Vec::new();
        let mut transparent = Vec::new();
        let mut moving = Vec::new();
        let mut cutout = Vec::new();
        let (mut troupes, mut listed, mut crowded): (Vec<Troupe>, usize, Vec<(u32, bool)>) = (Vec::new(), 0, Vec::new());
        let mut looks: Vec<[u16; 4]> = Vec::new();
        let mut index: Vec<u32> = Vec::new();
        let mut rest: Vec<crate::people::Rest> = Vec::new();
        let mut shifts: Vec<crate::people::Shift> = Vec::new();
        let (mut live, mut stills) = (0, Vec::new());
        let wardrobe = match cast {
            Some(c) if !c.actors.is_empty() || !c.extras.is_empty() => {
                live = c.actors.len();
                let mut actors = c.actors;
                for e in c.extras {
                    if e.poses.len() != 3 { return Err("an extra stands in three poses".into()); }
                    actors.push(e.actor);
                    stills.push(e.poses);
                }
                Some(crate::people::Wardrobe::open(actors, c.rig)?)
            }
            _ => None,
        };
        // Where a crowd's vertices go in its second and third poses.
        let mut acts: Vec<[f32; 4]> = Vec::new();
        for (i, mesh) in meshes.into_iter().enumerate() {
            let shared = match mesh.of {
                Some(j) if j < i && mesh.positions.is_empty() => {
                    Some((draws[j].vertices.clone(), draws[j].center))
                }
                Some(_) => {
                    return Err(format!(
                        "mesh {i}: of must name an earlier mesh and carry no triangles"
                    )
                    .into())
                }
                None => None,
            };
            if mesh.positions.len() % 9 != 0 || mesh.positions.len() != mesh.normals.len() {
                return Err(format!("mesh {i}: expected complete triangles with normals").into());
            }
            let start = vertices.len() / 6;
            let mut acting = 0.0;
            let mut act = |thin: &crate::people::Thin, vertices: &mut Vec<f32>, looks: &mut Vec<[u16; 4]>| {
                let from = vertices.len() / 6;
                acting = acts.len() as f32 - 2.0 * from as f32;
                for (k, (p, n)) in thin.acts[0].iter().enumerate() {
                    vertices.extend_from_slice(p);
                    vertices.extend_from_slice(n);
                    for a in &thin.acts[1..3] {
                        let (p, n) = a[k];
                        let small = n.map(|v| ((v * 127.0).round() as i32 & 0xff) as u32);
                        acts.push([p[0], p[1], p[2], f32::from_bits(small[0] | small[1] << 8 | small[2] << 16)]);
                    }
                }
                looks.extend(thin.uv.iter().zip(&thin.scalp).map(|(uv, s)| [uv[0], uv[1], (s * 255.0) as u16, 0]));
                from as u32..(vertices.len() / 6) as u32
            };
            let mut details: Vec<Range<u32>> = vec![];
            let mut low = [f32::INFINITY; 3];
            let mut high = [f32::NEG_INFINITY; 3];
            let rigid = mesh.poses.len() == 3;
            if rigid {
                let v3 = |v: &[f32]| [v[0], v[1], v[2]];
                let stood: Vec<Vec<([f32; 3], [f32; 3])>> = mesh.poses.iter().map(|m| mesh.positions.chunks_exact(3).zip(mesh.normals.chunks_exact(3)).map(|(p, n)| {
                    (std::array::from_fn(|r| m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]), std::array::from_fn(|r| {
                        let size = |c: usize| (m[c] * m[c] + m[c + 1] * m[c + 1] + m[c + 2] * m[c + 2]).max(1e-12);
                        m[r] * n[0] / size(0) + m[4 + r] * n[1] / size(4) + m[8 + r] * n[2] / size(8)
                    }))
                }).collect()).collect();
                let rest: Vec<[f32; 3]> = stood[0].iter().map(|p| p.0).collect();
                let index: Vec<u32> = (0..rest.len() as u32).collect();
                let extent = (0..3).map(|k| rest.iter().fold((f32::MAX, f32::MIN), |(a, b), p| (a.min(v3(p)[k]), b.max(p[k])))).fold(0.0f32, |a, (l, h)| a.max(h - l));
                // Thinning would eat something slight, such as a pole.
                for cell in CELLS.map(|k| k * mesh.crowd.map_or(0.05, |c| c.cell) * 0.5) {
                    let fine = if rest.len() < 200 { 1e-4 } else { cell.min(extent * 0.12) };
                    details.push(act(&crate::people::thin(&rest, &stood, &vec![[0, 0]; rest.len()], &[], &index, |_| fine), &mut vertices, &mut looks));
                }
            }
            for (p, n) in mesh.positions[..if rigid { 0 } else { mesh.positions.len() }]
                .chunks_exact(3)
                .zip(mesh.normals.chunks_exact(3))
            {
                for k in 0..3 {
                    low[k] = low[k].min(p[k]);
                    high[k] = high[k].max(p[k]);
                }
                vertices.extend_from_slice(p);
                vertices.extend_from_slice(n);
            }
            if !rigid { looks.resize(vertices.len() / 6, [0, 0, u16::MAX, u16::MAX]); }
            let mut triangles = None;
            if let (Some(part), Some(c)) = (&mesh.figure, &mesh.crowd) {
                let wardrobe = wardrobe.as_ref().ok_or_else(|| format!("mesh {i}: a figure needs a cast"))?;
                let poses = part.who.checked_sub(live).and_then(|k| stills.get(k)).ok_or_else(|| format!("mesh {i}: a crowd is made of extras"))?;
                for t in wardrobe.still(part, poses, &CELLS.map(|k| k * c.cell))? { details.push(act(&t, &mut vertices, &mut looks)); }
                (low, high) = ([0.0; 3], [0.0; 3]);
            } else if let Some(part) = &mesh.figure {
                let wardrobe = wardrobe.as_ref().ok_or_else(|| format!("mesh {i}: a figure needs a cast"))?;
                let mut s = wardrobe.surface(part, part.who as u32)?;
                let (vertex, shift) = (start as u32, shifts.len() as u32);
                for (k, v) in s.rest.iter_mut().enumerate() {
                    v.out = vertex + k as u32;
                    v.unit += shift;
                    vertices.extend_from_slice(&v.at);
                    vertices.extend_from_slice(&v.normal);
                }
                looks.extend(s.uv.iter().enumerate().map(|(k, uv)| {
                    let scalp = s.scalp.get(k).map_or(0, |v| (v * 255.0) as u16);
                    [uv[0], uv[1], scalp, 0]
                }));
                let from = index.len() as u32;
                index.append(&mut s.index);
                triangles = Some(from..index.len() as u32);
                rest.append(&mut s.rest);
                shifts.append(&mut s.shifts);
                (low, high) = ([0.0; 3], [0.0; 3]);
            }
            let end = vertices.len() / 6;
            let (range, center) = shared.unwrap_or((
                start as u32..end as u32,
                std::array::from_fn(|k| (low[k] + high[k]) * 0.5),
            ));
            let (start, end) = (range.start as usize, range.end as usize);
            let instances = match mesh.crowd {
                Some(c) if c.count == 0 || c.count > CROWD_MEMBERS => {
                    return Err(format!("mesh {i}: a crowd has 1 to {CROWD_MEMBERS} members").into())
                }
                Some(_) if i >= CROWD_OBJECTS => {
                    return Err(format!("mesh {i}: crowds must be among the first {CROWD_OBJECTS} meshes").into())
                }
                Some(c) => {
                    let base = CROWD | (i as u32) << 20;
                    base..base + if c.of > 0 { (c.count + c.of - 1 - c.which.min(c.of - 1)) / c.of } else { c.count }
                }
                None => i as u32..i as u32 + 1,
            };
            // Meshes of one figure follow each other and share its members.
            let mut troupe = None;
            if let (Some(c), Ok(details)) = (mesh.crowd, <[Range<u32>; DETAILS]>::try_from(details)) {
                if c.count as usize + listed > CROWD_MEMBERS as usize / 2 { return Err(format!("mesh {i}: too many people in one world").into()); }
                let same = |t: &Troupe| { let q = t.crowd; (q.count, q.of, q.which, q.seed.to_bits()) == (c.count, c.of, c.which, c.seed.to_bits()) };
                if !troupes.last().is_some_and(same) { listed += c.count.div_ceil(c.of.max(1)) as usize; troupes.push(Troupe { crowd: c, mesh: i, triangles: [0; DETAILS] }); }
                let last = troupes.len() - 1;
                for (n, d) in troupes[last].triangles.iter_mut().zip(&details) { *n += d.len() / 3; }
                troupe = Some((last, details));
            }
            let people = troupe.is_some();
            draws.push(Draw {
                troupe,
                vertices: range,
                index: triangles,
                instances,
                center,
            });
            // Object in lit.wgsl: column-major model, linear tint/alpha, surface, emission.
            let mut object = [0.0; OBJECT_FLOATS];
            for (dst, c) in object[16..19].iter_mut().zip(mesh.color) {
                *dst = if c <= 0.04045 {
                    c / 12.92
                } else {
                    ((c + 0.055) / 1.055).powf(2.4)
                };
            }
            object[19..24].copy_from_slice(&[
                mesh.opacity,
                mesh.metalness,
                mesh.roughness,
                mesh.clearcoat,
                mesh.wood,
            ]);
            object[25] = mesh.finish as f32;
            if let Some(c) = mesh.crowd {
                object[28..40].copy_from_slice(&[
                    c.count as f32, c.layout as f32, c.spacing, c.extent,
                    c.seed, c.variation, c.bob, c.speed,
                    0.0, c.count as f32, c.length, 1.0,
                ]);
            }
            if let Some(c) = mesh.crowd {
                object[26] = acting;
                object[27] = if c.of > 0 { (c.pace as u32 * 65536 + u32::from(c.mixed) * 32768 + c.of * 256 + c.which) as f32 } else { 0.0 };
            }
            if let Some(name) = &mesh.picture {
                object[40] = if mesh.finish == 12 { library.skins.get(name) } else { library.cloths.get(name) };
            }
            if let Some(name) = &mesh.relief { object[41] = library.cloths.get(name); }
            object[42] = f32::from(u8::from(mesh.cutout));
            object[43] = mesh.bevel;
            object[44..48].copy_from_slice(&mesh.dye);
            match mesh.model {
                Some(m) => object[..16].copy_from_slice(&m),
                None => moving.push(i),
            }
            data.push(object);
            if start != end && mesh.opacity > 0.0 {
                if people {
                    crowded.push((i as u32, mesh.cutout));
                } else if mesh.opacity < 1.0 {
                    transparent.push(i as u32);
                } else if mesh.cutout {
                    cutout.push(i as u32);
                } else {
                    solid.push(i as u32);
                    if !mesh.ghost { casting.push(i as u32); }
                }
            }
        }
        if vertices.len() as u64 * 4 > limits.max_buffer_size || vertices.is_empty() {
            return Err("empty or oversized film geometry".into());
        }
        let vertices = device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("position + normal"),
            contents: bytemuck::cast_slice(&vertices),
            usage: BufferUsages::VERTEX | BufferUsages::STORAGE,
        });
        let fixed = |contents: &[u8], usage| device.create_buffer_init(&util::BufferInitDescriptor { label: None, contents, usage });
        let looks = fixed(bytemuck::cast_slice(&looks), BufferUsages::VERTEX);
        if acts.is_empty() { acts.push([0.0; 4]); }
        let acts = fixed(bytemuck::cast_slice(&acts), BufferUsages::STORAGE);
        if index.is_empty() { index.push(0); }
        let index = fixed(bytemuck::cast_slice(&index), BufferUsages::INDEX);
        let [skins, cloths] = &library.views;
        let buffer = |size, usage| {
            device.create_buffer(&BufferDescriptor {
                label: None,
                size,
                usage,
                mapped_at_creation: false,
            })
        };
        let posing = match wardrobe {
            Some(wardrobe) if !rest.is_empty() => {
                use crate::people::{Shift, JOINTS, UNITS};
                if shifts.is_empty() { shifts.push(bytemuck::Zeroable::zeroed()); }
                let people = live as u64;
                let module = device.create_shader_module(include_wgsl!("skin.wgsl"));
                let constants = std::collections::HashMap::from([("JOINTS".to_string(), JOINTS as f64), ("UNITS".to_string(), UNITS as f64)]);
                let pipeline = device.create_compute_pipeline(&ComputePipelineDescriptor {
                    label: Some("pose"), layout: None, module: &module, entry_point: "main",
                    compilation_options: PipelineCompilationOptions { constants: &constants, ..Default::default() },
                });
                let palette = buffer(people * JOINTS as u64 * 48, BufferUsages::STORAGE | BufferUsages::COPY_DST);
                let face = buffer(people * UNITS as u64 * 4, BufferUsages::STORAGE | BufferUsages::COPY_DST);
                let groups = (rest.len() as u32).div_ceil(64);
                if groups > limits.max_compute_workgroups_per_dimension { return Err("too many people for one world".into()); }
                let rest = fixed(bytemuck::cast_slice(&rest), BufferUsages::STORAGE);
                let shifts = fixed(bytemuck::cast_slice::<Shift, u8>(&shifts), BufferUsages::STORAGE);
                let group = device.create_bind_group(&BindGroupDescriptor {
                    label: Some("pose"),
                    layout: &pipeline.get_bind_group_layout(0),
                    entries: &[&rest, &shifts, &palette, &face, &vertices].iter().enumerate()
                        .map(|(i, b)| BindGroupEntry { binding: i as u32, resource: b.as_entire_binding() }).collect::<Vec<_>>(),
                });
                Some(Posing { wardrobe, live, pipeline, group, groups, palette, face })
            }
            _ => None,
        };
        let camera = buffer(
            CAMERA_FLOATS as u64 * 4,
            BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        );
        let objects = buffer(
            data.len() as u64 * OBJECT_BYTES,
            BufferUsages::STORAGE | BufferUsages::COPY_DST,
        );
        let size = Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        };
        let texture = |size, format, sample_count, usage| {
            device.create_texture(&TextureDescriptor {
                label: None,
                size,
                mip_level_count: 1,
                sample_count,
                dimension: TextureDimension::D2,
                format,
                usage: TextureUsages::RENDER_ATTACHMENT | usage,
                view_formats: &[],
            })
        };
        let view = |texture: Texture| texture.create_view(&Default::default());
        let shadow = view(texture(
            Extent3d {
                width: 2048,
                height: 2048,
                ..size
            },
            DEPTH,
            1,
            TextureUsages::TEXTURE_BINDING,
        ));
        let color = view(texture(size, HDR, MSAA, TextureUsages::empty()));
        let depth = view(texture(size, DEPTH, MSAA, TextureUsages::empty()));
        let resolved = view(texture(size, HDR, 1, TextureUsages::TEXTURE_BINDING));
        let exposure = view(texture(size, HDR, 1, TextureUsages::TEXTURE_BINDING));
        let soft = view(texture(size, HDR, 1, TextureUsages::TEXTURE_BINDING));
        // Occlusion is soft, so half the size in each direction is enough and costs a quarter.
        let half = Extent3d {
            width: width.div_ceil(2),
            height: height.div_ceil(2),
            depth_or_array_layers: 1,
        };
        let prepass = view(texture(half, DEPTH, 1, TextureUsages::TEXTURE_BINDING));
        let cavity = view(texture(
            half,
            TextureFormat::Rg8Unorm,
            1,
            TextureUsages::TEXTURE_BINDING,
        ));
        let output = texture(size, DISPLAY, 1, TextureUsages::COPY_SRC);
        let sampler = device.create_sampler(&SamplerDescriptor {
            compare: Some(CompareFunction::LessEqual),
            min_filter: FilterMode::Linear,
            mag_filter: FilterMode::Linear,
            ..Default::default()
        });

        let shader = device.create_shader_module(include_wgsl!("lit.wgsl"));
        let mesh_layout = [VertexBufferLayout {
            array_stride: 24,
            step_mode: VertexStepMode::Vertex,
            attributes: &vertex_attr_array![0 => Float32x3, 1 => Float32x3],
        }, VertexBufferLayout {
            array_stride: 8,
            step_mode: VertexStepMode::Vertex,
            attributes: &vertex_attr_array![2 => Unorm16x2, 3 => Unorm8x4],
        }];
        let stage = |vs,
                     fs: Option<&str>,
                     buffers: &[VertexBufferLayout],
                     depth_write: Option<bool>,
                     count,
                     format,
                     blend,
                     entries: &[BindGroupEntry]| {
            let colour = [Some(ColorTargetState {
                format,
                blend,
                write_mask: ColorWrites::ALL,
            })];
            let targets: &[Option<ColorTargetState>] = if fs == Some("cut") { &[] } else { &colour };
            let pipeline = device.create_render_pipeline(&RenderPipelineDescriptor {
                label: fs,
                layout: None,
                vertex: VertexState {
                    module: &shader,
                    entry_point: vs,
                    buffers,
                    compilation_options: Default::default(),
                },
                primitive: PrimitiveState::default(),
                depth_stencil: depth_write.map(|depth_write_enabled| DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled,
                    depth_compare: CompareFunction::LessEqual,
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: MultisampleState {
                    count,
                    // Hair and lashes: a soft edge becomes a share of the pixel's samples.
                    alpha_to_coverage_enabled: fs == Some("shade_cut"),
                    ..Default::default()
                },
                fragment: fs.map(|entry_point| FragmentState {
                    module: &shader,
                    entry_point,
                    targets,
                    compilation_options: Default::default(),
                }),
                multiview: None,
            });
            let group = device.create_bind_group(&BindGroupDescriptor {
                label: fs,
                layout: &pipeline.get_bind_group_layout(0),
                entries,
            });
            Stage { pipeline, group }
        };
        let smooth = device.create_sampler(&SamplerDescriptor {
            min_filter: FilterMode::Linear,
            mag_filter: FilterMode::Linear,
            ..Default::default()
        });
        let trilinear = device.create_sampler(&SamplerDescriptor {
            address_mode_u: AddressMode::Repeat,
            address_mode_v: AddressMode::Repeat,
            min_filter: FilterMode::Linear,
            mag_filter: FilterMode::Linear,
            mipmap_filter: FilterMode::Linear,
            anisotropy_clamp: 8,
            ..Default::default()
        });
        let pictures = [
            BindGroupEntry { binding: 11, resource: BindingResource::TextureView(skins) },
            BindGroupEntry { binding: 12, resource: BindingResource::TextureView(cloths) },
            BindGroupEntry { binding: 13, resource: BindingResource::Sampler(&trilinear) },
        ];
        let acted = BindGroupEntry { binding: 14, resource: acts.as_entire_binding() };
        let roll = buffer(listed.max(1) as u64 * 8, BufferUsages::STORAGE | BufferUsages::COPY_DST);
        let named = BindGroupEntry { binding: 15, resource: roll.as_entire_binding() };
        let scene = [
            BindGroupEntry {
                binding: 0,
                resource: objects.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 1,
                resource: camera.as_entire_binding(),
            },
            BindGroupEntry {
                binding: 2,
                resource: BindingResource::TextureView(&shadow),
            },
            BindGroupEntry {
                binding: 3,
                resource: BindingResource::Sampler(&sampler),
            },
            BindGroupEntry {
                binding: 9,
                resource: BindingResource::TextureView(&cavity),
            },
            BindGroupEntry {
                binding: 5,
                resource: BindingResource::Sampler(&smooth),
            },
            pictures[0].clone(),
            pictures[1].clone(),
            pictures[2].clone(),
            acted.clone(),
            named.clone(),
        ];
        let placed = [scene[0].clone(), scene[1].clone(), acted.clone(), named.clone()];
        let cut_scene = [scene[0].clone(), acted.clone(), named.clone(), scene[1].clone(), pictures[1].clone(), pictures[2].clone()];
        let shadows_cut = stage("shadow_cut_vs", Some("cut"), &mesh_layout, Some(true), 1, HDR, None, &cut_scene);
        let depths_cut = stage("cut_vs", Some("cut"), &mesh_layout, Some(true), 1, HDR, None, &cut_scene);
        let opaque_cut = stage("vs", Some("shade_cut"), &mesh_layout, Some(true), MSAA, HDR, None, &scene);
        // The lit vertex stage with no fragment: depth only, at one sample.
        let depths = stage("vs", None, &mesh_layout, Some(true), 1, HDR, None, &placed);
        let occlude = stage(
            "screen",
            Some("occlude"),
            &[],
            None,
            1,
            TextureFormat::Rg8Unorm,
            None,
            &[
                scene[1].clone(),
                scene[2].clone(),
                scene[3].clone(),
                BindGroupEntry {
                    binding: 10,
                    resource: BindingResource::TextureView(&prepass),
                },
            ],
        );
        let shadows = stage(
            "shadow_vs",
            None,
            &mesh_layout,
            Some(true),
            1,
            HDR,
            None,
            &placed,
        );
        let opaque = stage(
            "vs",
            Some("shade"),
            &mesh_layout,
            Some(true),
            MSAA,
            HDR,
            None,
            &scene,
        );
        let sky = stage(
            "sky_vs",
            Some("sky"),
            &[],
            Some(false),
            MSAA,
            HDR,
            None,
            &scene[1..2],
        );
        let glass = stage(
            "vs",
            Some("shade"),
            &mesh_layout,
            Some(false),
            MSAA,
            HDR,
            Some(BlendState::ALPHA_BLENDING),
            &scene,
        );
        let add = BlendComponent {
            src_factor: BlendFactor::One,
            dst_factor: BlendFactor::One,
            operation: BlendOperation::Add,
        };
        let accumulate = stage(
            "screen",
            Some("accumulate"),
            &[],
            None,
            1,
            HDR,
            Some(BlendState {
                color: add,
                alpha: add,
            }),
            &[
                scene[1].clone(),
                scene[4].clone(),
                scene[5].clone(),
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(&resolved),
                },
            ],
        );
        let defocus = stage(
            "screen",
            Some("defocus"),
            &[],
            None,
            1,
            HDR,
            None,
            &[
                scene[1].clone(),
                BindGroupEntry { binding: 4, resource: BindingResource::TextureView(&exposure) },
                BindGroupEntry { binding: 5, resource: BindingResource::Sampler(&smooth) },
                BindGroupEntry { binding: 10, resource: BindingResource::TextureView(&prepass) },
            ],
        );
        // Six levels: the deepest is 1/64 of the frame, wide enough for a soft halo around a lamp.
        let levels: Vec<TextureView> = (1..=6)
            .map(|k| {
                view(texture(
                    Extent3d {
                        width: (width >> k).max(1),
                        height: (height >> k).max(1),
                        ..size
                    },
                    HDR,
                    1,
                    TextureUsages::TEXTURE_BINDING,
                ))
            })
            .collect();
        let reads = |pipeline: &RenderPipeline, source: &TextureView, with_camera: bool| {
            let mut entries = vec![
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(source),
                },
                BindGroupEntry {
                    binding: 5,
                    resource: BindingResource::Sampler(&smooth),
                },
            ];
            if with_camera {
                entries.push(scene[1].clone());
            }
            device.create_bind_group(&BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &entries,
            })
        };
        // Pipelines only: each bloom pass binds its own level, so groups are made per pass below.
        let screen = |fs: &str, blend| {
            device.create_render_pipeline(&RenderPipelineDescriptor {
                label: Some(fs),
                layout: None,
                vertex: VertexState {
                    module: &shader,
                    entry_point: "screen",
                    buffers: &[],
                    compilation_options: Default::default(),
                },
                primitive: PrimitiveState::default(),
                depth_stencil: None,
                multisample: MultisampleState::default(),
                fragment: Some(FragmentState {
                    module: &shader,
                    entry_point: fs,
                    targets: &[Some(ColorTargetState {
                        format: HDR,
                        blend,
                        write_mask: ColorWrites::ALL,
                    })],
                    compilation_options: Default::default(),
                }),
                multiview: None,
            })
        };
        let pipes = Arc::new([
            screen("bloom_bright", None),
            screen("bloom_down", None),
            screen(
                "bloom_up",
                Some(BlendState {
                    color: add,
                    alpha: add,
                }),
            ),
        ]);
        let mut bloom = vec![Glow {
            pipes: pipes.clone(),
            kind: 0,
            group: reads(&pipes[0], &soft, true),
            level: 0,
            load: false,
        }];
        for k in 1..levels.len() {
            bloom.push(Glow {
                pipes: pipes.clone(),
                kind: 1,
                group: reads(&pipes[1], &levels[k - 1], false),
                level: k,
                load: false,
            });
        }
        for k in (0..levels.len() - 1).rev() {
            bloom.push(Glow {
                pipes: pipes.clone(),
                kind: 2,
                group: reads(&pipes[2], &levels[k + 1], false),
                level: k,
                load: true,
            });
        }
        let display = stage(
            "screen",
            Some("display"),
            &[],
            None,
            1,
            DISPLAY,
            None,
            &[
                scene[1].clone(),
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(&soft),
                },
                BindGroupEntry {
                    binding: 5,
                    resource: BindingResource::Sampler(&smooth),
                },
                BindGroupEntry {
                    binding: 6,
                    resource: BindingResource::TextureView(&levels[0]),
                },
            ],
        );

        let bundle = |stage: &Stage, cut: &Stage, colors: &[Option<TextureFormat>], samples, solid: &Vec<u32>| {
            let mut b = device.create_render_bundle_encoder(&RenderBundleEncoderDescriptor {
                label: None,
                color_formats: colors,
                depth_stencil: Some(RenderBundleDepthStencil {
                    format: DEPTH,
                    depth_read_only: false,
                    stencil_read_only: true,
                }),
                sample_count: samples,
                multiview: None,
            });
            b.set_vertex_buffer(0, vertices.slice(..));
            b.set_vertex_buffer(1, looks.slice(..));
            b.set_index_buffer(index.slice(..), IndexFormat::Uint32);
            for (stage, list) in [(stage, solid), (cut, &cutout)] {
                if list.is_empty() { continue; }
                b.set_pipeline(&stage.pipeline);
                b.set_bind_group(0, &stage.group, &[]);
                for d in list.iter().map(|&i| &draws[i as usize]) {
                    match &d.index {
                        Some(range) => b.draw_indexed(range.clone(), d.vertex() as i32, d.instances.clone()),
                        None => b.draw(d.vertices.clone(), d.instances.clone()),
                    }
                }
            }
            b.finish(&RenderBundleDescriptor { label: None })
        };
        let bundles = [
            bundle(&shadows, &shadows_cut, &[], 1, &casting),
            bundle(&opaque, &opaque_cut, &[Some(HDR)], MSAA, &solid),
            bundle(&depths, &depths_cut, &[], 1, &solid),
        ];
        let upload = buffer(4, BufferUsages::COPY_SRC | BufferUsages::COPY_DST);

        Ok(Self {
            device: device.clone(),
            queue: queue.clone(),
            size,
            pitch,
            output,
            spare: Arc::default(),
            bytes,
            shadow,
            color,
            depth,
            resolved,
            exposure,
            prepass,
            cavity,
            occlude,
            sky,
            glass,
            accumulate,
            soft,
            defocus,
            display,
            levels,
            bloom,
            vertices,
            looks,
            index,
            posing,
            camera,
            objects,
            upload,
            bundles,
            people: [[shadows, shadows_cut], [opaque, opaque_cut], [depths, depths_cut]],
            troupes,
            crowded,
            musters: vec![],
            roll,
            data,
            draws,
            transparent,
            moving,
        })
    }

    /// Queues a frame and returns at once. The queue runs frames in order, so the next frame can be
    /// encoded while this one is still on the GPU; only the readback buffer is per frame.
    pub fn submit(&mut self, samples: &[Sample]) -> Result<Pending> {
        if samples.is_empty() {
            return Err("expected temporal samples".into());
        }
        if samples
            .iter()
            .any(|s| s.models.len() != self.moving.len() || s.glow.len() != self.data.len())
        {
            return Err("each sample requires a model per moving mesh and a glow per mesh".into());
        }
        let pooled = self
            .spare
            .lock()
            .map_err(|_| "readback pool poisoned")?
            .pop();
        let readback = pooled.unwrap_or_else(|| {
            self.device.create_buffer(&BufferDescriptor {
                label: None,
                size: self.bytes,
                usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        });
        let camera_bytes = CAMERA_FLOATS as u64 * 4;
        let scene_bytes = camera_bytes + self.data.len() as u64 * OBJECT_BYTES;
        let (palette_bytes, face_bytes) = self.posing.as_ref().map_or((0, 0), |p| (p.palette.size(), p.face.size()));
        let roll_bytes = self.roll.size();
        let stride = scene_bytes + palette_bytes + face_bytes + roll_bytes;
        if self.upload.size() < stride * samples.len() as u64 {
            self.upload = self.device.create_buffer(&BufferDescriptor {
                label: None,
                size: stride * samples.len() as u64,
                usage: BufferUsages::COPY_SRC | BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
        }
        let mut upload: Vec<u8> = Vec::with_capacity((stride * samples.len() as u64) as usize);
        // One encoder and one submit per frame: commands run in order, so each sample copies its own
        // camera and objects in just before its passes.
        let mut encoder = self.device.create_command_encoder(&Default::default());
        for (index, sample) in samples.iter().enumerate() {
            if sample.light.lamps.len() > 4 {
                return Err("a sample takes at most four lamps".into());
            }
            let camera = camera_block(sample, 1.0 / samples.len() as f32, self.size);
            upload.extend_from_slice(bytemuck::cast_slice(&camera));
            for (k, &i) in self.moving.iter().enumerate() {
                self.data[i][..16].copy_from_slice(&sample.models[k]);
            }
            for (object, glow) in self.data.iter_mut().zip(&sample.glow) {
                object[24] = *glow;
            }
            for &(i, time, shown, bob) in &sample.crowds {
                let object = self.data.get_mut(i).ok_or("invalid crowd mesh index")?;
                if object[39] != 1.0 {
                    return Err("crowd timing names a mesh without a crowd".into());
                }
                object[36] = time;
                object[37] = shown.clamp(0.0, object[28]);
                object[34] = bob.max(0.0);
            }
            upload.extend_from_slice(bytemuck::cast_slice(self.data.as_flattened()));
            let at = index as u64 * stride;
            encoder.copy_buffer_to_buffer(&self.upload, at, &self.camera, 0, camera_bytes);
            encoder.copy_buffer_to_buffer(
                &self.upload,
                at + camera_bytes,
                &self.objects,
                0,
                scene_bytes - camera_bytes,
            );
            if let Some(p) = &self.posing {
                use crate::people::{JOINTS, UNITS};
                let n = p.live;
                if sample.people.len() != n { return Err("each sample requires a pose per person".into()); }
                let mut palette = vec![[[0.0f32; 4]; 3]; n * JOINTS];
                let mut face = vec![0.0f32; n * UNITS];
                for (who, pose) in sample.people.iter().enumerate() {
                    p.wardrobe.palette(who, pose, &mut palette[who * JOINTS..][..JOINTS])?;
                    for &(unit, weight) in &pose.face {
                        *face[who * UNITS..][..UNITS].get_mut(unit).ok_or("unknown expression unit")? = weight;
                    }
                }
                upload.extend_from_slice(bytemuck::cast_slice(&palette));
                upload.extend_from_slice(bytemuck::cast_slice(&face));
                encoder.copy_buffer_to_buffer(&self.upload, at + scene_bytes, &p.palette, 0, palette_bytes);
                encoder.copy_buffer_to_buffer(&self.upload, at + scene_bytes + palette_bytes, &p.face, 0, face_bytes);
                let mut pass = encoder.begin_compute_pass(&Default::default());
                pass.set_pipeline(&p.pipeline);
                pass.set_bind_group(0, &p.group, &[]);
                pass.dispatch_workgroups(p.groups, 1, 1);
            }
            let mut roll = Vec::with_capacity(roll_bytes as usize / 4);
            let data = &self.data;
            self.musters = crate::troupe::muster(&self.troupes, |t| { let o = &data[t.mesh]; (std::array::from_fn(|k| o[k]), o[36], o[37]) }, &View {
                camera: &sample.camera, height: self.size.height as f32,
                key: [camera[36], camera[37], camera[38]], centre: [camera[68], camera[69], camera[70]], reach: camera[39],
            }, &mut roll);
            roll.resize(roll_bytes as usize / 4, 0);
            upload.extend_from_slice(bytemuck::cast_slice(&roll));
            encoder.copy_buffer_to_buffer(&self.upload, at + stride - roll_bytes, &self.roll, 0, roll_bytes);
            // Projected w is view-space depth for a WebGL perspective camera.
            let depth = |i: &u32| {
                let [x, y, z] = self.draws[*i as usize].center;
                let m = &self.data[*i as usize];
                (0..4)
                    .map(|k| {
                        sample.camera[4 * k + 3]
                            * (m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12])
                    })
                    .sum::<f32>()
            };
            self.transparent
                .sort_by(|a, b| depth(b).total_cmp(&depth(a)));
            let fog = linear(sample.light.horizon);
            self.geometry(&mut encoder, true, fog);
            // Occlusion is soft and changes little inside one shutter: the first sample's serves the frame.
            if index == 0 && (sample.light.occlusion > 0.0 || sample.light.haze > 0.0 || sample.light.lens > 0.0) {
                self.depths(&mut encoder);
                Self::fullscreen(
                    &mut encoder,
                    &self.occlude,
                    &self.cavity,
                    LoadOp::Clear(Color::WHITE),
                );
            }
            self.geometry(&mut encoder, false, fog);
            let load = if index == 0 {
                LoadOp::Clear(Color::TRANSPARENT)
            } else {
                LoadOp::Load
            };
            Self::fullscreen(&mut encoder, &self.accumulate, &self.exposure, load);
            if index + 1 == samples.len() {
                Self::fullscreen(&mut encoder, &self.defocus, &self.soft, LoadOp::Clear(Color::BLACK));
                if sample.light.bloom > 0.0 {
                    for glow in &self.bloom {
                        let load = if glow.load {
                            LoadOp::Load
                        } else {
                            LoadOp::Clear(Color::BLACK)
                        };
                        Self::pass(
                            &mut encoder,
                            &glow.pipes[glow.kind],
                            &glow.group,
                            &self.levels[glow.level],
                            load,
                        );
                    }
                }
                Self::fullscreen(
                    &mut encoder,
                    &self.display,
                    &self.output.create_view(&Default::default()),
                    LoadOp::Clear(Color::BLACK),
                );
                encoder.copy_texture_to_buffer(
                    self.output.as_image_copy(),
                    ImageCopyBuffer {
                        buffer: &readback,
                        layout: ImageDataLayout {
                            offset: 0,
                            bytes_per_row: Some(self.pitch),
                            rows_per_image: None,
                        },
                    },
                    self.size,
                );
            }
        }
        self.queue.write_buffer(&self.upload, 0, &upload);
        let submitted = Some(self.queue.submit(Some(encoder.finish())));
        let (tx, rx) = mpsc::channel();
        readback.slice(..).map_async(MapMode::Read, move |result| {
            let _ = tx.send(result);
        });
        Ok(Pending {
            device: self.device.clone(),
            spare: self.spare.clone(),
            buffer: Some(readback),
            index: submitted.ok_or("no frame submitted")?,
            mapped: rx,
            row: self.size.width as usize * 4,
            pitch: self.pitch as usize,
            len: self.size.width as usize * self.size.height as usize * 4,
        })
    }

    fn geometry(&self, encoder: &mut CommandEncoder, shadow: bool, fog: [f32; 3]) {
        let colors = [Some(RenderPassColorAttachment {
            view: &self.color,
            resolve_target: Some(&self.resolved),
            ops: Operations {
                load: LoadOp::Clear(Color {
                    r: fog[0] as f64,
                    g: fog[1] as f64,
                    b: fog[2] as f64,
                    a: 1.0,
                }),
                store: StoreOp::Discard,
            },
        })];
        let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
            color_attachments: if shadow { &[] } else { &colors },
            depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                view: if shadow { &self.shadow } else { &self.depth },
                depth_ops: Some(Operations {
                    load: LoadOp::Clear(1.0),
                    store: if shadow {
                        StoreOp::Store
                    } else {
                        StoreOp::Discard
                    },
                }),
                stencil_ops: None,
            }),
            ..Default::default()
        });
        if !shadow {
            self.sky.bind(&mut pass);
            pass.draw(0..3, 0..1);
        }
        pass.execute_bundles(std::iter::once(&self.bundles[usize::from(!shadow)]));
        self.crowds(&mut pass, usize::from(!shadow));
        if !shadow && !self.transparent.is_empty() {
            // A bundle leaves the pass with no state bound.
            pass.set_vertex_buffer(0, self.vertices.slice(..));
            pass.set_vertex_buffer(1, self.looks.slice(..));
            pass.set_index_buffer(self.index.slice(..), IndexFormat::Uint32);
            self.glass.bind(&mut pass);
            for d in self.transparent.iter().map(|&i| &self.draws[i as usize]) {
                match &d.index {
                    Some(range) => pass.draw_indexed(range.clone(), d.vertex() as i32, d.instances.clone()),
                    None => pass.draw(d.vertices.clone(), d.instances.clone()),
                }
            }
        }
    }

    /// The opaque geometry as the camera sees it, depth only, for the occlusion pass to read.
    fn depths(&self, encoder: &mut CommandEncoder) {
        let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
            depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                view: &self.prepass,
                depth_ops: Some(Operations {
                    load: LoadOp::Clear(1.0),
                    store: StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            ..Default::default()
        });
        pass.execute_bundles(std::iter::once(&self.bundles[2]));
        self.crowds(&mut pass, 2);
    }

    /// The people of every crowd who are in the picture, each at the detail their size there needs.
    fn crowds<'a>(&'a self, pass: &mut RenderPass<'a>, which: usize) {
        if self.crowded.is_empty() { return; }
        pass.set_vertex_buffer(0, self.vertices.slice(..));
        pass.set_vertex_buffer(1, self.looks.slice(..));
        for (cut, stage) in self.people[which].iter().enumerate() {
            let mut bound = false;
            for &(i, _) in self.crowded.iter().filter(|c| usize::from(c.1) == cut) {
                let Some((troupe, details)) = &self.draws[i as usize].troupe else { continue };
                for (slots, triangles) in self.musters[*troupe][usize::from(which == 0)].iter().zip(details) {
                    if slots.is_empty() || triangles.is_empty() { continue; }
                    if !bound { stage.bind(pass); bound = true; }
                    let base = CROWD | i << 20;
                    pass.draw(triangles.clone(), base + slots.start..base + slots.end);
                }
            }
        }
    }

    fn fullscreen(
        encoder: &mut CommandEncoder,
        stage: &Stage,
        view: &TextureView,
        load: LoadOp<Color>,
    ) {
        let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
            color_attachments: &[Some(RenderPassColorAttachment {
                view,
                resolve_target: None,
                ops: Operations {
                    load,
                    store: StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        stage.bind(&mut pass);
        pass.draw(0..3, 0..1);
    }

    fn pass(
        encoder: &mut CommandEncoder,
        pipeline: &RenderPipeline,
        group: &BindGroup,
        view: &TextureView,
        load: LoadOp<Color>,
    ) {
        let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
            color_attachments: &[Some(RenderPassColorAttachment {
                view,
                resolve_target: None,
                ops: Operations {
                    load,
                    store: StoreOp::Store,
                },
            })],
            ..Default::default()
        });
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, group, &[]);
        pass.draw(0..3, 0..1);
    }
}

/// One bloom pass: bright (0), down (1) or up (2, added onto its level).
struct Glow {
    pipes: Arc<[RenderPipeline; 3]>,
    kind: usize,
    group: BindGroup,
    level: usize,
    load: bool,
}

/// A frame on its way back from the GPU. Waiting needs no lock on the renderer.
pub struct Pending {
    device: Arc<Device>,
    spare: Arc<Mutex<Vec<Buffer>>>,
    buffer: Option<Buffer>,
    index: SubmissionIndex,
    mapped: mpsc::Receiver<std::result::Result<(), BufferAsyncError>>,
    row: usize,
    pitch: usize,
    len: usize,
}

impl Pending {
    pub fn wait(mut self, rgba: &mut [u8]) -> Result<()> {
        if rgba.len() != self.len {
            return Err("expected a full RGBA frame".into());
        }
        // Only this frame's work: frames queued after it keep the GPU busy meanwhile.
        self.device
            .poll(Maintain::WaitForSubmissionIndex(self.index.clone()));
        self.mapped.recv()??;
        let buffer = self.buffer.take().ok_or("frame already read")?;
        {
            let mapped = buffer.slice(..).get_mapped_range();
            if self.row == self.pitch {
                rgba.copy_from_slice(&mapped[..rgba.len()]);
            } else {
                for (dst, src) in rgba
                    .chunks_exact_mut(self.row)
                    .zip(mapped.chunks_exact(self.pitch))
                {
                    dst.copy_from_slice(&src[..self.row]);
                }
            }
        }
        buffer.unmap();
        self.spare
            .lock()
            .map_err(|_| "readback pool poisoned")?
            .push(buffer);
        Ok(())
    }
}
