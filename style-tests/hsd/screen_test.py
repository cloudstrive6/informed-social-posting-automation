"""screen_scenes.py on a good file and on bad ones. python screen_test.py"""
import os, subprocess, sys, tempfile
here = os.path.dirname(os.path.abspath(__file__)); HEAD = "from hsd_lib import *\nimport math\n"
def ok(body):
    f = tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8"); f.write(HEAD + body); f.close(); r = subprocess.run([sys.executable, "-I", os.path.join(here, "screen_scenes.py"), f.name], capture_output=True, text=True); os.unlink(f.name); return r.returncode == 0
assert ok("begin('a', 0, 2)\nx = math.sin(1)\nend()\n"), "a good file was refused"
BAD = ["import os", "import subprocess", "from os import system", "open('/etc/passwd')", "eval('1')", "exec('1')", "__import__('os')", "().__class__", "bpy.ops.object.text_add()", "bpy.data.curves.new('a', 'FONT')", "bpy.data.texts", "bpy.data.fonts", "bpy.ops.wm.save_as_mainfile(filepath='x')", "getattr(bpy, 'x')", "bpy.app.handlers", "json.dump(1, 2)", "PERSON", "error('x')", "import socket", "globals()", "bpy.utils"]
through = [b for b in BAD if ok(b + "\n")]; print("screen tests passed" if not through else "FAIL screen let through: " + "; ".join(through)); sys.exit(bool(through))
