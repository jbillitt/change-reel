import { gesticulate, talkingHands } from './acting.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './native-world.mjs';
import { play } from './native-play.mjs';
import { dress, wardrobe, PROFILES } from './native-cast.mjs';
import { costumes, performers } from './costumes.mjs';
import { portraits, sculpt } from './portrait.mjs';

const scene = play => ({ id: 'p', vstart: 0, vend: 6, lines: [], world: { play } });
const clock = { duration: 6, fps: 30, direction: 0 };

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
  const shapes = new Set();
  for (const traits of Object.values(portraits)) {
    const { positions, normals } = sculpt({ traits });
    assert.equal(positions.length, normals.length);
    assert.ok(positions.every(Number.isFinite) && normals.every(Number.isFinite));
    shapes.add(JSON.stringify(positions));
  }
  assert.equal(shapes.size, Object.keys(portraits).length);
});

test('adult skull proportions and planted shoes survive a change of detail', () => {
  const take = detail => play(scene({ cast: [{ id: 'ana', detail }],
    action: [{ who: 'ana', do: 'walk', at: 1, to: [0,3], for: 3 }] }), clock).objects;
  const hero = take('hero'), extra = take('extra');
  const head = hero.find(o => o.shape === 'portrait' && !o.profile.feature);
  const { positions } = sculpt(head.profile);
  const m = head.matrix(0);
  const top = Math.max(...positions.filter((_, i) => i % 3 === 1)) * Math.hypot(...m.slice(4,7));
  const ratio = (m[13] + top) / top;
  assert.ok(ratio >= 7.5 && ratio <= 8);
  const eyes = hero.filter(o => o.material === 'sclera');
  for (const eye of eyes) assert.ok(Math.abs((eye.matrix(0)[13] - m[13]) / top - .5) < .02);
  const shoes = (cast,t) => cast.filter(o => o.profile?.costume === 'shoe').map(o => o.matrix(t));
  for (const t of [0,.6,1.9,2.4,4.1]) assert.deepEqual(shoes(extra,t), shoes(hero,t));
});

test('the closest shot budgets detail once, with no swaps when seeking', () => {
  const cast = [{ id: 'ana', at: [0, 0] }];
  const wide = { at: 0, on: 'ana', size: 'extreme-wide' };
  const distant = play(scene({ cast, shots: [wide] }), clock);
  const hero = play(scene({ cast, shots: [wide, { at: 3, on: 'ana', size: 'close' }] }), clock);
  assert.ok(distant.objects.length < hero.objects.length);
  const matrices = t => hero.objects.map(o => o.matrix(t));
  const first = matrices(1);
  matrices(4);
  assert.deepEqual(matrices(1), first);
});

test('performers can swap clothing without losing the fit of their accessories', () => {
  const cast = Object.keys(performers).flatMap(performer => costumes.map(costume =>
    ({ id: `${performer}-${costume}`, performer, costume, detail: 'hero' })));
  const w = world(scene({ cast }), clock);
  for (const mesh of w.meshes) {
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.ok(mesh.positions.every(Number.isFinite) && mesh.normals.every(Number.isFinite));
  }
  assert.throws(() => dress({ id: 'ana', performer: 'missing' }), /Unknown performer/);
});

test('the forearm bends on a fixed length upper arm and a carried card follows the wrist', () => {
  const cast = [{ id: 'ana', hold: 'card', cardColour: '#ab1234', detail: 'hero' }];
  const action = [{ at: 1, who: 'ana', do: 'think' }];
  const { objects } = play(scene({ cast, action }), clock);
  const shoulder = objects.findLast(o => o.profile === 'arm');
  const wrist = objects.findLast(o => o.profile === 'hand');
  const card = objects.find(o => o.color === '#ab1234');
  const angle = t => {
    const a = shoulder.matrix(t), b = wrist.matrix(t);
    const bend = shoulder.bend(t);
    for (let i = 0; i < 3; i++) {
      const elbow = a[12+i] - .29*a[4+i];
      const end = elbow - .29*(a[4+i]*Math.cos(bend) + a[8+i]*Math.sin(bend));
      assert.ok(Math.abs(b[12+i] - end) < 1e-6);
    }
    return Math.abs(bend);
  };
  assert.ok(angle(2) > angle(0) + 1);
  assert.ok(card.matrix(2)[13] > card.matrix(0)[13] + .4);
  assert.ok(card.matrix(2)[14] > 0);
});

