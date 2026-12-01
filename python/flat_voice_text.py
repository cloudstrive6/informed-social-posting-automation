"""Flat space voice: the words. Fixed code decides how every word, number, unit and name is read, and compares what
Whisper heard with the script. Anything it doesn't know how to read stops the job before any paid call.

  read_scene(text)   [(script word, what the voice reads for it), ...]; captions always use the script word
  chunks(scenes)     whole sentences, at most 34 words a chunk, never across scenes (one longer sentence is its own chunk)
  voice_text(text)   the only place where an approved spelling replaces a medicine name
  compare(want, got) short problem codes, never the words themselves
"""
import difflib
import importlib.util
import json
import os
import re
from functools import lru_cache
from pathlib import Path

MAX_WORDS, HARD_MAX = 34, 60        # HARD_MAX is also the Modal app's limit for one call
ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()
ORDINAL = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}
NEG = set("not no never without dont doesnt didnt isnt arent wasnt werent cant cannot wont shouldnt hasnt havent nor none".split())
# words that turn a medical sentence around; they're counted exactly, like numbers
TURN = set("more less higher lower above below before after increase increases increased decrease decreases decreased "
           "start stop starting stopping always only unless except".split())
MONTHS = set("january february march april may june july august september october november december".split())
YEAR_BEFORE = {"a", "in", "since", "by", "until", "of", "from", "during", "late", "early", "mid"} | MONTHS
COUNTED = set("adults people patients participants women men children calories steps trials studies cases deaths reports "
              "units grams pounds kilograms days hours minutes weeks months years dollars".split())
CALL = {"call", "dial", "ring", "phone", "text"}
UNITS = {"mg": "milligram", "mcg": "microgram", "g": "gram", "kg": "kilogram", "mL": "milliliter", "ml": "milliliter", "lb": "pound",
         "lbs": "pound", "kcal": "kilocalorie", "cm": "centimeter", "mg/dL": "milligram per deciliter", "mmol/L": "millimole per liter",
         "mg/kg": "milligram per kilogram"}
BEFORE_NOUN = set("dose doses pen pens tablet tablets pill pills injection injections vial vials strength group".split())
LETTERS = set("GLP FDA BMI CDC NHS EMA ER GIP MASLD NAION MTC UK US EU NIH MRI DXA CRP LDL HDL GP MHRA TGA ICU DNA CT".split())
SPECIAL = {"GLP-1": "G L P one", "GLP-1s": "G L P ones", "SGLT2": "S G L T two", "A1C": "A one C", "A1c": "A one C",
           "HbA1c": "H B A one C", "COVID-19": "COVID nineteen"}
TRIALS = set("SURMOUNT SURPASS STEP SUSTAIN SELECT FLOW ATTAIN ACHIEVE TRIUMPH REDEFINE".split())   # trial names that are English words
PREFIXES = {"non", "anti", "pre", "post", "multi", "co", "re", "semi", "ultra", "ups", "ins"}   # parts of hyphenated words
OK_WORDS = {"dana"}                  # outside the word list, but the prototype's takes said it correctly
# Whisper's usual spellings of the approved medicine names. Each one must still sound like the name.
NAMES = {"tirzepatide": r"t[eiu]rzep[aeou]tide", "semaglutide": r"sem+[aeiou]gl[u]+tide", "ozempic": r"o+zempi[ck]+",
         "wegovy": r"w[ei]+g[oa]v(?:y|ie|ey)", "mounjaro": r"m(?:ou|oa|o|a)njar+o", "zepbound": r"ze[pt]+bound",
         "foundayo": r"foundd?(?:ayo|ao|eyo)", "orforglipron": r"or(?:for|pha|fa|tho)gl[iy]p+ron", "rybelsus": r"r[iy]e?bel+s[uiy]s",
         "retatrutide": r"r[ei]t+at?r(?:u|oo|ue)+tide"}
# The spellings the owner approved by ear (2026-12-01). Semaglutide needs no change. Never add one without that approval.
SAY = {"tirzepatide": "tur-zeppa-tide", "zepbound": "Zep-bound", "mounjaro": "Mown-jar-oh", "foundayo": "Fown-day-oh", "wegovy": "We-govy",
       "ozempic": "O-zempic", "orforglipron": "or-for-glip-ron", "rybelsus": "Rye-bell-sus", "retatrutide": "retta-troo-tide"}
