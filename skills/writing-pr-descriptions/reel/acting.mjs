// What an actor does between the authored actions: how they stand, what their hands do while they speak and how
// they listen. Pure functions of time, so any frame can be sought.
const { sin, max, min, floor, PI } = Math;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const smooth = x => (x = clamp(x), x * x * (3 - 2 * x));
const lerp = (a, b, t) => a + (b - a) * t;
const mixv = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));

// Resting arms as [pitch, out, turn] and elbow bend. The two sides never match: symmetry reads as a shop dummy.
export const STANCES = {
  easy: { armL: [.02, .13, 0], elbowL: .3, armR: [.1, .11, 0], elbowR: .42 },
  clasp: { armL: [.56, -.27, 0], elbowL: 1.02, armR: [.6, -.27, 0], elbowR: 1.08 },
  hip: { armL: [.24, .24, -1.2], elbowL: 1.8, armR: [.06, .12, 0], elbowR: .34 },
  behind: { armL: [-.42, -.06, 0], elbowL: .5, armR: [-.46, -.06, 0], elbowR: .56 },
  attention: { armL: [0, .05, 0], elbowL: .1, armR: [0, .05, 0], elbowR: .1 }
};
// Hands on hips is a pose for a reason, so it is only ever asked for.
const NATURAL = ['easy', 'easy', 'easy', 'clasp', 'behind'];
const FORMAL = { knight: 'attention', judge: 'clasp', royal: 'clasp', guide: 'clasp', ghost: 'easy' };

export function stanceFor(spec, hash) {
  if (spec.stance && spec.stance !== 'none') {
    if (!STANCES[spec.stance]) throw Error(`${spec.id}: unknown stance "${spec.stance}"; use ${Object.keys(STANCES).join(', ')}`);
    return spec.stance;
  }
  if (FORMAL[spec.kind]) return FORMAL[spec.kind];
  // Something in either hand rules out the poses that need both.
  if ((spec.hold && spec.hold !== 'none') || spec.holdLeft || spec.robe || spec.cuffed) return 'easy';
  return NATURAL[floor(hash(spec.id, 21) * NATURAL.length)];
}

// Weight on one leg, changed every few seconds: -1 to 1.
export function weight(id, t, hash) {
  const beat = t / (4.2 + 2.6 * hash(id, 22)) + hash(id, 23), n = floor(beat);
  const side = k => ((k & 1) ? 1 : -1) * (.55 + .45 * hash(`${id}:${k}`, 24));
  return lerp(side(n - 1), side(n), smooth((beat - n) / .16));
}

