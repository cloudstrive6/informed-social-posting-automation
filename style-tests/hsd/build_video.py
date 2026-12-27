"""This video's scenes, built by Blender with no screen, for ONE script: "Some of your lunch is still in your stomach."
  blender -b --factory-startup -P build_video.py -- <person.glb> <timeline.json> <out_dir> [only_scene]
Nothing here is a template. The kitchen, the stomach, the meal, every pose and every camera move is written for this script.
Hero object: the last bite of lunch (one orange lump), followed from the plate, into the stomach, to the exit and back.
Out: <out_dir>/<scene>.glb (meshes, acting, props) and <out_dir>/shots.json (cameras, light, labels) for the web renderer."""
import bpy, sys, math, json, os, time, random
from mathutils import Vector, Matrix, Quaternion, noise
T00 = time.time()
ARGS = sys.argv[sys.argv.index("--") + 1:]
PERSON, TLP, OUT = ARGS[:3]; ONLY = ARGS[3] if len(ARGS) > 3 else None
os.makedirs(OUT, exist_ok=True)
TL = json.load(open(TLP, encoding="utf-8")); WORDS = [w for s in TL["shots"] for w in s["words"]]
def at(word, n=0): return [w[0] for w in WORDS if w[1].lower() == word][n]
FPS = 30
T = dict(a=0.0, b=TL["shots"][1]["t0"], c1=TL["shots"][2]["t0"], c2=at("funnel") - 0.1, d=TL["shots"][3]["t0"], d1b=at("two") - 0.1, d2=at("most") - 0.1, e=TL["shots"][4]["t0"], end=TL["dur"])
sm = lambda k: (lambda x: x * x * (3 - 2 * x))(min(1.0, max(0.0, k)))
def pw(t, keys):
    """Smooth piecewise value through (time, value) keys; values are numbers or tuples."""
    if t <= keys[0][0]: return keys[0][1]
    for (t0, a), (t1, b) in zip(keys, keys[1:]):
        if t <= t1:
            k = sm((t - t0) / (t1 - t0))
            return a + (b - a) * k if not isinstance(a, (tuple, list)) else tuple(x + (y - x) * k for x, y in zip(a, b))
    return keys[-1][1]
FOOD = (1.0, 0.40, 0.05)

# ------------------------------------------------------------------ small builders
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps = FPS
MATS = {}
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
def lump(name, r, seed, m=None, loc=(0, 0, 0)):
    """One piece of food: an uneven lump, always the same orange."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1, location=loc); o = bpy.context.object
    for v in o.data.vertices:
        n = noise.noise(v.co * 1.6 + Vector((seed * 3.1, seed * 1.7, seed))); v.co = v.co * (1 + 0.28 * n) * Vector((1.0, 0.92, 0.84))
    o.scale = (r, r, r); o.rotation_euler = (seed * 1.3, seed * 2.1, seed * 0.7)
    return fin(o, m or mat("food", FOOD, 0.55), name)
def K(o, t, loc=None, rot=None, scale=None):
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
    print("SCENE_OK", name, os.path.getsize(os.path.join(OUT, name + ".glb")), "bytes", round(time.time() - T00, 1), "s")

# ------------------------------------------------------------------ the person and their acting
class Actor:
    def __init__(self, loc=(0, 0, 0), rz=0.0):
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=PERSON)
        for o in set(bpy.data.objects) - before:
            if o.type == "MESH" and o.parent is None: bpy.data.objects.remove(o)
        self.rig = rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        for a in list(bpy.data.actions): bpy.data.actions.remove(a)
        rig.animation_data_clear(); rig.animation_data_create(); rig.rotation_mode = "XYZ"; rig.location = loc; rig.rotation_euler = (0, 0, rz)
        for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = Quaternion(); pb.location = (0, 0, 0)
        bpy.context.view_layer.update()
        self.M = rig.matrix_world.copy()
        self.R = self.target("handR", (-0.27, -0.02, 0.87)); self.L = self.target("handL", (0.27, -0.02, 0.87))
        for bone, tg in (("lowerarm02.R", self.R), ("lowerarm02.L", self.L)):
            c = rig.pose.bones[bone].constraints.new("IK"); c.target = tg; c.chain_count = 4
        self.eyes()
    def target(self, name, loc):
        e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.location = self.M @ Vector(loc); return e
    def attach(self, o, bone):
        """Fix an object to a bone, keeping its place in the room."""
        w = o.matrix_world.copy(); o.parent = self.rig; o.parent_type = "BONE"; o.parent_bone = bone; bpy.context.view_layer.update(); o.matrix_world = w
    def eyes(self):
        rig = self.rig; names = [b.name for b in rig.data.bones]
        white, dark, brow = mat("eye_white", (0.96, 0.96, 0.94), 0.25), mat("eye_dark", (0.05, 0.04, 0.04), 0.2), mat("brow", (0.09, 0.06, 0.05), 0.7)
        self.lids = []
        for s, sx in (("L", 1), ("R", -1)):
            c = (rig.data.bones["eye." + s].head_local.copy() if "eye." + s in names else Vector((0.031 * sx, -0.118, 1.607)))
            c = self.M @ c
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.0135, segments=20, ring_count=12, location=c); e = fin(bpy.context.object, white, "eye" + s); e.scale = (1.15, 0.8, 1.0); self.attach(e, "head")
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.0072, segments=16, ring_count=10, location=c + Vector((0, -0.0075, 0))); p = fin(bpy.context.object, dark, "pupil" + s); p.scale = (1, 0.6, 1); self.attach(p, "head")
            b = box("brow" + s, brow, (c.x - 0.017, c.y - 0.012, c.z + 0.019), (c.x + 0.017, c.y - 0.004, c.z + 0.0245), 0.002); b.rotation_euler = (0, sx * 0.12, 0); self.attach(b, "head"); setattr(self, "brow" + s, b)
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.0148, segments=20, ring_count=12, location=c + Vector((0, 0.001, 0))); l = fin(bpy.context.object, mat("lid", (0.55, 0.36, 0.27), 0.6), "lid" + s); l.scale = (1.2, 0.95, 0.02); self.attach(l, "head"); self.lids.append(l)
    def blink(self, times):
        for l in self.lids:
            sx, sy = l.scale.x, l.scale.y; l.keyframe_insert("scale", frame=0)
            for t in times:
                for dt, z in ((-0.07, 0.02), (0.0, 1.05), (0.06, 1.05), (0.14, 0.02)): l.scale = (sx, sy, z); l.keyframe_insert("scale", frame=(t + dt) * FPS)
    def brows(self, keys):
        for s in ("L", "R"):
            b = getattr(self, "brow" + s); z0 = b.location.copy()
            for t, dz in keys: b.location = z0 + Vector((0, 0, dz)) if False else z0; b.delta_location = (0, 0, dz); b.keyframe_insert("delta_location", frame=t * FPS)
    def turn(self, bone, t, rx=0.0, ry=0.0, rz=0.0):
        """Rotate a bone from its rest pose about the body's own axes (x: nod forward, z: turn), and key it."""
        pb = self.rig.pose.bones[bone]; Rr = pb.bone.matrix_local.to_3x3()
        Rw = Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X")
        pb.rotation_quaternion = (Rr.inverted() @ Rw @ Rr).to_quaternion(); pb.keyframe_insert("rotation_quaternion", frame=t * FPS)
    def act(self, dur, fn, step=2):
        """fn(t) -> dict(handR, handL, head=(rx,rz), neck, spine=(rx,ry), jaw, shrug). Keyed every `step` frames, with breathing on top."""
        n = int(math.ceil(dur * FPS)) + 1
        for f in list(range(0, n, step)) + [n]:
            t = f / FPS; d = fn(t); br = 0.012 * math.sin(t * 2.2)
            self.R.location = self.M @ Vector(d.get("handR", (-0.27, -0.02, 0.87))); self.R.keyframe_insert("location", frame=f)
            self.L.location = self.M @ Vector(d.get("handL", (0.27, -0.02, 0.87))); self.L.keyframe_insert("location", frame=f)
            hx, hz = d.get("head", (0, 0)); self.turn("head", t, rx=hx * 0.7 + br, rz=hz * 0.65); self.turn("neck01", t, rx=hx * 0.3, rz=hz * 0.35)
            sx, sy = d.get("spine", (0, 0)); sway = 0.012 * math.sin(t * 1.3 + 1)
            for b, k in (("spine03", 0.45), ("spine02", 0.35), ("spine04", 0.2)): self.turn(b, t, rx=sx * k + br * 0.6, ry=(sy + sway) * k)
            self.turn("jaw", t, rx=d.get("jaw", 0.0))
            sh = d.get("shrug", 0.0); self.turn("clavicle.R", t, ry=sh); self.turn("clavicle.L", t, ry=-sh)
        self.n = n
    def bake(self):
        rig = self.rig; bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = rig; rig.select_set(True)
        bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.select_all(action="SELECT")
        bpy.ops.nla.bake(frame_start=0, frame_end=self.n, step=1, only_selected=True, visual_keying=True, clear_constraints=True, use_current_action=True, bake_types={"POSE"})
        bpy.ops.object.mode_set(mode="OBJECT")
        for e in (self.R, self.L): bpy.data.objects.remove(e)
