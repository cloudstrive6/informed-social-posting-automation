"""Flat space voice: script in, finished narration and word times out, or a clear stop. Never another voice.

  python python/flat_voice.py --script script.json --work <private dir> --out narration.wav --timing timing.json
  add --text-only to check just the words: nothing is loaded, started or paid for
  python python/flat_voice.py --hear final.mp4 --script script.json --report hear.json [--narration narration.wav]
                              checks a finished video's words, and that the checked narration is exactly what's in it (no keys)

Each round of takes runs in its own temporary Modal app, with one GPU Sandbox that Modal ends by itself after a set time
(modal_apps/flat_voice.py). Nothing stays deployed. Takes are kept in memory here, so no take is written to this disk.
Each chunk gets 2 takes a round, for at most 3 rounds. The log has chunk numbers, checks and scores, but never words, and
nothing Modal prints. <work>/text_report.json and .txt tell a script writer exactly what to change and how.
<work>/problems.json lists the words only, and <work>/voice.json has the numbers.

Exit codes: 2 words or names, 3 no good takes, 4 cost limit, 5 Modal, 6 the finished narration or video failed, 1 anything else.
"""
import argparse
import contextlib
import hashlib
import importlib.util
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

import flat_voice_cost as cost
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing

BUILD = "2-7936080b-f0dee2d5-da3ce9e0-86478e40-cfg2.0-steps10"      # must match the two files in modal_apps that name it
IMAGE_KEY = "flat-voice/image.json"                                 # the built image's ID, saved by setup in private B2
WHISPER, WHISPER_REV = "mobiuslabsgmbh/faster-whisper-large-v3-turbo", "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf"
REF_HZ = 500 / 3                                  # the approved voice's median pitch
TAKES, ROUNDS, WPM, JOIN_MAX = 2, 3, 163.0, 3.0
PITCH_MAX, SPEED = 3.0, (140, 290)                # semitones from the master, words a minute in a raw take
PAUSE_MIN, HISS_MIN = 0.04, -27.0                 # seconds of real silence; dB of a first F, S, SH or TH against its vowel
SHARP_MIN, TEMPO = 0.90, (0.90, 1.10)
LEAD, TAIL, GAP_SCENE, GAP_CHUNK = 0.12, 0.30, 0.55, 0.32
REBUILDS = 3                                      # times the finished narration may be put together with other good takes
MAX_TAKE_BYTES = 18_000_000                       # 90 seconds of sound, which is also read_wav's limit
HISS = re.compile(r"(?!(?:the|this|that|these|those|they|them|their|there|then|than|though|thus|sure|sugar)\b)(?:f|th|sh|s(?=[aeiouy]|t))")


class Stop(Exception):
    def __init__(self, code, why):
        super().__init__(why)
        self.code = code


class WrongChunks(Exception):
    """Chunks whose words are wrong in the finished sound: {take name: problems}."""
    def __init__(self, takes):
        super().__init__(f"{len(takes)} chunks are wrong in the finished sound")
        self.takes = takes


LOG = None


def say(*a):
    print("voice:", *a, file=LOG or sys.stdout, flush=True)


def hide_other_output():
    """From here on, only say() can reach the log. Everything else goes nowhere: Modal's messages, warnings and errors from
    any package, and Python's own tracebacks. They could show the Modal account's name."""
    global LOG
    sys.stdout.flush()
    LOG = os.fdopen(os.dup(1), "w", encoding="utf-8")
    nowhere = os.open(os.devnull, os.O_WRONLY)
    os.dup2(nowhere, 1)
    os.dup2(nowhere, 2)


def end_on_signals():
    """A cancelled job still runs its clean-up. SIGINT is included, because Modal's client hides KeyboardInterrupt. Only the
    first signal counts: GitHub sends a second one 7.5 s later, which mustn't interrupt the clean-up."""
    seen = []

    def end(*_):
        if not seen:
            seen.append(1)
            sys.exit(1)
    for name in ("SIGTERM", "SIGINT"):
        signal.signal(getattr(signal, name), end)


# ---------------------------------------------------------------- Modal

