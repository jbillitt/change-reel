// Sets and lighting moods for cinematic plays. A set is static scenery plus the mood it suits;
// a mood is the light, sky and grade of one kind of film.
import { hash, M, PROPS, shade } from './native-cast.mjs';
import './scenery.mjs';

const { cos, sin, PI } = Math;
const rand = seed => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909)) >>> 0) / 4294967296;
const sun = (azimuth, elevation) => {
  const a = azimuth * PI / 180, e = elevation * PI / 180;
  return [sin(a) * cos(e), sin(e), cos(a) * cos(e)];
};

// Colours are sRGB hex; key and rim colours are linear intensities.
const hex = c => c.slice(1).match(/../g).map(n => parseInt(n, 16) / 255);
export const MOODS = {
  studio: { haze: .5, key: sun(-40, 40), key_color: [1.25, 1.1, .95], rim: [7, 3, -4], rim_color: [.3, .45, .7], ground: '#1a1714', above: '#3a3d45',
    zenith: '#0c0d0f', horizon: '#14161a', fog: [22, 60], studio: .7, sky_reflect: .2, bloom: .5, warmth: .25, contrast: .25, saturation: 1.05, vignette: .75, grain: .035 },
  golden: { haze: .5, clouds: 0.55, sunAt: [200, 13], key_color: [2.3, 1.45, .78], rim: [-6, 2, 5], rim_color: [.35, .3, .3], ground: '#6a4428', above: '#8aa0c0',
    zenith: '#345a90', horizon: '#dfa06c', fog: [30, 120], sun: 1, studio: .15, sky_reflect: .8, bloom: .7, warmth: .65, contrast: .3, saturation: 1.12, vignette: .6, grain: .04 },
  noon: { haze: .1, clouds: .5, sunAt: [48, 48], key_color: [2.15, 1.9, 1.55], rim: [-6, 2, -5], rim_color: [.26, .3, .36], ground: '#6e5640', above: '#86a4c4',
    zenith: '#2c66ae', horizon: '#a9c3d4', fog: [45, 170], sun: .5, studio: .15, sky_reflect: .7, bloom: .35, warmth: .55, contrast: .38, saturation: .92, vignette: .55, grain: .05 },
  night: { haze: .35, key: [.4, .7, -.5], key_color: [.4, .5, .85], rim: [-5, 3, -4], rim_color: [.2, .3, .6], ground: '#0a0d16', above: '#1c2648',
    zenith: '#04060d', horizon: '#18203a', fog: [18, 70], stars: 1, studio: .08, sky_reflect: .7, bloom: .9, warmth: .25, contrast: .3, saturation: 1.05, vignette: .8, grain: .05 },
  noir: { haze: 1, key: [.85, .35, .35], key_color: [2.1, 2, 1.85], rim: [-6, 2, -3], rim_color: [.45, .5, .55], ground: '#050505', above: '#202022',
    zenith: '#040405', horizon: '#141518', fog: [12, 40], studio: .1, sky_reflect: .5, bloom: .6, warmth: 0, contrast: .6, saturation: .06, vignette: 1.05, grain: .09 },
  space: { key: [.9, .25, .35], key_color: [2.8, 2.6, 2.4], rim: [-6, -1, -4], rim_color: [.2, .35, .9], ground: '#000000', above: '#0a0c16',
    zenith: '#000003', horizon: '#03040b', fog: [300, 600], stars: 1.4, sun: .9, studio: .12, sky_reflect: .3, bloom: .8, warmth: .15, contrast: .3, saturation: 1.1, vignette: .7, grain: .03 },
  office: { haze: .12, key: [-.25, .93, .3], key_color: [1.05, 1.1, 1.05], rim: [6, 3, -4], rim_color: [.3, .32, .3], ground: '#5a5a52', above: '#cfd3cb',
    zenith: '#dfe6ea', horizon: '#f2f2ec', fog: [40, 90], studio: .5, sky_reflect: .4, bloom: .2, warmth: -.2, contrast: .08, saturation: .88, vignette: .3, grain: .045 },
  dusk: { haze: .45, clouds: 0.7, sunAt: [150, 4], key_color: [1.7, .85, .65], rim: [-5, 3, -4], rim_color: [.3, .3, .55], ground: '#2a1e2a', above: '#6a6890',
    zenith: '#26305a', horizon: '#e88a6a', fog: [25, 90], sun: .8, studio: .1, sky_reflect: .8, bloom: .7, warmth: .3, contrast: .3, saturation: 1.15, vignette: .7, grain: .04 },
  torch: { haze: .5, key: [.3, .8, -.5], key_color: [.32, .45, .62], rim: [-5, 3, -4], rim_color: [.2, .32, .5], ground: '#120c08', above: '#283648',
    zenith: '#07111e', horizon: '#26394f', fog: [20, 75], stars: .6, studio: .08, sky_reflect: .6, bloom: .9, warmth: .35, contrast: .35, saturation: 1.1, vignette: .8, grain: .045 },
  interior: { haze: .6, key: [-.6, .5, .6], key_color: [2, 1.6, 1.12], rim: [6, 3, -3], rim_color: [.3, .28, .25], ground: '#3a2416', above: '#8a7058',
    zenith: '#c8b090', horizon: '#e8d0a8', fog: [30, 70], studio: .3, sky_reflect: .3, bloom: .45, warmth: .45, contrast: .3, saturation: 1, vignette: .7, grain: .05 },
  heist: { haze: .9, key: [-.3, .8, .5], key_color: [.55, .75, .95], rim: [6, 2, -4], rim_color: [.25, .6, .7], ground: '#06090c', above: '#1a2a34',
    zenith: '#05080b', horizon: '#0d1418', fog: [15, 45], studio: .3, sky_reflect: .3, bloom: .8, warmth: -.1, contrast: .45, saturation: 1.05, vignette: .9, grain: .05 },
  storm: { haze: .25, clouds: 1, sunAt: [120, 25], key_color: [.9, .95, 1.05], rim: [-5, 4, -4], rim_color: [.3, .34, .4], ground: '#1e2420', above: '#5a6470',
    zenith: '#2a3038', horizon: '#7a8288', fog: [14, 80], studio: .2, sky_reflect: .5, bloom: .4, warmth: -.3, contrast: .35, saturation: .7, vignette: .8, grain: .06 },
  neon: { haze: .5, key: [-.3, .7, .6], key_color: [1.5, .8, 1.15], rim: [6, 2, -3], rim_color: [.3, .9, 1], ground: '#2a1820', above: '#5a3a58',
    zenith: '#05030a', horizon: '#120a18', fog: [14, 40], exposure: 1.25, bloom: .9, warmth: .1, contrast: .2, saturation: 1.2, vignette: .8, grain: .07 },
  lab: { haze: .2, key: [-.35, .85, .4], key_color: [1.05, 1.15, 1.25], rim: [5, 3, -4], rim_color: [.25, .5, .7], ground: '#4a5258', above: '#9aa8b2',
    zenith: '#46565f', horizon: '#6d7f88', fog: [30, 80], exposure: .85, bloom: .6, contrast: .25, saturation: 1, vignette: .55 },
  overcast: { haze: .1, clouds: 1, sunAt: [160, 30], key_color: [1.2, 1.22, 1.25], rim: [-5, 3, -4], rim_color: [.25, .27, .3], ground: '#3a3a32', above: '#8a9098',
    zenith: '#6a727c', horizon: '#a8aeb4', fog: [25, 90], exposure: 1, contrast: .15, saturation: .8, vignette: .6, grain: .06 },
  bigtop: { haze: 1, key: [.1, .95, .2], key_color: [1.4, 1.1, .8], rim: [-5, 4, -3], rim_color: [.6, .3, .25], ground: '#1a0c08', above: '#4a2018',
    zenith: '#0a0606', horizon: '#2a120c', fog: [20, 60], studio: .25, sky_reflect: .2, bloom: .9, warmth: .55, contrast: .4, saturation: 1.2, vignette: .95, grain: .05 }
};

export function moodLight(name, sunOverride) {
  const m = MOODS[name];
  if (!m) throw Error(`Unknown mood "${name}"; use ${Object.keys(MOODS).join(', ')}`);
  const light = {};
  for (const [k, v] of Object.entries(m)) light[k] = typeof v === 'string' ? hex(v) : v;
  const at = sunOverride || m.sunAt;
  if (at) light.key = sun(at[0], at[1]);
  delete light.sunAt;
  return light;
}

// ---------- sets ----------
function place(b, kind, at, opts = {}) {
  const [x, y, z] = at.length === 3 ? at : [at[0], 0, at[1]];
  const n = b.node(null, M([x, y, z], [0, (opts.face || 0) * PI / 180, 0], [opts.scale || 1, opts.scale || 1, opts.scale || 1]));
  return PROPS[kind](b, n, { id: `${kind}${x}${z}`, hinge: kind === 'door' && b.doorHinge ? b.doorHinge : () => 0, spin: () => 0, flame: () => 0, on: () => 1, time: t => t, ...opts });
}
const ground = (b, color, material = 'matte', size = 240) => b.part(b.node(null, M()), 'box', material, color, [0, -.05, 0], [size, .1, size]);

// Standing grass round the playing area: one draw, whatever the count.
const lawn = (b, { colour, height = .12, spacing = .3, spread = .15 }) => PROPS.swarm(b, b.node(null, M()), { id: 'lawn', figure: 'tuft', colour, members: 16900, cols: 130, spacing, height, spread, variation: .5 });

