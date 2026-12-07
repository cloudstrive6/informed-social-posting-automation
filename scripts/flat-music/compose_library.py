"""InforMed flat space music library (2026-12-01): eight original pieces and the effects, I2 curious pizzicato palette.

All instruments are real samples (VSCO 2 CE, CC0, Versilian Studios) through sfizz, with calibrate.py's tuned copies.
Every piece is in G major at one tempo, and a bar is exactly 106,560 samples, so any two parts can join on any bar line.
A piece is a list of units. Each unit is rendered apart from the others, with a pre-roll for early notes and three beats of ring
after it. The mixer adds the units together, so every note rings naturally over the join and nothing is cut or stretched.
Middle phrases also have two light melody layers ("top1", "top2"). The mixer takes a different one each time a phrase returns.

Safety: "careful" has flat held notes (no swells), no low pulse, no riser, no tension and no repeated single note.
No piece uses Short 01's arpeggio, chord order or notes.

This is the script that made assets/flat/ on 2026-12-01, kept for the record. Only paths were changed (to settings) and the
effects moved to make_effects.py, which makes them sample for sample the same. It needs things that aren't in this repo:
  FLAT_MUSIC_KIT   the music team's kit folder: orch.py (notes to MIDI, humanising, sfizz, convolution hall and mixing)
                   and the sfizz renderer it calls
  FLAT_MUSIC_WORK  the work folder where calibrate.py wrote its tuned sfz/ and samples/
Run: python -I scripts/flat-music/compose_library.py [piece ...]
"""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

sys.path.insert(0, os.environ["FLAT_MUSIC_KIT"])
sys.path.insert(0, str(Path(__file__).resolve().parent))
import orch  # noqa: E402
from make_effects import make as make_effects  # noqa: E402

JOB = Path(os.environ["FLAT_MUSIC_WORK"])
ASSETS = Path(__file__).resolve().parent.parent.parent / "assets" / "flat"
orch.SFZ = JOB / "sfz"
SR, BAR, PRE, TAIL = 48000, 106560, 4800, 79920
BPM = 240.0 * SR / BAR
UNIT_DB = -42.0                # every unit's phone-band level; the mixer only adds planned changes to this

# chord: (bass pitch class, chord pitch classes), C = 0
CH = {"G": (7, (7, 11, 2)), "Gadd9": (7, (7, 9, 11, 2)), "G/B": (11, (7, 11, 2)), "D": (2, (2, 6, 9)), "D/F#": (6, (2, 6, 9)),
      "Dsus": (2, (2, 7, 9)), "Em7": (4, (4, 7, 11, 2)), "C": (0, (0, 2, 4, 7)), "Cmaj7": (0, (0, 4, 7, 11)),
      "Am7": (9, (9, 0, 4, 7)), "Bm7": (11, (11, 2, 6, 9))}


def ladder(ch, lo, n):
    """The n lowest chord notes at or above lo."""
    out, p = [], lo
    while len(out) < n:
        if p % 12 in CH[ch][1]:
            out.append(p)
        p += 1
    return out


def bass(ch, lo=40):
    return next(p for p in range(lo, lo + 12) if p % 12 == CH[ch][0])


def voicing(ch, prev, lo, hi, n):
    """n chord notes between lo and hi, as close as possible to the last voicing."""
    from itertools import combinations
    pool = [p for p in range(lo, hi + 1) if p % 12 in CH[ch][1]]
    opts = [c for c in combinations(pool, n) if all(b - a >= 3 for a, b in zip(c, c[1:])) and c[-1] - c[0] <= 14]
    mid = prev or tuple(np.linspace(lo + 3, hi - 3, n))
    return min(opts, key=lambda c: (sum(abs(a - b) for a, b in zip(c, mid)), c))


CELLO = {"four": [(0, 0), (2, 1), (4, 0), (6, 1)], "sync": [(0, 0), (3, 1), (6, 2)], "half": [(0, 0), (4, 1)],
         "walk": [(0, 0), (2, 1), (4, 2), (6, 1)], "late": [(0, 0), (3, 2), (5, 1)], "none": []}
