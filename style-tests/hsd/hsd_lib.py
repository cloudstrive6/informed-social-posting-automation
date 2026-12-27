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
LINES = [dict(t0=float(s["t0"]), t1=float(s["t1"]), text=" ".join(w[1] for w in s["words"]), note=s.get("note")) for s in TL["shots"]]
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
def export(name, dur):
    sc = bpy.context.scene; sc.frame_start = 0; sc.frame_end = int(math.ceil(dur * FPS)) + 1
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", export_animations=True, export_animation_mode="SCENE", export_frame_range=True,
                              export_force_sampling=True, export_apply=True, export_yup=True, export_skins=True, export_optimize_animation_size=True, export_cameras=False)
    size = os.path.getsize(os.path.join(OUT, name + ".glb")); print("SCENE_OK", name, size, "bytes", round(time.time() - T00, 1), "s")
    if size > 30e6: error(f"scene {name}: the file is {size / 1e6:.0f} MB, over 30 MB; use fewer or simpler shapes")

# ------------------------------------------------------------------ the person and their acting
REST_R, REST_L = (-0.27, -0.02, 0.87), (0.27, -0.02, 0.87)
class Actor:
    """The one everyday person (1.72 m tall, faces -y, toward the camera). Their own space: x is their left (+) and right (-),
    -y is in front of them, z is up from the floor. Hands rest at REST_R and REST_L. Mouth about (0, -0.13, 1.545), belly (0, -0.19, 1.13)."""
    def __init__(self, loc=(0, 0, 0), rz=0.0):
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=PERSON)
        for o in set(bpy.data.objects) - before:
            if o.type == "MESH" and o.parent is None: bpy.data.objects.remove(o)
        self.rig = rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        for a in list(bpy.data.actions): bpy.data.actions.remove(a)
        rig.animation_data_clear(); rig.animation_data_create(); rig.rotation_mode = "XYZ"; rig.location = (0, 0, 0); rig.rotation_euler = (0, 0, 0)
        for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = Quaternion(); pb.location = (0, 0, 0)
        bpy.context.view_layer.update(); self.M = Matrix.Identity(4); self._face()
        rig.location = loc; rig.rotation_euler = (0, 0, rz); bpy.context.view_layer.update(); self.M = rig.matrix_world.copy()
        self.R = self.target("handR", REST_R); self.L = self.target("handL", REST_L)
        for bone, tg in (("lowerarm02.R", self.R), ("lowerarm02.L", self.L)):
            c = rig.pose.bones[bone].constraints.new("IK"); c.target = tg; c.chain_count = 4
        self.samples = []; self.baked = False; self.n = 0
        if CUR: CUR["actors"].append(self)
    def place(self, p):
        """A point given in the person's own space, as a place in the room (where they stand now)."""
        return self.M @ Vector(p)
    def target(self, name, loc):
        e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.location = self.M @ Vector(loc); return e
    def attach(self, o, bone):
        """Fix an object to a bone ("head", "spine03" for the chest and belly, "lowerarm02.R" or ".L" for a hand), keeping its place in the room."""
        bpy.context.view_layer.update(); w = o.matrix_world.copy(); o.parent = self.rig; o.parent_type = "BONE"; o.parent_bone = bone; bpy.context.view_layer.update(); o.matrix_world = w
    def _face(self):
        rig = self.rig; names = [b.name for b in rig.data.bones]
        self.face = bpy.data.objects.new("face", None); bpy.context.scene.collection.objects.link(self.face); self.attach(self.face, "head")
        def on(o):
            bpy.context.view_layer.update(); w = o.matrix_world.copy(); o.parent = self.face; o.matrix_world = w; return o
        white, dark, brow = mat("eye_white", (0.96, 0.96, 0.94), 0.25), mat("eye_dark", (0.05, 0.04, 0.04), 0.2), mat("brow", (0.09, 0.06, 0.05), 0.7)
        self.lids, self.browo = [], []; cs = []
        for s, sx in (("L", 1), ("R", -1)):
            c = (rig.data.bones["eye." + s].head_local.copy() if "eye." + s in names else Vector((0.031 * sx, -0.118, 1.607))); cs.append(c)
            on(ball("eye" + s, white, c, 0.0135, (1.15, 0.8, 1.0), 20)); on(ball("pupil" + s, dark, c + Vector((0, -0.0075, 0)), 0.0072, (1, 0.6, 1), 16))
            b = box("brow" + s, brow, (c.x - 0.017, c.y - 0.012, c.z + 0.019), (c.x + 0.017, c.y - 0.004, c.z + 0.0245), 0.002); on(b); self.browo.append((b, b.location.copy(), sx))
            ld = ball("lid" + s, mat("lid", (0.55, 0.36, 0.27), 0.6), c + Vector((0, 0.001, 0)), 0.0148, segs=20); ld.scale = (1.2, 0.95, 0.02); self.lids.append(on(ld))   # blink() keys this scale
        mid = (cs[0] + cs[1]) / 2; self.mc = mid + Vector((0, -0.012, -0.066)); lip = mat("lip", (0.42, 0.13, 0.13), 0.5); w, h = 0.011, 0.0034
        self.lips = [on(box("lip" + n, lip, (-w, -0.003, -h), (w, 0.003, h), 0.0015)) for n in ("C", "L", "R")]
        self._mouth_pose(0.0, 0.0)
    def _mouth_pose(self, smile, open_):
        """smile -1 (corners down) to 1 (corners up); open_ 0 to 1."""
        w = 0.011; a = max(-1, min(1, smile)) * 0.75; c, l, r = self.lips; drop = Vector((0, 0, -0.006 * open_))
        c.location = self.mc + drop; c.scale = (1, 1, 1 + 2.4 * open_)
        for o, sx in ((l, 1), (r, -1)):
            o.location = self.mc + drop * 0.5 + Vector((sx * (w + math.cos(a) * w), 0, math.sin(a) * w)); o.rotation_euler = (0, -sx * a, 0)
    def blink(self, times):
        for l in self.lids:
            sx, sy = l.scale.x, l.scale.y; l.keyframe_insert("scale", frame=0)
            for t in times:
                for dt, z in ((-0.07, 0.02), (0.0, 1.05), (0.06, 1.05), (0.14, 0.02)): l.scale = (sx, sy, z); l.keyframe_insert("scale", frame=(t + dt) * FPS)
    def turn(self, bone, t, rx=0.0, ry=0.0, rz=0.0):
        """Rotate a bone from its rest pose about the body's own axes (x: nod forward, z: turn), and key it."""
        pb = self.rig.pose.bones[bone]; Rr = pb.bone.matrix_local.to_3x3()
        Rw = Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X")
        pb.rotation_quaternion = (Rr.inverted() @ Rw @ Rr).to_quaternion(); pb.keyframe_insert("rotation_quaternion", frame=t * FPS)
    def act(self, dur, fn, step=2):
        """fn(t) -> dict of what the body does at scene time t. All keys are optional:
        handR, handL: where each hand is, in the person's own space.  head=(nod, turn): radians; nod + looks down, turn + is toward their left.
        spine=(lean, twist): lean + bends forward.  jaw: 0 shut to 0.25 wide open.  smile: -1 to 1.  brow: metres up, 0.012 is surprised, -0.006 a frown.
        shrug: 0 to 0.25.  Breathing and a slight sway are added for you."""
        n = int(math.ceil(dur * FPS)) + 1
        for f in list(range(0, n, step)) + [n]:
            t = f / FPS; d = fn(t) or {}; br = 0.012 * math.sin(t * 2.2)
            hr, hl = d.get("handR", REST_R), d.get("handL", REST_L)
            self.R.location = self.M @ Vector(hr); self.R.keyframe_insert("location", frame=f)
            self.L.location = self.M @ Vector(hl); self.L.keyframe_insert("location", frame=f)
            hx, hz = d.get("head", (0, 0)); self.turn("head", t, rx=hx * 0.7 + br, rz=hz * 0.65); self.turn("neck01", t, rx=hx * 0.3, rz=hz * 0.35)
            sx, sy = d.get("spine", (0, 0)); sway = 0.012 * math.sin(t * 1.3 + 1)
            for b, k in (("spine03", 0.45), ("spine02", 0.35), ("spine04", 0.2)): self.turn(b, t, rx=sx * k + br * 0.6, ry=(sy + sway) * k)
            jaw = d.get("jaw", 0.0); self.turn("jaw", t, rx=jaw)
            sh = d.get("shrug", 0.0); self.turn("clavicle.R", t, ry=sh); self.turn("clavicle.L", t, ry=-sh)
            smile, brow = d.get("smile", 0.0), d.get("brow", 0.0); self._mouth_pose(smile, min(1.0, jaw / 0.2))
            for o in self.lips: o.keyframe_insert("location", frame=f); o.keyframe_insert("rotation_euler", frame=f); o.keyframe_insert("scale", frame=f)
            for b, base, _ in self.browo: b.location = base + Vector((0, 0, brow)); b.keyframe_insert("location", frame=f)
            self.samples.append((t, tuple(hr), tuple(hl), jaw, smile, brow))
        self.n = n; self.fn = fn
    def hand(self, side, t):
        """Where the "R" or "L" hand is in the room at scene time t (after act()), for things the hand holds."""
        return self.M @ Vector((self.fn(t) or {}).get("hand" + side, REST_R if side == "R" else REST_L))
    def bake(self):
        if self.baked: return
        rig = self.rig; bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = rig; rig.select_set(True)
        bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.select_all(action="SELECT")
        bpy.ops.nla.bake(frame_start=0, frame_end=max(1, self.n), step=1, only_selected=True, visual_keying=True, clear_constraints=True, use_current_action=True, bake_types={"POSE"})
        bpy.ops.object.mode_set(mode="OBJECT")
        for e in (self.R, self.L): bpy.data.objects.remove(e)
        self.baked = True
    def check(self, sid):
        S = self.samples
        if not S: warn(f"scene {sid}: the person never acts (no act() call), so they stand frozen"); return
        run = None; flagged = []
        for t, hr, hl, *_ in S + [(1e9, REST_R, REST_L)]:
            out = all(abs(h[0]) > 0.33 and 0.85 < h[2] < 1.4 and h[1] > -0.32 for h in (hr, hl))
            if out and run is None: run = t
            if not out and run is not None:
                if t - run >= 0.4 or t > 1e8 and S[-1][0] - run >= 0.4: flagged.append((run, min(t, S[-1][0])))
                run = None
        for a, b in flagged[:3]: warn(f"scene {sid}, {a:.1f} to {b:.1f} s (scene time): both arms are held out to the sides, which reads as a stiff T-pose. Keep the elbows in, or give each hand something to do")
        dur = S[-1][0]
        if dur >= 1.5 and max(s[3] for s in S) < 0.04 and max(abs(s[4]) for s in S) < 0.2 and (max(s[5] for s in S) - min(s[5] for s in S)) < 0.004:
            warn(f"scene {sid}: the person's face never moves in {dur:.1f} s (no jaw, smile or brow). Give the face a reaction to what the line says")
        far = [s[0] for s in S if (Vector(s[1]) - Vector((-0.19, 0, 1.43))).length > 0.74 or (Vector(s[2]) - Vector((0.19, 0, 1.43))).length > 0.74]
        if far: warn(f"scene {sid}, {far[0]:.1f} s (scene time): a hand target is out of the arm's reach, so the arm will stretch straight and look broken")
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
def look(bg, keyc="#fff0da", keyi=2.5, hemi=1.0, sky="#cfe9f5", ground="#6b5a48", lamp=0.0, keyp=(2.4, -3.2, 4.6), env=0.14):
    """The light of a shot. bg: sky/backdrop colour. keyc, keyi: colour and strength of the main light, which shines from direction keyp
    (so -y, +z is from the camera side, above). hemi, sky, ground: soft fill from above and below. lamp: strength of one warm point lamp at the shot's lampPos. env: reflections."""
    return dict(bg=bg, keyc=keyc, keyi=keyi, hemi=hemi, sky=sky, ground=ground, lamp=lamp, keyp=tuple(keyp), env=env)
