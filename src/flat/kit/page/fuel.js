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

/* ---------- bicarbonate, the form most carbon travels in: one carbon, three oxygens (one double bond) and one hydrogen (its ion brackets left out at this size) */
K.MOLS.bicarbonate = { atoms: [["C", 0, 0], ["O", 0, -2.05], ["O", -1.78, 1.03], ["O", 1.78, 1.03], ["H", -3.1, 2.1]], bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [2, 4, 1]] };   /* no ion brackets: at this size they read as stray marks beside it */

/* ---------- a fatty acid, fat's own building block: CH3-(CH2)6-COOH, a zigzag of eight carbons. Its two hydrogens on every inner carbon, three on the end and the acid group (C=O and O-H) are drawn as they are.
 * x, y: its middle. b: the gap between carbons. Returns every atom, [x, y, r, element], for the checks */
K.fattyAcid = (x, y, b, rC = b * 0.45) => {
  const n = 8, cs = Array.from({ length: n }, (_, i) => [x + (i - (n - 1) / 2) * b, y + (i % 2 ? 0.3 : -0.3) * b]), L = b * 0.8, rH = rC * 0.55, rO = rC * 0.85, line = (p, q, w = rC * 0.2) => K.line([p, q], w, "#c9dde2"), atoms = [];
  for (let i = 0; i < n - 1; i++) line(cs[i], cs[i + 1], rC * 0.26);
  const hs = cs.map(([cx, cy], i) => { if (i === n - 1) return []; const d = i % 2 ? 1 : -1, out = [[-0.57, 0.82], [0.57, 0.82]].map(([sx, sy]) => [cx + sx * L, cy + d * sy * L]); if (i === 0) out.push([cx - L, cy + d * 0.2 * L]); return out; });
  const [ax, ay] = cs[n - 1], d = (n - 1) % 2 ? 1 : -1, o1 = [ax + 0.45 * L, ay + d * 0.9 * L], o2 = [ax + L, ay - d * 0.25 * L], h2 = [o2[0] + 0.55 * L, o2[1] - d * 0.6 * L];
  for (const k of [-1, 1]) line([ax + k * rC * 0.16, ay], [o1[0] + k * rC * 0.16, o1[1]], rC * 0.14);   // C=O, a double bond
  line([ax, ay], o2); line(o2, h2);
  hs.forEach((l, i) => l.forEach(h => { line(cs[i], h); K.ball(h[0], h[1], rH, "#f2f1f0", "#93a7ae"); atoms.push([...h, rH, "H"]); }));
  K.ball(h2[0], h2[1], rH, "#f2f1f0", "#93a7ae"); atoms.push([...h2, rH, "H"]);
  for (const o of [o1, o2]) { K.ball(o[0], o[1], rO, "#23b1dc", "#0d5f82"); atoms.push([...o, rO, "O"]); }
  cs.forEach(([cx, cy]) => { K.ball(cx, cy, rC, "#ffd83d", "#a97a08"); atoms.push([cx, cy, rC, "C"]); });
  return { atoms, h: hs.map(l => l.length) };
};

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
  K.unlocked(() => { K.fattyAcid(0, -2, 3.3, 1.9); });   /* the same fatty acid as the big one: never a tiny four-carbon molecule */
} };

