"""Per-video acting and props for the stomach script, opening line: "Some of your lunch is still in your stomach."
Built by Blender with no screen:  blender -b --factory-startup -P act_opening.py -- <person.glb> <out.glb>
The person takes the last bite from the plate on the counter, eats it, chews, and rests the hand by the belly.
Everything here is written for this one script: the counter, the plate, the bite and every key pose."""
import bpy, sys, math, time
from mathutils import Vector, Matrix, Quaternion
T0 = time.time()
SRC, OUT = sys.argv[sys.argv.index("--") + 1:][:2]
FPS, END = 30, 126
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.fps = FPS; sc.frame_start = 0; sc.frame_end = END
bpy.ops.import_scene.gltf(filepath=SRC)
for o in list(bpy.data.objects):
    if o.type == "MESH" and o.parent is None: bpy.data.objects.remove(o)          # importer's stray bone shape
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
rig.animation_data_clear(); rig.animation_data_create()
for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = Quaternion(); pb.location = (0, 0, 0)

def mat(name, rgb, rough=0.5, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; return m
def add(obj, m, smooth=True):
    obj.data.materials.append(m)
    if smooth:
        for p in obj.data.polygons: p.use_smooth = True
    return obj
# ---- props for this script: a kitchen counter, the lunch plate, what is left of the meal, the last bite ----
wood, white, food, steel = mat("counter", (0.62, 0.42, 0.24), 0.55), mat("plate", (0.93, 0.91, 0.86), 0.3), mat("food", (1.0, 0.62, 0.16), 0.4), mat("steel", (0.75, 0.78, 0.8), 0.3, 0.9)
bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.42, -0.5, 0.955)); top = add(bpy.context.object, wood, False); top.scale = (1.1, 0.5, 0.05); top.name = "counter_top"
bpy.ops.object.modifier_add(type="BEVEL"); top.modifiers[-1].width = 0.012; top.modifiers[-1].segments = 3
bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.42, -0.52, 0.465)); body = add(bpy.context.object, mat("cabinet", (0.86, 0.84, 0.78), 0.6), False); body.scale = (1.04, 0.42, 0.93); body.name = "counter_body"
for x in (-0.68, -0.16):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.012, depth=0.16, location=(x, -0.737, 0.62), rotation=(0, math.pi / 2, 0)); add(bpy.context.object, steel).name = "handle"
bpy.ops.mesh.primitive_cylinder_add(radius=0.15, depth=0.016, vertices=48, location=(-0.3, -0.46, 0.99)); plate = add(bpy.context.object, white); plate.name = "plate"
bpy.ops.mesh.primitive_torus_add(major_radius=0.15, minor_radius=0.012, major_segments=48, minor_segments=10, location=(-0.3, -0.46, 0.998)); add(bpy.context.object, white).name = "plate_rim"
for i, (x, y, r) in enumerate([(-0.36, -0.44, 0.02), (-0.33, -0.5, 0.017), (-0.25, -0.5, 0.012)]):                 # crumbs left on the plate
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=r, location=(x, y, 1.0 + r * 0.6)); c = add(bpy.context.object, food); c.scale.z = 0.7; c.name = f"crumb{i}"
bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=0.11, vertices=32, location=(-0.72, -0.5, 1.035)); add(bpy.context.object, mat("cup", (0.5, 0.83, 0.78), 0.35)).name = "cup"
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.032, location=(-0.27, -0.42, 1.03)); bite = add(bpy.context.object, food); bite.name = "bite"

# ---- acting: hands driven by targets, then baked onto the bones ----
def target(name, loc):
    e = bpy.data.objects.new(name, None); sc.collection.objects.link(e); e.location = loc; return e
def ik(bone, tgt, pole_angle=None):
    c = rig.pose.bones[bone].constraints.new("IK"); c.target = tgt; c.chain_count = 4; return c
