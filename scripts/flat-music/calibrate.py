"""Make this job's own copies of the VSCO 2 CE instrument files, with each sample tuned to A440 and its level evened out.
The kit and its SFZ files are only read. Earlier reviews heard hot notes (cello pizz D2, A2 and B2, violin pizz B4) and
effects a few cents off the music; both came from single samples, so they are corrected there, not in the notes.
This is the script used on 2026-12-01, kept for the record; only paths were changed, to settings:
  FLAT_MUSIC_SFZ   the music team kit's SFZ files for VSCO 2 CE (made by its vsco.py; not in this repo)
  VSCO2            the VSCO 2 CE sample folder (https://github.com/sgossner/VSCO-2-CE, 1.1.0)
  FLAT_MUSIC_WORK  where to write sfz/, samples/ and calibration.json
Run: python -I scripts/flat-music/calibrate.py
"""
import json
import os
import re
from collections import defaultdict
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import gaussian_filter1d

KIT = Path(os.environ["FLAT_MUSIC_SFZ"])
VSCO = Path(os.environ["VSCO2"])
OUT = Path(os.environ["FLAT_MUSIC_WORK"]) / "sfz"
NAMES = ["marimba", "glock", "cellos_pizz", "violins_pizz", "violins_sus", "violas_sus", "cellos_sus", "basses_sus"]
MAX_TRIM = 9.0


def onset(x, sr):
    e = np.abs(x).max()
    return int(np.argmax(np.abs(x) > 0.1 * e))


def cents(x, sr, f0, sus):
    """Pitch error in cents against f0: the strongest fundamental or low harmonic peaks, weighted by level."""
    a = onset(x, sr) + int((0.3 if sus else 0.03) * sr)
    seg = x[a:a + int((2.5 if sus else 0.7) * sr)]
    seg = signal.lfilter([1, -0.5], 1, seg) * np.hanning(len(seg))
    n = 1 << 19
    mag = np.abs(np.fft.rfft(seg, n))
    hz = sr / n
    got = []
    for h in (1,) if not sus else (1, 2, 3):          # bars are inharmonic, and plucks are clearest at the fundamental
        lo, hi = int(f0 * h * 2 ** (-60 / 1200) / hz), int(f0 * h * 2 ** (60 / 1200) / hz) + 1
        k = lo + int(np.argmax(mag[lo:hi]))
        if lo < k < hi - 1:
            got.append((1200 * np.log2(k * hz / (f0 * h)), mag[k] ** 2))
    if not got:
        return 0.0, 0.0
    c, w = np.array(got).T
    noise = np.median(mag[int(f0 * 0.9 / hz):int(f0 * 1.12 / hz)])
    return float((c * w).sum() / w.sum()), float(20 * np.log10(np.sqrt(w.max()) / (noise + 1e-12)))


def level(x, sr, sus):
    """K-weighted level: a held note's steady part, or a short note's first 250 ms."""
    if sr != 48000:
        x = signal.resample_poly(x, 48000, sr)
    x = signal.lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x)
    x = signal.lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], x)
    a = onset(x, 48000)
    seg = x[a + 24000:a + 120000] if sus else x[a:a + 12000]
    return float(10 * np.log10(np.mean(seg ** 2) + 1e-12))


