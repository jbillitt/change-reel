// One-time, idempotent set-up for change reels. Everything runs locally; nothing is published.
// Usage: node setup.mjs [--check] [--qwen-voices] [--natural-voices]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const check = process.argv.includes('--check');
const natural = process.argv.includes('--natural-voices'), qwen = process.argv.includes('--qwen-voices');
const win = platform() === 'win32';
export const CACHE = join(homedir(), '.cache', 'pr-reel');
export const FILM = join(here, 'native', 'target', 'release', win ? 'film.exe' : 'film');
export const VENV_PY = join(CACHE, 'venv', win ? 'Scripts/python.exe' : 'bin/python');
// Optional natural voices: Chatterbox-Turbo (MIT) in its own venv, because it pins an older torch.
export const CB_PY = join(CACHE, 'venv-cb', win ? 'Scripts/python.exe' : 'bin/python');
export const hasNaturalVoices = () => existsSync(CB_PY) && existsSync(join(CACHE, 'venv-cb', '.ready'));
// Optional voices: Qwen3-TTS 0.6B (Apache-2.0) on CPU, in its own venv.
export const QWEN_PY = join(CACHE, 'venv-qwen', win ? 'Scripts/python.exe' : 'bin/python');
export const hasQwenVoices = () => existsSync(QWEN_PY) && existsSync(join(CACHE, 'venv-qwen', '.ready'));
// The default voices: Phonon 31M (Apache-2.0) on CPU, in the main venv. Its model and voices are fetched at the
// revisions the pinned ptts names, so a new pin refetches them.
export const PHONON_DIR = join(CACHE, 'phonon');
const pttsPin = () => (readFileSync(join(here, 'requirements.txt'), 'utf8').match(/^ptts==(\S+)/m) || [])[1];
export const hasPhononVoices = () => existsSync(join(PHONON_DIR, '.ready')) && readFileSync(join(PHONON_DIR, '.ready'), 'utf8').trim() === pttsPin();
// HyperFrames' own skills and registry, read-only, at the tag of the installed CLI: blueprints, motion and
// transition references, and the code-* designs. The native renderer never runs the registry code.
export const HF_SRC = join(CACHE, 'hyperframes-src');
export const hfTag = () => 'v' + JSON.parse(readFileSync(join(here, 'node_modules', 'hyperframes', 'package.json'), 'utf8')).version;
export const hasHfSource = () => existsSync(join(HF_SRC, '.ready')) && readFileSync(join(HF_SRC, '.ready'), 'utf8').trim() === hfTag();
// Recorded instruments for the music: the GeneralUser GS SoundFont (free for any use; its licence is saved beside
// it), from its author's repository at a pinned commit and checked against a pinned SHA-256, and tinysoundfont (MIT)
// to play it. Both are optional: without them the music is synthesised.
export const SOUNDFONT = join(CACHE, 'soundfont', 'GeneralUser-GS.sf2');
const SF_SOURCE = 'https://raw.githubusercontent.com/mrbumpy409/GeneralUser-GS/97049183643d5fc5a9322a69c5b09efb667c6c3a';
const SF_SHA256 = '9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe';
const SF_PLAYER = 'tinysoundfont==0.3.7';
const SF_SKIPPED = join(CACHE, 'soundfont', '.unavailable');
export const LOCKDOWN = {
  HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1', HYPERFRAMES_NO_UPDATE_CHECK: '1',
  HYPERFRAMES_NO_AUTO_INSTALL: '1', HYPERFRAMES_SKIP_SKILLS: '1',
};

export function findChrome() {
  const c = [process.env.REEL_CHROME,
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map((d) => join(d, 'Google/Chrome/Application/chrome.exe')),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  return c.find((p) => existsSync(p)) || null;
}

const out = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return r.status === 0 ? (r.stdout || '') + (r.stderr || '') : null;
};
export const hasInstruments = () => existsSync(SOUNDFONT) && out(VENV_PY, ['-c', 'import tinysoundfont']) !== null;

