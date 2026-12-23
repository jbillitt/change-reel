// Cinematic plays: a set, a cast, timed actions, a shot list with real lenses, and film titles.
// Everything is a pure function of scene time, so the film seeks frame by frame.
import { HAND, STANCES, eased, gesticulate, idle, reach, stanceFor, talkingHands, weight } from './acting.mjs';
import { crowdOut, holeOut } from './physics.mjs';
import { cueTime } from './direction.mjs';
import { builder, character, dress, humanEyeLine, humanHeight, M, PROPS, wardrobe } from './native-cast.mjs';
import { RIG } from './people.mjs';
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
// Props whose own builder turns a wheel or teeth with `spin`.
const SPINS_A_PART = new Set(['vault', 'gear']);
const REST_HOLD = { pint: [.9, .1, 0, 1.45], mug: [.95, .06, 0, 1.55], beaker: [1.0, .08, 0, 1.4], sign: [.75, .32, 0], flag: [.6, .3, 0], torch: [.7, .25, 0], pitchfork: [.4, .25, 0], staff: [.3, .2, 0], lantern: [.5, .2, 0], spade: [.2, .2, 0], broom: [.25, .2, 0] };
const BRISK = new Set(['lunge', 'parry', 'swing', 'thrust', 'slash', 'block', 'golf-swing', 'putt', 'jump', 'kick', 'stagger', 'pump', 'tremble', 'panic', 'flail', 'wobble', 'brush']);
const COMBAT = new Set(['lunge', 'parry', 'swing', 'thrust', 'slash', 'block']), ATTACKS = new Set(['lunge', 'swing', 'thrust', 'slash']);
const EASE = {
  linear: u => clamp(u), smooth, snap: u => 1 - (1 - clamp(u)) ** 4,
  back: u => { u = clamp(u); const c = 1.9; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; },
  bounce: u => { u = clamp(u); const n = 7.5625, d = 2.75;
    return u < 1 / d ? n * u * u : u < 2 / d ? n * (u -= 1.5 / d) * u + .75 : u < 2.5 / d ? n * (u -= 2.25 / d) * u + .9375 : n * (u -= 2.625 / d) * u + .984375; },
  in: u => clamp(u) ** 3,
  // Mostly constant speed, with short accelerations at each end: how a walk or a dolly reads.
  stride: u => { u = clamp(u); const a = .15; return u < a ? u * u / (2 * a * (1 - a)) : u > 1 - a ? 1 - (1 - u) ** 2 / (2 * a * (1 - a)) : (u - a / 2) / (1 - a); }
};

export const MOVES = { walk: 1.12, run: 3.8, waddle: .75, hop: 1.6, slide: 2.4, fly: 3, drive: 5, move: 2, march: 1.35, sneak: .7, stride: 1.65, roll: 2 };
const GAIT = { walk: [1.7, .5], run: [2.9, .95], waddle: [2.6, .3], hop: [2.2, .2], march: [1.9, .75], sneak: [1.2, .35], stride: [1.6, .7] };

// How people walk. `rate` is full cycles (two steps) a second at `pace` metres a second, `duty` the share of a cycle
// each foot is down, `toe` the heel's rise at push-off, `clear` the height of the swinging foot, `arm` the arm's swing.
const STEPS = {
  walk: { rate: 1.1, pace: 1.12, duty: .57, back: .68, off: .3, toe: 1, clear: .06, arm: .27, elbow: .2, lean: .012 },
  stride: { rate: 1.42, pace: 1.65, duty: .56, back: .67, off: .3, toe: 1.1, clear: .055, arm: .42, elbow: .42, lean: .035 },
  march: { rate: 1.24, pace: 1.35, duty: .57, back: .66, off: .3, toe: .9, clear: .16, arm: .62, elbow: .16, lean: 0 },
  sneak: { rate: .72, pace: .7, duty: .64, toe: .6, clear: .09, arm: .14, elbow: .9, lean: .26 },
  waddle: { rate: 1.3, pace: .75, duty: .6, toe: .3, clear: .05, arm: .12, elbow: .2, lean: 0 },
  run: { rate: 1.45, pace: 3.8, duty: .34, toe: 1.05, clear: .24, arm: .75, elbow: 1.5, lean: .17 },
};
const BALL = .125, HEEL = .055, ANKLE = .075, LEG = .866;

// One foot at a time: planted on a mark on the authored path, it lands on the heel, rolls flat, leaves by the toe and
// swings to the next mark. Returns [ahead of the body, ankle height, pitch], so a planted foot never skates.
function footfall(seg, phase, cycles, scale, g, ramp) {
  const back = g.duty * (g.back ?? .56), front = g.duty - back, cycle = Math.floor(phase + front), u = phase - cycle;
  const path = EASE[seg.ease] || EASE.stride, dir = seg.backwards ? -1 : 1;
  const mark = c => path(clamp(c / cycles));
  const down = u < back, q = down ? 0 : (u - back) / (1 - g.duty), s = down ? (u + front) / g.duty : 0;
  let pitch = down ? (s < .16 ? -.3 * (1 - smooth(s / .16)) : g.toe * smooth((s - (g.off ?? .55)) / (1 - (g.off ?? .55))) * .999) : q < .5 ? g.toe * (1 - smooth(q / .5)) : -.3 * smooth((q - .5) / .4);
  pitch *= ramp * (dir > 0 ? 1 : .3);
  // The ankle rides round the ball as the heel lifts, and round the heel as the toe does.
  const lift = pitch > 0 ? BALL * sin(pitch) + ANKLE * (cos(pitch) - 1) : HEEL * sin(-pitch) + ANKLE * (cos(pitch) - 1);
  const roll = pitch > 0 ? BALL * (1 - cos(pitch)) + ANKLE * sin(pitch) : HEEL * (cos(pitch) - 1) + ANKLE * sin(pitch);
  const at = down ? mark(cycle) : lerp(mark(cycle), mark(cycle + 1), smooth(q));
  return [clamp((at - path(clamp(phase / cycles))) * seg.travel * dir / max(.01, scale) + roll, -.62, .62), max(0, lift) + g.clear * ramp * sin(PI * q ** .62) ** 1.3, pitch, down];
}

// The steps of one walk: whole steps only, so both feet arrive together. Faster is both longer and quicker.
function stepsOf(e, seg, scale) {
  const g = STEPS[seg.kind], size = max(.01, (e.spec.scale ?? 1) * scale), time = seg.t1 - seg.t0, speed = seg.travel / (time * size);
  const cycles = max(1, Math.round(2 * time * g.rate * Math.sqrt(clamp(speed / g.pace, .3, 2.2)) * (e.spec.pace || 1))) / 2;
  const phase = t => (t - seg.t0) / time * cycles, ramp = t => smooth((t - seg.t0) / .22) * smooth((seg.t1 - t) / .22) * min(1, .35 + .65 * speed / g.pace);
  return { g, phase, ramp, step: time / cycles / 2, feet: t => [0, .5].map(o => footfall(seg, phase(t) + o, cycles, size, g, ramp(t))) };
}

// How far the hips sink on a walk, planned for the whole of it. A walker vaults over a nearly straight leg: highest as
// the body passes the planted foot, lowest as the other heel lands, a few centimetres in all. RISE caps that, because
// hips that follow a long reach all the way bounce; a gait that needs more creeps lower on bent knees instead. Only
// planted feet count: a swinging one just lifts.
const HIP_HZ = 60, HIP_PAD = .4, RISE = .034;
function hipSink(e, seg, t, scale) {
  if (t < seg.t0 - HIP_PAD || t > seg.t1 + HIP_PAD) return 0;
  if (!seg.hips) {
    const w = stepsOf(e, seg, scale), run = seg.kind === 'run', n = Math.ceil((seg.t1 - seg.t0 + 2 * HIP_PAD) * HIP_HZ) + 1, at = i => seg.t0 - HIP_PAD + i / HIP_HZ, on = i => at(i) > seg.t0 && at(i) < seg.t1;
    // A run is lowest over the one planted foot; a walker gives a little at the knee as the weight comes across.
    const wave = i => on(i) ? w.ramp(at(i)) * (run ? .03 * cos(4 * PI * (w.phase(at(i)) - .02)) : .005 * (1 + cos(4 * PI * (w.phase(at(i)) + .13)))) : 0;
    const need = Array.from({ length: n }, (_, i) => on(i) ? max(0, ...w.feet(at(i)).filter(f => f[3]).map(([z, h]) => LEG - .006 - h - sqrt(max(.2, LEG ** 2 - z * z)))) - (run ? wave(i) : 0) : 0);
    const slide = (list, half, f) => list.map((_, i) => f(list.slice(max(0, i - half), i + half + 1))), mean = q => q.reduce((a, b) => a + b, 0) / q.length;
    // The highest need nearby, then twice its mean over half that: smooth, and never less than the need.
    const over = half => slide(slide(slide(need, 2 * half, q => max(...q)), half, mean), half, mean), step = clamp(w.step, .2, HIP_PAD) * HIP_HZ;
    const long = over(Math.ceil(step * .28)), near = run ? long : over(Math.ceil(step * .12)), level = long.map((v, i) => max(near[i], v - RISE));
    seg.hips = level.map((v, i) => v + wave(i));
  }
  const x = (t - seg.t0 + HIP_PAD) * HIP_HZ, i = clamp(Math.floor(x), 0, seg.hips.length - 2);
  return lerp(seg.hips[i], seg.hips[i + 1], clamp(x - i));
}

// A jump, or a small hop: load the legs with the arms back, drive up off the toes, hang, land on soft knees, settle.
// `v` is seconds since the start and `T` the time in the air. Returns when it is over.
const LOAD = .3, DRIVE = .12, LAND = .16, SETTLE = .36;
function leap(s, v, height, lead = 0, k = 1) {
  const T = Math.sqrt(8 * height / 9.81), up = (LOAD + DRIVE) * k, down = up + T, big = clamp(height / .36, .3, 1.2);
  const load = smooth(v / (LOAD * k)) * (1 - smooth((v - LOAD * k) / (DRIVE * k))), drive = smooth((v - LOAD * k) / (DRIVE * k)) * (1 - smooth((v - up) / .1));
  const air = clamp((v - up) / T), flying = v > up && v < down, land = smooth((v - down + .03) / LAND) * (1 - smooth((v - down - LAND * .8) / SETTLE));
  s.crouch += (.21 * load + .17 * land) * big; s.lean += (.34 * load + .24 * land - .06 * drive) * big; s.head[1] -= (.26 * load + .16 * land) * big;
  const tuck = flying ? sin(PI * air) : 0, heel = max(drive, flying ? 1 - smooth(air * 3) + smooth((air - .75) * 4) * .5 : 0) * .6;
  if (flying) s.pos = add(s.pos, [0, 4 * height * air * (1 - air), 0]);
  s.bob += .045 * drive;
  s.feet = [0, 1].map(i => { const own = i === lead ? 1 : .45, base = s.feet?.[i]?.[0] ?? (i === lead ? .05 : -.02), pitch = heel + .35 * tuck;
    return [base - .16 * tuck * own, BALL * sin(heel) + ANKLE * (cos(heel) - 1) + .13 * tuck * own * big, pitch]; });
  // Arms wind up behind, throw the body up, float, and drop to catch the balance.
  const on = smooth(v / .12) * (1 - smooth((v - down - LAND) / SETTLE)), swing = smooth((v - LOAD * k * .8) / (.2 * k)) * (1 - smooth((v - down + .1) / .26));
  const bend = .35 + .5 * swing + .3 * land, reach = lerp(lerp(-.75, .45, smooth((v - down + .1) / .2)), 1.2, swing), out = .16 + .5 * swing + .22 * land;
  for (const a of ['armL', 'armR']) s[a] = mixv(s[a], [reach * (a === 'armL' ? 1 : .92) + bend / 2, out, 0], on * min(1, big + .2));
  s.elbowL = lerp(s.elbowL, bend, on); s.elbowR = lerp(s.elbowR, bend * .9, on);
  return down + LAND + SETTLE;
}

// Coarticulate a few visible English sound classes, not a cycle per syllable.
// Positive shaping rounds the lips; negative shaping spreads them.
function speechTrack(line, origin) {
  const keys = [];
  const add = (at, open, shape) => keys.push({ at: at-origin, open, shape });
  for (const { w, start, end } of line.words || []) {
    if (!(end > start)) continue;
    const text = w.toLowerCase().replace(/[^a-z]/g, '').replace(/([a-z][^aeiou])e$/, '$1');
    const sounds = text.match(/qu|oo|ou|ow|ee|ea|th|sh|ch|[bmp]+|[aeiouyw]|[fv]|[cdghjklnqrstxz]+/g) || ['a'];
    const span = end-start;
    // Blend adjoining words directly, but close for a pause or a lip seal.
    if (keys.length && start-origin-keys.at(-1).at < .055 && !/^[bmp]/.test(sounds[0])) keys.pop();
    else add(start,0,0);
    sounds.forEach((sound,i) => {
      const at = start + span * (i+.46) / sounds.length;
      if (/^[bmp]/.test(sound)) {
        const seal = min(.026, .32 * span / sounds.length);
        add(at-seal,0,0);
        add(at+seal,0,0);
      }
      else if (/^(qu|[ouw])/.test(sound)) add(at,.43,.96);
      else if (/^[eiy]/.test(sound)) add(at,.37,-.83);
      else if (sound === 'a') add(at,.77,-.15);
      else if (/^[fv]/.test(sound)) add(at,.085,-.35);
      else add(at,.21, /^(sh|ch)$/.test(sound) ? .55 : 0);
    });
    add(end,0,0);
  }
  return { keys, start: line.start-origin, end: line.start-origin+line.len, levels: line.levels };
}

function speak(s, track, t) {
  const { keys, levels, start } = track;
  const local = t - start;
  let lo = 0, hi = keys.length;
  while (lo < hi) {
    const mid = (lo+hi) >>> 1;
    if (keys[mid].at <= t) lo = mid+1; else hi = mid;
  }
  if (!lo || lo === keys.length) return;
  const a = keys[lo-1], b = keys[lo], u = smooth((t-a.at)/(b.at-a.at));
  let energy = 1;
  if (levels?.length) {
    const f = local * 50, i = floor(f);
    const level = lerp(levels[i] ?? 0, levels[i+1] ?? 0, f-i);
    energy = sqrt(clamp((level - .035) * 1.7));
  }
  s.mouth = lerp(a.open,b.open,u) * energy;
  s.lips = lerp(a.shape,b.shape,u) * energy;
}
export const SIZES = { 'extreme-wide': [9, .45, 18], wide: [4.2, .5, 24], full: [1.3, .52, 35], medium: [.66, .72, 50], 'medium-close': [.44, .8, 65], close: [.28, .88, 85], 'extreme-close': [.11, .9, 100], insert: [1.7, .5, 65] };
const ANGLES = { eye: [.06, 0], low: [-.26, 0], worm: [-.5, 0], high: [.48, 0], top: [1.3, 0], dutch: [.06, .2], 'dutch-low': [-.24, -.2], overhead: [1.5, 0] };
// The top of the caption band in clip space: captions fill the bottom 165 of 1080 pixels.
const CAPTION_LINE = -1 + 2 * 165 / 1080;
// How much face fill each mood takes: hard-shadow moods little, flat daylight little, the rest a normal amount.
const FILL = { noir: .18, heist: .45, office: .45, noon: .35, overcast: .4, lab: .45, studio: .7, neon: .3, space: .3, night: .6 };
const LIGHT_KEYS = ['key', 'key_color', 'rim', 'rim_color', 'ground', 'above', 'zenith', 'horizon', 'fog', 'sun', 'stars', 'studio', 'sky_reflect', 'exposure',
  'bloom', 'warmth', 'contrast', 'saturation', 'vignette', 'grain', 'outline', 'cel', 'palette', 'paper', 'ink', 'shade', 'mid', 'highlight',
  'tilt', 'scanlines', 'ruled', 'halftone', 'misregister', 'occlusion', 'haze', 'clouds'];

