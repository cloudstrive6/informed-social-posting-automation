"""make_timeline.py on good and bad scripts. python make_timeline_test.py"""
import copy, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_timeline import build, shown, wrap
S = {"shots": [{"s": 1, "text": 'About 2.5 "metres", or 90%.', "lab": "Your gut", "key": ["metres"]}, {"s": 2, "text": "It's well-known (really)!", "lab": "x" * 26, "note": "Not personal advice. Ask someone who knows you."}]}
w = lambda t0, n: {"words": [{"w": "x", "start": t0 + i * .4, "end": t0 + i * .4 + .3} for i in range(n)]}
T = {"duration": 5.0, "scenes": [w(.1, 5), w(2.6, 3)]}
o = build(S, T); assert [x[1] for x in o["shots"][0]["words"]] == ["About", "2.5", "metres", "or", "90%"] and [x[1] for x in o["shots"][1]["words"]] == ["It's", "well-known", "really"]
assert o["shots"][0]["words"][2][2] == 1 and len(o["shots"][1]["note_lines"]) == 2 and o["shots"][0]["t1"] == o["shots"][1]["t0"] and o["shots"][1]["t1"] == 5.0 and shown("100%,") == "100%"
def bad(name, f):
    s, t = copy.deepcopy(S), copy.deepcopy(T); f(s, t)
    try: build(s, t)
    except ValueError: return
    raise SystemExit(f"FAIL words: {name} was let through")
bad("a missing word", lambda s, t: t["scenes"][0]["words"].pop()); bad("an extra scene", lambda s, t: t["scenes"].append(w(4, 1))); bad("a long label", lambda s, t: s["shots"][0].update(lab="y" * 27)); bad("a long note", lambda s, t: s["shots"][0].update(note="word " * 20)); bad("a long film", lambda s, t: t.update(duration=51)); bad("a lone dash", lambda s, t: s["shots"][0].update(text="a - b c d"))
s = copy.deepcopy(S); s["shots"][0]["names"] = ["Iron"]; assert build(s, T)["shots"][0]["names"] == ["Iron"] and "names" not in build(s, T)["shots"][1]
for n in ("Iron", ["Iron "], ["x" * 27], ["one two three four five"], ["Iron", "iron"], ["a", "b", "c"], [3], [""]): bad(f"names {n}", lambda s, t: s["shots"][0].update(names=n))
bad("a name in a line that is too short", lambda s, t: (s["shots"][0].update(names=["Iron"]), t["scenes"][0].update(words=[{"start": .1 + .2 * i} for i in range(5)]), t["scenes"][1].update(w(1.2, 3))))
assert wrap("a" * 37) is None; print("word tests passed")
