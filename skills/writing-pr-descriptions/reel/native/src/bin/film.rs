#[path = "../lit.rs"]
mod lit;
#[path = "../people.rs"]
mod people;
#[path = "../troupe.rs"]
mod troupe;
#[path = "../textures.rs"]
mod textures;

use serde::Deserialize;
use std::error::Error;
use std::io::{self, BufRead, Write};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{mpsc::sync_channel, Mutex};
use std::time::Instant;

// REEL_PROFILE=1 prints where the frame time went: waiting on the GPU lock, GPU work, 2D paint.
static WAIT: AtomicU64 = AtomicU64::new(0);
static GPU: AtomicU64 = AtomicU64::new(0);
static PAINT2D: AtomicU64 = AtomicU64::new(0);
static SUBMIT: AtomicU64 = AtomicU64::new(0);
static WRITE: AtomicU64 = AtomicU64::new(0);
static CONVERT: AtomicU64 = AtomicU64::new(0);

/// RGBA to planar YUV 4:2:0, BT.709 limited range, in 16-bit fixed point. Chroma is the 2x2 mean.
fn yuv420(rgba: &[u8], w: usize, h: usize) -> Vec<u8> {
    let (cw, ch) = (w / 2, h / 2);
    let mut out = vec![0u8; w * h + 2 * cw * ch];
    let (luma, chroma) = out.split_at_mut(w * h);
    let (us, vs) = chroma.split_at_mut(cw * ch);
    let y =
        |r: i32, g: i32, b: i32| (16 + ((11966 * r + 40254 * g + 4064 * b + 32768) >> 16)) as u8;
    for row in 0..ch {
        let (top, bottom) = (
            &rgba[2 * row * w * 4..][..w * 4],
            &rgba[(2 * row + 1) * w * 4..][..w * 4],
        );
        let (ytop, ybottom) = luma[2 * row * w..][..2 * w].split_at_mut(w);
        for (x, (a, b)) in top.chunks_exact(8).zip(bottom.chunks_exact(8)).enumerate() {
            let px = |p: &[u8], i: usize| (p[i] as i32, p[i + 1] as i32, p[i + 2] as i32);
            let (p, q, s, t) = (px(a, 0), px(a, 4), px(b, 0), px(b, 4));
            ytop[2 * x] = y(p.0, p.1, p.2);
            ytop[2 * x + 1] = y(q.0, q.1, q.2);
            ybottom[2 * x] = y(s.0, s.1, s.2);
            ybottom[2 * x + 1] = y(t.0, t.1, t.2);
            let (r, g, bl) = (
                p.0 + q.0 + s.0 + t.0,
                p.1 + q.1 + s.1 + t.1,
                p.2 + q.2 + s.2 + t.2,
            );
            let c = |v: i32| (128 + ((v + (1 << 17)) >> 18)).clamp(16, 240) as u8;
            us[row * cw + x] = c(-6596 * r - 22189 * g + 28785 * bl);
            vs[row * cw + x] = c(28785 * r - 26145 * g - 2639 * bl);
        }
    }
    out
}

enum Done {
    Png(Pixmap),
    Raw(Vec<u8>),
}
fn add(c: &AtomicU64, t: Instant) {
    c.fetch_add(t.elapsed().as_micros() as u64, Relaxed);
}
use std::{fs, path::Path, thread};
use tiny_skia::*;
use ttf_parser::{Face, GlyphId, OutlineBuilder, Tag};

