import math, random
from mathutils import Vector

HERO = (1.0, 0.40, 0.03)

WHO = dict(
    gender=0.0, age=59, height=1.62, weight=0.55, muscle=0.4,
    ancestry=dict(african=0.75, caucasian=0.25, asian=0.0),
    skin=(0.27, 0.15, 0.09), lips=(0.29, 0.14, 0.11), eyes=(0.07, 0.04, 0.02), rosy=0.12,
    face={"head/head-oval": 0.3, "cheek/cheek-volume": 0.3, "cheek/cheek-bones": 0.2,
          "nose/nose-scale-horiz": 0.25, "mouth/mouth-scale-horiz": 0.15,
          "mouth/mouth-lowerlip-volume": 0.2, "chin/chin-width": -0.15},
    brows=dict(colour=(0.06, 0.05, 0.05), thick=0.005, arch=0.004),
    lashes=True,
    hair=dict(colour=(0.40, 0.39, 0.38), top=0.022, sides=0.008, fringe=0.003,
              rough=0.004, texture="back", part=None),
    clothes=[
        dict(kind="trousers", colour=(0.10, 0.12, 0.07), ease=0.016, flare=0.005, leg=0.96),
        dict(kind="top", colour=(0.20, 0.10, 0.45), sleeve=0.8, ease=0.02, drape=0.025,
             neck=0.075, vneck=0.06, folds=0.003),
        dict(kind="shoes", colour=(0.22, 0.12, 0.06), sole_colour=(0.85, 0.82, 0.75), top=0.01),
    ],
)


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ramp(t, a, b):
    if b <= a:
        return 1.0 if t >= a else 0.0
    return sm(clamp((t - a) / (b - a)))


def lerp3(p, q, k):
    return (p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k)


def P(v):
    return (float(v[0]), float(v[1]), float(v[2]))


def seg(name, m, p0, p1, r, verts=12):
    a = Vector(p0)
    b = Vector(p1)
    d = b - a
    L = d.length
    d.normalize()
    al = math.asin(max(-1.0, min(1.0, -d.y)))
    be = math.atan2(d.x, d.z)
    c = (a + b) * 0.5
    return cyl(name, m, (c.x, c.y, c.z), r, L, rot=(al, be, 0.0), verts=verts)


def xroll(name, m, length, r, n=28):
    verts = []
    faces = []
    for side in (-0.5, 0.5):
        for k in range(n):
            a = 2 * math.pi * k / n
            verts.append((side * length, r * math.cos(a), r * math.sin(a)))
    for k in range(n):
        k2 = (k + 1) % n
        faces.append((k, k2, n + k2, n + k))
    faces.append(tuple(range(n)))
    faces.append(tuple(range(2 * n - 1, n - 1, -1)))
    return mesh(name, m, verts, faces)


def shoulder(A, side):
    h = WHO["height"]
    rr = A.restR if side == "R" else A.restL
    sx = 0.105 * h * (1.0 if side == "L" else -1.0)
    sz = max(0.818 * h, float(rr[2]) + 0.9 * float(A.reach))
    return Vector((sx, 0.0, sz))


def safe(A, side, p, k=0.8):
    s = shoulder(A, side)
    v = Vector(p) - s
    L = k * float(A.reach)
    if v.length > L:
        v = v * (L / v.length)
    q = s + v
    return (q.x, q.y, q.z)


def counter_y(A, side, x, z, k=0.8, ymin=-0.36):
    s = shoulder(A, side)
    L = k * float(A.reach)
    rem = L * L - (x - s.x) ** 2 - (z - s.z) ** 2
    if rem <= 0.0:
        return s.y - 0.06
    return max(ymin, s.y - math.sqrt(rem))


def cam_frac(C, T, lens, Pt):
    f = (Vector(T) - Vector(C)).normalized()
    r = f.cross(Vector((0.0, 0.0, 1.0))).normalized()
    u = r.cross(f)
    v = Vector(Pt) - Vector(C)
    d = v.dot(f)
    return (0.5 + 0.5 * (v.dot(r) / d) / (4.5 / lens), 0.5 - 0.5 * (v.dot(u) / d) / (8.0 / lens))


def aim_at(C, lens, Pt, want, x=0.0, z=0.0):
    lo = Pt[1] - 6.0
    hi = Pt[1] + 6.0
    for _ in range(50):
        mid = 0.5 * (lo + hi)
        yf = cam_frac(C, (x, mid, z), lens, Pt)[1]
        if yf < want:
            lo = mid
        else:
            hi = mid
    return (x, 0.5 * (lo + hi), z)


def look_kitchen():
    return look(bg="#e9e2d6", keyc="#fff0da", keyi=2.6, hemi=1.0, sky="#d6eaf4",
                ground="#8a7058", keyp=(2.4, -3.2, 4.6), env=0.15)


def look_inside():
    return look(bg="#13283a", keyc="#fff4ea", keyi=3.0, hemi=1.2, sky="#d8e6ff",
                ground="#5a2a30", keyp=(1.5, -3.0, 4.0), env=0.2)


def kitchen(plate_xy, mug_xy, edge):
    m_floor = mat("k_floor", (0.50, 0.34, 0.20), rough=0.7)
    m_wall = mat("k_wall", (0.88, 0.82, 0.72), rough=0.9)
    m_win = mat("k_win", (0.72, 0.88, 0.98), rough=0.2, emit=0.8)
    m_trim = mat("k_trim", (0.95, 0.95, 0.93), rough=0.5)
    m_cab = mat("k_cab", (0.30, 0.47, 0.38), rough=0.6)
    m_top = mat("k_top", (0.90, 0.88, 0.84), rough=0.35)
    m_plate = mat("k_plate", (0.97, 0.97, 0.95), rough=0.25)
    m_mug = mat("k_mug", (0.42, 0.62, 0.80), rough=0.4)
    m_leaf = mat("k_leaf", (0.15, 0.45, 0.15), rough=0.6)
    m_pot = mat("k_pot", (0.92, 0.92, 0.90), rough=0.5)
    box("floor", m_floor, (-4, -4, -0.05), (4, 2, 0.0))
    box("wall", m_wall, (-4, 1.25, 0), (4, 1.35, 3.2))
    box("win", m_win, (-1.15, 1.22, 1.05), (-0.3, 1.25, 1.85))
    box("win_bar", m_trim, (-0.75, 1.20, 1.05), (-0.70, 1.22, 1.85))
    box("win_sill", m_trim, (-1.2, 1.12, 1.0), (-0.25, 1.25, 1.05))
    box("back_cab", m_cab, (-4, 0.65, 0), (4, 1.25, 0.86))
    box("back_top", m_top, (-4, 0.62, 0.86), (4, 1.25, 0.90))
    box("island", m_cab, (-0.78, edge - 0.60, 0), (0.78, edge - 0.04, 0.88))
    box("island_top", m_top, (-0.82, edge - 0.64, 0.88), (0.82, edge, 0.92), bevel=0.008)
    cyl("pot", m_pot, (0.62, 0.95, 0.99), 0.07, 0.18, r2=0.055)
    ball("plant", m_leaf, (0.62, 0.95, 1.16), 0.13, scale=(1.0, 0.8, 0.9))
    cyl("mug", m_mug, (mug_xy[0], mug_xy[1], 0.965), 0.042, 0.09)
    torus("mug_h", m_mug, (mug_xy[0] + 0.048, mug_xy[1], 0.965), 0.025, 0.007, (math.pi / 2, 0, 0))
    px, py = plate_xy
    parts = [cyl("plate", m_plate, (px, py, 0.93), 0.12, 0.02),
             torus("plate_rim", m_plate, (px, py, 0.94), 0.11, 0.008, (0, 0, 0))]
    m_food = mat("k_food", HERO, rough=0.5, emit=0.25)
    for k, (dx, dy) in enumerate([(-0.03, 0.02), (0.035, -0.01), (0.0, -0.045)]):
        parts.append(lump("crumb%d" % k, 0.022, 3 + k, m_food, (px + dx, py + dy, 0.955)))
    return group("plate_g", parts, loc=(px, py, 0.92))


