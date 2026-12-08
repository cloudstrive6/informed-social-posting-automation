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
    cs.forEach(([x, y], i) => { const d = i % 2 ? 1 : -1, hs = [[-0.57 * 8, d * 0.82 * 8], [0.57 * 8, d * 0.82 * 8], ...(i === 0 ? [[-8, d * 1.6]] : i === 3 ? [[8, d * 1.6]] : [])]; for (const [dx, dy] of hs) { K.line([[x, y], [x + dx, y + dy]], 1.6, "#c9dde2"); K.ball(x + dx, y + dy, 2.3, "#f2f1f0", "#93a7ae"); } });   /* CH3, CH2, CH2, CH3, as in the big chain */
    cs.forEach(([x, y]) => K.ball(x, y, 4.4, "#ffd83d", "#a97a08"));
  });
} };

/* ---------- one or two molecules, one of each kind and the same size, each appearing on its own word with a label tied to it */
X.molecules = s => { const it = s.props.items, n = it.length; return { texts: list(title(s.props.text)), solo: true, hold: true, foot: K.SCALE(s), scaleNote: true, opts: () => ({ clear: true }), events: it.map((q, i) => ev(q.label.t, i ? "change" : "reveal", 0.6)), state: t => it.filter(q => t >= q.label.t - 0.1).length, build: V => {
  const w = V.R.x1 - V.R.x0, cx = (V.R.x0 + V.R.x1) / 2, f = it.map(q => K.fit(q.label.text, Math.min(w / n - 60, 600), 2, [54, 40], 800)), th = Math.max(...f.map(q => K.tagSize(q)[1]));
  const fm = s.props.most && K.fit(s.props.most.text, n > 1 ? Math.min(520, (V.R.x1 - V.R.x0) / n * 0.95 - 60) : 520, 2, [44, 40], 800), r = Math.min(V.lay.hr * 0.3, w / n / (s.props.most ? 9 : 8)), y = (V.R.y0 + V.R.y1) / 2 + th / 2 + 60, right = V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132), hx = V.lay.hx, left = hx + (V.R.x0 - hx) / 1.3, inner = hx + (right - hx) / 1.3, gapX = (w / n) * (s.props.most ? 0.8 : 0.62), px = i => cx + (i - (n - 1) / 2) * gapX, R = r * 1.15;
  V.fits = V.fits && f.every(q => q.ok) && r > 34 && y - R - 70 - th > V.R.y0;
  return [{ Z: 1.06, logs: true, draw: t => it.forEach((q, i) => {
    const t0 = i === 0 ? s.show : Math.max(s.show, Math.min(q.label.t - 0.35, s.when(q.label, 0.9) - 0.6)), a = pr(t, t0, 0.35), x = px(i), yy = y - 26 * (1 - sm((t - t0) / 0.7)) + 7 * Math.sin(t * 1.1 + i * 2); if (a <= 0.004) return;
    K.molecule(q.molecule, x, yy, r, 0.06 * Math.sin(t * 0.7 + i), { a });
    K.log({ k: "dock", id: `mol${i}`, a: K.alpha() * a, c: [...K.pt(x, yy), R * K.scaleNow()] });
    if (fm && q.molecule === "carbon-dioxide") chipAt(fm, clamp(n < 2 ? x : i === 0 ? Math.min(x, cx - K.tagSize(fm)[0] / 2 - 14) : Math.max(x, cx + K.tagSize(fm)[0] / 2 + 14), left + K.tagSize(fm)[0] / 2 + 10, inner - K.tagSize(fm)[0] / 2 - 10),   /* under carbon dioxide only: it never reaches across to the water */ Math.min(yy + R + 30 + K.tagSize(fm)[1] / 2, V.lay.hy + (V.R.y1 - V.lay.hy) / 1.3 - K.tagSize(fm)[1] / 2), pr(t, Math.max(t0 + 0.3, s.props.most.t - 0.3), 0.3));
    const [tw] = K.tagSize(f[i]); K.tag(`mol${i}t`, f[i], clamp(x, left + tw / 2 + 10, inner - tw / 2 - 10), yy - R - 64 - th / 2, [x, yy - R], pr(t, t0 + 0.32, 0.3), { target: `mol${i}`, bar: [C.blue, C.coral][i] });
  }) }];
} }; };

