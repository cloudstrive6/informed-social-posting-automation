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
        dict(kind="top", colour=(0.20, 0.10, 0.45), sleeve=0.55, ease=0.016, drape=0.025,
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


def look_kitchen():
    return look(bg="#e9e2d6", keyc="#fff0da", keyi=2.6, hemi=1.0, sky="#d6eaf4",
                ground="#8a7058", keyp=(2.4, -3.2, 4.6), env=0.15)


def look_inside():
    return look(bg="#13283a", keyc="#fff4ea", keyi=3.0, hemi=1.2, sky="#d8e6ff",
                ground="#5a2a30", keyp=(1.5, -3.0, 4.0), env=0.2)


def kitchen(food, plate_xy, mug_xy):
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
    box("island", m_cab, (-0.78, -0.82, 0), (0.78, -0.26, 0.88))
    box("island_top", m_top, (-0.82, -0.86, 0.88), (0.82, -0.22, 0.92), bevel=0.008)
    cyl("pot", m_pot, (0.62, 0.95, 0.99), 0.07, 0.18, r2=0.055)
    ball("plant", m_leaf, (0.62, 0.95, 1.16), 0.13, scale=(1.0, 0.8, 0.9))
    cyl("mug", m_mug, (mug_xy[0], mug_xy[1], 0.965), 0.042, 0.09)
    torus("mug_h", m_mug, (mug_xy[0] + 0.048, mug_xy[1], 0.965), 0.025, 0.007, (math.pi / 2, 0, 0))
    px, py = plate_xy
    parts = [cyl("plate", m_plate, (px, py, 0.93), 0.12, 0.02),
             torus("plate_rim", m_plate, (px, py, 0.94), 0.11, 0.008, (0, 0, 0))]
    if food:
        m_food = mat("k_food", HERO, rough=0.5, emit=0.25)
        for k, (dx, dy) in enumerate([(-0.03, 0.02), (0.035, -0.01), (0.0, -0.045)]):
            parts.append(lump("crumb%d" % k, 0.022, 3 + k, m_food, (px + dx, py + dy, 0.955)))
    return group("plate_g", parts, loc=(px, py, 0.92))


# ---------------------------------------------------------------- scene 1: the meal
def scene_meal():
    T0, T1 = 0.0, 2.5
    dur = begin("meal", T0, T1)
    LK = look_kitchen()
    PX, PYa, PYb = -0.13, -0.37, -0.49
    plate = kitchen(True, (PX, PYa), (0.30, -0.48))
    A = Actor(WHO, loc=(0, 0, 0), rz=0.0)
    ch = A.chest
    be = A.belly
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

    def py(t):
        return pw(t, [(0.0, PYa), (0.75, PYb), (dur, PYb)])

    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        K(plate, t, loc=(PX, py(t), 0.92))
        for k, (b, dx, dz) in enumerate(bobjs):
            w = 0.006
            p = A.place((cx + dx + w * math.sin(3.1 * t + k * 1.7), oy - 0.004, cz + dz + w * math.cos(2.7 * t + k)))
            K(b, t, loc=P(p), scale=clamp(0.75 + t / 0.35 * 0.25, 0.0, 1.0))

    rl = tuple(A.restL)
    tgt = (cx + 0.2, oy - 0.06, cz)

    def fn(t):
        tv = t + T0
        k = ramp(tv, 0.0, 0.6)
        handL = lerp3(rl, tgt, k)
        smile = 0.3 + 0.12 * bump(tv, 1.7, 0.8)
        brow = 0.15 + 0.4 * bump(tv, at("think"), 0.9)
        gz = pw(tv, [(0.0, 0.0), (0.85, 0.0), (1.15, -0.32), (2.1, -0.32), (2.45, -0.05)])
        nod = pw(tv, [(0.0, 0.02), (0.85, 0.02), (1.15, 0.16), (2.1, 0.16), (2.45, 0.05)])
        return dict(handR=(PX, py(t) + 0.095, 0.966), palmR=("forward", "down"), gripR=0.15,
                    handL=handL, palmL=("in", "back"), pointL=k, gripL=0.4 * k,
                    head=(nod, 0.04), gaze=(0.04, gz), smile=smile, brow=brow, jaw=0.05)

    A.act(dur, fn)
    A.blink([0.9, 2.2])
    end()
    shot("a1", 0.0, 2.5,
         cam=[[0.0, (0.10, -2.95, 1.15), (0.03, 0, 1.11), 30], [2.5, (0.07, -2.65, 1.14), (0.03, 0, 1.11), 30]],
         look=[[0.0, LK]], focus="person")


# ---------------------------------------------------------------- scene 2: the gut model
def make_coil():
    pts = []

    def add(x, z, r=0.05):
        pts.append(((x, z), r))

    add(-0.55, 1.98)
    add(-0.62, 1.90)
    add(-0.66, 1.72)
    add(-0.64, 1.54)
    add(-0.56, 1.38)
    add(-0.46, 1.27)
    rows = [1.22, 1.02, 0.82, 0.62]
    XL, XR, RB = -0.36, 0.36, 0.10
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
    add(-0.46, 0.56)
    add(-0.55, 0.47)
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
    COLON = [((-0.66, 0.35), 0.10), ((-0.70, 0.80), 0.105), ((-0.68, 1.20), 0.105), ((-0.50, 1.42), 0.10),
             ((0.0, 1.46), 0.10), ((0.50, 1.42), 0.10), ((0.68, 1.20), 0.105), ((0.70, 0.80), 0.105),
             ((0.64, 0.35), 0.095)]
    st = Tube("stom", STOM, (0.98, 0.52, 0.56), (0.86, 0.38, 0.45), (1.0, 0.72, 0.74),
              wall=0.03, rings=[], folds=(0.02, 0.08, 0.6), rig=True)
    si = Tube("smallint", make_coil(), (1.0, 0.64, 0.55), (0.92, 0.50, 0.44), (1.0, 0.80, 0.70),
              wall=0.018, rings=[], folds=(0.008, 0.035, 0.6), rig=True)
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
        ip.append(ball("ibit_%d" % i, m_bit, P(si.pos(0.01, 0.0, 0.0)), 0.03))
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
                K(ip[i], t, loc=P(si.pos(0.01, 0.0, 0.0)), scale=0.0005)
            else:
                u = min(0.97, 0.01 + U_SPEED * (tv - ta))
                s = 0.25 * math.sin(2.0 * tv + i) * clamp((tv - ta) / 0.4)
                K(ip[i], t, loc=P(si.pos(u, s, 0.0)), scale=1.0)
    for i in range(N):
        st.keep_inside(sp[i], 0.03)
        si.keep_inside(ip[i], 0.03)
    sound(at("most") + 0.05, "whoosh")
    end()
    shot("b1", 2.5, 5.3,
         cam=[[2.5, (0.02, -2.6, 2.15), (0.0, 0, 2.13), 30], [5.3, (-0.12, -2.45, 2.10), (-0.12, 0, 2.08), 30]],
         look=[[2.5, LB]], focus=st.root.name)
    shot("b2", 5.3, 9.12,
         cam=[[5.3, (-0.3, -2.9, 1.60), (-0.3, 0, 1.56), 30],
              [6.12, (-0.28, -3.1, 1.55), (-0.26, 0, 1.50), 30],
              [7.5, (0.0, -8.3, 1.02), (0.0, 0, 1.0), 30],
              [9.12, (0.0, -8.5, 1.02), (0.0, 0, 1.0), 30]],
         look=[[5.3, LB]], focus=si.root.name,
         tags=[dict(t="Small intestine", at=(0.0, 0.0, 0.92), dx=0, dy=0, t0=at("small"), t1=9.05)])


# ---------------------------------------------------------------- scene 3: the inner wall
def wallH(x, y):
    d = y - 1.2 * round(y / 1.2)
    return 0.15 * x * x + 0.3 * math.exp(-(d / 0.2) ** 2)


def add_finger(vv, ff, x, y, zb, ht, r):
    n = 6
    b = len(vv)
    ztop = zb + ht - r
    for k in range(n):
        a = 2 * math.pi * k / n
        vv.append((x + r * math.cos(a), y + r * math.sin(a), zb))
    for k in range(n):
        a = 2 * math.pi * k / n
        vv.append((x + r * math.cos(a), y + r * math.sin(a), ztop))
    for k in range(n):
        a = 2 * math.pi * k / n + math.pi / n
        vv.append((x + 0.7 * r * math.cos(a), y + 0.7 * r * math.sin(a), ztop + 0.65 * r))
    vv.append((x, y, zb + ht))
    for k in range(n):
        k2 = (k + 1) % n
        ff.append((b + k, b + k2, b + n + k2, b + n + k))
        ff.append((b + n + k, b + n + k2, b + 2 * n + k))
        ff.append((b + 2 * n + k, b + 2 * n + k2, b + 3 * n))
        ff.append((b + n + k2, b + 2 * n + k2, b + 2 * n + k))


def scene_wall():
    T0, T1 = 9.12, 13.51
    dur = begin("wall", T0, T1)
    LW = look_inside()
    m_wall = mat("w_wall", (0.92, 0.45, 0.50), rough=0.6)
    m_vil = mat("w_villi", (1.0, 0.62, 0.60), rough=0.5, emit=0.05)
    m_bar = mat("w_bar", (1.0, 1.0, 1.0), rough=0.3, emit=1.2)
    m_bit = mat("w_bit", HERO, rough=0.4, emit=0.9)
    xs = [-1.0 + 0.05 * i for i in range(41)]
    ys = [-0.8 + 0.04 * j for j in range(116)]
    verts = []
    faces = []
    for y in ys:
        for x in xs:
            verts.append((x, y, wallH(x, y)))
    nx = len(xs)
    for j in range(len(ys) - 1):
        for i in range(nx - 1):
            a = j * nx + i
            faces.append((a, a + 1, a + nx + 1, a + nx))
    mesh("wallsurf", m_wall, verts, faces)

    BX, BY = 0.04, 1.0
    random.seed(4)
    vv = []
    ff = []
    lv = []
    lf = []
    step = 0.07
    row = 0
    y = -0.75
    while y < 3.75:
        x = -0.95 + (0.035 if row % 2 else 0.0)
        while x < 0.95:
            jx = x + random.uniform(-0.008, 0.008)
            jy = y + random.uniform(-0.008, 0.008)
            h = random.uniform(0.11, 0.16)
            if abs(jx - BX) < 0.04 and 0.2 < jy < BY + 0.025:
                add_finger(lv, lf, jx, jy, wallH(jx, jy) - 0.02, h + 0.02, 0.022)
            else:
                add_finger(vv, ff, jx, jy, wallH(jx, jy) - 0.02, h + 0.02, 0.022)
            x += step
        y += step * 0.866
        row += 1
    vil = mesh("villi", m_vil, vv, ff)
    lane = mesh("villi_lane", m_vil, lv, lf)
    for ob in (vil, lane):
        K(ob, 0.0, loc=(0, 0, -0.2))
        K(ob, local(at("covered")), loc=(0, 0, -0.2))
        K(ob, local(at("fingers")) + 0.03, loc=(0, 0, 0))
    K(lane, local(11.28), scale=1.0)
    K(lane, local(11.3), scale=0.0005)

    zb = wallH(BX, BY - 0.015)
    bar = box("bar", m_bar, (BX - 0.004, BY - 0.019, zb), (BX + 0.004, BY - 0.011, zb + 0.16))
    tk1 = box("bar_t1", m_bar, (BX - 0.016, BY - 0.019, zb), (BX + 0.016, BY - 0.011, zb + 0.005))
    tk2 = box("bar_t2", m_bar, (BX - 0.016, BY - 0.019, zb + 0.155), (BX + 0.016, BY - 0.011, zb + 0.16))
    sb = group("scalebar", [bar, tk1, tk2], loc=(BX, BY - 0.015, zb))
    K(sb, 0.0, scale=0.0005)
    K(sb, local(at("about")) - 0.02, scale=0.0005)
    K(sb, local(at("about")) + 0.18, scale=1.0)

    hp = [((0.03, 1.0, 0.62), (0.05, 1.02, 0.55)), ((-0.13, 1.35, 0.66), (-0.12, 1.33, 0.60)),
          ((0.15, 1.6, 0.68), (0.14, 1.62, 0.62)), ((-0.03, 0.7, 0.52), (-0.02, 0.72, 0.47)),
          ((0.12, 0.85, 0.27), (0.12, 0.85, 0.23))]
    nF = int(dur * FPS) + 2
    bobs = [ball("wbit_%d" % i, m_bit, p0, 0.025) for i, (p0, p1) in enumerate(hp)]
    for f in range(nF):
        t = f / FPS
        k = t / dur
        for i, (p0, p1) in enumerate(hp):
            p = lerp3(p0, p1, k)
            K(bobs[i], t, loc=(p[0] + 0.006 * math.sin(2.0 * t + i), p[1], p[2] + 0.004 * math.sin(2.6 * t + i)))
    sound(at("covered") + 0.05, "pop")
    sound(at("about"), "tick")
    end()
    shot("c1", 9.12, 11.3,
         cam=[[9.12, (0.0, -1.5, 1.25), (0.0, 1.3, 0.25), 30],
              [10.6, (0.0, -0.95, 0.92), (0.0, 1.25, 0.25), 30],
              [11.3, (0.02, -0.8, 0.85), (0.0, 1.25, 0.26), 30]],
         look=[[9.12, LW]], focus=[[9.12, "wallsurf"], [10.2, "villi"]])
    shot("c2", 11.3, 13.51,
         cam=[[11.3, (0.07, 0.22, 0.37), (0.04, 1.0, 0.13), 30], [13.51, (0.06, 0.25, 0.36), (0.04, 1.0, 0.13), 30]],
         look=[[11.3, LW]], focus=[[11.3, "villi"], [11.65, "bar"]],
         tags=[dict(t="About one millimeter", at=(BX, BY - 0.015, zb + 0.16), dx=110, dy=0,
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
    m_bl = mat("f_blood", (0.88, 0.08, 0.14), rough=0.4, emit=0.15)
    m_ly = mat("f_lymph", (0.80, 0.95, 0.78), rough=0.4, alpha=0.75, emit=0.1)
    m_nb = mat("f_nb", (0.98, 0.62, 0.60), rough=0.6)
    m_food = mat("f_food", HERO, rough=0.4, emit=0.9)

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
    seg("cap_R", m_bl, (VR, VY, 0.0), (VR, VY, 1.2), 0.022)
    seg("cap_L", m_bl, (-VR, VY, 0.0), (-VR, VY, 1.2), 0.022)
    n = 12
    for j in range(n):
        a0 = math.pi * j / n
        a1 = math.pi * (j + 1) / n
        p0 = (VR * math.cos(a0), VY, 1.2 + VR * math.sin(a0))
        p1 = (VR * math.cos(a1), VY, 1.2 + VR * math.sin(a1))
        seg("cap_a%d" % j, m_bl, p0, p1, 0.022)
        ball("cap_j%d" % j, m_bl, p1, 0.022)
    for j, z in enumerate([0.25, 0.5, 0.75, 1.0]):
        pts = [(-VR, VY, z), (-0.11, 0.17, z + 0.03), (0.11, 0.17, z - 0.03), (VR, VY, z)]
        for q in range(3):
            seg("rung%d_%d" % (j, q), m_bl, pts[q], pts[q + 1], 0.016)
    cyl("lacteal", m_ly, (0.0, 0.0, 0.53), 0.055, 1.06)
    ball("lacteal_tip", m_ly, (0.0, 0.0, 1.06), 0.055)

    CC = (0.0, -0.02, 1.8)
    chunk = lump("chunk", 0.13, 7, m_food, CC)
    K(chunk, 0.0, loc=(0.0, -0.02, 1.84), rot=(0, 0, 0), scale=1.0)
    K(chunk, local(at("broken")), loc=CC, rot=(0.2, 0.3, 0.1), scale=1.0)
    K(chunk, local(at("broken")) + 0.32, loc=CC, scale=0.0005)

    ANG = [36, 50, 64, 78, 90, 102, 116, 130, 144]
    LYM = 4
    random.seed(11)
    pcs = []
    jit = []
    for i in range(9):
        pcs.append(ball("fp_%d" % i, m_food, CC, 0.02))
        jit.append((random.uniform(-0.05, 0.05), random.uniform(-0.03, 0.0), random.uniform(-0.05, 0.05)))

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
        for i in range(9):
            a = math.radians(ANG[i])
            p0 = (CC[0] + jit[i][0], CC[1] + jit[i][1], CC[2] + jit[i][2])
            S = dome_pt(a, 0.44)
            S2 = dome_pt(a, 0.40)
            Tp = dome_pt(a, 0.34)
            I = dome_pt(a, 0.215)
            st_ = 0.025 * i
            sc = 1.0
            if tv < tb:
                p = p0
                sc = 0.0005
            elif tv < 14.6:
                p = lerp3(p0, S, ramp(tv, tb, 14.6))
                sc = max(0.0005, ramp(tv, tb, tb + 0.15))
            elif tv < 15.65:
                p = lerp3(S, S2, ramp(tv, 14.6, 15.65))
                p = (p[0] + 0.008 * math.sin(3 * tv + i), p[1], p[2] + 0.008 * math.cos(2.5 * tv + i))
            elif tv < 16.05:
                p = lerp3(S2, Tp, ramp(tv, 15.65, 16.05))
            elif tv < 16.25 + st_:
                p = Tp
            elif tv < 16.85 + st_:
                p = lerp3(Tp, I, ramp(tv, 16.25 + st_, 16.85 + st_))
            elif i == LYM:
                if tv < 17.6:
                    p = lerp3(I, (0.0, 0.0, 1.0), ramp(tv, 16.85 + st_, 17.6))
                else:
                    p = lerp3((0.0, 0.0, 1.0), (0.0, 0.0, 0.85), ramp(tv, 17.6, 18.6))
            else:
                V = (VR * math.cos(a), VY, 1.2 + VR * math.sin(a))
                if tv < 17.55:
                    p = lerp3(I, V, ramp(tv, 16.85 + st_, 17.55))
                else:
                    p = flow_pt(a, ramp(tv, 17.55 + 0.02 * i, 18.6))
            K(pcs[i], t, loc=P(p), scale=sc)
    sound(at("broken") + 0.05, "pop")
    sound(16.05, "tick")
    end()
    shot("d1", 13.51, 16.3,
         cam=[[13.51, (0.0, -2.6, 1.62), (0.0, 0, 1.60), 30],
              [14.6, (0.0, -2.6, 1.46), (0.0, 0, 1.44), 30],
              [16.3, (0.05, -2.45, 1.44), (0.0, 0, 1.42), 30]],
         look=[[13.51, LF]], focus=[[13.51, "chunk"], [14.1, "fdome"]])
    shot("d2", 16.3, 18.68,
         cam=[[16.3, (0.15, -4.4, 0.72), (0.0, 0, 0.70), 30], [18.68, (-0.1, -4.3, 0.71), (0.0, 0, 0.70), 30]],
         look=[[16.3, LF]], focus="fside",
         tags=[dict(t="Blood", at=(0.19, 0.08, 0.95), dx=80, dy=0, t0=at("blood") - 0.1, t1=18.62)])


# ---------------------------------------------------------------- scene 5: kitchen again
def scene_kitchen2():
    T0, T1 = 18.68, 21.035
    dur = begin("kitchen2", T0, T1)
    LK = look_kitchen()
    kitchen(False, (0.12, -0.58), (0.42, -0.45))
    A = Actor(WHO, loc=(0, 0, 0), rz=0.0)
    up = (-0.15, -0.30, 1.27)
    start = (-0.13, -0.33, 1.0)
    down0 = (-0.07, -0.31, 0.946)
    down1 = (-0.34, -0.32, 0.946)
    tm = at("more")

    def fn(t):
        tv = t + T0
        if tv < 19.08:
            h = lerp3(start, up, ramp(tv, 18.68, 19.08))
        elif tv < 19.72:
            h = (up[0] + 0.012 * math.sin(9 * tv), up[1], up[2] + 0.008 * math.sin(7 * tv))
        elif tv < 20.05:
            h = lerp3(up, down0, ramp(tv, 19.72, 20.05))
        else:
            h = lerp3(down0, down1, ramp(tv, 20.1, 20.85))
        raised = 1.0 - ramp(tv, 19.72, 19.95)
        palmR = ("up", "forward") if tv < 19.85 else ("forward", "down")
        spread = (0.75 + 0.25 * math.sin(15 * tv)) * raised
        grip = 0.1 + 0.15 * (0.5 + 0.5 * math.sin(12 * tv)) * raised
        brow = pw(tv, [(18.68, 0.25), (18.9, 0.7), (19.7, 0.6), (20.0, 0.3), (21.04, 0.3)])
        smile = pw(tv, [(18.68, 0.3), (19.7, 0.25), (tm + 0.15, 0.6), (21.04, 0.5)])
        gs = pw(tv, [(18.68, 0.0), (18.95, -0.28), (19.7, -0.28), (19.95, 0.0), (21.04, 0.0)])
        gu = pw(tv, [(18.68, 0.0), (18.95, -0.1), (19.7, -0.1), (19.95, -0.05), (20.3, -0.25), (21.04, -0.05)])
        turn = pw(tv, [(18.68, 0.0), (18.95, -0.15), (19.7, -0.15), (20.0, 0.0), (21.04, 0.0)])
        nod = pw(tv, [(18.68, 0.0), (19.7, 0.05), (20.3, 0.15), (21.04, 0.05)])
        return dict(handR=h, palmR=palmR, spreadR=spread, gripR=grip,
                    handL=(0.17, -0.32, 0.946), palmL=("forward", "down"), gripL=0.1,
                    head=(nod, turn), gaze=(gs, gu), brow=brow, smile=smile,
                    oh=0.35 * bump(tv, 19.1, 0.5), jaw=0.06 + 0.1 * bump(tv, 19.1, 0.5))

    A.act(dur, fn)
    A.blink([0.5, 1.9])
    end()
    shot("e1", 18.68, 21.035,
         cam=[[18.68, (-0.12, -2.3, 1.26), (-0.08, 0, 1.25), 30], [21.035, (-0.05, -2.08, 1.25), (-0.06, 0, 1.24), 30]],
         look=[[18.68, LK]], focus="person")


# ---------------------------------------------------------------- scene 6: half court
def scene_court():
    T0, T1 = 21.035, DUR
    dur = begin("court", T0, T1)
    LC = look(bg="#dfe8ee", keyc="#fff6e8", keyi=2.6, hemi=1.1, sky="#e3f0fa", ground="#7a6a55",
              keyp=(4.0, -6.0, 10.0), env=0.15)
    m_hall = mat("c_hall", (0.62, 0.44, 0.26), rough=0.5)
    m_court = mat("c_court", (0.10, 0.36, 0.30), rough=0.6)
    m_line = mat("c_line", (0.96, 0.96, 0.96), rough=0.5, emit=0.1)
    m_net = mat("c_net", (0.95, 0.95, 0.95), rough=0.6, alpha=0.35)
    m_post = mat("c_post", (0.20, 0.22, 0.25), rough=0.4, metal=0.5)
    m_lin = mat("c_lining", (1.0, 0.58, 0.56), rough=0.55, alpha=0.85)
    m_roll = mat("c_roll", (0.98, 0.52, 0.52), rough=0.55)
    box("hall", m_hall, (-9, -9, -0.06), (9, 9.0, -0.02))
    box("courtfloor", m_court, (-3.7, -1.8, -0.02), (3.7, 9.0, 0.0))

    def lb(name, x0, y0, x1, y1):
        return box(name, m_line, (x0, y0, 0.0), (x1, y1, 0.005))

    lb("l_base", -3.07, -0.52, 3.07, -0.48)
    lb("l_sideL", -2.61, -0.52, -2.57, 6.2)
    lb("l_sideR", 2.57, -0.52, 2.61, 6.2)
    lb("l_dsideL", -3.07, -0.52, -3.03, 6.2)
    lb("l_dsideR", 3.03, -0.52, 3.07, 6.2)
    lb("l_short", -3.07, 4.20, 3.07, 4.24)
    lb("l_centre", -0.02, -0.5, 0.02, 4.22)
    lb("l_dlong", -3.07, 0.24, 3.07, 0.28)
    lb("l_net", -3.07, 6.18, 3.07, 6.22)
    for k, sx in enumerate((-3.05, 3.05)):
        cyl("post%d" % k, m_post, (sx, 6.2, 0.775), 0.03, 1.55)
    box("net", m_net, (-3.05, 6.19, 0.76), (3.05, 6.21, 1.50))
    box("net_tape", m_line, (-3.05, 6.185, 1.50), (3.05, 6.215, 1.55))

    W2, L2 = 2.52, 6.55
    ycs = [0.45 + j * 0.95 for j in range(7)]

    def fold_h(y):
        best = 0.0
        for yc in ycs:
            best = max(best, 0.048 * max(0.0, 1.0 - abs(y - yc) / 0.12))
        return best

    vv = [(-W2, 0.0, 0.012), (W2, 0.0, 0.012), (W2, L2, 0.012), (-W2, L2, 0.012)]
    ff = [(0, 1, 2, 3)]
    for yc in ycs:
        b = len(vv)
        vv += [(-W2, yc - 0.12, 0.012), (W2, yc - 0.12, 0.012), (W2, yc, 0.06), (-W2, yc, 0.06),
               (W2, yc + 0.12, 0.012), (-W2, yc + 0.12, 0.012)]
        ff += [(b, b + 1, b + 2, b + 3), (b + 3, b + 2, b + 4, b + 5)]
    spc = 0.17
    y = 0.08
    while y < L2 - 0.05:
        x = -W2 + 0.08
        while x < W2 - 0.05:
            b = len(vv)
            zb = 0.012 + fold_h(y)
            vv += [(x - 0.025, y - 0.025, zb), (x + 0.025, y - 0.025, zb), (x + 0.025, y + 0.025, zb),
                   (x - 0.025, y + 0.025, zb), (x, y, zb + 0.05)]
            ff += [(b, b + 1, b + 4), (b + 1, b + 2, b + 4), (b + 2, b + 3, b + 4), (b + 3, b, b + 4)]
            x += spc
        y += spc
    lining = mesh("lining", m_lin, vv, ff)
    roll = xroll("roll", m_roll, 2 * W2, 0.3)

    tland = 22.85

    def s_of(tv):
        return clamp(pw(tv, [(21.035, 0.06), (at("laid") + 0.2, 0.08), (tland, 1.0), (DUR, 1.0)]), 0.0005, 1.0)

    nF = int(dur * FPS) + 2
    for f in range(nF):
        t = f / FPS
        tv = t + T0
        s = s_of(tv)
        K(lining, t, loc=(0.0, -0.42, 0.0), scale=(1.0, s, 1.0))
        if tv < tland + 0.04:
            sr = 1.0 - 0.75 * s
            rr = 0.3 * sr
            K(roll, t, loc=(0.0, -0.42 + L2 * s + rr, rr), scale=(1.0, sr, sr))
        else:
            K(roll, t, loc=(0.0, 6.2, 0.05), scale=0.0005)

    A = Actor(WHO, loc=(-2.95, -1.0, 0), rz=0.8)
    rL = tuple(A.restL)
    rR = tuple(A.restR)
    bel = A.belly
    belly_pt = (bel[0] - 0.02, bel[1] - 0.03, bel[2] + 0.04)
    push = (0.24, -0.24, 1.05)
    pres = (0.30, -0.30, 1.02)
    tg = at("gut")
    t32 = at("32")

    def fn(t):
        tv = t + T0
        d = {}
        if tv < 21.6:
            d["handL"] = lerp3(lerp3(rL, push, 0.4), push, ramp(tv, 21.035, 21.4))
            d["palmL"] = ("up", "out")
            d["spreadL"] = 0.2
        elif tv < 22.45:
            d["handL"] = lerp3(push, rL, ramp(tv, 21.6, 22.2))
        else:
            d["handL"] = lerp3(rL, pres, ramp(tv, 22.45, 22.9))
            d["palmL"] = ("out", "up")
            d["spreadL"] = 0.5
        kR = ramp(tv, tg - 0.25, tg + 0.1)
        d["handR"] = lerp3(rR, belly_pt, kR)
        if kR > 0.5:
            d["palmR"] = ("in", "back")
        d["head"] = (pw(tv, [(21.035, 0.0), (21.5, 0.15), (22.6, 0.12), (t32, 0.0), (DUR, 0.0)]),
                     pw(tv, [(21.035, 0.15), (21.4, 0.7), (22.6, 0.7), (t32, -0.2), (DUR, -0.2)]))
        d["spine"] = (-0.05 * bump(tv, t32, 0.8),
                      pw(tv, [(21.035, 0.0), (21.4, 0.25), (22.6, 0.25), (t32, 0.0), (DUR, 0.0)]))
        d["gaze"] = (pw(tv, [(21.035, 0.0), (21.4, 0.3), (22.6, 0.3), (t32, 0.0), (DUR, 0.0)]),
                     pw(tv, [(21.035, 0.0), (21.4, -0.25), (22.6, -0.2), (t32, 0.0), (DUR, 0.0)]))
        d["smile"] = pw(tv, [(21.035, 0.4), (22.5, 0.5), (t32, 0.85), (DUR, 0.7)])
        d["brow"] = pw(tv, [(21.035, 0.3), (22.6, 0.4), (t32, 0.8), (DUR, 0.5)])
        d["oh"] = 0.4 * bump(tv, 22.9, 0.6)
        d["jaw"] = 0.08 + 0.2 * bump(tv, t32 - 0.1, 0.6)
        d["shrug"] = 0.12 * bump(tv, t32, 0.8)
        return d

    A.act(dur, fn)
    A.blink([0.8, 2.9])
    sound(at("laid") + 0.25, "whoosh")
    sound(tland, "thud")
    end()
    shot("e2", 21.035, DUR,
         cam=[[21.035, (-2.6, -6.0, 1.4), (-2.85, -1.0, 0.9), 30],
              [21.4, (-2.55, -5.95, 1.5), (-2.8, -1.0, 0.9), 30],
              [22.7, (0.0, -6.85, 9.1), (0.0, 0.8, 0.0), 14],
              [DUR, (0.0, -6.95, 9.2), (0.0, 0.8, 0.0), 14]],
         look=[[21.035, LC]], focus=[[21.035, "person"], [22.2, "lining"]],
         tags=[dict(t="About 32 square meters", at=(0.0, 2.9, 0.06), dx=0, dy=0, t0=t32, t1=DUR, big=1)])


scene_meal()
scene_gut()
scene_wall()
scene_finger()
scene_kitchen2()
scene_court()
