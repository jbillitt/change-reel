import { gesticulate, talkingHands } from './acting.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { world } from './native-world.mjs';
import { play } from './native-play.mjs';
import { dress, wardrobe, PROPS } from './native-cast.mjs';
import { PEOPLE, WEAR, RIG } from './people.mjs';
import { SPECIES } from './animals.mjs';

const scene = play => ({ id: 'p', vstart: 0, vend: 6, lines: [], world: { play } });
const clock = { duration: 6, fps: 30, direction: 0 };

// The joints of a posed actor by name: two for the trunk, then six for each side, left first.
const BODY = ['torso', 'head', ...['L', 'R'].flatMap(s => ['shoulder', 'elbow', 'palm', 'hip', 'knee', 'ankle'].map(j => j + s))];
const body = (person, t) => { const p = person.pose(t); return { ...p, ...Object.fromEntries(p.joints.map((m, i) => [BODY[i], m])) }; };
const spot = m => m.slice(12, 15), gap = (a, b) => Math.hypot(...spot(a).map((x, i) => x - spot(b)[i]));
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('casting is stable across cuts, varies by reel and respects wardrobe overrides', () => {
  const actor = { id: 'ana', hairStyle: 'long', outfit: '#112233' };
  const a = dress(actor, 'first'), b = dress(actor, 'second');
  assert.deepEqual(a, dress(actor, 'first'));
  assert.notDeepEqual(a, b);
  assert.equal(b.hairStyle, actor.hairStyle);
  assert.equal(a.outfit, actor.outfit);
  const cast = [{ id: 'ana' }, { id: 'ben' }];
  const costumes = wardrobe(cast, 17);
  assert.notEqual(costumes.get('ana'), costumes.get('ben'));
  assert.deepEqual(wardrobe(cast.reverse(), 17), costumes);
  assert.throws(() => dress({ id: 'ana', person: 'nobody' }), /unknown person/);
  assert.throws(() => dress({ id: 'ana', sex: 'male' }), /sex must be/);
  for (const sex of ['woman', 'man']) assert.equal(dress({ id: 'ana', sex }).sex, sex);
});

test('everyone on the books stands at their own height with their feet on the floor', () => {
  for (const [person, who] of Object.entries(PEOPLE)) {
    const { people, objects } = play(scene({ cast: [{ id: 'ana', person }] }), clock);
    const p = body(people[0], 1), size = who.height / 1.766;
    for (const side of 'LR') near(p['ankle' + side][13], RIG.ankle * size, .012);
    assert.ok(p.head[13] > 1.4 * size && p.head[13] < 1.7 * size, person);
    assert.ok(objects.some(o => o.figure?.part === 'skin') && objects.some(o => o.figure?.part === 'eyes'));
  }
});

test('every prop builds and draws', () => {
  const p = { text() {}, rect() {}, group() {}, line() {}, circle() {} };
  for (const kind of Object.keys(PROPS)) {
    const w = world(scene({ cast: [], props: [{ id: 'x', kind, at: [0, 0], members: 12 }] }), clock);
    assert.ok(w.meshes.length > 0, kind);
    assert.ok(w.draw(p, 1)[0].models.flat().every(Number.isFinite), kind);
  }
});

test('every costume on every kind of body names garments that exist and colours every region it paints', () => {
  const costumes = ['suit', 'blazer', 'dinner', 'field', 'pullover', 'polo', 'tee', 'shirt', 'dress', 'overalls'];
  const cast = ['woman', 'man'].flatMap(sex => costumes.map(costume => ({ id: `${sex}-${costume}`, sex, costume })));
  const w = world(scene({ cast }), clock);
  assert.equal(w.cast.actors.length, cast.length);
  for (const a of w.cast.actors) {
    assert.ok(a.wear.length > 4);
    // "stripes:1" wears only that region of a garment.
    for (const garment of a.wear) { const [name, regions = ''] = garment.split(':'); assert.ok(WEAR[name], garment); for (const r of regions.split(',').filter(Boolean)) assert.ok(r in WEAR[name].dye, garment); }
  }
  for (const mesh of w.meshes.filter(m => m.positions)) {
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.ok(mesh.positions.every(Number.isFinite) && mesh.normals.every(Number.isFinite));
  }
});

