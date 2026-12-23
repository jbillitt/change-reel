// Realistic people: who an actor is, what they wear, and the rig that native/src/people.rs dresses in a body.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { max, min } = Math;
export const bodyHeight = 1.766;
const here = process.env.REEL_PEOPLE || join(dirname(fileURLToPath(import.meta.url)), 'native', 'assets', 'people');
const json = name => JSON.parse(readFileSync(join(here, name), 'utf8'));
const { units, people } = json('people.json');
export const PEOPLE = people, WEAR = json('wear.json');
const UNIT = Object.fromEntries(units.map((u, i) => [u, i]));

// The rig, in metres for a body 1.766 m tall; `stature` scales the whole person.
export const RIG = { hips: .945, arm: .275, thigh: .433, shin: .437, ankle: .075 };

// Expression channels of a pose as weights of the face's own muscles.
export function expression(p) {
  // At rest a living face is not slack: a trace of a smile, brows a little up in the middle.
  const w = {}, add = (n, v) => { if (v > .004) w[n] = (w[n] || 0) + v; };
  const both = (n, v) => { add(n.replace('*', 'left'), v); add(n.replace('*', 'right'), v); };
  const { mouth = 0, lips = 0, blink = 0, doubt = 0, surprise = 0, smile = 0, anger = 0, sad = 0 } = p;
  add('mouth-open', .62 * mouth);
  add('mouth-pursing', .75 * max(0, lips) * (.4 + mouth));
  add('mouth-protusion', .3 * max(0, lips));
  add('mouth-part-later', .3 * max(0, -lips) * (.5 + mouth));
  add('mouth-retraction', .35 * max(0, -lips) * (.5 + mouth));
  add('mouth-upward-retraction', .16 * mouth);
  both('eyebrows-*-inner-up', .26 * (1 - anger)); add('mouth-corner-puller', .1 * (1 - sad));
  both('eye-*-closure', min(1, blink));
  add('eyebrows-left-up', .8 * doubt); add('eyebrows-right-down', .55 * doubt); both('eye-*-slit', .3 * doubt + .35 * anger + .22 * smile);
  add('mouth-compression', .25 * doubt + .2 * anger);
  both('eyebrows-*-up', .75 * surprise); both('eye-*-opened-up', .65 * surprise * (1 - blink)); add('mouth-open', .1 * surprise);
  add('mouth-corner-puller', .55 * smile);
  both('eyebrows-*-down', .75 * anger); both('nose-*-elevation', .2 * anger);
  both('eyebrows-*-inner-up', .75 * sad); add('mouth-depression', .5 * sad);
  return Object.entries(w).map(([n, v]) => [UNIT[n], +min(1, v).toFixed(3)]);
}

const lum = c => { const [r, g, b] = c.slice(1).match(/../g).map(n => parseInt(n, 16) / 255); return .3 * r + .59 * g + .11 * b; };
const tone = (c, f) => '#' + c.slice(1).match(/../g).map(n => Math.round(min(255, parseInt(n, 16) * f)).toString(16).padStart(2, '0')).join('');

// ---------- casting ----------
const EYES = ['#4a2e1a', '#4d6378', '#5a6648', '#6a4a2a', '#33231a'];
const TONES = { light: ['iris', 'joan', 'ruth', 'nora', 'tom', 'frank', 'walt', 'mei', 'hana', 'jun', 'kenji'], tan: ['priya', 'raj', 'marco'], dark: ['ama', 'zola', 'kofi', 'amos'] };
const HAIR = { dark: ['#17120f', '#1f1612', '#2a1c14'], light: ['#2a1c14', '#4a3020', '#6b4526', '#8f6a3c', '#231a16'], grey: ['#8d8a86', '#a9a6a0', '#6e6a66'] };
export function cast(k, pick, taken = new Set()) {
  if (k.person && !Object.hasOwn(people, k.person)) throw Error(`${k.id}: unknown person "${k.person}"; use ${Object.keys(people).join(', ')}`);
  if (!k.person) {
    const sex = k.sex || (/^[ab]f_/.test(k.voice) ? 'woman' : /^[ab]m_/.test(k.voice) ? 'man' : null);
    if (sex && !['woman', 'man'].includes(sex)) throw Error(`${k.id}: sex must be woman or man`);
    const older = k.age ? k.age >= 50 : [k.hair, k.beard].some(c => c && lum(c) > .5 && Math.abs(parseInt(c.slice(1, 3), 16) - parseInt(c.slice(5, 7), 16)) < 40) || null;
    const shade = k.skin && (lum(k.skin) > .66 ? 'light' : lum(k.skin) > .47 ? 'tan' : 'dark');
    const fits = [n => !['orc', 'visitor'].includes(n), n => !sex || people[n].sex === sex, n => !shade || TONES[shade].includes(n),
      n => older === null ? people[n].age < 66 : (people[n].age >= 50) === older, n => k.age == null || Math.abs(people[n].age - k.age) < 16, n => !taken.has(n)];
    let list = Object.keys(people);
    // Each wish narrows the list only while somebody is left.
    for (const f of fits) { const left = list.filter(f); if (left.length) list = left; }
    k.person = pick(list, 4);
  }
  const who = people[k.person];
  k.sex = who.sex;
  k.stature = who.height / bodyHeight;
  k.weight ??= { round: .85, broad: .35, slim: -.6 }[k.build] ?? 0;
  k.hair ||= pick(who.age > 55 ? HAIR.grey : /african|asian|indian/.test(who.skin) ? HAIR.dark : k.person === 'nora' ? ['#8a3f1c'] : HAIR.light, 3);
  k.eyeColour ||= /african|asian|indian/.test(who.skin) ? pick(['#33231a', '#3d2817'], 7) : pick(EYES, 7);
  return k;
}

