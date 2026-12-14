use std::{env, error::Error, fs, io, io::Write, sync::mpsc};
use wgpu::{util::DeviceExt, *};

mod exposure;

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const COLOR: TextureFormat = TextureFormat::Rgba8Unorm;
const DEPTH: TextureFormat = TextureFormat::Depth32Float;

#[derive(serde::Deserialize)]
struct Scene {
    width: u32,
    height: u32,
    positions: Vec<f32>,
    colors: Vec<f32>,
    frames: Vec<Vec<[f32; 16]>>,
}

fn main() -> Result<()> {
    let mut args = env::args_os().skip(1);
    let (Some(path), None) = (args.next(), args.next()) else {
        return Err("usage: reel-native scene.json".into());
    };
    let scene: Scene = serde_json::from_slice(&fs::read(path)?)?;
    if scene.width == 0
        || scene.height == 0
        || !scene.positions.len().is_multiple_of(9)
        || scene.positions.len() != scene.colors.len()
        || scene
            .frames
            .iter()
            .any(|samples| samples.is_empty() || samples.len() > (u32::MAX / 256) as usize)
    {
        return Err(
            "expected positive dimensions, complete colored triangles and samples per frame".into(),
        );
    }
    pollster::block_on(render(scene))
}

async fn render(scene: Scene) -> Result<()> {
    let adapter = Instance::default()
        .request_adapter(&RequestAdapterOptions {
            power_preference: PowerPreference::HighPerformance,
            ..Default::default()
        })
        .await
        .ok_or("no hardware or software WebGPU adapter available")?;
    eprintln!("reel-native: {}", adapter.get_info().name);
    let (device, queue) = adapter
        .request_device(&DeviceDescriptor::default(), None)
        .await?;
    let size = Extent3d {
        width: scene.width,
        height: scene.height,
        depth_or_array_layers: 1,
    };
    let texture = |format, usage| {
        device.create_texture(&TextureDescriptor {
            label: None,
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: TextureDimension::D2,
            format,
            usage,
            view_formats: &[],
        })
    };
    let target = texture(
        COLOR,
        TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
    );
    let view = target.create_view(&Default::default());
    let depth = texture(DEPTH, TextureUsages::RENDER_ATTACHMENT).create_view(&Default::default());
    let row = scene.width * 4;
    let pitch = row.next_multiple_of(COPY_BYTES_PER_ROW_ALIGNMENT);
    let readback = device.create_buffer(&BufferDescriptor {
        label: None,
        size: u64::from(pitch) * u64::from(scene.height),
        usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let shader = device.create_shader_module(include_wgsl!("scene.wgsl"));
    let layout = |attributes| VertexBufferLayout {
        array_stride: 12,
        step_mode: VertexStepMode::Vertex,
        attributes,
    };
    let pipeline = device.create_render_pipeline(&RenderPipelineDescriptor {
        label: None,
        layout: None,
        vertex: VertexState {
            module: &shader,
            entry_point: "vs",
            buffers: &[
                layout(&vertex_attr_array![0 => Float32x3]),
                layout(&vertex_attr_array![1 => Float32x3]),
            ],
            compilation_options: Default::default(),
        },
        primitive: PrimitiveState::default(),
        depth_stencil: Some(DepthStencilState {
            format: DEPTH,
            depth_write_enabled: true,
            depth_compare: CompareFunction::LessEqual,
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        fragment: Some(FragmentState {
            module: &shader,
            entry_point: "fs",
            targets: &[Some(COLOR.into())],
            compilation_options: Default::default(),
        }),
        multiview: None,
    });
    let vertices = |values: &[f32]| {
        device.create_buffer_init(&util::BufferInitDescriptor {
            label: None,
            contents: bytemuck::cast_slice(values),
            usage: BufferUsages::VERTEX,
        })
    };
    let positions = vertices(&scene.positions);
    let colors = vertices(&scene.colors);
    let camera = device.create_buffer(&BufferDescriptor {
        label: None,
        size: 64,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let group = device.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[BindGroupEntry {
            binding: 0,
            resource: camera.as_entire_binding(),
        }],
    });

    let mut stdout = io::stdout().lock();
    let mut sums = vec![0u32; row as usize * scene.height as usize];
    let mut pixels = vec![0u8; sums.len()];
    for samples in scene.frames {
        let count = u32::try_from(samples.len())?;
        sums.fill(0);
        for matrix in samples {
            queue.write_buffer(&camera, 0, bytemuck::cast_slice(&matrix));
            let mut encoder = device.create_command_encoder(&Default::default());
            {
                let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
                    label: None,
                    color_attachments: &[Some(RenderPassColorAttachment {
                        view: &view,
                        resolve_target: None,
                        ops: Operations {
                            load: LoadOp::Clear(Color {
                                r: 10.0 / 255.0,
                                g: 15.0 / 255.0,
                                b: 28.0 / 255.0,
                                a: 1.0,
                            }),
                            store: StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: Some(RenderPassDepthStencilAttachment {
                        view: &depth,
                        depth_ops: Some(Operations {
                            load: LoadOp::Clear(1.0),
                            store: StoreOp::Discard,
                        }),
                        stencil_ops: None,
                    }),
                    timestamp_writes: None,
                    occlusion_query_set: None,
                });
                if !scene.positions.is_empty() {
                    pass.set_pipeline(&pipeline);
                    pass.set_bind_group(0, &group, &[]);
                    pass.set_vertex_buffer(0, positions.slice(..));
                    pass.set_vertex_buffer(1, colors.slice(..));
                    pass.draw(0..(scene.positions.len() / 3) as u32, 0..1);
                }
            }
            encoder.copy_texture_to_buffer(
                target.as_image_copy(),
                ImageCopyBuffer {
                    buffer: &readback,
                    layout: ImageDataLayout {
                        offset: 0,
                        bytes_per_row: Some(pitch),
                        rows_per_image: None,
                    },
                },
                size,
            );
            queue.submit([encoder.finish()]);
            let slice = readback.slice(..);
            let (tx, rx) = mpsc::channel();
            slice.map_async(MapMode::Read, move |result| tx.send(result).unwrap());
            device.poll(Maintain::Wait);
            rx.recv()??;
            exposure::add(
                &mut sums,
                &slice.get_mapped_range(),
                row as usize,
                pitch as usize,
            );
            readback.unmap();
        }
        exposure::resolve(&mut pixels, &sums, count);
        stdout.write_all(&pixels)?;
    }
    Ok(stdout.flush()?)
}
