use std::{error::Error, ops::Range, sync::mpsc};
use wgpu::{util::DeviceExt, *};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const HDR: TextureFormat = TextureFormat::Rgba16Float;
const DISPLAY: TextureFormat = TextureFormat::Rgba8UnormSrgb;
const DEPTH: TextureFormat = TextureFormat::Depth32Float;
const MSAA: u32 = 4;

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
    /// Reuse an earlier mesh's triangles, so a crowd of one shape costs one upload.
    #[serde(default)]
    pub of: Option<usize>,
    /// A fixed model matrix: scenery that never moves, so samples carry only what does.
    #[serde(default)]
    pub model: Option<[f32; 16]>,
}

#[derive(serde::Deserialize)]
pub struct Sample {
    pub camera: [f32; 16],
    pub eye: [f32; 3],
    pub models: Vec<[f32; 16]>,
    pub glow: Vec<f32>,
    #[serde(default)]
    pub light: Light,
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
        }
    }
}

const CAMERA_FLOATS: usize = 124;

fn invert(m: &[f32; 16]) -> [f32; 16] {
    let mut inv = [0.0f32; 16];
    inv[0] = m[5]*m[10]*m[15] - m[5]*m[11]*m[14] - m[9]*m[6]*m[15] + m[9]*m[7]*m[14] + m[13]*m[6]*m[11] - m[13]*m[7]*m[10];
    inv[4] = -m[4]*m[10]*m[15] + m[4]*m[11]*m[14] + m[8]*m[6]*m[15] - m[8]*m[7]*m[14] - m[12]*m[6]*m[11] + m[12]*m[7]*m[10];
    inv[8] = m[4]*m[9]*m[15] - m[4]*m[11]*m[13] - m[8]*m[5]*m[15] + m[8]*m[7]*m[13] + m[12]*m[5]*m[11] - m[12]*m[7]*m[9];
    inv[12] = -m[4]*m[9]*m[14] + m[4]*m[10]*m[13] + m[8]*m[5]*m[14] - m[8]*m[6]*m[13] - m[12]*m[5]*m[10] + m[12]*m[6]*m[9];
    inv[1] = -m[1]*m[10]*m[15] + m[1]*m[11]*m[14] + m[9]*m[2]*m[15] - m[9]*m[3]*m[14] - m[13]*m[2]*m[11] + m[13]*m[3]*m[10];
    inv[5] = m[0]*m[10]*m[15] - m[0]*m[11]*m[14] - m[8]*m[2]*m[15] + m[8]*m[3]*m[14] + m[12]*m[2]*m[11] - m[12]*m[3]*m[10];
    inv[9] = -m[0]*m[9]*m[15] + m[0]*m[11]*m[13] + m[8]*m[1]*m[15] - m[8]*m[3]*m[13] - m[12]*m[1]*m[11] + m[12]*m[3]*m[9];
    inv[13] = m[0]*m[9]*m[14] - m[0]*m[10]*m[13] - m[8]*m[1]*m[14] + m[8]*m[2]*m[13] + m[12]*m[1]*m[10] - m[12]*m[2]*m[9];
    inv[2] = m[1]*m[6]*m[15] - m[1]*m[7]*m[14] - m[5]*m[2]*m[15] + m[5]*m[3]*m[14] + m[13]*m[2]*m[7] - m[13]*m[3]*m[6];
    inv[6] = -m[0]*m[6]*m[15] + m[0]*m[7]*m[14] + m[4]*m[2]*m[15] - m[4]*m[3]*m[14] - m[12]*m[2]*m[7] + m[12]*m[3]*m[6];
    inv[10] = m[0]*m[5]*m[15] - m[0]*m[7]*m[13] - m[4]*m[1]*m[15] + m[4]*m[3]*m[13] + m[12]*m[1]*m[7] - m[12]*m[3]*m[5];
    inv[14] = -m[0]*m[5]*m[14] + m[0]*m[6]*m[13] + m[4]*m[1]*m[14] - m[4]*m[2]*m[13] - m[12]*m[1]*m[6] + m[12]*m[2]*m[5];
    inv[3] = -m[1]*m[6]*m[11] + m[1]*m[7]*m[10] + m[5]*m[2]*m[11] - m[5]*m[3]*m[10] - m[9]*m[2]*m[7] + m[9]*m[3]*m[6];
    inv[7] = m[0]*m[6]*m[11] - m[0]*m[7]*m[10] - m[4]*m[2]*m[11] + m[4]*m[3]*m[10] + m[8]*m[2]*m[7] - m[8]*m[3]*m[6];
    inv[11] = -m[0]*m[5]*m[11] + m[0]*m[7]*m[9] + m[4]*m[1]*m[11] - m[4]*m[3]*m[9] - m[8]*m[1]*m[7] + m[8]*m[3]*m[5];
    inv[15] = m[0]*m[5]*m[10] - m[0]*m[6]*m[9] - m[4]*m[1]*m[10] + m[4]*m[2]*m[9] + m[8]*m[1]*m[6] - m[8]*m[2]*m[5];
    let det = m[0]*inv[0] + m[1]*inv[4] + m[2]*inv[8] + m[3]*inv[12];
    let k = if det.abs() > 1e-20 { 1.0 / det } else { 0.0 };
    inv.map(|v| v * k)
}

