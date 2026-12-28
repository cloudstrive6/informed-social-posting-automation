"""The arm checks, each tried on a planted fault, in Blender. No keys, no Claude.
  blender -b --factory-startup -P people_test.py -- assets/person_kit.npz - <an empty folder>"""
import json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
TLF = os.path.join(tempfile.mkdtemp(), "timeline.json"); json.dump({"dur": 6.0, "shots": [{"s": 0, "lab": "Your arms", "t0": 0.0, "t1": 6.0, "words": [[.1, "It", 0]]}]}, open(TLF, "w")); sys.argv[sys.argv.index("--") + 2] = TLF
try:
    import hsd_lib as H
    from hsd_lib import *
    WHO = dict(gender=.2, age=50, height=1.66, weight=.6, muscle=.4, ancestry=dict(asian=.5, caucasian=.5), skin=(.45, .27, .18), hair=dict(colour=(.03, .02, .02), top=.03, sides=.012), clothes=[dict(kind="trousers", colour=(.05, .06, .1), ease=.015, leg=.95), dict(kind="top", colour=(.5, .15, .1), sleeve=.9, ease=.015), dict(kind="shoes", colour=(.05, .05, .05), sole_colour=(.6, .6, .6))])
    class Raw(Actor): soft = property(lambda s: False, lambda s, v: None)                 # measures only, corrects nothing
    N = [0]; H.export = lambda *a: None                 # nothing is filmed here
    def run(name, pose, things, helped=True, seconds=.5):
        """The faults and warnings of one short scene. helped=False switches the tool's own corrections off, so the measuring itself is tried."""
        N[0] += 1; H.REPORT["errors"].clear(); H.REPORT["warnings"].clear(); begin(f"s{N[0]}", 0, seconds); A = (Actor if helped else Raw)(WHO); things(A)
        if not helped: A.clear = lambda bad: None; A.settle = lambda: False; A._fixed = lambda t: dict(A.want(t) or {}); A.stretch = lambda: None
        A.act(seconds, lambda t: dict(pose(A, t) if "t" in pose.__code__.co_varnames[:pose.__code__.co_argcount] else pose(A), jaw=.2 + .2 * t, smile=.4)); end(); return list(H.REPORT["errors"]), list(H.REPORT["warnings"]), A
    def want(name, got, *parts, no=()):
        ok = all(any(all(w in x for w in p) for x in got) for p in parts) and not any(any(w in x for w in no) for x in got)
        print("OK  " if ok else "FAIL", name, "" if ok else got); FAILS.extend([] if ok else [name])
    FAILS = []; top = lambda A: A.belly.z + .02
    table = lambda thick, near: lambda A: box("table", mat("wood", (.5, .3, .2)), (-.7, -.9, top(A) - thick), (.7, near, top(A)))
    flat = lambda A, z=.024, y=-.42: dict(handR=(-.16, y, top(A) + z), handL=(.16, y, top(A) + z), palmR=("forward", "down"), palmL=("forward", "down"), gripR=.1, gripL=.1)
    reach = lambda A: dict(handR=(-.2, -.45, top(A) + .1), palmR=("forward", "down"))
    high = lambda A: A.sh["R"].z - .10; bench = lambda thick, near: lambda A: box("table", mat("wood", (.5, .3, .2)), (-.7, -.9, high(A) - thick), (.7, near, high(A))); up = lambda A: dict(handR=(-.2, -.42, high(A) + .024), handL=(.2, -.42, high(A) + .024), palmR=("forward", "down"), palmL=("forward", "down"), gripR=.1, gripL=.1)
    # the planted faults: a table so high and near that both forearms pass through its top, whatever its thickness
    e, w, _ = run("thin", up, bench(.02, .02), helped=False); want("a forearm through a 2 cm table top is found", e, ("right", "goes through 'table'"), ("left", "goes through 'table'"))
    e, w, _ = run("thick", up, bench(.10, .02), helped=False); want("a forearm through a 10 cm table top is found", e, ("right", "goes through 'table'"))
    e, w, _ = run("elbow", lambda A: {}, lambda A: box("post", mat("wood", (.5, .3, .2)), (-.5, -.12, A.sh["R"].z - A.la - .05), (-.18, .2, A.sh["R"].z - A.la + .05)), helped=False); want("an elbow inside a post is found", e, ("right", "goes through 'post'"), no=("left",))
    e, w, _ = run("hand", lambda A: dict(handR=(-.16, -.45, top(A) - .01), palmR=("forward", "down")), table(.02, -.30), helped=False); want("a hand through a thin table top is found", e, ("right hand", "'table'"))
    e, w, _ = run("finger", lambda A: dict(handR=(-.2, -.42, top(A) + .25), palmR=("forward", "down"), gripR=0), lambda A: ball("sweet", mat("red", (.8, .1, .1)), (-.194, -.492, top(A) + .228), .016), helped=False); want("a fingertip through a small thing is told", w, ("finger of the right hand", "'sweet'"))
    e, w, _ = run("wrist", lambda A: dict(handR=(-.2, -.4, A.chest.z), palmR=("back", "up")), lambda A: None, helped=False); want("a wrist bent back on itself is found", e, ("right wrist is bent",))
    e, w, _ = run("wrist", lambda A: dict(handR=(-.2, -.4, A.chest.z), palmR=("back", "up")), lambda A: None); want("and the tool straightens it", e + w, no=("bent",))
    # good poses pass, and the tool puts right what it can
    e, w, _ = run("clean", lambda A: dict(handR=(-.2, -.36, top(A) + .22), palmR=("forward", "in")), table(.04, -.30)); want("arms clear of the table pass", e + w, no=("goes through", "bent"))
    e, w, _ = run("rest", flat, table(.04, -.28)); want("hands resting on the table's edge pass", e, no=("goes through", "bent", "inside"))
    for z in (.012, 0, -.012): e, w, _ = run("low", lambda A, z=z: flat(A, z), table(.04, -.28)); want(f"a hand told to go {2.4 - 100 * z:.1f} cm too low comes up on top", e, no=("inside", "goes through"))
    for th in (.3, .75):
        for z in (0, -.02): e, w, _ = run("deep", lambda A, z=z: dict(handR=(-.2, -.36, top(A) + z), palmR=("forward", "in")), lambda A, th=th: box("table", mat("wood", (.5, .3, .2)), (-.7, -.9, top(A) - th), (.7, -.26, top(A)))); want(f"a hand told to go {-100 * z:.0f} cm into a {th} m thick table comes up", e, no=("inside", "goes through"))
    e, w, A = run("helped", up, bench(.03, -.22)); want("the tool lifts an elbow clear", e, no=("goes through",)); want("and it had something to lift", ["yes"] if A.bow["R"] else [], ("yes",))
    e, w, A = run("curled", lambda A: dict(handR=(-.16, -.42, top(A) + .03), palmR=("forward", "down")), table(.04, -.24)); want("curled fingers come up out of a thin table top", e, no=("inside", "goes through"))
    e, w, A = run("cup", lambda A: dict(handR=(-.262, -.40, top(A) + .06), palmR=("forward", "in"), gripR=.3), lambda A: (table(.04, -.24)(A), cyl("cup", mat("cup", (.8, .8, .8)), (-.20, -.42, top(A) + .05), .035, .1))); want("a hand stays round a cup", e, no=("inside", "goes through")); want("and is not pushed off it", [] if (Vector(A.fn(.3)["handR"]) - Vector((-.262, -.40, top(A) + .06))).length < .035 else [tuple(A.fn(.3)["handR"])])
    def tray(A):
        for i in range(7):
            for j in range(3): ball(f"berry{i}{j}", mat("k", (.8, .1, .1)), (-.29 + .03 * i, -.56 + .035 * j, top(A) + .238), .013)
        box("shelf", mat("wood", (.5, .3, .2)), (.02, -.30, 0), (.7, -.27, 2.2))
    slide = lambda A, t: dict(handR=(-.26 + .12 * t, -.45, top(A) + .25), palmR=("forward", "down"), gripR=0, handL=(.2, -.12 - .33 * sm((t - .6) / .3), top(A) + .25), palmL=("forward", "down"))
    e, w, _ = run("late", slide, tray, helped=False, seconds=1.2); want("a late arm fault is told after many small finger warnings", e, ("left forearm", "'shelf'"))
    both = lambda A: dict(handR=(-.2, -.45, A.belly.z + .2), handL=(.2, -.45, A.belly.z + .2), palmR=("forward", "down"), palmL=("forward", "down")); pane = lambda A: box("pane", mat("glass", (.7, .8, .9), alpha=.4), (-.7, -.30, 0), (.7, -.27, 2.2))
    e, w, _ = run("glass", both, pane, helped=False); want("arms through a see-through thing are told", w, ("see-through 'pane'",)); want("and do not stop the build", e, no=("pane",))
    post = lambda A: box("post", mat("wood", (.5, .3, .2)), (-.23, -.5, A.belly.z - .3), (-.21, -.15, A.belly.z + .6))
    e, w, _ = run("swing", lambda A, t: dict(handR=(-.45 + .45 * sm((t - .42) / .16), -.42, A.belly.z + .2), palmR=("forward", "down")), post, helped=False, seconds=1.0); want("a quick swing through a post is found", e, ("right", "'post'"))
    print("ARM TESTS", "FAILED: " + ", ".join(FAILS) if FAILS else "passed"); H.sys.stdout.flush(); os._exit(1 if FAILS else 0)
except Exception:
    import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
