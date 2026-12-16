# Voice many lines with one Chatterbox-Turbo load. Usage: python tts_chatterbox.py <jobs.json>
# Same jobs.json as tts_phonon.py, plus each job's "ref": a synthetic Phonon clip for its voice name (made by
# tts_batch.py), so actors keep distinct voices and no real person is cloned.
import hashlib
import os
import sys
from functools import cache
from importlib.metadata import version
from pathlib import Path

from tts_common import voice_lines


@cache
def voice_key(ref):
    return "chatterbox-turbo", version("chatterbox-tts"), hashlib.sha256(Path(ref).read_bytes()).hexdigest()


@cache
def load():
    import torch
    from chatterbox.tts_turbo import ChatterboxTurboTTS
    torch.set_num_threads(max(1, min(6, (os.cpu_count() or 4) // 2)))
    return ChatterboxTurboTTS.from_pretrained(device="cpu")


def generate(text, job):
    model = load()
    return model.generate(text, audio_prompt_path=job["ref"], temperature=0.5), model.sr


if __name__ == "__main__":
    voice_lines(sys.argv[1], generate, voice_key=lambda job: voice_key(job["ref"]))
