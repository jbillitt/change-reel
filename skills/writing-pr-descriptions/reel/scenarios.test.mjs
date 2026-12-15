import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { GENRES, PATTERNS, PLAYS, PLAY_FILM_FOR } from './scenarios.mjs';
import { SETS, MOODS } from './native-sets.mjs';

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

test('every dealt hand holds exactly one play, with a film to learn from', () => {
  for (const humour of [true, false]) for (let i = 0; i < 6; i++) {
    const args = [join(here, 'pick-scenario.mjs'), '--pattern', 'cache', '--seed', `t${i}`, '--no-history', ...(humour ? ['--humour'] : [])];
    const { candidates } = JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
    const plays = candidates.filter(c => c.design === 'play');
    assert.equal(plays.length, 1);
    assert.ok(existsSync(join(here, '..', plays[0].play.learn_from)));
    if (humour) assert.ok(PLAYS[plays[0].genre], 'a humour play gets a stageable genre');
  }
});
