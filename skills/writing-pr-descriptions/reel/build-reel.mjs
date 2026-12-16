// Build a change reel from reel.json: voice each line, time scenes to the audio, render to MP4. Local only.
// Usage: node build-reel.mjs <reel.json> <out.mp4> [--silent]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CACHE, CB_PY, LOCKDOWN, PHONON_REFS, SOUNDFONT, VENV_PY, hasNaturalVoices, hasPhononVoices } from './setup.mjs';
import { prepare, render } from './native-film.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const [specPath, outPath] = args;
const silent = args.includes('--silent');
// --snapshot 3,12,20 writes PNG frames to <out> (a folder) instead of rendering a video.
const snapAt = args.includes('--snapshot') ? args[args.indexOf('--snapshot') + 1] : null;

const VOICES = ['af_heart', 'af_nova', 'af_sky', 'am_adam', 'am_michael', 'bf_emma', 'bf_isabella', 'bm_george'];
const ROLES = ['neutral', 'changed', 'added', 'removed', 'flag'];
// Serious looks, picked by seed. The humour pack is opt-in only, via tone: 'humour'.
export const LOOKS = ['studio', 'blueprint', 'paper', 'iso', 'riso', 'terminal', 'ink', 'dusk', 'notebook', 'whiteboard', 'infographic', 'diorama'];
// Asked for by name only, never picked by seed.
const NAMED_ONLY = ['gnome95'];
// The seed picks any of these but traffic-news, which needs its own ticker text.
export const HUMOUR = ['sportscast', 'nature-doc', 'heist', 'auction', 'wrestling', 'bakeoff', 'awards', 'mecha', 'trailer', 'traffic-news'];
const TONES = ['default', 'humour'];
// How many code states each native code block reads: [min, max].
const CODE_BLOCKS = {
  'code-diff': [2, 2], 'code-morph': [2, 8], 'code-typing': [1, 1], 'code-highlight': [1, 1], 'code-scroll': [1, 1],
  'code-3d-extrude': [1, 1], 'code-particle-assemble': [1, 1], 'code-shader-dissolve': [1, 1],
};
// The native compositor uses the arriving scene's transition.
export const TRANSITIONS = ['cut', 'push', 'push-up', 'blur', 'zoom', 'iris', 'wipe', 'blinds', 'light-leak', 'dip', 'glitch'];
// Procedural beds in music_procedural.py.
export const MUSIC_STYLES = ['jazz', 'lofi', 'garage', 'fighter', 'rocksteady', 'rumba', 'powermetal', 'deephouse', 'techno',
  'pop', 'funk', 'arcade'];
const MUSIC_TAKES = ['warm', 'tight', 'open'];
// The story layer of music_procedural.py: what each scene feels like, how the colour parts are arranged, the
// instrument that colours them, and how the piece ends.
export const MUSIC_EMOTIONS = ['calm', 'warm', 'curious', 'playful', 'tense', 'triumphant'];
export const MUSIC_ARRANGEMENTS = ['through', 'refrain', 'build', 'breath'];
export const MUSIC_ENDINGS = ['button', 'ring', 'stinger'];
export const MUSIC_COLOURS = ['glock', 'celesta', 'musicbox', 'bells', 'marimba', 'harp', 'pizz', 'strings', 'slowstrings',
  'tremolo', 'brass', 'horn', 'mutetrumpet', 'choir', 'flute', 'warmpad', 'organ'];
const emotionOk = (e) => e === undefined || MUSIC_EMOTIONS.includes(e)
  || (Array.isArray(e) && e.length >= 1 && e.length <= 3 && e.every((x) => MUSIC_EMOTIONS.includes(x)));

// The story as the music reads it: each scene's energy (0-1) and emotion, and when someone is speaking. Energy comes
// from what the scene is (a play, the code panel, the checklist, the closing card), where it sits in the reel (rising
// to a peak about 70% of the way through), and the play's own events: a blackout drops it, a crowd arriving lifts it.
// A scene's "music": { "energy", "emotion" } overrides both.
export function storyArc(spec, total, open = 0) {
  const m = typeof spec.music === 'object' ? spec.music : {};
  const arcOf = Array.isArray(m.emotion) ? m.emotion : m.emotion ? [m.emotion] : [];
  const emotionAt = (pos) => arcOf.length ? arcOf[Math.min(arcOf.length - 1, Math.floor(pos * arcOf.length))] : undefined;
  const shape = (pos) => (pos < 0.72 ? 0.35 + 0.65 * pos / 0.72 : 1 - 0.5 * (pos - 0.72) / 0.28);
  const scenes = [];
  if (open > 0) scenes.push({ t0: 0, t1: open, energy: 0.6, emotion: emotionAt(0) });
  for (const sc of spec.scenes) {
    const play = sc.world?.play;
    let e = sc.native === 'code' ? 0.32 : sc.native === 'check' ? 0.62 : sc.type === 'card' ? 0.85 : play ? 0.55 : 0.5;
    if (play) {
      const acts = play.action || [];
      if (acts.some((a) => a.who === 'lights' && ['dim', 'set'].includes(a.do))) e -= 0.3;
      if ((play.props || []).some((p) => p.appear?.curve === 'exponential')) e += 0.2;
      if (acts.some((a) => ['panic', 'run', 'cheer', 'launch', 'jump'].includes(a.do))) e += 0.1;
    }
    const pos = ((sc.start + sc.end) / 2) / Math.max(total, 1);
    e = sc.music?.energy ?? Math.min(1, Math.max(0, e + 0.3 * (shape(pos) - 0.6)));
    scenes.push({ t0: sc.start, t1: sc.end, energy: Math.round(e * 100) / 100, emotion: sc.music?.emotion ?? emotionAt(pos) });
  }
  const speech = spec.scenes.flatMap((sc) => (sc.lines || []).filter((l) => l.len).map((l) => [l.start, l.start + l.len]));
  const brief = Object.fromEntries(['arrangement', 'colour', 'ending', 'lift'].filter((k) => m[k] !== undefined).map((k) => [k, m[k]]));
  return { scenes, speech, ...brief };
}

