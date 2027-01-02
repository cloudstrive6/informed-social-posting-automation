"""Tools for the Hero Science Diorama style: shapes, materials, keyframes, the one everyday person, a cut-open tube,
scene and shot records, and the checks every video must pass. No story lives here: each video's places, props, acting
and cameras are written new for its script, in its own scenes file, which run_scenes.py runs inside Blender (no screen).
Units are metres, z is up, the viewer looks along +y (so -y is toward the camera). Times are seconds."""
import bpy, sys, math, json, os, time, re
from mathutils import Vector, Matrix, Quaternion, noise
T00 = time.time()
ARGS = sys.argv[sys.argv.index("--") + 1:]
PERSON, TLP, OUT = ARGS[:3]
os.makedirs(OUT, exist_ok=True)
TL = json.load(open(TLP, encoding="utf-8")); WORDS = [w for s in TL["shots"] for w in s["words"]]; DUR = float(TL["dur"])
LINES = [dict(t0=float(s["t0"]), t1=float(s["t1"]), text=" ".join(w[1] for w in s["words"]), note=s.get("note"), lab=s["lab"], names=list(s.get("names", []))) for s in TL["shots"]]
_LINES = [dict(x, names=tuple(x["names"])) for x in LINES]                     # what is checked; the scene file only ever holds LINES
FPS = 30
REPORT = dict(errors=[], warnings=[])
def error(msg): REPORT["errors"].append(str(msg)); print("CHECK_ERROR", msg)
def warn(msg): REPORT["warnings"].append(str(msg)); print("CHECK_WARN", msg)
def at(word, n=0):
    """Time the narrator starts saying `word` (its n-th use, counted from 0)."""
    hits = [w[0] for w in WORDS if w[1].lower() == str(word).lower()]
    if n >= len(hits): raise KeyError(f"the narrator never says '{word}' (use {n}); the words are: {' '.join(w[1] for w in WORDS)}")
    return hits[n]
sm = lambda k: (lambda x: x * x * (3 - 2 * x))(min(1.0, max(0.0, k)))
def pw(t, keys):
    """Smooth piecewise value through (time, value) keys; values are numbers or tuples."""
    if t <= keys[0][0]: return keys[0][1]
    for (t0, a), (t1, b) in zip(keys, keys[1:]):
        if t <= t1:
            k = sm((t - t0) / max(1e-6, t1 - t0))
            return a + (b - a) * k if not isinstance(a, (tuple, list)) else tuple(x + (y - x) * k for x, y in zip(a, b))
    return keys[-1][1]
def bump(t, c, w=0.08): return math.exp(-((t - c) / w) ** 2)

# ------------------------------------------------------------------ shapes, materials, keyframes
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = FPS
def mat(name, rgb, rough=0.6, metal=0.0, alpha=1.0, emit=0.0):
    if name in bpy.data.materials: return bpy.data.materials[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; b.inputs["Alpha"].default_value = alpha
    if emit: b.inputs["Emission Color"].default_value = (*rgb, 1); b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        try: m.surface_render_method = "BLENDED"
        except Exception: pass
        try: m.blend_method = "BLEND"
        except Exception: pass
    return m
def fin(o, m, name, smooth=True):
    o.name = name; o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
def settle(o):
    """Put an object's size and turn into the shape itself, so scale 1 and rotation 0 always mean "as made". A lump that kept its
    7 cm as object scale grew to a metre when a scenes file keyed scale=1 on it, and filled the screen twice."""
    e = o.rotation_euler.to_matrix().to_4x4(); o.data.transform(e @ Matrix.Diagonal((*o.scale, 1))); o.scale = (1, 1, 1); o.rotation_euler = (0, 0, 0); o.data.update(); return o
def box(name, m, lo, hi, bevel=0.0):
    c = [(a + b) / 2 for a, b in zip(lo, hi)]; bpy.ops.mesh.primitive_cube_add(size=1, location=c); o = bpy.context.object; o.scale = [b - a for a, b in zip(lo, hi)]
    bpy.ops.object.transform_apply(scale=True)
    if bevel: mo = o.modifiers.new("b", "BEVEL"); mo.width = bevel; mo.segments = 3
    return fin(o, m, name, False)
def cyl(name, m, loc, r, depth, rot=(0, 0, 0), verts=40, r2=None, fill="NGON"):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=loc, rotation=rot, end_fill_type=fill)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=depth, vertices=verts, location=loc, rotation=rot, end_fill_type=fill)
    return fin(bpy.context.object, m, name)
