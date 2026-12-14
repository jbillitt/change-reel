// Seekable choreography: derive every pose from the reel clock, never the previous frame.
const white = '#ffffff',
  navy = '#14213d',
  gold = '#ffd350',
  wood = '#70432e',
  cream = '#fff5da';
const clamp = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, u) => a + (b - a) * u;
const progress = (t, at, duration = 0.4) => clamp((t - at) / duration);
const out = (t, at, d) => 1 - (1 - progress(t, at, d)) ** 3;
const ease = (t, at, d) => {
  const u = progress(t, at, d);
  return u * u * (3 - 2 * u);
};
const windowAt = (t, start, end, fade = 0.3) => out(t, start, fade) * (1 - ease(t, end, fade));
const alpha = (c, a) =>
  c.slice(0, 7) +
  Math.round(clamp(a) * 255)
    .toString(16)
    .padStart(2, '0');
const contrast = (c) =>
  [1, 3, 5].reduce((s, i, k) => s + parseInt(c.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) > 152 ? '#10152b' : white;
const role = (p, r) =>
  ({ added: p.theme.good, changed: contrast(p.theme.bg) === white ? gold : '#ad5b0b', removed: p.theme.muted, flag: p.theme.bad })[r] ||
  p.theme.accent;

function label(p, text, x, y, size, color, maxWidth, mono = false, align = 'center') {
  if (text) p.text(String(text), x, y, size, color, { maxWidth, mono, align, weight: 'bold' });
}

function plate(p, x, y, w, h, c, r = 16) {
  p.rect(x + 5, y + 10, w, h, '#0e122635', r);
  p.rect(x, y, w, h, c, r);
}

function chip(p, text, x, y, bg, max = 400, size = 28, ink = contrast(bg)) {
  const w = Math.min(max, Math.max(80, String(text).length * size * 0.64 + 40));
  plate(p, x - w / 2, y - size, w, size * 2, bg, size / 2);
  label(p, text, x, y - size * 0.58, size, ink, w - 24, true);
}

function stroke(p, points, w, color) {
  for (let i = 1; i < points.length; i++) p.line(...points[i - 1], ...points[i], w, color);
}

function oval(p, x, y, rx, ry, color) {
  p.poly(
    Array.from({ length: 32 }, (_, i) => [x + rx * Math.cos((i * Math.PI) / 16), y + ry * Math.sin((i * Math.PI) / 16)]),
    color,
  );
}

function ring(p, x, y, r, w, c) {
  stroke(
    p,
    Array.from({ length: 41 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 20), y + r * Math.sin((i * Math.PI) / 20)]),
    w,
    c,
  );
}

function envelope(p, x, y) {
  p.rect(x - 38, y - 25, 76, 50, navy, 6);
  p.rect(x - 34, y - 21, 68, 42, cream, 4);
  stroke(
    p,
    [
      [x - 36, y - 22],
      [x, y + 5],
      [x + 36, y - 22],
    ],
    4,
    navy,
  );
}

// Arc-length parameterisation keeps the token on the drawn path through bends.
function route(points) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths.at(-1) + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const length = lengths.at(-1);
  function point(u) {
    const distance = clamp(u) * length;
    const i = lengths.findIndex((l, j) => j > 0 && l >= distance);
    return points[i].map((v, k) => lerp(points[i - 1][k], v, (distance - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1)));
  }
  function draw(p, w, color, amount = 1, dashed = false) {
    if (!amount) return;
    if (dashed) {
      for (let i = 0; i < length * amount; i += 26) p.line(...point(i / length), ...point(Math.min(amount, (i + 14) / length)), w, color);
    } else {
      stroke(p, [...points.filter((_, i) => lengths[i] < length * amount), point(amount)], w, color);
    }
  }
  return { length, point, draw };
}

function bend(x, y, x1, y1) {
  return Array.from({ length: 33 }, (_, i) => {
    const u = i / 32;
    return [lerp(x, x1, u * (1.5 - 1.5 * u + u * u)), lerp(y, y1, u * u * (3 - 2 * u))];
  });
}

function flowNode(p, n, angle, look) {
  const { r, c, kind } = n;
  const { panel } = p.theme;
  if (look === 'iso' || look === 'diorama') {
    p.poly(
      [
        [-r, -r / 2],
        [0, -r],
        [r, -r / 2],
        [r, r / 2],
        [0, r],
        [-r, r / 2],
      ],
      c,
    );
    p.poly(
      [
        [-r, -r / 2],
        [0, 0],
        [r, -r / 2],
        [0, -r],
      ],
      '#ffffff55',
    );
    p.poly(
      [
        [0, 0],
        [r, -r / 2],
        [r, r / 2],
        [0, r],
      ],
      '#00000040',
    );
  } else {
    p.circle(4, 8, r, '#00000025');
    p.circle(0, 0, r, c);
    p.circle(0, 0, r - 6, panel);
    p.circle(0, 0, r - 6, alpha(c, 0.12));
  }
  nodeIcon(p, r, kind, angle, look === 'iso' || look === 'diorama' ? contrast(c) : c, look);
}

function actor(p, c, look, t, talk, gaze, blink) {
  const color = role(p, c.role),
    skin = '#f4b78a';
  const puppet = ['paper', 'gnome95'].includes(look),
    gnome = look === 'gnome95';
  const robot = ['terminal', 'blueprint', 'notebook'].includes(look);
  for (const side of [-1, 1]) {
    p.line(side * 42, -100, side * 48, -15, 23, navy);
    p.rect(side * 53 - 34, -27, 68, 29, navy, 13);
    p.line(side * 67, -163, side * 113, -108 - (side > 0 ? 85 * talk : 0), 24, color);
    p.circle(side * 113, -108 - (side > 0 ? 85 * talk : 0), 21, puppet ? skin : navy);
  }
  if (look === 'iso') {
    p.poly(
      [
        [-96, -48],
        [-96, -256],
        [26, -213],
        [26, -5],
      ],
      color,
    );
    p.poly(
      [
        [26, -213],
        [96, -255],
        [96, -47],
        [26, -5],
      ],
      '#32345e',
    );
    p.poly(
      [
        [-96, -256],
        [-26, -298],
        [96, -255],
        [26, -213],
      ],
      '#a1b6db',
    );
    for (let i = 0; i < 20; i++) {
      const x = i % 4,
        y = Math.floor(i / 4);
      p.rect(-82 + x * 26, -230 + y * 35 + x * 9, 15, 20, (i + Math.floor(t * 8)) % 4 < talk * 4 ? gold : navy, 2);
    }
    return;
  }
  p.rect(-82, -191, 164, 138, color, 38);
  p.rect(-81, -86, 162, 23, '#00000029', 10);
  if (robot) {
    p.line(0, -300, 0, -354, 9, color);
    p.circle(0, -355, 15 + 4 * talk, color);
    p.rect(-116, -279, 232, 78, color, 20);
    p.rect(-99, -319, 198, 159, color, 30);
    p.rect(-88, -308, 176, 137, navy, 24);
    for (let i = 0; i < 5; i++) p.rect(-53 + 22 * i, -137, 14, 27, i / 5 < talk ? gold : navy, 2);
  } else if (puppet) {
    p.circle(0, -240, 99, '#482b27');
    p.circle(0, -232, 87, skin);
    if (gnome) {
      p.poly(
        [
          [-89, -230],
          [0, -63],
          [89, -230],
        ],
        cream,
      );
      p.poly(
        [
          [-102, -266],
          [31, -390],
          [102, -266],
        ],
        color,
      );
      p.rect(-102, -280, 204, 21, color, 10);
    } else {
      p.poly(
        [
          [-86, -290],
          [-85, -221],
          [-39, -278],
          [63, -269],
          [88, -220],
          [90, -297],
        ],
        '#482b27',
      );
      p.poly(
        [
          [-32, -149],
          [0, -116],
          [32, -149],
        ],
        white,
      );
    }
    p.circle(0, -222, gnome ? 21 : 8, '#df8966');
  } else {
    if (c.role === 'changed')
      p.poly(
        [
          [-121, -152],
          [0, -348],
          [121, -152],
        ],
        color,
      );
    else if (c.role === 'added') p.circle(0, -234, 107, color);
    else p.rect(-105, -330, 210, 197, color, look === 'riso' ? 4 : 45);
    p.rect(-55, -301, 110, 10, '#ffffff55', 5);
    if (c.role === 'flag') {
      p.line(0, -329, 0, -389, 6, navy);
      p.poly(
        [
          [0, -389],
          [71, -369],
          [0, -350],
        ],
        gold,
      );
    }
    label(p, { added: '+', removed: '−', changed: '~', flag: '?' }[c.role] || '{ }', 0, -130, 44, contrast(color), 100, true);
  }
  for (const side of [-1, 1]) {
    const x = 33 * side;
    if (blink) p.line(x - 14, -247, x + 14, -247, 5, robot ? color : navy);
    else {
      p.circle(x, -247, 19, robot ? color : white);
      p.circle(x + gaze, -246, 10, navy);
      p.circle(x + gaze + 3, -250, 3, white);
    }
  }
  oval(p, 0, -198, 18, 4 + 14 * talk, robot ? color : navy);
}

