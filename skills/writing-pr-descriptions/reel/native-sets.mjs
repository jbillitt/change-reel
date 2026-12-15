// Sets and lighting moods for cinematic plays. A set is static scenery plus the mood it suits;
// a mood is the light, sky and grade of one kind of film.
import { M, PROPS } from './native-cast.mjs';

const { cos, sin, PI } = Math;
const rand = seed => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909)) >>> 0) / 4294967296;
const sun = (azimuth, elevation) => {
  const a = azimuth * PI / 180, e = elevation * PI / 180;
  return [sin(a) * cos(e), sin(e), cos(a) * cos(e)];
};

// Colours are sRGB hex; key and rim colours are linear intensities.
const hex = c => c.slice(1).match(/../g).map(n => parseInt(n, 16) / 255);
export const MOODS = {
  studio: { key: sun(-40, 40), key_color: [1.25, 1.1, .95], rim: [7, 3, -4], rim_color: [.3, .45, .7], ground: '#1a1714', above: '#3a3d45',
    zenith: '#0c0d0f', horizon: '#14161a', fog: [22, 60], studio: .7, sky_reflect: .2, bloom: .5, warmth: .25, contrast: .25, saturation: 1.05, vignette: .75, grain: .035 },
  golden: { sunAt: [200, 13], key_color: [2.3, 1.45, .78], rim: [-6, 2, 5], rim_color: [.35, .3, .3], ground: '#6a4428', above: '#8aa0c0',
    zenith: '#3d5f8f', horizon: '#f2b47a', fog: [30, 120], sun: 1, studio: .15, sky_reflect: .8, bloom: .7, warmth: .65, contrast: .3, saturation: 1.12, vignette: .6, grain: .04 },
  noon: { sunAt: [35, 62], key_color: [2.5, 2.2, 1.8], rim: [-6, 2, -5], rim_color: [.3, .3, .32], ground: '#8a6a48', above: '#a0bcd8',
    zenith: '#3f7fc8', horizon: '#e6ddc8', fog: [45, 170], sun: .5, studio: .15, sky_reflect: .7, bloom: .35, warmth: .55, contrast: .38, saturation: .92, vignette: .55, grain: .05 },
  night: { key: [.4, .7, -.5], key_color: [.4, .5, .85], rim: [-5, 3, -4], rim_color: [.2, .3, .6], ground: '#0a0d16', above: '#1c2648',
    zenith: '#04060d', horizon: '#18203a', fog: [18, 70], stars: 1, studio: .08, sky_reflect: .7, bloom: .9, warmth: .25, contrast: .3, saturation: 1.05, vignette: .8, grain: .05 },
  noir: { key: [.85, .35, .35], key_color: [2.1, 2, 1.85], rim: [-6, 2, -3], rim_color: [.45, .5, .55], ground: '#050505', above: '#202022',
    zenith: '#040405', horizon: '#141518', fog: [12, 40], studio: .1, sky_reflect: .5, bloom: .6, warmth: 0, contrast: .6, saturation: .06, vignette: 1.05, grain: .09 },
  space: { key: [.9, .25, .35], key_color: [2.8, 2.6, 2.4], rim: [-6, -1, -4], rim_color: [.2, .35, .9], ground: '#000000', above: '#0a0c16',
    zenith: '#000003', horizon: '#03040b', fog: [300, 600], stars: 1.4, sun: .9, studio: .12, sky_reflect: .3, bloom: .8, warmth: .15, contrast: .3, saturation: 1.1, vignette: .7, grain: .03 },
  office: { key: [-.25, .93, .3], key_color: [1.05, 1.1, 1.05], rim: [6, 3, -4], rim_color: [.3, .32, .3], ground: '#5a5a52', above: '#cfd3cb',
    zenith: '#dfe6ea', horizon: '#f2f2ec', fog: [40, 90], studio: .5, sky_reflect: .4, bloom: .2, warmth: -.2, contrast: .08, saturation: .88, vignette: .3, grain: .045 },
  dusk: { sunAt: [150, 4], key_color: [1.7, .85, .65], rim: [-5, 3, -4], rim_color: [.3, .3, .55], ground: '#2a1e2a', above: '#6a6890',
    zenith: '#26305a', horizon: '#e88a6a', fog: [25, 90], sun: .8, studio: .1, sky_reflect: .8, bloom: .7, warmth: .3, contrast: .3, saturation: 1.15, vignette: .7, grain: .04 },
  torch: { key: [.3, .8, -.5], key_color: [.32, .45, .62], rim: [-5, 3, -4], rim_color: [.2, .32, .5], ground: '#120c08', above: '#283648',
    zenith: '#07111e', horizon: '#26394f', fog: [20, 75], stars: .6, studio: .08, sky_reflect: .6, bloom: .9, warmth: .35, contrast: .35, saturation: 1.1, vignette: .8, grain: .045 },
  interior: { key: [-.6, .5, .6], key_color: [2, 1.6, 1.12], rim: [6, 3, -3], rim_color: [.3, .28, .25], ground: '#3a2416', above: '#8a7058',
    zenith: '#c8b090', horizon: '#e8d0a8', fog: [30, 70], studio: .3, sky_reflect: .3, bloom: .45, warmth: .45, contrast: .3, saturation: 1, vignette: .7, grain: .05 },
  heist: { key: [-.3, .8, .5], key_color: [.55, .75, .95], rim: [6, 2, -4], rim_color: [.25, .6, .7], ground: '#06090c', above: '#1a2a34',
    zenith: '#05080b', horizon: '#0d1418', fog: [15, 45], studio: .3, sky_reflect: .3, bloom: .8, warmth: -.1, contrast: .45, saturation: 1.05, vignette: .9, grain: .05 }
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
  return PROPS[kind](b, n, { id: `${kind}${x}${z}`, hinge: () => 0, spin: () => 0, flame: () => 0, on: () => 1, time: t => t, ...opts });
}
const ground = (b, color, material = 'matte', size = 240) => b.part(b.node(null, M()), 'box', material, color, [0, -.05, 0], [size, .1, size]);

