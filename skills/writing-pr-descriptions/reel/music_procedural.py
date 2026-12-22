# Procedural background music: the piece is written by code, then played on recorded instruments from a General MIDI
# SoundFont when --soundfont names one (setup.mjs fetches GeneralUser GS) and tinysoundfont is installed. Without
# them, or with --synth, every instrument is synthesised from code instead: no model, no download.
# Usage: python music_procedural.py <style> <seconds> <out.wav> [--seed S] [--cues 1.7:0.6,9.2] [--bpm N]
#        [--soundfont font.sf2] [--synth] [--take warm|tight|open] [--events score.json] [--analysis levels.json]
# Styles: jazz, lofi, garage, fighter, rocksteady, rumba (Congolese), powermetal, deephouse, techno, pop, funk, arcade
# (a game theme).
# The seed picks key, tempo, progressions, groove, fills, form, lead voice and the hook, so each PR gets its own piece.
# A piece is a short song: verses, a hook that returns note for note, a break, and a last hook with everything playing.
# The tempo bends a little so the song ends on a whole phrase. Bar 0 is the pickup; tune, chord loop, fills and sections
# all turn over together from bar 1.
# Cues are scene cuts as time[:transition seconds]. Every hit sits on the beat grid: a cut gets a cymbal on the nearest
# beat when that beat lands inside its sync window, otherwise a swell with no attack that rises into the cut.
import argparse
import functools
import hashlib
import inspect
import itertools
import json

import numpy as np
import scipy.io.wavfile as wavfile
import scipy.signal as sg
from scipy.ndimage import maximum_filter1d, uniform_filter1d

from tunes import compose, pick_tune, strain

SR = 44100
STYLES = ["jazz", "lofi", "garage", "fighter", "rocksteady", "rumba", "powermetal", "deephouse", "techno",
          "pop", "funk", "arcade", "medieval"]
TAKES = ("warm", "tight", "open")
ap = argparse.ArgumentParser()
ap.add_argument("style", choices=STYLES)
ap.add_argument("seconds", type=float)
ap.add_argument("out")
ap.add_argument("--seed", default="reel")
ap.add_argument("--cues", default="")
ap.add_argument("--bpm", type=float, default=0)
ap.add_argument("--events", default="", help="write the note and hit schedule here as JSON, for checking it")
ap.add_argument("--analysis", help="write stereo band levels of the dry parts, premaster and master as JSON")
ap.add_argument("--soundfont", default="", help="a General MIDI SoundFont to play the piece on")
ap.add_argument("--synth", action="store_true", help="synthesise every instrument, even when a SoundFont is given")
ap.add_argument("--take", choices=TAKES, help="override the seeded performance without changing the score")
ap.add_argument("--arc", default="", help="the story as JSON: scenes with energy and emotion, speech spans, and the music brief")
ap.add_argument("--tune", default="", help="play this tune from the songbook in tunes.py as written; none for the phrase generator")
A = ap.parse_args()
# The story, when the build gives one. Without it a piece plays its seeded song form, as before.
ARC = None
if A.arc:
    with open(A.arc, encoding="utf-8") as f:
        ARC = json.load(f)
# One stream per job, so a change to the drums never reshuffles the tune, and noise textures never shift either.
# var_rng is the player's hand: which cymbal sample a hit gets and how long it rings. It was added last, so the six
# streams before it, and every piece they write, are unchanged.
seed = hashlib.sha1(f"{A.style}:{A.seed}".encode()).digest()
spec_rng, drum_rng, lead_rng, keys_rng, hum_rng, noise_rng, var_rng = [
    np.random.default_rng(s) for s in np.random.SeedSequence(int.from_bytes(seed[:4], "big")).spawn(7)]
# Choose a whole ensemble once, using different bytes from the score. All take tables run warm, tight, open.
take = TAKES.index(A.take) if A.take else seed[4] % len(TAKES)
# Medieval rides the rumba's dance form (a lively strophic tune over a plucked accompaniment), re-dressed after
# Bayeux Brawlers: Dorian mode, no jazz chords, lute and harp, recorder and bagpipe, tabor and tambourine, a drone.
MEDIEVAL = A.style == "medieval"
if MEDIEVAL:
    A.style = "rumba"
N = int((A.seconds + 0.5) * SR)
cues = [(float(t), float(d or 0)) for t, _, d in (c.strip().partition(":") for c in A.cues.split(",") if c.strip())]


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def tvec(secs):
    return np.arange(int(secs * SR)) / SR


def sos_lp(fc, order=2):
    return sg.butter(order, fc / (SR / 2), "low", output="sos")


def sos_hp(fc, order=2):
    return sg.butter(order, fc / (SR / 2), "high", output="sos")


def sos_bp(lo, hi, order=2):
    return sg.butter(order, [lo / (SR / 2), hi / (SR / 2)], "band", output="sos")


def release(t, dur, r):
    return np.where(t < dur, 1.0, np.clip((dur + r - t) / r, 0, 1))


def rms(x):
    return np.sqrt(np.mean(x ** 2))


class Bus:
    """A stereo bus with constant-power panning. Recorded SoundFont notes carry per-preset calibrated trim and
    grouped channel rendering so dynamics, ghost notes, chord voicings and hi-hat chokes stay intact without
    blindly rescaling whole stems."""

    def __init__(self):
        self._x = np.zeros((N, 2))
        self.notes = []

    @property
    def x(self):
        if self.notes:
            self._x += recorded(self.notes)
            self.notes = []
        return self._x

    @x.setter
    def x(self, v):
        self._x = v

    def add(self, sig, at, gain=1.0, pan=0.0, to=None):
        i = int(at * SR)
        if i >= N or i + len(sig) <= 0:
            return
        x = self._x if to is None else to
        s = sig[max(0, -i):max(0, min(len(sig), N - i))] * gain
        p = float(np.clip(pan, -1.0, 1.0))
        a = (p + 1) * np.pi / 4
        j = max(0, i)
        x[j:j + len(s), 0] += s * np.cos(a)
        x[j:j + len(s), 1] += s * np.sin(a)

    def record(self, notes):
        self.notes.extend(notes)


# ---- instruments -------------------------------------------------------------------------------------------
def rhodes(f, dur, vel=0.6):
    t = tvec(dur + 1.0)
    mod = np.sin(2 * np.pi * f * t) * 1.65 * np.exp(-t / 0.34)
    tone = np.sin(2 * np.pi * f * t + mod) + 0.09 * np.sin(2 * np.pi * f * 7 * t) * np.exp(-t / 0.038)
    amp = (1 - np.exp(-t / 0.0035)) * np.exp(-t / (0.95 + 0.3 * dur)) * release(t, dur, 0.32)
    return vel * tone * amp


def vibes(f, dur, vel=0.5):
    t = tvec(dur + 1.4)
    tone = np.sin(2 * np.pi * f * t) + 0.28 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t / 0.28) \
        + 0.05 * np.sin(2 * np.pi * 10 * f * t) * np.exp(-t / 0.045)
    amp = (1 - np.exp(-t / 0.0025)) * np.exp(-t / 1.3) * (1 - 0.22 * (0.5 + 0.5 * np.sin(2 * np.pi * 5.4 * t)))
    return vel * tone * amp * release(t, dur + 0.55, 0.55)


def kalimba(f, dur, vel=0.35):
    """A warm thumb-piano / marimba mallet pluck with woody upper overtones that decay rapidly into a pure fundamental."""
    t = tvec(dur + 0.65)
    tone = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.62) + 0.26 * np.sin(2 * np.pi * 2.0 * f * t) * np.exp(-t / 0.24) \
        + 0.17 * np.sin(2 * np.pi * 2.98 * f * t) * np.exp(-t / 0.075) + 0.07 * np.sin(2 * np.pi * 5.12 * f * t) * np.exp(-t / 0.022)
    return vel * tone * (1 - np.exp(-t / 0.002)) * release(t, dur + 0.25, 0.25)


def upright(f, dur, vel=0.7):
    t = tvec(dur + 0.3)
    tone = sum(np.sin(2 * np.pi * f * k * t) / k ** 1.55 * np.exp(-t * (1.1 + 0.85 * k)) for k in range(1, 7))
    amp = (1 - np.exp(-t / 0.0045)) * np.exp(-t / 0.78) * release(t, dur, 0.09)
    return vel * tone * amp


def sub(f, dur, f_from=None, vel=0.8):
    t = tvec(dur + 0.1)
    f0 = f_from or f
    freq = f + (f0 - f) * np.exp(-t / 0.065)
    ph = np.cumsum(2 * np.pi * freq / SR)
    tone = np.sin(ph) + 0.16 * np.sin(2 * ph) + 0.05 * np.sin(3 * ph)
    if ST in ("deephouse", "techno", "garage"):
        bite = (0.48, 0.36, 0.26)[take] if ST == "deephouse" else 0.30
        tone += bite * (np.sin(2 * ph) + 0.55 * np.sin(3 * ph) + 0.25 * np.sin(4 * ph)) * np.exp(-t / (beat * 0.38))
    return vel * np.tanh(1.15 * tone) * (1 - np.exp(-t / 0.006)) * release(t, dur, 0.08)


def pluck(f, dur, vel=0.4):
    """A nylon-ish pluck: a bright attack whose upper partials die first."""
    t = tvec(dur + 0.8)
    tone = sum(np.sin(2 * np.pi * f * k * t) / k ** 1.3 * np.exp(-t * (2.4 + 2.1 * k)) for k in range(1, 8))
    return vel * tone * (1 - np.exp(-t / 0.002)) * release(t, dur + 0.3, 0.3)


def blsaw(ph, dt):
    """A band-limited saw (PolyBLEP) from a phase in cycles and its step per sample, so high notes carry no aliasing."""
    ph = ph % 1.0
    dt = np.broadcast_to(dt, ph.shape)
    y = 2 * ph - 1
    a, b = ph < dt, ph > 1 - dt
    x = ph[a] / dt[a]
    y[a] -= x + x - x * x - 1
    x = (ph[b] - 1) / dt[b]
    y[b] -= x * x + x + x + 1
    return y


def saw(f, t):
    return blsaw(t * f, f / SR)


def string(f, n, bright=0.5, t60=2.0, pick=0.2, edge=1.0):
    """A plucked string (Karplus-Strong): the pluck's shape goes round a delay line one period long and loses a little
    of its top end on every pass, so a note starts bright and mellows as it rings."""
    period = SR / f
    s0 = 0.5 - 0.42 * min(1.0, bright)
    L = int(period - s0)
    d = period - s0 - L
    w = np.exp(-2j * np.pi / period)
    taps = 10 ** (-3 * period / (t60 * SR)) / abs((1 - d + d * w) * (1 - s0 + s0 * w)) * np.convolve([1 - d, d], [1 - s0, s0])
    x = np.arange(L) / L
    tri = np.where(x < pick, x / pick, (1 - x) / (1 - pick)) - 0.5
    exc = (1 - edge) * 2 * tri + edge * (np.where(x < pick, 1.0, -pick / (1 - pick)) + 0.12 * noise_rng.uniform(-1, 1, L))
    exc -= exc.mean()
    ring = np.r_[0.0, 0.0, exc / np.max(np.abs(exc))]
    out = np.empty((n // L + 1) * L)
    for i in range(0, len(out), L):
        out[i:i + L] = ring[2:]
        nxt = taps[0] * ring[2:] + taps[1] * ring[1:-1] + taps[2] * ring[:-2]
        ring = np.r_[ring[-2:], nxt - nxt.mean()]
    return out[:n]


PAD_LP = sos_lp(1400)


def pad(freqs, dur, vel=0.3, bright=1400):
    t = tvec(dur + 1.0)
    tone = sum(saw(f * 2 ** (d / 1200), t) for f in freqs for d in (-8, 0, 7))
    bright *= (0.78, 1.0, 1.25)[take]
    tone = sg.sosfilt(PAD_LP if bright == 1400 else sos_lp(min(SR * 0.42, bright)), tone) / (3 * np.sqrt(len(freqs)))
    amp = (1 - np.exp(-t / 0.38)) * release(t, dur, 0.85)
    return vel * tone * amp


def dub_chord(freqs, dur, b=0, cutoff=1250, vel=0.34):
    """An analog saw/pulse chord stab through an envelope-swept 24 dB low-pass filter for dub techno and club house."""
    tail = beat * (0.85, 0.55, 1.15)[take]
    t = tvec(dur + tail)
    det = (0.0035, 0.0025, 0.0055)[take]
    tone = sum(saw(f * (1 - det), t) + saw(f * (1 + det), t) + 0.45 * (blsaw(t * f, f / SR) - blsaw(t * f - 0.48, f / SR))
               for f in freqs) / (2.4 * np.sqrt(len(freqs)))
    sweep = cutoff * (0.82, 0.68, 1.12)[take] * (0.85 + 0.45 * (b % max(2, P)) / max(1, P - 1))
    lo = sg.sosfilt(sos_lp(min(SR * 0.4, sweep * 0.42), 4), tone)
    hi = sg.sosfilt(sos_lp(min(SR * 0.42, sweep * 1.65), 4), tone) - lo
    env = (1 - np.exp(-t / 0.004)) * release(t, dur, tail)
    return vel * np.tanh(1.35 * (lo * np.exp(-t / (dur + 0.55 * tail)) + hi * np.exp(-t / (beat * 0.34)))) * env


FORMANTS = {
    "oo": [(280, 410), (760, 980), (2150, 2550)],
    "ah": [(640, 840), (1080, 1380), (2350, 2750)],
    "eh": [(480, 650), (1680, 2020), (2450, 2850)],
}
FORMANT_SOS = {v: [sos_bp(lo, hi) for lo, hi in bands] for v, bands in FORMANTS.items()}


def house_piano(f, dur, vel=0.2):
    """A short hammer/tine attack layered under the bright piano."""
    t = tvec(dur + 0.22)
    phase = 2 * np.pi * f * t
    tine = np.sin(phase + 1.8 * np.exp(-t / 0.065) * np.sin(phase * 2.003))
    hammer = np.sin(phase * 4.012) + 0.6 * np.sin(phase * 6.06)
    return vel * (tine + 0.34 * hammer * np.exp(-t / 0.035)) * (1 - np.exp(-t / 0.002)) \
        * np.exp(-t / 0.38) * release(t, dur, 0.20)


HAT_HP, SN_BP, CLAP_BP, BRUSH_BP, RIM_BP, RIDE_HP = sos_hp(7000), sos_bp(900, 5500), sos_bp(900, 2600), \
    sos_bp(1800, 6500), sos_bp(1400, 2600), sos_hp(3000)
HAT_DARK, SN_DARK, CYM_DARK, SWELL_DARK, SHAKER_BP = sos_lp(9500), sos_lp(2800), sos_lp(5500), sos_lp(3500), sos_bp(4500, 11000)
SOFT_RIDE_BP = sos_bp(2200, 6500)


def noise(secs):
    return noise_rng.standard_normal(int(secs * SR))


@functools.lru_cache(None)
def metal(secs, lo, hi, variant, scales=(1.0,)):
    """What a cymbal is made of: partials between lo and hi, near the odd harmonics of six oscillators tuned to no
    common pitch (the TR-808's cymbal bank), each pulled a few percent off so no oscillator's own pitch buzzes
    through, and levelled so that no few of them stand out as a chime. Unlike filtered noise it rings. Each variant
    is tuned a little apart, as two hits on one cymbal are; a second bank makes a denser wash. Unit RMS, and cached."""
    t = tvec(secs)
    rng = np.random.default_rng(variant)  # fixed phases per variant: these are samples, not part of the piece's seed
    out = np.zeros(len(t))
    for sc in scales:
        for f in (205.3, 304.4, 369.6, 522.7, 540.0, 800.0):
            f *= sc * (1 + 0.017 * variant)
            for k in range(int(lo / f) | 1, int(hi / f) + 1, 2):
                out += np.sin(2 * np.pi * (f * k * rng.uniform(0.975, 1.025) * t + rng.random())) / np.sqrt(f * k)
    return out / np.sqrt(np.mean(out ** 2))


def cymbal(n, lo, hi, scales=(1.0,), pool=1.0):
    """n samples of metal, cut from a random place in one of three variants, so no two hits are the same."""
    m = metal(pool, lo, hi, int(var_rng.integers(3)), scales)
    i = int(var_rng.integers(len(m) - n + 1))
    return m[i:i + n]


def hand():
    """How much longer or shorter than written this hit rings."""
    return var_rng.uniform(0.88, 1.14)


def kick(vel=1.0, punch=1.0):
    t = tvec(0.5)
    f = 46 + 90 * punch * np.exp(-t / 0.035)
    ph = np.cumsum(2 * np.pi * f / SR)
    body = np.sin(ph) * np.exp(-t / (0.28 * hand())) + 0.12 * np.sin(2 * ph) * np.exp(-t / 0.07)  # the head, and its overtone
    click = np.r_[noise(0.004) * 0.3, np.zeros(len(t) - int(0.004 * SR))]
    return vel * (body + click)


def drumhead(t, modes, bend=0.25):
    """A struck skin: a few modes that start sharp and settle as the head relaxes."""
    tune = hand() ** 0.25
    return sum(a * np.sin(np.cumsum(2 * np.pi * f * tune * (1 + bend * np.exp(-t / 0.012)) / SR)) * np.exp(-t / d) for f, a, d in modes)


def wires(t, vel, ring):
    """Snare wires: noise on its own envelope, a first rattle then a tail; a soft stroke is darker and shorter."""
    soft = min(1.0, max(0.3, vel / 0.35))
    w = sg.sosfilt(SN_BP, noise_rng.standard_normal(len(t)))
    w = soft * w + (1 - soft) * 1.6 * sg.sosfilt(SN_DARK, w)
    return w * (0.45 * np.exp(-t / 0.018) + 0.55 * np.exp(-t / (ring * (0.5 + 0.5 * soft) * hand())))


def snare(vel=0.6):
    t = tvec(0.3)
    return vel * (wires(t, vel, 0.11) + 0.55 * drumhead(t, ((185, 1.0, 0.075), (330, 0.45, 0.04))))


def clap(vel=0.6):
    t = tvec(0.35)
    gap = 0.011 * hand()
    env = sum(np.where(t >= o, np.exp(-(t - o) / 0.011), 0) for o in (0, gap, 2 * gap)) + 0.6 * np.where(t >= 0.03, np.exp(-(t - 0.03) / 0.12), 0)
    return vel * sg.sosfilt(CLAP_BP, noise(0.35)) * env


def hat(vel=0.3, open_=False):
    """A hi-hat: a stick tick, then metal. A soft stroke is darker; an open hat rings, then the pedal closes it."""
    t = tvec(0.5 if open_ else 0.09)
    src = cymbal(len(t), 6000, 16000, (1.0, 1.37)) + 0.45 * sg.sosfilt(HAT_HP, noise_rng.standard_normal(len(t)))
    soft = min(1.0, max(0.35, vel / 0.16))
    src = soft * src + (1 - soft) * 1.5 * sg.sosfilt(HAT_DARK, src)
    env = 0.3 * np.exp(-t / 0.01) + 0.7 * np.exp(-t / (0.17 * hand())) if open_ else \
        0.5 * np.exp(-t / 0.006) + 0.5 * np.exp(-t / (0.03 * hand()))
    return vel * src * env * (1 - np.exp(-t / 0.0003)) * np.clip((t[-1] - t) / 0.02, 0, 1)


def ride(vel=0.25):
    t = tvec(1.4)
    bell = sum(np.sin(2 * np.pi * f * t) for f in (3150, 4321, 5507, 6913)) / 4
    wash = 0.9 * cymbal(len(t), 3000, 13000, (1.0, 1.37), 2.4) + 0.3 * sg.sosfilt(RIDE_HP, noise(1.4))
    return vel * (0.6 * bell + 0.5 * wash) * (0.3 * np.exp(-t / 0.04) + 0.7 * np.exp(-t / (0.55 * hand()))) * (1 - np.exp(-t / 0.0003))


def soft_ride(vel=0.12):
    """A felt-mallet ride for the jazz: lower partials, the top end filtered off, a 4 ms attack and a short ring."""
    t = tvec(0.9)
    bell = sum(a * np.sin(2 * np.pi * f * t) for f, a in ((2140, 1.0), (2910, .7), (3620, .5), (4480, .3))) / 2.5
    wash = (0.3 * cymbal(len(t), 2200, 6500) + 0.55 * sg.sosfilt(SOFT_RIDE_BP, noise(0.9))) * 0.35
    return vel * (0.5 * bell + wash) * (1 - np.exp(-t / 0.004)) * np.exp(-t / (0.32 * hand()))


def riser(vel=0.12):
    """A cymbal swell that rises into a cut, brightening as it comes, and dies just after it. It has no attack, so it
    can sit off the grid."""
    t = tvec(0.95)
    src = 0.3 * cymbal(len(t), 2200, 9000, (1.0, 1.37), 2.4) + 0.55 * sg.sosfilt(SOFT_RIDE_BP, noise(0.95))
    k = np.clip(t / 0.8, 0, 1)
    env = np.where(t < 0.8, (t / 0.8) ** 2, np.clip(1 - (t - 0.8) / 0.15, 0, 1))
    return vel * (k * src + (1 - k) * 1.5 * sg.sosfilt(SWELL_DARK, src)) * env


def crash(vel=0.3):
    """A crash: a stick attack into a dense wash whose top end dies first."""
    t = tvec(2.2)
    src = 0.95 * cymbal(len(t), 2600, 15000, (1.0, 1.37), 2.4) + 0.6 * sg.sosfilt(RIDE_HP, noise(2.2))
    k = np.exp(-t / 0.4)
    body = k * src + (1 - k) * 1.4 * sg.sosfilt(CYM_DARK, src)
    return vel * body * (1 - np.exp(-t / 0.003)) * (0.3 * np.exp(-t / 0.1) + 0.7 * np.exp(-t / (0.75 * hand())))


def brush(vel=0.25):
    t = tvec(0.22)
    return vel * sg.sosfilt(BRUSH_BP, noise(0.22)) * (1 - np.exp(-t / 0.03)) * np.exp(-t / 0.08)


def rim(vel=0.35):
    """A cross-stick: the stick's click, then the wood and shell ringing for a few hundredths of a second. No hiss."""
    t = tvec(0.09)
    tune = hand() ** 0.2
    wood = sum(a * np.sin(2 * np.pi * f * tune * t) * np.exp(-t / d)
               for f, a, d in ((430, 0.45, 0.028), (1090, 1.0, 0.02), (1720, 0.7, 0.013), (2550, 0.35, 0.008)))
    click = sg.sosfilt(RIM_BP, noise_rng.standard_normal(len(t))) * np.exp(-t / 0.0025)
    return vel * 0.36 * (wood + 1.2 * click)


def shaker(vel=0.15):
    t = tvec(0.09)
    return vel * 1.5 * sg.sosfilt(SHAKER_BP, noise(0.09)) * (1 - np.exp(-t / 0.015)) * np.exp(-t / (0.03 * hand()))


def kick_tight(vel=1.0):
    t = tvec(0.22)
    f = 52 + 120 * np.exp(-t / 0.018)
    body = np.sin(np.cumsum(2 * np.pi * f / SR)) * np.exp(-t / 0.11)
    click = np.r_[sg.sosfilt(sos_hp(2000), noise(0.006)) * 0.6, np.zeros(len(t) - int(0.006 * SR))]
    return vel * np.tanh(1.6 * (body + click))


def snare_big(vel=0.7):
    t = tvec(0.45)
    return vel * np.tanh(1.4 * (wires(t, vel, 0.17) + 0.7 * drumhead(t, ((180, 1.0, 0.09), (295, 0.4, 0.05)))))


def kick_hard(vel=1.0):
    """A techno kick: a hard click, a fast pitch drop and a clipped body, for the rumble to sit under."""
    t = tvec(0.4)
    f = 48 + 160 * np.exp(-t / 0.02)
    body = np.sin(np.cumsum(2 * np.pi * f / SR)) * np.exp(-t / 0.2)
    click = np.r_[sg.sosfilt(sos_hp(2500), noise(0.005)) * 0.8, np.zeros(len(t) - int(0.005 * SR))]
    return vel * np.tanh(2.2 * (body + click))


def tom(f=110, vel=0.6):
    t = tvec(0.5)
    body = drumhead(t, ((f, 1.0, 0.22), (f * 1.59, 0.3, 0.08)), 0.5)
    return vel * np.tanh(1.3 * (body + 0.15 * sg.sosfilt(SN_BP, noise_rng.standard_normal(len(t))) * np.exp(-t / 0.03)))


def conga(f=260, vel=0.3, slap=False):
    """A conga: a pitched skin; a slap adds a crack and chokes the ring."""
    t = tvec(0.35)
    body = np.sin(np.cumsum(2 * np.pi * f * (1 + 0.15 * np.exp(-t / 0.01)) / SR)) * np.exp(-t / (0.05 if slap else 0.16))
    crack = sg.sosfilt(SN_BP, noise_rng.standard_normal(len(t))) * np.exp(-t / 0.012) * (0.7 if slap else 0.12)
    return vel * (body + crack)


def clave(vel=0.3):
    t = tvec(0.08)
    return vel * (np.sin(2 * np.pi * 2500 * t) + 0.3 * np.sin(2 * np.pi * 5100 * t)) * np.exp(-t / 0.018)


if MEDIEVAL:
    def conga(f=260, vel=0.3, slap=False):
        """A tabor: a low rope-tensioned skin with a snare string buzzing across it."""
        t = tvec(0.4)
        body = np.sin(np.cumsum(2 * np.pi * f * 0.55 * (1 + 0.2 * np.exp(-t / 0.012)) / SR)) * np.exp(-t / (0.07 if slap else 0.14))
        buzz = sg.sosfilt(SN_BP, noise_rng.standard_normal(len(t))) * np.exp(-t / 0.05) * (0.35 if slap else 0.18)
        return vel * 1.2 * (body + buzz)

    def clave(vel=0.3):
        """A tambourine: a shake of small jingles."""
        t = tvec(0.18)
        j = sum(np.sin(2 * np.pi * f * t) * np.exp(-t / 0.05) for f in (5200, 6900, 8300))
        return vel * 0.5 * (j / 3 + 0.4 * sg.sosfilt(sos_hp(6000), noise_rng.standard_normal(len(t))) * np.exp(-t / 0.04))


def dist_bass(f, dur, vel=0.6):
    t = tvec(dur + 0.03)
    tone = np.tanh(3 * (saw(f, t) + 0.7 * saw(f * 1.006, t)))
    tone = sg.sosfilt(sos_lp(1100), tone) + 0.5 * np.sin(2 * np.pi * f * t)
    return vel * tone * (1 - np.exp(-t / 0.003)) * release(t, dur, 0.03)


def bridge(freqs, t, muted):
    """Bridge pickup: short pick scrape, then damped strings into a high-gain preamp."""
    di = sum(string(f, len(t), 0.94, 0.46 if muted else 4.5, 0.16 + 0.025 * j, 0.84)
             for j, f in enumerate(freqs)) / np.sqrt(len(freqs))
    pick = sg.sosfilt(sos_bp(1700, 6200), noise_rng.standard_normal(len(t))) * np.exp(-t / 0.009)
    drive = sg.sosfilt(sos_hp(105), di + 0.16 * pick)
    return np.tanh(4.8 * drive)


def power(freqs, dur, vel=0.4):
    t = tvec(dur + 0.08)
    return vel * bridge(freqs, t, False) * (1 - np.exp(-t / 0.002)) * release(t, dur, 0.07)


def mute_gtr(freqs, dur, vel=0.38):
    """A tight palm-muted rhythm guitar chug: chunky low-mid transient with fast bridge-hand damping."""
    t = tvec(dur + 0.06)
    tone = bridge(freqs, t, True)
    damped = sg.sosfilt(sos_lp(1250), tone) + 0.85 * sg.sosfilt(sos_bp(1250, 4300), tone) * np.exp(-t / 0.045)
    return vel * damped * (1 - np.exp(-t / 0.0025)) * np.exp(-t / 0.14) * release(t, dur, 0.035)


def pulse(f, dur, vel=0.3):
    t = tvec(dur + 0.05)
    tone = blsaw(t * f, f / SR) - blsaw(t * f - (0.42, 0.28, 0.35)[take], f / SR)
    return vel * sg.sosfilt(sos_lp(5200), tone) * np.exp(-t / 0.16) * release(t, dur, 0.04)


def blip(f, vel=0.12):
    t = tvec(0.09)
    return vel * (np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.012)) * np.exp(-t / 0.026)


BASS_LP, BASS_DARK, PICKUP_LP = sos_lp(900), sos_lp(260), sos_lp(5000)


def ebass(f, dur, vel=0.7):
    """A round electric bass played with the thumb: a soft-plucked string with the tone rolled off, a little
    growl on the attack, sustained to the note's end."""
    t = tvec(dur + 0.12)
    tone = string(f, len(t), 0.0, 3.0, 0.3, 0.25)
    k = np.exp(-t / 0.3)
    tone = k * sg.sosfilt(BASS_LP, tone) + (1 - k) * sg.sosfilt(BASS_DARK, tone)
    return vel * 1.2 * np.tanh(1.5 * tone) * (1 - np.exp(-t / 0.005)) * np.exp(-t / 1.2) * release(t, dur, 0.06)


def guitar(f, dur, vel=0.4, bright=1.0):
    """A clean electric guitar: a picked string through a pickup, with a quick choke at the note's end."""
    t = tvec(dur + 0.5)
    tone = sg.sosfilt(PICKUP_LP, string(f, len(t), 0.5 * bright, min(2.5, max(0.8, 400 / f)), 0.18))
    return vel * 2.3 * min(1.6, max(1.0, (f / 250) ** 0.4)) * tone * (1 - np.exp(-t / 0.0015)) * release(t, dur, 0.06)


GTR_HP = sos_hp(220)


def strum(freqs, dur, vel=0.3, gap=0.005):
    """A chord strummed down the strings, a few milliseconds apart; a short dur is a choked skank."""
    out = np.zeros(len(tvec(dur + 0.5)) + int(gap * SR) * len(freqs))
    for j, f in enumerate(freqs):
        s = guitar(f, dur, 2 * vel / len(freqs), 1.35)
        out[j * int(gap * SR):j * int(gap * SR) + len(s)] += s
    return sg.sosfilt(GTR_HP, out)


def organ(freqs, dur, vel=0.3, bars_=(1, 0.8, 0.5, 0.3)):
    """A drawbar organ: four harmonics a note, a key click on the attack and a slow Leslie wobble."""
    t = tvec(dur + 0.08)
    wob = 1 + 0.0028 * np.sin(2 * np.pi * 6.1 * t)
    tone = sum(a * np.sin(2 * np.pi * h * np.cumsum(f * wob / SR)) for f in freqs for h, a in zip((1, 2, 3, 4), bars_)) / len(freqs)
    click = np.r_[sg.sosfilt(sos_hp(2800), noise(0.003)) * 0.16, np.zeros(len(t) - int(0.003 * SR))]
    return vel * (tone + click) * (1 - np.exp(-t / 0.004)) * release(t, dur, 0.05)


def tenor(f, dur, vel=0.3):
    """Single reed with a scooped attack, breath chiff and delayed vibrato."""
    t = tvec(dur + 0.12)
    vib = 1 + 0.005 * np.clip((t - 0.22) / 0.28, 0, 1) * np.sin(2 * np.pi * 5.1 * t)
    ph = np.cumsum(f * vib * (1 - 0.034 * np.exp(-t / 0.026)) / SR)
    raw = blsaw(ph, f / SR) - blsaw(ph - 0.42, f / SR)
    tone = sg.sosfilt(sos_bp(260, min(2500, f * 5.2)), raw)
    breath = sg.sosfilt(sos_bp(1200, 3400), noise_rng.standard_normal(len(t))) * 0.06 * np.exp(-t / 0.045)
    return vel * (tone + breath) * (1 - np.exp(-t / 0.026)) * release(t, dur, 0.09)


def vox(f, dur, vel=0.2):
    """A wordless singer: it slides up to the note, opens from "oo" to "ah", and adds vibrato only once a note is held."""
    t = tvec(dur + 0.22)
    vib = 0.006 * np.clip((t - 0.22) / 0.25, 0, 1) * np.sin(2 * np.pi * 5.3 * t)
    tone = sum(blsaw(np.cumsum(f * 2 ** (d / 1200) * (1 - 0.028 * np.exp(-t / 0.035) + vib) / SR), f / SR) for d in (-6, 6)) / 2
    tone += 0.10 * noise_rng.standard_normal(len(t))
    sung = {v: sum(w * sg.sosfilt(q, tone) for w, q in zip((1.0, 0.6, 0.3), FORMANT_SOS[v])) for v in ("oo", "ah")}
    k = np.clip(t / 0.14, 0, 1)
    return vel * 1.5 * ((1 - k) * sung["oo"] + k * sung["ah"]) * (1 - np.exp(-t / 0.018)) * release(t, dur, 0.16)


def house_pluck(f, dur, vel=0.2):
    """A short saw pluck whose filter snaps shut: the repeating figure of melodic and afro house."""
    t = tvec(dur + 0.25)
    tone = saw(f * 0.997, t) + saw(f * 1.003, t) + 0.5 * saw(f / 2, t)
    body = sg.sosfilt(sos_lp(min(SR * 0.4, 3.2 * f)), tone)
    edge = sg.sosfilt(sos_lp(min(SR * 0.42, (4200, 3200, 5200)[take])), tone) - body
    return vel * 0.5 * (body * np.exp(-t / 0.17) + edge * np.exp(-t / 0.055)) * (1 - np.exp(-t / 0.002)) * release(t, dur, 0.2)


def uplift(dur, vel=0.1):
    """Noise that climbs and brightens through the bar before a drop, and stops dead on it."""
    t = tvec(dur)
    k = t / dur
    src = noise_rng.standard_normal(len(t))
    low_, high = sg.sosfilt(sos_bp(500, 1800), src), sg.sosfilt(sos_bp(2500, 9000), src)
    return vel * k ** 2 * ((1 - k) * low_ * 1.6 + k * high) * np.clip((dur - t) / 0.01, 0, 1)


def arcade_brass(f, dur, vel=0.22):
    t = tvec(dur + 0.09)
    phase = 2 * np.pi * f * t
    mod = (0.55 + 1.65 * np.exp(-t / 0.12)) * np.sin(phase)
    tone = (np.sin(phase + mod) + np.sin(phase * 1.004 + mod)) * 0.5 + 0.30 * blsaw(f * t, f / SR)
    return vel * tone * (1 - np.exp(-t / 0.007)) * release(t, dur, 0.085)


def hook_lead(f, dur, vel=0.2):
    """A bright, singing lead: pulse and saw with a late vibrato."""
    t = tvec(dur + 0.12)
    ph = f * t + 0.0045 * f / 5.6 * np.sin(2 * np.pi * 5.6 * t) * np.clip((t - 0.16) / 0.2, 0, 1)
    dt = np.full(len(t), f / SR)
    x = 0.6 * blsaw(ph % 1, dt) + 0.5 * np.sin(2 * np.pi * ph)
    return vel * sg.sosfilt(sos_lp(min(5200, 7 * f)), x) * np.minimum(1, t / 0.006) * (0.65 + 0.35 * np.exp(-t / 0.18)) * release(t, dur, 0.1)


def hook_answer(f, dur, vel=0.2):
    """A round mallet or flute-like voice that answers or doubles the lead."""
    t = tvec(dur + 0.2)
    x = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t) * np.exp(-t / 0.2) + 0.12 * np.sin(6 * np.pi * f * t) * np.exp(-t / 0.08)
    return vel * x * np.minimum(1, t / 0.004) * (0.5 + 0.5 * np.exp(-t / 0.3)) * release(t, dur, 0.18)