function cast(p, sc, t, spec) {
  const theatre = sc.stage === 'theatre',
    { ink, panel, accent } = p.theme;
  const gap = 1600 / sc.cast.length;
  const x = (id) => 80 + gap * (sc.cast.findIndex((c) => c.id === id) + 0.5);
  const last = sc.lines.at(-1),
    end = last.start + last.len + 0.1;
  let spot = x(sc.lines[0].who);
  for (const l of sc.lines) spot = lerp(spot, x(l.who), ease(t, l.start - 0.3, 0.55));
  const light = windowAt(t, sc.lines[0].start - 0.3, end, 0.5);
  if (theatre) {
    p.rect(0, 0, 1760, 690, '#241932', 15);
    for (let i = 0; i < 16; i++) p.rect(i * 110, 530, 108, 155, i % 2 ? wood : '#864d36');
    for (const x of [260, 1500])
      p.poly(
        [
          [x, 0],
          [x - 235, 560],
          [x + 235, 560],
        ],
        '#ffda8124',
      );
  } else {
    oval(p, 880, 544, 840, 95, alpha(accent, 0.11));
    p.line(30, 549, 1730, 549, 3, alpha(ink, 0.23));
  }
  p.poly(
    [
      [820, 80],
      [940, 80],
      [spot + 180, 555],
      [spot - 180, 555],
    ],
    alpha(theatre ? gold : accent, 0.13 * light),
  );
  oval(p, spot, 551, 182, 35, alpha(theatre ? gold : accent, 0.24 * light));
  sc.cast.forEach((c, i) => {
    const lines = sc.lines.filter((l) => l.who === c.id);
    const enter = lines[0]?.enter;
    const u = out(t, enter ? lines[0].start - 0.55 : sc.start + 0.25 + i * 0.1, 0.6);
    if (!u) return;
    let focus = 0,
      dim = 0,
      catchBeat = 0;
    for (const l of sc.lines) {
      focus = lerp(focus, +(l.who === c.id), ease(t, l.start - 0.25, 0.4));
      if (l.who === c.id && l.dim) dim = ease(t, l.start + l.len, 0.6);
      if (l.carry?.to === c.id) catchBeat += windowAt(t, l.start + 0.45 * l.len + 1.1, l.start + 0.45 * l.len + 1.23, 0.15);
    }
    const l = lines.find((l) => t >= l.start && t < l.start + l.len);
    const word = l?.words?.find((w) => w.start <= t && t <= w.end);
    const talk = l && (!l.words?.length || word) ? Math.abs(Math.sin((t - (word?.start ?? l.start)) * 18)) : 0;
    const scale = Math.min(1, gap / 380) * (1 + focus * 0.09 - catchBeat * 0.09);
    const opacity = u * (1 - dim * 0.46) * (1 - (1 - focus) * light * 0.4);
    p.group(x(c.id) + (enter ? 145 * (1 - u) : 0), 550 + 20 * (1 - u), 1, opacity, () => {
      oval(p, 0, 0, 120 * scale, 20 * scale, '#00000036');
      p.group(0, -9 * talk, scale, 1, () =>
        actor(
          p,
          c,
          spec.look,
          t,
          talk,
          Math.sign(spot - x(c.id)) * 6 * (1 - focus),
          Math.abs((t - sc.start - 1.3 - i * 0.9) % 3.1) < 0.075,
        ),
      );
      chip(p, c.name, 0, 57, focus > 0.5 ? role(p, c.role) : panel, gap - 15, 27, focus > 0.5 ? contrast(role(p, c.role)) : ink);
    });
  });
  for (const l of sc.lines) {
    if (l.carry) {
      const at = l.start + l.len * 0.45,
        u = ease(t, at + 0.15, 1);
      p.group(lerp(x(l.who), x(l.carry.to), u), 153 - 80 * Math.sin(Math.PI * u), 1, windowAt(t, at, at + 1.1, 0.2), () =>
        chip(p, l.carry.label, 0, 0, gold, 330),
      );
    }
    if (theatre && l.direction)
      p.group(880, 79, 1, windowAt(t, l.start - 0.4, l.start + Math.min(2.2, l.len)), () => label(p, l.direction, 0, -18, 34, cream, 1250));
  }
  if (!theatre) return;
  const width = 880 - 805 * ease(t, sc.start + 0.2, 1) * (1 - ease(t, sc.end - 0.6, 0.5));
  for (let i = 0; i < 2; i++) {
    const left = i ? 1760 - width : 0;
    p.rect(left, 0, width, 681, '#851532');
    for (let j = 0; j < width - 22; j += 48) p.rect(left + j, 0, 22, 681, '#b62039', 10);
    p.rect(left, 661, width, 9, gold);
  }
  p.rect(0, 0, 1760, 41, '#971932');
  p.rect(0, 39, 1760, 6, gold);
  for (let i = 0; i < 22; i++) p.circle(40 + i * 80, 677, 10, alpha(gold, 0.25 + 0.75 * out(t, sc.start + 0.3 + i * 0.03)));
}

function board(p, sc, t, spec) {
  const light = ['whiteboard', 'paper', 'notebook'].includes(spec.look);
  const ink = light ? navy : cream,
    mark = light ? '#e63e34' : gold;
  plate(p, 48, 5, 1664, 677, light ? '#b0b4c6' : wood);
  p.rect(64, 20, 1632, 645, light ? '#fffdf5' : '#16433e', 8);
  const step = Math.min(130, 580 / sc.lines.length);
  sc.lines.forEach((l, i) => {
    if (t < l.start) return;
    const d = Math.min(l.len * 0.72, 2.4),
      f = progress(t, l.start, d);
    const chars = Array.from(l.write),
      size = Math.min(step * 0.48, 2280 / chars.length);
    const y = 63 + step * i,
      w = chars.length * size * 0.61;
    const count = Math.floor(chars.length * f);
    label(p, chars.slice(0, count).join(''), 133, y, size, ink, count * size * 0.61, true, 'left');
    const x = 133 + w * f,
      tip = y + size * (0.72 + Math.sin(t * 43) * 0.2);
    p.group(x, tip, 1, 1 - ease(t, l.start + d + 0.05, 0.2), () => {
      p.line(0, 0, 63, -30, 17, ink);
      p.line(42, -20, 68, -32, 18, mark);
      for (let j = 0; j < 6; j++) p.circle(-j * 5, 7 + ((t * 120 + j * 13) % 28), 2, alpha(ink, 0.5));
    });
    if (l.box)
      route([
        [112, y - 8],
        [120 + w / 2, y - 16],
        [w + 158, y - 9],
        [w + 152, y + size + 18],
        [119, y + size + 20],
        [112, y - 13],
      ]).draw(p, 5, mark, ease(t, l.start + d + 0.1, 0.7));
  });
  p.rect(1420, 630, 158, 35, '#42404c', 5);
  p.rect(1420, 630, 158, 9, '#96969c', 5);
}

function code(p, sc, t) {
  const { panel, ink, muted, good, bad } = p.theme;
  let file = sc.file,
    at = sc.start + 0.35,
    start = 0;
  sc.lines.forEach((l, i) => {
    if (l.file && t >= l.start - 0.1) {
      file = l.file;
      at = l.start - 0.1;
      start = i;
    }
  });
  const next = sc.lines.findIndex((l, i) => i > start && l.file);
  const rows = sc.lines
    .slice(start, next < 0 ? undefined : next)
    .flatMap((l) => l.diff.map((text, j) => ({ text, at: l.start + 0.15 + j * 0.12 })));
  const pitch = Math.min(72, 558 / rows.length);
  plate(p, 20, 0, 1720, 690, panel, 23);
  p.rect(20, 0, 1720, 90, alpha(ink, 0.08), 20);
  [bad, gold, good].forEach((c, i) => p.circle(68 + i * 33, 45, 10, c));
  const f = progress(t, at, Math.min(1, file.length * 0.025));
  label(p, file.slice(0, Math.round(file.length * f)), 185, 24, 33, ink, 1180, true, 'left');
  const stats = out(t, sc.start + 0.9, 1.2);
  label(p, '+' + Math.round(stats * (sc.stats?.add || 0)), 1470, 24, 32, good, 132, true);
  label(p, '−' + Math.round(stats * (sc.stats?.del || 0)), 1630, 24, 32, bad, 132, true);
  const opacity = next < 0 ? 1 : 1 - ease(t, sc.lines[next].start - 0.25, 0.15);
  rows.forEach(({ text, at }, i) => {
    const u = out(t, at, 0.35);
    if (!u) return;
    const c = text[0] === '+' ? good : text[0] === '-' ? bad : null;
    const size = Math.min(36, pitch * 0.71),
      y = (pitch - size) * 0.4;
    p.group(40 - 18 * (1 - u), 110 + i * pitch, 1, opacity * u, () => {
      if (c) {
        p.rect(0, 0, 1680, pitch - 2, alpha(c, 0.14), 5);
        p.rect(0, 0, 6, pitch - 2, c);
      }
      label(p, `${i + 1}`, 68, y, size * 0.92, muted, 60, true, 'right');
      label(p, text[0], 111, y, size, c || muted, 40, true);
      label(p, text.slice(1), 150, y, size, ink, 1500, true, 'left');
    });
  });
}