def begin(sid, t0, t1):
    """Start a new empty scene that plays from video time t0 to t1. Returns its length. Inside a scene, every keyframe time is scene time (0 = t0)."""
    global CUR
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,15}", str(sid)) or sid in DONE: raise ValueError(f"scene id '{sid}' must be new, lower case letters, digits or _")
    if not (0 <= t0 < t1 <= DUR + 0.5): raise ValueError(f"scene {sid}: times {t0} to {t1} are outside the video (0 to {DUR})")
    reset(); CUR = dict(id=sid, t0=float(t0), dur=float(t1) - float(t0), actors=[], inside=[], tubes=[], names=set()); return CUR["dur"]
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
def end():
    """Finish the scene: bake the acting, check it, and save it."""
    global CUR
    sid = CUR["id"]
    for A in CUR["actors"]: A.check(sid); A.bake()
    try: _check_inside()
    except Exception as e: warn(f"scene {sid}: the inside-the-tube check could not run ({e})")
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    if tris > 600000: error(f"scene {sid}: {tris} faces is too heavy to draw; stay under 600,000")
    bad = [o.name for o in bpy.data.objects if not re.fullmatch(r"[A-Za-z0-9_.\-]+", o.name)]
    if bad: error(f"scene {sid}: object names may only use letters, digits and _ (found {bad[:4]})")
    export(sid, CUR["dur"]); CUR["names"] = {o.name for o in bpy.data.objects}; CUR["person"] = bool(CUR["actors"])
    SCENES.append(dict(id=sid, t0=CUR["t0"])); DONE[sid] = CUR; CUR = None
