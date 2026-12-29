"""Saved takes of one Short, put through the voice's own checks again. Nothing is sent to Gemini, nothing is paid for and nothing is changed.

  python python/flat_voice_replay.py --script script.json --takes <folder of the piece's saved WAVs>

For each take: whether it passes the take checks, whether the finished sound made from it passes, and, when a part of that sound is heard
differently on its own, what kind of words differ and whether flat_voice.only_alone() settles it. The log has kinds and numbers, never words.
It can't see how many output tokens a take used, so it doesn't repeat the check for a take that the output limit cut off.
"""
import argparse
import difflib
import re
import sys
from pathlib import Path

import flat_voice as voice
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing


def why_exact(w):
    """Which of the lists makes a word one that must be exact, for a public log: a list's name, never the word."""
    forms = text.stems(w)
    for name, yes in (("a single letter", len(w) < 2), ("a negative", w in text.NEG), ("a turning word", w in text.TURN), ("a medicine", w in text.NAMES or text.medicine(w)),
                      ("a number or unit", text.counting_word(w)), ("a medical term", w in text.term_words()), ("when or how often", bool(forms & text.HOW_OFTEN)),
                      ("a denying word", bool(forms & text.DENY)), ("a direction", bool(forms & text.DIRECTION)), ("the body", bool(forms & text.BODY))):
        if yes:
            return name
    return "another strict word" if text.strict_word(w) else "a claim word" if forms & text.CLAIM_STEMS else ""


def sound_of(e, h):
    """How alike two words are when said, from the two pronouncing dictionaries, for a public log."""
    a, b = (text.sounds().get(w[0]) if len(w) == 1 else None for w in (e, h))
    if not a or not b:
        return "not both in the dictionaries"
    if a == b:
        return "pronounced exactly the same"
    return f"pronounced {round(difflib.SequenceMatcher(None, a[0], b[0], autojunk=False).ratio(), 1)} alike"


def kind(said, e, h):
    """What kind of difference one place is, for a public log."""
    if text.is_name(e):
        return "an approved name"
    if e and h and "".join(e) == "".join(h):
        return f"only the spaces differ, {len(e)} words written as {len(h)}"
    if any(map(text.never_plain, e + h)):
        alike = round(difflib.SequenceMatcher(None, "".join(e), "".join(h), autojunk=False).ratio(), 1)
        lists = [" and ".join(sorted({why_exact(w) for w in ws} - {""})) or "plain" for ws in (e, h)]
        return (f"a word that must be exact: {len(e)} words ({lists[0]}) heard as {len(h)} ({lists[1]}), letters {alike} alike, "
                f"{'the same' if e and h and text.stems(e[-1]) & text.stems(h[-1]) else 'another'} stem, {sound_of(e, h)}")
    if any(text.named(said, w) for w in e):
        return "a name in the script"
    if not h or not e:
        return "a plain word missing" if e else "a plain word added"
    if len(e) == len(h) == 1:
        return "an opposite" if text.opposite_form(e[0], h[0]) else "a word ending" if text.stems(e[0]) & text.stems(h[0]) else "one plain word"
    return f"{len(e)} plain words heard as {len(h)}"


