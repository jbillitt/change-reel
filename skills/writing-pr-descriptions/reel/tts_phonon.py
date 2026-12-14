# Voice many lines with one Phonon load (gradium/phonon-31m-en, Apache-2.0, CPU). Usage: python tts_phonon.py <jobs.json>
# Phonon speaks in catalogue voices and does not clone, so each reel voice name maps to one of them. The text fixes,
# Whisper re-takes and word timings are shared with Chatterbox in tts_common.py.
import json
import os
import sys
from pathlib import Path

from tts_common import voice_lines

import ptts

# setup.mjs fetched the model and catalogue here; local paths never download anything.
HOME = Path.home() / ".cache" / "pr-reel" / "phonon"
VOICES = {"af_heart": "Harper", "af_nova": "Juniper", "af_sky": "Zoey", "am_adam": "Preston", "am_michael": "Miles",
          "bf_emma": "Imogen", "bf_isabella": "Pippa", "bm_george": "Edwin"}
# Opt-in, per machine: reel voice name to a catalogue name or a voice file, e.g. {"bm_george": "C:/voices/me.safetensors"}.
VOICES.update(json.loads(os.environ.get("REEL_PHONON_VOICES") or "{}"))

ptts.set_num_threads(max(1, (os.cpu_count() or 4) - 1))
tts = ptts.TTS(str(HOME / "model"), lang="en", quant="q8", voice_catalog=str(HOME / "voices" / "voices.jsonl"))
for name, voice in VOICES.items():
    if voice.endswith(".safetensors"):
        tts.add_voice(name, voice)
        VOICES[name] = name


def generate(text, job):
    voice = VOICES.get(job["voice"], job["voice"])
    # No seed, so each re-take is a fresh draw.
    return tts.synth(text, voice=voice), tts.sample_rate


voice_lines(sys.argv[1], generate, dots=False)
