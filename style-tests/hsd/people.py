"""Builds one new person per video from a design written for that script, and acts them. No ready-made faces, hair or clothes live here:
person_kit.npz holds only a bare adult body, its joints and its face expressions (MakeHuman, CC0). Units are metres, z up, facing -y."""
import bpy, json, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion, noise
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
import hsd_lib as H
KIT = None
FACE = dict(blink={"eye-left-closure": 1, "eye-right-closure": 1}, wide={"eye-left-opened-up": 1, "eye-right-opened-up": 1}, smile={"mouth-corner-puller": 1}, sad={"mouth-depression": 1}, open={"mouth-open": 1}, oh={"mouth-pursing": .8},
    browup={"eyebrows-left-up": 1, "eyebrows-right-up": 1}, frown={"eyebrows-left-down": 1, "eyebrows-right-down": 1}, worry={"eyebrows-left-inner-up": 1, "eyebrows-right-inner-up": 1})
def kit():
    global KIT
    if KIT is None:
        z = np.load(H.PERSON, allow_pickle=False); k = {n: z[n] for n in ("v", "f", "g", "wi", "ww", "ti", "to", "ts")}
        k["q"] = float(z["q"]); k["bones"] = json.loads(str(z["bones"])); k["groups"] = json.loads(str(z["groups"])); k["names"] = {n: i for i, n in enumerate(json.loads(str(z["names"])))}; KIT = k
    return KIT
def shape(name):
    k = kit(); i = k["names"][name]; a, b = k["ts"][i], k["ts"][i + 1]; o = np.zeros_like(k["v"], np.float64); o[k["ti"][a:b]] = k["to"][a:b] * k["q"]; return o
def unit(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
def normals(P, T):
    n = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    for i in range(3): np.add.at(n, T[:, i], f)
    return unit(n)
def ss(x, a, b): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)

class Sheet:
    """A triangle mesh whose points carry arrays (place, joint weights, expression moves...). Cutting and subdividing blend them all."""
    def __init__(s, A, T): s.A, s.T = A, np.asarray(T, np.int64)
    def tidy(s):
        u, inv = np.unique(s.T, return_inverse=True); return Sheet({k: a[u] for k, a in s.A.items()}, inv.reshape(-1, 3))
    def cut(s, d):
        """Keep the part where d > 0, with a clean edge through the triangles."""
        d = np.where(np.abs(d) < 1e-7, 1e-7, d); new, pairs, T = {}, [], []; n = len(d); inn = d > 0; c = inn[s.T].sum(1); T += s.T[c == 3].tolist()
        def x(i, j):
            k = (min(i, j), max(i, j))
            if k not in new: a, b = k; new[k] = n + len(pairs); pairs.append((a, b, d[a] / (d[a] - d[b])))
            return new[k]
        for t in s.T[(c > 0) & (c < 3)].tolist():
            for r in range(3):
                a, b, e = t[r], t[(r + 1) % 3], t[(r + 2) % 3]
                if inn[a] and not inn[b] and not inn[e]: T.append((a, x(a, b), x(a, e))); break
                if not inn[a] and inn[b] and inn[e]: p, q = x(a, b), x(a, e); T += [(p, b, e), (p, e, q)]; break
        if not T: return Sheet({k: a[:0] for k, a in s.A.items()}, np.zeros((0, 3)))
        A = s.A
        if pairs:
            i, j, w = (np.array(v) for v in zip(*pairs)); w = w[:, None]; A = {k: np.concatenate([a, a[i] * (1 - w) + a[j] * w]) for k, a in s.A.items()}
        return Sheet(A, T).tidy()
    def split(s, times=1):
        for _ in range(times):
            E = np.sort(np.concatenate([s.T[:, [0, 1]], s.T[:, [1, 2]], s.T[:, [2, 0]]]), 1); u, inv = np.unique(E, axis=0, return_inverse=True); inv = inv.reshape(-1); n = len(s.A["p"]); m = len(s.T); ab, bc, ca = n + inv[:m], n + inv[m:2 * m], n + inv[2 * m:]; a, b, c = s.T.T
            s = Sheet({k: np.concatenate([x, (x[u[:, 0]] + x[u[:, 1]]) / 2]) for k, x in s.A.items()}, np.concatenate([np.stack(q, 1) for q in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))]))
        return s
    def edge(s):
        E = np.concatenate([s.T[:, [0, 1]], s.T[:, [1, 2]], s.T[:, [2, 0]]]); u, i, c = np.unique(np.sort(E, 1), axis=0, return_index=True, return_counts=True); return E[i[c == 1]]
    def smooth(s, key="p", times=4, k=0.5, keep_edge=True):
        P = s.A[key].copy(); E = np.concatenate([s.T[:, [0, 1]], s.T[:, [1, 2]], s.T[:, [2, 0]]]); E = np.concatenate([E, E[:, ::-1]]); cnt = np.bincount(E[:, 0], minlength=len(P))[:, None]; hold = np.zeros(len(P), bool)
        if keep_edge and len(s.T): hold[s.edge().ravel()] = True
        for _ in range(times):
            a = np.zeros_like(P); np.add.at(a, E[:, 0], P[E[:, 1]]); Q = P + (a / np.maximum(cnt, 1) - P) * k; Q[hold] = P[hold]; P = Q
        s.A[key] = P; return s
    def trim(s, times=14):
        """Make open edges run smoothly, like a sewn hem or a clean hairline."""
        e = s.edge()
        if not len(e): return s
        E = np.concatenate([e, e[:, ::-1]]); P = s.A["p"]; cnt = np.bincount(E[:, 0], minlength=len(P)); on = cnt > 0
        for i in range(times):
            a = np.zeros_like(P); np.add.at(a, E[:, 0], P[E[:, 1]]); P = P.copy(); P[on] += (a[on] / cnt[on, None] - P[on]) * (.5 if i % 2 == 0 else -.51)
        for _ in range(3):
            a = np.zeros_like(P); np.add.at(a, E[:, 0], P[E[:, 1]]); P[on] += (a[on] / cnt[on, None] - P[on]) * .5
        s.A["p"] = P; return s
    def lip(s, depth):
        """Fold the open edges inward, so cloth and hair look thick, not like paper."""
        e = s.edge()
        if not len(e): return s
        u, inv = np.unique(e, return_inverse=True); inv = inv.reshape(-1, 2); n = len(s.A["p"]); add = {k: a[u].copy() for k, a in s.A.items()}; add["p"] = add["p"] - add["n"] * depth
        return Sheet({k: np.concatenate([a, add[k]]) for k, a in s.A.items()}, np.concatenate([s.T, np.stack([e[:, 1], e[:, 0], n + inv[:, 0]], 1), np.stack([e[:, 1], n + inv[:, 0], n + inv[:, 1]], 1)]))

