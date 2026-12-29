"""python accept.py <box out folder> <scenes folder>: takes what the sealed build made, as data only.
Known names, ordinary files (no links), size limits, readable JSON of the right shape, and 3D files that load nothing from outside themselves. Anything else is refused."""
import json, math, os, re, stat, struct, sys
SMALL = {"shots.json": 2_000_000, "signs.json": 100_000, "person.json": 5_000, "build_report.json": 500_000}
GLB, MOST_GLB, MOST_ALL = re.compile(r"[a-z][a-z0-9_]{0,15}\.glb"), 120_000_000, 500_000_000
class Refused(Exception): pass
def take(folder, name, most):
    fd = os.open(os.path.join(folder, name), os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0))
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(f.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1: raise Refused("not an ordinary file")
        b = f.read(most + 1)
    if len(b) > most: raise Refused("too big")
    return b
def glb(b):
    """One JSON part, then at most one data part, and nothing after them. No links out, and only plain picture kinds."""
    if len(b) < 20 or b[:4] != b"glTF" or struct.unpack("<II", b[4:12]) != (2, len(b)): raise Refused("not a 3D file")
    parts, at = [], 12
    while at < len(b):
        if at + 8 > len(b): raise Refused("not a 3D file")
        n, kind = struct.unpack("<II", b[at:at + 8]); parts.append((kind, b[at + 8:at + 8 + n])); at += 8 + n
    if at != len(b) or [k for k, _ in parts] not in ([0x4E4F534A], [0x4E4F534A, 0x004E4942]): raise Refused("not a 3D file")
    def walk(x):
        if isinstance(x, dict):
            if "uri" in x: raise Refused("a 3D file points outside itself")
            for v in x.values(): walk(v)
        elif isinstance(x, list):
            for v in x: walk(v)
    d = json.loads(parts[0][1]); walk(d)
    for p in d.get("images", []):                                  # by its bytes, because a browser goes by those and not by the label
        v = d["bufferViews"][p["bufferView"]]; a = v.get("byteOffset", 0); first = parts[1][1][a:a + 8]
        if p.get("mimeType") not in ("image/png", "image/jpeg") or v.get("buffer", 0) != 0 or not (first == b"\x89PNG\r\n\x1a\n" or first[:3] == b"\xff\xd8\xff"): raise Refused("a picture kind that is not allowed")
    return d
ID, NAME, HEX = re.compile(r"[A-Za-z0-9_-]{1,16}"), re.compile(r"[A-Za-z0-9_.-]{1,63}"), re.compile(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})")
def fit(rx, what):
    def f(x):
        if not isinstance(x, str) or not rx.fullmatch(x): raise Refused(f"{what} that is not allowed")
        return x
    return f
def num(x):
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) or abs(x) > 1e5: raise Refused("a number that is not allowed")
    return x
def many(x, most, f):
    if not isinstance(x, list) or len(x) > most: raise Refused("a list that is not allowed")
    return [f(v) for v in x]
def vec(x):
    v = many(x, 3, num)
    if len(v) != 3: raise Refused("a point that is not allowed")
    return v
def pair(f):
    def g(x):
        if not isinstance(x, list) or len(x) != 2: raise Refused("a list that is not allowed")
        return [num(x[0]), f(x[1])]
    return g
colour, name, ident, scene_id = fit(HEX, "a colour"), fit(NAME, "a name"), fit(ID, "a shot name"), fit(re.compile(r"[a-z][a-z0-9_]{0,15}"), "a scene name")
def light(x): return {**{k: colour(x[k]) for k in ("bg", "keyc", "sky", "ground")}, **{k: num(x[k]) for k in ("keyi", "hemi", "lamp", "env")}, "keyp": vec(x["keyp"])}
def view(x):
    if len(x) != 4: raise Refused("a camera that is not allowed")
    return [num(x[0]), vec(x[1]), vec(x[2]), num(x[3])]
def tag(x):
    t = x["t"]
    if not isinstance(t, str) or not 0 < len(t) <= 40 or not t.isprintable(): raise Refused("a tag that is not allowed")
    return {"t": t, "at": vec(x["at"]), **({"on": name(x["on"])} if "on" in x else {}), **{k: num(x[k]) for k in ("dx", "dy", "t0", "t1") if k in x}, **({"big": 1} if x.get("big") else {})}
def shot(x):
    d = dict(id=ident(x["id"]), scene=scene_id(x["scene"]), t0=num(x["t0"]), t1=num(x["t1"]), cam=many(x["cam"], 60, view), look=many(x["look"], 60, pair(light)), focus=many(x["focus"], 60, pair(name)))
    if not d["t0"] < d["t1"] or not d["cam"] or not d["look"]: raise Refused("a shot that is not allowed")
    if "tags" in x:                                                # every tag gets its own start and end, inside its shot, so the page can show no moment the list leaves out
        for g in many(x["tags"], 20, tag):
            g["t0"], g["t1"] = round(max(d["t0"], g.get("t0", d["t0"])), 3), round(min(d["t1"], g.get("t1", d["t1"])), 3)
            if g["t0"] < g["t1"]: d.setdefault("tags", []).append(g)
    if "mats" in x: d["mats"] = {name(k): many(v, 60, pair(colour)) for k, v in x["mats"].items()}
    if "lampPos" in x: d["lampPos"] = vec(x["lampPos"])
    if x.get("to_scale") in (True, False): d["to_scale"] = x["to_scale"]
    return d
