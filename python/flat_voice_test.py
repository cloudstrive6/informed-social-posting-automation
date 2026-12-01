"""Offline tests for the flat space voice: every check that can stop a job has a planted fault here.
Generated sound and made-up lines only. No network, model, graphics card or real voice. Needs ffmpeg for the pipeline tests.

  python python/flat_voice_test.py
"""
import contextlib
import datetime as dt
import hashlib
import io
import json
import re
import sys
import tempfile
import types
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

import flat_voice as voice
import flat_voice_cost as cost
import flat_voice_setup as setup
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing

SR = sound.SR
WORDS = set("""a adults about and are as ask average be before benefits big blood by call day days do dose effects eat every fell few first
 for four from glp group half have here's higher how i if in is isn't it its know less line look lower many medicine month months more
 never no not now of on one or patients people percent pills plan prescriber read rise rose safe seven she six sleep slow so some start
 still stop study take that the then they think this three to twenty two type week weeks we what when with without works year you your
 nausea apnea today helps fun""".split())
text.word_list = lambda: WORDS
REPO = Path(__file__).resolve().parent.parent


# ------------------------------------------------------------ generated sound

def buzz(seconds, hz=500 / 3):
    """A voice-like buzz: pulses through two resonances."""
    y = np.zeros(int(seconds * SR))
    y[(np.arange(int(seconds * hz)) * SR / hz).astype(int)] = 1.0
    for f, r in ((600, .985), (1300, .98)):
        y = signal.lfilter([1], [1, -2 * r * np.cos(2 * np.pi * f / SR), r * r], y)
    return .25 * y / np.abs(y).max()


def hiss(seconds, db):
    y = sound.band(np.random.default_rng(1).standard_normal(int(seconds * SR)), 3000, 7000)
    return y * .25 * 10 ** (db / 20) / np.abs(y).max()


quiet = lambda s: np.zeros(int(s * SR))


def spoken(words, hz=500 / 3, pause=.12, rate=.30):
    """A take for some read text: one buzz per word, with a real pause after each sentence."""
    parts = [quiet(.15)]
    for w in words.split():
        parts.append(buzz(rate, hz))
        if re.search(r"[.?!]$", w):
            parts.append(quiet(pause))
    return np.concatenate(parts + [quiet(.15)])


def wav(y, sr=SR):
    f = io.BytesIO()
    sf.write(f, y, sr, format="WAV", subtype="FLOAT")
    return f.getvalue()


def heard_in(words, a, b):
    ws, step = words.split(), (b - a) / len(words.split())
    return [(" " + w, a + i * step, a + (i + 1) * step) for i, w in enumerate(ws)]


class Ears:
    """Stands in for Whisper. `lines` are what it hears for each take in turn; after that it hears the whole narration."""

    def __init__(self, lines, whole):
        self.lines, self.whole = list(lines), whole

    def hear(self, y16):
        y = signal.resample_poly(y16, 3, 1)
        if self.lines:
            said = self.lines.pop(0)
            on, off, *_ = sound.edges(y)
            return said, heard_in(said, on, off)
        on, off, *_ = sound.edges(y)
        long = [g for g in sound.silences(y) if g[1] - g[0] > .25 and g[0] > on and g[1] < off]
        at = [on] + [t for g in long for t in g] + [off]
        out = []
        for said, a, b in zip(self.whole, at[::2], at[1::2], strict=True):
            out += heard_in(said, a, b)
        return " ".join(self.whole), out


class Store:
    def __init__(self, saves=True):
        self.d, self.saves = {}, saves

    def call(self, method, key="", query=None, body=b""):
        if method == "PUT" and self.saves:
            self.d[key] = body
        return self.d.get(key)

    def keys(self, prefix):
        return [k for k in self.d if k.startswith(prefix)]

    def seconds(self):
        return sum(json.loads(v)["used"] + json.loads(v)["held"] for v in self.d.values())


class FunctionTimeoutError(Exception):
    pass


class FakeModal:
    """Installs a pretend modal package. `answers` are exceptions, or functions that make or change the answer."""

    def __init__(self, make=None, answers=()):
        self.make, self.answers, self.sent, self.cancelled = make or (lambda t: spoken("a day")), list(answers), [], 0
        outer = self

        class Call:
            def __init__(self, t, seed):
                self.t, self.seed = t, seed

            def get(self, timeout):
                a = outer.answers.pop(0) if outer.answers else None
                if isinstance(a, Exception):
                    raise a
                r = {"build": voice.BUILD, "seed": self.seed, "text_sha": hashlib.sha256(self.t.encode()).hexdigest(),
                     "wav": wav(outer.make(self.t)), "render_s": 5.0, "load_s": 20.0}
                return {**r, **a} if a else r

            def cancel(self):
                outer.cancelled += 1

        def spawn(t, seed):
            outer.sent.append((t, seed))
            return Call(t, seed)
        say = types.SimpleNamespace(spawn=spawn)
        sys.modules["modal"] = types.SimpleNamespace(Cls=types.SimpleNamespace(
            from_name=lambda app, cls: (app, cls) == ("informed-flat-voice", "Voice") and (lambda: types.SimpleNamespace(say=say))))