function user(p, sc, t) {
  const { panel, ink, accent, muted, good } = p.theme,
    s = sc.screen;
  const click = sc.lines.findLast((l) => l.show === 'after' && t >= l.start)?.start ?? Infinity;
  const u = out(t, sc.start + 0.3),
    v = out(t, sc.start + 0.45);
  p.group(306, 312 + 24 * (1 - u), 1, u, () => {
    p.circle(0, 0, 158, alpha(accent, 0.15));
    p.circle(0, 0, 124, accent);
    label(p, sc.persona.initials, 0, -53, 90, contrast(accent), 205);
    chip(p, sc.persona.label, 0, 223, panel, 500, 31, ink);
  });
  p.group(615 + 35 * (1 - v), 68, 1, v, () => {
    plate(p, 0, 0, 1070, 558, panel, 25);
    p.rect(0, 0, 1070, 14, accent, 6);
    label(p, s.title, 68, 70, 51, ink, 930, false, 'left');
    p.line(68, 164, 1002, 164, 3, alpha(muted, 0.3));
    const changed = out(t, click + 1.05, 0.45);
    p.group(284, 258, 1, 1 - ease(t, click + 0.9, 0.18), () => chip(p, s.before, 0, 0, muted, 440, 34));
    p.group(284, 258, 1.16 - 0.16 * changed, changed, () => chip(p, s.after, 0, 0, good, 440, 34));
    if (s.action)
      p.group(285, 432, 1 - 0.08 * windowAt(t, click + 0.78, click + 0.88, 0.1), 1, () => {
        p.rect(-217, -51, 434, 102, accent, 15);
        label(p, s.action, 0, -22, 37, contrast(accent), 396);
      });
    const cursor = ease(t, click, 0.75),
      ripple = out(t, click + 0.8, 0.6);
    if (ripple > 0 && ripple < 1) ring(p, 324, 437, 18 + ripple * 90, 7, alpha(accent, 1 - ripple));
    p.group(lerp(914, 324, cursor), lerp(296, 437, cursor), 1, windowAt(t, click, click + 1.8, 0.15), () => {
      p.poly(
        [
          [0, 0],
          [0, 70],
          [19, 53],
          [33, 82],
          [51, 74],
          [37, 46],
          [62, 46],
        ],
        white,
      );
      p.poly(
        [
          [5, 10],
          [5, 59],
          [21, 45],
          [36, 76],
          [45, 72],
          [30, 41],
          [48, 41],
        ],
        navy,
      );
    });
    const toast = out(t, click + 1.15, 0.45);
    if (s.toast && toast) p.group(767, 258 - 30 * (1 - toast), 1, toast, () => chip(p, s.toast, 0, 0, good, 480));
  });
}

function nodeIcon(p, r, kind, angle, ink, look) {
  const { panel } = p.theme;
  if (kind === 'switch') {
    const x = Math.cos(angle) * r * 0.72,
      y = Math.sin(angle) * r * 0.72;
    p.circle(0, 0, 11, ink);
    p.line(0, 0, x, y, 9, ink);
    p.circle(x, y, 9, ink);
  } else if (kind === 'store') {
    for (const y of [10, -5, -20]) {
      p.rect(-24, y, 48, 12, ink);
      oval(p, 0, y + 12, 24, 8, ink);
      oval(p, 0, y, 24, 8, panel);
      oval(p, 0, y, 21, 5, ink);
    }
  } else if (look === 'notebook' || look === 'blueprint') {
    for (let i = 0; i < 12; i++) p.line(0, 0, Math.cos((i * Math.PI) / 6) * 32, Math.sin((i * Math.PI) / 6) * 32, 7, ink);
    p.circle(0, 0, 25, ink);
    p.circle(0, 0, 12, panel);
  } else {
    for (const y of [-17, 4]) {
      p.rect(-25, y, 50, 16, ink, 4);
      p.circle(15, y + 8, 4, panel);
    }
  }
}

function flow(p, sc, t, spec) {
  const axis = (key, low, high) => {
    const values = sc.nodes.map((n) => n[key]),
      min = Math.min(...values),
      max = Math.max(...values);
    return (v) => lerp(low, high, min === max ? 0.5 : (v - min) / (max - min));
  };
  const px = axis('x', 166, 1594),
    py = axis('y', 125, 525);
  const nodes = new Map(),
    edges = new Map(),
    actions = [],
    focus = [];
  const entry = (item, delay) => (item.hidden || item.role === 'added' ? Infinity : sc.start + delay);
  sc.nodes.forEach((n, i) => {
    const r = n.kind === 'switch' ? 45 : spec.look === 'infographic' ? Math.min(75, 40 + Math.sqrt(Math.max(1, n.weight || 1)) * 10) : 56;
    nodes.set(n.id, {
      ...n,
      x: px(n.x),
      y: py(n.y),
      r,
      c: role(p, n.role),
      at: entry(n, 0.3 + 0.1 * i),
      dim: Infinity,
      angle: 0,
      pulses: [],
    });
  });
  sc.edges.forEach((e, i) => {
    const a = nodes.get(e.from),
      b = nodes.get(e.to);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const path = route(
      bend(
        a.x + (a.r + 10) * Math.cos(angle),
        a.y + (a.r + 10) * Math.sin(angle),
        b.x - (b.r + 18) * Math.cos(angle),
        b.y - (b.r + 18) * Math.sin(angle),
      ),
    );
    edges.set(e.id, { ...e, a, b, path, angle, at: entry(e, 0.7 + 0.18 * i), retire: Infinity });
  });
  for (const l of sc.lines) {
    (l.do || []).forEach((a, i) => {
      const at = l.start + (a.at == null ? Math.min(i * 0.35, l.len * 0.6) : a.at * l.len);
      actions.push({ ...a, at, len: l.len });
      if (!i) {
        const edge = edges.get([].concat(a.travel || a.draw || a.reply).at(-1));
        const n = nodes.get(a.switch || a.pulse || a.morph || a.reveal);
        if (edge || n) focus.push({ at, pos: edge ? edge.path.point(0.5) : [n.x, n.y] });
      }
    });
  }
  drawFlow(p, sc, t, spec, nodes, edges, actions, focus);
}

function points(p, lb, beats, t) {
  const { ink, muted, good, bad } = p.theme;
  let lever = 0,
    train;
  for (const beat of beats) {
    if (beat.step > 2 || beat.at > t) continue;
    lever = lerp(lever, +(beat.step === 1), out(t, beat.at));
    if (t >= beat.at + (beat.step ? 0.5 : 0)) train = beat;
  }
  const trunk = [
    [120, 336],
    [665, 336],
  ];
  const tracks = [bend(665, 336, 1570, 154), bend(665, 336, 1570, 514)];
  [trunk, ...tracks].forEach((pts, i) => {
    const path = route(pts);
    const c = [ink, muted, good][i];
    p.group(0, 0, 1, [1, 1 - 0.7 * lever, 0.3 + 0.7 * lever][i], () => {
      for (let d = 0; d <= path.length; d += 44) {
        const [x, y] = path.point(d / path.length);
        p.line(x, y - 28, x, y + 28, 12, c);
      }
      for (const offset of [-16, 16]) p.group(0, offset, 1, 1, () => path.draw(p, 7, c));
    });
  });
  label(p, lb.a || 'old route', 1480, 42, 35, ink, 510);
  label(p, lb.b || 'new route', 1480, 590, 35, ink, 510);
  chip(p, lb.lever || 'the flag', 640, 488, bad);
  const tip = lerp(255, 417, lever);
  p.line(665, 336, 751, tip, 15, bad);
  p.circle(665, 336, 24, bad);
  p.circle(751, tip, 19, bad);
  if (!train) return;
  const path = route([...trunk, ...tracks[+(train.step === 1)].slice(1)]);
  const u = ease(t, train.at + (train.step ? 0.5 : 0), Math.min(2.4, train.len * (train.step ? 0.6 : 0.7)));
  p.group(...path.point(u), 1, 1, () => {
    p.rect(-104, -88, 190, 84, navy, 14);
    p.rect(-109, -105, 97, 24, '#bd4143', 7);
    p.rect(33, -121, 32, 44, navy, 3);
    p.rect(25, -130, 48, 15, navy, 4);
    p.circle(85, -44, 10, gold);
    for (const x of [-64, -4, 56]) {
      p.circle(x, -5, 23, navy);
      p.circle(x, -5, 16, '#d34739');
      p.circle(x + 8 * Math.cos(u * 52), -5 + 8 * Math.sin(u * 52), 5, cream);
    }
    label(p, lb.train || 'resize', -14, -73, 30, white, 152, true);
  });
}

