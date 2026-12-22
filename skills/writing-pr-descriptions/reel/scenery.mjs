// Landscape and street props with real silhouettes: trees with leaves, broken rock, pitched roofs, cars with cabins.
import { M, PROPS, shade } from './native-cast.mjs';

const { sin, cos, PI, floor } = Math;
const rand = seed => () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9 | 0; const x = seed ^ (seed >>> 13); return (Math.imul(x, 3266489909) >>> 0) / 4294967296; };
const code = s => [...String(s)].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0) | 0, 7);
const shell = (b, n, m, c, at, o, rot, glow) => b.part(n, 'shell', m, c, at, undefined, rot, glow, o);
const loft = (b, n, m, c, sections, o) => b.part(n, 'loft', m, c, undefined, undefined, undefined, 0, { sections, ...o });

// Leaves are one instanced draw round a dark core, so a crown has depth and a broken edge.
function crown(b, n, id, [x, y, z], r, colour, leaves = 150) {
  const at = b.node(n, M([x, y, z]));
  b.part(at, 'crag', 'feather', shade(colour, .42), [0, -.1 * r, 0], [r * .8, r * .74, r * .8], undefined, 0, { kind: 'boulder', seed: code(id) % 9, around: 18, rows: 9 });
  PROPS.swarm(b, at, { id, figure: 'leaf', colour, members: leaves, layout: 'cloud', spacing: r * 1.55 / leaves ** (1 / 3), variation: .55, speed: .4, size: 1, height: r });
}