def stops(case, code, fn, *a):
    with case.assertRaises(voice.Stop) as e:
        fn(*a)
    case.assertEqual(e.exception.code, code)
    return str(e.exception)


class Quiet(unittest.TestCase):
    def setUp(self):
        self.log = io.StringIO()
        self._out = contextlib.redirect_stdout(self.log)
        self._out.__enter__()
        self.addCleanup(self._out.__exit__, None, None, None)


# ------------------------------------------------------------ words

class Words(Quiet):
    def test_fixed_readings(self):
        for t, want in {
            "GLP-1s": "G L P ones", "GLP-1 medicine": "G L P one medicine", "the NHS": "the N H S", "the FDA's": "the F D A's",
            "15-21%": "fifteen to twenty one percent", "2.4 mg": "two point four milligrams", "2.4mg": "two point four milligrams",
            "1 mg": "one milligram", "a 15 mg dose": "a fifteen milligram dose", "0.25 mg": "zero point two five milligrams",
            "2.5-5 mg": "two point five to five milligrams", "5 mcg": "five micrograms", "3 vs. 5%": "three versus five percent",
            "1,950 people": "one thousand nine hundred fifty people", "in 2026, we": "in twenty twenty six, we",
            "March 3, 2026,": "March third, twenty twenty six,", "in 2005, we": "in two thousand five, we", "the 21st day": "the twenty first day",
            "72-week": "seventy two-week", "$1,200": "one thousand two hundred dollars", "call 911": "call nine one one",
            "HbA1c": "H B A one C", "6.5 mmol/L": "six point five millimoles per liter", "type 2": "type two", "SURMOUNT-1": "Surmount one",
        }.items():
            WORDS.update({"march"})
            self.assertEqual(text.speak(t), want, t)

    def test_anything_unclear_stops(self):
        for t in ("007", "1/2", "8:30", "1950 people", "in 2012 adults", "a 1950-day plan", "999 people", "21th day", "21-15%", "\u22125", "5\u201310", "1,000,000",
                  "a \u2014 day", "a - day", "NOT", "XYZ", "QrsTuv", "blorple", "Blorple", "e.g. now", "caf\u00e9", "day & week", "2x", "5 \u00b5g", "$1.50"):
            with self.assertRaises(text.TextProblem, msg=t):
                text.speak(t)

    def test_unapproved_medicines_stop_even_if_in_the_word_list(self):
        for t in ("Saxenda", "metformin", "liraglutide's", "Contrave", "phentermine", "newglutide", "CagriSema"):
            with self.assertRaises(text.TextProblem, msg=t) as e:
                text.chunks(["A day.", f"{t} helps."])
            self.assertEqual(e.exception.items, [("medicine name not approved", t)])

    def test_only_approved_spellings_reach_the_voice(self):
        approved = {"tirzepatide": "tur-zeppa-tide", "Zepbound": "Zep-bound", "Mounjaro": "Mown-jar-oh", "Foundayo": "Fown-day-oh",
                    "semaglutide": "semaglutide", "Wegovy": "We-govy", "Ozempic": "O-zempic", "orforglipron": "or-for-glip-ron",
                    "Rybelsus": "Rye-bell-sus", "retatrutide": "retta-troo-tide"}
        self.assertEqual(set(text.SAY) | {"semaglutide"}, set(text.NAMES))
        for name, say in approved.items():
            c = text.chunks([f"{name} helps."])[0]
            self.assertEqual(c["words"], [name, "helps."])                       # captions keep the real name
            self.assertIn(name, c["text"])
            self.assertEqual(text.voice_text(c["text"]), f"{say} helps.")
        terms = json.loads((REPO / "config/pronunciations.json").read_text(encoding="utf-8"))["terms"]
        for term in text.curated():                                             # curated respellings are never sent
            self.assertEqual(text.voice_text(term), term)
            self.assertNotIn(next(v for k, v in terms.items() if k.lower() == term), text.SAY.values())
        for k in ("GLP-1", "GLP-1s", "GIP", "SGLT2", "HbA1c", "A1c"):           # letters agree with the curated list
            self.assertEqual(text.letters(text.speak(k)), text.letters(terms[k]), k)

    def test_chunks(self):
        ten = "we take a day for your plan and we sleep."
        cs = text.chunks([" ".join([ten] * 4), "You. Do."])
        self.assertEqual([(c["scene"], len(c["text"].split())) for c in cs], [(0, 30), (0, 10), (1, 2)])
        self.assertEqual([w for c in cs for w in c["words"]], (" ".join([ten] * 4) + " You. Do.").split())
        self.assertEqual(len(text.chunks(["day " * 49 + "day."])), 1)            # one long sentence is its own chunk
        with self.assertRaises(text.TextProblem):
            text.chunks(["day " * 60 + "day."])

    def test_compare_finds_each_fault(self):
        line = "Tirzepatide is not safe for twenty two people with nausea or apnea, so start with less, about 2.4 mg."
        ok = text.speak(line)
        self.assertEqual(text.compare(ok, "Terzepatide is not safe for 22 people with nausea or apnea. So start with less, about 2.4mg.")[0], [])
        for old, new, want in (("is not", "is", "negative"), ("people", "people never", "negative"), ("22", "23", "number"), ("2.4", "24", "number"),
                               ("2.4mg", "2.4mcg", "number"), ("less", "more", "turning"), ("start", "stop", "turning"),
                               ("Terzepatide", "Tozepatide", "medicine name"), ("apnea", "up near", "medical term"),
                               ("with nausea", "in the fun", "words")):
            heard = "Terzepatide is not safe for 22 people with nausea or apnea. So start with less, about 2.4mg.".replace(old, new, 1)
            bad, _ = text.compare(ok, heard)
            self.assertTrue(any(b.startswith(want) for b in bad) and all(b.startswith(text.PROBLEMS) for b in bad), (new, bad))
            self.assertFalse(any(w in " ".join(bad).lower() for w in ("nausea", "people", "tirzepatide")))
        for h in ("found AO", "FoundAO", "found day-o", "found day, oh", "Foundayo"):
            self.assertEqual(text.fix_names(text.letters(h)).count("foundayo"), 1, h)
        for h in ("foundio", "foundeo", "found io", "found a", "found out", "found day", "Foudeo"):
            self.assertEqual(text.fix_names(text.letters(h)).count("foundayo"), 0, h)

    def test_spaces_inside_whisper_numbers(self):
        self.assertEqual(text.compare(text.speak("about 15-21% of 1,800 people"), "About 15 -21 % of 1 ,800 people.")[0], [])

    def test_odd_whisper_text_never_crashes(self):
        for h in ("", "1950s", "1/2", "8:30", "$1.50", "007", "99999999", "caf\u00e9 5\u00b5g", "...", "- -", "21th"):
            text.compare("a day", h)