# ---------------------------------------------------------------- scene 1: the meal
def scene_meal():
    T0, T1 = 0.0, 2.5
    dur = begin("meal", T0, T1)
    LK = look_kitchen()
    A = Actor(WHO, loc=(0, 0, 0), rz=0.0)
    ch = A.chest
    be = A.belly
    yR = counter_y(A, "R", -0.20, 0.944)
    yL = counter_y(A, "L", 0.20, 0.944)
    edge = min(float(be[1]) - 0.035, max(yR, yL) + 0.06)
    yR = min(yR, edge - 0.05)
    yL = min(yL, edge - 0.05)
    kitchen((0.0, edge - 0.30), (0.34, edge - 0.30), edge)

    cz = 0.5 * (ch[2] + be[2])
    oy = min(ch[1], be[1]) - 0.04
    cx = 0.03
    m_ov = mat("ov_mat", (1.0, 0.55, 0.62), rough=0.4, alpha=0.6, emit=0.35)
    m_ovf = mat("ov_food", HERO, rough=0.4, emit=0.9)
    bag = [(0.03, 0.155, 0.012), (0.035, 0.13, 0.015), (0.045, 0.095, 0.042), (0.06, 0.05, 0.052),
           (0.05, 0.0, 0.054), (0.025, -0.045, 0.05), (-0.015, -0.07, 0.042), (-0.055, -0.075, 0.034),
           (-0.085, -0.062, 0.026), (-0.105, -0.045, 0.019), (-0.118, -0.033, 0.015)]
    parts = []
    for k, (dx, dz, r) in enumerate(bag):
        parts.append(ball("ov_%d" % k, m_ov, P(A.place((cx + dx, oy, cz + dz))), r, scale=(1.0, 0.45, 1.0)))
    ovl = group("ovl", parts, loc=P(A.place((cx, oy, cz))))
    K(ovl, 0.0, scale=0.75)
    K(ovl, 0.35, scale=1.0)
    for tw in (at("absorbs"), at("food")):
        lt = local(tw)
        K(ovl, lt - 0.05, scale=1.0)
        K(ovl, lt + 0.12, scale=1.07)
        K(ovl, lt + 0.35, scale=1.0)
    bits = [(0.05, 0.03), (0.025, -0.025), (0.075, 0.0), (0.0, -0.055), (0.055, 0.065)]
    bobjs = []
    for k, (dx, dz) in enumerate(bits):
        bobjs.append((ball("ovbit_%d" % k, m_ovf, P(A.place((cx + dx, oy - 0.004, cz + dz))), 0.011), dx, dz))

    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        for k, (b, dx, dz) in enumerate(bobjs):
            w = 0.006
            p = A.place((cx + dx + w * math.sin(3.1 * t + k * 1.7), oy - 0.004, cz + dz + w * math.cos(2.7 * t + k)))
            K(b, t, loc=P(p), scale=clamp(0.75 + t / 0.35 * 0.25, 0.0, 1.0))

    hr = (-0.20, yR, 0.944)
    hl0 = (0.20, yL, 0.944)
    tgtL = safe(A, "L", (cx + 0.19, oy - 0.06, cz))

    def fn(t):
        tv = t + T0
        k = ramp(tv, 0.2, 0.75)
        hl = lerp3(hl0, tgtL, k)
        hl = (hl[0], hl[1], hl[2] + 0.04 * math.sin(math.pi * k))
        if k < 0.5:
            palmL = ("forward", "down")
        else:
            palmL = ("in", "back")
        smile = 0.3 + 0.12 * bump(tv, 1.7, 0.8)
        brow = 0.15 + 0.4 * bump(tv, at("think"), 0.9)
        gz = pw(tv, [(0.0, 0.0), (0.85, 0.0), (1.15, -0.32), (2.1, -0.32), (2.45, -0.05)])
        nod = pw(tv, [(0.0, 0.02), (0.85, 0.02), (1.15, 0.16), (2.1, 0.16), (2.45, 0.05)])
        return dict(handR=hr, palmR=("forward", "down"), gripR=0.1,
                    handL=hl, palmL=palmL, pointL=ramp(tv, 0.45, 0.75), gripL=0.1 + 0.3 * k,
                    head=(nod, 0.04), gaze=(0.04, gz), smile=smile, brow=brow, jaw=0.05,
                    spine=(0.03, 0.0))

    A.act(dur, fn)
    A.blink([0.9, 2.2])
    end()
    shot("a1", 0.0, 2.5,
         cam=[[0.0, (0.08, -2.95, 1.38), (0.02, 0, 1.12), 30], [2.5, (0.06, -2.68, 1.36), (0.02, 0, 1.12), 30]],
         look=[[0.0, LK]], focus="person")


