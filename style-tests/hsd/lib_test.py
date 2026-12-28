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
    def film(tags=(IRON, LAB), last=(C, P, 30), more=(), **kw):
        """One made-up film of two shots; gives back its errors."""
        H.REPORT["errors"].clear(); H.SHOTS.clear(); H.SCENES.clear(); H.DONE.clear(); H.CUR = None; begin("a", 0, 6); ball("iron", mat("red", (.6, .1, .1)), (0, 0, 1), .3); end(); lk = look(bg="#dfe6e2")
        try:
            shot("a1", 0, 3.5, cam=[[0, C, P, 30]], look=[[0, lk]], focus="iron", tags=list(tags), **kw); shot("a2", 3.5, 6, cam=[[3.5, (0, -2, 1), P, 30], [5.4, *last]], look=[[3.5, lk]], focus="iron", tags=list(more)); H.finish()
        except ValueError as e: H.REPORT["errors"].append(str(e))
        return list(H.REPORT["errors"])
    def want(name, got, word=None):
        ok = not got if word is None else any(word in x for x in got); print("OK  " if ok else "FAIL", name, "" if ok else got); FAILS.extend([] if ok else [name])
    want("a good film passes", film()); up = [g for s in H.SHOTS for g in s.get("tags", [])]
    want("a name that is also the label is kept", [] if [g["t"] for g in up] == ["Iron", "Your blood"] else [up])
    film(tags=(dict(IRON, t1=3.5), LAB)); want("a name is cut to its own line", [] if max(g["t1"] for s in H.SHOTS for g in s.get("tags", []) if g["t"] == "Iron") <= 3.0 else [H.SHOTS])
    want("a missing name", film(tags=(LAB,)), "must show the name 'Iron'"); want("a name that is up too short", film(tags=(dict(IRON, t1=1.4), LAB)), "must show the name 'Iron'"); want("a name in the wrong line", film(tags=(LAB,), more=(dict(IRON, t0=4, t1=5.5),)), "must show the name 'Iron'")
    want("a name spelled another way", film(tags=(dict(IRON, t="iron"), LAB)), "must show the name 'Iron'"); want("a name fixed to a place and not to a thing", film(tags=(dict(t="Iron", at=(0, 0, 1), t0=.5, t1=2.5), LAB)), "fixed to the thing itself"); want("a name on nothing", film(tags=(dict(IRON, on="gold"), LAB)), "not an object"); want("a name far from its thing", film(tags=(dict(IRON, dx=300), LAB)), "within 260")
    want("two halves of a name add up", film(tags=(dict(IRON, t0=.2, t1=.8), dict(IRON, t0=1.5, t1=2.1), LAB)))
    want("another last view", film(last=((0, -3.5, 1), P, 30)), "opening view"); want("another last lens", film(last=(C, P, 34)), "opening view")
    want("a window that flickers", film(mats={"red": [[0, "#112233"], [.6, "#445566"], [1.2, "#112233"], [1.8, "#445566"]]}), "flicker"); want("one slow change", film(mats={"red": [[0, "#112233"], [2, "#445566"]]}))
    print("LIBRARY TESTS", "FAILED: " + ", ".join(FAILS) if FAILS else "passed"); sys.stdout.flush(); os._exit(1 if FAILS else 0)
except Exception:
    import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
