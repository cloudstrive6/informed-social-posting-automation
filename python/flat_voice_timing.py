"""Flat space voice: word times for the script's own words, from the finished sound.

Whisper's words are matched to the script letter by letter, so a name it splits ("found day-o"), a number it joins
("15-21%"), a missing word or a wrong guess can't move the words around it. Its times are then corrected with the real
silences: Whisper often ends words early, and shows pauses that aren't there."""
import difflib
import math
import re

import numpy as np

import flat_voice_sound as sound
import flat_voice_text as text

GAP = 0.075                       # a quiet gap of 80 ms is a real pause (less one 5 ms measuring step); shorter ones are usually part of a word
GAP_MARK = 0.06                   # a shorter one only counts after a punctuation mark, where Whisper hears a gap too
BURST = 0.06                      # a sound this short between two real gaps is the end of a word, not a word
LONG_GAP = 0.25                   # one this long must lie between two words
NEAR, NEAR_MARK = 0.20, 0.35      # how far Whisper's word edge may be from a real gap (and after a punctuation mark)
MOVE = 0.20                       # a word with no punctuation before it can't move further than this
MOVE_SOUND = 0.15                 # or, after a real pause, give this much sound to the word before or after it. Real takes
                                  # needed up to 0.135 s ("stored fuel."); a pause inside a word, or given to the wrong one, 0.18
SHORTEST, LONGEST = 0.03, 2.2     # seconds one spoken word can last
SPEECH = 35                       # dB under the loud speech that still counts as speech, in word times and in check()
TOUCH = 0.12                      # two scenes this close are one run of speech, with no quiet needed between them
EARLY = 0.04                      # Whisper starts words this early in running speech (measured on 102 hand-checked or aligned words)
PAUSE_MOVED = "a pause moved a word too far"
SCENE_SOUND = "a scene doesn't start and end with its sound"      # both are about one take's own sound: the next good take is tried
BREATH = 0.4                      # a breath in a pause: sound this short between two quiet gaps, ...
BREATH_PAUSE = GAP                # ... after a real pause (rapid speech takes a breath in pauses of 0.14 to 0.19 s), ...
VOICED = 20                       # ... with no 30 ms of voice (100 Hz to 1 kHz) or hiss (2.5 to 8 kHz) closer than this to the
                                  # loud speech. On the real takes: breaths 30 to 36 dB under it, the S of "stored" 7 to 9 dB
CLICK = 0.04                      # sound this short in a pause, with real quiet (GAP) next to it, is a mouth click, not a word
SOFT = 27                         # sound this far under the loud speech, with no voice or hiss (VOICED), is soft: a breath's tail


class TimingProblem(ValueError):
    pass


def join_parts(heard):
    """Whisper splits some words ("weight", "-related", "%"). A part with no space before it belongs to the word before."""
    out = []
    for w, a, b in heard:
        if out and not w[:1].isspace():
            out[-1] = (out[-1][0] + w, out[-1][1], b)
        elif w.strip():
            out.append((w, a, b))
    return out


def align(said, heard):
    """said: the reading of each script word. heard: [(word, start, end)]. Returns [(start, end, share of letters matched)]."""
    heard = join_parts(heard)
    if not heard:
        raise TimingProblem("no words heard")
    reading = text.read(" ".join(re.sub(r"\s", "", w) for w, _, _ in heard), strict=False)
    got, times = "", []
    for (_, r), (_, a, b) in zip(reading, heard, strict=True):
        ls = text.letters(r)
        got += ls
        times += [(a + (b - a) * k / len(ls), a + (b - a) * (k + 1) / len(ls)) for k in range(len(ls))]
    parts = [text.letters(r) for r in said]
    if not all(parts):
        raise TimingProblem("a script word with no letters")
    want = "".join(parts)
    at = [None] * len(want)
    for i, j, n in difflib.SequenceMatcher(None, want, got, autojunk=False).get_matching_blocks():
        at[i:i + n] = times[j:j + n]
    if not any(at):
        raise TimingProblem("no words matched")
    matched, k = [t is not None for t in at], 0
    while k < len(at):                              # letters with no match share the time between their neighbours
        if at[k] is None:
            e = next((m for m in range(k, len(at)) if at[m] is not None), len(at))
            left = at[k - 1][1] if k else heard[0][1]
            right = max(left, at[e][0] if e < len(at) else heard[-1][2])
            for m in range(k, e):
                at[m] = (left + (right - left) * (m - k) / (e - k), left + (right - left) * (m - k + 1) / (e - k))
            k = e
        k += 1
    out, k = [], 0
    for p in parts:
        out.append((at[k][0], at[k + len(p) - 1][1], sum(matched[k:k + len(p)]) / len(p)))
        k += len(p)
    return out


