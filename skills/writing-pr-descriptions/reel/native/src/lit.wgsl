struct Object {
    model: mat4x4f,
    tint: vec4f,
    surface: vec4f, // metalness, roughness, clearcoat, wood
    emission: vec4f,
}

struct Camera {
    projection_view: mat4x4f,
    eye_weight: vec4f,
}

@group(0) @binding(0) var<storage, read> objects: array<Object>;
@group(0) @binding(1) var<uniform> camera: Camera;
@group(0) @binding(2) var shadows: texture_depth_2d;
@group(0) @binding(3) var pcf: sampler_comparison;
@group(0) @binding(4) var image: texture_2d<f32>;

const KEY = vec3f(-0.48, 0.64, 0.6);
const RIGHT = vec3f(0.8, 0.6, 0.0);
const UP = vec3f(-0.36, 0.48, -0.8);
const BACKDROP = vec3f(0.012, 0.008, 0.006);

// Fixed orthographic key projection keeps texels stable as the camera moves.
fn light_clip(p: vec3f) -> vec3f {
    return vec3f(dot(p, RIGHT) / 7.0, dot(p, UP) / 7.0, 0.5 - dot(p, KEY) / 30.0);
}

@vertex
fn shadow_vs(@location(0) pos: vec3f, @builtin(instance_index) id: u32) -> @builtin(position) vec4f {
    return vec4f(light_clip((objects[id].model * vec4f(pos, 1.0)).xyz), 1.0);
}

struct Vertex {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,
    @location(3) @interpolate(flat) id: u32,
}

@vertex
fn vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @builtin(instance_index) id: u32) -> Vertex {
    let m = objects[id].model;
    let p = m * vec4f(pos, 1.0);
    var clip = camera.projection_view * p;
    clip.z = (clip.z + clip.w) * 0.5; // WebGL [-w,w] to WebGPU [0,w].
    let a = m[0].xyz;
    let b = m[1].xyz;
    let c = m[2].xyz;
    // Inverse transpose up to sign; the fragment normal is face-forwarded.
    let transform = mat3x3f(cross(b,c), cross(c,a), cross(a,b));
    return Vertex(clip, p.xyz, normalize(transform * normal), pos, id);
}

fn visibility(p: vec3f, n: vec3f) -> f32 {
    let q = light_clip(p + n * 0.016);
    let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
    let edge = max(abs(q.x), abs(q.y));
    if edge >= 1.0 || q.z < 0.0 || q.z > 1.0 { return 1.0; }
    var lit = 0.0;
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let offset = vec2f(f32(x), f32(y)) * (1.4 / 2048.0);
            lit += textureSampleCompareLevel(shadows, pcf, uv + offset, q.z - 0.00022);
        }
    }
    return mix(lit / 9.0, 1.0, smoothstep(0.94, 1.0, edge));
}

fn hash(p: vec2f) -> f32 {
    var q = fract(p.xyx * vec3f(0.1031, 0.1030, 0.0973));
    q += vec3f(dot(q, q.yzx + 33.33));
    return fract((q.x + q.y) * q.z);
}

fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let t = smoothstep(vec2f(0.0), vec2f(1.0), fract(p));
    return mix(mix(hash(i), hash(i + vec2f(1,0)), t.x),
               mix(hash(i + vec2f(0,1)), hash(i + 1.0), t.x), t.y);
}

fn grain(p: vec3f, footprint: f32) -> f32 {
    let uv = vec2f(p.x, p.z + p.y * 0.83);
    let warp = noise(uv * vec2f(0.7, 1.8));
    let rings = uv.y + warp * 0.13 + noise(uv * vec2f(2, 5)) * 0.012;
    let fine = noise(vec2f(p.x * 5.0, rings * 180.0)) - 0.5;
    return 0.72 + 0.5 * noise(vec2f(p.x, rings * 27.0))
        + 0.32 * fine * (1.0 - smoothstep(0.003, 0.02, footprint))
        + 0.09 * sin(rings * 115.0);
}

