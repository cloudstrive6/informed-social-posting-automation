"""Flat space voice: the words. Fixed code decides how every word, number, unit and name is read, and compares what
Whisper heard with the script. Anything it doesn't know how to read stops the job before any paid call.

  read_scene(text)   [(script word, what the voice reads for it), ...]; captions always use the script word
  chunks(scenes)     whole sentences, at most 34 words a chunk, never across scenes (one longer sentence is its own chunk)
  compare(want, got) short problem codes, never the words themselves
  changes(want, got) how many places differ word by word (for every take, and every chunk of the finished sound)
"""
import difflib
import importlib.util
import json
import os
import re
from functools import lru_cache
from pathlib import Path

MAX_WORDS, HARD_MAX, MAX_CHARS = 34, 60, 600        # words in one checked chunk; the most in one sentence, in words and letters
ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()
ORDINAL = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth", "nine": "ninth", "twelve": "twelfth"}
NEG = set("not no never without dont doesnt didnt isnt arent wasnt werent cant cannot wont shouldnt hasnt havent nor none".split())
# words that turn a medical sentence around; they're counted exactly, like numbers
TURN = set("more less higher lower above below before after increase increases increased decrease decreases decreased "
           "start stop starting stopping always only unless except".split())
MONTHS = set("january february march april may june july august september october november december".split())
YEAR_BEFORE = {"in", "since", "by", "until", "of", "from", "during", "late", "early", "mid"}
YEAR_AFTER = set("and or to the a an for when that but by with from on at through until was were is it we they this these researchers "
                 "scientists regulators after before as while so showed found said reported".split())
YEAR_NOUNS = set("trial study review report analysis label meeting guideline update paper viewpoint warning survey statement advisory".split())
COUNTED = set("adults people patients participants women men children calories steps trials studies cases deaths reports "
              "units grams pounds kilograms days hours minutes weeks months years dollars".split())
DAY_AFTER = {"and", "or", "to", "through", "until", "for", "in", "at", "with", "that", "after", "before", "when", "by", "from"}
MONEY_AFTER = set("a an per each for to and or in at with if on off less more but when from by as than every".split())
SIZES = ("hundred", "thousand", "million", "billion", "trillion")
EMERGENCY = {"911", "988", "111", "112", "999"}
TOLL_FREE = {"800", "833", "844", "855", "866", "877", "888"}
CALL = {"call", "dial", "ring", "phone", "text"}
UNITS = {"mg": "milligram", "mcg": "microgram", "g": "gram", "kg": "kilogram", "mL": "milliliter", "ml": "milliliter", "lb": "pound",
         "lbs": "pound", "kcal": "kilocalorie", "cm": "centimeter", "mg/dL": "milligram per deciliter", "mmol/L": "millimole per liter",
         "mg/kg": "milligram per kilogram"}
BEFORE_NOUN = set("dose doses pen pens tablet tablets pill pills injection injections vial vials strength group".split())
LETTERS = set("GLP FDA BMI CDC NHS EMA ER GIP MASLD NAION MTC UK US EU NIH MRI DXA CRP LDL HDL GP MHRA TGA ICU DNA CT DPP SGLT "
              "BMJ USDA TSA IUD NIDDK EADV CVOT OSA".split())
SPECIAL = {"GLP-1": "G L P one", "GLP-1s": "G L P ones", "SGLT2": "S G L T two", "A1C": "A one C", "A1c": "A one C",
           "HbA1c": "H B A one C", "COVID-19": "COVID nineteen", "eGFR": "e G F R", "B12": "B twelve", "omega-3": "omega three",
           "and/or": "and or", "OK": "okay", "BMIs": "B M Is"}
TRIALS = set("SURMOUNT SURPASS STEP SUSTAIN SELECT FLOW ATTAIN ACHIEVE TRIUMPH REDEFINE".split())   # trial names that are English words
PREFIXES = {"non", "anti", "pre", "post", "multi", "co", "re", "semi", "ultra", "ups", "ins", "hoc", "headedness"}   # parts of hyphenated words
JOINED = ("sub", "non", "un", "pre", "post", "auto", "cardio")       # these join a word in the list (at least 5 letters) into one clear word
COMPOUNDS = {"bodyweight", "timeframe", "timeframes", "wholegrain", "wholegrains"}
PROPER = {"I'd", "I'm", "I'll", "I've"}      # words the list only has with a capital; the rest are mostly people, places and brands
# Short forms. Each one is unclear, or its full stop would end the sentence.
SHORT_FORMS = set("dr mr mrs ms approx etc jan feb mar apr jun jul aug sept sep oct nov dec min max avg st jr sr inc ltd dept fig vol".split())
SHORT_UNITS = {"oz", "hr", "hrs", "wk", "wks", "yr", "yrs", "tsp", "tbsp", "IU", "mmHg", "kJ", "am", "pm", "AM", "PM"}
# British and American spellings of the same word, with the same sound. Only these may differ between the script and Whisper.
SAME = dict(x.split("=") for x in """counselling=counseling fibre=fiber fibres=fibers colour=color colours=colors diarrhoea=diarrhea apnoea=apnea
    anaemia=anemia anaemic=anemic authorisation=authorization authorised=authorized ischaemic=ischemic ischaemia=ischemia labelled=labeled
    labelling=labeling levelling=leveling levelled=leveled litre=liter litres=liters metre=meter metres=meters centre=center centres=centers
    programme=program programmes=programs behaviour=behavior behaviours=behaviors tumour=tumor tumours=tumors paediatric=pediatric
    haemoglobin=hemoglobin oesophagus=esophagus oedema=edema favour=favor grey=gray ok=okay dietitian=dietician dietitians=dieticians""".split())
OK_WORDS = {"dana"}                  # outside the word list, but the prototype's takes said it correctly
# The medicine names this pipeline knows. Each one stops the job unless it's approved for the voice in use.
KNOWN = {"tirzepatide", "semaglutide", "ozempic", "wegovy", "mounjaro", "zepbound", "foundayo", "orforglipron", "rybelsus", "retatrutide", "glucagon"}
NAMES_FILE = Path(__file__).resolve().with_name("flat_voice_algenib_names.json")


def approved_names(path=NAMES_FILE):
    """(the approved names as scripts write them, {name: Whisper's allowed spellings}) for this voice, from its names file.
    The file is the record of the owner's approval by ear. If it's missing or wrong in any way, no name is approved."""
    try:
        d = json.loads(Path(path).read_text(encoding="utf-8"))
        rows = [(r["name"], list(r["heard"])) for r in d["names"]]
        ok = d["voice"] == "Algenib" and d["approved_on"] and d["words"] and all(
            n.lower() in KNOWN and all(isinstance(h, str) and re.fullmatch(r"[a-z]{4,30}", h) for h in heard) for n, heard in rows)
    except (OSError, ValueError, KeyError, TypeError):
        ok = False
    if not ok or len({n.lower() for n, _ in rows}) != len(rows):
        return [], {}
    for n, heard in rows:                           # a spelling that holds another medicine's name could hide it
        others = [m for m in KNOWN | OTHER_MEDICINES if m != n.lower() and len(m) > 4]
        if any(m in h for h in heard for m in others):
            return [], {}
    return [n for n, _ in rows], {n.lower(): sorted({n.lower(), *heard}, key=len, reverse=True) for n, heard in rows}


