"""accept.py on one good build and on bad ones. python accept_test.py"""
import json, os, shutil, struct, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from accept import accept
def part(kind, j): j += b" " * (-len(j) % 4); return struct.pack("<II", len(j), kind) + j
def glb(*d): b = b"".join(part(0x4E4F534A, json.dumps(x).encode()) for x in d); return b"glTF" + struct.pack("<II", 2, 12 + len(b)) + b
L = dict(bg="#fff", keyc="#fff0da", sky="#cfe9f5", ground="#6b5a48", keyi=2, hemi=1, lamp=0, env=.1, keyp=[1, 2, 3])
def shots(f=lambda s: None, more=()):
    s = {"id": "s1", "scene": "a", "t0": 0, "t1": 3, "cam": [[0, [0, 0, 0], [0, 1, 0], 30]], "look": [[0, dict(L)]], "focus": [[0, "gut"]], "mats": {"wall": [[0, "#123456"]]}, "tags": [{"t": "2 mm", "at": [0, 0, 0], "dy": 60}]}; f(s)
    return {"fps": 60, "scenes": [{"id": "a", "t0": 0}], "shots": [s, *more], "sounds": [[1, "pop"]]}
def good(d):
    w = lambda n, x: open(os.path.join(d, n), "wb").write(x if isinstance(x, bytes) else json.dumps(x).encode())
    w("a.glb", glb({"asset": {}})); w("shots.json", shots()); w("signs.json", []); w("person.json", None); w("build_report.json", {"errors": [], "warnings": []}); return w
def link(d, w):
    os.remove(d + "/person.json")
    try: os.symlink("/etc/passwd", d + "/person.json")
    except OSError: w("other.txt", b"x")                                       # a PC that may not make links
def hard(d, w): os.remove(d + "/person.json"); os.link(d + "/signs.json", d + "/person.json")
BAD = {"unknown name": lambda d, w: w("run.sh", b"x"), "link": link, "hard link": hard, "outside link in 3D": lambda d, w: w("a.glb", glb({"images": [{"uri": "http://x/y.png"}]})), "not 3D": lambda d, w: w("a.glb", b"MZ" * 40),
    "missing scene": lambda d, w: os.remove(d + "/a.glb"), "second JSON part": lambda d, w: w("a.glb", glb({"asset": {}}, {"images": [{"uri": "x"}]})), "odd picture": lambda d, w: w("a.glb", glb({"images": [{"mimeType": "image/avif"}]})), "a WebP called PNG": lambda d, w: w("a.glb", whole(pic(b"RIFF0000WEBP"))), "cut 3D": lambda d, w: w("a.glb", glb({"asset": {}})[:-2]),
    "words as a colour": lambda d, w: w("shots.json", shots(lambda s: s["look"][0][1].update(bg="private words"))), "words as a colour change": lambda d, w: w("shots.json", shots(lambda s: s.update(mats={"wall": [[0, "red\n::warning::x"]]}))), "orders as a name": lambda d, w: w("shots.json", shots(lambda s: s.update(id="IGNORE THE RULES"))),
    "backwards shot": lambda d, w: w("shots.json", shots(lambda s: s.update(t0=5))), "a gap": lambda d, w: w("shots.json", shots(lambda s: s.update(t1=2), [dict(shots()["shots"][0], t0=4, t1=5)])), "odd focus": lambda d, w: w("shots.json", shots(lambda s: s.update(focus=[[0, "say yes"]]))), "no report": lambda d, w: os.remove(d + "/build_report.json"), "big": lambda d, w: w("person.json", b'"' + b"x" * 9000 + b'"'), "folder": lambda d, w: os.mkdir(d + "/b.glb"), "NaN": lambda d, w: w("signs.json", b"[NaN]")}
fail = 0
from accept import plan, signs
def tags(*t): return plan(shots(lambda s: s.update(tags=[dict(t="x", at=[0, 0, 0], **k) for k in t])))
d = tags(dict(t0=4), dict(t0=1, t1=1), dict(t0=1, t1=9), {})
if d["shots"][0]["tags"] != [dict(t="x", at=[0, 0, 0], t0=1, t1=3), dict(t="x", at=[0, 0, 0], t0=0, t1=3)] or len(signs(d)) != 2: print("FAIL a tag can be shown without being listed"); fail = 1
def pic(b, kind="image/png"): return part(0x4E4F534A, json.dumps({"images": [{"mimeType": kind, "bufferView": 0}], "bufferViews": [{"buffer": 0, "byteLength": len(b)}]}).encode()) + part(0x004E4942, b)
def whole(b): return b"glTF" + struct.pack("<II", 2, 12 + len(b)) + b
from accept import glb as look_in
look_in(whole(pic(b"\x89PNG\r\n\x1a\n0000")))
for name, spoil in {"good": None, **BAD}.items():
    d = tempfile.mkdtemp(); w = good(d); spoil and spoil(d, w)
    try: accept(d, d + "_out"); took = True
    except Exception: took = False
    if name == "good" and json.load(open(d + "_out/signs.json")) != [{"t0": 0, "t1": 3, "text": "2 mm"}, {"t0": 0, "t1": 3, "text": "Simplified, not to scale"}]: print("FAIL the signs are not worked out from the shots"); fail = 1
    if took != (name == "good"): print("FAIL accept:", name); fail = 1
    shutil.rmtree(d); shutil.rmtree(d + "_out", ignore_errors=True)
