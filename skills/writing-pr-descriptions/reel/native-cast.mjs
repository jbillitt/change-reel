// Actors and props for cinematic plays: a tiny scene graph, rigged characters and a prop shelf.
// Every part is a pure function of time, so any frame can be rendered without a preroll.
import { multiply } from './motion.js';
import { portraits, surface } from './portrait.mjs';
import { costumes, dressTorso, performers } from './costumes.mjs';

const { cos, sin, PI, max, min, abs } = Math;

export function M([x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [a, b, c] = [1, 1, 1]) {
  const m = [cos(rz), sin(rz), 0, 0, -sin(rz), cos(rz), 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const n = [cos(ry), 0, -sin(ry), 0, 0, 1, 0, 0, sin(ry), 0, cos(ry), 0, 0, 0, 0, 1];
  return multiply(multiply(m, n), [a, 0, 0, 0, 0, b * cos(rx), b * sin(rx), 0, 0, -c * sin(rx), c * cos(rx), 0, 0, 0, 0, 1]);
}

export const PROFILES = {
  cone: [[1, 0], [0, 1]],
  dome: Array.from({ length: 9 }, (_, i) => [cos(i * PI / 16), sin(i * PI / 16)]),
  eyelid: [[.98,0],[1,.035],[.99,.15],[.94,.34],[.82,.57],[.64,.77],[.38,.925],[.2,.98],[0,1]],
  torso: [[0, -.02], [.2, 0], [.24, .12], [.25, .36], [.265, .52], [.24, .58], [.155, .62], [0, .65]],
  upperSleeve: [[0,-.355],[.049,-.34],[.071,-.31],[.077,-.28],[.071,-.254],[.079,-.234],[.084,-.145],[.093,-.04],[.091,.012],[.075,.05],[.04,.078],[0,.085]],
  forearm: [[0,-.272],[.059,-.272],[.061,-.235],[.069,-.227],[.062,-.205],[.073,-.18],[.079,-.09],[.073,0],[.055,.04],[0,.066]],
  thigh: [[0,-.482],[.068,-.46],[.077,-.415],[.076,-.386],[.096,-.185],[.102,-.046],[.093,.015],[0,.04]],
  trouser: [[0,-.41],[.079,-.41],[.081,-.39],[.074,-.369],[.077,-.34],[.071,-.304],[.084,-.104],[.077,-.064],[.083,-.044],[.077,0],[0,.035]],
  robe: [[0, 0], [.42, 0], [.33, .35], [.26, .55], [.17, .64], [0, .66]],
  bell: [[.98, 0], [1, .05], [.92, .13], [.78, .36], [.63, .7], [.56, 1], [.49, 1.2], [.33, 1.34], [.12, 1.4], [0, 1.41]],
  bottle: [[0, 0], [.5, 0], [.5, .6], [.22, .78], [.2, 1], [0, 1]],
  mug: [[0, 0], [.42, 0], [.45, 1], [.38, 1], [.36, .1], [0, .1]],
  vase: [[0, 0], [.3, 0], [.5, .4], [.35, .85], [.4, 1], [0, 1]],
  trunk: [[.25, 0], [.16, .3], [.12, .7], [.14, 1], [0, 1]],
  rocket: [[0, 0], [.5, 0], [.55, .15], [.55, .7], [.4, .88], [0, 1]],
  hill: Array.from({ length: 9 }, (_, i) => [cos(i * PI / 16), .45 * sin(i * PI / 16)])
};

// A scene graph: a node's matrix is cached per time, so a child reads its parent once a sample.
export function builder() {
  const objects = [], lamps = [];
  function node(parent, f) {
    let lastT = NaN, last;
    if (typeof f !== 'function' && (!parent || parent.fixed)) {
      const m = parent ? multiply(parent.at(0), f) : f;
      return { fixed: true, at: () => m };
    }
    return { at(t) {
      if (t !== lastT) {
        lastT = t;
        const local = typeof f === 'function' ? f(t) : f;
        last = parent ? multiply(parent.at(t), local) : local;
      }
      return last;
    } };
  }
  function part(n, shape, material, color, position, size, rotation, glow, profile) {
    const local = M(position, rotation, size);
    const o = { shape, material, color, matrix: t => multiply(n.at(t), local), glow: glow || 0 };
    if (n.fixed) o.fixed = multiply(n.at(0), local);
    if (profile) o.profile = PROFILES[profile] || profile;
    objects.push(o);
    return o;
  }
  // A practical light: position comes from a node, so a carried torch lights what it passes.
  function lamp(n, offset, color, power, range, on) {
    lamps.push({ at: t => { const m = n.at(t); const [x, y, z] = offset;
      return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; },
      color, power, range, on: on || (() => 1) });
  }
  // Walls are 2D segments [x1, z1, x2, z2] that rehearsal keeps the camera from shooting through.
  return { objects, lamps, node, part, lamp, walls: [] };
}

// Head channels are [yaw, pitch, roll]; M takes [rx, ry, rz].
const look = ([yaw, pitch, roll]) => [pitch, yaw, roll];
// A low-poly figure stays a figure from across a stadium; its head takes a skin tone in the shader.
const SWARM_FIGURES = {
  person: { shape: 'lathe', material: 'cloth', colour: '#7a8aa0', head: true, size: [1.7, 1.7, 1.7], spacing: .75, segments: 12,
    profile: [[0, 0], [.1, 0], [.12, .08], [.1, .44], [.15, .5], [.16, .7], [.12, .76], [.05, .78], [.05, .8], [0, .8]] },
  parcel: { shape: 'box', material: 'paper', colour: '#c89a5a', size: [.5, .36, .4], spacing: .6, segments: 4 },
  envelope: { shape: 'box', material: 'paper', colour: '#f2ece0', size: [.44, .03, .3], spacing: .5, segments: 4 },
  orb: { shape: 'sphere', material: 'enamel', colour: '#5ad8ff', size: [.3, .3, .3], spacing: .5, segments: 10 },
  coin: { shape: 'cylinder', material: 'metal', colour: '#e0b040', size: [.3, .05, .3], spacing: .4, segments: 12 },
  cone: { shape: 'lathe', material: 'enamel', colour: '#ff6a1a', size: [.35, .6, .35], spacing: .7, segments: 8, profile: [[0, 0], [1, 0], [1, .06], [.3, 1], [0, 1]] },
  duck: { shape: 'sphere', material: 'enamel', colour: '#f2c230', size: [.3, .26, .38], spacing: .55, segments: 8 },
  cow: { shape: 'box', material: 'cloth', colour: '#3a2e26', size: [.72, .62, 1.5], at: [0, 1.0, 0], spacing: 2.2, segments: 4, kit: 'cow' },
  sheep: { shape: 'sphere', material: 'cloth', colour: '#ece6d8', size: [.42, .36, .58], at: [0, .72, 0], spacing: 1.2, segments: 10, kit: 'sheep' },
  soldier: { shape: 'lathe', material: 'cloth', colour: '#7a3a30', head: true, size: [1.8, 1.8, 1.8], spacing: .9, segments: 12,
    profile: [[0, 0], [.1, 0], [.13, .08], [.11, .44], [.17, .5], [.18, .7], [.13, .76], [.05, .78], [.05, .8], [0, .8]] },
  ball: { shape: 'sphere', material: 'enamel', colour: '#f8f8f4', size: [.1, .1, .1], spacing: .3, segments: 6 },
  horse: { shape: 'box', material: 'cloth', colour: '#6a4026', size: [.6, .62, 1.7], at: [0, 1.32, 0], spacing: 1.8, segments: 4, kit: 'jockey' },
  car: { shape: 'box', material: 'lacquer', colour: '#b83a2a', size: [1.7, .65, 4.2], at: [0, .62, 0], spacing: 2.8, segments: 4, kit: 'car' },
};

// Extra parts worn or carried by every member of a swarm. Each part is its own crowd draw with the
// same layout and seed, so it lands on the same member; `at` and `rot` are in the member's own space (front is +z).
// Every person-shaped member gets a head (a skin tone from its own variety) and two arms.
const BODY = h => [
  { shape: 'sphere', material: 'matte', colour: '#e0ac85', size: [.125, .145, .13].map(v => v * h / 1.7), at: [0, h * .865, .01], head: true },
  ...[-1, 1].map(x => ({ shape: 'cylinder', material: 'cloth', colour: null, size: [.042, .56, .042].map(v => v * h / 1.7), at: [x * .2 * h / 1.7, h * .58, .02], rot: [0, 0, x * .12] }))];
const SWARM_KITS = {
  // An angry mob: one hand raises a flaming torch, the other a pitchfork.
  torch: [
    { shape: 'cylinder', material: 'wood', colour: '#5a3a22', size: [.03, .7, .03], at: [.26, 1.55, .12] },
    { shape: 'sphere', material: 'matte', colour: '#ffb347', size: [.08, .16, .08], at: [.26, 1.98, .12], glow: 3.2 },
    { shape: 'cylinder', material: 'wood', colour: '#6a4a2a', size: [.018, 1.7, .018], at: [-.27, 1.2, .12] },
    { shape: 'box', material: 'metal', colour: '#8a8e94', size: [.18, .02, .02], at: [-.27, 2.05, .12] },
    { shape: 'cylinder', material: 'metal', colour: '#8a8e94', size: [.008, .2, .008], at: [-.35, 2.15, .12] },
    { shape: 'cylinder', material: 'metal', colour: '#8a8e94', size: [.008, .2, .008], at: [-.19, 2.15, .12] }],
  spear: [
    { shape: 'sphere', material: 'metal', colour: '#9aa2ac', size: [.15, .115, .15], at: [0, 1.63, -.005] },
    { shape: 'cylinder', material: 'wood', colour: '#6a4a2a', size: [.28, .035, .28], at: [-.2, 1.0, .2], rot: [PI / 2, 0, 0], tint: '#8a2a22' },
    { shape: 'cylinder', material: 'wood', colour: '#7a5a36', size: [.018, 2.3, .018], at: [.27, 1.15, .12] },
    { shape: 'sphere', material: 'metal', colour: '#c8ccd2', size: [.03, .12, .012], at: [.27, 2.36, .12] }],
  sword: [
    { shape: 'sphere', material: 'metal', colour: '#9aa2ac', size: [.15, .115, .15], at: [0, 1.63, -.005] },
    { shape: 'cylinder', material: 'wood', colour: '#6a4a2a', size: [.28, .035, .28], at: [-.2, 1.0, .2], rot: [PI / 2, 0, 0] },
    { shape: 'box', material: 'metal', colour: '#d4d8de', size: [.045, .78, .012], at: [.27, 1.42, .2] },
    { shape: 'box', material: 'metal', colour: '#b08a3a', size: [.2, .035, .045], at: [.27, 1.02, .2] },
    { shape: 'cylinder', material: 'cloth', colour: '#3a2a1e', size: [.02, .14, .02], at: [.27, .94, .2] }],
  car: [{ shape: 'box', material: 'lacquer', colour: '#1e2630', size: [1.5, .55, 2.1], at: [0, 1.2, -.25] },
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'cylinder', material: 'matte', colour: '#141414', size: [.34, .24, .34], at: [x * .8, .34, z * 1.35], rot: [0, 0, PI / 2] })),
    { shape: 'box', material: 'matte', colour: '#fff2c8', size: [1.4, .12, .04], at: [0, .72, 2.1] }],
  jockey: [
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'cylinder', material: 'cloth', colour: '#4a2c1a', size: [.06, 1.0, .06], at: [x * .2, .52, z * .62] })),
    { shape: 'box', material: 'cloth', colour: '#4a2c1a', size: [.26, .75, .3], at: [0, 1.75, .95], rot: [.55, 0, 0] },
    { shape: 'box', material: 'cloth', colour: '#4a2c1a', size: [.22, .24, .55], at: [0, 2.12, 1.28], rot: [.3, 0, 0] },
    { shape: 'cylinder', material: 'cloth', colour: '#1a1410', size: [.03, .5, .03], at: [0, 1.25, -.95], rot: [.5, 0, 0] },
    { shape: 'box', material: 'cloth', colour: '#e8c83a', size: [.36, .44, .3], at: [0, 1.98, .1], rot: [.5, 0, 0], tint: true },
    { shape: 'sphere', material: 'matte', colour: '#d8a080', size: [.11, .12, .11], at: [0, 2.32, .32] },
    { shape: 'sphere', material: 'cloth', colour: '#c8282a', size: [.12, .08, .12], at: [0, 2.4, .32] }],
  cow: [
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'cylinder', material: 'cloth', colour: '#3a2e26', size: [.075, .72, .075], at: [x * .25, .36, z * .55] })),
    { shape: 'box', material: 'cloth', colour: '#3a2e26', size: [.34, .36, .5], at: [0, 1.28, .92], rot: [.35, 0, 0] },
    { shape: 'box', material: 'matte', colour: '#d8b8a0', size: [.3, .2, .16], at: [0, 1.14, 1.16] },
    ...[-1, 1].map(x => ({ shape: 'cylinder', material: 'enamel', colour: '#ece4cc', size: [.03, .22, .03], at: [x * .19, 1.5, .82], rot: [0, 0, x * -.9] })),
    { shape: 'cylinder', material: 'cloth', colour: '#2a2018', size: [.025, .6, .025], at: [0, .95, -.78], rot: [.25, 0, 0] }],
  sheep: [
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'cylinder', material: 'matte', colour: '#2a2420', size: [.04, .45, .04], at: [x * .18, .22, z * .32] })),
    { shape: 'sphere', material: 'matte', colour: '#2a2420', size: [.13, .15, .2], at: [0, .86, .58] }],
  cap: [{ shape: 'sphere', material: 'cloth', colour: '#2c3a5a', size: [.15, .07, .15], at: [0, 1.66, 0] },
    { shape: 'box', material: 'cloth', colour: '#2c3a5a', size: [.2, .015, .12], at: [0, 1.64, .13] }],
  umbrella: [{ shape: 'lathe', material: 'cloth', colour: '#e8e4dc', size: [.55, .22, .55], at: [.15, 2.0, 0], profile: [[0, 1], [.2, .9], [.6, .45], [1, 0], [.98, -.02], [0, .02]] },
    { shape: 'cylinder', material: 'metal', colour: '#2a2a2e', size: [.012, .7, .012], at: [.15, 1.7, 0] }],
};
const hash = (s, k = 0) => { let h = 2166136261 ^ k; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };

// ---------- characters ----------
// Kinds are presets over four bodies: person, robot, blob and critter.
export const KINDS = {
  person: {}, robot: { body: 'robot' }, blob: { body: 'blob' }, critter: { body: 'critter' },
  alien: { body: 'blob', colour: '#7bd389', antennae: 2, eyes: 3 },
  knight: { outfit: '#8d97a3', outfitMaterial: 'metal', hat: 'helmet', hold: 'sword' },
  wizard: { outfit: '#3d3a8f', robe: true, hat: 'wizard', hold: 'staff', beard: '#e8e4dc' },
  cowboy: { outfit: '#8a5a3a', hat: 'cowboy', trousers: '#3b4a63' },
  detective: { outfit: '#8f7a5a', robe: true, hat: 'fedora' },
  astronaut: { outfit: '#eef0f2', hat: 'space', trousers: '#eef0f2', shoes: '#b9bec4' },
  judge: { outfit: '#1c1c22', robe: true, hair: '#eeeeea', hairStyle: 'wig' },
  chef: { outfit: '#f4f4f0', hat: 'chef', trousers: '#2a2a2a' },
  worker: { outfit: '#f08a24', hat: 'hard-hat', trousers: '#33445a' },
  royal: { outfit: '#7a1f2b', robe: true, hat: 'crown' },
  orc: { skin: '#6a8a4a', outfit: '#4a3a2a', costume: 'field', outfitMaterial: 'cloth', hairStyle: 'bald', build: 'broad', trousers: '#2a2018' },
  nerd: { outfit: '#c8b48a', costume: 'pullover', glasses: '#1a1a1a', hairStyle: 'crop', trousers: '#5a5444', shoes: '#4a3a2a', accessories: ['backpack', 'pens'], build: 'slim' },
  jock: { outfit: '#b8282a', costume: 'field', hat: 'cap', hatColour: '#b8282a', trousers: '#2a3448', shoes: '#f4f4f0', accessories: ['emblem'], accent: '#f4f4f0', build: 'regular' },
  biker: { outfit: '#1a1a1c', outfitMaterial: 'lacquer', costume: 'blazer', beard: '#3a2a1e', hairStyle: 'long', trousers: '#2a3448', shoes: '#141414', accessories: ['headband', 'chain'], accent: '#8a2a2a', build: 'round' },
  hero: { outfit: '#2a4ab8', costume: 'shirt', trousers: '#2a4ab8', shoes: '#c8282a', accessories: ['cape', 'mask', 'emblem'], accent: '#c8282a', build: 'round' },
  prisoner: { outfit: '#e8782a', costume: 'shirt', trousers: '#e8782a', shoes: '#f4f4f0', accessories: ['cuffs'] },
  villager: { outfit: '#7a5a3a', costume: 'field', trousers: '#4a3a2a', hat: 'cap', hatColour: '#5a4a3a', hold: 'pitchfork' },
  mover: { outfit: '#2a6a4a', costume: 'field', hat: 'cap', hatColour: '#2a6a4a', trousers: '#2a2f3a', accessories: ['gloves'] },
  guide: { outfit: '#2a2a2e', robe: true, hold: 'lantern', hairStyle: 'bun', hair: '#d8d8d0', accessories: ['necklace'] },
  ghost: { body: 'blob', colour: '#e8eef8' },
  golfer: { outfit: '#f4d8e0', costume: 'shirt', hat: 'cap', hatColour: '#f4f4f0', trousers: '#c8c0a8', shoes: '#f4f4f0' },
  caddie: { outfit: '#f4f4f0', costume: 'field', hat: 'cap', hatColour: '#2a4a2a', trousers: '#2a3a2a' },
  gnu: { body: 'critter', colour: '#6b6158', horns: true },
  duck: { body: 'blob', colour: '#f3d33b', beak: true }
};
const SKINS = ['#f1c7a5', '#e0ac85', '#c68863', '#8d5a3c', '#5e3b28'];
const OUTFITS = ['#3b6ea8', '#b8433a', '#4f8a5b', '#d6a23a', '#6b4f9a', '#2f2f38', '#c46a8e', '#3c8c94',
  '#9b5331', '#2c495e', '#a4395e', '#6a7645', '#5066a1', '#cf7654', '#246758', '#82597a', '#998565'];
const HAIR = ['#2a1c14', '#5a3a1e', '#b8863b', '#1a1a1a', '#8a8a8a', '#a0412a'];

// Reserve distinct wardrobe colours for principals across the whole reel, not
// just the current shot. Uniformed roles and authored colours take precedence.
export function wardrobe(cast, seed = '') {
  const ids = [...new Set(cast.filter(c => !c.count && (!c.kind || c.kind === 'person')).map(c => c.id))].sort();
  const assigned = new Map(), used = new Set();
  for (const id of ids) {
    if (used.size === OUTFITS.length) used.clear();
    let i = Math.floor(hash(`${seed}:${id}`, 2) * OUTFITS.length);
    while (used.has(i)) i = (i + 1) % OUTFITS.length;
    used.add(i);
    assigned.set(id, OUTFITS[i]);
  }
  return assigned;
}