# ---------------------------------------------------------------- scene 2: the gut model
def scene_back():
    T0, T1 = 23.6, DUR
    dur = begin("back", T0, T1)
    LK = look_kitchen()
    A = Actor(WHO, loc=(0, 0, 0), rz=0.0)
    ch = A.chest
    be = A.belly
    yR = counter_y(A, "R", -0.20, 0.944)
    yL = counter_y(A, "L", 0.20, 0.944)
    edge = min(float(be[1]) - 0.035, max(yR, yL) + 0.06)
    yR = min(yR, edge - 0.05)
    yL = min(yL, edge - 0.05)
    kitchen((0.0, edge - 0.30), (0.34, edge - 0.30), edge)

    cz = 0.5 * (ch[2] + be[2])
    oy = min(ch[1], be[1]) - 0.04
    cx = 0.03
    m_ov = mat("ov_mat", (1.0, 0.55, 0.62), rough=0.4, alpha=0.6, emit=0.35)
    m_ovf = mat("ov_food", HERO, rough=0.4, emit=0.9)
    bag = [(0.03, 0.155, 0.012), (0.035, 0.13, 0.015), (0.045, 0.095, 0.042), (0.06, 0.05, 0.052),
           (0.05, 0.0, 0.054), (0.025, -0.045, 0.05), (-0.015, -0.07, 0.042), (-0.055, -0.075, 0.034),
           (-0.085, -0.062, 0.026), (-0.105, -0.045, 0.019), (-0.118, -0.033, 0.015)]
    parts = []
    for k, (dx, dz, r) in enumerate(bag):
        parts.append(ball("ov_%d" % k, m_ov, P(A.place((cx + dx, oy, cz + dz))), r, scale=(1.0, 0.45, 1.0)))
    ovl = group("ovl", parts, loc=P(A.place((cx, oy, cz))))
    K(ovl, 0.0, scale=0.75)
    bits = [(0.05, 0.03), (0.025, -0.025), (0.075, 0.0), (0.0, -0.055), (0.055, 0.065)]
    bobjs = []
    for k, (dx, dz) in enumerate(bits):
        bobjs.append((ball("ovbit_%d" % k, m_ovf, P(A.place((cx + dx, oy - 0.004, cz + dz))), 0.011), dx, dz))

    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = 0.0; ft = f / FPS
        for k, (b, dx, dz) in enumerate(bobjs):
            w = 0.006
            p = A.place((cx + dx + w * math.sin(3.1 * t + k * 1.7), oy - 0.004, cz + dz + w * math.cos(2.7 * t + k)))
            K(b, ft, loc=P(p), scale=clamp(0.75 + t / 0.35 * 0.25, 0.0, 1.0))

    hr = (-0.20, yR, 0.944)
    hl0 = (0.20, yL, 0.944)
    tgtL = safe(A, "L", (cx + 0.19, oy - 0.06, cz))

    def fn(t):
        tv = 0.0
        k = ramp(tv, 0.2, 0.75)
        hl = lerp3(hl0, tgtL, k)
        hl = (hl[0], hl[1], hl[2] + 0.04 * math.sin(math.pi * k))
        if k < 0.5:
            palmL = ("forward", "down")
        else:
            palmL = ("in", "back")
        smile = 0.3 + 0.12 * bump(tv, 1.7, 0.8)
        brow = 0.15 + 0.4 * bump(tv, at("think"), 0.9)
        gz = pw(tv, [(0.0, 0.0), (0.85, 0.0), (1.15, -0.32), (2.1, -0.32), (2.45, -0.05)])
        nod = pw(tv, [(0.0, 0.02), (0.85, 0.02), (1.15, 0.16), (2.1, 0.16), (2.45, 0.05)])
        return dict(handR=hr, palmR=("forward", "down"), gripR=0.1,
                    handL=hl, palmL=palmL, pointL=ramp(tv, 0.45, 0.75), gripL=0.1 + 0.3 * k,
                    head=(nod, 0.04), gaze=(0.04, gz), smile=smile, brow=brow, jaw=0.05,
                    spine=(0.03, 0.0))

    A.act(dur, fn)
    A.blink([0.5])
    end()
    shot("z1", T0, T1, cam=[[T0, (0.1, -3.3, 1.42), (0.02, 0, 1.12), 30], [T0 + 0.7, (0.08, -2.95, 1.38), (0.02, 0, 1.12), 30]], look=[[T0, LK]], focus="person")


# ---------------------------------------------------------------- scene 2: the gut model
def make_coil():
    pts = []

    def add(x, z, r=0.034):
        pts.append(((x, z), r))

    add(-0.53, 1.97, 0.050)
    add(-0.59, 1.995, 0.044)
    add(-0.65, 1.995, 0.038)
    add(-0.70, 1.955)
    add(-0.725, 1.88)
    add(-0.725, 1.78)
    add(-0.70, 1.67)
    add(-0.65, 1.56)
    add(-0.57, 1.43)
    add(-0.48, 1.31)
    add(-0.40, 1.245)
    rows = [1.22, 0.96, 0.70, 0.44]
    XL, XR, RB = -0.34, 0.34, 0.13
    for ri, z in enumerate(rows):
        if ri % 2 == 0:
            xs = [XL, -0.12, 0.12, XR]
        else:
            xs = [XR, 0.12, -0.12, XL]
        for x in xs:
            add(x, z)
        if ri < len(rows) - 1:
            ccz = z - RB
            if ri % 2 == 0:
                for a in (60, 30, 0, -30, -60):
                    add(XR + RB * math.cos(math.radians(a)), ccz + RB * math.sin(math.radians(a)))
            else:
                for a in (120, 150, 180, 210, 240):
                    add(XL + RB * math.cos(math.radians(a)), ccz + RB * math.sin(math.radians(a)))
    add(-0.44, 0.42)
    add(-0.52, 0.39)
    return pts


def nearest_u(tb, x, z, n=240):
    best = 1e9
    bu = 0.0
    for k in range(n + 1):
        u = k / n
        p = tb.pos(u, 0.0, 0.0)
        d = (p[0] - x) ** 2 + (p[2] - z) ** 2
        if d < best:
            best = d
            bu = u
    return bu


