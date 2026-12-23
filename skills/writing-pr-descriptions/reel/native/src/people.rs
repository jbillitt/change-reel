//! People: MakeHuman's CC0 body, reshaped per actor, dressed, and bound to the play's rig.
//! Geometry is built once per actor here; `skin.wgsl` poses it on the GPU for every shutter sample.
use std::{collections::{BTreeMap, HashMap}, error::Error, fs, path::PathBuf, sync::{Arc, Mutex}};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
type V3 = [f32; 3];

fn add(a: V3, b: V3) -> V3 { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
fn sub(a: V3, b: V3) -> V3 { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn mul(a: V3, k: f32) -> V3 { [a[0] * k, a[1] * k, a[2] * k] }
fn dot(a: V3, b: V3) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
fn unit(a: V3) -> V3 { mul(a, 1.0 / dot(a, a).sqrt().max(1e-9)) }

/// An affine map: three columns and a translation.
#[derive(Clone, Copy, Debug)]
pub struct Map { c: [V3; 3], t: V3 }

impl Map {
    const ID: Map = Map { c: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], t: [0.0; 3] };
    fn of(m: &[f32; 16]) -> Map { Map { c: [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]], t: [m[12], m[13], m[14]] } }
    fn turn(&self, v: V3) -> V3 { add(add(mul(self.c[0], v[0]), mul(self.c[1], v[1])), mul(self.c[2], v[2])) }
    fn at(&self, v: V3) -> V3 { add(self.turn(v), self.t) }
    fn then(&self, b: &Map) -> Map { Map { c: b.c.map(|c| self.turn(c)), t: self.at(b.t) } }
    fn inverse(&self) -> Map {
        let [a, b, c] = self.c;
        let det = dot(a, cross(b, c));
        let k = if det.abs() > 1e-20 { 1.0 / det } else { 0.0 };
        let r = [mul(cross(b, c), k), mul(cross(c, a), k), mul(cross(a, b), k)];
        let inv = Map { c: [[r[0][0], r[1][0], r[2][0]], [r[0][1], r[1][1], r[2][1]], [r[0][2], r[1][2], r[2][2]]], t: [0.0; 3] };
        Map { t: mul(inv.turn(self.t), -1.0), ..inv }
    }
    /// The rotation alone, with a new origin.
    fn frame(&self, t: V3) -> Map {
        let y = unit(self.c[1]);
        let x = unit(sub(self.c[0], mul(y, dot(self.c[0], y))));
        Map { c: [x, y, cross(x, y)], t }
    }
    fn shift(&self, v: V3) -> Map { Map { t: self.at(v), ..*self } }
    fn quat(&self) -> [f32; 4] {
        let [a, b, c] = self.c;
        let t = a[0] + b[1] + c[2];
        let q = if t > 0.0 { let s = (t + 1.0).sqrt() * 2.0; [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, 0.25 * s] }
        else if a[0] > b[1] && a[0] > c[2] { let s = (1.0 + a[0] - b[1] - c[2]).sqrt() * 2.0; [0.25 * s, (b[0] + a[1]) / s, (c[0] + a[2]) / s, (b[2] - c[1]) / s] }
        else if b[1] > c[2] { let s = (1.0 + b[1] - a[0] - c[2]).sqrt() * 2.0; [(b[0] + a[1]) / s, 0.25 * s, (c[1] + b[2]) / s, (c[0] - a[2]) / s] }
        else { let s = (1.0 + c[2] - a[0] - b[1]).sqrt() * 2.0; [(c[0] + a[2]) / s, (c[1] + b[2]) / s, 0.25 * s, (a[1] - b[0]) / s] };
        let n = q.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
        q.map(|x| x / n)
    }
    fn turned(q: [f32; 4], t: V3) -> Map {
        let [x, y, z, w] = q;
        Map { c: [[1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + z * w), 2.0 * (x * z - y * w)],
                  [2.0 * (x * y - z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + x * w)],
                  [2.0 * (x * z + y * w), 2.0 * (y * z - x * w), 1.0 - 2.0 * (x * x + y * y)]], t }
    }
    /// Part of the way from this rotation to another.
    fn towards(&self, b: &Map, u: f32, t: V3) -> Map {
        let (p, mut q) = (self.quat(), b.quat());
        if p.iter().zip(&q).map(|(a, b)| a * b).sum::<f32>() < 0.0 { q = q.map(|x| -x); }
        let r: [f32; 4] = std::array::from_fn(|i| p[i] + (q[i] - p[i]) * u);
        let n = r.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-9);
        Map::turned(r.map(|x| x / n), t)
    }
    fn about(axis: V3, angle: f32) -> Map {
        let (s, c) = (angle * 0.5).sin_cos();
        Map::turned([axis[0] * s, axis[1] * s, axis[2] * s, c], [0.0; 3])
    }
    fn rows(&self) -> [[f32; 4]; 3] { std::array::from_fn(|r| [self.c[0][r], self.c[1][r], self.c[2][r], self.t[r]]) }
}

// ---------- files ----------
#[derive(serde::Deserialize)]
struct Array { r#type: String, shape: Vec<usize>, at: usize, size: usize }

struct Pack { head: serde_json::Value, arrays: HashMap<String, Array>, blob: Vec<u8> }

pub fn folder() -> PathBuf {
    std::env::var_os("REEL_PEOPLE").map_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("assets/people"), PathBuf::from)
}

