#!/usr/bin/env node
// Deals seeded scenario candidates for a change reel, so reels vary instead of repeating the examples.
//   node reel/pick-scenario.mjs --pattern reroute[,cache] --seed "$PR" [--n 3] [--size small|medium|large]
//     [--tags auth,billing] [--summary "PR title"] [--when 2026-10-30T22:30:00] [--avoid coffee-stand,pan]
//   node reel/pick-scenario.mjs --list     # the whole catalogue, with the number of combinations
// Worlds, sets, looks and creative axes from the last reels built on this machine are avoided automatically (--no-history turns it off).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  PATTERNS, WORLDS, TELLINGS, GENRES, LOOK_STYLES, SET_MOODS, PLAYS, PLAY_FILM_FOR,
  GENRE_BRIEFS, CAST_ARCHETYPES, EVENT_MECHANICS, COMPOSITIONS, STORYBOARDS, TAG_KEYWORDS,
  EVENT_STAGING, FRAMING_RULES, LOOK_RULES, TWISTS, REGISTERS,
  COMIC_ENGINES, MUSIC_STYLES_FOR, MUSIC_STYLES_FOR_SET, MUSIC_FOR_GENRE, MUSIC_EMOTION_FOR_EVENT, MUSIC_ARRANGEMENT_FOR, MUSIC_ENDING_FOR, MUSIC_COLOURS_FOR,
} from './scenarios.mjs';
import { MUSIC_STYLES } from './build-reel.mjs';
import { VARIANTS } from './variants.mjs';

export const HISTORY = join(homedir(), '.cache', 'pr-reel', 'history.json');

const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf('--' + k); return i < 0 ? undefined : args[i + 1]; };
const has = (k) => args.includes('--' + k);
// Every story scene is a play.
const STAGED = GENRES.filter((g) => PLAYS[g.id]);
const PAIRS = Object.entries(SET_MOODS).flatMap(([set, moods]) => moods.map((mood) => ({ set, mood })));
const SIZES = new Set(['small', 'medium', 'large']);
const PITCH_ROLES = ['mechanical-precision', 'high-concept-cinema', 'wildcard'];
const CINEMA_COMPOSITIONS = new Set(['noir-chiaroscuro', 'overhead-geometry', 'ots-duel', 'dolly-twist', 'heroic-crane', 'foreground-peep', 'walk-and-talk', 'steadicam-oner', 'chase-follow']);
const WILDCARD_CASTS = new Set(['non-human-critters', 'lead-vs-crowd', 'mechanical-crew', 'chorus-witnesses', 'empty-room', 'rival-crews']);

if (has('list')) {
  const out = ['# Change reel scenarios', '', '## Change patterns', ...Object.entries(PATTERNS).map(([k, v]) => `- \`${k}\`: ${v}`),
    '', '## Worlds', ...WORLDS.map((w) => `- \`${w.id}\` ${w.world} (${w.kind}${w.bold ? ', bold' : ''}; ${w.fits.join(', ')}): ${w.map}`),
    '', '## Tellings', ...TELLINGS.map((t) => `- \`${t.id}\`: ${t.telling}`),
    '', '## Looks (how the plays are drawn)', ...LOOK_STYLES.map((l) => `- \`${l.id}\`: ${l.brief}`),
    '', '## Sets and moods', ...Object.entries(SET_MOODS).map(([set, moods]) => `- \`${set}\`: ${moods.join(', ')}`),
    '', '## Genres and their scenes', ...STAGED.flatMap((g) => [`- \`${g.id}\`: ${g.frame} (${PLAYS[g.id].set}, ${PLAYS[g.id].mood})`,
      ...(VARIANTS[g.id] || []).map((v) => `  - \`${v.id}\`: ${v.scene} ${v.blocking}`)]),
    '', '## Cast archetypes', ...CAST_ARCHETYPES.map((c) => `- \`${c.id}\` (${c.actors}): ${c.brief}`),
    '', '## Event mechanics', ...EVENT_MECHANICS.map((e) => `- \`${e.id}\` (${e.fits.join(', ')}): ${e.brief}`),
    '', '## Compositions', ...COMPOSITIONS.map((c) => `- \`${c.id}\`: ${c.brief}`),
    '', '## Twists', ...TWISTS.map((t) => `- \`${t.id}\`: ${t.brief}`),
    '', '## Registers for an invented world', ...REGISTERS.map((r) => `- \`${r.id}\`: ${r.brief}`),
    '', `Standard: ${WORLDS.length} worlds x ${TELLINGS.length} tellings x ${LOOK_STYLES.length} looks x ${PAIRS.length} set-and-mood pairs x ${CAST_ARCHETYPES.length} casts x ${EVENT_MECHANICS.length} events x ${COMPOSITIONS.length} compositions.`,
    `Scenes: ${STAGED.length} genres with ${STAGED.reduce((n, g) => n + (VARIANTS[g.id]?.length || 0), 0)} staged variants x ${COMIC_ENGINES.length} comic engines.`,
    'All before inventing a world that is not listed.'];
  console.log(out.join('\n'));
  process.exit(0);
}