def scene_gut():
    T0, T1 = 2.5, 9.12
    dur = begin("gut", T0, T1)
    LB = look_inside()
    m_cav = mat("g_cavity", (0.34, 0.15, 0.19), rough=0.8)
    box("cavity", m_cav, (-1.8, 0.45, -1.9), (1.8, 0.6, 3.8))

    STOM = [((0.10, 2.60), 0.05), ((0.14, 2.49), 0.065), ((0.23, 2.36), 0.15), ((0.29, 2.17), 0.185),
            ((0.26, 1.97), 0.18), ((0.11, 1.81), 0.15), ((-0.11, 1.77), 0.12), ((-0.31, 1.83), 0.09),
            ((-0.45, 1.93), 0.065), ((-0.55, 1.98), 0.055)]
    COLON = [((-0.61, 0.35), 0.10), ((-0.65, 0.80), 0.105), ((-0.63, 1.20), 0.105), ((-0.46, 1.42), 0.10),
             ((0.0, 1.46), 0.10), ((0.46, 1.42), 0.10), ((0.63, 1.20), 0.105), ((0.65, 0.80), 0.105),
             ((0.59, 0.35), 0.095)]
    st = Tube("stom", STOM, (0.98, 0.52, 0.56), (0.86, 0.38, 0.45), (1.0, 0.72, 0.74),
              wall=0.03, rings=[], folds=(0.02, 0.08, 0.6), rig=True)
    si = Tube("smallint", make_coil(), (1.0, 0.64, 0.55), (0.92, 0.50, 0.44), (1.0, 0.80, 0.70),
              wall=0.012, rings=[], folds=(0.006, 0.03, 0.6), rig=True)
    co = Tube("colon", COLON, (0.80, 0.50, 0.66), (0.66, 0.38, 0.55), (0.90, 0.66, 0.80),
              wall=0.022, rings=[], folds=(0.015, 0.09, 0.6), rig=True)
    K(co.root, 0.0, loc=(0, 0.2, 0))

    m_bit = mat("g_bit", HERO, rough=0.4, emit=0.9)
    uc = nearest_u(st, 0.15, 1.95)
    N = 6
    sp = []
    ip = []
    for i in range(N):
        sp.append(ball("sbit_%d" % i, m_bit, P(st.pos(uc, 0.0, 0.0)), 0.03))
        ip.append(ball("ibit_%d" % i, m_bit, P(si.pos(0.02, 0.0, 0.0)), 0.022))
    U_SPEED = 0.12
    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        tv = t + T0
        for i in range(N):
            tg = at("most") + 0.13 * i
            ta = tg + 0.9
            if tv < tg:
                u = uc + 0.09 * math.sin(1.6 * tv + i * 1.1) + (i - 2.5) * 0.02
                s = 0.5 * math.sin(1.25 * tv + i * 2.1)
                K(sp[i], t, loc=P(st.pos(clamp(u, 0.05, 0.95), s, 0.0)), scale=1.0)
            elif tv < ta:
                k = ramp(tv, tg, ta)
                u0 = clamp(uc + 0.09 * math.sin(1.6 * tg + i * 1.1) + (i - 2.5) * 0.02, 0.05, 0.95)
                s0 = 0.5 * math.sin(1.25 * tg + i * 2.1)
                K(sp[i], t, loc=P(st.pos(u0 + (0.985 - u0) * k, s0 * (1 - k), 0.0)), scale=1.0)
            else:
                K(sp[i], t, loc=P(st.pos(0.985, 0.0, 0.0)), scale=0.0005)
            if tv < ta:
                K(ip[i], t, loc=P(si.pos(0.02, 0.0, 0.0)), scale=0.0005)
            else:
                u = min(0.97, 0.02 + U_SPEED * (tv - ta))
                s = 0.25 * math.sin(2.0 * tv + i) * clamp((tv - ta) / 0.4)
                K(ip[i], t, loc=P(si.pos(u, s, 0.0)), scale=1.0)
    for i in range(N):
        st.keep_inside(sp[i], 0.03)
        si.keep_inside(ip[i], 0.022)
    sound(at("most") + 0.05, "whoosh")
    end()
    shot("b1", 2.5, 5.3,
         cam=[[2.5, (0.02, -2.6, 2.15), (0.0, 0, 2.13), 30], [5.3, (-0.12, -2.45, 2.10), (-0.12, 0, 2.08), 30]],
         look=[[2.5, LB]], focus=st.root.name)
    shot("b2", 5.3, 9.12,
         cam=[[5.3, (-0.45, -2.6, 1.80), (-0.45, 0, 1.76), 30],
              [6.12, (-0.43, -2.8, 1.74), (-0.40, 0, 1.70), 30],
              [7.4, (0.0, -5.4, 0.88), (0.0, 0, 0.86), 30],
              [8.3, (0.0, -5.2, 0.88), (0.0, 0, 0.87), 30],
              [9.12, (0.0, -1.3, 0.96), (0.0, 0, 0.96), 30]],
         look=[[5.3, LB]], focus=si.root.name)


# ---------------------------------------------------------------- scene 3: the inner wall (cut half-tube)
R_W = 0.48
ZC_W = 0.48
F_W = 0.16
FW_W = 0.15
FOLDS = [0.25, 0.85]
AMAX = 1.1


def rin(y):
    r = R_W
    for yc in FOLDS:
        r -= F_W * math.exp(-((y - yc) / FW_W) ** 2)
    return r


def drin(y):
    d = 0.0
    for yc in FOLDS:
        d += F_W * math.exp(-((y - yc) / FW_W) ** 2) * 2.0 * (y - yc) / (FW_W ** 2)
    return d


def zin(x, y):
    r = rin(y)
    return ZC_W - math.sqrt(max(0.0, r * r - x * x))


def r_mid(y):
    return R_W + 0.05


def r_out(y):
    return R_W + 0.17


def shell(name, m, fin, fout, y0, y1, ny, na):
    ys = [y0 + (y1 - y0) * j / (ny - 1) for j in range(ny)]
    As = [-AMAX + 2 * AMAX * i / (na - 1) for i in range(na)]
    verts = []
    faces = []
    for y in ys:
        r = fin(y)
        for a in As:
            verts.append((r * math.sin(a), y, ZC_W - r * math.cos(a)))
    off = len(verts)
    for y in ys:
        r = fout(y)
        for a in As:
            verts.append((r * math.sin(a), y, ZC_W - r * math.cos(a)))

    def I(j, i):
        return j * na + i

    def O(j, i):
        return off + j * na + i

    for j in range(ny - 1):
        for i in range(na - 1):
            faces.append((I(j, i), I(j + 1, i), I(j + 1, i + 1), I(j, i + 1)))
            faces.append((O(j, i), O(j, i + 1), O(j + 1, i + 1), O(j + 1, i)))
    jl = ny - 1
    for i in range(na - 1):
        faces.append((I(0, i), I(0, i + 1), O(0, i + 1), O(0, i)))
        faces.append((I(jl, i), O(jl, i), O(jl, i + 1), I(jl, i + 1)))
    il = na - 1
    for j in range(ny - 1):
        faces.append((I(j, 0), O(j, 0), O(j + 1, 0), I(j + 1, 0)))
        faces.append((I(j, il), I(j + 1, il), O(j + 1, il), O(j, il)))
    return mesh(name, m, verts, faces)


def add_finger_dir(vv, ff, base, nrm, ht, r):
    n = Vector(nrm).normalized()
    hlp = Vector((1.0, 0.0, 0.0)) if abs(n.x) < 0.9 else Vector((0.0, 1.0, 0.0))
    u = (hlp - n * hlp.dot(n)).normalized()
    v = n.cross(u)
    B = Vector(base)
    N = 6
    b = len(vv)
    for k in range(N):
        a = 2 * math.pi * k / N
        p = B + u * (r * math.cos(a)) + v * (r * math.sin(a))
        vv.append((p.x, p.y, p.z))
    for k in range(N):
        a = 2 * math.pi * k / N
        p = B + n * (ht - r) + u * (r * math.cos(a)) + v * (r * math.sin(a))
        vv.append((p.x, p.y, p.z))
    for k in range(N):
        a = 2 * math.pi * k / N + math.pi / N
        p = B + n * (ht - r + 0.65 * r) + u * (0.7 * r * math.cos(a)) + v * (0.7 * r * math.sin(a))
        vv.append((p.x, p.y, p.z))
    p = B + n * ht
    vv.append((p.x, p.y, p.z))
    for k in range(N):
        k2 = (k + 1) % N
        ff.append((b + k, b + k2, b + N + k2, b + N + k))
        ff.append((b + N + k, b + N + k2, b + 2 * N + k))
        ff.append((b + 2 * N + k, b + 2 * N + k2, b + 3 * N))
        ff.append((b + N + k2, b + 2 * N + k2, b + 2 * N + k))


