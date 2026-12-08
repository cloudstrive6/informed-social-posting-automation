/* Scene changes. Each one carries something from the story into the next place, and both places are full-screen, so the frame is never empty.
 *   doors     the camera goes into a part of this place, and the next place is inside it. Or it comes back out of one
 *   glides    a cell, vessel, drop or magnifying glass glides in, and the next place is already visible inside it as it grows
 *   passers   cells, a fold of tissue, a vessel, a nerve, a page or water sweeps past, with the next place right behind it
 * Fixed code chooses the change. The planner never does. */
(() => {
const { P, C, TAU, clamp, lerp, sm, rng, A, circ } = K, { mix, range, lump, blob, curve, fill, form, oval, block } = P;
const TOPIC = new Set(["kitchen", "desk", "consult", "help", "bedroom", "shelf", "lab", "calendar-pages", "path", "landmark", "space"]), OPEN = new Set(["path", "landmark", "space"]), PAPER = new Set(["desk", "lab", "calendar-pages"]);
K.BODY = { has: n => !TOPIC.has(n) };
const INSIDE = { gut: ["inside-gut"], stomach: ["inside-stomach"], brain: ["nerves"], pancreas: ["pancreas-cells"], liver: ["liver-tissue"], kidneys: ["kidney"], lungs: ["air-sacs"], heart: ["inside-vessel"], cell: ["cell-surface", "drifting-cells"] };
K.CHANGES = {
  rise: { pass: 1, slide: true, up: true, says: "the camera tilts down the route: the next place rises into view below the old one, with a flat band between them" },
  out: { door: "out", carry: true, out: true, says: "the camera pulls back out of the next shot's own subject: the old place shrinks into it" },
  push: { push: true, says: "the camera pushes through the outgoing subject, which grows and clears as the next place settles in behind it" },
  slide: { pass: 1, slide: true, says: "the camera pans along: the next place slides in beside the old one, with a thin seam between them" },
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
  cells: { pass: 1, says: "large cells, chosen by the backdrop, sweep past" },
  fold: { pass: 1, says: "a fold of tissue crosses the lens" },
  bend: { pass: 1, says: "the camera follows a vessel round a bend" },
  skin: { pass: 1, calm: true, says: "a cell's thin skin passes the lens" },
  nerve: { pass: 1, says: "a nerve fibre crosses the lens" },
  page: { pass: 1, calm: true, says: "a page of a study, label or calendar turns across the frame" },
  trunk: { pass: 1, calm: true, says: "a tree close to the lens passes by" },
  water: { pass: 1, up: true, says: "water rises past the lens" },
  whip: { pass: 1, quick: true, says: "a fast whip pan between the quick shots of the opening" },
};
/** Which changes fit this pair of visits. hold: the limits change, so the frame must be covered for a moment, and only passers can do that */
K.fitting = (a, b, { hold, calm, medicine, watery }) => {
  const A1 = a.name, B1 = b.name, ba = !TOPIC.has(A1), bb = !TOPIC.has(B1), blood = [A1, B1].includes("inside-vessel") || [a.hero, b.hero].includes("heart"), paper = PAPER.has(A1) || PAPER.has(B1);
  if (hold) return { list: [...(blood ? ["red-cells", "bend"] : []), "cells", ...(ba || bb ? ["fold"] : []), ...(watery ? ["water"] : []), ...(paper ? ["page"] : []), ...(ba && bb ? ["nerve"] : [])].filter(n => !medicine || n === "page" || n === "cells"), strong: null };
  if (medicine) return { list: ["cell-carries", "skin", ...(paper ? ["page", "glass-carries"] : ["glass-carries"])], strong: null };
  if (calm) return { list: ["cell-carries", "tissue-opens", "skin", ...(OPEN.has(A1) || OPEN.has(B1) ? ["trunk"] : []), ...(paper ? ["page", "glass-carries"] : []), ...(watery ? ["drop-carries"] : [])], strong: null };
  const out = [];
  if (ba && a.scene.door && (A1 === "organ-space" ? (INSIDE[a.hero] || []).includes(B1) : bb && ["drifting-cells", "cell-surface", "inside-gut", "inside-vessel"].includes(A1))) out.push("into-part");
  if (bb && b.scene.door && (B1 === "organ-space" ? (INSIDE[b.hero] || []).includes(A1) : false)) out.push("out-of-part");
  if ((A1 === "desk" && a.hero === "study") || a.scene.door?.rim === "lens") out.push("through-lens");
  if (a.scene.door?.rim === "arch") out.push("through-arch");
  const strong = out.length ? out.slice() : null;          // going into this very organ, cell or lens is always the best story
  out.push("cell-carries", "cells", "skin"); if (ba || bb) out.push("tissue-opens"); if (blood || (ba && bb)) out.push("along-vessel", "bend"); if (blood) out.push("red-cells"); if (ba && bb) out.push("fold"); if (A1 === "nerves" || B1 === "nerves" || a.hero === "brain" || b.hero === "brain") out.push("nerve"); if (paper) out.push("glass-carries", "page"); if (watery) out.push("water", "drop-carries"); if (OPEN.has(A1) || OPEN.has(B1)) out.push("trunk");
  if (!ba !== !bb && !paper) out.push("bend", "fold"); if (!ba && !bb && !paper) out.push("along-vessel");
  return { list: [...new Set(out)], strong };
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
  cells: (h, v, c, seed, topic) => crowd(h, v, 470, (x, y, r, q) => (topic === "fat-cells" ? P.stamp(P.fatCell(Math.floor(q * 3)), x, y, r / 290, q) : topic === "red-blood-cells" ? P.stamp(P.red(Math.floor(q * 9)), x, y, r / 290, q * 3) : P.stamp(P.cell("pass", [c[0], mix(c[0], "#081028", 0.62), mix(c[0], "#ffffff", 0.72), mix(c[1], "#5f55c9", 0.5)], Math.floor(q * 4)), x, y, r / 285, q * 6)), topic === "fat-cells" ? "#7d4130" : mix(c[0], "#081028", 0.55), seed),
  fold: (h, v, c, seed) => { const dark = "#14081f"; form(strip(h, v, 0.98, seed), c[0], mix(c[0], dark, 0.6), 40, [-h, -v, 2 * h, 2 * v], { n: 2600 }); for (let k = -5; k <= 5; k++) { const p = range(9, i => [k * h * 0.165 + 40 * Math.sin(i * 1.3 + seed + k * 0.6), lerp(-v, v, i / 8)]); curve(p, h * 0.1, mix(c[0], dark, 0.32)); curve(p.map(([x, y]) => [x - 14, y]), h * 0.06, mix(c[0], "#ffffff", 0.12)); curve(p.map(([x, y]) => [x - 24, y]), h * 0.012, mix(c[0], "#ffffff", 0.45)); } },
  bend: (h, v, c, seed) => { form(strip(h, v, 0.98, seed, 120), "#c8504a", "#5c1a2e", 46, [-h, -v, 2 * h, 2 * v], { n: 2600 }); const at = (k, j) => { const y = lerp(-v, v, j / 8); return [k * h + 120 * (1 - (y / v) ** 2) - 60, y]; }; for (const [k, w, col] of [[-0.86, 60, "#f0a08a"], [-0.6, 26, "#8f2f3c"], [0.6, 26, "#8f2f3c"], [0.86, 60, "#f0a08a"]]) curve(range(9, j => at(k, j)), w, col); const R = rng(seed); for (let i = 0; i < 46; i++) { const y = (R() * 2 - 1) * v; P.stamp(P.red(i), (R() * 1.06 - 0.53) * h + 120 * (1 - (y / v) ** 2) - 60, y, (62 + 40 * R()) / 290, R() * 3); } },
  nerve: (h, v, c, seed) => { form(strip(h, v, 0.96, seed, 60), "#4a63c9", "#16205c", 40, [-h, -v, 2 * h, 2 * v], { n: 2600 }); for (const k of [-0.62, 0, 0.62]) { curve(range(9, i => [k * h + 26 * Math.sin(i * 1.1 + seed + k), lerp(-v, v, i / 8)]), h * 0.16, "#8a4532"); curve(range(9, i => [k * h + 26 * Math.sin(i * 1.1 + seed + k) - 8, lerp(-v, v, i / 8)]), h * 0.11, "#f2955e"); for (let y = -v * 1.1, i = 0; y < v * 1.2; y += 330, i++) block(k * h - h * 0.19 + 20 * Math.sin(i + seed), y, h * 0.38, 250, h * 0.16, "#dbeaff", "#6f8fd0", 26, { n: 700 }); } },
  skin: (h, v, c, seed) => { const i2 = y => Math.round(y / 92) % 2 === 0;                              // two rows of lipids: a cell's skin, seen close up
    const [col, tail] = [["#2fa8a8", "#f0c56c"], ["#7f74e0", "#f2a0b5"], ["#e0708f", "#ffd9a0"]][seed % 3], light = mix(col, "#ffffff", 0.4), dark = mix(col, "#081028", 0.65), xOf = (k, y) => k * h + 70 * (1 - (y / v) ** 2) - 35 + 20 * Math.sin(y / 300 + seed); form(strip(h, v, 0.93, seed, 70), mix(col, dark, 0.45), dark, 30, [-h, -v, 2 * h, 2 * v], { n: 1800 });
    for (let y = -v * 1.05, i = 0; y < v * 1.05; y += 62, i++) for (const s of [-1, 1]) for (const d of [-12, 12]) { const p = [[xOf(s * 0.64, y), y + d], [xOf(s * 0.46, y), y + d * 2 + 12 * Math.sin(i * 1.7 + s)], [xOf(s * 0.26, y), y + d - 12 * Math.sin(i * 1.3 + s)], [xOf(s * 0.1, y), y + d * 1.6]]; curve(p, 9, mix(tail, dark, 0.35)); curve(p, 5, tail); }
    for (let y = -v * 1.05; y < v * 1.05; y += 92) for (const s of [-1, 1]) { const x = xOf(s * 0.76, y), r = Math.min(58, h * 0.17); K.circ(x + 4, y + 8, r + 6); fill(() => K.circ(x + 4, y + 8, r + 6), dark); K.ball(x, y, r, i2(y) ? light : mix(light, col, 0.45), mix(col, dark, 0.4)); }
  },
  slide: (h, v) => { const g = K.ctx.createLinearGradient(0, 0, 110, 0); g.addColorStop(0, "rgba(6,16,28,0.42)"); g.addColorStop(1, "rgba(6,16,28,0)"); K.ctx.fillStyle = g; K.ctx.fillRect(0, -v * 1.1, 110, v * 2.2); K.rr(-2, -v * 1.1, 4, v * 2.2, 0); K.fill(K.PALETTE.slate2); },   // the next place slides over the old one with a soft shadow and a thin edge: no band, no bar
  page: (h, v) => {
    const e = s => range(13, i => { const y = lerp(-v, v, i / 12); return [s * h * 0.9 + h * 0.16 * (1 - (y / v) ** 2) - h * 0.08, y]; }), sheet = () => { K.ctx.beginPath(); P.through(e(-1)); P.through(e(1).reverse(), false, false); K.ctx.closePath(); };   // bent, like a page being turned
    K.ctx.save(); K.ctx.translate(-24, 0); fill(sheet, "#000814", 0.45); K.ctx.restore(); fill(sheet, "#e9e4d8"); form(sheet, "#f2ece0", "#a9b4b8", 40, [-h, -v, 2 * h, 2 * v], { n: 2600, a: 0.16 });
    for (let y = -v * 1.1, i = 0; y < v * 1.2; y += 92, i++) { if (i % 7 === 0) fill(P.rr(-h * 0.74, y, h * 0.8, 46, 20), i % 2 ? C.coral : "#3fa39c"); else fill(P.rr(-h * 0.74, y, h * [1.46, 1.3, 1.4, 1.0][i % 4], 24, 12), "#b7c4c8"); }
  },
  trunk: (h, v, c, seed) => {
    form(strip(h, v, 0.98, seed), "#8a5a52", "#3b2238", 60, [-h, -v, 2 * h, 2 * v], { n: 2600, st: "#2c1830" }); const R = rng(seed);
    for (let k = -8; k <= 8; k++) { const p = range(9, i => [k * h * 0.112 + 26 * Math.sin(i * 1.3 + k) + 14 * Math.sin(i * 2.7 + k * 2), lerp(-v, v, i / 8)]); curve(p, 14 + 18 * R(), "#5c3846"); curve(p.map(([a, b]) => [a - 16, b]), 6, "#b98272"); }
    for (let i = 0; i < 4; i++) { const x = (R() * 1.3 - 0.65) * h, y = lerp(-0.8, 0.8, i / 3) * v; for (const [k, col] of [[1, "#4a2c3c"], [0.72, "#7d5050"], [0.42, "#4a2c3c"]]) fill(oval(x, y, 84 * k, 130 * k, 0.1), col); }
    for (let i = 0; i < 26; i++) { const s = K.LEAF("trunk", "#5fae6b", "#1d5f55"), side = i % 2 ? 1 : -1; K.ctx.save(); K.ctx.translate(side * h * (0.8 + 0.12 * R()), (R() * 2.1 - 1.05) * v); K.ctx.rotate(side * (1.2 + R())); K.ctx.scale(1.1, 1); P.put(s); K.ctx.restore(); }
  },
  whip: (h, v, c) => {                                     // speed streaks in both places' colours
    for (let i = 0; i < 60; i++) { const x = -1.5 * h + 3 * h * i / 60, d = Math.abs(x + 1.5 * h / 60) / h, a = d <= 0.82 ? 1 : Math.max(0, 1 - (d - 0.82) / 0.68); K.ctx.fillStyle = P.rgba(mix(c[0], c[1], K.sm(i / 59)), a); K.ctx.fillRect(x, -v, 3 * h / 60 + 1, 2 * v); }   // solid across the gap between the places, then a long soft edge
    const R = K.rng(9); for (let i = 0; i < 70; i++) { const y = (R() * 2 - 1) * v, w = h * (0.5 + R()), x = (R() - 0.5) * h; K.ctx.fillStyle = P.rgba(i % 3 ? "#ffffff" : c[i % 2], 0.18 + 0.3 * R()); K.ctx.fillRect(x - w / 2, y, w, 4 + 14 * R()); }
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
  const c = K.ctx, up = q.up, W = K.W, H = K.H, F = up ? H : W, X = up ? W : H, h = q.slide ? 0 : F * (j.quick ? 0.2 : j.hold ? (up ? 0.86 : 1.02) : up ? 0.36 : W > H ? 0.3 : 0.46), wide = q.slide ? 240 : h + (j.quick ? 2 * h : 350), reach = F / 2 + wide + 12, e = (j.hold ? held : steady)(u), pos = j.dir * lerp(-reach, reach, e) + F / 2, sA = pos + j.dir * h * 0.8, sB = pos - j.dir * h * 0.8;
  const span = (x0, x1) => { x0 = clamp(x0, 0, F); x1 = clamp(x1, 0, F); return [Math.min(x0, x1), Math.abs(x1 - x0)]; }, [a0, aw] = span(sA, j.dir > 0 ? F : 0), [b0, bw] = span(sB, j.dir > 0 ? 0 : F);
  const part = (s, w, draw, dx) => { if (w < 1) return; c.save(); c.beginPath(); if (up) c.rect(0, s, W, w); else c.rect(s, 0, w, H); if (!c.dry) c.clip(); draw(up ? { y: -dx } : { x: -dx }, w / F); c.restore(); };
  part(a0, aw, drawA, -j.dir * 130 * sm(u * 1.5) ** 2); part(b0, bw, drawB, j.dir * 170 * (1 - sm(u * 1.4 - 0.4)));   // both places slide the same way as the sweep
  K.log({ k: "pass", id: "pass", kind: j.kind, a: 1, cover: Math.max(0, 1 - (aw + bw) / F) });
  if (c.dry) return;
  if (!j.art) j.art = P.still(wide, X * 0.56, () => PAINT[q.slide ? "slide" : j.kind](h, X * 0.56, j.cols, j.seed, j.topic), { blur: 2.5, res: 0.8 });
  c.save(); if (up) { c.translate(W / 2, pos); c.rotate(-Math.PI / 2); } else { c.translate(pos, H / 2); if (j.dir < 0) c.scale(-1, 1); } P.put(j.art); c.restore();
}

/* ---------- openings. Their edge is always a real thing: a ring of tissue, a vessel's wall, a cell's skin, a drop or a magnifying glass */
const shape = (kind, x, y, r, k = 1) => (kind === "arch" ? () => { const q = r * k * 0.72, c = K.ctx; c.beginPath(); c.moveTo(x - q, y + r * k * 1.3); c.lineTo(x - q, y - r * k * 0.35); c.arc(x, y - r * k * 0.35, q, Math.PI, 0); c.lineTo(x + q, y + r * k * 1.3); c.closePath(); } : kind === "lens" ? oval(x, y, r * k, r * k) : lump(x, y, r * k, r * 0.97 * k, kind === "drop" ? 0.012 : 0.025, 3, 14));
function rim(kind, x, y, r, col) {
  const c = K.ctx, ring = (k, w, color) => { c.lineWidth = r * w; c.strokeStyle = color; shape(kind, x, y, r, k)(); c.stroke(); }, dark = mix(col, "#0a0a22", 0.6), light = mix(col, "#ffffff", 0.5);
  if (kind === "arch") { ring(1.12, 0.34, dark); ring(1.1, 0.26, col); ring(1.02, 0.05, light); } else if (kind === "lens") { c.save(); c.translate(x, y); c.rotate(0.8); fill(P.rr(r * 1.08, -r * 0.13, r * 0.9, r * 0.26, r * 0.12), "#14293a"); c.restore(); ring(1.06, 0.19, "#14293a"); ring(1.06, 0.1, C.mint); }
  else if (kind === "cell") { ring(1.15, 0.32, dark); ring(1.14, 0.27, col); ring(1.26, 0.035, light); ring(1.01, 0.045, light); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + 0.3; fill(oval(x + Math.cos(a) * r * 1.14, y + Math.sin(a) * r * 1.11, r * 0.07, r * 0.045, a), i % 3 ? mix(col, "#ffffff", 0.35) : "#f2a070"); } }
  else if (kind === "vessel") { ring(1.2, 0.42, "#5c1a2e"); ring(1.18, 0.36, "#d8635a"); ring(1.3, 0.05, "#f4ab96"); ring(1.03, 0.07, "#f4ab96"); for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; fill(oval(x + Math.cos(a) * r * 1.18, y + Math.sin(a) * r * 1.15, r * 0.045, r * 0.1, a), "#8f2f3c", 0.7); } }
  else if (kind === "drop") { ring(1.03, 0.09, "#1a7fae"); ring(1.02, 0.06, "#8fe0ee"); A(0.7, () => K.line([[x - r * 0.86, y - r * 0.2], [x - r * 0.76, y - r * 0.66, x - r * 0.24, y - r * 0.88]], r * 0.05, "#ffffff")); }
  else { ring(1.12, 0.3, dark); ring(1.09, 0.22, col); ring(1.04, 0.04, light); }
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
    sx = W / 2 + (d.x - x / Zp) * k; sy = H / 2 + (d.y - y / Zp) * k; r = d.r * k * sm(z / 0.34); move = { set: { x, y, z: Zp - Zp / k, r: cam.r * (1 - e) } };
  }
  opening(kind, sx, sy, r, d.col, outer, inner, move, { z: -0.24 * (1 - e) });
}
/* glides in from one side and grows. The next place can be seen inside it from the start */
function glide(j, u, drawA, drawB, kind) {
  const W = K.W, H = K.H, diag = Math.hypot(W, H) / 2, e = sm(u), g = sm(u * 1.25), r = Math.min(W, H) * 0.2 + (diag * 1.45 - Math.min(W, H) * 0.2) * (0.3 * e + 0.7 * e ** 2.2), x0 = j.dir > 0 ? -W * 0.34 - 60 : W * 1.34 + 60, y0 = H * (0.36 + 0.28 * ((j.seed % 10) / 10));
  opening(kind, lerp(x0, W / 2, g), lerp(y0, H / 2, g) + 40 * Math.sin(u * 3) * (1 - u), r, j.cols[1], drawA, drawB, { x: -j.dir * 90 * e, z: -0.04 * e }, { x: -j.dir * 120 * (1 - e), z: -0.2 * (1 - e) });
}
/** the one meaningful object a change carries: the outgoing shot's main subject, else its place's own door, else the middle of its picture */
function carrier(v) {
  if (v.scene.door?.prefer) return v.scene.door;   // a door the place chose, such as the opening question's middle route
  if (v.heroC) return { x: v.heroC[0], y: v.heroC[1], r: Math.max(70, v.heroC[2] * 0.5), Z: 1.1, rim: "cell", col: C.mint };
  if (v.scene.door && !v.scene.tunnel) return v.scene.door;
  return { x: v.lay.hx, y: v.lay.hy, r: v.lay.hr * 0.5, Z: 1, rim: "cell", col: C.mint };
}
/** j: the join. u: 0 to 1. drawA and drawB draw a place with an extra camera move, and how much of the frame it fills */
K.change = (j, u, drawA, drawB, camA, camB) => K.locked(0.85, () => changeNow(j, u, drawA, drawB, camA, camB));   // what crosses the frame is in the palette too
const changeNow = (j, u, drawA0, drawB0, camA, camB) => {
  const q = K.CHANGES[j.kind], keep = K.placeWords;   /* words inside a place never meet a change's edge: the old place's leave first, the new place's wait for the end */
  const drawA = (m, sh) => { K.placeWords = 1 - K.sm(u / 0.2); try { drawA0(m, sh); } finally { K.placeWords = keep; } }, drawB = (m, sh) => { K.placeWords = 0; try { drawB0(m, sh); } finally { K.placeWords = keep; } };
  if (q.pass) return pass(j, u, drawA, drawB, q);
  if (q.glide) return glide(j, u, drawA, drawB, q.glide);
  if (q.push) {                                            // the old place grows and clears over the new one: they always fill the frame together
    const e = sm(u), out = (m, sh) => { K.placeWords = 1 - K.sm(u / 0.18); try { drawA(m, sh); } finally { K.placeWords = 1; } };
    drawB({ z: -0.22 * (1 - e) }, e); K.G(1 - e, () => out({ z: 0.5 * e }, 1 - e)); K.log({ k: "pass", id: "pass", kind: "push", a: 1, cover: 0 }); return;
  }
  if (q.out) { const d = carrier(j.b); return door({ door: d }, camB, 1 - u, drawB, drawA, d.rim); }
  if (q.carry) { const d = carrier(j.a), out = (m, sh) => { K.placeWords = 1 - K.sm(u / 0.18); try { drawA(m, sh); } finally { K.placeWords = 1; } }; return door({ door: d }, camA, u, out, drawB, d.rim); }   // words inside the old place leave before the camera dives, so they never swell
  const kind = j.kind === "through-lens" ? "lens" : (q.door === "into" ? j.a : j.b).scene.door.rim;
  if (q.door === "into") door(j.a.scene, camA, u, drawA, drawB, kind); else door(j.b.scene, camB, 1 - u, drawB, drawA, kind);
};
})();
