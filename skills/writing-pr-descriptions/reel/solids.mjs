// A smooth body drawn through ellipses along a path: limbs, necks, muzzles, whole animals. Each section is
// [x, y, z, half width, half depth]; ends close in a rounded cap. The path stays near a plane that holds the x axis.
export function loft(sections, { around = 16, steps = 3 } = {}) {
  const N = sections.length, at = (i, k) => sections[Math.max(0, Math.min(N - 1, i))][k], rows = [];
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < steps; j++) {
    const u = j / steps;
    rows.push([0, 1, 2, 3, 4].map(k => { const [a, b, c, d] = [i - 1, i, i + 1, i + 2].map(q => at(q, k)); return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3); }));
  }
  rows.push(sections[N - 1].slice());
  const cap = (end, next) => { const d = [0, 1, 2].map(k => end[k] - next[k]), l = Math.hypot(...d) || 1, r = Math.min(end[3], end[4]) * .7;
    return [.38, .71, .92, 1].map(q => [...[0, 1, 2].map(k => end[k] + d[k] / l * r * q), ...[3, 4].map(k => end[k] * Math.sqrt(1 - q * q) + 1e-5)]); };
  const path = [...cap(rows[0], rows[1]).reverse(), ...rows, ...cap(rows.at(-1), rows.at(-2))];
  const ring = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], t = [0, 1, 2].map(k => b[k] - a[k]), l = Math.hypot(...t) || 1, [tx, ty, tz] = t.map(v => v / l);
    const m = Math.hypot(ty, tz) || 1, up = [0, tz / m, -ty / m];
    const side = [up[1] * tz - up[2] * ty, up[2] * tx, -up[1] * tx];
    return Array.from({ length: around }, (_, j) => { const q = j / around * 2 * Math.PI, c = Math.cos(q), s = Math.sin(q); return [0, 1, 2].map(k => p[k] + side[k] * c * p[3] + up[k] * s * p[4]); });
  });
  const normal = ring.map((row, i) => row.map((_, j) => {
    const a = ring[Math.min(ring.length - 1, i + 1)][j], b = ring[Math.max(0, i - 1)][j], c = row[(j + 1) % around], d = row[(j + around - 1) % around];
    const p = a.map((v, k) => v - b[k]), q = c.map((v, k) => v - d[k]);
    const n = [q[1] * p[2] - q[2] * p[1], q[2] * p[0] - q[0] * p[2], q[0] * p[1] - q[1] * p[0]], l = Math.hypot(...n) || 1;
    const out = row[j].reduce((v, x, k) => v + (x - path[i][k]) * n[k], 0) < 0 ? -1 : 1;
    return n.map(v => v / l * out);
  }));
  const positions = [], normals = [];
  for (let i = 1; i < ring.length; i++) for (let j = 0; j < around; j++) {
    const k = (j + 1) % around, q = [[i - 1, j], [i, k], [i, j], [i - 1, j], [i - 1, k], [i, k]];
    // Wind every face outwards, whichever way the path runs.
    const [a, b, c] = q.slice(0, 3).map(([x, y]) => ring[x][y]), e = b.map((v, m) => v - a[m]), f = c.map((v, m) => v - a[m]), n = normal[i][j];
    const facing = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2];
    for (const [x, y] of facing < 0 ? q.reverse() : q) { positions.push(...ring[x][y]); normals.push(...normal[x][y]); }
  }
  return { positions, normals };
}

// Shells for machines, hats and furniture: rounded, tapered and bent solids that a box or a lathe cannot give.
// { w, h, d } are full sizes, `r` the corner radius, `top`/`bottom` [x, z] scale the ends, `belly` swells the
// middle, `lean` slides the top along z, `arch` bends the shape down along x (a curled hat brim).
export function shell({ w = 1, h = 1, d = 1, r = .1, top = [1, 1], bottom = [1, 1], belly = 0, lean = 0, arch = 0, n }) {
  // Small parts need few rows; only a shape that bends or swells needs rows across its flats.
  n ??= Math.max(w, h, d) < .045 ? 2 : Math.max(w, h, d) < .13 ? 3 : 5;
  const mid = arch ? 10 : belly ? 5 : 1;
  const half = [w / 2, h / 2, d / 2], R = Math.min(r, ...half), at = [];
  // Rows gather at the corners, where the surface turns.
  const steps = [];
  for (let i = 0; i <= n; i++) steps.push(-1 + i / n * .36);
  for (let i = 1; i < mid; i++) steps.push(-.64 + 1.28 * i / mid);
  for (let i = 0; i <= n; i++) steps.push(.64 + i / n * .36);
  const line = (u, size) => { const a = Math.abs(u), c = a <= .64 ? a / .64 * (size - R) : size - R + R * Math.tan((a - .64) / .36 * Math.PI / 4); return Math.sign(u) * c; };
  const place = p => {
    const core = p.map((v, k) => Math.max(-half[k] + R, Math.min(half[k] - R, v))), off = p.map((v, k) => v - core[k]), l = Math.hypot(...off) || 1;
    let [x, y, z] = core.map((v, k) => v + off[k] / l * R);
    const v = y / h + .5, swell = 1 + belly * 4 * v * (1 - v);
    x *= (bottom[0] + (top[0] - bottom[0]) * v) * swell; z *= (bottom[1] + (top[1] - bottom[1]) * v) * swell;
    z += lean * (v - .5) * 2;
    if (arch) y += arch * (x / half[0]) ** 2;
    return [x, y, z];
  };
  const positions = [], normals = [];
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const a = (k + 1) % 3, b = (k + 2) % 3;
    const grid = steps.map(u => steps.map(v => { const p = []; p[k] = s * half[k]; p[a] = line(u, half[a]); p[b] = line(v, half[b]); return place(p); }));
    const N = steps.length, sub = (p, q) => p.map((x, i) => x - q[i]);
    const normal = grid.map((row, i) => row.map((_, j) => {
      const p = sub(grid[Math.min(N - 1, i + 1)][j], grid[Math.max(0, i - 1)][j]), q = sub(grid[i][Math.min(N - 1, j + 1)], grid[i][Math.max(0, j - 1)]);
      const c = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]].map(x => x * s), l = Math.hypot(...c) || 1;
      return c.map(x => x / l);
    }));
    for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) {
      const q = [[i - 1, j - 1], [i, j - 1], [i, j], [i - 1, j - 1], [i, j], [i - 1, j]];
      for (const [x, y] of s > 0 ? q : q.reverse()) { positions.push(...grid[x][y]); normals.push(...normal[x][y]); }
    }
  }
  return { positions, normals };
}

