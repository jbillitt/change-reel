import { KINDS } from './native-cast.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  GENRES, GENRE_BRIEFS, LOOK_STYLES, PATTERNS, PLAYS, PLAY_FILM_FOR, SET_MOODS,
  WORLDS, CAST_ARCHETYPES, EVENT_MECHANICS, COMPOSITIONS, STORYBOARDS,
  EVENT_STAGING, FRAMING_RULES, LOOK_RULES, TWISTS,
} from './scenarios.mjs';
import { LOOKS } from './build-reel.mjs';
import { VARIANTS } from './variants.mjs';
import { critique } from './critique.mjs';
import { MOVES, GESTURES } from './native-play.mjs';
import { PROPS } from './native-cast.mjs';
import { SETS, MOODS, STYLES } from './native-sets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const film = id => join(here, 'examples', 'films', `${id}.json`);

test('every play hint names a real genre, set, mood and film', () => {
  const genres = new Set(GENRES.map(g => g.id));
  for (const [id, p] of Object.entries(PLAYS)) {
    assert.ok(genres.has(id), `${id} is a genre`);
    assert.ok(SETS[p.set], `${id}: set ${p.set}`);
    assert.ok(MOODS[p.mood], `${id}: mood ${p.mood}`);
    if (p.film) assert.ok(existsSync(film(p.film)), `${id}: film ${p.film}`);
  }
  for (const id of Object.keys(GENRE_BRIEFS)) assert.ok(genres.has(id), `brief ${id} is a genre`);
  for (const p of Object.keys(PATTERNS)) assert.ok(existsSync(film(PLAY_FILM_FOR[p])), `pattern ${p} has a film`);
});

test('world set hints and creative axes reference valid sets and patterns', () => {
  for (const w of WORLDS) {
    for (const f of w.fits) assert.ok(PATTERNS[f], `${w.id}: pattern ${f}`);
    assert.ok(w.sets?.length && w.tags?.length, `${w.id}: has sets and tags`);
    for (const s of w.sets) assert.ok(SET_MOODS[s], `${w.id}: set ${s}`);
  }
  const comps = new Set(COMPOSITIONS.map(c => c.id));
  for (const e of EVENT_MECHANICS) {
    for (const f of e.fits) assert.ok(PATTERNS[f], `event ${e.id}: pattern ${f}`);
    const staging = EVENT_STAGING[e.id];
    assert.ok(staging.comps.length >= 3 && staging.comps.every(c => comps.has(c)), `event ${e.id}: compositions`);
    assert.ok(staging.boards.every(b => STORYBOARDS[b]), `event ${e.id}: storyboards`);
  }
  // The first storyboard of each event is its own, so a hand never repeats one.
  assert.equal(new Set(Object.values(EVENT_STAGING).map(s => s.boards[0])).size, EVENT_MECHANICS.length);
  for (const [id, rule] of [...Object.entries(FRAMING_RULES), ...Object.entries(LOOK_RULES)]) {
    assert.ok(comps.has(id) || STYLES[id], `rule ${id}`);
    for (const m of rule.moods || []) assert.ok(MOODS[m], `rule ${id}: mood ${m}`);
    for (const c of rule.comps || []) assert.ok(comps.has(c), `rule ${id}: composition ${c}`);
  }
  assert.equal(new Set(TWISTS.map(t => t.id)).size, TWISTS.length);
  assert.ok(CAST_ARCHETYPES.length >= 6);
  assert.ok(COMPOSITIONS.length >= 8);
  assert.ok(STORYBOARDS.length >= 12);
});

test('every set has moods that exist, and every look has a renderer style', () => {
  for (const [set, moods] of Object.entries(SET_MOODS)) {
    assert.ok(SETS[set], `set ${set}`);
    for (const m of moods) assert.ok(MOODS[m], `${set}: mood ${m}`);
  }
  assert.deepEqual(LOOK_STYLES.map(l => l.id).sort(), LOOKS.slice().sort());
  for (const l of LOOK_STYLES) assert.ok(STYLES[l.id], `look ${l.id} has a style`);
});

