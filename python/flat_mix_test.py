"""Tests for flat_mix.py: python python/flat_mix_test.py   (no network; every voice here is generated)

Every check that can block a video has a planted fault that must trigger it. The fault goes into a good mix's own parts.
Two made-up voices are used: fake_voice, a slower narrator with long pauses, and gemini_voice, at the Gemini Algenib voice's
pace (about 210 words a minute, few and short pauses, digital silence between words).
"""
import contextlib
import copy
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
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


def gemini_voice(seconds, seed=1, scenes=None, pauses=True):
    """Speech at the Gemini Algenib voice's pace: about 210 words a minute, scene pauses of 0.12 to 0.22 s, and digital
    silence between words. Its syllables have a held vowel (a flat top with quick edges), like the real voice's. Sine-shaped
    syllables spend much longer at low level, where music fills in the voice's gaps, so they made "voice sharpness changed"
    fail at 18 s with a fake voice only (0.886 to 0.896 kept; the real Gemini takes keep 0.92 to 0.97). Returns (audio,
    scenes of word times)."""
    rng, n = np.random.default_rng(seed), round(seconds * 60) * 800
    level, noise, out, at, stop = np.zeros(n), np.zeros(n), [], 0.12, seconds - 0.35
    scenes = scenes or max(6, round(seconds / 2.7))
    per = (stop - at) / scenes
    for _ in range(scenes):
        end, words = min(stop, at + per - (rng.uniform(0.12, 0.22) if pauses else 0)), []
        while at < end - (0.25 if pauses else 0.0):
            start = at
            for _ in range(int(rng.choice([1, 2, 3], p=[0.35, 0.4, 0.25]))):
                length = float(rng.uniform(0.09, 0.15))
                if at + length > stop:
                    break
                a, b = round(at * SR), round((at + length) * SR)
                loud = rng.uniform(0.8, 1.0)
                level[a:b] = np.maximum(level[a:b], loud * signal.windows.tukey(b - a, 0.5))
                if rng.random() < 0.3:                                     # an unvoiced consonant before some syllables
                    f = round(rng.uniform(0.03, 0.05) * SR)
                    noise[a:a + f] = np.maximum(noise[a:a + f], loud * np.hanning(f))
                at += length * 0.95
            if at == start:
                break
            words.append((round(start, 3), round(at, 3)))
            at += float(rng.uniform(0.015, 0.045)) if pauses else 0.0
        out.append(words)
        at = max(at, end) + (rng.uniform(0.12, 0.22) if pauses else 0.0)
        if at > stop - 0.5:
            break
    t = np.arange(n) / SR
    hz = 118 + 18 * np.sin(2 * np.pi * 0.23 * t) + 9 * np.sin(2 * np.pi * 1.3 * t + 1)
    x = signal.lfilter([1], [1, -0.97], np.diff(np.floor(np.cumsum(hz) / SR), prepend=0.0) + 0.01 * rng.standard_normal(n))
    voice = np.zeros(n)
    for f, bw, g in ((160, 90, CHEST), (560, 80, 1.0), (1500, 110, 0.6), (2600, 160, 0.35), (3600, 250, AIR), (4800, 400, AIR), (6300, 500, AIR)):
        r = np.exp(-np.pi * bw / SR)
        voice += g * signal.lfilter([1 - r], [1, -2 * r * np.cos(2 * np.pi * f / SR), r * r], x)
    voice = signal.sosfilt(signal.butter(2, 80, "high", fs=SR, output="sos"), voice) * level
    hiss = signal.sosfilt(signal.butter(4, [2500, 8000], "band", fs=SR, output="sos"), rng.standard_normal(n))
    voice += hiss / hiss.std() * noise * np.sqrt(np.mean(voice[level > 0.5] ** 2)) * 0.4
    for _ in range(4):
        voice *= 10 ** ((-16 - me.loudness(me.blocks(voice, me.K_WEIGHT))) / 20)
        me.limit(voice[:, None], -1.7)
    return voice, out