def check_spellings():
    """The allowed spellings that are English words. Any one of them could hide a wrong word, so the job stops before
    anything is paid for. It needs the word list, so it isn't done when the names file is read."""
    words = word_list()
    return sorted(h for spellings in HEARD.values() for h in spellings if h not in NAMES and h in words)
# Other medicines and ingredients always stop the job, even those in the English word list: a normal spelling was said wrongly
# for most of the approved names, and Whisper still accepted some of them, so only an approval by ear counts. That includes
# insulin, glucagon, hormones and supplements. This list is for names the word list would allow; it can't be complete, so
# the planner must also give each script's medicine names, and allow only the approved ones.
OTHER_MEDICINES = set("""
    acetaminophen paracetamol ibuprofen naproxen aspirin codeine morphine fentanyl oxycodone hydrocodone methadone naloxone naltrexone
    heroin opium laudanum ketamine lithium valproate gabapentin pregabalin topiramate lamotrigine phentermine fenfluramine orlistat bupropion
    amphetamine methylphenidate modafinil ephedra ephedrine pseudoephedrine phenylephrine guaifenesin dextromethorphan loperamide ranitidine
    cimetidine famotidine diphenhydramine scopolamine meclizine albuterol salbutamol theophylline adrenaline epinephrine norepinephrine
    atropine belladonna digitalis digoxin nitroglycerin verapamil diltiazem furosemide spironolactone thiazide thiazides chlorothiazide
    metoprolol atenolol propranolol nifedipine quinidine warfarin heparin protamine streptokinase urokinase aspirin prednisone cortisone
    hydrocortisone corticosterone corticosteroid corticosteroids dexamethasone steroid steroids insulin proinsulin glucagon calcitonin
    somatostatin somatotropin vasopressin oxytocin pitocin estrogen oestrogen estradiol progesterone progestin testosterone androsterone
    nandrolone levonorgestrel mifepristone misoprostol tamoxifen raloxifene clomiphene anastrozole letrozole thyroxine levothyroxine
    triiodothyronine methotrexate cyclosporine cyclosporin azathioprine tacrolimus interferon interferons colchicine allopurinol probenecid
    indomethacin sulfasalazine penicillamine hydroxychloroquine chloroquine quinine mefloquine primaquine pyrimethamine artemisinin
    ivermectin praziquantel thiabendazole penicillin doxycycline tetracycline oxytetracycline chlortetracycline nitrofurantoin isoniazid
    ethambutol rifampin dapsone metronidazole trimethoprim sulfamethoxazole sulfadiazine cotrimoxazole bacitracin polymyxin terramycin
    acyclovir zidovudine remdesivir minoxidil sildenafil tretinoin retinol amitriptyline imipramine fluoxetine fluvoxamine lorazepam
    alprazolam diazepam nitrazepam benzodiazepine benzodiazepines barbital phenobarbital pentobarbital carbamazepine phenytoin haloperidol
    chlorpromazine promethazine prochlorperazine thioridazine trifluoperazine clozapine levodopa botulinum lidocaine lignocaine novocaine
    benzocaine procaine cocaine tolbutamide bleomycin cisplatin doxorubicin vincristine thalidomide hydroxyurea caffeine nicotine cannabis
    cannabidiol marijuana melatonin berberine biotin creatine carnitine collagen glucosamine chondroitin coenzyme curcumin turmeric ginseng
    ginkgo echinacea ashwagandha kava kratom guarana hoodia yohimbe yohimbine garcinia psyllium senna cascara ipecac lactulose mannitol
    quercetin resveratrol spirulina inulin hyoscyamine physostigmine neostigmine pyridostigmine ergotamine phentolamine clenbuterol
    metamfetamine methamphetamine amycretin cagrisema alli xenical adipex contrave qsymia saxenda victoza trulicity byetta bydureon januvia
    jardiance farxiga actos tylenol advil motrin aleve bayer midol prozac zoloft paxil wellbutrin ritalin adderall viagra cialis levitra
    valium xanax ativan vicodin percocet coumadin lasix zocor lipitor crestor zantac pepcid tums dramamine benadryl sudafed ventolin
    dilantin botox rogaine insulins metformin""".split())
PHRASES = {"plan b", "st johns wort", "milk of magnesia", "pepto bismol", "fen phen", "depo provera", "red yeast rice"}
STEMS = re.compile(r"(?:tide|actide|glipron|gliptin|gliflozin|formin|glitazone|statin|sartan|pril|prazole|[^n]azole|mab|tinib|cillin|mycin|micin|"
                   r"cycline|oxetine|triptan|dipine|olol|oxacin|rtin|azepam|azolam|caine|fenac|profen|coxib|oxicam|[^s]solone|terol|thiazide|semide|"
                   r"parin|xaban|gatran|setron|lukast|triptyline|idone|codone|morphone|afil|trexate|platin|rubicin|taxel|thyroxine|sterone|"
                   r"estradiol|gestrel|floxacin|dronate|lafaxine|relin|quine|vir)s?$")
NOT_MEDICINES = set("""peptide peptides polypeptide polypeptides neuropeptide neuropeptides dipeptide oligopeptide nucleotide nucleotides tide
    tides riptide riptides eventide april statin statins martin curtin sterol sterols cholesterol ergosterol equine
    angiostatin ghrelin noontide springtide yuletide betide aldosterone""".split())
INSIDE = re.compile("|".join(sorted((w for w in OTHER_MEDICINES | KNOWN if len(w) > 6), key=len, reverse=True)))
APPROVED, HEARD = approved_names()
# Whisper's spellings that count as each approved name: only those it wrote for audio the owner approved by ear. Each one
# must be one whole heard word, or two or three heard words joined, never part of a longer word.
NAMES = {k: "(?:" + "|".join(map(re.escape, v)) + ")" for k, v in HEARD.items()}
SPELLINGS = {h: k for k, v in HEARD.items() for h in v}
# What a script writer can do about each kind of problem.
REWRITE = {
    "medicine name not approved": "Use one of the approved names, or describe the kind of medicine without naming it. If that would make the medical meaning less clear, choose another topic. Never just delete the name.",
    "medicine name in a compound": "Use the approved name as its own word.",
    "unknown word or name": "Use a common English word that means the same, or say what it is in plain words. For a made-up person, use Dana.",
    "abbreviation": "Write it out in full, or use plain words. For emphasis, use normal letters.",
    "a year or an amount": "For a year, put a comma after it. For an amount, put a comma in the number (1,950).",
    "a date or an amount": "For a date, put a comma after it. For an amount, put a comma after the month, or move the number.",
    "an emergency number or an amount": "For a phone number, write 'call' just before it. For an amount, use other words, such as 'about 900'.",
    "a money amount with a size word": "Write the whole amount in words, such as 'five million dollars'.",
    "a money amount used to describe something": "Change the order, such as 'a copay of $5'.",
    "a phone number": "Leave the phone number out of the spoken text.",
    "a time or short unit": "Write the unit in full. For a time, write '8 p.m.' or 'eight in the evening'.",
    "shortened word": "Write the whole word.",
    "a Roman numeral or a word": "Use a digit, such as 'type 2'.",
    "U.S. or a time at the end of a sentence": "Write 'United States', 'in the morning' or 'in the evening', or move it to the middle of the sentence.",
    "number format": "Write the number in words.",
    "number too big": "Use 'million' or 'billion' with a smaller number.",
    "leading zero": "Write the number in words.",
    "ordinal": "Check the ending, such as 21st, or write it in words.",
    "a range must go up": "Put the smaller number first, or use 'from' and 'to' in words.",
    "symbol or format": "Replace the symbol with words.",
    "punctuation on its own": "Join it to the word before it, or use a comma.",
}