// ---------- wardrobe ----------
const STYLES = {
  man: { short: ['quiff', 'crop', 'bowl'], crop: ['crop'], long: ['long'], bun: ['ponytail'], ponytail: ['ponytail'], curly: ['shag'], bob: ['sweep'], slick: ['slick'], wig: ['lob'] },
  woman: { short: ['shag', 'crop'], crop: ['crop'], long: ['long'], bun: ['ponytail'], ponytail: ['ponytail'], curly: ['shag'], bob: ['bob', 'lob', 'fringe'], slick: ['slick'], wig: ['lob'] },
};
const USUAL = { man: ['short', 'short', 'crop', 'slick', 'short'], woman: ['long', 'ponytail', 'bob', 'bob', 'short', 'long'] };
const FULL = ['helmet', 'balaclava'];
export const HATS = ['none', 'fedora', 'beanie', 'cap', 'top', 'cowboy', 'wizard', 'crown', 'chef', 'hard-hat', 'headset', 'helmet', 'space', 'balaclava'];
// A hat's garment, the colours of its regions (undefined keeps the painted one) and what they are made of.
const HATTERY = {
  cap: c => ['cap', [c ?? '#7d2a2c', tone(c ?? '#7d2a2c', .5)]], beanie: c => ['beanie', [c ?? '#3f5a6b']],
  cowboy: c => ['cowboy', [c ?? '#6b4c31', tone(c ?? '#6b4c31', .42), undefined], ['garment', 'leather', 'plate']], top: c => ['top', [c ?? '#17171b', '#3a1418'], ['leather', 'garment']],
  wizard: (c, k) => ['wizard', [c ?? k.outfit, tone(c ?? k.outfit, .4), undefined], ['garment', 'leather', 'plate']], chef: c => ['chef', [c ?? '#f1efe8']],
  'hard-hat': c => ['hard-hat', [c ?? '#e0ab1c', '#1c1d20', '#f2f0ea'], ['moulded', 'garment', 'moulded']],
  crown: () => ['crown', [undefined, '#ece6da', '#8c1a26', '#1f4a8c', '#5c1626'], ['plate', 'moulded', 'moulded', 'moulded', 'garment']],
  helmet: () => ['helm', [undefined, undefined, '#101114'], ['plate', 'plate', 'garment']], headset: () => ['headset', ['#1d1f23', '#121316', '#3a3e46'], ['moulded', 'garment', 'moulded']],
};

