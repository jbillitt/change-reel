"""Tonal sound effects in the music bed's key, so a sparkle, chime or ping sits inside the music instead of on top.

Usage: python sfx_tonal.py <out dir> --key 40 --third 3 [--seed S] [--style jazz]
Writes sparkle.wav, chime.wav and ping.wav plus two variants of each (sparkle-1.wav, sparkle-2.wav, ...), so repeated
cues inside a reel converse as call, development and answer rather than ringing the same note, and different reels get
distinct timbres and cadential figures while staying locked to the bed's tonic and mode. Deterministic per seed.
"""
import argparse
import hashlib
import os
import wave

import numpy as np
import scipy.signal as sg

SR = 44100
ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("--key", type=int, default=48, help="the bed's tonic as a MIDI note")
ap.add_argument("--third", type=int, default=4, help="4 for a major key, 3 for a minor one")
ap.add_argument("--seed", default="", help="reel seed so each PR gets its own jingle voice and motif")
ap.add_argument("--style", default="", help="music style so the jingle timbre matches the ensemble")
A = ap.parse_args()

digest = hashlib.sha1(f"{A.style}:{A.seed}:{A.key}:{A.third}".encode()).digest()
rng = np.random.default_rng(int.from_bytes(digest[:8], "big"))

STYLE_TIMBRES = {
    "jazz": ("vibraphone", "rhodes_tine", "celesta"),
    "lofi": ("rhodes_tine", "kalimba", "celesta"),
    "garage": ("rhodes_tine", "crystal", "celesta"),
    "fighter": ("crystal", "fm_bell", "kalimba"),
    "rocksteady": ("vibraphone", "kalimba", "rhodes_tine"),
    "rumba": ("kalimba", "vibraphone", "celesta"),
    "powermetal": ("crystal", "celesta", "fm_bell"),
    "deephouse": ("rhodes_tine", "vibraphone", "crystal"),
    "techno": ("fm_bell", "crystal", "kalimba"),
    "pop": ("crystal", "celesta", "vibraphone"),
    "funk": ("rhodes_tine", "vibraphone", "kalimba"),
    "arcade": ("fm_bell", "crystal", "celesta"),
    "ceilidh": ("kalimba", "celesta", "vibraphone"),
}
TIMBRES = STYLE_TIMBRES.get(A.style, ("celesta", "vibraphone", "rhodes_tine", "kalimba", "crystal", "fm_bell"))
TIMBRE = str(rng.choice(TIMBRES))
BRIGHT = float(rng.uniform(0.88, 1.14))


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def voice_note(f, dur, kind):
    """Synthesise one short acoustic/FM tonal cue note with smooth attack and click-free cosine release."""
    t = np.arange(int(dur * SR)) / SR
    sig = np.zeros_like(t)
    if kind == "rhodes_tine":
        mod = 1.35 * BRIGHT * np.sin(2 * np.pi * f * t) * np.exp(-t / (dur * 0.28))
        tine = 0.14 * np.sin(2 * np.pi * f * 7.0 * t) * np.exp(-t / 0.032) if f * 7 < SR / 2.2 else 0.0
        sig = np.sin(2 * np.pi * f * t + mod) * np.exp(-t / (dur * 0.58)) + tine
    elif kind == "vibraphone":
        trem = 1.0 - 0.18 * (0.5 + 0.5 * np.sin(2 * np.pi * 5.6 * t))
        for ratio, amp, tau in ((1.0, 1.0, dur * 0.62), (2.0, 0.18, dur * 0.34), (4.0, 0.26 * BRIGHT, dur * 0.18)):
            if f * ratio < SR / 2.2:
                sig += amp * np.sin(2 * np.pi * f * ratio * t) * np.exp(-t / tau)
        sig *= trem
    elif kind == "kalimba":
        for ratio, amp, tau in ((1.0, 1.0, dur * 0.48), (2.0, 0.28, dur * 0.24), (2.98, 0.16 * BRIGHT, dur * 0.09),
                                (5.15, 0.07 * BRIGHT, dur * 0.028)):
            if f * ratio < SR / 2.2:
                sig += amp * np.sin(2 * np.pi * f * ratio * t) * np.exp(-t / tau)
    elif kind == "crystal":
        for det in (-0.0025, 0.0025):
            fd = f * (1.0 + det)
            for ratio, amp, tau in ((1.0, 0.55, dur * 0.50), (1.5, 0.14, dur * 0.30), (2.0, 0.24 * BRIGHT, dur * 0.26),
                                    (3.0, 0.09 * BRIGHT, dur * 0.14)):
                if fd * ratio < SR / 2.2:
                    sig += amp * np.sin(2 * np.pi * fd * ratio * t) * np.exp(-t / tau)
    elif kind == "fm_bell":
        idx = 1.9 * BRIGHT * np.exp(-t / (dur * 0.22))
        mod = idx * np.sin(2 * np.pi * f * 2.0 * t) if f * 4 < SR / 2.2 else 0.0
        sig = (np.sin(2 * np.pi * f * t + mod) + 0.22 * np.sin(2 * np.pi * f * 3.0 * t) * np.exp(-t / (dur * 0.16))) * np.exp(-t / (dur * 0.46))
    else:  # celesta
        for ratio, amp, tau in ((1.0, 1.0, dur * 0.44), (2.0, 0.32, dur * 0.25), (3.01, 0.13 * BRIGHT, dur * 0.14),
                                (4.12, 0.06 * BRIGHT, dur * 0.08)):
            if f * ratio < SR / 2.2:
                sig += amp * np.sin(2 * np.pi * f * ratio * t) * np.exp(-t / tau)
    att = np.minimum(1.0, t / 0.0045)
    rel = np.clip((dur - t) / (0.34 * dur), 0.0, 1.0)
    return sig * att * np.sin(rel * np.pi / 2) ** 2