def chunk_cuts(chunks, heard, seconds):
    """Where to cut a whole soundtrack so each part holds one chunk. The parts cover all of it, from 0 to `seconds`.
    The words are matched in order, with the fewest changes, so a phrase the script repeats can't be mistaken for an
    earlier or later one. Each cut is at the longest pause between the last matched word of a chunk and the first of the next."""
    heard = join_parts(heard)
    got = []
    for (_, r), (_, a, b) in zip(text.read(" ".join(re.sub(r"\s", "", w) for w, _, _ in heard), strict=False), heard, strict=True):
        ws = text.norm(r)
        got += [(w, a + (b - a) * k / len(ws), a + (b - a) * (k + 1) / len(ws)) for k, w in enumerate(ws)]
    want = [(w, c["n"]) for c in chunks for w in text.norm(c["text"])]
    if not got:
        raise TimingProblem("no words heard")
    n, m = len(want), len(got)
    words, back, row = [g[0] for g in got], [], list(range(m + 1))
    for i in range(1, n + 1):                       # the fewest changes; `back` remembers each step: 0 both, 1 script only, 2 heard only
        w, steps, new = want[i - 1][0], bytearray(m + 1), [i] + [0] * m
        steps[0] = 1
        for j in range(1, m + 1):
            both, script, sound_ = row[j - 1] + (w != words[j - 1]), row[j] + 1, new[j - 1] + 1
            best = min(both, script, sound_)
            new[j], steps[j] = best, 0 if best == both else 1 if best == script else 2
        back.append(steps)
        row = new
    first, last, i, j = {}, {}, n, m
    while i and j:
        step = back[i - 1][j]
        if step == 0:
            if want[i - 1][0] == words[j - 1]:
                first[want[i - 1][1]] = j - 1
                last.setdefault(want[i - 1][1], j - 1)
            i, j = i - 1, j - 1
        elif step == 1:
            i -= 1
        else:
            j -= 1
    cuts = [0.0]
    for a, b in zip(chunks, chunks[1:]):
        if a["n"] not in last or b["n"] not in first:
            raise TimingProblem("a whole chunk couldn't be found")
        k = max(range(last[a["n"]], first[b["n"]]), key=lambda x: got[x + 1][1] - got[x][2])
        cuts.append((got[k][2] + got[k + 1][1]) / 2)
    return cuts + [seconds]


def join_breaths(gaps, y, top, lead=0.0):
    """A breath taken in a pause splits it in two, and the second part could be taken for a pause between the next two
    words. Found on real takes, after "Here's how.": a pause, a breath 24 dB under the speech, 95 ms of quiet, then
    "Body", whose quiet was given to "fat". A gap joins the pause before it when that pause is at least BREATH_PAUSE long
    (a breath is taken after a pause, before the next words; the soft end of a word before a pause must stay a word) and
    the sound between them is short, with no voice in it, as every spoken word has, and no S (an S, a T's closure and then
    the word, as in "Study", must stay a word). `lead` is how long the pause is that `y` starts in, for a chunk cut
    inside a pause. `gaps` are seconds in `y`. Returns (gaps, breaths)."""
    voiced = (sound.level(sound.band(y, 100, 1000)) > top - VOICED) | (sound.level(sound.band(y, 2500, 8000)) > top - VOICED)
    run = round(SHORTEST / sound.HOP)
    out, breaths = [], []
    for a, b in gaps:
        if out and a - out[-1][1] <= BREATH and max(out[-1][1] - out[-1][0], lead if out[-1][0] < sound.HOP else 0) >= BREATH_PAUSE - 1e-6:
            longest = now = 0
            for v in voiced[round(out[-1][1] / sound.HOP):round(a / sound.HOP)]:
                now = now + 1 if v else 0
                longest = max(longest, now)
            if longest < run:
                breaths.append((out[-1][1], a))
                out[-1] = (out[-1][0], b)
                continue
        out.append((a, b))
    return out, breaths