const W: u32 = 1920;
const H: u32 = 1080;
type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Deserialize)]
struct Header {
    fonts: Vec<String>,
    worlds: Vec<Vec<lit::Mesh>>,
    /// The people of each world, by the world's index; null where there are none.
    #[serde(default)]
    casts: Vec<Option<lit::Cast>>,
    /// The encoder command, which reads raw RGBA frames from stdin. Empty writes PNG files instead.
    encode: Vec<String>,
    lint: bool,
    /// Pipe planar YUV 4:2:0 (BT.709, limited range) instead of RGBA: 2.7x fewer bytes, and no swscale in FFmpeg.
    #[serde(default)]
    yuv: bool,
}
#[derive(Deserialize)]
struct Frame {
    layers: Vec<Layer>,
    transition: String,
    progress: f32,
}
#[derive(Deserialize)]
struct Layer {
    bg: String,
    world: Option<usize>,
    #[serde(default)]
    samples: Vec<lit::Sample>,
    ops: Vec<Op>,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Op {
    Rect(f32, f32, f32, f32, String, f32),
    Circle(f32, f32, f32, String),
    Line(f32, f32, f32, f32, f32, String),
    Poly(Vec<[f32; 2]>, String),
    Text(
        String,
        f32,
        f32,
        f32,
        String,
        String,
        usize,
        f32,
        Option<usize>,
    ),
}

fn color(s: &str) -> Result<Color> {
    let rgb = s.strip_prefix('#').ok_or("expected #rrggbb or #rrggbbaa")?;
    let n = u32::from_str_radix(rgb, 16)?;
    let [r, g, b, a] = match rgb.len() {
        6 => ((n << 8) | 255).to_be_bytes(),
        8 => n.to_be_bytes(),
        _ => return Err("expected #rrggbb or #rrggbbaa".into()),
    };
    Ok(Color::from_rgba8(r, g, b, a))
}

struct Outline(PathBuilder);
impl OutlineBuilder for Outline {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to(x, y);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to(x, y);
    }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        self.0.quad_to(a, b, x, y);
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        self.0.cubic_to(a, b, c, d, x, y);
    }
    fn close(&mut self) {
        self.0.close();
    }
}

/// The face, glyph, turn in degrees and advance for one character. The Latin subsets lack letters such as ł, which the
/// extended subsets (four places on) have, and the sideways arrows, which are the up arrow turned.
fn glyph<'a, 'b>(
    fonts: &'a [Face<'b>],
    index: usize,
    ch: char,
) -> (&'a Face<'b>, GlyphId, f32, f32) {
    let (ch, turn) = match ch {
        '→' => ('↑', -90.),
        '←' => ('↑', 90.),
        _ => (ch, 0.),
    };
    let (face, g) = [index, index + 4, 2, 6]
        .into_iter()
        .filter_map(|i| fonts.get(i))
        .find_map(|face| face.glyph_index(ch).map(|g| (face, g)))
        .unwrap_or((&fonts[index], GlyphId(0)));
    let advance = face.glyph_hor_advance(g).unwrap_or_default() as f32;
    // A turned arrow is as wide as it was tall.
    let long = face
        .glyph_bounding_box(g)
        .map_or(0., |b| 1.2 * b.height() as f32);
    (
        face,
        g,
        turn,
        if turn == 0. {
            advance
        } else {
            advance.max(long)
        },
    )
}

fn rounded(x: f32, y: f32, w: f32, h: f32, r: f32) -> Option<tiny_skia::Path> {
    if w <= 0. || h <= 0. {
        return None;
    }
    let r = r.min(w / 2.).min(h / 2.).max(0.);
    let mut p = PathBuilder::new();
    p.move_to(x + r, y);
    p.line_to(x + w - r, y);
    p.quad_to(x + w, y, x + w, y + r);
    p.line_to(x + w, y + h - r);
    p.quad_to(x + w, y + h, x + w - r, y + h);
    p.line_to(x + r, y + h);
    p.quad_to(x, y + h, x, y + h - r);
    p.line_to(x, y + r);
    p.quad_to(x, y, x + r, y);
    p.close();
    p.finish()
}