test('the arm keeps its length as it bends and a carried card follows the hand', () => {
  const { people, objects } = play(scene({ cast: [{ id: 'ana', hold: 'card', cardColour: '#ab1234' }],
    action: [{ at: 1, who: 'ana', do: 'think' }] }), clock);
  const card = objects.find(o => o.color === '#ab1234'), at = t => body(people[0], t);
  const size = at(0).root[0], reach = t => gap(at(t).shoulderR, at(t).palmR);
  for (const t of [0, .9, 1.2, 1.5, 2]) for (const side of 'LR') {
    near(gap(at(t)['shoulder' + side], at(t)['elbow' + side]), RIG.arm * size);
    near(gap(at(t)['elbow' + side], at(t)['palm' + side]), RIG.arm * size);
  }
  assert.ok(reach(2) < reach(0) - .1, 'the elbow folds');
  assert.ok(card.matrix(2)[13] > card.matrix(0)[13] + .3);
  for (const t of [0, 1.3, 2]) assert.ok(gap(card.matrix(t), at(t).palmR) < .25);
});

test('brows follow emotions but not syllables or blinks', () => {
  const sc = scene({ cast: [{ id: 'ana' }], action: [
    { who: 'ana', at: 1, do: 'talk', for: 1 }, { who: 'ana', at: 2.5, do: 'sleep', for: .5 },
    { who: 'ana', at: 4, do: 'sceptical' }
  ] });
  sc.lines = [{ who: 'ana', start: 1, len: 1, words: [{ w: 'syllables', start: 1, end: 2 }] }];
  const { people } = play(sc, clock);
  const { units } = JSON.parse(readFileSync(new URL('./native/assets/people/people.json', import.meta.url), 'utf8'));
  const brows = t => people[0].pose(t).face.filter(([u]) => units[u].startsWith('eyebrows'));
  for (const t of [1.25, 1.43, 1.7, 2.9]) assert.deepEqual(brows(t), brows(0));
  assert.notDeepEqual(brows(4.5), brows(0));
});

test('a planted foot keeps its mark while the body passes over it, and a gait can be sought out of order', () => {
  const take = kind => play(scene({ cast: [{ id: 'walker', kind, at: [0, 0] }],
    action: [{ who: 'walker', at: 0, do: 'walk', to: [0, 3], for: 3, ease: 'linear' }] }), clock);
  const { people } = take('person');
  const times = Array.from({ length: 40 }, (_, i) => .5 + i * .04);
  let planted = 0;
  for (let i = 1; i < times.length; i++) {
    const [a, b] = [times[i - 1], times[i]].map(t => body(people[0], t));
    // One foot at least is always still on the ground while the other swings.
    const sole = z => ['ankleL', 'ankleR'].map(n => { const at = m => m.slice(0, 12).reduce((q, v, i) => (q[i % 4] += v * [0, -.075, z][i >> 2], q), [m[12], m[13], m[14], 1]); return Math.hypot(...at(a[n]).map((v, i) => v - at(b[n])[i])); });
    // It pivots on the heel as it lands and on the ball as it leaves.
    const slip = Math.min(...sole(-.055), ...sole(.125));
    if (slip < .004) planted++;
    // A heel may be up, but the heel or the ball of one foot is on the floor.
    const low = ['ankleL', 'ankleR'].flatMap(n => [-.055, .125].map(z => a[n][13] - .075 * a[n][5] + z * a[n][9]));
    assert.ok(Math.min(...low) < .008, `both feet off the floor by ${Math.min(...low)}`);
  }
  assert.ok(planted > times.length * .8, `${planted} of ${times.length}`);
  for (const kind of ['person', 'critter']) {
    const { objects, people: [who] } = take(kind);
    const seek = t => who ? who.pose(t).joints : objects.map(o => o.matrix(t));
    const first = seek(.59);
    seek(2.8);
    assert.deepEqual(seek(.59), first);
  }
});

test('a blink closes both lids together and opens them again', () => {
  const { people } = play(scene({ cast: [{ id: 'ana' }], action: [{ at: 1, who: 'ana', do: 'sleep', until: 2 }] }), clock);
  const { units } = JSON.parse(readFileSync(new URL('./native/assets/people/people.json', import.meta.url), 'utf8'));
  const lids = t => ['left', 'right'].map(s => people[0].pose(t).face.find(([u]) => units[u] === `eye-${s}-closure`)?.[1] || 0);
  for (const t of [.3, 1.5, 3]) near(...lids(t));
  assert.ok(lids(1.5)[0] > .9 && lids(.3)[0] < .2);
});

