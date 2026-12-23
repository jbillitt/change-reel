// Actors and props for cinematic plays: a tiny scene graph, rigged characters and a prop shelf.
// Every part is a pure function of time, so any frame can be rendered without a preroll.
import { multiply } from './motion.js';
import { bodyHeight, cast, embody, outfit, PEOPLE, RIG } from './people.mjs';
import { quadruped } from './animals.mjs';
import { droid, FRAME, humanoid } from './robots.mjs';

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
  coat: [[0, .02], [.25, 0], [.262, .01], [.235, .15], [.196, .33], [.17, .36], [0, .37]],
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
  // Somewhere to sit: the middle of the seat's top, facing the node's +z.
  const seats = [], seat = (n, ...at) => { for (const p of at) seats.push({ n, at: p }); };
  return { objects, lamps, node, part, lamp, seat, seats, walls: [], people: [], extras: [] };
}

// Head channels are [yaw, pitch, roll]; M takes [rx, ry, rz].
const look = ([yaw, pitch, roll]) => [pitch, yaw, roll];
const TRUNK = { around: 10, steps: 1, sections: [[0, .9, 0, .15, .1], [0, 1.06, .005, .145, .1], [0, 1.24, 0, .172, .115], [0, 1.38, -.015, .175, .095], [0, 1.45, -.02, .075, .06]] };
// A low-poly figure stays a figure from across a stadium; its head takes a skin tone in the shader.
const SWARM_FIGURES = {
  person: { shape: 'loft', material: 'cloth', colour: '#7a8aa0', head: true, size: [1, 1, 1], spacing: .75, profile: TRUNK },
  tuft: { shape: 'blades', material: 'feather', colour: '#5f8f3c', size: [1, .12, 1], spacing: .3 },
  leaf: { shape: 'leaves', material: 'feather', colour: '#4f7434', size: [1, 1, 1], spacing: .3, profile: { count: 13, radius: .2, leaf: .062 } },
  parcel: { shape: 'box', material: 'paper', colour: '#c89a5a', size: [.5, .36, .4], spacing: .6, segments: 4 },
  envelope: { shape: 'box', material: 'paper', colour: '#f2ece0', size: [.44, .03, .3], spacing: .5, segments: 4 },
  orb: { shape: 'sphere', material: 'enamel', colour: '#5ad8ff', size: [.3, .3, .3], spacing: .5, segments: 10 },
  coin: { shape: 'cylinder', material: 'metal', colour: '#e0b040', size: [.3, .05, .3], spacing: .4, segments: 12 },
  cone: { shape: 'lathe', material: 'enamel', colour: '#ff6a1a', size: [.35, .6, .35], spacing: .7, segments: 8, profile: [[0, 0], [1, 0], [1, .06], [.3, 1], [0, 1]] },
  duck: { shape: 'sphere', material: 'enamel', colour: '#f2c230', size: [.3, .26, .38], spacing: .55, segments: 8 },
  cow: { shape: 'loft', material: 'cloth', colour: '#3a2e26', size: [1, 1, 1], spacing: 2.2, kit: 'cow', profile: { around: 12, steps: 2, sections: [[0, 1.06, -.78, .13, .2], [0, 1.04, -.6, .29, .32], [0, .98, -.1, .33, .36], [0, 1, .36, .29, .34], [0, 1.1, .66, .19, .27], [0, 1.26, .88, .12, .17]] } },
  sheep: { shape: 'loft', material: 'cloth', colour: '#ece6d8', size: [1, 1, 1], spacing: 1.2, kit: 'sheep', profile: { around: 12, steps: 2, sections: [[0, .74, -.48, .2, .2], [0, .72, -.2, .3, .29], [0, .72, .2, .29, .28], [0, .8, .44, .17, .18]] } },
  soldier: { shape: 'loft', material: 'cloth', colour: '#7a3a30', head: true, size: [1.06, 1.04, 1.1], spacing: .9, profile: TRUNK },
  ball: { shape: 'sphere', material: 'enamel', colour: '#f8f8f4', size: [.1, .1, .1], spacing: .3, segments: 6 },
  horse: { shape: 'loft', material: 'cloth', colour: '#6a4026', size: [1, 1, 1], spacing: 1.8, kit: 'jockey', profile: { around: 12, steps: 2, sections: [[0, 1.34, -.86, .15, .2], [0, 1.34, -.62, .27, .3], [0, 1.28, -.1, .27, .31], [0, 1.3, .42, .25, .33], [0, 1.5, .78, .15, .26], [0, 1.86, 1.04, .1, .17], [0, 2.1, 1.2, .08, .12]] } },
  car: { shape: 'shell', material: 'lacquer', colour: '#b83a2a', size: [1, 1, 1], at: [0, .58, 0], spacing: 2.8, segments: 4, kit: 'car', profile: { w: 1.78, h: .52, d: 4.25, r: .17, top: [.95, .95], bottom: [.96, .97], n: 3 } },
};

// Extra parts worn or carried by every member of a swarm. Each part is its own crowd draw with the
// same layout and seed, so it lands on the same member; `at` and `rot` are in the member's own space (front is +z).
// What a crowd of people carries is anchored to the hand or the head it was drawn at.
const HANDS = { umbrella: { L: [.15, 1.35, 0] }, torch: { L: [.26, 1.2, .12], R: [-.27, 1.15, .12] }, spear: { L: [.27, 1.1, .12], R: [-.2, 1, .1] }, sword: { L: [.27, .94, .2], R: [-.2, 1, .1] } };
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
    { shape: 'lathe', material: 'metal', colour: '#8d949c', size: [.108, .15, .132], at: [0, 1.6, .012], profile: [[0, 1], [.34, .95], [.68, .74], [.9, .42], [.97, .1], [1.2, .02], [1.2, -.02], [.95, 0]] },
    { shape: 'cylinder', material: 'wood', colour: '#6a4a2a', size: [.28, .035, .28], at: [-.2, 1.0, .2], rot: [PI / 2, 0, 0], tint: '#8a2a22' },
    { shape: 'sphere', material: 'metal', colour: '#a8adb4', size: [.07, .07, .05], at: [-.2, 1.0, .22] },
    { shape: 'cylinder', material: 'wood', colour: '#7a5a36', size: [.018, 2.3, .018], at: [.27, 1.15, .12] },
    { shape: 'sphere', material: 'metal', colour: '#c8ccd2', size: [.03, .12, .012], at: [.27, 2.36, .12] }],
  sword: [
    { shape: 'lathe', material: 'metal', colour: '#8d949c', size: [.108, .15, .132], at: [0, 1.6, .012], profile: [[0, 1], [.34, .95], [.68, .74], [.9, .42], [.97, .1], [1.2, .02], [1.2, -.02], [.95, 0]] },
    { shape: 'cylinder', material: 'wood', colour: '#6a4a2a', size: [.28, .035, .28], at: [-.2, 1.0, .2], rot: [PI / 2, 0, 0] },
    { shape: 'box', material: 'metal', colour: '#d4d8de', size: [.045, .78, .012], at: [.27, 1.42, .2] },
    { shape: 'box', material: 'metal', colour: '#b08a3a', size: [.2, .035, .045], at: [.27, 1.02, .2] },
    { shape: 'cylinder', material: 'cloth', colour: '#3a2a1e', size: [.02, .14, .02], at: [.27, .94, .2] }],
  car: [{ shape: 'shell', material: 'lacquer', colour: '#0f1418', at: [0, 1.04, -.18], profile: { w: 1.55, h: .56, d: 2.35, r: .17, top: [.82, .62], n: 3 } },
    { shape: 'shell', material: 'lacquer', colour: null, at: [0, 1.31, -.18], profile: { w: 1.24, h: .06, d: 1.42, r: .028, n: 2 } },
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].flatMap(([x, z]) => [{ shape: 'cylinder', material: 'matte', colour: '#141416', size: [.34, .22, .34], at: [x * .8, .34, z * 1.32], rot: [0, 0, PI / 2] }, { shape: 'cylinder', material: 'metal', colour: '#b8bcc2', size: [.2, .23, .2], at: [x * .805, .34, z * 1.32], rot: [0, 0, PI / 2] }]),
    ...[-1, 1].flatMap(x => [{ shape: 'shell', material: 'matte', colour: '#fff4d8', at: [x * .62, .66, 2.07], profile: { w: .4, h: .13, d: .08, r: .04, n: 2 } }, { shape: 'shell', material: 'matte', colour: '#e8301f', at: [x * .62, .7, -2.07], profile: { w: .38, h: .11, d: .07, r: .034, n: 2 } }]),
    { shape: 'shell', material: 'matte', colour: '#17191c', at: [0, .4, 0], profile: { w: 1.62, h: .16, d: 4.36, r: .06, n: 2 } }],
  jockey: [
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'loft', material: 'cloth', colour: '#4a2c1a', profile: { around: 7, steps: 1, sections: [[x * .15, 1.2, z * .62, .1, .15], [x * .17, .72, z * .62, .055, .07], [x * .17, .4, z * .6, .036, .04], [x * .17, .06, z * .62, .05, .055]] } })),
    { shape: 'loft', material: 'cloth', colour: '#5a3620', profile: { around: 9, steps: 2, sections: [[0, 2.16, 1.14, .09, .12], [0, 2.1, 1.36, .08, .1], [0, 1.94, 1.62, .055, .062]] } },
    { shape: 'loft', material: 'cloth', colour: '#1a1410', profile: { around: 6, steps: 1, sections: [[0, 1.44, -.92, .04, .04], [0, 1.2, -1.04, .06, .05], [0, .72, -1.02, .02, .02]] } },
    { shape: 'box', material: 'cloth', colour: '#e8c83a', size: [.36, .44, .3], at: [0, 1.98, .1], rot: [.5, 0, 0], tint: true },
    { shape: 'sphere', material: 'matte', colour: '#d8a080', size: [.11, .12, .11], at: [0, 2.32, .32] },
    { shape: 'sphere', material: 'cloth', colour: '#c8282a', size: [.12, .08, .12], at: [0, 2.4, .32] }],
  cow: [
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'loft', material: 'cloth', colour: '#332821', profile: { around: 7, steps: 1, sections: [[x * .19, .9, z * .54, .11, .15], [x * .21, .56, z * .55, .07, .085], [x * .21, .32, z * .53, .044, .05], [x * .21, .05, z * .55, .058, .062]] } })),
    { shape: 'loft', material: 'cloth', colour: '#3a2e26', profile: { around: 10, steps: 2, sections: [[0, 1.42, .92, .11, .12], [0, 1.38, 1.06, .125, .13], [0, 1.22, 1.24, .09, .1]] } },
    { shape: 'loft', material: 'matte', colour: '#c9a894', profile: { around: 9, steps: 1, sections: [[0, 1.21, 1.24, .092, .1], [0, 1.15, 1.33, .088, .08]] } },
    ...[-1, 1].map(x => ({ shape: 'loft', material: 'cloth', colour: '#332821', profile: { around: 6, steps: 1, sections: [[x * .1, 1.44, .96, .03, .035], [x * .2, 1.42, .94, .035, .05], [x * .27, 1.38, .93, .012, .02]] } })),
    ...[-1, 1].map(x => ({ shape: 'cylinder', material: 'enamel', colour: '#ece4cc', size: [.022, .2, .022], at: [x * .13, 1.56, .97], rot: [0, 0, x * -.7] })),
    { shape: 'cylinder', material: 'cloth', colour: '#2a2018', size: [.018, .66, .018], at: [0, .84, -.92], rot: [.12, 0, 0] }],
  sheep: [
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, z]) => ({ shape: 'cylinder', material: 'matte', colour: '#2a2420', size: [.034, .5, .034], at: [x * .15, .25, z * .32] })),
    { shape: 'loft', material: 'matte', colour: '#2a2420', profile: { around: 8, steps: 1, sections: [[0, .95, .56, .085, .09], [0, .9, .7, .075, .08], [0, .8, .82, .045, .05]] } },
    ...[-1, 1].map(x => ({ shape: 'loft', material: 'matte', colour: '#2a2420', profile: { around: 5, steps: 1, sections: [[x * .07, .98, .6, .02, .025], [x * .17, .94, .6, .008, .02]] } }))],
  cap: [{ shape: 'sphere', material: 'cloth', colour: '#2c3a5a', size: [.15, .07, .15], at: [0, 1.66, 0] },
    { shape: 'box', material: 'cloth', colour: '#2c3a5a', size: [.2, .015, .12], at: [0, 1.64, .13] }],
  umbrella: [{ shape: 'lathe', material: 'cloth', colour: '#e8e4dc', size: [.55, .22, .55], at: [.15, 2.0, 0], profile: [[0, 1], [.2, .9], [.6, .45], [1, 0], [.98, -.02], [0, .02]] },
    { shape: 'cylinder', material: 'metal', colour: '#2a2a2e', size: [.012, .7, .012], at: [.15, 1.7, 0] }],
};
export const hash = (s, k = 0) => { let h = 2166136261 ^ k; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };

// ---------- characters ----------
// Kinds are presets over four bodies: person, robot, blob and critter.
export const KINDS = {
  person: {}, robot: { body: 'robot' }, blob: { body: 'blob' }, critter: { body: 'critter' },
  alien: { person: 'visitor', hairStyle: 'bald', costume: 'pullover', outfit: '#5d6b74', trousers: '#4a565e', eyeColour: '#0c0c10' },
  knight: { outfit: '#8d97a3', outfitMaterial: 'metal', hat: 'helmet', hold: 'sword' },
  wizard: { outfit: '#3d3a8f', robe: true, hat: 'wizard', hold: 'staff', beard: '#e8e4dc' },
  cowboy: { outfit: '#8a5a3a', hat: 'cowboy', trousers: '#3b4a63' },
  detective: { outfit: '#8f7a5a', costume: 'field', coat: true, trousers: '#2a2622', hat: 'fedora' },
  astronaut: { outfit: '#eef0f2', hat: 'space', trousers: '#eef0f2', shoes: '#b9bec4' },
  judge: { outfit: '#1c1c22', robe: true, hair: '#eeeeea', hairStyle: 'wig' },
  chef: { outfit: '#f4f4f0', hat: 'chef', trousers: '#2a2a2a' },
  worker: { outfit: '#f08a24', hat: 'hard-hat', trousers: '#33445a' },
  royal: { outfit: '#7a1f2b', robe: true, hat: 'crown' },
  orc: { person: 'orc', outfit: '#4a3a2a', costume: 'field', outfitMaterial: 'cloth', hairStyle: 'bald', build: 'broad', trousers: '#2a2018' },
  nerd: { outfit: '#c8b48a', costume: 'pullover', glasses: '#1a1a1a', hairStyle: 'crop', trousers: '#5a5444', shoes: '#4a3a2a', accessories: ['backpack', 'pens'], build: 'slim' },
  jock: { outfit: '#b8282a', costume: 'field', hat: 'cap', hatColour: '#b8282a', trousers: '#2a3448', shoes: '#f4f4f0', accessories: ['emblem'], accent: '#f4f4f0', build: 'regular' },
  biker: { outfit: '#1a1a1c', outfitMaterial: 'lacquer', costume: 'blazer', beard: '#3a2a1e', hairStyle: 'long', trousers: '#2a3448', shoes: '#141414', accessories: ['headband', 'chain'], accent: '#8a2a2a', build: 'round' },
  hero: { outfit: '#2a4ab8', costume: 'pullover', trousers: '#2a4ab8', shoes: '#c8282a', accessories: ['cape', 'mask', 'emblem'], accent: '#c8282a', build: 'round' },
  prisoner: { outfit: '#e8782a', costume: 'shirt', trousers: '#e8782a', shoes: '#f4f4f0', accessories: ['cuffs'] },
  villager: { outfit: '#7a5a3a', costume: 'field', trousers: '#4a3a2a', hat: 'cap', hatColour: '#5a4a3a', hold: 'pitchfork' },
  mover: { outfit: '#2a6a4a', costume: 'field', hat: 'cap', hatColour: '#2a6a4a', trousers: '#2a2f3a', accessories: ['gloves'] },
  guide: { outfit: '#2a2a2e', robe: true, hold: 'lantern', hairStyle: 'bun', hair: '#d8d8d0', accessories: ['necklace'] },
  ghost: { body: 'blob', colour: '#e8eef8' },
  golfer: { outfit: '#f4d8e0', costume: 'shirt', hat: 'cap', hatColour: '#f4f4f0', trousers: '#c8c0a8', shoes: '#f4f4f0' },
  caddie: { outfit: '#f4f4f0', costume: 'field', hat: 'cap', hatColour: '#2a4a2a', trousers: '#2a3a2a' },
  gnu: { body: 'critter', colour: '#5d544c', horns: true, species: 'gnu' }, dog: { body: 'critter', species: 'dog', colour: '#b58a58' }, cat: { body: 'critter', species: 'cat', colour: '#8a7a6a' }, cow: { body: 'critter', species: 'cow', colour: '#e9e4da' },
  duck: { body: 'blob', colour: '#f3d33b', beak: true }
};
const OUTFITS = ['#3b6ea8', '#b8433a', '#4f8a5b', '#d6a23a', '#6b4f9a', '#2f2f38', '#c46a8e', '#3c8c94',
  '#9b5331', '#2c495e', '#a4395e', '#6a7645', '#5066a1', '#cf7654', '#246758', '#82597a', '#998565'];

const COSTUMES = ['suit', 'blazer', 'dinner', 'pullover', 'polo', 'tee', 'field', 'shirt', 'overalls', 'dress'];
const USUAL = { man: ['blazer', 'pullover', 'field', 'shirt', 'polo'], woman: ['blazer', 'pullover', 'shirt', 'shirt', 'dress', 'field'] };
// Ready-made ensemble members. Colours are left to the reel's casting seed.
const performers = {
  vale: { sex: 'woman', costume: 'blazer', build: 'slim', hairStyle: 'bun', glasses: true },
  moss: { sex: 'man', costume: 'pullover', build: 'round', hairStyle: 'curly', scarf: true },
  kit: { costume: 'field', hairStyle: 'crop', satchel: true },
  pip: { costume: 'shirt', build: 'slim', hairStyle: 'short', tie: '#732d34' }
};
const picker = (id, seed) => (list, salt) => list[Math.floor(hash(`${seed}:${id}`, salt) * list.length)];

// Reserve distinct wardrobe colours for principals across the whole reel, not
// just the current shot. Uniformed roles and authored colours take precedence.
export function wardrobe(list, seed = '', voices = new Map()) {
  const ids = [...new Set(list.filter(c => !c.count && (!c.kind || c.kind === 'person')).map(c => c.id))].sort();
  const assigned = new Map(), used = new Set();
  for (const id of ids) {
    if (used.size === OUTFITS.length) used.clear();
    let i = Math.floor(hash(`${seed}:${id}`, 2) * OUTFITS.length);
    while (used.has(i)) i = (i + 1) % OUTFITS.length;
    used.add(i);
    assigned.set(id, OUTFITS[i]);
  }
  // Every principal is a different person, and the same one in every scene.
  const people = assigned.people = new Map(), taken = new Set();
  assigned.voices = voices;
  for (const c of [...list].sort((a, z) => (a.id < z.id ? -1 : a.id > z.id ? 1 : 0))) {
    if (c.count || people.has(c.id) || !Object.hasOwn(KINDS, c.kind || 'person') || (KINDS[c.kind || 'person'].body || 'person') !== 'person') continue;
    const k = cast({ voice: voices.get(c.id), ...performers[c.performer], ...KINDS[c.kind || 'person'], ...c }, picker(c.id, seed), taken);
    people.set(c.id, k.person);
    taken.add(k.person);
  }
  return assigned;
}

export function dress(actor, seed = '', assigned) {
  const base = KINDS[actor.kind || 'person'];
  if (!base) throw Error(`Unknown cast kind "${actor.kind}"; use ${Object.keys(KINDS).join(', ')}`);
  if (actor.performer && !Object.hasOwn(performers, actor.performer))
    throw Error(`Unknown performer "${actor.performer}"; use ${Object.keys(performers).join(', ')}`);
  const k = { ...performers[actor.performer], ...base, ...actor };
  const pick = picker(actor.id, seed);
  k.body ||= 'person';
  k.legsAuthored = !!k.trousers; k.shoesAuthored = !!k.shoes;
  // A sports kit: a team colour (shirt and socks, white shorts) or each part named, e.g. a keeper.
  if (k.kit) {
    const c = typeof k.kit === 'string' ? { shirt: k.kit } : k.kit;
    if (!c.shirt) throw Error(`${actor.id}: kit needs a shirt colour`);
    Object.assign(k, { outfit: c.shirt, shorts: c.shorts || '#f4f4f0', socks: c.socks || c.shirt, trousers: '#f4f4f0', robe: false, hat: c.hat || 'none', costume: 'shirt',
      shoes: c.boots || '#141414', hold: k.hold, tie: false });
  }
  k.outfit ||= k.colour || (k.costume === 'dinner' ? '#17181c' : assigned?.get(actor.id)) || pick(OUTFITS, 2);
  k.colour ||= k.outfit;
  k.trousers ||= '#2b2f3a';
  k.shoes ||= '#1d1713';
  k.scale ??= 1;
  if (k.body === 'person') {
    k.voice ||= assigned?.voices?.get(actor.id);
    k.person ||= assigned?.people?.get(actor.id);
    cast(k, pick);
    const uniform = k.tie || k.robe || k.outfitMaterial || (k.kind && k.kind !== 'person');
    k.costume ||= uniform ? 'shirt' : pick(USUAL[k.sex], 9);
    if (!COSTUMES.includes(k.costume)) throw Error(`Unknown costume "${k.costume}"; use ${COSTUMES.join(', ')}`);
    if (!['suit', 'blazer', 'dinner'].includes(k.costume) && !uniform && !k.legsAuthored) k.jeans = hash(actor.id, 27) < .5;
    for (const a of k.accessories || []) if (a === 'gloves') k.gloves ||= '#3a3a3a';
    k.wear = outfit(k, pick);
  }
  return k;
}

// A real eye line, for cameras: the mean of the people here.
export const humanHeight = bodyHeight;
export const humanEyeLine = 1.655 / bodyHeight;

// Builds a character under node `root`; `pose(t)` returns the joint state the director computes.
// Things carried upright in a closed hand: the radius the fingers close on, how far the rim is above the hand, the
// rim's own radius, and the finger curls. The hand goes to the thing's place and the arm follows it, never the reverse.
const GRIPS = {
  pint: { r: .038, lip: .078, rim: .042, fingers: [.72, .66, .62, 0] },
  mug: { r: .041, lip: .05, rim: .041, fingers: [.7, .64, .6, 0] },
  beaker: { r: .019, lip: .06, rim: .02, fingers: [1.12, 1.05, .8, 0] },
};
const unit3 = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const dot3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], cross3 = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const square = (v, n) => unit3(v.map((x, i) => x - n[i] * dot3(v, n)));  // v made perpendicular to n
const frame = (x, y, z, at) => [...x, 0, ...y, 0, ...z, 0, ...at, 1];
// The arm that carries a full glass: a two-bone reach, with the hand upright and the elbow low. All in the trunk's space.
function reachFor(p, side, S, facts, grip, neutral) {
  const right = side < 0, L = RIG.arm, a = right ? p.armR : p.armL, f = right ? p.elbowR : p.elbowL, k = smooth01(p.sip || 0);
  const at = multiply(multiply(M(S, [f / 2 - a[0], a[2] || 0, side * a[1]]), M([0, -L, 0], [-f, 0, 0])), M([0, -L, 0]));
  const within = (v, lo, hi) => max(lo, min(hi, v));
  // Where the gesture puts the wrist, kept where a person would carry a drink: in front, from the waist to a toast.
  const wrist = [side * within(side * at[12], .15, .4), within(at[13], S[1] - .29, S[1] + .1), within(at[14], .2, .48)];
  const t = neutral(p), up = unit3([t[1], t[5], t[9]]), H = multiply(M(facts.head, look(p.head)), M([0, facts.chin[1] + .043, facts.chin[2] + .028]));
  const ahead = square([H[8], H[9], H[10]], up), tilt = k * (.55 + .55 * (p.drunk || 0));
  const Z = unit3(up.map((v, i) => v * cos(tilt) - ahead[i] * sin(tilt))), front = square(ahead, Z);
  const hold = [-side * (grip.r + .017), -.083, .004];
  const place = (W, Y) => { const X = cross3(Y, Z); return W.map((v, i) => v + X[i] * hold[0] + Y[i] * hold[1] + Z[i] * hold[2]); };
  let Y = square([side * .35, -.1, -1], Z);
  const low = place(wrist, Y), lips = [12, 13, 14].map((j, i) => H[j] + front[i] * grip.rim - Z[i] * grip.lip);
  const G = low.map((v, i) => v + (lips[i] - v) * k + ahead[i] * .07 * sin(PI * k));
  let W, E;
  for (let n = 0; n < 4; n++) {
    const X = cross3(Y, Z); W = G.map((v, i) => v - X[i] * hold[0] - Y[i] * hold[1] - Z[i] * hold[2]);
    const d = W.map((v, i) => v - S[i]), far = Math.hypot(...d), l = min(far, 2 * L - .004), n1 = unit3(d);
    if (l < far) W = S.map((v, i) => v + n1[i] * l);
    const out = square([side * (.42 + .35 * k), -1, -.3], n1), h = Math.sqrt(max(0, L * L - l * l / 4));
    E = S.map((v, i) => v + n1[i] * l / 2 + out[i] * h);
    Y = square(E.map((v, i) => v - W[i]), Z);
  }
  const u = unit3(E.map((v, i) => v - S[i])), w = unit3(W.map((v, i) => v - E[i])), y = u.map(v => -v), z = square(w, u), x = cross3(y, z), y2 = w.map(v => -v);
  return { shoulder: frame(x, y, z, S), elbow: frame(x, y2, cross3(x, y2), E), palm: frame(cross3(Y, Z), Y, Z, W), hold };
}
// Keeps an arm out of the body it belongs to. The trunk and head are ellipsoids; whatever of the elbow, forearm, wrist
// or hand is inside is pushed to the surface, and the two bones are solved again. An arm that is clear is untouched.
function clearOf(arm, side, S, facts, p) {
  const L = RIG.arm, at = m => [m[12], m[13], m[14]], sat = smooth01(((side > 0 ? p.legL : p.legR) - .6) / .6);
  const H = facts.head, trunk = [[0, .3, .01, S[0] * side * .93 + .012, .36, facts.sex === 'woman' ? .158 : .142], [0, -.02, 0, .172, .2, .135], [H[0], H[1] + .045, H[2] + .012, .082, .125, .1]];
  const out = (v, r) => {
    let push = [0, 0, 0];
    trunk.forEach(([x, y, z, a, b, c], i) => {
      const d = [v[0] - x, v[1] - y, v[2] - z], q = [d[0] / (a + r), d[1] / (b + r), d[2] / (c + r)], l = Math.hypot(...q);
      if (l >= 1) return;
      // Out through the front or the side, whichever is nearer, never up through the shoulder.
      const n = [d[0] / (a + r) ** 2 + side * .4, i === 2 ? d[1] / (b + r) ** 2 : 0, d[2] / (c + r) ** 2 + (d[2] > -.03 ? 4 : -2)], k = unit3(n), A = (k[0] / (a + r)) ** 2 + (k[1] / (b + r)) ** 2 + (k[2] / (c + r)) ** 2, B = q[0] * k[0] / (a + r) + q[1] * k[1] / (b + r) + q[2] * k[2] / (c + r);
      const step = (-B + Math.sqrt(max(0, B * B - A * (l * l - 1)))) / A;
      if (step > Math.hypot(...push)) push = k.map(x => x * step);
    });
    // A seated person's hands rest on the thighs, not in them.
    if (sat && v[2] > .02 && abs(v[0]) < .24 && v[1] < .1 + r) push = [push[0], max(push[1], (.1 + r - v[1]) * sat), push[2]];
    return push;
  };
  let E = at(arm.elbow), W = at(arm.palm), moved = 0;
  const reach = [-arm.palm[4], -arm.palm[5], -arm.palm[6]];
  for (let n = 0; n < 4; n++) {
    const e = out(E, .035), f = out(E.map((v, i) => (v + W[i]) / 2), .03), h = out(W.map((v, i) => v + reach[i] * .1), .022), w = out(W, .03);
    const most = [f.map(x => x * 1.2), h, w].reduce((q, v) => Math.hypot(...v) > Math.hypot(...q) ? v : q);
    moved += Math.hypot(...e) + Math.hypot(...most);
    if (Math.hypot(...e) + Math.hypot(...most) < 1e-4) break;
    W = W.map((v, i) => v + most[i]); E = E.map((v, i) => v + e[i] + most[i] * .5);
    const d = W.map((v, i) => v - S[i]), far = Math.hypot(...d), l = min(far, 2 * L - .003), n1 = unit3(d); W = S.map((v, i) => v + n1[i] * l);
    const pole = square(E.map((v, i) => v - S[i]), n1), up = Math.sqrt(max(0, L * L - l * l / 4)); E = S.map((v, i) => v + n1[i] * l / 2 + pole[i] * up);
  }
  return moved < 1e-4 ? arm : bones(arm, S, E, W);
}
// Shoulder, elbow and palm frames for an arm whose elbow is at E and wrist at W.
function bones(arm, S, E, W) {
  const u = unit3(E.map((v, i) => v - S[i])), w = unit3(W.map((v, i) => v - E[i])), y = u.map(v => -v), old = [arm.shoulder[0], arm.shoulder[1], arm.shoulder[2]];
  // The hinge keeps the side it had, so a nearly straight arm does not spin.
  const bent = 1 - max(0, min(1, dot3(u, w))), x0 = square(old, y), x1 = bent > 1e-5 ? cross3(y, square(w, u)) : x0, m = smooth01(bent / .02), x = square(x0.map((v, i) => v * (1 - m) + (dot3(x0, x1) < 0 ? x0[i] : x1[i]) * m), y);
  const y2 = w.map(v => -v), x2 = square(x, y2), c = arm.palm;
  return { ...arm, shoulder: frame(x, y, cross3(x, y), S), elbow: frame(x2, y2, cross3(x2, y2), E), palm: [...c.slice(0, 12), ...W, 1] };
}
// Where a hand goes when it touches the face or the other hand: the middle of the palm, the way the fingers point and
// the way the palm faces, for the right hand (x is negated for the left), from the head's joint or from the trunk's.
const TOUCH = {
  brow: { head: 1, at: [-.012, .062, .112], along: [.42, .88, .1], face: [.1, -.12, -1], fingers: [.22, .18, .3, .1] },
  chin: { head: 1, at: [-.03, -.085, .1], along: [.35, .9, .15], face: [.35, .25, -1], fingers: [1.15, .55, .35, 0] },
  crown: { head: 1, at: [-.06, .165, -.012], along: [.72, .35, -.55], face: [.5, -1, .1], fingers: [.6, .55, .3, .15] },
  temple: { head: 1, at: [-.135, .062, .07], along: [.93, .36, .02], face: [.25, -.6, -.75], fingers: [.04, .04, .1, 0] },
  mouth: { head: 1, at: [-.085, -.052, .15], along: [.75, .25, -.3], face: [.3, -.1, -1], fingers: [1.25, 1.1, .8, 0] },
  clap: { at: [-.02, .27, .33], along: [.12, .82, .56], face: [1, .05, 0], fingers: [.08, .08, .18, .06] },
};
function touching(arm, side, S, facts, p, { where, by, apart = 0, goal: own }) {
  const goal = own || TOUCH[where], flip = own ? v => v : ([x, y, z]) => [x * -side, y, z], L = RIG.arm, w = smooth01(by);
  const H = goal.head ? multiply(M(facts.head, look(p.head)), M([0, 0, 0])) : M(), turn = v => [0, 1, 2].map(j => H[j] * v[0] + H[4 + j] * v[1] + H[8 + j] * v[2]);
  // Faces differ in size; the marks were set on a head 8 cm wide at the temple and .156 from joint to crown.
  const spot = turn(flip([goal.at[0] - apart, goal.at[1] * (goal.head && goal.at[1] > 0 ? facts.top / .156 : 1), goal.at[2]])).map((v, i) => v + (goal.head ? H[12 + i] : 0));
  const Y = unit3(turn(flip(goal.along))).map(v => -v), n = square(turn(flip(goal.face)), Y), X = n.map(v => v * -side);
  const wrist = spot.map((v, i) => v + Y[i] * .085 - n[i] * .016), from = arm.palm.slice(12, 15), lift = sin(PI * w);
  let W = from.map((v, i) => v + (wrist[i] - v) * w + [side * .05, 0, .13][i] * lift);
  const d = W.map((v, i) => v - S[i]), far = Math.hypot(...d), l = min(far, 2 * L - .004), n1 = unit3(d); W = S.map((v, i) => v + n1[i] * l);
  const was = square(arm.elbow.slice(12, 15).map((v, i) => v - S[i]), n1), pole = square([side * .42, -1, where === 'temple' ? .1 : -.05], n1);
  const out = square(was.map((v, i) => v + (pole[i] - v) * w), n1), h = Math.sqrt(max(0, L * L - l * l / 4)), E = S.map((v, i) => v + n1[i] * l / 2 + out[i] * h);
  const mix = (j, v) => unit3(v.map((q, i) => arm.palm[j + i] * (1 - w) + q * w)), y = mix(4, Y), x = square(mix(0, X), y);
  const done = bones(arm, S, E, W);
  return { ...done, palm: frame(x, y, cross3(x, y), W) };
}
const smooth01 = v => { v = max(0, min(1, v)); return v * v * (3 - 2 * v); };