def comp_chop(freqs, dur, vel=0.2):
    """Short rhythm chords: clavinet, piano or strummed guitar."""
    return strum(freqs, dur, vel, 0.003)


def comp_stab(freqs, dur, vel=0.2):
    """Held or punched section chords: brass, strings or organ."""
    return organ(freqs, dur, vel, (1, 0.55, 0.4, 0.25))


def lead_gtr(f, dur, vel=0.3, drive=4.2):
    """A singing overdriven lead: dual detuned oscillators into tube saturation and cabinet filtering."""
    t = tvec(dur + 0.12)
    vib = 1 + 0.007 * np.clip((t - 0.18) / 0.24, 0, 1) * np.sin(2 * np.pi * 5.6 * t)
    ph = np.cumsum(f * vib / SR)
    tone = np.tanh(drive * (blsaw(ph, f / SR) + 0.6 * blsaw(ph * 1.0035, f * 1.0035 / SR))) / min(1.0, drive)
    return vel * sg.sosfilt(sos_bp(320, 3900), tone) * (1 - np.exp(-t / 0.006)) * release(t, dur, 0.1)


def choir(freqs, dur, vel=0.3, vowel="ah"):
    """A choir pad: three detuned saws a note, each with its own slow vibrato, through the vowel formants."""
    t = tvec(dur + 0.8)
    tone = sum(blsaw(np.cumsum(f * 2 ** (d / 1200) * (1 + 0.0035 * np.sin(2 * np.pi * (4.6 + 0.3 * j) * t)) / SR), f / SR)
               for j, f in enumerate(freqs) for d in (-9, 0, 9))
    voice = sum(w * sg.sosfilt(s, tone) for w, s in zip((1.0, 0.72, 0.25), FORMANT_SOS[vowel])) / (3 * len(freqs))
    return vel * voice * (1 - np.exp(-t / 0.32)) * release(t, dur, 0.7) * 2.4


def acid(f, dur, cut=900, res=6.5, vel=0.3, accent=False, f_from=None):
    """A 303-style line: a saw through a resonant low-pass whose cutoff falls through each note; accents bite harder."""
    t = tvec(dur + 0.04)
    freq = f if f_from is None else f + (f_from - f) * np.exp(-t / 0.042)
    x = blsaw(np.cumsum(freq / SR + 0 * t), freq / SR)
    env = np.exp(-t / (0.095 if accent else 0.165))
    y, zi = np.zeros_like(x), np.zeros(2)
    for i in range(0, len(x), 64):
        w = 2 * np.pi * min(SR * 0.42, cut * (1 + (4.5 if accent else 2.8) * env[i])) / SR
        al, c = np.sin(w) / (2 * res), np.cos(w)
        bq, aq = np.array([(1 - c) / 2, 1 - c, (1 - c) / 2]), np.array([1 + al, -2 * c, 1 - al])
        y[i:i + 64], zi = sg.lfilter(bq / aq[0], aq / aq[0], x[i:i + 64], zi=zi)
    return vel * (1.28 if accent else 1) * np.tanh(1.55 * y) * (1 - np.exp(-t / 0.0025)) * release(t, dur, 0.025)


# ---- recorded instruments ----------------------------------------------------------------------------------
# Multi-bank GeneralUser GS voice assignments: (bank, preset, base_velocity, shortest_note_s, unit_scale, synth_blend).
# The song styles draw a lead pair (hook, answer) as (bank, preset): the hook must sound like one player throughout.
LEADS = {
    "pop": [((0, 80), (0, 12)), ((0, 12), (0, 80)), ((0, 81), (0, 11)), ((0, 4), (0, 78))],
    "funk": [((0, 61), (0, 4)), ((0, 65), (0, 61)), ((0, 81), (0, 61)), ((0, 66), (0, 4))],
    "arcade": [((0, 80), (0, 9)), ((0, 81), (0, 80)), ((0, 80), (0, 61))],
}
LEADS = LEADS.get(A.style, [((0, 80), (0, 12))])
LEAD_A, LEAD_B = LEADS[seed[5] % len(LEADS)]


def song_voices(bass, chop, stab, pad=(0, 48)):
    return {
        "ebass": (0, bass, 94, 0.07, 0.22, 0.0),
        "comp_chop": (0, chop, 88, 0.07, 0.20, 0.0),
        "comp_stab": (0, stab, 86, 0.10, 0.19, 0.0),
        "hook_lead": (*LEAD_A, 96, 0.08, 0.27, 0.0),
        "hook_answer": (*LEAD_B, 90, 0.08, 0.23, 0.0),
        "rhodes": (*pad, 74, 0.14, 0.19, 0.0),
    }


dh_mode = ("afro", "melodic")[seed[6] % 2] if A.style == "deephouse" else ""
# unit_scale normalises every preset's single-note sensitivity to match the synthesiser's fader scale so instrument
# hand-offs, call-and-response pairs and multi-instrument buses stay balanced without rescaling whole song stems.
VOICES = {
    "jazz": {
        "upright": (0, 32, 92, 0.0, 0.21, 0.0),
        ("rhodes", "keys"): ((0, 8, 11)[take], (4, 0, 4)[take], 72, 0.14, 0.24, 0.0),
        "rhodes": ((8, 0, 11)[take], (4, 4, 4)[take], 78, 0.14, 0.27, 0.0),
        "vibes": ((11, 0, 11)[take], 11, 84, 0.18, 0.29, 0.0),
        "guitar": (0, 26, 82, 0.12, 0.25, 0.0),
    },
    "lofi": {
        "ebass": (0, 33, 90, 0.0, 0.19, 0.0),
        ("rhodes", "keys"): ((8, 0, 11)[take], (4, 4, 4)[take], 70, 0.16, 0.24, 0.0),
        "rhodes": ((0, 8, 11)[take], (4, 5, 4)[take], 76, 0.14, 0.27, 0.0),
        "pluck": ((0, 0, 8)[take], (24, 26, 27)[take], 82, 0.12, 0.24, 0.0),
        "kalimba": (0, (108, 12, 108)[take], 84, 0.10, 0.23, 0.0),
    },
    "garage": {
        "ebass": ((8, 0, 8)[take], (39, 38, 39)[take], 88, 0.08, 0.16, 0.0),
        ("rhodes", "keys"): ((8, 11, 8)[take], (4, 4, 5)[take], 72, 0.14, 0.22, 0.0),
        "rhodes": ((11, 8, 11)[take], (4, 5, 4)[take], 78, 0.14, 0.25, 0.0),
        "kalimba": ((0, 11, 8)[take], (108, 11, 5)[take], 80, 0.10, 0.21, 0.0),
        "house_piano": (0, 1, 91, 0.09, 0.27, 0.38),
    },
    "fighter": {
        "dist_bass": ((0, 12, 11)[take], (34, 38, 38)[take], 96, 0.06, 0.23, 0.18),
    },
    "rocksteady": {
        "ebass": (0, (33, 33, 35)[take], 92, 0.08, 0.22, 0.0),
        "strum": ((8, 0, 12)[take], (28, 27, 27)[take], 88, 0.085, 0.19, 0.0),
        "rhodes": ((8, 0, 0)[take], (0, 0, 4)[take], 72, 0.10, 0.21, 0.0),
        ("organ", "keys"): ((8, 0, 8)[take], (17, 17, 16)[take], 72, 0.08, 0.16, 0.0),
        ("organ", "lead"): ((0, 8, 0)[take], (16, 16, 17)[take], 88, 0.10, 0.26, 0.0),
        "tenor": (0, 66, 86, 0.12, 0.28, 0.0),
        "guitar": (0, 26, 84, 0.10, 0.24, 0.0),
    },
    "rumba": {
        "ebass": (0, 33, 92, 0.08, 0.21, 0.0),
        ("guitar", "keys"): ((0, 0, 12)[take], (26, 24, 27)[take], 82, 0.10, 0.21, 0.0),
        ("guitar", "fx"): ((12, 0, 8)[take], (27, 27, 27)[take], 84, 0.10, 0.22, 0.0),
        "guitar": ((8, 0, 8)[take], (27, 27, 27)[take], 90, 0.09, 0.26, 0.0),
    },
    "powermetal": {
        "dist_bass": (0, 34, 98, 0.06, 0.23, 0.15),
        "choir": ((0, 11, 0)[take], (52, 49, 53)[take], 82, 0.25, 0.17, 0.0),
        "pulse": (0, (6, 90, 81)[take], 86, 0.08, 0.25, 0.22),
    },
    "deephouse": {
        "ebass": ((0, 8, 0)[take], (39, 39, 38)[take], 90, 0.08, 0.16, 0.0),
        "vox": (0, (54, 85, 53)[take], 88, 0.12, 0.17, 0.75),
        "house_pluck": (0, (108, 12, 108)[take], 84, 0.08, 0.15, 0.8) if dh_mode == "afro" else (0, (81, 90, 46)[take], 78, 0.08, 0.10, 0.9),
    },
    "techno": {
        "ebass": (11, 38, 90, 0.08, 0.18, 0.0),
        "organ": ((8, 11, 0)[take], (16, 81, 91)[take], 78, 0.10, 0.18, 0.0),
    },
    "pop": song_voices((33, 38, 39)[take], (0, 1, 0)[take], (50, 48, 89)[take]),
    "funk": song_voices((36, 33, 37)[take], (7, 28, 7)[take], 61, (0, 4)),
    "arcade": song_voices((38, 34, 39)[take], (80, 28, 81)[take], (62, 61, 48)[take]),
}[A.style]
if MEDIEVAL:
    # General MIDI: acoustic bass, nylon (the lute), harp, bagpipe.
    VOICES = {
        "ebass": (0, 32, 90, 0.08, 0.21, 0.0),
        ("guitar", "keys"): (0, 46, 84, 0.10, 0.21, 0.0),
        ("guitar", "fx"): (0, 109, 70, 0.10, 0.22, 0.0),
        "guitar": (0, 24, 92, 0.09, 0.26, 0.0),
    }

# Drum kits in bank 120: never use kit 24 (Simmons 1980s electronic toms/snare) or kit 25 keys 41-50 / 62-64
# (mapped to 187 Hz / 750 Hz test-tone sines in GeneralUser GS). Acoustic percussion routes cleanly to PERC_KIT.
KIT = {
    "jazz": (40, 32, 32), "lofi": (0, 8, 8), "garage": (26, 25, 26), "fighter": (16, 26, 16),
    "rocksteady": (0, 0, 8), "rumba": (0, 1, 8), "powermetal": (16, 16, 8), "deephouse": (26, 25, 26),
    "techno": (25, 26, 26), "pop": (0, 16, 8), "funk": (0, 0, 8), "arcade": (16, 26, 16),
}[A.style][take]
KIT_BANK, BRUSH_KIT, PERC_KIT = 120, 40, (8 if KIT == 8 else 0)
ELEC_KIT = KIT in (25, 26)
# (gm_key, base_vel, vel_slope, trim): calibrated against measured GeneralUser GS drum sample RMS/peaks.
DRUMS = {
    "kick": (36, 52, 68, 1.55 if ELEC_KIT else 1.85),
    "kick_tight": (36, 56, 66, 1.65),
    "kick_hard": (36, 62, 62, 1.72),
    "rim": (37, 42, 180, 1.35),
    "snare": (40 if KIT == 25 else 38, 44, 155, 1.95),
    "snare_big": (38, 50, 132, 1.85),
    "clap": (39, 52, 165, 1.95),
    "hat": (42, 51, 310, 2.20),
    "ride": (51, 72, 290, 3.70),
    "soft_ride": (51, 71, 290, 3.60),
    "crash": (49, 50, 175, 1.25),
    "brush": (39, 53, 195, 2.15),
    "shaker": (82, 53, 340, 1.45),
    "tom": (45, 58, 75, 1.55),
    "conga": (63, 44, 180, 1.35),
    "clave": (75, 50, 210, 1.20),
}

SF = None
if A.soundfont and not A.synth:
    try:
        import tinysoundfont
        tinysoundfont.Synth(samplerate=SR).sfload(A.soundfont)
        SF = A.soundfont
    except Exception as e:
        print(f"recorded instruments unavailable ({type(e).__name__}: {e}); synthesising instead")


@functools.lru_cache(None)
def preset_rms(bank, preset, base_vel):
    """Measure one reference note on the loaded SoundFont so every preset's acoustic sensitivity is known."""
    s = tinysoundfont.Synth(samplerate=SR)
    fid = s.sfload(SF)
    s.program_select(0, fid, bank, preset, False)
    ref_key = 41 if 32 <= preset <= 39 else 62
    s.noteon(0, ref_key, int(base_vel))
    b1 = np.frombuffer(s.generate_simple(int(0.55 * SR)), np.float32)
    s.noteoff(0, ref_key)
    b2 = np.frombuffer(s.generate_simple(int(0.25 * SR)), np.float32)
    x = np.concatenate([b1, b2]).reshape(-1, 2)
    return max(float(np.sqrt(np.mean(x ** 2))), 1e-4)


class Tagged(np.ndarray):
    """A synthesised note that remembers which instrument made it, with what arguments and how hard (vel)."""


def tagged(fn):
    params = inspect.signature(fn)

    @functools.wraps(fn)
    def call(*a, **k):
        out = np.asarray(fn(*a, **k)).view(Tagged)
        bound = params.bind(*a, **k)
        bound.apply_defaults()
        out.meta = (fn.__name__, a, float(bound.arguments.get("vel", 1.0)))
        return out
    return call


if SF:
    for _name in {v if isinstance(v, str) else v[0] for v in VOICES}:
        if _name in globals():
            globals()[_name] = tagged(globals()[_name])


def voiced(sig, part, t, pan, level, voices):
    """Return (SoundFont note tuples, synth_blend_ratio) for a tagged note, or (None, 1.0) when purely synthesised."""
    name, a, sig_vel = getattr(sig, "meta", (None, None, 1.0))
    voice = VOICES.get((name, part)) or VOICES.get(name)
    if not voice:
        return None, 1.0
    bank, preset, base_vel, shortest, unit_scale, blend = voice
    freqs = a[0] if isinstance(a[0], (list, tuple)) else [a[0]]
    dur = float(a[1])
    # Map musical dynamics onto MIDI velocity's quadratic curve so accents open the SF2 filter naturally while
    # preset trim stays constant per voice, avoiding redundant Synth allocations.
    dyn = max(0.03, level * sig_vel / 0.20)
    vel_lin = float(np.clip(base_vel * np.sqrt(dyn), 24.0, 122.0))
    vel = float(np.clip(vel_lin + var_rng.normal(0, 1.5), 16.0, 126.0))
    residual = (base_vel * np.sqrt(dyn) / vel_lin) ** 2
    raw_trim = (unit_scale * 0.20 / (preset_rms(bank, preset, base_vel) * np.sqrt(voices * len(freqs)))) * residual
    trim = float(2.0 ** (round(np.log2(np.clip(raw_trim, 0.05, 14.0)) * 12) / 12))
    gap = 0.0055 if name == "strum" else 0.0
    notes = [(t + gap * j, bank, preset, False, float(np.clip(pan, -1, 1)),
              int(np.clip(round(69 + 12 * np.log2(max(20.0, f) / 440.0)), 21, 108)), vel, max(shortest, dur), trim)
             for j, f in enumerate(freqs)]
    if name == "tenor" and dur >= 0.32:
        notes.append((t + 0.014, 0, 57, False, -pan, notes[0][5] - 12, vel, dur * 0.86,
                      trim * 0.42 * preset_rms(bank, preset, base_vel) / preset_rms(0, 57, base_vel)))
    return notes, blend


def struck(name, a, level, t, pan):
    """Return a calibrated SoundFont drum note tuple, routing percussion away from electronic test-tone keys."""
    if name not in DRUMS:
        return None
    key, base, slope, trim = DRUMS[name]
    kit = BRUSH_KIT if name == "brush" else PERC_KIT if (ELEC_KIT and name in ("conga", "clave", "shaker", "tom", "ride", "soft_ride")) else KIT
    if name == "hat" and len(a) > 1 and a[1]:
        key = 46
    elif name == "brush" and a[0] * level < 0.18:
        key = 38  # gentle brush tap for ghost notes; accented strokes use crisp slap on key 39
    elif name == "tom":
        key = 50 if a[0] >= 200 else 48 if a[0] >= 165 else 45 if a[0] >= 125 else 43
    elif name == "conga":
        key = 62 if len(a) > 2 and a[2] else 63 if a[0] >= 240 else 64
    if kit == 25 and (41 <= key <= 50 or 62 <= key <= 64):
        kit = PERC_KIT
    raw_v = a[1] if name in ("tom", "conga") else a[0]
    vel = float(np.clip(base + slope * raw_v * level + var_rng.normal(0, 1.8), 16, 126))
    return [(t, KIT_BANK, kit, True, float(np.clip(pan, -1, 1)), key, vel, None, trim)]


