"""Flat space voice: script in, finished narration and word times out, or a clear stop. Never another voice.

  python python/flat_voice.py --script script.json --work <private dir> --out narration.wav --timing timing.json
  add --text-only to check just the words: nothing is sent or paid for
  python python/flat_voice.py --hear final.mp4 --script script.json --report hear.json [--narration narration.wav]
                              checks a finished video's words, and that the checked narration is exactly what's in it (no keys)
  python python/flat_voice.py --smoke --work <private dir>
                              28 words of an approved opening, run like a Short, for at most 5 US cents. Prints numbers only
  python python/flat_voice.py --whisper                     downloads the pinned Whisper model, with no keys

The voice is Gemini 3.8 Flash TTS's Algenib, through the paid API (flat_voice_gemini.py), exactly as approved by ear on
2026-12-07. Only the voice step gets GEMINI_TTS_API_KEY. A Short is one take of the whole script. A long video is voiced in
takes of whole scenes, about 120 to 200 words each, that must fit together. Each text gets 3 takes (Shorts) or 2 (long
videos) a round, for at most 2 rounds. Every take must pass every check, and the passing take closest to the approved
takes' pace and pitch movement is used. Takes are kept in memory only. The log has numbers, checks and costs, never words.
<work>/text_report.json and .txt tell a script writer exactly what to change and how. <work>/voice.json has the numbers.

Exit codes: 2 words or names, 3 no good takes, 4 cost cap, 5 Gemini or its key, 6 the finished narration or video failed,
7 (only with --swap) the same script word was misheard again and again: stuck.json names it, 1 anything else.
"""
import argparse
import hashlib
import json
import math
import os
import re
import signal
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

import flat_voice_gemini as gemini
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing
from flat_voice_gemini import Stop

CONFIG = Path(__file__).resolve().with_name("flat_voice_config.json")
# The same files and revision as before. The model moved from mobiuslabsgmbh to dropbox-dash; its files are unchanged.
WHISPER, WHISPER_REV = "dropbox-dash/faster-whisper-large-v3-turbo", "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf"
# The second listener: a separately trained, English-only model for the same program. Only heard_twice() uses it.
SECOND, SECOND_REV = "Systran/faster-whisper-medium.en", "a29b04bd15381511a9af671baec01072039215e3"
# A Short gets up to 12 takes, 3 a round (voice team, 2026-12-10, after real run 6 had 1 good take in 18); the run's cost cap
# still holds, because every request is checked at its worst case first (gemini.Budget). The smoke test keeps 2 rounds.
TAKES, ROUNDS = {"short": 3, "long": 2, "smoke": 3}, {"short": 4, "long": 2, "smoke": 2}
END_DB, FADE = -40.0, 0.03                         # a take's final 20 ms against its peak; the fade on each chosen take's end, in seconds
SPEED = (185, 235)                                # words a minute while speaking, as written in the script
PITCH_MAX, OPENING = 3.0, 4                       # semitones from the nearest approved take; script words heard exactly at each end
QUIET_START, QUIET_END = 0.5, 0.6                 # the most sound (seconds) before the first heard word and after the last one
CLIP_2MS, CLIP_BOTH, CLIP_10MS = 22, 24, 20       # a take starts clipped if its first 2 ms are within 22 dB of its loud speech,
                                                  # or within 24 dB while its first 10 ms are within 20 (all in the speech band).
                                                  # Gemini often starts at sample 0, but softly: 35 real takes' first 2 ms were
                                                  # 24.5 dB or more under (the 13 with a loud first 10 ms, 25.5 or more). 1,780
                                                  # cuts into their speech: 95% caught, and every cut into an S
CUT_SHARE = 0.95                                  # a take that used this much of its max_output_tokens was cut off by it.
                                                  # The real API stopped at 193 of 200; normal Short takes use 825 to 900 of 1,535
LONG_WORD = 0.8                                   # seconds for each spoken word, the most the first or last heard word may last
JOIN_ST, JOIN_WPM, JOIN_DB = 3.0, 20, 2.0         # the most two neighbouring takes of a long video may differ
UNIT = (120, 200)                                 # the words in one take of a long video, in whole scenes
PAUSE_MIN, HISS_MIN = 0.04, -27.0                 # seconds of real silence; dB of a first F, S, SH or TH against its vowel
SHARP_MIN, TEMPO = 0.90, (0.90, 1.10)
LEAD, TAIL, GAP = 0.12, 0.30, 0.55
REBUILDS = 3                                      # times the finished narration may be put together with other good takes, in
                                                  # each round: a new round starts its own count (owner, 2026-12-21), so a good
                                                  # take a later round makes is always tried. At most ROUNDS x REBUILDS in a job.
                                                  # A round that used its builds re-buys every text that had a take dropped, on
                                                  # purpose, even one with good takes left: so the count never resets without a
                                                  # paid round (review 24)
# The sentences of the opening the owner approved by ear (K and L), with an approved name. A 10-word line didn't work: short
# lines run at 248 to 300 words a minute, so a good take failed the pace range, which was measured on a whole script. Since
# 2026-12-08 the line is the one the owner chose the respelled voice on (take C): the name is word 9, after a verb, not after
# "On" or "on", where it was misheard in 8 of 9 takes ("Onto zepatide").
SMOKE = ("Where does lost fat go when you take tirzepatide? Most of that fat's mass leaves as a gas you breathe out. Here's how. "
         "Body fat is stored fuel.")
HISS = re.compile(r"(?!(?:the|this|that|these|those|they|them|their|there|then|than|though|thus|sure|sugar)\b)(?:f|th|sh|s(?=[aeiouy]|t))")


class WrongChunks(Exception):
    """Takes whose words are wrong in the finished sound: {take name: problems}."""
    def __init__(self, takes):
        super().__init__(f"{len(takes)} takes are wrong in the finished sound")
        self.takes = takes


class PauseMoved(WrongChunks):
    """The finished narration's word times failed only on timing.PAUSE_MOVED: its takes are dropped and the other good takes
    are tried, and when none is left the next round is made, as for a wrong chunk, within ROUNDS, TAKES and the job's cap
    (owner, 2026-12-21: real Shorts stopped on a pause moving a word a little over MOVE_SOUND, which stays as it is). When
    the rounds, the rebuilds or the cap run out after one, the job stops as it did before, with this reason. The same for
    timing.SCENE_SOUND (2026-12-25: real Shorts stopped on it with paid takes that had passed still untried), but only
    for a narration that is one take. Until 2026-12-26 it never bought a new take, and three Shorts stopped with 3 to 6 of
    their 12 takes made. The checks themselves are unchanged: the next take must pass every one of them."""
    def __init__(self, path, why=timing.PAUSE_MOVED):
        super().__init__({f: [why] for f in path})
        self.why = why


class StuckWord(Stop):
    """The same script word was misheard in several takes, so new takes of the same words would only cost more. The script's
    writer gets the word (stuck.json), and the voice may start once more, with what is left of the job's cap."""
    def __init__(self, words, spent):
        super().__init__(7, f"{len(words)} script words were each misheard in {STUCK_TAKES} or more takes, so the script needs another word there")
        self.words, self.spent = words, spent


# --swap: whether a stuck word may end the job, after this many rounds, once this many takes misheard it, for this many words
SWAP, STUCK_ROUNDS, STUCK_TAKES, STUCK_MOST = {"script": None}, 2, 2, 3
SMALL = text.SMALL
ADVICE = "Not personal advice, so ask your prescriber."     # src/flat/settings.ts ADVICE: the script must say it word for word
LOG = None


def say(*a):
    print("voice:", *a, file=LOG or sys.stdout, flush=True)


def hide_other_output():
    """From here on, only say() can reach the log. Everything else goes nowhere: warnings and errors from any package, and
    Python's own tracebacks. They could hold a request, a reply or a private path."""
    global LOG
    sys.stdout.flush()
    LOG = os.fdopen(os.dup(1), "w", encoding="utf-8")
    nowhere = os.open(os.devnull, os.O_WRONLY)
    os.dup2(nowhere, 1)
    os.dup2(nowhere, 2)


def end_on_signals():
    """A cancelled job still runs its clean-up. Only the first signal counts: GitHub sends a second one 7.5 s later."""
    seen = []

    def end(*_):
        if not seen:
            seen.append(1)
            sys.exit(1)
    for name in ("SIGTERM", "SIGINT"):
        signal.signal(getattr(signal, name), end)