impl Pack {
    fn open(name: &str) -> Result<Pack> {
        let path = folder().join(format!("{name}.bin"));
        let data = fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        let n = u32::from_le_bytes(data.get(..4).ok_or("short people file")?.try_into()?) as usize;
        let mut head: serde_json::Value = serde_json::from_slice(data.get(4..4 + n).ok_or("short people file")?)?;
        let arrays = serde_json::from_value(head["arrays"].take())?;
        Ok(Pack { head, arrays, blob: data[4 + n..].to_vec() })
    }
    fn bytes(&self, name: &str, kind: &str) -> Result<(Vec<u8>, &[usize])> {
        let a = self.arrays.get(name).ok_or_else(|| format!("people file has no {name}"))?;
        if a.r#type != kind { return Err(format!("{name} is {}, not {kind}", a.r#type).into()); }
        let raw = miniz_oxide::inflate::decompress_to_vec_zlib(&self.blob[a.at..a.at + a.size]).map_err(|e| format!("{name}: {e:?}"))?;
        Ok((raw, &a.shape))
    }
    fn u16s(&self, name: &str) -> Result<Vec<u16>> { Ok(self.bytes(name, "uint16")?.0.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect()) }
    fn u8s(&self, name: &str) -> Result<Vec<u8>> { Ok(self.bytes(name, "uint8")?.0) }
    /// Undo the bake's 16-bit steps: columns stored apart, each as differences.
    fn floats(&self, name: &str) -> Result<Vec<f32>> {
        let (raw, shape) = self.bytes(name, "int16")?;
        let (cols, rows) = (shape[0], shape[1]);
        let k = self.head["scale"][name].as_f64().ok_or("array without a scale")? as f32;
        let mut out = vec![0.0; cols * rows];
        for c in 0..cols {
            let mut v = 0i16;
            for r in 0..rows {
                let at = 2 * (c * rows + r);
                v = v.wrapping_add(i16::from_le_bytes([raw[at], raw[at + 1]]));
                out[r * cols + c] = v as f32 * k;
            }
        }
        Ok(out)
    }
    fn vectors(&self, name: &str) -> Result<Vec<V3>> { Ok(self.floats(name)?.chunks_exact(3).map(|p| [p[0], p[1], p[2]]).collect()) }
}

// ---------- what the play asks for ----------
#[derive(serde::Deserialize, Clone)]
pub struct Actor {
    /// The person this actor is, and optionally another they resemble, with how much.
    pub person: String,
    #[serde(default)]
    pub like: Option<(String, f32)>,
    /// Heavier (to 1) or slighter (to -1) than that person.
    #[serde(default)]
    pub weight: f32,
    /// Garments, whose hidden skin is left out.
    #[serde(default)]
    pub wear: Vec<String>,
}

/// One surface of an actor: their skin, eyes, or something they wear.
#[derive(serde::Deserialize, Clone)]
pub struct Part {
    pub who: usize,
    pub part: String,
    /// One region of a garment (top, bottom ...), so each takes its own colour.
    #[serde(default)]
    pub region: Option<u8>,
    /// Metres outwards, so a pullover clears the trousers under it.
    #[serde(default)]
    pub puff: f32,
    /// Metres a top hangs lower than it was cut, so it meets the trousers.
    #[serde(default)]
    pub hem: f32,
    /// Hair under a hat: the hat line's height over the head joint, and its rise for each metre forwards.
    #[serde(default)]
    pub under: Option<[f32; 2]>,
}

/// The rig's answer for one actor and one moment.
#[derive(serde::Deserialize, Clone, Default)]
#[serde(default)]
pub struct Pose {
    pub root: Vec<f32>,
    /// hips, head, then left and right: upper arm, forearm, hand, thigh, shin, foot.
    pub joints: Vec<[f32; 16]>,
    /// Left and right hand: finger curl, index curl, thumb, spread.
    pub hands: [[f32; 4]; 2],
    /// Gaze as yaw and pitch, each eye.
    pub gaze: [f32; 2],
    /// Expression units by index, with weights.
    pub face: Vec<(usize, f32)>,
}

const SIDE: usize = 24; // joints per side: clavicle, upper, fore, wrist, hand, 15 finger joints, thigh, shin, foot, toe
const TORSO: usize = 5;
pub const JOINTS: usize = TORSO + 2 * SIDE + 2; // and two eyes
pub const UNITS: usize = 32;
const HIPS: usize = 0;
const SPINE: usize = 1;
const CHEST: usize = 2;
const NECK: usize = 3;
const HEAD: usize = 4;
const CLAV: usize = 0;
const UPPER: usize = 1;
const FORE: usize = 2;
const WRIST: usize = 3;
const HAND: usize = 4;
const THUMB: usize = 5;
const THIGH: usize = 20;
const SHIN: usize = 21;
const FOOT: usize = 22;
const TOE: usize = 23;
const EYES: usize = TORSO + 2 * SIDE;

/// The rig's own proportions, as native-cast.mjs builds it.
#[derive(serde::Deserialize, Clone)]
pub struct Rig { pub arm: f32, pub fore: f32, pub thigh: f32, pub shin: f32 }

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct Rest { pub at: V3, pub unit: u32, pub normal: V3, pub units: u32, pub joints: [u8; 4], pub parts: [u8; 4], pub who: u32, pub out: u32 }

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
pub struct Shift { pub by: V3, pub unit: u32, pub turn: V3, pub pad: f32 }

pub struct Surface { pub rest: Vec<Rest>, pub shifts: Vec<Shift>, pub uv: Vec<[u16; 2]>, pub index: Vec<u32>, /** Scalp, 0 to 1, for each vertex; empty for none. */ pub scalp: Vec<f32> }

struct Base {
    pack: Pack,
    mean: Vec<V3>,
    joint: Vec<[u8; 4]>,
    part: Vec<[u8; 4]>,
    /// Expression entries of each base vertex.
    starts: Vec<u32>,
    entries: Vec<(u8, V3, V3)>,
}

/// An actor's body in the shape they were cast in, still in the modelling pose.
pub struct Body { at: Vec<V3>, eye: f32, joints: Vec<V3>, tips: HashMap<String, V3>, bind: Vec<Map>, spine: [V3; 3] }

pub struct Wardrobe { base: Base, garments: Mutex<HashMap<String, Arc<Garment>>>, rig: Rig, pub bodies: Vec<Body>, actors: Vec<Actor> }

