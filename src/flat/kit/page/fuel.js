/* Short 01's own pictures, as kit parts: the fat store, molecules at one size, the blood route to the lungs, and breathing out.
 * Medical picture rules: the store is plain slate, never gold and never a body. Molecules are correct, one size within a shot, with no glow,
 * and at most one of each kind, so nothing on screen is a set to count. Carbon travels in the blood as bicarbonate, and becomes carbon dioxide
 * only at the lungs. The lungs never swell or shrink, and one molecule leaves at a time, at a calm, steady pace. */
(() => {
const { C, A, G, clamp, lerp, sm, pr, PALETTE: Q } = K, X = K.ACTS, ART = K.ART;
const ev = (t, kind = "reveal", weight = 0.6) => ({ t, kind, weight });
const title = p => p && { k: "title", text: p.text, t: p.t, id: p.key };
const list = (...l) => l.filter(Boolean);
const glide = x => { x = clamp(x); const a = 0.25, v = 1 / (1 - a); return x < a ? v * x * x / (2 * a) : x > 1 - a ? 1 - v * (1 - x) * (1 - x) / (2 * a) : v * (x - a / 2); };   // soft start and stop, even speed between

/* ---------- bicarbonate, the form most carbon travels in: one carbon, three oxygens (one double bond) and one hydrogen, in brackets with a minus sign */
K.MOLS.bicarbonate = { atoms: [["C", 0, 0], ["O", 0, -2.05], ["O", -1.78, 1.03], ["O", 1.78, 1.03], ["H", -3.1, 2.1]], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [2, 4, 1]], brackets: [3.9, 3.3] };

/* ---------- the fat store: a plain slate block with a hatch, one tank behind it, a flat base, and a round window onto one short chain of stored fuel */
ART["fat-store"] = { hull: [[0, -2, 62], [-74, -4, 28], [74, -4, 28], [0, 54, 24]], draw() {
  const sh = (fn, base, dark, d = 10) => K.shaded(fn, base, dark, d, d, 0.5, 0.16);
  sh(() => K.rr(-98, -30, 196, 56, 28), Q.slate2, "#17303f", 9);
  for (const s of [-1, 1]) { K.rr(s * 76 - 3, -29, 6, 54, 0); K.fill(Q.mint); }
  sh(() => K.rr(-78, 48, 156, 16, 6), "#2c4a5b", "#122634", 5);
  sh(() => K.rr(-60, -54, 120, 104, 16), Q.slate, "#14293a", 11);
  K.rr(-20, -54, 40, 5, 2); K.fill(Q.mint);
  for (const [a, b] of [[-46, -40], [46, -40], [-46, 36], [46, 36]]) { K.circ(a, b, 2.6); K.fill("#213d4e"); }
  K.circ(36, -44, 3.4); K.fill(Q.green);
  K.circ(0, -2, 32); K.fill(Q.mint); K.circ(0, -2, 27); K.fill(Q.ink1);
  K.unlocked(() => {                                      // the chain keeps its own colours: gold carbon, off-white hydrogen
    const cs = [-15, -5, 5, 15].map((x, i) => [x, -2 + (i % 2 ? 3.4 : -3.4)]);
    for (let i = 0; i < 3; i++) K.line([cs[i], cs[i + 1]], 2.2, "#c9dde2");
    cs.forEach(([x, y], i) => { const up = i % 2 ? 1 : -1; K.line([[x, y], [x, y + up * 9]], 1.8, "#c9dde2"); K.ball(x, y + up * 9, 2.6, "#f2f1f0", "#93a7ae"); });
    cs.forEach(([x, y]) => K.ball(x, y, 4.4, "#ffd83d", "#a97a08"));
  });
} };

/* ---------- one or two molecules, one of each kind and the same size, each appearing on its own word with a label tied to it */
X.molecules = s => { const it = s.props.items, n = it.length; return { texts: list(title(s.props.text)), solo: true, hold: true, opts: () => ({ clear: true }), events: it.map((q, i) => ev(q.label.t, i ? "change" : "reveal", 0.6)), state: t => it.filter(q => t >= q.label.t - 0.1).length, build: V => {
  const w = V.R.x1 - V.R.x0, cx = (V.R.x0 + V.R.x1) / 2, f = it.map(q => K.fit(q.label.text, Math.min(w / n - 60, 600), 2, [54, 40], 800)), th = Math.max(...f.map(q => K.tagSize(q)[1]));
  const r = Math.min(V.lay.hr * 0.3, w / n / 6.2), y = (V.R.y0 + V.R.y1) / 2 + th / 2 + 60, right = V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132), hx = V.lay.hx, left = hx + (V.R.x0 - hx) / 1.3, inner = hx + (right - hx) / 1.3, px = i => cx + (i - (n - 1) / 2) * (w / n), R = r * 1.15;
  V.fits = V.fits && f.every(q => q.ok) && r > 34 && y - R - 70 - th > V.R.y0;
  return [{ Z: 1.06, logs: true, draw: t => it.forEach((q, i) => {
    const t0 = Math.max(s.show, s.when(q.label, 0.9) - 0.6), a = pr(t, t0, 0.35), x = px(i), yy = y - 26 * (1 - sm((t - t0) / 0.7)) + 7 * Math.sin(t * 1.1 + i * 2); if (a <= 0.004) return;
    K.molecule(q.molecule, x, yy, r, 0.06 * Math.sin(t * 0.7 + i), { a });
    K.log({ k: "dock", id: `mol${i}`, a: K.alpha() * a, c: [...K.pt(x, yy), R * K.scaleNow()] });
    const [tw] = K.tagSize(f[i]); K.tag(`mol${i}t`, f[i], clamp(x, left + tw / 2 + 10, inner - tw / 2 - 10), yy - R - 64 - th / 2, [x, yy - R], pr(t, t0 + 0.32, 0.3), { target: `mol${i}`, bar: [C.blue, C.coral][i] });
  }) }];
} }; };