def load_config(kind="short"):
    """The approved takes' numbers (never their audio), and whether max_output_tokens is sent. The smoke line is a script's
    opening, so it's measured against the same takes' own opening."""
    try:
        d = json.loads(CONFIG.read_text(encoding="utf-8"))
        refs = [{k: float(r[k]) for k in ("wpm", "median_hz", "movement_st")} for r in d["smoke_references" if kind == "smoke" else "references"]]
        limit = d["max_output_tokens"]
    except (OSError, ValueError, KeyError, TypeError):
        raise Stop(1, "flat_voice_config.json is missing or damaged") from None
    if not refs or limit not in (True, False) or not all(150 < r["wpm"] < 260 and 70 < r["median_hz"] < 300 and 0 < r["movement_st"] < 20 for r in refs):
        raise Stop(1, "flat_voice_config.json is missing or damaged")
    return refs, limit


# ---------------------------------------------------------------- one take

def second_path(download=False):
    """The second listener's folder. Only --whisper downloads it, in a step with no keys, never the step that pays for a voice."""
    from huggingface_hub import snapshot_download
    return snapshot_download(SECOND, revision=SECOND_REV, local_files_only=not download)


def whisper_path():
    path = os.environ.get("FLAT_VOICE_WHISPER")
    if not path:
        from huggingface_hub import snapshot_download
        path = snapshot_download(WHISPER, revision=WHISPER_REV)
    return path


class Ears:
    """Whisper on the processor, with one guess per word (greedy), like the tested prototype."""

    def __init__(self, path=None):
        from faster_whisper import WhisperModel
        self.model, self.other = WhisperModel(path or whisper_path(), device="cpu", compute_type="int8", cpu_threads=4), None

    def second(self):
        """The second listener. Loaded the first time it is needed, which is seldom. One that can't be loaded isn't tried again."""
        if self.other is None:
            try:
                self.other = Ears(second_path())
            except Exception as e:                  # its own text could hold a path
                self.other = type(e).__name__
        if isinstance(self.other, str):
            raise RuntimeError(self.other)
        return self.other

    def hear(self, y16):
        segs, _ = self.model.transcribe(y16, language="en", beam_size=1, condition_on_previous_text=False, word_timestamps=True, vad_filter=False)
        segs = list(segs)
        return " ".join(s.text.strip() for s in segs), [(w.word, float(w.start), float(w.end)) for s in segs for w in s.words or []]


def sound_marks(chunk, at, y):
    """Real pauses and clear first consonants, measured from the sound. Returns (problems, warnings)."""
    bad, warn, gaps = [], [], sound.silences(y)
    for i in range(len(at)):
        w, before = chunk["words"][i], chunk["words"][i - 1] if i else ""
        ends = bool(re.search(r"[.?!][\"')]*$", before))
        if i and re.search(r"[.,:;?!][\"')]*$", before):
            p = sound.pause(y, at[i - 1][:2], at[i][:2], gaps)
            if p < PAUSE_MIN:
                must = ends or (before.rstrip("\"')").endswith(",") and text.letters(w) == "so")
                (bad if must else warn).append(f"no real pause at word {i} ({1000 * p:.0f} ms)")
        if (not i or ends) and HISS.match(text.letters(w)):
            near = [g for g in gaps if g[0] < at[i][0] + .25 and g[1] > at[i][0] - .45 and g[1] - g[0] >= .08]
            start = sound.edges(y)[0] if not i else max(near, key=lambda g: g[1] - g[0])[1] if near else at[i][0]
            ms, db = sound.consonant(y, max(0.0, start - 0.05))
            if db < HISS_MIN:
                bad.append(f"weak first consonant at word {i} ({db:.0f} dB, {ms} ms)")
    return bad, warn


# Every word difference a check finds: the expected and heard words and the scene each one is in, never audio. Written to
# the job's work folder as word_diffs.json, which the producer keeps in the piece's private record, so a stop names the
# exact words. A tolerated difference is recorded too, under "tolerated".
WORD_DIFFS, WORD_FILE, CHUNK_SCENE, CHUNK_WORDS, HOOK = [], None, {}, {}, {"words": 0}
# Every paid take's WAV, as Gemini sent it, in the job's work folder (voice team, 2026-12-10). The producer keeps them in the
# private store for 14 days so the owner can hear what failed; the log never holds them.
TAKES_DIR = {"path": None}


def know_chunks(script, chunks):
    """Which scene each chunk is from, how many words it has, and how many words the hook's first sentence has."""
    CHUNK_SCENE.update({c["n"]: script["scenes"][c["scene"]]["id"] for c in chunks})
    CHUNK_WORDS.update({c["n"]: len(text.norm(c["text"])) for c in chunks})
    first = next((k for k, r in enumerate(chunks[0]["said"]) if re.search(r"[.?!][\"')]*$", r)), len(chunks[0]["said"]) - 1) if chunks else -1
    HOOK["words"] = len(text.norm(" ".join(chunks[0]["said"][:first + 1]))) if chunks else 0


def numbers(chunk):
    return chunk.get("chunks", [chunk.get("n")])


def scene_at(chunk, i):
    """The scene id of the chunk's i-th word."""
    for n in numbers(chunk):
        if i < CHUNK_WORDS.get(n, 0):
            return CHUNK_SCENE.get(n, "?")
        i -= CHUNK_WORDS.get(n, 0)
    return CHUNK_SCENE.get(numbers(chunk)[-1], "?")


def note_words(chunk, heard, key="differences", only=None):
    """Records the places that differ (or only `only`, from text.places) under `key`: differences, tolerated, or names_reheard."""
    found = [{"scene": scene_at(chunk, i), "expected": " ".join(e), "heard": " ".join(h)} for i, e, h in (text.places(chunk["text"], heard) if only is None else only)]
    WORD_DIFFS.append({"scenes": sorted({CHUNK_SCENE.get(n, "?") for n in numbers(chunk)}), key: found})
    if WORD_FILE:
        WORD_FILE.write_text(json.dumps(WORD_DIFFS, indent=1), encoding="utf-8")


def note_letters(chunk, accepted):
    """Each letter term accepted on re-hearing (letters_reheard()): the term, how the chunk was heard again and how the
    whole take heard it (letters_reheard() accepts only a term the whole take heard exactly). Private word record only."""
    found = [{"scene": scene_at(chunk, i), "expected": " ".join(e), "heard": " ".join(h), "whole_take_heard": " ".join(e)} for i, e, h in accepted]
    WORD_DIFFS.append({"scenes": sorted({CHUNK_SCENE.get(n, "?") for n in numbers(chunk)}), "letters_reheard": found})
    if WORD_FILE:
        WORD_FILE.write_text(json.dumps(WORD_DIFFS, indent=1), encoding="utf-8")


def note_timing(problems, scenes):
    """The finished narration's timing check failed: its problems, and each scene's times and sound edges (timing.scene_sound),
    with the chunks it holds. Numbers only."""
    chunks = {}
    for n, sid in CHUNK_SCENE.items():
        chunks.setdefault(sid, []).append(n)
    WORD_DIFFS.append({"timing_check": list(problems), "scenes": [{**r, "chunks": sorted(chunks.get(r["scene"], []))} for r in scenes]})
    if WORD_FILE:
        WORD_FILE.write_text(json.dumps(WORD_DIFFS, indent=1), encoding="utf-8")


def note_take(name, used, most, r):
    """Each take's output tokens against its max_output_tokens, its pace and its problem codes (never words): the record
    shows whether a cut-off ending came from the limit (voice team, 2026-12-09)."""
    WORD_DIFFS.append({"take": name, "tokens": used, "max_tokens": most, "wpm": round(r.get("wpm", 0)), "ok": bool(r["ok"]), "problems": list(r["problems"])})
    if WORD_FILE:
        WORD_FILE.write_text(json.dumps(WORD_DIFFS, indent=1), encoding="utf-8")


def note_finish(names, problems, settled=False):
    """A finished sound was refused, or its differences were settled (only_alone()): its takes and codes (never words). The entries since the last take or finish
    entry are what that listen heard, so the record never lays them on the next take (2026-12-28: 5 good takes of a Short were
    dropped this way, and the record showed them as passing)."""
    WORD_DIFFS.append({"finished": " and ".join(names), "problems": list(problems), **({"settled": True} if settled else {})})
    if WORD_FILE:
        WORD_FILE.write_text(json.dumps(WORD_DIFFS, indent=1), encoding="utf-8")


def plain_words(line):
    return re.findall(r"[a-z0-9]+", line.lower().replace("'", "").replace("\u2019", ""))


