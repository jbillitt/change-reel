// Machines: a humanoid on the same skeleton as the people, and a small service droid.
import { shade } from './native-cast.mjs';
import { RIG } from './people.mjs';

const { sin, PI, max } = Math;
export const FRAME = { shoulder: [.215, .47, 0], hip: .105, head: [0, .612, .012], chin: [0, -.05, .1], top: .2 };

export function humanoid(b, k, sk, pose, M) {
  const { node, part } = b, paint = k.outfit, dark = '#23272d', steel = '#9aa2ac', light = k.eyeColour || '#8fe8ff', trim = shade(paint, .62);
  const s = (n, colour, material, at, o, rot, glow) => part(n, 'shell', material, colour, at, undefined, rot, glow, o);
  const bolt = (n, at, r = .009) => part(n, 'cylinder', 'metal', '#c8ced6', at, [r, .006, r], [PI / 2, 0, 0]);
  const { hips, torso, head } = sk;
  // Pelvis and waist: a cradle on a flexible column.
  s(hips, dark, 'lacquer', [0, -.01, 0], { w: .25, h: .15, d: .17, r: .05, bottom: [.62, .8] });
  s(hips, paint, 'enamel', [0, .01, .062], { w: .17, h: .11, d: .07, r: .03, bottom: [.55, .9] });
  for (let i = 0; i < 4; i++) part(hips, 'torus', 'matte', '#1b1e23', [0, .085 + i * .026, 0], [.088 - i * .003, .1, .07], undefined);
  // The chest is one shell with a seam, a recessed panel and side vents.
  s(torso, paint, 'enamel', [0, .345, 0], { w: .37, h: .33, d: .235, r: .085, bottom: [.72, .8], top: [1, .84], belly: .03 });
  s(torso, dark, 'lacquer', [0, .185, .002], { w: .262, h: .035, d: .19, r: .015 });
  s(torso, trim, 'enamel', [0, .372, .104], { w: .2, h: .13, d: .03, r: .014, bottom: [.86, 1] });
  s(torso, '#0d1014', 'lacquer', [0, .372, .114], { w: .176, h: .104, d: .02, r: .009, bottom: [.86, 1] });
  for (let i = 0; i < 3; i++) part(torso, 'sphere', 'enamel', ['#ff5a4f', '#ffd24a', '#5ae08a'][i], [-.05 + i * .05, .398, .124], [.009, .009, .005], undefined, t => .35 + 2 * ((t * .9 + i * .31) % 1 > .55));
  for (let i = 0; i < 4; i++) s(torso, light, 'matte', [-.054 + i * .036, .345, .1235], { w: .024, h: .006, d: .004, r: .002 }, undefined, t => .25 + .9 * max(0, sin(t * 3 + i * 1.7)));
  for (const x of [-1, 1]) {
    for (let i = 0; i < 4; i++) s(torso, '#12151a', 'matte', [x * .163, .3 + i * .03, .03], { w: .03, h: .01, d: .1, r: .004 }, [0, 0, x * -.12]);
    bolt(torso, [x * .125, .463, .096]); bolt(torso, [x * .1, .245, .1]);
  }
  s(torso, dark, 'matte', [0, .35, -.125], { w: .22, h: .24, d: .06, r: .025 });
  // Neck, then a head with a curved dark visor over two moving eyes.
  part(torso, 'cylinder', 'metal', steel, [0, .545, .004], [.036, .1, .036]);
  for (let i = 0; i < 3; i++) part(torso, 'torus', 'matte', '#1b1e23', [0, .52 + i * .022, .004], [.052, .06, .052]);
  s(head, paint, 'enamel', [0, .075, .012], { w: .19, h: .235, d: .215, r: .085, bottom: [.74, .8], belly: .02 });
  s(head, '#07090c', 'lacquer', [0, .085, .068], { w: .172, h: .14, d: .125, r: .055, bottom: [.86, .96] });
  s(head, trim, 'enamel', [0, .172, -.012], { w: .05, h: .055, d: .19, r: .02 });
  for (const x of [-1, 1]) {
    part(head, 'cylinder', 'metal', steel, [x * .098, .075, .005], [.033, .022, .033], [0, 0, PI / 2]);
    part(head, 'torus', 'lacquer', dark, [x * .107, .075, .005], [.034, .03, .034], [0, 0, PI / 2]);
    const eye = node(head, t => { const p = pose(t); return M([x * .036 + p.pupil[0] * .012, .098 + p.pupil[1] * .008 + .006 * (p.surprise || 0) - (x > 0 ? 0 : .006) * (p.doubt || 0), .1315], [0, 0, x * -.16 * (p.doubt || 0)], [1, max(.08, (1 - p.blink) * (1 + .35 * (p.surprise || 0) - .4 * (p.doubt || 0))), 1]); });
    s(eye, light, 'matte', [0, 0, 0], { w: .031, h: .036, d: .005, r: .0024 }, undefined, 2.4);
  }
  // It speaks with a bar of light that widens with the voice.
  const mouth = node(head, t => M([0, .045, .1295], undefined, [.45 + .75 * pose(t).mouth, .4 + 2.3 * pose(t).mouth, 1]));
  s(mouth, light, 'matte', [0, 0, 0], { w: .05, h: .006, d: .004, r: .002 }, undefined, 1.7);
  part(head, 'cylinder', 'metal', steel, [.075, .215, -.04], [.004, .08, .004]);
  part(head, 'sphere', 'enamel', '#ff5a4f', [.075, .258, -.04], [.008, .008, .008], undefined, t => .5 + 2 * ((t * .7) % 1 < .12));

  for (const { side, shoulder, elbow, palm, hip, knee, ankle } of sk.sides) {
    const A = RIG.arm, T = RIG.thigh, S = RIG.shin;
    part(shoulder, 'sphere', 'lacquer', dark, [0, 0, 0], [.058, .058, .058]);
    s(shoulder, paint, 'enamel', [side * .018, .012, 0], { w: .125, h: .125, d: .14, r: .055, bottom: [.95, .95] });
    s(shoulder, steel, 'metal', [0, -.135, 0], { w: .046, h: .19, d: .052, r: .02 });
    s(shoulder, paint, 'enamel', [side * .012, -.15, 0], { w: .07, h: .125, d: .086, r: .03, bottom: [.86, .86] });
    part(elbow, 'cylinder', 'lacquer', dark, [0, 0, 0], [.04, .076, .04], [0, 0, PI / 2]);
    part(elbow, 'cylinder', 'metal', steel, [0, 0, 0], [.022, .084, .022], [0, 0, PI / 2]);
    s(elbow, paint, 'enamel', [0, -.142, .002], { w: .083, h: .185, d: .094, r: .036, bottom: [.68, .68], top: [.94, .94], belly: .05 });
    s(elbow, trim, 'enamel', [side * .037, -.13, .002], { w: .014, h: .11, d: .04, r: .006, bottom: [1, .7] });
    part(elbow, 'cylinder', 'metal', steel, [0, -A + .02, 0], [.023, .05, .023]);
    // A hand of four jointed digits.
    s(palm, dark, 'lacquer', [0, -.045, 0], { w: .034, h: .08, d: .078, r: .014 });
    s(palm, paint, 'enamel', [side * .014, -.045, 0], { w: .016, h: .064, d: .064, r: .007 });
    const curls = t => sk.hands(pose(t))[side > 0 ? 0 : 1];
    for (let f = 0; f < 4; f++) {
      const thumb = f === 3, base = thumb ? M([side * -.006, -.032, .044], [.9, 0, 0]) : M([0, -.086, .028 - f * .028]);
      let parent = node(palm, base);
      for (let j = 0; j < (thumb ? 2 : 3); j++) {
        const [l, r] = [[.034, .0098], [.028, .0088], [.022, .0078]][j];
        parent = node(parent, t => { const c = curls(t), a = thumb ? c[2] * .55 : (f ? c[0] : c[1]) * [.85, 1.05, .7][j]; return M(j ? [0, -[.034, .028][j - 1], 0] : undefined, [0, 0, -side * a]); });
        part(parent, 'sphere', 'metal', steel, [0, 0, 0], [r, r, r]);
        s(parent, dark, 'lacquer', [0, -l / 2, 0], { w: r * 2.1, h: l * .92, d: r * 2.2, r: r * .8, n: 3 });
      }
    }
    part(hip, 'sphere', 'lacquer', dark, [0, 0, 0], [.07, .07, .07]);
    part(hip, 'cylinder', 'metal', steel, [side * .062, 0, 0], [.04, .02, .04], [0, 0, PI / 2]);
    s(hip, steel, 'metal', [0, -T / 2, -.01], { w: .055, h: T * .86, d: .06, r: .024 });
    s(hip, paint, 'enamel', [side * .004, -.2, .008], { w: .128, h: .28, d: .15, r: .055, bottom: [.76, .74], top: [.96, .96], belly: .03 });
    s(hip, trim, 'enamel', [side * .06, -.2, .008], { w: .018, h: .17, d: .05, r: .008, bottom: [1, .7] });
    part(knee, 'cylinder', 'lacquer', dark, [0, 0, 0], [.052, .098, .052], [0, 0, PI / 2]);
    part(knee, 'cylinder', 'metal', steel, [0, 0, 0], [.03, .108, .03], [0, 0, PI / 2]);
    s(knee, paint, 'enamel', [0, .006, .046], { w: .08, h: .1, d: .038, r: .018, bottom: [.82, 1] });
    s(knee, paint, 'enamel', [0, -.205, .006], { w: .108, h: .27, d: .128, r: .046, bottom: [.62, .6], belly: .08 });
    s(knee, trim, 'enamel', [0, -.19, .066], { w: .036, h: .18, d: .016, r: .007, bottom: [.7, 1] });
    for (const z of [-1, 1]) part(knee, 'cylinder', 'metal', steel, [side * .02 * z, -S + .055, -.034], [.0075, .13, .0075]);
    // Feet: an ankle block, a heel, an arched instep, a separate toe and a rubber sole.
    part(ankle, 'sphere', 'lacquer', dark, [0, 0, 0], [.036, .036, .036]);
    s(ankle, paint, 'enamel', [0, -.028, .038], { w: .092, h: .058, d: .2, r: .026, top: [.74, .56], lean: -.026 });
    s(ankle, dark, 'lacquer', [0, -.024, -.062], { w: .07, h: .056, d: .05, r: .02 });
    s(ankle, paint, 'enamel', [0, -.045, .162], { w: .096, h: .036, d: .078, r: .016, top: [.9, .8] });
    s(ankle, '#15171b', 'matte', [0, -.065, .034], { w: .1, h: .018, d: .238, r: .008 });
    s(ankle, '#15171b', 'matte', [0, -.066, .172], { w: .1, h: .016, d: .07, r: .007 });
  }
}

