// Jaw width, chin projection, cheek fullness, nose projection, eye spacing, brow tilt.
export const portraits = {
  angular: [.98, .024, .003, .052, .064, .18],
  heart:   [.81, .011, .012, .035, .069, -.08],
  square:  [1.13, .021, .005, .042, .068, .04],
  oval:    [.94, .009, .006, .038, .061, .13],
  broad:   [1.07, .006, .014, .031, .072, -.04],
  tapered: [.86, .019, .005, .057, .063, .22]
};

// Height, half width, front, back. The chin projects forward of the neck.
const rings = [
  [0, 0, .104, .104], [.028, .067, .138, .025], [.09, .111, .155, -.045],
  [.17, .135, .168, -.088], [.23, .145, .173, -.118], [.30, .153, .17, -.144],
  [.39, .164, .172, -.167], [.5, .169, .17, -.188], [.59, .174, .184, -.2],
  [.69, .18, .185, -.207], [.79, .175, .174, -.199], [.88, .15, .146, -.178],
  [.95, .111, .105, -.134], [.985, .064, .056, -.085], [1, 0, -.015, -.015]
];
const bump = x => Math.exp(-x * x);
function section(f, [jaw, chin]) {
  const i = rings.findIndex(row => row[0] >= f) || 1;
  const a = rings[i - 1], b = rings[i], u = (f - a[0]) / (b[0] - a[0]);
  const prev = rings[Math.max(0, i - 2)], next = rings[Math.min(rings.length - 1, i + 1)];
  const at = j => {
    const left = (b[j] - prev[j]) / (b[0] - prev[0]);
    const right = (next[j] - a[j]) / (next[0] - a[0]);
    return a[j] + u*u*(3-2*u) * (b[j] - a[j]) + u*(1-u)*(b[0]-a[0]) * ((1-u)*left - u*right);
  };
  const taper = Math.max(0, 1 - f / .45);
  return [at(1) * (1 + (jaw - 1) * taper), at(2) + chin * taper, at(3) + chin * taper];
}

function depth(x, f, c, front, back, [, , cheek, nose, spacing]) {
  const middle = (front + back) / 2;
  if (c <= 0) return middle + (middle - back) * c;
  const socket = bump((Math.abs(x) - spacing) / .04);
  const wing = bump((Math.abs(x) - .021) / .013) * bump((f - .342) / .032);
  const nostril = bump((Math.abs(x) - .015) / .007) * bump((f - .321) / .013);
  const pad = bump((Math.abs(x) - .088) / .048);
  const fold = bump((Math.abs(x) - .029 - (.34-f)*.16) / .008) * bump((f-.279)/.074);
  const lip = bump((f-.22)/.052) * bump(x/.052);
  const philtrum = bump((f-.283)/.038) * (bump((Math.abs(x)-.009)/.005) - .65*bump(x/.006));
  const orbit = (f-.5)/.042;
  const relief = pad * (cheek * bump((f - .36) / .096) + .004 * bump((f - .43) / .041))
    + .005*lip + .003*philtrum - .0025*bump(x/.032)*bump((f-.162)/.02)
    - .0027 * fold + .003 * bump(x/.052) * bump((f-.085)/.044)
    + .012 * wing - .008 * nostril
    + socket * (.009*bump((f-.582)/.046) - .016*bump(orbit) + .005*bump((f-.451)/.022))
    + .003*bump((Math.abs(x)-spacing)/.045)*bump((f-.532)/.012)
    + .004*bump(x/.014)*bump((f-.498)/.085)
    + nose * bump(x / .024) * (.76 * bump((f - .353) / .043) + .46 * bump((f - .426) / .11));
  return middle + (front - middle) * c * (1 + .38 * (1 - c * c)) + relief * c;
}

export function surface(x, f, traits) {
  const [w, front, back] = section(f, traits);
  return depth(x, f, Math.sqrt(Math.max(0, 1 - (x / w) ** 2)), front, back, traits);
}