def stuck_words(script, kept=None):
    """The script words that were misheard in STUCK_TAKES or more refused takes, on the word record alone, most often first:
    [{scene, word, heard, takes}]. A difference that was settled isn't one, and neither is a small word, a word that isn't
    written that way in the scene, a word of the fixed advice line (ADVICE), a word of a warning or another safety scene (care), or a place that holds anything text.swappable() keeps as it is.
    `kept`, a dict, gets how many words were misheard as often and are kept, under the rule that keeps them (never a word)."""
    seen, held, now, safety, lines = {}, {}, [], {s["id"] for s in script["scenes"] if s.get("care", "none") != "none"}, {s["id"]: s["text"] for s in script["scenes"] if s.get("care", "none") == "none"}
    for d in WORD_DIFFS:
        if "take" not in d and "finished" not in d:
            now += d.get("differences", [])
            continue
        if not d.get("settled") and not d.get("ok"):
            for x in now:
                words, line = x["expected"].split(), lines.get(x["scene"], "")
                fixed = plain_words(ADVICE) if ADVICE in line else []
                why = text.why_kept(line, words)
                for w in {w for w in words if w not in SMALL} if kept is not None else ():
                    rule = "a safety scene" if x["scene"] in safety else "the fixed advice line" if w in fixed else why or ("" if w in plain_words(line) else "a word that isn't written that way in its scene")
                    held.setdefault((x["scene"], w), {}).setdefault(rule, set()).add(d.get("take") or d["finished"])
                if why:
                    continue
                for w in {w for w in words if w not in SMALL and w in plain_words(line) and w not in fixed}:
                    at = seen.setdefault((x["scene"], w), {"heard": {}, "takes": set()})
                    at["takes"].add(d.get("take") or d["finished"])
                    at["heard"][x["heard"]] = at["heard"].get(x["heard"], 0) + 1
        now = []
    for at, whys in held.items():
        if len(seen.get(at, {"takes": ()})["takes"]) < STUCK_TAKES <= len(set().union(*whys.values())):
            why = max(sorted(k for k in whys if k), key=lambda k: len(whys[k]))
            kept[why] = kept.get(why, 0) + 1
    often = sorted(((k, v) for k, v in seen.items() if len(v["takes"]) >= STUCK_TAKES), key=lambda x: -len(x[1]["takes"]))
    return [{"scene": scene, "word": w, "heard": sorted(v["heard"], key=lambda h: -v["heard"][h])[:3], "takes": len(v["takes"])} for (scene, w), v in often[:STUCK_MOST]]


def letters_reheard(chunk, places, whole):
    """The re-hearing's differences that are only a spelled-out letter term heard differently, when the whole take heard
    that term exactly (owner, 2026-12-21: real Shorts stopped when a chunk of the finished sound, heard on its own, wrote a
    letter term as another word, though the whole take heard it right). `whole` is (the take's text, what Whisper heard for
    the whole take, the take's text before this chunk). A place counts only when every expected word is a letter inside
    one spelled-out term of the chunk, the heard side has as many letters and nothing else, and the whole take's own word
    check (text.places) found no difference touching that same occurrence of the term (review 22: counting letters could
    match "her" for E R or "act" for C T elsewhere). Ordinary words, a dropped or added word and a term the whole take
    misheard still count. Returns (accepted, rest).
    This leans on text.places() being strict: it lets a term written as one word ("FDA" for "F D A") through and nothing
    else, so a place it doesn't report is a term heard exactly (pinned by the letter-term tests)."""
    if not whole:
        return [], places
    read = lambda t: text.canon([text.SAME.get(w, w) for w in text.norm(t)])
    said, before = read(chunk["text"]), len(read(whole[2]))
    if read(whole[0])[before:before + len(said)] != said:      # the chunk must sit exactly there in its take's words
        return [], places
    spelled = set()                                 # each script word read out letter by letter ("G L P one"): its letters
    for r in chunk["said"]:
        run = re.match(r"(?:[A-Z] )+[A-Z](?![A-Za-z])", r)
        if run:
            spelled.add(tuple(run.group(0).lower().split()))
    terms = sorted({(i, i + len(t)) for t in spelled for i in range(len(said)) if tuple(said[i:i + len(t)]) == t})
    take_places = text.places(whole[0], whole[1])
    touches = lambda a, b: any(a + before <= i + len(e) and i <= b + before for i, e, _ in take_places)
    ok, rest = [], []
    for x in places:
        at, e, h = x
        term = next(((a, b) for a, b in terms if a <= at and at + len(e) <= b), None)
        if term and e and all(w.isalpha() for w in h) and len("".join(h)) == len(e) and not touches(*term):
            ok.append(x)
        else:
            rest.append(x)
    return ok, rest


def word_problems(chunk, heard, names_heard=False, whole=None):
    """The same strict check for every take, and for every chunk of the finished sound. One word heard with another common
    ending is tolerated when everything else matches exactly (text.tolerated(); voice team, 2026-12-10).
    `names_heard`: this is the same audio heard again, and its whole take already heard every approved name right, so an
    approved name heard differently this time doesn't count. Every other word and number stays strict (voice team,
    2026-12-09, after real run 5's S13 failed a passed take on a re-heard name)."""
    bad, match = text.compare(chunk["text"], heard)
    places = text.places(chunk["text"], heard)
    if names_heard:
        names = [x for x in places if text.is_name(x[1])]
        places = [x for x in places if not text.is_name(x[1])]
        if names:
            note_words(chunk, heard, "names_reheard", names)
            bad = [b for b in bad if not b.startswith("medicine name") and not (b.startswith("words ") and not places)]
        letters, places = letters_reheard(chunk, places, whole)
        if letters:
            note_letters(chunk, letters)
            bad = [b for b in bad if not (b.startswith("words ") and not places)]
    n = len(places)
    if n == 1 and len(places) == text.changes(chunk["text"], heard) and text.tolerated(chunk["text"], heard, HOOK["words"] if numbers(chunk)[0] == 0 else 0):
        note_words(chunk, heard, "tolerated")
        return [b for b in bad if not b.startswith("words ")], match      # the one tolerated word is the only difference
    if n:
        note_words(chunk, heard, "differences", places)
    return bad + ([f"words differ in {n} places"] if n else []), match


def ends_problems(said, heard):
    """The first and last OPENING script words must be the first and last words heard, exactly. So nothing extra was said
    before or after the script (such as instructions read aloud), and the opening isn't garbled. Both sides read the fixed
    British spellings as places() does (voice team, 2026-12-21: a real Short opened with one, Whisper wrote the other
    spelling, and every take failed here while the word check found no difference)."""
    same = lambda ws: [text.SAME.get(w, w) for w in ws]
    whole = text.canon(same(text.norm(" ".join(said))))
    got = "".join(text.as_said(whole, text.canon(text.fix_name_words(same(text.norm(text.heard_text(heard))))), text.number_ands(" ".join(said))))
    # "a hundred" is read as "one hundred", so an opening that ends on its "a" takes the "hundred" with it
    split = len(said) > OPENING and said[OPENING - 1].lower() == "a" and re.match(r"(hundred|thousand|million)\b", said[OPENING].lower())
    first, last = ("".join(text.canon(same(text.norm(" ".join(part))))) for part in (said[:OPENING + bool(split)], said[-OPENING:]))
    bad = []
    if not got.startswith(first):
        bad.append("something was heard before the script's first word" if first in got else f"the first {OPENING} words aren't heard exactly")
    if not got.endswith(last):
        bad.append("something was heard after the script's last word" if last in got else f"the last {OPENING} words aren't heard exactly")
    return bad


def clipped(y):
    """(starts clipped, its first 2 ms, its first 10 ms): levels against the take's loud speech."""
    first2, first10 = sound.start_level(y), sound.edges(y)[3]
    return first2 > -CLIP_2MS or (first2 > -CLIP_BOTH and first10 > -CLIP_10MS), first2, first10


def cut_off(y, tail):
    """A take still loud in its last 30 ms (`tail`, from sound.edges) is cut off, unless it stops during its last sound's soft
    decay: its final 20 ms under END_DB of its peak (voice team, 2026-12-11: run 7's three flags were complete words, at -40
    to -52 dB). Its last words must still be heard exactly (ends_problems), and finishing fades every chosen take's last 30 ms."""
    return tail > -30 and sound.final_level(y) > END_DB


