import { direct, multiply, syncCue } from './motion.js';
import { cueTime } from './direction.mjs';
import { play } from './native-play.mjs';
import { crag, loft, shell } from './solids.mjs';

const { cos, sin, PI } = Math;
const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
const materials = {
  metal: [1, .22, .2, 1, 0], steel: [1, .36, .1, 1, 0], lacquer: [0, .35, .8, 1, 0], enamel: [0, .3, .6, 1, 0],
  matte: [0, .7, 0, 1, 0], paper: [0, .85, 0, 1, 0], glass: [0, .03, 1, .09, 0], wood: [0, .44, .4, 1, 1],
  cloth: [0, .92, 0, 1, 0], felt: [0, .94, 0, 1, 0], skin: [0, .61, .025, 1, 0], stone: [0, .95, 0, 1, 0], wet: [0, .18, .9, 1, 0],
  flesh: [0, .5, .02, 1, 0], eye: [0, .3, 0, 1, 0], garment: [0, .86, 0, 1, 0], moulded: [0, .3, .3, 1, 0], plate: [1, .34, .1, 1, 0], leather: [0, .5, .12, 1, 0], strands: [0, .6, 0, 1, 0], coils: [0, .98, 0, 1, 0], enamelled: [0, .28, .35, 1, 0],
  grass: [0, .92, 0, 1, 0], turf: [0, .9, 0, 1, 0], green: [0, .86, 0, 1, 0], sand: [0, .95, 0, 1, 0], asphalt: [0, .82, 0, 1, 0], plaster: [0, .9, 0, 1, 0], concrete: [0, .84, 0, 1, 0], boards: [0, .5, .18, 1, 0], carpet: [0, .97, 0, 1, 0], tiles: [0, .3, .4, 1, 0],
  feather: [0, .8, 0, 1, 0], fur: [0, .85, 0, 1, 0]
};