// Where a hand goes, for the right one: the middle of the palm in the trunk's space (x is out to the left, y up from the
// hips, shoulders at .49), the way the fingers point, the way the palm faces, and [curl, index, thumb, spread]. Aiming
// the hand and not the arm keeps the elbow low by the ribs and lets the wrist turn, as people do.
export const HAND = {
  offer: { at: [-.17, .25, .36], along: [-.12, .14, 1], face: [.4, .9, -.1], fingers: [.34, .2, .2, .12] },
  away: { at: [-.26, .24, .33], along: [-.42, .06, .9], face: [.3, .9, 0], fingers: [.3, .2, .15, .15] },
  hold: { at: [-.15, .25, .36], along: [.12, .16, 1], face: [1, .15, 0], fingers: [.4, .3, .25, .1] },
  chop: { at: [-.12, .27, .37], along: [.08, .3, 1], face: [1, 0, 0], fingers: [.14, .1, .3, .02] },
  self: { at: [-.035, .33, .165], along: [.86, .36, .1], face: [.1, 0, -1], fingers: [.22, .18, .2, .12] },
  small: { at: [-.13, .2, .35], along: [.18, .22, 1], face: [.75, -.6, 0], fingers: [.8, .5, .55, .04] },
  open: { at: [-.22, .23, .33], along: [-.36, .04, .93], face: [.2, .96, .1], fingers: [.26, .16, .12, .18] },
  wave: { at: [-.27, .57, .25], along: [-.12, 1, .06], face: [.05, 0, 1], fingers: [.16, .1, .12, .2] },
  point: { at: [-.12, .45, .59], along: [.04, .03, 1], face: [.75, -.66, 0], fingers: [1.95, .03, .9, 0] },
  up: { at: [-.24, .97, .1], along: [.05, 1, .1], face: [.6, 0, 1], fingers: [1.95, 1.9, 1.1, 0] },
  fist: { at: [-.15, .42, .29], along: [.1, .95, .3], face: [.9, 0, -.4], fingers: [1.95, 1.9, 1.1, 0] },
  guard: { at: [-.15, .34, .3], along: [.05, .85, .4], face: [.1, -.1, 1], fingers: [.24, .16, .15, .2] },
  // Held together in the small of the back: one palm out, the other laid in it.
  back: { at: [.015, -.005, -.205], along: [.93, -.34, -.06], face: [.05, .1, -1], fingers: [.45, .4, .35, .04], pole: [1, -.15, -.7] },
  over: { at: [-.02, .0, -.24], along: [.9, -.42, .05], face: [-.05, -.1, 1], fingers: [.7, .65, .4, .04], pole: [1, -.15, -.7] },
  head: { head: 1, at: [-.115, .1, .03], along: [.45, .8, -.42], face: [1, -.25, -.1], fingers: [.45, .4, .3, .2] },
};
// Sends a hand to a goal from wherever it was by then. Goals stack, so one gesture runs into the next.
export function reach(s, side, goal, by, move = [0, 0, 0], turn = [0, 0, 0]) {
  if (!(by > 0)) return;
  const x = side === 'L' ? -1 : 1, flip = v => [v[0] * x, v[1], v[2]], sum = (p, q) => p.map((v, i) => v + q[i]);
  (s['reach' + side] ||= []).push({ by, goal: { pole: [.22, -1, -.05], ...goal, at: flip(sum(goal.at, move)), along: flip(sum(goal.along, turn)), face: flip(goal.face) } });
}
// Which hands each kind of stroke uses, right then left, and its nod.
const HANDS = { offer: ['offer', null, .03], offerLeft: [null, 'offer', .03], both: ['hold', 'hold', .05], chop: ['chop', null, .09], self: ['self', null, .04], away: [null, 'away', -.03], small: ['small', null, .05], open: ['open', 'open', -.04] };
const SELF = /^(i|i'm|i've|i'll|me|my|mine|myself)$/, NO = /^(no|not|never|nothing|nobody|none|don't|doesn't|didn't|can't|won't|isn't|wasn't)$/;
const ALL = /^(all|every|everyone|everything|everybody|both|whole|we|us|our|together)$/, THIN = /^(a|an|the|of|to|in|on|at|is|it|its|and|or|but|for|as|so|be|by|if|was|are|that|this|with|from|has|had)$/;

