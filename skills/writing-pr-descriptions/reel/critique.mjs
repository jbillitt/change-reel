// The staging critic: reads a reel's plays before anything renders and rejects lazy blocking.
// A play is a scene, not a line-up: people cross the set, turn to each other, and something
// physical happens. Each note names the scene and says what to change.
import { MOVES } from './native-play.mjs';

// Gestures big enough to read in a wide shot; a nod or a talk is not a beat.
// Doing the job counts as moving: a roofer laying tiles is not a talking head.
const NO_CARRY = { football: 'a football is kicked; roll it "to" a player, and only a keeper picks it up.', 'golf-ball': 'a golf ball is hit, not carried.', 'pool-table': 'nobody carries a pool table.' };
const WORK = new Set(['hammer', 'saw', 'stir', 'sweep', 'dig', 'paint', 'scrub', 'knead', 'lay-tile', 'pour', 'manic', 'type', 'brush', 'pump']);
const BIG = new Set(['pipe', 'topple', 'fall', 'jump', 'spin', 'drop', 'launch', 'run', 'panic', 'double-take', 'recoil', 'dance', 'cheer',
  'flatten', 'lunge', 'swing', 'kick', 'kneel', 'stagger', 'parry', 'grow', 'shrink', 'rise', 'sink', 'sit', 'stand', 'get-up', 'carry', 'pump', 'bow', 'stomp', 'tremble', 'slump', 'facepalm', 'open', 'vanish', 'pop']);
