/* Drawing core. Every frame is a pure function of its time. Light comes from the upper left.
 * ctx can be a real canvas or a "dry" one that only tracks positions, so the checks can read every frame without painting.
 * Everything that matters to the checks (text, objects, lines, molecules, sets) is recorded with its real place and opacity. */
(() => {
const K = window.K = {};
K.C = { blue: "#23b1dc", green: "#95ca5b", off: "#f2f1f0", hi: "#ffd83d", mark: "#23b1dc", ink: "#0b2430", slate: "#36566b", slate2: "#4c7187",
  mint: "#a9e2cf", coral: "#d9675f", coralD: "#a94640", deep: "#0a2c40", note: "#051a2a" };
const TAU = K.TAU = Math.PI * 2;
const clamp = K.clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
K.lerp = (a, b, p) => a + (b - a) * p;
const sm = K.sm = x => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };
K.pr = (t, a, d) => sm((t - a) / d);
K.back = (x, s = 1.1) => { x = clamp(x); const y = x - 1; return 1 + (s + 1) * y * y * y + s * y * y; };
K.rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
K.hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
K.T = 1; K.W = 1080; K.H = 1920;
/* natural movement: whole cycles over the video, about `sec` seconds each, so a Short's last frame meets its first */
K.cyc = (t, sec, ph = 0) => Math.sin(TAU * (Math.max(1, Math.round(K.T / sec)) * t / K.T + ph));

/* ---------- canvas, dry canvas and recorder */
let ctx = null, measure = null, depth = 0, layerA = 1;
const POOL = [];
K.rec = null;
Object.defineProperty(K, "ctx", { get: () => ctx });
class Dry {
  constructor() { this.m = [1, 0, 0, 1, 0, 0]; this.st = []; this.globalAlpha = 1; this.font = "10px Brand"; this.shadowBlur = 0; this.dry = true; }
  save() { this.st.push([this.m.slice(), this.globalAlpha, this.font, this.shadowBlur]); }
  restore() { const s = this.st.pop(); if (s) [this.m, this.globalAlpha, this.font, this.shadowBlur] = s; }
  setTransform(a, b, c, d, e, f) { this.m = typeof a === "object" ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, f]; }
  getTransform() { const [a, b, c, d, e, f] = this.m; return { a, b, c, d, e, f }; }
  transform(a, b, c, d, e, f) { const m = this.m; this.m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(r) { this.transform(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0); }
  createLinearGradient() { return { addColorStop() {} }; }
  createRadialGradient() { return { addColorStop() {} }; }
}
for (const k of ["beginPath", "closePath", "moveTo", "lineTo", "bezierCurveTo", "quadraticCurveTo", "arc", "ellipse", "rect", "roundRect", "fill", "stroke", "clip", "fillRect", "clearRect", "drawImage", "setLineDash", "fillText", "strokeText"]) Dry.prototype[k] = () => {};
K.useCanvas = c => { ctx = c; };
K.newDry = () => new Dry();
K.textW = (s, size, w = 700) => { measure = measure || document.createElement("canvas").getContext("2d"); measure.font = `${w} 100px Brand`; return measure.measureText(s).width * size / 100; };
K.alpha = () => ctx.globalAlpha * layerA;
const pt = K.pt = (x, y) => { const m = ctx.getTransform(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; };
const sc = K.scaleNow = () => { const m = ctx.getTransform(); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)); };
K.box = (x, y, w, h) => { const q = [pt(x, y), pt(x + w, y), pt(x, y + h), pt(x + w, y + h)], xs = q.map(p => p[0]), ys = q.map(p => p[1]), X = Math.min(...xs), Y = Math.min(...ys); return { x: X, y: Y, w: Math.max(...xs) - X, h: Math.max(...ys) - Y }; };
K.part = undefined;                                        // during a scene change, how much of the frame this place fills
K.cur = null;                                              // which shot is being drawn, so the checks can tell shots apart
K.log = o => { if (K.rec && (o.a === undefined || Math.max(o.a, o.seen ?? 0) > 0.004)) { if (K.cur !== null) o.sh = K.cur; if (K.part !== undefined) o.part = K.part; K.rec.push(o); } };

