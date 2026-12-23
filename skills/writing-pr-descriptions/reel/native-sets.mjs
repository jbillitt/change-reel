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

// The ground floor of a street building: a lit window with something in it, a door, an awning and a sign. `side` is the
// side of the street it stands on.
const SHOPS = [['#7a2f2a', '#ffd9a0'], ['#2f4f45', '#ffe6bd'], ['#2e3f5c', '#ffcf90'], ['#5c4a2c', '#fff0d0'], ['#4a2f4a', '#ffd0b0']];
function shopfront(b, [x, z], side, length, pick) {
  const n = b.node(null, M([x, 0, z], [0, -side * PI / 2, 0])), [paint, light] = SHOPS[pick % SHOPS.length], shut = pick % 4 === 3, w = length / 2;
  b.part(n, 'box', 'stone', '#3c3936', [0, 1.6, .03], [length, 3.2, .1]);
  for (const [at, wide] of [[-w * .42, w * .95], [w * .72, w * .4]]) {
    b.part(n, 'box', 'lacquer', paint, [at, 1.5, .09], [wide + .16, 2.2, .06]);
    b.part(n, 'box', 'matte', shut ? '#20242a' : light, [at, 1.55, .125], [wide, 1.9, .03], undefined, shut ? 0 : .26);
    if (!shut) for (let i = 0; i < 4; i++) b.part(n, 'box', 'matte', shadeOf(paint, i), [at + (i - 1.5) * wide * .23, .78 + (i % 2) * .1, .15], [wide * .15, .36 + (i % 3) * .16, .03]);
  }
  b.part(n, 'box', 'lacquer', paint, [w * .28, 1.18, .1], [.95, 2.36, .08]); b.part(n, 'box', 'matte', shut ? '#20242a' : light, [w * .28, 1.45, .145], [.62, 1.4, .02], undefined, shut ? 0 : .18); b.part(n, 'sphere', 'metal', '#c8a050', [w * .28 + .36, 1.08, .17], [.035, .035, .035]);
  b.part(n, 'box', 'lacquer', paint, [0, 2.9, .14], [length * .96, .5, .1]); b.part(n, 'box', 'matte', '#f2e6cc', [-w * .2, 2.9, .195], [length * .34, .14, .02], undefined, shut ? 0 : .2);
  if (pick % 2) for (let i = 0; i < 8; i++) b.part(n, 'box', 'cloth', i % 2 ? '#e8e0d0' : paint, [-w * .42 + (i - 3.5) * w * .13, 2.5, .62], [w * .13, .03, 1.05], [.38, 0, 0]);
}
const shadeOf = (c, i) => ['#c8a878', c, '#8a9a8a', '#d8c8b0'][i];
export const SETS = {
  stage(b, o) {
    ground(b, o.floor || '#121418', 'lacquer', 160);
    return { mood: 'studio', extent: 12 };
  },
  // A night-shift depot: pallet racks, a conveyor along the back, roller doors and painted lanes.
  depot(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: o.floor || '#5c6064', under: 'concrete', wall: '#a8b2b6', width: 22, depth: 14, height: 6.4, material: 'concrete', deep: true, ceiling: '#6a7278', trim: '#d8a02a',
      front: [['gate', -6, { w: 3.6, h: 3.6 }], ['gate', 0, { w: 3.6, h: 3.6 }], ['gate', 6, { w: 3.6, h: 3.6 }], ['sign', -9, { colour: '#2ad07a' }], ['door', -9, { colour: '#4a5a6a' }], ['clock', 3, { y: 4.4, scale: .6 }]], left: [['board', 1, { w: 2.4 }]], right: [['window', 0, { w: 4, h: 1.2, y: 3.6, bars: 4, trim: '#4a5058', pane: '#ffe4b0' }]] });
    const r = rand(89), box = ['#b8864e', '#a87842', '#c89a62', '#8a9aa8', '#d8d2c4'];
    for (const [x, z, face] of [[-8, -6.3, 0], [-4.8, -6.3, 0], [4.8, -6.3, 0], [8, -6.3, 0], [-10.2, -2, 90], [10.2, -2, -90]]) {
      const k = b.node(n, M([x, 0, z], [0, face * PI / 180, 0]));
      for (const sx of [-1.5, 1.5]) for (const sz of [-.4, .4]) b.part(k, 'box', 'metal', '#2a5a9a', [sx, 2.3, sz], [.09, 4.6, .09]);
      for (let l = 0; l < 3; l++) { const y = l ? .1 + l * 1.5 : .12; for (const sz of [-.4, .4]) b.part(k, 'box', 'metal', '#e07a2a', [0, y, sz], [3, .12, .06]); b.part(k, 'box', 'wood', '#a88a5e', [0, y + .07, 0], [2.9, .04, .9]);
        for (let i = 0; i < 4; i++) { const h = .4 + r() * .65; if (r() > .14) b.part(k, 'box', 'paper', box[Math.floor(r() * 5)], [-1.08 + i * .72, y + .09 + h / 2, (r() - .5) * .14], [.56 + r() * .1, h, .66], [0, (r() - .5) * .14, 0]); } }
    }
    // The belt, its rollers turning under the parcels that ride it.
    b.part(n, 'box', 'metal', '#4a5058', [0, .62, -4.2], [18, .16, .9]); b.part(n, 'box', 'lacquer', '#1c1e22', [0, .71, -4.2], [18, .02, .74]);
    for (let x = -8.4; x <= 8.4; x += 2.1) for (const z of [-4.5, -3.9]) b.part(n, 'box', 'metal', '#3a4048', [x, .3, z], [.07, .6, .07]);
    for (let i = 0; i < 9; i++) { const h = .22 + r() * .22; b.part(b.node(n, t => M([((i * 2 + t * .5 + 9) % 18) - 9, .72 + h / 2, -4.2])), 'box', 'paper', box[i % 5], [0, 0, 0], [.4 + .15 * (i % 3), h, .42]); }
    for (const x of [-2.6, 2.6]) b.part(n, 'box', 'matte', '#e8c23a', [x, .006, 2], [.1, .008, 9]); for (const z of [-2.6, 6.4]) b.part(n, 'box', 'matte', '#e8c23a', [0, .006, z], [5.3, .008, .1]);
    for (const x of [-6, 0, 6]) for (const z of [-2, 4]) { b.part(n, 'box', 'matte', '#eef6ff', [x, 6.1, z], [2.6, .06, .3], undefined, 2.4); b.lamp(n, [x, 5.6, z], [1.9, 2, 2.1], 20, 9); }
    for (const [x, z] of [[-7.4, 3.4], [7.6, 3.8]]) { b.part(n, 'box', 'wood', '#a88a5e', [x, .08, z], [1.2, .16, 1.1]); for (let i = 0; i < 6; i++) b.part(n, 'box', 'paper', box[i % 5], [x - .28 + (i % 2) * .56, .36 + Math.floor(i / 4) * .42, z - .26 + (Math.floor(i / 2) % 2) * .52], [.5, .4, .48]); }
    return { mood: o.mood || 'interior', extent: 11, marks: { queue: [0, 1], lanes: [0, 2], counter: [0, -.4] }, obstacles: [[0, -4.2, 9, .5]],
      extras: [{ id: 'sorter1', kind: 'worker', at: [-5.6, -3.4], face: 180, busy: ['type', 'type', 'nod'] }, { id: 'sorter2', kind: 'worker', at: [5.8, -3.4], face: 180, busy: ['type', 'type', 'think'] }, { id: 'stock1', kind: 'mover', at: [-7.4, 1.8], face: 20, with: 'stock2' }, { id: 'stock2', kind: 'worker', at: [-6.3, 2.2], face: -80, hold: 'clipboard', with: 'stock1' }, { id: 'loader', kind: 'mover', at: [8.6, -4.6], face: 0, route: [[8.8, 5.6]] }] };
  },
  office(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#6c6f72', wall: '#dcd6c8', width: 18, depth: 12, height: 4.2, under: 'carpet', deep: true, trim: '#5a4a3a',
      front: [['door', 0, { double: true, colour: '#8a9aa0', trim: '#5a4a3a' }], ['sign', 0], ['board', 3.6], ['window', -4.6, { w: 3 }], ['window', 7, { w: 2 }], ['clock', 1.9]],
      left: [['picture', -4, { w: 1.2, h: .8, colour: '#c87a4a' }]], right: [['window', -3, { w: 2.6 }], ['window', 1, { w: 2.6 }], ['radiator', -3], ['radiator', 1], ['picture', 4, { w: 1, h: .8 }]] });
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
      obstacles: desks.map(([x, z]) => [x, z + .35, 1, .85]),
      extras: [...desks.filter((_, i) => i !== 1).slice(0, 4).map(([x, z], i) => ({ id: `typist${i}`, at: [x, z + .75], face: 180, sitting: true, busy: ['type', 'type', 'think', 'nod'] })),
        { id: 'chat1', at: [-7.4, -1.5], face: 10, hold: 'mug', with: 'chat2' }, { id: 'chat2', at: [-7.2, -.3], face: 190, with: 'chat1' }, { id: 'errand', at: [7.8, -4.2], face: 0, hold: 'clipboard', route: [[7.6, 4.6]] }] };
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
      // The rest of the town: a street of plank fronts taller than the sheds behind them, boardwalks, a water tower.
      const n = b.node(null, M());
      for (const [x, z, w, h, c, trim] of [[-13.2, -11, 5.4, 4.6, '#9a6a44', '#d8c8a0'], [0, -19, 7.4, 5.6, '#8a4a3a', '#e8d8b0'], [13.4, -11.5, 5.8, 4.9, '#7a7a62', '#d8d0b8']]) {
        b.part(n, 'box', 'wood', c, [x, h / 2, z], [w, h, .3]); b.part(n, 'box', 'wood', c, [x, h * .36, z - 2.2], [w - .4, h * .72, 4]); b.part(n, 'box', 'wood', trim, [x, h - .1, z + .1], [w + .3, .22, .4]);
        b.part(n, 'box', 'wood', trim, [x, h - 1, z + .18], [w * .62, .7, .08]); b.part(n, 'box', 'matte', '#3a2a1e', [x, h - 1, z + .23], [w * .5, .2, .02]);
        for (const q of [-1, 1]) { b.part(n, 'box', 'lacquer', '#2a2420', [x + q * w * .3, 1.7, z + .17], [w * .2, 1.1, .04]); b.part(n, 'box', 'wood', trim, [x + q * w * .3, 1.12, z + .2], [w * .24, .08, .12]); b.part(n, 'cylinder', 'wood', '#6a4a30', [x + q * (w / 2 - .15), 1.35, z + 1.7], [.07, 2.7, .07]); }
        b.part(n, 'box', 'matte', '#1c1612', [x, 1.1, z + .17], [1.1, 2.2, .04]); for (const q of [-1, 1]) b.part(n, 'box', 'wood', trim, [x + q * .27, 1.25, z + .22], [.5, .9, .05], [0, q * .3, 0]);
        b.part(n, 'box', 'wood', '#6a4a30', [x, 2.75, z + .95], [w, .1, 1.8], [.1, 0, 0]); b.part(n, 'box', 'wood', '#7a5a3a', [x, .1, z + .95], [w, .2, 1.8]);
      }
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.part(n, 'cylinder', 'wood', '#5a4028', [9.6 + x * .9, 2.2, -15 + z * .9], [.1, 4.4, .1]);
      b.part(n, 'cylinder', 'wood', '#7a5434', [9.6, 5.3, -15], [1.35, 1.9, 1.35]); b.part(n, 'lathe', 'wood', '#5a3a26', [9.6, 6.25, -15], undefined, undefined, 0, [[1.5, 0], [.05, .9]]);
      // Across the way: a corral with a horse trough, a wagon at rest, and the hills going on behind.
      for (let i = 0; i < 9; i++) { b.part(n, 'cylinder', 'wood', '#6a4a30', [-8 + i * 2, .65, 26], [.07, 1.3, .07]); if (i < 8) for (const y of [.5, 1.05]) b.part(n, 'box', 'wood', '#7a5a3a', [-7 + i * 2, y, 26], [2, .1, .05], [0, 0, (i % 2 ? 1 : -1) * .015]); }
      b.part(n, 'box', 'wood', '#6a4a30', [-4, .35, 24.9], [2.2, .5, .7]); b.part(n, 'box', 'wet', '#4a6a70', [-4, .58, 24.9], [2, .05, .5]);
      b.part(n, 'box', 'wood', '#8a5a34', [10, 1.05, 23], [3.4, .5, 1.5]); b.part(n, 'cylinder', 'cloth', '#e8dcc0', [10, 1.5, 23], [.95, 3.2, .8], [0, 0, PI / 2]);
      for (const x of [-1.1, 1.1]) for (const z of [-.85, .85]) { b.part(n, 'torus', 'wood', '#5a3a24', [10 + x, .55, 23 + z], [.55, .9, .55], [PI / 2, 0, 0]); for (let k = 0; k < 4; k++) b.part(n, 'box', 'wood', '#6a4a30', [10 + x, .55, 23 + z], [.05, 1.05, .04], [0, 0, k * PI / 4]); }
      for (let i = 0; i < 5; i++) place(b, 'mesa', [-64 + i * 31 + r() * 9, 74 + r() * 24], { radius: 7 + r() * 6, height: 6 + r() * 7, colour: ['#b8643a', '#a85a36', '#c47848'][i % 3] });
      for (const x of [-10.4, 10.2]) { for (const q of [-1, 1]) b.part(n, 'cylinder', 'wood', '#5a4028', [x + q, .5, -6.6], [.06, 1, .06]); b.part(n, 'cylinder', 'wood', '#5a4028', [x, .92, -6.6], [.05, 2.3, .05], [0, 0, PI / 2]); }
    }
    return { mood: 'noon', extent: 18, extras: o.town === false ? [] : [{ id: 'folk1', kind: 'cowboy', at: [-10.8, -8], face: 60, with: 'folk2' }, { id: 'folk2', at: [-9.6, -7.6], face: -110, costume: 'dress', with: 'folk1' }, { id: 'folk3', kind: 'cowboy', at: [1.9, -16.9], face: 0, busy: ['think', 'nod'] },
      { id: 'folk4', at: [-1.9, -17], face: 20, busy: ['nod', 'think'] }, { id: 'folk5', kind: 'cowboy', at: [11.4, -8.6], face: -60, busy: ['think', 'sweep'] }, { id: 'folk6', at: [4.5, -13.5], face: -90, route: [[-6, -13.2]] }] };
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
    return { mood: o.mood || 'noir', extent: 14, extras: [{ id: 'walk1', at: [4.9, -18], face: 0, coat: true, route: [[5, 6]] }, { id: 'walk2', at: [-5.1, 5], face: 180, coat: true, route: [[-5, -20]] }, { id: 'smoke1', at: [5.8, -7], face: -100, coat: true, with: 'smoke2' }, { id: 'smoke2', at: [5.2, -8], face: 30, with: 'smoke1' }, { id: 'walk3', at: [-5.6, -12], face: 0, route: [[-5.5, 2]] }] };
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
    b.part(n, 'box', 'concrete', '#6a747e', [0, 3, -5], [20, 6, .3]);
    // Steel ribs and riveted plates either side of whatever stands in the middle.
    for (const x of [-6.6, -4.6, -2.6, 2.6, 4.6, 6.6]) { b.part(n, 'box', 'enamel', '#4a535c', [x, 3, -4.8], [.24, 6, .16]); for (let y = .4; y < 6; y += .55) b.part(n, 'sphere', 'metal', '#a8b0b8', [x, y, -4.71], [.03, .03, .02]); }
    for (const y of [1.6, 4.2]) b.part(n, 'box', 'enamel', '#4a535c', [0, y, -4.82], [14, .16, .1]);
    for (const s of [1, -1]) {
      b.part(n, 'box', 'concrete', '#5a636c', [s * 7, 3, 1], [.3, 6, 14]);
      for (let r = 0; r < 6; r++) for (let c = 0; c < 9; c++) b.part(n, 'box', 'metal', (r + c) % 3 ? '#8a9098' : '#a8aeb6', [s * 6.82, .7 + r * .7, -4 + c * .95], [.06, .6, .85]);
    }
    const far = b.wild([2, 1, 7.9], M([0, 0, 7.9], [0, PI, 0]));
    b.part(far, 'box', 'concrete', '#5a636c', [0, 3, -.15], [14.3, 6, .3]);
    for (const s of [1, -1]) for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) b.part(far, 'box', 'metal', (r + c) % 3 ? '#8a9098' : '#a8aeb6', [s * (2.6 + c * .95), .7 + r * .7, .03], [.85, .6, .06]);
    WALL.gate(b, far, 0, { w: 2.6, h: 2.8, colour: '#6a727a' }); WALL.sign(b, far, 0, { y: 3.5, colour: '#e8322a' });
    const over = b.wild([1, 1, 6]); b.part(over, 'box', 'concrete', '#4a525a', [0, 6.08, 2], [14.3, .16, 16]);
    for (const x of [-4.6, 4.6]) { b.part(over, 'cylinder', 'metal', '#8a9098', [x, 5.6, 2], [.22, 15, .22], [PI / 2, 0, 0]); for (let z = -4; z < 9; z += 3) b.part(over, 'box', 'metal', '#5a626a', [x, 5.82, z], [.6, .5, .08]); }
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
    // The courtyard closes behind the camera: a gatehouse, side walls, a well, a cart's worth of barrels and hay.
    for (const x of [-15, 15]) { place(b, 'wall', [x, 1], { width: 26, height: 6, face: 90 }); place(b, 'tower', [x, 14], { radius: 2, height: 10 }); }
    const gate = b.wild([2, 1, 13.4], M([0, 0, 14], [0, PI, 0]));
    for (const s of [-1, 1]) { b.part(gate, 'box', 'stone', '#8a8478', [s * 8.2, 3, 0], [12.4, 6, .6]); PROPS.tower(b, b.node(gate, M([s * 2.8, 0, 0])), { radius: 1.1, height: 8 }); PROPS.flag(b, b.node(gate, M([s * 6, 0, 1.2])), { id: `gate${s}`, time: t => t, colour: s < 0 ? '#b8322c' : '#2a5aa8' }); }
    b.part(gate, 'box', 'stone', '#8a8478', [0, 5, 0], [4, 2.4, .8]); b.part(gate, 'box', 'wood', '#4a3222', [0, 1.9, -.1], [3.6, 3.8, .16]); for (let i = -3; i <= 3; i++) b.part(gate, 'box', 'metal', '#3a3a3a', [i * .5, 1.9, .02], [.06, 3.8, .06]); for (const y of [.7, 1.9, 3.1]) b.part(gate, 'box', 'metal', '#3a3a3a', [0, y, .04], [3.6, .1, .06]);
    b.part(n, 'cylinder', 'stone', '#7a7468', [8.5, .45, 5], [.9, .9, .9]); b.part(n, 'cylinder', 'matte', '#0c1014', [8.5, .91, 5], [.72, .02, .72]); for (const x of [-.8, .8]) b.part(n, 'box', 'wood', '#5a4028', [8.5 + x, 1.4, 5], [.1, 1.4, .1]); b.part(n, 'box', 'wood', '#6a4a30', [8.5, 2.2, 5], [2.2, .1, 1.3]);
    for (const [x, z] of [[-9.6, 6], [-8.8, 6.5], [-9.4, 7.1]]) place(b, 'barrel', [x, z]); place(b, 'hay', [-10.5, 9], { face: 20 }); place(b, 'hay', [9.6, 9.4], { face: -35 });
    for (const [x, z] of [[-7.4, -11.4], [7.4, -11.4], [-6, 12.6], [6, 12.6]]) { b.part(n, 'sphere', 'matte', '#ffb347', [x, 2.7, z], [.12, .2, .12], undefined, t => 3 + .6 * Math.sin(t * 21 + x)); b.lamp(n, [x, 2.8, z + (z < 0 ? .5 : -.5)], [2.2, 1.2, .45], 12, 9, t => .88 + .12 * Math.sin(t * 21 + x)); }
    // Two standing torches in front of the playing area: the torch mood's moon is behind the cast.
    for (const x of [-3.4, 3.4]) {
      b.part(n, 'cylinder', 'wood', '#4a3222', [x, 1.1, 2.2], [.07, 2.2, .07]);
      b.part(n, 'sphere', 'matte', '#ffb347', [x, 2.32, 2.2], [.13, .2, .13], undefined, t => 3 + .6 * Math.sin(t * 23 + x));
      b.lamp(n, [x, 2.4, 2.2], [2.2, 1.2, .45], 14, 11, t => .88 + .12 * Math.sin(t * 23 + x));
    }
    for (let i = 0; i < 5; i++) place(b, 'mountain', [-90 + i * 45, -90], { radius: 28, height: 22 + (i % 2) * 10, snow: true, colour: '#5a6070' });
    const r = rand(3);
    for (let i = 0; i < 12; i++) place(b, 'tree', [(r() > .5 ? 1 : -1) * (14 + r() * 20), -5 - r() * 25], { style: 'pine', scale: .8 + r() * .6 });
    return { mood: 'torch', extent: 16, extras: [{ id: 'guard1', kind: 'knight', at: [-3, -9.6], face: 0, busy: ['nod', 'think'] }, { id: 'guard2', kind: 'knight', at: [3, -9.6], face: 0, busy: ['nod', 'think'] },
      { id: 'court1', at: [-6.4, -4], face: 70, outfit: '#6a2a3a', robe: true, with: 'court2' }, { id: 'court2', at: [-5.3, -3.6], face: -110, outfit: '#2a4a5a', robe: true, with: 'court1' }, { id: 'court3', at: [6, -4.4], face: -40, outfit: '#5a4a2a', robe: true, with: 'court4' }, { id: 'court4', at: [6.4, -3.3], face: -160, outfit: '#3a5a3a', robe: true, with: 'court3' }, { id: 'page', at: [-8.5, -7.5], face: 90, route: [[8.5, -7.8]] }] };
  },
  courtroom(b, o) {
    const n = b.node(null, M());
    ground(b, '#6a4a30', 'boards', 40);
    b.part(n, 'box', 'boards', '#5a3a24', [0, 3, -5], [18, 6, .3]);
    for (const s of [1, -1]) b.part(n, 'box', 'boards', '#5e3e28', [s * 8, 3, 1], [.3, 6, 14]);
    for (const x of [-5.5, 5.5]) { b.part(n, 'box', 'matte', '#fff4d8', [x, 3.4, -4.83], [1.6, 3.2, .04], undefined, 2.2); b.part(n, 'box', 'wood', '#3a2418', [x, 3.4, -4.8], [.08, 3.2, .05]); }
    const tall = { w: 1.5, h: 3, y: 3.2, pane: '#fff4d8', glow: 1.6, trim: '#3a2418' }, far = b.wild([2, 1, 7.9], M([0, 0, 7.9], [0, PI, 0])), over = b.wild([1, 1, 6]);
    b.part(far, 'box', 'boards', '#5a3a24', [0, 3, -.15], [16.2, 6, .3]);
    hang(b, far, [['door', 0, { double: true, width: 1.1, height: 2.6, colour: '#4a2a18', trim: '#2a1a10' }], ['clock', 0, { y: 3.6, scale: .6 }], ['window', -5, tall], ['window', 5, tall]]);
    for (const s of [1, -1]) hang(b, b.node(n, M([s * 7.84, 0, 0], [0, -s * PI / 2, 0])), [['window', -2 * s, tall], ['window', 2 * -s - 3 * s, tall], ['sconce', .4 * -s, { y: 2.4 }]]);
    b.part(over, 'box', 'plaster', '#e0d6c4', [0, 6.1, 2], [16.2, .2, 14.4]); for (let z = -4; z < 9; z += 2.4) b.part(over, 'box', 'wood', '#4a2e1c', [0, 5.86, z], [16, .3, .26]);
    place(b, 'judge-bench', [0, -3.6]);
    place(b, 'flag', [-2.8, -4.3], { colour: '#2a4a8a' }); place(b, 'flag', [2.8, -4.3], { colour: '#8a2a2a' });
    place(b, 'podium', [-3.2, 0], { face: 180 });
    b.part(n, 'box', 'wood', '#5a3a24', [3.6, .55, -1.6], [1.3, 1.1, 1]);
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) place(b, 'bench', [s * 3.6, 3 + i * 1.5], { width: 4.4, face: 180 });
    return { mood: 'interior', extent: 10,
      marks: { counsel: [-1.4, .3], witness: [1.35, -.8], floor: [0, 1.5] },
      obstacles: [[0, -3.6, 2.2, .6], [-3.2, 0, .6, .5], [3.6, -1.6, .65, .5], [-3.6, 4.5, 2.2, 1.8], [3.6, 4.5, 2.2, 1.8]],
      extras: [{ id: 'bailiff', at: [-6.6, -2.6], face: 60, outfit: '#2a3448', costume: 'shirt', busy: ['nod', 'think'] }, { id: 'clerk1', at: [5.8, -3.4], face: -70, hold: 'clipboard', busy: ['type', 'nod', 'think'] },
        ...[[-5, 3], [-3.8, 3], [-2.6, 4.5], [-4.4, 4.5], [2.6, 3], [3.8, 3], [5, 4.5], [3.2, 4.5], [-3.4, 6], [4.2, 6]].map(([x, z], i) => ({ id: `gallery${i}`, at: [x, z], face: 180, sitting: true, busy: ['nod', 'shake-head', 'think', 'sceptical'] }))] };
  },
  city(b, o) {
    ground(b, '#3a3c40', 'asphalt');
    const r = rand(17);
    for (let i = -4; i <= 4; i++) for (let j = -5; j <= 1; j++) {
      if (Math.abs(i) < 1 && j > -2) continue;
      const w = 6 + r() * 1.5;
      if (Math.abs(i) === 1) shopfront(b, [i * (9 - w / 2), j * 9 - 4], i, 5.6, (j + 9) * 2 + (i > 0));
      place(b, 'building', [i * 9, j * 9 - 4], { id: `c${i}${j}`, width: w, depth: 6, height: 6 + r() * 22, colour: ['#5a5e66', '#6a625a', '#4a5058', '#7a7066'][(i + j + 9) % 4], lit: .5 });
    }
    // The street: kerbs, a worn centre line, a crossing, lights, and cars left where they stopped.
    const n = b.node(null, M());
    for (const s of [-1, 1]) { b.part(n, 'box', 'concrete', '#6a6a6c', [s * 4.6, .06, 10], [2, .12, 70]); b.part(n, 'box', 'stone', '#8a8a8a', [s * 3.55, .065, 10], [.14, .13, 70]); }
    for (let z = -12; z < 44; z += 3) b.part(n, 'box', 'matte', '#d8d4c4', [0, .004, z], [.12, .006, 1.6]);
    for (let i = 0; i < 7; i++) b.part(n, 'box', 'matte', '#e4e0d4', [-3 + i, .005, 7.4], [.5, .008, 2.2]);
    for (const [i, j] of [[-1, 2], [1, 2], [-1, 3], [1, 3], [-1, 4], [1, 4], [-2, 3], [2, 3]]) { if (Math.abs(i) === 1) shopfront(b, [i * 5.8, j * 9 - 4], i, 6.4, j * 2 + (i > 0) + 3); place(b, 'building', [i * 9, j * 9 - 4], { id: `d${i}${j}`, width: 6.4, depth: 7, height: 9 + r() * 14, colour: ['#5a5e66', '#6a625a', '#4a5058'][(i + j + 9) % 3], lit: .5 }); }
    for (const [x, z, f, c] of [[-2.5, 12.5, 0, '#8a2f2a'], [2.5, 16, 180, '#d8d4ca'], [-2.5, 19, 0, '#2f4a6a'], [2.5, 24, 180, '#3a3e44']]) place(b, 'car', [x, z], { face: f, colour: c });
    for (const x of [-3.9, 3.9]) { b.part(n, 'cylinder', 'metal', '#2a2c30', [x, 1.7, 6], [.05, 3.4, .05]); b.part(n, 'box', 'lacquer', '#1c1d20', [x, 3.2, 6.1], [.28, .8, .22]); ['#ff4a3a', '#ffb23a', '#3aff8a'].forEach((c, i) => b.part(n, 'sphere', 'matte', c, [x, 3.45 - i * .24, 6.22], [.08, .08, .04], undefined, t => (Math.floor(t / 2.5) % 3 === i ? 2.6 : .15))); }
    for (const x of [-4.9, 4.9]) place(b, 'bin', [x, 9.4]);
    for (let k = -3; k <= 4; k++) place(b, 'streetlamp', [-3.75, k * 8], { face: 90 });
    return { mood: 'dusk', extent: 30, extras: [
      { id: 'gawk1', at: [-4.4, 6.6], face: 160, with: 'gawk2' }, { id: 'gawk2', at: [-4.7, 7.6], face: 170, with: 'gawk1' }, { id: 'gawk3', at: [4.4, 5.4], face: 200, busy: ['point', 'startled', 'scratch-head'] },
      { id: 'gawk4', at: [4.8, 7.4], face: 190, busy: ['facepalm', 'think', 'nod'] }, { id: 'passer1', at: [4.3, 24], face: 180, route: [[4.4, 11]] }, { id: 'passer2', at: [-4.5, 11], face: 0, route: [[-4.5, 27]] }, { id: 'passer3', at: [-3.4, 8], face: 90, route: [[3.2, 7.2]] }] };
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
    room(b, n, { floor: '#3a3c3a', wall: '#6a706a', width: 9, depth: 9, trim: '#4a504a', ceiling: '#4a4e4a', front: [['door', 2.4, { colour: '#5a666a', trim: '#3a4246' }], ['clock', 0], ['radiator', -2.4]] });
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
    b.part(n, 'box', 'plaster', '#ac9c7e', [5.5, 2.2, 0], [.2, 4.4, 10]);
    const far = b.wild([2, 1, 5], M([0, 0, 5], [0, PI, 0]));
    b.part(far, 'box', 'plaster', '#b0a082', [0, 2.2, -.1], [11, 4.4, .2]); hang(b, far, [['door', -1.6, { colour: '#6a4a32' }], ['window', 2.6, { pane: '#fff2d0', trim: '#8a7a60', glow: 2 }]]);
    for (let i = 0; i < 5; i++) b.part(far, 'box', 'paper', ['#8a7a5c', '#6a5a44'][i % 2], [-4.4 + i * 1.9, 3 + .5 * (i % 2), .01], [.9, .5, .02]);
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
    return { mood: 'dusk', extent: 14, extras: [{ id: 'fair1', at: [3, .4], face: 150, with: 'fair2' }, { id: 'fair2', at: [4, .3], face: -150, with: 'fair1' }, { id: 'fair3', at: [-9, -7.6], face: 90, route: [[2, -8.8], [9, -5]] }, { id: 'fair4', at: [8, -6], face: -90, route: [[1.4, -5.2], [-1.6, -5.6]] }, { id: 'fair5', at: [-1.6, -5.6], face: 180, busy: ['think', 'point', 'pump'] }] };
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
    room(b, n, { floor: '#c8c4b8', wall: '#e8e4d8', width: 14, depth: 11, material: 'enamel', doors: [{ side: -1, z: 4 }],
      front: [['window', -4.4, { w: 4, h: 2.2, y: 1.5, trim: '#5a6068', bars: 3 }], ['window', 1.4, { w: 4, h: 2.2, y: 1.5, trim: '#5a6068', bars: 3 }], ['poster', -1.5, { colour: '#c8322a' }], ['poster', 4.4, { colour: '#2a8a4a' }]], left: [['poster', -2, { colour: '#e8b23a' }]] });
    for (let i = -4; i <= 4; i++) b.part(n, 'box', 'matte', '#f8fbff', [i * 1.5, 3.4, -1], [.2, .03, 5], undefined, 3.4);
    for (const x of [-3.4, 0, 3.4]) for (const s of [-1, 1]) place(b, 'shelf', [x + s * .25, -1.6], { id: `aisle${x}${s}`, face: s * 90, width: 3.4 });
    place(b, 'fridge', [-6, -4.9]); place(b, 'fridge', [-4.9, -4.9]);
    // The till counter faces the shop floor; the clerk stands between it and the cigarette shelf on the back wall.
    place(b, 'counter', [4.6, 3], { width: 2.6, face: -90 });
    place(b, 'shelf', [6.75, 3], { id: 'behind', face: -90, width: 3 });
    place(b, 'door', [-7, 4], { face: 90 });
    return { mood: 'office', extent: 9, marks: { clerk: [5.8, 3], till: [3.5, 3], door: [-6.2, 4], aisle: [1.7, -1.6], fridges: [-5.4, -3.8] },
      obstacles: [[4.6, 3, .5, 1.4], [6.75, 3, .3, 1.6], ...[-3.4, 0, 3.4].map(x => [x, -1.6, .55, 1.8])],
      extras: [{ id: 'shopper1', at: [1.75, -2.6], face: 90, busy: ['think', 'scratch-head', 'nod'] }, { id: 'shopper2', at: [-1.7, -1], face: -90, busy: ['think', 'nod'] }, { id: 'shopper3', at: [-5.4, -3.7], face: 180, busy: ['think', 'scratch-head'] }] };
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
    return { mood: 'night', extent: 12, extras: [{ id: 'filler', at: [-2.9, 1.8], face: 150, busy: ['think', 'nod'] }, { id: 'night1', at: [1.2, -8.2], face: 40, with: 'night2' }, { id: 'night2', at: [2.1, -7.6], face: -130, hold: 'mug', with: 'night1' }] };
  },
  // A small bathroom, first thing: basin, mirror, tiles, and a window full of morning.
  bathroom(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#b8c0c0', wall: '#c8d4d0', width: 7, depth: 7, height: 3, material: 'enamel', front: [['door', 1.6, { colour: '#e8e4da', trim: '#d8d4c8' }], ['shelf', -1.4, { w: .8, h: 1.8, colour: '#d8d4c8', boxes: true }]], right: [['picture', 1.4, { w: .5, h: .5 }]] });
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
    room(b, b.node(null, M()), { floor: '#18181a', wall: '#3a3b40', width: 15, depth: 11, height: 4.6, deep: true, under: 'lacquer', trim: '#26272b', ceiling: '#2a2b2f', front: [['window', -3.6, { w: 3.4, h: 2.4, y: 2.1, bars: 4, trim: '#1a1a1c' }], ['window', 3.6, { w: 3.4, h: 2.4, y: 2.1, bars: 4, trim: '#1a1a1c' }], ['door', 0, { colour: '#2a2b2f', trim: '#1a1a1c' }]], left: [['picture', 3, { w: 1.1, h: 1.5, colour: '#8a8a8a', frame: '#141414' }]], right: [['picture', 0, { w: 1.1, h: 1.5, colour: '#6a6a6a', frame: '#141414' }], ['shelf', 3, { boxes: true }]] });
    place(b, 'sweep', [0, -1], { colour: o.colour || '#dcd8d0' });
    place(b, 'softbox', [-3.2, 1.4], { face: 55 }); place(b, 'softbox', [3.2, 1.4], { face: -55 });
    place(b, 'softbox', [0, -3], { face: 0, power: 5, glow: 1.6 });
    place(b, 'camera', [0, 5], { face: 180 });
    place(b, 'makeup-mirror', [-5.2, 0, -2], { face: 90 }); place(b, 'stool', [-4.4, -2]);
    return { mood: 'studio', extent: 7, extras: [{ id: 'assistant', at: [4.4, 2.6], face: -110, hold: 'clipboard', busy: ['nod', 'think'] }, { id: 'stylist', at: [-4.6, 0], face: 90, busy: ['think', 'nod', 'point'] }] };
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
    return { mood: 'golden', extent: 18, extras: [{ id: 'hand1', kind: 'cowboy', at: [-6.5, -5.4], face: 40, with: 'hand2' }, { id: 'hand2', at: [-5.4, -5], face: -120, with: 'hand1' }] };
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
    room(b, n, { floor: '#8a9298', wall: '#b8c4ca', width: 16, depth: 12, material: 'enamel', height: 4.4, deep: true, front: [['door', 0, { double: true, colour: '#c8d4dc', trim: '#7a868e' }], ['sign', 0], ['shelf', -4, { w: 2.2, h: 2.2, colour: '#c8d0d6', boxes: true }], ['window', 4.4, { w: 2.6 }], ['board', -6.6, { w: 1.4 }]], right: [['shelf', 2, { w: 2.4, h: 2.2, colour: '#c8d0d6', boxes: true }], ['clock', 0]] });
    for (let i = -3; i <= 3; i++) b.part(n, 'box', 'matte', '#e8f4ff', [i * 2.2, 4.3, -1], [1.4, .03, 6], undefined, 1.6);
    for (const x of [-2, 0, 2]) place(b, 'fume-hood', [x * 1.05, -5.4]);
    place(b, 'periodic-table', [5, 0, -5.88]);
    for (const x of [-5.5, 5.5]) {
      place(b, 'table', [x, -1], { width: 3, depth: 1, colour: '#e8ecf0', material: 'enamel' });
      for (let i = 0; i < 3; i++) place(b, 'beaker', [x - 1.2 + i * .45, .77, -1.2 + (i % 2) * .2], { colour: ['#5affb4', '#5ad8ff', '#ff6ad8', '#ffd24a'][i % 4], phase: i });
      place(b, 'microscope', [x + .4, .77, -1.1]); place(b, 'test-tubes', [x + 1.1, .77, -.8]);
    }
    place(b, 'whiteboard', [-7.9, 1.5], { face: 90 }); place(b, 'cabinet', [7.4, -5.6]); place(b, 'monitor', [5.2, .77, -1.3], { screen: '#7affd8' });
    return { mood: 'lab', extent: 10, marks: { left: [-2, 1.4], right: [2, 1.2], centre: [0, .8] }, obstacles: [[-5.5, -1, 1.6, .6], [5.5, -1, 1.6, .6]],
      extras: [{ id: 'chemist', at: [-5.4, -2], face: 0, outfit: '#eef0f0', costume: 'blazer', busy: ['stir', 'think', 'pour'] }, { id: 'analyst', at: [5.7, -2], face: 0, outfit: '#eef0f0', costume: 'blazer', hold: 'clipboard', busy: ['think', 'nod', 'type'] }, { id: 'porter1', at: [6.6, 3.4], face: 180, outfit: '#eef0f0', costume: 'blazer', with: 'porter2' }, { id: 'porter2', at: [6.5, 2.2], face: 0, with: 'porter1' }] };
  },
  // A front room and kitchen: sofa, rug, telly, a table set for tea, and the front door.
  home(b, o) {
    const n = b.node(null, M()), white = '#f0ebe0', leaf = o.cupboards || '#6f8a80';
    room(b, n, { floor: '#8a6a4a', wall: o.wall || '#c9c2b0', width: 14, depth: 10, deep: true, doors: [{ side: -1, z: 2.5 }], trim: white,
      front: [['window', 3.4, { curtain: o.curtains || '#a8503a' }], ['shelf', .6, {}], ['picture', -1.6, { w: .7, h: .9, colour: '#7a8a5a' }], ['picture', -2.6, { w: .6, h: .6, colour: '#c8a05a' }], ['radiator', 3.4, {}], ['window', -5, { curtain: o.curtains || '#a8503a' }]],
      right: [['picture', .5, { w: .9, h: .65, colour: '#5a7a9a' }], ['clock', -2]] });
    for (let i = -6; i <= 6; i++) b.part(n, 'box', 'wood', i % 2 ? '#7a5a3c' : '#8a6a48', [i * 1, .002, 0], [.98, .004, 10]);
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
    room(b, n, { floor: '#241a14', wall: '#3a2a22', width: 16, depth: 11, material: 'wood', deep: true, doors: [{ side: -1, z: 3 }],
      front: [['window', -3, { w: 2.6, pane: '#26345c', glow: .7, trim: '#4a2f1c' }], ['window', 3, { w: 2.6, pane: '#26345c', glow: .7, trim: '#4a2f1c' }], ['picture', 0, { w: .9, h: .7, colour: '#8a5a3a' }], ['sconce', -5.4], ['sconce', 5.4], ['sconce', 1.1], ['sconce', -1.1], ['poster', 6.6, { colour: '#3a6a8a' }]],
      right: [['picture', 1, { colour: '#6a7a4a' }], ['picture', 2.2, { w: .6, h: .8, colour: '#a85a3a' }], ['sconce', 3.4], ['sconce', -.4]] });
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
    room(b, n, { floor: '#2a2018', wall: '#3a3040', width: 16, depth: 12, material: 'wood', height: 5, deep: true, doors: [{ side: -1, z: 3.6, w: 1.6, h: 2.8 }], front: [['window', -3.4, { w: 1.6, h: 2.6, y: 2.4, pane: '#26345c', glow: .7, trim: '#2a2018', curtain: '#4a1a22' }], ['window', 3.4, { w: 1.6, h: 2.6, y: 2.4, pane: '#26345c', glow: .7, trim: '#2a2018', curtain: '#4a1a22' }], ['picture', 0, { w: 1.4, h: 1.8, y: 2.6, colour: '#4a4a3a', frame: '#8a6a2a' }]], right: [['picture', -1, { w: 1, h: 1.3, y: 2.5, colour: '#5a3a3a', frame: '#8a6a2a' }]] });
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
    room(b, n, { floor: '#1a1414', wall: '#6a4a32', width: 16, depth: 12, material: 'wood', deep: true, doors: [{ side: 1, z: 3.8 }], front: [['window', -4.4, { w: 3.4, bars: 3, pane: '#d88a6a', glow: .9, trim: '#c8ccd0' }], ['window', 0, { w: 3.4, bars: 3, pane: '#d88a6a', glow: .9, trim: '#c8ccd0' }], ['window', 4.4, { w: 3.4, bars: 3, pane: '#d88a6a', glow: .9, trim: '#c8ccd0' }]], left: [['picture', -3], ['clock', -1.4]] });
    for (let i = 0; i < 16; i++) for (let j = 0; j < 15; j++) if ((i + j) % 2) b.part(n, 'box', 'enamel', '#e8e0d0', [-7.5 + i, .004, -5.5 + j], [1, .006, 1]);
    place(b, 'counter', [-2, -3], { width: 6, till: false, colour: '#8a2a2a' });
    for (let i = 0; i < 5; i++) place(b, 'stool', [-4.4 + i * 1.2, -2], { colour: '#b82a2a', counter: true, face: 180 });
    place(b, 'cake', [-3.6, 1.05, -3], { icing: '#7a2a3a', colour: '#d8a060' }); place(b, 'mug', [-1, 1.05, -2.8]); place(b, 'mug', [.4, 1.05, -2.8]);
    for (const z of [-1, 1.8]) { b.part(n, 'box', 'enamel', '#e8e0d0', [6.2, .75, z], [1.6, .05, .9]); for (const dz of [-.7, .7]) { b.part(n, 'box', 'lacquer', '#b82a2a', [6.2, .24, z + dz], [1.8, .48, .5]); b.part(n, 'box', 'lacquer', '#9a1e1e', [6.2, .75, z + dz * 1.35], [1.8, 1, .14]); } place(b, 'mug', [6, .78, z]); }
    for (let i = 0; i < 9; i++) b.part(n, 'box', 'paper', '#e8d8b0', [7.88, 1.2 + i * .14, 0], [.02, .05, 3.2], undefined, .9);
    b.part(n, 'box', 'lacquer', '#c8622a', [-7.4, .9, 1], [.7, 1.8, 1], undefined); b.part(n, 'cylinder', 'matte', '#ffd27a', [-7.05, 1.4, 1], [.3, .02, .3], [0, 0, PI / 2], t => 1.4 + .4 * sin(t * 3));
    for (let i = 0; i < 14; i++) b.part(n, 'box', 'cloth', i % 2 ? '#8a0a14' : '#a0141e', [1.4 + i * .45, 1.8, -5.75], [.45, 3.6, .14 + .08 * (i % 3)]);
    for (const x of [-2, 2]) place(b, 'hanging-lamp', [x, -2.8], { height: 2.5, power: 7, colour: '#4a2a1a' });
    place(b, 'door', [8, 3.8], { face: -90 });
    return { mood: o.mood || 'dusk', extent: 8, marks: { counter: [-2, -1.6], booth: [5.2, .4], curtains: [4.4, -4.6], door: [6.8, 3.8] }, obstacles: [[-2, -3, 3.1, .45], [6.2, -1, 1, .9], [6.2, 1.8, 1, .9]],
      extras: [{ id: 'perch1', at: [-4.4, -2], face: 180, sitting: true, hold: 'mug', with: 'perch2' }, { id: 'perch2', at: [-3.2, -2], face: 180, sitting: true, with: 'perch1' }, { id: 'perch3', at: [.4, -2], face: 180, sitting: true, busy: ['think', 'nod'] }, { id: 'waitress', at: [-3.4, -3.9], face: 0, accessories: ['apron'], accent: '#f0e8dc', busy: ['pour', 'nod', 'talk'] }] };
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
      obstacles: [[-4.6, -9, 3.4, 2], [4.6, -9, 3.4, 2], [0, -10.9, 1.2, .1]],
      extras: [{ id: 'town1', at: [-6, -1.4], face: 70, coat: true, with: 'town2' }, { id: 'town2', at: [-5, -1], face: -110, with: 'town1' }, { id: 'town3', at: [8.4, 2], face: -90, route: [[5.4, -2]] }] };
  },
  // A broadcast news studio: the anchor desk, a wall of screens behind it, lights and studio cameras.
  newsroom(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#14161c', wall: '#1c2230', width: 16, depth: 12, material: 'lacquer', height: 4.6, front: [['window', 0, { w: 6, h: 1.4, y: 2.6, pane: '#2a4a7a', glow: .8, bars: 4, trim: '#2a2e38' }], ['door', -5, { colour: '#2a303c', trim: '#1a1e28' }], ['sign', -5, { colour: '#e8322a' }]] });
    place(b, 'screenwall', [0, 0, -5.7], { cols: 5, rows: 2, screens: o.screens || ['#2a6ad8', '#d83a3a', '#2a6ad8', '#e8a02a', '#2a6ad8'] });
    b.part(n, 'box', 'lacquer', '#1a3a7a', [0, .5, -1.6], [4.2, 1, .9]); b.part(n, 'box', 'enamel', '#e8eef8', [0, 1.02, -1.6], [4.4, .05, 1.05]);
    b.part(n, 'box', 'matte', '#3a8aff', [0, .55, -1.14], [4.2, .08, .01], undefined, 2);
    for (const x of [-1, 1]) place(b, 'chair', [x, -2.3], { colour: '#1a1a22' });
    for (const x of [-3.5, 0, 3.5]) place(b, 'spotlight', [x, 3.4, 1], { power: 36, tilt: .7 });
    place(b, 'camera', [-3, 4.5], { face: 160 }); place(b, 'camera', [3, 4.5], { face: -160 });
    return { mood: 'studio', extent: 7, marks: { anchor: [0, -2.3], left: [-1, -2.3], right: [1, -2.3], floor: [3.5, 0] }, obstacles: [[0, -1.6, 2.2, .5]],
      extras: [{ id: 'lens1', at: [-3.3, 5.3], face: 160, busy: ['think', 'nod'] }, { id: 'lens2', at: [3.3, 5.3], face: -160, busy: ['think', 'nod'] }, { id: 'floor', at: [-5.4, 1.6], face: 110, hold: 'clipboard', busy: ['nod', 'think', 'point'] }] };
  },
  // A Cold War bunker: bare concrete, a big wall map with plotted tracks, consoles, a red phone and one hanging lamp.
  bunker(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#4a4a46', wall: '#6a6a64', width: 14, depth: 10, material: 'stone', height: 3.2, front: [['door', 0, { colour: '#4a5248', trim: '#2a2e2a', width: 1.2 }], ['sign', 0, { colour: '#e8322a' }], ['shelf', 4, { w: 2, h: 1.9, colour: '#5a5e58', boxes: true }], ['board', -3.6]] });
    b.part(n, 'box', 'matte', '#1e3a2a', [0, 2, -4.88], [6, 2.4, .04], undefined, .3);
    for (let i = 0; i < 6; i++) b.part(n, 'box', 'matte', '#ffcf3a', [-2.4 + i * .95, 1.4 + (i % 3) * .5, -4.85], [.08, .08, .02], undefined, 3);
    for (const x of [-4.5, -2.6, 2.6, 4.5]) place(b, 'desk', [x, -3.6], { colour: '#5a5e58' });
    for (const x of [-4.5, -2.6, 2.6, 4.5]) place(b, 'monitor', [x, .76, -3.7], { screen: '#3aff7a', glow: 1.6 });
    place(b, 'table', [0, .2], { colour: '#5a5e58' }); b.part(n, 'box', 'enamel', '#c8282a', [.3, .82, .2], [.22, .09, .16]); b.part(n, 'cylinder', 'enamel', '#c8282a', [.3, .9, .2], [.03, .22, .03], [0, 0, PI / 2]);
    place(b, 'hanging-lamp', [0, .2], { height: 2.4, power: 10 });
    for (const x of [-6.8, 6.8]) b.part(n, 'cylinder', 'metal', '#5a5e58', [x, 2.9, 0], [.12, 10, .12], [PI / 2, 0, 0]);
    return { mood: 'interior', extent: 7, marks: { table: [0, 1.2], left: [-1.4, .8], right: [1.4, .8], map: [0, -3.2] }, obstacles: [[0, .2, .8, .5]],
      extras: [{ id: 'radar1', at: [-4.5, -2.8], face: 180, outfit: '#5a6048', costume: 'shirt', busy: ['type', 'think'] }, { id: 'radar2', at: [4.5, -2.8], face: 180, outfit: '#5a6048', costume: 'shirt', busy: ['type', 'think'] }, { id: 'radar3', at: [2.6, -2.8], face: 180, outfit: '#5a6048', costume: 'shirt', busy: ['type', 'nod'] }] };
  },
  // An amusement arcade: two rows of glowing cabinets down a dark carpeted hall.
  arcade(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#1a1030', wall: '#120c22', width: 14, depth: 12, material: 'cloth', front: [['door', 0, { double: true, colour: '#2a1a4a', trim: '#1a1030' }], ['sign', 0], ['poster', 3, { colour: '#ff3aa8' }], ['poster', -3, { colour: '#3affd8' }], ['poster', 4.6, { colour: '#ffcf3a' }]] });
    const cols = ['#2a2a6a', '#6a1a3a', '#1a4a3a', '#4a2a6a'], scr = ['#3affd8', '#ff3aa8', '#ffcf3a', '#7aff3a'];
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) place(b, 'arcade-cabinet', [s * 3.2, -4.5 + i * 1.6], { face: s * -90, colour: cols[(i + (s > 0)) % 4], screen: scr[(i * 3 + (s > 0)) % 4] });
    for (let i = 0; i < 4; i++) place(b, 'arcade-cabinet', [-2.4 + i * 1.6, -5.4], { colour: cols[i], screen: scr[(i + 2) % 4] });
    place(b, 'neon', [0, 3, -5.9], { colour: '#ff3aa8', width: 3 });
    for (const z of [-3, 1]) place(b, 'hanging-lamp', [0, z], { height: 2.8, power: 5, colour: '#3a2a6a' });
    return { mood: 'neon', extent: 7, marks: { aisle: [0, 0], left: [-1, 0], right: [1, 0], back: [0, -3.8] }, obstacles: [[-3.2, -.5, .4, 4.8], [3.2, -.5, .4, 4.8], [0, -5.4, 3, .4]],
      extras: [...[[-2.45, -2.9, -90], [-2.45, 1.9, -90], [2.45, -1.3, 90], [2.45, 3.5, 90], [-.8, -4.7, 180]].map(([x, z, face], i) => ({ id: `player${i}`, at: [x, z], face, busy: ['type', 'type', 'pump', 'facepalm'] }))] };
  },
  // A game-show studio: lit contestant podiums on one side, a privacy screen, the chooser's stool on the other.
  gameshow(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#2a1440', wall: '#1a0c2a', width: 18, depth: 12, material: 'lacquer', height: 4.8, front: [['window', 0, { w: 7, h: 1.2, y: 3.2, pane: '#4a2a7a', glow: .8, bars: 5, trim: '#2a1440' }], ['door', 6, { colour: '#3a1a5a', trim: '#2a1040' }], ['sign', 6]] });
    b.part(n, 'cylinder', 'lacquer', '#3a1a5a', [0, .1, -1], [6, .2, 3.5]);
    for (const x of [-4.2, -3, -1.8]) { place(b, 'podium', [x, -1.2], { colour: '#e8a02a' }); b.part(n, 'box', 'matte', '#ff3aa8', [x, .8, -.92], [.7, .08, .02], undefined, 2.5); }
    b.part(n, 'box', 'cloth', '#d8c8f0', [0, 1.2, -1.2], [.15, 2.4, 2.6], undefined, .4);
    for (let i = 0; i < 12; i++) b.part(n, 'sphere', 'matte', '#fff2c8', [0, .2 + i * .19, -.1], [.035, .035, .035], undefined, 1.4);
    place(b, 'stool', [2.6, -1.2], { colour: '#e8a02a' });
    b.part(n, 'box', 'matte', '#ff3aa8', [0, 2.8, -5.85], [8, 1.2, .04], undefined, 1.5);
    for (const x of [-4, 0, 4]) place(b, 'spotlight', [x, 3.6, 1.5], { power: 34, tilt: .75 });
    return { mood: 'studio', extent: 8, marks: { left: [-3, -.4], right: [2.6, -.4], centre: [0, 1.4], host: [0, 2] }, obstacles: [[0, -1.2, .12, 1.3], [-3, -1.2, 1.6, .35]],
      extras: [{ id: 'crew1', at: [-6.6, 3], face: 120, hold: 'clipboard', busy: ['nod', 'think'] }, { id: 'crew2', at: [6.6, 3], face: -120, busy: ['think', 'clap'] }] };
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
    // Behind the tee: the clubhouse terrace, a hedge and the wood, so no way of looking finds an empty horizon.
    for (let i = 0; i < 22; i++) place(b, 'tree', [-30 + i * 2.9 + r() * 1.6, 25 + r() * 10], { style: r() > .45 ? 'round' : 'pine', scale: 1 + r() * .7 });
    for (let i = 0; i < 13; i++) b.part(n, 'sphere', 'grass', ['#2f4a26', '#37542b'][i % 2], [-15 + i * 2.5, .55, 20.5 + r() * .5], [1.6, 1, 1]);
    place(b, 'house', [11, 21], { width: 8, face: 200, colour: '#efe9dc', roof: '#4a3a32' });
    return { mood: o.mood || 'noon', extent: 16, extras: [{ id: 'marshal', at: [-6.9, 11.4], face: 130, hold: 'sign', busy: ['nod'] }, { id: 'scorer', at: [5.8, 12.6], face: -150, hold: 'clipboard', busy: ['nod', 'think'] }, { id: 'member1', at: [-3.6, 15.4], face: 160, with: 'member2' }, { id: 'member2', at: [-2.5, 15.8], face: -150, hold: 'mug', with: 'member1' }, { id: 'member3', at: [2.2, 16], face: 180, busy: ['clap', 'think'] }], marks: { tee: [0, 6], green: [0, -28], gallery: [-9, 0] }, obstacles: [[9, 3, .8, 1.4]] };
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
    for (let i = 0; i < 26; i++) place(b, 'rock', [(r() > .5 ? 1 : -1) * (10 + r() * 30), (r() - .5) * 120], { scale: .3 + r(), colour: '#a8845e' });
    for (let i = 0; i < 6; i++) place(b, 'mesa', [-90 + i * 36 + r() * 10, 110 + r() * 30], { radius: 8 + r() * 6, height: 6 + r() * 8, colour: ['#b8643a', '#a85a36', '#c47848'][i % 3] });
    for (let i = 0; i < 18; i++) place(b, 'cactus', [(i % 2 ? 1 : -1) * (13 + r() * 26), -60 + i * 7], { scale: .7 + r() * .8 });
    // Telegraph poles down the far verge, their wires sagging from one to the next.
    for (let z = -84; z <= 84; z += 14) { b.part(n, 'cylinder', 'wood', '#4a3626', [-9.5, 3.4, z], [.11, 6.8, .11]); b.part(n, 'box', 'wood', '#4a3626', [-9.5, 6.3, z], [1.8, .12, .12]);
      for (const x of [-.75, .75]) for (let k = 0; k < 4; k++) { const y0 = 6.4 - 1.1 * (1 - (k / 2 - 1) ** 2), y1 = 6.4 - 1.1 * (1 - ((k + 1) / 2 - 1) ** 2); b.part(n, 'box', 'matte', '#1c1a1a', [-9.5 + x, (y0 + y1) / 2, z + 1.75 + k * 3.5], [.025, .025, Math.hypot(3.5, y1 - y0)], [Math.atan2(y0 - y1, 3.5), 0, 0]); } }
    for (const [x, z] of [[8.2, -11.4], [8.6, -14.6], [10.6, -11], [11, -15]]) place(b, 'traffic-cone', [x, z]);
    b.part(n, 'cylinder', 'sand', '#6a5030', [10, .16, -13.6], [.8, .34, .7]); place(b, 'car', [11.5, 13], { face: 170, colour: '#5a7a6a' });
    // Roadworks: one digs, two watch. And a car that has given up.
    return { mood: o.mood || 'dusk', extent: 16, extras: [{ id: 'digger', kind: 'worker', at: [9.4, -12.6], face: 150, busy: ['dig'] }, { id: 'watcher1', kind: 'worker', at: [8.6, -13.4], face: 80, with: 'watcher2' }, { id: 'watcher2', kind: 'worker', at: [9.6, -14.5], face: -40, hold: 'mug', with: 'watcher1' },
      { id: 'stuck1', at: [13, 11.4], face: -120, with: 'stuck2' }, { id: 'stuck2', at: [11.9, 10.4], face: 40, with: 'stuck1' }] };
  },
  // Move-in day: a small shared room, bunk beds, a desk, posters, and boxes everywhere.
  dorm(b, o) {
    const n = b.node(null, M());
    room(b, n, { floor: '#9a8a76', wall: '#d8d4c8', width: 12, depth: 10, deep: true, doors: [{ side: 1, z: 2.4 }], front: [['shelf', -3, {}], ['poster', 0, { colour: '#6a3ac8' }], ['window', 3, { curtain: '#4a6a8a' }], ['radiator', 3]], left: [['poster', 0, { colour: '#3aa87a' }], ['board', 2.4, { w: 1.2, h: .8 }]] });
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
    room(b, n, { floor: '#c84a3a', wall: '#f2ece0', width: 14, depth: 10, material: 'enamel', deep: true, front: [['window', -4, { w: 4, h: 2.2, y: 1.6, bars: 3, trim: '#c8322a' }], ['window', 4, { w: 4, h: 2.2, y: 1.6, bars: 3, trim: '#c8322a' }], ['door', 0, { double: true, colour: '#c8322a', trim: '#8a1e18' }], ['sign', 0]], left: [['poster', 1, { colour: '#ffcf3a' }]] });
    for (let i = -6; i <= 6; i++) for (let j = -4; j <= 4; j++) if ((i + j) % 2 === 0) b.part(n, 'box', 'enamel', '#f2ece0', [i, .002, j], [1, .004, 1]);
    place(b, 'grill', [-3, -4.2]); place(b, 'fryer', [-.8, -4.3]); place(b, 'fryer', [.3, -4.3]);
    place(b, 'counter', [0, 2.6], { width: 8, colour: '#c8322a' }); place(b, 'menu-board', [0, 3, -4.88], { width: 6 });
    place(b, 'counter', [4.5, -1], { width: 3, till: false, colour: '#b8bcc2', face: 90 });
    for (let i = 0; i < 4; i++) { place(b, 'burger', [4.3, 1.04, -2 + i * .6]); place(b, 'fries', [4.7, 1.04, -2 + i * .6]); }
    place(b, 'fridge', [6.4, -4.5]); place(b, 'bin', [-6, 1]);
    return { mood: 'office', extent: 8, marks: { grill: [-3, -3.1], fryer: [0, -3.2], pass: [3.6, -1], till: [0, 1.6] }, obstacles: [[0, 2.6, 4, .4], [4.5, -1, .4, 1.5]],
      extras: [{ id: 'fry', at: [-3, -3.3], face: 180, kind: 'chef', busy: ['stir', 'stir', 'nod'] }, { id: 'queue1', at: [-2.4, 3.9], face: 170, with: 'queue2' }, { id: 'queue2', at: [-2.7, 5], face: 160, with: 'queue1' }, { id: 'eater', at: [4.6, 5], face: -150, hold: 'mug', busy: ['think', 'nod'] }] };
  },
  // An abandoned factory after dark: pillars, broken skylights, puddles and graffiti.
  factory(b, o) {
    const n = b.node(null, M());
    ground(b, '#3a3a37', 'concrete', 80);
    b.part(n, 'box', 'stone', '#4a4640', [0, 4, -12], [30, 8, .4]);
    for (const s of [-1, 1]) b.part(n, 'box', 'stone', '#44403a', [s * 15, 4, 0], [.4, 8, 24]);
    const r = rand(73);
    const far = b.wild([2, 1, 12], M([0, 0, 12], [0, PI, 0])), over = b.wild([1, 1, 8]);
    b.part(far, 'box', 'stone', '#47433c', [0, 4, -.2], [30, 8, .4]); hang(b, far, [['gate', -6, { w: 4.4, h: 4 }], ['gate', 6, { w: 4.4, h: 4, colour: '#7a6a52' }], ['door', 0, { colour: '#5a4a3a' }]]);
    for (const x of [-11, 0, 11]) WALL.window(b, far, x, { w: 3, h: 1.6, y: 6, pane: '#8aa4d8', glow: 1.2, trim: '#2a2a28', bars: 4 });
    b.part(over, 'box', 'metal', '#34322e', [0, 8.14, 0], [30, .16, 24]); for (let z = -10; z <= 10; z += 4) b.part(over, 'box', 'metal', '#5a4a3a', [0, 7.8, z], [30, .36, .2]);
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
    // Hoardings all round, and the two stands a film does not bring for itself.
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) b.part(n, 'box', 'enamel', ['#e8e4d8', '#2a4a7a', '#c8a03a', '#7a2a2a'][(i + (s > 0)) % 4], [-33 + i * 6, .45, s * 33], [5.8, .9, .08]);
    for (let i = 0; i < 10; i++) for (const s of [-1, 1]) if (s > 0 || Math.abs(-27 + i * 6 - 4) > 4) b.part(n, 'box', 'enamel', ['#2a4a7a', '#e8e4d8', '#7a2a2a'][i % 3], [s * 37, .45, -27 + i * 6], [.08, .9, 5.8]);
    if (o.stands !== false) for (const [id, at, face, members, cols, colour] of [['north', [0, -37], 0, 6000, 240, '#c8282a'], ['west', [-46, 0], 90, 3600, 160, '#8a8f98']]) {
      place(b, 'terrace', at, { face, members, cols, spacing: .62, colour });
      place(b, 'swarm', at, { id: `${id}-crowd`, face, figure: 'person', layout: 'stands', members, cols, spacing: .62, variation: id === 'west' ? .9 : .3, bob: .05, ...(id === 'north' && { colour }) });
    }
    return { mood: o.mood || 'golden', extent: 30, extras: [{ id: 'steward1', kind: 'worker', at: [-22, -31.8], face: 180, busy: ['think', 'nod'] }, { id: 'steward2', kind: 'worker', at: [21, -31.6], face: 180, busy: ['nod', 'think'] }, { id: 'ballkid', at: [-9, -31.4], face: 10, outfit: '#e8c23a', busy: ['clap', 'nod'] },
      { id: 'sub1', at: [-35.4, -9], face: 90, kit: '#2a5ad8', with: 'sub2' }, { id: 'sub2', at: [-35.5, -10.2], face: 60, kit: '#2a5ad8', with: 'sub1' }, { id: 'coach', at: [-35.2, -5.6], face: 90, outfit: '#22262e', busy: ['point', 'think', 'facepalm'] }], marks: { box: [-40, 4], centre: [0, 0], goal: [0, -28], spot: [0, -19] } };
  },
  // A baking tent on a lawn: white canvas, bunting, two rows of benches with ovens behind, the judges' table at the front.
  tent(b, o) {
    const n = b.node(null, M());
    ground(b, '#4f7a34', 'grass');
    b.part(n, 'box', 'boards', '#b89a72', [0, .01, 0], [16, .02, 12]);
    b.part(n, 'box', 'cloth', '#f4f2ea', [0, 2.6, -6], [16, 5.2, .1]);
    b.walls.push([-8, -6, 8, -6]);
    // Canvas behind, half-height sides, a pitched roof that steps aside for a high camera, and the garden all round.
    for (const x of [-8, -4, 0, 4, 8]) for (const z of [-5.9, 5.9]) if (z < 0 || x) b.part(n, 'cylinder', 'enamel', '#f4f2ea', [x, 2.6, z], [.05, 5.2, .05]);
    for (const x of [-6, -2, 2, 6]) { b.part(n, 'box', 'enamel', '#e4ddcc', [x, 2.5, -5.93], [1.5, 1.3, .03]); b.part(n, 'box', 'matte', '#cfe4c8', [x, 2.5, -5.91], [1.36, 1.16, .03], undefined, .8); for (const q of [-.34, 0, .34]) b.part(n, 'box', 'enamel', '#f4f2ea', [x + q, 2.5, -5.88], [.03, 1.2, .02]); }
    const over = b.wild([1, 1, 4.9]);
    for (const s of [-1, 1]) { b.part(over, 'box', 'cloth', '#f6f3ea', [0, 6, s * 3], [16.4, .05, 6.4], [s * .27, 0, 0]);
      for (let i = 0; i < 33; i++) b.part(over, 'box', 'cloth', i % 2 ? '#f4f2ea' : '#e86a8a', [-8 + i * .5, 5, s * 6.02], [.5, .4, .04]);
      for (let i = 0; i < 24; i++) b.part(over, 'box', 'cloth', i % 2 ? '#f4f2ea' : '#e86a8a', [s * 8.1, 5, -5.75 + i * .5], [.04, .4, .5]);
      b.part(n, 'box', 'cloth', '#f1eee4', [s * 8.05, .55, -2.2], [.04, 1.1, 7.4]); }
    const r = rand(83), leaf = ['#4a6a34', '#5a7a3c', '#3f5f30'];
    for (let i = 0; i < 34; i++) { const a = i / 34 * 2 * PI, d = 20 + r() * 14; place(b, 'tree', [d * sin(a), d * cos(a)], { style: r() > .25 ? 'round' : 'pine', scale: 1 + r() * .9, colour: leaf[i % 3] }); }
    for (let i = 0; i < 40; i++) { const a = i / 40 * 2 * PI; b.part(n, 'sphere', 'turf', leaf[i % 3], [17.5 * sin(a), .7, 17.5 * cos(a)], [1.7, 1.1 + .2 * r(), 1.2]); }
    for (const [x, z] of [[-12, -4], [12.5, -2], [-11, 7], [11, 8]]) for (let i = 0; i < 9; i++) { const a = i * .7, q = .5 * r(); b.part(n, 'sphere', 'turf', '#54743a', [x + q * cos(a), .16, z + q * sin(a)], [.3, .24, .3]); b.part(n, 'sphere', 'cloth', ['#e86a8a', '#f4d24a', '#f4f0ea', '#a86ad8'][i % 4], [x + .6 * cos(a), .4 + .1 * r(), z + .6 * sin(a)], [.09, .07, .09]); }
    place(b, 'house', [2, -44], { width: 16, colour: '#c8b490', roof: '#6a5a4a' }); place(b, 'bench', [-10.5, 3], { face: 90 }); place(b, 'camera', [6.5, 5], { face: -140 });
    for (let z = -4; z <= 4; z += 4) place(b, 'bunting', [0, 0, z], { width: 15, height: 4.4 });
    for (const [x, z] of [[-4, -1.2], [0, -1.2], [4, -1.2]]) { place(b, 'counter', [x, z], { width: 2.4, till: false, colour: '#8ac8e8' }); place(b, 'oven', [x - .6, z - 1.6]); place(b, 'oven', [x + .6, z - 1.6]); }
    place(b, 'table', [0, 3.6], { width: 2.4, depth: .9, colour: '#e8e0cc', material: 'wood' });
    for (const x of [-.8, .8]) place(b, 'chair', [x, 4.4], { face: 180 });
    return { mood: 'interior', extent: 9, marks: { judges: [0, 4.2], front: [0, 2] }, obstacles: [[-4, -1.2, 1.3, .45], [0, -1.2, 1.3, .45], [4, -1.2, 1.3, .45], [0, 3.6, 1.3, .55]],
      extras: [{ id: 'baker', kind: 'chef', at: [0, -2], face: 0, busy: ['knead', 'stir', 'think'] }, { id: 'operator', at: [6.95, 5.5], face: -140, busy: ['think', 'nod'] },
        { id: 'guest1', at: [6.9, 2.4], face: -60, with: 'guest2' }, { id: 'guest2', at: [7, 3.4], face: -150, hold: 'mug', with: 'guest1' }, { id: 'stroller', at: [-12, 11], face: 90, route: [[2, 12.5], [13, 9]] }, { id: 'runner', at: [-7, -3.4], face: 90, hold: 'clipboard', busy: ['nod', 'think', 'type'] }] };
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

// Things on a wall. `n` stands on the floor against it, facing the room; each item is [what, across, options].
const WALL = {
  window(b, n, x, { w = 1.8, h = 1.4, y = 1.75, trim = '#efeae0', pane = '#dfeaf6', glow = 1.3, curtain, bars = 2 }) {
    b.part(n, 'box', 'matte', pane, [x, y, .02], [w, h, .02], undefined, glow);
    for (let i = 0; i <= bars; i++) b.part(n, 'box', 'enamel', trim, [x - w / 2 + i * w / bars, y, .05], [i % bars ? .05 : .09, h + .09, .07]);
    for (const [q, t] of [[-.5, .09], [.12, .05], [.5, .09]]) b.part(n, 'box', 'enamel', trim, [x, y + q * h, .05], [w + .09, t, .07]);
    b.part(n, 'box', 'enamel', trim, [x, y - h / 2 - .06, .11], [w + .3, .04, .22]);
    if (curtain) { b.part(n, 'cylinder', 'metal', '#5a5040', [x, y + h / 2 + .16, .15], [.015, w + 1.3, .015], [0, 0, PI / 2]); for (const s of [-1, 1]) for (let i = 0; i < 6; i++) b.part(n, 'cylinder', 'cloth', curtain, [x + s * (w / 2 + .02 + i * .085), y - .22, .14 + .025 * (i % 2)], [.052, h + .74, .04]); }
  },
  door(b, n, x, { double, ...o }) { for (const q of double ? [-.5, .5] : [0]) PROPS.door(b, b.node(n, M([x + q * (o.width || 1), 0, .04], undefined, [q > 0 ? 1 : 1, 1, 1])), { hinge: () => 0, ...o }); },
  picture(b, n, x, { w = .8, h = .6, y = 1.8, colour = '#4a7a8a', frame = '#3a2a1e' }) {
    b.part(n, 'box', 'wood', frame, [x, y, .02], [w, h, .04]); b.part(n, 'box', 'paper', '#f2eee4', [x, y, .043], [w - .07, h - .07, .01]);
    b.part(n, 'box', 'paper', colour, [x, y, .05], [w * .66, h * .6, .006]); b.part(n, 'box', 'paper', shade(colour, .7), [x, y - h * .18, .054], [w * .66, h * .24, .006]); b.part(n, 'sphere', 'paper', shade(colour, 1.4), [x + w * .14, y + h * .1, .054], [w * .07, w * .07, .004]);
  },
  board(b, n, x, { w = 1.8, h = 1.1, y = 1.65, colour = '#b08a5a' }) {
    b.part(n, 'box', 'wood', '#8a8e94', [x, y, .02], [w + .08, h + .08, .03]); b.part(n, 'box', 'cloth', colour, [x, y, .035], [w, h, .02]);
    for (let i = 0; i < 9; i++) { const v = hash('pin', i * 7 + Math.round(x * 3)), u = hash('note', i * 5 + Math.round(x * 3)); b.part(n, 'box', 'paper', ['#f4f2ea', '#f2e08a', '#a8d0e8', '#f0b8b0'][i % 4], [x + (i % 5 - 2) * w * .19, y + (i > 4 ? -.2 : .22) * h + .06 * (v - .5), .05], [.2 + .1 * u, .2 + .1 * v, .006], [0, 0, .2 * (v - .5)]); }
  },
  shelf(b, n, x, { w = 1.2, h = 2, d = .32, colour = '#6a4830', boxes }) {
    for (const s of [-1, 1]) b.part(n, 'box', 'wood', colour, [x + s * w / 2, h / 2, d / 2 + .02], [.04, h, d]);
    const rows = Math.round(h / .46);
    for (let k = 0; k <= rows; k++) { const y = .05 + k * (h - .07) / rows; b.part(n, 'box', 'wood', colour, [x, y, d / 2 + .02], [w, .035, d]);
      for (let i = 0, at = -w / 2 + .05; k < rows && at < w / 2 - .1; i++) { const v = hash('book', k * 31 + i + Math.round(x * 9)), wide = boxes ? .22 + .12 * v : .035 + .03 * v, tall = boxes ? .18 + .14 * v : .24 + .12 * v; if (v > .12) b.part(n, 'box', 'paper', (boxes ? ['#b88a58', '#d8d4ca', '#6a7a88', '#a87a4a'] : ['#8a3a2e', '#2e4a6a', '#c8a050', '#3a5a40', '#d8d0bc', '#5a3a5a'])[Math.floor(v * 61) % (boxes ? 4 : 6)], [x + at + wide / 2, y + .02 + tall / 2, d / 2 + .03], [wide * .94, tall, d * .72]); at += wide + (boxes ? .05 : .006); } }
  },
  radiator(b, n, x, { w = 1.2 }) { for (let i = 0; i < w / .09; i++) b.part(n, 'box', 'enamel', '#ece8de', [x - w / 2 + i * .09, .42, .09], [.07, .6, .1]); },
  sconce(b, n, x, { y = 2.1, colour = '#ffd9a0', glow = 2 }) { b.part(n, 'cylinder', 'metal', '#8a7446', [x, y - .1, .08], [.02, .2, .02]); b.part(n, 'sphere', 'matte', colour, [x, y + .06, .12], [.09, .12, .09], undefined, glow); },
  sign(b, n, x, { y = 2.45, w = .5, h = .18, colour = '#2ad07a', glow = 1.8 }) { b.part(n, 'box', 'matte', colour, [x, y, .04], [w, h, .04], undefined, glow); },
  poster(b, n, x, { y = 1.7, ...o }) { PROPS.poster(b, b.node(n, M([x, y, .02])), o); },
  clock(b, n, x, { y = 2.5, scale = .32 }) { PROPS.clock(b, b.node(n, M([x, y, .04], undefined, [scale, scale, scale])), { time: t => t / 60 + 10 }); },
  gate(b, n, x, { w = 3.4, h = 3.2, colour = '#8a929a' }) { for (let i = 0; i < h / .2; i++) b.part(n, 'box', 'metal', i % 2 ? colour : shade(colour, .88), [x, .1 + i * .2, .06], [w, .19, .05]); for (const s of [-1, 1]) b.part(n, 'box', 'metal', '#d8a02a', [x + s * (w / 2 + .07), h / 2, .09], [.12, h, .14]); b.part(n, 'box', 'metal', '#5a6068', [x, h + .15, .14], [w + .3, .34, .3]); }
};
const hang = (b, n, items) => { for (const [what, x, o = {}] of items) WALL[what](b, n, x, o); };

// A whole room: floor, four walls, skirting and a ceiling. The wall on the camera's side and the ceiling are wild (see
// `wild` in native-cast.mjs): solid for a reverse angle, gone for a lens behind them. `front`, `left` and `right` list what
// hangs on each wall, looking at it from inside. `deep` puts the front wall further off, for a room shot from within.
function room(b, n, { floor, wall, width, depth, height = 3.6, material = 'paper', deep = false, under, doors = [], front = [], left = [], right = [], trim, ceiling, lights = 0 }) {
  // The floor suits the walls: boards at home, tiles where it is washed, concrete below ground.
  if (floor) ground(b, floor, under || { paper: 'boards', wood: 'boards', enamel: 'tiles', stone: 'concrete', cloth: 'carpet', lacquer: 'lacquer' }[material] || 'concrete', 60);
  if (material === 'paper') material = 'plaster';
  if (material === 'wood') material = 'boards';
  if (material === 'stone') material = 'concrete';
  const end = depth / 2 + (deep ? 2 : .1), base = trim ?? { plaster: '#efeae0', boards: shade(wall, .7), enamel: '#b8bcc0' }[material];
  b.part(n, 'box', material, wall, [0, height / 2, -depth / 2], [width, height, .2]);
  if (base) b.part(n, 'box', 'enamel', base, [0, .07, -depth / 2 + .12], [width - .2, .14, .03]);
  // Side walls, cut for their doors. Behind each door is a dim hall, so nobody arrives through a wall.
  for (const s of [-1, 1]) {
    let from = -depth / 2;
    const x = s * width / 2, run = (z0, z1) => { if (z1 > z0) { b.part(n, 'box', material, wall, [x, height / 2, (z0 + z1) / 2], [.2, height, z1 - z0]); if (base) b.part(n, 'box', 'enamel', base, [x - s * .12, .07, (z0 + z1) / 2], [.03, .14, z1 - z0]); b.walls.push([x, z0, x, Math.min(z1, deep ? z1 : depth / 2)]); } };
    for (const { z, w = 1, h = 2.2, side } of doors.filter(d => d.side === s).sort((a, c) => a.z - c.z)) {
      run(from, z - w / 2 - .06); from = z + w / 2 + .06; b.part(n, 'box', material, wall, [x, (h + height) / 2 + .03, z], [.2, height - h - .06, w + .12]);
      const dim = shade(wall, .5), far = x + side * 2.6, wide = w + 1.2;
      b.part(n, 'box', material, dim, [far, 1.4, z], [.1, 2.8, wide]); for (const q of [-1, 1]) b.part(n, 'box', material, dim, [x + side * 1.35, 1.4, z + q * wide / 2], [2.5, 2.8, .1]); b.part(n, 'box', 'paper', '#1c1b1a', [x + side * 1.35, 2.82, z], [2.6, .06, wide + .1]);
    }
    run(from, depth * 1.5);
    hang(b, b.node(n, M([x - s * .1, 0, 0], [0, -s * PI / 2, 0])), s < 0 ? left : right);
  }
  b.walls.push([-width / 2, -depth / 2, width / 2, -depth / 2]);
  const far = b.wild([2, 1, end], M([0, 0, end], [0, PI, 0]));
  b.part(far, 'box', material, wall, [0, height / 2, -.1], [width, height, .2]);
  if (base) b.part(far, 'box', 'enamel', base, [0, .07, .02], [width - .2, .14, .03]);
  hang(b, far, front);
  const over = b.wild([1, 1, height]), long = depth * 2;
  b.part(over, 'box', 'plaster', ceiling || (material === 'plaster' || material === 'enamel' ? '#e9e6de' : shade(wall, .8)), [0, height + .1, long / 2 - depth / 2], [width, .2, long], undefined, material === 'plaster' || material === 'enamel' ? .3 : .08);
  for (let i = 0; i < lights; i++) for (const x of [-.27, .27]) b.part(over, 'box', 'matte', '#f4f8f4', [x * width, height - .02, -depth / 2 + (i + .7) * (depth + 2) / lights], [1.2, .04, .6], undefined, 2);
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