struct Garment { refs: Vec<[u16; 3]>, bary: Vec<V3>, off: Vec<V3>, scale: [(usize, usize, f32); 3], uv: Vec<[u16; 2]>, vertex: Vec<u16>, index: Vec<u16>, region: Vec<u8>, hides: Vec<(u16, u16)>, /** Moves with the skull alone, whatever the face does. */ stiff: bool }

fn pairs(v: Vec<u16>) -> Vec<[u16; 2]> { v.chunks_exact(2).map(|p| [p[0], p[1]]).collect() }

impl Garment {
    fn open(name: &str) -> Result<Garment> {
        if !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') { return Err(format!("bad garment name {name}").into()); }
        let p = Pack::open(&format!("wear/{name}"))?;
        let two = p.floats("bary")?;
        Ok(Garment {
            refs: p.u16s("refs")?.chunks_exact(3).map(|r| [r[0], r[1], r[2]]).collect(),
            bary: two.chunks_exact(2).map(|b| [b[0], b[1], 1.0 - b[0] - b[1]]).collect(),
            off: p.vectors("off")?,
            scale: serde_json::from_value(p.head["fit"].clone())?,
            uv: pairs(p.u16s("uv")?), vertex: p.u16s("vertex")?, index: p.u16s("index")?, region: p.u8s("region")?,
            stiff: p.head.get("stiff").is_some_and(|v| v == true),
            hides: p.u16s("hides")?.chunks_exact(2).map(|h| (h[0], h[1])).collect(),
        })
    }
}

/// Where a garment's vertices sit on this body.
fn fitted(body: &Body, g: &Garment) -> Vec<V3> {
    let size: V3 = std::array::from_fn(|k| { let (a, b, d) = g.scale[k]; (body.at[a][k] - body.at[b][k]).abs() / d });
    g.refs.iter().zip(&g.bary).zip(&g.off).map(|((r, w), o)| {
        let p = (0..3).fold([0.0; 3], |p, k| add(p, mul(body.at[r[k] as usize], w[k])));
        [p[0] + o[0] * size[0], p[1] + o[1] * size[1], p[2] + o[2] * size[2]]
    }).collect()
}

pub struct Thin { pub acts: Vec<Vec<(V3, V3)>>, pub uv: Vec<[u16; 2]>, pub scalp: Vec<f32> }

/// Fewer triangles for a small figure: the vertices of each cell become one. Seams split the picture, not the surface,
/// so both sides of one share the cell's position and keep their own place in the picture.
pub fn thin(rest: &[V3], acts: &[Vec<(V3, V3)>], uv: &[[u16; 2]], scalp: &[f32], index: &[u32], step: impl Fn(V3) -> f32) -> Thin {
    let mut island: Vec<u32> = (0..rest.len() as u32).collect();
    fn find(p: &mut [u32], mut i: u32) -> u32 { while p[i as usize] != i { p[i as usize] = p[p[i as usize] as usize]; i = p[i as usize]; } i }
    for t in index.chunks_exact(3) { for k in 1..3 { let (a, b) = (find(&mut island, t[0]), find(&mut island, t[k])); island[a.max(b) as usize] = a.min(b); } }
    let mut cells: HashMap<[i32; 4], usize> = HashMap::new();
    let mut corners: HashMap<(usize, u32), usize> = HashMap::new();
    let (mut sums, mut pictures): (Vec<(Vec<(V3, V3)>, f32)>, Vec<([u16; 2], f32, f32, usize)>) = (vec![], vec![]);
    let mut used = vec![false; rest.len()];
    for &i in index { used[i as usize] = true; }
    let at: Vec<usize> = (0..rest.len()).map(|i| {
        if !used[i] { return usize::MAX; }
        let c = step(rest[i]);
        let key = rest[i].map(|v| (v / c).floor() as i32);
        let cell = *cells.entry([key[0], key[1], key[2], (c * 1e5) as i32]).or_insert_with(|| { sums.push((vec![([0.0; 3], [0.0; 3]); acts.len()], 0.0)); sums.len() - 1 });
        for (s, a) in sums[cell].0.iter_mut().zip(acts) { *s = (add(s.0, a[i].0), add(s.1, a[i].1)); }
        sums[cell].1 += 1.0;
        let own = find(&mut island, i as u32);
        let corner = *corners.entry((cell, own)).or_insert_with(|| { pictures.push(([0; 2], 0.0, f32::MAX, cell)); pictures.len() - 1 });
        let p = &mut pictures[corner];
        // Averaging the picture would smear a mouth into its lips: keep the vertex nearest the middle of the cell.
        let off = (0..3).map(|k| (rest[i][k] / c - key[k] as f32 - 0.5).powi(2)).sum::<f32>();
        if off < p.2 { *p = (uv.get(i).copied().unwrap_or_default(), scalp.get(i).copied().unwrap_or(0.0), off, cell); }
        corner
    }).collect();
    let mut out = Thin { acts: vec![vec![]; acts.len()], uv: vec![], scalp: vec![] };
    let mut seen = std::collections::HashSet::new();
    for t in index.chunks_exact(3) {
        let c = [0, 1, 2].map(|k| at[t[k] as usize]);
        let mut cell = c.map(|c| pictures[c].3);
        if cell[0] == cell[1] || cell[1] == cell[2] || cell[2] == cell[0] { continue; }
        cell.sort();
        if !seen.insert(cell) { continue; }
        for c in c {
            let (uv, scalp, _, cell) = pictures[c];
            let (sum, m) = &sums[cell];
            for (o, s) in out.acts.iter_mut().zip(sum) { o.push((mul(s.0, 1.0 / m), unit(s.1))); }
            out.uv.push(uv);
            out.scalp.push(scalp);
        }
    }
    out
}

