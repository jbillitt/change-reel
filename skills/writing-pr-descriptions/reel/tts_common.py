# Shared by the Whisper-checked voice engines (tts_phonon.py, tts_chatterbox.py): the text fixes, the Whisper check
# that re-takes misheard lines, and the word timings frames reveal on.
import hashlib
import json
import math
import os
import re
import tempfile
import zipfile
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
# Weights are fetched once by setup.mjs; builds never call the network.
os.environ.setdefault("HF_HUB_OFFLINE", "1")

WHISPER = "openai/whisper-small.en"
VOICE_CACHE = Path.home() / ".cache" / "pr-reel" / "verified-lines"
CACHE_BYTES = 256 * 1024 * 1024
MAX_TAKE_BYTES = 8 * 1024 * 1024
OUTPUTS = (".wav", ".words.json", ".levels.json")

# These engines read spelling, not phonemes: "API" comes out as "appy". Dotted letters ("A.P.I.") are read as
# letters (checked with Whisper); long all-caps words are lowercased so "RESIZED" is read as a word.
ACRONYMS = {"api", "bff", "id", "ids", "ui", "url", "sdk", "sql", "http", "https", "pr", "ci", "cd", "aws", "ld", "sso",
            "uuid", "mfe", "spa", "css", "html", "nr", "jwt", "dto", "orm", "cli", "dns", "iam", "s3", "ux"}
SAY_AS = {"json": "jason", "oauth": "oh auth", "graphql": "graph Q.L.", "github": "git hub"}


def speakable(text, dots=True):
    """dots spells acronyms as "A.P.I."; without, as "A P I", for an engine that hears a dot as the end of a sentence."""
    text = re.sub(r"(?<=[A-Za-z0-9])[-_/](?=[A-Za-z0-9])", " ", text)  # rust-resizer, user_id, a/b
    text = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text)                    # userId -> user Id

    def word(m):
        w, low = m.group(0), m.group(0).lower()
        if low in SAY_AS:
            return SAY_AS[low]
        if low in ACRONYMS or (w.isupper() and len(w) <= 4 and len(w) > 1):
            core = low[:-1] if low.endswith("s") and low[:-1] in ACRONYMS else low
            letters = ".".join(core.upper()) + "." if dots else " ".join(core.upper())
            return letters + ("s" if core != low else "")
        if w.isupper() and len(w) > 4:
            return low
        return w

    text = re.sub(r"[A-Za-z][A-Za-z0-9]*", word, text)
    return re.sub(r"\.\s*([.,;:!?])", r".\1", text).replace("..", ".")


SAME = {"organization": "organisation", "a.p.i.": "api", "b.f.f.": "bff", "i.d.": "id", "i.d.s": "ids", "u.i.": "ui",
        # respellings the build makes for heteronyms; Whisper writes the real word
        "red": "read", "reed": "read", "rered": "reread", "rereed": "reread"}

SMALL = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split()
SCALES = [(10**9, "billion"), (10**6, "million"), (1000, "thousand"), (100, "hundred")]
NUMBER_WORDS = set(SMALL + TENS + [name for _, name in SCALES])


