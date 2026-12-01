"""Tests for flat_mix.py: python python/flat_mix_test.py   (no network; every voice here is generated)

Every check that can block a video has a planted fault that must trigger it. The fault goes into a good mix's own parts.
"""
import contextlib
import copy
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import flat_mix as fm  # noqa: E402
import flat_mix_measure as me  # noqa: E402

SR, BREATH, CHEST, AIR = 48000, 0.003, 0.12, 0.5      # tuned to match the real narrator's sharpness (4.1) and tone


def fake_voice(seconds, seed=1, quiet=()):
    """Speech-like sound (voice pulses, moving formants, syllables, words and sentences). Returns (audio, scenes of word times)."""
    rng, n = np.random.default_rng(seed), round(seconds * 60) * 800
    t, level, scenes, at = np.arange(n) / SR, np.zeros(n), [], 0.17
    while at < seconds - 3.5:
        words = []
        for _ in range(int(rng.integers(8, 13))):
            start = at
            for _ in range(int(rng.integers(1, 4))):
                length = float(rng.uniform(0.14, 0.22))
                a, b = round(at * SR), round((at + length) * SR)
                loud = rng.uniform(0.75, 1.0) * next((g for p, q, g in quiet if p <= at < q), 1.0)
                level[a:b] = np.maximum(level[a:b], loud * np.sin(np.linspace(0, np.pi, b - a)) ** 0.6)
                at += length * 0.92
            words.append((round(start, 3), round(at, 3)))
            at += float(rng.uniform(0.02, 0.06))
            if at > seconds - 1.0:
                break
        scenes.append(words)
        at += float(rng.uniform(0.3, 0.45))
    hz = 120 + 14 * np.sin(2 * np.pi * 0.31 * t) + 8 * np.sin(2 * np.pi * 1.7 * t)
    phase = np.cumsum(hz) / SR
    x = np.diff(np.floor(phase), prepend=0.0) + BREATH * rng.standard_normal(n)
    x = signal.lfilter([1], [1, -0.97], x)
    out = np.zeros(n)
    for f, bw, g in ((160, 90, CHEST), (560, 80, 1.0), (1500, 110, 0.6), (2600, 160, 0.35), (3600, 250, AIR), (4800, 400, AIR), (6300, 500, AIR)):
        r = np.exp(-np.pi * bw / SR)
        out += g * signal.lfilter([1 - r], [1, -2 * r * np.cos(2 * np.pi * f / SR), r * r], x)
    out = signal.sosfilt(signal.butter(2, 80, "high", fs=SR, output="sos"), out) * level
    for _ in range(4):                                               # -16 LUFS with its highest peaks limited, like the real narration
        out *= 10 ** ((-16 - me.loudness(me.blocks(out, me.K_WEIGHT))) / 20)
        me.limit(out[:, None], -1.7)                                  # changes `out` too, because it shares its memory
    assert me.true_peak(out[:, None]) < -1.5
    return out, scenes


def write_piece(root, kind="short", day="2026-12-02", pid="S1-test", seconds=45.0, care=(-2,), hits=None, peak=0.62, quiet=(), seed=1, every=2.4):
    """A whole piece folder in the contract's format. care: scene numbers that are warnings."""
    voice, scenes = fake_voice(seconds, seed, quiet)
    care = {c % len(scenes) for c in care}
    folder = Path(root) / day / pid
    folder.mkdir(parents=True, exist_ok=True)
    sf.write(folder / "narration.wav", voice, SR, subtype="PCM_24")
    ids = [f"s{i + 1}" for i in range(len(scenes))]
    script = {"id": pid, "kind": kind, "scenes": [{"id": i, "text": "word " * len(w), "limits": [], "care": "warning" if k in care else "none"}
                                                  for k, (i, w) in enumerate(zip(ids, scenes))]}
    timing = {"fps": 60, "duration": len(voice) / SR, "scenes": [
        {"id": i, "start": w[0][0], "end": w[-1][1], "words": [{"w": "word", "start": a, "end": b} for a, b in w]} for i, w in zip(ids, scenes)]}
    if hits is None:
        free = [w for k, s in enumerate(scenes) if k not in care for w in s]
        top = min(free, key=lambda w: abs(w[0] - peak * seconds))[0]
        hits, t, kinds = [{"t": top, "kind": "peak", "weight": 1.0}], 0.0, ("label", "change", "reveal", "move")
        for k, w in enumerate(free):
            if w[1] - t > every and abs(w[1] - top) > 0.8:
                hits.append({"t": w[1], "kind": kinds[k % 4], "weight": 0.6})
                t = w[1]
    for name, data in (("script", script), ("timing", timing), ("hits", sorted(hits, key=lambda h: h["t"]))):
        (folder / f"{name}.json").write_text(json.dumps(data), encoding="utf-8")
    return folder


