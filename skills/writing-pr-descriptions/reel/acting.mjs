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
const NATURAL = ['easy', 'easy', 'easy', 'clasp', 'hip', 'behind'];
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

// Hands for speech: right arm, right elbow, left arm, left elbow, and a nod. Kept below the chin and clear of the lens.
const HANDS = {
  offer: [[.78, .3, 0], 1.18, null, null, .03],
  offerLeft: [null, null, [.74, .32, 0], 1.22, .03],
  both: [[.74, .36, 0], 1.12, [.7, .34, 0], 1.2, .05],
  chop: [[.92, .06, 0], 1.02, null, null, .09],
  self: [[.72, -.34, 0], 1.72, null, null, .04],
  away: [null, null, [.62, .72, 0], .74, -.03],
  small: [[.5, .16, 0], 1.05, null, null, .05],
  open: [[.68, .74, 0], .88, [.64, .7, 0], .94, -.04]
};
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
    const [armR, elbowR, armL, elbowL, nod] = HANDS[g.kind];
    // A small drop as the word lands, then stillness.
    const beat = .13 * g.size * sin(PI * clamp((t - g.at + .1) / .26));
    const lay = (arm, elbow, right) => {
      if (!arm) return;
      let hand = right;
      if (!free[right ? 'right' : 'left']) { if (!free[right ? 'left' : 'right'] || (HANDS[g.kind][0] && HANDS[g.kind][2])) return; hand = !right; }
      const A = hand ? 'armR' : 'armL', E = hand ? 'elbowR' : 'elbowL', size = lerp(.75, 1, g.size);
      s[A] = mixv(s[A], [arm[0] * size - beat, arm[1], arm[2]], k);
      s[E] = lerp(s[E], elbow - beat * .6, k);
    };
    lay(armR, elbowR, true); lay(armL, elbowL, false);
    s.head[1] += (nod + .06 * sin(PI * clamp((t - g.at + .06) / .32))) * k;
    if (g.no) s.head[0] += .1 * sin((t - g.at) * 11) * k * clamp(1 - (t - g.at) / .7);
    if (g.kind === 'open') s.head[2] += .09 * k;
    s.twist += (armR && !armL ? .05 : armL && !armR ? -.05 : 0) * k;
  }
}