// The same seed always picks the same look, so a PR's reel keeps its style across rebuilds.
export function pickLook(spec) {
  if (spec.look) return spec.look;
  const seed = String(spec.seed ?? spec.pr ?? spec.title);
  const h = createHash('sha1').update(seed).digest();
  return LOOKS[h.readUInt32BE(0) % LOOKS.length];
}

// Fail fast, before minutes of model work, with the JSON path of every problem.
export function validate(spec) {
  const errs = [];
  const need = (cond, path, msg) => { if (!cond) errs.push(`${path}: ${msg}`); };
  const str = (v) => typeof v === 'string' && v.trim() !== '';
  need(str(spec.title), 'title', 'required string');
  for (const k of ['hook', 'pr']) need(spec[k] === undefined || str(spec[k]), k, 'must be a non-empty string');
  need(spec.music === undefined || str(spec.music) || (spec.music && MUSIC_STYLES.includes(spec.music.style)
    && (spec.music.bpm === undefined || (typeof spec.music.bpm === 'number' && spec.music.bpm >= 60 && spec.music.bpm <= 180))
    && (spec.music.take === undefined || MUSIC_TAKES.includes(spec.music.take))
    && (spec.music.synth === undefined || typeof spec.music.synth === 'boolean')
    && emotionOk(spec.music.emotion)
    && (spec.music.arrangement === undefined || MUSIC_ARRANGEMENTS.includes(spec.music.arrangement))
    && (spec.music.ending === undefined || MUSIC_ENDINGS.includes(spec.music.ending))
    && (spec.music.colour === undefined || MUSIC_COLOURS.includes(spec.music.colour))
    && (spec.music.lift === undefined || typeof spec.music.lift === 'boolean')),
    'music', `must be a MusicGen prompt, or { "style": one of ${MUSIC_STYLES.join(', ')}, "seed"?, "bpm"?, "take"?: ${MUSIC_TAKES.join('|')}, "synth"?, `
    + `"emotion"?: one of ${MUSIC_EMOTIONS.join('|')} or a list of up to three (opening, middle, close), "arrangement"?: ${MUSIC_ARRANGEMENTS.join('|')}, `
    + `"ending"?: ${MUSIC_ENDINGS.join('|')}, "colour"?: ${MUSIC_COLOURS.join('|')}, "lift"?: true }`);
  (spec.scenes || []).forEach((s, i) => {
    if (s.music === undefined) return;
    need(s.music && typeof s.music === 'object' && (s.music.energy === undefined || (typeof s.music.energy === 'number' && s.music.energy >= 0 && s.music.energy <= 1))
      && (s.music.emotion === undefined || MUSIC_EMOTIONS.includes(s.music.emotion)),
    `scenes[${i}].music`, `must be { "energy"?: 0-1, "emotion"?: one of ${MUSIC_EMOTIONS.join(', ')} }`);
  });
  need(spec.look === undefined || LOOKS.includes(spec.look) || NAMED_ONLY.includes(spec.look), 'look', 'must be one of ' + LOOKS.concat(NAMED_ONLY).join(', '));
  if (spec.humour !== undefined) {
    need(spec.tone === 'humour', 'humour', 'only allowed with tone: humour');
    need(spec.humour.genre === undefined || spec.humour.genre === 'none' || HUMOUR.includes(spec.humour.genre), 'humour.genre', 'must be one of ' + HUMOUR.join(', '));
    need(spec.humour.overlay === undefined, 'humour.overlay', 'script overlays ended in 2.0: use humour.genre');
  }
  need(spec.tone === undefined || TONES.includes(spec.tone), 'tone', 'must be default or humour');
  need(spec.seed === undefined || ['string', 'number'].includes(typeof spec.seed), 'seed', 'must be a string or number');
  need(spec.maxMB === undefined || (typeof spec.maxMB === 'number' && spec.maxMB > 0), 'maxMB', 'must be a positive number of megabytes (GitHub takes 10 on free plans, 100 on paid)');
  for (const k of ['coldOpen', 'chapters']) need(spec[k] === undefined || typeof spec[k] === 'boolean', k, 'must be true or false');
  if ((spec.scenes || []).some((s) => s.type === 'frame'))
    need(spec.scenario && str(spec.scenario.world), 'scenario', 'a reel with frame scenes records its dealt world: "scenario": { "world", "telling", "set", "cast", "event", "composition", "twist" } (node reel/pick-scenario.mjs)');
  need(Array.isArray(spec.scenes) && spec.scenes.length > 0, 'scenes', 'required non-empty array');
  const frameIds = new Set();
  (spec.scenes || []).forEach((s, i) => {
    const p = `scenes[${i}]`;
    need(['frame', 'cast', 'flow', 'concept', 'story', 'custom', 'board', 'code', 'user', 'card'].includes(s.type), `${p}.type`, 'must be frame, cast, flow, concept, story, custom, board, code, user or card');
    need(s.transition === undefined || TRANSITIONS.includes(s.transition), `${p}.transition`, 'must be one of ' + TRANSITIONS.join(', '));
    need(s.transitionLen === undefined || (typeof s.transitionLen === 'number' && s.transitionLen >= 0.2 && s.transitionLen <= 1.5), `${p}.transitionLen`, 'must be 0.2-1.5 seconds');
    if (s.type === 'card') { need(str(s.text), `${p}.text`, 'required string'); return; }
    if (s.type === 'frame') {
      need(typeof s.id === 'string' && /^[a-z][a-z0-9-]{0,40}$/.test(s.id) && !frameIds.has(s.id), `${p}.id`, 'required, unique, lower-case letters, digits and hyphens');
      frameIds.add(s.id);
      need(s.src === undefined, `${p}.src`, 'HTML frames ended in 2.0: draw it with layers, a world or code blocks, or a native scene');
      need(str(s.native) || s.world?.objects?.length || s.world?.play || s.layers?.length || s.blocks?.length, p, 'a frame needs native, world, layers or blocks');
      const lines = s.lines || [];
      need(Array.isArray(lines), `${p}.lines`, 'must be an array');
      if (s.native === 'check') {
        // The reviewer's checklist panel: each card drops on its word in the first line.
        const said = (lines[0]?.say || '').toLowerCase().match(/[a-z0-9-]+/g) || [];
        need(Array.isArray(s.checks) && s.checks.length >= 1 && s.checks.length <= 3, `${p}.checks`, 'a check panel needs 1-3 checks: [{ word, name, detail }]');
        (Array.isArray(s.checks) ? s.checks : []).forEach((c, k) => {
          need(str(c?.word) && said.includes(c.word.toLowerCase()), `${p}.checks[${k}].word`, 'must be a word spoken in lines[0]');
          need(str(c?.name) && c.name.length <= 14, `${p}.checks[${k}].name`, 'required, at most 14 characters');
          need(str(c?.detail) && c.detail.length <= 48, `${p}.checks[${k}].detail`, 'required, at most 48 characters (two lines on the card)');
        });
      }
      const actors = new Map((s.world?.play?.cast || []).map((c) => [c.id, c]));
      if (s.world?.play) {
        const play = s.world.play, ids = new Set();
        for (const [k, list] of [['cast', play.cast], ['props', play.props]]) (list || []).forEach((c, j) => {
          need(typeof c.id === 'string' && /^[a-z][a-z0-9-]*$/.test(c.id) && !ids.has(c.id), `${p}.world.play.${k}[${j}].id`, 'required, unique, lower-case');
          ids.add(c.id);
        });
        need(Array.isArray(play.shots) && play.shots.length > 0, `${p}.world.play.shots`, 'a play needs a shot list');
      }
      lines.forEach((l, j) => {
        need(str(l.say), `${p}.lines[${j}].say`, 'required string');
        need(l.pause === undefined || (typeof l.pause === 'number' && l.pause >= 0 && l.pause <= 6), `${p}.lines[${j}].pause`, 'seconds of silence before the line, 0-6');
        if (l.who !== undefined) {
          need(actors.has(l.who), `${p}.lines[${j}].who`, `unknown actor "${l.who}" in world.play.cast`);
          need(VOICES.includes(actors.get(l.who)?.voice), `${p}.lines[${j}].who`, `cast "${l.who}" speaks, so give it a voice: ` + VOICES.join(', '));
        }
      });
      if (lines.length) need(VOICES.includes(s.voice), `${p}.voice`, 'must be one of ' + VOICES.join(', '));
      else need(typeof s.hold === 'number' && s.hold > 0, `${p}.hold`, 'a frame with no lines needs hold (seconds on screen)');
      const point = (v) => v === undefined || (Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) && v[0] >= 0 && v[0] < Math.max(1, lines.length) && v[1] >= 0 && v[1] <= 1);
      (s.blocks || []).forEach((b, k) => {
        const bp = `${p}.blocks[${k}]`;
        need(b.block in CODE_BLOCKS && b.src === undefined, `${bp}.block`, 'must be one of ' + Object.keys(CODE_BLOCKS).join(', ') + ' (HTML blocks ended in 2.0)');
        const range = CODE_BLOCKS[b.block];
        if (range) {
          need(Array.isArray(b.states) && b.states.length >= range[0] && b.states.length <= range[1] && b.states.every(str),
            `${bp}.states`, `${b.block} needs ${range[0] === range[1] ? range[0] : range.join('-')} code state(s), the real code before and after`);
          need(str(b.lang), `${bp}.lang`, 'required: the language, such as ts, js, cs or python');
        }
        need(point(b.at) && point(b.until), `${bp}`, 'at and until are [line index, fraction of that line]');
        need(b.box === undefined || (Array.isArray(b.box) && b.box.length === 3 && b.box.every((n) => typeof n === 'number')), `${bp}.box`, 'must be [x, y, width] in 1920x1080 pixels');
      });
      return;
    }
    need(Array.isArray(s.lines) && s.lines.length > 0, `${p}.lines`, 'required non-empty array');
    const lines = s.lines || [];
    lines.forEach((l, j) => need(str(l.say), `${p}.lines[${j}].say`, 'required string'));
    if (s.type === 'cast') {
      const ids = new Set();
      (s.cast || []).forEach((c, k) => {
        const cp = `${p}.cast[${k}]`;
        need(str(c.id), `${cp}.id`, 'required string'); ids.add(c.id);
        need(str(c.name), `${cp}.name`, 'required string');
        need(ROLES.includes(c.role), `${cp}.role`, 'must be one of ' + ROLES.join(', '));
        need(VOICES.includes(c.voice), `${cp}.voice`, 'must be one of ' + VOICES.join(', '));
      });
      need(ids.size > 0, `${p}.cast`, 'required non-empty array');
      lines.forEach((l, j) => {
        need(ids.has(l.who), `${p}.lines[${j}].who`, `unknown actor "${l.who}"`);
        if (l.carry) {
          need(str(l.carry.label), `${p}.lines[${j}].carry.label`, 'required string');
          need(ids.has(l.carry.to), `${p}.lines[${j}].carry.to`, `unknown actor "${l.carry.to}"`);
        }
      });
    }
    if (s.type === 'board') {
      need(VOICES.includes(s.voice), `${p}.voice`, 'must be one of ' + VOICES.join(', '));
      lines.forEach((l, j) => need(str(l.write), `${p}.lines[${j}].write`, 'required string'));
    }
    if (s.type === 'custom') need(s.name === 'bus-diversion' && s.src === undefined, `${p}`, 'the only custom scene is name: bus-diversion; draw others as frames (script scenes ended in 2.0)');
    if (s.type === 'story' || s.type === 'custom') need(VOICES.includes(s.voice), `${p}.voice`, 'must be one of ' + VOICES.join(', '));
    if (s.type === 'concept') {
      need(['points', 'gate', 'fill', 'translate', 'stack', 'basket', 'pan', 'carousel', 'counter'].includes(s.kind), `${p}.kind`, 'must be points, gate, fill, translate, stack, basket, pan, carousel or counter');
      need(VOICES.includes(s.voice), `${p}.voice`, 'must be one of ' + VOICES.join(', '));
    }
    if (s.type === 'flow') {
      need(VOICES.includes(s.voice), `${p}.voice`, 'must be one of ' + VOICES.join(', '));
      const nodes = new Set(), edges = new Set();
      (s.nodes || []).forEach((n, k) => {
        need(str(n.id) && str(n.label) && Number.isInteger(n.x) && Number.isInteger(n.y), `${p}.nodes[${k}]`, 'needs id, label and integer x, y');
        nodes.add(n.id);
      });
      need(nodes.size > 1, `${p}.nodes`, 'needs at least two nodes');
      (s.edges || []).forEach((e, k) => {
        need(str(e.id) && nodes.has(e.from) && nodes.has(e.to), `${p}.edges[${k}]`, 'needs an id and from/to that name nodes');
        edges.add(e.id);
      });
      lines.forEach((l, j) => (l.do || []).forEach((a, k) => {
        const ap = `${p}.lines[${j}].do[${k}]`;
        [].concat(a.travel || []).concat(a.draw || [], a.retire || [], a.reply || [], a.to || []).forEach((id) => need(edges.has(id), ap, `unknown edge "${id}"`));
        [a.switch, a.pulse, a.morph, a.reveal].filter(Boolean).forEach((id) => need(nodes.has(id), ap, `unknown node "${id}"`));
        if (a.note) need(nodes.has(a.note) || edges.has(a.note), ap, `unknown node or edge "${a.note}"`);
      }));
    }
    if (s.type === 'code') {
      need(VOICES.includes(s.voice), `${p}.voice`, 'must be one of ' + VOICES.join(', '));
      need(str(s.file), `${p}.file`, 'required string (the path shown in the header)');
      lines.forEach((l, j) => need(Array.isArray(l.diff) && l.diff.length > 0 && l.diff.length <= 12 && l.diff.every((d) => typeof d === 'string' && /^[+ -]/.test(d)),
        `${p}.lines[${j}].diff`, '1-12 real diff lines, each starting with +, - or a space'));
    }
    if (s.type === 'user') {
      need(s.persona && str(s.persona.initials) && str(s.persona.label), `${p}.persona`, 'needs initials and label');
      need(s.persona && VOICES.includes(s.persona.voice), `${p}.persona.voice`, 'must be one of ' + VOICES.join(', '));
      need(s.screen && str(s.screen.title) && str(s.screen.before), `${p}.screen`, 'needs title and before');
      const shows = lines.some((l) => l.show === 'after');
      if (shows) need(str(s.screen && s.screen.after) && str(s.screen && s.screen.action), `${p}.screen`,
        'a line with "show": "after" needs screen.after and screen.action (the button the user clicks)');
    }
  });
  return errs;
}