// A service droid: one round-shouldered shell on two short legs, with camera eyes behind glass. `eyes`, `antennae`
// and `beak` follow the cast kind.
export function droid(b, root, k, pose, M, look, held) {
  const { node, part } = b, paint = k.colour, dark = '#20242a', steel = '#a2aab4', light = k.eyeColour || '#bdf2ff', n = k.eyes || 2;
  const s = (p, colour, material, at, o, rot, glow) => part(p, 'shell', material, colour, at, undefined, rot, glow, o);
  const body = node(root, t => { const p = pose(t), q = 1 + (p.squash - 1) * .5; return M([0, .5 * q + p.bob - p.crouch * .4, 0], [p.lean, p.twist, p.sway], [1 / Math.sqrt(q), q, 1 / Math.sqrt(q)]); });
  s(body, paint, 'enamel', [0, -.04, 0], { w: .5, h: .42, d: .42, r: .17, bottom: [.8, .84], belly: .04 });
  s(body, dark, 'lacquer', [0, -.215, 0], { w: .36, h: .1, d: .3, r: .04 });
  s(body, shade(paint, .62), 'enamel', [0, -.1, .19], { w: .24, h: .16, d: .045, r: .02 });
  for (let i = 0; i < 5; i++) s(body, '#14171b', 'matte', [0, -.15 + i * .024, .213], { w: .17, h: .008, d: .008, r: .003 });
  part(body, 'torus', 'matte', '#1a1d22', [0, .175, 0], [.17, .2, .15]);
  const head = node(body, t => M([0, .2, 0], look(pose(t).head)));
  s(head, paint, 'enamel', [0, .12, 0], { w: .44, h: .25, d: .37, r: .115, top: [.86, .84] });
  s(head, '#07090c', 'lacquer', [0, .115, .085], { w: .38, h: .16, d: .23, r: .07 });
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (n > 2 ? .1 : .15), r = n > 2 ? .034 : .044;
    part(head, 'torus', 'metal', steel, [x, .118, .197], [r * 1.12, .06, r * 1.12], [PI / 2, 0, 0]);
    const eye = node(head, t => { const p = pose(t); return M([x + p.pupil[0] * .014, .118 + p.pupil[1] * .01, .2015], undefined, [1, max(.07, 1 - p.blink), 1]); });
    part(eye, 'sphere', 'matte', light, [0, 0, 0], [r * .62, r * .62, .005], undefined, 1.8);
    part(eye, 'sphere', 'lacquer', '#05070a', [0, 0, .004], [r * .26, r * .26, .004]);
  }
  const mouth = node(head, t => M([0, .056, .2], undefined, [.5 + .8 * pose(t).mouth, .5 + 2.5 * pose(t).mouth, 1]));
  s(mouth, light, 'matte', [0, 0, 0], { w: .07, h: .008, d: .005, r: .002 }, undefined, 1.4);
  for (const x of [-1, 1]) part(head, 'cylinder', 'lacquer', dark, [x * .215, .115, 0], [.05, .04, .05], [0, 0, PI / 2]);
  for (let i = 0; i < (k.antennae ?? 1); i++) {
    const x = (i - ((k.antennae ?? 1) - 1) / 2) * .16 + (k.antennae ? 0 : .13);
    part(head, 'cylinder', 'metal', steel, [x, .29, -.05], [.006, .12, .006], [0, 0, -x * .8]);
    part(head, 'sphere', 'enamel', '#ffb84a', [x * 1.3, .352, -.05], [.014, .014, .014], undefined, t => .5 + 1.6 * max(0, sin(t * 4 + i * 2)));
  }
  for (const side of [1, -1]) {
    const arm = node(body, t => { const p = pose(t), a = side < 0 ? p.armR : p.armL; return M([side * .275, .06, 0], [-a[0], 0, side * a[1] * .8]); });
    const fore = node(arm, t => M([0, -.15, 0], [-(side < 0 ? pose(t).elbowR : pose(t).elbowL) - .15, 0, 0]));
    part(arm, 'sphere', 'lacquer', dark, [0, 0, 0], [.05, .05, .05]);
    s(arm, paint, 'enamel', [0, -.08, 0], { w: .06, h: .12, d: .065, r: .026 });
    part(fore, 'cylinder', 'metal', steel, [0, 0, 0], [.027, .064, .027], [0, 0, PI / 2]);
    s(fore, paint, 'enamel', [0, -.08, 0], { w: .066, h: .13, d: .07, r: .028, bottom: [.8, .8] });
    for (const z of [-1, 1]) s(fore, dark, 'lacquer', [0, -.172, z * .022], { w: .026, h: .066, d: .014, r: .006 }, [z * .22, 0, 0]);
    if (side < 0 && k.hold && k.hold !== 'none') held(b, node(fore, M([0, -.17, 0])), k.hold, k);
    const hip = node(root, t => { const p = pose(t); return M([side * .12, .31 + p.bob - p.crouch * .4, 0], [-(side < 0 ? p.legR : p.legL), 0, 0]); });
    part(hip, 'sphere', 'lacquer', dark, [0, 0, 0], [.055, .055, .055]);
    s(hip, steel, 'metal', [0, -.12, 0], { w: .045, h: .22, d: .05, r: .018 });
    s(hip, paint, 'enamel', [0, -.15, .004], { w: .088, h: .13, d: .1, r: .036, top: [.8, .8] });
    const foot = node(hip, t => M([0, -.255, 0], [side < 0 ? pose(t).legR : pose(t).legL, 0, 0]));
    s(foot, paint, 'enamel', [0, -.004, .04], { w: .13, h: .07, d: .22, r: .03, top: [.76, .6], lean: -.02 });
    s(foot, '#15171b', 'matte', [0, -.043, .04], { w: .14, h: .02, d: .235, r: .009 });
  }
}
