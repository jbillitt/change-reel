"""Run with `python -m unittest test_tts_common` from the reel directory."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import zipfile

import numpy as np

import tts_common as tts


class VoiceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cache = self.root / "verified"
        self.enterContext(patch.object(tts, "VOICE_CACHE", self.cache))
        self.enterContext(patch.dict(os.environ, REEL_TTS_CACHE="1"))
        self.enterContext(patch("builtins.print"))
        self.generate = Mock(return_value=(np.linspace(-0.5, 0.5, 16000), 16000))
        self.hear = Mock()
        self.load = self.enterContext(patch.object(tts, "load_whisper", return_value=self.hear))

    def speak(self, text, heard=None, voice="actor", engine="phonon"):
        out = self.root / f"{self.load.call_count}-{self.generate.call_count}.wav"
        jobs = self.root / "jobs.json"
        jobs.write_text(json.dumps([{"text": text, "voice": voice, "out": str(out)}]))
        self.hear.return_value = {"text": heard or text, "chunks": [{"text": heard or text, "timestamp": [0, 0.5]}]}
        tts.voice_lines(jobs, self.generate, voice_key=lambda job: engine)
        return [Path(str(out) + suffix).read_bytes() for suffix in ("", ".words.json", ".levels.json")]

    def test_digit_transcript_needs_one_take_then_no_models(self):
        text = "There are four hundred thousand jobs and zero workers."
        fresh = self.speak(text, "There are 400,000 jobs and 0 workers.")
        self.assertEqual(self.speak(text), fresh)
        self.load.assert_called_once()
        self.generate.assert_called_once()
        self.hear.assert_called_once()

    def test_wrong_numbers_force_retakes_and_are_not_cached(self):
        for want, got in [("four hundred thousand", "400,001"), ("1.23", "12.3"), ("007", "7"),
                          ("v2", "v3"), ("2026", "2025"), ("-5", "5")]:
            with self.subTest(want=want):
                line = "The value we received from the last import was "
                self.generate.reset_mock()
                self.speak(line + want, line + got)
                self.assertEqual(self.generate.call_count, 3)
                self.assertFalse(list(self.cache.glob("*.zip")))

    def test_text_voice_and_engine_changes_miss(self):
        self.speak("Ready.")
        self.speak("Waiting.")
        self.speak("Ready.", voice="narrator")
        self.speak("Ready.", engine="chatterbox")
        self.assertEqual(self.generate.call_count, 4)

    def test_bad_cache_entries_are_replaced_by_verified_takes(self):
        self.speak("Ready.")
        entry, = self.cache.glob("*.zip")
        with zipfile.ZipFile(entry) as archive:
            files = {name: archive.read(name) for name in tts.OUTPUTS}
        for problem in ("truncated", "missing", "timings", "levels", "audio"):
            with self.subTest(problem=problem):
                if problem == "truncated":
                    entry.write_bytes(b"partial")
                else:
                    bad = dict(files)
                    if problem == "missing":
                        del bad[".levels.json"]
                    elif problem == "timings":
                        bad[".words.json"] = b'[[0,0],1,2]'
                    elif problem == "levels":
                        bad[".levels.json"] = b'[1.5]'
                    else:
                        bad[".wav"] = b"RIFF"
                    with zipfile.ZipFile(entry, "w") as archive:
                        for name, data in bad.items():
                            archive.writestr(name, data)
                self.generate.reset_mock()
                fresh = self.speak("Ready.")
                self.assertEqual(self.speak("Ready."), fresh)
                self.generate.assert_called_once()

    def test_cache_limits_apply_to_reads_writes_and_eviction(self):
        self.speak("Ready.")
        first, = self.cache.glob("*.zip")
        with patch.object(tts, "MAX_TAKE_BYTES", first.stat().st_size - 1):
            self.speak("Ready.")
            self.speak("Waiting.")
        self.assertEqual(self.generate.call_count, 3)
        self.assertEqual(list(self.cache.glob("*.zip")), [first])
        os.utime(first, (1, 1))
        with patch.object(tts, "CACHE_BYTES", first.stat().st_size):
            self.speak("Go.")
        self.assertFalse(first.exists())
        self.speak("Go.")
        self.assertEqual(self.generate.call_count, 4)

    def test_disabled_or_unwritable_cache_does_not_block_speech(self):
        self.speak("Ready.")
        with patch.dict(os.environ, REEL_TTS_CACHE="0"):
            self.speak("Ready.")
        with patch.object(tts, "remember", side_effect=PermissionError):
            self.speak("Waiting.")
        self.assertEqual(self.hear.call_count, 3)