def render(notes, dur, kind=TIMBRE):
    """notes: (start seconds, MIDI note, gain, pan -1..1). Returns stereo float audio with gentle early reflections."""
    tail_pad = 0.09
    total = int((max(s for s, *_ in notes) + dur + tail_pad) * SR) + 1
    out = np.zeros((total, 2))
    for s, m, g, pan in notes:
        # Let a semitone suspension give way to its resolution rather than beating against it.
        clashes = [at - s for at, other, *_ in notes if at > s and abs(m - other) in (1, 2)]
        sustain = min(dur, min(clashes) + 0.052) if clashes else dur
        x = voice_note(hz(m), sustain, kind) * g
        i = int(s * SR)
        n = min(len(x), total - i)
        out[i:i + n, 0] += x[:n] * np.sqrt((1.0 - pan) / 2.0)
        out[i:i + n, 1] += x[:n] * np.sqrt((1.0 + pan) / 2.0)
    wet = np.zeros_like(out)
    for delay_s, gain, swap in ((0.017, 0.16, True), (0.029, 0.10, False)):
        d = int(delay_s * SR)
        if d < total:
            src = out[:-d, ::-1] if swap else out[:-d]
            wet[d:] += gain * src
    out = out + wet
    a = float(np.exp(-2 * np.pi * (5600.0 * BRIGHT) / SR))
    out = sg.lfilter([1.0 - a], [1.0, -a], out, axis=0)
    fade = np.minimum(1.0, (total - np.arange(total)) / (0.035 * SR))
    out *= fade[:, None]
    return out / (np.max(np.abs(out)) + 1e-9) * 0.7