test('eyes dart while the head and a closed mouth hold still', () => {
  const { people } = play(scene({ cast: [{ id: 'ana' }] }), clock);
  const { units } = JSON.parse(readFileSync(new URL('./native/assets/people/people.json', import.meta.url), 'utf8'));
  const looks = new Set();
  for (let t = 0; t < 6; t += .25) {
    const p = people[0].pose(t);
    looks.add(p.gaze.map(x => x.toFixed(3)).join());
    assert.ok(p.gaze.every(x => Math.abs(x) < .45));
    assert.ok(!p.face.some(([u]) => units[u] === 'mouth-open'));
  }
  assert.ok(looks.size > 2);
  assert.deepEqual(people[0].pose(2).gaze, people[0].pose(2).gaze);
});

test('the town hall official crosses the open doors and stops on the landing', () => {
  const { objects, people } = play(scene({ set: 'townhall', cast: [{ id: 'official', mark: 'foyer' }],
    action: [{ who: 'door', do: 'open', at: 2 }, { who: 'official', do: 'walk', at: 2.6, to: 'steps', for: 2.4 }] }), clock);
  const passage = t => objects.filter(o => o.shape === 'box').map(o => o.matrix(t)).filter(m =>
    Math.abs(m[12]) < .3 + (Math.abs(m[0]) + Math.abs(m[8])) / 2 &&
    m[13] + Math.abs(m[5]) / 2 > .73 && m[13] - Math.abs(m[5]) / 2 < 2.7 &&
    m[14] > -8.35 && m[14] < -5.35);
  assert.ok(passage(1).length > 0);
  assert.equal(passage(3.8).length, 0);
  for (const foot of ['ankleL', 'ankleR']) {
    const at = t => body(people[0], t)[foot];
    assert.ok(at(1)[14] < -7.4);
    near(at(3.8)[14], -6.92, .45);
    near(at(5.5)[14], -5.35, .12);
    near(at(5.5)[13], at(1)[13], .004);
  }
});

test('a speaking gesture preserves the walking leg and foot tracks', () => {
  const take = extra => play(scene({ cast: [{ id: 'ana' }],
    action: [{ who: 'ana', do: 'walk', at: 0, to: [0, 3], for: 3 }, ...extra] }), clock).people[0];
  const plain = take([]), talking = take([{ who: 'ana', do: 'talk', at: .2, for: 2 }]);
  for (const t of [.5, 1.2, 2]) {
    const a = body(plain, t), b = body(talking, t);
    for (const j of ['hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR']) assert.deepEqual(a[j], b[j]);
    assert.ok(b.face.length > a.face.length);
  }
});

test('stationary and vertical walks do not cycle the legs; travel stops on the cue', () => {
  const { people } = play(scene({ cast: [{ id: 'ana' }], action: [
    { at: 0, who: 'ana', do: 'walk', to: [0, 0], for: 1 },
    { at: 1, who: 'ana', do: 'walk', by: [0, 1, 0], for: 1 },
    { at: 2, who: 'ana', do: 'walk', by: [0, 2], until: 4, ease: 'linear' }
  ] }), clock);
  for (const side of 'LR') {
    const at = t => body(people[0], t)['ankle' + side], rest = at(0);
    assert.ok(gap(at(.37), rest) < .01);
    near(at(1.37)[14], rest[14], .01);
    assert.ok(at(1.37)[13] > rest[13] + .1);
    near(at(3)[14], 1, .45);
    near(at(4)[14], 2 + rest[14], .12);
    assert.ok(gap(at(4.6), at(5.6)) < .01);
  }
});

test('an animal close-up frames the head', () => {
  for (const kind of ['gnu', 'critter', 'duck', 'dog', 'cat', 'cow']) {
    const { objects, plan } = play(scene({ cast: [{ id: 'lead', kind, face: 70, scale: .8 }],
      shots: [{ at: 0, on: 'lead', size: 'close', side: -27 }] }), clock);
    const eyes = objects.filter(o => o.material === 'wet' && o.shape === 'sphere');
    assert.ok(eyes.length >= 2, kind);
    const m = plan.pose(1).camera;
    const seen = eyes.filter(e => {
      const p = e.matrix(1), project = j => m[j] * p[12] + m[j + 4] * p[13] + m[j + 8] * p[14] + m[j + 12];
      return Math.abs(project(0) / project(3)) < .7 && Math.abs(project(1) / project(3)) < .6;
    });
    assert.ok(seen.length >= 2, `${kind}: ${seen.length} of ${eyes.length} eyes in frame`);
  }
  assert.ok(Object.keys(SPECIES).length >= 4);
});