test('brows follow emotions but not syllables, head turns or blinks', () => {
  const sc = scene({ cast: [{ id: 'ana', detail: 'hero' }], action: [
    { who: 'ana', at: 1, do: 'talk', for: 1 }, { who: 'ana', at: 2.5, do: 'sleep', for: .5 },
    { who: 'ana', at: 4, do: 'sceptical' }
  ] });
  sc.lines = [{ who: 'ana', start: 1, len: 1, words: [{ w: 'syllables', start: 1, end: 2 }] }];
  const { objects } = play(sc, clock);
  const head = objects.find(o => o.shape === 'portrait' && !o.profile.feature);
  const brows = objects.filter(o => o.profile?.feature === 'brow');
  const local = t => {
    const h = head.matrix(t);
    return brows.map(o => {
      const b = o.matrix(t);
      const project = f => [0,1,2].reduce((sum,i) => sum + h[4+i]*f(i), 0).toFixed(6);
      return [project(i => b[12+i]-h[12+i]), project(i => b[i])];
    });
  };
  for (const t of [1.25,1.43,1.7,2.9]) assert.deepEqual(local(t), local(0));
  assert.notDeepEqual(local(4.5), local(0));
});

test('planted feet keep their world mark and animal gait can be sought out of order', () => {
  const take = kind => play(scene({ cast: [{ id: 'walker', kind, detail: 'hero', at: [0,0] }],
    action: [{ who: 'walker', at: 0, do: 'walk', to: [0,3], for: 3, ease: 'linear' }] }), clock);
  const shoe = take('person').objects.find(o => o.profile?.costume === 'shoe');
  for (const t of [.52,.59,.66]) {
    const m = shoe.matrix(t);
    assert.ok(Math.abs(m[13] - .044) < 1e-5 && Math.abs(m[14] - 1/1.7) < 1e-5);
    assert.ok(Math.abs(m[6]) < 1e-6);
  }
  const { objects } = take('critter');
  const paws = objects.filter(o => o.shape === 'sphere' && Math.abs(o.matrix(0)[13] - .041) < .005);
  assert.equal(paws.length, 4);
  const at = t => paws.map(o => o.matrix(t));
  const stride = at(.59);
  assert.ok(stride.filter(m => m[13] < .05).length === 2);
  at(2.8);
  assert.deepEqual(at(.59), stride);
});

test('a blink rotates the lids without squashing the whites of the eyes', () => {
  const cast = [{ id: 'ana', detail: 'hero' }];
  const action = [{ at: 1, who: 'ana', do: 'sleep' }];
  const { objects } = play(scene({ cast, action }), clock);
  const eye = objects.find(o => o.color === '#f6f3ec');
  const lid = objects.find(o => o.profile === PROFILES.eyelid);
  const height = t => Math.hypot(...eye.matrix(t).slice(4,7));
  assert.ok(Math.abs(height(.3) - height(2)) < 1e-6);
  const opening = t => Math.hypot(...lid.matrix(t).slice(8,11));
  assert.ok(opening(.3) > opening(2));
});

test('eye darts move the iris and cornea together without moving the socket or breaking a lip seal', () => {
  const { objects } = play(scene({ cast: [{ id: 'ana', detail: 'hero' }] }), clock);
  const layer = material => objects.find(o => o.material === material);
  const axis = (material, t, column) => {
    const v = layer(material).matrix(t).slice(column, column + 3);
    return v.map(x => +(x / Math.hypot(...v)).toFixed(6));
  };
  const first = axis('iris', 0, 4);
  assert.notDeepEqual(axis('iris', 2, 4), first);
  assert.deepEqual(axis('sclera', 2, 8), axis('sclera', 0, 8));
  for (const t of [2, .4, 0]) {
    assert.deepEqual(axis('iris', t, 4), axis('cornea', t, 8));
    assert.ok(objects.filter(o => o.jaw).every(o => o.jaw(t) === 0));
  }
  assert.deepEqual(axis('iris', 0, 4), first);
});