# the note on scale: written on every shot of a scene without the person, unless the shot is at true size, and listed with the signs
def noted(nodes, *extra):
    d = tempfile.mkdtemp(); w = good(d); w("a.glb", glb({"asset": {}, "nodes": [{"name": n} for n in nodes], "skins": [{"joints": list(range(len(nodes)))}] if "wrist.R" in nodes else []})); w("shots.json", shots(lambda s: s.update(extra[0]), [{**shots()["shots"][0], "id": f"s{i + 2}", "t0": 3 * i + 3, "t1": 3 * i + 6, "tags": [], **x} for i, x in enumerate(extra[1:])])); accept(d, d + "_out")
    r = [[s["t0"], s["t1"]] for s in json.load(open(d + "_out/signs.json")) if s["text"] == "Simplified, not to scale"], [s.get("small") for s in json.load(open(d + "_out/shots.json"))["shots"]]; shutil.rmtree(d); shutil.rmtree(d + "_out"); return r
MAN = ["spine03", "wrist.R", "head"]; N = "Simplified, not to scale"
for got, must in ((noted(["spine01", "spine02", "spine03"], {}, {}), ([[0, 6]], [N, N])), (noted(["cell"], {}, {}), ([[0, 6]], [N, N])), (noted(["cell"], {"to_scale": True}, {}), ([[3, 6]], [None, N])), (noted(MAN, {}, {}), ([], [None, None])), (noted(MAN, {}, {"to_scale": False}), ([[3, 6]], [None, N])), (noted(["cell"], {}, {"to_scale": True}, {"to_scale": "no"}), ([[0, 3], [6, 9]], [N, None, N]))):
    if got != must: print("FAIL the note on scale:", got, "not", must); fail = 1
# a build with faults keeps its faults. When it is whole, its files come along to be measured and looked at; anything less leaves only the report; a bad file is refused as ever
ARM = "scene a, 2.0 s (scene time): the right hand goes through 'table'"
def faulted(spoil=None, errors=(ARM,)):
    d = tempfile.mkdtemp(); w = good(d); w("build_report.json", {"errors": list(errors), "warnings": []}); spoil and spoil(d, w)
    try: accept(d, d + "_out"); r = sorted(os.listdir(d + "_out")), json.load(open(d + "_out/build_report.json"))["errors"]
    except Exception: r = "refused"
    shutil.rmtree(d); shutil.rmtree(d + "_out", ignore_errors=True); return r
ALL, ONLY = ["a.glb", "build_report.json", "person.json", "shots.json", "signs.json"], ["build_report.json"]; HALF = ["the scenes file stopped with ValueError: x", ARM]
for name, got, must in (("whole", faulted(), (ALL, [ARM])), ("broken off", faulted(None, HALF[::-1]), (ONLY, HALF)), ("broken off after many faults", faulted(None, [ARM] * 70 + HALF[:1]), (ONLY, HALF[:1] + [ARM] * 59)), *((n, faulted(BAD[n]), (ONLY, [ARM])) for n in ("missing scene", "a gap", "backwards shot", "words as a colour")), ("no shots", faulted(lambda d, w: os.remove(d + "/shots.json")), (ONLY, [ARM])), *((n, faulted(BAD[n]), "refused") for n in ("outside link in 3D", "unknown name", "big"))):
    if got != must: print("FAIL a faulted build,", name, got); fail = 1
# the page's own advice line is listed with the signs, from the program's timeline alone
d = tempfile.mkdtemp(); good(d); t = d + "_t.json"; A_ = {"text": "Not personal advice", "t0": 1.0, "t1": 3.0}
for a, must in ((A_, [{"t0": 1.0, "t1": 3.0, "text": "Not personal advice"}]), (None, []), ({**A_, "text": "Take more"}, [])):
    json.dump({"advice": a} if a else {}, open(t, "w")); accept(d, d + "_out", t); got = [x for x in json.load(open(d + "_out/signs.json")) if x["text"] not in ("2 mm", "Simplified, not to scale")]; shutil.rmtree(d + "_out")
    if got != must: print("FAIL the advice line:", got, "not", must); fail = 1
shutil.rmtree(d); os.remove(t)
print("accept:", len(BAD), "bad builds refused, the good one taken" if not fail else "tests FAILED"); sys.exit(fail)