def shot(id, t0, t1, cam, look, lab, focus=None, tags=(), mats=None, note=None, lampPos=None, scene=None):
    """One camera shot, in video time. cam: [[t, (x,y,z) camera, (x,y,z) looks at, lens angle], ...] (two or more keys make a move; lens 30 is normal).
    look: [[t, look(...)], ...]. lab: [[t, "label in the pill"], ...]. focus: the name of the object this shot is about, or "person", or [[t, name], ...].
    tags: [dict(t="2 mm", at=(x,y,z), dx=0, dy=60, t0=.., t1=.., big=1)] small signs pinned to a point. mats: {material name: [[t, "#colour"], ...]} colour changes.
    note: small print at the bottom. lampPos: where the warm lamp is."""
    sid = scene or (CUR["id"] if CUR else (SCENES[-1]["id"] if SCENES else None)); w = f"shot {id}"
    S = DONE.get(sid) or CUR
    if S is None or S["id"] != sid: raise ValueError(f"{w}: it has no scene; call shot() between begin() and end(), or right after end()")
    if not t0 < t1: raise ValueError(f"{w}: t0 {t0} must be before t1 {t1}")
    cam = [[float(c[0]), tuple(map(float, c[1])), tuple(map(float, c[2])), float(c[3])] for c in cam]
    if any(len(c[1]) != 3 or len(c[2]) != 3 or not 10 <= c[3] <= 70 for c in cam) or [c[0] for c in cam] != sorted(c[0] for c in cam): raise ValueError(f"{w}: each cam key is [time, (x,y,z), (x,y,z), lens 10 to 70], in time order")
    for k in look:
        miss = [x for x in LOOK_KEYS if x not in k[1]]
        if miss: raise ValueError(f"{w}: a look is missing {miss}; make looks with look(...)")
    lab = [[float(a), str(b)] for a, b in lab]
    for _, b in lab:
        if len(b) > 26: warn(f"{w}: the label '{b}' is {len(b)} characters; over 26 runs off the pill")
    foc = [[t0, focus]] if isinstance(focus, str) else [[float(a), str(b)] for a, b in (focus or [])]
    if not foc: warn(f"{w}: no focus named, so the build cannot check that the subject is in frame")
    d = dict(id=str(id), scene=sid, t0=float(t0), t1=float(t1), lab=lab, cam=[[c[0], list(c[1]), list(c[2]), c[3]] for c in cam], look=[[float(a), dict(b, keyp=list(b["keyp"]))] for a, b in look], focus=foc)
    tg = []
    for g in tags:
        if len(str(g["t"])) > 18: warn(f"{w}: the tag '{g['t']}' is long; keep tags to a number and a unit or two or three words")
        tg.append(dict(g, at=list(map(float, g["at"]))))
    if tg: d["tags"] = tg
    if mats: d["mats"] = {k: [[float(a), str(b)] for a, b in v] for k, v in mats.items()}
    if note: d["note"] = str(note)
    if lampPos: d["lampPos"] = list(map(float, lampPos))
    SHOTS.append(d)
