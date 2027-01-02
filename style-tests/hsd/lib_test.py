"""The build's own rules on names, the loop and flicker, each tried on a planted fault, in Blender. No keys, no Claude. Made-up words.
  blender -b --factory-startup -P lib_test.py -- assets/person_kit.npz - <an empty folder>"""
import json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
A = sys.argv.index("--") + 2; TLF = os.path.join(tempfile.mkdtemp(), "timeline.json")
json.dump({"dur": 6.0, "shots": [{"s": 0, "lab": "Your blood", "t0": 0.0, "t1": 3.0, "words": [[.1, "It", 0]], "names": ["Iron", "Your blood"]}, {"s": 1, "lab": "Your heart", "t0": 3.0, "t1": 6.0, "words": [[3.1, "It", 0]]}]}, open(TLF, "w")); sys.argv[A] = TLF
try:
    import hsd_lib as H
    from hsd_lib import *
    H.warn = lambda m: None; FAILS = []; C = (0, -4, 1); P = (0, 0, 1); IRON = dict(t="Iron", on="iron", t0=.5, t1=2.5); LAB = dict(t="Your blood", on="iron", t0=.2, t1=2.9, dy=-80)
    # A length-only error must not consume another film attempt, even with shared prefixes.
    # The first suffix can repeat the key being repaired.
    collision = "abcdefghijklmn_1"
    H.DONE[collision] = {"source_id": collision + "long"}
    assert H._scene_key(collision) == "abcdefghijklmn_2"
    H.DONE.clear()
    raw = "intestinal_section"
    sources = [raw, raw + "_two", raw[:16], "opening"]
    for i, source in enumerate(sources):
        begin(source, i, i+1)
        ball("iron", mat("red", (.6,.1,.1)), (0,0,1), .3)
        end()
    keys = [s["id"] for s in H.SCENES]
    assert len(set(keys)) == 4 and keys[-1] == "opening"
    assert all(H.re.fullmatch("[a-z][a-z0-9_]{0,15}", k) and os.path.isfile(os.path.join(H.OUT, k+".glb")) for k in keys)
    for i, source in enumerate(sources):
        shot("test"+str(i), i, i+1, [[0,C,P,30],[1,C,P,30]], [[0,look(bg="#dfe6e2")]], focus="iron", scene=source)
        assert H.SHOTS[-1]["scene"] == keys[i]
    for bad in [raw, "a/b", "123", "Bad", ""]:
        try: begin(bad, 4, 5)
        except ValueError as e: assert "1 to 16" in str(e)
        else: raise AssertionError("unsafe or duplicate scene id accepted")
    H.SHOTS.clear(); H.SCENES.clear(); H.DONE.clear()
    print("SCENE_ID_TEST passed")
    def film(tags=(IRON, LAB), last=(C, P, 30), more=(), light=None, first=0, **kw):
        """One made-up film of two shots; gives back its errors."""
        H.REPORT["errors"].clear(); H.SHOTS.clear(); H.SCENES.clear(); H.DONE.clear(); H.CUR = None; begin("a", 0, 6); ball("iron", mat("red", (.6, .1, .1)), (0, 0, 1), .3); end(); lk = look(bg="#dfe6e2")
        try:
            shot("a1", 0, 3.5, cam=[[first, C, P, 30], [1, C, P, 30]], look=light or [[0, lk]], focus="iron", tags=list(tags), **kw); shot("a2", 3.5, 6, cam=[[3.5, (0, -2, 1), P, 30], [5.4, *last]], look=[[3.5, lk]], focus="iron", tags=list(more)); H.finish()
        except ValueError as e: H.REPORT["errors"].append(str(e))
        return list(H.REPORT["errors"])
    def want(name, got, word=None):
        ok = not got if word is None else any(word in x for x in got); print("OK  " if ok else "FAIL", name, "" if ok else got); FAILS.extend([] if ok else [name])
    want("a good film passes", film()); up = [g for s in H.SHOTS for g in s.get("tags", [])]
    want("a name that is also the label is kept", [] if [g["t"] for g in up] == ["Iron", "Your blood"] else [up])
    film(tags=(dict(IRON, t1=3.5), LAB)); want("a name is cut to its own line", [] if max(g["t1"] for s in H.SHOTS for g in s.get("tags", []) if g["t"] == "Iron") <= 3.0 else [H.SHOTS])
    want("a missing name", film(tags=(LAB,)), "must show the name 'Iron'"); want("a name that is up too short", film(tags=(dict(IRON, t1=1.4), LAB)), "must show the name 'Iron'"); want("a name in the wrong line", film(tags=(LAB,), more=(dict(IRON, t0=4, t1=5.5),)), "must show the name 'Iron'")
    want("a name spelled another way", film(tags=(dict(IRON, t="iron"), LAB)), "must show the name 'Iron'"); want("a name fixed to a place and not to a thing", film(tags=(dict(t="Iron", at=(0, 0, 1), t0=.5, t1=2.5), LAB)), "fixed to the thing itself"); want("a name on nothing", film(tags=(dict(IRON, on="gold"), LAB)), "not an object"); want("a name far from its thing", film(tags=(dict(IRON, dx=300), LAB)), "within 260")
    want("three flashes of a name", film(tags=(dict(IRON, t0=.2, t1=.6), dict(IRON, t0=.9, t1=1.3), dict(IRON, t0=1.6, t1=2.0), LAB)), "must show the name 'Iron'")
    want("two halves of a name add up", film(tags=(dict(IRON, t0=.2, t1=.8), dict(IRON, t0=1.5, t1=2.1), LAB)))
    want("another last view", film(last=((0, -3.5, 1), P, 30)), "opening view"); want("another last lens", film(last=(C, P, 34)), "opening view")
    want("a window that flickers", film(mats={"red": [[0, "#112233"], [.6, "#445566"], [1.2, "#112233"], [1.8, "#445566"]]}), "flicker"); want("one slow change", film(mats={"red": [[0, "#112233"], [2, "#445566"]]}))
    beat = lambda key, a, b, n=8, gap=.3: [[i * gap, look(bg="#dfe6e2", **{key: b if i % 2 else a})] for i in range(n)]
    for key, a, b in (("keyi", 2.5, .4), ("hemi", 1.0, .1), ("sky", "#ffffff", "#000000"), ("ground", "#ffffff", "#000000"), ("env", 1.0, 0.0), ("lamp", 3.0, 0.0), ("keyp", (3, -3, 4), (-3, -3, 4)), ("keyc", "#ffffff", "#ff0000")): want(f"light that flickers by its {key}", film(light=beat(key, a, b)), "flicker")
    want("one fade in four steps", film(light=[[t, look(bg="#dfe6e2", keyi=k)] for t, k in ((0, 2.5), (.8, 2.0), (1.6, 1.5), (2.4, .9))])); want("a white flash", film(mats={"red": [[1, "#ffffff"], [1.1, "#000000"], [1.2, "#ffffff"]]}), "flicker"); want("one slow change of light", film(light=[[0, look(bg="#dfe6e2")], [2.5, look(bg="#203040", keyi=1.0)]]))
    want("a camera that starts before the video", film(first=-1), "before the video starts")
    def still(act=None, move=None, focus="iron", mats=None):
        """The warnings about a picture that stands still, for one 5 s scene."""
        said = []; H.warn = said.append; H.SHOTS.clear(); H.SCENES.clear(); H.DONE.clear(); H.CUR = None; begin("a", 0, 6); o = ball("iron", mat("red", (.6, .1, .1)), (0, 0, 1), .1)
        if act: q = Actor(WHO, loc=(1, 0, 0)); q.act(6, lambda t: dict(act(q, t), jaw=.2 + .1 * math.sin(t), smile=.4))
        if move: [K(o, t, loc=p) for t, p in move]
        end(); lk = look(bg="#dfe6e2"); shot("a1", 0, 6, cam=[[0, C, P, 30], [3, (0, -3, 1), P, 30], [5.5, C, P, 30]], look=[[0, lk]], focus=focus, mats=mats); H.finish(); H.warn = lambda m: None; return [x for x in said if "nothing in the picture" in x or "holds one pose" in x or "could not run" in x]
    WHO = dict(gender=.2, age=50, height=1.66, skin=(.45, .27, .18), hair=dict(colour=(.03, .02, .02), top=.03, sides=.012), clothes=[dict(kind="trousers", colour=(.05, .06, .1)), dict(kind="top", colour=(.5, .15, .1)), dict(kind="shoes", colour=(.05, .05, .05))])
    up_ = lambda q, t: dict(handR=tuple(Vector(q.restR).lerp(Vector((-.25, -.40, q.chest.z)), sm(t / .8))), palmR=("forward", "up")); busy = lambda q, t: dict(handR=(-.2 + .08 * math.sin(t * 2), -.40, q.chest.z + .05 * math.cos(t * 1.5)), palmR=("forward", "up"), spine=(.05 * math.sin(t), 0))
    want("a board that stands still is told", still(), "nothing in the picture changes"); want("a camera move is no change", still(), "camera move alone"); want("a thing that keeps moving passes", still(move=[(0, (0, 0, 1)), (2, (.2, 0, 1)), (4, (0, 0, 1.2)), (6, (0, 0, 1))])); want("a slow change of colour passes", still(mats={"red": [[0, "#112233"], [2.8, "#445566"], [5.8, "#112233"]]}))
    want("hands raised and then held are told", still(act=up_, focus="person"), "holds one pose"); want("a person who keeps acting passes", still(act=busy, focus="person")); want("a person who acts beside the thing is change enough", still(act=busy))
    LINES[0]["names"].clear(); want("the scene file cannot take a name off the list", film(tags=(LAB,)), "must show the name 'Iron'")
    print("LIBRARY TESTS", "FAILED: " + ", ".join(FAILS) if FAILS else "passed"); sys.stdout.flush(); os._exit(1 if FAILS else 0)
except Exception:
    import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
