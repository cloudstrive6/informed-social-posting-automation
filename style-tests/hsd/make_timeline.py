"""script.json + the voice step's timing.json -> timeline.json for the page (shot lengths and one caption word at a time).
Stops when the script and the voice do not match word for word, or when a label or note cannot be drawn whole. Nothing is ever cut to fit.
  python make_timeline.py voice-out/timing.json"""
import io, json, re, sys
MOST_SECONDS, LABEL, NOTE, NOTE_LINES = 180, 26, 36, 2
def shown(w): return re.sub(r"^[^A-Za-z0-9_]+|[^A-Za-z0-9_%]+$", "", w)          # "2.5" stays "2.5", "90%" stays "90%"
def wrap(note):
    """The note in lines of at most 36 characters, broken at a word."""
    rows = [""]
    for w in note.split():
        if len(w) > NOTE: return None
        if rows[-1] and len(rows[-1]) + 1 + len(w) > NOTE: rows.append(w)
        else: rows[-1] = (rows[-1] + " " + w).strip()
    return rows if len(rows) <= NOTE_LINES else None
HOOK_WORDS, HOOK_LETTERS = 6, 80
def hook_of(S, line):
    """The script's short hook, up from the first frame for as long as it takes to read, and never past the end of line 1. None when there is none, or when line 1 is over too soon to read it."""
    h = S.get("hook_text")
    if h is None or h == "": return None
    if not isinstance(h, str) or h != " ".join(h.split()) or not h.isprintable() or len(h) > HOOK_LETTERS or len(h.split()) > HOOK_WORDS: raise ValueError("the hook text does not fit on screen")
    if not re.search(r"(?<![A-Za-z0-9'])(?<!\d[.,])" + re.escape(h) + r"(?![A-Za-z0-9']|[.,]\d|\s?%)", S["shots"][0]["text"]): raise ValueError("the hook text is not in line 1")
    n = len(h.split()); t1 = round(min(line["t1"], max(2.15, 1.15 + .23 * n)), 3)
    return {"text": h, "t0": 0.0, "t1": t1} if t1 >= .5 + .23 * n else None
ADVICE = "Not personal advice"
def advice_of(S, shots):
    """The channel's own line, in the small print of one spoken line, as late as there is room for it. None when the script already shows or says it."""
    if any("not personal advice" in " ".join(str(sh.get(k) or "") for k in ("text", "lab", "note")).lower() for sh in S["shots"]): return None
    room = [sh for sh in shots if sh["t1"] - sh["t0"] >= 2.0]; best = [sh for sh in room if not sh.get("note")] or [sh for sh in room if len(sh["note_lines"]) < NOTE_LINES] or room or [max(shots, key=lambda sh: sh["t1"] - sh["t0"])]
    return {"text": ADVICE, "t0": best[-1]["t0"], "t1": best[-1]["t1"]}
def build(S, T):
    if len(T["scenes"]) != len(S["shots"]): raise ValueError("the voice has a different number of scenes from the script")
    if not 0 < float(T["duration"]) <= MOST_SECONDS: raise ValueError("the voice is over the length limit")
    shots = []
    for i, (sh, sc) in enumerate(zip(S["shots"], T["scenes"])):
        words = [shown(w) for w in sh["text"].split()]; heard = sc["words"]
        if len(words) != len(heard) or not words or not all(words): raise ValueError(f"line {i + 1}: the voice has {len(heard)} words and the script {len(words)}")
        if not 0 < len(sh["lab"]) <= LABEL: raise ValueError(f"line {i + 1}: the label does not fit")
        note = sh.get("note") or ""; rows = wrap(note) if note else []
        if rows is None: raise ValueError(f"line {i + 1}: the note does not fit in two lines")
        names = sh.get("names") or []                                  # exact words pinned to the thing itself while this line is spoken
        if not isinstance(names, list) or len(names) > 2 or len({str(n).lower() for n in names}) != len(names) or any(not isinstance(n, str) or n != n.strip() or not n.isprintable() or not 0 < len(n) <= LABEL or len(n.split()) > 4 for n in names): raise ValueError(f"line {i + 1}: a name does not fit on screen")
        key = [k.lower() for k in sh.get("key", [])]
        shots.append({"s": sh["s"], "care": sh.get("care", "none"), "beat": sh.get("beat", ""), "rehook": bool(sh.get("rehook")), "lab": sh["lab"], "words": [[round(float(h["start"]), 3), w, 1 if w.lower() in key else 0] for w, h in zip(words, heard)], **({"note": note, "note_lines": rows} if note else {}), **({"names": names} if names else {})})
    for i, sh in enumerate(shots): sh["t0"] = 0.0 if i == 0 else round(max(shots[i - 1]["words"][-1][0] + 0.05, sh["words"][0][0] - 0.10), 3)
    for i, sh in enumerate(shots): sh["t1"] = shots[i + 1]["t0"] if i + 1 < len(shots) else float(T["duration"])
    if any("names" in sh and sh["t1"] - sh["t0"] < 1.4 for sh in shots): raise ValueError("a line is too short to show its name for a second")
    if any(sh["t1"] <= sh["t0"] for sh in shots): raise ValueError("two lines overlap in the voice")
    hook, advice = hook_of(S, shots[0]), advice_of(S, shots)
    return {"dur": float(T["duration"]), "shots": shots, **({"hook": hook} if hook else {}), **({"advice": advice} if advice else {})}
if __name__ == "__main__":
    try: out = build(json.load(io.open("script.json", encoding="utf-8")), json.load(io.open(sys.argv[1], encoding="utf-8")))
    except ValueError as e: print("WORDS_STOP", e); sys.exit(1)
    json.dump(out, io.open("timeline.json", "w", encoding="utf-8", newline="\n"), indent=1)
    print("duration", out["dur"], "s;", len(out["shots"]), "lines;", sum(len(s["words"]) for s in out["shots"]), "caption words" + ("; hook text on screen" if "hook" in out else "; no hook text") + ("; advice line on screen" if "advice" in out else "; the script has its own advice line"))
