// The closing card. Every story scene is a 3D play; this is the one flat panel a reel ends on.
const white = '#ffffff';
const clamp = (x) => Math.max(0, Math.min(1, x));
const progress = (t, at, duration = 0.4) => clamp((t - at) / duration);
const out = (t, at, d) => 1 - (1 - progress(t, at, d)) ** 3;
const alpha = (c, a) =>
  c.slice(0, 7) +
  Math.round(clamp(a) * 255)
    .toString(16)
    .padStart(2, '0');
const contrast = (c) =>
  [1, 3, 5].reduce((s, i, k) => s + parseInt(c.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) > 152 ? '#10152b' : white;

function label(p, text, x, y, size, color, maxWidth, mono = false, align = 'center') {
  if (text) p.text(String(text), x, y, size, color, { maxWidth, mono, align, weight: 'bold' });
}

function plate(p, x, y, w, h, c, r = 16) {
  p.rect(x + 5, y + 10, w, h, '#0e122635', r);
  p.rect(x, y, w, h, c, r);
}

function card(p, sc, t) {
  const { ink, accent, muted, panel } = p.theme;
  const elapsed = t - sc.start;
  function words(text, y, size, color, delay, stagger) {
    const parts = text.split(' ');
    const widths = parts.map((w) => Array.from(w).reduce((n, c) => n + (/[ilt',!.]/.test(c) ? 0.32 : /[MW]/.test(c) ? 0.94 : 0.63), 0));
    const total = widths.reduce((a, b) => a + b, 0) + (parts.length - 1) * 0.28;
    size = Math.min(size, 1640 / total);
    let x = 880 - (total * size) / 2;
    parts.forEach((word, i) => {
      const u = out(elapsed, delay + stagger * i, 0.55),
        width = widths[i] * size;
      label(p, word, x + width / 2, y + 36 * (1 - u) - size * 0.57, size, alpha(color, u), width);
      x += width + 0.28 * size;
    });
    return parts.length;
  }
  const n = words(sc.text, 257, 119, ink, 0.35, 0.07);
  const w = 131 * out(elapsed, 0.52, 0.85);
  p.rect(880 - w, 353, w * 2, 10, accent, 5);
  if (sc.sub) words(sc.sub, 438, 51, muted, 0.9 + n * 0.05, 0.04);
  if (sc.start_here) {
    const u = out(elapsed, 1.6, 0.5);
    p.group(880, 576 + 21 * (1 - u), 1, u, () => {
      const w = Math.min(1450, sc.start_here.length * 19 + 284);
      plate(p, -w / 2, -43, w, 86, panel);
      p.rect(-w / 2, -43, 226, 86, accent, 15);
      label(p, 'Start here', 113 - w / 2, -19, 33, contrast(accent), 195);
      label(p, sc.start_here, 113, -18, 31, ink, w - 273, true);
    });
  }
}

export function scene(p, sc, t) {
  if (sc.type !== 'card') throw Error(`No flat scene "${sc.type}": tell the story with a frame and a play.`);
  p.group(80, 163, 1, 1, () => card(p, sc, t));
}