// --pattern takes the main pattern first, then any others the diff also shows: reroute,cache
const patterns = (opt('pattern') || '').split(',').map((p) => p.trim()).filter(Boolean);
const pattern = patterns[0], n = Number(opt('n') || 3);
// Humour is not a separate mode any more: every pitch is a genre scene with a comic engine.
if (has('humour')) console.error('--humour is no longer needed: every pitch is a genre scene with a comic engine. Ignoring it.');
const size = opt('size');
if (size && !SIZES.has(size)) { console.error(`unknown --size ${size}; one of: small, medium, large`); process.exit(2); }
for (const p of patterns) if (!PATTERNS[p]) { console.error(`unknown --pattern ${p}; one of: ${Object.keys(PATTERNS).join(', ')}`); process.exit(2); }
// How well a list of patterns covers the diff: 1 for the main pattern, a half for each other one.
const fit = (fits) => patterns.reduce((s, p, i) => s + (fits.includes(p) ? (i ? 0.5 : 1) : 0), 0);

const whenArg = opt('when');
const now = whenArg ? new Date(whenArg) : new Date();
if (Number.isNaN(now.getTime())) { console.error(`invalid --when ${whenArg}; pass an ISO date/time`); process.exit(2); }

function inferTags(rawTags, summary) {
  const set = new Set((rawTags || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean));
  if (summary) {
    const low = summary.toLowerCase();
    // Whole words for short keywords, so "prefix" is not a fix and "build" is not UI.
    const hit = (w) => new RegExp(w.length <= 4 ? `\\b${w}(?:s|es|ed|er|ing)?\\b` : `\\b${w}`).test(low);
    for (const [tag, words] of Object.entries(TAG_KEYWORDS)) {
      if (words.some(hit)) set.add(tag);
    }
  }
  return [...set];
}