def check_take(unit, y, ears, refs):
    """Every check on one take. `unit` is the script text it was made from."""
    y16 = sound.to16(y)
    heard, words = ears.hear(y16)
    bad, match = word_problems(unit, heard)
    bad += ends_problems(unit["said"], heard)
    on, off, tail, _ = sound.edges(y)
    if words and words[0][1] - on > QUIET_START:    # sound that Whisper didn't write down: quiet speech, noise, a breath read out
        bad.append(f"{words[0][1] - on:.1f} s of sound before the first word")
    if words and off - words[-1][2] > QUIET_END:
        bad.append(f"{off - words[-1][2]:.1f} s of sound after the last word")
    for where, w in (("first", words[:1]), ("last", words[-1:])):      # Whisper may fold extra sound into the word next to it
        if w and w[0][2] - w[0][1] > LONG_WORD * max(1, len(text.norm(text.heard_text(w[0][0])))):
            bad.append(f"the {where} heard word lasts {w[0][2] - w[0][1]:.1f} s")
    if cut_off(y, tail):
        bad.append(f"cut off at the end ({tail:.0f} dB)")
    cut, first2, first10 = clipped(y)               # a clip starts at full level; Gemini's own starts rise from near silence
    if cut:
        bad.append(f"starts with the sound already on ({first2:.0f} dB in its first 2 ms, {first10:.0f} dB in 10 ms)")
    track = sound.pitch_track(y16)                  # measured once, for both pitch numbers
    hz = sound.pitch(y16, track)
    st = min((12 * math.log2(hz / r["median_hz"]) for r in refs), key=abs) if hz > 0 else 99.0
    if not abs(st) <= PITCH_MAX:
        bad.append(f"pitch {st:+.1f} semitones from the nearest approved take")
    wpm = 60 * unit["count"] / max(.1, off - on)    # numbers and initials are spoken as more words than they're written in
    if not SPEED[0] <= wpm <= SPEED[1]:
        bad.append(f"length: {wpm:.0f} words a minute")
    warn = []
    try:
        more, warn = sound_marks(unit, timing.align(unit["said"], words), y)
        warn += more            # only warnings: these were made for VoxCPM, and the approved takes K and L fail them
    except timing.TimingProblem as e:
        bad.append(str(e))
    return {"unit": unit["n"], "ok": not bad, "problems": bad, "warnings": warn, "hz": round(hz, 1), "wpm": round(wpm, 1),
            "spoken_wpm": round(60 * unit["spoken"] / max(.1, off - on), 1),
            "move": round(sound.movement(y16, track), 2), "lufs": round(sound.lufs(y), 2), "match": round(match, 3), "on": on, "off": off,
            "heard": heard}                         # in memory only, for re-hearing its letter terms (letters_reheard())


def closeness(r, refs):
    """How far a take is from the nearest approved take, on pace and pitch movement. 10 words a minute counts as much as
    half a semitone of movement."""
    return min(abs(r["wpm"] - x["wpm"]) / 10 + abs(r["move"] - x["movement_st"]) / 0.5 for x in refs)


def fits(a, b):
    """Can two takes follow each other in one narration?"""
    return abs(12 * math.log2(a["hz"] / b["hz"])) <= JOIN_ST and abs(a["wpm"] - b["wpm"]) <= JOIN_WPM and abs(a["lufs"] - b["lufs"]) <= JOIN_DB


def choose(res, ns, refs):
    """The chain of good takes closest to the approved takes, with every neighbouring pair fitting together. After a gap
    it starts again from the next text, so one round can fix every gap. Returns (chain or None, pairs that don't fit)."""
    pools = [sorted(f for f, r in res.items() if r["unit"] == n and r["ok"]) for n in ns]
    assert all(pools), "a text has no good take"
    start = lambda pool: {f: (closeness(res[f], refs), [f]) for f in pool}
    best, gaps = start(pools[0]), []
    for i, pool in enumerate(pools[1:], 1):
        nxt = {}
        for f in pool:
            opts = [(c + closeness(res[f], refs), path + [f]) for c, path in best.values() if fits(res[path[-1]], res[f])]
            if opts:
                nxt[f] = min(opts)
        if not nxt:
            gaps.append((ns[i - 1], ns[i]))
            nxt = start(pool)
        best = nxt
    return (None if gaps else min(best.values())[1]), gaps


def review(res, ns, refs):
    """(chain or None, texts with no good take, neighbours that don't fit). Neighbours are checked even while other texts
    are missing, so one round can fix both."""
    missing = [n for n in ns if not any(r["ok"] and r["unit"] == n for r in res.values())]
    if not missing:
        path, gaps = choose(res, ns, refs)
        return path, [], gaps
    gaps, run = [], []
    for n in ns + [None]:
        if n is None or n in missing:
            gaps += choose(res, run, refs)[1] if run else []
            run = []
        else:
            run.append(n)
    return None, missing, gaps


def respellings():
    """{name: how the voice is asked to say it}. Only the text sent to the voice is respelled: the script, every check,
    timing.json and the captions keep the script's own spelling, and Whisper's words are checked against it. Recorded in
    the config with the owner's approval; a damaged entry stops the job before anything is sent."""
    try:
        d = json.loads(CONFIG.read_text(encoding="utf-8"))["voice_respell"]
        ok = isinstance(d, dict) and all(isinstance(k, str) and k in text.KNOWN and isinstance(v, str)
                                         and re.fullmatch(r"[A-Za-z]+(?:-[A-Za-z]+)+", v) for k, v in d.items())
    except (OSError, ValueError, KeyError, TypeError):
        ok = False
    if not ok:
        raise Stop(1, "flat_voice_config.json is missing or damaged")
    return d


def for_voice(line, respell):
    """The text sent to the voice: each respelled name as a whole word, or its plural, in the script's case ("Tirzepatide"
    at a sentence's start becomes "Tur-ZEP-uh-tide", and "tirzepatides" becomes "tur-ZEP-uh-tides")."""
    def put(m, say):
        w = m.group(1)
        return (say.upper() if w.isupper() else say[0].upper() + say[1:] if w[0].isupper() else say) + m.group(2)
    for name, say in respell.items():
        line = re.sub(rf"(?<![A-Za-z])({re.escape(name)})(s?)(?![A-Za-z])", lambda m, say=say: put(m, say), line, flags=re.IGNORECASE)
    return line


def units(script, chunks):
    """What each take reads. A Short is one take. A long video is split into whole scenes of about UNIT words. The text sent
    is the script's own words, as written, but for respelled names (respellings()). Word counts, the pace and the token
    limit always use the script's words."""
    scenes = [re.sub(r"\s+", " ", s["text"]).strip() for s in script["scenes"]]
    respell = respellings()
    groups, now = [], []
    size = lambda ss: sum(len(scenes[i].split()) for i in ss)
    for i in range(len(scenes)):
        if script["kind"] == "long" and size([i]) > UNIT[1]:
            raise Stop(2, f"scene {i + 1} is over {UNIT[1]} words, so it can't be one take")
        if script["kind"] == "long" and now and size(now + [i]) > UNIT[1]:
            groups.append(now)
            now = []
        now.append(i)
        if script["kind"] == "long" and size(now) >= UNIT[0]:
            groups.append(now)
            now = []
    groups += [now] if now else []
    out = []
    for u, ss in enumerate(groups):
        cs = [c for c in chunks if c["scene"] in ss]
        said = [r for c in cs for r in c["said"]]
        spoken = len(" ".join(said).split())
        words = [w for c in cs for w in c["words"]]
        out.append({"n": u, "send": for_voice(" ".join(scenes[i] for i in ss), respell), "chunks": [c["n"] for c in cs], "text": " ".join(c["text"] for c in cs),
                    "words": words, "said": said, "spoken": spoken, "count": max(len(words), spoken)})
    return out


def first_round_fits(us, kind, limit, spent=0.0):
    """Before anything is paid for: can every take of round 1 be made inside the cap, even at its worst? If not, the job
    stops at $0, instead of part of the way through."""
    worst = sum(gemini.worst_case(u["send"], gemini.output_limit(u["count"]) if limit else None) for u in us) * TAKES[kind]
    if worst > gemini.CAPS[kind] - spent:
        raise Stop(4, f"round 1 could cost up to ${worst:.4f}, which is over this job's cap of ${gemini.CAPS[kind] - spent:.2f}. Nothing was sent")
    return worst