def torus(name, m, loc, R, r, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=48, minor_segments=12, location=loc, rotation=rot); return fin(bpy.context.object, m, name)
def ball(name, m, loc, r, scale=(1, 1, 1), segs=24):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=segs, ring_count=max(8, segs // 2), location=loc); o = fin(bpy.context.object, m, name); o.scale = scale; return settle(o)
def disc(name, m, loc, r, scale=(1, 1, 1), verts=48):
    bpy.ops.mesh.primitive_circle_add(radius=r, vertices=verts, fill_type="NGON", location=loc); o = fin(bpy.context.object, m, name, False); o.scale = scale; return settle(o)
def lump(name, r, seed, m, loc=(0, 0, 0), rough=0.28):
    """An uneven rounded lump (food, a stone, a clot...). `seed` changes its shape."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1, location=loc); o = bpy.context.object
    for v in o.data.vertices:
        n = noise.noise(v.co * 1.6 + Vector((seed * 3.1, seed * 1.7, seed))); v.co = v.co * (1 + rough * n) * Vector((1.0, 0.92, 0.84))
    o.scale = (r, r, r); o.rotation_euler = (seed * 1.3, seed * 2.1, seed * 0.7)
    return settle(fin(o, m, name))
def mesh(name, m, verts, faces, smooth=True):
    """Any shape you design: verts [(x,y,z)], faces [(i,j,k[,l])]. `m` is one material or a list (then set polygon.material_index yourself)."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces]); me.update()
    for x in (m if isinstance(m, (list, tuple)) else [m]): me.materials.append(x)
    for p in me.polygons: p.use_smooth = smooth
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o
def group(name, parts, loc=None):
    """An empty that carries `parts`, so they move, turn and scale as one thing."""
    e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e)
    if loc is not None: e.location = loc
    bpy.context.view_layer.update()
    for p in parts:
        w = p.matrix_world.copy(); p.parent = e; p.matrix_world = w
    bpy.context.view_layer.update(); return e
def K(o, t, loc=None, rot=None, scale=None):
    """Key an object at scene time t. To hide a thing, key scale 0.0005 (never 0)."""
    f = t * FPS
    if loc is not None: o.location = loc; o.keyframe_insert("location", frame=f)
    if rot is not None: o.rotation_euler = rot; o.keyframe_insert("rotation_euler", frame=f)
    if scale is not None: o.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale; o.keyframe_insert("scale", frame=f)
def linear(o):
    if o.animation_data and o.animation_data.action:
        for fc in o.animation_data.action.fcurves:
            for kp in fc.keyframe_points: kp.interpolation = "LINEAR"
def _settle_modifiers():
    """Bake bevels and the like into the shapes; the exporter can then keep the faces' expressions."""
    dg = bpy.context.evaluated_depsgraph_get()
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or not o.modifiers or any(m.type == "ARMATURE" for m in o.modifiers): continue
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = me
def export(name, dur):
    _settle_modifiers()
    sc = bpy.context.scene; sc.frame_start = 0; sc.frame_end = int(math.ceil(dur * FPS)) + 1
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", export_animations=True, export_animation_mode="SCENE", export_frame_range=True,
                              export_force_sampling=True, export_apply=False, export_yup=True, export_skins=True, export_morph_normal=False, export_def_bones=False, export_optimize_animation_size=True, export_cameras=False)
    size = os.path.getsize(os.path.join(OUT, name + ".glb")); print("SCENE_OK", name, size, "bytes", round(time.time() - T00, 1), "s")
    if size > 30e6: error(f"scene {name}: the file is {size / 1e6:.0f} MB, over 30 MB; use fewer or simpler shapes")

# ------------------------------------------------------------------ the person: people.py makes a new one from each script's own design
def chew(t, t0, n=6, gap=0.26, amp=0.11):
    """Jaw value for n chews starting at t0."""
    v = 0.0
    for i in range(n): v = max(v, (amp - i * 0.012) * bump(t, t0 + i * gap, 0.07))
    return v