class TextProblem(ValueError):
    """Text the voice may not read. `items` is a list of (kind, word). `details` also has the scene number, the word's
    place in that scene (from 1) and a suggested kind of rewrite, for the private report."""
    def __init__(self, items, details=None):
        super().__init__(f"{len(items)} words or numbers can't be read safely")
        self.items = items
        self.details = details or [detail(k, w, 0, 0) for k, w in items]


def detail(kind, word, scene, place):
    fix = REWRITE.get(kind) or "Split it into shorter sentences."
    return {"scene": scene, "place": place, "word": word, "problem": kind, "rewrite": fix}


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
    """One number. A number that could be a date, year, phone number or amount is only read when its neighbours settle it.
    `prev` is "#" when the word before can't settle it. Month names come as "month:march"."""
    if re.match(r"0\d", s):
        raise ValueError("leading zero")
    if "." in s:
        a, b = s.split(".")
        return number(a) + " point " + " ".join(ONES[int(c)] for c in b)
    n, month = int(s.replace(",", "")), prev.startswith("month:")
    if s in EMERGENCY and (strict or prev in CALL or s in ("911", "988")):
        if strict and prev not in CALL:
            raise ValueError("an emergency number or an amount")
        return " ".join(ONES[int(c)] for c in s)
    if "," not in s and 1500 <= n < 2100 and n != 2000:
        if nxt in UNITS:
            return number(n)
        is_year = nxt not in COUNTED and (month or prev.isdigit() or (prev in YEAR_BEFORE and (not nxt or nxt in YEAR_AFTER))
                                          or (prev in ("a", "the", "this") and nxt in YEAR_NOUNS))
        if is_year or not strict:
            return year(n)
        raise ValueError("a year or an amount")
    if month and 1 <= n <= 31 and "," not in s:
        if strict and nxt and nxt not in DAY_AFTER:
            raise ValueError("a date or an amount")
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
    if strict and a == "1" and b in TOLL_FREE:
        raise ValueError("a phone number")
    if dollar and strict and nxt.startswith(SIZES):
        raise ValueError("a money amount with a size word")
    if dollar and strict and nxt and nxt not in MONEY_AFTER:
        raise ValueError("a money amount used to describe something")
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


def words_folder():
    """Where the English word list that comes with the repo's Kokoro voice (misaki) is. No list, no voice."""
    d = os.environ.get("FLAT_VOICE_WORDS")
    if not d:
        spec = importlib.util.find_spec("misaki")
        if not spec or not spec.submodule_search_locations:
            raise RuntimeError("the misaki word list isn't installed (it comes with kokoro in python/requirements.txt)")
        d = Path(list(spec.submodule_search_locations)[0]) / "data"
    return Path(d)


@lru_cache
def word_list():
    """The English word list that comes with the repo's Kokoro voice (misaki)."""
    d, words = words_folder(), set()
    for f in ("us_gold.json", "us_silver.json"):
        words |= set(json.loads((d / f).read_text(encoding="utf-8")))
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
    """Any medicine or ingredient name (lower case): listed, with a medicine's ending, or inside another word."""
    if w in NOT_MEDICINES:
        return False
    return w in KNOWN or w in OTHER_MEDICINES or (w.endswith("s") and w[:-1] in OTHER_MEDICINES) or bool(STEMS.search(w) or INSIDE.search(w))


def known(w):
    words, low = word_list(), w.lower()
    if re.fullmatch("[A-Z]", w):                        # a letter on its own: vitamin D, X-ray
        return True
    if low in KNOWN or low in OK_WORDS or low in PREFIXES or low in COMPOUNDS or low in curated() or low in words or w in PROPER:
        return True
    if SAME.get(low) in words:
        return True
    if any(low.startswith(p) and len(low) - len(p) > 4 and (low[len(p):] in words) for p in JOINED):
        return True
    ends = (("s", ""), ("es", ""), ("ies", "y"), ("ed", ""), ("ed", "e"), ("ing", ""), ("ing", "e"), ("ly", ""), ("est", ""), ("est", "e"))
    stems = [low[:-len(a)] + b for a, b in ends if low.endswith(a) and len(low) > len(a) + 1]
    return any(x in words or (len(x) > 3 and x[-1] == x[-2] and x[:-1] in words) for x in stems)


def abbreviation(base):
    """Letters, trial names and the clear ways they join numbers and words, or None."""
    if base in SPECIAL:
        return SPECIAL[base]
    if base in LETTERS:
        return " ".join(base)
    if base in TRIALS:
        return base.capitalize()
    m = re.fullmatch(r"([A-Z]+)-(\d{1,2}|[A-Za-z]+)(?:-([a-z]+))?", base)
    if not m or m[1] not in LETTERS | TRIALS:
        return None
    first, mid, last = abbreviation(m[1]), m[2], m[3]
    if mid.isdigit():
        mid = number(mid)
    elif mid in LETTERS and m[1] in TRIALS:
        mid = " ".join(mid)
    elif not (mid in ONES or (mid.islower() and not last and known(mid) and not medicine(mid))):
        return None
    if last and not (known(last) and not medicine(last)):
        return None
    return " ".join(x for x in (first, mid, last) if x)


def word(core, strict):
    """A word, hyphenated word or abbreviation. Raises ValueError (its message is the kind of problem) when it isn't known."""
    base, s = (core[:-2], "'s") if core.endswith("'s") else (core, "")
    short = abbreviation(base)
    if short is None and re.fullmatch(r"GLP-1-[a-z]+", base) and known(base[6:]) and not medicine(base[6:]):
        short = "G L P one " + base[6:]
    if short:
        return short + s
    if not strict:
        return re.sub(r"\d+", lambda m: f" {number(m[0])} " if len(m[0]) < 7 else " ", core)
    if core.lower().replace("-", " ").replace("'", "") in PHRASES:
        raise ValueError("medicine name not approved")
    if not re.fullmatch(r"[A-Za-z]+(?:['-][A-Za-z]+)*'?", core):
        raise ValueError("symbol or format")
    parts = [re.sub(r"'s?$", "", p) for p in core.split("-")]
    joined = "".join(parts).lower()
    if len(parts) > 1 and (joined in OTHER_MEDICINES or joined in KNOWN):      # metho-trexate, semaglu-tide
        raise ValueError("medicine name not approved")
    for p in parts:
        if medicine(p.lower()):
            if p.lower() not in NAMES:
                raise ValueError("medicine name not approved")
            if len(parts) > 1:
                raise ValueError("medicine name in a compound")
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


def dotted(w, core, trail, prev, after):
    """U.S., U.K., a.m. and p.m. Their last full stop could also end the sentence, so what comes next must settle it."""
    said = {"U.S": "U S", "U.K": "U K", "a.m": "A M", "p.m": "P M"}.get(core)
    if not said or not trail.startswith("."):
        return None
    if core in ("a.m", "p.m") and not re.fullmatch(r"[1-9]|1[0-2]", prev) and prev.lower() not in ONES[1:13]:
        return None
    if len(trail) > 1 or not after:
        return said + (trail[1:] or ".")
    return said if after[0].islower() else ""


