// Rigid bodies for the few things that need them: people who may not share a spot, and a ball that must find the hole.
// Both are worked out once per scene and read back as functions of time, so any frame can still be sought.
import RAPIER from '@dimforge/rapier3d-compat';
const { warn } = console; console.warn = () => {}; await RAPIER.init(); console.warn = warn;
const { hypot, min, max, floor } = Math;

const track = (rows, step) => t => {
  const x = max(0, min(rows.length - 1, t / step)), i = min(rows.length - 2, floor(x)), f = x - i;
  return rows.length < 2 ? rows[0] : rows[i].map((v, k) => v + (rows[i + 1][k] - v) * f);
};

// People as upright pillars drawn towards their authored paths. Those who stand still are heavy and those who walk are
// light, so a walker is turned aside and goes round. `at(t)` returns [x, z, radius] or null while someone is out of play.
// Returns, for each, the offset from their path at time t.
export function crowdOut(people, until, step = 1 / 30) {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 }); world.timestep = step;
  const all = people.map((p, i) => {
    const s = p.at(0) || [900 + i * 5, 900, .2];
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(s[0], 0, s[1]).lockRotations().enabledTranslations(true, false, true).setCanSleep(false));
    const shape = world.createCollider(RAPIER.ColliderDesc.cylinder(.5, s[2]).setFriction(0).setRestitution(0).setDensity(1), body);
    return { p, body, shape, was: s, rows: [], slack: 0 };
  });
  // Two whom the author put closer than this (a hug, a shared sofa) are left alone.
  const near = (a, b) => hypot(a[0] - b[0], a[1] - b[1]) < (a[2] + b[2]) * .97;
  let moved = false;
  for (let n = 0; n * step <= until; n++) {
    const t = n * step, now = all.map(q => q.p.at(t));
    all.forEach((q, i) => {
      const s = now[i], ok = s && hypot(s[0] - q.was[0], s[1] - q.was[1]) < .5;
      if (!ok) { q.body.setTranslation(s ? { x: s[0], y: 0, z: s[1] } : { x: 900 + i * 5, y: 0, z: 900 }, true); q.body.setLinvel({ x: 0, y: 0, z: 0 }, true); }
      const pace = s && ok ? hypot(s[0] - q.was[0], s[1] - q.was[1]) / step : 0, held = s && all.some((o, j) => j !== i && now[j] && near(s, now[j]) && hypot(now[j][0] - o.was[0], now[j][1] - o.was[1]) < .01 && pace < .3);
      q.shape.setSensor(!s || !!held); q.shape.setDensity(pace > .05 ? 1 : 40);
      if (s) {
        const c = q.body.translation(), ex = s[0] - c.x, ez = s[1] - c.z, vx = ok ? (s[0] - q.was[0]) / step : 0, vz = ok ? (s[1] - q.was[1]) / step : 0;
        // A little to the left of a head-on meeting, as people do, so nobody stops nose to nose.
        const v = [vx + ex * 5 + vz * .06, vz + ez * 5 - vx * .06];
        // At arm's length the way on is round, not through: the speed towards the other becomes speed past them.
        if (!q.shape.isSensor()) all.forEach((o, j) => {
          if (j === i || !now[j] || o.shape.isSensor()) return;
          const w = o.body.translation(), dx = w.x - c.x, dz = w.z - c.z, d = hypot(dx, dz) || 1, n = [dx / d, dz / d], into = v[0] * n[0] + v[1] * n[1], gap = d - s[2] - now[j][2];
          if (gap > .12 || into <= 0 || pace < .05 && hypot(ex, ez) < .05) return;
          const side = v[0] * n[1] - v[1] * n[0] < 0 ? -1 : 1, take = into * min(1, 1 - gap / .12);
          v[0] -= n[0] * take - n[1] * side * take * .9; v[1] -= n[1] * take + n[0] * side * take * .9;
        });
        const k = min(1, 2.4 / (hypot(...v) || 1), pace > 2 ? 9 : 1);
        q.body.setLinvel({ x: v[0] * (pace > 2 ? 1 : k), y: 0, z: v[1] * (pace > 2 ? 1 : k) }, true);
      }
    });
    world.step();
    all.forEach((q, i) => { const s = now[i], c = q.body.translation(), d = s ? [c.x - s[0], c.z - s[1]] : [0, 0]; if (hypot(...d) > .02) moved = true; q.rows.push(d); if (s) q.was = s; });
  }
  world.free();
  return all.map(q => moved ? track(q.rows, step) : () => [0, 0]);
}

