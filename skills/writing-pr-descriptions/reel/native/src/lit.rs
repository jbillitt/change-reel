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
}

#[derive(serde::Deserialize)]
pub struct Sample {
    pub camera: [f32; 16],
    pub eye: [f32; 3],
    pub models: Vec<[f32; 16]>,
    pub glow: Vec<f32>,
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
        let mut draws = Vec::new();
        let mut solid = Vec::new();
        let mut transparent = Vec::new();
        for (i, mesh) in meshes.into_iter().enumerate() {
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
            draws.push(Draw {
                vertices: start as u32..end as u32,
                center: std::array::from_fn(|k| (low[k] + high[k]) * 0.5),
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
        let camera = buffer(80, BufferUsages::UNIFORM | BufferUsages::COPY_DST);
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
                    buffers: if depth_write.is_some() {
                        &mesh_layout
                    } else {
                        &[]
                    },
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
        let shadows = stage("shadow_vs", None, Some(true), 1, HDR, None, &scene[..1]);
        let opaque = stage("vs", Some("shade"), Some(true), MSAA, HDR, None, &scene);
        let glass = stage(
            "vs",
            Some("shade"),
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
            None,
            1,
            DISPLAY,
            None,
            &[BindGroupEntry {
                binding: 4,
                resource: BindingResource::TextureView(&exposure),
            }],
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
        })
    }

    pub fn render(&mut self, samples: &[Sample], rgba: &mut [u8]) -> Result<()> {
        let row = self.size.width as usize * 4;
        if samples.is_empty() || rgba.len() != row * self.size.height as usize {
            return Err("expected temporal samples and a full RGBA frame".into());
        }
        if samples
            .iter()
            .any(|s| s.models.len() != self.data.len() || s.glow.len() != self.data.len())
        {
            return Err("each sample requires one model and glow per mesh".into());
        }
        for (index, sample) in samples.iter().enumerate() {
            let mut camera = [0.0; 20];
            camera[..16].copy_from_slice(&sample.camera);
            camera[16..19].copy_from_slice(&sample.eye);
            camera[19] = 1.0 / samples.len() as f32;
            self.queue
                .write_buffer(&self.camera, 0, bytemuck::cast_slice(&camera));
            for (i, object) in self.data.iter_mut().enumerate() {
                object[..16].copy_from_slice(&sample.models[i]);
                object[24] = sample.glow[i];
            }
            self.queue
                .write_buffer(&self.objects, 0, bytemuck::cast_slice(&self.data));
            // Projected w is view-space depth for a WebGL perspective camera.
            let depth = |i: &u32| {
                let [x, y, z] = self.draws[*i as usize].center;
                let m = &sample.models[*i as usize];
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
            self.geometry(&mut encoder, true);
            self.geometry(&mut encoder, false);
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

    fn geometry(&self, encoder: &mut CommandEncoder, shadow: bool) {
        let colors = [Some(RenderPassColorAttachment {
            view: &self.color,
            resolve_target: Some(&self.resolved),
            ops: Operations {
                load: LoadOp::Clear(Color {
                    r: 0.012,
                    g: 0.008,
                    b: 0.006,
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