export function dress(actor, seed = '', assigned) {
  const base = KINDS[actor.kind || 'person'];
  if (!base) throw Error(`Unknown cast kind "${actor.kind}"; use ${Object.keys(KINDS).join(', ')}`);
  if (actor.performer && !Object.hasOwn(performers, actor.performer))
    throw Error(`Unknown performer "${actor.performer}"; use ${Object.keys(performers).join(', ')}`);
  const k = { ...performers[actor.performer], ...base, ...actor };
  const pick = (list, salt) => list[Math.floor(hash(`${seed}:${actor.id}`, salt) * list.length)];
  k.body ||= 'person';
  if (k.body === 'person') {
    k.portrait ||= pick(Object.keys(portraits), 4);
    if (!Object.hasOwn(portraits, k.portrait)) throw Error(`Unknown portrait "${k.portrait}"`);
    k.traits = portraits[k.portrait];
    k.hairStyle ||= pick(['short', 'short', 'crop', 'long', 'bun', 'curly', 'ponytail'], 5);
    k.eyeColour ||= pick(EYES, 7);
    k.build ||= pick(['round', 'slim', 'regular', 'regular'], 8);
    const uniform = k.tie || k.robe || k.outfitMaterial || (k.kind && k.kind !== 'person');
    k.costume ||= uniform ? 'shirt' : pick(costumes, 9);
    if (!costumes.includes(k.costume)) throw Error(`Unknown costume "${k.costume}"; use ${costumes.join(', ')}`);
  }
  k.skin ||= pick(SKINS, 1);
  // A sports kit: a team colour (shirt and socks, white shorts) or each part named, e.g. a keeper.
  if (k.kit) {
    const c = typeof k.kit === 'string' ? { shirt: k.kit } : k.kit;
    if (!c.shirt) throw Error(`${actor.id}: kit needs a shirt colour`);
    Object.assign(k, { outfit: c.shirt, shorts: c.shorts || '#f4f4f0', socks: c.socks || c.shirt, trousers: k.skin, robe: false, hat: c.hat || 'none', costume: 'shirt',
      shoes: c.boots || '#141414', hold: k.hold, tie: false });
  }
  k.outfit ||= k.colour || assigned?.get(actor.id) || pick(OUTFITS, 2);
  k.colour ||= k.outfit;
  k.hair ||= pick(HAIR, 3);
  k.trousers ||= '#2b2f3a';
  k.shoes ||= '#1d1713';
  k.scale ??= 1;
  return k;
}

// Builds a character under node `root`; `pose(t)` returns the joint state the director computes.
export function character(b, root, k, pose) {
  const { node, part } = b;
  const skinMat = 'skin', s = k.scale;
  const eyes = (head, y, z, spread, r, count = 2) => {
    for (let i = 0; i < count; i++) {
      const x = count === 3 ? (i - 1) * spread : (i ? -spread : spread);
      const lift = count === 3 && i === 1 ? .05 : 0;
      if (k.body === 'critter' || k.beak) {
        const socket = node(head, M([x,y+lift,z], [-.25,Math.sign(x)*(k.beak ? .24 : .52),0], [r,r*.94,r*.76]));
        part(socket, 'sphere', 'enamel', '#fbfbf6');
        const gaze = node(socket, t => M(undefined, [-pose(t).pupil[1]*.22,pose(t).pupil[0]*.32,0]));
        part(gaze, 'sphere', 'wet', '#251914', [0,0,.81], [.63,.69,.24]);
        if (!k.simple) part(gaze, 'sphere', 'wet', '#ffffff', [-.19,.19,1.01], [.082,.082,.04], undefined, 1);
        for (const upper of [true,false]) {
          const lid = node(socket, t => {
            const blink = pose(t).blink, angle = (upper ? .59 : .43)*(1-blink);
            return M(undefined, [(upper ? -angle : PI+angle) + .09*blink,0,0]);
          });
          const size = upper ? 1.12 : 1.1;
          part(lid, 'lathe', 'cloth', shade(k.colour, upper ? .88 : 1), undefined, [size,size,size], undefined, 0, 'eyelid');
        }
        continue;
      }
      const lid = node(head, t => { const p = pose(t); return M([x, y + lift, z], [0, 0, 0], [1, max(.08, 1 - p.blink), 1]); });
      part(lid, 'sphere', 'enamel', '#fbfbf6', [0, 0, 0], [r, r, r * .7]);
      const pupil = node(lid, t => { const p = pose(t); return M([p.pupil[0] * r * .45, p.pupil[1] * r * .4, r * .55]); });
      part(pupil, 'sphere', 'lacquer', '#15110f', [0, 0, 0], [r * .55, r * .55, r * .4]);
    }
  };
  const mouth = (head, y, z, w) => {
    const m = node(head, t => M([0, y, z], [0, 0, 0], [1, .2 + 2.4 * pose(t).mouth, 1]));
    part(m, 'box', 'matte', '#3a1a16', [0, 0, 0], [w, .02, .02]);
  };
  if (k.body === 'person') {
    const bias = k.simple ? 0 : hash(k.id, 15) - .5;
    const hips = node(root, t => {
      const p = pose(t);
      return M([.022 * bias + .026 * (p.support || 0), .86 + p.bob - p.crouch, 0],
        [p.lean, p.twist, p.sway + .024 * bias]);
    });
    const wide = k.build === 'round' ? 1.3 : k.build === 'slim' ? .88 : 1;
    if (k.robe) part(node(root, t => M([0, .02, 0], [pose(t).lean * .3, pose(t).twist, 0])), 'lathe', 'cloth', k.outfit, [0, 0, 0], [wide * 1.05, 1.32, wide * 1.05], undefined, 0, 'robe');
    const chest = k.simple ? hips : node(hips, t => {
      const breath = pose(t).breath || 0;
      return M(undefined, undefined, [1,1 + breath,1 + 1.5 * breath]);
    });
    dressTorso(b, chest, k, wide, shade);
    const neck = node(hips, t => M([0, .64, 0], look(pose(t).head)));
    part(hips, 'lathe', skinMat, k.skin, [0, .66, -.01], [.067, .12, .068], undefined, 0,
      [[1.34,-.5],[1,-.21],[.94,.06],[1.16,.39],[1.23,.6],[0,.65]]);
    part(hips, 'torus', k.outfitMaterial || 'cloth', shade(k.outfit, .78), [0, .625, 0], [.11, .3, .1]);
    face(b, neck, k, pose);
    hairdo(b, neck, k, pose);
    if (k.beard && k.hat !== 'helmet') beard(b, neck, k);
    accessorise(b, hips, neck, k, wide, pose);
    for (const side of [1, -1]) {
      const right = side < 0;
      const flex = p => right ? p.elbowR : p.elbowL;
      // Equal-length links: splitting the bend about the authored arm angle
      // keeps the wrist on the same ray and preserves the prop's orientation.
      const shoulder = node(hips, t => {
        const p = pose(t), a = right ? p.armR : p.armL;
        return M([side * .25 * wide, .53 - side * .012 * bias, 0], [flex(p) / 2 - a[0], a[2] || 0, side * a[1]]);
      });
      const elbow = node(shoulder, t => M([0, -.29, 0], [-flex(pose(t)), 0, 0]));
      if (k.simple) {
        for (const [joint, sleeve] of [[shoulder, 'upperSleeve'], [elbow, 'forearm']])
          part(joint, 'lathe', k.outfitMaterial || 'cloth', k.outfit, undefined, undefined, undefined, 0, sleeve);
      } else {
        const sleeve = part(shoulder, 'anatomy', k.outfitMaterial || 'cloth', k.outfit, undefined, undefined, undefined, 0, 'arm');
        sleeve.bend = t => -flex(pose(t));
      }
      const hand = node(elbow, t => M([0, -.29, 0], [flex(pose(t)) / 2, 0, 0]));
      if (k.cuffed) part(hand, 'torus', 'metal', '#c8ccd2', [0, .03, 0], [.05, .1, .05]);
      if (k.simple) mitten(b, hand, k.gloves || k.skin, side, t => pose(t).gun || 0);
      else {
        const grip = right ? k.hold && k.hold !== 'none' : k.holdLeft;
        const palm = part(hand, 'anatomy', k.gloves ? 'cloth' : 'skin', k.gloves || k.skin, undefined, [side,1,1], undefined, 0, 'hand');
        palm.bend = t => grip ? -1.25 : pose(t).gun || 0;
      }
      if (right && k.hold && k.hold !== 'none') held(b, hand, k.hold, k, pose, right);
      if (!right && k.holdLeft) held(b, hand, k.holdLeft, k, pose, right);
      let lastPose, solved;
      const angles = t => {
        const p = pose(t);
        if (p === lastPose) return solved;
        lastPose = p;
        if (!p.feet) {
          solved = right ? [p.legR, p.kneeR] : [p.legL, p.kneeL];
          return solved;
        }
        const [z,lift] = p.feet[+right], down = .816 + p.bob - p.crouch - lift;
        const dist = min(.82, max(.041, Math.hypot(down,z)));
        const bend = Math.acos(max(-1, min(1, (dist*dist - .43**2 - .39**2) / (2*.43*.39))));
        solved = [Math.atan2(z,down) + Math.atan2(.39*sin(bend),.43+.39*cos(bend)), bend];
        return solved;
      };
      const hip = node(root, t => {
        const p = pose(t);
        return M([side * .11 * wide, .86 + p.bob - p.crouch, 0], [-angles(t)[0], 0, 0]);
      });
      const knee = node(hip, t => M([0, -.43, 0], [angles(t)[1], 0, 0]));
      if (!k.robe && k.simple) {
        part(hip, 'lathe', 'cloth', k.trousers, undefined, [min(1,wide),1,1], undefined, 0, 'thigh');
        part(knee, 'lathe', 'cloth', k.trousers, undefined, undefined, undefined, 0, 'trouser');
      } else if (!k.robe) {
        const leg = part(hip, 'anatomy', 'cloth', k.trousers, undefined, [min(1,wide),1,1], undefined, 0, 'leg');
        leg.bend = t => angles(t)[1];
      }
      const ankle = node(knee, t => {
        const [thigh, bend] = angles(t);
        return M([0, -.39, 0], [pose(t).feet ? thigh - bend : 0, 0, 0]);
      });
      part(ankle, 'costume', 'lacquer', k.shoes, undefined, undefined, undefined, 0, { costume: 'shoe', simple: k.simple });
      if (k.shorts) {
        part(hip, 'lathe', 'cloth', k.shorts, undefined, [min(1, wide) * 1.14, .5, 1.14], undefined, 0, 'thigh');
        part(knee, 'lathe', 'cloth', k.socks, [0, -.05, 0], [1.08, .86, 1.08], undefined, 0, 'trouser');
      }
    }
    return 1.95 * s;
  }
  if (k.body === 'robot') {
    const hips = node(root, t => { const p = pose(t); return M([0, .62 + p.bob - p.crouch, 0], [p.lean, p.twist, p.sway]); });
    part(hips, 'box', 'enamel', k.outfit, [0, .32, 0], [.62, .62, .44]);
    part(hips, 'box', 'metal', '#c9ced6', [0, .32, .225], [.34, .22, .02]);
    for (let i = 0; i < 3; i++) part(hips, 'sphere', 'enamel', ['#ff5a4f', '#ffd24a', '#5ae08a'][i], [-.1 + i * .1, .32, .24], [.03, .03, .02], undefined, t => .8 + .6 * ((t * 2 + i * .7) % 1 > .5));
    const neck = node(hips, t => M([0, .66, 0], look(pose(t).head)));
    part(neck, 'cylinder', 'metal', '#8b929c', [0, .03, 0], [.08, .08, .08]);
    part(neck, 'box', 'enamel', k.outfit, [0, .22, 0], [.52, .36, .4]);
    part(neck, 'box', 'lacquer', '#111a22', [0, .22, .2], [.42, .26, .02]);
    for (const x of [-.1, .1]) {
      const lid = node(neck, t => M([x, .24, .215], [0, 0, 0], [1, max(.1, 1 - pose(t).blink), 1]));
      part(lid, 'box', 'matte', k.eyeColour || '#6ff2ff', [0, 0, 0], [.07, .09, .01], undefined, t => 2.2);
    }
    const m = node(neck, t => M([0, .13, .215], [0, 0, 0], [1, .3 + 2 * pose(t).mouth, 1]));
    part(m, 'box', 'matte', k.eyeColour || '#6ff2ff', [0, 0, 0], [.16, .02, .01], undefined, 1.6);
    part(neck, 'cylinder', 'metal', '#8b929c', [0, .5, 0], [.015, .2, .015]);
    part(neck, 'sphere', 'enamel', '#ff5a4f', [0, .62, 0], [.045, .045, .045], undefined, t => 1 + sin(t * 5));
    for (const side of [1, -1]) {
      const right = side < 0;
      const shoulder = node(hips, t => { const a = right ? pose(t).armR : pose(t).armL; return M([side * .37, .55, 0], [-a[0], a[2] || 0, side * a[1]]); });
      part(shoulder, 'cylinder', 'metal', '#9aa1ab', [0, -.25, 0], [.05, .5, .05]);
      const hand = node(shoulder, M([0, -.52, 0]));
      part(hand, 'torus', 'metal', '#9aa1ab', [0, 0, 0], [.09, .12, .09], [PI / 2, 0, 0]);
      if (right && k.hold && k.hold !== 'none') held(b, hand, k.hold, k, pose, right);
      const hip = node(root, t => { const p = pose(t); return M([side * .16, .62 + p.bob - p.crouch, 0], [-(right ? p.legR : p.legL), 0, 0]); });
      part(hip, 'cylinder', 'metal', '#8b929c', [0, -.28, 0], [.06, .56, .06]);
      part(hip, 'box', 'enamel', k.outfit, [0, -.58, .04], [.16, .08, .26]);
    }
    return 1.72 * s;
  }
  if (k.body === 'blob') {
    const body = node(root, t => { const p = pose(t); const q = p.squash; return M([0, .45 * q + p.bob, 0], [p.lean, p.twist, p.sway], [1 / Math.sqrt(q), q, 1 / Math.sqrt(q)]); });
    part(body, 'sphere', 'lacquer', k.colour, [0, 0, 0], [.46, .45, .44]);
    const head = node(body, t => M([0, 0, 0], look(pose(t).head)));
    eyes(head, .16, .33, .13, .1, k.eyes || 2);
    mouth(head, -.02, .43, .1);
    if (k.beak) part(head, 'lathe', 'enamel', '#f08a24', [0, .02, .42], [.08, .18, .05], [PI / 2, 0, 0], 0, 'cone');
    for (let i = 0; i < (k.antennae || 0); i++) {
      const x = (i - (k.antennae - 1) / 2) * .2;
      part(head, 'cylinder', 'lacquer', k.colour, [x, .5, 0], [.02, .22, .02], [0, 0, -x]);
      part(head, 'sphere', 'enamel', '#ffe680', [x * 1.25, .62, 0], [.05, .05, .05], undefined, 1.2);
    }
    for (const side of [1, -1]) {
      const foot = node(root, t => { const p = pose(t); return M([side * .2, .05, (side < 0 ? p.legR : p.legL) * .2]); });
      part(foot, 'sphere', 'lacquer', k.feet || k.colour, [0, 0, .05], [.12, .06, .16]);
      const arm = node(body, t => { const a = side < 0 ? pose(t).armR : pose(t).armL; return M([side * .42, .02, 0], [-a[0], 0, side * (a[1] - .4)]); });
      part(arm, 'sphere', 'lacquer', k.colour, [0, -.12, 0], [.07, .16, .07]);
      if (side < 0 && k.hold && k.hold !== 'none') held(b, node(arm, M([0, -.26, 0])), k.hold, k);
    }
    return .95 * s;
  }
  if (k.body === 'critter') {
    const trunk = t => {
      const p = pose(t), load = p.support || 0;
      return M([.022 * load, .55 + p.bob - p.crouch + (p.breath || 0), -.022], [p.lean, p.twist, p.sway - .035 * load]);
    };
    const body = node(root, trunk);
    part(body, k.simple ? 'sphere' : 'anatomy', 'cloth', k.colour, [0, 0, 0], [.32, .3, .52], undefined, 0, k.simple ? undefined : 'pelt');
    const neck = node(body, t => M([0, .12, .42], look(pose(t).head)));
    part(neck, 'sphere', 'cloth', k.colour, [0, .16, .14], [.2, .2, .26]);
    part(neck, 'sphere', 'cloth', k.muzzle || '#2b2420', [0, .1, .36], [.11, .09, .08]);
    eyes(neck, .221, .327, .093, .049);
    for (const side of [1, -1]) {
      part(neck, 'sphere', 'cloth', k.colour, [side*.185,.235,.05], [.098,.042,.035], [0,0,side*.23]);
      if (k.horns) part(neck, 'portrait', 'enamel', '#e8e0cc', [side*.102,.29,.122], [side,1,1], undefined, 0,
        { feature: 'horn', simple: k.simple });
      for (const end of [1, -1]) {
        if (!k.simple) {
          paw(b, root, trunk, pose, k, side, end);
          continue;
        }
        const leg = node(body, t => { const p = pose(t); const swing = (end > 0 ? p.legL : p.legR) * (side * end); return M([side * .18, -.1, end * .32], [-swing, 0, 0]); });
        part(leg, 'cylinder', 'cloth', k.legs || '#3b332d', [0, -.24, 0], [.05, .48, .05]);
      }
    }
    const tail = node(body, t => M([0, .1, -.5], [-1.13 + .17 * sin(t * 6 + hash(k.id) * 9) + (pose(t).follow || 0),
      .42 * (pose(t).support || 0), 0]));
    part(tail, 'lathe', 'cloth', k.colour, undefined, [.045,.38,.045], undefined, 0, [[1,0],[.85,.4],[.56,.78],[0,1]]);
    return 1.15 * s;
  }
  throw Error(`Unknown body "${k.body}"`);
}

// Planar FABRIK. Seed opposite folds for the elbow and stifle on every
// sample, so a cut or a backwards seek cannot flip a hock.
function paw(b, root, trunk, pose, k, side, end) {
  const lengths = [.19,.18,.125];
  let last, joints;
  const solve = t => {
    if (last === t) return joints;
    const m = trunk(t), p = pose(t);
    const anchor = i => m[12+i] + side*.18*m[i] - .1*m[4+i] + end*.31*m[8+i];
    const [z,h] = p.feet?.[+(side*end < 0)] || [0,0];
    const hip = [anchor(1), anchor(2)], toe = [.041 + h, end*.31 + .016 + z];
    const q = [hip, [hip[0]-.16,hip[1]-.09*end], [toe[0]+.11,toe[1]-.065], toe];
    const reach = (i,j,d) => {
      const y = q[i][0]-q[j][0], z = q[i][1]-q[j][1], s = d / (Math.hypot(y,z) || 1);
      q[i] = [q[j][0]+s*y, q[j][1]+s*z];
    };
    for (let pass = 0; pass < 5; pass++) {
      q[3] = toe;
      for (let i = 2; i >= 0; i--) reach(i,i+1,lengths[i]);
      q[0] = hip;
      for (let i = 0; i < 3; i++) reach(i+1,i,lengths[i]);
    }
    last = t;
    joints = q.map(([y,z],i) => M([anchor(0),y,z], [i === 3 ? 0 : Math.atan2(z-q[i+1][1],y-q[i+1][0]),0,0]));
    return joints;
  };
  const colour = k.legs || k.colour;
  for (let i = 0; i < 3; i++) {
    const joint = b.node(root, t => solve(t)[i]), r = [.076,.056,.037][i];
    b.part(joint, 'lathe', 'cloth', colour, undefined, [r,lengths[i],r], undefined, 0,
      [[0,-1.14],[.61,-1],[.65,-.75],[.94,-.35],[1,0],[.75,.17],[0,.26]]);
  }
  b.part(b.node(root, t => solve(t)[3]), 'sphere', 'cloth', colour, [0,0,.027], [.057,.042,.085]);
}

export const HEAD = { w: .185, h: .42, d: .205 };
const HEAD_PROFILE = [[0, 0], [.42, .01], [.62, .07], [.74, .16], [.82, .28], [.9, .42], [.97, .56], [1, .68], [.98, .78], [.9, .88], [.72, .95], [.42, .99], [0, 1]];
PROFILES.head = HEAD_PROFILE;
PROFILES.beard = [[0, .62], [.62, .66], [.86, .56], [.9, .4], [.72, .12], [.38, -.05], [0, -.08]];
const EYES = ['#4a2e1a', '#3a5a8a', '#4a6a3a', '#6a4a2a', '#2a2a2a'];
// Darken (f < 1) or lighten (f > 1) a hex colour.
export const shade = (c, f) => '#' + c.slice(1).match(/../g).map(n => Math.round(min(255, parseInt(n, 16) * f)).toString(16).padStart(2, '0')).join('');
const blend = (a, z, f) => '#' + a.slice(1).match(/../g).map((n, i) => Math.round(parseInt(n, 16) * (1 - f) + parseInt(z.slice(1 + i * 2, 3 + i * 2), 16) * f).toString(16).padStart(2, '0')).join('');