// A struck ball: launched from `from`, it lands short of the hole, bounces, rolls and drops in. Tries where to land until one goes
// down. `hole` is [x, y, z] of the cup's lip; returns { at(seconds), time }.
export function holeOut(from, hole, { flight = 1.8, radius = .0215, cup = .054, deep = .11, putt = false } = {}) {
  const step = 1 / 240, dx = hole[0] - from[0], dz = hole[2] - from[2], far = hypot(dx, dz) || 1, way = [dx / far, dz / far];
  // Turf round a hole: a ring of slabs, the cup's wall and its floor.
  const course = () => {
    const w = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); w.timestep = step; w.integrationParameters.numSolverIterations = 6;
    const n = 48, v = [], f = [], big = far + 40;
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); v.push(c * cup, 0, s * cup, c * big, 0, s * big, c * cup, -deep, s * cup); }
    for (let i = 0; i < n; i++) { const a = i * 3, b = (i + 1) % n * 3; f.push(a, b + 1, a + 1, a, b, b + 1, a, a + 2, b + 2, a, b + 2, b); }
    w.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(f)).setFriction(.55).setRestitution(.36));
    w.createCollider(RAPIER.ColliderDesc.cylinder(.05, cup * 1.4).setTranslation(0, -deep - .05, 0).setRestitution(.1).setFriction(.9));
    w.createCollider(RAPIER.ColliderDesc.cylinder(1.1, .008).setTranslation(0, 1.1 - deep, 0).setRestitution(.12).setFriction(.3));
    return w;
  };
  let best = null;
  for (let go = 0; go < 90; go++) {
    const w = course(), short = putt ? 0 : 2.5 + go * .08, T = flight, v = putt ? Math.sqrt(2 * .55 * far) * (.86 + go * .012) : (far - short) / T;
    const y0 = from[1] - hole[1] + radius, up = putt ? 0 : (9.81 * T * T / 2 + radius - y0) / T;
    const ball = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(-dx, max(radius, y0), -dz).setLinvel(way[0] * v, up, way[1] * v).setCcdEnabled(true).setAngvel(putt ? { x: way[1] * v / radius, y: 0, z: -way[0] * v / radius } : { x: 0, y: 0, z: 0 }));
    w.createCollider(RAPIER.ColliderDesc.ball(radius).setDensity(1130).setFriction(.55).setRestitution(.36), ball);
    const rows = []; let down = 0, fell = 0;
    for (let i = 0; i < (flight + 5) / step && down < .5 / step; i++) {
      const p = ball.translation(), q = ball.linvel(), low = p.y < radius * 1.3 && p.y > 0;
      // Turf bites where a high ball pitches, and takes speed from one that rolls.
      if (fell < -1 && q.y > -.1) { ball.setLinvel({ x: q.x * .34, y: q.y, z: q.z * .34 }, true); ball.setAngvel({ x: 0, y: 0, z: 0 }, true); }
      fell = q.y;
      if (low) { const s = hypot(q.x, q.z), k = max(0, 1 - (putt ? .55 : .8) * step / max(s, .001)) * (abs1(q.y) > .4 ? .994 : 1); ball.setLinvel({ x: q.x * k, y: q.y, z: q.z * k }, true); if (s < .03) break; }
      if (i % 4 === 0) rows.push([p.x + hole[0], p.y + hole[1] - radius, p.z + hole[2]]);
      if (p.y < -deep + radius * 1.6 && hypot(p.x, p.z) < cup) down++;
      if (p.x * way[0] + p.z * way[1] > 1.5 || (false)) break;
      w.step();
    }
    w.free();
    if (down) return { at: track(rows, step * 4), time: (rows.length - 1) * step * 4, sunk: true };
    const e = rows.at(-1), miss = hypot(e[0] - hole[0], e[2] - hole[2]); if (!best || miss < best.miss) best = { miss, at: track(rows, step * 4), time: (rows.length - 1) * step * 4 };
  }
  return best;
}
function abs1(v) { return v < 0 ? -v : v; }