def cardinal(n):
    if n < 20:
        return SMALL[n]
    for scale, name in SCALES:
        if n >= scale:
            return cardinal(n // scale) + " " + name + (" " + cardinal(n % scale) if n % scale else "")
    return TENS[n // 10] + (" " + SMALL[n % 10] if n % 10 else "")


def words(text):
    # Whisper often prints a spoken quantity as digits. Leave IDs, decimals and leading zeroes alone.
    text = re.sub(r"(?<!\w)-(?=\d)", "minus ", text)
    text = re.sub(r"(?<![\w.])(?<!\d,)(?:[1-9]\d{0,2}(?:,\d{3}){1,3}|[1-9]\d{0,11}|0)(?!\w|[.,]\d)",
                  lambda m: cardinal(int(m[0].replace(",", ""))), text)
    text = re.sub(r"(?<=[A-Za-z0-9])[-_/](?=[A-Za-z0-9])", " ", text)
    text = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", text).lower()
    said = " ".join(re.sub(r"(?<=[a-z])\.|\.(?!\d)", "", SAME.get(w, w))
                    for w in re.findall(r"[a-z0-9.']+", text) if w.strip("."))
    # Whisper writes a spelt-out acronym as "c, i" or "c. i." as often as "CI".
    spelt = lambda m: m.group(0).replace(" ", "")
    return re.sub(r"\b[a-z](?: [a-z]\b)+", lambda m: spelt(m) if spelt(m) in ACRONYMS else m.group(0), said).split()


def numbers(tokens):
    # A single changed digit can fall below the ordinary edit-distance threshold in a long line.
    return [w for w in tokens if w in NUMBER_WORDS or w in ("minus", "point") or re.search(r"\d", w)]


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1] / max(1, len(a))


def key_terms(text):
    # The words a slip would make wrong: acronyms, identifiers and shouted words. "a resize" heard as "avoid" is fine.
    raw = re.findall(r"[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+)*", text)
    keys = [w for w in raw if w.lower() in ACRONYMS or (w.isupper() and len(w) > 1) or re.search(r"[a-z][A-Z]|[-_]", w)]
    return set(words(" ".join(keys)))


def restore(entry, out):
    try:
        if entry.stat().st_size > MAX_TAKE_BYTES:
            return False
        with zipfile.ZipFile(entry) as archive:
            if len(archive.infolist()) != len(OUTPUTS) or any(
                item.compress_type != zipfile.ZIP_STORED or item.file_size != item.compress_size
                for item in archive.infolist()
            ):
                return False
            audio, timings, levels = (archive.read(name) for name in OUTPUTS)
        if (len(audio) <= 44 or audio[:4] != b"RIFF" or audio[8:12] != b"WAVE"
                or int.from_bytes(audio[4:8], "little") != len(audio) - 8):
            return False
        points, envelope = json.loads(timings), json.loads(levels)
        if not isinstance(points, list) or len(points) < 3 or points[0] != [0, 0]:
            return False
        if not all(isinstance(p, list) and len(p) == 2 and 0 <= p[0] <= 1
                   and math.isfinite(p[1]) and p[1] >= 0 for p in points):
            return False
        if not isinstance(envelope, list) or not envelope or not all(0 <= x <= 1 for x in envelope):
            return False
    except (OSError, zipfile.BadZipFile, KeyError, ValueError, TypeError, RuntimeError, OverflowError):
        return False
    Path(out).write_bytes(audio)
    Path(out + ".words.json").write_bytes(timings)
    Path(out + ".levels.json").write_bytes(levels)
    return True


def remember(entry, out):
    # Publish all three files together, even when two builds finish the same line concurrently.
    entry.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(dir=entry.parent) as tmp:
        part = Path(tmp) / entry.name
        with zipfile.ZipFile(part, "w") as archive:
            for name in OUTPUTS:
                archive.write(out if name == ".wav" else out + name, name)
        if part.stat().st_size <= MAX_TAKE_BYTES:
            part.replace(entry)


def trim_cache():
    entries = [(p.stat(), p) for p in VOICE_CACHE.glob("*.zip") if re.fullmatch(r"[0-9a-f]{64}", p.stem)]
    size = 0
    for stat, path in sorted(entries, key=lambda item: item[0].st_mtime_ns, reverse=True):
        size += stat.st_size
        if size > CACHE_BYTES:
            path.unlink(missing_ok=True)


def load_whisper():
    import torch
    from scipy.signal import resample_poly
    from transformers import pipeline
    torch.set_num_threads(max(1, min(6, (os.cpu_count() or 4) // 2)))
    asr = pipeline("automatic-speech-recognition", model=WHISPER, device="cpu")

    def hear(wav, sr):
        audio = resample_poly(wav, 16000, sr).astype("float32")
        return asr({"raw": audio, "sampling_rate": 16000}, return_timestamps="word")

    return hear


def voice_lines(jobs_path, generate, dots=True, *, voice_key=None):
    """generate(spoken_text, job) -> (mono samples as a torch tensor or NumPy array, sample_rate). Voices every job."""
    hear = None
    saved = False
    cache = voice_key is not None and os.environ.get("REEL_TTS_CACHE") != "0"
    for job in json.loads(Path(jobs_path).read_text(encoding="utf-8")):
        spoken = speakable(job["text"], dots)
        entry = None
        if cache:
            try:
                identity = [2, WHISPER, voice_key(job), job["voice"], job["text"], spoken]
                entry = VOICE_CACHE / (hashlib.sha256(json.dumps(identity).encode()).hexdigest() + ".zip")
            except (OSError, ImportError):
                cache = False
            if entry and restore(entry, job["out"]):
                print(f'{job["out"]}: cached verified take', flush=True)
                continue
        if hear is None:
            import numpy as np
            import soundfile as sf
            hear = load_whisper()

        want, keys, best = words(job["text"]), key_terms(job["text"]), None
        expected_numbers = numbers(want)
        pairs = {a + b: [a, b] for a, b in zip(want, want[1:])}
        for take in range(3):
            wav, sr = generate(spoken, job)
            wav = np.asarray(wav.detach().cpu() if hasattr(wav, "detach") else wav, dtype=np.float32).reshape(-1)
            take_result = hear(wav, sr)
            got = words(take_result["text"])
            chunks = take_result.get("chunks", [])
            got = [x for w in got for x in (pairs[w] if w not in want and w in pairs else [w])]
            err = distance(want, got) + len(keys - set(got))
            if expected_numbers != numbers(got):
                err += 1
            # A take can trail off into seconds of noise that Whisper ignores; one far longer than the words is a miss.
            long = wav.shape[-1] / sr > 0.6 * len(want) + 1.2
            err += 1 if long else 0
            if best is None or err < best[0]:
                best = (err, wav, sr, " ".join(got), chunks)
            if err <= 0.15:
                best = (0, wav, sr, " ".join(got), chunks)
                break
        err, wav, sr, heard, chunks = best
        # When each part of the line is spoken, as [fraction of the text, seconds] points; frames reveal on these.
        ends = [c["timestamp"][1] for c in chunks if c["timestamp"][1] is not None]
        if ends:  # cut anything after the last spoken word, plus a short tail
            wav = wav[: min(wav.shape[-1], int((max(ends) + 0.3) * sr))]
        sf.write(job["out"], wav, sr, subtype="FLOAT")
        # Measure only the chosen dry take. Music and other speakers must never drive the jaw.
        step = round(sr / 50)
        blocks = np.pad(wav, (0, -len(wav) % step)).reshape(-1, step)
        rms = np.sqrt(np.mean(blocks * blocks, axis=1))
        if rms.size:
            level = np.clip(rms / max(1e-5, np.percentile(rms, 95)), 0, 1)
            envelope = np.convolve(np.pad(level, 1), [0.25, 0.5, 0.25], mode="valid")
            Path(job["out"] + ".levels.json").write_text(json.dumps(np.round(envelope, 3).tolist()), encoding="utf-8")
        total, acc, points = sum(len(c["text"].strip()) + 1 for c in chunks) or 1, 0, [[0, 0]]
        for c in chunks:
            s, e = c["timestamp"]
            n = len(c["text"].strip()) + 1
            if s is not None:
                points.append([acc / total, s])
            acc += n
            if e is not None:
                points.append([acc / total, e])
        Path(job["out"] + ".words.json").write_text(json.dumps(points), encoding="utf-8")
        if entry and err == 0 and rms.size and len(points) >= 3:
            try:
                remember(entry, job["out"])
                saved = True
            except OSError:
                cache = False  # The cache is optional, including on read-only or full disks.
        note = "" if err == 0 else f'  (closest of {take + 1} takes heard: "{heard}")'
        print(f'{job["out"]}: {wav.shape[-1] / sr:.2f}s{note}', flush=True)
    if saved:
        try:
            trim_cache()
        except OSError:
            pass