function face(b, head, k, pose) {
  if (k.hat === 'helmet') return;
  const { part, node } = b, { h } = HEAD, skin = k.skin;
  const { traits, simple } = k, [, , , , spacing, tilt] = traits;
  part(head, 'portrait', 'skin', skin, undefined, undefined, undefined, 0, { traits, simple });
  for (const side of [-1, 1]) {
    const x = side * spacing;
    const eyeY = .5 + side * (traits[0] - .92) * .018;
    const surfaceZ = surface(x, eyeY, traits) - .005;
    const eye = node(head, M([x, h * eyeY, surfaceZ], [0, side * .23, 0]));
    if (simple) {
      const dot = node(eye, t => M(undefined, undefined, [1, max(.04, 1 - pose(t).blink), 1]));
      part(dot, 'sphere', 'matte', '#251914', undefined, [.019, .016, .013]);
      continue;
    }
    // Rotate the iris and both lids in the same unit socket before scaling it.
    // The eye never flattens during a blink, even in profile.
    const socket = node(eye, M(undefined, undefined, [.038, .027, .02]));
    part(socket, 'sphere', 'enamel', '#f6f3ec');
    const look = node(socket, t => M(undefined, [-pose(t).pupil[1] * .24, pose(t).pupil[0] * .32, 0]));
    part(look, 'lathe', 'wet', k.eyeColour, [0,0,.96], [.46,.12,.63], [PI/2,0,0], 0,
      [[1,-1],[.95,-.23],[.72,.24],[.51,.48],[0,.4]]);
    part(look, 'sphere', 'wet', '#0e0b0a', [0,0,1.011], [.24,.34,.024]);
    part(look, 'sphere', 'cornea', '#283044', [0,0,.82], [.49,.65,.259]);
    part(look, 'sphere', 'wet', '#ffffff', [-.12,.17,1.057], [.072,.095,.032], undefined, 1.7);
    for (const upper of [true, false]) {
      const lid = node(socket, t => {
        const p = pose(t), doubt = (side < 0 ? 1 : .25) * p.doubt;
        const angle = upper ? .44 + .36 * p.surprise - .29 * doubt : .41 + .14 * p.surprise - .15 * doubt;
        const open = (1 - p.blink) * angle;
        return M(undefined, [(upper ? -open : PI + open) + .12 * p.blink, 0, 0]);
      });
      const r = upper ? 1.15 : 1.13;
      part(lid, 'lathe', 'skin', shade(skin, upper ? .83 : .96), undefined, [r,r,r], undefined, 0, 'eyelid');
      if (upper) part(lid, 'lathe', 'matte', shade(k.brows || k.hair, .7), undefined, [r,r,r], undefined, 0,
        [[.98,0],[1.01,.012],[1.006,.072],[.98,.079]]);
      else part(lid, 'lathe', 'wet', blend(skin, '#fff4ef', .37), undefined, [r,r,r], undefined, 0,
        [[.89,-.014],[.992,-.012],[1.006,.004],[1,.02]]);
    }
    const browZ = surface(x, .608, traits) + .002;
    const brow = node(head, t => {
      const p = pose(t), lift = .006 * p.surprise + (side > 0 ? .005 : -.002) * p.doubt;
      return M([x, h * .608 + lift, browZ], [0, 0, -side * tilt + .045 * p.doubt]);
    });
    part(brow, 'portrait', 'matte', shade(k.brows || k.hair, .8), undefined, undefined, undefined, 0, { traits, feature: 'brow', side });
    part(head, 'sphere', 'skin', blend(skin, '#bb5252', .09), [side * .165, h * .45, -.015], [.024, .048, .032], [0, side * .3, 0]);
  }
  if (k.glasses) {
    const frame = typeof k.glasses === 'string' ? k.glasses : '#30252a';
    for (const side of [-1, 1]) {
      part(head, 'portrait', 'lacquer', frame, [side * spacing, h * .5, .205], undefined, [0, side * .16, 0], 0, { feature: 'frame', simple });
      part(head, 'box', 'lacquer', frame, [side * (.17 + spacing + .055) / 2, .216, .096],
        [.008, .011, .212], [0, -side * Math.atan((.17 - spacing - .055) / .2), 0]);
    }
    part(head, 'box', 'lacquer', frame, [0,.218,.214], [2 * (spacing - .05),.009,.01]);
  }
  const lip = blend(skin, '#a8504a', .42);
  const mouth = node(head, t => {
    const shape = pose(t).lips || 0;
    return M([0,h*.22,.003*max(shape,0)], [0,0,.12*(traits[0]-.96)], [1-.17*shape,1,1]);
  });
  for (const feature of simple ? ['inside'] : ['upper', 'inside', 'lower']) {
    const inside = feature === 'inside';
    const piece = part(mouth, 'portrait', inside ? 'matte' : 'skin', inside ? '#511e21' : lip,
      undefined, undefined, undefined, 0, { traits, feature });
    piece.jaw = t => pose(t).mouth;
  }
}

function beard(b, head, k) {
  b.part(head, 'portrait', 'matte', k.beard, undefined, undefined, undefined, 0,
    { traits: k.traits, beard: k.beardLength || 'long', simple: k.simple });
  b.part(head, 'sphere', 'matte', k.beard, [0, HEAD.h * .27, surface(0, .27, k.traits) + .006], [.055, .014, .018]);
}
// A mitten with a thumb; `gun` (0-1) points the index finger and raises the thumb.
function mitten(b, hand, colour, side, gun) {
  const { part, node } = b;
  part(hand, 'sphere', 'skin', colour, [0, -.01, 0], [.05, .065, .035]);
  const thumb = node(hand, t => M([-side * .045, -.01, .02], [-.6 + gun(t) * 1.6, 0, side * .5 * (1 - gun(t))]));
  part(thumb, 'cylinder', 'skin', colour, [0, -.025, 0], [.016, .05, .016]);
  const index = node(hand, t => M([side * .012, -.06, .012], [0, 0, 0], [1, max(.05, gun(t)), 1]));
  part(index, 'cylinder', 'skin', colour, [0, -.04, 0], [.015, .08, .015]);
}

function hairdo(b, head, k, pose) {
  const { part } = b, { w, h, d } = HEAD;
  const hat = k.hat || 'none', hidden = hat === 'space' || hat === 'helmet', covered = !['none', 'headset'].includes(hat);
  const style = k.hairStyle;
  if (style !== 'bald' && !hidden) {
    part(head, 'portrait', 'matte', k.hair, undefined, undefined, undefined, 0,
      { traits: k.traits, hair: style, covered, simple: k.simple });
    if (style === 'wig') { for (const x of [-1, 1]) for (let i = 0; i < 3; i++) part(head, 'torus', 'cloth', k.hair, [x * (w + .045), h * (.52 - i * .16), -.03], [.05, .12, .05], [0, 0, PI / 2]); }
    else {
      if (style === 'bun' && !covered) part(head, 'sphere', 'cloth', k.hair, [0, h * 1.02, -d * .55], [.085, .08, .085]);
      if (style === 'ponytail') {
        const tail = b.node(head, t => M([0, h * .7, -d - .03], [.35 + (pose(t).follow || 0), 0, -.1 * (pose(t).support || 0)]));
        part(tail, 'sphere', 'cloth', shade(k.hair, .8), [0, 0, 0], [.03, .03, .03]);
        part(tail, 'lathe', 'cloth', k.hair, [0, -.3, 0], [.06, .3, .06], undefined, 0, [[0, 0], [.5, .1], [1, .7], [0, 1]]);
      }
    }
  }
  const brim = (r, h, c, m = 'cloth') => part(head, 'cylinder', m, c, [0, .36, 0], [r, h, r]);
  switch (hat) {
    case 'none': break;
    case 'balaclava': part(head, 'sphere', 'cloth', k.hatColour || '#141418', [0, .12, -.005], [.205, .235, .215]); part(head, 'box', 'cloth', '#d8a080', [0, .135, .19], [.16, .05, .03]); break;
    case 'cap': part(head, 'lathe', 'cloth', k.hatColour || '#c8302c', [0, .28, -.01], [.215, .175, .238], undefined, 0, 'dome'); part(head, 'box', 'cloth', shade(k.hatColour || '#c8302c', .85), [0, .295, .23], [.22, .015, .16], [-.12, 0, 0]); break;
    case 'top': brim(.3, .02, '#1a1a1e'); part(head, 'cylinder', 'cloth', '#1a1a1e', [0, .55, 0], [.205, .38, .215]); break;
    case 'cowboy': brim(.38, .025, k.hatColour || '#6b4a2b'); part(head, 'sphere', 'cloth', k.hatColour || '#6b4a2b', [0, .42, 0], [.17, .16, .2]); break;
    case 'fedora': brim(.32, .02, k.hatColour || '#3a3530'); part(head, 'cylinder', 'cloth', k.hatColour || '#3a3530', [0, .47, 0], [.19, .2, .19]); part(head, 'cylinder', 'cloth', '#151312', [0, .4, 0], [.195, .05, .195]); break;
    case 'helmet': part(head, 'sphere', 'metal', '#a8b0ba', [0, .23, 0], [.25, .26, .25]); part(head, 'box', 'lacquer', '#111111', [0, .23, .22], [.26, .04, .06]); part(head, 'lathe', 'cloth', '#b8322c', [0, .48, 0], [.05, .2, .05], [0, 0, 0], 0, 'cone'); break;
    case 'wizard': brim(.36, .02, k.outfit); part(head, 'lathe', 'cloth', k.outfit, [0, .37, 0], [.24, .72, .24], [-.18, 0, .1], 0, 'cone'); break;
    case 'crown': part(head, 'cylinder', 'metal', '#e6b43c', [0, .4, 0], [.205, .12, .215]); for (let i = 0; i < 6; i++) part(head, 'lathe', 'metal', '#e6b43c', [.19 * cos(i * PI / 3), .46, .2 * sin(i * PI / 3)], [.035, .1, .035], undefined, 0, 'cone'); break;
    case 'chef': part(head, 'cylinder', 'cloth', '#fbfbf6', [0, .47, 0], [.21, .26, .22]); part(head, 'sphere', 'cloth', '#fbfbf6', [0, .62, 0], [.24, .12, .24]); break;
    case 'hard-hat': part(head, 'lathe', 'enamel', '#f3c623', [0, .28, -.01], [.235, .19, .255], undefined, 0, 'dome'); part(head, 'cylinder', 'enamel', '#f3c623', [0, .285, 0], [.285, .015, .3]); break;
    case 'headset': for (let i = 0; i <= 8; i++) { const a = i * PI / 8; part(head, 'box', 'lacquer', '#222222', [.245 * cos(a), .21 + .25 * sin(a), -.02], [.035, .1, .05], [0, 0, a]); } for (const x of [-.225, .225]) part(head, 'sphere', 'lacquer', '#222222', [x, .2, 0], [.05, .08, .08]); part(head, 'box', 'lacquer', '#222222', [-.17, .1, .12], [.02, .02, .2], [0, -.6, 0]); break;
    case 'space': part(head, 'sphere', 'glass', '#dfefff', [0, .21, 0], [.32, .32, .32]); part(head, 'cylinder', 'metal', '#c9ced6', [0, -.04, 0], [.27, .06, .27]); break;
    default: throw Error(`Unknown hat "${hat}"`);
  }
}

// A node at the hand that cancels the hand's rotation, so a long prop stays upright in the world.
function upright(b, hand) {
  return b.node(hand, t => {
    const m = hand.at(t), c = [0, 1, 2].map(j => { const v = [m[j * 4], m[j * 4 + 1], m[j * 4 + 2]], l = Math.hypot(...v) || 1; return v.map(x => x / l); });
    return [c[0][0], c[1][0], c[2][0], 0, c[0][1], c[1][1], c[2][1], 0, c[0][2], c[1][2], c[2][2], 0, 0, 0, .04, 1];
  });
}
// Accessories a scene calls for, worn over the costume. `accent` colours them.
export const ACCESSORIES = ['cape', 'mask', 'emblem', 'backpack', 'scarf', 'chain', 'necklace', 'headband', 'earrings', 'pens', 'gloves', 'cuffs', 'badge', 'apron', 'sash'];
function accessorise(b, hips, neck, k, wide, pose) {
  const part = (n, ...a) => b.part(n, ...a), c = k.accent || '#c8282a';
  for (const a of k.accessories || []) {
    if (!ACCESSORIES.includes(a)) throw Error(`${k.id}: unknown accessory "${a}"; use ${ACCESSORIES.join(', ')}`);
    if (a === 'cape') { const cape = b.node(hips, t => M([0, .58, -.15 * wide], [.12 + .25 * pose(t).lean + .05 * sin(t * 3), 0, 0])); part(cape, 'box', 'cloth', c, [0, -.42, 0], [.52 * wide, .86, .02]); }
    if (a === 'mask') part(neck, 'box', 'cloth', k.maskColour || '#141418', [0, .155, .19], [.215, .055, .03]);
    if (a === 'emblem') { part(hips, 'box', 'cloth', c, [0, .4, .15 * wide + .025], [.15, .15, .02], [0, 0, PI / 4]); part(hips, 'box', 'cloth', k.outfit, [0, .4, .155 * wide + .025], [.07, .07, .02], [0, 0, PI / 4]); }
    if (a === 'backpack') { part(hips, 'box', 'cloth', k.packColour || '#3a5a8a', [0, .32, -.2 * wide], [.32, .4, .15]); for (const x of [-.11, .11]) part(hips, 'box', 'cloth', '#2a2a2a', [x, .4, .02], [.03, .3, .27 * wide]); }
    if (a === 'scarf') { part(hips, 'torus', 'cloth', c, [0, .6, 0], [.13, .32, .12]); part(hips, 'box', 'cloth', c, [.06, .42, .13 * wide], [.06, .3, .02]); }
    if (a === 'chain') part(hips, 'torus', 'metal', '#c8ccd2', [0, .56, .03], [.12, .04, .12], [.35, 0, 0]);
    if (a === 'necklace') { part(hips, 'torus', 'metal', '#e8c23a', [0, .57, .03], [.11, .035, .11], [.35, 0, 0]); part(hips, 'sphere', 'enamel', c, [0, .5, .12 * wide], [.025, .025, .015]); }
    if (a === 'headband') part(neck, 'torus', 'cloth', c, [0, .23, -.01], [.2, .1, .21]);
    if (a === 'earrings') for (const x of [-.19, .19]) part(neck, 'sphere', 'metal', '#e8c23a', [x, .07, .01], [.018, .018, .018]);
    if (a === 'pens') for (let i = 0; i < 3; i++) part(hips, 'cylinder', 'lacquer', ['#2a4ab8', '#c8282a', '#1a1a1a'][i], [.08 + i * .025, .46, .15 * wide + .025], [.008, .1, .008]);
    if (a === 'gloves') k.gloves ||= '#3a3a3a';
    if (a === 'cuffs') k.cuffed = true;
    if (a === 'badge') part(hips, 'box', 'metal', '#e8c23a', [-.1, .44, .15 * wide + .025], [.06, .07, .015]);
    if (a === 'apron') part(hips, 'box', 'cloth', c, [0, .12, .15 * wide + .03], [.36 * wide, .6, .02]);
    if (a === 'sash') part(hips, 'box', 'cloth', c, [0, .32, .15 * wide + .025], [.08, .62, .02], [0, 0, .7]);
  }
}
// A blocky low-resolution photo on a screen (a street at dusk, a face): the joke of every enhance scene.
const PICTURES = {
  street: ['SSSSSSSSSSSS', 'SSBBSSSBBBSS', 'SBBBBSBBBBBS', 'BBWBBBBBWBBB', 'BBBBBBBBBBBB', 'RRRRCCCRRRRR', 'RRRRCCCRRRRR'],
  face: ['SSSSHHHHSSSS', 'SSSHHHHHHSSS', 'SSSFFFFFFSSS', 'SSSFEFFEFSSS', 'SSSFFFFFFSSS', 'SSSSFMMFSSSS', 'SSSSSFFSSSSS'],
};
const PICTURE_COLOURS = { S: '#5a6a8a', B: '#3a3a4a', W: '#ffd27a', R: '#2a2a30', C: '#c8282a', H: '#3a2a1e', F: '#d8a080', E: '#1a1a1a', M: '#9a4a4a' };
function pixelPicture(b, n, [x, y, z], w, h, name) {
  const rows = PICTURES[name] || PICTURES.street, dx = w / rows[0].length, dy = h / rows.length;
  rows.forEach((row, r) => [...row].forEach((ch, c) => b.part(n, 'box', 'matte', PICTURE_COLOURS[ch], [x - w / 2 + dx * (c + .5), y + h / 2 - dy * (r + .5), z], [dx, dy, .004], undefined, 1.1)));
}
// A held object hangs from the hand node, pointing forward.
function held(b, hand, what, k, pose, right) {
  const { part, node, lamp } = b;
  const h = node(hand, M([0, -.04, .04]));
  switch (what) {
    case 'toothbrush': part(h, 'box', 'enamel', k.brushColour || '#3aa8e0', [0, -.04, .02], [.022, .2, .016]); part(h, 'box', 'cloth', '#f4f8fa', [0, -.13, .035], [.02, .05, .025]); break;
    case 'nozzle': part(h, 'box', 'lacquer', '#1a1c20', [0, -.04, .03], [.05, .14, .06]); part(h, 'cylinder', 'metal', '#a8acb2', [0, -.1, .14], [.018, .2, .018], [PI / 2, 0, 0]); part(h, 'torus', 'lacquer', '#1a1c20', [0, .02, -.08], [.1, .3, .1], [0, 0, PI / 2]); break;
    case 'card': part(h, 'box', 'enamel', k.cardColour || '#2a5ad8', [0, -.06, .03], [.085, .055, .004], [-.4, 0, 0]); break;
    case 'mug': part(h, 'lathe', 'enamel', k.mugColour || '#f4f4ef', [0, -.08, .04], [.09, .14, .09], undefined, 0, 'mug'); break;
    case 'clipboard': part(h, 'box', 'wood', '#9a6a3a', [0, -.05, .1], [.24, .32, .02], [-.6, 0, 0]); part(h, 'box', 'paper', '#fbfbf2', [0, -.04, .115], [.2, .26, .01], [-.6, 0, 0]); break;
    // Held by the grip: pommel behind the fist, guard in front, then the blade to its point.
    case 'sword': part(h, 'cylinder', 'cloth', '#3a2618', [0, 0, .01], [.017, .15, .017], [PI / 2, 0, 0]); part(h, 'sphere', 'metal', '#c9a24a', [0, 0, -.08], [.03, .03, .03]);
      part(h, 'box', 'metal', '#c9a24a', [0, 0, .1], [.2, .03, .035]); part(h, 'box', 'metal', '#dfe4ea', [0, 0, .53], [.05, .011, .82]);
      part(h, 'box', 'metal', '#b8bec6', [0, .006, .53], [.012, .004, .78]); part(h, 'box', 'metal', '#dfe4ea', [0, 0, .94], [.0354, .011, .0354], [0, PI / 4, 0]); break;
    case 'hammer': part(h, 'cylinder', 'wood', '#a07a4a', [0, .1, 0], [.02, .32, .02]); part(h, 'box', 'metal', '#5a5e64', [0, .27, .03], [.05, .05, .14]); break;
    case 'saw': part(h, 'box', 'wood', '#c8622a', [0, 0, 0], [.04, .1, .1]); part(h, 'box', 'metal', '#c8ccd2', [0, -.02, .32], [.005, .12, .55]); break;
    case 'spade': part(h, 'cylinder', 'wood', '#a07a4a', [0, -.35, 0], [.02, 1.1, .02]); part(h, 'box', 'metal', '#6a6e74', [0, -.95, 0], [.2, .26, .02]); break;
    case 'broom': part(h, 'cylinder', 'wood', '#c8a060', [0, -.4, 0], [.018, 1.3, .018]); part(h, 'box', 'cloth', '#d8b048', [0, -1.08, 0], [.28, .14, .08]); break;
    case 'roller': part(h, 'cylinder', 'lacquer', '#2a2a2a', [0, .1, 0], [.02, .3, .02]); part(h, 'cylinder', 'cloth', k.accent || '#f4f0e8', [0, .3, .06], [.05, .24, .05], [0, 0, PI / 2]); break;
    case 'whisk': part(h, 'cylinder', 'metal', '#c8ccd2', [0, .05, 0], [.015, .14, .015]); part(h, 'sphere', 'metal', '#c8ccd2', [0, .2, 0], [.04, .1, .04]); break;
    case 'watering-can': part(h, 'cylinder', 'metal', '#4a8a5a', [0, -.15, .05], [.1, .2, .1]); part(h, 'cylinder', 'metal', '#4a8a5a', [0, -.05, .22], [.015, .3, .015], [1, 0, 0]); break;
    case 'cloth': part(h, 'box', 'cloth', '#e8e0c8', [0, -.04, .05], [.14, .03, .18]); break;
    case 'tile': part(h, 'box', 'stone', '#8a3a2a', [0, -.02, .1], [.22, .015, .3]); break;
    case 'pitchfork': part(h, 'cylinder', 'wood', '#6a4a2a', [0, .25, 0], [.02, 1.5, .02]); part(h, 'box', 'metal', '#8a8e94', [0, .98, 0], [.2, .025, .025]);
      for (const x of [-.09, 0, .09]) part(h, 'cylinder', 'metal', '#8a8e94', [x, 1.1, 0], [.008, .24, .008]); break;
    // A working experiment: a round flask of green liquid, bubbles rising through it and smoke curling off the top.
    case 'beaker': { const f = node(h, M([0, -.12, .05]));
      part(f, 'sphere', 'glass', '#e8f4f0', [0, 0, 0], [.08, .08, .08]); part(f, 'cylinder', 'glass', '#e8f4f0', [0, .1, 0], [.025, .1, .025]);
      part(f, 'sphere', 'enamel', k.brewColour || '#5ce05a', [0, -.012, 0], [.068, .06, .068], undefined, 1.6);
      for (let i = 0; i < 6; i++) { const q = node(f, t => { const u = (t * .9 + i / 6) % 1; return M([.03 * Math.sin(i * 2.3), -.05 + .1 * u, .03 * Math.cos(i * 1.9)], [0, 0, 0], [1 - u, 1 - u, 1 - u]); });
        part(q, 'sphere', 'glass', '#f4fff4', [0, 0, 0], [.012, .012, .012]); }
      for (let i = 0; i < 5; i++) { const q = node(f, t => { const u = (t * .45 + i / 5) % 1; return M([.04 * Math.sin(u * 5 + i), .2 + .35 * u, .03 * Math.cos(u * 4 + i)], [0, 0, 0], [.4 + 1.6 * u, .4 + 1.6 * u, .4 + 1.6 * u]); });
        part(q, 'sphere', 'matte', '#dfe8e0', [0, 0, 0], [.035, .035, .035]); }
      break; }
    case 'pint': {
      // A glass stays upright whatever the arm does: undo the arm's swing and the body's lean, then tip it only to sip.
      // The beer inside drops with each sip (pose.drunk) and the head sits on top of it.
      const side = right ? -1 : 1, arm = p => (right ? p.armR : p.armL) || [0, 0, 0];
      const level = pose ? node(node(node(hand, t => M([0, -.05, .02], [arm(pose(t))[0], 0, 0])), t => M([0, 0, 0], [0, 0, -side * arm(pose(t))[1]])),
        t => { const q = pose(t).sip || 0; return M([side * .05 * q, .2 * q, .05 - .18 * q], [-(pose(t).lean || 0) - .9 * q, 0, 0]); }) : h;
      part(level, 'lathe', 'glass', '#eef6f4', [0, 0, 0], [.048, .17, .048], undefined, 0, [[0, 0], [.85, 0], [1, 1], [0, 1]]);
      const fill = t => Math.max(.08, 1 - (pose ? pose(t).drunk || 0 : 0));
      const beer = node(level, t => M([0, -.075, 0], [0, 0, 0], [1, fill(t), 1]));
      part(beer, 'cylinder', 'enamel', k.beerColour || '#c9861e', [0, .07, 0], [.041, .14, .041]);
      const head = node(level, t => M([0, -.075 + .14 * fill(t) + .008, 0], [.06 * Math.sin(t * 7) * (pose ? pose(t).sip || 0 : 0), 0, 0]));
      part(head, 'cylinder', 'cloth', '#f8f4e8', [0, 0, 0], [.043, .018, .043]); break; }
    // A golf club hangs head-down from the grip.
    // A driver: a long shaft and a big round head; a putter: shorter, with a flat blade.
    case 'driver': part(h, 'cylinder', 'cloth', '#1a1a1a', [0, -.06, 0], [.016, .2, .016]); part(h, 'cylinder', 'metal', '#c8ccd2', [0, -.6, 0], [.008, .9, .008]);
      part(h, 'sphere', 'enamel', '#22252a', [0, -1.06, .06], [.055, .045, .07]); break;
    case 'putter': part(h, 'cylinder', 'cloth', '#1a1a1a', [0, -.06, 0], [.016, .2, .016]); part(h, 'cylinder', 'metal', '#c8ccd2', [0, -.48, 0], [.008, .66, .008]);
      part(h, 'box', 'metal', '#b8bcc4', [0, -.82, .03], [.02, .035, .12]); break;
    case 'club': part(h, 'cylinder', 'cloth', '#1a1a1a', [0, -.06, 0], [.016, .2, .016]); part(h, 'cylinder', 'metal', '#c8ccd2', [0, -.55, 0], [.008, .8, .008]);
      part(h, 'box', 'metal', '#9aa0a8', [0, -.97, .04], [.03, .06, .1]); break;
    // A staff stays upright whatever the arm does, held a third of the way down.
    case 'staff': { const up = upright(b, hand); part(up, 'cylinder', 'wood', '#6b4a2b', [0, -.15, .04], [.028, 1.5, .028]); part(up, 'lathe', 'wood', '#5a3a22', [0, .6, .04], [.07, .14, .07], undefined, 0, 'cone');
      part(up, 'sphere', 'glass', '#9fd8ff', [0, .72, .04], [.08, .08, .08], undefined, 2.2); lamp(up, [0, .72, .04], [.5, .8, 1.4], 6, 6); break; }
    case 'torch': part(h, 'cylinder', 'wood', '#5a3a22', [0, .15, 0], [.035, .5, .035]); part(h, 'sphere', 'matte', '#ffb347', [0, .44, 0], [.08, .14, .08], undefined, t => 3 + .6 * sin(t * 23)); lamp(h, [0, .5, 0], [2.2, 1.2, .45], 9, 8, t => .85 + .15 * sin(t * 23)); break;
    case 'lantern': part(h, 'box', 'metal', '#2a2420', [0, -.15, 0], [.14, .02, .14]); part(h, 'cylinder', 'glass', '#ffe6a8', [0, -.25, 0], [.06, .18, .06]); part(h, 'sphere', 'matte', '#ffd27a', [0, -.25, 0], [.04, .07, .04], undefined, 4); lamp(h, [0, -.25, 0], [2.2, 1.5, .7], 7, 7); break;
    case 'sign': part(h, 'cylinder', 'wood', '#8a6a4a', [0, .3, 0], [.025, .9, .025]); part(h, 'box', 'paper', k.signColour || '#fbfbf2', [0, .85, 0], [.6, .4, .02]); break;
    case 'parcel': part(h, 'box', 'paper', '#c89a62', [0, -.05, .22], [.36, .28, .3]); part(h, 'box', 'paper', '#e8d6a8', [0, .095, .22], [.06, .005, .31]); break;
    case 'magnifier': part(h, 'cylinder', 'wood', '#3a2a1e', [0, .1, 0], [.025, .22, .025]); part(h, 'torus', 'metal', '#c9a24a', [0, .3, 0], [.12, .12, .12], [PI / 2, 0, 0]); part(h, 'cylinder', 'glass', '#e8f4ff', [0, .3, 0], [.1, .01, .1], [PI / 2, 0, 0]); break;
    case 'gavel': part(h, 'cylinder', 'wood', '#5a3a22', [0, .1, 0], [.025, .3, .025]); part(h, 'cylinder', 'wood', '#5a3a22', [0, .27, 0], [.06, .18, .06], [0, 0, PI / 2]); break;
    case 'phone': part(h, 'box', 'lacquer', '#1a1a1e', [0, 0, .06], [.08, .15, .015], [-.5, 0, 0]); part(h, 'box', 'matte', '#7fc8ff', [0, .005, .068], [.07, .13, .005], [-.5, 0, 0], 1.4); break;
    case 'briefcase': part(h, 'box', 'lacquer', '#3a2418', [0, -.2, 0], [.42, .3, .1]); part(h, 'torus', 'metal', '#c9a24a', [0, -.04, 0], [.06, .06, .06], [PI / 2, 0, 0]); break;
    case 'laptop': part(h, 'box', 'metal', '#b9bec6', [0, -.02, .16], [.34, .02, .24]); part(h, 'box', 'metal', '#b9bec6', [0, .1, .04], [.34, .22, .015], [.3, 0, 0]); break;
    case 'microphone': part(h, 'cylinder', 'lacquer', '#222222', [0, .08, 0], [.025, .2, .025]); part(h, 'sphere', 'metal', '#9aa1ab', [0, .21, 0], [.05, .05, .05]); break;
    case 'flag': part(h, 'cylinder', 'metal', '#c9ced6', [0, .4, 0], [.015, 1.2, .015]); part(h, 'box', 'cloth', k.flagColour || '#f4f4ef', [0, .82, .22], [.01, .3, .42]); break;
    case 'trophy': part(h, 'lathe', 'metal', '#e6b43c', [0, 0, .08], [.1, .2, .1], undefined, 0, 'vase'); break;
    case 'scroll': part(h, 'cylinder', 'paper', '#f2e4c0', [0, 0, .06], [.05, .32, .05], [0, 0, PI / 2]); break;
    case 'orb': part(h, 'sphere', 'glass', '#a8e8ff', [0, .08, .08], [.11, .11, .11], undefined, 2.5); lamp(h, [0, .08, .08], [.6, 1.2, 1.6], 6, 5); break;
    default: throw Error(`Unknown held object "${what}"`);
  }
}