test('every dealt candidate is a play with distinct pitch roles and creative axes', () => {
  for (let i = 0; i < 12; i++) {
    const args = [join(here, 'pick-scenario.mjs'), '--pattern', 'cache', '--seed', `t${i}`, '--no-history'];
    const { candidates, context } = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
    assert.equal(candidates.length, 3);
    assert.deepEqual(candidates.map(c => c.pitch_role), ['mechanical-precision', 'high-concept-cinema', 'wildcard']);
    assert.equal(new Set(candidates.map(c => c.world)).size, 3);
    assert.equal(new Set(candidates.map(c => c.play.storyboard)).size, 3);
    assert.equal(new Set(candidates.map(c => c.play.cast_archetype.id)).size, 3);
    assert.equal(new Set(candidates.map(c => c.play.event.id)).size, 3);
    assert.equal(new Set(candidates.map(c => c.play.composition.id)).size, 3);
    assert.ok(context.time_of_day && context.ambient);
    assert.equal(new Set(candidates.map(c => c.look)).size, 3);
    assert.equal(new Set(candidates.map(c => c.play.twist.id)).size, 3);
    for (const c of candidates) {
      // The parts of one pitch agree: enough performers for the event and the framing, a composition that
      // can shoot the event, and a mood the composition and the look both read in.
      const { cast_archetype: cast, event, composition: comp, mood, set } = c.play;
      const performers = Math.max(...cast.actors.match(/\d+/g).map(Number)), why = `${c.world}: ${cast.id}, ${event.id}, ${comp.id}, ${c.look}, ${mood}`;
      assert.ok(performers >= EVENT_STAGING[event.id].needs && performers >= (FRAMING_RULES[comp.id]?.needs ?? 0), why);
      assert.ok(EVENT_STAGING[event.id].comps.includes(comp.id), why);
      for (const rule of [FRAMING_RULES[comp.id], LOOK_RULES[c.look]]) assert.ok(!rule?.moods || rule.moods.includes(mood), why);
      assert.ok(!LOOK_RULES[c.look]?.comps || LOOK_RULES[c.look].comps.includes(comp.id), why);
      assert.ok(SET_MOODS[set].includes(mood), why);
      assert.ok(c.play.ambient_cue);
      assert.ok(STYLES[c.look], `look ${c.look}`);
      assert.ok(SETS[c.play.set] && MOODS[c.play.mood], `${c.play.set} / ${c.play.mood}`);
      assert.ok(existsSync(join(here, '..', c.play.learn_from)), c.play.learn_from);
      // One mode: every pitch is a staged genre scene with a comic engine; the precise pitch also tells the mechanism.
      assert.ok(PLAYS[c.genre], `${c.genre} can be staged`);
      assert.ok(c.comic_engine && c.scene_variant?.blocking, `${c.genre} has a scene and a comic engine`);
      assert.ok(VARIANTS[c.genre].some(v => v.id === c.variant), `${c.genre}/${c.variant}`);
      assert.equal(!!c.telling, c.pitch_role === 'mechanical-precision', why);
    }
  }
});

test('summary tag inference, size and --when temporal context work deterministically', () => {
  const args = [
    join(here, 'pick-scenario.mjs'),
    '--pattern', 'permission',
    '--seed', 'pr-42',
    '--size', 'large',
    '--summary', 'Enforce OAuth JWT role check on billing invoice endpoint',
    '--when', '2026-10-30T23:15:00',
    '--no-history',
  ];
  const a = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
  const b = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
  assert.deepEqual(a, b);
  assert.equal(a.context.size, 'large');
  assert.equal(a.context.time_of_day, 'late-night');
  assert.ok(a.context.tags.includes('auth'));
  assert.ok(a.context.tags.includes('billing'));
  assert.match(a.context.ambient, /Late-night/i);
  assert.match(a.context.ambient, /October/i);
  assert.match(a.context.when, /^Friday 2026-10-30 23:15 local$/);
  assert.ok(a.invent.register && a.invent.brief);
});