/// Points in a grid, to ask whether any lies within a distance.
struct Near { reach: f32, cells: HashMap<[i32; 3], Vec<V3>> }
impl Near {
    fn new(reach: f32) -> Self { Near { reach, cells: HashMap::new() } }
    fn cell(&self, p: V3) -> [i32; 3] { p.map(|v| (v / self.reach).floor() as i32) }
    fn put(&mut self, p: V3) { let c = self.cell(p); self.cells.entry(c).or_default().push(p); }
    fn any(&self, p: V3) -> bool {
        let c = self.cell(p);
        (0..27).any(|i| self.cells.get(&[c[0] + i % 3 - 1, c[1] + i / 3 % 3 - 1, c[2] + i / 9 - 1])
            .is_some_and(|near| near.iter().any(|&q| { let d = sub(p, q); d[0] * d[0] + d[1] * d[1] + d[2] * d[2] < self.reach * self.reach })))
    }
}

fn normals(at: &[V3], tris: impl Iterator<Item = [usize; 3]>) -> Vec<V3> {
    let mut n = vec![[0.0; 3]; at.len()];
    for [a, b, c] in tris {
        let f = cross(sub(at[b], at[a]), sub(at[c], at[a]));
        for i in [a, b, c] { n[i] = add(n[i], f); }
    }
    n.into_iter().map(unit).collect()
}

/// A bone's frame: y back along the bone, z towards `ahead`, so x is the hinge.
fn bone(from: V3, to: V3, ahead: V3) -> Map {
    let y = unit(sub(from, to));
    let z = unit(sub(ahead, mul(y, dot(ahead, y))));
    Map { c: [cross(y, z), y, z], t: from }
}

impl Wardrobe {
    pub fn open(actors: Vec<Actor>, rig: Rig) -> Result<Wardrobe> {
        let pack = Pack::open("shapes")?;
        let mean = pack.vectors("mean")?;
        let four = |name| -> Result<Vec<[u8; 4]>> { Ok(pack.u8s(name)?.chunks_exact(4).map(|p| [p[0], p[1], p[2], p[3]]).collect()) };
        let (joint, part) = (four("weight:joint")?, four("weight:part")?);
        let (vertex, id, step, turn) = (pack.u16s("unit:vertex")?, pack.u8s("unit:id")?, pack.vectors("unit:move")?, pack.vectors("unit:turn")?);
        let mut starts = vec![0u32; mean.len() + 1];
        for &v in &vertex { starts[v as usize + 1] += 1; }
        for i in 1..starts.len() { starts[i] += starts[i - 1]; }
        let entries = id.iter().zip(step.iter().zip(&turn)).map(|(&u, (&m, &t))| (u, m, t)).collect();
        let base = Base { pack, mean, joint, part, starts, entries };
        let mut w = Wardrobe { base, garments: Mutex::default(), rig, bodies: vec![], actors: vec![] };
        for a in &actors { let b = w.body(a)?; w.bodies.push(b); }
        w.actors = actors;
        Ok(w)
    }

    fn body(&self, a: &Actor) -> Result<Body> {
        let b = &self.base;
        let mut at = b.mean.clone();
        let mut joints = vec![[0.0f32; 3]; EYES];
        let mut tips: HashMap<String, V3> = HashMap::new();
        let mut sum = 0.0;
        let mut mix = |who: &str, k: f32| -> Result<()> {
            for (p, d) in at.iter_mut().zip(b.pack.vectors(&format!("person:{who}"))?) { *p = add(*p, mul(d, k)); }
            let info = &b.pack.head["people"][who];
            let j: Vec<V3> = serde_json::from_value(info["joints"].clone())?;
            for (p, q) in joints.iter_mut().zip(j) { *p = add(*p, mul(q, k)); }
            let t: HashMap<String, V3> = serde_json::from_value(info["tips"].clone())?;
            for (n, q) in t { let p = tips.entry(n).or_insert([0.0; 3]); *p = add(*p, mul(q, k)); }
            sum += k;
            Ok(())
        };
        let other = a.like.as_ref().map_or(0.0, |l| l.1.clamp(0.0, 1.0));
        mix(&a.person, 1.0 - other)?;
        if let Some((who, k)) = &a.like { if *k > 0.0 { mix(who, other)?; } }
        if a.weight != 0.0 {
            let man = b.pack.head["people"][&a.person]["sex"].as_f64().unwrap_or(0.0) > 0.5;
            let name = format!("{}:{}", if a.weight > 0.0 { "more" } else { "less" }, if man { "man" } else { "woman" });
            for (p, d) in at.iter_mut().zip(b.pack.vectors(&name)?) { *p = add(*p, mul(d, a.weight.abs().min(1.0))); }
        }
        // The eyeballs sit where the reshaped sockets are.
        let mut eye = 0.0;
        for (name, range) in [("eye.L", 14598..14670), ("eye.R", 14670..14742)] {
            let n = range.len() as f32;
            let centre = mul(at[range.clone()].iter().fold([0.0; 3], |a, &b| add(a, b)), 1.0 / n);
            eye += at[range].iter().map(|&p| dot(sub(p, centre), sub(p, centre)).sqrt()).sum::<f32>() / n * 0.5;
            tips.insert(name.into(), centre);
        }
        let bind = self.bind(&joints, &tips);
        let spine = [joints[SPINE], joints[CHEST], joints[NECK]].map(|p| sub(p, joints[HIPS]));
        Ok(Body { at, eye, joints, tips, bind, spine })
    }

