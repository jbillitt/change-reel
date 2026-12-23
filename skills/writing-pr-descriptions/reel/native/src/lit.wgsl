struct Object {
    model: mat4x4f,
    tint: vec4f,
    surface: vec4f, // metalness, roughness, clearcoat, wood
    emission: vec4f, // glow, finish (1 weave, 2 stone, 6 pelt, 7 crowd, 12 skin, 13 eye, 14 garment, 15 hair, 16 wet, 20 and up ground), then for a crowd of people: where its other poses start, and pace * 65536 + figures * 256 + which figure
    crowd: vec4f,    // members, layout (0 field, 1 stands, 2 stream, 3 cloud, 4 heap), spacing, columns or lanes
    look: vec4f,     // seed, variation, bob, speed
    motion: vec4f,   // clock, members shown, stream length, 1 for a crowd
    pictures: vec4f, // colour layer and relief layer (from 1, 0 for none), cut-out, bevel in metres
    dye: vec4f,      // the picture's average colour (linear), and how far the tint replaces it
}

// A crowd draw sets the top bit of instance_index: 11 bits name the object, 20 bits the member.
const CROWD: u32 = 0x80000000u;
fn object_of(instance: u32) -> u32 { return select(instance, (instance >> 20u) & 0x7ffu, instance >= CROWD); }

fn mix_hash(n: u32, salt: f32) -> f32 {
    var x = n * 747796405u + 2891336453u + u32(salt * 977.0);
    x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
    return f32((x >> 22u) ^ x) / 4294967295.0;
}

// Linear colours a crowd dresses in.
const SHIRTS = array<vec3f, 16>(vec3f(0.62, 0.6, 0.54), vec3f(0.04, 0.09, 0.2), vec3f(0.24, 0.035, 0.035), vec3f(0.03, 0.045, 0.04), vec3f(0.1, 0.15, 0.09), vec3f(0.4, 0.25, 0.07),
    vec3f(0.18, 0.07, 0.13), vec3f(0.035, 0.037, 0.045), vec3f(0.36, 0.42, 0.48), vec3f(0.5, 0.14, 0.06), vec3f(0.06, 0.15, 0.17), vec3f(0.15, 0.1, 0.07),
    vec3f(0.75, 0.74, 0.7), vec3f(0.24, 0.27, 0.32), vec3f(0.09, 0.2, 0.38), vec3f(0.3, 0.32, 0.22));

struct Member { offset: vec3f, yaw: f32, scale: f32, variety: vec3f, k: u32 }

// Where member k of a crowd stands, which way it faces, its size and its colour, from the reel clock.
fn member(id: u32, instance: u32) -> Member {
    let o = objects[id];
    if instance < CROWD { return Member(vec3f(0.0), 0.0, 1.0, vec3f(1.0), 0u); }
    // In a crowd of people the draw names a line of the roll: troupe.rs lists who is in the picture. It also repeats
    // the placing below, so keep the two alike.
    let troupe = u32(o.emission.w);
    var k = instance & 0xfffffu;
    if troupe > 0u { k = roll[k]; }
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
    let v = o.look.y;
    var scale = 1.0 + v * (mix_hash(k, seed + 6.0) - 0.5) * 0.5;
    if troupe > 0u {
        // People: the figure has its own height, and only some of an excited crowd leaves the ground.
        scale = 1.0 + v * (mix_hash(k, seed + 6.0) - 0.5) * 0.1;
        p.y += o.look.z * 0.3 * step(0.55, mix_hash(k, seed + 14.0)) * abs(sin(time * 5.5 + phase));
    } else {
        p.y += o.look.z * abs(sin(time * 5.0 * max(0.2, o.look.w) + phase));
    }
    // Members beyond the count shown are not there yet; the newest grows in.
    scale *= saturate(o.motion.y - f);
    // Mostly lighter and darker, with a little hue: a crowd of one colour family, not confetti.
    let hue = vec3f(mix_hash(k, seed + 7.0), mix_hash(k, seed + 8.0), mix_hash(k, seed + 9.0)) - 0.5;
    let variety = vec3f(1.0 + v * (mix_hash(k, seed + 13.0) - 0.5) * 0.9) + v * hue * 0.45;
    // Hair and skin are lighter or darker, never tinted.
    let finish = o.emission.y;
    if troupe > 0u && (finish == 12.0 || finish == 15.0 || finish == 13.0) { return Member(p, yaw, scale, vec3f(1.0 + 0.3 * (variety.x - 1.0) * f32(finish == 15.0)), k); }
    if finish == 14.0 && (troupe & 0x8000u) != 0u {
        // People in their own clothes: tops from an ordinary wardrobe, trousers and shoes only lighter or darker.
        let light_ = dot(o.tint.rgb, vec3f(0.3, 0.55, 0.15));
        if light_ < 0.055 { return Member(p, yaw, scale, vec3f(0.6 + 1.5 * mix_hash(k, seed + 17.0) * mix_hash(k, seed + 18.0)), k); }
        var shirts = SHIRTS;
        let shirt = shirts[u32(mix_hash(k, seed + 19.0) * 15.99)] * (0.8 + 0.4 * mix_hash(k, seed + 20.0));
        return Member(p, yaw, scale, shirt / max(o.tint.rgb, vec3f(0.02)), k);
    }
    return Member(p, yaw, scale, max(variety, vec3f(0.15)), k);
}