def correct(words, rough, gaps, first, last):
    """Word edges inside one chunk. `gaps` are the real silences; `first` and `last` are where its sound starts and ends."""
    n, joined = len(words), []
    for a, b in gaps:
        if joined and a - joined[-1][1] < BURST and min(b - a, joined[-1][1] - joined[-1][0]) > GAP - 1e-6:
            joined[-1] = (joined[-1][0], b)
        else:
            joined.append((a, b))
    after = {}                                      # the real gap after each word, if there is one
    for a, b in sorted((g for g in joined if g[0] > first and g[1] < last and g[1] - g[0] > GAP_MARK - 1e-6), key=lambda g: g[0] - g[1]):
        best = None
        for i in range(n - 1):
            mark = bool(re.search(r"[.,:;?!][\"')]*$", words[i]))
            lo, hi = sorted((rough[i][1], rough[i + 1][0]))
            away = max(0.0, a - hi, lo - b)
            in_order = all(g[1] <= a if j < i else g[0] >= b for j, g in after.items())
            if i not in after and in_order and away <= (NEAR_MARK if mark else NEAR) and (b - a > GAP - 1e-6 or (mark and away < 0.02)):
                best = min(best or (9, 0), (away - NEAR * mark, i))      # a pause belongs to a nearby mark first
        if best:
            after[best[1]] = (a, b)
        elif b - a >= LONG_GAP:
            raise TimingProblem("a long pause that isn't between two words")
    cuts = [(first, first)] + [after.get(i) or (rough[i + 1][0] + EARLY,) * 2 for i in range(n - 1)] + [(last, last)]
    real = [0] + [i + 1 for i in sorted(after)] + [n]
    for a, b in zip(real, real[1:]):                # between two real edges, keep the estimates in order and inside
        lo, hi = cuts[a][1], cuts[b][0]
        if hi - lo < SHORTEST * (b - a):
            raise TimingProblem("words don't fit between two real pauses")
        for i in range(a + 1, b):
            before = cuts[i - 1][1] if i - 1 > a else lo
            t = min(max(cuts[i][0], before + SHORTEST), hi - SHORTEST * (b - i))
            cuts[i] = (t, t)
    for i in range(1, n):
        if re.search(r"[.,:;?!][\"')]*$", words[i - 1]):
            continue
        if i - 1 in after:                          # a word after a real pause: how much sound changed hands. Whisper often
            a, b = after[i - 1]                     # starts a word in the pause before it, so only sound counts, not silence
            moved = max(rough[i][0] - b, a - rough[i][0])
        else:
            moved = abs(cuts[i][1] - rough[i][0] - EARLY)
        if moved > (MOVE_SOUND if i - 1 in after else MOVE):
            raise TimingProblem(PAUSE_MOVED)
    return [(cuts[i][1], cuts[i + 1][0]) for i in range(n)]


def pause_at(y, t, top):
    """How long the quiet is that `t` seconds lies in (silences()' rule, against the whole sound), or 0 in sound. Looks
    BREATH seconds each way, which is longer than a pause needs to be to hold a breath."""
    w = max(0.0, t - BREATH)
    q = sound.level(sound.band(y[int(w * sound.SR):int((t + BREATH) * sound.SR)], 100, 7000)) < top - 30
    k = round((t - w) / sound.HOP)
    if not k < len(q) or not q[k]:
        return 0.0
    a, b = k, k
    while a > 0 and q[a - 1]:
        a -= 1
    while b < len(q) - 1 and q[b + 1]:
        b += 1
    return (b + 1 - a) * sound.HOP


def runs(loud):
    """[(first frame, end frame)] of each run of True."""
    d = np.diff(np.concatenate([[0], np.asarray(loud, dtype=int), [0]]))
    return list(zip(np.flatnonzero(d == 1).tolist(), np.flatnonzero(d == -1).tolist()))


