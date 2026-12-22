struct Object {
    model: mat4x4f,
    tint: vec4f,
    surface: vec4f, // metalness, roughness, clearcoat, wood
    emission: vec4f, // glow, finish (1 weave, 2 stone, 3 skin, 4 face, 5 hair, 6 pelt, 7 crowd, 8 sclera, 9 iris, 10 cornea, 11 ear), pose, hinge distance
    crowd: vec4f,    // members, layout (0 field, 1 stands, 2 stream, 3 cloud, 4 heap), spacing, columns or lanes
    look: vec4f,     // seed, variation, bob, speed
    motion: vec4f,   // clock, members shown, stream length, 1 for a crowd
}

// A crowd draw sets the top bit of instance_index: 11 bits name the object, 20 bits the member.
const CROWD: u32 = 0x80000000u;
fn object_of(instance: u32) -> u32 { return select(instance, (instance >> 20u) & 0x7ffu, instance >= CROWD); }

fn mix_hash(n: u32, salt: f32) -> f32 {
    var x = n * 747796405u + 2891336453u + u32(salt * 977.0);
    x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
    return f32((x >> 22u) ^ x) / 4294967295.0;
}

struct Member { offset: vec3f, yaw: f32, scale: f32, variety: vec3f }

// Where member k of a crowd stands, which way it faces, its size and its colour, from the reel clock.
fn member(id: u32, instance: u32) -> Member {
    let o = objects[id];
    if instance < CROWD { return Member(vec3f(0.0), 0.0, 1.0, vec3f(1.0)); }
    let k = instance & 0xfffffu;
    let f = f32(k);
    let seed = o.look.x;
    let spacing = o.crowd.z;
    let wide = max(1.0, o.crowd.w);
    let time = o.motion.x;
    let jitter = vec3f(mix_hash(k, seed + 1.0) - 0.5, 0.0, mix_hash(k, seed + 2.0) - 0.5) * spacing * 0.45;
    var p = vec3f(0.0);
    var yaw = (mix_hash(k, seed + 3.0) - 0.5) * 0.9;
    let form = u32(o.crowd.y + 0.5);
    if form == 0u {
        // Sunflower spiral: even density that grows outward as members arrive.
        let r = spacing * 0.62 * sqrt(f + 0.5);
        let a = f * 2.39996323;
        p = vec3f(r * cos(a), 0.0, r * sin(a)) + jitter;
        yaw = (mix_hash(k, seed + 3.0) - 0.5) * 6.28318;
    } else if form == 1u {
        // Raked stands facing +z, each row higher and further back.
        let row = floor(f / wide);
        let col = f - row * wide;
        p = vec3f((col - (wide - 1.0) * 0.5 + (row % 2.0) * 0.5) * spacing, row * spacing * 0.55, -row * spacing * 1.1) + jitter * 0.4;
    } else if form == 2u {
        // Lanes that flow along +z and wrap at the ends of the stream.
        let lane = f % wide;
        let n = floor(f / wide);
        let per = max(1.0, ceil(o.crowd.x / wide));
        let length = max(spacing, o.motion.z);
        let z = fract(n / per + mix_hash(k, seed + 4.0) * 0.35 / per + time * o.look.w / length) * length - length * 0.5;
        p = vec3f((lane - (wide - 1.0) * 0.5) * spacing, 0.0, z) + vec3f(jitter.x, 0.0, 0.0);
        yaw = (mix_hash(k, seed + 3.0) - 0.5) * 0.25;
    } else if form == 4u {
        // A heap: each arrival lands somewhere on the cone the earlier ones built.
        let rim = spacing * 0.8 * pow(f + 0.5, 1.0 / 3.0);
        let d = rim * sqrt(mix_hash(k, seed + 10.0));
        let a = mix_hash(k, seed + 11.0) * 6.28318;
        p = vec3f(d * cos(a), (rim - d) * 0.7, d * sin(a));
        yaw = (mix_hash(k, seed + 3.0) - 0.5) * 6.28318;
    } else {
        // A cloud: a filled ball that drifts.
        let r = spacing * 0.62 * pow(f + 0.5, 1.0 / 3.0) * pow(mix_hash(k, seed + 12.0), 0.25);
        let y = 2.0 * mix_hash(k, seed + 10.0) - 1.0;
        let a = mix_hash(k, seed + 11.0) * 6.28318;
        let ring = sqrt(max(0.0, 1.0 - y * y));
        p = vec3f(ring * cos(a), y, ring * sin(a)) * r;
        p += vec3f(sin(time * 0.7 + f), cos(time * 0.9 + f * 1.3), sin(time * 0.5 + f * 0.7)) * spacing * 0.12;
        yaw = (mix_hash(k, seed + 3.0) - 0.5) * 6.28318;
    }
    // A bounce on the member's own phase, like a cheering crowd.
    let phase = mix_hash(k, seed + 5.0) * 6.28318;
    p.y += o.look.z * abs(sin(time * 5.0 * max(0.2, o.look.w) + phase));
    let v = o.look.y;
    var scale = 1.0 + v * (mix_hash(k, seed + 6.0) - 0.5) * 0.5;
    // Members beyond the count shown are not there yet; the newest grows in.
    scale *= saturate(o.motion.y - f);
    // Mostly lighter and darker, with a little hue: a crowd of one colour family, not confetti.
    let hue = vec3f(mix_hash(k, seed + 7.0), mix_hash(k, seed + 8.0), mix_hash(k, seed + 9.0)) - 0.5;
    let variety = vec3f(1.0 + v * (mix_hash(k, seed + 13.0) - 0.5) * 0.9) + v * hue * 0.45;
    return Member(p, yaw, scale, max(variety, vec3f(0.15)));
}