/* where the lungs stand in a place, as the hero layer draws them */
const lungsAt = V => { if (V.name === "organ-space") return { x: V.lay.hx, y: V.lay.hy, r: V.lay.hr }; const r = V.lay.hr * 0.97; return { x: V.lay.hx, y: V.rest - r * 0.86 * 0.98, r }; };
/* ---------- blood carries the carbon to the lungs: a vessel with one gentle bend, red cells that never leave it, and one bicarbonate that travels on the word */
X["blood-route"] = s => { const tw = s.props.word.t; return { texts: list(title(s.props.text)), hero: "lungs", solo: true, steady: true, foot: "Simplified route, not to scale", events: [ev(tw, "move", 0.7)], state: t => (t > tw + 0.2 ? 1 : 0) + (t > tw + 2.1 ? 1 : 0), build: V => {
  const L = lungsAt(V), x0 = -K.W / 2 - 160, y0 = L.y + L.r * 1.05, p = [[x0, y0], [L.x - L.r * 1.6, y0 + L.r * 0.18], [L.x - L.r * 0.1, L.y + L.r * 1.3], [L.x, L.y + L.r * 0.55]], wv = L.r * 0.32;
  const pts = Array.from({ length: 33 }, (_, i) => K.bez(p, i / 32)), cell = (u, k) => K.bez(p, u);
  return [{ Z: 1.15, logs: true, draw: t => {
    const c = K.ctx;
    if (!c.dry) { K.line(pts, wv * 1.18, Q.coralD); K.line(pts, wv, Q.coral); A(0.3, () => K.line(pts.map(([a, b]) => [a - wv * 0.1, b - wv * 0.14]), wv * 0.16, Q.off)); }
    let n = 0, cut = 0; for (let i = 0; i < 16; i++) { const u = ((i / 16 + t * 0.06) % 1 + 1) % 1, [x, y] = cell(u), side = (i % 3 - 1) * wv * 0.22, q = K.pt(x, y + side), hidden = u > 0.86 || q[0] < 12; n++; if (hidden) cut++; if (!c.dry) { K.oval(x, y + side, wv * 0.22, wv * 0.14, i); K.fill("#8f2b29", Math.min(1, u * 8, (1 - u) * 7)); } }
    K.log({ k: "set", id: "red-cells", n, cut, a: 1 });
    const u = 0.22 + 0.7 * glide((t - tw + 0.1) / 2.4), [x, y] = cell(u), a = 1 - clamp((u - 0.84) / 0.07);   // it slips behind the lungs before it fades
    if (a > 0.004) K.molecule("bicarbonate", x, y, wv * 0.15, -0.2, { a });
  } }];
} }; };

/* ---------- breathing out: one carbon dioxide rises up the windpipe and leaves at the top, calmly, then the next one. The lungs never move */
X["breathe-out"] = s => { const tw = s.props.word.t, gap = 1.9, from = Math.min(tw - 0.1, s.t0 + 0.25); return { texts: list(title(s.props.text)), hero: "lungs", solo: true, steady: true, foot: "Carbon dioxide is invisible", events: [ev(tw, "move", 0.7)], state: t => Math.max(0, Math.floor((t - from) / gap) + 1), build: V => {
  const L = lungsAt(V), path = [[L.x, L.y - L.r * 0.06], [L.x, L.y - L.r * 0.5], [L.x, L.y - L.r * 1.0], [L.x + L.r * 0.1, L.y - L.r * 1.5]];
  return [{ Z: 1.05, logs: true, draw: t => {
    const k = Math.floor((t - from) / gap); if (k < 0) return; const u = glide((t - from - k * gap) / 1.8), a = Math.min(clamp(u / 0.12), 1 - clamp((u - 0.78) / 0.2)), q = K.bez(path, u);
    if (a > 0.004) K.molecule("carbon-dioxide", q[0], q[1], L.r * 0.09, 0, { a });
  } }];
} }; };
})();