class Look:
    """Turns a design (a dict written for one script) into meshes on a skeleton."""
    def __init__(s, who):
        k = kit(); s.who = who; g = float(who.get("gender", 0.5)); yr = float(who.get("age", 35)); age = 0.5 if yr <= 25 else 0.5 + min(65, yr - 25) / 65 * 0.34
        two = lambda v, a, m, b: [(a, 1 - v * 2), (m, v * 2)] if v < 0.5 else [(m, 2 - v * 2), (b, v * 2 - 1)]
        G = [("female", 1 - g), ("male", g)]; A = [("young", 2 - age * 2), ("old", age * 2 - 1)]; M = two(float(who.get("muscle", .5)), "minmuscle", "averagemuscle", "maxmuscle"); W = two(float(who.get("weight", .5)), "minweight", "averageweight", "maxweight")
        anc = who.get("ancestry", {"african": 1, "asian": 1, "caucasian": 1}); tot = sum(anc.values()); P = k["v"].astype(np.float64).copy()
        for a, wa in anc.items():
            for x, wx in G:
                for y, wy in A:
                    if wa * wx * wy > 1e-3: P += shape(f"macro/{a}-{x}-{y}") * (wa / tot * wx * wy)
        for x, wx in G:
            for y, wy in A:
                for m, wm in M:
                    for w, ww in W:
                        if wx * wy * wm * ww > 1e-3 and f"macro/universal-{x}-{y}-{m}-{w}" in k["names"]: P += shape(f"macro/universal-{x}-{y}-{m}-{w}") * (wx * wy * wm * ww)
        for n, v in {"eyes/eye-scale": .45, **(who.get("face") or {})}.items(): P += s.slider(n, float(v))
        body = k["g"] == k["groups"]["body"]; bi = np.unique(k["f"][body]); lo, hi = P[bi, 2].min(), P[bi, 2].max(); s.k = float(who.get("height", 1.70)) / (hi - lo); s.sole = 0.022
        P[:, 2] -= lo; P *= s.k; P[:, 2] += s.sole; s.P = P; s.bi = bi
        s.B = {b["n"]: (P[b["h"]].mean(0), P[b["t"]].mean(0), b["roll"], b["p"]) for b in k["bones"]}
        W = np.zeros((len(P), len(k["bones"]))); np.put_along_axis(W, k["wi"].astype(int), k["ww"].astype(np.float64), 1); s._joints(W)
        s.E = {n: sum(shape("expr/" + t) * v for t, v in d.items()) * s.k for n, d in FACE.items()}
        s._where(); F = k["f"].astype(int); s._soften(F[body]); s.tri = lambda grp: np.concatenate([F[k["g"] == k["groups"][grp]][:, [0, 1, 2]], F[(k["g"] == k["groups"][grp]) & (F[:, 2] != F[:, 3])][:, [0, 2, 3]]])
        m = (s.arm < .3) & (s.P[:, 2] > s.zhip - .02) & (s.P[:, 2] < s.zneck - .05) & (s.P[:, 1] < s.B["spine02"][0][1]); t = s.tri("body"); s.P = s.even(s.P, t, m & np.isin(np.arange(len(s.P)), bi), s.arm)
        s.body = s.sheet(t); s.skin_n = normals(P, s.body.T); s.body.A["n"] = s.skin_n; s.parts = []
    def _soften(s, Q):
        """Smooth, designed skin: the small lumps of a scanned face are eased out; eyes, lips, nostrils and ears keep their shape."""
        P = s.P; E = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]]); E = E[E[:, 0] != E[:, 1]]; cnt = np.maximum(np.bincount(E[:, 0], minlength=len(P)) + np.bincount(E[:, 1], minlength=len(P)), 1)[:, None]
        L = sum(np.linalg.norm(shape(f"mouth/mouth-{w}lip-volume-incr"), axis=1) for w in ("upper", "lower")); ear = sum(np.linalg.norm(shape(f"ears/{q}-ear-wing-incr"), axis=1) for q in "lr"); m = (s.P[:, 2] > s.zneck - .02) & (s.arm < .3); keep = np.zeros(len(P))
        for c, rad in s.eyes: keep = np.maximum(keep, 1 - ss(np.linalg.norm(P - c, axis=1), rad * 1.25, rad * 2.1))
        lip = P[L > L.max() * .25]; keep = np.maximum(keep, 1 - ss(np.sqrt((((P - lip.mean(0)) / [.036, .05, .020]) ** 2).sum(1)), .8, 1.5)); f = P[s.bi]; f = f[(np.abs(f[:, 0]) < .012) & (f[:, 2] > lip[:, 2].max()) & (f[:, 2] < s.ez)]; tip = f[f[:, 1].argmin()]; keep = np.maximum(keep, 1 - ss(np.linalg.norm(P - tip - [0, .01, 0], axis=1), .018, .034)); keep = np.maximum(keep, ear > .12 * ear.max()); w = (m * (1 - keep) * np.isin(np.arange(len(P)), np.unique(Q)))[:, None] * .5
        for _ in range(9):
            a = np.zeros_like(P); np.add.at(a, E[:, 0], P[E[:, 1]]); np.add.at(a, E[:, 1], P[E[:, 0]]); P = P + (a / cnt - P) * w
        s.P = P
    def even(s, P, t, m, arm):
        """Even out the chest by distance (points bunch up there), so shirts lie smooth on it."""
        P = P.copy(); I = np.nonzero(m)[0]; C = P[I]; ar = np.zeros(len(P)); np.add.at(ar, t.ravel(), np.repeat(np.linalg.norm(np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]), axis=1), 3)); y = C[:, 1].copy()
        if len(I) < 9: return P
        for sg in (.034, .022):
            G = np.exp(-((C[:, None, 0] - C[None, :, 0]) ** 2 + (C[:, None, 2] - C[None, :, 2]) ** 2) / (2 * sg * sg)) * ar[I][None]; y = (G @ y) / np.maximum(G.sum(1), 1e-12)
        edge = ss(s.zneck - .05 - C[:, 2], 0, .05) * ss(C[:, 2] - s.zhip + .02, 0, .05) * ss(s.B["spine02"][0][1] - C[:, 1], 0, .04) * (1 - ss(arm[I], .05, .3)); P[I, 1] += (y - C[:, 1]) * edge; return P
    def slider(s, n, v):
        """'nose/nose-hump' at -1 to 1 uses its -decr / -incr pair (also down/up, in/out, backward/forward, and left and right together)."""
        N = kit()["names"]; grp, base = n.split("/"); out = 0; hit = False
        for side in ("", "l-", "r-"):
            for lo, hi in (("decr", "incr"), ("down", "up"), ("in", "out"), ("backward", "forward"), ("concave", "convex"), ("compress", "uncompress")):
                t = f"{grp}/{side}{base}-{hi if v > 0 else lo}"
                if t in N: out = out + shape(t) * min(1.0, abs(v)); hit = True; break
            if f"{grp}/{side}{base}" in N: out = out + shape(f"{grp}/{side}{base}") * max(0.0, min(1.0, v)); hit = True
        if not hit: raise KeyError(f"no face control called '{n}'")
        return out
    def _joints(s, W):
        names = [b["n"] for b in kit()["bones"]]; par = {b["n"]: b["p"] for b in kit()["bones"]}; drop = ("oris", "levator", "special", "tongue", "breast", "toe", "metacarpal", "risorius", "oculi", "temporalis", "orbicularis", "pelvis")
        keep = [n for n in names if not n.startswith(drop)]; s.bones = keep; O = np.zeros((len(W), len(keep)))
        for i, n in enumerate(names):
            m = n
            while m and m not in keep: m = par[m]
            O[:, keep.index(m or "root")] += W[:, i]
        s.par = {}
        for n in keep:
            m = par[n]
            while m and m not in keep: m = par[m]
            s.par[n] = m
        s.W = O / np.maximum(O.sum(1, keepdims=True), 1e-9)
    def wsum(s, *starts): return s.W[:, [i for i, n in enumerate(s.bones) if n.startswith(starts)]].sum(1)
    def _where(s):
        """Where every point is on the body, in words a design can use: how far down the arm or leg (0 to 1), and heights."""
        P, B = s.P, s.B; s.arm = s.wsum("upperarm", "lowerarm", "wrist", "finger", "shoulder01") ; s.handw = s.wsum("wrist", "finger"); s.head = s.wsum("head", "neck03", "neck02", "jaw", "eye"); s.armS = np.zeros(len(P))
        for sd in "LR":
            a, b, c = B["upperarm01." + sd][0], B["lowerarm01." + sd][0], B["wrist." + sd][0]; la, lb = np.linalg.norm(b - a), np.linalg.norm(c - b); m = P[:, 0] > 0 if sd == "L" else P[:, 0] <= 0
            u = (P - a) @ ((b - a) / la) / la; v = (P - b) @ ((c - b) / lb) / lb; s.armS[m] = np.where(v > 0, 0.5 + v * 0.5, np.minimum(u, 1.0) * 0.5)[m]
        s.zneck = B["neck01"][0][2]; s.zhip = B["upperleg01.L"][0][2]; s.zknee = B["lowerleg01.L"][0][2]; s.zankle = B["foot.L"][0][2]; s.zwaist = s.zhip + 0.36 * (s.zneck - s.zhip); s.legS = (s.zhip - P[:, 2]) / (s.zhip - s.zankle)
        ey = [P[np.unique(kit()["f"][kit()["g"] == kit()["groups"][f"helper-{q}-eye"]])] for q in "lr"]; s.head = np.where((s.arm < .5) & (P[:, 2] > B["head"][0][2]), 1.0, s.head); s.eyes = [((e.min(0) + e.max(0)) / 2, (e[:, 0].max() - e[:, 0].min()) / 2) for e in ey]
        s.ez = float(s.eyes[0][0][2]); s.ex = abs(float(s.eyes[0][0][0])); s.ey = float(s.eyes[0][0][1])
    def sheet(s, T):
        A = {"p": s.P, "w": s.W, "arm": s.arm[:, None], "armS": s.armS[:, None], "head": s.head[:, None], "hand": s.handw[:, None], "legS": s.legS[:, None]}
        for n, e in s.E.items(): A["k_" + n] = e
        return Sheet({k: v.copy() for k, v in A.items()}, T)
    # ---- clothes: a cut out of a softened copy of the body, held off it. Where the edges run is the design.
    def cover(s, S, g):
        p, arm, a, head, leg = S.A["p"], S.A["arm"][:, 0], S.A["armS"][:, 0], S.A["head"][:, 0], S.A["legS"][:, 0]; big = 9.0; k = g["kind"]; onarm = arm > 0.5; x, y, z = p.T
        if k == "top":
            C = np.array([0, s.B["neck01"][0][1] - 0.004, s.zneck + 0.012]); front = y < C[1]; d = np.where(onarm, (g.get("sleeve", 1.0) - a) * 0.5, z - (s.zhip + g.get("hem", 0.0)))
            nk = np.minimum(np.linalg.norm((p - C) * [1, 1, 0.8], axis=1) - g.get("neck", 0.075), (0.55 - head) * 0.12); d = np.minimum(d, np.where(onarm, np.linalg.norm((p - C) * [1, 1, 0.8], axis=1) - g.get("neck", 0.075), nk))
            if g.get("vneck"): zv = s.zneck - g["vneck"]; d = np.where(front & ~onarm, np.minimum(d, np.maximum(zv - z, np.abs(x) - (z - zv) * g.get("vslope", 0.42))), d)
            if g.get("open"): d = np.where((y < C[1] + 0.02) & ~onarm, np.minimum(d, np.abs(x) - g["open"] - np.clip(z - s.zwaist, 0, 1) * g.get("openup", 0.0)), d)
            return d
        if k == "trousers": return np.where(onarm, -big, np.minimum(s.zwaist + g.get("waist", 0.0) - z, (g.get("leg", 0.97) - leg) * (s.zhip - s.zankle)))
        if k == "skirt": return np.minimum(s.zwaist + g.get("waist", 0.0) - z, (g.get("leg", 0.55) - leg) * (s.zhip - s.zankle))
        if k == "bib": return np.where(onarm & (a > .22), -big, np.minimum(np.minimum(np.minimum(s.B["spine02"][0][1] + .01 - y, g.get("wide", .11) + .10 * np.clip(s.zwaist + .06 - z, 0, .3) - np.abs(x)), s.zneck - g.get("top", .12) - z), z - s.zhip - g.get("hem", .0)))
        if k == "gloves": return np.where(onarm, (a - g.get("from_", 0.94)) * 0.5, -big)
        if k == "shoes": return np.where(onarm, -big, np.minimum(s.zankle + g.get("top", 0.01) - z, z - s.zankle + .030)) if g.get("_shaft", True) else np.where(onarm, -big, s.zankle + min(.02, g.get("top", .01)) - z)
        raise KeyError(f"no garment kind '{k}'")
    def clothes(s):
        done = []
        for n, g in enumerate(s.who.get("clothes") or []):
            if g["kind"] == "shoes":
                s.soles(g)
                if g.get("top", 0) >= .05: s.shaft(g, done)
                continue
            if g["kind"] == "bib": s.apron(g, done); continue
            if g["kind"] == "skirt": S = s.sheet(s.tri("helper-skirt"))
            else: S = Sheet({k: v.copy() for k, v in s.body.A.items()}, s.body.T)
            boot = next((x["top"] for x in s.who["clothes"] if x["kind"] == "shoes" and x.get("top", 0) >= .05), 0)
            if boot and g["kind"] == "trousers": g = {**g, "leg": min(g.get("leg", .97), 1 - boot * .6 / (s.zhip - s.zankle)), "flare": 0}
            d = s.cover(S, g); S.A["d"] = d[:, None]; S = S.cut(d + 0.03); ease = g.get("ease", 0.012); S.A["p0"] = S.A["p"].copy(); S.smooth("p0", 12 if g["kind"] == "top" else 0, .6); soft = g.get("soft", 40 if g["kind"] == "shoes" else 26 if g["kind"] in ("top", "bib") else 8); S.smooth("p", soft, 0.6); S.A["n"] = normals(S.A["p"], S.T); q = S.A["p"]; z = q[:, 2]
            out = np.full(len(q), ease)
            if g["kind"] == "top": out += g.get("drape", 0.0) * ss(s.zneck - z, 0.12, 0.45) * (S.A["arm"][:, 0] < .5) + g.get("cuff", 0.0) * ss(S.A["armS"][:, 0], .2, 1) * (S.A["arm"][:, 0] > .5)
            if g["kind"] == "trousers": out += g.get("flare", 0.0) * ss(S.A["legS"][:, 0], 0.25, 1)
            if g["kind"] == "skirt": out += g.get("flare", 0.0) * ss(S.A["legS"][:, 0], -0.2, .6)
            if g["kind"] == "shoes": out = .001 + (out + .003) * ss(z, s.zankle - .02, s.zankle + .07)
            short = np.einsum("ij,ij->i", S.A["p0"] - q, S.A["n"]); out = np.maximum(out, short + ease * (0.6 if g["kind"] != "shoes" else 0.1))
            if g["kind"] == "skirt":
                bv = BVHTree.FromPolygons([Vector(v) for v in s.P], [tuple(map(int, t)) for t in s.body.T]); wz = min(s.zwaist + g.get("waist", 0), float(q[:, 2].max()))
                for i, v in enumerate(q):
                    k_ = float(ss(np.array(v[2]), wz - .15, wz - .02))
                    if k_ > 0: h = bv.find_nearest(Vector(v)); q[i] = v * (1 - k_) + np.array(h[0]) * k_
                S.A["p"] = q; S.A["n"] = normals(q, S.T)
            if g.get("folds"):
                f = np.array([noise.noise(Vector((v[0] * 9, v[1] * 9, v[2] * 3.2 + n * 7))) for v in q]); out += g["folds"] * f
            S.A["p"] = q + S.A["n"] * out[:, None]
            if g["kind"] in ("top", "bib"):
                a_, q_ = S.A["arm"][:, 0], S.A["p"]; S.A["p"] = s.even(q_, S.T, (a_ < .3) & (q_[:, 2] > s.zhip - .02) & (q_[:, 2] < s.zneck - .05) & (q_[:, 1] < s.B["spine02"][0][1]), a_)
                if g.get("fit", .12) < 1: s.hang(S, g.get("fit", .12))
                q_ = S.A["p"]; S.A["p"] = s.even(q_, S.T, (a_ < .3) & (q_[:, 2] > s.zhip - .06) & (q_[:, 2] < s.zneck - .05) & (q_[:, 1] < s.B["spine02"][0][1]), a_)
            if g["kind"] == "shoes": S.A["p"][:, 2] = np.maximum(S.A["p"][:, 2], 0.012)
            S = S.cut(S.A["d"][:, 0]); S.trim(70).smooth("p", 6, 0.5, True); S.A["n"] = normals(S.A["p"], S.T)
            for _, Q, _e in done:                                  # whatever goes on later sits outside what is already on
                if not len(S.T) or (g["kind"] in ("trousers", "skirt") and _["kind"] == "top"): continue
                bv = BVHTree.FromPolygons([Vector(v) for v in Q.A["p"]], [tuple(map(int, t)) for t in Q.T]); push = np.zeros(len(S.A["p"]))
                for i, v in enumerate(S.A["p"]):
                    h = bv.find_nearest(Vector(v), .035)
                    if h[0] is not None: push[i] = max(0, .005 - (Vector(v) - h[0]).dot(Vector(S.A["n"][i])))
                S.A["push"] = np.minimum(push, .035)[:, None]; S.smooth("push", 3, .5, False); S.A["p"] = S.A["p"] + S.A["n"] * np.maximum(S.A["push"][:, 0], np.minimum(push, .035))[:, None]; S.A["n"] = normals(S.A["p"], S.T)
            done.append((g, S, out.mean()))
        for i, (g, S, _e) in enumerate(done):                      # the hems are laid first; then each garment is put clear of what it covers, hems and all
            if (g["kind"] in ("top", "skirt") or g["kind"] == "trousers" and not any(x["kind"] == "shoes" and x.get("top", 0) >= .05 for x in s.who["clothes"])) and len(S.T): s.bands(i, g, S)
        for i, (g, S, _e) in enumerate(done):
            if g["kind"] in ("top", "trousers") and len(S.T): s.clear_of(i, g, S, s.body, .004)
            if g["kind"] == "top" and len(S.T):
                for g2, S2, _ in done:
                    if g2["kind"] in ("trousers", "skirt") and len(S2.T): s.clear_of(i, g, S, S2, .006); s.sink(S2, S)
        return done
    def clear_of(s, i, g, S, under, gap):
        """Move a garment and its sewn hems out until they are `gap` outside what they cover. The hem is a ring of its own, so it goes with the edge it was sewn on."""
        bv = BVHTree.FromPolygons([Vector(v) for v in under.A["p"]], [tuple(map(int, t)) for t in under.T]); rings = [x[1] for x in s.parts if x[0].startswith(f"{g['kind']}{i}_band")]
        def short(P, want):
            """How far each point must go out, and which way: along the covered surface, level with the ground on the trunk."""
            out = np.zeros((len(P), 3))
            for j, v in enumerate(P):
                h = bv.find_nearest(Vector(v), .06)
                if h[0] is None: continue
                d = want - (Vector(v) - h[0]).dot(h[1])
                if d > 0: out[j] = np.array(h[1]) * min(d, .05)
            return out
        E = np.unique(S.edge())
        if not len(E): return
        T_ = KDTree(len(E)); [T_.insert(Vector(S.A["p"][v]), n) for n, v in enumerate(E)]; T_.balance()      # only near a hem: higher up the cloth was laid clear already, and in an armpit "outside" has no one direction
        hit = [T_.find(Vector(v)) for v in S.A["p"]]; far = np.array([h[2] for h in hit]); neck = ((S.A["p"][E, 2] > s.zneck - .16) & (S.A["arm"][E, 0] < .5))[[h[1] for h in hit]]; near_ = np.where(neck, 1 - ss(far, .01, .03), 1 - ss(far, .05, .13))      # a short reach at the neckline, or the shoulder gets a corner
        if under is not s.body: near_ = np.maximum(near_, S.A["arm"][:, 0] < .3) * (S.A["arm"][:, 0] < .5) * (1 - ss(S.A["p"][:, 2], s.zwaist, s.zwaist + .05))
        for _ in range(3):
            S.A["mv"] = short(S.A["p"], gap) * near_[:, None]; size = np.linalg.norm(S.A["mv"], axis=1); top_ = size.max(initial=0)
            if top_ > 1e-4: raw = S.A["mv"].copy(); S.smooth("mv", 6, .5, False); S.A["p"] = S.A["p"] + np.where((size > np.linalg.norm(S.A["mv"], axis=1))[:, None], raw, S.A["mv"])
            for R in rings:                                        # a ring moves in whole slices, so it stays a round cord
                n = 120; m = len(R.A["p"]) // n; c = R.A["p"].reshape(m, n, 3).mean(0); mv = short(c, gap + .003)
                for _ in range(4): sm_ = (np.roll(mv, 1, 0) + 2 * mv + np.roll(mv, -1, 0)) / 4; mv = np.where((np.linalg.norm(sm_, axis=1) > np.linalg.norm(mv, axis=1))[:, None], sm_, mv)
                R.A["p"] = R.A["p"] + np.tile(mv, (m, 1))
        e = np.unique(S.edge())                                    # sew the edge back to its hem
        if len(e) and rings:
            C = np.concatenate([R.A["p"].reshape(-1, 120, 3).mean(0) for R in rings]); near = np.array([np.linalg.norm(C - v, axis=1).argmin() for v in S.A["p"][e]]); d = C[near] - S.A["p"][e]; ok = np.linalg.norm(d, axis=1) < .03; S.A["p"][e[ok]] += d[ok]
        S.A.pop("mv", None); S.A["n"] = normals(S.A["p"], S.T)
    def sink(s, S, over):
        """The part of trousers or a skirt that is under a loose top goes in, so it can never show through it."""
        bv = BVHTree.FromPolygons([Vector(v) for v in over.A["p"]], [tuple(map(int, t)) for t in over.T]); low = float(over.A["p"][over.A["arm"][:, 0] < .5, 2].min()); p = S.A["p"]; k = ss(p[:, 2], low - .01, low + .03); mv = np.zeros_like(p)
        for j in np.nonzero(k > 0)[0]:
            h = bv.find_nearest(Vector(p[j]), .06)
            if h[0] is not None: d = (Vector(p[j]) - h[0]).dot(h[1]) + .012; mv[j] = np.array(h[1]) * -min(max(d, 0), .05) * k[j]
        S.A["mv"] = mv; S.smooth("mv", 4, .5, False); S.A["p"] = p + S.A.pop("mv"); S.A["n"] = normals(S.A["p"], S.T)
    def apron(s, g, done):
        """An apron or bib: a smooth cloth of its own laid over whatever is worn already, with neck straps."""
        src = [Q for _, Q, _e in done] + [s.body]; tr = [(BVHTree.FromPolygons([Vector(v) for v in Q.A["p"]], [tuple(map(int, t)) for t in Q.T]), Q) for Q in src]; e = g.get("ease", .008) + .004
        def lay(rows, nu, name, e=e):
            nv = len(rows); Y = np.full((nv, nu), np.nan); X = np.zeros((nv, nu)); Z = np.zeros((nv, nu)); W = np.zeros((nv, nu, len(s.bones)))
            for j, (cx, hw, z) in enumerate(rows):
                for i in range(nu):
                    x = cx + hw * (2 * i / (nu - 1) - 1); X[j, i], Z[j, i] = x, z; best = None
                    for bv, Q in tr:
                        h = bv.ray_cast(Vector((x, -2, z)), Vector((0, 1, 0)))
                        if h[0] is not None and (best is None or h[0].y < best[0].y): best = h; t = Q.T[h[2]]; w = Q.A["w"][t].mean(0)
                    if best is not None and best[0].y < s.B["spine02"][0][1] + .05: Y[j, i] = best[0].y; W[j, i] = w
            for j in range(nv):
                ok = ~np.isnan(Y[j])
                if ok.any(): idx = np.nonzero(ok)[0]; Y[j] = np.interp(np.arange(nu), idx, Y[j][idx]); W[j] = W[j][idx[np.abs(np.arange(nu)[:, None] - idx).argmin(1)]]
                elif j: Y[j], W[j] = Y[j - 1], W[j - 1]
            if nu > 12:
                for j in range(1, nv): Y[j] = np.minimum(Y[j], Y[j - 1] + .004)
            Y0 = Y.copy()
            for _ in range(8):
                for A in (Y, W):
                    A[1:-1] = (A[:-2] + 2 * A[1:-1] + A[2:]) / 4; A[:, 1:-1] = (A[:, :-2] + 2 * A[:, 1:-1] + A[:, 2:]) / 4
            Y = np.minimum(Y, Y0) - e; P = np.stack([X, Y, Z], -1).reshape(-1, 3); T = [t for j in range(nv - 1) for i in range(nu - 1) for q in [j * nu + i] for t in ((q, q + nu, q + 1), (q + 1, q + nu, q + nu + 1))]; S = Sheet({"p": P, "w": W.reshape(-1, len(s.bones))}, T); S.A["n"] = normals(P, S.T)
            if S.A["n"][:, 1].mean() > 0: S.T = S.T[:, ::-1]; S.A["n"] = -S.A["n"]
            s.parts.append((name, S.lip(.006), [(g["colour"], g.get("rough", .85))], None)); return P.reshape(nv, nu, 3)
        z1, z0 = s.zneck - g.get("top", .12), s.zhip - g.get("length", .30) * (s.zhip - s.zankle); hw, bw = g.get("wide", .11), g.get("hips", .155); zw = s.zwaist + .02; Zs = np.linspace(z1, z0, 46); lay([(0, float(np.interp(z, [z0, zw - .06, zw + .05, z1], [bw * 1.08, bw, hw * 1.05, hw * .9])), z) for z in Zs], 34, "bib")
        for sx in (1, -1):                                         # each strap runs from the bib's corner over the shoulder
            xe = sx * g.get("strap", .098); tops = [h[0].z for bv, Q in tr for y in np.linspace(-.04, .03, 8) for h in [bv.ray_cast(Vector((xe, s.B["spine01"][0][1] + float(y), s.zneck + .045)), Vector((0, 0, -1)))] if h[0] is not None]; ze = max(tops) - .004; xs = sx * (hw * .9 - .016); lay([(xs + (xe - xs) * k, .010, z1 - .014 + (ze - z1 + .014) * k) for k in np.linspace(0, 1, 20) ** .9], 4, "bibstrap" + "RL"[sx > 0], e * .9)
    def bands(s, i, g, S):
        """The sewn band round each neckline, cuff and hem: a smooth cord laid along the open edge, which also pulls the edge itself smooth."""
        nxt = {int(a): int(b) for a, b in S.edge()}; n = 120
        while nxt:
            a0 = a = next(iter(nxt)); L = [a]
            while a in nxt:
                a = nxt.pop(a)
                if a == a0: break
                L.append(a)
            P = S.A["p"][L]; seg = np.linalg.norm(np.roll(P, -1, 0) - P, axis=1); tot = seg.sum()
            if len(L) < 8 or tot < .12 or (g["kind"] != "top" and P[:, 2].mean() > s.zhip): continue
            at = np.concatenate([[0], np.cumsum(seg)]); u = np.arange(n) / n * tot; loop = lambda A: np.stack([np.interp(u, at, np.append(A[:, k], A[0, k])) for k in range(A.shape[1])], 1); C, W = loop(P), loop(S.A["w"][L])
            neck = P[:, 2].mean() > s.zneck - .10 and S.A["arm"][L].mean() < .5; rad = g.get("band", .0040) if neck else .0030
            F_ = np.fft.rfft(C, axis=0); F_[(9 if neck and g.get("vneck") else 4 if neck else 3):] = 0; C = np.fft.irfft(F_, n, axis=0); F_ = np.fft.rfft(W, axis=0); F_[6:] = 0; W = np.maximum(np.fft.irfft(F_, n, axis=0), 0); W /= W.sum(1, keepdims=True)
            j = np.array([np.linalg.norm(C - q, axis=1).argmin() for q in P]); j = np.unwrap(j * 2 * math.pi / n); j = np.round(np.maximum.accumulate(j if j[-1] >= j[0] else j[::-1])[slice(None) if j[-1] >= j[0] else slice(None, None, -1)] * n / 2 / math.pi).astype(int) % n; d = S.A["p"]; move = C[j] - P; near = np.nonzero((np.abs(d - C.mean(0)) < np.ptp(C, axis=0) / 2 + .06).all(1))[0]; k_ = np.zeros(len(d)); new = d.copy()
            for q in near: D = np.linalg.norm(P - d[q], axis=1); k = D.argmin(); w_ = max(0, 1 - D[k] / .05); new[q] = d[q] + move[k] * w_; k_[q] = w_
            new[L] = C[j]; k_[L] = 0; E = np.concatenate([S.T[:, [0, 1]], S.T[:, [1, 2]], S.T[:, [2, 0]]]); E = np.concatenate([E, E[:, ::-1]]); cnt = np.maximum(np.bincount(E[:, 0], minlength=len(new)), 1)[:, None]
            for _ in range(30): a_ = np.zeros_like(new); np.add.at(a_, E[:, 0], new[E[:, 1]]); new = new + (a_ / cnt - new) * (.6 * np.minimum(1, k_ * 1.6))[:, None]
            S.A["p"] = new; S.A["w"][L] = W[j]
            c = C.mean(0); t = np.roll(C, -1, 0) - np.roll(C, 1, 0); t /= np.linalg.norm(t, axis=1)[:, None]; o = C - c; o -= t * (o * t).sum(1)[:, None]; o /= np.linalg.norm(o, axis=1)[:, None]; b = np.cross(t, o); m = 8; V = np.concatenate([C + rad * (np.cos(2 * math.pi * k / m) * o * .8 + np.sin(2 * math.pi * k / m) * b * 1.25) for k in range(m)]); T = []
            for k in range(m):
                for x in range(n): y = (x + 1) % n; k2 = (k + 1) % m; T += [(k * n + x, k * n + y, k2 * n + x), (k * n + y, k2 * n + y, k2 * n + x)]
            T = np.array(T); nn = normals(V, T); T = T if ((V - np.tile(C, (m, 1))) * nn).sum() > 0 else T[:, ::-1]; s.parts.append((f"{g['kind']}{i}_band{len(s.parts)}", Sheet({"p": V, "w": np.tile(W, (m, 1))}, T), [(g.get("trim", tuple(np.array(g["colour"]) * .92)), g.get("rough", .85))], None))
    def hang(s, S, fit):
        """Below the chest, cloth falls almost straight down; fit 0 hangs loose, 1 follows the body."""
        p = S.A["p"]; m = (S.A["arm"][:, 0] < .35) & (p[:, 2] < s.zneck - .10); c = np.array([0, s.B["spine02"][0][1]]); q = p[:, :2] - c; a = np.arctan2(q[:, 0], -q[:, 1]); R = np.hypot(q[:, 0], q[:, 1]); na, dz = 48, .012; top = s.zneck - .10; nz = int(max(2, (top - p[m, 2].min()) / dz + 2)) if m.any() else 2; G = np.zeros((nz, na)); ia = ((a + math.pi) / (2 * math.pi) * na).astype(int) % na; iz = np.clip(((top - p[:, 2]) / dz).astype(int), 0, nz - 1)
        np.maximum.at(G, (iz[m], ia[m]), R[m])
        for _ in range(2): G = np.maximum(G, (np.roll(G, 1, 1) + np.roll(G, -1, 1)) / 2)
        for j in range(1, nz): G[j] = np.maximum(G[j], G[j - 1] - dz * (.02 + .5 * fit))
        for _ in range(4): G = (np.roll(G, 1, 1) + 2 * G + np.roll(G, -1, 1)) / 4
        fa = (a + math.pi) / (2 * math.pi) * na - .5; i0 = np.floor(fa).astype(int); w = fa - i0; fz = np.clip((top - p[:, 2]) / dz - .5, 0, nz - 1.001); j0 = np.floor(fz).astype(int); v = fz - j0; g = lambda j: G[j, i0 % na] * (1 - w) + G[j, (i0 + 1) % na] * w; want = g(j0) * (1 - v) + g(np.minimum(j0 + 1, nz - 1)) * v
        k = ss(s.zneck - .10 - p[:, 2], 0, .07) * (1 - ss(S.A["arm"][:, 0], .05, .35)); nr = np.where(want > R, R + (want - R) * k, R); S.A["p"][:, :2] = c + q * (nr / np.maximum(R, 1e-6))[:, None]
    # ---- hair: a shell over the scalp with its own hairline, thickness and texture
    def polar(s, p):
        c = np.array([0, s.ey + 0.095 * s.k * 1.0, s.ez + 0.02]); q = p - c; return np.arctan2(np.abs(q[:, 0]), -q[:, 1]), q, c
    def hairline(s, phi, h):
        """Height of the hairline above the eyes at each angle: 0 is the front, 90 degrees the ear, 180 the back."""
        line = h.get("line", {}); K = [(0, line.get("front", .054)), (34, line.get("temple", .050)), (58, line.get("side", .030)), (76, line.get("burn", -.016)), (86, line.get("ear", .0)), (108, line.get("behind", -.02)), (180, line.get("nape", -.075))]
        return np.interp(np.degrees(phi), [a for a, _ in K], [b for _, b in K])
    def shell(s, region, thick, colour, name, rough=0.55, split=1, bump=None, sm=6):
        S = Sheet({k: v.copy() for k, v in s.body.A.items()}, s.body.T); S.A["f"] = region(S.A["p"])[:, None]; S = S.cut(S.A["f"][:, 0] + 0.012); S = S.split(split); S.smooth("p", sm, .6); S.A["n"] = normals(S.A["p"], S.T); f = region(S.A["p"]); t = thick(S.A["p"]) * ss(f, -0.004, 0.034) + 0.0012
        if bump: t = t + bump(S.A["p"], t) * (.12 + .88 * ss(f, .004, .034))
        S.A["p"] = S.A["p"] + S.A["n"] * t[:, None]; S = S.cut(f); S.smooth("p", 1, .3).trim(60); S.A["n"] = normals(S.A["p"], S.T); s.parts.append((name, S.lip(0.004), [(colour, rough)], None)); return S
    def hair(s):
        h = s.who.get("hair")
        if not h: return
        ears = sum((lambda m: (m > .15 * m.max()).astype(int))(np.linalg.norm(shape(f"ears/{q}-ear-{t}"), axis=1)) for q in "lr" for t in ("wing-incr", "shape-round")) > 0; s.body.A["ear"] = ears[:, None].astype(float); col = h["colour"]; tex = h.get("texture", "smooth"); part = h.get("part") or 0.0
        def region(p):
            phi, q, c = s.polar(p); return np.minimum(p[:, 2] - s.ez - s.hairline(phi, h) * s.k * 0.98, .3)
        def thick(p):
            phi, q, c = s.polar(p); up = ss(q[:, 2], 0.02, 0.10); fr = ss(np.cos(phi), .1, .9); return (h.get("sides", .008) * (1 - up) + h.get("top", .02) * up + h.get("fringe", 0.0) * fr * up) * (1 - .55 * np.exp(-((p[:, 0] - part) / .006) ** 2) * up * bool(h.get("part") is not None))
        def bump(p, t):
            phi, q, c = s.polar(p); amp = h.get("rough", .003)
            if tex == "curly":
                sc = h.get("curl", 75); return amp * np.array([1 - 1.9 * noise.voronoi(Vector(v * sc))[0][0] for v in p])
            ang = np.arctan2(p[:, 0] - part, -(q[:, 1])) if tex == "back" else np.arctan2(q[:, 2] - .02, np.abs(q[:, 1]) + .02); lane = p[:, 0] * 260 if tex == "back" else q[:, 1] * 210 + 9 * np.sin(p[:, 0] * 30)
            return amp * (np.sin(lane) * .6 + .4 * np.sin(lane * 2.3 + 1.3)) + amp * .8 * np.array([noise.noise(Vector((v[0] * 40, v[1] * 40, v[2] * 40))) for v in p])
        keep = s.body.T; s.body.T = keep[~ears[keep].any(1)] if h.get("over_ears") is None else keep
        S = s.shell(region, thick, col, "hair", h.get("shine", .5), 2 if tex == "curly" else 1, bump); s.body.T = keep
        if h.get("length"): s.fall(h, col)
        if h.get("beard"):
            b = h["beard"]; mz = s.mouth[2]
            def low(p):
                phi, q, c = s.polar(p); top = np.interp(np.degrees(phi), [0, 22, 45, 78, 95], [mz + b.get("lip", .012), mz + .006, mz + .012, s.ez - .02, s.ez - .02]); low_ = np.interp(np.degrees(phi), [0, 30, 60, 90], [mz - b.get("down", .062), mz - b.get("down", .062) * .92, mz - b.get("down", .062) * .55, mz - .004]); f = np.minimum(top - p[:, 2], p[:, 2] - low_); lips = np.sqrt(((p[:, 0]) / .027) ** 2 + ((p[:, 2] - mz) / .0105) ** 2) - 1; return np.minimum(np.minimum(f, lips * .01), (math.radians(92) - phi) * .1)
            s.body.T = keep[~ears[keep].any(1)]; s.shell(low, lambda p: np.full(len(p), b.get("thick", .005)), b.get("colour", col), "beard", .6, 2, lambda p, t: .0012 * np.sin(p[:, 0] * 420 + 3 * np.sin(p[:, 2] * 160)), 3); s.body.T = keep
    def fall(s, h, col):
        """Long hair: a thick sheet from the crown round the back and sides, hanging clear of the neck and shoulders."""
        L = h["length"]; a0 = math.radians(h.get("open", 62)); nu, nv = 140, 48; V, w = [], []; c = np.array([0, s.ey + .095 * s.k, s.ez + .02]); bi = {n: i for i, n in enumerate(s.bones)}; bod = s.P[s.bi]; z0 = s.ez + .108 * s.k; sideL = z0 - (s.zneck + .035)
        for j in range(nv):
            v = j / (nv - 1); z = z0 - v * L; band = bod if False else bod[(np.abs(bod[:, 2] - z) < .012) & (np.abs(bod[:, 0]) < .19)]; qa = np.arctan2(band[:, 0], -(band[:, 1] - c[1])); qr = np.hypot(band[:, 0], band[:, 1] - c[1])
            for i in range(nu):
                a = a0 + (2 * math.pi - 2 * a0) * i / (nu - 1); aa = a if a < math.pi else a - 2 * math.pi; near = np.abs((qa - aa + math.pi) % (2 * math.pi) - math.pi) < .2; r = qr[near].max() if near.any() else .03
                r = min(r, .125) + .030 * float(ss(np.array(s.zneck + .03 - z), 0, .06)); V.append([a, z, max(r, .072 * s.k * float(ss(np.array(s.ez + .04 - z), 0, .04)))]); hk = float(ss(np.array(z), s.zneck - .02, s.zneck + .10)); w.append((hk, v))
        V = np.array(V); R = V[:, 2].reshape(nv, nu)
        for j in range(1, nv): R[j] = np.maximum(R[j], R[j - 1] - .0046)
        for _ in range(16): R[1:-1] = (R[:-2] + 2 * R[1:-1] + R[2:]) / 4; R[:, 1:-1] = (R[:, :-2] + 2 * R[:, 1:-1] + R[:, 2:]) / 4
        T = []; P = []; N = []; W = np.zeros((2 * nu * nv, len(s.bones))); puff = h.get("puff", .014)
        for side in (1, 0):
            for j in range(nv):
                for i in range(nu):
                    a, z = V[j * nu + i, :2]; v = j / (nv - 1); far = abs(math.pi - a); kl = float(ss(np.array(far), math.radians(38), math.radians(86))); z = z0 - (z0 - z) * (1 - kl + kl * min(1, sideL / L)); e = min(i, nu - 1 - i) / 8; body = min(1, e) ** .5; wave = h.get("wave", 0) * math.sin(v * 9 + a * 2.0) * v; ridge = .0012 * math.sin(a * 26) * (1 - v); taper = 1 - .5 * float(ss(np.array(v), .82, 1)); jj = min(nv - 1, max(0, int(round((z0 - z) / L * (nv - 1))))); r = R[jj, i] + .003 - .026 * (1 - float(ss(np.array(v), .02, .30))) + (puff * body * taper + ridge + wave if side else 0)
                    zz = z - .004 * math.sin(a * 7) * v * v; P.append([math.sin(a) * r, c[1] - math.cos(a) * r, zz]); hk = w[j * nu + i][0]; q = len(P) - 1; W[q, s.bones.index("head")] = hk; W[q, s.bones.index("neck01")] = (1 - hk) * .5; W[q, s.bones.index("spine01")] = (1 - hk) * .5
        o = nu * nv
        for j in range(nv - 1):
            for i in range(nu - 1): q = j * nu + i; T += [(q, q + nu, q + 1), (q + 1, q + nu, q + nu + 1), (o + q, o + q + 1, o + q + nu), (o + q + 1, o + q + nu + 1, o + q + nu)]
        for j in range(nv - 1):
            for i in (0, nu - 1): q = j * nu + i; T += [(q, o + q, q + nu), (o + q, o + q + nu, q + nu)]
        for j in (0, nv - 1):
            for i in range(nu - 1): q = j * nu + i; T += [(q, q + 1, o + q), (q + 1, o + q + 1, o + q)]
        s.parts.append(("hair_long", Sheet({"p": np.array(P), "w": W}, T), [(col, h.get("shine", .5))], None))
    def face_parts(s):
        w = s.who; skin = np.array(w["skin"], float); lipc = np.array(w.get("lips", skin * [0.86, .60, .58]), float)
        up, lo = np.linalg.norm(shape("mouth/mouth-upperlip-volume-incr"), axis=1), np.linalg.norm(shape("mouth/mouth-lowerlip-volume-incr"), axis=1); L = np.maximum(up / up.max(), lo / lo.max()); s.body.A["lipf"] = L[:, None]
        m = s.P[s.bi][L[s.bi] > .5]; s.mouth = np.array([0, m[:, 1].min(), (m[:, 2].min() + m[:, 2].max()) / 2]); covers = [s.cover(s.body, g) for g in (w.get("clothes") or []) if g["kind"] != "skirt"]; d = .030 - (np.max(covers, 0) if covers else np.full(len(s.P), -9.0)); S = s.body.cut(d); hd = (S.A["p"][:, 2] > s.zneck - .07) & (S.A["arm"][:, 0] < .5); T = S.T; fine = hd[T].all(1); s1 = Sheet(S.A, T[fine]).tidy().split(1); s2 = Sheet(S.A, T[~fine]).tidy()
        for nm, S in (("skin_head", s1), ("skin_body", s2)):
            if not len(S.T): continue
            p = S.A["p"]; S.A["n"] = normals(p, S.T); c = np.repeat(skin[None], len(p), 0); cx = np.abs(s.P[s.bi][s.body.A["lipf"][s.bi, 0] > .3][:, 0]).max(); lf = np.maximum(ss(S.A["lipf"][:, 0], .10, .34), .95 * np.exp(-((np.abs(p[:, 0]) - cx) / .0055) ** 2 - ((p[:, 2] - s.mouth[2]) / .0045) ** 2) * (p[:, 1] < s.mouth[1] + .035))[:, None]; c = c * (1 - lf * .85) + lipc * lf * .85; blush = np.array(w.get("blush", [.75, .28, .22]))
            for sx in (1, -1): q = np.exp(-(((p - [sx * .041 * s.k, s.mouth[1] + .014, s.ez - .038 * s.k]) / [.022, .03, .017]) ** 2).sum(1))[:, None] * w.get("rosy", .16); c = c * (1 - q) + blush * q
            q = np.exp(-(((p - [0, s.mouth[1] - .012, s.ez - .036 * s.k]) / [.013, .016, .011]) ** 2).sum(1))[:, None] * w.get("rosy", .16) * .7; c = c * (1 - q) + blush * q; deep = ((np.abs(p[:, 0]) < .036 * s.k) & (np.abs(p[:, 2] - s.mouth[2]) < .034) & (p[:, 1] > s.mouth[1] + .0085 + .30 * np.abs(p[:, 0]) ** 1.3) & (p[:, 1] < s.mouth[1] + .085))[:, None] * (np.einsum("ij,ij->i", S.A["n"], p - (s.mouth + [0, .035, 0])) < 0)[:, None]; c = np.where(deep, [.10, .018, .018], c); S.A["col"] = np.clip(c, 0, 1); s.parts.append((nm, S, [((1, 1, 1), w.get("skin_rough", .55))], "col"))
        b = w.get("brows", {}); bc = b.get("colour", (w.get("hair") or {}).get("colour", (.08, .05, .04))); th, arch, tilt, lift, ln = b.get("thick", .0055), b.get("arch", .004), b.get("tilt", .0), b.get("lift", .0), b.get("length", .021)
        def reg(p):
            x = np.abs(p[:, 0]); u = (x - s.ex - .002) / (ln * s.k); zc = s.ez + (.0205 + lift) * s.k + arch * (1 - np.where(u < .3, .35, 1.3) * (u - .3) ** 2) + tilt * u; f = th * s.k * (1 - .72 * ss(u, -.2, 1.0)) * (.55 + .45 * ss(u, -1, -.55)) * .56 - np.abs(p[:, 2] - zc); return np.minimum(np.minimum(f, (1 - np.abs(u)) * .012), (s.ey + .03 - p[:, 1]) * .2)
        near = (np.abs(s.P[:, 2] - s.ez - .025) < .035) & (s.P[:, 1] < s.ey + .035) & (s.head > .5); keep = s.body.T; s.body.T = keep[near[keep].all(1)]
        bc = tuple(np.array(bc) * .62 + skin * .38); S = s.body.split(3); S.A["n"] = normals(S.A["p"], S.T); f = reg(S.A["p"]); S = Sheet({**S.A, "p": S.A["p"] + S.A["n"] * (.0003 + .0011 * ss(f, 0, .0022))[:, None]}, S.T).cut(f); s.body.T = keep; s.brown = len(S.T); s.parts.append(("brows", S.lip(.0010), [(bc, .85)], None))
        for q, (c, r) in zip("LR", s.eyes): s.eye(q, c, r, w.get("eyes", (.20, .11, .06)))
        for g_, cc, r in (("helper-upper-teeth", (.80, .77, .70), .35), ("helper-tongue", (.72, .30, .30), .5)): s.parts.append((g_[7:], s.back(g_), [(cc, r)], None))
        if w.get("lashes"):
            for q in ("l-eyelashes-2", "r-eyelashes-2"): s.parts.append(("lash_" + q[0], s.sheet(s.tri("helper-" + q)).tidy(), [((.03, .02, .02), .7)], None))
    def back(s, g_): S = s.sheet(s.tri(g_)).tidy(); S.A["p"] = S.A["p"] + ([0, .012, -.012] if "tongue" in g_ else [0, .0065, .0035]); return S
    def eye(s, side, c, r, iris):
        R = r * 1.0; V, T, M = [], [], []; rings = [0, 11, 11.01, 24, 24.01, 40, 60, 85, 110, 140, 180]; n = 28
        for a in rings:
            a = math.radians(a)
            for i in range(n): b = 2 * math.pi * i / n; V.append(c + R * np.array([math.sin(a) * math.cos(b), -math.cos(a), math.sin(a) * math.sin(b)]))
        for j in range(len(rings) - 1):
            for i in range(n): p, q = j * n + i, j * n + (i + 1) % n; T += [(p, q, p + n), (q, q + n, p + n)]; M += [0 if j < 1 else 1 if j < 3 else 2] * 2
        W = np.zeros((len(V), len(s.bones))); W[:, s.bones.index("eye." + side)] = 1; s.parts.append(("eye" + side, Sheet({"p": np.array(V), "w": W}, T), [((.015, .012, .012), .15), (tuple(iris), .2), ((.93, .92, .90), .25)], M))
        g = H.ball("glint", H.mat("glint", (1, 1, 1), .3, emit=1.0), c + R * np.array([.20, -.985, .24]), R * .1, segs=10); P = np.array([list(v.co + g.location) for v in g.data.vertices]); T = [tuple(p.vertices[i] for i in t) for p in g.data.polygons for t in ([(0, 1, 2)] if len(p.vertices) == 3 else [(0, 1, 2), (0, 2, 3)])]; bpy.data.objects.remove(g); W = np.zeros((len(P), len(s.bones))); W[:, s.bones.index("eye." + side)] = 1; s.parts.append(("glint" + side, Sheet({"p": P, "w": W}, T), [((1, 1, 1), .3)], "glow"))
    def upper(s, g, sd):
        m = (s.P[:, 2] < s.zankle + .03) & ((s.P[:, 0] > 0) == (sd == "L")) & (s.arm < .5) & np.isin(np.arange(len(s.P)), s.bi); q = s.P[m]; y0, y1 = q[:, 1].max(), q[:, 1].min(); n, na = 26, 22; e = g.get("ease", .012) * .5 + .002; base = g.get("sole", .024) - .004; cap = s.zankle + min(.03, g.get("top", .01)); R = []
        for i in range(n):
            y = y0 + (y1 - y0) * i / (n - 1); b = q[np.abs(q[:, 1] - y) < .016]; lowb = b[b[:, 2] < s.zankle]; lowb = lowb if len(lowb) else b; R.append([(lowb[:, 0].min() + lowb[:, 0].max()) / 2, (lowb[:, 0].max() - lowb[:, 0].min()) / 2 + e, min(cap, b[:, 2].max() + e)])
        R = np.array(R); toe = np.arange(n) / (n - 1); R[:, 2] = np.maximum(R[:, 2], base + .030)
        for _ in range(4): R[1:-1] = (R[:-2] + 2 * R[1:-1] + R[2:]) / 4
        P, T = [], []
        for i in range(n + 4):
            u = (i - 2) / (n - 1); k = min(max(i - 2, 0), n - 1); y = y0 + (y1 - y0) * min(1, max(0, u)); cx, hw, h = R[k]; out = [2, 1][i] if i < 2 else [0] * n + [1, 2]; o = (2 - i) if i < 2 else max(0, i - 2 - (n - 1)); sh = [1, .82, .30][o]; y += [0, .007, .011][o] * (1 if i < 2 else -1)
            for j in range(na): a = math.pi * j / (na - 1); P.append([cx + hw * sh * np.sign(math.cos(a)) * abs(math.cos(a)) ** .62, y, base + (h - base) * [1, .9, .55][o] * math.sin(a) ** .72])
        for i in range(n + 3):
            for j in range(na - 1): a = i * na + j; T += [(a, a + 1, a + na), (a + 1, a + na + 1, a + na)]
        for i in (0, n + 3): T += [(i * na, i * na + j + 1, i * na + j) if i == 0 else (i * na, i * na + j, i * na + j + 1) for j in range(1, na - 1)]
        W = np.zeros((len(P), len(s.bones))); W[:, s.bones.index("foot." + sd)] = 1; s.parts.append(("upper" + sd, Sheet({"p": np.array(P), "w": W}, T), [(g["colour"], g.get("rough", .7))], None))
    def shaft(s, g, done):
        """A boot's leg: one smooth tube from inside the foot of the boot up to its open top, clear of the leg and any trousers in it."""
        cloud = [(s.P[s.bi], s.arm[s.bi])] + [(Q.A["p"], Q.A["arm"][:, 0]) for _, Q, _e in done if _["kind"] == "trousers"]; na = 36
        for sd in "LR":
            Z = np.linspace(s.zankle - .035, s.zankle + g["top"], 16); R = []; low = s.zankle + .03
            for z in Z:
                q = np.concatenate([p[(np.abs(p[:, 2] - max(z, low)) < .014) & ((p[:, 0] > 0) == (sd == "L")) & (a < .5)] for p, a in cloud]); R.append([(q[:, 0].min() + q[:, 0].max()) / 2, (q[:, 1].min() + q[:, 1].max()) / 2, np.ptp(q[:, 0]) / 2 + .009, np.ptp(q[:, 1]) / 2 + .009])
            R = np.array(R); R[:, 2:] = np.maximum(R[:, 2:], R[:, 2:].max(0) * .86)
            R[:, 2:] *= (.66 + .34 * ss(Z, s.zankle - .03, s.zankle + .05))[:, None]
            for _ in range(8): R[1:-1] = (R[:-2] + 2 * R[1:-1] + R[2:]) / 4
            P, W, T = [], [], []; f, l = s.bones.index("foot." + sd), s.bones.index("lowerleg02." + sd)
            rows = [(z, *R[i], 0) for i, z in enumerate(Z)] + [(Z[-1] + .004, *R[-1], .003), (Z[-1], *R[-1], .007), (Z[-1] - .04, *R[-1], .008)]
            for z, cx, cy, rx, ry, inn in rows:
                k = float(ss(np.array(z), s.zankle - .01, s.zankle + .06))
                for a in range(na): b = 2 * math.pi * a / na; P.append([cx + (rx - inn) * math.cos(b), cy + (ry - inn) * math.sin(b), z]); w = np.zeros(len(s.bones)); w[f], w[l] = 1 - k, k; W.append(w)
            for i in range(len(rows) - 1):
                for a in range(na): u, v = i * na + a, i * na + (a + 1) % na; T += [(u, v, u + na), (v, v + na, u + na)]
            s.parts.append(("shaft" + sd, Sheet({"p": np.array(P), "w": np.array(W)}, T), [(g["colour"], g.get("rough", .7))], None))
    def soles(s, g):
        for sd in "LR": s.upper(g, sd)
        for sd in "LR":
            m = (s.P[:, 2] < s.zankle) & ((s.P[:, 0] > 0) == (sd == "L")) & (s.arm < .5) & np.isin(np.arange(len(s.P)), s.bi); q = sorted(map(tuple, s.P[m][:, :2])); hull = []
            for pts in (q, q[::-1]):
                h = []
                for p in pts:
                    while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0: h.pop()
                    h.append(p)
                hull += h[:-1]
            h = np.array(hull); c = h.mean(0); h = c + (h - c) * 1.09; n = len(h); P = np.concatenate([np.c_[h, np.zeros(n)], np.c_[h * 1.0, np.full(n, g.get("sole", .024))], [[*c, 0], [*c, .024]]]); T = []
            for i in range(n): j = (i + 1) % n; T += [(i, j, n + i), (j, n + j, n + i), (j, i, 2 * n), (n + i, n + j, 2 * n + 1)]
            W = np.zeros((len(P), len(s.bones))); W[:, s.bones.index("foot." + sd)] = 1; s.parts.append(("sole" + sd, Sheet({"p": P, "w": W}, T), [(g.get("sole_colour", (.85, .84, .80)), .8)], None))
    def build(s, tag):
        s.face_parts(); s.hair()
        for i, (g, S, e) in enumerate(s.clothes()):
            Q = S.split(1) if g.get("panels") else S; Q.A["n"] = normals(Q.A["p"], Q.T); Q.smooth("n", 14, .6, False); Q.A["n"] = unit(Q.A["n"]); Q = Q.lip(min(.006, e * .5)); pieces = [(g["colour"], Q)]
            for col, fn in g.get("panels", []):
                nxt = []
                for c, Q in pieces:
                    if not len(Q.T): continue
                    f = np.array([fn(dict(x=v[0], y=v[1], z=v[2], arm=a, leg=l, onarm=o > .5)) for v, a, l, o in zip(Q.A["p"], Q.A["armS"][:, 0], Q.A["legS"][:, 0], Q.A["arm"][:, 0])], float); nxt += [(c, Q.cut(-f)), (col, Q.cut(f))]
                pieces = nxt
            pieces = [x for x in pieces if len(x[1].T)]; off = np.cumsum([0] + [len(x[1].A["p"]) for x in pieces]); P = np.concatenate([x[1].A["p"] for x in pieces]); W = np.concatenate([x[1].A["w"] for x in pieces]); T = np.concatenate([x[1].T + o for x, o in zip(pieces, off)]); M = np.concatenate([np.full(len(x[1].T), k) for k, x in enumerate(pieces)])
            _, first, inv = np.unique(np.round(P * 2e5).astype(np.int64), axis=0, return_index=True, return_inverse=True); T = inv.reshape(-1)[T]; ok = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])
            s.parts.append((f"{g['kind']}{i}", Sheet({"p": P[first], "w": W[first]}, T[ok]), [(x[0], g.get("rough", .85)) for x in pieces], M[ok].tolist()))
        arm = bpy.data.armatures.new(tag); rig = bpy.data.objects.new(tag, arm); bpy.context.scene.collection.objects.link(rig); bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = rig; rig.select_set(True); bpy.ops.object.mode_set(mode="EDIT")
        for n in s.bones:
            b = arm.edit_bones.new(n); h, t, r, _ = s.B[n]; b.head, b.tail = Vector(h), Vector(t if np.linalg.norm(t - h) > .004 else h + [0, 0, .02]); b.roll = r
            if s.par[n]: b.parent = arm.edit_bones[s.par[n]]
        bpy.ops.object.mode_set(mode="OBJECT"); objs = []
        for name, S, mats, extra in s.parts:
            me = bpy.data.meshes.new(f"{tag}_{name}"); me.from_pydata(S.A["p"].tolist(), [], S.T.tolist()); me.update(); o = bpy.data.objects.new(f"{tag}_{name}", me); bpy.context.scene.collection.objects.link(o); objs.append(o)
            for i, (c, r) in enumerate(mats): me.materials.append(H.mat(f"{tag}_{name}_{i}", c, r, emit=1.0 if extra == "glow" else 0))
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
            if isinstance(extra, list): me.polygons.foreach_set("material_index", extra)
            if extra == "col":
                ca = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT"); ca.data.foreach_set("color", np.c_[S.A["col"], np.ones(len(S.A["col"]))].astype(np.float32).ravel()); m = me.materials[0]; nt = m.node_tree; v = nt.nodes.new("ShaderNodeVertexColor"); v.layer_name = "Col"; nt.links.new(v.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
            W = S.A["w"]; use = np.nonzero(W.max(0) > .01)[0]
            for b in use:
                vg = o.vertex_groups.new(name=s.bones[b])
                for i in np.nonzero(W[:, b] > .01)[0]: vg.add([int(i)], float(W[i, b]), "REPLACE")
            ks = [k for k in S.A if k.startswith("k_") and np.abs(S.A[k]).max() > 2e-4] if not name.startswith(("top", "trousers", "skirt", "shoes", "gloves", "skin_body", "hair", "bib")) else []
            if ks:
                o.shape_key_add(name="Basis")
                for k in ks: kb = o.shape_key_add(name=k[2:]); kb.data.foreach_set("co", (S.A["p"] + S.A[k]).astype(np.float32).ravel()); kb.value = 0
            o.parent = rig; md = o.modifiers.new("rig", "ARMATURE"); md.object = rig
        return rig, objs