export const SETS = {
  stage(b, o) {
    ground(b, o.floor || '#121418', 'lacquer', 160);
    return { mood: 'studio', extent: 12 };
  },
  office(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#6c6f72', wall: '#dcd6c8', width: 18, depth: 12, height: 4.2, under: 'carpet', deep: true });
    b.part(n, 'box', 'wood', '#5a4a3a', [0, .08, -5.88], [17.8, .16, .05]); for (const x of [-8.88, 8.88]) b.part(n, 'box', 'wood', '#5a4a3a', [x, .08, 6], [.05, .16, 24]);
    for (const x of [-6, 0, 6]) {
      if (o.screens) continue;
      b.part(n, 'box', 'metal', '#9aa0a8', [x, 2.2, -5.88], [3.2, 1.9, .06]);
      b.part(n, 'box', 'matte', '#cfe4f4', [x, 2.2, -5.84], [3, 1.7, .02], undefined, 1.25);
      b.part(n, 'box', 'metal', '#9aa0a8', [x, 2.2, -5.82], [.05, 1.7, .03]);
    }
    for (let i = -2; i <= 2; i++) for (const z of [-2, 2.5]) b.part(n, 'box', 'matte', '#f4f8f4', [i * 4, 4.1, z], [1.2, .04, .6], undefined, 2.4);
    if (o.screens) place(b, 'screenwall', [0, -5.7], { cols: 5, rows: 2, screens: o.screens });
    const desks = o.desks ?? [[-4.5, -2], [0, -2], [4.5, -2], [-4.5, 1.5], [4.5, 1.5]];
    for (const [x, z] of desks) {
      place(b, 'desk', [x, z]);
      place(b, 'monitor', [x - .3, .77, z - .15], { screen: o.screen || '#9cc8ff' });
      place(b, 'chair', [x, z + .75], { face: 180 });
      place(b, 'mug', [x + .55, .77, z + .1]);
    }
    place(b, 'plant', [-8, -5]); place(b, 'plant', [8, -5]); place(b, 'cooler', [-8.2, -1]); place(b, 'cabinet', [7.5, -5.4]); place(b, 'cabinet', [8.1, -5.4]);
    place(b, 'whiteboard', [-8.8, 3], { face: 90 });
    return { mood: 'office', extent: 12, aspect: 16 / 9,
      marks: { presenter: [-1.2, .6], colleague: [1.2, .3], aisle: [0, 1.8] },
      obstacles: desks.map(([x, z]) => [x, z + .35, 1, .85]) };
  },
  desert(b, o) {
    ground(b, '#a87a4a', 'sand');
    const r = rand(7);
    for (let i = 0; i < 6; i++) place(b, 'mesa', [-70 + i * 28 + r() * 10, -70 - r() * 30], { radius: 6 + r() * 6, height: 5 + r() * 8, colour: ['#b8643a', '#a85a36', '#c47848'][i % 3] });
    for (let i = 0; i < 10; i++) { const a = r() * PI * 2, d = 9 + r() * 28; place(b, 'cactus', [d * cos(a), d * sin(a) - 8], { scale: .7 + r() * .7 }); }
    for (let i = 0; i < 12; i++) place(b, 'rock', [(r() - .5) * 50, (r() - .5) * 40 - 5], { scale: .4 + r(), colour: '#a8845e' });
    if (o.town !== false) {
      place(b, 'house', [-7, -9], { width: 4, colour: '#a87a52', roof: '#6a4a32' });
      place(b, 'house', [7, -9], { width: 4, colour: '#b88a5a', roof: '#5a3a2a' });
      place(b, 'barrel', [-4.4, -7.2]); place(b, 'barrel', [4.6, -7.4]);
    }
    return { mood: 'noon', extent: 18 };
  },
  savanna(b, o) {
    ground(b, '#a08a4c', 'grass'); lawn(b, { colour: '#b39a55', height: .26, spacing: .42, spread: .22 });
    const r = rand(11);
    for (let i = 0; i < 9; i++) place(b, 'tree', [(r() - .5) * 70, -12 - r() * 40], { style: 'acacia', scale: .8 + r() * .5, colour: '#5a6a32' });
    for (let i = 0; i < 4; i++) place(b, 'mountain', [-80 + i * 55, -110 - r() * 30], { radius: 30 + r() * 15, height: 10 + r() * 10, colour: '#8a7a6a' });
    for (let i = 0; i < 14; i++) place(b, 'rock', [(r() - .5) * 40, (r() - .5) * 30], { scale: .4 + r() * .8, colour: '#9a8a6e' });
    b.part(b.node(null, M()), 'cylinder', 'glass', '#5a8aa8', [6, .01, -6], [4, .02, 2.6]);
    return { mood: 'golden', extent: 20 };
  },
  street(b, o) {
    const n = b.node(null, M());
    ground(b, '#1e1f22', 'wet', 200);
    for (const s of [1, -1]) {
      b.part(n, 'box', 'stone', '#3a3a3e', [s * 5.5, .08, 0], [3, .16, 80]);
      for (let i = 0; i < 8; i++) place(b, 'building', [s * 9.5, -34 + i * 9], { id: `b${s}${i}`, width: 8, height: 8 + (i * 5 + (s > 0 ? 3 : 0)) % 11, depth: 5, face: -s * 90, colour: ['#3a3430', '#2e3236', '#40363a'][i % 3], lit: .3 });
      for (let i = 0; i < 4; i++) place(b, 'streetlamp', [s * 4.4, -24 + i * 14], { face: -s * 90 });
    }
    return { mood: o.mood || 'noir', extent: 14 };
  },
  space(b, o) {
    place(b, 'planet', [-30, -6, -70], { radius: 18, colour: o.planet || '#c86a3a' });
    place(b, 'moon', [26, 14, -60], { radius: 4 });
    const r = rand(5);
    for (let i = 0; i < 16; i++) place(b, 'rock', [(r() - .5) * 60, (r() - .5) * 20, -15 - r() * 30], { scale: .5 + r() * 2.5, colour: '#5a5450' });
    return { mood: 'space', extent: 14 };
  },
  vault(b, o) {
    const n = b.node(null, M());
    ground(b, '#2a2e34', 'metal', 60);
    b.part(n, 'box', 'metal', '#3a3f46', [0, 3, -5], [20, 6, .3]);
    for (const s of [1, -1]) {
      b.part(n, 'box', 'metal', '#353a40', [s * 7, 3, 1], [.3, 6, 14]);
      for (let r = 0; r < 6; r++) for (let c = 0; c < 9; c++) b.part(n, 'box', 'metal', (r + c) % 3 ? '#8a9098' : '#a8aeb6', [s * 6.82, .7 + r * .7, -4 + c * .95], [.06, .6, .85]);
    }
    for (let i = 0; i < 4; i++) {
      b.part(n, 'box', 'matte', '#dff2ff', [0, 5.9, -3 + i * 3], [6, .05, .3], undefined, 2.2);
      // The strips light the floor under them, so a face is readable from any angle.
      b.lamp(n, [0, 5.6, -3 + i * 3], [1.7, 2.1, 2.5], 40, 10);
    }
    return { mood: 'heist', extent: 10 };
  },
  castle(b, o) {
    ground(b, '#4c6034', 'grass'); lawn(b, { colour: '#56703a', height: .09 });
    const n = b.node(null, M());
    b.part(n, 'box', 'stone', '#8a8478', [0, .05, -6], [22, .12, 14]);
    for (const x of [-10, 10]) place(b, 'tower', [x, -12], { radius: 2, height: 10 });
    place(b, 'tower', [0, -16], { radius: 2.6, height: 15, roof: '#2a3a6a' });
    for (const x of [-5, 5]) place(b, 'wall', [x, -12], { width: 8, height: 6 });
    for (const x of [-4, 4]) place(b, 'flag', [x, -10.5], { colour: x < 0 ? '#b8322c' : '#2a5aa8' });
    // Two standing torches in front of the playing area: the torch mood's moon is behind the cast.
    for (const x of [-3.4, 3.4]) {
      b.part(n, 'cylinder', 'wood', '#4a3222', [x, 1.1, 2.2], [.07, 2.2, .07]);
      b.part(n, 'sphere', 'matte', '#ffb347', [x, 2.32, 2.2], [.13, .2, .13], undefined, t => 3 + .6 * Math.sin(t * 23 + x));
      b.lamp(n, [x, 2.4, 2.2], [2.2, 1.2, .45], 14, 11, t => .88 + .12 * Math.sin(t * 23 + x));
    }
    for (let i = 0; i < 5; i++) place(b, 'mountain', [-90 + i * 45, -90], { radius: 28, height: 22 + (i % 2) * 10, snow: true, colour: '#5a6070' });
    const r = rand(3);
    for (let i = 0; i < 12; i++) place(b, 'tree', [(r() > .5 ? 1 : -1) * (14 + r() * 20), -5 - r() * 25], { style: 'pine', scale: .8 + r() * .6 });
    return { mood: 'torch', extent: 16 };
  },
  courtroom(b, o) {
    const n = b.node(null, M());
    ground(b, '#6a4a30', 'boards', 40);
    b.part(n, 'box', 'boards', '#5a3a24', [0, 3, -5], [18, 6, .3]);
    for (const s of [1, -1]) b.part(n, 'box', 'boards', '#5e3e28', [s * 8, 3, 1], [.3, 6, 14]);
    for (const x of [-5.5, 5.5]) { b.part(n, 'box', 'matte', '#fff4d8', [x, 3.4, -4.83], [1.6, 3.2, .04], undefined, 2.2); b.part(n, 'box', 'wood', '#3a2418', [x, 3.4, -4.8], [.08, 3.2, .05]); }
    place(b, 'judge-bench', [0, -3.6]);
    place(b, 'flag', [-2.8, -4.3], { colour: '#2a4a8a' }); place(b, 'flag', [2.8, -4.3], { colour: '#8a2a2a' });
    place(b, 'podium', [-3.2, 0], { face: 180 });
    b.part(n, 'box', 'wood', '#5a3a24', [3.6, .55, -1.6], [1.3, 1.1, 1]);
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) place(b, 'bench', [s * 3.6, 3 + i * 1.5], { width: 4.4, face: 180 });
    return { mood: 'interior', extent: 10,
      marks: { counsel: [-1.4, .3], witness: [1.35, -.8], floor: [0, 1.5] },
      obstacles: [[0, -3.6, 2.2, .6], [-3.2, 0, .6, .5], [3.6, -1.6, .65, .5], [-3.6, 4.5, 2.2, 1.8], [3.6, 4.5, 2.2, 1.8]] };
  },
  city(b, o) {
    ground(b, '#3a3c40', 'asphalt');
    const r = rand(17);
    for (let i = -4; i <= 4; i++) for (let j = -5; j <= 1; j++) {
      if (Math.abs(i) < 1 && j > -2) continue;
      place(b, 'building', [i * 9, j * 9 - 4], { id: `c${i}${j}`, width: 6 + r() * 1.5, depth: 6, height: 6 + r() * 22, colour: ['#5a5e66', '#6a625a', '#4a5058', '#7a7066'][(i + j + 9) % 4], lit: .5 });
    }
    for (let k = -3; k <= 3; k++) place(b, 'streetlamp', [-3.6, k * 8], { face: 90 });
    return { mood: 'dusk', extent: 30 };
  },
  meadow(b, o) {
    ground(b, '#4f7a34', 'grass'); lawn(b, { colour: '#5f8f3c', height: .13 });
    const r = rand(23);
    for (let i = 0; i < 14; i++) place(b, 'tree', [(r() - .5) * 60, -10 - r() * 40], { style: r() > .5 ? 'round' : 'pine', scale: .8 + r() * .5 });
    for (let i = 0; i < 4; i++) place(b, 'mountain', [-80 + i * 55, -100], { radius: 30, height: 14 + (i % 2) * 8, colour: '#6a8a7a' });
    return { mood: 'golden', extent: 18 };
  },
  // A bare room for a hard conversation: one lamp over a steel table, and a mirror nobody trusts.
  interrogation(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#3a3c3a', wall: '#6a706a', width: 9, depth: 9 });
    place(b, 'table', [0, 0], { width: 1.8, depth: 1 });
    place(b, 'chair', [0, -1], {}); place(b, 'chair', [0, 1], { face: 180 });
    place(b, 'hanging-lamp', [0, 0], { height: 2.1, power: 11 });
    place(b, 'one-way-mirror', [0, -4.3]);
    place(b, 'mug', [.5, .77, .1]); place(b, 'book', [-.4, .77, -.1], { colour: '#c8b894' });
    return { mood: 'noir', extent: 6,
      marks: { left: [-1.45, .3], right: [1.45, -.3], observer: [-.85, -2] },
      obstacles: [[0, 0, .9, .5], [0, -1, .3, .3], [0, 1, .3, .3]] };
  },
  // A house worth less than its plot: bare boards, a hole in the roof, the light coming through it.
  ruin(b, o) {
    const n = b.node(null, M());
    ground(b, '#3a2e24', 'boards', 40);
    const r = rand(29);
    for (let i = -10; i <= 10; i++) if (i % 5 !== 2) b.part(n, 'box', 'wood', ['#6a5038', '#5a4230', '#7a5c40'][(i + 20) % 3], [i * .5, .01, 0], [.46, .02, 12], [0, 0, (r() - .5) * .04]);
    b.part(n, 'box', 'plaster', '#b8a888', [0, 2.2, -5], [11, 4.4, .2]);
    b.part(n, 'box', 'plaster', '#a8987a', [-5.5, 2.2, 0], [.2, 4.4, 10]);
    for (let i = 0; i < 9; i++) b.part(n, 'box', 'paper', ['#8a7a5c', '#6a5a44', '#c8bca0'][i % 3], [-4 + r() * 8, .6 + r() * 3.4, -4.88], [.4 + r() * 1.4, .3 + r(), .02]);
    b.part(n, 'box', 'matte', '#fff2d0', [2.2, 2.5, -4.88], [1.6, 1.8, .02], undefined, 3);
    for (const [x, y, rz] of [[2.2, 2.5, .3], [2.2, 2.6, -.5]]) b.part(n, 'box', 'wood', '#5a4230', [x, y, -4.8], [1.9, .12, .05], [0, 0, rz]);
    for (let i = 0; i < 6; i++) if (i !== 3 && i !== 4) b.part(n, 'box', 'wood', '#4a3424', [-4 + i * 1.6, 4.4, 0], [.2, .25, 10]);
    b.part(n, 'box', 'matte', '#fff4d8', [1.6, 4.6, .5], [2.2, .02, 2.4], undefined, 3);
    b.lamp(n, [1.6, 4, .5], [2.6, 2.3, 1.8], 16, 9);
    place(b, 'bucket', [1.6, .5]); place(b, 'plank', [-2, 2], { length: 3, tilt: .02 }); place(b, 'plank', [-1.6, 2.3], { length: 2.4 });
    place(b, 'ladder', [-3.5, -4.4], { height: 3.6 }); place(b, 'crate', [3.6, -3.4]); place(b, 'barrel', [-4.4, 2.5]);
    return { mood: 'interior', extent: 8 };
  },
  // Inside the big top: a ring, striped canvas, and a spotlight that finds whoever is brave.
  bigtop(b, o) {
    ground(b, '#5a3a24', 'sand', 60);
    place(b, 'big-top', [0, 0], { radius: 12, height: 10, colour: o.colour });
    place(b, 'ring', [0, 0], { radius: 4.2 });
    for (const [x, z] of [[-2, -1.4], [2, -1.4], [0, -2.6]]) place(b, 'tub', [x, z]);
    for (const a of [-1.1, -.55, 0, .55, 1.1]) place(b, 'crowd', [8.5 * sin(a), 8.5 * cos(a)], { id: `crowd${a}`, face: a * 180 / PI + 180, rows: 3, cols: 7 });
    place(b, 'spotlight', [0, 9.6, 6], { face: 180 });
    place(b, 'bunting', [0, 0, -2], { width: 14, height: 6.5 });
    return { mood: 'bigtop', extent: 10 };
  },
  // An old theme park at closing time: rides still turning, paint gone soft, bulbs mostly working.
  fairground(b, o) {
    ground(b, '#4a4038', 'sand', 200);
    place(b, 'carousel', [-5, -3], { colour: '#b83a3a' });
    place(b, 'ferris-wheel', [6, -12], { radius: 7 });
    place(b, 'booth', [3.4, -1.5], { face: -30 }); place(b, 'booth', [-1, -7], { colour: '#3a6ad8' });
    for (const [x, z, w] of [[0, 1, 12], [-2, -5.5, 9]]) place(b, 'bunting', [x, z], { width: w, height: 4.2 });
    for (const x of [-9, 9]) place(b, 'streetlamp', [x, 2], { face: x > 0 ? -90 : 90, power: 14 });
    const r = rand(31);
    for (let i = 0; i < 8; i++) place(b, 'tree', [(r() - .5) * 60, -22 - r() * 20], { style: 'round', scale: .9 + r() * .5, colour: '#3a4a2a' });
    place(b, 'bin', [1.2, 2.6]);
    return { mood: 'dusk', extent: 14 };
  },
  // Up on a half-tiled roof: battens on one side, new tiles creeping up from the gutter.
  rooftop(b, o) {
    const n = b.node(null, M());
    ground(b, '#4f7a34', 'grass', 200);
    b.part(n, 'box', 'paper', '#d8ccb4', [0, 2.6, 0], [10, 5.2, 7]);
    place(b, 'roof', [0, 5.2, 3.5], { width: 10.4, run: 3.6, done: o.done ?? 7, face: 180 });
    place(b, 'roof', [0, 5.2, -3.5], { width: 10.4, run: 3.6, colour: '#a8482c' });
    b.part(n, 'box', 'stone', '#8e3a24', [0, 5.2 + 3.6 * Math.tan(.62) + .05, 0], [10.4, .16, .34]);
    place(b, 'ladder', [5.6, 3.8], { height: 6.2 });
    place(b, 'tile-stack', [-2.6, 5.9, 2.2], { count: 8 }); place(b, 'bucket', [2.2, 5.95, 2.4]);
    const r = rand(37);
    for (let i = 0; i < 6; i++) place(b, 'house', [-36 + i * 14 + r() * 4, -28 - r() * 10], { width: 5, colour: ['#d8ccb4', '#c8b89a', '#e0d4bc'][i % 3], roof: '#8a3a28' });
    for (let i = 0; i < 10; i++) place(b, 'tree', [(r() - .5) * 80, -20 - r() * 40], { style: 'round', scale: .9 + r() * .6 });
    // Marks on the near slope, so a cast with no positions stands on the tiles and not inside the house.
    return { mood: 'noon', extent: 10,
      marks: { centre: [0, 6.15, 2.3], left: [-1.3, 6.15, 2.3], right: [1.1, 6.15, 2.3], 'up-left': [-.65, 6.93, 1.2], 'up-right': [.65, 6.93, 1.2] } };
  },
  // A corner shop: three aisles, a fridge humming, one till and nowhere to hide.
  shop(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#c8c4b8', wall: '#e8e4d8', width: 14, depth: 11, material: 'enamel', doors: [{ side: -1, z: 4 }] });
    for (let i = -4; i <= 4; i++) b.part(n, 'box', 'matte', '#f8fbff', [i * 1.5, 3.4, -1], [.2, .03, 5], undefined, 3.4);
    for (const x of [-3.4, 0, 3.4]) for (const s of [-1, 1]) place(b, 'shelf', [x + s * .25, -1.6], { id: `aisle${x}${s}`, face: s * 90, width: 3.4 });
    place(b, 'fridge', [-6, -4.9]); place(b, 'fridge', [-4.9, -4.9]);
    // The till counter faces the shop floor; the clerk stands between it and the cigarette shelf on the back wall.
    place(b, 'counter', [4.6, 3], { width: 2.6, face: -90 });
    place(b, 'shelf', [6.75, 3], { id: 'behind', face: -90, width: 3 });
    place(b, 'door', [-7, 4], { face: 90 });
    return { mood: 'office', extent: 9, marks: { clerk: [5.8, 3], till: [3.5, 3], door: [-6.2, 4], aisle: [1.7, -1.6], fridges: [-5.4, -3.8] },
      obstacles: [[4.6, 3, .5, 1.4], [6.75, 3, .3, 1.6], ...[-3.4, 0, 3.4].map(x => [x, -1.6, .55, 1.8])] };
  },
  // A petrol forecourt after dark: two islands under the canopy, the kiosk lit like an aquarium.
  forecourt(b, o) {
    const n = b.node(null, M());
    ground(b, '#3a3c40', 'asphalt', 200);
    b.part(n, 'box', 'stone', '#5a5c60', [0, .01, 0], [16, .02, 10]);
    place(b, 'canopy', [0, 0], { width: 14, depth: 8, colour: o.colour });
    for (const x of [-3.5, 3.5]) { b.part(n, 'box', 'stone', '#8a8c90', [x, .1, 0], [1.4, .2, 3.4]); place(b, 'pump', [x, .2, -.8]); place(b, 'pump', [x, .2, .9], { face: 180 }); }
    place(b, 'car', [-1.6, .3], { colour: o.car || '#2a5a9a' });
    place(b, 'kiosk', [0, -11]);
    for (const x of [-12, 12]) place(b, 'streetlamp', [x, 7], { face: x > 0 ? -90 : 90 });
    place(b, 'bin', [5.2, -1.6]);
    return { mood: 'night', extent: 12 };
  },
  // A small bathroom, first thing: basin, mirror, tiles, and a window full of morning.
  bathroom(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#b8c0c0', wall: '#c8d4d0', width: 7, depth: 7, height: 3, material: 'enamel' });
    place(b, 'tiles', [0, 0, -3.38], { width: 6.8, height: 1.4 });
    place(b, 'sink', [0, -3.1]);
    place(b, 'mirror', [0, -3.36], { width: .9, height: 1.1 });
    b.part(n, 'box', 'matte', '#fff6e4', [0, 2.35, -3.32], [.9, .06, .1], undefined, 4);
    b.lamp(n, [0, 2.2, -2.8], [2.6, 2.4, 2.1], 5, 4);
    b.part(n, 'box', 'matte', '#fff4dc', [-3.38, 1.9, -.5], [.02, 1, 1.1], undefined, 3);
    b.lamp(n, [-2.8, 1.9, -.5], [2.6, 2.3, 1.8], 10, 6);
    b.part(n, 'lathe', 'enamel', '#f4f4f0', [2.8, 0, -1], [.6, .6, 1.6], undefined, 0, 'mug');
    b.part(n, 'cylinder', 'glass', '#d8f0f8', [.22, .95, -3.25], [.05, .12, .05]);
    place(b, 'plant', [-2.9, -3]);
    return { mood: 'office', extent: 5 };
  },
  // A photographer's sweep: one paper curve, three softboxes, and a camera on legs.
  photo(b, o) {
    ground(b, '#18181a', 'lacquer', 80);
    place(b, 'sweep', [0, -1], { colour: o.colour || '#dcd8d0' });
    place(b, 'softbox', [-3.2, 1.4], { face: 55 }); place(b, 'softbox', [3.2, 1.4], { face: -55 });
    place(b, 'softbox', [0, -3], { face: 0, power: 5, glow: 1.6 });
    place(b, 'camera', [0, 5], { face: 180 });
    place(b, 'makeup-mirror', [-5.2, 0, -2], { face: 90 }); place(b, 'stool', [-4.4, -2]);
    return { mood: 'studio', extent: 7 };
  },
  // A catwalk: a lit runway out into the dark, a front row on both sides, phones up.
  catwalk(b, o) {
    ground(b, '#0c0c0e', 'lacquer', 80);
    place(b, 'catwalk', [0, 0], { length: 16 });
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) place(b, 'crowd', [s * 2.8, 1 - i * 4.4], { id: `row${s}${i}`, face: -s * 90, rows: 2, cols: 7 });
    for (let i = 0; i < 6; i++) place(b, 'phone-flash', [(i % 2 ? 2.2 : -2.2), 1.6, 2 - i * 2.6], { id: `flash${i}`, face: i % 2 ? -90 : 90 });
    const n = b.node(null, M());
    b.part(n, 'box', 'lacquer', '#141416', [0, 3, -14.5], [8, 6, .2]);
    b.part(n, 'box', 'matte', '#fdfaf4', [0, 2.6, -14.38], [2.4, 4, .02], undefined, 3);
    return { mood: 'studio', extent: 10 };
  },
  // A defence outpost on a grey moon: turrets, dishes, a dome, and the home planet overhead.
  // Golden grass, post-and-rail fences, a red barn and a windmill turning in the wind.
  ranch(b, o) {
    ground(b, '#97894a', 'grass'); lawn(b, { colour: '#aa9a52', height: .2, spacing: .38, spread: .2 });
    const r = rand(53);
    place(b, 'barn', [-9, -14]); place(b, 'windmill', [8, -18]);
    for (const [x, z, f] of [[-6, -4, 0], [0, -4, 0], [6, -4, 0], [9, 0, 90], [-9, 0, 90]]) place(b, 'fence', [x, z], { face: f });
    for (let i = 0; i < 6; i++) place(b, 'hay', [(r() - .5) * 30, -8 - r() * 14], { face: r() * 180 });
    for (let i = 0; i < 4; i++) place(b, 'mountain', [-90 + i * 60, -120], { radius: 34, height: 12 + (i % 2) * 9, colour: '#8a7a6a' });
    return { mood: 'golden', extent: 18 };
  },
  // A muddy field below a castle: banners for two sides, smoke, and room for two armies.
  battlefield(b, o) {
    ground(b, '#4a4632', 'grass');
    const r = rand(59);
    place(b, 'tower', [-22, -48], { height: 14 }); place(b, 'tower', [22, -48], { height: 14 }); place(b, 'wall', [0, -48], { width: 40, height: 8 });
    for (let i = 0; i < 8; i++) place(b, 'banner', [-14 + (i % 4) * 2.2 + (i > 3 ? 20 : 0), -6 - (i % 2)], { colour: i > 3 ? (o.red || '#a82a2a') : (o.blue || '#2a4ab8'), phase: i });
    for (let i = 0; i < 16; i++) place(b, 'rock', [(r() - .5) * 60, (r() - .5) * 30], { scale: .3 + r() * .8, colour: '#5a5444' });
    for (const x of [-18, 16]) place(b, 'smoke', [x, -14], { height: 7, colour: '#6a6a66', rate: .3 });
    for (let i = 0; i < 4; i++) place(b, 'mountain', [-90 + i * 60, -130], { radius: 34, height: 14, colour: '#5a6058' });
    return { mood: 'overcast', extent: 22 };
  },
  // A clean lab at the moment of discovery: benches of glowing beakers and a ring that hums.
  lab(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#8a9298', wall: '#b8c4ca', width: 16, depth: 12, material: 'enamel', height: 4.4, deep: true });
    for (let i = -3; i <= 3; i++) b.part(n, 'box', 'matte', '#e8f4ff', [i * 2.2, 4.3, -1], [1.4, .03, 6], undefined, 1.6);
    for (const x of [-2, 0, 2]) place(b, 'fume-hood', [x * 1.05, -5.4]);
    place(b, 'periodic-table', [5, 0, -5.88]);
    for (const x of [-5.5, 5.5]) {
      place(b, 'table', [x, -1], { width: 3, depth: 1, colour: '#e8ecf0', material: 'enamel' });
      for (let i = 0; i < 3; i++) place(b, 'beaker', [x - 1.2 + i * .45, .77, -1.2 + (i % 2) * .2], { colour: ['#5affb4', '#5ad8ff', '#ff6ad8', '#ffd24a'][i % 4], phase: i });
      place(b, 'microscope', [x + .4, .77, -1.1]); place(b, 'test-tubes', [x + 1.1, .77, -.8]);
    }
    place(b, 'whiteboard', [-7.9, 1.5], { face: 90 }); place(b, 'cabinet', [7.4, -5.6]); place(b, 'monitor', [5.2, .77, -1.3], { screen: '#7affd8' });
    return { mood: 'lab', extent: 10, marks: { left: [-2, 1.4], right: [2, 1.2], centre: [0, .8] }, obstacles: [[-5.5, -1, 1.6, .6], [5.5, -1, 1.6, .6]] };
  },
  // A front room and kitchen: sofa, rug, telly, a table set for tea, and the front door.
  home(b, o) {
    const n = b.node(null, M()), white = '#f0ebe0', leaf = o.cupboards || '#6f8a80';
    room(b, n, { floor: '#8a6a4a', wall: o.wall || '#c9c2b0', width: 14, depth: 10, deep: true, doors: [{ side: -1, z: 2.5 }] });
    for (let i = -6; i <= 6; i++) b.part(n, 'box', 'wood', i % 2 ? '#7a5a3c' : '#8a6a48', [i * 1, .002, 0], [.98, .004, 10]);
    b.part(n, 'box', 'enamel', white, [0, .07, -4.87], [13.8, .14, .03]); b.part(n, 'box', 'enamel', white, [-6.87, .07, -1.6], [.03, .14, 6.6]);
    place(b, 'rug', [-2.5, 0], { width: 3.4, depth: 2.4 }); place(b, 'sofa', [-2.5, -1.6]); place(b, 'tv', [-6.45, -.6], { face: 90 });
    // The window: a bright pane behind bars, a sill and curtains that hang in folds.
    b.part(n, 'box', 'matte', '#eaf2ff', [.2, 1.75, -4.88], [2, 1.4, .02], undefined, 1.5);
    for (const x of [-.82, .2, 1.22]) b.part(n, 'box', 'enamel', white, [x, 1.75, -4.85], [.07, 1.5, .06]); for (const y of [1.02, 1.95, 2.48]) b.part(n, 'box', 'enamel', white, [.2, y, -4.85], [2.1, .06, .06]);
    b.part(n, 'box', 'enamel', white, [.2, .98, -4.78], [2.3, .04, .22]); b.part(n, 'cylinder', 'metal', '#6a5a40', [.2, 2.6, -4.74], [.015, 3.2, .015], [0, 0, PI / 2]);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) b.part(n, 'cylinder', 'cloth', o.curtains || '#a8503a', [.2 + s * (1.02 + i * .085), 1.52, -4.75 + .025 * (i % 2)], [.052, 2.14, .04]);
    for (const [x, y, w, h, c] of [[-3.3, 1.85, .9, .64, '#4a7a8a'], [-2.3, 1.98, .5, .66, '#c87a4a'], [-1.72, 1.78, .4, .4, '#d8b45a']]) { b.part(n, 'box', 'wood', '#3a2a1e', [x, y, -4.87], [w, h, .04]); b.part(n, 'box', 'paper', '#f4f0e6', [x, y, -4.845], [w - .07, h - .07, .01]); b.part(n, 'box', 'paper', c, [x, y - .02, -4.838], [w * .62, h * .55, .006]); b.part(n, 'sphere', 'paper', shade(c, 1.35), [x + w * .12, y + h * .06, -4.835], [w * .1, w * .1, .004]); }
    // A bookcase, then the kitchen: units, doors, handles, wall cupboards and an extractor.
    for (const x of [-5.55, -4.45]) b.part(n, 'box', 'wood', '#6a4830', [x, 1, -4.7], [.04, 2, .32]);
    for (let k = 0; k < 5; k++) { b.part(n, 'box', 'wood', '#6a4830', [-5, .06 + k * .48, -4.7], [1.1, .035, .32]); for (let i = 0; k < 4 && i < 15; i++) { const v = hash('book', k * 20 + i), h = .26 + .13 * v; if (v > .1) b.part(n, 'box', 'paper', ['#8a3a2e', '#2e4a6a', '#c8a050', '#3a5a40', '#d8d0bc', '#5a3a5a'][Math.floor(v * 61) % 6], [-5.46 + i * .066, .08 + k * .48 + h / 2, -4.68], [.045 + .015 * v, h, .22]); } }
    b.part(n, 'box', 'lacquer', leaf, [4.4, .46, -4.52], [4.2, .86, .68]); b.part(n, 'box', 'stone', '#d8d4ca', [4.4, .92, -4.5], [4.28, .05, .74]); b.part(n, 'box', 'enamel', '#e4ddcc', [4.4, 1.24, -4.87], [4.2, .58, .02]);
    for (let i = 0; i < 6; i++) { const x = 2.65 + i * .7; b.part(n, 'shell', 'lacquer', shade(leaf, 1.1), [x, .49, -4.16], undefined, undefined, 0, { w: .66, h: .74, d: .03, r: .012 }); b.part(n, 'cylinder', 'metal', '#c8b070', [x + .24, .74, -4.12], [.008, .13, .008]);
      if (i !== 3) { b.part(n, 'box', 'lacquer', leaf, [x, 1.98, -4.7], [.7, .8, .34]); b.part(n, 'shell', 'lacquer', shade(leaf, 1.1), [x, 1.98, -4.51], undefined, undefined, 0, { w: .66, h: .76, d: .03, r: .012 }); b.part(n, 'cylinder', 'metal', '#c8b070', [x + .24, 1.72, -4.47], [.008, .13, .008]); } }
    b.part(n, 'shell', 'metal', '#b8bcc2', [4.75, 1.8, -4.66], undefined, undefined, 0, { w: .66, h: .34, d: .42, r: .03, top: [.4, .6] }); b.part(n, 'box', 'glass', '#17181b', [4.75, .95, -4.48], [.6, .012, .5]);
    place(b, 'kettle', [3.4, .945, -4.5]); for (const [x, c] of [[5.7, '#c86a3a'], [5.92, '#e0c890'], [6.1, '#7a8a5a']]) b.part(n, 'cylinder', 'enamel', c, [x, 1.05, -4.6], [.07, .2, .07]);
    b.part(n, 'shell', 'enamel', '#e6e4dc', [6.5, .92, -3.3], undefined, [0, -PI / 2, 0], 0, { w: .7, h: 1.8, d: .68, r: .06 }); b.part(n, 'cylinder', 'metal', '#b8bcc2', [6.12, 1.15, -3.05], [.014, .5, .014]);
    place(b, 'table', [4, -.6], { width: 1.4, depth: 1, colour: '#8a5a3a', material: 'wood' });
    place(b, 'chair', [4, -1.4], { style: 'wood' }); place(b, 'chair', [4, .3], { face: 180, style: 'wood' }); place(b, 'teacup', [3.8, .77, -.6]); place(b, 'teacup', [4.3, .77, -.4]); place(b, 'hanging-lamp', [4, -.6], { height: 2.1, power: 2 });
    place(b, 'door', [-7, 2.5], { face: 90 }); place(b, 'plant', [-6.2, -3.9]); place(b, 'lamp', [-4.4, .02, -1.9]);
    return { mood: 'interior', extent: 8, marks: { door: [-6, 2.5], sofa: [-2.5, -1], table: [4, .9], kitchen: [4.5, -3.2] }, obstacles: [[-2.5, -1.6, 1.2, .5], [4, -.6, .8, .6], [4.5, -4.2, 2.1, .45]] };
  },
  // A dive bar after eleven: a long bar, bottles lit from below, neon, a pool table, and stools.
  bar(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#241a14', wall: '#3a2a22', width: 16, depth: 11, material: 'wood', deep: true, doors: [{ side: -1, z: 3 }] });
    place(b, 'counter', [0, -2.6], { width: 7, till: false, colour: '#3a2418', top: '#2c1a12' }); place(b, 'bottles', [0, -5.2], { width: 6 });
    for (let i = 0; i < 6; i++) place(b, 'stool', [-3 + i * 1.2, -1.78], { colour: '#7a1a1a', counter: true, face: 180 });
    for (const [x, z] of [[-3.4, 2], [.6, 2.6]]) { place(b, 'table', [x, z], { width: .8, depth: .8, material: 'wood', colour: '#3a2418' }); for (const s of [-1, 1]) place(b, 'chair', [x + s * .72, z], { face: -90 * s, style: 'wood', colour: '#4a2f1c' }); }
    place(b, 'neon', [-5.5, 2.6, -5.3], { colour: '#ff3aa8' }); place(b, 'neon', [5.5, 2.8, -5.3], { colour: '#3affd8', width: 1.6 });
    place(b, 'pool-table', [5, 2]); place(b, 'hanging-lamp', [5, 2], { height: 2.3, power: 8 });
    for (const x of [-2.5, 0, 2.5]) place(b, 'hanging-lamp', [x, -2.4], { height: 2.7, power: 1.5 });
    place(b, 'door', [-8, 3], { face: 90 }); place(b, 'poster', [-7.9, 2, 0], { face: 90, colour: '#c8822a' });
    return { mood: 'neon', extent: 8, marks: { bar: [0, -1.4], left: [-1.2, -1.2], right: [1.2, -1.2], pool: [5, 3.8] }, obstacles: [[0, -2.6, 3.6, .45], [5, 2, .8, 1.4], [-3.4, 2, 1, .4], [.6, 2.6, 1, .4]],
      extras: [
        { id: 'table1', at: [-4.12, 2], face: 90, sitting: true, hold: 'pint', with: 'table2' }, { id: 'table2', at: [-2.68, 2], face: -90, sitting: true, with: 'table1' },
        { id: 'table3', at: [-.12, 2.6], face: 90, sitting: true, with: 'table4' }, { id: 'table4', at: [1.32, 2.6], face: -90, sitting: true, hold: 'pint', with: 'table3' },
        { id: 'pool1', at: [3.75, 2.9], face: 100, with: 'pool2' }, { id: 'pool2', at: [6.3, 1.5], face: -80, hold: 'pint', with: 'pool1' },
        { id: 'regular', at: [3, -1.78], face: 170, sitting: true, hold: 'pint' }] };
  },
  // A skatepark half-pipe along x: flat bottom 6 m, quarter pipes of radius 3 to the coping at 3 m, decks, a crowd.
  skatepark(b, o) {
    const n = b.node(null, M());
    ground(b, '#8a8a86', 'concrete');
    const W = 6, wood = '#d8b47a';
    b.part(n, 'box', 'wood', wood, [0, .03, 0], [6, .06, W]);
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 14; k++) {
        const a0 = k / 14 * PI / 2, a1 = (k + 1) / 14 * PI / 2, am = (a0 + a1) / 2;
        const x = sd * (3 + 3 * sin(am)), y = 3 - 3 * cos(am), len = 3 * (a1 - a0) + .02;
        b.part(n, 'box', 'wood', k % 2 ? wood : '#d0ac72', [x + sd * .03 * sin(am), y - .03 * cos(am), 0], [len, .06, W], [0, 0, sd * am]);
      }
      b.part(n, 'box', 'wood', '#a88a5a', [sd * 6.6, 1.5, 0], [1.2, 3, W]);
      b.part(n, 'box', 'wood', wood, [sd * 7.2, 3, 0], [2.4, .08, W]);
      b.part(n, 'cylinder', 'metal', '#d8dce0', [sd * 6.02, 3.03, 0], [.05, W, .05], [PI / 2, 0, 0]);
      b.part(n, 'box', 'lacquer', sd > 0 ? '#2a8ad8' : '#e83a8a', [sd * 4.6, 1.2, -W / 2], [3.2, 2.4, .06]);
      b.part(n, 'box', 'metal', '#5a5e64', [sd * 8.2, 3.5, 0], [.04, 1, W]);
    }
    for (const [x, c] of [[-6, '#ffd21a'], [-2, '#e83a8a'], [2, '#3ad8a8'], [6, '#2a8ad8']]) b.part(n, 'box', 'matte', c, [x, 2.6, -9], [3.4, 1.4, .1], [0, 0, .08 * x / 6], 1.1);
    b.part(n, 'box', 'stone', '#6a6a70', [0, 1.6, -9.1], [18, 3.2, .2]);
    for (const x of [-9, 9]) place(b, 'floodlight', [x, -6]);
    place(b, 'swarm', [0, -6.4], { figure: 'person', members: 180, layout: 'stands', cols: 45, spacing: .7, face: 0, variation: .9, kit: 'cap' });
    return { mood: o.mood || 'noon', extent: 12, marks: { left: [-7.2, 3, 2], right: [7.2, 3, 2], flat: [0, 0, 2], deck: [8, 3, -1] }, obstacles: [[0, 0, 8.4, 3.1]] };
  },
  // A haunted house hall: a grand stair, dust sheets, portraits, guttering candles, cobwebs, a chandelier.
  haunted(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#2a2018', wall: '#3a3040', width: 16, depth: 12, material: 'wood', height: 5, deep: true, doors: [{ side: -1, z: 3.6, w: 1.6, h: 2.8 }] });
    for (let i = 0; i < 10; i++) b.part(n, 'box', 'wood', '#3a2a20', [4.2, .12 + i * .25, -5.6 + i * .32], [2.4, .25, .4]);
    b.part(n, 'box', 'wood', '#2a1c14', [3, 1.8, -3.6], [.08, 1, 3.4], [-.66, 0, 0]);
    for (const [x, c] of [[-5, '#7a4a3a'], [-2.6, '#3a5a4a'], [0, '#5a3a5a']]) {
      b.part(n, 'box', 'metal', '#b8922a', [x, 2.6, -5.88], [1.1, 1.4, .06]); b.part(n, 'box', 'matte', c, [x, 2.6, -5.84], [.9, 1.2, .02]);
      b.part(n, 'sphere', 'matte', '#e8d8b8', [x, 2.75, -5.82], [.18, .22, .02]);
      for (const dx of [-.06, .06]) b.part(n, 'sphere', 'matte', '#ffe8a8', [x + dx, 2.8, -5.8], [.025, .015, .01], undefined, t => 1.2 + 1.2 * (sin(t * .7 + x) > .6));
    }
    for (const [x, z] of [[-6, -1], [-3.4, 2.2]]) { b.part(n, 'box', 'cloth', '#d8d4cc', [x, .5, z], [1.8, 1, .9]); b.part(n, 'sphere', 'cloth', '#d8d4cc', [x, 1, z], [.9, .18, .45]); }
    b.part(n, 'box', 'wood', '#2a1c14', [6.9, 1.1, 2.6], [.6, 2.2, .5]); place(b, 'clock', [6.6, 1.7, 2.6], { face: -90, scale: .35, time: t => 3 + t * .02 });
    for (const [x, z] of [[-1.6, -5.4], [1.6, -5.4], [-7.6, 2], [-7.6, -3]]) {
      b.part(n, 'cylinder', 'metal', '#8a7a4a', [x, 1, z], [.03, 2, .03]);
      for (const dx of [-.15, 0, .15]) { b.part(n, 'cylinder', 'enamel', '#f4ecd8', [x + dx, 2.08, z], [.025, .14, .025]); b.part(n, 'sphere', 'matte', '#ffb347', [x + dx, 2.2, z], [.025, .05, .025], undefined, t => 2.4 + .8 * sin(t * 17 + dx * 40 + x)); }
    }
    const ch = b.node(n, t => M([0, 4.1, 0], [0, 0, .04 * sin(t * .9)]));
    b.part(ch, 'cylinder', 'metal', '#2a2a2a', [0, .5, 0], [.01, 1, .01]); b.part(ch, 'torus', 'metal', '#8a7a4a', [0, 0, 0], [.7, .2, .7]);
    for (let i = 0; i < 8; i++) b.part(ch, 'sphere', 'matte', '#ffb347', [.7 * cos(i * PI / 4), .1, .7 * sin(i * PI / 4)], [.03, .05, .03], undefined, 2);
    for (const [x, y, z, r] of [[-7.7, 4.6, -5.7, .8], [7.7, 4.6, -5.7, -.8], [-7.7, 4.6, 5, .8]]) for (let i = 0; i < 4; i++) b.part(n, 'box', 'matte', '#c8c8c0', [x - Math.sign(r) * i * .12, y - i * .12, z], [.01, .9 - i * .15, .01], [0, 0, r + i * .3]);
    place(b, 'door', [-8, 3.6], { face: 90, width: 1.6, height: 2.8 });
    return { mood: o.mood || 'night', extent: 9, marks: { hall: [0, 1], stair: [4.2, -2.6], portraits: [-2.6, -4.6], door: [-6.8, 3.6] }, obstacles: [[-6, -1, .9, .45], [-3.4, 2.2, .9, .45], [4.2, -4, 1.2, 1.8]] };
  },
  // A small-town diner at dusk: booths, a counter with pie and coffee, blinds, a jukebox, and red curtains in the back room.
  diner(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#1a1414', wall: '#6a4a32', width: 16, depth: 12, material: 'wood', deep: true, doors: [{ side: 1, z: 3.8 }] });
    for (let i = 0; i < 16; i++) for (let j = 0; j < 10; j++) if ((i + j) % 2) b.part(n, 'box', 'enamel', '#e8e0d0', [-7.5 + i, .004, -5.5 + j], [1, .006, 1]);
    place(b, 'counter', [-2, -3], { width: 6, till: false, colour: '#8a2a2a' });
    for (let i = 0; i < 5; i++) place(b, 'stool', [-4.4 + i * 1.2, -2], { colour: '#b82a2a' });
    place(b, 'cake', [-3.6, 1.05, -3], { icing: '#7a2a3a', colour: '#d8a060' }); place(b, 'mug', [-1, 1.05, -2.8]); place(b, 'mug', [.4, 1.05, -2.8]);
    for (const z of [-1, 1.8]) { b.part(n, 'box', 'enamel', '#e8e0d0', [6.2, .75, z], [1.6, .05, .9]); for (const dz of [-.7, .7]) { b.part(n, 'box', 'lacquer', '#b82a2a', [6.2, .24, z + dz], [1.8, .48, .5]); b.part(n, 'box', 'lacquer', '#9a1e1e', [6.2, .75, z + dz * 1.35], [1.8, 1, .14]); } place(b, 'mug', [6, .78, z]); }
    for (let i = 0; i < 9; i++) b.part(n, 'box', 'paper', '#e8d8b0', [7.88, 1.2 + i * .14, 0], [.02, .05, 3.2], undefined, .9);
    b.part(n, 'box', 'lacquer', '#c8622a', [-7.4, .9, 1], [.7, 1.8, 1], undefined); b.part(n, 'cylinder', 'matte', '#ffd27a', [-7.05, 1.4, 1], [.3, .02, .3], [0, 0, PI / 2], t => 1.4 + .4 * sin(t * 3));
    for (let i = 0; i < 14; i++) b.part(n, 'box', 'cloth', i % 2 ? '#8a0a14' : '#a0141e', [1.4 + i * .45, 1.8, -5.75], [.45, 3.6, .14 + .08 * (i % 3)]);
    for (const x of [-2, 2]) place(b, 'hanging-lamp', [x, -2.8], { height: 2.5, power: 7, colour: '#4a2a1a' });
    place(b, 'door', [8, 3.8], { face: -90 });
    return { mood: o.mood || 'dusk', extent: 8, marks: { counter: [-2, -1.6], booth: [5.2, .4], curtains: [4.4, -4.6], door: [6.8, 3.8] }, obstacles: [[-2, -3, 3.1, .45], [6.2, -1, 1, .9], [6.2, 1.8, 1, .9]] };
  },
  // The town hall steps at night: columns, a big double door, a clock, lamps, cobbles: room for a mob.
  townhall(b, o) {
    const n = b.node(null, M());
    ground(b, '#4a4640', 'concrete');
    const random = rand(471);
    for (let j = 0; j < 16; j++) for (let i = 0; i < 20; i++) {
      const stone = ['#57524a', '#4e4a44', '#504e49', '#605a50'][Math.floor(random() * 4)];
      b.part(n, 'box', 'stone', stone, [-12 + i * 1.2 + (j % 2) * .6, 0, -3.8 + j * .6], [1.18, .012 + random() * .008, .58]);
    }
    // Leave a clear passage under the balcony. The top tread continues into the foyer.
    const floor = .72, hinge = b.doorHinge || (() => 0);
    b.part(n, 'box', 'stone', '#b8b0a0', [0, 5.1, -9], [16, 3.8, 4]);
    b.part(n, 'box', 'stone', '#866347', [0, 1.6, -10.9], [2.4, 3.2, .2]);
    b.part(n, 'box', 'stone', '#a8a090', [0, 7.6, -8.4], [17, 1.2, 4.6]);
    b.part(n, 'box', 'stone', '#a8a090', [0, 9, -8], [10, 1.8, .4]);
    for (let i = 0; i < 4; i++) {
      const depth = 6 + (3 - i) * .32;
      b.part(n, 'box', 'stone', '#bcb3a3', [0, .09 + i * .18, -11 + depth / 2], [12, .18, depth]);
    }
    for (const x of [-5, -3, 3, 5]) place(b, 'pillar', [x, floor, -5.9], { height: 5.68, colour: '#d8d0c0' });
    for (const side of [-1, 1]) {
      b.part(n, 'box', 'stone', '#b8b0a0', [side * 4.6, 1.6, -9], [6.8, 3.2, 4]);
      b.part(n, 'box', 'stone', '#d0c3ac', [side * 1.35, 1.96, -6.92], [.28, 2.48, .16]);
      const leaf = b.node(n, t => M([side * 1.2, floor, -6.92], [0, side * hinge(t) * 1.52, 0]));
      b.part(leaf, 'box', 'wood', '#58341f', [-side * .6, 1.24, 0], [1.2, 2.48, .09]);
      for (const y of [.56, 1.84]) {
        b.part(leaf, 'box', 'wood', '#391f15', [-side * .6, y, .05], [.97, .92, .025]);
        b.part(leaf, 'box', 'wood', '#69442c', [-side * .6, y, .07], [.88, .83, .025]);
      }
      b.part(leaf, 'sphere', 'metal', '#ba9150', [-side * 1.05, 1.13, .1], [.055, .055, .06]);
      b.lamp(n, [side * 1.35, 2.9, -3.55], [1, .76, .54], side < 0 ? 10 : 4, 6);
    }
    b.lamp(n, [0, 2.95, -8.9], [1, .58, .26], 6, 5, hinge);
    place(b, 'clock', [0, 8.9, -7.75], { scale: 1.2, time: t => 11.9 + t * .01 });
    // A balcony over the door for proclamations: stand on it with "at": [0, 3.4, -6.4].
    b.part(n, 'box', 'stone', '#c8c0b0', [0, 3.3, -6.4], [4.2, .2, 1.4]);
    b.part(n, 'box', 'stone', '#d8d0c0', [0, 3.85, -5.75], [4.2, .08, .1]); for (let i = 0; i < 13; i++) b.part(n, 'cylinder', 'stone', '#d8d0c0', [-2 + i / 3, 3.6, -5.75], [.05, .45, .05]);
    for (const x of [-7, 7]) place(b, 'streetlamp', [x, -3]);
    for (const x of [-4, -1.6, 1.6, 4]) {
      b.part(n, 'box', 'wood', '#463529', [x, 4.6, -6.95], [1, 1.52, .12]);
      for (const dx of [-.21, .21]) for (const dy of [-.33, .33])
        b.part(n, 'box', 'matte', '#ffd9a0', [x + dx, 4.6 + dy, -6.88], [.38, .61, .03], undefined, .65 + random() * .4);
      b.part(n, 'box', 'stone', '#c6bcac', [x, 3.81, -6.87], [1.16, .1, .3]);
    }
    return { mood: o.mood || 'night', extent: 12,
      marks: { steps: [0, floor, -5.35], door: [0, floor, -6.4], square: [0, 2], balcony: [0, 3.4, -6.4], foyer: [0, floor, -8.35] },
      obstacles: [[-4.6, -9, 3.4, 2], [4.6, -9, 3.4, 2], [0, -10.9, 1.2, .1]] };
  },
  // A broadcast news studio: the anchor desk, a wall of screens behind it, lights and studio cameras.
  newsroom(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#14161c', wall: '#1c2230', width: 16, depth: 12, material: 'lacquer' });
    place(b, 'screenwall', [0, 0, -5.7], { cols: 5, rows: 2, screens: o.screens || ['#2a6ad8', '#d83a3a', '#2a6ad8', '#e8a02a', '#2a6ad8'] });
    b.part(n, 'box', 'lacquer', '#1a3a7a', [0, .5, -1.6], [4.2, 1, .9]); b.part(n, 'box', 'enamel', '#e8eef8', [0, 1.02, -1.6], [4.4, .05, 1.05]);
    b.part(n, 'box', 'matte', '#3a8aff', [0, .55, -1.14], [4.2, .08, .01], undefined, 2);
    for (const x of [-1, 1]) place(b, 'chair', [x, -2.3], { colour: '#1a1a22' });
    for (const x of [-3.5, 0, 3.5]) place(b, 'spotlight', [x, 3.4, 1], { power: 36, tilt: .7 });
    place(b, 'camera', [-3, 4.5], { face: 160 }); place(b, 'camera', [3, 4.5], { face: -160 });
    return { mood: 'studio', extent: 7, marks: { anchor: [0, -2.3], left: [-1, -2.3], right: [1, -2.3], floor: [3.5, 0] }, obstacles: [[0, -1.6, 2.2, .5]] };
  },
  // A Cold War bunker: bare concrete, a big wall map with plotted tracks, consoles, a red phone and one hanging lamp.
  bunker(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#4a4a46', wall: '#6a6a64', width: 14, depth: 10, material: 'stone', height: 3.2 });
    b.part(n, 'box', 'matte', '#1e3a2a', [0, 2, -4.88], [6, 2.4, .04], undefined, .3);
    for (let i = 0; i < 6; i++) b.part(n, 'box', 'matte', '#ffcf3a', [-2.4 + i * .95, 1.4 + (i % 3) * .5, -4.85], [.08, .08, .02], undefined, 3);
    for (const x of [-4.5, -2.6, 2.6, 4.5]) place(b, 'desk', [x, -3.6], { colour: '#5a5e58' });
    for (const x of [-4.5, -2.6, 2.6, 4.5]) place(b, 'monitor', [x, .76, -3.7], { screen: '#3aff7a', glow: 1.6 });
    place(b, 'table', [0, .2], { colour: '#5a5e58' }); b.part(n, 'box', 'enamel', '#c8282a', [.3, .82, .2], [.22, .09, .16]); b.part(n, 'cylinder', 'enamel', '#c8282a', [.3, .9, .2], [.03, .22, .03], [0, 0, PI / 2]);
    place(b, 'hanging-lamp', [0, .2], { height: 2.4, power: 10 });
    for (const x of [-6.8, 6.8]) b.part(n, 'cylinder', 'metal', '#5a5e58', [x, 2.9, 0], [.12, 10, .12], [PI / 2, 0, 0]);
    return { mood: 'interior', extent: 7, marks: { table: [0, 1.2], left: [-1.4, .8], right: [1.4, .8], map: [0, -3.2] }, obstacles: [[0, .2, .8, .5]] };
  },
  // An amusement arcade: two rows of glowing cabinets down a dark carpeted hall.
  arcade(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#1a1030', wall: '#120c22', width: 14, depth: 12, material: 'cloth' });
    const cols = ['#2a2a6a', '#6a1a3a', '#1a4a3a', '#4a2a6a'], scr = ['#3affd8', '#ff3aa8', '#ffcf3a', '#7aff3a'];
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) place(b, 'arcade-cabinet', [s * 3.2, -4.5 + i * 1.6], { face: s * -90, colour: cols[(i + (s > 0)) % 4], screen: scr[(i * 3 + (s > 0)) % 4] });
    for (let i = 0; i < 4; i++) place(b, 'arcade-cabinet', [-2.4 + i * 1.6, -5.4], { colour: cols[i], screen: scr[(i + 2) % 4] });
    place(b, 'neon', [0, 3, -5.9], { colour: '#ff3aa8', width: 3 });
    for (const z of [-3, 1]) place(b, 'hanging-lamp', [0, z], { height: 2.8, power: 5, colour: '#3a2a6a' });
    return { mood: 'neon', extent: 7, marks: { aisle: [0, 0], left: [-1, 0], right: [1, 0], back: [0, -3.8] }, obstacles: [[-3.2, -.5, .4, 4.8], [3.2, -.5, .4, 4.8], [0, -5.4, 3, .4]] };
  },
  // A game-show studio: lit contestant podiums on one side, a privacy screen, the chooser's stool on the other.
  gameshow(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#2a1440', wall: '#1a0c2a', width: 18, depth: 12, material: 'lacquer' });
    b.part(n, 'cylinder', 'lacquer', '#3a1a5a', [0, .1, -1], [6, .2, 3.5]);
    for (const x of [-4.2, -3, -1.8]) { place(b, 'podium', [x, -1.2], { colour: '#e8a02a' }); b.part(n, 'box', 'matte', '#ff3aa8', [x, .8, -.92], [.7, .08, .02], undefined, 2.5); }
    b.part(n, 'box', 'cloth', '#d8c8f0', [0, 1.2, -1.2], [.15, 2.4, 2.6], undefined, .4);
    for (let i = 0; i < 12; i++) b.part(n, 'sphere', 'matte', '#fff2c8', [0, .2 + i * .19, -.1], [.035, .035, .035], undefined, 1.4);
    place(b, 'stool', [2.6, -1.2], { colour: '#e8a02a' });
    b.part(n, 'box', 'matte', '#ff3aa8', [0, 2.8, -5.85], [8, 1.2, .04], undefined, 1.5);
    for (const x of [-4, 0, 4]) place(b, 'spotlight', [x, 3.6, 1.5], { power: 34, tilt: .75 });
    return { mood: 'studio', extent: 8, marks: { left: [-3, -.4], right: [2.6, -.4], centre: [0, 1.4], host: [0, 2] }, obstacles: [[0, -1.2, .12, 1.3], [-3, -1.2, 1.6, .35]] };
  },
  // A fairway to a green: bunkers, a flag, trees down both sides and a cart path.
  golf(b, o) {
    const n = b.node(null, M());
    // One surface in rings round the hole, so the hole is a hole: green, collar, then rough to the horizon.
    const ring = (y, colour, material, ...profile) => b.part(b.node(null, M([0, y, -30])), 'lathe', material, colour, undefined, undefined, undefined, 0, profile);
    ring(0, '#527045', 'green', [.07, 0], [.5, 0], [6.2, 0]); ring(0, '#42603a', 'turf', [6.2, 0], [7.3, 0]); ring(0, '#38502c', 'grass', [7.3, 0], [30, 0], [140, 0]);
    ring(0, '#4a3a28', 'matte', [.07, 0], [.07, -.03]); ring(0, '#e8e6de', 'enamel', [.067, -.024], [.067, -.13]); ring(-.13, '#4a4a46', 'matte', [0, 0], [.067, 0]);
    place(b, 'golf-flag', [0, -30], { cup: false });
    b.part(n, 'box', 'turf', '#43623a', [0, .001, -5.6], [13.4, .01, 34.6]);
    for (const x of [-1, 1]) PROPS.swarm(b, b.node(null, M([x * 8.1, 0, -14])), { id: `rough${x}`, figure: 'tuft', layout: 'stream', speed: 0, lanes: 19, length: 60, colour: '#4a6334', members: 7600, spacing: .16, height: .11, spread: .12, variation: .5 });
    place(b, 'bunker', [-6, -26], { radius: 2.6 }); place(b, 'bunker', [5, -34], { radius: 2 });
    const r = rand(61);
    for (let i = 0; i < 18; i++) place(b, 'tree', [(i % 2 ? 1 : -1) * (11 + r() * 8), 10 - i * 4], { style: r() > .4 ? 'round' : 'pine', scale: .9 + r() * .5 });
    b.part(n, 'box', 'concrete', '#a8a296', [9.6, .004, 0], [1.6, .012, 50]);
    place(b, 'golf-cart', [9, 3]);
    // The tee, cut close with its two markers, a gallery rope and the clubhouse beyond the green.
    b.part(n, 'box', 'green', '#4d6b41', [0, .004, 7], [5, .016, 4]);
    for (const x of [-1.5, 1.5]) b.part(n, 'sphere', 'enamel', '#c8362a', [x, .05, 5.6], [.05, .05, .05]);
    place(b, 'tee', [0, .012, 6]);  // films bring their own ball, sat on this tee at y .068
    for (const x of [-7.6, 7.6]) { for (let z = 10; z > -40; z -= 4) b.part(n, 'cylinder', 'enamel', '#f4f0e8', [x, .4, z], [.025, .8, .025]); b.part(n, 'box', 'cloth', '#f4f0e8', [x, .72, -15], [.02, .02, 50]); }
    place(b, 'house', [0, -52], { width: 12, colour: '#f0ece2', roof: '#3a5a3a' });
    return { mood: o.mood || 'noon', extent: 16, marks: { tee: [0, 6], green: [0, -28], gallery: [-9, 0] }, obstacles: [[9, 3, .8, 1.4]] };
  },
  // A long straight highway through empty country: lanes, a guardrail, a sign that is no help.
  highway(b, o) {
    const n = b.node(null, M());
    ground(b, o.verge || '#a08c5c', 'sand');
    b.part(n, 'box', 'stone', '#3a3a3e', [0, .004, 0], [12, .008, 400]);
    for (let z = -200; z < 200; z += 6) b.part(n, 'box', 'matte', '#f2f0e8', [0, .01, z], [.15, .004, 3]);
    for (const x of [-5.6, 5.6]) b.part(n, 'box', 'matte', '#f2d24a', [x, .01, 0], [.15, .004, 400]);
    place(b, 'guardrail', [7, 0], { length: 120 }); place(b, 'road-sign', [8.5, -18], { face: 0 });
    const r = rand(67);
    for (let i = 0; i < 6; i++) place(b, 'mesa', [-90 + i * 36 + r() * 10, -110 - r() * 30], { radius: 8 + r() * 6, height: 6 + r() * 8, colour: ['#b8643a', '#a85a36', '#c47848'][i % 3] });
    for (let i = 0; i < 10; i++) place(b, 'rock', [(r() > .5 ? 1 : -1) * (10 + r() * 30), (r() - .5) * 120], { scale: .4 + r(), colour: '#a8845e' });
    return { mood: o.mood || 'dusk', extent: 16 };
  },
  // Move-in day: a small shared room, bunk beds, a desk, posters, and boxes everywhere.
  dorm(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#9a8a76', wall: '#d8d4c8', width: 12, depth: 10, deep: true, doors: [{ side: 1, z: 2.4 }] });
    place(b, 'bunk-bed', [-3.6, -4]); place(b, 'desk', [3, -4.3]); place(b, 'chair', [3, -3.5], { face: 180 }); place(b, 'lamp', [3.5, .77, -4.5]);
    for (const [x, c] of [[-1.5, '#e8a23a'], [0, '#3a8ac8'], [1.4, '#c83a5a']]) place(b, 'poster', [x, 2.2, -4.88], { colour: c });
    const r = rand(71);
    for (let i = 0; i < 9; i++) place(b, 'crate', [(r() - .5) * 5, (r() - .2) * 3], { scale: .5 + r() * .3, face: r() * 40 });
    place(b, 'door', [6, 2.4], { face: -90 });
    b.part(n, 'box', 'matte', '#fff4d8', [-.5, 2.3, -4.88], [1.4, 1.2, .02], undefined, 2.2);
    return { mood: 'interior', extent: 6, marks: { door: [5, 2.4], bunk: [-2, -1.8], desk: [2.4, -1.8] } };
  },
  // A fast-food kitchen behind the counter: grill, fryers, a glowing menu and trays of food.
  kitchen(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#c84a3a', wall: '#f2ece0', width: 14, depth: 10, material: 'enamel', deep: true });
    for (let i = -6; i <= 6; i++) for (let j = -4; j <= 4; j++) if ((i + j) % 2 === 0) b.part(n, 'box', 'enamel', '#f2ece0', [i, .002, j], [1, .004, 1]);
    place(b, 'grill', [-3, -4.2]); place(b, 'fryer', [-.8, -4.3]); place(b, 'fryer', [.3, -4.3]);
    place(b, 'counter', [0, 2.6], { width: 8, colour: '#c8322a' }); place(b, 'menu-board', [0, 3, -4.88], { width: 6 });
    place(b, 'counter', [4.5, -1], { width: 3, till: false, colour: '#b8bcc2', face: 90 });
    for (let i = 0; i < 4; i++) { place(b, 'burger', [4.3, 1.04, -2 + i * .6]); place(b, 'fries', [4.7, 1.04, -2 + i * .6]); }
    place(b, 'fridge', [6.4, -4.5]); place(b, 'bin', [-6, 1]);
    return { mood: 'office', extent: 8, marks: { grill: [-3, -3.1], fryer: [0, -3.2], pass: [3.6, -1], till: [0, 1.6] }, obstacles: [[0, 2.6, 4, .4], [4.5, -1, .4, 1.5]] };
  },
  // An abandoned factory after dark: pillars, broken skylights, puddles and graffiti.
  factory(b, o) {
    const n = b.node(null, M());
    ground(b, '#3a3a37', 'concrete', 80);
    b.part(n, 'box', 'stone', '#4a4640', [0, 4, -12], [30, 8, .4]);
    for (const s of [-1, 1]) b.part(n, 'box', 'stone', '#44403a', [s * 15, 4, 0], [.4, 8, 24]);
    const r = rand(73);
    for (let x = -12; x <= 12; x += 6) for (const z of [-6, 2]) place(b, 'pillar', [x, z], { height: 8, colour: '#5a564e' });
    for (let i = 0; i < 6; i++) b.part(n, 'box', 'matte', '#b8d0ff', [-12 + i * 5, 8.02, -3 + (i % 2) * 4], [2.6, .02, 2.6], undefined, i % 3 === 1 ? .4 : 2.2);
    for (let i = 0; i < 7; i++) b.part(n, 'cylinder', 'wet', '#1a1c20', [(r() - .5) * 20, .004, (r() - .5) * 14], [.6 + r() * 1.4, .006, .4 + r()]);
    for (let i = 0; i < 6; i++) b.part(n, 'box', 'paper', ['#ff3a8a', '#3affd8', '#ffd24a'][i % 3], [-12 + i * 4.5, 1.2 + r() * 1.5, -11.78], [1.5 + r() * 2, .5 + r(), .02], undefined, .4);
    for (let i = 0; i < 8; i++) place(b, 'crate', [(r() - .5) * 22, (r() - .5) * 14], { face: r() * 90, scale: .7 + r() * .5 });
    place(b, 'barrel', [6, 5]); place(b, 'ladder', [-14.6, -8], { height: 6 });
    return { mood: o.mood || 'torch', extent: 12 };
  },
  // A football pitch under floodlights: striped turf, white lines, two goals, a raised commentary box.
  // The stands are left to the play, as a swarm, so a crowd can react.
  pitch(b, o) {
    const n = b.node(null, M());
    ground(b, '#2e5a2a', 'grass', 300);
    for (let i = -6; i < 6; i++) b.part(n, 'box', 'grass', i % 2 ? '#38692e' : '#305d28', [0, .002, i * 5 + 2.5], [68, .004, 5]);
    const line = (x, z, w, d) => b.part(n, 'box', 'matte', '#f4f4ee', [x, .006, z], [w, .004, d], undefined, .3);
    line(0, -30, 68, .12); line(0, 30, 68, .12); line(-34, 0, .12, 60); line(34, 0, .12, 60); line(0, 0, 68, .12);
    for (let i = 0; i < 48; i++) { const a = i * PI / 24; b.part(n, 'box', 'matte', '#f4f4ee', [9 * cos(a), .006, 9 * sin(a)], [.12, .004, 1.2], [0, -a, 0], .3); }
    for (const s of [-1, 1]) { line(0, s * 22, 40, .12); line(-20, s * 26, .12, 8); line(20, s * 26, .12, 8); place(b, 'goal', [0, s * 30], { face: s > 0 ? 180 : 0 }); }
    place(b, 'commentary-box', [-40, 4], { face: 90 });
    for (const [x, z] of [[-44, -36], [44, -36], [-44, 36], [44, 36]]) place(b, 'floodlight', [x, z], { face: x > 0 ? -90 : 90 });
    return { mood: o.mood || 'night', extent: 30, marks: { box: [-40, 4], centre: [0, 0], goal: [0, -28], spot: [0, -19] } };
  },
  // A baking tent on a lawn: white canvas, bunting, two rows of benches with ovens behind, the judges' table at the front.
  tent(b, o) {
    const n = b.node(null, M());
    ground(b, '#4f7a34', 'grass');
    b.part(n, 'box', 'cloth', '#d8d0b8', [0, .01, 0], [16, .02, 12]);
    b.part(n, 'box', 'cloth', '#f4f2ea', [0, 2.6, -6], [16, 5.2, .1]);
    b.walls.push([-8, -6, 8, -6]);
    // Open sides and no roof, so a camera never ends up inside the canvas: poles and a valance carry the idea.
    for (const x of [-8, -4, 0, 4, 8]) for (const z of [-5.9, 5.9]) b.part(n, 'cylinder', 'enamel', '#f4f2ea', [x, 2.6, z], [.07, 5.2, .07]);
    for (const z of [-5.9, 5.9]) for (let i = 0; i < 32; i++) b.part(n, 'box', 'cloth', i % 2 ? '#f4f2ea' : '#e86a8a', [-7.75 + i * .5, 5, z], [.5, .4, .04]);
    for (let z = -4; z <= 4; z += 4) place(b, 'bunting', [0, 0, z], { width: 15, height: 4.4 });
    for (const [x, z] of [[-4, -1.2], [0, -1.2], [4, -1.2]]) { place(b, 'counter', [x, z], { width: 2.4, till: false, colour: '#8ac8e8' }); place(b, 'oven', [x - .6, z - 1.6]); place(b, 'oven', [x + .6, z - 1.6]); }
    place(b, 'table', [0, 3.6], { width: 2.4, depth: .9, colour: '#e8e0cc', material: 'wood' });
    for (const x of [-.8, .8]) place(b, 'chair', [x, 4.4], { face: 180 });
    return { mood: 'interior', extent: 9, marks: { judges: [0, 4.2], front: [0, 2] }, obstacles: [[-4, -1.2, 1.3, .45], [0, -1.2, 1.3, .45], [4, -1.2, 1.3, .45], [0, 3.6, 1.3, .55]] };
  },
  outpost(b, o) {
    ground(b, '#6a6a6e', 'sand', 300);
    const r = rand(41);
    for (let i = 0; i < 14; i++) place(b, 'rock', [(r() - .5) * 60, -8 - r() * 40], { scale: .5 + r() * 2, colour: '#5a5a5e' });
    for (let i = 0; i < 6; i++) place(b, 'mountain', [-90 + i * 36, -110], { radius: 24, height: 10 + (i % 2) * 7, colour: '#4a4a50' });
    place(b, 'turret', [-4, -2], { id: 'west' }); place(b, 'turret', [4, -2], { id: 'east' });
    place(b, 'dish', [-8, -8], { id: 'dish1' }); place(b, 'dish', [9, -10], { id: 'dish2' });
    place(b, 'dome', [0, -9], { radius: 3.4 });
    place(b, 'planet', [-20, 26, -90], { radius: 16, colour: o.planet || '#3a7ad8' });
    return { mood: 'space', extent: 14 };
  }
};