fn linear(c: [f32; 3]) -> [f32; 3] {
    c.map(|c| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) })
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
    put(80, [size.width as f32, size.height as f32, 0.0], 0.0);
    for (i, lamp) in l.lamps.iter().take(4).enumerate() {
        put(84 + i * 8, [lamp[0], lamp[1], lamp[2]], lamp[3]);
        put(88 + i * 8, [lamp[4], lamp[5], lamp[6]], 0.0);
    }
    c
}

struct Draw {
    vertices: Range<u32>,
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
    device: Device,
    queue: Queue,
    size: Extent3d,
    pitch: u32,
    output: Texture,
    readback: Buffer,
    shadow: TextureView,
    color: TextureView,
    depth: TextureView,
    resolved: TextureView,
    exposure: TextureView,
    shadows: Stage,
    sky: Stage,
    opaque: Stage,
    glass: Stage,
    accumulate: Stage,
    display: Stage,
    vertices: Buffer,
    camera: Buffer,
    objects: Buffer,
    data: Vec<[f32; 28]>,
    draws: Vec<Draw>,
    solid: Vec<u32>,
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
            || meshes.len() > limits.max_storage_buffer_binding_size as usize / 112
        {
            return Err("film exceeds GPU buffer limits".into());
        }

        let mut vertices = Vec::new();
        let mut data = Vec::new();
        let mut draws: Vec<Draw> = Vec::new();
        let mut solid = Vec::new();
        let mut transparent = Vec::new();
        let mut moving = Vec::new();
        for (i, mesh) in meshes.into_iter().enumerate() {
            let shared = match mesh.of {
                Some(j) if j < i && mesh.positions.is_empty() => {
                    Some((draws[j].vertices.clone(), draws[j].center))
                }
                Some(_) => return Err(format!("mesh {i}: of must name an earlier mesh and carry no triangles").into()),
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
            draws.push(Draw {
                vertices: range,
                center,
            });
            // Object in lit.wgsl: column-major model, linear tint/alpha, surface, emission.
            let mut object = [0.0; 28];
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
        let camera = buffer(CAMERA_FLOATS as u64 * 4, BufferUsages::UNIFORM | BufferUsages::COPY_DST);
        let objects = buffer(
            data.len() as u64 * 112,
            BufferUsages::STORAGE | BufferUsages::COPY_DST,
        );
        let readback = buffer(bytes, BufferUsages::MAP_READ | BufferUsages::COPY_DST);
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
        ];
        let shadows = stage("shadow_vs", None, &mesh_layout, Some(true), 1, HDR, None, &scene[..2]);
        let opaque = stage("vs", Some("shade"), &mesh_layout, Some(true), MSAA, HDR, None, &scene);
        let sky = stage("sky_vs", Some("sky"), &[], Some(false), MSAA, HDR, None, &scene[1..2]);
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
                BindGroupEntry {
                    binding: 4,
                    resource: BindingResource::TextureView(&resolved),
                },
            ],
        );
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
            ],
        );

        Ok(Self {
            device,
            queue,
            size,
            pitch,
            output,
            readback,
            shadow,
            color,
            depth,
            resolved,
            exposure,
            shadows,
            sky,
            opaque,
            glass,
            accumulate,
            display,
            vertices,
            camera,
            objects,
            data,
            draws,
            solid,
            transparent,
            moving,
        })
    }

    pub fn render(&mut self, samples: &[Sample], rgba: &mut [u8]) -> Result<()> {
        let row = self.size.width as usize * 4;
        if samples.is_empty() || rgba.len() != row * self.size.height as usize {
            return Err("expected temporal samples and a full RGBA frame".into());
        }
        if samples
            .iter()
            .any(|s| s.models.len() != self.moving.len() || s.glow.len() != self.data.len())
        {
            return Err("each sample requires a model per moving mesh and a glow per mesh".into());
        }
        for (index, sample) in samples.iter().enumerate() {
            if sample.light.lamps.len() > 4 {
                return Err("a sample takes at most four lamps".into());
            }
            let camera = camera_block(sample, 1.0 / samples.len() as f32, self.size);
            self.queue
                .write_buffer(&self.camera, 0, bytemuck::cast_slice(&camera));
            for (k, &i) in self.moving.iter().enumerate() {
                self.data[i][..16].copy_from_slice(&sample.models[k]);
            }
            for (object, glow) in self.data.iter_mut().zip(&sample.glow) {
                object[24] = *glow;
            }
            self.queue
                .write_buffer(&self.objects, 0, bytemuck::cast_slice(&self.data));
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
            let mut encoder = self.device.create_command_encoder(&Default::default());
            let fog = linear(sample.light.horizon);
            self.geometry(&mut encoder, true, fog);
            self.geometry(&mut encoder, false, fog);
            let load = if index == 0 {
                LoadOp::Clear(Color::TRANSPARENT)
            } else {
                LoadOp::Load
            };
            Self::fullscreen(&mut encoder, &self.accumulate, &self.exposure, load);
            if index + 1 == samples.len() {
                Self::fullscreen(
                    &mut encoder,
                    &self.display,
                    &self.output.create_view(&Default::default()),
                    LoadOp::Clear(Color::BLACK),
                );
                encoder.copy_texture_to_buffer(
                    self.output.as_image_copy(),
                    ImageCopyBuffer {
                        buffer: &self.readback,
                        layout: ImageDataLayout {
                            offset: 0,
                            bytes_per_row: Some(self.pitch),
                            rows_per_image: None,
                        },
                    },
                    self.size,
                );
            }
            self.queue.submit(Some(encoder.finish()));
        }
        let slice = self.readback.slice(..);
        let (tx, rx) = mpsc::channel();
        slice.map_async(MapMode::Read, move |result| {
            let _ = tx.send(result);
        });
        self.device.poll(Maintain::Wait);
        rx.recv()??;
        {
            let mapped = slice.get_mapped_range();
            for (dst, src) in rgba
                .chunks_exact_mut(row)
                .zip(mapped.chunks_exact(self.pitch as usize))
            {
                dst.copy_from_slice(&src[..row]);
            }
        }
        self.readback.unmap();
        Ok(())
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
        pass.set_vertex_buffer(0, self.vertices.slice(..));
        let first = if shadow { &self.shadows } else { &self.opaque };
        first.bind(&mut pass);
        for &i in &self.solid {
            pass.draw(self.draws[i as usize].vertices.clone(), i..i + 1);
        }
        if !shadow && !self.transparent.is_empty() {
            self.glass.bind(&mut pass);
            for &i in &self.transparent {
                pass.draw(self.draws[i as usize].vertices.clone(), i..i + 1);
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
}