// When the voice says each word of a line: from Whisper's timings when the voice engine gave them
// (points of [fraction of the text, seconds]), else spread by word length.
export function wordTimes(say, start, len, points) {
  const words = say.trim().split(/\s+/), total = words.join(' ').length || 1;
  // Preserve real gaps between aligned words. Text fractions are only needed
  // when Whisper splits or merges a word (for example, a spoken acronym).
  if (points?.length === 1 + 2*words.length && points.every(([,t],i) => Number.isFinite(t) && (!i || t >= points[i-1][1]))) {
    return words.map((w,i) => ({ w, start: start + Math.min(len,points[2*i+1][1]), end: start + Math.min(len,points[2*i+2][1]) }));
  }
  const at = (f) => {
    if (!points || points.length < 2) return len * .94 * f;
    for (let i = 1; i < points.length; i++) {
      const [f0, t0] = points[i - 1], [f1, t1] = points[i];
      if (f <= f1) return f1 > f0 ? t0 + (t1 - t0) * (f - f0) / (f1 - f0) : t1;
    }
    return points[points.length - 1][1];
  };
  let pos = 0;
  return words.map((w) => {
    const s = at(pos / total), e = at(Math.min(1, (pos + w.length) / total));
    pos += w.length + 1;
    return { w, start: +(start + s).toFixed(3), end: +(start + e).toFixed(3) };
  });
}