def scene_wall():
    T0, T1 = 9.12, 13.51
    dur = begin("wall", T0, T1)
    LW = look_inside()
    m_wall = mat("w_wall", (0.95, 0.50, 0.54), rough=0.6)
    m_musc = mat("w_muscle", (0.70, 0.26, 0.32), rough=0.7)
    m_bed = mat("w_bed", (0.42, 0.17, 0.22), rough=0.8)
    m_vil = mat("w_villi", (1.0, 0.64, 0.62), rough=0.5, emit=0.05)
    m_bar = mat("w_bar", (1.0, 1.0, 1.0), rough=0.3, emit=1.2)
    m_bit = mat("w_bit", HERO, rough=0.4, emit=0.9)

    Y0, Y1 = -0.2, 1.25
    shell("wallslab", m_wall, rin, r_mid, Y0, Y1, 74, 36)
    shell("wallmuscle", m_musc, r_mid, r_out, Y0, Y1, 74, 36)
    box("bed", m_bed, (-1.6, -0.21, -1.2), (1.6, 1.7, -0.10))

    random.seed(4)
    params = []
    row = 0
    y = -0.17
    smax = AMAX * R_W - 0.03
    s_start = 0.02 - 0.045 * int((0.02 + smax) / 0.045)
    while y < 1.235:
        s = s_start + (0.0225 if row % 2 else 0.0)
        while s < smax:
            if s > -smax:
                if row == 0:
                    params.append((row, s, y, 0.09))
                else:
                    params.append((row, s + random.uniform(-0.004, 0.004), y + random.uniform(-0.004, 0.004),
                                   random.uniform(0.07, 0.09)))
            s += 0.045
        y += 0.039
        row += 1
    vv = []
    ff = []
    rv = []
    rf = []
    for (rw, js, jy, h) in params:
        a = js / R_W
        r = rin(jy)
        base = (r * math.sin(a), jy, ZC_W - r * math.cos(a))
        nr = Vector((-math.sin(a), drin(jy), math.cos(a))).normalized()
        b0 = (base[0] - 0.01 * nr.x, base[1] - 0.01 * nr.y, base[2] - 0.01 * nr.z)
        if rw == 0 and abs(js - 0.02) < 0.005:
            add_finger_dir(rv, rf, b0, nr, h + 0.01, 0.014)
        else:
            add_finger_dir(vv, ff, b0, nr, h + 0.01, 0.014)
    vil = mesh("villi", m_vil, vv, ff)
    vref = mesh("villus_ref", m_vil, rv, rf)
    for ob in (vil, vref):
        K(ob, 0.0, loc=(0, 0, -0.10))
        K(ob, local(at("covered")), loc=(0, 0, -0.10))
        K(ob, local(at("fingers")) + 0.03, loc=(0, 0, 0))

    BX = -0.0025
    BY = -0.193
    zb = zin(BX, BY)
    bar = box("bar", m_bar, (BX - 0.003, BY - 0.003, zb), (BX + 0.003, BY + 0.003, zb + 0.09))
    tk1 = box("bar_t1", m_bar, (BX - 0.012, BY - 0.003, zb), (BX + 0.012, BY + 0.003, zb + 0.004))
    tk2 = box("bar_t2", m_bar, (BX - 0.012, BY - 0.003, zb + 0.086), (BX + 0.012, BY + 0.003, zb + 0.09))
    sb = group("scalebar", [bar, tk1, tk2], loc=(BX, BY, zb))
    K(sb, 0.0, scale=0.0005)
    K(sb, local(at("about")) - 0.02, scale=0.0005)
    K(sb, local(at("about")) + 0.18, scale=1.0)

    hp = [((0.05, 0.45, 0.28), (0.05, 0.47, 0.24)), ((-0.10, 0.85, 0.62), (-0.09, 0.84, 0.57)),
          ((0.13, 1.10, 0.32), (0.12, 1.11, 0.28)), ((-0.08, 0.30, 0.48), (-0.07, 0.31, 0.44)),
          ((0.10, 0.62, 0.38), (0.10, 0.62, 0.34))]
    bobs = [ball("wbit_%d" % i, m_bit, p0, 0.01) for i, (p0, p1) in enumerate(hp)]
    thide = local(11.28)
    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        k = clamp(t / thide)
        for i, (p0, p1) in enumerate(hp):
            p = lerp3(p0, p1, k)
            sc = 1.0 if t < thide else 0.0005
            K(bobs[i], t, loc=(p[0] + 0.004 * math.sin(2.0 * t + i), p[1], p[2] + 0.003 * math.sin(2.6 * t + i)),
              scale=sc)
    sound(at("covered") + 0.05, "pop")
    sound(at("about"), "tick")
    end()
    shot("c1", 9.12, 11.3,
         cam=[[9.12, (0.0, -3.2, 2.05), (0.0, 0.55, -0.22), 30],
              [11.3, (0.0, -2.85, 1.85), (0.0, 0.52, -0.20), 30]],
         look=[[9.12, LW]], focus=[[9.12, "wallslab"], [10.2, "villi"]])
    shot("c2", 11.3, 13.51,
         cam=[[11.3, (0.08, -0.80, 0.10), (0.0, -0.17, 0.04), 30],
              [13.51, (0.06, -0.80, 0.10), (0.0, -0.17, 0.04), 30]],
         look=[[11.3, LW]], focus=[[11.3, "villus_ref"], [11.65, "bar"]],
         tags=[dict(t="Tiny fingers", on="villus_ref", dx=-150, dy=-40, t0=11.6, t1=13.3), dict(t="About one millimeter", at=(BX, BY, zb + 0.09), dx=160, dy=0,
                    t0=at("about") + 0.1, t1=13.45)])