function gate(p, lb, beats, t) {
  let open = 0,
    unlocked = false,
    first = false,
    pass = Infinity;
  for (const b of beats) {
    if (b.at > t || b.step > 2) continue;
    if (b.step === 0) first = true;
    else {
      unlocked = b.step === 1;
      if (unlocked) pass = b.at + 0.7;
      open = lerp(open, +(first && unlocked), ease(t, b.at + (unlocked ? 0.5 : 0.2), 0.85));
    }
  }
  const { ink, good, bad } = p.theme;
  plate(p, 625, 28, 512, 625, '#493125');
  p.rect(649, 50, 464, 603, '#32243c');
  p.rect(649, 50, 464, 603, alpha('#ffe399', open));
  const width = 464 - 404 * open;
  p.rect(649, 50, width, 603, '#935330', 6);
  for (let i = 0; i < 7; i++) p.rect(649 + (width / 7) * i, 50, width / 7 - 3, 603, i % 2 ? '#ab673f' : '#ba764c');
  for (const y of [130, 558]) p.rect(640, y, width * 0.55, 32, '#4c3c39', 8);
  for (const i of [0, 1]) {
    const y = 225 + 210 * i,
      c = (i ? first && unlocked : first) ? good : bad;
    p.line(105, y, 620, y, 9, c);
    label(p, lb.inputs?.[i] || `condition ${i ? 'B' : 'A'}`, 342, y - 69, 37, ink, 500);
    p.circle(612, y, 45, navy);
    p.circle(612, y, 30, c);
    p.circle(603, y - 10, 9, '#ffffff70');
    p.group(649 + width * 0.8, y, 1 - 0.68 * open, 1, () => {
      ring(p, 0, -18, 29, 11, navy);
      p.rect(-46, -18, 92, 68, gold, 9);
      p.circle(0, 7, 12, navy);
      p.rect(-5, 8, 10, 23, navy);
    });
  }
  chip(p, lb.gate || 'AND', 879, 91, navy);
  p.line(1140, 335, 1620, 335, 8, open > 0.5 ? good : bad);
  label(p, lb.output || 'new route', 1390, 230, 36, ink, 490);
  if (open) p.group(lerp(875, 1540, ease(t, pass, 1.4)), 335, 1, open, () => chip(p, lb.token || 'resize', 0, 0, good));
}

function steam(p, x, y, t, opacity) {
  for (const offset of [-58, 0, 58]) {
    stroke(
      p,
      Array.from({ length: 17 }, (_, i) => [x + offset + Math.sin(i * 0.47 - t * 3 + offset) * 10, y - i * 6]),
      7,
      alpha(p.theme.ink, opacity),
    );
  }
}

function fill(p, lb, beats, t, at) {
  const fields = lb.fields || ['id', 'status'],
    h = 385 / fields.length;
  oval(p, 880, 638, 356, 35, '#24162442');
  p.poly(
    [
      [562, 165],
      [1198, 165],
      [1108, 630],
      [652, 630],
    ],
    '#d6a874',
  );
  p.poly(
    [
      [576, 165],
      [1184, 165],
      [1097, 619],
      [663, 619],
    ],
    cream,
  );
  fields.forEach((field, i) => {
    const u = out(t, at(i + 1), 0.9);
    if (!u) return;
    const bottom = 619 - i * h,
      top = bottom - h * u;
    const radius = (y) => 217 + (619 - y) * 0.19;
    const c = ['#63331e', '#a45335', '#7a442b', '#b96243'][i % 4];
    p.poly(
      [
        [880 - radius(top), top],
        [880 + radius(top), top],
        [880 + radius(bottom), bottom],
        [880 - radius(bottom), bottom],
      ],
      c,
    );
    label(p, field, 880, (top + bottom) / 2 - Math.min(23, h * 0.26), Math.min(40, h * 0.56), alpha(white, u), 400, true);
  });
  p.rect(538, 143, 684, 51, navy, 18);
  p.rect(574, 123, 612, 32, '#334665', 13);
  p.group(880, 389, 1, 1 - ease(t, at(1), 0.5), () => chip(p, lb.empty || '200 { }', 0, 0, wood, 538, 45));
  steam(p, 880, 112, t, 0.25 * out(t, at(0)) + 0.5 * out(t, at(fields.length + 1), 1.2));
}

function translate(p, lb, beats, t, at) {
  const { panel, ink, good, muted } = p.theme;
  const a = lb.from || { title: 'from', fields: ['a'] },
    b = lb.to || { title: 'to', fields: ['a'] };
  const step = Math.min(112, 510 / Math.max(a.fields.length, b.fields.length));
  [a, b].forEach(({ title, fields }, side) => {
    const x = side ? 1090 : 70,
      c = side ? good : muted;
    plate(p, x, 45, 600, 115 + fields.length * step, panel);
    p.rect(x, 45, 600, 88, c, 14);
    label(p, title, x + 300, 64, 39, contrast(c), 540);
    fields.forEach((field, i) => {
      const y = 140 + i * step;
      if (i) p.line(x + 23, y, x + 577, y, 2, alpha(muted, 0.3));
      label(p, field, x + 40, y + step / 2 - Math.min(20, step * 0.3), Math.min(34, step * 0.6), ink, 520, true, 'left');
      p.circle(side ? x : x + 600, y + step / 2, 11, c);
    });
  });
  (lb.map || a.fields.map((_, i) => [i, i])).forEach(([i, j], k) => {
    if (i >= a.fields.length || j >= b.fields.length) return;
    const u = ease(t, at(k), 0.65);
    if (!u) return;
    const path = route(bend(670, 140 + (i + 0.5) * step, 1090, 140 + (j + 0.5) * step));
    path.draw(p, 7, good, u);
    p.circle(...path.point(u), 13, good);
  });
}

function stack(p, lb, beats, t, at) {
  const steps = lb.steps || [],
    blocks = steps.filter((s) => !s.clear).length;
  const pitch = Math.min(105, 595 / blocks);
  stroke(
    p,
    [
      [478, 30],
      [478, 662],
      [1282, 662],
      [1282, 30],
    ],
    14,
    p.theme.muted,
  );
  let level = 0;
  steps.forEach((s, i) => {
    if (s.clear) return;
    const y = 650 - pitch * ++level;
    const clear = at(steps.findIndex((b) => b.clear === i + 1));
    const fall = progress(t, at(i), 0.7);
    if (!fall || t >= clear + 0.6) return;
    const flash = t >= clear && t <= clear + 0.25;
    const c = flash ? gold : role(p, s.role);
    p.group(511 + ((i * 103) % 179), lerp(0, y, fall ** 3), 1, 1 - ease(t, clear + 0.25, 0.35), () => {
      plate(p, 0, 0, 558, pitch - 10, c, 9);
      p.rect(8, 7, 542, 6, '#ffffff66', 3);
      label(p, s.text, 279, pitch / 2 - 24, Math.min(35, pitch * 0.55), contrast(c), 514, true);
    });
  });
}

function carousel(p, lb, beats, t) {
  let front = 0;
  const cards = lb.cards || [];
  for (const b of beats) if (cards[b.step]) front = lerp(front, b.step, ease(t, b.at, 0.7));
  p.line(880, 39, 880, 640, 21, p.theme.muted);
  p.circle(880, 42, 31, gold);
  oval(p, 880, 637, 210, 39, p.theme.muted);
  oval(p, 880, 334, 645, 118, alpha(p.theme.muted, 0.2));
  const poses = cards.map((item, i) => {
    const a = ((i - front) / cards.length) * Math.PI * 2;
    return { item, i, x: 880 + Math.sin(a) * 610, z: Math.cos(a) };
  });
  for (const { item, i, x, z } of poses.sort((a, b) => a.z - b.z)) {
    p.group(x, 315 + z * 108, 0.77 + 0.23 * z, 0.7 + 0.3 * z, () => {
      const c = role(p, item.role);
      plate(p, -193, -192, 386, 384, c, 25);
      p.rect(-177, -175, 354, 350, p.theme.panel, 16);
      p.circle(0, -99, 44, c);
      label(p, String(i + 1).padStart(2, '0'), 0, -121, 37, contrast(c), 70, true);
      label(p, item.text, 0, 5, 40, p.theme.ink, 318);
      p.rect(-78, 109, 156, 8, c, 4);
    });
  }
}

function counter(p, lb, beats, t) {
  plate(p, 30, 20, 1700, 655, '#f1d4a0');
  for (let i = 0; i < 20; i++) {
    const c = i % 2 ? cream : '#c8513f';
    p.rect(30 + i * 85, 20, 85, 78, c);
    p.circle(72.5 + i * 85, 96, 42.5, c);
  }
  coffeeStand(p, lb, beats, t);
}