def read(text, strict=True):
    """[(script word, reading)]. Strict for the script; for Whisper's words it does its best and never stops."""
    toks, out, bad = tokens(text), [], []
    for i, (w, lead, core, trail) in enumerate(toks):
        raw = toks[i - 1][2] if i else ""
        stopped = bool(i and toks[i - 1][3])                        # punctuation between the last word and this one
        prev = raw if raw in UNITS or re.fullmatch(NUM, raw) else raw.lower()
        before = toks[i - 2] if i > 1 else ("", "", "", "")
        day = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)?", prev)       # only "March 3, 2026" makes 2026 a year
        if day:
            prev = day[1] if before[2].lower() in MONTHS and before[2][:1].isupper() and not before[3] and 1 <= int(day[1]) <= 31 else "#"
        elif prev in MONTHS:                                          # "In May, 3 people" isn't a date; "November, 2026," is
            alone = re.fullmatch(r"(?:1[5-9]|20)\d\d", core) and trail and toks[i - 1][3] == ","
            prev = f"month:{prev}" if raw[0].isupper() and (not stopped or alone) else "#"
        elif stopped and prev in YEAR_BEFORE | CALL | {"a", "the", "this"}:
            prev = "#"
        nxt = toks[i + 1][2] if i + 1 < len(toks) and not trail else ""
        nxt = nxt if nxt in UNITS else nxt.lower()
        if prev in ("a", "the", "this") and nxt not in COUNTED and i + 2 < len(toks) and not toks[i + 1][3] and toks[i + 2][2] in YEAR_NOUNS:
            nxt = toks[i + 2][2]                                      # a 2025 joint advisory
        if prev == "to" and re.fullmatch(r"(?:1[5-9]|20)\d\d", before[2]) and not before[3] and re.fullmatch(r"(?:1[5-9]|20)\d\d", core):
            prev = "until"                                            # during 2019 to 2025
        after = toks[i + 1][0] if i + 1 < len(toks) else ""
        numbered = bool(re.search(r"\d$", raw)) and not stopped
        try:
            if not core:
                raise ValueError("punctuation on its own")
            dots = dotted(w, core, trail, raw, after)
            if dots is not None:
                if not dots and strict:
                    raise ValueError("U.S. or a time at the end of a sentence")
                r, trail = dots or {"U.S": "U S", "U.K": "U K", "a.m": "A M", "p.m": "P M"}[core], ""
            elif core in ("vs", "versus"):
                r, trail = "versus", trail.lstrip(".") if core == "vs" else trail
            elif core in UNITS and (re.fullmatch(NUM, prev) or prev == "#" or re.search(r"\d$", raw)) and core != prev:
                r = unit(core, re.split("-", raw)[-1], nxt)
            elif re.match(r"\$?\d", core) and core not in SPECIAL:
                if strict and raw == "No" and toks[i - 1][3] == ".":
                    raise ValueError("shortened word")
                r = quantity(core, prev, nxt, strict)
            elif strict and numbered and (core in SHORT_UNITS or re.fullmatch("[B-HJ-Z]", core)):
                raise ValueError("a time or short unit")
            elif strict and core in ("I", "II", "III", "IV", "V") and prev in ("type", "phase", "stage", "class", "grade"):
                raise ValueError("a Roman numeral or a word")
            elif core == "WHO" and prev == "the" and not stopped:
                r = "W H O"
            else:
                if strict and trail.startswith(".") and core.lower() in SHORT_FORMS:
                    raise ValueError("shortened word")
                r = word(core, strict)
                if strict and prev and not stopped:                 # a name split in two ("pheno barbital", "Plan B")
                    if len(core) > 2 and (raw + core).lower() in OTHER_MEDICINES | KNOWN:      # not "hero in"
                        raise ValueError("medicine name not approved")
                    three = " ".join(re.sub("'", "", t[2].lower()) for t in toks[max(0, i - 2):i + 1])
                    if any(three.endswith(p) and (len(three) == len(p) or three[-len(p) - 1] == " ") for p in PHRASES):
                        raise ValueError("medicine name not approved")
            out.append((w, lead + r + trail))
        except ValueError as e:
            if strict:
                bad.append((str(e), w, i + 1))
            else:
                try:
                    out.append((w, word(core, False)))
                except ValueError:
                    out.append((w, core))
    if bad:
        raise TextProblem([(k, w) for k, w, _ in bad], [detail(k, w, 0, i) for k, w, i in bad])
    return out


def speak(text, strict=True):
    return re.sub(r"\s+", " ", " ".join(r for _, r in read(text, strict))).strip()


def chunks(scenes):
    """scenes: the script's texts in order. Returns [{"n", "scene", "words": [script words], "said": [readings], "text"}].
    Collects every problem in the whole script before it stops, so the planner sees them all at once."""
    bad, out = [], []
    for si, text in enumerate(scenes):
        try:
            pairs = read(text)
        except TextProblem as e:
            bad += [{**d, "scene": si} for d in e.details]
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
                if len(said.split()) > HARD_MAX:
                    bad.append(detail(f"a sentence over {HARD_MAX} words", group[0][0], si, 1))
                elif len(said) > MAX_CHARS:
                    bad.append(detail(f"a sentence over {MAX_CHARS} letters", group[0][0], si, 1))
                out.append({"n": len(out), "scene": si, "words": [w for w, _ in group], "said": [r for _, r in group],
                            "text": re.sub(r"\s+", " ", said).strip()})
                group = []
            group = group + (s or [])
    if bad:
        raise TextProblem([(d["problem"], d["word"]) for d in bad], bad)
    return out


def norm(t):
    t = re.sub(r"\ba (hundred|thousand|million)\b", r"one \1", t.lower().replace("\u2019", "'"))
    return re.sub(r"[^a-z\s]", "", t.replace("-", " ").replace("'", "")).split()


NUMBERISH = set(ONES) | set(TENS[2:]) | {"hundred", "thousand", "million", "billion"}


def canon(ws):
    """Numbers by value (voice team, 2026-12-11): "N and a half", "N point five" and "N.5" are one form, as are "a half",
    "half a", "zero point five" and "0.5", and "per cent" and "percent". Real run 7 failed all 6 takes of a Short because
    both Whisper engines wrote "one and a half percent" as "1.5%". Words, never sound: the same reading on both sides."""
    out, i = [], 0
    while i < len(ws):
        w, nxt = ws[i], ws[i + 1] if i + 1 < len(ws) else None
        if w == "per" and nxt == "cent":
            out.append("percent")
            i += 2
        elif w == "point" and nxt == "five" and (i + 2 >= len(ws) or ws[i + 2] not in ONES):
            if out and out[-1] == "zero":
                out[-1:] = ["a", "half"]
            elif out and out[-1] in NUMBERISH:
                out += ["and", "a", "half"]
            else:
                out += ["a", "half"]
            i += 2
        elif w == "half" and nxt == "a":
            out += ["a", "half"]
            i += 2
        elif w == "one" and nxt == "half" and not (out and out[-1] == "and"):
            out += ["a", "half"]
            i += 2
        else:
            out.append(w)
            i += 1
    return out


