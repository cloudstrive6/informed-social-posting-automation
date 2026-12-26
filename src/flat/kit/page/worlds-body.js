/* Full-screen places inside the body. Each world fills the frame with layers at different depths (Z: 1 is the subject, larger is further,
 * smaller passes in front of it). S() layers are painted once; L() layers are drawn live, so something natural always moves.
 * These are places, not processes. Nothing here acts, changes size in a rhythm, carries a medicine or can be counted. */
(() => {
const { P, TAU, clamp, lerp, rng, A } = K, W = K.WORLDS = {};
const { mix, ramp, range, lump, blob, curve, pipe, glow, fill, form, stip, oval } = P;
const S = K.S = (Z, paint, o = {}) => ({ Z, paint, ...o }), L = K.L = (Z, draw, o = {}) => ({ Z, draw, ...o });
const pick = (o, ...list) => list[o.mix % list.length];
/** a tapered band along points, as a path */
const taper = K.P.taper = (pts, w0, w1) => () => {
  const n = pts.length, l = [], r = [];
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = lerp(w0, w1, i / (n - 1)) / 2, nx = -(b[1] - a[1]) / d * w, ny = (b[0] - a[0]) / d * w; l.push([p[0] + nx, p[1] + ny]); r.unshift([p[0] - nx, p[1] - ny]); });
  K.ctx.beginPath(); P.through(l); P.through(r, false, false); K.ctx.closePath();
};
const ridge = (pts, w0, w1, base, dark, light) => { fill(taper(pts, w0, w1), dark); fill(taper(pts.map(([x, y]) => [x - w0 * 0.05, y - w0 * 0.06]), w0 * 0.78, w1 * 0.78), base); A(0.5, () => fill(taper(pts.map(([x, y]) => [x - w0 * 0.17, y - w0 * 0.2]), w0 * 0.2, w1 * 0.2), light)); };
/** soft, dark tissue close to the lens, at the frame's edges: depth, and a natural frame */
const near = (o, cols, seed, Z = 0.62) => S(Z, (w, h) => {
  const R = rng(seed), k = Math.max(w, h);
  for (const [x, y, s] of [[-w * 0.94, h * 0.62, 0.3], [w * 0.96, h * 0.4, 0.26], [-w * 0.9, -h * 0.92, 0.26], [w * 0.8, -h * 0.98, 0.24], [0.1 * w, h * 1.02, 0.2]]) { const f = lump(x, y, k * s * (0.8 + 0.3 * R()), k * s * (0.7 + 0.3 * R()), 0.1, R() * 9, 10, R()); K.shaded(f, cols[0], cols[1], 26, 26, 0.6, 0.1); }
}, { blur: 3, res: 0.5 });
const haze = (x, y, r, col, a, Z = 7) => S(Z, () => glow(x, y, r, col, a), { res: 0.25, grain: 0 });
const floaters = (o, n, cols, Z, seed, size) => { const f = P.motes(n, o.hw * 1.3, o.hh * 1.2, cols, seed, size); return L(Z, t => f(t)); };

/* ---------- rings of wall that run away to a bright far end. travel moves through them */
function tunnel(o, q) {
  const { lay, hw, hh } = o, reach = Math.hypot(hw, hh), ratio = q.ratio || 1.17, n = q.n || 19, seed = o.seed % 97;
  /* its colours are put on the palette once, and every shade in between is mixed from those: locked one by one, a ring's colour crossing a hue boundary of the palette flipped a whole region to another colour in one frame */
  let made = null, key = null; return (t, cam) => { const k = K.LOCK.variant; if (key !== k) { const L = v => K.lock(v, 0.66); made = tunnelIn(o, { ...q, cols: q.cols.map(L), lift: L(q.lift), edge: L(q.edge), shade: L(q.shade), light: L(q.light) }, reach, ratio, n, seed); key = k; } return K.unlocked(() => made(t, cam)); };
}
function tunnelIn(o, q, reach, ratio, n, seed) { const { lay, hw, hh } = o;
  return (t, cam) => {
    const c = K.ctx; if (c.dry) return;
    const go = seed + q.speed * t + (cam.go || 0) + cam.z * 2.2, f = go - Math.floor(go), first = Math.floor(go), vx = lay.hx * 1.05 - cam.x * 0.22, vy = lay.hy * 1.05 - cam.y * 0.22;
    c.fillStyle = ramp(q.cols, 1); c.fillRect(-reach * 1.5, -reach * 1.5, reach * 3, reach * 3); glow(vx, vy, reach * 0.5, q.light, 0.95);
    for (let i = n; i >= -7; i--) {
      const e = i - f, s = ratio ** -e, id = first + i, p = clamp((e + 3) / (n + 3)), big = q.fold && ((id % 5) + 5) % 5 === 0, r0 = reach * 0.94 * s * (big ? 0.85 : 1), k = clamp(s * 0.92);
      if (r0 * 0.72 > reach * 1.25) continue;
      const X = vx * (1 - k) - cam.x * k * 0.75 + Math.sin(id * 0.9) * 16 * s, Y = vy * (1 - k) - cam.y * k * 0.75 + Math.cos(id * 1.3) * 16 * s, sx = o.wide ? 1.12 : 0.86, sy = o.wide ? 0.9 : 1.12, V = q.villi, len = big ? 0.15 : 0.115, ph = id * 1.7;
      const rad = a => r0 * (1 + 0.05 * Math.sin(2 * a + ph) + 0.035 * Math.sin(3 * a - ph * 1.3)), at = (a, r) => [X + Math.cos(a) * r * sx, Y + Math.sin(a) * r * sy];
      const trace = grow => {                              // the opening, edged with villi or smooth
        c.moveTo(...at(ph, rad(ph) * grow));
        if (V) for (let j = 0; j < V; j++) { const a0 = ph + j / V * TAU, a1 = ph + (j + 1) / V * TAU, d = a1 - a0, m = (a0 + a1) / 2, r = rad(m) * grow, up = r * (1 - len * (0.75 + 0.3 * Math.sin(j * 2.3 + id))), tip = up - r * d * 0.42, sw = d * 0.24 * Math.sin(t * 1.15 + j * 0.55 + id * 0.8), l = a0 + d * 0.1 + sw, e2 = a1 - d * 0.1 + sw; c.bezierCurveTo(...at(a0 + d * 0.16, rad(a0) * grow), ...at(l, (up + r) / 2), ...at(l, up)); c.bezierCurveTo(...at(l, tip), ...at(e2, tip), ...at(e2, up)); c.bezierCurveTo(...at(e2, (up + r) / 2), ...at(a1 - d * 0.16, rad(a1) * grow), ...at(a1, rad(a1) * grow)); }
        else for (let j = 1; j <= 24; j++) { const a0 = ph + (j - 1) / 24 * TAU, a1 = ph + j / 24 * TAU, m = (a0 + a1) / 2; c.quadraticCurveTo(...at(m, rad(m) * grow * 1.009), ...at(a1, rad(a1) * grow)); }
        c.closePath();
      };
      const col = ramp(q.cols, p), lift = big ? 0.2 : ((id % 2) + 2) % 2 * 0.07, face = mix(col, q.lift, lift), fade = clamp((n - e) / 3);
      c.save(); c.globalAlpha *= fade;
      c.save(); c.translate(r0 * 0.018, r0 * 0.026); c.beginPath(); trace(1); c.lineWidth = r0 * (big ? 0.075 : 0.045); c.strokeStyle = P.rgba(q.shade, big ? 0.32 : 0.24); c.stroke(); c.restore();   // the shadow it throws on the next ring
      c.beginPath(); c.rect(-reach * 1.6, -reach * 1.6, reach * 3.2, reach * 3.2); trace(1); c.fillStyle = face; c.fill("evenodd");
      c.beginPath(); trace(1); c.lineWidth = Math.max(0.6, (V ? 15 : 5.5) * s); c.strokeStyle = mix(face, q.edge, V ? 0.17 + 0.35 * p : 0.5 + 0.3 * p); c.stroke();
      if (q.spots && s > 0.12 && i > -5) { c.fillStyle = mix(face, q.shade, 0.3); for (let j = 0; j < 22; j++) { const a = ph * 2 + j / 22 * TAU + 0.05 * Math.sin(j * 7), [x, y] = at(a, rad(a) * (1.055 + 0.03 * Math.sin(j * 5 + id))); c.beginPath(); c.ellipse(x, y, r0 * 0.02, r0 * 0.009, a + Math.PI / 2, 0, TAU); c.fill(); } }
      c.restore();
    }
  };
}