def write(name, audio):
    with wave.open(os.path.join(A.out, name + ".wav"), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((audio * 32767).astype("<i2").tobytes())


# Keep the highest bell below C7, including the octave ping; preserve its pitch class.
root = 65 + (A.key - 65) % 12
third, fifth = A.third, 7
sixth = 8 if third == 3 else 9
seventh = 10 if third == 3 else 11
ninth = 14

SPARKLE_SETS = [
    ([0, third, fifth], [third, fifth, 12], [fifth, 12, 12 + third]),                      # triad inversions
    ([0, 2, third, fifth], [third, fifth, sixth, 12], [0, fifth, 12, ninth]),              # add9 / pentatonic harp roll
    ([0, fifth, ninth], [third, fifth, 12], [fifth, ninth, 12 + third]),                   # stacked fifths & 9th
    ([0, 5, fifth], [2, fifth, 12], [0, fifth, 12]),                                       # quartal / sus4 to tonic
    ([0, third, seventh], [third, fifth, ninth], [fifth, seventh, 12]),                    # maj7/m7 colour extensions
    ([-5, 0, third], [0, third, fifth], [0, fifth, 12]),                                   # dominant pickup into tonic
]
CHIME_SETS = [
    [(fifth, 0), (third, 0), (fifth, 12)],                                                 # falling authentic resolutions
    [(0, fifth), (2, third), (fifth, 12)],                                                 # antecedent half -> consequent 8ve
    [(5, third), (2, 0), (fifth, 0)],                                                      # 4-3 guide-tone sigh & 2-1 cadence
    [(seventh, 12), (sixth, fifth), (fifth, 0)],                                           # leading/subtonic & 6-5 resolution
    [(-5, 0), (third, fifth), (fifth, 12)],                                                # rising fifth-to-tonic answer
]
PING_SETS = [
    (0, fifth, third),
    (fifth, 12, third),
    (0, ninth - 12, fifth),
    (third, fifth, 12),
    (fifth, 0, 12),
]

sparkles = SPARKLE_SETS[int(rng.integers(len(SPARKLE_SETS)))] if (A.seed or A.style) else SPARKLE_SETS[0]
chimes = CHIME_SETS[int(rng.integers(len(CHIME_SETS)))] if (A.seed or A.style) else CHIME_SETS[0]
pings = PING_SETS[int(rng.integers(len(PING_SETS)))] if (A.seed or A.style) else PING_SETS[0]
tempo = {"lofi": 78, "rocksteady": 78, "jazz": 108, "rumba": 118, "deephouse": 122,
         "garage": 132, "techno": 130, "powermetal": 170, "fighter": 146,
         "pop": 113, "funk": 109, "arcade": 147, "ceilidh": 110}.get(A.style, 120)
arp_step = float(np.clip(60 / tempo / 8, 0.045, 0.078) * rng.uniform(0.94, 1.06))
chime_step = 2.3 * arp_step
lift = {"jazz": 0.35, "garage": 0.24, "lofi": 0.20, "rocksteady": 0.14}.get(A.style, 0.06)
harmony_halo = bool(rng.random() < 0.45) and bool(A.seed or A.style)

os.makedirs(A.out, exist_ok=True)
for k in range(3):
    sfx = "" if k == 0 else f"-{k}"
    sp = sparkles[k]
    n_sp = len(sp)
    # Roll outwards on the call, turn back on development, broaden into the answer.
    sp_notes = []
    for i, interval in enumerate(sp):
        start = arp_step * (i + lift * (i % 2)) * (1.0, 0.84, 1.18)[k]
        pan = (-0.38 + 0.76 * i / (n_sp - 1)) * (-1 if k == 1 else 1)
        gain = 0.94 if i == n_sp - 1 else 0.64 - 0.06 * i
        sp_notes.append((start, root + interval, gain, pan))
    write("sparkle" + sfx, render(sp_notes, 0.62))

    a, b = chimes[k]
    arrive = chime_step * (1.0, 0.82, 1.22)[k]
    ch_notes = [(0.0, root + a, 0.76, -0.18), (arrive, root + b, 1.0, 0.18)]
    if harmony_halo:
        under = 0 if b else -5
        ch_notes.append((arrive + 0.006, root + under, 0.30, -0.06))
    write("chime" + sfx, render(ch_notes, 0.98))

    p_iv = pings[k]
    top = root + (12 if root <= 71 else 0) + p_iv
    p_notes = [(0.0, top, 1.0, 0.0), (0.004, top - 12, (0.22, 0.14, 0.34)[k], 0.12)]
    write("ping" + sfx, render(p_notes, (0.45, 0.33, 0.58)[k]))

print(f"{A.out}: tonal effects in key {A.key} ({'minor' if A.third == 3 else 'major'}), voice {TIMBRE}")