def chew(t, t0, n=6, gap=0.26, amp=0.11):
    v = 0.0
    for i in range(n):
        c = t0 + i * gap; v = max(v, (amp - i * 0.012) * math.exp(-((t - c) / 0.07) ** 2))
    return v

# ------------------------------------------------------------------ this script's kitchen
def clock(c, r, face_y=-1):
    """A wall clock facing the viewer; returns (hour hand, minute hand). Turning a hand about Y by +a moves it clockwise."""
    cyl("clock_rim", mat("clock_rim", (0.13, 0.19, 0.26), 0.4), c, r, 0.05, (math.pi / 2, 0, 0), 64)
    cyl("clock_face", mat("clock_face", (0.97, 0.96, 0.92), 0.5), (c[0], c[1] - 0.028, c[2]), r * 0.9, 0.01, (math.pi / 2, 0, 0), 64)
    tick = mat("clock_tick", (0.13, 0.19, 0.26), 0.5)
    for i in range(12):
        a = i * math.pi / 6; l = r * (0.16 if i % 3 == 0 else 0.08); p = (c[0] + math.sin(a) * r * 0.74, c[1] - 0.036, c[2] + math.cos(a) * r * 0.74)
        o = box("tick", tick, (-r * 0.022, -0.004, -l / 2), (r * 0.022, 0.004, l / 2)); o.location = p; o.rotation_euler = (0, a, 0)
    hands = []
    for nm, ln, w, y, m in (("hour", 0.46, 0.05, -0.044, tick), ("minute", 0.72, 0.034, -0.052, mat("clock_min", (0.93, 0.38, 0.12), 0.5))):
        o = box("hand_" + nm, m, (-r * w, -0.004, -r * 0.08), (r * w, 0.004, r * ln)); o.location = (c[0], c[1] + y, c[2]); hands.append(o)
    cyl("clock_pin", tick, (c[0], c[1] - 0.06, c[2]), r * 0.06, 0.012, (math.pi / 2, 0, 0), 24)
    return hands
def clock_time(hands, t, hours):
    hands[0].rotation_euler = (0, hours * math.pi / 6, 0); hands[0].keyframe_insert("rotation_euler", frame=t * FPS)
    hands[1].rotation_euler = (0, hours * 2 * math.pi, 0); hands[1].keyframe_insert("rotation_euler", frame=t * FPS)
