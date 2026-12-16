// The sorting-office diorama. All cues and motion are functions of absolute time,
// so a seek (including one into the middle of a transition) needs no preroll.
const paper = '#fbf6ea', ink = '#2b1c12', felt = '#2f5b55', red = '#b3261e';
const bold = { weight: 'bold' }, center = { ...bold, align: 'center' };
const clamp = x => Math.max(0, Math.min(1, x));
const progress = (t, start, length) => clamp((t - start) / length);
const rise = (t, start, length = .55) => 1 - (1 - progress(t, start, length)) ** 4;
const smooth = x => x * x * (3 - 2 * x);
const move = (t, start, length) => smooth(progress(t, start, length));

function cue(sc, index, word, fraction) {
  const line = sc.lines?.[index];
  const match = line?.words?.find(({ w }) => w.toLowerCase().replace(/[^a-z0-9-]/g, '') === word);
  if (match) return match.start;
  if (line) return line.start + line.len * fraction;
  const count = sc.native === 'letter' ? 3 : 1;
  return sc.start + (sc.end - sc.start) * (index + fraction) / count;
}

// Panel colours. The diorama keeps the sorting office's browns and felt; every other look draws its panels from its
// own palette, so a cut from a play into the code or the checklist stays in the reel's world.
const OFFICE = { wall: '#24170f', glow: '#d4884010', rail: '#996541', wood: '#68432e', table: felt, grain: '#24170f38', stitch: '#f2d79a80',
  frame: '#5a3a24', cork: '#b88a57', fleck: '#5a3a2430', card: paper, ink, label: '#7a5a3c', rule: '#d9564a', pin: red, shine: '#ff8a7a',
  stamp: felt, knob: '#c9b79a', title: paper, kicker: '#e8c79a', bad: red };
function kit(p, look) {
  if (!look || look === 'diorama') return OFFICE;
  const { bg, ink, muted, accent, panel, good, bad } = p.theme;
  return { wall: bg, glow: accent + '0a', rail: accent, wood: accent + '24', table: accent + '24', grain: muted + '2a', stitch: accent + '66',
    frame: muted, cork: panel, fleck: muted + '1c', card: panel, ink, label: muted, rule: accent, pin: bad, shine: bad,
    stamp: good, knob: muted, title: ink, kicker: accent, bad };
}

function wall(p, light, table, k = OFFICE) {
  p.rect(0, 0, 1920, 1080, k.wall);
  for (let i = 14; i > 0; --i) p.circle(light, 220, 80 * i, k.glow);
  if (!table) return;
  const wood = table > 500;
  p.rect(0, table - 15, 1920, 16, k.rail);
  p.rect(0, table, 1920, 1080 - table, wood ? k.wood : k.table);
  for (let i = -18; i <= 18; i++) {
    if (wood) p.line(960 + i * 56, table, 960 + i * 104, 1080, 3, k.grain);
    else p.rect(15 + i * 54 + 960, table + 18, 30, 3, k.stitch);
  }
  for (let i = 0; i < 6; i++) p.rect(0, table, 1920, 8 + 9 * i, '#0000000e');
}

function stamp(p, x, y, a, draw) {
  const scale = 1 + (1 - a) * .8;
  if (a > 0) p.group(x, y, scale, a, draw);
}

