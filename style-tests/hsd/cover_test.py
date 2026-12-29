"""A small made-up film for build_test.sh: 2 s of a person cut to hips and legs, then 2 s of them whole. No keys, no Claude.
  blender -b --factory-startup -P cover_test.py -- assets/person_kit.npz - <scenes folder> <timeline.json to write>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
A = sys.argv.index("--") + 2; TLF = sys.argv[A + 2]
json.dump({"dur": 4.0, "shots": [{"s": i, "lab": "Your day", "t0": 2.0 * i, "t1": 2.0 * i + 2, "words": [[2.0 * i + .1, "It", 0]], **({"note": "One study.", "note_lines": ["One study."]} if i else {})} for i in range(2)], "advice": {"text": "Not personal advice", "t0": 2.0, "t1": 4.0}}, open(TLF, "w")); sys.argv[A] = TLF
try:
    import hsd_lib as H
    from hsd_lib import *
    WHO = dict(gender=.8, age=40, height=1.75, skin=(.45, .27, .18), hair=dict(colour=(.03, .02, .02), top=.03, sides=.012), clothes=[dict(kind="trousers", colour=(.05, .06, .1)), dict(kind="top", colour=(.5, .15, .1), ease=.015, drape=.02), dict(kind="shoes", colour=(.05, .05, .05))])
    begin("day", 0, 4); box("floor", mat("floor", (.3, .5, .4)), (-3, -3, -.1), (3, 3, 0)); box("wall", mat("wall", (.6, .7, .75)), (-3, 1.4, 0), (3, 1.5, 4)); A_ = Actor(WHO); A_.act(4, lambda t: dict(handR=(-.2 + .06 * math.sin(2 * t), -.4, A_.chest.z), palmR=("forward", "up"), smile=.4, jaw=.2 + .1 * math.sin(3 * t))); end()
    L = [[0, look(bg="#dfe6e2")]]; W = (0, -4.6, 1.35), (0, 0, 1.0)
    shot("legs", 0, 2, cam=[[0, (0, -2.6, .8), (0, 0, .62), 30]], look=L, focus="person"); shot("whole", 2, 4, cam=[[2, *W, 30]], look=L, focus="person")
    H.finish(); bad = [x for x in H.REPORT["errors"] if "opening view" not in x]; print(bad); sys.stdout.flush(); os._exit(1 if bad else 0)
except Exception:
    import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