def recorded(notes):
    """Render SoundFont notes grouped by (bank, preset, is_kit, rounded_trim) so every voice gets exact floating-point
    calibration, stereo panning never exhausts 16 MIDI channels, and closed hi-hats choke open ones on the same channel."""
    out = np.zeros((N, 2), np.float64)
    groups = {}
    for n in notes:
        t, bank, preset, kit, pan, key, vel, dur, trim = n
        q_trim = round(float(trim), 3) if kit else round(float(trim), 2)
        groups.setdefault((bank, preset, kit, q_trim), []).append(n)
    for (bank, preset, kit, q_trim), gnotes in groups.items():
        if q_trim <= 0:
            continue
        synth = tinysoundfont.Synth(samplerate=SR)
        font, chans, acts = synth.sfload(SF), {}, []
        for t, _, _, _, pan, key, vel, dur, _ in gnotes:
            p_key = round(pan, 2)
            if p_key not in chans and len(chans) < 16:
                ch = len(chans)
                chans[p_key] = ch
                synth.program_select(ch, font, bank, preset, kit)
                synth.control_change(ch, 10, int(round(64 + 63 * np.clip(pan, -1, 1))))
            ch = chans.get(p_key, 0)
            acts.append((max(0.0, t), 1, ch, key, int(min(127, max(1, round(vel))))))
            if dur is not None:
                acts.append((max(0.0, t) + dur, 0, ch, key, 0))
                if not kit and preset in (57, 66):
                    # These monophonic horns have dedicated channels. Reset the wheel on release.
                    for dt in np.arange(0, dur, 0.012):
                        cents = -54 * np.exp(-dt / 0.027) + 12 * np.clip((dt - 0.20) / 0.23, 0, 1) * np.sin(32 * dt)
                        acts.append((max(0.0, t) + dt, 2, ch, key, int(8192 + cents * 40.96)))
        buf, pos = np.zeros((N, 2), np.float32), 0
        for t, on, ch, key, vel in sorted(acts, key=lambda x: x[:2]) + [(N / SR, 0, 0, 0, 0)]:
            i = min(N, int(t * SR))
            if i > pos:
                buf[pos:i] = np.frombuffer(synth.generate_simple(i - pos), np.float32).reshape(-1, 2)
                pos = i
            if i >= N:
                break
            if on == 2:
                synth.pitchbend(ch, vel)
            elif on:
                synth.noteon(ch, key, vel)
            else:
                synth.noteoff(ch, key)
                if not kit and preset in (57, 66):
                    synth.pitchbend(ch, 8192)
        out += buf.astype(np.float64) * q_trim
    return out


# ---- effects -----------------------------------------------------------------------------------------------
def reverb(x, secs=1.8, wet=0.22, tone=5000):
    """Moorer-style stereo studio reverb: discrete prime-spaced early reflections plus a decorrelated velvet-dense
    tail with frequency-dependent air absorption (highs decay faster than mids), high-passed clear of kick/sub."""
    t = tvec(secs)
    out = np.zeros_like(x)
    if wet == 1:
        # Techno's wet-only warehouse sub-rumble.
        filt = sos_lp(tone)
        for c in range(2):
            ir = sg.sosfilt(filt, noise_rng.standard_normal(len(t)) * np.exp(-t / (secs / 4.5)))
            ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
            out[:, c] = sg.fftconvolve(x[:, c], ir)[:N]
        return out
    send = wet * (0.88, 0.58, 1.15)[take]
    top = min(SR * 0.42, tone * (0.82, 0.96, 1.12)[take])
    er_taps = (((0.009, 0.42), (0.017, -0.30), (0.027, 0.24), (0.039, -0.18)),
               ((0.012, -0.40), (0.021, 0.31), (0.031, -0.23), (0.043, 0.17)))
    for c in range(2):
        raw = noise_rng.standard_normal(len(t))
        pre = np.minimum(1.0, t / 0.016)
        warm = sg.sosfilt(sos_bp(185, min(2400, top * 0.72)), raw) * np.exp(-t / (secs / 4.2))
        air = sg.sosfilt(sos_bp(min(2200, top * 0.65), top), raw) * np.exp(-t / (secs / 8.8))
        ir = pre * (warm + 0.55 * air)
        for d_s, g in er_taps[c]:
            idx = int(d_s * SR)
            if idx < len(ir):
                ir[idx] += g * 0.35
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
        src = 0.78 * x[:, c] + 0.22 * x[:, 1 - c]
        out[:, c] = sg.fftconvolve(src, ir)[:N]
    return x * (1 - 0.35 * send) + out * send


def room(x, wet=0.14, secs=0.28):
    """Tight studio drum room: short early-reflection ambience kept above 320 Hz so kicks stay punchy."""
    t = tvec(secs)
    out = np.zeros_like(x)
    for c in range(2):
        raw = noise_rng.standard_normal(len(t))
        ir = sg.sosfilt(sos_bp(320, 6800), raw) * np.exp(-t / (secs / 4.8))
        for d_s, g in ((0.006 + 0.002 * c, 0.5), (0.013 + 0.003 * (1 - c), -0.32)):
            idx = int(d_s * SR)
            if idx < len(ir):
                ir[idx] += g * 0.4
        ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
        out[:, c] = sg.fftconvolve(x[:, c], ir)[:N]
    return x + wet * out


def widen(x, depth_ms=3.0, rate=0.48, amount=0.32):
    """Roland Dimension-style quadrature stereo chorus on >220 Hz: smooth opposite-phase modulated micro-delays
    give lush width without slapback comb filtering, while bass stays phase-locked in the centre."""
    if amount <= 0:
        return x
    hi = sg.sosfilt(sos_hp(220), x, axis=0)
    t = np.arange(N) / SR
    base = np.arange(N, dtype=np.float64)
    wet = np.zeros_like(x)
    for c, phase in enumerate((0.0, np.pi / 2)):
        mod_s = 0.0058 + (depth_ms * 0.001) * np.sin(2 * np.pi * rate * t + phase)
        idx = np.clip(base - mod_s * SR, 0, N - 1)
        wet[:, c] = np.interp(idx, base, hi[:, 1 - c])
    return x + amount * wet


def spread(x, delay, amount):
    """Backwards-compatible stereo widener routed through smooth quadrature chorus instead of dry slapback."""
    return widen(x, depth_ms=max(1.8, min(4.5, delay * 95.0)), rate=0.46, amount=amount)


def tape_delay(x, delay_s, feedback=0.46, wet=0.30, pingpong=True, lo=240, hi=2500):
    """Multi-tap analog tape echo: each repeat loses low mud and top sheen and saturates gently, bouncing L/R."""
    if wet <= 0:
        return x
    d = max(1, int(delay_s * SR))
    filt = sos_bp(lo, min(SR * 0.42, hi))
    echo = np.zeros_like(x)
    cur = sg.sosfilt(filt, x, axis=0)
    gain = 1.0
    for step_i in range(1, 6):
        shift = step_i * d
        if shift >= N:
            break
        cur = np.tanh(1.22 * sg.sosfilt(filt, cur, axis=0)) / 1.22
        pan_src = cur[:-shift, ::-1] if (pingpong and step_i % 2 == 1) else cur[:-shift]
        echo[shift:] += gain * pan_src
        gain *= feedback
    return x + wet * echo


def cab_sim(x):
    """Power amp, cone breakup and short, polarity-inverted cabinet reflections."""
    y = sg.sosfilt(sos_hp(95, 2), x, axis=0)
    bite = sg.sosfilt(sos_bp(1350, 3200), y, axis=0) * 0.58
    cone = sg.sosfilt(sos_lp(5600, 4), np.tanh(1.85 * (y + bite)) / 1.85, axis=0)
    cone[19:] -= 0.16 * cone[:-19].copy()
    cone[43:] += 0.09 * cone[:-43].copy()
    return cone


def limit(x, crest=4.0, hold=0.022):
    """Hold a bus's peaks to crest times its RMS without pumping quiet gaps."""
    peak = maximum_filter1d(np.max(np.abs(x), axis=1), int(hold * SR))
    gain = np.minimum(1.0, crest * np.sqrt(np.mean(x ** 2)) / (peak + 1e-9))
    return x * uniform_filter1d(gain, max(1, int(hold * SR / 2)))[:, None]


def balance(x):
    """Gentle, static broad bells for bass-heavy takes. Never chase the level between notes."""
    if len(x) < SR:
        return x
    f, p = sg.welch(x, SR, nperseg=4096, axis=0)
    p = p.mean(axis=1)

    def energy(lo, hi):
        return 10 * np.log10(1e-15 + p[(f >= lo) & (f < hi)].sum())

    low_mid = energy(90, 250)
    dark = 8.0 if ST == "lofi" else 0.0
    presence = low_mid - energy(1000, 4000) - 7.5 - dark
    air = low_mid - energy(4000, 12000) - 10.0 - dark
    cut = np.clip(min(presence, air) * 0.48, -1, 3)
    bells = [(165, 0.92, -cut), (2050, 0.58, np.clip(presence - cut, -3, 5.5)),
             (7400, 0.83, np.clip(air - cut, -3, 5))]
    sos = []
    for frequency, q, db in bells:
        w = 2 * np.pi * frequency / SR
        a, alpha, c = 10 ** (db / 40), np.sin(w) / (2 * q), -2 * np.cos(w)
        sos.append(np.array([1 + alpha * a, c, 1 - alpha * a, 1 + alpha / a, c, 1 - alpha / a]) / (1 + alpha / a))
    return sg.sosfilt(sos, x, axis=0)


def lufs(x):
    """BS.1770 integrated loudness of a stereo signal, gated, in LUFS."""
    weight = [[1.53084123, -2.65098000, 1.16907908, 1, -1.66365511, 0.71259543],
              [1, -2, 1, 1, -1.98916967, 0.98919904]]
    step = SR // 10
    energy = np.sum(sg.sosfilt(weight, x, axis=0) ** 2, axis=1)
    if len(x) >= 4 * step:
        chunks = energy[:len(x) // step * step].reshape(-1, step).mean(axis=1)
        blocks = np.convolve(chunks, np.ones(4) / 4, mode="valid")
    else:
        blocks = np.array([energy.mean()])
    active = blocks[blocks > 10 ** ((-70 + 0.691) / 10)]
    if not len(active):
        return -70.0
    gated = active[active > active.mean() / 10]
    return float(-0.691 + 10 * np.log10(gated.mean()))


def smooth_gain(g, attack, release):
    """Follow a gain curve down in `attack` seconds and back up in `release`, at a 1 ms step (one pole each way)."""
    step = SR // 1000
    n = -(-len(g) // step)
    blocks = np.pad(g, (0, n * step - len(g)), constant_values=1).reshape(n, step).min(axis=1)
    a, r = np.exp(-1 / (attack * 1000)), np.exp(-1 / (release * 1000))
    out, y = np.empty(n), 1.0
    for k, v in enumerate(blocks):
        y = a * y + (1 - a) * v if v < y else r * y + (1 - r) * v
        out[k] = y
    return np.interp(np.arange(len(g)), np.arange(n) * step + step / 2, out)


def master(x, target=-14.0, ceiling_db=-1.0):
    """Mastering for a bed that sits under a voice: a 28 Hz high-pass, the bass made mono below 120 Hz so it survives
    phone speakers, gentle glue compression (2:1, at most 3 dB), loudness to -14 LUFS, then a look-ahead limiter that
    holds true peaks (4x oversampled) under -1 dBTP. No clipping or saturation of the whole mix."""
    x = sg.sosfilt(sos_hp(28, 2), x, axis=0)
    mid, side = (x[:, 0] + x[:, 1]) / 2, sg.sosfilt(sos_hp(120, 2), (x[:, 0] - x[:, 1]) / 2)
    x = np.stack([mid + side, mid - side], axis=1)
    level = 10 * np.log10(uniform_filter1d(np.mean(x ** 2, axis=1), int(0.05 * SR)) + 1e-12)
    loud = level[level > level.max() - 30]
    if len(loud):
        thr = float(np.percentile(loud, 70))
        cut = np.minimum(3.0, np.maximum(0.0, level - thr) * 0.5)
        x = x * smooth_gain(10 ** (-cut / 20), 0.03, 0.25)[:, None]
    gain = 10 ** ((target - lufs(x)) / 20) if lufs(x) > -69 else 1.0
    y = x * gain
    ceiling = 10 ** (ceiling_db / 20)
    for _ in range(2):  # a second pass catches inter-sample peaks the first gain curve left behind
        over = sg.resample_poly(y, 4, 1, axis=0)
        peak = np.abs(over).max(axis=1).reshape(-1, 4).max(axis=1)[:len(y)]
        need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-9))
        look = int(0.005 * SR)
        need = np.concatenate([need[look:], np.ones(look)])  # look ahead: start pulling down before the peak arrives
        need = -maximum_filter1d(-need, look * 2 + 1)
        y = y * smooth_gain(need, 0.002, 0.08)[:, None]
    return np.clip(y, -ceiling, ceiling)


def duck(x, times, depth=0.55, rel=0.2):
    """Click-free sidechain ducking with a 6 ms half-cosine pre-ramp before each kick transient."""
    g = np.ones(N)
    ramp = max(1, int(0.006 * SR))
    cos_down = 0.5 * (1 + np.cos(np.linspace(0, np.pi, ramp)))
    rel_len = min(N, int(rel * 5.5 * SR))
    rel_curve = 1.0 - depth * np.exp(-np.arange(rel_len) / (rel * SR))
    for k in times:
        i = int(k * SR)
        if 0 <= i < N:
            s0 = max(0, i - ramp)
            r_seg = cos_down[ramp - (i - s0):]
            g[s0:i] = np.minimum(g[s0:i], 1.0 - depth * (1.0 - r_seg))
            e1 = min(N, i + rel_len)
            g[i:e1] = np.minimum(g[i:e1], rel_curve[:e1 - i])
    return x * g[:, None]


def lofi_tape(x):
    """Warm cassette/SP-404 tape colour: subtle analog wow, head roll-off and soft dust."""
    t = np.arange(N) / SR
    idx = np.clip(np.arange(N) + SR * (0.00075 * np.sin(2 * np.pi * 0.42 * t) + 0.00018 * np.sin(2 * np.pi * 5.7 * t)), 0, N - 1)
    x = np.stack([np.interp(idx, np.arange(N), x[:, c]) for c in range(2)], axis=1)
    x = sg.sosfilt(sos_lp(9300, 2), x, axis=0)
    x = np.tanh(x * 1.38) / 1.38
    crackle = (noise_rng.random(N) < 0.00035) * noise_rng.standard_normal(N) * 0.055
    hiss = sg.sosfilt(sos_bp(900, 5200), noise_rng.standard_normal(N)) * 0.0018
    return x + sg.sosfilt(sos_bp(1400, 4800), crackle)[:, None] + hiss[:, None]


# ---- harmony -----------------------------------------------------------------------------------------------
VOICING = {  # rootless and close voicings above the Low-Interval Limit: the harmonic colour of each style
    "maj9": [4, 7, 11, 14], "m9": [3, 7, 10, 14], "13": [4, 10, 14, 21], "7#9": [4, 10, 15, 19],
    "m11": [3, 10, 14, 17], "add9": [2, 4, 7, 12], "6/9": [4, 9, 14, 19], "sus4": [5, 7, 10, 14],
    "5": [7, 12], "maj": [4, 7, 12], "min": [3, 7, 12], "7": [4, 7, 10, 12], "m7": [3, 7, 10, 12],
    "funk9": [4, 10, 14], "funkm9": [3, 10, 14],  # three notes leave the fifth to the bass
}
# Progressions grounded in the Circle of Fifths, ii-V-I turnarounds, backdoor cadences and modal rock/club cycles.
PROGRESSIONS = {
    "jazz": [
        [(0, "maj9"), (9, "m9"), (2, "m9"), (7, "13")],       # I - vi - ii - V (Circle of Fifths)
        [(2, "m9"), (7, "13"), (0, "maj9"), (0, "6/9")],      # ii - V - I turnaround
        [(4, "m9"), (9, "13"), (2, "m9"), (7, "13")],         # iii - VI7 - ii - V7 (descending fifths)
        [(5, "maj9"), (10, "13"), (0, "maj9"), (9, "m9")],    # IV - bVII9 - I - vi (backdoor cadence)
        [(0, "maj9"), (5, "13"), (4, "m9"), (9, "7#9")],      # I - IV13 - iii - VI7#9
        [(2, "m9"), (7, "sus4"), (7, "13"), (0, "6/9")],      # ii - Vsus4 - V13 - I6/9
        [(0, "6/9"), (4, "m9"), (5, "maj9"), (7, "13")],      # I - iii - IV - V13
        [(9, "m9"), (2, "m9"), (5, "maj9"), (4, "7#9")],      # vi - ii - IV - III7#9
    ],
    "lofi": [
        [(5, "maj9"), (4, "7#9"), (9, "m9"), (7, "m11")],     # IVmaj9 - III7#9 - vi9 - v11 (Nujabes/Tokyo soul)
        [(2, "m9"), (7, "13"), (0, "maj9"), (9, "m9")],       # ii9 - V13 - Imaj9 - vi9 (Circle of Fifths)
        [(5, "maj9"), (7, "sus4"), (4, "m9"), (9, "m9")],     # IV - Vsus4 - iii - vi (Royal Road / Koakuma)
        [(9, "m9"), (2, "m9"), (7, "13"), (0, "6/9")],        # vi - ii - V - I
        [(0, "maj9"), (9, "7#9"), (2, "m9"), (10, "13")],     # I - VI7#9 - ii - bVII13 (tritone/backdoor)
        [(5, "maj9"), (5, "m9"), (0, "maj9"), (9, "m9")],     # IV - iv (modal borrow) - I - vi
        [(2, "m11"), (4, "m9"), (5, "maj9"), (7, "sus4")],    # ii11 - iii9 - IVmaj9 - Vsus4
        [(0, "6/9"), (4, "7#9"), (9, "m9"), (5, "maj9")],     # I6/9 - III7#9 - vi9 - IVmaj9
    ],
    "garage": [
        [(0, "m9"), (8, "maj9"), (3, "maj9"), (10, "add9")],  # i9 - bVImaj9 - bIIImaj9 - bVII
        [(0, "m11"), (5, "m9"), (8, "maj9"), (7, "7#9")],     # i11 - iv9 - bVImaj9 - V7#9
        [(5, "m9"), (10, "13"), (3, "maj9"), (8, "maj9")],    # iv - bVII - bIII - bVI (minor Circle of Fifths)
        [(8, "maj9"), (7, "7#9"), (0, "m9"), (10, "m11")],    # bVImaj9 - V7#9 - i9 - v/bVII
        [(0, "m9"), (10, "add9"), (5, "m11"), (8, "maj9")],   # i9 - bVII - iv11 - bVImaj9
        [(5, "m9"), (8, "maj9"), (0, "m11"), (7, "7#9")],     # iv9 - bVImaj9 - i11 - V7#9
        [(0, "m11"), (3, "maj9"), (8, "maj9"), (10, "sus4")], # i11 - bIIImaj9 - bVImaj9 - bVIIsus4
        [(8, "maj9"), (10, "add9"), (0, "m9"), (5, "m9")],    # bVI - bVII - i - iv
    ],
    "fighter": [
        [(0, "5"), (8, "5"), (10, "5"), (7, "5")],            # i - bVI - bVII - v/V (Andalusian cadence)
        [(0, "5"), (3, "5"), (10, "5"), (8, "5")],            # i - bIII - bVII - bVI
        [(0, "5"), (5, "5"), (8, "5"), (7, "5")],             # i - iv - bVI - V
        [(0, "5"), (1, "5"), (0, "5"), (10, "5")],            # Phrygian arcade tension (i - bII - i - bVII)
        [(0, "5"), (10, "5"), (5, "5"), (8, "5")],            # i - bVII - iv - bVI
        [(5, "5"), (0, "5"), (8, "5"), (10, "5")],            # iv - i - bVI - bVII
        [(0, "5"), (3, "5"), (5, "5"), (7, "5")],             # rising minor climb (i - bIII - iv - V)
        [(8, "5"), (10, "5"), (0, "5"), (7, "5")],            # heroic cadence (bVI - bVII - i - V)
    ],
    "rocksteady": [
        [(0, "maj"), (9, "min"), (5, "maj"), (7, "7")],       # I - vi - IV - V7 (Studio One classic)
        [(0, "maj"), (5, "maj"), (7, "7"), (5, "maj")],       # I - IV - V7 - IV
        [(2, "m7"), (7, "7"), (0, "maj"), (9, "min")],        # ii7 - V7 - I - vi (Circle of Fifths)
        [(0, "maj"), (4, "min"), (5, "maj"), (7, "7")],       # I - iii - IV - V7 (Treasure Isle soul)
        [(0, "maj"), (2, "m7"), (4, "min"), (5, "maj")],      # stepwise Kingston soul climb
        [(9, "min"), (4, "min"), (5, "maj"), (7, "7")],       # vi - iii - IV - V7
        [(5, "maj"), (7, "7"), (0, "maj"), (9, "min")],       # IV - V7 - I - vi
        [(0, "maj"), (5, "maj"), (2, "m7"), (7, "7")],        # I - IV - ii7 - V7
    ],
    "rumba": [
        [(0, "maj"), (5, "maj"), (7, "7"), (5, "maj")],       # I - IV - V7 - IV (classic Kinshasa sebene)
        [(0, "maj"), (5, "maj"), (0, "maj"), (7, "7")],       # I - IV - I - V7
        [(0, "maj"), (9, "min"), (5, "maj"), (7, "7")],       # I - vi - IV - V7
        [(0, "maj"), (2, "m7"), (5, "maj"), (7, "7")],        # I - ii7 - IV - V7
        [(5, "maj"), (0, "maj"), (7, "7"), (0, "maj")],       # IV - I - V7 - I
        [(0, "maj"), (9, "min"), (2, "m7"), (7, "7")],        # I - vi - ii7 - V7 (Circle of Fifths)
        [(0, "maj"), (4, "min"), (5, "maj"), (7, "7")],       # I - iii - IV - V7
        [(2, "m7"), (5, "maj"), (0, "maj"), (7, "7")],        # ii7 - IV - I - V7
    ],
    "powermetal": [
        [(0, "min"), (8, "maj"), (3, "maj"), (10, "maj")],    # i - bVI - bIII - bVII (European anthem)
        [(0, "min"), (8, "maj"), (10, "maj"), (7, "maj")],    # i - bVI - bVII - V (harmonic minor V!)
        [(8, "maj"), (10, "maj"), (0, "min"), (0, "min")],    # bVI - bVII - i (Mario/Helloween cadence)
        [(0, "min"), (5, "min"), (10, "maj"), (3, "maj")],    # i - iv - bVII - bIII (Circle of Fifths)
        [(0, "min"), (10, "maj"), (8, "maj"), (7, "maj")],    # Andalusian neoclassical (i - bVII - bVI - V)
        [(5, "min"), (8, "maj"), (0, "min"), (7, "maj")],     # iv - bVI - i - V
        [(0, "min"), (3, "maj"), (5, "min"), (7, "maj")],     # i - bIII - iv - V
        [(0, "min"), (5, "min"), (8, "maj"), (10, "maj")],    # i - iv - bVI - bVII
    ],
    "deephouse": [  # plain minor-key triads: one loop turns under the whole piece, and the bass and voice do the moving
        [(0, "min"), (0, "min"), (10, "maj"), (8, "maj")],    # i - i - bVII - bVI
        [(0, "min"), (3, "maj"), (8, "maj"), (10, "maj")],    # i - bIII - bVI - bVII
        [(0, "min"), (10, "maj"), (8, "maj"), (5, "min")],    # i - bVII - bVI - iv
        [(0, "min"), (8, "maj"), (3, "maj"), (10, "maj")],    # i - bVI - bIII - bVII
        [(0, "min"), (0, "min"), (8, "maj"), (10, "maj")],    # i - i - bVI - bVII
        [(0, "min"), (5, "min"), (8, "maj"), (10, "maj")],    # i - iv - bVI - bVII
    ],
    "techno": [
        [(0, "m11"), (0, "m11"), (8, "maj9"), (10, "m11")],   # Berlin dub shift (i11 - bVI9 - bvii11)
        [(0, "m11"), (0, "m11"), (5, "m9"), (5, "m11")],      # Basic Channel fourth shift (i11 - iv9)
        [(0, "m9"), (0, "m9"), (3, "maj9"), (10, "add9")],    # Detroit minor lift (i9 - bIIImaj9 - bVII)
        [(0, "5"), (0, "5"), (1, "5"), (0, "5")],             # Phrygian warehouse tension (i - bII)
        [(0, "m11"), (10, "m11"), (8, "maj9"), (10, "m11")],  # rolling dub chord cycle
        [(0, "5"), (0, "5"), (3, "5"), (5, "5")],             # industrial minor movement
        [(0, "m11"), (0, "m11"), (7, "m11"), (5, "m9")],      # i11 - v11 - iv9
        [(0, "m11"), (8, "maj9"), (5, "m9"), (1, "maj9")],    # deep Phrygian dub cadence
    ],
    "pop": [
        [(0, "maj"), (7, "maj"), (9, "min"), (5, "maj")],     # I - V - vi - IV
        [(0, "maj"), (9, "min"), (5, "maj"), (7, "maj")],     # I - vi - IV - V
        [(0, "maj"), (5, "maj"), (9, "min"), (7, "maj")],     # I - IV - vi - V
        [(9, "min"), (5, "maj"), (0, "maj"), (7, "maj")],     # vi - IV - I - V
        [(5, "maj"), (7, "maj"), (4, "min"), (9, "min")],     # IV - V - iii - vi (Royal Road)
        [(5, "maj"), (0, "maj"), (7, "maj"), (9, "min")],     # IV - I - V - vi
    ],
    "funk": [  # vamps in one key: the groove moves and the harmony hardly does
        [(0, "funkm9"), (0, "funkm9"), (5, "funk9"), (5, "funk9")],     # i - IV, the Dorian vamp
        [(0, "funkm9"), (5, "funk9"), (0, "funkm9"), (5, "funk9")],     # the same, turning each bar
        [(0, "funkm9"), (0, "funkm9"), (0, "funkm9"), (5, "funk9")],    # one chord and a lift
        [(5, "funk9"), (5, "funk9"), (0, "funkm9"), (0, "funkm9")],     # IV - i
        [(3, "maj"), (5, "funk9"), (0, "funkm9"), (0, "funkm9")],       # bIII - IV - i
        [(10, "maj"), (5, "funk9"), (0, "funkm9"), (0, "funkm9")],      # bVII - IV - i
    ],
    "arcade": [
        [(0, "maj"), (7, "maj"), (9, "min"), (5, "maj")],     # I - V - vi - IV
        [(0, "maj"), (4, "min"), (5, "maj"), (7, "maj")],     # I - iii - IV - V, the climb
        [(0, "maj"), (10, "maj"), (5, "maj"), (0, "maj")],    # I - bVII - IV - I
        [(5, "maj"), (7, "maj"), (9, "min"), (0, "maj")],     # IV - V - vi - I
        [(5, "maj"), (7, "maj"), (4, "min"), (9, "min")],     # IV - V - iii - vi
        [(8, "maj"), (10, "maj"), (0, "maj"), (0, "maj")],    # bVI - bVII - I, the level-clear cadence
    ],
}
TONIC = {"jazz": (0, "6/9"), "lofi": (0, "maj9"), "garage": (0, "m9"), "fighter": (0, "5"), "rocksteady": (0, "maj"),
         "rumba": (0, "maj"), "powermetal": (0, "min"), "deephouse": (0, "min"), "techno": (0, "m11"),
         "pop": (0, "maj"), "funk": (0, "funkm9"), "arcade": (0, "maj")}