# ------------------------------------------------------------------ a cut-open tube (any organ, pipe or vessel you design)
def _cr(p0, p1, p2, p3, t): return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
class Tube:
    """A tube cut in half toward the viewer, so its inside shows. You design the path and widths; this only does the geometry.
    ctrl: [((x, z), radius), ...] along the centreline, from u=0 (first point) to u=1 (last). wall: wall thickness.
    rings: [dict(u=0.66, extra=0.10, width=0.028, colour=(r,g,b))] thick muscle rings in the wall (their own colour).
    folds: (amount, u0, u1) ripples on the inner wall between u0 and u1. Colours: inner, outer, rim (the cut edge).
    If rig=True the wall can squeeze: see squeeze()."""
    def __init__(self, name, ctrl, inner, outer, rim, wall=0.075, rings=(), folds=(0.05, 0.14, 0.6), rig=True, seg=144, rs=22, nb=19):
        self.name, self.ctrl, self.wall, self.rings, self.seg, self.nb = name, [((float(p[0]), float(p[1])), float(r)) for p, r in ctrl], wall, [{**dict(extra=0.10, width=0.028, colour=(0.80, 0.24, 0.30)), **r} for r in rings], seg, nb
        V, F, FM, W = [], [], [], []; amt, f0, f1 = folds
        ringg = lambda u: sum(r["extra"] * math.exp(-((u - r["u"]) / r["width"]) ** 2) for r in self.rings)
        for layer in (0, 1):
            for i in range(seg + 1):
                u = i / seg; p, r, tg, n = self.frame(u); env = sm((u - f0) / 0.1) * (1 - sm((u - f1) / 0.08))
                for j in range(rs + 1):
                    th = math.pi * j / rs; rr = r * (1 + amt * env * math.sin(th * 9 + u * 30)) if layer == 0 else r + wall + ringg(u)
                    V.append(p + rr * (math.cos(th) * n + math.sin(th) * Vector((0, 1, 0)))); W.append(u)
        idx = lambda layer, i, j: layer * (seg + 1) * (rs + 1) + i * (rs + 1) + j
        def ring_at(u):
            for k, r in enumerate(self.rings):
                if abs(u - r["u"]) < r["width"] * 1.4: return 3 + k
            return None
        for i in range(seg):
            mus = ring_at((i + 0.5) / seg)
            for j in range(rs):
                F.append((idx(0, i, j), idx(0, i + 1, j), idx(0, i + 1, j + 1), idx(0, i, j + 1))); FM.append(mus or 0)
                F.append((idx(1, i, j), idx(1, i, j + 1), idx(1, i + 1, j + 1), idx(1, i + 1, j))); FM.append(mus or 1)
            for j in (0, rs):
                F.append((idx(0, i, j), idx(1, i, j), idx(1, i + 1, j), idx(0, i + 1, j))); FM.append(mus or 2)
        mats = [mat(name + "_inner", inner, 0.55), mat(name + "_outer", outer, 0.5), mat(name + "_rim", rim, 0.5)] + [mat(f"{name}_ring{k}", r["colour"], 0.45) for k, r in enumerate(self.rings)]
        self.obj = o = mesh(name, mats, V, F)
        for p, m in zip(o.data.polygons, FM): p.material_index = m
        self.root = o; self.arm = None; self._fold_check()
        if rig:
            arm = bpy.data.armatures.new(name + "_rig"); ao = bpy.data.objects.new(name + "_rig", arm); bpy.context.scene.collection.objects.link(ao)
            bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = ao; ao.select_set(True); bpy.ops.object.mode_set(mode="EDIT")
            for k in range(nb):
                p, r, tg, n = self.frame(k / (nb - 1)); b = arm.edit_bones.new(f"s{k:02d}"); b.head = p; b.tail = p + tg * 0.12; b.align_roll(Vector((0, 1, 0)))
            bpy.ops.object.mode_set(mode="OBJECT")
            groups = [o.vertex_groups.new(name=f"s{k:02d}") for k in range(nb)]
            for vi, u in enumerate(W):
                x = u * (nb - 1); k = min(nb - 2, int(x)); f = x - k; groups[k].add([vi], 1 - f, "REPLACE"); groups[k + 1].add([vi], f, "REPLACE")
            o.parent = ao; mo = o.modifiers.new("arm", "ARMATURE"); mo.object = ao
            for pb in ao.pose.bones: pb.rotation_mode = "QUATERNION"
            self.arm = self.root = ao
        if CUR: CUR["tubes"].append(self)
    def _spline(self, u):
        C = self.ctrl; n = len(C) - 1; x = min(n - 1e-6, max(0.0, u * n)); i = int(x); t = x - i; idx = [max(0, i - 1), i, i + 1, min(n, i + 2)]
        P = [Vector(C[j][0]) for j in idx]; R = [C[j][1] for j in idx]
        return _cr(P[0], P[1], P[2], P[3], t), max(0.02, _cr(R[0], R[1], R[2], R[3], t))
    def frame(self, u):
        """Centre, inner radius, direction of travel and side direction at u (0 to 1)."""
        p, r = self._spline(u); a, _ = self._spline(max(0, u - 0.004)); b, _ = self._spline(min(1, u + 0.004)); tg = (b - a).normalized()
        return Vector((p.x, 0, p.y)), r, Vector((tg.x, 0, tg.y)), Vector((-tg.y, 0, tg.x))
    def pos(self, u, side=0.0, y=0.16, lift=0.0):
        """A point inside the tube at u: side -1 to 1 across it, y metres in front of the cut plane."""
        p, r, tg, n = self.frame(u); return p + n * side * r + Vector((0, y, lift))
    def _fold_check(self):
        bad = []
        for i in range(2, self.seg - 2):
            u = i / self.seg; a, b, c = (self.frame(u + d / self.seg)[0] for d in (-2, 0, 2)); r = self.frame(u)[1] + self.wall
            ab, bc, ca = (b - a).length, (c - b).length, (a - c).length; area = (b - a).cross(c - a).length / 2
            if area > 1e-9 and ab * bc * ca / (4 * area) < r * 0.9: bad.append(u)
        if bad: warn(f"tube {self.name}: it bends more tightly than its own width near u={bad[0]:.2f} to {bad[-1]:.2f}, so the wall folds through itself and shows a jagged notch. Open the bend out or make the tube thinner there")
    def squeeze(self, dur, waves=(), rings=None, step=2):
        """waves: (t0, t1, u0, u1, depth, width): a squeeze of the wall that travels from u0 to u1 between t0 and t1 (depth 0 to 0.7).
        rings: {ring index: [(time, opening), ...]}, opening 1.0 = as built, 0.4 = shut tight, 1.5 = wide."""
        n = int(math.ceil(dur * FPS)) + 1; rb = {round(r["u"] * (self.nb - 1)): list((rings or {}).get(k, [(0, 1.0)])) for k, r in enumerate(self.rings)}
        for f in list(range(0, n, step)) + [n]:
            t = f / FPS
            for k, pb in enumerate(self.arm.pose.bones):
                u = k / (self.nb - 1); s = 1.0
                for t0, t1, u0, u1, depth, width in waves:
                    if t0 - 0.25 < t < t1 + 0.25:
                        c = u0 + (u1 - u0) * min(1, max(0, (t - t0) / max(1e-6, t1 - t0))); s *= 1 - depth * sm((t - t0 + 0.25) / 0.25) * (1 - sm((t - t1) / 0.25)) * math.exp(-((u - c) / width) ** 2)
                for kb, keys in rb.items():
                    if k == kb: s *= pw(t, keys)
                    elif abs(k - kb) == 1: s *= 1 + (pw(t, keys) - 1) * 0.35
                pb.scale = (s, 1, s); pb.keyframe_insert("scale", frame=f)
    def liquid(self, level, colour, u0=0.15, u1=0.65, alpha=0.3, name=None):
        """A liquid seen in the cut: the inside of the tube below height `level` (z), between u0 and u1."""
        V, F = [], []
        def clip(poly):
            out = []
            for a, b in zip(poly, poly[1:] + poly[:1]):
                ia, ib = a.z <= level, b.z <= level
                if ia: out.append(a)
                if ia != ib: k = (level - a.z) / (b.z - a.z); out.append(a + (b - a) * k)
            return out
        for i in range(int(self.seg * u0), int(self.seg * u1)):
            q = []
            for u, sgn in ((i / self.seg, -1), (i / self.seg, 1), ((i + 1) / self.seg, 1), ((i + 1) / self.seg, -1)):
                p, r, tg, n = self.frame(u); q.append(p + n * sgn * r * 0.985)
            c = clip(q)
            if len(c) >= 3: b = len(V); V += c; F.append(tuple(range(b, b + len(c))))
        if not F: warn(f"tube {self.name}: the liquid level {level} is below the tube, so nothing shows"); F, V = [(0, 1, 2)], [Vector((0, 0, 0)), Vector((0.001, 0, 0)), Vector((0, 0, 0.001))]
        nm = name or self.name + "_liquid"; return mesh(nm, mat(nm, colour, 0.2, alpha=alpha), V, F, smooth=False)
    def keep_inside(self, o, r):
        """Say that object `o` (radius r) is meant to stay inside this tube. The build then reports any moment it passes through the wall."""
        if CUR: CUR["inside"].append((o, self, float(r)))
        return o

