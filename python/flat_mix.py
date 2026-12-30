"""Music, effects and sound checks for one flat space video. Fixed code: the same files always give the same mix.

  python python/flat_mix.py --narration narration.wav --timing timing.json --hits hits.json --kind short --mood curious
                            --script script.json --out mix.wav --report mix.json
  python python/flat_mix.py --peak-check --narration narration.wav --timing timing.json (--hits hits.json | --peak-time 12.34)
                            [--script script.json] [--mood curious] [--kind short] [--date YYYY-MM-DD] [--report peak.json]

The piece's date picks which of the two pieces for each mood plays, and it seeds the choices. It comes from --date
YYYY-MM-DD, or else from the name of the folder above script.json's folder (out/<date>/<id>/script.json). With neither,
the mixer stops. Each scene needs a "care" value: none, warning, advice, urgent or breathing. The code never works this
out from the words, so a missing value stops the video. hits.json needs exactly one "peak".

The peak check (--peak-check) runs only the music level maths for the peak and places the peak's own effect, in a few
seconds a mood, with no files written except the optional report. The producer runs it after the voice and before the shot plan is final,
and doesn't render a peak that gets a non-zero exit: it moves the peak to another word. It uses the mixer's own code, so a
peak that passes here passes the mix's level checks. script.json is found next to timing.json if --script isn't given, and
gives the kind. Without --mood, the peak must work under every mood; with it, the answer is exact for that mood. It
also places the peak's own effect (and any other hits given) to check it fits; the other effects are only placed in the mix.
Its exit codes (any non-zero one means: don't render this peak):
  0  the peak works here
  2  an input is missing, damaged or breaks the contract (argparse's own errors use 2 as well)
  3  the peak's place breaks a rule: too near the start or end, less than 2 s before a care scene, or not exactly one peak
  4  the music can't lift on this word without breaking a level rule (too weak on a phone, or a level check near the peak
     fails), or the peak's own effect can't be placed without covering a word: try another word
  5  a music level check fails away from the peak, so moving the peak won't help
The mix itself exits 0 when every check passes and 1 otherwise.

How it works: the planned peak sits on a bar line. Every other part joins on a bar line, rings over the join, and is never
stretched. The only exceptions are the peak, which can fade into a care scene on a beat, and the last bar before a Short's
loop, which can be shorter. A Short ends on a held chord that rings into its first beat.

Exits 0 only if every check passes. After one fixed adjustment it gives up, and it never leaves a failed mix.wav behind.
mix.json has the SHA-256 of the finished mix.wav, read back from the disk. A failed mix has no hash.
"""
import argparse
import hashlib
import json
import os
import re
import sys
from datetime import date
from functools import lru_cache
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, median_filter, minimum_filter1d, uniform_filter1d

sys.path.insert(0, str(Path(__file__).resolve().parent))         # so it also runs with python -I, which leaves this folder out
import flat_mix_measure as me  # noqa: E402

SR = me.SR
ASSETS = Path(__file__).resolve().parent.parent / "assets" / "flat"
MOODS = ("curious", "wonder", "reassuring", "careful")
KINDS = ("peak", "hook", "reveal", "change", "move", "label")     # most important first
CARE = ("none", "warning", "advice", "urgent", "breathing")
# A long video moves through these moods, changing only at a scene start.
MOOD_MAP = {"curious": ("curious", "wonder", "curious", "reassuring"), "wonder": ("wonder", "curious", "wonder", "reassuring"),
            "reassuring": ("reassuring", "wonder", "reassuring", "curious"), "careful": ("careful", "reassuring")}
STAY = 18                                                         # shortest stay in one mood, in bars (40 s)
HOME = {"G", "Gadd9", "G/B", "Em7", "Cmaj7"}                      # chords that fit the G, B, D effects; A and D fit every chord

# Levels, in dB. A gap is how far the music sits under the voice in the phone band. The owner picked 20 (17 to 23 allowed).
# The Short he approved measured 21.4, and the voice stays sharper there than at 20.
GAP, CARE_GAP, BEFORE_PEAK_GAP, PEAK_GAP, SECOND_GAP, PEAK_SECOND_GAP = 21.4, 22.5, 22.2, 17.3, 17.6, 17.2
# The peak is lifted last, after every clarity ride, as far as each second of speech allows (never closer than
# PEAK_SECOND_GAP), and aims to rise PEAK_RISE_AIM over the 5 s before it. If the voice there can't allow that, the bars
# before the peak are lowered, but no 5 s may go further under the voice than BEFORE_PEAK_MOST.
PEAK_RISE_AIM, PEAK_MOST_LIFT, BEFORE_PEAK_MAX_CUT, BEFORE_PEAK_MOST, PEAK_STEP = 3.3, 7.0, 2.0, 22.7, 5.3
SOFT_UNDER, SOFT_LIFT, SOFT_JOIN = 2.0, 8.0, 0.12                 # soft words (see lift_soft_words)
EFFECT_UNDER = {"peak": 12.5, "hook": 13.5, "reveal": 14.0, "change": 14.5, "move": 15.0, "label": 15.0}  # at weight 1, under the loud voice
EFFECT_MARGIN, MAX_SOFTEN, TOO_SOON, SOON = 0.7, 6.0, 0.30, 0.70
EARLY, EARLY_GAP = 0.35, 0.08     # the peak's and hook's effects may move up to 0.35 s early, into a word gap of 80 ms or more
LATE = 0.35                       # or onto the loud part of their word (word times can be 0.3 s early), up to 0.35 s later
LUFS, CEILING = -14.0, -1.6

LIMITS = {"gap": (17.0, 23.0), "second_gap": 17.0, "five_second_gap": (17.0, 23.0), "effect_gap": 10.0, "lufs": 0.5, "true_peak": -1.5,
          "limiter": 1.0, "pulse": 0.90, "step": 6.0, "pause_rise": 4.0, "care_standout": 5.5, "care_lower": 0.5, "quietest": -5.0, "dropout": -11.0,
          "click": 16.0, "seam": 3.0, "peak_rise_1s": 2.5, "peak_rise_bar": 2.5, "repeat_s": 35.0}


class Stop(Exception):
    """A problem that stops this video. The message never holds private text."""


def need(ok, message):
    if not ok:
        raise Stop(message)


# ---- inputs -------------------------------------------------------------------------------------------------------------------