test('the town hall official crosses the open doors and stops on the landing', () => {
  const { objects } = play(scene({ set: 'townhall', cast: [{ id: 'official', mark: 'foyer', detail: 'hero' }],
    action: [{ who: 'door', do: 'open', at: 2 }, { who: 'official', do: 'walk', at: 2.6, to: 'steps', for: 2.4 }] }), clock);
  const shoes = objects.filter(o => o.profile?.costume === 'shoe');
  const passage = t => objects.filter(o => o.shape === 'box').map(o => o.matrix(t)).filter(m =>
    Math.abs(m[12]) < .3 + (Math.abs(m[0]) + Math.abs(m[8])) / 2 &&
    m[13] + Math.abs(m[5]) / 2 > .73 && m[13] - Math.abs(m[5]) / 2 < 2.7 &&
    m[14] > -8.35 && m[14] < -5.35);
  assert.equal(shoes.length, 2);
  assert.ok(passage(1).length > 0);
  assert.equal(passage(3.8).length, 0);
  for (const shoe of shoes) {
    assert.ok(shoe.matrix(1)[14] < -7.5);
    assert.ok(Math.abs(shoe.matrix(3.8)[14] + 6.92) < .3);
    assert.equal(shoe.matrix(5.5)[14], -5.35);
    assert.equal(shoe.matrix(5.5)[13], shoe.matrix(1)[13]);
  }
});

test('a speaking gesture preserves the walking leg and foot tracks', () => {
  const take = extra => play(scene({ cast: [{ id: 'ana', detail: 'hero' }],
    action: [{ who: 'ana', do: 'walk', at: 0, to: [0, 3], for: 3 }, ...extra] }), clock).objects;
  const plain = take([]), talking = take([{ who: 'ana', do: 'talk', at: .2, for: 2 }]);
  for (const t of [.5, 1.2, 2]) {
    const legs = objects => objects.filter(o => o.profile === 'leg' || o.profile?.costume === 'shoe')
      .map(o => [o.matrix(t), o.bend?.(t)]);
    assert.deepEqual(legs(talking), legs(plain));
    assert.ok(talking.some(o => o.jaw?.(t) > 0));
  }
});

test('stationary and vertical walks do not cycle the legs; travel stops on the cue', () => {
  const cast = [{ id: 'ana', detail: 'hero' }];
  const action = [
    { at: 0, who: 'ana', do: 'walk', to: [0,0], for: 1 },
    { at: 1, who: 'ana', do: 'walk', by: [0,1,0], for: 1 },
    { at: 2, who: 'ana', do: 'walk', by: [0,2], until: 4, ease: 'linear' }
  ];
  const { objects } = play(scene({ cast, action }), clock);
  const shoes = objects.filter(o => o.profile?.costume === 'shoe');
  assert.equal(shoes.length, 2);
  for (const shoe of shoes) {
    assert.deepEqual(shoe.matrix(.37), shoe.matrix(0));
    const up = shoe.matrix(1.37);
    assert.deepEqual(up.slice(0,13), shoe.matrix(0).slice(0,13));
    assert.equal(up[14], shoe.matrix(0)[14]);
    assert.ok(up[13] > shoe.matrix(0)[13]);
    assert.ok(Math.abs(shoe.matrix(3)[14] - 1) < .33);
    assert.equal(shoe.matrix(4)[14], 2);
    assert.deepEqual(shoe.matrix(4), shoe.matrix(5));
  }
});