    /// For each joint, the map from the modelling pose into the rig joint's own frame.
    fn bind(&self, j: &[V3], tips: &HashMap<String, V3>) -> Vec<Map> {
        let mut out = vec![Map::ID; JOINTS];
        let plain = |p: V3| Map { t: mul(p, -1.0), ..Map::ID };
        for k in [HIPS, SPINE, CHEST, NECK, HEAD] { out[k] = plain(j[k]); }
        for s in 0..2 {
            let o = TORSO + s * SIDE;
            let side = if s == 0 { 1.0 } else { -1.0 };
            let (shoulder, elbow, wrist) = (j[o + UPPER], j[o + FORE], j[o + HAND]);
            let ahead = sub(wrist, elbow);
            let long = |f: Map, from: V3, to: V3, want: f32| {
                let k = want / dot(sub(to, from), sub(to, from)).sqrt().max(1e-6);
                Map { c: [[1.0, 0.0, 0.0], [0.0, k, 0.0], [0.0, 0.0, 1.0]], t: [0.0; 3] }.then(&f.inverse())
            };
            let upper = bone(shoulder, elbow, ahead);
            // The forearm shares the elbow's hinge axis.
            let fore = { let y = unit(sub(elbow, wrist)); let x = unit(sub(upper.c[0], mul(y, dot(upper.c[0], y)))); Map { c: [x, y, cross(x, y)], t: elbow } };
            out[o + CLAV] = plain(j[o + CLAV]);
            out[o + UPPER] = long(upper, shoulder, elbow, self.rig.arm);
            out[o + FORE] = long(fore, elbow, wrist, self.rig.fore);
            // The hand: fingers down, thumb ahead, palm towards the body.
            let knuckle = tips[if s == 0 { "knuckle.L" } else { "knuckle.R" }];
            let hand = bone(wrist, knuckle, sub(j[o + THUMB + 3], j[o + THUMB + 12]));
            out[o + HAND] = hand.inverse();
            // Half of the forearm's twist, so it never wrings at the wrist.
            let half = { let z = unit(sub(hand.c[2], mul(fore.c[1], dot(hand.c[2], fore.c[1])))); bone(j[o + WRIST], wrist, add(fore.c[2], z)) };
            let k = self.rig.fore / dot(sub(wrist, elbow), sub(wrist, elbow)).sqrt().max(1e-6);
            out[o + WRIST] = Map { c: [[1.0, 0.0, 0.0], [0.0, k, 0.0], [0.0, 0.0, 1.0]], t: [0.0; 3] }.then(&half.inverse());
            for f in 0..15 { out[o + THUMB + f] = Map { t: j[o + THUMB + f], ..hand }.inverse(); }
            let forward = [0.0, 0.0, 1.0];
            let (hip, knee, ankle) = (j[o + THIGH], j[o + SHIN], j[o + FOOT]);
            out[o + THIGH] = long(bone(hip, knee, forward), hip, knee, self.rig.thigh);
            out[o + SHIN] = long(bone(knee, ankle, forward), knee, ankle, self.rig.shin);
            // Feet point a little outwards in the modelling pose; keep a part of that.
            let toe = sub(j[o + TOE], ankle);
            let out_turn = Map::about([0.0, 1.0, 0.0], -(toe[0].atan2(toe[2]) - side * 0.1));
            out[o + FOOT] = out_turn.then(&plain(ankle));
            out[o + TOE] = out[o + FOOT];
            out[EYES + s] = plain(tips[if s == 0 { "eye.L" } else { "eye.R" }]);
        }
        out
    }

    /// The posed joints of one actor, as rows for the GPU.
    pub fn palette(&self, who: usize, pose: &Pose, out: &mut [[[f32; 4]; 3]]) -> Result<()> {
        let body = self.bodies.get(who).ok_or("pose names an unknown actor")?;
        let root: [f32; 16] = pose.root.as_slice().try_into().map_err(|_| "a pose needs a root matrix")?;
        if pose.joints.len() != 14 { return Err("a pose needs fourteen joints".into()); }
        let root = Map::of(&root);
        let back = root.inverse();
        let g: Vec<Map> = pose.joints.iter().map(|m| back.then(&Map::of(m))).collect();
        let (torso, head) = (g[0], g[1]);
        let mut w = vec![Map::ID; JOINTS];
        // The rig leans as one piece; a spine bends, so the pelvis takes a part and the chest the whole.
        let upright = Map { t: torso.t, ..Map::ID };
        let pelvis = upright.towards(&torso, 0.4, torso.t);
        w[HIPS] = pelvis;
        let chest_at = torso.at(body.spine[1]);
        let waist = mul(add(pelvis.at(body.spine[0]), torso.at(body.spine[0])), 0.5);
        w[SPINE] = pelvis.towards(&torso, 0.5, waist);
        w[CHEST] = torso.frame(chest_at);
        // Breath swells the chest, which the rig carries as a scale on the torso node.
        w[CHEST] = Map { c: [mul(w[CHEST].c[0], 1.0), mul(w[CHEST].c[1], 1.0), mul(w[CHEST].c[2], dot(torso.c[2], torso.c[2]).sqrt())], ..w[CHEST] };
        let neck_at = torso.at(body.spine[2]);
        w[NECK] = torso.towards(&head, 0.45, neck_at);
        w[HEAD] = head;
        for s in 0..2 {
            let o = TORSO + s * SIDE;
            let side = if s == 0 { 1.0 } else { -1.0 };
            let limb = &g[2 + 6 * s..];
            let (upper, fore, hand) = (limb[0], limb[1], limb[2]);
            // A raised arm lifts its shoulder blade with it.
            let raise = ((torso.inverse().turn(mul(upper.c[1], -1.0))[1] + 0.25) / 1.25).clamp(0.0, 1.0);
            let rest = add(torso.t, torso.turn(sub(body.joints[o + CLAV], body.joints[HIPS])));
            let lift = torso.frame([0.0; 3]).then(&Map::about([0.0, 0.0, 1.0], side * (0.42 * raise - 0.24 * (1.0 - raise))));
            w[o + CLAV] = Map { t: rest, ..lift };
            let shoulder = body.bind[o + CLAV].at(body.joints[o + UPPER]);
            let up = w[o + CLAV].at(shoulder);
            // The arm hangs from where the shoulder really is; the elbow and wrist keep their authored places.
            let settle = sub(up, upper.t);
            w[o + UPPER] = upper;
            // A hanging arm drops with its shoulder, or the sleeve head swells.
            w[o + UPPER].t = add(upper.t, if raise > 0.0 { mul(settle, 0.5 * raise) } else { [0.0, settle[1] * 0.6, 0.0] });
            w[o + FORE] = fore;
            w[o + HAND] = hand;
            let along = unit(mul(fore.c[1], -1.0));
            let palm = sub(hand.c[2], mul(along, dot(hand.c[2], along)));
            let half = bone([0.0; 3], along, add(fore.c[2], unit(palm)));
            let share = dot(sub(body.joints[o + WRIST], body.joints[o + FORE]), sub(body.joints[o + HAND], body.joints[o + FORE]))
                / dot(sub(body.joints[o + HAND], body.joints[o + FORE]), sub(body.joints[o + HAND], body.joints[o + FORE])).max(1e-9);
            w[o + WRIST] = Map { t: add(fore.t, mul(sub(hand.t, fore.t), share)), ..half };
            let [curl, index, thumb, spread] = pose.hands[s];
            for f in 0..5 {
                let mut parent = hand;
                let mut from = body.joints[o + HAND];
                for k in 0..3 {
                    let i = o + THUMB + 3 * f + k;
                    let local = body.bind[o + HAND].turn(sub(body.joints[i], from));
                    let turn = if f == 0 {
                        // The thumb swings across the palm, then folds.
                        Map::about([0.0, -side, 0.0], thumb * [0.55, 0.15, 0.1][k]).then(&Map::about([0.0, 0.0, -side], thumb * [0.15, 0.5, 0.6][k]))
                    } else {
                        let c = if f == 1 { index } else { curl * (1.0 + 0.06 * (f as f32 - 2.0)) };
                        let fan = if k == 0 { spread * [0.0, 0.16, 0.03, -0.1, -0.24][f] } else { 0.0 };
                        Map::about([1.0, 0.0, 0.0], -fan).then(&Map::about([0.0, 0.0, -side], c * [0.85, 1.1, 0.65][k]))
                    };
                    parent = parent.shift(local).then(&turn);
                    w[i] = parent;
                    from = body.joints[i];
                }
            }
            w[o + THIGH] = limb[3];
            w[o + SHIN] = limb[4];
            w[o + FOOT] = limb[5];
            let ball = body.bind[o + FOOT].at(body.joints[o + TOE]);
            // The toes stay down as the heel comes up.
            let pitch = limb[5].c[2][1].clamp(-0.7, 0.0);
            let toe = Map::about([1.0, 0.0, 0.0], pitch * 0.8);
            w[o + TOE] = limb[5].shift(ball).then(&toe).then(&Map { t: mul(ball, -1.0), ..Map::ID });
            let eye = body.bind[HEAD].at(body.tips[if s == 0 { "eye.L" } else { "eye.R" }]);
            w[EYES + s] = head.shift(eye).then(&Map::about([0.0, 1.0, 0.0], pose.gaze[0])).then(&Map::about([1.0, 0.0, 0.0], pose.gaze[1]));
        }
        for i in 0..JOINTS { out[i] = root.then(&w[i]).then(&body.bind[i]).rows(); }
        Ok(())
    }