def modal_parts():
    """modal_apps/flat_voice.py. It has another module name here, because this file is also called flat_voice."""
    path = Path(__file__).resolve().parent.parent / "modal_apps" / "flat_voice.py"
    spec = importlib.util.spec_from_file_location("flat_voice_modal", path)
    sys.modules["flat_voice_modal"] = module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def saved_image(store):
    """The image setup built. Daily jobs never build one."""
    d = json.loads(store.call("GET", IMAGE_KEY) or b"null")
    if not isinstance(d, dict) or d.get("build") != BUILD or not re.fullmatch(r"im-[A-Za-z0-9]{22}", str(d.get("image"))):
        raise Stop(5, "setup hasn't saved a usable image for this build")
    return d["image"]


class Lost(Exception):
    """The Sandbox ended, or its answers stopped, before every take was made."""


class Booth:
    """Temporary apps, each with one Sandbox. `image` is a built image's ID, or a function that builds one in the app."""

    def __init__(self, guard, image):
        import modal
        self.modal, self.parts = modal, modal_parts()
        self.guard, self.image = guard, image
        folder = os.environ.get("RUNNER_TEMP")
        self.note = Path(folder) / "flat-voice-app" if folder else None      # the app's ID, for the workflow's clean-up step

    @contextlib.contextmanager
    def app(self):
        """Modal stops a temporary app when this block ends, or when it loses touch with this program. It's never detached."""
        app, done = self.modal.App(self.parts.NAME), False
        try:
            with app.run():
                if self.note:
                    self.note.write_text(app.app_id or "", encoding="utf-8")
                yield app
                done = True
            if self.note:
                self.note.unlink(missing_ok=True)
        except (Stop, Lost, cost.CostStop):
            raise
        except Exception as e:                      # never its text: that could show the account's name
            raise Stop(5, "Modal's " + ("sign-in was refused" if type(e).__name__ == "AuthError" else "app couldn't start or run")) from None
        if not done:                                # app.run() can hide an interruption and carry on from here
            raise Stop(5, "the job was interrupted")

    @contextlib.contextmanager
    def sandbox(self, make, seconds, charged=True):
        """Starts one Sandbox. Its whole lifetime is set aside first. However this block ends, the Sandbox is stopped, and
        its time is counted: the real time if Modal confirms its end, otherwise its whole lifetime."""
        held = cost.set_aside(seconds)
        if charged:
            self.guard.hold(held)
        box, ended, began = None, False, time.time()
        try:
            box = make(seconds)
            yield box
        finally:                                    # also runs for SystemExit and KeyboardInterrupt
            try:
                if box is not None:
                    box.terminate(wait=True)
                    ended = True
            except Exception:
                say("Modal didn't confirm that its Sandbox ended, so its whole lifetime counts as used")
            finally:
                if charged:
                    spent = min(held, time.time() - began + cost.OVERRUN) if ended else held
                    self.guard.settle(max(spent, 0), held)

    def record(self, takes):
        """One round. `takes` is [(name, words, seed)]. Yields (name, WAV bytes or None). Raises Lost if the Sandbox ends early."""
        seconds = cost.lifetime([len(w.split()) for _, w, _ in takes])
        with self.app() as app:
            built = self.image(app) if callable(self.image) else self.modal.Image.from_id(self.image)
            with self.sandbox(lambda n: self.parts.gpu_sandbox(app, built, n, time.time() + n), seconds) as box:
                yield from talk(box, takes)


def replies(box):
    """The worker's output, one JSON object per line. It may arrive in pieces. It ends when the Sandbox does."""
    left = ""
    for piece in box.stdout:
        *rows, left = (left + piece).split("\n")
        for row in rows:
            if row.startswith("{"):
                yield json.loads(row)


def talk(box, takes, renders=None):
    """Approves this Sandbox's first start only, then asks for one take at a time. A second start is never approved.
    `renders` collects the GPU seconds of each take."""
    out = replies(box)

    def send(**row):
        box.stdin.write(json.dumps(row) + "\n")
        box.stdin.drain()

    def get(*keys):
        try:
            row = next(out, None)
        except Exception:
            row = None
        if not isinstance(row, dict) or not any(k in row for k in keys):      # ended, unclear, or a second start
            raise Lost("load" if isinstance(row, dict) and "load_failed" in row else "")
        return row

    try:
        send(approve=str(get("boot")["boot"]))
        if get("ready").get("build") != BUILD:
            raise Stop(5, "the worker isn't the approved voice")
        for n, (name, words, seed) in enumerate(takes):
            send(n=n, text=words, seed=seed)
            row = get("wav_sha", "failed")
            if row.get("n") != n:
                raise Stop(5, "the worker's answer isn't for this take")
            if "failed" in row:                     # one bad or slow take fails by itself, and is never asked for again
                yield name, None
                continue
            data = box.filesystem.read_bytes(f"/tmp/takes/{n}.wav")
            if (row.get("seed") != seed or row.get("text_sha") != hashlib.sha256(words.encode()).hexdigest()
                    or len(data) > MAX_TAKE_BYTES or row.get("wav_sha") != hashlib.sha256(data).hexdigest()):
                raise Stop(5, "the worker's answer isn't for this take")
            if renders is not None:
                renders.append(float(row["render_s"]))
            yield name, data
    except (Stop, Lost):
        raise
    except Exception:
        raise Lost("") from None


