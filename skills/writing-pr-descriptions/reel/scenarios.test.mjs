import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GENRES, LOOK_STYLES, PATTERNS, PLAYS, PLAY_FILM_FOR, SET_MOODS } from './scenarios.mjs';
import { LOOKS } from './build-reel.mjs';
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
  for (const p of Object.keys(PATTERNS)) assert.ok(existsSync(film(PLAY_FILM_FOR[p])), `pattern ${p} has a film`);
});

test('every set has moods that exist, and every look has a renderer style', () => {
  for (const [set, moods] of Object.entries(SET_MOODS)) {
    assert.ok(SETS[set], `set ${set}`);
    for (const m of moods) assert.ok(MOODS[m], `${set}: mood ${m}`);
  }
  assert.deepEqual(LOOK_STYLES.map(l => l.id).sort(), LOOKS.slice().sort());
  for (const l of LOOK_STYLES) assert.ok(STYLES[l.id], `look ${l.id} has a style`);
});

test('every dealt candidate is a play: a real look, set, mood and film', () => {
  for (const humour of [true, false]) for (let i = 0; i < 6; i++) {
    const args = [join(here, 'pick-scenario.mjs'), '--pattern', 'cache', '--seed', `t${i}`, '--no-history', ...(humour ? ['--humour'] : [])];
    const { candidates } = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
    assert.equal(candidates.length, 3);
    for (const c of candidates) {
      assert.ok(STYLES[c.look], `look ${c.look}`);
      assert.ok(SETS[c.play.set] && MOODS[c.play.mood], `${c.play.set} / ${c.play.mood}`);
      assert.ok(existsSync(join(here, '..', c.play.learn_from)), c.play.learn_from);
      if (humour) assert.ok(PLAYS[c.genre], `${c.genre} can be staged`);
      else assert.ok(c.telling);
    }
  }
});