def letters(t):
    return "".join(canon(norm(t)))


def fix_name_words(ws):
    """Heard words, with each approved name's allowed spellings made into the name. A spelling must be a whole word, or two
    or three words joined, with at most an "s" after it (a possessive or plural). So "wegovia" and "kilimonjaro" stay."""
    out, i = [], 0
    while i < len(ws):
        for k in (3, 2, 1):
            joined = "".join(ws[i:i + k])
            name = SPELLINGS.get(joined) or (SPELLINGS.get(joined[:-1]) and SPELLINGS[joined[:-1]] + "s" if joined.endswith("s") else None)
            if len(ws[i:i + k]) == k and name:
                out.append(name)
                i += k
                break
        else:
            out.append(ws[i])
            i += 1
    return out


def fix_names(s):
    """The same, for words separated by spaces. A string with no spaces counts as one word."""
    return " ".join(fix_name_words(s.split()))


def name_count(ws, k):
    return sum(w in (k, k + "s") for w in ws)


EXACT = (NEG | TURN | set(ONES) | set(TENS[2:]) | set(ORDINAL.values()) | {ordinal(n) for n in (4, 6, 7, 10, 11, 20, 30)}
         | {"hundred", "thousand", "million", "billion", "point", "percent", "half", "third", "quarter", "double", "dollar", "dollars"}
         | {w + s for u in UNITS.values() for w in [u.split()[0]] for s in ("", "s")}) - {"second"}


PROBLEMS = ("words", "words differ", "medicine name", "medical term", "negative", "turning word", "number or unit")      # what compare() can find


def heard_text(heard):
    """Whisper's words, read in the same way as the script. It sometimes puts a space inside a number: "15 -21 %", "1 ,800"."""
    return speak(re.sub(r"(?<=\d)\s+(?=%|-\d|,\d{3}\b)", "", heard), strict=False)


# Medical words that sound like another word, words whose sound-alike turns the meaning round, and one mistake in the
# dictionaries (pummel): heard as the other, a person must look.
SAME_SOUND_NEVER = set("""ileum ilium ilea ilia ileal iliac pleural plural humerus humorous mucus mucous callus callous abduct obduct abduction obduction
    meiosis miosis meiotic miotic psychosis sycosis vesical vesicle buccal buckle gerd gird flavanol flavonol cyst cist appose oppose
    pummel pummelled waist waste principal principle""".split())


@lru_cache(maxsize=1)
def sounds():
    """{word: (its American, its British pronunciation)} from the two hand-checked pronouncing dictionaries that come with
    the word list (the machine-made ones have mistakes: they give "bolus" and "bola" one sound). A word that either says in
    more than one way (read, live) isn't here, so it never counts as sounding like another."""
    us, gb = (json.loads((words_folder() / f).read_text(encoding="utf-8")) for f in ("us_gold.json", "gb_gold.json"))
    return {w: (us[w], gb[w]) for w in us if w.isalpha() and w == w.lower() and isinstance(us[w], str) and isinstance(gb.get(w), str)}


def same_sound(w, g):
    """Two spellings of exactly the same sound, such as "tail" and "tale": which one Whisper writes says nothing about what
    was said (2026-12-25: 12 takes of one Short were refused, most for "tale" alone). Both dictionaries must agree. Never
    a word that is strict anywhere (strict_word(): a number, name, negation, direction, body, time or medical word), nor
    one of SAME_SOUND_NEVER."""
    a, b = sounds().get(w), sounds().get(g)
    return bool(a) and a == b and not strict_word(w) and not strict_word(g) and not {w, g} & SAME_SOUND_NEVER


def inside_number(ws, i):
    """Whether the script's "and" at `i` is inside one number under a thousand, as in "a hundred and fifty minutes". Never
    when it could join two numbers or two things: "a hundred and two thousand", "one in a hundred and one in ten", or
    "between a hundred and fifty" unless another "and" and number follow ("between a hundred and fifty and three hundred")."""
    if not (i >= 2 and ws[i] == "and" and ws[i - 1] == "hundred" and ws[i - 2] in ONES[1:10]):
        return False
    end = i + 1
    while end < len(ws) and ws[end] in NUMBERISH:
        end += 1
    last, after = ws[i + 1:end], ws[end:end + 2]
    if not (last and last[0] in {*ONES[1:], *TENS[2:]} and (len(last) == 1 or (len(last) == 2 and last[0] in TENS[2:] and last[1] in ONES[1:10]))):
        return False
    if after[:1] == ["in"] or after[:1] == ["point"]:
        return False
    return "between" not in ws[max(0, i - 6):i] or (len(after) == 2 and after[0] == "and" and after[1] in NUMBERISH)


def number_ands(t):
    """False when this text has a mark between a "hundred" and the next "and", so they aren't one number."""
    return not re.search(r"\bhundred\s*[^\w\s]+\s*and\b", t.lower())


def as_said(ws, gs, ands=False):
    """The heard words, with one that only sounds like the script's word in that place written as the script's word. With
    `ands` (number_ands() of the script), an "and" inside one number that isn't in the heard words is put back: Whisper
    writes "a hundred and fifty" as "150", which has none (2026-12-26 UTC: all 12 takes of one Short were refused for it).
    Every word of the number itself must still be there."""
    out, put = list(gs), []
    for op, i, j, k, m in difflib.SequenceMatcher(None, ws, gs, autojunk=False).get_opcodes():
        if op == "replace" and j - i == m - k:
            out[k:m] = [w if same_sound(w, g) else g for w, g in zip(ws[i:j], gs[k:m])]
        elif ands and op == "delete" and j - i == 1 and inside_number(ws, i) and gs[max(0, k - 2):k] == ws[i - 2:i] and gs[k:k + 1] == ws[i + 1:i + 2]:
            put.append(k)
    for k in reversed(put):
        out.insert(k, "and")
    return out


def heard_as_letters(term, text, heard):
    """Whether a term read out letter by letter was written as capitals ("AMP") every time the script says it."""
    said = " ".join(norm(text)).count(" ".join(term))
    return 0 < said <= len(re.findall(rf"\b{term.upper()}\b", heard))


def places(text, heard):
    """Each place that differs, word by word, as (its first word's number in the text, expected words, heard words). Only
    different spaces (healthcare, health care), an approved name's known spellings and the fixed British spellings are
    allowed, and a spelling of the same sound (same_sound()). A space that can reverse the meaning (a typical, atypical) counts."""
    a, b = canon([SAME.get(w, w) for w in norm(text)]), canon(fix_name_words([SAME.get(w, w) for w in norm(heard_text(heard))]))
    b, out = as_said(a, b, number_ands(text)), []
    for op, i, j, k, m in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            continue
        short, split = sorted((a[i:j], b[k:m]), key=len)
        risky = len(short) < len(split) and any(x in ("a", "un", "in", "im", "non", "dis", "not", "no", "under", "over") for x in split[:-1]) and "to" not in split
        if risky and split == a[i:j] and all(len(x) == 1 for x in split) and heard_as_letters("".join(split), text, heard):
            risky = False                           # letters read out one by one, written as capitals: "A M P" and "AMP" (2026-12-27, 12 takes of one Short)
        if "".join(a[i:j]) != "".join(b[k:m]) or risky:
            out.append((i, a[i:j], b[k:m]))
    return out


