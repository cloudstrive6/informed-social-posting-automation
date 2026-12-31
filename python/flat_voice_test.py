"""Offline tests for the flat space voice: every check that can stop a job has a planted fault here.
Generated sound, made-up lines and recorded-style fake Gemini replies only. No network (it's blocked), model or real voice.
Needs ffmpeg for the pipeline tests.

  python python/flat_voice_test.py
"""
import ast
import base64
import contextlib
import hashlib
import http.client
import inspect
import io
import json
import os
import re
import signal as signals
import socket
import sys
import tempfile
import time
import types
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

import flat_voice as voice
import flat_voice_gemini as gemini
import flat_voice_sound as sound
import flat_voice_text as text
import flat_voice_timing as timing



class NetworkUsed(BaseException):
    """Not an Exception, so no code can catch it and carry on."""


def no_network(*a, **k):
    raise NetworkUsed("these tests must never use the network")


socket.create_connection = socket.getaddrinfo = socket.socket.connect = socket.socket.connect_ex = no_network
REAL_SEND = gemini._send
gemini._send = no_network                                                   # every request must go through a fake reply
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
HZ = 125.0                                                                  # between the two approved takes' pitch


# ------------------------------------------------------------ generated sound

def buzz(seconds, hz=HZ):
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


def spoken(words, hz=HZ, pause=.12, rate=.30):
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


def layout(said, on, off, rate=.30, pause=.12):
    """Where spoken() put each word, scaled to fit the sound between `on` and `off`, as Whisper would time them."""
    ws, t, out = said.split(), 0.0, []
    for w in ws:
        out.append((t, t + rate))
        t += rate + (pause if re.search(r"[.?!]$", w) else 0)
    k = (off - on) / max(out[-1][1], 1e-9)
    return [(" " + w, on + a * k, on + b * k) for w, (a, b) in zip(ws, out)]


REAL_EARS = voice.Ears


class Ears:
    """Stands in for Whisper. What it hears depends on which check asks: a take, a chunk of the finished sound, or the
    whole finished sound. By default it hears exactly what the script says. `takes` (one text, or None, for each take in
    turn), `chunks` ({chunk number: [texts in turn]}), `said` (each chunk's text) and `whole` (a list of texts, one for
    each run of speech, in turn) change that."""

    def __init__(self, takes=(), whole=None, chunks=None, said=None, wider=None, twice=None):
        self.twice, self.asked = list(twice or []), 0           # what the second listener hears for a part on its own, in turn
        self.wider, self.wide = list(wider or []), 0            # what a part played with a neighbour is heard as, in turn
        self.takes, self.whole, self.chunks, self.said = list(takes), list(whole or []), {k: list(v) for k, v in (chunks or {}).items()}, said

    def second(self):
        return self

    def hear(self, y16):
        frame = sys._getframe(1)
        role, local = frame.f_code.co_name, frame.f_locals
        y = signal.resample_poly(y16, 3, 1)
        on, off, *_ = sound.edges(y)
        if role == "check_take":
            said = (self.takes.pop(0) if self.takes else None) or local["unit"]["text"]
            return said, layout(said, on, off)
        if role == "chunk_problems":
            c = local["c"]
            q = self.chunks.get(c["n"])
            said = q.pop(0) if q else self.said[c["n"]] if self.said else c["text"]
            return said, layout(said, on, off)
        if role == "heard_twice":
            self.asked += 1
            said = self.twice.pop(0) if self.twice else local["chunks"][local["k"]]["text"]
            return said, layout(said, on, off)
        if role == "heard_wider":
            self.wide += 1
            said = (self.wider.pop(0) if self.wider else None) or local["said"]
            return said, layout(said, on, off)
        parts = [u["text"] for u in local["us"]] if "us" in local else [c["text"] for c in local["chunks"]]
        parts = self.whole.pop(0) if self.whole else list(self.said) if self.said else parts
        long = [g for g in sound.silences(y) if g[1] - g[0] > .25 and g[0] > on and g[1] < off]
        if len(long) + 1 != len(parts):
            return " ".join(parts), layout(" ".join(parts), on, off)
        at, out = [on] + [t for g in long for t in g] + [off], []
        for said, a, b in zip(parts, at[::2], at[1::2], strict=True):
            out += layout(said, a, b)
        return " ".join(parts), out


KEY = "AIzaTEST" + "k" * 31                                                  # looks like a key, but isn't one
REFS = [{"wpm": 218.1, "median_hz": 133.3, "movement_st": 5.86}, {"wpm": 201.8, "median_hz": 117.6, "movement_st": 5.99}]
REAL_CONFIG = voice.CONFIG


def unit(line):
    """The one take a Short with this line would make."""
    return voice.units({"kind": "short", "scenes": [{"id": "s1", "text": line}]}, text.chunks([line]))[0]


def wav24(y):
    """A sound as Gemini sends it: a 24 kHz mono 16-bit WAV file."""
    f = io.BytesIO()
    sf.write(f, signal.resample_poly(y, 1, 2), 24000, format="WAV", subtype="PCM_16")
    return f.getvalue()


def reply(audio, usage=None, place=("outputs", 0, "data")):
    """A reply shaped like the Interactions API's: base64 audio somewhere inside, and the usage numbers."""
    out = {"id": "i1", "status": "completed", "outputs": [{"type": "audio", "mime_type": "audio/wav", "data": base64.b64encode(audio).decode()}]}
    if usage is not False:
        out["usage"] = usage or {"total_input_tokens": 40, "total_output_tokens": 25 * 4}
    return json.dumps(out).encode()


def http_error(code, body=b'{"error": {"code": 400, "status": "INVALID_ARGUMENT", "message": "x"}}'):
    return urllib.error.HTTPError(gemini.URL, code, "error", {}, io.BytesIO(body))


class FakeGemini:
    """Records every request, and answers like Gemini. `answers` apply to each request in turn: an exception is raised, a
    dict is a whole reply (as JSON), bytes are the reply itself, and {"say": text} speaks that text instead. Otherwise it
    speaks the request's own words."""

    def __init__(self, make=None, answers=(), honour=False, ignore=False):
        """`honour`: its usage is the sound's real length (25 tokens a second), and it stops the sound at max_output_tokens,
        as the real API did on 2026-12-07. `ignore`: it says it used 16,384 output tokens, whatever it was allowed."""
        self.make, self.answers, self.sent, self.requests, self.waits = make or spoken, list(answers), [], [], []
        self.honour, self.ignore = honour, ignore

    def send(self, request):
        self.requests.append(request)
        body = json.loads(request.data)
        words = body["input"][0]["content"][0]["text"]
        self.sent.append(words)
        a = self.answers.pop(0) if self.answers else None
        if isinstance(a, BaseException):
            raise a
        if isinstance(a, bytes):
            return a
        if isinstance(a, dict) and "say" not in a:
            return json.dumps(a).encode()
        y, usage = self.make(a["say"] if a else words), None
        if self.honour:
            most, made = body["generation_config"].get("max_output_tokens"), round(25 * len(y) / SR)
            if most and made > most:                                        # the real API stopped at 193 of 200
                made = int(most * 193 / 200)
                y = y[:int(made / 25 * SR)]
            usage = {"total_input_tokens": 40, "total_output_tokens": made}
        if self.ignore:
            usage = {"total_input_tokens": 40, "total_output_tokens": 16384}
        return reply(wav24(y), usage)

    def install(self, case):
        real = gemini._send, gemini.time
        case.addCleanup(lambda: (setattr(gemini, "_send", real[0]), setattr(gemini, "time", real[1])))
        gemini._send, gemini.time = self.send, types.SimpleNamespace(sleep=self.waits.append, time=time.time)
        return self