// Broad horizon, warm ceiling softbox and cool vertical strip lights.
fn studio(r: vec3f, rough: f32) -> vec3f {
    let blur = rough * rough;
    let sky = mix(vec3f(0.095,0.048,0.023), vec3f(0.32,0.34,0.4),
                  smoothstep(-0.1 - blur, 0.22 + blur, r.y));
    let box = smoothstep(0.71 - 0.5 * blur, 0.8 + 0.2 * blur, r.y);
    let stripe = 1.0 - smoothstep(0.06, 0.12 + blur, abs(r.z - 0.3));
    let side = mix(vec3f(2.8,1.85,1.12), vec3f(1.2,2.1,3.3), smoothstep(-0.2, 0.2, r.x));
    let front = smoothstep(0.94 - blur, 0.995, dot(r, vec3f(-0.48,0.36,0.8)));
    return sky + (vec3f(2.6,2.25,1.9) * box + side * stripe + vec3f(3.0,2.4,1.8) * front)
        / (1.0 + 10.0 * blur);
}

fn fresnel(f0: vec3f, cosine: f32) -> vec3f {
    let x = 1.0 - saturate(cosine);
    return f0 + (1.0 - f0) * (x*x*x*x*x);
}

fn ggx(nh: f32, nv: f32, nl: f32, rough: f32) -> f32 {
    let alpha = rough * rough;
    let a2 = alpha * alpha;
    let d = (nh * a2 - nh) * nh + 1.0;
    let k = alpha * 0.5;
    let g = (nv * (1.0-k) + k) * (nl * (1.0-k) + k);
    return a2 / max(0.0000001, 4.0 * d * d * g);
}

fn direct(n: vec3f, v: vec3f, l: vec3f, diffuse: vec3f, f0: vec3f, rough: f32, coat: f32) -> vec3f {
    let h = normalize(l + v);
    let nl = saturate(dot(n, l));
    let nv = saturate(dot(n, v));
    let nh = saturate(dot(n, h));
    let f = fresnel(f0, dot(v, h));
    let spec = f * ggx(nh, nv, nl, max(0.17, rough));
    let varnish = coat * fresnel(vec3f(0.04), dot(v, h));
    return nl * (((1.0-f)*diffuse + spec) * (1.0-varnish) + varnish * ggx(nh,nv,nl,0.21));
}

@fragment
fn shade(input: Vertex) -> @location(0) vec4f {
    let obj = objects[input.id];
    let v = normalize(camera.eye_weight.xyz - input.world);
    let n = faceForward(normalize(input.normal), -v, input.normal);
    let nv = saturate(dot(n, v));
    let r = reflect(-v, n);
    let metal = saturate(obj.surface.x);
    let rough = clamp(obj.surface.y, 0.03, 1.0);
    let coat = saturate(obj.surface.z);
    let footprint = length(fwidth(input.local));
    var tint = obj.tint.rgb;
    if obj.surface.w > 0.0 {
        tint *= mix(1.0, grain(input.local, footprint), saturate(obj.surface.w));
    }
    let diffuse = tint * (1.0-metal);
    let f0 = mix(vec3f(0.04), tint, metal);
    let key = direct(n,v,KEY,diffuse,f0,rough,coat) * vec3f(1.38,0.97,0.62);
    let rim = direct(n,v,normalize(vec3f(7,3,-4)),diffuse,f0,rough,coat) * vec3f(0.24,0.44,0.64);
    let ambient = diffuse * mix(vec3f(0.08,0.044,0.026),vec3f(0.33,0.29,0.25),0.5+0.5*n.y);
    let reflection = studio(r,rough) * fresnel(f0,nv) + studio(r,0.2) * coat * fresnel(vec3f(0.04),nv);
    var color = key * visibility(input.world,n) + rim + ambient + reflection;
    var opacity = obj.tint.a;
    if opacity < 1.0 {
        let edge = fresnel(vec3f(0.02),nv).x;
        opacity = mix(opacity, 1.0, edge * min(1.0, opacity * 10.0));
        color += reflection * (1.0-opacity) * 1.8;
    }
    color += tint * max(0.0, obj.emission.x);
    let fog = smoothstep(13.0, 24.0, distance(input.world, camera.eye_weight.xyz));
    return vec4f(mix(color, BACKDROP, fog), opacity);
}

@vertex
fn screen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(uv * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn accumulate(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    return textureLoad(image, vec2i(pos.xy), 0) * camera.eye_weight.w;
}

@fragment
fn display(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy / vec2f(textureDimensions(image)) - 0.5;
    let falloff = 1.0 - 0.56 * dot(uv, uv);
    let x = textureLoad(image, vec2i(pos.xy), 0).rgb * falloff;
    // ACES filmic fit; the sRGB attachment handles the transfer function.
    let mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    return vec4f(saturate(mapped), 1.0);
}