// Four walls with the camera's wall left out: floor, back, left and right, and a ceiling strip.
// `deep` runs the side walls forward past the open side, so a wide lens inside the room never sees out.
function room(b, n, { floor, wall, width, depth, height = 3.6, material = 'paper', deep = false, under, doors = [] }) {
  // The floor suits the walls: boards at home, tiles where it is washed, concrete below ground.
  ground(b, floor, under || { paper: 'boards', wood: 'boards', enamel: 'tiles', stone: 'concrete', cloth: 'carpet', lacquer: 'lacquer' }[material] || 'concrete', 60);
  if (material === 'paper') material = 'plaster';
  if (material === 'wood') material = 'boards';
  if (material === 'stone') material = 'concrete';
  b.part(n, 'box', material, wall, [0, height / 2, -depth / 2], [width, height, .2]);
  // Side walls, cut for their doors. Behind each door is a dim hall, so nobody arrives through a wall.
  for (const s of [-1, 1]) {
    let from = -depth / 2;
    const to = deep ? depth * 1.5 : depth / 2, x = s * width / 2, run = (z0, z1) => { if (z1 > z0) { b.part(n, 'box', material, wall, [x, height / 2, (z0 + z1) / 2], [.2, height, z1 - z0]); b.walls.push([x, z0, x, z1]); } };
    for (const { z, w = 1, h = 2.2, side } of doors.filter(d => d.side === s).sort((a, c) => a.z - c.z)) {
      run(from, z - w / 2 - .06); from = z + w / 2 + .06; b.part(n, 'box', material, wall, [x, (h + height) / 2 + .03, z], [.2, height - h - .06, w + .12]);
      const dim = shade(wall, .5), far = x + side * 2.6, wide = w + 1.2;
      b.part(n, 'box', material, dim, [far, 1.4, z], [.1, 2.8, wide]); for (const q of [-1, 1]) b.part(n, 'box', material, dim, [x + side * 1.35, 1.4, z + q * wide / 2], [2.5, 2.8, .1]); b.part(n, 'box', 'paper', '#1c1b1a', [x + side * 1.35, 2.82, z], [2.6, .06, wide + .1]);
    }
    run(from, to);
  }
  b.walls.push([-width / 2, -depth / 2, width / 2, -depth / 2]);
  b.part(n, 'box', 'paper', '#2a2a2a', [0, height + .05, -depth / 2 + .5], [width, .1, 1]);
}