def soft_frames(y, top):
    """Each 5 ms frame that is soft: over the speech line or not, it is more than SOFT dB under the loud speech, with no
    voice and no hiss within VOICED dB. Breath tails are soft; every spoken word has a louder, voiced or hissed part."""
    quiet = lambda lo, hi, db: sound.level(sound.band(y, lo, hi)) < top - db
    return quiet(100, 7000, SOFT) & quiet(100, 1000, VOICED) & quiet(2500, 8000, VOICED)


def speech_edges(y, top, after=0.0):
    """Where a chunk's sound starts and ends: check()'s 35 dB line, so a breath can't stretch a word into a pause, but
    not a mouth click in the pause the chunk was cut in. Found on real takes: a 20 ms click 37 dB under the speech, in
    the pause before "Forcing" and before "Most", made the word start there, 0.21 and 0.17 s before the voice. Only
    sound from `after` seconds (a breath's end) counts, and a run of nothing but soft sound (a breath's tail, 27 to 35
    dB under the speech) at either end isn't the chunk's sound. The quiet after a click is measured to the next sound
    that isn't soft, as speech_mask() hears it (voice team, 2026-12-21: on a real Short a click came with a soft breath
    close after it, so the click stayed, the scene's first word started there, well before the voice, and the scene
    check stopped the narration)."""
    soft = soft_frames(y, top)
    rs = [r for r in runs(sound.level(sound.band(y, 100, 7000)) > top - SPEECH) if r[0] * sound.HOP >= after - 1e-9]
    short, quiet = round(CLICK / sound.HOP), round(GAP / sound.HOP)
    click = lambda r, gap: r[1] - r[0] <= short and gap >= quiet
    hard = lambda r: not soft[r[0]:r[1]].all()
    nxt = lambda: next((r[0] for r in rs[1:] if hard(r)), rs[1][0])
    prv = lambda: next((r[1] for r in reversed(rs[:-1]) if hard(r)), rs[-2][1])
    while len(rs) > 1 and (not hard(rs[0]) or click(rs[0], nxt() - rs[0][1])):
        rs.pop(0)
    while len(rs) > 1 and (not hard(rs[-1]) or click(rs[-1], rs[-1][0] - prv())):
        rs.pop()
    if not rs:
        raise TimingProblem("a chunk with no sound")
    return rs[0][0] * sound.HOP, rs[-1][1] * sound.HOP


def chunk_times(chunk, heard, y, start, stop):
    """Times for one chunk's words in the finished sound, where the chunk lies between `start` and `stop` seconds.
    Returns (times, rough times)."""
    at = math.floor(start / sound.HOP + 1e-6) * sound.HOP              # on check()'s 5 ms frames, so both see the same sound
    piece = y[round(at * sound.SR):int(stop * sound.SR)]
    top = sound.loudest(y)
    on, off = speech_edges(piece, top)
    rough = align(chunk["said"], [w for w in heard if start - 0.1 <= (w[1] + w[2]) / 2 <= stop + 0.1])
    weak = [r[2] < 0.5 for r in rough]
    if any(a and b for a, b in zip(weak, weak[1:])) or sum(weak) > max(1, 0.1 * len(weak)):
        raise TimingProblem("too many words couldn't be found in the sound")
    gaps, breaths = join_breaths(sound.silences(piece), piece, top, pause_at(y, at, top))
    # A breath in the pause the chunk was cut in isn't its first or last sound. At the start, the speech line still
    # decides where the words start after the breath (a soft H is under the pause rule, 30 dB, but is sound for the scene
    # check, 35 dB), and a lone click is left to speech_edges(). A breath can come in pieces, each shorter than a click.
    after = 0.0
    for a, b in gaps:
        inside = [(s, e) for s, e in breaths if a <= s and e <= b]
        if inside and a < sound.HOP and inside[-1][1] - inside[0][0] > CLICK:
            after = inside[-1][1]
        if inside and b > len(piece) / sound.SR - sound.HOP:
            off = min(off, a)
    if after:
        on = speech_edges(piece, top, after)[0]
    out = correct(chunk["words"], rough, [(a + at, b + at) for a, b in gaps], at + on, at + off)
    for (a, b), r in zip(out, chunk["said"]):
        if not SHORTEST * 0.99 <= b - a <= LONGEST * max(1, len(r.split())):
            raise TimingProblem("a word is too short or too long")
    return out, rough