fn rotate_y(v: vec3f, a: f32) -> vec3f {
    let c = cos(a);
    let s = sin(a);
    return vec3f(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

struct Camera {
    projection_view: mat4x4f,
    inverse: mat4x4f,
    eye_weight: vec4f,
    key: vec4f,       // direction to the key, w = shadow extent
    key_color: vec4f, // w = exposure
    rim: vec4f,       // w = studio reflections
    rim_color: vec4f, // w = sky reflections
    ground: vec4f,    // ambient from below, w = sun disc
    above: vec4f,     // ambient from above, w = stars
    zenith: vec4f,    // w = fog start
    horizon: vec4f,   // w = fog end
    centre: vec4f,    // shadow centre, w = bloom
    grade: vec4f,     // warmth, contrast, saturation, vignette
    film: vec4f,      // grain, seed, letterbox, lamp count
    screen: vec4f,    // width, height, kicker, occlusion strength
    lamps: array<vec4f, 8>,
    style: vec4f,     // outline, cel bands, palette mix, paper texture
    ink: vec4f,       // outline colour, w = tilt-shift blur
    shade: vec4f,     // palette: dark stop, w = haze in the key light
    mid: vec4f,       // palette: middle stop
    light: vec4f,     // palette: light stop
    pattern: vec4f,   // scanlines, ruled lines, halftone, misregistration
}

@group(0) @binding(0) var<storage, read> objects: array<Object>;
@group(0) @binding(1) var<uniform> camera: Camera;
@group(0) @binding(2) var shadows: texture_depth_2d;
@group(0) @binding(3) var pcf: sampler_comparison;
@group(0) @binding(4) var image: texture_2d<f32>;
@group(0) @binding(5) var bilinear: sampler;
@group(0) @binding(6) var glow: texture_2d<f32>;
@group(0) @binding(7) var skin_tile: texture_2d<f32>;
@group(0) @binding(8) var skin_repeat: sampler;
@group(0) @binding(9) var cavity: texture_2d<f32>;
@group(0) @binding(10) var scene_depth: texture_depth_2d;

// Orthographic key projection around a fixed centre keeps texels stable as the camera moves.
fn light_clip(p: vec3f) -> vec3f {
    let k = camera.key.xyz;
    var side = cross(k, vec3f(0.0, 0.0, 1.0));
    if length(side) < 0.05 { side = cross(k, vec3f(0.0, 1.0, 0.0)); }
    let right = normalize(side);
    let up = cross(k, right);
    let d = p - camera.centre.xyz;
    let extent = camera.key.w;
    return vec3f(dot(d, right) / extent, dot(d, up) / extent, 0.5 - dot(d, k) / (extent * 4.3));
}

fn sky_color(dir: vec3f) -> vec3f {
    let h = dir.y;
    var c = mix(camera.horizon.rgb, camera.zenith.rgb, smoothstep(-0.02, 0.55, h));
    c = mix(c, camera.horizon.rgb * 0.55, smoothstep(0.0, -0.3, h));
    let s = max(dot(dir, camera.key.xyz), 0.0);
    c += camera.key_color.rgb * camera.ground.w * (pow(s, 1800.0) * 60.0 + pow(s, 24.0) * 0.4 + pow(s, 4.0) * 0.06);
    if camera.above.w > 0.0 && h > -0.05 {
        let q = dir * 260.0;
        let cell = floor(q);
        let r = hash(cell.xy + cell.z * 17.31);
        let f = fract(q) - 0.5;
        let point = 1.0 - smoothstep(0.08, 0.32, length(f));
        c += vec3f(0.9, 0.95, 1.0) * camera.above.w * point * step(0.992, r) * (r - 0.992) * 160.0;
    }
    return c;
}

struct Surface {
    p: vec3f,
    n: vec3f,
}

fn rotate_x(p: vec3f, cs: vec2f) -> vec3f {
    return vec3f(p.x, p.yz * cs.x + vec2f(-p.z, p.y) * cs.y);
}

fn posed(pos: vec3f, normal: vec3f, id: u32) -> Surface {
    let params = objects[id].emission;
    let open = params.z;
    let hinge = params.w;
    if hinge > 0.0 {
        var p = pos;
        var angle = open;
        var width = 0.105;
        if hinge < 0.1 {
            width = 0.021;
            let index = 1.0 - smoothstep(0.009, 0.018, abs(pos.x + 0.034));
            let point = max(open, 0.0);
            angle = min(open, -0.38) - point * (0.92 - 1.3 * index);
            let thumb = smoothstep(0.039, 0.053, -pos.x) * smoothstep(0.0, 0.02, pos.z);
            p.y += 0.044 * point * thumb;
            angle *= 1.0 - thumb;
        } else {
            let flex = min(1.0, abs(angle) * 0.62);
            let belly = 1.0 - smoothstep(0.0, 0.14, abs(pos.y + hinge * 0.53));
            let inner = saturate(-sign(angle) * pos.z * 15.0);
            let crease = 1.0 - smoothstep(0.0, 0.041, abs(pos.y + hinge));
            p.z += flex * (0.011 * belly * saturate(pos.z * 14.0) + sign(angle) * 0.019 * inner * crease);
            p.x *= 1.0 + flex * (0.055 * belly + 0.09 * crease);
            if hinge > 0.4 {
                // A folded, nearly horizontal thigh flattens against the seat.
                let seated = flex * smoothstep(0.88,0.99,normalize(objects[id].model[2].xyz).y);
                let contact = seated * belly * smoothstep(0.035,0.085,-pos.z);
                p.z += 0.018 * contact;
                p.x *= 1.0 + 0.12 * contact;
            }
        }
        // Two-bone dual quaternion blend specialised to a local X hinge.
        // Real (s,0,0,c), dual (0,0,hinge*s,0); angles stay in one hemisphere.
        let w = smoothstep(hinge-width, hinge+width, -pos.y);
        let q = normalize(vec2f(mix(1.0, cos(0.5*angle), w), w*sin(0.5*angle)));
        let cs = vec2f(1.0 - 2.0*q.y*q.y, 2.0*q.x*q.y);
        let translation = vec3f(0.0, -q.y, q.x) * (2.0 * hinge * q.y);
        return Surface(rotate_x(p,cs) + translation, rotate_x(normal,cs));
    }
    if open > 0.0 {
        let u = pos.x / 0.045;
        let displacement = open * max(0.0, 1.0 - u*u*u*u);
        let lift = select(0.006, -0.017, pos.y < 0.0) * displacement;
        return Surface(vec3f(pos.x * (1.0 - 0.29 * open), pos.y + lift, pos.z + 0.12 * lift + 0.002 * open * u*u), normal);
    }
    if params.y == 4.0 && pos.z > 0.06 {
        let pad = vec2f(abs(pos.x)-0.09,pos.y-0.15) / vec2f(0.054,0.051);
        let m = objects[id].model;
        let down = -vec3f(m[0].y,m[1].y,m[2].y);
        let gravity = down * inverseSqrt(max(1e-8,dot(down,down)));
        return Surface(pos + gravity * (0.0025 * saturate(1.0-dot(pad,pad))),normal);
    }
    return Surface(pos,normal);
}

@vertex
fn shadow_vs(@location(0) pos: vec3f, @builtin(instance_index) instance: u32) -> @builtin(position) vec4f {
    let id = object_of(instance);
    let who = member(id, instance);
    let local = rotate_y(posed(pos, vec3f(0.0), id).p * who.scale, who.yaw) + who.offset;
    return vec4f(light_clip((objects[id].model * vec4f(local, 1.0)).xyz), 1.0);
}

struct Vertex {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,
    @location(3) @interpolate(flat) id: u32,
    @location(4) @interpolate(flat) variety: vec3f,
}

@vertex
fn vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @builtin(instance_index) instance: u32) -> Vertex {
    let id = object_of(instance);
    let m = objects[id].model;
    let who = member(id, instance);
    let skin = posed(pos, normal, id);
    let p = m * vec4f(rotate_y(skin.p * who.scale, who.yaw) + who.offset, 1.0);
    var clip = camera.projection_view * p;
    clip.z = (clip.z + clip.w) * 0.5; // WebGL [-w,w] to WebGPU [0,w].
    let a = m[0].xyz;
    let b = m[1].xyz;
    let c = m[2].xyz;
    // Inverse transpose up to sign; the fragment normal is face-forwarded.
    let transform = mat3x3f(cross(b,c), cross(c,a), cross(a,b));
    return Vertex(clip, p.xyz, normalize(transform * rotate_y(skin.n, who.yaw)), pos, id, who.variety);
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
fn studio_env(r: vec3f, rough: f32) -> vec3f {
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

fn studio(r: vec3f, rough: f32) -> vec3f {
    let soft = sky_color(normalize(r + vec3f(0.0, rough * 0.5, 0.0))) * (1.0 - 0.6 * rough);
    return studio_env(r, rough) * camera.rim.w + soft * camera.rim_color.w;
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

fn pore_corner(cell: vec3f, d: vec3f) -> vec3f {
    var g = fract(cell * vec3f(0.1031,0.1137,0.0973));
    g += vec3f(dot(g,g.yzx + 31.13));
    g = fract((g.xyz + g.yzx) * g.zxy) - 0.5;
    let t = max(0.0, 0.6 - dot(d,d));
    return t*t*t * (t*g - 8.0*d*dot(g,d));
}

// Analytic gradient of 3D simplex noise: no neighbouring texture reads.
fn pores3(p: vec3f) -> vec3f {
    let cell = floor(p + dot(p,vec3f(1.0/3.0)));
    let d = p - cell + dot(cell,vec3f(1.0/6.0));
    let order = step(d.yzx,d);
    let a = min(order,1.0-order.zxy);
    let b = max(order,1.0-order.zxy);
    return pore_corner(cell,d) + pore_corner(cell+a,d-a+1.0/6.0)
         + pore_corner(cell+b,d-b+1.0/3.0) + pore_corner(cell+1.0,d-0.5);
}

fn direct(n: vec3f, v: vec3f, l: vec3f, diffuse: vec3f, f0: vec3f, rough: f32, coat: f32, tissue: f32) -> vec3f {
    let h = normalize(l + v);
    let nl = saturate(dot(n, l));
    let nv = saturate(dot(n, v));
    let nh = saturate(dot(n, h));
    let f = fresnel(f0, dot(v, h));
    let spec = f * ggx(nh, nv, nl, max(0.17, rough));
    let varnish = coat * fresnel(vec3f(0.04), dot(v, h));
    var light = vec3f(nl);
    if tissue > 0.0 {
        // Approximate subsurface diffusion with a wider terminator for red light.
        let width = vec3f(0.44,0.20,0.11);
        let scatter = saturate((dot(n,l) + width) / (1.0 + width));
        light = mix(light, scatter * scatter * (2.0 - scatter), vec3f(0.74,0.54,0.4));
        light += vec3f(0.28,0.064,0.028) * (tissue-1.0) * saturate(-dot(n,l));
    }
    return (light*(1.0-f)*diffuse + nl*spec) * (1.0-varnish) + nl*varnish*ggx(nh,nv,nl,0.21);
}

@fragment
fn shade(input: Vertex) -> @location(0) vec4f {
    let obj = objects[input.id];
    let v = normalize(camera.eye_weight.xyz - input.world);
    var n = faceForward(normalize(input.normal), -v, input.normal);
    let nv = saturate(dot(n, v));
    let ear = obj.emission.y == 11.0;
    let skin = obj.emission.y == 3.0 || obj.emission.y == 4.0 || ear;
    var tissue = select(0.0,1.0,skin);
    if ear {
        tissue += 0.8;
    } else if skin && obj.emission.w > 0.0 {
        tissue += 0.65*smoothstep(0.038,0.076,-input.local.y);
    } else if obj.emission.y == 4.0 {
        let ala = (abs(input.local.x)-0.02)/0.015;
        tissue += 0.42*saturate(1.0-ala*ala)*smoothstep(0.18,0.207,input.local.z);
    }
    var strand = vec3f(0.0);
    let metal = saturate(obj.surface.x);
    var rough = clamp(obj.surface.y, 0.03, 1.0);
    let coat = saturate(obj.surface.z);
    let footprint = length(fwidth(input.local));
    var tint = obj.tint.rgb * input.variety;
    if obj.emission.y == 7.0 {
        // A crowd figure's head part: a skin tone from the member's own variety, not the clothing.
        let tone = saturate(input.variety.x * 0.5);
        tint = mix(vec3f(0.47, 0.25, 0.14), vec3f(0.86, 0.6, 0.46), tone);
    }
    if obj.surface.w > 0.0 {
        tint *= mix(1.0, grain(input.local, footprint), saturate(obj.surface.w));
    }
    // Object-space threads stay attached to moving sleeves. Fade subpixel
    // detail before it can shimmer across shutter samples.
    let pixel = length(fwidth(input.world));
    let local_normal = cross(dpdx(input.local), dpdy(input.local));
    if obj.emission.y > 0.0 {
        let p = input.local * vec3f(length(obj.model[0].xyz), length(obj.model[1].xyz), length(obj.model[2].xyz));
        let uv = p.xy + p.z * vec2f(0.57, 0.83);
        if obj.emission.y == 1.0 {
            let threads = sin(uv * 610.0);
            let weave = threads.x * threads.y * (1.0 - smoothstep(0.002, 0.006, pixel));
            tint *= 1.0 + 0.14 * weave + 0.12 * pow(1.0 - nv, 3.0);
            rough -= 0.065 * weave;
        } else if obj.emission.y == 2.0 {
            let fleck = (noise(uv * 47.0) - 0.5) * (1.0 - smoothstep(0.01, 0.04, pixel));
            tint *= 0.88 + 0.24 * noise(uv * 2.2) + 0.32 * fleck;
            rough = min(1.0, rough + 0.1 * fleck);
        } else if obj.emission.y == 8.0 {
            let corner = smoothstep(0.32,0.95,abs(input.local.x));
            let lid = smoothstep(0.06,0.5,abs(input.local.y));
            let upper = smoothstep(-0.18,0.37,input.local.y);
            tint *= (vec3f(0.68,0.66,0.62) - corner*vec3f(0.06,0.21,0.19) - lid*0.19) * (1.0-0.54*upper);
            rough -= 0.09 * corner;
        } else if obj.emission.y == 9.0 {
            let radius = length(input.local.xz);
            let radial = input.local.xz / max(0.01,radius);
            let fibres = (noise(radial*19.0 + radius*1.4)-0.5) * (1.0-smoothstep(0.04,0.16,footprint));
            tint *= (1.0 + 0.9*fibres) * (1.0 - 0.65*smoothstep(0.76,0.97,radius))
                * (1.0-0.53*smoothstep(-0.15,0.74,-input.local.z));
        } else if obj.emission.y == 5.0 || obj.emission.y == 6.0 {
            let fur = obj.emission.y == 6.0;
            let flow = select(vec3f(0.12,-1.0,-0.35), vec3f(0.0,-0.45,-1.0), fur);
            let axis = (obj.model * vec4f(flow,0.0)).xyz;
            let tangent = axis - n * dot(axis,n);
            let t = tangent * inverseSqrt(max(1e-8,dot(tangent,tangent)));
            let strand_uv = vec2f(p.x + p.y * 0.12, p.z - p.y * 0.35);
            let fibre = noise(strand_uv * vec2f(300,34));
            let threads = noise(strand_uv * vec2f(1120,62)) - 0.5;
            let detail = (1.0 - smoothstep(0.0004,0.002,pixel)) * threads;
            tint *= 1.0 + (fibre - 0.5) * 0.46 * (1.0 - smoothstep(0.002,0.009,pixel)) + 0.46*detail;
            rough = clamp(rough + 0.28*detail,0.36,0.92);
            let th = dot(t,normalize(v+camera.key.xyz)) + 0.09;
            let band = saturate(1.0-th*th);
            strand = (0.016 + 0.09*tint) * (1.0+detail) * pow(band,18.0) * saturate(dot(n,camera.key.xyz)) * camera.key_color.rgb;
        } else if skin && pixel < 0.012 {
            // Blend projections in object space to avoid seams or stretched pores at the temples.
            let weight = local_normal * local_normal;
            let axis = weight / max(1e-24, dot(weight, vec3f(1.0)));
            var tile = p * 7.5;
            if obj.emission.y == 4.0 {
                tile.y += 2.6*p.x*p.x + 0.12*abs(p.x);
            }
            let detail = textureSampleLevel(skin_tile, skin_repeat, tile.yz, 0.0).rg * axis.x
                       + textureSampleLevel(skin_tile, skin_repeat, tile.xz, 0.0).rg * axis.y
                       + textureSampleLevel(skin_tile, skin_repeat, tile.xy, 0.0).rg * axis.z;
            let warmth = (detail.r - 0.48) * (1.0 - smoothstep(0.003, 0.012, pixel));
            let pores = (detail.g - 0.43) * (1.0 - smoothstep(0.001, 0.0035, pixel));
            let pigment = noise(uv*93.0) - 0.5;
            tint *= vec3f(1.0 + 0.12 * pores) + vec3f(0.09, 0.16, 0.22) * warmth
                - vec3f(0.065,0.092,0.105)*pigment*(1.0-smoothstep(0.002,0.008,pixel));
            rough = clamp(rough + 0.26 * pores + 0.16 * warmth, 0.3, 0.85);
            if pixel < 0.0022 {
                let coarse = pores3(tile * vec3f(26,46,33));
                let fine = pores3(tile * vec3f(89,105,98)) * (1.0-smoothstep(0.00025,0.0008,pixel));
                let frame = mat3x3f(normalize(obj.model[0].xyz),normalize(obj.model[1].xyz),normalize(obj.model[2].xyz));
                let bump = frame * (coarse + 0.58*fine) * (0.85 + 1.8 * abs(pores));
                n = normalize(n + (bump - n*dot(n,bump)) * (1.0 - smoothstep(0.0006,0.0022,pixel)));
            }
            if obj.emission.y == 4.0 {
                let x = abs(input.local.x);
                let y = input.local.y;
                let front = smoothstep(0.05,0.14,input.local.z);
                let vascular = (1.0 - smoothstep(0.01,0.079,abs(y-0.154))) * front;
                let forehead = smoothstep(0.223,0.292,y) * front;
                let nose = front * (1.0-smoothstep(0.012,0.045,x)) * smoothstep(0.12,0.15,y) * (1.0-smoothstep(0.2,0.245,y));
                let temple = smoothstep(0.1,0.15,x) * (1.0-smoothstep(0.04,0.1,abs(y-0.234)));
                tint *= 1.0 + vec3f(0.09,-0.04,-0.035)*nose + vec3f(-0.07,-0.015,0.04)*temple;
                rough = clamp(rough - 0.09*nose - 0.045*forehead + 0.04*vascular,0.31,0.85);
                let jaw = 1.0 - smoothstep(0.028,0.115,y);
                tint *= 1.0 + vec3f(0.078,-0.038,-0.045)*vascular + vec3f(0.043,0.017,-0.062)*forehead
                    + vec3f(-0.044,-0.012,0.044)*jaw;
                let q = vec2f(x - 0.015, y - 0.135) / vec2f(0.008, 0.0045);
                let cavity = (1.0 - smoothstep(0.18, 1.3, dot(q,q))) * front;
                let socket = vec2f(x-0.066,y-0.209)/vec2f(0.058,0.038);
                let corner = vec2f(x-0.044,y-0.092)/vec2f(0.014,0.009);
                tint *= (1.0 - 0.89 * cavity) * (1.0 - 0.21 * front *
                    (1.0 - smoothstep(0.24,1.3,min(dot(socket,socket),dot(corner,corner)))));
                rough = mix(rough,0.92,cavity);
            } else if obj.emission.w > 0.0 {
                tint *= 1.0 + vec3f(0.1,-0.046,-0.055)*(1.0-smoothstep(0.0,0.024,abs(input.local.y+0.044)));
            }
        }
    }
    let diffuse = tint * (1.0-metal);
    let r = reflect(-v, n);
    let dielectric = select(0.04,0.008,obj.emission.y == 8.0 || obj.emission.y == 9.0);
    let f0 = mix(vec3f(select(dielectric,0.028,skin)), tint, metal);
    let key = direct(n,v,camera.key.xyz,diffuse,f0,rough,coat,tissue) * camera.key_color.rgb + strand;
    // A kicker is flagged off the floor: level surfaces take its light but not its highlight,
    // which at a grazing angle is a mirror of the lamp whatever the material.
    let level = camera.screen.z * smoothstep(0.92, 0.99, n.y);
    let rim = mix(direct(n,v,camera.rim.xyz,diffuse,f0,rough,coat,tissue), diffuse * saturate(dot(n, camera.rim.xyz)), level)
        * camera.rim_color.rgb;
    let ambient = diffuse * mix(camera.ground.rgb,camera.above.rgb,0.5+0.5*n.y);
    var lamps = vec3f(0.0);
    for (var i = 0u; i < u32(camera.film.w); i++) {
        let at = camera.lamps[i * 2u];
        let to = at.xyz - input.world;
        let d = length(to);
        let fall = saturate(1.0 - d / at.w);
        lamps += direct(n,v,to / max(d, 0.001),diffuse,f0,rough,coat,tissue) * camera.lamps[i * 2u + 1u].rgb
            * fall * fall / (1.0 + d * d);
    }
    let reflection = studio(r,rough) * fresnel(f0,nv) + studio(r,0.2) * coat * fresnel(vec3f(0.04),nv);
    // Occlusion hides the sky and the fill, not the shadowed key. Glass is not in the depth prepass.
    var open = 1.0;
    if camera.screen.w > 0.0 && obj.tint.a >= 1.0 {
        // Four bilinear taps average the 4x4 dither tile of the half-size pass, which removes its pattern.
        let t = 1.0 / vec2f(textureDimensions(cavity));
        let uv = input.clip.xy / camera.screen.xy;
        let hidden = 1.0 - 0.25 * (textureSampleLevel(cavity, bilinear, uv + t * vec2f(-1.5,-1.5), 0.0).r
            + textureSampleLevel(cavity, bilinear, uv + t * vec2f(0.5,-1.5), 0.0).r
            + textureSampleLevel(cavity, bilinear, uv + t * vec2f(-1.5,0.5), 0.0).r
            + textureSampleLevel(cavity, bilinear, uv + t * vec2f(0.5,0.5), 0.0).r);
        open = saturate(1.0 - camera.screen.w * hidden);
    }
    var color = key * visibility(input.world,n) + (rim + lamps) * mix(1.0, open, 0.5) + ambient * open
        + reflection * mix(1.0, open, 0.75);
    var opacity = obj.tint.a;
    if obj.emission.y == 10.0 {
        // Alpha blending must not attenuate the tear film's reflection a second time.
        opacity = fresnel(vec3f(0.025),nv).x;
        let glint = pow(saturate(dot(r,camera.key.xyz)),360.0);
        color = (color + 0.64*glint*camera.key_color.rgb) / max(opacity,0.025);
    } else if opacity < 1.0 {
        let edge = fresnel(vec3f(0.02),nv).x;
        opacity = mix(opacity, 1.0, edge * min(1.0, opacity * 10.0));
        color += reflection * (1.0-opacity) * 1.8;
    }
    color += tint * max(0.0, obj.emission.x);
    let away = input.world - camera.eye_weight.xyz;
    let fog = smoothstep(camera.zenith.w, camera.horizon.w, length(away));
    return vec4f(mix(color, sky_color(normalize(away)), fog), opacity);
}

@vertex
fn sky_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(uv * 2.0 - 1.0, 1.0, 1.0);
}

@fragment
fn sky(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let ndc = vec2f(pos.x / camera.screen.x * 2.0 - 1.0, 1.0 - pos.y / camera.screen.y * 2.0);
    let far = camera.inverse * vec4f(ndc, 1.0, 1.0);
    return vec4f(sky_color(normalize(far.xyz / far.w - camera.eye_weight.xyz)), 1.0);
}

@vertex
fn screen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let uv = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4f(uv * 2.0 - 1.0, 0.0, 1.0);
}

// World position under a pixel of the depth prepass; w is 0 on the sky.
fn seen(pixel: vec2i, size: vec2i) -> vec4f {
    let q = clamp(pixel, vec2i(0), size - 1);
    let z = textureLoad(scene_depth, q, 0);
    let ndc = (vec2f(q) + 0.5) / vec2f(size) * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
    let p = camera.inverse * vec4f(ndc, z * 2.0 - 1.0, 1.0);
    return vec4f(p.xyz / p.w, step(z, 0.9999995));
}

// Ambient occlusion (scalable ambient obscurance): a nearby surface in front of this
// pixel's tangent plane hides part of the sky from it. Twelve taps on a spiral, turned
// per pixel on a 4x4 tile that the lit pass averages away. Drawn once a frame, at half size.
fn cavities(pixel: vec2i, size: vec2i, c: vec4f) -> f32 {
    if c.w == 0.0 || camera.screen.w == 0.0 { return 1.0; }
    // The nearer neighbour on each axis, so the normal does not bend across a silhouette.
    let l = seen(pixel - vec2i(1, 0), size).xyz - c.xyz;
    let r = seen(pixel + vec2i(1, 0), size).xyz - c.xyz;
    let u = seen(pixel - vec2i(0, 1), size).xyz - c.xyz;
    let d = seen(pixel + vec2i(0, 1), size).xyz - c.xyz;
    let dx = select(r, -l, dot(l, l) < dot(r, r));
    let dy = select(d, -u, dot(u, u) < dot(d, d));
    let face = cross(dy, dx);
    if dot(face, face) < 1e-20 { return 1.0; }
    let n = faceForward(normalize(face), c.xyz - camera.eye_weight.xyz, face);
    let m = camera.projection_view;
    let depth = dot(vec4f(m[0][3], m[1][3], m[2][3], m[3][3]), vec4f(c.xyz, 1.0));
    let scale = 0.5 * f32(size.y) * length(vec3f(m[0][1], m[1][1], m[2][1]));
    // Half a metre of reach, capped on screen: a close-up shades pores and collars, not the room.
    let reach = min(0.5 * scale / max(depth, 0.05), 0.11 * f32(size.y));
    if reach < 1.0 { return 1.0; }
    let radius = reach * depth / scale;
    let r2 = radius * radius;
    let bias = 0.03 * radius + 0.0006 * depth;
    var order = array<u32, 16>(0u, 8u, 2u, 10u, 12u, 4u, 14u, 6u, 3u, 11u, 1u, 9u, 15u, 7u, 13u, 5u);
    let cell = order[(u32(pixel.y) & 3u) * 4u + (u32(pixel.x) & 3u)];
    let turn = f32(cell) / 16.0 * 6.2831853;
    let jitter = f32((cell * 5u + 3u) & 15u) / 16.0;
    var sum = 0.0;
    for (var i = 0; i < 12; i++) {
        let a = (f32(i) + jitter) / 12.0;
        let angle = a * 43.9823 + turn; // seven turns
        let q = seen(pixel + vec2i(reach * a * vec2f(cos(angle), sin(angle))), size);
        let v = q.xyz - c.xyz;
        let vv = dot(v, v);
        // The sine of the tap's elevation above the tangent plane, faded out at the reach:
        // the same at any scale, so a shallow step shades less than a wall.
        let f = max(1.0 - vv / r2, 0.0);
        sum += q.w * f * f * max(dot(v, n) - bias, 0.0) * inverseSqrt(vv + 0.0001 * r2);
    }
    return max(0.0, 1.0 - sum * 2.0 / 12.0);
}

// Light shafts: how much of the air between the lens and this pixel the key light reaches, brighter looking towards
// it. Ten shadow-map taps along the ray, started at a different depth in each cell of the 4x4 tile.
fn shafts(pixel: vec2i, c: vec4f) -> f32 {
    if camera.shade.w <= 0.0 { return 0.0; }
    let eye = camera.eye_weight.xyz;
    let away = c.xyz - eye;
    let far = length(away);
    let ray = away / max(far, 0.001);
    let depth = select(camera.key.w * 1.8, min(far, camera.key.w * 1.8), c.w > 0.0);
    let start = f32((u32(pixel.x) & 3u) * 4u + ((u32(pixel.y) * 7u + u32(pixel.x) * 2u) & 3u)) / 16.0;
    var lit = 0.0;
    for (var i = 0; i < 10; i++) {
        let q = light_clip(eye + ray * depth * (f32(i) + start) / 10.0);
        let edge = max(abs(q.x), abs(q.y));
        if edge < 1.0 && q.z > 0.0 && q.z < 1.0 {
            lit += textureSampleCompareLevel(shadows, pcf, q.xy * vec2f(0.5, -0.5) + 0.5, q.z - 0.0006) * (1.0 - smoothstep(0.8, 1.0, edge));
        }
    }
    let towards = 0.5 + 0.5 * dot(ray, camera.key.xyz);
    return lit / 10.0 * (1.0 - exp(-0.11 * depth)) * (0.22 + 0.78 * towards * towards * towards);
}

@fragment
fn occlude(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let size = vec2i(textureDimensions(scene_depth));
    let pixel = vec2i(pos.xy);
    let c = seen(pixel, size);
    return vec4f(cavities(pixel, size, c), shafts(pixel, c), 0.0, 1.0);
}

@fragment
fn accumulate(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    var x = textureLoad(image, vec2i(pos.xy), 0);
    if camera.shade.w > 0.0 {
        let t = 1.0 / vec2f(textureDimensions(cavity));
        let uv = pos.xy / camera.screen.xy;
        let air = 0.25 * (textureSampleLevel(cavity, bilinear, uv + t * vec2f(-1.5,-1.5), 0.0).g
            + textureSampleLevel(cavity, bilinear, uv + t * vec2f(0.5,-1.5), 0.0).g
            + textureSampleLevel(cavity, bilinear, uv + t * vec2f(-1.5,0.5), 0.0).g
            + textureSampleLevel(cavity, bilinear, uv + t * vec2f(0.5,0.5), 0.0).g) * camera.shade.w;
        x = vec4f(x.rgb * (1.0 - 0.15 * air) + camera.key_color.rgb * 0.15 * air, x.a);
    }
    return x * camera.eye_weight.w;
}

fn tone(x: vec3f) -> vec3f {
    let c = saturate((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
    return pow(c, vec3f(1.0 / 2.2));
}

fn luma_at(p: vec2i, size: vec2i) -> f32 {
    let x = textureLoad(image, clamp(p, vec2i(0), size - 1), 0).rgb * camera.key_color.w;
    return dot(tone(x), vec3f(0.2126, 0.7152, 0.0722));
}

// Sobel on display luma: where the picture changes sharply, a drawn line goes.
fn edge(p: vec2i, size: vec2i, r: i32) -> f32 {
    let a = luma_at(p + vec2i(-r, -r), size);
    let b = luma_at(p + vec2i(0, -r), size);
    let c = luma_at(p + vec2i(r, -r), size);
    let d = luma_at(p + vec2i(-r, 0), size);
    let f = luma_at(p + vec2i(r, 0), size);
    let g = luma_at(p + vec2i(-r, r), size);
    let h = luma_at(p + vec2i(0, r), size);
    let i = luma_at(p + vec2i(r, r), size);
    let gx = (c + 2.0 * f + i) - (a + 2.0 * d + g);
    let gy = (g + 2.0 * h + i) - (a + 2.0 * b + c);
    return smoothstep(0.12, 0.42, length(vec2f(gx, gy)));
}

fn palette(l: f32) -> vec3f {
    if l < 0.5 { return mix(camera.shade.rgb, camera.mid.rgb, smoothstep(0.0, 0.5, l)); }
    return mix(camera.mid.rgb, camera.light.rgb, smoothstep(0.5, 1.0, l));
}


@fragment
fn display(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let size = vec2i(textureDimensions(image));
    let uv = pos.xy / vec2f(size) - 0.5;
    if abs(uv.y) > 0.5 - camera.film.z { return vec4f(0.0, 0.0, 0.0, 1.0); }
    let falloff = 1.0 - camera.grade.w * dot(uv, uv);
    var x = textureLoad(image, vec2i(pos.xy), 0).rgb * camera.key_color.w;
    if camera.centre.w > 0.0 {
        // The bloom pyramid's sum: every level is a smooth blur, the deep ones a wide halo.
        x += textureSampleLevel(glow, bilinear, pos.xy / vec2f(size), 0.0).rgb * camera.centre.w * 0.2;
    }
    if camera.ink.w > 0.0 {
        // Tilt-shift: a box blur that grows towards the top and bottom of the frame.
        let r = i32(camera.ink.w * 9.0 * smoothstep(0.12, 0.42, abs(uv.y)));
        if r > 0 {
            var sum = vec3f(0.0);
            for (var k = -2; k <= 2; k++) {
                for (var j = -2; j <= 2; j++) {
                    sum += textureLoad(image, clamp(vec2i(pos.xy) + vec2i(j, k) * r, vec2i(0), size - 1), 0).rgb;
                }
            }
            x = sum / 25.0 * camera.key_color.w;
        }
    }
    x *= falloff;
    // ACES filmic fit, then grade in display space.
    var c = tone(x);
    let p = vec2i(pos.xy);
    let style = camera.style;
    if style.y > 0.0 {
        // Cel shading: hold the hue, step the brightness into flat bands.
        let l = max(dot(c, vec3f(0.2126, 0.7152, 0.0722)), 0.001);
        let banded = (floor(l * style.y) + 0.5) / style.y;
        c = saturate(c * mix(1.0, banded / l, 0.85));
    }
    if style.z > 0.0 {
        var l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
        if camera.pattern.z > 0.0 {
            // Halftone: a 45-degree dot screen; dots grow as the ink gets darker.
            let q = vec2f(pos.x + pos.y, pos.x - pos.y) * 0.7071 / 7.0;
            let dist = length(fract(q) - 0.5);
            let inkdot = 1.0 - smoothstep(0.0, 0.08, dist - sqrt(saturate(1.0 - l)) * 0.62);
            l = mix(l, 1.0 - inkdot, camera.pattern.z);
        }
        var inked = palette(l);
        if camera.pattern.w > 0.0 {
            // Misregistration: the dark ink is printed a few pixels off.
            let off = vec2i(i32(camera.pattern.w * 4.0), i32(camera.pattern.w * 2.0));
            let l2 = luma_at(p + off, size);
            inked = min(inked, mix(camera.shade.rgb, vec3f(1.0), smoothstep(0.15, 0.55, l2)) * 0.35 + inked * 0.65);
        }
        c = mix(c, inked, style.z);
    }
    if style.w > 0.0 {
        // Paper: slow fibre blotches and fine tooth.
        let fibre = noise(pos.xy * 0.035) * 0.6 + noise(pos.xy * 0.4) * 0.4;
        c *= 1.0 - style.w * 0.12 * fibre;
    }
    if camera.pattern.y > 0.0 {
        // Ruled lines, as on a notebook page: faint, on the light paper only.
        let line = 1.0 - smoothstep(0.0, 1.2, abs(fract(pos.y / 38.0) * 38.0 - 19.0) - 0.4);
        let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
        c = mix(c, camera.ink.rgb, line * camera.pattern.y * 0.35 * smoothstep(0.55, 0.85, l));
    }
    if style.x > 0.0 {
        let e = max(edge(p, size, 1), edge(p, size, 2) * 0.6);
        c = mix(c, camera.ink.rgb, e * style.x);
    }
    if camera.pattern.x > 0.0 {
        // CRT scanlines: every third row dimmer.
        c *= 1.0 - camera.pattern.x * 0.55 * smoothstep(0.55, 0.95, fract(pos.y / 3.0));
    }
    let luma = dot(c, vec3f(0.2126, 0.7152, 0.0722));
    let w = camera.grade.x;
    c += w * (vec3f(0.06, 0.02, -0.05) * smoothstep(0.35, 0.95, luma) + vec3f(-0.035, 0.0, 0.03) * (1.0 - smoothstep(0.05, 0.45, luma)));
    c = mix(c, c * c * (3.0 - 2.0 * c), camera.grade.y);
    c = mix(vec3f(dot(c, vec3f(0.2126, 0.7152, 0.0722))), c, camera.grade.z);
    c += (hash(pos.xy * 0.73 + camera.film.y * 61.7) - 0.5) * camera.film.x;
    return vec4f(pow(saturate(c), vec3f(2.2)), 1.0);
}

// Bloom: a pyramid of half-size levels. The first level keeps only what is brighter than white; each level below is
// a dual-filter downsample, then each is added back up with a tent filter. Smooth at every radius, and cheap.
fn above_white(uv: vec2f) -> vec3f {
    return max(textureSampleLevel(image, bilinear, uv, 0.0).rgb * camera.key_color.w - vec3f(0.9), vec3f(0.0));
}

@fragment
fn bloom_bright(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let size = vec2f(textureDimensions(image));
    let uv = pos.xy * 2.0 / size;
    let t = 1.0 / size;
    var c = above_white(uv) * 4.0;
    c += above_white(uv + vec2f(-t.x, -t.y)) + above_white(uv + vec2f(t.x, -t.y));
    c += above_white(uv + vec2f(-t.x, t.y)) + above_white(uv + vec2f(t.x, t.y));
    return vec4f(c / 8.0, 1.0);
}

@fragment
fn bloom_down(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let size = vec2f(textureDimensions(image));
    let uv = pos.xy * 2.0 / size;
    let t = 1.0 / size;
    var c = textureSampleLevel(image, bilinear, uv, 0.0).rgb * 4.0;
    c += textureSampleLevel(image, bilinear, uv + vec2f(-t.x, -t.y), 0.0).rgb;
    c += textureSampleLevel(image, bilinear, uv + vec2f(t.x, -t.y), 0.0).rgb;
    c += textureSampleLevel(image, bilinear, uv + vec2f(-t.x, t.y), 0.0).rgb;
    c += textureSampleLevel(image, bilinear, uv + vec2f(t.x, t.y), 0.0).rgb;
    return vec4f(c / 8.0, 1.0);
}

@fragment
fn bloom_up(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let size = vec2f(textureDimensions(image));
    let uv = pos.xy / (size * 2.0);
    let t = 1.0 / size;
    var c = vec3f(0.0);
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let w = f32((2 - abs(x)) * (2 - abs(y)));
            c += textureSampleLevel(image, bilinear, uv + vec2f(f32(x), f32(y)) * t, 0.0).rgb * w;
        }
    }
    return vec4f(c / 16.0, 1.0);
}