/* ---------- 1. the gut: a tunnel of folds and villi, or a valley between villi */
W["inside-gut"] = o => {
  const c = pick(o, { cols: ["#3c1230", "#7d2a45", "#c9535a", "#f08f6c", "#ffcf8e"], lift: "#ff9d86", edge: "#ffd9b0", shade: "#2a0b28", light: "#ffe6a8", sky: ["#4a1840", "#a03a55", "#f3a37c"], villi: ["#f0917c", "#8f2f4a", "#ffc4a0"] }, { cols: ["#171a44", "#5a2358", "#b24468", "#ec7f74", "#ffd09a"], lift: "#ff8f95", edge: "#ffdcc0", shade: "#150d38", light: "#ffe9bd", sky: ["#1d1c4a", "#70305f", "#e98579"], villi: ["#e77f86", "#6e2858", "#ffbfae"] });
  if (o.view === 0) return { base: c.cols[0], layers: [L(9, tunnel(o, { ...c, speed: 0.34, villi: 30, fold: true, ratio: 1.2 }), { free: true }), floaters(o, 26, ["#ffe6b8", "#ffc7a1", "#a9e2cf"], 0.8, o.seed)], door: { ...o.door, rim: "tissue", col: c.cols[2] }, tone: c.cols[0], tunnel: true };
  const { hw, hh, lay } = o, floor = o.wide ? hh * 0.6 : hh * 0.42, roof = o.wide ? -hh * 0.98 : -hh * 0.94;
  const villus = (key, cols) => P.sprite(`villus${key}${cols.join()}`, 110, 330, () => {                // its root is at 0, 300
    const body = blob([[-62, 320], [-58, 120], [-66, -60], [-50, -230], [0, -300], [50, -230], [66, -60], [58, 120], [62, 320]]);
    K.shaded(body, cols[0], cols[1], 22, 14, 0.55, 0.22); stip(body, cols[1], 900, [-66, -300, 132, 620], { a: 0.3, dy: 0.25 });
    A(0.55, () => { curve([[0, 320], [4, 60], [-3, -120], [0, -225]], 15, cols[2]); curve([[-22, 320], [-24, 40], [-20, -150], [0, -250], [22, -150], [26, 40], [24, 320]], 6, "#d9484f"); });
    for (let i = 0; i < 9; i++) { const y = -190 + i * 55, s = i % 2 ? 1 : -1; fill(oval(s * 48, y, 8, 12, s * 0.2), mix(cols[0], "#ffffff", 0.45), 0.65); }
  });
  const R = rng(o.seed), row = (n, y, k, spread) => range(n, i => ({ x: ((i + 0.5) / n - 0.5) * 2 * spread + (R() - 0.5) * spread / n, y: y + (R() - 0.5) * 60 * k, k: k * (0.8 + R() * 0.45), p: R() * 9 }));
  const far = row(o.wide ? 15 : 10, floor - 250, 0.78, hw * 1.35), mid = row(o.wide ? 10 : 7, floor - 10, 1.3, hw * 1.4), front = row(o.wide ? 7 : 5, floor + 300, 1.75, hw * 1.3), hang = row(o.wide ? 12 : 8, roof, 0.8, hw * 1.4), hang2 = row(o.wide ? 8 : 5, roof - 190, 1.2, hw * 1.4);
  const farC = [mix(c.villi[0], c.sky[1], 0.5), mix(c.villi[1], c.sky[1], 0.35), mix(c.villi[2], c.sky[1], 0.4)];
  const plant = (list, key, cols, sway, down = 0) => t => { for (const v of list) P.stamp(villus(key, cols), v.x, v.y, v.k, down + sway * Math.sin(t * 0.9 + v.p)); };
  return { base: c.sky[0], layers: [
    S(8, (w, h) => { K.ctx.fillStyle = P.lin(0, -h, 0, h, [[0, c.sky[0]], [0.5, c.sky[1]], [0.72, c.sky[2]], [1, c.sky[1]]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); P.dawn(lay.hx * 0.4, floor - 220, c.light, 0.8); P.shafts(-hw * 1.1, -hh * 1.1, hh * 2.4, c.light, 0.16, 5, o.seed); }),
    S(4.5, (w, h) => { for (let i = 0; i < 14; i++) { const x = ((i + 0.5) / 14 - 0.5) * 2 * w; fill(lump(x, floor - 60, 74, 250 + 60 * Math.sin(i * 2.7), 0.04, i), mix(c.sky[1], c.sky[2], 0.55)); } fill(P.ground(range(7, i => [(i / 3 - 1) * w, floor - 60 + 20 * Math.sin(i * 2)]), h), mix(c.sky[1], c.sky[2], 0.3)); }),
    L(2.9, plant(hang, "far", farC, 0.04, Math.PI)), L(2.4, plant(far, "far", farC, 0.05)), L(1.6, plant(hang2, "deep", [mix(c.villi[1], c.sky[0], 0.3), c.sky[0], c.villi[1]], 0.05, Math.PI)),
    S(1.9, (w, h) => form(P.ground(range(9, i => [(i / 4 - 1) * w, floor + 130 + 26 * Math.sin(i * 1.9 + o.seed)]), h), mix(c.villi[1], c.sky[1], 0.4), c.sky[0], 30, [-w, floor, 2 * w, h - floor])),
    L(1.25, plant(mid, "mid", c.villi, 0.07)),
    S(0.95, (w, h) => form(P.ground(range(9, i => [(i / 4 - 1) * w, floor + 330 + 34 * Math.sin(i * 2.3 + o.seed)]), h), c.cols[1], c.cols[0], 34, [-w, floor + 280, 2 * w, h - floor])),
    floaters(o, 24, ["#ffe6b8", "#ffc7a1"], 1.6, o.seed, [3, 8]),
    L(0.62, plant(front.filter((v, i) => (o.wide ? Math.abs(v.x) > hw * 0.55 : true)), "near", [c.cols[1], c.cols[0], c.cols[2]], 0.04)),
  ], door: { ...o.door, rim: "tissue", col: c.villi[0] }, tone: c.sky[0] };
};

/* ---------- 2. the stomach from inside: a cavern of long, soft folds, or a long view between its two walls. It has no ring and no opening */
W["inside-stomach"] = o => {
  const c = pick(o, { cols: ["#3b1237", "#8c2f4f", "#d9625f", "#f49c80"], deep: "#260a2b", light: "#ffd9a6", hi: "#ffc9b0" }, { cols: ["#10294a", "#6d2f5e", "#c95768", "#f2958a"], deep: "#0a1c38", light: "#ffe0b5", hi: "#ffc4bd" });
  const { hw, hh, lay } = o, R = rng(o.seed), reach = Math.hypot(hw, hh);
  if (o.view === 1) {                                      // a long view: waves of muscle run along both walls. wave(t) says how far they have moved
    const wall = (t, s, deep) => range(29, i => { const x = (i / 14 - 1) * hw * 1.5, w = o.wave ? o.wave(t) : t * 0.3, u = x / (hw * 1.5), bump = Math.max(0, Math.sin(u * 5.2 - w * 2.6)) ** 3; return [x, lay.hy + s * ((o.wide ? 300 : 390) * (1 - 0.12 * u) + deep + 12 * Math.sin(x / 130 + s) - bump * (o.wide ? 150 : 180))]; });
    const side = (Z, s, deep, cols) => L(Z, t => { if (K.ctx.dry) return; const pts = wall(t, s, deep); K.shaded(P.ground(pts, s * hh * 2.2), cols[0], cols[1], 12, 26 * (s > 0 ? 1 : -1), 0.5, 0.1); for (let k = 1; k < 6; k++) { A(0.75 - 0.09 * k, () => curve(pts.map(([x, y], i) => [x, y + s * (k * 62 + 12 * Math.sin(i * 1.3 + k * 2))]), 22, k % 2 ? mix(cols[0], cols[1], 0.45) : mix(cols[0], cols[2], 0.6))); } curve(pts.map(([x, y]) => [x - 4, y + s * 12]), 13, cols[2]); });
    return { base: c.cols[0], layers: [
      S(8, (w, h) => { K.ctx.fillStyle = P.lin(-w, 0, w, 0, [c.cols[1], c.cols[2], c.cols[1]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); glow(lay.hx, lay.hy, 640, c.light, 0.9); }),
      S(4, (w, h) => { for (let i = 0; i < 9; i++) { const x = ((i + 0.5) / 9 - 0.5) * 2 * w; A(0.6, () => ridge(range(7, j => [x + 34 * Math.sin(j * 1.3 + i), lerp(-h, h, j / 6)]), 62, 62, mix(c.cols[2], c.cols[3], 0.4), c.cols[1], c.hi)); } glow(lay.hx, lay.hy, 460, c.light, 0.55); }),
      side(1.9, -1, 60, [mix(c.cols[1], c.cols[2], 0.6), c.cols[1], c.cols[2]]), side(1.9, 1, 60, [mix(c.cols[1], c.cols[2], 0.6), c.cols[1], c.cols[2]]),
      ...(o.wave ? [L(1.45, t => { if (K.ctx.dry) return; const go = o.wave(t) * 300, span = hw * 3.2, band = range(29, i => [(i / 14 - 1) * hw * 1.5, lay.hy + 16 * Math.sin(i * 0.9 + go / 200)]);   // the contents flow towards the outlet, as fast as the waves move
        curve(band, o.wide ? 120 : 150, mix(c.cols[2], "#f2f1f0", 0.25)); for (let k = 0; k < 12; k++) { const x = ((k * span / 12 + go) % span + span) % span - span / 2; A(0.6, () => curve([[x - 46, lay.hy - 44], [x + 10, lay.hy], [x - 46, lay.hy + 44]], 16, mix(c.cols[2], "#f2f1f0", 0.6))); } }, { dim: 0.9 })] : []),
      floaters(o, 22, [c.light, c.hi], 1.5, o.seed, [3, 8]),
      side(1, -1, 130, [c.cols[1], c.deep, c.cols[2]]), side(1, 1, 130, [c.cols[1], c.deep, c.cols[2]]), near(o, [c.cols[0], c.deep], o.seed + 3),
    ], door: { ...o.door, rim: "tissue", col: c.cols[2] }, tone: c.deep, waves: true };
  }
  const X = lay.hx, Y = lay.hy, r = lay.hr * 0.56;
  /* the floor and roof are bands of long folds, each nearer than the last */
  const band = (Z, gap, cols, seed) => S(Z, (w, h) => { for (const s of [1, -1]) {
    const edge = off => range(11, i => { const x = (i / 5 - 1) * w; return [x, Y + s * (gap + off + 34 * Math.sin(i * 1.25 + seed + s) + 0.00011 * (x - X) ** 2 * -s * s)]; });
    form(P.ground(edge(0), s * h * 1.2), cols[0], cols[1], 26 * s, [-w, s > 0 ? Y : -h, 2 * w, h], { n: 2600 });
    for (let k = 0; k < 6; k++) { const off = 34 + k * (58 + k * 9); A(0.8, () => curve(edge(off + 14), 30 + k * 5, mix(cols[0], cols[1], 0.75))); curve(edge(off), 34 + k * 5, mix(cols[0], cols[2], 0.12)); A(0.45, () => curve(edge(off - 9), 8, cols[2])); }
    curve(edge(7), 16, mix(cols[0], cols[2], 0.5));
  } });
  return { base: c.cols[1], layers: [
    S(7, (w, h) => { K.ctx.fillStyle = P.rad(X, Y, 40, reach * 1.1, [c.cols[3], c.cols[2], c.cols[1], c.cols[0]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); for (let i = 0; i < 11; i++) { const x = ((i + 0.5) / 11 - 0.5) * 2 * w; A(0.35, () => curve(range(7, j => [x + (x - X) * 0.12 * (j / 3 - 1) ** 2 + 22 * Math.sin(j * 1.2 + i), lerp(-h, h, j / 6)]), 60, i % 2 ? c.cols[2] : mix(c.cols[2], c.cols[3], 0.6))); } }),
    L(6, t => P.dawn(X + 60 * Math.sin(t * 0.3), Y, c.light, 0.75, r * 4.4, r * 1.9)), band(4.4, r * 1.05, [mix(c.cols[2], c.cols[3], 0.5), c.cols[2], c.hi], o.seed), band(2.9, r * 1.5, [mix(c.cols[2], c.cols[3], 0.2), mix(c.cols[1], c.cols[2], 0.5), c.hi], o.seed + 7), band(2, r * 1.95, [c.cols[2], c.cols[1], c.hi], o.seed + 2), floaters(o, 26, [c.light, c.hi, "#a9e2cf"], 1.7, o.seed, [3, 8]),
    band(1.05, r * 2.75, [mix(c.cols[1], c.cols[2], 0.55), c.cols[0], c.hi], o.seed + 4), near(o, [c.cols[0], c.deep], o.seed + 5),
  ], door: { x: X, y: Y, r: r * 0.6, Z: 2.9, rim: "tissue", col: c.cols[2] }, tone: c.deep };
};

/* ---------- 3. inside a blood vessel: looking along it, or beside it. Cells always pass both edges */
const redCell = (tilt, blur) => K.ctx.dry ? null : P.sprite(`red${tilt}${blur}`, 130, 130, () => {
  const sq = [0.96, 0.78, 0.55, 0.34][tilt]; K.shaded(oval(0, 0, 100, 100 * sq), "#e2483f", "#8d1f2c", 18, 18 * sq + 4, 0.55, 0.2);
  if (tilt < 3) { fill(oval(3, 3 * sq, 56, 52 * sq), "#b02b34"); fill(oval(8, 9 * sq, 46, 42 * sq), "#c93a3a"); } A(0.55, () => fill(oval(-42, -58 * sq, 26, 9 * sq + 2, -0.5), "#ffb4a0"));
}, { blur, res: 0.8 });
W["inside-vessel"] = o => {
  const c = pick(o, { cols: ["#2a0b22", "#6f1a30", "#b93a3f", "#ea7a5e", "#ffc891"], lift: "#f0705f", edge: "#ffb39a", shade: "#1d0619", light: "#ffdf9e" }, { cols: ["#0d1740", "#4a1a4c", "#a83252", "#e6685f", "#ffc193"], lift: "#e86a72", edge: "#ffb0a8", shade: "#0a0d2c", light: "#ffd9a8" });
  const { hw, hh, lay } = o, reach = Math.hypot(hw, hh), R = rng(o.seed), speed = 0.085;
  if (o.view === 0) {
    const cells = range(52, i => ({ a: i * 2.399 + R(), d: 0.2 + 0.58 * R(), u: i / 52, p: R() * 9, w: 0.3 + R() * 0.5 }));
    return { base: c.cols[0], layers: [L(9, tunnel(o, { ...c, speed: 0.3, villi: 0, ratio: 1.24, n: 17, spots: true }), { free: true }), L(8, (t, cam) => {
      let cut = 0, n = 0; const go = speed * t + (cam.go || 0) * 0.16 + cam.z * 0.2, vx = lay.hx * 1.05 - cam.x * 0.22, vy = lay.hy * 1.05 - cam.y * 0.22;
      for (const q of cells.map(q => ({ ...q, v: (q.u + go) % 1 })).sort((a, b) => a.v - b.v)) { const s = 0.06 * 34 ** q.v, k = clamp(s * 0.92), x = vx * (1 - k) - cam.x * k * 0.75 + Math.cos(q.a + 0.12 * Math.sin(t * q.w + q.p)) * reach * q.d * s * (o.wide ? 1.1 : 0.82), y = vy * (1 - k) - cam.y * k * 0.75 + Math.sin(q.a) * reach * q.d * s * (o.wide ? 0.85 : 1.1), a = Math.min(clamp(q.v * 8), clamp((1 - q.v) * 14)); const r = 95 * s; if (a > 0.1 && x + r > -hw && x - r < hw && y + r > -hh && y - r < hh) { n++; if (x - r < -hw || x + r > hw || y - r < -hh || y + r > hh || s < 0.2) cut++; } P.stamp(redCell(Math.floor(q.p) % 4, 0), x, y, s * 0.95, q.p + t * q.w * 0.6, a); }
      K.log({ k: "set", id: "red-cells", n, cut, a: 1 });
    }, { free: true, logs: true }), floaters(o, 18, ["#ffd9a0", "#ffb59b"], 0.9, o.seed)], door: { ...o.door, rim: "vessel", col: c.cols[2] }, tone: c.cols[0], tunnel: true };
  }
  const lane = (Z, n, k, y, v, blur, a = 1) => { const was = 2 * (hw * Z + 420), span = o.wide && Z < 1 ? 2 * (hw * 1.5 + 420) : was;   /* in the wide frame a near lane is seen about 1,100 px to each side, more than its old half span of 1,015, so its cells wrapped round in view; the wider span keeps their speed and spacing */ v *= was / span; n = Math.round(n * span / was); const q = range(n, i => ({ u: (i + 0.6 * R()) / n, y: y + (R() - 0.5) * 2 * (o.wide ? 210 : 330), p: R() * 9, w: 0.2 + 0.4 * R(), k: k * (0.85 + 0.3 * R()) })); return L(Z, (t, cam) => { for (const z of q) { const x0 = (((z.u + (v * t + (cam.go || 0) * 0.12)) % 1) + 1) % 1 * span - span / 2, x = x0 + span * Math.round(((cam.x || 0) / Z - x0) / span);   /* each cell wraps round on the side away from the camera: when the camera trucked sideways, the wrap point came into view and a cell appeared in one frame */ P.stamp(redCell(Math.floor(z.p) % 4, blur), x, z.y + 20 * Math.sin(t * z.w + z.p), z.k, z.p + t * z.w * 0.5, a); } }); };
  const wallY = s => range(9, i => [(i / 4 - 1) * 1.6 * hw, lay.hy + s * ((o.wide ? 350 : 520) + 26 * Math.sin(i * 1.7 + s))]);
  const wall = (Z, push, cols) => S(Z, (w, h) => { for (const s of [-1, 1]) { const pts = range(13, i => [(i / 6 - 1) * w, lay.hy + s * ((o.wide ? 330 : 500) + push + 30 * Math.sin(i * 1.15 + s * 2))]); form(P.ground(pts, s * h * 1.1), cols[0], cols[1], 26 * s, [-w, s > 0 ? 0 : -h, 2 * w, h]); curve(pts.map(([x, y]) => [x, y + s * 12]), 20, cols[2]); for (let i = 0; i < 22; i++) { const x = ((i + 0.5) / 22 - 0.5) * 2 * w; fill(oval(x, lay.hy + s * ((o.wide ? 330 : 500) + push + 70 + 30 * Math.sin((x / w + 1) * 6 * 1.15 + s * 2)), 44, 13, 0.1 * Math.sin(i)), cols[1], 0.6); } } });
  return { base: c.cols[1], ground: wallY, layers: [
    S(8, (w, h) => { K.ctx.fillStyle = P.lin(-w, -h, w, h, [c.cols[1], c.cols[2], c.cols[1]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); glow(lay.hx, lay.hy, 700, c.light, 0.6); }),
    lane(5, 44, 0.42, lay.hy, 0.035, 0, 0.5), lane(2.8, 30, 0.6, lay.hy, 0.045, 0, 0.85), wall(1.7, 20, [mix(c.cols[2], c.cols[3], 0.45), c.cols[1], c.cols[3]]), lane(1.35, 14, 0.95, lay.hy, 0.06, 0), wall(0.85, 130, [c.cols[1], c.cols[0], c.cols[2]]), lane(0.62, 3, 1.1, lay.hy + (o.wide ? 330 : 620), 0.09, 3, 0.9),
  ], door: { ...o.door, rim: "vessel", col: c.cols[2] }, tone: c.cols[0] };
};

/* ---------- 4. the outside of a cell: two rows of lipids, receptors that cross them, and the cell below */
W["cell-surface"] = o => {
  const c = pick(o, { sky: ["#0a1f4d", "#1d5c8c", "#63c9c4"], in: ["#0f6a70", "#073b4d"], head: ["#a9e2cf", "#4fa596"], tail: "#2c8c8a", rec: ["#f0925f", "#8a4030", "#ffd0a0"], light: "#c8fff0", far: "#2a78a0" }, { sky: ["#1b1747", "#4d3f94", "#b98fd8"], in: ["#3c3c8f", "#1c1c52"], head: ["#b9d8ff", "#5f77c9"], tail: "#4a58b0", rec: ["#f4b04f", "#8f5a20", "#ffe2a0"], light: "#ffe3f4", far: "#6a56ad" });
  const { hw, hh, lay } = o, base = lay.hy + lay.hr * 0.42, arc = x => base + (x - lay.hx) ** 2 / (o.wide ? 5200 : 3600);
  const receptor = (k, lit = 0) => K.unlocked(() => receptorNow(k, lit));   /* it lights by mixing palette colours, drawn unlocked: a mix put on the palette rose in visible steps */
  /* the kind its scene names (plan.mjs placeView). 1: seven bundles side by side through the membrane with a round pocket on top, the many-pass kind.
     2: two halves joined above the membrane, each crossing it once, with a foot inside the cell, the two-part kind (insulin's). Otherwise a
     plain one: one body through the membrane and a pocket, which claims neither kind. All three keep the same size and pocket place */
  const receptorNow = (k, lit = 0) => {
    const L = K.lock, dark = L(c.rec[1]), col = mix(L(c.rec[0]), L(c.rec[2]), lit * 0.7), shade = mix(col, dark, 0.16), post = (x, w, y1, cl) => K.shaded(P.rr(x - w / 2, -24, w, y1 + 24, Math.min(17, w / 2)), cl, dark, 7, 6, 0.5, 0.2); K.ctx.save(); K.ctx.scale(k, k);
    const cup = [[-96, -20], [-118, -62], [-112, -112], [-84, -128], [-62, -108], [-48, -74], [0, -56], [48, -74], [62, -108], [84, -128], [112, -112], [118, -62], [96, -20], [0, 6]];
    if (o.view === 2) {
      for (const s of [-1, 1]) { post(s * 30, 34, 112, s < 0 ? col : shade); K.shaded(P.rr(s * 30 - (s < 0 ? 38 : 22), 100, 60, 38, 18), s < 0 ? shade : col, dark, 7, 6, 0.5, 0.2); }   /* the feet end above the signal part's label, which starts 142 below the spot */
      for (const s of [-1, 1]) form(blob([[8, -14], [10, -52], [48, -74], [62, -108], [84, -128], [112, -112], [118, -62], [96, -20], [50, 0]].map(([x, y]) => [s * x, y])), mix(col, L("#ffffff"), s < 0 ? 0.06 : 0), dark, 13, [s < 0 ? -118 : 8, -128, 110, 128], { n: 300 });
      fill(P.rr(-16, -40, 32, 12, 6), dark);
    } else {
      if (o.view === 1) for (const i of [-3, -2, -1, 0, 1, 2, 3]) post(i * 32, 32, 144, i % 2 ? col : shade); else post(0, 84, 144, shade);
      form(blob(cup), mix(col, L("#ffffff"), 0.06), dark, 13, [-118, -128, 236, 140], { n: 500 });
    }
    A(0.45, () => curve([[-100, -58], [-97, -92], [-84, -108]], 9, L("#ffffff"))); K.ctx.restore();
  };
  const rowOf = (yOff, n, spread, rad) => range(n, i => { const x = ((i + 0.5) / n - 0.5) * 2 * spread; return [x, arc(x) + yOff, i, rad]; });
  const heads = rowOf(0, o.wide ? 64 : 46, hw * 1.45, 25), feet = rowOf(112, o.wide ? 64 : 46, hw * 1.45, 24);
  const others = range(o.wide ? 4 : 2, i => ({ x: (i % 2 ? 1 : -1) * (o.wide ? 420 + 330 * Math.floor(i / 2) : 400) + lay.hx * 0.4, k: 0.72 })).filter(q => Math.abs(q.x - lay.hx) > (o.lone ? 640 : 330));
  const soft = (x, y, r, col) => K.shaded(lump(x, y, r, r * 0.8, 0.07, x), col, mix(col, "#000022", 0.45), r * 0.16, r * 0.16, 0.5, 0.16);
  return { base: c.sky[0], receptor, spot: { x: lay.hx, y: arc(lay.hx) }, inside: c.in[1], layers: [
    S(8, (w, h) => { K.ctx.fillStyle = P.lin(0, -h, 0, base + 200, [c.sky[0], c.sky[1], c.sky[2]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); P.shafts(-hw * 1.2, -hh * 1.1, hh * 2.4, c.light, 0.22, 5, o.seed); }),
    /* nothing far behind the membrane: whole cells with nuclei stood here, behind a picture of their own molecules, and read as true size (2026-12-25, the anatomy check) */
    S(2.6, (w, h) => { fill(P.ground(range(9, i => { const x = (i / 4 - 1) * w; return [x, base - 90 + (x + 260) ** 2 / 9000]; }), h), mix(c.in[0], c.sky[1], 0.45)); for (let i = 0; i < 40; i++) { const x = ((i + 0.5) / 40 - 0.5) * 2 * w; fill(oval(x, base - 92 + (x + 260) ** 2 / 9000, 19, 19), mix(c.head[0], c.sky[1], 0.5)); } }),
    floaters(o, 26, [c.light, c.head[0], "#ffd83d"], 1.7, o.seed, [3, 9]),
    S(1.06, (w, h) => {                                    // the inside of the cell, with a few soft parts
      K.ctx.fillStyle = P.lin(0, base, 0, h, [c.in[0], c.in[1]]); P.ground(range(15, i => { const x = (i / 7 - 1) * w; return [x, arc(x) + 60]; }), h)(); K.ctx.fill();
      const q = rng(o.seed + 4); for (let i = 0; i < 9; i++) { const x = (q() * 2 - 1) * w * 0.95, y = arc(x) + 260 + q() * 300; soft(x, y, 26 + 26 * q(), mix(c.in[0], c.head[1], 0.35)); }   /* soft parts only: an orange part with a zigzag, in the receptors' colour, read as a hormone inside the cell */
      for (let i = 0; i < 4; i++) A(0.35, () => curve(range(9, j => { const x = (j / 4 - 1) * w; return [x, arc(x) + 210 + i * 34 + 14 * Math.sin(j * 1.4 + i)]; }), 13, mix(c.in[0], c.head[0], 0.4)));
    }),
    L(1, t => {
      if (K.ctx.dry) return; const X = K.ctx, gone = x => Math.abs(x - lay.hx) < (o.lone ? 128 : 0);
      X.strokeStyle = c.tail; X.lineWidth = 7; X.lineCap = "round"; X.beginPath(); for (const [x, y, i] of heads) { if (gone(x)) continue; const s = 5 * Math.sin(t * 1.4 + i * 0.5); for (const d of [-8, 8]) { X.moveTo(x + d, y + 14); X.quadraticCurveTo(x + d + s, y + 34, x + d * 0.6, y + 55); X.moveTo(x + d, y + 98); X.quadraticCurveTo(x + d - s, y + 78, x + d * 0.6, y + 58); } } X.stroke();
      for (const [list, hi] of [[feet, 0], [heads, 1]]) for (const [x, y, i, r] of list) { if (gone(x)) continue; const yy = y + 4 * Math.sin(t * 1.4 + i * 0.5 + (hi ? 0 : 2)); X.fillStyle = c.head[1]; X.beginPath(); X.arc(x, yy, r, 0, TAU); X.fill(); X.fillStyle = c.head[0]; X.beginPath(); X.arc(x - 3, yy - 4, r * 0.8, 0, TAU); X.fill(); }
    }),
    L(0.98, t => { if (!K.ctx.dry) for (const [i, q] of others.entries()) { K.ctx.save(); K.ctx.translate(q.x, arc(q.x) + 4 * Math.sin(t + i)); K.ctx.rotate((q.x - lay.hx) / 2600); receptor(q.k); K.ctx.restore(); } }),
    S(0.6, (w, h) => { for (const [x, y, r] of [[-w * 0.95, h * 0.95, 300], [w * 0.97, -h * 0.5, 190]]) soft(x, y, r, mix(c.in[1], c.sky[1], 0.4)); }, { blur: 3, res: 0.5 }),
  ], door: { x: lay.hx, y: Math.min(hh - 260, base + 330), r: lay.hr * 0.34, rim: "cell", col: c.head[0] }, tone: c.sky[0] };
};

/* ---------- 5. fat: a landscape of fat cells with a fine blood vessel between them */
W.fat = o => {
  const c = pick(o, { sky: ["#123453", "#2f7f93", "#f4d28a"], cell: ["#ffe9a8", "#d99a3e", "#fff8dc"], rim: "#b5742a", gap: "#7d4130", light: "#fff0b8" }, { sky: ["#3a1d4d", "#a34f6d", "#ffc27a"], cell: ["#ffd98a", "#c9803a", "#fff2cc"], rim: "#a3612a", gap: "#6e2d40", light: "#ffe3a6" });
  const { hw, hh, lay } = o, top = o.wide ? -hh * 0.1 : lay.hy - lay.hr * 0.75;
  const cell = (x, y, r, i, haze = 0, col = c) => { const t1 = v => mix(v, c.sky[1], haze); K.shaded(lump(x, y, r, r * 0.95, 0.035, i), t1(col.cell[1]), t1(col.rim), r * 0.1, r * 0.1, 0.6, 0.1); form(lump(x - r * 0.03, y - r * 0.04, r * 0.88, r * 0.84, 0.035, i), t1(col.cell[0]), t1(col.cell[1]), r * 0.15, [x - r, y - r, 2 * r, 2 * r], { k: 0.6, hi: 0.35, n: Math.round(r * 5) }); fill(oval(x - r * 0.4, y - r * 0.48, r * 0.22, r * 0.1, -0.7), t1("#ffffff"), 0.75); const a = i * 2.1 + 0.6; fill(oval(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.86, r * 0.15, r * 0.07, a + Math.PI / 2), t1("#8a4f86")); };
  const field = (yTop, r0, seed, haze, rows) => (w, h) => { const q = rng(seed); fill(P.ground(range(9, i => [(i / 4 - 1) * w, yTop + r0 * 0.3 + r0 * 0.3 * Math.sin(i * 2.1 + seed)]), h), mix(c.gap, c.sky[1], haze)); for (let k = 0; k < rows; k++) { const r = r0 * (1 + k * 0.28), y = yTop + k * r0 * 1.25, n = Math.ceil(2 * w / (r * 1.72)) + 1; for (let i = 0; i < n; i++) cell(-w + (i + (k % 2) * 0.5) * r * 1.72 + (q() - 0.5) * r * 0.16, y + (q() - 0.5) * r * 0.5, r * (0.9 + 0.16 * q()), i * 3 + k, haze * (1 - k / rows * 0.5)); } };
  return { base: c.sky[0], layers: [
    S(8, (w, h) => { K.ctx.fillStyle = P.lin(0, -h, 0, top + 300, [c.sky[0], c.sky[1], c.sky[2]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); P.dawn(lay.hx * 0.4, top, c.light, 0.85); P.shafts(-hw * 1.1, -hh * 1.1, hh * 2.4, c.light, 0.18, 5, o.seed); }),
    S(4.2, field(top - 10, 62, o.seed + 1, 0.5, 5)), S(2.3, field(top + 150, 118, o.seed + 2, 0.24, 4)),
    floaters(o, 22, [c.light, "#ffffff"], 1.6, o.seed, [3, 8]),
    S(1.25, (w, h) => { field(top + 400, 205, o.seed + 3, 0, 4)(w, h); const v = [[-w, top + 640], [-w * 0.5, top + 560], [-w * 0.1, top + 690], [w * 0.4, top + 590], [w, top + 700]]; pipe(v, 46, "#e0635c", "#8f2f38", 0.35); pipe([[-w * 0.1, top + 690], [w * 0.05, top + 800], [0, top + 1000]], 30, "#e0635c", "#8f2f38", 0.3); }),
    S(0.62, (w, h) => { cell(-w * 0.86, h * 0.86, 330, 3); cell(w * 0.95, h * 0.72, 260, 8); }, { blur: 3, res: 0.5 }),
  ], door: { x: lay.hx, y: lay.hy + lay.hr * 0.2, r: lay.hr * 0.36, rim: "cell", col: c.cell[0] }, tone: c.sky[0] };
};

/* ---------- 6. muscle: long striped fibres that run off both sides of the frame, or a close view of packed fibres */
W["muscle-fibres"] = o => {
  const c = pick(o, { sky: ["#0f2147", "#4b2f6b", "#f08a6b"], fib: ["#e2665d", "#7c2440", "#ffb59c"], light: "#ffd2a0" }, { sky: ["#08303f", "#1d6a78", "#ffb37d"], fib: ["#e0623f", "#6e1f38", "#ffc493"], light: "#ffe3b0" });
  const { hw, hh, lay } = o, tilt = (o.seed % 2 ? 1 : -1) * (o.wide ? 0.2 : 0.42), far = v => mix(v, c.sky[1], 0.5);
  const base = S(8, (w, h) => { K.ctx.fillStyle = P.lin(-w, -h, w, h, [c.sky[0], c.sky[1], mix(c.sky[1], c.sky[2], 0.5)]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); P.shafts(-hw * 1.2, -hh * 1.1, hh * 2.4, c.light, 0.25, 5, o.seed); });
  if (o.view === 1) {
    const hexes = (r, haze, seed, keep) => (w, h) => { const q = rng(seed), col = v => mix(v, c.sky[1], haze), dx = r * 1.74, dy = r * 1.5; for (let y = -Math.ceil(h / dy); y <= h / dy; y++) for (let x = -Math.ceil(w / dx); x <= w / dx; x++) {
      const X = (x + (y & 1) * 0.5) * dx + (q() - 0.5) * r * 0.16, Y = y * dy + (q() - 0.5) * r * 0.16; if (!keep(X, Y)) continue; const f = blob(range(12, i => { const a = (i + 0.5) / 12 * TAU, k = r * (i % 2 ? 1 : 0.93) * (0.94 + 0.06 * q()); return [X + Math.cos(a) * k, Y + Math.sin(a) * k]; }));
      fill(f, col(c.fib[1])); K.ctx.save(); K.ctx.translate(X, Y); K.ctx.scale(0.93, 0.93); K.ctx.translate(-X, -Y); form(f, col((x + y) % 3 ? c.fib[0] : mix(c.fib[0], c.fib[2], 0.22)), col(c.fib[1]), r * 0.16, [X - r, Y - r, 2 * r, 2 * r], { n: Math.round(r * 6), st: col(c.fib[2]), a: 0.5, dx: -0.4, dy: -0.4, size: r * 0.03 + 1 }); K.ctx.restore(); fill(oval(X + r * 0.62, Y - r * 0.5, r * 0.13, r * 0.06, 0.8), col("#6b3a78")); } };
    return { base: c.sky[0], layers: [base, S(4, hexes(92, 0.5, o.seed, () => true)), S(1.8, hexes(185, 0.16, o.seed + 1, (x, y) => Math.hypot((x - lay.hx) / (o.wide ? 1.15 : 1), (y - lay.hy) / (o.wide ? 0.8 : 1)) > lay.hr * 0.6)), L(1.5, t => { const u = (t * 0.16) % 2; glow(lay.hx + (u - 1) * 900, lay.hy - (u - 1) * 500, 420, c.light, 0.35 * Math.sin(u * Math.PI / 2)); }), floaters(o, 24, [c.light, c.fib[2]], 1.3, o.seed, [3, 8]), S(0.95, hexes(330, 0, o.seed + 2, (x, y) => Math.abs(x) > hw * 0.94 || y > hh * 0.75)), near(o, [c.fib[1], c.sky[0]], o.seed)], door: { ...o.door, rim: "tissue", col: c.fib[0] }, tone: c.sky[0] };
  }
  const R = rng(o.seed), cable = (y, w, haze, seed) => ww => { const col = v => mix(v, c.sky[1], haze), L2 = ww * 1.5, pts = range(9, j => [(j / 4 - 1) * L2, y + w * 0.16 * Math.sin(j * 1.1 + seed)]), f = taper(pts, w, w); fill(taper(pts, w * 1.12, w * 1.12), col(c.sky[0])); K.shaded(f, col(c.fib[0]), col(c.fib[1]), w * 0.04, w * 0.3, 0.6, 0.2); K.ctx.save(); f(); K.ctx.clip();
    for (let x = -L2; x < L2; x += w * 0.27) A(0.4, () => K.line([[x, y - w * 0.62], [x + w * 0.22, y, x, y + w * 0.62]], w * 0.085, col(c.fib[1]))); stip(null, col(c.fib[1]), Math.round(w * 22), [-L2, y - w / 2, 2 * L2, w], { a: 0.35, dx: 0.1, dy: 1.2 }); K.ctx.restore(); A(0.4, () => curve(pts.map(([x, yy]) => [x, yy - w * 0.34]), w * 0.07, c.fib[2])); for (let j = 0; j < 7; j++) fill(oval((j / 3 - 1) * L2 + 90 * Math.sin(seed * j), y + w * (0.36 - 0.2 * (j % 2)), w * 0.13, w * 0.045, 0.1), col("#6b3a78"), 0.9); };
  const pile = (Z, n, w, haze, gap, seed) => S(Z, (ww, h) => { K.ctx.rotate(tilt); const big = Math.hypot(ww, h); for (const i of range(n, i => i)) { const y = lerp(-big, big, (i + 0.5) / n) + 20 * Math.sin(i * 3 + seed); if (!gap || Math.abs(y - lay.hy) > gap) cable(y, w * (0.85 + 0.3 * rng(seed + i)()), haze, i + seed)(big); } });
  return { base: c.sky[0], layers: [base, pile(4.5, o.wide ? 15 : 22, 150, 0.55, 0, o.seed), pile(2, o.wide ? 11 : 15, 250, 0.22, o.wide ? 150 : 210, o.seed + 1),
    L(1.8, t => { K.ctx.rotate(tilt); for (let i = 0; i < 4; i++) { const u = (t * 0.1 + i / 4) % 1; glow(lerp(-1.3, 1.3, u) * Math.hypot(hw, hh), (i - 1.5) * 260, 300, c.light, 0.34 * Math.sin(Math.PI * u)); } }), floaters(o, 22, [c.light, c.fib[2]], 1.3, o.seed, [3, 8]),
    pile(1, o.wide ? 5 : 6, 400, 0, o.wide ? 420 : 620, o.seed + 2), S(0.8, (w, h) => { K.ctx.rotate(tilt); const y = o.wide ? 400 : 640; pipe([[-w * 1.4, y], [-w * 0.5, y + 50], [0, y - 20], [w * 0.5, y + 40], [w * 1.4, y]], 34, "#f2a56a", "#9a5230", 0.35); }), near(o, [c.fib[1], c.sky[0]], o.seed)],
  door: { ...o.door, rim: "tissue", col: c.fib[0] }, tone: c.sky[0] };
};
})();