def make_takes(us, kind, voice, ears, refs, limit, finish):
    """Up to ROUNDS rounds of TAKES takes for each text. `finish` puts the chosen takes together and checks them. If it
    finds a wrong one, that take is dropped and the other good takes are tried. New ones are only made if those don't fit
    and there's a round left. Each round may put the finished sound together REBUILDS times; when a round uses them up, the
    texts whose takes were dropped get new takes in the next round. Returns (what finish returned, results, chosen takes,
    rounds)."""
    res, sounds, todo, ns = {}, {}, [u["n"] for u in us], [u["n"] for u in us]
    moved = ""                                      # why a take was last dropped for its timing (PauseMoved)

    def moved_stop(why):                            # after a pause move, the job stops with the reason it had before
        say(f"stopping: {why}")
        return Stop(6, f"the finished narration failed: {moved}")
    for rnd in range(1, ROUNDS[kind] + 1):
        for n in todo:
            for k in range(TAKES[kind]):
                name, most = f"t{n:02d}_r{rnd}_{k}", gemini.output_limit(us[n]["count"]) if limit else None
                try:
                    wav, used = voice.take(us[n]["send"], most)
                except Stop as e:                   # the cap stops the next take before it's sent: after a pause move,
                    # A declined extra take cannot invalidate an already checked Short.
                    # Still run review(), final timing and every downstream release gate.
                    if (kind == "short" and not moved and e.code == 4
                            and str(e).startswith("the next request could cost")
                            and any(r["unit"] == n and r["ok"] for r in res.values())):
                        break
                    if moved and e.code == 4 and str(e).startswith("the next request could cost"):      # stop as before
                        raise moved_stop(str(e)) from None
                    raise
                if TAKES_DIR["path"]:
                    TAKES_DIR["path"].mkdir(parents=True, exist_ok=True)
                    (TAKES_DIR["path"] / f"{name}.wav").write_bytes(wav)
                try:
                    y = sound.read_wav(wav)
                except ValueError:
                    y = None
                if most and used is not None and used >= CUT_SHARE * most:      # the limit ended it, whatever Whisper hears
                    res[name] = {"unit": n, "ok": False, "problems": [f"cut off by the output limit ({used} of {most} tokens)"], "warnings": []}
                elif y is None:
                    res[name] = {"unit": n, "ok": False, "problems": ["the sound can't be used"], "warnings": []}
                else:
                    res[name] = check_take(us[n], y, ears, refs)
                note_take(name, used, most, res[name])
                if res[name]["ok"]:
                    sounds[name] = y.astype("float32")
                say(name, "passes" if res[name]["ok"] else "fails: " + "; ".join(res[name]["problems"]),
                    f"| {res[name].get('wpm', 0):.0f} wpm, {res[name].get('move', 0):.2f} st movement | ${voice.budget.spent:.4f} spent")
        path, missing, gaps = review(res, ns, refs)
        say(f"round {rnd}: {sum(x['ok'] for x in res.values())} of {len(res)} takes pass; texts with no good take {missing}; neighbours that don't fit {gaps}")
        builds, dropped = 0, set()                  # this round's own count of builds, and the texts whose takes it dropped
        while path:
            builds += 1
            try:
                return finish(path, res, sounds), res, path, rnd
            except WrongChunks as e:
                moved = e.why if isinstance(e, PauseMoved) else moved
                note_finish(list(e.takes), [p for why in e.takes.values() for p in why])
                for name, why in e.takes.items():
                    res[name].update(ok=False, problems=[f"in the finished sound: {'; '.join(why)}"])
                    dropped.add(res[name]["unit"])
                    say(name, "fails in the finished sound:", "; ".join(why))
                if builds >= REBUILDS:
                    if rnd < ROUNDS[kind]:
                        say(f"round {rnd}: the finished sound was put together {REBUILDS} times, so the next round makes new takes")
                        path, missing, gaps = review(res, ns, refs)
                        missing = sorted(set(missing) | dropped)   # only here: a round that ends by itself buys as before
                        break
                    if moved:
                        raise moved_stop(f"the finished sound was put together {REBUILDS} times") from None
                    raise Stop(6, f"takes were still wrong after the finished sound was put together {REBUILDS} times") from None
            path, missing, gaps = review(res, ns, refs)
        todo = sorted(set(missing) | {n for g in gaps for n in g})
        # only while the money left still pays for a whole round of the new words, which may be a little longer
        if SWAP["script"] and rnd >= STUCK_ROUNDS and (stuck := stuck_words(SWAP["script"])):
            left, more = voice.budget.cap - voice.budget.spent, 6 + 3 * len(stuck)
            if sum(gemini.worst_case(u["send"] + " another" * more, gemini.output_limit(u["count"] + more) if limit else None) for u in us) * TAKES[kind] <= left:
                raise StuckWord(stuck, voice.budget.spent)
            say("a word is misheard again and again, but too little of the cap is left to try another one")
    if moved:
        raise moved_stop(f"no good takes, or none that fit together, for texts {todo} after {ROUNDS[kind]} rounds")
    raise Stop(3, f"no good takes, or none that fit together, for texts {todo} after {ROUNDS[kind]} rounds")


# ---------------------------------------------------------------- the finished narration

def as_used(y, on, off):
    """The part of a take that goes in the narration, with its very short fades."""
    s = y[int(max(0.0, on - .05) * sound.SR):int(min(len(y) / sound.SR, off + .08) * sound.SR)].astype("float64")
    n, m = int(.006 * sound.SR), int(.02 * sound.SR)
    s[:n] *= np.linspace(0, 1, n)
    s[-m:] *= np.linspace(1, 0, m)
    return s


def build(us, path, res, sounds, refs):
    """Joins the chosen takes, sets the pace only if it's outside the approved takes' range, and finishes with Fix A.
    Returns (sound, raw speech, pace change)."""
    segs = [sound.fade_out(as_used(sounds[f], res[f]["on"], res[f]["off"]), FADE) for f in path]
    words = sum(u["count"] for u in us)
    wpm = 60 * words / (sum(map(len, segs)) / sound.SR)
    lo, hi = min(r["wpm"] for r in refs), max(r["wpm"] for r in refs)
    tempo = min(TEMPO[1], max(TEMPO[0], lo / wpm if wpm < lo else hi / wpm if wpm > hi else 1.0))
    parts, at = [np.zeros(int(LEAD * sound.SR))], int(LEAD * sound.SR)
    for i, s in enumerate(segs):
        s = sound.stretch(s, tempo) if tempo != 1.0 else s
        parts += [s, np.zeros(int((GAP if i < len(segs) - 1 else TAIL) * sound.SR))]
        at += len(s) + len(parts[-1])
    whole = 3 * sound.FRAME                         # a multiple of 3 frames (0.05 s) is exact in seconds as well
    y = np.concatenate(parts + [np.zeros(-at % whole)])     # Fix A only: nothing is added, not even room tone
    raw = np.concatenate([x for s in segs for x in (s, np.zeros(int(.2 * sound.SR)))])
    return sound.master(y), raw, tempo


def word_times(script, chunks, cuts, y, heard):
    """timing.json's content: each script word's times, from the finished sound."""
    scenes = [{"id": s["id"], "words": []} for s in script["scenes"]]
    for c, a, b in zip(chunks, cuts, cuts[1:]):
        for w, (s, e) in zip(c["words"], timing.chunk_times(c, heard, y, a, b)[0], strict=True):
            scenes[c["scene"]]["words"].append({"w": w, "start": round(s, 3), "end": round(e, 3)})
    for s in scenes:
        s.update(start=s["words"][0]["start"], end=s["words"][-1]["end"])
    return {"fps": 60, "duration": round(len(y) / sound.SR, 2),
            "scenes": [{k: s[k] for k in ("id", "start", "end", "words")} for s in scenes]}


MIN_PART = 0.1                                    # seconds that a moved cut must leave on each side


def snap_cuts(cuts, y, near=0.4):
    """Moves each cut between two chunks into the middle of the longest real pause near it. Whisper's word times can end a
    word a little early, and a cut inside a word's tail gives the next chunk a scrap of sound and then a pause. Where there's
    no real pause near (under music, say), the cut stays where it was."""
    gaps = [g for g in sound.silences(y) if g[1] - g[0] >= timing.GAP]
    out = [cuts[0]]
    for c, nxt in zip(cuts[1:-1], cuts[2:]):        # a pause's middle must lie between the cut before and the one after,
        mid = lambda g: (g[0] + g[1]) / 2           # with 0.1 s to spare, so two cuts can never share a pause
        near_gaps = [g for g in gaps if abs(mid(g) - c) <= near and out[-1] + MIN_PART < mid(g) < nxt - MIN_PART]
        out.append(mid(max(near_gaps, key=lambda g: g[1] - g[0])) if near_gaps else c)
    return out + [cuts[-1]]


def chunk_problems(chunks, y, words, ears, names_heard=False, whole=None, heard_as=None):
    """Each chunk of the finished sound on its own, with a take's strict word check. The sound is cut at the longest pause
    between chunks, and the parts cover all of it. `whole`: {chunk number: (its take's text, what the whole take heard)}, for
    letters_reheard(). `heard_as`: a dict that gets what each chunk was heard as, in memory only. Returns
    ({chunk number: problems}, cuts)."""
    cuts = snap_cuts(timing.chunk_cuts(chunks, words, len(y) / sound.SR), y)
    bad = {}
    for c, a, b in zip(chunks, cuts, cuts[1:]):
        problems = ["not found"]
        if b - a >= 0.2:
            heard = ears.hear(sound.to16(y[int(a * sound.SR):int(b * sound.SR)]))[0]
            problems = word_problems(c, heard, names_heard, (whole or {}).get(c["n"]))[0]
            if heard_as is not None:
                heard_as[c["n"]] = heard
        if problems:
            bad[c["n"]] = problems
    return bad, cuts