SOUNDS = []
def sound(t, kind="pop"):
    """A small sound effect at VIDEO time t, on a thing the viewer sees happen: "pop" (appear, drop), "tick", "thud" (hit, shut), "whoosh" (fast move)."""
    if kind not in ("pop", "tick", "thud", "whoosh"): raise ValueError(f"sound kind '{kind}' is not one of pop, tick, thud, whoosh")
    SOUNDS.append([round(float(t), 3), kind])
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
        if s["t1"] - s["t0"] > 6.5: warn(f"shot {s['id']} holds one view for {s['t1'] - s['t0']:.1f} s; cut or change the view at least every 5 s or so")
    for ln in LINES:                                               # small print the script requires is put on screen whatever the scene writer did
        if ln["note"]:
            for s in SHOTS:
                if s["t0"] < ln["t1"] - 0.05 and s["t1"] > ln["t0"] + 0.05 and not s.get("note"): s["note"] = ln["note"]
    json.dump(dict(fps=FPS, scenes=SCENES, shots=SHOTS, sounds=sorted(SOUNDS)[:40]), open(os.path.join(OUT, "shots.json"), "w", encoding="utf-8", newline="\n"), indent=1)
    REPORT["scenes"] = [s["id"] for s in SCENES]; REPORT["seconds"] = round(time.time() - T00, 1)
    json.dump(REPORT, open(os.path.join(OUT, "build_report.json"), "w", encoding="utf-8", newline="\n"), indent=1)
    print("BUILD_FAIL" if REPORT["errors"] else "BUILD_OK", len(REPORT["errors"]), "errors", len(REPORT["warnings"]), "warnings", REPORT["seconds"], "s")