// A crowd of people: seven of the cast, dressed, each standing in three poses that the renderer thins and draws many
// times. Waiting is the first pose; an excited crowd (its bob) moves between the other two.
const STILL = { bob: 0, crouch: 0, lean: 0, twist: 0, sway: 0, support: 0, breath: 0, head: [0, 0, 0], armL: [.1, .1, 0], armR: [.1, .1, 0], elbowL: .3, elbowR: .3, legL: 0, legR: 0, kneeL: 0, kneeR: 0, mouth: 0, lips: 0, blink: 0, pupil: [0, 0], doubt: 0, surprise: 0, jitter: [0, 0, 0] };
const glad = { mouth: .5, surprise: .2, head: [0, -.12, 0] };
const WAITING = [{}, { armL: [.55, -.35, 0], elbowL: 1.3, armR: [.5, -.35, 0], elbowR: 1.35, support: .6 }, { armR: [-.1, .4, .5], elbowR: 1.2, support: -.7 }, { armL: [.3, -.1, 0], elbowL: .9, armR: [.3, -.1, 0], elbowR: .9 }, { support: .8, head: [.25, .05, .05] }];
const EXCITED = [
  { pace: 15, a: { touchL: { where: 'clap', by: 1, apart: .11 }, touchR: { where: 'clap', by: 1, apart: .11 } }, b: { touchL: { where: 'clap', by: 1 }, touchR: { where: 'clap', by: 1 } } },
  { pace: 8, a: { armL: [.3, 2.35, 0], armR: [.3, 2.35, 0], elbowL: .5, elbowR: .5 }, b: { armL: [.2, 2.75, 0], armR: [.2, 2.75, 0], elbowL: .15, elbowR: .15, bob: .02 } },
  { pace: 9, a: { armR: [1.9, .35, 0], elbowR: 1.5, armL: [.5, .25, 0], elbowL: 1.2, crouch: .03 }, b: { armR: [2.6, .3, 0], elbowR: .35, armL: [.4, .2, 0], elbowL: 1.3 } },
  { pace: 15, a: { touchL: { where: 'clap', by: 1, apart: .12 }, touchR: { where: 'clap', by: 1, apart: .12 }, lean: .06 }, b: { touchL: { where: 'clap', by: 1 }, touchR: { where: 'clap', by: 1 }, lean: .06 } },
  { pace: 7, a: { armL: [1.7, .5, 0], elbowL: 1.4, armR: [1.7, .5, 0], elbowR: 1.4, crouch: .04 }, b: { armL: [2.7, .25, 0], elbowL: .25, armR: [2.7, .25, 0], elbowR: .25 } }];
function multitude(b, n, o, fig, crowd, s) {
  const soldier = o.figure === 'soldier', kit = o.kit ?? (soldier ? 'spear' : null), pick = salt => hash(o.id, salt);
  if (kit && !SWARM_KITS[kit]) throw Error(`swarm.kit must be one of ${Object.keys(SWARM_KITS).join(', ')}`);
  const cap = kit === 'cap', hands = HANDS[kit], of = min(7, o.members), cell = .024;
  const women = Object.keys(PEOPLE).filter(p => PEOPLE[p].sex === 'woman' && p !== 'visitor'), men = Object.keys(PEOPLE).filter(p => PEOPLE[p].sex === 'man' && p !== 'orc');
  const mixed = !o.colour && !soldier && crowd.variation >= .4;
  let tall = 0;
  for (let i = 0; i < of; i++) {
    const man = soldier || (i + Math.floor(pick(1) * 2)) % 2, list = man ? men : women, id = `${o.id}#${i}`, own = o.colour || (soldier ? fig.colour : null), look = SHIRTS[Math.floor(hash(id, 3) * SHIRTS.length)];
    const outfit = own && (soldier || i < 5 || crowd.variation < .35) ? shade(own, .82 + .3 * hash(id, 4)) : look;
    const k = dress({ id, person: list[(Math.floor(pick(2) * list.length) + (soldier ? i : i >> 1)) % list.length], outfit: mixed ? '#a8a8a8' : outfit, colour: outfit, costume: soldier ? 'pullover' : ['pullover', 'tee', 'shirt', 'polo', 'field', 'tee', 'pullover'][i], hold: 'none', holdLeft: 'none',
      trousers: ['#2b3140', '#3a3a3e', '#3e382f', '#26282c', '#353b36'][i % 5], hat: cap && i % 3 ? 'cap' : 'none', ...(cap && { hatColour: look }), ...(soldier && { shoesStyle: 'boots', hairStyle: 'crop' }) }, o.id);
    k.wear = k.wear.filter(w => !/^(brow|lashes|teeth|tongue)/.test(w.name));
    const idle = hands ? {} : WAITING[Math.floor(hash(id, 5) * WAITING.length)], act = EXCITED[hands ? 2 : i % EXCITED.length];
    // Whatever is carried stays in its hand: that arm keeps to a carrying pose.
    const held = lift => ({ ...(hands?.L && { armL: [.55 + lift, .14, 0], elbowL: 1.25 - lift * .4 }), ...(hands?.R && { armR: [.5 + lift * (kit === 'torch' ? 1 : .2), .12, 0], elbowR: 1.3 }) });
    const poses = [{ ...STILL, ...idle, ...held(0) }, { ...STILL, ...glad, ...(hands?.R ? {} : act.a), ...held(.35) }, { ...STILL, ...glad, ...(hands?.R ? {} : act.b), ...held(.8) }];
    const size = k.scale * k.stature * s, own2 = builder(), root = own2.node(null, M([0, 0, 0], undefined, [size, size, size]));
    character(own2, root, k, t => poses[t]);
    const [who] = own2.people, stood = [0, 1, 2].map(t => who.pose(t)), at = (t, j) => stood[t].joints[j].slice(12, 15), extra = b.extras.length;
    b.extras.push({ person: who.person, like: who.like, weight: who.weight, wear: who.wear, poses: stood });
    const crew = { ...crowd, of, which: i, cell: cell * s, pace: act.pace, mixed }, add = q => { delete q.fixed; if (n.fixed) q.fixed = n.at(0); else q.matrix = t => n.at(t); b.objects.push(Object.assign(q, { crowd: crew, shown: o.shown, bob: o.bobAt })); };
    for (const q of own2.objects) {
      if (q.shape === 'figure') { add({ ...q, extra }); }
      else add({ ...q, poses: [0, 1, 2].map(t => q.matrix(t)) });
    }
    for (const q of kit && !cap ? SWARM_KITS[kit] : []) {
      const [x, y] = q.at || [0, 0, 0], hand = hands && abs(x) > .1 ? (x > 0 ? 'L' : 'R') : null, from = hand ? hands[hand] || hands.L : [0, 1.6, 0];
      const put = t => { const m = stood[t].joints[hand === 'R' ? 10 : 4], p = hand ? [0, 1, 2].map(r => m[12 + r] - m[4 + r] * .08) : (([a, c, d]) => [a, c + .03 * size, d])(at(t, 1)); return multiply(M(p.map((v, r) => v - from[r] * s)), M(q.at.map(v => v * s), q.rot, (q.size || [1, 1, 1]).map(v => v * s))); };
      const m = own2.part(own2.node(null, M()), q.shape, q.material, q.colour || outfit, [0, 0, 0], [1, 1, 1], undefined, q.glow || 0, q.profile);
      add({ ...m, segments: q.size?.[0] > .1 ? 28 : 10, poses: [0, 1, 2].map(put) });
    }
    tall = max(tall, k.stature * bodyHeight * s);
  }
  return tall;
}
// Ordinary clothes, for people nobody is meant to look at.
const SHIRTS = ['#3d5a80', '#8a3b3b', '#d8d4ca', '#2f3a34', '#5b6e58', '#b08d4c', '#7a4e63', '#33363d', '#a9b4bd', '#c06a45', '#456a72', '#6a5a4a', '#e6e2d8', '#8b93a0'];