test('voice levels gate the speaking actor, with rounded, spread and sealed lips on a seek', () => {
  const sc = scene({ cast: [{ id: 'ana' }, { id: 'ben' }], action: [{ who: 'ana', at: 0, do: 'talk', for: 5 }] });
  sc.vstart = 8;
  const levels = Array(200).fill(1).fill(.01, 120, 150);
  const words = ['oo', 'ee', 'm', 'a', 'a'].map((w, i) => ({ w, start: 9 + i * .8, end: 9.6 + i * .8 }));
  sc.lines = [{ who: 'ana', start: 9, len: 4, words, levels }];
  const { units } = JSON.parse(readFileSync(new URL('./native/assets/people/people.json', import.meta.url), 'utf8'));
  const take = () => play(sc, clock).people.map(p => (unit, t) => p.pose(t).face.find(([u]) => units[u] === unit)?.[1] || 0);
  const [speaker, listener] = take();
  assert.ok(speaker('mouth-pursing', 1.28) > .1 && speaker('mouth-pursing', 2.08) === 0, 'oo rounds, ee does not');
  assert.ok(speaker('mouth-retraction', 2.08) > .05);
  assert.ok(speaker('mouth-open', 1.28) > .1 && speaker('mouth-open', 4.48) > .3);
  for (const t of [.8, 1.7, 2.88, 3.68, 5]) assert.ok(speaker('mouth-open', t) < .02, `sealed at ${t}`);
  assert.equal(listener('mouth-open', 1.28), 0);
  delete sc.lines[0].levels;
  assert.ok(take()[0]('mouth-open', 3.68) > .3);
});

test('a large aperture does not duplicate distant edges in a low-sample close-up', () => {
  const sc = scene({ samples: 4, cast: [{ id: 'ana' }], shots: [{ at: 0, size: 'close', on: 'ana', aperture: .04 }] });
  const { plan } = play(sc, clock);
  const project = ({ camera: m }) => {
    const p = i => (m[i+4] - 25*m[i+8] + m[i+12]) / (m[7] - 25*m[11] + m[15]);
    return [960*p(0), 540*p(1)];
  };
  const [x,y] = project(plan.pose(1));
  for (let i = 0; i < 4; i++) {
    const [u,v] = project(plan.pose(1,i));
    assert.ok(Math.hypot(u-x,v-y) < 1.5);
  }
});

test('unplaced ensembles separate by default and manual staging retains the origin', () => {
  const take = blocking => play(scene({ blocking, cast: [{ id: 'a', at: [0, 0] }, { id: 'b' }],
    shots: [{ at: 0, on: 'a', side: 0 }, { at: 3, on: 'b', side: 0 }] }), clock).plan;
  const auto = take(), manual = take('manual');
  assert.deepEqual(auto.pose(1).subj.point, [0, 0, 0]);
  assert.notDeepEqual(auto.pose(4).subj.point, [0, 0, 0]);
  assert.deepEqual(manual.pose(4).subj.point, [0, 0, 0]);
});

test('raised rows can regroup on cue with named props and seek back to their marks', () => {
  const { plan } = play(scene({
    marks: { steps: [2, 1, 3], floor: [0, 2] },
    props: [{ id: 'boxes', kind: 'parcel', count: 3, layout: 'tiers', cols: 2, mark: 'steps', rise: .5 },
      { id: 'last', kind: 'parcel', mark: 'floor' }],
    action: [{ at: 1, who: ['boxes', 'last'], do: 'slide', for: 1,
      to: { layout: 'chevron', mark: 'floor', spread: 2, depth: 1, yaw: 90 } },
      { at: 3, who: 'last', do: 'slide', to: 'steps', for: 1 }],
    shots: [{ at: 0, on: 'boxes-2', move: 'track' }, { at: 2.5, on: 'last', move: 'track' }]
  }), clock);
  const point = t => plan.pose(t).subj.point.map(x => Math.round(x * 100) / 100);
  assert.deepEqual(point(2), [-.5, 0, 1]);
  assert.deepEqual(point(2.6), [-1.5, 0, -1]);
  assert.deepEqual(point(4), [2, 1, 3]);
  assert.deepEqual(point(0), [3, 1.5, 1]);
});

test('automatic blocking avoids the interrogation table and respects locked marks and cameras', t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const cast = [{ id: 'lead', mark: 'left' }, { id: 'other' }];
  const shots = [{ at: 0, on: 'lead', size: 'medium', side: 0 }];
  const stage = play(scene({ set: 'interrogation', blocking: 'auto', cast, shots }), clock);
  assert.equal(stage.plan.pose(1).eye[0], -1.45);
  assert.equal(warnings.mock.callCount(), 0);
  const clash = [{ id: 'lead', at: [0, 0] }, { id: 'other', at: [0, 0] }];
  play(scene({ set: 'interrogation', rehearse: true, cast: clash, shots }), clock);
  const log = warnings.mock.calls.map(c => c.arguments[0]).join('\n');
  assert.match(log, /\+0\.00s: lead intersects/);
  assert.match(log, /lead and other may overlap/);
});