function check(p, sc, t, look) {
  const k = kit(p, look);
  wall(p, 960, 330, k);
  const a = rise(t, sc.vstart + .05), title = rise(t, cue(sc, 0, 'review', .06) - .2);
  p.group(76 + 20 * a, 84, 1, a, () => p.text('BEFORE YOU APPROVE', 0, 0, 26, k.kicker, bold));
  const checks = sc.checks;
  p.group(96, 130 + 30 * (1 - title), 1, title, () => p.text(`${['One thing', 'Two things', 'Three things'][checks.length - 1]} to check`, 0, 0, 94, k.title, bold));
  const left = (1920 - (checks.length * 600 - 100)) / 2;
  checks.forEach(({ word, name, detail }, i) => {
    const [first, second = ''] = wrap(detail, 24);
    const at = cue(sc, 0, word.toLowerCase(), (i + 1) / (checks.length + 1)), drop = rise(t, at - .2, .6);
    p.group(left + i * 600, 425 + [0, 20, -5][i] - 120 * (1 - drop), 1, drop, () => {
      p.rect(28, 19, 488, 364, '#00000040', 32);
      p.poly([[40, 0], [500, 0], [500, 364], [40, 364], [0, 324], [0, 40]], k.card);
      p.circle(34, 182, 17, k.knob);
      p.circle(34, 182, 12, k.stamp);
      p.text(`0${i + 1}`, 72, 38, 25, k.label, bold);
      p.text(name, 72, 76, 62, k.ink, bold);
      p.text(first, 72, 165, 31, k.ink);
      p.text(second, 72, 204, 31, k.ink);
      stamp(p, 362, 300, rise(t, at + .25, .2), () => {
        p.rect(-110, -32, 220, 64, k.stamp, 8);
        p.rect(-105, -27, 210, 54, k.card, 4);
        p.text('CHECKED', 0, -20, 34, k.stamp, center);
      });
    });
  });
}

// Greedy word wrap into at most two lines; the card has room for no more.
function wrap(text, width) {
  const lines = [''];
  for (const w of text.split(/\s+/)) {
    const last = lines.length - 1, next = lines[last] ? `${lines[last]} ${w}` : w;
    if (next.length <= width || !lines[last] || last === 1) lines[last] = next; else lines.push(w);
  }
  return lines;
}

// Share the same quadratic path between each road and its travelling mail.
function path([x, y], [u, v], bend) {
  return a => [x + (u - x) * a, y + (v - y) * a + 4 * bend * a * (1 - a)];
}

function road(p, route, fraction = 1, color = '#c9a978') {
  for (let i = 0; i < fraction * 24; i++) {
    const from = route(i / 24), to = route(Math.min(fraction, (i + 1) / 24));
    p.line(...from, ...to, 45, color);
    p.circle(...to, 22.5, color);
  }
  for (let i = 0; i + .5 < fraction * 16; i++) p.line(...route(i / 16), ...route((i + .5) / 16), 3, '#916d42');
}

// Longest common subsequence, keeping indentation significant. Compute once
// per block, not once per rendered frame. The notice board uses the same rows.
const diffs = new WeakMap();
function diff(block) {
  if (diffs.has(block)) return diffs.get(block);
  const [a, b] = block.states.map(s => s.split(/\r?\n/));
  if ((a.length + 1) * (b.length + 1) > 4e6) throw new Error('code-diff: supply a smaller hunk, not the entire file');
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lengths[i][j] = a[i] === b[j]
      ? 1 + lengths[i + 1][j + 1] : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
  }
  const rows = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) { rows.push({ sign: '', text: a[i++] }); j++; }
    else if (j === b.length || (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])) rows.push({ sign: '-', text: a[i++] });
    else rows.push({ sign: '+', text: b[j++] });
  }
  diffs.set(block, rows);
  return rows;
}

function board(p, sc, t, look) {
  const k = kit(p, look);
  wall(p, 640, 0, k);
  const checks = cue(sc, 0, 'checks', .2), picks = cue(sc, 0, 'picks', .7);
  const block = sc.blocks?.find(b => b.block === 'code-diff');
  const rows = block ? diff(block) : [];
  const routing = block?.states[1].includes('postResizeImage') && block.states[1].includes('saveImage');
  const title = rise(t, sc.vstart + .1);
  p.group(96, 42 + 24 * (1 - title), 1, title, () =>
    p.text(routing ? 'The sorting rule, in the saga' : 'The change', 0, 0, 68, k.title, bold));
  p.rect(60, 150, 1800, 760, k.frame, 14);
  p.rect(78, 168, 1764, 724, k.cork, 6);
  for (let i = 0; i < 170; i++) p.circle(84 + i * 709 % 1744, 175 + i * i * 37 % 710, 3, k.fleck);
  function pin(y, h, at, label, draw) {
    const a = rise(t, at);
    p.group(1290, y - 40 * (1 - a), 1, a, () => {
      p.rect(9, 16, 495, h, '#00000040');
      p.rect(0, 0, 495, h, k.card);
      p.text(label, 30, 24, 27, k.label, bold);
      p.line(0, 70, 495, 70, 2, k.rule);
      draw();
      p.circle(248, 1, 13, k.pin);
      p.circle(244, -3, 5, k.shine);
    });
  }
  if (block) pin(230, 268, checks - .15, 'THE HUNK', () => {
    const added = rows.filter(row => row.sign === '+').length;
    const removed = rows.filter(row => row.sign === '-').length;
    p.text('+' + Math.round(added * rise(t, checks, .6)), 30, 85, 140, k.ink, { ...bold, maxWidth: 240 });
    p.text('−' + removed, 288, 131, 92, k.bad, { ...bold, maxWidth: 180 });
  });
  if (routing) pin(560, 235, picks - .2, 'SORTING RULE', () => {
    ['postResizeImage(id)', 'saveImage, as before'].forEach((text, i) => {
      const a = rise(t, picks + i * .35, .45);
      p.group(11 + 16 * a, 100 + i * 63, 1, a, () => {
        p.text(i ? 'FLAG OFF' : 'FLAG ON', 0, 4, 21, felt, bold);
        p.text(text, 126, 0, 27, ink, { maxWidth: 321 });
      });
    });
  });
}

