#!/usr/bin/env node
// Deals seeded scenario candidates for a change reel, so reels vary instead of repeating the examples.
//   node reel/pick-scenario.mjs --pattern reroute --seed "$PR" [--humour] [--n 3] [--avoid coffee-stand,pan]
//   node reel/pick-scenario.mjs --list     # the whole catalogue, with the number of combinations
// Worlds, sets and looks from the last reels built on this machine are avoided automatically (--no-history turns it off).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PATTERNS, WORLDS, TELLINGS, GENRES, LOOK_STYLES, SET_MOODS, PLAYS, PLAY_FILM_FOR } from './scenarios.mjs';

export const HISTORY = join(homedir(), '.cache', 'pr-reel', 'history.json');

const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf('--' + k); return i < 0 ? undefined : args[i + 1]; };
const has = (k) => args.includes('--' + k);
// Every story scene is a play: the humour frames that only exist as flat overlays are not dealt.
const STAGED = GENRES.filter((g) => PLAYS[g.id]);
const PAIRS = Object.entries(SET_MOODS).flatMap(([set, moods]) => moods.map((mood) => ({ set, mood })));

if (has('list')) {
  const out = ['# Change reel scenarios', '', '## Change patterns', ...Object.entries(PATTERNS).map(([k, v]) => `- \`${k}\`: ${v}`),
    '', '## Worlds', ...WORLDS.map((w) => `- \`${w.id}\` ${w.world} (${w.kind}; ${w.fits.join(', ')}): ${w.map}`),
    '', '## Tellings', ...TELLINGS.map((t) => `- \`${t.id}\`: ${t.telling}`),
    '', '## Looks (how the plays are drawn)', ...LOOK_STYLES.map((l) => `- \`${l.id}\`: ${l.brief}`),
    '', '## Sets and moods', ...Object.entries(SET_MOODS).map(([set, moods]) => `- \`${set}\`: ${moods.join(', ')}`),
    '', '## Humour frames', ...STAGED.map((g) => `- \`${g.id}\`: ${g.frame} (${PLAYS[g.id].set}, ${PLAYS[g.id].mood})`),
    '', `Standard: ${WORLDS.length} worlds x ${TELLINGS.length} tellings x ${LOOK_STYLES.length} looks x ${PAIRS.length} set-and-mood pairs = ${WORLDS.length * TELLINGS.length * LOOK_STYLES.length * PAIRS.length} combinations.`,
    `Humour: ${WORLDS.length} worlds x ${STAGED.length} frames x ${LOOK_STYLES.length} looks = ${WORLDS.length * STAGED.length * LOOK_STYLES.length} combinations (each frame brings its set).`,
    'Both before inventing a world that is not listed.'];
  console.log(out.join('\n'));
  process.exit(0);
}

const pattern = opt('pattern'), humour = has('humour'), n = Number(opt('n') || 3);
const seed = opt('seed') || String(Date.now()), avoid = new Set((opt('avoid') || '').split(',').filter(Boolean));
let recent = [];
try { if (!has('no-history') && existsSync(HISTORY)) recent = JSON.parse(readFileSync(HISTORY, 'utf8')); } catch { recent = []; }
recent.slice(-8).forEach((r) => r.world && avoid.add(r.world));
const recentLooks = new Set(recent.slice(-4).map((r) => r.look).filter(Boolean));
const recentSets = new Set(recent.slice(-3).map((r) => r.set).filter(Boolean));
if (pattern && !PATTERNS[pattern]) { console.error(`unknown --pattern ${pattern}; one of: ${Object.keys(PATTERNS).join(', ')}`); process.exit(2); }

// A small seeded generator: the same seed and pattern always deal the same hand.
let state = createHash('sha1').update(`${seed}|${pattern || ''}|${humour}`).digest().readUInt32LE(0) || 1;
const rnd = () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296; };
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// Prefer what has not been seen lately, but never run dry.
const fresh = (all, stale) => { const f = all.filter((x) => !stale(x)); return f.length ? f : all; };

const fitting = WORLDS.filter((w) => !avoid.has(w.id) && (!pattern || w.fits.includes(pattern)));
const pool = fitting.length >= n ? fitting : WORLDS.filter((w) => !avoid.has(w.id));
const worlds = shuffle(pool).slice(0, n), tellings = shuffle(TELLINGS), genres = shuffle(STAGED.filter((g) => !avoid.has(g.id)));
const looks = shuffle(fresh(LOOK_STYLES.filter((l) => !avoid.has(l.id)), (l) => recentLooks.has(l.id)));
const pairs = shuffle(fresh(PAIRS.filter((p) => !avoid.has(p.set)), (p) => recentSets.has(p.set)));
const film = (id) => `reel/examples/films/${id}.json`;
const BUILD = 'Stage every story scene as a play ("world": { "play": ... }) on this set, with parts labelled by the real component names in tag titles. '
  + 'The code hunk ("native": "code" with a code-diff block) and the reviewer checklist ("native": "check" with "checks") are clean 2D panels between the plays. '
  + 'Set the reel\'s "look" to this look: it draws the plays and colours the panels. Shape: reel/examples/plays/reel.json.';

const hand = worlds.map((w, i) => {
  const l = looks[i % looks.length];
  const c = { world: w.id, scene: w.world, map: w.map, look: l.id, look_brief: l.brief };
  let p = pairs[i % pairs.length], learn = PLAY_FILM_FOR[pattern] || 'mockumentary';
  if (humour) {
    const g = genres[i % genres.length];
    c.genre = g.id; c.frame = g.frame;
    p = PLAYS[g.id]; learn = PLAYS[g.id].film || learn;
    c.overlay = 'none: the play carries the humour; leave humour out and set "coldOpen": false';
  } else { c.telling_id = tellings[i % tellings.length].id; c.telling = tellings[i % tellings.length].telling; }
  c.play = { set: p.set, mood: p.mood, learn_from: film(learn), note: 'or a set from native-sets.mjs that stages this world better' };
  c.build = BUILD;
  return c;
});
console.log(JSON.stringify({ pattern: pattern || null, humour, candidates: hand, avoided: [...avoid], note: 'Pick the candidate that explains this diff best, or invent a better world. Record the pick as reel.json "scenario": { world, telling, set } and set "look". Draw the world; never fall back to a boxes-and-arrows system diagram.' }, null, 2));