// Four-legged animals: one lofted body, a neck and head that look about, and four legs with real joints.
import { loft } from './solids.mjs';
import { shade } from './native-cast.mjs';

const { sin, max, sign, PI } = Math;
// Sections are [x, y, z, half width, half depth], in metres, from the rump forward or down from the joint.
export const SPECIES = {
  dog: { colour: '#b58a58', at: .56, muzzle: '#1d1815', belly: 1.25, ears: 'drop', tail: 'plume',
    body: [[0, .02, -.44, .075, .09], [0, .015, -.35, .118, .14], [0, .005, -.2, .118, .135], [0, -.02, 0, .135, .165], [0, -.035, .2, .148, .195], [0, 0, .36, .122, .175], [0, .05, .45, .085, .115]],
    neck: { from: [0, .09, .37], loft: [[0, -.05, -.05, .095, .13], [0, .07, .04, .078, .095], [0, .19, .1, .07, .08]] },
    skull: [[0, .2, .05, .062, .07], [0, .235, .12, .08, .082], [0, .225, .2, .072, .072], [0, .19, .27, .046, .048], [0, .178, .36, .038, .038], [0, .175, .4, .032, .032]], jaw: [[0, .15, .2, .04, .022], [0, .135, .3, .028, .016], [0, .14, .37, .022, .012]],
    eye: [.052, .245, .222, .0155], nose: [0, .19, .43, .021], legs: 1, low: .06 },
  gnu: { colour: '#5d544c', at: .6, muzzle: '#1c1816', belly: .9, ears: 'leaf', tail: 'tuft', horns: true, hoof: '#1b1714', mane: '#1f1a17',
    body: [[0, .02, -.43, .08, .11], [0, .025, -.34, .13, .165], [0, .005, -.18, .14, .175], [0, -.005, .02, .155, .2], [0, .02, .2, .155, .235], [0, .05, .33, .118, .2], [0, .09, .42, .08, .13]],
    neck: { from: [0, .13, .34], loft: [[0, -.06, -.05, .085, .17], [0, .04, .06, .068, .12], [0, .12, .14, .062, .085]] },
    skull: [[0, .16, .1, .058, .06], [0, .185, .17, .068, .072], [0, .15, .25, .058, .06], [0, .08, .33, .046, .048], [0, .015, .4, .05, .046], [0, -.01, .425, .046, .038]], jaw: [[0, .1, .2, .04, .03], [0, .03, .29, .034, .022], [0, -.02, .37, .034, .018]],
    eye: [.06, .175, .225, .015], nose: null, legs: .92 },
};
SPECIES.cow = { ...SPECIES.gnu, colour: '#e9e4da', patch: '#2b2421', muzzle: '#d3a596', mane: null, horns: false, belly: 1, hoof: '#4a3f36', low: .02 };
SPECIES.cat = { ...SPECIES.dog, colour: '#8a7a6a', ears: 'point', tail: 'whip', muzzle: '#b0736a', low: .1,
  body: [[0, .01, -.4, .07, .08], [0, .01, -.3, .1, .115], [0, 0, -.12, .105, .115], [0, -.01, .08, .11, .12], [0, 0, .25, .105, .125], [0, .03, .36, .085, .1]],
  skull: [[0, .2, .05, .058, .06], [0, .235, .11, .082, .078], [0, .225, .18, .072, .064], [0, .2, .225, .045, .04], [0, .195, .25, .03, .028]], jaw: [[0, .165, .16, .035, .018], [0, .165, .23, .024, .013]], eye: [.045, .238, .218, .018], nose: [0, .21, .278, .011] };

// Short-necked animals carry the same head lower.
function lower(spec) {
  const d = spec.low; delete spec.low;
  const drop = (rows, k) => rows.map(([x, y, z, ...r]) => [x, y - d * k, z, ...r]);
  Object.assign(spec, { skull: drop(spec.skull, 1), jaw: drop(spec.jaw, 1), eye: drop([spec.eye], 1)[0], nose: spec.nose && drop([spec.nose], 1)[0],
    neck: { ...spec.neck, loft: spec.neck.loft.map(([x, y, z, ...r], i) => [x, y - d * i / 2, z, ...r]) } });
}

