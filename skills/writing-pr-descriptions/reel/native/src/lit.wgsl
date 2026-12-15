struct Object {
    model: mat4x4f,
    tint: vec4f,
    surface: vec4f, // metalness, roughness, clearcoat, wood
    emission: vec4f,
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
    screen: vec4f,
    lamps: array<vec4f, 8>,
    style: vec4f,     // outline, cel bands, palette mix, paper texture
    ink: vec4f,       // outline colour, w = tilt-shift blur
    shade: vec4f,     // palette: dark stop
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
    let key = direct(n,v,camera.key.xyz,diffuse,f0,rough,coat) * camera.key_color.rgb;
    let rim = direct(n,v,camera.rim.xyz,diffuse,f0,rough,coat) * camera.rim_color.rgb;
    let ambient = diffuse * mix(camera.ground.rgb,camera.above.rgb,0.5+0.5*n.y);
    var lamps = vec3f(0.0);
    for (var i = 0u; i < u32(camera.film.w); i++) {
        let at = camera.lamps[i * 2u];
        let to = at.xyz - input.world;
        let d = length(to);
        let fall = saturate(1.0 - d / at.w);
        lamps += direct(n,v,to / max(d, 0.001),diffuse,f0,rough,coat) * camera.lamps[i * 2u + 1u].rgb
            * fall * fall / (1.0 + d * d);
    }
    let reflection = studio(r,rough) * fresnel(f0,nv) + studio(r,0.2) * coat * fresnel(vec3f(0.04),nv);
    var color = key * visibility(input.world,n) + rim + ambient + reflection + lamps;
    var opacity = obj.tint.a;
    if opacity < 1.0 {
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

@fragment
fn accumulate(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    return textureLoad(image, vec2i(pos.xy), 0) * camera.eye_weight.w;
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