def replay(script, takes, ears):
    """Prints a line for each take. Returns (takes that pass the take checks, that pass everything, that only passed because parts were settled)."""
    chunks, us = voice.read_chunks(script, Path(takes))
    voice.know_chunks(script, chunks)
    refs, _ = voice.load_config(script["kind"])
    if len(us) != 1:
        raise voice.Stop(1, "only a Short's takes can be replayed")
    settle, seen, before = voice.only_alone, [], {}

    def again(pairs):
        """Whether the same words differed in the same way in an earlier take. Only the count is shown."""
        key = repr(pairs)
        before[key] = before.get(key, 0) + 1
        return f"; exactly these differences seen {before[key]} times so far"

    def watched(chunks, us, path, res, heard, heard_as, found, *rest):
        n, why = settle(chunks, us, path, res, heard, heard_as, found, *rest)
        said = " ".join(c["text"] for c in chunks)
        apart = [(c["text"], e, h) for c in chunks if c["n"] in found for _, e, h in text.places(c["text"], heard_as.get(c["n"], ""))]
        kinds = [kind(*x) for x in apart]
        exact = [voice.heard_wider(chunks, k, rest[0], rest[1], rest[2]) for k, c in enumerate(chunks) if c["n"] in found]
        twice = [voice.heard_twice(chunks, k, rest[0], rest[1], rest[2]) for k, c in enumerate(chunks) if c["n"] in found]
        wide = f"; with its neighbours, {sum(exact)} of {len(exact)} heard exactly; by the second listener, {sum(twice)} of {len(twice)}" + again([(e, h) for _, e, h in apart])
        seen.append(f"{len(found)} of {len(chunks)} parts heard differently on their own ({'; '.join(kinds)}{wide}); the whole sound has {len(text.places(said, heard))} "
                    f"differences; {'settled' if n else f'not settled: {why}'}")
        return n, why
    good = passed = rescued = 0
    voice.only_alone = watched
    voice.WORD_DIFFS.clear()                        # the word record this replay makes, for stuck_words(): in memory only
    after = ""
    try:
        for f in sorted(Path(takes).glob("t*.wav")):
            seen.clear()
            rnd = re.fullmatch(r"t\d+_r(\d+)_\d+", f.stem)
            # before a round's first take, as the job would look: is a script word stuck by now?
            if not after and not passed and rnd and int(rnd[1]) > voice.STUCK_ROUNDS and f.stem.endswith("_0") and (n := len(voice.stuck_words(script))):
                after = f"after round {int(rnd[1]) - 1} the job would stop for another word: {n} stuck"
            try:
                y = sound.read_wav(f.read_bytes())
                r = voice.check_take(us[0], y, ears, refs)
                voice.note_take(f.stem, None, None, r)
                if not r["ok"]:
                    kinds = [kind(us[0]["text"], e, h) for _, e, h in text.places(us[0]["text"], r["heard"])]
                    voice.say(f.stem, "fails the take checks: " + "; ".join(r["problems"]) + (f" ({'; '.join(kinds)})" if kinds else ""))
                    continue
                good += 1
                voice.finish(script, chunks, us, [f.stem], {f.stem: r}, {f.stem: y.astype("float32")}, ears, refs)
                passed, rescued = passed + 1, rescued + bool(seen)
                voice.say(f.stem, "passes everything" + "".join(f"; {x}" for x in seen))
            except voice.WrongChunks as e:
                voice.note_finish(list(e.takes), [])
                voice.say(f.stem, "fails in the finished sound: " + "; ".join([*(p for why in e.takes.values() for p in why), *seen]))
            except (voice.Stop, ValueError) as e:
                voice.say(f.stem, f"stops: {e}" if isinstance(e, voice.Stop) else "stops: the sound can't be used")
    finally:
        voice.only_alone = settle
    kept = {}
    stuck = voice.stuck_words(script, kept)
    voice.say(after or "no round would end for a stuck word" + ("" if passed else f"; {len(stuck)} are stuck after the last one"))
    voice.say("words misheard in two or more refused takes that keep the script as it is: " + ("; ".join(f"{n} because of {why}" for why, n in sorted(kept.items())) or "none"))
    voice.WORD_DIFFS.clear()
    voice.say(f"{good} takes pass the take checks, {passed} pass everything, {rescued} of them only because parts misheard on their own were settled")
    return good, passed, rescued


def main(argv=None):
    ap = argparse.ArgumentParser(allow_abbrev=False)
    ap.add_argument("--script", required=True)
    ap.add_argument("--takes", required=True)
    args = ap.parse_args(argv)
    voice.hide_other_output()                       # a package's warning or a traceback could hold script words
    try:
        replay(voice.load_script(args.script), args.takes, voice.Ears())
        return 0
    except voice.Stop as e:
        voice.say(f"STOP: {e}")
    except Exception as e:
        voice.say(f"STOP: {type(e).__name__}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