function temporalContext(date) {
  const hour = date.getHours(), day = date.getDay(), month = date.getMonth() + 1, dom = date.getDate();
  let time_of_day = 'midday', mood_affinity = ['noon', 'studio', 'office'];
  if (hour >= 22 || hour < 5) { time_of_day = 'late-night'; mood_affinity = ['night', 'noir', 'heist', 'space']; }
  else if (hour < 11) { time_of_day = 'morning'; mood_affinity = ['golden', 'office', 'studio']; }
  else if (hour >= 18) { time_of_day = 'evening'; mood_affinity = ['dusk', 'golden', 'noir']; }
  else if (hour >= 15) { time_of_day = 'afternoon'; mood_affinity = ['golden', 'dusk', 'interior']; }

  const cues = [];
  if (time_of_day === 'late-night') cues.push('Late-night shift energy: quiet rooms, glowing screens, stark pools of light.');
  if (day === 5 && hour >= 13) cues.push('Friday-afternoon deploy stakes: play up the calm verification and safe fallback.');
  if (day === 1 && hour < 12) cues.push('Monday-morning triage vibe: brisk clarity, fresh coffee, cutting through backlog.');
  if (day === 0 || day === 6) cues.push('Weekend craft mood: unhurried workshop precision and tactile props.');
  if (month === 10 && dom >= 24) cues.push('Late-October noir/uncanny light: dramatic shadows, fog or torchlight fit naturally.');
  if (month === 12 && dom >= 10) cues.push('End-of-year freeze energy: parcel-rush pacing and extra care on the reviewer check.');
  if (month === 1 && dom <= 7) cues.push('First week of the year: empty rooms, fresh labels, things being switched back on.');
  if (new Date(date.getFullYear(), month, 0).getDate() - dom < 3) cues.push('Month-end close: counted stock, ledgers and a last check before the doors shut.');
  if (hour >= 5 && hour < 7) cues.push('Before opening time: one early worker, low light, machinery starting up.');
  if (hour === 12) cues.push('Lunch-hour rush: a queue at the counter and one calm person serving it.');
  if (!cues.length) {
    const bySlot = {
      morning: 'Crisp morning light: clean sightlines and purposeful pacing.',
      midday: 'High midday contrast: clear shadows and direct mechanical reads.',
      afternoon: 'Warm late-afternoon light: golden rims and reflective beats.',
      evening: 'Dusk atmosphere: glowing accents against cooling backgrounds.',
    };
    cues.push(bySlot[time_of_day]);
  }
  // Local time, like the slot and cues above, so the three agree.
  const pad = (v) => String(v).padStart(2, '0'), ymd = `${date.getFullYear()}-${pad(month)}-${pad(dom)}`;
  const when = `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]} ${ymd} ${pad(hour)}:${pad(date.getMinutes())} local`;
  return { when, ymd, time_of_day, mood_affinity, ambient: cues.join(' ') };
}

const tags = inferTags(opt('tags'), opt('summary'));
const temporal = temporalContext(now);
const seed = opt('seed') || String(Date.now()), avoid = new Set((opt('avoid') || '').split(',').filter(Boolean));
let recent = [];
try { if (!has('no-history') && existsSync(HISTORY)) recent = JSON.parse(readFileSync(HISTORY, 'utf8')); } catch { recent = []; }
recent.slice(-8).forEach((r) => r.world && avoid.add(r.world));
const recentLooks = new Set(recent.slice(-4).map((r) => r.look).filter(Boolean));
const recentSets = new Set(recent.slice(-3).map((r) => r.set).filter(Boolean));
const recentGenres = new Set(recent.slice(-6).map((r) => r.genre).filter(Boolean));
const recentCasts = new Set(recent.slice(-4).map((r) => r.cast).filter(Boolean));
const recentEvents = new Set(recent.slice(-4).map((r) => r.event).filter(Boolean));
const recentComps = new Set(recent.slice(-4).map((r) => r.composition).filter(Boolean));
const recentTwists = new Set(recent.slice(-6).map((r) => r.twist).filter(Boolean));
const recentMusic = new Set(recent.slice(-3).map((r) => r.music).filter(Boolean));

// A small seeded generator: the same seed, pattern and context always deal the same hand.
let state = createHash('sha1').update(`${seed}|${patterns.join(',')}|${size || ''}|${tags.join(',')}`).digest().readUInt32LE(0) || 1;
const rnd = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Prefer what has not been seen lately, but never run dry.
const fresh = (all, stale) => { const f = all.filter((x) => !stale(x)); return f.length ? f : all; };

function scoreWorld(w, role) {
  let s = rnd() * 0.8;
  s += 3 * fit(w.fits);
  // A bold world's tags are written for it; the others inherit theirs from their patterns, so they count for less.
  if (tags.length) s += w.tags.filter((t) => tags.includes(t)).length * (w.bold ? 2.5 : 1.2);
  if (role === 'high-concept-cinema' && w.bold) s += 2.2;
  if (role === 'mechanical-precision' && !w.bold && pattern && w.fits.includes(pattern)) s += 0.6;
  return s;
}

function pickUnique(pool, used, scorer) {
  const avail = pool.filter((x) => !used.has(x.id));
  const list = avail.length ? avail : pool;
  const best = list.map((x) => [x, scorer(x)]).sort((a, b) => b[1] - a[1])[0][0];
  used.add(best.id);
  return best;
}