# ------------------------------------------------------------ sound

class Sounds(Quiet):
    def take(self, y, line="We take a day for your plan. We sleep.", said=None):
        c = text.chunks([line])[0]
        return voice.check_take(c, y, Ears([said or line], []))

    def test_good_take_passes(self):
        r = self.take(spoken("We take a day for your plan. We sleep."))
        self.assertTrue(r["ok"], r["problems"])

    def fails(self, y, why, **k):
        r = self.take(y, **k)
        self.assertFalse(r["ok"])
        self.assertTrue(any(why in p for p in r["problems"]), r["problems"])

    def test_each_fault(self):
        good = spoken("We take a day for your plan. We sleep.")
        self.fails(good[:-int(.35 * SR)], "cut off")
        self.fails(good[int(.2 * SR):], "already on")
        self.fails(spoken("We take a day for your plan. We sleep.", hz=500 / 3 * 2 ** (3.6 / 12)), "pitch")
        self.fails(spoken("We take a day for your plan. We sleep.", hz=500 / 3 * 2 ** (-3.6 / 12)), "pitch")
        self.fails(spoken("We take a day for your plan. We sleep.", rate=.19), "speed")
        self.fails(spoken("We take a day for your plan. We sleep.", rate=.46), "speed")
        self.fails(spoken("We take a day for your plan. We sleep.", pause=0), "no real pause")
        self.fails(good, "words", said="We think some other line is here now.")

    def test_so_needs_a_pause_but_other_commas_only_warn(self):
        y = np.concatenate([quiet(.15), buzz(1.8), quiet(.15)])
        for line, ok in (("We take a plan, so ask.", False), ("We take a plan, and ask.", True)):
            r = self.take(y, line=line)
            self.assertEqual(r["ok"], ok, r["problems"])
            self.assertEqual(len(r["warnings"]), int(ok))

    def test_first_consonant(self):
        for db, ok in ((-12, True), (-45, False)):
            y = np.concatenate([quiet(.15), hiss(.1, db), buzz(1.5), quiet(.15)])
            r = self.take(y, line="For you we plan a day.")
            self.assertEqual(r["ok"], ok, r["problems"])
        for w, soft in (("for", 1), ("so", 1), ("she", 1), ("think", 1), ("six", 1), ("stop", 1), ("the", 0), ("that", 0), ("slow", 0), ("day", 0), ("sure", 0)):
            self.assertEqual(bool(voice.HISS.match(w)), bool(soft), w)

    def test_unusable_audio(self):
        for y in (quiet(1), buzz(.2), buzz(1) * np.nan, np.stack([buzz(1)] * 2, 1), np.tile(buzz(1), 91)):
            with self.assertRaises(ValueError):
                sound.read_wav(wav(y))
        with self.assertRaises(ValueError):
            sound.read_wav(wav(buzz(1), 8000))
        for data in (b"not a sound", b"", None):
            with self.assertRaises(ValueError):
                sound.read_wav(data if data is not None else wav(buzz(1))[:30])

    def test_finish(self):
        raw = spoken("a day. " * 8)
        done = sound.master(raw)
        self.assertAlmostEqual(sound.lufs(done), -16, delta=.1)
        self.assertLessEqual(20 * np.log10(sound.true_peak(done)), -1.5)
        self.assertEqual(len(done), len(raw))
        self.assertGreater(sound.sharpness(done), .9 * sound.sharpness(raw))
        rng = np.random.default_rng(3)
        smear = signal.fftconvolve(raw, rng.standard_normal(480) * np.hanning(480), "same")      # a "can" sound
        self.assertLess(sound.sharpness(smear), .9 * sound.sharpness(raw))

    def test_limiter_matches_the_slow_version(self):
        need = np.ones(20000)
        need[[3000, 3100, 9000, 15000]] = [.5, .8, .3, .9]
        g = np.minimum(sound.uniform_filter1d(sound.minimum_filter1d(need, int(.006 * SR) | 1), int(.003 * SR) | 1), 1)
        v, a, slow = 1.0, np.exp(-1 / (.03 * SR)), []
        for x in g:
            v = min(x, 1 - (1 - v) * a)
            slow.append(v)
        np.testing.assert_allclose(sound.limiter_gain(need), slow, atol=1e-9)