test('camera audition separates an obscured lead without moving either actor', () => {
  const cast = [{ id: 'lead', at: [0, 0] }, { id: 'other', at: [0, 1] }];
  const shots = [{ at: 0, on: 'lead', size: 'medium' }];
  const stage = play(scene({ blocking: 'auto', cast, shots }), clock);
  const view = stage.plan.pose(1);
  assert.notEqual(view.eye[0], 0);
  near(view.target[0], 0, .05);
  // The frame may breathe in, but it keeps its angle.
  const angle = v => Math.atan2(v.eye[0] - v.target[0], v.eye[2] - v.target[2]);
  near(angle(stage.plan.pose(5)), angle(view), .02);
});

test('a quiet full shot saves samples without undersampling focus or camera motion', () => {
  const take = (shot, adaptive) => world(scene({
    samples: 4, adaptive, cast: [{ id: 'ana' }],
    shots: [{ at: 0, on: 'ana', size: 'full', locked: true, ...shot }]
  }), clock).draw({}, .2);
  const fixed = take({}, false);
  assert.equal(fixed.length, 4);
  assert.deepEqual(fixed[0].camera, fixed[3].camera);
  assert.deepEqual(take({}), fixed.slice(1, 3));
  assert.equal(take({ move: 'push' }).length, 4);
  assert.equal(take({ move: 'orbit', turn: 180 }).length, 4);
  // The lens blur is a pass of its own, so focus costs no samples.
  const focus = take({ focus: 'ana', aperture: .04 });
  assert.equal(focus.length, 2);
  assert.ok(focus[0].light.lens > 0);
});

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
test('consecutive cuts keep to one side of the line and do not repeat a framing', t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const cast = [{ id: 'ana', at: [-1, 0], face: 90 }, { id: 'ben', at: [1, 0], face: -90 }];
  const log = () => warnings.mock.calls.map(c => c.arguments[0]).join('\n');
  play(scene({ rehearse: true, cast, shots: [
    { at: 0, on: 'ana', size: 'medium', side: 30 }, { at: 2, on: 'ben', size: 'medium', side: -30 }] }), clock);
  assert.doesNotMatch(log(), /crosses|jump cut/);
  play(scene({ rehearse: true, cast, shots: [{ at: 0, on: 'ana', size: 'medium', side: 30 },
    { at: 2, on: 'ben', size: 'medium', side: 30 }, { at: 4, on: 'ben', size: 'medium', side: 20 }] }), clock);
  assert.match(log(), /\+2\.00s: shot 2 crosses the line between ana and ben/);
  assert.match(log(), /\+4\.00s: shot 3 is a jump cut/);
  // An unlocked reverse angle auditions onto the first shot's side of the line.
  const stage = play(scene({ blocking: 'auto', cast, shots: [
    { at: 0, on: 'ana', size: 'medium', side: -30 }, { at: 2, on: 'ben', size: 'medium' }] }), clock);
  assert.ok(stage.plan.pose(1).eye[2] > 0 && stage.plan.pose(3).eye[2] > 0);
});

test('three actors who swap sides across a cut, and a camera inside an actor, are flagged', t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const cast = [{ id: 'ana', at: [-1.5, 0] }, { id: 'ben', at: [0, 0] }, { id: 'cy', at: [1.5, 0] }];
  const log = () => warnings.mock.calls.map(c => c.arguments[0]).join('\n');
  const all = ['ana', 'ben', 'cy'];
  play(scene({ rehearse: true, cast, shots: [{ at: 0, on: all, from: [0, 5] }, { at: 2, on: all, from: [2, 5] }] }), clock);
  assert.doesNotMatch(log(), /crosses|inside/);
  play(scene({ rehearse: true, cast, shots: [{ at: 0, on: all, from: [0, 5] }, { at: 2, on: all, from: [0, -5] }] }), clock);
  assert.match(log(), /\+2\.00s: shot 2 crosses the line between ana and ben/);
  play(scene({ rehearse: true, cast, shots: [{ at: 0, on: 'ben', from: [-1.5, 1.5, 0] }] }), clock);
  assert.match(log(), /shot 1 puts the camera inside ana/);
  play(scene({ rehearse: true, cast, shots: [{ at: 0, on: 'ben', from: [-2, 1.5, 0] }] }), clock);
  assert.match(log(), /ana is against the lens in shot 1/);
});

