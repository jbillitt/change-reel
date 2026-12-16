import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { availableParallelism } from 'node:os';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as builtins from './native-scenes.mjs';
import { frame } from './native-frames.mjs';
import { world } from './native-world.mjs';
import { wardrobe } from './native-cast.mjs';
import { musicWindow } from './motion.js';
import { backdrop, cueTime, shotPlan } from './direction.mjs';
import { FILM, hasFilm } from './setup.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const palettes = {
  studio: '141833 f4f6ff a8b2d3 78ccff 282f58 79d6a6 ff817c',
  blueprint: '092b51 e0f2ff 8cbbde 6ee9ff 123d66 7cf6ba ffad83',
  paper: 'fff4db 302418 715e48 a44823 f4e1bf 31724e af3528',
  iso: 'edf1ff 212944 465674 4953cb d7dffa 188060 bd365a',
  riso: 'ffe9ca 25254a 684f57 c13a59 fcd3a7 08736f c13a59',
  terminal: '071911 b9ffca 73b795 68fcb8 14392d 6cf594 ff8882',
  ink: 'f8f6ec 211f23 59555c a22736 e6e1d7 24684b b12540',
  dusk: '1c1c1c ece6e2 bdb7b1 58c4dd 333336 83c167 fc6255',
  notebook: 'f8f5e9 142c57 475773 18449d e1e6e8 21674e d1403c',
  whiteboard: 'fafafa 171d2c 535969 11559d e2edf7 147443 b02336',
  infographic: 'f4f7fd 1a2d49 495e76 2054ad dbe7fc 127557 b92542',
  diorama: '122639 f8e7c6 c3cddd f6b451 24435d 7ddcb7 ff877a',
  gnome95: 'bdbdbd 101010 424242 000080 ececec 006038 a00000'
};
const clamp = x => Math.max(0, Math.min(1, x));
const seed = value => createHash('sha1').update(String(value)).digest().readUInt32BE(0);

export function painter(look) {
  const [bg, ink, muted, accent, panel, good, bad] = palettes[look].split(' ').map(x => '#' + x);
  const ops = [];
  let dx = 0, dy = 0, scale = 1, alpha = 1;
  const X = x => dx + scale * x, Y = y => dy + scale * y;
  const tint = c => alpha === 1 ? c : c.slice(0, 7) + Math.round(alpha * parseInt(c.slice(7) || 'ff', 16)).toString(16).padStart(2, '0');
  return {
    theme: { bg, ink, muted, accent, panel, good, bad }, ops,
    rect(x, y, w, h, c, r = 0) { ops.push({ rect: [X(x), Y(y), w * scale, h * scale, tint(c), r * scale] }); },
    circle(x, y, r, c) { ops.push({ circle: [X(x), Y(y), scale * r, tint(c)] }); },
    line(x, y, a, b, w, c) { ops.push({ line: [X(x), Y(y), X(a), Y(b), w * scale, tint(c)] }); },
    poly(points, c) { ops.push({ poly: [points.map(([x, y]) => [X(x), Y(y)]), tint(c)] }); },
    text(text, x, y, size, c, o = {}) {
      const font = o.mono || look === 'terminal' ? 2 : o.hand || look === 'notebook' ? 3 : o.weight === 'bold' ? 1 : 0;
      ops.push({ text: [String(text), X(x), Y(y), size * scale, tint(c), o.align || 'left', font, (o.maxWidth || 1920) * scale, o.spoken ?? null] });
    },
    group(x, y, s, opacity, callback) {
      if (opacity <= 0 || s <= 0) return;
      const old = [dx, dy, scale, alpha];
      dx = X(x); dy = Y(y); scale *= s; alpha *= clamp(opacity);
      callback();
      [dx, dy, scale, alpha] = old;
    }
  };
}

// Film subtitles: no speaker chip, centred, in the letterbox when there is one.
function subtitles(p, sc, l, t) {
  const play = sc.world.play, aspect = play.aspect ?? (play.set === 'office' || play.set?.kind === 'office' ? 16 / 9 : 2.39);
  const bar = Math.max(0, (1 - (16 / 9) / aspect) / 2) * 1080;
  const rows = [[]];
  let used = 0;
  for (const word of l.words) {
    if (used && used + word.w.length > 64) { rows.push([]); used = 0; }
    rows.at(-1).push(word); used += word.w.length + 1;
  }
  const active = Math.max(0, rows.findLastIndex(row => row[0]?.start <= t));
  const visible = rows.slice(active - active % 2, active - active % 2 + 2);
  const y = bar > 90 ? 1080 - bar / 2 - visible.length * 22 : 1000 - visible.length * 44;
  visible.forEach((row, i) => {
    const text = row.map(w => w.w).join(' ');
    p.text(text, 962, y + i * 44 + 2, 34, '#000000b0', { align: 'center', maxWidth: 1600 });
    p.text(text, 960, y + i * 44, 34, l.who ? '#ffe9a8' : '#f4f2ee', { align: 'center', maxWidth: 1600 });
  });
}

