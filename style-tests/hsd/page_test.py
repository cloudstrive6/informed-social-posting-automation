"""A small made-up film for build_test.sh: names a viewer can read, on things of many shapes, and three that no viewer could read or that sit on another thing. No keys, no Claude.
  blender -b --factory-startup -P page_test.py -- assets/person_kit.npz - <scenes folder> <timeline.json to write>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
A = sys.argv.index("--") + 2; TLF = sys.argv[A + 2]; WHAT = ["Iron", "Zinc", "Gold", "Salt", "Vessel", "Gut wall", "Sunk ends", "Speck", "Nerve"]
json.dump({"dur": 2.0 * len(WHAT), "shots": [{"s": i, "lab": "Your blood", "t0": 2.0 * i, "t1": 2.0 * i + 2, "words": [[2.0 * i + .1, "It", 0]], "names": [n]} for i, n in enumerate(WHAT)]}, open(TLF, "w")); sys.argv[A] = TLF
try:
    import hsd_lib as H
    from hsd_lib import *
    for i, n in enumerate(WHAT):
        t = 2.0 * i; o = n.lower().replace(" ", "_"); begin(f"s{i}", t, t + 2); box("floor", mat("floor", (.3, .5, .4)), (-3, -1, -.4), (3, 3, 0)); m = mat("red", (.7, .1, .1))
        if n in ("Vessel", "Sunk ends"): cyl(o, m, (0, 0, 1), .15, 6 if n == "Vessel" else 1.4, rot=(0, math.pi / 2, 0))
        elif n == "Gut wall": box(o, m, (-3, 0, .1), (3, .2, 4))
        elif n == "Nerve": cyl(o, m, (1.9, 0, 1.9), .05, 3.4, rot=(0, .785, 0)); ball("other", mat("blue", (.1, .2, .7)), (.42, 0, 1.55), .3)
        else: ball(o, m, (0, 0, 1), .02 if n == "Speck" else .3)
        if n == "Sunk ends": [box(f"tissue{k}", mat(f"t{k}", (.6, .4, .4)), (x - .25, -.4, .5), (x + .25, .4, 1.5)) for k, x in enumerate((-.6, .6))]
        if n in ("Gold", "Salt"): box("wall", mat("wall", (.3, .5, .7), alpha=1 if n == "Gold" else .3), (-.8, -.7, .2), (.8, -.6, 1.8))
        end(); on = dict(on=o, dx=0, dy=130 if n == "Nerve" else 90, t0=t + .2, t1=t + 1.8)
        shot(f"p{i}", t, t + 2, cam=[[t, (0, -5, 1.2), (0, 0, .9), 30]], look=[[t, look(bg="#dfe6e2")]], focus=o, tags=[dict(on, t=n)] + ([dict(on, t="Red ball", dy=100)] if n == "Zinc" else []))
    H.finish(); sys.stdout.flush(); os._exit(1 if H.REPORT["errors"] else 0)
except Exception:
    import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