def design_facts(who):
    """The person in a few plain facts, kept so that a later video never gets the same one."""
    c = lambda v: [round(float(x), 3) for x in v]; h = who.get("hair") or {}; top = next(g for g in who["clothes"] if g["kind"] == "top"); low = next(g for g in who["clothes"] if g["kind"] in ("trousers", "skirt"))
    return dict(gender=round(float(who["gender"]), 2), age=int(who["age"]), height=round(float(who["height"]), 2), weight=round(float(who.get("weight", .5)), 2), skin=c(who["skin"]), hair=dict(colour=c(h.get("colour", (0, 0, 0))), texture=str(h.get("texture", "smooth")), length=round(float(h.get("length", 0)), 2), beard=bool(h.get("beard"))), top=dict(colour=c(top["colour"]), sleeve=round(float(top.get("sleeve", 1)), 2)), low=dict(kind=low["kind"], colour=c(low["colour"])))
def _look(d, up):
    """A turn whose y runs along d and z as near to `up` as it can."""
    y = Vector(d).normalized(); x = y.cross(Vector(up)); x = x.normalized() if x.length > 1e-5 else y.orthogonal().normalized(); return Matrix((x, y, x.cross(y))).transposed()
WAYS = dict(forward=(0, -1, 0), back=(0, 1, 0), up=(0, 0, 1), down=(0, 0, -1))
class Actor:
    """The person made for this video. `who` is their design. Own space: x is their left (+) and right (-), -y in front of them, z up from the floor.
    After it is made, read person.mouth, person.eyes, person.chest, person.belly, person.restR, person.restL and person.reach: every body is a different size."""
    def __init__(self, who, loc=(0, 0, 0), rz=0.0):
        missing = [k for k in ("skin", "hair", "clothes", "height", "age", "gender") if k not in who]
        if missing: raise KeyError(f"the person's design has no {', '.join(missing)}")
        kinds = {g["kind"] for g in who["clothes"]}
        if "top" not in kinds or not kinds & {"trousers", "skirt"} or "shoes" not in kinds: raise ValueError("the person needs a top, trousers or a skirt, and shoes")
        self.facts = design_facts(who)
        if H.CUR and H.CUR["actors"]: raise ValueError("one person in a scene at most")
        self.tag = f"person{len(H.CUR['actors']) if H.CUR else 0}"; self.L = L = Look(who); self.rig, self.objs = L.build(self.tag); rig = self.rig; rig.rotation_mode = "XYZ"; rig.location = loc; rig.rotation_euler = (0, 0, rz); bpy.context.view_layer.update(); self.M = rig.matrix_world.copy(); bpy.context.scene.render.fps = H.FPS
        for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"
        self.rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}; self.par = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}; h = lambda n: Vector(L.B[n][0])
        self.mouth, self.eyes = Vector(L.mouth), Vector((0, L.ey - .012, L.ez)); self.sh = {q: h("upperarm01." + q) for q in "RL"}; self.la = (h("lowerarm01.R") - h("upperarm01.R")).length; self.lb = (h("wrist.R") - h("lowerarm01.R")).length; self.hl = .085 * L.k; self.reach = self.la + self.lb + self.hl
        B = L.P[L.bi]; front = lambda z: float(B[(np.abs(B[:, 2] - z) < .02) & (np.abs(B[:, 0]) < .05), 1].min()); self.chest = Vector((0, front(L.zneck - .16), L.zneck - .16)); self.belly = Vector((0, front(L.zhip + .13), L.zhip + .13)); self.kneez = L.zknee; self.hipz = L.zhip
        for q, sx in (("R", -1), ("L", 1)): setattr(self, "rest" + q, tuple(self.sh[q] + Vector((sx * .07, -.05, -(self.reach - .03)))))
        self.foot = {q: h("foot." + q) for q in "RL"}; self.samples = []; self.held = set(); self.fn = None; self.n = 0
        if H.CUR: H.CUR["actors"].append(self)
    def place(self, p): return self.M @ Vector(p)
    def attach(self, o, bone):
        """Fix something you made to a bone: "head" (glasses, a hat, a bun), "spine01" (chest), "spine03" (belly), "wrist.R" or "wrist.L" (a watch, a held thing)."""
        if bone.startswith("wrist"): self.held.add(o.name)
        bpy.context.view_layer.update(); w = o.matrix_world.copy(); o.parent = self.rig; o.parent_type = "BONE"; o.parent_bone = bone; bpy.context.view_layer.update(); o.matrix_world = w
    def _pose(self, d, t):
        self.short = {}; """World places of every joint for one moment. Arms and legs are solved, so hands land where they are told and elbows stay down."""
        br = math.sin(t * 2.2); sway = .010 * math.sin(t * 1.3 + 1); turn = {}; W = {}; hip = Vector(d.get("hip", (0, 0, 0))); lean, twist = d.get("spine", (0, 0)); nod, look = d.get("head", (0, 0)); shr = d.get("shrug", 0.0)
        for b, k in (("spine05", .12), ("spine04", .2), ("spine03", .25), ("spine02", .25), ("spine01", .18)): turn[b] = (lean * k + .004 * br, sway * k, twist * k)
        turn["neck01"] = (nod * .25, 0, look * .25); turn["neck02"] = (nod * .15, 0, look * .15); turn["head"] = (nod * .6 + .006 * br, d.get("tilt", 0) + sway * .4, look * .6); turn["clavicle.R"] = (0, shr, 0); turn["clavicle.L"] = (0, -shr, 0); gz = d.get("gaze", (0, 0))
        for q in "RL": turn["eye." + q] = (-gz[1], 0, gz[0])
        own = {}
        for n in self.order():
            p = self.par[n]; base = (W[p] @ self.rest[p].inverted() @ self.rest[n]) if p else Matrix.Translation(hip) @ self.rest[n]
            if n in turn:
                rx, ry, rz = turn[n]; R = self.rest[n].to_3x3(); delta = W[p].to_3x3() @ self.rest[p].to_3x3().inverted() if p else Matrix.Identity(3); m = delta @ Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(ry, 3, "Y") @ Matrix.Rotation(rx, 3, "X") @ R; base = Matrix.Translation(base.translation) @ m.to_4x4()
            W[n] = base
            for q, sx in (("R", -1), ("L", 1)):
                if n == "upperarm01." + q: self._arm(W, q, sx, d, own)
                if n == "upperleg01." + q: self._leg(W, q, sx, d, own)
            if n in own: W[n] = own[n]
        return W
    def order(self):
        if not hasattr(self, "_ord"): self._ord = [b.name for b in self.rig.data.bones]
        return self._ord
    def _seg(self, W, own, names, a, dirn, hint):
        """Lay a run of bones from place a along dirn, turning them as little as needed, with `hint` steadying the roll."""
        n0 = names[0]; r0 = self.rest[n0]; d0 = (self.rest[names[-1]] @ Vector((0, self.rig.data.bones[names[-1]].length, 0)) - r0.translation).normalized(); q = d0.rotation_difference(Vector(dirn).normalized()).to_matrix(); A = Matrix.Translation(a) @ q.to_4x4() @ Matrix.Translation(-r0.translation)
        for n in names: own[n] = A @ self.rest[n]
        return A
    def _two(self, a, b, l1, l2, pole):
        v = b - a; D = max(1e-4, min(v.length, (l1 + l2) * .999)); v = v.normalized(); x = (l1 * l1 - l2 * l2 + D * D) / (2 * D); h = math.sqrt(max(0, l1 * l1 - x * x)); p = pole - v * pole.dot(v); p = p.normalized() if p.length > 1e-5 else v.orthogonal(); return a + v * x + p * h, a + v * D
    def _arm(self, W, q, sx, d, own):
        S = W["upperarm01." + q].translation; palm = Vector(d.get("hand" + q) or getattr(self, "rest" + q)); way = d.get("palm" + q); inn = Vector((-sx, 0, 0)); vec = lambda k: inn if k == "in" else -inn if k == "out" else Vector(WAYS[k]) if isinstance(k, str) else Vector(k)
        w0 = palm + (S - palm).normalized() * self.hl; f, face = (vec(way[0]).normalized(), vec(way[1])) if way else (None, inn)
        for _ in range(3):
            wrist = palm - f * self.hl if f else w0; pole = Vector(d.get("elbow" + q, (sx * .45, .55, -1))); E, Wr = self._two(S, wrist, self.la, self.lb, pole); self.short[q] = (wrist - Wr).length
            if f:
                fore = (Wr - E).normalized()
                if not getattr(self, "soft", False) or f.angle(fore, 0) < 1.2: break
                f = Matrix.Rotation(1.15, 3, fore.rotation_difference(f).to_axis_angle()[0]) @ fore; continue      # a hand told to bend past what a wrist can do turns only as far as one can
            w0 = palm - ((Wr - E).normalized() * .8 + (palm - Wr).normalized() * .2).normalized() * self.hl
        fd = f or (palm - Wr).normalized(); self._seg(W, own, ["upperarm01." + q, "upperarm02." + q], S, E - S, None); self._seg(W, own, ["lowerarm01." + q, "lowerarm02." + q], E, Wr - E, None); r = self.rest["wrist." + q]
        k = [self.rest[f"finger{i}-1.{q}"].translation for i in (2, 5)]; k2, k5 = k; mid = (k[0] + k[1]) / 2; fr = (mid - r.translation).normalized(); across = (k[0] - k[1]).normalized(); pn = fr.cross(across) * (1 if q == "L" else -1)
        A0 = Matrix((fr, pn, fr.cross(pn))).transposed(); fd = fd.normalized(); pf = (face - fd * face.dot(fd)); pf = pf.normalized() if pf.length > 1e-4 else fd.orthogonal(); A1 = Matrix((fd, pf, fd.cross(pf))).transposed(); T = Matrix.Translation(Wr) @ (A1 @ A0.inverted()).to_4x4() @ Matrix.Translation(-r.translation); own["wrist." + q] = T @ r
        tw = own["lowerarm02." + q].to_3x3(); ax = (Wr - E).normalized(); a = tw @ Vector((1, 0, 0)); want = (T.to_3x3() @ self.rest["lowerarm02." + q].to_3x3()) @ Vector((1, 0, 0)); a, b = a - ax * a.dot(ax), want - ax * want.dot(ax)
        if a.length > 1e-4 and b.length > 1e-4:
            ang = math.atan2(ax.dot(a.cross(b)), a.dot(b)); ang = max(-1.9, min(1.9, ang)); o = own["lowerarm02." + q]; own["lowerarm02." + q] = Matrix.Translation(o.translation) @ (Matrix.Rotation(ang * .6, 3, ax) @ o.to_3x3()).to_4x4()
        g = d.get("grip" + q, .22); g_ = g; g = g * float(ss(np.array(g), .05, .26)); pt = d.get("point" + q, 0); P = T.to_3x3() @ pn; F = T.to_3x3() @ fr; axis = F.cross(P).normalized()
        for i in (1, 2, 3, 4, 5):
            c = g * (1 - pt) if i == 2 else max(g, pt * .85) if i > 2 else g * .55 + pt * .3; prev, pr = own["wrist." + q], r
            if i == 1 and g_ < .3:
                b0 = prev @ pr.inverted() @ self.rest[f"finger1-1.{q}"]; tip = prev @ pr.inverted() @ (self.rest[f"finger1-3.{q}"] @ Vector((0, self.rig.data.bones[f"finger1-3.{q}"].length, 0))); v = tip - b0.translation; low = (tip - (T @ mid)).dot(P) - .006; k = 1 - float(ss(np.array(g_), .14, .3)); L_ = (v - F * v.dot(F)).length; lift = max(-1.2, min(1.2, math.asin(max(-1, min(1, v.dot(P) / max(L_, 1e-6)))) - math.asin(max(-1, min(1, (v.dot(P) - low) / max(L_, 1e-6)))))) * k; best = None
                for sg in (1, -1):
                    R = Matrix.Translation(b0.translation) @ Matrix.Rotation(sg * lift, 4, F) @ Matrix.Translation(-b0.translation); h_ = abs(((R @ tip) - (T @ mid)).dot(P) - .006)
                    if best is None or h_ < best[0]: best = (h_, R)
                prev = best[1] @ prev
            shut = max(float(ss(np.array(g_), .5, .8)), float(ss(np.array(float(pt)), .3, .9))) if i == 1 else float(ss(np.array(float(pt)), .3, .9)) if i == 2 else 0
            for j in (1, 2, 3):
                n = f"finger{i}-{j}.{q}"; m = prev @ pr.inverted() @ self.rest[n]
                if shut > 0:                                           # in a fist or a pointing hand the thumb folds over the fingers; it never hangs out sideways. A pointing finger runs straight on from the hand
                    U = (T.to_3x3() @ (k5 - k2)).normalized(); v = (m.to_3x3() @ Vector((0, 1, 0))).normalized(); to = (F * (.86, .62, .30)[j - 1] + P * (.42, .42, .16)[j - 1] + U * (.12, .66, .94)[j - 1]).normalized() if i == 1 else (F + P * .05 * j).normalized(); turn = v.rotation_difference(to); ax_, an_ = turn.to_axis_angle()
                    own[n] = Matrix.Translation(m.translation) @ (Matrix.Rotation(an_ * shut, 3, ax_) @ m.to_3x3()).to_4x4() if an_ > 1e-5 else m; prev, pr = own[n], self.rest[n]; continue
                if j == 1 and i > 1:
                    v = (m.to_3x3() @ Vector((0, 1, 0))).normalized(); w = v - P * v.dot(P); m = Matrix.Translation(m.translation) @ (Matrix.Rotation(-math.atan2(P.dot(F.cross(w)), F.dot(w)) * (1 - d.get("spread" + q, .30)), 3, P) @ m.to_3x3()).to_4x4()
                ang = c * (1.35 if j < 3 else 1.0) * (.55 if i == 1 else 1); own[n] = Matrix.Translation(m.translation) @ (Matrix.Rotation(ang * j if False else ang, 3, axis if j == 1 else (Matrix.Rotation(0, 3, axis) @ axis)) @ m.to_3x3()).to_4x4(); prev, pr = own[n], self.rest[n]
    def _leg(self, W, q, sx, d, own):
        a = W["upperleg01." + q].translation; ft = Vector(d.get("foot" + q) or (self.foot[q].x, self.foot[q].y, 0)); ank = Vector((ft.x, ft.y, ft.z + self.foot[q].z)); r = self.rest; l1 = (r["lowerleg01." + q].translation - r["upperleg01." + q].translation).length; l2 = (r["foot." + q].translation - r["lowerleg01." + q].translation).length
        K, An = self._two(a, ank, l1, l2, Vector((sx * .12, -1, 0))); self._seg(W, own, ["upperleg01." + q, "upperleg02." + q], a, K - a, None); self._seg(W, own, ["lowerleg01." + q, "lowerleg02." + q], K, An - K, None); own["foot." + q] = Matrix.Translation(An) @ r["foot." + q].to_3x3().to_4x4()
    def act(self, dur, fn, step=2):
        self.want = fn; self.dur = dur; self.soft = False; self.fix = {"R": [], "L": []}; self.bow = {"R": [], "L": []}; self.sit = {"R": [], "L": []}; self.lean = []; self._act(dur, fn, step)
    def _fixed(self, t):
        d = dict(self.want(t) or {})
        if self.lean: a, b = d.get("spine", (0, 0)); d["spine"] = (a + float(np.interp(t, [x for x, _ in self.lean], [x for _, x in self.lean])), b)
        for q in "RL":
            if self.sit[q]: z = np.interp(t, [a for a, _ in self.sit[q]], [b for _, b in self.sit[q]]); h = d.get("hand" + q) or getattr(self, "rest" + q); d["hand" + q] = (h[0], h[1], h[2] - float(z))
            if self.bow[q]:
                k, way = max(((max(0, 1 - abs(t - a) / .6), w) for a, w in self.bow[q]), key=lambda x: x[0])
                if k > 0: sx = -1 if q == "R" else 1; d["elbow" + q] = tuple(Vector(d.get("elbow" + q, (sx * .45, .55, -1))).normalized().lerp(Vector((sx * way[0], way[1], way[2])).normalized(), float(ss(np.array(k), 0, .6))))
            if not self.fix[q]: continue
            o = Vector((0, 0, 0)); tot = 0
            for a, v in self.fix[q]:
                w = max(0, 1 - abs(t - a) / .45)
                if w > 0 and v.length > o.length * .999: o = o.lerp(v, 1) if tot == 0 else (o * tot + v * w) / (tot + w)
                tot += w
            k = min(1, sum(max(0, 1 - abs(t - a) / .45) for a, _ in self.fix[q])); d["hand" + q] = tuple(Vector(d.get("hand" + q) or getattr(self, "rest" + q)) + o * float(ss(np.array(k), 0, .55)))
        return d
    def _act(self, dur, fn, step=2):
        self.samples = []; self.rig.animation_data_clear(); [o.data.shape_keys.animation_data_clear() for o in self.objs if o.data.shape_keys]
        self.fn = fn; n = int(math.ceil(dur * H.FPS)) + 1; pbs = self.rig.pose.bones; last = {}; self.frames = {}; self.gapS = {}; keyed = [o for o in self.objs if o.data.shape_keys]; bl = self.blinks if hasattr(self, "blinks") else [.9 + 2.7 * i + .5 * math.sin(i * 7) for i in range(int(dur / 2.7) + 1)]
        for f in list(range(0, n, step)) + [n]:
            t = f / H.FPS; d = fn(t) or {}; W = self._pose(d, t); self.frames[f] = W; self.gapS[f] = max(self.short.values())
            for nm, m in W.items():
                p = self.par[nm]; base = (W[p] @ self.rest[p].inverted() @ self.rest[nm]) if p else self.rest[nm]; q = (base.inverted() @ m).to_quaternion()
                if nm in last and last[nm].dot(q) < 0: q.negate()
                if p and nm in last and f not in (0, n) and (last[nm] - q).magnitude < 1e-6: continue
                last[nm] = q.copy(); pb = pbs[nm]; pb.rotation_quaternion = q; pb.keyframe_insert("rotation_quaternion", frame=f)
                if not p: pb.location = (self.rest[nm].inverted() @ m).translation; pb.keyframe_insert("location", frame=f)
            sm, br = d.get("smile", 0), d.get("brow", 0); br = br / .012 if 0 < abs(br) < .05 else br; jaw = min(1, d.get("jaw", 0)); v = dict(smile=max(0, sm), sad=max(0, -sm), open=jaw * .8, oh=d.get("oh", 0), browup=max(0, br), frown=max(0, -br), worry=d.get("worry", 0), wide=d.get("wide", max(0, br) * .5), blink=max([d.get("lids", 0)] + [max(0, 1 - abs(t - b) / .085) for b in bl]))
            for o in keyed:
                for k in o.data.shape_keys.key_blocks:
                    if k.name in v: k.value = float(v[k.name]); k.keyframe_insert("value", frame=f)
            self.samples.append((t, tuple(d.get("handR") or self.restR), tuple(d.get("handL") or self.restL), jaw, sm, br))
        self.n = n
    def blink(self, times): self.blinks = list(times)
    def hand(self, side, t): return self.M @ Vector((self.fn(t) or {}).get("hand" + side) or getattr(self, "rest" + side))
    def bake(self): pass
    def skin_at(self, f, pick):
        """Where the chosen body points are at frame f (they follow the joints)."""
        W = self.frames[f]; P = np.c_[self.L.P[pick], np.ones(len(pick))]; w = self.L.W[pick]; out = np.zeros((len(pick), 3))
        for i in np.nonzero(w.max(0) > .01)[0]:
            n = self.L.bones[i]; A = np.array(self.M @ W[n] @ self.rest[n].inverted()); out += w[:, i:i + 1] * (P @ A.T)[:, :3]
        return out
    def check(self, sid):
        S = self.samples
        if not S: H.warn(f"scene {sid}: the person never acts (no act() call), so they stand frozen"); return
        dur = S[-1][0]
        if dur >= 1.5 and max(s[3] for s in S) < .1 and max(abs(s[4]) for s in S) < .2 and max(s[5] for s in S) - min(s[5] for s in S) < .3: H.warn(f"scene {sid}: the person's face never moves in {dur:.1f} s (no jaw, smile or brow). Give the face a reaction to what the line says")
        self.stretch(); moved = 0
        for _ in range(3):
            bad = self.touch(sid)
            if not any(b[0] > .0035 for b in bad.values()): break
            for (q, o), hits in self.hits.items():
                for t, v in hits: self.fix["R" if q == "right" else "L"].append((t, self.M.to_3x3().inverted() @ v)); moved = max(moved, v.length)
            self._act(self.dur, self._fixed)
        else: bad = self.touch(sid)
        
        if self.settle():
            self._act(self.dur, self._fixed); self.stretch(); bad = self.touch(sid)
            if any(b[0] > .0035 for b in bad.values()):
                for (q, o), hits in self.hits.items():
                    for t, v in hits: self.fix["R" if q == "right" else "L"].append((t, self.M.to_3x3().inverted() @ v))
                self._act(self.dur, self._fixed); bad = self.touch(sid)
        arms = self.arms()
        if arms:
            self.clear(arms); self._act(self.dur, self._fixed); bad = self.touch(sid); arms = self.arms()
            if any(k[1] == "wrist" for k in arms): self.soft = True; self._act(self.dur, self._fixed); bad = self.touch(sid); arms = self.arms()
        fault = lambda k, v: v[0] > 95 if k[1] == "wrist" else k[1] not in ("finger", "sunk", "clear"); rows = sorted(arms.items(), key=lambda x: -x[1][0])
        for (q, part, o), (deep, t) in [x for x in rows if fault(*x)] + [x for x in rows if not fault(*x)][:6]:      # every fault is told; only the warnings are cut to six
            if part == "wrist": (H.error if deep > 95 else H.warn)(f"scene {sid}, {t:.1f} s (scene time): the {q} wrist is bent {deep:.0f} degrees, which looks broken. Turn the palm or the fingers more in line with the forearm")
            elif part == "sunk": H.warn(f"scene {sid}, {t:.1f} s (scene time): the {q} forearm lies partly inside '{o}'. Raise it until it rests on top")
            elif part == "clear": H.warn(f"scene {sid}, {t:.1f} s (scene time): the {q} arm goes through the see-through '{o}'. Move the arm if that is glass or another hard thing; water, light or haze is fine")
            elif part == "finger": H.warn(f"scene {sid}, {t:.1f} s (scene time): a finger of the {q} hand goes through '{o}'. Keep the fingertips on its surface, or attach the thing to the wrist if it is held")
            else: H.error(f"scene {sid}, {t:.1f} s (scene time): the {q} {part} goes through '{o}'. Only the hands may rest on it: raise the arm, move the person back or higher, or turn the elbow out with elbow{q[0].upper()}")
        far = max(self.gapS.values())
        if far > .025: t = max(self.gapS, key=self.gapS.get) / H.FPS; H.warn(f"scene {sid}, {t:.1f} s (scene time): a hand is told to go {far * 100:.0f} cm farther than the arm and a lean can reach, so it stops short. Bring the thing or the person closer")
        if moved > .05: H.warn(f"scene {sid}: a hand was told to go {moved * 100:.0f} cm inside something; the tool moved it out. Check it still does what the line says")
        for (q, o), (deep, t) in sorted(bad.items(), key=lambda x: -x[1][0])[:6]:
            if deep > .009: (H.error if deep > .018 else H.warn)(f"scene {sid}, {t:.1f} s (scene time): the {q} hand goes {deep * 100:.1f} cm inside '{o}' and the tool could not move it clear. Give the hand another place, or attach the thing to the wrist if it is held")
        for f_ in (self.worn, self.feet, self.jumps):
            try: f_(sid)
            except Exception as e: H.warn(f"scene {sid}: the {f_.__name__} check could not run ({e})")
    def places(self):
        """Where the hands, the head and the feet are, in room places, at every posed frame: [(time, {part: place})]."""
        out = []
        for f in sorted(self.frames):
            W = self.frames[f]; out.append((f / H.FPS, {n: self.M @ W[b].translation for n, b in (("right hand", "finger3-1.R"), ("left hand", "finger3-1.L"), ("head", "head"), ("chest", "spine01"), ("right foot", "foot.R"), ("left foot", "foot.L"))}))
        return out
    def jumps(self, sid):
        """A hand that is thrown into its place in a blink looks like a puppet."""
        P = self.places(); worst = {}; n = max(1, sum(1 for t, _ in P if t < .3))      # frames in 0.3 s
        for i in range(n, len(P)):
            for q in ("right hand", "left hand"):
                d = (P[i][1][q] - P[i - n][1][q]).length; whole = (P[min(len(P) - 1, i + n)][1][q] - P[max(0, i - 2 * n)][1][q]).length      # nearly all of a long move done in 0.3 s: from rest to rest in a blink
                if d > max(.28, worst.get(q, (0, 0))[0]) and d > .85 * whole: worst[q] = (d, P[i - n][0])
        for q, (d, t) in worst.items(): H.warn(f"scene {sid}, {t:.1f} s (scene time): the {q} is thrown {d * 100:.0f} cm in 0.3 s, like a puppet. Give a reach that long 0.6 to 0.9 s, start it before the word it belongs to, and let the shoulders and the head go with it (a real throw or catch may stay)")
    def worn(self, sid):
        """No garment may come through the one worn over it, in any pose. Measured on the posed cloth."""
        dg = bpy.context.evaluated_depsgraph_get(); sc = bpy.context.scene; mine = lambda k: next((o for o in self.objs if o.name[len(self.tag) + 1:].rstrip("0123456789") == k), None); top, low = mine("top"), mine("trousers") or mine("skirt"); g = next(x for x in self.L.who["clothes"] if x["kind"] == "top"); worst = (0, 0)
        if not top or not low or g.get("open"): return
        fs = [f for f in sorted(self.frames) if f % 6 == 0]; fs = fs[::max(1, len(fs) // 16)]; T = [tuple(p.vertices) for p in top.data.polygons]; cnt = {}
        for t in T:
            for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): k = tuple(sorted(e)); cnt[k] = cnt.get(k, 0) + 1
        rim = {v for k, c in cnt.items() if c == 1 for v in k}
        for f in fs:
            sc.frame_set(f); pts = lambda o: [o.matrix_world @ v.co for v in o.evaluated_get(dg).data.vertices]; bv = BVHTree.FromPolygons(pts(top), T); bad = 0; under = 0
            for v in pts(low):
                h = bv.find_nearest(v, .05)
                if h[0] is None or any(i in rim for i in T[h[2]]): continue
                under += 1; self.covered = max(under, getattr(self, "covered", 0)); bad += (v - h[0]).dot(h[1]) > .0005
            if under and bad / under > worst[0]: worst = (bad / under, f / H.FPS)
        self.through = worst[0]
        if worst[0] > .008: H.warn(f"scene {sid}, {worst[1]:.1f} s (scene time): the trousers or skirt come through the top in this pose ({worst[0] * 100:.1f}% of what it covers). Make the top looser (a larger ease or drape), the lower garment closer, or bend the body less")
    def feet(self, sid):
        """A foot that stands on something stands on it with all of its sole, not over its edge. self.stood keeps what was measured: which foot, when, how much of its sole is held, and by what."""
        self.stood = []; mine = [(o, o.hide_viewport) for o in self.objs if o.type == "MESH"]
        for o, _ in mine: o.hide_viewport = True                 # a sole and its floor share one height: which of them a ray meets first is chance, so the person is left out of it
        try: self._feet(sid)
        finally:
            for o, was in mine: o.hide_viewport = was
            bpy.context.view_layer.update()
    def _feet(self, sid):
        bpy.context.view_layer.update(); sc = bpy.context.scene; dg = bpy.context.evaluated_depsgraph_get(); bad = {}; last = {}
        for f in [f for f in sorted(self.frames) if f % 12 == 0]:
            sc.frame_set(f)
            for q, name in (("R", "right"), ("L", "left")):
                o = next((o for o in self.objs if o.name.startswith(f"{self.tag}_sole{q}")), None)
                if not o: continue
                M = self.M @ self.frames[f]["foot." + q] @ self.rest["foot." + q].inverted(); P = np.array([M @ v.co for v in o.data.vertices]); low = P[:, 2].min(); B = P[P[:, 2] < low + .02]; c = B[:, :2].mean(0); key = tuple(np.round(c, 2)) + (round(low, 2),); moving = q in last and last[q] != key; last[q] = key
                if moving: continue                                 # a step on the way is no stand
                hits = []
                for x, y in [tuple(c)] + [tuple(c + (p - c) * .82) for p in B[::max(1, len(B) // 24), :2]]:
                    p = Vector((x, y, low + .06)); z = None
                    for _ in range(12):
                        h = sc.ray_cast(dg, p, Vector((0, 0, -1)), distance=2.0)
                        if not h[0]: break
                        if h[1].z > low + .035: p = h[1] - Vector((0, 0, .0005)); continue
                        z = (h[1].z, h[4].name); break
                    hits.append(z)
                on = [h for h in hits if h and h[0] > low - .025]
                if not on: continue                                 # a lifted foot, or a floor that is not built
                part = len(on) / len(hits); self.stood.append((name, f, round(part, 2), on[0][1]))
                if part < .88 and part < bad.get(name, (1,))[0]: bad[name] = (part, f / H.FPS, max({h[1] for h in on}, key=lambda n: sum(h[1] == n for h in on)))
        for q, (part, t, o) in bad.items(): H.warn(f"scene {sid}, {t:.1f} s (scene time): the {q} foot stands half off '{o}' (only {part * 100:.0f}% of the sole is on it). Make '{o}' bigger, or set foot{q[0].upper()} so that the whole foot is on it")
    def stretch(self):
        """When a hand cannot reach, the back leans to help, as it does in life."""
        for _ in range(4):
            if max(self.gapS.values()) < .008: return
            old = lambda t: float(np.interp(t, [x for x, _ in self.lean], [x for _, x in self.lean])) if self.lean else 0.0
            new = [(f / H.FPS, min(.42, old(f / H.FPS) + g * 1.6)) for f, g in sorted(self.gapS.items())]; v = np.array([b for _, b in new]); w = np.array([v[max(0, i - 9):i + 10].max() for i in range(len(v))]); w = np.array([w[max(0, i - 5):i + 6].mean() for i in range(len(w))]); self.lean = [(a, float(b)) for (a, _), b in zip(new, w)]; self._act(self.dur, self._fixed)
    def settle(self):
        """A flat hand told to rest on something comes down until it really touches it."""
        sc = bpy.context.scene; dg = bpy.context.evaluated_depsgraph_get(); any_ = False; mine = {o.name for a in H.CUR["actors"] for o in a.objs}
        for q, sx in (("R", -1), ("L", 1)):
            m = np.array(self.L.bi); m = m[(self.L.handw[m] > .6) & (np.sign(self.L.P[m, 0]) == sx)][::3]; out = []
            for f in sorted(self.frames):
                if f % 6: continue
                t = f / H.FPS; way = (self.want(t) or {}).get("palm" + q); gap = 0.0
                if way and way[1] == "down":
                    pts = self.skin_at(f, m); low = pts[pts[:, 2].argmin()]; sc.frame_set(f); best = None
                    for v in (low, pts.mean(0)):
                        o = Vector((v[0], v[1], low[2] + .004)); hid = 0
                        for _ in range(6):
                            h = sc.ray_cast(dg, o, Vector((0, 0, -1)), distance=.07)
                            if not h[0]: break
                            if h[4].name in mine: o = h[1] - Vector((0, 0, .001)); continue
                            best = max(best or -9, h[1].z); break
                    if best is not None: gap = max(0.0, low[2] - best - .001)
                out.append((t, gap))
            self.sit[q] = out; any_ |= any(g > .003 for _, g in out)
        return any_
    def solids(self, clear=False):
        """clear=True: the see-through things instead. Every solid thing in the scene that is not the person, worn or held: (object, its shape for measuring)."""
        sc = bpy.context.scene; mine = set(o.name for o in self.objs); solid = []
        for o in sc.objects:
            if o.type != "MESH" or o.name in mine or not o.data.polygons or any(o.name in {x.name for x in a.objs} for a in H.CUR["actors"]): continue
            if any(m and m.node_tree and m.node_tree.nodes.get("Principled BSDF") and m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value < .99 for m in o.data.materials) != clear: continue
            r = o
            while r.parent and r.parent != self.rig: r = r.parent
            if r.name in self.held or o.name in self.held or r.parent == self.rig: continue
            solid.append((o, BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())))
        return solid
    def bones(self, W, q):
        """The middle line of each part of one arm, in room places: (part, from, to). A line that meets a surface means the part goes through it, however thin the thing is."""
        at = lambda n: self.M @ W[n].translation; end = lambda n: self.M @ (W[n] @ Vector((0, self.rig.data.bones[n].length, 0))); S, E, Wr = at("upperarm01." + q), at("lowerarm01." + q), at("wrist." + q); k = (at("finger2-1." + q) + at("finger4-1." + q)) / 2
        return [("upper arm or elbow", S.lerp(E, .45), E), ("forearm", E, Wr.lerp(E, .06)), ("hand", Wr, k)] + [("finger", at(f"finger{i}-1.{q}"), at(f"finger{i}-3.{q}")) for i in range(1, 6)] + [("finger", at(f"finger{i}-3.{q}"), end(f"finger{i}-3.{q}").lerp(at(f"finger{i}-3.{q}"), .3)) for i in range(1, 6)]
    def meets(self, a, b, solid):
        """The first thing a line from a to b meets, or None. A line that starts inside a thing meets it on the way out; one that lies wholly inside is found by looking along it both ways."""
        for o, inv, bvh, lo, hi in solid:
            if any(max(a[i], b[i]) < lo[i] or min(a[i], b[i]) > hi[i] for i in range(3)): continue
            p, r = inv @ a, inv @ b; v = r - p; n = v.length
            if n > 1e-9 and bvh.ray_cast(p, v / n, n)[0] is not None: return o.name
            if n > 1e-9 and all(self.within(bvh, x) for x in (p, r)): return o.name
        return None
    def within(self, bvh, p):
        for d in (Vector((.31, .17, .93)), Vector((-.83, .41, .37)), Vector((.22, -.94, .26))):
            n = 0; o = p.copy()
            for _ in range(40):
                h = bvh.ray_cast(o, d)
                if h[0] is None: break
                n += 1; o = h[0] + d * 1e-5
            if n % 2 == 0: return False
        return True
    def around(self, solid):
        """The solid things as they stand at this frame. A thing shrunk to a speck is hidden and does not count."""
        out = []
        for o, bvh in solid:
            if max(o.matrix_world.to_scale()) < .01: continue
            bb = np.array([o.matrix_world @ Vector(c) for c in o.bound_box]); out.append((o, o.matrix_world.inverted(), bvh, bb.min(0), bb.max(0)))
        return out
    def bend(self, W, q):
        a, b, c = W["lowerarm01." + q].translation, W["wrist." + q].translation, (W["finger2-1." + q].translation + W["finger4-1." + q].translation) / 2; return math.degrees((b - a).angle(c - b, 0))
    def look_at(self):
        """Five looks a second, and more while a hand moves fast, so a quick swing through a post is seen."""
        out, last = [], None
        for f in sorted(self.frames):
            now = [self.frames[f][n].translation.copy() for n in ("wrist.R", "wrist.L", "lowerarm01.R", "lowerarm01.L")]
            if last is None or f % 6 == 0 or max((a - b).length for a, b in zip(now, last)) > .04: out.append(f); last = now
        return out
    def near(self, a, b, solid):
        """The thing a line from a to b runs along with less than 2 cm between them: an arm is thicker than that, so it is partly inside."""
        for o, inv, bvh, lo, hi in solid:
            if any(max(a[i], b[i]) < lo[i] - .02 or min(a[i], b[i]) > hi[i] + .02 for i in range(3)): continue
            for k in (0, .25, .5, .75):
                p = a.lerp(b, k); h = bvh.find_nearest(inv @ p)
                if h[0] is not None and (o.matrix_world @ h[0] - p).length < .02: return o.name
        return None
    def arms(self):
        """What the arms do wrong: {(side, part, thing): (how bad, when)}. The hand's own depth is measured on its skin in touch(); here the whole arm is, by its middle line, so a thin table top counts as much as a thick one."""
        sc = bpy.context.scene; solid = self.solids(); glass = self.solids(True); bad = {}; self.where = {"R": [], "L": []}; was, stood = {}, {}
        for f in self.look_at():
            sc.frame_set(f); now = self.around(solid); see = self.around(glass); W = self.frames[f]
            for q, side in (("R", "right"), ("L", "left")):
                for part, a, b in self.bones(W, q):
                    o = self.meets(a, b, now)
                    if o: self.where[q] += [f] if part in ("upper arm or elbow", "forearm") else []; bad.setdefault((side, part, o), (1, f / H.FPS))
                    if part not in ("upper arm or elbow", "forearm"): continue
                    if part == "forearm" and not o and (n := self.near(a, b, now)): bad.setdefault((side, "sunk", n), (1, f / H.FPS))
                    if see and (n := self.meets(a, b, see)): bad.setdefault((side, "clear", n), (1, f / H.FPS))
                arm = self.bones(W, q)[1]; at_ = [arm[1].lerp(arm[2], k) for k in (0, .33, .66, .95)]      # between two looks a quick arm can jump over a thin thing: the way it swept counts too
                for p, r in zip(was.get(q, ()), at_):
                    o = self.meets(p, r, [x for x in now if x[0].name in stood and max(abs(a - b) for u, v in zip(x[1], stood[x[0].name]) for a, b in zip(u, v)) < 1e-4]) if (p - r).length > .04 else None
                    if o: bad.setdefault((side, "forearm", o), (1, f / H.FPS))
                was[q] = at_
                g = self.bend(W, q)
                if g > 72: self.where[q].append(f); k = (side, "wrist", ""); bad[k] = max(bad.get(k, (0, 0)), (g, f / H.FPS))
            stood = {x[0].name: x[1].copy() for x in now}
        return bad
    def clear(self, bad):
        """Turns an elbow out, up or forward, only at the moments when that arm is wrong, by the smallest turn that puts it right. The hand stays where it was told to be."""
        sc = bpy.context.scene; solid = self.solids()
        for q in "RL":
            fs = sorted(set(self.where[q])); sx = -1 if q == "R" else 1
            if not fs: continue
            at = {}
            for f in fs[::max(1, len(fs) // 24)]: sc.frame_set(f); at[f] = self.around(solid)
            def cost(way):
                n = 0
                for f, now in at.items():
                    d = self._fixed(f / H.FPS)
                    if way: d["elbow" + q] = (sx * way[0], way[1], way[2])
                    W = self._pose(d, f / H.FPS); n += 100 * sum(self.meets(a, b, now) is not None for p, a, b in self.bones(W, q)[:3]) + max(0, self.bend(W, q) - 72)
                return n
            best, low = None, cost(None)
            for way in ((.9, .5, -.6), (.8, -.3, -.8), (1.0, .3, -.25), (1.0, .1, .1), (1.0, -.4, -.1)):
                c = cost(way)
                if c < low - 1: best, low = way, c
                if low < 1: break
            if best: self.bow[q] = [(f / H.FPS, best) for f in fs]
    def touch(self, sid):
        """No hand may sink into a solid thing, or into the person's own body. Measured on its real skin, 5 times a second. The rest of the arm is measured in arms()."""
        sc = bpy.context.scene; solid = self.solids(); pick = {}; bi = np.array(self.L.bi)
        for q, sx in (("right", -1), ("left", 1)): m = bi[(self.L.handw[bi] > .6) & (np.sign(self.L.P[bi, 0]) == sx)]; pick[q] = m[::4]
        own = {}
        for part, bone, zz in (("face or head", "head", (self.L.B["head"][0][2], 9)), ("chest", "spine02", (self.L.zwaist, self.L.zneck))):
            P = self.L.P; k = (P[:, 2] > zz[0]) & (P[:, 2] < zz[1]) & (self.L.arm < .3); T = self.L.body.T[k[self.L.body.T].all(1)]; own[part] = (bone, BVHTree.FromPolygons([Vector(v) for v in P], [tuple(map(int, t)) for t in T]))
        dirs = [Vector((.31, .17, .93)), Vector((-.83, .41, .37)), Vector((.22, -.94, .26))]; bad = {}; self.hits = {}
        def note(q, o, deep, v, f):
            if deep > .0025: self.hits.setdefault((q, o), []).append((f / H.FPS, v * 1.08))
            if deep > bad.get((q, o), (0, 0))[0]: bad[(q, o)] = (deep, f / H.FPS)
        def inside(bvh, p):
            for d in dirs:
                n = 0; o = p.copy()
                for _ in range(40):
                    h = bvh.ray_cast(o, d)
                    if h[0] is None: break
                    n += 1; o = h[0] + d * 1e-5
                if n % 2 == 0: return False
            return True
        for f in [f for f in self.frames if f % 6 < 2 and f % 2 == 0 and (f // 2) % 3 == 0]:
            sc.frame_set(f)
            for q, m in pick.items():
                pts = self.skin_at(f, m); lo, hi = pts.min(0), pts.max(0)
                for part, (bone, bvh) in own.items():
                    B_ = self.M @ self.frames[f][bone] @ self.rest[bone].inverted(); inv = B_.inverted(); deep = 0; out = None
                    for v in pts:
                        lp = inv @ Vector(v); h = bvh.find_nearest(lp, .07)
                        if h[0] is not None and (lp - h[0]).dot(h[1]) < 0 and h[3] > deep: 
                            deep = h[3]; far = bvh.ray_cast(lp, Vector((0, -1, 0)), .16); out = max(out or Vector((0, 0, 0)), B_.to_3x3() @ (Vector((0, -1, 0)) * ((far[3] if far[0] is not None else h[3]) + .004)), key=lambda x: x.length)
                    if out: note(q, "their own " + part, deep, out, f)
                for o, bvh in solid:
                    bb = np.array([o.matrix_world @ Vector(c) for c in o.bound_box])
                    if (bb.min(0) > hi).any() or (bb.max(0) < lo).any(): continue
                    if max(o.matrix_world.to_scale()) < .01: continue
                    inv = o.matrix_world.inverted(); deep = 0; out = None
                    s_ = "R" if q == "right" else "L"; root = inv @ (self.M @ self.frames[f]["wrist." + s_].translation)
                    if min(bb.max(0) - bb.min(0)) < .1 and inside(bvh, root): root = inv @ (self.M @ self.frames[f]["lowerarm01." + s_].translation)      # the wrist is sunk too: in a thin thing the elbow tells which side the arm comes from. In a thick one that line would come in by its front
                    free = sorted(bb.max(0) - bb.min(0))[1] > .25 and not inside(bvh, root); N_ = o.matrix_world.to_3x3().inverted().transposed()
                    for p in pts:
                        lp = inv @ Vector(p)
                        if inside(bvh, lp):
                            h = bvh.find_nearest(lp); v = o.matrix_world @ h[0] - Vector(p); w = lp - root; n = w.length
                            g = bvh.ray_cast(root, w / n, n) if free and n > 1e-6 else (None,)
                            if g[0] is not None:                       # out by the side the hand came in: the nearest side of a thin top can be the wrong one. Only for things too big to hold: fingers do close round a cup
                                u = (N_ @ g[1]).normalized(); d_ = (o.matrix_world @ g[0] - Vector(p)).dot(u); v = u * abs(d_) if abs(d_) < .12 else v
                            if v.length > deep: deep, out = v.length, v
                    if out: note(q, o.name, deep, out, f)
        self.bad = bad; return bad