export function character(b, root, k, pose) {
  const { node, part } = b;
  const s = k.scale;
  if (k.body === 'person' || k.body === 'robot') {
    const robot = k.body === 'robot', facts = robot ? FRAME : PEOPLE[k.person], bias = hash(k.id, 15) - .5;
    const trunk = p => M([.022 * bias + .026 * (p.support || 0), RIG.hips + p.bob - p.crouch, 0], [p.lean, p.twist, p.sway + .024 * bias]);
    k.root = root;
    const hips = node(root, t => trunk(pose(t)));
    // Breath swells the chest: the body reads it as a scale on the hips.
    const torso = node(hips, t => { const { breath = 0 } = pose(t); return M(undefined, undefined, [1, 1 + breath, 1 + 1.5 * breath]); });
    const head = node(hips, t => M(facts.head, look(pose(t).head)));
    // Hats and accessories are modelled round a plain skull: chin at 0, crown at .42.
    const crown = node(head, M([0, facts.chin[1], .008], undefined, [.45, (facts.top - facts.chin[1]) / .42, .56]));
    const chest = node(hips, M([0, -.085, 0], undefined, [.86, 1, k.sex === 'woman' ? .8 : .9]));
    hats(b, crown, k);
    const sides = [];
    if (!robot && k.outfitMaterial === 'metal') armour(b, { torso, hips }, k);
    if (k.hat === 'space') {
      const s = (colour, at, o, m = 'enamel', glow) => part(torso, 'shell', m, colour, at, undefined, undefined, glow, o);
      s('#dfe2e6', [0, .32, -.21], { w: .4, h: .54, d: .2, r: .06 }); s('#c9cdd3', [0, .3, .16], { w: .24, h: .17, d: .09, r: .025 }); s('#23272d', [0, .315, .203], { w: .17, h: .08, d: .016, r: .006 }, 'lacquer');
      for (let i = 0; i < 3; i++) s(['#c8442c', '#3a78c8', '#e0b53a'][i], [-.06 + i * .06, .248, .207], { w: .026, h: .026, d: .014, r: .005 }, 'enamel', .3);
      for (const x of [-1, 1]) s('#8f969f', [x * .15, .4, .02], { w: .035, h: .26, d: .33, r: .014 }, 'matte');
    }
    accessorise(b, chest, crown, k, 1, pose);
    const joints = [torso, head];
    for (const side of [1, -1]) {
      const right = side < 0, [sx, sy, sz] = facts.shoulder;
      const flex = p => right ? p.elbowR : p.elbowL;
      const what = right ? k.hold : k.holdLeft, grip = what && what !== 'none', upright = GRIPS[what];
      let was, arm;
      // Equal-length links: splitting the bend about the authored arm angle keeps the wrist on the same ray.
      const swing = p => {
        const a = right ? p.armR : p.armL, f = flex(p), S = [side * (sx - .02), sy - .018 - side * .012 * bias, sz];
        const upper = M(S, [f / 2 - a[0], a[2] || 0, side * a[1]]), fore = multiply(upper, M([0, -RIG.arm, 0], [-f, 0, 0]));
        // The wrist follows the forearm most of the way; a prop keeps the angle that was authored.
        const free = clearOf({ shoulder: upper, elbow: fore, palm: multiply(fore, M([0, -RIG.arm, 0], [f * (grip ? .3 : .12), 0, 0])) }, side, S, facts, p), mark = right ? p.touchR : p.touchL;
        return mark?.by > 0 ? touching(free, side, S, facts, p, mark) : free;
      };
      const arms = t => { const p = pose(t); if (p !== was) { was = p; arm = upright ? reachFor(p, side, [side * (sx - .02), sy - .018, sz], facts, upright, trunk) : swing(p); } return arm; };
      const shoulder = node(hips, t => arms(t).shoulder), elbow = node(hips, t => arms(t).elbow), palm = node(hips, t => arms(t).palm);
      const hand = node(elbow, t => {
        const f = flex(pose(t)), w = grip ? f * .3 : f * .12, c = cos(w), q = sin(w), y = -.075, z = .012;
        return M([-side * .022, -RIG.arm + c * y - q * z + .04, q * y + c * z - .04 * (grip ? 1 : 0)], [f / 2, 0, 0]);
      });
      if (k.cuffed) part(palm, 'torus', 'metal', '#c8ccd2', [0, .03, 0], [.05, .1, .05]);
      if (upright) vessel(b, node(palm, M([-side * (upright.r + .017), -.083, .004], [PI / 2, 0, 0])), what, k, pose);
      else if (grip) held(b, hand, what, k, pose, right);
      let lastPose, solved;
      const L = RIG.thigh, S = RIG.shin, reach = RIG.hips - RIG.ankle;
      const angles = t => {
        const p = pose(t);
        if (p === lastPose) return solved;
        lastPose = p;
        if (!p.feet) return solved = right ? [p.legR, p.kneeR] : [p.legL, p.kneeL];
        const [z, lift] = p.feet[+right], down = reach - .004 + p.bob - p.crouch - lift;
        const dist = min(L + S - .002, max(.05, Math.hypot(down, z)));
        const bend = Math.acos(max(-1, min(1, (dist * dist - L * L - S * S) / (2 * L * S))));
        return solved = [Math.atan2(z, down) + Math.atan2(S * sin(bend), L + S * cos(bend)), bend];
      };
      const hip = node(root, t => { const p = pose(t); return M([side * (facts.hip - .004), RIG.hips + p.bob - p.crouch, 0], [-angles(t)[0], side * -.05, 0]); });
      const knee = node(hip, t => M([0, -L, 0], [angles(t)[1], 0, 0]));
      const ankle = node(knee, t => {
        const p = pose(t), [thigh, bend] = angles(t), [, lift = 0, pitch] = p.feet?.[+right] || [];
        // The heel leads the foot off the ground.
        return M([0, -S, 0], [p.feet ? thigh - bend + (pitch ?? min(.5, lift * 2.6)) : p.sitting ? thigh - bend : 0, 0, 0]);
      });
      joints.push(shoulder, elbow, palm, hip, knee, ankle);
      sides.push({ side, shoulder, elbow, palm, hip, knee, ankle });
      if (!robot && k.outfitMaterial === 'metal') armour(b, { shoulder, elbow, palm, hip, knee, ankle }, k, side);
    }
    const hands = p => [true, false].map(left => {
      const what = left ? k.holdLeft : k.hold, loose = .3 + .1 * bias;
      if (GRIPS[what]) return GRIPS[what].fingers;
      if (what && what !== 'none') return FLAT.includes(what) ? [.55, .5, .3, 0] : [1.25, 1.15, .8, 0];
      if (p.gun) return [1.35, .02, .1, 0];
      const mark = left ? p.touchL : p.touchR, f = mark ? (mark.goal || TOUCH[mark.where]).fingers.map((v, i) => { const q = [loose + .12, loose, .25, .35][i]; return q + (v - q) * smooth01(mark.by); }) : left ? p.fingersL : p.fingersR;
      return f || [loose + .12, loose, .25, .35];
    });
    if (robot) humanoid(b, k, { hips, torso, head, sides, hands }, pose, M);
    else embody(b, k, { root, joints, pose, hands });
    return bodyHeight * s;
  }
  if (k.body === 'blob' && !k.beak) {
    droid(b, root, k, pose, M, look, held);
    return 1.03 * s;
  }
  if (k.body === 'blob') return duck(b, root, k, pose) * s;
  if (k.body === 'critter') {
    quadruped(b, root, k, pose, M, look, paw);
    return 1.15 * s;
  }
  throw Error(`Unknown body "${k.body}"`);
}

// A duck that is a duck: a keeled body, folded wings, a curved neck, webbed feet.
function duck(b, root, k, pose) {
  const { node, part } = b, c = k.colour, bill = '#e58a1f';
  const s = (n, colour, at, o, rot) => part(n, 'shell', 'feather', colour, at, undefined, rot, 0, o);
  const body = node(root, t => { const p = pose(t), q = p.squash; return M([0, .3 * q + p.bob, 0], [p.lean, p.twist, p.sway], [1 / Math.sqrt(q), q, 1 / Math.sqrt(q)]); });
  s(body, c, [0, 0, -.02], { w: .34, h: .3, d: .56, r: .148, bottom: [.86, .8], belly: .06 }, [-.16, 0, 0]);
  s(body, shade(c, .97), [0, .09, -.3], { w: .16, h: .07, d: .2, r: .032, top: [.8, .9] }, [.62, 0, 0]);
  for (const x of [-1, 1]) {
    const wing = node(body, t => { const p = pose(t), a = x < 0 ? p.armR : p.armL; return M([x * .168, .06, .02], [-.12, 0, x * max(0, a[1] + abs(a[0]) * .5 - .08)]); });
    s(wing, shade(c, .93), [x * .008, -.05, -.06], { w: .05, h: .19, d: .4, r: .024, bottom: [.8, .7] });
    for (let i = 0; i < 3; i++) s(wing, shade(c, .86 - i * .03), [x * .026, -.07 - i * .028, -.12 - i * .035], { w: .018, h: .05, d: .28 - i * .03, r: .008 }, [.1, 0, 0]);
  }
  const neck = node(body, t => M([0, .08, .15], [.1, 0, 0]));
  s(neck, c, [0, .09, .01], { w: .16, h: .26, d: .17, r: .075, bottom: [1.3, 1.35], top: [.86, .86] });
  const head = node(neck, t => M([0, .21, .02], look(pose(t).head)));
  s(head, c, [0, .055, .02], { w: .19, h: .19, d: .22, r: .092 });
  const jaw = node(head, t => M([0, .026, .115], [.05 + .42 * pose(t).mouth, 0, 0]));
  s(head, bill, [0, .044, .165], { w: .1, h: .036, d: .15, r: .016, top: [.66, .82], lean: -.012 }, [.14, 0, 0]);
  s(jaw, shade(bill, .8), [0, -.004, .042], { w: .082, h: .016, d: .12, r: .007 });
  for (const x of [-1, 1]) {
    const eye = node(head, t => M([x * .083, .085, .07], [0, x * 1.05, 0], [1, max(.08, 1 - pose(t).blink), 1]));
    part(eye, 'sphere', 'wet', '#120d0a', [0, 0, 0], [.017, .018, .011]);
    part(eye, 'sphere', 'matte', '#ffffff', [-.004, .006, .0095], [.0035, .0035, .002], undefined, .8);
    const foot = node(root, t => { const p = pose(t), l = x < 0 ? p.legR : p.legL; return M([x * .085, .018 + max(0, l) * .05, l * .16], [-l * .3, 0, 0]); });
    part(foot, 'cylinder', 'matte', bill, [0, .09, -.03], [.013, .16, .013]);
    for (const z of [-1, 0, 1]) part(foot, 'shell', 'matte', bill, [z * .03, 0, .035], undefined, [0, z * .42, 0], 0, { w: .034, h: .014, d: .13, r: .006 });
    part(foot, 'shell', 'matte', shade(bill, .92), [0, -.002, .03], undefined, undefined, 0, { w: .09, h: .008, d: .08, r: .003, bottom: [1, 1] });
  }
  return .85;
}

// Planar FABRIK. Seed opposite folds for the elbow and stifle on every
// sample, so a cut or a backwards seek cannot flip a hock.
function paw(b, root, trunk, pose, k, side, end) {
  const lengths = [.19,.18,.125];
  let last, joints;
  const solve = t => {
    if (last === t) return joints;
    const m = trunk(t), p = pose(t);
    const anchor = i => m[12+i] + side*(k.stance || .1)*m[i] - .07*m[4+i] + end*.31*m[8+i];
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
    const joint = b.node(root, t => solve(t)[i]), l = lengths[i], q = k.slim || 1, back = end < 0;
    // A muscled thigh or shoulder, a lean forearm, then bone and tendon.
    const section = [[[0, .11, 0, .03, back ? .09 : .07], [0, .04, 0, .056, back ? .115 : .095], [0, -.04, 0, .058, back ? .1 : .08], [0, -l * .65, 0, .042, .058], [0, -l, 0, .031, .036]],
      [[0, .012, 0, .034, .04], [0, -.05, 0, .034, .042], [0, -l * .7, 0, .021, .024], [0, -l, 0, .0215, .025]],
      [[0, .008, 0, .0225, .027], [0, -l * .4, 0, .0175, .019], [0, -l * .85, 0, .0185, .021], [0, -l, 0, .023, .025]]][i];
    b.part(joint, 'loft', 'fur', colour, undefined, undefined, undefined, 0, { sections: section.map(([x, y, z, w, d]) => [x, y, z, w * q, d * q]), around: 14 });
  }
  const foot = b.node(root, t => solve(t)[3]);
  if (k.hoof) b.part(foot, 'shell', 'enamel', k.hoof, [0, -.006, .014], undefined, undefined, 0, { w: .056, h: .058, d: .074, r: .012, top: [.78, .7], lean: -.008 });
  else {
    b.part(foot, 'loft', 'fur', colour, undefined, undefined, undefined, 0, { sections: [[0, .004, -.018, .026, .024], [0, -.004, .02, .034, .026], [0, -.012, .056, .031, .02]], around: 14 });
    for (const x of [-.021, 0, .021]) b.part(foot, 'sphere', 'fur', shade(colour, .9), [x, -.014, .062 - Math.abs(x) * .4], [.0125, .015, .02]);
  }
}

// Darken (f < 1) or lighten (f > 1) a hex colour.
export const shade = (c, f) => '#' + c.slice(1).match(/../g).map(n => Math.round(min(255, parseInt(n, 16) * f)).toString(16).padStart(2, '0')).join('');
// Things that lie on an open palm rather than in a fist.
const FLAT = ['clipboard', 'parcel', 'tile', 'cloth', 'card', 'phone', 'tablet', 'book', 'tray'];

// Plate armour: shells strapped over a mail shirt, each on the joint it moves with.
function armour(b, { torso, hips, shoulder, elbow, palm, hip, knee, ankle }, k, side) {
  const c = k.outfit, edge = shade(c, .7), T = RIG.thigh, S = RIG.shin;
  const s = (n, at, o, rot, colour = c) => b.part(n, 'shell', 'steel', colour, at, undefined, rot, 0, o);
  if (torso) {
    s(torso, [0, .33, .012], { w: .4, h: .4, d: .345, r: .15, bottom: [.86, .84], top: [.86, .7], belly: .05 });
    s(torso, [0, .32, .176], { w: .016, h: .27, d: .03, r: .008 }, [.05, 0, 0], shade(c, 1.12));
    s(torso, [0, .525, .012], { w: .24, h: .055, d: .22, r: .025 }, [.14, 0, 0], edge);
    for (let i = 0; i < 3; i++) s(hips, [0, .13 - i * .052, .006], { w: .385 + i * .02, h: .066, d: .325 + i * .012, r: .032, bottom: [1.05, 1.05] }, undefined, shade(c, 1 - i * .06));
    b.part(hips, 'box', 'cloth', k.accent || '#8a2626', [0, -.1, .186], [.12, .24, .012], [-.05, 0, 0]);
    return;
  }
  for (let i = 0; i < 3; i++) s(shoulder, [side * (.012 + i * .008), .012 - i * .042, 0], { w: .15 - i * .008, h: .085, d: .17 - i * .012, r: .04, top: [.82, .86] }, [0, 0, side * -.16], shade(c, 1 - i * .07));
  s(shoulder, [0, -.19, 0], { w: .124, h: .15, d: .136, r: .054 });
  s(elbow, [0, 0, -.012], { w: .11, h: .1, d: .115, r: .045 }, undefined, shade(c, 1.08));
  s(elbow, [0, -.15, 0], { w: .112, h: .21, d: .116, r: .048, bottom: [.78, .8] });
  s(palm, [side * .02, -.045, 0], { w: .036, h: .09, d: .09, r: .016 }, undefined, edge);
  s(hip, [side * .008, -.23, .004], { w: .196, h: .3, d: .216, r: .09, bottom: [.8, .78] });
  s(knee, [0, .004, .026], { w: .142, h: .13, d: .142, r: .058 }, undefined, shade(c, 1.08));
  s(knee, [0, -S / 2 - .015, -.004], { w: .15, h: S - .1, d: .166, r: .068, bottom: [.8, .78], belly: .05 });
  s(ankle, [0, -.028, .05], { w: .112, h: .088, d: .292, r: .04, top: [.8, .62], lean: -.03 }, undefined, edge);
}

