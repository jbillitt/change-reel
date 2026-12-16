import { direct, multiply, syncCue } from './motion.js';
import { cueTime } from './direction.mjs';
import { play } from './native-play.mjs';
import { sculpt } from './portrait.mjs';
import { costumeMesh } from './costumes.mjs';

const { cos, sin, PI } = Math;
const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
// Conservative local bounds include the entire sweep of the distal link.
const anatomyBounds = { arm: [.12,.61,.4], leg: [.12,.89,.53], hand: [.09,.15,.12], pelt: [1.1,1.1,1.1] };
const materials = {
  metal: [1, .22, .2, 1, 0], lacquer: [0, .35, .8, 1, 0], enamel: [0, .3, .6, 1, 0],
  matte: [0, .7, 0, 1, 0], paper: [0, .85, 0, 1, 0], glass: [0, .03, 1, .09, 0], wood: [0, .44, .4, 1, 1],
  cloth: [0, .92, 0, 1, 0], skin: [0, .55, .15, 1, 0], stone: [0, .95, 0, 1, 0], wet: [0, .18, .9, 1, 0],
  cornea: [0, .17, .24, .025, 0]
};

export function model([x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [a, b, c] = [1, 1, 1]) {
  const m = [cos(rz), sin(rz), 0, 0, -sin(rz), cos(rz), 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const n = [cos(ry), 0, -sin(ry), 0, 0, 1, 0, 0, sin(ry), 0, cos(ry), 0, 0, 0, 0, 1];
  return multiply(multiply(m, n), [a, 0, 0, 0, 0, b * cos(rx), b * sin(rx), 0, 0, -c * sin(rx), c * cos(rx), 0, 0, 0, 0, 1]);
}

function geometry({ shape, profile, color, material = 'matte', positions = [], normals = [], segments = 64 }) {
  const [metalness, roughness, clearcoat, opacity, wood] = materials[material];
  const point = (v, n) => { positions.push(...v); normals.push(...n); };
  if (shape === 'anatomy') {
    if (!Object.hasOwn(anatomyBounds, profile)) throw Error(`Unknown anatomical surface: ${profile}`);
  } else if (shape === 'portrait') {
    ({ positions, normals } = sculpt(profile));
  } else if (shape === 'costume') {
    ({ positions, normals } = costumeMesh(profile));
  } else if (shape === 'box') {
    for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) {
      for (const [i, j] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
        const p = [0, 0, 0], n = [0, 0, 0];
        p[k] = sign / 2; n[k] = sign;
        p[(k + 1) % 3] = i * sign / 2; p[(k + 2) % 3] = j / 2;
        point(p, n);
      }
    }
  } else if (shape !== 'mesh') {
    const ring = shape === 'torus', sphere = shape === 'sphere';
    const steps = Math.min(20, segments / 2);
    const section = sphere || ring ? Array.from({ length: steps + 1 }, (_, i) => {
      const theta = i * PI / steps * (ring ? 2 : 1) - PI / 2;
      return [(ring ? .8 : 0) + (ring ? .2 : 1) * cos(theta), (ring ? .2 : 1) * sin(theta)];
    }) : shape === 'cylinder' ? [[0, -.5], [1, -.5], [1, .5], [0, .5]] : profile;
    if (!section) throw Error(`Unknown solid: ${shape}`);
    const slope = section.map((_, i) => {
      const [r, y] = section[Math.max(0, i - 1)], [s, h] = section[Math.min(section.length - 1, i + 1)];
      const length = Math.hypot(s - r, h - y) || 1;
      return [(h - y) / length, (r - s) / length];
    });
    for (let j = 1; j < section.length; j++) {
      const [r, y] = section[j - 1], [s, h] = section[j];
      const length = Math.hypot(s - r, h - y);
      for (let k = 0; k < segments; k++) for (const q of [0, 1, 2, 2, 1, 3]) {
        const angle = (k + (q >> 1)) * 2 * PI / segments, [radius, height] = section[j - 1 + (q & 1)];
        const [nr, ny] = shape === 'cylinder' ? [(h - y) / length, (r - s) / length] :
          sphere || ring ? [radius - (ring ? .8 : 0), height] : slope[j - 1 + (q & 1)];
        point([radius * cos(angle), height, radius * sin(angle)], [nr * cos(angle), ny, nr * sin(angle)]);
      }
    }
  }
  if (!/^#[\da-f]{6}$/i.test(color)) throw Error(`3D color must be #rrggbb, not ${color} (${shape})`);
  return { positions, normals, anatomy: shape === 'anatomy' ? profile : undefined, color: color.slice(1).match(/../g).map(n => parseInt(n, 16) / 255),
    metalness, roughness, clearcoat, opacity, wood, finish: profile === 'pelt' ? 6 :
      !profile?.simple && (profile?.hair || profile?.beard) ? 5 : material === 'cloth' ? 1 : material === 'stone' ? 2 :
      material === 'skin' ? (profile?.traits && !profile.feature ? 4 : 3) : 0 };
}

function project(m, [x, y, z]) {
  const v = i => x * m[i] + y * m[i + 4] + z * m[i + 8] + m[i + 12];
  return [960 * (1 + v(0) / v(3)), 540 * (1 - v(1) / v(3))];
}

function bells(sc, clock) {
  const cue = (line, word) => cueTime(sc, { line, word });
  const spark = cue(0, 'sparkle'), bass = cue(0, 'bass'), measure = cue(1, 'measure'), duck = cue(1, 'duck');
  const level = syncCue(clock, cue(1, 'level'), 'bass'), key = syncCue(clock, cue(2, 'key'), 'keys');
  const pull = syncCue(clock, cue(3));
  const pair = syncCue(clock, spark - .32, 'drums'), dialIn = syncCue(clock, measure - .26);
  const lineUp = level - .4, trio = syncCue(clock, cue(2) - .12);
  const camera = [
    { at: 0, target: [-.65, -.15, 0], distance: 14, pitch: .23, yaw: -.32, focus: 1.1 },
    { at: pair - .16, target: [-.35, -.17, 0], distance: 12.65, pitch: .11, yaw: -.08, move: 'orbit' },
    { at: pair, cut: true, target: [-3.07, -.57, 0], distance: 6.95, pitch: .09, yaw: .17, focus: -.38 },
    { at: Math.min(bass + .42, dialIn - .1), target: [-2.83, -.56, 0], distance: 6.65, pitch: .06, yaw: -.05, move: 'track' },
    { at: dialIn, cut: true, target: [2.8, .22, 0], distance: 6.65, yaw: -.25, focus: -.14 },
    { at: lineUp, cut: true, target: [-.2, -.45, 0], distance: 12, pitch: .055, yaw: -.08 },
    { at: duck, target: [0, -.25, 0], distance: 12.75, pitch: .09, yaw: .05, move: 'dolly' },
    { at: trio, cut: true, target: [-1.6, -.6, 0], distance: 8.9, pitch: .28, yaw: -.36, focus: -.85 },
    { at: key, target: [-1.7, -.57, 0], distance: 8.4, pitch: .12, yaw: .04, move: 'orbit' },
    { at: pull, target: [-1.7, -.57, 0], distance: 8.4, pitch: .12, yaw: .04, move: 'hold' },
    { at: pull + 1.75, target: [0, .1, 0], distance: 14.2, pitch: .24, yaw: .21, move: 'dolly' }
  ];
  const objects = [];
  const brass = '#e4af4e', walnut = '#4d2919', cream = '#f8e9c8';
  function add(shape, material, color, position, scale, rotation, parent, glow) {
    const local = model(position, rotation, scale);
    const obj = { shape, material, color, matrix: parent ? t => multiply(parent(t), local) : () => local, glow };
    objects.push(obj);
    return obj;
  }
  add('box', 'wood', '#653e28', [0, -1.7, 1.4], [24, .2, 9]);
  add('box', 'wood', '#322119', [0, 2, -2.7], [26, 12, .2]);
  for (let i = -6; i <= 6; i++) add('box', 'lacquer', '#22140f', [i * 1.7, 2, -2.59], [.022, 10, .025]);
  const xs = [-4.1, -2.3, -.6, .75, 1.95], sizes = [1.18, 1.28, .86, .58, .7];
  const names = ['sparkle', 'impact-bass-1', 'chime', 'ping', 'whoosh-short'];
  const rise = t => smooth((t - level + .1) / .9);
  xs.forEach((x, i) => {
    const parent = t => {
      const d = Math.max(0, t - (i ? bass : spark));
      const size = .62 * (sizes[i] + (.82 - sizes[i]) * rise(t));
      return model([x, -1.6, 0], [0, 0, i < 2 ? .12 * sin(18 * d) * Math.exp(-3.2 * d) : 0], [size, size, size]);
    };
    add('lathe', 'metal', brass, [0, 0, 0], undefined, undefined, parent,
      t => [0, 2, 3].includes(i) ? .32 * smooth((t - key - i * .08) / .5) : 0).profile =
      [[.98,0],[1,.05],[.92,.13],[.78,.36],[.63,.7],[.56,1],[.49,1.2],[.33,1.34],[.12,1.4],[0,1.41]];
    add('cylinder', 'lacquer', walnut, [0, 1.86, 0], [.12, .9, .12], undefined, parent);
    add('cylinder', 'metal', brass, [0, 1.43, 0], [.16, .08, .16], undefined, parent);
    add('torus', 'lacquer', '#743d23', [0, 2.42, 0], [.29, .2, .29], [PI / 2, 0, 0], parent);
  });
  add('cylinder', 'metal', brass, [0, 0, 0], [.035, 1, .035], [0, 0, PI / 2],
    t => model([-1.08, -.86, -.75], undefined, [Math.max(.001, 7.3 * smooth((t - level) / .8)), 1, 1]));
  const dial = model([3.95, .35, -.2], [0, -.28, 0]);
  add('cylinder', 'metal', brass, [3.95, -1.1, -.35], [.08, 1, .08]);
  add('cylinder', 'metal', brass, [3.95, -1.54, -.35], [.53, .12, .53]);
  for (const [r, z, mat, color] of [[1.25, -.16, 'metal', brass], [1.08, .006, 'paper', cream]]) {
    add('cylinder', mat, color, [0, 0, z], [r, z < 0 ? .31 : .04, r], [PI / 2, 0, 0], () => dial);
  }
  const angle = v => (110 - 220 * v) * PI / 180;
  for (let i = 0; i <= 32; i++) {
    const a = angle(i / 32);
    add('box', 'matte', i > 22 ? '#bc3a27' : '#226650', [-.83 * sin(a), .83 * cos(a), .04],
      [.038, i % 4 ? .11 : .19, .018], [0, 0, a], () => dial);
  }
  add('box', 'enamel', '#be241e', [0, .36, .08], [.045, .92, .03], undefined, t => {
    const spike = at => t < at ? 0 : smooth((t - at) / .08) * Math.exp(-2.2 * (t - at));
    const before = .34 + .05 * sin(t * 7.3) * (1 - rise(t)) + .7 * Math.max(spike(spark), spike(bass));
    return multiply(dial, model(undefined, [0, 0, angle(before + (.3 + .025 * sin(t * 6.1) - before) * smooth((t - duck) / .7))]));
  });
  add('sphere', 'metal', brass, [0, 0, .1], [.095, .095, .06], undefined, () => dial);
  add('cylinder', 'glass', '#ffffff', [0, 0, .18], [1.085, .01, 1.085], [PI / 2, 0, 0], () => dial);
  function labels(p, t, m) {
    p.text('T H E   E F F E C T S   T A B L E', 96, 65, 22, '#eabe79', { weight: 'bold' });
    const [start, title] = t >= key ? [key, "Tuned to the music's key"] : t >= level ? [level, 'One level, under the voice'] :
      t >= dialIn ? [dialIn, 'Measured once'] : [0, 'Every bell rang at its own level'];
    const q = smooth((t - start) / .45);
    p.group(0, 22 * (1 - q), 1, q, () => p.text(title, 96, 105, 65, cream, { weight: 'bold' }));
    const tag = (pos, name, w, size) => {
      const [x, y] = project(m, pos);
      if (x < w / 2 + 35 || x > 1885 - w / 2 || y < 230 || y > 880) return;
      p.rect(x - w / 2, y - 21, w, 42, cream, 6);
      p.text(name, x, y - 15, size, walnut, { mono: true, align: 'center', maxWidth: w - 12 });
    };
    xs.forEach((x, i) => {
      tag([x, -1.55, 1.45], names[i], [133, 182, 97, 80, 145][i], 24);
      if ([0, 2, 3].includes(i) && t >= key + i * .08) tag([x, .35, 0], t >= cue(2, 'three') ? '3 versions' : 'in key', 145, 22);
    });
    if (t >= measure && t < lineUp) {
      p.text('-18 LUFS', 96, 270, 82, '#efc987', { mono: true });
      p.text('CACHED PER EFFECT', 100, 382, 27, cream, { weight: 'bold' });
    }
    const [x, y] = project(m, [3.95, -.09, 0]);
    if (x > 90 && x < 1830) p.text('VOICE', x, y, t >= dialIn && t < lineUp ? 38 : 20, '#5a4024', { align: 'center', weight: 'bold' });
  }
  return { objects, camera, labels, samples: 4, aperture: .055, headroom: 0 };
}

const round = (v, k = 1e4) => Math.round(v * k) / k;

// Bound displacement over the entire mesh, not just the joint. A hand can
// move several pixels around a stationary elbow. Bounds use the local AABB.
function bounds(positions) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const k = i % 3;
    lo[k] = Math.min(lo[k], positions[i]);
    hi[k] = Math.max(hi[k], positions[i]);
  }
  return lo.map((v, k) => Math.max(Math.abs(v), Math.abs(hi[k])));
}