function when(sc, point, fallback) {
  if (!point) return fallback;
  const [index, fraction] = point, line = sc.lines?.[index];
  return line ? line.start + fraction * line.len : sc.start + fraction * (sc.end - sc.start);
}

function tokens(lines) {
  const seen = new Map(), result = new Map();
  lines.forEach((line, row) => {
    for (const { 0: text, index } of line.matchAll(/\w+|[^\s\w]/gu)) {
      const count = (seen.get(text) || 0) + 1;
      seen.set(text, count);
      result.set(`${text}:${count}`, { text, row, column: index });
    }
  });
  return result;
}

function morph(p, states, u, size, height) {
  const phase = progress(u, .1, .78) * (states.length - 1);
  const index = Math.min(Math.floor(phase), states.length - 2);
  const a = move(phase - index, .2, .65);
  const from = tokens(states[index]), to = tokens(states[index + 1]);
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const start = from.get(key) || to.get(key), end = to.get(key) || start;
    const alpha = !from.has(key) ? a : !to.has(key) ? 1 - a : 1;
    const x = (start.column + a * (end.column - start.column)) * size * .605;
    const y = (start.row + a * (end.row - start.row)) * height;
    p.group(75 + x, y, 1, alpha, () => p.text(end.text, 0, 0, size, '#dce7f1', { mono: true }));
  }
}

