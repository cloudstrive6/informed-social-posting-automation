"""Flat space voice: the two setup steps that flat-voice-setup.yml needs. Prints numbers only.

  python python/flat_voice_setup.py refs <private dir>   fetch the three voice files from private B2, checking each one
  python python/flat_voice_setup.py parity               one small test of the deployed voice against the approved takes
"""
import ast
import hashlib
import statistics
import sys
from pathlib import Path

import flat_voice as voice
import flat_voice_cost as cost
import flat_voice_sound as sound
import flat_voice_text as text

APP_FILE = Path(__file__).resolve().parent.parent / "modal_apps" / "flat_voice.py"
REFS_PREFIX = "flat-voice/refs"
LINE = "Here's what we know about {}, and how it works."      # the line each name was approved in, with the same seed
SEED = 501
NAMES = ["tirzepatide", "Zepbound", "Mounjaro", "Foundayo", "semaglutide", "Wegovy", "Ozempic", "orforglipron", "Rybelsus", "retatrutide"]
# The approved takes' middle values, measured by this code. A different graphics card gives different takes. On this short
# line, 30 of 60 local takes are over 3 semitones from the master, and the middle of 10 is between -1.4 and +3.9, so the
# pitch limit here only finds a wrong voice. How many takes pass every check is shown, but isn't a limit.
BASE = {"wpm": 219.0, "sharpness": 4.37}
MIN_RIGHT, MAX_PITCH, MAX_SPEED = 8, 4.0, 2.5      # the approved takes: words and names right in 9 of 10, +1.8 semitones


def app_value(name):
    """A constant from the Modal app's file, without importing it."""
    for node in ast.parse(APP_FILE.read_text(encoding="utf-8")).body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise KeyError(name)


def refs(folder, store=None):
    store, folder = store or cost.B2(), Path(folder)
    for name, sha in app_value("REF_FILES").items():
        data = store.call("GET", f"{REFS_PREFIX}/{name}")
        if data is None or hashlib.sha256(data).hexdigest() != sha:
            raise voice.Stop(1, f"a voice file is {'missing from B2' if data is None else 'not the approved one'}")
        (folder / name).write_bytes(data)
    print("3 voice files fetched and checked")


def measure(wavs, ears):
    """wavs: one take's bytes for each name, in order."""
    rows = []
    for name, wav in zip(NAMES, wavs, strict=True):
        chunk = text.chunks([LINE.format(name)])[0]
        y = sound.read_wav(wav)
        r = voice.check_take(chunk, y, ears)
        right = not any(p.startswith(text.PROBLEMS) for p in r["problems"])
        rows.append((r["ok"], r["st"], r["wpm"], sound.sharpness(y), right))
        print(f"take {len(rows) - 1}: {'passes' if r['ok'] else 'fails: ' + '; '.join(r['problems'])}", flush=True)
    return {"passed": sum(r[0] for r in rows), "right": sum(r[4] for r in rows), **{k: round(statistics.median(r[i] for r in rows), 2) for i, k in ((1, "st"), (2, "wpm"), (3, "sharpness"))}}


def parity_problems(m, speed):
    bad = [f"words and names are right in only {m['right']} of {len(NAMES)} takes"] if m["right"] < MIN_RIGHT else []
    bad += [f"middle pitch is over {MAX_PITCH} semitones from the master"] if not abs(m["st"]) <= MAX_PITCH else []
    bad += ["middle pace is over 15% off"] if abs(m["wpm"] / BASE["wpm"] - 1) > 0.15 else []
    bad += ["middle sharpness is over 15% lower"] if m["sharpness"] < 0.85 * BASE["sharpness"] else []
    return bad + ([f"{speed:.2f} GPU seconds a second of speech, so the cost estimates are too low"] if speed > MAX_SPEED else [])


def parity():
    ears = voice.Ears()                             # before any paid call
    guard = cost.Guard("test")
    modal, wavs, load = voice.Modal(guard), [], 0.0
    lines = [text.voice_text(LINE.format(n)) for n in NAMES]
    guard.hold(cost.ROUND_SECONDS + sum(cost.estimate(len(x.split())) for x in lines))
    try:
        for x in lines:
            wav, load = modal.take(x, SEED)
            wavs.append(wav)
        render = guard.used
    finally:
        guard.spend(min(cost.ROUND_SECONDS, load + 25) if wavs else cost.ROUND_SECONDS, 0)
        guard.release()
    speed = render / sum(len(sound.read_wav(w)) / sound.SR for w in wavs)
    m = measure(wavs, ears)
    print(m, f"load {load:.0f} s, {speed:.2f} GPU seconds a second of speech, about ${cost.usd(guard.used)}")
    bad = parity_problems(m, speed)
    if bad:
        raise voice.Stop(1, "parity: " + "; ".join(bad))
    print("PARITY PASS")


def main():
    try:
        refs(sys.argv[2]) if sys.argv[1] == "refs" else parity()
        return 0
    except (voice.Stop, cost.CostStop) as e:
        print("STOP:", e)
    except Exception as e:                          # never a traceback: its text could hold private data
        print("STOP: unexpected", type(e).__name__)
    return 1


if __name__ == "__main__":
    sys.exit(main())