function hats(b, head, k) {
  const { part } = b, hat = k.hat || 'none', felt = k.hatColour;
  const s = (colour, at, o, rot, m = 'felt') => part(head, 'shell', m, colour, at, undefined, rot, 0, o);
  // Hats come down to the brow and over the tops of the ears, tipped a little back, and stand clear of the hair.
  const Y = .245, tip = [-.09, 0, 0];
  const turn = (colour, y, [x, h, z], p, m = 'felt', at = -.012) => part(head, 'lathe', m, colour, [0, y, at], [x, h, z * .945], tip, 0, p);
  const band = (colour, h = .05, y = Y + .01, x = .216, z = .264) => turn(colour, y, [x, h, z], [[.95, 0], [1, .06], [1, .94], [.95, 1]]);
  const oval = (r, y0 = 0) => [[.6, y0], [r, y0], [r + .012, y0 + .5], [r, y0 + 1], [.6, y0 + 1]];
  switch (hat) {
    case 'none': case 'fedora': case 'beanie': case 'balaclava': break;
    case 'cap': { const c = felt || '#a83230', dark = shade(c, .82);
      turn(c, Y, [.215, .205, .26], [[.97, 0], [1, .04], [.995, .2], [.965, .42], [.88, .64], [.73, .82], [.5, .94], [.26, .99], [0, 1]]);
      // Six stitched panels meet at the button.
      for (let i = 0; i < 3; i++) part(head, 'lathe', 'felt', dark, [0, Y + .004, -.012], [.2165, .2055, .0025], [tip[0], i * PI / 3 + PI / 6, 0], 0, [[1, 0], [.995, .2], [.965, .42], [.88, .64], [.73, .82], [.5, .94], [.26, .99], [0, 1]]);
      s(dark, [0, Y + .026, .272], { w: .37, h: .011, d: .25, r: .0054, top: [.96, 1], arch: -.05 }, [.2, 0, 0]);
      part(head, 'sphere', 'felt', dark, [0, Y + .204, -.031], [.015, .008, .015]); break; }
    case 'top': { const c = felt || '#17171b';
      turn(c, Y, [.33, .022, .37], oval(1)); turn(c, Y, [.217, .42, .265], [[.98, 0], [.95, .3], [.96, .7], [1.03, .97], [1, 1], [0, 1]]); band('#5a1f24', .06, Y + .018, .217, .264); break; }
    case 'cowboy': { const c = felt || '#5f4129';
      s(c, [0, Y + .002, -.012], { w: .76, h: .018, d: .84, r: .0085, arch: .1 }, tip);
      // The crown is pinched along the top: a raised rim round a crease.
      turn(c, Y + .018, [.224, .27, .272], [[1, 0], [.98, .3], [.92, .62], [.84, .88], [.76, .98], [.66, 1], [.52, .95], [.3, .86], [0, .82]]);
      band(shade(c, .5), .034, Y + .03, .2265, .2745); break; }
    case 'helmet': { const c = '#a3abb5', m = 'steel';
      s(c, [0, .235, -.01], { w: .47, h: .6, d: .57, r: .2, bottom: [.92, .84], top: [.86, .84] }, undefined, m); s('#08090a', [0, .262, .262], { w: .33, h: .022, d: .03, r: .008 }, undefined, 'matte');
      s(shade(c, 1.1), [0, .15, .238], { w: .32, h: .3, d: .13, r: .055, bottom: [.62, .7], top: [1, .8] }, [.06, 0, 0], m); s(shade(c, 1.15), [0, .3, .252], { w: .03, h: .34, d: .05, r: .014 }, [-.12, 0, 0], m);
      for (let i = 0; i < 4; i++) for (const x of [-1, 1]) s('#08090a', [x * .06, .16 - i * .032, .303 - i * .003], { w: .05, h: .008, d: .012, r: .003 }, [0, x * .3, 0], 'matte');
      s(shade(c, .8), [0, -.07, -.01], { w: .42, h: .07, d: .44, r: .03, bottom: [1.12, 1.12] }, undefined, m); for (let i = 0; i < 5; i++) s(shade('#a03028', 1 - i * .05), [0, .58 - i * .035, -.06 - i * .075], { w: .05, h: .16, d: .13, r: .024, top: [.5, .8] }, [-.5 - i * .3, 0, 0]); break; }
    case 'wizard': { const c = felt || k.outfit;
      turn(c, Y, [.38, .02, .42], oval(1));
      // One cone that softens and falls back towards its tip.
      let y = Y + .004, z = -.012, bend = tip[0];
      for (let i = 0; i < 12; i++) { const r = 1 - i / 12, next = 1 - (i + 1) / 12, h = .07; part(head, 'lathe', 'felt', c, [0, y, z], [.22 * r, h * 1.12, .268 * r], [bend, 0, 0], 0, [[1, 0], [next / r, 1]]); y += h * cos(bend); z += h * sin(bend); if (i > 3) bend -= .1; }
      band(shade(c, .5), .05, Y + .02, .218, .266); s('#c9a24a', [0, Y + .066, .262], { w: .07, h: .064, d: .016, r: .007 }, [-.18, 0, 0], 'metal'); break; }
    case 'crown': { const m = 'metal', c = '#d9a93a', y0 = Y + .035;
      turn(c, y0, [.226, .1, .272], [[.95, 0], [1, .0], [1.02, .05], [1, .14], [1, .86], [1.02, .95], [1, 1], [.95, 1], [.95, 0]], m); part(head, 'sphere', 'felt', '#6a1f2c', [0, y0 + .075, -.012], [.2, .1, .24]);
      for (let i = 0; i < 8; i++) { const a = i * PI / 4, x = .222 * sin(a), z = .268 * cos(a) - .012, y = y0 - .09 * z;
        part(head, 'lathe', m, c, [x, y + .092, z], [.042, .075, .012], [0, a, 0], 0, [[1, 0], [.8, .3], [.35, .75], [.16, 1]]); part(head, 'sphere', m, c, [x, y + .178, z], [.016, .016, .016]);
        part(head, 'sphere', 'enamel', i % 2 ? '#2f5f9a' : '#a12a34', [x * 1.015, y + .05, z * 1.015], [.015, .017, .015]); } break; }
    case 'chef': { const c = '#f4f2ec'; turn(c, Y, [.218, .17, .266], [[.97, 0], [1, .02], [1, .98], [.97, 1]]);
      // Pleats gathered into the band and falling softly outwards.
      for (let i = 0; i < 16; i++) { const a = i * PI / 8, w = i % 2 ? 1 : .93; part(head, 'sphere', 'felt', c, [.13 * w * sin(a), Y + .262 + .008 * (i % 3), .165 * w * cos(a) - .03], [.105, .115, .115], [0, a, 0]); }
      part(head, 'sphere', 'felt', c, [0, Y + .31, -.03], [.2, .09, .235]); break; }
    case 'hard-hat': { const c = felt || '#e6b422', m = 'enamel';
      turn(c, Y + .012, [.245, .245, .298], 'dome', m); turn(c, Y, [.268, .016, .322], oval(1), m); s(c, [0, Y + .03, .285], { w: .36, h: .012, d: .17, r: .0055, arch: -.03 }, [.16, 0, 0], m);
      // Moulded ribs over the shell, front to back.
      for (const [x, k] of [[-.062, .972], [0, 1.03], [.062, .972]]) part(head, 'lathe', m, c, [x, Y + .012, -.012], [.013, .25 * k, .284 * k], tip, 0, 'dome'); break; }
    case 'headset': for (let i = 0; i <= 12; i++) { const a = i * PI / 12; s('#1d1f23', [.222 * cos(a), .235 + .235 * sin(a), -.03], { w: .022, h: .07, d: .05, r: .009 }, [0, 0, a], 'lacquer'); }
      for (const x of [-1, 1]) { s('#17181b', [x * .205, .2, -.03], { w: .06, h: .15, d: .15, r: .028 }, undefined, 'matte'); s('#2a2d33', [x * .236, .2, -.03], { w: .022, h: .11, d: .11, r: .01 }, undefined, 'lacquer'); }
      for (let i = 0; i < 6; i++) { const u = i / 5; part(head, 'sphere', 'lacquer', '#1d1f23', [.215 - .13 * u * u, .16 - .085 * u, .03 + .22 * Math.sqrt(u)], [.009, .009, .012]); } part(head, 'sphere', 'matte', '#101113', [.075, .072, .258], [.022, .017, .022]); break;
    case 'space': part(head, 'sphere', 'glass', '#dfefff', [0, .2, .01], [.36, .36, .36]); part(head, 'torus', 'metal', '#c9ced6', [0, -.09, 0], [.36, .28, .34]); s('#e9ebee', [0, .3, -.12], { w: .64, h: .5, d: .46, r: .2, bottom: [1, .8] }, undefined, 'glass');
      break;
    default: throw Error(`Unknown hat "${hat}"; use none, fedora, beanie, cap, top, cowboy, wizard, crown, chef, hard-hat, headset, helmet, space, balaclava`);
  }
}