export function quadruped(b, root, k, pose, M, look, paw) {
  const { node, part } = b, spec = SPECIES[k.species || (k.horns ? 'gnu' : 'dog')];
  if (spec?.low) lower(spec);
  if (!spec) throw Error(`${k.id}: unknown species "${k.species}"; use ${Object.keys(SPECIES).join(', ')}`);
  const coat = k.colour, dark = shade(coat, .62), light = shade(coat, spec.belly);
  const fur = (n, colour, sections, o, material = 'fur') => part(n, 'loft', material, colour, undefined, undefined, undefined, 0, { sections, ...o });
  const trunk = t => { const p = pose(t), load = p.support || 0; return M([.022 * load, spec.at + p.bob - p.crouch + (p.breath || 0), -.022], [p.lean, p.twist, p.sway - .035 * load]); };
  const body = node(root, trunk);
  fur(body, coat, spec.body, { around: 24, steps: 4 });
  if (spec.belly !== 1) fur(body, light, spec.body.slice(1, -1).map(([x, y, z, w, h]) => [x, y - h * .3, z, w * .8, h * .74]), { around: 18 });
  if (spec.patch) for (const [x, y, z, r] of [[.09, .08, -.2, .1], [-.1, .06, .1, .12], [.1, .05, .22, .09], [-.09, .08, -.3, .08]]) part(body, 'sphere', 'fur', spec.patch, [x, y, z], [r * .55, r * .9, r * 1.15]);
  const neck = node(body, t => { const [yaw, pitch, roll] = pose(t).head; return M(spec.neck.from, look([yaw * .4, pitch * .4, roll * .4])); });
  fur(neck, coat, spec.neck.loft, { around: 20 });
  // The head turns further than the neck under it.
  const pivot = [0, spec.skull[0][1] - .02, spec.skull[0][2]];
  const joint = node(neck, t => { const [yaw, pitch, roll] = pose(t).head; return M(pivot, look([yaw * .6, pitch * .6, roll * .6])); });
  const head = node(joint, M(pivot.map(v => -v)));
  fur(head, coat, spec.skull, { around: 20, steps: 4 });
  if (!spec.nose) fur(head, spec.muzzle, spec.skull.slice(-3).map(([x, y, z, w, h]) => [x, y - .002, z + .006, w * 1.03, h * 1.03]), { around: 18 }, 'matte');
  else { const [x, y, z, r] = spec.nose; part(head, 'sphere', 'wet', spec.muzzle, [x, y, z], [r, r * .78, r * .7]); fur(head, light, spec.skull.slice(-3).map(([a, c, d, w, h]) => [a, c - .006, d + .002, w * .98, h * .94]), { around: 16 }); }
  const jawAt = spec.jaw[0], jaw = node(head, t => M([0, jawAt[1], jawAt[2]], [.42 * pose(t).mouth, 0, 0]));
  fur(jaw, spec.nose ? light : shade(spec.muzzle, 1.1), spec.jaw.map(([x, y, z, w, h]) => [x, y - jawAt[1], z - jawAt[2], w, h]), { around: 14 });
  const [ex, ey, ez, er] = spec.eye;
  for (const side of [1, -1]) {
    const socket = node(head, M([side * ex, ey, ez], [-.1, side * (spec.nose ? .62 : 1.0), 0]));
    part(socket, 'sphere', 'matte', '#0f0c0a', [0, 0, -er * .16], [er * 1.22, er * 1.06, er * .8]);
    const ball = node(socket, t => { const p = pose(t); return M(undefined, [-p.pupil[1] * .25, p.pupil[0] * .35, 0]); });
    part(ball, 'sphere', 'wet', spec.ears === 'point' ? '#8f9a3a' : '#3a2413', [0, 0, 0], [er, er, er]);
    part(ball, 'sphere', 'wet', '#050404', [0, 0, er * .62], [er * (spec.ears === 'point' ? .24 : .52), er * .55, er * .42]);
    // Lids turn over a fixed eyeball.
    for (const way of [-1, 1]) { const lid = node(socket, t => M(undefined, [way * (PI / 2 + (way < 0 ? .5 : .75) * (1 - pose(t).blink)), 0, 0])); part(lid, 'lathe', 'fur', dark, [0, 0, 0], [er * 1.14, er * 1.16, er * 1.14], [PI / 2, 0, 0], 0, 'eyelid'); }
    const ear = node(head, t => M([side * spec.skull[1][3] * .8, spec.skull[1][1] + spec.skull[1][4] * .55, spec.skull[1][2] - .015], [0, 0, side * (.05 * sin(t * 1.3 + side) + .1 * (pose(t).surprise || 0))]));
    if (spec.ears === 'drop') fur(ear, dark, [[0, .01, 0, .018, .03], [side * .035, -.02, 0, .013, .04], [side * .046, -.08, .008, .011, .042], [side * .042, -.13, .014, .008, .024]], { around: 12 });
    if (spec.ears === 'leaf') fur(ear, coat, [[0, 0, 0, .012, .014], [side * .05, .004, -.01, .02, .026], [side * .1, -.012, -.02, .014, .02], [side * .135, -.03, -.026, .005, .007]], { around: 12 });
    if (spec.ears === 'point') fur(ear, coat, [[0, -.02, 0, .034, .016], [side * .008, .03, .002, .023, .011], [side * .014, .075, .004, .006, .004]], { around: 12 });
    // Horns sweep out and down from the boss, then hook up.
    if (k.horns ?? spec.horns) fur(head, '#4a4238', [[side * .015, .245, .14, .032, .032], [side * .085, .25, .14, .029, .029], [side * .16, .225, .15, .023, .023], [side * .2, .255, .16, .016, .016], [side * .185, .33, .165, .009, .009], [side * .15, .385, .16, .003, .003]], { around: 14, steps: 4 }, 'enamel');
    for (const end of [1, -1]) paw(b, root, trunk, pose, { ...k, hoof: spec.hoof, legs: k.legs || (spec.hoof ? shade(coat, spec.patch ? 1 : .72) : coat), slim: spec.legs }, side, end);
  }
  if (spec.mane) {
    for (let i = 0; i < 11; i++) { const u = i / 10, z = -.02 + u * .15, y = .15 + u * .11; part(neck, 'shell', 'fur', spec.mane, [(i % 2 - .5) * .008, y - .02, z - .05], undefined, [-.7 + u * .5, 0, (i % 2 - .5) * .3], 0, { w: .016, h: .13 - .03 * u, d: .07, r: .007, top: [.4, .6] }); }
    for (let i = 0; i < 6; i++) part(neck, 'shell', 'fur', spec.mane, [(i % 2 - .5) * .016, -.05 + i * .024, .1 + i * .02], undefined, [.3, 0, 0], 0, { w: .02, h: .13, d: .05, r: .009, bottom: [.4, .5] });
  }
  const wag = t => .16 * sin(t * (spec.tail === 'plume' ? 7 : 2.3) + (k.id || '').length) + .42 * (pose(t).support || 0);
  const tail = node(body, t => M([0, .06, -.47], [spec.tail === 'plume' ? .5 + (pose(t).follow || 0) : -.05 + (pose(t).follow || 0), wag(t) * (spec.tail === 'plume' ? 1.4 : .4), 0]));
  if (spec.tail === 'plume') fur(tail, coat, [[0, 0, .03, .03, .03], [0, .05, -.1, .032, .04], [0, .13, -.2, .03, .045], [0, .23, -.25, .012, .02]], { around: 12 });
  if (spec.tail === 'whip') fur(tail, coat, [[0, 0, .03, .022, .022], [0, .03, -.14, .02, .02], [0, .14, -.26, .019, .019], [0, .3, -.27, .016, .016], [0, .36, -.22, .012, .012]], { around: 10 });
  if (spec.tail === 'tuft') { fur(tail, coat, [[0, .02, .03, .022, .022], [0, -.03, -.05, .015, .015], [0, -.2, -.075, .011, .011]], { around: 10 }); fur(tail, spec.mane || dark, [[0, -.18, -.074, .012, .012], [0, -.28, -.08, .026, .026], [0, -.4, -.08, .006, .006]], { around: 10 }); }
}