def heard_wider(chunks, k, cuts, y, ears):
    """Whether part k of the finished sound is heard exactly once it is played together with a neighbour: with the part before
    it, and again with the part after it. Every word of both parts counts, but for an approved name written as one other word that isn't a name, a strict or a claim word."""
    for a, b in ((k - 1, k + 1), (k, k + 2)):
        if a < 0 or b > len(chunks):
            continue
        said = " ".join(c["text"] for c in chunks[a:b])
        heard = ears.hear(sound.to16(y[int(cuts[a] * sound.SR):int(cuts[b] * sound.SR)]))[0]
        if any(not text.is_name(e) or len(h) != 1 or text.is_name(h) or text.never_plain(h[0]) for _, e, h in text.places(said, heard)):
            return False
    return len(chunks) > 1


def heard_twice(chunks, k, cuts, y, ears):
    """Whether the second, different listener hears part k of the finished sound exactly, every word, played on its own, so only
    that part's own words can guide it, not the rest of the story. It can still put a word right by itself (review, 2026-12-29: "hard" as
    "heart"), so this is never enough without the other listens. A second listener that can't be used has not heard it."""
    try:
        heard = ears.second().hear(sound.to16(y[int(cuts[k] * sound.SR):int(cuts[k + 1] * sound.SR)]))[0]
    except Exception as e:                          # its own text could hold a path
        say(f"the second listener can't be used: {type(e).__name__}")
        return False
    said = chunks[k]["text"]
    return bool(heard.strip()) and not text.places(said, heard) and not text.compare(said, heard)[0]


def only_alone(chunks, us, path, res, heard, heard_as, found, cuts, y, ears):
    """Whether parts of the finished sound are heard differently only because each was played on its own (owner, 2026-12-29,
    after all 5 good takes of a Short were dropped for it). A part of a second or two gives the listener little to go on. The
    finished listen of a video has had a like rule since 2026-12-25 (whole_exact()). All of this must hold: every chosen take
    was heard with no difference at all, and so was the whole finished sound; fewer than half of each take's parts are heard
    differently, in at most SOFT_MOST places; and each part passes one of two tests. Plain words (text.plain_places()): it is heard
    exactly when it is played again with its neighbours (heard_wider()). One body word for one other word (text.body_places()): a
    second, separately trained listener hears that part exactly on its own (heard_twice()). Returns (how many places, or 0; why not, for the log)."""
    said = " ".join(c["text"] for c in chunks)
    if text.places(said, heard) or text.compare(said, heard)[0]:
        return 0, "the whole sound isn't heard exactly"
    if any("heard" not in res[f] or text.places(u["text"], res[f]["heard"]) for u, f in zip(us, path)):
        return 0, "the take isn't heard exactly"
    if any(2 * sum(n in found for n in u["chunks"]) >= len(u["chunks"]) for u in us if any(n in found for n in u["chunks"])):
        return 0, "half the parts or more differ"
    if not all(SOFT_WORDS.fullmatch(p) for why in found.values() for p in why):
        return 0, "a name, number, negative or medical term differs"
    spots = [text.plain_places(c["text"], heard_as[c["n"]]) for c in chunks if c["n"] in found]
    body = [text.body_places(c["text"], heard_as[c["n"]]) if p is None else None for c, p in zip([c for c in chunks if c["n"] in found], spots)]
    if any(p is None and b is None for p, b in zip(spots, body)):
        return 0, "a word that must be exact differs"
    twice = {c["n"] for c, p in zip([c for c in chunks if c["n"] in found], spots) if p is None}
    spots = [b if p is None else p for p, b in zip(spots, body)]
    if sum(map(len, spots)) > SOFT_MOST:
        return 0, "too many places differ"
    if not all(heard_wider(chunks, k, cuts, y, ears) for k, c in enumerate(chunks) if c["n"] in found and c["n"] not in twice):
        return 0, "it isn't heard exactly with its neighbours either"
    if not all(heard_twice(chunks, k, cuts, y, ears) for k, c in enumerate(chunks) if c["n"] in twice):
        return 0, "the second listener doesn't hear it exactly either"
    return sum(map(len, spots)), ""


def finish(script, chunks, us, path, res, sounds, ears, refs):
    y, raw, tempo = build(us, path, res, sounds, refs)
    y = (np.round(y * 2 ** 23) / 2 ** 23)           # as it will be in the 24-bit file
    heard, words = ears.hear(sound.to16(y))
    try:
        texts = {c["n"]: c["text"] for c in chunks}
        whole = {n: (u["text"], res[f]["heard"], " ".join(texts[m] for m in u["chunks"][:k]))
                 for u, f in zip(us, path) if "heard" in res[f] for k, n in enumerate(u["chunks"])}
        heard_as = {}
        bad_chunks, cuts = chunk_problems(chunks, y, words, ears, names_heard=True, whole=whole, heard_as=heard_as)      # every chosen take heard its names right
    except timing.TimingProblem as e:
        if str(e) == timing.PAUSE_MOVED:
            raise PauseMoved(path) from None
        raise Stop(6, f"the finished narration failed: {e}") from None
    alone, why_not = only_alone(chunks, us, path, res, heard, heard_as, bad_chunks, cuts, y, ears) if bad_chunks else (0, "")
    if why_not:
        say(f"a part of the finished sound stays refused: {why_not}")
    if alone:
        note_finish(path, [f"{alone} places heard differently only on their own"], settled=True)
        say(f"the take and the whole finished sound are heard exactly; {alone} places were heard differently only in {len(bad_chunks)} parts on their own")
        bad_chunks = {}
    if bad_chunks:
        take = {n: f for u, f in zip(us, path) for n in u["chunks"]}
        found = {}
        for n, why in bad_chunks.items():
            found.setdefault(take[n], []).extend(f"chunk {n}: {p}" for p in why)
        raise WrongChunks(found)
    bad, match = text.compare(" ".join(c["text"] for c in chunks), heard)
    kept = sound.sharpness(y) / sound.sharpness(raw)
    level, peak = sound.lufs(y), 20 * math.log10(sound.true_peak(y))
    if not kept >= SHARP_MIN:
        bad.append(f"sharpness {kept:.2f}")
    if not abs(level - sound.LUFS) <= 0.2 or not peak <= sound.CEILING_DB:
        bad.append(f"loudness {level:.1f} LUFS, true peak {peak:.2f} dB")
    times = None
    try:
        times = word_times(script, chunks, cuts, y, words)
        checked = timing.check(script, times, len(y), y)
        bad += checked
        if checked:                                 # what the check saw, so a stop here can be judged (2026-12-10)
            note_timing(checked, timing.scene_sound(times, y) if timing.SCENE_SOUND in checked else [])
    except timing.TimingProblem as e:
        bad.append(str(e))
    n = sum(len(c["words"]) for c in chunks)
    report = {"seconds": len(y) / sound.SR, "wpm": round(60 * n / (len(y) / sound.SR)), "tempo": round(tempo, 3), "sharpness_kept": round(kept, 3),
              "match": round(match, 4), "lufs": round(level, 2), "true_peak_db": round(peak, 2), "takes_made": len(res),
              "takes_passed": sum(r["ok"] for r in res.values()), "warnings": sum(len(res[f]["warnings"]) for f in path)}
    say(json.dumps(report))
    if bad == [timing.PAUSE_MOVED] or (bad == [timing.SCENE_SOUND] and len(path) == 1):      # only that: the other good takes are tried (PauseMoved)
        raise PauseMoved(path, bad[0])
    if bad:
        raise Stop(6, "the finished narration failed: " + "; ".join(bad))
    return y, times, report


def load_script(path):
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    ids = [s["id"] for s in d["scenes"]]
    if d["kind"] not in ("short", "long") or not ids or len(set(ids)) != len(ids) or not all(isinstance(s["text"], str) and s["text"].strip() for s in d["scenes"]):
        raise Stop(2, "script.json doesn't follow the contract")
    return d


def alert(why):
    """Tells the owner on Telegram, when the job has those settings. Numbers and reasons only. Never stops the job itself."""
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if token and chat:
        try:
            data = urllib.parse.urlencode({"chat_id": chat, "text": f"Flat space voice stopped: {why}"}).encode()
            urllib.request.urlopen(f"https://api.telegram.org/bot{token}/sendMessage", data, timeout=20).close()
        except Exception:
            say("the Telegram alert failed")


def text_report(work, script, e):
    """Tells a script writer exactly what to change. The words only go in the private work folder, never in the log."""
    rows = [{**d, "scene": script["scenes"][d["scene"]]["id"]} for d in e.details]
    (work / "problems.json").write_text(json.dumps([{"problem": k, "word": w} for k, w in dict.fromkeys(e.items)], indent=1), encoding="utf-8")
    (work / "text_report.json").write_text(json.dumps({"ok": False, "changes": rows}, indent=1, ensure_ascii=False), encoding="utf-8")
    (work / "text_report.txt").write_text("".join(
        f"Scene {d['scene']}, word {d['place']}, \"{d['word']}\": {d['problem']}. {d['rewrite']}\n" for d in rows), encoding="utf-8")
    for i, (d, row) in enumerate(zip(e.details, rows), 1):
        say(f"change {i} of {len(rows)}: scene number {d['scene'] + 1}, word {row['place']}: {row['problem']}. {row['rewrite']}")