def run(folder, kind="short", mood="curious", script=True):
    """Runs the real command. Returns (exit code, report)."""
    args = ["flat_mix.py", "--kind", kind, "--mood", mood, "--out", str(folder / "mix.wav"), "--report", str(folder / "mix.json")]
    for name, file in (("narration", "narration.wav"), ("timing", "timing.json"), ("hits", "hits.json")) + ((("script", "script.json"),) if script else ()):
        args += [f"--{name}", str(folder / file)]
    old, sys.argv = sys.argv, args
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            code = fm.main()
    finally:
        sys.argv = old
    return code, json.loads((folder / "mix.json").read_text(encoding="utf-8"))


def edit(folder, name, change):
    path = folder / f"{name}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    path.write_text(json.dumps(change(data) or data), encoding="utf-8")


class Base(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="flat-mix-"))
        self.addCleanup(shutil.rmtree, self.root, True)

    def stops(self, folder, text, **more):
        (folder / "mix.wav").write_bytes(b"old")
        code, report = run(folder, **more)
        self.assertEqual(code, 1)
        self.assertIn(text, "; ".join(report["problems"]))
        self.assertNotIn("sha256", report)
        self.assertFalse((folder / "mix.wav").exists(), "a failed mix must leave no file behind")
        self.assertFalse((folder / "mix.wav.part").exists())


class GoodMixes(Base):
    def test_short_passes_and_repeats_exactly(self):
        f, sums = write_piece(self.root), []
        for _ in range(2):
            code, report = run(f)
            self.assertEqual((code, report["problems"]), (0, []))
            sums.append(hashlib.sha256((f / "mix.wav").read_bytes()).hexdigest())
        self.assertEqual(sums[0], sums[1])
        info, voice = sf.info(f / "mix.wav"), sf.info(f / "narration.wav")
        self.assertEqual((info.frames, info.samplerate, info.channels, info.subtype), (voice.frames, SR, 2, "PCM_24"))
        self.assertTrue(any(h["played"] and h["kind"] == "peak" for h in report["hits"]))

    def test_every_mood_and_both_sets(self):
        for i, mood in enumerate(fm.MOODS):
            for s in (1, 2):
                f = write_piece(self.root, pid=f"S{s}-{mood}", seconds=40 + 11 * i, seed=3 + i)
                code, report = run(f, mood=mood)
                self.assertEqual((code, report["problems"]), (0, []), (mood, s))

    def test_long_changes_mood_only_at_scenes(self):
        f = write_piece(self.root, "long", pid="L1-test", seconds=200, care=(6, -1), every=3.1)
        code, report = run(f, "long")
        self.assertEqual((code, report["problems"]), (0, []))
        pieces = [s["piece"] for s in report["sections"]]
        self.assertGreater(len({p for p in pieces if not p.startswith("careful")}), 1)
        starts = [s["start"] for s in json.loads((f / "timing.json").read_text())["scenes"]]
        for a, b in zip(report["sections"], report["sections"][1:]):
            if a["part"] in fm.MOODS and b["part"] in fm.MOODS:
                self.assertLess(min(abs(b["t"] - s) for s in starts), 1.2)

    def test_no_hits(self):
        code, report = run(write_piece(self.root, hits=[]))
        self.assertEqual((code, report["problems"]), (0, []))
        self.assertNotIn("peak_rise_1s", report)

    def test_quiet_words(self):
        """Words 6 dB quieter: the music stays clear of them, and an effect on one is softened or dropped."""
        quiet = ((8.0, 11.0, 0.5),)
        f = write_piece(self.root, seconds=50, quiet=quiet, care=())
        word = next(w for s in fake_voice(50, 1, quiet)[1] for w in s if 9.0 < w[0] < 10)
        edit(f, "hits", lambda h: h + [{"t": word[0], "kind": "reveal", "weight": 1.0}])
        code, report = run(f)
        self.assertEqual((code, report["problems"]), (0, []))
        self.assertGreaterEqual(report["effect_gap"], 10.0)
        self.assertGreaterEqual(report["closest_second"], 17.0)
        hit = next(h for h in report["hits"] if h["t"] == word[0])
        self.assertTrue(not hit["played"] or "softened" in hit["why"], hit)

    def test_very_quiet_words_stop_the_video(self):
        """Words 12 dB quieter for 3 s: no music level suits both them and the rest, so there's no mix."""
        f = write_piece(self.root, seconds=50, quiet=((8.0, 11.0, 0.25),), care=())
        code, report = run(f)
        self.assertEqual(code, 1)
        self.assertIn("music almost disappears", report["problems"])
        self.assertGreaterEqual(report["closest_second"], 17.0)
        self.assertFalse((f / "mix.wav").exists())
        self.assertNotIn("sha256", report)


