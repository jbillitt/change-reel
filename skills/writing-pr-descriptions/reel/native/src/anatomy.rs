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

fn bell(x: f32) -> f32 {
    (-x * x).exp()
}

// Catmull-Rom knots: distance down the bone, radius, anterior offset.
fn limb(shape: Shape) -> Triangles {
    let knots: &[V] = match shape {
        Shape::Arm => &[
            [-0.08, 0., 0.],
            [-0.056, 0.058, 0.],
            [0., 0.082, 0.],
            [0.085, 0.077, 0.],
            [0.155, 0.075, 0.008],
            [0.225, 0.068, 0.004],
            [0.255, 0.073, 0.],
            [0.274, 0.068, -0.003],
            [0.285, 0.066, -0.005],
            [0.29, 0.069, -0.007],
            [0.296, 0.068, -0.005],
            [0.307, 0.069, -0.002],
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
            [0.405, 0.074, 0.006],
            [0.421, 0.077, 0.01],
            [0.43, 0.077, 0.01],
            [0.439, 0.077, 0.01],
            [0.45, 0.075, 0.006],
            [0.468, 0.074, 0.001],
            [0.53, 0.084, -0.006],
            [0.62, 0.081, -0.011],
            [0.724, 0.061, -0.003],
            [0.763, 0.056, 0.],
            [0.785, 0.057, 0.],
            [0.8, 0.059, 0.],
            [0.815, 0.057, 0.],
            [0.827, 0.059, 0.],
            [0.835, 0., 0.],
        ],
    };
    const N: usize = 28;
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
            let band = |centre, width| bell((d - centre) / width);
            let (width, depth) = match shape {
                Shape::Arm => {
                    let elbow = band(0.29, 0.021);
                    let biceps = band(0.154, 0.082) * c.max(0.);
                    let forearm = band(0.363, 0.074) * s.abs();
                    (
                        0.72 + 0.12 * forearm + 0.07 * elbow,
                        0.76 + 0.18 * biceps + 0.15 * elbow * (-c).max(0.),
                    )
                }
                _ => {
                    let patella = band(0.421, 0.042) * c.max(0.).powi(5);
                    let calf = band(0.585, 0.085) * (-c).max(0.);
                    let ankle = band(0.795 + s * 0.008, 0.014) * s.powi(6);
                    (
                        0.87 + 0.07 * band(0.13, 0.15) + 0.14 * ankle,
                        0.93 + 0.19 * patella + 0.22 * calf + 0.13 * band(0.18, 0.15),
                    )
                }
            };
            points.push([s * r * width, -d, z + c * r * depth]);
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

fn palm(p: V) -> f32 {
    let [x, y, z] = p;
    let arch = 0.009 * (x / 0.042).powi(2);
    let q = [x * 0.54, (y + 0.008) * 0.43, z - arch];
    let t = ((0.005 - y) / 0.058).clamp(0., 1.);
    let thumb = [
        x + 0.029 + 0.029 * t,
        y - 0.005 + 0.058 * t,
        z - 0.013 - 0.023 * t * t,
    ];
    let mut d = smin(
        dot(q, q).sqrt() - 0.025,
        dot(thumb, thumb).sqrt() - 0.019 + 0.008 * t,
        0.012,
    );
    for (i, tip) in [0.115, 0.122, 0.113, 0.095].into_iter().enumerate() {
        let base = (i as f32 - 1.5) * 0.023;
        let root = 0.047 - 0.006 * (base / 0.035).powi(2);
        let u = ((-y - root) / (tip - root)).clamp(-0.55, 1.);
        let centre = base * (1. + 0.092 * u);
        let curve = 0.008 * (base / 0.035).powi(2) - 0.005 + 0.015 * u * u;
        let crease = bell((u - 0.46) / 0.045) + bell((u - 0.77) / 0.04);
        let radius = 0.0107 - 0.0026 * u + 0.002 * bell(u / 0.15) + 0.001 * bell((u - 0.46) / 0.11)
            - 0.0016 * crease * ((z - curve) * 120.).clamp(0., 1.);
        let section = [x - centre, y + root + u * (tip - root), (z - curve) * 0.94];
        let web = ((y + 0.066) / 0.022).clamp(0., 1.);
        d = smin(
            d,
            dot(section, section).sqrt() - radius,
            0.001 + 0.012 * web,
        );
    }
    d
}

// Surface nets: one shared vertex per crossed cell, one quad per crossed edge.
fn hand() -> Triangles {
    const NX: usize = 27;
    const NY: usize = 45;
    const NZ: usize = 17;
    const STEP: f32 = 0.0065;
    const STRIDE: [usize; 3] = [1, NX, NX * NY];
    let point = |i: usize| {
        let cell = [i % NX, i / NX % NY, i / (NX * NY)];
        let mut p = from_fn(|k| (cell[k] as f32 - [14., 34., 6.][k]) * STEP);
        // Concentrate transverse loops at the MCP, PIP and DIP flexion creases.
        p[1] += (0.072 + p[1]).min(0.) * -0.38 + (0.036 + p[1]).min(0.) * -0.18;
        p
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
                p[axis] += (point(edge + a)[axis] - p[axis]) * u / (u - v);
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
