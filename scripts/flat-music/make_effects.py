"""Makes assets/flat/effects.flac and its list in library.json. numpy, scipy and soundfile only; no samples, no AI.

  python scripts/flat-music/make_effects.py           # writes effects.flac and updates library.json's "effects"
  python scripts/flat-music/make_effects.py --check   # makes them in memory and compares them with the saved files

Every effect is made from pure sine tones at exact A440 pitches (with two quiet overtones), soft attacks and a fade at the
end. There's no noise and nothing under 784 Hz. Each kind has three versions over two sets of notes: "home" (G, B and D,
for chords with no F sharp, A minor or Cadd9) and "open" (A and D, which fit every chord in the library). Every effect is
set so its loudest 200 ms in the phone band (300 to 3,400 Hz) is -42 dB, the same as every music part.

The first 30 sounds are exactly the ones made with the library on 2026-12-01. The `hook` sounds (2026-12-08) come after
them, so the older sounds keep their places in the file.
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

SR, UNIT_DB = 48000, -42.0
ASSETS = Path(__file__).resolve().parent.parent.parent / "assets" / "flat"
KINDS = ("reveal", "change", "label", "peak", "move", "hook")                 # file order: new kinds only ever go at the end
HOME, OPEN = (79, 83, 86, 91, 95, 98), (81, 86, 93, 98)                      # MIDI notes: G5 B5 D6 G6 B6 D7, and A5 D6 A6 D7


def phone(x):
    return signal.sosfilt(signal.butter(4, [300, 3400], "band", fs=SR, output="sos"), x, axis=0)


def tone(dur, hz, attack, decay, partials=((1, 1.0), (2, 0.18), (3, 0.05))):
    t = np.arange(int(dur * SR)) / SR
    x = sum(a * np.sin(2 * np.pi * hz * h * t) * np.exp(-t * decay * h) for h, a in partials)
    x = x * np.sin(np.pi / 2 * np.minimum(1, t / attack)) ** 2
    n = min(len(t), int(0.08 * SR))
    x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def effect(kind, notes, v):
    f = lambda m: 440 * 2 ** ((m - 69) / 12)
    home = len(notes) == 6
    pick = {"label": ((2,), (3,), (4,)) if home else ((1,), (2,), (3,)),          # which notes each version plays
            "change": ((1, 2), (2, 3), (3, 4)) if home else ((0, 1), (1, 2), (2, 3)),
            "move": ((0, 1, 2), (1, 2, 3), (2, 3, 4)) if home else ((0, 1, 2), (1, 2, 3), (0, 2, 3)),
            "reveal": ((1, 3), (2, 4), (0, 2)) if home else ((0, 2), (1, 2), (1, 3)),
            "peak": ((0, 1, 3), (0, 2, 4), (1, 2, 3)) if home else ((0, 1, 2), (1, 2, 3), (0, 1, 3)),
            # hook: a quick plucked pick-up, a soft grace note rising to a brighter one (D6 to G6, G5 to D6, B5 to G6; or
            # A5 to D6, D6 to A6, A5 to A6). Always upward and consonant, never a scare, a whoosh or a boom
            "hook": ((2, 3), (0, 2), (1, 3)) if home else ((0, 1), (1, 2), (0, 2))}[kind][v]
    m = [notes[i] for i in pick]
    plan = {"label": (0.30, [(0.0, m[0], 1.0, 0.006, 26)]),                       # start, note, level, attack, decay
            "change": (0.75, [(0.09 * j, q, 1 - 0.2 * j, 0.012, 7) for j, q in enumerate(m)]),
            "move": (0.60, [(0.07 * j, q, 0.9 - 0.15 * j, 0.015, 11) for j, q in enumerate(m)]),
            "reveal": (1.10, [(0.0, q, 0.8 - 0.1 * j, 0.02, 4 + j) for j, q in enumerate(m)]),
            "peak": (2.20, [(0.0, q, 0.8 - 0.15 * j, 0.05, 2.2 + 0.5 * j) for j, q in enumerate(m)]),
            "hook": (0.50, [(0.0, m[0], 0.5, 0.004, 30), (0.065, m[-1], 1.0, 0.005, 13)])}
    dur, parts = plan[kind]
    x = np.zeros(int(dur * SR))
    for at, q, a, att, dec in parts:
        y = a * tone(dur - at, f(q), att, dec)
        x[int(at * SR):int(at * SR) + len(y)] += y[:len(x) - int(at * SR)]
    x = x * np.minimum(1, np.arange(len(x), 0, -1) / (0.05 * SR))
    pan = (-0.18, 0.18, 0.0)[v % 3]
    a = (pan + 1) * np.pi / 4
    y = np.stack([x * np.cos(a), x * np.sin(a)], 1)
    w = 9600                                              # the loudest 200 ms in the phone band is the same for every effect
    pw = np.convolve((phone(np.pad(y, ((0, w), (0, 0)))) ** 2).sum(1), np.ones(w) / w, "valid")
    return y * 10 ** ((UNIT_DB - 10 * np.log10(pw.max())) / 20)


def make():
    """(16-bit samples, the list of sounds)."""
    out, meta, at = [], [], 0
    for kind in KINDS:
        for pool, notes in (("home", HOME), ("open", OPEN)):
            for v in range(3):
                x = effect(kind, notes, v)
                out.append(x)
                meta.append({"kind": kind, "notes": pool, "version": v + 1, "at": at, "frames": len(x)})
                at += len(x)
    return np.round(np.concatenate(out) * 32767).astype(np.int16), meta


def main():
    data, meta = make()
    path, lib = ASSETS / "effects.flac", ASSETS / "library.json"
    library = json.loads(lib.read_text(encoding="utf-8"))
    if "--check" in sys.argv[1:]:
        saved, sr = sf.read(path, dtype="int16", always_2d=True)
        # sine values can differ in the last bit between maths libraries, so one step either way is allowed
        same = sr == SR and saved.shape == data.shape and int(np.abs(saved.astype(np.int32) - data).max()) <= 1
        same = same and library["effects"]["sounds"] == meta
        print("make_effects: the saved effects match" if same else "make_effects: FAILED: the saved effects differ")
        return 0 if same else 1
    sf.write(path, data, SR, subtype="PCM_16", format="FLAC")
    back, _ = sf.read(path, dtype="int16", always_2d=True)
    assert np.array_equal(back, data)
    library["effects"] = {"file": path.name, "frames": len(data), "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "sounds": meta}
    lib.write_text(json.dumps(library, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"make_effects: {len(meta)} sounds, {len(data) / SR:.1f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