class OutputFile(Base):
    """The output file and its hash. make_mix runs once for real, then its result is reused to save time."""

    def setUp(self):
        super().setUp()
        self.folder = write_piece(self.root)
        result = []
        real, save, replace = fm.make_mix, fm.sf.write, fm.os.replace

        def once(*args):
            if not result:
                result.append(real(*args))
            mix, report, parts = result[0]
            return mix, dict(report), parts
        fm.make_mix = once
        self.write, self.replace = save, replace

        def restore():
            fm.make_mix, fm.sf.write, fm.os.replace = real, save, replace
        self.addCleanup(restore)

    def digest(self):
        return hashlib.sha256((self.folder / "mix.wav").read_bytes()).hexdigest()

    def test_hash_is_of_the_saved_file(self):
        code, report = run(self.folder)
        self.assertEqual((code, report["sha256"]), (0, self.digest()))
        path = self.folder / "mix.wav"
        data = bytearray(path.read_bytes())
        data[len(data) // 2] ^= 1
        path.write_bytes(bytes(data))
        self.assertNotEqual(report["sha256"], self.digest())

    def test_hash_is_read_from_disk_after_saving(self):
        """If the file changes as it gets its final name, the hash must match the changed file, not the audio in memory."""
        def replace_then_change(temp, out):
            before.append(hashlib.sha256(Path(temp).read_bytes()).hexdigest())
            self.replace(temp, out)
            data = bytearray(Path(out).read_bytes())
            data[-1] ^= 1
            Path(out).write_bytes(bytes(data))
        before, fm.os.replace = [], replace_then_change
        code, report = run(self.folder)
        self.assertEqual((code, report["sha256"]), (0, self.digest()))
        self.assertNotEqual(report["sha256"], before[0])

    def test_a_bad_output_file_stops(self):
        def one_sample(path, mix, *args, **kw):
            mix = mix.copy()
            mix[len(mix) // 2] += 0.001
            self.write(path, mix, *args, **kw)

        def cut_short(path, mix, *args, **kw):
            self.write(path, mix, *args, **kw)
            os.truncate(path, os.path.getsize(path) // 2)

        def disk_full(*args, **kw):
            raise OSError("no space left")
        for write, text in ((lambda p, m, *a, **k: self.write(p, m[:-1], *a, **k), "written wrongly"), (one_sample, "written wrongly"),
                            (lambda p, m, *a, **k: self.write(p, m, SR, subtype="PCM_16", format="WAV"), "written wrongly"),
                            (cut_short, "written wrongly"), (disk_full, "couldn't be saved")):
            fm.sf.write = write
            self.stops(self.folder, text)
        fm.sf.write, fm.os.replace = self.write, disk_full
        self.stops(self.folder, "couldn't be saved")

    def test_no_report_means_no_mix(self):
        (self.folder / "mix.json").unlink(missing_ok=True)
        real = fm.Path.write_text

        def fail(path, *args, **kw):
            if path.name == "mix.json":
                raise OSError("no space left")
            return real(path, *args, **kw)
        fm.Path.write_text = fail
        try:
            with self.assertRaises(FileNotFoundError):                # run() looks for a report, but there must not be one
                run(self.folder)
        finally:
            fm.Path.write_text = real
        self.assertFalse((self.folder / "mix.wav").exists())


class Effects(Base):
    def setUp(self):
        super().setUp()
        self.voice, self.scenes = fake_voice(45)
        self.words = [w for s in self.scenes for w in s]
        self.lib = fm.Library()
        self.plan = fm.plan_music(self.lib, len(self.voice), "short", "curious", [], None, 0, 1)

    def place(self, *hits):
        hits = [{"t": t, "kind": k, "weight": w} for t, k, w in hits]
        return fm.place_effects(self.lib, len(self.voice), self.voice.astype(np.float32), hits, self.plan, self.words, 1, 0.0)

    def test_hits_close_together(self):
        """Within 0.3 s the more important hit wins, and one within 0.7 s of the last is softened."""
        t = next(w[0] for w in self.words if self.place((w[0], "reveal", 1.0))[1][0]["played"])
        _, log = self.place((t, "reveal", 1.0), (t + 0.2, "label", 1.0), (t + 0.5, "label", 1.0))
        self.assertTrue(log[0]["played"])
        self.assertIn("too close", log[1]["why"])
        self.assertFalse(log[1]["played"])
        self.assertTrue(not log[2]["played"] or "softened" in log[2]["why"], log[2])

    def test_every_hit_keeps_ten_db(self):
        mask = fm.word_mask(self.words)
        for w in self.words[::9]:
            fx, _ = self.place((w[0] + 0.03, "reveal", 1.0))
            gap, _ = me.effect_gap(me.voice_windows(np.repeat(self.voice[:, None], 2, 1), 0, mask), fx)
            self.assertGreaterEqual(gap, 10.0)

    def test_a_loud_effect_over_a_word_is_dropped(self):
        old, fm.EFFECT_UNDER = fm.EFFECT_UNDER, dict.fromkeys(fm.KINDS, -6.0)
        try:
            _, log = self.place((self.words[4][0] + 0.02, "label", 1.0))
        finally:
            fm.EFFECT_UNDER = old
        self.assertFalse(log[0]["played"])
        self.assertIn("cover a word", log[0]["why"])

    def test_nothing_plays_in_or_rings_into_care(self):
        a, b = self.scenes[2][0][0], self.scenes[2][-1][1]
        self.plan["zones"] = [[a, b]]
        fx, log = self.place((a - 0.2, "label", 1.0), (a - 0.6, "peak", 1.0), (a + 1.0, "reveal", 1.0), (b + 0.05, "label", 1.0))
        self.assertEqual(float(np.abs(fx[round(a * SR):round(b * SR)]).max()), 0.0)
        self.assertEqual([h["played"] for h in log], [log[0]["played"], False, False, False])


class BadInputs(Base):
    def test_narration(self):
        f = write_piece(self.root)
        x, _ = sf.read(f / "narration.wav")
        clipped = np.clip(x * 1.2, -0.6, 0.6)
        for text, bad, rate in (("48 kHz mono", np.stack([x, x], 1), SR), ("48 kHz mono", x, 44100), ("silent", x * 0, SR),
                                ("clipped", clipped, SR), ("clipped", np.clip(x * 3, -1, 1), SR), ("duration differ", x[:-800], SR),
                                ("-16 LUFS", x * 0.5, SR)):
            sf.write(f / "narration.wav", bad, rate, subtype="PCM_24")
            self.stops(f, text)
        (f / "narration.wav").write_bytes(b"not audio")
        self.stops(f, "missing or damaged")
        (f / "narration.wav").unlink()
        self.stops(f, "missing or damaged")

    def test_no_speech(self):
        """Noise, a hum or a tone at the right loudness isn't speech."""
        f = write_piece(self.root)
        n = sf.info(f / "narration.wav").frames
        t, noise = np.arange(n) / SR, np.random.default_rng(0).standard_normal(n)
        for x in (noise, np.sin(2 * np.pi * 150 * t), np.sin(2 * np.pi * 1000 * t)):
            x = x * 0.1
            x *= 10 ** ((-16 - me.loudness(me.blocks(x, me.K_WEIGHT))) / 20)
            sf.write(f / "narration.wav", x, SR, subtype="PCM_24")
            self.stops(f, "no speech")

    def test_too_short(self):
        for kind, pid, seconds in (("short", "S1-tiny", 10.0), ("long", "L1-tiny", 14.0)):
            self.stops(write_piece(self.root, kind, pid=pid, seconds=seconds, care=(), hits=[]), "too short for the music", kind=kind)

    def test_bad_peak_positions(self):
        """Under 2 s from the start, near the end, and two peaks."""
        for times, text in (((1.9,), "too close to the start or end"), ((44.0,), "too close to the start or end"),
                            ((15.0, 25.0), "more than one peak")):
            f = write_piece(self.root, care=(), hits=[{"t": t, "kind": "peak", "weight": 1.0} for t in times])
            self.stops(f, text)

    def test_care_too_soon_after_the_peak(self):
        """A gap of 1.99 s stops, for every kind of care. At exactly 2 s, the plan goes ahead."""
        for care in fm.CARE[1:]:
            f = write_piece(self.root)
            edit(f, "script", lambda d: d["scenes"][-2].update(care=care))
            start = json.loads((f / "timing.json").read_text())["scenes"][-2]["start"]
            edit(f, "hits", lambda h: [{"t": start - 1.99, "kind": "peak", "weight": 1.0}])
            self.stops(f, "less than 2 s after the peak")
        lib, care = fm.Library(), [{"start": 24.0, "end": 28.0, "care": "warning"}]
        fm.plan_music(lib, 45 * SR, "short", "curious", care, 22.0, 0, 1)
        with self.assertRaisesRegex(fm.Stop, "less than 2 s"):
            fm.plan_music(lib, 45 * SR, "short", "curious", care, 22.01, 0, 1)

    def test_care_values_match_the_contract(self):
        self.assertEqual(fm.CARE, ("none", "warning", "advice", "urgent", "breathing"))
        scene = lambda care: {"start": 1.0, "end": 2.0, "care": care}
        self.assertEqual([len(fm.care_zones([scene(c)])) for c in fm.CARE], [0, 1, 1, 1, 1])
        for bad in ("Warning", "warning ", "", None, True, ["warning"], "calm"):
            f = write_piece(self.root)
            edit(f, "script", lambda d: d["scenes"][0].update(care=bad))
            self.stops(f, "no valid care value")

    def test_care_values_are_required(self):
        f = write_piece(self.root)
        self.stops(f, "needs --script", script=False)
        edit(f, "script", lambda d: d["scenes"][1].pop("care") and None)
        self.stops(f, "contract")
        edit(f, "script", lambda d: d["scenes"][1].update(care="maybe"))
        self.stops(f, "no valid care value")

    def test_a_warning_with_a_hit_stops(self):
        f = write_piece(self.root)
        s = json.loads((f / "timing.json").read_text())["scenes"][-2]
        edit(f, "hits", lambda h: h + [{"t": s["start"] + 0.5, "kind": "label", "weight": 0.2}])
        self.stops(f, "hit is inside a care scene")

    def test_timing_script_and_hits(self):
        cases = [("timing", lambda d: d.update(duration=d["duration"] + 0.005), "whole frames"),
                 ("timing", lambda d: d.update(duration=d["duration"] + 1), "duration differ"),
                 ("timing", lambda d: d.update(fps=30), "whole frames"),
                 ("timing", lambda d: d["scenes"][1].update(start=0.0), "out of order"),
                 ("timing", lambda d: d["scenes"][1]["words"][2].update(start=float("nan")), "out of order"),
                 ("timing", lambda d: d["scenes"].pop() and None, "scenes differ"),
                 ("script", lambda d: d.update(id="S9-other"), "doesn't match its folder"),
                 ("script", lambda d: d.update(kind="long"), "doesn't match its folder"),
                 ("hits", lambda d: d.append({"t": 1.0, "kind": "boom", "weight": 1}), "a hit isn't valid"),
                 ("hits", lambda d: d.append({"t": 999.0, "kind": "label", "weight": 1}), "a hit isn't valid"),
                 ("hits", lambda d: d.append({"t": 1.0, "kind": "label", "weight": float("nan")}), "a hit isn't valid"),
                 ("hits", lambda d: {"hits": d}, "isn't a list")]
        for name, change, text in cases:
            f = write_piece(self.root)
            edit(f, name, change)
            self.stops(f, text)
        (f / "hits.json").write_text("{")
        self.stops(f, "hits.json is missing or damaged")

    def test_music_files(self):
        f, old = write_piece(self.root), fm.Library.__init__.__defaults__
        assets = self.root / "assets"
        shutil.copytree(fm.ASSETS, assets)
        fm.Library.__init__.__defaults__ = (assets,)
        try:
            for name in ("curious-a.flac", "curious-b.flac"):
                data = bytearray((assets / name).read_bytes())
                data[len(data) // 2] ^= 1
                (assets / name).write_bytes(bytes(data))
            self.stops(f, "music file missing or damaged")
            for name in ("curious-a.flac", "curious-b.flac"):
                (assets / name).unlink()
            self.stops(f, "music file missing or damaged")
            (assets / "library.json").unlink()
            self.stops(f, "music list is missing")
        finally:
            fm.Library.__init__.__defaults__ = old


class PlantedFaults(Base):
    """One good mix, then one fault at a time. Each must trigger its own rule."""

    @classmethod
    def setUpClass(cls):
        root = Path(tempfile.mkdtemp(prefix="flat-mix-"))
        try:
            f = write_piece(root, seconds=58.0, care=(2, -2), seed=4)
            args = type("Args", (), {"narration": f / "narration.wav", "timing": f / "timing.json", "hits": f / "hits.json",
                                     "script": f / "script.json", "kind": "short"})
            voice, scenes, cls.words, hits, turn, seed = fm.read_inputs(args)
        finally:
            shutil.rmtree(root, True)
        cls.lib = fm.Library()
        cls.mix, cls.report, cls.parts = fm.make_mix(voice, scenes, cls.words, hits, "short", "curious", turn, seed, cls.lib)
        peak = next(h["t"] for h in hits if h["kind"] == "peak")
        cls.plan = fm.plan_music(cls.lib, len(voice), "short", "curious", scenes, peak, turn, seed)
        cls.sharp = me.pulse(voice)[0]

    def check(self, text, voice=None, music=None, fx=None, mix=None, limiter=0.0, n=None):
        v, m, f = (old if new is None else new for old, new in zip(self.parts, (voice, music, fx)))
        mix = v[:, None] + m + f if mix is None else mix
        r = fm.measure(v, m, f, mix, self.plan, "short", self.words, self.sharp, limiter)
        r["repeats"] = self.report["repeats"]
        found = fm.problems(r, n or len(self.mix), "short")
        self.assertIn(text, found) if text else self.assertEqual(found, [])

    def shaped(self, spans, side=0.5):
        """The music with gain changes: (start, end, dB), with soft sides."""
        t = np.arange(len(self.mix)) / SR
        gain = sum(d * np.clip(np.minimum((t - a) / side + 1, (b - t) / side + 1), 0, 1) for a, b, d in spans)
        return (self.parts[1] * (10 ** (gain / 20))[:, None]).astype(np.float32)

    def away(self, length):
        """The start of a part this long that's clear of care scenes and the peak, with words in it."""
        p = self.plan["peak"]
        for a in np.arange(4, len(self.mix) / SR - length - 4, 0.5):
            if all(a + length < x - 1 or a > y + 1 for x, y in self.plan["zones"] + [[p - 6, self.plan["peak_end"] + 2]]):
                return float(a)
        self.fail("no free part")

    def test_the_good_mix_passes(self):
        self.assertEqual(self.report["problems"], [])
        self.check(None)

    def test_length(self):
        self.check("wrong length", n=len(self.mix) + 1)

    def test_true_peak(self):
        mix = self.mix.copy()
        mix[SR] = 0.9
        self.check("true peak too high", mix=mix)

    def test_loudness(self):
        self.check("wrong loudness", mix=self.mix * 0.92)

    def test_limiter(self):
        self.check("limiter cut too much", limiter=1.1)

    def test_music_too_loud_or_too_quiet(self):
        self.check("music level under the voice", music=self.parts[1] * 1.8)
        self.check("music level under the voice", music=self.parts[1] * 0.6)

    def test_one_second_too_close(self):
        a = self.away(2)
        self.check("music too close to the voice", music=self.shaped([(a, a + 1.5, 6.0)]))

    def test_five_seconds_too_quiet(self):
        a = self.away(5)
        self.check("music level not steady", music=self.shaped([(a // 5 * 5, a // 5 * 5 + 10, -4.5)], 1.0))

    def test_effect_over_a_word(self):
        word = next(w for w in self.words if w[0] > self.away(1) and w[1] - w[0] > 0.25)
        fx, s = self.parts[2].copy(), round(word[0] * SR)
        t = np.arange(9600) / SR
        fx[s:s + 9600] += (0.15 * np.sin(2 * np.pi * 1200 * t) * np.sin(np.pi * t / 0.2))[:, None].astype(np.float32)
        self.check("an effect is too close to the voice", fx=fx)

    def test_effect_window_between_grid_steps(self):
        """The fault is only visible at some start times, so a 100 ms grid would miss it."""
        v = np.zeros((48000, 2))
        t = np.arange(48000) / SR
        v[:, :] = (0.1 * np.sin(2 * np.pi * 700 * t) * np.where((t > 0.43) & (t < 0.57), 0.15, 1))[:, None]
        fx = (0.017 * np.sin(2 * np.pi * 1100 * t) * np.exp(-((t - 0.5) / 0.05) ** 2))[:, None] * np.ones(2)
        gap, _ = me.effect_gap(me.voice_windows(v, 0, lambda a, b: np.zeros(b - a)), fx)
        grid = []
        for a in range(0, 38400, 4800):
            p = [(signal.sosfilt(me.PHONE, x, axis=0)[a:a + 9600] ** 2).sum(1).mean() for x in (v, fx)]
            grid.append(float(me.db(p[0]) - me.db(p[1])))
        self.assertLess(gap, min(grid) - 0.2)

    def test_voice_sharpness(self):
        rng = np.random.default_rng(0)
        smear = rng.standard_normal(1440) * np.exp(-np.arange(1440) / 400)
        wet = signal.fftconvolve(self.parts[0], smear / np.sqrt((smear ** 2).sum()))[:len(self.mix)]
        self.check("voice sharpness changed", mix=np.repeat(wet[:, None], 2, 1).astype(np.float32))

    def test_sudden_change(self):
        a = self.away(3)
        self.check("sudden music change", music=self.shaped([(a, a + 1.5, -11.0)], 0.05))

    def test_rise_in_a_pause(self):
        s = [[w for w in self.words]]
        gaps = [(b[0] - a[1], a[1], b[0]) for a, b in zip(s[0], s[0][1:]) if b[0] - a[1] > 0.25]
        _, a, b = max(gaps)
        quiet = self.parts[0].copy()
        quiet[round(a * SR):round((a + 1.4) * SR)] = 0               # a longer pause, with the music rising in it
        self.check("music rises in a pause", voice=quiet, music=self.shaped([(a + 0.4, a + 1.0, 9.0)], 0.2))

    def test_music_almost_disappears(self):
        a = self.away(3)
        self.check("music almost disappears", music=self.shaped([(a, a + 1.8, -14.0)], 0.4))

    def test_gap_in_the_music(self):
        """A 0.2 s gap between parts, too short to change any 1 s level much."""
        a = self.away(2)
        self.check("gap in the music", music=self.shaped([(a, a + 0.12, -30.0)], 0.04))

    def test_effect_in_care(self):
        fx = self.parts[2].copy()
        fx[round((self.plan["zones"][0][0] + 0.5) * SR)] = 1e-4
        self.check("effect in a care scene", fx=fx)

    def test_accent_in_care(self):
        a, b = self.plan["zones"][0]
        self.check("accent in a care scene", music=self.shaped([((a + b) / 2, (a + b) / 2 + 0.04, 12.0)], 0.03))

    def test_care_not_lower(self):
        self.check("care scene music not lower", music=self.shaped([(a - 0.2, b + 0.2, 2.8) for a, b in self.plan["zones"]]))

    def test_click(self):
        music, at = self.parts[1].copy(), round(self.away(2) * SR) + 31000
        music[at:at + 24000] += (0.004 * np.linspace(1, 0, 24000))[:, None].astype(np.float32)
        self.check("click in the music", music=music)

    def test_click_at_the_loop(self):
        music = self.parts[1].copy()
        music[-24000:] += (0.006 * np.linspace(0, 1, 24000))[:, None].astype(np.float32)
        self.check("click in the music", music=music)

    def test_loop_join(self):
        end = len(self.mix) / SR
        self.check("loop join", music=self.shaped([(end - 1.4, end + 1, 6.0)], 1.0))

    def test_weak_peak(self):
        p = self.plan["peak"]
        self.check("peak too weak on a phone", music=self.shaped([(p, self.plan["peak_end"], -2.5)], 0.1))

    def test_repeats(self):
        plan, puts = copy.deepcopy(self.plan), self.plan["puts"]
        mid = next(q for q in puts if q["unit"].startswith("m"))
        plan["puts"].append(dict(mid, at=mid["at"] + 8 * self.lib.bar))
        r = dict(self.report, repeats=fm.repeats(plan, self.lib.bar))
        self.assertIn("music repeats too soon", fm.problems(r, len(self.mix), "short"))


class LibraryFiles(unittest.TestCase):
    def test_units_are_sample_accurate(self):
        """Reading part of a FLAC gives exactly the same samples as reading all of it, so joins stay on the beat."""
        lib = fm.Library()
        self.assertEqual(lib.bar % 4, 0)
        for name, piece in lib.data["pieces"].items():
            whole, sr = sf.read(fm.ASSETS / piece["file"], dtype="int16", always_2d=True)
            self.assertEqual((sr, len(whole)), (SR, piece["frames"]))
            for u in piece["units"]:
                part, _ = sf.read(fm.ASSETS / piece["file"], start=u["at"], frames=u["frames"], dtype="int16", always_2d=True)
                self.assertTrue(np.array_equal(part, whole[u["at"]:u["at"] + u["frames"]]), (name, u["name"]))

    def test_neighbours_use_different_pieces(self):
        """Turns go up by one: Shorts through a day and into the next, and long videos from day to day."""
        lib, sets = fm.Library(), []
        for turn in range(6):
            sets.append(fm.plan_music(lib, 60 * SR, "short", "curious", [], None, turn, turn)["set"])
        self.assertTrue(all(a != b for a, b in zip(sets, sets[1:])))


if __name__ == "__main__":
    unittest.main(verbosity=1)