function container(p, lb, beats, t, at, pan) {
  const goods = (lb.start || []).map((text) => ({ text, added: -Infinity }));
  let receipt;
  for (const beat of beats) {
    const s = lb.steps?.[beat.step];
    if (!s) continue;
    if (s.remove) {
      const item = goods.findLast((g) => g.text === s.remove && !g.removed);
      if (item) item.removed = beat.at;
    } else if (s.add) goods.push({ text: s.add, role: s.role || 'added', added: beat.at });
    else if (s.receipt && t >= beat.at) receipt = { lines: [].concat(s.receipt), at: beat.at };
  }
  const enamel = '#c53c34';
  p.rect(20, 570, 1720, 100, '#b67b4a', 9);
  p.rect(20, 570, 1720, 21, '#d19962', 7);
  if (pan) {
    plate(p, 124, 540, 996, 63, navy, 24);
    for (let i = 0; i < 13; i++) {
      const x = 267 + i * 60,
        y = 471 + 17 * Math.sin(t * 9 + i * 6.9);
      p.poly(
        [
          [x - 22, 540],
          [x + 8, y],
          [x + 22, 540],
        ],
        '#ff7342',
      );
      p.poly(
        [
          [x - 15, 540],
          [x, y + 24],
          [x + 15, 540],
        ],
        gold,
      );
    }
    p.line(1044, 398, 1359, 288, 46, navy);
    p.line(1200, 343, 1359, 288, 52, wood);
    oval(p, 620, 388, 470, 86, '#40495f');
    const hot = goods.some((g) => t > g.added + 0.7 && t < g.added + 1.9);
    for (const x of [388, 888]) steam(p, x, 131, t, hot ? 0.72 : 0.2);
  } else {
    stroke(
      p,
      [
        [219, 376],
        [470, 100],
        [789, 100],
        [1040, 376],
      ],
      31,
      '#802a31',
    );
    p.rect(400, 81, 460, 41, enamel, 19);
    p.rect(167, 359, 936, 171, '#922d31', 36);
    p.rect(1384, 307, 44, 166, '#626075');
    plate(p, 1206, 197, 399, 154, '#535365');
    p.rect(1225, 217, 361, 113, '#162c33', 8);
    label(p, lb.total || '', 1405, 239, 56, '#8af1af', 335, true);
    plate(p, 1164, 415, 494, 154, '#61657a', 19);
    p.rect(1193, 438, 436, 27, navy, 10);
    for (let j = 0; j < 7; j++) p.rect(1206 + j * 60, 485, 47, 38, j === 6 ? enamel : cream, 8);
  }
  const cols = Math.min(3, goods.length),
    rows = Math.ceil(goods.length / 3);
  goods.forEach((g, i) => {
    if (t < g.added) return;
    const leave = ease(t, g.removed ?? Infinity, 0.76);
    if (leave === 1) return;
    const fall = progress(t, g.added, 0.7) ** 3;
    const x = 624 + ((i % cols) - (cols - 1) / 2) * 298;
    const y = 339 - Math.floor(i / cols) * 210;
    const c = role(p, g.role || (i % 2 ? 'changed' : 'neutral'));
    p.group(x - (pan ? 0 : 230) * leave, lerp(112, y, fall) - 151 * leave, Math.min(1, 2 / rows), fall ** 0.2 * (1 - leave), () => {
      if (pan || i % 3 === 1) {
        p.rect(-79, -65, 158, 164, c, 20);
        p.rect(-83, -79, 166, 27, navy, 7);
        p.rect(-78, 69, 156, 17, '#ffffff55', 5);
        p.rect(-59, -42, 14, 90, '#ffffff44', 5);
      } else if (i % 3 === 0) {
        p.rect(-78, -52, 156, 147, c, 4);
        p.poly(
          [
            [-78, -52],
            [-46, -88],
            [44, -88],
            [78, -52],
          ],
          c,
        );
        p.rect(-46, -96, 90, 10, navy, 3);
        p.rect(40, -52, 38, 147, '#00000029');
      } else {
        p.rect(-64, -42, 128, 146, c, 25);
        p.rect(-33, -81, 66, 55, c, 9);
        p.rect(-38, -91, 76, 21, navy, 7);
      }
      chip(p, g.text, 0, -6, cream, 277, 25);
    });
  });
  if (pan) {
    p.poly(
      [
        [152, 393],
        [1088, 393],
        [1006, 481],
        [235, 481],
      ],
      navy,
    );
    p.rect(143, 380, 955, 24, '#727992', 11);
    p.line(273, 456, 966, 456, 7, '#ffffff40');
  } else {
    p.poly(
      [
        [157, 388],
        [1101, 388],
        [1035, 559],
        [222, 559],
      ],
      enamel,
    );
    p.rect(141, 375, 978, 34, '#eb5a40', 10);
    for (let i = 0; i < 13; i++) p.rect(245 + i * 60, 423, 33, 101, '#812632', 14);
  }
  if (!receipt) return;
  const u = out(t, receipt.at, pan ? 0.6 : 1.1);
  p.group(1410, (pan ? 460 : 256) + (1 - u) * (pan ? 36 : 167), 1, u, () => {
    if (pan) {
      oval(p, 0, 11, 274, 114, '#a4b8c9');
      oval(p, 0, 0, 274, 114, white);
      oval(p, 0, 0, 228, 81, '#e5eaf3');
    } else {
      plate(p, -189, -204, 378, 390, '#fffbef', 4);
      for (let i = 0; i < 32; i++) p.rect(-144 + i * 9, 106, i % 3 === 0 ? 7 : 3, 49, navy);
    }
    const pitch = Math.min(56, (pan ? 130 : 262) / receipt.lines.length);
    receipt.lines.forEach((text, i) => {
      const opacity = pan ? u : out(t, receipt.at + 0.5 + i * 0.15, 0.25);
      label(
        p,
        text,
        0,
        (i - receipt.lines.length / 2) * pitch - (pan ? 0 : 37),
        Math.min(32, pitch * 0.8),
        alpha(navy, opacity),
        340,
        true,
      );
    });
  });
}

function concept(p, sc, t) {
  const beats = sc.lines.map((line, i) => ({ at: line.start + line.len * 0.2, step: line.step ?? i, len: line.len }));
  const at = (i) => beats.find((b) => b.step === i)?.at ?? Infinity;
  const draw = { points, gate, fill, translate, stack, carousel, counter, basket: container, pan: container }[sc.kind];
  if (!draw) throw Error(`Unsupported concept kind "${sc.kind}". Choose a built-in concept.`);
  p.group(0, 0, 1, out(t, sc.start + 0.2), () => draw(p, sc.labels || {}, beats, t, at, sc.kind === 'pan'));
}

function wrap(text, limit) {
  const rows = [''];
  for (const word of text.split(/\s+/)) {
    if (rows.at(-1) && rows.at(-1).length + word.length >= limit) rows.push('');
    rows[rows.length - 1] = (rows.at(-1) + ' ' + word).trim();
  }
  return rows;
}

