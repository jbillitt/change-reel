import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './native-world.mjs';

const scene = play => ({ id: 'p', vstart: 0, vend: 6, lines: [], world: { play } });
const clock = { duration: 6, fps: 30, direction: 0 };

test('a play sends scenery once, shares shapes and lights every sample', () => {
  const sc = scene({
    set: 'stage', samples: 4,
    cast: [{ id: 'ana', kind: 'person', at: [0, 0] }],
    props: [{ id: 'boxes', kind: 'parcel', count: 5, layout: 'line', at: [0, 2] }],
    action: [{ at: 1, who: 'ana', do: 'walk', to: [2, 0] }],
    shots: [{ at: 0, on: 'ana', size: 'full' }, { at: 3, on: 'ana', size: 'close', move: 'push' }]
  });
  const w = world(sc, clock);
  assert.ok(w.meshes.some(m => m.model), 'the floor is fixed scenery');
  assert.ok(w.meshes.some(m => m.of != null), 'repeated shapes reuse geometry');
  const samples = w.draw({ text() {}, rect() {}, group() {}, line() {}, circle() {} }, 2);
  assert.equal(samples.length, 4);
  const moving = w.meshes.filter(m => !m.model).length;
  for (const s of samples) {
    assert.equal(s.models.length, moving);
    assert.equal(s.glow.length, w.meshes.length);
    assert.ok(s.light.key && s.light.shadow.length === 4);
  }
});

test('shots cut cleanly: the shutter never smears across a cut', () => {
  const sc = scene({ set: 'stage', cast: [{ id: 'ana', at: [0, 0] }], shots: [{ at: 0, on: 'ana', size: 'wide' }, { at: 3, on: 'ana', size: 'close' }] });
  const w = world(sc, clock);
  const p = { text() {}, rect() {}, group() {}, line() {}, circle() {} };
  const before = w.draw(p, 2.999).map(s => s.eye), after = w.draw(p, 3.001).map(s => s.eye);
  const far = e => Math.hypot(...e);
  assert.ok(before.every(e => far(e) > far(after[0]) + 2), 'samples before the cut all belong to the wide shot');
});

test('a close-up keeps the head in frame', () => {
  const sc = scene({ set: 'stage', cast: [{ id: 'ana', at: [0, 0] }], shots: [{ at: 0, on: 'ana', size: 'close' }] });
  const w = world(sc, clock);
  const [s] = w.draw({ text() {}, rect() {}, group() {}, line() {}, circle() {} }, 1);
  const m = s.camera, head = [0, 1.75, 0];
  const v = i => head[0] * m[i] + head[1] * m[i + 4] + head[2] * m[i + 8] + m[i + 12];
  assert.ok(Math.abs(v(1) / v(3)) < .4, 'the head sits near the middle of frame');
});

test('a light change on a field the mood leaves unset stays a number', () => {
  const sc = scene({ set: 'stage', cast: [{ id: 'ana', at: [0, 0] }], action: [{ at: 1, who: 'lights', do: 'set', for: 1, light: { exposure: .5 } }] });
  const w = world(sc, clock);
  const [s] = w.draw({ text() {}, rect() {}, group() {}, line() {}, circle() {} }, 1.5);
  assert.ok(Number.isFinite(s.light.exposure) && s.light.exposure < 1 && s.light.exposure > .5);
});