test('short keywords match whole words, and a second pattern is accepted', () => {
  const deal = (...extra) => JSON.parse(execFileSync(process.execPath, [join(here, 'pick-scenario.mjs'), '--seed', 'k', '--no-history', ...extra], { encoding: 'utf8' }));
  assert.deepEqual(deal('--summary', 'Rebuild specific prefix for restored reviews').context.tags, []);
  assert.deepEqual(deal('--summary', 'Fixes login logging').context.tags.sort(), ['auth', 'hotfix', 'observability']);
  const two = deal('--pattern', 'queue,ratelimit');
  assert.equal(two.pattern, 'queue');
  assert.deepEqual(two.also, ['ratelimit']);
});

test('what the last reels used is not dealt again', () => {
  const home = mkdtempSync(join(tmpdir(), 'pick-'));
  try {
    const args = [join(here, 'pick-scenario.mjs'), '--pattern', 'cache', '--seed', 'h'];
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    const first = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8', env })).candidates[0];
    const used = { world: first.world, set: first.play.set, look: first.look, cast: first.play.cast_archetype.id, event: first.play.event.id, composition: first.play.composition.id, twist: first.play.twist.id };
    mkdirSync(join(home, '.cache', 'pr-reel'), { recursive: true });
    writeFileSync(join(home, '.cache', 'pr-reel', 'history.json'), JSON.stringify([used]));
    for (const c of JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8', env })).candidates) {
      assert.notEqual(c.world, used.world);
      assert.notEqual(c.look, used.look);
      assert.notEqual(c.play.cast_archetype.id, used.cast);
      assert.notEqual(c.play.event.id, used.event);
      assert.notEqual(c.play.composition.id, used.composition);
      assert.notEqual(c.play.twist.id, used.twist);
    }
  } finally { rmSync(home, { recursive: true, force: true }); }
});
test('every pitch carries a music cue that the build accepts', async () => {
  const { MUSIC_STYLES, MUSIC_EMOTIONS, MUSIC_ARRANGEMENTS, MUSIC_ENDINGS, MUSIC_COLOURS } = await import('./build-reel.mjs');
  const { MUSIC_STYLES_FOR } = await import('./scenarios.mjs');
  for (const p of Object.keys(PATTERNS)) assert.ok(MUSIC_STYLES_FOR[p]?.every((s) => MUSIC_STYLES.includes(s)), p);
  const out = JSON.parse(execFileSync(process.execPath, [join(here, 'pick-scenario.mjs'), '--pattern', 'cache', '--seed', 'm1', '--no-history'], { encoding: 'utf8' }));
  for (const c of out.candidates) {
    const m = c.play.music;
    assert.ok(MUSIC_STYLES.includes(m.style) && MUSIC_ARRANGEMENTS.includes(m.arrangement) && MUSIC_ENDINGS.includes(m.ending) && MUSIC_COLOURS.includes(m.colour), JSON.stringify(m));
    assert.ok(m.emotion.length === 3 && m.emotion.every((e) => MUSIC_EMOTIONS.includes(e)));
    if (c.pitch_role === 'wildcard') assert.ok(!MUSIC_STYLES_FOR.cache.includes(m.style), m.style);
  }
});

test('every staged genre has scene variants whose needs the engine can meet', () => {
  // Held props (a toothbrush) and sets count too: the critic looks for a kind, a hold, an action or a set.
  const holds = [...readFileSync(new URL('./native-cast.mjs', import.meta.url), 'utf8').matchAll(/case '([a-z-]+)':/g)].map(m => m[1]);
  const kinds = new Set([...Object.keys(PROPS), ...holds, ...Object.keys(KINDS), ...Object.keys(SETS), 'swarm', 'crowd']);
  const actions = new Set([...Object.keys(MOVES), ...Object.keys(GESTURES), 'turn', 'look', 'open', 'pop', 'rise', 'sink', 'topple', 'fall', 'launch',
    'spin', 'drop', 'sit', 'stand', 'get-up', 'vanish', 'grow', 'shrink', 'flatten', 'cheer', 'double-take', 'glance', 'close', 'on', 'off', 'hush', 'change', 'pipe']);
  for (const id of Object.keys(PLAYS)) {
    assert.ok(VARIANTS[id]?.length, `${id} has variants`);
    for (const v of VARIANTS[id]) {
      assert.ok(v.scene && v.blocking, `${id}/${v.id}`);
      for (const n of v.needs || []) assert.ok(kinds.has(n) || actions.has(n), `${id}/${v.id} needs ${n}`);
    }
  }
});