def kitchen(plate_food=False):
    wall, floor, wood, cab, white, steel = mat("wall", (0.91, 0.87, 0.78), 0.9), mat("floor", (0.60, 0.42, 0.27), 0.7), mat("counter", (0.50, 0.33, 0.20), 0.5), mat("cabinet", (0.83, 0.86, 0.84), 0.6), mat("plate", (0.95, 0.94, 0.9), 0.3), mat("steel", (0.75, 0.78, 0.8), 0.3, 0.8)
    box("floor", floor, (-6, -9, -0.05), (6, 1.35, 0)); box("wall", wall, (-6, 1.3, 0), (6, 1.4, 5)); box("skirting", mat("skirting", (0.97, 0.96, 0.93), 0.6), (-6, 1.27, 0), (6, 1.3, 0.11))
    bpy.ops.mesh.primitive_circle_add(radius=0.62, vertices=48, fill_type="NGON", location=(0.1, -0.05, 0.004)); r = fin(bpy.context.object, mat("rug", (0.20, 0.52, 0.56), 0.9), "rug", False); r.scale = (1.25, 0.8, 1)
    # the counter runs back along his right-hand side, so his legs stay in view
    box("counter_body", cab, (-1.9, -0.36, 0), (-0.31, 1.3, 0.9)); box("counter_top", wood, (-1.95, -0.42, 0.9), (-0.27, 1.3, 0.955), 0.012)
    for z in (0.3, 0.62): cyl("handle", steel, (-0.3, 0.2, z), 0.011, 0.2, (math.pi / 2, 0, 0), 16)
    box("door_gap", mat("gap", (0.55, 0.58, 0.57), 0.8), (-0.312, -0.36, 0.455), (-0.308, 1.3, 0.465))
    cyl("plate", white, (-0.47, -0.14, 0.963), 0.135, 0.014, verts=48); torus("plate_rim", white, (-0.47, -0.14, 0.971), 0.135, 0.01)
    cyl("cup", mat("cup", (0.93, 0.36, 0.30), 0.35), (-0.62, 0.42, 1.01), 0.042, 0.105, verts=32); torus("cup_handle", mat("cup", (0, 0, 0)), (-0.575, 0.42, 1.01), 0.028, 0.007, (math.pi / 2, 0, 0))
    box("board", mat("board", (0.78, 0.60, 0.38), 0.6), (-0.9, 0.7, 0.955), (-0.5, 1.0, 0.975), 0.006)
    # the window that tells the time of day, and the clock that counts the hours
    frame = mat("win_frame", (0.97, 0.96, 0.93), 0.5); glass = mat("win_glass", (0.62, 0.84, 0.98), 0.3, emit=0.9)
    box("win_glass", glass, (0.45, 1.285, 1.45), (1.05, 1.295, 2.3))
    for lo, hi in (((0.4, 1.26, 1.4), (1.1, 1.3, 1.45)), ((0.4, 1.26, 2.3), (1.1, 1.3, 2.35)), ((0.4, 1.26, 1.4), (0.45, 1.3, 2.35)), ((1.05, 1.26, 1.4), (1.1, 1.3, 2.35)), ((0.735, 1.27, 1.45), (0.765, 1.3, 2.3)), ((0.45, 1.27, 1.86), (1.05, 1.3, 1.89))): box("win_frame", frame, lo, hi)
    box("win_sill", frame, (0.36, 1.2, 1.36), (1.14, 1.3, 1.4), 0.006)
    cyl("pot", mat("pot", (0.86, 0.47, 0.30), 0.7), (0.9, 1.23, 1.45), 0.05, 0.1, r2=0.065, verts=24)
    for i in range(5):
        a = i * 1.257; bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.055, location=(0.9 + 0.045 * math.cos(a), 1.23 + 0.03 * math.sin(a), 1.56 + 0.03 * (i % 2))); l = fin(bpy.context.object, mat("leaf", (0.25, 0.58, 0.33), 0.7), "leaf"); l.scale = (0.8, 0.5, 1.3)
    hands = clock((-0.62, 1.27, 2.02), 0.21)
    # a tall cupboard on the far right closes the room
    box("cupboard", cab, (1.3, 0.75, 0), (2.2, 1.3, 2.25), 0.01); cyl("handle", steel, (1.36, 0.74, 1.15), 0.011, 0.3, verts=16)
    # the pendant lamp that is on by evening
    cyl("lamp_cord", mat("cord", (0.15, 0.15, 0.15), 0.6), (0.15, 0.6, 2.95), 0.006, 0.9, verts=8); cyl("lamp_shade", mat("lamp_shade", (0.95, 0.72, 0.30), 0.5), (0.15, 0.6, 2.42), 0.19, 0.18, r2=0.06, verts=32)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05, location=(0.15, 0.6, 2.36)); fin(bpy.context.object, mat("lamp_bulb", (1.0, 0.86, 0.6), 0.3, emit=0.0), "lamp_bulb")
    return hands
PL = Vector((-0.47, -0.14, 0.975))
def belly_window(actor, pieces):
    """A round window on his belly that shows what is in his stomach right now. pieces: list of (radius, x, z) in window units."""
    c = Vector((0.085, -0.2, 1.12)) if False else actor.M @ Vector((0.035, -0.185, 1.13)); R = 0.125
    root = bpy.data.objects.new("lens", None); bpy.context.scene.collection.objects.link(root); root.location = c
    parts = [cyl("lens_back", mat("lens_back", (0.17, 0.05, 0.08), 0.8), c + Vector((0, 0.004, 0)), R, 0.006, (math.pi / 2, 0, 0), 64), torus("lens_rim", mat("lens_rim", (0.99, 0.95, 0.86), 0.4), c + Vector((0, -0.004, 0)), R, 0.012, (math.pi / 2, 0, 0))]
    st = stomach(rig=False); st.scale = (0.072,) * 3; st.location = c + Vector((0.028, -0.004, 0.008)); parts.append(st)
    for i, (r, x, z) in enumerate(pieces): parts.append(lump(f"lens_food{i}", r, 3 + i * 1.7, loc=c + Vector((x, -0.022, z))))
    bpy.context.view_layer.update()
    for p in parts:
        w = p.matrix_world.copy(); p.parent = root; p.matrix_world = w
    bpy.context.view_layer.update(); actor.attach(root, "spine03")
    return root, parts

# ------------------------------------------------------------------ this script's stomach
CTRL = [((0.30, 1.75), 0.12), ((0.30, 1.15), 0.14), ((0.42, 0.55), 0.50), ((0.38, -0.10), 0.62), ((0.05, -0.62), 0.52), ((-0.50, -0.72), 0.36), ((-0.95, -0.52), 0.115), ((-1.30, -0.45), 0.20), ((-1.55, -0.75), 0.20), ((-1.60, -1.2), 0.20)]
SEG, RS, NB = 144, 22, 19; U_RING = 6 / 9; RING_BONE = 12
def _cr(p0, p1, p2, p3, t): return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
def _spline(u):
    n = len(CTRL) - 1; x = min(n - 1e-6, max(0.0, u * n)); i = int(x); t = x - i; idx = [max(0, i - 1), i, i + 1, min(n, i + 2)]
    P = [Vector((CTRL[j][0][0], CTRL[j][0][1])) for j in idx]; R = [CTRL[j][1] for j in idx]
    return _cr(P[0], P[1], P[2], P[3], t), max(0.08, _cr(R[0], R[1], R[2], R[3], t))
def sframe(u):
    p, r = _spline(u); a, _ = _spline(max(0, u - 0.004)); b, _ = _spline(min(1, u + 0.004)); tg = (b - a).normalized()
    return Vector((p.x, 0, p.y)), r, Vector((tg.x, 0, tg.y)), Vector((-tg.y, 0, tg.x))      # centre, radius, tangent, side normal
def spos(u, side=0.0, y=0.16, lift=0.0):
    p, r, tg, n = sframe(u); return p + n * side * r + Vector((0, y, lift))