# ------------------------------------------------------------ the take chooser

class Chooser(Quiet):
    mk = staticmethod(lambda rows: {f"c{n}_{i}": {"chunk": n, "ok": ok, "st": st} for i, (n, st, ok) in enumerate(rows)})

    def test_same_as_the_prototype(self):
        mk, ch = self.mk, voice.choose
        self.assertEqual(ch(mk([(0, 0, True), (1, 3.0, True)]), [0, 1])[1], [])
        self.assertEqual(ch(mk([(0, 0, True), (1, 3.01, True)]), [0, 1]), (None, [(0, 1)]))
        self.assertEqual(ch(mk([(0, 0, True), (1, 1, False), (1, 5, True)]), [0, 1])[1], [(0, 1)])
        self.assertEqual(ch(mk([(0, 0, True), (1, 5, True), (2, 5, True), (3, 0, True)]), [0, 1, 2, 3])[1], [(0, 1), (2, 3)])
        p, g = ch(mk([(0, 2, True), (1, 4.5, True), (1, 0, True), (2, 0, True)]), [0, 1, 2])
        self.assertEqual((g, p[1]), ([], "c1_2"))
        self.assertEqual(ch(mk([(0, -2.5, True), (1, 0, True), (1, 2.5, True), (2, 5, True)]), [0, 1, 2])[1], [(1, 2)])

    def test_gaps_and_missing_chunks_in_one_round(self):
        res = self.mk([(0, 0, True), (1, 5, True), (2, 0, False), (3, 0, True), (4, 4, True)])
        self.assertEqual(voice.review(res, [0, 1, 2, 3, 4]), (None, [2], [(0, 1), (3, 4)]))


# ------------------------------------------------------------ word times

class Times(Quiet):
    def test_align(self):
        for said, heard, want in (
            (["Foundayo", "helps"], [(" found", 0, .4), (" day", .4, .6), ("-o", .6, .8), (" helps", .8, 1.2)], .8),      # a split name
            (["G L P one", "helps"], [(" GLP", 0, .5), ("-1", .5, .8), (" helps", .8, 1.2)], .8),                        # joined parts
            (["fifteen to twenty one percent", "of"], [(" 15", 0, .4), ("-21", .4, .8), ("%", .8, 1.4), (" of", 1.4, 1.6)], 1.4),
            (["she", "really", "helps"], [(" she", 0, .3), (" helps", .9, 1.2)], .3),                                    # a missing word
            (["she", "jumps", "helps"], [(" she", 0, .3), (" wonks", .4, .8), (" helps", .9, 1.2)], .3),                 # a wrong guess
        ):
            got = timing.align(said, heard)
            self.assertEqual(len(got), len(said))
            self.assertGreaterEqual(got[1][0], want - .01)
            self.assertTrue(all(a <= b for a, b, _ in got) and all(x[1] <= y[0] + 1e-9 for x, y in zip(got, got[1:])), got)
        for heard in ([], [(" qqq", 0, 1)]):
            with self.assertRaises(timing.TimingProblem):
                timing.align(["fabulous"], heard)

    def test_real_gaps_win_over_whisper(self):
        rough = [(0, .3, 1), (.3, .62, 1), (.9, 1.2, 1), (1.2, 1.6, 1)]
        out = timing.correct(["a", "b,", "c", "d"], rough, [(.72, .95)], .05, 1.5)
        self.assertEqual([tuple(round(x, 3) for x in w) for w in out], [(.05, .34), (.34, .72), (.95, 1.24), (1.24, 1.5)])     # real edges as they are, the rest 40 ms later
        out = timing.correct(["a", "b", "c", "d"], rough, [], .05, 1.5)                  # no real gap, so no gap
        self.assertEqual([o[1] for o in out[:-1]], [o[0] for o in out[1:]])
        out = timing.correct(["a", "b", "c"], [(0, 1, 1), (.2, .3, 1), (.1, .4, 1)], [], .1, 1.0)      # out of order
        self.assertTrue(all(a < b for a, b in out) and all(x[1] <= y[0] for x, y in zip(out, out[1:])))
        with self.assertRaises(timing.TimingProblem):
            timing.correct(["a", "b"], [(0, 1, 1), (3, 4, 1)], [(.4, .7)], 0, 4)
        with self.assertRaises(timing.TimingProblem):
            timing.correct(["a", "b", "c"], [(0, 1, 1)] * 3, [], 0, .05)

    def test_lost_words_stop(self):
        y = np.concatenate([quiet(.2), buzz(2), quiet(.2)])
        c = text.chunks(["We take a day for your plan now."])[0]
        timing.chunk_times(c, heard_in("We take a day for your plan now.", .2, 2.2), y, 0, 2.4)
        with self.assertRaises(timing.TimingProblem):
            timing.chunk_times(c, heard_in("We take a", .2, 2.2), y, 0, 2.4)

    def test_check_finds_each_fault(self):
        script = {"scenes": [{"id": "s1", "text": "One day."}, {"id": "s2", "text": "Two."}]}
        y = np.concatenate([quiet(.15), buzz(.5), quiet(.4), buzz(.4), quiet(.35)])
        good = {"fps": 60, "duration": 1.8, "scenes": [
            {"id": "s1", "start": .15, "end": .65, "words": [{"w": "One", "start": .15, "end": .4}, {"w": "day.", "start": .4, "end": .65}]},
            {"id": "s2", "start": 1.05, "end": 1.45, "words": [{"w": "Two.", "start": 1.05, "end": 1.45}]}]}
        self.assertEqual(timing.check(script, good, len(y), y), [])

        def change(fn):
            t = json.loads(json.dumps(good))
            fn(t)
            return t
        w = lambda t, s, i: t["scenes"][s]["words"][i]
        faults = [
            (lambda t: t["scenes"][0]["words"].pop(), "rebuild"), (lambda t: w(t, 0, 1).update(w="day"), "rebuild"),
            (lambda t: t["scenes"].reverse(), "IDs"), (lambda t: w(t, 0, 1).update(start=.3), "order"),
            (lambda t: (w(t, 0, 0).update(start=-.1), t["scenes"][0].update(start=-.1)), "order"),
            (lambda t: (w(t, 1, 0).update(end=9), t["scenes"][1].update(end=9)), "order"), (lambda t: w(t, 0, 0).update(end=.15), "order"),
            (lambda t: t["scenes"][0].update(start=0), "scene times"), (lambda t: t.update(duration=1.81), "whole number"),
            (lambda t: t.update(duration=1.85), "whole number"), (lambda t: t.update(fps=30), "whole number"),
            (lambda t: (w(t, 1, 0).update(start=1.25), t["scenes"][1].update(start=1.25)), "its sound"),
            (lambda t: (w(t, 1, 0).update(start=.8), t["scenes"][1].update(start=.8)), "its sound")]
        for fn, why in faults:
            got = timing.check(script, change(fn), len(y), y)
            self.assertTrue(any(why in b for b in got), (why, got))
        self.assertTrue(timing.check(script, good, len(y) - 1))


