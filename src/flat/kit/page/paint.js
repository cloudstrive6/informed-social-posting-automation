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
P.sprite = (key, hw, hh, paint, o = {}) => { if (K.ctx.dry) return null; let s = SPR.get(key); if (!s) { if (SPR.size > 160) SPR.clear(); s = P.still(hw, hh, paint, { grain: 0, ...o }); SPR.set(key, s); } return s; };
P.stamp = (s, x, y, k, rot = 0, a = 1) => { const c = K.ctx; if (!s || c.dry || a <= 0.004) return; c.save(); c.globalAlpha *= a; c.translate(x, y); if (rot) c.rotate(rot); c.scale(k, k); P.put(s); c.restore(); };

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
