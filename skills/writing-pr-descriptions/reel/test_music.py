"""Run with `python -m unittest test_music` from the reel directory."""
import io
import json
from pathlib import Path
import re
import runpy
import sys
import unittest
from unittest.mock import patch

import numpy as np

from music_analysis import measure
from tunes import TUNES, awkward, compose, pick_tune, strain


def render(style, take, seconds=12.25, extra=(), tune=""):
    script = Path(__file__).with_name("music_procedural.py")
    args = [str(script), style, str(seconds), "bed.wav", "--synth", "--seed", "pr#1", "--take", take, "--tune", tune, *extra]
    with patch.object(sys, "argv", args), patch("scipy.io.wavfile.write") as write, patch("sys.stdout", io.StringIO()):
        score = runpy.run_path(str(script))
    _, rate, pcm = write.call_args.args
    assert rate == 44100 and pcm.shape == (int(seconds * rate), 2)
    assert pcm.dtype == np.int16 and 0 < np.abs(pcm.astype(int)).max() < 32767
    return score


class MusicTest(unittest.TestCase):
    def test_every_seed_writes_its_own_tune_and_never_a_songbook_one(self):
        minor, dorian = {"garage", "fighter", "powermetal", "deephouse"}, {"funk", "medieval"}
        for style, book in TUNES.items():
            scale = [0, 2, 3, 5, 7, 8 + (style in dorian), 10] if style in minor | dorian else [0, 2, 4, 5, 7, 9, 11]
            tunes = [compose(style, str(i), scale) for i in range(120)]
            hooks = {tuple(hook[1]) for hook, _ in tunes}
            # Under 20 repeats in 120 means two reels in the same style share a hook less than once in 350.
            self.assertGreater(len(hooks), 100, style)
            self.assertFalse(hooks & {tuple(strain(t[1])[1]) for t in book}, style)
            self.assertEqual(tunes[7], compose(style, "7", scale))
            # As easy to hum as the hand-written ones.
            typical = sorted(awkward(hook[1], 7) for hook, _ in tunes)[60]
            self.assertLess(typical, 1 + max(awkward(strain(t[1])[1], 7) for t in book), style)
            for hook, verse in tunes:
                for _, notes in (hook, verse):
                    self.assertTrue(all(at + n <= 16 and -7 <= d <= 16 for _, at, n, d in notes), style)
        self.assertIsNone(compose("techno", "1", [0]))
        self.assertEqual(pick_tune("two sugars", "pop")[0], "Two Sugars")

    def test_these_tests_cover_every_style(self):
        score = render("pop", "warm")
        self.assertEqual(set(STYLES), set(score["STYLES"]))
        self.assertEqual(set(STYLES) - {"techno", "medieval"}, set(score["CELLS"]))

    def test_no_chord_holds_a_minor_ninth(self):
        score = render("funk", "warm")
        for root in range(48, 60):
            for quality in score["VOICING"].values():
                notes = score["voice_lead"](None, root, quality)
                self.assertNotIn(13, {hi - lo for lo in notes for hi in notes}, (root, quality))

    def test_deep_house_holds_the_verse_back_and_drops_the_hook(self):
        score = render("deephouse", "warm", 45)
        self.assertEqual(score["PROG"]["A"], score["PROG"]["B"])
        hits = {"verse": [], "break": [], "final": []}
        for b in range(1, score["home"]):
            if score["stage"](b) in hits:
                start = score["at"](b, 0) - 0.02
                inside = [e["kind"] for e in score["events"] if e["part"] == "drums" and start <= e["t"] < start + score["bar"]]
                hits[score["stage"](b)].append((inside.count("kick"), inside.count("clap")))
        self.assertTrue(all(clap <= 3 for _, clap in hits["verse"]))
        self.assertTrue(any(kick == 0 for kick, _ in hits["break"]))
        self.assertTrue(all(kick >= 3 for kick, _ in hits["final"]))

    def test_rumba_and_funk_leave_room(self):
        for style, most in (("rumba", 4), ("funk", 3.5)):
            score = render(style, "warm", 45)
            lead = [e for e in score["events"] if e["part"] == "lead"]
            self.assertLess(len(lead) / 45, most)

    def test_a_take_changes_the_sound_and_not_the_score(self):
        for style in ("deephouse", "pop"):
            self.assertEqual(json.dumps(render(style, "warm")["events"]), json.dumps(render(style, "tight")["events"]))

    def test_dub_stabs_leave_space_and_hold_one_harmony(self):
        score = render("techno", "warm")
        stabs = [e for e in score["events"] if e["part"] == "keys" and e["t"] < 5 * score["bar"]]
        self.assertEqual(len(stabs), 3)
        self.assertEqual(len({e["midi"] for e in stabs}), 1)

    def test_air_meter_does_not_cancel_wide_percussion(self):
        tone = 0.5 * np.sin(2 * np.pi * 7200 * np.arange(44100) / 44100)
        bands = measure(np.column_stack([tone, -tone]), 44100)["bands_dbfs"]
        self.assertAlmostEqual(bands["4k-12k"], -9.03, places=1)

    def test_the_story_shapes_the_piece(self):
        import tempfile
        arc = {"scenes": [{"t0": 0, "t1": 12, "energy": 0.5, "emotion": "curious"},
                          {"t0": 12, "t1": 24, "energy": 0.15, "emotion": "tense"},
                          {"t0": 24, "t1": 45, "energy": 0.9, "emotion": "triumphant"}],
               "speech": [[2, 9], [26, 33]], "lift": True, "ending": "button"}
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "arc.json"
            path.write_text(json.dumps(arc))
            score = render("pop", "warm", 45, ("--arc", str(path)))
        events, bar, home = score["events"], score["bar"], score["home"]
        # Nothing starts after the last chord: the piece ends itself.
        self.assertFalse([e for e in events if e["t"] > score["T_END"] + 0.08])
        self.assertTrue([e for e in events if abs(e["t"] - score["T_END"]) < 0.02 and e["part"] == "drums"])
        # The quiet scene keeps no cymbals; the colour parts follow the emotion.
        quiet = [b for b in range(1, home) if score["energy"](b) < 0.16 and score["stage"](b) != "final"]
        self.assertTrue(quiet)
        for b in quiet:
            kinds = {e["kind"] for e in events if e["part"] == "drums" and b * bar <= e["t"] < (b + 1) * bar}
            self.assertFalse(kinds & {"hat", "shaker", "ride", "crash"}, b)
        colour = {e["kind"] for e in events if e["part"] == "colour"}
        self.assertTrue(colour & {"tremolo", "strings"} and colour & {"horn", "brass"}, colour)
        # The last hook comes back a whole tone up, note for note.
        plan = score["plan"]
        starts = [b for b in range(1, home) if plan[b][1] in ("hook", "final") and plan[b][2] == 0]
        tune = lambda b0: [m for b, i, ln, m, role in score["melody"] if b0 <= b < b0 + 3 and role == "call"]
        lifted = [b for b in starts if score["lift_at"](b)]
        self.assertTrue(lifted and starts[0] not in lifted)
        self.assertEqual([m + 2 for m in tune(starts[0])], tune(lifted[0]))
        # No answer phrase talks over the narration outside a break.
        for b, on, ln, m, role in score["melody"]:
            if role == "ans" and score["stage"](b) != "break":
                self.assertFalse(score["spoken"](score["at"](b, on)), (b, on))

    def test_master_holds_true_peaks_and_loudness(self):
        score = render("pop", "warm")
        rng = np.random.default_rng(1)
        x = np.repeat(rng.standard_normal((44100 * 4, 1)) * 0.3, 2, axis=1)
        y = score["master"](x)
        from scipy.signal import resample_poly
        self.assertLessEqual(np.abs(resample_poly(y, 4, 1, axis=0)).max(), 10 ** (-1 / 20) * 1.02)
        self.assertAlmostEqual(score["lufs"](y), -14, delta=1.0)