function captions(p, sc, t) {
  if (sc.silentCaptions || sc.captions === false) return;
  const l = sc.lines?.find(l => t >= l.start && t < l.start + l.len);
  if (!l) return;
  if (sc.world?.play) return subtitles(p, sc, l, t);
  const who = sc.cast?.find(c => c.id === l.who)?.name || sc.persona?.label || sc.narrator || 'Narrator';
  const lines = [[]];
  let used = 0;
  for (const word of l.words) {
    if (used && used + word.w.length > 72) { lines.push([]); used = 0; }
    lines.at(-1).push(word); used += word.w.length + 1;
  }
  const active = Math.max(0, lines.findLastIndex(row => row[0]?.start <= t));
  const visible = lines.slice(active - active % 2, active - active % 2 + 2);
  const y = 1034 - 46 * visible.length;
  p.rect(100, y - 13, 1720, visible.length * 46 + 22, '#080d19ed', 16);
  p.rect(120, y, 207, 43, '#f5eee0', 8);
  p.text(who, 224, y + 5, 26, '#141833', { weight: 'bold', align: 'center', maxWidth: 180 });
  visible.forEach((row, i) => {
    const text = row.map(w => w.w).join(' ');
    const spoken = row.filter(w => t >= w.start).map(w => w.w).join(' ');
    p.text(text, 352, y + i * 46, 34, '#ffffff', { maxWidth: 1440, spoken: [...spoken].length });
  });
}

export function prepare() {
  if (!hasFilm()) throw Error('Build or update the native renderer first: node setup.mjs');
}

// A portable, non-executable alternative to authoring a browser sub-composition.
function layers(p, items, time) {
  for (const item of items) {
    const { type, args, start = 0, end = Infinity, from = [0, 0, 1, 1], to = from, duration = .6 } = item;
    if (time < start || time >= end) continue;
    if (!['rect', 'circle', 'line', 'poly', 'text'].includes(type)) throw Error(`Unknown layer ${type}`);
    const u = 1 - (1 - clamp((time - start) / duration)) ** 4;
    const [x, y, s, a] = from.map((v, i) => v + (to[i] - v) * u);
    p.group(x, y, s, a, () => p[type](...args));
  }
}

