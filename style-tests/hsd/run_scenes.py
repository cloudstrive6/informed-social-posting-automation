"""Runs one video's scenes file inside Blender and always leaves a report, even when the file fails.
  blender -b --factory-startup -P run_scenes.py -- <person_kit.npz> <timeline.json> <out_dir> <scenes.py>"""
import sys, os, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hsd_lib as H
SRC = sys.argv[sys.argv.index("--") + 1:][3]
try:
    g = {"__name__": "scenes"}; exec("from hsd_lib import *", g); exec(compile(open(SRC, encoding="utf-8").read(), "scenes.py", "exec"), g)
except Exception as e:
    tb = traceback.extract_tb(e.__traceback__); mine = [f for f in tb if f.filename == "scenes.py"]; lib = [f for f in tb if f.filename.endswith(("hsd_lib.py", "people.py"))]
    where = f"scenes.py line {mine[-1].lineno}: {mine[-1].line}" if mine else "before the scenes file ran"
    H.error(f"the scenes file stopped with {type(e).__name__}: {e} (at {where}" + (f"; inside the tool {lib[-1].name}()" if lib else "") + ")")
    if H.CUR: H.error(f"scene {H.CUR['id']} was not finished, and no later scene was built")
H.finish()