# ---------------------------------------------------------------- scene 4: inside one finger
def scene_finger():
    T0, T1 = 13.51, 18.68
    dur = begin("finger", T0, T1)
    LF = look_inside()
    m_tis = mat("f_tissue", (0.92, 0.52, 0.52), rough=0.7)
    m_core = mat("f_core", (0.96, 0.60, 0.62), rough=0.6)
    m_cell = mat("f_cell", (1.0, 0.80, 0.66), rough=0.5, alpha=0.8)
    m_nuc = mat("f_nuc", (0.42, 0.25, 0.62), rough=0.5)
    m_bl = mat("f_blood", (0.88, 0.08, 0.14), rough=0.4, alpha=0.6, emit=0.2)
    m_ly = mat("f_lymph", (0.80, 0.95, 0.78), rough=0.4, alpha=0.7, emit=0.1)
    m_nb = mat("f_nb", (0.98, 0.62, 0.60), rough=0.6)
    m_food = mat("f_food", HERO, rough=0.4, emit=1.5)

    box("tissue", m_tis, (-1.6, -0.35, -1.2), (1.6, 0.5, 0.0))
    for k, sx in enumerate((-0.78, 0.78)):
        cyl("nb%d" % k, m_nb, (sx, 0.05, 0.6), 0.3, 1.2)
        ball("nbt%d" % k, m_nb, (sx, 0.05, 1.2), 0.3)

    R = 0.32
    nphi = 18
    W = nphi + 1
    verts = []
    faces = []
    zs2 = [0.1 * i for i in range(13)]
    for z in zs2:
        for q in range(W):
            ph = math.pi * q / nphi
            verts.append((R * math.cos(ph), R * math.sin(ph), z))
    for i in range(len(zs2) - 1):
        for q in range(nphi):
            a = i * W + q
            faces.append((a, a + 1, a + 1 + W, a + W))
    mesh("fside", m_core, verts, faces)
    verts = []
    faces = []
    nth = 8
    for j in range(nth + 1):
        th = (math.pi / 2) * j / nth
        rr = max(0.002, R * math.cos(th))
        for q in range(W):
            ph = math.pi * q / nphi
            verts.append((rr * math.cos(ph), rr * math.sin(ph), 1.2 + R * math.sin(th)))
    for j in range(nth):
        for q in range(nphi):
            a = j * W + q
            faces.append((a, a + 1, a + 1 + W, a + W))
    mesh("fdome", m_core, verts, faces)

    Rc = 0.27
    outline = []
    zs = [0.035 + 0.065 * i for i in range(18)]
    for z in zs:
        outline.append((-Rc, z, math.pi))
    for j in range(13):
        a = math.pi - math.pi * (j + 0.5) / 13
        outline.append((Rc * math.cos(a), 1.2 + Rc * math.sin(a), a))
    for z in reversed(zs):
        outline.append((Rc, z, 0.0))
    for k, (x, z, a) in enumerate(outline):
        c = ball("cell_%d" % k, m_cell, (x, 0.0, z), 0.05, scale=(1.0, 0.9, 0.62))
        K(c, 0.0, rot=(0.0, -a, 0.0))
        ball("nuc_%d" % k, m_nuc, (x + 0.008 * math.cos(a), -0.03, z + 0.008 * math.sin(a)), 0.016)

    VY = 0.08
    VR = 0.19
    CR = 0.03
    seg("cap_R", m_bl, (VR, VY, 0.0), (VR, VY, 1.2), CR)
    seg("cap_L", m_bl, (-VR, VY, 0.0), (-VR, VY, 1.2), CR)
    n = 12
    for j in range(n):
        a0 = math.pi * j / n
        a1 = math.pi * (j + 1) / n
        p0 = (VR * math.cos(a0), VY, 1.2 + VR * math.sin(a0))
        p1 = (VR * math.cos(a1), VY, 1.2 + VR * math.sin(a1))
        seg("cap_a%d" % j, m_bl, p0, p1, CR)
        ball("cap_j%d" % j, m_bl, p1, CR)
    for j, z in enumerate([0.25, 0.5, 0.75, 1.0]):
        pts = [(-VR, VY, z), (-0.11, 0.17, z + 0.03), (0.11, 0.17, z - 0.03), (VR, VY, z)]
        for q in range(3):
            seg("rung%d_%d" % (j, q), m_bl, pts[q], pts[q + 1], 0.02)
    cyl("lacteal", m_ly, (0.0, 0.0, 0.53), 0.055, 1.06)
    ball("lacteal_tip", m_ly, (0.0, 0.0, 1.06), 0.055)

    CC = (0.0, -0.02, 1.8)
    chunk = lump("chunk", 0.13, 7, m_food, CC)
    K(chunk, 0.0, loc=(0.0, -0.02, 1.84), rot=(0, 0, 0), scale=1.0)
    K(chunk, local(at("broken")), loc=CC, rot=(0.2, 0.3, 0.1), scale=1.0)
    K(chunk, local(at("broken")) + 0.32, loc=CC, scale=0.0005)

    ANG = [36, 50, 64, 78, 90, 102, 116, 130, 144]
    OFFS = [-4.5, -1.5, 1.5, 4.5]
    LYM = 4
    PR = 0.008
    random.seed(11)
    pcs = []
    info = []
    for i in range(9):
        for q in range(4):
            idx = len(pcs)
            pcs.append(ball("fp_%d" % idx, m_food, CC, PR))
            jt = (random.uniform(-0.07, 0.07), random.uniform(-0.03, 0.0), random.uniform(-0.07, 0.07))
            info.append((i, q, math.radians(ANG[i] + OFFS[q]), jt))

    def dome_pt(a, r, y=0.0):
        return (r * math.cos(a), y, 1.2 + r * math.sin(a))

    def flow_pt(a, q):
        side = 0.0 if a < math.pi / 2 else math.pi
        L1 = VR * abs(a - side)
        L2 = 0.35
        d = q * (L1 + L2)
        if d <= L1 and L1 > 0:
            aa = a + (side - a) * (d / L1)
            return (VR * math.cos(aa), VY, 1.2 + VR * math.sin(aa))
        return (VR * math.cos(side), VY, 1.2 - (d - L1))

    tb = at("broken") + 0.05
    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        tv = t + T0
        for idx in range(len(pcs)):
            i, q, a, jt = info[idx]
            p0 = (CC[0] + jt[0], CC[1] + jt[1], CC[2] + jt[2])
            S = dome_pt(a, 0.44)
            S2 = dome_pt(a, 0.40)
            Tp = dome_pt(a, 0.328)
            I = dome_pt(a, 0.215)
            st_ = 0.025 * i + 0.05 * q
            sc = 1.0
            if tv < tb:
                p = p0
                sc = 0.0005
            elif tv < 14.6:
                p = lerp3(p0, S, ramp(tv, tb, 14.6))
                sc = max(0.0005, ramp(tv, tb, tb + 0.15))
            elif tv < 15.65:
                p = lerp3(S, S2, ramp(tv, 14.6, 15.65))
                p = (p[0] + 0.006 * math.sin(3 * tv + idx), p[1], p[2] + 0.006 * math.cos(2.5 * tv + idx))
            elif tv < 16.05:
                p = lerp3(S2, Tp, ramp(tv, 15.65, 16.05))
            elif tv < 16.25 + st_:
                p = Tp
            elif tv < 16.85 + st_:
                p = lerp3(Tp, I, ramp(tv, 16.25 + st_, 16.85 + st_))
            elif i == LYM:
                ox = (q - 1.5) * 0.02
                if tv < 17.6 + 0.05 * q:
                    p = lerp3(I, (ox, 0.0, 1.0), ramp(tv, 16.85 + st_, 17.6 + 0.05 * q))
                else:
                    p = lerp3((ox, 0.0, 1.0), (ox, 0.0, 0.85), ramp(tv, 17.6 + 0.05 * q, 18.6))
            else:
                V = (VR * math.cos(a), VY, 1.2 + VR * math.sin(a))
                if tv < 17.55 + 0.03 * q:
                    p = lerp3(I, V, ramp(tv, 16.85 + st_, 17.55 + 0.03 * q))
                else:
                    p = flow_pt(a, ramp(tv, 17.55 + 0.03 * q + 0.02 * i, 18.6))
            K(pcs[idx], t, loc=P(p), scale=sc)
    sound(at("broken") + 0.05, "pop")
    sound(16.05, "tick")
    end()
    shot("d1", 13.51, 16.3,
         cam=[[13.51, (0.0, -2.6, 1.62), (0.0, 0, 1.60), 30],
              [14.6, (0.0, -2.6, 1.46), (0.0, 0, 1.44), 30],
              [16.3, (0.05, -2.45, 1.44), (0.0, 0, 1.42), 30]],
         look=[[13.51, LF]], focus=[[13.51, "chunk"], [14.1, "fdome"]])
    shot("d2", 16.3, 18.68,
         cam=[[16.3, (0.08, -2.85, 1.10), (0.0, 0, 1.10), 30], [18.68, (-0.05, -2.55, 1.10), (0.0, 0, 1.10), 30]],
         look=[[16.3, LF]], focus="fdome",
         tags=[dict(t="Blood", at=(0.19, 0.08, 0.95), dx=90, dy=0, t0=at("blood") - 0.1, t1=18.62)])