export function model([x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [a, b, c] = [1, 1, 1]) {
  const m = [cos(rz), sin(rz), 0, 0, -sin(rz), cos(rz), 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const n = [cos(ry), 0, -sin(ry), 0, 0, 1, 0, 0, sin(ry), 0, cos(ry), 0, 0, 0, 0, 1];
  return multiply(multiply(m, n), [a, 0, 0, 0, 0, b * cos(rx), b * sin(rx), 0, 0, -c * sin(rx), c * cos(rx), 0, 0, 0, 0, 1]);
}

function geometry({ shape, profile, color, material = 'matte', positions = [], normals = [], segments = 64 }) {
  const [metalness, roughness, clearcoat, opacity, wood] = materials[material];
  const point = (v, n) => { positions.push(...v); normals.push(...n); };
  if (shape === 'figure') { /* people.rs builds it */ } else if (shape === 'shell') {
    ({ positions, normals } = shell(profile));
  } else if (shape === 'crag') {
    ({ positions, normals } = crag(profile));
  } else if (shape === 'blades') {
    // A tuft: curved blades leaning outwards, lit as part of the lawn they stand in.
    const { count = 9, spread = .16, lean = .35, wide = 1, up = .9 } = profile || {};
    for (let i = 0; i < count; i++) {
      const a = i * 2.399963, r = spread * Math.sqrt((i + .5) / count), w = (.006 + .003 * (i % 3)) * wide, h = .7 + .3 * ((i * 7) % 5) / 4, x = r * cos(a), z = r * sin(a), k = lean * (.5 + (i % 4) / 4), n = [Math.sqrt(1 - up * up) * cos(a), up, Math.sqrt(1 - up * up) * sin(a)];
      const at = (u, s) => [x + k * u * u * cos(a) * .2 - s * w * (1 - u) * sin(a), h * u, z + k * u * u * sin(a) * .2 + s * w * (1 - u) * cos(a)];
      for (const [u, s] of [[0, -1], [0, 1], [.55, -1], [.55, -1], [0, 1], [.55, 1], [.55, -1], [.55, 1], [1, 0]]) point(at(u, s), n);
    }
  } else if (shape === 'leaves') {
    // A spray of foliage: folded leaves at every angle, lit as part of the crown they grow on.
    const { count = 13, radius = .2, leaf = .06 } = profile || {}, r = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let i = 0; i < count; i++) {
      const y = 1 - 2 * (i + .5) / count, a = i * 2.399963, q = Math.sqrt(1 - y * y), out = [q * cos(a), y, q * sin(a)], at = out.map(v => v * radius * (.45 + .55 * r(i)));
      const along = norm([r(i + 20) - .5 + out[0], r(i + 40) - .75, r(i + 60) - .5 + out[2]]), side = norm(cross(along, norm([r(i + 80) - .5, 1, r(i + 90) - .5]))), up = cross(side, along);
      const n = norm([out[0] + up[0] * .4, out[1] + .9, out[2] + up[2] * .4]), l = leaf * (.75 + .5 * r(i + 7)), v = (u, s, h) => at.map((c, k) => c + along[k] * u * l * 2 + side[k] * s * l * .62 + up[k] * h * l);
      for (const s of [-1, 1]) for (const p of [v(0, 0, 0), v(.45, s, .16), v(.5, 0, 0), v(.5, 0, 0), v(.45, s, .16), v(1, 0, -.12)]) point(p, n);
    }
  } else if (shape === 'loft') {
    ({ positions, normals } = loft(profile.sections, profile));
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
  return { positions, normals, color: color.slice(1).match(/../g).map(n => parseInt(n, 16) / 255),
    metalness, roughness, clearcoat, opacity, wood, finish: FIGURE[material] ?? (material === 'fur' ? 6 :
      material === 'cloth' ? 1 : material === 'stone' ? 2 : 0) };
}

function project(m, [x, y, z]) {
  const v = i => x * m[i] + y * m[i + 4] + z * m[i + 8] + m[i + 12];
  return [960 * (1 + v(0) / v(3)), 540 * (1 - v(1) / v(3))];
}

const FIGURE = { flesh: 12, eye: 13, garment: 14, leather: 14, plate: 14, moulded: 14, strands: 15, coils: 15, enamelled: 16, grass: 20, sand: 21, asphalt: 22, plaster: 23, concrete: 24, boards: 25, carpet: 26, tiles: 27, turf: 28, green: 29 };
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

const settle = p => ({ root: p.root.map(x => round(x)), joints: p.joints.map(j => j.map(x => round(x))), hands: p.hands, gaze: p.gaze.map(x => round(x)), face: p.face });

function quietShutter(samples, limits, fov) {
  const first = samples[0], camera = first.camera, pixels = 540 / Math.tan(fov / 2);
  const light = JSON.stringify(first.light);
  for (let i = 1; i < samples.length; i++) {
    const s = samples[i];
    // A person moves on screen when any joint does; half a millimetre of travel is still.
    if (s.people.some((p, a) => p.joints.some((m, j) => m.some((v, k) => Math.abs(v - first.people[a].joints[j][k]) > (k > 11 ? .0006 : .002))) ||
        p.face.length !== first.people[a].face.length || p.face.some(([, w], k) => Math.abs(w - first.people[a].face[k][1]) > .04))) return false;
    if (first.probe.some(p => { const [x, y] = project(camera, p), [q, r] = project(s.camera, p); return Math.hypot(x - q, y - r) > .35; }) || JSON.stringify(s.light) !== light ||
        s.glow.some((v, k) => v !== first.glow[k])) return false;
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
export function staged(def) {
  // Crowds go first: the renderer addresses a crowd draw by an 11-bit object index.
  def.objects = [...def.objects.filter(o => o.crowd), ...def.objects.filter(o => !o.crowd)];
  const cache = new Map(), meshes = [], moving = [], limits = [], boxes = new Map(), crowds = [];
  def.objects.forEach((o, i) => {
    const key = `${o.shape}:${o.segments || 64}:${o.profile ? JSON.stringify(o.profile) : ''}`;
    const shared = cache.has(key) && !o.crowd && o.shape !== 'figure';
    const g = geometry(shared ? { ...o, shape: 'mesh' } : { ...o, positions: [], normals: [] });
    if (shared) g.of = cache.get(key); else if (!o.crowd && o.shape !== 'figure') cache.set(key, i);
    if (o.shape === 'figure') {
      for (const f of ['figure', 'picture', 'relief', 'cutout', 'dye']) if (o[f] != null) g[f] = o[f];
      // An extra comes after everybody who acts.
      if (o.extra != null) g.figure = { ...o.figure, who: (def.people || []).length + o.extra };
    }
    if (o.poses) g.poses = o.poses.map(m => m.map(v => round(v, 1e5)));
    // Real edges are never razor sharp: a box catches light along a rounded one.
    if (o.shape === 'box' && !o.crowd && !o.glow && !FIGURE[o.material]) {
      const m = o.matrix(0), least = Math.min(...[0, 4, 8].map(i => Math.hypot(m[i], m[i + 1], m[i + 2])));
      if (least > .008) g.bevel = round(Math.min(.02, least * .14));
    }
    if (o.size) {
      for (let v = 0; v < g.positions.length; v += 3) {
        const n = [0, 1, 2].map(k => g.normals[v + k] / o.size[k]), l = Math.hypot(...n) || 1;
        for (let k = 0; k < 3; k++) { g.positions[v + k] *= o.size[k]; g.normals[v + k] = n[k] / l; }
      }
    }
    if (o.local) {
      // A swarm kit part: rotate (x then y then z) and move it within the member's own space.
      const [ax, ay, az] = o.local.rot || [0, 0, 0], [cx, sx, cy, sy, cz, sz] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay), Math.cos(az), Math.sin(az)];
      const turn = ([x, y, z]) => { [y, z] = [y * cx - z * sx, y * sx + z * cx]; [x, z] = [x * cy + z * sy, -x * sy + z * cy]; [x, y] = [x * cz - y * sz, x * sz + y * cz]; return [x, y, z]; };
      for (let v = 0; v < g.positions.length; v += 3) {
        const p = turn(g.positions.slice(v, v + 3)), n = turn(g.normals.slice(v, v + 3));
        for (let k = 0; k < 3; k++) { g.positions[v + k] = p[k] + o.local.at[k]; g.normals[v + k] = n[k]; }
      }
    }
    if (o.fixed) g.model = o.fixed.map(v => round(v, 1e5));
    else {
      moving.push(o);
      if (!boxes.has(key)) boxes.set(key, bounds((meshes[g.of] ?? g).positions));
      limits.push(boxes.get(key));
    }
    if (o.opacity != null) g.opacity = o.opacity;
    if (o.ghost) g.ghost = true;
    if (o.crowd) {
      g.crowd = o.crowd;
      if (o.figure === 'head') g.finish = 7;
      crowds.push([i, o]);
    }
    // Tenth-millimetre positions: full doubles would triple the size of the stream.
    g.positions = g.positions.map(v => round(v)); g.normals = g.normals.map(v => round(v, 1e3));
    meshes.push(g);
  });
  const people = def.people || [], extras = (def.extras || []).map(e => ({ ...e, poses: e.poses.map(settle) }));
  return { meshes, cast: people.length || extras.length ? { actors: people.map(({ pose, ...a }) => a), extras, rig: def.rig } : null, draw(p, time) {
    const view = def.plan.pose(time);
    def.labels?.(p, time, view.camera);
    const samples = def.plan.shutter(time).map((t, i) => {
      const v = def.plan.pose(t, i);
      return { camera: v.camera, eye: v.eye, probe: v.probe, models: moving.map(o => o.matrix(t).map(x => round(x))),
        people: people.map(a => settle(a.pose(t))),
        crowds: crowds.map(([i, o]) => [i, round(t), round(o.shown ? o.shown(t) : o.crowd.count, 1e2), round(o.bob ? o.bob(t) : o.crowd.bob)]),
        glow: def.objects.map(o => round(typeof o.glow === 'function' ? o.glow(t) : o.glow || 0, 1e3)), light: def.light(t, v) };
    });
    // Preserve every requested sample for motion, animated lighting and focus.
    if (def.plan.adaptive && samples.length >= 4 && quietShutter(samples, limits, view.fov)) samples.splice(0, samples.length, ...samples.slice(samples.length / 2 - 1, samples.length / 2 + 1));
    for (const s of samples) delete s.probe;
    return samples;
  } };
}

export function world(sc, clock) {
  if (sc.world?.play) return staged(play(sc, clock));
  const def = sc.world;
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
