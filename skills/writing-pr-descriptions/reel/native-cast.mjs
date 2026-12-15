// Actors and props for cinematic plays: a tiny scene graph, rigged characters and a prop shelf.
// Every part is a pure function of time, so any frame can be rendered without a preroll.
import { multiply } from './motion.js';

const { cos, sin, PI, max, min, abs } = Math;

export function M([x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [a, b, c] = [1, 1, 1]) {
  const m = [cos(rz), sin(rz), 0, 0, -sin(rz), cos(rz), 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const n = [cos(ry), 0, -sin(ry), 0, 0, 1, 0, 0, sin(ry), 0, cos(ry), 0, 0, 0, 0, 1];
  return multiply(multiply(m, n), [a, 0, 0, 0, 0, b * cos(rx), b * sin(rx), 0, 0, -c * sin(rx), c * cos(rx), 0, 0, 0, 0, 1]);
}

export const PROFILES = {
  cone: [[1, 0], [0, 1]],
  dome: Array.from({ length: 9 }, (_, i) => [cos(i * PI / 16), sin(i * PI / 16)]),
  torso: [[0, -.02], [.2, 0], [.24, .12], [.25, .36], [.235, .52], [.17, .62], [0, .65]],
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
  return { objects, lamps, node, part, lamp };
}

// Head channels are [yaw, pitch, roll]; M takes [rx, ry, rz].
const look = ([yaw, pitch, roll]) => [pitch, yaw, roll];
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
  gnu: { body: 'critter', colour: '#6b6158', horns: true },
  duck: { body: 'blob', colour: '#f3d33b', beak: true }
};
const SKINS = ['#f1c7a5', '#e0ac85', '#c68863', '#8d5a3c', '#5e3b28'];
const OUTFITS = ['#3b6ea8', '#b8433a', '#4f8a5b', '#d6a23a', '#6b4f9a', '#2f2f38', '#c46a8e', '#3c8c94'];
const HAIR = ['#2a1c14', '#5a3a1e', '#b8863b', '#1a1a1a', '#8a8a8a', '#a0412a'];

export function dress(actor) {
  const base = KINDS[actor.kind || 'person'];
  if (!base) throw Error(`Unknown cast kind "${actor.kind}"; use ${Object.keys(KINDS).join(', ')}`);
  const k = { ...base, ...actor };
  const pick = (list, salt) => list[Math.floor(hash(actor.id, salt) * list.length)];
  k.body ||= 'person';
  k.skin ||= pick(SKINS, 1);
  k.outfit ||= k.colour || pick(OUTFITS, 2);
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
    const hips = node(root, t => { const p = pose(t); return M([0, .86 + p.bob - p.crouch, 0], [p.lean, p.twist, p.sway]); });
    const torsoShape = k.robe ? 'robe' : 'torso';
    const wide = k.build === 'round' ? 1.3 : k.build === 'slim' ? .88 : 1;
    if (k.robe) part(node(root, t => M([0, .02, 0], [pose(t).lean * .3, pose(t).twist, 0])), 'lathe', 'cloth', k.outfit, [0, 0, 0], [wide * 1.05, 1.32, wide * 1.05], undefined, 0, 'robe');
    part(hips, 'lathe', k.outfitMaterial || 'cloth', k.outfit, [0, 0, 0], [wide, 1, wide], undefined, 0, torsoShape === 'robe' ? 'torso' : 'torso');
    if (k.tie) part(hips, 'box', 'cloth', k.tie, [0, .38, .235 * wide], [.06, .3, .02]);
    const neck = node(hips, t => M([0, .64, 0], look(pose(t).head)));
    part(neck, 'cylinder', skinMat, k.skin, [0, .03, 0], [.07, .08, .07]);
    part(neck, 'sphere', skinMat, k.skin, [0, .21, 0], [.2, .21, .2]);
    part(neck, 'sphere', skinMat, k.skin, [0, .18, .2], [.032, .032, .032]);
    eyes(neck, .24, .155, .075, .052);
    mouth(neck, .12, .185, .07);
    hairdo(b, neck, k);
    if (k.beard) part(neck, 'lathe', 'cloth', k.beard, [0, .13, .12], [.15, -.35, .12], [0, 0, 0], 0, 'cone');
    for (const side of [1, -1]) {
      const right = side < 0;
      const shoulder = node(hips, t => { const p = pose(t); const a = right ? p.armR : p.armL;
        return M([side * .25 * wide, .53, 0], [-a[0], a[2] || 0, side * a[1]]); });
      part(shoulder, 'sphere', k.outfitMaterial || 'cloth', k.outfit, [0, 0, 0], [.085, .085, .085]);
      part(shoulder, 'cylinder', k.outfitMaterial || 'cloth', k.outfit, [0, -.27, 0], [.066, .56, .066]);
      const hand = node(shoulder, M([0, -.58, 0]));
      part(hand, 'sphere', skinMat, k.gloves || k.skin, [0, 0, 0], [.065, .065, .065]);
      if (right && k.hold && k.hold !== 'none') held(b, hand, k.hold, k);
      if (!right && k.holdLeft) held(b, hand, k.holdLeft, k);
      const hip = node(root, t => { const p = pose(t); const a = right ? p.legR : p.legL; return M([side * .11 * wide, .86 + p.bob - p.crouch, 0], [-a, 0, 0]); });
      const knee = node(hip, t => M([0, -.43, 0], [right ? pose(t).kneeR : pose(t).kneeL, 0, 0]));
      if (!k.robe) part(hip, 'cylinder', 'cloth', k.trousers, [0, -.22, 0], [.08, .45, .08]);
      if (!k.robe) part(knee, 'cylinder', 'cloth', k.trousers, [0, -.2, 0], [.075, .42, .075]);
      part(knee, 'box', 'lacquer', k.shoes, [0, -.41, .05], [.13, .08, .24]);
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
      if (right && k.hold && k.hold !== 'none') held(b, hand, k.hold, k);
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
    const body = node(root, t => { const p = pose(t); return M([0, .55 + p.bob - p.crouch, 0], [p.lean, p.twist, p.sway]); });
    part(body, 'sphere', 'cloth', k.colour, [0, 0, 0], [.32, .3, .52]);
    const neck = node(body, t => M([0, .12, .42], look(pose(t).head)));
    part(neck, 'sphere', 'cloth', k.colour, [0, .16, .14], [.2, .2, .26]);
    part(neck, 'sphere', 'cloth', k.muzzle || '#2b2420', [0, .1, .36], [.11, .09, .08]);
    eyes(neck, .25, .27, .1, .055);
    for (const side of [1, -1]) {
      part(neck, 'lathe', 'cloth', k.colour, [side * .14, .36, .08], [.05, .12, .05], [0, 0, -side * .5], 0, 'cone');
      if (k.horns) part(neck, 'torus', 'enamel', '#e8e0cc', [side * .17, .38, .1], [.16, .3, .16], [0, PI / 2, side * .4]);
      for (const end of [1, -1]) {
        const leg = node(body, t => { const p = pose(t); const swing = (end > 0 ? p.legL : p.legR) * (side * end); return M([side * .18, -.1, end * .32], [-swing, 0, 0]); });
        part(leg, 'cylinder', 'cloth', k.legs || '#3b332d', [0, -.24, 0], [.05, .48, .05]);
      }
    }
    const tail = node(body, t => M([0, .1, -.5], [-.9 + .3 * sin(t * 6 + hash(k.id) * 9), 0, 0]));
    part(tail, 'cylinder', 'cloth', k.colour, [0, .15, 0], [.03, .3, .03]);
    return 1.15 * s;
  }
  throw Error(`Unknown body "${k.body}"`);
}

function hairdo(b, head, k) {
  const { part } = b;
  const hat = k.hat || 'none';
  if (k.hairStyle !== 'bald' && hat !== 'space' && hat !== 'helmet') {
    if (k.hairStyle === 'wig') {
      part(head, 'sphere', 'cloth', k.hair, [0, .28, -.03], [.24, .17, .23]);
      for (const x of [-.2, .2]) part(head, 'cylinder', 'cloth', k.hair, [x, .12, -.04], [.07, .26, .07]);
    } else if (k.hairStyle === 'long') {
      part(head, 'sphere', 'cloth', k.hair, [0, .26, -.03], [.225, .16, .225]);
      part(head, 'box', 'cloth', k.hair, [0, .08, -.1], [.4, .34, .16]);
    } else if (k.hairStyle === 'bun') {
      part(head, 'sphere', 'cloth', k.hair, [0, .26, -.03], [.215, .15, .22]);
      part(head, 'sphere', 'cloth', k.hair, [0, .41, -.1], [.09, .09, .09]);
    } else part(head, 'sphere', 'cloth', k.hair, [0, .265, -.025], [.215, .145, .22]);
  }
  const brim = (r, h, c, m = 'cloth') => part(head, 'cylinder', m, c, [0, .36, 0], [r, h, r]);
  switch (hat) {
    case 'none': break;
    case 'cap': part(head, 'sphere', 'cloth', k.hatColour || '#c8302c', [0, .3, 0], [.215, .12, .215]); part(head, 'box', 'cloth', k.hatColour || '#c8302c', [0, .3, .2], [.2, .015, .16]); break;
    case 'top': brim(.3, .02, '#1a1a1e'); part(head, 'cylinder', 'cloth', '#1a1a1e', [0, .55, 0], [.18, .38, .18]); break;
    case 'cowboy': brim(.38, .025, k.hatColour || '#6b4a2b'); part(head, 'sphere', 'cloth', k.hatColour || '#6b4a2b', [0, .42, 0], [.17, .16, .2]); break;
    case 'fedora': brim(.32, .02, k.hatColour || '#3a3530'); part(head, 'cylinder', 'cloth', k.hatColour || '#3a3530', [0, .47, 0], [.19, .2, .19]); part(head, 'cylinder', 'cloth', '#151312', [0, .4, 0], [.195, .05, .195]); break;
    case 'helmet': part(head, 'sphere', 'metal', '#a8b0ba', [0, .23, 0], [.25, .26, .25]); part(head, 'box', 'lacquer', '#111111', [0, .23, .22], [.26, .04, .06]); part(head, 'lathe', 'cloth', '#b8322c', [0, .48, 0], [.05, .2, .05], [0, 0, 0], 0, 'cone'); break;
    case 'wizard': brim(.36, .02, k.outfit); part(head, 'lathe', 'cloth', k.outfit, [0, .37, 0], [.24, .72, .24], [-.18, 0, .1], 0, 'cone'); break;
    case 'crown': part(head, 'cylinder', 'metal', '#e6b43c', [0, .4, 0], [.17, .12, .17]); for (let i = 0; i < 6; i++) part(head, 'lathe', 'metal', '#e6b43c', [.15 * cos(i * PI / 3), .46, .15 * sin(i * PI / 3)], [.035, .1, .035], undefined, 0, 'cone'); break;
    case 'chef': part(head, 'cylinder', 'cloth', '#fbfbf6', [0, .47, 0], [.18, .26, .18]); part(head, 'sphere', 'cloth', '#fbfbf6', [0, .62, 0], [.24, .12, .24]); break;
    case 'hard-hat': part(head, 'sphere', 'enamel', '#f3c623', [0, .3, 0], [.23, .15, .23]); brim(.27, .015, '#f3c623', 'enamel'); break;
    case 'headset': for (let i = 0; i <= 8; i++) { const a = i * PI / 8; part(head, 'box', 'lacquer', '#222222', [.235 * cos(a), .21 + .235 * sin(a), -.02], [.035, .1, .05], [0, 0, a]); } for (const x of [-.22, .22]) part(head, 'sphere', 'lacquer', '#222222', [x, .2, 0], [.05, .08, .08]); part(head, 'box', 'lacquer', '#222222', [-.17, .1, .12], [.02, .02, .2], [0, -.6, 0]); break;
    case 'space': part(head, 'sphere', 'glass', '#dfefff', [0, .21, 0], [.32, .32, .32]); part(head, 'cylinder', 'metal', '#c9ced6', [0, -.04, 0], [.27, .06, .27]); break;
    default: throw Error(`Unknown hat "${hat}"`);
  }
}

// A held object hangs from the hand node, pointing forward.
function held(b, hand, what, k) {
  const { part, node, lamp } = b;
  const h = node(hand, M([0, -.04, .04]));
  switch (what) {
    case 'mug': part(h, 'lathe', 'enamel', k.mugColour || '#f4f4ef', [0, -.08, .04], [.09, .14, .09], undefined, 0, 'mug'); break;
    case 'clipboard': part(h, 'box', 'wood', '#9a6a3a', [0, -.05, .1], [.24, .32, .02], [-.6, 0, 0]); part(h, 'box', 'paper', '#fbfbf2', [0, -.04, .115], [.2, .26, .01], [-.6, 0, 0]); break;
    case 'sword': part(h, 'box', 'metal', '#dfe4ea', [0, 0, .5], [.05, .02, .9]); part(h, 'box', 'metal', '#c9a24a', [0, 0, .04], [.22, .04, .04]); break;
    case 'staff': part(h, 'cylinder', 'wood', '#6b4a2b', [0, .3, .02], [.03, 1.5, .03]); part(h, 'sphere', 'glass', '#9fd8ff', [0, 1.08, .02], [.09, .09, .09], undefined, 2.2); lamp(h, [0, 1.08, .02], [.5, .8, 1.4], 6, 6); break;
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
