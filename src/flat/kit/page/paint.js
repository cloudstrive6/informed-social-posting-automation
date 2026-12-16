/* Painting helpers for the worlds: smooth shapes, stippled shading, soft light, and still layers that are painted once.
 * Everything uses fixed seeds, so every page paints exactly the same picture. Light always comes from the upper left. */
(() => {
const P = K.P = {}, { TAU, clamp, lerp } = K;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
/** mix two #rrggbb colours */
P.mix = (a, b, p) => { const x = hex(a), y = hex(b); return "#" + x.map((v, i) => Math.round(lerp(v, y[i], clamp(p))).toString(16).padStart(2, "0")).join(""); };
P.rgba = (c, a) => `rgba(${hex(c).join(",")},${a})`;
P.ramp = (cols, p) => { const x = clamp(p) * (cols.length - 1), i = Math.min(cols.length - 2, Math.floor(x)); return P.mix(cols[i], cols[i + 1], x - i); };
P.range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/** a smooth line through points (Catmull-Rom). It only adds to the current path */
P.through = (pts, close = false, move = true) => {
  const c = K.ctx, n = pts.length, at = i => (close ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  if (move) c.moveTo(...pts[0]); else c.lineTo(...pts[0]);
  for (let i = 0; i < (close ? n : n - 1); i++) {
    const a = at(i - 1), b = at(i), d = at(i + 1), e = at(i + 2);
    c.bezierCurveTo(b[0] + (d[0] - a[0]) / 6, b[1] + (d[1] - a[1]) / 6, d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6, d[0], d[1]);
  }
  if (close) c.closePath();
};
P.blob = pts => () => { K.ctx.beginPath(); P.through(pts, true); };
P.poly = pts => () => { K.ctx.beginPath(); pts.forEach((p, i) => K.ctx[i ? "lineTo" : "moveTo"](...p)); K.ctx.closePath(); };
P.rr = (x, y, w, h, r) => () => { K.ctx.beginPath(); K.ctx.roundRect(x, y, w, h, r); };
P.oval = (x, y, a, b, r = 0) => () => { K.ctx.beginPath(); K.ctx.ellipse(x, y, a, b, r, 0, TAU); };
/** round, uneven blob */
P.lump = (x, y, rx, ry, wob, seed, n = 9, rot = 0) => P.blob(P.range(n, i => {
  const a = i / n * TAU, q = 1 + wob * Math.sin(a * 2 + seed) + wob * 0.7 * Math.sin(a * 3 - seed * 1.7), X = Math.cos(a) * rx * q, Y = Math.sin(a) * ry * q;
  return [x + X * Math.cos(rot) - Y * Math.sin(rot), y + X * Math.sin(rot) + Y * Math.cos(rot)];
}));
/** ground: a curve across the frame (points left to right), filled down to `bottom` */
P.ground = (pts, bottom) => () => { const c = K.ctx; c.beginPath(); P.through(pts); c.lineTo(pts.at(-1)[0], bottom); c.lineTo(pts[0][0], bottom); c.closePath(); };
P.curve = (pts, w, col, o = {}) => { const c = K.ctx; c.save(); c.beginPath(); P.through(pts, o.close); c.lineWidth = w; c.strokeStyle = col; c.lineCap = o.cap || "round"; c.lineJoin = "round"; c.stroke(); c.restore(); };
/** a soft tube along a curve: edge, body and one light */
P.pipe = (pts, w, base, dark, hi = 0.3, o = {}) => {
  P.curve(pts, w, dark, o); P.curve(pts.map(([x, y]) => [x - w * 0.03, y - w * 0.04]), w * 0.8, base, o);
  if (hi) K.A(hi, () => P.curve(pts.map(([x, y]) => [x - w * 0.16, y - w * 0.18]), w * 0.14, "#ffffff", o));
};

const stops = (g, list) => { list.forEach((s, i) => (Array.isArray(s) ? g.addColorStop(s[0], s[1]) : g.addColorStop(i / (list.length - 1), s))); return g; };
P.lin = (x0, y0, x1, y1, list) => stops(K.ctx.createLinearGradient(x0, y0, x1, y1), list);
/* the same colours in n flat bands: a lit surface in the flat look, with no smooth falloff (hex colours only) */
P.steps = (x0, y0, x1, y1, list, n = 5) => { const g = K.ctx.createLinearGradient(x0, y0, x1, y1), at = u => { const f = u * (list.length - 1), i = Math.min(list.length - 2, Math.floor(f)); return P.mix(list[i], list[i + 1], f - i); }; for (let k = 0; k < n; k++) { const col = at(k / (n - 1)); g.addColorStop(k / n, col); g.addColorStop((k + 1) / n, col); } return g; };
P.rad = (x, y, r0, r1, list) => stops(K.ctx.createRadialGradient(x, y, r0, x, y, r1), list);
P.glow = (x, y, r, col, a) => { return;   /* the look card: flat shapes, no glow */
  const c = K.ctx; if (c.dry || a <= 0.003) return;
  c.save(); c.fillStyle = P.rad(x, y, 0, r, P.range(10, i => [i / 9, P.rgba(col, i === 9 ? 0 : +(a * (Math.exp(-4.6 * (i / 9) ** 2) - 0.01)).toFixed(4))])); c.fillRect(x - r, y - r, 2 * r, 2 * r); c.restore();
};
/** light along a horizon: wide and low, so it can't be taken for a sun or a moon */
P.dawn = (x, y, col, a, rx = 1500, ry = 330) => { const c = K.ctx; c.save(); c.translate(x, y); c.scale(rx / 400, ry / 400); P.glow(0, 0, 400, col, a); c.restore(); };
/** soft shafts of light from the upper left */
P.shafts = (x, y, len, col, a, n = 4, seed = 1) => { return;   /* no light rays */ const R = K.rng(seed), c = K.ctx; for (let i = 0; i < n; i++) { const w = 60 + 110 * R(), off = (i - n / 2) * 210 + 60 * R(), k = 0.5 + 0.15 * R(); c.save(); c.globalAlpha *= a * (0.5 + 0.5 * R()); c.beginPath(); c.moveTo(x + off, y); c.lineTo(x + off + w, y); c.lineTo(x + off + w * 2.2 + len * k, y + len); c.lineTo(x + off + len * k - w * 0.3, y + len); c.closePath(); c.fillStyle = P.lin(x, y, x + len * k, y + len, [P.rgba(col, 0.9), P.rgba(col, 0)]); c.fill(); c.restore(); } };
P.fill = (path, c, a = 1) => { path(); K.fill(c, a); };

/** dots that gather towards the shaded side of a shape, like a soft dry brush. box: [x, y, w, h] */
P.stip = (path, col, n, [x, y, w, h], o = {}) => { return;   /* no texture */
  const c = K.ctx; if (c.dry) return;
  const R = K.rng(o.seed || 7), dx = o.dx ?? 0.6, dy = o.dy ?? 0.8, s = o.size || 2.6;
  c.save(); if (path) { path(); c.clip(); } c.globalAlpha *= o.a ?? 0.3; c.fillStyle = col; c.beginPath();
  for (let i = 0; i < n; i++) { const u = R(), v = R(), k = (u - 0.5) * dx + (v - 0.5) * dy + 0.5; if (R() > clamp(k) ** (o.pow || 2.2)) continue; const q = s * (0.5 + R()); c.rect(x + u * w, y + v * h, q, q); }
  c.fill(); c.restore();
};
/** a solid shape: flat colour, one shaded side, one light edge and a little stipple */
P.form = (path, base, dark, d, box, o = {}) => { K.shaded(path, base, dark, d, d, o.k ?? 0.5, o.hi ?? 0.16); if (box) P.stip(path, o.st || dark, o.n || Math.min(2600, Math.round(box[2] * box[3] / 70)), box, { a: 0.28, ...o }); };
P.block = (x, y, w, h, r, base, dark, d = 10, o = {}) => P.form(P.rr(x, y, w, h, r), base, dark, d, o.n === 0 ? null : [x, y, w, h], o);

/* ---------- still layers: painted once onto their own canvas, with a fine grain, then moved by the camera */
const grain = () => {
  if (P.tile) return P.tile; const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), im = g.createImageData(256, 256), R = K.rng(77);
  for (let i = 0; i < im.data.length; i += 4) { im.data[i] = im.data[i + 1] = im.data[i + 2] = R() < 0.5 ? 0 : 255; im.data[i + 3] = Math.floor(R() * 14); }
  g.putImageData(im, 0, 0); return (P.tile = c);
};
/** hw, hh: half the size of the area to paint. res: pixels per unit. The result is drawn centred on 0,0 */
P.still = (hw, hh, paint, o = {}) => {
  const res = o.res || 1, make = () => { const c = document.createElement("canvas"); c.width = Math.ceil(hw * 2 * res); c.height = Math.ceil(hh * 2 * res); return c; };
  const c = make(), g = c.getContext("2d", { willReadFrequently: true }), keep = K.ctx, rec = K.rec, W = K.W, H = K.H, inside = K.still;
  K.rec = null; K.useCanvas(g); K.W = c.width; K.H = c.height; K.still = true;   // words are never painted into a still layer
  try {
    g.scale(res, res); g.translate(hw, hh); g.lineJoin = "round"; paint(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
    if (false) {   /* no grain */ g.globalCompositeOperation = "source-atop"; g.fillStyle = g.createPattern(grain(), "repeat"); g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = "source-over"; }
  } finally { K.W = W; K.H = H; K.useCanvas(keep); K.rec = rec; K.still = inside; }
  if (!o.blur) return { c, hw, hh };
  const b = make(), f = b.getContext("2d", { willReadFrequently: true }); f.filter = `blur(${o.blur * res}px)`; f.drawImage(c, 0, 0); return { c: b, hw, hh };
};
P.put = b => { const c = K.ctx; if (c.dry) return; c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "low"; c.drawImage(b.c, -b.hw, -b.hh, 2 * b.hw, 2 * b.hh); };
/** small pictures used many times (blood cells, leaves), painted once per key */
const SPR = new Map();
P.sprite = (key, hw, hh, paint, o = {}) => { if (K.ctx.dry) return null; key = `${K.LOCK.on ? K.LOCK.dim : "raw"}|${key}`; let s = SPR.get(key); if (!s) { if (SPR.size > 160) SPR.clear(); s = P.still(hw, hh, paint, { grain: 0, ...o }); SPR.set(key, s); } return s; };
P.stamp = (s, x, y, k, rot = 0, a = 1) => { const c = K.ctx; if (!s || c.dry || a <= 0.004) return; c.save(); c.globalAlpha *= a; c.translate(x, y); if (rot) c.rotate(rot); c.scale(k, k); P.put(s); c.restore(); };

/* ---------- the channel palette. Every colour that a place, a scene change or an object paints is locked to it while K.LOCK.on is set:
 * its hue picks one of five ramps made only of palette colours, and its lightness picks the step, scaled by K.LOCK.dim (far layers are darker).
 * Words, captions, the logo and molecules are painted unlocked, so their own colours stay exact. Gold is never in a ramp: it is only for carbon */
const PAL = K.PALETTE = { ink0: "#06182a", ink1: "#0a2c40", ink2: "#0d4148", blue: "#23b1dc", green: "#95ca5b", off: "#f2f1f0", coral: "#d9675f", coralD: "#a94640", slate: "#36566b", slate2: "#4c7187", mint: "#a9e2cf" };
const RAMP = { cool: [PAL.ink0, PAL.ink1, PAL.slate, PAL.slate2, PAL.off], teal: [PAL.ink0, PAL.ink2, PAL.mint, PAL.off], blue: [PAL.ink0, PAL.ink1, PAL.blue, PAL.off], green: [PAL.ink0, PAL.ink2, PAL.green, PAL.off], warm: [PAL.ink0, PAL.coralD, PAL.coral, PAL.off] };
/* the variants: what violet and magenta become. One variant for the whole video, from its seed */
K.VARIANTS = [{ violet: "cool", pink: "warm" }, { violet: "blue", pink: "warm" }, { violet: "teal", pink: "cool" }];
const LOCK = K.LOCK = { on: false, dim: 1, variant: 0 };
const lstar = rgb => { const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }), y = 0.2126 * r + 0.7152 * g + 0.0722 * b; return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; };
const STEPS = Object.fromEntries(Object.entries(RAMP).map(([k, cols]) => [k, P.range(97, i => { const c = P.ramp(cols, i / 96); return { c, L: lstar(hex(c)) }; })]));
const parse = s => {
  s = s.trim().toLowerCase(); let m;
  if (s[0] === "#") { if (s.length === 4) return { rgb: [1, 2, 3].map(i => parseInt(s[i] + s[i], 16)), a: 1 }; if (s.length >= 7) return { rgb: hex(s.slice(0, 7)), a: s.length === 9 ? parseInt(s.slice(7, 9), 16) / 255 : 1 }; }
  if ((m = /^rgba?\(([^)]+)\)$/.exec(s))) { const v = m[1].split(",").map(x => parseFloat(x)); return { rgb: v.slice(0, 3).map(x => Math.round(x)), a: v.length > 3 ? v[3] : 1 }; }
  if (s === "white") return { rgb: [255, 255, 255], a: 1 }; if (s === "black") return { rgb: [0, 0, 0], a: 1 };
  return null;
};
/** which ramp a colour belongs to */
K.family = rgb => {
  const [r, g, b] = rgb, mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn, v = K.VARIANTS[LOCK.variant] || K.VARIANTS[0];
  if (c < 24 || (mx < 70 && c < 40)) return "cool";
  let h = mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4; h = (h * 60 + 360) % 360;
  if (h >= 345 || h < 42) return "warm"; if (h < 75) return "cool";              // yellow and cream never become gold, which is only for carbon
  if (h < 160) return "green"; if (h < 196) return "teal"; if (h < 252) return "blue"; if (h < 300) return v.violet; return v.pink;
};
const CACHE = new Map(), OWN = new Set(Object.values(PAL));
/** the palette colour for any CSS colour, at the current dim. Cached by the exact dim, so nothing depends on what was drawn before */
K.lock = (s, dim = LOCK.dim) => {
  const key = `${LOCK.variant}|${dim}|${s}`; let out = CACHE.get(key); if (out) return out;
  const q = parse(String(s)); if (!q) return s;
  if (dim >= 0.95 && OWN.has(String(s).toLowerCase().slice(0, 7))) return s;   // the palette's own colours stay exactly as they are
  const near = (list, want) => list.reduce((b, x) => (Math.abs(x.L - want) < Math.abs(b.L - want) ? x : b), list[0]), fam = dim < 0.5 ? "cool" : K.family(q.rgb), want = Math.min(93, lstar(q.rgb) * dim);
  let c = near(STEPS[fam], want).c; if (fam !== "cool" && dim < 0.95) c = P.mix(c, near(STEPS.cool, want).c, dim < 0.72 ? 0.5 : 0.32);   // the place keeps only part of its hue, so the ink-teal leads and the subject's own colour stands out
  out = q.a >= 0.999 ? c : P.rgba(c, +q.a.toFixed(3)); if (CACHE.size > 20000) CACHE.clear(); CACHE.set(key, out); return out;
};
/** run fn with the palette lock on (at a dim) or off, and put it back afterwards */
K.locked = (dim, fn) => { const was = [LOCK.on, LOCK.dim]; LOCK.on = true; LOCK.dim = dim; try { return fn(); } finally { [LOCK.on, LOCK.dim] = was; } };
K.unlocked = fn => { const was = LOCK.on; LOCK.on = false; try { return fn(); } finally { LOCK.on = was; } };
/** how bright a layer may be: far layers sink into the ink (below 0.5 they also lose their hue), the subject's own depth stays bright */
K.depthDim = Z => (Z >= 6 ? 0.36 : Z >= 3 ? 0.46 : Z >= 1.5 ? 0.6 : Z >= 0.9 ? 0.8 : 0.45);
if (typeof CanvasRenderingContext2D !== "undefined") {
  const proto = CanvasRenderingContext2D.prototype;
  for (const k of ["fillStyle", "strokeStyle", "shadowColor"]) { const d = Object.getOwnPropertyDescriptor(proto, k); Object.defineProperty(proto, k, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, LOCK.on && typeof v === "string" ? K.lock(v) : v); } }); }
  const stop = CanvasGradient.prototype.addColorStop; CanvasGradient.prototype.addColorStop = function (o, c) { return stop.call(this, o, LOCK.on && typeof c === "string" ? K.lock(c) : c); };
}
P.clearSprites = () => SPR.clear();

/** floating specks that a layer carries with it. Returns a function of time */
P.motes = (n, hw, hh, cols, seed, size = [2, 6]) => {
  const R = K.rng(seed), q = P.range(n, () => ({ x: (R() * 2 - 1) * hw, y: (R() * 2 - 1) * hh, r: lerp(size[0], size[1], R() ** 2), c: cols[Math.floor(R() * cols.length)], a: 0.25 + 0.5 * R(), s: 3 + R() * 5, p: R() * TAU, up: 4 + R() * 14 }));
  return t => {
    const c = K.ctx; if (c.dry) return; c.save(); const g = c.globalAlpha, span = 2 * hh + 40;
    for (const m of q) {
      const y = ((m.y - m.up * t + hh + 20) % span + span) % span - hh - 20;
      c.globalAlpha = g * m.a * clamp((hh + 20 - Math.abs(y)) / 60) * (0.7 + 0.3 * Math.sin(t * TAU / m.s + m.p)); c.fillStyle = m.c; c.beginPath(); c.arc(m.x + 16 * Math.sin(t / m.s * 3 + m.p), y, m.r, 0, TAU); c.fill();
    }
    c.restore();
  };
};
})();