DOM_Q = {"jazz": "13", "lofi": "7#9", "garage": "7#9", "fighter": "5", "rocksteady": "7",
         "rumba": "7", "powermetal": "maj", "deephouse": "maj", "techno": "m11",
         "pop": "maj", "funk": "funk9", "arcade": "maj"}
MAJOR, MINOR, DORIAN = [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 3, 5, 7, 9, 10]
SCALE = {"jazz": MAJOR, "lofi": MAJOR, "garage": MINOR, "fighter": MINOR, "rocksteady": MAJOR, "rumba": MAJOR,
         "powermetal": MINOR, "deephouse": MINOR, "techno": [0, 1, 3, 5, 7, 8, 10],
         "pop": MAJOR, "funk": DORIAN, "arcade": MAJOR}
ST = A.style
key = int(spec_rng.choice({"jazz": [53, 58, 51, 55, 50, 56, 48], "lofi": [53, 55, 50, 52, 57, 48, 51],
                           "garage": [50, 52, 53, 45, 47, 48, 55], "fighter": [40, 38, 41, 43, 45, 42],
                           "rocksteady": [53, 55, 57, 58, 50, 52, 48], "rumba": [52, 55, 57, 50, 53, 48],
                           "powermetal": [40, 38, 42, 43, 45, 39], "deephouse": [48, 50, 52, 53, 55, 46],
                           "techno": [45, 43, 41, 46, 48, 40], "pop": [48, 50, 52, 53, 55, 57],
                           "funk": [50, 52, 53, 55, 48, 57], "arcade": [48, 50, 52, 53, 55]}[ST]))
if MEDIEVAL:
    SCALE["rumba"], TONIC["rumba"], DOM_Q["rumba"] = DORIAN, (0, "min"), "min"
TEMPO_RANGE = (92, 108) if MEDIEVAL else {"jazz": (98, 118), "lofi": (70, 86), "garage": (128, 136), "fighter": (138, 154),
               "rocksteady": (72, 84), "rumba": (112, 125), "powermetal": (160, 180),
               "deephouse": (122, 126), "techno": (127, 134), "pop": (104, 122), "funk": (102, 116),
               "arcade": (136, 158)}[ST]
bpm = A.bpm or float(spec_rng.uniform(*TEMPO_RANGE))
if not A.bpm:
    # Bend the tempo, within the style's range, so the last hook ends on a whole phrase as the fade starts.
    def whole(n):
        return 240 * (n + 1.04) / max(1.0, A.seconds - 2)
    fits = [n for n in range(2, 160, 1 if ST == "deephouse" else 2) if TEMPO_RANGE[0] * 0.97 <= whole(n) <= TEMPO_RANGE[1] * 1.03]
    if fits:
        bpm = whole(min(fits, key=lambda n: abs(whole(n) - bpm) + 5 * (n % 4 > 0)))