# ------------------------------------------------------------ cost

class Cost(Quiet):
    def test_signature_matches_the_published_examples(self):
        head = {"host": "examplebucket.s3.amazonaws.com", "x-amz-date": "20130524T000000Z", "x-amz-content-sha256": hashlib.sha256(b"").hexdigest()}
        sig = lambda path, qs, h: cost.sign("AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1", "GET", path, qs, h).split("=")[-1]
        self.assertEqual(sig("/test.txt", "", {**head, "range": "bytes=0-9"}), "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41")
        self.assertEqual(sig("/", "max-keys=2&prefix=J", head), "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7")

    def test_b2_calls(self):
        env, seen = {"B2_KEY_ID": "k", "B2_APPLICATION_KEY": "s"}, []
        pages = [b"<r xmlns='x'><Contents><Key>a/1.json</Key></Contents><NextContinuationToken>t+/=</NextContinuationToken></r>",
                 b"<r xmlns='x'><Contents><Key>a/2.json</Key></Contents></r>"]
        b = cost.B2(env, lambda r: seen.append(r) or pages[len(seen) - 1])
        self.assertEqual(b.keys("a/"), ["a/1.json", "a/2.json"])
        self.assertIn("continuation-token=t%2B%2F%3D", seen[1].full_url)
        self.assertTrue(seen[0].full_url.startswith("https://s3.us-west-004.backblazeb2.com/informed-lab-media?"))
        self.assertRaises(cost.CostStop, cost.B2, {})

        def fail(code):
            def f(r):
                raise cost.urllib.error.HTTPError("u", code, "m", {}, None)
            return f
        self.assertIsNone(cost.B2(env, fail(404)).call("GET", "x"))
        self.assertRaises(cost.CostStop, cost.B2(env, fail(403)).call, "GET", "x")
        cost.time, real = types.SimpleNamespace(sleep=lambda s: None), cost.time
        self.addCleanup(setattr, cost, "time", real)
        self.assertRaises(cost.CostStop, cost.B2(env, fail(503)).call, "GET", "x")

    def test_limits(self):
        g = cost.Guard("short", Store())
        self.assertRaises(cost.CostStop, g.hold, cost.JOB_LIMIT["short"] + 1)
        self.assertEqual(g.store.d, {})                                         # refused before anything was saved
        s = Store()
        s.d[g.month + "x.json"] = json.dumps({"used": cost.MONTH_LIMIT - 100, "held": 0}).encode()
        a = cost.Guard("short", s)
        a.hold(100)
        b = cost.Guard("short", s)
        self.assertRaises(cost.CostStop, b.hold, 1)
        self.assertEqual(s.seconds(), cost.MONTH_LIMIT)                        # the refused job set nothing aside
        a.spend(40, 100)
        a.release()
        b.hold(50)

    def test_two_jobs_at_once_and_a_dead_job(self):
        s = Store()
        s.d[cost.Guard("short", s).month + "dead.json"] = json.dumps({"used": 0, "held": cost.MONTH_LIMIT - 150}).encode()      # a dead job still counts
        a, b = cost.Guard("short", s), cost.Guard("short", s)
        keys, done = s.keys, []

        def keys_race(p):                                                       # b saves its record while a is still checking
            if not done:
                done.append(1)
                b.held = 100
                b.save()
            return keys(p)
        s.keys = keys_race
        self.assertRaises(cost.CostStop, a.hold, 100)

    def test_bad_records_stop(self):
        self.assertRaises(cost.CostStop, cost.Guard("short", Store(saves=False)).hold, 1)
        for body in (b"", b"null", b'{"used": -5, "held": 0}', b'{"used": "1", "held": 0}', b'{"used": 1}'):
            s = Store()
            g = cost.Guard("short", s)
            s.d[g.month + "x.json"] = body
            self.assertRaises((cost.CostStop, ValueError), g.hold, 1)

    def test_records_hold_numbers_only_and_a_new_month_starts_at_zero(self):
        s = Store()
        g = cost.Guard("short", s, dt.datetime(2026, 12, 31, tzinfo=dt.timezone.utc))
        g.hold(5)
        self.assertRegex(next(iter(s.d)), r"^flat-voice/cost/2026-12/[0-9a-f]{16}\.json$")
        self.assertEqual(json.loads(next(iter(s.d.values()))), {"used": 0.0, "held": 5})
        self.assertEqual(cost.Guard("short", s, dt.datetime(2027, 1, 1, tzinfo=dt.timezone.utc)).store.keys("flat-voice/cost/2027-01/"), [])


