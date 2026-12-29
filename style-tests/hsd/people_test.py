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
    # clothes: an untucked top on a wide-hipped person, short sleeves, in three poses. The first is the fault itself, with the step that puts it right switched off
    import people; from people import Look
    LOOSE = dict(WHO, gender=1.0, weight=.8, clothes=[dict(kind="trousers", colour=(.05, .06, .1), ease=.022, leg=.93), dict(kind="top", colour=(.5, .15, .1), sleeve=.5, ease=.012, drape=.015), dict(kind="shoes", colour=(.05, .05, .05), sole_colour=(.6, .6, .6))]); keep = Look.clear_of, Look.sink; WAS = WHO
    lean_ = lambda A, t: dict(spine=(.35, 0)); wide = lambda A, t: dict(footR=(-.22, 0, 0), footL=(.22, 0, 0)); high_ = lambda A, t: dict(handR=(-.25, -.25, A.eyes.z + .2), handL=(.25, -.25, A.eyes.z + .2), palmR=("up", "forward"), palmL=("up", "forward"))
    WHO = LOOSE; Look.clear_of = lambda *a: None; Look.sink = lambda *a: None; e, w, _ = run("old", lambda A: {}, lambda A: None); want("trousers through a loose top are told", w, ("come through the top",))
    TUCK = dict(LOOSE, clothes=[dict(g, tuck=True) if g["kind"] == "top" else g for g in LOOSE["clothes"]]); WHO = TUCK; e, w, _ = run("tuckold", lambda A: {}, lambda A: None); want("asking for a tucked top hides nothing", w, ("come through the top",)); Look.clear_of, Look.sink = keep
    e, w, _ = run("tucknew", lean_, lambda A: None); want("a top asked to be tucked stays outside the trousers", w, no=("come through the top", "could not run")); WHO = LOOSE
    def bare(A):
        """How much of the skin, near the hems of the top, is outside the sleeve that covers it: a hem hanging loose from its sleeve shows here."""
        L = A.L; top_ = next(p[1] for p in L.parts if p[0].startswith("top") and "band" not in p[0]); P = np.concatenate([p[1].A["p"] for p in L.parts if p[0].startswith("top") and "band" in p[0]]); E = top_.A["p"][np.unique(top_.edge())]; return max(float(np.linalg.norm(P - v, axis=1).min()) for v in E)
    import numpy as np
    for name, p in (("standing", lambda A: {}), ("leaning", lean_), ("feet apart", wide), ("arms up", high_)): e, w, A = run("worn", p, lambda A: None); want(f"a loose top stays outside the trousers, {name}", w, no=("come through the top", "could not run")); want("and the covered cloth was measured", [] if getattr(A, "covered", 0) > 50 else [str(getattr(A, "covered", 0))], no=("",))
    want("every hem of the top is sewn to its edge", [] if bare(A) < .012 else [bare(A)], no=("",)); WHO = WAS
    # feet: a thing that is too narrow, one that is wide enough, bare ground, a foot in the air. Each case also shows the share that was measured, because a check that sees nothing is silent too.
    # Several heights, because a sole and the thing under it share one height, and rounding decides which of them is met first
    def stood(name, A, **must): got = {q: [p for n, _, p, _ in A.stood if n == q] for q in ("right", "left")}; want(name, [] if all((not got[q]) if m is None else got[q] and all(m[0] <= p <= m[1] for p in got[q]) for q, m in must.items()) else [str(got)], no=("",))
    apart = lambda h: lambda A: dict(footR=(-.17, -.03, h), footL=(.17, -.03, h)); ground = lambda A: box("ground", mat("ground", (.5, .5, .5)), (-2, -2, -.05), (2, 2, 0)); scale_ = lambda half, h: lambda A: (ground(A), box("scale", mat("scale", (.8, .8, .8)), (-half, -.22, 0), (half, .16, h), .004))
    for h in (.03, .05, .11):
        e, w, A = run("narrow", apart(h), scale_(.17, h)); want(f"feet over the edges of a {h} m scale are told", w, ("right foot stands half off 'scale'",), ("left foot stands half off 'scale'",)); want("and do not stop the build", e, no=("foot",)); stood("and about half of each sole was found on it", A, right=(.2, .6), left=(.2, .6))
        e, w, A = run("broad", apart(h), scale_(.27, h)); want(f"feet well on a {h} m scale pass", w, no=("foot stands", "could not run")); stood("and the whole of each sole was found on it", A, right=(1, 1), left=(1, 1))
    e, w, A = run("floor", lambda A: {}, ground); want("feet on the ground pass", w, no=("foot stands", "could not run")); stood("and the whole of each sole was found on the ground", A, right=(1, 1), left=(1, 1)); want("the person is back in view after the check", [o.name for o in A.objs if o.hide_viewport], no=("",))
    e, w, A = run("air", lambda A: dict(footR=(-.1, -.2, .25)), ground); want("a lifted foot passes", w, no=("foot stands", "could not run")); stood("and only the other foot was found on the ground", A, right=None, left=(1, 1))
    # hands: thrown up in a blink, or raised as a person does
    raise_ = lambda long: lambda A, t: dict(handR=tuple(Vector(A.restR).lerp(Vector((-.25, -.40, A.chest.z)), sm(t / long))), palmR=("forward", "up"))
    e, w, _ = run("thrown", raise_(.25), lambda A: None, seconds=1.2); want("a hand thrown into place is told", w, ("right hand is thrown",), no=("left hand is thrown",)); e, w, _ = run("raised", raise_(.9), lambda A: None, seconds=1.2); want("a hand raised in 0.9 s passes", w, no=("thrown", "could not run"))
    print("ARM TESTS", "FAILED: " + ", ".join(FAILS) if FAILS else "passed"); H.sys.stdout.flush(); os._exit(1 if FAILS else 0)
except Exception:
    import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