VPIZZ = {"off": [(1, 1), (3, 2), (5, 1), (7, 2)], "echo": [(2, 2), (3, 1), (7, 0)], "pair": [(3, 1), (6, 2)], "none": []}

# Each piece: marimba figures for the three middles (index into the chord ladder, None = rest), cello and violin pizz
# figures for each middle, a four-bar motif (eighth position, ladder index), and the chords for every unit.
P = {
    "curious-a": dict(
        lo=57, vel=64, acc=(0, 4), mar=[[0, 3, 2, 4, 1, 3, 2, 1], [2, 0, 3, 1, 4, 2, 3, 1], [0, 1, 3, 4, 3, 1, 2, 1]],
        cp=["four", "walk", "sync"], vp=["none", "echo", "off"],
        motif=[[(0, 0), (1, 1), (3, 3)], [(2, 2), (4, 1)], [(0, 1), (1, 2), (3, 4)], [(2, 3), (5, 2)]],
        start=["G", "G/B", "Am7", "D"],
        m=[["G", "G/B", "Cmaj7", "Dsus", "Em7", "Bm7", "Am7", "D"], ["Em7", "Cmaj7", "G/B", "Am7", "Em7", "Bm7", "C", "Dsus"],
           ["C", "Bm7", "Am7", "G/B", "C", "D/F#", "Em7", "D"]],
        calm=["Em7", "Cmaj7", "G/B", "Dsus"], link2=["Am7", "D"], link1=["Dsus"], pre=["Am7", "Dsus"], peak=["Em7", "C"],
        end=["Dsus", "Gadd9"], tail="Dsus"),
    "curious-b": dict(
        lo=59, vel=64, acc=(0, 3, 6), mar=[[0, 2, 1, 3, 2, 1, 4, 2], [1, 3, 2, 0, 3, 2, 4, 3], [4, 2, 1, 3, 1, 0, 2, 1]],
        cp=["sync", "late", "four"], vp=["pair", "none", "echo"],
        motif=[[(0, 3), (3, 1)], [(1, 2), (3, 3), (6, 4)], [(0, 4), (3, 2)], [(2, 1), (3, 2), (6, 0)]],
        start=["Gadd9", "C", "G/B", "Dsus"],
        m=[["Gadd9", "C", "Gadd9", "Am7", "Em7", "C", "Am7", "D"], ["Am7", "D/F#", "G/B", "C", "Am7", "Bm7", "Cmaj7", "D"],
           ["Em7", "G/B", "Am7", "Bm7", "Cmaj7", "G/B", "Am7", "Dsus"]],
        calm=["Cmaj7", "G/B", "Am7", "D"], link2=["C", "Dsus"], link1=["D"], pre=["Cmaj7", "D"], peak=["G/B", "C"],
        end=["Am7", "G"], tail="Am7"),
    "wonder-a": dict(
        lo=55, vel=60, acc=(0,), mar=[[0, 2, 3, 5, 4, 3, 2, 1], [1, 3, 4, 5, 3, 4, 2, 3], [5, 3, 4, 2, 3, 1, 2, 0]],
        cp=["half", "sync", "half"], vp=["none", "pair", "none"],
        motif=[[(0, 2), (4, 4)], [(2, 3)], [(0, 3), (3, 5)], [(4, 2)]],
        start=["Cmaj7", "G/B", "Em7", "D"],
        m=[["Cmaj7", "G/B", "Am7", "Em7", "Cmaj7", "Bm7", "Am7", "Dsus"], ["Em7", "Bm7", "Cmaj7", "Gadd9", "Am7", "G/B", "C", "D"],
           ["Gadd9", "D/F#", "Em7", "Cmaj7", "G/B", "Am7", "Cmaj7", "Dsus"]],
        calm=["Am7", "Em7", "Cmaj7", "Dsus"], link2=["Cmaj7", "D"], link1=["Dsus"], pre=["Bm7", "Dsus"], peak=["C", "G/B"],
        end=["Am7", "Gadd9"], tail="Dsus"),
    "wonder-b": dict(
        lo=57, vel=60, acc=(0, 4), mar=[[0, 4, 2, 5, 3, 4, 1, 3], [3, 5, 2, 4, 1, 3, 0, 2], [0, 3, 1, 4, 2, 5, 3, 4]],
        cp=["half", "half", "late"], vp=["pair", "none", "echo"],
        motif=[[(0, 5), (6, 3)], [(4, 4)], [(2, 2), (6, 4)], [(0, 3), (4, 1)]],
        start=["Em7", "Cmaj7", "Gadd9", "D/F#"],
        m=[["Em7", "Cmaj7", "Gadd9", "D/F#", "Em7", "Am7", "Cmaj7", "Dsus"], ["Cmaj7", "Am7", "G/B", "Em7", "Cmaj7", "D/F#", "G/B", "D"],
           ["Am7", "Cmaj7", "Em7", "Bm7", "Am7", "G/B", "C", "Dsus"]],
        calm=["G/B", "Cmaj7", "Am7", "Dsus"], link2=["Am7", "Dsus"], link1=["D"], pre=["Em7", "Bm7"], peak=["Am7", "C"],
        end=["Cmaj7", "G"], tail="D"),
    "reassuring-a": dict(
        lo=55, vel=58, acc=(0, 4), mar=[[0, 1, 2, 1, 3, 1, 2, 1], [2, 1, 3, 1, 2, 0, 1, 0], [0, 2, 3, 2, 1, 2, 3, 2]],
        cp=["half", "walk", "half"], vp=["none", "none", "pair"],
        motif=[[(0, 2), (4, 1)], [(0, 1), (4, 2)], [(0, 3), (4, 2)], [(4, 1)]],
        start=["G", "C", "G/B", "C"],
        m=[["G", "C", "Em7", "C", "G/B", "C", "Am7", "Dsus"], ["C", "G/B", "Am7", "G", "C", "Em7", "C", "D"],
           ["Em7", "C", "G", "D/F#", "Em7", "C", "G/B", "Dsus"]],
        calm=["C", "G/B", "C", "Dsus"], link2=["C", "Dsus"], link1=["C"], pre=["Am7", "D"], peak=["G", "C"],
        end=["C", "G"], tail="C"),
    "reassuring-b": dict(
        lo=57, vel=58, acc=(0,), mar=[[1, 0, 2, 1, 3, 2, 1, 2], [0, 3, 1, 2, 2, 3, 1, 0], [2, 0, 1, 3, 1, 0, 2, 1]],
        cp=["walk", "half", "late"], vp=["pair", "none", "none"],
        motif=[[(0, 1), (2, 2), (4, 3)], [(4, 2)], [(0, 3), (2, 2), (4, 1)], [(4, 0)]],
        start=["C", "G", "Am7", "G/B"],
        m=[["C", "G", "Am7", "G/B", "C", "Em7", "Am7", "Dsus"], ["G", "Em7", "C", "G", "Am7", "Em7", "C", "Dsus"],
           ["Am7", "C", "G/B", "Em7", "Am7", "C", "G", "D"]],
        calm=["Em7", "C", "G", "C"], link2=["G/B", "C"], link1=["Dsus"], pre=["C", "Dsus"], peak=["C", "Em7"],
        end=["C", "Gadd9"], tail="C"),
    # careful: a few plucks a bar at uneven times, a new figure each bar, and chords that never alternate. The first
    # version's steady plucks (108 a minute) and C to G cycle (4.4 s) could have suggested a heartbeat and breathing.
    "careful-a": dict(
        lo=55, vel=50, acc=(), mar=[[0, None, None, 2, None, None, 1, None], [None, 3, None, None, 1, None, 2, None],
                                    [2, None, 0, None, None, 3, None, None]],
        cp=["none"] * 3, vp=["none"] * 3, motif=[[(0, 1)], [(4, 2)], [(0, 2)], [(4, 1)]],
        start=["G", "Em7", "Am7", "C"],
        m=[["C", "Am7", "Em7", "G"], ["G", "Am7", "C", "Em7"], ["Em7", "C", "Am7", "G/B"]],
        calm=["Am7", "G", "Em7", "C"], link2=["Em7", "G"], link1=["Am7"], pre=["C", "Em7"], peak=["G", "C"],
        end=["C", "G"], tail="C"),
    "careful-b": dict(
        lo=57, vel=50, acc=(), mar=[[1, None, None, None, 2, None, 0, None], [None, 0, None, 3, None, None, 1, None],
                                    [2, None, None, 1, None, None, None, 3]],
        cp=["none"] * 3, vp=["none"] * 3, motif=[[(4, 2)], [(0, 1)], [(4, 1)], [(0, 2)]],
        start=["C", "Am7", "G", "Em7"],
        m=[["Am7", "C", "Em7", "G"], ["G/B", "C", "Am7", "Em7"], ["Em7", "G", "C", "Am7"]],
        calm=["C", "Em7", "G", "Am7"], link2=["Am7", "Em7"], link1=["C"], pre=["G", "Am7"], peak=["C", "G"],
        end=["C", "G"], tail="G"),
}