fn paint_layer(
    layer: Layer,
    fonts: &[Face],
    worlds: &[Mutex<lit::Renderer>],
    lint: bool,
) -> Result<Pixmap> {
    let mut pix = Pixmap::new(W, H).unwrap();
    if let Some(id) = layer.world {
        let t = Instant::now();
        let mut world = worlds
            .get(id)
            .ok_or("unknown world")?
            .lock()
            .map_err(|_| "the 3D renderer stopped")?;
        add(&WAIT, t);
        let t = Instant::now();
        // Hold the world only to queue the frame; the readback wait runs alongside other frames.
        let pending = world.submit(&layer.samples)?;
        drop(world);
        add(&SUBMIT, t);
        pending.wait(pix.data_mut())?;
        add(&GPU, t);
    } else {
        pix.fill(color(&layer.bg)?);
    }
    let t2d = Instant::now();
    let mut boxes: Vec<Rect> = vec![];
    let mut warnings = vec![];
    for op in layer.ops {
        let mut paint = Paint::default();
        let mut transform = Transform::identity();
        let (path, ink) = match op {
            Op::Rect(x, y, w, h, c, r) => (rounded(x, y, w, h, r), c),
            Op::Circle(x, y, r, c) => (PathBuilder::from_circle(x, y, r), c),
            Op::Poly(points, c) => {
                let mut b = PathBuilder::new();
                for (i, [x, y]) in points.into_iter().enumerate() {
                    if i == 0 {
                        b.move_to(x, y)
                    } else {
                        b.line_to(x, y)
                    }
                }
                b.close();
                (b.finish(), c)
            }
            Op::Line(x, y, u, v, width, c) => {
                let mut b = PathBuilder::new();
                b.move_to(x, y);
                b.line_to(u, v);
                paint.set_color(color(&c)?);
                if let Some(path) = b.finish() {
                    pix.stroke_path(
                        &path,
                        &paint,
                        &Stroke {
                            width,
                            line_cap: LineCap::Round,
                            ..Default::default()
                        },
                        transform,
                        None,
                    );
                }
                continue;
            }
            Op::Text(text, x, y, size, c, align, index, max, spoken) => {
                let face = &fonts[index];
                let glyphs: Vec<_> = text.chars().map(|ch| glyph(fonts, index, ch)).collect();
                if lint {
                    for (ch, _) in text.chars().zip(&glyphs).filter(|(_, g)| g.1 .0 == 0) {
                        eprintln!("snapshot: no font has {ch:?}, in {text:?}");
                    }
                }
                let units: f32 = glyphs.iter().map(|g| g.3).sum();
                if units == 0. || size <= 0. {
                    continue;
                }
                let scale = (size / face.units_per_em() as f32).min(max / units);
                let width = units * scale;
                let left = x - match align.as_str() {
                    "center" => width / 2.,
                    "right" => width,
                    _ => 0.,
                };
                let baseline = y + face.ascender() as f32 * scale;
                if lint && color(&c)?.alpha() > 0.85 {
                    if let Some(rect) =
                        Rect::from_xywh(left, y, width, scale * face.units_per_em() as f32)
                    {
                        if left < 0.
                            || left + width > W as f32
                            || y < 0.
                            || rect.bottom() > H as f32
                            || boxes.iter().any(|other| {
                                rect.intersect(other)
                                    .is_some_and(|v| v.width() > 5. && v.height() > 5.)
                            })
                        {
                            warnings.push(rect);
                        }
                        boxes.push(rect);
                    }
                }
                let mut offset = left;
                paint.set_color(color(&c)?);
                for (index, (face, g, sideways, advance)) in glyphs.into_iter().enumerate() {
                    if Some(index) == spoken {
                        paint.set_color_rgba8(155, 166, 189, 255);
                    }
                    let mut outline = Outline(PathBuilder::new());
                    face.outline_glyph(g, &mut outline);
                    if let Some(path) = outline.0.finish() {
                        transform = Transform::from_row(scale, 0., 0., -scale, offset, baseline);
                        if sideways != 0. {
                            let b = path.bounds();
                            let (x, y) = (b.left() + b.width() / 2., b.top() + b.height() / 2.);
                            transform = transform
                                .pre_translate(advance / 2. - x, 0.)
                                .pre_concat(Transform::from_rotate_at(sideways, x, y));
                        }
                        pix.fill_path(&path, &paint, FillRule::Winding, transform, None);
                    }
                    offset += advance * scale;
                }
                continue;
            }
        };
        if let Some(path) = path {
            paint.set_color(color(&ink)?);
            pix.fill_path(&path, &paint, FillRule::Winding, transform, None);
        }
    }
    for rect in warnings {
        let mut p = Paint::default();
        p.set_color_rgba8(255, 50, 50, 255);
        pix.stroke_path(
            &PathBuilder::from_rect(rect),
            &p,
            &Stroke {
                width: 3.,
                ..Default::default()
            },
            Transform::identity(),
            None,
        );
        eprintln!("snapshot: check text bounds at {},{}", rect.x(), rect.y());
    }
    add(&PAINT2D, t2d);
    Ok(pix)
}