const chipAt = (f, x, y, a) => K.chip(f, x, y, a);
/* where the lungs stand in a place, as the hero layer draws them */
const lungsAt = V => { if (V.name === "organ-space") return { x: V.lay.hx, y: V.lay.hy, r: V.lay.hr }; const r = V.lay.hr * 0.97; return { x: V.lay.hx, y: V.rest - r * 0.86 * 0.98, r }; };
/* ---------- blood carries the carbon to the lungs: a vessel with one gentle bend, red cells that never leave it, and one bicarbonate that travels on the word */
X["blood-route"] = s => { const tw = s.props.word.t; return { texts: list(title(s.props.text)), hero: "lungs", solo: true, steady: true, foot: "Simplified route, not to scale", scaleNote: true, opts: () => ({ clear: true }), events: [ev(tw, "move", 0.7)], state: t => (t > tw + 0.2 ? 1 : 0) + (t > tw + 2.1 ? 1 : 0), build: V => {
  const L = lungsAt(V), p = [[L.x + L.r * 0.55, L.y + L.r * 0.1], [L.x + L.r * 0.2, L.y + L.r * 0.14], [L.x - L.r * 0.2, L.y + L.r * 0.14], [L.x - L.r * 0.55, L.y + L.r * 0.1]], wv = L.r * 0.13;   /* seen only between the lungs, halfway up: it comes from behind one lung's inner side and goes into the other's, hilum to hilum. Nothing runs below or beside the lungs */   /* below the lungs, up the gap between them, and behind the left lung's inner edge halfway up: its hilum */   /* in from out of view, up the middle and into the left lung at its hilum, on its inner side halfway up: never a blind end at a lung's tip */
  const pts = Array.from({ length: 33 }, (_, i) => K.bez(p, i / 32)), cell = (u, k) => K.bez(p, u);
  return [{ Z: 1.15, logs: true, draw: t => {   /* farther back than the lungs (Z 1.1), so the vessel passes behind the lung's inner edge, halfway up */
    const c = K.ctx;
    if (!c.dry) { K.line(pts, wv * 1.18, Q.coralD); K.line(pts, wv, Q.coral); A(0.3, () => K.line(pts.map(([a, b]) => [a - wv * 0.1, b - wv * 0.14]), wv * 0.16, Q.off)); }
    let n = 0, cut = 0; for (let i = 0; i < 16; i++) { const u = ((i / 16 + t * 0.06) % 1 + 1) % 1, [x, y] = cell(u), side = (i % 3 - 1) * wv * 0.22, q = K.pt(x, y + side), hidden = u < 0.3 || u > 0.7;   /* behind a lung */ n++; if (hidden) cut++; if (!c.dry) { const ca = Math.min(1, u * 8, (1 - u) * 7); K.circ(x, y + side, wv * 0.2); K.fill("#c8443e", ca); K.circ(x, y + side, wv * 0.08); K.fill("#e8877c", ca); }   /* red cells: round discs with paler middles */ }
    K.log({ k: "set", id: "red-cells", n, cut, a: 1 });
    const u = 0.36 + 0.56 * glide((t - tw + 0.1) / 2.4), [x, y] = cell(u), a = 1 - clamp((u - 0.84) / 0.07);   // it slips behind the lungs before it fades
    if (a > 0.004) K.molecule("bicarbonate", x, y, wv * 0.15, -0.2, { a });
  } }];
} }; };

/* ---------- breathing out: one carbon dioxide rises up the windpipe and leaves at the top, calmly, then the next one. The lungs never move */
const SCALE = s => (/scale|simplif/i.test((s.limits || []).join(" ")) ? [] : ["Simplified illustration, not to scale"]);   // molecules are drawn far larger than life: the note shows for the whole shot unless its limits already say so
K.SCALE = SCALE;
X["breathe-out"] = s => { const tw = s.props.word ? s.props.word.t : s.t0 + 0.35, gap = 1.9, from = Math.min(tw - 0.1, s.t0 + 0.25); return { texts: list(title(s.props.text)), hero: "lungs", solo: true, steady: true, foot: ["Carbon dioxide is invisible", ...K.SCALE(s)], scaleNote: true, opts: () => ({ clear: true }), events: [ev(tw, "move", 0.7)], state: t => Math.max(0, Math.floor((t - from) / gap) + 1), build: V => {
  const L = lungsAt(V), path = [[L.x, L.y - L.r * 0.52], [L.x, L.y - L.r * 0.8], [L.x, L.y - L.r * 1.1], [L.x + L.r * 0.06, L.y - L.r * 1.45]];   /* up the windpipe from above the fork and out of the top: never across the fork or through lung tissue */
  return [{ Z: 1.05, logs: true, draw: t => {
    const k = Math.floor((t - from) / gap); if (k < 0) return; const u = glide((t - from - k * gap) / 1.8), a = Math.min(clamp(u / 0.12), 1 - clamp((u - 0.78) / 0.2)), q = K.bez(path, u);
    if (a > 0.004) K.molecule("carbon-dioxide", q[0], q[1], L.r * 0.045, Math.PI / 2, { a });   /* small beside the organ, and upright in the windpipe */
  } }];
} }; };
})();

