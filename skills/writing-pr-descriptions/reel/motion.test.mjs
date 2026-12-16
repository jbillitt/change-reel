import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { direct, musicWindow, syncCue } from './motion.js';
import { cueTime, shotPlan } from './direction.mjs';
import { compose, directEncode } from './native-film.mjs';

test('single-pass export only runs with enough bitrate and leaves room for bursts and audio', () => {
  const args = directEncode(6, 9.5);
  const rate = key => parseInt(args[args.indexOf(key) + 1], 10);
  assert.ok((rate('-maxrate') + 128) * 6 + rate('-bufsize') < 9.5 * 8192);
  assert.equal(directEncode(60, 9.5), null);
  assert.equal(directEncode(6, 1000), null);
});

test('score uses the visual start including transition, not the narration start', () => {
  const bed = { bars: 4, bpm: 120, accents: [1, 2.7, 4], events: [{ t: 2.72, part: 'bass' }] };
  const frame = { beats: musicWindow(bed, 1.7, 4) };
  assert.deepEqual(frame.beats.map(p => p.t), [.3, 1, 1.02]);
  assert.equal(syncCue(frame, .95), 1);
  assert.equal(syncCue(frame, .95, 'bass'), 1.02);
  assert.equal(syncCue(frame, 1.4), 1.4);
  assert.equal(syncCue({}, .95), .95);
});

test('seeking across a cut does not mix exposures or change the camera on return', () => {
  const plan = direct({ duration: 3, direction: 2, fps: 30 }, [
    { at: 0, target: [0, 0, 0], distance: 5 },
    { at: 1, target: [1, 0, 0], distance: 6, roll: .13 },
    { at: 2, target: [4, 0, 0], distance: 3, cut: true }
  ], { samples: 4, aperture: .1 });
  const camera = new PerspectiveCamera();
  plan.sample(camera, .7);
  const original = camera.matrixWorld.clone();
  plan.sample(camera, 2, 1);
  plan.sample(camera, .7);
  assert.deepEqual(camera.matrixWorld, original);
  assert.ok(plan.shutter(1.999).every(t => t < 2));
  assert.ok(plan.shutter(2).every(t => t >= 2));
  assert.equal(new Set(plan.shutter(.7)).size, 4);
});

test('safe bounds protect captions and lens jitter leaves the focal point sharp', () => {
  const plan = direct({ duration: 1 }, [{ at: 0, target: [0, 0, 0], distance: 1, radius: 2 }],
    { samples: 4, aperture: .12 });
  const camera = new PerspectiveCamera(30, 16 / 9);
  for (let i = 0; i < 4; i++) {
    plan.sample(camera, 0, i);
    assert.ok(new Vector3(0, -2, 0).project(camera).y > -.7);
    const center = new Vector3().project(camera);
    assert.ok(Math.abs(center.x) < 1e-9 && Math.abs(center.y - .04) < 1e-9);
  }
});

test('seeded moves vary without changing the landing or introducing a jump at rest', () => {
  const keys = [{ at: 0, target: [0, 0, 0], distance: 8 }, { at: 2, target: [1, 0, 0], distance: 7 }];
  const position = (direction, t) => {
    const camera = new PerspectiveCamera();
    direct({ duration: 3, direction }, keys).sample(camera, t);
    return camera.position;
  };
  assert.notDeepEqual(position(1, 1), position(2, 1));
  assert.deepEqual(position(1, 2), position(2, 2));
  assert.ok(position(1, 1.999).distanceTo(position(1, 2)) < 1e-9);
});

test('a directed insert can snap to the bass without moving Phonon word timings', () => {
  const sc = { type: 'frame', vstart: 2.7, beats: [{ t: .85, part: 'bass' }],
    lines: [{ start: 3, len: 1.5, words: [{ w: 'Go!', start: 3.5, end: 3.72 }] }],
    shots: [{ line: 0, word: 'go', zoom: 2, cut: true, sync: 'bass' }] };
  const shot = shotPlan(sc, { look: 'dusk' }, 2);
  assert.equal(shot(3.51).zoom, 1);
  assert.equal(shot(3.56).zoom, 2);
  assert.equal(sc.lines[0].words[0].start, 3.5);
  assert.ok(Math.abs(cueTime(sc, { line: 0, word: 0, end: true, offset: -.02 }) - 1) < 1e-8);
  assert.throws(() => cueTime(sc, { line: 0, word: 'missing' }), /missing/);
});

test('a gesture cue prefers the exact word but still accepts a stem', () => {
  const sc = { vstart: 2, lines: [{ words: [{ w: 'Fourth', start: 3 }, { w: 'four!', start: 4 }] }] };
  assert.equal(cueTime(sc, { line: 0, word: 'four' }), 2);
  assert.equal(cueTime(sc, { line: 0, word: 'fou' }), 1);
});

test('native plan combines animated solids, projected camera samples and timed type across a transition', () => {
  const sc = { type: 'frame', start: 1, end: 4, vstart: .7, vend: 4, tin: .6, transition: 'wipe',
    lines: [{ start: 1.5, len: 1, words: [{ w: 'Bell', start: 1.7, end: 2 }] }],
    layers: [{ type: 'text', args: ['Revealed', 10, 20, 30, '#ffffff'], start: { line: 0, word: 'bell' } }],
    world: { camera: [{ at: 0, target: [0, 0, 0], distance: 8 }], samples: 2,
      objects: [{ shape: 'box', color: '#ffaa33', keys: [{ at: { line: 0, word: 0 }, position: [2, 0, 0] }] }] } };
  const film = compose({ title: 'Intro', scenes: [sc] }, null, 30, 'paper', []);
  const cut = film.at(1);
  assert.equal(cut.layers.length, 2);
  assert.equal(cut.transition, 'wipe');
  assert.ok(Math.abs(cut.progress - .5) < 1e-8);
  assert.ok(!cut.layers[1].ops.some(op => op.text?.[0] === 'Revealed'));
  const detail = film.at(1.9);
  assert.ok(detail.layers[0].ops.some(op => op.text?.[0] === 'Revealed'));
  assert.equal(detail.layers[0].samples[1].models[0][12], 2);
  assert.deepEqual(film.at(1), cut);
});