function story(p, sc, t) {
  plate(p, 36, 6, 1688, 687, '#673b26', 34);
  for (const x of [64, 880]) {
    p.rect(x, 42, 816, 623, '#d8bb8a', 21);
    p.rect(x, 28, 816, 623, '#fff2d3', 21);
    p.line(x + 58, 607, x + 758, 607, 2, '#af8353');
  }
  for (let i = 1; i <= 9; i++) p.rect(880 - 7 * i, 34, i * 14, 605, '#4926090c');
  const parts = new Map([
    ['sky', sc.start + 0.2],
    ['sun', sc.start + 0.2],
  ]);
  sc.lines.forEach((l, i) => {
    l.picture?.forEach((k, j) => {
      if (!parts.has(k)) parts.set(k, l.start + 0.3 + j * 0.4);
    });
    const next = sc.lines[i + 1]?.start ?? Infinity;
    const u = out(t, l.start - 0.1, 0.6);
    if (t >= l.start - 0.1 && t < next) {
      const rows = wrap(l.page || l.say, 23),
        pitch = Math.min(75, 501 / rows.length);
      p.group(464 + 65 * (1 - u), 321, 1, u * (1 - ease(t, next - 0.35, 0.3)), () => {
        rows.forEach((r, j) => label(p, r, 0, (j - rows.length / 2) * pitch, pitch * 0.83, j ? wood : '#9c392d', 690));
        label(p, `•   ${i + 1}   •`, 0, 231, 29, wood, 174);
      });
    }
    if (l.moral) {
      const until = sc.lines.slice(i + 1).find((s) => s.moral)?.start ?? Infinity;
      const rows = wrap(l.moral, 37),
        pitch = Math.min(43, 128 / rows.length);
      p.group(1287, 538, 1, windowAt(t, l.start + 0.5 * l.len, until - 0.35), () => {
        rows.forEach((r, j) => label(p, r, 0, (j - rows.length / 2) * pitch, pitch * 0.83, '#843426', 682));
      });
    }
  });
  const reveal = (key, draw) => p.group(941, 69, 1, out(t, parts.get(key) ?? Infinity, 0.9), draw);
  reveal('sky', () => p.rect(0, 0, 695, 379, '#c2dee4', 16));
  reveal('sun', () => {
    p.circle(575, 74, 53, '#f6c360');
    for (const x of [106, 155, 204]) oval(p, x, 68, 57, x === 155 ? 35 : 22, '#fff6df');
  });
  reveal('hills', () => {
    p.poly(
      [
        [0, 169],
        [130, 122],
        [385, 184],
        [630, 126],
        [695, 144],
        [695, 379],
        [0, 379],
      ],
      '#99bb92',
    );
    p.poly(
      [
        [0, 226],
        [219, 166],
        [472, 235],
        [695, 186],
        [695, 379],
        [0, 379],
      ],
      '#729e78',
    );
    for (const [x, y] of [
      [86, 219],
      [167, 184],
      [54, 280],
      [625, 334],
      [585, 313],
    ]) {
      p.rect(x - 4, y, 8, 39, wood);
      p.poly(
        [
          [x - 27, y + 13],
          [x, y - 60],
          [x + 27, y + 13],
        ],
        '#355948',
      );
    }
  });
  reveal('road', () =>
    p.poly(
      [
        [64, 379],
        [289, 255],
        [450, 165],
        [484, 166],
        [327, 271],
        [151, 379],
      ],
      '#efd299',
    ),
  );
  reveal('fork', () =>
    stroke(
      p,
      [
        [296, 258],
        [492, 258],
        [585, 220],
        [507, 168],
      ],
      28,
      '#efd299',
    ),
  );
  reveal('flag', () => {
    p.line(299, 273, 299, 136, 6, wood);
    p.poly(
      [
        [299, 137],
        [391, 165 + Math.sin(t * 5) * 6],
        [299, 191],
      ],
      '#bd4131',
    );
  });
  reveal('castle', () => {
    p.rect(410, 101, 137, 83, '#b3906d');
    for (const x of [398, 504]) {
      p.rect(x, 63, 56, 121, '#d5b794');
      p.poly(
        [
          [x - 6, 63],
          [x + 28, 14],
          [x + 62, 63],
        ],
        '#784939',
      );
      p.rect(x + 22, 81, 13, 33, wood, 6);
    }
    p.rect(461, 135, 38, 49, wood, 16);
  });
  reveal('messenger', () => {
    const u = ease(t, parts.get('messenger'), 2);
    p.group(363 + u * 150, 248 - Math.abs(Math.sin(u * 19)) * 6, 1, 1, () => {
      p.poly(
        [
          [-30, 4],
          [0, -64],
          [25, 4],
        ],
        '#354880',
      );
      p.circle(0, -65, 18, '#f2b48a');
      p.group(32, -29, 0.58, 1, () => envelope(p, 0, 0));
    });
  });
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

function busDiversion(p, sc, t) {
  const lb = sc.labels || {};
  const at = (i, f) => (sc.lines[i] ? sc.lines[i].start + sc.lines[i].len * f : Infinity);
  const on = out(t, at(0, 0.15), 0.3) * (1 - out(t, at(3, 0.1), 0.3));
  const sign = out(t, at(0, 0.25), 0.5) * (1 - ease(t, at(3, 0.2), 0.4));
  const old = '#525e72',
    green = '#1a7751',
    orange = '#c55826';
  plate(p, 0, 0, 1760, 687, '#dfd9ca', 17);
  p.rect(0, 0, 666, 170, '#acd092', 17);
  p.rect(0, 594, 1360, 93, '#acd092', 14);
  for (const y of [61, 631]) {
    for (let i = 0; i < 6; i++) {
      const x = 52 + i * 112,
        cy = y + Math.sin(i * 8) * 14;
      p.circle(x + 7, cy + 8, 27, '#577b4e');
      p.circle(x, cy, 27, '#76a667');
      p.circle(x - 9, cy - 11, 13, '#99c788');
    }
  }
  for (const [x, y, w] of [
    [817, 18, 267],
    [1126, 18, 296],
    [36, 311, 270],
    [346, 311, 311],
    [831, 311, 563],
  ]) {
    plate(p, x, y, w, 145, '#c3b399', 8);
    p.rect(x + 9, y + 9, w - 18, 127, '#d2c4b0', 5);
    for (let j = 0; j < Math.floor(w / 80); j++) p.rect(x + 23 + j * 80, y + 24, 39, 24, '#908777', 4);
  }
  const main = route([
    [5, 229],
    [1551, 229],
  ]);
  const alternate = route([
    [742, 229],
    [742, 527],
    [1551, 527],
  ]);
  for (const width of [95, 80]) {
    const c = width > 80 ? cream : '#494f59';
    for (const path of [main, alternate]) path.draw(p, width, c);
    p.circle(742, 527, width / 2, c);
  }
  for (const path of [main, alternate]) path.draw(p, 4, '#f5f1e6', 1, true);
  p.rect(702, 189, 80, 80, '#494f59');
  for (let i = 0; i < 6; i++) p.rect(797 + i * 14, 194, 8, 70, cream);
  for (const [y, text, c] of [
    [229, lb.old || 'BFF', old],
    [527, lb.new || 'rust-resizer', green],
  ]) {
    plate(p, 1467, y - 94, 277, 175, '#54657d', 10);
    for (let k = 0; k < 7; k++) p.rect(1478 + k * 37, y - 81, 26, 147, '#ffffff21', 4);
    p.rect(1456, y - 31, 27, 62, navy, 4);
    chip(p, text, 1612, y + 5, c, 240, 25);
  }
  chip(p, lb.stop || 'saga', 106, 149, navy, 188, 26);
  p.group(947, 443, sign, sign, () => {
    p.rect(-7, -77, 14, 77, old);
    plate(p, -143, -151, 286, 110, navy, 10);
    p.rect(-137, -145, 274, 98, gold, 6);
    label(p, 'DIVERSION', 18, -134, 32, navy, 203);
    label(p, lb.sign || 'resizes', 18, -90, 25, navy, 196, true);
    p.line(-108, -125, -108, -76, 7, navy);
    p.poly(
      [
        [-125, -90],
        [-108, -66],
        [-91, -90],
      ],
      navy,
    );
  });
  plate(p, 1395, 616, 344, 61, navy);
  label(p, lb.flag || 'resize flag', 1505, 628, 26, white, 196, true);
  p.rect(1618, 625, 101, 42, on > 0.5 ? green : old, 21);
  p.circle(1641 + on * 55, 646, 16, white);
  const turn = [
    [105, 229],
    [693, 229],
    [719, 235],
    [736, 253],
    [742, 277],
    [742, 479],
    [748, 504],
    [766, 521],
    [791, 527],
    [1364, 527],
  ];
  const diverted = route(turn),
    straight = route([
      [105, 229],
      [1364, 229],
    ]);
  function drive(path, labelText, c, start, duration, until) {
    if (t < start || t > until + 0.3) return;
    const u = ease(t, start, duration);
    const [x, y] = path.point(u),
      [nx, ny] = path.point(u + 0.012);
    const angle = Math.atan2(ny - y, nx - x);
    p.group(x, y, 1, 1 - ease(t, until, 0.3), () => {
      if (!labelText) return envelope(p, 0, 0);
      const sin = Math.sin(angle),
        cos = Math.cos(angle);
      const rotate = (a, b) => [a * cos - b * sin, a * sin + b * cos];
      for (const [offset, color] of [
        [7, '#00000055'],
        [0, c],
      ]) {
        p.group(0, offset, 1, 1, () => {
          p.poly(
            [
              [-78, -22],
              [-70, -30],
              [70, -30],
              [78, -22],
              [78, 22],
              [70, 30],
              [-70, 30],
              [-78, 22],
            ].map((v) => rotate(...v)),
            color,
          );
        });
      }
      p.line(...rotate(63, -24), ...rotate(63, 24), 13, navy);
      p.line(...rotate(-68, -24), ...rotate(52, -24), 5, '#ffffff70');
      label(p, labelText, -5, -14, 24, white, Math.abs(cos) > 0.7 ? 118 : 55, true);
    });
  }
  drive(diverted, lb.bus || 'resize', orange, at(0, 0.35), Math.max(1.6, sc.lines[0].len * 0.6), at(3, 0.1));
  drive(straight, lb.bus2 || 'crop', old, at(1, 0.45), 1.8, at(2, 0.5));
  drive(route([...turn].reverse()), null, null, at(2, 0.05), Math.max(1.5, (sc.lines[2]?.len || 3) * 0.5), at(2, 0.9));
  drive(straight, lb.bus || 'resize', orange, at(3, 0.35), 1.8, Infinity);
  for (const [x, y, text, c, time] of [
    [1124, 632, lb.carries || 'id, width, height', green, at(1, 0.1)],
    [1268, 406, lb.reply || '200, empty body', old, at(2, 0.05)],
    [302, 67, lb.fills || '+ id, status', green, at(2, 0.65)],
  ]) {
    const u = out(t, time);
    p.group(x, y + 22 * (1 - u), 1, u, () => chip(p, text, 0, 0, c, 351, 24));
  }
}

export function scene(p, sc, t, spec = {}) {
  const draw = { cast, flow, board, code, user, concept, story, custom: busDiversion, card }[sc.type];
  if (!draw) throw Error(`No native scene for "${sc.type}". Choose a built-in scene.`);
  // Reserve the lower-third throughout its scene so the set doesn't jump when the banner leaves.
  const scale = sc.humour ? 0.9 : 1;
  p.group(960 - 880 * scale, 163, scale, 1, () => draw(p, sc, t, spec));
}

function live(p, t, open, traffic, title, stats) {
  const u = out(t, open);
  p.group(1835 + 35 * (1 - u), 65, 1, u, () => {
    const width = traffic ? 387 : stats ? 620 : 480;
    plate(p, -width, 0, width, 62, navy, 4);
    p.rect(-width, 0, 123, 62, '#db1929');
    p.circle(-width + 23, 31, 8, alpha(white, 0.7 + 0.3 * Math.cos(t * 6)));
    label(p, 'LIVE', -width + 76, 15, 27, white, 77, true);
    label(
      p,
      traffic ? 'TRAFFIC & TRAVEL' : title,
      -width + (traffic ? 255 : 301),
      15,
      25,
      traffic ? gold : white,
      traffic ? 235 : 326,
      true,
    );
    if (!traffic && stats) {
      p.rect(-141, 0, 141, 62, gold);
      label(p, `+${stats.add} −${stats.del}`, -70, 17, 23, navy, 122, true);
    }
  });
}

function banner(p, genre, sc, i, t) {
  const { start, end, humour: text } = sc;
  if (!text) return;
  const nature = genre === 'nature-doc',
    traffic = genre === 'traffic-news';
  const u = windowAt(
    t,
    start + (nature || traffic || genre === 'heist' ? 0.5 : 0.6),
    Math.min(end - 0.4, start + (nature || traffic ? 4.5 : 4)),
    nature ? 0.6 : 0.3,
  );
  if (!u) return;
  const [title, subtitle] = nature ? text.split('|') : [text];
  const [bg, ink, prefix = ''] = {
    sportscast: [gold, navy],
    'nature-doc': ['#101916de', cream],
    heist: ['#171717', cream, `EXHIBIT ${String.fromCharCode(65 + i)}  ·  `],
    auction: ['#f3e3b5', '#1d1a16'],
    wrestling: [gold, '#2b1d00'],
    bakeoff: ['#fff8ee', '#7a2e4a'],
    awards: ['#14110a', '#f3d27a', 'Nominated for:  '],
    mecha: ['#00141e', '#2ef2ff', '> '],
    'traffic-news': [white, navy],
  }[genre];
  const width = Math.min(1460, (prefix.length + title.length) * 20 + 66);
  p.group(110 - 48 * (1 - u), 808, 1, u, () => {
    const radius = genre === 'wrestling' ? 41 : genre === 'bakeoff' ? 16 : 2;
    plate(p, 0, 0, width + (traffic ? 165 : 0), 82, bg, radius);
    if (traffic) {
      p.rect(0, 0, 165, 82, navy);
      label(p, 'TRAVEL', 83, 23, 30, gold, 133);
    } else if (nature || genre === 'mecha' || genre === 'awards' || genre === 'bakeoff') {
      p.rect(0, 0, 9, 82, genre === 'bakeoff' ? '#e8a0b4' : ink, 3);
    }
    label(p, prefix + title, traffic ? 194 : 29, subtitle ? 4 : 20, 33, ink, width - 52, genre === 'heist' || genre === 'mecha', 'left');
    if (subtitle) label(p, subtitle, 29, 47, 23, ink, width - 52, true, 'left');
  });
}

function closing(p, genre, t) {
  const u = out(t, genre === 'traffic-news' ? 1 : 1.2, 0.46);
  p.group(1574, 229, 1.4 - 0.4 * u, u, () => {
    if (genre === 'traffic-news') chip(p, 'ALL CLEAR', 0, 0, '#167a44', 416, 49);
    if (genre === 'auction') {
      p.rect(-174, -65, 348, 130, '#b3261e');
      p.rect(-166, -57, 332, 114, white);
      label(p, 'SOLD', 0, -48, 83, '#b3261e', 300);
    }
    if (genre === 'awards') {
      p.rect(-291, -58, 582, 116, '#c9a24a', 9);
      p.poly(
        [
          [-291, -58],
          [0, 39],
          [291, -58],
        ],
        gold,
      );
      label(p, 'And the award goes to... the diff.', 0, -21, 34, navy, 545);
    }
    if (genre === 'bakeoff') {
      for (let i = 0; i < 16; i++) {
        const a = (Math.PI * i) / 8 + u * 0.7;
        p.circle(Math.cos(a) * 71, Math.sin(a) * 71, 32, i % 2 ? '#2a6fdb' : '#4f8ff0');
      }
      p.circle(0, 0, 70, gold);
      label(p, 'Star diff', 0, -16, 30, '#7a2e4a', 120);
    }
  });
}

export function humour(p, sc, t, spec) {
  const { ticker, genre } = spec.humour || {};
  if (!genre || genre === 'none') return;
  const scenes = spec.scenes || [],
    i = scenes.indexOf(sc);
  const open = spec.timing?.open ?? scenes[0]?.start ?? 0;
  const title = spec.pr || spec.title,
    stats = scenes.find((s) => s.type === 'code' && s.stats)?.stats;
  const traffic = genre === 'traffic-news';
  if (genre === 'sportscast' || traffic) live(p, t, open, traffic, title, stats);
  if (traffic && ticker?.length) {
    const text = ticker.join('   ///   ') + '   ///   ',
      w = text.length * 13.25;
    const total = scenes.at(-1)?.end || open + 24;
    p.group(0, 9, 1, out(t, open, 0.3), () => {
      p.rect(0, 0, 1920, 39, gold);
      for (let x = -(2400 * progress(t, open, total - open)) % w; x < 1920; x += w) {
        label(p, text, x, 6, 22, navy, w, true, 'left');
      }
    });
  } else if (genre === 'bakeoff') {
    let previous = [0, 11];
    for (let i = 0; i < 26; i++) {
      const x = 13 + 74 * i,
        y = 11 + 9 * Math.sin((Math.PI * x) / 1920);
      p.line(...previous, x + 52, y, 3, '#7a2e4a');
      p.poly(
        [
          [x, y],
          [x + 52, y],
          [x + 26 + Math.sin(t * 3 + i) * 4, y + 34],
        ],
        ['#e8a0b4', '#9ad1d4', '#f6d27a', '#b5d99c'][i % 4],
      );
      previous = [x + 52, y];
    }
  } else if (genre === 'heist') {
    const u = progress(t, open + 0.3, 0.25);
    p.group(1577, 92, 1.5 - 0.5 * u, u, () => {
      p.rect(-258, -36, 516, 72, '#b62031');
      p.rect(-253, -31, 506, 62, white);
      label(p, `CASE FILE ${title}`, 0, -16, 28, '#b62031', 476, true);
    });
  } else if (genre === 'auction') {
    p.group(1588, 62, 1, out(t, open), () => {
      plate(p, -228, 0, 456, 90, '#1d1a16');
      label(p, `LOT ${title}`, 0, 6, 32, cream, 411);
      label(p, stats ? `Current bid +${stats.add} / −${stats.del}` : 'Bidding now open', 0, 49, 23, gold, 412, true);
    });
  } else if (genre === 'awards') {
    for (const side of [-1, 1]) {
      const x = 960 + side * 585,
        dest = x + side * lerp(188, -444, ease(t, 0, open + 2));
      p.poly(
        [
          [x, 0],
          [dest - 246, 893],
          [dest + 246, 893],
        ],
        alpha(gold, 0.18 * (1 - ease(t, open + 1.4, 0.6))),
      );
    }
  } else if (genre === 'wrestling') {
    ['#c1121f', white, '#1d4ed8'].forEach((color, k) => {
      p.rect(0, 12 + k * 13, 1920, 7, color);
      p.rect(0, 901 - k * 13, 1920, 7, color);
    });
    const u = windowAt(t, open - 0.5, open, 0.25);
    p.group(960, 455, 1.6 - 0.6 * u, u, () => {
      ['#111111', '#c1121f', gold].forEach((c, k) => label(p, 'VS', 18 - k * 9, -128 - k * 9, 264, c, 582));
    });
  } else if (genre === 'mecha') {
    for (const x of [22, 1898])
      for (const y of [22, 899]) {
        stroke(
          p,
          [
            [x + (x < 960 ? 67 : -67), y],
            [x, y],
            [x, y + (y < 450 ? 67 : -67)],
          ],
          5,
          '#2ef2ff',
        );
      }
  } else if (genre === 'nature-doc' || genre === 'trailer') {
    const trailer = genre === 'trailer',
      height = trailer ? 39 : 26;
    p.rect(0, 8, 1920, height, '#000000');
    p.rect(0, 914 - height, 1920, height, '#000000');
    if (trailer && t < open)
      p.group(960, 146, 1, windowAt(t, 0.1, open - 0.6), () => {
        chip(p, 'THE FOLLOWING PREVIEW HAS BEEN APPROVED FOR ALL REVIEWERS', 0, 0, '#0a7a33', 1450, 31);
      });
  }
  if (sc && genre !== 'trailer') banner(p, genre, sc, i, t);
  if (sc?.type === 'card') closing(p, genre, t - sc.start);
  // Draw both sides of each cut, including the outgoing layer of a transition.
  for (const next of scenes.slice(1)) {
    const d = t - next.start;
    if (d < -0.4 || d > 1.2) continue;
    if (genre === 'sportscast') {
      ['#d7262e', navy, gold].forEach((c, k) => {
        const x = lerp(-540, 2310, ease(d, -0.4 + k * 0.05, 0.7));
        p.poly(
          [
            [x, 0],
            [x + 287, 0],
            [x - 5, 914],
            [x - 292, 914],
          ],
          c,
        );
      });
      p.group(960, 425, 1, windowAt(d, -0.2, 0.15, 0.18), () => {
        label(p, 'REPLAY', 5, -56, 115, navy, 929);
        label(p, 'REPLAY', 0, -62, 115, white, 929);
      });
    } else if (genre === 'mecha') {
      p.group(0, 444, 1, windowAt(d, -0.35, 0.15, 0.15), () => {
        p.rect(0, -62, 1920, 124, '#151515');
        for (let x = -124; x < 1920; x += 98)
          p.poly(
            [
              [x, 62],
              [x + 49, 62],
              [x + 173, -62],
              [x + 124, -62],
            ],
            gold,
          );
        p.rect(650, -47, 620, 94, navy, 8);
        label(p, 'MODULE SWAP', 960, -31, 51, white, 536, true);
      });
    } else if (genre === 'trailer' && next.humour) {
      p.group(0, 0, 1, windowAt(d, -0.3, 0.9), () => {
        p.rect(0, 0, 1920, 914, '#000000');
        label(p, next.humour.toUpperCase(), 960, 395, 98, white, 1610);
      });
    }
  }
}

function coffeeStand(p, lb, beats, t) {
  p.rect(93, 185, 448, 299, wood, 8);
  p.rect(107, 199, 420, 271, '#214540', 5);
  label(p, 'MENU', 317, 217, 35, gold, 340);
  p.line(165, 270, 475, 270, 3, cream);
  const menu = lb.menu || [`resize → ${lb.b || 'new'}`, `crop → ${lb.a || 'old'}`];
  menu.forEach((m, i) => label(p, m, 320, 293 + i * (161 / menu.length), Math.min(28, 130 / menu.length), cream, 380, true));
  let arm = 0;
  const orders = [];
  for (const b of beats) {
    const order = lb.steps?.[b.step];
    if (!order || t < b.at || t > b.at + 3) continue;
    arm = windowAt(t, b.at, b.at + 0.5, 0.3);
    orders.push({ ...order, at: b.at });
  }
  p.rect(643, 363, 191, 204, '#338077', 58);
  p.rect(679, 395, 120, 168, wood, 10);
  p.circle(738, 269, 96, '#42272c');
  p.circle(739, 293, 80, '#ecaa79');
  p.rect(653, 225, 199, 31, '#338077', 13);
  p.rect(674, 170, 130, 72, '#338077', 28);
  for (const x of [716, 772]) p.circle(x, 294, 8, navy);
  stroke(
    p,
    [
      [730, 327],
      [749, 336],
      [772, 325],
    ],
    6,
    navy,
  );
  p.line(809, 409, 943, 461 - 62 * arm, 36, '#338077');
  p.circle(946, 461 - 62 * arm, 25, '#ecaa79');
  p.rect(30, 537, 1700, 138, wood, 12);
  p.rect(30, 537, 1700, 30, '#a6623a', 7);
  chip(p, lb.barista || 'barista', 738, 611, cream, 388);
  for (const [i, key] of ['a', 'b'].entries()) {
    const x = 1177 + i * 335,
      c = i ? p.theme.good : p.theme.muted;
    const lit = orders.find((o) => o.to === key);
    p.rect(x - 139, 175, 278, 357, '#483135', 30);
    p.rect(x - 117, 200, 234, 299, '#986243', 18);
    p.rect(x - 77, 289, 154, 22, navy, 5);
    p.rect(x - 18, 305, 36, 39, navy, 4);
    if (lit) p.rect(x - 162, 565, 324, 89, alpha(gold, windowAt(t, lit.at + 1.35, lit.at + 1.9)), 15);
    chip(p, lb[key] || (i ? 'new station' : 'old station'), x, 608, c, 304, 26);
    p.circle(x, 244, 29, cream);
    p.line(x, 244, x + 15, 232, 4, wood);
  }
  for (const o of orders) {
    const u = ease(t, o.at + 0.3, 1.1),
      second = o.to === 'b';
    p.group(
      lerp(945, second ? 1512 : 1177, u),
      lerp(391, 466, u) - Math.sin(Math.PI * u) * 123,
      1,
      windowAt(t, o.at + 0.2, o.at + 2.6, 0.35),
      () => {
        p.poly(
          [
            [-83, -63],
            [83, -63],
            [63, 66],
            [-63, 66],
          ],
          cream,
        );
        p.rect(-91, -78, 182, 24, navy, 8);
        chip(p, o.order || 'order', 0, 5, role(p, second ? 'added' : 'changed'), 156, 24);
      },
    );
  }
}

function drawFlow(p, sc, t, spec, nodes, edges, actions, focus) {
  const { ink, panel, accent } = p.theme;
  for (const a of actions.sort((a, b) => a.at - b.at)) {
    const e = edges.get(a.draw || a.retire || a.to),
      n = nodes.get(a.reveal || a.switch || a.pulse || a.morph);
    if (a.draw) {
      e.at = Math.min(e.at, a.at);
      e.b.at = Math.min(e.b.at, a.at + 0.55);
      if (e.retire <= a.at && t >= a.at) e.retire = Infinity;
    }
    if (a.retire) {
      e.retire = a.at;
      if (a.dim) e.b.dim = a.at;
    }
    if (a.switch && e) n.angle = lerp(n.angle, e.angle, out(t, a.at, 0.45));
    if (a.reveal) n.at = Math.min(n.at, a.at);
    if (a.pulse) n.pulses.push(a.at);
    if (a.morph && t >= a.at) n.morph = a;
  }
  let dx = 0,
    dy = 0,
    zoom = 1;
  for (const {
    at,
    pos: [x, y],
  } of focus) {
    const u = ease(t, at - 0.2, 0.6);
    dx = lerp(dx, (880 - x) * 0.05, u);
    dy = lerp(dy, (350 - y) * 0.08, u);
    zoom = lerp(zoom, 1.025, u);
  }
  const last = sc.lines.at(-1),
    lock = 1 - ease(t, last.start + last.len + 0.1, 0.8);
  zoom = lerp(1, zoom, lock);
  p.group(dx * lock + 880 * (1 - zoom), dy * lock + 350 * (1 - zoom), zoom, 1, () => {
    for (const e of edges.values()) {
      const u = ease(t, e.at, 0.7),
        dim = ease(t, e.retire, 0.5);
      if (!u) continue;
      const c = alpha(e.role ? role(p, e.role) : ink, 0.85 - 0.58 * dim);
      e.path.draw(p, 6, c, u, dim > 0);
      const [x, y] = e.path.point(u),
        [x0, y0] = e.path.point(u - 0.06);
      const angle = Math.atan2(y - y0, x - x0);
      p.poly([[x, y], ...[-0.5, 0.5].map((a) => [x - 25 * Math.cos(angle + a), y - 25 * Math.sin(angle + a)])], c);
      if (e.label) {
        const [mx, my] = e.path.point(0.5);
        p.group(mx, my - 37, 1, out(t, e.at + 0.4) * (1 - 0.65 * dim), () => chip(p, e.label, 0, 0, panel, 340, 22, ink));
      }
    }
    const clean = (s) =>
      String(s)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '');
    for (const n of nodes.values()) {
      const u = out(t, n.at, 0.5);
      if (!u) continue;
      const keys = n.label
        .split(/\s+/)
        .map(clean)
        .filter((k) => k.length >= 3 && !['the', 'and', 'resize'].includes(k));
      for (const l of sc.lines) {
        const words = l.words || l.say.split(' ').map((w, i, arr) => ({ w, start: l.start + (l.len * i) / arr.length }));
        const hit = words.find((w) => w.start >= n.at && keys.some((k) => clean(w.w).includes(k)));
        if (hit) n.pulses.push(hit.start);
      }
      p.group(n.x, n.y, 0.75 + 0.25 * u, u * (1 - 0.55 * ease(t, n.dim)), () => {
        for (const at of n.pulses) {
          const v = out(t, at, 0.9);
          if (v > 0 && v < 1) ring(p, 0, 0, n.r + 8 + v * 40, 7, alpha(n.c, 1 - progress(t, at + 0.2, 0.7)));
        }
        flowNode(p, n, n.angle, spec.look);
        label(p, n.label, 0, n.r + 12, 31, ink, 310);
        if (n.morph) {
          const a = n.morph,
            cut = a.at + 0.45 * a.len + 0.2;
          const scale = t < cut ? 1 - 0.25 * ease(t, cut - 0.2, 0.2) : 1.2 - 0.2 * out(t, cut);
          p.group(0, -n.r - 36, scale, out(t, a.at), () => chip(p, t < cut ? a.from : a.to, 0, 0, accent, 310, 24));
        }
      });
    }
    for (const a of actions) {
      if (t < a.at) continue;
      if (a.note) {
        const n = nodes.get(a.note);
        const [x, y] = n ? [n.x, n.y + n.r + 76] : edges.get(a.note).path.point(0.5);
        p.group(x, y + (n ? 0 : 44), 1, out(t, a.at), () => chip(p, a.text, 0, 0, accent, 320, 23));
      }
      if (!a.travel && !a.reply) continue;
      let time = a.at,
        pos;
      for (const id of [].concat(a.travel || a.reply)) {
        const path = edges.get(id).path,
          d = Math.max(0.5, path.length / 740);
        const u = ease(t, time, d);
        pos = path.point(a.reply || a.back ? 1 - u : u);
        time += d;
        if (t < time) break;
      }
      if (pos && t < time + 0.8) {
        const filled = a.fill && t > time + 0.05;
        p.group(...pos, filled ? 1.14 - 0.14 * out(t, time + 0.05) : 1, 1 - ease(t, time + 0.6, 0.2), () =>
          chip(p, filled ? a.fill : a.token || a.text || '', 0, 0, filled ? p.theme.good : accent),
        );
      }
    }
  });
}