// Words spelt one way and said two ways. Voice engines read spelling, so the spoken text gets a respelling chosen
// from the sentence ("it was read" -> red, "to read" -> reed). Captions keep the real word. Whisper hears "red" and
// "reed" as distinct words. "live" is left alone: no respelling of it could be checked, and "lyve" was heard as "leave".
const PAST_AUX = /^(has|have|had|having|was|were|is|are|be|been|being|got|gets|get)$/;
const PRESENT_AUX = /^(to|will|would|can|could|should|shall|must|may|might|do|does|did|don't|doesn't|didn't|won't|can't|cannot|please|let's|always|never|often|then)$/;
const SINGULAR = /^(it|he|she|this|that|which|who|everyone|nobody|someone)$/;
// A plural or first/second-person subject reads in the present ("users read"); a singular noun would say "reads".
const PLURAL_SUBJECT = /^(i|you|we|they|people|both|all|many|some|few)$|[^s]s$/;
export function sayHeteronyms(text) {
  const parts = text.split(/(\s+)/), bare = parts.map((p) => p.toLowerCase().replace(/[^a-z'-]/g, ''));
  const pastSentence = /\b\w*[^e\s]ed\b|\b(was|were|had|did|yesterday|before|previously|used to)\b/i.test(text);
  const near = (i, step) => { for (let j = i + step; j >= 0 && j < parts.length; j += step) if (bare[j]) return bare[j]; return ''; };
  // A word that opens a sentence is an instruction ("Read the docs"), so it takes the present.
  const opens = (i) => { for (let j = i - 1; j >= 0; j--) if (parts[j].trim()) return /[.!?:;]["')\]]*$/.test(parts[j]); return true; };
  const keep = (orig, spoken) => orig.replace(/[A-Za-z]+/, (w) => (w[0] === w[0].toUpperCase() ? spoken[0].toUpperCase() + spoken.slice(1) : spoken));
  return parts.map((p, i) => {
    const w = bare[i], prev = near(i, -1), next = near(i, 1);
    if (w === 'read' || w === 'reread') {
      const past = PRESENT_AUX.test(prev) || next === 'only' || opens(i) ? false
        : PAST_AUX.test(prev) || SINGULAR.test(prev) || (/^[a-z]+$/.test(prev) && !PLURAL_SUBJECT.test(prev)) ? true : pastSentence;
      return keep(p, (w === 'reread' ? 're' : '') + (past ? 'red' : 'reed'));
    }
    if (w === 'read-only') return keep(p, 'reed');
    return p;
  }).join('');
}

export const ENGINES = ['phonon', 'chatterbox', 'http'];
// Phonon when set up, then Chatterbox; REEL_TTS picks one. Chatterbox clones each voice from a Phonon clip, so it
// runs without Phonon only when every clip it needs is already made (refsReady).
export function pickEngine(asked, { phonon, chatterbox, refsReady }) {
  if (asked && !ENGINES.includes(asked)) throw new Error(`REEL_TTS=${asked} is not a voice engine. Use phonon, chatterbox or http.`);
  const engine = asked || (phonon ? 'phonon' : chatterbox && refsReady ? 'chatterbox' : null);
  if (!engine) throw new Error('No voice engine is set up. Run: node setup.mjs, or build with --silent');
  if (engine === 'phonon' && !phonon) throw new Error('REEL_TTS=phonon, but the Phonon voices are not set up. Run: node setup.mjs');
  if (engine === 'chatterbox' && !chatterbox) throw new Error('REEL_TTS=chatterbox, but it is not installed. Run: node setup.mjs --natural-voices');
  if (engine === 'chatterbox' && !refsReady && !phonon) throw new Error('Chatterbox clones its voices from Phonon clips, but the Phonon voices are not set up. Run: node setup.mjs');
  return engine;
}

// The finished soundtrack: voice, effects and music summed, then set to -14 LUFS with true peaks under -1.5 dBTP, the
// level video platforms play at. Two passes: the first measures, the second applies one fixed gain (linear), so the
// voice keeps its dynamics instead of being levelled word by word.
function masterMix(stems, ffmpeg, proj, total) {
  const ins = stems.flatMap((c) => ['-i', c.src]);
  const sum = stems.map((c, i) => `[${i}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${c.volume ?? 1}[m${i}]`).join(';')
    + `;${stems.map((_, i) => `[m${i}]`).join('')}amix=inputs=${stems.length}:normalize=0,atrim=0:${total}`;
  const probe = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...ins, '-filter_complex', sum + ',loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'],
    { cwd: proj, encoding: 'utf8' });
  const m = (probe.stderr || '').match(/\{[^{}]*"input_i"[^{}]*\}/);
  const j = m && JSON.parse(m[0]);
  const measured = j && Number.isFinite(Number(j.input_i)) && Number(j.input_i) > -60
    ? `:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true` : '';
  // The limiter after it keeps sample peaks 2 dB down: AAC overshoots a wave that already touches -1.5 dBTP.
  ffmpeg(ins, `${sum},loudnorm=I=-14:TP=-1.5:LRA=11${measured},aresample=44100,alimiter=limit=0.79:attack=1:release=60:level=false[out]`, 'audio/final.wav');
  return 'audio/final.wav';
}

// An opt-in voice server on this machine with an OpenAI-style speech endpoint.
async function speakHttp(jobs) {
  const url = new URL(process.env.REEL_TTS_URL || 'http://127.0.0.1:3900/v1/audio/speech');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('REEL_TTS_URL must point at this machine (127.0.0.1, localhost or [::1])');
  const voices = JSON.parse(process.env.REEL_TTS_VOICES || '{}');
  for (const j of jobs) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.REEL_TTS_MODEL || 'tts-1', voice: voices[j.voice] || j.voice, input: j.text, response_format: 'wav' }) });
    if (!res.ok) throw new Error(`voice server: ${res.status} ${(await res.text()).slice(0, 200)}`);
    writeFileSync(j.out, Buffer.from(await res.arrayBuffer()));
  }
}