struct Stood { at: vec3f, normal: vec3f }

// A member of a crowd of people, waiting or moving between its two excited poses, about its own feet.
fn stand(id: u32, vertex: u32, who: Member, pos: vec3f, normal: vec3f) -> Stood {
    let o = objects[id];
    let troupe = u32(o.emission.w);
    if troupe == 0u || o.motion.w == 0.0 { return Stood(pos, normal); }
    let from_ = u32(i32(o.emission.z) + 2 * i32(vertex));
    let a = acts[from_];
    let b = acts[from_ + 1u];
    let phase = mix_hash(who.k, o.look.x + 5.0) * 6.28318;
    let own = 0.85 + 0.3 * mix_hash(who.k, o.look.x + 15.0);
    let time = o.motion.x;
    let swing = 0.5 + 0.5 * sin(time * f32(troupe >> 16u) * own + phase);
    // The mood spreads unevenly: some are on their feet well before others.
    let stir = 0.24 * mix_hash(who.k, o.look.x + 16.0);
    let e = smoothstep(0.04 + stir, 0.14 + stir, o.look.z);
    var p = mix(pos, mix(a.xyz, b.xyz, swing), e);
    let n = mix(normal, mix(unpack4x8snorm(bitcast<u32>(a.w)).xyz, unpack4x8snorm(bitcast<u32>(b.w)).xyz, swing), e);
    // Nobody stands perfectly still.
    let lean = 0.011 * vec2f(sin(time * 0.9 * own + phase), sin(time * 0.67 * own + phase * 1.7));
    p += vec3f(lean.x, 0.0, lean.y) * p.y;
    return Stood(p, n);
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
@group(0) @binding(9) var cavity: texture_2d<f32>;
@group(0) @binding(10) var scene_depth: texture_depth_2d;
@group(0) @binding(11) var skins: texture_2d_array<f32>;
@group(0) @binding(12) var cloths: texture_2d_array<f32>;
@group(0) @binding(13) var trilinear: sampler;
@group(0) @binding(14) var<storage, read> acts: array<vec4f>;
@group(0) @binding(15) var<storage, read> roll: array<u32>;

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

fn sky_color(dir: vec3f) -> vec3f { return sky_seen(dir, 1.0); }

// `sharp` is how much of the sun's own disc shows: all of it to the eye or in chrome, none of it in cloth.
fn sky_seen(dir: vec3f, sharp: f32) -> vec3f {
    let h = dir.y;
    var c = mix(camera.horizon.rgb, camera.zenith.rgb, pow(smoothstep(-0.02, 0.5, h), 0.75));
    c = mix(c, camera.horizon.rgb * 0.55, smoothstep(0.0, -0.3, h));
    let s = max(dot(dir, camera.key.xyz), 0.0);
    c += camera.key_color.rgb * camera.ground.w * (sharp * (pow(s, 1800.0) * 60.0 + pow(s, 24.0) * 0.4) + pow(s, 4.0) * 0.06);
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

@vertex
fn shadow_vs(@location(0) pos: vec3f, @builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> @builtin(position) vec4f {
    let id = object_of(instance);
    let who = member(id, instance);
    let local = rotate_y(stand(id, vertex, who, pos, vec3f(0.0)).at * who.scale, who.yaw) + who.offset;
    return vec4f(light_clip((objects[id].model * vec4f(local, 1.0)).xyz), 1.0);
}

struct Vertex {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) local: vec3f,
    @location(3) @interpolate(flat) id: u32,
    @location(4) @interpolate(flat) variety: vec3f,
    @location(5) uv: vec2f,
    @location(6) paint: vec4f,
}

struct Cut {
    @builtin(position) clip: vec4f,
    @location(0) uv: vec2f,
    @location(1) @interpolate(flat) id: u32,
}

// Hair and lashes in the shadow map and the depth prepass: the picture's alpha cuts them out.
@vertex
fn shadow_cut_vs(@location(0) at: vec3f, @location(2) uv: vec2f, @builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Cut {
    let id = object_of(instance);
    let who = member(id, instance);
    let pos = rotate_y(stand(id, vertex, who, at, vec3f(0.0)).at * who.scale, who.yaw) + who.offset;
    return Cut(vec4f(light_clip((objects[id].model * vec4f(pos, 1.0)).xyz), 1.0), uv, id);
}

@vertex
fn cut_vs(@location(0) at: vec3f, @location(2) uv: vec2f, @builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Cut {
    let id = object_of(instance);
    let who = member(id, instance);
    let pos = rotate_y(stand(id, vertex, who, at, vec3f(0.0)).at * who.scale, who.yaw) + who.offset;
    var clip = camera.projection_view * (objects[id].model * vec4f(pos, 1.0));
    clip.z = (clip.z + clip.w) * 0.5;
    return Cut(clip, uv, id);
}

@fragment
fn cut(input: Cut) {
    let layer = i32(objects[input.id].pictures.x) - 1;
    if textureSample(cloths, trilinear, input.uv, layer).a < 0.4 { discard; }
}

@vertex
fn vs(@location(0) pos: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) paint: vec4f, @builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> Vertex {
    let id = object_of(instance);
    let m = objects[id].model;
    let who = member(id, instance);
    let stood = stand(id, vertex, who, pos, normal);
    let p = m * vec4f(rotate_y(stood.at * who.scale, who.yaw) + who.offset, 1.0);
    var clip = camera.projection_view * p;
    clip.z = (clip.z + clip.w) * 0.5; // WebGL [-w,w] to WebGPU [0,w].
    let a = m[0].xyz;
    let b = m[1].xyz;
    let c = m[2].xyz;
    // Inverse transpose up to sign; the fragment normal is face-forwarded.
    let transform = mat3x3f(cross(b,c), cross(c,a), cross(a,b));
    return Vertex(clip, p.xyz, normalize(transform * rotate_y(stood.normal, who.yaw)), pos, id, who.variety, uv, paint);
}

fn visibility(p: vec3f, n: vec3f) -> f32 {
    // Where light grazes a surface a texel covers more depth, so the sample stands further off it.
    let q = light_clip(p + n * mix(0.034, 0.012, saturate(dot(n, camera.key.xyz))));
    let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
    let edge = max(abs(q.x), abs(q.y));
    if edge >= 1.0 || q.z < 0.0 || q.z > 1.0 { return 1.0; }
    // Contact-hardening: the further the caster is from what it shades, the wider the soft edge.
    let size = 2048.0;
    let here = vec2i(uv * size);
    var casters = 0.0;
    var gap = 0.0;
    for (var y = -2; y <= 2; y++) {
        for (var x = -2; x <= 2; x++) {
            let z = textureLoad(shadows, clamp(here + vec2i(x, y) * 4, vec2i(0), vec2i(2047)), 0);
            if z < q.z - 0.0008 { casters += 1.0; gap += q.z - z; }
        }
    }
    // Depth and width of the map are in the same proportion at any extent.
    let spread = clamp(gap / max(casters, 1.0) * 90.0, 1.5, 5.5);
    var lit = 0.0;
    for (var y = -2; y <= 2; y++) {
        for (var x = -2; x <= 2; x++) {
            let offset = vec2f(f32(x), f32(y)) * spread * (0.8 / size);
            lit += textureSampleCompareLevel(shadows, pcf, uv + offset, q.z - 0.00018 - 0.00007 * spread);
        }
    }
    return mix(lit / 25.0, 1.0, smoothstep(0.94, 1.0, edge));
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
    let soft = sky_seen(normalize(r + vec3f(0.0, rough * 0.5, 0.0)), 1.0 - smoothstep(0.1, 0.4, rough)) * (1.0 - 0.6 * rough);
    return studio_env(r, rough) * camera.rim.w + soft * camera.rim_color.w;
}

fn fresnel(f0: vec3f, cosine: f32) -> vec3f {
    let x = 1.0 - saturate(cosine);
    return f0 + (1.0 - f0) * (x*x*x*x*x);
}

// A rough surface has no mirror edge: its grazing reflectance is capped.
fn soft_fresnel(f0: vec3f, cosine: f32, rough: f32) -> vec3f {
    let x = 1.0 - saturate(cosine);
    return f0 + (max(vec3f(1.0 - rough), f0) - f0) * (x*x*x*x*x);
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
    let f = soft_fresnel(f0, dot(v, h), rough);
    let spec = f * ggx(nh, nv, nl, max(0.17, rough));
    let varnish = coat * fresnel(vec3f(0.04), dot(v, h));
    var light = vec3f(nl);
    if tissue > 0.0 {
        // Approximate subsurface diffusion with a wider terminator for red light.
        let width = vec3f(0.30,0.16,0.10);
        let scatter = saturate((dot(n,l) + width) / (1.0 + width));
        light = mix(light, scatter * scatter * (2.0 - scatter), vec3f(0.62,0.5,0.4));
        light += vec3f(0.28,0.064,0.028) * (tissue-1.0) * saturate(-dot(n,l));
    }
    return (light*(1.0-f)*diffuse + nl*spec) * (1.0-varnish) + nl*varnish*ggx(nh,nv,nl,0.21);
}

fn ambient_light(n: vec3f) -> vec3f { return mix(camera.ground.rgb, camera.above.rgb, 0.5 + 0.5 * n.y); }
fn from_srgb(c: vec3f) -> vec3f { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }

// World directions of growing u and v on this surface, from screen derivatives.
struct Weave { t: vec3f, b: vec3f }
struct Ground { tint: vec3f, rough: f32, bump: vec2f }

// One octave, gone before it is finer than a pixel.
fn octave(q: vec2f, freq: f32, pixel: f32) -> f32 {
    return (noise(q * freq) - 0.5) * (1.0 - smoothstep(0.22, 0.6, pixel * freq));
}
fn relief_at(kind: i32, q: vec2f, px: f32) -> f32 {
    switch kind {
        case 28, 29: { return 0.0011 * octave(q, 260.0, px) + 0.0016 * octave(q * vec2f(1.0, 0.5), 90.0, px); }
        case 20: { return 0.008 * octave(q, 14.0, px) + 0.004 * octave(q * vec2f(1.0, 0.4), 90.0, px); }
        case 21: {
            let wave = sin(q.y * 34.0 + 3.0 * noise(q * 0.9) * 6.0 + 2.0 * noise(q * 3.0)) * (1.0 - smoothstep(0.02, 0.07, px));
            return 0.0035 * wave * smoothstep(0.35, 0.7, noise(q * 0.31)) + 0.02 * octave(q, 3.0, px) + 0.0018 * octave(q, 260.0, px);
        }
        case 22: { return 0.0035 * octave(q, 170.0, px) + 0.002 * octave(q, 420.0, px); }
        case 23: { return 0.0007 * octave(q, 120.0, px) + 0.0016 * octave(q, 9.0, px); }
        case 24: { return 0.0015 * octave(q, 60.0, px) + 0.0012 * octave(q, 240.0, px); }
        case 26: { return 0.0022 * octave(q, 380.0, px) + 0.0016 * octave(q, 90.0, px); }
        default: { return 0.0; }
    }
}

// What large plain surfaces are made of, in metres, so a lawn or a wall holds up beside a face.
fn ground_of(kind: i32, world: vec3f, n: vec3f, px: f32) -> Ground {
    var q = world.xz;
    if abs(n.x) > 0.7 { q = world.zy; } else if abs(n.z) > 0.7 { q = world.xy; }
    var g = Ground(vec3f(1.0), 0.0, vec2f(0.0));
    let broad = octave(q, 0.23, px) + 0.6 * octave(q + 7.3, 0.9, px);
    if kind == 25 || kind == 27 {
        // Boards run along the floor or up the wall; tiles sit on a square grid. Joints are dark and a little sunk.
        let size = select(vec2f(0.145, 2.4), vec2f(0.3), kind == 27);
        var u = q / size;
        if kind == 25 { u.y += hash(vec2f(floor(u.x), 3.0)) * 1.0; }
        let id = floor(u);
        let f = (fract(u) - 0.5) * size;
        let gap = size * 0.5 - abs(f);
        let line = select(0.0016, 0.003, kind == 27);
        let near = 1.0 - smoothstep(line, line * 2.0 + px, min(gap.x, gap.y));
        let fade = 1.0 - smoothstep(0.02, 0.1, px);
        let own = hash(id + 11.0) - 0.5;
        if kind == 25 {
            let along = vec2f(f.x * 60.0 + own * 40.0 + 2.0 * noise(vec2f(q.y * 1.3 + own * 9.0, own * 50.0)), q.y * 1.6);
            let fibre = (noise(along) - 0.5) * (1.0 - smoothstep(0.004, 0.02, px)) + 0.6 * octave(vec2f(q.x * 9.0, q.y * 0.6) + own * 20.0, 22.0, px * 9.0);
            g.tint = vec3f(1.0 + own * 0.34 * fade + fibre * 0.34) * vec3f(1.0, 1.0 - own * 0.05, 1.0 - own * 0.1);
            g.rough = 0.14 * fibre + 0.08 * broad + 0.3 * near;
            g.tint *= 1.0 - 0.62 * near * fade;
        } else {
            g.tint = vec3f(1.0 + own * 0.07) * mix(1.0, 0.62, near * fade);
            g.rough = 0.5 * near + 0.06 * own + 0.1 * broad;
        }
        g.bump = -sign(f) * step(gap, vec2f(line * 2.5)) * 0.4 * fade * (1.0 - smoothstep(0.001, 0.008, px));
        return g;
    }
    let e = max(px * 0.75, 0.0012);
    let h = relief_at(kind, q, px);
    g.bump = vec2f(h - relief_at(kind, q + vec2f(e, 0.0), px), h - relief_at(kind, q + vec2f(0.0, e), px)) / e;
    switch kind {
        case 20: {
            let blades = octave(q * vec2f(1.0, 0.35), 150.0, px) + 0.8 * octave(q * vec2f(0.4, 1.0) + 3.1, 95.0, px) + octave(q, 24.0, px);
            g.tint = (1.0 + 0.24 * broad + 0.42 * blades) * mix(vec3f(1.0), vec3f(1.16, 1.02, 0.82), saturate(0.5 + 1.2 * broad) * 0.5);
        }
        // Mown turf: short, even, and striped where the mower turned. A putting green is cut finer, on the diagonal.
        case 28, 29: {
            let green = kind == 29;
            let lie = select(q.y, (q.x + q.y) * 0.7071, green) / select(3.2, 0.62, green);
            let edge = select(0.035, 0.07, green) + px;
            let along = abs(fract(lie) - 0.5) - 0.25;
            let stripe = smoothstep(-edge, edge, along) * 2.0 - 1.0;
            let fine = octave(q, 520.0, px) + 0.8 * octave(q * vec2f(1.0, 0.45) + 3.1, 210.0, px) + 0.35 * octave(q, 46.0, px);
            g.tint = vec3f(1.0 + 0.1 * broad + select(0.34, 0.2, green) * fine + select(0.075, 0.035, green) * stripe) * mix(vec3f(1.0), vec3f(1.07, 1.01, 0.88), saturate(0.5 + broad));
            g.rough = 0.05 * stripe;
        }
        case 21: { g.tint = (1.0 + 0.2 * broad + 0.12 * octave(q, 5.0, px) + 0.3 * octave(q, 330.0, px)) * mix(vec3f(1.0), vec3f(0.9, 0.93, 1.0), saturate(0.5 - 2.0 * broad) * 0.35); }
        case 22: {
            let stones = octave(q, 210.0, px);
            g.tint = vec3f(1.0 + 0.35 * broad + 0.9 * max(0.0, stones) + 0.35 * stones + 0.16 * octave(q, 4.0, px));
            g.rough = 0.3 * broad + 0.2 * stones;
        }
        case 23: { g.tint = vec3f(1.0 + 0.055 * broad + 0.03 * octave(q, 5.0, px)); g.rough = 0.08 * broad; }
        case 24: {
            let stain = octave(q, 0.6, px) + 0.7 * octave(q + 2.2, 2.3, px);
            g.tint = vec3f(1.0 + 0.24 * stain + 0.14 * octave(q, 19.0, px) + 0.2 * octave(q, 150.0, px)); g.rough = 0.25 * stain;
        }
        case 26: { g.tint = vec3f(1.0 + 0.08 * broad + 0.34 * octave(q, 420.0, px) + 0.16 * octave(q, 60.0, px)); }
        default: {}
    }
    return g;
}

fn weave_of(p: vec3f, uv: vec2f, n: vec3f) -> Weave {
    let dx = dpdx(p);
    let dy = dpdy(p);
    let ux = dpdx(uv);
    let uy = dpdy(uv);
    let a = cross(dy, n);
    let b = cross(n, dx);
    let t = a * ux.x + b * uy.x;
    let q = a * ux.y + b * uy.y;
    let k = inverseSqrt(max(1e-20, max(dot(t, t), dot(q, q))));
    return Weave(t * k, q * k);
}

// A lit eye, drawn from the direction off its centre: sclera, limbus, iris fibres and pupil.
fn eye_colour(d: vec2f, view: vec2f, colour: vec3f, pixel: f32) -> vec4f {
    let r = length(d);
    // The iris lies behind the cornea, so it slides against the rim as the eye turns away.
    let q = d - view * 0.055 * (1.0 - smoothstep(0.2, 0.52, r));
    let s = length(q);
    let angle = atan2(q.y, q.x);
    let sharp = 1.0 - smoothstep(0.0002, 0.0012, pixel);
    let fibre = noise(vec2f(angle * 26.0, s * 9.0)) * 0.55 + noise(vec2f(angle * 61.0, s * 21.0)) * 0.45;
    let collar = exp(-pow((s - 0.27) / 0.055, 2.0));
    var iris = colour * (0.32 + 0.66 * mix(0.5, fibre, sharp)) + colour.grb * vec3f(0.45, 0.3, 0.12) * collar * 0.4;
    iris *= 1.0 - 0.72 * smoothstep(0.4, 0.5, s);
    iris = mix(vec3f(0.004), iris, smoothstep(0.165, 0.195, s));
    let veins = pow(noise(d * vec2f(9.0, 34.0) + 3.7) * noise(d * vec2f(23.0, 71.0)), 2.2) * smoothstep(0.55, 0.95, abs(d.x)) * sharp;
    let white = vec3f(0.62, 0.585, 0.555) - vec3f(0.02, 0.13, 0.13) * smoothstep(0.62, 1.0, abs(d.x)) - vec3f(0.03, 0.22, 0.22) * veins;
    let limbus = smoothstep(0.455, 0.54, r);
    // The upper lid and its lashes shade the top of the ball.
    let shade = 1.0 - 0.6 * smoothstep(-0.05, 0.5, d.y) - 0.25 * smoothstep(0.35, 0.95, abs(d.x));
    return vec4f(mix(iris, white * 0.86, limbus) * shade, limbus);
}

@fragment
fn shade(input: Vertex) -> @location(0) vec4f { return lit(input); }

// Hair: sharpen the picture's alpha to one pixel, then let it cover a share of the samples.
@fragment
fn shade_cut(input: Vertex) -> @location(0) vec4f {
    let c = lit(input);
    let sharp = saturate((c.a - 0.42) / max(fwidth(c.a), 0.0001) + 0.5);
    if sharp < 0.02 { discard; }
    return vec4f(c.rgb, sharp);
}

// A bump may tip a normal past the edge of sight, where any surface turns into a mirror. Bring it back into view.
fn seen_from(n: vec3f, v: vec3f) -> vec3f {
    return normalize(n + v * max(0.0, 0.12 - dot(n, v)) * 1.1);
}

fn lit(input: Vertex) -> vec4f {
    let obj = objects[input.id];
    let v = normalize(camera.eye_weight.xyz - input.world);
    var n = faceForward(normalize(input.normal), -v, input.normal);
    let finish = obj.emission.y;
    let grain_at = weave_of(input.world, input.uv, n);
    // Gradients come first: pictures are then read only where a surface has one.
    let ux = dpdx(input.uv);
    let uy = dpdy(input.uv);
    var colour = vec4f(1.0);
    var flesh = vec4f(1.0);
    if obj.pictures.x > 0.0 {
        if finish == 12.0 { flesh = textureSampleGrad(skins, trilinear, input.uv, i32(obj.pictures.x) - 1, ux, uy); }
        else { colour = textureSampleGrad(cloths, trilinear, input.uv, i32(obj.pictures.x) - 1, ux, uy); }
    }
    if obj.pictures.y > 0.0 {
        let relief = textureSampleGrad(cloths, trilinear, input.uv, i32(obj.pictures.y) - 1, ux, uy).xyz * 2.0 - 1.0;
        n = normalize(grain_at.t * relief.x + grain_at.b * relief.y + n * max(0.2, relief.z));
    }
    if obj.pictures.w > 0.0 {
        // A box's edges are rounded in the shading: the normal turns towards the next face within the bevel.
        let size = vec3f(length(obj.model[0].xyz), length(obj.model[1].xyz), length(obj.model[2].xyz));
        let gap = (0.5 - abs(input.local)) * size;
        let lean = saturate(1.0 - gap / obj.pictures.w);
        let round = sign(input.local) * lean * lean;
        let axes = mat3x3f(obj.model[0].xyz / size.x, obj.model[1].xyz / size.y, obj.model[2].xyz / size.z);
        let face_axis = abs(vec3f(dot(input.normal, axes[0]), dot(input.normal, axes[1]), dot(input.normal, axes[2])));
        n = normalize(n + axes * (round * (1.0 - step(vec3f(0.5), face_axis))) * 0.9);
    }
    n = seen_from(n, v);
    var nv = dot(n, v);
    let skin = finish == 12.0;
    let tissue = select(0.0, 1.0, skin);
    var strand = vec3f(0.0);
    let metal = saturate(obj.surface.x);
    var rough = clamp(obj.surface.y, 0.03, 1.0);
    var coat = saturate(obj.surface.z);
    var tint = obj.tint.rgb * input.variety;
    if obj.emission.y == 7.0 {
        // A crowd figure's head part: a skin tone from the member's own variety, not the clothing.
        let tone = saturate(input.variety.x * 0.5);
        tint = mix(vec3f(0.47, 0.25, 0.14), vec3f(0.86, 0.6, 0.46), tone);
    }
    if obj.surface.w > 0.0 {
        // Grain keeps its true size on a wall and on a pencil.
        let size = vec3f(length(obj.model[0].xyz), length(obj.model[1].xyz), length(obj.model[2].xyz));
        let along = select(select(input.local * size, (input.local * size).zyx, size.z > size.x && size.z > size.y), (input.local * size).yxz, size.y > size.x && size.y >= size.z);
        tint *= mix(1.0, grain(along + obj.model[3].xyz * 0.37, length(fwidth(input.world))), saturate(obj.surface.w));
    }
    // Object-space threads stay attached to moving sleeves. Fade subpixel
    // detail before it can shimmer across shutter samples.
    let pixel = length(fwidth(input.world));
    let local_normal = cross(dpdx(input.local), dpdy(input.local));
    var alpha = 1.0;
    var wet = 0.0;
    var mat = 0.0;
    if finish >= 20.0 {
        let g = ground_of(i32(finish), input.world, input.normal, pixel);
        tint *= max(g.tint, vec3f(0.05));
        rough = clamp(rough + g.rough, 0.05, 1.0);
        var t = vec3f(1.0, 0.0, 0.0);
        var b = vec3f(0.0, 0.0, 1.0);
        if abs(input.normal.x) > 0.7 { t = vec3f(0.0, 0.0, 1.0); b = vec3f(0.0, 1.0, 0.0); }
        else if abs(input.normal.z) > 0.7 { b = vec3f(0.0, 1.0, 0.0); }
        n = normalize(n + t * clamp(g.bump.x, -0.7, 0.7) + b * clamp(g.bump.y, -0.7, 0.7));
    } else if finish >= 12.0 {
        if finish == 12.0 {
            // Under hair the scalp takes its colour, so thin or parted hair never shows bare skin.
            tint = mix(flesh.rgb * obj.tint.rgb, obj.dye.rgb, input.paint.r * obj.dye.w);
            // Creases and pores are darker in the picture, so its brightness doubles as a height map.
            let e = 1.0 / 2048.0;
            let layer = i32(obj.pictures.x) - 1;
            let green = vec4f(textureSampleGrad(skins, trilinear, input.uv + vec2f(e, 0.0), layer, ux, uy).g, textureSampleGrad(skins, trilinear, input.uv - vec2f(e, 0.0), layer, ux, uy).g,
                              textureSampleGrad(skins, trilinear, input.uv + vec2f(0.0, e), layer, ux, uy).g, textureSampleGrad(skins, trilinear, input.uv - vec2f(0.0, e), layer, ux, uy).g);
            let slope = vec2f(green.x - green.y, green.z - green.w) / max(0.05, flesh.g);
            n = normalize(n - (grain_at.t * slope.x + grain_at.b * slope.y) * 0.42);
            let near = 1.0 - smoothstep(0.0003, 0.0011, pixel);
            if near > 0.0 {
                let q = vec3f(input.uv * vec2f(1150.0, 1050.0), 0.5);
                let bump = pores3(q) + 0.5 * pores3(q * 2.3);
                n = normalize(n + (grain_at.t * bump.x + grain_at.b * bump.y) * 0.3 * near);
                rough += 0.05 * bump.z * near;
            }
            rough = clamp(rough - 0.3 * (flesh.r - 0.45) * 0.4, 0.34, 0.7);
        } else if finish == 13.0 {
            let d = input.uv * 2.0 - 1.0;
            let seen = vec2f(dot(v, grain_at.t), dot(v, grain_at.b));
            let e = eye_colour(d, seen, obj.tint.rgb, pixel);
            tint = e.rgb;
            wet = 1.0;
        } else if finish == 14.0 {
            let c = from_srgb(colour.rgb);
            let detail = clamp(c / max(obj.dye.rgb, vec3f(0.012)), vec3f(0.18), vec3f(2.4));
            let grey = dot(detail, vec3f(0.3, 0.55, 0.15));
            tint = mix(c * select(vec3f(1.0), obj.tint.rgb, obj.dye.w <= 0.0), obj.tint.rgb * input.variety * mix(vec3f(grey), detail, 0.25), obj.dye.w);
            alpha = colour.a;
        } else if finish == 15.0 {
            let c = from_srgb(colour.rgb);
            let grey = clamp(dot(c, vec3f(0.3, 0.55, 0.15)) / max(0.01, dot(obj.dye.rgb, vec3f(0.3, 0.55, 0.15))), 0.12, 2.6);
            tint = mix(c, obj.tint.rgb * grey, obj.dye.w) * input.variety.x;
            alpha = colour.a;
            // Two highlights shifted along the strand, as light leaves its surface and its core.
            let flow = normalize(grain_at.b - n * dot(grain_at.b, n) + vec3f(1e-5));
            let h = normalize(v + camera.key.xyz);
            let shift = (grey - 1.0) * 0.12;
            let a = dot(normalize(flow + n * (0.09 + shift)), h);
            let b = dot(normalize(flow + n * (-0.13 + shift)), h);
            let shine = select(0.0, 1.0, obj.pictures.z < 1.5);
            let lobe = shine * pow(saturate(1.0 - a * a), 60.0) * 0.12 + pow(saturate(1.0 - b * b), 18.0) * 0.5 * dot(tint, vec3f(1.0)) * 0.6;
            strand = (vec3f(0.05) + tint * 0.9) * lobe * saturate(dot(n, camera.key.xyz) * 0.8 + 0.2) * camera.key_color.rgb;
            // Coils scatter the light every way.
            if obj.surface.y > 0.9 { strand *= 0.22; mat = 0.8; }
        } else {
            tint = from_srgb(colour.rgb) * obj.tint.rgb;
            alpha = colour.a;
        }
    } else if obj.emission.y > 0.0 {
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
        } else if obj.emission.y == 6.0 {
            let flow = vec3f(0.0,-0.45,-1.0);
            let axis = (obj.model * vec4f(flow,0.0)).xyz;
            let tangent = axis - n * dot(axis,n);
            let t = tangent * inverseSqrt(max(1e-8,dot(tangent,tangent)));
            // A short coat lies back and down: each face of the body takes its own projection, blended.
            let facing = local_normal * local_normal;
            let lie = p.z - p.y * 0.4;
            let sides = vec2f(p.y + p.z * 0.4, lie);
            let top = vec2f(p.x, lie);
            let front = vec2f(p.x, p.y);
            let hair = vec2f(820.0, 120.0);
            let threads = noise(sides * hair) * facing.x + noise(top * hair) * facing.y + noise(front * hair) * facing.z - 0.5;
            let tufts = noise(sides * vec2f(150,46)) * facing.x + noise(top * vec2f(150,46)) * facing.y + noise(front * vec2f(150,46)) * facing.z - 0.5;
            let mottle = noise(vec2f(p.x + p.z, p.y * 1.3 - p.z * 0.4) * 11.0) - 0.5;
            let detail = (1.0 - smoothstep(0.0006,0.0026,pixel)) * threads;
            tint *= 1.0 + 0.2 * mottle + tufts * 0.2 * (1.0 - smoothstep(0.003,0.012,pixel)) + 0.5*detail;
            rough = clamp(rough + 0.28*detail,0.36,0.92);
            let th = dot(t,normalize(v+camera.key.xyz)) + 0.09;
            let band = saturate(1.0-th*th);
            strand = (0.016 + 0.09*tint) * (1.0+detail) * pow(band,18.0) * saturate(dot(n,camera.key.xyz)) * camera.key_color.rgb;
        }
    }
    // Scalp under hair is a mat of short hair, not skin: no shine, and a broken surface.
    if finish == 12.0 && obj.dye.w > 0.0 {
        mat = smoothstep(0.15, 0.6, input.paint.r);
        let q = input.uv * 900.0;
        let near = 1.0 - smoothstep(0.0004, 0.0016, pixel);
        tint *= 1.0 + mat * (0.9 * (noise(q) - 0.5) + 0.8 * (noise(q * 2.7) - 0.5)) * near;
        n = normalize(n + mat * near * 0.7 * (grain_at.t * (noise(q + 3.1) - 0.5) + grain_at.b * (noise(q + 7.7) - 0.5)));
        rough = mix(rough, 1.0, mat);
        coat *= 1.0 - mat;
    }
    n = seen_from(n, v);
    nv = dot(n, v);
    let diffuse = tint * (1.0-metal);
    let r = reflect(-v, n);
    let f0 = mix(vec3f(select(0.04, 0.028, skin)), tint, metal) * (1.0 - 0.9 * mat);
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
    let reflection = studio(r,rough) * soft_fresnel(f0,nv,rough) + studio(r,0.2) * coat * fresnel(vec3f(0.04),nv);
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
        + reflection * mix(1.0, open, 0.75) * (1.0 - 0.85 * mat);
    var opacity = obj.tint.a;
    if finish == 14.0 {
        // Fibres standing off the cloth catch light at the edge.
        color += tint * (ambient_light(n) * open + camera.key_color.rgb * 0.25 * saturate(dot(n, camera.key.xyz) + 0.3)) * pow(1.0 - nv, 4.0) * 0.7;
    }
    if wet > 0.0 {
        // The tear film: a sharp window of the key light, and the room.
        let film = fresnel(vec3f(0.028), nv);
        color = color * (1.0 - film.x) + (studio(r, 0.06) * 0.5 + camera.key_color.rgb * pow(saturate(dot(r, camera.key.xyz)), 420.0) * 26.0) * film;
        color += camera.rim_color.rgb * pow(saturate(dot(r, camera.rim.xyz)), 260.0) * 6.0 * film;
    }
    opacity *= alpha;
    if obj.emission.y == 10.0 {
        // Alpha blending must not attenuate the tear film's reflection a second time.
        opacity = fresnel(vec3f(0.025),nv).x;
        let glint = pow(saturate(dot(r,camera.key.xyz)),360.0);
        color = (color + 0.64*glint*camera.key_color.rgb) / max(opacity,0.025);
    } else if obj.tint.a < 1.0 {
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

// Broken cloud on a flat ceiling, lit from the key and thinning to the horizon.
fn clouds(dir: vec3f, sky: vec3f) -> vec3f {
    let cover = camera.lamps[1].w;
    if cover <= 0.0 || dir.y < 0.015 { return sky; }
    let p = dir.xz / (dir.y + 0.16) * 1.5;
    var sum = 0.0;
    var size = 0.5;
    var q = p + 0.35 * vec2f(noise(p * 1.3), noise(p * 1.3 + 9.0));
    for (var i = 0; i < 6; i++) { sum += size * noise(q); q = q * mat2x2f(1.64, 1.2, -1.2, 1.64) + 3.7; size *= 0.52; }
    let edge = 0.72 - 0.34 * cover;
    let body = smoothstep(edge, edge + 0.26, sum);
    let toward = noise((p + camera.key.xz * 0.12) * 2.0) - noise(p * 2.0);
    let lit = camera.key_color.rgb * (0.36 + 0.3 * saturate(0.4 - toward)) + camera.above.rgb * 0.5;
    let under = mix(camera.above.rgb * 0.75 + camera.key_color.rgb * 0.1, camera.horizon.rgb, 0.35);
    let colour = mix(lit, under, smoothstep(edge + 0.12, edge + 0.5, sum)) * (1.0 + 0.8 * camera.ground.w * pow(saturate(dot(dir, camera.key.xyz)), 6.0));
    return mix(sky, colour, body * 0.9 * smoothstep(0.015, 0.2, dir.y));
}

@fragment
fn sky(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let ndc = vec2f(pos.x / camera.screen.x * 2.0 - 1.0, 1.0 - pos.y / camera.screen.y * 2.0);
    let far = camera.inverse * vec4f(ndc, 1.0, 1.0);
    let dir = normalize(far.xyz / far.w - camera.eye_weight.xyz);
    return vec4f(clouds(dir, sky_color(dir)), 1.0);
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

// Lens blur from depth. Blur radius in pixels is the lens strength times the change in 1/depth from the focal plane.
// Returns the radius and 1/depth, taking the nearest of the small depth texels so a sharp face keeps its edge.
fn blur_at(p: vec2f) -> vec2f {
    let size = vec2i(textureDimensions(scene_depth));
    let uv = p / camera.screen.xy;
    let q = vec2i(floor(uv * vec2f(size) - 0.5));
    var z = 1.0;
    for (var k = 0; k < 4; k++) { z = min(z, textureLoad(scene_depth, clamp(q + vec2i(k & 1, k >> 1), vec2i(0), size - 1), 0)); }
    let ndc = vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), z * 2.0 - 1.0, 1.0);
    let near = camera.inverse[0].w * ndc.x + camera.inverse[1].w * ndc.y + camera.inverse[2].w * ndc.z + camera.inverse[3].w;
    return vec2f(min(18.0, camera.light.w * camera.screen.y / 1080.0 * abs(near - 1.0 / max(camera.mid.w, 0.05))), near);
}

@fragment
fn defocus(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let here = textureLoad(image, vec2i(pos.xy), 0);
    if camera.light.w <= 0.0 { return here; }
    let c = blur_at(pos.xy);
    // Something nearer and out of focus spills over a sharp pixel.
    var reach = c.x;
    for (var k = 0; k < 8; k++) {
        let a = f32(k) * 0.7853982;
        let d = select(6.0, 14.0, (k & 1) == 1);
        let t = blur_at(pos.xy + vec2f(cos(a), sin(a)) * d);
        if t.y > c.y * 1.03 && t.x > d { reach = max(reach, t.x); }
    }
    if reach < 0.6 { return here; }
    var sum = here.rgb;
    var total = 1.0;
    for (var k = 0; k < 44; k++) {
        let d = sqrt((f32(k) + 0.6) / 44.0) * reach;
        let a = f32(k) * 2.3999632;
        let at = pos.xy + vec2f(cos(a), sin(a)) * d;
        let t = blur_at(at);
        // A surface behind this one cannot spread over it further than this one's own blur.
        let own = select(t.x, min(t.x, c.x * 1.4), t.y < c.y);
        let w = smoothstep(d - 1.2, d + 0.4, own);
        sum += min(textureSampleLevel(image, bilinear, at / camera.screen.xy, 0.0).rgb, vec3f(24.0)) * w;
        total += w;
    }
    return vec4f(sum / total, here.a);
}

fn tone(hdr: vec3f) -> vec3f {
    // Very bright colour burns towards white, as film does, and never clips to a neon hue.
    let top = max(hdr.r, max(hdr.g, hdr.b));
    let x = mix(hdr, vec3f(dot(hdr, vec3f(0.2126, 0.7152, 0.0722)) * 0.6 + top * 0.4), 0.7 * smoothstep(0.9, 9.0, top));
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