test('every example film passes the staging critic', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = join(here, 'examples', 'films');
  for (const name of [...readdirSync(dir).map(f => join(dir, f)), join(here, 'examples', 'plays', 'reel.json')]) {
    const spec = JSON.parse(readFileSync(name, 'utf8'));
    const v = (VARIANTS[spec.scenario?.genre] || []).find(x => x.id === spec.scenario?.variant);
    assert.deepEqual(critique(spec, v), [], name);
  }
});

test('the critic rejects a line-up: one voice, nobody moving, everyone facing the lens', () => {
  const spec = { scenes: [{ type: 'frame', voice: 'bm_george', world: { play: {
    cast: [{ id: 'a', at: [-1, 0], face: 0, voice: 'am_adam' }, { id: 'b', at: [1, 0], face: 0, voice: 'am_adam' }],
    action: [], shots: [{ at: 0, on: 'a', size: 'wide' }] } },
    lines: [{ who: 'a', say: 'Hello.' }, { who: 'b', say: 'Hello.' }, { who: 'a', say: 'Goodbye.' }] }] };
  const notes = critique(spec, { id: 'duel', needs: ['topple'] }).join('\n');
  for (const want of ['talks to the camera', 'nobody crosses', 'actions for', 'shot(s)', 'speaks but never moves', 'No physical', 'needs "topple"'])
    assert.ok(notes.includes(want), want);
});

test('no prop name is defined twice (a later one silently replaces the first)', () => {
  const src = readFileSync(new URL('./native-cast.mjs', import.meta.url), 'utf8');
  const names = [...src.matchAll(/^  '?([a-z][a-z-]*)'?\(b, n, o\)/gm)].map(m => m[1]);
  const twice = names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(twice, []);
});

test('every set suggests real music styles, and together the sets reach all of them', async () => {
  const { MUSIC_STYLES_FOR_SET } = await import('./scenarios.mjs');
  const { MUSIC_STYLES } = await import('./build-reel.mjs');
  for (const id of Object.keys(SETS)) assert.ok(MUSIC_STYLES_FOR_SET[id]?.every((x) => MUSIC_STYLES.includes(x)), id);
  assert.deepEqual([...new Set(Object.values(MUSIC_STYLES_FOR_SET).flat())].sort(), [...MUSIC_STYLES].sort());
});

test('the critic asks for a reaction shot and for somebody to interrupt', () => {
  const talk = (who, i) => ({ who, say: `Line ${i}.` });
  const spec = (lines, shots) => ({ scenes: [{ lines, world: { play: { cast: [{ id: 'a' }, { id: 'b' }], shots } } }] });
  const each = (lines, on) => lines.map((l, i) => ({ at: { line: i }, on: on(l) }));
  const lines = ['a', 'b', 'a', 'b'].map(talk);
  assert.match(critique(spec(lines, each(lines, l => l.who))).join('\n'), /reaction/);
  assert.doesNotMatch(critique(spec(lines, each(lines, () => 'a'))).join('\n'), /reaction/);
  assert.match(critique(spec(['a', 'a', 'a', 'a'].map(talk), [])).join('\n'), /four lines in a row/);
  // A scene needs somebody who wants something, and must not be a form read aloud.
  assert.match(critique(spec(lines, [])).join('\n'), /no "story" want, obstacle, turn, button/);
  const said = texts => critique(spec(texts.map((say, i) => ({ who: i % 2 ? 'b' : 'a', say })), [])).join('\n');
  assert.match(said(['What does it need?', 'Three values and a flag.', 'What does it send back?', 'Nothing.', 'Who writes the status?', 'The saga writes the status and the image ID.']), /interview/);
  assert.match(said(['It is the usual thing.', 'It is not the usual.', 'It is the usual thing.', 'It is not the usual.', 'It is the usual thing.']), /same length/);
  assert.doesNotMatch(said(['Nobody does it better than me.', 'It is done.', 'The oven is not even warm, and I have been here since six!', 'Done.', 'Then what are the crops for?']), /interview|same length/);
});
