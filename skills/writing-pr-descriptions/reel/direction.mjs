import { syncCue } from './motion.js';

// Editorial styles stay square to the page. Physical sets can cut in on a prop.
const directors = {
  editorial: { depth: .035, travel: .85, cut: false },
  workshop: { depth: .13, travel: 1.15, cut: false },
  cinema: { depth: .26, travel: 1.5, cut: true }
};
const styles = {
  blueprint: 'editorial', ink: 'editorial', terminal: 'editorial', notebook: 'editorial',
  whiteboard: 'editorial', gnome95: 'editorial', infographic: 'editorial',
  paper: 'workshop', riso: 'workshop', iso: 'workshop',
  dusk: 'cinema', studio: 'cinema', diorama: 'cinema'
};

// Narration lives on the global clock; artwork starts at the incoming half-transition.
export function cueTime(sc, cue) {
  if (Number.isFinite(cue)) return cue;
  const line = sc.lines?.[cue?.line];
  if (!line) throw Error(`${sc.id || sc.type}: unknown cue line ${cue?.line}`);
  let time = cue.end ? line.start + line.len : line.start;
  if (cue.word != null) {
    const normal = word => String(word).toLowerCase().replace(/[^a-z0-9-]/g, '');
    const key = normal(cue.word);
    const word = Number.isInteger(cue.word) ? line.words[cue.word] :
      line.words.find(w => normal(w.w) === key) ?? line.words.find(w => normal(w.w).startsWith(key));
    if (!word) throw Error(`${sc.id || sc.type}: no "${cue.word}" in line ${cue.line}`);
    time = cue.end ? word.end : word.start;
  }
  return time - sc.vstart + (cue.offset ?? 0);
}

function subject(sc, line, index) {
  if (sc.type === 'cast' && !line.carry) {
    const speaker = sc.cast.findIndex(c => c.id === line.who);
    return [160 + (speaker + .5) * 1600 / sc.cast.length, 535];
  }
  if (sc.type === 'concept') {
    const step = sc.labels?.steps?.[line.step ?? index];
    if (step?.receipt) return [1450, 490];
    if (step?.add || step?.remove) return [710, 516];
    if (step?.to === 'a' || step?.to === 'b') return [step.to === 'a' ? 760 : 1330, 515];
    if (sc.kind === 'points' || sc.kind === 'gate') return [820, 505];
  }
  if (sc.type === 'user' && line.show === 'after') return [1190, 520];
  return [960, 510];
}

export function shotPlan(sc, spec, seed) {
  const style = directors[sc.director ?? spec.director ?? styles[spec.look]];
  if (!style) throw Error('director must be editorial, workshop or cinema');
  const clock = { beats: sc.beats };
  const snap = (t, part) => sc.vstart + syncCue(clock, t - sc.vstart, part);
  const wide = { x: 960, y: 510, zoom: 1 };
  const shots = [];
  if (sc.shots) {
    for (const s of sc.shots) {
      const at = sc.vstart + cueTime(sc, s.line == null ? s.at : s);
      shots.push({ ...wide, ...s, at: s.sync ? snap(at, s.sync === 'beat' ? undefined : s.sync) : at });
    }
  } else if (sc.type !== 'frame' && !['flow', 'card'].includes(sc.type)) {
    const lines = sc.lines;
    lines.forEach((line, i) => {
      const [x, y] = subject(sc, line, i);
      const reveal = line.do?.[0]?.at ?? .22;
      const at = snap(line.start + line.len * reveal, i % 2 ? 'bass' : undefined);
      const last = i === lines.length - 1;
      const readable = ['code', 'board', 'story'].includes(sc.type) || line.carry || sc.humour;
      const amount = readable ? .033 : style.depth * (.84 + .05 * ((seed + i) % 4));
      const zoom = last && lines.length > 1 && x === 960 ? 1 : 1 + amount;
      const cut = style.cut && !readable && i > 0 && !last && x !== shots.at(-1)?.x && (i + seed) % 2 === 0;
      shots.push({ at, x, y, zoom, cut, duration: Math.min(line.len * .65, style.travel) });
    });
  }
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    if (![s.x, s.y, s.zoom, s.at, s.duration ?? style.travel].every(Number.isFinite) || s.zoom < 1 ||
        s.zoom > 5 || (s.duration ?? style.travel) <= 0 || (i && s.at <= shots[i - 1].at)) {
      throw Error('Shots need increasing times, positive durations and zoom in [1,5]');
    }
  }
  return t => {
    let prev = wide;
    for (const s of shots) {
      const begin = Math.max(sc.vstart, prev.at ?? sc.vstart, s.at - (s.duration ?? style.travel));
      if (t >= s.at) { prev = s; continue; }
      if (s.cut || t <= begin) break;
      const u = (t - begin) / (s.at - begin);
      const p = u ** 4 * (35 + u * (-84 + u * (70 - 20 * u)));
      const blend = key => prev[key] + (s[key] - prev[key]) * p;
      return { x: blend('x'), y: blend('y'), zoom: blend('zoom') };
    }
    return prev;
  };
}

export function backdrop(p, look) {
  const { panel, accent } = p.theme;
  if (look === 'blueprint' || look === 'notebook') {
    for (let y = 0; y < 1080; y += 48) p.line(0, y, 1920, y, 1, panel);
    if (look === 'blueprint') {
      for (let x = 0; x < 1920; x += 48) p.line(x, 0, x, 1080, 1, panel);
      for (let x = 48; x < 1920; x += 48) p.line(x, 20, x, x % 240 ? 26 : 39, 2, accent);
    } else p.line(72, 0, 72, 1080, 2, '#df7463');
  } else if (look === 'studio' || look === 'diorama' || look === 'dusk') {
    for (let i = 18; i > 0; i--) {
      p.circle(420, 170, i * 61, '#e4a36204');
      p.circle(1500, 880, i * 48, '#5792dc03');
    }
  } else if (look === 'iso') {
    for (let x = -1920; x < 1920; x += 120) {
      p.line(x, 0, x + 1870, 1080, 1, panel);
      p.line(x, 1080, x + 1870, 0, 1, panel);
    }
  } else if (look === 'paper' || look === 'riso') {
    p.rect(57, 46, 10, 83, accent);
    for (let x = 0; x < 16; x++) for (let y = 0; y < 6; y++) {
      p.circle(1560 + 18 * x, 42 + 15 * y, (6 - y) * .85, accent + '60');
    }
  } else if (look === 'infographic') {
    p.rect(92, 137, 175, 7, accent);
  }
}
