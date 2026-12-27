"""script.json + the voice step's timing.json -> timeline.json for the page (shot lengths and one caption word at a time)."""
import json, re, sys, io
S = json.load(io.open("script.json", encoding="utf-8"))
T = json.load(io.open(sys.argv[1], encoding="utf-8"))
assert len(T["scenes"]) == len(S["shots"]), "scene count differs from the script"
shots = []
for sh, sc in zip(S["shots"], T["scenes"]):
    shown = [re.sub(r"[^\w'-]", "", w) for w in sh["text"].split()]
    heard = sc["words"]
    words = []
    for i, w in enumerate(shown):       # same count: word for word; otherwise spread across the heard words in order
        h = heard[i] if len(heard) == len(shown) else heard[min(len(heard) - 1, round(i * (len(heard) - 1) / max(1, len(shown) - 1)))]
        words.append([round(float(h["start"]), 3), w, 1 if w.lower() in sh.get("key", []) else 0])
    shots.append({"s": sh["s"], "lab": sh["lab"], "words": words, **({k: sh[k] for k in ("cam", "note") if k in sh})})
for i, sh in enumerate(shots):
    sh["t0"] = 0.0 if i == 0 else round(max(shots[i - 1]["words"][-1][0] + 0.05, sh["words"][0][0] - 0.10), 3)
for i, sh in enumerate(shots):
    sh["t1"] = shots[i + 1]["t0"] if i + 1 < len(shots) else float(T["duration"])
json.dump({"dur": float(T["duration"]), "shots": shots}, io.open("timeline.json", "w", encoding="utf-8", newline="\n"), indent=1)
print("duration", T["duration"], "s;", sum(len(s["words"]) for s in shots), "caption words")