def config(case, on=True, **changes):
    """A private copy of the config for one test, with max_output_tokens on or off."""
    d = json.loads(REAL_CONFIG.read_text(encoding="utf-8"))
    d.update(max_output_tokens=on, **changes)
    p = Path(tempfile.mkdtemp()) / "config.json"
    p.write_text(json.dumps(d))
    case.addCleanup(setattr, voice, "CONFIG", REAL_CONFIG)
    voice.CONFIG = p
    return p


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
        self.addCleanup(setattr, voice, "WORD_FILE", None)      # a job's record path never reaches the next test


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
        for said, heard in (("on Foundayo today", "on Foundio today"), ("on Foundayo today", "on foundio today"), ("health care helps", "healthcare helps"),
                            ("coming in to land", "coming into land"), ("counselling helps", "Counseling helps."), ("diarrhoea and fibre", "diarrhea and fiber"),
                            ("the N H S says", "The NHS says"), ("it's okay", "It's OK"), ("weight related", "weight-related"), ("into tirzepatide", "into terseptide"),
                            ("seventy two weeks", "72 weeks"), ("one hundred people", "a hundred people"),
                            ("it's called cyclic A M P named", "It's called cyclic AMP, named"), ("the A C E test", "the ACE test")):
            self.assertEqual(text.changes(said, heard), 0, (said, heard))
        for said, heard in (("called cyclic A M P named", "called cyclic amp named"), ("called cyclic A M P named", "called cyclic AMPS named"), ("called cyclic A M P named", "called cyclic ANP named"),
                            ("called cyclic amp named", "called cyclic A M P named"), ("a typical case", "ATYPICAL case"),
                            ("cyclic A M P called A M P now", "cyclic amp called AMP now")):
            self.assertGreater(text.changes(said, heard), 0, (said, heard))      # only the same letters, written as capitals
        for a, b in text.SAME.items():                                      # spellings only, never two different words
            self.assertNotEqual(a, b)
            self.assertNotIn(b, text.SAME)

    def test_only_spellings_heard_in_approved_audio_count(self):
        """Each name allows only what Whisper wrote for the owner's approved A clips and the approved takes K, L and N."""
        good = {"tirzepatide": "therzepatide terzepatide terseptide terzepatite tirzepatide", "mounjaro": "Monjaro Mounjaro", "foundayo": "Foundio Foundayo",
                "orforglipron": "Orfor Gliperon", "retatrutide": "retatratide", "rybelsus": "Rebelsis", "wegovy": "Wegovi", "zepbound": "ZepBound",
                "ozempic": "Ozempic", "semaglutide": "semaglutide"}
        for name, words in good.items():
            for w in words.split(" ") if name != "orforglipron" else [words]:
                self.assertEqual(text.fix_names(text.letters(w)).count(name), 1, w)
        bad = {"tirzepatide": "trisepatite zepatide tearsappetite tirzapetide", "mounjaro": "Manjaro Kilimanjaro", "foundayo": "Fondaio founddayoh foundao",
               "orforglipron": "Orpherglyperon orthoglipron", "retatrutide": "redortruetide retarutide", "wegovy": "Wiggovy wegavy", "zepbound": "Zetbound",
               "semaglutide": "semiglutide"}
        for name, words in bad.items():                                     # the B clips' spellings, and old VoxCPM ones, never count
            for w in words.split():
                self.assertEqual(text.fix_names(text.letters(w)).count(name), 0, w)

    def test_names_are_whole_heard_words(self):
        """S4. An allowed spelling must be one whole heard word, or two or three joined, never part of a longer one."""
        for heard, name in (("Wegovia", "wegovy"), ("Kilimonjaro", "mounjaro"), ("monjarothen", "mounjaro"), ("theterzepatide", "tirzepatide")):
            self.assertEqual(text.fix_name_words(text.norm(heard)), text.norm(heard), heard)
            self.assertIn(f"medicine name 1/0", text.compare(f"We take {name} now.", f"We take {heard} now.")[0], heard)
        self.assertEqual(text.fix_name_words(text.norm("orfor gliperon and Monjaro's dose")), ["orforglipron", "and", "mounjaros", "dose"])
        self.assertEqual(text.compare("Mounjaro's dose helps.", "Monjaro's dose helps.")[0], [])
        self.assertEqual(text.changes("on Wegovy today", "on Wegovia today"), 1)
        self.assertEqual(text.changes("on Wegovy today", "on Wegovi today"), 0)

    def test_spellings_that_hide_another_name_or_a_word_are_refused(self):
        d = json.loads(text.NAMES_FILE.read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as tmp:
            for bad in ("ozempicx", "xmounjaro", "insulinx"):               # another known medicine's name inside it
                rows = [{**r, "heard": r["heard"] + [bad]} if r["name"] == "Wegovy" else r for r in d["names"]]
                p = Path(tmp) / f"{bad}.json"
                p.write_text(json.dumps({**d, "names": rows}))
                self.assertEqual(text.approved_names(p), ([], {}), bad)
        self.assertEqual(text.check_spellings(), [])                       # none of the real ones is an English word
        real = text.HEARD
        self.addCleanup(setattr, text, "HEARD", real)
        text.HEARD = {**real, "wegovy": [*real["wegovy"], "day"]}
        self.assertEqual(text.check_spellings(), ["day"])

    def test_the_names_file_records_the_approval_and_fails_closed(self):
        d = json.loads(text.NAMES_FILE.read_text(encoding="utf-8"))
        self.assertEqual((d["voice"], d["recipe"], d["approved_on"], d["words"]),
                         ("Algenib", "gemini-3.8-flash-tts / Algenib / Vocal smile, Rapid fire, American", "2026-12-07", "All A"))
        self.assertEqual([r["name"] for r in d["names"]], ["tirzepatide", "Zepbound", "Mounjaro", "Foundayo", "semaglutide", "Wegovy", "Ozempic",
                                                           "orforglipron", "Rybelsus", "retatrutide", "glucagon"])      # glucagon: the owner, blind, 2026-12-10
        self.assertEqual(text.APPROVED, [r["name"] for r in d["names"]])
        good = json.dumps(d)
        broken = [None, "", "[]", "{}", good.replace('"Algenib"', '"Guide C"'), good.replace('"Mounjaro"', '"Saxenda"'),
                  good.replace('"monjaro"', '"Monjaro!"'), good.replace('"All A"', '""'), good.replace('"retatratide"', '"tir"'),
                  good.replace('"Ozempic", "heard": []', '"tirzepatide", "heard": []')]
        with tempfile.TemporaryDirectory() as tmp:
            for i, body in enumerate(broken):
                p = Path(tmp) / f"n{i}.json"
                if body is not None:
                    p.write_text(body)
                self.assertEqual(text.approved_names(p), ([], {}), body and body[:80])      # no name is approved at all
            p = Path(tmp) / "empty.json"
            p.write_text(json.dumps({**d, "names": []}))
            self.assertEqual(text.approved_names(p), ([], {}))

    def test_with_no_approved_names_every_name_stops(self):
        real = text.APPROVED, text.HEARD, text.NAMES
        self.addCleanup(lambda: [setattr(text, k, v) for k, v in zip(("APPROVED", "HEARD", "NAMES"), real)])
        text.APPROVED, text.HEARD, text.NAMES = [], {}, {}                  # as if the file were missing
        for name in real[0]:
            with self.assertRaises(text.TextProblem, msg=name) as e:
                text.chunks([f"We use {name} here."])
            self.assertEqual(e.exception.items, [("medicine name not approved", name)])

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
            insulin cocaine caffeine nicotine estrogen testosterone progesterone cortisone melatonin steroids oxytocin sildenafil prednisone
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
        with self.assertRaises(text.TextProblem) as e:                       # too long, so it stops before anything is paid for
            WORDS.add("incomprehensibly")
            text.chunks([" ".join(["incomprehensibly"] * 40) + "."])
        self.assertEqual(e.exception.items[0][0], "a sentence over 600 letters")

    def test_the_voice_gets_the_script_as_written(self):
        """Real names, real numbers: only the words, exactly as the script has them, but for the one name the owner chose
        to respell by ear on 2026-12-08 ("C, hook fits"), and only in the text sent to the voice."""
        script = {"kind": "short", "scenes": [{"id": "s1", "text": "Now Foundayo helps in 72 weeks."}, {"id": "s2", "text": "We  take   a day\nfor your plan."}]}
        us = voice.units(script, text.chunks([s["text"] for s in script["scenes"]]))
        self.assertEqual([u["send"] for u in us], ["Now Foundayo helps in 72 weeks. We take a day for your plan."])
        self.assertEqual(voice.respellings(), {"tirzepatide": "tur-ZEP-uh-tide", "semaglutide": "sem-uh-GLOO-tide"})      # semaglutide since 2026-12-10
        for name in text.APPROVED:
            said = {"tirzepatide": "tur-ZEP-uh-tide", "semaglutide": "sem-uh-GLOO-tide"}.get(name, name)
            self.assertEqual(unit(f"We take {name} now.")["send"], f"We take {said} now.")
            self.assertEqual(text.chunks([f"{name} helps."])[0]["words"], [name, "helps."])      # captions keep the real name too
        for line, sent in (("Tirzepatide helps.", "Tur-ZEP-uh-tide helps."), ("TIRZEPATIDE helps.", "TUR-ZEP-UH-TIDE helps."),
                           ("Now tirzepatide's dose helps.", "Now tur-ZEP-uh-tide's dose helps."),
                           ("On tirzepatide, we take a day.", "On tur-ZEP-uh-tide, we take a day.")):
            u = unit(line)
            self.assertEqual(u["send"], sent)                               # whole words, in the script's case
            self.assertEqual((u["text"], u["count"]), (line, len(line.split())))       # the checks, pace and token limit use the real words
        self.assertEqual(voice.for_voice("xtirzepatide tirzepatidex tirzepatidess", voice.respellings()), "xtirzepatide tirzepatidex tirzepatidess")
        self.assertEqual(voice.for_voice("Tirzepatides and tirzepatides, TIRZEPATIDES.", voice.respellings()),
                         "Tur-ZEP-uh-tides and tur-ZEP-uh-tides, TUR-ZEP-UH-TIDES.")      # the plural too
        self.assertEqual(voice.for_voice("TIRZEPATIDEs", voice.respellings()), "TUR-ZEP-UH-TIDEs")      # the name's own case
        for bad in ({"tirzepatide": "tur zep"}, {"Tylenol": "ty-LEN-ol"}, ["tirzepatide"], None):
            config(self, voice_respell=bad)
            stops(self, 1, voice.respellings)
        terms = json.loads((REPO / "config/pronunciations.json").read_text(encoding="utf-8"))["terms"]
        for k in ("GLP-1", "GLP-1s", "GIP", "SGLT2", "HbA1c", "A1c"):           # how the checks read letters agrees with the curated list
            self.assertEqual(text.letters(text.speak(k)), text.letters(terms[k]), k)

    def test_the_names_file_matches_the_checks(self):
        self.assertEqual((REPO / "python/flat_voice_names.json").read_text(encoding="utf-8"), text.names_file())
        names = json.loads(text.names_file())["names"]
        self.assertEqual(names, text.APPROVED)
        self.assertEqual({n.lower() for n in names}, set(text.NAMES))        # the names the checks listen for
        self.assertLessEqual(set(text.NAMES), text.KNOWN)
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
        for h in ("Foundio", "foundio", "found io", "Foundayo"):              # what Whisper wrote for the approved A clip
            self.assertEqual(text.fix_names(text.letters(h)).count("foundayo"), 1, h)
        for h in ("foundeo", "found a", "found out", "found day", "Foudeo", "found AO", "found day, oh", "Fondaio"):
            self.assertEqual(text.fix_names(text.letters(h)).count("foundayo"), 0, h)

    def test_each_turning_word_is_counted(self):
        for w in ("only", "unless", "except", "always", "higher", "lower", "before", "after"):
            line = "we plan a day with your doctor and take it slow so that you and your doctor can plan a good week with less nausea " * 3
            bad, ratio = text.compare(f"{line} {w} now", f"{line} now")
            self.assertGreater(ratio, 0.97)                                 # only the count can find it here
            self.assertIn("turning word 1/0", bad, w)

    def test_spaces_inside_whisper_numbers(self):
        self.assertEqual(text.compare(text.speak("about 15-21% of 1,800 people"), "About 15 -21 % of 1 ,800 people.")[0], [])

    def test_numbers_by_value(self):
        """Voice team, 2026-12-11. "N and a half", "N point five" and "N.5" are the same number, in the word check and in the
        number check; so are "a half", "half a", "one half", "N percent", "N per cent" and "N%"."""
        line = "Their average then levelled off, and at four years was down about ten percent, versus one and a half percent on placebo."
        heard = "Their average then leveled off, and at four years was down about 10%, versus 1.5% on placebo."      # run 7, S11 s6
        self.assertEqual((text.compare(line, heard)[0], text.changes(line, heard)), ([], 0))
        self.assertEqual(voice.word_problems({"n": 0, "text": line, "said": text.norm(line)}, heard)[0], [])
        for said, got in (("two and a half kilograms", "2.5 kg"), ("two point five kilograms", "two and a half kilograms"),
                          ("a half cup", "half a cup"), ("one half cup", "a half cup"), ("zero point five milligram", "half a milligram"),
                          ("ten percent", "10 per cent"), ("ten percent", "10%"), ("zero point five percent", "0.5%"),
                          ("twenty one and a half", "21.5")):
            self.assertEqual((text.compare(said, got)[0], text.changes(said, got)), ([], 0), (said, got))
        for said, got in (("one point five percent", "1.57%"), ("one and a half percent", "2.5%"), ("ten percent", "ten"),
                          ("two point five six", "two and a half six"), ("one and a half", "one")):
            self.assertNotEqual(text.compare(said, got)[0], [], (said, got))     # another value, or a missing word, still fails

    def test_an_and_inside_a_number(self):
        """2026-12-26 UTC: a Short's 12 takes all said "a hundred and fifty minutes" right, Whisper wrote "150 minutes", and
        the missing "and" refused every one. Only that "and" is excused: the number, and an "and" joining two things, stay strict."""
        check = lambda said, got: (text.compare(said, got)[0], text.changes(said, got), voice.ends_problems(said.split(), got))
        for said, got in (("Aim for at least a hundred and fifty minutes a week if you can.", "Aim for at least 150 minutes a week if you can."),
                          ("Most healthy grown adults should aim for a hundred and fifty minutes.", "Most healthy grown adults should aim for 150 minutes."),
                          ("Most healthy adults aim for a hundred and fifty.", "Most healthy adults aim for 150."),
                          ("A hundred and fifty minutes is the goal for most adults.", "150 minutes is the goal for most adults."),
                          ("Aim for a hundred and fifty minutes each week, not more.", "Aim for 150 minutes each week, not more."),
                          ("In all two hundred and five people took part in it.", "In all 205 people took part in it."),
                          ("In all two hundred and fifty five people took part in it.", "In all 255 people took part in it."),
                          ("Aim for between a hundred and fifty and three hundred minutes a week.", "Aim for between 150 and 300 minutes a week."),
                          ("Aim for a hundred and fifty minutes a week if you can.", "Aim for a hundred and fifty minutes a week if you can.")):
            self.assertEqual(check(said, got), ([], 0, []), (said, got))
        for said, got in (("they did a hundred and fifty minutes", "they did 115 minutes"), ("they did a hundred and fifty minutes", "they did 100 minutes"),
                          ("they did a hundred and fifty minutes", "they did 50 minutes"), ("they did a hundred and fifty minutes", "they did 250 minutes"),
                          ("they did a hundred and fifty minutes", "they did 155 minutes"), ("they did a hundred and fifty five minutes", "they did 150 minutes"),
                          ("took a hundred and two thousand units", "took 102,000 units"), ("took a hundred and two hundred units", "took 100 200 units"),
                          ("one in a hundred and one in ten had it", "one in 101 in ten had it"), ("tested a hundred. And five got better", "tested 105 got better"),
                          ("between a hundred and fifty people", "between 150 people"), ("between about a hundred and fifty people", "between about 150 people"),
                          ("a hundred people and fifty dogs", "a hundred people fifty dogs"), ("five thousand and ten thousand steps", "5,000 10,000 steps"),
                          ("a hundred and many more", "a hundred many more"), ("bread and a hundred and fifty minutes", "bread 150 minutes")):
            self.assertGreater(text.changes(said, got), 0, (said, got))

    def test_odd_whisper_text_never_crashes(self):
        for h in ("", "1950s", "1/2", "8:30", "$1.50", "007", "99999999", "caf\u00e9 5\u00b5g", "...", "- -", "21th"):
            text.compare("a day", h)


# ------------------------------------------------------------ sound

class Sounds(Quiet):
    def take(self, y, line="We take a day for your plan. We sleep.", said=None):
        return voice.check_take(unit(line), y, Ears([said] if said else []), REFS)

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
        self.fails(spoken("We take a day for your plan. We sleep.", hz=HZ * 2 ** (4.6 / 12)), "pitch")
        self.fails(spoken("We take a day for your plan. We sleep.", hz=HZ * 2 ** (-4.6 / 12)), "pitch")
        self.fails(spoken("We take a day for your plan. We sleep.", rate=.22), "length")
        self.fails(spoken("We take a day for your plan. We sleep.", rate=.40), "length")
        self.fails(good, "words", said="We think some other line is here now.")
        r = self.take(spoken("We take a day for your plan. We sleep.", pause=0))      # only a warning: the approved takes have no pause there
        self.assertTrue(r["ok"] and any("no real pause" in w for w in r["warnings"]), r)

    def test_a_natural_start_at_the_first_sample_isnt_a_clip(self):
        """Gemini often starts at sample 0, but softly: 35 real takes' first 2 ms were 24.4 to 57 dB under their loud
        speech, and the owner heard no cut-off start. A take cut into its speech starts loud, and still fails."""
        good = spoken("We take a day for your plan. We sleep.")
        natural = good[int(.15 * SR):].copy()                                # starts on its first sample, with an 8 ms attack
        natural[:int(.008 * SR)] *= np.linspace(0, 1, int(.008 * SR)) ** 2
        self.assertLess(sound.start_level(natural), -voice.CLIP_BOTH - 2)
        self.assertGreater(sound.edges(natural)[3], -20)                    # the old rule (first 10 ms) called this cut off
        self.assertFalse(voice.clipped(natural)[0])
        r = self.take(natural)
        self.assertTrue(r["ok"], r["problems"])
        # Planted: cut 50 to 350 ms into the speech. The test buzz is a train of pulses, so a cut can fall in a quiet moment
        # between two; real speech has none. Most cuts land at full level, and each of those fails.
        cuts = [c for c in np.arange(.2, .5, .01) if voice.clipped(good[int(c * SR):])[0]]
        self.assertGreaterEqual(len(cuts), 15)
        # The two limits, at the real takes' numbers: a start as loud as the loudest real one passes, a little louder fails,
        # and a 2 ms start just under the first limit fails when its first 10 ms are loud too
        sine = np.sin(2 * np.pi * 1000 * np.arange(SR + 480) / SR)
        tone = lambda first2, first10: sine * np.concatenate([np.full(96, 10 ** (first2 / 20)), np.full(384, 10 ** (first10 / 20)), np.ones(SR)])
        # Each pair pins a limit from both sides (measured: the band filter smears a loud 10 ms a little into the first 2)
        for first2, first10, cut in ((-24.4, -24.6, False), (-26.6, -1.3, False),
                                     (-21.5, -30, True), (-23.5, -25, False),       # 2 ms alone: -21.7 fails, -23.7 passes
                                     (-23.5, -19, True), (-23.5, -21, False),       # 10 ms: -18.6 fails, -20.4 passes
                                     (-23, -5, True), (-25, -5, False)):            # both: 2 ms at -22.6 fails, -24.3 passes
            got = voice.clipped(tone(first2, first10))
            self.assertEqual(got[0], cut, (first2, first10, got))
        # A DC offset is no clip: a natural start with 0.05 of DC measured -17 dB in its raw first 2 ms. Measured in the
        # speech band, as the loud speech is, it is a soft start. A clipped start with the same offset still fails.
        soft = 0.5 * np.sin(2 * np.pi * 1000 * np.arange(SR) / SR)
        soft[:int(.008 * SR)] *= np.linspace(0, 1, int(.008 * SR)) ** 2
        self.assertGreater(10 * np.log10(np.mean((soft + .05)[:96] ** 2)) - sound.loudest(soft + .05), -voice.CLIP_2MS)
        self.assertFalse(voice.clipped(soft + .05)[0])
        self.assertFalse(voice.clipped(np.concatenate([np.full(int(.02 * SR), .05), 0.5 * np.sin(2 * np.pi * 1000 * np.arange(SR) / SR)]))[0])
        self.assertTrue(voice.clipped(0.5 * np.sin(2 * np.pi * 1000 * np.arange(SR) / SR + 1) + .05)[0])
        for cut in cuts[::5]:
            self.fails(good[int(cut * SR):], "already on")

    def test_pauses_and_first_consonants_are_only_warnings(self):
        """They were made for VoxCPM. Both approved Gemini takes fail them, so they're shown but never stop a take."""
        y = np.concatenate([quiet(.15), buzz(1.8), quiet(.15)])
        r = self.take(y, line="We take a plan, so ask.")
        self.assertTrue(r["ok"] and r["warnings"], r)
        y = np.concatenate([quiet(.15), hiss(.1, -45), buzz(1.7), quiet(.15)])
        r = self.take(y, line="For you we plan a day.")
        self.assertTrue(r["ok"] and any("weak first consonant" in w for w in r["warnings"]), r)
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

    def test_sound_whisper_didnt_write_down_fails(self):
        """S1. Quiet speech, noise or a breath before the first word Whisper heard, or after the last, isn't in its words."""
        line = "We take a day for your plan. We sleep."
        c = unit(line)
        for before, after, ok in ((.8, 0, False), (0, .9, False), (.3, .3, True)):
            y = np.concatenate([quiet(.15), hiss(before, -20) if before else quiet(0), quiet(.05), spoken(line, rate=.20)[int(.15 * SR):],
                                hiss(after, -20) if after else quiet(0), quiet(.15)])
            on, off, *_ = sound.edges(y)
            a, b = on + before + .05 * bool(before), off - after
            r = voice.check_take(c, y, types.SimpleNamespace(hear=lambda y16: (c["text"], layout(c["text"], a, b))), REFS)
            self.assertEqual(r["ok"], ok, (before, after, r["problems"]))
            if before and not ok:
                self.assertTrue(any("of sound before the first word" in p for p in r["problems"]), r["problems"])
            if after and not ok:
                self.assertTrue(any("of sound after the last word" in p for p in r["problems"]), r["problems"])

    def test_a_long_first_or_last_word_fails(self):
        """S-new3: real Whisper may fold extra sound into the word next to it, instead of leaving a gap. A first or last
        heard word longer than 0.8 s for each word it's spoken as fails the take."""
        line = "We take a day for your plan. We sleep."
        c = unit(line)
        y = spoken(line, rate=.25)
        on, off, *_ = sound.edges(y)
        for first, last, ok in ((.7, .7, True), (1.0, .3, False), (.3, 1.0, False)):
            words = layout(c["text"], on, off)
            words[0] = (words[0][0], on, words[1][1] - .01) if first > .75 else words[0]
            words[0] = (words[0][0], words[1][1] - first, words[1][1]) if first > .75 else words[0]
            words[-1] = (words[-1][0], off - last, off) if last > .75 else words[-1]
            r = voice.check_take(c, y, types.SimpleNamespace(hear=lambda y16: (c["text"], words)), REFS)
            self.assertEqual(r["ok"], ok, (first, last, r["problems"]))
            if first > .75:
                self.assertTrue(any("first heard word lasts" in p for p in r["problems"]), r["problems"])
            if last > .75:
                self.assertTrue(any("last heard word lasts" in p for p in r["problems"]), r["problems"])
        two = [(" 72", on, on + 1.4)] + layout("weeks now.", on + 1.4, off)      # "72" is spoken as two words, so 1.6 s is its limit
        u = unit("72 weeks now.")
        self.assertFalse(any("heard word lasts" in p for p in voice.check_take(u, y, types.SimpleNamespace(hear=lambda y16: ("72 weeks now.", two)), REFS)["problems"]))
        self.assertEqual(voice.LONG_WORD, 0.8)

    def test_numbers_count_as_the_words_spoken(self):
        """S3. "We take 72 pills in 22 weeks." is 7 written words but 9 spoken ones: the limit and the pace use the larger."""
        u = unit("We take 72 pills in 22 weeks.")
        self.assertEqual((len(u["words"]), u["spoken"], u["count"]), (7, 9, 9))
        r = self.take(spoken(u["text"]), line="We take 72 pills in 22 weeks.")
        self.assertAlmostEqual(r["wpm"], r["spoken_wpm"])
        self.assertTrue(r["ok"], r["problems"])                             # paced as spoken, it's in range
        self.assertGreater(gemini.output_limit(u["count"]), gemini.output_limit(len(u["words"])))

    def test_the_first_and_last_words_must_be_heard_exactly(self):
        WORDS.update("on where does fat go now it goes out".split())
        line = "On tirzepatide, where does fat go now? It goes out."
        y = spoken(line)
        self.assertTrue(self.take(y, line=line, said="On terseptide, where does fat go now? It goes out.")["ok"])      # an approved take's spelling
        for heard, why in (("Under Zepatide, where does fat go now? It goes out.", "first 4 words"),
                           ("On trisepatite, where does fat go now? It goes out.", "first 4 words"),
                           ("Hello. On tirzepatide, where does fat go now? It goes out.", "before the script's first word"),
                           ("On tirzepatide, where does fat go now? It goes out. Thanks.", "after the script's last word"),
                           ("On tirzepatide, where does fat go now? It went.", "last 4 words")):
            r = self.take(y, line=line, said=heard)
            self.assertFalse(r["ok"], heard)
            self.assertTrue(any(why in p for p in r["problems"]), (heard, r["problems"]))

    def test_the_ends_read_the_fixed_spellings_like_the_word_check(self):
        """Voice team, 2026-12-21: a real Short opened with a British spelling, Whisper wrote the American one, and every
        take failed the first words while the word check found no difference. Both checks now read the same spellings,
        and a different word at either end still fails."""
        said = "Colour tints each map we draw, then the metres add up.".split()
        self.assertEqual(voice.ends_problems(said, "Color tints each map we draw, then the meters add up."), [])
        self.assertEqual(text.changes(" ".join(said), "Color tints each map we draw, then the meters add up."), 0)
        for heard, why in (("Collar tints each map we draw, then the meters add up.", "first 4 words"),
                           ("Color tints each map we draw, then the motors add up.", "last 4 words")):
            self.assertTrue(any(why in p for p in voice.ends_problems(said, heard)), heard)
        self.assertEqual(text.changes("ask a dietitian first", "ask a dietician first"), 0)
        self.assertGreater(text.changes("ask a dietitian first", "ask a physician first"), 0)

    def test_a_letter_term_reheard_differently_passes_only_where_the_take_heard_it(self):
        """Owner, 2026-12-21: real Shorts stopped when a chunk of the finished sound, heard again on its own, wrote a
        spelled-out letter term as another word, though the whole take heard it right. Only then, and only for such a
        term, the difference is accepted and recorded. Everything else stays strict."""
        WORDS.update("we met the team on dock today duck".split())
        c = text.chunks(["We met the FDA team on the dock."])[0]
        whole = (c["text"], "We met the FDA team on the dock.", "")
        voice.WORD_DIFFS.clear()
        self.addCleanup(voice.WORD_DIFFS.clear)
        self.addCleanup(setattr, voice, "WORD_FILE", voice.WORD_FILE)
        voice.WORD_FILE = None
        for heard in ("We met the SDA team on the dock.", "We met the FTA team on the dock."):
            self.assertEqual(voice.word_problems(c, heard, True, whole)[0], [], heard)
            self.assertTrue(voice.word_problems(c, heard)[0], heard)        # a take's own hearing is unchanged
            self.assertTrue(voice.word_problems(c, heard, True)[0], heard)  # and nothing is accepted without the whole take
        rows = [{k: v for k, v in d.items() if k != "scene"} for r in voice.WORD_DIFFS for d in r.get("letters_reheard", [])]
        self.assertEqual(rows, [{"expected": "f d a", "heard": h, "whole_take_heard": "f d a"} for h in ("sda", "fta")])
        for heard in ("We met the FDA team on the duck.",                  # an ordinary word
                      "We met the FD team on the dock.",                    # a letter dropped
                      "We met the FDA team on dock.",                       # a word dropped
                      "We met the FDA a team on the dock.",                 # a word added
                      "We met the FDA team on the dock today."):
            self.assertIn("words differ in 1 places", voice.word_problems(c, heard, True, whole)[0], heard)
        misheard = (c["text"], "We met the SDA team on the dock.", "")         # the whole take misheard the term too
        self.assertIn("words differ in 1 places", voice.word_problems(c, "We met the SDA team on the dock.", True, misheard)[0])
        two = text.chunks(["We met the FDA team on the dock and the FDA team."])[0]
        once = (two["text"], "We met the FDA team on the dock and the SDA team.", "")      # heard right at the first place only
        self.assertEqual(voice.word_problems(two, "We met the SDA team on the dock and the FDA team.", True, once)[0], [])
        self.assertIn("words differ in 1 places", voice.word_problems(two, "We met the FDA team on the dock and the SDA team.", True, once)[0])
        # Review 22: the whole take is checked at the term's own place, not by counting letters, which "her" for E R, "act"
        # for C T or the term heard somewhere else would pass
        WORDS.update("saw after dinner scan acts fast ask about fads rest now".split())
        for line, take_heard, reheard in (("We saw the ER team after dinner.", "We saw the her team after dinner.", "We saw the IR team after dinner."),
                                          ("The CT scan acts fast.", "The act scan acts fast.", "The ET scan acts fast."),
                                          ("Ask the FDA about fads.", "Ask the about FDA fads.", "Ask the SDA about fads.")):
            c3 = text.chunks([line])[0]
            self.assertTrue(voice.word_problems(c3, reheard, True, (c3["text"], take_heard, ""))[0], line)
            self.assertEqual(voice.word_problems(c3, reheard, True, (c3["text"], line, ""))[0], [], line)      # heard right: accepted
        # The chunk's place in its take: a later chunk is found after the words before it, and nowhere else
        unit = "We rest now. " + c["text"]
        self.assertEqual(voice.word_problems(c, "We met the SDA team on the dock.", True, (unit, "We rest now. We met the FDA team on the dock.", "We rest now."))[0], [])
        self.assertTrue(voice.word_problems(c, "We met the SDA team on the dock.", True, (unit, "We rest now. We met the FDA team on the dock.", "We rest."))[0])

    def test_the_letter_term_check_rests_on_a_strict_word_check(self):
        """letters_reheard() treats a place text.places() doesn't report as a term heard exactly. That holds only while
        places() lets a spelled term written as one word through and reports every other change to it."""
        self.assertEqual(text.places("the F D A team", "the FDA team"), [])
        self.assertEqual(text.places("the F D A team", "The F.D.A. team."), [])
        for heard in ("the FD team", "the SDA team", "the F D A D team", "the team", "the FDA steam", "the her team"):
            self.assertTrue(text.places("the F D A team", heard), heard)

    def test_instructions_read_aloud_never_pass(self):
        """Seen twice: with the style in the text, the voice read it out, and the takes were 56 to 62 s for 42 s of words."""
        line = "We take a day for your plan. We sleep."
        said = "Vocal smile, rapid fire, American. " + line
        r = self.take(spoken(said), line=line, said=said)
        self.assertFalse(r["ok"])
        self.assertTrue(any("before the script's first word" in p for p in r["problems"]) and any("length" in p for p in r["problems"]), r["problems"])

    def test_pitch_is_against_the_nearest_approved_take(self):
        line = "We take a day for your plan. We sleep."
        for hz, ok in ((117.6, True), (133.3, True), (100, True), (155, True), (96, False), (160, False)):      # 100 and 155 Hz are 2.8 and 2.6 semitones out
            self.assertEqual(self.take(spoken(line, hz=hz), line=line)["ok"], ok, hz)

    def test_length_comes_from_the_scripts_own_words(self):
        line = "We take a day for your plan. We sleep."
        for rate, ok in ((.25, True), (.27, True), (.30, True), (.31, True), (.24, False), (.32, False)):      # 228 to 186 wpm, then 237 and 180
            r = self.take(spoken(line, rate=rate), line=line)
            self.assertEqual(r["ok"], ok, (rate, r["wpm"], r["problems"]))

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
    @staticmethod
    def mk(rows):
        """rows: (text, ok, words a minute, pitch movement, Hz, LUFS)"""
        return {f"t{n}_{i}": {"unit": n, "ok": ok, "wpm": wpm, "move": move, "hz": hz, "lufs": db} for i, (n, ok, wpm, move, hz, db) in enumerate(rows)}

    def test_the_closest_take_to_an_approved_one_wins(self):
        res = self.mk([(0, True, 230, 5.9, 125, -20), (0, True, 210, 5.9, 125, -20), (0, True, 202, 5.95, 125, -20), (0, False, 218, 5.86, 125, -20)])
        self.assertEqual(voice.choose(res, [0], REFS), (["t0_2"], []))      # L is 202 wpm; the failed exact match never counts
        res = self.mk([(0, True, 218, 7.5, 125, -20), (0, True, 212, 5.9, 125, -20)])
        self.assertEqual(voice.choose(res, [0], REFS)[0], ["t0_1"])          # pitch movement counts as well as pace
        self.assertEqual(voice.closeness({"wpm": 218.1, "move": 5.86}, REFS), 0.0)

    def test_neighbours_must_fit_on_pitch_pace_and_loudness(self):
        base = (True, 210, 5.9, 125, -20)
        for change, ok in (({}, True), ({"hz": 125 * 2 ** (3.1 / 12)}, False), ({"hz": 125 * 2 ** (2.9 / 12)}, True), ({"wpm": 231}, False),
                           ({"wpm": 229}, True), ({"lufs": -22.1}, False), ({"lufs": -21.9}, True)):
            res = self.mk([(0, *base), (1, *base)])
            res["t1_1"].update(change)
            self.assertEqual(voice.choose(res, [0, 1], REFS)[1] == [], ok, change)

    def test_gaps_and_missing_texts_in_one_round(self):
        g = (True, 210, 5.9, 125, -20)
        res = self.mk([(0, *g), (1, True, 210, 5.9, 160, -20), (2, False, 210, 5.9, 125, -20), (3, *g), (4, True, 260, 5.9, 125, -20)])
        self.assertEqual(voice.review(res, [0, 1, 2, 3, 4], REFS), (None, [2], [(0, 1), (3, 4)]))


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

    def test_a_breath_never_stretches_a_word_into_a_pause(self):
        """A breath 38 dB under the speech counts as sound for trimming a take (40 dB), but not for word times (35 dB), the
        same rule as the scene check. Found on a real take, where it moved a scene's last word 0.2 s into a pause."""
        speech = np.concatenate([quiet(.15), buzz(.6), quiet(.4)])
        top = np.percentile(sound.level(sound.band(speech, 100, 7000)), 95)
        noise = sound.band(np.random.default_rng(2).standard_normal(int(.25 * SR)), 300, 3000)
        noise *= 10 ** ((top - 38) / 20) / np.sqrt(np.mean(noise ** 2))
        y = np.concatenate([quiet(.15), buzz(.6), quiet(.05), noise, quiet(.3)])
        self.assertGreater(sound.edges(y)[1], .95)                         # 40 dB: the breath counts
        self.assertLess(sound.edges(y, timing.SPEECH)[1], .8)              # 35 dB: it doesn't
        c = text.chunks(["One day."])[0]
        times, _ = timing.chunk_times(c, heard_in("One day.", .15, .75), y, 0.0, len(y) / SR)
        self.assertLess(times[-1][1], .8)

    def test_a_breath_in_a_pause_is_part_of_the_pause(self):
        """Smoke run 3's fault, on three real takes of the first smoke line: after "Here's how." came 0.245 s of quiet, a breath
        24 dB under the speech, 95 ms of quiet, then "Body". Whisper put the breath in "Body" (0.84 to 1.32 s here), so the
        95 ms was given to "Body fat", and "fat" would have started where "Body" does: 0.22 s from Whisper, over the 0.20 s
        limit, and the job stopped. The breath has no voice in it, so the two gaps are one pause after "how."."""
        WORDS.update("here's how body fat is stored fuel".split())
        c = text.chunks(["Here's how. Body fat is stored fuel."])[0]
        speech = buzz(.6)
        top = np.percentile(sound.level(sound.band(speech, 100, 7000)), 95)
        breath = sound.band(np.random.default_rng(3).standard_normal(int(.265 * SR)), 300, 3000)
        breath *= 10 ** ((top - 24) / 20) / np.sqrt(np.mean(breath ** 2))
        y = np.concatenate([quiet(.15), buzz(.385), quiet(.245), breath, quiet(.095), buzz(.21), hiss(.055, -38), buzz(.88), quiet(.3)])
        heard = [(" Here's", .16, .38), (" how.", .38, .54), (" Body", .84, 1.32), (" fat", 1.32, 1.56), (" is", 1.56, 1.76),
                 (" stored", 1.76, 2.08), (" fuel.", 2.08, 2.3)]
        gaps = sound.silences(y)
        self.assertEqual([(round(a, 3), round(b, 3)) for a, b in gaps if b - a > timing.GAP][1:3], [(.535, .78), (1.045, 1.135)])
        self.assertIn((.535, 1.135), [(round(a, 3), round(b, 3)) for a, b in timing.join_breaths(gaps, y, sound.loudest(y))[0]])
        times, _ = timing.chunk_times(c, heard, y, 0.0, len(y) / SR)
        self.assertAlmostEqual(times[2][0], 1.14, delta=.01)                # "Body" starts after the breath and the quiet
        self.assertAlmostEqual(times[3][0], 1.36, delta=.01)                # "fat": Whisper's start, 40 ms later, as in running speech
        # Two scenes, as in a Short: the cut between the chunks is in the quiet before the breath, so the second chunk starts
        # with quiet, the breath, quiet, then "Body". The breath isn't its first sound, and the scene check passes.
        two = text.chunks(["Here's how.", "Body fat is stored fuel."])
        cut = voice.snap_cuts(timing.chunk_cuts(two, heard, len(y) / SR), y)
        self.assertLess(cut[1], .79)
        first, _ = timing.chunk_times(two[0], heard, y, cut[0], cut[1])
        second, _ = timing.chunk_times(two[1], heard, y, cut[1], cut[2])
        self.assertAlmostEqual(second[0][0], 1.14, delta=.01)
        self.assertAlmostEqual(second[1][0], 1.36, delta=.01)
        script = {"scenes": [{"id": "s1", "text": "Here's how."}, {"id": "s2", "text": "Body fat is stored fuel."}]}
        times = {"fps": 60, "duration": len(y) / SR, "scenes": [
            {"id": f"s{k + 1}", "start": ws[0][0], "end": ws[-1][1], "words": [{"w": w, "start": a, "end": b} for w, (a, b) in zip(sc["text"].split(), ws)]}
            for k, (sc, ws) in enumerate(zip(script["scenes"], (first, second)))]}
        y = np.concatenate([y, quiet(-len(y) % (3 * sound.FRAME) / SR)])
        times["duration"] = len(y) / SR
        self.assertEqual(timing.check(script, times, len(y), y), [])
        # On real takes the breath fades out 30 to 35 dB under the speech, just before the word: quiet for word times
        # (30 dB) but sound for the scene check (35 dB), unless the check knows the pause holds a breath
        fade = sound.band(np.random.default_rng(4).standard_normal(int(.05 * SR)), 300, 3000)
        fade *= 10 ** ((sound.loudest(y) - 32.5) / 20) / np.sqrt(np.mean(fade ** 2))
        faded = y.copy()
        faded[int(1.075 * SR):int(1.075 * SR) + len(fade)] += fade
        self.assertEqual(timing.check(script, times, len(faded), faded), [])
        # What isn't a breath: a short word, which has a voice; an S before a T's closure ("Study"), which has a hiss;
        # sound after a gap too short to be a pause; and the soft end of a word, before its pause
        covered = lambda z, a, b: any(g[0] <= a and b <= g[1] for g in timing.join_breaths(sound.silences(z), z, sound.loudest(z))[0])
        word = np.concatenate([quiet(.15), buzz(.385), quiet(.245), buzz(.12), quiet(.095), buzz(1.15), quiet(.3)])
        self.assertFalse(covered(word, .8, .9))
        ess = np.concatenate([quiet(.15), buzz(.385), quiet(.245), hiss(.1, -5), quiet(.04), buzz(1.15), quiet(.3)])
        s_db = sound.level(sound.band(ess, 2500, 8000))[int(.8 / sound.HOP):int(.85 / sound.HOP)].min() - sound.loudest(ess)
        self.assertTrue(-12 < s_db < -5, s_db)                             # as loud as the real S sounds
        self.assertFalse(covered(ess, .8, .85))
        short = np.concatenate([quiet(.15), buzz(.385), quiet(.05), breath, quiet(.095), buzz(1.15), quiet(.3)])
        self.assertFalse(covered(short, .6, .8))                            # 50 ms of quiet isn't a pause
        rapid = np.concatenate([quiet(.15), buzz(.385), quiet(.15), breath, quiet(.095), buzz(1.15), quiet(.3)])
        self.assertTrue(covered(rapid, .7, .9))                             # 0.15 s is: rapid speech breathes in pauses that short
        tail = np.concatenate([quiet(.15), buzz(.6), quiet(.03), breath[:int(.06 * SR)], quiet(.4)])
        self.assertFalse(covered(tail, .79, .83))                           # the soft end of a word before a pause
        self.assertFalse(any(timing.join_breaths(sound.silences(tail), tail, sound.loudest(tail), lead=.4)[1]))
        # A take that starts with a click 24 dB under the speech, 30 ms of quiet and then its first word, found on three
        # real takes: a click that loud, with no real pause after it, stays the chunk's first sound, as the scene check
        # sees it, even though the narration's lead-in (0.12 s) is a pause a breath could follow
        click = np.concatenate([quiet(.12), breath[:int(.01 * SR)], quiet(.03), buzz(1.0), quiet(.3)])
        self.assertGreaterEqual(timing.pause_at(click, 0.0, sound.loudest(click)), timing.BREATH_PAUSE)
        self.assertAlmostEqual(timing.pause_at(y, cut[1], sound.loudest(y)), .245, delta=.01)
        c1 = text.chunks(["Body fat is stored fuel."])[0]
        got, _ = timing.chunk_times(c1, [(" Body", .12, .4), (" fat", .4, .6), (" is", .6, .75), (" stored", .75, .95), (" fuel.", .95, 1.16)], click, 0.0, len(click) / SR)
        self.assertAlmostEqual(got[0][0], .12, delta=.01)
        self.assertTrue(covered(y, .79, 1.04))                              # and the real case, for contrast

    def test_a_click_in_a_pause_isnt_a_word(self):
        """From real takes, after the music review asked whether word starts run early: over 856 words the median start
        was on the sound, but two were 0.21 and 0.17 s early. Each was a new scene's first word after a long pause
        ("fat." 0.92 s "Forcing"), with a 20 ms mouth click 37 dB under the speech 0.22 s before the word. The chunk's
        first sound was the click, so the word started there, and captions would have run ahead of the voice."""
        WORDS.update("we lose fat forcing it won't help".split())
        top = np.percentile(sound.level(sound.band(buzz(.6), 100, 7000)), 95)
        click = sound.band(np.random.default_rng(5).standard_normal(int(.02 * SR)), 300, 3000)
        click *= 10 ** ((top - 33) / 20) / np.sqrt(np.mean(click ** 2))
        y = np.concatenate([quiet(.15), buzz(.6), quiet(.695), click, quiet(.2), buzz(.9), quiet(.3)])
        voice_at = .15 + .6 + .695 + .02 + .2                               # 1.665 s
        self.assertGreater(sound.edges(y[int(1.1 * SR):], timing.SPEECH, sound.loudest(y))[0] + 1.1, voice_at - .25)
        self.assertLess(sound.edges(y[int(1.1 * SR):], timing.SPEECH, sound.loudest(y))[0] + 1.1, 1.5)      # the 35 dB line alone takes the click
        two = text.chunks(["We lose fat.", "Forcing it won't help."])
        heard = [(" We", .15, .3), (" lose", .3, .5), (" fat.", .5, .75), (" Forcing", 1.44, 1.9), (" it", 1.9, 2.05),
                 (" won't", 2.05, 2.3), (" help.", 2.3, 2.56)]
        cut = voice.snap_cuts(timing.chunk_cuts(two, heard, len(y) / SR), y)
        second, _ = timing.chunk_times(two[1], heard, y, cut[1], cut[2])
        self.assertAlmostEqual(second[0][0], voice_at, delta=.01)            # "Forcing" starts with the voice, not the click
        first, _ = timing.chunk_times(two[0], heard, y, cut[0], cut[1])
        script = {"scenes": [{"id": "s1", "text": "We lose fat."}, {"id": "s2", "text": "Forcing it won't help."}]}
        y = np.concatenate([y, quiet(-len(y) % (3 * sound.FRAME) / SR)])
        times = {"fps": 60, "duration": len(y) / SR, "scenes": [
            {"id": f"s{k + 1}", "start": ws[0][0], "end": ws[-1][1], "words": [{"w": w, "start": a, "end": b} for w, (a, b) in zip(sc["text"].split(), ws)]}
            for k, (sc, ws) in enumerate(zip(script["scenes"], (first, second)))]}
        self.assertEqual(timing.check(script, times, len(y), y), [])
        # A click 80 ms before the word is still a click: a real pause (75 ms) is all it needs after it
        near = np.concatenate([quiet(.15), buzz(.6), quiet(.8), click, quiet(.08), buzz(.9), quiet(.3)])
        self.assertAlmostEqual(timing.speech_edges(near[int(1.0 * SR):], sound.loudest(near))[0] + 1.0, 1.65, delta=.006)
        # A breath in the pause, then a click 30 ms before a soft H ("Here's"), from a real take. The click and the H are
        # under the pause rule (30 dB) but over the speech line (35 dB). The breath must not move the start past them
        # into the vowel, where the scene check would find sound just before the scene.
        h = sound.band(np.random.default_rng(6).standard_normal(int(.04 * SR)), 1000, 6000)
        h *= 10 ** ((top - 33) / 20) / np.sqrt(np.mean(h ** 2))
        breath = sound.band(np.random.default_rng(3).standard_normal(int(.15 * SR)), 300, 3000)
        breath *= 10 ** ((top - 24) / 20) / np.sqrt(np.mean(breath ** 2))
        soft = np.concatenate([quiet(.15), buzz(.6), quiet(.25), breath, quiet(.12), click[:int(.005 * SR)], quiet(.03), h, buzz(.9), quiet(.3)])
        soft = np.concatenate([soft, quiet(-len(soft) % (3 * sound.FRAME) / SR)])
        click_at = .15 + .6 + .25 + .15 + .12                               # 1.27 s, then the H at 1.305 s and the vowel at 1.345 s
        heard = [(" We", .15, .3), (" lose", .3, .5), (" fat.", .5, .75), (" Forcing", 1.0, 1.6), (" it", 1.6, 1.75),
                 (" won't", 1.75, 2.0), (" help.", 2.0, 2.24)]
        cut = voice.snap_cuts(timing.chunk_cuts(two, heard, len(soft) / SR), soft)
        first, _ = timing.chunk_times(two[0], heard, soft, cut[0], cut[1])
        second, _ = timing.chunk_times(two[1], heard, soft, cut[1], cut[2])
        self.assertTrue(click_at - .01 <= second[0][0] <= click_at + .045, second[0])      # with the click or the H, never the vowel
        times = {"fps": 60, "duration": len(soft) / SR, "scenes": [
            {"id": f"s{k + 1}", "start": ws[0][0], "end": ws[-1][1], "words": [{"w": w, "start": a, "end": b} for w, (a, b) in zip(sc["text"].split(), ws)]}
            for k, (sc, ws) in enumerate(zip(script["scenes"], (first, second)))]}
        self.assertEqual(timing.check(script, times, len(soft), soft), [])
        # A soft click (no voice, more than 27 dB under the speech) 30 ms before a take's first word isn't its first sound,
        # but a short voiced word with a short gap after it is never dropped
        self.assertAlmostEqual(timing.speech_edges(np.concatenate([quiet(.12), click, quiet(.03), buzz(1.0)]), top)[0], .17, delta=.006)
        self.assertAlmostEqual(timing.speech_edges(np.concatenate([quiet(.12), buzz(.04), quiet(.03), buzz(1.0)]), top)[0], .12, delta=.006)

    @staticmethod
    def noise(seconds, db_under, seed, lo=300, hi=3000):
        """Unvoiced, hiss-free noise (a breath) at `db_under` dB under a buzz's loud speech."""
        top = np.percentile(sound.level(sound.band(buzz(.6), 100, 7000)), 95)
        n = sound.band(np.random.default_rng(seed).standard_normal(int(seconds * SR)), lo, hi)
        return n * 10 ** ((top - db_under) / 20) / np.sqrt(np.mean(n ** 2))

    @staticmethod
    def scenes_check(texts, chunks, heard, y):
        """Word times for each chunk, cut as a job cuts them, and the scene check's verdict."""
        y = np.concatenate([y, quiet(-len(y) % (3 * sound.FRAME) / SR)])
        cut = voice.snap_cuts(timing.chunk_cuts(chunks, heard, len(y) / SR), y)
        ws = [timing.chunk_times(c, heard, y, a, b)[0] for c, a, b in zip(chunks, cut, cut[1:])]
        script = {"scenes": [{"id": f"s{k + 1}", "text": t} for k, t in enumerate(texts)]}
        times = {"fps": 60, "duration": len(y) / SR, "scenes": [
            {"id": f"s{k + 1}", "start": w[0][0], "end": w[-1][1], "words": [{"w": x, "start": a, "end": b} for x, (a, b) in zip(t.split(), w)]}
            for k, (t, w) in enumerate(zip(texts, ws))]}
        return ws, timing.check(script, times, len(y), y)

    def test_a_click_then_a_breath_in_a_pause_isnt_a_word(self):
        """Voice team, 2026-12-21: a real Short stopped on "a scene doesn't start and end with its sound". In the long pause
        before a scene came a very short click, then at once a soft breath, then the voice. speech_edges() measured the
        quiet after a click to the next sound, soft or not, so the breath kept the click and the scene's first word started
        there; the scene check, which hears soft sound as quiet, found no sound in the word's first 200 ms. The quiet is now
        measured to the next sound that isn't soft. A click with real voice close after it stays (the test above)."""
        WORDS.update("tom packs vans rain fell on hills".split())
        top = np.percentile(sound.level(sound.band(buzz(.6), 100, 7000)), 95)
        noise = lambda n, db, seed: (lambda z: z * 10 ** ((top - db) / 20) / np.sqrt(np.mean(z ** 2)))(
            sound.band(np.random.default_rng(seed).standard_normal(int(n * SR)), 300, 3000))
        tick, breath = noise(.005, 18, 6), noise(.27, 33, 7)
        y = np.concatenate([quiet(.15), buzz(.6), quiet(.45), tick, quiet(.03), breath, quiet(.02), buzz(.9), quiet(.3)])
        voice_at = .15 + .6 + .45 + .005 + .03 + .27 + .02                 # 1.525 s
        two = text.chunks(["Tom packs vans.", "Rain fell on hills."])
        heard = [(" Tom", .15, .3), (" packs", .3, .5), (" vans.", .5, .75), (" Rain", 1.25, 1.8), (" fell", 1.8, 1.95),
                 (" on", 1.95, 2.2), (" hills.", 2.2, 2.42)]
        cut = voice.snap_cuts(timing.chunk_cuts(two, heard, len(y) / SR), y)
        self.assertLess(cut[1], .75 + .45)                                  # cut in the quiet before the click
        first, _ = timing.chunk_times(two[0], heard, y, cut[0], cut[1])
        second, _ = timing.chunk_times(two[1], heard, y, cut[1], cut[2])
        self.assertAlmostEqual(second[0][0], voice_at, delta=.03)            # "Rain" starts with the voice, not the click
        script = {"scenes": [{"id": "s1", "text": "Tom packs vans."}, {"id": "s2", "text": "Rain fell on hills."}]}
        y = np.concatenate([y, quiet(-len(y) % (3 * sound.FRAME) / SR)])
        times = {"fps": 60, "duration": len(y) / SR, "scenes": [
            {"id": f"s{k + 1}", "start": ws[0][0], "end": ws[-1][1], "words": [{"w": w, "start": a, "end": b} for w, (a, b) in zip(sc["text"].split(), ws)]}
            for k, (sc, ws) in enumerate(zip(script["scenes"], (first, second)))]}
        self.assertEqual(timing.check(script, times, len(y), y), [])

    def test_rapid_speech_breathes_in_short_pauses(self):
        """Three real takes in the approved rapid style, one scene per sentence, failed "a pause moved a word too far":
        their breaths came after pauses of 0.14 to 0.19 s, under the old 0.2 s breath rule. From one of them: "how." ends,
        0.165 s of quiet, a breath 22 dB under the speech for 0.175 s, a soft tail 31 dB under, 0.08 s of quiet, then
        "Body" (Whisper starts it 30 ms early). The quiet after the breath was given to "Body fat", 0.21 s from Whisper."""
        WORDS.update("here's how body fat is stored".split())
        texts = ["Here's how.", "Body fat is stored."]
        chunks = text.chunks(texts)
        y = np.concatenate([quiet(.15), buzz(.5), quiet(.165), self.noise(.175, 22, 7), self.noise(.05, 31, 8), quiet(.08), buzz(.9), quiet(.3)])
        body = .15 + .5 + .165 + .175 + .05 + .08                           # 1.12 s
        heard = [(" Here's", .15, .4), (" how.", .4, .65), (" Body", body - .03, body + .21), (" fat", body + .21, body + .45),
                 (" is", body + .45, body + .6), (" stored.", body + .6, body + .9)]
        ws, bad = self.scenes_check(texts, chunks, heard, y)
        self.assertEqual(bad, [])
        self.assertAlmostEqual(ws[1][0][0], body, delta=.01)                # "Body" starts with its voice, past the breath and its tail
        self.assertAlmostEqual(ws[1][1][0], body + .25, delta=.01)          # "fat": Whisper's start, 40 ms later
        self.assertAlmostEqual(ws[0][1][1], .65, delta=.01)                 # "how." ends where its voice ends
        # From the same take: "fat", then a real 0.205 s pause, then "is stored". Whisper starts "is" 45 ms before the pause,
        # in the T of "fat". The pause is right; only 45 ms of sound changes hands, so it isn't "moved too far"
        c = text.chunks(["Body fat is stored."])[0]
        y = np.concatenate([quiet(.15), buzz(.6), quiet(.205), buzz(.6), quiet(.3)])
        out = timing.chunk_times(c, [(" Body", .15, .45), (" fat", .45, .705), (" is", .705, 1.0), (" stored.", 1.0, 1.555)], y, 0.0, len(y) / SR)[0]
        self.assertAlmostEqual(out[2][0], .955, delta=.01)
        # A smoke take read as one scene: Whisper ends "stored" 0.135 s before the real pause (a D's closure and a soft F)
        # and starts "fuel." there. The pause is right, and the word starts after it
        out = timing.correct(["is", "stored", "fuel."], [(7.6, 7.82, 1), (7.82, 8.14, 1), (8.14, 8.56, 1)], [(7.91, 7.965), (8.275, 8.35)], 7.6, 8.63)
        self.assertAlmostEqual(out[2][0], 8.35)
        # A pause inside a word still stops it: there Whisper gives 0.18 s of the word's sound to the word before
        with self.assertRaisesRegex(timing.TimingProblem, "moved"):
            timing.correct(["the", "treatment", "helps"], [(0, .28, 1), (.28, 1.06, 1), (1.06, 1.5, 1)], [(.46, .56)], 0, 1.5)
        # and so does a pause given to the wrong word, with Whisper's word 0.18 s past it (the first smoke fault, with no
        # breath before to explain it)
        with self.assertRaisesRegex(timing.TimingProblem, "moved"):
            timing.correct(["how.", "Body", "fat", "is"], [(5.96, 6.335, 1), (6.64, 7.12, 1), (7.12, 7.36, 1), (7.36, 7.56, 1)],
                           [(6.335, 6.58), (6.845, 6.94)], 5.96, 7.56)

    def test_soft_sound_near_a_scene_edge_is_quiet_but_a_voice_is_not(self):
        """Breath tails and onsets 27 to 35 dB under the speech, with no voice or hiss, sat within 100 ms of a scene's
        start on three real takes, so the scene check saw sound outside the scene. They are quiet now. A voiced sound in
        the same place is never quiet: it stays part of the scene's sound, where Whisper's word check hears it, and a
        dropped or extra word is still a word fault."""
        WORDS.update("we lose fat then it goes out um".split())
        texts = ["We lose fat.", "Then it goes out."]
        chunks = text.chunks(texts)
        second = .15 + .6 + .3 + .05 + .04
        heard = [(" We", .15, .35), (" lose", .35, .55), (" fat.", .55, .75), (" Then", second, second + .2), (" it", second + .2, second + .3),
                 (" goes", second + .3, second + .5), (" out.", second + .5, second + .7)]
        soft = self.noise(.05, 32, 9)                                       # a soft breath tail 40 ms before the scene, inside the pause
        y = np.concatenate([quiet(.15), buzz(.6), quiet(.3), soft, quiet(.04), buzz(.7), quiet(.3)])
        ws, bad = self.scenes_check(texts, chunks, heard, y)
        self.assertEqual(bad, [])
        self.assertAlmostEqual(ws[1][0][0], second, delta=.01)              # it started there before: 93 ms before the voice
        self.assertTrue(timing.soft_frames(y, sound.loudest(y))[int(1.06 / sound.HOP):int(1.09 / sound.HOP)].all())
        # Planted: a voiced sound, then an extra short word, in the same place
        for extra in (buzz(.05), buzz(.12)):
            y = np.concatenate([quiet(.15), buzz(.6), quiet(.3), extra, quiet(.04), buzz(.7), quiet(.3)])
            self.assertFalse(timing.soft_frames(y, sound.loudest(y))[int(1.06 / sound.HOP):int(1.09 / sound.HOP)].any())
            ws, bad = self.scenes_check(texts, chunks, heard, y)
            self.assertAlmostEqual(ws[1][0][0], 1.05, delta=.01)           # the scene starts with it: nothing hides it
        self.assertTrue(voice.word_problems(chunks[1], "Then it out.")[0])   # a dropped word is still a word fault
        self.assertTrue(voice.word_problems(chunks[1], "Um, then it goes out.")[0])     # and so is an extra one
        # Word starts are on the scene check's 5 ms frames, wherever the cut between chunks falls
        for w in ws[1]:
            self.assertAlmostEqual(w[0] / sound.HOP, round(w[0] / sound.HOP), places=6)

    def test_cuts_between_chunks_move_into_a_real_pause(self):
        """Whisper ended a word early on a real take, and the cut landed in its tail. It moves into the pause next to it."""
        y = np.concatenate([quiet(.15), buzz(1.0), quiet(.4), buzz(1.0), quiet(.3)])
        cuts = voice.snap_cuts([0.0, 1.0, 2.85], y)
        self.assertEqual((cuts[0], cuts[2]), (0.0, 2.85))
        self.assertAlmostEqual(cuts[1], 1.35, delta=.02)                   # the middle of the real pause (1.15 to 1.55 s)
        flat = np.concatenate([quiet(.15), buzz(2.4), quiet(.3)])
        self.assertEqual(voice.snap_cuts([0.0, 1.0, 2.85], flat), [0.0, 1.0, 2.85])      # no pause near, so it stays
        far = voice.snap_cuts([0.0, .6, 2.85], y)
        self.assertEqual(far, [0.0, .6, 2.85])                              # the pause is more than 0.4 s away

    def test_two_cuts_never_share_a_pause(self):
        """The review's case: [0, 1.1, 1.9, 3.25] became [0, 1.35, 1.35, 3.25], a chunk with no sound at all."""
        y = np.concatenate([quiet(.15), buzz(1.0), quiet(.4), buzz(1.4), quiet(.3)])
        cuts = voice.snap_cuts([0.0, 1.1, 1.9, 3.25], y)
        self.assertAlmostEqual(cuts[1], 1.35, delta=.02)
        self.assertEqual((cuts[0], cuts[2], cuts[3]), (0.0, 1.9, 3.25))    # the second cut stays: the pause is taken
        self.assertTrue(all(b - a > voice.MIN_PART for a, b in zip(cuts, cuts[1:])))
        for c in ([0.0, 1.3, 1.4, 3.25], [0.0, 1.0, 1.42, 3.25], [0.0, 1.2, 1.5, 1.6, 3.25]):      # however close they start
            got = voice.snap_cuts(c, y)
            self.assertTrue(all(b > a for a, b in zip(got, got[1:])), (c, got))
            self.assertEqual(len(set(round(x, 6) for x in got)), len(got), (c, got))

    def test_scenes_in_one_take_can_touch(self):
        """A Short is one take, so one scene can start right where the one before it ends. A start moved into the middle
        of speech, away from the scene before it, is still found."""
        script = {"scenes": [{"id": "s1", "text": "One day."}, {"id": "s2", "text": "Two now."}]}
        y = np.concatenate([quiet(.15), buzz(1.0), quiet(.35)])
        good = {"fps": 60, "duration": 1.5, "scenes": [
            {"id": "s1", "start": .15, "end": .65, "words": [{"w": "One", "start": .15, "end": .4}, {"w": "day.", "start": .4, "end": .65}]},
            {"id": "s2", "start": .7, "end": 1.15, "words": [{"w": "Two", "start": .7, "end": .9}, {"w": "now.", "start": .9, "end": 1.15}]}]}
        self.assertEqual(timing.check(script, good, len(y), y), [])
        far = json.loads(json.dumps(good))
        far["scenes"][0]["words"][1]["end"] = far["scenes"][0]["end"] = .45      # no longer touching, so quiet is needed again
        self.assertIn("a scene doesn't start and end with its sound", timing.check(script, far, len(y), y))
        early = json.loads(json.dumps(good))
        early["scenes"][0]["words"][0]["start"] = early["scenes"][0]["start"] = .3      # the first scene must start in quiet
        self.assertIn("a scene doesn't start and end with its sound", timing.check(script, early, len(y), y))


# ------------------------------------------------------------ cost

class Request(Quiet):
    """The approved recipe, the key and the cost cap. Every reply here is a recorded-style fake."""

    def setUp(self):
        super().setUp()
        self.fake = FakeGemini().install(self)
        self.budget = gemini.Budget("short")
        self.v = gemini.Voice(KEY, self.budget)

    def test_the_request_is_exactly_the_approved_recipe(self):
        self.v.take("Now Foundayo helps.", 500)
        req = self.fake.requests[0]
        self.assertEqual((req.full_url, req.get_method()), ("https://generativelanguage.googleapis.com/v1beta/interactions", "POST"))
        self.assertEqual(json.loads(req.data), {
            "model": "gemini-3.8-flash-tts",
            "input": [{"type": "user_input", "content": [{"type": "text", "text": "Now Foundayo helps.",
                                                            "annotations": [{"type": "speech_metadata", "style": "Vocal smile, Rapid fire, American"}]}]}],
            "response_format": {"type": "audio", "mime_type": "audio/wav", "sample_rate": 24000},
            "generation_config": {"speech_config": [{"voice": "Algenib"}], "temperature": 1.0, "top_p": 0.95, "max_output_tokens": 500}})
        self.assertEqual(gemini.body("x")["generation_config"], {"speech_config": [{"voice": "Algenib"}], "temperature": 1.0, "top_p": 0.95})
        self.assertEqual({k.lower(): v for k, v in req.header_items()}, {"x-goog-api-key": KEY, "content-type": "application/json"})
        self.assertNotIn(KEY, req.full_url)                                 # never in the address, which can reach logs

    def test_top_k_and_instructions_are_never_sent(self):
        for words in ("We sleep.", "Read this warmly: we sleep."):
            data = json.dumps(gemini.body(words, 99))
            self.assertNotIn("top_k", data)
            self.assertNotIn("topK", data)
            self.assertEqual(json.loads(data)["input"][0]["content"][0]["text"], words)      # the text is only what it's given
        self.assertEqual(data.count(gemini.STYLE), 1)
        self.assertEqual(json.loads(data)["input"][0]["content"][0]["annotations"][0]["style"], gemini.STYLE)
        src = (REPO / "python/flat_voice_gemini.py").read_text(encoding="utf-8")
        self.assertNotRegex(src.split('"""', 2)[2], r"[\"']top_?k[\"']")

    def test_a_planted_top_k_is_refused_and_stops_the_piece(self):
        """If top_k were sent, the API would refuse it. That's a 400, so the piece stops at once, and nothing is tried again."""
        self.fake.answers = [http_error(400, b'{"error": {"status": "INVALID_ARGUMENT", "message": "Unknown parameter: top_k"}}')]
        real = gemini.body
        self.addCleanup(setattr, gemini, "body", real)
        gemini.body = lambda t, m=None: {**real(t, m), "generation_config": {**real(t, m)["generation_config"], "top_k": 64}}
        said = stops(self, 5, self.v.take, "We sleep.", 100)
        self.assertEqual((said, len(self.fake.requests)), ("Gemini refused the request (HTTP 400, INVALID_ARGUMENT)", 1))
        self.assertEqual(json.loads(self.fake.requests[0].data)["generation_config"]["top_k"], 64)

    def test_the_reply_becomes_a_24_khz_wav(self):
        wav, used = self.v.take("We sleep.", 100)
        self.assertEqual(used, 100)
        self.assertEqual(sf.info(io.BytesIO(wav)).samplerate, 24000)
        y = sound.read_wav(wav)
        self.assertEqual(len(y) % 2, 0)
        pcm = (np.clip(buzz(1), -1, 1) * 32767).astype("<i2").tobytes()      # plain samples are made into a WAV file too
        self.fake.answers = [json.dumps({"outputs": [{"data": base64.b64encode(pcm).decode()}], "usage": {"total_output_tokens": 25}}).encode()]
        self.assertEqual(sf.info(io.BytesIO(self.v.take("We sleep.", 100)[0])).frames, len(pcm) // 2)

    def test_a_reply_with_no_usable_audio_stops_the_piece(self):
        good = json.loads(reply(wav24(buzz(1))))
        for bad in ({"outputs": []}, {"outputs": [{"type": "text", "text": "Sorry, I can't."}]}, b"not json", b"", {**good, "outputs": [{"data": "!!" * 600}]},
                    {**good, "outputs": [{"data": base64.b64encode(wav(buzz(1), 16000)).decode() + "A" * 2000}]},
                    {"outputs": [{"data": base64.b64encode(wav24(buzz(.3))).decode()}]}):
            self.fake.answers = [bad]
            self.assertIn("no usable sound", stops(self, 5, self.v.take, "We sleep.", 100))
        f = io.BytesIO()
        sf.write(f, buzz(1), 44100, format="WAV", subtype="PCM_16")
        self.fake.answers = [reply(f.getvalue())]                           # the wrong sample rate
        stops(self, 5, self.v.take, "We sleep.", 100)

    def test_busy_or_failing_gets_a_few_tries_with_waits(self):
        self.fake.answers = [http_error(429), http_error(500), http_error(503)]
        self.v.take("We sleep.", 100)
        self.assertEqual((len(self.fake.requests), self.fake.waits), (4, [5, 20, 60]))
        # voice team, 2026-12-11: a run stops after MOST_ERRORS 429s and 5xxs in all, across its takes, not per take
        self.fake.answers = [http_error(503)] * 4
        self.fake.waits.clear()
        self.assertIn("busy or failing every time", stops(self, 5, self.v.take, "We sleep.", 100))
        self.assertEqual((len(self.fake.requests), self.fake.waits, self.v.errors), (7, [60, 60], 6))      # 3 before, 3 now
        fresh = gemini.Voice(KEY, gemini.Budget("short"), send=self.fake.send, sleep=self.fake.waits.append)
        self.fake.answers, n = [http_error(503)] * 9, len(self.fake.requests)
        self.fake.waits.clear()
        stops(self, 5, fresh.take, "We sleep.", 100)
        self.assertEqual((len(self.fake.requests) - n, self.fake.waits, fresh.budget.spent), (6, [5, 20, 60, 60, 60], 0.0))
        for e in (http_error(400), http_error(401), http_error(403), http_error(404), OSError("x"), TimeoutError()):
            n = len(self.fake.requests)
            self.fake.answers = [e]
            stops(self, 5, self.v.take, "We sleep.", 100)
            self.assertEqual(len(self.fake.requests), n + 1)                # any other failure stops the piece at once

    def test_the_key_never_reaches_an_error(self):
        """Planted: the key in an error's own text, in its status, and in a network error's message."""
        for e in (http_error(400, json.dumps({"error": {"status": KEY, "message": f"bad key {KEY}"}}).encode()),
                  http_error(403, f'{{"error": {{"status": "PERMISSION_DENIED", "message": "key {KEY} refused"}}}}'.encode()),
                  OSError(f"connection to {gemini.URL}?key={KEY} failed"), ValueError(KEY)):
            self.fake.answers = [e]
            said = stops(self, 5, self.v.take, "We sleep.", 100)
            self.assertNotIn(KEY, said)
            self.assertNotIn(KEY[8:20], said)
        self.assertEqual(self.v.scrub(f"x{KEY}y"), "x<key>y")
        self.assertNotIn(KEY, self.log.getvalue())

    def test_the_key_comes_out_of_the_environment(self):
        env = {gemini.KEY_NAME: KEY, "OTHER": "1"}
        self.assertEqual((gemini.read_key(env), env), (KEY, {"OTHER": "1"}))
        dotted = "AQ." + "Ab8RNfake" + "k" * 40                                    # the newer Google key format has dots
        env = {gemini.KEY_NAME: dotted}
        self.assertEqual(gemini.read_key(env), dotted)
        for bad in ({}, {gemini.KEY_NAME: ""}, {gemini.KEY_NAME: "short"}, {gemini.KEY_NAME: KEY + " "}, {gemini.KEY_NAME: KEY + "\n"},
                    {gemini.KEY_NAME: "." + KEY}, {gemini.KEY_NAME: "AQ.." + KEY}, {gemini.KEY_NAME: KEY + "/x"}):
            self.assertIn(gemini.KEY_NAME, stops(self, 5, gemini.read_key, dict(bad)))

    def test_costs_at_the_higher_2027_price(self):
        self.assertEqual((gemini.INPUT_USD * 1e6, gemini.AUDIO_USD * 1e6), (1.0, 18.0))
        self.assertAlmostEqual(gemini.cost({"total_input_tokens": 1_000_000, "total_output_tokens": 1_000_000}), 19.0)
        self.assertAlmostEqual(gemini.cost({"total_input_tokens": 40, "total_output_tokens": 900, "total_thought_tokens": 100}), (40 + 18 * 1000) / 1e6)
        for bad in (None, {}, {"total_output_tokens": 0}, {"total_output_tokens": -5}, {"total_output_tokens": "900"}, {"total_output_tokens": True},
                    {"total_output_tokens": 900, "total_input_tokens": 1.5}, {"total_output_tokens": 10 ** 8}):
            self.assertIsNone(gemini.cost(bad), bad)
        self.assertAlmostEqual(gemini.worst_case("x" * 50, None), (50 + len(gemini.STYLE) + 256) / 1e6 + 16384 * 18 / 1e6)
        self.assertAlmostEqual(gemini.worst_case("x" * 10 ** 5, None), 8192 / 1e6 + 16384 * 18 / 1e6)      # never more than the model's input limit
        self.assertEqual(gemini.output_limit(120), 1535)                   # 120 words at 185 wpm is 38.9 s; plus 2 s, times 1.5

    def test_a_reply_over_what_it_was_approved_at_stops_the_job(self):
        """M2. Both faults: more output tokens than allowed, and a cost over the approved worst case."""
        for usage in ({"total_input_tokens": 40, "total_output_tokens": 16384}, {"total_input_tokens": 9_000_000, "total_output_tokens": 50}):
            b = gemini.Budget("long")
            v = gemini.Voice(KEY, b)
            self.fake.answers = [reply(wav24(buzz(1)), usage)]
            said = stops(self, 4, v.take, "We sleep.", 100)
            self.assertIn("The cost cap can't be trusted", said)
            self.assertAlmostEqual(b.spent, gemini.cost(usage))             # what it really cost is still counted
        self.fake.answers = [reply(wav24(buzz(1)), {"total_input_tokens": 40, "total_output_tokens": 100})]
        self.assertEqual(self.v.take("We sleep.", 100)[1], 100)            # exactly the limit is allowed

    def test_an_http_error_is_free_unless_it_reports_usage(self):
        """Voice team, 2026-12-11: Google's billing FAQ says HTTP 4xx and 5xx errors are not billed. One that reports usage
        still counts it."""
        before = self.budget.spent
        self.fake.answers = [http_error(429), http_error(503, json.dumps({"error": {"status": "UNAVAILABLE"}, "usage": {"total_input_tokens": 40, "total_output_tokens": 10}}).encode()), reply(wav24(buzz(1)), {"total_input_tokens": 40, "total_output_tokens": 100})]
        self.v.take("We sleep.", 100)
        self.assertAlmostEqual(self.budget.spent - before, gemini.cost({"total_input_tokens": 40, "total_output_tokens": 10}) + gemini.cost({"total_input_tokens": 40, "total_output_tokens": 100}))
        self.fake.answers = [http_error(400, json.dumps({"error": {"status": "INVALID_ARGUMENT"}}).encode())]
        self.assertIn("INVALID_ARGUMENT", stops(self, 5, self.v.take, "We sleep.", 100))

    def test_a_broken_reply_counts_as_spent(self):
        """N2. An IncompleteRead (or any other http.client error) may still have been charged."""
        for e in (http.client.IncompleteRead(b"half"), http.client.RemoteDisconnected("gone"), http.client.BadStatusLine("x")):
            before = self.budget.spent
            self.fake.answers = [e]
            self.assertIn(type(e).__name__, stops(self, 5, self.v.take, "We sleep.", 100))
            self.assertAlmostEqual(self.budget.spent - before, gemini.worst_case("We sleep.", 100))

    def test_each_request_has_an_overall_deadline(self):
        """N3. A server that trickles its answer can't hold the job past the deadline."""
        real = gemini.urllib.request.urlopen

        class Slow:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                time.sleep(3)
                return b"late"
        gemini.urllib.request.urlopen = lambda request, timeout: Slow()
        self.addCleanup(setattr, gemini.urllib.request, "urlopen", real)
        began = time.monotonic()
        self.assertRaises(TimeoutError, REAL_SEND, "request", 0.3)
        self.assertLess(time.monotonic() - began, 2)
        gemini.urllib.request.urlopen = lambda request, timeout: (_ for _ in ()).throw(OSError("refused"))
        self.assertRaises(OSError, REAL_SEND, "request", 5)                 # its own errors still reach the job
        self.assertEqual((gemini.DEADLINE, gemini.SOCKET_WAIT), (600, 300))

    def test_the_cap_is_checked_before_every_request_at_its_worst(self):
        b = gemini.Budget("short")
        v = gemini.Voice(KEY, b)
        self.assertIn("over this job's cap of $0.25", stops(self, 4, v.take, "We sleep.", None))      # without max_output_tokens: $0.30
        self.assertEqual((self.fake.requests, b.spent), ([], 0.0))
        b.spent = 0.25 - gemini.worst_case("We sleep.", 100) + 1e-9
        stops(self, 4, v.take, "We sleep.", 100)
        self.assertEqual(self.fake.requests, [])
        b.spent -= 2e-9
        v.take("We sleep.", 100)
        self.assertEqual(len(self.fake.requests), 1)

    def test_every_request_counts_even_when_it_fails(self):
        worst = gemini.worst_case("We sleep.", 100)
        self.fake.answers = [http_error(503), reply(wav24(buzz(1)), usage=False), reply(wav24(buzz(1)), {"total_input_tokens": 10, "total_output_tokens": 50})]
        self.v.take("We sleep.", 100)
        self.v.take("We sleep.", 100)
        self.assertAlmostEqual(self.budget.spent, worst + (10 + 18 * 50) / 1e6)      # the HTTP error is free; the missing usage counts in full
        self.assertEqual(self.budget.requests, 3)
        self.fake.answers = [OSError("lost"), {"outputs": []}]
        before = self.budget.spent
        stops(self, 5, self.v.take, "We sleep.", 100)
        stops(self, 5, self.v.take, "We sleep.", 100)
        self.assertAlmostEqual(self.budget.spent - before, 2 * worst)

    def test_retries_stop_at_the_cap_too(self):
        b = gemini.Budget("smoke")
        v = gemini.Voice(KEY, b)
        self.fake.answers = [http_error(503)] * 9
        b.spent = gemini.CAPS["smoke"] - 0.01                               # only a little of the cap is left
        self.assertIn("busy or failing every time", stops(self, 5, v.take, "We sleep.", 200))      # errors are free, so they end it
        self.assertEqual((b.spent, len(self.fake.requests)), (gemini.CAPS["smoke"] - 0.01, gemini.MOST_ERRORS))
        b.spent = gemini.CAPS["smoke"] - gemini.worst_case("We sleep.", 200) / 2
        self.assertIn("cap of $0.05", stops(self, 4, gemini.Voice(KEY, b).take, "We sleep.", 200))      # a request is still checked at its worst case first


class Output(Quiet):
    def test_only_our_messages_reach_the_log(self):
        """In a separate program: prints, warnings, output from below Python, and a traceback are all hidden."""
        import subprocess
        code = ("import os, sys, warnings; sys.path.insert(0, sys.argv[1]); import flat_voice as v; v.hide_other_output()\n"
                "print('https://example.test/secret-name'); print('secret-name', file=sys.stderr); warnings.warn('secret-name')\n"
                "os.write(1, b'secret-name'); os.write(2, b'secret-name'); os.system('echo secret-name')\n"
                "v.say('safe message'); raise RuntimeError('secret-name')\n")
        done = subprocess.run([sys.executable, "-B", "-c", code, str(REPO / "python")], capture_output=True, text=True, timeout=120)
        self.assertEqual((done.stdout.strip(), done.stderr.strip()), ("voice: safe message", ""))
        self.assertNotEqual(done.returncode, 0)
        for f in ("flat_voice.py",):                  # both commands do it before anything else
            main = (REPO / "python" / f).read_text(encoding="utf-8").split('if __name__ == "__main__":')[1]
            self.assertLess(main.index("hide_other_output()"), main.index("main()"))


# ------------------------------------------------------------ the whole job

class Job(Quiet):
    SCENES = ["We take a day for your plan. We sleep.", "Now Foundayo helps in 72 weeks."]

    def setUp(self):
        super().setUp()
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = Path(d.name)
        real, env = voice.Ears, dict(os.environ)
        self.addCleanup(lambda: (setattr(voice, "Ears", real), os.environ.clear(), os.environ.update(env)))
        for k in ("TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"):
            os.environ.pop(k, None)
        config(self)
        # these tests were written for 2 rounds of 3 takes; test_a_short_gets_up_to_twelve_takes covers the real 4 rounds
        rounds = dict(voice.ROUNDS)
        self.addCleanup(lambda: (voice.ROUNDS.clear(), voice.ROUNDS.update(rounds)))
        voice.ROUNDS["short"] = 2

    def run_job(self, makes=None, hears=None, scenes=None, whole=None, chunks=None, extra=(), answers=(), kind="short", fake=None, wider=None, twice=None):
        """`hears` is what Whisper hears for each take in turn (None: the take's own words). `chunks` and `whole` are what it
        hears in the finished sound."""
        scenes = scenes or self.SCENES
        for name in ("n.wav", "t.json"):
            if (self.dir / name).exists() and (self.dir / name).read_bytes()[:4] in (b"RIFF", b'{"fp'):
                (self.dir / name).unlink()                                  # this test's own earlier result
        (self.dir / "script.json").write_text(json.dumps({"id": "t", "kind": kind, "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(scenes)]}))
        self.fake = (fake or FakeGemini(makes, answers)).install(self)
        self.ears = Ears(hears or [], whole, chunks, wider=wider, twice=twice)
        voice.Ears = lambda: self.ears
        if "--text-only" in extra:                                          # as in the workflow: the key only goes to the voice step
            os.environ.pop(gemini.KEY_NAME, None)
        else:
            os.environ[gemini.KEY_NAME] = KEY
        handlers = {n: signals.getsignal(n) for n in (signals.SIGINT, signals.SIGTERM)}
        try:
            return voice.main(["--script", str(self.dir / "script.json"), "--work", str(self.dir / "work"), "--out", str(self.dir / "n.wav"),
                               "--timing", str(self.dir / "t.json"), *extra])
        finally:
            for n, h in handlers.items():
                signals.signal(n, h)

    def outputs(self):
        """The job's files, apart from its private word record (word_diffs.json) and every take's WAV (takes/), which the
        producer keeps privately."""
        return sorted(p.name for p in self.dir.rglob("*") if p.is_file() and p.name not in ("script.json", "word_diffs.json") and p.parent.name != "takes")

    def record(self):
        return json.loads((self.dir / "work" / "word_diffs.json").read_text(encoding="utf-8"))

    def test_good_job(self):
        self.assertEqual(self.run_job(), 0, self.log.getvalue())
        self.assertEqual(self.outputs(), ["n.wav", "t.json", "voice.json"])      # no takes on disk
        info, t = sf.info(str(self.dir / "n.wav")), json.loads((self.dir / "t.json").read_text(encoding="utf-8"))
        self.assertEqual((info.samplerate, info.channels, info.frames), (48000, 1, round(t["duration"] * 60) * 800))
        self.assertEqual([w["w"] for s in t["scenes"] for w in s["words"]], " ".join(self.SCENES).split())
        self.assertAlmostEqual(t["scenes"][0]["start"], .17, delta=.03)
        self.assertEqual(self.fake.sent, [" ".join(self.SCENES)] * 3)      # one take of the whole Short, three times, as written
        report = json.loads((self.dir / "work/voice.json").read_text())
        self.assertEqual((report["requests"], report["rounds"], report["cap_usd"]), (3, 1, 0.25))
        self.assertLess(report["cost_usd"], 0.25)
        self.assertEqual(report["cost_usd"], round(3 * (40 + 18 * 100) / 1e6, 4))
        for w in ("foundayo", "sleep", "seventy", "72 weeks", KEY.lower(), str(self.dir).lower()):
            self.assertNotIn(w, self.log.getvalue().lower())

    def test_the_voice_hears_the_respelling_and_everything_else_the_real_name(self):
        """The owner's choice by ear, 2026-12-08: "C, hook fits". Only the request says "tur-ZEP-uh-tide". The take checks
        compare Whisper's words with the real script, so a spelling Whisper wrote for the approved C takes passes, and a
        wrong name ("Tears Appetite", the clip the owner didn't choose) still fails. timing.json, and so the captions,
        keep the real name, and the log never shows either."""
        WORDS.update("tirzepatide we take".split())
        scenes = ["Tirzepatide helps. We take a day.", "We take tirzepatide for your plan."]
        self.assertEqual(self.run_job(scenes=scenes), 0, self.log.getvalue())
        self.assertEqual(self.fake.sent, ["Tur-ZEP-uh-tide helps. We take a day. We take tur-ZEP-uh-tide for your plan."] * 3)
        words = " ".join(scenes).split()
        self.assertEqual(json.loads(self.fake.requests[0].data)["generation_config"]["max_output_tokens"], gemini.output_limit(len(words)))
        t = json.loads((self.dir / "t.json").read_text(encoding="utf-8"))
        self.assertEqual([w["w"] for s in t["scenes"] for w in s["words"]], words)
        for w in ("tirzepatide", "zep", "tide"):
            self.assertNotIn(w, self.log.getvalue().lower())
        heard = "Terzepatide helps. We take a day. We take terseptide for your plan."      # as Whisper wrote the approved C takes
        self.assertEqual(self.run_job(scenes=scenes, hears=[heard]), 0, self.log.getvalue())
        wrong = "Tears appetite helps. We take a day. We take tears appetite for your plan."
        self.assertEqual(self.run_job(scenes=scenes, hears=[wrong] * 6), 3)
        self.assertIn("medicine name", self.log.getvalue())
        trisepatide = "Trisepatide helps. We take a day. We take trisepatide for your plan."      # never approved
        self.assertEqual(self.run_job(scenes=scenes, hears=[trisepatide] * 6), 3)

    def stuck_job(self, hears, extra=("--swap",), rounds=4, scenes=None, answers=()):
        voice.ROUNDS["short"] = rounds
        code = self.run_job(hears=hears, extra=extra, scenes=scenes, fake=FakeGemini(answers=answers, honour=True))
        note = self.dir / "work" / "stuck.json"
        return code, json.loads(note.read_text(encoding="utf-8")) if note.exists() else None

    def test_a_word_misheard_take_after_take_ends_the_job_for_another_word(self):
        """Owner, 2026-12-29: "Fix the word first", after one word of a Short was misheard in 3 of its takes. With --swap, two
        rounds without a finished sound, and the same word misheard in 2 takes, the job stops with exit 7 and names the word
        in the private stuck.json, with most of its cap unspent."""
        good = " ".join(self.SCENES)
        wrong = good.replace("plan", "plane")
        slow = good + " Extra words here now."
        code, note = self.stuck_job([wrong, slow, slow, slow, wrong, slow])
        self.assertEqual(code, 7, self.log.getvalue())
        self.assertEqual([(w["scene"], w["word"], w["heard"], w["takes"]) for w in note["words"]], [("s0", "plan", ["plane"], 2)])
        self.assertEqual(len(self.fake.sent), 6)
        self.assertTrue(0 < note["cost_usd"] < .125)
        for w in ("plan", "plane"):
            self.assertNotIn(w, self.log.getvalue().lower())
        self.assertFalse((self.dir / "n.wav").exists() or (self.dir / "work/voice.json").exists())
        # without --swap, or in one take only, or in the first round, it goes on exactly as before
        code, note = self.stuck_job([wrong, slow, slow, slow, wrong, slow], extra=())
        self.assertEqual((code, note, len(self.fake.sent)), (0, None, 9))
        code, note = self.stuck_job([wrong] + [slow] * 5)
        self.assertEqual((code, note, len(self.fake.sent)), (0, None, 9))
        code, note = self.stuck_job([wrong] * 3)
        self.assertEqual((code, note, len(self.fake.sent)), (0, None, 6))
        # a good take is always used first
        self.assertEqual(self.stuck_job([wrong] * 5)[0], 0)

    def test_words_that_are_never_offered_for_another(self):
        good = " ".join(self.SCENES)
        for a, b in (("Foundayo", "Fondant"), ("72", "73"), ("weeks", "days"), ("your", "a"), ("day", "date")):
            code, note = self.stuck_job([good.replace(a, b)] * 6, rounds=2)
            self.assertEqual((code, note), (3, None), a)
        line = "Your liver and Mia carry insulin, not 5 mg of fat a day, and can lower it."
        for w in ("insulin", "not", "5", "milligrams", "day", "lower", "can", "mia", "x"):
            self.assertFalse(text.swappable(line, [w]), w)
        for w in "overdose dosage treatments breastfeeding chronic gallstones receptor linked reverse study acute severe fibrosis glucose ketosis surgery risk evidence average hunger weight".split():
            self.assertFalse(text.swappable(f"Your {w} is here.", [w]), w)
        for term, w in (("high blood sugar", "blood"), ("your blood pressure", "blood"), ("a heart attack", "heart"), ("chronic kidney disease", "kidney"), ("body mass index", "mass"),
                        ("body mass index", "index"), ("type two diabetes", "type"), ("bone density", "bone"), ("bone density", "density"), ("visceral fat", "fat"), ("your blood is here, and blood sugar", "blood"),
                        ("your small intestine", "intestine"), ("the stomach wall", "stomach"), ("the stomach wall", "wall"), ("your inner ear", "inner"), ("failure of the heart", "heart"), ("an attack on your heart", "heart"),
                        ("inflammation of the liver", "liver"), ("high pressure in your blood", "blood"), ("sugar in your blood", "blood"), ("sugar in our blood", "blood"), ("an attack on her heart", "heart"), ("disease of our kidneys", "kidneys"), ("how to take it on an empty stomach", "stomach"), ("people who push it into a vein", "vein"), ("blood work", "blood"), ("heart, liver, and kidney disease", "heart"), ("heart, liver, and kidney disease", "liver"), ("cancer of the skin, bowel, or lung", "bowel"), ("loss of muscle", "muscle")):
            self.assertFalse(text.swappable(f"It shows {term} here.", [w]), term)
        for w in "take takes taking use uses using call wait keep hold new spots pack push pick stay matter lots whole room go turn follow give stick old pass seems show find say look know wall walls inner small large".split():
            self.assertFalse(text.swappable(f"You {w} it here.", [w]), w)
        # the fixed advice line is said word for word, so its words are never offered
        settings = (Path(__file__).resolve().parents[1] / "src/flat/settings.ts").read_text(encoding="utf-8")
        self.assertIn(f'ADVICE = "{voice.ADVICE}"', settings)
        was, everyday = voice.WORD_DIFFS[:], text.EVERYDAY
        try:
            text.EVERYDAY = everyday | {"personal"}       # so that only the rule for the advice line can refuse it
            for s, w, n in (("It moves. " + voice.ADVICE, "moves", 1), (voice.ADVICE, "personal", 0), (voice.ADVICE, "ask", 0), (voice.ADVICE, "prescriber", 0), ("Now personal.", "personal", 1), ("Now it moves.", "moves", 1)):
                voice.WORD_DIFFS[:] = [x for k in "ab" for x in ({"differences": [{"scene": "s1", "expected": w, "heard": "other"}]}, {"take": k, "ok": False})]
                self.assertEqual(len(voice.stuck_words({"scenes": [{"id": "s1", "text": s}]})), n, s)
                self.assertEqual(voice.stuck_words({"scenes": [{"id": "s1", "text": s, "care": "warning"}]}), [], s)
        finally:
            voice.WORD_DIFFS[:], text.EVERYDAY = was, everyday
        for w in (["carry"], ["your", "carry"]):
            self.assertTrue(text.swappable(line, w), w)
        self.assertFalse(text.swappable(line, ["not", "carry"]))
        for good_line, w in (("Your liver makes it.", "liver"), ("It moves into the liver.", "liver"), ("After that, your liver slowly releases it.", "liver"), ("Now your stomach empties more slowly.", "stomach"), ("Your brain gets the message.", "brain"), ("The machine is in your stomach. Sugar comes later.", "stomach")):
            self.assertTrue(text.swappable(good_line, [w]), good_line)
        self.assertFalse(text.swappable(line, []))

    def test_the_second_job_gets_only_what_is_left(self):
        good = " ".join(self.SCENES)
        code, _ = self.stuck_job([], extra=("--spent", "0.110000"))
        self.assertEqual(code, 0, self.log.getvalue())
        self.assertAlmostEqual(json.loads((self.dir / "work/voice.json").read_text())["cap_usd"], .14)
        self.assertEqual(self.stuck_job([], extra=("--spent", "0.249000"))[0], 4)
        self.assertEqual(self.fake.sent, [])
        for bad in ("1", "-0.1", "0.25", "0.9", "nan", "x", ""):
            self.assertEqual(self.stuck_job([], extra=(f"--spent={bad}",))[0], 1, bad)
        self.assertEqual(self.stuck_job([], extra=("--swap", "--spent", "0.1"))[0], 1)
        # a stuck word with too little left for one more round of takes: the job goes on as before
        cap = dict(gemini.CAPS)
        self.addCleanup(gemini.CAPS.update, cap)
        round_most = 3 * gemini.worst_case(good, gemini.output_limit(voice.units(*[{"kind": "short", "scenes": [{"id": f"s{i}", "text": t} for i, t in enumerate(self.SCENES)]}, voice.read_chunks({"id": "t", "kind": "short", "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(self.SCENES)]}, self.dir)[0]])[0]["count"]))
        gemini.CAPS["short"] = round_most * 1.2
        code, note = self.stuck_job([good.replace("plan", "plane")] * 6)
        self.assertNotEqual(code, 7)
        self.assertIsNone(note)

    def test_a_settled_place_or_a_good_take_never_makes_a_word_stuck(self):
        script = {"scenes": [{"id": "s1", "text": "Your liver works all night, and the liver rests."}]}
        place = {"differences": [{"scene": "s1", "expected": "the liver", "heard": "deliver"}]}
        for log, want in (([place, {"take": "a", "ok": False}, place, {"finished": "b", "problems": []}], ["liver"]),
                          ([place, {"take": "a", "ok": True}, place, {"take": "b", "ok": False}], []),
                          ([place, {"take": "a", "ok": False}, place, {"finished": "b", "problems": [], "settled": True}], []),
                          ([place, {"take": "a", "ok": False}, place, {"finished": "a", "problems": []}], []),
                          ([place, place, {"take": "a", "ok": False}], []),
                          ([{"differences": [{"scene": "s1", "expected": "", "heard": "oh"}]}, {"take": "a", "ok": False}] * 2, []),
                          ([{"differences": [{"scene": "s1", "expected": "livers", "heard": "oh"}]}, {"take": "a", "ok": False}, {"differences": [{"scene": "s1", "expected": "livers", "heard": "oh"}]}, {"take": "b", "ok": False}], [])):
            voice.WORD_DIFFS[:] = log
            self.assertEqual([w["word"] for w in voice.stuck_words(script)], want, log)
        # and why a word that is misheard as often is kept: a rule's name and a count, never the word
        for scene, expected, why in (({"text": "It moves the lower part."}, "lower", "a word that must stay exact"), ({"text": "It moves.", "care": "warning"}, "moves", "a safety scene"),
                                     ({"text": "Your liver inflames."}, "liver", "a body word beside a word that isn't on the plain list"), ({"text": "Your heart and liver rest."}, "liver", "a body word beside another body word"),
                                     ({"text": voice.ADVICE}, "personal", "the fixed advice line"), ({"text": "It moves."}, "move", "a word that isn't written that way in its scene"), ({"text": "It moves."}, "moves", "")):
            voice.WORD_DIFFS[:] = [x for k in "ab" for x in ({"differences": [{"scene": "s1", "expected": expected, "heard": "other"}]}, {"take": k, "ok": False})]
            kept = {}
            self.assertEqual(len(voice.stuck_words({"scenes": [{"id": "s1", **scene}]}, kept)), 0 if why else 1, expected)
            self.assertEqual(kept, {why: 1} if why else {}, expected)
            voice.WORD_DIFFS[:] = voice.WORD_DIFFS[:2]
            kept = {}
            voice.stuck_words({"scenes": [{"id": "s1", **scene}]}, kept)
            self.assertEqual(kept, {}, "one take is not stuck")
        # once in a kept phrase and once alone is still explained, and a word that is offered is never counted as kept
        for heard, stuck, want in ((["moves not", "moves"], 0, {"a word that must stay exact": 1}), (["moves", "moves", "moves not", "moves not"], 1, {"a word that must stay exact": 1})):
            voice.WORD_DIFFS[:] = [x for k, e in enumerate(heard) for x in ({"differences": [{"scene": "s1", "expected": e, "heard": "other"}]}, {"take": str(k), "ok": False})]
            kept = {}
            self.assertEqual((len(voice.stuck_words({"scenes": [{"id": "s1", "text": "It moves not here."}]}, kept)), kept), (stuck, want), heard)
        voice.WORD_DIFFS.clear()

    def test_extra_take_over_cap_keeps_checked_short(self):
        real = gemini.Budget.check
        self.addCleanup(setattr, gemini.Budget, "check", real)
        def check(budget, worst):
            real(budget, budget.cap + 1 if budget.spent else worst)
        gemini.Budget.check = check
        self.assertEqual(self.run_job(makes=lambda t: spoken(t, rate=.28)), 0, self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 1)

    def test_the_take_closest_to_the_approved_ones_is_used(self):
        rates = iter((.26, .28, .30))                                       # all inside 185 to 235 spoken words a minute
        self.assertEqual(self.run_job(makes=lambda t: spoken(t, rate=next(rates))), 0, self.log.getvalue())
        chosen = json.loads((self.dir / "work/voice.json").read_text())["chosen"][0]["wpm"]
        takes = [(float(w), float(m)) for w, m in re.findall(r"t00_r1_\d passes \| (\d+) wpm, ([\d.]+) st movement", self.log.getvalue())]
        self.assertEqual(len(takes), 3)
        best = min(takes, key=lambda t: voice.closeness({"wpm": t[0], "move": t[1]}, REFS))      # pace and pitch movement both count
        self.assertEqual(round(chosen), best[0])

    def test_with_max_output_tokens_off_a_short_cant_start(self):
        """Without it, one request could cost $0.30 at the 2027 price, which is over the Short's whole cap."""
        config(self, on=False)
        self.assertEqual(self.run_job(), 4)
        self.assertEqual((self.fake.sent, self.outputs()), ([], []))
        self.assertIn("round 1 could cost up to $0.88", self.log.getvalue())      # 3 takes at $0.2953 each
        self.assertIn("over this job's cap of $0.25. Nothing was sent", self.log.getvalue())

    def test_out_of_rounds(self):
        self.assertEqual(self.run_job(hears=["some other line here"] * 6), 3)
        self.assertEqual((len(self.fake.sent), self.outputs()), (6, []))                  # only the private word record
        record = [r for r in self.record() if "take" not in r]
        self.assertEqual(len(record), 6)
        self.assertTrue(all(r["scenes"] and set(r) == {"scenes", "differences"} and r["differences"] and all(d["scene"] == "s0" for d in r["differences"]) for r in record), record)
        self.assertTrue(any(d["heard"] for r in record for d in r["differences"]), record)
        takes = [r for r in self.record() if "take" in r]
        self.assertEqual([t["take"] for t in takes], [f"t00_r{r}_{k}" for r in (1, 2) for k in range(3)])
        self.assertTrue(all(set(t) == {"take", "tokens", "max_tokens", "wpm", "ok", "problems"} and not t["ok"] and t["problems"] for t in takes), takes)
        self.assertIn("after 2 rounds", self.log.getvalue())

    def test_unusable_sound_fails_its_take(self):
        answers = [reply(wav24(quiet(.6) + 1e-6)), reply(wav24(quiet(1)))]
        self.assertEqual(self.run_job(answers=answers), 0, self.log.getvalue())
        self.assertEqual(self.log.getvalue().count("the sound can't be used"), 2)
        self.assertEqual(len(self.fake.sent), 3)

    def test_finished_narration_is_checked(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(whole=[[" ".join(said).replace("seventy two", "seventy")]]), 6)
        self.assertEqual(self.outputs(), [])

    def test_a_timing_stop_saves_what_the_check_saw(self):
        """Voice team, 2026-12-10 (real run 6's S11 stopped on "a scene doesn't start and end with its sound" with nothing
        saved): when the finished narration's timing check fails, each scene's times and sound edges go in the record."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        real = timing.check
        self.addCleanup(setattr, timing, "check", real)
        timing.check = lambda *a: ["a scene doesn't start and end with its sound"]
        self.assertEqual(self.run_job(), 6)
        rows = [r for r in self.record() if "timing_check" in r]
        self.assertEqual(len(rows), voice.TAKES["short"] * voice.ROUNDS["short"], "one for each paid take tried, in every round")
        self.assertTrue(all(r["timing_check"] == ["a scene doesn't start and end with its sound"] and len(r["scenes"]) == 2 for r in rows), rows)
        self.assertEqual([r["scene"] for r in rows[0]["scenes"]], ["s0", "s1"])
        self.assertTrue(all(set(r) == {"scene", "start", "end", "quiet_before", "quiet_after", "sound_at_start", "sound_at_end", "ok", "chunks"} for r in rows[0]["scenes"]))
        self.assertEqual([r["chunks"] for r in rows[0]["scenes"]], [[0], [1]])
        self.assertTrue(all(r["ok"] for r in rows[0]["scenes"]), "the fake take itself is fine: here only the planted check failed")

    def test_a_short_gets_up_to_twelve_takes(self):
        """Voice team, 2026-12-10 (real run 6 had 1 good take in 18): 4 rounds of 3 takes, still under the run's cap."""
        voice.ROUNDS["short"] = 4
        self.assertEqual(voice.TAKES["short"] * voice.ROUNDS["short"], 12)
        self.assertEqual(self.run_job(hears=["some other line here"] * 12), 3)
        self.assertEqual(len(self.fake.sent), 12)
        self.assertIn("after 4 rounds", self.log.getvalue())
        self.assertEqual(sorted(p.name for p in (self.dir / "work" / "takes").iterdir()), sorted(f"t00_r{r}_{k}.wav" for r in range(1, 5) for k in range(3)))

    def test_a_name_heard_differently_in_the_finished_sound_passes(self):
        """The take heard Foundayo right; the finished sound's chunk heard again writes it differently (voice team, 2026-12-09)."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        self.assertEqual(self.run_job(chunks={1: [said[1].replace("Foundayo", "Foundeo")]}), 0, self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 3, "round 1 only: nothing new was made")
        self.assertIn({"scene": "s1", "expected": "foundayo", "heard": "foundeo"}, [d for r in self.record() for d in r.get("names_reheard", [])])
        takes = [r for r in self.record() if "take" in r]
        self.assertTrue(takes and all(t["max_tokens"] and t["tokens"] is not None and t["tokens"] <= t["max_tokens"] for t in takes), takes)

    def test_a_letter_term_heard_differently_in_the_finished_sound_passes(self):
        """Owner, 2026-12-21: the whole take heard the term right; its chunk heard again alone writes it as another word."""
        scenes = ["We take a day for your plan. We sleep.", "Now the FDA helps in 72 weeks."]
        WORDS.update("now the helps in weeks".split())
        said = [c["text"] for c in text.chunks(scenes)]
        self.assertEqual(self.run_job(scenes=scenes, chunks={1: [said[1].replace("F D A", "SDA")]}), 0, self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 3, "round 1 only: nothing new was made")
        self.assertIn({"scene": "s1", "expected": "f d a", "heard": "sda", "whole_take_heard": "f d a"},
                      [d for r in self.record() for d in r.get("letters_reheard", [])])
        voice.ROUNDS["short"] = 1                                           # one round, so no new take can book
        self.assertNotEqual(self.run_job(scenes=scenes, chunks={1: [said[1].replace("weeks", "walks")] * 3}), 0)          # an ordinary word
        self.assertIn("walks", said[1].replace("weeks", "walks"))

    PARTS = ["We take a day for your plan. We sleep.", "Now Foundayo helps in 72 weeks.", "Your liver can rest. You do not eat more.", "Then we plan the next day."]

    def parts(self):
        WORDS.update("now helps in weeks your liver can rest you do not eat more then the next bake planned plans clan lover".split())
        voice.ROUNDS["short"] = 1                                           # one round, so no new take can book
        return [c["text"] for c in text.chunks(self.PARTS)]

    def alone(self, n, old, new, **more):
        """The job, when part n of every finished sound is heard with `old` as `new` on its own. Each take is tried once."""
        said = self.parts()
        self.assertIn(old, said[n])
        return self.run_job(scenes=self.PARTS, chunks={n: [said[n].replace(old, new, 1)] * 3}, **more)

    def test_plain_words_misheard_only_in_a_part_on_its_own_are_settled(self):
        """Owner, 2026-12-29: 5 good takes of a Short were dropped because a part of a second or two was misheard on its own."""
        self.assertGreaterEqual(len(self.parts()), 4)
        last = len(self.parts()) - 1
        for old, new in (("plan", "planned"), ("we plan", "plan"), ("Then", "Them"), ("plan", "clan")):
            self.assertEqual(self.alone(last, old, new), 0, self.log.getvalue())
            self.assertEqual(len(self.fake.sent), 3, "nothing new was made")
        self.assertIn("were heard differently only in 1 parts on their own", self.log.getvalue())
        self.assertEqual(self.ears.wide, 1, "the last part has one neighbour")
        self.assertEqual([x["finished"] for x in self.record() if x.get("settled")], [x["finished"] for x in self.record() if "finished" in x])
        self.assertTrue(any(x.get("settled") for x in self.record()))
        for w in ("planned", "clan", "liver"):
            self.assertNotIn(w, self.log.getvalue().lower())

    def test_a_part_is_never_settled_on_a_word_that_must_be_exact(self):
        said = self.parts()
        at = lambda w: next(i for i, t in enumerate(said) if w in t)
        for old, new in (("seventy two", "seventy"), ("weeks", "days"), ("not eat", "eat"), ("liver", "kidney"), ("more", "less"), ("Your", "The seven")):
            self.assertEqual(self.alone(at(old), old, new), 6, f"{old} heard as {new}: {self.log.getvalue()[-600:]}")
            self.assertEqual([x for x in self.outputs() if x != "voice.json"], [])
        done = [r for r in self.record() if "finished" in r]
        self.assertEqual(sorted(r["finished"] for r in done), [f"t00_r1_{k}" for k in (0, 1, 2)])
        self.assertTrue(done and all(r["problems"] and all(p.startswith("chunk ") for p in r["problems"]) for r in done), done)

    def test_a_part_is_only_settled_when_the_take_and_the_whole_sound_are_heard_exactly(self):
        said = self.parts()
        last, line = len(said) - 1, " ".join(said)
        whole = line.replace("we plan", "we plans", 1)
        self.assertNotEqual(whole, line)
        self.assertEqual(self.alone(last, "plan", "clan", whole=[[whole]] * 3), 6, "the whole sound isn't exact")
        self.assertEqual(self.alone(last, "plan", "clan", hears=[line.replace("helps", "helping")] * 3), 6, "the take was only tolerated")
        most = {n: [t.replace("We", "Bake", 1).replace("Now", "Bake", 1).replace("Then", "Bake", 1)] * 3 for n, t in enumerate(said)}
        self.assertGreaterEqual(2 * sum(v[0] != t for v, t in zip(most.values(), said)), len(said))
        self.assertEqual(self.run_job(scenes=self.PARTS, chunks=most), 6, "half the parts or more")

    def test_a_part_must_be_heard_exactly_with_its_neighbours_too(self):
        """Review, 2026-12-29: the parts were the only listen that couldn't guess a word from the sentence around it."""
        said = self.parts()
        last = len(said) - 1
        wide = f"{said[last - 1]} {said[last]}".replace("we plan", "we clan")
        self.assertEqual(self.alone(last, "plan", "clan", wider=[wide] * 3), 6)
        self.assertIn("it isn't heard exactly with its neighbours either", self.log.getvalue())
        self.assertEqual(self.alone(1, "Now", "How"), 0, self.log.getvalue())
        self.assertEqual(self.ears.wide, 2, "a middle part is played with each neighbour")

    def test_a_body_word_is_settled_only_by_a_second_listener(self):
        """Owner, 2026-12-29, on three takes refused for one body word: "It sounds clear"."""
        said = self.parts()
        n = next(i for i, t in enumerate(said) if "liver" in t)
        self.assertEqual(self.alone(n, "liver", "lover"), 0, self.log.getvalue())
        self.assertEqual((self.ears.asked, len(self.fake.sent)), (1, 3))
        for w in ("liver", "lover"):
            self.assertNotIn(w, self.log.getvalue().lower())
        for wrong in (said[n].replace("liver", "lover"), said[n].replace("liver", "river"), said[n].replace("rest", "test"), said[n].replace("not ", ""), "", " "):
            self.assertEqual(self.alone(n, "liver", "lover", twice=[wrong] * 3), 6, repr(wrong))
            self.assertIn("the second listener doesn't hear it exactly either", self.log.getvalue())
        whole = " ".join(said)
        self.assertEqual(self.alone(n, "liver", "lover", whole=[[whole.replace("liver", "lover")]] * 3), 6, "the whole sound isn't exact")
        self.assertEqual(self.ears.asked, 0)

    def test_the_second_listener_is_never_asked_about_anything_else(self):
        for said, heard in (("your liver can rest", "your kidney can rest"), ("your liver can rest", "your can rest"), ("your liver can rest", "your live her can rest"),
                            ("your liver can rest", "your two can rest"), ("your liver can rest", "your not can rest"), ("your liver can rest", "your left can rest"),
                            ("it goes up now", "it goes cup now"), ("you do not eat", "you do now eat"), ("Now Foundayo helps", "Now Wegovy helps"),
                            ("it takes 72 weeks", "it takes 70 weeks"), ("two liver tests", "two lover tests"), ("we plan the day", "we clan the day"),
                            ("your liver can rest", ""), ("your liver can rest", "thanks for watching")):
            self.assertIsNone(text.body_places(said, heard), (said, heard))
        for old, new in (("diabetes", "prediabetes"), ("thyroid", "parathyroid"), ("cancer", "cancerous"), ("liver", "table"), ("heart", "breast"), ("artery", "aorta"),
                         ("kidney", "ovary"), ("stomach", "appendicitis")):
            self.assertIsNone(text.body_places(f"then your {old} can rest now", f"then your {new} can rest now"), (old, new))
        self.assertEqual(text.body_places("then your liver can rest", "then your lover can rest"), [(2, "liver", "lover")])

    def test_a_plain_part_beside_a_body_part_still_needs_its_own_listen(self):
        """Review, 2026-12-29: with this protection taken out, every test still passed."""
        self.parts()
        scenes = [*self.PARTS, "Now we can rest."]                         # five parts, so two are fewer than half
        said = [c["text"] for c in text.chunks(scenes)]
        n, last = next(i for i, t in enumerate(said) if "liver" in t), len(said) - 2
        both = {n: [said[n].replace("liver", "lover")] * 3, last: [said[last].replace("we plan", "we clan")] * 3}
        self.assertLess(2 * len(both), len(said))
        self.assertEqual(self.run_job(scenes=scenes, chunks=both), 0, self.log.getvalue())
        wide = f"{said[last - 1]} {said[last]}".replace("we plan", "we clan")
        self.assertEqual(self.run_job(scenes=scenes, chunks=both, wider=[wide] * 6), 6)
        self.assertIn("it isn't heard exactly with its neighbours either", self.log.getvalue())
        self.assertEqual(self.run_job(scenes=scenes, chunks=both, twice=[said[n].replace("liver", "lover")] * 3), 6)

    def test_the_second_listener_is_the_other_model_and_never_downloaded_while_a_voice_is_made(self):
        made, asked = [], []
        fake = types.ModuleType("faster_whisper")
        fake.WhisperModel = lambda path, **k: made.append(path) or object()
        hub = types.ModuleType("huggingface_hub")
        def snapshot(repo, revision, local_files_only=False):
            asked.append((repo, revision, local_files_only))
            if self.gone and repo == voice.SECOND:
                raise OSError("a private path")
            return repo
        hub.snapshot_download, self.gone = snapshot, False
        for name, m in (("faster_whisper", fake), ("huggingface_hub", hub)):
            old = sys.modules.get(name)
            self.addCleanup(lambda name=name, old=old: sys.modules.__setitem__(name, old) if old else sys.modules.pop(name, None))
            sys.modules[name] = m
        env = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(env)))
        for k in ("FLAT_VOICE_WHISPER", gemini.KEY_NAME):
            os.environ.pop(k, None)
        ears = REAL_EARS()
        self.assertIs(ears.second(), ears.second())
        self.assertEqual(made, [voice.WHISPER, voice.SECOND])
        self.assertEqual(asked[-1], (voice.SECOND, voice.SECOND_REV, True), "it only looks in what is already there")
        self.gone, ears, before = True, REAL_EARS(), len(asked)
        for _ in range(3):
            self.assertRaises(RuntimeError, ears.second)
        self.assertEqual(len(asked) - before, 1, "one that can't be loaded isn't tried again")
        self.assertEqual(voice.main(["--whisper"]), 0, "a job that never needs it goes on without it")
        self.assertIn("but not the second listener: OSError", self.log.getvalue())
        self.assertNotIn("private", self.log.getvalue())
        self.gone = False
        self.assertEqual(voice.main(["--whisper"]), 0)
        self.assertEqual(asked[-1], (voice.SECOND, voice.SECOND_REV, False))

    def test_a_second_listener_that_cannot_be_used_clears_nothing(self):
        def broken():
            raise OSError("a private path")
        chunks = [{"n": 0, "text": "your liver can rest"}]
        self.assertFalse(voice.heard_twice(chunks, 0, [0.0, 1.0], np.zeros(sound.SR), types.SimpleNamespace(second=broken)))
        self.assertIn("the second listener can't be used: OSError", self.log.getvalue())
        self.assertNotIn("private", self.log.getvalue())
        self.assertNotEqual((voice.SECOND, voice.SECOND_REV), (voice.WHISPER, voice.WHISPER_REV))
        self.assertRegex(voice.SECOND_REV, r"^[0-9a-f]{40}$")

    def test_a_part_heard_as_nothing_or_as_something_else_is_never_settled(self):
        said = self.parts()
        for heard in ("", "Thanks for watching."):
            self.assertIsNone(text.plain_places(said[-1], heard))

    def test_the_half_rule_counts_each_take_on_its_own(self):
        said = [f"we plan the day{'.' * (n >= 0)}" for n in range(12)]
        chunks = [{"n": n, "text": t} for n, t in enumerate(said)]
        us = [{"n": 0, "chunks": [0, 1], "text": " ".join(said[:2])}, {"n": 1, "chunks": list(range(2, 12)), "text": " ".join(said[2:])}]
        res = {f: {"heard": u["text"]} for f, u in zip("ab", us)}
        def ask(found, places=None):
            heard_as = {c["n"]: c["text"].replace("plan", "clan") if c["n"] in found else c["text"] for c in chunks}
            return voice.only_alone(chunks, us, ["a", "b"], res, " ".join(said), heard_as, {n: ["words differ in 1 places"] for n in found},
                                    [i * 1.0 for i in range(13)], np.zeros(13 * sound.SR), types.SimpleNamespace(hear=lambda y: (self.next.pop(0), [])))
        pair = f"{said[0]} {said[1]}"
        self.next = [pair] * 20
        self.assertEqual(ask([0]), (0, "half the parts or more differ"), "one of take a's two parts")
        self.assertEqual(ask([2, 3]), (2, ""))
        self.assertEqual(ask([2, 3, 4, 5]), (4, ""))
        us[1]["chunks"], res["b"]["heard"] = list(range(2, 12)), " ".join(said[2:])
        self.assertEqual(ask([2, 3, 4, 5, 6]), (0, "half the parts or more differ"))
        us[:] = [{"n": 0, "chunks": list(range(12)), "text": " ".join(said)}]
        res["a"]["heard"] = " ".join(said)
        self.assertEqual(ask([2, 3, 4, 5]), (4, ""))
        self.assertEqual(ask([2, 3, 4, 5, 6]), (0, "too many places differ"), "5 of 12 parts, so only SOFT_MOST stops it")

    def test_a_negative_beside_a_name_never_passes_the_wider_listen(self):
        """Second review, 2026-12-29: "then not wegovia is how" passed for "then Wegovy is how"."""
        chunks = [{"n": 0, "text": "We plan it."}, {"n": 1, "text": "then Wegovy is how."}]
        def wide(heard):
            return voice.heard_wider(chunks, 1, [0.0, 1.0, 2.0], np.zeros(2 * sound.SR), types.SimpleNamespace(hear=lambda y: (heard, [])))
        self.assertTrue(wide("We plan it. then Wegovy is how."))
        self.assertTrue(wide("We plan it. then wegovia is how."))
        for heard in ("We plan it. then not wegovia is how.", "We plan it. then Ozempic is how.", "We plan it. then ten is how.", "We plan it. then is how.", "We plan. then Wegovy is how."):
            self.assertFalse(wide(heard), heard)

    def test_which_words_are_never_plain(self):
        """The reviewer's own cases, 2026-12-29: each was settled by the first version."""
        same = "today the plan is simple and we go on with it "
        for said, heard in (("it prevents harm", "it permits harm"), ("it cures it", "it causes it"), ("it treats it", "it triggers it"), ("it activates it", "it inhibits it"),
                            ("they died", "they lived"), ("the fever came", "the seizure came"), ("the clot moved", "the plaque moved"), ("the virus came", "the bacteria came"),
                            ("the ear is", "the arm is"), ("the bladder is", "the gallbladder is"), ("calcium is", "potassium is"), ("a tablet is", "a capsule is"),
                            ("you inject it", "you ingest it"), ("men have it", "women have it"), ("children have it", "adults have it"), ("allergic people", "people"),
                            ("five to ten percent", "five ten percent"), ("five to ten", "five or ten"), ("cut to five percent", "cut by five percent"),
                            ("more than ten people", "more ten people"), ("about ten people", "ten people"), ("nearly half", "half"), ("two per day", "two for day"),
                            ("ten patients", "ten parents"), ("take Wegovy and plan", "take Ozempic and clan"), ("lift it", "left it"), ("the hip is", "the lip is"), ("it tightens", "it loosens"), ("a myth", "a fact"), ("heart and lung", "heart or lung"),
                            ("tell your friend", "your friend"), ("when you go", "if you go")):
            self.assertIsNone(text.plain_places(same + said, same + heard), f"{said} / {heard}")
        for said, heard in (("we plan it", "we clan it"), ("then so we go", "so we go"), ("here is how", "here is now")):
            self.assertTrue(text.plain_places(same + said, same + heard), f"{said} / {heard}")

    def test_saved_takes_can_be_replayed_for_nothing(self):
        import flat_voice_replay as again
        said = self.parts()
        self.assertEqual(self.alone(1, "seventy two", "seventy"), 6)
        takes, script, sent = self.dir / "work" / "takes", voice.load_script(self.dir / "script.json"), len(self.fake.sent)
        self.assertEqual(again.replay(script, takes, Ears(said=said)), (3, 3, 0), self.log.getvalue())
        last = len(said) - 1
        soft = {last: [said[last].replace("we plan", "we clan")] * 3}
        self.assertEqual(again.replay(script, takes, Ears(chunks=soft, said=said)), (3, 3, 3), self.log.getvalue())
        self.assertIn("1 of", self.log.getvalue())
        self.assertIn("(one plain word; with its neighbours, 1 of 1 heard exactly; by the second listener, 1 of 1; exactly these differences seen 1 times so far); the whole sound has 0 differences; settled", self.log.getvalue())
        self.assertEqual(again.replay(script, takes, Ears(chunks={1: [said[1].replace("seventy two", "seventy")] * 3}, said=said)), (3, 0, 0))
        self.assertIn("no round would end for a stuck word; 0 are stuck", self.log.getvalue())
        self.assertIn("keep the script as it is: 1 because of a number, unit or letter", self.log.getvalue())
        self.assertIn("a word that must be exact: 1 words (a number or unit) heard as 0 (plain)", self.log.getvalue())
        for (e, h), want in {("a while", "awhile"): "only the spaces differ, 2 words written as 1", ("liver", "lover"): "a word that must be exact: 1 words (the body) heard as 1 (plain), letters 0.8 alike, another stem, pronounced 0.",
                             ("not", ""): "a word that must be exact: 1 words (a negative) heard as 0 (plain)"}.items():
            self.assertEqual(again.sound_of(["muscle"], ["mussel"]), "pronounced exactly the same")
            self.assertEqual(again.sound_of(["a", "while"], ["awhile"]), "not both in the dictionaries")
            self.assertTrue(again.kind("we go on", e.split(), h.split()).startswith(want), again.kind("we go on", e.split(), h.split()))
        self.assertEqual(len(self.fake.sent), sent, "nothing was sent")
        for w in ("clan", "foundayo", "seventy"):
            self.assertNotIn(w, self.log.getvalue().lower())

    def test_a_wrong_chunk_in_the_finished_sound_never_gets_through(self):
        """Each chunk of the finished sound is checked like a take. A wrong one drops its take, and another good take is used."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        dropped = said[0].replace("for your", "your")
        self.assertEqual(self.run_job(chunks={0: [dropped]}), 0, self.log.getvalue())
        self.assertRegex(self.log.getvalue(), r"t00_r1_\d fails in the finished sound: chunk 0: .*words differ in 1 places")
        self.assertEqual(len(self.fake.sent), 3)                            # another good take was used, so nothing new was made
        voice.ROUNDS["short"] = 1                                           # the last round's own rebuilds run out
        self.assertEqual(self.run_job(chunks={0: [dropped] * 3}), 6)
        self.assertIn(f"put together {voice.REBUILDS} times", self.log.getvalue())
        self.assertEqual((len(self.fake.sent), [x for x in self.outputs() if x != "voice.json"]), (3, []))
        self.assertIn({"scene": "s0", "expected": "for", "heard": ""}, [r for r in self.record() if "differences" in r][-1]["differences"])

    def test_a_scene_sound_fault_drops_its_take_too(self):
        """2026-12-25: real Shorts stopped on SCENE_SOUND with paid takes that had passed still untried. The take is dropped
        and the next good one must pass every check itself. 2026-12-26: three more stopped with 3 to 6 of their 12 takes made,
        so the next round makes new ones, as after a pause move, within ROUNDS, TAKES and the job's cap. Beside any other
        problem it still stops at once."""
        real = timing.check
        self.addCleanup(setattr, timing, "check", real)
        left = {"n": 1, "with": []}

        def check(*a):
            if left["n"]:
                left["n"] -= 1
                return [timing.SCENE_SOUND, *left["with"]]
            return real(*a)
        timing.check = check
        self.assertEqual(self.run_job(), 0, self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 3, "nothing new is bought")
        self.assertRegex(self.log.getvalue(), r"t00_r1_\d fails in the finished sound: a scene doesn't start and end with its sound")
        most = voice.TAKES["short"] * voice.ROUNDS["short"]
        left["n"] = 3                                                       # every round 1 take: round 2 is made, and books
        self.addCleanup(setattr, voice, "REBUILDS", voice.REBUILDS)
        voice.REBUILDS = 9
        self.assertEqual(self.run_job(), 0, self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 6, "one more round, and no more")
        voice.REBUILDS = 3
        left["n"], at = 99, len(self.log.getvalue())
        self.assertEqual(self.run_job(), 6)
        self.assertEqual(len(self.fake.sent), most, "never more takes than the caps allow")
        self.assertIn("the finished narration failed: a scene doesn't start and end with its sound", self.log.getvalue()[at:])
        self.assertEqual([x for x in self.outputs() if x != "voice.json"], [])
        left.update({"n": 1, "with": ["the words don't rebuild the script"]})
        self.assertEqual(self.run_job(), 6, "another problem beside it stops at once")
        # it never goes past the caps, whatever the next takes fail on, and whether the rebuilds or the takes run out first
        right = text.chunks(self.SCENES)[0]["text"]
        for most, faults, chunks in ((3, 1, {0: [right] + [self.dropped()] * 98}), (2, 99, None), (9, 99, None)):
            voice.REBUILDS = most
            left.update({"n": faults, "with": []})
            self.assertEqual(self.run_job(chunks=chunks), 6, most)
            self.assertLessEqual(len(self.fake.sent), voice.TAKES["short"] * voice.ROUNDS["short"], most)
        # a narration of more than one take: the check can't say whose sound it was, so it stops at once, as before
        voice.REBUILDS = 3
        left.update({"n": 1, "with": []})
        at = len(self.log.getvalue())
        self.assertEqual(self.run_job(scenes=["We take a day for your plan. " * 6 + "We sleep."] * 4 + ["Now Foundayo helps in 72 weeks."], kind="long"), 6)
        self.assertNotIn("fails in the finished sound", self.log.getvalue()[at:])

    def test_a_spelling_of_the_same_sound_is_the_same_word(self):
        """2026-12-25: 12 takes of a real Short were refused because Whisper wrote "tale" for "tail". Exactly the same
        sound in the voice's own dictionary is the same word. A near sound, or a word that must be exact, never is."""
        for a, b in (("tail", "tale"), ("heal", "heel"), ("cell", "sell"), ("break", "brake"), ("whole", "hole"), ("meet", "meat")):
            self.assertTrue(text.same_sound(a, b), (a, b))
        for a, b in (("pace", "pay"), ("from", "for"), ("gut", "got"), ("reach", "reached"), ("four", "for"), ("two", "to"), ("one", "won"),
                     ("eight", "ate"), ("no", "know"), ("not", "knot"), ("read", "red"), ("pen", "pin"), ("safe", "save"), ("live", "life"), ("b", "be"),
                     ("to", "two"), ("too", "two"), ("for", "four"), ("ate", "eight"), ("won", "one"), ("read", "reed"), ("bolus", "bola"), ("peroneal", "perineal"),
                     ("ileum", "ilium"), ("vein", "vain"), ("weight", "wait"), ("week", "weak"), ("raise", "raze"), ("effective", "affective"), ("crease", "kris")):
            self.assertFalse(text.same_sound(a, b), (a, b))
            self.assertFalse(text.same_sound(b, a), (b, a))
        said = "The long tail keeps it in your vein."
        self.assertEqual((text.places(said, "The long tale keeps it in your vein."), text.compare(said, "The long tale keeps it in your vein.")), ([], ([], 1.0)))
        self.assertEqual(text.as_said(["a", "tail", "here"], ["a", "tale", "tale", "here"]), ["a", "tale", "tale", "here"], "one word for one word only")
        self.assertEqual(text.places(said, "The long tale keep it in your vein."), [(3, ["keeps"], ["keep"])], "every other word stays strict")
        self.assertEqual(text.places(said, "The long tale tail keeps it in your vein.")[0][1:], ([], ["tale"]), "an added word is still one")
        self.assertEqual(text.places("It takes four weeks.", "It takes for weeks."), [(2, ["four"], ["for"])])
        self.assertEqual(voice.ends_problems("We break the tail".split(), "We brake the tale"), [])
        self.assertTrue(voice.ends_problems("We break the tail".split(), "We brake the tell"))

    def test_a_pause_move_drops_its_take_within_the_caps(self):
        """Owner, 2026-12-21: real Shorts stopped on a pause moving a word a little over MOVE_SOUND, which stays. That take
        is dropped and the other good takes are tried; with none left the next round is made, as for a wrong chunk, within
        ROUNDS, TAKES and the job's cap. When those or the rebuilds run out, the job stops as before, with the same reason."""
        self.assertEqual(timing.MOVE_SOUND, 0.15)
        real, real_check = voice.word_times, gemini.Budget.check
        self.addCleanup(setattr, voice, "word_times", real)
        self.addCleanup(setattr, gemini.Budget, "check", real_check)
        self.addCleanup(setattr, voice, "REBUILDS", voice.REBUILDS)
        fails = {"left": 0}

        def word_times(*a):
            if fails["left"]:
                fails["left"] -= 1
                raise timing.TimingProblem(timing.PAUSE_MOVED)
            return real(*a)
        voice.word_times = word_times
        most, cap = voice.TAKES["short"] * voice.ROUNDS["short"], gemini.Budget("short").cap
        self.assertEqual(most, 6)

        def job(**kw):
            at = len(self.log.getvalue())
            code = self.run_job(**kw)
            log = self.log.getvalue()[at:]
            spent = max([float(x) for x in re.findall(r"\$(\d+\.\d+) spent", log)] or [0.0])
            self.assertLessEqual(len(self.fake.sent), most)                  # never more takes than the caps allow
            self.assertLessEqual(spent, cap)
            return code, log, len(self.fake.sent)
        fails["left"] = 1                                                   # one bad build: the next good take books
        code, log, sent = job()
        self.assertEqual((code, sent), (0, 3), log)
        self.assertRegex(log, r"t00_r1_\d fails in the finished sound: a pause moved a word too far")
        voice.REBUILDS = 9
        fails["left"] = 3                                                   # every round 1 take: round 2 is made, and books
        code, log, sent = job()
        self.assertEqual((code, sent), (0, 6), log)
        self.assertIn("round 2", log)
        fails["left"] = 99                                                  # out of rounds: the reason it had before
        code, log, sent = job()
        self.assertEqual((code, sent), (6, 6), log)
        self.assertIn("the finished narration failed: a pause moved a word too far", log)
        self.assertEqual([x for x in self.outputs() if x != "voice.json"], [])
        voice.REBUILDS = 3
        fails["left"] = 99                                                  # each round's rebuilds, then the last one's: the same reason
        code, log, sent = job()
        self.assertEqual((code, sent), (6, 6), log)
        self.assertIn("the finished narration failed: a pause moved a word too far", log)
        self.assertIn("stopping: the finished sound was put together 3 times", log)
        voice.REBUILDS = 9

        def check(budget, worst):                                           # the cap runs out after round 1
            if budget.requests >= 3:
                raise gemini.Stop(4, f"the next request could cost up to ${worst:.4f}. That's over this job's cap")
            return real_check(budget, worst)
        gemini.Budget.check = check
        fails["left"] = 99
        code, log, sent = job()
        self.assertEqual((code, sent), (6, 3), log)
        self.assertIn("the finished narration failed: a pause moved a word too far", log)
        fails["left"] = 0                                                   # without a pause move the cap stops as it did
        code, log, sent = job(chunks={0: [self.dropped()] * 99})
        self.assertEqual((code, sent), (4, 3), log)
        gemini.Budget.check = real_check
        voice.word_times = lambda *a: (_ for _ in ()).throw(timing.TimingProblem("words don't fit between two real pauses"))
        code, log, sent = job()                                             # any other timing problem stops at once, as before
        self.assertEqual((code, sent), (6, 3), log)
        self.assertIn("the finished narration failed: words don't fit between two real pauses", log)
        self.assertNotRegex(log, r"fails in the finished sound: words don't fit")

    def dropped(self):
        """Chunk 0 of SCENES heard with a word dropped: a wrong chunk in the finished sound."""
        return [c["text"] for c in text.chunks(self.SCENES)][0].replace("for your", "your")

    def test_a_wrong_chunk_with_a_pause_move_buys_no_more_than_wrong_chunks_alone(self):
        """A normal wrong chunk in the same round as a pause move: the same paid takes as if every drop were a wrong chunk,
        which is what the job did before the voice fix, and never past the caps."""
        real = voice.word_times
        self.addCleanup(setattr, voice, "word_times", real)
        self.addCleanup(setattr, voice, "REBUILDS", voice.REBUILDS)
        voice.REBUILDS = 9
        for books in (True, False):
            n = 3 if books else 99
            moves = {"left": 0}

            def word_times(*a):
                if moves["left"]:
                    moves["left"] -= 1
                    raise timing.TimingProblem(timing.PAUSE_MOVED)
                return real(*a)
            voice.word_times = real
            alone = self.run_job(chunks={0: [self.dropped()] * n}), len(self.fake.sent)
            voice.word_times = word_times
            moves["left"] = n - 1                                           # the first build: a wrong chunk, then pause moves
            mixed = self.run_job(chunks={0: [self.dropped()]}), len(self.fake.sent)
            self.assertLessEqual(mixed[1], alone[1], (books, alone, mixed))
            self.assertLessEqual(mixed[1], voice.TAKES["short"] * voice.ROUNDS["short"])
            self.assertEqual(mixed[0] == 0, alone[0] == 0, (books, alone, mixed))

    def test_each_round_gets_its_own_rebuilds(self):
        """Owner, 2026-12-21: the finished sound may be put together REBUILDS times in each round, not in the whole job, so a
        good take a later round makes is always tried. The takes, the rounds, the job's cap and every check stay as they were."""
        self.assertEqual(voice.REBUILDS, 3)
        real_check, takes = gemini.Budget.check, dict(voice.TAKES)
        self.addCleanup(setattr, gemini.Budget, "check", real_check)
        self.addCleanup(lambda: (voice.TAKES.clear(), voice.TAKES.update(takes)))
        voice.ROUNDS["short"] = 4
        cap = gemini.Budget("short").cap

        def job(**kw):
            at = len(self.log.getvalue())
            code = self.run_job(**kw)
            log = self.log.getvalue()[at:]
            spent = max([float(x) for x in re.findall(r"\$(\d+\.\d+) spent", log)] or [0.0])
            builds = log.count("fails in the finished sound") + (code == 0)
            self.assertLessEqual(len(self.fake.sent), voice.TAKES["short"] * voice.ROUNDS["short"])
            self.assertLessEqual(spent, cap)
            return code, len(self.fake.sent), builds, spent, log
        code, sent, builds, _, log = job(chunks={0: [self.dropped()] * 6})          # rounds 1 and 2 use all their builds
        self.assertEqual((code, sent, builds), (0, 9, 7), log)                       # and round 3's good take books
        self.assertEqual(log.count("the finished sound was put together 3 times, so the next round makes new takes"), 2)
        self.assertIn("round 3:", log)
        self.assertNotIn("round 4:", log)
        code, sent, builds, spent, log = job(chunks={0: [self.dropped()] * 99})     # the worst case: 4 rounds of 3 builds
        self.assertEqual((code, sent, builds), (6, 12, voice.ROUNDS["short"] * voice.REBUILDS), log)
        self.assertIn("STOP: takes were still wrong after the finished sound was put together 3 times", log)
        _, before, _, paid, _ = job(hears=["some other line here"] * 12)            # the most a job could buy already
        self.assertEqual((sent, spent), (before, paid))
        voice.TAKES["short"], voice.ROUNDS["short"] = 4, 1                          # one round stops at 3 builds,
        code, sent, builds, _, log = job(chunks={0: [self.dropped()] * 99})          # with a good take never tried
        self.assertEqual((code, sent, builds), (6, 4, 3), log)
        self.assertNotIn("next round", log)
        voice.TAKES["short"], voice.ROUNDS["short"] = 3, 4

        def check(budget, worst):                                                    # the cap stops the next send
            if budget.requests >= 6:
                raise gemini.Stop(4, f"the next request could cost up to ${worst:.4f}. That's over this job's cap")
            return real_check(budget, worst)
        gemini.Budget.check = check
        code, sent, builds, _, log = job(chunks={0: [self.dropped()] * 99})
        self.assertEqual((code, sent, builds), (4, 6, 6), log)

    def test_finished_sound_faults(self):
        for name, fake in (("sharpness", None), ("lufs", None), ("true_peak", lambda y: 1.0)):
            real = getattr(sound, name)
            if name == "sharpness":
                calls = iter((.8, 1.0))                                     # the finished sound keeps only 80%
                fake = lambda y: next(calls)
            if name == "lufs":
                fake = lambda y, real=real: real(y) + 2 if sys._getframe(1).f_code.co_name == "finish" else real(y)
            setattr(sound, name, fake)
            try:
                self.assertEqual(self.run_job(), 6, name)
            finally:
                setattr(sound, name, real)
            self.assertEqual(self.outputs(), [])

    def test_a_long_video_is_voiced_in_whole_scenes_that_fit_together(self):
        scene = "We take a day for your plan. " * 6 + "We sleep."
        scenes = [scene] * 4 + ["Now Foundayo helps in 72 weeks."]
        self.assertEqual(self.run_job(scenes=scenes, kind="long"), 0, self.log.getvalue())
        sizes = [len(s.split()) for s in self.fake.sent]
        self.assertEqual(sizes, [sum(len(s.split()) for s in scenes[:3])] * 2 + [len(scenes[3].split()) + len(scenes[4].split())] * 2)
        self.assertTrue(all(120 <= n <= 200 for n in sizes[:2]))
        self.assertEqual(json.loads((self.dir / "work/voice.json").read_text())["cap_usd"], 1.5)
        t = json.loads((self.dir / "t.json").read_text(encoding="utf-8"))
        self.assertEqual([w["w"] for s in t["scenes"] for w in s["words"]], " ".join(scenes).split())
        long = "We take a day for your plan. " * 30
        self.assertEqual(self.run_job(scenes=[long], kind="long"), 2)       # a scene over 200 words can't be one take
        self.assertIn("over 200 words", self.log.getvalue())

    def test_long_takes_that_dont_fit_together_get_a_new_round(self):
        scenes = ["We take a day for your plan. " * 20, "We sleep and we take a day. " * 20]
        made = []

        def make(t):                                                        # the second text's first two takes are 3.7 semitones higher
            made.append(t)
            return spoken(t, hz=155 if t.startswith("We sleep") and made.count(t) <= 2 else HZ)
        self.assertEqual(self.run_job(scenes=scenes, kind="long", makes=make), 0, self.log.getvalue())
        self.assertIn("neighbours that don't fit [(0, 1)]", self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 8)                            # both neighbours get new takes in round 2

    # ---- planted faults: each one must stop the take, or the job

    def test_planted_instructions_read_aloud(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        read_out = "Vocal smile, rapid fire, American. " + " ".join(said)
        answers = [{"say": "Vocal smile, rapid fire, American. " + " ".join(self.SCENES)}] * 6
        self.assertEqual(self.run_job(answers=answers, hears=[read_out] * 6), 3)
        self.assertIn("before the script's first word", self.log.getvalue())

    def test_planted_garbled_opening(self):
        said = " ".join(c["text"] for c in text.chunks(self.SCENES))
        self.assertEqual(self.run_job(hears=[said.replace("We take a day", "Wheat ache a day")] * 6), 3)
        self.assertIn("the first 4 words aren't heard exactly", self.log.getvalue())

    def test_planted_dropped_word(self):
        said = " ".join(c["text"] for c in text.chunks(self.SCENES))
        self.assertEqual(self.run_job(hears=[said.replace("for your plan", "your plan")] * 6), 3)
        self.assertIn("words differ in 1 places", self.log.getvalue())

    def test_planted_added_words_before_or_after(self):
        said = " ".join(c["text"] for c in text.chunks(self.SCENES))
        for heard, why in (("Okay. " + said, "before the script's first word"), (said + " Thanks for listening.", "after the script's last word")):
            self.assertEqual(self.run_job(hears=[heard] * 6), 3, heard)
            self.assertIn(why, self.log.getvalue())

    def test_planted_unapproved_name(self):
        self.assertEqual(self.run_job(scenes=["We take a day for your plan. We sleep.", "Now Saxenda helps in 72 weeks."]), 2)
        self.assertEqual(self.fake.sent, [])
        real = text.APPROVED, text.HEARD, text.NAMES
        self.addCleanup(lambda: [setattr(text, k, v) for k, v in zip(("APPROVED", "HEARD", "NAMES"), real)])
        text.APPROVED, text.HEARD, text.NAMES = [], {}, {}                  # the names file is missing: every name stops
        self.assertEqual(self.run_job(), 2)
        self.assertEqual(self.fake.sent, [])

    def test_planted_over_the_cost_cap(self):
        """With a small cap, round 1 fits, but round 2's first request could go over it, so it's never sent."""
        real = dict(gemini.CAPS)
        self.addCleanup(gemini.CAPS.update, real)
        gemini.CAPS["short"] = 0.016                                        # round 1 at its worst is $0.0153
        near = {"total_input_tokens": 40, "total_output_tokens": 250}      # just under the limit, $0.0045 each
        self.assertEqual(self.run_job(answers=[reply(wav24(spoken(" ".join(self.SCENES))), near)] * 3, hears=["no"] * 3), 4)
        self.assertEqual(len(self.fake.sent), 3)
        self.assertIn("over this job's cap of $0.02", self.log.getvalue())

    def test_planted_reply_that_ignores_its_output_limit(self):
        """M2: Gemini says it used 16,384 output tokens when it was allowed a few hundred. The job stops at once, with an
        alert, because the cap can no longer be trusted."""
        os.environ["TELEGRAM_BOT_TOKEN"], os.environ["TELEGRAM_CHAT_ID"] = "t", "c"
        alerts, real = [], voice.urllib.request.urlopen
        self.addCleanup(setattr, voice.urllib.request, "urlopen", real)
        voice.urllib.request.urlopen = lambda url, data, timeout: alerts.append(data) or io.BytesIO(b"")
        self.fake = None
        code = self.run_job_with(FakeGemini(ignore=True))
        self.assertEqual((code, len(self.used.sent)), (4, 1))
        self.assertIn("16384 output tokens, but it was only allowed up to", self.log.getvalue())
        self.assertEqual(len(alerts), 1)
        self.assertIn(b"cost+cap+can", alerts[0])

    def run_job_with(self, fake):
        """run_job with a fake of the test's own choosing."""
        self.used = fake
        return self.run_job(fake=fake)

    def test_a_take_cut_off_by_its_output_limit_fails_without_whisper(self):
        """The fake honours max_output_tokens, like the real API: very slow speech runs over it, so every take is cut."""
        heard = []
        real = Ears.hear
        self.addCleanup(setattr, Ears, "hear", real)
        Ears.hear = lambda ears, y16: heard.append(1) or real(ears, y16)
        code = self.run_job_with(FakeGemini(make=lambda t: spoken(t, rate=1.0), honour=True))
        self.assertEqual((code, len(self.used.sent)), (3, 6))
        limit = gemini.output_limit(16)                                     # 15 written words, 16 spoken ("72" is two)
        self.assertEqual(self.log.getvalue().count(f"cut off by the output limit ({int(limit * 193 / 200)} of {limit} tokens)"), 6)
        self.assertEqual(heard, [])                                         # Whisper never had to judge them
        self.assertEqual(json.loads(self.used.requests[0].data)["generation_config"]["max_output_tokens"], limit)

    def test_the_cut_off_line_is_95_percent_of_the_limit(self):
        """A normal Short take uses 825 to 900 of its 1,535 tokens. The real API stopped at 193 of 200 (96.5%)."""
        limit = gemini.output_limit(16)
        for used, cut in ((int(.94 * limit), False), (int(.95 * limit) + 1, True), (int(limit * 193 / 200), True), (limit, True)):
            answers = [reply(wav24(spoken(" ".join(self.SCENES))), {"total_input_tokens": 40, "total_output_tokens": used})] * 3
            self.assertEqual(self.run_job(answers=answers, hears=None if not cut else ["unused"] * 6), 0 if not cut else 3, used)
            self.assertEqual("cut off by the output limit" in self.log.getvalue(), cut, used)
            self.log.truncate(0)
            self.log.seek(0)
        self.assertEqual(voice.CUT_SHARE, 0.95)

    def test_a_one_word_scene(self):
        """Two cuts must never share one pause: that would give a chunk no sound, and blame a good take."""
        WORDS.add("why")
        self.assertEqual(self.run_job(scenes=["We take a day for your plan.", "Why?", "Now Foundayo helps in 72 weeks."]), 0, self.log.getvalue())
        t = json.loads((self.dir / "t.json").read_text(encoding="utf-8"))
        self.assertEqual([w["w"] for w in t["scenes"][1]["words"]], ["Why?"])
        self.assertNotIn("fails in the finished sound", self.log.getvalue())

    def test_a_take_inside_its_output_limit_is_judged_as_usual(self):
        self.assertEqual(self.run_job_with(FakeGemini(honour=True)), 0, self.log.getvalue())
        self.assertNotIn("cut off", self.log.getvalue())

    def test_round_1_must_fit_the_cap_before_anything_is_sent(self):
        """S2. Two texts of 122 words, with 2 takes each at their worst ($0.0289 a take), are over a $0.10 cap: nothing is sent,
        though the first takes alone would have fitted."""
        real = dict(gemini.CAPS)
        self.addCleanup(gemini.CAPS.update, real)
        gemini.CAPS["long"] = 0.10
        scene = "We take a day for your plan. " * 17 + "We sleep now."
        self.assertEqual(self.run_job(scenes=[scene] * 2, kind="long"), 4)
        self.assertEqual(self.fake.sent, [])
        self.assertIn("round 1 could cost up to $0.1154", self.log.getvalue())
        self.assertIn("over this job's cap of $0.10. Nothing was sent", self.log.getvalue())

    def test_a_failed_run_never_leaves_an_old_report(self):
        """S5"""
        self.assertEqual(self.run_job(), 0)
        self.assertTrue((self.dir / "work/voice.json").exists())
        self.assertEqual(self.run_job(hears=["some other line here"] * 6), 3)
        self.assertFalse((self.dir / "work/voice.json").exists())
        (self.dir / "work/voice.json").write_text("{}")
        self.assertEqual(self.run_job(extra=["--text-only"]), 0)
        self.assertFalse((self.dir / "work/voice.json").exists())

    def test_an_english_word_as_an_allowed_spelling_stops_before_anything_is_sent(self):
        real = text.HEARD, text.SPELLINGS
        self.addCleanup(lambda: (setattr(text, "HEARD", real[0]), setattr(text, "SPELLINGS", real[1])))
        text.HEARD = {**real[0], "foundayo": [*real[0]["foundayo"], "found"]}
        text.SPELLINGS = {**real[1], "found": "foundayo"}
        WORDS.add("found")
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(self.fake.sent, [])
        self.assertIn("1 of the allowed name spellings are English words", self.log.getvalue())

    def test_the_spoken_pace_is_reported(self):
        self.assertEqual(self.run_job(), 0)
        chosen = json.loads((self.dir / "work/voice.json").read_text())["chosen"][0]
        self.assertGreater(chosen["spoken_wpm"], chosen["wpm"] - 1e-9)      # "72" is spoken as two words


    def test_planted_reply_with_no_audio(self):
        self.assertEqual(self.run_job(answers=[{"outputs": [{"type": "text", "text": "I can't do that."}], "usage": {"total_output_tokens": 5}}]), 5)
        self.assertEqual((len(self.fake.sent), self.outputs()), (1, []))      # it stops; there's never another voice

    def test_planted_key_in_error_text(self):
        os.environ["TELEGRAM_BOT_TOKEN"], os.environ["TELEGRAM_CHAT_ID"] = "t", "c"
        alerts, real = [], voice.urllib.request.urlopen
        self.addCleanup(setattr, voice.urllib.request, "urlopen", real)
        voice.urllib.request.urlopen = lambda url, data, timeout: alerts.append(data) or io.BytesIO(b"")
        bad = http_error(400, json.dumps({"error": {"status": "INVALID_ARGUMENT", "message": f"API key {KEY} not valid"}}).encode())
        self.assertEqual(self.run_job(answers=[bad]), 5)
        for where in (self.log.getvalue(), b"".join(alerts).decode()):
            self.assertNotIn(KEY, urllib.parse.unquote_plus(where))
        self.assertEqual(len(alerts), 1)
        self.assertNotIn(gemini.KEY_NAME, os.environ)                       # taken out before anything else ran

    def test_planted_top_k_in_the_request(self):
        real = gemini.body
        self.addCleanup(setattr, gemini, "body", real)
        gemini.body = lambda t, m=None: {**real(t, m), "generation_config": {**real(t, m)["generation_config"], "top_k": 64}}
        refuse = http_error(400, b'{"error": {"status": "INVALID_ARGUMENT", "message": "Unknown parameter"}}')
        self.assertEqual(self.run_job(answers=[refuse]), 5)
        self.assertEqual(len(self.fake.sent), 1)

    def test_pace_only_changes_outside_the_approved_range_and_by_ten_percent_at_most(self):
        line = "We take a day for your plan."
        us = [unit(line)]
        for rate, want in ((.18, 218.1), (.26, None), (.27, None), (.50, 201.8)):
            y = spoken(line, rate=rate)
            on, off, *_ = sound.edges(y)
            wpm = 60 * 7 / (off + .08 - max(0, on - .05))
            _, _, tempo = voice.build(us, ["x"], {"x": {"on": on, "off": off}}, {"x": y}, REFS)
            expect = 1.0 if want is None else min(1.1, max(0.9, want / wpm))
            self.assertAlmostEqual(tempo, expect, places=6, msg=rate)
        self.assertEqual(voice.TEMPO, (0.90, 1.10))

    def test_timing_fault_stops_the_job(self):
        real, voice.timing.check = voice.timing.check, lambda *a: ["planted"]
        self.addCleanup(setattr, voice.timing, "check", real)
        self.assertEqual(self.run_job(), 6)
        self.assertEqual(self.outputs(), [])

    def test_words_stop_before_anything_is_loaded_or_sent(self):
        self.assertEqual(self.run_job(scenes=["Saxenda helps.", "The blorple fell."]), 2)
        self.assertEqual(self.fake.sent, [])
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
        ears = Ears(chunks={i: [t] for i, t in enumerate(heard or [])}, whole=[whole] if whole else None, said=said)
        real, voice.Ears = voice.Ears, lambda: ears
        clean = {k: os.environ.pop(k) for k in list(os.environ) if k.startswith(("GEMINI", "B2_"))}      # it needs no keys
        try:
            return voice.main(["--hear", str(video), "--script", str(self.dir / "script.json"), "--report", str(self.dir / "heard.json"), *argv])
        finally:
            voice.Ears = real
            os.environ.update(clean)

    def test_hear_passes_a_good_video_and_names_its_hash(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        self.assertEqual(self.hear(video, said), 0, self.log.getvalue())
        self.assertEqual(json.loads((self.dir / "heard.json").read_text()),
                         {"ok": True, "problems": [], "sha256": hashlib.sha256(video.read_bytes()).hexdigest(), "warnings": []})
        self.assertNotIn("sleep", self.log.getvalue())

    def test_hear_catches_one_wrong_word_anywhere(self):
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        for wrong in (said[0].replace("for your", "your"), said[0].replace("sleep", "eat"), said[0] + " Thank you."):
            self.assertEqual(self.hear(video, said, [wrong, said[1]]), 6)
            report = json.loads((self.dir / "heard.json").read_text())
            self.assertFalse(report["ok"])
            self.assertEqual(report["warnings"], [])
            self.assertTrue(any(p.startswith("chunk 0: ") for p in report["problems"]) and not any("chunk 1" in p for p in report["problems"]))
        for wrong in (said[1].replace("seventy two", "seventy"), said[1].replace("weeks", "days")):
            self.assertEqual(self.hear(video, said, [said[0], wrong]), 6)
        # voice team, 2026-12-09: an approved name heard right in the whole video, and differently when one part is heard
        # again, doesn't fail it; heard wrong in the whole video, it still does
        named = said[1].replace("Foundayo", "Foundeo")
        self.assertEqual(self.hear(video, said, [said[0], named]), 0, self.log.getvalue())
        self.assertEqual(self.hear(video, said, [said[0], named], whole=" ".join([said[0], named])), 6)
        self.assertEqual(self.hear(video, said, [said[0], named.replace("weeks", "days")]), 6, "every other word stays strict")
        self.assertEqual(self.hear(video, [said[0], "blorple blorple"]), 6)
        self.assertIn("a whole chunk couldn't be found", (self.dir / "heard.json").read_text())
        self.assertEqual(self.hear(video, said, whole=[said[0], said[1].replace("Foundayo", "Foundeo")]), 6)
        report = json.loads((self.dir / "heard.json").read_text())          # each chunk passes, but the whole-video check doesn't
        self.assertTrue(report["problems"] and all(p.startswith("whole video: ") for p in report["problems"]), report)

    def test_hear_warns_when_the_voice_alone_is_exact(self):
        """2026-12-25: a finished Short stopped on two endings and a sound-alike that only the music caused. When the
        narration alone is heard exactly and is inside the video, such places warn. Everything else still stops."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        mix, _ = sf.read(str(self.dir / "mix.wav"))
        good = self.dir / "voice.wav"
        sf.write(str(good), mix.mean(axis=1), SR, subtype="PCM_24")
        soft = [said[0].replace("take", "takes").replace("plan", "plans"), said[1]]

        def run(mixed, alone=None, narration=good, proof=True, whole=None):
            """`alone`: what the narration's own chunks are heard as. The whole mix is heard as `mixed`, unless `whole`."""
            ears = Ears(chunks={i: [mixed[i], (alone or said)[i]] for i in (0, 1)}, whole=whole or [mixed], said=said)
            real, voice.Ears = voice.Ears, lambda: ears
            try:
                got = voice.main(["--hear", str(video), "--script", str(self.dir / "script.json"), "--report", str(self.dir / "heard.json"), *(["--proof", str(narration)] if proof else [])])
            finally:
                voice.Ears = real
            return got, json.loads((self.dir / "heard.json").read_text())
        self.assertEqual(self.hear(video, said), 0)         # writes script.json
        code, report = run(soft)
        self.assertEqual((code, report["ok"], report["problems"]), (0, True, []), self.log.getvalue())
        self.assertEqual(report["warnings"], ["the voice alone is heard exactly; in the mix 2 word endings or sound-alikes were heard differently"])
        # the words are kept in the piece's private folder, and never in the log
        words = json.loads((self.dir / "heard-words.json").read_text(encoding="utf-8"))
        self.assertEqual(sorted(words), ["alone", "mix"])
        self.assertEqual((words["alone"]["whole"], words["alone"]["parts"]), ([], {}))
        self.assertIn(["take", "takes"], words["mix"]["parts"]["0"])
        self.assertNotIn("takes", self.log.getvalue())
        self.assertEqual(run(soft, proof=False)[0], 6, "no narration, no proof")
        self.assertEqual(sorted(json.loads((self.dir / "heard-words.json").read_text(encoding="utf-8"))), ["mix"], "nothing left from the video before")
        (self.dir / "heard-words.json").unlink()
        (self.dir / "heard-words.json").mkdir()             # it can't be written now
        self.assertEqual(run(soft)[0], 0, "a note that can't be written never stops a passing video")
        (self.dir / "heard-words.json").rmdir()
        self.assertEqual(run(soft, alone=soft)[0], 6, "the voice itself has the ending wrong")
        self.assertEqual(run(soft, alone=[said[0], said[1].replace("weeks", "week")])[0], 6, "a tolerated ending in the voice alone is no proof")
        self.assertEqual(run(soft, whole=[soft, [said[0].replace("take", "takes"), said[1]]])[0], 6, "the whole narration heard differently")
        self.assertEqual(run(soft, whole=[[said[0], said[1].replace("seventy two", "seventy")]])[0], 6, "a number wrong in the whole mix")
        other = self.dir / "other.wav"
        sf.write(str(other), np.roll(mix.mean(axis=1), 9000), SR, subtype="PCM_24")
        self.assertEqual(run(soft, narration=other)[0], 6, "that narration isn't the one inside the video")
        for name, mixed in {
            "a missing word": [soft[0].replace("for your", "your"), said[1]], "an added word": [soft[0] + " Thanks.", said[1]],
            "another word": [soft[0].replace("plans", "pan"), said[1]], "a negative": [soft[0].replace("plans", "never"), said[1]],
            "a how-long ending": [soft[0], said[1].replace("weeks", "week")], "a direction ending": [soft[0], said[1].replace("helps", "helped")],
            "a number": [soft[0], said[1].replace("seventy two", "seventy")], "a medical term": [soft[0].replace("sleep", "eat"), said[1]],
        }.items():
            code, report = run(mixed)
            self.assertEqual((code, report["ok"], report["warnings"]), (6, False, []), name)
        real, voice.SOFT_MOST = voice.SOFT_MOST, 1
        self.addCleanup(setattr, voice, "SOFT_MOST", real)
        self.assertEqual(run(soft)[0], 6, "more places than the most")
        voice.SOFT_MOST = real
        # the rule itself, on the shape of the real stop
        self.assertEqual(text.soft_places("They're cells. Parts reach them.", "Their cells. Parts reached them."), [(0, "theyre", "their"), (3, "reach", "reached")])
        for a, b in (("It raises sugar.", "It raised sugar."), ("Take one dose.", "Take one doses."), ("It is safe.", "It is unsafe."), ("We can go.", "We can't go."),
                     ("We walk.", "We talk."), ("Ask Dana now.", "Ask Danas now."), ("We walk home.", "We walk."), ("It increases.", "It increased."),
                     ("They call Baker now.", "They call Bakers now."), ("It is usual.", "It is unusual.")):
            self.assertIsNone(text.soft_places(a, b), (a, b))

    def test_a_spelled_out_term_misheard_in_the_mix(self):
        """2026-12-28 S11 and S33: "GLP" written "JLP" and "GOP" in the mix, and heard exactly in the voice alone. Whether
        the voice alone is exact is voice_proof()'s own check (above); this is only which mishearings may be asked about."""
        said = "These trials used G L P one medicines."
        for heard in ("These trials used JLP1 medicines.", "These trials used GOP-1 medicines."):
            soft = text.soft_places(said, heard)
            self.assertEqual([(w, len(g)) for _, w, g in soft or []], [("g l p", 3)], heard)
        for heard in ("These trials used GIP-1 medicines.", "These trials used GL-1 medicines.", "These trials used GLP-2 medicines.", "These trials used medicines.",
                      "These trials used other medicines.", "These trials used GLB-1 medicines.", "These trials used JOP-1 medicines.", "These trials never used JLP1 medicines."):
            self.assertIsNone(text.soft_places(said, heard), heard)
        for w in ("gip", "gap", "tip", "glb", "gop1", "glpp", "jop"):
            self.assertFalse(text.glp_misheard(["g", "l", "p"], [w]), w)
        self.assertFalse(text.glp_misheard(["c", "r", "p"], ["cup"]), "only G L P")

    def test_hear_warns_when_the_whole_video_is_exact(self):
        """Owner, 2026-12-25: when the listen to the whole video hears every word, and the checked voice is inside it, a
        short part heard differently on its own warns. Any word wrong in the whole, and today's rules decide."""
        scenes = [*self.SCENES, "We take your plan. We sleep for a day."]
        said = [c["text"] for c in text.chunks(scenes)]
        self.assertGreaterEqual(len(said), 3)
        video = self.video(said)
        script = self.dir / "three.json"
        script.write_text(json.dumps({"id": "t", "kind": "short", "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(scenes)]}))
        mix, _ = sf.read(str(self.dir / "mix.wav"))
        good, other = self.dir / "voice.wav", self.dir / "other.wav"
        sf.write(str(good), mix.mean(axis=1), SR, subtype="PCM_24")
        sf.write(str(other), np.roll(mix.mean(axis=1), 9000), SR, subtype="PCM_24")

        def run(parts, whole=None, proof=good):
            """`parts`: {chunk: what it is heard as}, the same in the mix and alone, so only the whole can settle it."""
            ears = Ears(chunks={i: [t, t] for i, t in parts.items()}, whole=[whole] if whole else None, said=said)
            real, voice.Ears = voice.Ears, lambda: ears
            try:
                got = voice.main(["--hear", str(video), "--script", str(script), "--report", str(self.dir / "heard.json"), *(["--proof", str(proof)] if proof else [])])
            finally:
                voice.Ears = real
            return got, json.loads((self.dir / "heard.json").read_text())
        wrong = {0: said[0].replace("take", "bake").replace("plan", "pan")}
        code, report = run(wrong)
        self.assertEqual((code, report["ok"], report["problems"]), (0, True, []), self.log.getvalue())
        self.assertEqual(report["warnings"], ["every word is heard exactly in the whole video; 1 short parts were heard differently on their own"])
        self.assertEqual(run(wrong, proof=None)[0], 6, "no narration")
        self.assertEqual(run(wrong, proof=other)[0], 6, "another narration")
        self.assertEqual(run({**wrong, 1: said[1].replace("helps", "held")})[0], 6, "half the parts or more")
        for name, whole in {
            "the same words wrong": [wrong[0], *said[1:]], "a number": [said[0], said[1].replace("seventy two", "seventy"), *said[2:]],
            "a name": [said[0], said[1].replace("Foundayo", "Foundeo"), *said[2:]], "an ending": [*said[:2], said[2].replace("plan", "plans"), *said[3:]],
            "a missing word": [said[0].replace("for your", "your"), *said[1:]], "an added word": [said[0].replace("We sleep", "We all sleep"), *said[1:]],
            "a negative": [said[0].replace("We sleep", "We never sleep"), *said[1:]],
        }.items():
            code, report = run(wrong, whole=whole)
            self.assertEqual((code, report["ok"], report["warnings"]), (6, False, []), name)
        real = voice.chunk_problems
        self.addCleanup(setattr, voice, "chunk_problems", real)
        voice.chunk_problems = lambda *a, **k: ({0: ["not found"]}, [])
        self.assertEqual(run({})[0], 6, "a part that wasn't found")

    def test_hear_only_warns_about_one_ordinary_word(self):
        """Owner, 2026-12-25: one everyday word heard as one other word in the finished video is a warning, and the video
        passes. A name, number, unit, negation, turning word, how-long word, a word beside a number, a missing or added
        word, a second difference anywhere, or any whole-video problem still stops it."""
        said = [c["text"] for c in text.chunks(self.SCENES)]
        video = self.video(said)
        one = said[0].replace("plan", "pan")
        self.assertEqual(self.hear(video, said, [one, said[1]]), 0, self.log.getvalue())
        report = json.loads((self.dir / "heard.json").read_text())
        self.assertEqual(report, {"ok": True, "problems": [], "sha256": hashlib.sha256(video.read_bytes()).hexdigest(),
                                  "warnings": ["chunk 0: one ordinary word was heard differently"]})
        self.assertIn("a warning", self.log.getvalue())
        self.assertNotIn("pan", " ".join(report["warnings"]))
        self.assertEqual(self.hear(video, said, [said[0], said[1].replace("Now", "How")]), 0, "the second chunk too")
        self.assertEqual(json.loads((self.dir / "heard.json").read_text())["warnings"], ["chunk 1: one ordinary word was heard differently"])
        stops = {
            "two chunks, one word each": [one, said[1].replace("Now", "How")],
            "a tolerated ending in another chunk": [one, said[1].replace("weeks", "week")],
            "a direction word": [said[0], said[1].replace("helps", "held")],
            "a denying word heard": [said[0].replace("plan", "nothing"), said[1]],
            "the opposite form heard": [said[0].replace("plan", "unplan"), said[1]],
            "a single letter heard": [said[0].replace("plan", "B"), said[1]],
            "a counting word heard": [said[0].replace("plan", "millions"), said[1]],
            "an ordinal heard": [said[0].replace("plan", "fortieth"), said[1]],
            "a body word heard": [said[0].replace("plan", "liver"), said[1]],
            "a trial name heard": [said[0].replace("plan", "step"), said[1]],
            "two words in one chunk": [said[0].replace("take", "bake").replace("plan", "pan"), said[1]],
            "a negation heard": [said[0].replace("plan", "never"), said[1]],
            "a turning word heard": [said[0].replace("plan", "stop"), said[1]],
            "a number heard": [said[0].replace("plan", "seven"), said[1]],
            "a medicine heard": [said[0].replace("plan", "ozempic"), said[1]],
            "a word of a medical term": [said[0].replace("sleep", "eat"), said[1]],
            "a how-long word": [said[0], said[1].replace("weeks", "days")],
            "a how-long word heard": [said[0].replace("plan", "weekly"), said[1]],
            "the word before a number": [said[0], said[1].replace("in seventy", "on seventy")],
            "a missing word": [said[0].replace("for your", "your"), said[1]],
            "an added word": [said[0].replace("We sleep", "We all sleep"), said[1]],
            "one word heard as two": [said[0].replace("plan", "play an"), said[1]],
            "a name and a word": [said[0], said[1].replace("Foundayo", "Foundeo").replace("Now", "How")],
        }
        for name, heard in stops.items():
            self.assertEqual(self.hear(video, said, heard), 6, name)
            report = json.loads((self.dir / "heard.json").read_text())
            self.assertEqual((report["ok"], report["warnings"]), (False, []), name)
        # the whole video heard a number wrong: the one ordinary word in a chunk can't turn that into a warning
        self.assertEqual(self.hear(video, said, [one, said[1]], whole=[said[0], said[1].replace("seventy two", "seventy")]), 6)
        report = json.loads((self.dir / "heard.json").read_text())
        self.assertEqual((report["warnings"], [p for p in report["problems"] if p.startswith("chunk 0: ")][-1:]), ([], ["chunk 0: words differ in 1 places"]))
        # only the two word codes may come with it: any other code on that chunk stops the video, whatever the word rule says
        real = text.one_ordinary_word
        text.one_ordinary_word = lambda *_: ("plan", "never")
        self.addCleanup(setattr, text, "one_ordinary_word", real)
        self.assertEqual(self.hear(video, said, [said[0].replace("plan", "never"), said[1]]), 6)
        self.assertEqual(json.loads((self.dir / "heard.json").read_text())["warnings"], [])
        text.one_ordinary_word = real
        # the whole video's own hearing: the same one word there is still a warning, any other word there stops it
        self.assertEqual(self.hear(video, said, [one, said[1]], whole=[one, said[1]]), 0, self.log.getvalue())
        self.assertEqual(json.loads((self.dir / "heard.json").read_text())["warnings"], ["chunk 0: one ordinary word was heard differently"])
        self.assertEqual(self.hear(video, said, [one, said[1]], whole=[said[0].replace("take", "bake"), said[1]]), 6)
        self.assertEqual(json.loads((self.dir / "heard.json").read_text())["warnings"], [])
        # the same swap at another word of the script, in the whole video's own hearing, is a second difference
        twice = ["We take a day for your plan. We sleep.", "Now Foundayo helps your plan in 72 weeks."]
        (self.dir / "script2.json").write_text(json.dumps({"id": "t", "kind": "short", "scenes": [{"id": f"s{i}", "text": t, "limits": []} for i, t in enumerate(twice)]}))
        twice = [c["text"] for c in text.chunks(twice)]
        clip = self.video(twice, "twice.mp4")
        for whole, code in (([twice[0].replace("plan", "pan"), twice[1]], 0), ([twice[0], twice[1].replace("plan", "pan")], 6), ([twice[0].replace("plan", "pan"), twice[1].replace("plan", "pan")], 6)):
            ears = Ears(chunks={0: [twice[0].replace("plan", "pan")], 1: [twice[1]]}, whole=[whole], said=twice)
            real_ears, voice.Ears = voice.Ears, lambda: ears
            try:
                got = voice.main(["--hear", str(clip), "--script", str(self.dir / "script2.json"), "--report", str(self.dir / "heard.json")])
            finally:
                voice.Ears = real_ears
            self.assertEqual((got, len(json.loads((self.dir / "heard.json").read_text())["warnings"])), (code, 1 if code == 0 else 0), (whole, self.log.getvalue()))
        video = self.video(said)
        # another check's problem beside the one word: the report carries no warning
        mix, _ = sf.read(str(self.dir / "mix.wav"))
        sf.write(str(self.dir / "n.wav"), mix.mean(axis=1)[:-5000], SR, subtype="PCM_24")
        self.assertEqual(self.hear(video, said, [one, said[1]], argv=["--narration", str(self.dir / "n.wav")]), 6)
        report = json.loads((self.dir / "heard.json").read_text())
        self.assertEqual((report["ok"], report["warnings"], any(p.startswith("chunk") for p in report["problems"])), (False, [], False))
        # the rule itself
        self.assertEqual(text.one_ordinary_word("We walk to the shop.", "We walked to the shop."), ("walk", "walked"))
        self.assertEqual(text.other_places("We walk to the shop.", "We walked to the shot.", ("walk", "walked"), 1), [(["shop"], ["shot"])])
        self.assertEqual(text.other_places("We walk. They walk.", "We walked. They walked.", ("walk", "walked"), 1), [(["walk"], ["walked"])], "the pair is allowed once, at its own word")
        self.assertEqual(text.other_places("We walk. They walk.", "We walk. They walked.", ("walk", "walked"), 1), [(["walk"], ["walked"])], "never at another word")
        for a, b in (("It is safe here.", "It is unsafe here."), ("Something changed.", "Nothing changed."), ("You should rest.", "You shan't rest."),
                     ("That is typical.", "That is atypical."), ("It is possible.", "It is impossible."), ("Your L D L went there.", "Your H D L went there."),
                     ("Take vitamin D now.", "Take vitamin B now."), ("It cost millions overall.", "It cost thousands overall."),
                     ("It doubled quickly.", "It tripled quickly."), ("We saw the plan.", "We saw the fortieth."), ("We saw the plan.", "We saw the 40th."),
                     ("Ask Dana about it.", "Ask Diana about it."), ("The SURMOUNT trial ended.", "The amount trial ended."), ("In June it ended.", "In July it ended."),
                     ("Levels rise quickly.", "Levels fall quickly."), ("Your kidney works.", "Your liver works."), ("It started well.", "It stopped well."),
                     ("We met Paris there.", "We met Harris there."), ("Hundreds came.", "Dozens came."), ("Everybody came.", "Nobody came."),
                     ("It was careful work.", "It was careless work."), ("We bought two tables.", "We bought two cables."),
                     ("We bought tables, forty.", "We bought cables, forty."), ("People in their thirties eat late.", "People in their forties eat late."),
                     ("Their twenties went well.", "Their nineties went well."), ("They are overweight here.", "They are underweight here."),
                     ("It was hypertensive then.", "It was hypotensive then."), ("We saw the plan.", "We saw the unsafe."), ("A decade passed.", "A century passed.")):
            self.assertIsNone(text.one_ordinary_word(a, b), (a, b))
        for a, b in (("Do not eat late.", "Do now eat late."), ("Take it with food.", "Take it without food."), ("It lasts two hours.", "It lasts two years."),
                     ("Take two pills.", "Take two bills."), ("Ask about Wegovy today.", "Ask about Wegovia today."), ("We walk to the shop.", "We walk the shop."),
                     ("We walk to the shop.", "He walked to the shop."), ("We walk to the shop.", "He walk to the shot."), ("We walk to the shop.", "We walk to the shop.")):
            self.assertFalse(text.one_ordinary_word(a, b), (a, b))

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
            self.assertEqual(list(report), ["ok", "problems", "sha256", "warnings"])
            self.assertEqual(report["warnings"], [])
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

        def changing(v, script, ears, narration=None):
            v.write_bytes(v.read_bytes() + b"x")
            return real(v, script, ears, narration)
        voice.hear_video = changing
        self.addCleanup(setattr, voice, "hear_video", real)
        self.assertEqual(self.hear(video, said), 6)
        self.assertIn("changed while it was being checked", (self.dir / "heard.json").read_text())

    def test_text_only_and_existing_files(self):
        self.assertEqual(self.run_job(extra=["--text-only"]), 0)
        self.assertEqual(self.fake.sent, [])
        self.assertEqual(json.loads((self.dir / "work/text_report.json").read_text()), {"ok": True, "changes": []})
        real = gemini.read_key
        gemini.read_key = lambda *a: self.fail("the key was read")
        self.assertEqual(self.run_job(extra=["--text-only"]), 0)            # checking the words never needs the key
        gemini.read_key = real
        (self.dir / "n.wav").write_bytes(b"someone else's")
        self.assertEqual(self.run_job(), 1)
        self.assertEqual(((self.dir / "n.wav").read_bytes(), self.fake.sent), (b"someone else's", []))

    def test_errors_never_show_their_text(self):
        def boom(*a):
            raise RuntimeError("We take a day")
        real, voice.units = voice.units, boom
        self.addCleanup(setattr, voice, "units", real)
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


# ------------------------------------------------------------ the smoke test, the workflow and what it may use

class Smoke(Quiet):
    def setUp(self):
        super().setUp()
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = Path(d.name)
        real, env = voice.Ears, dict(os.environ)
        self.addCleanup(lambda: (setattr(voice, "Ears", real), os.environ.clear(), os.environ.update(env)))
        voice.Ears = lambda: Ears()
        os.environ[gemini.KEY_NAME] = KEY
        self.fake = FakeGemini().install(self)
        WORDS.update("on where does lost fat go when you take most of that fats mass leaves as a gas breathe out body is stored fuel here's how".split())

    def test_an_approved_opening_run_like_a_short(self):
        self.assertEqual(voice.main(["--smoke", "--work", str(self.dir)]), 0, self.log.getvalue())
        sent = voice.SMOKE.replace("tirzepatide", "tur-ZEP-uh-tide")
        self.assertEqual(self.fake.sent, [sent] * 3)                        # 3 takes, like a Short, with the owner's respelling
        limit = json.loads(self.fake.requests[0].data)["generation_config"]["max_output_tokens"]
        worst = gemini.worst_case(sent, limit)
        self.assertLess(worst, 0.01)                                        # each request, proven before it's sent
        self.assertLess(worst * voice.TAKES["smoke"] * voice.ROUNDS["smoke"], 0.05)      # every take of both rounds
        self.assertEqual(limit, gemini.output_limit(len(voice.SMOKE.split())))      # the real words, not the respelling's parts
        report = json.loads((self.dir / "voice.json").read_text())
        self.assertEqual((report["requests"], report["cap_usd"]), (3, 0.05))
        for hz, ok in ((172.0, True), (190.0, False)):                     # an approved take's opening was 172 Hz
            self.assertEqual(voice.check_take(unit(voice.SMOKE), spoken(voice.SMOKE, hz=hz, rate=.26), Ears(), voice.load_config("smoke")[0])["ok"], ok, hz)
        self.assertEqual(sorted(p.name for p in self.dir.iterdir()), ["voice.json"])      # no audio is kept
        self.assertIn("SMOKE PASS", self.log.getvalue())
        self.assertNotIn("tirzepatide", self.log.getvalue().lower())
        self.assertTrue(any(n.lower() in voice.SMOKE.lower() for n in text.APPROVED))      # it includes an approved name

    def test_it_fails_like_a_real_job(self):
        self.fake.answers = [{"say": "Read this warmly. " + voice.SMOKE}] * 6
        self.assertEqual(voice.main(["--smoke", "--work", str(self.dir)]), 3)
        self.assertEqual(len(self.fake.sent), 6)                            # 3 takes a round, 2 rounds, like a Short

    def test_one_bad_take_doesnt_fail_it(self):
        """One random miss, as on GitHub on 2026-12-07, is replaced by the other takes, as in a real Short."""
        self.fake.answers = [{"say": "Read this warmly. " + voice.SMOKE}]
        self.assertEqual(voice.main(["--smoke", "--work", str(self.dir)]), 0, self.log.getvalue())
        self.assertEqual(len(self.fake.sent), 3)

    def test_the_smoke_line_is_like_a_script(self):
        """At least 25 words, the approved Short's opening sentences, with only approved names, read safely. No name in
        the words the opening check needs heard exactly: "On tirzepatide" was misheard at the start in 8 of 9 takes. It is
        the line the owner chose the respelled voice on (2026-12-08), with a verb before the name."""
        self.assertEqual(len(voice.SMOKE.split()), 28)
        words = text.chunks([voice.SMOKE])[0]["words"]
        self.assertEqual(words[:9], ["Where", "does", "lost", "fat", "go", "when", "you", "take", "tirzepatide?"])
        self.assertFalse(any(w in text.KNOWN for w in text.norm(" ".join(words[:voice.OPENING + 1]))))
        names = {w for w in text.norm(voice.SMOKE) if w in text.KNOWN}
        self.assertTrue(names and names <= {n.lower() for n in text.APPROVED})
        for argv in (["--smoke"], ["--smoke", "--work", "w", "--script", "s"], ["--smoke", "--work", "w", "--out", "o"]):
            self.assertEqual(voice.main(argv), 1)


class Free(Quiet):
    """The voice uses only the approved paid voice, and free standard GitHub machines. This fails if anything else appears."""
    CODE = sorted(p for p in (REPO / "python").glob("flat_voice*.py") if p.name != "flat_voice_test.py")
    FLOWS = sorted((REPO / ".github/workflows").glob("flat-voice*.yml"))
    PAID = re.compile(r"modal|runpod|replicate|beam\.cloud|banana|lambdalabs|vast\.ai|coreweave|sagemaker|amazonaws|azure|elevenlabs|openai|"
                      r"cartesia|deepgram|assemblyai|fal\.ai|together\.ai|aiplatform|vertex", re.I)
    HOSTS = {"generativelanguage.googleapis.com", "api.telegram.org", "github.com"}
    IMPORTS = {"flat_voice", "flat_voice_gemini", "flat_voice_sound", "flat_voice_text", "flat_voice_timing", "numpy", "scipy", "soundfile",
               "faster_whisper", "huggingface_hub", "misaki"}

    def code_problems(self, src):
        bad = ["a paid service"] if self.PAID.search(src) else []
        bad += [f"host {h}" for h in set(re.findall(r"https?://([A-Za-z0-9.-]+)", src)) - self.HOSTS if not h.startswith("s3.")]
        names = set()
        for n in ast.walk(ast.parse(src)):
            names |= {a.name.split(".")[0] for a in n.names} if isinstance(n, ast.Import) else {n.module.split(".")[0]} if isinstance(n, ast.ImportFrom) else set()
        return bad + [f"import {n}" for n in names - self.IMPORTS if n not in sys.stdlib_module_names]

    def flow_problems(self, y):
        body = "\n".join(line.split("#")[0] for line in y.splitlines())
        bad = ["a paid service"] if self.PAID.search(body) else []
        runs = re.findall(r"runs-on:\s*(.*)", body)
        bad += ["no machine"] if not runs else [f"runs-on {x}" for x in runs if x.strip() != "ubuntu-24.04"]
        bad += [x for x in ("uses:", "container:", "services:", "upload-artifact", "actions/cache", "schedule:", "push:", "pull_request", "workflow_run",
                            "repository_dispatch", "workflow_call", "contents: write", "strategy:", "matrix", "gh release", "continue-on-error") if x in body]
        bad += [f"secret {x}" for x in set(re.findall(r"secrets\.(\w+)|secrets\[", body)) - {gemini.KEY_NAME}]
        return bad + [f"host {h}" for h in set(re.findall(r"https?://([A-Za-z0-9.-]+)", body)) - self.HOSTS]

    def test_the_voice_uses_nothing_else(self):
        self.assertEqual([p.name for p in self.CODE], ["flat_voice.py", "flat_voice_gemini.py", "flat_voice_names_pack.py", "flat_voice_replay.py", "flat_voice_sound.py", "flat_voice_text.py", "flat_voice_timing.py"])
        self.assertEqual([p.name for p in self.FLOWS], ["flat-voice-smoke.yml"])
        self.assertFalse((REPO / "modal_apps").exists())
        for p in self.CODE:
            self.assertEqual(self.code_problems(p.read_text(encoding="utf-8")), [], p.name)
        for p in self.FLOWS:
            self.assertEqual(self.flow_problems(p.read_text(encoding="utf-8")), [], p.name)
        self.assertNotRegex((REPO / "python/flat_voice_lock.txt").read_text(encoding="utf-8"), r"(?im)^(modal|grpclib|synchronicity|google-genai|openai|torch)==")

    def test_planted_faults_are_found(self):
        code = (REPO / "python/flat_voice.py").read_text(encoding="utf-8")
        for bad in ("import modal", "from modal import App", "import runpod", "import openai", "x = 'https://api.replicate.com/v1'", "x = 'https://example.test/x'"):
            self.assertTrue(self.code_problems(code + "\n" + bad + "\n"), bad)
        flow = self.FLOWS[0].read_text(encoding="utf-8")
        for label in ("ubuntu-latest", "ubuntu-24.04-8core", "ubuntu-24.04-arm", "[self-hosted]", "macos-latest", "gpu-t4", "${{ matrix.os }}"):
            self.assertTrue(self.flow_problems(flow.replace("runs-on: ubuntu-24.04", f"runs-on: {label}")), label)
        for bad in ("        uses: actions/cache@v4\n", "          T: ${{ secrets.MODAL_TOKEN_ID }}\n", "        run: pip install modal\n", "    container: x\n"):
            self.assertTrue(self.flow_problems(flow + bad), bad)

    def steps(self):
        y = self.FLOWS[0].read_text(encoding="utf-8")
        head, *rest = re.split(r"(?m)^      - name: ", y)
        return y, head, {s.split("\n", 1)[0]: s for s in rest}

    def test_the_smoke_workflow_is_manual_and_private(self):
        y, head, steps = self.steps()
        self.assertEqual(re.findall(r"^on:\n((?:  .*\n)+)", y, re.M)[0].split(), ["workflow_dispatch:"])
        self.assertIn("\npermissions: {}\n", y)
        self.assertEqual(y.count("permissions"), 1)
        self.assertRegex(head, r"\n  smoke:\n    if: github\.ref == 'refs/heads/main'\n    runs-on: ubuntu-24\.04\n    timeout-minutes: 25\n")
        self.assertNotIn("${{ inputs", y)
        names = list(steps)
        self.assertEqual([n.split()[0] for n in names], ["Fetch", "Tools", "The", "One", "Delete"])
        self.assertEqual([i for i, n in enumerate(names) if "secrets." in steps[n]], [3])      # only the take's own step gets the key
        self.assertIn("--no-deps --require-hashes --only-binary=:all: -r python/flat_voice_lock.txt", steps[names[1]])
        self.assertRegex(steps[names[3]], r'exec "\$RUNNER_TEMP/venv/bin/python" python/flat_voice\.py --smoke --work "\$RUNNER_TEMP/voice"')
        self.assertRegex(steps[names[4]], r"(?m)^        if: always\(\)$")
        self.assertIn('rm -rf -- "${RUNNER_TEMP:?}/voice"', steps[names[4]])
        self.assertLessEqual(sum(int(re.search(r"(?m)^        timeout-minutes: (\d+)$", s)[1]) for s in steps.values()), 25)

    def test_every_package_is_locked(self):
        lock = "\n".join(line for line in (REPO / "python/flat_voice_lock.txt").read_text(encoding="utf-8").splitlines() if not line.startswith("#"))
        found = re.split(r"\n(?=[a-z0-9])", lock.strip())
        self.assertGreater(len(found), 25)
        for p in found:
            self.assertRegex(p, r"^[a-z0-9._-]+==[^ ]+ \\\n\s+--hash=sha256:[0-9a-f]{64}")
        for pin in ("faster-whisper==1.2.1", "ctranslate2==4.8.2", "numpy==1.26.4", "scipy==1.17.1", "soundfile==0.14.0", "misaki==0.9.4", "av==18.1.1"):
            self.assertIn(f"\n{pin} ", "\n" + lock)

    def test_the_config_holds_numbers_only(self):
        d = json.loads(REAL_CONFIG.read_text(encoding="utf-8"))
        self.assertEqual([(r["take"], r["wpm"], r["median_hz"], r["movement_st"]) for r in d["references"]], [("K", 218.1, 133.3, 5.86), ("L", 201.8, 117.6, 5.99)])
        self.assertEqual([(r["wpm"], r["median_hz"], r["movement_st"]) for r in d["smoke_references"]], [(194.6, 152.4, 5.03), (186.8, 129.0, 5.94)])
        self.assertEqual(voice.load_config("smoke")[0], [{"wpm": 194.6, "median_hz": 152.4, "movement_st": 5.03}, {"wpm": 186.8, "median_hz": 129.0, "movement_st": 5.94}])
        self.assertEqual(voice.load_config("short")[0], REFS)
        self.assertIs(d["max_output_tokens"], True)                         # on: a real call on 2026-12-07 showed the API accepts and enforces it
        self.assertEqual(voice.load_config.__wrapped__ if hasattr(voice.load_config, "__wrapped__") else None, None)
        real = voice.CONFIG
        self.addCleanup(setattr, voice, "CONFIG", real)
        for body in ("", "{}", '{"references": [], "max_output_tokens": false}', json.dumps({**d, "max_output_tokens": "yes"}),
                     json.dumps({**d, "references": [{"wpm": 900, "median_hz": 120, "movement_st": 5}]})):
            voice.CONFIG = Path(tempfile.mkdtemp()) / "c.json"
            voice.CONFIG.write_text(body)
            stops(self, 1, voice.load_config)
        self.assertFalse(list((REPO / "python").glob("*.mp3")) or list((REPO / "python").glob("*.wav")))


class Offline(Quiet):
    def test_only_the_first_signal_ends_the_job(self):
        real = {n: signals.getsignal(n) for n in (signals.SIGINT, signals.SIGTERM)}
        self.addCleanup(lambda: [signals.signal(n, h) for n, h in real.items()])
        voice.end_on_signals()
        self.assertIs(signals.getsignal(signals.SIGINT), signals.getsignal(signals.SIGTERM))
        end = signals.getsignal(signals.SIGTERM)
        self.assertNotIn(end, (signals.SIG_DFL, signals.SIG_IGN, signals.default_int_handler))
        self.assertRaises(SystemExit, end)
        end()                                                               # GitHub's second signal can't interrupt the clean-up
        for n in real:
            signals.signal(n, signals.SIG_IGN)
        voice.main(["--script", "x", "--work", tempfile.mkdtemp()])
        self.assertNotEqual(signals.getsignal(signals.SIGTERM), signals.SIG_IGN)

    def test_the_key_only_goes_to_the_voice_step(self):
        """N4. --hear, --text-only and --whisper refuse to run if the key is in their environment. Only the smoke
        workflow's voice step is ever given it."""
        env = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(env)))
        os.environ[gemini.KEY_NAME] = KEY
        for argv in (["--hear", "v.mp4", "--script", "s.json", "--report", "r.json"], ["--script", "s.json", "--work", "w", "--text-only"], ["--whisper"]):
            self.assertEqual(voice.main(argv), 1, argv)
        self.assertEqual(self.log.getvalue().count("must only be given to the step that makes the voice"), 3)
        for flow in (REPO / ".github/workflows").glob("*.yml"):
            y = flow.read_text(encoding="utf-8")
            for step in re.split(r"(?m)^      - name: ", y)[1:]:
                if "GEMINI_TTS_API_KEY" in step:
                    self.assertNotRegex(step, r"--hear|--text-only|--whisper", flow.name)
                    # flat.yml's and flat-hero.yml's voice steps run the producer's "run voice", which starts flat_voice.py --script with this
                    # key and nothing else (VOICE_KEYS in src/flat/tools.ts, tested in scripts/flat-make-selftest.ts)
                    self.assertRegex(step, r"(?m)flat_voice\.py --smoke|flat_voice\.py --script|src/(?:flat|hero)/cli\.ts run voice$|flat_voice_names_pack\.py --work", flow.name)

    def private_record(self, scenes):
        """A word record in a temporary folder, for chunks [(chunk number, scene id, text)], put back as it was afterwards."""
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        keep = (voice.WORD_FILE, list(voice.WORD_DIFFS), dict(voice.CHUNK_SCENE), dict(voice.CHUNK_WORDS), dict(voice.HOOK))
        def back():
            voice.WORD_FILE = keep[0]
            for now, was in zip((voice.WORD_DIFFS, voice.CHUNK_SCENE, voice.CHUNK_WORDS, voice.HOOK), keep[1:]):
                now.clear()
                now.update(was) if isinstance(now, dict) else now.extend(was)
        self.addCleanup(back)
        voice.WORD_DIFFS.clear(), voice.CHUNK_SCENE.clear(), voice.CHUNK_WORDS.clear()
        voice.HOOK["words"] = 0
        voice.WORD_FILE = Path(temp.name) / "word_diffs.json"
        for n, scene, said in scenes:
            voice.CHUNK_SCENE[n], voice.CHUNK_WORDS[n] = scene, len(text.norm(said))
        return lambda: json.loads(voice.WORD_FILE.read_text(encoding="utf-8"))

    def test_word_differences_are_recorded_privately(self):
        """Second real run (2026-12-09): a stop for no good takes named no words. Each counted difference is now written to
        the work folder's word_diffs.json (expected and heard words and the scene each is in), never to the log. Since the
        third run (2026-12-10) a take of the whole script names the one scene, not every scene in the take."""
        first, second = text.speak("You take the pills with food every day."), text.speak("Ask your prescriber.")
        self.assertEqual(text.differences(first, "You take the pens with food every day."), [("pills", "pens")])
        self.assertEqual(text.differences(first, first), [])
        record = self.private_record([(0, "s3", first), (1, "s4", second)])
        before = self.log.getvalue()
        bad, _ = voice.word_problems({"n": 0, "chunks": [0, 1], "text": f"{first} {second}", "said": []}, f"{first} Ask your doctor.")
        self.assertIn("words differ in 1 places", bad)
        self.assertEqual(record(), [{"scenes": ["s3", "s4"], "differences": [{"scene": "s4", "expected": "prescriber", "heard": "doctor"}]}])
        self.assertEqual(self.log.getvalue(), before, "no words in the log")

    def test_one_word_with_another_ending_is_tolerated(self):
        """Voice team, 2026-12-10, after the third real run stopped on "eaten" heard as "eating" in every take: one word heard
        with another common ending passes, and is recorded as tolerated, when every other word matches exactly."""
        hook, line = text.speak("You take the pills with food."), text.speak("Eating food after a dose helps.")
        heard = "You take the pills with food. Eaten food after a dose helps."
        record = self.private_record([(0, "s1", hook), (1, "s2", line)])
        voice.HOOK["words"] = len(text.norm(hook))
        bad, _ = voice.word_problems({"n": 0, "chunks": [0, 1], "text": f"{hook} {line}", "said": []}, heard)
        self.assertEqual(bad, [])
        self.assertEqual(record(), [{"scenes": ["s1", "s2"], "tolerated": [{"scene": "s2", "expected": "eating", "heard": "eaten"}]}])
        self.assertEqual(text.tolerated("Scientists developed new medicines.", "Scientists develop new medicines."), ("developed", "develop"))

    def test_a_name_heard_again_differently_is_not_a_fault(self):
        """Voice team, 2026-12-09 (real run 5): a take whose whole check heard every approved name right failed when one
        chunk of the same audio was heard again and Whisper wrote the name differently. With names_heard, an approved name
        doesn't count in that second hearing, and it's recorded under "names_reheard"; every other word stays strict."""
        line = text.speak("Now Foundayo helps in 72 weeks.")
        record = self.private_record([(0, "s1", line)])
        bad, _ = voice.word_problems({"n": 0, "text": line, "said": []}, "Now Foundeo helps in seventy two weeks.")
        self.assertTrue(any(b.startswith("medicine name") for b in bad) and "words differ in 1 places" in bad, bad)
        bad, _ = voice.word_problems({"n": 0, "text": line, "said": []}, "Now Foundeo helps in seventy two weeks.", names_heard=True)
        self.assertEqual(bad, [])
        self.assertEqual(record()[-1], {"scenes": ["s1"], "names_reheard": [{"scene": "s1", "expected": "foundayo", "heard": "foundeo"}]})
        bad, _ = voice.word_problems({"n": 0, "text": line, "said": []}, "Now Foundeo helps in seventy weeks.", names_heard=True)
        self.assertTrue(any(b.startswith("number or unit") for b in bad) and "words differ in 1 places" in bad, bad)
        bad, _ = voice.word_problems({"n": 0, "text": line, "said": []}, "Now Foundeo helped in seventy two weeks.", names_heard=True)
        self.assertIn("words differ in 1 places", bad, "a name next to another difference stays strict, and nothing is tolerated")

    def test_a_tolerated_ending_has_hard_limits(self):
        """Never two in one take, never a whole-word swap, and never a name, a negation, a number or the hook."""
        hook, line = text.speak("You take the pills with food."), text.speak("Eating food after a dose helps.")
        self.private_record([(0, "s1", hook), (1, "s2", line)])
        voice.HOOK["words"] = len(text.norm(hook))
        unit = {"n": 0, "chunks": [0, 1], "text": f"{hook} {line}", "said": []}
        bad, _ = voice.word_problems(unit, "You takes the pills with food. Eaten food after a dose helps.")
        self.assertIn("words differ in 2 places", bad)                                              # two such differences
        bad, _ = voice.word_problems(unit, "You takes the pills with food. Eating food after a dose helps.")
        self.assertIn("words differ in 1 places", bad)                                              # in the hook's first sentence
        self.assertEqual(text.tolerated(hook, "You takes the pills with food.", protect=0), ("take", "takes"))
        self.assertIsNone(text.tolerated(hook, "You takes the pills with food.", protect=len(text.norm(hook))))
        self.assertIsNone(text.tolerated("You take the pills.", "You take the pens."))              # a whole-word swap
        self.assertIsNone(text.tolerated("Ask about Wegovy today.", "Ask about Wegovys today."))     # a medicine name
        self.assertIsNone(text.tolerated("Ask about Foundayo today.", "Ask about Foundayos today."))  # an approved name
        self.assertIsNone(text.tolerated("Do not eat late.", "Do no eat late."))                    # a negation
        self.assertIsNone(text.tolerated("Take two pills.", "Take twos pills."))                    # a number
        self.assertIsNone(text.tolerated("Your blood sugar increased.", "Your blood sugar increases."))  # a turning word stays exact
        self.assertIsNone(text.tolerated("Eaten food helps a lot.", "Eating food help a lot."))      # two, anywhere

    def test_a_soft_end_is_not_cut_off(self):
        """Voice team, 2026-12-11, from run 7's saved takes: three complete takes were flagged "cut off" (last 30 ms at -29,
        -29 and -26 dB) while their final 20 ms were -44.7, -52.3 and -40.3 dB under the peak. Those pass now; a take still loud
        at its very end fails, and only a quiet last 30 ms skips the check."""
        def take(final_db):
            return np.concatenate([np.ones(10), np.full(int(.5 * SR), .1), np.full(int(.02 * SR), 10 ** (final_db / 20))])
        for tail, final in ((-29.0, -44.7), (-29.2, -52.3), (-25.9, -40.3)):
            self.assertAlmostEqual(sound.final_level(take(final)), final, 3)
            self.assertFalse(voice.cut_off(take(final), tail), (tail, final))
        self.assertTrue(voice.cut_off(take(-39.0), -25.9))
        self.assertTrue(voice.cut_off(take(-20.0), -12.0))
        self.assertFalse(voice.cut_off(take(-20.0), -31.0))
        self.assertEqual((voice.END_DB, voice.FADE), (-40.0, 0.03))

    def test_every_chosen_take_fades_out(self):
        """Voice team, 2026-12-11: finishing fades the last 30 ms of every chosen take, on top of its own 20 ms edge."""
        y = np.full(SR, .5)
        out, raw, _ = voice.build([unit("We take a day for your plan.")], ["x"], {"x": {"on": 0.0, "off": 1.0}}, {"x": y}, REFS)
        end = len(raw) - int(.2 * SR)                                       # the take, then 0.2 s of quiet
        self.assertAlmostEqual(raw[end - int(.025 * SR)], .5 * (1 - 240 / 1439), 3)       # inside the 30 ms, outside the 20 ms
        self.assertAlmostEqual(raw[end - int(.04 * SR)], .5, 6)            # untouched before it
        self.assertEqual(raw[end - 1], 0.0)
        self.assertEqual(float(y[-1]), .5)                                  # the take itself is never changed

    def test_the_narration_has_nothing_added(self):
        """N1. Fix A only: no room tone. The quiet before the speech stays almost silent."""
        self.assertNotIn("default_rng", inspect.getsource(voice.build))
        y = spoken("We take a day for your plan.")
        on, off, *_ = sound.edges(y)
        out, _, _ = voice.build([unit("We take a day for your plan.")], ["x"], {"x": {"on": on, "off": off}}, {"x": y}, REFS)
        self.assertLess(np.abs(out[:int(.03 * SR)]).max(), 10 ** (-90 / 20))

    def test_nothing_in_these_tests_can_use_the_network(self):
        for go in (lambda: socket.create_connection(("127.0.0.1", 9), 1), lambda: socket.getaddrinfo("example.test", 443),
                   lambda: urllib.request.urlopen("https://example.test", timeout=1), lambda: gemini._send(None),
                   lambda: socket.socket().connect(("127.0.0.1", 9))):
            with self.assertRaises(NetworkUsed):
                go()


class NamesPack(Quiet):
    def test_the_name_listen_pack(self):
        """Voice team, 2026-12-09 and 2026-12-10: every approved name, alone and in a typical sentence, as written and with its
        voice-only respelling where it has one, for the owner's blind listen. Its worst case is checked against its cap
        before anything is sent; it keeps only WAVs and heard.json."""
        import flat_voice_names_pack as pack
        self.assertEqual({name for name, *_ in pack.PACK}, set(text.APPROVED))
        self.assertIn(("semaglutide", "This one is called sem-uh-GLOO-tide.", "alone-respelled", 2), pack.PACK)
        self.assertIn(("glucagon", "Some people ask their doctor about glucagon this week.", "sentence", 2), pack.PACK)
        fake = FakeGemini(honour=True).install(self)
        budget = gemini.Budget("smoke")
        budget.cap = pack.NAMES_CAP
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name)

        class Ear:
            def hear(self, y16):
                return " This one is called something.", []
        rows = pack.make_pack(folder, gemini.Voice(KEY, budget), Ear())
        self.assertEqual(len(rows), sum(n for *_, n in pack.PACK))
        self.assertEqual(sorted(fake.sent), sorted(line for _, line, _, n in pack.PACK for _ in range(n)))
        self.assertEqual(sorted(p.name for p in folder.iterdir()), sorted([r["file"] for r in rows] + ["heard.json"]))
        self.assertTrue(all(re.fullmatch(r"[a-z]+-(alone|sentence)(-respelled)?-[12].wav", r["file"]) for r in rows))
        self.assertEqual(json.loads((folder / "heard.json").read_text(encoding="utf-8")), rows)
        self.assertTrue(pack.worst_total() <= pack.NAMES_CAP and budget.spent <= pack.NAMES_CAP)
        self.assertNotIn(KEY, self.log.getvalue())

    def test_the_owners_picks_from_the_names_pack(self):
        """2026-12-10, the owner's blind listen: Wegovy's spellings of approved takes count, glucagon is approved, and
        semaglutide is respelled in the text sent to the voice only."""
        self.assertTrue({"wagovi", "wigovie", "wegovie"} <= set(text.HEARD["wegovy"]))
        self.assertIn("glucagon", text.APPROVED)
        self.assertEqual(text.check_spellings(), [])
        self.assertEqual(voice.respellings()["semaglutide"], "sem-uh-GLOO-tide")
        self.assertEqual(text.changes("Ask about Wegovy now.", "Ask about Wagovi now."), 0)
        self.assertEqual(text.changes("Ask about Wegovy now.", "Ask about Wigovi now."), 0)          # voice team, 2026-12-11, run 7
        for heard in ("Wigobi", "Wagobe", "McGovie"):       # 2026-12-11, the owner's listen to run 7: "All three right"
            self.assertEqual(text.changes("Ask about Wegovy now.", f"Ask about {heard} now."), 0, heard)
            self.assertEqual(text.compare("Ask about Wegovy now.", f"Ask about {heard} now.")[0], [], heard)
            self.assertIn(heard.lower(), text.HEARD["wegovy"])
        for heard in ("Wigobia", "Wagobi", "McGovern"):                     # each spelling is a whole word, and nothing near it counts
            self.assertIn("medicine name 1/0", text.compare("Ask about Wegovy now.", f"Ask about {heard} now.")[0], heard)
        self.assertEqual(text.changes("Ask about glucagon now.", "Ask about glucagon now."), 0)


if __name__ == "__main__":
    unittest.main()