/* ---------- Short 01's mechanisms, round 2 */
(() => {
const { C, A, clamp, lerp, sm, pr, PALETTE: Q } = K, X = K.ACTS;
const ev = (t, kind = "reveal", weight = 0.6) => ({ t, kind, weight });
const title = p => p && { k: "title", text: p.text, t: p.t, id: p.key };
const list = (...l) => l.filter(Boolean);
/* one short chain of stored fuel: four carbons with their hydrogens. Not a logged molecule: it's part of a fat, drawn whole */
const chain = (x, y, r, a) => K.unlocked(() => K.A(a * (K.molFade ?? 1), () => {
  const cs = [-1.5, -0.5, 0.5, 1.5].map((u, i) => [x + u * r * 2.2, y + (i % 2 ? 0.55 : -0.55) * r]);
  for (let i = 0; i < 3; i++) K.line([cs[i], cs[i + 1]], r * 0.28, "#c9dde2");
  const hs = cs.map(([cx, cy], i) => { const d = i % 2 ? 1 : -1, b = r * 1.75, out = [[-0.57, 0.82], [0.57, 0.82]].map(([sx, sy]) => [cx + sx * b, cy + d * sy * b]); if (i === 0) out.push([cx - b, cy + d * 0.2 * b]); if (i === cs.length - 1) out.push([cx + b, cy + d * 0.2 * b]); return out; });   // CH3 at each end, CH2 between: two hydrogens on every inner carbon
  hs.forEach((l, i) => l.forEach(h => { K.line([cs[i], h], r * 0.2, "#c9dde2"); K.ball(h[0], h[1], r * 0.55, "#f2f1f0", "#93a7ae"); }));
  cs.forEach(([cx, cy]) => K.ball(cx, cy, r, "#ffd83d", "#a97a08"));
  K.log({ k: "chain", id: "chain", a: K.alpha(), h: hs.map(l => l.length), atoms: [...cs.map(([x, y]) => [...K.pt(x, y), r * K.scaleNow()]), ...hs.flat().map(([x, y]) => [...K.pt(x, y), r * 0.55 * K.scaleNow()])] });
}));
/** a small label chip under a molecule, the same style as a tag but with no thread: "most of the fat's mass" */
const chip = K.chip = (f, x, y, a) => { if (a <= 0.004) return; const [w, h] = K.tagSize(f), pw = K.placeWords; K.placeWords = 1; try { K.unlocked(() => A(a * pw, () => { K.rr(x - w / 2, y - h / 2, w, h, 16); K.fill(C.off); K.rr(x - w / 2, y - h / 2, 12, h, [16, 0, 0, 16]); K.fill(C.blue); K.log({ k: "tag", id: "most", group: "most", a: K.alpha(), ...K.box(x - w / 2, y - h / 2, w, h) }); f.rows.forEach((r, i) => K.text(r, x + 4, y + f.size * 0.04 + (i - (f.rows.length - 1) / 2) * f.size * 1.16, f.size, C.ink, { bg: C.off, id: `most#${i}`, role: "tag", group: "most" })); })); } finally { K.placeWords = pw; } };

/* ---------- the reaction: a short chain of fat and one oxygen meet in a ring of many steps, and carbon dioxide and water come out.
 * Simplified on purpose: the atoms aren't traced, and one of each kind is never an amount */
X.reaction = s => { const p = s.props, tw = p.word.t; return { texts: list(title(p.text)), solo: true, hold: true, foot: K.SCALE(s), scaleNote: true, opts: () => ({ clear: true }), events: [ev(Math.max(s.t0 + 0.6, tw - 1.2), "move", 0.6), ev(Math.max(s.t0 + 1.55, tw - 0.25), "change", 0.8)], state: t => (t > Math.max(s.t0 + 1.55, tw - 0.25) ? 1 : 0), build: V => {
  const { hx, hy, hr } = V.lay, r = Math.min(hr * 0.15, 54), cx = hx, cy = hy - hr * 0.05, ring = r * 3.4, fm = p.most && K.fit(p.most.text, 520, 2, [44, 38], 800);
  return [{ Z: 1.06, logs: true, draw: t => {
    const t1 = Math.max(s.t0 + 0.6, tw - 1.2), g = sm((t - t1) / 1.1), gone = clamp((g - 0.8) / 0.2), out = pr(t, t1 + 0.95, 0.4);   // they meet before the word, and what comes out is there as it's said
    if (!K.ctx.dry) { const ra = Math.min(pr(t, t1 - 0.2, 0.4), 1 - pr(t, t1 + 1.8, 0.5)); if (ra > 0.004) A(ra, () => { K.circ(cx, cy, ring); K.ctx.lineWidth = r * 0.22; K.ctx.setLineDash([r * 0.5, r * 0.4]); K.ctx.strokeStyle = Q.mint; K.ctx.stroke(); K.ctx.setLineDash([]); }); }
    const fx = lerp(cx - hr * 0.62, cx - r * 1.4, g), ox = lerp(cx + hr * 0.62, cx + r * 2.6, g),   /* they meet in the ring but never touch: oxygen is never drawn bonded to the chain */ k = lerp(1, 0.45, g), drift = 8 * Math.sin(t * 1.2);
    if (gone < 1) { chain(fx, cy + drift, r * 0.62 * k, 1 - gone); K.molecule("oxygen", ox, cy - drift, r * k, 0.1 * Math.sin(t), { a: 1 - gone }); }
    if (out > 0.004) { const dx = hr * 0.55; K.molecule("carbon-dioxide", cx - dx, cy + ring * 1.15, r, 0, { a: out }); K.molecule("water-molecule", cx + dx, cy + ring * 1.15, r, 0, { a: out }); if (fm) chip(fm, cx - dx, cy + ring * 1.15 + r * 2.4 + K.tagSize(fm)[1] / 2, pr(t, t1 + 1.2, 0.3)); }
  } }];
} }; };

/* ---------- the same route: two dotted strands, each with its own label, meet as one route. A dot travels each at the same speed */
/* routes into a subject the scene before named (such as the lungs): two strands, each tied to its label, meet as one route that runs into the subject, drawn small enough to leave the route room. A dot then leaves through the top, the way the breath goes */
const routesTo = (s, V) => {
  const p = s.props, { hx, hy, hr } = V.lay, tall = !V.wide, fa = K.fit(p.a.text, tall ? 330 : 420, 2, [44, 38], 800), fb = K.fit(p.b.text, tall ? 330 : 420, 2, [44, 38], 800), [taw, tah] = K.tagSize(fa), [tbw, tbh] = K.tagSize(fb), th = Math.max(tah, tbh);
  const T = hy + (V.R.y0 - hy) / 1.3, B = hy + (V.R.y1 - hy) / 1.3, L = hx + (V.R.x0 - hx) / 1.3 + 10, Rr = hx + ((V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132)) - hx) / 1.3 - 10;   /* inside the frame even when the camera has pushed in */
  let ends, join, lung, R;
  if (tall) { R = Math.min(hr * 0.62, (B - T) * 0.21); lung = [hx, T + (B - T) * 0.28]; const yb = B - th - 40; join = [hx, Math.min(lung[1] + R * 1.45, yb - 80)]; ends = [[Math.max(L + taw / 2, hx - (Rr - L) * 0.3), yb], [Math.min(Rr - tbw / 2, hx + (Rr - L) * 0.3), yb]]; }
  else { R = hr * 0.62; lung = [hx + hr * 0.75, hy - R * 0.1]; const left0 = hx + (V.R.x0 - hx) * 1.05, up = clamp(hy - T - tah - 44, hr * 0.25, hr * 0.6), dn = clamp(B - hy - tbh - 44, hr * 0.25, hr * 0.6); join = [hx - hr * 0.55, hy]; ends = [[left0, hy - up], [left0, hy + dn]]; }
  if (tall) join = [Math.min(Rr - 40, lung[0] + R * 1.6), lung[1] + R * 0.5]; else { lung = [hx - hr * 0.35, hy - R * 0.1]; join = [lung[0] + R * 1.7, lung[1] + R * 0.5]; const right0 = hx + (V.R.x1 - hx) * 1.05; ends = ends.map(([, y]) => [right0, y]); }   /* beside the near lung, never below the lungs: nothing may look like an airway under them */
  const into = [lung[0] + R * 1.4, lung[1] + R * 0.12], bend = [join[0], into[1]];   /* it ends beside the lungs, never touching them: no vessel enters an outer side, and nothing runs under them */   /* the one shared vessel comes in from the side, passes behind the near lung, crosses the gap at mid-height and enters the far lung's inner side: its hilum */
  const strand = (e, u) => { const c = tall ? [join[0], e[1]] : [lerp(e[0], join[0], 0.55), e[1] + (join[1] - e[1]) * 0.15], v = 1 - u; return [v * v * e[0] + 2 * v * u * c[0] + u * u * join[0], v * v * e[1] + 2 * v * u * c[1] + u * u * join[1]]; };
  const shared = u => { const v = 1 - u; return [v * v * join[0] + 2 * v * u * bend[0] + u * u * into[0], v * v * join[1] + 2 * v * u * bend[1] + u * u * into[1]]; }, vessel = (pts, w) => { K.line(pts, w * 1.2, Q.coralD); K.line(pts, w, Q.coral); };
  return [{ Z: 1.06, logs: true, draw: t => {
    if (!K.ctx.dry) {
      for (const e of ends) vessel(Array.from({ length: 21 }, (_, i) => strand(e, i / 20)), R * 0.12);
      vessel(Array.from({ length: 21 }, (_, i) => shared(i / 20)), R * 0.15);   // blood's route, in the vessels' colour: not beads, not an airway
      const u = ((t * 0.26) % 1 + 1) % 1; for (const e of ends) { const [x, y] = u < 0.55 ? strand(e, u / 0.55) : shared((u - 0.55) / 0.45); K.circ(x, y, R * 0.07); K.fill(Q.off, Math.min(1, u * 8, (1 - u) * 5)); }   // both dots take the same route at the same speed, and go in behind the lung
    }
    K.subject(p.end, t, lung[0], lung[1], R, { steady: true, id: "end" });   // drawn last: the vessel passes behind it
    [[ends[0], fa, p.a, "strandA", taw], [ends[1], fb, p.b, "strandB", tbw]].forEach(([e, f, q, id, tw], i) => {
      const at = tall ? e : strand(e, 0.12); K.log({ k: "dock", id, a: K.alpha(), c: [...K.pt(...at), 14 * K.scaleNow()] }); const [, h] = K.tagSize(f);
      if (tall) K.tag(`${id}t`, f, clamp(e[0], L + tw / 2, Rr - tw / 2), e[1] + 30 + h / 2, [e[0], e[1] + 12], pr(t, s.when(q, 0.9), 0.3), { target: id, bar: [C.blue, C.coral][i] });
      else K.tag(`${id}t`, f, Math.min(Rr - tw / 2 - 10, at[0] - 16 + tw / 2), clamp(e[1] + (i ? 1 : -1) * (h / 2 + 24), T + h / 2 + 10, B - h / 2 - 10), [at[0], at[1] + (i ? 10 : -10)], pr(t, s.when(q, 0.9), 0.3), { target: id, bar: [C.blue, C.coral][i] });
    });
  } }];
};
X.routes = s => { const p = s.props; return { texts: list(title(p.text)), solo: true, hold: true, ...(p.end ? { steady: true } : {}), opts: () => ({ clear: true }), events: [ev(Math.min(p.a.t, p.b.t), "reveal", 0.6), ev(Math.max(p.a.t, p.b.t), "label", 0.45)], build: V => { if (p.end) return routesTo(s, V);
  const { hx, hy, hr } = V.lay, left0 = hx + (V.R.x0 - hx) * 1.05, join = [hx + hr * 0.25, hy], exit = [hx + hr * 1.5, hy], fa = K.fit(p.a.text, 420, 2, [46, 38], 800), fb = K.fit(p.b.text, 420, 2, [46, 38], 800), T = hy + (V.R.y0 - hy) / 1.45, B = hy + (V.R.y1 - hy) / 1.45;
  const up = clamp(hy - T - K.tagSize(fa)[1] - 44, hr * 0.25, hr * 0.6), dn = clamp(B - hy - K.tagSize(fb)[1] - 44, hr * 0.25, hr * 0.6), ends = [[left0, hy - up], [left0, hy + dn]];   /* each strand spreads only as far as its label leaves room beyond it */
  const strand = (e, u) => { const c = [lerp(e[0], join[0], 0.55), e[1] + (join[1] - e[1]) * 0.15]; const v = 1 - u; return [v * v * e[0] + 2 * v * u * c[0] + u * u * join[0], v * v * e[1] + 2 * v * u * c[1] + u * u * join[1]]; };
  return [{ Z: 1.06, logs: true, draw: t => {
    const c = K.ctx; if (!c.dry) {
      for (const e of ends) for (let i = 0; i < 22; i++) { const [x, y] = strand(e, i / 22); K.circ(x, y, 9); K.fill(Q.mint); }
      for (let i = 0; i <= 14; i++) { K.circ(lerp(join[0], exit[0], i / 14), join[1], 11); K.fill(Q.mint); }
      const u = ((t * 0.28) % 1 + 1) % 1; for (const e of ends) { const [x, y] = u < 0.6 ? strand(e, u / 0.6) : [lerp(join[0], exit[0], (u - 0.6) / 0.4), join[1]]; K.circ(x, y, 17); K.fill(Q.off, Math.min(1, u * 8, (1 - u) * 8)); }
    }
    [[ends[0], fa, p.a, "strandA"], [ends[1], fb, p.b, "strandB"]].forEach(([e, f, q, id], i) => {
      const at = strand(e, 0.62); K.log({ k: "dock", id, a: K.alpha(), c: [...K.pt(...at), 14 * K.scaleNow()] });
      const [tw, th] = K.tagSize(f), L = hx + (V.R.x0 - hx) / 1.45 + 30; K.tag(`${id}t`, f, Math.max(L + tw / 2 + 10, at[0] - 44 - tw / 2), clamp(e[1] + (i ? 1 : -1) * (th / 2 + 24), T + th / 2 + 10, B - th / 2 - 10), [at[0] + (i ? -10 : -10), at[1] + (i ? 10 : -10)], pr(t, s.when(q, 0.9), 0.3), { target: id, bar: [C.blue, C.coral][i] });
    });
  } }];
} }; };

/* ---------- some, not all: carbon dioxide drifts out across the frame. A few are marked, and the edge always cuts the stream, so nothing can be counted */
X["some-marked"] = s => { const p = s.props; return { texts: list(title(p.text)), solo: true, hold: true, foot: K.SCALE(s), scaleNote: true, opts: () => ({ clear: true }), events: [ev(p.marked.t, "label", 0.6), ...(p.other ? [ev(p.other.t, "label", 0.4)] : [])], build: V => {
  const { hx, hy, hr } = V.lay, from = [-K.W / 2 - 200, hy + hr * 0.9], to = [K.W / 2 + 200, hy - hr * 1.1], n = 9, r = Math.min(26, hr * 0.07), fm = K.fit(p.marked.text, 520, 2, [46, 38], 800), fo = p.other && K.fit(p.other.text, 480, 2, [42, 36], 800);
  const at = (i, t) => { const u = ((i / n + t * 0.035) % 1 + 1) % 1; return [lerp(from[0], to[0], u) + 40 * Math.sin(i * 2.1), lerp(from[1], to[1], u) + 90 * Math.sin(i * 1.7 + u * 3)]; }, MARK = [3, 7];
  return [{ Z: 1.06, logs: true, draw: t => {
    let cut = 0, seen = 0;
    for (let i = 0; i < n; i++) { const [x, y] = at(i, t), e = K.edgeCut(x, y, r * 3.2); if (e < 0) continue; seen++; cut += e;
      K.molecule("carbon-dioxide", x, y, r, 0.3 * Math.sin(t * 0.6 + i), { set: "stream" });
      if (MARK.includes(i) && !K.ctx.dry) { K.circ(x, y, r * 3.3); K.ctx.lineWidth = 5; K.ctx.strokeStyle = Q.mint; K.ctx.stroke(); } }
    for (const [ex, ey, ph] of [[0, hy - hr * 0.3, 0], [K.W, hy + hr * 0.4, 2]]) { const [x, y] = K.unpt(ex + 10 * Math.sin(t * 0.5 + ph), K.pt(0, ey + 30 * Math.sin(t * 0.4 + ph))[1]), e = K.edgeCut(x, y, r * 3.2); K.molecule("carbon-dioxide", x, y, r, 0.2 + 0.2 * Math.sin(t * 0.5 + ph), { set: "stream" }); if (e >= 0) { seen++; cut += e; } }   /* two sit on the frame's own edge wherever the camera is, so it always cuts some; measured */
    K.log({ k: "set", id: "co2-stream", n: seen, cut, a: 1 });
    const pick = (list, want, when, all) => { const o = list.map(i => [i, at(i, when)]).sort((a, b) => Math.hypot(a[1][0] - want[0], a[1][1] - want[1]) - Math.hypot(b[1][0] - want[0], b[1][1] - want[1])); return all ? o.map(([i]) => i) : o[0]; };
    const tag = (f, q, want, id, bar, side, from = MARK) => { const d = side < 0 ? 3.3 : 1.7, [tw, th] = K.tagSize(f), L = hx + (V.R.x0 - hx) / 1.3, Rr = hx + ((V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132)) - hx) / 1.3, B = hy + (V.R.y1 - hy) / 1.45, T = hy + (V.R.y0 - hy) / 1.3, tx = clamp(hx, L + tw / 2 + 10, Rr - tw / 2 - 10), ty = side < 0 ? B - th / 2 : T + th / 2;
      const clear = i => { let worst = 1e9; for (let u = s.when(q, 0.9); u <= s.t1 + 1e-6; u += 0.2) { const [x, y] = at(i, u); worst = Math.min(worst, Math.hypot(Math.max(0, Math.abs(x - tx) - tw / 2), Math.max(0, Math.abs(y - ty) - th / 2)) - r * d * 1.2); } return worst; }, order = pick(from, want, q.t, true), i = order.find(k => clear(k) > 24) ?? order.reduce((a, k) => (clear(k) > clear(a) ? k : a)), [x, y] = at(i, t);   /* the one it's tied to never passes under its own label, for the whole shot */
      K.log({ k: "dock", id, a: K.alpha(), c: [...K.pt(x, y), r * d * K.scaleNow()] }); K.tag(`${id}t`, f, tx, ty, [x, side < 0 ? y + r * d : y - r * d], pr(t, s.when(q, 0.9), 0.3), { target: id, bar }); };
    tag(fm, p.marked, [hx, hy], "marked", C.blue, -1);   /* each tag keeps the one it was tied to when it was said */
    if (fo) tag(fo, p.other, [hx + hr * 0.4, hy + hr * 0.15], "other", C.off, 1, [0, 1, 2, 4, 5, 6, 8]);   // a second tag on one that isn't ringed: the rest comes from other fuels
  } }];
} }; };