function editor(p, b, u, h) {
  const states = b.states.map(state => state.replace(/\t/g, '    ').split(/\r?\n/));
  const kind = b.block, scrolling = kind === 'code-scroll', typing = kind === 'code-typing';
  const rows = kind === 'code-diff' ? diff(b) : states[0].map(text => ({ sign: '', text }));
  const focus = scrolling || kind === 'code-highlight';
  // Legacy scroll uses editor (1-based) line numbers; highlight uses array indices.
  const target = Math.min(rows.length - 1, Math.max(0, (b.line ?? (scrolling ? rows.length : 0)) - Number(scrolling)));
  const count = scrolling ? Math.min(12, rows.length) : Math.max(rows.length, ...states.map(s => s.length));
  const columns = states.reduce((n, state) => state.reduce((m, line) => Math.max(m, line.length), n), 1);
  const height = Math.min(96, (h - 166) / count), size = Math.min(height * .72, 2740 / columns);
  const scroll = scrolling ? move(u, .12, .55) * Math.min(rows.length - count, Math.max(0, target - Math.floor(count / 2))) : 0;
  const seed = [...String(b.seed ?? 0)].reduce((n, ch) => (n * 31 + ch.codePointAt(0)) | 0, 0);
  const a = rise(u, 0, .18);
  const depth = kind === 'code-3d-extrude' ? 12 + 62 * (1 - rise(u, 0, .7)) : 0;
  p.group(20 + depth, 20 + (a - 1) * 46, 1 - depth / 940, a, () => {
    if (depth) {
      p.rect(-depth, depth, 1880, h - 40, '#244667', 25);
      p.rect(-depth / 2, depth / 2, 1880, h - 40, '#6097bf', 25);
    }
    p.rect(0, 0, 1880, h - 40, '#0e1116', 25);
    p.rect(0, 0, 1880, 90, '#202833', 20);
    ['#f07178', '#ffcb6b', '#89dd9e'].forEach((c, i) => p.circle(52 + i * 40, 45, 12, c));
    p.text(b.file || b.lang || 'Code', 186, 20, 41, '#dce7f1', { mono: true, maxWidth: 1635 });
    p.group(0, 113, 1, 1, () => {
      if (kind === 'code-morph') return morph(p, states, u, size, height);
      let left = typing ? Math.floor(progress(u, .07, .78) * states[0].join('\n').length) : Infinity;
      let y = -scroll * height;
      rows.forEach(({ sign, text }, i) => {
        const row = text.replace(/\t/g, '    ');
        const entry = sign === '+' ? rise(u, .28 + .3 * i / rows.length, .25)
          : sign === '-' ? 1 - move(u, .54, .25) : 1;
        const top = y;
        y += entry * height;
        if (top < -1 || top + height > h - 165 || !entry || left < 0) return;
        const active = focus && target === i, sweep = rise(u, scrolling ? .58 : .12, .3);
        const color = sign === '+' ? '#99edb2' : sign === '-' ? '#ff9f9f' : '#dce7f1';
        const random = Math.sin((i + 1) * 173 + seed) * 12007;
        const jitter = random - Math.floor(random);
        const dissolve = kind === 'code-shader-dissolve' ? rise(u, .48 * i / rows.length + .16 * jitter, .18) : 1;
        const scatter = kind === 'code-particle-assemble' ? 1 - rise(u, jitter * .32, .52) : 0;
        const opacity = entry * dissolve * (focus && !active ? 1 - .64 * sweep : 1);
        p.group(0, top, 1, opacity, () => {
          if (sign) p.rect(12, -4, 1856, height, sign === '+' ? '#16392a' : '#471f27');
          if (active) p.rect(12, -4, 1856 * sweep, height, '#1a4273');
          if (dissolve < 1) p.rect(12, -4, 1856, height, '#255571');
          p.text(sign || String(i + 1), 103, 0, size * .8, sign ? color : '#8092aa', { mono: true, align: 'right' });
          const shown = row.slice(0, left);
          if (scatter > 0) {
            [...shown].forEach((char, j) => {
              if (char === ' ') return;
              const x = 135 + j * size * .605, phase = j * 33 + jitter * 6;
              p.circle(x + scatter * 110 * Math.cos(phase), size / 2 + scatter * 72 * Math.sin(phase), size * .12, '#78c5ff');
            });
          }
          if (shown) p.group(135, 0, 1, 1 - scatter, () => p.text(shown, 0, 0, size, color, { mono: true, maxWidth: 1710 }));
          if (typing && left <= row.length) p.rect(135 + shown.length * size * .605, 0, 4, size, '#78c5ff');
        });
        left -= row.length + 1;
      });
    });
  });
}

const blocks = new Set(['code-diff', 'code-morph', 'code-typing', 'code-highlight', 'code-scroll',
  'code-3d-extrude', 'code-particle-assemble', 'code-shader-dissolve']);

export function frame(p, sc, t, spec = {}) {
  switch (sc.native) {
    case 'check': check(p, sc, t, spec.look); break;
    case 'code': board(p, sc, t, spec.look); break;
    case undefined:
      if (sc.world?.play) break;
      throw new Error(`Frame "${sc.id}" has nothing to draw`);
    default: throw new Error(`Unknown native frame "${sc.native}"`);
  }
  for (const b of sc.blocks || []) {
    if (!blocks.has(b.block)) throw new Error(`Unsupported registry block "${b.block}"`);
    const start = when(sc, b.at, sc.vstart), end = when(sc, b.until, sc.vend);
    if (t < start || t >= end) continue;
    const [x, y, width] = b.box || [0, 0, 1920], scale = width / 1920;
    const h = Math.min(1080, (915 - y) / scale);
    if (!(scale > 0 && h > 166)) throw new Error(`${b.block}: box needs room above the caption area`);
    p.group(x, y, scale, 1, () => editor(p, b, progress(t, start, end - start), h));
  }
}
