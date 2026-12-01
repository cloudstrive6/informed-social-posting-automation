/* Scene changes. Each one carries something real from one place to the next, and both places are full-screen, so the frame is never empty.
 *   doors     the camera goes into a part of this place, and the next place is inside it. Or it comes back out of one
 *   passers   something large and close sweeps across the lens, with the next place behind it
 * Fixed code chooses the change. The planner never does. */
(() => {
const { P, C, TAU, clamp, lerp, sm, rng, A, circ } = K, { mix, range, lump, blob, curve, pipe, fill, form, stip, oval, block } = P;
const ROOMS = new Set(["kitchen", "desk", "consult", "help", "bedroom", "shelf"]), OPEN = new Set(["path", "landmark", "park"]);
const INSIDE = { gut: ["gut"], stomach: ["stomach"], brain: ["nerves"], pancreas: ["pancreas"], liver: ["liver"], kidneys: ["kidney"], lungs: ["air-sacs"], heart: ["blood"], cell: ["cell-surface"] };
/* what can cross the lens in each kind of change. doors: into | out */
K.CHANGES = {
  "into-part": { door: "into", says: "the camera goes into an organ or cell, and the next place is inside it" },
  "out-of-part": { door: "out", says: "the camera pulls back out of an organ or cell" },
  "through-window": { door: "into", says: "the camera goes through a window" },
  "out-of-window": { door: "out", says: "the camera pulls back through a window" },
  "through-lens": { door: "into", says: "the camera goes through a magnifying glass" },
  "through-arch": { door: "into", says: "the camera flies through a stone arch" },
  "red-cells": { pass: 1, says: "a crowd of red blood cells sweeps past" },
  cells: { pass: 1, says: "large cells for this topic sweep past" },
  fold: { pass: 1, says: "a fold of tissue crosses the lens" },
  bend: { pass: 1, says: "the camera follows a vessel round a bend" },
  page: { pass: 1, calm: true, says: "a large page turns across the frame" },
  leaves: { pass: 1, calm: true, says: "leaves close to the lens pass by" },
  curtain: { pass: 1, calm: true, says: "a curtain is drawn across" },
  trunk: { pass: 1, calm: true, says: "a tree close to the lens passes by" },
  flag: { pass: 1, calm: true, says: "a long flag blows across" },
  shelf: { pass: 1, calm: true, says: "a bookcase close to the lens slides by" },
  water: { pass: 1, up: true, says: "water rises past the lens" },
  cloud: { pass: 1, calm: true, says: "the camera moves through a cloud" },
};
/** which changes fit this pair of visits */
K.fitting = (a, b, { swap, calm, medicine, watery }) => {
  const A1 = a.name, B1 = b.name, ra = ROOMS.has(A1), rb = ROOMS.has(B1), oa = OPEN.has(A1), ob = OPEN.has(B1), ba = !ra && !oa, bb = !rb && !ob, out = [];
  if (!swap && !calm && !medicine) {
    if (ba && a.scene.door && (A1 === "body" ? (INSIDE[a.hero] || []).includes(B1) : bb)) out.push("into-part");
    if (bb && b.scene.door && (B1 === "body" ? (INSIDE[b.hero] || []).includes(A1) : ba && B1 !== "gut")) out.push("out-of-part");
    if (a.scene.door?.rim === "window" && (ob || bb)) out.push("through-window");
    if (b.scene.door?.rim === "window" && (oa || ba)) out.push("out-of-window");
    if (A1 === "desk" && a.hero === "study") out.push("through-lens");
    if (a.scene.door?.rim === "arch") out.push("through-arch");
  }
  const strong = out.length && (A1 === "body" || B1 === "body" || A1 === "desk" || out.includes("through-arch")) ? out.slice() : null;   // "into this organ" is always the best story
  if (!calm && !medicine) { if (A1 === "blood" || B1 === "blood") out.push("red-cells", "bend"); else if (ba && bb) out.push("bend"); if (ba || bb) out.push("cells"); if (ba && bb) out.push("fold"); if (watery) out.push("water"); }
  if (A1 === "desk" || B1 === "desk" || A1 === "path" || ["consult", "help"].includes(B1)) out.push("page");
  if (ra || rb || oa || ob) out.push("leaves"); if ((ra && rb) || A1 === "bedroom" || B1 === "bedroom" || B1 === "consult") out.push("curtain"); if (oa && ob) out.push("cloud"); if (A1 === "park" || B1 === "park" || A1 === "path") out.push("trunk"); if (A1 === "landmark" || B1 === "landmark") out.push("flag"); if (A1 === "desk" || B1 === "desk" || B1 === "shelf") out.push("shelf");
  if (calm || medicine || out.length < 3) out.push("leaves", "cloud", "curtain");
  const ok = [...new Set(out)].filter(n => (!calm && !medicine) || K.CHANGES[n].calm); return { list: ok, strong };
};

/* ---------- things that sweep past. Each is painted once, along x. The middle (|x| < 0.86 h) is solid */
const crowd = (h, v, step, one, back, seed) => { const R = rng(seed); K.ctx.fillStyle = back; K.ctx.fillRect(-h * 0.92, -v, h * 1.84, 2 * v); const list = []; for (let x = -h * 0.96; x <= h * 0.97; x += step * 0.74) for (let y = -v; y <= v + step; y += step * 0.86) list.push([x + (R() - 0.5) * step * 0.4, y + (R() - 0.5) * step * 0.4 + (Math.round(x / step) % 2) * step * 0.4, step * (0.56 + 0.16 * R()), R()]); list.sort((a, b) => a[2] - b[2]).forEach(q => one(...q)); };
const PAINT = {
  "red-cells": (h, v, c, seed) => crowd(h, v, 400, (x, y, r, q) => K.at(x, y, 1, q * 3, () => { const s = 0.62 + 0.34 * q; K.shaded(oval(0, 0, r, r * s), "#df4740", "#86202c", r * 0.16, r * 0.16, 0.55, 0.2); fill(oval(r * 0.03, r * 0.03, r * 0.56, r * 0.52 * s), "#ab2a33"); fill(oval(r * 0.08, r * 0.1, r * 0.46, r * 0.41 * s), "#c63a3a"); A(0.5, () => fill(oval(-r * 0.4, -r * 0.6 * s, r * 0.26, r * 0.08, -0.5), "#ffb4a0")); }), "#6f1a30", seed),
  cells: (h, v, c, seed, topic) => crowd(h, v, 470, (x, y, r, q) => {
    if (topic === "fat-cells") { K.shaded(lump(x, y, r, r * 0.95, 0.035, q * 9), "#d99a3e", "#a3612a", r * 0.1, r * 0.1, 0.6, 0.1); form(lump(x - r * 0.03, y - r * 0.04, r * 0.88, r * 0.84, 0.035, q * 9), "#ffe0a0", "#d99a4a", r * 0.15, null, { hi: 0.35 }); fill(oval(x - r * 0.4, y - r * 0.48, r * 0.22, r * 0.1, -0.7), "#ffffff", 0.7); return; }
    if (topic === "muscle") { form(lump(x, y, r, r * 0.94, 0.06, q * 9, 7), "#e0665a", "#7c2440", r * 0.14, [x - r, y - r, 2 * r, 2 * r], { st: "#ffb59c", a: 0.5 }); return; }
    const base = mix(c[0], "#ffffff", 0.1 + 0.12 * q); form(lump(x, y, r, r * 0.92, 0.05, q * 9), base, mix(c[0], "#081028", 0.62), r * 0.16, [x - r, y - r, 2 * r, 2 * r], { hi: 0.3 }); K.ctx.lineWidth = r * 0.03; K.ctx.strokeStyle = mix(c[0], "#ffffff", 0.55); lump(x, y, r * 0.93, r * 0.85, 0.05, q * 9)(); K.ctx.stroke(); const nx = x + r * (q - 0.5) * 0.5, ny = y + r * 0.22 * Math.sin(q * 20), dark = mix(c[0], "#101a44", 0.45); fill(lump(nx, ny, r * 0.36, r * 0.25, 0.12, q * 7, 9, q * 3), dark, 0.75); for (let i = 0; i < 5; i++) fill(oval(x + Math.cos(i * 1.26 + q * 6) * r * 0.62, y + Math.sin(i * 1.26 + q * 6) * r * 0.55, r * 0.07, r * 0.045, i), dark, 0.5);
  }, topic === "fat-cells" ? "#7d4130" : mix(c[0], "#081028", 0.55), seed),
  fold: (h, v, c, seed) => { const e = (s, k) => range(9, i => [s * (h * k + 46 * Math.sin(i * 1.3 + seed + s)), lerp(-v, v, i / 8)]), f = () => { K.ctx.beginPath(); P.through(e(-1, 0.98)); P.through(e(1, 0.98).reverse(), false, false); K.ctx.closePath(); }; form(f, c[0], mix(c[0], "#14081f", 0.6), 40, [-h, -v, 2 * h, 2 * v], { n: 2600 }); for (let k = -5; k <= 5; k++) { const p = range(9, i => [k * h * 0.165 + 40 * Math.sin(i * 1.3 + seed + k * 0.6), lerp(-v, v, i / 8)]); curve(p, h * 0.1, mix(c[0], "#14081f", 0.32)); curve(p.map(([x, y]) => [x - 14, y]), h * 0.06, mix(c[0], "#ffffff", 0.12)); curve(p.map(([x, y]) => [x - 24, y]), h * 0.012, mix(c[0], "#ffffff", 0.45)); } },
  bend: (h, v, c, seed) => { const e = (s, k) => range(9, i => { const y = lerp(-v, v, i / 8); return [s * h * k + 120 * (1 - (y / v) ** 2) - 60, y]; }), f = () => { K.ctx.beginPath(); P.through(e(-1, 0.98)); P.through(e(1, 0.98).reverse(), false, false); K.ctx.closePath(); }; form(f, "#c8504a", "#5c1a2e", 46, [-h, -v, 2 * h, 2 * v], { n: 2600 }); for (const [k, w, col] of [[-0.86, 60, "#f0a08a"], [-0.6, 26, "#8f2f3c"], [0.6, 26, "#8f2f3c"], [0.86, 60, "#f0a08a"]]) curve(e(1, k).map(([x, y]) => [x, y]), w, col); const R = rng(seed); for (let i = 0; i < 46; i++) { const y = (R() * 2 - 1) * v, x = (R() * 1.06 - 0.53) * h + 120 * (1 - (y / v) ** 2) - 60, r = 62 + 40 * R(); K.shaded(oval(x, y, r, r * 0.66, R() * 3), "#e2483f", "#8d1f2c", 12, 12, 0.55, 0.2); fill(oval(x + 3, y + 3, r * 0.5, r * 0.3), "#a92a33"); } },
  page: (h, v) => { const R = 60; K.ctx.save(); K.ctx.shadowColor = "rgba(0,8,20,.5)"; K.ctx.shadowBlur = 60; fill(P.rr(-h * 0.97, -v * 1.2, h * 1.94, v * 2.4, R), "#e9e4d8"); K.ctx.restore(); form(P.rr(-h * 0.97, -v * 1.2, h * 1.94, v * 2.4, R), "#f2ece0", "#a9b4b8", 40, [-h, -v, 2 * h, 2 * v], { n: 2600, a: 0.16 }); for (let y = -v * 1.1, i = 0; y < v * 1.2; y += 92, i++) { if (i % 7 === 0) { fill(P.rr(-h * 0.74, y, h * 0.8, 46, 20), i % 2 ? C.coral : "#3fa39c"); continue; } fill(P.rr(-h * 0.74, y, h * [1.46, 1.3, 1.4, 1.0][i % 4], 24, 12), "#b7c4c8"); } K.line([[h * 0.97, -v], [h * 0.97, v]], 26, "#cfc7b8"); },
  leaves: (h, v, c, seed) => { const R = rng(seed), cols = [["#2f8f6b", "#114a4a"], ["#5fae6b", "#1d5f55"], ["#1d6f66", "#0b3340"]]; K.ctx.fillStyle = "#0f4a4a"; K.ctx.fillRect(-h * 0.88, -v, h * 1.76, 2 * v); for (let i = 0; i < 74; i++) { const x = (R() * 1.72 - 0.86) * h, y = (R() * 2.2 - 1.1) * v, s = K.LEAF("pass" + (i % 3), ...cols[i % 3]), a = R() * TAU; K.ctx.save(); K.ctx.translate(x, y); K.ctx.rotate(a); K.ctx.scale(1.7 + R(), 1.5 + R() * 0.6); P.put(s); K.ctx.restore(); } },
  curtain: (h, v, c) => { const n = 13, cols = [mix(c[1], "#ffffff", 0.08), mix(c[1], "#10142e", 0.3)]; for (let i = 0; i < n; i++) { const x = lerp(-h * 0.98, h * 0.98, i / n), w = h * 1.96 / n; fill(() => { K.ctx.beginPath(); P.through([[x, -v], [x - 12, 0], [x + 10 * Math.sin(i), v]]); K.ctx.lineTo(x + w + 4 + 10 * Math.sin(i + 1), v); K.ctx.lineTo(x + w + 4, -v); K.ctx.closePath(); }, P.lin(x, 0, x + w, 0, [cols[0], mix(cols[0], "#ffffff", 0.1), cols[1]])); } stip(null, cols[1], 2600, [-h, -v, 2 * h, 2 * v], { a: 0.25 }); for (let y = -v; y < v; y += 260) A(0.35, () => curve(range(27, i => [lerp(-h * 0.97, h * 0.97, i / 26), y + 60 + 13 * Math.sin(i * 1.4)]), 13, "#ffe6b8")); },
  water: (h, v, c, seed) => { const R = rng(seed), e = (s, k) => range(13, i => [s * h * 0.98 + 34 * Math.sin(i * 1.5 + k), lerp(-v, v, i / 12)]); for (const [k, col] of [[1, "#8fe0ee"], [0.93, "#2fa8cf"]]) { K.ctx.save(); K.ctx.scale(k, 1); fill(() => { K.ctx.beginPath(); P.through(e(-1, 1)); P.through(e(1, 2).reverse(), false, false); K.ctx.closePath(); }, k === 1 ? col : P.lin(-h, 0, h, 0, ["#4fc3e0", "#1a7fae", "#2fa8cf"])); K.ctx.restore(); } for (let i = 0; i < 46; i++) { const r = 12 + 50 * R() ** 2, x = (R() * 1.6 - 0.8) * h, y = (R() * 2 - 1) * v; K.ctx.lineWidth = 5; K.ctx.strokeStyle = "rgba(223,247,252,.75)"; circ(x, y, r); K.ctx.stroke(); fill(oval(x - r * 0.35, y - r * 0.4, r * 0.22, r * 0.13, -0.6), "#ffffff", 0.8); } for (let i = 0; i < 9; i++) A(0.25, () => curve(range(7, j => [lerp(-0.8, 0.8, i / 8) * h + 26 * Math.sin(j * 1.4 + i), lerp(-v, v, j / 6)]), 20, "#a5e2f2")); },
  trunk: (h, v, c, seed) => { const e = (s, k) => range(9, i => [s * (h * k + 34 * Math.sin(i * 1.5 + seed + s)), lerp(-v, v, i / 8)]), f = () => { K.ctx.beginPath(); P.through(e(-1, 0.98)); P.through(e(1, 0.98).reverse(), false, false); K.ctx.closePath(); }; form(f, "#8a5a52", "#3b2238", 60, [-h, -v, 2 * h, 2 * v], { n: 2600, st: "#2c1830" }); const R = rng(seed); for (let k = -8; k <= 8; k++) { const x = k * h * 0.112, p = range(9, i => [x + 26 * Math.sin(i * 1.3 + k) + 14 * Math.sin(i * 2.7 + k * 2), lerp(-v, v, i / 8)]); curve(p, 14 + 18 * R(), "#5c3846"); curve(p.map(([a, b]) => [a - 16, b]), 6, "#b98272"); } for (let i = 0; i < 4; i++) { const x = (R() * 1.3 - 0.65) * h, y = lerp(-0.8, 0.8, i / 3) * v; for (const [k, col] of [[1, "#4a2c3c"], [0.72, "#7d5050"], [0.42, "#4a2c3c"]]) fill(oval(x, y, 84 * k, 130 * k, 0.1), col); } for (let i = 0; i < 26; i++) { const s = K.LEAF("trunk", "#5fae6b", "#1d5f55"), side = i % 2 ? 1 : -1; K.ctx.save(); K.ctx.translate(side * h * (0.8 + 0.12 * R()), (R() * 2.1 - 1.05) * v); K.ctx.rotate(side * (1.2 + R())); K.ctx.scale(1.1, 1); P.put(s); K.ctx.restore(); } },
  flag: (h, v, c, seed) => { const col = ["#e2695f", "#3fb5a5", "#e8ac45"][seed % 3], bands = 9; for (let i = 0; i < bands; i++) { const x0 = lerp(-h * 0.98, h * 0.98, i / bands), x1 = lerp(-h * 0.98, h * 0.98, (i + 1) / bands) + 4, wob = (x, j) => x + 34 * Math.sin(j * 0.8 + x / 300 + seed); fill(() => { K.ctx.beginPath(); P.through(range(9, j => [wob(x0, j), lerp(-v, v, j / 8)])); P.through(range(9, j => [wob(x1, 8 - j), lerp(v, -v, j / 8)]), false, false); K.ctx.closePath(); }, P.lin(x0, 0, x1, 0, [mix(col, "#14102e", 0.32), mix(col, "#ffffff", 0.1), mix(col, "#14102e", 0.1)])); } for (const k of [-0.55, 0, 0.55]) A(0.7, () => curve(range(21, i => [lerp(-h * 0.97, h * 0.97, i / 20), k * v + 30 * Math.sin(i * 0.9 + seed)]), 46, mix(col, "#ffffff", 0.62))); stip(null, mix(col, "#14102e", 0.6), 2600, [-h, -v, 2 * h, 2 * v], { a: 0.22 }); },
  shelf: (h, v, c, seed) => { const R = rng(seed), cols = ["#d9675f", "#3fa39c", "#e8b04a", "#6f8fd0", "#95ca5b", "#f2e3c9"]; block(-h * 0.98, -v * 1.1, h * 1.96, v * 2.2, 10, "#3d2a4d", "#1c1230", 20, { n: 1200 }); const n = Math.max(3, Math.round(v / 260)), step = 2.2 * v / n; for (let r = 0; r < n; r++) { const y = -v * 1.1 + (r + 1) * step - 30; let x = -h * 0.9; while (x < h * 0.84) { const w = 70 + 60 * R(), hh2 = step * (0.56 + 0.24 * R()), q = cols[Math.floor(R() * 6)]; if (x + w > h * 0.9) break; block(x, y - hh2, w, hh2, 10, q, mix(q, "#0a0a22", 0.5), 12, { n: 200 }); K.ctx.fillStyle = mix(q, "#ffffff", 0.45); K.ctx.fillRect(x + 12, y - hh2 + 34, w - 24, 14); K.ctx.fillRect(x + 12, y - 62, w - 24, 14); x += w + 6; } block(-h * 0.98, y, h * 1.96, 40, 8, "#a3664a", "#5a2f3c", 10, { n: 200 }); } for (const s of [-1, 1]) block(s < 0 ? -h * 0.98 : h * 0.91, -v * 1.1, h * 0.07, v * 2.2, 8, "#a3664a", "#5a2f3c", 12, { n: 200 }); },
  cloud: (h, v, c, seed) => { const R = rng(seed); K.ctx.fillStyle = "#cfe6ec"; K.ctx.fillRect(-h * 0.88, -v, h * 1.76, 2 * v); for (let i = 0; i < 90; i++) { const k = i / 90, x = (R() * 1.7 - 0.85) * h, y = (R() * 2.2 - 1.1) * v, r = 150 + 130 * R(); form(lump(x, y, r * 1.25, r * 0.8, 0.06, i), mix("#9fc7d6", "#f2fafa", 0.2 + 0.7 * R()), "#7fb0c6", 26, null, { hi: 0.2, k: 0.35 }); } },
};
/** how far the sweep has gone. With a hold, it slows down while it covers the frame, and the limits change behind it */
const steady = x => { x = clamp(x); const a = 0.32, v = 1 / (1 - a); return x < a ? v * x * x / (2 * a) : x > 1 - a ? 1 - v * (1 - x) * (1 - x) / (2 * a) : v * (x - a / 2); };
const held = u => 0.47 * sm(u / 0.4) + 0.06 * clamp(u) + 0.47 * sm((u - 0.6) / 0.4);

function pass(j, u, drawA, drawB, q) {
  const c = K.ctx, up = q.up, W = K.W, H = K.H, F = up ? H : W, X = up ? W : H, h = F * (j.hold ? (up ? 0.86 : 1.02) : W > H && !up ? 0.5 : 0.66), reach = F / 2 + h * 1.22, e = (j.hold ? held : steady)(u), pos = j.dir * lerp(-reach, reach, e) + F / 2, sA = pos + j.dir * h * 0.8, sB = pos - j.dir * h * 0.8;
  const span = (x0, x1) => { x0 = clamp(x0, 0, F); x1 = clamp(x1, 0, F); return [Math.min(x0, x1), Math.abs(x1 - x0)]; }, [a0, aw] = span(sA, j.dir > 0 ? F : 0), [b0, bw] = span(sB, j.dir > 0 ? 0 : F);
  const part = (s, w, draw, dx) => { if (w < 1) return; c.save(); c.beginPath(); if (up) c.rect(0, s, W, w); else c.rect(s, 0, w, H); if (!c.dry) c.clip(); draw(up ? { y: -dx } : { x: -dx }, w / F); c.restore(); };
  part(a0, aw, drawA, -j.dir * 130 * sm(u * 1.5) ** 2); part(b0, bw, drawB, j.dir * 170 * (1 - sm(u * 1.4 - 0.4)));   // both places slide the same way as the sweep
  K.log({ k: "pass", id: "pass", kind: j.kind, a: 1, cover: Math.max(0, 1 - (aw + bw) / F) });
  if (c.dry) return;
  if (!j.art) j.art = P.still(h * 1.3, X * 0.56, () => PAINT[j.kind](h, X * 0.56, j.cols, j.seed, j.topic), { blur: 2.5, res: 0.8 });
  c.save(); if (up) { c.translate(W / 2, pos); c.rotate(Math.PI / 2 * -1); } else { c.translate(pos, H / 2); if (j.dir < 0) c.scale(-1, 1); } P.put(j.art); c.restore();
}

/* ---------- doors. The edge of the opening is a real thing: a rim of tissue, a vessel, a cell's skin, a window frame or a magnifying glass */
const shape = (kind, x, y, r, k = 1) => (kind === "arch" ? () => { const q = r * k * 0.72, c = K.ctx; c.beginPath(); c.moveTo(x - q, y + r * k * 1.3); c.lineTo(x - q, y - r * k * 0.35); c.arc(x, y - r * k * 0.35, q, Math.PI, 0); c.lineTo(x + q, y + r * k * 1.3); c.closePath(); } : kind === "window" ? P.rr(x - r * 0.95 * k, y - r * 1.05 * k, r * 1.9 * k, r * 2.1 * k, r * 0.05) : kind === "lens" ? oval(x, y, r * k, r * k) : lump(x, y, r * k, r * 0.97 * k, 0.025, 3, 14));
function rim(kind, x, y, r, col) {
  const c = K.ctx, ring = (k, w, color) => { c.lineWidth = r * w; c.strokeStyle = color; shape(kind, x, y, r, k)(); c.stroke(); }, dark = mix(col, "#0a0a22", 0.6), light = mix(col, "#ffffff", 0.45);
  if (kind === "arch") { ring(1.12, 0.34, dark); ring(1.1, 0.26, col); ring(1.02, 0.05, light); } else if (kind === "window") { ring(1.05, 0.13, dark); ring(1.04, 0.1, col); ring(1.01, 0.02, light); } else if (kind === "lens") { c.save(); c.translate(x, y); c.rotate(0.8); fill(P.rr(r * 1.08, -r * 0.13, r * 0.9, r * 0.26, r * 0.12), "#14293a"); c.restore(); ring(1.06, 0.19, "#14293a"); ring(1.06, 0.1, C.mint); } else if (kind === "cell") { ring(1.07, 0.16, dark); ring(1.1, 0.06, light); ring(1.02, 0.035, light); } else { ring(1.12, 0.3, dark); ring(1.09, 0.22, col); ring(1.04, 0.04, light); }
}
/** z: 0 is this place as it was, 1 is fully inside the door. outer holds the door; inner is what is seen through it */
function door(sc, cam, z, outer, inner, kind) {
  const c = K.ctx, W = K.W, H = K.H, d = sc.door, Zp = d.Z || 1, diag = Math.hypot(W, H) / 2, e = sm(z) * 0.55 + z * z * 0.45; let sx, sy, r, move;
  if (sc.tunnel) { sx = W / 2 + d.x * 1.05 * (1 - e); sy = H / 2 + d.y * 1.05 * (1 - e); r = 34 * (diag * 1.3 / 34) ** e * sm(z / 0.3); move = { go: 9 * e * e }; } else {
    const k0 = Zp / (Zp - cam.z), k1 = diag * (kind === "arch" ? 2.3 : 1.32) / d.r, k = k0 * (k1 / k0) ** e, x1 = d.x * Zp, y1 = d.y * Zp, g = sm(Math.min(1, e * 1.7)), zz = Zp - Zp / k, x = lerp(cam.x, x1, g), y = lerp(cam.y, y1, g);
    sx = W / 2 + (d.x - x / Zp) * k; sy = H / 2 + (d.y - y / Zp) * k; r = d.r * k * sm(z / 0.34); move = { set: { x, y, z: zz, r: cam.r * (1 - e) } };
  }
  const full = r * (kind === "arch" ? 0.6 : 1) > diag * 1.12 + Math.hypot(sx - W / 2, sy - H / 2), share = clamp(Math.PI * r * r / (W * H));
  if (!full) outer(move, 1 - share);
  if (r > 1) { c.save(); if (!c.dry && !full) { shape(kind, sx, sy, r)(); c.clip(); } inner({ z: -0.26 * (1 - e) }, share); c.restore(); }
  if (!full && r > 1 && !c.dry) rim(kind, sx, sy, r, d.col);
  K.log({ k: "pass", id: "pass", kind: "door", a: 1, cover: 0, r, share });
}
/** j: the join. u: 0 to 1. drawA and drawB draw a place with an extra camera move, and how much of the frame it fills */
K.change = (j, u, drawA, drawB, camA, camB) => {
  const q = K.CHANGES[j.kind];
  if (q.pass) return pass(j, u, drawA, drawB, q);
  const kind = j.kind.includes("window") ? "window" : j.kind === "through-lens" ? "lens" : (q.door === "into" ? j.a : j.b).scene.door.rim;
  if (q.door === "into") door(j.a.scene, camA, u, drawA, drawB, kind); else door(j.b.scene, camB, 1 - u, drawB, drawA, kind);
};
})();
