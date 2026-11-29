"""Add a track's waveform to data/peaks.json so the site can draw it
without downloading the MP3 first.

Usage (from the repo root, Python 3, no extra packages):
    python tools/make-peaks.py path/to/mix.wav audio/my-mix.mp3

The first argument is the 16-bit WAV you bounced from FL Studio.
The second is the MP3 path exactly as written in data/tracks.json.
"""
import array
import json
import math
import os
import sys
import wave

POINTS = 400
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "peaks.json")


def peaks_from_wav(path):
    with wave.open(path) as w:
        if w.getsampwidth() != 2:
            sys.exit("Please export a 16-bit WAV.")
        ch, sr, n = w.getnchannels(), w.getframerate(), w.getnframes()
        samples = array.array("h", w.readframes(n))
    frames = len(samples) // ch
    block = max(1, frames // POINTS)
    out = []
    for b in range(POINTS):
        start = b * block * ch
        end = min(len(samples), start + block * ch)
        total, count = 0.0, 0
        for i in range(start, end, ch * 4):  # every 4th frame is plenty
            v = sum(samples[i:i + ch]) / (ch * 32768)
            total += v * v
            count += 1
        out.append(math.sqrt(total / count) if count else 0.0)
    top = max(out) or 1
    return round(n / sr, 2), [int(round(v / top * 255)) for v in out]


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    wav, key = sys.argv[1], sys.argv[2]
    duration, peaks = peaks_from_wav(wav)
    data = {}
    if os.path.exists(OUT):
        with open(OUT, encoding="utf-8") as f:
            data = json.load(f)
    data[key] = {"duration": duration, "peaks": peaks}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"Saved {key} ({duration}s) to data/peaks.json")


if __name__ == "__main__":
    main()