def clear_words(scenes, seconds, care=()):
    """Every word the kit could put the peak on (at least 0.2 s, not in or near a care scene), one for each bar it starts in."""
    zones = [(scenes[k][0][0], scenes[k][-1][1]) for k in care]
    seen, out = set(), []
    for w in (w for k, s in enumerate(scenes) if k not in care for w in s):
        if w[1] - w[0] >= 0.2 and 2.0 < w[0] < seconds - 0.35 and int(w[0] // 2.22) not in seen:
            if not any(a - 0.35 < w[0] < b + 0.15 or 0 <= a - w[0] < 2.0 for a, b in zones):
                seen.add(int(w[0] // 2.22))
                out.append(w[0])
    return out


def write_piece(root, kind="short", day="2026-12-02", pid="S1-test", seconds=45.0, care=(-2,), hits=None, peak=0.62, quiet=(), seed=1, every=2.4,
                gemini=False):
    """A whole piece folder in the contract's format. care: scene numbers that are warnings. gemini: the Gemini-pace voice,
    with the kit's hook hit on scene 1's first word."""
    voice, scenes = gemini_voice(seconds, seed) if gemini else fake_voice(seconds, seed, quiet)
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
        if gemini and 0 not in care:
            hits = [h for h in hits if abs(h["t"] - scenes[0][0][0]) >= 0.25] + [{"t": scenes[0][0][0], "kind": "hook", "weight": 0.8}]
    for name, data in (("script", script), ("timing", timing), ("hits", sorted(hits, key=lambda h: h["t"]))):
        (folder / f"{name}.json").write_text(json.dumps(data), encoding="utf-8")
    return folder


def run(folder, kind="short", mood="curious", script=True, check=False, more=()):
    """Runs the real command (the mix, or with check the peak check). Returns (exit code, report)."""
    report = folder / ("peak.json" if check else "mix.json")
    args = ["flat_mix.py", "--kind", kind, "--mood", mood, "--report", str(report)] + (["--peak-check"] if check else ["--out", str(folder / "mix.wav")])
    for name, file in (("narration", "narration.wav"), ("timing", "timing.json"), ("hits", "hits.json")) + ((("script", "script.json"),) if script else ()):
        if not (name == "hits" and "--peak-time" in more):
            args += [f"--{name}", str(folder / file)]
    old, sys.argv = sys.argv, args + list(more)
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            code = fm.main()
    finally:
        sys.argv = old
    return code, json.loads(report.read_text(encoding="utf-8"))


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

    def test_a_mix_needs_exactly_one_peak(self):
        self.stops(write_piece(self.root, hits=[]), "no peak")
        f = write_piece(self.root, pid="S2-test")
        edit(f, "hits", lambda h: [x for x in h if x["kind"] != "peak"])
        self.stops(f, "no peak")

    def test_quiet_words(self):
        """Words 12 dB quieter (lifted, and still softer than the rest): the music stays clear of them, and an effect on one is softened or dropped."""
        quiet = ((8.0, 11.0, 0.25),)
        f = write_piece(self.root, seconds=50, quiet=quiet, care=())
        word = next(w for s in fake_voice(50, 1, quiet)[1] for w in s if 9.0 < w[0] < 10)
        edit(f, "hits", lambda h: h + [{"t": word[0], "kind": "reveal", "weight": 1.0}])
        code, report = run(f)
        self.assertEqual((code, report["problems"]), (0, []))
        self.assertGreaterEqual(report["effect_gap"], 10.0)
        self.assertGreaterEqual(report["closest_second"], 17.0)
        hit = next(h for h in report["hits"] if h["t"] == word[0])
        self.assertTrue(not hit["played"] or "softened" in hit["why"], hit)

    def test_words_that_trail_off_are_lifted(self):
        """Words 12 dB quieter for 3 s stopped the video until 2026-12-26. Lifted first, they and the music both stay clear."""
        code, report = run(write_piece(self.root, seconds=50, quiet=((8.0, 11.0, 0.25),), care=()))
        self.assertEqual((code, report["problems"]), (0, []))
        self.assertGreaterEqual(report["closest_second"], 17.0)

    def test_very_quiet_words_stop_the_video(self):
        """Words 20 dB quieter for 3 s: lifting them as far as it goes still leaves no music level for both them and the rest,
        so there's no mix."""
        f = write_piece(self.root, seconds=50, quiet=((8.0, 11.0, 0.1),), care=())
        code, report = run(f)
        self.assertEqual(code, 1)
        self.assertIn("music almost disappears", report["problems"])
        self.assertGreaterEqual(report["closest_second"], 17.0)
        self.assertFalse((f / "mix.wav").exists())
        self.assertNotIn("sha256", report)


class SoftWords(unittest.TestCase):
    """Words that trail off are brought up before the mix, and nothing else changes."""

    def level(self, x, a, b):
        return float(me.db((x[round(a * SR):round(b * SR)].astype(float) ** 2).mean() + 1e-20))

    def spoken(self, spans, level, seconds):
        """A tone for each word, over a steady quiet breath."""
        t = np.arange(round(seconds * SR)) / SR
        x = 0.002 * np.sin(2 * np.pi * 900 * t)
        for (a, b), g in zip(spans, level):
            x += g * np.sin(2 * np.pi * 700 * t) * np.clip(np.minimum((t - a) / 0.02, (b - t) / 0.02), 0, 1)
        return x.astype(np.float32)

    def test_soft_words_come_up_and_the_rest_stays(self):
        voice, scenes = fake_voice(30, 1, ((8.0, 11.0, 0.25),))
        voice, words = voice.astype(np.float32), [tuple(w) for s in scenes for w in s]
        out = fm.lift_soft_words(voice, words)
        self.assertEqual(len(out), len(voice))
        soft = [w for w in words if 8.2 < w[0] and w[1] < 10.8]
        up = np.median([self.level(out, *w) - self.level(voice, *w) for w in soft])
        self.assertTrue(4 < up <= fm.SOFT_LIFT + 0.1, up)
        self.assertTrue(np.all(np.abs(out) >= np.abs(voice) - 1e-6), "nothing is lowered")
        self.assertLessEqual(np.abs(out).max(), np.abs(voice).max() + 1e-6)

    def test_even_speech_and_its_pauses_are_left_alone(self):
        spans = [(0.5 + i, 0.9 + i) for i in range(12)]              # 0.4 s words and 0.6 s pauses with breath in them
        voice = self.spoken(spans, [0.1] * 12, 13)
        self.assertLess(np.abs(fm.lift_soft_words(voice, spans) - voice).max(), 1e-6)

    def test_a_pause_beside_a_soft_word_isnt_raised(self):
        spans = [(0.5 + i, 0.9 + i) for i in range(12)]
        voice = self.spoken(spans, [0.1] * 6 + [0.02] + [0.1] * 5, 13)
        out = fm.lift_soft_words(voice, spans)
        self.assertGreater(self.level(out, 6.55, 6.85) - self.level(voice, 6.55, 6.85), 6)
        for a, b in ((6.05, 6.35), (7.05, 7.4)):
            self.assertLess(abs(self.level(out, a, b) - self.level(voice, a, b)), 0.1)

    def test_a_peak_in_a_soft_word_never_clips(self):
        spans = [(0.5 + i, 0.9 + i) for i in range(12)]
        voice = self.spoken(spans, [0.1] * 6 + [0.02] + [0.1] * 5, 13)
        voice[round(6.7 * SR)] = np.abs(voice).max() * 0.95
        out, top = fm.lift_soft_words(voice, spans), np.abs(voice).max()
        self.assertLessEqual(np.abs(out).max(), top * 1.0001)
        self.assertLess(int((np.abs(out) > top * 0.9999).sum()), int((np.abs(voice) > top * 0.9999).sum()) + 3)

    def test_silence(self):
        silent = np.zeros(5 * SR, np.float32)
        self.assertTrue(np.array_equal(fm.lift_soft_words(silent, []), silent))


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

    def test_camera_air(self):
        for direction in ["in", "out", "left", "right"]:
            hit = {"t": 5.0, "kind": "change", "weight": 0.72, "camera": direction, "span": .95}
            def play(plan):
                return fm.place_effects(self.lib, len(self.voice), self.voice.astype(np.float32),
                                        [hit], plan, self.words, 1, 0.0)
            fx, log = play(self.plan)
            self.assertTrue(log[0]["played"], log)
            self.assertEqual(log[0]["crest"], 5)
            self.assertEqual(log[0]["sound"], "camera-air-" + direction)
            self.assertTrue(np.array_equal(fx, play(self.plan)[0]))
            energy = np.sum(fx ** 2, axis=1)
            self.assertLess(abs(fm.uniform_filter1d(energy, SR // 15).argmax() - 5 * SR), SR / 30)
            if direction in ("left", "right"):
                self.assertGreater(np.sum(fx[5*SR:, int(direction=="right")]**2),
                                   np.sum(fx[5*SR:, int(direction=="left")]**2))
            self.assertFalse(play(dict(self.plan, zones=[(4.3, 4.86)]))[0].any())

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
            self.stops(write_piece(self.root, kind, pid=pid, seconds=seconds, care=(), hits=[{"t": 3.0, "kind": "peak", "weight": 1.0}]),
                       "too short for the music", kind=kind)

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

class GeminiPace(Base):
    """The Gemini Algenib voice's pace: Shorts of 18, 20, 25 and 30 s, and the peak on every bar the kit could pick."""
    LENGTHS = (18.0, 20.0, 25.0, 30.0)

    def piece(self, seconds, seed=1):
        voice, scenes = gemini_voice(seconds, seed)
        words = [w for s in scenes for w in s]
        return voice.astype(np.float32), [{"start": s[0][0], "end": s[-1][1], "care": "none"} for s in scenes], words, scenes

    def test_the_fixture_is_at_gemini_pace(self):
        for seconds in self.LENGTHS:
            voice, _, words, scenes = self.piece(seconds)
            wpm = len(words) / seconds * 60
            self.assertTrue(195 <= wpm <= 230, (seconds, wpm))
            self.assertTrue(70 * seconds / 30 <= len(words), (seconds, len(words)))
            gaps = [b[0] - a[1] for a, b in zip(words, words[1:])]
            self.assertLess(max(gaps), 0.5)                               # few and short pauses
            between = voice[round(words[3][1] * SR) + 480:round(words[4][0] * SR) - 48]
            self.assertTrue(len(between) == 0 or np.abs(between).max() < 1e-6)   # digital silence between words

    def test_every_bar_for_the_peak_passes(self):
        """The full mix, with the hook and the peak, on every bar the kit could choose, at every length."""
        lib, tried = fm.Library(), 0
        for seconds in self.LENGTHS:
            voice, scenes, words, sc = self.piece(seconds)
            for peak in clear_words(sc, seconds):
                hits = [{"t": words[0][0], "kind": "hook", "weight": 0.8}, {"t": peak, "kind": "peak", "weight": 1.0}]
                try:
                    fm.plan_music(lib, len(voice), "short", "curious", scenes, peak, 0, 1)
                except fm.Stop:
                    continue                                              # not a legal place: the kit doesn't pick it
                tried += 1
                code, check = fm.check_peak(voice, scenes, words, hits, "short", "curious", 0, 1, lib)
                _, report, _ = fm.make_mix(voice, scenes, words, hits, "short", "curious", 0, 1, lib)
                self.assertEqual((code, report["problems"]), (0, []), (seconds, peak))
                self.assertEqual(report["warnings"], [], (seconds, peak))
                self.assertGreaterEqual(report["pulse_kept"], 0.90)
                for h in report["hits"]:
                    self.assertTrue(h["played"], (seconds, peak, h))
                # the peak check gives the mix's own numbers
                self.assertAlmostEqual(check["numbers"][0]["peak_rise_bar"], report["peak_rise_bar"], delta=0.05)
                self.assertAlmostEqual(check["numbers"][0]["peak_rise_1s"], report["peak_rise_1s"], delta=0.05)
                self.assertGreaterEqual(report["closest_second"], 17.0)       # never closer than 17 dB under the voice
        self.assertGreaterEqual(tried, 16)

    def test_the_real_command_at_18_s(self):
        f = write_piece(self.root, seconds=18.0, care=(), gemini=True)
        code, report = run(f)
        self.assertEqual((code, report["problems"], report["warnings"]), (0, [], []))
        hook = next(h for h in report["hits"] if h["kind"] == "hook")
        self.assertTrue(hook["played"] and hook["sound"].startswith("hook-"), hook)


class PeakCheck(Base):
    """--peak-check: only the peak's level maths, with its own exit codes."""

    def setUp(self):
        super().setUp()
        self.f = write_piece(self.root, seconds=25.0, care=(), gemini=True)
        self.timing = json.loads((self.f / "timing.json").read_text())

    def test_a_good_peak(self):
        code, report = run(self.f, check=True)
        self.assertEqual((code, report["exit"], report["problems"]), (0, 0, []))
        self.assertEqual(len(report["numbers"]), 2)                       # the mix's first try and its one fixed adjustment
        self.assertFalse((self.f / "mix.wav").exists())

    def test_the_peak_time_instead_of_hits(self):
        peak = next(h["t"] for h in json.loads((self.f / "hits.json").read_text()) if h["kind"] == "peak")
        self.assertEqual(run(self.f, check=True, more=("--peak-time", str(peak)))[0], 0)
        self.assertEqual(run(self.f, check=True, more=("--peak-time", "1.5"))[0], 3)       # too near the start
        self.assertEqual(run(self.f, check=True, more=("--peak-time", str(self.timing["duration"] - 0.2)))[0], 3)

    def test_rule_breaks_exit_3(self):
        for change in (lambda h: [x for x in h if x["kind"] != "peak"], lambda h: h + [dict(next(x for x in h if x["kind"] == "peak"), t=4.0)]):
            edit(self.f, "hits", change)
            self.assertEqual(run(self.f, check=True)[0], 3)
            self.f = write_piece(self.root, seconds=25.0, care=(), gemini=True, pid="S2-test")
        start = self.timing["scenes"][-2]["start"]
        edit(self.f, "script", lambda d: d["scenes"][-2].update(care="advice"))
        self.assertEqual(run(self.f, check=True, more=("--peak-time", str(round(start - 1.5, 3))))[0], 3)

    def test_bad_inputs_exit_2(self):
        (self.f / "timing.json").write_text("{")
        code, report = run(self.f, check=True)
        self.assertEqual(code, 2)
        self.assertIn("timing.json", report["problems"][0])

    def test_a_weak_peak_exits_4(self):
        old = fm.PEAK_MOST_LIFT, fm.BEFORE_PEAK_MAX_CUT
        fm.PEAK_MOST_LIFT, fm.BEFORE_PEAK_MAX_CUT = 0.0, 0.0
        try:
            code, report = run(self.f, check=True)
        finally:
            fm.PEAK_MOST_LIFT, fm.BEFORE_PEAK_MAX_CUT = old
        self.assertEqual(code, 4)
        self.assertIn("peak too weak on a phone", report["near_peak"])
        self.assertIn("peak too weak on a phone", report["where"])

    def test_a_weak_peak_only_warns_in_the_mix(self):
        """The owner, 2026-12-25: a peak that is only too weak warns. Any other fault still fails the mix."""
        old, real = (fm.PEAK_MOST_LIFT, fm.BEFORE_PEAK_MAX_CUT), fm.problems
        fm.PEAK_MOST_LIFT, fm.BEFORE_PEAK_MAX_CUT = 0.0, 0.0
        try:
            code, report = run(self.f)
            self.assertEqual((code, report["ok"], report["problems"]), (0, True, []))
            self.assertIn(fm.WEAK_PEAK, report["warnings"])
            self.assertTrue((self.f / "mix.wav").exists())
            fm.problems = lambda *a: real(*a) + ["wrong loudness"]
            code, report = run(self.f)
            self.assertEqual((code, report["ok"], report["problems"]), (1, False, ["wrong loudness"]))
            calls = []
            fm.problems = lambda *a: calls.append(1) or ([fm.WEAK_PEAK] if len(calls) == 1 else ["wrong loudness"])
            code, report = run(self.f)                                    # the first try had only a weak peak: it is kept
            self.assertEqual((code, report["ok"], report["problems"], report["adjusted"], len(calls)), (0, True, [], False, 2))
            self.assertIn(fm.WEAK_PEAK, report["warnings"])
        finally:
            fm.PEAK_MOST_LIFT, fm.BEFORE_PEAK_MAX_CUT = old
            fm.problems = real

    def test_a_peak_effect_that_cannot_fit_exits_4(self):
        old = dict(fm.EFFECT_UNDER)
        fm.EFFECT_UNDER["peak"] = -30.0
        try:
            code, report = run(self.f, check=True)
        finally:
            fm.EFFECT_UNDER.update(old)
        self.assertEqual(code, 4)
        self.assertIn("the peak's effect can't be placed", report["near_peak"])

    def test_a_problem_away_from_the_peak_exits_5(self):
        """Very quiet words late in the piece: no music level suits them, wherever the peak goes."""
        f = write_piece(self.root, seconds=50, quiet=((36.0, 39.0, 0.1),), care=(), pid="S3-test", peak=0.2)
        code, report = run(f, check=True)
        self.assertEqual(code, 5, report)
        self.assertIn("music almost disappears", report["away_from_peak"])

    def test_no_date_folder(self):
        """script.json outside out/<date>/<id>/ needs --date, which gives the same music as the folder's date."""
        loose = self.root / "loose" / "S1-test"
        shutil.copytree(self.f, loose)
        code, report = run(loose, check=True)
        self.assertEqual(code, 2)
        self.assertIn("--date", report["problems"][0])
        with_date = run(loose, check=True, more=("--date", self.f.parent.name))[1]
        self.assertEqual(with_date["numbers"], run(self.f, check=True)[1]["numbers"])
        code, report = run(loose, more=("--date", self.f.parent.name))
        self.assertEqual((code, report["problems"]), (0, []))

    def test_the_producers_call(self):
        """--peak-check with only --narration, --timing and --hits: script.json and its kind come from the piece's folder,
        and the peak must work under every mood."""
        args = ["flat_mix.py", "--peak-check", "--narration", str(self.f / "narration.wav"), "--timing", str(self.f / "timing.json"),
                "--hits", str(self.f / "hits.json"), "--report", str(self.f / "peak.json")]
        old, sys.argv = sys.argv, args
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                code = fm.main()
        finally:
            sys.argv = old
        report = json.loads((self.f / "peak.json").read_text(encoding="utf-8"))
        self.assertEqual((code, report["problems"]), (0, []))
        self.assertEqual(sorted(report["moods"]), sorted(fm.MOODS))

    def test_the_command_line(self):
        for more in ((), ("--peak-time", "5.0")):
            args = ["flat_mix.py", "--peak-check", "--kind", "short", "--mood", "curious", "--narration", "n", "--timing", "t", "--script", "s"]
            old, sys.argv = sys.argv, args + (["--hits", "h", "--peak-time", "5.0"] if more else [])
            try:
                with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as stop:
                    fm.main()
            finally:
                sys.argv = old
            self.assertEqual(stop.exception.code, 2)


class Hook(Base):
    """The kit's hook hit, its own sounds, early moves into word gaps, and kinds with no sounds."""

    def setUp(self):
        super().setUp()
        self.voice, self.scenes = fake_voice(45)
        self.words = [w for s in self.scenes for w in s]
        self.lib = fm.Library()
        self.plan = fm.plan_music(self.lib, len(self.voice), "short", "curious", [], None, 0, 1)

    def place(self, *hits, lib=None):
        hits = [{"t": t, "kind": k, "weight": w} for t, k, w in hits]
        return fm.place_effects(lib or self.lib, len(self.voice), self.voice.astype(np.float32), hits, self.plan, self.words, 1, 0.0)

    def test_hook_sounds(self):
        hooks = [s for s in self.lib.data["effects"]["sounds"] if s["kind"] == "hook"]
        self.assertEqual(sorted((s["notes"], s["version"]) for s in hooks), [(p, v) for p in ("home", "open") for v in (1, 2, 3)])
        allowed = {g * 2 ** k for g in (392.0, 493.88, 587.33, 440.0) for k in range(4)}        # G, B, D and A, in any octave
        for s in hooks:
            x = self.lib.part(self.lib.data["effects"], s).mean(1)
            self.assertLessEqual(len(x) / SR, 0.5)                        # quick
            self.assertLess(np.abs(x[:24]).max(), 0.02)                   # a soft attack, no click
            spec = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 17))
            top = np.fft.rfftfreq(1 << 17, 1 / SR)[np.argmax(spec)]
            self.assertTrue(min(abs(top / a - 1) for a in allowed) < 0.01, (s, top))   # in key, at A440
            self.assertLess(spec[np.fft.rfftfreq(1 << 17, 1 / SR) < 700].max(), spec.max() / 100)   # nothing low: no boom
        t = self.words[0][0]
        _, log = self.place((t, "hook", 0.8))
        self.assertTrue(log[0]["played"] and log[0]["sound"].startswith("hook-"), log)

    def test_hook_comes_before_other_hits(self):
        t = self.words[0][0]
        _, log = self.place((t + 0.1, "reveal", 1.0), (t, "hook", 0.8))
        self.assertEqual([(h["kind"], h["played"]) for h in log], [("hook", True), ("reveal", False)])

    def test_effects_made_the_documented_way(self):
        tool = Path(__file__).resolve().parent.parent / "scripts" / "flat-music" / "make_effects.py"
        out = subprocess.run([sys.executable, "-I", str(tool), "--check"], capture_output=True, text=True, timeout=120)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)

    def test_a_kind_with_no_sounds(self):
        lib = fm.Library()
        lib.data = copy.deepcopy(lib.data)
        lib.data["effects"]["sounds"] = [s for s in lib.data["effects"]["sounds"] if s["kind"] not in ("label", "peak")]
        t = self.words[6][0]
        _, log = self.place((t, "label", 1.0), (t + 2.0, "peak", 1.0), lib=lib)
        self.assertEqual([h["played"] for h in log], [False, False])
        self.assertIn("no sound for this kind", log[0]["why"])
        bad, warn = fm.effect_problems(log)
        self.assertEqual((bad, warn), (["the peak's effect can't be placed"], []))
        lib.data["effects"]["sounds"] = [s for s in lib.data["effects"]["sounds"] if not (s["kind"] == "move" and s["notes"] == "home")]
        _, log = self.place((t, "move", 1.0), lib=lib)                    # no home notes: the open ones fit every chord
        self.assertTrue(log[0]["played"] and "-open-" in log[0]["sound"], log)
        lib.data["effects"]["sounds"] = [s for s in lib.data["effects"]["sounds"] if not (s["kind"] == "move" and s["version"] > 1)]
        _, log = self.place((t, "move", 1.0), (t + 3, "move", 1.0), lib=lib)   # one version only: it may play twice in a row
        self.assertEqual([h["played"] for h in log], [True, True])

    def test_moves_into_and_out_of_gaps(self):
        """The peak's and hook's effects may start up to 0.35 s early in a pause, or, if their word time falls in a pause (word
        times can be 0.2 s early), just after it, when the word is heard. A hook that fits nowhere is only a warning."""
        first = next(s[0] for s in self.scenes[1:])                       # a word after a scene pause
        gaps = fm.voice_gaps(self.voice)
        self.assertTrue(any(a <= first[0] - 0.08 and b >= first[0] - 0.02 for a, b in gaps), gaps)
        self.assertTrue(all(b - a >= fm.EARLY_GAP for a, b in gaps))
        starts = fm.early_onsets(first[0], gaps)
        self.assertTrue(starts and all(first[0] - fm.EARLY <= a < first[0] for a in starts), starts)
        self.assertEqual(starts, sorted(starts, reverse=True))           # nearest first
        early = round(first[0] - 0.15, 3)                                 # a word time that came out 0.15 s early
        onsets = fm.voice_onsets(self.voice)
        late = fm.late_onsets(early, onsets)
        self.assertTrue(late and all(early < a <= early + fm.LATE + 0.04 for a in late), late)
        self.assertEqual(fm.late_onsets(len(self.voice) / SR - 0.05, onsets), [])   # no word after it: no move later
        self.assertTrue(all(first[0] - 0.6 < a <= first[0] - 0.6 + fm.LATE + 0.04 for a in fm.late_onsets(first[0] - 0.6, onsets)))
        _, log = self.place((early, "hook", 0.8))
        self.assertTrue(log[0]["played"], log)
        self.assertTrue(early - fm.EARLY <= log[0]["at"] <= early + fm.LATE + 0.04, log)
        mid = next(w for v, w in zip(self.words[5:], self.words[6:]) if w[0] - v[1] < 0.05)     # no pause before it
        self.assertEqual(fm.early_onsets(mid[0], gaps), [])
        old = dict(fm.EFFECT_UNDER)
        fm.EFFECT_UNDER["hook"] = -20.0                                   # far too loud for anywhere near a word
        try:
            _, log = self.place((mid[0], "hook", 0.8))
        finally:
            fm.EFFECT_UNDER.update(old)
        self.assertFalse(log[0]["played"], log)
        bad, warn = fm.effect_problems(log)
        self.assertEqual(bad, [])
        self.assertTrue(warn and "hook" in warn[0], warn)

    def test_a_missing_hook_effect_is_a_warning_in_mix_json(self):
        f = write_piece(self.root, seconds=20.0, care=(), gemini=True)
        words = [(w["start"], w["end"]) for s in json.loads((f / "timing.json").read_text())["scenes"] for w in s["words"]]
        mid = next(b for a, b in zip(words[8:], words[9:]) if b[0] - a[1] < 0.05)      # mid-sentence, no pause before it
        peak = next(h["t"] for h in json.loads((f / "hits.json").read_text()) if h["kind"] == "peak")
        edit(f, "hits", lambda h: [x for x in h if x["kind"] != "hook" and abs(x["t"] - mid[0]) > 0.3] + [{"t": mid[0], "kind": "hook", "weight": 0.8}]
             if abs(peak - mid[0]) > 0.3 else h)
        old = dict(fm.EFFECT_UNDER)
        fm.EFFECT_UNDER["hook"] = -20.0                                   # too loud for anywhere near a word
        try:
            code, report = run(f)
        finally:
            fm.EFFECT_UNDER.update(old)
        self.assertEqual((code, report["problems"]), (0, []))
        self.assertTrue(any("hook" in w for w in report["warnings"]), report["warnings"])

    def test_a_missing_peak_effect_stops(self):
        f = write_piece(self.root, seconds=20.0, care=(), gemini=True)
        old = dict(fm.EFFECT_UNDER)
        fm.EFFECT_UNDER["peak"] = -30.0
        try:
            self.stops(f, "the peak's effect can't be placed")
        finally:
            fm.EFFECT_UNDER.update(old)


class Speech(unittest.TestCase):
    def test_speech_with_no_pauses(self):
        """The no-speech check uses timing.json's words, so speech with no pause at all still counts as speech."""
        voice, scenes = gemini_voice(20.0, 2, pauses=False)
        words = [w for s in scenes for w in s]
        self.assertLess(max(b[0] - a[1] for a, b in zip(words, words[1:])), 0.01)
        self.assertTrue(fm.has_speech(voice, words, me.pulse(voice)[1]))
        t = np.arange(len(voice)) / SR
        for x in (np.random.default_rng(0).standard_normal(len(voice)), np.sin(2 * np.pi * 150 * t)):
            self.assertFalse(fm.has_speech(x * 0.1, words, me.pulse(x * 0.1)[1]))


class Setup(unittest.TestCase):
    """The mixer's own locked packages and its manual check on Linux."""
    ROOT = Path(__file__).resolve().parent.parent

    def test_lock(self):
        """The mixer runs in the voice's hash-locked environment (python/flat_voice_lock.txt, on main): it needs only numpy,
        scipy and soundfile (with cffi and pycparser), and every one of them must be in that lock with its hashes."""
        for module in ("flat_mix.py", "flat_mix_measure.py"):
            used = set(re.findall(r"^(?:import|from) (\w+)", (self.ROOT / "python" / module).read_text(encoding="utf-8"), re.M))
            self.assertLessEqual(used - set(sys.stdlib_module_names) - {"flat_mix_measure"}, {"numpy", "scipy", "soundfile"})
        lock = self.ROOT / "python" / "flat_voice_lock.txt"
        if not lock.exists():
            self.skipTest("python/flat_voice_lock.txt is on main, not on this branch")
        text = lock.read_text(encoding="utf-8")
        for name in ("numpy", "scipy", "soundfile", "cffi", "pycparser"):
            block = re.search(rf"(?m)^{name}==\S+ \\\n(    --hash=sha256:[0-9a-f]{{64}}( \\)?\n)+", text)
            self.assertTrue(block, name)

    def test_workflow(self):
        text = (self.ROOT / ".github" / "workflows" / "flat-mix-check.yml").read_text(encoding="utf-8")
        self.assertRegex(text, r"(?m)^on:\n  workflow_dispatch:\n\n")
        self.assertIn("permissions: {}", text)
        self.assertIn("if: github.ref == 'refs/heads/main'", text)
        self.assertIn("runs-on: ubuntu-24.04", text)
        self.assertIn("--require-hashes", text)
        self.assertIn("python/flat_voice_lock.txt", text)
        for bad in ("uses:", "secrets.", "upload-artifact", "actions/cache", "GITHUB_TOKEN"):
            self.assertNotIn(bad, text)


if __name__ == "__main__":
    unittest.main(verbosity=1)