# ---------------------------------------------------------------- one take

class Ears:
    """Whisper on the processor, with one guess per word (greedy), like the tested prototype."""

    def __init__(self):
        from faster_whisper import WhisperModel
        path = os.environ.get("FLAT_VOICE_WHISPER")
        if not path:
            from huggingface_hub import snapshot_download
            path = snapshot_download(WHISPER, revision=WHISPER_REV)
        self.model = WhisperModel(path, device="cpu", compute_type="int8", cpu_threads=4)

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


def word_problems(chunk, heard):
    """The same strict check for every take, and for every chunk of the finished sound."""
    bad, match = text.compare(chunk["text"], heard)
    n = text.changes(chunk["text"], heard)
    return bad + ([f"words differ in {n} places"] if n else []), match


def check_take(chunk, y, ears):
    y16 = sound.to16(y)
    heard, words = ears.hear(y16)
    bad, match = word_problems(chunk, heard)
    on, off, tail, head = sound.edges(y)
    if tail > -30:
        bad.append(f"cut off at the end ({tail:.0f} dB)")
    if head > -20:
        bad.append(f"starts with the sound already on ({head:.0f} dB)")
    hz = sound.pitch(y16)
    st = 12 * math.log2(hz / REF_HZ) if hz > 0 else 99.0
    if not abs(st) <= PITCH_MAX:
        bad.append(f"pitch {st:+.1f} semitones from the master")
    wpm = 60 * len(text.norm(chunk["text"])) / max(.1, off - on)
    if not SPEED[0] <= wpm <= SPEED[1]:
        bad.append(f"speed {wpm:.0f} words a minute")
    warn = []
    try:
        more, warn = sound_marks(chunk, timing.align(chunk["said"], words), y)
        bad += more
    except timing.TimingProblem as e:
        bad.append(str(e))
    return {"chunk": chunk["n"], "ok": not bad, "problems": bad, "warnings": warn, "st": round(st, 2), "wpm": round(wpm),
            "match": round(match, 3), "on": on, "off": off}


def choose(res, ns):
    """The chain of good takes with the smallest total pitch change, and every neighbouring pair with no takes within
    JOIN_MAX. After a gap it starts again from the next chunk, so one round can fix every gap. Returns (chain or None, pairs)."""
    pools = [sorted(f for f, r in res.items() if r["chunk"] == n and r["ok"]) for n in ns]
    assert all(pools), "a chunk has no good take"
    start = lambda pool: {f: (abs(res[f]["st"]) * .1, [f]) for f in pool}
    best, gaps = start(pools[0]), []
    for i, pool in enumerate(pools[1:], 1):
        nxt = {}
        for f in pool:
            opts = [(c + abs(res[f]["st"] - res[path[-1]]["st"]), path + [f]) for c, path in best.values()
                    if abs(res[f]["st"] - res[path[-1]]["st"]) <= JOIN_MAX]
            if opts:
                nxt[f] = min(opts, key=lambda x: x[0])
        if not nxt:
            gaps.append((ns[i - 1], ns[i]))
            nxt = start(pool)
        best = nxt
    return (None if gaps else min(best.values(), key=lambda x: x[0])[1]), gaps


def review(res, ns):
    """(chain or None, chunks with no good take, neighbours too far apart). Neighbours are checked even while other chunks
    are missing, so one round can fix both. Waiting for the missing ones first wastes rounds: in a simulation, a 60-chunk
    long video then passed 71% of the time instead of 95%."""
    missing = [n for n in ns if not any(r["ok"] and r["chunk"] == n for r in res.values())]
    if not missing:
        path, gaps = choose(res, ns)
        return path, [], gaps
    gaps, run = [], []
    for n in ns + [None]:
        if n is None or n in missing:
            gaps += choose(res, run)[1] if run else []
            run = []
        else:
            run.append(n)
    return None, missing, gaps