// A node at the hand that cancels the hand's rotation, so a long prop stays upright in the world.
// A golf club hangs from the grip, but its head never goes through the ground: it swings out to rest on the grass.
function golfClub(b, hand, long, k, pose) {
  return b.node(hand, t => {
    const m = hand.at(t), size = Math.hypot(m[4], m[5], m[6]) || 1, X = unit3([m[0], m[1], m[2]]), Y = unit3([m[4], m[5], m[6]]), Z = unit3([m[8], m[9], m[10]]);
    const { aim } = pose(t), by = aim ? smooth01(aim.by) : 0;
    let d = Y.map(v => -v);
    const least = max(-.98, (.03 - m[13]) / (long * size)), short = smooth01((least - d[1]) / .15);
    // A stroke says where the shaft points, in the player's own space; at the ball its head is on the grass.
    if (by) { const r = k.root.at(t), to = unit3([0, 1, 2].map(i => r[i] * aim.dir[0] + r[4 + i] * aim.dir[1] + r[8 + i] * aim.dir[2])), y = to[1] + (least - to[1]) * aim.low, q = Math.sqrt(max(0, 1 - y * y)) / (Math.hypot(to[0], to[2]) || 1); d = unit3(d.map((v, i) => v + ([to[0] * q, y, to[2] * q][i] - v) * by)); }
    if (d[1] < least) { const u = unit3([d[0] + Z[0] * .5 * short, 0, d[2] + Z[2] * .5 * short]), q = Math.sqrt(1 - least * least); d = [u[0] * q, least, u[2] * q]; }
    const y = d.map(v => -v), z = square(Z, y), x = cross3(y, z), into = v => [dot3(v, X), dot3(v, Y), dot3(v, Z)];
    return frame(into(x), into(y), into(z), [0, 0, 0]);
  });
}
function upright(b, hand) {
  return b.node(hand, t => {
    const m = hand.at(t), c = [0, 1, 2].map(j => { const v = [m[j * 4], m[j * 4 + 1], m[j * 4 + 2]], l = Math.hypot(...v) || 1; return v.map(x => x / l); });
    return [c[0][0], c[1][0], c[2][0], 0, c[0][1], c[1][1], c[2][1], 0, c[0][2], c[1][2], c[2][2], 0, 0, 0, .04, 1];
  });
}
function scarf(b, hips, colour) {
  b.part(hips, 'lathe', 'cloth', colour, [0, .565, .005], [.92, 1, .92], undefined, 0, [[.07, 0], [.118, -.012], [.142, .01], [.132, .032], [.14, .05], [.12, .075], [.08, .07], [.07, 0]]);
  b.part(hips, 'box', 'cloth', colour, [.055, .43, .135], [.075, .3, .022], [-.1, 0, -.04]);
}
// Accessories a scene calls for, worn over the costume. `accent` colours them.
export const ACCESSORIES = ['cape', 'mask', 'emblem', 'backpack', 'scarf', 'chain', 'necklace', 'headband', 'earrings', 'pens', 'gloves', 'cuffs', 'badge', 'apron', 'sash'];
function accessorise(b, hips, neck, k, wide, pose) {
  const part = (n, ...a) => b.part(n, ...a), c = k.accent || '#c8282a';
  if (k.scarf) scarf(b, hips, typeof k.scarf === 'string' ? k.scarf : '#b64932');
  if (k.satchel) { part(hips, 'box', 'matte', '#663c27', [-.2, .02, .06], [.1, .2, .26], [0, 0, .08]); part(hips, 'box', 'matte', '#7d4c30', [-.255, .06, .06], [.012, .13, .262], [0, 0, .08]); }
  for (const a of k.accessories || []) {
    if (!ACCESSORIES.includes(a)) throw Error(`${k.id}: unknown accessory "${a}"; use ${ACCESSORIES.join(', ')}`);
    if (a === 'cape') { const cape = b.node(hips, t => M([0, .58, -.15 * wide], [.12 + .25 * pose(t).lean + .05 * sin(t * 3), 0, 0])); for (let i = 0; i < 5; i++) part(cape, 'shell', 'cloth', shade(c, i % 2 ? .9 : 1), [(i - 2) * .1, -.44, i % 2 ? .012 : 0], undefined, [0, 0, (i - 2) * .045], 0, { w: .135, h: .96, d: .035, r: .016, top: [.7, .8], bottom: [1.2, 1.3] }); }
    if (a === 'emblem') { part(hips, 'shell', 'cloth', c, [0, .4, .15 + .035 * (k.weight || 0) + (k.sex === 'woman' ? .022 : 0)], undefined, [-.12, 0, PI / 4], 0, { w: .12, h: .12, d: .02, r: .009 }); part(hips, 'shell', 'cloth', k.outfit, [0, .4, .157 + .035 * (k.weight || 0) + (k.sex === 'woman' ? .022 : 0)], undefined, [-.12, 0, PI / 4], 0, { w: .058, h: .058, d: .02, r: .008 }); }
    if (a === 'backpack') { const p = k.packColour || '#3a5a8a'; part(hips, 'shell', 'cloth', p, [0, .33, -.225], undefined, undefined, 0, { w: .33, h: .46, d: .19, r: .075, top: [.86, .8] }); part(hips, 'shell', 'cloth', shade(p, .86), [0, .24, -.325], undefined, undefined, 0, { w: .24, h: .2, d: .07, r: .03 }); for (const x of [-.115, .115]) part(hips, 'loft', 'cloth', '#26262a', undefined, undefined, undefined, 0, { around: 8, sections: [[x, .56, -.13, .024, .006], [x, .605, -.03, .024, .006], [x * 1.02, .54, .15, .024, .006], [x * 1.12, .36, .2, .022, .006], [x * 1.65, .2, .1, .02, .006], [x * 1.3, .16, -.12, .02, .006]] }); }
    if (a === 'scarf') scarf(b, hips, c);
    if (a === 'chain') part(hips, 'torus', 'metal', '#c8ccd2', [0, .56, .03], [.12, .04, .12], [.35, 0, 0]);
    if (a === 'necklace') { part(hips, 'torus', 'metal', '#e8c23a', [0, .57, .03], [.11, .035, .11], [.35, 0, 0]); part(hips, 'sphere', 'enamel', c, [0, .5, .12 * wide], [.025, .025, .015]); }
    if (a === 'headband') part(neck, 'lathe', 'cloth', c, [0, .295, -.012], [.212, .05, .262], [-.12, 0, 0], 0, [[.96, 0], [1, .1], [1, .9], [.96, 1]]);
    if (a === 'earrings') for (const x of [-.19, .19]) part(neck, 'sphere', 'metal', '#e8c23a', [x, .07, .01], [.018, .018, .018]);
    if (a === 'pens') for (let i = 0; i < 3; i++) part(hips, 'cylinder', 'lacquer', ['#2a4ab8', '#c8282a', '#1a1a1a'][i], [.08 + i * .025, .46, .15 * wide + .025], [.008, .1, .008]);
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
// A glass, mug or flask, with its grip at the origin and its own up along y. What is in it drops with each sip.
function vessel(b, n, what, k, pose) {
  const { part, node } = b, left = t => max(.07, 1 - (pose(t).drunk || 0));
  if (what === 'pint') {
    // A nonic pint: a heavy base, a bulge under the rim, beer to near the top and a head on it.
    const g = node(n, M([0, -.075, 0]));
    part(g, 'lathe', 'glass', '#eef6f4', [0, 0, 0], [.044, .155, .044], undefined, 0, [[0, 0], [.74, 0], [.77, .03], [.84, .55], [.99, .72], [1, .78], [.94, .84], [.96, 1], [.9, 1], [.88, .85], [.78, .5], [.7, .07], [0, .07]]);
    const beer = node(g, t => M([0, .012, 0], undefined, [1, left(t), 1]));
    part(beer, 'lathe', 'lacquer', k.beerColour || '#b8741a', [0, 0, 0], [.044, .122, .044], undefined, .12, [[0, 0], [.7, 0], [.79, .55], [.9, .9], [.89, 1], [0, 1]]);
    const froth = node(g, t => M([0, .012 + .122 * left(t), 0], [.05 * sin(t * 7) * (pose(t).sip || 0), 0, 0], [.8 + .2 * left(t), 1, .8 + .2 * left(t)]));
    part(froth, 'lathe', 'cloth', '#f6efdc', [0, 0, 0], [.039, .013, .039], undefined, 0, [[0, 0], [1, 0], [1, .7], [.86, 1], [0, 1]]);
  } else if (what === 'mug') {
    const c = k.mugColour || '#f4f4ef', g = node(n, M([0, -.048, 0], [0, PI, 0]));
    part(g, 'lathe', 'enamel', c, [0, 0, 0], [.041, .098, .041], undefined, 0, 'mug'); part(g, 'cylinder', 'lacquer', '#3a2014', [0, .082, 0], [.036, .002, .036]);
    part(g, 'loft', 'enamel', c, undefined, undefined, undefined, 0, { around: 8, sections: [[.037, .08, 0, .006, .008], [.064, .08, 0, .006, .008], [.074, .05, 0, .006, .008], [.06, .022, 0, .006, .008], [.036, .02, 0, .006, .008]] });
  } else {
    // A working experiment: a round flask held by the neck, bubbles rising through it and vapour curling off the top.
    const f = node(n, M([0, -.105, 0]));
    part(f, 'lathe', 'glass', '#e8f4f0', [0, -.075, 0], [.075, .24, .075], undefined, 0, [[0, 0], [.5, .02], [.86, .12], [1, .3], [.86, .48], [.5, .6], [.24, .66], [.22, .95], [.3, 1], [.24, 1], [.17, .95]]);
    part(f, 'sphere', 'enamel', k.brewColour || '#5ce05a', [0, -.014, 0], [.064, .05, .064], undefined, 1.1);
    for (let i = 0; i < 6; i++) { const q = node(f, t => { const u = (t * .9 + i / 6) % 1; return M([.03 * sin(i * 2.3), -.05 + .09 * u, .03 * cos(i * 1.9)], undefined, [1 - u, 1 - u, 1 - u]); }); part(q, 'sphere', 'glass', '#f4fff4', [0, 0, 0], [.009, .009, .009]); }
    for (let i = 0; i < 7; i++) { const q = node(f, t => { const u = (t * .4 + i / 7) % 1, w = (.35 + 1.3 * u) * (1 - u * u); return M([.035 * sin(u * 5 + i), .18 + .3 * u, .025 * cos(u * 4 + i)], undefined, [w, w * 1.3, w]); }); part(q, 'sphere', 'glass', '#e4efe8', [0, 0, 0], [.022, .022, .022]); }
  }
}
// A held object hangs from the hand node, pointing forward.
function held(b, hand, what, k, pose, right) {
  const { part, node, lamp } = b;
  const h = node(hand, M([0, -.04, .04]));
  if (GRIPS[what]) return vessel(b, upright(b, h), what, k, pose);
  switch (what) {
    case 'toothbrush': part(h, 'box', 'enamel', k.brushColour || '#3aa8e0', [0, -.04, .02], [.022, .2, .016]); part(h, 'box', 'cloth', '#f4f8fa', [0, -.13, .035], [.02, .05, .025]); break;
    case 'nozzle': part(h, 'box', 'lacquer', '#1a1c20', [0, -.04, .03], [.05, .14, .06]); part(h, 'cylinder', 'metal', '#a8acb2', [0, -.1, .14], [.018, .2, .018], [PI / 2, 0, 0]); part(h, 'torus', 'lacquer', '#1a1c20', [0, .02, -.08], [.1, .3, .1], [0, 0, PI / 2]); break;
    case 'card': part(h, 'box', 'enamel', k.cardColour || '#2a5ad8', [0, -.06, .03], [.085, .055, .004], [-.4, 0, 0]); break;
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
    // A driver: a long shaft and a big round head; a putter: shorter, with a flat blade.
    case 'driver': case 'putter': case 'club': {
      const long = { driver: 1.1, putter: .84, club: .96 }[what], c = golfClub(b, h, long, k, pose), head = b.node(c, M([0, -long, 0], [.7, 0, 0]));
      part(c, 'cylinder', 'cloth', '#1a1a1a', [0, -.05, 0], [.0135, .27, .0135]); part(c, 'cylinder', 'metal', '#c8ccd2', [0, -(long + .17) / 2, 0], [.0055, long - .17, .0055]);
      if (what === 'driver') { part(head, 'sphere', 'lacquer', '#1c1f24', [0, .012, .035], [.05, .03, .058]); part(head, 'box', 'metal', '#c8ccd2', [-.046, .008, .035], [.006, .036, .08]); }
      else if (what === 'putter') part(head, 'box', 'metal', '#b8bcc4', [0, .008, .035], [.022, .026, .11]);
      else part(head, 'box', 'metal', '#9aa0a8', [0, .02, .035], [.012, .05, .08], [0, 0, .35]);
      break; }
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
  mug(b, n, o) { const c = o.colour || '#f4f4ef'; b.part(n, 'lathe', 'enamel', c, [0, 0, 0], [.05, .1, .05], undefined, 0, 'mug'); b.part(n, 'loft', 'enamel', c, undefined, undefined, undefined, 0, { around: 8, sections: [[.045, .078, 0, .006, .009], [.075, .08, 0, .006, .009], [.086, .05, 0, .006, .009], [.07, .024, 0, .006, .009], [.044, .022, 0, .006, .009]] }); return .1; },
  parcel(b, n, o) { b.part(n, 'box', 'paper', o.colour || '#c89a62', [0, .2, 0], [.5, .4, .42]); b.part(n, 'box', 'paper', '#ead9b0', [0, .402, 0], [.08, .004, .43]); b.part(n, 'box', 'paper', '#fbfbf2', [.1, .25, .211], [.18, .1, .003]); return .4; },
  crate(b, n, o) { b.seat(n, [0, .8, .16]); b.part(n, 'box', 'wood', o.colour || '#9a6a3a', [0, .4, 0], [.8, .8, .8]); for (const y of [.1, .7]) b.part(n, 'box', 'wood', '#6e4a28', [0, y, .405], [.82, .1, .02]); b.part(n, 'box', 'wood', '#6e4a28', [0, .4, .41], [.1, .8, .02], [0, 0, .78]); return .8; },
  barrel(b, n, o) { b.part(n, 'lathe', 'wood', o.colour || '#8a5a32', [0, 0, 0], [.4, 1, .4], undefined, 0, [[.85, 0], [1, .5], [.85, 1], [0, 1]]); for (const y of [.15, .85]) b.part(n, 'torus', 'metal', '#5a5a60', [0, y, 0], [.48, .4, .48]); return 1; },
  desk(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#b08a5c', [0, .74, 0], [1.6, .05, .8]); for (const x of [-.75, .75]) b.part(n, 'box', 'lacquer', '#d8d8d4', [x, .37, 0], [.05, .72, .74]); return .76; },
  chair(b, n, o) {
    b.seat(n, [0, o.style === 'wood' ? .473 : .515, .02]);
    if (o.style === 'wood') { const c = o.colour || '#8a5a3a', bar = (at, size, rot) => b.part(n, 'cylinder', 'wood', c, at, size, rot);
      b.part(n, 'shell', 'wood', c, [0, .45, 0], undefined, undefined, 0, { w: .44, h: .045, d: .44, r: .02 });
      for (const x of [-.18, .18]) { bar([x, .215, .18], [.02, .43, .02], [-.05, 0, 0]); bar([x, .215, -.18], [.02, .43, .02], [.05, 0, 0]); bar([x, .7, -.21], [.018, .52, .018], [-.08, 0, 0]); bar([x * .33, .68, -.21], [.011, .46, .011], [-.08, 0, 0]); }
      b.part(n, 'shell', 'wood', c, [0, .94, -.235], undefined, [-.08, 0, 0], 0, { w: .44, h: .1, d: .03, r: .014 }); return 1; }
    const c = o.colour || '#2a2d36'; b.part(n, 'shell', 'cloth', c, [0, .48, 0], undefined, undefined, 0, { w: .5, h: .1, d: .48, r: .045 }); b.part(n, 'shell', 'cloth', c, [0, .87, -.22], undefined, [-.08, 0, 0], 0, { w: .46, h: .58, d: .08, r: .035 });
    b.part(n, 'box', 'lacquer', '#1c1d20', [0, .52, -.25], [.07, .3, .03]); b.part(n, 'cylinder', 'metal', '#999999', [0, .25, 0], [.03, .38, .03]);
    for (let i = 0; i < 5; i++) { const a = i * PI * .4; b.part(n, 'box', 'metal', '#666666', [.14 * sin(a), .07, .14 * cos(a)], [.04, .03, .28], [0, a, 0]); b.part(n, 'sphere', 'lacquer', '#1c1d20', [.27 * sin(a), .03, .27 * cos(a)], [.03, .03, .03]); }
    return 1.15; },
  monitor(b, n, o) { b.part(n, 'box', 'lacquer', '#1c1e22', [0, .3, 0], [.64, .4, .04]); b.part(n, 'box', 'matte', o.screen || '#7fb8ff', [0, .3, .022], [.58, .34, .005], undefined, o.glow ?? 1.3); b.part(n, 'cylinder', 'metal', '#888888', [0, .05, -.02], [.03, .12, .03]); b.part(n, 'box', 'metal', '#888888', [0, .005, 0], [.22, .01, .14]); return .5; },
  screen(b, n, o) { const w = o.width || 4, h = o.height || 2.25; b.part(n, 'box', 'lacquer', '#111215', [0, h / 2 + (o.lift ?? 1), -.06], [w + .12, h + .12, .08]); b.part(n, 'box', 'matte', o.screen || '#e8eef8', [0, h / 2 + (o.lift ?? 1), 0], [w, h, .01], undefined, o.glow ?? 1.4); return h + (o.lift ?? 1); },
  lamp(b, n, o) { b.part(n, 'cylinder', 'metal', '#2a2a2e', [0, .02, 0], [.14, .03, .14]); b.part(n, 'cylinder', 'metal', '#2a2a2e', [0, .25, 0], [.015, .5, .015]); b.part(n, 'lathe', 'metal', o.colour || '#2a5a3a', [0, .42, .05], [.13, .14, .13], [-.6, 0, 0], 0, 'cone'); b.part(n, 'sphere', 'matte', '#fff2c8', [0, .45, .09], [.05, .05, .05], undefined, 4); b.lamp(n, [0, .38, .14], [2.4, 1.8, 1.1], o.power ?? 5, 4); return .55; },
  streetlamp(b, n, o) { b.part(n, 'cylinder', 'metal', '#1e2226', [0, 2, 0], [.06, 4, .06]); b.part(n, 'box', 'metal', '#1e2226', [0, 3.95, .3], [.08, .06, .6]); b.part(n, 'lathe', 'metal', '#1e2226', [0, 3.75, .55], [.22, .2, .22], undefined, 0, 'cone'); b.part(n, 'sphere', 'matte', '#ffd9a0', [0, 3.76, .55], [.11, .06, .11], undefined, 6); b.lamp(n, [0, 3.6, .55], [2.6, 1.6, .8], o.power ?? 26, 11); return 4; },
  building(b, n, o) { const w = o.width || 4, h = o.height || 10, d = o.depth || 4; b.part(n, 'box', 'stone', o.colour || '#5a5e66', [0, h / 2, 0], [w, h, d]); const rows = Math.floor(h / 1.4), cols = Math.max(1, Math.floor(w / 1.2)); for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { if (hash(o.id + r * 31 + c, 7) > (o.lit ?? .45)) continue; b.part(n, 'box', 'matte', o.windows || '#ffd98a', [(c - (cols - 1) / 2) * 1.1, 1 + r * 1.4, d / 2 + .01], [.6, .8, .02], undefined, 2.2); } return h; },
  tower(b, n, o) { const r = o.radius || 1.2, h = o.height || 7; b.part(n, 'cylinder', 'stone', o.colour || '#8a8478', [0, h / 2, 0], [r, h, r]); for (let i = 0; i < 10; i++) b.part(n, 'box', 'stone', o.colour || '#8a8478', [r * cos(i * PI / 5), h + .2, r * sin(i * PI / 5)], [.35, .4, .35], [0, -i * PI / 5, 0]); if (o.roof !== false) b.part(n, 'lathe', 'wood', o.roof || '#3a4a7a', [0, h + .05, 0], [r * 1.15, r * 1.6, r * 1.15], undefined, 0, 'cone'); b.part(n, 'box', 'matte', '#ffcf7a', [0, h * .6, r + .01], [.3, .6, .02], undefined, o.lit ?? 2); return h + r * 1.6; },
  wall(b, n, o) { const w = o.width || 8, h = o.height || 3; b.part(n, 'box', o.material || 'stone', o.colour || '#8a8478', [0, h / 2, 0], [w, h, o.depth || .5]); return h; },
  // A frame with nothing in it but the leaf: what is behind an open door is whatever is there. Rooms cut the wall for it.
  door(b, n, o) {
    const h = o.height || 2.2, w = o.width || 1, trim = o.trim || '#4a3424', c = o.colour || '#7a4a2a', s = (m, k, at, q) => b.part(hinge, 'shell', m, k, at, undefined, undefined, 0, q);
    for (const x of [-1, 1]) b.part(n, 'box', 'wood', trim, [x * (w / 2 + .05), h / 2, 0], [.1, h, .26]); b.part(n, 'box', 'wood', trim, [0, h + .05, 0], [w + .2, .1, .26]); b.part(n, 'box', 'wood', shade(trim, .8), [0, .006, 0], [w, .012, .26]);
    const hinge = b.node(n, t => M([-w / 2, 0, .07], [0, -o.hinge(t) * 1.6, 0]));
    b.part(hinge, 'box', 'wood', c, [w / 2, h / 2 + .005, 0], [w - .01, h - .02, .045]);
    for (const [y, q] of [[h * .26, h * .34], [h * .7, h * .42]]) for (const x of [.29, .71]) for (const z of [-1, 1]) s('wood', shade(c, 1.12), [x * w, y, z * .022], { w: w * .32, h: q, d: .022, r: .01 });
    for (const z of [-1, 1]) { b.part(hinge, 'cylinder', 'metal', '#c9a24a', [w * .92, h * .46, z * .04], [.026, .01, .026], [PI / 2, 0, 0]); b.part(hinge, 'sphere', 'metal', '#c9a24a', [w * .92, h * .46, z * .075], [.03, .03, .024]); }
    return h; },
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
  bench(b, n, o) { const w = o.width || 3; for (let x = -w / 2 + .35; x < w / 2; x += .6) b.seat(n, [x, .49, .02]); b.part(n, 'box', 'wood', o.colour || '#6a4a32', [0, .45, 0], [w, .08, .5]); b.part(n, 'box', 'wood', o.colour || '#6a4a32', [0, .85, -.22], [w, .6, .06]); for (const x of [-w / 2 + .1, w / 2 - .1]) b.part(n, 'box', 'wood', '#4a3222', [x, .22, 0], [.08, .44, .44]); return 1.15; },
  'judge-bench'(b, n, o) { b.part(n, 'box', 'wood', o.colour || '#5a3a24', [0, .8, 0], [4, 1.6, 1]); b.part(n, 'box', 'wood', '#6e4a2e', [0, 1.62, .05], [4.2, .08, 1.1]); for (let i = -3; i <= 3; i++) b.part(n, 'box', 'wood', '#4a2e1c', [i * .55, .8, .51], [.06, 1.3, .02]); b.part(n, 'cylinder', 'wood', '#3a2418', [.8, 1.7, .2], [.15, .06, .15]); return 1.7; },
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
  counter(b, n, o) { const w = o.width || 2.2; b.part(n, 'box', 'wood', o.colour || '#6a4a3a', [0, .5, 0], [w, 1, .7]); b.part(n, 'box', 'lacquer', o.top || '#ece8e0', [0, 1.02, 0], [w + .06, .04, .76]); if (o.till !== false) { b.part(n, 'box', 'lacquer', '#2a2c30', [w / 2 - .45, 1.12, .05], [.4, .16, .32]); b.part(n, 'box', 'lacquer', '#2a2c30', [w / 2 - .45, 1.32, -.08], [.34, .24, .03], [-.3, 0, 0]); b.part(n, 'box', 'matte', '#7fe0a8', [w / 2 - .45, 1.32, -.065], [.3, .2, .005], [-.3, 0, 0], 1.6); } return 1.04; },
  pump(b, n, o) { b.part(n, 'box', 'stone', '#9a9ea4', [0, .08, 0], [1, .16, .7]); b.part(n, 'box', 'enamel', o.colour || '#e8e8e4', [0, 1, 0], [.7, 1.7, .45]); b.part(n, 'box', 'enamel', o.stripe || '#d8302a', [0, 1.65, 0], [.72, .22, .47]); b.part(n, 'box', 'lacquer', '#1a1c20', [0, 1.25, .23], [.42, .26, .01]); b.part(n, 'box', 'matte', '#ffb84a', [0, 1.25, .235], [.36, .2, .005], undefined, 2.2); b.part(n, 'box', 'lacquer', '#1a1c20', [.38, .95, 0], [.06, .3, .12]); b.part(n, 'torus', 'lacquer', '#1a1c20', [.42, .55, 0], [.18, .3, .18], [0, 0, PI / 2]); return 1.86; },
  canopy(b, n, o) { const w = o.width || 12, d = o.depth || 7; for (const x of [-w / 3, w / 3]) b.part(n, 'box', 'enamel', '#e8e8e4', [x, 2.6, 0], [.35, 5.2, .35]); b.part(n, 'box', 'enamel', '#f2f2ee', [0, 5.4, 0], [w, .5, d]); b.part(n, 'box', 'enamel', o.colour || '#d8302a', [0, 5.4, d / 2 + .01], [w, .35, .02]); b.part(n, 'box', 'enamel', o.colour || '#d8302a', [0, 5.4, -d / 2 - .01], [w, .35, .02]); for (const x of [-w / 3, 0, w / 3]) for (const z of [-d / 4, d / 4]) { b.part(n, 'box', 'matte', '#f8fbff', [x, 5.14, z], [1.2, .02, .5], undefined, 3.5); b.lamp(n, [x, 5, z], [2.4, 2.5, 2.6], 14, 9); } return 5.6; },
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
    PROPS.swarm(b, n, { spacing: .6, id: 'crowd', ...o, figure: 'person', layout: 'stands', members: rows * cols, cols });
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
  // One of the herd on its own: the same parts a swarm repeats.
  cow(b, n, o) {
    const c = o.colour || SWARM_FIGURES.cow.colour, dark = shade(c, .86);
    b.part(n, 'loft', 'cloth', c, undefined, undefined, undefined, 0, SWARM_FIGURES.cow.profile);
    for (const k of SWARM_KITS.cow) b.part(n, k.shape, k.material, k.colour === '#3a2e26' ? c : k.colour === '#332821' ? dark : k.colour, k.at, k.size, k.rot, 0, k.profile);
    return 1.6; },
  banner(b, n, o) { b.part(n, 'cylinder', 'wood', '#4a3424', [0, 2, 0], [.04, 4, .04]); const c = b.node(n, t => M([0, 3.1, 0], [0, .12 * sin(t * 2.4 + (o.phase || 0)), 0])); b.part(c, 'box', 'cloth', o.colour || '#2a4ab8', [.45, -.4, 0], [.9, 1.6, .02]); b.part(c, 'box', 'cloth', o.trim || '#e8c23a', [.45, -.4, .015], [.3, .3, .02], [0, 0, PI / 4]); return 4; },
  sofa(b, n, o) {
    b.seat(n, ...[-.27, 0, .27].map(x => [x * (o.width || 2.2) / 1.27 * .75, .52, .06]));
    const w = o.width || 2.2, c = o.colour || '#5a6a8a', dark = shade(c, .9), s = (k, [x, y, z], q, rot) => b.part(n, 'shell', 'cloth', k, [x, y + q.h / 2, z], undefined, rot, 0, q);
    s(dark, [0, .1, 0], { w: w - .06, h: .3, d: .88, r: .05 }); s(dark, [0, .3, -.36], { w: w - .1, h: .62, d: .2, r: .08 }, [-.1, 0, 0]);
    for (const x of [-1, 1]) {
      s(dark, [x * (w / 2 - .11), .1, 0], { w: .23, h: .56, d: .94, r: .1 });
      s(shade(c, 1.08), [x * (w - .5) / 4, .38, .08], { w: (w - .5) / 2, h: .17, d: .72, r: .07, arch: .04 }); s(c, [x * (w - .5) / 4, .54, -.23], { w: (w - .54) / 2, h: .42, d: .2, r: .09, arch: .04 }, [-.16, 0, 0]);
      for (const z of [-.36, .36]) b.part(n, 'cylinder', 'wood', '#4a3020', [x * (w / 2 - .12), .05, z], [.026, .1, .026]);
    }
    if (o.cushion !== false) s(o.cushion || '#d8a13a', [-w / 2 + .42, .56, .02], { w: .4, h: .38, d: .15, r: .07 }, [-.3, .35, .12]);
    return 1.1; },
  rug(b, n, o) { b.part(n, 'box', 'cloth', o.colour || '#8a3a2a', [0, .005, 0], [o.width || 3, .01, o.depth || 2]); b.part(n, 'box', 'cloth', o.trim || '#d8b47a', [0, .007, 0], [(o.width || 3) - .3, .01, (o.depth || 2) - .3]); b.part(n, 'box', 'cloth', o.colour || '#8a3a2a', [0, .009, 0], [(o.width || 3) - .5, .01, (o.depth || 2) - .5]); return .02; },
  tv(b, n, o) { b.part(n, 'box', 'wood', '#3a2a20', [0, .25, 0], [1.6, .5, .45]); b.part(n, 'box', 'lacquer', '#111214', [0, 1.05, 0], [1.4, .82, .06]); b.part(n, 'box', 'matte', o.screen || '#6ab0ff', [0, 1.05, .035], [1.3, .72, .01], undefined, t => 1.2 + .3 * sin(t * 7) * sin(t * 2.3)); if (o.picture) pixelPicture(b, n, [0, 1.05, .042], 1.3, .72, o.picture); return 1.5; },
  kettle(b, n, o) { const c = o.colour || '#d8dce2'; b.part(n, 'lathe', 'metal', c, [0, 0, 0], [.115, .19, .115], undefined, 0, [[0, 0], [.94, 0], [1, .06], [.97, .4], [.82, .74], [.56, .94], [.5, .97], [.46, 1], [0, 1.03]]); b.part(n, 'sphere', 'lacquer', '#1c1c20', [0, .205, 0], [.018, .015, .018]);
    b.part(n, 'loft', 'metal', c, undefined, undefined, undefined, 0, { around: 12, sections: [[.085, .06, 0, .03, .03], [.14, .1, 0, .022, .022], [.17, .165, 0, .014, .014]] }); b.part(n, 'loft', 'lacquer', '#1c1c20', undefined, undefined, undefined, 0, { around: 10, sections: [[-.085, .165, 0, .011, .014], [-.075, .25, 0, .012, .015], [0, .285, 0, .013, .016], [.075, .25, 0, .012, .015], [.085, .17, 0, .01, .013]] }); return .3; },
  teacup(b, n, o) { b.part(n, 'cylinder', 'enamel', '#f4f0e8', [0, .005, 0], [.09, .01, .09]); b.part(n, 'lathe', 'enamel', o.colour || '#f4f0e8', [0, .01, 0], [.05, .06, .05], undefined, 0, [[0, 0], [.7, 0], [1, 1], [0, 1]]); b.part(n, 'cylinder', 'matte', '#7a4a2a', [0, .06, 0], [.045, .002, .045]); return .07; },
  present(b, n, o) { const s = o.size || .5, c = o.colour || '#c83a5a', r = o.ribbon || '#f2c23a'; b.part(n, 'box', 'paper', c, [0, s * .45, 0], [s, s * .9, s]); for (const k of [0, 1]) b.part(n, 'box', 'cloth', r, [0, s * .45, 0], k ? [s * 1.01, s * .91, s * .12] : [s * .12, s * .91, s * 1.01]); const lid = b.node(n, t => M([0, s * .9, -s / 2], [-o.hinge(t) * 1.9, 0, 0])); b.part(lid, 'box', 'paper', c, [0, s * .07, s / 2], [s * 1.06, s * .14, s * 1.06]); b.part(lid, 'torus', 'cloth', r, [0, s * .2, s / 2], [s * .2, s * .2, s * .2], [0, 0, PI / 2]); b.part(n, 'sphere', 'matte', o.glow || '#fff2c8', [0, s * .8, 0], [s * .3, s * .1, s * .3], undefined, t => 5 * o.hinge(t)); return s; },
  stool(b, n, o) { b.seat(n, [0, .82, .04]); b.part(n, 'cylinder', 'lacquer', o.colour || '#8a2a2a', [0, .78, 0], [.2, .08, .2]); b.part(n, 'cylinder', 'metal', '#8a8e96', [0, .38, 0], [.03, .76, .03]); b.part(n, 'torus', 'metal', '#8a8e96', [0, .3, 0], [.18, .18, .18]); return .82; },
  bottles(b, n, o) {
    const w = o.width || 3, wine = [[0, 0], [.96, 0], [1, .03], [1, .58], [.86, .68], [.42, .78], [.34, .84], [.34, .97], [.42, .98], [.42, 1], [0, 1]], flask = [[0, 0], [.95, 0], [1, .04], [1, .7], [.7, .8], [.36, .84], [.34, .94], [.46, .95], [.46, 1], [0, 1]];
    b.part(n, 'box', 'wood', '#2a1c14', [0, 1.4, 0], [w, 2.8, .3]);
    for (const [j, y] of [1, 1.6, 2.2].entries()) {
      b.part(n, 'box', 'wood', '#3a2a1e', [0, y, .1], [w, .04, .3]);
      for (let i = 0; i < Math.round(w * 6.5); i++) {
        const v = hash(`${o.id || 'bottles'}${j}`, i); if (v < .1) continue;
        const tall = .25 + .1 * hash('h', i * 3 + j), fat = .036 + .012 * hash('f', i * 5 + j), at = [-w / 2 + .1 + i / 6.5, y + .02, .205 + .02 * (v - .5)], c = ['#2f6b3c', '#b8701e', '#5a2016', '#cfd8d2', '#24485e', '#8a5a1c'][Math.floor(v * 97) % 6];
        b.part(n, 'lathe', 'lacquer', c, at, [fat, tall, fat], undefined, .05, v > .55 ? flask : wine).segments = 12;
        b.part(n, 'cylinder', 'paper', ['#e8dcc0', '#c8b48a', '#1c1a18', '#a8322a'][Math.floor(v * 53) % 4], [at[0], y + .02 + tall * .3, at[2]], [fat * 1.02, tall * .24, fat * 1.02]).segments = 12;
      }
    }
    b.part(n, 'box', 'matte', '#ffb46a', [0, .9, .16], [w, .02, .02], undefined, 3); return 2.8; },
  neon(b, n, o) { b.part(n, 'box', 'lacquer', '#0a0a0e', [0, 0, 0], [o.width || 2, .7, .04]); b.part(n, 'torus', 'matte', o.colour || '#ff3aa8', [0, 0, .04], [(o.width || 2) * .4, .3, .05], undefined, t => 5 + 2 * (Math.floor(t * 3) % 7 === 0 ? -1 : 0)); return .7; },
  'pool-table'(b, n, o) { b.part(n, 'box', 'wood', '#4a2a1a', [0, .7, 0], [1.4, .16, 2.6]); b.part(n, 'box', 'cloth', o.colour || '#1a6a3a', [0, .79, 0], [1.22, .02, 2.42]); for (const x of [-.6, .6]) for (const z of [-1.2, 1.2]) b.part(n, 'box', 'wood', '#3a2014', [x, .32, z], [.14, .64, .14]); for (let i = 0; i < 6; i++) b.part(n, 'sphere', 'lacquer', ['#f2c23a', '#c82a2a', '#2a4ab8', '#1a1a1a', '#e86a1a', '#f4f0e8'][i], [(i % 3 - 1) * .06, .83, -.6 + Math.floor(i / 3) * .06], [.03, .03, .03]); return .85; },
  beaker(b, n, o) { b.part(n, 'lathe', 'glass', '#cfe8ff', [0, 0, 0], [.08, .22, .08], undefined, 0, [[0, 0], [1, 0], [1, 1], [.9, 1], [.9, .05], [0, .05]]); b.part(n, 'cylinder', 'matte', o.colour || '#5affb4', [0, .07, 0], [.07, .12, .07], undefined, t => (o.glow ?? 1.6) * (1 + .3 * sin(t * 4 + (o.phase || 0)))); return .22; },
  collider(b, n, o) { const r = o.radius || 2.4; b.part(n, 'torus', 'metal', '#9aa4b0', [0, r + .4, 0], [r, r, r]); const ring = b.node(n, t => M([0, r + .4, 0], [0, 0, t * 2 * (o.speed ?? 1)])); for (let i = 0; i < 8; i++) b.part(ring, 'sphere', 'matte', o.colour || '#5ad8ff', [r * cos(i * PI / 4), r * sin(i * PI / 4), .1], [.12, .12, .12], undefined, t => 3 + 4 * o.on(t)); b.part(n, 'box', 'metal', '#5a6068', [0, .2, 0], [r * 1.4, .4, 1]); b.lamp(n, [0, r + .4, 1], [1.2, 2.2, 3], o.power ?? 10, 7, o.on); return 2 * r + .4; },
  'golf-flag'(b, n, o) {
    const down = o.cup === false ? .12 : 0;
    b.part(n, 'cylinder', 'enamel', '#f4f0e8', [0, 1.1 - down / 2, 0], [.012, 2.2 + down, .012]);
    for (const y of [.5, 1.1]) b.part(n, 'cylinder', 'enamel', '#c8362a', [0, y, 0], [.0125, .3, .0125]);
    // The cloth ripples from the hoist outwards.
    for (let i = 0; i < 6; i++) { const c = b.node(n, t => { const z = x => .05 * x / .5 * sin(t * 5 - x * 9), x = i * .085; return M([.012 + x, 1.98, z(x)], [0, -Math.atan2(z(x + .085) - z(x), .085), 0]); }); b.part(c, 'box', 'cloth', o.colour || '#d8352a', [.043, 0, 0], [.088, .34 - i * .022, .004]); }
    if (!down) { b.part(n, 'cylinder', 'matte', '#070706', [0, .004, 0], [.07, .004, .07]); b.part(n, 'torus', 'enamel', '#e8e6de', [0, .005, 0], [.07, .07, .07]); }
    return 2.2; },
  // Stadium terracing under a `stands` swarm: give it the swarm's at, face, members, cols and spacing and every row has a step to stand on
  // (the renderer lifts row r by .55 spacings and sets it back 1.1). Seats in the club colour, a roof and a back wall.
  terrace(b, n, o) { const sp = o.spacing ?? .62, rows = Math.ceil((o.members ?? 3000) / (o.cols ?? 100)), w = (o.cols ?? 100) * sp + 2, h = .55 * sp, d = 1.1 * sp;
    for (let r = 1; r <= rows; r++) { b.part(n, 'box', 'matte', '#8a8c90', [0, r * h / 2, -r * d], [w, r * h, d]); b.part(n, 'box', 'enamel', o.colour || '#c8282a', [0, r * h + .12, -r * d - d * .3], [w, .24, .08]); }
    b.part(n, 'box', 'matte', '#5a5c62', [0, (rows * h + 5) / 2, -rows * d - d], [w, rows * h + 5, .4]);
    b.part(n, 'box', 'metal', '#c8ccd2', [0, rows * h + 4.6, -rows * d / 2 - d], [w, .25, rows * d + 3], [-.08, 0, 0]);
    b.part(n, 'box', 'enamel', '#f4f4ee', [0, .55, 1.2], [w, 1.1, .12]); return rows * h + 5; },
  tee(b, n, o) { b.part(n, 'cylinder', 'wood', o.colour || '#f4f0e8', [0, .025, 0], [.008, .05, .008]); b.part(n, 'cylinder', 'wood', o.colour || '#f4f0e8', [0, .052, 0], [.02, .008, .02]); return .06; },
  'golf-ball'(b, n, o) { b.part(n, 'sphere', 'enamel', o.colour || '#f8f8f4', [0, .021, 0], [.021, .021, .021]); return .045; },
  // Raked sand below a turf lip.
  bunker(b, n, o) {
    const r = o.radius || 3, size = [r, 1, r * .62];
    b.part(n, 'lathe', 'sand', '#dccfa6', [0, 0, 0], size, undefined, 0, [[0, .012], [.6, .014], [.9, .035], [.97, .075]]);
    b.part(n, 'lathe', 'turf', '#3f5c36', [0, 0, 0], size, undefined, 0, [[.955, .06], [.975, .1], [1.02, .095], [1.12, .04], [1.24, .002]]); return .1; },
  'golf-cart'(b, n, o) {
    b.seat(n, [-.26, .85, -.36], [.26, .85, -.36]);
    const c = o.colour || '#f4f0e8', seat = o.seat || '#6b5138', s = (m, colour, at, q, rot) => b.part(n, 'shell', m, colour, at, undefined, rot, 0, q);
    s('enamel', c, [0, .44, .78], { w: 1.14, h: .42, d: .62, r: .13, top: [.9, .72] }); s('enamel', c, [0, .5, -.66], { w: 1.14, h: .4, d: .86, r: .1, top: [.94, .92] }); s('enamel', shade(c, .8), [0, .3, .1], { w: 1.1, h: .12, d: 1.2, r: .04 });
    s('leather', seat, [0, .78, -.42], { w: 1.02, h: .14, d: .52, r: .055 }); s('leather', seat, [0, 1.06, -.7], { w: 1.02, h: .44, d: .12, r: .05 }, [-.18, 0, 0]);
    s('enamel', c, [0, 1.86, -.05], { w: 1.24, h: .07, d: 1.86, r: .033, arch: -.04 });
    for (const x of [-.52, .52]) { b.part(n, 'cylinder', 'metal', '#3a3d42', [x, 1.22, .66], [.018, 1.26, .018], [-.16, 0, 0]); b.part(n, 'cylinder', 'metal', '#3a3d42', [x, 1.28, -.84], [.018, 1.16, .018]); b.part(n, 'sphere', 'matte', '#fff4d8', [x * .72, .52, 1.07], [.07, .05, .03], undefined, .6); }
    b.part(n, 'box', 'glass', '#dfeaf0', [0, 1.32, .68], [1, .8, .015], [-.16, 0, 0]); b.part(n, 'torus', 'lacquer', '#17171a', [.24, 1.0, .3], [.17, .17, .17], [1.05, 0, 0]); b.part(n, 'cylinder', 'metal', '#3a3d42', [.24, .84, .42], [.018, .4, .018], [-.6, 0, 0]);
    for (const x of [-.5, .5]) for (const z of [-.68, .8]) { b.part(n, 'cylinder', 'matte', '#17171a', [x, .21, z], [.21, .17, .21], [0, 0, PI / 2]); b.part(n, 'cylinder', 'metal', '#c4c8cd', [x * 1.02, .21, z], [.11, .17, .11], [0, 0, PI / 2]); }
    if (o.bag !== false) for (const [x, k] of [[-.24, '#7a2a24'], [.24, '#24405a']]) { b.part(n, 'cylinder', 'leather', k, [x, 1, -1.12], [.13, .82, .13], [-.12, 0, 0]); for (let i = 0; i < 4; i++) b.part(n, 'cylinder', 'metal', '#c8ccd0', [x + .05 * cos(i * 1.7), 1.5, -1.17 + .05 * sin(i * 1.7)], [.008, .34, .008], [-.12, 0, 0]); }
    return 1.9; },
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
  truck(b, n, o) {
    const c = o.colour || '#c8322a', t = o.trailer || '#dcdcd6', s = (m, k, at, q, rot, glow) => b.part(n, 'shell', m, k, at, undefined, rot, glow, q);
    s('lacquer', c, [0, 1.75, 4.1], { w: 2.4, h: 2.3, d: 2.3, r: .22, top: [.96, .86], lean: -.08 }); s('lacquer', c, [0, 3.15, 3.7], { w: 2.1, h: .7, d: 1.3, r: .22, top: [.86, .5], lean: -.2 });
    s('glass', '#121a20', [0, 2.28, 5.17], { w: 2.06, h: .82, d: .06, r: .03 }, [-.07, 0, 0]); s('metal', '#8d9298', [0, 1.25, 5.27], { w: 1.4, h: .7, d: .06, r: .03 }); for (let i = 0; i < 5; i++) b.part(n, 'box', 'matte', '#1a1b1e', [0, 1.01 + i * .12, 5.305], [1.26, .045, .02]);
    s('matte', '#1b1c1f', [0, .72, 5.2], { w: 2.4, h: .34, d: .3, r: .1 }); s('matte', '#1b1c1f', [0, 2.82, 5.2], { w: 2.1, h: .06, d: .34, r: .03 }, [.25, 0, 0]);
    for (const x of [-1, 1]) {
      s('glass', '#121a20', [x * 1.185, 2.26, 4.42], { w: .08, h: .72, d: .84, r: .03 }); b.part(n, 'box', 'metal', '#c8ccd0', [x * 1.215, 1.68, 4.12], [.02, .04, .18]); s('matte', '#1b1c1f', [x * 1.4, 2.3, 5.05], { w: .12, h: .56, d: .24, r: .05 });
      b.part(n, 'cylinder', 'metal', '#c8ccd0', [x * 1.08, 2.5, 2.78], [.07, 2.4, .07]); s('metal', '#a8adb3', [x * 1.02, .82, 1.9], { w: .5, h: .54, d: 1.1, r: .2 });
      s('matte', '#fff4c8', [x * .9, .98, 5.3], { w: .42, h: .18, d: .08, r: .05 }, undefined, t => 2 + 3 * o.on(t)); s('matte', '#ff3a2a', [x * .95, .8, -7.42], { w: .36, h: .14, d: .05, r: .025 }, undefined, 1.4);
      b.part(n, 'box', 'matte', '#1b1c1f', [x * 1.2, .82, -1.7], [.04, .46, 4.6]); b.part(n, 'box', 'lacquer', c, [x * 1.262, 2.1, -2.4], [.012, .5, 9.7]);
      for (let i = 0; i < 9; i++) b.part(n, 'box', 'enamel', shade(t, .88), [x * 1.262, 2.2, -6.9 + i * 1.12], [.02, 2.84, .05]);
      for (const z of [4.5, 2.2, 1.1, -5, -6.2]) { b.part(n, 'cylinder', 'matte', '#141416', [x * 1.02, .5, z], [.5, .36, .5], [0, 0, PI / 2]); b.part(n, 'cylinder', 'metal', '#b8bcc2', [x * 1.04, .5, z], [.27, .37, .27], [0, 0, PI / 2]); b.part(n, 'cylinder', 'metal', '#74787e', [x * 1.06, .5, z], [.09, .39, .09], [0, 0, PI / 2]); }
    }
    s('enamel', t, [0, 2.2, -2.4], { w: 2.5, h: 2.96, d: 10, r: .06 }); b.part(n, 'box', 'metal', '#3a3a3e', [0, .66, -.9], [1, .24, 12.4]);
    return 3.7; },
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
    if (fig.head) return multitude(b, n, o, fig, { count: o.members, layout, spacing: (o.spacing ?? fig.spacing) * s, extent: o.cols ?? o.lanes ?? 1, length: o.length ?? 20,
      seed: Math.floor(hash(o.id) * 997), variation: o.variation ?? .6, bob: o.bob ?? 0, speed: o.speed ?? 1 }, s);
    // The model matrix stays unscaled, so member spacing is in metres; the figure's size goes into its triangles.
    const part = b.part(n, fig.shape, fig.material, o.colour || fig.colour, [0, 0, 0], [1, 1, 1], undefined, o.glow || 0, fig.shape === 'blades' ? { ...fig.tuft, ...(o.spread && { spread: o.spread }) } : fig.profile);
    part.segments = fig.segments;
    part.size = fig.shape === 'blades' ? [1, o.height ?? .12, 1] : fig.size.map(v => v * s);
    part.figure = o.figure || 'person';
    part.crowd = { count: o.members, layout, spacing: (o.spacing ?? fig.spacing) * s, extent: o.cols ?? o.lanes ?? 1, length: o.length ?? 20,
      seed: Math.floor(hash(o.id) * 997), variation: o.variation ?? .6, bob: o.bob ?? 0, speed: o.speed ?? 1 };
    part.shown = o.shown;
    part.bob = o.bobAt;
    if (fig.at) part.local = { at: fig.at.map(v => v * s) };
    const kit = o.kit ?? fig.kit ?? null;
    if (kit && !SWARM_KITS[kit]) throw Error(`swarm.kit must be one of ${Object.keys(SWARM_KITS).join(', ')}`);
    for (const k of kit ? SWARM_KITS[kit] : []) {
      const q = b.part(n, k.shape, k.material, k.colour || o.colour || fig.colour, [0, 0, 0], [1, 1, 1], undefined, k.glow || 0, k.profile);
      Object.assign(q, { segments: 10, size: (k.size || fig.size).map(v => v * s), local: { at: (k.at || [0, 0, 0]).map(v => v * s), rot: k.rot }, figure: 'kit',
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