# ------------------------------------------------------------------ scenes, shots and the checks
SCENES, SHOTS, DONE = [], [], {}
CUR = None
LOOK_KEYS = ("bg", "keyc", "keyi", "hemi", "sky", "ground", "lamp", "keyp", "env")
HEX = re.compile(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})")
def look(bg, keyc="#fff0da", keyi=2.5, hemi=1.0, sky="#cfe9f5", ground="#6b5a48", lamp=0.0, keyp=(2.4, -3.2, 4.6), env=0.14):
    """The light of a shot. bg: sky/backdrop colour. keyc, keyi: colour and strength of the main light, which shines from direction keyp
    (so -y, +z is from the camera side, above). hemi, sky, ground: soft fill from above and below. lamp: strength of one warm point lamp at the shot's lampPos. env: reflections."""
    for c in (bg, keyc, sky, ground):
        if not isinstance(c, str) or not HEX.fullmatch(c): raise ValueError(f"look(): colours are written as '#rrggbb', not {c!r}")
    return dict(bg=bg, keyc=keyc, keyi=keyi, hemi=hemi, sky=sky, ground=ground, lamp=lamp, keyp=tuple(keyp), env=env)
def _rgb(c): c = c[1:]; c = "".join(x * 2 for x in c) if len(c) == 3 else c; return [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
def _light(b): return _rgb(b["bg"]) + _rgb(b["keyc"]) + _rgb(b["sky"]) + _rgb(b["ground"]) + [b["keyi"] / 2.5, b["hemi"], b["lamp"] / 2, b["env"]] + list(Vector(b["keyp"]).normalized())
def _turns(keys):
    """When a light or colour turns: the time of each change that is not just more of the change before it, so one slow fade in many steps is one change."""
    out, was, at_ = [], None, keys[0][1] if keys else None
    for t, v in keys[1:]:
        d = [b - a for a, b in zip(at_, v)]
        if math.sqrt(sum(x * x for x in d)) < .06: continue            # too little to see; it adds up until it can be seen
        if was is None or sum(a * b for a, b in zip(d, was)) <= 0: out.append(float(t))
        was, at_ = d, v
    return out
def _scene_key(source):
    rule = "Use a unique scene id of 1 to 16 characters, starting with a lowercase letter, then lowercase letters, digits or _."
    if not isinstance(source, str) or not re.fullmatch(r"[a-z][a-z0-9_]*", source):
        raise ValueError(f"Invalid scene id. {rule}")
    if any(s["source_id"] == source for s in DONE.values()):
        raise ValueError(f"Duplicate scene id '{source[:48]}'. {rule}")
    # Only shorten internal export keys. A later source may itself equal a prior short key.
    key = source[:16]
    i = 0
    while key in DONE:
        i += 1
        suffix = "_" + str(i)
        key = source[:16-len(suffix)] + suffix
    if key != source:
        print("SCENE_ID_REPAIRED", len(source), "characters to", key, "(16-character maximum)")
    return key

def begin(sid, t0, t1):
    """Start a new empty scene that plays from video time t0 to t1. Returns its length. Inside a scene, every keyframe time is scene time (0 = t0)."""
    global CUR
    source = sid
    sid = _scene_key(source)
    if not (0 <= t0 < t1 <= DUR + 0.5): raise ValueError(f"scene {sid}: times {t0} to {t1} are outside the video (0 to {DUR})")
    reset(); CUR = dict(id=sid, source_id=source, t0=float(t0), dur=float(t1) - float(t0), actors=[], inside=[], tubes=[], names=set()); return CUR["dur"]
def local(t):
    """Video time to this scene's time."""
    return t - CUR["t0"]
def _check_inside():
    sc = bpy.context.scene; n = int(CUR["dur"] * FPS)
    for o, tube, r in CUR["inside"]:
        cl = [(u / 240, *tube.frame(u / 240)[:2]) for u in range(241)]; hits = []
        for f in range(0, n + 1, 3):
            sc.frame_set(f); bpy.context.view_layer.update(); M = o.matrix_world; p = M.translation
            if max(M.to_scale()) * 1.0 < 0.005: continue
            best = min(cl, key=lambda c: (c[1].x - p.x) ** 2 + (c[1].z - p.z) ** 2); d = math.hypot(best[1].x - p.x, best[1].z - p.z)
            if d > best[2] + 0.15 * r: hits.append(f / FPS)
        if hits: warn(f"scene {CUR['id']}: '{o.name}' passes through the wall of tube {tube.name} at {hits[0]:.1f} s to {hits[-1]:.1f} s (scene time, {len(hits)} samples). Keep its path inside: use tube.pos(u, side) with |side| under about {max(0.1, 1 - r / max(0.05, min(c[2] for c in cl))):.1f}, and never let it pass a ring that is shut")
    sc.frame_set(0)
def _still():
    """For each fifth of a second of the scene: does any thing move by itself? The person is measured apart."""
    n = int(CUR["dur"] * 5) + 1; go = [False] * n; mine = {o.name for A in CUR["actors"] for o in list(A.objs) + [A.rig]}
    for o in bpy.data.objects:
        if o.name in mine: continue
        for a in (o.animation_data, getattr(getattr(o.data, "shape_keys", None), "animation_data", None), getattr(o.data, "animation_data", None)):
            for c in (a.action.fcurves if a and a.action else ()):
                v = [c.evaluate(i / 5 * FPS) for i in range(n + 1)]; least = {"location": .004, "scale": .015}.get(c.data_path, .01)
                for i in range(n): go[i] = go[i] or abs(v[i + 1] - v[i]) > least
    return go
def _runs(go):
    """The longest stretch with no True in it: (first, how many)."""
    best = (0, 0); a = 0
    for i, g in enumerate(list(go) + [True]):
        if g: best = max(best, (a, i - a), key=lambda x: x[1]); a = i + 1
    return best
STILL_PERSON, STILL_ALL = 2.0, 3.0
def _check_moves(s, S):
    """The person keeps acting while the shot is about them, and no picture stands still for long."""
    a, b = s["t0"] - S["t0"], s["t1"] - S["t0"]; M = [m for m in S.get("moves") or [] if a - .01 <= m[0] <= b + .01]; dt = (M[-1][0] - M[0][0]) / (len(M) - 1) if len(M) > 1 else 1; w = max(1, round(.2 / dt)); body = [any((M[min(len(M) - 1, i + w)][1][k] - M[max(0, min(i, len(M) - 1 - w))][1][k]).length > .010 for k in M[i][1]) for i in range(len(M) - 1)]      # at least 1 cm in a fifth of a second
    who = "person" in [n for _, n in s["focus"]] and S.get("person")
    if who and body:
        i, n = _runs(body)
        if n * dt > STILL_PERSON: warn(f"shot {s['id']}: the person holds one pose for {n * dt:.1f} s from {S['t0'] + M[i][0]:.1f} s (video time). A pose is reached and then lived in: let the hands finish a job with the thing they touch, the weight shift, the head follow what happens. Nobody lifts their hands and waits")
    k0, k1 = int(a * 5), max(int(a * 5) + 1, int(b * 5)); go = list(S.get("still") or [])[max(0, k0):k1]
    for i in range(len(go)):
        t = max(0, k0) / 5 + i / 5; go[i] = go[i] or any(g for g, m in zip(body, M) if t - .01 <= m[0] < t + .2) or any(x[0] <= S["t0"] + t + .2 and y[0] >= S["t0"] + t and x[1] != y[1] for v in (s.get("mats") or {}).values() for x, y in zip(v, v[1:]))
    i, n = _runs(go)
    if n / 5 > STILL_ALL: warn(f"shot {s['id']}: nothing in the picture changes for {n / 5:.1f} s from {S['t0'] + max(0, k0) / 5 + i / 5:.1f} s (video time); a camera move alone does not count. Let the thing the line is about do what the line says, or cut sooner")
def end():
    """Finish the scene: bake the acting, check it, and save it."""
    global CUR
    sid = CUR["id"]
    for A in CUR["actors"]: A.check(sid); A.bake(); CUR["moves"] = A.places() if A.samples else []
    CUR["still"] = _still()
    try: _check_inside()
    except Exception as e: warn(f"scene {sid}: the inside-the-tube check could not run ({e})")
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    if tris > 600000: error(f"scene {sid}: {tris} faces is too heavy to draw; stay under 600,000")
    bad = [o.name for o in bpy.data.objects if not re.fullmatch(r"[A-Za-z0-9_.\-]+", o.name)]
    if bad: error(f"scene {sid}: object names may only use letters, digits and _ (found {bad[:4]})")
    export(sid, CUR["dur"]); CUR["names"] = {o.name for o in bpy.data.objects}; CUR["person"] = bool(CUR["actors"])
    SCENES.append(dict(id=sid, t0=CUR["t0"])); DONE[sid] = CUR; CUR = None
def shot(id, t0, t1, cam, look, lab=None, focus=None, tags=(), mats=None, note=None, lampPos=None, scene=None, to_scale=None):
    """One camera shot, in video time. The label pill and the small print come from the script by themselves (lab and note given here are ignored). cam: [[t, (x,y,z) camera, (x,y,z) looks at, lens angle], ...] (two or more keys make a move; lens 30 is normal).
    look: [[t, look(...)], ...]. focus: the name of the object this shot is about, or "person", or [[t, name], ...].
    tags: [dict(t="2 mm", at=(x,y,z), dx=0, dy=60, t0=.., t1=.., big=1)] small signs pinned to a point. mats: {material name: [[t, "#colour"], ...]} colour changes.
    lampPos: where the warm lamp is. to_scale: "Simplified, not to scale" is written by itself on every shot of a scene without the person; False writes it on a shot with the person too (a cut-open body part beside them), True leaves it off (only for a room or a measured thing drawn at its true size, never for the inside of a body)."""
    w = f"shot {id}"
    if scene is None:
        S = CUR or (DONE[SCENES[-1]["id"]] if SCENES else None)
    elif CUR and CUR["source_id"] == scene:
        S = CUR
    else:
        S = next((s for s in DONE.values() if s["source_id"] == scene), None)
    if S is None: raise ValueError(f"{w}: it has no scene; call shot() between begin() and end(), or right after end()")
    sid = S["id"]
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,16}", str(id)): raise ValueError("a shot id is 1 to 16 letters, digits, _ or -")
    if any(not HEX.fullmatch(str(b)) for v in (mats or {}).values() for _, b in v): raise ValueError(f"{w}: colours in mats are written as '#rrggbb'")
    if not t0 < t1: raise ValueError(f"{w}: t0 {t0} must be before t1 {t1}")
    cam = [[float(c[0]), tuple(map(float, c[1])), tuple(map(float, c[2])), float(c[3])] for c in cam]
    if any(len(c[1]) != 3 or len(c[2]) != 3 or not 10 <= c[3] <= 70 for c in cam) or [c[0] for c in cam] != sorted(c[0] for c in cam): raise ValueError(f"{w}: each cam key is [time, (x,y,z), (x,y,z), lens 10 to 70], in time order")
    for k in look:
        miss = [x for x in LOOK_KEYS if x not in k[1]]
        if miss: raise ValueError(f"{w}: a look is missing {miss}; make looks with look(...)")
    foc = [[t0, focus]] if isinstance(focus, str) else [[float(a), str(b)] for a, b in (focus or [])]
    if not foc: warn(f"{w}: no focus named, so the build cannot check that the subject is in frame")
    d = dict(id=str(id), scene=sid, t0=float(t0), t1=float(t1), cam=[[c[0], list(c[1]), list(c[2]), c[3]] for c in cam], look=[[float(a), dict(b, keyp=list(b["keyp"]))] for a, b in look], focus=foc)
    tg = []
    for g in tags:
        if "on" in g and str(g["on"]) not in (S["names"] or {o.name for o in bpy.data.objects}): raise ValueError(f"{w}: the tag '{g['t']}' is on '{g['on']}', which is not an object in this scene")
        if "on" in g: g = dict(g, on=str(g["on"]), at=g.get("at", (0, 0, 0)))
        mine = [ln for ln in _LINES if str(g["t"]) in ln["names"]]
        if mine:                                                       # a name the script asks for is up only inside its own line, so it is cut to that line here
            a, b = max(t0, float(g.get("t0", t0))), min(t1, float(g.get("t1", t1)))
            if "on" not in g: raise ValueError(f"{w}: '{g['t']}' is a name the script asks for, so it must be fixed to the thing itself: give the tag on=\"object_name\"")
            if math.hypot(g.get("dx", 0), g.get("dy", 0)) > 260: raise ValueError(f"{w}: the name '{g['t']}' stands {math.hypot(g.get('dx', 0), g.get('dy', 0)):.0f} pixels from its thing; keep it within 260")
            tg += [dict(g, at=list(map(float, g["at"])), t0=max(a, ln["t0"] + .02), t1=min(b, ln["t1"] - .02)) for ln in mine if min(b, ln["t1"] - .02) > max(a, ln["t0"] + .02)]; continue
        if any(re.sub(r"\W", "", str(g["t"])).lower() == re.sub(r"\W", "", ln["lab"]).lower() and ln["t0"] < t1 and ln["t1"] > t0 for ln in LINES): continue      # it only repeats the label pill, so it is left out
        if len(re.sub(r"^(about|up to|more than|less than|at least|at most|nearly|almost|around|over|under)\s+", "", str(g["t"]), flags=re.I)) > 18: warn(f"{w}: the tag '{g['t']}' is long; keep tags to a number and a unit or two or three words, but never drop the voice's 'about', 'up to' or 'less than'")
        tg.append(dict(g, at=list(map(float, g["at"]))))
    if tg: d["tags"] = tg
    if to_scale is not None: d["to_scale"] = bool(to_scale)
    for what, keys in [(f"the colour of '{m}'", [[a, _rgb(c)] for a, c in v]) for m, v in (mats or {}).items()] + [("the light", [[a, _light(b)] for a, b in look])]:
        turns = _turns(keys)
        if any(turns[i + 2] - turns[i] < 2.4 for i in range(len(turns) - 2)) or any(b - a < .5 for a, b in zip(turns, turns[1:])): error(f"{w}: {what} changes {len(turns)} times within a few seconds, which reads as a flicker or a fault. Make it one slow change, or leave at least 1.2 s between changes and use fewer")
    if mats: d["mats"] = {k: [[float(a), str(b)] for a, b in v] for k, v in mats.items()}
    if lampPos: d["lampPos"] = list(map(float, lampPos))
    SHOTS.append(d)