fn composite(mut a: Pixmap, b: Pixmap, kind: &str, p: f32) -> Pixmap {
    let (w, h) = (W as usize, H as usize);
    let amount = 4. * p * (1. - p);
    if kind == "push" || kind == "push-up" || kind == "zoom" {
        let mut result = Pixmap::new(W, H).unwrap();
        let draw = |canvas: &mut Pixmap, image: &Pixmap, x: f32, y: f32, s: f32, opacity: f32| {
            let tr = Transform::from_row(
                s,
                0.,
                0.,
                s,
                (x + (1. - s) * 0.5) * W as f32,
                (y + (1. - s) * 0.5) * H as f32,
            );
            canvas.draw_pixmap(
                0,
                0,
                image.as_ref(),
                &PixmapPaint {
                    opacity,
                    quality: FilterQuality::Bilinear,
                    ..Default::default()
                },
                tr,
                None,
            );
        };
        if kind == "zoom" {
            draw(&mut result, &a, 0., 0., 1. + 0.22 * p, 1.);
            draw(&mut result, &b, 0., 0., 1.25 - 0.25 * p, p);
        } else {
            let (dx, dy) = if kind == "push" { (1., 0.) } else { (0., 1.) };
            draw(&mut result, &a, -dx * p, -dy * p, 1., 1.);
            draw(&mut result, &b, dx * (1. - p), dy * (1. - p), 1., 1.);
        }
        return result;
    }
    let original = if matches!(kind, "blur" | "glitch") {
        Some(a.clone())
    } else {
        None
    };
    for (index, pixel) in a.data_mut().chunks_exact_mut(4).enumerate() {
        let (x, y) = (index % w, index / w);
        let (u, v) = (x as f32 / w as f32, y as f32 / h as f32);
        let mix = match kind {
            "iris" => {
                if (u - 0.5).hypot((v - 0.5) * 0.5625) < p * 0.575 {
                    1.
                } else {
                    0.
                }
            }
            "wipe" => {
                if u < p {
                    1.
                } else {
                    0.
                }
            }
            "blinds" => {
                if (v * 12.).fract() < p {
                    1.
                } else {
                    0.
                }
            }
            "dip" | "glitch" => {
                if p >= 0.5 {
                    1.
                } else {
                    0.
                }
            }
            _ => p,
        };
        let gain = if kind == "dip" {
            (2. * p - 1.).abs()
        } else {
            1.
        };
        let light = if kind == "light-leak" {
            amount * (1. - (u - p).abs()).powi(3)
        } else {
            0.
        };
        for c in 0..3 {
            let at = |dx: i32| 4 * (y * w + (x as i32 + dx).clamp(0, w as i32 - 1) as usize) + c;
            let sample = |dx: i32| {
                let i = at(dx);
                let prev = original.as_ref().map_or(pixel[c], |img| img.data()[i]);
                prev as f32 * (1. - mix) + b.data()[i] as f32 * mix
            };
            let value = match kind {
                "blur" => {
                    (-4..=4)
                        .map(|k| sample((k as f32 * amount * 4.) as i32))
                        .sum::<f32>()
                        / 9.
                }
                "glitch" => sample(
                    (((y / 42 * 37) % 85) as f32 - 42. + c as f32 * 6.).mul_add(amount, 0.) as i32,
                ),
                _ => sample(0),
            };
            pixel[c] = (gain * value + light * [255., 155., 55.][c]).round() as u8;
        }
    }
    a
}

