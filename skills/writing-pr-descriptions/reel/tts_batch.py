# Make Chatterbox's reference clips with one Phonon load. Usage: python tts_batch.py <refs.json>
# refs.json: [{"text": "...", "voice": "bf_emma", "out": ".../bf_emma.wav"}, ...]
# Catalogue voices only, never REEL_PHONON_VOICES, so Chatterbox clones a synthetic voice and no real person.
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

from tts_common import speakable
from tts_phonon import load

tts, voices = load(own_voices=False)
for job in json.loads(Path(sys.argv[1]).read_text(encoding="utf-8")):
    wav = np.asarray(tts.synth(speakable(job["text"], dots=False), voice=voices[job["voice"]]), dtype=np.float32).reshape(-1)
    # Written whole, then renamed, so a stopped run never leaves a half clip that later builds would clone.
    out = Path(job["out"])
    part = out.with_name(out.stem + ".part.wav")
    sf.write(part, wav, tts.sample_rate)
    part.replace(out)
    print(f'{out}: {len(wav) / tts.sample_rate:.2f}s', flush=True)