def make_takes(chunks, booth, ears, finish):
    """Up to 3 rounds of 2 takes. `finish` puts the chosen takes together and checks them. If it finds a wrong chunk, that take
    is dropped and the other good takes are tried. New ones are only made if those don't fit and there's a round left.
    Returns (what finish returned, results, chosen takes, rounds)."""
    res, sounds, todo, lost, builds, ns = {}, {}, [c["n"] for c in chunks], 0, 0, [c["n"] for c in chunks]
    failed = {"ok": False, "warnings": [], "st": 0.0}
    for rnd in range(1, ROUNDS + 1):
        wanted = [(n, f"c{n:03d}_s{1000 * rnd + k}", text.voice_text(chunks[n]["text"]), 1000 * rnd + k) for n in todo for k in range(TAKES)]
        chunk_of, made = {name: n for n, name, _, _ in wanted}, []
        while len(made) < len(wanted):
            before = len(made)
            try:
                with contextlib.closing(booth.record([w[1:] for w in wanted[before:]])) as takes:      # always cleaned up at once
                    for name, data in takes:
                        made.append((name, data))
            except Lost as e:                       # one Sandbox may be lost in a whole job, and only missing takes are asked for
                lost += 1
                if lost > 1 or str(e) == "load":
                    raise Stop(5, "the voice didn't load" if str(e) == "load" else "Modal's Sandbox ended early more than once") from None
                say("Modal's Sandbox ended early; making only the missing takes in one new one")
                if len(made) < len(wanted):         # the take being made may be what ended it, so it isn't asked for again
                    made.append((wanted[len(made)][1], None))
        while made:
            name, data = made.pop(0)
            n = chunk_of[name]
            try:
                y = sound.read_wav(data) if data is not None else None
            except ValueError:
                y = None
            why = "no take was made" if data is None else "the sound can't be used"
            res[name] = check_take(chunks[n], y, ears) if y is not None else {**failed, "chunk": n, "problems": [why]}
            if res[name]["ok"]:
                sounds[name] = y.astype("float32")
            say(name, "passes" if res[name]["ok"] else "fails: " + "; ".join(res[name]["problems"]))
        path, missing, gaps = review(res, ns)
        say(f"round {rnd}: {sum(x['ok'] for x in res.values())} of {len(res)} takes pass; chunks with no good take {missing}; neighbours too far apart {gaps}")
        while path:
            builds += 1
            try:
                return finish(path, res, sounds), res, path, rnd
            except WrongChunks as e:
                for name, why in e.takes.items():
                    res[name].update(ok=False, problems=[f"in the finished sound: {'; '.join(why)}"])
                    say(name, "fails in the finished sound:", "; ".join(why))
                if builds >= REBUILDS:
                    raise Stop(6, f"chunks were still wrong after the finished sound was put together {REBUILDS} times") from None
            path, missing, gaps = review(res, ns)
        todo = sorted(set(missing) | {n for g in gaps for n in g})
    raise Stop(3, f"no good takes, or none that fit together, for chunks {todo} after {ROUNDS} rounds")


# ---------------------------------------------------------------- the finished narration

def build(chunks, path, res, sounds):
    """Joins the chosen takes, sets the pace and finishes with Fix A. Returns (sound, raw speech, each chunk's place, pace)."""
    segs, words = [], 0
    for c, f in zip(chunks, path, strict=True):
        y = sounds[f].astype("float64")
        s = y[int(max(0.0, res[f]["on"] - .05) * sound.SR):int(min(len(y) / sound.SR, res[f]["off"] + .08) * sound.SR)].copy()
        n, m = int(.006 * sound.SR), int(.02 * sound.SR)
        s[:n] *= np.linspace(0, 1, n)
        s[-m:] *= np.linspace(1, 0, m)
        segs.append(s)
        words += len(c["text"].split())
    gap = [GAP_SCENE if a["scene"] != b["scene"] else GAP_CHUNK for a, b in zip(chunks, chunks[1:])]
    speech = sum(map(len, segs)) / sound.SR
    tempo = min(TEMPO[1], max(TEMPO[0], speech / max(1.0, 60 * words / WPM - sum(gap))))
    parts, places, at = [np.zeros(int(LEAD * sound.SR))], [], int(LEAD * sound.SR)
    for i, s in enumerate(segs):
        s = sound.stretch(s, tempo)
        places.append((at / sound.SR, (at + len(s)) / sound.SR))
        parts += [s, np.zeros(int((gap[i] if i < len(gap) else TAIL) * sound.SR))]
        at += len(parts[-1]) + len(s)
    whole = 3 * sound.FRAME                         # a multiple of 3 frames (0.05 s) is exact in seconds as well
    y = np.concatenate(parts + [np.zeros(-at % whole)])
    tone = np.convolve(np.random.default_rng(5).standard_normal(len(y)), np.ones(24) / 24, "same")
    y = y + tone / np.sqrt(np.mean(tone ** 2)) * 10 ** (-72 / 20)      # faint room tone, so gaps are never digital silence
    raw = np.concatenate([x for s in segs for x in (s, np.zeros(int(.2 * sound.SR)))])
    return sound.master(y), raw, places, tempo


