//! Rest surfaces are generated once per shared shape, never per shutter sample.
use std::array::from_fn;
use std::f32::consts::{PI, TAU};

type V = [f32; 3];
type Triangles = (Vec<f32>, Vec<f32>);

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape {
    Arm,
    Leg,
    Hand,
    Pelt,
}

impl Shape {
    pub fn hinge(self) -> f32 {
        match self {
            Self::Arm => 0.29,
            Self::Leg => 0.43,
            Self::Hand => 0.05,
            Self::Pelt => 0.0,
        }
    }

    pub fn generate(self) -> Triangles {
        match self {
            Self::Hand => hand(),
            Self::Pelt => pelt(),
            Self::Arm | Self::Leg => limb(self),
        }
    }
}

fn sub(a: V, b: V) -> V {
    from_fn(|i| a[i] - b[i])
}

fn dot(a: V, b: V) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn unit(v: V) -> V {
    let len = dot(v, v).sqrt().max(1e-12);
    v.map(|x| x / len)
}

fn normal([x, y, z]: V, [a, b, c]: V) -> V {
    unit([y * c - z * b, z * a - x * c, x * b - y * a])
}

fn flatten(points: &[V], normals: &[V], indices: &[usize]) -> Triangles {
    let expand = |v: &[V]| indices.iter().flat_map(|&i| v[i]).collect();
    (expand(points), expand(normals))
}

// Catmull-Rom knots: distance down the bone, radius, anterior offset.
fn limb(shape: Shape) -> Triangles {
    let knots: &[V] = match shape {
        Shape::Arm => &[
            [-0.08, 0., 0.],
            [-0.056, 0.066, 0.],
            [0., 0.093, 0.],
            [0.085, 0.085, 0.],
            [0.155, 0.081, 0.008],
            [0.225, 0.07, 0.004],
            [0.255, 0.073, 0.],
            [0.29, 0.069, -0.007],
            [0.325, 0.074, 0.],
            [0.39, 0.078, 0.006],
            [0.48, 0.063, 0.],
            [0.517, 0.067, 0.],
            [0.535, 0.059, 0.],
            [0.562, 0.058, 0.],
            [0.564, 0., 0.],
        ],
        _ => &[
            [-0.047, 0., 0.],
            [0., 0.098, 0.],
            [0.12, 0.104, 0.003],
            [0.21, 0.096, 0.009],
            [0.335, 0.08, 0.005],
            [0.39, 0.075, 0.],
            [0.43, 0.078, 0.012],
            [0.468, 0.073, 0.],
            [0.53, 0.084, -0.006],
            [0.62, 0.081, -0.011],
            [0.724, 0.069, -0.003],
            [0.78, 0.077, 0.],
            [0.8, 0.072, 0.],
            [0.827, 0.08, 0.],
            [0.835, 0., 0.],
        ],
    };
    const N: usize = 16;
    let rows = (knots.len() - 1) * 2;
    let mut points = Vec::new();
    for j in 0..=rows {
        let k = j / 2;
        let [d, r, z] = if j % 2 == 0 {
            knots[k]
        } else {
            let a = knots[k.saturating_sub(1)];
            let b = knots[k];
            let c = knots[k + 1];
            let e = knots[(k + 2).min(knots.len() - 1)];
            let mut mid = from_fn(|i| (9. * (b[i] + c[i]) - a[i] - e[i]) / 16.);
            mid[0] = mid[0].clamp(b[0], c[0]);
            mid
        };
        for i in 0..N {
            let (s, c) = (TAU * i as f32 / N as f32).sin_cos();
            points.push([s * r, -d, z + c * r * (1.04 + 0.045 * c)]);
        }
    }
    let mut normals = Vec::new();
    let mut indices = Vec::new();
    for j in 0..=rows {
        for i in 0..N {
            let a = j * N + i;
            let b = j * N + (i + 1) % N;
            normals.push(if j == 0 || j == rows {
                [0., if j == 0 { 1. } else { -1. }, 0.]
            } else {
                normal(
                    sub(points[a + N], points[a - N]),
                    sub(points[b], points[j * N + (i + N - 1) % N]),
                )
            });
            if j < rows {
                if j > 0 {
                    indices.extend([a, a + N, b]);
                }
                if j + 1 < rows {
                    indices.extend([b, a + N, b + N]);
                }
            }
        }
    }
    flatten(&points, &normals, &indices)
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
    let overlap = (k - (a - b).abs()).max(0.);
    a.min(b) - overlap * overlap / (4. * k)
}

fn capsule(p: V, a: V, b: V, radius: f32) -> f32 {
    let axis = sub(b, a);
    let v = sub(p, a);
    let t = (dot(v, axis) / dot(axis, axis)).clamp(0., 1.);
    let d = sub(v, axis.map(|x| x * t));
    dot(d, d).sqrt() - radius
}