def stomach(rig=True):
    """A stomach cut in half toward the viewer: wall, folds, and a thick muscle ring at the exit that is part of the wall."""
    V, F, FM, W = [], [], [], []
    ring = lambda u: math.exp(-((u - U_RING) / 0.028) ** 2)
    for layer in (0, 1):
        for i in range(SEG + 1):
            u = i / SEG; p, r, tg, n = sframe(u); g = ring(u); env = sm((u - 0.14) / 0.1) * (1 - sm((u - 0.6) / 0.08))
            for j in range(RS + 1):
                th = math.pi * j / RS; rr = r * (1 + 0.05 * env * math.sin(th * 9 + u * 30)) if layer == 0 else r + 0.075 + 0.10 * g
                V.append(p + rr * (math.cos(th) * n + math.sin(th) * Vector((0, 1, 0)))); W.append(u)
    idx = lambda layer, i, j: layer * (SEG + 1) * (RS + 1) + i * (RS + 1) + j
    for i in range(SEG):
        u = (i + 0.5) / SEG; mus = abs(u - U_RING) < 0.04
        for j in range(RS):
            F.append((idx(0, i, j), idx(0, i + 1, j), idx(0, i + 1, j + 1), idx(0, i, j + 1))); FM.append(3 if mus else 0)
            F.append((idx(1, i, j), idx(1, i, j + 1), idx(1, i + 1, j + 1), idx(1, i + 1, j))); FM.append(3 if mus else 1)
        for j in (0, RS):
            F.append((idx(0, i, j), idx(1, i, j), idx(1, i + 1, j), idx(0, i + 1, j))); FM.append(3 if mus else 2)
    me = bpy.data.meshes.new("stomach"); me.from_pydata(V, [], F); me.update()
    for m in (mat("st_inner", (0.62, 0.20, 0.25), 0.55), mat("st_outer", (0.93, 0.56, 0.52), 0.5), mat("st_rim", (0.99, 0.80, 0.73), 0.5), mat("st_muscle", (0.80, 0.24, 0.30), 0.45)): me.materials.append(m)
    for p, m in zip(me.polygons, FM): p.material_index = m; p.use_smooth = True
    o = bpy.data.objects.new("stomach", me); bpy.context.scene.collection.objects.link(o)
    if not rig: return o
    arm = bpy.data.armatures.new("st_rig"); ao = bpy.data.objects.new("st_rig", arm); bpy.context.scene.collection.objects.link(ao)
    bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = ao; ao.select_set(True); bpy.ops.object.mode_set(mode="EDIT")
    for k in range(NB):
        p, r, tg, n = sframe(k / (NB - 1)); b = arm.edit_bones.new(f"s{k:02d}"); b.head = p; b.tail = p + tg * 0.12; b.align_roll(Vector((0, 1, 0)))
    bpy.ops.object.mode_set(mode="OBJECT")
    groups = [o.vertex_groups.new(name=f"s{k:02d}") for k in range(NB)]
    for vi, u in enumerate(W):
        x = u * (NB - 1); k = min(NB - 2, int(x)); f = x - k; groups[k].add([vi], 1 - f, "REPLACE"); groups[k + 1].add([vi], f, "REPLACE")
    o.parent = ao; mo = o.modifiers.new("arm", "ARMATURE"); mo.object = ao
    for pb in ao.pose.bones: pb.rotation_mode = "QUATERNION"
    return ao
def squeeze(ao, dur, waves=(), ring=((0, 1.0),), step=2):
    """waves: (t0, t1, u0, u1, depth, width) travelling squeezes of the wall. ring: (time, opening) keys for the exit muscle."""
    n = int(math.ceil(dur * FPS)) + 1
    for f in list(range(0, n, step)) + [n]:
        t = f / FPS
        for k, pb in enumerate(ao.pose.bones):
            u = k / (NB - 1); s = 1.0
            for t0, t1, u0, u1, depth, width in waves:
                if t0 - 0.25 < t < t1 + 0.25:
                    c = u0 + (u1 - u0) * min(1, max(0, (t - t0) / (t1 - t0))); s *= 1 - depth * sm((t - t0 + 0.25) / 0.25) * (1 - sm((t - t1) / 0.25)) * math.exp(-((u - c) / width) ** 2)
            if k == RING_BONE: s *= pw(t, list(ring))
            elif abs(k - RING_BONE) == 1: s *= 1 + (pw(t, list(ring)) - 1) * 0.35
            pb.scale = (s, 1, s); pb.keyframe_insert("scale", frame=f)
def liquid(level, name="juice"):
    """Stomach juice seen in the cut: the inside of the stomach below a level line."""
    V, F = [], []
    def clip(poly):
        out = []
        for a, b in zip(poly, poly[1:] + poly[:1]):
            ia, ib = a.z <= level, b.z <= level
            if ia: out.append(a)
            if ia != ib: k = (level - a.z) / (b.z - a.z); out.append(a + (b - a) * k)
        return out
    i0, i1 = int(SEG * 0.17), int(SEG * (U_RING - 0.015))
    for i in range(i0, i1):
        q = []
        for u, sgn in ((i / SEG, -1), (i / SEG, 1), ((i + 1) / SEG, 1), ((i + 1) / SEG, -1)):
            p, r, tg, n = sframe(u); q.append(p + n * sgn * r * 0.985)
        c = clip(q)
        if len(c) >= 3: b = len(V); V += [v + Vector((0, 0.0, 0)) for v in c]; F.append(tuple(range(b, b + len(c))))
    me = bpy.data.meshes.new(name); me.from_pydata(V, [], F); me.update(); me.materials.append(mat("juice", (0.86, 0.93, 0.45), 0.2, alpha=0.30))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

# ================================================================== SCENES
SCENES, SHOTS = [], []
DAY = dict(bg="#dfe6e2", keyc="#fff0da", keyi=2.5, hemi=1.0, sky="#cfe9f5", ground="#6b5a48", lamp=0.0, keyp=(2.4, -3.2, 4.6), env=0.16)
DUSK = dict(bg="#3b3550", keyc="#ffb680", keyi=2.0, hemi=0.9, sky="#a9a0d6", ground="#4a3a36", lamp=5.0, keyp=(3.6, -2.2, 2.6), env=0.08)
INSIDE = dict(bg="#0e2434", keyc="#ffe9d6", keyi=2.5, hemi=0.95, sky="#bfe9f2", ground="#17303a", lamp=0.0, keyp=(2.0, -7.0, 5.0), env=0.14)
LAMP = (0.1, -1.0, 2.2)
WIDE = lambda dx=0.0: ((0.12 + dx, -7.6, 1.3), (-0.1, 0, 0.72), 30)