def word_times(script, chunks, places, y, heard):
    """timing.json's content: each script word's times, from the finished sound."""
    scenes = [{"id": s["id"], "words": []} for s in script["scenes"]]
    for c, (a, b) in zip(chunks, places, strict=True):
        for w, (s, e) in zip(c["words"], timing.chunk_times(c, heard, y, a, b)[0], strict=True):
            scenes[c["scene"]]["words"].append({"w": w, "start": round(s, 3), "end": round(e, 3)})
    for s in scenes:
        s.update(start=s["words"][0]["start"], end=s["words"][-1]["end"])
    return {"fps": 60, "duration": round(len(y) / sound.SR, 2),
            "scenes": [{k: s[k] for k in ("id", "start", "end", "words")} for s in scenes]}


def wrong_chunks(chunks, path, places, y, ears):
    """Each chunk of the finished sound on its own, with a take's word check. The whole file is checked afterwards too, but
    Whisper's wording changes more there, so it can't be held to this rule without stopping good narrations."""
    bad = {}
    for c, name, (a, b) in zip(chunks, path, places, strict=True):
        clip = y[int(max(0.0, a - 0.1) * sound.SR):int((b + 0.1) * sound.SR)]      # only silence is added: the gaps are longer
        problems, _ = word_problems(c, ears.hear(sound.to16(clip))[0])
        if problems:
            bad[name] = problems
    return bad


def finish(script, chunks, path, res, sounds, ears):
    y, raw, places, tempo = build(chunks, path, res, sounds)
    y = (np.round(y * 2 ** 23) / 2 ** 23)           # as it will be in the 24-bit file
    bad = wrong_chunks(chunks, path, places, y, ears)
    if bad:
        raise WrongChunks(bad)
    whole = " ".join(c["text"] for c in chunks)
    heard, words = ears.hear(sound.to16(y))
    bad, match = text.compare(whole, heard)
    kept = sound.sharpness(y) / sound.sharpness(raw)
    level, peak = sound.lufs(y), 20 * math.log10(sound.true_peak(y))
    if not kept >= SHARP_MIN:
        bad.append(f"sharpness {kept:.2f}")
    if not abs(level - sound.LUFS) <= 0.2 or not peak <= sound.CEILING_DB:
        bad.append(f"loudness {level:.1f} LUFS, true peak {peak:.2f} dB")
    times = None
    try:
        times = word_times(script, chunks, places, y, words)
        bad += timing.check(script, times, len(y), y)
    except timing.TimingProblem as e:
        bad.append(str(e))
    joins = [abs(res[b]["st"] - res[a]["st"]) for a, b in zip(path, path[1:])]
    n = sum(len(c["text"].split()) for c in chunks)
    report = {"seconds": len(y) / sound.SR, "wpm": round(60 * n / (len(y) / sound.SR)), "tempo": round(tempo, 3), "sharpness_kept": round(kept, 3),
              "match": round(match, 4), "lufs": round(level, 2), "true_peak_db": round(peak, 2), "biggest_join_st": round(max(joins, default=0), 2),
              "takes_made": len(res), "takes_passed": sum(r["ok"] for r in res.values()), "warnings": sum(len(res[f]["warnings"]) for f in path)}
    say(json.dumps(report))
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