function browMesh(traits, side) {
  const width = .049, x = side * traits[4], f = .588, base = surface(x, f, traits);
  return gridMesh(12, 20, (i, j) => {
    const a = i * Math.PI / 6, u = j / 10 - 1, t = Math.sqrt(1 - u*u);
    const dy = .009 * (1 - u*u) + Math.cos(a) * t * .005 * (1 - .48 * side * u);
    const z = surface(x + width * u, f + dy / .42, traits);
    return [width * u, dy, z - base + .0035 * t * Math.sin(a)];
  }, true);
}

// Both lips and the inside share the same seam vertices, including when
// the vertex shader draws the corners together during speech.
function mouthMesh(traits, feature) {
  const positions = [], normals = [];
  const upper = feature === 'upper', inside = feature === 'inside';
  const rows = inside ? 1 : 10, cols = 40;
  let previous;
  for (let i = 0; i <= cols; i++) {
    const u = 2*i/cols - 1, x = .045*u, taper = 1 - u*u;
    const seam = surface(x, .22, traits) + .003*taper;
    const width = upper ? .009 + .004*bump((Math.abs(u)-.29)/.23) : .012;
    const row = [];
    for (let j = 0; j <= rows; j++) {
      const v = j/rows, amount = upper ? v : 1-v;
      const y = inside ? -.0005*taper*amount : (upper ? width*v : -.0005-width*amount)*taper;
      const z = inside ? seam : seam + taper*(.004*Math.sin(Math.PI*amount) - .006*amount**3);
      const slope = inside ? 0 : (upper ? 1 : -1) * (.018*amount*amount - .004*Math.PI*Math.cos(Math.PI*amount))/width;
      const len = Math.hypot(.18*u, slope, 1);
      row.push([[x,y,z],[.18*u/len,slope/len,1/len]]);
    }
    if (previous) for (let j = 0; j < rows; j++) {
      for (const [p,n] of [previous[j],row[j],previous[j+1],previous[j+1],row[j],row[j+1]]) {
        positions.push(...p);
        normals.push(...n);
      }
    }
    previous = row;
  }
  return { positions, normals };
}

