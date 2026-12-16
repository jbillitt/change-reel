// node --test reel/
import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetCues, pickEngine, sfxGain, validate, wordTimes } from './build-reel.mjs';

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