# ------------------------------------------------------------ Modal

class Calls(Quiet):
    def client(self, *answers, kind="short"):
        self.fake, self.store = FakeModal(answers=answers), Store()
        self.guard = cost.Guard(kind, self.store)
        self.guard.hold(50)
        return voice.Modal(self.guard)

    def test_good_call(self):
        data, load = self.client().take("a day", 7)
        self.assertEqual((self.fake.sent, load, self.guard.used), ([("a day", 7)], 20.0, 5.0))
        sound.read_wav(data)

    def test_one_retry_only(self):
        self.client(RuntimeError("private text")).take("a day", 7)
        self.assertEqual((len(self.fake.sent), self.guard.used), (2, 245.0))     # the failed call is counted as paid for
        why = stops(self, 5, self.client(RuntimeError("private text"), RuntimeError("x")).take, "a day", 7)
        self.assertEqual((len(self.fake.sent), self.guard.used), (2, 480.0))
        self.assertNotIn("private", why + self.log.getvalue())

    def test_a_timeout_is_never_retried(self):
        for e in (TimeoutError(), FunctionTimeoutError()):
            stops(self, 5, self.client(e).take, "a day", 7)
            self.assertEqual((len(self.fake.sent), self.fake.cancelled, self.guard.used), (1, 1, 240.0))

    def test_wrong_answers_stop_without_a_retry(self):
        for a in ({"build": "another voice"}, {"seed": 8}, {"text_sha": "0"}):
            stops(self, 5, self.client(a).take, "a day", 7)
            self.assertEqual(len(self.fake.sent), 1)

    def test_bad_numbers_count_as_a_failed_call(self):
        self.client({"render_s": -1}).take("a day", 7)
        self.assertEqual((len(self.fake.sent), self.guard.used), (2, 245.0))

    def test_limits_are_checked_before_a_retry_and_after_slow_calls(self):
        m = self.client(RuntimeError(), kind="test")
        self.guard.used = cost.JOB_LIMIT["test"] - 200
        self.assertRaises(cost.CostStop, m.take, "a day", 7)
        self.assertEqual(len(self.fake.sent), 1)                                # the retry was never sent
        m = self.client({"render_s": 130}, kind="short")
        m.take("a day", 7)
        self.store.d[self.guard.month + "x.json"] = json.dumps({"used": cost.MONTH_LIMIT, "held": 0}).encode()
        self.assertRaises(cost.CostStop, m.take, "a day", 7)
        self.assertEqual(len(self.fake.sent), 1)


# ------------------------------------------------------------ the whole job