test('animal close-ups frame both eyes and rotate paired lids around fixed eyeballs', () => {
  for (const kind of ['gnu', 'critter', 'duck']) {
    const { objects, plan } = play(scene({
      cast: [{ id: 'lead', kind, face: 70, scale: .8 }],
      shots: [{ at: 0, on: 'lead', size: 'close', side: -27 }],
      action: [{ at: 1, who: 'lead', do: 'sleep', until: 2 }]
    }), clock);
    const eyes = objects.filter(o => o.color === '#fbfbf6');
    const lids = objects.filter(o => o.profile === PROFILES.eyelid);
    assert.equal(eyes.length, 2);
    assert.equal(lids.length, 4);
    for (const [i, eye] of eyes.entries()) {
      const [upper, lower] = lids.slice(i*2,i*2+2);
      const gap = t => {
        const a = upper.matrix(t), b = lower.matrix(t);
        return Math.hypot(...[4,5,6].map(j => a[j] + b[j]));
      };
      assert.ok(gap(1.5) < gap(.3) * .1 && gap(2) > gap(1.5) * 5);
      for (const t of [.3,1.5,2]) {
        const m = plan.pose(t).camera, p = eye.matrix(t);
        const project = j => m[j]*p[12] + m[j+4]*p[13] + m[j+8]*p[14] + m[j+12];
        assert.ok(Math.abs(project(0)/project(3)) < .6 && Math.abs(project(1)/project(3)) < .55, kind);
        assert.ok(Math.abs(Math.hypot(...p.slice(4,7)) - Math.hypot(...eye.matrix(0).slice(4,7))) < 1e-6);
      }
    }
  }
});

test('voice levels gate the speaking actor, with rounded, spread and sealed lips on a seek', () => {
  const sc = scene({ cast: [{ id: 'ana', detail: 'hero' }, { id: 'ben', detail: 'hero' }],
    action: [{ who: 'ana', at: 0, do: 'talk', for: 5 }] });
  sc.vstart = 8;
  const levels = Array(200).fill(1).fill(.01, 120, 150);
  const words = ['oo','ee','m','a','a'].map((w,i) => ({ w, start: 9+i*.8, end: 9.6+i*.8 }));
  sc.lines = [{ who: 'ana', start: 9, len: 4, words, levels }];
  const take = () => play(sc, clock).objects.filter(o => o.profile?.feature === 'inside');
  const [speaker, listener] = take();
  const width = t => Math.hypot(...speaker.matrix(t).slice(0,3));
  const first = speaker.matrix(1.28);
  assert.ok(width(1.28) < width(0) && width(2.08) > width(0));
  assert.ok(speaker.jaw(1.28) > .3 && speaker.jaw(4.48) > .6);
  for (const t of [.8,1.7,2.88,3.68,5]) assert.equal(speaker.jaw(t), 0);
  assert.equal(listener.jaw(1.28), 0);
  assert.deepEqual(speaker.matrix(1.28), first);
  delete sc.lines[0].levels;
  assert.ok(take()[0].jaw(3.68) > .6);
});

test('speech keeps both lips joined to the opening, including when seeking back to rest', () => {
  const sc = scene({ samples: 1, cast: [{ id: 'ana', detail: 'hero' }], action: [{ who: 'ana', at: 1, do: 'startled' }] });
  const w = world(sc, clock);
  const jaws = t => w.draw({}, t)[0].jaws;
  const active = jaws(1.4);
  assert.equal(active.length, 3);
  assert.ok(active.every(([, value]) => value === active[0][1] && value > .5));
  assert.ok(jaws(.5).every(([, value]) => value === 0));
  const [upper, inside, lower] = active.map(([i]) => w.meshes[i]);
  const vertices = mesh => {
    const points = new Set();
    for (let i = 0; i < mesh.positions.length; i += 3) points.add(mesh.positions.slice(i, i + 3).join());
    return points;
  };
  const seam = new Set([...vertices(upper), ...vertices(lower)]);
  for (const p of vertices(inside)) assert.ok(seam.has(p));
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
  assert.equal(view.target[0], 0);
  assert.deepEqual(stage.plan.pose(5).eye, view.eye);
});

