// Review harness: snapshots every example film (or the specs named) and reports what the director and critic object to.
// Usage: node review.mjs [--out dir] [--frames 9] [--jobs 4] [--bench] [film or spec ...]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const out = resolve(option('--out', join(tmpdir(), 'reel-review'))), frames = +option('--frames', 9), jobs = +option('--jobs', 4);
const bench = args.includes('--bench') && args.splice(args.indexOf('--bench'), 1);
const films = join(here, 'examples', 'films');
const specs = (args.length ? args : readdirSync(films).map(f => basename(f, '.json')))
  .map(a => a.endsWith('.json') ? resolve(a) : join(films, `${a}.json`));
mkdirSync(out, { recursive: true });

const build = (spec, to, extra) => new Promise(done => {
  const t = performance.now(), log = [];
  const child = spawn(process.execPath, [join(here, 'build-reel.mjs'), spec, to, '--silent', '--draft', ...extra],
    { env: { ...process.env, REEL_NO_HISTORY: '1' } });
  for (const s of [child.stdout, child.stderr]) s.on('data', d => log.push(d));
  child.on('close', code => done({ code, log: Buffer.concat(log).toString(), seconds: (performance.now() - t) / 1000 }));
});

// Whole silent renders, one at a time, for comparing engine changes.
if (bench) {
  for (const spec of specs) {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push((await build(spec, join(out, 'bench.mp4'), [])).seconds);
    console.log(`${basename(spec, '.json')}: median ${runs.sort((a, b) => a - b)[1].toFixed(1)}s (${runs.map(r => r.toFixed(1)).join(', ')})`);
  }
  process.exit();
}

const rows = [], queue = specs.slice();
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let spec; (spec = queue.shift());) {
    const name = basename(spec, '.json'), dir = join(out, name);
    const r = await build(spec, dir, ['--snapshot', `x${frames}`]);
    writeFileSync(join(out, `${name}.log`), r.log);
    const notes = r.log.split('\n').filter(l => /^\[blocking\]|^ {2}scene |^\[snapshot/.test(l));
    rows.push({ name, ok: r.code === 0, notes });
  }
}));
rows.sort((a, b) => a.name.localeCompare(b.name));
for (const r of rows) {
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}: ${r.notes.length} note(s)`);
  for (const n of r.notes) console.log(`       ${n.trim()}`);
}
console.log(`${rows.reduce((n, r) => n + r.notes.length, 0)} note(s) in ${rows.length} film(s) -> ${out}`);
// Sheets of four films each: enough pixels to judge staging at a glance.
const good = rows.filter(r => r.ok);
for (let i = 0; i < good.length; i += 4) {
  const set = good.slice(i, i + 4), n = set.length;
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...set.flatMap(r => ['-i', join(out, r.name, 'contact-sheet.jpg')]), '-filter_complex',
    set.map((_, k) => `[${k}:v]scale=960:540,drawbox=0:0:iw:ih:white:2[v${k}]`).join(';') + ';' + set.map((_, k) => `[v${k}]`).join('')
    + (n === 1 ? 'null' : `xstack=inputs=${n}:fill=black:layout=${['0_0', 'w0_0', '0_h0', 'w0_h0'].slice(0, n).join('|')}`), '-q:v', '3', join(out, `sheet-${i / 4 + 1}.jpg`)]);
  console.log(`sheet-${i / 4 + 1}.jpg: ${set.map(r => r.name).join(', ')}`);
}
process.exitCode = rows.every(r => r.ok) ? 0 : 1;
