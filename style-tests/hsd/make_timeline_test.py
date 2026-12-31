"""make_timeline.py on good and bad scripts. python make_timeline_test.py"""
import copy, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_timeline import build, shown, wrap
S = {"shots": [{"s": 1, "text": 'About 2.5 "metres", or 90%.', "lab": "Your gut", "key": ["metres"]}, {"s": 2, "text": "It's well-known (really)!", "lab": "x" * 26, "note": "Not personal advice. Ask someone who knows you."}]}
w = lambda t0, n: {"words": [{"w": "x", "start": t0 + i * .4, "end": t0 + i * .4 + .3} for i in range(n)]}
T = {"duration": 5.0, "scenes": [w(.1, 5), w(2.6, 3)]}
for seconds in (51, 100, 120, 180):
    timed = build(S, dict(T, duration=seconds, scenes=[w(.1, 5), w(seconds-2, 3)]))
    assert timed["dur"] == seconds and timed["shots"][-1]["words"][0][0] == seconds-2
o = build(S, T); assert [x[1] for x in o["shots"][0]["words"]] == ["About", "2.5", "metres", "or", "90%"] and [x[1] for x in o["shots"][1]["words"]] == ["It's", "well-known", "really"]
assert o["shots"][0]["words"][2][2] == 1 and len(o["shots"][1]["note_lines"]) == 2 and o["shots"][0]["t1"] == o["shots"][1]["t0"] and o["shots"][1]["t1"] == 5.0 and shown("100%,") == "100%"
def bad(name, f):
    s, t = copy.deepcopy(S), copy.deepcopy(T); f(s, t)
    try: build(s, t)
    except ValueError: return
    raise SystemExit(f"FAIL words: {name} was let through")
bad("a missing word", lambda s, t: t["scenes"][0]["words"].pop()); bad("an extra scene", lambda s, t: t["scenes"].append(w(4, 1))); bad("a long label", lambda s, t: s["shots"][0].update(lab="y" * 27)); bad("a long note", lambda s, t: s["shots"][0].update(note="word " * 20)); bad("a long film", lambda s, t: t.update(duration=180 + 1/60)); bad("a lone dash", lambda s, t: s["shots"][0].update(text="a - b c d"))
s = copy.deepcopy(S); s["shots"][0]["names"] = ["Iron"]; assert build(s, T)["shots"][0]["names"] == ["Iron"] and "names" not in build(s, T)["shots"][1]
for n in ("Iron", ["Iron "], ["x" * 27], ["one two three four five"], ["Iron", "iron"], ["a", "b", "c"], [3], [""]): bad(f"names {n}", lambda s, t: s["shots"][0].update(names=n))
bad("a name in a line that is too short", lambda s, t: (s["shots"][0].update(names=["Iron"]), t["scenes"][0].update(words=[{"start": .1 + .2 * i} for i in range(5)]), t["scenes"][1].update(w(1.2, 3))))
# the hook text: the script's own words, whole, inside line 1, and long enough to read. A script without one gives the same file as before
def hooked(h, f=lambda s, t: None): s, t = copy.deepcopy(S), copy.deepcopy(T); s["hook_text"] = h; f(s, t); return build(s, t).get("hook")
assert "hook" not in o and hooked("") is None and hooked(None) is None and {k: v for k, v in build({**S, "hook_text": "About 2.5"}, T).items() if k != "hook"} == o
assert hooked("About 2.5") == {"text": "About 2.5", "t0": 0.0, "t1": 2.15}
def six(s, t): s["shots"][0]["text"] = "One two three four five six seven."; t["scenes"][0].update(w(.1, 7)); t["scenes"][1].update(w(3.4, 3))
assert hooked("One two three four five six", six)["t1"] == 2.53
def quick(end): return lambda s, t: (t["scenes"][0].update(words=[{"start": .05 + .1 * i} for i in range(5)]), t["scenes"][1].update(w(end + .1, 3)))
assert hooked("About 2.5", quick(1.3))["t1"] == 1.3 and hooked("About 2.5", quick(.8)) is None
for h in ("about 2.5", "About 2", "bout 2.5", "2.5 metres", "About  2.5", "About 2.5 ", "90", "or 90", "5", "well-known", 5, ["About"], "x" * 81, "one two three four five six seven"): bad(f"hook {h}", lambda s, t: s.update(hook_text=h))
# the advice line: written by the program in the last line with room for it, unless the script has its own
P = {"shots": [{"s": i, "text": "one two three", "lab": "Your gut"} for i in range(3)]}; Q = {"duration": 9.0, "scenes": [w(.1, 3), w(3.1, 3), w(6.1, 3)]}
def said(f=lambda s, t: None): s, t = copy.deepcopy(P), copy.deepcopy(Q); f(s, t); r = build(s, t); a = r.get("advice"); return a and (a["text"], [x["t0"] for x in r["shots"]].index(a["t0"]), a["t1"] - a["t0"] >= 2)
N1, N2 = "A small study.", "A small study of adults, in one clinic only."
assert "advice" not in o and said() == ("Not personal advice", 2, True) and said(lambda s, t: s["shots"][2].update(note=N1))[1] == 1 and said(lambda s, t: [x.update(note=N2 if i else N1) for i, x in enumerate(s["shots"])])[1] == 0
assert said(lambda s, t: t.update(duration=7.2))[1] == 1 and said(lambda s, t: [x.update(note=N2) for x in s["shots"]]) is not None and all(said(lambda s, t: s["shots"][1].update({k: "Not personal advice"})) is None for k in ("lab", "note"))
assert said(lambda s, t: s["shots"][1].update(note="Ask your doctor for personal advice.")) is not None
assert wrap("a" * 37) is None; print("word tests passed")
