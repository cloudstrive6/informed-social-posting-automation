/* Two wide landscapes for ideas. The path is for order, time and direction. The landmark is for numbers and charts, which are built into it.
 * Their far layers repeat, so the camera can travel along them for as long as it needs. Neither has a sun or a moon. */
(() => {
const { P, TAU, clamp, lerp, rng, A, S, L, C } = K, W = K.WORLDS;
const { mix, range, lump, blob, curve, fill, form, stip, oval, block, rr, poly } = P;
const pick = (o, ...list) => list[o.mix % list.length];
const wave = (span, n, y, amp, k, p) => range(n + 1, i => [(i / n - 0.5) * span, y + amp * Math.sin(i / n * TAU * k + p) + amp * 0.4 * Math.sin(i / n * TAU * k * 2 + p * 2)]);   // meets itself at both ends
const clouds = (o, y, col, n, Z, speed) => L(Z, (t, cam) => {
  if (K.ctx.dry) return; const span = o.hw * 2 * 1.5 + 900, mid = cam.x / Z;
  for (let i = 0; i < n; i++) { const x = mid + ((((i * span / n + t * (speed + i) - mid) % span) + span) % span) - span / 2, yy = y - (i % 3) * 120 - (i % 2) * 46, k = 0.8 + 0.5 * ((i * 0.37) % 1); A(0.62, () => fill(() => { const g = K.ctx; g.beginPath(); for (const [dx, dy, a, b] of [[0, 0, 170, 32], [-70, -24, 78, 40], [24, -42, 96, 54], [96, -16, 66, 32]]) { g.moveTo(x + (dx + a) * k, yy + dy * k); g.ellipse(x + dx * k, yy + dy * k, a * k, b * k, 0, 0, TAU); } }, col)); }
});
const drifting = (o, n, cols, Z, seed) => { const f = P.motes(n, o.hw * 1.5, o.hh * 1.2, cols, seed, [2, 6]); return L(Z, (t, cam) => { K.ctx.translate(cam.x / Z, 0); f(t); }); };
const grass = (o, y, cols, Z, tall) => L(Z, (t, cam) => {
  if (K.ctx.dry) return; const step = 46, mid = cam.x / Z, from = Math.floor((mid - o.hw * 1.7) / step), to = Math.ceil((mid + o.hw * 1.7) / step);
  for (let i = from; i <= to; i++) { const x = i * step + 15 * Math.sin(i * 7.1), h = tall * (0.55 + 0.45 * Math.sin(i * 2.9) ** 2), sway = 11 * Math.sin(t * 1.1 + i * 0.5); fill(() => { const c = K.ctx; c.beginPath(); c.moveTo(x - 14, y + 70); c.quadraticCurveTo(x - 5, y - h * 0.5, x + sway, y - h); c.quadraticCurveTo(x + 9, y - h * 0.4, x + 14, y + 70); c.closePath(); }, cols[Math.abs(i) % cols.length]); if (Math.abs(i) % 7 === 0) { K.circ(x + sway, y - h, 9); K.fill(cols.at(-1)); } }
});

/* ---------- 20. the path: hills and trees that pass by while a light travels along. The ground itself comes from the shot */
W.path = o => {
  const c = pick(o, { sky: ["#0b2f5c", "#2f8fa8", "#ffe2a0"], far: "#4fa3a3", mid: ["#3a8f86", "#1d5a66"], tree: [["#6fb88a", "#2a6b66", "#4a4058"], ["#f0b45c", "#a3663a", "#4a4058"]], near: ["#17596a", "#0c3347"], light: "#fff0b8", flower: "#ffd83d" }, { sky: ["#2a1a5c", "#b0608f", "#ffc98a"], far: "#8f5f9c", mid: ["#6d4a94", "#3d2a6b"], tree: [["#e88f7a", "#94466b", "#33204f"], ["#f5c06a", "#a8663f", "#33204f"]], near: ["#4a2f7d", "#241650"], light: "#ffe3a8", flower: "#a9e2cf" }, { sky: ["#063a4a", "#39a08f", "#f5f0a8"], far: "#7dbb8f", mid: ["#3f9470", "#155a55"], tree: [["#8fcf7a", "#2f7058", "#54403c"], ["#e8735f", "#8f3848", "#54403c"]], near: ["#115a55", "#073840"], light: "#fffbc9", flower: "#ffb08f" });
  const { hw, hh, lay } = o, y0 = lay.hy + (o.wide ? -40 : -60), span = 2600, hz = (v, a) => mix(v, c.sky[2], a);
  return { base: c.sky[0], rest: lay.hy + lay.hr * 0.93, pal: { ...c, line: c.light }, track: o.track ? "path" : undefined, layers: [
    S(1e4, (w, h) => { K.ctx.fillStyle = P.lin(0, -h, 0, y0 + 160, c.sky); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); P.dawn(0, y0 + 60, c.light, 0.85); P.shafts(-hw * 1.1, -hh * 1.1, hh * 2.1, c.light, 0.22, 5, o.seed); }),
    clouds(o, y0 - 260, "#ffffff", 7, 9, 8),
    S(5.5, (w, h) => { fill(P.ground(wave(span, 12, y0 - 30, 92, 2, o.seed), h), hz(c.far, 0.5)); fill(P.ground(wave(span, 12, y0 + 70, 62, 3, o.seed + 2), h), hz(c.far, 0.2)); }, { tile: span }),
    S(3.2, (w, h) => { const g = wave(span, 14, y0 + 150, 46, 2, o.seed + 4); for (let i = 0; i < 11; i++) { const x = ((i + 0.5) / 11 - 0.5) * span; K.TREE(x, y0 + 200 + 20 * Math.sin(i * 3), 0.42 + 0.12 * Math.sin(i * 2), c.tree[i % 3 ? 0 : 1].map(v => hz(v, 0.42)), i); } form(P.ground(g, h), hz(c.mid[0], 0.25), hz(c.mid[1], 0.15), 24, [-span / 2, y0 + 100, span, h]); }, { tile: span }),
    S(1.9, (w, h) => { const g = wave(span, 14, y0 + 300, 52, 2, o.seed + 6); for (let i = 0; i < 6; i++) { const x = ((i + 0.5) / 6 - 0.5) * span + 60 * Math.sin(i * 5); K.TREE(x, y0 + 360, 0.85 + 0.2 * Math.sin(i * 2.3), c.tree[i % 2], i + 4); } form(P.ground(g, h * 1.3), c.mid[0], c.mid[1], 30, [-span / 2, y0 + 240, span, h]); }, { tile: span }),
    drifting(o, 26, [c.light, "#ffffff"], 1.4, o.seed), grass(o, hh + (o.wide ? 40 : -260), [c.near[0], mix(c.near[0], c.mid[0], 0.5), c.flower], 0.85, o.wide ? 150 : 190),
    S(0.84, (w, h) => fill(P.ground(wave(span, 12, hh + (o.wide ? 80 : -220), 16, 3, 1), h * 1.5), c.near[1]), { tile: span }),
  ], door: null, tone: mix(c.near[1], "#020812", 0.3) };
};

/* ---------- 21. the landmark: a wide open place at dusk, where numbers and charts stand as large built things */
W.landmark = o => {
  const c = pick(o, { sky: ["#0a1846", "#2c5aa8", "#8fd0d9"], far: "#3f78b5", stone: ["#2f6fa0", "#173a70", "#8fd0e8"], ground: ["#1f5a8f", "#0d2c5c"], light: "#d9f5ff", grass: ["#1a4f80", "#2f78a8", "#ffd83d"], solid: ["#ffd83d", "#b5761a", "#fff3b0"] }, { sky: ["#0a2a3a", "#1f7a78", "#f2d78f"], far: "#3f9c8c", stone: ["#2f8f82", "#12504f", "#b5efd0"], ground: ["#1c6f68", "#0a3d42"], light: "#fff2bf", grass: ["#125a57", "#2f8f78", "#ff9f7d"], solid: ["#fff3df", "#c98f6a", "#ffffff"] }, { sky: ["#25124d", "#7a3f8f", "#ff9f86"], far: "#8f5aa8", stone: ["#8a4f9c", "#432463", "#f5b8d0"], ground: ["#6b3a85", "#2d174f"], light: "#ffd9c4", grass: ["#4f2a70", "#8f4f94", "#a9e2cf"], solid: ["#ffd98a", "#b0663f", "#fff3c9"] });
  const { hw, hh, lay } = o, rest = lay.hy + lay.hr * 0.93, y0 = rest - (o.wide ? 120 : 190), span = 2600, hz = (v, a) => mix(v, c.sky[2], a);
  const arch = (x, y, k, cols) => K.at(x, y, k, 0, () => { form(() => { const g = K.ctx; g.beginPath(); g.moveTo(-150, 0); g.lineTo(-150, -250); g.arc(0, -250, 150, Math.PI, 0); g.lineTo(150, 0); g.lineTo(86, 0); g.lineTo(86, -250); g.arc(0, -250, 86, 0, Math.PI, true); g.lineTo(-86, 0); g.closePath(); }, cols[0], cols[1], 14, [-150, -400, 300, 400], { n: 900 }); A(0.5, () => K.line([[-136, -10], [-136, -250]], 8, cols[2])); });
  const steps = (x, y, n, w, cols) => { for (let i = 0; i < n; i++) block(x - w / 2 + i * 34, y - (i + 1) * 40, w - i * 68, 46, 6, mix(cols[0], cols[2], i * 0.07), cols[1], 10, { n: 300 }); };
  const big = lay.hr * 0.74, glowBehind = () => P.dawn(lay.hx, rest - big * 1.5, c.light, 0.75, big * 2.2, big * 1.9);
  const ribbon = (x, y, k, s) => L(2.2, t => { if (K.ctx.dry) return; K.line([[x, y], [x, y - 520 * k]], 12 * k, c.stone[1]); const f = u => [x + s * u * 270 * k, y - 480 * k + 22 * k * Math.sin(t * 1.6 - u * 4) * u], top = range(7, i => f(i / 6)), low = top.map(([a, b], i) => [a, b + (92 - i * 6) * k]).reverse(); fill(() => { K.ctx.beginPath(); P.through(top); P.through(low, false, false); K.ctx.closePath(); }, s > 0 ? C.coral : "#3fb5a5"); A(0.3, () => curve(top.map(([a, b]) => [a, b + 46 * k]), 12 * k, "#ffffff")); });
  return { base: c.sky[0], rest, pal: c, layers: [
    S(1e4, (w, h) => { K.ctx.fillStyle = P.lin(0, -h, 0, y0 + 80, c.sky); K.ctx.fillRect(-w, -h, 2 * w, 2 * h); P.dawn(0, y0, c.light, 0.8); P.shafts(-hw * 1.1, -hh * 1.1, hh * 2.1, c.light, 0.26, 6, o.seed); }),
    clouds(o, y0 - 300, c.light, 6, 8, 7),
    S(5.5, (w, h) => { fill(P.ground(wave(span, 12, y0 - 90, 80, 2, o.seed), h), hz(c.far, 0.55)); fill(P.ground(wave(span, 12, y0 - 10, 50, 3, o.seed + 2), h), hz(c.far, 0.25)); }, { tile: span }),
    S(3, (w, h) => { for (let i = 0; i < 4; i++) arch((i - 1.5) * 650 + 60 * Math.sin(i * 4 + o.seed), y0 + 60, 0.9 + 0.35 * ((i + o.view) % 2), c.stone.map(v => hz(v, 0.35))); form(P.ground(wave(span, 12, y0 + 46, 12, 3, 2), h), hz(c.ground[0], 0.25), c.ground[0], 20, [-span / 2, y0, span, h]); }, { tile: span }),
    ribbon(lay.hx - (o.wide ? 620 : 430), rest + 10, 1, 1), ribbon(lay.hx + (o.wide ? 620 : 440), rest - 30, 0.85, -1),
    S(1.5, (w, h) => { form(P.ground(wave(span, 8, rest - 40, 8, 2, 1), h), mix(c.ground[0], c.stone[0], 0.4), c.ground[1], 26, [-span / 2, rest - 60, span, h]); }, { tile: span }),
    ...(o.empty ? [S(1.75, () => { const k = big / 150; glowBehind(); arch(lay.hx, rest + 10, k, [mix(c.stone[0], c.stone[2], 0.35), c.stone[1], c.stone[2]]); K.at(lay.hx, rest + 10, k, 0, () => { for (let i = 0; i < 9; i++) { const a = Math.PI + (i + 0.5) / 9 * Math.PI; K.line([[Math.cos(a) * 92, -250 + Math.sin(a) * 92], [Math.cos(a) * 146, -250 + Math.sin(a) * 146]], 3, c.stone[1]); } block(-168, -14, 100, 26, 5, c.stone[2], c.stone[1], 6, { n: 0 }); block(68, -14, 100, 26, 5, c.stone[2], c.stone[1], 6, { n: 0 }); }); })] : []),
    S(1.2, () => { const w = o.plinth || (o.wide ? 1180 : 930); steps(lay.hx, rest + 120, 3, w, c.stone); for (let i = 0; i < 9; i++) A(0.5, () => fill(oval(lay.hx + (i - 4) * (w / 9), rest + 170 + (i % 2) * 40, 52, 12), c.ground[1])); }),
    drifting(o, 30, [c.light, "#ffffff"], 1.1, o.seed), grass(o, hh + (o.wide ? 50 : -250), c.grass, 0.85, o.wide ? 150 : 190), S(0.84, (w, h) => fill(P.ground(wave(span, 12, hh + (o.wide ? 90 : -210), 14, 3, 2), h * 1.5), mix(c.ground[1], "#020812", 0.4)), { tile: span }),
  ], door: o.empty ? { x: lay.hx, y: rest + 10 - big * 1.22, r: big * 0.8, Z: 1.75, rim: "arch", col: mix(c.stone[0], c.stone[2], 0.35) } : null, tone: mix(c.ground[1], "#020812", 0.4) };
};
})();
