// Offline renderer comparison. Both paths consume the same triangles and camera exposures.
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BoxGeometry, CylinderGeometry, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { direct } from './motion.js';
import { findChrome } from './setup.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = resolve(process.argv[2] || 'motion-comparison');
const width = 640, height = 360, fps = 30, duration = 6;
const positions = [], colors = [], frames = [];
const light = new Vector3(-.4, .8, .45).normalize();
function add(geometry, color) {
  const { position, normal } = geometry.toNonIndexed().attributes;
  for (let i = 0; i < position.count; i++) {
    positions.push(position.getX(i), position.getY(i), position.getZ(i));
    const level = .45 + .55 * Math.max(0, light.dot(new Vector3().fromBufferAttribute(normal, i)));
    colors.push(...color.map(c => c * level / 255));
  }
}

// A mixing desk: oblique establishing move, then cut to a tracking close-up.
const gold = [255, 173, 66], teal = [45, 220, 194], slate = [62, 81, 114];
add(new BoxGeometry(9, .35, 4.8).translate(0, -.2, 0), slate);
for (let i = 0; i < 11; i++) {
  const x = (i - 5) * .76, color = i % 3 ? teal : gold;
  add(new CylinderGeometry(.235, .25, .42, 32).translate(x, .21, -1.7), color);
  add(new BoxGeometry(.06, .03, .2).rotateY(i).translate(x, .43, -1.7), [250, 245, 224]);
  add(new BoxGeometry(.09, .06, 2.4).translate(x, 0, .64), [14, 22, 38]);
  add(new BoxGeometry(.5, .21, .31).translate(x, .13, .64 + Math.sin(i * 2) * .9), color);
  for (let j = 0; j < 6; j++) add(new BoxGeometry(.12, .04, .035).translate(x + .23, 0, j * .44 - .46), slate.map(c => c * 2));
}
const plan = direct({ duration, fps, direction: 1 }, [
  { at: 0, target: [0, 0, 0], distance: 14, pitch: .86, yaw: -.38 },
  { at: 2.9, target: [0, 0, 0], distance: 11, pitch: .64, yaw: .14, move: 'orbit' },
  { at: 3, target: [-2, .25, -1.2], distance: 4, pitch: .42, yaw: -.3, cut: true },
  { at: 6, target: [2, .25, -.1], distance: 5, pitch: .65, move: 'track' }
], { samples: 4 });
const camera = new PerspectiveCamera(30, width / height, .1, 100);
for (let f = 0; f < duration * fps; f++) {
  frames.push(plan.shutter(f / fps).map((t, i) => {
    plan.sample(camera, t, i);
    return new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).toArray();
  }));
}
const film = { width, height, positions, colors, frames };
mkdirSync(out, { recursive: true });
const input = join(out, 'desk.json');
writeFileSync(input, JSON.stringify(film));

async function three(fd) {
  const { default: puppeteer } = await import('puppeteer-core');
  const { build } = await import('esbuild');
  const bundle = await build({ entryPoints: [join(here, 'three-modern.js')], bundle: true, write: false,
    format: 'iife', globalName: 'T', minify: true });
  const browser = await puppeteer.launch({ executablePath: findChrome(), args: ['--enable-gpu', '--disable-background-networking'] });
  try {
    const [page] = await browser.pages();
    await page.setOfflineMode(true);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.exposeFunction('saveFrame', data => { writeSync(fd, Buffer.from(data, 'base64')); });
    await page.evaluate(async ({ width, height, positions, colors, frames }) => {
      const renderer = new T.WebGLRenderer({ antialias: false });
      renderer.setSize(width, height);
      renderer.setClearColor(0x0a0f1c);
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      const mesh = new T.Mesh(geo, new T.ShaderMaterial({
        side: T.DoubleSide, vertexColors: true,
        vertexShader: 'varying vec3 rgb; void main(){rgb=color; gl_Position=projectionMatrix*vec4(position,1.);}',
        fragmentShader: 'varying vec3 rgb; void main(){gl_FragColor=vec4(rgb,1.);}'
      }));
      mesh.frustumCulled = false;
      const camera = new T.Camera(), gl = renderer.getContext();
      const bytes = new Uint8Array(width * height * 4), sum = new Uint16Array(bytes.length);
      for (const samples of frames) {
        sum.fill(0);
        for (const matrix of samples) {
          camera.projectionMatrix.fromArray(matrix);
          renderer.render(mesh, camera);
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
          for (let i = 0; i < bytes.length; i++) sum[i] += bytes[i];
        }
        let data = '';
        for (let y = height - 1; y >= 0; y--) {
          const start = y * width * 4;
          for (let x = 0; x < width * 4; x++) bytes[x] = Math.round(sum[start + x] / samples.length);
          data += String.fromCharCode(...bytes.subarray(0, width * 4));
        }
        await window.saveFrame(btoa(data));
      }
    }, film);
  } finally { await browser.close(); }
}

const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps)];
const engines = process.argv.length > 3 ? process.argv.slice(3) : ['three', 'native'];
if (engines.some(e => !['three', 'native'].includes(e)) || new Set(engines).size !== engines.length) {
  throw Error('Expected three and/or native, once each');
}
async function render(engine, path) {
  const fd = openSync(path, 'w');
  const start = performance.now();
  try {
    if (engine === 'three') await three(fd);
    else execFileSync(join(here, 'native', 'target', 'release', 'reel-native' + (process.platform === 'win32' ? '.exe' : '')),
      [input], { stdio: ['ignore', fd, 'inherit'] });
  } finally { closeSync(fd); }
  if (statSync(path).size !== width * height * 4 * frames.length) throw Error('Incomplete frame stream');
  console.log(`${engine}: ${Math.round(performance.now() - start)} ms to raw frames (including startup and readback)`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...raw, '-i', path, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', join(out, engine + '.mp4')]);
}
const temp = mkdtempSync(join(out, 'frames-')), paths = [];
try {
  for (const engine of engines) {
    const path = join(temp, engine + '.rgba');
    paths.push(path);
    await render(engine, path);
  }
  if (paths.length === 2) {
    const score = execFileSync('ffmpeg', ['-v', 'error', ...paths.flatMap(path => [...raw, '-i', path]),
      '-lavfi', 'ssim=stats_file=-', '-f', 'null', '-'], { encoding: 'utf8' });
    const values = Array.from(score.matchAll(/All:([\d.]+)/g), m => Number(m[1]));
    const worst = Math.min(...values);
    console.log(`Minimum frame SSIM: ${worst}`);
    if (values.length !== frames.length || !(worst >= .99)) throw Error('Renderer mismatch');
  }
} finally {
  for (const path of paths) unlinkSync(path);
  rmdirSync(temp);
}