export function compose(spec, bed, fps, look, genres) {
  spec.look = look;
  const worlds = [], stages = new Map(), plans = new Map();
  const castSeed = spec.seed ?? spec.pr ?? spec.title;
  const costumes = wardrobe(spec.scenes.flatMap(sc => sc.world?.play?.cast || []), castSeed);
  let direction = seed(spec.music?.seed ?? spec.seed ?? spec.pr ?? spec.title);
  if (spec.tone === 'humour') {
    spec.humour ||= {};
    spec.humour.genre ??= genres[seed('humour:' + (spec.seed ?? spec.pr ?? spec.title)) % genres.length];
  }
  for (const sc of spec.scenes) {
    sc.beats = musicWindow(bed, sc.vstart, sc.vend);
    for (const item of sc.layers || []) {
      if (item.start != null) item.start = cueTime(sc, item.start);
      if (item.end != null) item.end = cueTime(sc, item.end);
    }
    plans.set(sc, shotPlan(sc, spec, direction + plans.size));
    if (sc.native === 'bells' || sc.world) {
      const stage = world(sc, { duration: sc.vend - sc.vstart, beats: sc.beats, direction: direction++, castSeed, costumes, fps, look });
      stages.set(sc, { ...stage, index: worlds.push(stage.meshes) - 1 });
    }
  }
  function layer(sc, t) {
    const p = painter(look), { bg, ink, accent, panel } = p.theme;
    const result = { bg, ops: p.ops };
    if (!sc) {
      const rise = (1 - clamp(t / .8)) ** 4;
      p.rect(130, 354, 110, 10, accent);
      p.text(spec.hook || spec.title, 130, 418 + 60 * rise, 108, ink, { weight: 'bold', maxWidth: 1650 });
      p.text(spec.pr || spec.title, 133, 609, 35, accent, { mono: true, maxWidth: 1600 });
      return result;
    }
    const { x, y, zoom } = plans.get(sc)(t);
    const subject = draw => p.group((1 - zoom) * x, (1 - zoom) * y, zoom, 1, draw);
    if (sc.type !== 'frame') {
      backdrop(p, look);
      subject(() => builtins.scene(p, sc, t, spec));
      if (sc.heading) p.text(sc.heading, 92, 48, 61, ink, { weight: 'bold', maxWidth: sc.humour ? 1070 : 1480 });
      if (look === 'terminal') for (let row = 0; row < 1080; row += 6) p.rect(0, row, 1920, 1, '#030e0655');
    } else {
      const stage = stages.get(sc);
      if (stage) {
        result.world = stage.index;
        result.samples = stage.draw(p, t - sc.vstart);
      }
      subject(() => {
        if ((sc.native && !stage) || sc.blocks?.length) frame(p, sc, t, spec);
        if (sc.layers) layers(p, sc.layers, t - sc.vstart);
      });
    }
    if (spec.tone === 'humour') builtins.humour(p, sc, t, spec);
    if (spec.chapters !== false) {
      const w = 1920 / spec.scenes.length;
      spec.scenes.forEach((s, i) => {
        p.rect(i * w, 0, w - 4, 8, panel);
        p.rect(i * w, 0, (w - 4) * clamp((t - s.start) / (s.end - s.start)), 8, accent);
      });
    }
    captions(p, sc, t);
    return result;
  }
  return { worlds, at(t) {
    const index = spec.scenes.findLastIndex(s => s.vstart <= t);
    const sc = spec.scenes[index];
    if (sc?.tin && t < sc.vstart + sc.tin) {
      const u = clamp((t - sc.vstart) / sc.tin);
      return { layers: [layer(spec.scenes[index - 1], t), layer(sc, t)], transition: sc.transition, progress: u * u * (3 - 2 * u) };
    }
    return { layers: [layer(sc, t)], transition: 'cut', progress: 1 };
  } };
}

const BT709 = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];

