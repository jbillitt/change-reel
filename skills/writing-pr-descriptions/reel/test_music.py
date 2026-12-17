"""Run with `python -m unittest test_music` from the reel directory."""
import io
import json
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import patch

import numpy as np

from music_analysis import measure


def render(style, take, seconds=12.25, extra=()):
    script = Path(__file__).with_name("music_procedural.py")
    args = [str(script), style, str(seconds), "bed.wav", "--synth", "--seed", "pr#1", "--take", take, *extra]
    with patch.object(sys, "argv", args), patch("scipy.io.wavfile.write") as write, patch("sys.stdout", io.StringIO()):
        score = runpy.run_path(str(script))
    _, rate, pcm = write.call_args.args
    assert rate == 44100 and pcm.shape == (int(seconds * rate), 2)
    assert pcm.dtype == np.int16 and 0 < np.abs(pcm.astype(int)).max() < 32767
    return score


class MusicTest(unittest.TestCase):
    def test_the_hook_comes_back_note_for_note(self):
        for style in ("pop", "funk", "arcade", "rumba", "deephouse", "jazz", "fighter"):
            with self.subTest(style):
                score = render(style, "warm", 45)
                plan = score["plan"]
                starts = [b for b in range(1, score["home"]) if plan[b][1] in ("hook", "final") and plan[b][2] == 0]
                self.assertGreaterEqual(len(starts), 2)

                def rhythm(b0):
                    return [(b - b0, i, ln) for b, i, ln, m, role in score["melody"]
                            if b0 <= b < b0 + 4 and role == "call" and not (b == b0 + 3 and i >= 12)]

                def tune(b0):
                    return [m for b, i, ln, m, role in score["melody"] if b0 <= b < b0 + 3 and role == "call"]
                self.assertTrue(rhythm(starts[0]))
                for b0 in starts[1:]:
                    self.assertEqual(rhythm(starts[0]), rhythm(b0))
                    self.assertEqual(tune(starts[0]), tune(b0))

    def test_tunes_agree_with_the_chords(self):
        for style in render("pop", "warm")["CELLS"]:
            with self.subTest(style):
                score = render(style, "warm", 45)
                rub = total = 0
                for b, i, ln, m, _ in score["melody"]:
                    if b < score["home"] and ln >= 2:
                        pcs = score["chord_pcs"](b, i)
                        total += ln
                        rub += ln * (m % 12 not in pcs and bool({(m + 1) % 12, (m - 1) % 12} & pcs))
                self.assertLess(rub / total, 0.12)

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

    def test_every_length_ends_on_the_whole_song(self):
        for seconds in (12.25, 24, 45, 90):
            with self.subTest(seconds):
                score = render("pop", "warm", seconds)
                plan = score["plan"]
                self.assertEqual(len(plan), score["home"])
                self.assertEqual(plan[-1][2], 3)
                if seconds >= 45:
                    self.assertEqual(plan[-1][1], "final")
                    self.assertIn("break", [x[1] for x in plan])

    def test_a_take_changes_the_sound_and_not_the_score(self):
        for style in ("deephouse", "pop"):
            self.assertEqual(json.dumps(render(style, "warm")["events"]), json.dumps(render(style, "tight")["events"]))

    def test_every_style_renders(self):
        for style in render("pop", "warm")["STYLES"]:
            with self.subTest(style):
                render(style, "open", 24)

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