def number(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and np.isfinite(x)


def read_json(path, name):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        raise Stop(f"{name} is missing or damaged")


def piece_date(a, folder):
    """The piece's date: --date, or else the name of the folder above the piece's own folder."""
    text = getattr(a, "date", None) or folder.parent.name
    try:
        return text, date.fromisoformat(text).toordinal()
    except (TypeError, ValueError):
        raise Stop("the piece has no date: give --date YYYY-MM-DD, or keep script.json in out/<date>/<id>/")


def read_inputs(a):
    """Read and check every input. Returns the voice (mono), the scenes, word times, hits and the piece's turn and seed.
    With a peak time (--peak-time), hits.json isn't read and the hits are that one peak."""
    need(a.script, "the mixer needs --script, with a care value for every scene")
    script, timing = read_json(a.script, "script.json"), read_json(a.timing, "timing.json")
    peak_time = getattr(a, "peak_time", None)
    if peak_time is None:
        need(a.hits, "the mixer needs --hits")
        hits = read_json(a.hits, "hits.json")
    else:
        hits = [{"t": peak_time, "kind": "peak", "weight": 1.0}]
    folder = Path(a.script).resolve().parent
    day_text, day = piece_date(a, folder)
    try:
        need(script["id"] == folder.name and script["kind"] == a.kind, "script.json doesn't match its folder or --kind")
        slot = re.match(r"([SL])([1-9]\d?)(-|$)", script["id"])
        need(slot and (slot[1] == "S") == (a.kind == "short"), "the piece ID doesn't fit its kind")
        care = [s["care"] for s in script["scenes"]]
        need(care and all(c in CARE for c in care), "a scene has no valid care value")
        need([s["id"] for s in script["scenes"]] == [s["id"] for s in timing["scenes"]], "script and timing scenes differ")
        length, words, last = timing["duration"], [], 0.0
        need(timing["fps"] == 60 and number(length) and abs(length * 60 - round(length * 60)) < 1e-3, "duration isn't whole frames")
        for s in timing["scenes"]:
            need(number(s["start"]) and number(s["end"]) and s["words"] and last <= s["start"] < s["end"] <= length + 1e-6, "scene times are out of order")
            at = s["start"] - 0.02
            for w in s["words"]:
                need(number(w["start"]) and number(w["end"]) and at - 0.02 <= w["start"] <= w["end"] <= s["end"] + 0.05,
                     "word times are out of order")
                at = w["start"]
                words.append((w["start"], w["end"]))
            last = s["end"]
        need(isinstance(hits, list), "hits.json isn't a list")
        for h in hits:
            need(h["kind"] in KINDS and number(h["t"]) and 0 <= h["t"] < length and number(h["weight"]) and 0 <= h["weight"] <= 1,
                 "a hit isn't valid")
            if "camera" in h:
                need(a.kind == "long" and h["kind"] == "change" and h["camera"] in ("left", "right", "in", "out")
                     and number(h["span"]) and 0.6 <= h["span"] <= 1.2, "invalid camera cue")
    except (KeyError, TypeError, ValueError, AttributeError):
        raise Stop("an input file doesn't follow the contract")
    scenes = [{"start": s["start"], "end": s["end"], "care": c} for s, c in zip(timing["scenes"], care)]
    try:
        info = sf.info(a.narration)
        need((info.samplerate, info.channels) == (SR, 1), "the narration must be 48 kHz mono")
        voice = sf.read(a.narration, dtype="float32")[0]
    except (sf.LibsndfileError, OSError, RuntimeError):
        raise Stop("the narration is missing or damaged")
    need(len(voice) == round(length * SR), "the narration and duration differ")
    need(np.isfinite(voice).all(), "the narration is damaged")
    top = float(np.abs(voice).max())
    need(top > 0.01, "the narration is silent")
    same = (np.abs(np.diff(voice)) < 1e-6) & (np.abs(voice[1:]) > 0.5 * top)    # clipping repeats one exact value; a smooth peak doesn't
    need(top < 0.99 and not np.any(same[3:] & same[2:-1] & same[1:-2] & same[:-3]), "the narration is clipped")
    loud = me.loudness(me.blocks(voice, me.K_WEIGHT))
    need(abs(loud + 16) <= 1, "the narration isn't at -16 LUFS")
    n = int(slot[2])
    turn = day * 3 + n - 1 if a.kind == "short" else day + n - 1  # Shorts take turns with Shorts, and long videos with long videos
    seed = int.from_bytes(hashlib.sha256(f"{day_text}/{script['id']}".encode()).digest()[:8], "big")
    return lift_soft_words(voice, words), scenes, words, sorted(hits, key=lambda h: h["t"]), turn, seed


def lift_soft_words(voice, words):
    """Bring up words that trail off, as a sound mixer does with a slow fader: a word more than SOFT_UNDER below the middle
    word is raised towards it, by SOFT_LIFT at most. Each word is measured over its own times, so a pause never counts as
    soft speech. Between two words the gain is the smaller of theirs, and a pause gets none, so breaths aren't raised. No
    peak passes the loudest one already there, and the words, pace and tone don't change. Music has to stay under the softest
    word and still not vanish: with words 14 dB down, no music level does both (2026-12-26: a Short failed at all 9 places)."""
    k = me.blocks(voice, me.K_WEIGHT)
    n, spans = len(k), []
    for a, b in words:
        i, j = max(0, round(a * 100)), min(n, max(round(b * 100), round(a * 100) + 3))
        if j > i:
            part = np.sort(k[i:j])
            spans.append((i, j, float(me.db(part[len(part) // 2:].mean()))))   # its louder half: a word's edges are quiet
    if not spans:
        return voice
    middle = np.median([x[2] for x in spans])
    ups = [float(np.clip(middle - SOFT_UNDER - x[2], 0, SOFT_LIFT)) for x in spans]
    if max(ups) <= 0:
        return voice
    lift = np.zeros(n)
    for (i, j, _), up in zip(spans, ups):
        lift[i:j] = np.maximum(lift[i:j], up)
    for (_, j, _), (i, _, _), up, then in zip(spans, spans[1:], ups, ups[1:]):
        if 0 < i - j <= SOFT_JOIN * 100:                             # words said together; a longer gap is a pause
            lift[j:i] = min(up, then)
    lift = gaussian_filter1d(lift, 4, truncate=2)
    peak = np.abs(voice)
    top = float(peak.max())
    loudest = np.maximum.reduceat(peak, np.arange(0, len(voice), len(voice) // n))[:n]
    room = 20 * np.log10(top / np.maximum(loudest, 1e-9))            # how far each 10 ms can rise before it passes that peak
    room = gaussian_filter1d(minimum_filter1d(room, 15), 3, truncate=2)   # smooth, and never more than the room anywhere near
    gain = np.interp(np.arange(len(voice)) / SR, np.arange(n) / 100 + 0.005, np.minimum(lift, room))
    return voice * (10 ** (gain / 20)).astype(np.float32)


class Library:
    """The music and effects, with every file checked against its saved SHA-256 before it's used."""

    def __init__(self, folder=ASSETS):
        self.folder, self.data = Path(folder), read_json(Path(folder) / "library.json", "the music list")
        self.bar, self.beat, self.pre = self.data["bar"], self.data["bar"] // 4, self.data["preroll"]
        self.checked = set()

    def part(self, info, item):
        path = self.folder / info["file"]
        if path not in self.checked:
            need(path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == info["sha256"], f"music file missing or damaged: {info['file']}")
            self.checked.add(path)
        x, sr = sf.read(path, start=item["at"], frames=item["frames"], dtype="float32", always_2d=True)
        need(sr == SR and x.shape == (item["frames"], 2), f"music file can't be read: {info['file']}")
        return x

    @lru_cache(maxsize=64)
    def unit(self, piece, name):
        info = self.data["pieces"][piece]
        return self.part(info, next(u for u in info["units"] if u["name"] == name))

    def bars(self, piece, name):
        return next(u for u in self.data["pieces"][piece]["units"] if u["name"] == name)["chords"]


# ---- the plan -----------------------------------------------------------------------------------------------------------------

def care_zones(scenes):
    """(start, end) in seconds of each run of care scenes. It includes any pause between two of them."""
    zones, open_zone = [], False
    for s in scenes:
        if s["care"] == "none":
            open_zone = False
        elif open_zone:
            zones[-1][1] = s["end"]
        else:
            zones.append([s["start"], s["end"]])
            open_zone = True
    return zones


class Picker:
    """Chooses phrases for one video: the one not heard for longest comes first, with a new melody layer each time."""

    def __init__(self, lib, seed):
        self.lib, self.rng, self.used, self.plays, self.count = lib, np.random.default_rng(seed), {}, {}, 0
        self.order = {}

    def middle(self, piece):
        names = sorted({u["name"][:2] for u in self.lib.data["pieces"][piece]["units"] if re.match(r"m\d", u["name"])})
        if piece not in self.order:
            self.order[piece] = list(self.rng.permutation(names))
        m = min(self.order[piece], key=lambda q: (self.used.get((piece, q), -1), self.order[piece].index(q)))
        self.heard(piece, m)
        return m

    def heard(self, piece, name):
        self.count += 1
        self.used[piece, name] = self.count

    def phrase(self, piece, name):
        n = self.plays[piece, name] = self.plays.get((piece, name), -1) + 1
        has_tops = any(u["name"] == name + ".top1" for u in self.lib.data["pieces"][piece]["units"])
        return (name, ((".top1", ".top2", "")[n % 3] if has_tops else ""))

    def fill(self, piece, bars, settle=False):
        """(unit, melody layer) pairs for exactly this many bars."""
        out, long_middles, left = [], any(u["name"] == "m1b" for u in self.lib.data["pieces"][piece]["units"]), bars
        since_calm = 0
        if settle and left >= 4:
            out.append(("calm", ""))
            left -= 4
        while left >= 4:
            if since_calm >= 3 and left >= 4:
                out.append(("calm", ""))
                left, since_calm = left - 4, 0
                continue
            m = self.middle(piece)
            out.append(self.phrase(piece, m + "a"))
            left -= 4
            if long_middles and left >= 4:
                out.append(self.phrase(piece, m + "b"))
                left -= 4
            since_calm += 1
        # the last few bars take turns: for two bars, one 2-bar unit or two 1-bar ones; for one bar, a 1-bar unit
        two = (("link2",), ("pre",)) + (() if left & 1 else (("link1", "lead"),))      # a 1-bar unit never plays twice in a row
        for size, choices in ((2, two), (1, (("link1",), ("lead",)))):
            if left & size:
                for u in min(choices, key=lambda c: max(self.used.get((piece, q), -1) for q in c)):
                    self.heard(piece, u)
                    out.append((u, ""))
        return out


def plan_music(lib, n, kind, mood, scenes, peak, turn, seed):
    """Where each unit goes. Returns a dict with the placements and everything the report and level plan need."""
    bar, beat = lib.bar, lib.beat
    p = round(peak * SR) if peak is not None else 0
    grid, first = p % bar, p % beat if kind == "short" else 0
    if kind == "short":
        stop = n + first - 4 * beat - n % beat                     # the loop bar: one bar, plus what's left of a beat as a longer hold
        full, odd = divmod((stop - grid) // beat, 4)
    else:
        full, odd = (n - grid) // bar - 2, 0
        stop = grid + full * bar
    need(full >= 6, "the video is too short for the music")
    pair = "ab"[turn % 2]
    piece = {m: f"{m}-{pair}" for m in MOODS}
    where = lambda t: (round(t * SR) - grid) / bar
    pb = round(where(peak)) if peak is not None else None
    zones = care_zones(scenes)
    if pb is not None:
        need(2 * SR < p and 1 <= pb <= full - 1, "the peak is too close to the start or end")
        need(not any(0 <= start - peak < 2.0 for start, _ in zones), "a care scene starts less than 2 s after the peak")

    moods = [mood] * full
    if kind == "long":
        order, k, last = MOOD_MAP[mood], 0, 0
        for s in scenes[1:]:
            b = round(where(s["start"]))
            near_peak = pb is not None and pb - 8 <= b <= pb + 8
            if b - last >= STAY and full - b >= STAY // 2 and not near_peak and s["care"] == "none":
                k, last = k + 1, b
                moods[b:] = [order[k % len(order)]] * (full - b)
    state = list(moods)
    if pb is not None:
        state[pb:pb + 2] = ["peak"] * len(state[pb:pb + 2])
        for b in range(max(0, pb - 2), pb):
            state[b] = "pre"
    cut = None
    for start, end in zones:
        for b in range(max(0, int(np.floor(where(start)))), min(full, int(np.ceil(where(end))))):
            if b == pb:
                cut = grid + int((start * SR - grid) // beat) * beat   # care starts in the peak's own bar: fade over on a beat
            else:
                state[b] = "care"

    picker, puts, sections, b = Picker(lib, seed), [], [], 0
    put = lambda pc, u, top, at, **f: puts.append({"piece": pc, "unit": u, "top": top, "at": at, **f})
    fade = SR // 4
    if grid > first:
        pc = piece["careful"] if state[0] == "care" else piece[moods[0]]
        put(pc, "lead", "", grid - bar, cut_in=first, fade_in=fade // 3)
        picker.heard(pc, "lead")
    while b < full:
        e = b
        while e < full and state[e] == state[b] and (state[b] in ("care", "pre", "peak") or moods[e] == moods[b]):
            e += 1
        kind_of, pc = state[b], piece["careful"] if state[b] == "care" else piece[moods[min(b, full - 1)]]
        if e < full and state[e] == "pre":
            picker.heard(pc, "pre")                                  # it plays next, so don't also use it to fill the bars before it
        if kind_of == "pre":
            todo = [("pre", "")] if e - b == 2 else [("link1", "")] * (e - b)
            picker.heard(pc, todo[0][0])
        elif kind_of == "peak":
            todo = [("peak", "")]
        elif b == 0 and e - b >= 4 and kind_of != "care":
            todo = [("start", "")] + picker.fill(pc, e - b - 4)
        else:
            todo = picker.fill(pc, e - b, settle=b > 0 and state[b - 1] == "peak")
        sections.append({"t": round((grid + b * bar) / SR, 3), "bars": e - b, "part": kind_of, "piece": pc, "units": [u + t for u, t in todo]})
        at = b
        for u, top in todo:
            put(pc, u, top, grid + at * bar)
            at += len(lib.bars(pc, u))
        if kind_of == "peak":
            limit_at = cut if cut is not None else grid + e * bar
            if cut is not None or e - b < 2:
                # the next piece's held notes come in as the peak fades, and ring over the join, so there's no gap
                puts[-1].update(cut_out=limit_at, fade_out=fade)
                after = piece["careful"] if cut is not None or (e < full and state[e] == "care") else pc
                put(after, "link1", "", grid + b * bar, cut_in=limit_at, fade_in=fade)
            if cut is not None and e - b == 2:
                put(piece["careful"], "link1", "", grid + (b + 1) * bar)
        b = e
    end_pc = piece["careful"] if state[-1] == "care" or any(a < n / SR and z > (stop - bar) / SR for a, z in zones) else piece[moods[-1]]
    if odd:
        put(end_pc, "link1", "", stop - odd * beat, cut_out=stop, fade_out=fade)
        put(end_pc, "lead", "", stop - bar, cut_in=stop, fade_in=fade)            # the loop's chord comes in as this fades
    if kind == "short":
        put(end_pc, "loop", "", stop, cut_out=n + first + int(0.3 * SR), fade_out=int(0.45 * SR))
    else:
        put(end_pc, "end", "", stop, cut_out=n, fade_out=int(1.2 * SR))
    peak_end = min([grid + (pb + 2) * bar, cut or n] + [int(a * SR) for a, _ in zones if a * SR > p]) / SR if pb is not None else None
    return {"puts": puts, "sections": sections, "grid": grid, "first": first, "stop": stop, "set": pair, "peak": peak, "peak_end": peak_end,
            "zones": zones, "end_piece": end_pc}


def build_music(lib, n, plan, wrap):
    out = np.zeros((n, 2), np.float32)
    for q in plan["puts"]:
        x = lib.unit(q["piece"], q["unit"])
        if q["top"]:
            x = x + lib.unit(q["piece"], q["unit"] + q["top"])
        at = q["at"] - lib.pre
        if "cut_in" in q or "cut_out" in q:
            g, t = np.ones(len(x), np.float32), np.arange(at, at + len(x))
            if "cut_in" in q:
                g *= np.sin(np.pi / 2 * np.clip((t - q["cut_in"]) / q["fade_in"] + 1, 0, 1)) ** 2
            if "cut_out" in q:
                g *= np.sin(np.pi / 2 * np.clip((q["cut_out"] - t) / q["fade_out"], 0, 1)) ** 2
            x = x * g[:, None]
        for a in range(at // n * n, at + len(x), n):               # the part that runs past either end wraps round (Shorts only)
            if a == 0 or wrap:
                s, e = max(at, a), min(at + len(x), a + n)
                if e > s:
                    out[s - a:e - a] += x[s - at:e - at]
    return out


def chord_at(lib, plan, sample):
    inside = [q for q in plan["puts"] if q["at"] <= sample < q["at"] + lib.bar * len(lib.bars(q["piece"], q["unit"]))
              and q.get("cut_in", -1 << 60) <= sample < q.get("cut_out", 1 << 60)]
    if not inside:
        return lib.bars(plan["end_piece"], "loop" if plan["first"] or not inside else "end")[-1]
    return lib.bars(inside[-1]["piece"], inside[-1]["unit"])[(sample - inside[-1]["at"]) // lib.bar]


# ---- music level --------------------------------------------------------------------------------------------------------------

def to_steps(x, size):
    """100 ms values, at the middle of their 400 ms windows, as 10 ms values."""
    return np.interp(np.arange(size) / 100, np.arange(len(x)) / 10 + 0.2, x)


def region_db(power, a, b):
    return float(me.db(power[max(0, round(a * 100)):round(b * 100)].mean()))


def smooth_zone(size, start, end, side=0.5):
    t = np.arange(size) / 100
    return np.clip(np.minimum((t - start) / side + 1, (end - t) / side + 1), 0, 1)


def peak_rise(music_p, plan):
    """How far the music rises at the peak on a phone, over its first second and over its bar, against the 5 s before it.
    music_p: the music's phone-band power in 10 ms blocks, exactly as it plays."""
    p, end = plan["peak"], plan["peak_end"]
    before = region_db(music_p, max(0, p - 5), p)
    return region_db(music_p, p, min(p + 1, end)) - before, region_db(music_p, p, min(p + 2.22, end)) - before


def peak_lift(voice_p, music_k, music_p, talk, plan, gain, zones):
    """The peak's own gain (dB, every 10 ms), added after every clarity ride. Over the peak, the music comes up towards
    PEAK_GAP under the voice, as far as each second of speech allows: no second of speech may have it closer than
    PEAK_SECOND_GAP. So the lift follows the voice, and a quiet word gets less of it. Then, if the rise would still be short of
    PEAK_RISE_AIM, the bars before the peak go down (no 5 s further under the voice than BEFORE_PEAK_MOST). Last, no change
    over 300 ms may be bigger than PEAK_STEP. Returns (lift, cut before the peak), both in dB, both 0 or more."""
    size, p, end = len(music_p), plan["peak"], plan["peak_end"]
    t = np.arange(size) / 100
    ease = lambda x: np.sin(np.pi / 2 * np.clip(x, 0, 1)) ** 2
    # the lift comes in on the peak's downbeat, not in any pause before it, and goes as the peak's bar ends
    env = ease(np.interp(t, [p - 0.05, p + 0.2, max(p + 0.3, end - 0.2), end + 1.2], [0, 1, 1, 0])) * (1 - zones)
    music = lambda lift, cut=0.0: music_p * 10 ** ((gain + lift - cut) / 10)
    g, enough = me.second_gaps(voice_p, music(0.0), talk)
    tg = np.arange(len(g)) / 10 + 0.2                                # the middle of each 1 s, in seconds
    if not enough.any():
        return np.zeros(size), np.zeros(size)
    room = np.interp(np.arange(len(g)), np.flatnonzero(enough), (g - PEAK_GAP)[enough])
    lift = gaussian_filter1d(np.clip(np.interp(t, tg, room), 0, PEAK_MOST_LIFT), 12) * env
    spoken = to_steps(talk.astype(float), size) > 0.5
    for a, b in me.runs(~spoken):                                   # in a pause, never above where it was as the pause began
        lift[a:b] = np.minimum(lift[a:b], lift[max(0, a - 1)])
    for last in range(14):                                           # pull it down wherever a second of speech comes too close
        g, enough = me.second_gaps(voice_p, music(lift), talk)
        over = np.where(enough, np.maximum(0.0, PEAK_SECOND_GAP + 0.03 - g), 0.0)
        if over.max() <= 0.0:
            break
        lower = np.interp(t, tg, maximum_filter1d(over, 11))
        lift = np.maximum(0.0, lift - lower)
        if last < 10:
            lift = np.minimum(lift, gaussian_filter1d(lift, 6) + 0.05)
    for _ in range(4):                                               # and no 5 s may come closer than PEAK_GAP
        close = [(a, PEAK_GAP + 0.1 - g5) for a, g5 in me.five_second_gaps(voice_p, music(lift), talk) if g5 < PEAK_GAP]
        if not close:
            break
        for a, d in close:
            lift = np.maximum(0.0, lift - d * ((t >= a) & (t < a + 5)))
    # the bars before the peak: lower them if the rise would be short, as far as each part of them allows: every 5 s keeps
    # its level, no second almost disappears and no 100 ms drops out
    r1, rb = peak_rise(music(lift), plan)
    lack = min(PEAK_RISE_AIM - min(r1, rb), BEFORE_PEAK_MAX_CUT)
    cut = np.zeros(size)
    if lack > 0:
        m, room = music(lift), np.full(size, 99.0)
        for a, g5 in me.five_second_gaps(voice_p, m, talk):
            room[(t >= a) & (t < a + 5)] = BEFORE_PEAK_MOST - g5
        one = me.windows(m, 1.0)
        quiet = one - np.median(one[ordinary_seconds(size, plan)[:len(one)]]) - LIMITS["quietest"] - 0.8
        room = np.minimum(room, np.interp(t, np.arange(len(one)) / 10 + 0.5, minimum_filter1d(quiet, 11)))
        short = me.windows(music_k * 10 ** ((gain + lift) / 10), 0.1, 0.01)
        room = np.minimum(room, np.interp(t, np.arange(len(short)) / 100 + 0.05, minimum_filter1d(short - np.median(short) - LIMITS["dropout"] - 2.5, 11)))
        cut = np.clip(np.minimum(lack, room), 0, None) * ease(np.interp(t, [p - 6, p - 5, p - 0.05, p + 0.2], [0, 1, 1, 0])) * (1 - zones)
        cut = np.minimum(cut, gaussian_filter1d(minimum_filter1d(cut, 61), 10))
    # no sudden change: take the lift down on the louder side of any big step it makes
    for _ in range(40):
        level = me.windows(music_k * 10 ** ((gain + lift - cut) / 10), 0.4)
        d = level[3:] - level[:-3]
        louder = (np.where(d < 0, np.arange(len(d)), np.arange(len(d)) + 3)) / 10 + 0.2
        at = np.clip(np.round(louder * 100).astype(int), 0, size - 1)
        bad = (np.abs(d) > PEAK_STEP) & (lift[at] > 0.05)
        if not bad.any():
            break
        i = int(np.argmax(np.where(bad, np.abs(d), 0)))
        lift = np.maximum(0.0, lift - (abs(d[i]) - PEAK_STEP + 0.1) * np.exp(-0.5 * ((t - louder[i]) / 0.18) ** 2))
    return lift, cut


def ordinary_seconds(size, plan):
    """Which 1 s music windows (every 100 ms) are ordinary music, not the lifted peak: the reference for "almost disappears"."""
    t = np.arange(max(0, size - 99)) / 10
    if plan["peak"] is None:
        return np.ones(len(t), bool)
    return (t + 1 <= plan["peak"]) | (t >= plan["peak_end"] + 1.2)


def settle(voice_p, music_k, music_p, talk, plan, gain, zones):
    """Last, put right what the rides left: bring up any 5 s that ended up too far under the voice, any second that almost
    disappears and any 100 ms that drops out, as far as every second of speech around it allows. Never in a care scene, and
    never up in a pause."""
    size = len(music_p)
    spoken = to_steps(talk.astype(float), size) > 0.5
    for _ in range(3):
        m = music_p * 10 ** (gain / 10)
        g1, enough = me.second_gaps(voice_p, m, talk)
        room = np.interp(np.arange(size) / 100, np.arange(len(g1)) / 10 + 0.2,
                         minimum_filter1d(np.where(enough, g1 - SECOND_GAP - 0.1, 99.0), 11))
        up = np.zeros(size)
        for a, g5 in me.five_second_gaps(voice_p, m, talk):
            if g5 > LIMITS["five_second_gap"][1] - 0.3:
                up = np.maximum(up, (g5 - LIMITS["five_second_gap"][1] + 0.6) * smooth_zone(size, a, a + 5, 0.5))
        one = me.windows(m, 1.0)
        ref = np.median(one[ordinary_seconds(size, plan)[:len(one)]]) if len(one) else 0.0
        for i in np.flatnonzero(one < ref + LIMITS["quietest"] + 0.4):
            up = np.maximum(up, (ref + LIMITS["quietest"] + 0.6 - one[i]) * smooth_zone(size, i / 10, i / 10 + 1, 0.3))
        short = me.windows(music_k * 10 ** (gain / 10), 0.1, 0.01)
        for i in np.flatnonzero(short < np.median(short) + LIMITS["dropout"] + 0.6):
            up = np.maximum(up, (np.median(short) + LIMITS["dropout"] + 1.0 - short[i]) * smooth_zone(size, i / 100, i / 100 + 0.1, 0.15))
        up = np.clip(np.minimum(up, room), 0, 3.0) * (1 - zones)
        for a, b in me.runs(~spoken):                               # in a pause, no higher than where the pause began
            up[a:b] = np.minimum(up[a:b], up[max(0, a - 1)])
        if up.max() < 0.05:
            break
        gain = gain + np.minimum(up, gaussian_filter1d(up, 8))
    return gain


def ride_music(voice_k, voice_p, music_k, music_p, plan, kind, trim):
    """The music's gain (dB) every 10 ms: the planned shape, then rides that only ever lower it, then the peak's lift."""
    size, talk = len(music_p), me.speaking(voice_k)
    t, peak = np.arange(size) / 100, plan["peak"]
    # the planned gap under the voice. The peak is planned at the level before it, and lifted last (see peak_lift)
    shape = np.full(size, GAP)
    if peak is not None:
        # an early peak's quieter bars start no sooner than 2 s in (or a bar before it), so the opening 5 s, which also has to
        # meet the loop's end, doesn't slip too far under the voice
        before = max(peak - 5, min(2.0, peak - 2.22))
        points = [(before - 1, GAP), (before, BEFORE_PEAK_GAP), (max(peak + 0.2, plan["peak_end"] - 0.2), BEFORE_PEAK_GAP),
                  (plan["peak_end"] + 1.2, GAP)]
        shape = np.interp(t, *np.array(points).T)
    zones = np.zeros(size)
    for a, b in plan["zones"]:
        zones = np.maximum(zones, smooth_zone(size, a, b, 0.4))
    shape = shape * (1 - zones) + CARE_GAP * zones
    # follow the slow level of the voice and even out the music, so the gap stays the same
    on = to_steps(talk.astype(float), size) > 0.5
    share = uniform_filter1d(on.astype(float), 300)
    slow = me.db(uniform_filter1d(np.where(on, voice_p, 0.0), 300)) - me.db(share)
    good = share > 0.2
    slow = np.interp(t, t[good], slow[good])
    # it follows quieter speech only part of the way down, so the music never almost disappears (the 1 s ride keeps it clear)
    slow = gaussian_filter1d(np.clip(slow, np.median(slow[good]) - 4.5, np.median(slow[good]) + 1.5), 60)
    gain = slow - gaussian_filter1d(me.db(uniform_filter1d(music_p, 250, mode="wrap" if kind == "short" else "nearest")), 60) - shape
    if kind == "short":                                              # the same level on both sides of the loop
        gap = gain[0] - gain[-1]
        gain -= gap / 2 * np.clip(1 - t / 2, 0, 1) - gap / 2 * np.clip(1 - (t[-1] - t) / 2, 0, 1)
    # more music in long pauses, except in care scenes and at the ends of the video
    talks = me.runs(talk)
    for (_, e0), (s1, _) in zip(talks, talks[1:]):
        if (s1 - e0) / 10 >= 2.2 and zones[e0 * 10:s1 * 10].max(initial=0) == 0:
            gain += 3.0 * smooth_zone(size, e0 / 10 + 1.2, s1 / 10 - 0.4, 0.9)
    scaled = lambda power: power * 10 ** (gain / 10)
    use = talk & (np.abs(np.interp(np.arange(len(talk)) / 10 + 0.2, t, shape) - GAP) < 0.1)   # ordinary speech, not care or the peak
    use = use if use.sum() >= 20 else talk
    gain += float(np.median(me.gaps(voice_p, scaled(music_p), use))) - (GAP if use is not talk else float(np.median(shape)))
    gain += trim * gaussian_filter1d((np.abs(shape - GAP) < 0.1).astype(float), 30)      # ordinary parts only
    tw = np.arange(len(talk)) / 10 + 0.2
    for a, b in plan["zones"]:                                       # each care scene gets its own level, because voices differ
        here = talk & (tw > a) & (tw < b)
        if here.sum() >= 10:
            gain += (float(np.median(me.gaps(voice_p, scaled(music_p), here))) - CARE_GAP) * smooth_zone(size, a, b, 0.4)
    keep = (t > peak - 0.4) & (t < plan["peak_end"] - 0.6) if peak is not None else np.zeros(size, bool)

    def ride(cut, spread):
        return np.minimum(0.0, gaussian_filter1d(np.minimum(cut, 0.0), spread))

    # tame: lower single notes that stand out, more in care scenes (this also does the job of soften_warning)
    for _ in range(2):
        over = np.pad(me.standout(scaled(music_p))[1], 2)
        full = me.windows(np.pad(scaled(music_k), 6, mode="edge"), 0.12, 0.01)[:size]
        over_k = full - median_filter(full, 161, mode="nearest")
        cut = np.where(zones > 0.5, -0.9 * np.maximum(0, over - 4.0), -0.6 * np.maximum(0, over_k - 3.5))
        cut[keep] = 0
        gain += ride(minimum_filter1d(cut, 3), 2.0)
    def even_steps(gain):
        """Lower the louder side of any jump near 6 dB."""
        for _ in range(30):
            m = me.windows(music_k * 10 ** (gain / 10), 0.4)
            d = m[3:] - m[:-3]
            loud = (np.where(d < 0, np.arange(len(d)), np.arange(len(d)) + 3)) / 10 + 0.2
            ok = np.abs(d) > 5.5
            if kind == "long":                                       # never the start or the final fade: cutting before a fade has no end
                ok &= (loud > 1.0) & (loud < size / 100 - 3.0)
            if not ok.any():
                break
            i = int(np.argmax(np.where(ok, np.abs(d), 0)))
            gain = gain - (abs(d[i]) - 5.3) * np.exp(-0.5 * ((t - loud[i]) / 0.18) ** 2)
        return gain
    gain = even_steps(gain)
    # lift any 5 s that has ended up too quiet, before the last word goes to the voice
    for _ in range(2):
        for a, g in me.five_second_gaps(voice_p, scaled(music_p), talk):
            gain += np.clip(g - 22.3, 0, 1.2) * (g > 22.5) * smooth_zone(size, a, a + 5, 0.7)
    # no 1 s of speech may have the music too close, with the cut held through pauses so it can't come up between words
    for _ in range(3):
        g, enough = me.second_gaps(voice_p, scaled(music_p), talk)
        cut = np.where(enough, np.clip(g - SECOND_GAP, -8, 0), 0.0)
        pause = uniform_filter1d(talk.astype(float), 3) < 0.5
        cut = np.where(pause, minimum_filter1d(cut, 15), cut)
        gain += to_steps(ride(minimum_filter1d(cut, 9), 2.0), size)
    if peak is not None:
        lift, cut = peak_lift(voice_p, music_k, music_p, talk, plan, gain, zones)
        gain += lift - cut
    gain = even_steps(gain)                                          # once more, for any step the 1 s ride or the peak made
    gain = settle(voice_p, music_k, music_p, talk, plan, gain, zones)

    def guard(gain):
        """Last word on clarity: whatever the steps above did, no second of speech gets the music closer than PEAK_SECOND_GAP.
        It only ever lowers."""
        for _ in range(4):
            g, enough = me.second_gaps(voice_p, music_p * 10 ** (gain / 10), talk)
            cut = np.where(enough, np.minimum(g - PEAK_SECOND_GAP - 0.05, 0.0), 0.0)
            if cut.min() >= 0:
                break
            gain = gain + to_steps(np.minimum(0.0, gaussian_filter1d(minimum_filter1d(cut, 11), 1.0)) * 1.1, size)
        return gain
    if kind == "long":
        gain = guard(gain)
    if kind == "short":                                              # lower the louder side of the loop join, to within 2 dB
        m = scaled(music_k)
        jump = float(me.db(m[:100].mean()) - me.db(m[-100:].mean()))
        lower, raise_end = max(0.0, abs(jump) - 1.2), 0.0
        if jump > 0:                                                 # not so far that the first 5 s slips too far under the voice:
            first = [g for a, g in me.five_second_gaps(voice_p, scaled(music_p), talk) if a == 0]
            room = max(0.0, BEFORE_PEAK_MOST + 0.1 - max(first, default=0.0))
            g1, enough = me.second_gaps(voice_p, scaled(music_p), talk)  # the rest by bringing the end up a little, if the
            end_room = np.where(enough, g1 - SECOND_GAP - 0.2, 99.0)[-30:].min(initial=99.0)   # last words allow it
            raise_end = float(np.clip(min(lower - min(lower, room), 1.5, end_room), 0, None))
            lower = max(min(lower, room), abs(jump) - 2.2 - raise_end, 0.0)
        side = np.clip(1 - (t if jump > 0 else t[-1] - t) / 3, 0, 1)
        gain -= lower * np.sin(np.pi / 2 * side) ** 2
        gain += raise_end * np.sin(np.pi / 2 * np.clip(1 - (t[-1] - t) / 3, 0, 1)) ** 2
        gain = guard(gain)
        step = gain[0] - gain[-1]                                    # and make the gain meet exactly, or the join clicks
        gain -= abs(step) * np.clip(1 - (t if step > 0 else t[-1] - t) / 0.5, 0, 1)
    return gain


def apply_gain(x, gain, n):
    """x times a gain (dB) given every 10 ms, in place, one second at a time."""
    for a in range(0, n, SR):
        t = np.arange(a, min(n, a + SR))
        x[a:a + SR] *= (10 ** (np.interp(t, np.arange(len(gain)) * me.BLOCK + me.BLOCK / 2, gain) / 20)).astype(np.float32)[:, None]


# ---- effects ------------------------------------------------------------------------------------------------------------------

def word_mask(words):
    starts, ends = np.array(words).T

    def mask(a, b):
        out = np.zeros(b - a)
        for s, e in zip(starts * SR, ends * SR):
            if s < b and e > a:
                out[max(0, int(s) - a):max(0, int(e) - a)] = 1
        return out
    return mask


def voice_gaps(voice):
    """(start, end) in seconds of every gap in the voice of EARLY_GAP or more: 10 ms blocks 40 dB or more under its loud
    level. Taken from the sound itself, because word times can be 0.2 s off."""
    level = me.db(me.blocks(voice, me.PHONE))
    quiet = level < np.percentile(level, 95) - 40
    quiet |= minimum_filter1d(maximum_filter1d(quiet.astype(np.int8), 5), 5).astype(bool)   # a click of 40 ms or less isn't a word
    return [(a / 100, b / 100) for a, b in me.runs(quiet) if b - a >= round(EARLY_GAP * 100)]


def voice_onsets(voice):
    """Where the voice's loud part of a word begins (the vowel, not a soft consonant or breath before it): 10 ms blocks
    within 15 dB of its loud level, for 30 ms or more. In seconds."""
    level = me.db(me.blocks(voice, me.PHONE))
    strong = level > np.percentile(level, 95) - 15
    return [a / 100 for a, b in me.runs(strong) if b - a >= 3]


def late_onsets(t, onsets):
    """If the word's loud part begins after its word time t (word times can be 0.2 s early, and a soft consonant or breath
    can come first), the moments just after it begins, if that's within LATE. Nearest first, in seconds."""
    return [round(o + d, 3) for o in onsets if t < o <= t + LATE for d in (0.01, 0.04)][:4]


def early_onsets(t, gaps):
    """Where the peak's or hook's effect may start instead of on its word: in a gap in the voice that ends within EARLY
    before the word, so its attack is heard between words. Nearest first, in seconds."""
    out = []
    for g0, g1 in gaps:
        if g1 - g0 >= EARLY_GAP and g1 > t - EARLY and g0 < t:
            first = max(g0 + 0.005, t - EARLY)
            for back in (0.1, 0.18, 0.26, EARLY):                     # a few places in the gap, latest first
                at = max(first, min(g1, t) - back)
                if at < t - 0.005:
                    out.append(round(at, 3))
    return sorted(set(out), key=lambda a: t - a)


def camera_air(h, seed, unit_db):
    """Unpitched air, centred on the camera speed maximum. Match library phone calibration."""
    half = round(SR * h["span"] * 0.30)
    rng = np.random.default_rng(seed ^ round(h["t"] * SR))
    u = np.linspace(-1, 1, 2 * half)
    def wind(lo, hi):
        y = signal.sosfilt(signal.butter(3, [lo, hi], fs=SR, btype="bandpass", output="sos"),
                           rng.normal(size=len(u)))
        return y / np.sqrt(1e-10 + uniform_filter1d(y*y, SR // 40))
    sign = -1 if h["camera"] == "out" else 1
    pan = {"left": -0.45, "right": 0.45}.get(h["camera"], 0) * np.tanh(3*u)
    air = wind(140, 540) + .38 * wind(390, 930) + (.19 + .12*sign*u) * wind(3700, 6200)
    stereo = air[:, None] * ((1-u*u)**5)[:, None] * np.sqrt(np.column_stack([1-pan, 1+pan]))
    peak_db = me.windows(me.blocks(stereo, me.PHONE), .2, hop=.01).max() + .691
    return (stereo * 10**((unit_db - peak_db)/20)).astype(np.float32)


def place_effects(lib, n, voice, hits, plan, words, seed, trim):
    """The effects track, and what happened to each hit. Effects play only near hit times, and never in a care scene.
    The peak's and the hook's effects may move up to EARLY s before their word, into a word gap, or up to LATE s later, onto
    the word as it's heard, to stay clear of the voice. Each move costs a little, so on time wins a tie."""
    out, log, kept = np.zeros((n, 2), np.float32), [], []
    sounds, rng, last, mask = lib.data["effects"], np.random.default_rng(seed ^ 1), {}, word_mask(words)
    gaps, onsets = voice_gaps(voice), voice_onsets(voice)
    for h in sorted(hits, key=lambda h: (KINDS.index(h["kind"]), -h["weight"], h["t"])):
        entry = dict(h, played=False, why="")
        log.append(entry)
        if any(a - 0.35 < h["t"] < b + 0.1 for a, b in plan["zones"]) or h["t"] > n / SR - 0.35:
            entry["why"] = "next to a care scene or the end"
        elif any(abs(h["t"] - k["t"]) < TOO_SOON for k in kept):
            entry["why"] = "too close to another effect"
        else:
            kept.append(entry)
    kept.sort(key=lambda h: h["t"])
    blocks = me.windows(me.blocks(voice, me.PHONE) * 2, 0.2)
    loud = float(np.percentile(blocks, 75))
    for i, h in enumerate(kept):
        at = round(h["t"] * SR)
        if "camera" in h:
            # Keep the crest fixed. Attenuate or omit it rather than trimming or sliding it.
            air = camera_air(h, seed, lib.data["unit_phone_db"])
            left = at - len(air)//2
            right = left + len(air)
            if left < 0 or right > n or any(left <= b*SR and right >= a*SR for a,b in plan["zones"]):
                h["why"] = "outside the film or crossing care"
                continue
            a, b = max(0, left-14400), min(n, right+14400)
            side = me.voice_windows(np.repeat(voice[a:b, None], 2, 1), a, mask)
            level = loud - 18 - lib.data["unit_phone_db"] + trim
            for soft in (0, 2, 4, 6):
                trial = out[a:b].copy()
                trial[left-a:right-a] += air * np.float32(10 ** ((level-soft)/20))
                if me.effect_gap(side, trial)[0] >= LIMITS["effect_gap"] + EFFECT_MARGIN:
                    out[a:b] = trial
                    h.update(played=True, level=round(level-soft, 1), sound="camera-air-"+h["camera"],
                             at=round(left/SR, 3), crest=h["t"])
                    break
            else:
                h["why"] = "dropped: it would cover a word"
            continue
        chords = {chord_at(lib, plan, min(n - 1, at + k)) for k in (0, SR // 2, SR)}
        pool = "home" if chords <= HOME else "open"
        of_kind = [s for s in sounds["sounds"] if s["kind"] == h["kind"]]
        options = [s for s in of_kind if s["notes"] == pool] or [s for s in of_kind if s["notes"] == "open"]   # open fits every chord
        options = [s for s in options if s["version"] != last.get(h["kind"])] or options
        if not options:
            h["why"] = "dropped: the library has no sound for this kind"
            continue
        s = options[int(rng.integers(len(options)))]
        last[h["kind"]] = s["version"]
        x0 = lib.part(sounds, s)
        level = loud - EFFECT_UNDER[h["kind"]] - 3 * (1 - h["weight"]) - lib.data["unit_phone_db"] + trim
        if i and h["t"] - kept[i - 1]["t"] < SOON:
            level -= 3
            h["why"] = "softened: soon after another effect"
        starts = [h["t"]] + (early_onsets(h["t"], gaps) + late_onsets(h["t"], onsets) if h["kind"] in ("peak", "hook") else [])
        best = None
        for k, start in enumerate(starts):
            on = round(start * SR)
            stop = min([n] + [int(a * SR) for a, _ in plan["zones"] if a * SR > on])
            x = x0[:max(0, stop - on)].copy()
            if on + s["frames"] > stop:
                f = min(len(x), SR // 8)
                x[len(x) - f:] *= (np.cos(np.linspace(0, np.pi / 2, f)) ** 2)[:, None].astype(np.float32)
            a, b = max(0, on - 14400), min(n, on + len(x) + 14400)
            before, side = out[a:b].copy(), me.voice_windows(np.repeat(voice[a:b, None], 2, 1), a, mask)
            moved = (h["t"] - start) / EARLY if start <= h["t"] else 1.5 * (start - h["t"]) / EARLY   # moving costs a little
            # a shorter ring can clear a quiet syllable after the hit; the peak's and hook's may get shorter still
            for length in (1.0, 0.6, 0.35) + ((0.2, 0.1) if h["kind"] in ("peak", "hook") else ()):
                y, f = x[:int(len(x) * length)].copy(), SR // 10
                if length < 1:
                    f = min(f, len(y))
                    y[len(y) - f:] *= (np.cos(np.linspace(0, np.pi / 2, f)) ** 2)[:, None].astype(np.float32)
                soft, cost = 0.0, None
                while soft <= MAX_SOFTEN:
                    out[a:b] = before
                    out[on:on + len(y)] += y * np.float32(10 ** ((level - soft) / 20))
                    gap, _ = me.effect_gap(side, out[a:b])
                    if gap >= LIMITS["effect_gap"] + EFFECT_MARGIN:
                        cost = soft + 3 * (1 - length) + moved
                        break
                    soft += max(0.3, LIMITS["effect_gap"] + EFFECT_MARGIN - gap)
                out[a:b] = before
                if cost is not None and (best is None or cost < best[0]):
                    best = (cost, soft, length, y, on, start)
                if cost is not None and cost - moved < 1:
                    break
            if best is not None and best[0] < 1:
                break
        if best is None:
            h["why"] = "dropped: it would cover a word"
            continue
        _, soft, length, y, on, start = best
        out[on:on + len(y)] += y * np.float32(10 ** ((level - soft) / 20))
        h.update(played=True, level=round(level - soft, 1), sound=f"{s['kind']}-{s['notes']}-{s['version']}", at=round(start, 3))
        notes = []
        if start < h["t"]:
            notes.append(f"moved {h['t'] - start:.2f} s early, into a word gap")
        elif start > h["t"]:
            notes.append(f"moved {start - h['t']:.2f} s later, onto the word's loud part")
        if soft or length < 1:
            notes.append(f"softened {soft:.1f} dB and cut to {length:.0%} of its length, to keep the words clear")
        if notes:
            h["why"] = "; ".join(notes)
    return out, sorted(log, key=lambda h: h["t"])


def effect_problems(log):
    """The peak's effect is required. A missing hook effect is only a warning. Others may drop quietly.
    Returns (problems, warnings)."""
    bad, warn = [], []
    for h in log:
        if h["kind"] == "peak" and not h["played"]:
            bad.append("the peak's effect can't be placed")
        if h["kind"] == "hook" and not h["played"]:
            warn.append(f"the hook's effect wasn't played ({h['why'] or 'dropped'})")
    return bad, warn


# ---- final checks -------------------------------------------------------------------------------------------------------------

def music_numbers(vk, vp, mk, mp, plan, kind):
    """Every music level number, from 10 ms block powers: vk and vp are the voice's (K-weighted and phone band, counted as
    two channels), mk and mp the music's, exactly as it plays. The mix and the peak check both use this."""
    n_blocks, r = len(mp), {}
    talk = me.speaking(vk)
    g1, enough = me.second_gaps(vp, mp, talk)
    r.update(phone_gap=float(np.median(me.gaps(vp, mp, talk))), full_gap=float(np.median(me.gaps(vk, mk, talk))),
             closest_second=float(g1[enough].min()), closest_second_at=float(np.flatnonzero(enough)[g1[enough].argmin()] / 10),
             five_second_gaps=me.five_second_gaps(vp, mp, talk),
             music_every_5s=[round(region_db(mp, a, a + 5), 1) for a in range(0, int(n_blocks / 100) - 1, 5)])
    t, d = me.steps(mk, kind == "long")
    r.update(biggest_step=float(np.abs(d).max()), biggest_step_at=float(t[np.abs(d).argmax()]))
    r["pause_rise"], r["pause_rise_at"] = me.pause_rise(mk, talk, where=True)
    one = me.windows(mp, 1.0)
    edge = 0 if kind == "short" else 15                             # a long video fades out
    ref = np.median(one[ordinary_seconds(len(mp), plan)[:len(one)]])  # against ordinary music: the lifted peak doesn't count
    one = one[:len(one) - edge]
    r.update(quietest_second=float(one.min() - ref), quietest_second_at=float(one.argmin() / 10))
    r["dropout"], r["dropout_at"] = me.dropout(mk, 0 if kind == "short" else 300)
    ts, out = me.standout(mp)
    inside = lambda ts, pad: np.any([(ts > a + pad) & (ts < b - pad) for a, b in plan["zones"]], axis=0) if plan["zones"] else np.zeros(len(ts), bool)
    r["care_standout"] = float(out[inside(ts, 0.1)].max(initial=0))
    tb = np.arange(len(mp)) / 100
    care, p = inside(tb, 0.0), plan["peak"]
    plain = ~care & ((tb < p - 6) | (tb > plan["peak_end"] + 1.2) if p is not None else True)
    tw = np.arange(len(talk)) / 10 + 0.2
    of = lambda keep: me.windows(vp, 0.4)[talk & keep] - me.windows(mp, 0.4)[talk & keep]
    care_w, plain_w = np.interp(tw, tb, care) > 0.5, np.interp(tw, tb, plain) > 0.5
    r["care_lower"] = float(np.median(of(care_w)) - np.median(of(plain_w))) if (talk & care_w).any() and (talk & plain_w).any() else None
    if kind == "short":
        wrapped = np.concatenate([mk[-200:], mk[:200]])
        r["seam_change"] = float(abs(me.db(mk[-100:].mean()) - me.db(mk[:100].mean())))
        r["seam_step"] = float(np.abs(me.windows(wrapped, 0.4)[3:] - me.windows(wrapped, 0.4)[:-3]).max())
    if p is not None:
        r["peak_at"] = p
        r["peak_rise_1s"], r["peak_rise_bar"] = peak_rise(mp, plan)
        r["peak_gap"] = float(np.median((me.windows(vp, 0.4) - me.windows(mp, 0.4))[(tw > p) & (tw < plan["peak_end"])]))
    return r


def measure(voice, music, fx, mix, plan, kind, words, narration_pulse, limiter, top=None):
    """Every number for the final sound. voice, music and fx are the parts exactly as they are in the mix.
    top is the true peak, if the limiter has already measured this exact mix."""
    n = len(mix)
    vk, vp = (me.blocks(voice, s) * 2 for s in (me.K_WEIGHT, me.PHONE))
    r = dict(samples=n, seconds=n / SR)
    r.update(music_numbers(vk, vp, *(me.blocks(music, s) for s in (me.K_WEIGHT, me.PHONE)), plan, kind))
    r["lufs"], r["true_peak"], r["limiter"] = me.loudness(me.blocks(mix, me.K_WEIGHT)), me.true_peak(mix) if top is None else top, limiter
    r["finite"] = bool(np.isfinite(mix).all())
    kept, frames = me.pulse(mix.mean(1))
    r.update(pulse=kept, pulse_kept=kept / max(narration_pulse, 1e-9), pulse_frames=frames)
    mask, loud = word_mask(words), np.flatnonzero(me.blocks(fx, me.PHONE) > 0)

    def check_part(span):
        a, b = max(0, span[0] * me.BLOCK - 14400), min(n, span[1] * me.BLOCK + 14400)
        return me.effect_gap(me.voice_windows(np.repeat(voice[a:b, None], 2, 1), a, mask), fx[a:b])
    spans = me.runs(np.isin(np.arange(n // me.BLOCK + 1), loud))
    gap_fx, at_fx = min(me.POOL.map(check_part, spans), default=(99.0, 0.0))
    r.update(effect_gap=gap_fx, effect_gap_at=at_fx)
    r["care_effects"] = float(max([np.abs(fx[round(a * SR):round(b * SR)]).max(initial=0) for a, b in plan["zones"]], default=0))
    r["click"], r["click_at"] = me.click_score(music + fx, kind == "short")
    return r


def repeats(plan, bar):
    """How soon any middle phrase comes back: in any form, and with the same melody layer (seconds, or None if never)."""
    seen, seen_exact, near, near_exact, names = {}, {}, None, None, set()
    for q in plan["puts"]:
        if re.match(r"m\d", q["unit"]) and not q["piece"].startswith("careful"):
            for key, table, exact in (((q["piece"], q["unit"]), seen, False), ((q["piece"], q["unit"], q["top"]), seen_exact, True)):
                if key in table:
                    gap = (q["at"] - table[key]) / SR
                    if exact:
                        near_exact = gap if near_exact is None else min(near_exact, gap)
                    else:
                        near = gap if near is None else min(near, gap)
                table[key] = q["at"]
            names.add((q["piece"], q["unit"], q["top"]))
    links, last = [], {}
    for q in plan["puts"]:
        if q["unit"] in ("link2", "link1", "pre", "lead") and not q["piece"].startswith("careful"):
            links += [(q["at"] - last[q["piece"], q["unit"]]) / SR] if (q["piece"], q["unit"]) in last else []
            last[q["piece"], q["unit"]] = q["at"]
    return {"phrases": len(names), "soonest_repeat_s": near and round(near, 1), "soonest_exact_repeat_s": near_exact and round(near_exact, 1),
            "soonest_link_repeat_s": round(min(links), 1) if links else None}


def music_problems(r, kind):
    """The music level limits that aren't met, each as (problem, [(start, end) in seconds where it is, or none if all over])."""
    out, lim = [], LIMITS
    rule = lambda ok, text, where=(): None if ok else out.append((text, list(where)))
    rule(lim["gap"][0] <= r["phone_gap"] <= lim["gap"][1], "music level under the voice")
    rule(r["closest_second"] >= lim["second_gap"], "music too close to the voice", [(r["closest_second_at"], r["closest_second_at"] + 1)])
    off = [(a, a + 5) for a, g in r["five_second_gaps"] if not lim["five_second_gap"][0] <= g <= lim["five_second_gap"][1]]
    rule(not off, "music level not steady", off)
    rule(r["biggest_step"] <= lim["step"], "sudden music change", [(r["biggest_step_at"] - 0.4, r["biggest_step_at"])])
    rule(r["pause_rise"] <= lim["pause_rise"], "music rises in a pause", [tuple(r["pause_rise_at"])])
    rule(r["quietest_second"] >= lim["quietest"], "music almost disappears", [(r["quietest_second_at"], r["quietest_second_at"] + 1)])
    rule(r["dropout"] >= lim["dropout"], "gap in the music", [(r["dropout_at"], r["dropout_at"] + 0.1)])
    rule(r["care_standout"] <= lim["care_standout"], "accent in a care scene")
    rule(r["care_lower"] is None or r["care_lower"] >= lim["care_lower"], "care scene music not lower")
    if kind == "short":
        rule(r["seam_change"] <= lim["seam"] and r["seam_step"] <= lim["step"], "loop join")
    if "peak_rise_1s" in r:
        rule(r["peak_rise_1s"] >= lim["peak_rise_1s"] and r["peak_rise_bar"] >= lim["peak_rise_bar"], "peak too weak on a phone",
             [(r.get("peak_at", 0.0), r.get("peak_at", 0.0) + 2.22)])
    return out


# The one level finding that only warns (owner, 2026-12-25: "just warn"): the music can't lift enough at the peak. It is
# about how strong the moment feels, never about hearing the voice, so it is reported under "warnings" and the mix passes.
WEAK_PEAK = "peak too weak on a phone"


def problems(r, n, kind):
    """Every limit that isn't met. Each one blocks the video, except WEAK_PEAK, which make_mix() reports as a warning."""
    out, lim, music = [], LIMITS, dict(music_problems(r, kind))
    rule = lambda ok, text: None if ok else out.append(text)
    levels = lambda *texts: out.extend(t for t in texts if t in music)
    rule(r["samples"] == n, "wrong length")
    rule(r["finite"] and r["true_peak"] <= lim["true_peak"], "true peak too high")
    rule(abs(r["lufs"] - LUFS) <= lim["lufs"], "wrong loudness")
    rule(r["limiter"] <= lim["limiter"], "limiter cut too much")
    levels("music level under the voice", "music too close to the voice", "music level not steady")
    rule(r["effect_gap"] >= lim["effect_gap"], "an effect is too close to the voice")
    rule(r["pulse_kept"] >= lim["pulse"] and r["pulse_frames"] >= 50, "voice sharpness changed")
    levels("sudden music change", "music rises in a pause", "music almost disappears", "gap in the music")
    rule(r["care_effects"] == 0, "effect in a care scene")
    levels("accent in a care scene", "care scene music not lower")
    rule(r["click"] <= lim["click"], "click in the music")
    rule(r["repeats"]["soonest_repeat_s"] is None or r["repeats"]["soonest_repeat_s"] >= lim["repeat_s"], "music repeats too soon")
    levels("loop join", "peak too weak on a phone")
    return out


# ---- one video ----------------------------------------------------------------------------------------------------------------

def the_peak(hits, zones):
    """The one peak's time. A mix needs exactly one, and no hit may be inside a care scene."""
    need(not any(a <= h["t"] <= b for h in hits for a, b in zones), "a hit is inside a care scene")
    peaks = [h["t"] for h in hits if h["kind"] == "peak"]
    need(peaks, "there's no peak (a mix needs exactly one)")
    need(len(peaks) == 1, "there's more than one peak")
    return peaks[0]


def has_speech(voice, words, voiced):
    """Noise has few voiced frames, and a hum or tone never changes level. Inside timing.json's words, speech rises and falls
    with its syllables, and between words (if there are pauses) it's much quieter. This needs no pauses at all."""
    level = me.windows(me.blocks(voice, me.PHONE), 0.05, 0.01)
    t, inside = np.arange(len(level)) / 100 + 0.025, np.zeros(len(level), bool)
    for a, b in words:
        inside[max(0, int(np.ceil((a - 0.025) * 100))):max(0, int(np.floor((b - 0.025) * 100)) + 1)] = True
    if voiced < 10 * len(voice) / SR or inside.sum() < 50:
        return False
    w, gaps = level[inside], level[~inside]
    syllables = np.percentile(w, 95) - np.percentile(w, 10) >= 10
    apart = len(gaps) >= 30 and np.median(w) - np.median(gaps) >= 12
    return bool(syllables or apart)


def make_mix(voice, scenes, words, hits, kind, mood, turn, seed, lib):
    """Returns (mix, report, parts). parts holds the voice, music and effects exactly as they are in the mix."""
    n, zones = len(voice), care_zones(scenes)
    peak = the_peak(hits, zones)
    sharp, voiced = me.pulse(voice)
    need(has_speech(voice, words, voiced), "the narration has no speech")
    plan = plan_music(lib, n, kind, mood, scenes, peak, turn, seed)
    base = build_music(lib, n, plan, kind == "short")
    vk, vp = (me.blocks(voice, s) * 2 for s in (me.K_WEIGHT, me.PHONE))
    mk, mp = (me.blocks(base, s) for s in (me.K_WEIGHT, me.PHONE))
    kept = None
    for attempt, (music_trim, fx_trim) in enumerate(((0.0, 0.0), (-0.4, -2.0))):     # the one fixed adjustment
        music = base.copy()
        apply_gain(music, ride_music(vk, vp, mk, mp, plan, kind, music_trim), n)
        fx, log = place_effects(lib, n, voice, hits, plan, words, seed, fx_trim)
        mix = voice[:, None] + music + fx
        gain = np.float32(10 ** ((LUFS - me.loudness(me.blocks(mix, me.K_WEIGHT))) / 20))
        mix *= gain
        cut, top = me.limit(mix, CEILING)
        parts = (voice * gain, music * gain, fx * gain)
        report = measure(*parts, mix, plan, kind, words, sharp, cut, top)
        report["repeats"] = repeats(plan, lib.bar)
        fx_bad, warnings = effect_problems(log)
        bad = problems(report, n, kind) + fx_bad
        if not bad:
            break
        if bad == [WEAK_PEAK] and kept is None:                       # a try with only a weak peak is kept, in case the next is worse
            kept = (attempt, mix, report, parts, warnings)
    if kept and any(b != WEAK_PEAK for b in bad):
        attempt, mix, report, parts, warnings = kept
        bad = [WEAK_PEAK]
    if WEAK_PEAK in bad:
        bad, warnings = [b for b in bad if b != WEAK_PEAK], list(warnings) + [WEAK_PEAK]
    report = {k: round(v, 3) if isinstance(v, float) else v for k, v in report.items()}   # only now: limits use exact numbers
    report["five_second_gaps"] = [[a, round(g, 1)] for a, g in report["five_second_gaps"]]
    report.update(ok=not bad, problems=bad, warnings=warnings, adjusted=attempt > 0, narration_pulse=round(sharp, 3), mood=mood, set=plan["set"],
                  care_scenes=[[round(a, 2), round(b, 2)] for a, b in zones], sections=plan["sections"], hits=log, limits=LIMITS)
    return mix, report, parts


def check_peak(voice, scenes, words, hits, kind, mood, turn, seed, lib):
    """The peak check: only the music level maths, for both of the mix's level settings. Returns (exit code, report).
    It runs the mixer's own planning and level code, so its numbers are the mix's numbers."""
    n, zones = len(voice), care_zones(scenes)
    try:
        peak = the_peak(hits, zones)
        need(peak <= n / SR - 0.35, "the peak is too close to the start or end")
        plan = plan_music(lib, n, kind, mood, scenes, peak, turn, seed)
    except Stop as e:
        return (3 if "peak" in str(e) or "care scene" in str(e) else 2), {"ok": False, "problems": [str(e)]}
    base = build_music(lib, n, plan, kind == "short")
    vk, vp = (me.blocks(voice, s) * 2 for s in (me.K_WEIGHT, me.PHONE))
    mk, mp = (me.blocks(base, s) for s in (me.K_WEIGHT, me.PHONE))
    reach = (peak - 6.5, plan["peak_end"] + 2.5)                         # how far the peak's shaping can change the music
    near, away, numbers, where = [], [], [], {}
    for trim in (0.0, -0.4):                                          # the mix's first try and its one fixed adjustment
        gain = 10 ** (ride_music(vk, vp, mk, mp, plan, kind, trim) / 10)
        r = music_numbers(vk, vp, mk * gain, mp * gain, plan, kind)
        numbers.append({k: round(r[k], 2) for k in ("peak_rise_1s", "peak_rise_bar", "peak_gap", "closest_second", "biggest_step",
                                                    "quietest_second", "dropout", "pause_rise", "phone_gap") + (("seam_change", "seam_step") if kind == "short" else ())})
        numbers[-1]["five_second_gaps"] = [[a, round(g, 1)] for a, g in r["five_second_gaps"]]
        found = []
        for text, spans in music_problems(r, kind):
            hit = text == "peak too weak on a phone" or any(a < reach[1] and b > reach[0] for a, b in spans)
            (near if hit else found).append(text)
            where.setdefault(text, [[round(a, 2), round(b, 2)] for a, b in spans])
        away.append(found)
    # the peak must pass in both tries, because the mix may end on either. Away from the peak, the mix fails only if both do
    # the peak's own effect must fit too. The mix's second try has quieter effects, which fit wherever louder ones do, so
    # one placement covers both tries
    if effect_problems(place_effects(lib, n, voice, hits, plan, words, seed, 0.0)[1])[0]:
        near.append("the peak's effect can't be placed")
        where["the peak's effect can't be placed"] = [[round(peak, 2), round(peak, 2)]]
    near, away = sorted(set(near)), sorted(set(away[0]) & set(away[1]) - set(near))
    code = 4 if near else 5 if away else 0
    return code, {"ok": code == 0, "peak": peak, "peak_end": round(plan["peak_end"], 3), "problems": near + away,
                  "near_peak": near, "away_from_peak": away, "where": {k: v for k, v in where.items() if k in near + away},
                  "numbers": numbers, "limits": LIMITS}


def save(mix, out, temp):
    """Saves the mix and reads all of it back before giving it its real name. Returns the SHA-256 of the finished file on disk."""
    try:
        sf.write(temp, mix, SR, subtype="PCM_24", format="WAV")
        info, at = sf.info(temp), 0
        need((info.frames, info.channels, info.samplerate, info.subtype) == (len(mix), 2, SR, "PCM_24"), "the mix file was written wrongly")
        for part in sf.blocks(temp, SR * 10, dtype="float32", always_2d=True):
            need(np.abs(part - mix[at:at + len(part)]).max() < 2 ** -22, "the mix file was written wrongly")
            at += len(part)
        need(at == len(mix), "the mix file was written wrongly")
        os.replace(temp, out)
        with open(out, "rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()
    except (OSError, RuntimeError, ValueError):                       # soundfile's errors are RuntimeErrors
        raise Stop("the mix file couldn't be saved")


def peak_check_main(a):
    report_path = Path(a.report) if a.report else None
    if report_path:
        report_path.unlink(missing_ok=True)
    try:
        if a.script is None and (Path(a.timing).parent / "script.json").is_file():   # the piece's own folder holds it
            a.script = str(Path(a.timing).parent / "script.json")
        need(a.script, "the peak check needs script.json (--script, or next to timing.json), for the care scenes")
        if a.kind is None:
            data = read_json(a.script, "script.json")
            a.kind = data.get("kind") if isinstance(data, dict) else None
            need(a.kind in ("short", "long"), "script.json has no valid kind")
        voice, scenes, words, hits, turn, seed = read_inputs(a)
        lib, results = Library(), {}
        for mood in [a.mood] if a.mood else MOODS:                   # without --mood, the peak must work under every mood
            results[mood] = check_peak(voice, scenes, words, hits, a.kind, mood, turn, seed, lib)
        worst = {0: 0, 5: 1, 4: 2, 3: 3, 2: 4}
        code = max((c for c, _ in results.values()), key=worst.get)
        report = next(r for c, r in results.values() if c == code)
        if a.mood is None:
            report = dict(report, moods={m: {"exit": c, "problems": r["problems"], "numbers": r.get("numbers")} for m, (c, r) in results.items()})
            report["numbers"] = [x for _, r in results.values() for x in r.get("numbers", [])]
    except Stop as e:
        code, report = 2, {"ok": False, "problems": [str(e)]}
    report["exit"] = code
    try:
        if report_path:
            report_path.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    except OSError:
        report_path.unlink(missing_ok=True)
        print("flat_mix peak check: FAILED: the report couldn't be saved")
        return 2
    if code == 0:
        n = report["numbers"]
        print(f"flat_mix peak check: ok (rise {min(x['peak_rise_1s'] for x in n):.1f} dB over 1 s, "
              f"{min(x['peak_rise_bar'] for x in n):.1f} dB over the bar)")
    else:
        print(f"flat_mix peak check: FAILED ({code}): " + "; ".join(report["problems"]))
    return code


def main():
    ap = argparse.ArgumentParser(description="Music, effects and sound checks for one flat space video (see the top of this file).")
    ap.add_argument("--peak-check", action="store_true", help="only check the peak's music levels (exit codes at the top of this file)")
    for name in ("narration", "timing"):
        ap.add_argument(f"--{name}", required=True)
    for name in ("hits", "out", "report"):
        ap.add_argument(f"--{name}")
    ap.add_argument("--script", help="script.json, with a care value for every scene (required)")
    ap.add_argument("--kind", choices=("short", "long"), help="required for the mix; the peak check takes it from script.json")
    ap.add_argument("--mood", choices=MOODS, help="required for the mix; without it, the peak check tries every mood")
    ap.add_argument("--date", help="the piece's date, YYYY-MM-DD (default: the name of the folder above script.json's folder)")
    ap.add_argument("--peak-time", type=float, help="with --peak-check: the peak's time in seconds, instead of --hits")
    a = ap.parse_args()
    if a.peak_check:
        if (a.hits is None) == (a.peak_time is None):
            ap.error("the peak check needs --hits or --peak-time, not both")
        return peak_check_main(a)
    if None in (a.hits, a.out, a.report, a.kind, a.mood) or a.peak_time is not None:
        ap.error("the mix needs --hits, --out, --report, --kind and --mood (--peak-time is only for --peak-check)")
    out, temp = Path(a.out), Path(a.out + ".part")
    for old in (out, temp, Path(a.report)):
        old.unlink(missing_ok=True)
    try:
        voice, scenes, words, hits, turn, seed = read_inputs(a)
        mix, report, _ = make_mix(voice, scenes, words, hits, a.kind, a.mood, turn, seed, Library())
        if report["ok"]:
            report["sha256"] = save(mix, out, temp)
    except Stop as e:
        report = {"ok": False, "problems": [str(e)]}
    try:
        temp.unlink(missing_ok=True)
        if not report["ok"]:
            out.unlink(missing_ok=True)
        Path(a.report).write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    except OSError:
        out.unlink(missing_ok=True)                                   # no report, so no mix
        Path(a.report).unlink(missing_ok=True)
        print("flat_mix: FAILED: the report couldn't be saved")
        return 1
    print("flat_mix: ok" if report["ok"] else "flat_mix: FAILED: " + "; ".join(report["problems"]))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