def read_chunks(script, work):
    """Checks every word. Anything that can't be read safely stops, with exact changes for the writer."""
    try:
        chunks = text.chunks([s["text"] for s in script["scenes"]])
    except text.TextProblem as e:
        text_report(work, script, e)
        kinds = {k: sum(x == k for x, _ in e.items) for k, _ in e.items}
        raise Stop(2, f"the voice can't read some words: {kinds}. What to change is in text_report.json and text_report.txt") from None
    return chunks, units(script, chunks)


def voice_up(script, work, ears=None, spent=0.0):
    """Everything from checked words to the finished narration. `spent` is what an earlier job of the same video cost: it
    comes off this one's cap. Returns (sound, word times, report)."""
    chunks, us = read_chunks(script, work)
    know_chunks(script, chunks)
    refs, limit = load_config(script["kind"])
    limit = limit or script["kind"] == "smoke"
    say(f"{len(chunks)} chunks in {len(us)} takes, {sum(len(c['words']) for c in chunks)} words")
    if (found := text.check_spellings()):
        raise Stop(1, f"{len(found)} of the allowed name spellings are English words, so they could hide a wrong word. Nothing was sent")
    say(f"round 1 can cost at most ${first_round_fits(us, script['kind'], limit, spent):.4f}")
    key = gemini.read_key()                         # out of the environment before anything else loads
    ears = ears or Ears()                           # before anything is paid for, so a missing model costs nothing
    budget = gemini.Budget(script["kind"])
    budget.cap -= spent
    voice = gemini.Voice(key, budget)
    t = time.time()
    (y, words, report), res, path, rounds = make_takes(us, script["kind"], voice, ears, refs, limit,
                                                       lambda p, r, s: finish(script, chunks, us, p, r, s, ears, refs))
    report.update(rounds=rounds, requests=budget.requests, cost_usd=round(budget.spent, 4), cap_usd=budget.cap, minutes=round((time.time() - t) / 60, 1),
                  chosen=[{k: res[f][k] for k in ("wpm", "spoken_wpm", "move", "hz")} for f in path])
    say(f"done in {report['minutes']} min, {budget.requests} requests, ${budget.spent:.4f} of the ${budget.cap:.2f} cap")
    return y, words, report


def run(args):
    work, out, times = Path(args.work), Path(args.out or ""), Path(args.timing or "")
    work.mkdir(parents=True, exist_ok=True)
    global WORD_FILE
    WORD_DIFFS.clear()
    WORD_FILE = None if args.text_only else work / "word_diffs.json"
    TAKES_DIR["path"] = None if args.text_only else work / "takes"
    if TAKES_DIR["path"]:
        for old in TAKES_DIR["path"].glob("*.wav"):          # an earlier run's takes are never mixed in
            old.unlink()
    for old in ("problems.json", "text_report.json", "text_report.txt", "voice.json", "word_diffs.json", "stuck.json"):      # from an earlier run: never left behind
        (work / old).unlink(missing_ok=True)
    script = load_script(args.script)
    if args.text_only:
        chunks, _ = read_chunks(script, work)
        say(f"{len(chunks)} chunks, {sum(len(c['words']) for c in chunks)} words")
        (work / "text_report.json").write_text(json.dumps({"ok": True, "changes": []}), encoding="utf-8")
        return
    if not args.out or not args.timing or out.exists() or times.exists():
        raise Stop(1, "--out and --timing are needed, and neither file may exist yet")
    spent = float(args.spent) if re.fullmatch(r"0\.\d{1,6}", args.spent or "") else 0.0 if args.spent is None else -1
    if not 0 <= spent < gemini.CAPS[script["kind"]] or (args.swap and (spent or script["kind"] != "short")):
        raise Stop(1, "--spent must be what the video's first job cost, under its cap, and --swap is only for the first job of a Short")
    SWAP["script"] = script if args.swap else None
    try:
        y, words, report = voice_up(script, work, spent=spent)
    except StuckWord as e:
        (work / "stuck.json").write_text(json.dumps({"words": e.words, "cost_usd": round(e.spent, 6)}, indent=1), encoding="utf-8")
        raise
    finally:
        SWAP["script"] = None
    write_outputs(y, words, out, times)
    (work / "voice.json").write_text(json.dumps(report, indent=1), encoding="utf-8")