// The best-scoring item that passes `ok`, preferring one not seen lately and not already in this hand.
// What fits the rest of the pitch comes before variety: a repeat is better than a pitch that cannot be staged.
function choose(all, stale, used, ok, scorer) {
  const pass = all.filter(ok), pool = pass.length ? pass : all;
  const list = [pool.filter((x) => !used.has(x.id) && !stale.has(x.id)), pool.filter((x) => !used.has(x.id)), pool].find((t) => t.length);
  const best = list.map((x) => [x, scorer(x)]).sort((a, b) => b[1] - a[1])[0][0];
  used.add(best.id);
  return best;
}
// The most performers a cast archetype puts on screen; crowds and extras are set dressing, not performers.
const castMax = (c) => Math.max(...c.actors.match(/\d+/g).map(Number));

const worldPool = WORLDS.filter((w) => !avoid.has(w.id));
const activeWorlds = worldPool.length >= n ? worldPool : WORLDS;
const tellings = shuffle(TELLINGS);
const genrePool = fresh(STAGED.filter((g) => !avoid.has(g.id)), (g) => recentGenres.has(g.id));
const lookPool = LOOK_STYLES.filter((l) => !avoid.has(l.id));
const pairs = shuffle(fresh(PAIRS.filter((p) => !avoid.has(p.set)), (p) => recentSets.has(p.set)));
const eventPool = fresh(EVENT_MECHANICS, (e) => recentEvents.has(e.id));
const film = (id) => `reel/examples/films/${id}.json`;

const BUILD = 'Stage every story scene as a play ("world": { "play": ... }) on this set, with parts labelled by the real component names in tag titles. '
  + 'Commit to the dealt cast_archetype, event, composition and twist (or upgrade them intentionally). '
  + 'The code hunk ("native": "code" with a code-diff block) and the reviewer checklist ("native": "check" with "checks") are clean 2D panels between the plays. '
  + 'Set the reel\'s "look" to this look: it draws the plays and colours the panels. Shape: reel/examples/plays/reel.json.';

const usedWorlds = new Set(), usedGenres = new Set(), usedEngines = new Set();
const usedCasts = new Set(), usedEvents = new Set(), usedComps = new Set();
const usedLooks = new Set(), usedBoards = new Set(), usedTwists = new Set(), usedMusic = new Set();

// The score for a pitch: a style that suits the pattern (the wildcard reaches outside it), an emotional arc from the
// event, an arrangement from the composition, an ending from the twist, and a colour voice for the arc's middle.
function musicCue(role, event, comp, twist, set, genre) {
  const fixed = MUSIC_FOR_GENRE[genre];
  const suits = [...new Set([...(MUSIC_STYLES_FOR_SET[set] || []), ...patterns.flatMap((p) => MUSIC_STYLES_FOR[p] || [])])];
  const pool = role === 'wildcard' ? MUSIC_STYLES.filter((s) => !suits.includes(s)) : suits.length ? suits : MUSIC_STYLES;
  const style = choose(pool.map((id) => ({ id })), recentMusic, usedMusic, () => true, (x) => rnd() + (suits.indexOf(x.id) < 2 ? 0.6 : 0)).id;
  if (fixed) usedMusic.add(fixed.style);
  const emotion = fixed?.emotion || MUSIC_EMOTION_FOR_EVENT[event.id] || ['curious', 'warm', 'warm'];
  const colours = MUSIC_COLOURS_FOR[emotion[1]];
  const music = {
    style: fixed?.style || style, emotion, arrangement: MUSIC_ARRANGEMENT_FOR[comp.id] || 'through', ending: MUSIC_ENDING_FOR[twist.id] || (emotion[2] === 'triumphant' ? 'button' : 'ring'),
    colour: fixed?.colour || colours[Math.floor(rnd() * colours.length)],
  };
  if (emotion[2] === 'triumphant' && ['pop', 'funk', 'arcade', 'jazz', 'rocksteady'].includes(music.style)) music.lift = true;
  const moves = emotion.filter((x, i) => x !== emotion[i - 1]);
  music.brief = `${/^[aeiou]/.test(music.style) ? 'An' : 'A'} ${music.style} bed that ${moves.length > 1 ? 'moves ' + moves.join(' to ') : 'stays ' + moves[0]}: colour parts on ${music.colour}, arranged ${music.arrangement}, ending on a ${music.ending}`
    + `${music.lift ? ', with the last hook lifted a tone' : ''}. Put the "music" object in reel.json as it is (without this brief), and give a scene `
    + '"music": { "energy", "emotion" } where the story turns harder than its kind of scene suggests.';
  return music;
}