function quietShutter(samples, limits, fov) {
  const first = samples[0], camera = first.camera, pixels = 540 / Math.tan(fov / 2);
  const light = JSON.stringify(first.light);
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    if (s.camera.some((v, k) => v !== camera[k]) || JSON.stringify(s.light) !== light ||
        s.glow.some((v, k) => v !== first.glow[k]) || s.jaws.some(([, v], k) => v !== first.jaws[k][1]) ||
        s.bends.some(([, v], k) => v !== first.bends[k][1])) return false;
    for (let j = 0; j < s.models.length; j++) {
      const a = first.models[j], b = s.models[j], extent = limits[j];
      let delta = 0, radius = 0;
      for (let k = 0; k < 3; k++) {
        delta += Math.abs(a[12+k] - b[12+k]);
        for (let axis = 0; axis < 3; axis++) {
          const index = axis*4 + k;
          delta += Math.abs(a[index] - b[index]) * extent[axis];
          radius += Math.abs(a[index]) * extent[axis];
        }
      }
      if (!delta) continue;
      const depth = camera[3]*a[12] + camera[7]*a[13] + camera[11]*a[14] + camera[15];
      if (pixels * delta > .5 * (depth - radius - delta)) return false;
    }
  }
  return true;
}

// A play: shared geometry per shape, scenery sent once, and light per sample.
function staged(def) {
  const cache = new Map(), meshes = [], moving = [], jaws = [], bends = [], limits = [], boxes = new Map();
  def.objects.forEach((o, i) => {
    const key = `${o.shape}:${o.segments || 64}:${o.profile ? JSON.stringify(o.profile) : ''}`;
    const g = geometry(cache.has(key) ? { ...o, shape: 'mesh' } : o);
    if (cache.has(key)) g.of = cache.get(key); else cache.set(key, i);
    if (o.fixed) g.model = o.fixed.map(v => round(v, 1e5));
    else {
      moving.push(o);
      if (!boxes.has(key)) boxes.set(key, o.shape === 'anatomy' ? anatomyBounds[o.profile] : bounds((meshes[g.of] ?? g).positions));
      limits.push(boxes.get(key));
    }
    if (o.jaw) jaws.push([i, o.jaw]);
    if (o.bend) bends.push([i, o.bend]);
    meshes.push(g);
  });
  return { meshes, draw(p, time) {
    const view = def.plan.pose(time);
    def.labels?.(p, time, view.camera);
    const samples = def.plan.shutter(time).map((t, i) => {
      const v = def.plan.pose(t, i);
      return { camera: v.camera, eye: v.eye, models: moving.map(o => o.matrix(t).map(x => round(x))),
        jaws: jaws.map(([i, open]) => [i, round(open(t))]),
        bends: bends.map(([i, bend]) => [i, round(bend(t))]),
        glow: def.objects.map(o => round(typeof o.glow === 'function' ? o.glow(t) : o.glow || 0, 1e3)), light: def.light(t, v) };
    });
    // Preserve every requested sample for motion, animated lighting and focus.
    if (def.plan.adaptive && samples.length >= 4 && quietShutter(samples, limits, view.fov))
      return samples.slice(samples.length / 2 - 1, samples.length / 2 + 1);
    return samples;
  } };
}