// Weathered rock: a dome, mesa, peak or boulder pushed about by layered noise. Unit radius and height; `seed` picks the shape.
export function crag({ kind = 'boulder', seed = 1, around = 40, rows = 18, rough = 1 }) {
  const rnd = (x, y, z) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 53.3) * 43758.5453; return n - Math.floor(n); };
  const noise = (x, y, z) => {
    const i = [x, y, z].map(Math.floor), f = [x, y, z].map((v, k) => { const u = v - i[k]; return u * u * (3 - 2 * u); });
    let sum = 0;
    for (let c = 0; c < 8; c++) { const o = [c & 1, c >> 1 & 1, c >> 2]; sum += rnd(i[0] + o[0], i[1] + o[1], i[2] + o[2]) * o.reduce((w, b, k) => w * (b ? f[k] : 1 - f[k]), 1); }
    return sum - .5;
  };
  const fbm = (x, y, z, n = 4) => { let s = 0, a = 1; for (let i = 0; i < n; i++) { s += a * noise(x, y, z); x = x * 2.1 + 5; y = y * 2.1 + 3; z = z * 2.1 + 1; a *= .5; } return s; };
  const at = (v, a) => {
    const c = Math.cos(a), s = Math.sin(a);
    let r, y;
    if (kind === 'boulder') { const t = v * Math.PI / 2 * 1.25 - .39; r = Math.cos(t); y = Math.max(-.2, Math.sin(t)); r *= 1 + rough * .55 * fbm(c * 1.3 + 4, y * 1.6, s * 1.3); y *= 1 + rough * .35 * noise(c * 1.7, 2, s * 1.7); }
    else if (kind === 'mesa') {
      // Cliff bands over a scree apron.
      const apron = v < .3; y = apron ? v * .9 : v < .86 ? .27 + (v - .3) / .56 * .73 : 1 + .02 * noise(c * 4, v * 9, s * 4);
      r = apron ? 1 - v * .75 : v < .86 ? .775 - .06 * v - .05 * Math.max(0, Math.sin(y * 26 + seed)) : .72 * (1 - (v - .86) / .14);
      if (v < .86) r *= 1 + rough * (.24 * fbm(c * 2.2 + 9, y * .7, s * 2.2) + (apron ? .1 : .09) * noise(c * 9, y * 1.2, s * 9));
    } else {
      // A ridged peak: gullies deepen down the slope.
      y = v; const ridge = 1 - Math.abs(fbm(c * 1.6 + 3, y * .6, s * 1.6, 3)) * 1.5; r = (1 - v) ** .92 * (1 + rough * .45 * fbm(c * 1.4, 1, s * 1.4)); r *= .72 + .42 * ridge; y *= 1 + rough * .16 * fbm(c * 2.4 * (1 - v), 7, s * 2.4 * (1 - v));
    }
    return [r * c, y, r * s];
  };
  const grid = Array.from({ length: rows + 1 }, (_, i) => Array.from({ length: around }, (_, j) => at(i / rows, j / around * 2 * Math.PI)));
  const sub = (p, q) => p.map((x, k) => x - q[k]), cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const positions = [], normals = [];
  // Broken faces: each triangle keeps most of its own normal, so rock reads as rock.
  const smooth = grid.map((row, i) => row.map((_, j) => { const n = cross(sub(grid[Math.min(rows, i + 1)][j], grid[Math.max(0, i - 1)][j]), sub(row[(j + 1) % around], row[(j + around - 1) % around])), l = Math.hypot(...n) || 1; return n.map(v => v / l); }));
  for (let i = 1; i <= rows; i++) for (let j = 0; j < around; j++) {
    const k = (j + 1) % around;
    for (const t of [[[i - 1, j], [i, j], [i, k]], [[i - 1, j], [i, k], [i - 1, k]]]) {
      const [a, b, c] = t.map(([x, y]) => grid[x][y]), f = cross(sub(b, a), sub(c, a)), l = Math.hypot(...f);
      if (l < 1e-9) continue;
      for (const [x, y] of t) { positions.push(...grid[x][y]); const n = smooth[x][y].map((v, q) => v * .45 + f[q] / l * .55), m = Math.hypot(...n) || 1; normals.push(...n.map(v => v / m)); }
    }
  }
  return { positions, normals };
}