R, L = target("handR", (-0.27, -0.4, 1.07)), target("handL", (0.25, -0.08, 0.9))
ik("lowerarm02.R", R); ik("lowerarm02.L", L)
MOUTH = Vector((-0.045, -0.235, 1.45))
def key_loc(o, f, loc, interp="BEZIER"):
    o.location = loc; o.keyframe_insert("location", frame=f)
# right hand: holding the bite at the plate -> lift to the mouth -> hold -> down to rest beside the belly
for f, p in [(0, (-0.27, -0.4, 1.07)), (4, (-0.26, -0.4, 1.09)), (15, MOUTH), (22, MOUTH + Vector((0.0, 0.0, -0.005))), (40, (-0.2, -0.22, 1.0)), (END, (-0.2, -0.215, 1.005))]: key_loc(R, f, p)
for f, p in [(0, (0.25, -0.08, 0.9)), (18, (0.25, -0.1, 0.905)), (60, (0.25, -0.08, 0.9)), (END, (0.25, -0.085, 0.9))]: key_loc(L, f, p)
# the bite rides in the fingers, then is gone once it is in the mouth
for f in range(0, 19):
    sc.frame_set(f); key_loc(bite, f, Vector(R.location) + Vector((0.035, -0.045, 0.03)))
bite.scale = (1, 1, 1); bite.keyframe_insert("scale", frame=16); bite.scale = (0.001, 0.001, 0.001); bite.keyframe_insert("scale", frame=18)
bite.scale = (1, 1, 1); bite.keyframe_insert("scale", frame=0)

def turn(bone, f, rx=0.0, ry=0.0, rz=0.0):                      # world-axis turn from the rest pose, keyed
    pb = rig.pose.bones[bone]; pb.rotation_quaternion = Quaternion(); bpy.context.view_layer.update()
    m = pb.matrix.copy(); h = Matrix.Translation(m.translation)
    pb.matrix = h @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X") @ h.inverted() @ m
    bpy.context.view_layer.update(); pb.keyframe_insert("rotation_quaternion", frame=f)
# head looks at the plate, dips to the bite, lifts while chewing, settles; small turn toward the hand
for f, rx, rz in [(0, 0.30, -0.22), (6, 0.24, -0.16), (15, 0.16, -0.05), (24, 0.02, 0.0), (48, -0.04, 0.04), (80, 0.0, 0.0), (END, 0.02, -0.02)]: turn("head", f, rx=rx, rz=rz)
for f, rx in [(0, 0.10), (15, 0.07), (30, 0.0), (END, 0.0)]: turn("neck01", f, rx=rx)
# the body leans in for the bite and straightens
for b, k in (("spine03", 1.0), ("spine02", 0.8)):
    for f, rx in [(0, 0.07), (14, 0.05), (34, -0.015), (60, 0.0), (END, 0.0)]: turn(b, f, rx=rx * k)
# jaw: opens for the bite, then chews, each chew smaller
jaw = [(0, 0.0), (10, 0.0), (14, 0.22), (18, 0.02)]
for i in range(7): jaw += [(22 + i * 8, 0.11 - i * 0.012), (26 + i * 8, 0.01)]
jaw += [(84, 0.0), (END, 0.0)]
for f, rx in jaw: turn("jaw", f, rx=rx)
# bake the targets into bone keys so the file needs no rig logic to play
bpy.context.view_layer.objects.active = rig; rig.select_set(True); bpy.ops.object.mode_set(mode="POSE"); bpy.ops.pose.select_all(action="SELECT")
bpy.ops.nla.bake(frame_start=0, frame_end=END, step=1, only_selected=True, visual_keying=True, clear_constraints=True, use_current_action=True, bake_types={"POSE"})
bpy.ops.object.mode_set(mode="OBJECT")
for e in (R, L): bpy.data.objects.remove(e)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_animations=True, export_animation_mode="SCENE", export_frame_range=True, export_force_sampling=True, export_apply=True, export_yup=True, export_skins=True, export_optimize_animation_size=True)
print("ACT_OK", OUT, "seconds", round(time.time() - T0, 1))
