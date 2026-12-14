"""Stereo energy measurements for --analysis, or run with one or more WAV paths."""
import json
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import welch


def measure(x, sr):
    # Sum the two channel powers, not the waveforms: wide cymbals mustn't cancel.
    f, power = welch(x, sr, nperseg=min(len(x), 8192), axis=0, detrend=False)
    bands = np.bincount(np.searchsorted([90, 250, 1000, 4000, 12000], f),
                        weights=power.mean(axis=1) * sr / min(len(x), 8192), minlength=6)
    mid, side = (x[:, 0] + x[:, 1]) / 2, (x[:, 0] - x[:, 1]) / 2

    def db(p):
        return round(float(10 * np.log10(max(p, 1e-12))), 2)

    return {"rms_dbfs": db(np.mean(x * x)), "peak_dbfs": db(np.max(np.abs(x)) ** 2),
            "side_mid": round(float(np.linalg.norm(side) / max(np.linalg.norm(mid), 1e-12)), 3),
            "bands_dbfs": dict(zip(("<90", "90-250", "250-1k", "1k-4k", "4k-12k", ">12k"), map(db, bands)))}


if __name__ == "__main__":
    for path in sys.argv[1:]:
        rate, audio = wavfile.read(path)
        print(path, json.dumps(measure(audio.astype(float) / 32768, rate)))