SCALE = "Simplified, not to scale"
ADVICE = "Not personal advice"
STOPPED = "the scenes file stopped with "                          # run_scenes.py's words when the scenes file broke off half way
def small_print(d, people):
    """Every shot of a scene without the person says that it is not to scale, unless the shot itself is drawn at true size. Decided here from the built files, so no one has to remember it."""
    for s in d["shots"]:
        if not s.pop("to_scale", s["scene"] in people): s["small"] = SCALE
    return d
def plan(x):
    """The plan of the film, built again field by field: only what the page needs, in shapes it expects."""
    d = dict(fps=60, scenes=many(x["scenes"], 40, lambda s: dict(id=scene_id(s["id"]), t0=num(s["t0"]))), shots=many(x["shots"], 80, shot), sounds=many(x["sounds"], 40, pair(fit(re.compile("pop|tick|thud|whoosh"), "a sound"))))
    if not d["shots"] or d["shots"][0]["t0"] > .05 or any(abs(a["t1"] - b["t0"]) > .05 for a, b in zip(d["shots"], d["shots"][1:])): raise Refused("the shots do not follow each other")
    return d
def signs(d):
    """What the page will show, worked out here from the very tags it draws and never taken from the build."""
    out = [dict(t0=g["t0"], t1=g["t1"], text=g["t"]) for s in d["shots"] for g in s.get("tags", [])]; run = None
    for s in d["shots"]:
        if "small" not in s: run = None
        elif run: run["t1"] = round(s["t1"], 3)
        else: run = dict(t0=round(s["t0"], 3), t1=round(s["t1"], 3), text=s["small"]); out.append(run)
    return out
def advice(file):
    """The advice line the page writes by itself, from the program's own timeline and never from the build, for the list of what is on screen."""
    try: a = json.load(open(file, encoding="utf-8")).get("advice")
    except Exception: return []
    return [dict(t0=round(num(a["t0"]), 3), t1=round(num(a["t1"]), 3), text=ADVICE)] if a and a.get("text") == ADVICE else []
def person(d):
    """Whether a built scene holds the person: a skin moved by the person's own bones. A model that is only called spine03 is not one."""
    at = d.get("nodes", []); return any({"spine03", "wrist.R", "head"} <= {at[j].get("name") for j in s.get("joints", []) if isinstance(j, int) and 0 <= j < len(at)} for s in d.get("skins", []))
def accept(src, dst, timeline="timeline.json"):
    names = sorted(os.listdir(src)); out = {}; total = 0; people = set()
    if len(names) > 40: raise Refused("too many files")
    for n in names:
        if n not in SMALL and not GLB.fullmatch(n): raise Refused("a file with an unknown name")
        if os.path.islink(os.path.join(src, n)): raise Refused("a link")
        b = take(src, n, SMALL.get(n, MOST_GLB)); total += len(b)
        if total > MOST_ALL: raise Refused("too much")
        if n in SMALL: b = json.dumps(json.loads(b), allow_nan=False).encode()
        else:
            if person(glb(b)): people.add(n[:-4])
        out[n] = b
    rep = json.loads(out.get("build_report.json", b"null"))
    if not isinstance(rep, dict) or any(not isinstance(rep.get(k), list) or any(not isinstance(x, str) for x in rep[k]) for k in ("errors", "warnings")): raise Refused("no readable report")
    broke = [x for x in rep["errors"] if x.startswith(STOPPED)]          # told first, so a long list never pushes it out
    rep = {"errors": [x[:600] for x in (broke + [x for x in rep["errors"] if x not in broke])[:60]], "warnings": [x[:600] for x in rep["warnings"][:60]]}; out["build_report.json"] = json.dumps(rep).encode()
    def whole():
        d = small_print(plan(json.loads(out.get("shots.json", b"null"))), people)
        if any(f"{x['id']}.glb" not in out for x in d["scenes"]) or any(x["scene"] not in {y["id"] for y in d["scenes"]} for x in d["shots"]): raise Refused("the build is not whole")
        out["shots.json"] = json.dumps(d).encode(); out["signs.json"] = json.dumps(signs(d) + advice(timeline)).encode()
    if not rep["errors"]: whole()
    else:                                                          # a faulted build may never be filmed (its errors stay in the report), but one that is whole can still be measured and looked at, so one correction gets every fault
        try:
            if broke: raise Refused("only part of the film was built")
            whole()
        except Exception: out = {"build_report.json": out["build_report.json"]}
    os.makedirs(dst, exist_ok=True)
    for n, b in out.items():
        with open(os.path.join(dst, n), "wb") as f: f.write(b)
    return rep
if __name__ == "__main__":
    src, dst = sys.argv[1:3]
    try: r = accept(src, dst); print("ACCEPTED", len(r["errors"]), "errors", len(r["warnings"]), "warnings")
    except Exception as e:
        os.makedirs(dst, exist_ok=True); [os.remove(os.path.join(dst, n)) for n in os.listdir(dst)]
        json.dump({"errors": ["the build's files were refused: " + (str(e) if isinstance(e, Refused) else "they could not be read")], "warnings": []}, open(os.path.join(dst, "build_report.json"), "w")); print("REFUSED"); sys.exit(1)