def flatten(x, sr):
    """Held samples swell in over about 1.5 s and drift by several dB. Played again every bar, that made every piece rise and
    fall once a bar, like breathing. Start each one where its level has settled (keeping at least 5 s), then take out its
    slow drift (0.5 s and slower). Vibrato is faster, so it stays."""
    w, h = int(0.3 * sr), int(0.05 * sr)
    m = x.mean(1)
    c = np.concatenate([[0.0], np.cumsum(m ** 2)])
    i = np.arange(0, len(m) - w, h)
    db = 10 * np.log10((c[i + w] - c[i]) / w + 1e-12)
    body = np.median(db[db > db.max() - 12])
    k = int(np.argmax(db > body - 3))
    start = int(min(k * h + w // 2, max(0, len(m) - int(5.2 * sr))))
    slow = gaussian_filter1d(db, 5)
    g = np.interp(np.arange(len(m)), i + w / 2, np.clip(body - slow, -10, 10))
    return (x * (10 ** (g / 20))[:, None])[start:]


def main():
    OUT.mkdir(exist_ok=True)
    report = {}
    for name in NAMES:
        sus, text = name.endswith("_sus"), (KIT / f"{name}.sfz").read_text(encoding="utf-8")
        head, *regions = re.split(r"(?=<region>|<group>)", text)
        rows, group, vol = [], -1, 0.0
        for r in regions:
            if r.startswith("<group>"):
                group += 1
                m = re.search(r"volume=([-\d.]+)", r)
                vol = float(m.group(1)) if m else 0.0
                rows.append({"text": r})
                continue
            key = int(re.search(r"pitch_keycenter=(\d+)", r).group(1))
            x, sr = sf.read(VSCO / re.search(r"sample=(.+)", r).group(1).strip(), always_2d=True)
            if sus:
                x = flatten(x, sr)
                rel = re.search(r"sample=(.+)", r).group(1).strip().replace("/", "_")
                (OUT.parent / "samples").mkdir(exist_ok=True)
                sf.write(OUT.parent / "samples" / rel, x, sr, subtype="PCM_24")
                r = re.sub(r"sample=.+", "sample=" + rel, r)
            x = x.mean(1)
            c, snr = cents(x, sr, 440 * 2 ** ((key - 69) / 12), sus)
            rows.append({"text": r, "key": key, "layer": group, "cents": c, "snr": snr, "db": level(x, sr, sus) + vol, "vol": vol})
        by = defaultdict(list)
        for q in rows:
            if "key" in q:
                by[q["layer"]].append(q)
        for qs in by.values():                        # each layer follows its own straight line of level against pitch
            k, d = np.array([q["key"] for q in qs], float), np.array([q["db"] for q in qs])
            w = np.ones(len(k))
            for _ in range(8):
                fit = np.polyfit(k, d, 1, w=w)
                w = 1 / np.maximum(1.0, np.abs(d - np.polyval(fit, k)))
            for q in qs:
                q["trim"] = float(np.clip(np.polyval(fit, q["key"]) - q["db"], -MAX_TRIM, MAX_TRIM))
        if sus:
            head = head.replace("ampeg_attack=0.06", "ampeg_attack=0.3").replace("ampeg_release=0.9", "ampeg_release=0.55")
            head = re.sub(r"default_path=.*", "default_path=" + (OUT.parent / "samples").as_posix() + "/", head)
            assert "ampeg_attack=0.3" in head and "ampeg_release=0.55" in head
        out = [head]
        for q in rows:
            t = q["text"]
            if "key" in q:
                tune = int(round(-q["cents"])) if q["snr"] > 12 else 0
                t = t.rstrip("\n") + f"\nvolume={q['vol'] + q['trim']:.1f}\ntune={tune}\n"
            out.append(t)
        (OUT / f"{name}.sfz").write_text("".join(out), encoding="utf-8")
        s = [q for q in rows if "key" in q]
        report[name] = [{"key": q["key"], "layer": q["layer"], "cents": round(q["cents"], 1), "snr": round(q["snr"]),
                         "trim": round(q["trim"], 1)} for q in s]
        c, t = np.array([q["cents"] for q in s]), np.array([q["trim"] for q in s])
        print(f"{name:13s} {len(s):2d} samples; cents median {np.median(c):+5.1f}, {c.min():+5.1f} to {c.max():+5.1f}; "
              f"level trims {t.min():+5.1f} to {t.max():+5.1f} dB; unclear pitch {sum(q['snr'] <= 12 for q in s)}")
    (OUT.parent / "calibration.json").write_text(json.dumps(report, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
