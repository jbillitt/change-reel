//! Who is seen in a crowd of people, and in how much detail. The shader places every member from its number; this
//! repeats that sum on the CPU, so that a frame draws only the people in the picture, each as fine as its size there.
use crate::lit::Crowd;
use std::ops::Range;

/// How far apart a figure's vertices may be at each detail, as a multiple of the crowd's own cell.
pub const CELLS: [f32; DETAILS] = [1.0, 2.1, 4.0, 7.0];
pub const DETAILS: usize = 4;
/// Pixels a person must stand tall for each detail but the last.
const TALL: [f32; DETAILS - 1] = [230.0, 95.0, 36.0];
/// Triangles one pass may spend on crowds, so that no battle can stall the GPU.
const BUDGET: usize = 2_600_000;

/// The members of one crowd that share a figure: meshes with the same model and clock.
pub struct Troupe {
    pub crowd: Crowd,
    /// The first of its meshes, whose object holds the crowd's placing and clock.
    pub mesh: usize,
    pub triangles: [usize; DETAILS],
}

/// Which slots of the roll each detail draws: first for the camera, then for the shadow map.
pub type Muster = [[Range<u32>; DETAILS]; 2];

pub fn hash(n: u32, salt: f32) -> f32 {
    let mut x = n.wrapping_mul(747796405).wrapping_add(2891336453).wrapping_add((salt * 977.0) as u32);
    x = ((x >> ((x >> 28) + 4)) ^ x).wrapping_mul(277803737);
    ((x >> 22) ^ x) as f32 / 4294967295.0
}

/// Where member `k` stands before its bounce: `member` in lit.wgsl, which this must follow.
fn place(c: &Crowd, k: u32, time: f32) -> [f32; 3] {
    let (f, seed, spacing, wide) = (k as f32, c.seed, c.spacing, c.extent.max(1.0));
    let jitter = [1.0, 2.0].map(|s| (hash(k, seed + s) - 0.5) * spacing * 0.45);
    match c.layout {
        0 => {
            let (r, a) = (spacing * 0.62 * (f + 0.5).sqrt(), f * 2.399_963_2);
            [r * a.cos() + jitter[0], 0.0, r * a.sin() + jitter[1]]
        }
        1 => {
            let row = (f / wide).floor();
            let col = f - row * wide;
            [(col - (wide - 1.0) * 0.5 + (row % 2.0) * 0.5) * spacing + jitter[0] * 0.4, row * spacing * 0.55, -row * spacing * 1.1 + jitter[1] * 0.4]
        }
        2 => {
            let (lane, n) = (f % wide, (f / wide).floor());
            let (per, length) = ((c.count as f32 / wide).ceil().max(1.0), c.length.max(spacing));
            let along = n / per + hash(k, seed + 4.0) * 0.35 / per + time * c.speed / length;
            [(lane - (wide - 1.0) * 0.5) * spacing + jitter[0], 0.0, (along - along.floor()) * length - length * 0.5]
        }
        4 => {
            let rim = spacing * 0.8 * (f + 0.5).cbrt();
            let (d, a) = (rim * hash(k, seed + 10.0).sqrt(), hash(k, seed + 11.0) * 6.28318);
            [d * a.cos(), (rim - d) * 0.7, d * a.sin()]
        }
        _ => {
            let r = spacing * 0.62 * (f + 0.5).cbrt() * hash(k, seed + 12.0).powf(0.25);
            let (y, a) = (2.0 * hash(k, seed + 10.0) - 1.0, hash(k, seed + 11.0) * 6.28318);
            let ring = (1.0 - y * y).max(0.0).sqrt();
            [ring * a.cos() * r, y * r, ring * a.sin() * r]
        }
    }
}

struct Seen { troupe: usize, k: u32, tall: f32, camera: bool, lit: bool }

pub struct View<'a> {
    /// Column-major view and projection.
    pub camera: &'a [f32; 16],
    pub height: f32,
    /// Direction to the key light, the middle of the shadow map and how far it reaches.
    pub key: [f32; 3],
    pub centre: [f32; 3],
    pub reach: f32,
}

