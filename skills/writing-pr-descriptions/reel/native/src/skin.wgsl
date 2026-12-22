// Pose every vertex of every person for one shutter sample: expression first, then the skeleton.
struct Rest { at: vec3f, unit: u32, normal: vec3f, units: u32, joints: u32, parts: u32, who: u32, out: u32 }
struct Shift { by: vec3f, unit: u32, turn: vec3f, pad: f32 }

@group(0) @binding(0) var<storage, read> rest: array<Rest>;
@group(0) @binding(1) var<storage, read> shifts: array<Shift>;
@group(0) @binding(2) var<storage, read> joints: array<vec4f>; // three rows a joint, JOINTS a person
@group(0) @binding(3) var<storage, read> face: array<f32>;     // UNITS a person
@group(0) @binding(4) var<storage, read_write> posed: array<f32>;

override JOINTS: u32;
override UNITS: u32;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
    if id.x >= arrayLength(&rest) { return; }
    let r = rest[id.x];
    var p = r.at;
    var n = r.normal;
    for (var i = r.unit; i < r.unit + r.units; i++) {
        let s = shifts[i];
        let w = face[r.who * UNITS + s.unit];
        p += s.by * w;
        n += s.turn * w;
    }
    let parts = unpack4x8unorm(r.parts);
    var a = vec4f(0.0);
    var b = vec4f(0.0);
    var c = vec4f(0.0);
    for (var k = 0u; k < 4u; k++) {
        if parts[k] == 0.0 { continue; }
        let j = 3u * (r.who * JOINTS + ((r.joints >> (8u * k)) & 0xffu));
        a += joints[j] * parts[k];
        b += joints[j + 1u] * parts[k];
        c += joints[j + 2u] * parts[k];
    }
    let q = vec4f(p, 1.0);
    let m = normalize(vec3f(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)));
    let o = r.out * 6u;
    posed[o] = dot(a, q);
    posed[o + 1u] = dot(b, q);
    posed[o + 2u] = dot(c, q);
    posed[o + 3u] = m.x;
    posed[o + 4u] = m.y;
    posed[o + 5u] = m.z;
}