    fn garment(&self, name: &str) -> Result<Arc<Garment>> {
        let mut known = self.garments.lock().map_err(|_| "wardrobe poisoned")?;
        if let Some(g) = known.get(name) { return Ok(g.clone()); }
        let g = Arc::new(Garment::open(name)?);
        known.insert(name.into(), g.clone());
        Ok(g)
    }

    pub fn surface(&self, part: &Part, who: u32) -> Result<Surface> {
        let (body, actor) = (self.bodies.get(part.who).ok_or("part names an unknown actor")?, &self.actors[part.who]);
        match part.part.as_str() {
            "eyes" => Ok(self.eyes(body, who)),
            "skin" => {
                let mut hidden = vec![false; self.base.mean.len()];
                let mut cloth = Near::new(0.075);
                for name in &actor.wear {
                    // "stripes:1" wears only that region of it.
                    let (name, regions) = name.split_once(':').unwrap_or((name, ""));
                    let g = self.garment(name)?;
                    if g.hides.is_empty() { continue; }
                    for &(a, b) in &g.hides { hidden[a as usize..=b as usize].fill(true); }
                    let at = fitted(body, &g);
                    for (t, r) in g.index.chunks_exact(3).zip(&g.region) {
                        if !regions.is_empty() && !regions.split(',').any(|w| w.parse() == Ok(*r)) { continue; }
                        let [a, b, c] = [0, 1, 2].map(|k| at[g.vertex[t[k] as usize] as usize]);
                        for p in [a, b, c, mul(add(add(a, b), c), 1.0 / 3.0), mul(add(a, b), 0.5), mul(add(b, c), 0.5), mul(add(c, a), 0.5)] { cloth.put(p); }
                    }
                }
                // A garment lists more skin than it covers. Skin with no cloth near it shows, and so does a margin
                // of it inside each hem, so nobody ends at a sleeve. The lists also name helper points that are not skin.
                let mut bare = Near::new(0.11);
                for v in self.base.pack.u16s("body:vertex")?.iter().map(|&v| v as usize).filter(|&v| hidden[v]) { if !cloth.any(body.at[v]) { bare.put(body.at[v]); } }
                for v in 0..hidden.len() { if hidden[v] && bare.any(body.at[v]) { hidden[v] = false; } }
                self.base_surface(body, who, "body", |v| hidden[v], 0.0)
            }
            "tongue" => self.base_surface(body, who, "tongue", |_| false, 0.0),
            name => self.worn(body, &*self.garment(name)?, part, who),
        }
    }