def run_smoke(args):
    """28 words of an approved opening, through every check and the finish, with a Short's takes and rounds. Its cap is 5 US
    cents, and it always sends max_output_tokens, whatever the config says. Nothing is kept but the numbers."""
    script = {"id": "smoke", "kind": "smoke", "scenes": [{"id": "s1", "text": SMOKE}]}
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    (work / "voice.json").unlink(missing_ok=True)   # an old pass can't be left behind by a run that stops
    _, _, report = voice_up(script, work)
    (work / "voice.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    say("SMOKE PASS. A person still needs to listen before daily jobs start")


# The only problem codes a chunk may have for its one ordinary word to be a warning: the count of places, and the letter match.
ONE_WORD = re.compile(r"words differ in 1 places|words \d\.\d{3}")


# The only problem codes a chunk may have for the voice's own proof to make them a warning.
SOFT_WORDS = re.compile(r"words differ in \d+ places|words \d\.\d{3}")
SOFT_MOST = 4                                       # soft places in one video: more than this is no longer a stray ending


# What the listener heard differently in a finished video, for the private piece only, never a log (2026-12-27: two Shorts
# passed on one computer and stopped on another, and only the count of words was kept). It changes no decision.
HEARD_WORDS = {}


def note_heard(where, chunks, heard, heard_as, problems):
    """Keep the words that differ: in the whole listen, and in each part, a tolerated difference included."""
    said = " ".join(c["text"] for c in chunks)
    HEARD_WORDS[where] = {"whole": text.differences(said, heard), "problems": problems,
                          "parts": {str(c["n"]): text.differences(c["text"], heard_as[c["n"]]) for c in chunks
                                    if c["n"] in heard_as and text.places(c["text"], heard_as[c["n"]])}}


def voice_inside(video, narration):
    """The narration's sound if it is inside the video from start to finish (sound.same_voice()), or None. The voice step
    already passed this narration's own strict word check, so what is said in the video is what that check heard."""
    import soundfile as sf
    voice, sr = sf.read(str(narration), dtype="float64")
    return voice if sr == sound.SR and voice.ndim == 1 and not sound.same_voice(sound.from_video(video), voice)[0] else None


def whole_exact(video, narration, chunks, heard, found):
    """Whether the listen to the whole finished video settles what the short parts heard differently (owner, 2026-12-25):
    it heard every word of the script exactly, names, numbers and endings included, with nothing added, and the checked
    narration is inside the video. A short part on its own gives the listener little to go on, and two finished Shorts
    stopped on words it had heard right in the whole. A part that wasn't found, or half the parts or more heard
    differently, is never settled this way. Returns how many parts, or 0."""
    said = " ".join(c["text"] for c in chunks)
    if text.places(said, heard) or text.compare(said, heard)[0] or 2 * len(found) >= len(chunks) or any("not found" in why for why in found.values()):
        return 0
    return len(found) if voice_inside(video, narration) is not None else 0


def voice_proof(video, narration, script, ears, chunks, heard, heard_as, found):
    """Whether the finished mix's differences are only the listener's: the narration on its own is heard with no
    difference at all, that same narration is inside the video from start to finish (sound.same_voice()), and every
    place the mix is heard differently, in a chunk or in the whole video, is an ending or a sound-alike
    (text.soft_places()), at most SOFT_MOST. Returns how many places, or 0 when any part isn't proven. The strict words
    are still checked in the mix itself, since the mix is what the viewer hears. Only "G L P" may be written with one
    letter different there (text.glp_misheard()): the voice alone is what proves it."""
    if len(heard_as) != len(chunks) or not all(SOFT_WORDS.fullmatch(p) for why in found.values() for p in why):
        return 0
    soft = [text.soft_places(c["text"], heard_as[c["n"]]) for c in chunks]
    whole = text.soft_places(" ".join(c["text"] for c in chunks), heard)
    if whole is None or None in soft or not 0 < sum(map(len, soft)) <= SOFT_MOST or len(whole) > SOFT_MOST:
        return 0
    voice = voice_inside(video, narration)
    if voice is None:
        return 0
    alone, words = ears.hear(sound.to16(voice))     # every word exactly, a tolerated ending included
    said = " ".join(c["text"] for c in chunks)
    note_heard("alone", chunks, alone, {}, [])
    if text.compare(said, alone)[0] or text.places(said, alone):
        return 0
    parts = {}
    try:
        bad, _ = chunk_problems(chunks, voice, words, ears, heard_as=parts)
    except timing.TimingProblem:
        return 0
    note_heard("alone", chunks, alone, parts, [f"chunk {n}: {p}" for n, why in bad.items() for p in why])
    if bad or len(parts) != len(chunks) or any(text.places(c["text"], parts[c["n"]]) for c in chunks):
        return 0
    return sum(map(len, soft))


def hear_video(video, script, ears, narration=None):
    """Every word in a finished video's own sound, music and effects included, compared with the script. The whole soundtrack
    is split between the script's chunks, with nothing left out, and each part gets a take's strict check. The whole file
    gets the usual check too. Returns (problems, how many chunks there were, warnings).
    One warning instead of a problem (owner, 2026-12-25): the whole video has no problem, exactly one chunk has one, and
    that chunk's only difference is one ordinary word heard as one other word (ONE_WORD, text.one_ordinary_word()), and
    nothing else differs in any other chunk or in the whole video's own hearing (text.other_places()). A name, number,
    unit, negation, direction or turning word, medical term, a missing or added word, and any second difference anywhere,
    a tolerated ending included, still stop the video.
    With `narration`, two more cases warn: whole_exact(), when the whole video is heard exactly, and voice_proof(), when
    the voice alone is."""
    try:
        chunks = text.chunks([s["text"] for s in script["scenes"]])
    except text.TextProblem:
        return ["the script has words the voice can't read"], 0, []
    know_chunks(script, chunks)
    y = sound.from_video(video)
    HEARD_WORDS.clear()
    heard, words = ears.hear(sound.to16(y))
    bad = [f"whole video: {p}" for p in text.compare(" ".join(c["text"] for c in chunks), heard)[0]]
    heard_as = {}
    try:
        found, _ = chunk_problems(chunks, y, words, ears, names_heard=not any(p.startswith("whole video: medicine name") for p in bad), heard_as=heard_as)
    except timing.TimingProblem as e:
        return bad + [str(e)], len(chunks), []
    note_heard("mix", chunks, heard, heard_as, bad + [f"chunk {n}: {p}" for n, why in found.items() for p in why])
    warn = []
    if not bad and len(found) == 1 and len(heard_as) == len(chunks):
        (n, why), = found.items()
        said = {c["n"]: c["text"] for c in chunks}
        pair = text.one_ordinary_word(said[n], heard_as[n]) if "words differ in 1 places" in why and all(ONE_WORD.fullmatch(p) for p in why) else None
        # nothing else may differ anywhere: no other chunk (a tolerated ending counts), and no other place in the whole video
        at = sum(text.word_count(c["text"]) for c in chunks if c["n"] < n) + text.places(said[n], heard_as[n])[0][0] if pair else None
        if (pair and not any(text.other_places(said[m], heard_as[m]) for m in said if m != n)
                and not text.other_places(" ".join(c["text"] for c in chunks), heard, pair, at)):
            found, warn = {}, [f"chunk {n}: one ordinary word was heard differently"]
    if found and not bad and narration:
        parts = whole_exact(video, narration, chunks, heard, found)
        if parts:
            return [], len(chunks), [f"every word is heard exactly in the whole video; {parts} short parts were heard differently on their own"]
        soft = voice_proof(video, narration, script, ears, chunks, heard, heard_as, found)
        if soft:
            found, warn = {}, [f"the voice alone is heard exactly; in the mix {soft} word endings or sound-alikes were heard differently"]
    return bad + [f"chunk {n}: {p}" for n, why in found.items() for p in why], len(chunks), warn


def run_hear(args):
    """Uses no keys, and starts nothing. The report is always for the exact file it heard."""
    video, report = Path(args.hear), Path(args.report or "")
    if not args.report or args.out or args.timing or args.work or args.text_only:
        raise Stop(1, "--hear needs only --script and --report, and can have --narration or --proof")
    report.unlink(missing_ok=True)                  # an old report can't be left behind by a check that stops
    sha = lambda: hashlib.sha256(video.read_bytes()).hexdigest()
    before, script = sha(), load_script(args.script)
    problems, n = [], 0
    if args.narration:                              # quicker, and more certain than Whisper, so it's done first
        import soundfile as sf
        voice, sr = sf.read(args.narration, dtype="float64")
        if sr != sound.SR or voice.ndim != 1:
            raise Stop(1, "the narration isn't 48 kHz mono")
        problems, low = sound.same_voice(sound.from_video(video), voice)
        say(f"the narration inside the video: lowest match {low:.3f}")
    heard, n, warnings = hear_video(video, script, Ears(), Path(args.proof) if args.proof else None)
    problems += heard
    if sha() != before:
        problems.append("the video changed while it was being checked")
    try:                                            # only a note: failing to write it never stops a video
        report.with_name("heard-words.json").write_text(json.dumps(HEARD_WORDS, ensure_ascii=False), encoding="utf-8")
    except (OSError, TypeError, ValueError):
        say("the private note of the heard words couldn't be written")
    part = report.with_name(report.name + ".part")
    part.write_text(json.dumps({"ok": not problems, "problems": problems, "sha256": before, "warnings": [] if problems else warnings}), encoding="utf-8")
    os.replace(part, report)
    say(f"heard {n} chunks: " + (f"{len(problems)} problems" if problems else f"{warnings[0]}, a warning" if warnings else "every word matches"))
    if problems:
        raise Stop(6, "the finished video's words don't all match: " + "; ".join(problems))


def write_outputs(y, words, out, times):
    """Both files or neither, checked again from disk."""
    import soundfile as sf
    parts = [(out.with_name(out.name + ".part"), out), (times.with_name(times.name + ".part"), times)]
    try:
        sf.write(str(parts[0][0]), y, sound.SR, format="WAV", subtype="PCM_24")
        parts[1][0].write_text(json.dumps(words, ensure_ascii=False), encoding="utf-8")
        info = sf.info(str(parts[0][0]))
        if (info.samplerate, info.channels, info.frames) != (sound.SR, 1, round(words["duration"] * 60) * sound.FRAME):
            raise Stop(6, "the saved WAV's length or format is wrong")
        os.replace(*parts[0])
        try:
            os.replace(*parts[1])
        except BaseException:
            out.unlink(missing_ok=True)             # both files or neither
            raise
    finally:
        for a, _ in parts:
            a.unlink(missing_ok=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Flat space voice", allow_abbrev=False)
    ap.error = lambda _: (say("STOP: the command's arguments are wrong"), sys.exit(1))
    for a in ("--script", "--work", "--out", "--timing", "--hear", "--report", "--narration", "--proof", "--spent"):
        ap.add_argument(a)
    for a in ("--text-only", "--smoke", "--whisper", "--swap"):
        ap.add_argument(a, action="store_true")
    args = ap.parse_args(argv)
    global WORD_FILE
    WORD_FILE = None                                                        # only a voice job (run) keeps a word record
    WORD_DIFFS.clear()
    CHUNK_SCENE.clear()
    TAKES_DIR["path"] = None
    CHUNK_WORDS.clear()
    HOOK["words"] = 0
    end_on_signals()
    try:
        if (args.hear or args.text_only or args.whisper) and os.environ.get(gemini.KEY_NAME):
            raise Stop(1, f"{gemini.KEY_NAME} must only be given to the step that makes the voice")
        if args.whisper:
            whisper_path()
            try:
                second_path(download=True)
                say("the pinned Whisper models are ready")
            except Exception as e:                  # most jobs never need it, and without it nothing extra is cleared
                say(f"the pinned Whisper model is ready, but not the second listener: {type(e).__name__}")
        elif args.smoke:
            if not args.work or args.script or args.out or args.timing or args.hear:
                raise Stop(1, "--smoke needs only --work")
            run_smoke(args)
        elif not args.script:
            raise Stop(1, "--script is needed")
        elif args.hear:
            run_hear(args)
        elif args.work and not args.report and not args.narration and not args.proof:
            run(args)
        else:
            raise Stop(1, "--work is needed, unless you use --hear")
        return 0
    except Stop as e:
        code, why = e.code, str(e)
    except Exception as e:                          # never a traceback: its text could hold script words or a request
        tb = e.__traceback__
        while tb.tb_next:
            tb = tb.tb_next
        code, why = 1, f"unexpected {type(e).__name__} at {Path(tb.tb_frame.f_code.co_filename).name}:{tb.tb_lineno}"
    say("STOP:", why)
    alert(why)
    return code


if __name__ == "__main__":
    if "-h" not in sys.argv and "--help" not in sys.argv:
        hide_other_output()
    sys.exit(main())