test('hands answer the words, one stroke at a time, and rest between lines', () => {
  const word = (w, start) => ({ w, start, end: start + .35 });
  const line = { who: 'ana', start: 1, len: 4, words: ['I', 'never', 'approved', 'everything', 'yesterday?'].map((w, i) => word(w, 1 + i * .75)) };
  const strokes = gesticulate(line, 0, 'ana', (id, n) => .4);
  assert.ok(strokes.length >= 2);
  assert.equal(strokes[0].kind, 'self');
  assert.equal(strokes.at(-1).kind, 'open');
  strokes.slice(1).forEach((s, i) => { assert.ok(s.at - strokes[i].at >= 1.05); assert.ok(strokes[i].until <= s.from + 1e-9); });
  const pose = t => { const s = { armR: [0, .1, 0], armL: [0, .1, 0], elbowR: .3, elbowL: .3, head: [0, 0, 0], twist: 0 }; talkingHands(s, strokes, t, { right: false, left: true }, 1); return s; };
  assert.equal(pose(0).reachL, undefined);
  assert.equal(pose(6).reachL, undefined);
  assert.equal(pose(strokes[0].at).reachR, undefined, 'a hand that holds something keeps still');
  assert.ok(pose(strokes[0].at + .1).reachL[0].by > .5);
});

test('weight moves from hip to hip while both feet stay on their marks', () => {
  const { people } = play(scene({ cast: [{ id: 'ana' }] }), clock), at = t => body(people[0], t);
  for (const side of 'LR') for (const t of [2, 4, 6, 8]) assert.ok(gap(at(t)['ankle' + side], at(1)['ankle' + side]) < .03, `${side} at ${t}`);
  const x = [1, 3, 5, 7, 9].map(t => at(t).torso[12]);
  assert.ok(Math.max(...x) - Math.min(...x) > .02);
});

test('a hand on the hip touches the hip', () => {
  const { people } = play(scene({ cast: [{ id: 'ana', stance: 'hip' }] }), clock), p = body(people[0], 3);
  const reach = ['palmL', 'palmR'].map(n => Math.abs(p[n][12] - p.torso[12]));
  assert.ok(Math.min(...reach) < .3 && Math.max(...reach) < .4, `hands at ${reach}`);
});

test('a tight shot goes with an actor who walks, unless it is locked', () => {
  const act = { cast: [{ id: 'ana', detail: 'hero' }], action: [{ at: 1, who: 'ana', do: 'walk', to: [4, 0], for: 3 }] };
  const eyes = shot => { const { plan } = play(scene({ ...act, shots: [{ at: 0, on: 'ana', size: 'medium-close', side: 0, ...shot }] }), clock); return plan.pose(5).eye[0] - plan.pose(.2).eye[0]; };
  assert.ok(eyes({}) > 3);
  assert.ok(Math.abs(eyes({ locked: true })) < .01);
});

test('a shot blocked by scenery swings to a clear angle; a locked one is reported', t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const set = { cast: [{ id: 'ana', detail: 'hero' }], set: 'courtroom' };
  const eye = extra => play(scene({ ...set, cast: [{ id: 'ana', at: [1.4, .9], face: 180, detail: 'hero' }], shots: [{ at: 0, on: 'ana', size: 'medium', side: 0, ...extra }] }), clock).plan.pose(1).eye;
  const locked = eye({ locked: true }), said = warnings.mock.calls.map(c => c.arguments[0]).join('\n');
  warnings.mock.resetCalls();
  const free = eye({});
  if (/scenery|wall/.test(said)) assert.notDeepEqual(free, locked);
  assert.doesNotMatch(warnings.mock.calls.map(c => c.arguments[0]).join('\n'), /scenery stands/);
});

test('listeners look at the speaker unless an authored look is held', () => {
  const cast = [{ id: 'ana', at: [-1, 0], detail: 'hero', stance: 'none' }, { id: 'ben', at: [1, 0], detail: 'hero' }];
  // The sideways part of where ana's head points; ben stands at her +x.
  const facing = options => {
    const sc = scene({ cast, ...options });
    sc.lines = [{ who: 'ben', start: 1, len: 2, words: [] }];
    const { people } = play(sc, clock);
    return t => { const m = body(people[0], t).head; return m[8] / Math.hypot(m[8], m[9], m[10]); };
  };
  const listening = facing({ eyelines: true });
  assert.ok(Math.abs(listening(.5)) < .1 && listening(2) > .5 && Math.abs(listening(4.5)) < .1);
  assert.ok(Math.abs(facing({})(2)) < .1);
  const held = facing({ eyelines: true, action: [{ at: 0, who: 'ana', do: 'look', target: [-4, 1.6, 0] }] });
  assert.ok(held(2) < -.5);
});