// Effects that fill the room. At most one in 6 s, and max(2, total / 15) in a reel.
export const BIG = new Set(['sparkle', 'chime', 'notification', 'riser', 'impact-bass', 'impact-bass-1', 'impact-bass-2', 'whoosh-cinematic']);

// Keep the cues a viewer can hear as separate events. Author cues (a line's sfx) are placed before automatic ones,
// each in time order; a cue that breaks a rule is dropped and logged, and a dropped cue never counts towards a limit.
export function budgetCues(cues, total) {
  const cap = Math.max(2, Math.ceil(total / 15)), kept = [];
  const order = [...cues].sort((a, b) => (a.auto ? 1 : 0) - (b.auto ? 1 : 0) || a.at - b.at);
  for (const c of order) {
    const big = BIG.has(c.name), near = (s) => kept.filter((k) => Math.abs(k.at - c.at) < s);
    // Every 2 s window that holds c starts at c itself or at a kept cue less than 2 s before it.
    const crowded = [c.at, ...near(2).map((k) => k.at).filter((t) => t < c.at)]
      .some((s) => kept.filter((k) => k.at >= s && k.at < s + 2).length >= 3);
    // A repeated ping steps through the chord (1, 5, 3), so a run of ticks reads as a phrase, not a copy.
    const why = c.name !== 'ping' && near(big ? 8 : 1.2).some((k) => k.name === c.name) ? `the same effect within ${big ? 8 : 1.2} s`
      : crowded ? 'more than 3 effects in 2 s'
      : big && near(6).some((k) => BIG.has(k.name)) ? 'more than one big effect in 6 s'
      : big && kept.filter((k) => BIG.has(k.name)).length >= cap ? `more than ${cap} big effects in a ${total} s reel`
      : null;
    if (why) console.warn(`reel: dropped sfx ${c.name} at ${c.at.toFixed(2)}s: ${why}`); else kept.push(c);
  }
  return kept.sort((a, b) => a.at - b.at);
}

// Bundled effects differ by over 30 LU, so each is gained to a common loudness before its authored vol.
const SFX_REF = -18, SFX_MAX_GAIN = 4;
let levels = null;
// A file's loudest 400 ms (max momentary loudness), cached by content. Padding gives short files a full window.
function sfxLevel(file) {
  const cacheFile = join(CACHE, 'sfx-levels.json');
  if (!levels) { try { levels = JSON.parse(readFileSync(cacheFile, 'utf8')); } catch { levels = {}; } }
  const sha = createHash('sha1').update(readFileSync(file)).digest('hex');
  if (levels[sha] === undefined) {
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'apad=pad_dur=0.5,ebur128', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = [...(r.stderr || '').matchAll(/\bM:\s*(-?\d+(?:\.\d+)?)/g)].map((x) => +x[1]);
    if (!m.length) throw new Error(`could not measure the loudness of ${file}`);
    levels[sha] = Math.max(...m);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(levels, null, 1));
  }
  return levels[sha];
}
export const sfxGain = (vol, level) => Math.min(SFX_MAX_GAIN, vol * 10 ** ((SFX_REF - level) / 20));

