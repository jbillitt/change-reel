@group(0) @binding(0) var<uniform> camera: mat4x4<f32>;

struct Vertex {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
}

@vertex
fn vs(@location(0) position: vec3<f32>, @location(1) color: vec3<f32>) -> Vertex {
    var clip = camera * vec4<f32>(position, 1.0);
    // WebGL clips z to [-w, w]; WebGPU clips it to [0, w].
    clip.z = (clip.z + clip.w) * 0.5;
    return Vertex(clip, color);
}

@fragment
fn fs(vertex: Vertex) -> @location(0) vec4<f32> {
    return vec4<f32>(vertex.color, 1.0);
}