/// Lists the members to draw on `roll` and returns where each troupe's are. `state` is each troupe's model, clock and
/// members shown.
pub fn muster(troupes: &[Troupe], state: impl Fn(&Troupe) -> ([f32; 16], f32, f32), view: &View, roll: &mut Vec<u32>) -> Vec<Muster> {
    let v = view.camera;
    let row = |r: usize| (v[r] * v[r] + v[4 + r] * v[4 + r] + v[8 + r] * v[8 + r]).sqrt();
    let (wide, high) = (row(0), row(1));
    let mut seen = vec![];
    for (i, t) in troupes.iter().enumerate() {
        let (m, time, shown) = state(t);
        let size = (m[4] * m[4] + m[5] * m[5] + m[6] * m[6]).sqrt();
        for k in (t.crowd.which..t.crowd.count.min(shown.ceil() as u32)).step_by(t.crowd.of.max(1) as usize) {
            let p = place(&t.crowd, k, time);
            let at: [f32; 3] = std::array::from_fn(|r| m[r] * p[0] + m[4 + r] * (p[1] + 1.0) + m[8 + r] * p[2] + m[12 + r]);
            let clip = [0, 1, 3].map(|r| v[r] * at[0] + v[4 + r] * at[1] + v[8 + r] * at[2] + v[12 + r]);
            // Room for raised arms, a spear and the bounce.
            let r = 2.0 * size;
            let camera = clip[2] > -r && clip[0].abs() < clip[2] + r * (wide + 1.0) && clip[1].abs() < clip[2] + r * (high + 1.0);
            let d: [f32; 3] = std::array::from_fn(|r| at[r] - view.centre[r]);
            let along: f32 = (0..3).map(|r| d[r] * view.key[r]).sum();
            let across = d.iter().map(|v| v * v).sum::<f32>() - along * along;
            let lit = across < (view.reach * std::f32::consts::SQRT_2 + r).powi(2);
            if camera || lit { seen.push(Seen { troupe: i, k, tall: 0.88 * high * size * view.height / clip[2].max(0.4), camera, lit }); }
        }
    }
    let detail = |s: &Seen, ease: f32| if !s.camera { 2 } else { TALL.iter().position(|&t| s.tall >= t * ease).unwrap_or(DETAILS - 1) };
    let mut ease = 1.0;
    for _ in 0..24 {
        let cost = |shadow: bool| seen.iter().filter(|s| if shadow { s.lit } else { s.camera }).map(|s| troupes[s.troupe].triangles[detail(s, ease)]).sum::<usize>();
        if cost(false).max(cost(true)) <= BUDGET { break; }
        ease *= 1.3;
    }
    let mut lists: Vec<[[Vec<u32>; DETAILS]; 2]> = troupes.iter().map(|_| Default::default()).collect();
    for s in &seen {
        let d = detail(s, ease);
        if s.camera { lists[s.troupe][0][d].push(s.k); }
        if s.lit { lists[s.troupe][1][d].push(s.k); }
    }
    lists.into_iter().map(|two| two.map(|one| one.map(|l| { let from = roll.len() as u32; roll.extend(l); from..roll.len() as u32 }))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Looks down -z from (0, 1, 0), a right angle across.
    const EYE: [f32; 16] = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, -1.0, -1.0, 0.0, -1.0, -0.1, 0.0];
    fn stand(z: f32, count: u32, triangles: usize) -> Vec<(Vec<u32>, Muster)> {
        let crowd = Crowd { count, layout: 1, extent: 10.0, of: 1, ..Default::default() };
        let t = [Troupe { crowd, mesh: 0, triangles: [triangles, triangles / 4, triangles / 16, triangles / 64] }];
        let mut model = [0.0; 16];
        for k in 0..4 { model[5 * k] = 1.0; }
        model[14] = z;
        let mut roll = vec![];
        let m = muster(&t, |_| (model, 0.0, count as f32), &View { camera: &EYE, height: 1080.0, key: [0.0, 1.0, 0.0], centre: [0.0; 3], reach: 6.0 }, &mut roll);
        m.into_iter().map(|m| (roll.clone(), m)).collect()
    }
    fn drawn(m: &Muster, pass: usize) -> [usize; DETAILS] { [0, 1, 2, 3].map(|d| m[pass][d].len()) }

    #[test]
    fn people_behind_the_lens_are_not_drawn_but_still_cast_shadows() {
        let m = &stand(12.0, 10, 1000)[0].1;
        assert_eq!(drawn(m, 0).iter().sum::<usize>(), 0);
        let near = &stand(4.0, 10, 1000)[0].1;
        assert_eq!(drawn(near, 0).iter().sum::<usize>(), 0);
        assert!(drawn(near, 1).iter().sum::<usize>() > 0);
    }

    #[test]
    fn detail_falls_with_distance() {
        assert_eq!(drawn(&stand(-3.0, 10, 1000)[0].1, 0)[0], 10);
        assert_eq!(drawn(&stand(-200.0, 10, 1000)[0].1, 0)[3], 10);
    }

    #[test]
    fn a_great_army_keeps_to_the_budget_and_loses_nobody() {
        let m = &stand(-3000.0, 9000, 40_000)[0].1;
        assert_eq!(drawn(m, 0).iter().sum::<usize>(), 9000);
        let close = &stand(-6.0, 9000, 40_000)[0].1;
        let n = drawn(close, 0);
        assert!(n[0] * 40_000 + n[1] * 10_000 + n[2] * 2500 + n[3] * 625 <= BUDGET.max(n.iter().sum::<usize>() * 625));
    }
}