def units(name):
    """(unit name, chords, what plays) in file order. Middles are 8 bars (4 in careful), stored as 4-bar phrases."""
    p, out = P[name], []
    add = lambda u, ch, kind, k=0: out.append((u, ch, kind, k))
    add("lead", [p["tail"]], "lead")
    add("start", p["start"], "start")
    for k, chs in enumerate(p["m"]):
        for h in range(0, len(chs), 4):
            u = f"m{k + 1}{'ab'[h // 4]}"
            add(u, chs[h:h + 4], "mid", k)
            if not name.startswith("careful"):
                add(u + ".top1", chs[h:h + 4], "top1", k * 2 + h // 4)
                add(u + ".top2", chs[h:h + 4], "top2", k * 2 + h // 4)
    for u in ("link2", "link1", "pre", "peak", "calm", "end"):
        add(u, p[u], u)
    add("loop", [p["tail"]], "loop")
    return out


LEVEL = {  # each part's loudness while it plays (LU), by mood
    "curious": dict(mar=-1, cp=-4, vp=-5, hv=-6, va=-7, hc=-6, hb=-3, g=-9, tp=-6, tm=-5),
    "wonder": dict(mar=-2, cp=-5, vp=-7, hv=-3, va=-5, hc=-6, hb=-3, g=-8, tp=-7, tm=-6),
    "reassuring": dict(mar=-2, cp=-5, vp=-7, hv=-6, va=-3, hc=-4, hb=-3, g=-11, tp=-7, tm=-6),
    "careful": dict(mar=-3, cp=-6, vp=-9, hv=-9, va=-2, hc=-5, hb=-5, g=-12, tp=-9, tm=-8)}


def make_parts(mood):
    lv = LEVEL[mood]
    short = dict(sustain=False)
    return {
        "mar": orch.Part("mar", "marimba", pan=-0.12, hpf=80, predelay_ms=40, wet=0.3, level_lu=lv["mar"], **short),
        "cp": orch.Part("cp", "cellos_pizz", pan=0.2, hpf=60, predelay_ms=50, wet=0.35, level_lu=lv["cp"], **short),
        "vp": orch.Part("vp", "violins_pizz", pan=-0.35, hpf=150, predelay_ms=55, wet=0.4, level_lu=lv["vp"], **short),
        "hv": orch.Part("hv", "violins_sus", pan=-0.35, hpf=150, predelay_ms=60, wet=0.5, level_lu=lv["hv"]),
        "va": orch.Part("va", "violas_sus", pan=0.12, hpf=120, predelay_ms=60, wet=0.5, level_lu=lv["va"]),
        "hc": orch.Part("hc", "cellos_sus", pan=0.25, hpf=80, predelay_ms=55, wet=0.45, level_lu=lv["hc"]),
        "hb": orch.Part("hb", "basses_sus", pan=0.0, hpf=40, predelay_ms=50, wet=0.4, level_lu=lv["hb"]),
        "g": orch.Part("g", "glock", pan=0.2, hpf=200, predelay_ms=40, wet=0.4, level_lu=lv["g"], **short),
        "tp": orch.Part("tp", "violins_pizz", pan=-0.25, hpf=200, predelay_ms=55, wet=0.45, level_lu=lv["tp"], **short),
        "tm": orch.Part("tm", "marimba", pan=0.3, hpf=200, predelay_ms=45, wet=0.4, level_lu=lv["tm"], **short)}


def write_unit(parts, name, b0, chords, kind, k):
    """Add one unit's notes, starting at bar b0 of this piece's render."""
    p, mood = P[name], name.split("-")[0]
    beat = lambda i, e=0.0: (b0 + i) * 4 + e / 2
    if kind in ("top1", "top2"):                       # two versions of the piece's motif: plucked violins, or marimba with bells
        order = [[0, 1, 2, 3], [2, 1, 0, 3], [0, 3, 2, 1]][k % 3]
        for i, ch in enumerate(chords):
            for e, idx in p["motif"][order[i]]:
                if kind == "top1":
                    parts["tp"].note(beat(i, e), 0.5, ladder(ch, 69 + (k % 2) * 3, 7)[idx], 62)
                else:
                    shift = (e + 2 * (k % 2 + 1)) % 8      # placed later in the bar, so it answers the first version
                    parts["tm"].note(beat(i, shift), 0.6, ladder(ch, 72, 7)[(idx + k) % 5], 58)
                    if i % 2 == 0 and e == p["motif"][order[i]][0][0]:
                        parts["g"].note(beat(i, shift), 1.0, ladder(ch, 86, 3)[(idx + k) % 2], 44)
        return
    thin = kind in ("pre", "calm", "lead", "loop", "end") or mood == "careful"
    fig = p["mar"][k if kind == "mid" else {"start": 0, "link2": 1, "link1": 2, "peak": 0, "pre": 2}.get(kind, 1)]
    vlast = alast = None
    for i, ch in enumerate(chords):
        last = kind == "end" and i == len(chords) - 1
        arp = ladder(ch, p["lo"] - (2 if thin and mood != "careful" else 0), 6)
        if mood == "careful":
            fig = p["mar"][(k + i + b0) % 3]
        for e, idx in enumerate(fig):
            if idx is None or (kind == "loop" and e > 3) or (last and e > 4):
                continue
            if kind == "calm" and mood != "careful" and e in (3, 7):
                continue
            ghost = 0 if mood == "careful" else 10 if thin and e % 2 else 4 if e % 2 else 0
            v = p["vel"] + (5 if e in p["acc"] and not thin else 0) - ghost - (3 if thin else 0)
            if last:
                idx, v = e if e < 5 else 4, p["vel"] - 2 * e
            parts["mar"].note(beat(i, e), 0.6, arp[min(idx, 5)], v)
            if kind == "peak":                            # one octave up: a new layer phones can play
                parts["mar"].note(beat(i, e), 0.6, arp[min(idx, 5)] + 12, v - (2 if mood != "careful" else 6))
        if mood != "careful":
            bn = bass(ch)
            tones = [bn] + [q for q in ladder(ch, bn + 3, 4) if q <= bn + 12]
            pat = "half" if thin else p["cp"][k if kind == "mid" else 0]
            for e, idx in CELLO[pat]:
                if (last or kind == "loop") and e:
                    continue
                parts["cp"].note(beat(i, e), 0.6, tones[min(idx, len(tones) - 1)], 62 + (3 if e == 0 else 0) - (6 if thin else 0))
            vpat = "off" if kind == "peak" else p["vp"][k] if kind == "mid" else "none"
            for e, idx in VPIZZ[vpat]:
                parts["vp"].note(beat(i, e), 0.45, ladder(ch, 67 if kind != "peak" else 72, 3)[idx], 56)
        # held strings: legato, flat, and the same on both sides of every join
        hold = 4.1 if not (last or kind == "loop") else 8.0 if last else 6.2
        high, n = ((74, 86), 3) if kind == "peak" else ((62, 74), 2) if mood == "careful" else ((67, 79), 2)
        vlast = voicing(ch, vlast, *high, n)
        parts["hv"].chord(beat(i), hold, vlast, 90)
        if mood in ("wonder", "reassuring", "careful") or kind in ("peak", "calm", "loop", "end"):
            alast = voicing(ch, alast, 55, 67, 2)
            parts["va"].chord(beat(i), hold, alast, 90)
        if (mood in ("reassuring", "careful") and kind != "pre") or kind in ("peak", "calm", "end"):
            low = bass(ch, 43)
            parts["hc"].chord(beat(i), hold, (low,) if mood == "careful" or kind != "peak" else (low, low + 7 if (low + 7) % 12 in CH[ch][1] else low + 12), 90)
        if kind == "peak" and mood != "careful":
            parts["hb"].note(beat(i), hold, bass(ch, 28) if bass(ch, 28) >= 30 else bass(ch, 30), 90)
    if kind == "peak":
        bells = ladder(chords[0], 79, 6)
        for e, idx, v in ((0, 2, 60), (0, 4, 54), (3, 3, 46), (6, 5, 48)):
            parts["g"].note(beat(0, e), 2.0, bells[idx], v - (8 if mood == "careful" else 0))
        parts["g"].note(beat(1), 2.0, ladder(chords[1], 79, 6)[3], 46)
    if kind == "end":
        parts["g"].note(beat(len(chords) - 1, 4), 2.0, ladder(chords[-1], 79, 3)[1], 42)
    if kind == "start" and mood != "careful":             # the motif opens every piece
        for i, ch in enumerate(chords):
            for e, idx in p["motif"][i]:
                parts["tp"].note(beat(i, e), 0.5, ladder(ch, 72, 7)[idx], 60)
    cc = {"hv": 62 if kind == "peak" else 42 if mood != "careful" else 40, "va": 60 if kind == "peak" else 44, "hc": 60 if kind == "peak" else 42,
          "hb": 60}
    for q, v in cc.items():
        parts[q].cc1 += [(beat(0) - 0.4, v), (beat(len(chords)) + 2, v)]


def tie(part, longest=8.3):
    """Join a held note to the same note in the next bar, up to two bars, so it isn't played again."""
    out = []
    for b, l, n, v in sorted(part.notes, key=lambda q: (q[2], q[0])):
        if out and out[-1][2] == n and 0 <= b - out[-1][0] and b - (out[-1][0] + out[-1][1]) < 0.01 and b + l - out[-1][0] <= longest:
            out[-1] = (out[-1][0], b + l - out[-1][0], n, v)
        else:
            out.append((b, l, n, v))
    part.notes = out


def render_part(part, work, seconds):
    """orch.render_part with 64-sample blocks. At sfizz's usual 1,024, pitch-shifted notes repeat a sample at block edges, which
    is a faint click (91 of the 93 repeats in one marimba part were on a block edge, and there were none at 64)."""
    work.mkdir(parents=True, exist_ok=True)
    midi, wav = work / f"{part.name}.mid", work / f"{part.name}_dry.wav"
    orch.write_midi(part, midi, BPM, 0.0)
    subprocess.run([str(orch.SFIZZ), "--sfz", str(orch.SFZ / f"{part.sfz}.sfz"), "--midi", str(midi), "--wav", str(wav),
                    "-s", str(SR), "-q", "3", "-b", "64"], check=True, capture_output=True)
    x, n = sf.read(wav, always_2d=True)[0], int(seconds * SR)
    return x[:n] if len(x) >= n else np.pad(x, ((0, n - len(x)), (0, 0)))


def phone(x):
    return signal.sosfilt(signal.butter(4, [300, 3400], "band", fs=SR, output="sos"), x, axis=0)


def render(name):
    mood, parts, pos, b = name.split("-")[0], None, [], 1
    parts = make_parts(mood)
    todo = units(name)
    for u, chords, kind, k in todo:
        write_unit(parts, name, b, chords, kind, k)
        pos.append(b)
        b += len(chords) + (4 if kind in ("end", "loop") else 3)
    total_s = (b + 1) * BAR / SR
    seed = sum(map(ord, name))
    live = [q for q in parts.values() if q.notes]
    for q in live:
        if q.sustain:
            tie(q)
    for q in live:
        orch.humanise(q, seed=seed + len(q.sfz) + ord(q.name[0]), time_ms=10 if q.sustain else 7, vel=0 if q.sustain else 4,
                      early_ms=-4 if q.sustain else 1, bpm=BPM)
        q.notes = [(max(0.0, t), l, n, v) for t, l, n, v in q.notes]
    work = JOB / "render" / name
    bed, _ = orch.mix([(q, render_part(q, work, total_s)) for q in live], total_s, master_lufs=-26.0)
    return todo, pos, bed


def cut(bed, b, bars, ring):
    a = b * BAR - PRE
    x = bed[a:a + PRE + bars * BAR + ring].copy()
    x[:PRE // 4] *= np.linspace(0, 1, PRE // 4)[:, None]
    f = SR // 2
    x[-f:] *= (np.cos(np.linspace(0, np.pi / 2, f)) ** 2)[:, None]
    return x


def save(name, todo, pos, bed):
    """Set every unit to the same phone-band level, then store all of them in one lossless 16-bit FLAC."""
    out, meta, at, gains = [], [], 0, {}
    for (u, chords, kind, k), b in zip(todo, pos):
        ring = TAIL + (BAR if kind == "end" else BAR // 2 if kind == "loop" else 0)
        x = cut(bed, b, len(chords), ring)
        if ".top" in u:
            x = x * gains[u.split(".")[0]]
        else:
            body = phone(x)[PRE:PRE + (len(chords) * BAR if kind not in ("loop", "end") else BAR)]
            gains[u] = 10 ** ((UNIT_DB - 10 * np.log10((body ** 2).sum(1).mean())) / 20)
            x = x * gains[u]
        assert np.abs(x).max() < 0.9, (name, u)
        out.append(x)
        meta.append({"name": u, "bars": len(chords), "chords": chords, "at": at, "frames": len(x)})
        at += len(x)
    path = ASSETS / f"{name}.flac"
    data = np.round(np.concatenate(out) * 32767).astype(np.int16)
    sf.write(path, data, SR, subtype="PCM_16", format="FLAC")
    back, _ = sf.read(path, dtype="int16", always_2d=True)
    assert np.array_equal(back, data), name
    return {"mood": name.split("-")[0], "set": name[-1], "file": path.name, "frames": len(data),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "units": meta}


def save_effects():
    """The effects: see make_effects.py."""
    data, meta = make_effects()
    path = ASSETS / "effects.flac"
    sf.write(path, data, SR, subtype="PCM_16", format="FLAC")
    return {"file": path.name, "frames": len(data), "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "sounds": meta}


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    lib = ASSETS / "library.json"
    data = json.loads(lib.read_text(encoding="utf-8")) if lib.exists() else {"pieces": {}}
    data.update({"made_for": "InforMed", "sample_rate": SR, "bar": BAR, "beats_per_bar": 4, "preroll": PRE, "key": "G major",
                 "tempo_bpm": round(BPM, 3), "unit_phone_db": UNIT_DB})
    for name in [q for q in sys.argv[1:] if q != "effects"] if len(sys.argv) > 1 else P:
        data["pieces"][name] = save(name, *render(name))
        u = data["pieces"][name]
        print(f"{name:13s} {len(u['units'])} units, {u['frames'] / SR:.0f} s, {(ASSETS / u['file']).stat().st_size / 1e6:.1f} MB", flush=True)
    data["effects"] = save_effects()
    lib.write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"total {sum(f.stat().st_size for f in ASSETS.glob('*.flac')) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
