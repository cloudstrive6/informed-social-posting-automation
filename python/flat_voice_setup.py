"""Flat space voice: the steps flat-voice-setup.yml needs. It prints fixed messages and numbers only, never Modal's output.

  python python/flat_voice_setup.py refs <private dir>    fetch the three voice files from private B2 and check each one. It also
                                                          checks that the cost records can be saved and listed, before Modal is used
  python python/flat_voice_setup.py setup <private dir>   the whole setup, once. SETUPS_COUNTED is what the person typed

Setup never starts unless every part of its cost is proven (flat_voice_cost.py). It's counted at its full limit before
Modal is used, nothing in it is tried twice, and nothing stays deployed. Each part that runs on Modal is in one temporary
app. The model part has no GPU, and each Sandbox has its own lifetime, which Modal enforces.
"""
import ast
import hashlib
import json
import os
import statistics
import sys
import time
from pathlib import Path

import flat_voice as voice
import flat_voice_cost as cost
import flat_voice_sound as sound
import flat_voice_text as text

MODAL_APPS = Path(__file__).resolve().parent.parent / "modal_apps"
APP_FILE, WORKER_FILE, MODEL_FILE = (MODAL_APPS / f for f in ("flat_voice.py", "flat_voice_worker.py", "flat_voice_model.py"))
REFS_PREFIX = "flat-voice/refs"
LINE = "Here's what we know about {}, and how it works."      # the line each name was approved in, with the same seed
SEED = 501
NAMES = ["tirzepatide", "Mounjaro", "Foundayo", "Wegovy"]     # kept small: each one adds about 6 s of GPU time
# The approved takes' middle values for these names, measured by this code. A different graphics card gives different
# takes. On this short line, 30 of 60 local takes are over 3 semitones from the master, so the pitch limit only finds a
# wrong voice. How many takes pass every check is shown, but isn't a limit. This can't replace listening.
BASE = {"wpm": 225.5, "sharpness": 4.33}
MIN_RIGHT, MAX_PITCH, MAX_SPEED = 3, 5.0, 2.5


def app_value(name, path=None):
    """A constant from one of the Modal files, without importing it."""
    for node in ast.parse((path or WORKER_FILE).read_text(encoding="utf-8")).body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                names, value = ([target], [node.value]) if isinstance(target, ast.Name) else (target.elts, getattr(node.value, "elts", []))
                for n, v in zip(names, value):
                    if n.id == name:
                        return ast.literal_eval(v)
    raise KeyError(name)


def refs(folder, store=None):
    store, folder = store or cost.B2(), Path(folder)
    cost.check_store(store)                         # a bad key is found here, before Modal is used
    for name, sha in app_value("REF_FILES").items():
        data = store.call("GET", f"{REFS_PREFIX}/{name}")
        if data is None or hashlib.sha256(data).hexdigest() != sha:
            raise voice.Stop(1, f"a voice file is {'missing from B2' if data is None else 'not the approved one'}")
        (folder / name).write_bytes(data)
    voice.say("3 voice files fetched and checked, and the cost records work")


def measure(wavs, ears):
    """wavs: one take's bytes for each name, in order. None means no take was made."""
    rows = []
    for name, wav in zip(NAMES, wavs, strict=True):
        if wav is None:
            voice.say(f"take {len(rows)}: fails: no take was made")
            rows.append((False, 99.0, 0.0, 0.0, False))
            continue
        chunk = text.chunks([LINE.format(name)])[0]
        y = sound.read_wav(wav)
        r = voice.check_take(chunk, y, ears)
        right = not any(p.startswith(text.PROBLEMS) for p in r["problems"])
        rows.append((r["ok"], r["st"], r["wpm"], sound.sharpness(y), right))
        voice.say(f"take {len(rows) - 1}: {'passes' if r['ok'] else 'fails: ' + '; '.join(r['problems'])}")
    return {"passed": sum(r[0] for r in rows), "right": sum(r[4] for r in rows), **{k: round(statistics.median(r[i] for r in rows), 2) for i, k in ((1, "st"), (2, "wpm"), (3, "sharpness"))}}


