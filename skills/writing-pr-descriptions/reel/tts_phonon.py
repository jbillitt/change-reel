# Voice many lines with one Phonon load (gradium/phonon-31m-en, Apache-2.0, CPU). Usage: python tts_phonon.py <jobs.json>
# Phonon speaks in catalogue voices and does not clone, so each reel voice name maps to one of them. The text fixes,
# Whisper re-takes and word timings are shared with Chatterbox in tts_common.py.
import hashlib
import json
import os
import sys
from functools import cache
from pathlib import Path

from tts_common import voice_lines

# setup.mjs fetched the model and catalogue here; local paths never download anything.
HOME = Path.home() / ".cache" / "pr-reel" / "phonon"
VOICES = {"af_heart": "Harper", "af_nova": "Juniper", "af_sky": "Zoey", "am_adam": "Preston", "am_michael": "Miles",
          "bf_emma": "Imogen", "bf_isabella": "Pippa", "bm_george": "Edwin"}


def voice_map(own_voices=True):
    voices = dict(VOICES)
    if own_voices:
        voices.update(json.loads(os.environ.get("REEL_PHONON_VOICES") or "{}"))
    return voices


@cache
def voice_key(name):
    voice = voice_map().get(name, name)
    if voice.endswith(".safetensors"):
        voice = hashlib.sha256(Path(voice).read_bytes()).hexdigest()
    return "phonon-q8", (HOME / ".ready").read_text().strip(), voice


@cache
def load(own_voices=True):
    """The model and each reel voice name's Phonon voice. own_voices adds REEL_PHONON_VOICES, opt-in per machine: reel
    voice name to a catalogue name or a voice file, e.g. {"bm_george": "C:/voices/me.safetensors"}."""
    import ptts
    voices = voice_map(own_voices)
    # Half the cores, at most 6, so the machine stays usable while it speaks.
    ptts.set_num_threads(max(1, min(6, (os.cpu_count() or 4) // 2)))
    tts = ptts.TTS(str(HOME / "model"), lang="en", quant="q8", voice_catalog=str(HOME / "voices" / "voices.jsonl"))
    for name, voice in voices.items():
        if voice.endswith(".safetensors"):
            tts.add_voice(name, voice)
            voices[name] = name
    return tts, voices


if __name__ == "__main__":
    def generate(text, job):
        tts, voices = load()
        # No seed, so each re-take is a fresh draw.
        return tts.synth(text, voice=voices.get(job["voice"], job["voice"])), tts.sample_rate

    voice_lines(sys.argv[1], generate, dots=False, voice_key=lambda job: voice_key(job["voice"]))