def changes(text, heard):
    """How many places differ, word by word (see places())."""
    return len(places(text, heard))


def is_name(words):
    """Whether these expected words (one place from places()) are exactly one approved name, or its possessive or plural."""
    w = "".join(words)
    return len(words) == 1 and (w in NAMES or (w.endswith("s") and w[:-1] in NAMES))


def differences(text, heard):
    """The places changes() counts, as (expected words, heard words). For the private word record only, never a log."""
    return [(" ".join(e), " ".join(h)) for _, e, h in places(text, heard)]


# Endings a tolerated difference may differ by (voice team, 2026-12-10).
ENDINGS = ("ing", "es", "ed", "en", "er", "s", "d")


def stems(w):
    """The word, and the word without each common English ending that leaves at least 3 letters."""
    return {w} | {w[:-len(e)] for e in ENDINGS if w.endswith(e) and len(w) - len(e) >= 3}


@lru_cache(maxsize=1)
def term_words():
    return {w for t in curated() for w in norm(t)}


def exact_word(w):
    """A word that must always be heard exactly: a medicine or approved name, a number or unit, a negation, a turning word
    or a word of a medical term."""
    return (w in EXACT or w in NEG or w in NAMES or (w.endswith("s") and w[:-1] in NAMES) or medicine(w) or w in term_words()
            or (w.endswith("nt") and w[:-2] in ("could", "would", "must", "need", "might", "had", "ai", "dare")))


def tolerated(text, heard, protect=0):
    """The one difference a take may have (voice team, 2026-12-10): a single word heard with another common ending, such as
    "eaten" heard as "eating", when every other word matches exactly. Never a name, number, unit, negation, turning word
    or medical term, never a word in the first `protect` words (the hook's first sentence), and never two in one take.
    Returns (expected word, heard word), or None if the take's differences can't be tolerated."""
    p = places(text, heard)
    if len(p) != 1:
        return None
    i, e, h = p[0]
    if len(e) != 1 or len(h) != 1 or i < protect:
        return None
    w, g = e[0], h[0]
    if exact_word(w) or exact_word(g) or not (stems(w) & stems(g)):
        return None
    return w, g


# ---- the one ordinary word the finished video's listening check only warns about (owner, 2026-12-25) ----
# These lists are used by one_ordinary_word() only. The paid take checks use NEG, TURN and EXACT, which stay as they were.
# Words that say how long, how often or when.
HOW_OFTEN = set("second seconds minute minutes hour hours day days week weeks month months year years daily weekly monthly yearly "
                "once twice times nightly hourly morning mornings evening evenings night nights afternoon noon midnight today tonight tomorrow "
                "yesterday decade decades century centuries fortnight fortnights annual annually".split()) | MONTHS
# Words that deny, or nearly do, beyond NEG.
DENY = set("nothing nobody nowhere noone neither hardly barely rarely seldom scarcely shant oughtnt maynt few fewer little least "
           "everybody everyone everything everywhere somebody someone something somewhere anybody anyone anything anywhere all any some "
           "both either each every most many much lack lacks lacked lacking unsafe avoid avoids avoided avoiding majority minority".split())
# Words that say which way, how much or how sure: heard as another word, the health claim can reverse.
DIRECTION = set("rise rises rose risen rising fall falls fell fallen falling raise raises raised raising reduce reduces reduced reducing "
                "gain gains gained gaining lose loses lost losing loss losses high low up down upward downward rising great greater greatest "
                "big bigger biggest small smaller smallest large larger largest long longer longest short shorter shortest fast faster slow slower "
                "better best worse worst good bad safe safer dangerous harmful harmless risky early earlier late later first last next "
                "open opens opened close closes closed on off in out with full empty hot cold heavy light strong weak add adds added remove "
                "removes removed grow grows grew grown shrink shrinks shrank shrunk speed speeds slows slowed boost boosts boosted block blocks blocked "
                "help helps helped hurt hurts harm harms harmed can could may might must should shall will would do does did need needs "
                "true false real fake right wrong same different normal abnormal common rare likely unlikely highest lowest safest fastest slowest "
                "overweight underweight over under improve improves improved improving impair impairs impaired worsen worsens worsened".split())
# Parts of the body and conditions: one heard as another names a different medical fact.
BODY = set("liver livers kidney kidneys heart hearts lung lungs stomach gut guts bowel bowels intestine intestines brain brains pancreas muscle "
           "muscles bone bones thyroid blood skin nerve nerves vein veins artery arteries eye eyes fat sugar insulin diabetes obesity cancer "
           "stroke nausea vomiting pain hunger appetite weight dose doses pill pills injection injections leptin ghrelin hormone hormones".split())
# Counting words beyond EXACT. Their plurals, ordinals and -fold forms are caught by counting_word().
COUNTING = set("percentage percentile dozen couple single pair several double doubled doubles doubling triple tripled triples tripling quadruple quadrupled "
               "halve halved halves halving half third quarter fold twofold threefold tenfold th st nd rd".split())
DENY_START = ("un", "in", "im", "il", "ir", "non", "dis", "mis", "anti", "ab", "a", "de")


def counting_word(w):
    """A number, size, ordinal or fraction in any form: "millions", "fortieth", "thirds", "dozens"."""
    base = {w} | {w[:-len(e)] for e in ("s", "es", "th", "ths", "ieth", "ieths") if w.endswith(e) and len(w) > len(e)}
    base |= {w[:-3] + "y"} if w.endswith("ies") else set()            # thirties, forties
    return bool(base & (NUMBERISH | COUNTING | set(ORDINAL.values()) | (EXACT - NEG - TURN))) or w.endswith(("ieth", "ieths", "teenth", "teenths", "fold"))


def strict_word(w):
    """A word that can never be the one ordinary word: one that must always be exact (exact_word()), a single letter (a
    letter of a spelled-out term), a counting word, a word of when or how often, a denying or direction word in any common
    ending, a body or condition word, a word ending in -less, a trial name or a name the takes knew."""
    forms = stems(w)
    return (len(w) < 2 or exact_word(w) or counting_word(w) or w.endswith(("less", "nt")) or w in OK_WORDS or w in {t.lower() for t in TRIALS}
            or bool(forms & (HOW_OFTEN | DENY | DIRECTION | BODY | TURN | NEG)))


def opposite_form(w, g):
    """One word is the other with a denying start: "safe" and "unsafe", "typical" and "atypical", "possible" and "impossible"."""
    short, long = sorted((w, g), key=len)
    if {w[:5], g[:5]} == {"hyper", "hypot"} or {w[:4], g[:5]} == {"over", "under"} or {w[:5], g[:4]} == {"under", "over"}:
        return True
    return any(long == p + short or (p in ("in", "im", "il", "ir") and long == p + short[0] + short) for p in DENY_START)


def named(text, w):
    """Whether the script writes this word with a capital inside a sentence, or all in capitals: a name, not an everyday word."""
    for m in re.finditer(r"[A-Za-z][A-Za-z'\u2019-]*", text):
        if norm(m.group()) == [w] and m.group()[0].isupper():
            before = text[:m.start()].rstrip()
            if (len(m.group()) > 1 and m.group().isupper()) or (before and before[-1] not in ".?!:\"'\u201c("):
                return True
    return False