# ---------------------------------------------------------------- scene 5: more surface
def sample_path(pts, step):
    out = [pts[0]]
    acc = 0.0
    for k in range(len(pts) - 1):
        a = pts[k]
        b = pts[k + 1]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L <= 1e-9:
            continue
        d = step - acc
        while d <= L:
            q = d / L
            out.append((a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q))
            d += step
        acc = L - (d - step)
    return out


def scene_surface():
    T0, T1 = 18.68, 21.035
    dur = begin("surface", T0, T1)
    LS = look_inside()
    m_tis = mat("s_tissue", (0.86, 0.40, 0.46), rough=0.7)
    m_lin = mat("s_lining", (1.0, 0.62, 0.60), rough=0.5, emit=0.05)
    m_bead = mat("s_bead", HERO, rough=0.4, emit=1.2)
    box("strip_L", m_tis, (-0.58, -0.12, -0.95), (-0.06, 0.12, -0.03))
    box("skin_L", m_lin, (-0.58, -0.12, -0.03), (-0.06, 0.12, 0.0))
    box("strip_R", m_tis, (0.06, -0.12, -0.95), (0.58, 0.12, -0.03))
    box("skin_R", m_lin, (0.06, -0.12, -0.03), (0.58, 0.12, 0.0))
    RF = 0.025
    FH = 0.55
    cents = [0.11, 0.215, 0.32, 0.425, 0.53]
    for k, c in enumerate(cents):
        cy = cyl("fcyl_%d" % k, m_lin, (c, 0.0, FH / 2), RF, FH, verts=24)
        tp = ball("ftip_%d" % k, m_lin, (c, 0.0, FH), RF)
        g = group("fing_%d" % k, [cy, tp], loc=(c, 0.0, 0.0))
        tg0 = local(18.75 + 0.06 * k)
        K(g, 0.0, scale=(1.0, 1.0, 0.25))
        K(g, tg0, scale=(1.0, 1.0, 0.25))
        K(g, tg0 + 0.55, scale=(1.0, 1.0, 1.0))

    rb = 0.012
    ptsR = [(0.06 + rb, rb)]
    for c in cents:
        xl = c - RF - rb
        xr = c + RF + rb
        ptsR.append((xl, rb))
        ptsR.append((xl, FH))
        for j in range(1, 12):
            a = math.pi - math.pi * j / 12
            ptsR.append((c + (RF + rb) * math.cos(a), FH + (RF + rb) * math.sin(a)))
        ptsR.append((xr, FH))
        ptsR.append((xr, rb))
    ptsR.append((0.58 - rb, rb))
    beadsR = sample_path(ptsR, 0.045)
    beadsL = sample_path([(-0.58 + rb, rb), (-0.06 - rb, rb)], 0.045)
    rate = len(beadsR) / 1.05
    ts = at("more")
    for side, lst in (("L", beadsL), ("R", beadsR)):
        for i, (bx, bz) in enumerate(lst):
            b = ball("bead%s_%d" % (side, i), m_bead, (bx, 0.0, bz), rb)
            tp = local(ts + i / rate)
            K(b, 0.0, scale=0.0005)
            K(b, max(0.0, tp - 0.01), scale=0.0005)
            K(b, tp + 0.08, scale=1.0)
    sound(ts, "pop")
    end()
    shot("f1", 18.68, 21.035,
         cam=[[18.68, (0.0, -4.35, 0.32), (0.0, 0, 0.10), 30], [21.035, (0.0, -4.0, 0.30), (0.0, 0, 0.10), 30]],
         look=[[18.68, LS]], focus="fcyl_2",
         tags=[dict(t="More surface", at=(0.32, 0.0, 0.64), dx=0, dy=0, t0=at("surface"), t1=21.0)])