export function outfit(k, pick) {
  const c = k.outfit, legs = k.trousers, w = k.sex === 'woman', out = [];
  const put = (name, colour, o = {}) => out.push({ name, colour: colour && [].concat(colour), ...o });
  const white = '#ebe8e2', pale = tone(c, 1.9), tie = k.tie || tone(c, .62);
  const jeans = () => put('stripes', [null, k.legsAuthored ? legs : undefined]);
  const trousers = () => k.jeans ? jeans() : put('trousers', legs);
  const metal = k.outfitMaterial === 'metal';
  if (k.shorts) { put('polo', [c, tone(c, .8), tone(c, .8), white, white], { puff: .008 }); put('shorts', k.shorts, { puff: -.004 }); put('socks', k.socks, { puff: .01 }); }
  else if (k.robe) { put('robe', [c, tone(c, .55)], { puff: .02 }); put('sweater', tone(c, .6), { puff: .001 }); put('trousers', '#2a2826', { puff: -.006 }); }
  else if (k.coat) { put('robe', [c, tone(c, .7)], { puff: .016 }); put('shirt', [white, legs], { puff: -.004 }); }
  else if (k.hat === 'space') { put('sweater', c, { puff: .022 }); put('trousers', c, { puff: .018 }); put('gloves', '#d8dade', { puff: .006 }); }
  else if (metal) { put('sweater', '#4c5158', { material: 'plate' }); put('trousers', '#33363b'); put('gloves', '#4c5158', { puff: .002, material: 'plate' }); }
  else if (k.costume === 'overalls') put('overalls', [legs, c, '#c8b070', '#c8b070', '#c8b070', '#c8b070']);
  else if (k.costume === 'suit' || k.costume === 'blazer' || (k.tie && k.costume === 'shirt')) {
    const cut = k.outfitMaterial === 'lacquer' ? 'field' : pick(w ? ['skirtsuit', 'trousersuit'] : k.tie ? ['suit', 'slim'] : ['suit', 'slim', 'double'], 21), low = k.legsAuthored ? legs : c;
    const horn = '#1c1917'; // buttons; every region is named, since the last colour given runs on
    if (cut === 'suit') put('suit', [c, low, tie, white, tie, horn]);
    if (cut === 'slim') put('slim', [c, low, white, tie, white, white, horn]);
    if (cut === 'double') put('double', [low, c, white, tie, white, white, white, horn]);
    if (cut === 'skirtsuit') put('skirtsuit', [c, '#c9a24a', low, white, horn, horn, white]);
    if (cut === 'trousersuit') put('trousersuit', [c, low, white, k.tie || white, white, white, horn]);
    if (cut === 'field') put('field', [c, k.legsAuthored ? legs : undefined, '#d8d4cc', tone(c, .8)], { material: 'leather' });
  } else if (k.costume === 'dinner') put('dinner', [c, c, white, tie, tie, tie, '#1c1917', '#1c1917']);
  else if (k.costume === 'field') put('field', [c, k.legsAuthored ? legs : undefined, pick(['#d8d2c4', '#6b3f38', '#5a6674'], 22), tone(c, .82)]);
  else if (k.costume === 'pullover') { put('sweater', c, { puff: .009 }); trousers(); }
  else if (k.costume === 'polo') { put('polo', [c, tone(c, .8), tone(c, .8), white, white], { puff: .006 }); trousers(); }
  else if (k.costume === 'tee') { trousers(); put('tee', c, { hem: .11, puff: .006 }); }
  else if (k.costume === 'dress') put('dress', c);
  else if (w && !k.jeans && pick([0, 1], 23)) { put('blouse', [c, null], { puff: .003 }); trousers(); }
  else put('shirt', [c, legs]);
  const shoes = k.shoesStyle || (k.shorts || k.hat === 'cap' ? 'trainers' : k.hat === 'space' || k.hat === 'hard-hat' || metal || k.hat === 'cowboy' || k.robe ? 'boots' : w && ['blazer', 'suit', 'dress'].includes(k.costume) ? 'flats' :
    ['blazer', 'suit', 'dinner'].includes(k.costume) || k.tie ? pick(['lace-ups', 'derbies'], 24) : pick(['brogues', 'derbies', 'trainers', 'boots'], 24));
  put(shoes, k.shoesAuthored || !['brogues', 'trainers'].includes(shoes) ? k.shoes : undefined, metal ? { material: 'plate' } : { material: 'leather', hem: k.shorts || k.costume === 'dress' ? 0 : -.016 });
  if (k.gloves && !metal && k.hat !== 'space') put('gloves', k.gloves, { puff: .002 });

  put('teeth', '#aaa399'); put('tongue');
  if (HATTERY[k.hat]) { const [name, colours, materials] = HATTERY[k.hat](k.hatColour, k); put(name, colours, { materials }); }
  if (k.hat === 'helmet') return out;
  put('lashes', '#17110e');
  put('brow_' + pick(w ? [2, 5, 10] : [1, 3, 12], 25), k.brows || tone(k.hair, .75));
  k.hairStyle ||= pick(USUAL[k.sex], 5);
  const covered = k.hat && !['none', 'headset', 'space'].includes(k.hat), table = STYLES[k.sex];
  const dark = /african/.test(people[k.person].skin);
  let style = k.hairStyle;
  if (style !== 'bald' && !Object.hasOwn(table, style)) throw Error(`${k.id}: unknown hairStyle "${style}"; use bald, ${Object.keys(table).join(', ')}`);
  // Coils grow close or full; the straight cuts would sit on the wrong head.
  let hair = style === 'bald' ? null : dark && !['long', 'ponytail', 'bun', 'wig'].includes(style) ? (w || style === 'curly' ? 'afro' : 'slick') : pick(table[style], 26);
  if (covered && hair === 'bob') hair = 'lob';
  if (covered && hair && !['long', 'ponytail', 'lob', 'bob'].includes(hair)) hair = 'slick';
  if (FULL.includes(k.hat)) hair = null;
  if (hair) { put(hair, k.hair, WEAR[k.hat]?.under ? { pressed: WEAR[k.hat].under } : {}); k.scalp = k.hair; }
  if (k.hat === 'balaclava') put('hood', k.hatColour || '#17171b', { puff: .007 });
  if (k.accessories?.includes('mask')) put('mask', k.maskColour || '#141418', { puff: .006 });
  if (k.hat === 'fedora') put('fedora', k.hatColour || '#4a423a', { puff: .004 });
  if (k.beard) put({ short: 'goatee', moustache: 'moustache' }[k.beardLength] || 'beard', k.beard);
  if (k.moustache) put('moustache', typeof k.moustache === 'string' ? k.moustache : k.hair);
  if (k.glasses) put('glasses', typeof k.glasses === 'string' ? k.glasses : '#241d1c');
  return out;
}