export function world(sc, clock) {
  if (sc.world?.play) return staged(play(sc, clock));
  const def = sc.native === 'bells' ? bells(sc, clock) : sc.world;
  function timed(key) {
    const at = cueTime(sc, key.at);
    return { ...key, at: key.sync ? syncCue(clock, at, key.sync === 'beat' ? undefined : key.sync) : at };
  }
  const plan = direct(clock, def.camera.map(timed), def);
  for (const o of def.objects) {
    if (!o.keys) continue;
    o.keys = o.keys.map(timed);
    if (o.keys.some((key, i) => i && key.at <= o.keys[i - 1].at)) throw Error('Object keys must be strictly increasing');
  }
  const meshes = def.objects.map(geometry);
  function transform(o, t) {
    if (o.matrix) return o.matrix(t);
    const keys = o.keys || [], i = keys.findLastIndex(k => k.at <= t);
    const a = keys[i] || o, b = keys[i + 1];
    const at = a.at || 0, q = b ? smooth((t - at) / (b.at - at)) : 0;
    const value = (name, fallback) => (a[name] || o[name] || fallback).map((v, k) => v + ((b?.[name]?.[k] ?? v) - v) * q);
    return model(value('position', [0, 0, 0]), value('rotation', [0, 0, 0]), value('scale', [1, 1, 1]));
  }
  return { meshes, draw(p, time) {
    const { camera } = plan.pose(time);
    def.labels?.(p, time, camera);
    return plan.shutter(time).map((t, i) => {
      const { camera, eye } = plan.pose(t, i);
      return { camera, eye, models: def.objects.map(o => transform(o, t)), glow: def.objects.map(o => typeof o.glow === 'function' ? o.glow(t) : o.glow || 0) };
    });
  } };
}
