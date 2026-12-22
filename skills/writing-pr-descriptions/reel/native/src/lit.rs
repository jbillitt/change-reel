use std::sync::{mpsc, Arc, Mutex};
use std::{error::Error, ops::Range};
use wgpu::{util::DeviceExt, *};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const HDR: TextureFormat = TextureFormat::Rgba16Float;
const DISPLAY: TextureFormat = TextureFormat::Rgba8UnormSrgb;
const DEPTH: TextureFormat = TextureFormat::Depth32Float;
const MSAA: u32 = 4;
/// Object block in lit.wgsl: model, tint, surface, emission, then crowd, crowd look and crowd motion.
const OBJECT_FLOATS: usize = 40;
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
    #[serde(default)]
    pub anatomy: Option<crate::anatomy::Shape>,
    /// Reuse an earlier mesh's triangles, so a crowd of one shape costs one upload.
    #[serde(default)]
    pub of: Option<usize>,
    /// A fixed model matrix: scenery that never moves, so samples carry only what does.
    #[serde(default)]
    pub model: Option<[f32; 16]>,
    /// Draw this shape many times, each member placed and varied on the GPU.
    #[serde(default)]
    pub crowd: Option<Crowd>,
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
}

impl Default for Crowd {
    fn default() -> Self {
        Self { count: 0, layout: 0, spacing: 1.0, extent: 1.0, length: 20.0, seed: 0.0, variation: 0.5, bob: 0.0, speed: 1.0 }
    }
}

#[derive(serde::Deserialize)]
pub struct Sample {
    pub camera: [f32; 16],
    pub eye: [f32; 3],
    pub models: Vec<[f32; 16]>,
    pub glow: Vec<f32>,
    #[serde(default)]
    pub jaws: Vec<(usize, f32)>,
    #[serde(default)]
    pub bends: Vec<(usize, f32)>,
    #[serde(default)]
    pub light: Light,
    /// Crowd mesh, its clock in seconds, how many members are shown and how high they bounce.
    #[serde(default)]
    pub crowds: Vec<(usize, f32, f32, f32)>,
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
    put(116, [l.outline, l.cel, l.palette], l.paper);
    put(120, l.ink, l.tilt);
    put(124, l.shade, l.haze.clamp(0.0, 2.0));
    put(128, l.mid, 0.0);
    put(132, l.highlight, 0.0);
    put(136, [l.scanlines, l.ruled, l.halftone], l.misregister);
    c
}