def scene_a():
    """Lunch: the last bite goes from the plate to his mouth; a window on his belly shows it sitting there; the clock spins hours on and it is still there."""
    reset(); hands = kitchen(); A = Actor(loc=(0.05, 0, 0)); dur = T["b"]
    tH = at("hours"); tS = at("still"); tSt = at("stomach")
    bite = lump("bite", 0.03, 1.0, loc=PL + Vector((0.03, 0.0, 0.03)))
    mouth = (-0.02, -0.215, 1.455)
    def fn(t):
        d = {}
        d["handR"] = pw(t, [(0, (-0.44, -0.1, 1.075)), (0.12, (-0.43, -0.1, 1.10)), (0.52, mouth), (0.72, mouth), (1.15, (-0.24, -0.16, 1.02)), (tSt - 0.25, (-0.2, -0.2, 1.1)), (tH - 0.1, (-0.2, -0.205, 1.1)), (tH + 0.65, (-0.36, -0.2, 1.02)), (dur, (-0.35, -0.2, 1.03))])
        d["handL"] = pw(t, [(0, (0.27, -0.02, 0.87)), (tH - 0.1, (0.27, -0.03, 0.875)), (tH + 0.65, (0.37, -0.2, 1.02)), (dur, (0.36, -0.2, 1.03))])
        d["head"] = pw(t, [(0, (0.34, -0.42)), (0.5, (0.14, -0.08)), (0.9, (-0.02, 0.0)), (tS, (0.0, 0.03)), (tSt - 0.1, (0.42, 0.04)), (tH - 0.15, (0.42, 0.02)), (tH + 0.3, (-0.2, -0.5)), (tH + 0.95, (-0.2, -0.48)), (dur - 0.05, (0.3, 0.0))])
        d["spine"] = pw(t, [(0, (0.08, 0.1)), (0.5, (0.04, 0.03)), (1.0, (-0.01, 0)), (tSt, (0.07, 0)), (tH + 0.4, (-0.02, 0.0)), (dur, (0.04, 0))])
        d["jaw"] = max(0.24 * math.exp(-((t - 0.5) / 0.09) ** 2), chew(t, 0.78, 5, 0.25))
        d["shrug"] = pw(t, [(0, 0.0), (tH + 0.3, 0.0), (tH + 0.7, 0.2), (dur, 0.14)])
        return d
    A.act(dur, fn); A.blink([1.05, tSt + 0.35, tH + 1.1]); A.brows([(0, 0.0), (tSt - 0.1, 0.0), (tSt + 0.2, 0.006), (tH - 0.1, 0.006), (tH + 0.4, 0.012), (dur, 0.012)])
    for f in range(0, int(0.66 * FPS) + 1):                     # the bite rides in his fingers, and is gone once it is in his mouth
        bpy.context.scene.frame_set(f); bite.location = A.R.matrix_world.translation + Vector((0.045, -0.05, 0.035)) * (1 - 0.6 * sm((f / FPS - 0.3) / 0.25)); bite.keyframe_insert("location", frame=f)
    K(bite, 0, scale=0.03); K(bite, 0.5, scale=0.03); K(bite, 0.6, scale=0.0005)
    root, parts = belly_window(A, [(0.019, 0.03, -0.02)])
    for t, s in ((0, 0.001), (tSt - 0.22, 0.001), (tSt - 0.02, 1.16), (tSt + 0.12, 1.0), (dur, 1.0)): root.scale = (s, s, s); root.keyframe_insert("scale", frame=t * FPS)
    clock_time(hands, 0, 12.6); clock_time(hands, tH - 0.15, 12.62); clock_time(hands, tH + 1.0, 16.85); clock_time(hands, dur, 16.9)
    for h in hands: linear(h)
    A.bake(); export("a", dur); SCENES.append(dict(id="a", t0=0))
    w = WIDE(); belly = ((0.2, -2.9, 1.34), (0.06, 0, 1.33), 30); back = ((-0.15, -5.4, 1.45), (-0.18, 0, 1.3), 30)
    SHOTS.append(dict(id="a", scene="a", t0=0, t1=dur, lab=[[0, "Lunch"], [tH - 0.1, "Hours later"]],
        cam=[[0, *((-0.25, -4.6, 1.3), (-0.2, 0, 1.12), 30)], [0.9, *((-0.1, -4.4, 1.3), (-0.1, 0, 1.14), 30)], [tSt + 0.25, *belly], [tH - 0.2, *((0.18, -2.8, 1.34), (0.06, 0, 1.33), 30)], [tH + 0.75, *back], [dur, *((-0.12, -5.2, 1.45), (-0.16, 0, 1.3), 30)]],
        look=[[0, DAY], [tH - 0.1, DAY], [tH + 1.0, DUSK], [dur, DUSK]], lampPos=LAMP,
        mats={"win_glass": [[0, "#9ed4ff"], [tH - 0.1, "#9ed4ff"], [tH + 1.0, "#ff9d4d"], [dur, "#ff8f42"]], "lamp_bulb": [[0, "#3a352c"], [tH + 0.5, "#3a352c"], [tH + 1.0, "#ffd9a0"]]}))

