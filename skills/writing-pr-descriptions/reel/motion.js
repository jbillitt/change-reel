export function musicWindow(bed, start, end) {
  if (!bed) return [];
  const points = Array.from({ length: bed.bars }, (_, i) => ({ t: i * 240 / bed.bpm, part: 'bar' }));
  for (const t of bed.accents) points.push({ t, part: 'accent' });
  for (const { t, part } of bed.events) points.push({ t, part });
  return points.filter(p => p.t >= start && p.t < end)
    .map(({ t, part }) => ({ t: +(t - start).toFixed(4), part })).sort((a, b) => a.t - b.t);
}

// Only nudge visual cues. Narration, captions and the audio clock never move.
export function syncCue(frame, time, part, tolerance = .12) {
  let best = time, distance = Infinity;
  for (const p of frame.beats || []) {
    const d = Math.abs(p.t - time);
    if (d <= tolerance && d < distance && (part ? p.part === part : ['bar', 'accent'].includes(p.part))) {
      best = p.t;
      distance = d;
    }
  }
  return best;
}

// Seventh-degree spline segments join at rest through the third derivative.
function ease(x) { return x ** 4 * (35 + x * (-84 + x * (70 - 20 * x))); }

export function direct(frame, keys, { safe = [.8, .72], headroom = .04, aperture = 0, samples = 1 } = {}) {
  if (!keys.length || keys[0].at !== 0 || ![1, 2, 4, 8].includes(samples)) throw Error('Start at 0; use 1, 2, 4 or 8 samples');
  const shots = keys.map((k, i) => {
    if (i && !(k.at > keys[i - 1].at)) throw Error('Camera keys must be strictly increasing');
    const [x, y, z] = k.target;
    const move = k.move || ['dolly', 'track', 'orbit'][((frame.direction || 0) + i) % 3];
    return { at: k.at, cut: k.cut, move, values: [x, y, z, k.distance, k.yaw || 0, k.pitch || 0,
      k.fov ?? 30, k.roll || 0, k.focus ?? 0, k.radius ?? 0] };
  });
  function shot(t) {
    let i = 0;
    while (i + 1 < shots.length && shots[i + 1].at <= t) i++;
    return i;
  }
  function pose(t, index = -1, aspect = 16 / 9, near = .1, far = 100) {
    const i = shot(t), a = shots[i], b = shots[i + 1];
    const p = !b || b.cut ? 0 : ease(Math.max(0, (t - a.at) / (b.at - a.at)));
    const [x, y, z, distance, yaw, pitch, fov, roll, rack, radius] =
      a.values.map((v, j) => p ? v + (b.values[j] - v) * p : v);
    const arc = 4 * p * (1 - p) * (frame.direction % 2 ? -1 : 1);
    const angle = yaw + (b?.move === 'orbit' ? .16 * arc : 0);
    const target = [x + (b?.move === 'track' ? .18 * arc : 0), y, z];
    const tan = Math.tan(fov * Math.PI / 360);
    // Fit a conservative bounding sphere to the action area above the caption strip.
    const slope = tan * Math.min(safe[0] * aspect, safe[1]);
    const d = Math.max(distance - (b?.move === 'dolly' ? .32 * arc : 0), radius * Math.hypot(1, 1 / slope));
    const { cos, sin } = Math;
    const back = [sin(angle) * cos(pitch), sin(pitch), cos(angle) * cos(pitch)];
    const horizontal = [cos(angle), 0, -sin(angle)];
    const vertical = [-sin(angle) * sin(pitch), cos(pitch), -cos(angle) * sin(pitch)];
    const right = horizontal.map((v, j) => v * cos(roll) + vertical[j] * sin(roll));
    const up = vertical.map((v, j) => v * cos(roll) - horizontal[j] * sin(roll));
    // Off-axis lens samples converge at the focus plane, not at the camera target.
    const theta = 2 * Math.PI * index / samples;
    const lens = index >= 0 && samples > 1 ? aperture : 0;
    const dx = lens * cos(theta), dy = lens * sin(theta), focus = Math.max(near, d + rack);
    const eye = target.map((v, j) => v + back[j] * d + right[j] * dx + up[j] * dy);
    const dot = axis => -axis.reduce((sum, value, j) => sum + value * eye[j], 0);
    const view = [0, 1, 2].flatMap(j => [right[j], up[j], back[j], 0]).concat(dot(right), dot(up), dot(back), 1);
    const projection = [1 / (aspect * tan), 0, 0, 0, 0, 1 / tan, 0, 0, -dx / (focus * tan * aspect),
      -headroom - dy / (focus * tan), -(far + near) / (far - near), -1, 0, 0, -2 * far * near / (far - near), 0];
    return { eye, camera: multiply(projection, view), projection, view, fov };
  }
  function sample(camera, t, index = -1) {
    const p = pose(t, index, camera.aspect, camera.near, camera.far);
    camera.fov = p.fov;
    camera.projectionMatrix.fromArray(p.projection);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.matrixWorld.fromArray(p.view).invert();
    camera.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
    camera.updateMatrixWorld();
  }
  function shutter(t) {
    const i = shot(t), next = shots[i + 1];
    return Array.from({ length: samples }, (_, j) => {
      const time = t + ((j + .5) / samples - .5) * .5 / (frame.fps || 30);
      return Math.max(shots[i].cut ? shots[i].at : 0, Math.min(next?.cut ? next.at - 1e-8 : frame.duration, time));
    });
  }
  return { sample, pose, shutter, samples };
}

export function multiply(a, b) {
  return b.map((_, i) => {
    const row = i % 4, col = i - row;
    return a[row] * b[col] + a[row + 4] * b[col + 1] + a[row + 8] * b[col + 2] + a[row + 12] * b[col + 3];
  });
}