export const SETS = {
  stage(b, o) {
    ground(b, o.floor || '#121418', 'lacquer', 160);
    return { mood: 'studio', extent: 12 };
  },
  office(b, o) {
    const n = b.node(null, M());
    ground(b, '#6c6f72', 'cloth', 60);
    b.part(n, 'box', 'paper', '#dcd6c8', [0, 2, -6], [28, 4.2, .2]);
    b.part(n, 'box', 'paper', '#d2ccbd', [-9, 2, 2], [.2, 4.2, 16]);
    b.part(n, 'box', 'wood', '#5a4a3a', [0, .08, -5.88], [28, .16, .05]);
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
    return { mood: 'office', extent: 12, aspect: 16 / 9 };
  },
  desert(b, o) {
    ground(b, '#d8a66a', 'stone');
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
    ground(b, '#b09a58', 'cloth');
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
    for (let i = 0; i < 4; i++) b.part(n, 'box', 'matte', '#dff2ff', [0, 5.9, -3 + i * 3], [6, .05, .3], undefined, 2.2);
    return { mood: 'heist', extent: 10 };
  },
  castle(b, o) {
    ground(b, '#5a6a3a', 'cloth');
    const n = b.node(null, M());
    b.part(n, 'box', 'stone', '#8a8478', [0, .05, -6], [22, .12, 14]);
    for (const x of [-10, 10]) place(b, 'tower', [x, -12], { radius: 2, height: 10 });
    place(b, 'tower', [0, -16], { radius: 2.6, height: 15, roof: '#2a3a6a' });
    for (const x of [-5, 5]) place(b, 'wall', [x, -12], { width: 8, height: 6 });
    for (const x of [-4, 4]) place(b, 'flag', [x, -10.5], { colour: x < 0 ? '#b8322c' : '#2a5aa8' });
    for (let i = 0; i < 5; i++) place(b, 'mountain', [-90 + i * 45, -90], { radius: 28, height: 22 + (i % 2) * 10, snow: true, colour: '#5a6070' });
    const r = rand(3);
    for (let i = 0; i < 12; i++) place(b, 'tree', [(r() > .5 ? 1 : -1) * (14 + r() * 20), -5 - r() * 25], { style: 'pine', scale: .8 + r() * .6 });
    return { mood: 'torch', extent: 16 };
  },
  courtroom(b, o) {
    const n = b.node(null, M());
    ground(b, '#6a4a30', 'wood', 40);
    b.part(n, 'box', 'wood', '#5a3a24', [0, 3, -5], [18, 6, .3]);
    for (const s of [1, -1]) b.part(n, 'box', 'wood', '#5e3e28', [s * 8, 3, 1], [.3, 6, 14]);
    for (const x of [-5.5, 5.5]) { b.part(n, 'box', 'matte', '#fff4d8', [x, 3.4, -4.83], [1.6, 3.2, .04], undefined, 2.2); b.part(n, 'box', 'wood', '#3a2418', [x, 3.4, -4.8], [.08, 3.2, .05]); }
    place(b, 'judge-bench', [0, -3.6]);
    place(b, 'flag', [-2.8, -4.3], { colour: '#2a4a8a' }); place(b, 'flag', [2.8, -4.3], { colour: '#8a2a2a' });
    place(b, 'podium', [-3.2, 0], { face: 180 });
    b.part(n, 'box', 'wood', '#5a3a24', [3.6, .55, -1.6], [1.3, 1.1, 1]);
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) place(b, 'bench', [s * 3.6, 3 + i * 1.5], { width: 4.4, face: 180 });
    return { mood: 'interior', extent: 10 };
  },
  city(b, o) {
    ground(b, '#3a3c40', 'stone');
    const r = rand(17);
    for (let i = -4; i <= 4; i++) for (let j = -5; j <= 1; j++) {
      if (Math.abs(i) < 1 && j > -2) continue;
      place(b, 'building', [i * 9, j * 9 - 4], { id: `c${i}${j}`, width: 6 + r() * 1.5, depth: 6, height: 6 + r() * 22, colour: ['#5a5e66', '#6a625a', '#4a5058', '#7a7066'][(i + j + 9) % 4], lit: .5 });
    }
    for (let k = -3; k <= 3; k++) place(b, 'streetlamp', [-3.6, k * 8], { face: 90 });
    return { mood: 'dusk', extent: 30 };
  },
  meadow(b, o) {
    ground(b, '#5e8a3a', 'cloth');
    const r = rand(23);
    for (let i = 0; i < 14; i++) place(b, 'tree', [(r() - .5) * 60, -10 - r() * 40], { style: r() > .5 ? 'round' : 'pine', scale: .8 + r() * .5 });
    for (let i = 0; i < 4; i++) place(b, 'mountain', [-80 + i * 55, -100], { radius: 30, height: 14 + (i % 2) * 8, colour: '#6a8a7a' });
    for (let i = 0; i < 4; i++) place(b, 'cloud', [-30 + i * 22, 14 + i % 2 * 3, -50], { scale: 3 });
    return { mood: 'golden', extent: 18 };
  }
};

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