def parity_problems(m, speed):
    bad = [f"words and names are right in only {m['right']} of {len(NAMES)} takes"] if m["right"] < MIN_RIGHT else []
    bad += [f"middle pitch is over {MAX_PITCH} semitones from the master"] if not abs(m["st"]) <= MAX_PITCH else []
    bad += ["middle pace is over 15% off"] if abs(m["wpm"] / BASE["wpm"] - 1) > 0.15 else []
    bad += ["middle sharpness is over 15% lower"] if m["sharpness"] < 0.85 * BASE["sharpness"] else []
    return bad + ([f"{speed:.2f} GPU seconds a second of speech, so the cost estimates are too low"] if speed > MAX_SPEED else [])


def setup(folder, store=None, typed=""):
    """Each step runs once, and only if the one before it worked."""
    cost.require_proof()                     # before anything else, even before B2 is used
    store, done = store or cost.B2(), app_value("DONE", MODEL_FILE)
    ears = voice.Ears()                             # before it's counted, so a missing model costs nothing
    cost.claim_setup(store, typed)                  # counted at its full limit from here, whatever happens
    booth = voice.Booth(None, None)
    takes, renders = [(n, text.voice_text(LINE.format(n)), SEED) for n in NAMES], []
    with booth.app() as app:
        with booth.parts.volume().batch_upload(force=True) as up:
            for name in app_value("REF_FILES"):
                up.put_file(str(Path(folder) / name), f"/refs/{name}")
        voice.say("the voice files are on the volume")
        built = booth.parts.image().build(app)
        voice.say("the image is built")
        with booth.sandbox(lambda n: booth.parts.model_sandbox(app, built, n), cost.MODEL_SECONDS, charged=False) as box:
            if done not in "".join(box.stdout).splitlines() or box.wait(raise_on_termination=False) != 0:
                raise voice.Stop(5, "the model or a voice file on the volume isn't the approved one")
        voice.say("the model and voice files on the volume are the approved ones")
        began = time.time()
        with booth.sandbox(lambda n: booth.parts.gpu_sandbox(app, built, n, time.time() + n), cost.PARITY_SECONDS, charged=False) as box:
            got = dict(voice.talk(box, takes, renders))
        gpu = time.time() - began
        image = built.object_id
    wavs = [got.get(n) for n in NAMES]
    speech = sum(len(sound.read_wav(w)) / sound.SR for w in wavs if w)
    if not speech:
        raise voice.Stop(1, "parity: no take was made")
    speed, m = sum(renders) / speech, measure(wavs, ears)
    voice.say(m, f"GPU Sandbox open for {gpu:.0f} s, {speed:.2f} GPU seconds a second of speech")
    bad = parity_problems(m, speed)
    if bad:
        raise voice.Stop(1, "parity: " + "; ".join(bad))
    store.call("PUT", voice.IMAGE_KEY, body=json.dumps({"image": image, "build": voice.BUILD}).encode())
    voice.saved_image(store)                        # read it back: daily jobs need exactly this
    voice.say("PARITY PASS. The image is saved for daily jobs, and nothing is still running")


def main():
    voice.end_on_signals()
    try:
        command, folder = sys.argv[1:]
        {"refs": lambda: refs(folder), "setup": lambda: setup(folder, typed=os.environ.get("SETUPS_COUNTED", "").strip())}[command]()
        return 0
    except (voice.Stop, cost.CostStop) as e:
        voice.say("STOP:", e)
    except voice.Lost:
        voice.say("STOP: Modal's Sandbox ended early. It isn't tried again")
    except Exception as e:                          # never a traceback: its text could hold private data
        voice.say("STOP: unexpected", type(e).__name__)
    return 1


if __name__ == "__main__":
    voice.hide_other_output()
    sys.exit(main())