def run(args):
    work, out, times = Path(args.work), Path(args.out or ""), Path(args.timing or "")
    work.mkdir(parents=True, exist_ok=True)
    for old in ("problems.json", "text_report.json", "text_report.txt"):      # from an earlier check of this script
        (work / old).unlink(missing_ok=True)
    script = load_script(args.script)
    try:
        chunks = text.chunks([s["text"] for s in script["scenes"]])
    except text.TextProblem as e:
        text_report(work, script, e)
        kinds = {k: sum(x == k for x, _ in e.items) for k, _ in e.items}
        raise Stop(2, f"the voice can't read some words: {kinds}. What to change is in text_report.json and text_report.txt") from None
    say(f"{len(chunks)} chunks, {sum(len(c['text'].split()) for c in chunks)} words")
    if args.text_only:
        (work / "text_report.json").write_text(json.dumps({"ok": True, "changes": []}), encoding="utf-8")
        return
    if not args.out or not args.timing or out.exists() or times.exists():
        raise Stop(1, "--out and --timing are needed, and neither file may exist yet")
    t = time.time()
    ears = Ears()                                   # before anything paid for, so a missing model costs nothing
    guard = cost.Guard(script["kind"])
    booth = Booth(guard, saved_image(guard.store))
    done, res, path, rounds = make_takes(chunks, booth, ears, lambda p, r, s: finish(script, chunks, p, r, s, ears))
    y, words, report = done
    report.update(rounds=rounds, gpu_seconds=round(guard.used), highest_cost=cost.usd(guard.used), minutes=round((time.time() - t) / 60, 1))
    write_outputs(y, words, out, times)
    (work / "voice.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    say(f"done in {report['minutes']} min, {report['gpu_seconds']} GPU seconds, at most {report['highest_cost']}")


def hear_video(video, script, ears):
    """Every word in a finished video's own sound, music and effects included, compared with the script. The whole soundtrack
    is split between the script's chunks, with nothing left out, and each part gets a take's strict check. The whole file
    gets the usual check too. Returns (problems, how many chunks there were)."""
    try:
        chunks = text.chunks([s["text"] for s in script["scenes"]])
    except text.TextProblem:
        return ["the script has words the voice can't read"], 0
    y = sound.from_video(video)
    heard, words = ears.hear(sound.to16(y))
    bad = [f"whole video: {p}" for p in text.compare(" ".join(c["text"] for c in chunks), heard)[0]]
    try:
        rough = timing.align([r for c in chunks for r in c["said"]], words)
    except timing.TimingProblem as e:
        return bad + [str(e)], len(chunks)
    spans, at = [], 0
    for c in chunks:
        spans.append((rough[at][0], rough[at + len(c["said"]) - 1][1]))
        at += len(c["said"])
    cuts = [0.0] + [(a[1] + b[0]) / 2 for a, b in zip(spans, spans[1:])] + [len(y) / sound.SR]
    for c, a, b in zip(chunks, cuts, cuts[1:]):
        if b - a < 0.2:
            bad.append(f"chunk {c['n']}: not found")
            continue
        bad += [f"chunk {c['n']}: {p}" for p in word_problems(c, ears.hear(sound.to16(y[int(a * sound.SR):int(b * sound.SR)]))[0])[0]]
    return bad, len(chunks)


def run_hear(args):
    """Uses no keys, and starts nothing. The report is always for the exact file it heard."""
    video, report = Path(args.hear), Path(args.report or "")
    if not args.report or args.out or args.timing or args.work or args.text_only:
        raise Stop(1, "--hear needs only --script and --report, and can have --narration")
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
    heard, n = hear_video(video, script, Ears())
    problems += heard
    if sha() != before:
        problems.append("the video changed while it was being checked")
    part = report.with_name(report.name + ".part")
    part.write_text(json.dumps({"ok": not problems, "problems": problems, "sha256": before}), encoding="utf-8")
    os.replace(part, report)
    say(f"heard {n} chunks: " + ("every word matches" if not problems else f"{len(problems)} problems"))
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
    ap = argparse.ArgumentParser(description="Flat space voice")
    ap.error = lambda _: (say("STOP: the command's arguments are wrong"), sys.exit(1))
    ap.add_argument("--script", required=True)
    for a in ("--work", "--out", "--timing", "--hear", "--report", "--narration"):
        ap.add_argument(a)
    ap.add_argument("--text-only", action="store_true")
    args = ap.parse_args(argv)
    end_on_signals()
    try:
        if args.hear:
            run_hear(args)
        elif args.work and not args.report and not args.narration:
            run(args)
        else:
            raise Stop(1, "--work is needed, unless you use --hear")
        return 0
    except Stop as e:
        code, why = e.code, str(e)
    except cost.CostStop as e:
        code, why = 4, f"cost guard: {e}"
    except Lost:
        code, why = 5, "Modal's Sandbox ended early"
    except Exception as e:                          # never a traceback: its text could hold script words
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