/* ---------- painting helpers */
K.A = (a, fn) => { if (a <= 0.004) return; ctx.save(); ctx.globalAlpha *= clamp(a); fn(); ctx.restore(); };
/* the whole object fades as one layer, so nothing hidden shows through. box = [x, y, half width, half height] in local units */
const G = K.G = (a, fn, box, mask) => {
  a = clamp(a); if (a * ctx.globalAlpha <= 0.004) return;
  if (ctx.dry) { ctx.save(); ctx.globalAlpha *= a; fn(); ctx.restore(); return; }
  a *= ctx.globalAlpha;
  if (a >= 0.998 && !mask) return fn();
  const m = ctx.getTransform(), W = K.W, H = K.H; let x0 = 0, y0 = 0, x1 = W, y1 = H;
  if (box) {
    const b = K.box(box[0] - box[2], box[1] - box[3], 2 * box[2], 2 * box[3]);
    x0 = Math.max(0, Math.floor(b.x) - 2); x1 = Math.min(W, Math.ceil(b.x + b.w) + 2); y0 = Math.max(0, Math.floor(b.y) - 2); y1 = Math.min(H, Math.ceil(b.y + b.h) + 2);
    if (x1 <= x0 || y1 <= y0) return;
  }
  if (!POOL[depth]) { const c = document.createElement("canvas"); c.width = W; c.height = H; POOL[depth] = c.getContext("2d", { willReadFrequently: true }); }
  const up = ctx, o = POOL[depth++], keep = layerA; ctx = o; layerA *= a;
  try {
    o.save(); o.setTransform(1, 0, 0, 1, 0, 0); o.globalAlpha = 1; o.globalCompositeOperation = "source-over";
    o.beginPath(); o.rect(x0, y0, x1 - x0, y1 - y0); o.clip(); o.clearRect(x0, y0, x1 - x0, y1 - y0); o.setTransform(m);
    fn(); if (mask) { o.save(); o.globalAlpha = 1; o.globalCompositeOperation = "destination-out"; mask(); o.restore(); }
  } finally { o.restore(); ctx = up; depth--; layerA = keep; }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = a; ctx.drawImage(o.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0); ctx.restore();
};
K.at = (x, y, s, r, fn) => { ctx.save(); ctx.translate(x, y); if (r) ctx.rotate(r); if (s !== 1) ctx.scale(s, s); fn(); ctx.restore(); };
K.rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
const circ = K.circ = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, TAU); };
K.oval = (x, y, a, b, r = 0) => { ctx.beginPath(); ctx.ellipse(x, y, a, b, r, 0, TAU); };
K.fill = (c, a = 1) => K.A(a, () => { ctx.fillStyle = c; ctx.fill(); });
const trace = pts => pts.forEach((p, i) => i ? (p.length === 6 ? ctx.bezierCurveTo(...p) : p.length === 4 ? ctx.quadraticCurveTo(...p) : ctx.lineTo(...p)) : ctx.moveTo(...p));
/* points: [x, y] is a straight line, [4 numbers] a quadratic curve, [6 numbers] a cubic curve */
K.line = (pts, w, c, o = {}) => { ctx.save(); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = o.cap || "round"; ctx.lineJoin = "round"; ctx.beginPath(); trace(pts); if (o.close) ctx.closePath(); ctx.stroke(); ctx.restore(); };
K.path = pts => () => { ctx.beginPath(); trace(pts); ctx.closePath(); };
/* fill a path, darken its lower right and lift its upper left: one light for everything */
K.shaded = (path, base, dark, dx, dy, k = 0.5, hi = 0.16) => {
  if (ctx.dry) return; if (K.LOCK?.on && K.LOCK.dim < 0.99) { k *= 0.5; hi = 0; }   // places are flatter than their subject: half the shade, no light edge
  ctx.save(); path(); ctx.fillStyle = base; ctx.fill(); ctx.clip();
  const cut = (x, y, col, al) => {
    ctx.save(); ctx.globalAlpha *= al; ctx.fillStyle = col; ctx.beginPath(); ctx.rect(-1e4, -1e4, 2e4, 2e4); ctx.translate(x, y);
    const bp = ctx.beginPath; ctx.beginPath = () => {}; try { path(); } finally { ctx.beginPath = bp; } ctx.fill("evenodd"); ctx.restore();
  };
  cut(-dx, -dy, dark, k); if (hi) cut(dx * 0.42, dy * 0.42, "#fff", hi);
  ctx.restore();
};
K.ball = (x, y, r, base, dark) => {
  if (r <= 0 || ctx.dry) return;
  ctx.save(); circ(x, y, r); ctx.fillStyle = base; ctx.fill(); ctx.clip();
  ctx.save(); ctx.globalAlpha *= 0.5; ctx.fillStyle = dark; ctx.beginPath(); ctx.rect(x - 2 * r, y - 2 * r, 4 * r, 4 * r); ctx.moveTo(x - r * 0.3 + r * 1.08, y - r * 0.3); ctx.arc(x - r * 0.3, y - r * 0.3, r * 1.08, 0, TAU, true); ctx.fill("evenodd"); ctx.restore();
  ctx.globalAlpha *= 0.45; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(x - r * 0.42, y - r * 0.5, r * 0.24, r * 0.13, -0.7, 0, TAU); ctx.fill(); ctx.restore();
};
/* a tube: dark edge, body, one soft light along its upper left */
K.tube = (pts, w, base, dark, o = {}) => {
  K.line(pts, w, dark, o); K.line(pts, w * 0.84, base, o);
  if (o.hi !== 0) { ctx.save(); ctx.translate(-w * 0.13, -w * 0.15); K.A(o.hi || 0.3, () => K.line(pts, w * 0.15, "#fff", o)); ctx.restore(); }
};
K.bez = (p, s) => { const u = 1 - s, a = u * u * u, b = 3 * u * u * s, c = 3 * u * s * s, d = s * s * s; return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]]; };