def scene_b():
    """Inside: the whole meal in the stomach, a clock sweeping three to four hours, and only crumbs leaving. Then in close on the exit, where the big bite cannot pass."""
    reset(); dur = T["c2"] - T["b"]; L = lambda t: t - T["b"]
    ao = stomach(); liquid(0.02)
    heap = [(0.20, 0.25, -0.78, 0.2), (0.21, 0.6, -0.42, 0.14), (0.17, -0.08, -0.86, 0.22), (0.2, -0.02, -0.5, 0.1), (0.18, 0.33, -0.36, 0.26), (0.19, 0.66, -0.06, 0.2), (0.17, 0.2, -0.12, 0.12), (0.16, -0.26, -0.7, 0.16), (0.16, 0.5, 0.22, 0.14), (0.15, 0.12, 0.2, 0.24), (0.13, 0.3, 0.5, 0.18)]
    for i, (r, x, z, y) in enumerate(heap):
        o = lump(f"meal{i}", r, 10 + i * 2.3, loc=(x, y, z)); K(o, 0, loc=(x, y, z)); K(o, dur * 0.5, loc=(x + 0.02 * math.sin(i), y, z + 0.025 * math.cos(i * 2))); K(o, dur, loc=(x - 0.02, y, z - 0.01))
    hero = lump("hero", 0.165, 1.0)
    tE = L(at("exit")); path = [(0, (-0.2, 0.2, -0.36)), (L(T["c1"]) - 0.3, (-0.3, 0.2, -0.5)), (L(T["c1"]) + 0.5, (-0.52, 0.18, -0.68)), (tE + 0.1, (-0.76, 0.16, -0.6)), (tE + 0.28, (-0.69, 0.16, -0.63)), (tE + 0.6, (-0.75, 0.16, -0.6)), (tE + 0.78, (-0.7, 0.16, -0.62)), (dur, (-0.72, 0.16, -0.61))]
    for f in range(0, int(dur * FPS) + 2, 2): t = f / FPS; K(hero, t, loc=pw(t, path), rot=(t * 0.5, t * 0.8, 0.3 + t * 0.4))
    hands = clock((-1.18, 0.1, 1.05), 0.36); t3, t4 = L(at("three")), L(at("four"))
    clock_time(hands, 0, 0); clock_time(hands, t3 - 0.25, 0); clock_time(hands, t3 + 0.1, 3); clock_time(hands, t4 + 0.25, 4); clock_time(hands, dur, 4)
    for h in hands: linear(h)
    # crumbs leave one at a time, only while the muscle is open
    opens = [0.7, 1.7, L(T["c1"]) + 1.75]; ring = [(0, 0.75)]
    for i, t0 in enumerate(opens):
        ring += [(t0 - 0.2, 0.75), (t0, 1.5), (t0 + 0.3, 1.5), (t0 + 0.5, 0.75)]
        b = lump(f"crumb{i}", 0.038, 30 + i); K(b, 0, loc=spos(0.6, 0.2 - 0.2 * i, 0.12), scale=0.038); K(b, t0 - 0.35, loc=spos(0.625, 0.0, 0.12)); K(b, t0 + 0.15, loc=spos(U_RING, 0, 0.1)); K(b, t0 + 0.65, loc=spos(0.76, 0, 0.1)); K(b, t0 + 1.4, loc=spos(0.9, 0, 0.1)); K(b, t0 + 2.2, loc=spos(1.0, 0, 0.1))
    ring += [(tE + 0.02, 0.75), (tE + 0.14, 0.5), (tE + 0.45, 0.6), (tE + 0.55, 0.75), (tE + 0.66, 0.5), (tE + 0.9, 0.7)]; ring.sort()
    squeeze(ao, dur, waves=[(0.2, 1.4, 0.3, 0.62, 0.14, 0.06), (1.5, 2.7, 0.3, 0.62, 0.14, 0.06), (2.9, 4.1, 0.3, 0.62, 0.16, 0.06), (4.0, 5.0, 0.4, 0.62, 0.16, 0.06)], ring=ring)
    export("b", dur); SCENES.append(dict(id="b", t0=T["b"]))
    ex = spos(U_RING, 0, 0)
    SHOTS.append(dict(id="b", scene="b", t0=T["b"], t1=T["c1"], lab=[[0, "Inside your stomach"]], look=[[0, INSIDE]],
        cam=[[T["b"], (-0.5, -10.4, 0.42), (-0.45, 0, 0.3), 30], [T["c1"], (-0.42, -9.4, 0.36), (-0.42, 0, 0.26), 30]],
        tags=[dict(t="3 to 4 hours", at=(-1.18, 0, 0.52), dx=0, dy=0, t0=at("three") - 0.1, big=1), dict(t="Exit", at=tuple(ex), dx=-60, dy=-170)]))
    SHOTS.append(dict(id="c1", scene="b", t0=T["c1"], t1=T["c2"], lab=[[0, "The exit"]], look=[[0, INSIDE]],
        cam=[[T["c1"], (-0.62, -5.6, -0.3), (-0.72, 0, -0.42), 30], [T["c2"], (-0.8, -4.3, -0.38), (-0.84, 0, -0.5), 30]],
        tags=[dict(t="Exit muscle", at=tuple(ex), dx=-150, dy=230)]))

