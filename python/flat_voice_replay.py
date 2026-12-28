"""Saved takes of one Short, put through the voice's own checks again. Nothing is sent to Gemini, nothing is paid for and nothing is changed.

  python python/flat_voice_replay.py --script script.json --takes <folder of the piece's saved WAVs>

For each take: whether it passes the take checks, whether the finished sound made from it passes, and, when a part of that sound is heard
differently on its own, what kind of words differ and whether flat_voice.only_alone() settles it. The log has kinds and numbers, never words.
It can't see how many output tokens a take used, so it doesn't repeat the check for a take that the output limit cut off.
"""
import argparse
import sys
from pathlib import Path

import flat_voice as voice
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing


def kind(said, e, h):
    """What kind of difference one place is, for a public log."""
    if text.is_name(e):
        return "an approved name"
    if any(map(text.strict_word, e + h)):
        return "a word that must be exact"
    if any(text.stems(w) & text.CLAIM_STEMS for w in e + h):
        return "a claim word"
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
    settle, seen = voice.only_alone, []

    def watched(chunks, us, path, res, heard, heard_as, found, *rest):
        n, why = settle(chunks, us, path, res, heard, heard_as, found, *rest)
        said = " ".join(c["text"] for c in chunks)
        kinds = [kind(c["text"], e, h) for c in chunks if c["n"] in found for _, e, h in text.places(c["text"], heard_as.get(c["n"], ""))]
        seen.append(f"{len(found)} of {len(chunks)} parts heard differently on their own ({', '.join(kinds)}); the whole sound has {len(text.places(said, heard))} "
                    f"differences; {'settled' if n else f'not settled: {why}'}")
        return n, why
    good = passed = rescued = 0
    voice.only_alone = watched
    try:
        for f in sorted(Path(takes).glob("t*.wav")):
            seen.clear()
            try:
                y = sound.read_wav(f.read_bytes())
                r = voice.check_take(us[0], y, ears, refs)
                if not r["ok"]:
                    voice.say(f.stem, "fails the take checks: " + "; ".join(r["problems"]))
                    continue
                good += 1
                voice.finish(script, chunks, us, [f.stem], {f.stem: r}, {f.stem: y.astype("float32")}, ears, refs)
                passed, rescued = passed + 1, rescued + bool(seen)
                voice.say(f.stem, "passes everything" + "".join(f"; {x}" for x in seen))
            except voice.WrongChunks as e:
                voice.say(f.stem, "fails in the finished sound: " + "; ".join([*(p for why in e.takes.values() for p in why), *seen]))
            except (voice.Stop, ValueError) as e:
                voice.say(f.stem, f"stops: {e}" if isinstance(e, voice.Stop) else "stops: the sound can't be used")
    finally:
        voice.only_alone = settle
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