const linear = c => c.slice(1).match(/../g).map(n => (parseInt(n, 16) / 255) ** 2.2);
const skin = { shape: 'figure', material: 'flesh' };
const cloth = { shape: 'figure', material: 'garment' };
const strands = { shape: 'figure', material: 'strands', cutout: true };

// Adds an actor to the world's cast. `joints(t)` gives the fourteen rig matrices, `hands(t)` the finger curls.
export function embody(b, k, { root, joints, pose, hands }) {
  const facts = people[k.person], who = b.people.length;
  const wear = k.wear || [];
  // The regions of a garment that are drawn: a colour of null leaves one off, such as the shirt over a pair of jeans.
  const tint = (w, r) => Array.isArray(w.colour) ? (r in w.colour ? w.colour[r] : w.colour.at(-1)) : w.colour;
  const drawn = w => Object.keys(WEAR[w.name]?.dye || { 0: 1 }).filter(r => tint(w, r) !== null);
  b.people.push({ person: k.person, like: k.like, weight: k.weight || 0, wear: wear.map(w => Array.isArray(w.colour) && w.colour.includes(null) ? `${w.name}:${drawn(w).join()}` : w.name),
    pose: t => {
      const p = pose(t);
      return { root: root.at(t), joints: joints.map(j => j.at(t)), hands: hands(p), gaze: [p.pupil[0] * .42, -p.pupil[1] * .3], face: expression(p) };
    } });
  const add = (o, part, region, puff = 0, hem = 0, under) => b.objects.push({ color: '#ffffff', glow: 0, ...o, figure: { who, part, region, puff, hem, under }, fixed: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] });
  add({ ...skin, color: k.complexion || '#ffffff', picture: `skins/${facts.skin}`, dye: k.scalp ? [...linear(k.scalp).map(v => v * .8), .88] : undefined }, 'skin');
  add({ shape: 'figure', material: 'eye', color: k.eyeColour || '#4a2e1a' }, 'eyes');
  for (const w of wear) {
    const g = WEAR[w.name];
    if (!g) throw Error(`${k.id}: no garment "${w.name}"`);
    const base = g.kind === 'mouth' ? { shape: 'figure', material: 'enamelled' } : ['hair', 'brow', 'lash', 'beard'].includes(g.kind) ? (w.name === 'afro' ? { ...strands, material: 'coils' } : strands) : { ...cloth, material: w.material || 'garment' };
    for (const r of drawn(w)) {
      const colour = tint(w, r);
      add({ ...base, ...(w.materials && { material: w.materials[r] ?? w.materials.at(-1) }), color: colour || '#ffffff', picture: g.picture, relief: g.relief, dye: [...(g.dye?.[r] || [.5, .5, .5]), colour ? w.dye ?? 1 : 0] }, w.name, +r, w.puff, w.hem, w.pressed);
    }
  }
  return facts;
}