def speech_mask(y):
    """Which 5 ms steps of the sound are speech, as word times see it: a breath's soft tail, a breath in a pause and a click
    in a pause are quiet."""
    db = sound.level(sound.band(y, 100, 7000))
    top = sound.loudest(y)
    loud = (db > top - SPEECH) & ~soft_frames(y, top)
    pauses, breaths = join_breaths(sound.silences(y), y, top)
    for a, b in pauses:
        if any(a <= s and e <= b for s, e in breaths):
            loud[round(a / sound.HOP):round(b / sound.HOP)] = False
    short, quiet = round(CLICK / sound.HOP), round(GAP / sound.HOP)
    rs = runs(loud)
    for (_, z0), (a, b), (z1, _) in zip(rs, rs[1:], rs[2:]):
        if b - a <= short and a - z0 >= quiet and z1 - b >= quiet:
            loud[a:b] = False
    return loud


def scene_sound(timing, y, loud=None):
    """For each scene: its times and the four things the check needs (voice team, 2026-12-10: real run 6 stopped on "a
    scene doesn't start and end with its sound" with nothing saved to show which). quiet_before and quiet_after: 10 to
    100 ms outside the scene is quiet, or the neighbour touches it; sound_at_start: speech in its first 200 ms;
    sound_at_end: speech in its last 100 ms."""
    loud = speech_mask(y) if loud is None else loud
    scenes, out = timing["scenes"], []
    for i, t in enumerate(scenes):
        a, b = round(t["start"] / sound.HOP), round(t["end"] / sound.HOP)
        joined_before = bool(i and t["start"] - scenes[i - 1]["end"] < TOUCH)
        joined_after = bool(i < len(scenes) - 1 and scenes[i + 1]["start"] - t["end"] < TOUCH)
        row = {"scene": t["id"], "start": t["start"], "end": t["end"],
               "quiet_before": joined_before or not loud[max(0, a - 20):max(0, a - 2)].any(),
               "quiet_after": joined_after or not loud[b + 2:b + 20].any(),
               "sound_at_start": bool(loud[a:a + 40].any()), "sound_at_end": bool(loud[max(0, b - 20):b + 1].any())}
        row["ok"] = all(row[k] for k in ("quiet_before", "quiet_after", "sound_at_start", "sound_at_end"))
        out.append(row)
    return out


def check(script, timing, samples, y=None):
    """Proves timing.json against the script, the WAV's length and (when given) its sound. Returns a list of problems."""
    bad, last = [], 0.0
    frames = round(timing["duration"] * 60)
    if timing["fps"] != 60 or abs(timing["duration"] * 60 - frames) > 1e-6 or samples != frames * sound.FRAME:
        bad.append("length isn't a whole number of frames, or the WAV's length is different")
    if [s["id"] for s in timing["scenes"]] != [s["id"] for s in script["scenes"]]:
        return bad + ["scene IDs differ"]
    for s, t in zip(script["scenes"], timing["scenes"]):
        ws = t["words"]
        if [w["w"] for w in ws] != s["text"].split():
            bad.append("the words don't rebuild the script")
            continue
        if t["start"] != ws[0]["start"] or t["end"] != ws[-1]["end"]:
            bad.append("scene times don't match their words")
        for w in ws:
            if not last <= w["start"] < w["end"] <= timing["duration"]:
                bad.append("word times out of order, overlapping or outside the sound")
            last = w["end"]
    if y is not None and not bad:
        # A Short is one take, so two scenes can follow each other with no pause. Only where they touch (less than TOUCH
        # apart) is no quiet needed between them. Everywhere else, a scene must start and end in quiet, and 200 ms at the
        # start lets a soft first sound, like the F of "Forcing" in an approved take, stay quiet that long.
        if not all(r["ok"] for r in scene_sound(timing, y)):
            bad.append(SCENE_SOUND)
    return sorted(set(bad))