export async function render({ spec, bed, look, genres, proj, out, total, clips, snapAt, run, env }) {
  const fps = Number(process.env.REEL_FPS || 30);
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw Error('REEL_FPS must be 1-120');
  const times = snapAt ? snapAt.split(',').map(Number) : Array.from({ length: Math.ceil(total * fps) }, (_, i) => i / fps);
  if (times.some(t => !Number.isFinite(t) || t < 0 || t >= total)) throw Error(`Snapshot times must be in [0, ${total})`);
  const film = compose(spec, bed, fps, look, genres);
  const fonts = ['latin', 'latin-ext'].flatMap(set => [`@fontsource-variable/archivo/files/archivo-${set}-wdth-normal.woff2`,
    `@fontsource/jetbrains-mono/files/jetbrains-mono-${set}-500-normal.woff2`, `@fontsource/caveat/files/caveat-${set}-600-normal.woff2`])
    .map(name => join(here, 'node_modules', name));
  // Stream scene data with backpressure. Raw pixels go straight from Rust to FFmpeg.
  const draw = async (encode = []) => {
    function* frames() {
      yield JSON.stringify({ fonts, worlds: film.worlds, encode, yuv: encode.length > 0, lint: !!snapAt && process.env.REEL_LINT !== '0' }) + '\n';
      for (const t of times) yield JSON.stringify(film.at(t)) + '\n';
    }
    const child = spawn(FILM, { env, cwd: proj, stdio: ['pipe', 'ignore', 'inherit'] });
    const [exit, stream] = await Promise.allSettled([once(child, 'close'), pipeline(frames(), child.stdin)]);
    if (exit.status === 'rejected') throw exit.reason;
    if (stream.status === 'rejected' && stream.reason.code !== 'EPIPE') throw stream.reason;
    if (exit.value[0] !== 0) throw Error(`Native renderer stopped: ${exit.value.join(' ')}`);
    if (stream.status === 'rejected') throw stream.reason;
  };
  if (snapAt) {
    await draw();
    mkdirSync(out, { recursive: true });
    run('ffmpeg', ['-v', 'error', '-y', '-i', '%04d.png', '-vf', `scale=480:-2,tile=3x${Math.ceil(times.length / 3)}`,
      '-frames:v', '1', join(out, 'contact-sheet.jpg')], proj);
    times.forEach((t, i) => copyFileSync(join(proj, `${String(i).padStart(4, '0')}.png`), join(out, `frame-${String(i).padStart(2, '0')}-at-${t}s.png`)));
    return;
  }
  // The renderer sends BT.709 limited-range 4:2:0, already converted on its worker threads.
  const args = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', ...BT709, '-s', '1920x1080', '-r', String(fps), '-i', 'pipe:0'];
  const mix = [];
  for (const { src, start = 0, volume = 1 } of clips) {
    args.push('-i', src);
    const i = mix.length;
    mix.push(`[${i + 1}:a]aresample=44100,adelay=${Math.round(start * 1000)}:all=1,volume=${volume}[a${i}]`);
  }
  if (mix.length) args.push('-filter_complex', [...mix,
    `${mix.map((_, i) => `[a${i}]`).join('')}amix=inputs=${mix.length}:normalize=0,alimiter=limit=0.96:level=false:latency=1,apad[a]`].join(';'));
  const mb = Number(process.env.REEL_MAX_MB || spec.maxMB || 9.5);
  const fit = sized(total, mb);
  const direct = directEncode(total, mb);
  if (direct) {
    await draw(['ffmpeg', ...args, '-map', '0:v', ...(mix.length ? ['-map', '[a]', '-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`, '-ac', '2'] : []),
      '-t', String(total), ...direct, '-movflags', '+faststart', 'film.mp4']);
    const file = join(proj, 'film.mp4');
    if (statSync(file).size <= mb * 1024 * 1024) {
      copyFileSync(file, out);
      return;
    }
    // VBV bounds the video stream, not the container. Retry from the original
    // frames rather than compressing an already fitted video a second time.
  }
  // The fitted encode's first pass reads the same piped frames, on CPU the GPU-bound render leaves idle. It is the
  // first output because FFmpeg names the pass log by global stream index, and pass 2 reads stream 0's.
  if (fit) args.push('-map', '0:v', '-t', String(total), ...fit, '-pass', '1', '-an', '-f', 'null', '-');
  // When the reel is fitted, the master is only an intermediate: fast and near-lossless.
  args.push('-map', '0:v', ...(mix.length ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '192k', '-ac', '2'] : []),
    '-t', String(total), '-c:v', 'libx264', '-threads:v', fit ? halfThreads : threads, '-pix_fmt', 'yuv420p', ...BT709,
    ...(fit ? ['-preset', 'veryfast', '-crf', '10'] : ['-crf', '16']), '-movflags', '+faststart', 'film.mp4');
  await draw(['ffmpeg', ...args]);
  if (fit) run('ffmpeg', ['-v', 'error', '-y', '-i', 'film.mp4', ...fit, '-pass', '2', '-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`,
    '-movflags', '+faststart', out], proj);
  else copyFileSync(join(proj, 'film.mp4'), out);
}

// With enough bitrate, cap a single encode and keep the burst buffer within
// the 4% headroom. Tighter budgets benefit from two-pass allocation across cuts.
const AUDIO_KBPS = 128;
const threads = String(Math.max(1, Math.min(8, Math.floor(availableParallelism() / 2))));
const halfThreads = String(Math.max(1, Math.floor(Number(threads) / 2)));
const videoRate = (total, mb) => Math.floor(mb * 8 * 1024 * .96 / total - AUDIO_KBPS);
export function directEncode(total, mb) {
  const kbps = videoRate(total, mb);
  if (mb >= 1000 || kbps < 6000 || total < 1) return null;
  return ['-c:v', 'libx264', '-threads:v', threads, '-preset', 'veryfast', '-crf', '12', '-maxrate', `${kbps}k`,
    '-bufsize', `${Math.floor(kbps * Math.min(1, total * .03))}k`, '-pix_fmt', 'yuv420p', ...BT709, '-x264-params', 'aq-mode=3'];
}

export function sized(total, maxMB) {
  const mb = Number(process.env.REEL_MAX_MB || maxMB || 9.5);
  if (!(mb > 0)) throw Error('REEL_MAX_MB must be a positive number of megabytes');
  if (mb >= 1000) return null;
  // 4% headroom for the container and rate-control overshoot.
  const kbps = videoRate(total, mb);
  if (kbps < 300) throw Error(`a ${mb} MB budget leaves ${kbps} kb/s of video for ${total.toFixed(1)} s; raise REEL_MAX_MB`);
  return ['-c:v', 'libx264', '-threads:v', halfThreads, '-preset', 'faster', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.6)}k`,
    '-bufsize', `${kbps * 2}k`, '-pix_fmt', 'yuv420p', ...BT709, '-x264-params', 'aq-mode=3', '-passlogfile', 'fit'];
}