# ---------------------------------------------------------------- scene 6: half court
def scene_court():
    T0, T1 = 21.035, 23.6
    dur = begin("court", T0, T1)
    LC = look(bg="#dfe8ee", keyc="#fff6e8", keyi=2.6, hemi=1.1, sky="#e3f0fa", ground="#7a6a55",
              keyp=(4.0, -6.0, 10.0), env=0.15)
    m_hall = mat("c_hall", (0.62, 0.44, 0.26), rough=0.5)
    m_court = mat("c_court", (0.10, 0.36, 0.30), rough=0.6)
    m_line = mat("c_line", (0.96, 0.96, 0.96), rough=0.5, emit=0.1)
    m_net = mat("c_net", (0.95, 0.95, 0.95), rough=0.6, alpha=0.35)
    m_post = mat("c_post", (0.20, 0.22, 0.25), rough=0.4, metal=0.5)
    m_lin = mat("c_lining", (1.0, 0.58, 0.56), rough=0.55)
    m_roll = mat("c_roll", (0.98, 0.52, 0.52), rough=0.55)
    box("hall", m_hall, (-30, -30, -0.06), (30, 30.0, -0.02))
    box("courtfloor", m_court, (-3.7, -1.8, -0.02), (3.7, 14.2, 0.0))

    def lb(name, x0, y0, x1, y1):
        return box(name, m_line, (x0, y0, 0.0), (x1, y1, 0.005))

    lb("l_base", -3.07, -0.52, 3.07, -0.48)
    lb("l_sideL", -2.61, -0.52, -2.57, 12.92)
    lb("l_sideR", 2.57, -0.52, 2.61, 12.92)
    lb("l_dsideL", -3.07, -0.52, -3.03, 12.92)
    lb("l_dsideR", 3.03, -0.52, 3.07, 12.92)
    lb("l_short", -3.07, 4.20, 3.07, 4.24)
    lb("l_centre", -0.02, -0.5, 0.02, 4.22)
    lb("l_dlong", -3.07, 0.24, 3.07, 0.28)
    lb("l_net", -3.07, 6.18, 3.07, 6.22)
    lb("f_short", -3.07, 8.16, 3.07, 8.20)
    lb("f_centre", -0.02, 8.18, 0.02, 12.9)
    lb("f_dlong", -3.07, 12.12, 3.07, 12.16)
    lb("f_base", -3.07, 12.88, 3.07, 12.92)
    for k, sx in enumerate((-3.05, 3.05)):
        cyl("post%d" % k, m_post, (sx, 6.2, 0.775), 0.03, 1.55)
    box("net", m_net, (-3.05, 6.19, 0.76), (3.05, 6.21, 1.50))
    box("net_tape", m_line, (-3.05, 6.185, 1.50), (3.05, 6.215, 1.55))

    W2, L2 = 2.52, 6.55
    ZS = 0.02
    ycs = [0.45 + j * 0.95 for j in range(7)]

    def fold_h(y):
        best = 0.0
        for yc in ycs:
            best = max(best, 0.048 * max(0.0, 1.0 - abs(y - yc) / 0.12))
        return best

    vv = [(-W2, 0.0, ZS), (W2, 0.0, ZS), (W2, L2, ZS), (-W2, L2, ZS)]
    ff = [(0, 1, 2, 3)]
    for yc in ycs:
        b = len(vv)
        vv += [(-W2, yc - 0.12, ZS), (W2, yc - 0.12, ZS), (W2, yc, ZS + 0.048), (-W2, yc, ZS + 0.048),
               (W2, yc + 0.12, ZS), (-W2, yc + 0.12, ZS)]
        ff += [(b, b + 1, b + 2, b + 3), (b + 3, b + 2, b + 4, b + 5)]
    spc = 0.17
    y = 0.08
    while y < L2 - 0.05:
        x = -W2 + 0.08
        while x < W2 - 0.05:
            b = len(vv)
            zb = ZS + fold_h(y)
            vv += [(x - 0.025, y - 0.025, zb), (x + 0.025, y - 0.025, zb), (x + 0.025, y + 0.025, zb),
                   (x - 0.025, y + 0.025, zb), (x, y, zb + 0.05)]
            ff += [(b, b + 1, b + 4), (b + 1, b + 2, b + 4), (b + 2, b + 3, b + 4), (b + 3, b, b + 4)]
            x += spc
        y += spc
    lining = mesh("lining", m_lin, vv, ff)
    roll = xroll("roll", m_roll, 2 * W2, 0.3)

    tland = 22.85

    def s_of(tv):
        return clamp(pw(tv, [(21.035, 0.05), (21.15, 0.07), (tland, 1.0), (23.6, 1.0)]), 0.0005, 1.0)

    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        tv = t + T0
        s = s_of(tv)
        K(lining, t, loc=(0.0, -0.42, 0.0), scale=(1.0, s, 1.0))
        if tv < tland + 0.04:
            sr = 1.0 - 0.75 * s
            rr = 0.3 * sr
            K(roll, t, loc=(0.0, -0.42 + L2 * s + rr, rr + ZS), scale=(1.0, sr, sr))
        else:
            K(roll, t, loc=(0.0, 6.0, 0.05), scale=0.0005)

    A = Actor(WHO, loc=(-3.1, -0.9, 0), rz=0.3)
    rL = tuple(A.restL)
    rR = tuple(A.restR)
    bel = A.belly
    belly_pt = safe(A, "R", (bel[0] - 0.03, bel[1] - 0.09, bel[2] + 0.03), 0.75)
    s0 = safe(A, "L", (0.22, -0.30, 1.05), 0.75)
    s1 = safe(A, "L", (0.42, -0.04, 1.08), 0.75)
    pres = safe(A, "L", (0.30, -0.22, 1.10), 0.75)
    tg = at("gut")
    t32 = at("32")

    def fn(t):
        tv = t + T0
        d = {}
        k1 = ramp(tv, 21.06, 21.4)
        k2 = ramp(tv, 21.4, 22.05)
        if tv < 21.4:
            hl = lerp3(rL, s0, k1)
        else:
            hl = lerp3(s0, s1, k2)
        k3 = ramp(tv, t32 - 0.2, t32 + 0.25)
        hl = lerp3(hl, pres, k3)
        d["handL"] = hl
        if k1 > 0.3:
            if k3 > 0.5:
                d["palmL"] = ("out", "up")
            else:
                d["palmL"] = ("out", "down")
            d["spreadL"] = 0.5
            d["gripL"] = 0.1
        kR = ramp(tv, tg - 0.35, tg + 0.05)
        d["handR"] = lerp3(rR, belly_pt, kR)
        if kR > 0.5:
            d["palmR"] = ("in", "back")
            d["gripR"] = 0.2
        d["head"] = (pw(tv, [(21.035, 0.05), (21.4, 0.14), (22.0, 0.16), (t32, 0.06), (23.6, 0.06)]),
                     pw(tv, [(21.035, 0.1), (21.4, 0.45), (22.0, 0.55), (t32, 0.15), (23.6, 0.15)]))
        d["spine"] = (-0.04 * bump(tv, t32, 0.8),
                      pw(tv, [(21.035, 0.0), (21.4, 0.15), (22.0, 0.2), (t32, 0.08), (23.6, 0.08)]))
        d["gaze"] = (pw(tv, [(21.035, 0.0), (21.4, 0.25), (22.0, 0.25), (t32, 0.0), (23.6, 0.0)]),
                     pw(tv, [(21.035, 0.0), (21.4, -0.2), (22.0, -0.2), (t32, -0.05), (23.6, -0.05)]))
        d["smile"] = pw(tv, [(21.035, 0.35), (22.0, 0.45), (t32, 0.85), (23.6, 0.7)])
        d["brow"] = pw(tv, [(21.035, 0.3), (21.4, 0.55), (22.0, 0.4), (t32, 0.85), (23.6, 0.5)])
        d["oh"] = 0.4 * bump(tv, 21.5, 0.5)
        d["jaw"] = 0.08 + 0.2 * bump(tv, t32 - 0.1, 0.6)
        d["shrug"] = 0.12 * bump(tv, t32, 0.8)
        return d

    A.act(dur, fn)
    A.blink([0.8, 2.9])
    sound(at("laid") + 0.1, "whoosh")
    sound(tland, "thud")
    end()

    tc = 22.1
    shot("e2", 21.035, tc,
         cam=[[21.035, (-4.5, -6.8, 1.55), (-2.7, -0.9, 0.85), 30],
              [tc, (-4.4, -6.4, 1.52), (-2.7, -0.9, 0.85), 30]],
         look=[[21.035, LC]], focus="person")

    LENS = 30
    TH = math.radians(65.0)
    DIST = 31.0
    C1 = (-0.5, 2.86 - DIST * math.cos(TH), DIST * math.sin(TH))
    TW = aim_at(C1, LENS, (0.0, 2.86, 0.02), 0.45, x=-0.3)
    shot("e3", tc, 23.6,
         cam=[[tc, C1, TW, LENS], [23.6, C1, TW, LENS]],
         look=[[tc, LC]], focus="lining",
         tags=[dict(t="About 32 square meters", at=(0.0, 5.0, 0.1), dx=0, dy=0, t0=t32, t1=23.6)])


scene_meal()
scene_gut()
scene_wall()
scene_finger()
scene_surface()
scene_court()
scene_back()