def keeps_to_its_chords(case, score):
    rub = total = 0
    for b, i, ln, m, _ in score["melody"]:
        if b < score["home"] and ln >= 2:
            pcs = score["chord_pcs"](b, i)
            total += ln
            rub += ln * (m % 12 not in pcs and bool({(m + 1) % 12, (m - 1) % 12} & pcs))
    case.assertLess(rub / total, 0.12)


def written_tune(case, style, name):
    score = render(style, "warm", 45, tune=name)
    _, hook, verse, *_ = pick_tune(name, style)
    case.assertEqual(score["WRITTEN"], [strain(hook), strain(verse)])
    keeps_to_its_chords(case, score)
    notes = [m for *_, m, _ in score["melody"]]
    case.assertLess(max(notes) - min(notes), 34)


def whole_song(case, seconds):
    score = render("pop", "warm", seconds)
    plan = score["plan"]
    case.assertEqual(len(plan), score["home"])
    case.assertEqual(plan[-1][2], 3)
    if seconds >= 45:
        case.assertEqual(plan[-1][1], "final")
        case.assertIn("break", [x[1] for x in plan])


def hook_comes_back(case, style):
    score = render(style, "warm", 45)
    plan = score["plan"]
    starts = [b for b in range(1, score["home"]) if plan[b][1] in ("hook", "final") and plan[b][2] == 0]
    case.assertGreaterEqual(len(starts), 2)

    def rhythm(b0):
        return [(b - b0, i, ln) for b, i, ln, m, role in score["melody"]
                if b0 <= b < b0 + 4 and role == "call" and not (b == b0 + 3 and i >= 12)]

    def tune(b0):
        return [m for b, i, ln, m, role in score["melody"] if b0 <= b < b0 + 3 and role == "call"]
    case.assertTrue(rhythm(starts[0]))
    for b0 in starts[1:]:
        case.assertEqual(rhythm(starts[0]), rhythm(b0))
        case.assertEqual(tune(starts[0]), tune(b0))


def add(label, check, *args):
    setattr(MusicTest, "test_" + re.sub(r"\W+", "_", label.lower()), lambda self: check(self, *args))


# One test a style, tune or length, so `check.mjs` can run them side by side.
STYLES = (*TUNES, "techno")
for style in STYLES:
    add(f"{style} renders", lambda case, style: render(style, "open", 24), style)
    if style not in ("techno", "medieval"):
        add(f"{style} agrees with its chords", lambda case, style: keeps_to_its_chords(case, render(style, "warm", 45)), style)
for style in ("pop", "funk", "arcade", "rumba", "deephouse", "jazz", "fighter"):
    add(f"{style} hook comes back note for note", hook_comes_back, style)
for seconds in (12.25, 24, 45, 90):
    add(f"{seconds} seconds end on the whole song", whole_song, seconds)
for style, book in TUNES.items():
    for name, *_ in book:
        add(f"tune {style} {name}", written_tune, style, name)
