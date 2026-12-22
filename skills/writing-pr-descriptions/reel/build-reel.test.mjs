// node --test reel/
import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetCues, pickEngine, sfxGain, storyArc, validate, wordTimes } from './build-reel.mjs';

test('aligned words retain pauses even when the spoken spelling differs', () => {
  const points = [[0,0],[0,.12],[.6,.4],[.6,.8],[1,1.2]];
  assert.deepEqual(wordTimes('UI ready', 3, 1, points), [
    { w: 'UI', start: 3.12, end: 3.4 }, { w: 'ready', start: 3.8, end: 4 }
  ]);
  const fallback = wordTimes('UI is ready', 3, 1.2, points);
  assert.ok(fallback[1].start < fallback[1].end && fallback[1].end <= fallback[2].start);
});

const names = (cues) => cues.map((c) => `${c.name}@${c.at}`);
const quiet = (fn) => { const w = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = w; } };

test('budget drops repeats, crowds and stacked big effects', () => {
  const kept = quiet(() => budgetCues([
    { name: 'pop', at: 1, auto: true },
    { name: 'pop', at: 1.5, auto: true }, // same small effect within 1.2 s
    { name: 'click', at: 2, auto: true },
    { name: 'ping', at: 2.4, auto: true },
    { name: 'whoosh-short', at: 2.8, auto: true }, // fourth in [1, 3)
    { name: 'sparkle', at: 10 },
    { name: 'chime', at: 14 }, // big within 6 s of sparkle
    { name: 'chime', at: 17 },
    { name: 'riser', at: 24 }, // over max(2, ceil(30 / 15)) big effects
  ], 30));
  assert.deepEqual(names(kept), ['pop@1', 'click@2', 'ping@2.4', 'sparkle@10', 'chime@17']);
});

test('a run of pings is allowed; it steps through the chord', () => {
  const kept = quiet(() => budgetCues([{ name: 'ping', at: 1 }, { name: 'ping', at: 1.8 }, { name: 'ping', at: 2.6 }], 30));
  assert.equal(kept.length, 3);
});

test('author cues win over automatic ones', () => {
  const kept = quiet(() => budgetCues([{ name: 'chime', at: 5, auto: true }, { name: 'sparkle', at: 8 }], 30));
  assert.deepEqual(names(kept), ['sparkle@8']);
});

test('gain levels a file to -18 LUFS momentary and caps at 4', () => {
  assert.equal(sfxGain(0.5, -18), 0.5);
  assert.ok(Math.abs(sfxGain(1, -24) - 10 ** (6 / 20)) < 1e-9);
  assert.equal(sfxGain(1, -60), 4);
});

test('voices: Phonon first, Chatterbox only with Phonon clips to clone, and no Kokoro', () => {
  const all = { phonon: true, chatterbox: true, refsReady: false };
  assert.equal(pickEngine(undefined, all), 'phonon');
  assert.equal(pickEngine('chatterbox', all), 'chatterbox');
  assert.equal(pickEngine(undefined, { phonon: false, chatterbox: true, refsReady: true }), 'chatterbox');
  assert.throws(() => pickEngine(undefined, { phonon: false, chatterbox: true, refsReady: false }), /No voice engine is set up/);
  assert.throws(() => pickEngine('chatterbox', { phonon: false, chatterbox: true, refsReady: false }), /Phonon voices are not set up/);
  assert.throws(() => pickEngine('kokoro', all), /REEL_TTS=kokoro is not a voice engine\. Use phonon, chatterbox or http/);
  assert.equal(pickEngine('http', { phonon: false, chatterbox: false, refsReady: false }), 'http');
});