// Each pitch is built outwards from its event, so the parts agree: the event decides how many performers it
// needs and which compositions can shoot it, the composition narrows the mood, and the mood narrows the look.
const hand = Array.from({ length: n }, (_, i) => {
  const role = PITCH_ROLES[i % PITCH_ROLES.length];
  const w = pickUnique(activeWorlds, usedWorlds, (x) => scoreWorld(x, role));
  const event = pickUnique(eventPool, usedEvents, (e) => rnd() + 2.5 * fit(e.fits));
  const staging = EVENT_STAGING[event.id];
  const cast = choose(CAST_ARCHETYPES, recentCasts, usedCasts, (c) => castMax(c) >= Math.max(staging.needs, 2), (c) => {
    let s = rnd();
    if (size && c.sizes.includes(size)) s += 2;
    if (role === 'wildcard' && WILDCARD_CASTS.has(c.id)) s += 3;
    if (role === 'mechanical-precision' && !WILDCARD_CASTS.has(c.id)) s += 1.5;
    return s;
  });
  const performers = castMax(cast);
  const comp = choose(COMPOSITIONS, recentComps, usedComps, (c) => staging.comps.includes(c.id) && (FRAMING_RULES[c.id]?.needs ?? 0) <= performers, (c) => {
    let s = rnd();
    if (role === 'high-concept-cinema' && CINEMA_COMPOSITIONS.has(c.id)) s += 2.2;
    return s;
  });
  const moodOk = (mood) => !FRAMING_RULES[comp.id]?.moods || FRAMING_RULES[comp.id].moods.includes(mood);

  const c = { pitch_role: role, world: w.id, scene: w.world, map: w.map };
  let learn = PLAY_FILM_FOR[pattern] || 'mockumentary';
  {
    const g = choose(genrePool, new Set(), usedGenres, (x) => moodOk(PLAYS[x.id].mood), (x) => {
      let s = rnd();
      if (role === 'high-concept-cinema' && GENRE_BRIEFS[x.id]) s += 2.5;
      // A frame whose set this world is at home on, and whose mood fits the time of the run.
      if (w.sets.includes(PLAYS[x.id].set)) s += 2;
      if (temporal.mood_affinity.includes(PLAYS[x.id].mood)) s += role === 'wildcard' ? 1.8 : 0.7;
      return s;
    });
    c.genre = g.id;
    c.frame = g.frame;
    if (GENRE_BRIEFS[g.id]) c.genre_brief = GENRE_BRIEFS[g.id];
    learn = PLAYS[g.id].film || learn;
    const vs = VARIANTS[g.id] || [];
    if (vs.length) { const v = vs[Math.floor(rnd() * vs.length)]; c.variant = v.id; c.scene_variant = { scene: v.scene, blocking: v.blocking, needs: v.needs || [] }; }
    const e = choose(COMIC_ENGINES, new Set(), usedEngines, () => true, () => rnd());
    c.comic_engine = e.id;
    c.comic_brief = `${e.engine} At least two characters talk to each other on screen, each with their own voice. Set "coldOpen": false.`;
  }
  const p = PLAYS[c.genre];
  // The precise pitch also explains the mechanism step by step, inside the same scene.
  if (role === 'mechanical-precision') { c.telling_id = tellings[i % tellings.length].id; c.telling = tellings[i % tellings.length].telling; }
  const l = choose(lookPool, recentLooks, usedLooks, (x) => {
    const rule = LOOK_RULES[x.id];
    return !rule || ((!rule.moods || rule.moods.includes(p.mood)) && (!rule.comps || rule.comps.includes(comp.id)));
  }, (x) => rnd() + (LOOK_RULES[x.id] ? 0.25 : 0));
  c.look = l.id;
  c.look_brief = l.brief;
  const board = staging.boards.find((b) => !usedBoards.has(b)) ?? staging.boards[0];
  usedBoards.add(board);
  const twist = choose(TWISTS, recentTwists, usedTwists, (t) => (t.needs ?? 0) <= performers, () => rnd());
  c.play = {
    set: p.set,
    mood: p.mood,
    learn_from: film(learn),
    storyboard: STORYBOARDS[board],
    cast_archetype: { id: cast.id, label: cast.label, actors: cast.actors, kinds: cast.kinds, formation: cast.formation, brief: cast.brief },
    event: { id: event.id, label: event.label, brief: event.brief },
    composition: { id: comp.id, label: comp.label, brief: comp.brief },
    twist: { id: twist.id, brief: twist.brief },
    ambient_cue: temporal.ambient,
    music: musicCue(role, event, comp, twist, p.set, c.genre),
    note: 'or a set from native-sets.mjs that stages this world better',
  };
  c.build = BUILD;
  return c;
});