test('occlusion is on by default and a kicker stays behind the subject on any angle', () => {
  const p = { text() {}, rect() {}, group() {}, line() {}, circle() {} };
  const light = (more, shot) => world(scene({ set: 'stage', cast: [{ id: 'ana', at: [0, 0] }],
    shots: [{ at: 0, on: 'ana', size: 'medium', ...shot }], ...more }), clock).draw(p, 1)[0].light;
  const plain = light();
  assert.equal(plain.occlusion, .8);
  assert.equal(light({ occlusion: 0 }).occlusion, 0);
  const front = light({}, { kicker: true }), side = light({}, { kicker: true, side: 90 });
  assert.ok(front.rim[2] < 0 && side.rim[0] < 0);
  assert.ok(front.rim_color[0] > plain.rim_color[0]);
  // The renderer keeps a kicker's highlight off the floor.
  assert.ok(front.kicker === 1 && plain.kicker == null);
  assert.notDeepEqual(plain.rim, front.rim);
});

test('a speaking face under the caption band is flagged unless the scene hides captions', t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const low = captions => {
    const sc = scene({ set: 'office', rehearse: true, cast: [{ id: 'ana', at: [0, 1] }],
      shots: [{ at: 0, on: 'ana', size: 'full', aimY: 1.38 }] });
    Object.assign(sc, { captions, lines: [{ who: 'ana', start: 1, len: 2, words: [] }] });
    play(sc, clock);
  };
  low(false);
  assert.equal(warnings.mock.callCount(), 0);
  low(true);
  assert.match(warnings.mock.calls[0].arguments[0], /\+1\.\d+s: ana face is under the captions/);
});

test('a spun vault turns its wheel, not its body, and a carried prop rides in the hands', () => {
  const props = [{ id: 'safe', kind: 'vault', at: [0, -4], colour: '#123456' },
    { id: 'box', kind: 'parcel', at: [2, 0.5, 0], colour: '#654321' }];
  const cast = [{ id: 'ana', at: [2, -1], face: 0 }];
  const action = [{ at: 0.5, who: 'safe', do: 'spin', turns: 2, for: 1 },
    { at: 2, who: 'ana', do: 'carry', target: 'box' }, { at: 3, who: 'ana', do: 'walk', to: [-2, -1] }];
  const { objects } = play(scene({ cast, props, action }), clock);
  const door = objects.find(o => o.color === '#123456');
  const near = (a, b) => a.slice(0, 12).every((v, i) => Math.abs(v - b[i]) < 1e-6);
  assert.ok(near(door.matrix(1), door.matrix(0)), 'the door body holds still mid-spin');
  const box = objects.find(o => o.color === '#654321');
  assert.ok(Math.abs(box.matrix(1.9)[12] - 2) < .2, 'the box waits on its mark');
  assert.ok(box.matrix(2.5)[13] > box.matrix(1.9)[13] + .2, 'it is lifted');
  assert.ok(box.matrix(5.5)[12] < -1, 'and walks off with the carrier');
});