/* ---------- warnings: when the effect is said, a small ring of dots tilts and turns slowly beside the subject. Calm, never a fall.
 * The ring acts the effect out, so its words aren't printed again: the caption already says them */
const warn = X.warning;
X.warning = s => { const r = warn(s), e = s.props.effect; if (!e) return r; return { ...r, texts: r.texts.filter(b => b.id !== e.key), build: V => [{ Z: 1.05, draw: t => { if (K.ctx.dry) return; const a = pr(t, e.t - 0.1, 0.4), { hx, hy, hr } = V.lay, x = hx, y = hy - hr * 1.22; if (a <= 0.004) return; A(a, () => K.at(x, y, 1, 0, () => { const tilt = 0.35 * Math.sin(t * 0.5); for (let i = 0; i < 6; i++) { const q = i / 6 * K.TAU + t * 0.6, px = Math.cos(q) * 78, py = Math.sin(q) * 30; K.circ(px * Math.cos(tilt) - py * Math.sin(tilt), px * Math.sin(tilt) + py * Math.cos(tilt), 15); K.fill(i % 2 ? Q.off : Q.mint); } }));   /* round, solid dots on a tilted ring, only once the effect is said: never faint marks that read as words */ } }] }; };
K.fatChain = chain;
/** where a molecule of half-width w (in the place's units) sits in the frame, measured through the camera: -1 out of it, 0 inside, 1 cut by its edge */
K.unpt = (sx, sy) => { const { a, b, c, d, e, f } = K.ctx.getTransform(), det = a * d - b * c, x = sx - e, y = sy - f; return [(d * x - c * y) / det, (a * y - b * x) / det]; };   // the place's point under a frame point
K.edgeCut = (x, y, w) => { const q = K.pt(x, y), d = w * K.scaleNow(); if (q[0] + d < 0 || q[0] - d > K.W || q[1] + d < 0 || q[1] - d > K.H) return -1; return q[0] - d < 0 || q[0] + d > K.W || q[1] - d < 0 || q[1] + d > K.H ? 1 : 0; };   /* the oxygen stream part draws the same short chain of stored fuel */
})();

