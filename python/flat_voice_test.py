"""Offline tests for the flat space voice: every check that can stop a job has a planted fault here.
Generated sound and made-up lines only. No network, model, graphics card or real voice. Needs ffmpeg for the pipeline tests.

  python python/flat_voice_test.py
"""
import contextlib
import datetime as dt
import hashlib
import importlib.util
import io
import json
import os
import re
import signal as signals
import sys
import tempfile
import types
import unittest
from fractions import Fraction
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
 nausea apnea today helps fun march may august november share pen pens could would safe unsafe likely raises reduces most rare severe
 adults just really home talk before prescriber's copay costs sales reached met review joint advisory found began fell during text joined
 volunteers study refrigerated over under typical counseling fiber color coming into healthcare health care says says taken newmab newtinib
 newstatin metho trexate pheno hero plan milk magnesia wort st johns case counting doctor doctors reading oz g here ten times use had eating after good at can but months food""".split())
text.word_list = lambda: WORDS
REPO = Path(__file__).resolve().parent.parent
PROVED = {"image build": 0.15, "interrupted gpu start": True, "volume": True}      # tests of everything after the proof gate use this


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


worker, model = load(setup.WORKER_FILE, "flat_voice_worker"), load(setup.MODEL_FILE, "flat_voice_model")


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
    """Stands in for Whisper. `lines` are what it hears for each take, and each chunk of the finished sound, in turn. After
    those it hears each chunk correctly (`said`). It hears `whole` for the whole narration."""

    def __init__(self, lines, whole, said=()):
        self.lines, self.whole, self.said, self.turn = list(lines), whole, said or whole, 0

    def hear(self, y16):
        y = signal.resample_poly(y16, 3, 1)
        on, off, *_ = sound.edges(y)
        long = [g for g in sound.silences(y) if g[1] - g[0] > .25 and g[0] > on and g[1] < off]
        if not long:                                                        # one take or one chunk
            if self.lines:
                said = self.lines.pop(0)
            else:
                said, self.turn = self.said[self.turn % len(self.said)], self.turn + 1
            return said, heard_in(said, on, off)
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
        return sum(json.loads(v)["used"] + json.loads(v)["held"] for k, v in self.d.items() if "/cost/" in k)


REAL_EXIT = os._exit
os._exit = lambda code: REAL_EXIT(99)               # so a test run that's ended early never looks like a pass


class AuthError(Exception):
    pass


class FakeModal:
    """Installs a pretend modal package with temporary apps and Sandboxes. `answers` apply to each take in turn:
      a dict changes the answer, "end" ends the Sandbox, "bad" fails the take, and an exception is raised while it's read.
    `boot` can be "silent", "load" (the model doesn't load), "again" (it starts twice) or "other" (a wrong build)."""

    def __init__(self, make=None, answers=(), boot="", hide_interrupt=False, create_fails=False, unconfirmed=False):
        self.make, self.answers, self.boot = make or (lambda t: spoken("a day")), list(answers), boot
        self.sent, self.boxes, self.approved, self.apps, self.builds, self.uploads, self.model_ok = [], [], [], [], 0, [], True
        self.hide_interrupt, self.create_fails, self.unconfirmed, self.sandbox_calls, outer = hide_interrupt, create_fails, unconfirmed, [], self

        class Box:
            def __init__(box, args, options):
                box.args, box.options, box.files, box.ended, box.waited = args, options, {}, False, False
                box.lines = ["MODEL AND VOICE FILES APPROVED\n"] if "model" in args[2] and outer.model_ok else []
                if "worker" in args[2] and outer.boot != "silent":
                    box.lines = [json.dumps({"boot": "first"})[:9], json.dumps({"boot": "first"})[9:] + "\n"]

                class In:
                    def write(_, line):
                        row = json.loads(line)
                        if "approve" in row:
                            outer.approved.append(row["approve"])
                            build = "another voice" if outer.boot == "other" else voice.BUILD
                            box.lines.append(json.dumps({"load_failed": "OSError"} if outer.boot == "load" else {"boot": "second"}
                                                        if outer.boot == "again" else {"ready": True, "build": build, "load_s": 20.0}) + "\n")
                            return
                        outer.sent.append((row["text"], row["seed"]))
                        a = outer.answers.pop(0) if outer.answers else {}
                        if a == "end":
                            return
                        data = wav(outer.make(row["text"])) if not isinstance(a, dict) or "wav" not in a else a.pop("wav")
                        box.files[f"/tmp/takes/{row['n']}.wav"] = data
                        out = {"n": row["n"], "seed": row["seed"], "render_s": 5.0, "wav_sha": hashlib.sha256(data).hexdigest(),
                               "text_sha": hashlib.sha256(row["text"].encode()).hexdigest()}
                        if a == "bad":
                            out = {"n": row["n"], "failed": "time", "render_s": 90.0}
                        box.lines.append(a if isinstance(a, BaseException) else json.dumps({**out, **(a if isinstance(a, dict) else {})}) + "\n")

                    def drain(_):
                        pass
                box.stdin = In()
                box.filesystem = types.SimpleNamespace(read_bytes=lambda p: box.files[p])

            @property
            def stdout(box):
                while box.lines:
                    line = box.lines.pop(0)
                    if isinstance(line, BaseException):
                        raise line
                    yield line

            def wait(box, raise_on_termination=True):
                return 0 if outer.model_ok else 1

            def terminate(box, wait=False):
                if outer.unconfirmed:
                    raise ConnectionError("workspace secret-name")
                box.ended, box.waited = True, wait

        class TempApp:
            def __init__(app, name):
                app.name, app.app_id, app.running = name, "ap-" + "Ab1" * 7 + "x", False
                outer.apps.append(app)

            @contextlib.contextmanager
            def run(app, **options):
                assert not options, options                          # never detached
                app.running = True
                try:
                    yield app
                except KeyboardInterrupt:                           # the real client hides this one
                    if not outer.hide_interrupt:
                        raise
                finally:
                    app.running = False

        class Image:
            object_id = "im-" + "a" * 22
            apt_install = pip_install = env = add_local_file = lambda image, *a, **k: image
            debian_slim = staticmethod(lambda **k: Image())

            @staticmethod
            def from_id(i):
                assert i == Image.object_id
                return Image()

            def build(image, app):
                assert app.running
                outer.builds += 1
                return image

        class Volume:
            @staticmethod
            def from_name(name, create_if_missing=False):
                return Volume()

            def with_mount_options(v, read_only=False):
                return ("read only", read_only)

            @contextlib.contextmanager
            def batch_upload(v, force=False):
                yield types.SimpleNamespace(put_file=lambda a, b: outer.uploads.append(b))

        def create(*args, **options):
            outer.sandbox_calls.append((args, options))
            if outer.create_fails:
                raise AuthError("workspace secret-name")
            assert options["app"].running
            outer.boxes.append(Box(args, options))
            return outer.boxes[-1]
        sys.modules["modal"] = types.SimpleNamespace(App=TempApp, Image=Image, Volume=Volume, Sandbox=types.SimpleNamespace(create=create))


class Cloud:
    """A pretend Modal for the worst case. It charges for every second, starts the real worker again after every crash or
    interruption, sends the job's old input again each time, and never notices that the job has gone. By default it keeps
    to each Sandbox's lifetime. With `new_life`, every start gets a new lifetime, which Modal's docs don't rule out."""

    def __init__(self, seconds, boot=20, load=45, take=8, new_life=False, limited=True):
        self.seconds, self.boot, self.load, self.take, self.new_life, self.limited = seconds, boot, load, take, new_life, limited
        self.now = self.charged = 0.0
        self.loads = self.starts = 0

    def run(self, crash="", job_dies=False, takes=4, most=400):
        """`crash` is where it crashes every time: "start" (before any of our code), "load", "take" or "" (never)."""
        began, old_input = self.now, []
        while self.starts < most:
            self.starts += 1
            start = self.now if self.new_life else began
            end = start + self.seconds if self.limited else float("inf")
            finished = self.one_start(crash, job_dies, takes, old_input, self.now, min(end, began + 1e6))
            if finished or (not self.new_life and self.now >= end):
                break
        self.charged = self.now - began
        return self.charged

    def one_start(self, crash, job_dies, takes, old_input, began, end):
        class Crash(BaseException):                                  # the worker can't catch it, like running out of memory
            pass

        class Over(BaseException):
            pass

        def spend(s):
            self.now = min(end, self.now + s)
            if self.now >= end:
                raise Over
        replay, live = list(old_input), not old_input and not job_dies
        cloud, boots, left = self, [], [takes]

        class Inbox:
            def line(_, seconds):
                if replay:
                    return replay.pop(0)
                if not live:                                        # a lost job sends nothing, so the worker waits its full time
                    spend(seconds)
                    return None
                if "approve" not in str(old_input):
                    old_input.append({"approve": boots[-1]})
                elif left[0]:
                    left[0] -= 1
                    old_input.append({"n": left[0], "text": "a day", "seed": 1})
                else:
                    spend(seconds)
                    return None
                return old_input[-1]

        def load():
            cloud.loads += 1
            spend(cloud.load)
            if crash == "load":
                raise Crash

        def make(*a):
            spend(cloud.take)
            if crash == "take":
                raise Crash

        def say(**row):
            if "boot" in row:
                boots.append(row["boot"])
        real = {k: getattr(worker, k) for k in ("load", "make", "say", "Inbox", "time", "threading", "signal", "REFS", "sys", "serve")}
        timer = types.SimpleNamespace(Timer=lambda s, f, a: types.SimpleNamespace(daemon=False, start=lambda: None))
        worker.load, worker.make, worker.say, worker.Inbox, worker.threading = load, make, say, Inbox, timer
        worker.time = types.SimpleNamespace(time=lambda: cloud.now, monotonic=lambda: cloud.now)
        worker.REFS = types.SimpleNamespace(__truediv__=None)
        worker.sys = types.SimpleNamespace(argv=["w", str(began + self.seconds)])

        def serve(inbox, *_):
            while inbox.line(worker.IDLE_WAIT) is not None:
                make()
        worker.serve = serve

        class Refs:
            def __truediv__(self, name):
                return types.SimpleNamespace(read_text=lambda encoding: "prompt")
        worker.REFS = Refs()
        try:
            spend(self.boot)
            if crash == "start":
                return False
            return worker.main() is None                             # a normal end finishes the Sandbox
        except Crash:
            return False                                            # so Modal starts it again
        except Over:
            return not self.new_life or crash == ""
        finally:
            for k, v in real.items():
                setattr(worker, k, v)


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

    def test_dates_money_and_phone_numbers(self):
        for t, want in {
            "In May, 3 patients fell.": "In May, three patients fell.", "It fell in March. 12 people joined.": "It fell in March. twelve people joined.",
            "On March 3, 2026, we met.": "On March third, twenty twenty six, we met.", "It's March 3rd.": "It's March third.", "March 3 and": "March third and",
            "It costs $35 a month.": "It costs thirty five dollars a month.", "Call 911 now.": "Call nine one one now.", "text 120 people": "text one hundred twenty people",
            "it may 5 times": "it may five times", "In 1847, it began.": "In eighteen forty seven, it began.", "A 2025 review found it.": "A twenty twenty five review found it.",
            "A 2025 joint advisory": "A twenty twenty five joint advisory", "During 2019 to 2025, it fell.": "During twenty nineteen to twenty twenty five, it fell.",
            "In November, 2026, it began.": "In November, twenty twenty six, it began.", "In August 2026 we met.": "In August twenty twenty six we met.",
        }.items():
            self.assertEqual(text.speak(t), want, t)
        for t, kind in {
            "In March 12 adults joined.": "a date or an amount", "Sales reached $5 million.": "a money amount with a size word", "a $5 billion-dollar plan": "a money amount with a size word",
            "A $5 copay helps.": "a money amount used to describe something", "About 911 people joined.": "an emergency number or an amount",
            "Of 988 adults": "an emergency number or an amount", "Call. 911 people joined.": "an emergency number or an amount", "or 911": "an emergency number or an amount",
            "In 1950 adults fell.": "a year or an amount", "of 1950 volunteers": "a year or an amount", "in 2026 dollars": "a year or an amount", "by 1999 doses": "a year or an amount",
            "1-800": "a phone number", "May 5-7 fell": "a date or an amount",
        }.items():
            with self.assertRaises(text.TextProblem, msg=t) as e:
                text.speak(t)
            self.assertEqual(e.exception.items[0][0], kind, t)

    def test_short_forms_stop(self):
        for t, kind in {"Sept. 5": "shortened word", "Mar. 5": "shortened word", "No. 5": "shortened word", "min. dose": "shortened word", "max. dose": "shortened word",
                        "5 oz": "a time or short unit", "5 G": "a time or short unit", "8 pm": "a time or short unit", "type I": "a Roman numeral or a word",
                        "type II": "a Roman numeral or a word", "the U.S. We met.": "U.S. or a time at the end of a sentence"}.items():
            with self.assertRaises(text.TextProblem, msg=t) as e:
                text.speak(t)
            self.assertIn(kind, [k for k, _ in e.exception.items], t)
        self.assertEqual(text.speak("No. She fell."), "No. She fell.")      # a whole answer, not a short form

    def test_safe_new_readings(self):
        """Each one has a correct reading, a wrong take that's caught, and a close case that must still stop."""
        for t, want, wrong, stop in (
            ("in the U.S. we", "in the U S we", "in the UK we", "in the U.S. We"),
            ("at 8 p.m. we", "at eight P M we", "at 8 a.m. we", "at 13 p.m. we"), ("at ten p.m. we", "at ten P M we", "at ten a.m. we", "at some p.m. we"),
            ("the WHO says", "the W H O says", "the UHO says", "WHO says"), ("a and/or b", "a and or b", "a and b", "a b/c"),
            ("It's OK now", "It's okay now", "It's okay", "It's OKAY now"), ("BMIs fell", "B M Is fell", "BMIs rose", "BMIx fell"),
            ("vitamin B12", None, None, None), ("TRIUMPH-four fell", "Triumph four fell", "Triumph five fell", "TRIUMPHX-four fell"),
            ("SURMOUNT-OSA fell", "Surmount O S A fell", "Surmount OSB fell", "SURMOUNT-QQQ fell"), ("GLP-one-based care", "G L P one based care", "GLP one care", "GLQ-one-based care"),
            ("DPP-4 fell", "D P P four fell", "DPP 5 fell", "DPQ-4 fell"), ("eGFR fell", "e G F R fell", "e GFS fell", "eGXX fell"),
            ("substudy fell", "substudy fell", "study fell", "subblorple fell"), ("unrefrigerated", "unrefrigerated", "refrigerated", "unblorple"),
            ("bodyweight fell", "bodyweight fell", "body fell", "bodyblorple fell"), ("counselling helps", "counselling helps", "counting helps", "counsellingo helps"),
            ("X-ray", None, None, None),
        ):
            if want is None:
                continue
            WORDS.update({"b", "based", "body", "weight", "is", "some"})
            self.assertEqual(text.speak(t), want, t)
            self.assertEqual(text.changes(want, t), 0, t)
            self.assertGreater(text.changes(want, wrong), 0, t)
            with self.assertRaises(text.TextProblem, msg=stop):
                text.speak(stop)

    def test_every_word_is_compared(self):
        line = ("She may take one dose a week with food, and most people over six months had less nausea, but a few still "
                "had severe nausea after eating, so ask your prescriber before you stop.")
        WORDS.update({"food", "months", "had", "but", "after", "eating"})
        said = text.speak(line)
        words = said.split()
        self.assertEqual(text.changes(said, line), 0)
        for i in range(len(words)):
            self.assertGreater(text.changes(said, " ".join(words[:i] + words[i + 1:])), 0, words[i])       # dropped
            self.assertGreater(text.changes(said, " ".join(words[:i + 1] + words[i:])), 0, words[i])       # said twice
            self.assertGreater(text.changes(said, " ".join(words[:i] + ["really"] + words[i:])), 0, i)     # added
        self.assertGreater(text.changes(said, line + " Thank you."), 0)

    def test_reversed_words_are_caught(self):
        for said, heard in (
            ("couldn't eat", "could eat"), ("wouldn't need it", "would need it"), ("haven't had it", "have had it"), ("you mustn't share your pen", "you must share your pen"),
            ("weren't clear", "were clear"), ("you can't take both", "you can take both"), ("it is safe", "it is unsafe"), ("it is unsafe", "it is safe"),
            ("can cause hypoglycemia", "can cause hyperglycemia"), ("risk of hypotension", "risk of hypertension"), ("treat hypothyroidism", "treat hyperthyroidism"),
            ("once weekly", "once daily"), ("twice a week", "once a week"), ("twice a week", "a week"), ("is likely low", "is unlikely low"), ("fewer people", "few people"),
            ("may cause nausea", "will cause nausea"), ("may cause nausea in some adults", "causes nausea in adults"), ("rarely causes it", "causes it"), ("mild nausea", "severe nausea"),
            ("inside the range", "outside the range"), ("reduces blood sugar", "raises blood sugar"), ("expected weight", "expected weight weight"), ("the effective dose", "the ineffective dose"),
            ("with food", "without food"), ("fifteen days", "fifty days"), ("zero point five milligrams", "five milligrams"), ("two point five milligrams", "25 mg"),
            ("two point four milligrams", "2.4 mcg"), ("from five to three percent", "from 3 to 5 percent"), ("five milligrams and ten pounds", "10 mg and 5 pounds"),
            ("tirzepatide beat semaglutide", "semaglutide beat tirzepatide"), ("type one isn't type two", "type 2 isn't type 1"), ("never stop it and always ask", "always stop it and never ask"),
            ("by fifteen percent", "by 15 percent or or more"), ("two in three adults", "2 and 3 adults"), ("two months", "two weeks"), ("three days", "3 years"), ("five degrees", "5"),
            ("thirty five dollars", "35"), ("within twenty four hours", "in 24 hours"), ("up to three pens", "3 pens"), ("at least three pens", "at most 3 pens"), ("if severe", "if severe thank you"),
            ("adults over sixty five", "adults under 65"), ("should avoid it", "should have it"), ("a typical case", "an atypical case"), ("it's a typical case", "it's atypical case"),
            ("more gently then level", "more gently than level"), ("inactive people", "in active people"), ("severe pain", "pain"),
        ):
            self.assertGreater(text.changes(said, heard), 0, (said, heard))

    def test_only_safe_differences_pass(self):
        for said, heard in (("on Foundayo today", "on found day, oh, today"), ("on Foundayo today", "on found AO today"), ("health care helps", "healthcare helps"),
                            ("coming in to land", "coming into land"), ("counselling helps", "Counseling helps."), ("diarrhoea and fibre", "diarrhea and fiber"),
                            ("the N H S says", "The NHS says"), ("it's okay", "It's OK"), ("weight related", "weight-related"), ("into tirzepatide", "into Ter Zepatide"),
                            ("seventy two weeks", "72 weeks"), ("one hundred people", "a hundred people")):
            self.assertEqual(text.changes(said, heard), 0, (said, heard))
        for a, b in text.SAME.items():                                      # spellings only, never two different words
            self.assertNotEqual(a, b)
            self.assertNotIn(b, text.SAME)

    def test_loose_names_are_not_heard_as_approved_ones(self):
        for name, bad in {"mounjaro": "manjaro Kilimanjaro kilimonjaro", "orforglipron": "orthoglipron", "retatrutide": "retarutide ritatrutide", "semaglutide": "semiglutide simaglutide",
                          "wegovy": "wigavy wigovy wegavy", "rybelsus": "rebalsus ribelsus rivalsys", "tirzepatide": "turzepitide terzepotide tirzapetide"}.items():
            for w in bad.split():
                self.assertEqual(text.fix_names(text.letters(w)).count(name), 0, w)
        for name, good in {"mounjaro": "Moanjaro Monjaro Mounjaro", "orforglipron": "orphaglipron", "zepbound": "Zetbound Zepbound", "wegovy": "Wegovie Wegovy",
                           "rybelsus": "Rybelsus", "retatrutide": "rettatrutide", "tirzepatide": "Terzepatide"}.items():
            for w in good.split():
                self.assertEqual(text.fix_names(text.letters(w)).count(name), 1, w)
        self.assertEqual(text.fix_names(text.letters("retta true tide")).count("retatrutide"), 1)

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

    def test_every_other_medicine_stops_even_when_its_in_the_word_list(self):
        names = """heparin morphine codeine fentanyl oxycodone vicodin lithium methadone naloxone ketamine hydrocortisone dexamethasone albuterol
            ventolin botox actos doxycycline tetracycline acyclovir remdesivir ivermectin hydroxychloroquine quinine chloroquine verapamil furosemide
            spironolactone nitroglycerin amitriptyline lorazepam ativan alprazolam diazepam dilantin phenytoin carbamazepine valproate haloperidol
            clozapine methylphenidate amphetamine ephedrine pseudoephedrine guaifenesin loperamide tums ranitidine senna berberine fenfluramine
            ephedra colchicine allopurinol methotrexate cyclosporine raloxifene tamoxifen mifepristone thiazide thiazides dramamine
            insulin cocaine caffeine nicotine estrogen testosterone progesterone cortisone melatonin steroids glucagon oxytocin sildenafil prednisone
            quinidine calcitonin thalidomide vincristine minoxidil retinol creatine turmeric ginkgo kratom psyllium glucosamine cannabis
            corticosteroids benzodiazepines newmab newtinib newstatin newgliptin newpril newsartan newprazole newcillin newcycline newvir
            hydroxysemaglutide semaglutides tirzepatides heparinized""".split()
        self.assertEqual(len(names), len(set(names)))
        WORDS.update(names)
        self.addCleanup(WORDS.difference_update, set(names) - {"newmab", "newtinib", "newstatin"})
        for n in names + [x.capitalize() for x in names]:
            with self.assertRaises(text.TextProblem, msg=n) as e:
                text.speak(f"We use {n} today.")
            self.assertEqual(e.exception.items[0][0], "medicine name not approved", n)
        for t in ("Plan B", "Plan-B", "plan B", "milk of magnesia", "St John's wort", "pheno barbital", "metho-trexate", "in sulin", "aspirin-free", "insulin-like", "non-aspirin"):
            WORDS.update({"john's", "barbital", "sulin", "free", "like", "of"})
            with self.assertRaises(text.TextProblem, msg=t) as e:
                text.speak(f"We use {t} today.")
            self.assertIn("medicine name not approved", [k for k, _ in e.exception.items], t)
        for t in ("Wegovy-like", "tirzepatide-free"):
            with self.assertRaises(text.TextProblem, msg=t) as e:
                text.speak(t)
            self.assertEqual(e.exception.items[0][0], "medicine name in a compound")
        for t in ("peptide", "statins", "April", "cholesterol", "ghrelin", "hero in", "equine"):
            WORDS.update(t.lower().split())
            self.assertEqual(text.speak(t), t)
        WORDS.update({"Newbrand"})                                          # a name the list only has with a capital letter
        with self.assertRaises(text.TextProblem):
            text.speak("Newbrand helps.")

    def test_the_report_says_exactly_what_to_change(self):
        with self.assertRaises(text.TextProblem) as e:
            text.chunks(["A day.", "We use Saxenda and 007.", "In March 12 adults fell."])
        self.assertEqual([(d["scene"], d["place"], d["word"], d["problem"]) for d in e.exception.details],
                         [(1, 3, "Saxenda", "medicine name not approved"), (1, 5, "007.", "leading zero"), (2, 3, "12", "a date or an amount")])
        self.assertIn("Never just delete the name", e.exception.details[0]["rewrite"])
        kinds = set(re.findall(r'raise ValueError\("([^"]+)"\)', (REPO / "python/flat_voice_text.py").read_text(encoding="utf-8")))
        self.assertGreater(len(kinds), 15)
        self.assertEqual(kinds - set(text.REWRITE), set())                  # every kind of problem has its own advice
        with self.assertRaises(text.TextProblem) as e:                       # too long for the worker, so it stops before anything is paid for
            WORDS.add("incomprehensibly")
            text.chunks([" ".join(["incomprehensibly"] * 40) + "."])
        self.assertEqual(e.exception.items[0][0], "a sentence over 600 letters")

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

    def test_the_names_file_matches_the_checks(self):
        self.assertEqual((REPO / "python/flat_voice_names.json").read_text(encoding="utf-8"), text.names_file())
        names = json.loads(text.names_file())["names"]
        self.assertEqual({n.lower() for n in names}, set(text.NAMES))        # the names the checks listen for
        self.assertEqual({n.lower() for n in names} - {"semaglutide"}, set(text.SAY))      # and the approved spellings
        self.assertEqual(len(names), len(set(names)))
        for n in names:                                                      # each one is read, and its real spelling is kept
            self.assertEqual(text.chunks([f"We use {n} here."])[0]["words"][2], n)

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

    def test_each_turning_word_is_counted(self):
        for w in ("only", "unless", "except", "always", "higher", "lower", "before", "after"):
            line = "we plan a day with your doctor and take it slow so that you and your doctor can plan a good week with less nausea " * 3
            bad, ratio = text.compare(f"{line} {w} now", f"{line} now")
            self.assertGreater(ratio, 0.97)                                 # only the count can find it here
            self.assertIn("turning word 1/0", bad, w)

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

    def test_chunk_cuts_stay_in_order_when_the_script_repeats(self):
        lines = ["We take a day for your plan now.", "Foundayo helps in 72 weeks.", "We take a week for your plan."]
        chunks, heard, at, ends = text.chunks(lines * 3), [], 1.0, []
        for k, c in enumerate(chunks):
            said = c["text"].replace("Foundayo", "found AO").replace("seventy two", "72")
            if k == 3:                                                      # one wrong word, and one missing word, change nothing
                said = said.replace("take a day", "make day")
            n = len(said.split())
            heard += heard_in(said, at, at + .3 * n)
            ends.append((at, at + .3 * n))
            at += .3 * n + .4
        cuts = timing.chunk_cuts(chunks, heard, at)
        self.assertEqual((cuts[0], cuts[-1], len(cuts)), (0.0, at, len(chunks) + 1))
        for cut, (_, before), (after, _) in zip(cuts[1:], ends, ends[1:]):
            self.assertTrue(before <= cut <= after, (before, cut, after))
        for bad in ([], [h for k, h in enumerate(heard) if not ends[4][0] <= h[1] < ends[4][1]][:12]):
            with self.assertRaises(timing.TimingProblem):
                timing.chunk_cuts(chunks, bad, at)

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

    def test_a_pause_belongs_to_the_nearest_mark(self):
        """Times from a real narration, where "and" was put 0.28 s early."""
        rough = [(26.24, 26.86, 1), (26.90, 27.36, 1), (27.36, 27.98, 1)]
        for gap in ((27.141, 27.222), (27.143, 27.2185)):                   # the second one is one measuring step shorter
            out = timing.correct(["diabetes,", "and", "Zepbound,"], rough, [gap], 26.24, 27.98)
            self.assertAlmostEqual(out[1][0], gap[1])
            self.assertAlmostEqual(out[2][0], 27.40)

    def test_short_gaps_inside_words_are_ignored(self):
        """Also from a real narration: a P in "approved", the D of "Dana", and the T that ends "treatment"."""
        out = timing.correct(["Mounjaro,", "approved", "for"], [(24.08, 24.88, 1), (24.88, 25.46, 1), (25.46, 25.72, 1)], [(25.0, 25.07)], 24.08, 25.72)
        self.assertAlmostEqual(out[1][0], 24.92)
        out = timing.correct(["named", "Dana,", "fifty-two,"], [(47.1, 47.48, 1), (47.48, 47.88, 1), (48.08, 48.5, 1)], [(47.51, 47.57)], 47.1, 48.5)
        self.assertAlmostEqual(out[2][0], 48.12)
        out = timing.correct(["worry,", "you", "are"], [(56.7, 57.02, 1), (57.28, 57.36, 1), (57.36, 57.56, 1)], [(57.135, 57.2)], 56.7, 57.56)
        self.assertAlmostEqual(out[1][0], 57.2)                             # Whisper hears a gap here too, so this one counts
        out = timing.correct(["treatment,", "and", "your"], [(93.34, 93.78, 1), (94.08, 94.24, 1), (94.24, 94.4, 1)], [(93.88, 93.96), (94.01, 94.09)], 93.34, 94.4)
        self.assertAlmostEqual(out[1][0], 94.09)
        self.assertAlmostEqual(out[2][0], 94.28)

    def test_a_pause_inside_a_word_cant_move_it_far(self):
        for gap in ((0.46, 0.56), (0.47, 0.60), (0.47, 0.70)):
            with self.assertRaises(timing.TimingProblem):
                timing.correct(["the", "treatment", "helps"], [(0, .28, 1), (.28, 1.06, 1), (1.06, 1.5, 1)], [gap], 0, 1.5)

    def test_two_lost_words_in_a_row_stop_even_in_a_long_chunk(self):
        line = "we plan a day with your doctor and take it slow so you can plan a good week with less nausea at home now."
        WORDS.update({"good", "at", "can"})
        c = text.chunks([line])[0]
        y, words = np.concatenate([quiet(.2), buzz(8), quiet(.2)]), line.split()
        heard = lambda ws: heard_in(" ".join(ws), .2, 8.2)
        timing.chunk_times(c, heard(words), y, 0, 8.4)
        lost = heard(words)
        for i in (8, 9):
            lost[i] = (" zzz", *lost[i][1:])
        self.assertLessEqual(2, 0.1 * len(words))                           # so the total limit alone would allow two
        with self.assertRaises(timing.TimingProblem):
            timing.chunk_times(c, lost, y, 0, 8.4)

    def test_a_word_cant_last_too_long(self):
        c = text.chunks(["Day we plan."])[0]
        y = np.concatenate([quiet(.2), buzz(4), quiet(.2)])
        with self.assertRaisesRegex(timing.TimingProblem, "too short or too long"):
            timing.chunk_times(c, [(" Day", .2, 3.4), (" we", 3.4, 3.8), (" plan.", 3.8, 4.2)], y, 0, 4.4)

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
        a.settle(40, 100)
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

class Money(Quiet):
    """The owner's rule: one whole setup can't cost more than $0.50, even if our code never runs again."""

    def prove(self, proof=None):
        real, cost.PROOF = cost.PROOF, proof or PROVED
        self.addCleanup(setattr, cost, "PROOF", real)

    def test_prices_use_the_real_sandbox_limits(self):
        values = {n: setup.app_value(n, setup.APP_FILE) for n in ("GPU_CPU", "GPU_MEMORY", "MODEL_CPU", "MODEL_MEMORY")}
        self.assertEqual(cost.rate(values["GPU_CPU"][1], values["GPU_MEMORY"][1], gpu=True), cost.GPU_RATE)
        self.assertEqual(cost.rate(values["MODEL_CPU"][1], values["MODEL_MEMORY"][1]), cost.MODEL_RATE)
        self.assertAlmostEqual(float(cost.GPU_RATE), 0.000222 * 3 + 2 * 0.00003942 + 16 * 0.00000667, places=12)
        self.assertEqual((cost.up(Fraction("0.12341")), cost.up(Fraction("0.1234"))), ("$0.1235", "$0.1234"))      # never rounded down
        self.assertNotIn("region", setup.APP_FILE.read_text(encoding="utf-8"))

    def test_nothing_starts_while_a_cost_isnt_proven(self):
        self.assertEqual(set(cost.PROOF.values()), {None})                   # nothing has been proven yet
        fake, store = FakeModal(), Store()
        self.assertRaises(cost.CostStop, cost.require_proof)
        self.assertRaises(cost.CostStop, setup.setup, "x", store)
        self.assertEqual(cost.main(), 1)
        self.assertEqual((fake.apps, fake.sandbox_calls, store.d), ([], [], {}))
        for k in PROVED:                                                     # each one is needed on its own
            self.prove({**PROVED, k: None})
            self.assertRaises(cost.CostStop, cost.require_proof)
            self.prove({**PROVED, k: False})
            self.assertRaises(cost.CostStop, cost.require_proof)

    def test_one_whole_setup_stays_under_the_limit(self):
        self.prove()
        cost.require_proof()
        self.assertEqual(cost.main(), 0)
        total = sum(c for _, _, c in cost.setup_parts())
        self.assertLessEqual(total, Fraction("0.4479"))                      # $0.05 is left spare
        self.assertIn("$0.4478", self.log.getvalue())
        self.prove({**PROVED, "image build": 0.1501})                        # planted faults: each one must go over
        self.assertRaises(cost.CostStop, cost.require_proof)
        self.prove()
        for name, value in (("PARITY_SECONDS", 340), ("MODEL_SECONDS", 1000)):
            real = getattr(cost, name)
            setattr(cost, name, value)
            self.addCleanup(setattr, cost, name, real)
            self.assertRaises(cost.CostStop, cost.require_proof)
            setattr(cost, name, real)

    def gpu_cost(self, seconds):
        return (Fraction(seconds).limit_denominator(1000) + cost.OVERRUN) * cost.GPU_RATE

    def spare(self):
        return cost.SETUP_CAP - sum(c for p, _, c in cost.setup_parts() if "parity" not in p or "takes" in p)

    def test_crashes_restarts_and_a_lost_job_stay_under_the_limit(self):
        self.prove()
        for crash in ("", "start", "load", "take"):
            for dies in (False, True):
                cloud = Cloud(cost.PARITY_SECONDS)
                spent = cloud.run(crash, dies)
                self.assertLessEqual(spent, cost.PARITY_SECONDS, (crash, dies))
                self.assertLessEqual(self.gpu_cost(spent), self.spare(), (crash, dies))
                self.assertLessEqual(cloud.loads, 0 if dies or crash == "start" else 1, (crash, dies))

    def test_planted_fault_without_modals_lifetime_the_cost_goes_over(self):
        self.prove()
        self.assertGreater(self.gpu_cost(Cloud(cost.PARITY_SECONDS, limited=False).run("start")), self.spare())

    def test_the_claim_stops_a_second_start_even_with_old_input(self):
        """The worst case that's allowed: every restart gets a new lifetime. The claim keeps the total under the limit."""
        self.prove()
        for crash in ("load", "take"):
            cloud = Cloud(cost.PARITY_SECONDS, new_life=True)
            spent = cloud.run(crash)
            self.assertEqual((cloud.starts, cloud.loads), (2, 1))            # the second start is refused and ends normally
            self.assertLessEqual(self.gpu_cost(spent), self.spare())
        dead = Cloud(cost.PARITY_SECONDS, new_life=True)
        self.assertLessEqual(dead.run("load", job_dies=True), dead.boot + worker.START_WAIT)
        self.assertEqual((dead.starts, dead.loads), (1, 0))                  # one refusal, and it doesn't repeat

    def test_planted_fault_without_the_claim_the_cost_goes_over(self):
        self.prove()
        real, worker.approved = worker.approved, lambda inbox, boot: worker.say(boot=boot) or inbox.line(1) is not None
        self.addCleanup(setattr, worker, "approved", real)
        cloud = Cloud(cost.PARITY_SECONDS, new_life=True)
        self.assertGreater(self.gpu_cost(cloud.run("load")), self.spare())
        self.assertGreater(cloud.loads, 1)

    def test_why_the_proof_gate_is_needed(self):
        """If Modal gave every restart a new lifetime, a crash before our code starts would never reach the claim, and nothing
        here could limit it. That's why setup needs "interrupted gpu start" first."""
        self.assertGreater(self.gpu_cost(Cloud(cost.PARITY_SECONDS, new_life=True).run("start")), cost.SETUP_CAP)

    def test_a_start_after_the_deadline_does_nothing(self):
        cloud, out, real = Cloud(10), [], worker.say
        worker.say = lambda **k: out.append(k)
        self.addCleanup(setattr, worker, "say", real)
        worker.sys = types.SimpleNamespace(argv=["w", "1"])
        self.addCleanup(setattr, worker, "sys", sys)
        real_threading = worker.threading                                    # a real timer would end this whole test run
        worker.threading = types.SimpleNamespace(Timer=lambda *a: out.append("timer") or types.SimpleNamespace(start=lambda: None))
        self.addCleanup(setattr, worker, "threading", real_threading)
        real_inbox, worker.Inbox = worker.Inbox, lambda: types.SimpleNamespace(line=lambda s: None)
        self.addCleanup(setattr, worker, "Inbox", real_inbox)
        self.assertIsNone(worker.main())
        self.assertEqual((out, cloud.loads), ([], 0))                        # no timer, and it didn't even ask for approval

    def test_repeat_setups_are_counted_and_noticed(self):
        self.prove()
        s, now = Store(), dt.datetime(2026, 12, 10, 9, tzinfo=dt.timezone.utc)
        later = lambda **k: now + dt.timedelta(**k)
        cost.claim_setup(s, "", now)
        self.assertEqual(s.seconds(), cost.SETUP_SECONDS)                    # counted at its full limit
        self.assertGreaterEqual(cost.SETUP_SECONDS * cost.GPU_RATE, cost.SETUP_CAP)
        for typed in ("", "0", "2", "yes"):
            self.assertRaisesRegex(cost.CostStop, "1 are counted this month", cost.claim_setup, s, typed, later(hours=1))
        self.assertEqual(s.seconds(), cost.SETUP_SECONDS)                    # a refused setup isn't counted
        cost.claim_setup(s, "1", later(hours=2))
        cost.claim_setup(s, "", later(hours=30))
        self.assertRaisesRegex(cost.CostStop, "the limit", cost.claim_setup, s, "3", later(days=9))
        cost.claim_setup(s, "", later(days=25))                              # a new month
        self.assertEqual(s.seconds(), 4 * cost.SETUP_SECONDS)
        s2 = Store()
        cost.claim_setup(s2, "", dt.datetime(2026, 12, 31, 23, tzinfo=dt.timezone.utc))
        self.assertRaises(cost.CostStop, cost.claim_setup, s2, "", dt.datetime(2027, 1, 1, 1, tzinfo=dt.timezone.utc))      # still within 24 hours

    def test_two_setups_at_once(self):
        s, now, done = Store(), dt.datetime(2026, 12, 10, tzinfo=dt.timezone.utc), []
        keys = s.keys

        def race(prefix):                                                   # the other setup starts between our save and our check
            if not done:
                done.append(1)
                self.assertRaises(cost.CostStop, cost.claim_setup, s, "", now)
                s.d[f"{cost.SETUPS}/2026-12/20261210T000000Z-{'b' * 12}.json"] = b'{"started": 1}'
            return keys(prefix)
        s.keys = race
        self.assertRaises(cost.CostStop, cost.claim_setup, s, "", now)
        self.assertEqual(s.seconds(), 0)

    def test_bad_setup_records_stop(self):
        self.assertRaises(cost.CostStop, cost.claim_setup, Store(saves=False))
        for body in (b"", b"null", b'{"started": 2}', b"[]"):
            s, now = Store(), dt.datetime(2026, 12, 10, tzinfo=dt.timezone.utc)
            s.d[f"{cost.SETUPS}/2026-12/20261201T000000Z-x.json"] = body
            self.assertRaises(cost.CostStop, cost.claim_setup, s, "", now)
        s = Store()
        s.d[cost.Guard("test", s, now).month + "x.json"] = json.dumps({"used": cost.MONTH_LIMIT, "held": 0}).encode()
        self.assertRaises(cost.CostStop, cost.claim_setup, s, "", now)
        self.assertTrue(all(b'"started": 0' in v for k, v in s.d.items() if "setup" in k))

    def killed_setup(self, stage):
        """Runs the whole setup, and ends it at one stage as if GitHub had killed it, with no clean-up at all."""
        fake, store = FakeModal(lambda t: spoken(t)), Store()
        lines = [setup.LINE.format(n) for n in setup.NAMES]

        class Killed(BaseException):
            pass
        count = [0]

        def step(*a, **k):
            count[0] += 1
            if count[0] == stage:
                raise Killed
        real = voice.say, voice.Ears, voice.Booth.sandbox
        voice.say, voice.Ears = step, lambda: Ears([text.speak(x) for x in lines], [])

        @contextlib.contextmanager
        def no_cleanup(booth, make, seconds, charged=True):
            step()
            yield make(seconds)
            step()
        voice.Booth.sandbox = no_cleanup
        try:
            setup.setup("x", store)
        except (Killed, voice.Stop):
            pass
        finally:
            voice.say, voice.Ears, voice.Booth.sandbox = real
        return fake, store, count[0] < stage

    def test_a_setup_killed_at_any_point_stays_under_the_limit(self):
        self.prove()
        WORDS.update({"what", "know", "works", "how"})
        stage, finished = 0, False
        while not finished:
            stage += 1
            fake, store, finished = self.killed_setup(stage)
            lives = [(k["timeout"], "gpu" in k) for _, k in fake.sandbox_calls]
            total = sum((t + cost.OVERRUN) * (cost.GPU_RATE if g else cost.MODEL_RATE) for t, g in lives)
            total += cost.IMAGE_SHARE * fake.builds + cost.EGRESS_GIB * cost.EGRESS_USD
            self.assertLessEqual(total, cost.SETUP_CAP, stage)
            self.assertLessEqual((len(fake.apps), fake.builds, sum(g for _, g in lives), sum(not g for _, g in lives)), (1, 1, 1, 1), stage)
            self.assertEqual(store.seconds(), cost.SETUP_SECONDS)            # counted before Modal was used
        self.assertGreater(stage, 6)

    def test_daily_jobs_set_aside_the_refused_starts_too(self):
        """Daily jobs rely on the lifetime in Modal's docs. If an interruption also gave a new start a new lifetime, each extra
        start would be refused. The time set aside covers REFUSED_STARTS of them."""
        self.assertGreaterEqual(cost.REFUSED_SECONDS, 40 + worker.START_WAIT)
        life = cost.lifetime([27] * 18)
        self.assertEqual(cost.set_aside(life), life + cost.OVERRUN + cost.REFUSED_STARTS * cost.REFUSED_SECONDS)
        for crash in ("load", "take"):
            cloud = Cloud(life, boot=40, new_life=True)
            self.assertLessEqual(cloud.run(crash, takes=18), cost.set_aside(life))
            self.assertEqual(cloud.loads, 1)
        refused = Cloud(life, boot=40, new_life=True)
        for _ in range(cost.REFUSED_STARTS):                                 # the job has gone, and each start gets a new lifetime
            refused.run("", job_dies=True)
        self.assertEqual((refused.loads, refused.starts), (0, cost.REFUSED_STARTS))
        self.assertLessEqual(refused.now, cost.REFUSED_STARTS * cost.REFUSED_SECONDS)

    def test_daily_jobs_have_their_own_limits(self):
        for kind, words in (("short", 161), ("long", 1630)):
            n = -(-words // 27)
            self.assertLessEqual(cost.set_aside(cost.lifetime([27] * 2 * n)), cost.JOB_LIMIT[kind])
        self.assertEqual((cost.usd(cost.JOB_LIMIT["short"]), cost.usd(cost.JOB_LIMIT["long"])), ("$1.2774", "$4.2578"))
        g = cost.Guard("short", Store())
        g.hold(cost.JOB_LIMIT["short"])
        self.assertRaises(cost.CostStop, g.hold, 1)


class Calls(Quiet):
    TAKES = [("t0", "a day", 7), ("t1", "a week", 8), ("t2", "a year", 9)]

    def booth(self, *answers, kind="short", **options):
        self.fake, self.store = FakeModal(answers=answers, **options), Store()
        self.guard = cost.Guard(kind, self.store)
        return voice.Booth(self.guard, "im-" + "a" * 22)

    def clock(self, *steps):
        """time.time() for the voice module: each call moves it on by the next step."""
        now, steps = [1000.0], list(steps)

        def tick():
            now[0] += steps.pop(0) if steps else 0
            return now[0]
        real, voice.time = voice.time, types.SimpleNamespace(time=tick)
        self.addCleanup(setattr, voice, "time", real)

    def saved(self):
        return json.loads(next(v for k, v in self.store.d.items() if "/cost/" in k))

    def test_good_call(self):
        got = list(self.booth().record(self.TAKES))
        self.assertEqual([n for n, _ in got], ["t0", "t1", "t2"])
        self.assertEqual(self.fake.sent, [("a day", 7), ("a week", 8), ("a year", 9)])
        sound.read_wav(got[0][1])
        (args, o), life = self.fake.sandbox_calls[0], cost.lifetime([2, 2, 2])
        self.assertEqual((o["timeout"], o["gpu"], o["block_network"], o["cpu"], o["memory"]), (life, "L4", True, (1.0, 2.0), (8192, 16384)))
        self.assertEqual(o["volumes"], {"/vol": ("read only", True)})
        self.assertEqual((self.fake.approved, self.fake.boxes[0].ended, self.fake.boxes[0].waited, self.fake.apps[0].running), (["first"], True, True, False))
        self.assertEqual((self.fake.builds, self.saved()["held"]), (0, 0))

    def test_one_retry_only(self):
        """A take that fails by itself is never asked for again, and the others are still made."""
        got = dict(self.booth("bad", {}, "bad").record(self.TAKES))
        self.assertEqual((got["t0"], got["t2"], len(self.fake.sent), len(self.fake.boxes)), (None, None, 3, 1))
        self.assertIsNotNone(got["t1"])

    def test_a_timeout_is_never_retried(self):
        for answers in (("end",), (TimeoutError(),), ({}, ConnectionError("workspace secret-name"))):
            with self.assertRaises(voice.Lost):
                list(self.booth(*answers).record(self.TAKES))
            self.assertEqual((len(self.fake.sent), len(self.fake.boxes), self.fake.boxes[0].ended), (len(answers), 1, True))
        self.assertNotIn("secret", self.log.getvalue())

    def test_wrong_answers_stop_without_a_retry(self):
        for a in ({"n": 5}, {"seed": 8}, {"text_sha": "0"}, {"wav_sha": "0"}):
            stops(self, 5, lambda: list(self.booth(a).record(self.TAKES)))
            self.assertEqual((len(self.fake.sent), self.fake.boxes[0].ended), (1, True))
        stops(self, 5, lambda: list(self.booth(boot="other").record(self.TAKES)))
        real, voice.MAX_TAKE_BYTES = voice.MAX_TAKE_BYTES, 10
        self.addCleanup(setattr, voice, "MAX_TAKE_BYTES", real)
        stops(self, 5, lambda: list(self.booth().record(self.TAKES)))

    def test_bad_numbers_count_as_a_failed_call(self):
        """Anything unclear ends the Sandbox, and its time is still counted."""
        for boot in ("silent", "load", "again"):
            with self.assertRaises(voice.Lost) as e:
                list(self.booth(boot=boot).record(self.TAKES))
            self.assertEqual(str(e.exception), "load" if boot == "load" else "")
            self.assertEqual((self.fake.sent, self.fake.boxes[0].ended, len(self.fake.approved)), ([], True, 0 if boot == "silent" else 1))
            self.assertGreaterEqual(self.saved()["used"], cost.OVERRUN)

    def test_limits_are_checked_before_a_retry_and_after_slow_calls(self):
        b, life = self.booth(kind="short"), cost.set_aside(cost.lifetime([2, 2, 2]))
        self.guard.used = self.guard.limit - life + 1
        with self.assertRaises(cost.CostStop):
            list(b.record(self.TAKES))
        self.assertEqual(self.fake.sandbox_calls, [])                       # nothing was started
        b = self.booth()
        self.store.d[self.guard.month + "x.json"] = json.dumps({"used": cost.MONTH_LIMIT - life + 1, "held": 0}).encode()
        with self.assertRaises(cost.CostStop):
            list(b.record(self.TAKES))
        self.assertEqual(self.fake.sandbox_calls, [])

    def test_the_whole_lifetime_is_set_aside_before_it_starts(self):
        b, seen = self.booth(), []
        real = b.parts.gpu_sandbox
        b.parts.gpu_sandbox = lambda *a: seen.append(self.saved()) or real(*a)
        list(b.record(self.TAKES))
        self.assertEqual(seen, [{"used": 0.0, "held": cost.set_aside(cost.lifetime([2, 2, 2]))}])

    def test_slow_starts_are_counted_in_full(self):
        b = self.booth()
        self.clock(0, 0, 560)                                               # 560 s from before the start until Modal confirms the end
        list(b.record(self.TAKES))
        life = cost.lifetime([2, 2, 2])
        self.assertEqual(self.saved()["used"], min(560 + cost.OVERRUN, cost.set_aside(life)))
        self.assertGreaterEqual(self.saved()["used"], life)
        b = self.booth(kind="long")
        self.clock(0, 1800)                                                 # a long wait counts in full too
        with b.sandbox(lambda n: types.SimpleNamespace(terminate=lambda wait: 0), 1900):
            pass
        self.assertGreaterEqual(self.saved()["used"], 1800)

    def test_an_end_that_isnt_confirmed_counts_the_whole_lifetime(self):
        for options in ({"unconfirmed": True}, {"create_fails": True}):
            b = self.booth(**options)
            with contextlib.suppress(voice.Stop):
                list(b.record(self.TAKES))
            self.assertEqual(self.saved(), {"used": float(cost.set_aside(cost.lifetime([2, 2, 2]))), "held": 0.0})
        self.assertNotIn("secret", self.log.getvalue())

    def test_a_failed_sandboxs_cost_is_saved_at_once(self):
        b, saves = self.booth("end"), []
        real = self.store.call
        self.store.call = lambda m, key="", query=None, body=b"": (saves.append(body) if m == "PUT" else None) or real(m, key, query, body)
        with self.assertRaises(voice.Lost):
            list(b.record(self.TAKES))
        self.assertGreater(json.loads(saves[-1])["used"], 0)                # saved by the failure itself, not by a later step
        self.assertEqual(json.loads(saves[-1])["held"], 0)

    def test_any_exit_stops_the_sandbox_and_counts_it(self):
        for error in (SystemExit(1), KeyboardInterrupt(), RuntimeError("workspace secret-name")):
            b = self.booth(error)
            with self.assertRaises((type(error), voice.Lost)):
                list(b.record(self.TAKES))
            self.assertEqual((len(self.fake.sent), len(self.fake.boxes), self.fake.boxes[0].ended, self.fake.apps[0].running), (1, 1, True, False))
            self.assertGreaterEqual(self.saved()["used"], cost.OVERRUN)
        for error in (SystemExit(1), KeyboardInterrupt()):                   # while the job is using a take, not waiting for one
            b = self.booth()
            with self.assertRaises(type(error)):
                with contextlib.closing(b.record(self.TAKES)) as takes:
                    for _ in takes:
                        raise error
            self.assertEqual((self.fake.boxes[0].ended, self.saved()["held"]), (True, 0))

    def test_a_hidden_interruption_still_stops_the_job(self):
        b = self.booth(KeyboardInterrupt(), hide_interrupt=True)            # Modal's client hides it and carries on
        stops(self, 5, lambda: list(b.record(self.TAKES)))
        self.assertTrue(self.fake.boxes[0].ended)

    def test_only_the_first_signal_ends_the_job(self):
        real = {n: signals.getsignal(n) for n in (signals.SIGINT, signals.SIGTERM)}
        self.addCleanup(lambda: [signals.signal(n, h) for n, h in real.items()])
        voice.end_on_signals()
        self.assertIs(signals.getsignal(signals.SIGINT), signals.getsignal(signals.SIGTERM))
        end = signals.getsignal(signals.SIGTERM)
        self.assertNotIn(end, (signals.SIG_DFL, signals.SIG_IGN, signals.default_int_handler))
        self.assertRaises(SystemExit, end)
        end()                                                               # GitHub's second signal can't interrupt the clean-up
        for fn in (lambda: voice.main(["--script", "x", "--work", tempfile.mkdtemp()]), setup.main):
            for n in real:
                signals.signal(n, signals.SIG_IGN)
            real_argv, sys.argv = sys.argv, ["x"]
            try:
                fn()
            finally:
                sys.argv = real_argv
            self.assertNotEqual(signals.getsignal(signals.SIGTERM), signals.SIG_IGN)

    def test_the_apps_id_is_saved_for_the_clean_up_step(self):
        with tempfile.TemporaryDirectory() as d:
            real = os.environ.get("RUNNER_TEMP")
            os.environ["RUNNER_TEMP"] = d
            self.addCleanup(lambda: os.environ.pop("RUNNER_TEMP", None) if real is None else os.environ.update(RUNNER_TEMP=real))
            note, seen = Path(d, "flat-voice-app"), []
            b = self.booth()
            for _ in b.record(self.TAKES):
                seen.append(note.read_text())
            self.assertEqual((set(seen), note.exists()), ({self.fake.apps[0].app_id}, False))      # gone after a clean end
            self.assertRegex(seen[0], r"^ap-[A-Za-z0-9]{22}$")
            with self.assertRaises(voice.Lost):
                list(self.booth("end").record(self.TAKES))
            self.assertTrue(note.exists())                                  # kept after a failure

    def test_modals_errors_never_show_their_text(self):
        for e, why in ((AuthError("workspace secret-name"), "sign-in"), (OSError("workspace secret-name"), "couldn't start")):
            b = self.booth()
            b.parts.gpu_sandbox = lambda *a, e=e: (_ for _ in ()).throw(e)
            said = stops(self, 5, lambda: list(b.record(self.TAKES)))
            self.assertIn(why, said)
            self.assertNotIn("secret", said)                                # main() prints this text, and sends it in the alert
        self.assertNotIn("secret", self.log.getvalue())


class Output(Quiet):
    def test_only_our_messages_reach_the_log(self):
        """In a separate program: Modal-like prints, warnings, output from below Python, and a traceback are all hidden."""
        import subprocess
        code = ("import os, sys, warnings; sys.path.insert(0, sys.argv[1]); import flat_voice as v; v.hide_other_output()\n"
                "print('View run at https://modal.example/secret-name'); print('secret-name', file=sys.stderr); warnings.warn('secret-name')\n"
                "os.write(1, b'secret-name'); os.write(2, b'secret-name'); os.system('echo secret-name')\n"
                "v.say('safe message'); raise RuntimeError('secret-name')\n")
        done = subprocess.run([sys.executable, "-B", "-c", code, str(REPO / "python")], capture_output=True, text=True, timeout=120)
        self.assertEqual((done.stdout.strip(), done.stderr.strip()), ("voice: safe message", ""))
        self.assertNotEqual(done.returncode, 0)
        for f in ("flat_voice.py", "flat_voice_setup.py"):                  # both commands do it before anything else
            main = (REPO / "python" / f).read_text(encoding="utf-8").split('if __name__ == "__main__":')[1]
            self.assertLess(main.index("hide_other_output()"), main.index("main()"))


# ------------------------------------------------------------ the whole job

class Job(Quiet):
    SCENES = ["We take a day for your plan. We sleep.", "Now Foundayo helps in 72 weeks."]

    def setUp(self):
        super().setUp()
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir, self.store = Path(d.name), Store()
        self.store.d[voice.IMAGE_KEY] = json.dumps({"image": "im-" + "a" * 22, "build": voice.BUILD}).encode()
        real = cost.B2, voice.Ears, cost.PROOF
        self.addCleanup(lambda: (setattr(cost, "B2", real[0]), setattr(voice, "Ears", real[1]), setattr(cost, "PROOF", real[2])))
        cost.B2, cost.PROOF = lambda: self.store, PROVED

    def run_job(self, makes=None, hears=None, scenes=None, whole=None, extra=(), answers=()):
        """`hears` is what Whisper hears for each take, then for each chunk of the finished sound."""
        scenes = scenes or self.SCENES
        for name in ("n.wav", "t.json"):
            if (self.dir / name).exists() and (self.dir / name).read_bytes()[:4] in (b"RIFF", b'{"fp'):
                (self.dir / name).unlink()                                  # this test's own earlier result
        (self.dir / "script.json").write_text(json.dumps({"id": "t", "kind": "short", "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(scenes)]}))
        try:
            said = [c["text"] for c in text.chunks(scenes)]
        except text.TextProblem:
            said = []
        self.fake = FakeModal(makes or spoken, answers)
        voice.Ears = lambda: Ears(hears or [t for t in said for _ in range(2)], whole or said, said)
        handlers = {n: signals.getsignal(n) for n in (signals.SIGINT, signals.SIGTERM)}
        try:
            return voice.main(["--script", str(self.dir / "script.json"), "--work", str(self.dir / "work"), "--out", str(self.dir / "n.wav"),
                               "--timing", str(self.dir / "t.json"), *extra])
        finally:
            for n, h in handlers.items():
                signals.signal(n, h)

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
        self.assertEqual(json.loads(next(v for k, v in self.store.d.items() if "/cost/" in k))["held"], 0)
        self.assertEqual((self.fake.builds, len(self.fake.boxes), self.fake.boxes[0].ended), (0, 1, True))      # daily jobs never build an image

    def test_no_job_starts_without_an_image_from_setup(self):
        """So nothing can run until setup has, and setup can't start before its whole cost is proven."""
        for image in (None, b"null", b'{"image": "im-x", "build": "old"}', json.dumps({"image": "ap-" + "a" * 22, "build": voice.BUILD}).encode()):
            self.store.d.pop(voice.IMAGE_KEY, None)
            if image:
                self.store.d[voice.IMAGE_KEY] = image
            self.assertEqual(self.run_job(), 5)
        self.assertEqual((self.fake.apps, self.fake.sandbox_calls), ([], []))

    def test_one_lost_sandbox_is_replaced_once(self):
        """Only the missing takes are asked for again. The take that was being made isn't, because it may be the cause."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(answers=[{}, "end"], hears=[said[0]] + [said[1]] * 2), 0, self.log.getvalue())
        self.assertEqual(([x for _, x in self.fake.sent], len(self.fake.boxes), len(self.fake.apps)), ([1000, 1001, 1000, 1001], 2, 2))
        self.assertTrue(all(b.ended for b in self.fake.boxes) and self.fake.approved == ["first", "first"])
        self.assertEqual(self.run_job(answers=["end", "end"]), 5)
        self.assertEqual((len(self.fake.sent), len(self.fake.boxes)), (2, 2))
        real, FakeModal.__init__.__defaults__ = FakeModal.__init__.__defaults__, (None, (), "load", False, False, False)
        try:
            self.assertEqual(self.run_job(), 5)                             # the same load error would only cost more again
        finally:
            FakeModal.__init__.__defaults__ = real
        self.assertEqual((self.fake.sent, len(self.fake.boxes)), ([], 1))

    def test_a_slow_take_only_fails_itself(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(answers=["bad"], hears=[said[0]] + [said[1]] * 2), 0, self.log.getvalue())
        self.assertEqual((len(self.fake.sent), len(self.fake.boxes)), (4, 1))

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
        self.assertEqual(len(self.fake.apps), 2)                            # a new temporary app for each round

    def test_finished_narration_is_checked(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(whole=[said[0], said[1].replace("seventy two", "seventy")]), 6)
        self.assertEqual(self.outputs(), [])

    def test_a_wrong_chunk_in_the_finished_sound_never_gets_through(self):
        """The whole-file check alone would allow a dropped small word. Each chunk of the finished sound is checked like a take."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        dropped = said[0].replace("for your", "your")
        self.assertEqual(text.compare(" ".join(said * 3), " ".join([dropped] + said[1:] + said * 2))[0], [])
        takes = [t for t in said for _ in range(2)]
        self.assertEqual(self.run_job(hears=takes + [dropped, said[1]] + said), 0, self.log.getvalue())
        self.assertRegex(self.log.getvalue(), "c000_s1000 fails in the finished sound: .*words differ in 1 places")
        self.assertEqual(len(self.fake.sent), 4)                            # the other good take was used, so no new takes were made
        self.assertEqual(self.run_job(hears=takes + [dropped, said[1]] * 2 + [said[0]] * 2 + said), 0, self.log.getvalue())
        self.assertEqual([x for _, x in self.fake.sent][-2:], [2000, 2001])      # both takes were wrong, so one more round
        self.assertEqual(self.run_job(hears=takes + [dropped, said[1]] * 2 + [said[0]] * 2 + [dropped, said[1]] * 2), 6)
        self.assertIn(f"put together {voice.REBUILDS} times", self.log.getvalue())
        self.assertFalse((self.dir / "t2.json").exists())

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
        self.assertEqual((self.fake.sent, list(self.store.d)), ([], [voice.IMAGE_KEY]))
        self.assertEqual(json.loads((self.dir / "work/problems.json").read_text()),
                         [{"problem": "medicine name not approved", "word": "Saxenda"}, {"problem": "unknown word or name", "word": "blorple"}])
        report = json.loads((self.dir / "work/text_report.json").read_text())
        self.assertEqual([(d["scene"], d["place"], d["word"], d["problem"]) for d in report["changes"]],
                         [("s0", 1, "Saxenda", "medicine name not approved"), ("s1", 2, "blorple", "unknown word or name")])
        self.assertTrue(all(d["rewrite"] for d in report["changes"]) and report["ok"] is False)
        self.assertEqual(list(report), ["ok", "changes"])                    # exactly what the producer reads: nothing more, nothing less
        for d in report["changes"]:
            self.assertEqual(list(d), ["scene", "place", "word", "problem", "rewrite"])
            self.assertEqual([type(v) for v in d.values()], [str, int, str, str, str])
        self.assertIn('Scene s1, word 2, "blorple": unknown word or name. Use a common English word', (self.dir / "work/text_report.txt").read_text())
        self.assertIn("scene number 2, word 2: unknown word or name", self.log.getvalue())
        self.assertNotIn("blorple", self.log.getvalue())
        self.assertNotIn("axenda", self.log.getvalue())

    def test_the_report_and_the_exit_code_always_agree(self):
        for scenes, code in ((self.SCENES, 0), (["A 007 day."], 2)):
            self.assertEqual(self.run_job(scenes=scenes, extra=["--text-only"]), code)
            report = json.loads((self.dir / "work/text_report.json").read_text())
            self.assertEqual((report["ok"], not report["changes"]), (code == 0, code == 0))
        self.assertEqual(voice.main(["--script", str(self.dir / "script.json"), "--work", str(self.dir / "w"), "--report", "x"]), 1)

    # ---- the words in a finished video

    def video(self, parts, name="final.mp4"):
        """A real MP4, with AAC sound: the spoken parts 0.6 s apart, and quiet music under them."""
        import subprocess
        y = np.concatenate([x for p in parts for x in (quiet(.3), spoken(p), quiet(.3))])
        music = .0015 * np.sin(2 * np.pi * 220 * np.arange(len(y)) / SR)
        sf.write(str(self.dir / "mix.wav"), np.stack([y + music] * 2, 1), SR)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=black:s=64x64:r=1", "-i", str(self.dir / "mix.wav"), "-shortest",
                        "-c:a", "aac", "-b:a", "192k", str(self.dir / name)], check=True)
        return self.dir / name

    def hear(self, video, said, heard=None, argv=(), whole=None):
        """`heard` is what Whisper hears in each part. For the whole video, it hears `whole`, or else `said`."""
        (self.dir / "script.json").write_text(json.dumps({"id": "t", "kind": "short", "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(self.SCENES)]}))
        ears = Ears(heard or [], whole or said, said)
        real, voice.Ears = voice.Ears, lambda: ears
        clean = {k: os.environ.pop(k) for k in list(os.environ) if k.startswith(("MODAL_", "B2_"))}
        sys.modules["modal"] = None                                         # any use of Modal or B2 would fail
        real_b2, cost.B2 = cost.B2, lambda *a: self.fail("B2 was used")
        try:
            return voice.main(["--hear", str(video), "--script", str(self.dir / "script.json"), "--report", str(self.dir / "heard.json"), *argv])
        finally:
            voice.Ears, cost.B2 = real, real_b2
            os.environ.update(clean)

    def test_hear_passes_a_good_video_and_names_its_hash(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        self.assertEqual(self.hear(video, said), 0, self.log.getvalue())
        self.assertEqual(json.loads((self.dir / "heard.json").read_text()),
                         {"ok": True, "problems": [], "sha256": hashlib.sha256(video.read_bytes()).hexdigest()})
        self.assertNotIn("sleep", self.log.getvalue())

    def test_hear_catches_one_wrong_word_anywhere(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        for wrong in (said[0].replace("for your", "your"), said[0].replace("sleep", "eat"), said[0] + " Thank you."):
            self.assertEqual(self.hear(video, said, [wrong, said[1]]), 6)
            report = json.loads((self.dir / "heard.json").read_text())
            self.assertFalse(report["ok"])
            self.assertTrue(any(p.startswith("chunk 0: ") for p in report["problems"]) and not any("chunk 1" in p for p in report["problems"]))
        for wrong in (said[1].replace("Foundayo", "Foundio"), said[1].replace("seventy two", "seventy"), said[1].replace("weeks", "days")):
            self.assertEqual(self.hear(video, said, [said[0], wrong]), 6)
        self.assertEqual(self.hear(video, [said[0], "blorple blorple"]), 6)
        self.assertIn("a whole chunk couldn't be found", (self.dir / "heard.json").read_text())
        self.assertEqual(self.hear(video, said, whole=[said[0], said[1].replace("Foundayo", "Foundio")]), 6)
        report = json.loads((self.dir / "heard.json").read_text())          # each chunk passes, but the whole-video check doesn't
        self.assertTrue(report["problems"] and all(p.startswith("whole video: ") for p in report["problems"]), report)

    def test_hear_proves_the_checked_narration_is_in_the_video(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        mix, _ = sf.read(str(self.dir / "mix.wav"))
        voice_only = mix.mean(axis=1) - .0015 * np.sin(2 * np.pi * 220 * np.arange(len(mix)) / SR)
        k, n = int(1.2 * SR), int(.2 * SR)
        faults = {"good": voice_only, "0.2 s missing": np.concatenate([voice_only[:k], voice_only[k + n:], quiet(.2)]),
                  "moved 1 ms": np.concatenate([np.zeros(48), voice_only[:-48]]), "another voice": spoken(" ".join(said), hz=140)[:len(mix)],
                  "too short": voice_only[:-5000], "a word swapped": np.concatenate([voice_only[:k], sound.band(buzz(.4, 230), 100, 7000), voice_only[k + int(.4 * SR):]])}
        for name, y in faults.items():
            sf.write(str(self.dir / "n.wav"), y, SR, subtype="PCM_24")
            code = self.hear(video, said, argv=["--narration", str(self.dir / "n.wav")])
            report = json.loads((self.dir / "heard.json").read_text())
            self.assertEqual((code, report["ok"]), ((0, True) if name == "good" else (6, False)), (name, report["problems"]))
            self.assertEqual(list(report), ["ok", "problems", "sha256"])
        sf.write(str(self.dir / "n.wav"), voice_only[::2], SR // 2)
        self.assertEqual(self.hear(video, said, argv=["--narration", str(self.dir / "n.wav")]), 1)

    def test_hear_checks_the_whole_soundtrack(self):
        """Its parts cover the sound from its first sample to its last, so nothing said between chunks is skipped."""
        said, parts = [c["text"] for c in text.chunks(self.SCENES)], []
        video = self.video(said)
        real = sound.to16
        sound.to16 = lambda y: parts.append(len(y)) or real(y)
        self.addCleanup(setattr, sound, "to16", real)
        self.assertEqual(self.hear(video, said), 0)
        self.assertAlmostEqual(sum(parts[1:]), parts[0], delta=len(parts))

    def test_hear_stops_safely(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        (self.dir / "heard.json").write_text('{"ok": true}')                # an old pass can't be left behind
        self.assertEqual(self.hear(self.dir / "missing.mp4", said), 1)
        self.assertEqual(self.hear(video, said, argv=["--text-only"]), 1)
        (self.dir / "heard.json").write_text('{"ok": true}')
        (self.dir / "bad.mp4").write_bytes(b"not a video")
        self.assertEqual(self.hear(self.dir / "bad.mp4", said), 1)
        self.assertFalse((self.dir / "heard.json").exists())
        real = voice.hear_video

        def changing(v, script, ears):
            v.write_bytes(v.read_bytes() + b"x")
            return real(v, script, ears)
        voice.hear_video = changing
        self.addCleanup(setattr, voice, "hear_video", real)
        self.assertEqual(self.hear(video, said), 6)
        self.assertIn("changed while it was being checked", (self.dir / "heard.json").read_text())

    def test_text_only_and_existing_files(self):
        self.assertEqual(self.run_job(extra=["--text-only"]), 0)
        self.assertEqual(self.fake.sent, [])
        self.assertEqual(json.loads((self.dir / "work/text_report.json").read_text()), {"ok": True, "changes": []})
        cost.PROOF = dict.fromkeys(PROVED)
        self.assertEqual(self.run_job(extra=["--text-only"]), 0)            # checking the words never needs the proof
        cost.PROOF = PROVED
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
        real, calls = os.replace, []
        voice.os = types.SimpleNamespace(**{k: getattr(os, k) for k in ("environ", "dup", "dup2", "open", "fdopen", "devnull", "O_WRONLY")},
                                         replace=lambda a, b: calls.append(b) or (real(a, b) if len(calls) < 2 else (_ for _ in ()).throw(OSError())))
        self.addCleanup(setattr, voice, "os", os)
        self.assertRaises(OSError, voice.write_outputs, buzz(1), {"duration": 1.0}, out, t)      # the second file can't be saved
        self.assertEqual((len(calls), self.outputs()), (2, []))


# ------------------------------------------------------------ the Modal app and its setup

class App(Quiet):
    def test_limits_and_pins(self):
        files = [p.read_text(encoding="utf-8") for p in (setup.APP_FILE, setup.WORKER_FILE, setup.MODEL_FILE)]
        self.assertEqual({voice.BUILD, worker.BUILD, setup.app_value("BUILD", setup.APP_FILE)}, {voice.BUILD})
        for x in (model.REV, *model.REF_FILES.values()):
            self.assertIn(x[:8], voice.BUILD)
        self.assertEqual((model.REV, model.REF_FILES, str(worker.MODEL)), (setup.app_value("REV", setup.APP_FILE), worker.REF_FILES, str(model.MODEL)))
        self.assertEqual((worker.MAX_WORDS, worker.MAX_CHARS, worker.MAX_BYTES), (text.HARD_MAX, text.MAX_CHARS, voice.MAX_TAKE_BYTES))
        self.assertGreaterEqual(cost.EGRESS_GIB * 2 ** 30, len(setup.NAMES) * worker.MAX_BYTES)
        self.assertEqual(set(model.MODEL_FILES), {"model.safetensors", "audiovae.pth", "config.json", "special_tokens_map.json",
                                                  "tokenization_voxcpm2.py", "tokenizer.json", "tokenizer_config.json"})
        (ga, g), (_, m) = self.calls()
        self.assertEqual((ga[2:], g["gpu"], g["timeout"], g["block_network"]), (("/app/flat_voice_worker.py", "99"), "L4", 270, True))
        self.assertEqual((m["timeout"], "gpu" in m, m["cpu"][1], m["memory"][1]), (480, False, 2.0, 4096))
        for f in files:                                                     # no Functions, web addresses, deployed apps or detached runs
            self.assertNotRegex(f, r"@app|\.cls\(|\.function\(|\.deploy\(|detach|fastapi|web_endpoint|asgi|wsgi|web_server|encrypted_ports|kg-|region=|min_containers|keep_warm")
        self.assertNotRegex((REPO / "python/flat_voice.py").read_text(encoding="utf-8"), r"Cls\.from_name|Function\.from_name|\.deploy\(|detach=")

    def calls(self):
        fake = FakeModal()
        parts = voice.modal_parts()
        app = types.SimpleNamespace(running=True)
        parts.gpu_sandbox(app, parts.image(), 270, 99.5)
        parts.model_sandbox(app, parts.image(), 480)
        return fake.sandbox_calls

    def test_requests(self):
        check = worker.check_request
        check("Fown-day-oh helps, doesn't it?", 1000)
        for t, seed in (("", 1), ("a " * 61, 1), ("a" * 601, 1), ("a\nb", 1), ("<x>", 1), (5, 1), ("a", -1), ("a", True), ("a", "1"), ("a", 10 ** 6)):
            self.assertRaises(ValueError, check, t, seed)

    def serve(self, rows, make):
        out, timers = [], []
        real = worker.say, worker.make, worker.signal, worker.OUT
        self.addCleanup(lambda: [setattr(worker, k, v) for k, v in zip(("say", "make", "signal", "OUT"), real)])
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        worker.say, worker.make, worker.OUT = lambda **k: out.append(k), make, Path(d.name)
        worker.signal = types.SimpleNamespace(signal=lambda *a: timers.append(a), alarm=lambda s: timers.append(s), SIGALRM="alarm")
        rows = iter([*rows, None])
        worker.serve(types.SimpleNamespace(line=lambda seconds: next(rows)), None, "")
        return out, timers

    def test_the_worker_checks_every_request(self):
        made = []

        def make(model_, prompt, words, seed, path):
            made.append(words)
            if words == "slow":
                worker.too_long()
            path.write_bytes(b"sound")
        out, timers = self.serve([{"n": 0, "text": "<bad>", "seed": 1}, {"n": 1, "text": "slow", "seed": 1}, {"n": 2, "text": "a day", "seed": 3}], make)
        self.assertEqual(made, ["slow", "a day"])                           # the bad request never reached the model
        self.assertEqual([(o["n"], o.get("failed")) for o in out], [(0, "error"), (1, "time"), (2, None)])
        self.assertEqual(out[2]["wav_sha"], hashlib.sha256(b"sound").hexdigest())
        self.assertEqual([t for t in timers if isinstance(t, int)], [worker.TAKE_SECONDS, 0, worker.TAKE_SECONDS, 0])
        self.assertNotIn("a day", str(out))

    def test_wrong_files_stop_before_the_model(self):
        check = worker.check_files
        with tempfile.TemporaryDirectory() as d:
            self.assertRaises(RuntimeError, check, d, {"a": "0"})
            Path(d, "a").write_bytes(b"x")
            self.assertRaises(RuntimeError, check, d, {"a": "0"})
            check(d, {"a": hashlib.sha256(b"x").hexdigest()})
            real, worker.REFS = worker.REFS, Path(d)
            self.addCleanup(setattr, worker, "REFS", real)
            fake = types.SimpleNamespace(**{"VoxCPM": types.SimpleNamespace(from_pretrained=lambda *a, **k: self.fail("the model was loaded"))})
            sys.modules["torch"], sys.modules["voxcpm"], old = types.SimpleNamespace(), fake, sys.modules.get("torch")
            self.addCleanup(lambda: (sys.modules.pop("voxcpm"), sys.modules.pop("torch") if old is None else sys.modules.update(torch=old)))
            self.assertRaises(RuntimeError, worker.load)                    # run for real: the files are checked first

    def test_a_load_error_ends_normally_so_nothing_restarts_it(self):
        out, rows = [], []
        real = {k: getattr(worker, k) for k in ("say", "load", "Inbox", "sys", "serve", "threading")}
        self.addCleanup(lambda: [setattr(worker, k, v) for k, v in real.items()])
        worker.say = lambda **k: out.append(k) or ("boot" in k and rows.append({"approve": k["boot"]}))
        worker.Inbox = lambda: types.SimpleNamespace(line=lambda s: rows.pop(0))
        worker.sys = types.SimpleNamespace(argv=["w", "9e12"])
        worker.threading = types.SimpleNamespace(Timer=lambda *a: types.SimpleNamespace(start=lambda: out.append({"timer": a[1:]})))
        worker.serve = lambda *a: self.fail("it made audio")
        worker.load = lambda: (_ for _ in ()).throw(OSError("private"))
        self.assertIsNone(worker.main())
        self.assertEqual(out[-1], {"load_failed": "OSError"})
        self.assertIn({"timer": (os._exit, (0,))}, out)                     # its own deadline ends it normally too
        out.clear()
        worker.load = lambda: self.fail("it loaded the model")
        for row in (None, {"approve": "another start"}, {"n": 1}, "x"):      # not approved, so it never loads
            worker.Inbox = lambda row=row: types.SimpleNamespace(line=lambda s: row)
            self.assertIsNone(worker.main())

    def test_the_inbox_reads_lines_and_gives_up(self):
        a, b = os.pipe()
        real, worker.select = worker.select, types.SimpleNamespace(select=lambda r, w, x, t: (r, [], []) if t > 0 else ([], [], []))
        self.addCleanup(setattr, worker, "select", real)
        os.write(b, b'{"n": 1}\n{"n"')
        box = worker.Inbox(a)
        self.assertEqual(box.line(5), {"n": 1})
        os.write(b, b": 2}\n")
        os.close(b)
        self.assertEqual((box.line(5), box.line(5), box.line(0)), ({"n": 2}, None, None))      # the job has gone
        os.close(a)

    def test_a_downloaded_model_is_checked_and_repaired(self):
        with tempfile.TemporaryDirectory() as d:
            real = {k: getattr(model, k) for k in ("MODEL", "REFS", "MODEL_FILES", "REF_FILES")}
            self.addCleanup(lambda: [setattr(model, k, v) for k, v in real.items()])
            sha = lambda b: hashlib.sha256(b).hexdigest()
            model.MODEL, model.REFS = Path(d, "m"), Path(d, "r")
            model.MODEL_FILES, model.REF_FILES = {"big": sha(b"big"), "config.json": sha(b"cfg")}, {"p": sha(b"p")}
            model.MODEL.mkdir(), model.REFS.mkdir()
            got = {"big": b"big", "config.json": b"cfg"}

            def fetch(repo, revision, local_dir, allow_patterns):
                calls.append((repo, revision, sorted(allow_patterns)))
                for n in allow_patterns:
                    if not (model.MODEL / n).exists():                      # like the real download, it keeps files that are there
                        (model.MODEL / n).write_bytes(got[n])
            calls = []
            self.assertEqual((model.main(fetch), calls), (1, []))           # a wrong voice file stops it before any download
            (model.REFS / "p").write_bytes(b"p")
            got["config.json"] = b"damaged"
            self.assertEqual(model.main(fetch), 1)
            self.assertNotIn(model.DONE, self.log.getvalue())
            got["config.json"] = b"cfg"
            (model.MODEL / "big").write_bytes(b"half")                       # a run that stopped halfway
            self.assertEqual(model.main(fetch), 0)
            self.assertIn(model.DONE, self.log.getvalue())
            self.assertEqual(((model.MODEL / "big").read_bytes(), calls[-1]), (b"big", ("openbmb/VoxCPM2", model.REV, ["big", "config.json"])))

    def test_refs_are_checked(self):
        s = Store()
        with tempfile.TemporaryDirectory() as d:
            stops(self, 1, setup.refs, d, s)
            for n in setup.app_value("REF_FILES"):
                s.d[f"flat-voice/refs/{n}"] = b"another voice"
            stops(self, 1, setup.refs, d, s)
            self.assertEqual(list(Path(d).iterdir()), [])
            self.assertEqual(s.seconds(), 0)                                # the early check of the cost records sets nothing aside
            bad = Store()
            bad.keys = lambda p: (_ for _ in ()).throw(cost.CostStop("B2 refused a GET (HTTP 403)"))
            self.assertRaises(cost.CostStop, setup.refs, d, bad)            # the key can't list files: found before Modal is used

    def run_setup(self, hears=None, **options):
        fake, store = FakeModal(lambda t: spoken(t), **options), Store()
        WORDS.update({"what", "know", "works", "how"})
        lines = hears or [text.speak(setup.LINE.format(n)) for n in setup.NAMES]
        real = voice.Ears, cost.PROOF, dict(setup.BASE)
        self.addCleanup(lambda: (setattr(voice, "Ears", real[0]), setattr(cost, "PROOF", real[1]), setup.BASE.update(real[2])))
        voice.Ears, cost.PROOF = lambda: Ears(lines, []), PROVED
        y = spoken(lines[0])
        on, off, *_ = sound.edges(y)
        setup.BASE.update(wpm=60 * len(text.norm(lines[0])) / (off - on), sharpness=sound.sharpness(y))
        return fake, store

    def test_the_whole_setup(self):
        fake, store = self.run_setup()
        setup.setup("x", store)
        self.assertEqual(fake.uploads, [f"/refs/{n}" for n in setup.app_value("REF_FILES")])
        self.assertEqual([(k["timeout"], k.get("gpu")) for _, k in fake.sandbox_calls], [(cost.MODEL_SECONDS, None), (cost.PARITY_SECONDS, "L4")])
        self.assertEqual((fake.builds, len(fake.apps), fake.apps[0].running, all(b.ended for b in fake.boxes)), (1, 1, False, True))
        self.assertEqual([s for _, s in fake.sent], [setup.SEED] * len(setup.NAMES))
        self.assertEqual(voice.saved_image(store), "im-" + "a" * 22)
        self.assertIn("PARITY PASS", self.log.getvalue())
        self.assertNotIn("what we know", self.log.getvalue())

    def test_setup_tries_nothing_twice(self):
        for options, sandboxes in (({"boot": "load"}, 2), ({"boot": "silent"}, 2), ({"boot": "again"}, 2), ({"answers": ["end"]}, 2), ({"create_fails": True}, 1)):
            fake, store = self.run_setup(**options)
            self.assertRaises((voice.Lost, voice.Stop), setup.setup, "x", store)
            self.assertEqual((fake.builds, len(fake.sandbox_calls)), (1, sandboxes), options)
            self.assertNotIn(voice.IMAGE_KEY, store.d)
            self.assertEqual(store.seconds(), cost.SETUP_SECONDS)           # still counted in full
        fake, store = self.run_setup()
        fake.model_ok = False                                               # a wrong model or voice file: no GPU is ever started
        self.assertRaises(voice.Stop, setup.setup, "x", store)
        self.assertEqual([k.get("gpu") for _, k in fake.sandbox_calls], [None])
        self.assertRaises(cost.CostStop, setup.setup, "x", store)            # running it again straight away stops
        self.assertEqual(len(fake.sandbox_calls), 1)
        fake, store = self.run_setup(hears=["some other line"] * 4)
        stops(self, 1, setup.setup, "x", store)                             # parity failed, so daily jobs can't use this image
        self.assertNotIn(voice.IMAGE_KEY, store.d)

    def test_parity_faults(self):
        good = {"passed": 2, "right": 4, "st": 1.8, **setup.BASE}
        self.assertEqual(setup.parity_problems(good, 1.9), [])
        for k, v in (("right", 2), ("st", 5.1), ("st", float("nan")), ("wpm", setup.BASE["wpm"] * 1.2), ("sharpness", setup.BASE["sharpness"] * .8)):
            self.assertEqual(len(setup.parity_problems({**good, k: v}, 1.9)), 1, k)
        self.assertEqual(len(setup.parity_problems(good, 3)), 1)
        self.assertEqual(setup.measure([None] * 4, None)["right"], 0)

    def steps(self):
        y = (REPO / ".github/workflows/flat-voice-setup.yml").read_text(encoding="utf-8")
        head, body = y.split("    steps:\n")
        steps = re.split(r"\n(?=      - name: )", "\n".join(x for x in body.splitlines() if not x.strip().startswith("#")))
        return y, head, {re.match(r"\s*- name: (.*)", x)[1]: x for x in steps}

    def test_workflow_is_manual_and_uploads_nothing(self):
        y, head, steps = self.steps()
        self.assertEqual(re.findall(r"^on:\n((?:  .*\n)+)", y, re.M)[0].split()[0], "workflow_dispatch:")
        self.assertNotRegex(y, r"schedule:|push:|pull_request|uses:|upload-artifact|actions/cache|gh release|kg-|contents: write")
        self.assertIn("permissions: {}", y)
        self.assertEqual(set(re.findall(r"secrets\.(\w+)", y)), {"MODAL_TOKEN_ID", "MODAL_TOKEN_SECRET", "B2_KEY_ID", "B2_APPLICATION_KEY"})
        self.assertNotIn("${{ secrets", y.split("steps:")[0])
        self.assertRegex(head, r"\n  setup:\n    if: github\.ref == 'refs/heads/main'\n")      # the job's own condition
        self.assertNotIn("${{ inputs", re.sub(r"          SETUPS_COUNTED: .*\n", "", y))       # what's typed never goes into a script

    def test_workflow_order_secrets_and_clean_up(self):
        y, head, steps = self.steps()
        names = list(steps)
        self.assertEqual([n.split()[0] for n in names], ["Fetch", "Stop", "Tools", "Voice", "Setup", "Stop", "Remove"])
        self.assertTrue(all("secrets." not in steps[n] for n in names[:3]))      # the cost gate comes before any secret or package
        self.assertIn("python3 -I python/flat_voice_cost.py", steps[names[1]])
        self.assertIn("--no-deps --require-hashes --only-binary=:all: -r modal_apps/setup-lock.txt", steps[names[2]])
        for n in (names[3], names[4]):
            self.assertRegex(steps[n], r"(?m)^\s*(?:run: )?exec python python/flat_voice_setup\.py (?:refs|setup) \"\$RUNNER_TEMP/refs\"$")
        for n in names[:6]:
            self.assertRegex(steps[n], r"(?m)^        timeout-minutes: \d+$", n)
        stop, remove = steps[names[5]], steps[names[6]]
        self.assertRegex(stop, r"(?m)^        if: failure\(\) \|\| cancelled\(\)$")
        self.assertIn('modal app stop "$id" --yes 2>&1)"', stop)            # only this run's own app, with its output kept off the log
        self.assertNotIn("informed-flat-voice", y)
        self.assertRegex(stop, r'\[\[ ! "\$id" =~ \^ap-\[A-Za-z0-9\]\{22\}\$ \]\]')
        self.assertNotRegex(stop, r'echo[^\n]*\$(?:out|id)')
        self.assertRegex(remove, r'(?m)^        if: always\(\)$')
        self.assertIn('rm -rf -- "${RUNNER_TEMP:?}/refs"', remove)
        for line in y.splitlines():                                         # any other Modal command would have to hide all its output
            if re.search(r"\bmodal (run|deploy|volume|app|image)\b", line.split("#")[0]):
                self.assertTrue('="$(' in line or "> /dev/null 2>&1" in line, line)
        self.assertNotRegex(y, r"modal (run|deploy)\b")

    def test_every_package_is_locked(self):
        lock = (REPO / "modal_apps/setup-lock.txt").read_text(encoding="utf-8")
        found = re.split(r"\n(?=[a-z0-9])", lock.strip())
        self.assertGreater(len(found), 40)
        for p in found:
            self.assertRegex(p, r"^[a-z0-9.-]+==[^ ]+ \\\\?\n\s+--hash=sha256:[0-9a-f]{64}")
        for pin in ("modal==1.6.4", "faster-whisper==1.2.1", "ctranslate2==4.8.2", "numpy==1.26.4", "scipy==1.17.1", "soundfile==0.14.0", "misaki==0.9.4", "av==18.1.0"):
            self.assertIn(f"\n{pin} ", "\n" + lock)


if __name__ == "__main__":
    unittest.main()
