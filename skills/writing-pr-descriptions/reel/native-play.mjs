// Cinematic plays: a set, a cast, timed actions, a shot list with real lenses, and film titles.
// Everything is a pure function of scene time, so the film seeks frame by frame.
import { cueTime } from './direction.mjs';
import { builder, character, dress, M, PROPS } from './native-cast.mjs';
import { SETS, STYLES, moodLight } from './native-sets.mjs';
import { multiply } from './motion.js';

const { sin, cos, atan2, hypot, PI, max, min, abs, sqrt, floor, exp, tan } = Math;
const clamp = (x, a = 0, b = 1) => max(a, min(b, x));
const smooth = u => { u = clamp(u); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;
const mixv = (a, b, u) => a.map((v, i) => lerp(v, b[i], u));
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const scale = (a, k) => a.map(v => v * k);
const norm = a => { const l = hypot(...a) || 1; return a.map(v => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const wrap = a => ((a + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI;
const turnTo = (a, b, u) => a + wrap(b - a) * u;
const rad = d => d * PI / 180;
const hash = (s, k = 0) => { let h = 2166136261 ^ k; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };
const EASE = {
  linear: u => clamp(u), smooth, snap: u => 1 - (1 - clamp(u)) ** 4,
  back: u => { u = clamp(u); const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; },
  bounce: u => { u = clamp(u); const n = 7.5625, d = 2.75;
    return u < 1 / d ? n * u * u : u < 2 / d ? n * (u -= 1.5 / d) * u + .75 : u < 2.5 / d ? n * (u -= 2.25 / d) * u + .9375 : n * (u -= 2.625 / d) * u + .984375; },
  in: u => clamp(u) ** 3,
  // Mostly constant speed, with short accelerations at each end: how a walk or a dolly reads.
  stride: u => { u = clamp(u); const a = .15; return u < a ? u * u / (2 * a * (1 - a)) : u > 1 - a ? 1 - (1 - u) ** 2 / (2 * a * (1 - a)) : (u - a / 2) / (1 - a); }
};

export const MOVES = { walk: 1.35, run: 3.8, waddle: .75, hop: 1.6, slide: 2.4, fly: 3, drive: 5, move: 2, march: 1.5, sneak: .7, stride: 1.9, roll: 2 };
const GAIT = { walk: [1.7, .5], run: [2.9, .95], waddle: [2.6, .3], hop: [2.2, .2], march: [1.9, .75], sneak: [1.2, .35], stride: [1.6, .7] };
export const SIZES = { 'extreme-wide': [9, .45, 18], wide: [4.2, .5, 24], full: [1.3, .52, 35], medium: [.66, .72, 50], 'medium-close': [.44, .8, 65], close: [.28, .88, 85], 'extreme-close': [.11, .9, 100], insert: [1.7, .5, 65] };
const ANGLES = { eye: [.06, 0], low: [-.26, 0], worm: [-.5, 0], high: [.48, 0], top: [1.3, 0], dutch: [.06, .2], 'dutch-low': [-.24, -.2], overhead: [1.5, 0] };
const LIGHT_KEYS = ['key', 'key_color', 'rim', 'rim_color', 'ground', 'above', 'zenith', 'horizon', 'fog', 'sun', 'stars', 'studio', 'sky_reflect', 'exposure',
  'bloom', 'warmth', 'contrast', 'saturation', 'vignette', 'grain', 'outline', 'cel', 'palette', 'paper', 'ink', 'shade', 'mid', 'highlight',
  'tilt', 'scanlines', 'ruled', 'halftone', 'misregister'];

export function play(sc, clock) {
  const P = sc.world.play;
  const cue = (c, fallback) => c == null ? fallback : cueTime(sc, c);
  const duration = clock.duration;
  const b = builder();
  const setSpec = typeof P.set === 'string' ? { kind: P.set } : (P.set || { kind: 'stage' });
  if (!SETS[setSpec.kind]) throw Error(`Unknown set "${setSpec.kind}"; use ${Object.keys(SETS).join(', ')}`);
  const set = SETS[setSpec.kind](b, setSpec);
  const aspect = P.aspect ?? set.aspect ?? 2.39;
  const bars = clamp((1 - (16 / 9) / aspect) / 2, 0, .3);
  const fps = clock.fps || 30, samples = P.samples ?? 4;
  // The play takes the reel's look unless it names its own style.
  const styleName = P.style ?? clock.look ?? 'studio';
  if (!STYLES[styleName]) throw Error(`play.style: unknown "${styleName}"; use ${Object.keys(STYLES).join(', ')}`);
  const { aperture: apertureScale = 1, ...style } = STYLES[styleName];
  if (![1, 2, 4, 8].includes(samples)) throw Error('play.samples must be 1, 2, 4 or 8');

  // ---------- entities ----------
  const entities = new Map(), groups = new Map();
  function layout(g, n) {
    const [cx, cz] = g.at || [0, 0], spread = g.spread ?? 2, r = () => hash(g.id, out.length * 7 + 3) - .5, out = [];
    const L = g.layout || 'scatter';
    for (let i = 0; i < n; i++) {
      if (L === 'line') out.push([cx + (i - (n - 1) / 2) * spread, 0, cz]);
      else if (L === 'column') out.push([cx, 0, cz - i * spread]);
      else if (L === 'grid') { const cols = g.cols || Math.ceil(sqrt(n)); out.push([cx + (i % cols - (cols - 1) / 2) * spread, 0, cz + (floor(i / cols) - (Math.ceil(n / cols) - 1) / 2) * spread]); }
      else if (L === 'ring') out.push([cx + spread * sin(i * 2 * PI / n), 0, cz + spread * cos(i * 2 * PI / n)]);
      else if (L === 'pile') {
        // Fill square layers bottom-up, each one smaller: a heap that grows as items arrive.
        const base = g.base || Math.ceil(sqrt(n / 2.2)), size = g.item || .5;
        let left = i, layer = 0, side = base;
        while (left >= side * side && side > 1) { left -= side * side; layer++; side--; }
        out.push([cx + (left % side - (side - 1) / 2) * size + r() * .08, layer * size * .8, cz + (floor(left / side) - (side - 1) / 2) * size + r() * .08]);
      } else if (L === 'herd') { const a = i * 2.39996, d = spread * sqrt(i + .5) * .6; out.push([cx + d * cos(a) + r() * .3, 0, cz + d * sin(a) * .6]); }
      else { const a = hash(g.id, i) * 2 * PI, d = spread * sqrt(hash(g.id, i + 99)); out.push([cx + d * cos(a), 0, cz + d * sin(a)]); }
    }
    return out;
  }
  function declare(spec, isActor) {
    const count = spec.count || 0;
    if (count) {
      const spots = layout(spec, count), ids = [];
      spots.forEach((p, i) => {
        const id = `${spec.id}-${i}`;
        ids.push(id);
        const appear = spec.appear;
        let at = null;
        if (appear) {
          const a = cue(appear.at, 0), z = cue(appear.until, a + 2);
          const k = (i + 1) / count;
          const f = appear.curve === 'exponential' ? Math.log1p(k * 63) / Math.log(64) : appear.curve === 'linear' ? k : smooth(k);
          at = a + (z - a) * f - (z - a) / count;
        }
        entities.set(id, { id, isActor, group: spec.id, spec: { ...spec, id, face: (spec.face ?? 0) + (spec.jitter ?? (isActor ? 25 : 40)) * (hash(id, 5) - .5) * 2, at: [p[0], p[1], p[2]] }, appearAt: at, appearMode: appear?.mode || (isActor ? 'pop' : 'drop'), actions: [] });
      });
      groups.set(spec.id, ids);
      return;
    }
    entities.set(spec.id, { id: spec.id, isActor, spec, actions: [] });
  }
  for (const c of P.cast || []) declare(c, true);
  for (const p of P.props || []) declare(p, false);

  // Actions: a group action spreads over its members, staggered.
  const lights = [];
  for (const a of P.action || []) {
    const who = Array.isArray(a.who) ? a.who : [a.who];
    for (const w of who) {
      if (w === 'lights' || w === 'sun') { lights.push({ ...a, at: cue(a.at, 0) }); continue; }
      const ids = groups.get(w) || [w];
      ids.forEach((id, i) => {
        const e = entities.get(id);
        if (!e) throw Error(`play.action: unknown cast or prop "${w}"`);
        e.actions.push({ ...a, who: id, at: cue(a.at, 0) + (a.stagger || 0) * (a.order === 'random' ? hash(id, 4) * ids.length : i), until: a.until == null ? undefined : cue(a.until) });
      });
    }
  }
  for (const e of entities.values()) e.actions.sort((x, y) => x.at - y.at);

  // ---------- state over time ----------
  let cameraEye = () => [0, 1.6, 12];
  const guard = new Set();
  function resolve(target, t, from) {
    if (target === 'camera') return guard.has('camera') ? null : (guard.add('camera'), (() => { try { return cameraEye(t); } finally { guard.delete('camera'); } })());
    if (Array.isArray(target)) return target.length === 2 ? [target[0], 1.5, target[1]] : target;
    if (groups.has(target)) {
      const ms = groups.get(target).map(id => entities.get(id));
      const c = scale(ms.map(m => positionAt(m, t)).reduce(add, [0, 0, 0]), 1 / ms.length);
      return add(c, [0, ms[0].height * .6, 0]);
    }
    const e = entities.get(target);
    if (!e) throw Error(`play: unknown target "${target}"`);
    if (guard.has(e.id)) return null;
    guard.add(e.id);
    try { const s = state(e, t); return add(s.pos, [0, e.height * .88, 0]); } finally { guard.delete(e.id); }
  }
  const angleTo = (from, to) => atan2(to[0] - from[0], to[2] - from[2]);

  function compile(e) {
    const s = e.spec, start = s.at ? (s.at.length === 3 ? s.at.slice() : [s.at[0], 0, s.at[1]]) : [0, 0, 0];
    let pos = start, face = rad(s.face || 0);
    e.start = start; e.face0 = face;
    e.segs = []; e.turns = []; e.keys = { scale: [], y: [], fall: [], roll: [], hinge: [], glow: [], power: [], sit: [], spin: [], squash: [] }; e.gestures = []; e.looks = [];
    const key = (ch, at, to, dur, ease = 'smooth') => e.keys[ch].push({ at, to, dur, ease });
    if (e.appearAt != null) {
      key('scale', -1, 0, 0);
      if (e.appearMode === 'drop') { key('scale', e.appearAt, 1, 0, 'linear'); key('y', -1, 7, 0); key('y', e.appearAt, 0, .7, 'bounce'); }
      else key('scale', e.appearAt, 1, .35, 'back');
    }
    if (s.hidden) key('scale', -1, 0, 0);
    for (const a of e.actions) {
      const d = a.do;
      if (d in MOVES) {
        const to = a.to ? (a.to.length === 3 ? a.to : [a.to[0], pos[1], a.to[1]]) : add(pos, a.by ? (a.by.length === 3 ? a.by : [a.by[0], 0, a.by[1]]) : [0, 0, 0]);
        const length = hypot(to[0] - pos[0], to[1] - pos[1], to[2] - pos[2]);
        const dur = a.for ?? max(.35, length / (a.speed || MOVES[d]));
        const heading = hypot(to[0] - pos[0], to[2] - pos[2]) > .05 ? atan2(to[0] - pos[0], to[2] - pos[2]) : null;
        e.segs.push({ t0: a.at, t1: a.at + dur, from: pos, to, kind: d, backwards: a.backwards, ease: a.ease });
        if (heading != null && !a.backwards && !a.strafe) e.turns.push({ at: a.at, dur: .3, face: heading });
        if (a.face != null) e.turns.push({ at: a.at + dur, dur: .4, face: typeof a.face === 'number' ? rad(a.face) : a.face });
        pos = to;
      } else if (d === 'turn') e.turns.push({ at: a.at, dur: a.for ?? .45, face: typeof a.face === 'number' ? rad(a.face) : a.face ?? a.target });
      else if (d === 'look') e.looks.push({ at: a.at, target: a.target ?? 'camera', until: a.until });
      else if (d === 'glance' || d === 'double-take') {
        const dur = a.for ?? (d === 'glance' ? 1.1 : 1.6);
        if (d === 'double-take') { e.looks.push({ at: a.at, target: a.target ?? 'camera', fast: true }); e.looks.push({ at: a.at + .32, target: null, fast: true }); e.looks.push({ at: a.at + .75, target: a.target ?? 'camera', fast: true }); e.looks.push({ at: a.at + dur, target: null }); }
        else { e.looks.push({ at: a.at, target: a.target ?? 'camera' }); e.looks.push({ at: a.at + dur, target: null }); }
      }
      else if (d === 'open') key('hinge', a.at, a.to ?? 1, a.for ?? .9);
      else if (d === 'close') key('hinge', a.at, 0, a.for ?? .5);
      else if (d === 'pop' || d === 'show') key('scale', a.at, a.to ?? 1, d === 'pop' ? a.for ?? .35 : 0, d === 'pop' ? 'back' : 'linear');
      else if (d === 'vanish' || d === 'hide') key('scale', a.at, 0, d === 'vanish' ? a.for ?? .3 : 0, 'snap');
      else if (d === 'grow' || d === 'shrink') key('scale', a.at, a.to ?? (d === 'grow' ? 2 : .5), a.for ?? .8, a.ease || 'back');
      else if (d === 'drop') { if (!e.keys.scale.length) { key('scale', -1, 0, 0); key('scale', a.at, 1, 0, 'linear'); } key('y', a.at - 1e-3, a.from ?? 6, 0, 'linear'); key('y', a.at, a.to ?? 0, a.for ?? .75, 'bounce'); }
      else if (d === 'rise' || d === 'sink') key('y', a.at, a.to ?? (d === 'rise' ? 1 : 0), a.for ?? 1.2, a.ease || 'smooth');
      else if (d === 'launch') { key('y', a.at, a.to ?? 60, a.for ?? 3.5, 'in'); key('power', a.at - .6, 1, .4); }
      else if (d === 'fall' || d === 'topple') key(a.dir === 'side' ? 'roll' : 'fall', a.at, a.dir === 'back' ? -PI / 2 : PI / 2, a.for ?? .55, 'bounce');
      else if (d === 'get-up') { key('fall', a.at, 0, a.for ?? .8); key('roll', a.at, 0, a.for ?? .8); }
      else if (d === 'sit') key('sit', a.at, 1, a.for ?? .5);
      else if (d === 'stand') key('sit', a.at, 0, a.for ?? .5);
      else if (d === 'glow') key('glow', a.at, a.to ?? 2, a.for ?? .5);
      else if (d === 'ignite' || d === 'on') key('power', a.at, a.to ?? 1, a.for ?? .3);
      else if (d === 'off') key('power', a.at, 0, a.for ?? .2);
      else if (d === 'spin') key('spin', a.at, (e.keys.spin.at(-1)?.to || 0) + 2 * PI * (a.turns ?? 1), a.for ?? 1, a.ease || 'smooth');
      else if (d === 'flatten') key('squash', a.at, a.to ?? .15, a.for ?? .12, 'snap');
      else if (d === 'restore') key('squash', a.at, 1, a.for ?? .4, 'back');
      else if (GESTURES[d]) e.gestures.push({ ...a, end: a.until ?? (a.hold ? Infinity : a.at + (a.for ?? GESTURES[d].dur)) });
      else throw Error(`play.action: unknown "do": "${d}"`);
    }
    // A held gesture lasts until this entity's next gesture.
    e.gestures.forEach((g, i) => { if (g.end === Infinity) g.end = e.gestures[i + 1]?.at ?? Infinity; });
    for (const ch of Object.keys(e.keys)) e.keys[ch].sort((x, y) => x.at - y.at);
  }
  function keyed(list, t, initial) {
    let v = initial;
    for (const k of list) {
      if (k.at > t) break;
      v = k.dur ? lerp(v, k.to, EASE[k.ease] ? EASE[k.ease]((t - k.at) / k.dur) : smooth((t - k.at) / k.dur)) : k.to;
    }
    return v;
  }
  function facing(e, t) {
    let f = e.face0;
    for (const k of e.turns) {
      if (k.at > t) break;
      let target = k.face;
      if (typeof target !== 'number') {
        const p = resolve(target, k.at, e);
        if (!p) continue;
        target = angleTo(positionAt(e, k.at), p);
      }
      f = turnTo(f, target, smooth((t - k.at) / k.dur));
    }
    return f;
  }
  function positionAt(e, t) {
    let p = e.start;
    for (const s of e.segs) {
      if (s.t0 > t) break;
      const u = (EASE[s.ease] || EASE.stride)((t - s.t0) / (s.t1 - s.t0));
      p = mixv(s.from, s.to, u);
    }
    return p;
  }
  const memo = new Map();
  function state(e, t) {
    const cached = memo.get(e.id);
    if (cached && cached.t === t) return cached.s;
    const s = { pos: positionAt(e, t), face: facing(e, t), bob: 0, crouch: 0, lean: 0, twist: 0, sway: 0, head: [0, 0, 0], armL: [0, .08, 0], armR: [0, .08, 0],
      legL: 0, legR: 0, kneeL: 0, kneeR: 0, mouth: 0, blink: 0, pupil: [0, 0], squash: keyed(e.keys.squash, t, 1), scale: keyed(e.keys.scale, t, 1),
      fall: keyed(e.keys.fall, t, 0), roll: keyed(e.keys.roll, t, 0), hinge: keyed(e.keys.hinge, t, 0), glow: keyed(e.keys.glow, t, 0),
      power: keyed(e.keys.power, t, e.spec.power ?? 0), spin: keyed(e.keys.spin, t, 0), jitter: [0, 0, 0] };
    s.pos = add(s.pos, [0, keyed(e.keys.y, t, 0), 0]);
    // Gait.
    const seg = e.segs.find(x => t >= x.t0 && t < x.t1);
    if (seg && GAIT[seg.kind]) {
      const [freq, amp] = GAIT[seg.kind];
      const ramp = smooth((t - seg.t0) / .2) * smooth((seg.t1 - t) / .2);
      const ph = (t - seg.t0) * freq * 2 * PI * (e.spec.pace || 1);
      const swing = amp * ramp * sin(ph) * (seg.backwards ? -1 : 1);
      s.legL = swing; s.legR = -swing;
      s.kneeL = .6 * ramp * max(0, -sin(ph)) * amp; s.kneeR = .6 * ramp * max(0, sin(ph)) * amp;
      s.armL = [-swing * .8, .1, 0]; s.armR = [swing * .8, .1, 0];
      s.bob = abs(sin(ph)) * .045 * ramp * amp * 2 - .02 * ramp;
      if (seg.kind === 'run') s.lean += .22 * ramp;
      if (seg.kind === 'waddle') s.sway = .12 * ramp * sin(ph);
      if (seg.kind === 'sneak') { s.crouch = .18 * ramp; s.lean += .3 * ramp; }
      if (seg.kind === 'march') { s.armL = [-swing * 1.5, .1, 0]; s.armR = [swing * 1.5, .1, 0]; }
      if (seg.kind === 'hop') { s.pos[1] += abs(sin(ph)) * .35 * ramp; s.squash *= 1 + .15 * cos(2 * ph) * ramp; }
    } else if (seg && seg.kind === 'fly') s.pos[1] += .06 * sin(t * 4);
    // Sitting.
    const sit = keyed(e.keys.sit, t, e.spec.sitting ? 1 : 0);
    if (sit) { s.crouch += .42 * sit; s.legL += 1.45 * sit; s.legR += 1.45 * sit; s.kneeL -= 1.45 * sit; s.kneeR -= 1.45 * sit; }
    // Idle life: breathing, blinks.
    if (e.isActor) {
      s.bob += .006 * sin(t * 2.1 + hash(e.id) * 6);
      const period = 2.6 + 1.8 * hash(e.id, 2), phase = (t + hash(e.id, 3) * period) % period;
      s.blink = phase < .13 ? sin(phase / .13 * PI) : 0;
    }
    for (const g of e.gestures) {
      if (t < g.at || t > g.end + .4) continue;
      const env = smooth((t - g.at) / (GESTURES[g.do].attack ?? .22)) * (g.end === Infinity ? 1 : smooth((g.end + .35 - t) / .35));
      GESTURES[g.do].pose(s, t - g.at, env, g, e);
    }
    // Speech: open the mouth on each spoken word of this actor's lines.
    for (const l of sc.lines || []) {
      if (l.who !== e.id || t < l.start - sc.vstart - .05 || t > l.start - sc.vstart + l.len) continue;
      const w = l.words?.find(w => t >= w.start - sc.vstart && t < w.end - sc.vstart);
      if (w) { const syl = max(1, Math.round(w.w.length / 3)), u = (t - w.start + sc.vstart) / max(.06, (w.end - w.start) / syl); s.mouth = .25 + .75 * abs(sin(u * PI)); }
      s.head[0] += .05 * sin(t * 2.3); s.head[1] += .03 * sin(t * 5.1);
    }
    // Looking: the head turns within its range; the eyes take the rest.
    const lk = e.looks.filter(x => x.at <= t);
    if (lk.length) {
      const now = lk.at(-1), prev = lk.at(-2);
      const aim = x => {
        if (!x || x.target == null) return [0, 0];
        const p = resolve(x.target, t, e);
        if (!p) return [0, 0];
        const eye = add(s.pos, [0, e.height * .9, 0]), d = sub(p, eye);
        return [wrap(atan2(d[0], d[2]) - s.face), -atan2(d[1], hypot(d[0], d[2]))];
      };
      const u = smooth((t - now.at) / (now.fast ? .12 : .32));
      const [y0, p0] = aim(prev), [y1, p1] = aim(now);
      const yaw = lerp(y0, y1, u), pitch = lerp(p0, p1, u);
      s.head[0] += clamp(yaw, -1.25, 1.25); s.head[1] += clamp(pitch, -.55, .55);
      s.pupil = [clamp((yaw - clamp(yaw, -1.25, 1.25)) * 2, -1, 1), clamp(-(pitch - clamp(pitch, -.55, .55)) * 2, -1, 1)];
    }
    memo.set(e.id, { t, s });
    return s;
  }

  // ---------- build ----------
  for (const e of entities.values()) {
    compile(e);
    const st = t => state(e, t);
    const root = b.node(null, t => {
      const s = st(t), k = s.scale * (e.spec.scale ?? 1), q = s.squash;
      return M(add(s.pos, s.jitter), [s.fall, s.face + s.spin, s.roll], [k / sqrt(q), k * q, k / sqrt(q)]);
    });
    const before = b.objects.length;
    if (e.isActor) {
      const k = dress(e.spec);
      e.height = character(b, root, k, t => st(t)) ;
    } else {
      const kind = e.spec.kind;
      if (!PROPS[kind]) throw Error(`Unknown prop "${kind}"; use ${Object.keys(PROPS).join(', ')}`);
      e.height = PROPS[kind](b, root, { ...e.spec, id: e.id, hinge: t => st(t).hinge, spin: t => st(t).spin, flame: t => st(t).power, on: t => st(t).power || (e.spec.power == null ? 1 : 0), time: t => t * (e.spec.rate ?? 1) });
    }
    e.height *= e.spec.scale ?? 1;
    for (const o of b.objects.slice(before)) {
      const base = o.glow;
      o.glow = t => (typeof base === 'function' ? base(t) : base) + st(t).glow;
    }
  }

  // ---------- camera ----------
  const shots = (P.shots || [{ at: 0, on: [0, 1, 0], size: 'wide' }]).map((s, i) => ({ ...s, t0: cue(s.at, 0), i }));
  if (shots[0].t0 > 1e-6) shots.unshift({ ...shots[0], t0: 0, i: -1 });
  shots.forEach((s, i) => {
    s.t1 = shots[i + 1]?.t0 ?? duration;
    if (i && !(s.t0 > shots[i - 1].t0)) throw Error('play.shots must start at increasing times');
  });
  function subject(on, t) {
    if (Array.isArray(on) && typeof on[0] === 'number') return { point: on.length === 2 ? [on[0], 1, on[1]] : on, height: 1.7, face: 0, span: 0 };
    const ids = (Array.isArray(on) ? on : [on]).flatMap(id => groups.get(id) || [id]);
    const list = ids.map(id => { const e = entities.get(id); if (!e) throw Error(`play.shots: unknown subject "${id}"`); return e; });
    // Group members frame on where they stand, not where a drop or a pop has them right now.
    const ps = list.map(e => e.group ? positionAt(e, t) : state(e, t).pos);
    const c = scale(ps.reduce(add, [0, 0, 0]), 1 / ps.length);
    const height = max(...list.map(e => e.height)) || 1.7;
    let span = 0, face = state(list[0], t).face;
    for (const p of ps) span = max(span, hypot(p[0] - c[0], p[2] - c[2]) * 2);
    if (list.length > 1 && !groups.has(Array.isArray(on) ? on[0] : on)) {
      // A two-shot looks across the line between them, from the side the first one faces.
      const d = sub(ps.at(-1), ps[0]);
      const across = atan2(d[0], d[2]) - PI / 2;
      face = abs(wrap(across - face)) <= PI / 2 ? across : across + PI;
    }
    return { point: c, height, face, span, single: list.length === 1 ? list[0] : null };
  }
  function shotPose(s, t) {
    const u = clamp((t - s.t0) / max(1e-6, s.t1 - s.t0));
    const live = ['track', 'pan', 'follow'].includes(s.move) || s.follow;
    const at = live ? t : s.t0 + 1e-4;
    const subj = subject(s.on ?? [0, 1, 0], at), anchor = subject(s.on ?? [0, 1, 0], s.t0 + 1e-4);
    const [frac, aim, defLens] = SIZES[s.size || 'medium'] || SIZES.medium;
    let lens = s.lens ?? defLens;
    const ease = s.ease ? EASE[s.ease] || smooth : EASE.linear, m = ease(u), k = s.amount ?? 1;
    if (s.move === 'snap-zoom') lens *= 1 + (s.zoom ?? 1.4) * EASE.snap((t - s.t0 - (s.zoomAt ?? .4) * (s.t1 - s.t0)) / .22);
    if (s.move === 'zoom-in') lens *= 1 + .6 * k * m;
    let fov = 2 * Math.atan(10.125 / lens);
    let shown = (s.frame ?? subj.height * frac);
    if (subj.span) shown = max(shown, subj.span * 1.25 / (16 / 9));
    let d = s.distance ?? shown / (2 * tan(fov / 2) * (1 - 2 * bars));
    const [pitch0, roll0] = ANGLES[s.angle || 'eye'] || ANGLES.eye;
    let yaw = anchor.face + rad(s.side ?? 0), pitch = s.pitch != null ? rad(s.pitch) : pitch0, roll = rad(s.roll ?? 0) + roll0;
    // Headroom: the top of the subject sits just under the top of frame, unless the shot is wide.
    const aimAt = s.aimY != null ? s.aimY * subj.height : max(subj.height * .45, subj.height * 1.05 - shown * .45);
    let target = add(subj.point, [0, aimAt, 0]);
    if (s.move === 'push') d *= 1 - .22 * k * m;
    if (s.move === 'pull') d *= 1 + .45 * k * m;
    if (s.move === 'orbit') yaw += .55 * k * m;
    if (s.move === 'crane-up' || s.move === 'reveal') { pitch += .4 * k * m; target[1] += .25 * subj.height * m; }
    if (s.move === 'reveal') d *= 1 + 1.1 * k * m;
    if (s.move === 'crane-down') pitch += .4 * k * (1 - m);
    if (s.move === 'tilt-up') target[1] += subj.height * (m - .5) * k;
    if (s.move === 'dolly-zoom') { const d0 = d; d *= 1 + 1.3 * k * m; fov = 2 * Math.atan(tan(fov / 2) * d0 / d); }
    const back = [sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)];
    let eye = add(target, scale(back, d));
    if (s.move === 'pan') {
      const fixed = add(add(anchor.point, [0, aimAt, 0]), scale(back, d));
      eye = fixed;
    }
    if (s.from) eye = s.from.length === 2 ? [s.from[0], 1.6, s.from[1]] : s.from.slice();
    if (s.ots) {
      // Over the shoulder: behind the near actor's shoulder, looking at the subject.
      const near = entities.get(s.ots), np = state(near, at).pos;
      const dir = norm(sub(target, add(np, [0, near.height * .9, 0])));
      const side = norm(cross([0, 1, 0], dir));
      eye = add(add(np, [0, near.height * .93, 0]), add(scale(dir, -.85), scale(side, (s.shoulder ?? 1) * .45)));
      d = hypot(...sub(target, eye));
    }
    if (s.pov) {
      const who = entities.get(s.pov), sp = state(who, at);
      eye = add(sp.pos, [sin(sp.face) * .25, who.height * .9, cos(sp.face) * .25]);
      d = hypot(...sub(target, eye));
    }
    if (s.move === 'drift' || s.move === 'truck') { const side = norm(cross([0, 1, 0], back)); const off = scale(side, (m - .5) * 1.2 * k * max(1, d * .15)); eye = add(eye, off); target = add(target, off); }
    if (s.move === 'rise') { eye[1] += 1.6 * k * m; target[1] += .8 * k * m; }
    // Composition: put the subject on a third.
    if (s.place === 'left' || s.place === 'right') {
      const side = norm(cross([0, 1, 0], norm(sub(eye, target))));
      const w = 2 * d * tan(fov / 2) * 16 / 9;
      const off = scale(side, (s.place === 'left' ? 1 : -1) * w / 6);
      target = add(target, off);
      if (!s.from && !s.ots && !s.pov) eye = add(eye, off);
    }
    // Operator's hand: slow unrelated sines, scaled by the shot's lens.
    const hand = s.hand ?? P.hand ?? 0;
    const shakeAt = s.shake === true ? s.t0 : s.shake != null ? cue(s.shake) : null;
    const shake = shakeAt != null && t >= shakeAt ? exp(-5 * (t - shakeAt)) : 0;
    const wob = (f, ph) => sin(t * f + ph + s.i * 1.7);
    const jitter = hand * .5 + shake * 3;
    let look = norm(sub(target, eye));
    const side = norm(cross([0, 1, 0], look.map(v => -v)));
    const upv = cross(look.map(v => -v), side);
    const amt = jitter * d * .006 * (lens / 35) ** .3;
    target = add(target, add(scale(side, amt * (wob(1.1, 0) + .5 * wob(2.7, 2) + (shake ? 2 * wob(31, 1) : 0))), scale(upv, amt * (wob(1.6, 4) + .4 * wob(3.9, 1) + (shake ? 2 * wob(27, 5) : 0)))));
    roll += hand * .004 * wob(.9, 3);
    if (s.move === 'whip') {
      const w = EASE.in((t - (s.t1 - .3)) / .3);
      if (w > 0) { const side2 = norm(cross([0, 1, 0], norm(sub(eye, target)))); target = add(target, scale(side2, -w * d * 1.4)); }
    }
    if (eye[1] < .12 && !P.space) eye[1] = .12;
    let focusAt = s.focus ? resolve(s.focus, t) || target : (subj.single ? add(subj.point, [0, aimAt, 0]) : target);
    if (s.rack) {
      const r = cue(s.rack.at, s.t0), other = resolve(s.rack.to, t);
      const da = hypot(...sub(focusAt, eye)), db = hypot(...sub(other, eye));
      const v = smooth((t - r) / (s.rack.for ?? .7));
      focusAt = null;
      return { eye, target, fov, roll, focus: 1 / lerp(1 / da, 1 / db, v), aperture: s.aperture ?? apertureFor(s), subj };
    }
    return { eye, target, fov, roll, focus: hypot(...sub(focusAt, eye)), aperture: s.aperture ?? apertureFor(s), subj };
  }
  const apertureFor = s => apertureScale * (({ 'extreme-close': .02, close: .03, 'medium-close': .03, medium: .028, full: .022, wide: .012, 'extreme-wide': .006, insert: .025 })[s.size || 'medium'] ?? .025);
  const shotAt = t => { let i = 0; while (i + 1 < shots.length && shots[i + 1].t0 <= t) i++; return i; };
  function rawPose(t) {
    const i = shotAt(t), s = shots[i];
    const pose = shotPose(s, t);
    if (s.cut === false && i > 0) {
      const prev = shotPose(shots[i - 1], s.t0 - 1e-4), u = smooth((t - s.t0) / (s.blend ?? (s.t1 - s.t0)));
      return { ...pose, eye: mixv(prev.eye, pose.eye, u), target: mixv(prev.target, pose.target, u), fov: lerp(prev.fov, pose.fov, u), roll: lerp(prev.roll, pose.roll, u), focus: lerp(prev.focus, pose.focus, u) };
    }
    return pose;
  }
  cameraEye = t => rawPose(t).eye;
  function pose(t, index = -1) {
    const r = rawPose(t), near = .08, far = 400, aspectRatio = 16 / 9;
    const back = norm(sub(r.eye, r.target));
    let h = cross([0, 1, 0], back);
    h = hypot(...h) < 1e-4 ? [1, 0, 0] : norm(h);
    const v = cross(back, h);
    const right = add(scale(h, cos(r.roll)), scale(v, sin(r.roll))), up = sub(scale(v, cos(r.roll)), scale(h, sin(r.roll)));
    const th = tan(r.fov / 2);
    const theta = 2 * PI * (index + .5) / samples, lens = index >= 0 && samples > 1 ? r.aperture : 0;
    const dx = lens * cos(theta), dy = lens * sin(theta), focus = max(near * 2, r.focus);
    const eye = add(r.eye, add(scale(right, dx), scale(up, dy)));
    const dot = axis => -axis.reduce((sum, value, j) => sum + value * eye[j], 0);
    const view = [0, 1, 2].flatMap(j => [right[j], up[j], back[j], 0]).concat(dot(right), dot(up), dot(back), 1);
    const projection = [1 / (aspectRatio * th), 0, 0, 0, 0, 1 / th, 0, 0, -dx / (focus * th * aspectRatio), -dy / (focus * th), -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0];
    return { eye, camera: multiply(projection, view), target: r.target, subj: r.subj, fov: r.fov };
  }
  function shutter(t) {
    const i = shotAt(t), s = shots[i], next = shots[i + 1];
    return Array.from({ length: samples }, (_, j) => {
      const time = t + ((j + .5) / samples - .5) * (P.shutter ?? .5) / fps;
      return max(s.t0, min(next ? next.t0 - 1e-6 : duration, time));
    });
  }

  // ---------- light ----------
  const base = moodLight(P.mood || set.mood, P.sun && [P.sun.azimuth ?? P.sun[0], P.sun.elevation ?? P.sun[1]]);
  Object.assign(base, Object.fromEntries(Object.entries(style).map(([k, v]) => [k, typeof v === 'string' ? hexRGB(v) : v])));
  Object.assign(base, Object.fromEntries(Object.entries(P.light || {}).map(([k, v]) => [k, typeof v === 'string' ? hexRGB(v) : v])));
  for (const l of lights) if (l.do === 'set') for (const [k, v] of Object.entries(l.light || {})) if (typeof v === 'string') l.light[k] = hexRGB(v);
  function lightAt(t, view) {
    const L = { ...base };
    for (const l of lights) {
      if (l.at > t) continue;
      const u = smooth((t - l.at) / (l.for ?? .8));
      // A field the mood leaves unset starts from its neutral value, not undefined.
      if (l.do === 'set') for (const [k, v] of Object.entries(l.light || {})) { const from = L[k] ?? (k === 'exposure' ? 1 : v); L[k] = Array.isArray(v) ? mixv(from, v, u) : lerp(from, v, u); }
      else if (l.do === 'flash') { const f = exp(-9 * (t - l.at)) * (l.to ?? 3); L.exposure = (L.exposure ?? 1) * (1 + f); }
      else if (l.do === 'dim') L.exposure = lerp(L.exposure ?? 1, l.to ?? .2, u);
    }
    const out = {};
    for (const k of LIGHT_KEYS) if (L[k] != null) out[k] = L[k];
    out.grain = (out.grain ?? 0) * .6;
    const c = view.target, h = view.subj?.height || 1.7;
    const extent = clamp((P.shadow ?? 1) * max(4, h * 3, hypot(...sub(view.eye, c)) * .9), 3, set.extent * 2.5);
    out.shadow = [c[0], 0, c[2], extent];
    // Grain that changes every frame defeats the encoder; at 8 patterns a second it still reads as film.
    out.bars = bars; out.seed = floor(t * 8) / 8; out.exposure = L.exposure ?? 1;
    const lit = b.lamps.map(l => ({ l, p: l.at(t), on: l.on(t) * l.power })).filter(x => x.on > .01)
      .sort((a, z) => hypot(...sub(a.p, c)) - hypot(...sub(z.p, c))).slice(0, 4);
    out.lamps = lit.map(({ l, p, on }) => [...p.map(v => +v.toFixed(3)), l.range, ...l.color.map(v => +(v * on).toFixed(3))]);
    return out;
  }

  // ---------- titles ----------
  const titles = (P.titles || []).map(x => { if (!TITLE[x.kind || 'title']) throw Error(`play.titles: unknown kind "${x.kind}"; use ${Object.keys(TITLE).join(', ')}`); return { ...x, t0: cue(x.at, 0), t1: x.until != null ? cue(x.until) : undefined }; });
  titles.forEach((x, i) => { x.t1 ??= (titles.slice(i + 1).find(y => y.kind === x.kind)?.t0 ?? x.t0 + (x.kind === 'statement' ? 4 : 3)); });
  function labels(p, t, m) {
    for (const x of titles) if (t >= x.t0 && t < x.t1 + .6) TITLE[x.kind || 'title'](p, x, t, m, { bars, resolve: (id, at) => resolve(id, at) });
  }
  return { objects: b.objects, plan: { pose, shutter }, light: lightAt, labels };
}

const hexRGB = c => c.slice(1).match(/../g).map(n => parseInt(n, 16) / 255);

// ---------- gestures ----------
// pose(state, seconds since start, envelope 0-1, action, entity)
const osc = (tau, hz) => sin(tau * hz * 2 * PI);
export const GESTURES = {
  wave: { dur: 1.6, pose: (s, u, e) => { s.armR = mixv(s.armR, [.25, 2.55 + .3 * osc(u, 2.2), 0], e); s.head[2] += .08 * e; } },
  point: { dur: 1.6, pose: (s, u, e) => { s.armR = mixv(s.armR, [1.5, .12, 0], e); } },
  shrug: { dur: 1, attack: .15, pose: (s, u, e) => { s.armL = mixv(s.armL, [.5, .55, 0], e); s.armR = mixv(s.armR, [.5, .55, 0], e); s.head[2] += .16 * e; s.bob += .025 * e; } },
  nod: { dur: 1, pose: (s, u, e) => { s.head[1] += .2 * e * (1 - cos(u * 2.4 * 2 * PI)) / 2; } },
  'shake-head': { dur: 1.1, pose: (s, u, e) => { s.head[0] += .32 * e * osc(u, 2.3); } },
  slump: { dur: 2, pose: (s, u, e) => { s.lean += .32 * e; s.head[1] += .45 * e; s.armL = mixv(s.armL, [-.05, .02, 0], e); s.armR = mixv(s.armR, [-.05, .02, 0], e); s.crouch += .04 * e; } },
  cheer: { dur: 1.6, pose: (s, u, e) => { s.armL = mixv(s.armL, [.25, 2.6, 0], e); s.armR = mixv(s.armR, [.25, 2.6, 0], e); s.bob += .18 * e * abs(osc(u, 1.4)); s.head[1] -= .2 * e; } },
  facepalm: { dur: 1.8, pose: (s, u, e) => { s.armR = mixv(s.armR, [2.55, -.55, 0], e); s.head[1] += .35 * e; s.lean += .08 * e; } },
  type: { dur: 2, pose: (s, u, e) => { s.armL = mixv(s.armL, [1.15 + .08 * osc(u, 5), -.2, 0], e); s.armR = mixv(s.armR, [1.15 + .08 * osc(u + .1, 5.3), -.2, 0], e); s.head[1] += .28 * e; } },
  carry: { dur: 2, pose: (s, u, e) => { s.armL = mixv(s.armL, [1.25, -.22, 0], e); s.armR = mixv(s.armR, [1.25, -.22, 0], e); } },
  think: { dur: 2, pose: (s, u, e) => { s.armR = mixv(s.armR, [2.1, -.5, 0], e); s.armL = mixv(s.armL, [.9, -.6, 0], e); s.head[2] += .12 * e; s.head[1] -= .12 * e; } },
  clap: { dur: 1.5, pose: (s, u, e) => { const c = -.25 + .22 * abs(osc(u, 2.6)); s.armL = mixv(s.armL, [1.25, c, 0], e); s.armR = mixv(s.armR, [1.25, c, 0], e); } },
  bow: { dur: 1.6, attack: .4, pose: (s, u, e) => { s.lean += .85 * e; s.head[1] += .2 * e; } },
  tremble: { dur: 1.5, attack: .05, pose: (s, u, e) => { s.jitter[0] += .018 * e * osc(u, 13); s.jitter[2] += .012 * e * osc(u, 11); s.armL = mixv(s.armL, [.4, .3, 0], e); s.armR = mixv(s.armR, [.4, .3, 0], e); } },
  jump: { dur: .7, attack: .02, pose: (s, u) => { const h = max(0, sin(clamp(u / .6) * PI)); s.pos = add(s.pos, [0, .55 * h, 0]); s.squash *= u < .08 ? 1 - u * 2 : u > .55 && u < .7 ? .85 : 1 + .1 * h; s.armL = [.2, 1.2 * h + .1, 0]; s.armR = [.2, 1.2 * h + .1, 0]; } },
  panic: { dur: 2, attack: .08, pose: (s, u, e) => { s.armL = mixv(s.armL, [.5 + .5 * osc(u, 3.1), 2.2 + .4 * osc(u, 4.3), 0], e); s.armR = mixv(s.armR, [.5 - .5 * osc(u, 3.3), 2.2 + .4 * osc(u + .2, 4.1), 0], e); s.head[0] += .3 * e * osc(u, 1.7); s.bob += .03 * e * abs(osc(u, 4)); } },
  dance: { dur: 3, pose: (s, u, e) => { s.sway += .12 * e * osc(u, 1); s.bob += .05 * e * abs(osc(u, 2)); s.armL = mixv(s.armL, [.6 + .6 * osc(u, 1), 1.2, 0], e); s.armR = mixv(s.armR, [.6 - .6 * osc(u, 1), 1.2, 0], e); s.head[2] += .1 * e * osc(u, 1); } },
  sleep: { dur: 3, pose: (s, u, e) => { s.head[1] += .5 * e; s.head[2] += .2 * e; s.blink = max(s.blink, e); s.bob += .01 * e * osc(u, .3); } },
  // Both hands out, index fingers cocked; each shot kicks the hands up and the head tips with it.
  'finger-guns': { dur: 1.8, attack: .12, pose: (s, u, e) => { const kick = .22 * max(0, 1 - ((u * 2.2) % 1) * 4); s.gun = max(s.gun || 0, e); s.armR = mixv(s.armR, [1.45 + kick, -.12, 0], e); s.armL = mixv(s.armL, [1.4 + kick * .8, -.16, 0], e); s.head[2] -= .14 * e; s.lean -= .05 * e; } },
  brush: { dur: 3, pose: (s, u, e) => { s.armR = mixv(s.armR, [2.35, -.72 + .1 * osc(u, 4.5), .05 * osc(u, 4.5)], e); s.mouth = max(s.mouth, .25 * e); s.head[1] -= .06 * e; } },
  pump: { dur: 3, pose: (s, u, e) => { s.armR = mixv(s.armR, [1.05, .25, 0], e); s.head[0] += .4 * e; s.head[1] += .1 * e; } },
  salute: { dur: 1.4, pose: (s, u, e) => { s.armR = mixv(s.armR, [2.4, -.95, 0], e); } },
  'scratch-head': { dur: 1.6, pose: (s, u, e) => { s.armR = mixv(s.armR, [2.6 + .1 * osc(u, 4), -.2, 0], e); s.head[2] += .14 * e; } },
  sigh: { dur: 1.4, pose: (s, u, e) => { const k = e * sin(clamp(u / 1.2) * PI); s.bob -= .03 * k; s.head[1] += .18 * k; s.armL = mixv(s.armL, [0, .02, 0], k); s.armR = mixv(s.armR, [0, .02, 0], k); } },
  'lean-in': { dur: 1.5, pose: (s, u, e) => { s.lean += .22 * e; s.head[1] += .05 * e; } },
  recoil: { dur: .9, attack: .06, pose: (s, u, e) => { s.lean -= .3 * e; s.head[1] -= .2 * e; s.armL = mixv(s.armL, [.6, .5, 0], e); s.armR = mixv(s.armR, [.6, .5, 0], e); } },
  peek: { dur: 1.5, pose: (s, u, e) => { s.sway += .35 * e; s.head[2] -= .2 * e; } },
  talk: { dur: 2, pose: (s, u, e) => { s.mouth = max(s.mouth, e * (.3 + .7 * abs(osc(u, 3.8)))); s.armR = mixv(s.armR, [.9 + .2 * osc(u, .9), .3, 0], e * .7); } },
  wobble: { dur: 1, attack: .02, pose: (s, u, e) => { s.roll += .25 * exp(-3 * u) * sin(u * 18) * e; } },
  squash: { dur: .6, attack: .02, pose: (s, u, e) => { s.squash *= 1 - .35 * exp(-6 * u) * cos(u * 20) * e; } },
  bounce: { dur: 2, attack: .02, pose: (s, u, e) => { const h = abs(sin(u * 2 * PI * 1.3)); s.pos = add(s.pos, [0, .4 * h * e, 0]); s.squash *= h < .15 ? .8 : 1.05; } },
  shake: { dur: .8, attack: .02, pose: (s, u, e) => { s.jitter[0] += .06 * e * osc(u, 17); } },
  shiver: { dur: 1.5, attack: .02, pose: (s, u, e) => { s.jitter[0] += .015 * e * osc(u, 23); } },
  flicker: { dur: 1.5, attack: .02, pose: (s, u, e, a) => { s.glow += (hash(a.who, floor(u * 14)) > .5 ? 1.5 : -.2) * e; s.power *= hash(a.who, floor(u * 14) + 3) > .4 ? 1 : .1; } },
  hover: { dur: 3, pose: (s, u, e) => { s.pos = add(s.pos, [0, (.25 + .08 * osc(u, .7)) * e, 0]); } },
  float: { dur: 3, pose: (s, u, e) => { s.pos = add(s.pos, [0, (.6 + .15 * osc(u, .4)) * e, 0]); s.roll += .1 * e * osc(u, .3); s.fall += .08 * e * osc(u, .23); } },
  march: { dur: 2, pose: (s, u, e) => { const w = .6 * osc(u, 1.8) * e; s.legL += w; s.legR -= w; s.armL[0] -= w; s.armR[0] += w; } },
  stomp: { dur: 1.5, pose: (s, u, e) => { const w = .5 * max(0, osc(u, 1.6)) * e; s.legL += w; s.bob += .02 * w; } }
};

// ---------- film titles ----------
const spaced = s => [...String(s).toUpperCase()].join(' ');
// Type over a lit frame needs its own shadow: a soft dark copy under it.
function lettered(p, text, x, y, size, colour, o = {}) {
  const k = max(2, size / 22);
  p.text(text, x + k, y + k, size, '#00000066', o);
  p.text(text, x, y, size, colour, o);
}
// Rough advance widths of bold Archivo in ems; the renderer measures, the layout here cannot.
const wordEm = w => [...w].reduce((s, ch) => s + (/[il.,:;'!|]/.test(ch) ? .28 : /[jtfr-]/.test(ch) ? .42 : /[mwMW]/.test(ch) ? .88 : /[A-Z]/.test(ch) ? .68 : .6), 0);
function fade(t, a, z, inn = .6, out = .5) { return smooth((t - a) / inn) * smooth((z + out - t) / out); }
const TITLE = {
  title(p, x, t) {
    const a = fade(t, x.t0, x.t1, 1, .7), drift = 1 + .03 * (t - x.t0) / max(1, x.t1 - x.t0);
    p.group(960, 470, drift, a, () => {
      lettered(p, x.spaced === false ? x.text : spaced(x.text), 0, -50, x.size || 72, x.colour || '#f4efe6', { align: 'center', weight: 'bold', maxWidth: 1700 });
      if (x.sub) lettered(p, spaced(x.sub), 0, 52, 24, x.subColour || '#d8c8a8', { align: 'center', maxWidth: 1500 });
    });
  },
  chapter(p, x, t, m, { bars }) {
    const a = fade(t, x.t0, x.t1, .4, .4), y = bars * 1080 + 46;
    p.group(96 - 20 * (1 - a), y, 1, a, () => {
      p.rect(0, 12, 46, 3, x.colour || '#f2c230');
      lettered(p, spaced(x.text), 62, 0, 22, '#f4efe6', { weight: 'bold' });
    });
  },
  'lower-third'(p, x, t, m, { bars }) {
    const a = EASE.snap((t - x.t0) / .45) * smooth((x.t1 + .4 - t) / .4), y = 1080 - bars * 1080 - 300;
    p.group(-560 * (1 - a), y, 1, 1, () => {
      const w = Math.max(420, 26 * String(x.text).length + 80);
      p.rect(96, 0, w, 70, x.panel || '#f7f4ec');
      p.text(x.text, 124, 10, 44, '#15171c', { weight: 'bold', maxWidth: w - 50 });
      if (x.sub) { const w2 = Math.max(260, 15 * String(x.sub).length + 60); p.rect(96, 70, w2, 44, x.colour || '#d6402e'); p.text(x.sub, 124, 79, 26, '#ffffff', { maxWidth: w2 - 40 }); }
    });
  },
  location(p, x, t, m, { bars }) {
    const n = floor((t - x.t0) * 24), text = String(x.text).slice(0, max(0, n));
    const a = smooth((x.t1 + .5 - t) / .5), y = 1080 - bars * 1080 - (bars ? 90 : 220);
    p.group(0, 0, 1, a, () => {
      lettered(p, text + (floor(t * 2.2) % 2 && n < x.text.length + 12 ? '_' : ''), 100, y, 30, x.colour || '#f4efe6', { mono: true, maxWidth: 1700 });
      if (x.sub && n > x.text.length) lettered(p, String(x.sub).slice(0, n - x.text.length), 100, y + 42, 24, '#c8c0b0', { mono: true });
    });
  },
  statement(p, x, t, m, { bars }) {
    const rows = Array.isArray(x.text) ? x.text : [x.text], size = x.size || 92, accent = new Set((x.accent || []).map(s => s.toLowerCase()));
    const out = smooth((x.t1 + .5 - t) / .5);
    let k = 0;
    const top = x.y ?? (bars * 1080 + 120), left = x.x ?? 110;
    rows.forEach((row, r) => {
      let cx = left;
      for (const w of String(row).split(' ')) {
        const at = x.t0 + k++ * (x.stagger ?? .09), a = EASE.snap((t - at) / .5) * out;
        const width = wordEm(w) * size + size * .3;
        p.group(cx, top + r * size * 1.12 + 40 * (1 - a), 1, a, () => lettered(p, w, 0, 0, size, accent.has(w.toLowerCase().replace(/[^a-z0-9%-]/g, '')) ? x.colour || '#f2c230' : '#f4f2ee', { weight: 'bold' }));
        cx += width;
      }
    });
    if (x.sub) p.group(left, top + rows.length * size * 1.12 + 30, 1, smooth((t - x.t0 - .6) / .5) * out, () => lettered(p, x.sub, 0, 0, 30, '#b8b4ac'));
  },
  stamp(p, x, t) {
    const u = (t - x.t0) / .28, s = u < 1 ? 2.2 - 1.2 * EASE.snap(u) : 1, a = clamp(u * 3) * smooth((x.t1 + .3 - t) / .3);
    p.group(x.x ?? 960, x.y ?? 420, s, a, () => {
      const w = String(x.text).length * 70 + 120;
      p.rect(-w / 2, -14, w, 150, '#00000000');
      for (const [dx, dy] of [[0, 0], [5, 0], [0, 5], [5, 5]]) p.rect(-w / 2 + dx, -14 + dy, w - 10, 6, x.colour || '#d6402e');
      p.rect(-w / 2, 126, w, 6, x.colour || '#d6402e'); p.rect(-w / 2, -14, 6, 146, x.colour || '#d6402e'); p.rect(w / 2 - 6, -14, 6, 146, x.colour || '#d6402e');
      p.text(String(x.text).toUpperCase(), 0, 8, 110, x.colour || '#d6402e', { align: 'center', weight: 'bold', maxWidth: w - 30 });
    });
  },
  tag(p, x, t, m, { resolve }) {
    const at = resolve(x.on, t);
    if (!at) return;
    const anchor = project(m, add(at, [0, x.lift ?? .35, 0]));
    if (!anchor) return;
    const a = EASE.snap((t - x.t0) / .35) * smooth((x.t1 + .3 - t) / .3);
    const [ax, ay] = anchor, w = String(x.text).length * 17 + 36, bx = clamp(ax + (x.dx ?? 40), 40, 1880 - w), by = clamp(ay + (x.dy ?? -110), 150, 820);
    p.group(0, 0, 1, a, () => {
      p.line(ax, ay, bx + 12, by + 42, 3, x.colour || '#f2c230');
      p.circle(ax, ay, 7, x.colour || '#f2c230');
      p.rect(bx, by, w, 44, '#111318e6', 6);
      p.rect(bx, by, 6, 44, x.colour || '#f2c230', 3);
      p.text(x.text, bx + 20, by + 6, 26, '#f4f2ee', { mono: true, maxWidth: w - 24 });
    });
  },
  count(p, x, t) {
    const u = EASE[x.ease || 'in']((t - x.t0) / max(.1, (x.for ?? (x.t1 - x.t0) * .8))), v = Math.round(lerp(x.from ?? 0, x.to, u));
    const a = fade(t, x.t0, x.t1, .3, .4);
    p.group(x.x ?? 1820, x.y ?? 180, 1, a, () => {
      lettered(p, v.toLocaleString('en-GB') + (x.unit ? ' ' + x.unit : ''), 0, 0, x.size || 96, x.colour || '#f4f2ee', { align: x.align || 'right', weight: 'bold', mono: x.mono !== false });
      if (x.sub) lettered(p, spaced(x.sub), 0, (x.size || 96) * 1.15, 22, '#c8c0b0', { align: x.align || 'right' });
    });
  },
  // A deliberately dull corporate slide, for the deck that breaks out of itself.
  slide(p, x, t, m, { bars }) {
    // Fit between the letterbox bars, so captions keep their dark band.
    const out = x.t1 ? EASE.in((t - x.t1) / .6) : 0, k = (1 - 2 * bars) * (1 - .1 * out);
    p.group(960 * (1 - k), bars * 1080 + 1080 * out, k, 1 - out, () => {
      p.rect(0, 0, 1920, 1080, '#ffffff');
      p.rect(0, 0, 1920, 150, '#2b4c9b');
      p.text(x.text, 90, 42, 66, '#ffffff', { maxWidth: 1700 });
      (x.bullets || []).forEach((b, i) => { p.circle(130, 300 + i * 96, 9, '#2b4c9b'); p.text(b, 165, 278 + i * 96, 46, '#333333', { maxWidth: 1100 }); });
      p.rect(1330, 260, 470, 420, '#e8eef8', 10);
      p.circle(1565, 420, 90, '#9ab4e0'); p.rect(1440, 540, 250, 30, '#9ab4e0', 15);
      p.rect(0, 1020, 1920, 60, '#f0f0f0');
      p.text(x.sub || 'Q3 Strategy Review  |  Confidential', 90, 1034, 24, '#888888');
      p.text(x.page || 'Slide 1 of 47', 1830, 1034, 24, '#888888', { align: 'right' });
    });
  },
  end(p, x, t) {
    const a = fade(t, x.t0, x.t1 + 5, .8, .5);
    p.group(0, 0, 1, a, () => {
      p.rect(0, 0, 1920, 1080, '#08090b');
      p.text(x.text, 960, 450, x.size || 76, '#f4f2ee', { align: 'center', weight: 'bold', maxWidth: 1600 });
      if (x.sub) p.text(x.sub, 960, 560, 32, '#a8a49c', { align: 'center', maxWidth: 1500 });
    });
  }
};

function project(m, [x, y, z]) {
  const v = i => x * m[i] + y * m[i + 4] + z * m[i + 8] + m[i + 12];
  const w = v(3);
  if (w <= .05) return null;
  return [960 * (1 + v(0) / w), 540 * (1 - v(1) / w)];
}