test('a quiet full shot saves samples without undersampling focus or camera motion', () => {
  const take = (shot, adaptive) => world(scene({
    samples: 4, adaptive, cast: [{ id: 'ana' }],
    shots: [{ at: 0, on: 'ana', size: 'full', ...shot }]
  }), clock).draw({}, .2);
  const fixed = take({}, false);
  assert.equal(fixed.length, 4);
  assert.deepEqual(fixed[0].camera, fixed[3].camera);
  assert.deepEqual(take({}), fixed.slice(1, 3));
  assert.equal(take({ move: 'push' }).length, 4);
  const focus = take({ focus: 'ana' });
  assert.equal(focus.length, 4);
  assert.notDeepEqual(focus[0].camera, focus[3].camera);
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
  assert.deepEqual(pose(0).armL, [0, .1, 0]);
  assert.deepEqual(pose(6).armL, [0, .1, 0]);
  assert.deepEqual(pose(strokes[0].at).armR, [0, .1, 0], 'a hand that holds something keeps still');
  assert.ok(pose(strokes[0].at + .1).armL[0] > .3);
});

test('weight moves from hip to hip while both shoes stay on their marks', () => {
  const { objects } = play(scene({ cast: [{ id: 'ana', detail: 'hero' }] }), clock);
  const shoes = objects.filter(o => o.profile?.costume === 'shoe'), torso = objects.find(o => o.profile?.costume && o.profile.costume !== 'shoe');
  for (const shoe of shoes) for (const t of [2, 4, 6, 8]) shoe.matrix(t).slice(12, 15).forEach((v, k) => assert.ok(Math.abs(v - shoe.matrix(1)[12 + k]) < .002));
  const x = [1, 3, 5, 7, 9].map(t => torso.matrix(t)[12]);
  assert.ok(Math.max(...x) - Math.min(...x) > .02);
});

test('a hand on the hip touches the hip', () => {
  const { objects } = play(scene({ cast: [{ id: 'ana', detail: 'hero', stance: 'hip' }] }), clock);
  const torso = objects.find(o => o.profile?.costume && o.profile.costume !== 'shoe').matrix(3);
  const reach = objects.filter(o => o.shape === 'anatomy' && o.profile === 'hand').map(o => Math.abs(o.matrix(3)[12] - torso[12]));
  assert.equal(reach.length, 2);
  assert.ok(Math.max(...reach) < .3, `hands at ${reach}`);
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
    const head = play(sc, clock).objects.find(o => o.shape === 'portrait' && !o.profile.feature);
    return t => { const m = head.matrix(t); return m[8] / Math.hypot(m[8], m[9], m[10]); };
  };
  const listening = facing({ eyelines: true });
  assert.ok(Math.abs(listening(.5)) < 1e-6 && listening(2) > .5 && Math.abs(listening(4.5)) < 1e-6);
  assert.ok(Math.abs(facing({})(2)) < 1e-6);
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

test('a swarm is one crowd layout (body, head, arms) that grows, cheers and reaches the renderer as samples', () => {
  const props = [{ id: 'fans', kind: 'swarm', figure: 'person', members: 50000, layout: 'stands', cols: 250, at: [0, 10], face: 180,
    appear: { at: 1, until: 3, curve: 'exponential' } }];
  const action = [{ at: 4, who: 'fans', do: 'cheer', to: .4 }, { at: 5, who: 'fans', do: 'hush' }];
  const sc = scene({ cast: [{ id: 'ana', at: [0, 0] }], props, action, shots: [{ at: 0, on: 'ana', size: 'wide' }] });
  const crowd = play(sc, clock).objects.filter(o => o.crowd);
  assert.equal(crowd.length, 4, 'body, head and two arms');
  assert.ok(crowd.every(o => o.crowd === crowd[0].crowd && o.shown === crowd[0].shown), 'every part lands on the same members');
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