// The reel's look, laid over a lit play: drawn lines, flat bands, an ink palette and print patterns.
// Keys go to the renderer's grade (see lit.rs Light); colours are display-space hex. `aperture` scales depth of field.
export const STYLES = {
  studio: {},
  gnome95: {},
  blueprint: { palette: 1, shade: '#0a2550', mid: '#1c4a8a', highlight: '#3f72b8', outline: 1, ink: '#f2f7ff', ruled: .5, vignette: .3 },
  paper: { cel: 3, paper: 1.1, outline: .8, ink: '#3a2618', warmth: .6, saturation: 1.2, contrast: .25 },
  iso: { cel: 3, outline: .6, ink: '#2a2e3a', saturation: 1.4, contrast: .3, vignette: .1 },
  riso: { palette: 1, shade: '#2340c8', mid: '#ff4fa3', highlight: '#f6f1e7', halftone: .65, misregister: .6, paper: .4 },
  terminal: { palette: 1, shade: '#010402', mid: '#031a0b', highlight: '#0b4f22', scanlines: .7, bloom: 1.2, outline: 1, ink: '#7dffa0', vignette: 1.2 },
  ink: { palette: .85, shade: '#24201c', mid: '#a69e8c', highlight: '#f5efe0', outline: 1, ink: '#16120f', cel: 3, paper: .6 },
  dusk: { palette: .9, shade: '#030409', mid: '#0c1020', highlight: '#2a3658', outline: 1, ink: '#9cd0ff', bloom: .8, vignette: .8 },
  notebook: { palette: .75, shade: '#22337a', mid: '#b9c3e3', highlight: '#f7f8fc', outline: .95, ink: '#1f3a9a', cel: 2, ruled: .9, paper: .35 },
  whiteboard: { palette: .6, shade: '#2a2a2a', mid: '#e4e4e2', highlight: '#ffffff', outline: 1, ink: '#151515', cel: 2, saturation: 1.6, vignette: 0 },
  infographic: { cel: 2, outline: 1, ink: '#111111', saturation: 1.6, contrast: .45, vignette: 0 },
  diorama: { tilt: 1, warmth: .6, vignette: .9, bloom: .4, contrast: .1, aperture: 2.2 }
};