test('a checklist panel brings its own checks, each cued on a spoken word', () => {
  const reel = (checks) => ({ title: 't', scenario: { world: 'w' }, scenes: [{ type: 'frame', id: 'check', native: 'check', voice: 'am_michael',
    lines: [{ say: 'To review: the expiry and a miss.' }], ...(checks ? { checks } : {}) }] });
  const errs = (checks) => validate(reel(checks)).filter((e) => e.includes('checks'));
  assert.match(errs(undefined).join(), /needs 1-3 checks/);
  assert.deepEqual(errs([{ word: 'expiry', name: 'Expiry', detail: 'Answers leave after five minutes' }]), []);
  assert.match(errs([{ word: 'write', name: 'Writes', detail: 'Clear the cache' }]).join(), /spoken in lines\[0\]/);
  assert.match(errs([{ word: 'miss', name: 'A miss', detail: 'x'.repeat(49) }]).join(), /at most 48/);
});
test('the story arc reads energy from what each scene is, and speech from its lines', () => {
  const play = (extra = {}) => ({ type: 'frame', world: { play: { set: 'office', ...extra } } });
  const spec = { title: 't', music: { style: 'pop', emotion: ['curious', 'tense', 'warm'], ending: 'button' }, scenes: [
    { ...play(), start: 0, end: 6, lines: [{ start: 0.5, len: 3 }] },
    { ...play({ action: [{ at: 1, who: 'lights', do: 'dim' }] }), start: 6, end: 12 },
    { type: 'frame', native: 'code', start: 12, end: 18 },
    { ...play({ props: [{ kind: 'box', count: 40, appear: { at: 0, until: 3, curve: 'exponential' } }] }), start: 18, end: 24 },
    { ...play(), start: 24, end: 30, music: { energy: 0.95, emotion: 'triumphant' } },
  ] };
  const arc = storyArc(spec, 30, 1.7);
  const e = arc.scenes.map((s) => s.energy);
  assert.equal(arc.scenes[0].t1, 1.7);
  assert.ok(e[2] < e[1] && e[3] < e[4], `blackout and code panel sit low: ${e}`);
  assert.ok(e[4] > e[1], `a crowd arriving lifts the scene: ${e}`);
  assert.equal(e[5], 0.95);
  assert.deepEqual(arc.scenes.map((s) => s.emotion), ['curious', 'curious', 'curious', 'tense', 'warm', 'triumphant']);
  assert.deepEqual(arc.speech, [[0.5, 3.5]]);
  assert.equal(arc.ending, 'button');
});

test('the music brief is checked', () => {
  const base = { title: 't', scenes: [{ type: 'card', title: 'x' }] };
  const errs = (music, scene) => validate({ ...base, music, scenes: [{ ...base.scenes[0], ...(scene ? { music: scene } : {}) }] }).filter((x) => x.includes('music'));
  assert.deepEqual(errs({ style: 'pop', emotion: ['calm', 'triumphant'], arrangement: 'build', ending: 'ring', colour: 'glock', lift: true }), []);
  assert.ok(errs({ style: 'pop', emotion: 'sad' }).length);
  assert.ok(errs({ style: 'pop', ending: 'fade' }).length);
  assert.ok(errs({ style: 'pop' }, { energy: 2 }).length);
});

test('a changed renderer source is a stale binary, whatever the line endings', async () => {
  const { filmSource } = await import('./setup.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'reel-src-'));
  for (const d of ['src/bin', 'assets']) mkdirSync(join(root, d), { recursive: true });
  const write = text => { for (const f of ['Cargo.lock', 'Cargo.toml', 'src/bin/film.rs', 'assets/skin.bin']) writeFileSync(join(root, f), text); return filmSource(root); };
  const unix = write('a\nb\n');
  assert.equal(write('a\r\nb\r\n'), unix);
  assert.notEqual(write('a\nc\n'), unix);
});

test('the credit states measured times, what was reused and which local tools ran', async () => {
  const { credit } = await import('./credit.mjs');
  const line = credit({ length: 41.8, took: { all: 131, voice: 22.4, music: 9.6, picture: 74 }, engine: 'phonon', lines: 9, reused: 3, composed: true });
  assert.equal(line, '<sub>42 s video, made in 2 min 11 s on one computer · picture 74 s (Rust, GPU) · voices 22 s (Phonon, 3 of 9 lines reused) · music 10 s (composed in code) · no cloud rendering or voice service</sub>');
  assert.ok(!credit({ length: 10, took: { all: 5, picture: 4 } }).includes('voices'));
});
