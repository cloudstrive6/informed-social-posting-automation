/* Three open places in deep space, the look card's own setting: ink-teal from #06182a to #0d4148, round off-white and mint specks on three
 * layers, and built things (docks, gates, arches) in slate with mint trim. No sky, sun, moon, hills, trees, clouds, glow or light rays.
 *   space      one calm dock where any subject can stand
 *   path       a dotted route between round gates. As a track (timeline, trend), the camera travels along the route
 *   landmark   a station of slate arches on a deck, where numbers and charts are built
 * Their far layers repeat, so the camera can travel along them for as long as it needs. */
(() => {
const { P, TAU, clamp, lerp, rng, A, S, L, PALETTE: Q } = K, W = K.WORLDS;
const { mix, range, curve, fill, form, oval, block } = P;
const SPAN = 2600;
/** the deep-space backdrop: one ink gradient and three layers of round specks, which the camera's parallax keeps moving */
const specks = (Z, n, size, a, seed) => S(Z, (w, h) => { const R = rng(seed); for (let i = 0; i < n; i++) { const x = (R() - 0.5) * SPAN, y = (R() * 2 - 1) * h, r = size * (0.6 + 0.7 * R()); for (const m of [-1, 0, 1]) { K.circ(x + m * SPAN, y, r); K.fill(R() < 0.7 ? Q.off : Q.mint, a * (0.5 + 0.5 * R())); } } }, { tile: SPAN, dim: 1 });
K.specks = specks;
/** an organ's own place: a field of small, dim cells far behind it, about a tenth of its size, so the frame has detail but nothing looks the organ's size or touches it */
K.farCells = (o, cols) => { const R = rng(o.seed + 31), list = range(o.wide ? 80 : 64, i => ({ x: (R() * 2 - 1) * o.hw * 1.5, y: (R() * 2 - 1) * o.hh * 1.25, k: (o.wide ? 0.17 : 0.15) * (0.7 + 0.6 * R()), s: i % 4, p: R() * 9 })); return L(6, t => { if (K.ctx.dry) return; A(0.85, () => { for (const q of list) P.stamp(P.cell("far", cols, q.s), q.x + 80 * Math.sin(t * 0.32 + q.p), q.y + 60 * Math.cos(t * 0.27 + q.p), q.k, q.p + 0.3 * Math.sin(t * 0.2 + q.p)); }); }); };
/* plain bokeh: flat, dim, round discs that drift far behind. With an organ in the picture, or next to it, this stands in for far cells: no nucleus, no wall, nothing that reads as a cell */
K.bokeh = (o, cols) => { const R = rng(o.seed + 37), list = range(o.wide ? 70 : 56, i => ({ x: (R() * 2 - 1) * o.hw * 1.5, y: (R() * 2 - 1) * o.hh * 1.25, r: (o.wide ? 26 : 22) * (0.6 + 0.9 * R()), c: cols[i % cols.length], a: 0.22 + 0.22 * R(), p: R() * 9 })); return [L(6, t => { if (K.ctx.dry) return; for (const q of list) A(q.a, () => { K.circ(q.x + 80 * Math.sin(t * 0.32 + q.p), q.y + 60 * Math.cos(t * 0.27 + q.p), q.r); K.fill(q.c); }); }), K.specks(5, o.wide ? 380 : 300, 2.2, 0.75, o.seed + 41), K.specks(3, o.wide ? 200 : 160, 3, 0.85, o.seed + 43)]; };   /* with star dots at two depths, so the picture stays full */
K.spaceBack = o => [
  S(1e4, (w, h) => { K.ctx.fillStyle = P.lin(0, -h, 0, h, [[0, Q.ink0], [0.55, Q.ink1], [1, Q.ink2]]); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); }, { dim: 1 }),
  specks(8, o.wide ? 120 : 90, 1.6, 0.55, o.seed + 1), specks(4.5, o.wide ? 70 : 54, 2.4, 0.7, o.seed + 2), specks(2.4, o.wide ? 36 : 28, 3.3, 0.85, o.seed + 3),
];
const drifting = (o, n, Z, seed) => { const f = P.motes(n, o.hw * 1.5, o.hh * 1.2, [Q.off, Q.mint], seed, [2, 4]); return L(Z, (t, cam) => { K.ctx.translate(cam.x / Z, 0); f(t); }, { dim: 1 }); };
/** a flat dock for a subject to stand on: a slate slab with a mint trim and two small lights. y is its top */
const dock = (x, y, w, Z = 1.12) => S(Z, () => {
  A(0.5, () => fill(oval(x + 18, y + 58, w * 0.52, 22), Q.ink0));
  block(x - w / 2, y, w, 44, 22, Q.slate2, "#17303f", 10, { n: 0 }); block(x - w * 0.42, y + 40, w * 0.84, 26, 12, Q.slate, "#14293a", 8, { n: 0 });
  K.rr(x - w / 2 + 26, y + 9, w - 52, 8, 4); K.fill(Q.mint); for (const s of [-1, 1]) { K.circ(x + s * (w / 2 - 44), y + 30, 6); K.fill(Q.green); }
}, { dim: 1 });
const PAL = { solid: [Q.off, Q.slate2, Q.off], stone: [Q.slate2, Q.slate, Q.mint], ground: [Q.ink2, Q.ink1], near: [Q.slate, Q.ink1], mid: [Q.slate2], line: Q.mint };

/* ---------- space: a calm dock in deep space */
W.space = o => {
  const { lay } = o, rest = lay.hy + lay.hr * 0.93;
  const ring = o.empty && !o.clear ? [L(1.1, t => { if (K.ctx.dry) return; const r = lay.hr * 0.62, y = rest - r * 1.08; gate(lay.hx, y, r); const a = t * 0.5; K.circ(lay.hx + Math.cos(a) * r * 1.16, y + Math.sin(a) * r * 1.16, 12); K.fill(Q.off); }, { dim: 1 })] : [];   // with no subject, a round gate stands on the dock
  const far = S(4.2, (w, h) => { const R = rng(o.seed + 7); for (const [x, y, k] of [[-w * 0.85, -h * 0.55, 0.95], [w * 0.92, h * 0.05, 1.1], [-w * 0.75, h * 0.75, 0.85]]) { const c = o.topic === "fat-cells" ? P.fatCell(Math.floor(R() * 3)) : o.topic === "red-blood-cells" ? P.red(Math.floor(R() * 9)) : P.cell("space", [Q.slate2, Q.ink1, Q.mint, Q.slate], Math.floor(R() * 4)); P.stamp(c, x, y, k, R() * 6); } });   // 2 or 3 large, soft cells from the video's topic, cut by the edges: never a set to count
  return { base: Q.ink0, rest, pal: PAL, cells: !(o.organ || o.organNear), layers: [...K.spaceBack(o), ...(o.organ || o.organNear ? K.bokeh(o, [Q.slate2, Q.ink1, Q.slate]) : [far])   /* with an organ in or next to the picture: plain bokeh, never cells (a change shows both places) */, drifting(o, 22, 1.5, o.seed), dock(lay.hx, rest, Math.min(o.wide ? 1100 : 900, lay.hr * 2.7)), ...ring], door: { x: lay.hx, y: lay.hy, r: lay.hr * 0.5, rim: "cell", col: Q.mint }, tone: Q.ink1 };
};

/* ---------- 20. the path: a dotted route between round gates. As a track, the route itself comes from the shot */
const gate = (x, y, r) => { K.circ(x + 6, y + 8, r); K.ctx.lineWidth = r * 0.2; K.ctx.strokeStyle = "#0a1a28"; K.ctx.stroke(); K.circ(x, y, r); K.ctx.strokeStyle = Q.slate2; K.ctx.stroke(); K.circ(x, y, r * 1.16); K.ctx.lineWidth = r * 0.05; K.ctx.strokeStyle = Q.mint; K.ctx.stroke(); };
const quest = (x, y, k, col) => { const g = K.ctx; g.save(); g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = k * 0.17; g.strokeStyle = col; g.beginPath(); g.arc(x, y - k * 0.34, k * 0.3, Math.PI * 1.08, Math.PI * 2.42); g.lineTo(x, y + k * 0.14); g.stroke(); g.restore(); K.circ(x, y + k * 0.46, k * 0.11); K.fill(col); };   /* drawn, not typed: a shape, never words */
W.path = o => {
  const { hw, lay } = o, rest = lay.hy + lay.hr * 0.93, s = lay.hx > 0 ? -1 : 1;
  if (o.ask && !o.track && !o.empty) {   // a question opens the video: three routes leave the subject, each to a gate with a question mark. The middle one is where the video goes next
    const gr = Math.min(lay.hr * 0.2, hw * 0.16), from = [lay.hx, lay.hy - lay.hr * 0.35], gates = [[lay.hx - hw * 0.68, lay.hy - lay.hr * 0.6], [lay.hx, lay.hy - lay.hr * 0.88], [lay.hx + hw * 0.68, lay.hy - lay.hr * 0.62]];   /* under the headline, around the subject */
    const way = (g, i) => { const c = [lerp(from[0], g[0], 0.5) + (i - 1) * 30, lerp(from[1], g[1], 0.5) - 30], at = u => [(1 - u) ** 2 * from[0] + 2 * u * (1 - u) * c[0] + u * u * g[0], (1 - u) ** 2 * from[1] + 2 * u * (1 - u) * c[1] + u * u * g[1]]; return at; };
    const ways = gates.map(way);
    const own = [S(1.3, () => { ways.forEach((at, i) => { for (let k = 2; k < 22; k++) { const [x, y] = at(k / 24); K.circ(x, y, 8); K.fill(i === 1 ? Q.mint : Q.slate2, i === 1 ? 0.9 : 0.8); } }); gates.forEach(([x, y], i) => { gate(x, y, gr); quest(x, y, gr * 1.05, i === 1 ? Q.off : Q.mint); }); }, { dim: 1 }),
      L(1.25, t => { if (K.ctx.dry) return; ways.forEach((at, i) => { const u = (((t * 0.22 + i / 3) % 1) + 1) % 1, [x, y] = at(0.08 + u * 0.8); K.circ(x, y, 13); K.fill(Q.off, Math.min(1, u * 4, (1 - u) * 4)); }); }, { dim: 1 })];
    return { base: Q.ink0, rest, pal: PAL, layers: [...K.spaceBack(o), drifting(o, 26, 1.4, o.seed), ...own], door: { x: gates[1][0], y: gates[1][1], r: gr * 0.9, Z: 1.25, rim: "cell", col: Q.mint, prefer: true }, tone: Q.ink1 };
  }
  const route = [[-hw * 1.5, lay.hy + lay.hr * 0.55], [-hw * 0.4 * s, lay.hy + lay.hr * 0.2], [lay.hx, lay.hy - lay.hr * 0.1], [hw * 0.5 * s, lay.hy - lay.hr * 0.7], [hw * 1.5 * s, lay.hy - lay.hr * 0.95]];
  const own = o.track ? [] : [S(2.6, () => { for (const [x, y, r] of [[-hw * 0.9 * s, lay.hy - lay.hr * 1.5, 120], [hw * 0.95 * s, lay.hy + lay.hr * 1.1, 150]]) gate(x, y, r); }, { dim: 0.7 }),
    S(1.3, () => { const g = [lay.hx, lay.hy - lay.hr * 0.1], from = [[-hw * 1.5, lay.hy - lay.hr * 0.9], [-hw * 1.5, lay.hy + lay.hr * 1.3]]; for (const a of from) for (let i = 0; i < 26; i++) { const u = i / 26, x = lerp(a[0], route[1][0], u), y = lerp(a[1], route[1][1], u) + Math.sin(u * Math.PI) * (a[1] < g[1] ? -40 : 40); K.circ(x, y, 7); K.fill(Q.slate2); } }, { dim: 1 }),   // a second route joins the first: the same route
    L(1.25, t => { if (K.ctx.dry) return; const pts = range(64, i => { const u = i / 63, k = Math.min(3, Math.floor(u * 4)), f = u * 4 - k; return [lerp(route[k][0], route[k + 1][0], f), lerp(route[k][1], route[k + 1][1], f)]; }); for (let i = 0; i < 64; i += 2) { const [x, y] = pts[i]; K.circ(x, y, 9); K.fill(Q.mint, 0.85); } const u = ((((t * 0.12) % 1) + 1) % 1) * 63, i = Math.min(62, Math.floor(u)), f = u - i, x = lerp(pts[i][0], pts[i + 1][0], f), y = lerp(pts[i][1], pts[i + 1][1], f); K.circ(x, y, 15); K.fill(Q.off, Math.min(1, u * 2, (63 - u) * 2)); }, { dim: 1 }),
    ...(o.empty ? [S(1.2, () => gate(lay.hx, lay.hy - lay.hr * 0.1, lay.hr * 0.42), { dim: 1 })] : [])];   // a subject stands where the middle gate would be
  return { base: Q.ink0, rest, pal: PAL, track: o.track ? "path" : undefined, layers: [...K.spaceBack(o), drifting(o, 26, 1.4, o.seed), ...own], door: o.track ? null : { x: lay.hx, y: lay.hy - lay.hr * 0.1, r: lay.hr * 0.36, Z: 1.2, rim: "cell", col: Q.mint }, tone: Q.ink1 };
};

/* ---------- 21. the landmark: a station of slate arches on a deck in deep space, where numbers and charts stand as large built things */
W.landmark = o => {
  const { hw, lay } = o, rest = lay.hy + lay.hr * 0.93, y0 = rest - (o.wide ? 120 : 190), big = lay.hr * 0.74, c = { stone: PAL.stone, ground: PAL.ground };
  const arch = (x, y, k, cols) => K.at(x, y, k, 0, () => { form(() => { const g = K.ctx; g.beginPath(); g.moveTo(-150, 0); g.lineTo(-150, -250); g.arc(0, -250, 150, Math.PI, 0); g.lineTo(150, 0); g.lineTo(86, 0); g.lineTo(86, -250); g.arc(0, -250, 86, 0, Math.PI, true); g.lineTo(-86, 0); g.closePath(); }, cols[0], cols[1], 14, [-150, -400, 300, 400], { n: 0 }); A(0.7, () => K.line([[-136, -10], [-136, -250]], 8, cols[2])); });
  const steps = (x, y, n, w, cols) => { for (let i = 0; i < n; i++) block(x - w / 2 + i * 34, y - (i + 1) * 40, w - i * 68, 46, 6, mix(cols[0], cols[2], i * 0.07), cols[1], 10, { n: 0 }); };
  return { base: Q.ink0, rest, pal: PAL, layers: [...K.spaceBack(o),
    S(3, (w, h) => { for (let i = 0; i < 4; i++) arch((i - 1.5) * 650 + 60 * Math.sin(i * 4 + o.seed), y0 + 60, 0.9 + 0.35 * ((i + o.view) % 2), c.stone); block(-SPAN / 2, y0 + 56, SPAN, 30, 6, Q.slate, Q.ink1, 6, { n: 0 }); }, { tile: SPAN, dim: 0.6 }),
    drifting(o, 26, 1.6, o.seed),
    S(1.5, (w, h) => { block(-SPAN / 2, rest - 40, SPAN, 70, 0, mix(Q.slate, Q.ink1, 0.4), Q.ink1, 12, { n: 0 }); K.rr(-SPAN / 2, rest - 34, SPAN, 8, 4); K.fill(Q.mint, 0.6); }, { tile: SPAN, dim: 1 }),
    ...(o.empty ? [S(1.75, () => { const k = big / 150; arch(lay.hx, rest + 10, k, [Q.slate2, Q.slate, Q.mint]); K.at(lay.hx, rest + 10, k, 0, () => { for (let i = 0; i < 9; i++) { const a = Math.PI + (i + 0.5) / 9 * Math.PI; K.line([[Math.cos(a) * 92, -250 + Math.sin(a) * 92], [Math.cos(a) * 146, -250 + Math.sin(a) * 146]], 3, Q.slate); } block(-168, -14, 100, 26, 5, Q.mint, Q.slate, 6, { n: 0 }); block(68, -14, 100, 26, 5, Q.mint, Q.slate, 6, { n: 0 }); }); }, { dim: 1 })] : []),
    S(1.2, () => { const w = o.plinth || (o.wide ? 1180 : 930); steps(lay.hx, rest + 120, 3, w, c.stone); }, { dim: 1 }),
  ], door: o.empty ? { x: lay.hx, y: rest + 10 - big * 1.22, r: big * 0.8, Z: 1.75, rim: "arch", col: Q.slate2 } : null, tone: Q.ink1 };
};
})();