# Other medicines always stop the job, even those in the English word list: a normal spelling was said wrongly for most of the
# approved names, and Whisper still accepted some of them, so only an approval by ear counts.
OTHER_MEDICINES = set("phentermine topiramate naltrexone bupropion orlistat metamfetamine insulin-glargine acetaminophen paracetamol "
                      "ibuprofen naproxen aspirin warfarin prednisone levothyroxine digoxin cagrisema amycretin xenical alli adipex contrave "
                      "qsymia saxenda victoza trulicity byetta bydureon januvia jardiance farxiga tylenol advil motrin aleve prozac zoloft "
                      "wellbutrin ritalin adderall viagra cialis valium xanax coumadin lasix zocor zantac".split())
STEMS = re.compile(r"(?:tide|glipron|gliptin|gliflozin|formin|glitazone|statin|sartan|pril|prazole|[^n]azole|mab|tinib|cillin|mycin|"
                   r"oxetine|triptan|dipine|olol|oxacin|rtin)s?$")
NOT_MEDICINES = {"peptide", "peptides", "polypeptide", "nucleotide", "nucleotides", "tide", "tides", "riptide", "eventide", "april",
                 "statin", "statins", "martin", "curtin"}


class TextProblem(ValueError):
    """Text the voice may not read. `items` is a list of (kind, word) for the private problems file."""
    def __init__(self, items):
        super().__init__(f"{len(items)} words or numbers can't be read safely")
        self.items = items