// A line that promises an action on screen: someone must do it within a line either side, or the words and the picture disagree.
const PROMISES = [
  [/\b(typ(e|ing)|keyboard|hack(ing)?|i'?m in)\b/i, ['type']], [/\b(tee off|drive|fore|swing)\b/i, ['golf-swing', 'swing']], [/\bputt/i, ['putt']],
  [/\b(sip|drink|cheers|pint)\b/i, ['drink']], [/\b(kick|shoot|shot on goal|pass(es)? (it|the ball|wide|to))\b/i, ['kick', 'roll', 'dribble']], [/\bdribbl/i, ['dribble']],
  [/\bunwrap|\bopen (it|the (box|present|parcel))/i, ['unwrap', 'open']], [/\bjuggl/i, ['juggle']], [/\b(toast|raise a glass)\b/i, ['drink', 'toast']],
  [/\b(dance|dancing)\b/i, ['dance']], [/\b(bow)\b/i, ['bow']], [/\bself-destruct|explode/i, ['explode', 'burst', 'smoke']],
];
const TURNS = new Set(['turn', 'look', 'glance', 'double-take']);
const words = s => (s || '').split(/\s+/).filter(Boolean).length;

// The camera looks down -z at a play by default, so a face within this many degrees of 0 is aimed at the lens.
const LENS_CONE = 35;

export function critique(spec, variant) {
  const notes = [];
  const plays = spec.scenes.map((s, i) => ({ s, i, p: s.world?.play })).filter(x => x.p);
  const speakers = new Map();
  const where = (x) => `scene ${x.i + 1}${x.s.id ? ` (${x.s.id})` : ''}`;
  let big = 0;

  for (const x of plays) {
    const { s, p } = x;
    const acts = p.action || [];
    const groups = new Map((p.cast || []).filter(c => c.count).map(c => [c.id, c]));
    const of = id => acts.filter(a => (Array.isArray(a.who) ? a.who : [a.who]).includes(id));
    const lines = (s.lines || []).filter(l => l.who);
    const talkers = [...new Set(lines.map(l => l.who))];
    for (const l of lines) {
      const c = (p.cast || []).find(c => c.id === l.who);
      speakers.set(l.who, { voice: c?.voice || l.voice, moved: speakers.get(l.who)?.moved || false });
    }
    for (const id of talkers) {
      const mine = of(id);
      const travels = mine.some(a => a.do in MOVES);
      if (travels || mine.some(a => BIG.has(a.do) || WORK.has(a.do))) speakers.get(id).moved = true;
      const c = (p.cast || []).find(c => c.id === id);
      const face = ((((c?.face ?? 0) % 360) + 540) % 360) - 180;
      if (talkers.length > 1 && Math.abs(face) < LENS_CONE && !mine.some(a => TURNS.has(a.do) || a.do in MOVES))
        notes.push(`${where(x)}: "${id}" talks to the camera and never turns. Face them to whoever they talk to, or move them.`);
    }
    big += acts.filter(a => BIG.has(a.do)).length;
    const travels = acts.filter(a => a.do in MOVES || a.do === 'pipe').length;
    const spoken = lines.length + (s.lines || []).filter(l => !l.who).length;
    if (spoken >= 2 && travels === 0)
      notes.push(`${where(x)}: nobody crosses the set. Give at least one entrance, exit, chase or walk to a mark.`);
    if (spoken && acts.length < spoken * 1.5)
      notes.push(`${where(x)}: ${acts.length} actions for ${spoken} lines. Stage every line with a move, a turn, a gesture or a prop, about two per line.`);
    const shots = p.shots || [];
    const sizes = new Set(shots.map(t => t.size));
    if (spoken >= 2 && (shots.length < 3 || sizes.size < 2))
      notes.push(`${where(x)}: ${shots.length} shot(s) in ${sizes.size} size(s). Cut at least three times, across wide, medium and close.`);
    if (spoken >= 3 && !shots.some(t => t.move || t.path))
      notes.push(`${where(x)}: the camera never moves. Add a push, track or orbit on the turn.`);
    // Comedy and drama land on the listener. Somewhere the camera should be on a person who is not the one talking.
    const starts = i => shots.filter(t => typeof t.at === 'object' && t.at.line === i);
    if (talkers.length > 1 && lines.length >= 4 && !(s.lines || []).some((l, i) => l.who && starts(i).some(t => ![].concat(t.on).includes(l.who))))
      notes.push(`${where(x)}: every shot is of whoever is talking. Cut to a listener's reaction, or to the thing they talk about, at least once.`);
    // One voice for too long is a lecture, unless there is an audience for it: somebody interrupts, asks or objects.
    const audience = [...(p.cast || []), ...(p.props || [])].some(c => c.count > 3 || c.kind === 'swarm');
    let run = 1;
    (s.lines || []).forEach((l, i, all) => {
      run = i && l.who && l.who === all[i - 1].who ? run + 1 : 1;
      if (run === 4 && !audience) notes.push(`${where(x)}: "${l.who}" has four lines in a row. Let somebody interrupt, ask or object.`);
    });
    if (talkers.length > 1 && lines.length >= 5) {
      // People do not take turns to answer a form: somebody dodges, objects or changes the subject.
      const all = s.lines, text = l => (l.say || l.text || '').trim();
      const asked = all.filter((l, j) => /^(and |so |then )?(what|who|how|where|when|why|which|does|do|is|are)\b.*\?$/i.test(text(l)) && all[j + 1]?.who && all[j + 1].who !== l.who).length;
      if (asked >= 3 && asked * 3 >= lines.length)
        notes.push(`${where(x)}: ${asked} plain questions, each answered in turn. That is an interview, not a scene. Turn some into a wrong guess, an objection or a boast that the other one corrects.`);
      const long = lines.map(l => words(text(l)));
      if (Math.min(...long) > 4 || Math.max(...long) < 7)
        notes.push(`${where(x)}: every line is about the same length. Set a short line (four words or fewer) against a long one; the joke or the turn usually sits on the short one.`);
    }
    for (const g of groups.values()) if (!of(g.id).length && g.count > 3)
      notes.push(`${where(x)}: the crowd "${g.id}" stands still. March it, scatter it, or make it react.`);
  }

  if (!plays.length) return notes;
  // Drama is somebody who wants something and is stopped. Written down first, or the lines only recite the diff.
  const spoken = plays.reduce((n, x) => n + (x.s.lines || []).filter(l => l.who).length, 0), missing = ['want', 'obstacle', 'turn', 'button'].filter(k => !spec.story?.[k]);
  if (spoken >= 4 && missing.length)
    notes.push(`The spec has no "story" ${missing.join(', ')}. Before the lines, write "story": { "want", "obstacle", "turn", "button" }, one sentence each: what the lead wants, who or what stops them, what changes, and the last laugh or look.`);
  // A narrator is a voice; the reel still needs two of them, and somebody on screen who talks.
  const narrators = spec.scenes.filter(s => (s.lines || []).some(l => !l.who)).map(s => s.voice || spec.voice).filter(Boolean);
  const voices = new Set([...[...speakers.values()].map(v => v.voice), ...narrators].filter(Boolean));
  if (!speakers.size || voices.size < 2)
    notes.push(`The reel has ${speakers.size} on-screen speaker(s) and ${voices.size} voice(s). Give it at least two voices, and at least one character who talks on screen.`);
  for (const [id, v] of speakers) if (!v.moved)
    notes.push(`"${id}" speaks but never moves. Give them a walk, an entrance, or a physical beat.`);
  for (const x of plays) {
    const acts = x.p.action || [], lines = x.s.lines || [];
    lines.forEach((l, i) => {
      for (const [re, does] of PROMISES) {
        if (!re.test(l.say || l.text || '')) continue;
        const near = acts.some(a => does.includes(a.do) && (typeof a.at !== 'object' || a.at.line == null || Math.abs(a.at.line - i) <= 1));
        if (!near) notes.push(`${where(x)}: line ${i} says "${(l.say || l.text).slice(0, 40)}…" but nobody does ${does.join(' or ')} near it. Key moments must happen on screen.`);
      }
    });
  }
  // Too many reels open the same way: a two-shot of two people standing face to face. Ask for another opening.
  const first = plays[0]?.p, s0 = first?.shots?.[0];
  if (s0 && Array.isArray(s0.on) && s0.on.length === 2 && !s0.move && !(first.action || []).some(a => (a.at?.line ?? 0) === 0 && a.at?.word == null && (a.do in MOVES || WORK.has(a.do))))
    notes.push('The reel opens on a still two-shot of two people facing each other, like most reels. Use the dealt opening instead: an insert, a tracking shot, an entrance, a screen within the screen, or the job already under way.');
  // Props a role would not pick up: a football is kicked, and only a keeper handles it.
  for (const x of plays) {
    const play = x.p;
    const kinds = new Map((play.props || []).map(p => [p.id, p.kind])), people = new Map((play.cast || []).map(c => [c.id, c]));
    for (const a of play.action || []) {
      if (a.do !== 'carry' || !a.target) continue;
      const kind = kinds.get(a.target), who = people.get(a.who);
      const keeper = /keep|goalie/i.test(`${a.who} ${who?.role || ''}`);
      if (NO_CARRY[kind] && !keeper) notes.push(`${where(x)}: "${a.who}" carries the ${kind}: ${NO_CARRY[kind]}`);
    }
  }
  if (big < 2)
    notes.push('No physical comedy or action beat. Land the turn on something the eye can see: a fall, a double-take, a spin, a crowd that erupts.');
  for (const s of spec.scenes) for (const l of s.lines || []) for (const sentence of (l.say || l.text || '').split(/(?<=[.!?])\s+/))
    if (words(sentence) > 22) notes.push(`Line "${sentence.slice(0, 50)}…" has ${words(sentence)} words. Keep a sentence to 20 words or fewer (ASD-STE100).`);

  // A dealt scene variant can name what its staging needs (a kind, a held prop, an action, a set), so a sportscast is not two people at a desk.
  for (const need of variant?.needs || []) {
    const all = plays.flatMap(x => x.p.action || []);
    const things = plays.flatMap(x => [...(x.p.cast || []), ...(x.p.props || [])]);
    const ok = need === 'swarm' ? things.some(t => t.kind === 'swarm')
      : need === 'crowd' ? things.some(t => t.kind === 'swarm' || t.count > 3)
      : need in MOVES ? all.some(a => a.do === need)
      : all.some(a => a.do === need) || things.some(t => t.kind === need || t.hold === need)
        || plays.some(x => (x.p.set?.kind ?? x.p.set) === need);
    if (!ok) notes.push(`The scene "${variant.id}" needs "${need}" and the reel has none.`);
  }
  return notes;
}