// The hairline and skin use the same loft. Recess the first hair ring into the
// scalp, then sweep the part sideways as it rises to the crown.
export function sculpt({ traits, hair, covered, simple, feature, side, beard }) {
  if (feature === 'ear') {
    // Concha, antihelix and rolled helix, lofted outwards from the ear canal.
    return gridMesh(32, 18, (i,j) => {
      const a = i*Math.PI/16, r = j/18, y = r*Math.sin(a), z = r*Math.cos(a);
      const ridge = .012*bump((r-.84)/.11) + .006*bump((r-.52)/.13);
      const lobe = .008*bump((y+.7)/.25);
      return [side*(.012 + ridge + lobe - .023*r**8), .054*y, .033*z*(1+.22*y)-.009*y];
    }, true, false);
  }
  if (feature === 'horn') {
    const cols = simple ? 8 : 14, rows = simple ? 8 : 16;
    return gridMesh(cols, rows, (i,j) => {
      const u = j/rows, a = 2*Math.PI*i/cols, turn = .22 + 1.86*u;
      const r = .049 * (1-u) ** .8;
      return [(.156 + r*Math.cos(a))*Math.sin(turn) - .034,
        .16 - (.156 + r*Math.cos(a))*Math.cos(turn), -.065*u + r*Math.sin(a)];
    }, false);
  }
  if (feature === 'frame') {
    const cols = simple ? 6 : 10, rows = simple ? 16 : 36;
    return gridMesh(cols, rows, (i, j) => {
      const a = i * Math.PI * 2 / cols, b = j * Math.PI * 2 / rows;
      const x = Math.cos(b), y = Math.sin(b), rim = .004 * Math.cos(a);
      return [(.054 + rim) * x * (1 + .3*y*y), (.037 + rim) * y * (1 + .3*x*x), -.005 * Math.sin(a)];
    }, false, false);
  }
  if (feature === 'brow') return browMesh(traits, side);
  if (feature) return mouthMesh(traits, feature);
  const cols = simple ? 16 : hair ? 128 : beard ? 48 : 96;
  const rows = hair || beard ? (simple ? 8 : 20) : (simple ? 12 : 72);
  const point = (i, j) => {
    // Spend more of the existing skin grid around the nose, not the back of the skull.
    const theta = i * 2 * Math.PI / cols, v = j / rows;
    const dense = !simple && !hair && !beard;
    const a = dense ? theta - .73 * Math.sin(theta) : theta;
    const u = dense ? v + .055*Math.sin(2*Math.PI*v) - .022*Math.sin(4*Math.PI*v) : v;
    const s = Math.sin(a), c = Math.cos(a);
    if (beard) {
      const edge = .12 + .34 * (1 - Math.max(0, c) ** 4);
      const f = edge * u, [w, front, back] = section(f, traits);
      const pad = (.017 + .003 * Math.cos(a * 19)) * Math.sin(Math.PI * u ** 3);
      const drop = beard === 'short' ? .032 : .24;
      return [(w + pad) * s, .42 * f - drop * (1 - u) ** 3, depth(w*s, f, c, front, back, traits) + pad*c];
    }
    const fringe = hair === 'short' && !covered ? .03 * bump((s + .4) / .37) - .045 * bump((s - .42) / .22) : 0;
    const temple = bump((Math.abs(s)-.67)/.19) * Math.max(0,c);
    const roots = hair && !covered ? .004*Math.sin(21*a) + .002*Math.cos(37*a) : 0;
    const line = .475 + .25*c + .022*s + .074*temple - .032*bump((c-.32)/.1) - fringe*Math.max(0,c) + roots;
    const f = hair ? line + (1 - line) * u : u;
    const [w, front, back] = section(f, traits);
    const z = depth(w * s, f, c, front, back, traits);
    if (!hair) return [w * s, f * .42, z];
    const lift = covered ? .006 : hair === 'crop' ? .012 : hair === 'wig' ? .045 : .03;
    const wave = hair === 'short' && !covered ? .032 * u : 0;
    const curls = hair === 'curly' && !covered ? .028 + .016 * Math.sin(15*a + 4*u) * Math.cos(21*u + 3*a) : 0;
    const fall = hair === 'long' ? Math.max(0, Math.min(1, 1 - 2*c)) * (1-u) ** 3 : 0;
    const flow = a + .29*u + .12*s*u;
    const locks = .09*Math.sin(19*flow) + .045*Math.sin(43*flow + 2*c);
    const pad = j ? (lift * (1 + locks) + curls) * (1 - u ** 5) * Math.min(1, u*7) : -.002;
    return [(w + pad + .034 * fall) * s - wave, f * .42 + (lift + curls * (1-u)) * u + wave * (1 - u) * (1 - s) - .31 * fall, z + pad * c - .105 * fall];
  };
  return gridMesh(cols, rows, point, !hair, !beard);
}

export function gridMesh(cols, rows, point, closed, top = true) {
  const positions = [], normals = [], grid = [];
  for (let j = 0; j <= rows; j++) {
    const row = [];
    for (let i = 0; i < cols; i++) {
      const p = point(i, j);
      const diff = (a, b) => a.map((v, k) => v - b[k]);
      const [x, y, z] = diff(point(i + .5, j), point(i - .5, j));
      const [r, s, t] = diff(point(i, Math.min(rows, j + 1)), point(i, Math.max(0, j - 1)));
      const n = top && j === rows ? [0, 1, 0] : closed && !j ? [0, -1, 0] : [y*t-z*s, z*r-x*t, x*s-y*r];
      const length = Math.hypot(...n) || 1;
      row.push({ p, n: n.map(v => v / length) });
    }
    grid.push(row);
  }
  const emit = (...points) => { for (const v of points) { positions.push(...v.p); normals.push(...v.n); } };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = (i + 1) % cols, a = grid[j], b = grid[j + 1];
    if (j || !closed) emit(a[i], a[k], b[i]);
    if (!top || j + 1 < rows) emit(b[i], a[k], b[k]);
  }
  return { positions, normals };
}
