"""A name listen pack for the owner's ear (voice team, 2026-12-09, after real run 5 failed on Wegovy and semaglutide).

    python python/flat_voice_names_pack.py --work <folder>

Takes of the approved recipe saying every approved name alone ("This one is called <name>.") and in a typical sentence,
as written and with its voice-only respelling where it has one, and what the
pinned Whisper heard in each. The WAVs and heard.json go to the work folder only; .github/workflows/flat-names-pack.yml
uploads them to the private store. Nothing is approved here: the owner listens, blind, and decides.

Its cap is NAMES_CAP US dollars for every take and retry, checked before anything is sent at each take's worst case.
The log shows only counts and the money spent: no words, no audio.
"""
import argparse
import json
import sys
from pathlib import Path

import flat_voice_gemini as gemini
import flat_voice_sound as sound
from flat_voice_gemini import Stop

NAMES_CAP = 0.20
LINE = "This one is called {}."
SENTENCE = "Some people ask their doctor about {} this week."


def default_pack():
    """Every approved name (flat_voice_algenib_names.json), alone and in a typical sentence, 2 takes each, and the same
    again with its voice-only respelling where it has one (flat_voice_config.json). [(name, what the voice is sent, kind,
    takes)]. Voice team, 2026-12-10: the first pack missed the names real run 6 failed on."""
    import flat_voice
    import flat_voice_text as text
    respell, out = flat_voice.respellings(), []
    for name in text.APPROVED:
        for kind, line in (("alone", LINE), ("sentence", SENTENCE)):
            out.append((name, line.format(name), kind, 2))
            if name.lower() in respell:
                out.append((name, line.format(respell[name.lower()]), f"{kind}-respelled", 2))
    return out


PACK = default_pack()


def worst_total(pack=PACK):
    """The most the whole pack can cost, before anything is sent."""
    return sum(gemini.worst_case(line, gemini.output_limit(len(line.split()))) * n for _, line, _, n in pack)


def make_pack(work, voice, ears, pack=PACK):
    """Makes every take, saves its WAV and what Whisper heard. Returns heard.json's rows."""
    work.mkdir(parents=True, exist_ok=True)
    rows = []
    for name, line, kind, n in pack:
        for k in range(n):
            wav, used = voice.take(line, gemini.output_limit(len(line.split())))
            file = f"{name.lower()}-{kind}-{k + 1}.wav"
            (work / file).write_bytes(wav)
            row = {"file": file, "name": name, "kind": kind, "sent": line, "tokens": used}
            try:
                y = sound.read_wav(wav)
                heard, _ = ears.hear(sound.to16(y))
                row.update(seconds=round(len(y) / sound.SR, 2), heard=heard.strip())
            except ValueError:
                row.update(seconds=0, heard="", problem="the sound can't be used")
            rows.append(row)
    (work / "heard.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser(description="Flat voice name listen pack", allow_abbrev=False)
    ap.add_argument("--work", required=True)
    args = ap.parse_args(argv)
    try:
        worst = worst_total()
        if worst > NAMES_CAP:
            raise Stop(4, f"the pack could cost up to ${worst:.4f}, over its cap of ${NAMES_CAP:.2f}. Nothing was sent")
        key = gemini.read_key()                     # out of the environment before anything else loads
        import flat_voice
        ears = flat_voice.Ears()                    # before anything is paid for, so a missing model costs nothing
        budget = gemini.Budget("smoke")
        budget.cap = NAMES_CAP
        rows = make_pack(Path(args.work), gemini.Voice(key, budget), ears)
        print(f"names pack: {len(rows)} takes, ${budget.spent:.4f} spent of ${NAMES_CAP:.2f} (worst case ${worst:.4f})")
        return 0
    except Stop as e:
        print(f"STOP: {e}")
        return e.code


if __name__ == "__main__":
    sys.exit(main())