/* ---------- one or two molecules, one of each kind and the same size, each appearing on its own word with a label tied to it */
X.molecules = s => { const it = s.props.items, n = it.length; return { texts: list(title(s.props.text)), solo: true, hold: true, foot: K.SCALE(s), scaleNote: true, opts: () => ({ clear: true }), events: it.map((q, i) => ev(q.label.t, i ? "change" : "reveal", 0.6)), state: t => it.filter(q => t >= q.label.t - 0.1).length, build: V => {
  const w = V.R.x1 - V.R.x0, cx = (V.R.x0 + V.R.x1) / 2, f = it.map(q => K.fit(q.label.text, Math.min(w / n - 60, 600), 2, [54, 40], 800)), th = Math.max(...f.map(q => K.tagSize(q)[1]));
  const fm = s.props.most && K.fit(s.props.most.text, n > 1 ? Math.min(520, (V.R.x1 - V.R.x0) / n * 0.95 - 60) : 520, 2, [44, 40], 800), r = Math.min(V.lay.hr * 0.3, w / n / (s.props.most ? 10 : 9)),   /* small enough that two side by side always keep a clear gap */ y = (V.R.y0 + V.R.y1) / 2 + th / 2 + 60, right = V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132), hx = V.lay.hx, left = hx + (V.R.x0 - hx) / 1.3, inner = hx + (right - hx) / 1.3, gapX = (w / n) * (s.props.most ? 0.84 : 0.68), px = i => cx + (i - (n - 1) / 2) * gapX, R = r * 1.15;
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
const lungsAt = V => K.heroAt(V);   /* exactly where the lungs are drawn (a capped size included), so vessels and routes meet them at the hilum and windpipe, never at an outer edge */
/* ---------- blood carries the carbon to the lungs: a vessel with one gentle bend, red cells that never leave it, and one bicarbonate that travels on the word */
X["blood-route"] = s => { const tw = s.props.word.t; return { texts: list(title(s.props.text)), hero: "lungs", solo: true, steady: true, foot: "Simplified route, not to scale", scaleNote: true, opts: () => ({ clear: true }), events: [ev(tw, "move", 0.7)], state: t => (t > tw + 0.2 ? 1 : 0) + (t > tw + 2.1 ? 1 : 0), build: V => {
  const L = lungsAt(V), R = L.r, H = [L.x + R * 0.08, L.y + R * 0.38], F = [L.x + R * 0.04, L.y + R * 0.02], hl = [L.x - R * 0.42, L.y - 0.04 * R], hr = [L.x + R * 0.42, L.y - 0.04 * R], wv = R * 0.11;   /* the heart sits between the lungs' lower lobes, in front; from its top two vessels run out sideways into each lung's hilum. Nothing runs straight down below the windpipe */
  /* the heart sits low between the lungs, in front; its trunk rises behind them and splits into each lung at its hilum, inner side, halfway up. Blood carries the carbon along it into the left lung */
  const seg = (a, b, k = 12) => Array.from({ length: k + 1 }, (_, i) => [lerp(a[0], b[0], i / k), lerp(a[1], b[1], i / k)]), trunk = seg([H[0], H[1] - R * 0.05], F, 4), left = seg(F, hl), right = seg(F, hr), path = [...trunk, ...left.slice(1)];
  const cell = u => { const f = clamp(u) * (path.length - 1), k = Math.min(path.length - 2, Math.floor(f)), e = f - k; return [lerp(path[k][0], path[k + 1][0], e), lerp(path[k][1], path[k + 1][1], e)]; }, vessel = pts => { K.line(pts, wv * 1.18, Q.coralD); K.line(pts, wv, Q.coral); };
  return [{ Z: 1.15, logs: true, draw: t => {   /* farther back than the lungs (Z 1.1): the trunk and its branches pass behind them */
    const c = K.ctx;
    if (!c.dry) { vessel(trunk); vessel(left); vessel(right); }
    let n = 0, cut = 0; for (let i = 0; i < 14; i++) { const u = ((i / 14 + t * 0.07) % 1 + 1) % 1, [x, y] = cell(u), hidden = u > 0.62 || u < 0.08;   /* behind a lung, or still in the heart */ n++; if (hidden) cut++; if (!c.dry) { const ca = Math.min(1, u * 8, (1 - u) * 7); K.circ(x, y, wv * 0.24); K.fill("#c8443e", ca); K.circ(x, y, wv * 0.1); K.fill("#e8877c", ca); } }   /* red cells: round discs with paler middles */
    K.log({ k: "set", id: "red-cells", n, cut, a: 1 }); K.log({ k: "route-end", id: "vessel-ends", ends: [hl, hr].map(p => { const b = K.box(p[0], p[1], 0, 0); return [b.x, b.y]; }), a: 1 });   /* where the vessels meet the lungs, for the check */
    const u = 0.1 + 0.85 * glide((t - tw + 0.1) / 2.4), [x, y] = cell(u), a = 1 - clamp((u - 0.86) / 0.08);   // it slips behind the left lung at its hilum before it fades
    if (a > 0.004) K.molecule("bicarbonate", x, y, wv * 0.2, -0.2, { a });
  } }, { Z: 1.05, logs: true, draw: t => { const c = K.ctx; c.save(); c.translate(H[0], H[1]); c.rotate(-0.22); c.scale(0.9, 1.45); c.translate(-H[0], -H[1]); try { K.subject("heart", t, H[0], H[1], R * 0.4, { steady: true, id: "heart", bare: true }); } finally { c.restore(); } } }   /* about two thirds of a lung wide and half a lung tall, low in front of the gap, its tip toward the body's left (the viewer's right) */];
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
const chain = (x, y, r, a) => K.unlocked(() => K.A(a * (K.molFade ?? 1), () => {   /* r: a carbon's radius, as before; the chain is a fatty acid, CH3-(CH2)6-COOH */
  const f = K.fattyAcid(x, y, r * 2.05, r);
  K.log({ k: "chain", id: "chain", a: K.alpha(), acid: true, h: f.h, atoms: f.atoms.map(([ax, ay, ar]) => [...K.pt(ax, ay), ar * K.scaleNow()]) });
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
    const fx = lerp(cx - hr * 0.5, cx - r * 1.4, g), ox = lerp(cx + hr * 0.62, cx + r * 2.6, g),   /* they meet in the ring but never touch: oxygen is never drawn bonded to the chain */ k = lerp(1, 0.45, g), drift = 8 * Math.sin(t * 1.2);
    if (gone < 1) { chain(fx, cy + drift, r * 0.36 * k, 1 - gone); K.molecule("oxygen", ox, cy - drift, r * k, 0.1 * Math.sin(t), { a: 1 - gone }); }
    if (out > 0.004) { const dx = Math.max(hr * 0.55, r * 4.8);   /* the two products never touch */ K.molecule("carbon-dioxide", cx - dx, cy + ring * 1.15, r, 0, { a: out }); K.molecule("water-molecule", cx + dx, cy + ring * 1.15, r, 0, { a: out }); if (fm) chip(fm, cx - dx, cy + ring * 1.15 + r * 2.4 + K.tagSize(fm)[1] / 2, pr(t, t1 + 1.2, 0.3)); }
  } }];
} }; };

/* ---------- the same route: two dotted strands, each with its own label, meet as one route. A dot travels each at the same speed */
/* routes into a subject the scene before named (such as the lungs): two strands, each tied to its label, meet as one route that runs into the subject, drawn small enough to leave the route room. A dot then leaves through the top, the way the breath goes */
const routesTo = (s, V) => {
  const p = s.props, { hx, hy, hr } = V.lay, tall = !V.wide, fa = K.fit(p.a.text, tall ? 300 : 420, 2, [44, 38], 800), fb = K.fit(p.b.text, tall ? 300 : 420, 2, [44, 38], 800), [taw, tah] = K.tagSize(fa), [tbw, tbh] = K.tagSize(fb);
  const T = hy + (V.R.y0 - hy) / 1.3, B = hy + (V.R.y1 - hy) / 1.3, L = hx + (V.R.x0 - hx) / 1.3 + 10, Rr = hx + ((V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132)) - hx) / 1.3 - 10;   /* inside the frame even when the camera has pushed in */
  const R = tall ? Math.min(hr * 0.62, (B - T) * 0.2, (Rr - L) * 0.24) : hr * 0.62, lung = tall ? [Rr - R * 0.95, T + (B - T) * 0.42] : [hx + hr * 0.75, hy - R * 0.1];
  const join = [lung[0] - R * 1.7, lung[1] + R * 0.1], stop = [lung[0] - R * 1.2, lung[1] + R * 0.1];   /* the labels on the left, the strands meet beside the lungs at mid-height, and the one route stops short of them: it never touches a lung, never forks under them, and isn't a vessel */
  const ends = tall ? [[L + taw + 22, lung[1] - R * 0.75], [L + tbw + 22, lung[1] + R * 0.95]] : [[hx + (V.R.x0 - hx) * 1.05, lung[1] - R * 0.7], [hx + (V.R.x0 - hx) * 1.05, lung[1] + R * 0.9]];
  const strand = (e, u) => { const c = [lerp(e[0], join[0], 0.6), e[1] + (join[1] - e[1]) * 0.1], v = 1 - u; return [v * v * e[0] + 2 * v * u * c[0] + u * u * join[0], v * v * e[1] + 2 * v * u * c[1] + u * u * join[1]]; };
  const shared = u => [lerp(join[0], stop[0], u), lerp(join[1], stop[1], u)];
  return [{ Z: 1.06, logs: true, draw: t => {
    if (!K.ctx.dry) {
      for (const e of ends) for (let i = 1; i < 18; i++) { const [x, y] = strand(e, i / 18); K.circ(x, y, 8); K.fill(Q.mint); }
      for (let i = 0; i <= 6; i++) { const [x, y] = shared(i / 6); K.circ(x, y, 10); K.fill(Q.mint); }
      const u = ((t * 0.26) % 1 + 1) % 1; for (const e of ends) { const [x, y] = u < 0.7 ? strand(e, u / 0.7) : shared((u - 0.7) / 0.3); K.circ(x, y, 14); K.fill(Q.off, Math.min(1, u * 8, (1 - u) * 6)); }   // both dots take the same route at the same speed
    }
    K.subject(p.end, t, lung[0], lung[1], R, { steady: true, id: "end" });
    [[ends[0], fa, p.a, "strandA", taw], [ends[1], fb, p.b, "strandB", tbw]].forEach(([e, f, q, id, tw], i) => {
      K.log({ k: "dock", id, a: K.alpha(), c: [...K.pt(...e), 14 * K.scaleNow()] }); const [, h] = K.tagSize(f);
      K.tag(`${id}t`, f, tall ? L + tw / 2 : Math.max(L + tw / 2 + 10, e[0] + 16 - tw / 2), tall ? e[1] : clamp(e[1] + (i ? 1 : -1) * (h / 2 + 24), T + h / 2 + 10, B - h / 2 - 10), [e[0] - 4, e[1]], pr(t, s.when(q, 0.9), 0.3), { target: id, bar: [C.blue, C.coral][i] });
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
X["some-marked"] = s => { const p = s.props, air = (s.world || p.world) === "air-sacs"; return { texts: list(title(p.text)), solo: true, hold: true, foot: K.SCALE(s), scaleNote: true, opts: () => ({ clear: true, ...(air ? { sacs: true } : {}) }), ...(air ? { view: 0, panels: V => { const f = V.scene.front; return f ? [{ Z: 1.07, blur: 0, dim: K.depthDim(1.4), paint: () => f.draw(14) }] : []; } } : {}), events: [ev(p.marked.t, "label", 0.6), ...(p.other ? [ev(p.other.t, "label", 0.4)] : [])], build: V => {
  const { hx, hy, hr } = V.lay, from = [-K.W / 2 - 200, hy + hr * 0.9], to = [K.W / 2 + 200, hy - hr * 1.1], r = Math.min(26, hr * 0.07), fm = K.fit(p.marked.text, 520, 2, [46, 38], 800), fo = p.other && K.fit(p.other.text, 480, 2, [42, 36], 800);
  const F = air && V.scene.front, n = F ? 9 : 7;   /* among the sacs, one in each; elsewhere spaced so no two ever touch */
  /* among the air sacs, carbon dioxide only goes where it really does: out of a capillary into a sac's hollow, then out through the airway. Never into the dark between the clusters */
  const SORDER = [2, 3, 7, 8, 0, 1, 4, 5, 6], sacAt = j => { const [a, d, k] = F.sacs[SORDER[j % SORDER.length] % F.sacs.length];   /* the first three are the upper sacs: ringed and labelled */ return [F.x + Math.cos(a) * F.r * d, F.y + Math.sin(a) * F.r * d * 0.95, F.r * k * 0.94]; };
  /* the airway's centre line, sampled along the same smooth curve that draws it (P.through) */
  const spline = pts => { const at = i => pts[clamp(i, 0, pts.length - 1)], out = [pts[0]]; for (let i = 0; i < pts.length - 1; i++) { const a2 = at(i - 1), b = at(i), d = at(i + 1), e = at(i + 2), c1 = [b[0] + (d[0] - a2[0]) / 6, b[1] + (d[1] - a2[1]) / 6], c2 = [d[0] - (e[0] - b[0]) / 6, d[1] - (e[1] - b[1]) / 6]; for (let k = 1; k <= 16; k++) { const u = k / 16, v = 1 - u; out.push([v * v * v * b[0] + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u * u * u * d[0], v * v * v * b[1] + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u * u * u * d[1]]); } } return out; };
  const way = F && spline([[F.x - F.r * 0.4, F.y - F.r * 14], [F.x - F.r * 0.4, F.y - F.r * 4.4], [F.x + F.r * 0.3, F.y - F.r * 3], [F.x - F.r * 0.1, F.y - F.r * 1.7], [F.x, F.y]]).reverse(), wayLen = F && way.slice(1).reduce((s2, q, k) => s2 + Math.hypot(q[0] - way[k][0], q[1] - way[k][1]), 0);
  const along = d => { let left = d; for (let k = 1; k < way.length; k++) { const L2 = Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1]); if (left <= L2) return [lerp(way[k - 1][0], way[k][0], left / L2), lerp(way[k - 1][1], way[k][1], left / L2), Math.atan2(way[k][1] - way[k - 1][1], way[k][0] - way[k - 1][0])]; left -= L2; } return [...way.at(-1), -Math.PI / 2]; };   /* a point on the airway's centre line and the line's own direction there */
  const dirAt = d => { const h = r * 2.5, a2 = along(Math.max(0, d - h)), b = along(d + h); return Math.atan2(b[1] - a2[1], b[0] - a2[0]); };   /* the line's direction over a molecule's own length: it turns smoothly, never step by step */
  const D0 = F ? F.r * 1.9 : 0;   /* where a leaving molecule comes back into view: in the airway, above the bunch */
  const OFF = (((0.06 - s.t0 * 0.025) % 1) + 1) % 1;   /* the round starts as the shot does: the three upper molecules are early in their sacs and stay there for the whole shot */
  const SAC = 0.55, IN = 0.6, EXIT = 1 - IN, sp = 0.025;   /* 40 s a round: 22 s in a sac, 2 s to the airway, 16 s up it */
  const at = F ? (i, t) => { const u = ((i / n + t * sp + OFF) % 1 + 1) % 1, [sx, sy, sr] = sacAt(i), ra = Math.atan2(sy - F.y, sx - F.x), wob = [sx + Math.cos(ra) * sr * 0.3 + sr * 0.08 * Math.sin(t * 0.5 + i), sy + Math.sin(ra) * sr * 0.3 + sr * 0.07 * Math.cos(t * 0.43 + i * 1.3)];   /* toward the sac's outer side, away from its neighbours */   /* a small drift, so molecules in neighbouring sacs never touch */
      if (u < SAC) { const e = sm(Math.min(1, u / 0.06)); return [lerp(sx + sr * 0.22 * Math.cos(i * 2.2), wob[0], e), lerp(sy + sr * 0.22 * Math.sin(i * 2.2), wob[1], e)]; }   /* from the capillary in the sac's wall into its hollow */
      if (u < IN) return wob;   /* it fades from its sac, and comes back into view up in the airway, clear of every sac and every other molecule */
      return along(D0 + (u - IN) / EXIT * (wayLen * 0.62 - D0)); }
    : (i, t) => { const u = ((i / n + t * 0.035) % 1 + 1) % 1; return [lerp(from[0], to[0], u) + 12 * Math.sin(i * 2.1), lerp(from[1], to[1], u) + 30 * Math.sin(i * 1.7 + u * 3)]; };
  const stay = i => { let k = 0, m = 0; for (let u = s.t0; u <= s.t1 + 1e-6; u += 0.25, m++) if ((((i / n + u * sp + OFF) % 1) + 1) % 1 < SAC - 0.02) k++; return k / Math.max(1, m); }, BY = F ? Array.from({ length: n }, (_, i) => i).sort((a2, b2) => (sacAt(a2)[1] > F.y + F.r * 0.5) - (sacAt(b2)[1] > F.y + F.r * 0.5) || stay(b2) - stay(a2)) : [],   /* never one low in the bunch, where the lower label sits */ MARK = F ? [0, 1] : [2, 5];   /* a ringed one stays in its sac for the whole shot, or as long as any does */
  return [{ Z: 1.06, logs: true, draw: t => {
    let cut = 0, seen = 0;
    for (let i = 0; i < n; i++) { const [x, y] = at(i, t), e = K.edgeCut(x, y, r * 3.2); if (e < 0) continue; seen++; cut += e;
      const u = ((i / n + t * sp + OFF) % 1 + 1) % 1, inWay = F && u >= IN, ang = inWay ? dirAt(D0 + (u - IN) / EXIT * (wayLen * 0.62 - D0)) : F ? Math.atan2(sacAt(i)[1] - F.y, sacAt(i)[0] - F.x) + 0.1 * Math.sin(t * 0.6 + i) : 0.3 * Math.sin(t * 0.6 + i),   /* in a sac it points out from the bunch's middle, so neighbours never line up into a chain */ lane = F ? K.unpt(K.pt(x, 0)[0], 0)[1] + r * 3.2 * 1.7 : 0, fa = F ? Math.min(clamp(u / 0.035), clamp((1 - u) / 0.02), u >= SAC && u < IN ? clamp((SAC + 0.02 - u) / 0.02) : 1, inWay ? Math.min(clamp((u - IN) / 0.02), clamp((y - lane) / (r * 3.2 * 0.8))) : 1) : 1;   /* among the sacs, each one fades in as it leaves its capillary (never in one frame); in the airway it lies along the tube as one straight unit, and fades before the two at the top edge */
      K.molecule("carbon-dioxide", x, y, r, ang, { set: "stream", ...(F ? { a: fa } : {}) });
      if (MARK.includes(i) && !K.ctx.dry) K.A((K.molFade ?? 1) * fa, () => { K.circ(x, y, r * 3.3); K.ctx.lineWidth = 5; K.ctx.strokeStyle = Q.mint; K.ctx.stroke(); });   /* a ring leaves with its molecule: never a ring round nothing */ }
    if (F) { const top = K.unpt(K.pt(F.x, 0)[0], 0)[1], k2 = way.findIndex(q => q[1] <= top), ax = k2 > 0 ? lerp(way[k2 - 1][0], way[k2][0], (way[k2 - 1][1] - top) / (way[k2 - 1][1] - way[k2][1])) : way[0][0]; const q = ((t / 2.6) % 1 + 1) % 1, cy = top + r * 3.2 * lerp(0.45, -0.9, q), xAt = y2 => { const k4 = Math.max(1, way.findIndex(w => w[1] <= y2)), A2 = way[k4 - 1], B2 = way[k4]; return lerp(A2[0], B2[0], (A2[1] - y2) / ((A2[1] - B2[1]) || 1)); }, hh2 = r * 2.5, ta = Math.atan2(-2 * hh2, xAt(cy - hh2) - xAt(cy + hh2)), cx = xAt(cy);   /* the two at the top edge: side by side across the tube, both along its own direction, drifting up and out together; the next pair fades in behind */
      for (const dx of [-0.215, 0.215]) {   /* a clear gap between the two, both still inside the tube */ const x = cx - Math.sin(ta) * dx * F.r, y = cy + Math.cos(ta) * dx * F.r, e = K.edgeCut(x, y, r * 3.2); K.molecule("carbon-dioxide", x, y, r, ta, { set: "stream", a: Math.min(clamp(q / 0.22), clamp((1 - q) / 0.22)) }); if (e >= 0) { seen++; cut += e; } } }   /* two leave through the airway where the frame's top edge cuts it */
    else for (const [ex, ey, ph] of [[0, hy - hr * 0.3, 0], [K.W, hy + hr * 0.4, 2]]) { const [x, y] = K.unpt(ex + 10 * Math.sin(t * 0.5 + ph), K.pt(0, ey + 30 * Math.sin(t * 0.4 + ph))[1]), e = K.edgeCut(x, y, r * 3.2); K.molecule("carbon-dioxide", x, y, r, 0.2 + 0.2 * Math.sin(t * 0.5 + ph), { set: "stream" }); if (e >= 0) { seen++; cut += e; } }   /* two sit on the frame's own edge wherever the camera is, so it always cuts some; measured */
    K.log({ k: "set", id: "co2-stream", n: seen, cut, a: 1 });
    if (F) { const k = K.scaleNow(); K.log({ k: "sacs", id: "sacs", a: 1, sacs: F.sacs.map((_, j) => { const [x, y, sr] = sacAt(j), q = K.pt(x, y); return [q[0], q[1], sr * k]; }), way: way.map(q => K.pt(q[0], q[1])), w: F.r * 0.375 * k }); }   /* where carbon dioxide may be among the sacs, for the check */
    const pick = (list, want, when, all) => { const o = list.map(i => [i, at(i, when)]).sort((a, b) => Math.hypot(a[1][0] - want[0], a[1][1] - want[1]) - Math.hypot(b[1][0] - want[0], b[1][1] - want[1])); return all ? o.map(([i]) => i) : o[0]; };
    const tag = (f, q, want, id, bar, side, from = MARK) => { const d = side < 0 ? 3.3 : 1.7, [tw, th] = K.tagSize(f), L = hx + (V.R.x0 - hx) / 1.3, Rr = hx + ((V.wide ? V.R.x1 : Math.min(V.R.x1, K.W / 2 - 132)) - hx) / 1.3, B = hy + (V.R.y1 - hy) / 1.45, T = hy + (V.R.y0 - hy) / 1.3, tx = clamp(hx, L + tw / 2 + 10, Rr - tw / 2 - 10), ty = side < 0 ? B - th / 2 : T + th / 2;
      const clear = i => { let worst = 1e9; for (let u = s.when(q, 0.9); u <= s.t1 + 1e-6; u += 0.2) { const [x, y] = at(i, u); worst = Math.min(worst, Math.hypot(Math.max(0, Math.abs(x - tx) - tw / 2), Math.max(0, Math.abs(y - ty) - th / 2)) - r * d * 1.2); } return worst; }, order = pick(from, want, q.t, true), i = order.find(k => clear(k) > 24) ?? order.reduce((a, k) => (clear(k) > clear(a) ? k : a)), [x, y] = at(i, t);   /* the one it's tied to never passes under its own label, for the whole shot */
      K.log({ k: "dock", id, a: K.alpha(), c: [...K.pt(x, y), r * d * K.scaleNow()] }); K.tag(`${id}t`, f, tx, ty, [x, side < 0 ? y + r * d : y - r * d], pr(t, s.when(q, 0.9), 0.3), { target: id, bar }); };
    tag(fm, p.marked, [hx, hy], "marked", C.blue, -1);   /* each tag keeps the one it was tied to when it was said */
    if (fo) tag(fo, p.other, [hx + hr * 0.4, hy + hr * 0.15], "other", C.off, 1, F ? [2] : [0, 1, 3, 4, 6]);   /* the other one is high in the bunch, clear of the lower label */   // a second tag on one that isn't ringed: the rest comes from other fuels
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
  const at = (i, t) => { const u = ((i / n + t * 0.09) % 1 + 1) % 1, x0 = K.W / 2 + 160, x1 = cx + r * 12, y = cy + (i % 3 - 1) * hr * 0.36 + 10 * Math.sin(t + i); return [lerp(x0, x1, u), y, u]; };   /* three lanes that never close up, so no two ever touch; each one fades before it reaches the one already there */
  return [{ Z: 1.06, logs: true, draw: t => {
    K.fatChain(cx - r * 1.6, cy, r * 0.62, 1); const dock = [cx + r * 9, cy];   /* free beside the chain, never bonded to it */ K.molecule("oxygen", dock[0], dock[1] + 6 * Math.sin(t * 0.9), r, 0.15);
    let seen = 0, cut = 0;
    for (let i = 0; i < n; i++) { const [x, y, u] = at(i, t), a = Math.min(1, (1 - u) * 3.2), e = K.edgeCut(x, y, r * 2.2); if (a <= 0.004) continue; if (e >= 0) { seen++; cut += e; } K.molecule("oxygen", x, y, r, 0.3 * Math.sin(t + i), { a, set: "stream" }); }
    for (const ey of [0.18, 0.82]) {   /* on the frame's top edge, far from the lanes */ const [x, y] = K.unpt(K.W * ey + 8 * Math.sin(t * 0.7 + ey * 9), 4 + 6 * Math.sin(t * 0.5 + ey * 7)), e = K.edgeCut(x, y, r * 2.2); K.molecule("oxygen", x, y, r, 0.4, { set: "stream" }); if (e >= 0) { seen++; cut += e; } }   /* two sit on the frame's own edge wherever the camera is, so it always cuts some; measured */
    K.log({ k: "set", id: "o2-stream", n: seen, cut, a: 1 });
    const lead = [dock[0], dock[1] + 6 * Math.sin(t * 0.9)], [tw, th] = K.tagSize(f), T = hy + (V.R.y0 - hy) / 1.4; K.log({ k: "dock", id: "o2", a: K.alpha(), c: [...K.pt(lead[0], lead[1]), r * 1.6 * K.scaleNow()] });
    K.tag("o2t", f, clamp(lead[0], hx + (V.R.x0 - hx) / 1.4 + tw / 2 + 10, hx + (Math.min(V.R.x1, K.W / 2 - 132) - hx) / 1.4 - tw / 2 - 10), Math.max(T + th / 2 + 10, lead[1] - r * 1.6 - 60 - th / 2), [lead[0], lead[1] - r * 1.4], pr(t, s.when(p.label, 0.9), 0.3), { target: "o2", bar: C.blue });
  } }];
} }; };
})();