async function main() {
  if (!specPath || !outPath) throw new Error('Usage: node build-reel.mjs <reel.json> <out.mp4> [--silent]');
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  const errs = validate(spec);
  if (errs.length) { console.error('reel.json is not valid:\n  ' + errs.join('\n  ')); process.exit(1); }

  prepare();
  const env = { ...process.env, ...LOCKDOWN };
  // Hosted services must never see PR content: drop any keys that would switch them on.
  for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'HEYGEN_API_KEY', 'HYPERFRAMES_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY']) delete env[k];
  const mods = join(here, 'node_modules');
  // No shell anywhere: arguments come from reel.json, so they must never reach cmd.exe or sh.
  const run = (cmd, a, cwd) => execFileSync(cmd, a, { cwd, env, encoding: 'utf8' });
  const duration = (f) => parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]));

  const proj = mkdtempSync(join(tmpdir(), 'pr-reel-'));
  try {
    mkdirSync(join(proj, 'audio'), { recursive: true });

    let musicIn = null, bed = null;

    // Voice every line in one batch (one model load), then lay scenes end to end on the clock.
    const GAP = 0.15, INTRO = 0.4, OUTRO_PAD = 0.2;
    const voiceOf = (scene, line) => scene.type === 'cast' ? scene.cast.find((c) => c.id === line.who).voice
      : scene.type === 'user' ? scene.persona.voice
      : line.who && scene.world?.play ? scene.world.play.cast.find((c) => c.id === line.who).voice : scene.voice;
    const lines = spec.scenes.flatMap((s) => (s.lines || []).map((l) => ({ s, l })));
    lines.forEach((x, i) => { x.wav = join(proj, 'audio', `line${i}.wav`); });
    if (!silent && lines.length) {
      // Chatterbox takes its timbre from a reference clip: a Phonon catalogue voice reading REF, so no real person is cloned.
      const REF = 'This change moves one request to a new service. The old path stays in place behind the flag. Reviewers should check the error messages, and confirm that crop still works the same way as before.';
      const jobs = lines.map((x) => ({ text: x.l.speak || sayHeteronyms(x.l.say), voice: voiceOf(x.s, x.l), out: x.wav, ref: join(PHONON_REFS, voiceOf(x.s, x.l) + '.wav') }));
      const missing = [...new Set(jobs.filter((j) => !existsSync(j.ref)).map((j) => j.voice))];
      const engine = pickEngine(process.env.REEL_TTS, { phonon: hasPhononVoices(), chatterbox: hasNaturalVoices(), refsReady: !missing.length });
      if (!process.env.REEL_TTS && engine !== 'phonon') console.warn(`reel: the Phonon voices are not set up, so this build uses ${engine}. Run: node setup.mjs`);
      writeFileSync(join(proj, 'tts.json'), JSON.stringify(jobs));
      if (engine === 'http') await speakHttp(jobs);
      else {
        if (engine === 'chatterbox' && missing.length) {
          mkdirSync(PHONON_REFS, { recursive: true });
          writeFileSync(join(proj, 'refs.json'), JSON.stringify(missing.map((v) => ({ text: REF, voice: v, out: join(PHONON_REFS, v + '.wav') }))));
          run(VENV_PY, [join(here, 'tts_batch.py'), 'refs.json'], proj);
        }
        const said = engine === 'phonon' ? run(VENV_PY, [join(here, 'tts_phonon.py'), 'tts.json'], proj)
          : run(CB_PY, [join(here, 'tts_chatterbox.py'), 'tts.json'], proj);
        for (const l of said.split('\n')) if (l.includes('closest of')) console.warn('reel: check pronunciation: (closest' + l.split('(closest')[1]);
      }
    }
    // The cold open (hook) runs before the first scene, unless the reel opens on a frame of its own.
    const OPEN = spec.coldOpen === false ? 0 : 1.7;
    spec.timing = { open: OPEN };
    let t = OPEN, n = 0;
    const clips = [];
    for (const scene of spec.scenes) {
      scene.start = t;
      t += INTRO;
      for (const line of scene.lines || []) {
        t += line.pause || 0;
        let len = Math.max(1.6, line.say.split(/\s+/).length * 0.36);
        if (!silent) {
          len = duration(lines[n].wav);
          clips.push({ src: `audio/line${n}.wav`, start: t, len });
        }
        line.start = t; line.len = len; n++;
        t += len + GAP;
      }
      if (scene.type === 'card') t += scene.hold || 1.6;
      if (scene.type === 'frame') t += scene.hold || 0;
      scene.end = t + OUTRO_PAD;
      t = scene.end;
    }
    const total = Math.ceil(t * 10) / 10;
    lines.forEach((x) => {
      const pts = existsSync(x.wav + '.words.json') ? JSON.parse(readFileSync(x.wav + '.words.json', 'utf8')) : null;
      x.l.words = wordTimes(x.l.say, x.l.start, x.l.len, pts);
      if (x.l.who && x.s.world?.play && existsSync(x.wav + '.levels.json'))
        x.l.levels = JSON.parse(readFileSync(x.wav + '.levels.json', 'utf8'));
    });
    // A transition straddles the cut: the scene leaving stays up D/2 longer, the one arriving starts D/2 early.
    spec.scenes.forEach((sc) => { sc.vstart = sc.start; sc.vend = sc.end; });
    spec.scenes.forEach((sc, i) => {
      const D = sc.transition && sc.transition !== 'cut' && (i > 0 || OPEN > 0) ? (sc.transitionLen || 0.6) : 0;
      sc.tin = D;
      if (!D) return;
      sc.vstart = sc.start - D / 2;
      if (i > 0) spec.scenes[i - 1].vend = sc.start + D / 2;
    });
    if (total > 60 && !snapAt) console.warn('reel: ' + total + 's is over the 60 s cap; cut lines before the full render (about 2.4 spoken words a second).');

    // ffmpeg with a filter graph and one [out]. A long graph goes in a file: Windows caps a command line at 32k characters.
    const ffmpeg = (ins, graph, out) => {
      const g = graph.length > 6000 ? (writeFileSync(join(proj, out + '.graph'), graph), ['-filter_complex_script', out + '.graph']) : ['-filter_complex', graph];
      run('ffmpeg', ['-v', 'error', '-y', ...ins, ...g, '-map', '[out]', '-t', String(total), out], proj);
    };
    // One voice stem: the music and the effects both duck under it.
    const voiceWav = clips.length ? 'audio/voice.wav' : null;
    if (voiceWav) ffmpeg(clips.flatMap((c) => ['-i', c.src]), clips.map((c, i) =>
      `[${i}:a]aresample=44100,aformat=channel_layouts=stereo,adelay=${Math.round(c.start * 1000)}:all=1[v${i}]`).join(';')
      + `;${clips.map((_, i) => `[v${i}]`).join('')}amix=inputs=${clips.length}:normalize=0,apad,atrim=0:${total}[out]`, voiceWav);

    const musicSeed = String(spec.music?.seed ?? spec.seed ?? spec.pr ?? spec.title);
    if (!silent && spec.music) {
      const dir = join(CACHE, 'music');
      mkdirSync(dir, { recursive: true });
      if (typeof spec.music === 'object') {
        // Procedural: written for this reel's length and cuts in a few seconds, so never cached.
        // Each cut carries its transition length: a dissolve widens the window a cymbal can land in.
        const cuts = spec.scenes.slice(1).map((s) => `${s.start.toFixed(2)}:${s.tin}`).concat(OPEN ? [`${OPEN.toFixed(2)}:${spec.scenes[0].tin}`] : []);
        musicIn = join(proj, 'audio', 'bed.wav');
        const bedInfo = join(proj, 'audio', 'bed.json');
        writeFileSync(join(proj, 'audio', 'arc.json'), JSON.stringify(storyArc(spec, total, OPEN)));
        run(VENV_PY, [join(here, 'music_procedural.py'), spec.music.style, String(total), musicIn,
          '--seed', musicSeed, '--cues', cuts.join(','), '--arc', join(proj, 'audio', 'arc.json'),
          '--events', bedInfo, ...(spec.music.bpm ? ['--bpm', String(spec.music.bpm)] : []),
          ...(spec.music.take ? ['--take', spec.music.take] : []),
          // Played on recorded instruments when set-up fetched them; the script synthesises if it cannot load them.
          ...(existsSync(SOUNDFONT) && !spec.music.synth ? ['--soundfont', SOUNDFONT] : [])], proj);
        bed = JSON.parse(readFileSync(bedInfo, 'utf8'));
      } else {
        // MusicGen beds take minutes on CPU, so each is cached by prompt and length (in 10 s steps). The model
        // fails past 30 s, so a longer reel loops its bed.
        const secs = Math.min(30, Math.ceil(total / 10) * 10);
        musicIn = join(dir, createHash('sha1').update(spec.music + ':' + secs).digest('hex').slice(0, 12) + '.wav');
        if (!existsSync(musicIn)) run(VENV_PY, [join(here, 'music.py'), spec.music, String(secs), musicIn], dir);
      }
    }

    if (musicIn) {
      // Loop and fade the bed, then duck it under the voice with a sidechain compressor. A procedural bed writes its
      // own ending and already dips in the voice's band while anyone speaks, so it gets a lighter duck and no fade.
      const procedural = typeof spec.music === 'object';
      const fade = procedural ? `afade=t=out:st=${Math.max(0, total - 0.3)}:d=0.3` : `afade=t=in:d=0.8,afade=t=out:st=${Math.max(0, total - 2)}:d=2`;
      ffmpeg(['-stream_loop', '-1', '-i', musicIn, ...(voiceWav ? ['-i', voiceWav] : [])], voiceWav
        ? `[0:a]aresample=44100,atrim=0:${total},${fade}[bed];[1:a]aresample=44100[vo];[bed][vo]sidechaincompress=threshold=0.015:ratio=${procedural ? 5 : 9}:attack=25:release=420[out]`
        : `[0:a]aresample=44100,atrim=0:${total},${fade}[out]`, 'audio/music.wav');
    }

    // Sound effects: in-key bells written for this reel, else the HyperFrames bundle (Pixabay licence).
    const sfxDir = join(mods, 'hyperframes', 'dist', 'skills', 'media-use', 'audio', 'assets', 'sfx');
    const tonalDir = join(proj, 'audio', 'tonal');
    // With no procedural bed any key fits, so they default to C major.
    if (!silent) run(VENV_PY, [join(here, 'sfx_tonal.py'), tonalDir, '--seed', musicSeed,
      ...(bed ? ['--key', String(bed.key), '--third', String(bed.third), '--style', spec.music.style] : [])], proj);
    const sfxPath = (name) => [join(tonalDir, name + '.wav'), join(sfxDir, name + '.mp3')].find((f) => existsSync(f));
    // A cue that plays again takes its next variant (name, name-1, name-2), so repeats never sound copied.
    const variants = (name) => [name, `${name}-1`, `${name}-2`, `${name}-3`].map(sfxPath).filter(Boolean);
    const sfx = [];
    const cue = (name, at, vol, auto = true) => {
      if (!variants(name).length) return console.warn(`reel: no sound effect named ${name}; skipped`);
      if (!silent && at >= 0 && at < total) sfx.push({ name, at, vol, auto });
    };
    // Every cue sits on a visible event: a moving transition, an item landing, a lever moving. A plain cut,
    // a dip or an iris stays dry: the procedural bed already marks cuts on the beat.
    const ARRIVE = { push: 'whoosh-short', 'push-up': 'whoosh-short', wipe: 'whoosh-short', blinds: 'whoosh-short', zoom: 'whoosh-short', blur: 'whoosh-short', glitch: 'glitch' };
    spec.scenes.forEach((sc, i) => {
      if ((i > 0 || OPEN > 0) && ARRIVE[sc.transition]) cue(ARRIVE[sc.transition], sc.start - Math.min(0.22, sc.tin / 2), sc.transition === 'glitch' ? 0.25 : 0.3);
    });
    // When each concept step's motion lands, relative to the step start (line start + 20% of the line).
    const STEP_SFX = {
      basket: (q) => q.add ? [['pop', 0.72, 0.45]] : q.remove ? [['whoosh-short', 0.05, 0.25]] : q.receipt ? [['typing', 0.3, 0.2]] : [],
      pan: (q) => q.add ? [['pop', 0.72, 0.45]] : q.remove ? [['whoosh-short', 0.05, 0.25]] : q.receipt ? [['chime', 0.2, 0.25]] : [],
      counter: () => [['whoosh-short', 0.3, 0.22], ['ping', 1.35, 0.3]],
      stack: () => [['pop', 0.7, 0.4]],
      carousel: () => [['click-soft', 0, 0.35]],
      gate: () => [['click', 0, 0.4]],
      points: () => [['click', 0, 0.4]],
    };
    spec.scenes.forEach((sc) => {
      const steps = sc.labels?.steps || [];
      (sc.lines || []).forEach((l, li) => {
        if (sc.type === 'concept' && STEP_SFX[sc.kind]) {
          const n = l.step ?? li, q = steps[n];
          if (q || (!steps.length && n < (sc.lines || []).length)) for (const [name, dt, vol] of STEP_SFX[sc.kind](q || {})) cue(name, l.start + l.len * 0.2 + dt, vol);
        }
        if (sc.type === 'flow') for (const a of l.do || []) if (a.switch) cue('click', l.start + l.len * (a.at || 0), 0.4);
        // Custom scenes name their own cues: "sfx": [{ "name": "pop", "at": 0.6 }], at as a fraction of the line.
        // "word" places the cue on a spoken word instead (plus "offset" seconds), where frames reveal things.
        for (const s of l.sfx || []) {
          const bare = (x) => String(x).toLowerCase().replace(/[^a-z0-9-]/g, '');
          const w = s.word && l.words.find((x) => bare(x.w).startsWith(bare(s.word)));
          if (s.word && !w) console.warn(`reel: sfx word "${s.word}" is not in "${l.say}"`);
          cue(s.name, w ? w.start + (s.offset || 0) : l.start + l.len * (s.at || 0), s.vol ?? 0.35, false);
        }
      });
      for (const l of sc.lines || []) {
        if (sc.type === 'cast' && l.enter) cue('whoosh-short', l.start - 0.55, 0.25);
        if (sc.type === 'cast' && l.carry) { const t0 = l.start + l.len * 0.45; cue('whoosh-short', t0 + 0.15, 0.22); cue('pop', t0 + 1.12, 0.45); }
        if (sc.type === 'code') cue('typing', l.start + 0.15, 0.22);
        if (sc.type === 'board' && l.box) cue('chime', l.start + Math.min(l.len * 0.72, 2.4) + 0.1, 0.32);
        if (sc.type === 'user' && l.show === 'after') { cue('click', l.start + 0.78, 0.5); cue('pop', l.start + 1.05, 0.3); }
      }
    });
    // One effects stem: budget, rotate variants, level each file, then mix, duck under the voice and limit.
    const played = {};
    const kept = budgetCues(sfx, total).map((c) => {
      const v = variants(c.name), file = v[(played[c.name] = (played[c.name] ?? -1) + 1) % v.length];
      return { ...c, file, gain: sfxGain(c.vol, sfxLevel(file)) };
    });
    if (kept.length) {
      const n = kept.length;
      ffmpeg([...kept.flatMap((c) => ['-i', c.file]), ...(voiceWav ? ['-i', voiceWav] : [])], [
        ...kept.map((c, i) => `[${i}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${c.gain.toFixed(4)},adelay=${Math.round(c.at * 1000)}:all=1[s${i}]`),
        `${kept.map((_, i) => `[s${i}]`).join('')}amix=inputs=${n}:normalize=0[mix]`,
        voiceWav ? `[${n}:a]aresample=44100,aformat=channel_layouts=stereo[vo];[mix][vo]sidechaincompress=threshold=0.03:ratio=3:attack=5:release=250[duck]` : '[mix]anull[duck]',
        // level=0: alimiter otherwise lifts its output back to full scale.
        `[duck]alimiter=limit=0.5:level=0,apad,atrim=0:${total}[out]`,
      ].join(';'), 'audio/sfx.wav');
    }

    const look = pickLook(spec);
    // Finished stems, all from t = 0: the renderer only sums and limits them.
    let stems = [voiceWav && { src: voiceWav }, kept.length && { src: 'audio/sfx.wav' }, musicIn && { src: 'audio/music.wav', volume: 0.3 }].filter(Boolean);
    if (stems.length && !snapAt) stems = [{ src: masterMix(stems, ffmpeg, proj, total) }];
    await render({ spec, bed, look, genres: HUMOUR.filter((g) => g !== 'traffic-news'), proj, out: resolve(outPath), total, clips: stems, snapAt, run, env });
    console.log(`reel: ${total}s, ${n} lines, look ${look} -> ${outPath}`);
    // Log every dealt axis, so pick-scenario.mjs deals something else next time. Snapshots are drafts, not logged,
    // and REEL_NO_HISTORY=1 keeps test and timing renders out of the log.
    if (!snapAt && spec.scenario && !process.env.REEL_NO_HISTORY) {
      const hist = join(CACHE, 'history.json');
      let h = [];
      try { h = JSON.parse(readFileSync(hist, 'utf8')); } catch { h = []; }
      const { world, telling, set, genre, cast, event, composition, twist } = spec.scenario;
      h.push({ pr: spec.pr || spec.title, world, telling, set, genre, cast, event, composition, twist, look: spec.look,
        music: typeof spec.music === 'object' ? spec.music.style : undefined, at: new Date().toISOString() });
      writeFileSync(hist, JSON.stringify(h.slice(-50), null, 1));
    }
  } finally {
    // The build folder holds PR-derived narration; never leave it in temp.
    if (process.env.REEL_KEEP) console.log('kept build: ' + proj); else rmSync(proj, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main().catch((e) => { console.error(e.message || e); process.exit(1); });