// On Windows the MSVC toolchain finds Visual Studio's linker by itself. The GNU one also needs binutils on PATH
// (dlltool and as), so it is only the choice when there is no Visual Studio. Never look for link.exe on PATH: Git ships another one.
function rustToolchain() {
  if (!win || process.env.RUSTUP_TOOLCHAIN) return [];
  const have = out('rustup', ['toolchain', 'list']) || '';
  const vswhere = join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const vc = existsSync(vswhere) && out(vswhere, ['-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath']);
  const name = `stable-x86_64-pc-windows-${vc && have.includes('windows-msvc') ? 'msvc' : 'gnu'}`;
  return have.includes(name) ? ['+' + name] : [];
}

function main() {
  const actions = [];
  const ok = [];

  // gh must be new enough to upload video with --attach (added in 2.99.0). Probe the flag, not the version.
  const ghHelp = out('gh', ['pr', 'edit', '--help']);
  if (!ghHelp) actions.push('Install the GitHub CLI: https://cli.github.com');
  else if (!/--attach/.test(ghHelp)) {
    actions.push(win ? 'Upgrade gh: winget upgrade --id GitHub.cli'
      : platform() === 'darwin' ? 'Upgrade gh: brew upgrade gh' : 'Upgrade gh to 2.99.0 or later: https://cli.github.com');
  } else ok.push('gh supports --attach');

  // puppeteer-core in the lockfile needs 22.12.
  const [maj, min] = process.versions.node.split('.').map(Number);
  if (maj < 22 || (maj === 22 && min < 12)) actions.push('Install Node.js 22.12 or later');
  else ok.push('node ' + process.versions.node);
  if (!out('ffmpeg', ['-version'])) actions.push(win ? 'Install FFmpeg: winget install Gyan.FFmpeg' : 'Install FFmpeg');
  else ok.push('ffmpeg');
  if (!out('cargo', ['--version']) && !existsSync(FILM)) actions.push('Install Rust with Cargo and a native linker');
  if (check && !existsSync(FILM)) actions.push('Run: node setup.mjs (build native film renderer)');
  if (existsSync(FILM)) ok.push('native film renderer');

  const py = win ? 'py' : 'python3.12';
  const pyPre = win ? ['-3.12'] : [];
  if (out(py, [...pyPre, '-c', 'import sys; sys.exit(0 if sys.version_info[:2] == (3, 12) else 1)']) === null) {
    actions.push('Install Python 3.12 (winget install Python.Python.3.12)');
  } else ok.push('python 3.12');

  if (actions.length) return report('needs_action', ok, actions);
  if (check) {
    // Prove set-up finished: packages import and both voice model files exist.
    const tts = join(homedir(), '.cache', 'hyperframes', 'tts');
    const ready = existsSync(join(here, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'))
      && existsSync(VENV_PY)
      && out(VENV_PY, ['-c', 'import kokoro_onnx, soundfile, transformers, torch, scipy, ptts']) !== null
      && existsSync(join(tts, 'models', 'kokoro-v1.0.onnx')) && existsSync(join(tts, 'voices', 'voices-v1.0.bin'));
    if (!ready) actions.push('Run: node setup.mjs');
    else ok.push('packages and voice model');
    if (ready && !hasHfSource()) actions.push('Run: node setup.mjs (fetches the HyperFrames references and blocks)');
    else if (ready) ok.push('HyperFrames references ' + hfTag());
    if (ready && !hasPhononVoices()) actions.push('Run: node setup.mjs (fetches the Phonon voices)');
    else if (ready) ok.push('voices: Phonon');
    if (hasQwenVoices()) ok.push('voices: Qwen3-TTS (fallback)');
    ok.push(hasNaturalVoices() ? 'voices: Chatterbox (fallback)' : 'Chatterbox voices not installed (optional: node setup.mjs --natural-voices)');
    if (ready && hasInstruments()) ok.push('music: recorded instruments');
    else if (ready && existsSync(SF_SKIPPED)) ok.push('music: synthesised (recorded instruments could not be installed here)');
    else if (ready) actions.push('Run: node setup.mjs (fetches the recorded instruments for the music)');
    return report(actions.length ? 'needs_action' : 'ok', ok, actions);
  }

  const env = { ...process.env, ...LOCKDOWN, PUPPETEER_SKIP_DOWNLOAD: '1', HYPERFRAMES_PYTHON: VENV_PY };
  const run = (cmd, args, cwd = here) => execFileSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (out('cargo', ['--version'])) {
    try {
      run('cargo', [...rustToolchain(), 'build', '--release', '--locked', '--bin', 'film'], join(here, 'native'));
    } catch {
      return report('needs_action', ok, [win
        ? 'The native renderer did not build. Install the C++ tools (winget install Microsoft.VisualStudio.2022.BuildTools, then tick "Desktop development with C++") and run: rustup toolchain install stable-x86_64-pc-windows-msvc'
        : 'The native renderer did not build. Install a C linker (Xcode command line tools, or build-essential) and run setup again']);
    }
    ok.push('native film renderer');
  }
  // npm is a .cmd shim on Windows, so it alone needs a shell; its arguments are fixed.
  if (!existsSync(join(here, 'node_modules', 'hyperframes'))) {
    execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: here, env, stdio: 'inherit', shell: win });
  }
  ok.push('npm packages');

  mkdirSync(CACHE, { recursive: true });
  if (!existsSync(VENV_PY)) run(py, [...pyPre, '-m', 'venv', join(CACHE, 'venv')]);
  run(VENV_PY, ['-m', 'pip', 'install', '-q', 'torch==2.14.1', '--index-url', 'https://download.pytorch.org/whl/cpu']);
  run(VENV_PY, ['-m', 'pip', 'install', '-q', '-r', join(here, 'requirements.txt')]);
  ok.push('python packages');

  // First tts call downloads the Kokoro voice model into ~/.cache/hyperframes.
  run(process.execPath, [join(here, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs'), 'tts', 'ready', '-o', join(CACHE, 'warmup.wav')], CACHE);
  ok.push('voice model');

  // About 75 MB of docs and blocks. Code comes in; nothing about any reel goes out.
  if (!hasHfSource()) {
    rmSync(HF_SRC, { recursive: true, force: true });
    run('git', ['clone', '-q', '--depth', '1', '--branch', hfTag(), '--filter=blob:none', '--sparse',
      'https://github.com/heygen-com/hyperframes.git', HF_SRC], CACHE);
    run('git', ['-C', HF_SRC, 'sparse-checkout', 'set', 'skills', 'registry'], CACHE);
    writeFileSync(join(HF_SRC, '.ready'), hfTag());
  }
  ok.push('HyperFrames references ' + hfTag());

  // About 90 MB of Phonon model and voices, and about 1 GB of Whisper, which checks each take. Only weights are
  // downloaded; no reel content leaves the machine. truststore makes Python trust the Windows certificate store,
  // which corporate TLS inspection needs.
  if (!hasPhononVoices()) {
    const fetch = 'import sys, ptts, truststore; truststore.inject_into_ssl(); from huggingface_hub import snapshot_download as get; '
      + 'repo = lambda u: dict(zip(("repo_id", "revision"), u.removeprefix("hf://").split("@"))); '
      + 'get(**repo(ptts.DEFAULT_MODEL), local_dir=sys.argv[1] + "/model", '
      + 'allow_patterns=["*.json", "*.jinja", "tokenizer.model", "model.q8.gguf", "default-voice.safetensors"]); '
      + 'get(**repo(ptts.DEFAULT_VOICE_CATALOG), local_dir=sys.argv[1] + "/voices"); '
      + 'from transformers import pipeline; pipeline("automatic-speech-recognition", model="openai/whisper-small.en")';
    run(VENV_PY, ['-c', fetch, PHONON_DIR], CACHE);
    writeFileSync(join(PHONON_DIR, '.ready'), pttsPin());
  }
  ok.push('voices: Phonon');

  // About 32 MB of instrument samples. tinysoundfont lists pyaudio as a dependency but needs it only for live
  // playback, so --no-deps keeps the install off PortAudio. With no wheel for this Python, or no route to GitHub, the
  // music is synthesised instead and set-up carries on. The licence is fetched and saved before the SoundFont, so
  // the SoundFont is never on disk without it.
  if (!hasInstruments()) {
    mkdirSync(dirname(SOUNDFONT), { recursive: true });
    const fetch = 'import hashlib, sys, truststore, urllib.request; truststore.inject_into_ssl(); out, src, sha = sys.argv[1:4]; '
      + 'get = lambda path: urllib.request.urlopen(src + path, timeout=300).read(); '
      + 'licence, font = get("/documentation/LICENSE.txt"), get("/GeneralUser-GS.sf2"); '
      + 'hashlib.sha256(font).hexdigest() == sha or sys.exit("the SoundFont does not match its pinned checksum"); '
      + 'open(out + ".LICENSE.txt", "wb").write(licence); open(out, "wb").write(font)';
    try {
      run(VENV_PY, ['-m', 'pip', 'install', '-q', '--no-deps', '--only-binary=:all:', SF_PLAYER]);
      run(VENV_PY, ['-c', fetch, SOUNDFONT, SF_SOURCE, SF_SHA256], CACHE);
      rmSync(SF_SKIPPED, { force: true });
    } catch {
      writeFileSync(SF_SKIPPED, 'ok');
    }
  }
  ok.push(hasInstruments() ? 'music: recorded instruments' : 'music: synthesised (recorded instruments could not be installed here)');

  // About 3.5 GB (venv plus model weights from Hugging Face). Only model weights are downloaded; no reel content leaves the machine.
  if (natural && !hasNaturalVoices()) {
    const cbPre = win ? ['-3.12'] : [];
    const cbPy = win ? 'py' : 'python3.12';
    if (out(cbPy, [...cbPre, '-c', 'import sys']) === null) return report('needs_action', ok, ['Install Python 3.12 for natural voices']);
    if (!existsSync(CB_PY)) run(cbPy, [...cbPre, '-m', 'venv', join(CACHE, 'venv-cb')]);
    run(CB_PY, ['-m', 'pip', 'install', '-q', 'chatterbox-tts==0.1.7', 'setuptools<80']);
    run(CB_PY, ['-c', 'from chatterbox.tts_turbo import ChatterboxTurboTTS as T; T.from_pretrained(device="cpu")'], CACHE);
    // Whisper checks each spoken line against the script, and re-takes lines it mishears.
    run(CB_PY, ['-c', 'from transformers import pipeline; pipeline("automatic-speech-recognition", model="openai/whisper-small.en")'], CACHE);
    writeFileSync(join(CACHE, 'venv-cb', '.ready'), 'ok');
  }
  if (natural) ok.push('natural voices (Chatterbox)');

  // About 6.5 GB (venv plus 2.4 GB of weights and Whisper). Only weights are downloaded; no reel content leaves the
  // machine. truststore makes Python trust the Windows certificate store, which corporate TLS inspection needs.
  if (qwen && !hasQwenVoices()) {
    const qPre = win ? ['-3.12'] : [];
    const qPy = win ? 'py' : 'python3.12';
    if (out(qPy, [...qPre, '-c', 'import sys']) === null) return report('needs_action', ok, ['Install Python 3.12 for Qwen3-TTS voices']);
    if (!existsSync(QWEN_PY)) run(qPy, [...qPre, '-m', 'venv', join(CACHE, 'venv-qwen')]);
    run(QWEN_PY, ['-m', 'pip', 'install', '-q', 'torch==2.8.0', 'torchaudio==2.8.0', '--index-url', 'https://download.pytorch.org/whl/cpu']);
    run(QWEN_PY, ['-m', 'pip', 'install', '-q', 'qwen-tts==0.1.1', 'soundfile', 'truststore']);
    const fetch = 'import truststore; truststore.inject_into_ssl(); import torch; from qwen_tts import Qwen3TTSModel; '
      + 'Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-0.6B-Base", device_map="cpu", dtype=torch.float32); '
      + 'from transformers import pipeline; pipeline("automatic-speech-recognition", model="openai/whisper-small.en")';
    run(QWEN_PY, ['-c', fetch], CACHE);
    writeFileSync(join(CACHE, 'venv-qwen', '.ready'), 'ok');
  }
  if (qwen) ok.push('voices: Qwen3-TTS');
  report('ok', ok, []);
}

function report(status, ok, actions) {
  console.log(JSON.stringify({ status, ok, actions }, null, 2));
  process.exitCode = status === 'ok' ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
