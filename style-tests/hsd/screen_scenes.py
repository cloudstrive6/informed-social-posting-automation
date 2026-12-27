"""Reads a scenes file written by the model before anything runs it. It may only do geometry: no files, no network, no other programs.
  python screen_scenes.py scenes.py  -> exit 0 and "SCREEN_OK", or exit 1 and the reasons."""
import ast, sys
ALLOW_IMPORT = {"math", "random", "mathutils", "bpy"}
BAD_NAME = {"open", "exec", "eval", "compile", "__import__", "getattr", "setattr", "delattr", "globals", "locals", "vars", "input", "breakpoint", "memoryview", "os", "sys", "subprocess", "socket", "shutil", "pathlib", "importlib", "builtins", "ctypes", "runpy", "finish", "export", "reset", "REPORT", "ARGS", "OUT", "PERSON", "TLP", "json", "SHOTS", "SCENES", "DONE", "error", "warn", "Look", "design_facts"}
OPS = {"mesh", "object", "transform", "curve"}
DATA = {"objects", "meshes", "materials", "collections", "curves", "armatures", "actions", "lights", "node_groups"}
BAD_ATTR = {"app", "utils", "path", "driver_add", "driver_namespace", "handlers", "timers", "msgbus", "types", "props", "save", "write", "pack", "unpack", "load", "reload", "user_remap", "filepath", "filepath_raw", "library", "preferences", "window_manager", "evaluated_depsgraph_get_python", "text_add", "fonts", "texts", "font", "body", "images", "sounds", "scripts", "facts", "convert"}
BAD_TEXT = {"FONT", "TEXT", "SURFACETEXT"}   # letters are never modelled: signs go through tags, where they are listed and checked
BAD_KW = {"filepath", "directory", "filename", "files", "check_existing"}
def chain(n):
    out = []
    while isinstance(n, ast.Attribute): out.append(n.attr); n = n.value
    return ([n.id] if isinstance(n, ast.Name) else ["?"]) + out[::-1]
def screen(src):
    out = []
    try: tree = ast.parse(src)
    except SyntaxError as e: return [f"line {e.lineno}: not valid Python: {e.msg}"]
    for n in ast.walk(tree):
        ln = getattr(n, "lineno", 0)
        if isinstance(n, ast.Import):
            for a in n.names:
                if a.name.split(".")[0] not in ALLOW_IMPORT or a.asname: out.append(f"line {ln}: import {a.name} is not allowed")
        elif isinstance(n, ast.ImportFrom):
            if n.module == "hsd_lib" and [a.name for a in n.names] == ["*"]: continue
            if (n.module or "").split(".")[0] not in ALLOW_IMPORT or any(a.asname for a in n.names): out.append(f"line {ln}: from {n.module} import is not allowed")
        elif isinstance(n, ast.Name) and n.id in BAD_NAME: out.append(f"line {ln}: the name {n.id} is not allowed")
        elif isinstance(n, ast.Attribute):
            c = chain(n)
            if n.attr.startswith("_") or n.attr in BAD_ATTR: out.append(f"line {ln}: .{n.attr} is not allowed")
            if c[:2] == ["bpy", "ops"] and len(c) > 2 and c[2] not in OPS: out.append(f"line {ln}: bpy.ops.{c[2]} is not allowed (only {sorted(OPS)})")
            if c[:2] == ["bpy", "data"] and len(c) > 2 and c[2] not in DATA: out.append(f"line {ln}: bpy.data.{c[2]} is not allowed")
            if c[0] == "bpy" and len(c) > 1 and c[1] not in ("ops", "data", "context"): out.append(f"line {ln}: bpy.{c[1]} is not allowed")
        elif isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "bpy" for t in n.targets): out.append(f"line {ln}: bpy may not be renamed")
        elif isinstance(n, ast.keyword) and n.arg in BAD_KW: out.append(f"line {getattr(n.value, 'lineno', 0)}: the argument {n.arg} is not allowed")
        elif isinstance(n, ast.Constant) and n.value in BAD_TEXT and isinstance(n.value, str): out.append(f"line {ln}: text objects are not allowed; use a tag")
        elif isinstance(n, ast.Constant) and isinstance(n.value, str) and ("://" in n.value or "\\" in n.value or n.value.startswith(("/", "~", ".."))): out.append(f"line {ln}: a path or address in a string is not allowed")
    if len(src) > 120000: out.append("the file is over 120,000 characters")
    return sorted(set(out))[:20]
if __name__ == "__main__":
    bad = screen(open(sys.argv[1], encoding="utf-8").read())
    print("SCREEN_OK" if not bad else "SCREEN_FAIL\n" + "\n".join(bad)); sys.exit(1 if bad else 0)
