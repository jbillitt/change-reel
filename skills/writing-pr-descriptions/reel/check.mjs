// Every test, side by side: `node check.mjs [--jobs 7] [js] [rust] [python]`.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { homedir, availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), win = process.platform === 'win32';
const PY = join(homedir(), '.cache', 'pr-reel', 'venv', win ? 'Scripts/python.exe' : 'bin/python');
const args = process.argv.slice(2), at = args.indexOf('--jobs');
const jobs = at < 0 ? Math.max(1, Math.min(7, availableParallelism() - 2)) : Number(args.splice(at, 2)[1]);
const wants = suite => !args.length || args.includes(suite);

const run = (cmd, argv, opts = {}) => new Promise(done => {
  let out = '';
  const child = spawn(cmd, argv, { cwd: HERE, windowsHide: true, ...opts });
  child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
  child.on('error', e => done({ code: 1, out: String(e) }));
  child.on('close', code => done({ code, out }));
});

const queue = [];
if (wants('js')) for (const f of readdirSync(HERE).filter(f => f.endsWith('.test.mjs'))) queue.push([f, process.execPath, ['--test', f]]);
if (wants('rust')) queue.push(['cargo test', 'cargo', [...(win ? ['+stable-x86_64-pc-windows-msvc'] : []), 'test', '--locked'], { cwd: join(HERE, 'native') }]);
if (wants('python')) {
  // One process a test: each render is a fresh run of the music script anyway.
  const list = await run(PY, ['-c', "import unittest, test_music as m\nfor n in unittest.defaultTestLoader.getTestCaseNames(m.MusicTest): print('test_music.MusicTest.' + n)"]);
  if (list.code) { console.error(list.out); process.exit(1); }
  for (const name of ['test_tts_common', ...list.out.split(/\r?\n/).filter(Boolean)]) queue.push([name.replace('test_music.MusicTest.', ''), PY, ['-m', 'unittest', name]]);
}

const start = Date.now(), total = queue.length, times = [];
let failed = 0;
await Promise.all(Array.from({ length: jobs }, async () => {
  while (queue.length) {
    const [name, cmd, argv, opts] = queue.shift(), t = Date.now(), { code, out } = await run(cmd, argv, opts);
    times.push([(Date.now() - t) / 1000, name]);
    if (code) { failed++; console.log(`FAIL ${name}\n${out}`); }
  }
}));
times.sort((a, b) => b[0] - a[0]);
console.log(`${total - failed}/${total} passed in ${((Date.now() - start) / 1000).toFixed(0)}s; slowest: ${times.slice(0, 3).map(([s, n]) => `${n} ${s.toFixed(0)}s`).join(', ')}`);
process.exit(failed ? 1 : 0);