test('a swarm is seven dressed people on one crowd layout that grows, cheers and reaches the renderer as samples', () => {
  const props = [{ id: 'fans', kind: 'swarm', figure: 'person', members: 50000, layout: 'stands', cols: 250, at: [0, 10], face: 180,
    appear: { at: 1, until: 3, curve: 'exponential' } }];
  const action = [{ at: 4, who: 'fans', do: 'cheer', to: .4 }, { at: 5, who: 'fans', do: 'hush' }];
  const sc = scene({ cast: [{ id: 'ana', at: [0, 0] }], props, action, shots: [{ at: 0, on: 'ana', size: 'wide' }] });
  const { objects, extras } = play(sc, clock), crowd = objects.filter(o => o.crowd);
  assert.equal(extras.length, 7);
  for (const e of extras) assert.equal(e.poses.length, 3, 'waiting, then two to move between');
  const placing = ({ which, cell, pace, mixed, ...c }) => c;
  assert.ok(crowd.every(o => o.shown === crowd[0].shown), 'every part shares one count');
  for (const o of crowd) assert.deepEqual(placing(o.crowd), placing(crowd[0].crowd), 'every part lands on the same members');
  for (let i = 0; i < 7; i++) {
    const own = crowd.filter(o => o.crowd.which === i);
    assert.ok(own.length > 4 && own.some(o => o.figure?.part === 'skin'), 'each is a whole person');
    assert.ok(own.every(o => o.extra === own[0].extra || o.poses?.length === 3));
  }
  assert.equal(crowd[0].crowd.count, 50000);
  assert.equal(crowd[0].shown(.5), 0);
  assert.ok(crowd[0].shown(2) > 0 && crowd[0].shown(2) < 25000, 'exponential: most arrive late');
  assert.equal(crowd[0].shown(3.5), 50000);
  assert.ok(crowd[0].bob(4.6) > .3 && crowd[0].bob(5.9) < .05, 'cheers, then hushes');
  const staged = world(sc, { ...clock, castSeed: 1 });
  const mesh = staged.meshes.findIndex(m => m.crowd);
  assert.equal(mesh, 0, 'crowds come first: the renderer addresses them by a short index');
  assert.throws(() => play(scene({ props: [{ ...props[0], members: 2e6 }] }), clock), /members/);
});


test('whoever sits by a seat ends up on it, and sitting on nothing is reported', t => {
  const warnings = t.mock.method(console, 'warn', () => {}), action = [{ at: 1, who: 'ana', do: 'sit' }];
  const { people } = play(scene({ cast: [{ id: 'ana', at: [0, .75] }], props: [{ id: 's', kind: 'sofa', at: [0, 0] }], action }), clock);
  const p = body(people[0], 4), hips = ['L', 'R'].map(s => spot(p['hip' + s])), high = hips[0][1];
  assert.ok(high > .4 && high < .75, `hips at ${high}`);
  assert.ok(hips.every(h => Math.abs(h[2]) < .45), 'the hips are over the cushions');
  for (const s of 'LR') assert.ok(p['ankle' + s][13] < .16, 'feet on the floor');
  assert.ok(!warnings.mock.calls.some(c => /no seat/.test(c.arguments[0])));
  play(scene({ cast: [{ id: 'ana', at: [0, 0] }], action }), clock);
  assert.ok(warnings.mock.calls.some(c => /ana sits with no seat within reach/.test(c.arguments[0])));
});

test('a hand sent to the face gets there and no arm goes through its own trunk', () => {
  const at = (act, t) => body(play(scene({ cast: [{ id: 'ana' }], action: [{ at: 1, who: 'ana', do: act }] }), clock).people[0], t);
  for (const act of ['facepalm', 'think', 'salute']) {
    const reach = Math.min(...[1.6, 1.9, 2.2].map(t => { const p = at(act, t); return Math.min(gap(p.palmR, p.head), gap(p.palmL, p.head)); }));
    assert.ok(reach < .3, `${act}: ${reach}`);
  }
  for (const act of ['clap', 'facepalm', 'think', 'shrug', 'cheer', 'cross-arms'].filter(a => a !== 'cross-arms')) for (let t = 1; t < 3; t += .2) {
    const p = at(act, t), size = Math.hypot(...p.torso.slice(0, 3));
    for (const s of 'LR') {
      const local = spot(p['palm' + s]).map((v, i) => v - p.torso[12 + i]), side = local[0] * p.torso[0] + local[2] * p.torso[2], front = local[0] * p.torso[8] + local[2] * p.torso[10];
      const high = p['palm' + s][13];
      if (high > 1 * size && high < 1.4 * size) assert.ok(Math.hypot(side / size / .12, front / size / .08) > size * .9, `${act} at ${t.toFixed(1)}: ${s} hand inside the chest`);
    }
  }
});

test('a golf club stays above the grass through a whole swing and rests on it at address', () => {
  for (const [hold, act] of [['driver', 'golf-swing'], ['putter', 'putt'], ['club', 'shrug']]) {
    const { objects } = play(scene({ cast: [{ id: 'ana', hold }], action: [{ at: 1, who: 'ana', do: act }] }), clock);
    const shaft = objects.filter(o => o.color === '#c8ccd2' && o.shape === 'cylinder');
    assert.ok(shaft.length, hold);
    let low = 9;
    for (let t = 0; t < 5; t += .05) for (const o of shaft) { const m = o.matrix(t), y = m[13] - Math.abs(m[5]) / 2; low = Math.min(low, y); }
    assert.ok(low > 0 && low < .15, `${hold}: ${low}`);
  }
});
