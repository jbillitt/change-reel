import test from 'node:test';
import assert from 'node:assert/strict';
import { crowdOut, holeOut } from './physics.mjs';
import { eased } from './acting.mjs';
import { play } from './native-play.mjs';

test('a walker goes round somebody standing in the way, and still arrives', () => {
  const walk = t => [Math.min(3, -3 + t * 1.35), 0, .235], stand = () => [0, 0, .235], [a, b] = crowdOut([{ at: walk }, { at: stand }], 10);
  for (let t = 0; t < 10; t += .02) {
    const p = walk(t), q = a(t), r = b(t);
    assert.ok(Math.hypot(p[0] + q[0] - r[0], q[1] - r[1]) > .38, `they overlap at ${t.toFixed(2)} s`);
  }
  assert.ok(Math.hypot(...a(9.9)) < .03);
});

test('a struck ball and a putt both drop into the cup, without a jump', () => {
  for (const [from, o] of [[[0, .068, 6], { flight: 1.4 }], [[1.5, 0, -28], { putt: true }]]) {
    const b = holeOut(from, [0, 0, -30], o), end = b.at(b.time);
    assert.ok(b.sunk && end[1] < -.05 && Math.hypot(end[0], end[2] + 30) < .054);
    for (let t = .01; t < b.time; t += .01) { const p = b.at(t - .01), q = b.at(t); assert.ok(Math.hypot(...p.map((v, i) => v - q[i])) < .4); }
  }
});

test('a pose that switches at once is carried over smoothly', () => {
  const raw = t => ({ armL: [t < 1 ? 0 : 1.5, 0, 0], elbowL: 0, head: [t < 1 ? 0 : 1, 0, 0] }), at = t => eased(i => raw(i / 30), raw(t), t, 0);
  let most = 0;
  for (let t = .3; t < 2; t += 1 / 60) most = Math.max(most, Math.abs(at(t).armL[0] - at(t - 1 / 60).armL[0]));
  assert.ok(most < .16, `an arm turned ${most.toFixed(2)} in one frame`);
  assert.ok(Math.abs(at(2).armL[0] - 1.5) < 1e-6);
});

test('a walk keeps the hips level: no bounce, no jolt', () => {
  const p = play({ lines: [], world: { play: { set: 'stage', cast: [{ id: 'a', kind: 'person', at: [0, 0], face: 90 }], action: [{ at: .5, who: 'a', do: 'walk', to: [6, 0] }], shots: [{ at: 0, on: 'a', size: 'full', from: [3, 1.5, 9] }] } } }, { duration: 9, fps: 30, castSeed: 'x' });
  const y = Array.from({ length: 150 }, (_, i) => p.people[0].pose(1.5 + i / 60).joints[0][13]);
  assert.ok(Math.max(...y) - Math.min(...y) < .045, 'the hips rise and fall like a person, not a pogo stick');
  assert.ok(Math.max(...y.slice(2).map((v, i) => Math.abs(v - 2 * y[i + 1] + y[i]) * 3600)) < 4);
});