/* ---------- text: always drawn from a large sprite, because fillText snaps to whole pixels and moving letters would shake */
/* every string that's painted on a frame, for the list of on-screen words. Text drawn in any other way is caught as well */
K.ink = null; let allow = false;
K.inked = (s, a = 1) => { if (K.ink && s && a > 0.02) K.ink.push(String(s)); };
K.letters = fn => { const was = allow; allow = true; try { return fn(); } finally { allow = was; } };
const PAINTS = []; K.strays = PAINTS;
for (const fn of ["fillText", "strokeText"]) { const real = CanvasRenderingContext2D.prototype[fn]; CanvasRenderingContext2D.prototype[fn] = function (s, ...a) { if (!allow) PAINTS.push(String(s)); return real.call(this, s, ...a); }; }
const SPR = new Map();
function sprite(str, size, color, w) {
  const base = Math.max(64, Math.ceil(size * 1.5)), tw = K.textW(str, base, w);
  if (ctx.dry) return { tw, base };
  const id = `${str}|${base}|${w}|${color}`; let q = SPR.get(id); if (q) return q;
  if (SPR.size > 400) SPR.clear();
  const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = Math.ceil(tw + base * 0.5); c.height = Math.ceil(base * 1.6);
  g.font = `${w} ${base}px Brand`; g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; K.letters(() => g.fillText(str, c.width / 2, c.height / 2));
  q = { c, tw, base }; SPR.set(id, q); return q;
}
/* y is the middle of the line. o: align, weight, id, role, bg (the box colour behind it), on (the object it is printed on), group, shadow */
K.placeWords = 1;                                          // during a carried change, how much of the old place's own words still shows
K.text = (str, x, y, size, color, o = {}) => { const go = () => (K.LOCK.on ? K.unlocked(() => textNow(str, x, y, size, color, o)) : textNow(str, x, y, size, color, o)); if (K.placeWords >= 1) return go(); let w = 0; K.A(K.placeWords, () => { w = go(); }); return w; };   // words keep their own colours
const textNow = (str, x, y, size, color, o) => {
  if (!str) return 0;
  const w = o.weight || 700, q = sprite(str, size, color, w), k = size / q.base, tw = q.tw * k, cx = o.align === "left" ? x + tw / 2 : o.align === "right" ? x - tw / 2 : x;
  const b = K.box(cx - tw / 2, y - size * 0.42, tw, size * 0.84);
  if (!o.quiet && o.shadow) K.halo({ rows: [str], size, weight: w, w: tw, h: size, align: "center" }, cx, y, 0.82, K.placeTone);
  if (!o.quiet) {
    K.log({ k: "text", s: str, id: o.id || str, role: o.role || "label", size: size * sc(), a: K.alpha(), color, bg: o.bg || null, on: o.on || null, group: o.group || null, ...b });
    if (K.onPlain && !ctx.dry && !o.bg) K.onPlain(b, color, size * sc());
  }
  if (ctx.dry) return tw;
  if (K.still) PAINTS.push(str); else K.inked(str, K.alpha() * (color === null ? 0 : 1));
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  if (o.shadow) { ctx.shadowColor = "rgba(0,12,22,.7)"; ctx.shadowBlur = size * 0.22 * sc(); ctx.shadowOffsetY = size * 0.06 * sc(); }
  ctx.drawImage(q.c, cx - q.c.width * k / 2, y - q.c.height * k / 2, q.c.width * k, q.c.height * k); ctx.restore(); if (!o.quiet) { K.drawnBoxes?.push(b); if (K.onDrawn) K.onDrawn(str, b); } return tw;
};
/* break text into at most `lines` balanced rows at the largest size that fits; ok is false when even the smallest size doesn't */
K.fit = (str, maxW, lines, sizes, w = 700) => {
  const words = str.split(/\s+/);
  const wrap = (size, width) => { const rows = [[]]; for (const x of words) { const r = rows.at(-1); if (r.length && K.textW([...r, x].join(" "), size, w) > width) rows.push([x]); else r.push(x); } return rows.map(r => r.join(" ")); };
  for (let size = sizes[0]; size >= sizes[1]; size -= 2) {
    const rows = wrap(size, maxW); if (rows.length > lines || rows.some(r => K.textW(r, size, w) > maxW)) continue;
    let lo = maxW * 0.2, hi = maxW;                        // the narrowest width with the same number of rows: balanced lines
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2, q = wrap(size, mid); if (q.length <= rows.length && q.every(r => K.textW(r, size, w) <= mid + 0.5)) hi = mid; else lo = mid; }
    const best = wrap(size, hi + 0.5); return { ok: true, size, rows: best, w: Math.max(...best.map(r => K.textW(r, size, w))) };
  }
  const rows = wrap(sizes[1], maxW); return { ok: false, size: sizes[1], rows, w: Math.max(...rows.map(r => K.textW(r, sizes[1], w))) };
};