// ---------- props ----------
// Each builder draws under `n` with its base on the ground at the origin, facing +z, and
// returns its height plus optional `hinge` (0-1 animated part) and `glow` hooks.
export const PROPS = {
  mug(b, n, o) { b.part(n, 'lathe', 'enamel', o.colour || '#f4f4ef', [0, 0, 0], [.05, .1, .05], undefined, 0, 'mug'); return .1; },
  parcel(b, n, o) { b.part(n, 'box', 'paper', o.colour || '#c89a62', [0, .2, 0], [.5, .4, .42]); b.part(n, 'box', 'paper', '#ead9b0', [0, .402, 0], [.08, .004, .43]); b.part(n, 'box', 'paper', '#fbfbf2', [.1, .25, .211], [.18, .1, .003]); return .4; },
  crate(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#9a6a3a', [0, .4, 0], [.8, .8, .8]); for (const y of [.1, .7]) b.part(n, 'box', 'wood', '#6e4a28', [0, y, .405], [.82, .1, .02]); b.part(n, 'box', 'wood', '#6e4a28', [0, .4, .41], [.1, .8, .02], [0, 0, .78]); return .8; },
  barrel(b, n, o) { b.part(n, 'lathe', 'wood', o.colour || '#8a5a32', [0, 0, 0], [.4, 1, .4], undefined, 0, [[.85, 0], [1, .5], [.85, 1], [0, 1]]); for (const y of [.15, .85]) b.part(n, 'torus', 'metal', '#5a5a60', [0, y, 0], [.48, .4, .48]); return 1; },
  desk(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#b08a5c', [0, .74, 0], [1.6, .05, .8]); for (const x of [-.75, .75]) b.part(n, 'box', 'lacquer', '#d8d8d4', [x, .37, 0], [.05, .72, .74]); return .76; },
  chair(b, n, o) { b.part(n, 'box', 'cloth', o.colour || '#2a2d36', [0, .48, 0], [.48, .08, .46]); b.part(n, 'box', 'cloth', o.colour || '#2a2d36', [0, .85, -.22], [.46, .62, .07]); b.part(n, 'cylinder', 'metal', '#999999', [0, .24, 0], [.04, .46, .04]); b.part(n, 'cylinder', 'metal', '#666666', [0, .03, 0], [.3, .04, .3]); return 1.15; },
  monitor(b, n, o) { b.part(n, 'box', 'lacquer', '#1c1e22', [0, .3, 0], [.64, .4, .04]); b.part(n, 'box', 'matte', o.screen || '#7fb8ff', [0, .3, .022], [.58, .34, .005], undefined, o.glow ?? 1.3); b.part(n, 'cylinder', 'metal', '#888888', [0, .05, -.02], [.03, .12, .03]); b.part(n, 'box', 'metal', '#888888', [0, .005, 0], [.22, .01, .14]); return .5; },
  screen(b, n, o) { const w = o.width || 4, h = o.height || 2.25; b.part(n, 'box', 'lacquer', '#111215', [0, h / 2 + (o.lift ?? 1), -.06], [w + .12, h + .12, .08]); b.part(n, 'box', 'matte', o.screen || '#e8eef8', [0, h / 2 + (o.lift ?? 1), 0], [w, h, .01], undefined, o.glow ?? 1.4); return h + (o.lift ?? 1); },
  lamp(b, n, o) { b.part(n, 'cylinder', 'metal', '#2a2a2e', [0, .02, 0], [.14, .03, .14]); b.part(n, 'cylinder', 'metal', '#2a2a2e', [0, .25, 0], [.015, .5, .015]); b.part(n, 'lathe', 'metal', o.colour || '#2a5a3a', [0, .42, .05], [.13, .14, .13], [-.6, 0, 0], 0, 'cone'); b.part(n, 'sphere', 'matte', '#fff2c8', [0, .45, .09], [.05, .05, .05], undefined, 4); b.lamp(n, [0, .38, .14], [2.4, 1.8, 1.1], o.power ?? 5, 4); return .55; },
  streetlamp(b, n, o) { b.part(n, 'cylinder', 'metal', '#1e2226', [0, 2, 0], [.06, 4, .06]); b.part(n, 'box', 'metal', '#1e2226', [0, 3.95, .3], [.08, .06, .6]); b.part(n, 'lathe', 'metal', '#1e2226', [0, 3.75, .55], [.22, .2, .22], undefined, 0, 'cone'); b.part(n, 'sphere', 'matte', '#ffd9a0', [0, 3.76, .55], [.11, .06, .11], undefined, 6); b.lamp(n, [0, 3.6, .55], [2.6, 1.6, .8], o.power ?? 26, 11); return 4; },
  tree(b, n, o) {
    const kind = o.style || 'round', g = o.colour || (kind === 'pine' ? '#2d5a3a' : '#4e7d3a');
    b.part(n, 'lathe', 'wood', '#5a3e2a', [0, 0, 0], [.6, kind === 'acacia' ? 2.4 : 1.6, .6], undefined, 0, 'trunk');
    if (kind === 'pine') for (let i = 0; i < 3; i++) b.part(n, 'lathe', 'cloth', g, [0, 1.1 + i * .7, 0], [1.1 - i * .25, 1.3, 1.1 - i * .25], undefined, 0, 'cone');
    else if (kind === 'acacia') { b.part(n, 'sphere', 'cloth', g, [0, 2.6, 0], [1.9, .35, 1.6]); b.part(n, 'sphere', 'cloth', g, [.7, 2.8, .2], [1.1, .25, 1]); }
    else { b.part(n, 'sphere', 'cloth', g, [0, 2.2, 0], [1.1, 1, 1.1]); b.part(n, 'sphere', 'cloth', g, [.5, 2.6, .2], [.7, .65, .7]); }
    return kind === 'pine' ? 3.4 : 3;
  },
  rock(b, n, o) { b.part(n, 'sphere', 'stone', o.colour || '#8a8378', [0, .2, 0], [.7, .45, .55], [.2, .5, .1]); b.part(n, 'sphere', 'stone', o.colour || '#8a8378', [.35, .15, .2], [.4, .3, .35]); return .6; },
  cactus(b, n, o) { const g = o.colour || '#5b8a4a'; b.part(n, 'cylinder', 'cloth', g, [0, 1, 0], [.18, 2, .18]); b.part(n, 'sphere', 'cloth', g, [0, 2, 0], [.18, .18, .18]); for (const s of [1, -1]) { b.part(n, 'cylinder', 'cloth', g, [s * .3, 1.1, 0], [.11, .1, .11], [0, 0, PI / 2]); b.part(n, 'cylinder', 'cloth', g, [s * .38, 1.35, 0], [.11, .5, .11]); b.part(n, 'sphere', 'cloth', g, [s * .38, 1.6, 0], [.11, .11, .11]); } return 2.2; },
  house(b, n, o) { const w = o.width || 3; b.part(n, 'box', 'paper', o.colour || '#d8c8a8', [0, 1.2, 0], [w, 2.4, 2.4]); b.part(n, 'box', 'wood', o.roof || '#7a3a2a', [0, 2.75, 0], [w + .3, .9, 1.9], [0, 0, 0]); b.part(n, 'box', 'wood', '#4a2a1a', [0, .7, 1.21], [.7, 1.4, .02]); for (const x of [-w / 3, w / 3]) b.part(n, 'box', 'matte', o.windows || '#ffd98a', [x, 1.5, 1.21], [.6, .6, .02], undefined, o.lit ?? 0); return 3.2; },
  building(b, n, o) { const w = o.width || 4, h = o.height || 10, d = o.depth || 4; b.part(n, 'box', 'stone', o.colour || '#5a5e66', [0, h / 2, 0], [w, h, d]); const rows = Math.floor(h / 1.4), cols = Math.max(1, Math.floor(w / 1.2)); for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { if (hash(o.id + r * 31 + c, 7) > (o.lit ?? .45)) continue; b.part(n, 'box', 'matte', o.windows || '#ffd98a', [(c - (cols - 1) / 2) * 1.1, 1 + r * 1.4, d / 2 + .01], [.6, .8, .02], undefined, 2.2); } return h; },
  tower(b, n, o) { const r = o.radius || 1.2, h = o.height || 7; b.part(n, 'cylinder', 'stone', o.colour || '#8a8478', [0, h / 2, 0], [r, h, r]); for (let i = 0; i < 10; i++) b.part(n, 'box', 'stone', o.colour || '#8a8478', [r * cos(i * PI / 5), h + .2, r * sin(i * PI / 5)], [.35, .4, .35], [0, -i * PI / 5, 0]); if (o.roof !== false) b.part(n, 'lathe', 'wood', o.roof || '#3a4a7a', [0, h + .05, 0], [r * 1.15, r * 1.6, r * 1.15], undefined, 0, 'cone'); b.part(n, 'box', 'matte', '#ffcf7a', [0, h * .6, r + .01], [.3, .6, .02], undefined, o.lit ?? 2); return h + r * 1.6; },
  wall(b, n, o) { const w = o.width || 8, h = o.height || 3; b.part(n, 'box', o.material || 'stone', o.colour || '#8a8478', [0, h / 2, 0], [w, h, o.depth || .5]); return h; },
  door(b, n, o) { const h = o.height || 2.2, w = o.width || 1; b.part(n, 'box', 'wood', '#3a2a1e', [0, h / 2, 0], [w + .2, h + .1, .12]); const hinge = b.node(n, t => M([-w / 2, 0, .07], [0, -o.hinge(t) * 1.6, 0])); b.part(hinge, 'box', 'wood', o.colour || '#7a4a2a', [w / 2, h / 2, 0], [w, h, .06]); b.part(hinge, 'sphere', 'metal', '#c9a24a', [w * .85, h * .48, .05], [.04, .04, .04]); return h; },
  vault(b, n, o) { b.part(n, 'box', 'metal', '#5a5e66', [0, 1.6, -.3], [4, 3.6, .4]); const hinge = b.node(n, t => M([-1.45, 1.6, 0], [0, -o.hinge(t) * 1.7, 0])); const door = b.node(hinge, M([1.45, 0, 0])); b.part(door, 'cylinder', 'metal', o.colour || '#9aa1ab', [0, 0, 0], [1.4, .35, 1.4], [PI / 2, 0, 0]); b.part(door, 'torus', 'metal', '#c9ced6', [0, 0, .2], [1.2, 1.2, .6], [PI / 2, 0, 0]); const wheel = b.node(door, t => M([0, 0, .3], [0, 0, o.spin(t) * 6])); for (let i = 0; i < 3; i++) b.part(wheel, 'box', 'metal', '#dfe4ea', [0, 0, 0], [1.2, .07, .07], [0, 0, i * PI / 3]); b.part(wheel, 'cylinder', 'metal', '#dfe4ea', [0, 0, 0], [.18, .1, .18], [PI / 2, 0, 0]); for (let i = 0; i < 8; i++) b.part(door, 'sphere', 'metal', '#c9ced6', [1.1 * cos(i * PI / 4), 1.1 * sin(i * PI / 4), .2], [.07, .07, .07]); return 3.4; },
  rack(b, n, o) { b.part(n, 'box', 'lacquer', '#15171b', [0, 1, 0], [.7, 2, .8]); for (let i = 0; i < 9; i++) { b.part(n, 'box', 'metal', '#3a3e46', [0, .25 + i * .19, .405], [.62, .14, .01]); for (let j = 0; j < 4; j++) b.part(n, 'sphere', 'matte', j % 2 ? '#5ae08a' : '#6ff2ff', [-.25 + j * .05, .25 + i * .19, .412], [.012, .012, .005], undefined, t => hash(o.id, i * 9 + j + Math.floor(t * (2 + j))) > .4 ? 4 : .2); } return 2; },
  // A dartboard on a backboard, hung at the regulation 1.73 m to the bull; three darts in it.
  dartboard(b, n, o) { const y = 1.73;
    b.part(n, 'box', 'wood', '#2a1a12', [0, y, -.04], [.75, .75, .04]);
    for (const [r, c] of [[.23, '#141414'], [.17, '#d8c8a0'], [.16, '#b8282a'], [.1, '#141414'], [.094, '#2a8a4a'], [.032, '#2a8a4a'], [.014, '#b8282a']]) b.part(n, 'cylinder', 'cloth', c, [0, y, 0], [r, .02 + (.23 - r) * .05, r], [PI / 2, 0, 0]);
    for (let i = 0; i < 20; i += 2) b.part(n, 'box', 'cloth', '#d8c8a0', [0, y, .012], [.006, .46, .004], [0, 0, i * PI / 10]);
    for (const [x, z] of [[.03, .05], [-.06, .1], [.02, -.08]]) { b.part(n, 'cylinder', 'metal', '#c8ccd2', [x, y + z, .06], [.006, .12, .006], [PI / 2, 0, 0]); b.part(n, 'box', 'cloth', o.flight || '#3a7ae8', [x, y + z, .13], [.03, .03, .004]); }
    return y + .38; },
  // An arcade cabinet: a glowing screen, a lit marquee and a control deck.
  // A make-up station: a counter, a mirror ringed with bulbs, brushes and bottles.
  'makeup-mirror'(b, n, o) { b.part(n, 'box', 'wood', '#f0e8dc', [0, .4, 0], [1.4, .8, .5]); b.part(n, 'box', 'glass', '#cfe0f0', [0, 1.45, -.22], [1, 1, .02]);
    for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) b.part(n, 'sphere', 'matte', '#fff4d8', [sx * .56, 1.0 + i * .18, -.2], [.045, .045, .045], undefined, 2.4);
    for (let i = 0; i < 5; i++) b.part(n, 'sphere', 'matte', '#fff4d8', [-.4 + i * .2, 2.0, -.2], [.045, .045, .045], undefined, 2.4);
    const c = ['#e86a9a', '#c8282a', '#f4d8c0', '#3a2a1e'];
    for (let i = 0; i < 4; i++) b.part(n, 'cylinder', 'lacquer', c[i], [-.45 + i * .14, .86, .05], [.025, .1 + (i % 2) * .06, .025]);
    b.part(n, 'cylinder', 'wood', '#3a2a1e', [.35, .9, .1], [.02, .16, .02]); b.part(n, 'sphere', 'cloth', '#e8c8a8', [.35, .99, .1], [.03, .04, .03]); return 2.1; },
  // A cork board crammed with photos, clippings and sticky notes, pinned and strung together with red string.
  'conspiracy-board'(b, n, o) {
    const w = o.width || 3, h = 1.8, y0 = 1.5; let seed = o.seed || 7; const r = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) ^ Math.imul(seed ^ (seed >>> 13), 3266489909) + 1) >>> 0) / 4294967296;
    b.part(n, 'box', 'wood', '#5a3a22', [0, y0, 0], [w + .12, h + .12, .05]); b.part(n, 'box', 'cloth', '#b8885a', [0, y0, .03], [w, h, .02]);
    const pins = [];
    for (let i = 0; i < 22; i++) {
      const x = (r() - .5) * (w - .4), y = y0 + (r() - .5) * (h - .35), kind = r();
      const [pw, ph, col] = kind < .4 ? [.26, .2, '#e8e4dc'] : kind < .7 ? [.14, .14, ['#f4e04a', '#f49ac8', '#8ad8f4'][i % 3]] : [.22, .28, '#f0ead8'];
      b.part(n, 'box', 'paper', col, [x, y, .045], [pw, ph, .004], [0, 0, (r() - .5) * .3]);
      if (kind < .4) b.part(n, 'box', 'matte', ['#5a6a8a', '#8a5a4a', '#4a6a4a'][i % 3], [x, y + .02, .048], [pw * .8, ph * .6, .002]);
      else if (kind >= .7) for (let l = 0; l < 4; l++) b.part(n, 'box', 'matte', '#5a5a5a', [x, y + .08 - l * .05, .048], [pw * .75, .008, .002]);
      b.part(n, 'sphere', 'enamel', '#d8282a', [x, y + ph / 2 - .03, .06], [.018, .018, .018]);
      pins.push([x, y + ph / 2 - .03]);
    }
    for (let i = 0; i < 30; i++) {
      const a = pins[Math.floor(r() * pins.length)], c = pins[Math.floor(r() * pins.length)], dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy);
      if (L < .2) continue;
      b.part(n, 'box', 'cloth', '#e0141e', [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, .065], [L, .01, .004], [0, 0, Math.atan2(dy, dx)]);
    }
    b.part(n, 'box', 'paper', '#f4f0e8', [w / 2 - .3, y0 + h / 2 - .12, .05], [.4, .12, .004]); b.part(n, 'box', 'matte', '#c8102e', [w / 2 - .3, y0 + h / 2 - .12, .053], [.3, .04, .002]);
    return y0 + h / 2;
  },
  // A BMX: forward is +z. Ride it with a rider's pipe action ("bike": its id).
  bmx(b, n, o) { const c = o.colour || '#e83a8a';
    for (const z of [-.48, .48]) { b.part(n, 'torus', 'lacquer', '#1a1a1a', [0, .26, z], [.26, .26, .2], [0, PI / 2, 0]); b.part(n, 'cylinder', 'metal', '#c8ccd2', [0, .26, z], [.03, .06, .03], [0, 0, PI / 2]); }
    const tube = (a, z0, y0, z1, y1) => b.part(n, 'cylinder', 'lacquer', c, [0, (y0 + y1) / 2, (z0 + z1) / 2], [.025, Math.hypot(z1 - z0, y1 - y0), .025], [Math.atan2(z1 - z0, y1 - y0), 0, 0]);
    tube(0, -.48, .26, -.02, .3); tube(0, -.02, .3, .38, .62); tube(0, -.48, .26, -.12, .66); tube(0, -.12, .66, .38, .62); tube(0, .48, .26, .38, .62); tube(0, .38, .62, .36, .9);
    b.part(n, 'cylinder', 'metal', '#2a2a2a', [0, .92, .36], [.02, .56, .02], [0, 0, PI / 2]); b.part(n, 'box', 'cloth', '#1a1a1a', [0, .7, -.14], [.1, .04, .24]);
    for (const x of [-.1, .1]) b.part(n, 'box', 'lacquer', '#2a2a2a', [x, .3, -.02], [.1, .02, .05]);
    return 1; },
  keyboard(b, n, o) { b.part(n, 'box', 'lacquer', o.colour || '#1e2026', [0, .015, 0], [.44, .03, .15], [.08, 0, 0]);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 12; c++) b.part(n, 'box', 'enamel', '#3a3e48', [-.195 + c * .0355, .034 + r * .003, -.05 + r * .033], [.03, .012, .028]);
    b.part(n, 'box', 'enamel', '#3a3e48', [0, .036, .085], [.2, .012, .028]); return .05; },
  microscope(b, n, o) { b.part(n, 'box', 'enamel', '#f4f4f0', [0, .03, 0], [.18, .06, .22]); b.part(n, 'box', 'enamel', '#f4f4f0', [0, .2, -.07], [.06, .34, .06], [.2, 0, 0]);
    b.part(n, 'cylinder', 'lacquer', '#1a1a1e', [0, .32, .02], [.035, .22, .035], [-.5, 0, 0]); b.part(n, 'box', 'enamel', '#d8d8d4', [0, .14, .03], [.14, .015, .12]);
    b.part(n, 'cylinder', 'metal', '#c8ccd2', [0, .42, -.03], [.02, .08, .02], [-.5, 0, 0]); b.part(n, 'sphere', 'matte', '#fff2c8', [0, .08, .03], [.02, .01, .02], undefined, 3); return .46; },
  'test-tubes'(b, n, o) { b.part(n, 'box', 'wood', '#c8a878', [0, .05, 0], [.36, .1, .1]); const c = ['#5affb4', '#ff6ad8', '#5ad8ff', '#ffd24a', '#ff8a3a', '#9a7aff'];
    for (let i = 0; i < 6; i++) { b.part(n, 'cylinder', 'glass', '#dff0ff', [-.15 + i * .06, .12, 0], [.014, .16, .014]); b.part(n, 'cylinder', 'matte', c[i], [-.15 + i * .06, .08 + (i % 3) * .01, 0], [.012, .07 + (i % 3) * .02, .012], undefined, .8); } return .2; },
  'fume-hood'(b, n, o) { b.part(n, 'box', 'enamel', '#e8ecf0', [0, .45, 0], [1.6, .9, .8]); b.part(n, 'box', 'enamel', '#e8ecf0', [0, 1.9, -.05], [1.6, 2, .7]);
    b.part(n, 'box', 'glass', '#cfe8ff', [0, 1.45, .32], [1.4, .9, .02]); b.part(n, 'box', 'matte', '#fff8e8', [0, 2.3, .1], [1.3, .04, .4], undefined, 2.2);
    for (let i = 0; i < 3; i++) b.part(n, 'lathe', 'glass', '#cfe8ff', [-.4 + i * .4, .92, 0], [.07, .25, .07], undefined, 0, [[0, 0], [1, 0], [1, .6], [.3, .8], [.3, 1], [0, 1]]);
    b.part(n, 'cylinder', 'metal', '#c8ccd2', [.6, 2.95, -.1], [.15, .2, .15]); return 3; },
  'periodic-table'(b, n, o) { const c = ['#e86a5a', '#f0b04a', '#7ac868', '#5aa8e8', '#b87ae8', '#e8e8e0'];
    b.part(n, 'box', 'paper', '#f6f6f0', [0, 1.9, 0], [2.4, 1.3, .02]);
    for (let r = 0; r < 7; r++) for (let q = 0; q < 18; q++) { if (r === 0 && q > 0 && q < 17) continue; if (r < 3 && q > 1 && q < 12) continue;
      b.part(n, 'box', 'matte', c[(q < 2 ? 0 : q > 11 ? 3 + (q > 15) : 1 + (q % 2)) % 6], [-1.08 + q * .127, 2.42 - r * .155, .012], [.11, .13, .004]); } return 2.6; },
  'pint'(b, n, o) { b.part(n, 'lathe', 'glass', '#d89a2a', [0, 0, 0], [.045, .16, .045], undefined, 0, [[0, 0], [.85, 0], [1, 1], [0, 1]]); b.part(n, 'cylinder', 'cloth', '#f8f4e8', [0, .165, 0], [.046, .02, .046]); return .18; },
  'arcade-cabinet'(b, n, o) { const c = o.colour || '#2a2a6a';
    b.part(n, 'box', 'lacquer', c, [0, .9, 0], [.66, 1.8, .7]);
    b.part(n, 'box', 'matte', o.screen || '#3affd8', [0, 1.32, .33], [.5, .4, .01], [-.2, 0, 0], t => 1.4 + .4 * sin(t * 6 + (o.at?.[0] ?? 0)));
    b.part(n, 'box', 'matte', o.marquee || '#ffcf3a', [0, 1.72, .34], [.6, .14, .02], undefined, 1.6);
    b.part(n, 'box', 'lacquer', '#141414', [0, 1.0, .42], [.62, .08, .26], [.3, 0, 0]);
    for (const x of [-.15, .05, .15]) b.part(n, 'sphere', 'enamel', x < 0 ? '#e83a3a' : '#3a8ae8', [x, 1.06, .46], [.03, .02, .03]);
    return 1.8; },
  podium(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#6a4a32', [0, .55, 0], [.8, 1.1, .55]); b.part(n, 'box', 'wood', o.colour || '#6a4a32', [0, 1.13, .05], [.9, .06, .6], [.25, 0, 0]); b.part(n, 'cylinder', 'lacquer', '#222222', [0, 1.3, .2], [.012, .3, .012], [.5, 0, 0]); return 1.2; },
  bench(b, n, o) { const w = o.width || 3; b.part(n, 'box', 'wood', o.colour || '#6a4a32', [0, .45, 0], [w, .08, .5]); b.part(n, 'box', 'wood', o.colour || '#6a4a32', [0, .85, -.22], [w, .6, .06]); for (const x of [-w / 2 + .1, w / 2 - .1]) b.part(n, 'box', 'wood', '#4a3222', [x, .22, 0], [.08, .44, .44]); return 1.15; },
  'judge-bench'(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#5a3a24', [0, .8, 0], [4, 1.6, 1]); b.part(n, 'box', 'wood', '#6e4a2e', [0, 1.62, .05], [4.2, .08, 1.1]); for (let i = -3; i <= 3; i++) b.part(n, 'box', 'wood', '#4a2e1c', [i * .55, .8, .51], [.06, 1.3, .02]); b.part(n, 'cylinder', 'wood', '#3a2418', [.8, 1.7, .2], [.15, .06, .15]); return 1.7; },
  plant(b, n, o) { b.part(n, 'lathe', 'enamel', o.pot || '#c8643c', [0, 0, 0], [.22, .4, .22], undefined, 0, 'vase'); for (let i = 0; i < 6; i++) b.part(n, 'sphere', 'cloth', o.colour || '#3e7a3a', [.12 * cos(i), .55 + .08 * (i % 3), .12 * sin(i)], [.14, .2, .14]); return .8; },
  cooler(b, n, o) { b.part(n, 'box', 'enamel', '#e8e8e4', [0, .5, 0], [.4, 1, .4]); b.part(n, 'lathe', 'glass', '#a8d8ff', [0, 1, 0], [.17, .45, .17], undefined, 0, 'bottle'); return 1.45; },
  cabinet(b, n, o) { b.part(n, 'box', 'metal', o.colour || '#9aa0a8', [0, .65, 0], [.5, 1.3, .6]); for (let i = 0; i < 3; i++) b.part(n, 'box', 'metal', '#c9ced6', [0, .25 + i * .42, .305], [.12, .03, .02]); return 1.3; },
  whiteboard(b, n, o) { b.part(n, 'box', 'enamel', '#f6f6f2', [0, 1.5, 0], [2, 1.1, .04]); b.part(n, 'box', 'metal', '#c9ced6', [0, .95, .03], [2, .04, .08]); for (const x of [-.9, .9]) b.part(n, 'cylinder', 'metal', '#c9ced6', [x, .5, -.1], [.025, 1, .025]); return 2.05; },
  planet(b, n, o) { const r = o.radius || 6; b.part(n, 'sphere', 'cloth', o.colour || '#c86a3a', [0, 0, 0], [r, r, r]); if (o.ring !== false) b.part(n, 'torus', 'matte', o.ringColour || '#e8c89a', [0, 0, 0], [r * 1.7, .15, r * 1.7], [.35, 0, .2]); return r * 2; },
  moon(b, n, o) { const r = o.radius || 2; b.part(n, 'sphere', 'stone', o.colour || '#c8c4bc', [0, 0, 0], [r, r, r]); for (let i = 0; i < 5; i++) b.part(n, 'sphere', 'stone', '#a8a49c', [r * .9 * cos(i * 1.7), r * .9 * sin(i * 2.3) * .6, r * .45], [r * .2, r * .2, r * .08], [0, i, 0]); return r * 2; },
  rocket(b, n, o) { b.part(n, 'lathe', 'enamel', o.colour || '#f4f4ef', [0, 0, 0], [.6, 3.2, .6], undefined, 0, 'rocket'); b.part(n, 'lathe', 'enamel', '#d23a2c', [0, 2.75, 0], [.34, .5, .34], undefined, 0, 'cone'); for (let i = 0; i < 3; i++) b.part(n, 'box', 'enamel', '#d23a2c', [.55 * cos(i * 2.094), .4, .55 * sin(i * 2.094)], [.5, .8, .05], [0, -i * 2.094, 0]); b.part(n, 'cylinder', 'glass', '#a8d8ff', [0, 2.1, .52], [.16, .04, .16], [PI / 2, 0, 0]); b.part(n, 'lathe', 'matte', '#ffb347', [0, -.05, 0], [.32, -1.2, .32], undefined, t => o.flame(t) * 6, 'cone'); b.lamp(n, [0, -.6, 0], [2.6, 1.4, .5], 0, 10, o.flame); return 3.3; },
  orb(b, n, o) { b.part(n, 'sphere', 'glass', o.colour || '#a8e8ff', [0, .4, 0], [.35, .35, .35], undefined, o.glow ?? 3); b.part(n, 'cylinder', 'stone', '#6a6458', [0, .02, 0], [.3, .05, .3]); b.lamp(n, [0, .45, 0], [.6, 1.2, 1.8], o.power ?? 8, 7); return .8; },
  gear(b, n, o) { const r = o.radius || 1; const spin = b.node(n, t => M([0, r + .1, 0], [0, 0, o.spin(t)])); b.part(spin, 'cylinder', 'metal', o.colour || '#c9a24a', [0, 0, 0], [r, .25, r], [PI / 2, 0, 0]); const teeth = Math.round(r * 14); for (let i = 0; i < teeth; i++) { const a = i * 2 * PI / teeth; b.part(spin, 'box', 'metal', o.colour || '#c9a24a', [(r + .08) * cos(a), (r + .08) * sin(a), 0], [.18, .16, .24], [0, 0, a]); } b.part(spin, 'cylinder', 'metal', '#5a5a60', [0, 0, 0], [r * .2, .3, r * .2], [PI / 2, 0, 0]); return 2 * r + .2; },
  sign(b, n, o) { b.part(n, 'cylinder', 'wood', '#6a4a32', [0, .8, 0], [.05, 1.6, .05]); b.part(n, 'box', 'wood', o.colour || '#c8a46a', [0, 1.5, .06], [1.3, .55, .06]); return 1.8; },
  flag(b, n, o) { b.part(n, 'cylinder', 'metal', '#c9ced6', [0, 1.5, 0], [.03, 3, .03]); const cloth = b.node(n, t => M([0, 2.6, 0], [0, .15 * sin(t * 3), 0])); b.part(cloth, 'box', 'cloth', o.colour || '#b8322c', [.5, 0, 0], [1, .6, .02]); return 3; },
  trophy(b, n, o) { b.part(n, 'box', 'wood', '#2a1c14', [0, .1, 0], [.3, .2, .3]); b.part(n, 'lathe', 'metal', o.colour || '#e6b43c', [0, .2, 0], [.18, .5, .18], undefined, 0, 'vase'); for (const s of [1, -1]) b.part(n, 'torus', 'metal', o.colour || '#e6b43c', [s * .2, .55, 0], [.1, .1, .1], [PI / 2, 0, 0]); return .7; },
  coin(b, n, o) { b.part(n, 'cylinder', 'metal', o.colour || '#e6b43c', [0, .02, 0], [.12, .03, .12]); return .04; },
  'traffic-cone'(b, n, o) { b.part(n, 'box', 'enamel', '#f06a24', [0, .02, 0], [.4, .04, .4]); b.part(n, 'lathe', 'enamel', '#f06a24', [0, .04, 0], [.15, .6, .15], undefined, 0, 'cone'); b.part(n, 'cylinder', 'enamel', '#f4f4ef', [0, .32, 0], [.09, .08, .09]); return .64; },
  laser(b, n, o) { const w = o.width || 4; b.part(n, 'box', 'matte', '#ff2a2a', [0, o.lift ?? .6, 0], [w, .012, .012], undefined, t => 6 * (o.on ? o.on(t) : 1)); return o.lift ?? .6; },
  spotlight(b, n, o) { b.part(n, 'cylinder', 'metal', '#222222', [0, 0, 0], [.2, .4, .2], [PI / 2 + (o.tilt ?? .9), 0, 0]); b.lamp(n, [0, -.4, .4], [2.8, 2.5, 2], o.power ?? 40, 14); return .4; },
  pillar(b, n, o) { const h = o.height || 4; b.part(n, 'cylinder', 'stone', o.colour || '#d8d2c4', [0, h / 2, 0], [.35, h, .35]); b.part(n, 'box', 'stone', o.colour || '#d8d2c4', [0, h + .1, 0], [.9, .2, .9]); b.part(n, 'box', 'stone', o.colour || '#d8d2c4', [0, .1, 0], [.9, .2, .9]); return h + .2; },
  cloud(b, n, o) { for (let i = 0; i < 5; i++) b.part(n, 'sphere', 'cloth', o.colour || '#f4f4f6', [(i - 2) * .7, .2 * sin(i * 2), .1 * i], [.8 - abs(i - 2) * .12, .55, .6]); return 1.2; },
  mountain(b, n, o) { const r = o.radius || 12; b.part(n, 'lathe', 'stone', o.colour || '#7a6a5a', [0, 0, 0], [r, (o.height || 9), r], undefined, 0, 'cone'); if (o.snow) b.part(n, 'lathe', 'cloth', '#f4f4f6', [0, (o.height || 9) * .72, 0], [r * .29, (o.height || 9) * .29, r * .29], undefined, 0, 'cone'); return o.height || 9; },
  mesa(b, n, o) { const r = o.radius || 4; b.part(n, 'lathe', 'stone', o.colour || '#b8643a', [0, 0, 0], [r, o.height || 4, r], undefined, 0, [[1, 0], [.82, .9], [.78, 1], [0, 1]]); return o.height || 4; },
  pipe(b, n, o) { const l = o.length || 3; b.part(n, 'cylinder', 'metal', o.colour || '#7a828c', [0, o.lift ?? .5, 0], [.15, l, .15], [0, 0, PI / 2]); return (o.lift ?? .5) + .15; },
  clock(b, n, o) { b.part(n, 'cylinder', 'enamel', '#f6f2e6', [0, 0, 0], [.5, .06, .5], [PI / 2, 0, 0]); b.part(n, 'torus', 'metal', '#2a2a2e', [0, 0, 0], [.6, .6, .3], [PI / 2, 0, 0]); const hand = (speed, len) => { const h = b.node(n, t => M([0, 0, .05], [0, 0, -o.time(t) * speed])); b.part(h, 'box', 'lacquer', '#1a1a1e', [0, len / 2, 0], [.04, len, .02]); }; hand(.5, .3); hand(6, .42); return 1; },
  bell(b, n, o) { b.part(n, 'lathe', 'metal', o.colour || '#e4af4e', [0, 0, 0], [.5, .5, .5], undefined, 0, 'bell'); return .7; },
  book(b, n, o) { b.part(n, 'box', 'paper', o.colour || '#8a2a2a', [0, .04, 0], [.3, .08, .42]); b.part(n, 'box', 'paper', '#f4ecd8', [.01, .04, 0], [.29, .065, .4]); return .08; },
  screenwall(b, n, o) { const cols = o.cols || 5, rows = o.rows || 2; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { b.part(n, 'box', 'lacquer', '#111215', [(c - (cols - 1) / 2) * 1.75, 1.6 + r * 1.05, 0], [1.7, 1, .06]); b.part(n, 'box', 'matte', o.screens?.[(r * cols + c) % o.screens.length] || '#3fa8ff', [(c - (cols - 1) / 2) * 1.75, 1.6 + r * 1.05, .035], [1.6, .9, .005], undefined, t => 1.2 + .15 * sin(t * 2 + r * cols + c)); } return 1.6 + rows * 1.05; },
  envelope(b, n, o) { b.part(n, 'box', 'paper', o.colour || '#f4ecd8', [0, .01, 0], [.5, .02, .32]); b.part(n, 'box', 'paper', '#d63a2e', [.17, .022, -.08], [.08, .005, .1]); return .02; },
  'rope-post'(b, n, o) { b.part(n, 'cylinder', 'metal', '#c9a24a', [0, .5, 0], [.04, 1, .04]); b.part(n, 'cylinder', 'metal', '#c9a24a', [0, .02, 0], [.18, .04, .18]); b.part(n, 'sphere', 'metal', '#c9a24a', [0, 1.02, 0], [.06, .06, .06]); return 1.05; },
  bin(b, n, o) { b.part(n, 'lathe', 'metal', o.colour || '#5a6068', [0, 0, 0], [.3, .7, .3], undefined, 0, [[.85, 0], [1, 1], [.92, 1], [.78, .05], [0, .05]]); return .7; }
};
// ---------- props for the everyday and fairground sets ----------
const stripes = (b, n, a, z, colours, x0, width, y, h, d) => { for (let i = 0; i < a; i++) b.part(n, 'box', 'enamel', colours[i % colours.length], [x0 + (i + .5) * width / a, y, z], [width / a, h, d]); };
Object.assign(PROPS, {
  table(b, n, o) { b.part(n, 'box', o.material || 'metal', o.colour || '#8a9098', [0, .74, 0], [o.width || 1.6, .05, o.depth || .9]); for (const x of [-1, 1]) for (const z of [-1, 1]) b.part(n, 'cylinder', 'metal', '#5a5e64', [x * ((o.width || 1.6) / 2 - .08), .37, z * ((o.depth || .9) / 2 - .08)], [.03, .74, .03]); return .77; },
  'hanging-lamp'(b, n, o) { const y = o.height ?? 2.4; b.part(n, 'cylinder', 'metal', '#1a1a1a', [0, y + .8, 0], [.008, 1.6, .008]); b.part(n, 'lathe', 'metal', o.colour || '#2e3a2e', [0, y - .1, 0], [.3, .25, .3], undefined, 0, 'cone'); b.part(n, 'sphere', 'matte', '#fff4d0', [0, y - .1, 0], [.08, .06, .08], undefined, 6); b.lamp(n, [0, y - .25, 0], [2.6, 2.2, 1.6], o.power ?? 9, o.range ?? 6); return y; },
  'one-way-mirror'(b, n, o) { b.part(n, 'box', 'metal', '#3a3e44', [0, 1.6, 0], [3.2, 1.5, .08]); b.part(n, 'box', 'glass', '#1a2228', [0, 1.6, .05], [3, 1.3, .02]); return 2.4; },
  sink(b, n, o) { b.part(n, 'lathe', 'enamel', '#f2f2ee', [0, 0, 0], [.14, .78, .14], undefined, 0, 'vase'); b.part(n, 'box', 'enamel', '#f4f4f0', [0, .82, 0], [.6, .1, .45]); b.part(n, 'cylinder', 'glass', '#cfe6f0', [0, .875, .02], [.22, .01, .16]); b.part(n, 'cylinder', 'metal', '#d8dde2', [0, .95, -.16], [.025, .16, .025]); b.part(n, 'box', 'metal', '#d8dde2', [0, 1.02, -.1], [.03, .03, .14]); return .9; },
  mirror(b, n, o) { b.part(n, 'box', 'wood', o.frame || '#e8e4dc', [0, 1.6, 0], [o.width || .8, o.height || 1, .04]); b.part(n, 'box', 'metal', '#c8d6e0', [0, 1.6, .025], [(o.width || .8) - .08, (o.height || 1) - .08, .01]); return 2.1; },
  tiles(b, n, o) { const w = o.width || 3, h = o.height || 2, c = o.colour || '#e8eef0', s = .3; for (let i = 0; i < w / s; i++) for (let j = 0; j < h / s; j++) b.part(n, 'box', 'enamel', (i + j) % 7 ? c : '#cad6dc', [-w / 2 + (i + .5) * s, (j + .5) * s, 0], [s - .015, s - .015, .02]); return h; },
  shelf(b, n, o) { const w = o.width || 2.4, r = hash(o.id || 'shelf'); b.part(n, 'box', 'metal', '#d8dadc', [0, .9, -.2], [w, 1.8, .04]); for (let k = 0; k < 4; k++) { const y = .12 + k * .45; b.part(n, 'box', 'metal', '#c8cacc', [0, y, 0], [w, .03, .45]); for (let i = 0; i < 8; i++) { const hh = .18 + ((r * 97 + i * 13 + k * 7) % 10) / 50; b.part(n, 'box', 'paper', ['#d8452e', '#f2c230', '#2e7bd8', '#3aa860', '#f2f0e8', '#8a3ad8'][(i + k * 3 + Math.floor(r * 6)) % 6], [-w / 2 + .15 + i * (w - .3) / 7, y + .015 + hh / 2, 0], [.2, hh, .3]); } } return 1.8; },
  fridge(b, n, o) { b.part(n, 'box', 'metal', '#e8eaec', [0, 1, 0], [1, 2, .7]); b.part(n, 'box', 'glass', '#d8f0ff', [0, 1.05, .355], [.9, 1.7, .02]); for (let k = 0; k < 4; k++) for (let i = 0; i < 5; i++) b.part(n, 'lathe', 'glass', ['#e8433a', '#3a8ae8', '#f2c230', '#5ac86a'][(i + k) % 4], [-.36 + i * .18, .35 + k * .4, .1], [.05, .26, .05], undefined, .6, 'bottle'); b.part(n, 'box', 'matte', '#f4fbff', [0, 1.92, .3], [.8, .04, .04], undefined, 3); return 2; },
  counter(b, n, o) { const w = o.width || 2.2; b.part(n, 'box', 'wood', o.colour || '#6a4a3a', [0, .5, 0], [w, 1, .7]); b.part(n, 'box', 'lacquer', '#ece8e0', [0, 1.02, 0], [w + .06, .04, .76]); if (o.till !== false) { b.part(n, 'box', 'lacquer', '#2a2c30', [w / 2 - .45, 1.12, .05], [.4, .16, .32]); b.part(n, 'box', 'lacquer', '#2a2c30', [w / 2 - .45, 1.32, -.08], [.34, .24, .03], [-.3, 0, 0]); b.part(n, 'box', 'matte', '#7fe0a8', [w / 2 - .45, 1.32, -.065], [.3, .2, .005], [-.3, 0, 0], 1.6); } return 1.04; },
  pump(b, n, o) { b.part(n, 'box', 'stone', '#9a9ea4', [0, .08, 0], [1, .16, .7]); b.part(n, 'box', 'enamel', o.colour || '#e8e8e4', [0, 1, 0], [.7, 1.7, .45]); b.part(n, 'box', 'enamel', o.stripe || '#d8302a', [0, 1.65, 0], [.72, .22, .47]); b.part(n, 'box', 'lacquer', '#1a1c20', [0, 1.25, .23], [.42, .26, .01]); b.part(n, 'box', 'matte', '#ffb84a', [0, 1.25, .235], [.36, .2, .005], undefined, 2.2); b.part(n, 'box', 'lacquer', '#1a1c20', [.38, .95, 0], [.06, .3, .12]); b.part(n, 'torus', 'lacquer', '#1a1c20', [.42, .55, 0], [.18, .3, .18], [0, 0, PI / 2]); return 1.86; },
  canopy(b, n, o) { const w = o.width || 12, d = o.depth || 7; for (const x of [-w / 3, w / 3]) b.part(n, 'box', 'enamel', '#e8e8e4', [x, 2.6, 0], [.35, 5.2, .35]); b.part(n, 'box', 'enamel', '#f2f2ee', [0, 5.4, 0], [w, .5, d]); b.part(n, 'box', 'enamel', o.colour || '#d8302a', [0, 5.4, d / 2 + .01], [w, .35, .02]); b.part(n, 'box', 'enamel', o.colour || '#d8302a', [0, 5.4, -d / 2 - .01], [w, .35, .02]); for (const x of [-w / 3, 0, w / 3]) for (const z of [-d / 4, d / 4]) { b.part(n, 'box', 'matte', '#f8fbff', [x, 5.14, z], [1.2, .02, .5], undefined, 3.5); b.lamp(n, [x, 5, z], [2.4, 2.5, 2.6], 14, 9); } return 5.6; },
  car(b, n, o) { const c = o.colour || '#2a5a9a'; b.part(n, 'box', 'lacquer', c, [0, .55, 0], [1.8, .55, 4.1]); b.part(n, 'box', 'lacquer', c, [0, 1.05, -.2], [1.6, .5, 2.1]); b.part(n, 'box', 'glass', '#1c2630', [0, 1.06, -.2], [1.62, .4, 1.9]); for (const x of [-.88, .88]) for (const z of [-1.3, 1.3]) b.part(n, 'cylinder', 'lacquer', '#141414', [x, .34, z], [.34, .22, .34], [0, 0, PI / 2]); for (const x of [-.6, .6]) { b.part(n, 'box', 'matte', '#fff4d8', [x, .62, 2.06], [.36, .12, .02], undefined, 2); b.part(n, 'box', 'matte', '#ff3a2a', [x, .66, -2.06], [.3, .1, .02], undefined, 1.4); } return 1.3; },
  kiosk(b, n, o) { b.part(n, 'box', 'enamel', '#e4e2dc', [0, 1.5, 0], [6, 3, 4]); b.part(n, 'box', 'glass', '#cfe8f4', [0, 1.3, 2.01], [4.6, 2, .02], undefined, .8); b.part(n, 'box', 'enamel', o.colour || '#d8302a', [0, 2.75, 2.02], [6, .4, .02]); b.lamp(n, [0, 1.6, 2.6], [2.4, 2.2, 1.8], 8, 6); return 3; },
  'big-top'(b, n, o) { const r = o.radius || 11, h = o.height || 9, k = 16, c = o.colour || '#c8282c', slope = Math.hypot(r, h * .6); b.part(n, 'cylinder', 'wood', '#5a3a24', [0, h / 2, 0], [.18, h, .18]); b.part(n, 'lathe', 'cloth', c, [0, h * .4, 0], [r, h * .6, r], undefined, .55, 'cone'); for (let i = 0; i < k; i++) { const a = i * 2 * PI / k, ry = PI / 2 - a; b.part(n, 'box', 'cloth', '#f2ece0', [r / 2 * cos(a) * .985, h * .7 - .06, r / 2 * sin(a) * .985], [r * PI / k * .9, .03, slope], [Math.atan2(h * .6, r), ry, 0], .9); b.part(n, 'box', 'cloth', i % 2 ? '#f2ece0' : c, [r * cos(a), h * .2, r * sin(a)], [r * 2 * PI / k + .1, h * .4, .05], [0, ry, 0]); } return h; },
  ring(b, n, o) { const r = o.radius || 4; b.part(n, 'cylinder', 'cloth', '#c89a5a', [0, .01, 0], [r, .02, r]); b.part(n, 'torus', 'enamel', o.colour || '#c8282c', [0, .2, 0], [r, .7, r]); for (let i = 0; i < 16; i++) b.part(n, 'sphere', 'enamel', '#f2c230', [r * cos(i * PI / 8), .42, r * sin(i * PI / 8)], [.08, .08, .08]); return .45; },
  tub(b, n, o) { b.part(n, 'lathe', 'enamel', o.colour || '#c8282c', [0, 0, 0], [.45, .7, .45], undefined, 0, [[.9, 0], [1, 0], [.8, 1], [0, 1]]); b.part(n, 'torus', 'enamel', '#f2c230', [0, .35, 0], [.48, .5, .48]); b.part(n, 'cylinder', 'enamel', '#f2ece0', [0, .71, 0], [.37, .02, .37]); return .72; },
  carousel(b, n, o) { const r = o.radius || 3.2, spin = b.node(n, t => M([0, 0, 0], [0, t * (o.speed ?? .35), 0])); b.part(n, 'cylinder', 'wood', '#5a3a24', [0, .2, 0], [r + .2, .4, r + .2]); b.part(spin, 'cylinder', 'metal', '#e6b43c', [0, 2, 0], [.2, 4, .2]); b.part(spin, 'lathe', 'cloth', o.colour || '#c8282c', [0, 3.8, 0], [r + .4, 1.4, r + .4], undefined, 0, 'cone'); b.part(spin, 'torus', 'enamel', '#f2c230', [0, 3.8, 0], [r + .4, .5, r + .4]); for (let i = 0; i < 8; i++) { const a = i * PI / 4, x = r * .75 * cos(a), z = r * .75 * sin(a); b.part(spin, 'cylinder', 'metal', '#e6b43c', [x, 2.1, z], [.04, 3.4, .04]); const bob = b.node(spin, t => M([x, 1.2 + .25 * sin(t * 2 + i), z], [0, -a, 0])); b.part(bob, 'box', 'enamel', ['#f2ece0', '#3a6ad8', '#e8a030', '#5ac86a'][i % 4], [0, 0, 0], [.3, .5, .9]); b.part(bob, 'box', 'enamel', '#f2ece0', [0, .35, .4], [.22, .45, .25]); } for (let i = 0; i < 12; i++) b.part(spin, 'sphere', 'matte', '#fff0b8', [(r + .3) * cos(i * PI / 6), 3.75, (r + .3) * sin(i * PI / 6)], [.07, .07, .07], undefined, 5); b.lamp(spin, [0, 3, 0], [2.6, 1.9, 1], o.power ?? 12, 8); return 5.2; },
  'ferris-wheel'(b, n, o) { const r = o.radius || 7, y = r + 1.2, wheel = b.node(n, t => M([0, y, 0], [0, 0, t * (o.speed ?? .12)])); for (const z of [-.6, .6]) { b.part(n, 'box', 'metal', '#c8ccd0', [-2.4, y / 2, z], [.2, y + .4, .2], [0, 0, -.33]); b.part(n, 'box', 'metal', '#c8ccd0', [2.4, y / 2, z], [.2, y + .4, .2], [0, 0, .33]); for (let i = 0; i < 36; i++) { const a = i * PI / 18; b.part(wheel, 'box', 'metal', '#e8e8ec', [r * cos(a), r * sin(a), z], [.12, r * PI / 18 + .04, .12], [0, 0, a]); } } const k = 12; for (let i = 0; i < k; i++) { const a = i * 2 * PI / k; b.part(wheel, 'box', 'metal', '#d8dce0', [r / 2 * cos(a), r / 2 * sin(a), 0], [r, .07, .07], [0, 0, a]); for (let j = 0; j < 3; j++) b.part(wheel, 'sphere', 'matte', ['#ff5a8a', '#fff0b8', '#5ad8ff'][(i + j) % 3], [r * cos(a + j * .17), r * sin(a + j * .17), .65], [.08, .08, .08], undefined, 5); const car = b.node(wheel, t => M([r * cos(a), r * sin(a), 0], [0, 0, -t * (o.speed ?? .12)])); b.part(car, 'box', 'enamel', ['#c8282c', '#3a6ad8', '#e8a030', '#5ac86a'][i % 4], [0, -.7, 0], [.9, .7, 1.1]); b.part(car, 'cylinder', 'metal', '#c8ccd0', [0, -.2, 0], [.04, .4, .04]); } b.lamp(n, [0, y, 1.5], [2.2, 1.4, 1.8], o.power ?? 16, 12); return y + r; },
  bunting(b, n, o) { const w = o.width || 8, k = Math.round(w / .5); b.part(n, 'cylinder', 'cloth', '#3a3a3a', [0, o.height || 4, 0], [.01, w, .01], [0, 0, PI / 2]); for (let i = 0; i < k; i++) { const x = -w / 2 + (i + .5) * w / k, sag = .35 * (1 - ((2 * x) / w) ** 2); b.part(n, 'lathe', 'cloth', ['#c8282c', '#f2c230', '#3a6ad8', '#f2ece0', '#5ac86a'][i % 5], [x, (o.height || 4) - sag - .15, 0], [.16, -.3, .02], undefined, 0, 'cone'); } return o.height || 4; },
  booth(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#c8282c', [0, 1.1, 0], [2.4, 2.2, 1.6]); b.part(n, 'box', 'wood', '#f2ece0', [0, 2.35, .2], [2.6, .3, 2]); stripes(b, n, 8, 1.05, ['#c8282c', '#f2ece0'], -1.3, 2.6, 2.6, .25, .04); b.part(n, 'box', 'paper', '#2a1e14', [0, 1.4, .81], [1.8, .8, .02]); b.part(n, 'sphere', 'matte', '#fff0b8', [0, 2.05, .85], [.06, .06, .06], undefined, 5); b.lamp(n, [0, 1.9, 1.2], [2.4, 1.6, .8], o.power ?? 6, 5); return 2.6; },
  roof(b, n, o) { const w = o.width || 8, run = o.run || 3.2, pitch = o.pitch ?? .62, rows = Math.round(run / .26), done = o.done ?? rows, len = run / cos(pitch); const side = b.node(n, M([0, 0, 0], [-pitch, 0, 0])); b.part(side, 'box', 'wood', '#a88a5a', [0, -.04, len / 2], [w, .04, len]); for (let i = 0; i <= w / .9; i++) b.part(side, 'box', 'wood', '#8a6a42', [-w / 2 + i * .9, -.12, len / 2], [.06, .12, len]); for (let j = 0; j < rows; j++) { const z = (j + .5) * len / rows; b.part(side, 'box', 'wood', '#c8a878', [0, .01, z + .1], [w, .025, .04]); if (j < done) for (let i = 0; i < w / .32; i++) b.part(side, 'box', 'stone', (i * 7 + j * 3) % 5 ? (o.colour || '#a8482c') : '#8e3a24', [-w / 2 + (i + .5) * .32, .04 + (i % 2) * .005, z], [.3, .03, len / rows + .07], [.06, 0, 0]); } return run * Math.tan(pitch); },
  ladder(b, n, o) { const h = o.height || 4; for (const x of [-.22, .22]) b.part(n, 'box', 'metal', '#b8bcc0', [x, h / 2, 0], [.05, h, .05]); for (let i = 1; i < h / .3; i++) b.part(n, 'cylinder', 'metal', '#b8bcc0', [0, i * .3, 0], [.02, .44, .02], [0, 0, PI / 2]); return h; },
  'tile-stack'(b, n, o) { b.part(n, 'box', 'wood', '#9a7a4a', [0, .06, 0], [.9, .12, .7]); for (let i = 0; i < (o.count ?? 10); i++) b.part(n, 'box', 'stone', o.colour || '#a8482c', [0, .14 + i * .035, 0], [.32, .03, .42], [.05 * (i % 2), 0, 0]); for (let i = 0; i < (o.count ?? 10); i++) b.part(n, 'box', 'stone', o.colour || '#a8482c', [.36, .14 + i * .035, 0], [.32, .03, .42]); return .14 + (o.count ?? 10) * .035; },
  softbox(b, n, o) { b.part(n, 'cylinder', 'metal', '#1a1a1a', [0, 1, 0], [.025, 2, .025]); for (let i = 0; i < 3; i++) b.part(n, 'box', 'metal', '#1a1a1a', [.25 * cos(i * 2.1), .02, .25 * sin(i * 2.1)], [.5, .03, .03], [0, -i * 2.1, 0]); b.part(n, 'box', 'cloth', '#111111', [0, 2.1, -.15], [.9, 1.2, .3]); b.part(n, 'box', 'matte', '#ffffff', [0, 2.1, .01], [.84, 1.14, .01], undefined, o.glow ?? 3.2); b.lamp(n, [0, 2.1, .5], [2.6, 2.5, 2.4], o.power ?? 10, 7, o.flash); return 2.7; },
  sweep(b, n, o) { const w = o.width || 9, c = o.colour || '#e8e4dc'; b.part(n, 'box', 'paper', c, [0, .005, 0], [w, .01, 4]); b.part(n, 'box', 'paper', c, [0, 3, -2.6], [w, 6, .02]); b.part(n, 'cylinder', 'paper', c, [0, .6, -2], [.6, w, .6], [0, 0, PI / 2]); return 6; },
  camera(b, n, o) { for (let i = 0; i < 3; i++) b.part(n, 'box', 'metal', '#1a1a1a', [.22 * cos(i * 2.1), .7, .22 * sin(i * 2.1)], [.03, 1.45, .03], [.15 * sin(i * 2.1), 0, -.15 * cos(i * 2.1)]); b.part(n, 'box', 'lacquer', '#1a1a1c', [0, 1.5, 0], [.32, .22, .2]); b.part(n, 'cylinder', 'lacquer', '#2a2a2e', [0, 1.5, .2], [.09, .22, .09], [PI / 2, 0, 0]); b.part(n, 'cylinder', 'glass', '#3a5a8a', [0, 1.5, .31], [.07, .01, .07], [PI / 2, 0, 0]); return 1.62; },
  catwalk(b, n, o) { const l = o.length || 16; b.part(n, 'box', 'lacquer', o.colour || '#f4f2ee', [0, .45, -l / 2 + 2], [1.8, .9, l]); for (const x of [-.93, .93]) b.part(n, 'box', 'matte', '#fffaf0', [x, .88, -l / 2 + 2], [.03, .03, l], undefined, 4); for (let i = 0; i < 4; i++) b.lamp(n, [0, 4, 1 - i * l / 4], [2.4, 2.3, 2.2], 12, 7); return .9; },
  crowd(b, n, o) {
    const rows = o.rows || 2, cols = o.cols || 10;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const id = `${o.id || 'crowd'}:${j}:${i}`, k = dress({ id }, b.castSeed);
      const x = (i - (cols - 1) / 2) * .6 + (j % 2) * .21, y = j * .35, z = -j * .7;
      const height = .8 + .19 * hash(id, 11);
      b.part(n, 'lathe', 'cloth', k.outfit, [x, y, z], [.92, height, .68], undefined, 0, 'torso').segments = 12;
      const head = b.node(n, M([x, y + .59 * height, z], [0, .6 * hash(id) - .3, .16 * hash(id, 9) - .08], [.82, .82, .82]));
      const profile = { traits: k.traits, simple: true };
      b.part(head, 'portrait', 'skin', k.skin, undefined, undefined, undefined, 0, profile);
      b.part(head, 'portrait', 'cloth', k.hair, undefined, undefined, undefined, 0, { ...profile, hair: hash(id, 5) > .5 ? 'short' : 'crop' });
    }
    return .9 + rows * .35;
  },
  skull(b, n, o) { b.part(n, 'sphere', 'enamel', '#ece4cc', [0, .11, 0], [.1, .11, .12]); b.part(n, 'box', 'enamel', '#ece4cc', [0, .03, .04], [.12, .06, .1]); for (const x of [-.04, .04]) b.part(n, 'sphere', 'matte', '#1a1410', [x, .12, .1], [.028, .03, .02]); return .22; },
  cauldron(b, n, o) { b.part(n, 'lathe', 'metal', '#1e1e22', [0, 0, 0], [.7, .8, .7], undefined, 0, [[0, .1], [.7, 0], [1, .35], [.92, .9], [.82, 1], [0, 1]]); b.part(n, 'cylinder', 'matte', o.colour || '#6aff5a', [0, .76, 0], [.6, .02, .6], undefined, t => 2.4 + .6 * sin(t * 3)); b.lamp(n, [0, 1.1, 0], [.6, 2.4, .5], o.power ?? 7, 6); for (let i = 0; i < 5; i++) b.part(n, 'cylinder', 'wood', '#3a2a1a', [.3 * cos(i * 1.3), .06, .3 * sin(i * 1.3)], [.05, .5, .05], [PI / 2, i * 1.3, 0]); return .8; },
  goal(b, n, o) { const w = o.width || 7.3, h = 2.44; for (const x of [-w / 2, w / 2]) b.part(n, 'cylinder', 'enamel', '#f8f8f4', [x, h / 2, 0], [.06, h, .06]); b.part(n, 'cylinder', 'enamel', '#f8f8f4', [0, h, 0], [.06, w, .06], [0, 0, PI / 2]); const net = b.part(n, 'box', 'cloth', '#e8e8e4', [0, h / 2, -1], [w, h, .02]); net.opacity = .15; for (const x of [-w / 2, w / 2]) { const side = b.part(n, 'box', 'cloth', '#e8e8e4', [x, h / 2, -.5], [.02, h, 1]); side.opacity = .15; } return h; },
  // Bigger than regulation (16 cm, not 11) so it reads beside stylised players; black patches on white.
  football(b, n, o) { const r = o.radius ?? .16, k = r / .11; b.part(n, 'sphere', 'enamel', '#f8f8f4', [0, r, 0], [r, r, r]);
    // Flat black patches lying on the skin: discs on the six axes, small sunk caps between them. Nothing pokes out.
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const w = .42 * r, t = .05 * r; b.part(n, 'sphere', 'matte', '#1a1a1a', [x * r * .975, r + y * r * .975, z * r * .975], [x ? t : w, y ? t : w, z ? t : w]); }
    for (const [x, y, z] of [[1, 1, 1], [-1, -1, 1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, 1, 1], [1, -1, 1], [-1, -1, -1]]) {
      const l = Math.sqrt(3), c = .86 * r; b.part(n, 'sphere', 'matte', '#1a1a1a', [x / l * c, r + y / l * c, z / l * c], [.2 * r, .2 * r, .2 * r]); }
    return 2 * r; },
  // A raised commentary box: a desk, two seats and two microphones above the touchline.
  'commentary-box'(b, n, o) { b.part(n, 'box', 'wood', '#3a3e46', [0, 1.4, 0], [3.4, 2.8, 2.2]); b.part(n, 'box', 'wood', '#2a2e36', [0, 2.86, .2], [3.4, .12, 1.8]); b.part(n, 'box', 'lacquer', '#1a1c20', [0, 3.3, .9], [3.2, .5, .5]); for (const x of [-.7, .7]) b.part(n, 'cylinder', 'metal', '#c8ccd0', [x, 3.7, .95], [.02, .3, .02]); b.part(n, 'box', 'matte', o.colour || '#2a6ad8', [0, 2.2, 1.11], [3.4, .5, .02], undefined, 1.4); return 2.92; },
  floodlight(b, n, o) { b.part(n, 'cylinder', 'metal', '#8a8e96', [0, 7, 0], [.15, 14, .15]); b.part(n, 'box', 'metal', '#5a5e66', [0, 14.2, 0], [2.4, 1.4, .3], [-.4, 0, 0]); b.part(n, 'box', 'matte', '#fffbe8', [0, 14.2, .17], [2.2, 1.2, .02], [-.4, 0, 0], 6); return 15; },
  cake(b, n, o) { const tiers = o.tiers || 1, c = o.colour || '#f4e8d8', top = o.icing || '#e86a8a'; let y = 0; for (let i = 0; i < tiers; i++) { const r = .2 - i * .045 + (tiers === 1 ? .04 : 0), h = .16; b.part(n, 'cylinder', 'cloth', c, [0, y + h / 2, 0], [r, h, r]); b.part(n, 'cylinder', 'enamel', top, [0, y + h + .01, 0], [r * 1.02, .03, r * 1.02]); y += h + .03; } b.part(n, 'cylinder', 'enamel', '#f8f8f4', [0, .005, 0], [.28, .01, .28]); if (o.cherry !== false) b.part(n, 'sphere', 'enamel', '#c81a2a', [0, y + .03, 0], [.035, .035, .035]); return y + .06; },
  oven(b, n, o) { b.part(n, 'box', 'enamel', o.colour || '#e8e0d0', [0, .45, 0], [.8, .9, .7]); b.part(n, 'box', 'glass', '#2a1a10', [0, .45, .355], [.6, .45, .02]); b.part(n, 'box', 'matte', '#ff8a3a', [0, .45, .34], [.55, .4, .01], undefined, t => 1.2 + .4 * o.on(t)); b.part(n, 'box', 'metal', '#c8ccd0', [0, .76, .37], [.5, .03, .03]); return .9; },
  // ---- ranch, battle, home, bar, lab, golf, road, dorm, kitchen, factory, sky ----
  fence(b, n, o) { const l = o.length || 6, c = o.colour || '#8a6a46'; for (let x = -l / 2; x <= l / 2 + 1e-6; x += 2) b.part(n, 'box', 'wood', shade(c, .85), [x, .6, 0], [.12, 1.2, .12]); for (const y of [.45, .95]) b.part(n, 'box', 'wood', c, [0, y, .07], [l, .1, .05]); return 1.2; },
  barn(b, n, o) { const w = o.width || 7, c = o.colour || '#9a2e22'; b.part(n, 'box', 'wood', c, [0, 2, 0], [w, 4, 6]); for (const s of [-1, 1]) b.part(n, 'box', 'wood', '#4a3a32', [s * w * .27, 4.7, 0], [w * .62, .18, 6.3], [0, 0, -s * .62]); b.part(n, 'box', 'wood', '#f2ece0', [0, 1.4, 3.01], [2.6, 2.8, .04]); b.part(n, 'box', 'wood', c, [0, 1.4, 3.03], [2.3, 2.5, .04]); for (const s of [-1, 1]) b.part(n, 'box', 'wood', '#f2ece0', [0, 1.4, 3.05], [3.2, .12, .03], [0, 0, s * .82]); b.part(n, 'box', 'wood', '#f2ece0', [0, 4.2, 3.02], [1, 1, .04]); return 6; },
  windmill(b, n, o) { b.part(n, 'cylinder', 'metal', '#9aa0a8', [0, 4, 0], [.12, 8, .12]); const r = b.node(n, t => M([0, 8, .3], [0, 0, t * (o.speed ?? 1.2)])); for (let i = 0; i < 12; i++) b.part(r, 'box', 'metal', '#c8ccd0', [.75 * cos(i * PI / 6), .75 * sin(i * PI / 6), 0], [1.3, .22, .02], [0, 0, i * PI / 6]); b.part(n, 'box', 'metal', '#9aa0a8', [0, 8, -.6], [.05, .6, 1.2]); return 9; },
  hay(b, n, o) { b.part(n, 'cylinder', 'cloth', o.colour || '#d8b45a', [0, .6, 0], [.7, 1.2, .7], [0, 0, PI / 2]); return 1.2; },
  cow(b, n, o) { const c = o.colour || '#2a2420'; b.part(n, 'box', 'cloth', c, [0, 1, 0], [.7, .7, 1.6]); b.part(n, 'box', 'cloth', '#f2ece0', [.36, 1.05, .2], [.02, .4, .5]); b.part(n, 'box', 'cloth', c, [0, 1.2, .95], [.4, .4, .5]); b.part(n, 'box', 'matte', '#e8b0a0', [0, 1.08, 1.22], [.36, .2, .08]); for (const x of [-.18, .18]) b.part(n, 'cylinder', 'enamel', '#e8e0d0', [x, 1.48, .95], [.03, .2, .03], [0, 0, x * 3]); for (const x of [-.24, .24]) for (const z of [-.6, .6]) b.part(n, 'box', 'cloth', c, [x, .33, z], [.14, .66, .14]); return 1.5; },
  banner(b, n, o) { b.part(n, 'cylinder', 'wood', '#4a3424', [0, 2, 0], [.04, 4, .04]); const c = b.node(n, t => M([0, 3.1, 0], [0, .12 * sin(t * 2.4 + (o.phase || 0)), 0])); b.part(c, 'box', 'cloth', o.colour || '#2a4ab8', [.45, -.4, 0], [.9, 1.6, .02]); b.part(c, 'box', 'cloth', o.trim || '#e8c23a', [.45, -.4, .015], [.3, .3, .02], [0, 0, PI / 4]); return 4; },
  sofa(b, n, o) { const w = o.width || 2.2, c = o.colour || '#5a6a8a'; b.part(n, 'box', 'cloth', c, [0, .3, 0], [w, .4, .9]); b.part(n, 'box', 'cloth', shade(c, .9), [0, .75, -.35], [w, .7, .22]); for (const s of [-1, 1]) b.part(n, 'box', 'cloth', shade(c, .9), [s * (w / 2 - .1), .5, 0], [.2, .6, .9]); for (const s of [-1, 1]) b.part(n, 'box', 'cloth', shade(c, 1.08), [s * w / 4.4, .55, .05], [w / 2.3, .12, .72]); return 1.1; },
  rug(b, n, o) { b.part(n, 'box', 'cloth', o.colour || '#8a3a2a', [0, .005, 0], [o.width || 3, .01, o.depth || 2]); b.part(n, 'box', 'cloth', o.trim || '#d8b47a', [0, .007, 0], [(o.width || 3) - .3, .01, (o.depth || 2) - .3]); b.part(n, 'box', 'cloth', o.colour || '#8a3a2a', [0, .009, 0], [(o.width || 3) - .5, .01, (o.depth || 2) - .5]); return .02; },
  tv(b, n, o) { b.part(n, 'box', 'wood', '#3a2a20', [0, .25, 0], [1.6, .5, .45]); b.part(n, 'box', 'lacquer', '#111214', [0, 1.05, 0], [1.4, .82, .06]); b.part(n, 'box', 'matte', o.screen || '#6ab0ff', [0, 1.05, .035], [1.3, .72, .01], undefined, t => 1.2 + .3 * sin(t * 7) * sin(t * 2.3)); if (o.picture) pixelPicture(b, n, [0, 1.05, .042], 1.3, .72, o.picture); return 1.5; },
  kettle(b, n, o) { b.part(n, 'lathe', 'metal', o.colour || '#d8dce2', [0, 0, 0], [.11, .2, .11], undefined, 0, [[0, 0], [1, 0], [1, .7], [.6, 1], [0, 1]]); b.part(n, 'torus', 'lacquer', '#2a2a2e', [0, .22, 0], [.08, .08, .08], [0, 0, PI / 2]); b.part(n, 'cylinder', 'metal', o.colour || '#d8dce2', [.12, .1, 0], [.02, .14, .02], [0, 0, -.8]); return .3; },
  teacup(b, n, o) { b.part(n, 'cylinder', 'enamel', '#f4f0e8', [0, .005, 0], [.09, .01, .09]); b.part(n, 'lathe', 'enamel', o.colour || '#f4f0e8', [0, .01, 0], [.05, .06, .05], undefined, 0, [[0, 0], [.7, 0], [1, 1], [0, 1]]); b.part(n, 'cylinder', 'matte', '#7a4a2a', [0, .06, 0], [.045, .002, .045]); return .07; },
  present(b, n, o) { const s = o.size || .5, c = o.colour || '#c83a5a', r = o.ribbon || '#f2c23a'; b.part(n, 'box', 'paper', c, [0, s * .45, 0], [s, s * .9, s]); for (const k of [0, 1]) b.part(n, 'box', 'cloth', r, [0, s * .45, 0], k ? [s * 1.01, s * .91, s * .12] : [s * .12, s * .91, s * 1.01]); const lid = b.node(n, t => M([0, s * .9, -s / 2], [-o.hinge(t) * 1.9, 0, 0])); b.part(lid, 'box', 'paper', c, [0, s * .07, s / 2], [s * 1.06, s * .14, s * 1.06]); b.part(lid, 'torus', 'cloth', r, [0, s * .2, s / 2], [s * .2, s * .2, s * .2], [0, 0, PI / 2]); b.part(n, 'sphere', 'matte', o.glow || '#fff2c8', [0, s * .8, 0], [s * .3, s * .1, s * .3], undefined, t => 5 * o.hinge(t)); return s; },
  stool(b, n, o) { b.part(n, 'cylinder', 'lacquer', o.colour || '#8a2a2a', [0, .78, 0], [.2, .08, .2]); b.part(n, 'cylinder', 'metal', '#8a8e96', [0, .38, 0], [.03, .76, .03]); b.part(n, 'torus', 'metal', '#8a8e96', [0, .3, 0], [.18, .18, .18]); return .82; },
  bottles(b, n, o) { const w = o.width || 3; b.part(n, 'box', 'wood', '#2a1c14', [0, 1.4, 0], [w, 2.8, .3]); for (const y of [1, 1.6, 2.2]) { b.part(n, 'box', 'wood', '#3a2a1e', [0, y, .1], [w, .04, .3]); for (let i = 0; i < Math.round(w * 4); i++) b.part(n, 'cylinder', 'glass', ['#3a8a4a', '#c8822a', '#6a2a1a', '#e8e0c8'][(i * 7 + y * 10) % 4 | 0], [-w / 2 + .15 + i * .25, y + .16, .12], [.04, .3, .04]); } b.part(n, 'box', 'matte', '#ffb46a', [0, .9, .16], [w, .02, .02], undefined, 3); return 2.8; },
  neon(b, n, o) { b.part(n, 'box', 'lacquer', '#0a0a0e', [0, 0, 0], [o.width || 2, .7, .04]); b.part(n, 'torus', 'matte', o.colour || '#ff3aa8', [0, 0, .04], [(o.width || 2) * .4, .3, .05], undefined, t => 5 + 2 * (Math.floor(t * 3) % 7 === 0 ? -1 : 0)); return .7; },
  'pool-table'(b, n, o) { b.part(n, 'box', 'wood', '#4a2a1a', [0, .7, 0], [1.4, .16, 2.6]); b.part(n, 'box', 'cloth', o.colour || '#1a6a3a', [0, .79, 0], [1.22, .02, 2.42]); for (const x of [-.6, .6]) for (const z of [-1.2, 1.2]) b.part(n, 'box', 'wood', '#3a2014', [x, .32, z], [.14, .64, .14]); for (let i = 0; i < 6; i++) b.part(n, 'sphere', 'lacquer', ['#f2c23a', '#c82a2a', '#2a4ab8', '#1a1a1a', '#e86a1a', '#f4f0e8'][i], [(i % 3 - 1) * .06, .83, -.6 + Math.floor(i / 3) * .06], [.03, .03, .03]); return .85; },
  beaker(b, n, o) { b.part(n, 'lathe', 'glass', '#cfe8ff', [0, 0, 0], [.08, .22, .08], undefined, 0, [[0, 0], [1, 0], [1, 1], [.9, 1], [.9, .05], [0, .05]]); b.part(n, 'cylinder', 'matte', o.colour || '#5affb4', [0, .07, 0], [.07, .12, .07], undefined, t => (o.glow ?? 1.6) * (1 + .3 * sin(t * 4 + (o.phase || 0)))); return .22; },
  collider(b, n, o) { const r = o.radius || 2.4; b.part(n, 'torus', 'metal', '#9aa4b0', [0, r + .4, 0], [r, r, r]); const ring = b.node(n, t => M([0, r + .4, 0], [0, 0, t * 2 * (o.speed ?? 1)])); for (let i = 0; i < 8; i++) b.part(ring, 'sphere', 'matte', o.colour || '#5ad8ff', [r * cos(i * PI / 4), r * sin(i * PI / 4), .1], [.12, .12, .12], undefined, t => 3 + 4 * o.on(t)); b.part(n, 'box', 'metal', '#5a6068', [0, .2, 0], [r * 1.4, .4, 1]); b.lamp(n, [0, r + .4, 1], [1.2, 2.2, 3], o.power ?? 10, 7, o.on); return 2 * r + .4; },
  'golf-flag'(b, n, o) { b.part(n, 'cylinder', 'enamel', '#f4f0e8', [0, 1.1, 0], [.015, 2.2, .015]); const c = b.node(n, t => M([0, 2, 0], [0, .2 * sin(t * 2.2), 0])); b.part(c, 'box', 'cloth', o.colour || '#e83a2a', [.25, -.12, 0], [.5, .32, .01]); b.part(n, 'cylinder', 'matte', '#0a0a0a', [0, .002, 0], [.07, .004, .07]); return 2.2; },
  // Stadium terracing under a `stands` swarm: give it the swarm's at, face, members, cols and spacing and every row has a step to stand on
  // (the renderer lifts row r by .55 spacings and sets it back 1.1). Seats in the club colour, a roof and a back wall.
  terrace(b, n, o) { const sp = o.spacing ?? .62, rows = Math.ceil((o.members ?? 3000) / (o.cols ?? 100)), w = (o.cols ?? 100) * sp + 2, h = .55 * sp, d = 1.1 * sp;
    for (let r = 1; r <= rows; r++) { b.part(n, 'box', 'matte', '#8a8c90', [0, r * h / 2, -r * d], [w, r * h, d]); b.part(n, 'box', 'enamel', o.colour || '#c8282a', [0, r * h + .12, -r * d - d * .3], [w, .24, .08]); }
    b.part(n, 'box', 'matte', '#5a5c62', [0, (rows * h + 5) / 2, -rows * d - d], [w, rows * h + 5, .4]);
    b.part(n, 'box', 'metal', '#c8ccd2', [0, rows * h + 4.6, -rows * d / 2 - d], [w, .25, rows * d + 3], [-.08, 0, 0]);
    b.part(n, 'box', 'enamel', '#f4f4ee', [0, .55, 1.2], [w, 1.1, .12]); return rows * h + 5; },
  tee(b, n, o) { b.part(n, 'cylinder', 'wood', o.colour || '#f4f0e8', [0, .025, 0], [.008, .05, .008]); b.part(n, 'cylinder', 'wood', o.colour || '#f4f0e8', [0, .052, 0], [.02, .008, .02]); return .06; },
  'golf-ball'(b, n, o) { b.part(n, 'sphere', 'enamel', o.colour || '#f8f8f4', [0, .021, 0], [.021, .021, .021]); return .045; },
  bunker(b, n, o) { b.part(n, 'cylinder', 'stone', '#e8d8a8', [0, .002, 0], [o.radius || 3, .01, (o.radius || 3) * .6]); return .02; },
  'golf-cart'(b, n, o) { const c = o.colour || '#f4f0e8'; b.part(n, 'box', 'lacquer', c, [0, .45, 0], [1.1, .35, 2]); b.part(n, 'box', 'cloth', '#2a4a3a', [0, .75, .1], [1, .3, .5]); b.part(n, 'box', 'lacquer', c, [0, 1.8, 0], [1.2, .06, 1.8]); for (const x of [-.5, .5]) for (const z of [-.8, .8]) { b.part(n, 'cylinder', 'metal', '#c8ccd0', [x, 1.3, z * .9], [.02, 1, .02]); b.part(n, 'cylinder', 'lacquer', '#141414', [x * 1.05, .2, z], [.2, .12, .2], [0, 0, PI / 2]); } return 1.85; },
  // A removal van; its back doors swing open on hinge (do: open) to show the load.
  van(b, n, o) { const c = o.colour || '#e8e8e4';
    b.part(n, 'box', 'lacquer', c, [0, 1.35, -.4], [2, 2.2, 3.6]); b.part(n, 'box', 'lacquer', c, [0, 1, 2.2], [2, 1.5, 1.6]); b.part(n, 'box', 'glass', '#2a3a4a', [0, 1.45, 3.01], [1.8, .6, .02]);
    b.part(n, 'box', 'lacquer', '#2a6a4a', [1.01, 1.6, -.4], [.02, .5, 3]);
    for (const [x, z] of [[-.95, 2], [.95, 2], [-.95, -1.4], [.95, -1.4]]) b.part(n, 'cylinder', 'lacquer', '#1a1a1a', [x, .36, z], [.36, .24, .36], [0, 0, Math.PI / 2]);
    b.part(n, 'box', 'matte', '#1a1a1a', [0, 1.3, -2.15], [1.9, 2, .02]);
    for (const [x, y, z, w, h] of [[-.5, .55, -1.6, .6, .5], [.3, .55, -1.5, .7, .5], [-.4, 1.05, -1.7, .5, .5], [.5, 1.05, -1.2, .5, .4], [0, 1.55, -1.5, .6, .5]]) b.part(n, 'box', 'paper', '#c8a070', [x, y, z], [w, h, .5]);
    b.part(n, 'box', 'cloth', '#5a6a8a', [0, .7, -.6], [1.7, .5, .7]);
    for (const sd of [-1, 1]) { const d = b.node(n, t => M([sd * .99, 0, -2.2], [0, sd * 1.9 * (o.hinge ? o.hinge(t) : 0), 0])); b.part(d, 'box', 'lacquer', c, [-sd * .49, 1.35, -.02], [.98, 2.1, .05]); }
    return 2.5; },
  truck(b, n, o) { const c = o.colour || '#c8322a'; b.part(n, 'box', 'lacquer', c, [0, 1.6, 4.2], [2.4, 2.4, 2.2]); b.part(n, 'box', 'glass', '#1c2630', [0, 2.2, 5.31], [2.2, .9, .02]); b.part(n, 'box', 'metal', '#c8ccd0', [0, .9, 5.35], [2.2, .6, .06]); for (const s of [-1, 1]) b.part(n, 'cylinder', 'metal', '#c8ccd0', [s * 1.1, 2.6, 3.3], [.07, 2.2, .07]); b.part(n, 'box', 'metal', o.trailer || '#e8e8e4', [0, 2.1, -2.4], [2.5, 3, 10]); b.part(n, 'box', 'metal', '#3a3a3e', [0, .6, 0], [1.2, .3, 13]); for (const z of [4.6, 3, -5, -6.4]) for (const s of [-1, 1]) b.part(n, 'cylinder', 'lacquer', '#141414', [s * 1.1, .5, z], [.5, .32, .5], [0, 0, PI / 2]); for (const s of [-1, 1]) b.part(n, 'sphere', 'matte', '#fff4c8', [s * .9, 1.1, 5.36], [.14, .1, .04], undefined, t => 2 + 3 * o.on(t)); return 3.6; },
  guardrail(b, n, o) { const l = o.length || 20; b.part(n, 'box', 'metal', '#b8bcc2', [0, .6, 0], [.05, .3, l]); for (let z = -l / 2; z <= l / 2; z += 2) b.part(n, 'box', 'metal', '#8a8e96', [-.08, .35, z], [.1, .7, .1]); return .75; },
  'road-sign'(b, n, o) { for (const s of [-1, 1]) b.part(n, 'cylinder', 'metal', '#8a8e96', [s * 1.2, 2, 0], [.06, 4, .06]); b.part(n, 'box', 'enamel', o.colour || '#1a6a3a', [0, 3.6, .05], [3.2, 1.4, .06]); b.part(n, 'box', 'enamel', '#f4f4f0', [0, 3.6, .09], [3, 1.2, .01]); b.part(n, 'box', 'enamel', o.colour || '#1a6a3a', [0, 3.6, .1], [2.9, 1.1, .01]); b.part(n, 'box', 'matte', '#f4f4f0', [-.6, 3.85, .11], [1.4, .14, .01]); b.part(n, 'box', 'matte', '#f4f4f0', [-.4, 3.5, .11], [1.8, .14, .01]); b.part(n, 'box', 'matte', '#f4f4f0', [1.1, 3.6, .11], [.5, .1, .01]); return 4.3; },
  smoke(b, n, o) { for (let i = 0; i < 9; i++) { const p = b.node(n, t => { const u = ((t * (o.rate ?? .5) + i / 9) % 1); return M([.3 * sin(i * 2.1 + u * 3), u * (o.height || 3), .2 * cos(i * 1.7)], [0, 0, 0], [.2 + u * .9, .2 + u * .9, .2 + u * .9]); }); b.part(p, 'sphere', 'matte', o.colour || '#8a8a8a', [0, 0, 0], [.5, .5, .5]).opacity = .5; } return o.height || 3; },
  'bunk-bed'(b, n, o) { for (const x of [-.95, .95]) for (const z of [-.45, .45]) b.part(n, 'box', 'metal', '#5a6068', [x, .95, z], [.06, 1.9, .06]); for (const y of [.4, 1.45]) { b.part(n, 'box', 'metal', '#5a6068', [0, y, 0], [1.96, .06, .96]); b.part(n, 'box', 'cloth', y < 1 ? (o.colour || '#3a5a8a') : (o.top || '#8a3a3a'), [0, y + .1, 0], [1.9, .14, .9]); b.part(n, 'box', 'cloth', '#f2ece0', [-.75, y + .22, 0], [.35, .1, .6]); } return 1.9; },
  poster(b, n, o) { b.part(n, 'box', 'paper', o.colour || '#e8a23a', [0, 0, 0], [o.width || .8, (o.width || .8) * 1.4, .01]); b.part(n, 'box', 'paper', o.ink || '#1a1a2a', [0, .1, .006], [(o.width || .8) * .7, (o.width || .8) * .5, .01]); return (o.width || .8) * 1.4; },
  fryer(b, n, o) { b.part(n, 'box', 'metal', '#b8bcc2', [0, .5, 0], [.9, 1, .7]); b.part(n, 'box', 'metal', '#3a2a14', [0, 1.0, 0], [.7, .02, .5]); for (const x of [-.18, .18]) { b.part(n, 'box', 'metal', '#c8ccd0', [x, 1.08, 0], [.3, .14, .4]); b.part(n, 'cylinder', 'lacquer', '#1a1a1a', [x, 1.2, .3], [.02, .3, .02], [.5, 0, 0]); } return 1.2; },
  grill(b, n, o) { b.part(n, 'box', 'metal', '#9aa0a8', [0, .45, 0], [1.4, .9, .8]); b.part(n, 'box', 'metal', '#1a1a1c', [0, .91, 0], [1.3, .02, .7]); for (let i = 0; i < 4; i++) { b.part(n, 'cylinder', 'cloth', '#6a3a1e', [-.45 + i * .3, .94, (i % 2) * .2 - .1], [.1, .03, .1]); } b.part(n, 'box', 'matte', '#ff7a2a', [0, .89, 0], [1.2, .01, .6], undefined, t => 1 + .3 * sin(t * 5)); return .95; },
  'menu-board'(b, n, o) { b.part(n, 'box', 'lacquer', '#141416', [0, 0, 0], [o.width || 4, 1.2, .08]); for (let i = 0; i < 3; i++) { b.part(n, 'box', 'matte', ['#ffd24a', '#ff6a3a', '#7affb0'][i], [(i - 1) * (o.width || 4) / 3, .2, .05], [(o.width || 4) / 3.6, .45, .01], undefined, 1.6); b.part(n, 'box', 'matte', '#f4f4f0', [(i - 1) * (o.width || 4) / 3, -.35, .05], [(o.width || 4) / 4.5, .08, .01], undefined, 1.2); } return 1.2; },
  burger(b, n, o) { const s = o.size || 1; for (const [y, h, r, c] of [[0, .03, .09, '#d89a4a'], [.03, .03, .1, '#5a2a14'], [.055, .01, .105, '#f2c23a'], [.065, .012, .1, '#5a9a2a'], [.077, .05, .095, '#e0a254']]) b.part(n, 'cylinder', 'matte', c, [0, (y + h / 2) * s, 0], [r * s, h * s, r * s]); return .13 * s; },
  fries(b, n, o) { b.part(n, 'lathe', 'paper', '#c82a2a', [0, 0, 0], [.07, .14, .05], undefined, 0, [[0, 0], [.8, 0], [1, 1], [0, 1]]); for (let i = 0; i < 9; i++) b.part(n, 'box', 'matte', '#f2c24a', [(i % 3 - 1) * .025, .16 + (i % 2) * .02, (Math.floor(i / 3) - 1) * .015], [.012, .09, .012], [(i % 3 - 1) * .2, 0, 0]); return .22; },
  ufo(b, n, o) { const hover = b.node(n, t => M([0, (o.lift ?? 6) + .3 * sin(t * 1.4), 0], [0, t * .6, 0])); b.part(hover, 'lathe', 'metal', o.colour || '#b8c0cc', [0, 0, 0], [2.6, .7, 2.6], undefined, 0, [[0, -.4], [.4, -.5], [1, -.1], [1, .05], [.45, .3], [0, .35]]); b.part(hover, 'sphere', 'glass', '#7affd8', [0, .3, 0], [.9, .6, .9]); for (let i = 0; i < 10; i++) b.part(hover, 'sphere', 'matte', ['#ff4a6a', '#ffd24a', '#7affb0'][i % 3], [2.45 * cos(i * PI / 5), -.05, 2.45 * sin(i * PI / 5)], [.09, .09, .09], undefined, t => 3 + 3 * (Math.floor(t * 6 + i) % 3 === 0)); const beam = b.part(n, 'lathe', 'matte', o.beam || '#aaffe0', [0, 0, 0], [1.6, (o.lift ?? 6) - .4, 1.6], undefined, t => 1.6 * o.on(t), [[1, 0], [.35, 1], [0, 1], [0, 0]]); beam.opacity = .18; b.lamp(n, [0, (o.lift ?? 6) - 1, 0], [1.4, 2.6, 2.2], o.power ?? 14, 9, o.on); return (o.lift ?? 6) + .7; },
  // Up to a million members in one draw: the GPU places, varies and animates each one.
  swarm(b, n, o) {
    const fig = SWARM_FIGURES[o.figure || 'person'];
    if (!fig) throw Error(`swarm.figure must be one of ${Object.keys(SWARM_FIGURES).join(', ')}`);
    if (!Number.isInteger(o.members) || o.members < 1 || o.members > 1048576) throw Error('swarm.members must be 1 to 1048576');
    const layout = ['field', 'stands', 'stream', 'cloud', 'heap'].indexOf(o.layout || 'field');
    if (layout < 0) throw Error('swarm.layout must be field, stands, stream, cloud or heap');
    const s = o.size ?? 1;
    // The model matrix stays unscaled, so member spacing is in metres; the figure's size goes into its triangles.
    const part = b.part(n, fig.shape, fig.material, o.colour || fig.colour, [0, 0, 0], [1, 1, 1], undefined, o.glow || 0, fig.profile);
    part.segments = fig.segments;
    part.size = fig.size.map(v => v * s);
    part.figure = o.figure || 'person';
    part.crowd = { count: o.members, layout, spacing: (o.spacing ?? fig.spacing) * s, extent: o.cols ?? o.lanes ?? 1, length: o.length ?? 20,
      seed: Math.floor(hash(o.id) * 997), variation: o.variation ?? .6, bob: o.bob ?? 0, speed: o.speed ?? 1 };
    part.shown = o.shown;
    part.bob = o.bobAt;
    if (fig.at) part.local = { at: fig.at.map(v => v * s) };
    const kit = o.kit ?? fig.kit ?? (o.figure === 'soldier' ? 'spear' : null);
    if (kit && !SWARM_KITS[kit]) throw Error(`swarm.kit must be one of ${Object.keys(SWARM_KITS).join(', ')}`);
    const body = fig.head ? BODY(fig.size[1]) : [];
    for (const k of [...body, ...(kit ? SWARM_KITS[kit] : [])]) {
      const q = b.part(n, k.shape, k.material, k.colour || o.colour || fig.colour, [0, 0, 0], [1, 1, 1], undefined, k.glow || 0, k.profile);
      Object.assign(q, { segments: 10, size: k.size.map(v => v * s), local: { at: k.at.map(v => v * s), rot: k.rot }, figure: k.head ? 'head' : 'kit',
        crowd: part.crowd, shown: o.shown, bob: o.bobAt });
    }
    return fig.size[1] * s;
  },
  'phone-flash'(b, n, o) { b.part(n, 'box', 'lacquer', '#1a1a1e', [0, 0, 0], [.08, .15, .015]); b.part(n, 'sphere', 'matte', '#ffffff', [0, .05, .01], [.02, .02, .02], undefined, t => (Math.floor(t * 7 + hash(o.id) * 9) % 9 === 0 ? 8 : 0)); return .15; },
  turret(b, n, o) { const aim = b.node(n, t => M([0, 1.4, 0], [-.5 - .15 * sin(t * .7 + hash(o.id || 't') * 6), .6 * sin(t * .4 + hash(o.id || 't') * 6), 0])); b.part(n, 'cylinder', 'metal', '#5a5e66', [0, .5, 0], [1.4, 1, 1.4]); b.part(n, 'cylinder', 'metal', '#7a7e86', [0, 1.1, 0], [.9, .4, .9]); b.part(aim, 'box', 'metal', '#8a8e96', [0, 0, 0], [1.2, .8, 1.2]); for (const x of [-.3, .3]) { b.part(aim, 'cylinder', 'metal', '#3a3e46', [x, 0, 1.4], [.12, 2, .12], [PI / 2, 0, 0]); b.part(aim, 'sphere', 'matte', o.glow || '#5ad8ff', [x, 0, 2.42], [.1, .1, .1], undefined, 4); } return 2; },
  dish(b, n, o) { b.part(n, 'cylinder', 'metal', '#c8ccd0', [0, 1.5, 0], [.2, 3, .2]); const tilt = b.node(n, t => M([0, 3.2, 0], [-.7, t * .1 + hash(o.id || 'd') * 6, 0])); b.part(tilt, 'lathe', 'metal', '#e8eaec', [0, 0, 0], [2, .6, 2], undefined, 0, [[0, 0], [.6, .1], [1, .4], [.97, .42], [0, .03]]); b.part(tilt, 'cylinder', 'metal', '#c8ccd0', [0, 1, 0], [.04, 2, .04]); b.part(tilt, 'sphere', 'matte', '#ff4a3a', [0, 2, 0], [.1, .1, .1], undefined, t => 2 + 3 * (sin(t * 3) > .6)); return 4.5; },
  dome(b, n, o) { b.part(n, 'lathe', 'metal', o.colour || '#d8dce2', [0, 0, 0], [o.radius || 3, o.radius || 3, o.radius || 3], undefined, 0, 'dome'); b.part(n, 'box', 'glass', '#5ad8ff', [0, (o.radius || 3) * .4, (o.radius || 3) * .92], [1.2, .5, .1], undefined, 1.5); return o.radius || 3; },
  plank(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#8a6a42', [0, .02, 0], [o.width || .25, .04, o.length || 2.4], [0, 0, o.tilt || 0]); return .05; },
  bucket(b, n, o) { b.part(n, 'lathe', 'metal', o.colour || '#8a9098', [0, 0, 0], [.2, .35, .2], undefined, 0, [[0, 0], [.8, 0], [1, 1], [.95, 1], [.76, .05], [0, .05]]); return .35; }
});