struct Draw {
    vertices: Range<u32>,
    instances: Range<u32>,
    center: [f32; 3],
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

pub struct Renderer {
    device: Arc<Device>,
    queue: Queue,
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
    display: Stage,
    /// The bloom pyramid: half, quarter ... resolution levels, and the passes that fill them in order.
    levels: Vec<TextureView>,
    bloom: Vec<Glow>,
    vertices: Buffer,
    camera: Buffer,
    objects: Buffer,
    /// Every sample's camera and objects, uploaded once per frame and copied in before each sample's passes.
    upload: Buffer,
    /// The solid draw lists never change: recorded once, replayed every pass (shadow, then main).
    bundles: [RenderBundle; 3],
    data: Vec<[f32; OBJECT_FLOATS]>,
    draws: Vec<Draw>,
    transparent: Vec<u32>,
    moving: Vec<usize>,
}

impl Renderer {
    pub fn new(width: u32, height: u32, meshes: Vec<Mesh>) -> Result<Self> {
        let adapter =
            pollster::block_on(Instance::default().request_adapter(&RequestAdapterOptions {
                power_preference: PowerPreference::HighPerformance,
                ..Default::default()
            }))
            .ok_or("no WebGPU adapter available")?;
        let (device, queue) =
            pollster::block_on(adapter.request_device(&DeviceDescriptor::default(), None))?;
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
        let mut transparent = Vec::new();
        let mut moving = Vec::new();
        for (i, mut mesh) in meshes.into_iter().enumerate() {
            if let Some(shape) = mesh.anatomy {
                if mesh.of.is_some() || !mesh.positions.is_empty() || !mesh.normals.is_empty() {
                    return Err(
                        format!("mesh {i}: native surfaces cannot also specify geometry").into(),
                    );
                }
                (mesh.positions, mesh.normals) = shape.generate();
            }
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
            let mut low = [f32::INFINITY; 3];
            let mut high = [f32::NEG_INFINITY; 3];
            for (p, n) in mesh
                .positions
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
                    base..base + c.count
                }
                None => i as u32..i as u32 + 1,
            };
            draws.push(Draw {
                vertices: range,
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
            object[27] = mesh.of.map_or_else(
                || mesh.anatomy.map_or(0.0, |shape| shape.hinge()),
                |j| data[j][27],
            );
            match mesh.model {
                Some(m) => object[..16].copy_from_slice(&m),
                None => moving.push(i),
            }
            data.push(object);
            if start != end && mesh.opacity > 0.0 {
                if mesh.opacity < 1.0 {
                    transparent.push(i as u32);
                } else {
                    solid.push(i as u32);
                }
            }
        }
        if vertices.len() as u64 * 4 > limits.max_buffer_size || vertices.is_empty() {
            return Err("empty or oversized film geometry".into());
        }
        let vertices = device.create_buffer_init(&util::BufferInitDescriptor {
            label: Some("position + normal"),
            contents: bytemuck::cast_slice(&vertices),
            usage: BufferUsages::VERTEX,
        });
        let buffer = |size, usage| {
            device.create_buffer(&BufferDescriptor {
                label: None,
                size,
                usage,
                mapped_at_creation: false,
            })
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
        }];
        let stage = |vs,
                     fs: Option<&str>,
                     buffers: &[VertexBufferLayout],
                     depth_write: Option<bool>,
                     count,
                     format,
                     blend,
                     entries: &[BindGroupEntry]| {
            let targets = [Some(ColorTargetState {
                format,
                blend,
                write_mask: ColorWrites::ALL,
            })];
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
                    ..Default::default()
                },
                fragment: fs.map(|entry_point| FragmentState {
                    module: &shader,
                    entry_point,
                    targets: &targets,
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
        // Material Maker bake: pigment in red, pore distance in green.
        let skin = tiny_skia::Pixmap::decode_png(include_bytes!("../assets/skin.png"))?;
        let skin_view = view(device.create_texture_with_data(
            &queue,
            &TextureDescriptor {
                label: Some("skin detail"),
                size: Extent3d {
                    width: skin.width(),
                    height: skin.height(),
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: TextureDimension::D2,
                format: TextureFormat::Rgba8Unorm,
                usage: TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            util::TextureDataOrder::LayerMajor,
            skin.data(),
        ));
        let repeat = device.create_sampler(&SamplerDescriptor {
            address_mode_u: AddressMode::Repeat,
            address_mode_v: AddressMode::Repeat,
            min_filter: FilterMode::Linear,
            mag_filter: FilterMode::Linear,
            ..Default::default()
        });
        let smooth = device.create_sampler(&SamplerDescriptor {
            min_filter: FilterMode::Linear,
            mag_filter: FilterMode::Linear,
            ..Default::default()
        });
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
                binding: 7,
                resource: BindingResource::TextureView(&skin_view),
            },
            BindGroupEntry {
                binding: 8,
                resource: BindingResource::Sampler(&repeat),
            },
            BindGroupEntry {
                binding: 9,
                resource: BindingResource::TextureView(&cavity),
            },
            BindGroupEntry {
                binding: 5,
                resource: BindingResource::Sampler(&smooth),
            },
        ];
        // The lit vertex stage with no fragment: depth only, at one sample.
        let depths = stage("vs", None, &mesh_layout, Some(true), 1, HDR, None, &scene[..2]);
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
            &scene[..2],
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
                scene[6].clone(),
                scene[7].clone(),
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(&resolved),
                },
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
            group: reads(&pipes[0], &exposure, true),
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
                    resource: BindingResource::TextureView(&exposure),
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

        let bundle = |stage: &Stage, colors: &[Option<TextureFormat>], samples| {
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
            b.set_pipeline(&stage.pipeline);
            b.set_bind_group(0, &stage.group, &[]);
            b.set_vertex_buffer(0, vertices.slice(..));
            for &i in &solid {
                b.draw(draws[i as usize].vertices.clone(), draws[i as usize].instances.clone());
            }
            b.finish(&RenderBundleDescriptor { label: None })
        };
        let bundles = [
            bundle(&shadows, &[], 1),
            bundle(&opaque, &[Some(HDR)], MSAA),
            bundle(&depths, &[], 1),
        ];
        let upload = buffer(4, BufferUsages::COPY_SRC | BufferUsages::COPY_DST);

        Ok(Self {
            device: Arc::new(device),
            queue,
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
            display,
            levels,
            bloom,
            vertices,
            camera,
            objects,
            upload,
            bundles,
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
        let stride = camera_bytes + self.data.len() as u64 * OBJECT_BYTES;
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
                object[26] = 0.0;
            }
            for &(i, open) in &sample.jaws {
                let object = self.data.get_mut(i).ok_or("invalid jaw mesh index")?;
                object[26] = open.clamp(0.0, 1.0);
            }
            for &(i, angle) in &sample.bends {
                let object = self.data.get_mut(i).ok_or("invalid joint mesh index")?;
                if object[27] == 0.0 {
                    return Err("bend requires a jointed surface".into());
                }
                object[26] = angle.clamp(-2.6, 2.6);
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
                stride - camera_bytes,
            );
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
            if index == 0 && (sample.light.occlusion > 0.0 || sample.light.haze > 0.0) {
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
        if !shadow && !self.transparent.is_empty() {
            // A bundle leaves the pass with no state bound.
            pass.set_vertex_buffer(0, self.vertices.slice(..));
            self.glass.bind(&mut pass);
            for &i in &self.transparent {
                pass.draw(self.draws[i as usize].vertices.clone(), self.draws[i as usize].instances.clone());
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