def one_ordinary_word(text, heard):
    """The one difference the finished video's listening check only warns about (owner, 2026-12-25, after finished Shorts
    were stopped when the same file was heard with one everyday word different on another machine): exactly one place
    differs, it is one expected word heard as one other word, and neither is a strict word (strict_word()), a name in
    the script (named()), the other's opposite (opposite_form()) or right beside a number or unit, since "seventy two
    weeks" heard as "seventy two days" is a different number. A missing word, an added word, a word heard as two, or two
    places anywhere is never this. Returns (expected word, heard word), or None."""
    p = places(text, heard)
    if len(p) != 1:
        return None
    i, e, h = p[0]
    if len(e) != 1 or len(h) != 1 or strict_word(e[0]) or strict_word(h[0]) or opposite_form(e[0], h[0]) or named(text, e[0]):
        return None
    ws = canon([SAME.get(w, w) for w in norm(text)])
    if any(counting_word(w) or len(w) < 2 for w in ws[max(0, i - 1):i] + ws[i + 1:i + 2]):
        return None
    return e[0], h[0]


# Words that sound the same in this voice, so a finished mix can be written down either way.
SOUND_ALIKE = ({"theyre", "their", "there"}, {"youre", "your"}, {"its"}, {"to", "too"}, {"whos", "whose"})


def glp_misheard(e, h):
    """"G L P", spelled out by the voice, written by the listener as one three-letter made-up word with only its G or its L
    different ("jlp", "gop"): the one term seen misheard in a finished mix. Never another term (LETTERS), a real word
    ("gap") or a strict one."""
    if list(e) != ["g", "l", "p"] or len(h) != 1:
        return False
    w = h[0]
    return (w.isalpha() and len(w) == 3 and w[2] == "p" and (w[0] == "g") != (w[1] == "l")
            and w.upper() not in LETTERS and not strict_word(w) and w not in sounds())


def soft_places(text, heard):
    """The differing places if every one of them is only an ending ("reach" heard as "reached") or a sound-alike
    ("they're" heard as "their"), one word for one word, or None. A strict word (strict_word()), a name in the script
    (named()) or an opposite is never soft, and neither is a missing or added word. "G L P" may be
    glp_misheard(). An approved name heard with another
    spelling isn't counted, as in other_places(). Only used with the narration heard alone: flat_voice.voice_proof()."""
    out = []
    for i, e, h in places(text, heard):
        if is_name(e):
            continue
        if glp_misheard(e, h):
            out.append((i, " ".join(e), h[0]))
            continue
        if len(e) != 1 or len(h) != 1:
            return None
        w, g = e[0], h[0]
        alike = any(w in s and g in s for s in SOUND_ALIKE)
        if strict_word(w) or strict_word(g) or opposite_form(w, g) or named(text, w) or not (alike or stems(w) & stems(g)):
            return None
        out.append((i, w, g))
    return out


# Words that a part of the finished sound, played on its own, may never swap, drop or add, beyond strict_word(). Used by plain_places()
# only. What something does, who it happens to, conditions and germs, more of the body, what is taken, and small words that carry an amount.
CLAIM = set("prevent permit cause cure treat trigger activate inhibit narrow widen die dies died live lives lived kill killed save start stop starts stops "
            "begin end enter leave work fail protect damage heal burn store release absorb digest inject ingest swallow test tested prove proven "
            "man men woman women child children adult adults people patient patients baby babies infant teen doctor doctors nurse pharmacist pregnant pregnancy "
            "fever seizure clot clots plaque plaques asthma eczema virus viruses bacteria bacterial infection infections tumor tumors tumour tumours rash rashes "
            "allergy allergies allergic attack failure disease diseases symptom symptoms side effect effects "
            "ear ears arm arms leg legs bladder gallbladder spleen colon throat skull spine skin tongue mouth head neck back chest hand hands foot feet cell cells "
            "tablet tablets capsule capsules vaccine vaccines antibiotic antibiotics placebo vitamin vitamins protein proteins sodium potassium calcium iron "
            "salt alcohol water fibre fiber food meal medicine medicines drug drugs steroid steroids hormone hormones "
            "about nearly almost around roughly than per every other as from to by left right lift only also just still even "
            "never always often sometimes usually "
            "arthritis bronchitis hepatitis nephritis anemia anaemia leukemia leukaemia sprain strain inflammation information uterus ureter hip hips lip lips "
            "retina rotator cholesterol cortisol oxygen nitrogen antibody antibodies antigen antigens contract expand tighten loosen relax squeeze widen "
            "dehydrated rehydrated hydrated myth myths fact facts break make build drop or and if when unless until tell ask".split())


def plain_places(text, heard):
    """The differing places if none of them is known to matter, at most two words on each side, or None. No list of words is ever
    complete, so this is only one of several conditions, and the listens are the real proof. Never let through: a strict word
    (strict_word()) or a claim word (CLAIM) in any common ending on either side, a name in the script (named()), an opposite,
    any place right beside a number, a unit or a letter, another approved name, or a part in which hardly any of the script
    was heard. An approved name heard with another spelling isn't counted, as in soft_places(). One of the conditions of
    flat_voice.only_alone()."""
    out, ws = [], canon([SAME.get(w, w) for w in norm(text)])
    beside = lambda w: counting_word(w) or (len(w) < 2 and w not in ("a", "i"))
    if compare(text, heard)[1] < 0.6:
        return None
    for i, e, h in places(text, heard):
        if any(is_name([w]) for w in h) and list(e) != list(h):
            return None
        if is_name(e) and not any(map(never_plain, h)):
            continue
        if len(e) > 2 or len(h) > 2 or any(map(never_plain, e + h)) or any(named(text, w) for w in e) or any(opposite_form(w, g) for w in e for g in h):
            return None
        if any(map(beside, ws[max(0, i - 1):i] + ws[i + len(e):i + len(e) + 1])):
            return None
        out.append((i, " ".join(e), " ".join(h)))
    return out


CLAIM_STEMS = {x for w in CLAIM for x in stems(w)}


def never_plain(w):
    """A strict word (strict_word()) or a claim word (CLAIM) in any common ending."""
    return strict_word(w) or bool(stems(w) & CLAIM_STEMS)


# Never what a body word was "misheard" as, in body_places() only: more organs and conditions.
BODY_NEVER = set("breast prostate ovary ovaries aorta artery arteries vein veins thyroid parathyroid pancreas appendix appendicitis hypertension hypotension dementia "
                 "diabetes prediabetes cancer cancerous pain painful ulcer ulcers hernia stroke strokes valve valves nerve nerves womb cervix larynx pharynx trachea "
                 "ankle elbow knee knees wrist finger fingers toe toes shoulder rib ribs pelvis marrow lymph spasm swelling bleeding".split())