fn main() -> Result<()> {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--scene-api")) {
        println!("5 {}", env!("REEL_SOURCE"));
        return Ok(());
    }
    let mut lines = io::stdin().lock().lines();
    let header: Header = serde_json::from_str(&lines.next().ok_or("missing film header")??)?;
    let data = header
        .fonts
        .iter()
        .map(|path| {
            let bytes = fs::read(path)?;
            Ok(woff2_patched::convert_woff2_to_ttf(&mut bytes.as_slice())?)
        })
        .collect::<Result<Vec<_>>>()?;
    let mut fonts = vec![];
    for family in data.chunks(3) {
        let regular = Face::parse(&family[0], 0)?;
        let mut bold = regular.clone();
        bold.set_variation(Tag::from_bytes(b"wght"), 750.);
        fonts.extend([
            regular,
            bold,
            Face::parse(&family[1], 0)?,
            Face::parse(&family[2], 0)?,
        ]);
    }
    let library = lit::Renderer::library(header.worlds.iter().flatten())?;
    let worlds = header
        .worlds
        .into_iter()
        .zip(header.casts.into_iter().chain(std::iter::repeat_with(|| None)))
        .map(|(meshes, cast)| Ok(Mutex::new(lit::Renderer::new(W, H, meshes, cast, &library)?)))
        .collect::<Result<Vec<_>>>()?;
    let encoding = !header.encode.is_empty();
    let paint = |line: &str| -> Result<Pixmap> {
        let frame: Frame = serde_json::from_str(line)?;
        let mut layers = frame.layers.into_iter();
        let first = layers.next().ok_or("missing layer")?;
        let result = paint_layer(first, &fonts, &worlds, header.lint)?;
        let Some(next) = layers.next() else {
            return Ok(result);
        };
        let next = paint_layer(next, &fonts, &worlds, header.lint)?;
        Ok(composite(result, next, &frame.transition, frame.progress))
    };
    let mut encoder = match header.encode.split_first() {
        Some((program, args)) => Some(
            Command::new(program)
                .args(args)
                .stdin(Stdio::piped())
                .spawn()?,
        ),
        None => None,
    };
    let mut pipe = encoder.as_mut().and_then(|e| e.stdin.take());
    // Overlap scene generation, GPU readback and encoding without buffering a whole film.
    let workers = thread::available_parallelism()
        .map_or(2, |n| n.get() / 3)
        .clamp(1, 5);
    let result = thread::scope(|scope| -> Result<()> {
        let queues: Vec<_> = (0..workers)
            .map(|_| {
                let (input, jobs) = sync_channel::<String>(1);
                let (send, receive) = sync_channel(1);
                let paint = &paint;
                scope.spawn(move || {
                    for line in jobs {
                        let done = paint(&line).map(|pix| match (encoding, header.yuv) {
                            (false, _) => Done::Png(pix),
                            (true, false) => Done::Raw(pix.take()),
                            (true, true) => {
                                let t = Instant::now();
                                let raw = yuv420(pix.data(), W as usize, H as usize);
                                add(&CONVERT, t);
                                Done::Raw(raw)
                            }
                        });
                        if send.send(done.map_err(|e| e.to_string())).is_err() {
                            break;
                        }
                    }
                });
                (input, receive)
            })
            .collect();
        let mut write = |i: usize| -> Result<()> {
            match (queues[i % workers].1.recv()??, &mut pipe) {
                (Done::Raw(bytes), Some(pipe)) => {
                    let tw = Instant::now();
                    pipe.write_all(&bytes)?;
                    add(&WRITE, tw);
                }
                (Done::Png(pix), _) => pix.save_png(Path::new(&format!("{i:04}.png")))?,
                (Done::Raw(_), None) => unreachable!("raw frames are only made for an encoder"),
            }
            Ok(())
        };
        let mut sent = 0;
        for line in lines {
            queues[sent % workers].0.send(line?)?;
            if sent >= workers {
                write(sent - workers)?;
            }
            sent += 1;
        }
        for i in sent.saturating_sub(workers)..sent {
            write(i)?;
        }
        Ok(())
    });
    drop(pipe);
    let status = encoder.map(|mut e| e.wait()).transpose()?;
    result?;
    if std::env::var_os("REEL_PROFILE").is_some() {
        let ms = |c: &AtomicU64| c.load(Relaxed) / 1000;
        eprintln!("profile: lock wait {} ms, submit {} ms, gpu+readback {} ms, 2d {} ms, convert {} ms (summed over {} workers); pipe write {} ms", ms(&WAIT), ms(&SUBMIT), ms(&GPU), ms(&PAINT2D), ms(&CONVERT), workers, ms(&WRITE));
    }
    match status {
        Some(status) if !status.success() => {
            Err(format!("the encoder stopped with {status}").into())
        }
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::yuv420;

    // Reference BT.709 limited-range values for 8-bit primaries.
    #[test]
    fn converts_primaries_to_bt709_limited_range() {
        for (rgb, want) in [
            ([255u8, 255, 255], [235u8, 128, 128]),
            ([0, 0, 0], [16, 128, 128]),
            ([255, 0, 0], [63, 102, 240]),
            ([0, 255, 0], [173, 42, 26]),
            ([0, 0, 255], [32, 240, 118]),
        ] {
            let rgba: Vec<u8> = (0..4).flat_map(|_| [rgb[0], rgb[1], rgb[2], 255]).collect();
            let out = yuv420(&rgba, 2, 2);
            assert_eq!(&out[..4], &[want[0]; 4], "luma of {rgb:?}");
            for (got, want) in [(out[4], want[1]), (out[5], want[2])] {
                assert!(
                    got.abs_diff(want) <= 1,
                    "chroma of {rgb:?}: got {got}, want {want}"
                );
            }
        }
    }

    #[test]
    fn chroma_is_the_mean_of_each_two_by_two_block() {
        // Left block all white, right block all black: one chroma sample each, luma per pixel.
        let px = |v: u8| [v, v, v, 255];
        let row: Vec<u8> = [px(255), px(255), px(0), px(0)].concat();
        let rgba = [row.clone(), row].concat();
        let out = yuv420(&rgba, 4, 2);
        assert_eq!(&out[..8], &[235, 235, 16, 16, 235, 235, 16, 16]);
        assert_eq!(&out[8..], &[128, 128, 128, 128]);
    }
}