def scene_c():
    """Back in the kitchen: he drops the same lumps into a funnel. They sit there. Only crumbs fall through, one at a time."""
    reset(); kitchen(); A = Actor(loc=(-0.1, 0.12, 0), rz=-0.8); dur = T["d"] - T["c2"]; L = lambda t: t - T["c2"]
    for o in bpy.data.objects:
        if o.name.startswith(("plate", "cup")): o.location.y += 0.62
    fx, fy = -0.56, -0.16; glass = mat("glass", (0.80, 0.93, 0.96), 0.1, alpha=0.32); plastic = mat("funnel", (0.25, 0.74, 0.72), 0.3, alpha=0.62)
    cyl("jar", glass, (fx, fy, 0.955 + 0.08), 0.062, 0.16, verts=40, fill="NOTHING"); cyl("jar_base", glass, (fx, fy, 0.958), 0.062, 0.006, verts=40)
    cyl("funnel_cone", plastic, (fx, fy, 1.185), 0.02, 0.13, r2=0.125, verts=48, fill="NOTHING"); cyl("funnel_spout", plastic, (fx, fy, 1.085), 0.02, 0.075, verts=24, fill="NOTHING"); torus("funnel_rim", mat("funnel_rim", (0.2, 0.62, 0.6), 0.3), (fx, fy, 1.25), 0.125, 0.007)
    tO, tLi = L(at("only")), L(at("little")); taps = [tO, tLi + 0.05]
    tap = lambda t: sum(math.exp(-((t - c) / 0.06) ** 2) for c in taps)
    lumps = [(0.05, 0.0, 0.0, 1.262, 1.0), (0.044, -0.055, 0.02, 1.25, 4.0), (0.042, 0.055, -0.02, 1.248, 6.0), (0.04, 0.01, 0.055, 1.25, 8.0)]
    for i, (r, dx, dy, z, seed) in enumerate(lumps):
        o = lump("hero" if i == 0 else f"lump{i}", r, seed); drop = 0.35 if i == 0 else 0.0
        for f in range(0, int(dur * FPS) + 2):
            t = f / FPS; zz = z + (0.22 * (1 - sm(t / drop)) if drop else 0) - 0.006 * tap(t) + 0.004 * tap(t - 0.08)
            K(o, t, loc=(fx + dx, fy + dy, zz), rot=(seed, seed * 2 + 0.3 * tap(t), seed * 0.7))
    for i in range(6):                                              # one crumb at a time
        t0 = 0.3 + i * 0.36; b = lump(f"drip{i}", 0.017, 40 + i); px, py = fx + 0.018 * math.cos(i * 2.4), fy + 0.018 * math.sin(i * 2.4)
        K(b, 0, loc=(fx, fy, 1.06), scale=0.0005); K(b, t0, loc=(fx, fy, 1.06), scale=0.0005); K(b, t0 + 0.05, loc=(fx, fy, 1.045), scale=0.017); K(b, t0 + 0.22, loc=(px, py, 0.975 + 0.012 * (i // 3)), scale=0.017); linear(b)
    def fn(t):
        d = {}; k = tap(t)
        d["handR"] = pw(t, [(0, (-0.44, -0.3, 1.5)), (0.14, (-0.47, -0.22, 1.46)), (0.5, (-0.3, -0.34, 1.33)), (dur, (-0.3, -0.34, 1.33))])
        d["handR"] = tuple(a + b for a, b in zip(d["handR"], (-0.09 * k, 0.05 * k, -0.02 * k)))
        d["handL"] = (0.3, -0.1, 0.92)
        d["head"] = pw(t, [(0, (0.3, -0.1)), (0.5, (0.38, -0.12)), (tLi + 0.3, (0.38, -0.12)), (dur, (0.1, 0.5))])
        d["spine"] = pw(t, [(0, (0.3, 0.05)), (0.6, (0.42, 0.08)), (dur, (0.36, 0.05))])
        return d
    A.act(dur, fn); A.blink([0.9, 1.9]); A.brows([(0, 0.004), (tLi, 0.004), (dur, 0.012)]); A.bake(); export("c", dur); SCENES.append(dict(id="c", t0=T["c2"]))
    SHOTS.append(dict(id="c2", scene="c", t0=T["c2"], t1=T["d"], lab=[[0, "Like a funnel"]], look=[[0, DAY]], lampPos=LAMP, mats={"win_glass": [[0, "#9ed4ff"]], "lamp_bulb": [[0, "#3a352c"]]},
        cam=[[T["c2"], (-0.1, -2.75, 1.42), (-0.4, 0, 1.2), 30], [T["d"], (-0.2, -2.4, 1.36), (-0.44, 0, 1.15), 30]]))

def scene_d():
    """Inside again: the walls squeeze the bite and wear it down to crumbs. A crumb is small enough and leaves. The bite, still too big, is pushed back."""
    reset(); dur = T["e"] - T["d"]; L = lambda t: t - T["d"]; ao = stomach(); liquid(-0.3)
    for i, (r, x, z, y) in enumerate([(0.17, 0.3, -0.5, 0.2), (0.15, 0.52, -0.2, 0.15), (0.14, 0.1, -0.82, 0.22)]):
        o = lump(f"meal{i}", r, 10 + i * 2.3, loc=(x, y, z)); K(o, 0, loc=(x, y, z)); K(o, dur, loc=(x - 0.04, y, z - 0.03))
    U0 = 0.52; hero = lump("hero", 0.2, 1.0)
    tg = [L(at("grinds")) + 0.1, L(at("solid")) + 0.12, L(at("down")) + 0.08]; sizes = [0.21, 0.18, 0.155, 0.135]
    t2, tBig, tPush, tRound = L(T["d1b"]), L(at("bigger")), L(at("pushed")), L(at("round"))
    def hsize(t):
        s = sizes[0]
        for i, c in enumerate(tg): s += (sizes[i + 1] - sizes[i]) * sm((t - c + 0.06) / 0.14)
        return s
    upath = [(0, U0), (tBig - 0.3, U0 + 0.005), (tPush - 0.22, 0.628), (tPush + 0.02, 0.632), (tRound + 0.25, 0.5), (dur, 0.49)]
    for f in range(0, int(dur * FPS) + 2):
        t = f / FPS; s = hsize(t); sq = sum(math.exp(-((t - c) / 0.09) ** 2) for c in tg); p = spos(pw(t, upath), -0.05, 0.17)
        K(hero, t, loc=p, rot=(1.0 + 0.5 * t + (t > tPush) * (t - tPush) * 3.5, 0.6 * t, 0.4 + 0.3 * t), scale=(s * (1 + 0.18 * sq), s, s * (1 - 0.3 * sq)))
    waves = [(c - 0.3, c + 0.12, U0 - 0.05, U0 + 0.01, 0.62 - 0.07 * i, 0.03) for i, c in enumerate(tg)]
    waves += [(tPush - 0.1, tRound + 0.2, 0.64, 0.5, 0.5, 0.03)]
    crumbs = []
    for i in range(9):                                              # each squeeze breaks off crumbs
        c = tg[i // 3]; b = lump(f"crumb{i}", 0.027, 50 + i); p0 = spos(U0, -0.05, 0.17); a = i * 2.2
        p1 = spos(U0 + 0.035 + 0.012 * (i % 3), -0.45 + 0.4 * ((i * 7) % 5) / 4, 0.1 + 0.03 * (i % 3)); rest = Vector((p1.x, p1.y, p1.z - 0.05))
        K(b, 0, loc=p0, scale=0.0005); K(b, c - 0.02, loc=p0, scale=0.0005); K(b, c + 0.18, loc=p1, scale=0.027); K(b, c + 0.9, loc=rest, scale=0.027); crumbs.append((b, rest))
    # the two-millimetre crumb, and the bracket that measures it
    star, srest = crumbs[4]; m0 = Vector((srest.x - 0.06, 0.08, srest.z + 0.2)); K(star, t2 - 0.5, loc=srest); K(star, t2 - 0.05, loc=m0, rot=(0.3, 0.2, 0.1)); tSm = L(at("smaller"))
    K(star, tSm - 0.05, loc=m0, rot=(0.5, 0.6, 0.2)); K(star, tSm + 0.45, loc=spos(U_RING - 0.03, 0, 0.1)); K(star, tSm + 0.7, loc=spos(U_RING + 0.02, 0, 0.1)); K(star, tSm + 1.3, loc=spos(0.8, 0, 0.1)); K(star, tSm + 2.2, loc=spos(0.95, 0, 0.1))
    white = mat("measure", (1, 1, 1), 0.4, emit=0.6); w = 0.04; br = bpy.data.objects.new("bracket", None); bpy.context.scene.collection.objects.link(br); br.location = m0 + Vector((0, -0.06, -0.075))
    for lo, hi in (((-w, -0.003, -0.004), (w, 0.003, 0.004)), ((-w - 0.004, -0.003, -0.004), (-w + 0.004, 0.003, 0.03)), ((w - 0.004, -0.003, -0.004), (w + 0.004, 0.003, 0.03))):
        o = box("bracket_part", white, lo, hi); o.parent = br
    K(br, 0, scale=0.0005); K(br, t2 + 0.02, scale=0.0005); K(br, t2 + 0.2, scale=1.0); K(br, tSm - 0.12, scale=1.0); K(br, tSm + 0.02, scale=0.0005)
    for i, (b, rest) in enumerate(crumbs):                          # the other crumbs follow it out while the muscle is open
        if b is star or i % 2: continue
        t0 = tSm + 0.25 + 0.12 * i; K(b, t0, loc=rest); K(b, t0 + 0.5, loc=spos(U_RING, 0.1 * ((i % 3) - 1), 0.1)); K(b, t0 + 1.3, loc=spos(0.82, 0, 0.1)); K(b, t0 + 2.2, loc=spos(0.96, 0, 0.1))
    ring = [(0, 0.75), (tSm + 0.2, 0.75), (tSm + 0.42, 1.4), (tBig + 0.3, 1.35), (tPush - 0.25, 1.2), (tPush - 0.05, 0.4), (tRound, 0.42), (dur, 0.7)]
    squeeze(ao, dur, waves=waves, ring=ring, step=1); export("d", dur); SCENES.append(dict(id="d", t0=T["d"]))
    h = spos(U0, -0.05, 0); ex = spos(U_RING, 0, 0)
    SHOTS.append(dict(id="d1", scene="d", t0=T["d"], t1=T["d1b"], lab=[[0, "Inside your stomach"]], look=[[0, INSIDE]],
        cam=[[T["d"], (h.x + 0.25, -5.6, h.z + 0.34), (h.x + 0.1, 0, h.z + 0.2), 30], [T["d1b"], (h.x - 0.05, -3.5, h.z + 0.16), (h.x - 0.1, 0, h.z + 0.05), 30]]))
    SHOTS.append(dict(id="d1b", scene="d", t0=T["d1b"], t1=T["d2"], lab=[[0, "Small enough to leave"]], look=[[0, INSIDE]],
        cam=[[T["d1b"], (m0.x + 0.02, -1.15, m0.z - 0.05), (m0.x, 0, m0.z - 0.09), 30], [at("smaller") - 0.1, (m0.x, -1.0, m0.z - 0.06), (m0.x, 0, m0.z - 0.09), 30], [at("smaller") + 0.75, (ex.x + 0.25, -3.4, ex.z + 0.12), (ex.x + 0.12, 0, ex.z + 0.02), 30], [T["d2"], (ex.x + 0.2, -3.3, ex.z + 0.12), (ex.x + 0.08, 0, ex.z + 0.02), 30]],
        tags=[dict(t="2 mm", at=tuple(m0 + Vector((0, 0, -0.075))), dx=0, dy=70, big=1, t1=at("smaller") - 0.1)]))
    SHOTS.append(dict(id="d2", scene="d", t0=T["d2"], t1=T["e"], lab=[[0, "Too big: sent back"]], look=[[0, INSIDE]],
        cam=[[T["d2"], (ex.x + 0.5, -4.9, ex.z + 0.2), (ex.x + 0.38, 0, ex.z + 0.04), 30], [T["e"], (ex.x + 0.62, -4.5, ex.z + 0.18), (ex.x + 0.5, 0, ex.z + 0.02), 30]],
        tags=[dict(t="Exit muscle", at=tuple(ex), dx=40, dy=230)]))

def scene_e():
    """Evening, same kitchen: the plate is clean, the lamp is on, the window on his belly shows only crumbs left. He shakes his head at "not slow" and pats his belly at "thorough"."""
    reset(); hands = kitchen(); A = Actor(loc=(0.05, 0, 0)); dur = T["end"] - T["e"]; L = lambda t: t - T["e"]
    clock_time(hands, 0, 16.9); clock_time(hands, dur, 16.93)
    tN, tTh = L(at("not")), L(at("thorough")); pat = lambda t: sum(math.exp(-((t - c) / 0.07) ** 2) for c in (tTh + 0.08, tTh + 0.36))
    def fn(t):
        d = {}; k = pat(t)
        d["handR"] = (-0.2 + 0.0 * k, -0.205 - 0.035 * (1 - k) + 0.0, 1.1); d["handL"] = (0.27, -0.03, 0.875)
        shake = 0.3 * math.sin((t - tN + 0.1) * 13) * math.exp(-((t - tN - 0.15) / 0.3) ** 2)
        hx = pw(t, [(0, 0.4), (tN - 0.25, 0.36), (tN + 0.1, 0.06), (tTh - 0.2, 0.04), (tTh + 0.12, 0.2), (tTh + 0.32, 0.0), (dur, 0.02)])
        d["head"] = (hx, shake); d["spine"] = pw(t, [(0, (0.06, 0)), (tN, (0.0, 0)), (dur, (-0.03, 0))]); d["shrug"] = 0.0
        return d
    A.act(dur, fn); A.blink([0.5, tTh - 0.25]); A.brows([(0, 0.0), (tN, 0.008), (tTh, 0.012), (dur, 0.012)])
    belly_window(A, [(0.008, 0.035, -0.022), (0.006, 0.018, -0.03), (0.005, 0.045, -0.034), (0.005, 0.0, -0.036)])
    A.bake(); export("e", dur); SCENES.append(dict(id="e", t0=T["e"]))
    SHOTS.append(dict(id="e", scene="e", t0=T["e"], t1=T["end"], lab=[[0, "That evening"]], note="Not personal advice", look=[[0, DUSK]], lampPos=LAMP,
        mats={"win_glass": [[0, "#ff8f42"]], "lamp_bulb": [[0, "#ffd9a0"]]},
        cam=[[T["e"], (0.2, -2.9, 1.34), (0.06, 0, 1.33), 30], [at("not") + 0.3, (0.15, -3.2, 1.36), (0.02, 0, 1.34), 30], [T["end"], (0.0, -4.5, 1.4), (-0.1, 0, 1.25), 30]]))

for name, fn in (("a", scene_a), ("b", scene_b), ("c", scene_c), ("d", scene_d), ("e", scene_e)):
    if ONLY in (None, name): fn()
if ONLY is None:
    json.dump(dict(fps=FPS, scenes=SCENES, shots=SHOTS, T=T), open(os.path.join(OUT, "shots.json"), "w", encoding="utf-8", newline="\n"), indent=1)
else:
    p = os.path.join(OUT, "shots.json"); old = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else dict(fps=FPS, scenes=[], shots=[], T=T)
    ids = {s["id"] for s in SCENES}; old["scenes"] = [s for s in old["scenes"] if s["id"] not in ids] + SCENES; old["shots"] = sorted([s for s in old["shots"] if s["scene"] not in ids] + SHOTS, key=lambda s: s["t0"]); old["scenes"].sort(key=lambda s: s["t0"])
    json.dump(old, open(p, "w", encoding="utf-8", newline="\n"), indent=1)
print("BUILD_OK", round(time.time() - T00, 1), "s")