    /// A surface frozen in several poses and thinned to each of `cells` metres, for people seen by the hundred. The index is
    /// expanded: every three vertices are a triangle.
    pub fn still(&self, part: &Part, poses: &[Pose], cells: &[f32]) -> Result<Vec<Thin>> {
        let s = self.surface(part, part.who as u32)?;
        let mut acts = vec![];
        for pose in poses {
            let mut palette = vec![[[0.0f32; 4]; 3]; JOINTS];
            self.palette(part.who, pose, &mut palette)?;
            let mut face = [0.0f32; UNITS];
            for &(u, w) in &pose.face { if u < UNITS { face[u] = w; } }
            acts.push(s.rest.iter().map(|r| {
                let (mut p, mut n) = (r.at, r.normal);
                for q in &s.shifts[r.unit as usize..(r.unit + r.units) as usize] {
                    let w = face[q.unit as usize];
                    p = add(p, mul(q.by, w)); n = add(n, mul(q.turn, w));
                }
                let mut m = [[0.0f32; 4]; 3];
                for k in 0..4 { for (row, from) in m.iter_mut().zip(&palette[r.joints[k] as usize]) { for (a, b) in row.iter_mut().zip(from) { *a += b * r.parts[k] as f32 / 255.0; } } }
                (m.map(|r| r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3]), unit(m.map(|r| r[0] * n[0] + r[1] * n[1] + r[2] * n[2])))
            }).collect::<Vec<_>>());
        }
        let rest: Vec<V3> = s.rest.iter().map(|r| r.at).collect();
        let cloth = !part.part.starts_with("skin") && s.scalp.is_empty();
        // Heads and hands need finer steps than a coat, or the features go.
        let joints = &self.bodies[part.who].joints;
        let (head, hand) = (joints[HEAD][1] - 0.05, joints[TORSO + HAND][0].abs() - 0.02);
        Ok(cells.iter().map(|&cell| {
            // Coarse triangles cut corners, so the skin under clothes draws in and cloth fills out.
            let give = if cloth { (0.15 * cell).min(0.012) } else { -(0.3 * cell).min(0.022) };
            let acts: Vec<Vec<(V3, V3)>> = acts.iter().map(|a| a.iter().zip(&rest).map(|(&(p, n), r)| if r[1] > head || r[0].abs() > hand { (p, n) } else { (add(p, mul(n, give)), n) }).collect()).collect();
            thin(&rest, &acts, &s.uv, &s.scalp, &s.index, |p: V3| if p[1] > head { cell * if p[2] > joints[HEAD][2] + 0.03 { 0.27 } else { 0.42 } } else if p[0].abs() > hand { cell * 0.42 } else { cell })
        }).collect())
    }

    fn base_surface(&self, body: &Body, who: u32, set: &str, hidden: impl Fn(usize) -> bool, puff: f32) -> Result<Surface> {
        let p = &self.base.pack;
        let vertex = p.u16s(&format!("{set}:vertex"))?;
        let uv = pairs(p.u16s(&format!("{set}:uv"))?);
        let index = p.u16s(&format!("{set}:index"))?;
        let tris = || index.chunks_exact(3).map(|t| [0, 1, 2].map(|k| vertex[t[k] as usize] as usize));
        let normal = normals(&body.at, tris());
        let mut out = Surface { rest: vec![], shifts: vec![], uv, index: vec![], scalp: vec![] };
        for &v in &vertex {
            let v = v as usize;
            let (a, b) = (self.base.starts[v] as usize, self.base.starts[v + 1] as usize);
            out.rest.push(Rest { at: add(body.at[v], mul(normal[v], puff)), unit: out.shifts.len() as u32, normal: normal[v], units: (b - a) as u32, joints: self.base.joint[v], parts: self.base.part[v], who, out: 0 });
            out.shifts.extend(self.base.entries[a..b].iter().map(|&(u, by, turn)| Shift { by, unit: u as u32, turn, pad: 0.0 }));
        }
        if set == "body" {
            // The hairline: high on the forehead, down round the ears to the nape.
            out.scalp = vertex.iter().map(|&v| {
                let p = sub(body.at[v as usize], body.joints[HEAD]);
                let line = 0.04 + if p[2] > 0.0 { 0.86 * p[2] } else { 0.75 * p[2] };
                let u = ((p[1] - line + 0.006) / 0.02).clamp(0.0, 1.0);
                if p[0].abs() > 0.079 { 0.0 } else { u * u * (3.0 - 2.0 * u) }
            }).collect();
        }
        for t in index.chunks_exact(3) {
            if !t.iter().all(|&i| hidden(vertex[i as usize] as usize)) { out.index.extend(t.iter().map(|&i| i as u32)); }
        }
        Ok(out)
    }

    fn worn(&self, body: &Body, g: &Garment, part: &Part, who: u32) -> Result<Surface> {
        let &Part { region, puff, hem, under, .. } = part;
        let mut at = fitted(body, g);
        if let Some([line, slope]) = under {
            // Hair is pressed onto the scalp where the hat goes, and falls free below it.
            let j = body.joints[HEAD];
            // The skull's own reach in each direction from its middle, on a grid of ten degrees.
            let mid = [j[0], j[1] + 0.07, j[2] + 0.01];
            let turn = |p: V3| { let d = sub(p, mid); let r = dot(d, d).sqrt().max(1e-5); (d, r, (d[0].atan2(d[2]).to_degrees() + 180.0) / 10.0, ((d[1] / r).clamp(-1.0, 1.0).asin().to_degrees() + 90.0) / 10.0) };
            let mut reach = vec![0.0f32; 37 * 19];
            for p in body.at[..13380].iter().filter(|p| p[1] > mid[1] - 0.06) {
                let (_, r, a, e) = turn(*p);
                if r < 0.16 { for x in 0..2 { for y in 0..2 { let c = &mut reach[(a as usize + x) % 36 + 37 * (e as usize + y).min(18)]; *c = c.max(r); } } }
            }
            for p in at.iter_mut() {
                let (d, r, a, e) = turn(*p);
                let in_ = ((p[1] - j[1] - line - slope * (p[2] - j[2]) + 0.014) / 0.012).clamp(0.0, 1.0);
                let most = reach[(a.round() as usize) % 36 + 37 * (e.round() as usize).min(18)];
                if in_ > 0.0 && most > 0.0 { *p = add(mid, mul(d, 1.0 + in_ * (((most - 0.001) / r).min(1.0) - 1.0))); }
            }
        }
        if hem < 0.0 {
            // A shoe tucked under trousers: its top is drawn in round the ankle.
            for side in [-1.0f32, 1.0] {
                let top = |p: &V3| p[1] > 0.075 && p[0] * side > 0.0;
                let n = at.iter().filter(|p| top(p)).count().max(1) as f32;
                let mid = [0, 2].map(|k| at.iter().filter(|p| top(p)).map(|p| p[k]).sum::<f32>() / n);
                for p in at.iter_mut().filter(|p| top(p)) {
                    let (x, z) = (p[0] - mid[0], p[2] - mid[1]);
                    let r = (x * x + z * z).sqrt().max(1e-4);
                    let k = 1.0 + hem * ((p[1] - 0.075) / 0.03).clamp(0.0, 1.0) / r;
                    p[0] = mid[0] + x * k.max(0.5); p[2] = mid[1] + z * k.max(0.5);
                }
            }
        }
        if hem > 0.0 {
            let (low, high) = at.iter().fold((f32::MAX, f32::MIN), |(l, h), p| (l.min(p[1]), h.max(p[1])));
            let mid = at.iter().map(|p| p[2]).sum::<f32>() / at.len() as f32;
            for p in &mut at { let d = ((high - p[1]) / (high - low)).clamp(0.0, 1.0); p[1] -= hem * d * d * d; p[0] *= 1.0 + 1.5 * hem * d * d; p[2] = mid + (p[2] - mid) * (1.0 + 1.2 * hem * d * d); }
        }
        let normal = normals(&at, g.index.chunks_exact(3).map(|t| [0, 1, 2].map(|k| g.vertex[t[k] as usize] as usize)));
        let mut out = Surface { rest: vec![], shifts: vec![], uv: g.uv.clone(), index: vec![], scalp: vec![] };
        for &v in &g.vertex {
            let v = v as usize;
            let mut weight: BTreeMap<u8, f32> = BTreeMap::new();
            let mut face: BTreeMap<u8, (V3, V3)> = BTreeMap::new();
            for k in 0..3 {
                let (r, b) = (g.refs[v][k] as usize, g.bary[v][k]);
                // A vertex far off its triangle has large opposite weights; clamp so the skinning stays sane.
                let share = b.clamp(0.0, 1.0);
                if g.stiff { *weight.entry(HEAD as u8).or_default() += share; continue; }
                for (j, p) in self.base.joint[r].iter().zip(self.base.part[r]) { *weight.entry(*j).or_default() += share * p as f32; }
                for &(u, by, turn) in &self.base.entries[self.base.starts[r] as usize..self.base.starts[r + 1] as usize] {
                    let e = face.entry(u).or_insert(([0.0; 3], [0.0; 3]));
                    *e = (add(e.0, mul(by, share)), add(e.1, mul(turn, share)));
                }
            }
            let total: f32 = (0..3).map(|k| g.bary[v][k].clamp(0.0, 1.0)).sum::<f32>().max(1e-6);
            let mut top: Vec<(u8, f32)> = weight.into_iter().filter(|w| w.1 > 0.0).collect();
            top.sort_by(|a, b| b.1.total_cmp(&a.1));
            top.truncate(4);
            let sum = top.iter().map(|w| w.1).sum::<f32>().max(1e-6);
            let (mut joints, mut parts) = ([0u8; 4], [0u8; 4]);
            for (k, (j, x)) in top.iter().enumerate() { joints[k] = *j; parts[k] = (x / sum * 255.0).round() as u8; }
            parts[0] = parts[0].wrapping_add(255u8.wrapping_sub(parts.iter().fold(0u8, |a, b| a.wrapping_add(*b))));
            out.rest.push(Rest { at: add(at[v], mul(normal[v], puff)), unit: out.shifts.len() as u32, normal: normal[v], units: face.len() as u32, joints, parts, who, out: 0 });
            out.shifts.extend(face.into_iter().map(|(u, (by, turn))| Shift { by: mul(by, 1.0 / total), unit: u as u32, turn: mul(turn, 1.0 / total), pad: 0.0 }));
        }
        for (t, r) in g.index.chunks_exact(3).zip(&g.region) {
            if region.is_none_or(|want| want == *r) { out.index.extend(t.iter().map(|&i| i as u32)); }
        }
        Ok(out)
    }

    /// Two balls that turn with the gaze. Their uv is the direction from the centre, so the shader draws the iris.
    fn eyes(&self, body: &Body, who: u32) -> Surface {
        let mut out = Surface { rest: vec![], shifts: vec![], uv: vec![], index: vec![], scalp: vec![] };
        let (rows, cols) = (20u32, 32u32);
        for s in 0..2 {
            let centre = body.tips[if s == 0 { "eye.L" } else { "eye.R" }];
            let start = out.rest.len() as u32;
            for i in 0..=rows {
                for j in 0..=cols {
                    let (a, b) = (std::f32::consts::PI * (i as f32 / rows as f32).powf(1.4), std::f32::consts::TAU * j as f32 / cols as f32);
                    let n = [a.sin() * b.cos(), a.sin() * b.sin(), a.cos()];
                    // The cornea stands a little proud of the ball.
                    let bulge = 1.0 + 0.055 * (1.0 - (a / 0.52).min(1.0).powi(2));
                    out.rest.push(Rest { at: add(centre, mul(n, body.eye * bulge)), unit: 0, normal: n, units: 0, joints: [(EYES + s) as u8, 0, 0, 0], parts: [255, 0, 0, 0], who, out: 0 });
                    out.uv.push([0, 1].map(|k| ((n[k] * 0.5 + 0.5) * 65535.0) as u16));
                    if i < rows && j < cols {
                        let p = start + i * (cols + 1) + j;
                        out.index.extend([p, p + cols + 1, p + 1, p + 1, p + cols + 1, p + cols + 2]);
                    }
                }
            }
        }
        out
    }
}