// One stroke on each word worth stressing, at least a second apart, so the hands punctuate and do not semaphore.
export function gesticulate(line, origin, id, hash) {
  const words = (line.words || []).filter(w => w.end > w.start);
  if (words.length < 3) return [];
  const text = String(line.text ?? words.map(w => w.w).join(' ')), question = /\?\s*$/.test(text);
  const strokes = [];
  let last = -Infinity, used;
  words.forEach(({ w, start, end }, i) => {
    const word = w.toLowerCase().replace(/[^a-z0-9']/g, '');
    const ends = i === words.length - 1;
    if (!word || THIN.test(word)) return;
    const loud = /[A-Z]{2}|\d|!/.test(w) || word.length > 6 || NO.test(word) || ALL.test(word) || SELF.test(word) || (ends && question);
    const at = start - origin + min(.08, (end - start) * .3);
    if (at - last < (loud ? 1.05 : 1.9)) return;
    let kind = ends && question ? 'open' : SELF.test(word) ? 'self' : NO.test(word) ? 'chop' : ALL.test(word) ? 'both'
      : ['offer', 'offerLeft', 'both', 'small', 'away', 'small'][floor(hash(`${id}:${text}:${i}`, 25) * 6)];
    if (kind === used) kind = kind === 'offerLeft' ? 'offer' : 'offerLeft';
    strokes.push({ at, kind, no: NO.test(word), size: loud ? 1 : .8 });
    last = at; used = kind;
  });
  const end = line.start - origin + line.len;
  // Each stroke prepares, lands on its word and is held until the next takes over or the hands go home.
  return strokes.map((s, i) => ({ ...s, from: s.at - .34, until: min(end + .1, strokes[i + 1] ? strokes[i + 1].at - .34 : s.at + 1.25) }));
}

// Adds the strokes to pose s. free says which hands are not already doing something; amount fades it all.
export function talkingHands(s, strokes, t, free, amount) {
  for (const g of strokes) {
    if (t < g.from || t > g.until + .5) continue;
    const rise = smooth((t - g.from) / .34), k = rise * (1 - smooth((t - g.until) / .5)) * amount;
    if (k <= 0) continue;
    const [R, L, nod] = HANDS[g.kind];
    // The hand lifts a little before the word, drops as it lands from the wrist, then stays still.
    const u = t - g.at, drop = g.size * (sin(PI * clamp((u + .1) / .26)) - .5 * sin(PI * clamp((u + .3) / .24)));
    const lay = (name, right) => {
      if (!name) return;
      let hand = right;
      if (!free[right ? 'right' : 'left']) { if (!free[right ? 'left' : 'right'] || (R && L)) return; hand = !right; }
      const goal = HAND[name], low = (1 - g.size) * .06 + (right ? 0 : .012);
      reach(s, hand ? 'R' : 'L', goal, k, [0, name === 'self' ? 0 : -.03 * drop - low, .01 * drop], name === 'self' ? undefined : [0, -.22 * drop, 0]);
    };
    lay(R, true); lay(L, false);
    // The head marks the word a little; the hands do the work.
    s.head[1] += (nod * .4 + .022 * sin(PI * clamp((t - g.at + .06) / .42))) * k;
    if (g.no) s.head[0] += .07 * sin((t - g.at) * 8) * k * clamp(1 - (t - g.at) / .7);
    if (g.kind === 'open') s.head[2] += .09 * k;
    s.twist += (R && !L ? .05 : L && !R ? -.05 : 0) * k;
  }
}

// Momentum. A body cannot change pose at once, so every joint is a weighted mean of where it is meant to be over the
// moments round now: moves run into one another, and nothing snaps or stops dead. Arms trail the trunk a little.
const EASED = [['armL', .2, .04], ['armR', .2, .04], ['elbowL', .2, .06], ['elbowR', .2, .06], ['head', .3, .02], ['lean', .3, 0], ['twist', .3, 0], ['sway', .3, 0], ['support', .3, 0]];
const STEP = 1 / 30;
export function eased(sample, raw, t, quick) {
  const s = { ...raw }, k = 1 - .6 * quick;
  for (const [name, reach, late] of EASED) {
    if (raw[name] == null) continue;
    const r = reach * k, mid = t - late * k, list = Array.isArray(raw[name]);
    let sum = list ? raw[name].map(() => 0) : 0, all = 0;
    for (let i = Math.ceil((mid - r) / STEP); i * STEP <= mid + r; i++) {
      const v = sample(i)[name] ?? raw[name], w = 1 + Math.cos(PI * (i * STEP - mid) / r);
      all += w; if (list) for (let j = 0; j < sum.length; j++) sum[j] += v[j] * w; else sum += v * w;
    }
    if (all > 1e-6) s[name] = list ? sum.map(v => v / all) : sum / all;
  }
  return s;
}

// The life between moves: the head is never locked. Slow drift, and now and then a glance away and back.
export function idle(s, id, t, hash, busy) {
  const wave = (n, p) => { const x = t / p + 40 * hash(id, n), i = floor(x), v = q => 2 * hash(`${id}:${q}`, n) - 1; return lerp(v(i), v(i + 1), smooth(x - i)); };
  s.head[0] += .07 * wave(61, 1.9); s.head[1] += .035 * wave(62, 2.3); s.head[2] += .05 * wave(63, 2.7);
  s.twist += .03 * wave(64, 3.4); s.lean += .012 * wave(65, 3.1);
  const span = 4.2 + 2 * hash(id, 66), n = floor(t / span), u = (t / span - n) * span, turn = 2 * hash(`${id}:${n}`, 67) - 1;
  const away = smooth((u - 1) / .45) * (1 - smooth((u - 2 - hash(id, 68)) / .5)) * (busy ? .16 : .42);
  s.head[0] += turn * away; s.head[1] += .1 * away * Math.abs(turn); s.pupil[0] = clamp(s.pupil[0] + turn * away * 1.2, -1, 1);
}