/* ---------- oxygen comes in: a short chain of stored fuel on one side, and oxygen streaming in from the frame's edge to meet it.
 * The edge always cuts the stream, so the oxygen can't be counted as an amount */
(() => {
const { C, clamp, lerp, sm, pr, PALETTE: Q } = K, X = K.ACTS;
const ev = (t, kind = "reveal", weight = 0.6) => ({ t, kind, weight });
const title = p => p && { k: "title", text: p.text, t: p.t, id: p.key };
const list = (...l) => l.filter(Boolean);
X["oxygen-in"] = s => { const p = s.props; return { texts: list(title(p.text)), solo: true, hold: true, foot: K.SCALE(s), scaleNote: true, opts: () => ({ clear: true }), events: [ev(s.t0 + 0.3, "move", 0.5), ev(p.label.t, "label", 0.6)], state: t => (t > p.label.t ? 1 : 0), build: V => {
  const { hx, hy, hr } = V.lay, r = Math.min(30, hr * 0.08), cx = hx - hr * 0.55, cy = hy, f = K.fit(p.label.text, 480, 2, [46, 38], 800), n = 7;
  const at = (i, t) => { const u = ((i / n + t * 0.09) % 1 + 1) % 1, x0 = K.W / 2 + 160, x1 = cx + r * 12, y = cy + (i % 3 - 1) * hr * 0.3 * (1 - u * 0.5) + 14 * Math.sin(t + i); return [lerp(x0, x1, u), y, u]; };   /* evenly spaced, and each one fades before it reaches the one already there */
  return [{ Z: 1.06, logs: true, draw: t => {
    K.fatChain(cx, cy, r * 1.15, 1); const dock = [cx + r * 9, cy];   /* free beside the chain, never bonded to it */ K.molecule("oxygen", dock[0], dock[1] + 6 * Math.sin(t * 0.9), r, 0.15);
    let seen = 0, cut = 0;
    for (let i = 0; i < n; i++) { const [x, y, u] = at(i, t), a = Math.min(1, (1 - u) * 3.2), e = K.edgeCut(x, y, r * 2.2); if (a <= 0.004) continue; if (e >= 0) { seen++; cut += e; } K.molecule("oxygen", x, y, r, 0.3 * Math.sin(t + i), { a, set: "stream" }); }
    for (const ey of [cy - hr * 0.5, cy + hr * 0.55]) { const [x, y] = K.unpt(K.W - 6 + 8 * Math.sin(t * 0.7 + ey), K.pt(0, ey)[1]), e = K.edgeCut(x, y, r * 2.2); K.molecule("oxygen", x, y, r, 0.4, { set: "stream" }); if (e >= 0) { seen++; cut += e; } }   /* two sit on the frame's own edge wherever the camera is, so it always cuts some; measured */
    K.log({ k: "set", id: "o2-stream", n: seen, cut, a: 1 });
    const lead = [dock[0], dock[1] + 6 * Math.sin(t * 0.9)], [tw, th] = K.tagSize(f), T = hy + (V.R.y0 - hy) / 1.4; K.log({ k: "dock", id: "o2", a: K.alpha(), c: [...K.pt(lead[0], lead[1]), r * 1.6 * K.scaleNow()] });
    K.tag("o2t", f, clamp(lead[0], hx + (V.R.x0 - hx) / 1.4 + tw / 2 + 10, hx + (Math.min(V.R.x1, K.W / 2 - 132) - hx) / 1.4 - tw / 2 - 10), Math.max(T + th / 2 + 10, lead[1] - r * 1.6 - 60 - th / 2), [lead[0], lead[1] - r * 1.4], pr(t, s.when(p.label, 0.9), 0.3), { target: "o2", bar: C.blue });
  } }];
} }; };
})();
