/* Scene changes. Each one carries something from the story into the next place, and both places are full-screen, so the frame is never empty.
 *   doors     the camera goes into a part of this place, and the next place is inside it. Or it comes back out of one
 *   glides    a cell, vessel, drop or magnifying glass glides in, and the next place is already visible inside it as it grows
 *   passers   cells, a fold of tissue, a vessel, a nerve, a page or water sweeps past, with the next place right behind it
 * Fixed code chooses the change. The planner never does. */
(() => {
const { P, C, TAU, clamp, lerp, sm, rng, A, circ } = K, { mix, range, lump, blob, curve, fill, form, oval, block, poly } = P;
const TOPIC = new Set(["kitchen", "desk", "consult", "help", "bedroom", "shelf", "lab", "calendar-pages", "path", "landmark", "space"]);
K.BODY = { has: n => !TOPIC.has(n) };
K.CHANGES = {
  out: { door: "out", carry: true, out: true, says: "the camera pulls back out of the next shot's own subject: the old place shrinks into it" },
  carry: { door: "into", carry: true, says: "the outgoing shot's own main subject carries the change: the camera goes into it, and the next place is already inside it" },
  "into-part": { door: "into", says: "the camera goes into an organ or cell, and the next place is inside it" },
  "out-of-part": { door: "out", says: "the camera pulls back out of an organ or cell" },
  "through-lens": { door: "into", says: "the camera goes through the microscope, or the study's magnifying glass" },
  "through-arch": { door: "into", says: "the camera flies through a stone arch" },
  "cell-carries": { glide: "cell", calm: true, says: "one large cell glides in, with the next place inside it" },
  "along-vessel": { glide: "vessel", says: "the camera goes along a blood vessel into the next place" },
  "tissue-opens": { glide: "tissue", calm: true, says: "a soft ring of tissue opens, with the next place behind it" },
  "drop-carries": { glide: "drop", calm: true, says: "a drop of water glides in, with the next place inside it" },
  "glass-carries": { glide: "lens", calm: true, says: "a magnifying glass glides in, with the next place inside it" },
  "red-cells": { pass: 1, says: "a crowd of red blood cells sweeps past" },
  cells: { pass: 1, says: "plain slanted bands in the two places' colours sweep past and fill the frame for a moment; no cells or body parts are drawn" },
  fold: { pass: 1, says: "a fold of tissue crosses the lens" },
  bend: { pass: 1, says: "the camera follows a vessel round a bend" },
  nerve: { pass: 1, says: "a nerve fibre crosses the lens" },
  trunk: { pass: 1, calm: true, says: "a tree close to the lens passes by" },
  water: { pass: 1, up: true, says: "water rises past the lens" },
  /* full-frame covers (2026-12-21, the owner: "why are the transitions repetitive?"). Each one shows one place at a time: the old place, then a
     cover that fills the whole frame for a moment, then the new place. So there is never a seam between two places, and never a double image */
  stripes: { cover: "stripes", says: "bold slanted bands in the video's own colours sweep across and fill the frame for a moment; the next place is behind them" },
  "zoom-through": { cover: "zoom", says: "the camera dives into the outgoing subject until its colour fills the frame, then pulls back out of the next place" },
  whip: { cover: "whip", says: "a fast sideways whip: the old place streaks away, the frame is all motion streaks for a moment, and the next place streaks in" },
};
/** the full-frame covers, and whether one suits a join. tall: the 9:16 frame. A cover's edge or streaks never cross more than about 100 px a frame (the pop scan follows 120) */
K.COVERS = ["stripes", "zoom-through", "whip"];
const SLANT = 0.2, STRIPE_A = 0.2, STRIPE_DELAY = 0.12;
const stripeSpan = () => { const W = K.W, H = K.H, sl = SLANT * H, band = W + sl + 240; return { sl, band, travel: W + band + sl }; };
const ANCHORED = ["blood-route", "breathe-out"];
K.coverFits = (j, kind) => {
  if (j.hold || j.calm || j.medicine || j.quick || j.loop) return false;
  if ([j.a, j.b].some(v => v.shots.some(s => ANCHORED.includes(s.part)))) return false;   // these parts draw vessels onto the lungs from the lungs' resting spot (fuel.js lungsAt), so a cover's camera move would pull them apart
  if (kind === "stripes") { const { travel } = stripeSpan(), frames = (j.t1 - j.t0) * 60 * (1 - STRIPE_DELAY); return travel / frames / (1 - STRIPE_A) <= 100; }   // its fastest frame
  /* it was held back after the first demo render: the palette lock snapped its mixed colour to the palette's steps, so the frame jumped every few frames.
     Its two colours are now fixed gradients that fade one into the other (veil). K.ZOOM_THROUGH_ON can still turn it off */
  if (kind === "zoom-through") return K.ZOOM_THROUGH_ON !== false && !j.steady && !!j.a.heroC && j.a.hero !== "figure";   // it dives into a subject, never into a person. Never beside the lungs or breathing, where nothing zooms
  return kind === "whip";
};

/* ---------- things that sweep past. Each is painted once, along x. The middle (|x| < 0.86 h) is solid */
const crowd = (h, v, step, one, back, seed) => {
  const R = rng(seed), list = []; K.ctx.fillStyle = back; K.ctx.fillRect(-h * 0.92, -v, h * 1.84, 2 * v);
  for (let x = -h * 0.96; x <= h * 0.97; x += step * 0.74) for (let y = -v; y <= v + step; y += step * 0.86) list.push([x + (R() - 0.5) * step * 0.4, y + (R() - 0.5) * step * 0.4 + (Math.round(x / step) % 2) * step * 0.4, step * (0.56 + 0.16 * R()), R()]);
  list.sort((a, b) => a[2] - b[2]).forEach(q => one(...q));
};
const strip = (h, v, w, seed, bow = 0) => { const e = s => range(9, i => { const y = lerp(-v, v, i / 8); return [s * h * w + 36 * Math.sin(i * 1.3 + seed + s) + bow * (1 - (y / v) ** 2) - bow / 2, y]; }); return () => { K.ctx.beginPath(); P.through(e(-1)); P.through(e(1).reverse(), false, false); K.ctx.closePath(); }; };
const PAINT = {
  "red-cells": (h, v, c, seed) => crowd(h, v, 400, (x, y, r, q) => P.stamp(P.red(Math.floor(q * 9)), x, y, r / 290, q * 3), "#6f1a30", seed),
  /* plain slanted bands in the two places' colours, never cells: a frame full of red blood cells under a caption about something else read as the
     wrong cell type, and as blood filling the bowel (2026-12-24 and 2026-12-25, Shorts stopped by the anatomy, medical and trust checks) */
  cells: (h, v, c) => { const dark = "#081028", cols = [mix(c[0], dark, 0.45), c[0], mix(mix(c[0], c[1], 0.5), "#ffffff", 0.3), c[1], mix(c[1], dark, 0.45), mix(c[1], "#ffffff", 0.25), c[0]], n = cols.length, bw = 1.9 * h / n, sl = 0.07 * h;
    cols.forEach((col, i) => { const x0 = -0.95 * h + i * bw - 1, x1 = x0 + bw + 2; fill(poly([[x0 + sl, -v], [x1 + sl, -v], [x1 - sl, v], [x0 - sl, v]]), col); });
    A(0.18, () => { for (let i = 1; i < n; i++) { const x = -0.95 * h + i * bw; K.line([[x + sl, -v], [x - sl, v]], 26, dark); } }); },
  fold: (h, v, c, seed) => { const dark = "#14081f"; form(strip(h, v, 0.98, seed), c[0], mix(c[0], dark, 0.6), 40, [-h, -v, 2 * h, 2 * v], { n: 2600 }); for (let k = -5; k <= 5; k++) { const p = range(9, i => [k * h * 0.165 + 40 * Math.sin(i * 1.3 + seed + k * 0.6), lerp(-v, v, i / 8)]); curve(p, h * 0.1, mix(c[0], dark, 0.32)); curve(p.map(([x, y]) => [x - 14, y]), h * 0.06, mix(c[0], "#ffffff", 0.12)); curve(p.map(([x, y]) => [x - 24, y]), h * 0.012, mix(c[0], "#ffffff", 0.45)); } },
  bend: (h, v, c, seed) => { form(strip(h, v, 0.98, seed, 120), "#c8504a", "#5c1a2e", 46, [-h, -v, 2 * h, 2 * v], { n: 2600 }); const at = (k, j) => { const y = lerp(-v, v, j / 8); return [k * h + 120 * (1 - (y / v) ** 2) - 60, y]; }; for (const [k, w, col] of [[-0.86, 60, "#f0a08a"], [-0.6, 26, "#8f2f3c"], [0.6, 26, "#8f2f3c"], [0.86, 60, "#f0a08a"]]) curve(range(9, j => at(k, j)), w, col); const R = rng(seed); for (let i = 0; i < 46; i++) { const y = (R() * 2 - 1) * v; P.stamp(P.red(i), (R() * 1.06 - 0.53) * h + 120 * (1 - (y / v) ** 2) - 60, y, (62 + 40 * R()) / 290, R() * 3); } },
  nerve: (h, v, c, seed) => { form(strip(h, v, 0.96, seed, 60), "#4a63c9", "#16205c", 40, [-h, -v, 2 * h, 2 * v], { n: 2600 }); for (const k of [-0.62, 0, 0.62]) { curve(range(9, i => [k * h + 26 * Math.sin(i * 1.1 + seed + k), lerp(-v, v, i / 8)]), h * 0.16, "#8a4532"); curve(range(9, i => [k * h + 26 * Math.sin(i * 1.1 + seed + k) - 8, lerp(-v, v, i / 8)]), h * 0.11, "#f2955e"); for (let y = -v * 1.1, i = 0; y < v * 1.2; y += 330, i++) block(k * h - h * 0.19 + 20 * Math.sin(i + seed), y, h * 0.38, 250, h * 0.16, "#dbeaff", "#6f8fd0", 26, { n: 700 }); } },
  trunk: (h, v, c, seed) => {
    form(strip(h, v, 0.98, seed), "#8a5a52", "#3b2238", 60, [-h, -v, 2 * h, 2 * v], { n: 2600, st: "#2c1830" }); const R = rng(seed);
    for (let k = -8; k <= 8; k++) { const p = range(9, i => [k * h * 0.112 + 26 * Math.sin(i * 1.3 + k) + 14 * Math.sin(i * 2.7 + k * 2), lerp(-v, v, i / 8)]); curve(p, 14 + 18 * R(), "#5c3846"); curve(p.map(([a, b]) => [a - 16, b]), 6, "#b98272"); }
    for (let i = 0; i < 4; i++) { const x = (R() * 1.3 - 0.65) * h, y = lerp(-0.8, 0.8, i / 3) * v; for (const [k, col] of [[1, "#4a2c3c"], [0.72, "#7d5050"], [0.42, "#4a2c3c"]]) fill(oval(x, y, 84 * k, 130 * k, 0.1), col); }
    for (let i = 0; i < 26; i++) { const s = K.LEAF("trunk", "#5fae6b", "#1d5f55"), side = i % 2 ? 1 : -1; K.ctx.save(); K.ctx.translate(side * h * (0.8 + 0.12 * R()), (R() * 2.1 - 1.05) * v); K.ctx.rotate(side * (1.2 + R())); K.ctx.scale(1.1, 1); P.put(s); K.ctx.restore(); }
  },
  water: (h, v, c, seed) => {
    const R = rng(seed), e = (s, k) => range(13, i => [s * h * 0.98 + 34 * Math.sin(i * 1.5 + k), lerp(-v, v, i / 12)]);
    for (const [k, col] of [[1, "#8fe0ee"], [0.93, null]]) { K.ctx.save(); K.ctx.scale(k, 1); fill(() => { K.ctx.beginPath(); P.through(e(-1, 1)); P.through(e(1, 2).reverse(), false, false); K.ctx.closePath(); }, col || P.lin(-h, 0, h, 0, ["#4fc3e0", "#1a7fae", "#2fa8cf"])); K.ctx.restore(); }
    for (let i = 0; i < 46; i++) { const r = 12 + 50 * R() ** 2, x = (R() * 1.6 - 0.8) * h, y = (R() * 2 - 1) * v; K.ctx.lineWidth = 5; K.ctx.strokeStyle = "rgba(223,247,252,.75)"; circ(x, y, r); K.ctx.stroke(); fill(oval(x - r * 0.35, y - r * 0.4, r * 0.22, r * 0.13, -0.6), "#ffffff", 0.8); }
    for (let i = 0; i < 9; i++) A(0.25, () => curve(range(7, j => [lerp(-0.8, 0.8, i / 8) * h + 26 * Math.sin(j * 1.4 + i), lerp(-v, v, j / 6)]), 20, "#a5e2f2"));
  },
};
/** how far the sweep has gone. With a hold, it slows down while it covers the frame, and the limits change behind it */
const steady = x => { x = clamp(x); const a = 0.32, v = 1 / (1 - a); return x < a ? v * x * x / (2 * a) : x > 1 - a ? 1 - v * (1 - x) * (1 - x) / (2 * a) : v * (x - a / 2); };
const held = u => 0.47 * sm(u / 0.38) + 0.06 * clamp(u) + 0.47 * sm((u - 0.62) / 0.38);

function pass(j, u, drawA, drawB, q) {
  const c = K.ctx, up = q.up, W = K.W, H = K.H, F = up ? H : W, X = up ? W : H, h = F * (j.quick && !j.full ? 0.2 : j.hold || j.full ? (up ? 0.86 : 1.02) : up ? 0.36 : W > H ? 0.3 : 0.46), wide = h + (j.quick ? 2 * h : 350), reach = F / 2 + wide + 12, e = (j.hold ? held : steady)(u), pos = j.dir * lerp(-reach, reach, e) + F / 2, sA = pos + j.dir * h * 0.8, sB = pos - j.dir * h * 0.8;
  const span = (x0, x1) => { x0 = clamp(x0, 0, F); x1 = clamp(x1, 0, F); return [Math.min(x0, x1), Math.abs(x1 - x0)]; }, [a0, aw] = span(sA, j.dir > 0 ? F : 0), [b0, bw] = span(sB, j.dir > 0 ? 0 : F);
  const part = (s, w, draw, dx) => { if (w < 1) return; c.save(); c.beginPath(); if (up) c.rect(0, s, W, w); else c.rect(s, 0, w, H); if (!c.dry) c.clip(); draw(up ? { y: -dx } : { x: -dx }, w / F); c.restore(); };
  part(a0, aw, drawA, -j.dir * 130 * sm(u * 1.5) ** 2); part(b0, bw, drawB, j.dir * 170 * (1 - sm(u * 1.4 - 0.4)));   // both places slide the same way as the sweep
  K.log({ k: "pass", id: "pass", kind: j.kind, a: 1, topic: j.topic, cover: Math.max(0, 1 - (aw + bw) / F) });
  if (c.dry) return;
  if (!j.art) j.art = P.still(wide, X * 0.56, () => PAINT[j.kind](h, X * 0.56, j.cols, j.seed, j.topic), W > H ? { res: 1 } : { blur: 2.5, res: 0.8 });
  c.save(); if (up) { c.translate(W / 2, pos); c.rotate(-Math.PI / 2); } else { c.translate(pos, H / 2); if (j.dir < 0) c.scale(-1, 1); } P.put(j.art); c.restore();
}

/* ---------- openings. Their edge is always a real thing: a ring of tissue, a vessel's wall, a cell's skin, a drop or a magnifying glass */
const shape = (kind, x, y, r, k = 1) => (kind === "arch" ? () => { const q = r * k * 0.72, c = K.ctx; c.beginPath(); c.moveTo(x - q, y + r * k * 1.3); c.lineTo(x - q, y - r * k * 0.35); c.arc(x, y - r * k * 0.35, q, Math.PI, 0); c.lineTo(x + q, y + r * k * 1.3); c.closePath(); } : kind === "lens" ? oval(x, y, r * k, r * k) : lump(x, y, r * k, r * 0.97 * k, kind === "drop" ? 0.012 : 0.025, 3, 14));
function rim(kind, x, y, r, col) {
  const c = K.ctx, ring = (k, w, color) => { c.lineWidth = r * w; c.strokeStyle = color; shape(kind, x, y, r, k)(); c.stroke(); }, dark = mix(col, "#0a0a22", 0.6), light = mix(col, "#ffffff", 0.5);
  if (kind === "arch") { ring(1.12, 0.34, dark); ring(1.1, 0.26, col); ring(1.02, 0.05, light); } else if (kind === "lens") { c.save(); c.translate(x, y); c.rotate(0.8); fill(P.rr(r * 1.08, -r * 0.13, r * 0.9, r * 0.26, r * 0.12), "#14293a"); c.restore(); ring(1.06, 0.19, "#14293a"); ring(1.06, 0.1, C.mint); }
  else if (kind === "cell" || kind === "tissue") { ring(1.13, 0.3, "#14293a"); ring(1.12, 0.21, mix(C.mint, "#14293a", 0.45)); ring(1.05, 0.03, mix(C.mint, "#14293a", 0.2)); }   // a plain ring: no wall, cells or nuclei, so nothing reads as sitting inside a blood vessel
  else if (kind === "vessel") { ring(1.2, 0.42, "#5c1a2e"); ring(1.18, 0.36, "#d8635a"); ring(1.3, 0.05, "#f4ab96"); ring(1.03, 0.07, "#f4ab96"); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; fill(oval(x + Math.cos(a) * r * 1.18, y + Math.sin(a) * r * 1.15, r * 0.045, r * 0.1, a), "#8f2f3c", 0.7); } }
  else if (kind === "drop") { ring(1.03, 0.09, "#1a7fae"); ring(1.02, 0.06, "#8fe0ee"); A(0.7, () => K.line([[x - r * 0.86, y - r * 0.2], [x - r * 0.76, y - r * 0.66, x - r * 0.24, y - r * 0.88]], r * 0.05, "#ffffff")); }
  else { ring(1.13, 0.3, "#14293a"); ring(1.12, 0.21, mix(C.mint, "#14293a", 0.45)); ring(1.05, 0.03, mix(C.mint, "#14293a", 0.2)); }   /* a broad, soft band: a fast ring never crosses a patch in one frame */
}
/** draws outer, with inner seen through an opening at x, y with radius r */
function opening(kind, x, y, r, col, outer, inner, moveOut, moveIn) {
  const c = K.ctx, W = K.W, H = K.H, diag = Math.hypot(W, H) / 2, full = r * (kind === "arch" ? 0.6 : 1) > diag * 1.12 + Math.hypot(x - W / 2, y - H / 2), seen = r > 1 ? clamp(Math.PI * r * r / (W * H)) : 0, share = full ? 1 : Math.min(seen, 0.9999);
  if (!full) outer(moveOut, 1 - share);
  if (r > 1) { c.save(); if (!c.dry && !full) { shape(kind, x, y, r)(); c.clip(); } inner(moveIn, share); c.restore(); }
  if (!full && r > 1 && !c.dry) rim(kind, x, y, r, col);
  K.log({ k: "pass", id: "pass", kind: "opening", a: 1, cover: 0, r });
}
/** z: 0 is this place as it was, 1 is fully inside its door */
function door(sc, cam, z, outer, inner, kind) {
  const W = K.W, H = K.H, d = sc.door, Zp = d.Z || 1, diag = Math.hypot(W, H) / 2, e = sm(z) * 0.55 + z * z * 0.45; let sx, sy, r, move;
  if (sc.tunnel) { sx = W / 2 + d.x * 1.05 * (1 - e); sy = H / 2 + d.y * 1.05 * (1 - e); r = 34 * (diag * 1.3 / 34) ** e * sm(z / 0.3); move = { go: 9 * e * e }; } else {
    const k0 = Zp / (Zp - cam.z), k1 = diag * (kind === "arch" ? 2.3 : 1.32) / d.r, k = k0 * (k1 / k0) ** e, g = sm(Math.min(1, e * 1.7)), x = lerp(cam.x, d.x * Zp, g), y = lerp(cam.y, d.y * Zp, g);
    sx = W / 2 + (d.x - x / Zp) * k; sy = H / 2 + (d.y - y / Zp) * k; r = d.r * k * sm(z / 0.34); move = { set: { x, y, z: Zp - Zp / k, r: cam.r * (1 - e), ...(W > H ? { near: 1 - sm(z / 0.2), nearZ: Zp - 0.01 } : {}) } };   /* near: in the wide frame, what stands nearer than the door is there only while the camera is slow, at the start of the way in and the end of the way out. Seen from so close it changes size by a tenth or more each frame: a near bed crossed the frame at 200 to 390 px a frame while still half there (2026-12-15, a long render at 335.98 s, 12 patches), and a chair came back at over 100 px a frame (another draft, 18.40 s, 7 patches). The pop scan can follow 120 px */
  }
  opening(kind, sx, sy, r, d.col, outer, inner, move, { z: -0.24 * (1 - e) });
}
/* glides in from one side and grows. The next place can be seen inside it from the start */
function glide(j, u, drawA, drawB, kind) {
  const W = K.W, H = K.H, wide = W > H, diag = Math.hypot(W, H) / 2, e = sm(u), g = sm(u * (wide ? 1.1 : 1.25)), r = Math.min(W, H) * 0.2 + (diag * (wide ? 1.3 : 1.45) - Math.min(W, H) * 0.2) * (0.3 * e + 0.7 * e ** 2.2), far = wide ? 0.16 : 0.34,   /* the wide frame: it starts nearer, grows a little less and settles later, so its rim crosses at about 100 px a frame. At 120 px a frame the pop scan could no longer follow the rim, and saw a flash where it left the frame (2026-12-15, a long render at 166.92 s, 4 patches) */ x0 = j.dir > 0 ? -W * far - 60 : W * (1 + far) + 60, y0 = H * (0.36 + 0.28 * ((j.seed % 10) / 10));
  opening(kind, lerp(x0, W / 2, g), lerp(y0, H / 2, g) + 40 * Math.sin(u * 3) * (1 - u), r, j.cols[1], drawA, drawB, { x: -j.dir * 90 * e, z: -0.04 * e }, { x: -j.dir * 120 * (1 - e), z: -0.2 * (1 - e) });
}
/** the one meaningful object a change carries: the outgoing shot's main subject, else its place's own door, else the middle of its picture */
function carrier(v) {
  if (v.scene.door?.prefer) return v.scene.door;   // a door the place chose, such as the opening question's middle route
  if (v.heroC) return { x: v.heroC[0], y: v.heroC[1], r: Math.max(70, v.heroC[2] * 0.5), Z: 1.1, rim: "cell", col: C.mint };
  if (v.scene.door && !v.scene.tunnel) return v.scene.door;
  return { x: v.lay.hx, y: v.lay.hy, r: v.lay.hr * 0.5, Z: 1, rim: "cell", col: C.mint };
}
/* ---------- full-frame covers. drawA and drawB each get the share of the frame their place really shows, and the cover logs the rest,
   so the checks see one place at a time with the cover filling the frame between them (join-frame in lib/checks.mjs) */
const ease = (x, a) => { x = clamp(x); const v = 1 / (1 - a); return x < a ? v * x * x / (2 * a) : x > 1 - a ? 1 - v * (1 - x) * (1 - x) / (2 * a) : v * (x - a / 2); };
/** the share of the frame to the right of the line x = p + SLANT * (y - H / 2), by rows */
const rightOf = (p, W, H) => { let s = 0; const n = 24; for (let i = 0; i < n; i++) { const y = (i + 0.5) / n * H, x = p + SLANT * (y - H / 2); s += clamp((W - x) / W); } return s / n; };
function stripes(j, u, drawA, drawB) {
  const c = K.ctx, W = K.W, H = K.H, { sl, band, travel } = stripeSpan(), e = ease((u - STRIPE_DELAY) / (1 - STRIPE_DELAY), STRIPE_A), L = -sl / 2 + travel * e, flip = j.dir < 0;
  const X = x => (flip ? W - x : x), side = (p, right) => () => { c.beginPath(); const ys = [-40, H + 40]; const at = y => X(p + SLANT * (y - H / 2)); if (right) { c.moveTo(at(ys[0]), ys[0]); c.lineTo(X(W + 2 * sl + 60), ys[0]); c.lineTo(X(W + 2 * sl + 60), ys[1]); c.lineTo(at(ys[1]), ys[1]); } else { c.moveTo(at(ys[0]), ys[0]); c.lineTo(X(-2 * sl - 60), ys[0]); c.lineTo(X(-2 * sl - 60), ys[1]); c.lineTo(at(ys[1]), ys[1]); } c.closePath(); };
  const aShare = rightOf(L, W, H), bShare = 1 - rightOf(L - band, W, H);
  if (aShare > 1e-4) { c.save(); if (!c.dry) { side(L, true)(); c.clip(); } drawA({ x: (flip ? 1 : -1) * 110 * e }, aShare); c.restore(); }
  if (bShare > 1e-4) { c.save(); if (!c.dry) { side(L - band, false)(); c.clip(); } drawB({ x: (flip ? -1 : 1) * 140 * (1 - e) }, bShare); c.restore(); }
  K.log({ k: "pass", id: "pass", kind: j.kind, a: 1, topic: null, cover: Math.max(0, 1 - aShare - bShare) });
  if (c.dry) return;
  /* five bands, leading edge first: thin bright, the old place's colour, a light middle, the new place's colour, a dark trailing band */
  const cols = [mix(j.cols[0], "#ffffff", 0.55), j.cols[0], mix(mix(j.cols[0], j.cols[1], 0.5), "#ffffff", 0.3), j.cols[1], mix(j.cols[1], "#081028", 0.45)], widths = [0.06, 0.27, 0.1, 0.37, 0.2];
  let x0 = L; widths.forEach((w, i) => { const x1 = x0 - w * band, q = [[X(x0 + SLANT * (-40 - H / 2)), -40], [X(x0 + SLANT * (H + 40 - H / 2)), H + 40], [X(x1 + SLANT * (H + 40 - H / 2)), H + 40], [X(x1 + SLANT * (-40 - H / 2)), -40]]; fill(poly(q), cols[i]); x0 = x1 - 1; });
  /* a soft shade along each band's leading edge, so the bands read as layers rather than flat paint */
  A(0.18, () => { let xe = L; for (const w of widths.slice(0, -1)) { xe -= w * band; K.line([[X(xe + SLANT * (-40 - H / 2)), -40], [X(xe + SLANT * (H + 40 - H / 2)), H + 40]], 26, "#081028"); } });
}
/** the camera, part way into a place's subject (or the middle of its picture): e is 0 to 1, k how much closer at the end */
const dive = (v, cam, e, k) => { const d = v.heroC ? { x: v.heroC[0], y: v.heroC[1] } : { x: v.lay.hx, y: v.lay.hy }, Zp = 1.1, k0 = Zp / (Zp - cam.z), kk = k0 * k ** e, g = sm(Math.min(1, e * 1.4)); return { set: { x: lerp(cam.x, d.x * Zp, g), y: lerp(cam.y, d.y * Zp, g), z: Zp - Zp / kk, r: cam.r * (1 - e) } }; };
// Wide output: an opaque foreground edge, drawn at native resolution. The
// two places never overlap. Both camera curves peak at the audio apex (u=.5).
// Leave a full cover on both sides of the cut, even between sample times.
function sharpCover(j, u, drawA, drawB, camA, camB, kind) {
  const c = K.ctx, W = K.W, H = K.H, first = u < 0.5, zoom = kind === "zoom";
  const x = 2 * Math.min(u, 1 - u), motion = x * x, progress = ease(x / 0.95, 0.12);
  const R = Math.hypot(W, H) / 2, r = (R + 2) * progress;
  // Area of a centered disc clipped by four sides (the segments do not
  // intersect until the corners are covered). The dry checks use this too.
  const cap = d => r <= d ? 0 : r * r * Math.acos(d / r) - d * Math.sqrt(r * r - d * d);
  const cover = zoom ? (r >= R ? 1 : clamp((Math.PI * r * r - 2 * cap(W / 2) - 2 * cap(H / 2)) / (W * H))) : progress;
  if (cover < 1) {
    const move = zoom ? dive(first ? j.a : j.b, first ? camA : camB, motion, 1.35)
      : { x: j.dir * (first ? 1 : -1) * W * 0.14 * motion };
    (first ? drawA : drawB)(move, 1 - cover);
  }
  K.log({ k: "pass", id: "pass", kind: j.kind, a: 1, topic: null, cover });
  if (c.dry || !cover) return;
  const [a, b] = j.cols;
  c.save();
  if (zoom) {
    c.fillStyle = P.rad(W / 2, H / 2, 0, R, [[0, b], [0.7, a], [1, mix(a, "#06102a", 0.42)]]);
    c.beginPath(); c.arc(W / 2, H / 2, r, 0, TAU); c.fill();
  } else {
    // The camera moves right for dir=1, so the foreground travels left.
    const left = (first ? 1 : -1) * j.dir * W * (1 - progress);
    c.fillStyle = P.lin(left, 0, left + W, 0, [b, mix(a, b, 0.5), a]);
    c.fillRect(left, 0, W, H);
  }
  c.restore();
}

let STREAKS = new Map();
function veil(j, u, drawA, drawB, camA, camB, kind) {
  const c = K.ctx, W = K.W, H = K.H, first = u < 0.5, start = kind === "zoom" ? 0.14 : 0.14, cover = first ? sm((u - start) / (0.46 - start)) : 1 - sm((u - 0.6) / 0.38), x = first ? u / 0.5 : (u - 0.5) / 0.5;
  if (kind === "zoom") { if (first) drawA(dive(j.a, camA, 0.6 * x * x + 0.4 * sm(x), 2.6), 1 - cover); else drawB(dive(j.b, camB, (1 - x) ** 2, 2.2), 1 - cover);   /* the pull back out is fastest while the cover still hides it, and slows to rest as the place shows (pop scan) */ }
  else { const W6 = W * 0.6; if (first) drawA({ x: j.dir * W6 * x * x }, 1 - cover); else drawB({ x: -j.dir * W6 * (1 - x) ** 2 }, 1 - cover); }
  K.log({ k: "pass", id: "pass", kind: j.kind, a: 1, topic: null, cover });
  if (c.dry || cover <= 0.002) return;
  const colA = j.cols[0], colB = j.cols[1], m = sm((u - 0.22) / 0.56), col = mix(colA, colB, m);   /* the colour turns slowly, over most of the change, so no frame jumps (pop scan) */
  c.save(); c.globalAlpha *= cover;
  if (kind === "zoom") {                                   // inside the subject: its colour, lit from the middle, the light spreading as the camera goes deeper
    /* each place's colour is its own fixed gradient, and the new one comes in over the old as a slow fade (about 40 frames). A gradient of a colour mixed
       frame by frame was snapped to the palette's steps by the lock, so the whole frame jumped every few frames (2026-12-21 demo, flagged by the pop scan) */
    const g = 1 + 0.5 * sm(u), R = Math.hypot(W, H) / 2, fade = sm((u - 0.1) / 0.8), lit = q => P.rad(W / 2, H / 2, 0, R * g, [[0, mix(q, "#ffffff", 0.42)], [0.45, q], [1, mix(q, "#06102a", 0.62)]]);
    c.fillStyle = lit(colA); c.fillRect(0, 0, W, H); if (fade > 0.001) { c.globalAlpha *= fade; c.fillStyle = lit(colB); c.fillRect(0, 0, W, H); }
  } else {                                                 // streaks: long soft bars along the whip, sliding the same way
    const key = `${j.seed}|${W}`; let img = STREAKS.get(key); if (!img) { if (STREAKS.size > 6) STREAKS = new Map(); const R = rng(j.seed); img = P.still(W * 1.7, H / 2, () => { K.ctx.fillStyle = mix(mix(colA, colB, 0.5), "#081028", 0.5); K.ctx.fillRect(-W * 1.7, -H / 2, W * 3.4, H); for (let i = 0; i < 70; i++) { const y = (R() - 0.5) * H, len = W * (0.7 + 1.6 * R()), x = (R() - 0.5) * W * 3.2, h = 10 + 70 * R() ** 2, cc = [colA, colB, mix(colA, "#ffffff", 0.5), mix(colB, "#ffffff", 0.4), "#0b1a33"][i % 5]; fill(P.rr(x - len / 2, y - h / 2, len, h, h / 2), cc); } }, { blur: 5, res: 0.4 }); STREAKS.set(key, img); }
    c.translate(W / 2 - j.dir * W * 2 * (u - 0.5), H / 2); if (j.dir < 0) c.scale(-1, 1); P.put(img);
  }
  c.restore();
}

/** j: the join. u: 0 to 1. drawA and drawB draw a place with an extra camera move, and how much of the frame it fills */
K.change = (j, u, drawA, drawB, camA, camB) => K.locked(0.85, () => changeNow(j, u, drawA, drawB, camA, camB));   // what crosses the frame is in the palette too
const changeNow = (j, u, drawA0, drawB0, camA, camB) => {
  const q = K.CHANGES[j.kind], keep = K.placeWords;   /* words inside a place never meet a change's edge: the old place's leave first, the new place's wait for the end */
  const drawA = (m, sh) => { K.placeWords = 1 - K.sm(u / 0.2); try { drawA0(m, sh); } finally { K.placeWords = keep; } }, drawB = (m, sh) => { K.placeWords = 0; try { drawB0(m, sh); } finally { K.placeWords = keep; } };
  if (q.pass) return pass(j, u, drawA, drawB, q);
  if (q.cover === "stripes") return stripes(j, u, drawA, drawB);
  if (q.cover && K.W > K.H) return sharpCover(j, u, drawA, drawB, camA, camB, q.cover);
  if (q.cover) return veil(j, u, drawA, drawB, camA, camB, q.cover);
  if (q.glide) return glide(j, u, drawA, drawB, q.glide);
  if (q.out) { const d = carrier(j.b); return door({ door: d }, camB, 1 - u, drawB, drawA, d.rim); }
  if (q.carry) { const d = carrier(j.a), out = (m, sh) => { K.placeWords = 1 - K.sm(u / 0.18); try { drawA(m, sh); } finally { K.placeWords = 1; } }; return door({ door: d }, camA, u, out, drawB, d.rim); }   // words inside the old place leave before the camera dives, so they never swell
  const kind = j.kind === "through-lens" ? "lens" : (q.door === "into" ? j.a : j.b).scene.door.rim;
  if (q.door === "into") door(j.a.scene, camA, u, drawA, drawB, kind); else door(j.b.scene, camB, 1 - u, drawB, drawA, kind);
};
})();
