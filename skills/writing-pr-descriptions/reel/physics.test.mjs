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

test('a room has a fourth wall for a reverse angle, and it goes when the lens is behind it', () => {
  const shot = from => play({ lines: [], world: { play: { set: 'office', cast: [{ id: 'a', at: [0, 1] }], shots: [{ at: 0, on: 'a', size: 'wide', from, locked: true }] } } }, { duration: 4, fps: 30, castSeed: 'x' });
  const front = p => p.objects.filter(o => o.ghost && o.matrix(1)[14] > 7.9 && o.matrix(1)[13] > -1).length;
  assert.ok(front(shot([2, 1.7, -3])) > 10); assert.equal(front(shot([0, 1.7, 9.5])), 0);
});

test('extras keep out of a principal\'s place and out of the lens', () => {
  const made = (at, extras) => play({ lines: [], world: { play: { set: 'office', extras, cast: [{ id: 'a', at }], shots: [{ at: 0, on: 'a', size: 'wide', from: [0, 1.7, 5], locked: true }] } } }, { duration: 4, fps: 30, castSeed: 'x' }).people.length;
  const all = made([0, 1]);
  assert.ok(all > 5); assert.ok(made([-7.4, -1.4]) < all); assert.equal(made([0, 1], false), 1);
});

const cast1 = (action, more = {}) => play({ lines: [], world: { play: { set: 'stage', extras: false, rehearse: true, cast: [{ id: 'a', at: [0, 0], ...more }], action, shots: [{ at: 0, on: 'a', size: 'full', locked: true }] } } }, { duration: 9, fps: 30, castSeed: 'x' }).people[0];

test('a walker stands tall on the leg under them, and the other foot clears the floor', () => {
  for (const [kind, most] of [['walk', 27], ['stride', 33]]) {
    const who = cast1([{ at: .5, who: 'a', do: kind, to: [8, 0] }]);
    let bent = 0, toe = 0, fold = 0;
    for (let t = 1.6; t < 3.4; t += 1 / 60) {
      const J = who.pose(t).joints, feet = [5, 11].map(o => {
        const [hip, knee, foot] = [J[o], J[o + 1], J[o + 2]], len = m => Math.hypot(m[4], m[5], m[6]);
        return { bend: Math.acos(Math.min(1, (hip[4] * knee[4] + hip[5] * knee[5] + hip[6] * knee[6]) / len(hip) / len(knee))) * 180 / Math.PI, ahead: foot[12] - hip[12], ball: foot[13] - .075 * foot[5] + .125 * foot[9] };
      });
      fold = Math.max(fold, ...feet.map(f => f.bend));
      for (const f of feet) if (Math.abs(f.ahead) < .05) { if (f.ball < .012) bent = Math.max(bent, f.bend); else toe = Math.max(toe, f.ball); }
    }
    assert.ok(bent > 0 && bent < most, `${kind}: standing knee bent ${bent.toFixed(0)} degrees`);
    assert.ok(toe > .035, `${kind}: toes clear the floor by ${toe}`);
    assert.ok(fold > 38, `${kind}: swinging knee folds ${fold.toFixed(0)} degrees`);
  }
});

test('gestures come from the hands: elbows stay low and in, and a wave moves the hand', () => {
  const local = (J, j) => { const m = J[0], v = [12, 13, 14].map(i => J[j][i] - m[i]); return [0, 4, 8].map(c => v[0] * m[c] + v[1] * m[c + 1] + v[2] * m[c + 2]); };
  for (const act of ['wave', 'shrug', 'talk', 'point', 'pump']) for (const hold of ['none', 'card']) {
    const J = cast1([{ at: .5, who: 'a', do: act, until: 3 }], { hold }).pose(1.4).joints, elbows = [3, 9].map(j => local(J, j)), tops = [2, 8].map(j => local(J, j));
    elbows.forEach((e, i) => { assert.ok(Math.abs(e[0]) - Math.abs(tops[i][0]) < .16, `${act}: elbow out by ${Math.abs(e[0]) - Math.abs(tops[i][0])}`); assert.ok(e[1] < tops[i][1] - .08, `${act}: elbow level with the shoulder`); });
  }
  const who = cast1([{ at: .5, who: 'a', do: 'wave', until: 4 }]), tilt = [];
  for (let t = 1.2; t < 3; t += 1 / 30) { const palm = who.pose(t).joints[10]; tilt.push(Math.atan2(-palm[4], -palm[5])); }
  assert.ok(Math.max(...tilt) - Math.min(...tilt) > .4, 'the hand rocks at the wrist');
});
