"""Flat space voice: script in, finished narration and word times out, or a clear stop. Never another voice.

  python python/flat_voice.py --script script.json --work <private dir> --out narration.wav --timing timing.json
  add --text-only to check just the words: nothing is loaded, sent or paid for

Takes come from this repo's own Modal app (modal_apps/flat_voice.py) and stay in memory, so no take is ever written to
disk. Each chunk gets 2 takes a round, for at most 3 rounds. The log has chunk numbers, checks and scores, but never words.
<work>/problems.json lists any words the voice may not read; <work>/voice.json has the numbers.

Exit codes: 2 words or names, 3 no good takes, 4 cost limit, 5 Modal, 6 the finished narration failed, 1 anything else.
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

import flat_voice_cost as cost
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing

BUILD = "1-7936080b-f0dee2d5-da3ce9e0-86478e40-cfg2.0-steps10"      # must match modal_apps/flat_voice.py
APP, CLS = "informed-flat-voice", "Voice"
WHISPER, WHISPER_REV = "mobiuslabsgmbh/faster-whisper-large-v3-turbo", "0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf"
REF_HZ = 500 / 3                                  # the approved voice's median pitch
TAKES, ROUNDS, WPM, JOIN_MAX = 2, 3, 163.0, 3.0
PITCH_MAX, SPEED = 3.0, (140, 290)                # semitones from the master, words a minute in a raw take
PAUSE_MIN, HISS_MIN = 0.04, -27.0                 # seconds of real silence; dB of a first F, S, SH or TH against its vowel
SHARP_MIN, TEMPO = 0.90, (0.90, 1.10)
LEAD, TAIL, GAP_SCENE, GAP_CHUNK = 0.12, 0.30, 0.55, 0.32
CALL_WAIT = 1800                                  # seconds to wait for one take, including a queue behind another video
HISS = re.compile(r"(?!(?:the|this|that|these|those|they|them|their|there|then|than|though|thus|sure|sugar)\b)(?:f|th|sh|s(?=[aeiouy]|t))")


class Stop(Exception):
    def __init__(self, code, why):
        super().__init__(why)
        self.code = code


def say(*a):
    print("voice:", *a, flush=True)


# ---------------------------------------------------------------- Modal

class Modal:
    """One take per call. A failed call gets one more try. A timeout never does, because it may have cost money."""

    def __init__(self, guard):
        import modal
        self.guard, self.voice = guard, modal.Cls.from_name(APP, CLS)()

    def take(self, words, seed):
        est = cost.estimate(len(words.split()))
        for attempt in (1, 2):
            self.guard.ready(est, again=attempt == 2)
            call = None
            try:
                call = self.voice.say.spawn(words, seed)
                got = call.get(timeout=CALL_WAIT)
                render, load = float(got["render_s"]), float(got["load_s"])
                if not (0 <= render <= 3600 and 0 <= load <= 3600):
                    raise ValueError("bad numbers")
            except Exception as e:
                self.guard.spend(cost.FAILED_CALL_SECONDS, est)
                timed_out = any("timeout" in c.__name__.lower() for c in type(e).__mro__)
                say(f"call failed ({type(e).__name__}), try {attempt}")
                if call is not None:
                    try:
                        call.cancel()
                    except Exception:
                        pass
                if timed_out or attempt == 2:
                    raise Stop(5, "Modal didn't return a take" + (" in time; it may have cost money, so it isn't tried again" if timed_out else "")) from None
                continue
            self.guard.spend(render, est)
            if got.get("build") != BUILD or got.get("seed") != seed or got.get("text_sha") != hashlib.sha256(words.encode()).hexdigest():
                raise Stop(5, "Modal's answer isn't from the approved voice, or isn't for this take")
            return got["wav"], load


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


def check_take(chunk, y, ears):
    y16 = sound.to16(y)
    heard, words = ears.hear(y16)
    bad, match = text.compare(chunk["text"], heard)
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


def make_takes(chunks, modal, guard, ears):
    """Up to 3 rounds of 2 takes. Returns (chosen take names, results, sounds, rounds)."""
    res, sounds, todo = {}, {}, [c["n"] for c in chunks]
    for rnd in range(1, ROUNDS + 1):
        guard.hold(cost.ROUND_SECONDS + sum(TAKES * cost.estimate(len(text.voice_text(chunks[n]["text"]).split())) for n in todo))
        made, load = [], 0.0
        try:
            for n in todo:
                for k in range(TAKES):
                    seed = 1000 * rnd + k
                    wav, load_s = modal.take(text.voice_text(chunks[n]["text"]), seed)
                    made.append((n, f"c{n:03d}_s{seed}", wav))
                    load = max(load, load_s)
        finally:                                    # the container's start, model load and idle wait were paid for too
            guard.spend(min(cost.ROUND_SECONDS, load + 25) if made else cost.ROUND_SECONDS, 0)
            guard.release()
        while made:
            n, name, wav = made.pop(0)
            try:
                y = sound.read_wav(wav)
            except ValueError:
                y = None
            res[name] = (check_take(chunks[n], y, ears) if y is not None else
                         {"chunk": n, "ok": False, "problems": ["the sound can't be used"], "warnings": [], "st": 0.0})
            if res[name]["ok"]:
                sounds[name] = y.astype("float32")
            say(name, "passes" if res[name]["ok"] else "fails: " + "; ".join(res[name]["problems"]))
        path, missing, gaps = review(res, [c["n"] for c in chunks])
        say(f"round {rnd}: {sum(r['ok'] for r in res.values())} of {len(res)} takes pass; chunks with no good take {missing}; neighbours too far apart {gaps}")
        if path:
            return path, res, sounds, rnd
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


def finish(script, chunks, path, res, sounds, ears):
    y, raw, places, tempo = build(chunks, path, res, sounds)
    y = (np.round(y * 2 ** 23) / 2 ** 23)           # as it will be in the 24-bit file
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


def run(args):
    work, out, times = Path(args.work), Path(args.out or ""), Path(args.timing or "")
    work.mkdir(parents=True, exist_ok=True)
    script = load_script(args.script)
    try:
        chunks = text.chunks([s["text"] for s in script["scenes"]])
    except text.TextProblem as e:
        (work / "problems.json").write_text(json.dumps([{"problem": k, "word": w} for k, w in dict.fromkeys(e.items)], indent=1), encoding="utf-8")
        kinds = {k: sum(x == k for x, _ in e.items) for k, _ in e.items}
        raise Stop(2, f"the voice can't read some words: {kinds}. The list is in problems.json; change them or choose another topic") from None
    say(f"{len(chunks)} chunks, {sum(len(c['text'].split()) for c in chunks)} words")
    if args.text_only:
        return
    if not args.out or not args.timing or out.exists() or times.exists():
        raise Stop(1, "--out and --timing are needed, and neither file may exist yet")
    t = time.time()
    ears = Ears()                                   # before any paid call, so a missing model costs nothing
    guard = cost.Guard(script["kind"])
    path, res, sounds, rounds = make_takes(chunks, Modal(guard), guard, ears)
    y, words, report = finish(script, chunks, path, res, sounds, ears)
    report.update(rounds=rounds, gpu_seconds=round(guard.used), usd_estimate=cost.usd(guard.used), minutes=round((time.time() - t) / 60, 1))
    write_outputs(y, words, out, times)
    (work / "voice.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    say(f"done in {report['minutes']} min, about {report['gpu_seconds']} GPU seconds (${report['usd_estimate']})")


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
        for a, b in parts:
            os.replace(a, b)
    finally:
        for a, _ in parts:
            a.unlink(missing_ok=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Flat space voice")
    for a in ("--script", "--work"):
        ap.add_argument(a, required=True)
    for a in ("--out", "--timing"):
        ap.add_argument(a)
    ap.add_argument("--text-only", action="store_true")
    args = ap.parse_args(argv)
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))      # a cancelled job still runs the clean-up
    try:
        run(args)
        return 0
    except Stop as e:
        code, why = e.code, str(e)
    except cost.CostStop as e:
        code, why = 4, f"cost guard: {e}"
    except Exception as e:                          # never a traceback: its text could hold script words
        tb = e.__traceback__
        while tb.tb_next:
            tb = tb.tb_next
        code, why = 1, f"unexpected {type(e).__name__} at {Path(tb.tb_frame.f_code.co_filename).name}:{tb.tb_lineno}"
    say("STOP:", why)
    alert(why)
    return code


if __name__ == "__main__":
    sys.exit(main())