bpm = round(bpm, 2)
beat = 60 / bpm
bar = 4 * beat
s16 = beat / 4
bars = int(np.ceil(A.seconds / bar)) + 1
home = max(2, int((A.seconds - 2.0) // bar))
# Verses sit on the tonic and hooks start away from it, so each hook arrives with a lift.
verse_progs = [x for x in PROGRESSIONS[ST] if x[0][0] == 0]
hook_progs = [x for x in PROGRESSIONS[ST] if x[0][0] != 0] or verse_progs
PROG = {"A": verse_progs[int(spec_rng.integers(len(verse_progs)))]}
hook_progs = [x for x in hook_progs if x != PROG["A"]]
PROG["B"] = PROG["A"] if ST == "deephouse" else hook_progs[int(spec_rng.integers(len(hook_progs)))]
# A new tune every time: three reels in four get one composed from the songbook's rhythms, shapes and chords, the rest one
# from the phrase generator. It brings its own chords, and draws on unused bytes of the seed, so no other part changes.
BOOK = "medieval" if MEDIEVAL else ST
if A.tune not in ("", "none"):
    WRITTEN = pick_tune(A.tune, BOOK)
    if not WRITTEN:
        ap.error(f"no tune called {A.tune} for this style")
    WRITTEN = [strain(WRITTEN[1]), strain(WRITTEN[2])]
else:
    WRITTEN = compose(BOOK, seed[8:].hex(), SCALE[ST]) if A.tune == "" and seed[7] < 192 else None
SUNG = {}
if WRITTEN:
    (PROG["B"], SUNG["B"]), (PROG["A"], SUNG["A"]) = WRITTEN

# The song, in four-bar sections: A verse, B hook, C break. The last section is always the hook.
FORMS = {1: ["B"], 2: ["AB"], 3: ["BAB", "ABB"], 4: ["ABAB", "BABB", "BACB"], 5: ["ABABB", "BABCB", "ABACB"],
         6: ["ABABCB", "BABACB", "AABBCB"], 7: ["ABABCBB", "BABABCB", "AABABCB"]}


def song_form(k):
    if k in FORMS:
        return str(spec_rng.choice(FORMS[k]))
    half = "".join(c * 2 for c in song_form(k // 2)) + "B" * (k % 2)
    if "C" not in half:
        i = half.rindex("A")
        half = half[:i] + "C" + half[i + 1:]
    return half.replace("CC", "AC")


EMOTIONS = ("calm", "warm", "curious", "playful", "tense", "triumphant")


def arc_energy(t):
    """The story's energy at time t, 0 to 1: each scene's level, eased across its edges so the bed never jumps."""
    if not ARC or not ARC.get("scenes"):
        return 0.6
    total = w = 0.0
    for s in ARC["scenes"]:
        mid, half = (s["t0"] + s["t1"]) / 2, max(0.3, (s["t1"] - s["t0"]) / 2)
        k = float(np.exp(-max(0.0, abs(t - mid) - half) ** 2 / 0.8))
        total, w = total + k * s["energy"], w + k
    return float(np.clip(total / max(w, 1e-9), 0, 1))


def arc_emotion(t):
    if not ARC or not ARC.get("scenes"):
        return None
    s = min(ARC["scenes"], key=lambda s: 0 if s["t0"] <= t < s["t1"] else min(abs(t - s["t0"]), abs(t - s["t1"])))
    return s.get("emotion")


def form_from_arc(k, first):
    """One letter per four-bar section from the story's energy: a hook where it peaks, a break where it rests, verses
    between. Short-form rules win over the story: the hook arrives by the second section, and the song ends on it."""
    e = [arc_energy((first + 4 * i + 2) * bar) for i in range(k)]
    hi, lo = max(0.6, float(np.median(e)) + 0.08), min(0.34, float(np.median(e)) - 0.12)
    out = ["B" if x >= hi else "C" if x <= lo and 0 < i < k - 1 else "A" for i, x in enumerate(e)]
    out[-1] = "B"
    if k >= 3 and "B" not in out[:2]:
        out[int(np.argmax(e[:2]))] = "B"
    form_ = "".join(out).replace("CC", "AC")
    return form_ if form_[0] != "C" else "A" + form_[1:]


song = home - 1
form = song_form(song // 4) if song >= 4 else "B"
# Odd bars left over become a longer intro, and a two-bar breath before the last hook or, after a break, a tag on its end.
spare = song % 4 if song >= 4 else 0
if ARC and song >= 8:
    form = form_from_arc(song // 4, spare + 1)
breath = spare // 2 * 2 if len(form) > 1 else 0
tag = breath and form[-2] == "C"
plan = [(form[0].replace("C", "B"), "intro", 3 - (spare - breath - i) % 4) for i in range(spare - breath + 1)]
for k, part_ in enumerate(form):
    last = k == len(form) - 1
    if last and breath and not tag:
        plan += [("B", "break", 2), ("B", "break", 3)]
    stage_ = "final" if last else {"A": "verse", "B": "hook", "C": "break"}[part_]
    plan += [("A" if part_ == "A" else "B", stage_, i) for i in range(4)]
if tag:
    plan += [("B", "final", 2), ("B", "final", 3)]
plan = plan[:home]
P = 4
TURNAROUND = bool(spec_rng.random() < (0.35 if ST == "techno" else 0.72))
if WRITTEN:  # a written strain already has its cadence
    TURNAROUND = False
tech_mode = str(spec_rng.choice(["dub", "acid"])) if ST == "techno" else ""
funk_mode = str(spec_rng.choice(["funk", "disco"])) if ST == "funk" else ""
SWING = {"jazz": (0.68, 0.74), "lofi": (0.12, 0.19), "garage": (0.10, 0.16), "fighter": (0, 0),
         "rocksteady": (0.11, 0.18), "rumba": (0.03, 0.07), "powermetal": (0, 0),
         "deephouse": (0.0, 0.04), "techno": (0.0, 0.04), "pop": (0.0, 0.05), "funk": (0.08, 0.16),
         "arcade": (0, 0)}[ST]
SWING = spec_rng.uniform(*SWING) if SWING[1] else 0


def letter(b):
    """Which material bar b plays: A for a verse, B for a hook, a break or the ending."""
    return plan[b][0] if b < len(plan) else "B"


def stage(b):
    return plan[b][1] if b < len(plan) else "out"


def loop(b):
    """Bar b's place in its four-bar phrase and chord loop, 0 to 3."""
    return plan[b][2] if b < len(plan) else (b - home) % 4


def energy(b):
    """The story's energy over bar b. Without a story, 0.6 everywhere: no part thins or opens."""
    return arc_energy((b + 0.5) * bar) if ARC else 0.6


# The ending: everything stops on the downbeat of bar `home` except what is struck on it, which rings out.
T_END = home * bar
BRIEF = (ARC or {})
EMO_END = (arc_emotion(T_END - 0.1) if ARC else None) or BRIEF.get("emotion_end") or {
    "jazz": "calm", "lofi": "calm", "garage": "curious", "fighter": "tense", "rocksteady": "warm", "rumba": "playful",
    "powermetal": "triumphant", "deephouse": "calm", "techno": "tense", "pop": "warm", "funk": "playful",
    "arcade": "triumphant"}[ST]
ENDING = BRIEF.get("ending") or {"calm": "ring", "warm": "ring", "curious": "stinger", "playful": "stinger",
                                 "tense": "button", "triumphant": "button"}[EMO_END]
# A last hook up a whole tone: only where every part follows chord() and the melody, never a fixed key.
LIFT = 2 if BRIEF.get("lift") and ST in ("pop", "funk", "arcade", "jazz", "rocksteady") else 0
LIFT_FROM = next((b for b in range(1, home) if plan[b][1] == "final" and plan[b][2] == 0), None) if LIFT else None


def lift_at(b):
    return LIFT if LIFT_FROM is not None and b >= LIFT_FROM else 0


def section_end(b):
    return b + 1 < home and loop(b) == 3 and (loop(b + 1) != 3 or stage(b) != stage(b + 1))


@functools.lru_cache(None)
def chord(b, i=0):
    """Return (root_midi, voicing_intervals); applies a V7 cadential turnaround on beats 3-4 of section ends."""
    if tech_mode == "dub":
        return (key + 5, VOICING["m7"]) if 0 < b < home and (b - 1) % 8 >= 6 else (key, VOICING["m9"])
    k = key + lift_at(b)
    if b >= home:
        root, q = TONIC[ST]
        return k + root, VOICING[q]
    root, q = PROG[letter(b)][loop(b)]
    if TURNAROUND and i >= 8 and section_end(b) and ST not in ("fighter", "funk", "deephouse"):
        nr_abs, _ = chord(b + 1, 0)
        dom = (nr_abs - k + 7) % 12
        if dom != root:
            return k + dom, VOICING[DOM_Q[ST]]
    return k + root, VOICING[q]


def voice_lead(prev, root, intervals, floor=53, ceiling=77):
    """Parsimonious Voice Leading + Guide-Tone Resolution + Low-Interval Limit + Fux Counterpoint:
    retain common tones, resolve 3rds/7ths by step, keep close intervals above F3 (MIDI 53), and forbid parallel
    perfect fifths or octaves between moving voices."""
    pcs = [(root + iv) % 12 for iv in intervals]
    guides = {(root + iv) % 12 for iv in intervals if iv % 12 in (3, 4, 10, 11)}
    opts = [[m for m in range(floor, ceiling + 1) if m % 12 == pc] for pc in pcs]
    opts = [o if o else [floor + pc] for o, pc in zip(opts, pcs)]
    cands = []
    for combo in itertools.product(*opts):
        cand = tuple(sorted(set(combo)))
        if len(cand) != len(pcs):
            continue
        if any(cand[k + 1] - cand[k] < (3 if cand[k] < 58 else 2) for k in range(len(cand) - 1)):
            continue
        if cand[-1] - cand[0] > 19:
            continue
        if any(hi - lo == 13 for lo, hi in itertools.combinations(cand, 2)):  # a minor ninth: the harshest interval in a chord
            continue
        cands.append(cand)
    if not cands and ceiling - floor < 34:
        return voice_lead(prev, root, intervals, floor - 3, ceiling + 4)
    if not cands:
        base = sorted(floor + (pc - floor) % 12 for pc in pcs)
        for k in range(1, len(base)):
            while base[k] - base[k - 1] < 2:
                base[k] += 12
        return tuple(base)
    mid = 0.5 * (floor + ceiling)
    if not prev or len(prev) != len(pcs):
        return min(cands, key=lambda c: abs(sum(c) / len(c) - mid) + 0.25 * abs((c[-1] - c[0]) - 13))

    def cost(cand):
        motion = sum(abs(a - b) for a, b in zip(prev, cand))
        common = sum(1 for n in cand if n in prev)
        guide_step = sum(1 for n in cand if n % 12 in guides and any(1 <= abs(n - p) <= 2 for p in prev))
        parallels = 0.0
        for u in range(len(cand)):
            for w in range(u + 1, len(cand)):
                iv_now = (cand[w] - cand[u]) % 12
                if iv_now in (0, 7) and (prev[w] - prev[u]) % 12 == iv_now and cand[u] != prev[u]:
                    if (cand[u] - prev[u]) * (cand[w] - prev[w]) > 0:
                        parallels += 40.0
        center_pull = 0.18 * abs(sum(cand) / len(cand) - mid)
        return motion - 1.5 * common - 1.8 * guide_step + parallels + center_pull

    return min(cands, key=cost)


def at(b, i):
    """The time of sixteenth i of bar b on the swung grid. Every note and hit is placed through this."""
    b, i = b + i // 16, i % 16
    t = b * bar + i * s16
    if ST == "jazz":
        return t + (SWING - 0.5) * beat * (i % 4 == 2)
    return t + SWING * s16 * (i % 2)


drums, keys, bass, lead, fx = Bus(), Bus(), Bus(), Bus(), Bus()
events, kicks, placed = [], [], set()
parts = {"drums": {drums: None}, "keys": {}, "bass": {}, "lead": {}, "fx": {}}


# How far behind the grid the backbeat sits, in seconds. It is most of what makes a groove lean back.
POCKET = {"funk": 0.008, "rocksteady": 0.009, "garage": 0.006, "deephouse": 0.004, "pop": 0.003}.get(ST, 0)


def hit(fn, t, gain=1.0, pan=0.0, *a):
    if t > T_END + 0.02:
        return  # the kit stops with the last chord
    slot = (fn.__name__, round(t / 0.018))
    if slot in placed:
        return
    placed.add(slot)
    events.append({"t": round(t, 4), "part": "drums", "kind": fn.__name__})
    if fn in (kick, kick_tight, kick_hard):
        kicks.append(t)
    t_play = t
    if ST == "lofi" and fn == snare:
        t_play += (0.016, 0.007, 0.012)[take]
    if fn in (snare, clap, rim):
        t_play += POCKET
    if ST == "jazz" and fn == soft_ride and round(t / s16) % 8 == 4 and t not in accents:
        gain *= 1.14
    sig = fn(*a)
    t_h = t_play + hum_rng.normal(0, 0.0007)
    level = gain * hum_rng.uniform(0.96, 1.04)
    if ST in ("garage", "deephouse", "techno") and fn in (kick, kick_hard, kick_tight, hat, clap):
        # Keep a single coherent kick phase. Shorten open metal to the next closed subdivision.
        if fn == hat and len(a) > 1 and a[1]:
            gate = s16 if subdiv == "hat16" else 2 * s16
            sig *= np.clip((gate - np.arange(len(sig)) / SR) / 0.012, 0, 1)
        trim = 0.40 if fn == hat else 1.26 if fn == clap else 0.50
        drums.add(sig, t_h, level * trim, pan)
        return
    notes = struck(fn.__name__, a, level, t_h, pan) if SF else None
    drums.record(notes) if notes else drums.add(sig, t_h, level, pan)


def phrasing(t, midi):
    """Shape recurring motifs dynamically: lean on chord tones, let passing notes resolve, and lift phrase peaks."""
    b = int((t + 0.005) / bar)
    pos = (t - b * bar) / s16
    i = 2 * round(pos / 2) if ST == "jazz" else round(pos)
    root, intervals = chord(b, max(0, i))
    iv = (midi - root) % 12
    weight = 1.0 if iv == 0 or any(v % 12 == iv for v in intervals) else 0.80
    if ST == "rumba" and letter(b) == "B":
        weight *= 1.12 if i % 8 in (0, 3, 6) else 0.87
    elif ST == "fighter":
        weight *= (1.12, 0.74, 0.96, 0.78)[i % 4]
    else:
        weight *= 1.08 if i % 8 == 0 else 0.92 if i % 4 else 1.0
    return weight * (0.97, 1.03, 1.12, 0.98)[loop(b)] * {"verse": 0.92, "break": 0.88, "final": 1.1}.get(stage(b), 1.04)


def play(bus, part, sig, t, midi, gain=1.0, pan=0.0, layer=None, voices=1):
    if t > T_END + 0.08:
        return  # after the last downbeat only what was struck on it rings on (a rolled chord takes up to 80 ms)
    b = int((t + 0.02) / bar)
    if ARC and part == "lead":
        gain *= 0.88 + 0.24 * energy(b)
    if part == "bass" and stage(b) == "break" and not (loop(b) == 3 and (t + 0.02) / bar % 1 >= 0.5):
        return  # the bass drops out of a break and walks back in over its last two beats
    if A.analysis:
        parts[part][bus] = None
    events.append({"t": round(t, 4), "part": part, "midi": int(midi)})
    if part == "lead":
        gain *= phrasing(t, midi)
    t_play = t
    if part in ("keys", "lead") and ST in ("lofi", "jazz", "rocksteady"):
        t_play += (0.010, 0.003, 0.007)[take]
    t_h = t_play + hum_rng.normal(0, 0.001)
    level = gain * hum_rng.uniform(0.97, 1.03)
    # A rolled chord has separate attacks but the same energy budget as a block chord.
    notes, blend = voiced(sig, part, t_h, pan, level, voices) if SF else (None, 1.0)
    level /= np.sqrt(voices)
    if notes:
        bus.record(notes)
        if blend > 0:
            bus.add(sig, t_h, level * blend, pan)
    else:
        bus.add(sig, t_h, level, pan)
    if layer is not None:
        bus.add(layer, t_h, level, pan)


# ---- drums -------------------------------------------------------------------------------------------------
def pick(options, k=1):
    idx = drum_rng.choice(len(options), k, replace=False)
    return [options[int(i)] for i in idx] if k > 1 else options[int(idx[0])]


if ST == "lofi":
    KICKS = pick([((0, 10), (0, 7, 10)), ((0, 6, 10), (0, 10, 11)), ((0, 3, 10), (0, 10)), ((0, 9, 10), (0, 7, 10)),
                  ((0, 7, 10), (0, 10, 14))], 2)
    ghosts = pick([(7,), (15,), (7, 15), (9, 15)])
    subdiv = pick(["hat8", "hat16", "shaker"])
    FILLS = pick([[(snare, 12, 0.5, 0.24), (snare, 13, 0.6, 0.30), (snare, 14, 0.7, 0.38), (snare, 15, 0.8, 0.45)],
                  [(snare, 12, 0.7, 0.34), (kick, 14, 0.7, 0.8, 0.7), (snare, 15, 0.75, 0.42)],
                  [(rim, 12, 0.9, 0.24), (snare, 14, 0.65, 0.32), (snare, 15, 0.75, 0.42)]], 2)
elif ST == "garage":
    KICKS = pick([((0, 10), (0, 7, 10)), ((0, 10), (0, 10, 13)), ((0, 11), (0, 7, 11)), ((0, 6, 10), (0, 10, 14))], 2)
    ghosts = pick([(7,), (15,), (7, 15), (9, 15)])
    subdiv = pick(["shaker", "rim", "hat16"])
    FILLS = pick([[(rim, 12, 0.8, 0.25), (clap, 14, 0.45, 0.4), (clap, 15, 0.5, 0.48)],
                  [(snare, 13, 0.5, 0.24), (snare, 14, 0.55, 0.32), (snare, 15, 0.6, 0.42)],
                  [(hat, 12, 1.0, 0.14, True), (rim, 14, 0.9, 0.28), (clap, 15, 0.5, 0.45)]], 2)
elif ST == "fighter":
    KICKS = pick([[q * 4 + i for q in range(4) for i in (0, 2, 3)], list(range(0, 16, 2)), [0, 3, 4, 8, 11, 12],
                  [0, 4, 8, 11, 14], [0, 2, 3, 4, 8, 10, 11, 12]], 2)
    ghosts, subdiv = (), "hat8"
    FILLS = pick([[x for k in range(4) for x in ((kick_tight, 12 + k, 0.85, 0.9), (snare_big, 12 + k, 0.95, 0.28 + 0.1 * k))],
                  [(snare_big, 12, 0.8, 0.42), (tom, 13, 0.75, 190, 0.58), (kick_tight, 14, 0.85, 0.9),
                   (tom, 14, 0.8, 140, 0.62), (snare_big, 15, 0.85, 0.62)]], 2)
elif ST == "rocksteady":
    KICKS = pick([((8,), (8,)), ((8,), (8, 14)), ((0, 8), (8,)), ((0, 8), (0, 8, 11)), ((8, 14), (8,))], 2)
    ghosts = pick([(6,), (14,), (6, 14), ()])
    subdiv = pick(["hat8", "hat16"])
    FILLS = pick([[(rim, 12, 0.95, 0.30), (rim, 13, 0.85, 0.24), (tom, 14, 0.65, 175, 0.50), (snare, 15, 0.72, 0.45)],
                  [(tom, 12, 0.65, 185, 0.50), (tom, 14, 0.68, 130, 0.55), (rim, 15, 1.0, 0.34)],
                  [(rim, 12, 1.0, 0.30), (rim, 14, 1.0, 0.32), (snare, 15, 0.7, 0.42)]], 2)
elif ST == "rumba":
    KICKS = pick([((0, 8), (0, 8)), ((0, 6, 8), (0, 8)), ((0, 10), (0, 8, 10)), ((0, 4, 8, 12), (0, 8, 12))], 2)
    CLAVE = pick([(0, 3, 6, 10, 12), (0, 3, 7, 10, 12), (2, 4, 8, 11, 14)])  # son 3-2, rumba 3-2, son 2-3
    tumbao = pick([(0, 2, 4, 6, 7, 8, 10, 12, 14, 15), (4, 6, 7, 12, 14, 15), (2, 4, 6, 7, 10, 12, 14, 15)])
    FILLS = pick([[(tom, 12, 0.6, 220, 0.5), (tom, 13, 0.6, 180, 0.5), (tom, 14, 0.7, 140, 0.55), (tom, 15, 0.7, 110, 0.6)],
                  [(conga, 12, 1, 330, 0.4, True), (conga, 13, 1, 260, 0.35), (conga, 14, 1, 200, 0.4), (conga, 15, 1, 200, 0.45)],
                  [(snare, 12, 0.5, 0.3), (snare, 13, 0.5, 0.35), (snare, 14, 0.6, 0.4), (snare, 15, 0.7, 0.5)]], 2)
elif ST == "powermetal":
    KICKS = pick([list(range(16)), [0, 2, 4, 6, 8, 10, 12, 13, 14, 15], [q * 4 + i for q in range(4) for i in (0, 2, 3)],
                  list(range(8)) + [8, 10, 12, 14]], 2)
    FILLS = pick([[x for k in range(4) for x in ((kick_tight, 12 + k, 0.8, 0.85), (tom, 12 + k, 0.8, 260 - 45 * k, 0.7))],
                  [x for k in range(4) for x in ((kick_tight, 12 + k, 0.8, 0.85), (snare_big, 12 + k, 0.9, 0.35 + 0.1 * k))],
                  [(snare_big, 12, 0.9, 0.6), (tom, 13, 0.8, 200, 0.7), (tom, 14, 0.8, 150, 0.7), (snare_big, 15, 0.9, 0.7)]], 2)
elif ST == "deephouse":
    KICKS = pick([((0, 4, 8, 12), (0, 4, 8, 12, 15)), ((0, 4, 8, 12), (0, 4, 7, 8, 12)),
                  ((0, 4, 8, 12), (0, 4, 8, 12, 14)), ((0, 4, 8, 12), (0, 4, 8, 12))], 2)
    subdiv = "shaker"
    perc = pick([((3, 330, 0.22), (6, 260, 0.30), (11, 330, 0.20), (14, 200, 0.30)), ((2, 260, 0.2), (5, 330, 0.26), (7, 200, 0.2), (13, 330, 0.24)),
                 ((3, 200, 0.26), (7, 330, 0.20), (10, 260, 0.26), (15, 330, 0.2))])
    FILLS = pick([[(clap, 12, 0.36, 0.3), (clap, 14, 0.42, 0.36), (clap, 15, 0.48, 0.42)],
                  [(snare, 12, 0.4, 0.16), (snare, 13, 0.42, 0.22), (snare, 14, 0.46, 0.26), (snare, 15, 0.52, 0.32)],
                  [(conga, 12, 0.95, 330, 0.30, True), (conga, 14, 0.95, 260, 0.30), (conga, 15, 1.0, 200, 0.34)]], 2)
elif ST == "techno":
    KICKS = pick([((0, 4, 8, 12), (0, 4, 8, 12, 14)), ((0, 4, 8, 12), (0, 4, 8, 12)),
                  ((0, 4, 8, 12), (0, 3, 4, 8, 12)), ((0, 4, 8, 12), (0, 4, 8, 12, 15))], 2)
    subdiv = pick(["hat16", "shaker"] if tech_mode == "dub" else ["hat16", "ride8"])
    snap = pick(["rim", "clap"] if tech_mode == "dub" else ["clap", "rim"])
    FILLS = pick([[(snare, 12 + k, 0.48, 0.16 + 0.09 * k) for k in range(4)],
                  [(clap, 12, 0.4, 0.3), (clap, 13, 0.42, 0.35), (clap, 14, 0.46, 0.4), (clap, 15, 0.5, 0.45)],
                  [(rim, 12, 0.85, 0.22), (snare, 13, 0.5, 0.28), (snare, 14, 0.55, 0.36), (tom, 15, 0.72, 115, 0.58)]], 2)
elif ST == "pop":
    KICKS = pick([((0, 8, 10), (0, 7, 10)), ((0, 6, 8), (0, 6, 8, 14)), ((0, 3, 8, 11), (0, 3, 8, 10))]) , ((0, 4, 8, 12), (0, 4, 8, 12, 14))
    subdiv = pick(["hat8", "shaker"])
    FILLS = pick([[(snare, 12 + k, 0.8, 0.2 + 0.1 * k) for k in range(4)],
                  [(tom, 12, 0.7, 200, 0.5), (tom, 13, 0.7, 165, 0.5), (tom, 14, 0.75, 125, 0.55), (clap, 15, 0.5, 0.4)],
                  [(clap, 10, 0.4, 0.3), (clap, 12, 0.45, 0.35), (clap, 13, 0.5, 0.4), (clap, 14, 0.5, 0.45)]], 2)
elif ST == "funk":
    KICKS = pick([((0, 3, 10), (0, 6, 10)), ((0, 2, 10), (0, 7, 10, 13)), ((0, 6, 7, 10), (0, 3, 10))], 2) if funk_mode == "funk" \
        else [((0, 4, 8, 12), (0, 4, 8, 12)), ((0, 4, 8, 12), (0, 4, 8, 12, 14))]
    ghosts = pick([(7, 9), (7, 15), (6, 9, 15), (1, 7, 9)])
    FILLS = pick([[(snare, 11, 0.7, 0.2), (snare, 12, 0.8, 0.36), (snare, 14, 0.8, 0.3), (snare, 15, 0.85, 0.45)],
                  [(tom, 12, 0.7, 190, 0.5), (snare, 13, 0.7, 0.25), (tom, 14, 0.7, 130, 0.55), (snare, 15, 0.8, 0.42)],
                  [(snare, 10, 0.8, 0.35), (snare, 13, 0.8, 0.38), (kick, 14, 0.8, 0.8, 0.8), (snare, 15, 0.8, 0.3)]], 2)
elif ST == "arcade":
    KICKS = pick([((0, 8, 10), (0, 6, 8)), ((0, 6, 8, 10), (0, 3, 8)), ((0, 8), (0, 8, 11, 14))]), ((0, 4, 8, 12), (0, 4, 8, 10, 12))
    FILLS = pick([[(snare_big, 8, 0.8, 0.3), (snare_big, 10, 0.8, 0.36), (snare_big, 12, 0.85, 0.42), (snare_big, 13, 0.85, 0.46),
                   (snare_big, 14, 0.9, 0.5), (snare_big, 15, 0.9, 0.55)],
                  [(tom, 12, 0.8, 220, 0.55), (tom, 13, 0.8, 180, 0.55), (tom, 14, 0.8, 140, 0.6), (tom, 15, 0.8, 110, 0.6)]], 2)
else:
    KICKS = pick([(0, 4, 6, 8, 12, 14), (0, 4, 6, 8, 10, 12, 14), (0, 4, 6, 8, 12), (0, 4, 8, 12, 14)], 2)
    ghosts = pick([(10,), (14,), (6, 14), ()])
    subdiv = pick(["brush", "rim"])
    feather = bool(drum_rng.random() < 0.65)
    FILLS = pick([[(brush, 10, 1, 0.22), (brush, 12, 1, 0.30), (brush, 14, 1, 0.38)],
                  [(kick, 14, 0.42, 0.8, 0.5), (soft_ride, 14, 1, 0.11)],
                  [(rim, 12, 0.85, 0.20), (brush, 14, 1, 0.34)]], 2)

muted = set()


def fill(b, gain=1.0):
    muted.add((b, 3))
    for fn, i, g, *a in FILLS[sum(section_end(x) for x in range(b)) % len(FILLS)]:
        hit(fn, at(b, i), g * gain, 0.05, *a)


def accent(t):
    """A cymbal on a beat: where a section starts, or where a cut lands on the grid."""
    if ST == "jazz":
        hit(soft_ride, t, 1, 0.28, 0.16)
        hit(kick, t, 0.42, 0, 0.8, 0.5)
    else:
        hit(crash, t, 0.92, 0.28, {"fighter": 0.25, "powermetal": 0.27, "garage": 0.17, "rocksteady": 0.14,
                                   "rumba": 0.15, "deephouse": 0.15, "techno": 0.12}.get(ST, 0.20))
        hit({"fighter": kick_tight, "powermetal": kick_tight, "techno": kick_hard}.get(ST, kick), t, 0.8, 0, 0.9)


on_beat, accents = 0, []
for c, d in cues:
    if not 0 < c < A.seconds - 0.5:
        continue
    b0 = int(c // bar)
    cands = [(at(b, i), b, i) for b in range(max(0, b0 - 1), min(bars, b0 + 2)) for i in (0, 4, 8, 12, 14)]
    cands = [x for x in cands if -0.045 - d / 2 <= x[0] - c <= 0.125 + d / 2]
    if cands:
        t, b, i = min(cands, key=lambda x: abs(x[0] - c))
        on_beat += 1
        accents.append(t)
        accent(t)
        if i == 0 and b >= 2 and (b - 1, 3) not in muted:
            fill(b - 1, 0.8)
    else:
        hit(riser, c - 0.8, 1, 0.28, 0.16 if ST in ("fighter", "powermetal") else 0.12)

for b in range(1, home - 1):
    if section_end(b):
        lift = stage(b + 1) in ("hook", "final")
        fill(b, 1.0 if lift else 0.7)
        if lift and all(abs(x - at(b + 1, 0)) > beat for x in accents):
            accent(at(b + 1, 0))
if home < bars and (home - 1, 3) not in muted:
    fill(home - 1, 0.8)
if home < bars and all(abs(x - T_END) > 0.05 for x in accents):
    accent(T_END)


def pickup_bar0():
    """Cold-open Bar-0 rhythmic signature & beat-4 pickup so the track hooks immediately without dead silence."""
    if ST == "jazz":
        for i in (0, 8, 12, 14):
            hit(soft_ride, at(0, i), 0.88, 0.28, 0.10 if i < 12 else 0.13)
        hit(brush if subdiv == "brush" else rim, at(0, 12), 0.85, -0.2, 0.22)
    elif ST == "lofi":
        for i in (0, 4, 8, 12):
            hit(shaker if subdiv == "shaker" else hat, at(0, i), 0.75, 0.22, 0.09)
        hit(kick, at(0, 10), 0.65, 0, 0.8, 0.65)
        hit(snare, at(0, 12), 0.68, 0.05, 0.36)
        hit(rim, at(0, 15), 0.85, -0.25, 0.20)
    elif ST == "garage":
        for i in (2, 6, 10):
            hit(hat, at(0, i), 0.82, 0.22, 0.09)
        hit(rim, at(0, 12), 0.85, -0.25, 0.18)
        hit(hat, at(0, 14), 0.9, 0.22, 0.11, True)
        hit(clap, at(0, 15), 0.42, 0.05, 0.36)
    elif ST in ("fighter", "powermetal"):
        for i in (0, 4, 8):
            hit(hat if ST == "fighter" else ride, at(0, i), 0.8, 0.22, 0.10)
        for k in range(4):
            hit(kick_tight, at(0, 12 + k), 0.78, 0, 0.82)
            hit(snare_big, at(0, 12 + k), 0.78, 0.05, 0.34 + 0.09 * k)
    elif ST == "rocksteady":
        for i in (4, 12):
            hit(hat, at(0, i), 0.85, 0.22, 0.11)
        hit(rim, at(0, 12), 0.95, -0.15, 0.28)
        hit(tom, at(0, 14), 0.62, 0.15, 175, 0.48)
        hit(snare, at(0, 15), 0.72, 0.08, 0.38)
    elif ST == "rumba":
        for i in CLAVE:
            hit(clave, at(0, i), 0.9, -0.32, 0.20)
        for i in (12, 14, 15):
            hit(conga, at(0, i), 0.9, 0.24, 330 if i == 12 else 220, 0.32, i == 12)
    elif ST == "deephouse":
        for i in (2, 6, 10, 14):
            hit(hat, at(0, i), 0.78, 0.22, 0.09, i == 14)
        for i in (4, 8, 12):
            hit(shaker, at(0, i), 0.75, -0.28, 0.06)
        hit(clap, at(0, 12), 0.42, 0, 0.36)
        hit(kick, at(0, 15), 0.65, 0, 0.85, 0.9)
    elif ST == "techno":
        for i in (2, 6, 10, 14):
            hit(hat, at(0, i), 0.78, 0.22, 0.09, i == 14)
        hit(kick_hard, at(0, 0), 0.72, 0, 0.85)
        hit(kick_hard, at(0, 12), 0.76, 0, 0.85)
        hit(kick_hard, at(0, 14), 0.80, 0, 0.88)
    else:
        for i in range(0, 12, 4):
            hit(hat, at(0, i), 0.85, 0.22, 0.13)
        for fn, i, g, *a in FILLS[0]:
            hit(fn, at(0, i), g * 0.85, 0.05, *a)


def groove(b):
    """The groove's hits for bar b as (fn, sixteenth, gain, pan, args, is kick or snare).
    Closed and open hi-hats share pan=0.22 so General MIDI exclusive-class choking closes open hats naturally."""
    g = KICKS[letter(b) == "B"]
    push, out = loop(b) == 3, []
    if ST == "lofi":
        out += [(kick, i, 0.9, 0, (0.9, 0.7), True) for i in g[loop(b) % 2]]
        out += [(snare, i, 0.8, 0.05, (0.5,), True) for i in (4, 12)]
        out += [(snare, i, 0.78, 0.1, (0.13,), True) for i in ghosts]
        if subdiv == "shaker":
            out += [(shaker, i, 1, 0.32, (0.1 if i % 4 else 0.14,), False) for i in range(0, 16, 2)]
        else:
            out += [(hat, i, 1, 0.22, (0.12 if i % 4 else 0.17, push and i == 14), False) for i in range(0, 16, 2)]
            out += [(hat, i, 1, 0.22, (0.05,), False) for i in range(1, 16, 2)] if subdiv == "hat16" else []
        out += [(kick, 14, 0.62, 0, (0.9, 0.7), True), (rim, 15, 0.95, -0.28, (0.2,), False)] if push else []
    elif ST == "garage":
        out += [(kick, i, 0.84, 0, (0.9, 0.9), True) for i in g[loop(b) % 2]]
        out += [(clap, i, 0.46, 0.04, (0.48,), True) for i in (4, 12)]
        out += [(rim, i, 0.95, -0.26, (0.20,), True) for i in (4, 12)]
        out += [(snare, i, 0.72, 0.08, (0.11,), True) for i in ghosts]
        out += [(hat, i, 1, 0.22, (0.11, i == 14 and push), False) for i in (2, 6, 10, 14)]
        out += [(hat, i, 0.85, 0.22, (0.048,), False) for i in (1, 5, 9, 13)]
        ghost = {"shaker": (shaker, 0.07), "rim": (rim, 0.08), "hat16": (hat, 0.055)}[subdiv]
        g_pan = 0.22 if ghost[0] is hat else 0.34
        out += [(ghost[0], i, 1, g_pan, (ghost[1],), False) for i in (3, 7, 11, 15)]
    elif ST == "fighter":
        out += [(kick_tight, i, 0.86, 0, (0.9 if i % 4 == 0 else 0.7,), True) for i in g]
        out += [(snare_big, i, 0.82, 0.05, (0.72,), True) for i in (4, 12)]
        if letter(b) == "B":
            out += [(ride, i, 1, 0.28, (0.16,), False) for i in range(0, 16, 4)]
            out += [(hat, i, 0.85, 0.22, (0.08,), False) for i in (2, 6, 10, 14)]
        else:
            out += [(hat, i, 1, 0.22, (0.10 if i % 4 else 0.14, i == 14 and push), False) for i in range(0, 16, 2)]
        out += [(kick_tight, i, 0.85, 0, (0.75,), True) for i in (12, 13, 14, 15)] if push else []
    elif ST == "rocksteady":
        out += [(kick, i, 0.86, 0, (0.85, 0.6), True) for i in g[loop(b) % 2]]
        out += [(rim, 8, 1.0, -0.15, (0.34,), True)]
        out += [(snare, i, 0.78, 0.1, (0.10,), True) for i in ghosts]
        out += [(hat, i, 1, 0.22, (0.11 if i % 4 else 0.15, push and i == 14), False) for i in range(0, 16, 2)]
        out += [(hat, i, 0.9, 0.22, (0.048,), False) for i in range(1, 16, 2)] if subdiv == "hat16" else []
        out += [(snare, 15, 0.8, 0.1, (0.28,), True)] if push else []
    elif ST == "rumba":
        sebene = letter(b) == "B"
        out += [(kick, i, 0.82, 0, (0.82, 0.7), True) for i in ((0, 4, 8, 12) if sebene else g[loop(b) % 2])]
        out += [(conga, i, 1, 0.26, (200 if i in (6, 7, 14, 15) else 330 if i in (4, 12) else 260,
                                     0.30 if i in (4, 6, 7, 12, 14, 15) else 0.11, i in (4, 12)), False) for i in tumbao]
        if sebene:
            out += [(snare, i, 0.95, -0.1, (0.20 if i % 4 == 2 else 0.065,), True) for i in range(16)]
            out += [(hat, i, 1, 0.22, (0.12, i == 14 and push), False) for i in (2, 6, 10, 14)]
        else:
            out += [(clave, i, 1, -0.34, (0.22,), False) for i in CLAVE]
            out += [(shaker, i, 1, 0.38, (0.10 if i % 4 else 0.13,), False) for i in range(0, 16, 2)]
        out += [(tom, 14, 0.62, 0.2, (155, 0.5), True), (tom, 15, 0.65, 0.2, (120, 0.52), True)] if push else []
    elif ST == "powermetal":
        out += [(kick_tight, i, 0.82, 0, (0.86 if i % 4 == 0 else 0.62,), True) for i in g]
        out += [(snare_big, i, 0.86, 0.05, (0.76,), True) for i in (4, 12)]
        if letter(b) == "B":
            out += [(crash, i, 0.9, 0.32, (0.075,), False) for i in range(0, 16, 4)]
            out += [(ride, i, 0.9, -0.26, (0.11,), False) for i in (2, 6, 10, 14)]
        else:
            out += [(ride, i, 1, 0.28, (0.10 if i % 4 else 0.15,), False) for i in range(0, 16, 2)]
        out += [(snare_big, i, 0.8, 0.05, (0.4 + 0.08 * (i - 12),), True) for i in (13, 14, 15)] if push else []
    elif ST == "deephouse":  # a verse holds back the clap and the percussion, so the hook drops
        big = letter(b) == "B"
        out += [(kick, i, 1.0 if big else 0.9, 0, (1.0, 1.1), True) for i in (0, 4, 8, 12)]
        out += [(hat, i, 1.0 if big else 0.72, 0.22, (0.14, True), False) for i in (2, 6, 10, 14)]
        out += [(shaker, i, 0.95, -0.32, (0.07 if i % 4 == 2 else 0.04,), False) for i in range(16) if big or i % 2 == 0]
        if big:
            out += [(clap, i, 0.46, 0.03, (0.42,), True) for i in (4, 12)]
        if big or dh_mode == "afro":
            out += [(conga, i, 0.95, -0.36, (f, v if big else v * 0.6, f == 330), False) for i, f, v in perc]
        if not big:
            out += [(rim, i, 0.9, 0.3, (0.12,), False) for i in (4, 12)]
    elif ST == "techno":
        out += [(kick_hard, i, 0.96, 0, (1.0,), True) for i in g[loop(b) % 2]]
        out += [(hat, i, 1, 0.22, (0.135, True), False) for i in (2, 6, 10, 14)]
        if subdiv == "hat16":
            out += [(hat, i, 0.92, 0.22, (0.048 if i % 2 else 0.068,), False) for i in range(16) if i % 4 != 2]
        elif subdiv == "shaker":
            out += [(shaker, i, 0.92, -0.30, (0.07 if i % 2 else 0.045,), False) for i in range(16)]
        elif subdiv == "ride8":
            out += [(hat, i, 0.88, 0.22, (0.052,), False) for i in (0, 3, 4, 7, 8, 11, 12, 15)]
            if letter(b) == "B":
                out += [(ride, i, 0.92, -0.28, (0.085,), False) for i in (2, 6, 10, 14)]
        out += {"clap": [(clap, i, 0.44, 0.04, (0.38,), True) for i in (4, 12)],
                "rim": [(rim, i, 0.95, 0.28, (0.19,), True) for i in (4, 12)]}[snap]
        out += [(kick_hard, 14, 0.72, 0, (0.82,), True)] if push else []
    elif ST == "pop":
        big = letter(b) == "B"
        out += [(kick, i, 0.92, 0, (0.95, 0.9), True) for i in g[loop(b) % 2]]
        out += [(snare, i, 0.62, 0.04, (0.46,), True) for i in (4, 12)]
        if big:
            out += [(clap, i, 0.46, -0.06, (0.45,), True) for i in (4, 12)]
            out += [(hat, i, 1, 0.22, (0.13, True), False) for i in (2, 6, 10, 14)]
            out += [(shaker, i, 0.9, -0.3, (0.09 if i % 4 == 2 else 0.05,), False) for i in range(16)]
        elif subdiv == "hat8":
            out += [(hat, i, 1, 0.22, (0.14 if i % 4 == 0 else 0.09, push and i == 14), False) for i in range(0, 16, 2)]
        else:
            out += [(shaker, i, 1, -0.3, (0.12 if i % 4 == 2 else 0.06,), False) for i in range(16)]
    elif ST == "funk":
        big = letter(b) == "B"
        out += [(kick, i, 0.94, 0, (0.95 if i == 0 else 0.78, 0.8), True) for i in g[loop(b) % 2]]
        out += [(snare, i, 0.86, 0.05, (0.52,), True) for i in (4, 12)]
        if funk_mode == "funk":
            out += [(snare, i, 0.74, 0.07, (0.10,), True) for i in ghosts]
            out += [(hat, i, 1, 0.22, ((0.15, 0.05, 0.11, 0.06)[i % 4], i == (14 if loop(b) % 2 else 7)), False) for i in range(16)]
        else:
            out += [(clap, i, 0.36, -0.08, (0.4,), True) for i in (4, 12)]
            out += [(hat, i, 1, 0.22, (0.14, True) if i % 4 == 2 else (0.06,), False) for i in range(16) if i % 2 == 0 or i % 4 == 3]
        if big:
            out += [(conga, i, 0.95, -0.36, (330 if i in (3, 11) else 220, 0.24, i in (3, 11)), False) for i in (3, 6, 7, 11, 14, 15)]
    elif ST == "arcade":
        big = letter(b) == "B"
        out += [(kick_tight, i, 0.86, 0, (0.88,), True) for i in g[loop(b) % 2]]
        out += [(snare_big, i, 0.78, 0.05, (0.62,), True) for i in (4, 12)]
        out += [(hat, i, 1, 0.22, (0.15 if i % 4 == 2 else 0.10, big and i % 4 == 2), False) for i in range(0, 16, 2)]
        out += [(hat, i, 0.9, 0.22, (0.05,), False) for i in range(1, 16, 2)] if big else []
    else:
        out += [(soft_ride, i, 1, 0.30, (0.12 if i % 8 == 0 else 0.09 if i % 4 == 0 else 0.065,), False) for i in g]
        out += [(brush, i, 1, -0.20, (0.28,), True) for i in (4, 12)] if subdiv == "brush" else [(rim, 12, 1, -0.20, (0.24,), True)]
        out += [(kick, i, 0.22, 0, (0.8, 0.5), True) for i in (0, 4, 8, 12)] if feather else [(kick, 0, 0.35, 0, (0.8, 0.5), True)]
        out += [(brush, i, 0.92, 0.1, (0.12,), True) for i in ghosts]
        out += [(brush, 14, 0.95, 0.1, (0.16,), True)] if push else []
    return out


pickup_bar0()
for b in range(1, home):
    e = energy(b)
    for fn, i, g, pan, a, ks in groove(b):
        if (ks and (b, i // 4) in muted) or (stage(b) == "break" and ks and not (loop(b) == 3 and i >= 8)):
            continue
        # A quiet stretch of story keeps the backbeat and loses the cymbals; the quietest keeps one kick a bar.
        if ARC and stage(b) != "final" and (e < 0.3 and not ks or e < 0.16 and not (fn in (kick, kick_tight, kick_hard) and i == 0)):
            continue
        hit(fn, at(b, i), g * (0.72 if stage(b) == "break" else 1) * (0.82 if ARC and e < 0.3 else 1), pan, *a)
    if stage(b) == "final" or ARC and e >= 0.8:  # one more layer than any bar before it
        for i in range(2, 16, 4):
            hit(shaker, at(b, i), 0.95, 0.4, 0.16)

if not SF:
    drums.x = room(drums.x, 0.06 if ST in ("garage", "deephouse", "techno") else 0.14)
elif ST in ("fighter", "powermetal", "rocksteady", "rumba", "lofi"):
    drums.x = room(drums.x, 0.07, 0.24)

drums.x += (0.2 if ST == "deephouse" else 0.46) * sg.sosfilt(sos_hp(3600, 1), drums.x, axis=0)

# ---- lead --------------------------------------------------------------------------------------------------
CELLS = {  # one bar's rhythm as (sixteenth, length)
    "jazz": [[(0, 4), (4, 2), (6, 2), (8, 6)], [(2, 2), (4, 4), (10, 2), (12, 4)], [(0, 6), (6, 2), (8, 4)],
             [(4, 2), (6, 2), (8, 2), (10, 6)], [(0, 2), (2, 2), (4, 2), (6, 2), (8, 6)], [(0, 4), (6, 2), (8, 2), (10, 6)]],
    "lofi": [[(2, 2), (4, 4), (10, 6)], [(0, 3), (3, 3), (6, 2), (8, 6)], [(4, 2), (6, 2), (8, 6)],
             [(0, 6), (8, 4), (12, 4)], [(0, 2), (2, 2), (4, 4), (10, 6)], [(2, 4), (8, 2), (10, 6)]],
    "rocksteady": [[(2, 2), (4, 4), (8, 6)], [(0, 6), (6, 2), (8, 4), (12, 4)], [(4, 2), (6, 2), (8, 2), (10, 6)],
                   [(0, 3), (3, 3), (6, 8)], [(0, 2), (2, 2), (6, 2), (8, 6)]],
    "rumba": [[(0, 4), (4, 2), (6, 6)], [(2, 2), (4, 2), (6, 6)], [(0, 6), (6, 2), (8, 6)], [(0, 3), (3, 3), (6, 6)],
              [(0, 2), (2, 2), (4, 6)]],
    "powermetal": [[(0, 2), (2, 2), (4, 2), (6, 2), (8, 8)], [(0, 4), (4, 4), (8, 4), (12, 4)], [(0, 6), (6, 2), (8, 8)],
                   [(0, 2), (2, 2), (4, 4), (8, 2), (10, 2), (12, 4)], [(0, 4), (4, 2), (6, 2), (8, 8)]],
    "fighter": [[(0, 3), (3, 3), (6, 2), (8, 4), (12, 4)], [(0, 2), (2, 1), (3, 3), (6, 2), (8, 6)], [(0, 3), (3, 3), (6, 4), (10, 2), (12, 4)]],
    "deephouse": [[(2, 2), (4, 2), (6, 5)], [(3, 1), (4, 2), (6, 2), (8, 5)], [(0, 3), (3, 3), (6, 6)], [(4, 2), (6, 2), (8, 2), (10, 4)],
                  [(2, 1), (3, 3), (6, 2), (8, 2), (10, 4)]],
    "garage": [[(2, 2), (6, 3), (11, 2)], [(0, 3), (3, 3), (6, 2), (10, 3)], [(0, 2), (3, 2), (7, 2), (10, 4)]],
    "pop": [[(0, 3), (3, 3), (6, 2), (8, 2), (10, 4)], [(0, 2), (2, 2), (4, 2), (6, 4), (12, 2), (14, 2)], [(0, 3), (3, 3), (6, 4), (12, 4)],
            [(2, 2), (4, 2), (6, 2), (8, 3), (11, 5)], [(0, 2), (2, 2), (4, 3), (7, 3), (10, 4)]],
    "funk": [[(0, 2), (3, 1), (4, 2), (7, 3), (12, 2)], [(0, 1), (2, 1), (3, 3), (8, 2), (11, 3)], [(2, 1), (3, 2), (6, 2), (10, 1), (11, 3)],
             [(0, 3), (3, 2), (6, 1), (7, 4)], [(0, 2), (2, 1), (3, 3), (6, 2), (11, 2), (14, 2)]],
    "arcade": [[(0, 2), (2, 2), (4, 2), (6, 2), (8, 4), (12, 4)], [(0, 3), (3, 3), (6, 2), (8, 3), (11, 3), (14, 2)],
               [(0, 2), (2, 2), (4, 4), (8, 2), (10, 2), (12, 4)], [(0, 4), (4, 1), (5, 1), (6, 2), (8, 4), (12, 2), (14, 2)]],
}
# How the second bar of each pair answers. Both land on a long note, which is the breath in the phrase.
TAILS = [[(0, 4), (4, 8)], [(0, 2), (2, 2), (4, 8)], [(0, 3), (3, 3), (6, 7)], [(0, 2), (2, 2), (4, 2), (6, 7)], [(2, 2), (4, 2), (6, 7)]]
# The notes a tune may use. Funk, pop and rocksteady hooks live on five: no semitones, so a riff can stay put while the
# chords move under it.
TUNE = {"funk": [0, 3, 5, 7, 10], "pop": [0, 2, 4, 7, 9], "rocksteady": [0, 2, 4, 7, 9],
        "deephouse": [0, 3, 5, 7, 10]}.get(ST, SCALE[ST])
L = len(TUNE)
LEAP = 3 if L == 7 else 2  # degrees that sound like a jump: a fourth or more
LO, HI = (-2, 12) if L == 7 else (-2, 8)
STEPS, ODDS = (0, 1, 2, 3, 4), (0.20, 0.50, 0.18, 0.07, 0.05) if L == 7 else (0.22, 0.56, 0.17, 0.05, 0)  # sizes of move
if ST == "deephouse":  # a singer repeats notes and moves by step
    ODDS = (0.36, 0.50, 0.12, 0.02, 0)


def pitch(d):
    """A tune's degree as a MIDI note. Written tunes use the whole scale, whatever notes the generator keeps to."""
    scale = SCALE[ST] if WRITTEN else TUNE
    return key + 12 + 12 * (d // len(scale)) + scale[d % len(scale)]


def deg_midi(d):
    return key + 12 + 12 * (d // L) + TUNE[d % L]


@functools.lru_cache(None)
def chord_pcs(b, on):
    r, v = chord(b, on)
    return {(r + iv) % 12 for iv in (0, *v)}


def inflect(m, b, on):
    """Bend a scale note a semitone on to a borrowed chord's own note, such as the leading tone over a major V."""
    pcs = chord_pcs(b, on)
    if m % 12 not in pcs and (L == 7 or WRITTEN):
        for step in (1, -1):
            if (m + step) % 12 in pcs and (m + step - key - lift_at(b)) % 12 not in SCALE[ST]:
                return m + step
    if ST == "deephouse" and m % 12 not in pcs:  # a held voice may not rub against a bare triad
        return next((m + step for step in (1, -1) if (m + step) % 12 in pcs), m)
    return m


def wander(d, n):
    """n scale degrees on from d: mostly steps, with every leap answered by a step back the other way."""
    out, prev = [], 0
    for _ in range(n):
        if abs(prev) >= LEAP:
            move = -int(np.sign(prev)) * int(lead_rng.integers(1, LEAP))
        else:
            move = int(lead_rng.choice(STEPS, p=ODDS)) * (1 if lead_rng.random() < (0.62 if prev > 0 else 0.42) else -1)
        if not LO <= d + move <= HI:
            move = -move
        d, prev = d + move, move
        out.append(d)
    return out


def draft(cell, closed, land):
    """One four-bar phrase as (bar, sixteenth, length, degree): a b a c. The motif comes back in bar 3, as heard or moved
    by a step or two, and c is b turned towards a cadence on a note of the last chord, land."""
    tail = TAILS[int(lead_rng.integers(len(TAILS)))]
    d0 = int(lead_rng.integers(1, L + 1))
    a = [d0] + wander(d0, len(cell) - 1)
    b = wander(a[-1], len(tail))
    shift = 0 if ST == "funk" else int(lead_rng.choice([0, 0, 0, -1, 1, 2]))
    c = wander(a[-1] + shift, len(tail))
    octave, fifth = L * round(c[-1] / L), TUNE.index(7)
    ends = [octave] if closed else [octave + fifth - L * (octave + fifth - c[-1] > L // 2), octave + 1]
    ends = [d for d in ends if deg_midi(d) % 12 in land] or [d for d in range(LO, HI + 1) if deg_midi(d) % 12 in land] or ends
    c[-1] = min(ends, key=lambda d: abs(d - c[-1]))
    c[-2] = c[-1] + int(lead_rng.choice([1, 1, -1, 2]))
    return [(k, on, ln, d) for k, (rhythm, degs) in enumerate(((cell, a), (tail, b), (cell, [d + shift for d in a]), (tail, c)))
            for (on, ln), d in zip(rhythm, degs)]


def awkwardness(notes, starts, middle):
    """How far a phrase is from something a person would hum: clashes, unanswered leaps, no shape, no landmark."""
    degs = [d for *_, d in notes]
    if min(degs) < LO or max(degs) > HI:
        return 1e9
    cost = 0.0
    for k, on, ln, d in notes:
        strong = on % 8 == 0 or ln >= 4
        for s0 in starts:
            pcs, pc = chord_pcs(s0 + k, on), inflect(deg_midi(d) + lift_at(s0 + k), s0 + k, on) % 12
            if pc not in pcs:
                rub = (pc + 1) % 12 in pcs or (pc - 1) % 12 in pcs
                cost += (0.5 if strong else 0.15) * ln * (1 + 2 * rub) / len(starts)
            elif (pc - 1) % 12 in pcs:  # the root over a major seventh: right on paper, sour over the comping
                cost += 0.3 * ln / len(starts)
    moves = np.diff(degs)
    sizes = np.abs(moves)
    sung = ST == "deephouse"
    cost += 3.0 * np.sum(sizes > LEAP + 1 - sung) + (0 if sung else 0.35) * np.sum(sizes == 0)
    cost += 1.5 * sum(abs(x) >= LEAP and (x * y > 0 or abs(y) >= LEAP) for x, y in zip(moves, moves[1:]))
    cost += 0.0 if 1 <= np.sum(sizes >= LEAP) <= 4 else 2.5                 # one leap to recognise it by, not a dozen
    cost += 1.2 * sum(x == y == z for x, y, z in zip(degs, degs[1:], degs[2:]))
    cost += 0.5 * abs(max(degs) - min(degs) - L)                            # about an octave: wide enough to be a tune
    cost += 0.8 * max(0, degs.count(max(degs)) - 2)                         # a peak only works if it is rare
    turns = np.mean(np.sign(moves[1:]) * np.sign(moves[:-1]) < 0)
    cost += 4.0 * max(0.0, turns - 0.5)                                     # zigzags are not a line
    cost += 0.5 * abs(np.mean(degs) - middle)
    return cost


def hookiness(notes):
    """What makes a short hook stick after one hearing: a single high point, struck on a strong beat in its second or
    third bar; a motif with one leap to recognise it by; a first note that is not the key note, so it leans somewhere;
    and a last note on the key note, so it closes."""
    degs = [d for *_, d in notes]
    top = max(degs)
    peaks = [(k, on) for k, on, _, d in notes if d == top]
    cost = 1.4 * (len(peaks) != 1)
    cost += 1.0 * (not any(k in (1, 2) and on % 4 == 0 for k, on in peaks))
    bar0 = [d for k, _, _, d in notes if k == 0]
    cost += 0.8 * (not any(abs(x - y) >= LEAP for x, y in zip(bar0, bar0[1:])))
    cost += 0.6 * (degs[0] % L == 0)
    cost += 0.8 * (degs[-1] % L != 0)
    return cost


def write_phrase(cell, starts, closed, middle):
    """Draft many phrases and keep the most singable. One random draw is a lottery; the best of many is a tune.
    The hook (closed) is also scored for how well it sticks."""
    land = chord_pcs(starts[0] + 3, 4)
    drafts = [draft(cell, closed, land) for _ in range(1500)]
    return min(drafts, key=lambda x: awkwardness(x, starts, middle) + (hookiness(x) if closed else 0) + 0.6 * lead_rng.random())


def compose_melody():
    """The hook, note for note each time it returns, and a verse grown from the same rhythm. Returns (bar, sixteenth,
    length, MIDI note, role): one voice calls through a hook, two trade a verse, and both play the last hook."""
    if ST not in CELLS:
        return []
    cells = CELLS[ST]
    cell = cells[int(lead_rng.integers(len(cells)))]
    starts = {L: [b for b in range(1, home) if loop(b) == 0 and letter(b) == L and stage(b) != "break"] for L in "AB"}
    out = []

    def lay(b, on, ln, d, role):
        out.append((b, on, ln, inflect(pitch(d) + lift_at(b), b, on), role))

    hook = SUNG["B"] if WRITTEN else write_phrase(cell, starts["B"] or [1], True, 5 * L / 7)
    pickup = not WRITTEN and bool(lead_rng.random() < 0.6) and hook[0][1] == 0
    for b0 in starts["B"]:
        for k, on, ln, d in hook:
            lay(b0 + k, on, ln, d, "call")
        if pickup:  # two notes climbing or falling into the downbeat
            side = -1 if hook[0][3] > 2 else 1
            for j in (2, 1):
                r0 = b0 - 1
                out.append((r0, 16 - 2 * j, 2, inflect(deg_midi(hook[0][3] + side * j) + lift_at(b0), r0, 16 - 2 * j), "call"))
    for b in range(1, home):  # a break keeps only the motif, so the hook is missed and then comes back
        if stage(b) == "break" and loop(b) in (0, 2):
            for k, on, ln, d in hook:
                if k == loop(b):
                    lay(b, on, ln, d, "ans")
    for b in range(5, home):
        if stage(b) == "final" and loop(b) == 2 and loop(b - 1) == 3:
            for k, on, ln, d in hook:
                if k >= 2:
                    lay(b + k - 2, on, ln, d, "call")
    if starts["A"]:
        thin = [n for j, n in enumerate(cell) if len(cell) < 4 or j != len(cell) - 2]
        verse = SUNG["A"] if WRITTEN else write_phrase(thin if lead_rng.random() < 0.6 else cells[int(lead_rng.integers(len(cells)))], starts["A"], False, 2 * L / 7)
        for b0 in starts["A"]:
            for k, on, ln, d in verse:
                lay(b0 + k, on, ln, d, "call" if k < 2 else "ans")
    top = max((m for *_, m, _ in out), default=0)
    if ST not in ("rumba", "powermetal"):  # their leads already play in harmony
        out += [(b, on, ln, m + (12 if top <= 79 else -12), "ans") for b, on, ln, m, role in out if stage(b) == "final"]
    return sorted(out, key=lambda n: (n[0], n[1]))


# ---- the parts ---------------------------------------------------------------------------------------------
def low(m, floor):
    """Note m moved by octaves into the octave starting at floor."""
    return floor + (m - floor) % 12


def fit_oct(m, lo=38, hi=54, target=45):
    """Place pitch-class m in [lo, hi] closest to target for smooth Fux bass motion without octave leaps."""
    cands = [m + 12 * k for k in range(-4, 5) if lo <= m + 12 * k <= hi]
    return min(cands, key=lambda x: abs(x - target)) if cands else low(m, lo)


def bass_note(r, v, nr, iv):
    """A bass figure's step as a note: '3' is the chord's third, 'n' a semitone below the next chord's root."""
    return nr - 1 if iv == "n" else r + (v[0] if iv == "3" else iv)


def third_up(m):
    """The diatonic third above m, for twin-guitar harmony."""
    pc = (m - key) % 12
    if pc not in SCALE[ST]:
        return m + 3
    j = SCALE[ST].index(pc)
    return m + (SCALE[ST][(j + 2) % 7] - pc) % 12


def sixth_below(m):
    """The diatonic sixth below m (inversion of a third above), for Congolese rumba chant guitars."""
    return third_up(m) - 12


def walk_line(r, v, nr, prev_m):
    """Four-beat jazz walking bass obeying smooth stepwise/chord-tone motion and half-step beat-4 approach."""
    m0 = fit_oct(r, 38, 52, prev_m if prev_m is not None else 44)
    third_or_fifth = r + (v[0] if keys_rng.random() < 0.55 else 7)
    m1 = fit_oct(third_or_fifth, 38, 54, m0 + (3 if keys_rng.random() < 0.6 else -2))
    nt = fit_oct(nr, 38, 52, m1)
    other = r + (7 if (m1 - r) % 12 != 7 else v[0])
    m2 = fit_oct(other, 38, 55, 0.5 * (m1 + nt))
    step_opts = [nt - 1, nt + 1]
    m3 = min(step_opts, key=lambda x: abs(x - m2)) if keys_rng.random() < 0.78 else fit_oct(nr + 7, 38, 54, m2)
    return [m0, m1, m2, m3]


BASS_FIGS = {  # (sixteenth, step, length) bass figures; each song draws distinct figures for A and B
    "rocksteady": [
        [(0, 0, 6), (6, 0, 2), (8, 7, 4), (14, 12, 2)],
        [(2, 0, 4), (6, "3", 2), (8, 7, 6), (14, "n", 2)],
        [(0, 0, 4), (4, 7, 2), (6, 9, 2), (8, 12, 4), (12, 9, 2), (14, 7, 2)],
        [(2, 0, 2), (4, 0, 4), (10, 7, 2), (12, "3", 4)],
        [(0, 0, 3), (3, "3", 3), (8, 7, 4), (12, 0, 2), (14, "n", 2)],
    ],
    "rumba": [
        [(0, 0, 4), (6, 7, 2), (8, 12, 4), (12, 7, 2), (14, "n", 2)],
        [(0, 0, 3), (3, 0, 3), (6, 7, 2), (8, "3", 4), (12, 7, 4)],
        [(0, 0, 6), (6, "3", 2), (8, 7, 6), (14, "n", 2)],
        [(0, 0, 4), (4, "3", 2), (6, 7, 2), (8, 12, 4), (14, "n", 2)],
    ],
    "sebene": [
        [(0, 0, 2), (3, 7, 2), (6, 12, 2), (8, 0, 2), (11, 7, 2), (14, "n", 2)],
        [(0, 0, 3), (3, 0, 1), (6, "3", 2), (8, 7, 3), (11, 7, 1), (14, 12, 2)],
        [(0, 0, 2), (2, "3", 2), (6, 7, 2), (8, 12, 2), (11, 7, 3), (14, "n", 2)],
    ],
    "deephouse": [  # the root, off the beat, over and over: the kick owns the beat itself
        [(2, 0, 3), (6, 0, 5), (14, 0, 2)],
        [(3, 0, 2), (6, 0, 3), (9, 0, 2), (11, 0, 2), (14, 0, 2)],
        [(2, 0, 2), (5, 0, 1), (6, 0, 3), (10, 0, 3), (14, 12, 2)],
        [(2, 0, 4), (7, 0, 3), (10, 0, 3), (14, 0, 2)],
        [(3, 0, 3), (6, 0, 4), (11, 7, 2), (14, 0, 2)],
    ],
    "funk": [
        [(0, 0, 3), (3, 0, 1), (6, 10, 1), (7, 12, 2), (10, 0, 2), (12, 7, 2), (14, "n", 2)],
        [(0, 0, 2), (3, 12, 1), (6, 10, 2), (8, 7, 2), (11, 0, 1), (12, 0, 2), (14, "n", 2)],
        [(0, 0, 1), (2, 0, 1), (3, 12, 2), (7, 10, 1), (8, 0, 2), (10, 7, 2), (13, 10, 1), (14, 12, 2)],
        [(0, 0, 2), (3, "3", 1), (4, 5, 2), (7, 7, 2), (10, 10, 2), (12, 12, 1), (14, "n", 2)],
    ],
    "disco": [
        [(0, 0, 2), (2, 12, 1), (4, 0, 2), (6, 12, 1), (8, 0, 2), (10, 12, 1), (12, 0, 2), (14, 12, 1)],
        [(0, 0, 2), (2, 12, 1), (3, 0, 1), (6, 12, 2), (8, 7, 2), (10, 12, 1), (12, 10, 2), (14, 12, 1)],
        [(0, 0, 2), (2, 12, 1), (4, 0, 2), (6, 12, 1), (8, 0, 1), (10, "3", 2), (12, 7, 2), (14, "n", 2)],
    ],
    "pop": [
        [(0, 0, 3), (3, 0, 3), (6, 0, 2), (8, 0, 3), (11, 0, 3), (14, 7, 2)],
        [(i, 0, 2) for i in range(0, 14, 2)] + [(14, "n", 2)],
        [(0, 0, 3), (3, 12, 3), (6, 0, 2), (8, 7, 4), (12, "3", 2), (14, "n", 2)],
    ],
    "arcade": [
        [(0, 0, 2), (2, 0, 2), (4, 12, 2), (6, 0, 2), (8, 0, 2), (10, 7, 2), (12, 12, 2), (14, 7, 2)],
        [(0, 0, 3), (3, 0, 1), (4, 0, 2), (6, 12, 2), (8, 0, 3), (11, 0, 1), (12, 7, 2), (14, 12, 2)],
        [(0, 0, 2), (2, 12, 2), (4, 0, 2), (6, 12, 2), (8, 7, 2), (10, 12, 2), (12, "3", 2), (14, "n", 2)],
    ],
    "dub_techno": [
        [(2, 0, 3), (6, 0, 2), (10, 0, 3), (14, 7, 2)],
        [(2, 0, 2), (6, 0, 3), (10, 7, 2), (13, 0, 2), (15, "n", 1)],
        [(2, 0, 3), (7, 0, 2), (10, 0, 3), (14, 12, 2)],
        [(2, 0, 2), (5, 0, 2), (10, 0, 3), (14, "n", 2)],
    ],
}


def figure(name):
    opts = BASS_FIGS[name]
    return opts[int(keys_rng.integers(len(opts)))]


melody = compose_melody()
SPEECH = [(float(a), float(b)) for a, b in (ARC or {}).get("speech", [])]


def spoken(t):
    return any(a - 0.05 <= t <= b + 0.15 for a, b in SPEECH)


if melody:
    # Under narration only one voice plays the tune: the answers drop out of verses and of the octave doubling, and the
    # rests they leave are where the words sit. A break keeps its motif, which is the only tune it has.
    melody = [n for n in melody if not (n[4] == "ans" and stage(n[0]) != "break" and spoken(at(n[0], n[1])))]
    # The tune lands: the key note, near where the last phrase ended, struck with the final chord.
    last = [m for b, on, ln, m, role in melody if role == "call" and b < home] or [72]
    tonic = key + lift_at(home)
    land = min((tonic + 12 * k for k in range(3, 8)), key=lambda m: abs(m - last[-1]))
    if ENDING == "stinger":  # two steps up into the key note, an octave above where the tune sat
        melody = [n for n in melody if not (n[0] == home - 1 and n[1] >= 12)]
        land += 12 if land + 12 <= max(m for *_, m, _ in melody) + 2 else 0  # never past the tune's own top
        steps = [deg_midi(d) + lift_at(home) for d in range(-4, 30) if (deg_midi(d) + lift_at(home)) < land][-2:]
        melody += [(home - 1, 12, 2, steps[0], "call"), (home - 1, 14, 2, steps[1], "call")]
    melody.append((home, 0, 12 if ENDING == "ring" else 6, land, "call"))
    melody.sort(key=lambda n: (n[0], n[1]))
TOP =max((m for *_, m, _ in melody), default=72)  # move a whole tune by octaves, never single notes: that breaks its shape
voice = None

if ST == "jazz":
    # Cool combo jazz: swung ride & brushes, voice-led Rhodes + B-section hollow-body guitar comping, Fux-smooth
    # walking upright bass, and Call-and-Response trading between vibraphone, Rhodes and jazz guitar.
    voice = str(keys_rng.choice(["vibes-rhodes", "rhodes-vibes", "vibes-guitar", "vibes", "rhodes"]))
    comp = {L: [[(2, 3), (8, 5)], [(0, 3), (6, 4), (12, 3)], [(2, 3), (10, 4)], [(0, 4), (8, 3), (14, 2)]][int(keys_rng.integers(4))]
            for L in "AB"}
    prev_v, prev_b = None, None
    for b in range(bars):
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        prev_v = voice_lead(prev_v, r, v, 55, 76)
        if b == 0:
            for k, m in enumerate(prev_v):
                play(keys, "keys", rhodes(hz(m), beat * 2.4, 0.16), at(0, 0) + k * 0.008, m, 0.92, -0.22 + 0.12 * k, voices=len(prev_v))
            w0 = walk_line(r, v, nr, None)
            for q in (2, 3):
                play(bass, "bass", upright(hz(w0[q]), beat * 0.9, 0.68), at(0, 4 * q), w0[q], 0.88)
            prev_b = w0[3]
            continue
        walk = walk_line(r, v, nr, prev_b)
        for q, m in enumerate(walk if b < bars - 1 else [fit_oct(r, 38, 50, prev_b or 43)]):
            play(bass, "bass", upright(hz(m), beat * (2.2 if b == bars - 1 else 0.92), 0.72), at(b, 4 * q), m, 0.92)
            prev_b = m
        hits_ = comp[letter(b)] + ([(14, 2)] if loop(b) == 3 and b + 1 < bars and (14, 2) not in comp[letter(b)] else [])
        for i, ln in hits_:
            cr, cv = chord(b, i)
            voicing = voice_lead(prev_v, cr, cv, 55, 76)
            prev_v = voicing
            for k, m in enumerate(voicing):
                play(keys, "keys", rhodes(hz(m), ln * s16, 0.15), at(b, i) + k * 0.006, m, 0.95, -0.26 + 0.13 * k, voices=len(voicing))
        if letter(b) == "B" and b < home:
            g_voicing = voice_lead(prev_v, r, v, 57, 77)
            for i in (4, 12):
                for k, m in enumerate(g_voicing[:3]):
                    play(keys, "keys", guitar(hz(m), s16 * 2.2, 0.10, 0.85), at(b, i) + k * 0.005, m, 0.78, 0.28, voices=len(g_voicing[:3]))
    call_bus, ans_bus = Bus(), Bus()
    for b, on, ln, m, role in melody:
        if voice == "vibes-rhodes":
            use = "vibes" if role == "call" else "rhodes"
        elif voice == "rhodes-vibes":
            use = "rhodes" if role == "call" else "vibes"
        elif voice == "vibes-guitar":
            use = "vibes" if role == "call" else "guitar"
        else:
            use = voice
        target_bus = call_bus if role == "call" else ans_bus
        pan = -0.22 if role == "call" else 0.24
        if use == "vibes":
            sig = vibes(hz(m), ln * s16 * 0.92, 0.18 if on % 8 == 0 else 0.15)
        elif use == "guitar":
            sig = guitar(hz(m), ln * s16 * 0.92, 0.16, 0.95)
        else:
            sig = rhodes(hz(m), ln * s16 * 0.92, 0.14)
        play(target_bus, "lead", sig, at(b, on), m, 1.0, pan)
    lead_mix = call_bus.x + tape_delay(ans_bus.x, beat * 0.5, 0.22, 0.12, True, 300, 3200)
    combo = drums.x * 1.12 + keys.x * 0.92 + lead_mix * 1.18
    mix = reverb(combo, 1.25, 0.17, 5800) + bass.x * 0.65

elif ST == "lofi":
    # Lo-fi hip-hop: swung boom-bap, lush voice-led maj9/m9/13th Rhodes chords with V7 phrase turnarounds, warm
    # fingered bass + sub pocket, Call-and-Response between Rhodes, nylon pluck and kalimba, and gentle SP-404 tape.
    voice = str(keys_rng.choice(["rhodes-kalimba", "pluck-rhodes", "kalimba-pluck", "rhodes", "pluck"]))
    bass_pat = [((0, 6), (7, 3), (10, 5)), ((0, 7), (10, 4), (14, 2)), ((0, 6), (6, 3), (10, 6))][int(keys_rng.integers(3))]
    prev_v = None
    for b in range(bars):
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        prev_v = voice_lead(prev_v, r, v, 54, 75)
        dur0 = (beat * 2.85) if (TURNAROUND and section_end(b)) else (bar * 0.94)
        for k, m in enumerate(prev_v):
            play(keys, "keys", rhodes(hz(m), dur0, 0.20), at(b, 0) + k * 0.015, m, 0.92, -0.24 + 0.14 * k, voices=len(prev_v))
        if TURNAROUND and section_end(b):
            tr, tv = chord(b, 12)
            prev_v = voice_lead(prev_v, tr, tv, 54, 75)
            for k, m in enumerate(prev_v):
                play(keys, "keys", rhodes(hz(m), beat * 1.05, 0.16), at(b, 12) + k * 0.012, m, 0.84, -0.20 + 0.13 * k, voices=len(prev_v))
        if b == 0:
            m_pick = low(nr, 36) - 1
            play(bass, "bass", ebass(hz(m_pick), beat * 0.85, 0.62), at(0, 12), m_pick, 0.82,
                 layer=sub(hz(m_pick), beat * 0.85, vel=0.22))
            continue
        for i, ln in (bass_pat if b < bars - 1 else [(0, 10)]):
            step_iv = 0 if i == 0 else (7 if i < 12 else "n")
            m = bass_note(low(r, 36), v, low(nr, 36), step_iv)
            play(bass, "bass", ebass(hz(m), ln * s16 * 0.92, 0.68), at(b, i), m, 0.88,
                 layer=sub(hz(m), ln * s16 * 0.92, vel=0.24))
    call_bus, ans_bus = Bus(), Bus()
    for b, on, ln, m, role in melody:
        if "-" in voice:
            c_inst, a_inst = voice.split("-")
            use = c_inst if role == "call" else a_inst
        else:
            use = voice if letter(b) == "A" else ("kalimba" if voice == "rhodes" else "rhodes")
        target_bus = call_bus if role == "call" else ans_bus
        pan = -0.18 if role == "call" else 0.24
        if use == "kalimba":
            sig = kalimba(hz(m), ln * s16 * 0.9, 0.18)
        elif use == "pluck":
            sig = pluck(hz(m), ln * s16 * 0.9, 0.16)
        else:
            sig = rhodes(hz(m), ln * s16 * 0.9, 0.13)
        play(target_bus, "lead", sig, at(b, on), m, 1.0, pan)
    kit = drums.x * 0.78 + np.tanh(drums.x * 2.4) * 0.11
    lead_mix = call_bus.x + tape_delay(ans_bus.x, s16 * 3, 0.34, 0.22, True, 280, 3200)
    bed = duck(widen(keys.x, 2.4, 0.38, 0.24) * 0.92 + lead_mix * 1.25, kicks, 0.30, 0.22)
    mix = reverb(bed, 1.45, 0.18, 4600) + kit + duck(bass.x, kicks, 0.25, 0.16) * 0.72
    mix = lofi_tape(mix)

elif ST == "garage":
    # UK 2-step / future garage: shuffled two-step pocket, lush voice-led minor-9th pads + syncopated Rhodes chords
    # from Bar 0, gliding Reese/sub bass, and call-and-response between bright piano and kalimba/Rhodes.
    ans_tone = str(keys_rng.choice(["kalimba", "rhodes"]))
    voice = f"piano-{ans_tone}"
    pad_bus, piano_bus, ans_bus = Bus(), Bus(), Bus()
    prev_sub, prev_v = None, None
    for b in range(bars):
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        prev_v = voice_lead(prev_v, r, v, 55, 76)
        if b == 0 or loop(b) % 2 == 0:
            play(pad_bus, "fx", pad([hz(m) for m in prev_v], bar * 0.85, 0.40, 2100), at(b, 0), prev_v[0], 0.82)
        stab_steps = (0,) if b == 0 else ((0, 10) if loop(b) % 2 == 0 else (0, 6, 12))
        for st_i in stab_steps:
            cr, cv = chord(b, st_i)
            sv = voice_lead(prev_v, cr, cv, 55, 76)
            prev_v = sv
            for k, m in enumerate(sv):
                play(keys, "keys", rhodes(hz(m), s16 * (3.2 if st_i == 0 else 2.2), 0.14),
                     at(b, st_i) + k * 0.007, m, 0.85, -0.24 + 0.14 * k, voices=len(sv))
        if b == 0:
            m0 = low(r, 36)
            play(bass, "bass", sub(hz(m0), beat * 1.6, vel=0.62), at(0, 8), m0, 0.82)
            prev_sub = m0
            continue
        pattern = KICKS[letter(b) == "B"][loop(b) % 2]
        starts = [at(b, i) for i in pattern] + [at(b + 1, 0)]
        for k, st_i in enumerate(pattern):
            base_m = low(r, 36)
            note = (low(nr, 36) - 1) if (k == len(pattern) - 1 and loop(b) % 2 and b + 1 < home) else \
                (base_m + 7 if (k == len(pattern) - 1 and loop(b) % 2 == 0 and base_m + 7 <= 48) else base_m)
            dur = (starts[k + 1] - starts[k]) * 0.92
            if letter(b) == "B" or k == 0:
                play(bass, "bass", ebass(hz(note), dur, 0.56), starts[k], note, 0.78,
                     layer=sub(hz(note), dur, hz(prev_sub) if prev_sub else None, 0.58))
            else:
                play(bass, "bass", sub(hz(note), dur, hz(prev_sub) if prev_sub else None, 0.72), starts[k], note, 0.88)
            prev_sub = note
    for b, on, ln, m, role in melody:
        if role == "call":
            play(piano_bus, "lead", house_piano(hz(m), min(ln, 4) * s16), at(b, on), m, 1.0, -0.22)
        else:
            sig = kalimba(hz(m), ln * s16 * 0.9, 0.18) if ans_tone == "kalimba" else rhodes(hz(m), ln * s16 * 0.9, 0.14)
            play(ans_bus, "lead", sig, at(b, on), m, 0.96, 0.24)
    rain = sg.sosfilt(sos_bp(2400, 8200), noise_rng.standard_normal(N)) * 0.0055
    pads = widen(pad_bus.x, 3.2, 0.42, 0.36) * 0.78 + keys.x * 0.82
    piano_fx = tape_delay(piano_bus.x, s16 * 3, 0.38, 0.28, True, 320, 3400) * 1.18
    ans_fx = tape_delay(ans_bus.x, s16 * 2, 0.32, 0.24, True, 300, 3800) * 1.05
    air = reverb(pads + piano_fx + ans_fx, 2.3, 0.30, 5200) + rain[:, None]
    mix = duck(air, kicks, 0.42, 0.20) + duck(bass.x, kicks, 0.32, 0.14) * 0.74 + drums.x * 1.10

elif ST == "fighter":
    # Arcade fighter: cold-open power hit + synth pickup, tight palm-muted rhythm chugs + open power accents through
    # 4x12 cabinet simulation, punchy bass, and call-and-response between FM brass and stereo arcade arps.
    voice = "brass-vs-arp"
    penta = [0, 3, 5, 7, 10]
    shape = {L: [(0, 2, 4, 5, 7, 5, 4, 2), (0, 4, 2, 4, 5, 7, 5, 4), (5, 4, 2, 0, 2, 4, 5, 7)][int(keys_rng.integers(3))] for L in "AB"}
    rain_ = {L: [(int(i), int(n)) for i, n in zip(keys_rng.choice(16, 3, replace=False), keys_rng.integers(0, 5, 3))] for L in "AB"}
    gtr_rhy, gtr_lead, syn_lead = Bus(), Bus(), Bus()
    for b in range(bars):
        r, v = chord(b, 0)
        root = low(r, 40)
        if b == 0:
            play(gtr_rhy, "keys", power([hz(root + x) for x in (0, 7, 12)], beat * 2.2, 0.42), at(0, 0), root, 0.95)
            play(bass, "bass", dist_bass(hz(root - 12), beat * 2.0, 0.58), at(0, 0), root - 12, 0.9)
            for i in range(8, 16):
                note = low(key, 60) + penta[(i - 8) % 5] + (12 if i >= 13 else 0)
                play(syn_lead, "lead", pulse(hz(note), s16 * 0.82, 0.18), at(0, i), note, 0.92, 0.28 if i % 2 else -0.28)
            continue
        for q in range(4):
            for i in (0, 2, 3):
                step_i = q * 4 + i
                cr, _ = chord(b, step_i)
                c_root = low(cr, 40)
                up = 12 if (q == 3 and i == 3) else 0
                play(bass, "bass", dist_bass(hz(c_root - 12 + up), s16 * (1.75 if i == 0 else 0.88), 0.58),
                     at(b, step_i), c_root - 12 + up, 0.90)
        acc_steps = (0, 6, 10, 12) if letter(b) == "B" else (0, 6, 10)
        for i in range(0, 16, 2):
            cr, _ = chord(b, i)
            c_root = low(cr, 40)
            if i in acc_steps or b >= home:
                play(gtr_rhy, "keys", power([hz(c_root + x) for x in (0, 7, 12)], s16 * (3.2 if b >= home else 1.85), 0.40),
                     at(b, i), c_root, 0.94, -0.35 if (i // 2) % 2 == 0 else 0.35)
                if b >= home and i == 0:
                    break
            else:
                play(gtr_rhy, "keys", mute_gtr([hz(c_root), hz(c_root + 7)], s16 * 0.95, 0.36),
                     at(b, i), c_root, 0.84, -0.38 if (i // 2) % 2 == 0 else 0.38)
        if b < home:
            is_call = loop(b) % 2 == 0
            if not is_call or stage(b) == "break":  # the arpeggio answers the tune and never talks over it
                arp = shape[letter(b)][::-1] if loop(b) == 3 else shape[letter(b)]
                arp_gain = 0.5 if letter(b) == "B" else 0.62
                for i in range(16):
                    n_ = arp[i % 8]
                    note = low(r, 60) + 12 + penta[n_ % 5] + 12 * (n_ // 5)
                    note -= (note - key) % 12 not in SCALE[ST]
                    play(syn_lead, "lead", pulse(hz(note), s16 * 0.8, 0.20 if i % 4 == 0 else 0.14),
                         at(b, i), note, arp_gain, 0.30 if i % 2 else -0.30)
            if loop(b) % 2:
                for i, n_ in rain_[letter(b)]:
                    play(fx, "fx", blip(hz(low(key, 72) + penta[n_]), 0.11), at(b, i), low(key, 72) + penta[n_], 0.9, 0.55 if i % 2 else -0.55)
    for b, on, ln, m, role in melody:
        if role == "call" or letter(b) == "A":
            play(gtr_lead, "lead", arcade_brass(hz(m), ln * s16 * 0.92), at(b, on), m, 1.0, -0.16)
        else:
            play(syn_lead, "lead", pulse(hz(m), ln * s16 * 0.85, 0.15), at(b, on), m, 0.9, 0.2)
    rhy_wall = widen(cab_sim(gtr_rhy.x), 2.6, 0.52, 0.42)
    brass = tape_delay(gtr_lead.x, s16 * 3, 0.30, 0.20, True, 320, 3200)
    arcade = reverb(brass * 1.10 + syn_lead.x * 0.82 + fx.x * 1.15, 0.85, 0.18, 5600)
    bass_clean = sg.sosfilt(sos_hp(42), bass.x, axis=0)
    mix = drums.x * 0.88 + duck(bass_clean * 0.68 + rhy_wall * 0.78, kicks, 0.22, 0.08) + arcade

elif ST == "rocksteady":
    # Kingston rocksteady: one-drop pocket, Studio One melodic electric bass, voice-led guitar + piano skank on 2 & 4,
    # high-passed Hammond organ shuffle bubble, and tenor/trombone calls answered by organ or jazz guitar.
    voice = str(keys_rng.choice(["tenor-organ", "tenor-guitar", "tenor-tenor"]))
    figs = {L: figure("rocksteady") for L in "AB"}
    skank_at = {L: [(4, 12), (4, 12, 14), (4, 6, 12, 14)][int(keys_rng.integers(3))] for L in "AB"}
    organ_bus, mel_bus, ans_bus = Bus(), Bus(), Bus()
    prev_v = None
    for b in range(bars):
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        prev_v = voice_lead(prev_v, r, v, 56, 75)
        if b == 0:
            play(organ_bus, "keys", organ([hz(m) for m in prev_v], beat * 1.9, 0.13), at(0, 0), prev_v[0], 0.90, -0.16)
            play(bass, "bass", ebass(hz(low(r, 36)), beat * 1.4, 0.66), at(0, 0), low(r, 36), 0.86)
            for i in (4, 12):
                play(keys, "keys", strum([hz(m) for m in prev_v], s16 * 0.62, 0.28), at(0, i), prev_v[0], 0.92, 0.32)
                for k, m in enumerate(prev_v):
                    play(keys, "keys", rhodes(hz(m), s16 * 0.60, 0.09), at(0, i) + 0.004 * k, m, 0.88, -0.30, voices=len(prev_v))
            for i, m in ((10, low(r, 36) + 7), (14, low(nr, 36) - 1)):
                play(bass, "bass", ebass(hz(m), s16 * 1.8, 0.68), at(0, i), m, 0.88)
            continue
        for i, iv, ln in (figs[letter(b)] if b < bars - 1 else [(0, 0, 10)]):
            cr, cv = chord(b, i)
            m = bass_note(low(cr, 36), cv, low(nr, 36), iv)
            play(bass, "bass", ebass(hz(m), ln * s16 * 0.92, 0.74), at(b, i), m, 0.94)
        for i in skank_at[letter(b)]:
            cr, cv = chord(b, i)
            sv = voice_lead(prev_v, cr, cv, 56, 75)
            prev_v = sv
            play(keys, "keys", strum([hz(m) for m in sv], s16 * 0.60, 0.28), at(b, i), sv[0], 0.96, 0.32)
            for k, m in enumerate(sv):
                play(keys, "keys", rhodes(hz(m), s16 * 0.58, 0.085), at(b, i) + 0.004 * k, m, 0.90, -0.30, voices=len(sv))
        bubble_steps = (2, 6, 10, 14) if letter(b) == "B" else ((6, 14) if b < home else ())
        for i in bubble_steps:
            cr, cv = chord(b, i)
            ov = voice_lead(prev_v, cr, cv, 55, 73)
            play(organ_bus, "keys", organ([hz(m) for m in ov], s16 * 1.15, 0.13 if letter(b) == "B" else 0.085),
                 at(b, i), ov[0], 0.90, -0.16)
    for b, on, ln, m, role in melody:
        use = voice.split("-")[role == "ans"]
        pan = 0.18 if role == "call" else -0.22
        if use == "tenor":
            mm = m - 12 if TOP > 82 else m
            play(mel_bus, "lead", tenor(hz(mm), ln * s16 * 0.92, 0.17), at(b, on), mm, 1.0, pan)
        elif use == "guitar":
            play(ans_bus, "lead", guitar(hz(m), ln * s16 * 0.92, 0.16, 0.95), at(b, on), m, 1.0, pan)
        else:
            play(ans_bus, "lead", organ([hz(m)], ln * s16 * 0.92, 0.16, (1, 0.6, 0.25, 0.4)), at(b, on), m, 0.96, pan)
    organ_clean = sg.sosfilt(sos_hp(185, 2), organ_bus.x, axis=0)
    lead_dub = tape_delay(mel_bus.x + ans_bus.x, s16 * 3, 0.28, 0.18, True, 280, 2600)
    skank = widen(keys.x + organ_clean * 0.85, 2.2, 0.42, 0.20)
    top_mix = limit(drums.x, 5.5) * 1.10 + skank * 0.96 + lead_dub * 1.12
    mix = reverb(top_mix, 1.18, 0.16, 4400) + bass.x * 0.86

elif ST == "rumba":
    # Congolese rumba: one sweet guitar sings over a light picked accompaniment, clave and congas. The hook adds a sixth
    # below its held notes, and a short sebene figure fills only the holes between its phrases.
    voice = "chant-and-sebene"
    figs = {"A": figure("rumba"), "B": figure("sebene")}
    arp = [int(x) for x in keys_rng.permutation(4)]
    # Sebene riffs: a rocking figure round one high note.
    riffs = [(3, 1, 2, 3), (4, 3, 1, 4), (2, 3, 4, 2), (5, 3, 4, 3)]
    sebene = riffs[int(keys_rng.integers(len(riffs)))]
    chant_bus, misolo_bus = Bus(), Bus()
    prev_v = None
    for b in range(bars):
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        prev_v = voice_lead(prev_v, r, v, 57, 76)
        if b == 0:
            tones0 = list(prev_v[:4]) if len(prev_v) >= 4 else [low(r, 59) + iv for iv in (0, v[0], 7, 12)]
            for k, i in enumerate(range(0, 16, 2)):
                m = tones0[arp[k % len(tones0)]]
                play(keys, "keys", guitar(hz(m), s16 * 1.8, 0.12, 1.15), at(0, i), m, 0.92, -0.36)
            for i, m in ((12, low(r, 36) + 7), (14, low(nr, 36) - 1)):
                play(bass, "bass", ebass(hz(m), s16 * 1.8, 0.70), at(0, i), m, 0.88)
            continue
        for i, iv, ln in (figs[letter(b)] if b < bars - 1 else [(0, 0, 10)]):
            cr, cv = chord(b, i)
            m = bass_note(low(cr, 36), cv, low(nr, 36), iv)
            play(bass, "bass", ebass(hz(m), ln * s16 * 0.92, 0.74), at(b, i), m, 0.92)
        if letter(b) == "A" or b >= home:
            for k, i in enumerate((0, 3, 6, 10)):
                cr, cv = chord(b, i)
                tv = voice_lead(prev_v, cr, cv, 57, 76)
                prev_v = tv
                tones = list(tv) + ([tv[0] + 12] if len(tv) < 4 else [])
                m = tones[arp[k % 4] % len(tones)]
                play(keys, "keys", guitar(hz(m), s16 * 1.8, 0.115, 1.15), at(b, i), m, 0.92, -0.38)
        else:
            six = [low(r, 64) + o + iv for o in (0, 12) for iv in (0, v[0], 7)]
            if loop(b) == 3:
                for k, i in enumerate((8, 10, 12, 14)):
                    m = six[sebene[k] % len(six)]
                    m -= 12 if m > 84 else 0
                    play(misolo_bus, "lead", guitar(hz(m), s16 * 1.6, 0.12, 1.3), at(b, i), m, 0.62, -0.28)
            for k, i in enumerate((0, 6, 10)):
                m = prev_v[k % len(prev_v)]
                play(keys, "keys", guitar(hz(m), s16 * 1.45, 0.11, 1.12), at(b, i), m, 0.90, -0.38)
    for b, on, ln, m, role in melody:
        play(chant_bus, "lead", guitar(hz(m), ln * s16 * 0.94, 0.155, 1.28), at(b, on), m, 1.0, 0.2 if role == "call" else -0.1)
        if letter(b) == "B" and stage(b) != "break" and (ln >= 4 or stage(b) == "final"):
            h = sixth_below(m)
            play(chant_bus, "lead", guitar(hz(h), ln * s16 * 0.94, 0.105, 1.18), at(b, on) + 0.004, h, 0.72, -0.06)
    rhy_gtr = keys.x * 0.95
    lead_gtr_mix = chant_bus.x * 1.18 + tape_delay(misolo_bus.x, s16 * 3, 0.28, 0.18, True, 320, 3800) * 1.15
    mix = drums.x * 0.78 + bass.x * 0.82 + reverb(rhy_gtr + lead_gtr_mix, 1.22, 0.17, 5400)

elif ST == "powermetal":
    # European power metal: double-kick thunder, tight palm-muted rhythm chugs + open power accents through 4x12 cab
    # simulation, symphonic choir swells, and Call-and-Response between harmonized twin leads and neoclassical keys.
    voice = str(keys_rng.choice(["twin-vs-keys", "twin-guitars", "trade"]))
    vowel = {L: str(keys_rng.choice(["ah", "oo"])) for L in "AB"}
    gtr_rhy, gtr_lead, syn_lead = Bus(), Bus(), Bus()
    prev_v = None
    for b in range(bars):
        r, v = chord(b, 0)
        root = low(r, 40)
        prev_v = voice_lead(prev_v, r, v, 55, 76)
        if b == 0:
            play(gtr_rhy, "keys", power([hz(root + x) for x in (0, 7, 12)], bar * 0.92, 0.42), at(0, 0), root, 0.95)
            play(fx, "fx", choir([hz(m) for m in prev_v], bar * 0.95, 0.50, vowel["A"]), at(0, 0), prev_v[0], 0.92)
            play(bass, "bass", dist_bass(hz(root - 12), beat * 2.5, 0.56), at(0, 0), root - 12, 0.90)
            continue
        for i in range(0, 16, 2):
            cr, _ = chord(b, i)
            b_root = low(cr, 40)
            play(bass, "bass", dist_bass(hz(b_root - 12), s16 * 1.72, 0.56), at(b, i), b_root - 12, 0.90)
        if letter(b) == "B" or b >= home:
            chord_hits = (0,) if b >= home else ((0, 8, 12) if loop(b) == 3 else (0, 8))
            for i in chord_hits:
                cr, cv = chord(b, i)
                c_root = low(cr, 40)
                dur_c = (bar * 0.95) if b >= home else (beat * (0.95 if i == 12 else 1.88))
                play(gtr_rhy, "keys", power([hz(c_root + x) for x in (0, 7, 12)], dur_c, 0.42),
                     at(b, i), c_root, 0.95, -0.35 if i == 0 else 0.35)
            play(fx, "fx", choir([hz(m) for m in prev_v], bar * 0.98, 0.52, vowel[letter(b)]), at(b, 0), prev_v[0], 0.94)
        else:
            for i in range(0, 16, 2):
                cr, _ = chord(b, i)
                c_root = low(cr, 40)
                if i in (0, 12) and (i == 0 or (TURNAROUND and section_end(b))):
                    play(gtr_rhy, "keys", power([hz(c_root + x) for x in (0, 7, 12)], s16 * 1.85, 0.40),
                         at(b, i), c_root, 0.92, -0.36 if i == 0 else 0.36)
                else:
                    play(gtr_rhy, "keys", mute_gtr([hz(c_root), hz(c_root + 7)], s16 * 0.98, 0.37),
                         at(b, i), c_root, 0.85, -0.38 if (i // 2) % 2 == 0 else 0.38)
    for b, on, ln, m, role in melody:
        hi_m = m + 12 if TOP + 12 <= 91 else m
        twin = ln >= 4 or stage(b) == "final"
        use_keys = (voice == "twin-vs-keys" and role == "ans") or (voice == "trade" and letter(b) == "B" and role == "ans")
        if use_keys:
            play(syn_lead, "lead", pulse(hz(hi_m), ln * s16 * 0.90, 0.22), at(b, on), hi_m, 0.98, 0.22)
            h_low = sixth_below(hi_m)
            if twin:
                play(syn_lead, "lead", pulse(hz(h_low), ln * s16 * 0.90, 0.14), at(b, on) + 0.004, h_low, 0.78, -0.18)
        else:
            play(gtr_lead, "lead", lead_gtr(hz(hi_m), ln * s16 * 0.94, 0.21), at(b, on), hi_m, 1.0, -0.26)
            h = third_up(hi_m)
            if twin and h <= 89:
                play(gtr_lead, "lead", lead_gtr(hz(h), ln * s16 * 0.94, 0.15), at(b, on) + 0.005, h, 0.88, 0.26)
    rhythm = widen(cab_sim(gtr_rhy.x), 2.8, 0.48, 0.48)
    solo = tape_delay(cab_sim(gtr_lead.x), s16 * 3, 0.30, 0.20, True, 340, 3300)
    neo_keys = tape_delay(syn_lead.x, s16 * 2, 0.28, 0.20, True, 360, 4200)
    anthem = reverb(solo * 1.06 + neo_keys * 0.95 + widen(fx.x, 3.2, 0.42, 0.35) * 0.92, 1.65, 0.22, 5800)
    bass_clean = sg.sosfilt(sos_hp(42), bass.x, axis=0)
    mix = drums.x * 0.84 + duck(bass_clean * 0.65 + rhythm * 0.78, kicks, 0.14, 0.06) + anthem

elif ST == "deephouse":
    # Vocal deep house: a pluck figure that never stops, an off-beat bass on the root, held triads and one wordless singer.
    # "afro" plucks a kalimba and lets the congas talk; "melodic" plucks a saw. A verse is filtered and thin, a break loses
    # the kick, and the hook drops with everything open.
    voice = f"{dh_mode}-vox"
    fig = figure("deephouse")
    RIFFS = [(0, 3, 6, 8, 11, 14), (0, 3, 6, 9, 12, 14), (0, 3, 6, 10, 13), (3, 6, 9, 11, 14), (0, 3, 7, 10, 14)]
    steps = RIFFS[int(keys_rng.integers(len(RIFFS)))]
    turn = int(keys_rng.integers(1, 3))  # how many notes of the second bar answer the first

    def riff_note(d, b, i):
        return inflect(low(key, 55) + 12 * (d // L) + TUNE[d % L], b, i)

    def draft_riff():
        d, one = int(keys_rng.integers(0, 4)), []
        for _ in steps:
            one.append(d)
            d = int(np.clip(d + keys_rng.choice([-2, -1, -1, 0, 1, 1, 2]), -1, 5))
        two = one[:-turn] + [int(np.clip(x + keys_rng.choice([-1, 1, 2]), -1, 5)) for x in one[-turn:]]
        return one, two

    def riff_cost(pair):
        cost = 2.0 * abs(len(set(pair[0])) - 3) + 0.4 * sum(a == b_ for a, b_ in zip(pair[0], pair[0][1:]))
        for b_ in range(4):
            r, q = PROG["A"][b_]
            pcs = {(key + r + iv) % 12 for iv in (0, *VOICING[q])}
            cost += sum((low(key, 55) + TUNE[d % L]) % 12 not in pcs for d in pair[b_ % 2]) / 4
        return cost

    riff = min((draft_riff() for _ in range(200)), key=riff_cost)
    pad_bus, riff_bus, vox_bus, echo_bus, rise_bus = Bus(), Bus(), Bus(), Bus(), Bus()
    prev_v, opening = None, []
    for b in range(bars):
        r, v = chord(b, 0)
        st_ = stage(b)
        prev_v = voice_lead(prev_v, r, v, 53, 70)
        play(pad_bus, "fx", pad([hz(m) for m in prev_v], bar * 0.98, 0.40, 1900 if dh_mode == "melodic" else 1300), at(b, 0), prev_v[0], 0.9 if st_ == "break" else 0.7)
        opening.append({"intro": 0.55, "verse": 0.2 + 0.12 * loop(b), "break": 0.15 + 0.2 * loop(b)}.get(st_, 1.0))
        if b >= home:
            m = low(r, 31)
            play(bass, "bass", sub(hz(m), bar * 0.8, vel=0.7), at(b, 0), m, 0.85)
            continue
        for i, d in zip(steps, riff[b % 2 if st_ == "intro" else loop(b) % 2]):
            m = riff_note(d, b, i)
            play(riff_bus, "keys", house_pluck(hz(m), s16 * 1.7, 0.2), at(b, i), m, 0.95 if i % 8 == 0 else 0.82, -0.16 if i % 4 else 0.1)
        if b == 0:
            continue
        for i, iv, ln in fig:
            m = bass_note(low(r, 31), v, r, iv)
            dur = ln * s16 * 0.9
            play(bass, "bass", ebass(hz(m), dur, 0.46), at(b, i), m, 0.80, layer=sub(hz(m), dur, vel=0.80))
        if b + 1 < home and loop(b) == 3 and stage(b + 1) in ("hook", "final"):
            rise_bus.add(uplift(bar), at(b, 0), 1.0, 0.0)
    for b, on, ln, m, role in melody:
        m -= 12 if TOP > 77 else 0
        if role == "ans" and stage(b) == "final":  # the pluck doubles the singer through the last hook
            play(echo_bus, "lead", house_pluck(hz(m), ln * s16 * 0.8, 0.16), at(b, on), m, 0.6, 0.3)
        elif role == "call" or stage(b) == "break":  # in a verse the singer leaves the second half to the figure
            play(vox_bus, "lead", vox(hz(m), ln * s16 * 0.94, 0.20), at(b, on), m, 1.0, 0.0)
    knots = [at(b, 0) for b in range(bars)] + [N / SR]
    level = np.interp(np.arange(N) / SR, knots, opening + opening[-1:])[:, None]
    dark = sg.sosfilt(sos_lp(650), riff_bus.x, axis=0)
    plucks = dark + level * (riff_bus.x - dark)
    plucks = plucks + tape_delay(plucks + echo_bus.x, s16 * 3, 0.42, 0.34, True, 320, 4200) * 0.8
    sung = sg.sosfilt(sos_hp(190), vox_bus.x, axis=0)
    sung = widen(sung, 2.2, 0.35, 0.2) * 1.9 + tape_delay(sung, s16 * 6, 0.35, 0.22, True, 400, 3600)
    pads = widen(sg.sosfilt(sos_hp(180), pad_bus.x, axis=0), 3.4, 0.40, 0.42) * (0.62 + 0.3 * level)
    bed = duck(reverb(pads + plucks, (2.0, 1.4, 2.8)[take], (0.24, 0.18, 0.32)[take], 5200), kicks, (0.78, 0.84, 0.72)[take], beat * 0.30) * 0.62
    sung *= 1.25 * rms(bed) / (rms(sung) + 1e-9)
    top = duck(reverb(sung, 2.2, 0.26, 5600), kicks, 0.25, beat * 0.25)
    low_end = duck(bass.x, kicks, 0.92, beat * 0.22) * (0.50, 0.54, 0.47)[take]
    mix = bed + top + low_end + drums.x * 1.12 + rise_bus.x

elif ST in ("pop", "funk", "arcade"):
    # Hook-first songs: a bass riff, a chopped rhythm part, section chords and one clear lead over them. The verse keeps the
    # rhythm part alone; the hook adds the section (brass or strings) and, in pop and arcade, an arpeggio.
    voice = f"{LEAD_A[1]}-{LEAD_B[1]}"
    figs = {L: figure("disco" if funk_mode == "disco" else ST) for L in "AB"}
    CHOPS = {"pop": [[(0, 3), (3, 3), (6, 2), (8, 3), (11, 3), (14, 2)], [(2, 2), (6, 2), (10, 2), (14, 2)]],
             "funk": [[(2, 1), (3, 1), (6, 1), (10, 1), (11, 1), (14, 1)], [(0, 1), (3, 1), (6, 1), (7, 1), (10, 1), (13, 1), (14, 1)],
                      [(4, 1), (7, 1), (10, 1), (12, 1), (15, 1)]],
             "arcade": [[(2, 1), (6, 1), (10, 1), (14, 1)], [(0, 2), (3, 2), (6, 2), (10, 2), (14, 1)]]}[ST]
    STABS = {"pop": [[(0, 15)]], "funk": [[(3, 1), (6, 2)], [(0, 1), (3, 2)], [(10, 1), (12, 1), (14, 2)]],
             "arcade": [[(0, 3), (3, 3), (6, 9)], [(0, 6), (6, 9)]]}[ST]
    chop = {L: CHOPS[int(keys_rng.integers(len(CHOPS)))] for L in "AB"}
    stab = STABS[int(keys_rng.integers(len(STABS)))]
    arp = [(0, 1, 2, 3, 2, 1, 2, 3), (0, 2, 1, 3, 2, 3, 1, 2), (3, 2, 1, 0, 1, 2, 3, 2)][int(keys_rng.integers(3))]
    stab_bus, arp_bus, ans_bus = Bus(), Bus(), Bus()
    prev_v = None
    for b in range(bars):
        out_ = b >= home
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        prev_v = voice_lead(prev_v, r, v, 55, 76)
        for i, iv, ln in ([(0, 0, 14)] if out_ else figs[letter(b)] if b else figs[letter(b)][-2:]):
            cr, cv = chord(b, i)
            # A figure's flat seventh only fits a chord that has one.
            m = bass_note(low(cr, 33), cv, low(nr, 33), 7 if iv == 10 and 10 not in cv else iv)
            play(bass, "bass", ebass(hz(m), ln * s16 * 0.86, 0.74), at(b, i), m, 1.0 if i % 8 == 0 else 0.86)
        for i, ln in ([(0, 14)] if out_ else chop[letter(b)]):
            cr, cv = chord(b, i)
            sv = voice_lead(prev_v, cr, cv, 55, 74)
            sv = sv if ST == "funk" else [m for m in sv if (m - cr) % 12][:3]  # the bass has the root
            play(keys, "keys", comp_chop([hz(m) for m in sv], ln * s16 * 0.85, 0.22), at(b, i), sv[0], 0.95 if i % 4 else 0.82, -0.3)
        full = letter(b) == "B" and b > 0
        if out_ or (full and (ST != "funk" or loop(b) % 2)):
            for i, ln in ([(0, 14)] if out_ else stab):
                cr, cv = chord(b, i)
                sv = voice_lead(prev_v, cr, cv, 55, 76)
                play(stab_bus, "keys", comp_stab([hz(m) for m in sv], ln * s16 * 0.9, 0.16 if ST == "funk" else 0.10), at(b, i), sv[0], 0.95, 0.28)
        if ST in ("pop", "arcade") and not out_ and (b == 0 or full and loop(b) % 2):
            for i in range(0, 16, 2):
                cr, cv = chord(b, i)
                tones = voice_lead(prev_v, cr, cv, 60, 79)
                m = tones[arp[i // 2] % len(tones)] + 12
                play(arp_bus, "fx", pluck(hz(m), s16 * 1.8, 0.08), at(b, i), m, 0.85 if i % 4 == 0 else 0.65, 0.45 if i % 4 else -0.45)
        if ST == "funk" and not full:
            for k, m in enumerate(prev_v):
                play(arp_bus, "fx", rhodes(hz(m), bar * 0.5, 0.07), at(b, 0) + 0.006 * k, m, 0.85, 0.2, voices=len(prev_v))
    for b, on, ln, m, role in melody:
        m -= 12 if TOP > 86 else 0
        short = 0.96 if ln >= 4 else 0.86 if ST != "funk" else 0.7
        if role == "call":
            play(lead, "lead", hook_lead(hz(m), ln * s16 * short, 0.20), at(b, on), m, 1.05, 0.04)
        else:
            play(ans_bus, "lead", hook_answer(hz(m), ln * s16 * short, 0.17), at(b, on), m, 0.8 if stage(b) == "final" else 1.0, 0.22)
    wet = {"pop": 0.18, "funk": 0.10, "arcade": 0.15}[ST]
    tune = tape_delay(lead.x, s16 * 3, 0.26, 0.14, True, 320, 3800) * 1.25 + tape_delay(ans_bus.x, s16 * 2, 0.3, 0.2, True, 320, 4200)
    back = keys.x * 0.72 + widen(stab_bus.x, 2.8, 0.4, 0.3) * 0.72 + arp_bus.x * 0.8
    mix = drums.x * (0.76 if ST == "funk" else 0.86) + duck(bass.x, kicks, 0.28, 0.07) * 0.82 + reverb(duck(back, kicks, 0.2, 0.09) + tune, 1.2, wet, 5800)

else:
    # Berlin / Basic Channel Dub Techno & Warehouse Acid Techno:
    # - dub: six bars of i9, two of iv7; leave space for the repeats between stabs
    # - acid: Call-and-Response 16-step Phrygian TB-303 line with accents/slides, offbeat sub anchor & warehouse stabs
    voice = tech_mode
    line = {}
    for L in "AB":
        call_steps = [(True, 0, True, False)] + [
            (bool(keys_rng.random() < 0.72), [0, 0, 1, 3, 7, 10][int(keys_rng.integers(6))],
             bool(keys_rng.random() < 0.28), bool(keys_rng.random() < 0.18)) for _ in range(7)]
        # The answer is the call again with its last two steps turned, so the line is a riff and not a stream of notes.
        turn = [(True, [12, 10, 7, 3, 15][int(keys_rng.integers(5))], True, bool(keys_rng.random() < 0.5)) for _ in range(2)]
        ans_steps = call_steps[:6] + turn
        line[L] = call_steps + ans_steps
    call_at = {L: int(keys_rng.choice([2, 3, 6])) for L in "AB"}
    dub_figs = {L: figure("dub_techno") for L in "AB"}
    pad_bus, dub_bus, organ_bus, acid_bus = Bus(), Bus(), Bus(), Bus()
    prev_v = None
    for b in range(bars):
        r, v = chord(b, 0)
        nr, _ = chord(b + 1, 0)
        root = low(r, 40)
        prev_v = voice_lead(prev_v, r, v, 53, 74)
        if voice == "acid" and (b == 0 or loop(b) == 0):
            play(pad_bus, "keys", pad([hz(m) for m in prev_v], bar * 1.08, 0.34, 1350),
                 at(b, 0), prev_v[0], 0.92)
        if voice == "acid":
            phrase_lift = 1.25 if loop(b) == 2 else 1.0  # Rule of Three filter climax before turnaround
            cut = (460 + 1450 * (0.5 - 0.5 * np.cos(2 * np.pi * b / max(8, 2 * P)))) * phrase_lift
            glide = None
            for i, (on, iv, acc, slide) in enumerate(line[letter(b)]):
                if b >= home and i >= 8:
                    break
                if not on:
                    glide = None
                    continue
                m = root + iv
                play(acid_bus, "bass", acid(hz(m), s16 * (1.06 if slide else 0.62), cut, 6.8, 0.28, acc, hz(glide) if glide else None),
                     at(b, i), m, 0.92, -0.10 if i < 8 else 0.12)
                glide = m if slide else None
            if b >= 1:
                for i in (2, 6, 10, 14):
                    play(bass, "bass", sub(hz(low(r, 36)), s16 * 1.55, vel=0.52), at(b, i), low(r, 36), 0.72)
        else:
            fig_steps = [(2, 0, 3), (10, 0, 3), (14, "n", 2)] if b == 0 else (dub_figs[letter(b)] if b < bars - 1 else [(0, 0, 8)])
            for i, iv, ln in fig_steps:
                m = bass_note(low(r, 36), v, low(nr, 36), iv)
                dur = ln * s16 * 0.92
                if letter(b) == "B" and i in (2, 10):
                    play(bass, "bass", ebass(hz(m), dur, 0.50), at(b, i), m, 0.72, layer=sub(hz(m), dur, vel=0.66))
                else:
                    play(bass, "bass", sub(hz(m), dur, vel=0.78), at(b, i), m, 0.88)
        # Call-and-Response dub/warehouse chord stabs
        c_step = call_at[letter(b)]
        cr1, cv1 = chord(b, c_step)
        sv1 = voice_lead(prev_v, cr1, cv1, 54, 74)
        prev_v = sv1
        freqs1 = [hz(m) for m in sv1]
        if voice == "dub":
            if b == 0 or (b - 1) % 2 == 0 or (b - 1) % 8 == 5:
                cutoff = 2150 - 850 * np.cos(2 * np.pi * b / 8)
                play(dub_bus, "keys", dub_chord(freqs1, s16 * 2.4, b, cutoff, 0.46), at(b, c_step), sv1[0], 1.0, -0.50)
        elif loop(b) % 2 == 0 or b == 0:
            play(dub_bus, "fx", dub_chord(freqs1, s16 * 1.50, b, 1350, 0.32), at(b, c_step), sv1[0], 0.86, 0.24)
            play(organ_bus, "fx", organ(freqs1, s16 * 1.20, 0.14, (1, 0.3, 0.5, 0.1)), at(b, c_step), sv1[0], 0.65, 0.20)
        if voice == "acid" and letter(b) == "B" and 1 <= b < home:
            for i in range(16):
                if (b * 16 + i) % 3 == 0:
                    n_ = low(r, 72) + (0, 7, 12, 3)[((b * 16 + i) // 3) % 4]
                    play(lead, "lead", blip(hz(n_), 0.11), at(b, i), n_, 0.92, 0.48 if i % 2 else -0.48)
    rumble = Bus()
    for k in kicks:
        rumble.add(kick_hard(0.8), k)
    rumble = duck(sg.sosfilt(sos_lp(125, 4), reverb(rumble.x, 1.5, 1.0, 190), axis=0), kicks, 0.88, 0.15)
    rumble = rumble.mean(axis=1, keepdims=True)
    rumble *= 0.42 * rms(drums.x) / (rms(rumble) + 1e-9)
    organ_clean = sg.sosfilt(sos_hp(190, 2), organ_bus.x, axis=0)
    stabs_echo = tape_delay(dub_bus.x + organ_clean * 0.85, s16 * 3, 0.77 if voice == "dub" else 0.42,
                            0.82 if voice == "dub" else 0.34, True, 220, 3900)
    atmos = widen(stabs_echo, 3.5, 0.34, 0.44) if voice == "dub" else stabs_echo + pad_bus.x * 0.58
    crackle = sg.sosfilt(sos_bp(1600, 5200), (noise_rng.random(N) < 0.00025) * noise_rng.standard_normal(N)) * (0.032 if voice == "dub" else 0.0)
    space = reverb(atmos * 1.15, 3.1 if voice == "dub" else 2.2, 0.44 if voice == "dub" else 0.30, 4800)
    space = duck(space, kicks, 0.42 if voice == "dub" else 0.32, beat * 0.36) + crackle[:, None]
    if voice == "acid":
        # Spread only the resonant harmonics; leave the sub and kick centred.
        bite = sg.sosfilt(sos_hp(550), acid_bus.x, axis=0)
        stereo = spread(bite, 0.013, 0.64)
        space += 1.75 * (stereo - stereo.mean(axis=1, keepdims=True)) + bite * 0.56
        space += tape_delay(lead.x, s16 * 2, 0.34, 0.24, True, 400, 4500) * 0.68
    mix = drums.x * 0.98 + rumble + duck((bass.x + acid_bus.x) * 0.78, kicks, 0.42, 0.12) + space * 1.12

# ---- the story layer ---------------------------------------------------------------------------------------
# Colour parts after the casts of a band: each emotion gives a job (counter-melody, pad, tension ostinato, stabs, the
# hook's teaser and the last chord) to an instrument, and each style allows only the instruments that belong in it.
# An arrangement form decides which sections each job plays in. A stream of its own, so every earlier draw is unchanged.
story_rng = np.random.default_rng(int.from_bytes(seed[8:12], "big"))
GM = {"glock": 9, "celesta": 8, "musicbox": 10, "bells": 14, "marimba": 12, "harp": 46, "pizz": 45, "strings": 48,
      "slowstrings": 49, "tremolo": 44, "brass": 61, "horn": 60, "mutetrumpet": 59, "choir": 52, "flute": 73,
      "warmpad": 89, "timpani": 47, "organ": 16}
COLOURS = tuple(GM)
CAST = {  # job -> instrument, by emotion
    "calm": {"pad": "slowstrings", "counter": "harp", "tease": "musicbox", "end": "slowstrings"},
    "warm": {"pad": "strings", "counter": "flute", "tease": "celesta", "end": "strings"},
    "curious": {"pad": "warmpad", "counter": "celesta", "tease": "celesta", "end": "harp"},
    "playful": {"counter": "pizz", "tease": "glock", "end": "glock"},
    "tense": {"pad": "tremolo", "ostinato": "pizz", "tease": "bells", "end": "brass"},
    "triumphant": {"pad": "strings", "counter": "horn", "stab": "brass", "tease": "glock", "end": "brass"},
}
ALLOW = {
    "pop": set(COLOURS), "funk": {"strings", "brass", "horn", "glock", "pizz", "warmpad", "flute", "celesta", "slowstrings"},
    "arcade": {"glock", "brass", "choir", "strings", "pizz", "tremolo", "bells", "celesta", "horn", "timpani", "musicbox"},
    "jazz": {"slowstrings", "strings", "flute", "harp", "celesta", "mutetrumpet", "warmpad", "musicbox"},
    "lofi": {"musicbox", "celesta", "warmpad", "flute", "harp", "slowstrings", "bells"},
    "garage": {"warmpad", "choir", "slowstrings", "bells", "celesta", "harp"},
    "fighter": {"brass", "choir", "tremolo", "strings", "timpani", "bells", "horn", "glock"},
    "rocksteady": {"brass", "horn", "flute", "organ", "marimba", "strings", "glock"},
    "rumba": {"marimba", "flute", "brass", "horn", "strings", "glock", "harp"},
    "powermetal": {"choir", "strings", "tremolo", "brass", "horn", "timpani", "bells"},
    "deephouse": {"warmpad", "choir", "bells", "slowstrings"},
    "techno": {"warmpad", "choir", "bells"},
}[ST]
FALLBACK = {"slowstrings": ["strings", "warmpad", "choir"], "strings": ["slowstrings", "warmpad", "choir"],
            "tremolo": ["strings", "choir", "warmpad"], "pizz": ["marimba", "glock", "harp", "bells", "celesta"],
            "harp": ["celesta", "marimba", "musicbox", "bells"], "flute": ["celesta", "warmpad", "bells", "mutetrumpet"],
            "horn": ["brass", "choir", "strings", "warmpad"], "brass": ["horn", "choir", "strings", "warmpad"],
            "celesta": ["glock", "musicbox", "bells"], "glock": ["celesta", "bells", "marimba"],
            "musicbox": ["celesta", "glock", "bells"], "mutetrumpet": ["flute", "horn"], "marimba": ["glock", "celesta"],
            "bells": ["celesta", "glock"], "choir": ["warmpad", "strings"], "warmpad": ["choir", "slowstrings"],
            "organ": ["strings"], "timpani": []}


def cast(job, emotion):
    want = (BRIEF.get("colour") if job in ("counter", "tease") else None) or CAST.get(emotion or EMO_END, {}).get(job)
    # An ostinato is a low pulse: it never falls back to a bell, which would be one more tune over the lead.
    options = ([want] + FALLBACK.get(want, []) if want else []) if job != "ostinato" else [want, "strings", "tremolo"] if want else []
    for x in options:
        if x in ALLOW:
            return x
    return None


ARRANGEMENT = BRIEF.get("arrangement") or str(story_rng.choice(["through", "refrain", "build", "breath"]))
sections = [b for b in range(1, home) if loop(b) == 0 and (b == 1 or loop(b - 1) == 3 or stage(b) != stage(b - 1))]
before_final = max((b for b in sections if b < (LIFT_FROM or next((x for x in sections if stage(x) == "final"), home))), default=None)


def plays(job, b):
    """Whether a colour job plays in bar b under the arrangement form and the story's energy."""
    st, e = stage(b), energy(b)
    if st in ("intro", "out") or b >= home:
        return False
    s0 = max((x for x in sections if x <= b), default=1)
    if ARRANGEMENT == "breath" and s0 == before_final and st != "final":
        return False
    if ARRANGEMENT == "build":
        k = sections.index(s0) / max(1, len(sections) - 1)
        if k < {"pad": 0.2, "ostinato": 0.2, "counter": 0.45, "stab": 0.7}.get(job, 0):
            return False
    if job == "pad":
        return (st in ("verse", "break") or ARRANGEMENT == "through") and (not ARC or e < 0.82)
    if job == "counter":
        return (st in ("hook", "final") or ARRANGEMENT in ("through", "build")) and st != "break" and (not ARC or e >= 0.42)
    if job == "ostinato":  # tension that builds: verses, or where the story is mid-climb
        return st == "verse" if not ARC else st != "break" and 0.28 <= e <= 0.78
    if job == "stab":
        return st in ("hook", "final") and (e >= 0.75 if ARC else st == "final")
    return False


story = Bus()


def colour(name, midi, t, dur, level, pan=0.0):
    """One note of a colour instrument: recorded from the SoundFont, else a stand-in synthesised from code."""
    if not name or t > T_END + 0.08 or not 21 <= midi <= 108:
        return
    events.append({"t": round(t, 4), "part": "colour", "midi": int(midi), "kind": name})
    if SF:
        preset, base = GM[name], 88
        vel = float(np.clip(base * np.sqrt(max(0.03, level / 0.2)) + var_rng.normal(0, 1.5), 16, 124))
        trim = float(np.clip(0.22 * 0.20 / preset_rms(0, preset, base), 0.05, 14))
        story.record([(t, 0, preset, False, float(np.clip(pan, -1, 1)), int(midi), vel, max(0.08, dur), trim)])
        return
    f = hz(midi)
    sig = (pad([f], dur, 0.3) if name in ("strings", "slowstrings", "tremolo", "warmpad", "organ") else
           choir([f], dur, 0.3) if name == "choir" else arcade_brass(f, dur, 0.22) if name in ("brass", "horn", "mutetrumpet") else
           pluck(f, dur, 0.4) if name in ("pizz", "harp") else sub(f, dur, vel=0.6) if name == "timpani" else vibes(f, dur, 0.5))
    story.add(np.asarray(sig), t, level * 4, pan)


prev_c = None
for b in range(1, home):
    r, v = chord(b, 0)
    emo = arc_emotion((b + 0.5) * bar) if ARC else None
    e = energy(b)
    if plays("pad", b) and (job := cast("pad", emo)):
        prev_c = voice_lead(prev_c, r, v[:3], 55, 72)
        for k, m in enumerate(prev_c):
            colour(job, m, at(b, 0) + 0.01 * k, bar * 0.98, 0.10 + 0.06 * e, -0.3 + 0.3 * k)
    if plays("ostinato", b) and (job := cast("ostinato", emo)):
        lo_r = low(r, 48)
        for i in range(0, 16, 2):  # quavers on the root and fifth, growing through each four bars
            cr, _ = chord(b, i)
            colour(job, low(cr, 48) + (7 if i % 4 else 0), at(b, i), s16 * 1.6, (0.08 + 0.03 * loop(b)) * (0.7 + 0.5 * e), 0.35)
    if plays("counter", b) and (job := cast("counter", emo)):
        for i in (0, 8):  # a chord tone under the tune each half bar, so it follows the melody without crossing it
            mel = [m for bb, on, ln, m, role in melody if bb == b and on <= i + 2 and role == "call"] or \
                  [m for bb, on, ln, m, role in melody if bb == b - 1 and role == "call"][-1:]
            if not mel:
                continue
            cr, cv = chord(b, i)
            pcs = {(cr + x) % 12 for x in (0, *cv)}
            m = mel[-1] - 3
            while m % 12 not in pcs:
                m -= 1
            level = 0.11 * (0.6 if spoken(at(b, i)) else 1)
            colour(job, m, at(b, i), s16 * 7.2, level, -0.35)
    if plays("stab", b) and (job := cast("stab", emo)) and loop(b) in (0, 2):
        for k, m in enumerate(voice_lead(None, r, v[:3], 58, 76)):
            colour(job, m, at(b, 0), s16 * 1.5, 0.13, 0.25)

# The hook's opening bar, teased on a bell-like voice in the bar before the first hook, when no tune plays there.
first_hook = next((b for b in range(1, home) if stage(b) in ("hook", "final") and loop(b) == 0), None)
tease = cast("tease", arc_emotion(0.5) if ARC else None)
if first_hook and tease and ST != "techno":
    tb = first_hook - 1
    busy = {on for bb, on, *_ in melody if bb == tb}
    for bb, on, ln, m, role in melody:
        if bb == first_hook and role == "call" and on < 12 and not (busy and on >= min(busy)):
            colour(tease, m + 12 if m < 84 else m, at(tb, on), ln * s16 * 0.9, 0.12, 0.3)

# The last chord, struck on the final downbeat.
if home < bars:
    r, v = chord(home, 0)
    end_job = cast("end", EMO_END)
    for k, m in enumerate(voice_lead(None, r, v[:3], 55, 76)):
        colour(end_job, m, T_END + 0.006 * k, (bar * 1.2) if ENDING == "ring" else beat * 0.9, 0.16, -0.25 + 0.25 * k)
    if ENDING == "ring" and (bell := cast("tease", EMO_END)):  # a bell arpeggio over it, as a carol ends
        for k, x in enumerate((0, 4 if SCALE[ST][2] == 4 else 3, 7, 12)):
            colour(bell, low(r, 72) + x, T_END + 0.09 * k, bar, 0.09, 0.3)
    if ENDING == "button" and "timpani" in ALLOW:
        colour("timpani", low(r, 40), T_END, beat * 1.5, 0.2)

if np.any(story.x):
    sx = reverb(story.x, 1.6, 0.24, 6200)
    if ST in ("garage", "deephouse", "techno"):
        sx = duck(sx, kicks, 0.3, 0.16)
    on_ = np.max(np.abs(sx), axis=1) > 1e-4
    # Sit the colour parts about 13 dB under the band where both play, whatever the style's own levels.
    sx *= 10 ** (-13 / 20) * rms(mix[on_]) / (rms(sx[on_]) + 1e-12)
    mix = mix + sx

if ARC:
    # Quieter story, darker bed: the top end opens with the energy and closes where the story rests.
    e_t = np.interp(np.arange(N) / SR, (np.arange(bars + 1) + 0.5) * bar, [energy(b) for b in range(bars + 1)])
    dark = sg.sosfiltfilt(sos_lp(1900, 2), mix, axis=0)
    mix = dark + (0.55 + 0.45 * e_t)[:, None] * (mix - dark)
if MEDIEVAL:
    # The drone: a bagpipe's tonic and fifth under everything, breathing slowly, swelling in and out with the piece.
    t = np.arange(N) / SR
    d = np.zeros(N)
    for m, g in ((key - 12, 1.0), (key - 5, 0.6)):
        f = hz(m) * (1 + 0.002 * np.sin(2 * np.pi * 4.8 * t))
        ph = np.cumsum(2 * np.pi * f / SR)
        d += g * sum(np.sin(k * ph) / k ** 1.3 for k in range(1, 9))
    d = sg.sosfilt(sos_lp(1800), d) * (0.85 + 0.15 * np.sin(2 * np.pi * 0.11 * t))
    d *= np.clip(t / 2.5, 0, 1) * np.clip((N / SR - t) / 2.0, 0, 1)
    mix = mix + (0.16 * rms(mix) / max(rms(d), 1e-9)) * d[:, None]
if SPEECH:
    # Make room for the words: the bed dips about 5 dB in the voice's band while someone speaks, nowhere else.
    g = np.zeros(N)
    for a, b in SPEECH:
        g[int(max(0, a - 0.06) * SR):int(min(N / SR, b + 0.12) * SR)] = 1
    g = uniform_filter1d(g, int(0.12 * SR))
    band = sg.sosfiltfilt(sos_bp(900, 4200), mix, axis=0)
    mix = mix - 0.44 * g[:, None] * band

# Catch transients before setting the integrated level; don't clip or saturate the whole mix.
mix = limit(balance(mix), 4.5, 0.03)

# Crisp cold-open fade-in (180 ms) so Bar-0 hooks speak immediately. The piece ends itself: a button chokes the last
# chord after a beat and leaves its tail, a ring lets it die away; only the last quarter-second is faded, for safety.
t = np.arange(N) / SR
mix *= np.clip(t / min(0.18, A.seconds / 8), 0, 1)[:, None]
if T_END < A.seconds - 0.3:
    if ENDING == "ring":
        t0 = T_END + bar * 0.5
        env = np.where(t < t0, 1.0, np.exp(-(t - t0) / max(0.25, (A.seconds - t0) / 3)))
    else:
        t0 = T_END + beat * 0.75
        env = np.where(t < t0, 1.0, np.where(t < t0 + 0.12, 1 - 0.78 * (t - t0) / 0.12, 0.22 * np.exp(-(t - t0 - 0.12) / 0.6)))
    mix *= env[:, None]
mix *= np.clip((A.seconds - t) / 0.25, 0, 1)[:, None]
mix = mix[:int(A.seconds * SR)]
if A.analysis:
    from music_analysis import measure
    report = {part: measure(sum((bus.x[:len(mix)] for bus in buses), np.zeros_like(mix)), SR)
              for part, buses in parts.items()}
    report["premaster"] = measure(mix, SR)
mix = master(mix)
if A.analysis:
    report["master"] = measure(mix, SR)
    with open(A.analysis, "w") as f:
        json.dump(report, f, indent=2)
wavfile.write(A.out, SR, (mix * 32767).astype(np.int16))
if A.events:
    with open(A.events, "w") as f:
        json.dump({"style": ST, "bpm": bpm, "key": key, "third": SCALE[ST][2], "swing": float(SWING), "home": home, "bars": bars,
                   "form": form, "stages": [x[1] for x in plan],
                   "accents": accents, "events": sorted(events, key=lambda e: e["t"])}, f)
print(f"{A.out}: {'medieval' if MEDIEVAL else ST}, {bpm:.1f} bpm, key {key}, form {form}, lead {voice}, {TAKES[take]} take, {'recorded' if SF else 'synthesised'} instruments, "
      f"{on_beat}/{len(cues)} cuts on the beat, {A.seconds:.1f}s")