def body_places(text, heard):
    """The differing places if every one of them is one body word (BODY) heard as one other word that isn't strict or a claim word, or None. Only for
    flat_voice.only_alone(), which then needs a second, different listener to hear the part exactly (owner, 2026-12-29: he listened to
    three takes refused for one such word: "It sounds clear"). Never a place whose heard word is strict itself, such as another body word,
    a direction or a number, one of BODY_NEVER, a name, an opposite, a word that holds the other ("diabetes", "prediabetes") or looks little
    like it, or a place right beside a number, a unit or a letter."""
    out, ws = [], canon([SAME.get(w, w) for w in norm(text)])
    beside = lambda w: counting_word(w) or (len(w) < 2 and w not in ("a", "i"))
    if compare(text, heard)[1] < 0.6:
        return None
    for i, e, h in places(text, heard):
        if len(e) != 1 or len(h) != 1 or not stems(e[0]) & BODY or e[0] in term_words() or e[0] in EXACT or stems(e[0]) & (DIRECTION | DENY | HOW_OFTEN):
            return None
        if never_plain(h[0]) or is_name(h) or is_name(e) or named(text, e[0]) or opposite_form(e[0], h[0]) or any(map(beside, ws[max(0, i - 1):i] + ws[i + 1:i + 2])):
            return None
        if h[0] in BODY_NEVER or e[0] in h[0] or h[0] in e[0] or difflib.SequenceMatcher(None, e[0], h[0], autojunk=False).ratio() < 0.6:
            return None
        out.append((i, e[0], h[0]))
    return out or None


# Body words (BODY) that name a condition, a feeling, a hormone or a medicine's form: never offered for another word.
KEPT_BODY = set("sugar insulin diabetes obesity cancer stroke nausea vomiting pain hunger appetite weight dose doses pill pills injection injections leptin ghrelin hormone hormones".split())
# Small words: never offered themselves, and no reason to keep the word beside them.
SMALL = set("a an and as at but by for from in is it its of on or so that the their them then these they this those to was were with you your".split())
# The only other words that may be offered for another one: plain, everyday words with no medical meaning. A list of what may
# change (words for taking a medicine, for how sure a study is, or that name a symptom or a body term aren't on it, and never_plain() still keeps any of them that states a claim), never of what may not: a list of medical words always misses some (review, 2026-12-29: "overdose", "receptor").
EVERYDAY = set("add adds answer answers arrive arrives ask asks become becomes big bit bring brings bright build builds busy carry carries "
               "carrying carried catch catches clever come comes door doors easy fill fills front funny gather gathers "
               "great grab grabs hello help here hide hides house huge idea ideas job jobs key kind land lands let "
               "lets lid little machine machines make makes making meet meets message messages move moves moving name "
               "named nearby next nice open opens own part parts picture piece pieces place places "
               "plain plan plans play plays pour pours pull pulls put puts quiet quietly reach reaches ready real run runs "
               "send sends sending shape shapes shift shifts sit sits soft sort sorts squeeze squeezes stir stirs "
               "store stores story strange stretch stretches sweep sweeps swap swaps tell tells thing things tiny tool tools trade trades "
               "travel travels traveling trick tricks truck trucks turns turning way ways word words works world wrap wraps".split())
# Words that may stand beside a body word that is offered. Anything else there may make it a medical term ("blood sugar", "heart
# attack", "chronic kidney", "failure of the heart"), and that is never offered.
BESIDE_BODY = EVERYDAY | set("rest rests get gets got make makes made works start starts tell tells ask asks need needs burn burned store stores stored release releases empties fill fills "
                             "slowly quickly gently really also just only still even again first later soon now then today tonight night day time all both each every more less most much next go goes going turn pass passes keep keeps hold holds see sees show shows a an the and or so but then that this these those which who it its is are was were be has have had can will does do your you my our their his her "
                             "in into on of to from by at for with as if when while where there not isnt doesnt cant".split())


def why_kept(text, phrase):
    """Why a misheard phrase is never offered for another word, as a rule's name for a public log (never a word), or "" when it may be. Whether a word that keeps being misheard may be offered to the script's writer for another one: a word of EVERYDAY, or a
    part of the body (BODY without KEPT_BODY) that is no piece of a longer term. Never a phrase with a name, a number, a unit, a
    letter, a "not", a direction, a claim word or a medical term: those keep the script exactly as it was checked."""
    lines, whole = [norm(x) for x in re.split(r"[.!?,;:]", text)], [norm(x) for x in re.split(r"[.!?]", text)]
    # the nearest real words on either side of every place it stands, past small ones ("sugar in your blood"). A comma ends
    # the look, but for another body word ("heart, liver, and kidney disease")
    near = lambda w, lines: [x for ws in lines for i, y in enumerate(ws) if y == w for side in (ws[:i][::-1], ws[i + 1:]) for x in [x for x in side if x not in SMALL | {"our", "my", "his", "her", "into", "onto", "through"}][:1]]
    for w in phrase:
        body = w in BODY and w not in KEPT_BODY | EXACT | DIRECTION | DENY | HOW_OFTEN | term_words()     # as written: "liver" shares an ending with "live"
        if body and any(x in BODY for x in near(w, whole)):
            return "a body word beside another body word"
        if body and not all(x in BESIDE_BODY for x in near(w, lines)):
            return "a body word beside a word that isn't on the plain list"
        if counting_word(w) or len(w) < 2 and w not in ("a", "i"):
            return "a number, unit or letter"
        if is_name([w]) or named(text, w):
            return "a name"
        if not body and never_plain(w):
            return "a word that must stay exact"
        if not body and w not in EVERYDAY | SMALL:
            return "a word that isn't on the everyday list"
    return "" if any(w not in SMALL for w in phrase) else "only small words"


def swappable(text, phrase):
    return not why_kept(text, phrase)


def word_count(text):
    """How many words places() counts in this text."""
    return len(canon([SAME.get(w, w) for w in norm(text)]))


def other_places(text, heard, allowed=None, at=None):
    """The differing places that aren't an approved name heard with another spelling, and aren't `allowed` (one
    (expected word, heard word) pair) at word number `at` of the text. The pair is allowed once, at that word only: the
    same swap at another word is another difference. For the finished video's one-word warning: nothing else anywhere
    may differ."""
    same = ([allowed[0]], [allowed[1]]) if allowed else None
    return [(e, h) for i, e, h in places(text, heard) if not is_name(e) and not ((e, h) == same and i == at)]


def compare(text, heard):
    """Compares the read text with what Whisper wrote. Returns (problem codes, letter match). Codes never hold words."""
    said = heard_text(heard)
    ws = canon(norm(text))
    gs = as_said(ws, canon(norm(said)), number_ands(text))
    fixed = fix_name_words(gs)
    want, got = "".join(ws), "".join(fixed)
    ratio = difflib.SequenceMatcher(None, got, want, autojunk=False).ratio()
    bad = [f"words {ratio:.3f}"] if ratio < 0.97 else []
    bad += [f"medicine name {name_count(ws, k)}/{name_count(fixed, k)}" for k in NAMES if name_count(ws, k) != name_count(fixed, k)]
    bad += ["medical term" for k in map(letters, curated()) if k in want and want.count(k) != got.count(k)]
    for w in sorted(EXACT):
        if ws.count(w) != gs.count(w):
            kind = "negative" if w in NEG else "turning word" if w in TURN else "number or unit"
            bad.append(f"{kind} {ws.count(w)}/{gs.count(w)}")
    return bad, ratio


def names_file():
    """The exact contents of flat_voice_names.json."""
    return json.dumps({"names": APPROVED}, indent=1) + "\n"


if __name__ == "__main__":
    Path(__file__).with_name("flat_voice_names.json").write_text(names_file(), encoding="utf-8", newline="\n")