/* ---------- molecules: exact structures, one size, no glow, and they fade whole */
K.MOL_R = 17;
const EL = { C: ["#ffd83d", "#a97a08"], O: ["#23b1dc", "#0d5f82"], H: ["#f2f1f0", "#93a7ae"] };
K.MOLS = {                                                 // atoms: [element, x, y] in carbon radii; bonds: [from, to, order]
  "carbon-dioxide": { atoms: [["O", -2.05, 0], ["C", 0, 0], ["O", 2.05, 0]], bonds: [[0, 1, 2], [1, 2, 2]] },
  "water-molecule": { atoms: [["O", 0, 0], ["H", -1.12, 0.87], ["H", 1.12, 0.87]], bonds: [[0, 1, 1], [0, 2, 1]] },
  oxygen: { atoms: [["O", -1.02, 0], ["O", 1.02, 0]], bonds: [[0, 1, 2]] },
};
const SIZE = { C: 1, O: 0.93, H: 0.62 };
K.molecule = (type, x, y, r, ang = 0, o = {}) => K.unlocked(() => molecule(type, x, y, r, ang, o));   // atoms keep their own colours: gold is only for carbon
const molecule = (type, x, y, r, ang, o) => {
  const M = K.MOLS[type], cs = Math.cos(ang), sn = Math.sin(ang), P = M.atoms.map(a => [x + (a[1] * cs - a[2] * sn) * r, y + (a[1] * sn + a[2] * cs) * r]);
  G((o.a ?? 1) * (K.molFade ?? 1), () => {   /* molFade: a shot that needs a scale note shows its molecules only while the note does */
    const s = sc();
    K.log({ k: "mol", type, set: o.set || null, r: r * s, a: K.alpha(), glow: ctx.shadowBlur || 0, atoms: M.atoms.map((a, i) => { const q = pt(...P[i]); return { el: a[0], x: q[0], y: q[1], r: SIZE[a[0]] * r * s }; }), bonds: M.bonds });
    for (const [i, j, n] of M.bonds) {
      const [x1, y1] = P[i], [x2, y2] = P[j], d = Math.hypot(x2 - x1, y2 - y1) || 1, ox = -(y2 - y1) / d * r * 0.24, oy = (x2 - x1) / d * r * 0.24;
      for (const k of n === 2 ? [-1, 1] : [0]) K.line([[x1 + k * ox, y1 + k * oy], [x2 + k * ox, y2 + k * oy]], r * (n === 2 ? 0.2 : 0.28), "#c9dde2");
    }
    for (const i of [...M.atoms.keys()].sort((a, b) => SIZE[M.atoms[a][0]] - SIZE[M.atoms[b][0]])) {
      const el = M.atoms[i][0], R = SIZE[el] * r; K.ball(P[i][0], P[i][1], R, ...EL[el]);
      if (!o.plain) K.text(el, P[i][0], P[i][1] + R * 0.06, R * 0.95, "#06222f", { weight: 800, quiet: true });
    }
    if (M.brackets) {                                      // an ion: brackets round it and its charge
      const [bw, bh] = M.brackets.map(v => v * r), c = ctx; c.save(); c.strokeStyle = "#f2f1f0"; c.lineWidth = r * 0.17; c.lineCap = "round"; c.lineJoin = "round";
      for (const s of [-1, 1]) { c.beginPath(); c.moveTo(x + s * (bw - r * 0.5), y - bh); c.lineTo(x + s * bw, y - bh); c.lineTo(x + s * bw, y + bh); c.lineTo(x + s * (bw - r * 0.5), y + bh); c.stroke(); }
      c.beginPath(); c.moveTo(x + bw + r * 0.35, y - bh); c.lineTo(x + bw + r * 1.05, y - bh); c.stroke(); c.restore();
    }
  }, [x, y, r * 4.4, r * 4.4]);
};
})();