export function play(sc, clock) {
  let P = sc.world.play;
  // Unplaced ensembles would otherwise all stand at the origin. Leave solo
  // shots and fully authored blocking alone unless the director opts in.
  const auto = P.blocking === 'auto' || (P.blocking == null && P.cast?.length > 1 &&
    P.cast.some(c => !c.at && !c.mark && !c.count));
  const cue = (c, fallback) => c == null ? fallback : cueTime(sc, c);
  const duration = clock.duration;
  const b = builder();
  b.castSeed = clock.castSeed;
  const setSpec = typeof P.set === 'string' ? { kind: P.set } : (P.set || { kind: 'stage' });
  if (!SETS[setSpec.kind]) throw Error(`Unknown set "${setSpec.kind}"; use ${Object.keys(SETS).join(', ')}`);
  // The set's own door answers "who": "door" (open/close), so an entrance can come through it.
  const doorKeys = [];
  b.doorHinge = t => keyed(doorKeys, t, 0);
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
  const entities = new Map(), groups = new Map(), furniture = [];
  const solid = o => ['box', 'cylinder', 'sphere'].includes(o.shape) && (o.opacity ?? 1) >= .9;
  const preferred = { ...set.marks, ...P.marks };
  const marks = { centre: [0, 0], left: [-1, .25], right: [1, -.25], ...preferred };
  function mark(name) {
    const point = marks[name];
    if (!Array.isArray(point) || ![2, 3].includes(point.length) || !point.every(Number.isFinite))
      throw Error(`Unknown or invalid stage mark "${name}"`);
    return point;
  }
  function layout(g, n) {
    const origin = g.at ?? (g.mark ? mark(g.mark) : [0, 0]);
    const cx = origin[0], cy = origin.length === 3 ? origin[1] : 0, cz = origin.at(-1);
    const spread = g.spread ?? 2, r = () => hash(g.id, out.length * 7 + 3) - .5, out = [];
    const L = g.layout || 'scatter';
    for (let i = 0; i < n; i++) {
      const offset = i - (n - 1) / 2;
      if (L === 'line') out.push([cx + offset * spread, 0, cz]);
      else if (L === 'arc') {
        const angle = rad(g.sweep ?? 120) * offset / max(1, n - 1);
        out.push([cx + spread * sin(angle), 0, cz - spread * cos(angle)]);
      } else if (L === 'chevron') out.push([cx + offset * spread, 0, cz - abs(offset) * (g.depth ?? spread)]);
      else if (L === 'tiers') {
        const cols = g.cols ?? Math.ceil(sqrt(n));
        if (!Number.isInteger(cols) || cols < 1) throw Error('tiers requires positive integer cols');
        const row = floor(i / cols), width = min(cols, n - row * cols);
        out.push([cx + (i % cols - (width - 1) / 2 + .5 * (row % 2)) * spread,
          row * (g.rise ?? .35), cz - row * (g.depth ?? spread)]);
      }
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
      else if (L === 'scatter') { const a = hash(g.id, i) * 2 * PI, d = spread * sqrt(hash(g.id, i + 99)); out.push([cx + d * cos(a), 0, cz + d * sin(a)]); }
      else throw Error(`Unknown layout "${L}"`);
    }
    const yaw = rad(g.yaw ?? 0);
    return out.map(([x, y, z]) => [cx + (x-cx)*cos(yaw) + (z-cz)*sin(yaw), cy + y,
      cz + (z-cz)*cos(yaw) - (x-cx)*sin(yaw)]);
  }
  function declare(spec, isActor) {
    if (spec.mark && !spec.at) spec = { ...spec, at: mark(spec.mark) };
    const count = spec.count || 0;
    if (count) {
      const spots = layout(spec, count), ids = [];
      if (isActor && auto && (!spec.layout || spec.layout === 'scatter')) {
        // A sunflower spiral has a minimum separation, unlike independent random points.
        const spacing = max(.55 * (spec.scale ?? 1), (spec.spread ?? 2) / sqrt(count));
        for (let i = 0; i < count; i++) {
          const a = i * 2.39996 + hash(spec.id) * 2 * PI, d = spacing * sqrt(i + .5);
          spots[i] = [(spec.at?.[0] ?? 0) + d * cos(a), spec.at?.length === 3 ? spec.at[1] : 0, (spec.at?.at(-1) ?? 0) + d * sin(a)];
        }
      }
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
  const automatic = [];
  // Every set brings people with their own business: pairs who chat, drink and listen, others at work or passing through.
  // `extras: false` empties it, `extras: { without: ['regular'] }` leaves some out. Nobody takes a principal's place.
  if (P.extras !== false && set.extras) {
    const out = P.extras?.without || [], until = min(duration || 60, 120), names = new Set((P.cast || []).map(c => c.id)), spots = [];
    for (const c of [...P.cast || [], ...P.props || []]) if (Array.isArray(c.at)) spots.push([c.at[0], c.at.at(-1), c.count && c.layout === 'pile' ? (c.base || 4) * (c.item || .5) / 2 + .4 : c.kind === 'swarm' ? 0 : c.count ? 1 : .75]);
    for (const a of P.action || []) if (Array.isArray(a.to) && a.to.length > 1) spots.push([a.to[0], a.to.at(-1), .75]);
    for (const m of (P.cast || []).map(c => marks[c.mark])) if (Array.isArray(m)) spots.push([m[0], m.at(-1), .75]);
    const clear = ([x, z]) => !spots.some(([a, c, r]) => hypot(x - a, z - c) < r);
    const here = set.extras.filter(x => !out.includes(x.id) && !names.has(x.id) && clear(x.at) && (x.route || []).every(clear));
    P = { ...P, cast: [...P.cast || [], ...here.map(({ with: _, route, busy, ...x }) => ({ kind: 'person', extra: true, ...x }))], action: [...P.action || []] };
    for (const x of here) {
      if (x.route) {
        // There and back along the route, with a pause at each end.
        let from = x.at, t = 3 * hash(x.id, 74), i = 0; const way = [...x.route, ...x.route.slice(0, -1).reverse(), x.at];
        while (t < until) { const to = way[i++ % way.length], take = hypot(to[0] - from[0], to[1] - from[1]) / (1.05 + .25 * hash(x.id, 75)); P.action.push({ at: t, who: x.id, do: 'walk', to, for: max(.6, take) }); t += take + (i % way.length === x.route.length % way.length || i % way.length === 0 ? 2.5 : .05); from = to; }
        continue;
      }
      const friend = here.find(y => y.id === x.with);
      if (friend) P.action.push({ at: 0, who: x.id, do: 'look', target: x.with });
      // The first of a pair and the second take turns, a few seconds each. Whoever is busy gets on with it.
      const second = friend && here.indexOf(friend) < here.indexOf(x), gap = x.busy ? 3.2 : 4.6;
      for (let t = .4 + 2 * hash(x.id, 71) + (second ? 2.6 : 0), n = 0; t < until; t += gap + 1.6 * hash(x.id + n, 72), n++) {
        const pick = hash(x.id + ':' + n, 73), does = x.busy ? x.busy[floor(pick * x.busy.length)] : x.hold === 'pint' && pick < .4 ? 'drink' : !friend ? 'nod' : pick < .8 ? 'talk' : 'shrug';
        P.action.push({ at: t, who: x.id, do: does, for: x.busy ? 2.6 : does === 'talk' ? 2.4 : undefined });
        if (friend && does === 'talk') P.action.push({ at: t + 1.2, who: x.with, do: 'nod' });
      }
    }
  }
  for (const c of P.cast || []) {
    if (auto && !c.at && !c.mark && !c.count) automatic.push(c);
    else declare(c, true);
  }
  for (const p of P.props || []) declare(p, false);
  const obstacles = [...(set.obstacles || []), ...(P.obstacles || [])];
  const blocked = (x, z, radius) => obstacles.some(([cx, cz, w, d]) => abs(x - cx) < w + radius && abs(z - cz) < d + radius);
  // Try the set's marks first, then staggered rows. Reserve all authored positions first.
  const occupied = [...entities.values()].map(({ spec }) => [spec.at?.[0] ?? 0, spec.at?.at(-1) ?? 0, .38 * (spec.scale ?? 1)]);
  for (const c of automatic) {
    const radius = .38 * (c.scale ?? 1);
    let best, score = -Infinity;
    const candidates = [...new Set([...Object.values(preferred), ...Object.values(marks)])];
    const priority = Object.keys(preferred).length;
    for (let j = 0; j <= automatic.length / 5 + 2; j++) for (let i = -2; i <= 2; i++) candidates.push([i * 1.25 + .55 * (j % 2), j * 1.2]);
    for (const [i, point] of candidates.entries()) {
      const x = point[0], z = point.at(-1);
      if (blocked(x, z, radius)) continue;
      let value = -i * .025 - .1 * hypot(x, z) + (i < priority ? 1 : 0);
      for (const [a, b, r] of occupied) {
        if (hypot(x - a, z - b) < radius + r) { value = -Infinity; break; }
        value -= max(0, radius + r + .2 - abs(x - a));
      }
      if (value > score) { score = value; best = point; }
    }
    if (!best) throw Error(`No clear stage mark for ${c.id}; supply at or more marks`);
    occupied.push([best[0], best.at(-1), radius]);
    declare({ ...c, at: best }, true);
  }

  // Actions: a group action spreads over its members, staggered.
  const lights = [];
  for (const a of P.action || []) {
    const who = Array.isArray(a.who) ? a.who : [a.who];
    // Expand once at rehearsal, not per shutter sample. Preserve the authored
    // order so a mix of named performers and groups can hit distinct marks.
    const members = a.do in MOVES && a.to?.layout ? who.flatMap(w => groups.get(w) || [w]) : null;
    const spots = members && layout({ ...a.to, id: members.join(':') }, members.length);
    let slot = 0;
    for (const w of who) {
      if (w === 'lights' || w === 'sun') { lights.push({ ...a, at: cue(a.at, 0) }); continue; }
      if (w === 'door' && !entities.has('door')) {
        if (a.do !== 'open' && a.do !== 'close') throw Error(`play.action: the set's door can only "open" or "close"`);
        doorKeys.push({ at: cue(a.at, 0), to: a.do === 'open' ? a.to ?? 1 : 0, dur: a.for ?? (a.do === 'open' ? .9 : .5), ease: 'smooth' });
        doorKeys.sort((x, y) => x.at - y.at);
        continue;
      }
      const ids = groups.get(w) || [w];
      ids.forEach((id, i) => {
        const e = entities.get(id);
        if (!e) throw Error(`play.action: unknown cast or prop "${w}"`);
        const index = spots ? slot++ : i;
        const order = a.order === 'random' ? hash(id, 4) * (members ?? ids).length : index;
        e.actions.push({ ...a, who: id, to: spots ? spots[index] : a.to,
          at: cue(a.at, 0) + (a.stagger || 0) * order, until: a.until == null ? undefined : cue(a.until) });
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
    try { const s = posture(e, t); return add(s.pos, [0, e.height * (e.eyeLine ?? .88) - (e.eyeLine ? s.crouch * (e.spec.scale ?? 1) : 0), 0]); } finally { guard.delete(e.id); }
  }
  const angleTo = (from, to) => atan2(to[0] - from[0], to[2] - from[2]);

  const rides = new Map();
  function compile(e) {
    const s = e.spec, start = s.at ? (s.at.length === 3 ? s.at.slice() : [s.at[0], 0, s.at[1]]) : [0, 0, 0];
    let pos = start, face = rad(s.face || 0);
    e.start = start; e.face0 = face;
    e.speech = (sc.lines || []).filter(l => l.who === e.id).map(l => ({ ...speechTrack(l, sc.vstart), strokes: gesticulate(l, sc.vstart, e.id, hash) }));
    if (e.isActor) e.stance = STANCES[stanceFor(s, hash)];
    const ride = rides.get(e.id); e.orient = ride?.orient || e.orient || [];
    e.segs = ride?.segs || []; e.turns = []; e.keys = { scale: [], y: [], fall: [], roll: [], hinge: [], glow: [], power: [], sit: [], spin: [], squash: [], bob: [] }; e.gestures = []; e.looks = []; e.carries = []; e.changes = [];
    const key = (ch, at, to, dur, ease = 'smooth') => e.keys[ch].push({ at, to, dur, ease });
    if (e.appearAt != null) {
      key('scale', -1, 0, 0);
      if (e.appearMode === 'drop') { key('scale', e.appearAt, 1, 0, 'linear'); key('y', -1, 7, 0); key('y', e.appearAt, 0, .7, 'bounce'); }
      else key('scale', e.appearAt, 1, .35, 'back');
    }
    if (s.hidden) key('scale', -1, 0, 0);
    for (const a of e.actions) {
      const d = a.do;
      if (d === 'hole-out') {
        // A struck or rolled ball, by real physics: it lands, bounces, rolls and drops into the cup at `to`.
        const to = typeof a.to === 'string' ? mark(a.to) : a.to, cup = [to[0], to.length === 3 ? to[1] : 0, to.at(-1)], fall = holeOut(pos, cup, { flight: a.flight, putt: !!a.putt });
        e.segs.push({ t0: a.at, t1: a.at + fall.time, from: pos, to: cup, travel: 1, kind: 'fly', curve: u => fall.at(u * fall.time) }); pos = fall.at(fall.time); continue;
      }
      if (d in MOVES) {
        // A thing sent to a person (a pass, a hand-off) arrives at their feet, wherever they are by then.
        const other = typeof a.to === 'string' && !e.isActor ? entities.get(a.to) : null;
        const dest = other ? feet(other, a.until ?? a.at + (a.for ?? 1.2)) : typeof a.to === 'string' ? mark(a.to) : a.to;
        const to = dest ? (dest.length === 3 ? dest : [dest[0], pos[1], dest[1]]) : add(pos, a.by ? (a.by.length === 3 ? a.by : [a.by[0], 0, a.by[1]]) : [0, 0, 0]);
        const travel = hypot(to[0] - pos[0], to[2] - pos[2]);
        const length = hypot(travel, to[1] - pos[1]);
        const dur = a.until != null ? a.until - a.at : a.for ?? max(.35, length / (a.speed || MOVES[d]));
        if (dur < 0) throw Error(`play.action: ${e.id} ${d} ends before it starts`);
        const path = e.isActor && !a.through && travel > .3 ? route(pos, to, .3 * (s.scale ?? 1), standing(e, a.at)) : [to];
        const legs = path.map((p, i) => [i ? path[i - 1] : pos, p]), total = legs.reduce((l, [p, q]) => l + hypot(q[0] - p[0], q[2] - p[2]), 0) || 1;
        // A detour keeps the authored timing when there is one, and the gait's speed when there is not.
        const span = path.length > 1 && a.until == null && a.for == null ? max(.35, total / (a.speed || MOVES[d])) : dur;
        let at = a.at;
        legs.forEach(([p, q], i) => {
          const run = hypot(q[0] - p[0], q[2] - p[2]), t = span * run / total;
          const heading = run > .05 ? atan2(q[0] - p[0], q[2] - p[2]) : null;
          e.segs.push({ t0: at, t1: at + t, from: p, to: q, travel: run, kind: d, backwards: a.backwards, strafe: a.strafe, ease: path.length > 1 ? (i === 0 ? 'in' : i === legs.length - 1 ? 'out' : 'linear') : a.ease,
            // `arc`: a struck ball's flight, rising to that height above the straight line and falling back.
            ...(a.arc ? { curve: u => { const r = mixv(p, q, u); r[1] += 4 * a.arc * u * (1 - u); return r; } } : {}) });
          if (heading != null && !a.backwards && !a.strafe) e.turns.push({ at, dur: .3, face: heading });
          at += t;
        });
        if (a.face != null) e.turns.push({ at: at, dur: .4, face: typeof a.face === 'number' ? rad(a.face) : a.face });
        pos = to;
      } else if (d === 'dribble') {
        // A ball at a runner's feet: pushed a stride ahead on each touch and caught again, never left behind.
        const o = entities.get(a.with), t0 = a.at, t1 = a.until ?? a.at + (a.for ?? 2), from = pos;
        if (!o) throw Error(`play.action: ${e.id} dribble needs \`with\`: a cast id`);
        const at = t => { const p = o.segs ? positionAt(o, t) : o.start, h = facing(o, t), reach = .42 + .3 * abs(sin((t - t0) * 5.5));
          const q = [p[0] + reach * sin(h), 0, p[2] + reach * cos(h)], k = smooth(clamp((t - t0) / .3)); return mixv(from, q, k); };
        e.segs.push({ t0, t1, from, to: feet(o, t1), travel: 1, kind: 'roll', curve: u => at(t0 + u * (t1 - t0)) });
        pos = at(t1);
      } else if (d === 'turn') e.turns.push({ at: a.at, dur: a.for ?? .45, face: typeof a.face === 'number' ? rad(a.face) : a.face ?? a.target });
      else if (d === 'look') e.looks.push({ at: a.at, target: a.target ?? a.to ?? 'camera', until: a.until });
      else if (d === 'glance' || d === 'double-take') {
        const dur = a.for ?? (d === 'glance' ? 1.1 : 1.6);
        if (d === 'double-take') { e.looks.push({ at: a.at, target: a.target ?? 'camera', fast: true }); e.looks.push({ at: a.at + .32, target: null, fast: true }); e.looks.push({ at: a.at + .75, target: a.target ?? 'camera', fast: true }); e.looks.push({ at: a.at + dur, target: null }); }
        else { e.looks.push({ at: a.at, target: a.target ?? 'camera' }); e.looks.push({ at: a.at + dur, target: null }); }
      }
      else if (d === 'open') key('hinge', a.at, a.to ?? 1, a.for ?? .9);
      else if (d === 'close') key('hinge', a.at, 0, a.for ?? .5);
      else if (e.spec.kind === 'swarm' && (d === 'cheer' || d === 'hush')) {
        key('bob', a.at, d === 'cheer' ? a.to ?? .35 : 0, a.for ?? (d === 'cheer' ? .4 : .8));
        // Animals and things startle once and settle; only people keep cheering.
        if (d === 'cheer' && !['person', 'soldier', undefined].includes(e.spec.figure)) key('bob', a.at + (a.for ?? .4) + .8, 0, .6);
      }
      else if (d === 'pop' || d === 'show') key('scale', a.at, a.to ?? 1, d === 'pop' ? a.for ?? .35 : 0, d === 'pop' ? 'back' : 'linear');
      else if (d === 'vanish' || d === 'hide') key('scale', a.at, 0, d === 'vanish' ? a.for ?? .3 : 0, 'snap');
      else if (d === 'grow' || d === 'shrink') key('scale', a.at, a.to ?? (d === 'grow' ? 2 : .5), a.for ?? .8, a.ease || 'back');
      else if (d === 'drop') { if (!e.keys.scale.length) { key('scale', -1, 0, 0); key('scale', a.at, 1, 0, 'linear'); } key('y', a.at - 1e-3, a.from ?? 6, 0, 'linear'); key('y', a.at, a.to ?? 0, a.for ?? .75, 'bounce'); }
      else if (d === 'rise' || d === 'sink') key('y', a.at, a.to ?? (d === 'rise' ? 1 : 0), a.for ?? 1.2, a.ease || 'smooth');
      else if (d === 'launch') { key('y', a.at, a.to ?? 60, a.for ?? 3.5, 'in'); key('power', a.at - .6, 1, .4); }
      else if (d === 'fall' || d === 'topple') key(a.dir === 'side' ? 'roll' : 'fall', a.at, a.dir === 'back' ? -PI / 2 : PI / 2, a.for ?? .55, 'bounce');
      else if (d === 'get-up') { key('fall', a.at, 0, a.for ?? .8); key('roll', a.at, 0, a.for ?? .8); }
      else if (d === 'sit') key('sit', a.at, 1, a.for ?? .95);
      else if (d === 'stand') key('sit', a.at, 0, a.for ?? .9);
      else if (d === 'glow') key('glow', a.at, a.to ?? 2, a.for ?? .5);
      else if (d === 'ignite' || d === 'on') key('power', a.at, a.to ?? 1, a.for ?? .3);
      else if (d === 'off') key('power', a.at, 0, a.for ?? .2);
      else if (d === 'spin') key('spin', a.at, (e.keys.spin.at(-1)?.to || 0) + 2 * PI * (a.turns ?? 1), a.for ?? 1, a.ease || 'smooth');
      else if (d === 'pipe') {
        // A half-pipe run along x (the skatepark set): passes from coping to coping, an air at each lip, an
        // optional trick, and an optional wipeout that throws the rider (and the bike) down onto the flat.
        const P0 = { flat: 3, r: 3, top: 3 }, A = P0.flat + P0.r, z = a.lane ?? pos[2];
        const prof = x => { const d = abs(x) - P0.flat; return d <= 0 ? [0, 0] : [P0.r - sqrt(max(0, P0.r ** 2 - d * d)), Math.sign(x) * Math.asin(min(1, d / P0.r))]; };
        const T = (a.until != null ? a.until : a.at + (a.for ?? 8)) - a.at, n = a.passes ?? 4, air = a.air ?? 1.2;
        const tp = T / (n * 1.45 + (a.wipeout ? 1.2 : 0)), ta = tp * .45;
        if (a.bike && !entities.get(a.bike)) throw Error(`play.action: ${e.id} pipe: no bike "${a.bike}"`);
        const bk = a.bike && entities.get(a.bike);
        if (bk && !rides.has(bk.id)) rides.set(bk.id, bk.segs ? { segs: bk.segs, orient: bk.orient ||= [] } : { segs: [], orient: [] });
        const bike = bk && rides.get(bk.id), riders = [e, ...(bike ? [bike] : [])];
        let t = a.at, dir = 1;
        for (let i = 0; i < n; i++) {
          const d0 = dir, t0 = t;
          for (const r of riders) {
            const lift = r === e ? .3 : 0;
            r.segs.push({ t0, t1: t0 + tp, curve: u => { const x = -d0 * A * cos(PI * u), [y, rl] = prof(x); return [x - lift * sin(rl), y + lift * cos(rl), z]; } });
            r.orient.push({ t0, t1: t0 + tp, fn: u => { const x = -d0 * A * cos(PI * u); return { yaw: d0 * PI / 2, roll: prof(x)[1] }; } });
          }
          t += tp;
          const last = i === n - 1, end = d0 * A, spin = a.trick === 'spin' && i === (a.trickOn ?? n - 2) ? 2 * PI : 0;
          if (last && a.wipeout) break;
          if (!last) {
            const t1 = t;
            for (const r of riders) {
              const lift = r === e ? .3 : 0;
              r.segs.push({ t0: t1, t1: t1 + ta, curve: u => [end + d0 * .05 - d0 * lift, P0.top + air * 4 * u * (1 - u), z] });
              r.orient.push({ t0: t1, t1: t1 + ta, fn: u => ({ yaw: d0 * PI / 2 - d0 * (PI + spin) * smooth(u), roll: d0 * PI / 2 }) });
            }
            t += ta; dir = -dir;
          }
        }
        if (a.wipeout) {
          // The lip goes wrong: thrown off at the top, tumbling down the wall, two bounces, a slide, and lying still.
          const end = dir * A, t1 = t, fly = tp * 1.2, land = -dir * 2.2;
          const tumble = (to, hops, turns, rest) => u => {
            const k = min(1, u / .62), b = u < .62 ? 0 : (u - .62) / .38;
            const x = u < .62 ? end + (to - end) * k : to - dir * 1.4 * b;
            const y = u < .62 ? P0.top * (1 - k * k) + 2.2 * air * k * (1 - k) : hops * abs(sin(PI * b * 2)) * (1 - b) * .45;
            return [x, max(y, prof(x)[0]), z];
          };
          e.segs.push({ t0: t1, t1: t1 + fly, curve: tumble(land, 1, 0) });
          e.orient.push({ t0: t1, t1: t1 + fly, rest: true, fn: u => ({ yaw: dir * PI / 2, roll: dir * PI / 2 * (1 - min(1, u * 1.5)), fall: u < .8 ? -u * 3.4 * PI : -PI / 2 - (1 - u) * .4 }) });
          e.gestures.push({ at: t1, do: 'flail', until: t1 + fly * .78, end: t1 + fly * .78 }, { at: t1 + fly * .78, do: 'sprawl', end: Infinity, hold: true });
          if (bike) {
            bike.segs.push({ t0: t1, t1: t1 + fly * .9, curve: tumble(-dir * .8, 1.4, 0) });
            bike.orient.push({ t0: t1, t1: t1 + fly * .9, rest: true, fn: u => ({ yaw: dir * PI / 2 + u * 5, roll: dir * PI / 2 * (1 - u) + u * PI / 2 }) });
          }
          t += fly;
        }
        e.gestures.push({ at: a.at, do: 'ride', until: a.wipeout ? t - tp * 1.2 : t, end: a.wipeout ? t - tp * 1.2 : t });
        pos = positionAt(e, t + 1e-3); 
      }
      else if (d === 'change') {
        if (!e.spec.looks?.[a.look] && a.look !== null) throw Error(`play.action: ${e.id} change: no look "${a.look}" in its looks (${Object.keys(e.spec.looks || {}).join(', ') || 'none'})`);
        e.changes.push({ at: a.at, look: a.look });
      }
      else if (d === 'flatten') key('squash', a.at, a.to ?? .15, a.for ?? .12, 'snap');
      else if (d === 'restore') key('squash', a.at, 1, a.for ?? .4, 'back');
      else if (GESTURES[d]) {
        // Stage combat: an attack or a parry with a target squares up to them, and an attack closes to blade reach.
        if (a.target && COMBAT.has(d)) {
          const o = entities.get(a.target);
          if (o) {
            const op = o.segs ? positionAt(o, a.at) : o.start ?? [o.spec.at?.[0] ?? 0, 0, o.spec.at?.at(-1) ?? 0];
            e.turns.push({ at: a.at - .2, dur: .2, face: a.target });
            const gap = hypot(op[0] - pos[0], op[2] - pos[2]);
            if (ATTACKS.has(d) && gap > 1.5) {
              const to = mixv(pos, [op[0], pos[1], op[2]], (gap - 1.2) / gap);
              e.segs.push({ t0: a.at - .35, t1: a.at + .1, from: pos, to, travel: gap - 1.2, kind: 'stride', ease: 'in' });
              pos = to;
            }
          }
        }
        const freeLeft = s.hold && s.hold !== 'none' && !s.holdLeft &&
          (['wave','point','talk','salute','scratch-head','facepalm','shrug','pump','cheer'].includes(d) && (CLUBS.has(s.hold) || !['shrug','pump','cheer'].includes(d)) || (d === 'think' && s.hold !== 'card'));
        const lifts = d === 'carry' && a.target;
        if (lifts) e.carries.push({ at: a.at, target: a.target, until: a.until ?? Infinity });
        e.gestures.push({ ...a, freeLeft, lifts, end: a.until ?? (a.hold || lifts ? Infinity : a.at + (a.for ?? GESTURES[d].dur)) });
      }
      else throw Error(`play.action: unknown "do": "${d}"`);
    }
    // A held gesture lasts until this entity's next gesture.
    e.gestures.forEach((g, i) => { if (g.end === Infinity && !g.lifts) g.end = e.gestures[i + 1]?.at ?? Infinity; });
    // Eyelines: a listener looks at whoever is speaking, a beat after the line
    // starts. An authored look that is still held wins, and the next one ends it.
    if (P.eyelines && e.isActor) {
      const authored = e.looks.slice();
      let last;
      (sc.lines || []).forEach((l, i) => {
        if (!l.who || l.who === e.id || !entities.has(l.who)) return;
        // Out of earshot (a commentary box over a pitch), nobody turns to listen. Marks, not live positions:
        // the speaker may not be compiled yet.
        const there = entities.get(l.who).spec.at, here = s.at;
        if (there && here && hypot(there[0] - here[0], there.at(-1) - here.at(-1)) > (P.earshot ?? 12)) return;
        const from = l.start - sc.vstart, a = from + .12 + .3 * hash(e.id, i + 11);
        const held = authored.findLast(x => x.at <= a);
        if (held && held.target != null && !(held.until <= a)) return;
        const z = min(from + l.len + .35, authored.find(x => x.at > a)?.at ?? Infinity);
        if (z - a < .3) return;
        // One held look across a speaker's consecutive lines, not a nod away between them.
        if (last && last.target === l.who && a - last.until < 1) last.until = z;
        else e.looks.push(last = { at: a, target: l.who, until: z });
      });
      e.looks.sort((x, y) => x.at - y.at);
    }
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
  function feet(o, t) {
    const p = o.segs ? positionAt(o, t) : o.start ?? [o.spec.at?.[0] ?? 0, 0, o.spec.at?.at(-1) ?? 0];
    const turns = (o.turns || []).filter(x => x.at <= t && typeof x.face === 'number');
    const f = turns.length ? turns.at(-1).face : rad(o.spec.face || 0);
    return [p[0] + .38 * sin(f), 0, p[2] + .38 * cos(f)];
  }
  function positionAt(e, t) {
    let p = e.start;
    for (const s of e.segs) {
      if (s.t0 > t) break;
      if (s.curve) { p = s.curve(clamp((t - s.t0) / max(1e-6, s.t1 - s.t0))); continue; }
      const u = s.t1 === s.t0 ? 1 : (EASE[s.ease] || EASE.stride)((t - s.t0) / (s.t1 - s.t0));
      p = mixv(s.from, s.to, u);
    }
    return p;
  }
  function carrierOf(e, t) {
    for (const a of entities.values())
      for (const c of a.carries || []) if (c.target === e.id && c.at <= t && t < c.until) return { by: a, at: c.at };
    return null;
  }
  function lastCarry(e, t) {
    let best = null;
    for (const a of entities.values())
      for (const c of a.carries || []) if (c.target === e.id && c.until <= t && (!best || c.until > best.until)) best = { by: a, until: c.until };
    return best;
  }
  const handsAt = (a, t) => { const c = state(a, t); return add(c.pos, [sin(c.face) * .4, .93 * (a.spec.scale ?? 1), cos(c.face) * .4]); };
  // The seat somebody takes: the nearest free one within reach when they start to sit, kept until they stand.
  function seatFor(e, pos, t) {
    const since = e.keys.sit.findLast(k => k.at <= t && k.to)?.at ?? 0, taken = (e.seats ||= new Map());
    if (taken.has(since)) return taken.get(since);
    const others = [...entities.values()].flatMap(o => o !== e && o.seats ? [...o.seats.values()] : []);
    let best = null, near = 1.5;
    const from = positionAt(e, since);
    for (const { n, at, turns, rest } of b.seats) {
      const m = n.at(since), w = [0, 1, 2].map(i => m[i] * at[0] + m[4 + i] * at[1] + m[8 + i] * at[2] + m[12 + i]), d = hypot(w[0] - from[0], w[2] - from[2]);
      if (d < near && abs(w[1] - from[1]) < 1.3 && !others.some(o => o && hypot(o.at[0] - w[0], o.at[2] - w[2]) < .4)) { near = d; best = { at: w, face: atan2(m[8], m[10]), turns, rest }; }
    }
    taken.set(since, best);
    return best;
  }
  // People keep clear of each other: worked out once, on the paths they were given, then read by time.
  let room = null;
  function clearance(e, t) {
    if (!room) {
      room = new Map();
      const folk = [...entities.values()].filter(o => o.isActor && o.contacts && o.start && !o.orient?.length && !o.segs.some(q => q.curve || q.kind === 'fly'));
      if (folk.length > 1 && folk.some(o => o.segs.length)) {
        const last = max(...folk.flatMap(o => o.segs.map(q => q.t1 === Infinity ? 0 : q.t1))) + 3;
        const paths = folk.map(o => ({ at: q => keyed(o.keys.sit, q, o.spec.sitting ? 1 : 0) > .05 || keyed(o.keys.scale, q, 1) < .5 ? null : (p => [p[0], p[2], .235 * (o.spec.scale ?? 1)])(positionAt(o, q)) }));
        crowdOut(paths, min(last, 120)).forEach((f, i) => room.set(folk[i].id, f));
      }
    }
    return room.get(e.id)?.(t) || [0, 0];
  }
  const memo = new Map(), grid = new Map();
  function state(e, t) {
    const cached = memo.get(e.id);
    if (cached && cached.t === t) return cached.s;
    let s = posture(e, t);
    if (e.isActor && e.contacts && e.eyeLine) {
      let g = grid.get(e.id); if (!g || g.size > 400) grid.set(e.id, g = new Map());
      // Fights, strokes and leaps keep their snap.
      const quick = e.gestures.reduce((q, a) => BRISK.has(a.do) ? max(q, smooth((t - a.at + .3) / .3) * smooth((a.end + .3 - t) / .3)) : q, 0);
      s = eased(i => { let v = g.get(i); if (!v) g.set(i, v = posture(e, i / 30)); return v; }, s, t, quick);
    }
    memo.set(e.id, { t, s });
    return s;
  }
  function posture(e, t) {
    const s = { pos: positionAt(e, t), face: facing(e, t), bob: 0, crouch: 0, lean: 0, twist: 0, sway: 0, head: [0, 0, 0], armL: [0, .08, 0], armR: [0, .08, 0],
      elbowL: .14, elbowR: .14, legL: 0, legR: 0, kneeL: 0, kneeR: 0, mouth: 0, blink: 0, pupil: [0, 0], doubt: 0, surprise: 0, squash: keyed(e.keys.squash, t, 1), scale: keyed(e.keys.scale, t, 1),
      fall: keyed(e.keys.fall, t, 0), roll: keyed(e.keys.roll, t, 0), hinge: keyed(e.keys.hinge, t, 0), glow: keyed(e.keys.glow, t, 0),
      power: keyed(e.keys.power, t, e.spec.power ?? 0), spin: keyed(e.keys.spin, t, 0), jitter: [0, 0, 0] };
    // Long held things (a placard, a torch, a flag) rest held out in front, so they never sit inside the body.
    const rest = REST_HOLD[e.spec.hold];
    if (e.isActor && rest) { s.armR = rest.slice(0, 3); s.elbowR = rest[3] ?? .5; }
    s.pos = add(s.pos, [0, keyed(e.keys.y, t, 0), 0]);
    if (e.isActor && e.contacts) { const [x, z] = clearance(e, t); s.pos = [s.pos[0] + x, s.pos[1], s.pos[2] + z]; }
    // How much of a drink has gone, a fifth a sip, for the glass to show.
    s.drunk = 0; for (const g of e.gestures || []) if (g.do === 'drink' && t > g.at) s.drunk += .2 * smooth(clamp((t - g.at - .7) / .6));
    // Scripted orientation (a half-pipe run, a wipeout): roll pitches a rider along x, yaw replaces facing.
    for (const o of e.orient || []) if (t >= o.t0 && t < o.t1) { const r = o.fn((t - o.t0) / (o.t1 - o.t0), t); if (r.yaw != null) s.face = r.yaw; s.roll += r.roll || 0; s.fall += r.fall || 0; }
    const last = (e.orient || []).findLast(o => t >= o.t1);
    if (last?.rest && !(e.orient || []).some(o => t >= o.t0 && t < o.t1)) { const r = last.fn(1, t); if (r.yaw != null) s.face = r.yaw; s.roll += r.roll || 0; s.fall += r.fall || 0; }
    const lift = !e.isActor && carrierOf(e, t);
    // Once let go, a prop rests where it left the hands (at its own height); a hand-off starts from the last hands.
    const prev = !e.isActor && lastCarry(e, lift ? lift.at : t);
    if (prev) { const h = handsAt(prev.by, prev.until); s.pos = [h[0], s.pos[1], h[2]]; if (lift && prev.until >= lift.at - .05) s.pos = h; }
    if (lift) {
      const c = state(lift.by, t), u = smooth(min(1, (t - lift.at) / .25));
      const hands = add(c.pos, [sin(c.face) * .4, .93 * (lift.by.spec.scale ?? 1), cos(c.face) * .4]);
      s.pos = mixv(s.pos, hands, u); s.face = c.face;
    }
    // At rest: weight on one hip, the other knee soft, arms that do not match.
    const seg = e.segs.findLast(x => t >= x.t0), natural = e.isActor && e.stance && e.spec.stance !== 'none';
    const still = !natural ? 0 : min(seg ? smooth((t - seg.t1) / .5) : 1, 1 - smooth((t - ((e.segs.find(x => x.t0 > t)?.t0 ?? Infinity) - .3)) / .3));
    if (still > 0) {
      const w = weight(e.id, t, hash) * still;
      s.armL = mixv(s.armL, e.stance.armL, still); s.elbowL = lerp(s.elbowL, e.stance.elbowL, still);
      if (!rest) { s.armR = mixv(s.armR, e.stance.armR, still); s.elbowR = lerp(s.elbowR, e.stance.elbowR, still); }
      if (e.contacts && e.stance === STANCES.behind) { reach(s, 'R', HAND.back, still); reach(s, 'L', HAND.over, still); }
      if (e.contacts && e.eyeLine) {
        s.support = 1.1 * w; s.sway += .035 * w; s.twist += .05 * w; s.head[2] -= .03 * w;
        // One foot stays a little forward for good. Someone who walks keeps both on their mark, or they would skate.
        if (!e.segs.length) { const lead = hash(e.id, 26) < .5 ? 1 : 0; s.bob -= .012; s.feet = [0, 1].map(i => [i === lead ? .075 : -.03, 0]); }
      }
    }
    // Gait.
    if (e.contacts && !seg?.strafe && seg && t < seg.t1 && STEPS[seg.kind] && seg.travel > .01) {
      const w = stepsOf(e, seg, s.scale), g = w.g, ramp = w.ramp(t), a = 2 * PI * w.phase(t), sw = sin(a - .25) * ramp * (seg.backwards ? -1 : 1);
      s.feet = w.feet(t);
      if (g.lean > .2) s.crouch += .15 * ramp;
      s.support = (seg.kind === 'waddle' ? 1.1 : .3) * cos(a) * ramp; s.sway += (seg.kind === 'waddle' ? .12 : .006) * cos(a) * ramp; s.twist -= .05 * sw * (1 + g.arm); s.head[0] += .045 * sw * (1 + g.arm);
      s.lean += g.lean * ramp; s.head[1] -= g.lean * .7 * ramp;
      // Each arm goes with the other leg, the elbow folding as it comes forward.
      const arm = (k, side) => { const bend = lerp(.16, g.elbow, ramp) + .26 * max(0, k) * (g.elbow < 1 ? 1 : .6); s['elbow' + side] = bend; s['arm' + side] = [g.arm * k + .03 * ramp + bend / 2 - (g.elbow > 1 ? .25 * ramp : 0), .07 + .05 * ramp, 0]; };
      arm(sw, 'L'); if (rest) { s.armR = add(rest.slice(0, 3), [-.05 * sw, 0, 0]); s.elbowR = rest[3] ?? .5; } else arm(-sw, 'R');
    } else if (e.contacts && seg?.kind === 'hop' && t < seg.t1) {
      const time = seg.t1 - seg.t0, n = max(1, Math.round(time / .62)), each = time / n; leap(s, (t - seg.t0) % each, .12, 0, .55);
    } else if (seg && t < seg.t1 && GAIT[seg.kind] && (seg.travel > .01 || seg.kind === 'hop')) {
      const [freq, amp] = GAIT[seg.kind];
      const size = max(.01, (e.spec.scale ?? 1) * s.scale);
      const speed = seg.travel / ((seg.t1 - seg.t0) * size);
      const strength = seg.kind === 'hop' ? 1 : min(1, speed / .65);
      const ramp = strength * smooth((t - seg.t0) / .2) * smooth((seg.t1 - t) / .2);
      const cadence = seg.kind === 'hop' ? 1 : clamp(speed, .6, 1) + clamp(speed / (freq * .95) - 1, 0, .45);
      const rate = freq * cadence * (e.spec.pace || 1);
      const ph = (t - seg.t0) * rate * 2 * PI;
      const swing = amp * ramp * sin(ph) * (seg.backwards ? -1 : 1);
      s.legL = swing; s.legR = -swing;
      s.kneeL = .6 * ramp * max(0, -sin(ph)) * amp; s.kneeR = .6 * ramp * max(0, sin(ph)) * amp;
      s.armL = [-swing * .8, .1, 0]; s.armR = [swing * .8, .1, 0];
      s.elbowL = s.elbowR = lerp(.14, seg.kind === 'run' ? 1.42 : .42, ramp);
      s.bob = abs(sin(ph)) * .045 * ramp * amp * 2 - .02 * ramp;
      if (seg.kind === 'run') s.lean += .22 * ramp;
      if (seg.kind === 'waddle') s.sway = .12 * ramp * sin(ph);
      if (seg.kind === 'sneak') { s.crouch = .18 * ramp; s.lean += .3 * ramp; }
      if (seg.kind === 'march') { s.armL = [-swing * 1.5, .1, 0]; s.armR = [swing * 1.5, .1, 0]; }
      if (seg.kind === 'hop') { s.pos[1] += abs(sin(ph)) * .35 * ramp; s.squash *= 1 + .15 * cos(2 * ph) * ramp; }
    } else if (seg && t < seg.t1 && seg.kind === 'fly' && !seg.curve) s.pos[1] += .06 * sin(t * 4);
    if (e.contacts) s.bob -= max(0, e.segs.reduce((q, x) => STEPS[x.kind] && !x.strafe && x.travel > .01 ? max(q, hipSink(e, x, t, s.scale)) : q, 0) - s.crouch);
    // Sitting.
    const sit = keyed(e.keys.sit, t, e.spec.sitting ? 1 : 0);
    if (sit && natural) { s.support = 0; s.sway *= 1 - sit; }
    if (sit && e.contacts) {
      // Down onto the nearest seat, facing as it faces: hips back and chest forward on the way, then upright. With no
      // seat in reach they sit at chair height, and rehearsal says so.
      const size = (e.spec.scale ?? 1) * s.scale, place = seatFor(e, s.pos, t), top = place ? (place.at[1] - s.pos[1]) / size : .47;
      const hip = clamp(top + .085, .3, .92), thigh = Math.acos(clamp((hip - .512 - max(0, top - .54)) / .433, -.3, .62)), way = sin(PI * sit);
      const from = s.pos;
      // A stool turns, so whoever sits on one can swing towards a neighbour; a chair holds them square.
      if (place) { const off = wrap(s.face - place.face), most = place.turns ? 1.15 : .3; s.pos = mixv(s.pos, [place.at[0], s.pos[1], place.at[2]], sit); s.face += (abs(off) > 2 ? -off : clamp(off, -most, most) - off) * smooth(sit * 1.6); }
      // The feet stay on the floor: each takes one short step back as the hips go, or up to the rail of a high seat.
      const back = place ? max(0, hypot(place.at[0] - from[0], place.at[2] - from[2])) / size : 0, up = clamp(top - .54, 0, .34), out = .433 * sin(thigh) + .02;
      s.crouch += (.945 - hip) * sit;
      s.feet = [0, 1].map(i => {
        const go = smooth((sit - (i ? .38 : .08)) / .5), start = s.feet?.[i]?.[0] ?? 0, z = start + (out + (i ? .05 : -.03) - back - start) * go + back * sit;
        return [z, max(up * go, .07 * sin(PI * go) * min(1, back * 3)), 0];
      });
      s.lean += .55 * way - .06 * sit; s.head[1] -= .3 * way;
      const own = e.spec.hold && e.spec.hold !== 'none', lap = (a, b, turn) => { s[a] = mixv(s[a], [.62, .02, turn], sit * .9); s[b] = lerp(s[b], .95, sit * .9); };
      lap('armL', 'elbowL', -.1); if (!own) lap('armR', 'elbowR', .1);
      // At a counter the forearms rest on it and the weight goes forward.
      if (place?.rest) { s.armL = mixv(s.armL, [.98, -.12, 0], sit); s.elbowL = lerp(s.elbowL, .82, sit); if (!own) { s.armR = mixv(s.armR, [.9, -.05, 0], sit); s.elbowR = lerp(s.elbowR, .95, sit); } s.lean += .1 * sit; s.head[1] -= .06 * sit; }
    } else if (sit) { s.feet = null; s.crouch += .39 * sit; s.legL += 1.45 * sit; s.legR += 1.45 * sit; s.kneeL += 1.45 * sit; s.kneeR += 1.45 * sit; }
    // Idle life: breathing, blinks.
    if (e.isActor) {
      const breath = .006 * sin(t * 2.1 + hash(e.id) * 6);
      if (e.contacts) s.breath = breath;
      else s.bob += breath;
      const period = 2.6 + 1.8 * hash(e.id, 2), phase = (t + hash(e.id, 3) * period) % period;
      s.blink = smooth(phase / .055) * (1 - smooth((phase - .075) / .115));
    }
    if (natural && e.eyeLine) for (const track of e.speech) {
      if (t < track.start - .4 || t > track.end + .7) continue;
      const moving = seg && t < seg.t1 ? .55 : 1, carrying = e.carries.some(c => t >= c.at && t < c.until);
      if (!carrying) talkingHands(s, track.strokes, t, { right: !e.spec.hold || e.spec.hold === 'none', left: !e.spec.holdLeft }, moving);
    }
    if (CLUBS.has(e.spec.hold) && e.contacts && s.feet !== null) {
      const near = (a, z, r) => smooth((t - a + r) / r) * smooth((z + r - t) / r);
      const going = e.segs.reduce((q, x) => STEPS[x.kind] && x.travel > .3 ? max(q, near(x.t0, x.t1, .45)) : q, 0);
      const busy = max(e.speech.reduce((q, x) => max(q, near(x.start, x.end, .5)), 0), e.gestures.reduce((q, g) => g.do === 'golf-swing' || g.do === 'putt' ? q : max(q, near(g.at, g.end, .4)), 0));
      carryClub(s, going, busy);
    }
    for (const g of e.gestures) {
      if (t < g.at || t > g.end + .4) continue;
      if (g.end <= g.at) continue;
      const attack = min(GESTURES[g.do].attack ?? .22, (g.end-g.at)*.5);
      const release = g.until != null ? smooth((g.end-t)/min(.25,(g.end-g.at)*.5)) : smooth((g.end+.35-t)/.35);
      if (release <= 0) continue;
      const env = smooth((t - g.at) / attack) * release;
      const { freeLeft } = g;
      const resting = s.armR, had = [s.reachL, s.reachR];
      if (freeLeft) { s.armR = s.armL; s.reachL = s.reachR = undefined; }
      GESTURES[g.do].pose(s, t - g.at, env, g, e);
      if (freeLeft) {
        s.armL = [s.armR[0],s.armR[1],-s.armR[2]];
        s.armR = resting;
        const flip = v => [-v[0], v[1], v[2]], other = (s.reachR || []).map(m => m.goal ? { ...m, goal: { ...m.goal, at: flip(m.goal.at), along: flip(m.goal.along), face: flip(m.goal.face) } } : m);
        s.reachL = [...(had[0] || []), ...other]; s.reachR = had[1];
      }
      const bend = GESTURES[g.do].bend;
      // Impulse response of an underdamped spring, independent of sample order.
      const age = t - g.at;
      if (e.contacts && age < 1.4) s.follow = (s.follow || 0) + .13 * exp(-5 * age) * sin(13 * age) * smooth((1.4-age)*4);
      if (bend) {
        s.elbowL = lerp(s.elbowL, bend[freeLeft ? 1 : 0], env);
        if (!freeLeft) s.elbowR = lerp(s.elbowR, bend[1], env);
      }
    }
    for (const track of e.speech) {
      if (t < track.start || t >= track.end) continue;
      speak(s, track, t);
      const beat = smooth((t-track.start)/.18) * smooth((track.end-t)/.2);
      s.head[0] += .029 * beat * sin(t * 2.3); s.head[1] += .018 * beat * sin(t * 4.1);
    }
    // Looking: the head turns within its range; the eyes take the rest.
    const lk = e.looks.filter(x => x.at <= t);
    if (lk.length) {
      const now = lk.at(-1), prev = lk.at(-2);
      const aim = x => {
        if (!x || x.target == null || t >= x.until) return [0, 0];
        const p = resolve(x.target, t, e);
        if (!p) return [0, 0];
        const eye = add(s.pos, [0, e.height * (e.eyeLine ?? (e.critter ? .78 : e.duck ? .64 : .9)) - (e.eyeLine ? s.crouch * (e.spec.scale ?? 1) : 0), 0]), d = sub(p, eye);
        return [wrap(atan2(d[0], d[2]) - s.face), -atan2(d[1], hypot(d[0], d[2]))];
      };
      const release = now.until == null ? 1 : smooth((now.until - t) / .5);
      const far = abs(aim(now)[0] - aim(prev)[0]), u = smooth((t - now.at) / (now.fast ? .2 : .34 + .3 * min(1, far)));
      const [y0, p0] = aim(prev), [y1, p1] = aim(now);
      const yaw = lerp(y0, y1, u), pitch = lerp(p0, p1, u);
      // Eyes acquire the target first, then settle as the head catches up.
      const lead = smooth((t - now.at) / (now.fast ? .05 : .12));
      // Eyes, then head, then shoulders: a big turn is shared down the spine.
      const all = clamp(.84 * yaw, -1.4, 1.4), body = e.contacts ? clamp(all * .26, -.36, .36) : 0, turn = all - body, nod = clamp(.84 * pitch, -.55, .55);
      s.head[0] += turn * release; s.twist += body * release; s.head[1] += nod * release;
      s.pupil = [clamp((lerp(y0, y1, lead) - all) * 2, -1, 1) * release, clamp((nod - lerp(p0, p1, lead)) * 2, -1, 1) * release];
    }
    if (natural && e.eyeLine) idle(s, e.id, t, hash, e.speech.some(q => t > q.start - .5 && t < q.end + .5));
    // Brief binocular refixations between holds, deterministic when seeking.
    if (e.isActor && e.contacts) {
      const cycle = t / (.69 + .42 * hash(e.id, 14)) + hash(e.id, 15);
      const beat = Math.floor(cycle), u = smooth((cycle - beat) / .065);
      for (let i = 0; i < 2; i++) {
        const offset = k => hash(e.id, 40 + 2 * k + i) - .5;
        const dart = lerp(offset(beat - 1), offset(beat), u) * (i ? .09 : .16);
        s.pupil[i] = clamp(s.pupil[i] + dart * (1 - s.blink), -1, 1);
      }
    }
    // A looked-down head on a leaning body shows the lens only hair: the two share one limit.
    if (e.eyeLine) { const down = s.head[1] + s.lean, most = .42; if (s.head[1] > 0 && down > most) s.head[1] = max(0, most - s.lean) + .2 * (min(s.head[1], down - most)); }
    return s;
  }

  // ---------- footprints ----------
  // Static props a person could walk into, as [x, z, half width, half depth]: walks route round them.
  const solids = [...obstacles];
  for (const e of entities.values()) {
    const k = e.spec.kind;
    if (e.isActor || !PROPS[k] || k === 'swarm' || e.actions.length || e.spec.hidden || e.appearAt != null) continue;
    const tb = builder(), at = e.spec.at || [0, 0], sc = e.spec.scale ?? 1;
    try {
      PROPS[k](tb, tb.node(null, M([at[0], at.length === 3 ? at[1] : 0, at.at(-1)], [0, rad(e.spec.face || 0), 0], [sc, sc, sc])),
        { ...e.spec, id: e.id, hinge: () => 0, spin: () => 0, flame: () => 0, on: () => 1, time: t => t });
    } catch { continue; }
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const o of tb.objects) {
      if (!o.fixed) continue;
      const m = o.fixed, r = o.shape === 'box' ? .5 : 1;
      for (const cx of [-r, r]) for (const cy of [o.shape === 'lathe' ? 0 : -r, r]) for (const cz of [-r, r]) for (let i = 0; i < 3; i++) {
        const v = m[i] * cx + m[i + 4] * cy + m[i + 8] * cz + m[i + 12];
        lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v);
      }
    }
    const w = (hi[0] - lo[0]) / 2, d = (hi[2] - lo[2]) / 2;
    // Something to bump into: knee to chest height, smaller than a room.
    if (lo[1] < 1 && hi[1] > .3 && w > .05 && d > .05 && w * d < 10) solids.push([(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2, w, d]);
  }
  // A walk that would pass through a solid goes round it, by one corner or two.
  // Other actors where they stand at time t, as footprints a walk goes round (no walking through people).
  function standing(self, t) {
    const out = [];
    for (const o of entities.values()) if (o !== self && o.isActor && !o.spec.hidden) {
      const at = o.spec.at;
      const p = o.segs?.length ? positionAt(o, t) : o.start ?? (at && [at[0], 0, at.at(-1)]);
      if (p) out.push([p[0], p[2], .26 * (o.spec.scale ?? 1), .26 * (o.spec.scale ?? 1)]);
    }
    return out;
  }
  function route(from, to, r, people = []) {
    const pad = (o) => [o[0], o[1], o[2] + r, o[3] + r];
    const inside = (p, o) => abs(p[0] - o[0]) < o[2] && abs(p[2] - o[1]) < o[3];
    const cuts = (a, b, o) => {
      let t0 = 0, t1 = 1;
      const dx = b[0] - a[0], dz = b[2] - a[2];
      for (const [p, q] of [[-dx, a[0] - (o[0] - o[2])], [dx, o[0] + o[2] - a[0]], [-dz, a[2] - (o[1] - o[3])], [dz, o[1] + o[3] - a[2]]]) {
        if (p === 0) { if (q < 0) return false; continue; }
        const t = q / p;
        if (p < 0) t0 = max(t0, t); else t1 = Math.min(t1, t);
        if (t0 > t1) return false;
      }
      return t1 - t0 > 1e-3;
    };
    const live = [...solids, ...people].map(pad).filter(o => !inside(from, o) && !inside(to, o));
    const hit = (a, b) => live.find(o => cuts(a, b, o));
    const o = hit(from, to);
    if (!o) return [to];
    const W = o[2] + .08, D = o[3] + .08, y = from[1];
    const c = [[o[0] - W, y, o[1] - D], [o[0] + W, y, o[1] - D], [o[0] + W, y, o[1] + D], [o[0] - W, y, o[1] + D]];
    const len = ps => ps.reduce((l, p, i) => l + hypot(p[0] - (i ? ps[i - 1] : from)[0], p[2] - (i ? ps[i - 1] : from)[2]), 0);
    let best = null;
    for (const p of c) if (!hit(from, p) && !hit(p, to) && (!best || len([p, to]) < len(best))) best = [p, to];
    for (let i = 0; i < 4 && !best; i++) for (const j of [(i + 1) % 4, (i + 3) % 4]) {
      const path = [c[i], c[j], to];
      if (!hit(from, c[i]) && !hit(c[j], to) && (!best || len(path) < len(best))) best = path;
    }
    return best || [to];
  }

  // ---------- build ----------
  const cast = [];
  const costumes = clock.costumes ?? wardrobe(P.cast || [], clock.castSeed);
  for (const e of entities.values()) {
    // People are their own height, which their stride and the camera both use.
    if (e.isActor) { const k = dress(e.spec, clock.castSeed, costumes); if (k.stature) e.spec = { ...e.spec, person: k.person, scale: (e.spec.scale ?? 1) * k.stature }; }
    compile(e);
    const st = t => state(e, t);
    const root = b.node(null, t => {
      if (e.spec.extra && b.stage.inTheWay?.(e, t)) return M([0, -60, 0]);
      const s = st(t), k = s.scale * (e.spec.scale ?? 1), q = s.squash;
      return M(add(s.pos, s.jitter), [s.fall, s.face + (SPINS_A_PART.has(e.spec.kind) ? 0 : s.spin), s.roll], [k / sqrt(q), k * q, k / sqrt(q)]);
    });
    const before = b.objects.length;
    if (e.isActor) {
      const k = dress(e.spec, clock.castSeed, costumes);
      e.duck = k.body === 'blob' && !!k.beak;
      cast.push(e);
      if (['person', 'robot', 'critter'].includes(k.body)) {
        e.critter = k.body === 'critter';
        e.height = (e.critter ? 1.15 : humanHeight) * k.scale;
        if (!e.critter) e.eyeLine = humanEyeLine;
        e.crown = ({ wizard: .36, chef: .2, top: .2, crown: .06, cowboy: .11, helmet: .1, 'hard-hat': .05, space: .08, fedora: .05 }[k.hat] || 0) * k.scale;
        // Wardrobe changes: each look is a whole dressing, shown from its `change` until the next.
        const looks = e.spec.looks ? [null, ...Object.keys(e.spec.looks)] : [null];
        const wearing = t => { let l = null, at = -Infinity; for (const c of e.changes) if (c.at <= t && c.at >= at) { l = c.look; at = c.at; } return l; };
        e.build = simple => looks.forEach(l => {
          const kk = l ? dress({ ...e.spec, ...e.spec.looks[l] }, clock.castSeed, costumes) : k;
          const n = looks.length > 1 ? b.node(root, t => wearing(t) === l ? M() : M([0, -50, 0], undefined, [1e-3, 1e-3, 1e-3])) : root;
          character(b, n, { ...kk, simple }, st);
        });
        continue;
      }
      e.height = character(b, root, k, st);
    } else {
      const kind = e.spec.kind;
      if (!PROPS[kind]) throw Error(`Unknown prop "${kind}"; use ${Object.keys(PROPS).join(', ')}`);
      if (kind === 'swarm' && e.spec.appear) {
        // Members arrive between two cues; an exponential curve doubles them at a steady rate.
        const a = cue(e.spec.appear.at, 0), z = cue(e.spec.appear.until, a + 2), n = e.spec.members;
        e.spec.shown = t => {
          const u = clamp((t - a) / max(1e-3, z - a));
          return e.spec.appear.curve === 'linear' ? u * n : e.spec.appear.curve === 'smooth' ? smooth(u) * n : u <= 0 ? 0 : Math.pow(n + 1, u) - 1;
        };
      }
      if (kind === 'swarm') e.spec.bobAt = t => keyed(e.keys.bob, t, e.spec.bob ?? 0);
      e.height = PROPS[kind](b, root, { ...e.spec, id: e.id, hinge: t => st(t).hinge, spin: t => st(t).spin, flame: t => st(t).power, on: t => st(t).power || (e.spec.power == null ? 1 : 0), time: t => t * (e.spec.rate ?? 1) });
    }
    if (!e.isActor) e.height *= e.spec.scale ?? 1;
    finish(e, before);
  }
  function finish(e, before, segments) {
    for (const o of b.objects.slice(before)) {
      if (!e.isActor && !o.fixed && solid(o)) furniture.push({ id: e.id, o });
      if (segments) o.segments = o.shape === 'sphere' ? min(segments, 24) : min(segments, 20);
      const base = o.glow;
      o.glow = t => (typeof base === 'function' ? base(t) : base) + state(e, t).glow;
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
    const single = list.length === 1 ? list[0] : null;
    return { point: c, height, face, span, single, drop: single?.build ? state(single, t).crouch * (single.spec.scale ?? 1) : 0 };
  }
  // Catmull-Rom through the points, by uniform segment.
  const glide = (pts, u) => {
    if (pts.length === 1) return pts[0].slice();
    const n = pts.length - 1, f = clamp(u) * n, i = Math.min(n - 1, Math.floor(f)), v = f - i;
    const p0 = pts[max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
    return p1.map((_, k) => .5 * (2 * p1[k] + (p2[k] - p0[k]) * v + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * v * v + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * v * v * v));
  };
  // Someone who turns as the shot begins is framed for where they end up facing, not for where they were.
  const settled = (s, anchor) => anchor.single?.isActor && !s.locked ? subject(s.on, min(s.t0 + .55, (s.t0 + s.t1) / 2)).face : anchor.face;
  // A framing set on the shot's first frame loses an actor who then walks, sits or falls out of it. The operator goes
  // with them, unless the shot is `locked` or placed by hand.
  function roams(s) {
    if (s.roams != null) return s.roams;
    s.roams = false;
    if (s.locked || s.from || s.path || s.pov || s.ots || typeof s.on !== 'string' || !entities.get(s.on)?.isActor) return false;
    const a = subject(s.on, s.t0 + 1e-4), room = .3 * (SIZES[s.size || 'medium'] || SIZES.medium)[0] * a.height;
    for (let i = 1; i <= 6; i++) {
      const b = subject(s.on, lerp(s.t0, s.t1, i / 6) - 1e-4);
      if (hypot(...sub(b.point, a.point)) + 2 * abs((b.drop || 0) - (a.drop || 0)) > room) // a sinking face meets the captions first
        s.roams = true;
    }
    return s.roams;
  }
  function shotPose(s, t) {
    const u = clamp((t - s.t0) / max(1e-6, s.t1 - s.t0));
    // A move may be a list ("move": ["track", "rise"]): each part applies.
    const mv = new Set([].concat(s.move ?? []));
    const live = s.live || ['track', 'pan', 'follow', 'lead', 'steadicam'].some(x => mv.has(x)) || s.follow || s.path;
    const at = live || roams(s) ? t : s.t0 + 1e-4;
    const subj = subject(s.on ?? [0, 1, 0], at), anchor = subject(s.on ?? [0, 1, 0], s.t0 + 1e-4);
    const [frac, , defLens] = SIZES[s.size || 'medium'] || SIZES.medium;
    let lens = s.lens ?? defLens;
    const ease = s.ease ? EASE[s.ease] || smooth : EASE.linear, m = ease(u), k = s.amount ?? 1;
    if (mv.has('snap-zoom')) lens *= 1 + (s.zoom ?? 1.4) * EASE.snap((t - s.t0 - (s.zoomAt ?? .4) * (s.t1 - s.t0)) / .22);
    if (mv.has('zoom-in')) lens *= 1 + .6 * k * m;
    let fov = 2 * Math.atan(10.125 / lens);
    const duck = subj.single?.duck;
    const animal = (subj.single?.critter || duck) && !s.from && s.aimY == null;
    const animalHead = animal && ['close','extreme-close','medium-close','medium'].includes(s.size ?? 'medium');
    let shown = s.frame ?? subj.height * (animal && s.size === 'full' ? 1.6 : animalHead ? max(frac,.72) : frac);
    if (subj.span) {
      const margin = auto ? .55 * subj.height : 0;
      shown = max(shown, max(subj.span * 1.25, subj.span + margin) / (16 / 9));
    }
    // A tall hat is part of the person: every size but a close-up makes room for it.
    const crown = subj.single?.crown || 0, close = ['close', 'extreme-close'].includes(s.size);
    if (crown && s.frame == null) shown += crown * (close ? .45 : .9);
    let d = s.distance ?? shown / (2 * tan(fov / 2) * (1 - 2 * bars));
    const [pitch0, roll0] = ANGLES[s.angle || 'eye'] || ANGLES.eye;
    // Lead backs away in front of a walker (walk-and-talk); steadicam follows behind. Both turn with them.
    let yaw = (mv.has('lead') ? subj.face : mv.has('steadicam') ? subj.face + PI : settled(s, anchor)) + rad(s.side ?? 0), pitch = s.pitch != null ? rad(s.pitch) : pitch0, roll = rad(s.roll ?? 0) + roll0;
    // Headroom: the top of the subject sits just under the top of frame, unless the shot is wide.
    const aimAt = s.aimY != null ? s.aimY * subj.height : animalHead ? subj.height * (duck ? .62 : .79) :
      animal && s.size === 'full' ? subj.height * .53 :
      subj.single?.eyeLine && close ? subj.height * subj.single.eyeLine + crown * .2 :
      // A wide stands its people on the lower third and gives the rest to the place behind them.
      max(subj.height * .45, subj.height * 1.05 + crown - shown * .45, s.from || s.path || s.distance ? 0 : .22 * shown - max(0, subj.point[1]));
    let target = add(subj.point, [0, aimAt, 0]);
    if (animalHead) target = add(target, scale([sin(subj.face),0,cos(subj.face)], (duck ? .35 : .48) * subj.height));
    if (s.aimY == null && ['close', 'extreme-close', 'medium-close', 'medium'].includes(s.size ?? 'medium')) target[1] -= subj.drop;
    // No shot is nailed down: an unmoving frame breathes in a little, or a wide slides, unless it is locked.
    const breathes = s.move == null && s.hand == null && !P.hand && !s.locked && !s.from && !s.path && !s.pov && s.t1 - s.t0 > 1.6;
    if (breathes) d *= 1 - .008 * min(5, s.t1 - s.t0) * u;
    if (mv.has('push')) d *= 1 - .22 * k * m;
    if (mv.has('pull')) d *= 1 + .45 * k * m;
    if (mv.has('orbit')) yaw += .55 * k * m;
    if (mv.has('crane-up') || mv.has('reveal')) { pitch += .4 * k * m; target[1] += .25 * subj.height * m; }
    if (mv.has('reveal')) d *= 1 + 1.1 * k * m;
    if (mv.has('crane-down')) pitch += .4 * k * (1 - m);
    if (mv.has('tilt-up')) target[1] += subj.height * (m - .5) * k;
    if (mv.has('dolly-zoom')) { const d0 = d; d *= 1 + 1.3 * k * m; fov = 2 * Math.atan(tan(fov / 2) * d0 / d); }
    const back = [sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)];
    let eye = add(target, scale(back, d));
    if (mv.has('pan')) {
      const fixed = add(add(anchor.point, [0, aimAt, 0]), scale(back, d));
      eye = fixed;
    }
    if (s.from) eye = s.from.length === 2 ? [s.from[0], 1.6, s.from[1]] : s.from.slice();
    // A camera path: the eye glides through the points over the shot (one take), aiming at the live subject.
    if (s.path) eye = glide(s.path.map(p => p.length === 2 ? [p[0], 1.6, p[1]] : p), m);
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
    if (mv.has('drift') || mv.has('truck')) { const side = norm(cross([0, 1, 0], back)); const off = scale(side, (m - .5) * 1.2 * k * max(1, d * .15)); eye = add(eye, off); target = add(target, off); }
    if (mv.has('rise')) { eye[1] += 1.6 * k * m; target[1] += .8 * k * m; }
    // Headroom from where the lens really is: a camera placed by hand, or close to one of a pair, would cut heads off.
    if (s.aimY == null && !s.locked && (s.from || s.path || subj.span) && !['extreme-close', 'insert'].includes(s.size)) {
      const half = Math.atan(tan(fov / 2) * (1 - 2 * bars)), flat = hypot(target[0] - eye[0], target[2] - eye[2]);
      for (const id of [].concat(s.on)) {
        const e = entities.get(id);
        if (!e?.build || flat < .5) continue;
        const p = state(e, at), away = hypot(p.pos[0] - eye[0], p.pos[2] - eye[2]);
        const top = p.pos[1] + (e.height * 1.06 - p.crouch * (e.spec.scale ?? 1)) * p.scale;
        if (away > .5) target[1] = max(target[1], eye[1] + flat * tan(Math.atan2(top - eye[1], away) - half * .9));
      }
    }
    // Looking room: someone in profile stands back from the edge they face. `place: "centre"` keeps them in the middle.
    if (s.place == null && subj.single?.isActor && !s.from && !s.path && !s.ots && !s.pov && !s.locked && s.size !== 'insert' && !(auto && subj.span)) {
      const sideways = sin(settled(s, anchor) - yaw), lead = Math.sign(sideways) * clamp((abs(sideways) - .25) / .6);
      const off = scale(norm(cross([0, 1, 0], norm(sub(eye, target)))), 2 * d * tan(fov / 2) * 16 / 9 * .11 * lead);
      target = add(target, off); eye = add(eye, off);
    }
    // Composition: put the subject on a third.
    if (s.place === 'left' || s.place === 'right') {
      const side = norm(cross([0, 1, 0], norm(sub(eye, target))));
      const w = 2 * d * tan(fov / 2) * 16 / 9;
      const off = scale(side, (s.place === 'left' ? 1 : -1) * w / 6);
      target = add(target, off);
      if (!s.from && !s.ots && !s.pov) eye = add(eye, off);
    }
    // Operator's hand: slow unrelated sines, scaled by the shot's lens.
    const hand = s.hand ?? (mv.has('steadicam') ? .2 : P.hand ?? 0);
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
    if (mv.has('whip')) {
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
  // A lens radius in metres: faces and inserts fall away from their backgrounds, wides hold. A focus cue opens it up.
  const apertureFor = s => apertureScale * (s.focus || s.rack ? 2 : 1) * (({ 'extreme-close': .011, close: .009, 'medium-close': .009, medium: .0085, full: .006, wide: .0025, 'extreme-wide': 0, insert: .008 })[s.size || 'medium'] ?? .008);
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
  function pose(t) {
    const r = rawPose(t), near = .08, far = 400, aspectRatio = 16 / 9;
    const back = norm(sub(r.eye, r.target));
    let h = cross([0, 1, 0], back);
    h = hypot(...h) < 1e-4 ? [1, 0, 0] : norm(h);
    const v = cross(back, h);
    const right = add(scale(h, cos(r.roll)), scale(v, sin(r.roll))), up = sub(scale(v, cos(r.roll)), scale(h, sin(r.roll)));
    const th = tan(r.fov / 2);
    // The renderer blurs from depth, so every sample shares one pinhole.
    const focus = max(near * 2, r.focus), eye = r.eye, lens = r.aperture * 540 / th;
    const dot = axis => -axis.reduce((sum, value, j) => sum + value * eye[j], 0);
    const view = [0, 1, 2].flatMap(j => [right[j], up[j], back[j], 0]).concat(dot(right), dot(up), dot(back), 1);
    const projection = [1 / (aspectRatio * th), 0, 0, 0, 0, 1 / th, 0, 0, 0, 0, -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0];
    return { eye, camera: multiply(projection, view), target: r.target, subj: r.subj, fov: r.fov, focus, lens,
      // Points at the subject and behind it, to measure how far the picture moves within one shutter.
      probe: [[0, 0, 1], [1, 0, 1], [0, 1, 1], [.9, .5, .5], [-1.6, 0, 3]].map(([x, y, z]) => add(eye, add(scale(back, -focus * z), add(scale(right, x * focus * th), scale(up, y * focus * th))))) };
  }
  // Rehearse before building the human rigs. A single detail tier for the whole
  // play keeps silhouettes stable through cuts, focus pulls and arbitrary seeks.
  const lint = true, audition = auto || P.rehearse;
  const warnings = new Map();
  const warn = (t, reason) => {
    if (warnings.size < 12 && !warnings.has(reason)) warnings.set(reason, `${sc.id} +${t.toFixed(2)}s: ${reason}`);
  };
  // Does the line from (ax, az) to (bx, bz) cross the wall segment w?
  const crosses = (ax, az, bx, bz, [cx, cz, dx, dz]) => {
    const side = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
    return side(ax, az, bx, bz, cx, cz) * side(ax, az, bx, bz, dx, dz) < 0 && side(cx, cz, dx, dz, ax, az) * side(cx, cz, dx, dz, bx, bz) < 0;
  };
  // Solid scenery as boxes with their inverse, to ask whether anything stands between the lens and a face.
  const boxed = (o, m) => {
    const half = Array(3).fill(o.shape === 'box' ? .5 : .8);
    const [a, d, g, b1, e1, h, c, f, i] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
    const A = e1 * i - f * h, B = f * g - d * i, C = d * h - e1 * g, det = a * A + b1 * B + c * C;
    return Math.abs(det) < 1e-9 ? null : { half, at: [m[12], m[13], m[14]], inv: [A, c * h - b1 * i, b1 * f - c * e1, B, a * i - c * g, c * d - a * f, C, b1 * g - a * h, a * e1 - b1 * d].map(v => v / det) };
  };
  const scenery = b.objects.filter(o => o.fixed && solid(o)).map(o => boxed(o, o.fixed)).filter(Boolean);
  // Props move and open, so they are boxed where they stand at the time.
  const propsAt = (t, but) => furniture.filter(f => !but.has(f.id)).map(f => [f.o, f.o.matrix(t)])
    .filter(([, m]) => [0, 4, 8].map(k => hypot(m[k], m[k + 1], m[k + 2])).sort((a, c) => c - a)[1] > .3).map(k => boxed(...k)).filter(Boolean);
  function screened(eye, to, props = []) {
    return [...scenery, ...props].some(({ half, at, inv }) => {
      const local = (p, o) => [0, 1, 2].map(k => inv[k * 3] * (p[0] - o[0]) + inv[k * 3 + 1] * (p[1] - o[1]) + inv[k * 3 + 2] * (p[2] - o[2]));
      const p = local(eye, at), d = local(to, eye);
      let lo = .01, hi = .96;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]) < 1e-9) { if (Math.abs(p[k]) > half[k]) return false; continue; }
        const a = (-half[k] - p[k]) / d[k], z = (half[k] - p[k]) / d[k];
        lo = max(lo, min(a, z)); hi = min(hi, max(a, z));
        if (lo > hi) return false;
      }
      return true;
    });
  }
  function rehearse(s, record) {
    let penalty = 0;
    const named = Array.isArray(s.on) ? s.on : [s.on];
    const subjects = new Set(named.flatMap(id => groups.get(id) || [id]));
    const steps = record ? max(2, Math.ceil((s.t1 - s.t0) * 4)) : 4;
    for (let i = 0; i <= steps; i++) {
      const t = lerp(s.t0, max(s.t0, s.t1 - .0001), i / steps);
      const { camera: m, eye, target } = pose(t), visible = [];
      let stands;
      // Nobody may stand between the lens and the one thing or person a shot is of. 2.6 heads is an arm's reach, 1.5 a body.
      const single = !s.ots && !s.pov && typeof s.on === 'string' && !groups.has(s.on) && !/wide$/.test(s.size) ? hypot(...sub(target, eye)) : 0;
      const [clear, reach] = entities.get(s.on)?.isActor ? [single * .6, 1.5] : [single * .85, 2.6];
      // Obstacles are furniture with no recorded height, so only a low camera can be inside one.
      if (record && lint && eye[1] < 1.1 && blocked(eye[0], eye[2], .05)) warn(t, `shot ${s.i + 1} puts the camera inside a set obstacle`);
      const spoken = sc.lines?.filter(l => l.start <= sc.vstart + t && sc.vstart + t < l.start + l.len) || [];
      const speakers = new Set(spoken.map(l => l.who));
      // Captions fill the bottom 165 pixels while a line is spoken.
      const captioned = spoken.length && sc.captions !== false && !['extreme-close', 'insert'].includes(s.size);
      for (const e of cast) {
        const p = state(e, t), [x, y, z] = p.pos, scale = p.scale * (e.spec.scale ?? 1);
        if (scale < .05) continue;
        const h = y + (e.height * (e.eyeLine ?? (e.critter ? .78 : e.duck ? .64 : .88)) + (p.bob - p.crouch) * (e.spec.scale ?? 1)) * p.scale * p.squash;
        const forward = (e.critter ? .55 : e.duck ? .33 : 0) * scale;
        const project = k => (x + forward*sin(p.face))*m[k] + h*m[k+4] + (z + forward*cos(p.face))*m[k+8] + m[k+12];
        const depth = project(3), radius = (e.eyeLine ? humanHeight * (1 - humanEyeLine) : .21) * scale;
        const r = radius * hypot(m[1], m[5], m[9]) / max(.08, depth);
        const u = project(0) / depth * 16/9, v = project(1) / depth;
        const focus = subjects.has(e.id) || speakers.has(e.id);
        if (record) {
          if (depth > 0 && abs(u) < 16/9 + r && abs(v) < 1 + r) e.pixels = max(e.pixels || 0, r * 1080);
          if (!lint || e.spec.extra) continue;
          if (blocked(x, z, .28 * scale) && !e.spec.sitting && !e.group && !(e.keys.sit && (keyed(e.keys.sit, t, 0) > 0 || e.keys.sit.some(k => k.to && abs(t - k.at) < 1.2)) && seatFor(e, state(e, t).pos, t))) warn(t, `${e.id} intersects a set obstacle`);
        }
        if (e.spec.extra) continue;  // whoever would be in the way sits the shot out
        // A lens inside a body renders its inside faces: a black or torn frame.
        // Just outside it, a body that is not the subject fills the frame with its back.
        const near = hypot(eye[0] - x, eye[2] - z), level = eye[1] > y && eye[1] < y + e.height * p.scale * 1.05;
        if (s.pov !== e.id && level && near < .26 * scale) {
          penalty += 4;
          if (record && lint) warn(t, `shot ${s.i + 1} puts the camera inside ${e.id}`);
        } else if (s.pov !== e.id && s.ots !== e.id && !subjects.has(e.id) && level && near < .7 * scale && depth > 0 && abs(u) < 16/9 + r) {
          penalty += 3;
          if (record && lint) warn(t, `${e.id} is against the lens in shot ${s.i + 1}`);
        } else if (!subjects.has(e.id) && level && depth > 0 && depth < clear && abs(u) - reach * r < .35) {
          penalty += 3;
          if (record && lint) warn(t, `${e.id} stands in front of ${s.on} in shot ${s.i + 1}`);
        }
        if (focus && depth > 0 && b.walls.some(w => crosses(eye[0], eye[2], x, z, w))) {
          penalty += 4;
          if (record) warn(t, `a wall stands between the camera and ${e.id} in shot ${s.i + 1}`);
        } else if ((record ? focus : subjects.has(e.id)) && (depth < .08 || abs(u) + r > 16/9 || abs(v) + r > 1 - 2 * bars)) {
          penalty += 4;
          // A speaker the shot does not name may be off screen: that is a reaction shot.
          if (record && subjects.has(e.id) && s.size !== 'extreme-close' && s.size !== 'insert') warn(t, `${e.id} face may be out of frame in shot ${s.i + 1}`);
        } else if (focus && !e.group && depth > 0 && (screened(eye, [x, h, z], stands ??= propsAt(t, subjects)) || (!['close', 'extreme-close'].includes(s.size) && screened(eye, [x, h - .3 * scale, z], stands)))) {
          penalty += 3;
          if (record && subjects.has(e.id)) warn(t, `scenery stands between the camera and ${e.id} in shot ${s.i + 1}`);
        } else if (subjects.has(e.id) && subjects.size === 1 && i && i < steps && !e.critter && !e.duck
          && cos(p.face + p.twist + p.head[0] - atan2(eye[0] - x, eye[2] - z)) < -.35 && !['wide', 'extreme-wide'].includes(s.size) && Math.abs(eye[1] - h) < 2.5) {
          penalty += speakers.has(e.id) ? 2 : 1; if (record && speakers.has(e.id)) warn(t, `${e.id} speaks with their back to the lens in shot ${s.i + 1}`);
        } else if (record && focus && captioned && v - (e.eyeLine ? .56 * r : 0) < CAPTION_LINE) warn(t, `${e.id} face is under the captions`);
        // Bound pairwise diagnostics for large ensembles; always check named leads.
        for (const a of visible) {
          if (record && !(e.group && a.group) && abs(h - a.h) < .55 && hypot(x - a.x, z - a.z) < .56 * (radius + a.radius) / .42)
            warn(t, `${a.id} and ${e.id} may overlap`);
          if (depth <= 0 || a.depth <= 0) continue;
          const overlap = 1 - hypot(u - a.u, v - a.v) / (r + a.r);
          if (overlap > 0 && (a.focus || focus)) {
            penalty += overlap;
            if (record && !(e.group && a.group) && overlap > .45 && (depth > a.depth ? focus : a.focus)) warn(t, `${depth > a.depth ? e.id : a.id} face may be hidden`);
          }
        }
        if (!e.group || visible.length < 48 || named.includes(e.id) || speakers.has(e.id))
          visible.push({ id: e.id, group: e.group, x, z, h, radius, depth, u, v, r, focus });
      }
    }
    return penalty;
  }
  // Continuity across a cut. Two actors define a line of action; a camera that
  // changes sides of it swaps their screen positions and their eyelines.
  const actorsOn = s => [...new Set((Array.isArray(s.on) ? s.on : [s.on]).flatMap(id => groups.get(id) || [id]))]
    .filter(id => entities.get(id)?.isActor);
  const cutPoses = (a, b) => [shotPose(a, max(a.t0, b.t0 - 1e-3)), shotPose(b, b.t0 + 1e-4)];
  function crossing(a, b) {
    if (!a || b.cut === false) return null;
    const first = actorsOn(a), second = actorsOn(b), ids = [...new Set([...first, ...second])];
    if (ids.length < 2 || !first.length || !second.length) return null;
    if (ids.length > 2) {
      // Three or more have no single line, so check what the viewer sees: two actors who share a shot,
      // are in frame on both sides of the cut and swap left and right. A single on a third actor is free.
      const views = cutPoses(a, b).map(({ eye, target, fov }) => {
        const f = norm(sub(target, eye)), edge = tan(fov / 2) * 16 / 9;
        return -f[1] > .8 ? null : ids.slice(0, 8).map(id => {
          const d = sub(positionAt(entities.get(id), b.t0), eye), depth = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
          const u = (d[2] * f[0] - d[0] * f[2]) / (depth * edge);
          return depth > .1 && abs(u) < 1 ? u : null;
        });
      });
      if (!views[0] || !views[1]) return null;
      for (let i = 0; i < views[0].length; i++) for (let j = i + 1; j < views[0].length; j++) {
        if (![first, second].some(g => g.includes(ids[i]) && g.includes(ids[j]))) continue;
        if ([views[0][i], views[0][j], views[1][i], views[1][j]].includes(null)) continue;
        const before = views[0][i] - views[0][j], after = views[1][i] - views[1][j];
        if (abs(before) > .08 && abs(after) > .08 && before * after < 0) return [ids[i], ids[j]];
      }
      return null;
    }
    const [p, q] = ids.map(id => positionAt(entities.get(id), b.t0));
    const dx = q[0] - p[0], dz = q[2] - p[2], length = hypot(dx, dz);
    if (length < .3) return null;
    // Signed distance from the line. An overhead camera has no side.
    const [sa, sb] = cutPoses(a, b).map(({ eye, target }) =>
      (eye[1] - target[1]) / hypot(...sub(eye, target)) > .8 ? 0 : (dx * (eye[2] - p[2]) - dz * (eye[0] - p[0])) / length);
    return abs(sa) > .25 && abs(sb) > .25 && sa * sb < 0 ? ids : null;
  }
  // The same subject from nearly the same angle at nearly the same size reads as a dropped frame, not a cut.
  function jumpCut(a, b) {
    if (b.cut === false || a.i < 0 || a.on == null || JSON.stringify(a.on) !== JSON.stringify(b.on)) return false;
    const [pa, pb] = cutPoses(a, b), va = sub(pa.eye, pa.target), vb = sub(pb.eye, pb.target);
    const da = hypot(...va), db = hypot(...vb);
    const size = da * tan(pa.fov / 2) / (db * tan(pb.fov / 2));
    return Math.acos(clamp(va.reduce((sum, v, k) => sum + v * vb[k], 0) / (da * db), -1, 1)) < rad(20) && size > .77 && size < 1.3;
  }
  for (const [index, s] of shots.entries()) {
    if (!cast.length) break;
    const previous = shots[index - 1];
    s.side ??= !audition && !s.from ? 0 : s.side;
    if (audition && s.side == null && !s.from && !s.path && !s.ots && !s.pov && !s.move && s.cut !== false) {
      let best = 0, cost = Infinity;
      // A pair can be shot from either side of the line between them: when the near side is blocked
      // (a back wall, a tower), the far side wins, at a small cost so the near side stays the default.
      const pair = Array.isArray(s.on) && s.on.length > 1 && typeof s.on[0] !== 'number';
      for (const side of pair ? [0, -18, 18, -35, 35, 180, 162, -162] : [0, -18, 18, -35, 35]) {
        s.side = side;
        memo.clear();
        const value = rehearse(s, false) + min(abs(side), 360 - abs(side)) * .002 + (abs(side) > 90 ? .5 : 0) + (crossing(previous, s) ? 2 : 0);
        if (value < cost) { cost = value; best = side; }
        if (!cost) break;
      }
      s.side = best;
      memo.clear();
    }
    // An angle that hides the actor, or shows only the back of whoever is speaking, swings to the nearest one that does not.
    if (s.side != null && [].concat(s.on ?? []).some(id => typeof id === 'string') && !s.locked && !s.from && !s.path && !s.ots && !s.pov && s.cut !== false) {
      const authored = s.side, cost = side => { s.side = side; s.roams = null; memo.clear(); return rehearse(s, false) + (crossing(previous, s) ? .6 : 0); };
      const first = cost(authored);
      let best = authored, least = first;
      if (first >= 2) for (const off of [20, -20, 40, -40, 65, -65, 95, -95, 130, -130, 180]) {
        const value = cost(authored + off) + abs(off) * .004;
        if (value < least - .5) { least = value; best = authored + off; }
      }
      s.side = best; s.roams = null; memo.clear();
    }
    rehearse(s, true);
    if (lint && previous) {
      const line = crossing(previous, s);
      if (line) warn(s.t0, `shot ${s.i + 1} crosses the line between ${line.join(' and ')}`);
      if (jumpCut(previous, s)) warn(s.t0, `shot ${s.i + 1} is a jump cut: change the angle by 30 degrees or the size by a step`);
    }
  }
  memo.clear();
  for (const e of cast) if (e.build) {
    const simple = e.spec.detail === 'extra' || (e.spec.detail !== 'hero' && (e.pixels || 0) < 56);
    e.contacts = !simple || !e.critter;
    const before = b.objects.length;
    e.build(simple);
    finish(e, before, simple ? 12 : 32);
  }
  // Somebody told to sit needs something under them; a mount or a carried seat is the author's own business.
  for (const e of entities.values()) if (e.keys?.sit && !e.spec.sitting) for (const k of e.keys.sit) if (k.to > .5 && e.spec && !e.critter) {
    const t = k.at + 1.2; if (b.seats.length ? !seatFor(e, state(e, t).pos, t) : true) warn(t, `${e.id} sits with no seat within reach`);
  }
  for (const message of warnings.values()) console.warn(`[blocking] ${message}`);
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
  if (P.occlusion != null) base.occlusion = P.occlusion;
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
    // Ambient occlusion grounds props and darkens creases; 0 turns the pass off.
    out.occlusion = max(0, L.occlusion ?? .8);
    const c = view.target, h = view.subj?.height || 1.7;
    // Kicker: a rim that follows the camera. It sits behind the subject, on the
    // side away from the key, so the shadow edge separates from the set on any angle.
    const kick = shots[shotAt(t)].kicker ?? P.kicker;
    if (kick) {
      const away = norm([c[0] - view.eye[0], 0, c[2] - view.eye[2]]), side = [away[2], 0, -away[0]];
      const far = (out.key?.[0] ?? 0) * side[0] + (out.key?.[2] ?? 0) * side[2] > 0 ? -.55 : .55;
      out.rim = [away[0] * .8 + side[0] * far, .45, away[2] * .8 + side[2] * far].map(v => +v.toFixed(4));
      out.rim_color = (out.rim_color ?? [.3, .4, .6]).map(v => +(v * 1.3 * (kick === true ? 1 : kick)).toFixed(4));
      out.kicker = 1;
    }
    const extent = clamp((P.shadow ?? 1) * max(4, h * 3, hypot(...sub(view.eye, c)) * .9), 3, set.extent * 2.5);
    out.shadow = [c[0], 0, c[2], extent];
    // Grain that changes every frame defeats the encoder; at 8 patterns a second it still reads as film.
    out.bars = bars; out.seed = floor(t * 8) / 8; out.exposure = L.exposure ?? 1;
    const lit = b.lamps.map(l => ({ l, p: l.at(t), on: l.on(t) * l.power })).filter(x => x.on > .01)
      .sort((a, z) => hypot(...sub(a.p, c)) - hypot(...sub(z.p, c))).slice(0, 4);
    // A soft fill beside the lens, on the shadow side, so a face reads in any mood. It goes with the shot, as a crew would move it.
    const shot = shots[shotAt(t)], who = view.subj?.single, face = who?.isActor && !who.critter && ['medium', 'medium-close', 'close', 'extreme-close'].includes(shot.size ?? 'medium');
    const fill = shot.fill ?? P.fill ?? FILL[P.mood || set.mood] ?? .7;
    if (face && fill > 0 && !out.cel && !out.palette) {
      const p = view.subj.point, to = norm([view.eye[0] - p[0], 0, view.eye[2] - p[2]]), across = [to[2], 0, -to[0]];
      const away = (out.key?.[0] ?? 0) * across[0] + (out.key?.[2] ?? 0) * across[2] > 0 ? -.75 : .75, head = who.height * (who.eyeLine ?? .8);
      const at = [p[0] + (to[0] + across[0] * away) * 1.35, p[1] + head + .35, p[2] + (to[2] + across[2] * away) * 1.35];
      const lum = clamp((out.key_color?.[0] ?? 1) * .3 + (out.key_color?.[1] ?? 1) * .6, .5, 1.8);
      lit.unshift({ l: { range: 4.5, color: [1, .96, .9] }, p: at, on: fill * lum * 1.5 });
      lit.length = min(4, lit.length);
    }
    if (out.cel || out.palette || P.space) out.haze = 0;
    out.focus = +view.focus.toFixed(3);
    out.lens = out.palette || (out.cel && !out.tilt) ? 0 : +view.lens.toFixed(2);
    out.lamps = lit.map(({ l, p, on }) => [...p.map(v => +v.toFixed(3)), l.range, ...l.color.map(v => +(v * on).toFixed(3))]);
    return out;
  }

  // ---------- titles ----------
  const titles = (P.titles || []).map(x => { if (!TITLE[x.kind || 'title']) throw Error(`play.titles: unknown kind "${x.kind}"; use ${Object.keys(TITLE).join(', ')}`); return { ...x, t0: cue(x.at, 0), t1: x.until != null ? cue(x.until) : x.kind === 'bug' ? Infinity : undefined }; });
  titles.forEach((x, i) => { x.t1 ??= (titles.slice(i + 1).find(y => y.kind === x.kind)?.t0 ?? x.t0 + (x.kind === 'statement' ? 4 : 3)); });
  function labels(p, t, m) {
    for (const x of titles) if (t >= x.t0 && t < x.t1 + .6) TITLE[x.kind || 'title'](p, x, t, m, { bars, resolve: (id, at) => resolve(id, at) });
  }
  // Per shot, never within one: whether the lens goes behind a wall, and which extras would stand in the way.
  const within = (i, ask) => { const s = shots[i], end = min(s.t1, duration); for (let k = 0; k <= 6; k++) if (ask(rawPose(lerp(s.t0 + 1e-4, max(s.t0 + 2e-4, end - 1e-3), k / 6)), lerp(s.t0, end, k / 6))) return true; return false; };
  const perShot = ask => { const seen = new Map(); return (what, t) => { const i = shotAt(t); let list = seen.get(what); if (!list) seen.set(what, list = []); return list[i] ??= within(i, (p, at) => ask(what, p, at)); }; };
  b.stage.behind = perShot(([axis, sign, at], p) => sign * (p.eye[axis] - at) > -.2);
  b.stage.inTheWay = perShot((e, p, t) => {
    const [x, , z] = state(e, t).pos, dx = p.target[0] - p.eye[0], dz = p.target[2] - p.eye[2], len = hypot(dx, dz) || 1, px = x - p.eye[0], pz = z - p.eye[2];
    const along = (px * dx + pz * dz) / len, off = abs(px * dz - pz * dx) / len;
    // From above only a head right under the lens is in the way.
    if (p.eye[1] > 2.6) return along > 0 && along < 1.6 * p.eye[1] && off < .6 * along + .4;
    return hypot(px, pz) < 1.2 || along > 0 && along < len - .5 && off < .35 + .14 * along;
  });
  return { objects: b.objects, people: b.people, extras: b.extras, rig: { arm: RIG.arm, fore: RIG.arm, thigh: RIG.thigh, shin: RIG.shin }, plan: { pose, shutter, adaptive: P.adaptive !== false }, light: lightAt, labels };
}

const hexRGB = c => c.slice(1).match(/../g).map(n => parseInt(n, 16) / 255);

// ---------- gestures ----------
// pose(state, seconds since start, envelope 0-1, action, entity)
const osc = (tau, hz) => sin(tau * hz * 2 * PI);
// A hand to the face, or to the other hand. The arm solves for the place itself, so it fits everybody. A creature or a
// blob has no such reach and just lifts the arm.
const touch = (s, q, where, by, apart = 0) => {
  (s['reach' + q] ||= []).push({ where, by, apart });
  s['arm' + q] = mixv(s['arm' + q], where === 'clap' ? [1.25, -.2, 0] : [1.7, .1, 0], by * .5);
};
// Where the hands and the shaft go through a stroke, from the top of the backswing (-1) to the finish (1): the lower
// hand in the trunk's space, the shaft in the player's.
const SWING = [[[-.15, .56, .2], [.75, .1, -.5]], [[-.14, .24, .36], [-.75, .55, .25]], [[0, .08, .33], [0, -.76, .65]], [[.14, .24, .36], [.75, .55, .25]], [[.15, .56, .2], [-.6, .05, -.75]]];
const PUTT = [[[-.09, .07, .34], [-.2, -.8, .5]], [[-.045, .06, .34], [-.1, -.8, .5]], [[0, .055, .34], [0, -.8, .5]], [[.045, .06, .34], [.1, -.8, .5]], [[.09, .07, .34], [.2, -.8, .5]]];
function grip(s, path, v, by, low) {
  const len = q => hypot(...q) || 1, norm3 = q => q.map(x => x / len(q)), x = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const at = (w, c) => { const q = clamp((w + 1) * 2, 0, 4), i = min(3, Math.floor(q)), f = q - i, k = n => path[clamp(n, 0, 4)][c];
    return [0, 1, 2].map(a => { const [p0, p1, p2, p3] = [k(i - 1)[a], k(i)[a], k(i + 1)[a], k(i + 2)[a]]; return p1 + .5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0))); }); };
  const hand = at(v, 0), dir = norm3(at(v, 1)), a = norm3(at(v - .04, 1)), b = norm3(at(v + .04, 1)), moved = b.map((q, i) => q - a[i]), off = moved.reduce((q, m, i) => q + m * dir[i], 0), face = norm3(moved.map((q, i) => q - dir[i] * off));
  const along = norm3(x(dir, face).map((q, i) => .55 * q + .7 * dir[i])), fingers = [1.3, 1.25, .8, 0];
  hands(s, hand, dir, face, by, low, true);
}
// One or both hands on a shaft. A new hold takes over from the one before it, so the club is never let go between them.
function hands(s, hand, dir, face, by, low, both) {
  const X = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], n = q => { const l = hypot(...q) || 1; return q.map(v => v / l); };
  const along = n(X(dir, face).map((q, i) => .55 * q + .7 * dir[i])), fingers = [1.3, 1.25, .8, 0];
  const over = (was, goal) => was?.goal ? { by: max(was.by, by), goal: { ...goal, at: mixv(was.goal.at, goal.at, by), along: n(mixv(was.goal.along, goal.along, by)), face: n(mixv(was.goal.face, goal.face, by)) } } : { by, goal };
  s.touchR = over(s.touchR, { at: hand, along, face, fingers });
  if (both) s.touchL = over(s.touchL, { at: hand.map((q, i) => q - dir[i] * .085), along, face: face.map(q => -q), fingers });
  s.aim = s.aim ? { dir: n(mixv(s.aim.dir, dir, by)), low: lerp(s.aim.low, low, by), by: max(s.aim.by, by) } : { dir, low, by };
}
// A club at rest stands on the grass under both hands, or one while the other talks; on the move it rides on the shoulder.
const CLUBS = new Set(['driver', 'club', 'iron', 'putter', 'golf-club']);
function carryClub(s, going, busy) {
  hands(s, [0, .03, .27], [.02, -.97, .22], [1, 0, 0], 1, 1, false);
  if (busy < 1) s.touchL = { by: 1 - busy, goal: { at: [.012, .075, .262], along: [-.8, -.45, .3], face: [-.2, -.9, -.35], fingers: [.9, .9, .6, 0] } };
  if (going > 0) { s.touchL = s.touchL && { ...s.touchL, by: s.touchL.by * (1 - going) }; hands(s, [-.155, .33, .2], [.03, .5, -.86], [1, 0, 0], going, 0, false); }
}
// Hands sent to a place, for anyone with arms that can be aimed; `other` poses a creature or a blob instead.
const send = (s, a, e, right, left, move, turn, other) => {
  if (!a?.contacts) return other?.();
  if (right) reach(s, 'R', HAND[right], e, move, turn); if (left) reach(s, 'L', HAND[left], e, move, turn);
};
const both = (s, e, pose) => { s.armL = mixv(s.armL, pose, e); s.armR = mixv(s.armR, pose, e); };
export const GESTURES = {
  // Stage combat and big physical beats. The sword (or whatever is held) is in the right hand.
  lunge: { dur: .8, attack: .1, pose: (s, u, e) => { const k = sin(clamp(u / .75) * PI) * e; s.armR = mixv(s.armR, [1.6, .05, 0], e); s.lean += .38 * k; s.crouch += .14 * k; s.legL += .7 * k; s.kneeL += .5 * k; s.legR -= .45 * k; s.twist -= .25 * k; } },
  parry: { dur: .6, attack: .06, pose: (s, u, e) => { s.armR = mixv(s.armR, [2.2, .7, .5], e); s.lean -= .12 * e; s.crouch += .06 * e; } },
  swing: { dur: .9, attack: .08, pose: (s, u, e) => { const k = smooth(clamp((u - .15) / .45)); s.armR = mixv(s.armR, [lerp(2.9, .7, k), lerp(.3, -.2, k), 0], e); s.lean += lerp(-.15, .3, k) * e; s.twist += lerp(.35, -.35, k) * e; } },
  // A golfer's full swing, target to the player's left: address, round to the right and up, strike at 1.62 s at full
  // speed, and on over the left shoulder. Both hands stay on the grip, because the arms solve for it.
  'golf-swing': { dur: 3.2, attack: .3, pose: (s, u, e) => {
    const v = u < 1.36 ? -smooth(clamp((u - .45) / .85)) : -1 + 2 * smooth(clamp((u - 1.36) / .52)), up = max(0, -v), on = max(0, v);
    grip(s, SWING, v, e, clamp(1 - abs(v) * 5));
    s.twist += v * .75 * e; s.lean += (.34 - .3 * on) * e; s.crouch += .06 * (1 - on) * e; s.support = (s.support || 0) * (1 - e) + v * .8 * e;
    s.head[0] += (.6 * up - .1 * on) * e; s.head[1] += .32 * (1 - on) * e; } },
  // A putt: bent over the ball, arms hanging together, a short pendulum stroke at .9 s.
  putt: { dur: 2.4, attack: .3, pose: (s, u, e) => {
    const k = u < .7 ? smooth(clamp((u - .2) / .5)) : u < 1.1 ? 1 - 2 * smooth(clamp((u - .7) / .4)) : -1;
    grip(s, PUTT, -k, e, 1); s.lean += .42 * e; s.crouch += .08 * e; s.head[1] += .4 * e; } },
  // A sip: the glass comes up to the mouth, tips, the head goes back, and it comes down again a little emptier.
  drink: { dur: 2.4, attack: .1, pose: (s, u, e, g, actor) => {
    if (actor?.critter) { s.lean += .5 * e; s.head[1] += .5 * e; return; }
    // A held drink is brought to the lips by the arm itself (reachFor); the head tips back to meet it.
    const k = smooth(clamp(u / .75)) * (1 - smooth(clamp((u - 1.5) / .7))) * e;
    s.sip = (s.sip || 0) + k; s.head[1] -= .2 * k; s.head[0] *= 1 - k;
    if (!['pint', 'mug', 'beaker'].includes(actor?.spec.hold)) s.armR = mixv(s.armR, [2.2, -.3, 0], k); } },
  kick: { dur: .7, attack: .05, pose: (s, u, e) => { const k = sin(clamp(u / .6) * PI) * e; s.legR -= 1.3 * k; s.lean -= .22 * k; s.armL = mixv(s.armL, [.5, .45, 0], k); s.armR = mixv(s.armR, [-.3, .4, 0], k); } },
  kneel: { dur: 2.4, attack: .35, pose: (s, u, e) => { s.crouch += .38 * e; s.legL += 1.5 * e; s.kneeL += 1.6 * e; s.legR -= .1 * e; s.kneeR += 1.5 * e; s.head[1] -= .1 * e; } },
  stagger: { dur: 1.2, attack: .05, pose: (s, u, e, g, a) => { s.lean -= (.25 + .12 * osc(u, 2.2)) * e; s.sway += .14 * e * osc(u, 1.6); s.head[1] -= .15 * e; send(s, a, e, 'guard', 'guard', [-.08, -.04 + .03 * osc(u, 1.6), .04], undefined, () => both(s, e, [.6, .6, 0])); } },
  sceptical: { dur: 1.4, pose: (s, u, e) => { s.doubt = e; s.head[2] += .12 * e; s.head[1] += .075 * e; } },
  startled: { dur: .85, attack: .07, pose: (s, u, e) => { s.surprise = e; s.mouth = max(s.mouth, .65 * e); s.head[1] -= .1 * e; } },
  // A small hello: elbow by the ribs, hand up beside the face, and the hand does the waving from the wrist.
  wave: { dur: 1.7, attack: .32, pose: (s, u, e, g, a) => { const k = osc(max(0, u - .22), 2) * smooth((u - .2) / .2); s.head[2] += .06 * e; s.head[1] += .02 * e;
    send(s, a, e, 'wave', null, [.028 * k, 0, 0], [.36 * osc(max(0, u - .27), 2) * smooth((u - .2) / .2), 0, 0], () => { s.armR = mixv(s.armR, [.25, 2.2 + .3 * k, 0], e); }); } },
  point: { dur: 1.6, attack: .3, pose: (s, u, e, g, a) => { const jab = sin(PI * clamp((u - .2) / .3)); s.twist += .08 * e; send(s, a, e, 'point', null, [0, .015 * jab, .03 * jab], undefined, () => { s.armR = mixv(s.armR, [1.5, .12, 0], e); }); } },
  shrug: { dur: 1.1, attack: .22, pose: (s, u, e, g, a) => { s.head[2] += .12 * e; s.head[1] += .03 * e; s.bob += .012 * e; send(s, a, e, 'open', 'open', [-.03, .05, -.02], undefined, () => both(s, e, [.95, .8, 0])); } },
  nod: { dur: 1.2, pose: (s, u, e) => { s.head[1] += .17 * e * (1 - cos(u * 1.7 * 2 * PI)) / 2; } },
  'shake-head': { dur: 1.1, pose: (s, u, e) => { s.head[0] += .32 * e * osc(u, 2.3); } },
  slump: { dur: 2, attack: .5, pose: (s, u, e) => { s.lean += .16 * e; s.head[1] += .3 * e; s.armL = mixv(s.armL, [-.05, .02, 0], e); s.armR = mixv(s.armR, [-.05, .02, 0], e); s.crouch += .04 * e; } },
  cheer: { dur: 1.6, attack: .26, pose: (s, u, e, g, actor) => { const k = max(0, osc(u, 1.4)) * e, dip = max(0, -osc(u, 1.4)) * e; s.head[1] -= .12 * e;
    send(s, actor, e, 'up', 'up', [0, .05 * k - .06 * dip, .02 * dip], undefined, () => both(s, e, [.25, 2.6, 0]));
    // Up on the toes and down again, with a little spring in the knees.
    if (actor.contacts && s.feet !== null) { s.crouch += .04 * dip; s.bob += .04 * k; s.feet = [0, 1].map(i => [s.feet?.[i]?.[0] ?? 0, BALL * sin(.34 * k) + ANKLE * (cos(.34 * k) - 1), .34 * k]); } else s.bob += .18 * e * abs(osc(u, 1.4)); } },
  facepalm: { dur: 1.8, attack: .4, pose: (s, u, e) => { touch(s, 'R', 'brow', e); s.head[1] += .38 * e; s.lean += .08 * e; } },
  // Typing at desk height: fingers on the keys (about .8 m), not hovering. Standing typists lean over the desk to reach it.
  type: { dur: 2, bend: [.55, .55], pose: (s, u, e) => { s.armL = mixv(s.armL, [.62 + .05 * osc(u, 5), -.24, 0], e); s.armR = mixv(s.armR, [.62 + .05 * osc(u + .1, 5.3), -.24, 0], e); s.lean += .32 * e; s.head[1] += .22 * e; } },
  carry: { dur: 2, bend: [1, 1], pose: (s, u, e) => { s.armL = mixv(s.armL, [1.25, -.22, 0], e); s.armR = mixv(s.armR, [1.25, -.22, 0], e); } },
  think: { dur: 2, attack: .4, bend: [1.3, 0], pose: (s, u, e) => { touch(s, 'R', 'chin', e); s.armL = mixv(s.armL, [.9, -.6, 0], e); s.head[2] += .1 * e; s.head[1] += .03 * e; } },
  clap: { dur: 1.5, attack: .3, pose: (s, u, e) => { const apart = .1 * abs(sin(u * 1.9 * 2 * PI)) ** .8; touch(s, 'R', 'clap', e, apart); touch(s, 'L', 'clap', e, apart); } },
  bow: { dur: 1.6, attack: .4, pose: (s, u, e) => { s.lean += .85 * e; s.head[1] += .2 * e; } },
  tremble: { dur: 1.5, attack: .05, pose: (s, u, e, g, a) => { s.jitter[0] += .012 * e * osc(u, 13); s.jitter[2] += .008 * e * osc(u, 11); send(s, a, e, 'fist', 'fist', [.05, -.06, -.06], undefined, () => both(s, e, [.4, .3, 0])); } },
  // People load, spring, hang and land; a creature or a thing squashes and stretches. `height` is in metres.
  jump: { dur: 1.35, attack: .02, pose: (s, u, e, g, actor) => {
    const span = g.end - g.at, n = max(1, Math.round(span / 1.35)), v = n > 1 ? u % (span / n) : u;
    if (actor.contacts) { if (v < 1.5) leap(s, v, g.height ?? .34, hash(actor.id, 41) < .5 ? 1 : 0); return; }
    const w = v - .1, h = max(0, sin(clamp(w / .6) * PI)); s.pos = add(s.pos, [0, .55 * h, 0]); s.squash *= v < .1 ? 1 - v * 1.6 : w > .55 && w < .7 ? .85 : 1 + .1 * h; s.armL = [.2, 1.2 * h + .1, 0]; s.armR = [.2, 1.2 * h + .1, 0]; } },
  // Both hands to the head, and looking everywhere at once.
  panic: { dur: 2, attack: .22, pose: (s, u, e, g, a) => { s.head[0] += .3 * e * osc(u, .9); s.head[1] += .06 * e; s.twist += .1 * e * osc(u, .9); s.surprise = max(s.surprise, .7 * e); s.bob += .012 * e * abs(osc(u, 2.4)); send(s, a, e, 'head', 'head', [0, .008 * osc(u, 3), 0], undefined, () => both(s, e, [.5 + .5 * osc(u, 3.1), 2.2 + .4 * osc(u, 4.3), 0])); } },
  dance: { dur: 3, pose: (s, u, e, g, a) => { const k = osc(u, 1); s.sway += .09 * e * k; s.twist += .14 * e * osc(u + .12, 1); s.bob += .03 * e * abs(osc(u, 1)); s.crouch += .03 * e; s.head[2] += .08 * e * k; if (!a?.contacts) { s.armL = mixv(s.armL, [.6 + .6 * k, 1.2, 0], e); s.armR = mixv(s.armR, [.6 - .6 * k, 1.2, 0], e); return; } reach(s, 'R', HAND.fist, e, [-.02, -.12 - .06 * k, .02 + .06 * k]); reach(s, 'L', HAND.fist, e, [-.02, -.12 + .06 * k, .02 - .06 * k]); } },
  sleep: { dur: 3, pose: (s, u, e, g, actor) => { s.head[1] += (actor.critter || actor.duck ? .23 : .5) * e; s.head[2] += .2 * e; s.blink = max(s.blink, e); s.bob += .01 * e * osc(u, .3); } },
  // Both hands out, index fingers cocked; each shot kicks the hands up and the head tips with it.
  'finger-guns': { dur: 1.8, attack: .12, pose: (s, u, e) => { const kick = .22 * max(0, 1 - ((u * 2.2) % 1) * 4); s.gun = max(s.gun || 0, e); s.armR = mixv(s.armR, [1.45 + kick, -.12, 0], e); s.armL = mixv(s.armL, [1.4 + kick * .8, -.16, 0], e); s.head[2] -= .14 * e; s.lean -= .05 * e; } },
  brush: { dur: 3, attack: .35, pose: (s, u, e) => { touch(s, 'R', 'mouth', e, .02 * osc(u, 4.5)); s.mouth = max(s.mouth, .25 * e); s.head[1] -= .06 * e; } },
  // One fist, pulled down hard.
  pump: { dur: 1.5, attack: .22, pose: (s, u, e, g, a) => { const k = smooth((u - .24) / .16) - .5 * smooth((u - .55) / .4); s.head[1] += .1 * e * k; s.crouch += .03 * e * k; s.lean += .05 * e * k; send(s, a, e, 'fist', null, [0, .1 - .16 * k, .04 - .06 * k], undefined, () => { s.armR = mixv(s.armR, [1.05, .25, 0], e); }); } },
  salute: { dur: 1.4, attack: .3, pose: (s, u, e) => { touch(s, 'R', 'temple', e); } },
  'scratch-head': { dur: 1.6, attack: .35, pose: (s, u, e) => { touch(s, 'R', 'crown', e, .014 * osc(u, 4)); s.head[2] += .14 * e; } },
  sigh: { dur: 1.4, pose: (s, u, e) => { const k = e * sin(clamp(u / 1.2) * PI); s.bob -= .03 * k; s.head[1] += .18 * k; s.armL = mixv(s.armL, [0, .02, 0], k); s.armR = mixv(s.armR, [0, .02, 0], k); } },
  // Work loops: give `until` (a line's end or later) and the job carries on under the dialogue.
  hammer: { dur: 3, bend: [.9, 1.2], pose: (s, u, e) => { const k = max(0, osc(u, 1.6)); s.armR = mixv(s.armR, [1.3 + .9 * k, .1, 0], e); s.armL = mixv(s.armL, [.9, -.2, 0], e); s.lean += .25 * e; s.head[1] += .3 * e; } },
  saw: { dur: 3, bend: [.6, 1.1], pose: (s, u, e) => { const k = osc(u, 1.3); s.armR = mixv(s.armR, [.9 + .35 * k, .1, 0], e); s.elbowR += .4 * k * e; s.lean += .3 * e; s.head[1] += .25 * e; } },
  stir: { dur: 3, bend: [.4, 1.3], pose: (s, u, e) => { s.armR = mixv(s.armR, [.95 + .12 * osc(u, 1.1), .15 + .15 * osc(u + .25, 1.1), 0], e); s.armL = mixv(s.armL, [.7, -.2, 0], e); s.head[1] += .22 * e; } },
  sweep: { dur: 3, bend: [.6, .6], pose: (s, u, e) => { const k = osc(u, .8); s.armL = mixv(s.armL, [.7 + .2 * k, -.1, 0], e); s.armR = mixv(s.armR, [.5 + .25 * k, .1, 0], e); s.twist += .2 * k * e; s.lean += .15 * e; } },
  dig: { dur: 3, bend: [.5, .8], pose: (s, u, e) => { const k = max(0, osc(u, .7)); s.lean += (.2 + .35 * k) * e; s.crouch += .1 * k * e; s.armR = mixv(s.armR, [.6 + .5 * k, .1, 0], e); s.armL = mixv(s.armL, [.8 + .3 * k, -.1, 0], e); } },
  paint: { dur: 3, bend: [.3, .5], pose: (s, u, e) => { s.armR = mixv(s.armR, [1.5 + .45 * osc(u, .9), .15, 0], e); s.head[1] -= .1 * e; } },
  scrub: { dur: 3, bend: [.4, 1.1], pose: (s, u, e) => { s.armR = mixv(s.armR, [1.05, .2 + .25 * osc(u, 2.2), 0], e); s.lean += .35 * e; s.head[1] += .3 * e; } },
  knead: { dur: 3, bend: [1.2, 1.2], pose: (s, u, e) => { const k = max(0, osc(u, 1.4)); s.armL = mixv(s.armL, [1.0 + .2 * k, -.15, 0], e); s.armR = mixv(s.armR, [1.0 + .2 * k, -.15, 0], e); s.lean += (.2 + .1 * k) * e; s.head[1] += .25 * e; } },
  // Kneeling at a job on the floor or a roof: laying tiles, planting, fixing; one hand places, the other steadies.
  'lay-tile': { dur: 3, bend: [.8, 1], pose: (s, u, e) => { const k = max(0, osc(u, .6)); s.crouch += .38 * e; s.legL += 1.5 * e; s.kneeL += 1.9 * e; s.legR -= .2 * e; s.kneeR += 1.6 * e; s.lean += .45 * e; s.armR = mixv(s.armR, [1 + .35 * k, .1, 0], e); s.armL = mixv(s.armL, [.9, -.15, 0], e); s.head[1] += .25 * e; } },
  pour: { dur: 2, bend: [.4, .5], pose: (s, u, e) => { s.armR = mixv(s.armR, [1.25, .1, -.8 * e], e); s.head[1] += .2 * e; } },
  // Manic conspiracy energy: jittering, eyes wide, jabbing at the board, words tumbling out.
  manic: { dur: 3, attack: .05, pose: (s, u, e) => { s.jitter[0] += .012 * e * osc(u, 7); s.jitter[2] += .01 * e * osc(u, 5.5); s.surprise = max(s.surprise, .8 * e); s.armR = mixv(s.armR, [1.6 + .25 * max(0, osc(u, 2.4)), .2 + .3 * osc(u, .7), 0], e); s.armL = mixv(s.armL, [.4 + .5 * abs(osc(u, 1.3)), -.6, 0], e); s.head[0] += .15 * e * osc(u, 1.9); s.lean += .1 * e * osc(u, 1.1); } },
  // On a bike: crouched over the bars, knees bent on the pedals.
  ride: { dur: 3, bend: [.7, .7], pose: (s, u, e) => { s.crouch += .22 * e; s.lean += .3 * e; s.legL += .9 * e; s.kneeL += 1.3 * e; s.legR += .5 * e; s.kneeR += 1.1 * e; s.armL = mixv(s.armL, [1.05, -.1, 0], e); s.armR = mixv(s.armR, [1.05, -.1, 0], e); } },
  // A ragdoll tumble: every limb thrown about, nothing under control.
  flail: { dur: 1.5, attack: .02, pose: (s, u, e) => { s.armL = mixv(s.armL, [1.6 * osc(u, 2.3), 1.2 + .8 * osc(u, 1.7), 0], e); s.armR = mixv(s.armR, [-1.4 * osc(u, 2.1), 1.3 + .7 * osc(u + .3, 1.9), 0], e); s.legL += 1.1 * e * osc(u, 2.6); s.legR -= 1.0 * e * osc(u + .2, 2.4); s.kneeL += .8 * e * abs(osc(u, 3)); s.kneeR += .9 * e * abs(osc(u, 2.7)); s.head[0] += .4 * e * osc(u, 3.1); s.surprise = e; } },
  // Lying where they landed: arms and legs splayed, one knee up.
  sprawl: { dur: 3, attack: .25, pose: (s, u, e) => { s.armL = mixv(s.armL, [.2, 1.5, 0], e); s.armR = mixv(s.armR, [-.1, 1.2, 0], e); s.legL -= .3 * e; s.legR += .5 * e; s.kneeR += .9 * e; s.head[2] += .3 * e; s.blink = max(s.blink, .7 * e); } },
  'lean-in': { dur: 1.8, attack: .5, pose: (s, u, e) => { s.lean += .13 * e; s.head[1] -= .08 * e; } },
  recoil: { dur: 1.1, attack: .14, pose: (s, u, e, g, a) => { const held = a?.spec?.hold && a.spec.hold !== 'none'; s.lean -= .12 * e; s.head[1] -= .06 * e; send(s, a, e * .8, held ? null : 'guard', 'guard', [0, -.03, -.04], undefined, () => both(s, e * .7, [.5, .3, 0])); } },
  peek: { dur: 1.5, pose: (s, u, e) => { s.sway += .35 * e; s.head[2] -= .2 * e; } },
  talk: { dur: 2, pose: (s, u, e, g, actor) => { if (actor.speech.some(x => x.strokes.length)) return; if (!actor.speech.length) s.mouth = max(s.mouth, e * (.3 + .7 * abs(osc(u, 3.8)))); const k = osc(u, .9); send(s, actor, e * .9, 'offer', null, [.02 * k, -.02 + .025 * osc(u, 1.3), 0], [0, .12 * osc(u + .1, 1.3), 0], () => { s.armR = mixv(s.armR, [1.3 + .2 * k, .4, 0], e * .85); }); } },
  wobble: { dur: 1, attack: .02, pose: (s, u, e) => { s.roll += .25 * exp(-3 * u) * sin(u * 18) * e; } },
  squash: { dur: .6, attack: .02, pose: (s, u, e) => { s.squash *= 1 - .35 * exp(-6 * u) * cos(u * 20) * e; } },
  bounce: { dur: 2, attack: .02, pose: (s, u, e, g, actor) => { if (actor.contacts) { const n = max(1, Math.round((g.end - g.at) / .62)); if (u < g.end - g.at) leap(s, u % ((g.end - g.at) / n), .1, 0, .55); return; } const h = abs(sin(u * 2 * PI * 1.3)); s.pos = add(s.pos, [0, .4 * h * e, 0]); s.squash *= h < .15 ? .8 : 1.05; } },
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
  // A channel logo in the corner, as broadcast television carries throughout ("LIVE" optional).
  bug(p, x, t, m, { bars }) {
    const a = smooth((t - x.t0) / .5) * smooth((x.t1 + .5 - t) / .5) * .9, y = bars * 1080 + 40, w = 26 * String(x.text).length + 40;
    p.group(1880 - w, y, 1, a, () => {
      p.rect(0, 0, w, 52, x.panel || '#15171ccc'); p.rect(0, 48, w, 4, x.colour || '#d6402e');
      p.text(x.text, 20, 8, 34, '#ffffff', { weight: 'bold' });
      if (x.live) { p.rect(-96, 0, 86, 52, '#d6402e'); p.text('LIVE', -84, 8, 34, '#ffffff', { weight: 'bold' }); }
    });
  },
  // An infomercial shout: a pulsing yellow flash with a price or phone line under it.
  flash(p, x, t) {
    const u = (t - x.t0) / .25, s = (u < 1 ? .4 + .6 * EASE.snap(u) : 1) * (1 + .05 * sin(t * 9)), a = clamp(u * 3) * smooth((x.t1 + .3 - t) / .3);
    p.group(x.x ?? 1500, x.y ?? 300, s, a, () => {
      const w = String(x.text).length * 46 + 80;
      p.rect(-w / 2 - 8, -8, w + 16, 116, '#d6402e'); p.rect(-w / 2, 0, w, 100, '#ffd21a');
      p.text(x.text, 0, 16, 66, '#c8102e', { weight: 'bold', align: 'center' });
      if (x.sub) { const w2 = String(x.sub).length * 22 + 60; p.rect(-w2 / 2, 112, w2, 52, '#15171c'); p.text(x.sub, 0, 120, 34, '#ffffff', { weight: 'bold', align: 'center' }); }
    });
  },
  stamp(p, x, t) {
    const u = (t - x.t0) / .28, s = u < 1 ? 2.2 - 1.2 * EASE.snap(u) : 1, a = clamp(u * 3) * smooth((x.t1 + .3 - t) / .3);
    p.group(x.x ?? 960, x.y ?? 640, s, a, () => { // on the chest of a medium shot, not over the face
      const w = String(x.text).length * 70 + 120;
      p.rect(-w / 2, -14, w, 150, '#00000000');
      for (const [dx, dy] of [[0, 0], [5, 0], [0, 5], [5, 5]]) p.rect(-w / 2 + dx, -14 + dy, w - 10, 6, x.colour || '#d6402e');
      p.rect(-w / 2, 126, w, 6, x.colour || '#d6402e'); p.rect(-w / 2, -14, 6, 146, x.colour || '#d6402e'); p.rect(w / 2 - 6, -14, 6, 146, x.colour || '#d6402e');
      p.text(String(x.text).toUpperCase(), 0, 8, 110, x.colour || '#d6402e', { align: 'center', weight: 'bold', maxWidth: w - 30 });
    });
  },
  tag(p, x, t, m, { resolve, bars }) {
    const at = resolve(x.on, t);
    if (!at) return;
    const anchor = project(m, add(at, [0, x.lift ?? .35, 0]));
    if (!anchor) return;
    const a = EASE.snap((t - x.t0) / .35) * smooth((x.t1 + .3 - t) / .3);
    // The whole callout stays inside the picture; one whose subject has left it is not drawn.
    const top = 1080 * bars + 16, bottom = 1080 * (1 - bars) - (bars > .05 ? 60 : 225);
    if (anchor[0] < 0 || anchor[0] > 1920 || anchor[1] < 1080 * bars - 60 || anchor[1] > 1080 * (1 - bars)) return;
    const ax = anchor[0], ay = max(anchor[1], top), w = String(x.text).length * 17 + 36, bx = clamp(ax + (x.dx ?? 40), 40, 1880 - w), by = clamp(ay + (x.dy ?? -110), top, bottom);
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