Object.assign(PROPS, {
  tree(b, n, o) {
    const id = o.id || 'tree', r = rand(code(id)), style = o.style || 'round', green = o.colour || { round: '#4f7434', pine: '#33563a', acacia: '#66753a', bare: '#000000' }[style] || '#4f7434', bark = o.bark || '#574433';
    if (style === 'pine') {
      loft(b, n, 'wood', bark, [[0, 0, 0, .16, .16], [0, 1.4, 0, .1, .1], [0, 3.4, 0, .035, .035]], { around: 8 });
      for (let i = 0; i < 6; i++) { const u = i / 5, w = 1.15 * (1 - u * .82), y = .75 + u * 2.7; b.part(n, 'lathe', 'feather', shade(green, .62 + .1 * u), [0, y, 0], [w * .82, .95 - .35 * u, w * .82], [0, r() * 6, 0], 0, [[.96, 0], [1, .02], [.55, .4], [.2, .8], [0, 1]]); PROPS.swarm(b, b.node(n, M([0, y + .16, 0])), { id: `${id}p${i}`, figure: 'leaf', colour: green, members: floor(64 * (1 - u * .6)), spacing: w * 1.25 / Math.sqrt(64 * (1 - u * .6)), variation: .5, height: .34 }); }
      return 4.2;
    }
    if (style === 'acacia') {
      loft(b, n, 'wood', bark, [[0, 0, 0, .17, .17], [.08, 1, 0, .12, .12], [.02, 1.9, 0, .1, .1]], { around: 9 });
      const spots = [[-1, 2.9, .1, .8], [.2, 3.15, -.3, 1], [1.15, 2.95, .2, .75], [.1, 3, .7, .7]];
      for (const [i, [x, y, z, s]] of spots.entries()) { loft(b, n, 'wood', bark, [[.02, 1.75, 0, .07, .07], [x * .5, 2.35, z * .5, .05, .05], [x * .9, y - .12, z, .03, .03]], { around: 7 }); const flat = b.node(n, M([x, y, z], undefined, [1, .3, 1])); crown(b, flat, `${id}${i}`, [0, 0, 0], s, green, 130); }
      return 3.6;
    }
    loft(b, n, 'wood', bark, [[0, 0, 0, .2, .2], [.03, .5, 0, .13, .13], [-.03, 1.3, .02, .11, .11], [0, 2, 0, .07, .07]], { around: 9 });
    const count = style === 'bare' ? 7 : 5;
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + r(), h = 2.1 + (i % 3) * .5 + r() * .2, d = i ? .62 : .08, x = d * cos(a), z = d * sin(a);
      loft(b, n, 'wood', bark, [[0, 1.2 + i * .1, 0, .06, .06], [x * .5, h - .55, z * .5, .042, .042], [x * (style === 'bare' ? 1.6 : 1), h, z * (style === 'bare' ? 1.6 : 1), .016, .016]], { around: 6 });
      if (style !== 'bare') crown(b, n, `${id}${i}`, [x, i ? h : 2.95, z], .72 + r() * .22, shade(green, .9 + r() * .24), 170);
    }
    return 3.7;
  },
  rock(b, n, o) {
    const s = code(o.id || 'rock'), c = o.colour || '#8a8378';
    b.part(n, 'crag', 'stone', c, [0, .02, 0], [.72, .56, .58], [0, s % 6, 0], 0, { kind: 'boulder', seed: Math.abs(s) % 7, around: 26, rows: 14 });
    if (s % 2) b.part(n, 'crag', 'stone', shade(c, .93), [.62, 0, .24], [.32, .26, .3], [0, s % 5, 0], 0, { kind: 'boulder', seed: Math.abs(s >> 3) % 7, around: 18, rows: 10 });
    return .6;
  },
  mountain(b, n, o) {
    const r = o.radius || 12, h = o.height || 9, s = Math.abs(code(o.id || 'm')), c = o.colour || '#7a6a5a', profile = seed => ({ kind: 'peak', seed, around: 64, rows: 26 });
    b.part(n, 'crag', 'stone', c, [0, -.3, 0], [r, h, r], [0, s % 6, 0], 0, profile(s % 5));
    b.part(n, 'crag', 'stone', shade(c, .94), [r * .75, -.3, r * .2], [r * .7, h * .62, r * .7], [0, s % 4, 0], 0, profile((s >> 2) % 5));
    if (o.snow) b.part(n, 'crag', 'plaster', '#eef1f5', [0, h * .34, 0], [r * .665, h * .68, r * .665], [0, s % 6, 0], 0, profile(s % 5));
    return h;
  },
  mesa(b, n, o) {
    const r = o.radius || 4, h = o.height || 4, s = Math.abs(code(o.id || 'mesa'));
    b.part(n, 'crag', 'stone', o.colour || '#b8643a', [0, -.05, 0], [r, h, r], [0, s % 6, 0], 0, { kind: 'mesa', seed: s % 6, around: 80, rows: 36 });
    return h;
  },
  cactus(b, n, o) {
    const g = o.colour || '#5f7f4a', s = Math.abs(code(o.id || 'cactus')), ribs = (sections, w) => { loft(b, n, 'feather', g, sections, { around: 16 }); for (let i = 0; i < 9; i++) { const a = i * PI * 2 / 9; loft(b, n, 'feather', shade(g, 1.12), sections.map(([x, y, z, q]) => [x + cos(a) * q * .9, y, z + sin(a) * q * .9, w, w]), { around: 6 }); } };
    ribs([[0, 0, 0, .15, .15], [0, .8, 0, .175, .175], [0, 1.6, 0, .165, .165], [0, 2.05, 0, .12, .12]], .026);
    ribs([[.12, .95, 0, .07, .07], [.34, 1, 0, .085, .085], [.43, 1.2, 0, .092, .092], [.44, 1.62, 0, .075, .075]], .014);
    if (s % 3) ribs([[-.12, .72, 0, .065, .065], [-.33, .76, 0, .078, .078], [-.41, .95, 0, .082, .082], [-.41, 1.25, 0, .066, .066]], .013);
    return 2.2;
  },
  house(b, n, o) {
    const w = o.width || 3, c = o.colour || '#d8c8a8', trim = shade(c, 1.22), roof = o.roof || '#7a3a2a', deep = 2.4, box = (m, col, at, size, rot, glow) => b.part(n, 'box', m, col, at, size, rot, glow);
    box('boards', c, [0, 1.25, 0], [w, 2.5, deep]);
    // Gables under two pitched slopes with an overhang, a ridge and a chimney.
    const rise = .95, half = deep / 2 + .28, pitch = Math.atan2(rise, half);
    for (const s of [-1, 1]) box('boards', roof, [0, 2.5 + rise / 2, s * half / 2], [w + .5, .09, Math.hypot(rise, half) + .06], [s * pitch, 0, 0]);
    for (let i = 0; i < 8; i++) box('boards', c, [0, 2.5 + (i + .5) * .108, 0], [w - .04, .11, deep * (1 - (i + .5) / 9.4)]);
    box('wood', shade(roof, .7), [0, 2.5 + rise + .03, 0], [w + .5, .08, .12]);
    box('concrete', '#7a5a4a', [w * .3, 3.35, -.35], [.42, 1, .42]);
    for (const x of [-1, 1]) box('wood', trim, [x * (w / 2 - .05), 1.25, deep / 2 + .01], [.12, 2.5, .06]);
    // Door in a frame, with a step and a handle; windows with a sash and a sill.
    box('wood', trim, [0, 1.02, deep / 2 + .02], [.98, 2.06, .06]); box('wood', '#4a2f20', [0, .98, deep / 2 + .05], [.8, 1.92, .05]); for (const y of [.55, 1.4]) box('wood', '#3b2418', [0, y, deep / 2 + .078], [.56, .6, .012]);
    b.part(n, 'sphere', 'metal', '#c9a24a', [.3, .96, deep / 2 + .1], [.032, .032, .032]); box('concrete', '#8c867c', [0, .06, deep / 2 + .3], [1.3, .12, .6]);
    for (const x of [-w / 3, w / 3]) { box('wood', trim, [x, 1.5, deep / 2 + .02], [.86, 1, .06]); box(o.lit ? 'matte' : 'glass', o.lit ? o.windows || '#ffd98a' : '#2b3a44', [x, 1.5, deep / 2 + .055], [.7, .84, .02], undefined, o.lit ?? 0); if (!o.lit) box('lacquer', '#18232b', [x, 1.5, deep / 2 + .05], [.7, .84, .02]); box('wood', trim, [x, 1.5, deep / 2 + .072], [.045, .84, .03]); box('wood', trim, [x, 1.5, deep / 2 + .072], [.7, .045, .03]); box('wood', trim, [x, .98, deep / 2 + .08], [.98, .07, .16]); }
    return 3.4;
  },
  car(b, n, o) {
    const c = o.colour || '#2a5a9a', s = (m, col, at, q, rot, glow) => shell(b, n, m, col, at, q, rot, glow);
    s('lacquer', c, [0, .56, 0], { w: 1.8, h: .5, d: 4.3, r: .17, top: [.95, .95], bottom: [.96, .97], belly: .02 });
    s('lacquer', '#0f1418', [0, 1.02, -.18], { w: 1.56, h: .56, d: 2.35, r: .17, top: [.82, .62], lean: -.06 });
    s('lacquer', c, [0, 1.285, -.25], { w: 1.24, h: .06, d: 1.4, r: .028 });
    for (const x of [-1, 1]) { b.part(n, 'box', 'lacquer', c, [x * .69, 1.03, -.1], [.05, .5, .08], [0, 0, x * .2]); s('lacquer', c, [x * .97, .88, .72], { w: .2, h: .13, d: .13, r: .045 }); b.part(n, 'box', 'metal', '#c4c9ce', [x * .885, .72, .05], [.012, .025, .2]); b.part(n, 'box', 'matte', '#101214', [x * .892, .6, .5], [.004, .42, .012]); b.part(n, 'box', 'matte', '#101214', [x * .892, .6, -.55], [.004, .42, .012]); }
    for (const x of [-.82, .82]) for (const z of [-1.32, 1.32]) { b.part(n, 'cylinder', 'matte', '#0b0c0d', [x, .4, z], [.42, .2, .42], [0, 0, PI / 2]); b.part(n, 'torus', 'matte', '#17181a', [x * 1.03, .34, z], [.34, .52, .34], [0, 0, PI / 2]); b.part(n, 'cylinder', 'metal', '#aab0b6', [x * 1.05, .34, z], [.215, .19, .215], [0, 0, PI / 2]); for (let i = 0; i < 5; i++) b.part(n, 'box', 'metal', '#7d8389', [x * 1.175, .34 + .11 * sin(i * 1.257), z + .11 * cos(i * 1.257)], [.012, .2, .045], [i * 1.257 + PI / 2, 0, 0]); }
    for (const x of [-.62, .62]) { s('matte', '#fff4d8', [x, .64, 2.09], { w: .4, h: .13, d: .08, r: .04 }, undefined, 2); s('matte', '#ff3a2a', [x, .68, -2.09], { w: .38, h: .11, d: .07, r: .034 }, undefined, 1.4); }
    s('matte', '#0d0e10', [0, .5, 2.12], { w: .7, h: .18, d: .05, r: .03 }); for (const z of [-2.13, 2.13]) { s('matte', '#17191c', [0, .37, z], { w: 1.6, h: .14, d: .1, r: .045 }); b.part(n, 'box', 'enamel', '#f0eee4', [0, .4, z * 1.027], [.46, .11, .012]); }
    return 1.35;
  },
  plant(b, n, o) {
    b.part(n, 'lathe', 'enamel', o.pot || '#b9674a', [0, 0, 0], [.2, .36, .2], undefined, 0, [[0, 0], [.7, 0], [.74, .04], [.98, .84], [1.06, .86], [1.06, 1], [.94, 1], [.92, .9], [0, .9]]); b.part(n, 'cylinder', 'sand', '#2d2119', [0, .33, 0], [.18, .02, .18]);
    const g = o.colour || '#3f6f3a';
    // Broad leaves on arching stems.
    for (let i = 0; i < 13; i++) { const a = i * 2.4, k = i / 12, d = .1 + .3 * k, h = .98 - .42 * k, x = d * cos(a), z = d * sin(a), w = .035 + .022 * ((i * 5) % 3) / 2; loft(b, n, 'feather', shade(g, .8), [[0, .34, 0, .006, .006], [x * .4, h * .8, z * .4, .005, .005], [x * .8, h, z * .8, .004, .004]], { around: 5 }); const leaf = b.node(n, M([x * .8, h, z * .8], [0, PI / 2 - a, 0])); loft(b, leaf, 'feather', shade(g, .85 + .3 * ((i * 3) % 4) / 3), [[0, 0, -.02, .006, .003], [0, .03, .07, w, .004], [0, .02, .15, w * .85, .004], [0, -.05, .24, .004, .002]], { around: 8 }); }
    return 1;
  }
});