SOUNDS = []
def sound(t, kind="pop"):
    """A small sound effect at VIDEO time t, on a thing the viewer sees happen: "pop" (appear, drop), "tick", "thud" (hit, shut), "whoosh" (fast move)."""
    if kind not in ("pop", "tick", "thud", "whoosh"): raise ValueError(f"sound kind '{kind}' is not one of pop, tick, thud, whoosh")
    SOUNDS.append([round(float(t), 3), kind])
from people import Actor
def finish():
    """Check the whole video and write shots.json and build_report.json."""
    SHOTS.sort(key=lambda s: s["t0"]); SCENES.sort(key=lambda s: s["t0"])
    if not SHOTS: error("no shots were made")
    else:
        if SHOTS[0]["t0"] > 0.02: error(f"the first shot starts at {SHOTS[0]['t0']:.2f} s; the video must have a picture from 0")
        if SHOTS[-1]["t1"] < DUR - 0.05: error(f"the last shot ends at {SHOTS[-1]['t1']:.2f} s but the video is {DUR:.2f} s long")
        for a, b in zip(SHOTS, SHOTS[1:]):
            if abs(a["t1"] - b["t0"]) > 0.02: error(f"shots {a['id']} and {b['id']} do not meet: {a['t1']:.2f} then {b['t0']:.2f}")
    for s in SHOTS:
        S = DONE.get(s["scene"])
        if not S: error(f"shot {s['id']}: its scene {s['scene']} was never finished with end()"); continue
        if s["t0"] < S["t0"] - 0.02 or s["t1"] > S["t0"] + S["dur"] + 0.05: error(f"shot {s['id']} ({s['t0']:.2f} to {s['t1']:.2f}) runs outside its scene {S['id']} ({S['t0']:.2f} to {S['t0'] + S['dur']:.2f})")
        for _, n in s["focus"]:
            if n == "person":
                if not S.get("person"): error(f"shot {s['id']}: focus 'person' but scene {S['id']} has no person")
            elif n not in S["names"]: error(f"shot {s['id']}: focus '{n}' is not an object in scene {S['id']}")
        for m in s.get("mats", {}):
            if m not in bpy.data.materials and False: pass
        _check_moves(s, S)
        if s["t1"] - s["t0"] > 6.5: warn(f"shot {s['id']} holds one view for {s['t1'] - s['t0']:.1f} s; cut or change the view at least every 5 s or so")
    if SHOTS:                                                      # Shorts play in a loop: the last picture must run back into the first
        a, b = SHOTS[0]["cam"][0], SHOTS[-1]["cam"][-1]
        if a[0] < -.02: error(f"shot {SHOTS[0]['id']}: its first cam key is at {a[0]:g} s, before the video starts, so the opening view is not that key. Start it at 0")
        if max(math.dist(a[1], b[1]), math.dist(a[2], b[2])) > .03 or abs(a[3] - b[3]) > .5: error(f"the video does not end on its opening view. The last cam key of shot {SHOTS[-1]['id']} must be the first cam key of shot {SHOTS[0]['id']}: camera {tuple(a[1])}, looks at {tuple(a[2])}, lens {a[3]:g}, in the same place built the same way, with the person and props back in their opening pose and number")
        late = [s for s in SHOTS if s["cam"][-1][0] > s["t1"] + .02]
        if SHOTS[-1] in late: error(f"shot {SHOTS[-1]['id']}: its camera is still moving when the video ends. Its last cam key must be at {SHOTS[-1]['t1']:.2f} s or before")
    for i, ln in enumerate(_LINES):
        for n in ln["names"]:
            up = sorted((max(g["t0"], s["t0"]), min(g["t1"], s["t1"])) for s in SHOTS for g in s.get("tags", []) if g["t"] == n and ln["t0"] <= g["t0"] and g["t1"] <= ln["t1"]); long = 0; end_ = -1
            for a, b in up:                                            # overlaps count once, and a flash under half a second does not count
                a = max(a, end_); long += b - a if b - a >= .5 else 0; end_ = max(end_, b)
            if long < 1.05: error(f"line {i + 1} ({ln['t0']:.2f} to {ln['t1']:.2f} s) must show the name '{n}' on the thing itself for at least 1.1 s, and it is up for {long:.2f} s (a stretch under half a second does not count). Add dict(t=\"{n}\", on=\"the object\", t0=.., t1=..) to the tags of a shot inside that line, while the thing is in view")
    signs = []                                                     # every painted word that is not a caption, the label or the small print
    for s in SHOTS:
        for g in s.get("tags", []):
            a, b = max(s["t0"], float(g.get("t0", s["t0"]))), min(s["t1"], float(g.get("t1", s["t1"])), DUR)
            if b > a: signs.append(dict(t0=round(a, 3), t1=round(b, 3), text=str(g["t"])))
            if len(str(g["t"]).split()) > 4: error(f"shot {s['id']}: the tag '{g['t']}' has more than four words")
    json.dump(signs, open(os.path.join(OUT, "signs.json"), "w", encoding="utf-8", newline="\n"), indent=1)
    people = {json.dumps(a.facts, sort_keys=True): a.facts for S in DONE.values() for a in S["actors"]}
    if len(people) > 1: error("the person changes between scenes. Write the design once, at the top of the file, and use it in every scene")
    json.dump(next(iter(people.values()), None), open(os.path.join(OUT, "person.json"), "w", encoding="utf-8", newline="\n"))
    json.dump(dict(fps=FPS, scenes=SCENES, shots=SHOTS, sounds=sorted(SOUNDS)[:40]), open(os.path.join(OUT, "shots.json"), "w", encoding="utf-8", newline="\n"), indent=1)
    REPORT["scenes"] = [s["id"] for s in SCENES]; REPORT["seconds"] = round(time.time() - T00, 1)
    json.dump(REPORT, open(os.path.join(OUT, "build_report.json"), "w", encoding="utf-8", newline="\n"), indent=1)
    print("BUILD_FAIL" if REPORT["errors"] else "BUILD_OK", len(REPORT["errors"]), "errors", len(REPORT["warnings"]), "warnings", REPORT["seconds"], "s")