class Job(Quiet):
    SCENES = ["We take a day for your plan. We sleep.", "Now Foundayo helps in 72 weeks."]

    def setUp(self):
        super().setUp()
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir, self.store = Path(d.name), Store()
        real = cost.B2, voice.Ears
        self.addCleanup(lambda: (setattr(cost, "B2", real[0]), setattr(voice, "Ears", real[1])))
        cost.B2 = lambda: self.store

    def run_job(self, makes=None, hears=None, scenes=None, whole=None, extra=(), answers=()):
        scenes = scenes or self.SCENES
        (self.dir / "script.json").write_text(json.dumps({"id": "t", "kind": "short", "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(scenes)]}))
        try:
            said = [c["text"] for c in text.chunks(scenes)]
        except text.TextProblem:
            said = []
        self.fake = FakeModal(makes or spoken, answers)
        voice.Ears = lambda: Ears(hears or [t for t in said for _ in range(2)], whole or said)
        return voice.main(["--script", str(self.dir / "script.json"), "--work", str(self.dir / "work"), "--out", str(self.dir / "n.wav"),
                           "--timing", str(self.dir / "t.json"), *extra])

    def outputs(self):
        return sorted(p.name for p in self.dir.rglob("*") if p.is_file() and p.name != "script.json")

    def test_good_job(self):
        self.assertEqual(self.run_job(), 0, self.log.getvalue())
        self.assertEqual(self.outputs(), ["n.wav", "t.json", "voice.json"])      # no takes on disk
        info, t = sf.info(str(self.dir / "n.wav")), json.loads((self.dir / "t.json").read_text(encoding="utf-8"))
        self.assertEqual((info.samplerate, info.channels, info.frames), (48000, 1, round(t["duration"] * 60) * 800))
        self.assertEqual([w["w"] for s in t["scenes"] for w in s["words"]], " ".join(self.SCENES).split())
        self.assertAlmostEqual(t["scenes"][0]["start"], .17, delta=.03)
        self.assertGreater(t["scenes"][1]["start"] - t["scenes"][0]["end"], .5)
        self.assertEqual([s for _, s in self.fake.sent], [1000, 1001] * 2)
        self.assertIn("Now Fown-day-oh helps in seventy two weeks.", [x for x, _ in self.fake.sent])
        for w in ("foundayo", "fown", "sleep", "seventy", "b2_", str(self.dir).lower()):
            self.assertNotIn(w, self.log.getvalue().lower())
        self.assertEqual(json.loads(next(iter(self.store.d.values())))["held"], 0)

    def test_out_of_rounds(self):
        self.assertEqual(self.run_job(hears=["some other line here"] * 12), 3)
        self.assertEqual((len(self.fake.sent), self.outputs()), (12, []))
        self.assertEqual([s for _, s in self.fake.sent][-2:], [3000, 3001])

    def test_takes_that_dont_fit_together(self):
        high = lambda t: spoken(t, hz=500 / 3 * 2 ** ((-2.5 if t.startswith("We") else 2.5) / 12))
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(makes=high, hears=[t for t in said for _ in range(2)] * 3), 3)
        self.assertIn("neighbours too far apart [(0, 1)]", self.log.getvalue())

    def test_unusable_sound_fails_its_take_and_gets_one_new_round(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        broken = {"wav": b"not a sound"}
        self.assertEqual(self.run_job(answers=[broken, {"wav": wav(quiet(1))}], hears=[said[1]] * 2 + [said[0]] * 2), 0, self.log.getvalue())
        self.assertEqual([s for _, s in self.fake.sent], [1000, 1001, 1000, 1001, 2000, 2001])

    def test_finished_narration_is_checked(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(whole=[said[0], said[1].replace("seventy two", "seventy")]), 6)
        self.assertEqual(self.outputs(), [])

    def test_finished_sound_faults(self):
        for name, fake in (("sharpness", lambda y: 1.0 if len(y) % 800 else .5), ("lufs", lambda y: -14.0), ("true_peak", lambda y: 1.0)):
            real = getattr(sound, name)
            if name == "sharpness":
                calls = iter((.8, 1.0))
                fake = lambda y: next(calls)
            if name == "lufs":
                fake = lambda y, real=real: real(y) + 2 if sys._getframe(1).f_code.co_name == "finish" else real(y)
            setattr(sound, name, fake)
            try:
                self.assertEqual(self.run_job(), 6, name)
            finally:
                setattr(sound, name, real)
            self.assertEqual(self.outputs(), [])

    def test_pace_change_stays_within_ten_percent(self):
        chunk = text.chunks(["We take a day for your plan."])
        for rate, want in ((.22, .90), (.44, 1.10)):
            y = spoken("We take a day for your plan.", rate=rate)
            on, off, *_ = sound.edges(y)
            *_, tempo = voice.build(chunk, ["x"], {"x": {"on": on, "off": off}}, {"x": y})
            self.assertAlmostEqual(tempo, want)

    def test_timing_fault_stops_the_job(self):
        real, voice.timing.check = voice.timing.check, lambda *a: ["planted"]
        self.addCleanup(setattr, voice.timing, "check", real)
        self.assertEqual(self.run_job(), 6)
        self.assertEqual(self.outputs(), [])

    def test_words_stop_before_anything_is_loaded_or_sent(self):
        self.assertEqual(self.run_job(scenes=["Saxenda helps.", "The blorple fell."]), 2)
        self.assertEqual((self.fake.sent, self.store.d), ([], {}))
        self.assertEqual(json.loads((self.dir / "work/problems.json").read_text()),
                         [{"problem": "medicine name not approved", "word": "Saxenda"}, {"problem": "unknown word or name", "word": "blorple"}])
        self.assertNotIn("axenda", self.log.getvalue())

    def test_text_only_and_existing_files(self):
        self.assertEqual(self.run_job(extra=["--text-only"]), 0)
        self.assertEqual(self.fake.sent, [])
        (self.dir / "n.wav").write_bytes(b"someone else's")
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(((self.dir / "n.wav").read_bytes(), self.fake.sent), (b"someone else's", []))

    def test_month_limit_stops_before_anything_is_sent(self):
        self.store.d[cost.Guard("short", self.store).month + "x.json"] = json.dumps({"used": cost.MONTH_LIMIT, "held": 0}).encode()
        self.assertEqual(self.run_job(), 4)
        self.assertEqual((self.fake.sent, self.outputs()), ([], []))

    def test_errors_never_show_their_text(self):
        def boom():
            raise RuntimeError("We take a day")
        cost.B2 = boom
        self.assertEqual(self.run_job(), 1)
        self.assertNotIn("take a day", self.log.getvalue())

    def test_both_files_or_neither(self):
        out, t = self.dir / "a.wav", self.dir / "a.json"
        stops(self, 6, voice.write_outputs, buzz(1), {"duration": 2.0}, out, t)
        self.assertEqual(self.outputs(), [])


# ------------------------------------------------------------ the Modal app and its setup

class App(Quiet):
    def load(self):
        keep = lambda *a, **k: (lambda f: f)
        chain = types.SimpleNamespace()
        chain.apt_install = chain.pip_install = chain.env = lambda *a, **k: chain
        self.opts = []

        class FakeApp:
            def __init__(s, name):
                self.name = name

            def cls(s, **k):
                self.opts.append(k)
                return lambda c: c
            function = cls
        m = types.SimpleNamespace(App=FakeApp, Volume=types.SimpleNamespace(from_name=lambda n, **k: n),
                                  Image=types.SimpleNamespace(debian_slim=lambda **k: chain), enter=keep, method=keep)
        sys.modules["modal"] = m
        ns = {"__name__": "app"}
        exec(compile(setup.APP_FILE.read_text(encoding="utf-8"), "app", "exec"), ns)
        return ns

    def test_limits_and_pins(self):
        ns = self.load()
        o = self.opts[0]
        self.assertEqual((self.name, ns["vol"], o["gpu"], o["max_containers"], o["retries"], o["timeout"]),
                         ("informed-flat-voice", "informed-flat-voice", "L4", 1, 0, cost.FAILED_CALL_SECONDS))
        self.assertLessEqual(o["scaledown_window"], 10)
        self.assertNotIn("gpu", self.opts[1])
        self.assertEqual(ns["BUILD"], voice.BUILD)
        for x in (ns["REV"], *ns["REF_FILES"].values()):
            self.assertIn(x[:8], ns["BUILD"])
        self.assertEqual(ns["MAX_WORDS"], text.HARD_MAX)
        self.assertNotRegex(setup.APP_FILE.read_text(encoding="utf-8"), r"fastapi|web_endpoint|asgi|wsgi|web_server|kg-|\.from_registry")

    def test_requests(self):
        check = self.load()["check_request"]
        check("Fown-day-oh helps, doesn't it?", 1000)
        for t, seed in (("", 1), ("a " * 61, 1), ("a" * 601, 1), ("a\nb", 1), ("<x>", 1), (5, 1), ("a", -1), ("a", True), ("a", "1"), ("a", 10 ** 6)):
            self.assertRaises(ValueError, check, t, seed)

    def test_wrong_files_stop_before_the_model(self):
        check = self.load()["check_files"]
        with tempfile.TemporaryDirectory() as d:
            self.assertRaises(RuntimeError, check, d, {"a": "0"})
            Path(d, "a").write_bytes(b"x")
            self.assertRaises(RuntimeError, check, d, {"a": "0"})
            check(d, {"a": hashlib.sha256(b"x").hexdigest()})
        load = setup.APP_FILE.read_text(encoding="utf-8").split("def load")[1]
        self.assertLess(load.index("check_files"), load.index("import torch"))

    def test_refs_are_checked(self):
        s = Store()
        with tempfile.TemporaryDirectory() as d:
            stops(self, 1, setup.refs, d, s)
            for n in setup.app_value("REF_FILES"):
                s.d[f"flat-voice/refs/{n}"] = b"another voice"
            stops(self, 1, setup.refs, d, s)
            self.assertEqual(list(Path(d).iterdir()), [])

    def test_parity_faults(self):
        good = {"passed": 5, "right": 9, "st": 1.8, **setup.BASE}
        self.assertEqual(setup.parity_problems(good, 1.9), [])
        for k, v in (("right", 7), ("st", 4.1), ("st", float("nan")), ("wpm", setup.BASE["wpm"] * 1.2), ("sharpness", setup.BASE["sharpness"] * .8)):
            self.assertEqual(len(setup.parity_problems({**good, k: v}, 1.9)), 1, k)
        self.assertEqual(len(setup.parity_problems(good, 3)), 1)

    def test_workflow_is_manual_and_uploads_nothing(self):
        y = (REPO / ".github/workflows/flat-voice-setup.yml").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"^on:\n((?:  .*\n)+)", y, re.M)[0].split()[0], "workflow_dispatch:")
        self.assertNotRegex(y, r"schedule:|push:|pull_request|uses:|upload-artifact|actions/cache|gh release|kg-|contents: write")
        self.assertIn("permissions: {}", y)
        self.assertEqual(set(re.findall(r"secrets\.(\w+)", y)), {"MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET", "B2_KEY_ID", "B2_APPLICATION_KEY"})
        self.assertNotIn("${{ secrets", y.split("steps:")[0])


if __name__ == "__main__":
    unittest.main()