def number(n):
    n = int(n)
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        return ONES[n // 100] + " hundred" + ("" if n % 100 == 0 else " " + number(n % 100))
    if n < 1_000_000:
        return number(n // 1000) + " thousand" + ("" if n % 1000 == 0 else " " + number(n % 1000))
    raise ValueError("number too big")


def year(n):
    if 2000 <= n < 2010:
        return number(n)
    return number(n // 100) + (" hundred" if n % 100 == 0 else " oh " + ONES[n % 100] if n % 100 < 10 else " " + number(n % 100))


def ordinal(n):
    *a, b = number(n).split()
    return " ".join(a + [ORDINAL.get(b) or (b[:-1] + "ieth" if b.endswith("y") else b + "th")])


NUM = r"\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?"
UNIT = "|".join(sorted(map(re.escape, UNITS), key=len, reverse=True))
QUANTITY = re.compile(rf"(\$?)({NUM})(%?)(?:-({NUM}))?(?:(%)|-?({UNIT})|-([a-z]+(?:-[a-z]+)*))?")


def amount(s, prev, nxt, strict):
    """One number. A bare four-digit number that could be a year or an amount is only read when its neighbours settle it."""
    if re.match(r"0\d", s):
        raise ValueError("leading zero")
    if "." in s:
        a, b = s.split(".")
        return number(a) + " point " + " ".join(ONES[int(c)] for c in b)
    n = int(s.replace(",", ""))
    if "," not in s and len(s) == 3 and (s in ("911", "988") or prev in CALL or (strict and s in ("111", "112", "999"))):
        if strict and s in ("111", "112", "999") and prev not in CALL:
            raise ValueError("an emergency number or an amount")
        return " ".join(ONES[int(c)] for c in s)
    if "," not in s and 1900 <= n < 2100 and n != 2000:
        is_year = (prev in YEAR_BEFORE or prev.isdigit()) and nxt not in COUNTED
        if not strict or is_year:
            return year(n)
        if nxt in UNITS:
            return number(n)
        raise ValueError("a year or an amount")
    if prev in MONTHS and 1 <= n <= 31 and "," not in s:
        return ordinal(n)
    return number(n)


def unit(u, value, nxt):
    one = UNITS[u]
    if value == "1" or nxt in BEFORE_NOUN:
        return one
    head, *rest = one.split(" ", 1)
    return " ".join([head + "s"] + rest)


def quantity(core, prev, nxt, strict):
    m = re.fullmatch(r"(\d{1,2})(st|nd|rd|th)", core)
    if m:
        n = int(m[1])
        good = "th" if 10 < n < 14 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
        if n == 0 or m[2] != good:
            raise ValueError("ordinal")
        return ordinal(n)
    m = QUANTITY.fullmatch(core)
    if not m:
        raise ValueError("number format")
    dollar, a, pa, b, pb, u, word = m.groups()
    if (dollar and (b or pa or pb or u or word or "." in a)) or (pa and b and not pb) or (pa and (u or word)):
        raise ValueError("number format")
    after = u or ("units" if word else nxt)                       # "a 1950-calorie diet" is never a year
    out = amount(a, prev, after, strict) + (" percent" if pa else "")
    if b:
        if float(a.replace(",", "")) >= float(b.replace(",", "")):
            raise ValueError("a range must go up")
        out += " to " + amount(b, prev, after, strict)
    if dollar:
        out += " dollar" if a == "1" else " dollars"
    if pb:
        out += " percent"
    if u:
        out += " " + (UNITS[u] if f"-{u}" in core else unit(u, b or a, nxt))
    return out + (f"-{word}" if word else "")


@lru_cache
def word_list():
    """The English word list that comes with the repo's Kokoro voice (misaki). No list, no voice."""
    d = os.environ.get("FLAT_VOICE_WORDS")
    if not d:
        spec = importlib.util.find_spec("misaki")
        if not spec or not spec.submodule_search_locations:
            raise RuntimeError("the misaki word list isn't installed (it comes with kokoro in python/requirements.txt)")
        d = Path(list(spec.submodule_search_locations)[0]) / "data"
    words = set()
    for f in ("us_gold.json", "us_silver.json"):
        words |= set(json.loads((Path(d) / f).read_text(encoding="utf-8")))
    if len(words) < 100_000:
        raise RuntimeError("the misaki word list is incomplete")
    return words


@lru_cache
def curated():
    """Ordinary medical terms from the repo's pronunciation list. They only decide which terms must be heard exactly.
    Their respellings never reach the voice."""
    terms = json.loads((Path(__file__).resolve().parent.parent / "config" / "pronunciations.json").read_text(encoding="utf-8"))["terms"]
    return {k.lower() for k in terms if re.fullmatch(r"[A-Za-z ]+", k) and not k.isupper() and not medicine(k.lower())}


def medicine(w):
    return w in NAMES or w in OTHER_MEDICINES or (bool(STEMS.search(w)) and w not in NOT_MEDICINES)


def known(w):
    words, low = word_list(), w.lower()
    if low in NAMES or low in OK_WORDS or low in PREFIXES or low in curated() or w in words or low in words or low.capitalize() in words:
        return True
    ends = (("s", ""), ("es", ""), ("ies", "y"), ("ed", ""), ("ed", "e"), ("ing", ""), ("ing", "e"), ("ly", ""))
    stems = [low[:-len(a)] + b for a, b in ends if low.endswith(a) and len(low) > len(a) + 1]
    return any(x in words or (len(x) > 3 and x[-1] == x[-2] and x[:-1] in words) for x in stems)


def word(core, strict):
    """A word, hyphenated word or abbreviation. Raises ValueError (its message is the kind of problem) when it isn't known."""
    base, s = (core[:-2], "'s") if core.endswith("'s") else (core, "")
    if base in SPECIAL:
        return SPECIAL[base] + s
    if base in LETTERS:
        return " ".join(base) + s
    if base in TRIALS:
        return base.capitalize() + s
    m = re.fullmatch(r"([A-Z]+)-(\d{1,2})", base)
    if m and m[1] in TRIALS:
        return f"{m[1].capitalize()} {number(m[2])}{s}"
    m = re.fullmatch(r"(.+)-([a-z]+)", core)
    if m and (m[1] in SPECIAL or m[1] in LETTERS):           # FDA-approved, GLP-1-based
        return f"{word(m[1], strict)} {word(m[2], strict)}"
    if not strict:
        return re.sub(r"\d+", lambda m: f" {number(m[0])} " if len(m[0]) < 7 else " ", core)
    if not re.fullmatch(r"[A-Za-z]+(?:['-][A-Za-z]+)*'?", core):
        raise ValueError("symbol or format")
    for part in core.split("-"):
        p = re.sub(r"'s?$", "", part)
        if medicine(p.lower()):
            if p.lower() not in NAMES:
                raise ValueError("medicine name not approved")
        elif len(p) > 1 and p.isupper():
            raise ValueError("abbreviation")
        elif not re.fullmatch(r"[A-Z]?[a-z]*(?:'[a-z]+)?", p) or not known(p):
            raise ValueError("unknown word or name")
    return core


def tokens(text):
    """(script word, opening marks, the word itself, closing marks) for each word."""
    out = []
    for w in text.split():
        t = w.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"').replace("\u2026", "...")
        out.append((w, *re.fullmatch(r"([\"'(]*)(.*?)([\"').,;:?!]*)", t).groups()))
    return out


def read(text, strict=True):
    """[(script word, reading)]. Strict for the script; for Whisper's words it does its best and never stops."""
    toks, out, bad = tokens(text), [], []
    for i, (w, lead, core, trail) in enumerate(toks):
        prev = toks[i - 1][2] if i else ""
        prev = prev if prev in UNITS or re.fullmatch(NUM, prev) else prev.lower()
        before = toks[i - 2][2].lower() if i > 1 else ""
        day = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)?", prev)                        # only "March 3, 2026" makes 2026 a year
        if day:
            prev = day[1] if before in MONTHS and 1 <= int(day[1]) <= 31 else "#"
        nxt = toks[i + 1][2] if i + 1 < len(toks) and not trail else ""
        nxt = nxt if nxt in UNITS else nxt.lower()
        try:
            if not core:
                raise ValueError("punctuation on its own")
            if core in ("vs", "versus"):
                r, trail = "versus", trail.lstrip(".") if core == "vs" else trail
            elif core in UNITS and (re.fullmatch(NUM, prev) or prev == "#" or re.search(r"\d$", toks[i - 1][2] if i else "")) and core != prev:
                r = unit(core, re.split("-", toks[i - 1][2])[-1], nxt)
            elif re.match(r"\$?\d", core) and core not in SPECIAL:
                r = quantity(core, prev, nxt, strict)
            else:
                if strict and trail.startswith(".") and core.lower() in {"dr", "mr", "mrs", "ms", "approx", "etc", "oct", "jan", "feb"}:
                    raise ValueError("shortened word")
                r = word(core, strict)
            out.append((w, lead + r + trail))
        except ValueError as e:
            if strict:
                bad.append((str(e), w))
            else:
                out.append((w, word(core, False)))
    if bad:
        raise TextProblem(bad)
    return out


def speak(text, strict=True):
    return re.sub(r"\s+", " ", " ".join(r for _, r in read(text, strict))).strip()


def voice_text(text):
    for k, v in SAY.items():
        text = re.sub(rf"\b{k}\b", lambda m, v=v: v[0].upper() + v[1:] if m[0][0].isupper() else v, text, flags=re.I)
    return text


def chunks(scenes):
    """scenes: the script's texts in order. Returns [{"n", "scene", "words": [script words], "said": [readings], "text"}].
    Collects every problem in the whole script before it stops, so the planner sees them all at once."""
    bad, out = [], []
    for si, text in enumerate(scenes):
        try:
            pairs = read(text)
        except TextProblem as e:
            bad += e.items
            continue
        sents, cur = [], []
        for k, (w, r) in enumerate(pairs):
            cur.append((w, r))
            if re.search(r"[.?!][\"')]*$", r) or k == len(pairs) - 1:
                sents.append(cur)
                cur = []
        size = lambda ps: len(" ".join(r for _, r in ps).split())
        group = []
        for s in sents + [None]:
            if group and (s is None or size(group) + size(s) > MAX_WORDS):
                said = " ".join(r for _, r in group)
                if len(said.split()) > HARD_MAX or len(voice_text(said).split()) > HARD_MAX:
                    bad.append((f"a sentence over {HARD_MAX} words", group[0][0]))
                out.append({"n": len(out), "scene": si, "words": [w for w, _ in group], "said": [r for _, r in group],
                            "text": re.sub(r"\s+", " ", said).strip()})
                group = []
            group = group + (s or [])
    if bad:
        raise TextProblem(bad)
    return out


def norm(t):
    t = re.sub(r"\ba (hundred|thousand|million)\b", r"one \1", t.lower().replace("\u2019", "'"))
    return re.sub(r"[^a-z\s]", "", t.replace("-", " ").replace("'", "")).split()


def letters(t):
    return "".join(norm(t))


def fix_names(s):
    for k, v in NAMES.items():
        s = re.sub(v, k, s)
    return s


EXACT = (NEG | TURN | set(ONES) | set(TENS[2:]) | set(ORDINAL.values()) | {ordinal(n) for n in (4, 6, 7, 10, 11, 20, 30)}
         | {"hundred", "thousand", "million", "billion", "point", "percent", "half", "third", "quarter", "double", "dollar", "dollars"}
         | {w + s for u in UNITS.values() for w in [u.split()[0]] for s in ("", "s")}) - {"second"}


PROBLEMS = ("words", "medicine name", "medical term", "negative", "turning word", "number or unit")      # what compare() can find


def compare(text, heard):
    """Compares the read text with what Whisper wrote. Returns (problem codes, letter match). Codes never hold words."""
    # Whisper sometimes puts a space inside a number: "15 -21 %", "1 ,800"
    said = speak(re.sub(r"(?<=\d)\s+(?=%|-\d|,\d{3}\b)", "", heard), strict=False)
    want, got = letters(text), fix_names(letters(said))
    ratio = difflib.SequenceMatcher(None, got, want, autojunk=False).ratio()
    ws, gs = norm(text), norm(said)
    bad = [f"words {ratio:.3f}"] if ratio < 0.97 else []
    bad += [f"medicine name {want.count(k)}/{got.count(k)}" for k in NAMES if want.count(k) != got.count(k)]
    bad += ["medical term" for k in map(letters, curated()) if k in want and want.count(k) != got.count(k)]
    for w in sorted(EXACT):
        if ws.count(w) != gs.count(w):
            kind = "negative" if w in NEG else "turning word" if w in TURN else "number or unit"
            bad.append(f"{kind} {ws.count(w)}/{gs.count(w)}")
    return bad, ratio