fn palm(p: V) -> f32 {
    let [x, y, z] = p;
    let q = [x * 0.62, (y + 0.007) * 0.51, z];
    let mut d = smin(
        dot(q, q).sqrt() - 0.029,
        capsule(p, [-0.031, 0., 0.01], [-0.057, -0.047, 0.032], 0.015),
        0.014,
    );
    for (i, tip) in [0.115, 0.122, 0.113, 0.095].into_iter().enumerate() {
        let x = (i as f32 - 1.5) * 0.023;
        let knuckle = [x, -0.044, -0.003];
        let finger = capsule(p, knuckle, [x * 1.08, -tip, 0.006], 0.0105);
        let bone = capsule(p, [x * 0.75, -0.02, 0.], knuckle, 0.014);
        let web = ((y + 0.075) / 0.023).clamp(0., 1.);
        d = smin(d, smin(finger, bone, 0.009), 0.002 + 0.01 * web);
    }
    d
}

// Surface nets: one shared vertex per crossed cell, one quad per crossed edge.
fn hand() -> Triangles {
    const NX: usize = 25;
    const NY: usize = 33;
    const NZ: usize = 18;
    const STEP: f32 = 0.0065;
    const STRIDE: [usize; 3] = [1, NX, NX * NY];
    let point = |i: usize| {
        let cell = [i % NX, i / NX % NY, i / (NX * NY)];
        from_fn(|k| (cell[k] as f32 - [13., 22., 7.][k]) * STEP)
    };
    let field: Vec<_> = (0..NX * NY * NZ).map(|i| palm(point(i))).collect();
    let mut cells = vec![usize::MAX; field.len()];
    let mut points = Vec::new();
    let mut indices = Vec::new();
    for i in 0..NX * NY * (NZ - 1) {
        if i % NX == NX - 1 || i / NX % NY == NY - 1 {
            continue;
        }
        let mut sum = [0.; 3];
        let mut count = 0.;
        for axis in 0..3 {
            let [a, b, c] = from_fn(|k| STRIDE[(axis + k) % 3]);
            for edge in [i, i + b, i + c, i + b + c] {
                let (u, v) = (field[edge], field[edge + a]);
                if (u < 0.) == (v < 0.) {
                    continue;
                }
                let mut p = point(edge);
                p[axis] += STEP * u / (u - v);
                sum = from_fn(|k| sum[k] + p[k]);
                count += 1.;
                if edge == i {
                    let (x, y, z, w) = (points.len(), cells[i - b], cells[i - b - c], cells[i - c]);
                    if u < 0. {
                        indices.extend([x, y, z, x, z, w]);
                    } else {
                        indices.extend([x, w, z, x, z, y]);
                    }
                }
            }
        }
        if count > 0. {
            cells[i] = points.len();
            points.push(sum.map(|x| x / count));
        }
    }
    let mut offsets = vec![[0.; 3]; points.len()];
    let mut degree = vec![0.; points.len()];
    for tri in indices.chunks_exact(3) {
        for j in 0..3 {
            let (a, b) = (tri[j], tri[(j + 1) % 3]);
            offsets[a] = from_fn(|k| offsets[a][k] + points[b][k] - points[a][k]);
            degree[a] += 1.;
        }
    }
    let mut normals = Vec::new();
    for (i, p) in points.iter_mut().enumerate() {
        *p = from_fn(|k| p[k] + 0.32 * offsets[i][k] / degree[i]);
        normals.push(unit(from_fn(|k| {
            let mut delta = [0.; 3];
            delta[k] = STEP * 0.4;
            palm(sub(*p, delta.map(|x| -x))) - palm(sub(*p, delta))
        })));
    }
    flatten(&points, &normals, &indices)
}

// Bake sparse, swept guard hairs into the silhouette instead of shading
// overlapping transparent shells across the entire animal.
fn pelt() -> Triangles {
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let at = |i: usize, j: usize| {
        let (x, z) = (TAU * i as f32 / 36.).sin_cos();
        let (y, r) = (PI * (j as f32 / 20. - 0.5)).sin_cos();
        [r * x, y, r * z]
    };
    for j in 0..20 {
        for i in 0..36 {
            let (a, b, c, d) = (at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1));
            for p in [a, b, c, c, b, d] {
                positions.extend(p);
                normals.extend(p);
            }
            if j > 0 && j < 19 {
                let n = unit(from_fn(|k| a[k] + d[k]));
                let length = 1.025 + ((i * 71 + j * 13) % 17) as f32 * 0.0018;
                let tip = sub(n.map(|x| length * x), [0., 0.035, 0.042]);
                for p in [a, b, tip, a, tip, c] {
                    positions.extend(p);
                    normals.extend(unit(p));
                }
            }
        }
    }
    (positions, normals)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_surfaces_are_bounded_and_have_unit_normals() {
        for shape in [Shape::Arm, Shape::Leg, Shape::Hand, Shape::Pelt] {
            let (p, n) = shape.generate();
            assert_eq!(p.len(), n.len());
            assert!(p.len() % 9 == 0 && (1..=4608).contains(&(p.len() / 9)));
            assert!(p.iter().all(|x| x.is_finite() && x.abs() < 1.15));
            for v in n.chunks_exact(3) {
                assert!((v.iter().map(|x| x * x).sum::<f32>() - 1.).abs() < 0.001);
            }
        }
    }
}