// A brief for one world of the director's own. The register turns over with the date, so the same PR
// pitched on another day starts the invention somewhere else; the dealt hand itself does not change.
const register = REGISTERS[createHash('sha1').update(`${seed}|${temporal.ymd}`).digest().readUInt32LE(0) % REGISTERS.length];
const timely = pairs.filter((p) => temporal.mood_affinity.includes(p.mood) && !hand.some((c) => c.play.set === p.set));
const invent = {
  register: register.id,
  brief: `${register.brief} Take the world from this diff, not from the list: name a physical thing that fails the way the old code failed and is fixed the way the change fixes it. `
    + 'Write its map line (what plays the request, the parts and the change), then stage it on a real set and mood with one dealt cast, event and composition. '
    + 'Use it only if it explains the change better than the dealt candidates.',
  sets_for_this_hour: [...new Map(timely.map((p) => [p.set, p])).values()].slice(0, 3),
};

// Reels kept opening on two people facing each other. Each candidate is dealt a different opening mechanic,
// dealt last so it never reshuffles the rest of the hand.
const OPENINGS = [
  'Open on an insert of the key prop (the beaker, the ball, the keyboard) before any face.',
  'Open with a tracking shot that follows one person through the set, mid-task, before they meet anyone.',
  'Open on an empty set; the first person bursts in through a door.',
  'Open inside or riding with the thing itself (a vehicle, a weather front, a parcel in transit), not on the people.',
  'Open on the crowd or swarm reacting, then find the speaker inside it.',
  'Open on a screen within the screen (a TV report, a laptop, a CCTV feed), then pull out to the room.',
  'Open mid-action: the physical job (roofing, a swing, a chase) is already under way when the first line lands.',
  'Open with a POV or over-the-shoulder shot from one character looking at the other doing something odd.',
  'Open high and wide (a crane or a planet-scale view), then drop down to one person.',
  'Open on a single close-up reaction that only makes sense two lines later.',
];
shuffle(OPENINGS).slice(0, hand.length).forEach((o, i) => { hand[i].opening = o; });

console.log(JSON.stringify({
  pattern: pattern || null,
  ...(patterns.length > 1 ? { also: patterns.slice(1) } : {}),
  context: {
    size: size || null,
    tags,
    when: temporal.when,
    time_of_day: temporal.time_of_day,
    ambient: temporal.ambient,
  },
  candidates: hand,
  invent,
  avoided: [...avoid],
  note: 'Pick the candidate that explains this diff best, or invent a better world from the invent brief. Record the pick as reel.json "scenario": { world, telling, set, genre, variant, cast, event, composition, twist } (ids; leave out what does not apply), set "look", and copy play.music (without its brief) to reel.json "music". Draw the world; never fall back to a boxes-and-arrows system diagram.',
}, null, 2));