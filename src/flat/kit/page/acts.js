/* What happens in a place. The planner picks one action for each shot, and its words set the timing. Each action returns:
 *   texts    blocks of words for the open space (words.js)      hero    an object that stands in the place, or null
 *   view     the composition it needs                           opts    things the world itself needs, such as how far a gate is open
 *   solo     it needs the place to itself                       hold    the camera only makes small moves
 *   events   useful changes: {t, kind, weight}                  build   more things to draw, at their own depths
 *   cam      its own camera path                                foot    a small fixed label
 * Every text prop arrives as {text, t}: its exact words and the moment they are spoken. No action adds a fact. */
(() => {
const { C, P, TAU, clamp, lerp, sm, pr, back, A, G, at, circ } = K, { mix, range, curve, glow, fill, oval, block, poly, form } = P;
const X = K.ACTS = {};
const ev = (t, kind = "reveal", weight = 0.6) => ({ t, kind, weight });
const title = (p, hi, o = {}) => p && { k: "title", text: p.text, t: p.t, hi: hi?.text, id: p.key, ...o };
const body = (p, o = {}) => p && { k: "body", text: p.text, t: p.t, id: p.key, color: C.mint, ...o };
const list = (...l) => l.filter(Boolean);
const said = (...l) => list(...l).map((x, i) => ev(x.t, i ? "label" : "reveal", i ? 0.45 : 0.7));
/* blocks that take turns: each one leaves just before the next */
const turns = (blocks, slot) => blocks.map((b, i) => ({ ...b, slot, next: blocks[i + 1]?.id }));
const inks = (str, w, lines, sizes, weight = 800) => K.fit(str, w, lines, sizes, weight);
/* a small dip, a lift and a soft landing */
const hop = (t, t0, d = 0.9) => { const u = (t - t0 + 0.12) / d; return u <= 0 || u >= 1 ? 0 : u < 0.16 ? -0.2 * Math.sin(u / 0.16 * Math.PI) : Math.sin((u - 0.16) / 0.84 * Math.PI) ** 1.3; };
K.hop = hop;

/* ---------- go to a place, look closer, travel and follow */
X.open = s => { const p = s.props, g = p.guesses || []; return { texts: [title(p.title, p.highlight), ...turns(g.map(q => body(q, { lines: 1, color: C.off })), "guess")], hero: p.subject, events: said(p.title, ...g) }; };
X.look = s => { const p = s.props; return { texts: list(title(p.text, p.highlight), body(p.also, { lines: 2 })), hero: p.subject, events: said(p.text, p.also) }; };
X.chapter = s => { const p = s.props; return { texts: [title(p.title, p.highlight, { sizes: [120, 64] })], hero: p.subject, events: said(p.title) }; };
X.travel = s => ({ texts: [title(s.props.text, s.props.highlight)], view: 0, solo: true, go: t => 5.5 * sm((t - s.t0 + 0.4) / (s.t1 - s.t0 + 0.8)), events: said(s.props.text) });
X.follow = s => ({ texts: [title(s.props.text, s.props.highlight)], view: 1, solo: true, hold: true, go: t => 3.2 * sm((t - s.t0 + 0.4) / (s.t1 - s.t0 + 0.8)), events: said(s.props.text), build: V => [{ Z: 1.2, logs: true, draw: t => {
  const { hx, hy, hr } = V.lay, x = hx + 46 * Math.sin(t * 0.7), y = hy + 40 * Math.sin(t * 1.1), r = hr * 0.62, sq = 0.74 + 0.16 * Math.sin(t * 0.8);
  if (!K.ctx.dry) at(x, y, 1, 0.35 * Math.sin(t * 0.5), () => { glow(0, 0, r * 1.7, "#ffd9a0", 0.5); K.shaded(oval(0, 0, r, r * sq), "#f0574c", "#8d1f2c", r * 0.17, r * 0.17, 0.55, 0.24); fill(oval(r * 0.03, r * 0.03, r * 0.56, r * 0.53 * sq), "#b52f38"); fill(oval(r * 0.08, r * 0.1, r * 0.46, r * 0.42 * sq), "#d6433f"); A(0.6, () => fill(oval(-r * 0.42, -r * 0.58 * sq, r * 0.26, r * 0.08, -0.5), "#ffc9b5")); });
} }] });
/* tissue parts like two curtains, and the place behind it comes into view on the word */
X.reveal = s => ({ texts: [title(s.props.text, s.props.highlight)], solo: true, events: [ev(s.props.text.t, "reveal", 0.8)], panels: V => {
  const w = K.W / 2, h = K.H / 2, col = V.scene.door?.col || C.coral, t0 = Math.max(s.props.text.t, s.t0 + 0.5);
  return [-1, 1].map(m => ({ Z: 1.02, blur: 0, paint: (ew, eh) => { const edge = range(9, i => [m * (-30 + 34 * Math.sin(i * 1.4 + m)), lerp(-eh, eh, i / 8)]), f = () => { K.ctx.beginPath(); P.through(edge); K.ctx.lineTo(m * ew, eh); K.ctx.lineTo(m * ew, -eh); K.ctx.closePath(); }; form(f, mix(col, "#2a1030", 0.25), mix(col, "#14081f", 0.75), m * 30, [m > 0 ? -60 : -ew, -eh, ew + 60, 2 * eh], { n: 2600 }); for (let k = 1; k < 9; k++) { const q = edge.map(([x, y], i) => [x + m * (k * w * 0.16 + 22 * Math.sin(i * 1.2 + k)), y]); curve(q, w * 0.1, mix(col, "#14081f", 0.5)); curve(q.map(([x, y]) => [x - 13, y]), w * 0.05, mix(col, "#2a1030", 0.1)); } curve(edge.map(([x, y]) => [x + m * 10, y]), 15, mix(col, "#ffffff", 0.35)); },
    move: t => { const o = sm((t - t0 + 0.35) / 1.5), sway = 10 * Math.sin(t * 1.1 + m); return o >= 1 ? null : [V.lay.hx * 0.6 + m * (o * w * 1.9 + w * 0.2 * (1 - o) + sway), 0]; } }));
} });

/* ---------- the stomach's muscle waves slow down, only when the sentence says so. It's marked as simplified */
const SIMPLE = "Simplified illustration, not to scale";
X.wave = s => { const p = s.props, t0 = p.word.t, area = x => { x = clamp(x); return x ** 6 - 3 * x ** 5 + 2.5 * x ** 4; }; return { texts: [title(p.text, p.highlight)], view: 1, solo: true, hold: true, foot: SIMPLE, events: [ev(p.text.t), ev(t0 + 0.3, "change", 0.8)], opts: () => ({ wave: t => { const u = t - t0; return u <= 0 ? 1.15 * u : 1.15 * (u - 0.72 * (1.3 * area(u / 1.3) + Math.max(0, u - 1.3))); } }), state: t => (t > t0 + 0.6 ? 1 : 0) }; };

/* ---------- a signal meets its receptor. Neutral shapes, not a drug's structure */
X.signal = s => { const p = s.props, tb = p.bind.t; return { texts: list(body(p.result, { color: C.hi, lines: 2 })), keep: 1, solo: true, hold: true, foot: SIMPLE, opts: () => ({ lone: true }), events: [ev(Math.min(p.signal.t, p.receptor.t)), ev(tb + 0.25, "change", 0.9), ...list(p.result).map(q => ev(q.t, "label", 0.45))], state: t => (t > tb + 0.3 ? 1 : 0), build: V => {
  const { x, y } = V.scene.spot, k = Math.min(1.75, V.lay.hr / 185), top = V.R.y0 + 90, cupY = y - 118 * k, wide = V.wide, lw = wide ? 380 : 340, fs = inks(p.signal.text, lw, 3, [46, 38]), fr = inks(p.receptor.text, lw, 3, [46, 38]);
  V.fits = V.fits && fs.ok && fr.ok;
  return [{ Z: 0.99, logs: true, draw: t => {
    const d = sm((t - tb + 0.7) / 1), lit = pr(t, tb + 0.28, 0.5), sx = x + (1 - d) * (-150 * Math.sin(d * 3) + (V.wide ? 190 : 150) * Math.cos(t * 0.9)), sy = lerp(top + 60 + 18 * Math.sin(t * 1.6), cupY, d), r = 46 * k;
    if (!K.ctx.dry) { glow(x, y - 40, 340 * k, "#ffe9a8", 0.55 * lit); at(x, y, 1, 0, () => V.scene.receptor(k, lit)); if (lit > 0) for (let i = 0; i < 3; i++) { const u = (t - tb - 0.3) * 0.5 + i / 3, v = u - Math.floor(u); A(0.5 * lit * (1 - v), () => { K.ctx.beginPath(); K.ctx.ellipse(x, y + 170 * k, 60 + 330 * v, 16 + 60 * v, 0, 0, TAU); K.ctx.lineWidth = 7; K.ctx.strokeStyle = "#ffe9a8"; K.ctx.stroke(); }); } }
    K.log({ k: "dock", id: "receptor", a: K.alpha(), c: [...K.pt(x, y + 20 * k), 118 * k * K.scaleNow()] }); K.ball(sx, sy, r, C.hi, "#a97a08"); K.log({ k: "dock", id: "signal", a: K.alpha(), c: [...K.pt(sx, sy), r * K.scaleNow()] });
    const side = wide || V.lay.hx <= 0 ? 1 : -1, ts = s.when(p.signal), tr = s.when(p.receptor), ws = K.tagSize(fs), wr = K.tagSize(fr), gap = wide ? 330 : 285;
    K.tag("signal", fs, clamp(sx + side * gap, V.R.x0 + ws[0] / 2, V.R.x1 - ws[0] / 2), sy - 20, [sx + side * r * 0.96, sy], Math.min(pr(t, ts, 0.28), 1 - pr(t, Math.max(tb - 0.75, ts + s.reads(p.signal)), 0.2)), { target: "signal", bar: C.hi });
    K.tag("receptor", fr, clamp(x - side * (gap + 40), V.R.x0 + wr[0] / 2, V.R.x1 - wr[0] / 2), y + 250 * Math.min(1, k), [x - side * 92 * k, y + 92 * k], pr(t, tr, 0.28), { target: "receptor" });
  } }];
} }; };

/* ---------- objects on a table: two equal things that meet, or several that are picked out one by one */
X.compare = s => { const { left, right, same } = s.props, t0 = Math.min(left.label.t, right.label.t); return { texts: list(body(same, { color: C.off, lines: 2 })), keep: 1, solo: true, hold: true, foot: "Shown side by side, not ranked", events: [ev(t0), ...list(same).map(q => ev(q.t, "label", 0.45))], build: V => {
  const w = V.R.x1 - V.R.x0, dx = w / 4, cx = (V.R.x0 + V.R.x1) / 2, lw = w / 2 - 90, raw = [left, right].map(q => inks(q.label.text, lw, 3, [46, 38])), size = Math.min(...raw.map(q => q.size)), f = [left, right].map(q => inks(q.label.text, lw, 3, [size, size])), th = Math.max(...f.map(q => K.tagSize(q)[1])), r = Math.min(dx * 0.86, (V.rest - V.R.y0 - th - 60) / 2.05, 300), y = V.rest - r * Math.max(...[left, right].flatMap(q => K.ART[q.subject].hull.map(h => h[1] + h[2]))) / 100 * 0.97;
  V.fits = V.fits && raw.every(q => q.ok) && f.every(q => q.ok) && r > 95;
  return [{ Z: 1.1, logs: true, draw: t => { const m = sm((t - s.show + 0.55) / 1.15), v = pr(t, s.when(t0 === left.label.t ? left.label : right.label, 0.7), 0.3); [left, right].forEach((q, i) => {
    const X0 = cx + (i ? 1 : -1) * (dx + (1 - m) * w * 0.1), lift = 16 * Math.sin(Math.PI * clamp((t - t0) / 0.8)); K.subject(q.subject, t, X0, y - lift, r, { id: `side${i}`, pair: "compare", role: "item", steady: true, level: true });
    A(1, () => { K.log({ k: "pair", id: "compare", i, a: K.alpha() * v, y: K.pt(X0, y)[1], size, r: r * K.scaleNow() }); K.tag(`side${i}t`, f[i], X0, y - r - th / 2 - 34, [X0, y - r * 0.82 - lift], v, { target: `side${i}`, bar: C.blue }); });
  }); } }];
} }; };
X.items = s => { const it = s.props.items, n = it.length; return { texts: list(title(s.props.title, null, { lines: 2 })), keep: 1, solo: true, hold: true, events: it.map((q, i) => ev(q.label.t, i ? "change" : "reveal", 0.6)), state: t => it.filter(q => t >= q.label.t - 0.1).length, build: V => {
  const w = V.R.x1 - V.R.x0, cx = (V.R.x0 + V.R.x1) / 2, f = it.map(q => inks(q.label.text, Math.min(w - 140, 620), 2, [54, 40])), th = Math.max(...f.map(q => K.tagSize(q)[1])), r = Math.min(w / n / 2 * 0.95, (V.rest - V.R.y0 - th - 130) / 1.95, 285), y = V.rest - r * 0.93, stand = i => V.rest - r * Math.max(...K.ART[it[i].object].hull.map(q => q[1] + q[2])) / 100 * 0.97, lift = (i, t) => 40 * Math.min(pr(t, it[i].label.t - 0.15, 0.45), i < n - 1 ? 1 - pr(t, it[i + 1].label.t - 0.3, 0.4) : 1) + 26 * hop(t, it[i].label.t, 0.8), crown = i => r * 1.12 * Math.max(...K.ART[it[i].object].hull.map(q => q[2] - q[1])) / 100, px = i => cx + (i - (n - 1) / 2) * (w / n);
  V.fits = V.fits && f.every(q => q.ok) && r > 90;
  return [{ Z: 1.1, logs: true, draw: t => { const on = i => Math.min(pr(t, it[i].label.t - 0.15, 0.45), i < n - 1 ? 1 - pr(t, it[i + 1].label.t - 0.3, 0.4) : 1); range(n, i => i).sort((a, b) => on(a) - on(b)).forEach(i => {
    const v = on(i), up = lift(i, t), y = stand(i), k = 1 + 0.12 * v; if (!K.ctx.dry) { A(0.4, () => fill(oval(px(i) + 14, V.rest + 10, r * (0.8 - 0.14 * v), 24), "#1a0a20")); glow(px(i), y - up, r * 1.5, "#ffe9a8", 0.5 * v); }
    K.subject(it[i].object, t, px(i), y - up - r * 0.06 * v, r * k, { id: `item${i}`, role: "item", rot: 0.05 * v * Math.sin((t - it[i].label.t) * 2.2) });
  }); const from = []; for (let i = n - 1; i >= 0; i--) from[i] = s.when(it[i].label, 0.9, i < n - 1 ? from[i + 1] - 0.25 : undefined);
    it.forEach((q, i) => { const [tw] = K.tagSize(f[i]), a = Math.min(pr(t, from[i], 0.28), i < n - 1 ? 1 - pr(t, from[i + 1] - 0.22, 0.2) : 1), x = clamp(px(i), V.R.x0 + tw / 2, V.R.x1 - tw / 2); K.tag(`item${i}t`, f[i], x, Math.max(V.R.y0 + th / 2 + 6, stand(i) - 40 - crown(i) - 100 - th / 2), [px(i), stand(i) - lift(i, t) - crown(i) / 1.12 * (1 + 0.12 * Math.min(1, Math.max(0, lift(i, t) / 40))) + 4], a, { target: `item${i}`, bar: [C.blue, C.coral, C.green][i] }); }); } }];
} }; };

/* ---------- a notebook on the desk. A pencil ticks each line, or marks it with a dot, as it is said */
X.notes = s => { const it = s.props.items, n = it.length, ticks = s.props.marks === "ticks", PAPER = "#f3ede1"; return { texts: list(title(s.props.title, null, { lines: 2, sizes: [84, 52] })), keep: 1, solo: true, hold: true, events: it.map(q => ev(q.t, "reveal", 0.55)), state: t => it.filter(q => t >= q.t).length, build: V => {
  const w = Math.min(V.R.x1 - V.R.x0, V.wide ? 900 : 880), x0 = (V.R.x0 + V.R.x1) / 2 - w / 2, h = Math.min(V.R.y1 - V.R.y0 - 10, n * (V.wide ? 178 : 205) + 70), y0 = (V.R.y0 + V.R.y1 - h) / 2, rh = (h - 60) / n, raw = it.map(q => inks(q.text, w - 230, 3, [54, 38])), size = Math.min(...raw.map(q => q.size)), f = it.map(q => inks(q.text, w - 230, 3, [size, 38]));
  V.fits = V.fits && f.every(q => q.ok && q.rows.length * q.size * 1.14 < rh - 12);
  return [{ Z: 1.02, logs: true, draw: t => {
    const c = K.ctx; if (!c.dry) { A(0.45, () => fill(P.rr(x0 + 26, y0 + 34, w, h, 26), "#12061a")); block(x0 - 14, y0 - 12, w + 28, h + 30, 30, C.coral, C.coralD, 16, { n: 0 }); block(x0, y0, w, h, 20, PAPER, "#b9b3a8", 14, { n: 0, hi: 0.1 }); for (let i = 0; i < Math.floor(h / 66); i++) { circ(x0 + 34, y0 + 40 + i * 66, 10); K.fill("#3b2a48"); K.line([[x0 - 26, y0 + 34 + i * 66], [x0 + 32, y0 + 40 + i * 66]], 9, "#c9dde2"); } for (let i = 1; i < n; i++) K.line([[x0 + 76, y0 + 30 + rh * i], [x0 + w - 40, y0 + 30 + rh * i]], 3, "#c5ccd0"); }
    K.log({ k: "sheet", id: "notes", a: K.alpha(), ...K.box(x0, y0, w, h) }); let pen = [x0 + w - 60, y0 + h - 30];
    it.forEach((q, i) => { const y = y0 + 30 + rh * (i + 0.5), v = pr(t, s.when(q), 0.28), m = pr(t, q.t + 0.1, 0.5), bx = x0 + 120, go = pr(t, q.t - 0.45, 0.5); pen = [lerp(pen[0], bx + 26, go), lerp(pen[1], y + 8, go)];
      if (!c.dry) { A(0.5, () => fill(oval(bx, y, 33, 33), "#d5dde0")); if (ticks) { if (m > 0) { const a = [bx - 19, y + 2], b = [bx - 4, y + 18], e = [bx + 26, y - 22], u = m * 2; K.line(u < 1 ? [a, [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]] : [a, b, [lerp(b[0], e[0], u - 1), lerp(b[1], e[1], u - 1)]], 13, "#4f8f2f"); } } else { circ(bx, y, 22 * back(m, 1.4) * (m > 0 ? 1 : 0)); K.fill([C.blue, C.coral, C.green, "#e8a52c"][i]); } }
      A(v, () => f[i].rows.forEach((r, j) => K.text(r, x0 + 178, y + (j - (f[i].rows.length - 1) / 2) * f[i].size * 1.14, f[i].size, C.ink, { weight: 800, bg: PAPER, on: "sheet", role: "inner", align: "left", id: `note${i}#${j}` }))); });
    if (!c.dry) at(pen[0] + 6, pen[1] - 4 + 5 * Math.sin(t * 9) * 0.3, 1, 0.62, () => { block(-13, -250, 26, 210, 6, C.hi, "#a97a08", 6, { n: 0 }); fill(poly([[-13, -40], [13, -40], [0, 0]]), "#f3cf94"); fill(poly([[-5, -15], [5, -15], [0, 0]]), C.ink); block(-13, -272, 26, 28, 8, C.coral, C.coralD, 5, { n: 0 }); });
  } }];
} }; };

/* ---------- tracks. A trend is a large chart built in the lab, and a magnifying glass slides along its line.
 * A timeline runs past calendar pages, along a ridge of gut lining or along a vessel's wall. Only the camera travels, and plain marker pins light up */
const SLOPE = { up: -1, "up-gently": -0.42, flat: 0, "down-gently": 0.36, down: 1 };
const pin = (x, y, on) => at(x, y, 1, 0, () => { glow(0, -150, 190, "#ffe3a0", 0.75 * on); A(0.4, () => fill(oval(10, 6, 46, 12), "#12061a")); K.shaded(() => { const g = K.ctx; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-20, -60, -78, -96, -78, -150); g.arc(0, -150, 78, Math.PI, 0); g.bezierCurveTo(78, -96, 20, -60, 0, 0); g.closePath(); }, mix("#3f6f94", "#ffd83d", on), mix("#1b3a5c", "#b5761a", on), 14, 14, 0.5, 0.22); circ(0, -150, 34); K.fill("#ffffff"); });
function track(s, pts, o) {
  const n = pts.length, times = pts.map(q => q.t);
  const walk = t => {                                      // how far along: 0 is the first point
    if (o.shape) { const lead = Math.max(0, times[0] - s.t0); let u = -0.5 * Math.min(1, lead / 1.5) * (1 - clamp((t - s.t0) / Math.max(0.5, lead))); for (let i = 0; i < n; i++) { const a = Math.max(times[i] - 0.15, s.t0 - 0.2), b = i < n - 1 ? times[i + 1] - 0.15 : Math.max(a + 1, Math.min(s.t1 - 0.6, a + 2.8)), q = clamp((t - a) / (b - a)); u += 0.55 * q + 0.45 * sm(q); } return u; }
    let u = -0.32 * (1 - sm((t - s.t0 + 0.5) / 1.3)); for (let i = 1; i < n; i++) u += sm((t - times[i] + 1) / 1.25); return u + 0.14 * sm((t - times[n - 1] - 0.5) / 2);
  };
  return { texts: turns(pts.map((q, i) => title(q, null, { color: o.shape ? C.off : i % 2 ? C.mint : C.off })), "stage"), keep: 0, solo: true, foot: o.scale ? "Not to scale" : null, layouts: ["top", "left", "right"].slice(0, K.W > K.H ? 1 : 3), state: t => Math.round(walk(t)), events: pts.map((q, i) => ev(q.t, i ? "change" : "reveal", 0.7)), track: true,
    path: V => {
      if (V.track) return V.track; const total = K.W * 1.16, seg = o.shape ? 1 : s.world === "calendar" ? (K.W > K.H ? 760 : 700) : Math.min(total / Math.max(1, n - 1), 620), H = K.W > K.H ? 620 : 760, wide1 = { up: 0.62, down: 0.62, flat: 1.1, "up-gently": 1.25, "down-gently": 1.25 }, part = (o.shape || []).map(d => wide1[d]), sum = part.reduce((a, b) => a + b, 0), span = Math.min(total, sum * (K.W > K.H ? 900 : 700)), ends = [0, ...part.map((_, i) => span * part.slice(0, i + 1).reduce((a, b) => a + b, 0) / sum)], base = V.lay.hy + V.lay.hr * 0.5, ys = [0]; if (o.shape) for (const d of o.shape) ys.push(ys.at(-1) + SLOPE[d]); else for (let i = 1; i < n; i++) ys.push(0);
      const lo = Math.min(...ys), hi = Math.max(...ys), kY = o.shape ? Math.min(H / Math.max(0.4, hi - lo), H * 0.82) : 0, yAt = i => base + (ys[clamp(i, 0, ys.length - 1)] - hi) * kY;
      const y = u => { const i = Math.floor(u), f = u - i, a = u < 0 ? yAt(0) : yAt(i), b = u < 0 ? yAt(0) : yAt(i + 1), soft = 0.16, sl = j => yAt(j + 1) - yAt(j); if (!o.shape) return base + 18 * Math.sin(u * 2.4); if (u < 0) return yAt(0) + 10 * Math.sin(u * 5); if (u >= n) return yAt(n) - 10 * Math.sin((u - n) * 5); let v = n === 1 ? lerp(a, b, 0.45 * f + 0.55 * sm(f)) : lerp(a, b, f); for (const [d, j] of [[f, i - 1], [1 - f, i + 1]]) if (d < soft && j >= 0 && j < n) { const w = (soft - d) / soft; v += 0.25 * soft * w * w * (j > i ? sl(j) - sl(i) : sl(i) - sl(j)); } return v; };
      const x = u => { if (!o.shape) return (u - (n - 1) / 2) * seg; const i = clamp(Math.floor(u), 0, n - 1); return u < 0 ? u * 700 - span / 2 : u > n ? (u - n) * 700 + span / 2 : lerp(ends[i], ends[i + 1], u - i) - span / 2; }, at = px => { if (!o.shape) return y((px + (n - 1) / 2 * seg) / seg); const q = px + span / 2; if (q < 0) return y(q / 700); if (q >= span) return y(n + (q - span) / 700); const i = ends.findIndex((e, k) => q < ends[k + 1]); return y(i + (q - ends[i]) / (ends[i + 1] - ends[i])); };
      return (V.track = { y, x, at, nodes: ys.map((_, i) => yAt(i)), total: o.shape ? span : seg * Math.max(1, n - 1), tall: o.shape ? (hi - lo) * kY : 0, mid: o.shape ? (yAt(ys.indexOf(hi)) + yAt(ys.indexOf(lo))) / 2 : base });
    },
    cam: V => t => { const T = X.path(V, s), u = walk(t), k0 = lerp(1.14, 1.04, sm((t - s.t0) / 1.6)), end = times[n - 1] + (o.shape ? 0.5 : 0.7), wide = o.shape || n > 2 ? sm((t - end) / 1.5) : 0, fit = Math.max(0.78, Math.min(s.world === "calendar" ? 0.94 : 1, K.W * 0.74 / (T.total + (o.shape ? 0 : 240)), (V.R.y1 - V.R.y0) * 0.86 / Math.max(1, T.tall))), k = lerp(k0, fit, wide), low = V.lay.hy + V.lay.hr * 0.42, mx = lerp(T.x(u) + 40, 0, wide), my = lerp(o.shape ? T.y(u) - low / k : 0, o.shape ? T.mid - (V.R.y0 + V.R.y1) / 2 / k : 0, wide); return { x: mx - (V.wide ? V.lay.hx * 0.6 : 0) / k, y: my, z: 1 - 1 / k, r: 0 }; },
    build: V => {
      const T = X.path(V, s), c = V.scene.pal, style = V.scene.track, half = K.W * 1.1;
      return [{ Z: 1, logs: true, draw: (t, cam) => {
        const u = walk(t), g = K.ctx, pos = [T.x(u), T.y(u)], on = i => sm((u - i + 0.2) / 0.22);
        if (!g.dry && style === "calendar") {                // pages on a line. Each one lifts and brightens as its time is said
          const k = Math.min(1.02, V.lay.hr / 330), y = V.lay.hy + 10, xs = range(n + 4, i => T.x(i - 2));
          curve(xs.flatMap((x, i) => [[x, y - 390 * k], ...(i < xs.length - 1 ? [[(x + xs[i + 1]) / 2, y - 330 * k]] : [])]), 10, "#0f2450"); curve(xs.flatMap((x, i) => [[x, y - 393 * k], ...(i < xs.length - 1 ? [[(x + xs[i + 1]) / 2, y - 333 * k]] : [])]), 4, "#8fb8e0");
          for (let i = -2; i < n + 2; i++) { const v = i >= 0 && i < n ? on(i) : 0, near = i >= 0 && i < n; glow(T.x(i), y, 520 * k, "#ffe9a8", 0.6 * v); P.stamp(P.calendarPage(v > 0.5 || !near ? "lit" : "dim", P.HEADS[((i % 4) + 4) % 4], near ? "#f5efe2" : "#b9c4d6"), T.x(i), y - 26 * v, k * (near ? 0.86 + 0.14 * v : 0.8), 0.05 * Math.sin(t * 0.9 + i * 1.7)); if (near && v < 1) A(0.42 * (1 - v), () => fill(P.rr(T.x(i) - 280 * k * 0.86, y - 330 * k * 0.86, 560 * k * 0.86, 680 * k * 0.86, 36), "#14265c")); }
        } else if (!g.dry) {
          const xs = range(90, i => cam.x - half + i * half * 2 / 89), line = xs.map(x => [x, T.at(x)]), ground = () => { g.beginPath(); P.through(line); g.lineTo(cam.x + half, K.H * 1.6); g.lineTo(cam.x - half, K.H * 1.6); g.closePath(); }, chart = style === "lab";
          ground(); g.fillStyle = P.lin(0, cam.y - 100, 0, cam.y + K.H * 0.55, [mix(c.near[0], c.mid[0], 0.3), c.near[0], c.near[1]]); g.fill();
          g.save(); ground(); g.clip();
          if (chart) { g.strokeStyle = P.rgba(c.line, 0.17); g.lineWidth = 4; g.beginPath(); for (let x = Math.floor((cam.x - half) / 110) * 110; x < cam.x + half; x += 110) { g.moveTo(x, cam.y - K.H); g.lineTo(x, cam.y + K.H * 1.2); } for (let y = -1980; y < K.H * 1.6; y += 110) { g.moveTo(cam.x - half, y); g.lineTo(cam.x + half, y); } g.stroke(); }
          else { for (let k = 1; k < 9; k++) { const row = line.filter((_, i) => i % 3 === 0).map(([x, y]) => [x, y + k * 104 + 22 * Math.sin(x / 170 + k * 1.3)]); A(0.55, () => curve(row, 46, mix(c.near[0], c.near[1], 0.55))); A(0.8, () => curve(row.map(([x, y]) => [x, y - 14]), 22, mix(c.near[0], c.mid[0], 0.35))); } if (style === "blood") for (let x = Math.floor((cam.x - half) / 170) * 170; x < cam.x + half; x += 170) fill(oval(x, T.at(x) + 62, 52, 15, 0.05), c.near[1], 0.6); }
          g.restore();
          curve(line.map(([x, y]) => [x, y + 8]), chart ? 40 : 52, mix(c.near[1], "#000010", 0.3)); curve(line, chart ? 32 : 42, chart ? "#f4f1e6" : mix(c.near[0], c.mid[0], 0.7)); A(0.6, () => curve(line.map(([x, y]) => [x, y - (chart ? 9 : 13)]), 7, "#ffffff"));
          const done = range(40, i => -0.02 + (u + 0.02) * i / 39).map(v => [T.x(v), T.y(v)]); if (u > 0.01) { curve(done, chart ? 19 : 15, chart ? C.coralD : "#b5761a"); curve(done, chart ? 13 : 10, chart ? C.coral : C.hi); }
          if (!o.shape) for (let i = 0; i < n; i++) pin(T.x(i), T.y(i) - 6, on(i)); else for (let i = 0; i <= n; i++) { const x = T.x(i), y = T.y(i), v = sm((u - i + 0.1) / 0.12); circ(x, y, 26); K.fill("#1b3a5c"); circ(x, y, 18); K.fill(mix("#8fb3c9", "#ffd83d", v)); }
          if (o.plane) at(pos[0], pos[1] - 92, 1.15, Math.atan2(T.y(u + 0.06) - T.y(u - 0.06), T.x(u + 0.06) - T.x(u - 0.06)), () => { K.shaded(oval(0, 0, 104, 27), "#f2f1f0", "#93a7ae", 8, 10); K.shaded(poly([[-92, -8], [-124, -76], [-84, -76], [-48, -16]]), C.blue, "#0d5f82", 6, 6); K.shaded(poly([[26, 4], [-46, 66], [-78, 66], [-34, 4]]), "#c9dde2", "#5c7682", 5, 5); for (let i = 0; i < 5; i++) { circ(-34 + i * 24, -7, 6); K.fill("#1d6f93"); } fill(oval(82, -8, 15, 9), "#1d6f93"); });
          else if (o.shape) { const [x, y] = pos, r = 92 + 4 * Math.sin(t * 1.5); at(x, y, 1, 0.75, () => { fill(P.rr(r + 14, -16, 150, 32, 14), "#14293a"); fill(P.rr(r + 14, -16, 150, 12, 6), "#4c7187"); }); circ(x, y, r); K.fill("#d9fff5", 0.26); g.save(); circ(x, y, r); g.clip(); g.translate(x, y); g.scale(1.6, 1.6); g.translate(-x, -y); curve(line, 32, "#f4f1e6"); if (u > 0.01) curve(done, 14, C.coral); g.restore(); g.strokeStyle = "#14293a"; g.lineWidth = 24; circ(x, y, r + 8); g.stroke(); g.strokeStyle = C.mint; g.lineWidth = 12; circ(x, y, r + 8); g.stroke(); A(0.75, () => K.line([[x - r * 0.62, y - 8], [x - r * 0.5, y - r * 0.52, x - 6, y - r * 0.7]], 9, "#ffffff")); }
        }
        K.log({ k: "focus", id: "track", a: 1, ...K.box(pos[0] - 240, pos[1] - 320, 480, 480) });
        if (o.shape) K.log({ k: "trend", id: "trend", a: K.alpha(), dirs: o.shape, ys: T.nodes, note: !!o.scale });
      } }];
    } };
}
X.path = (V, s) => s.act.path(V);
X.timeline = s => track(s, s.props.points, { scale: true, wide: true });
X.trend = s => track(s, s.props.stages.map(q => q.text), { shape: s.props.stages.map(q => q.direction), scale: true, plane: s.props.traveller === "plane" });

/* ---------- numbers and charts, built in stone. Light fills a number on its word. Nothing ever shows another value on the way */
const HEDGE = /^(about|around|roughly|nearly|almost|up to|at least|at most|more than|less than|fewer than|over|under|only|just) (.+)$/i;
X.number = s => { const p = s.props, tv = p.value.t; return { texts: list(title({ ...p.measure, t: s.t0 }, null, { sizes: K.W > K.H ? [76, 44] : [80, 50], lines: 3 }), ...turns(list(body(p.group, { lines: 3 }), body(p.period)), "who")), solo: true, hold: true, opts: () => ({ clear: true }), events: [ev(tv, "reveal", 0.9), ...list(p.group, p.period).map(q => ev(q.t, "label", 0.45))], state: t => (t > tv + 0.2 ? 1 : 0), build: V => {
  const q = HEDGE.exec(p.value.text), main = q ? q[2] : p.value.text, w = V.R.x1 - V.R.x0 - 60, h = (V.rest - V.R.y0 - 20) * (V.scene.rest !== undefined ? 1 : 0.84), cx = (V.R.x0 + V.R.x1) / 2, fp = q && inks(q[1], w * 0.8, 1, [84, 48]), ph = fp ? fp.size * 1.1 : 0;
  let f; for (let size = 430; size >= 110; size -= 10) { f = inks(main, w, 2, [size, 100]); if (f.rows.length * f.size * 0.96 + ph < h) break; }
  const tall = f.rows.length * f.size * 0.96, y0 = V.scene.rest !== undefined ? V.rest + 8 - tall : (V.R.y0 + V.R.y1 - tall + ph - f.size * 0.1) / 2; V.fits = V.fits && f.ok && tall + ph <= h + 4 && (!fp || fp.ok);
  const deep = Math.round(f.size * 0.1), solid = V.scene.pal.solid, stone = V.scene.pal.stone;
  return [{ Z: 1.08, logs: true, draw: t => {
    const c = K.ctx, stands = V.scene.rest !== undefined, v = sm((t - tv + 0.12) / 0.75), jump = hop(t, tv, 0.85) * 22, rows = (col, dx, dy, quiet) => f.rows.forEach((r, i) => K.text(r, cx + dx, y0 + (i + 0.5) * f.size * 0.96 + dy - jump, f.size, col, { weight: 900, quiet, role: "value", id: `${p.value.key}#${i}`, group: "value", bg: mix(stone[1], "#050a1c", 0.55) }));
    if (!c.dry) { if (stands) A(0.5, () => fill(oval(cx + 30, V.rest + 12, f.w * 0.56, 34), "#050a1c")); K.shadeBox(cx, y0 + tall / 2, f.w * 1.5 + 200, tall * 1.5 + 160, 0.5); glow(cx, y0 + tall * 0.5, f.w * 0.75, solid[0], 0.42 * v); for (let i = deep; i > 0; i -= 3) rows(mix(mix(stone[1], "#050a1c", 0.35), solid[1], v), i * 0.7, i * 0.8, true); rows(mix(stone[2], "#ffffff", 0.25), 0, 0, true); c.save(); c.beginPath(); c.rect(cx - f.w, y0 + tall * (1 - v) - jump - 40 * v, f.w * 2, tall + 400); c.clip(); rows(solid[0], 0, 0, true); c.restore(); for (let i = 0; i < 9; i++) { const u = clamp((t - tv - 0.1) / 0.9), a = -Math.PI * (i + 0.5) / 9; if (u > 0 && u < 1) A(0.9 * (1 - u), () => { circ(cx + Math.cos(a) * f.w * (0.3 + 0.3 * u), V.rest + Math.sin(a) * 130 * u, 13 * (1 - u)); K.fill(solid[2]); }); } }
    f.rows.forEach((r, i) => K.log({ k: "text", s: r, id: `${p.value.key}#${i}`, role: "value", size: f.size * K.scaleNow(), a: K.alpha(), color: solid[0], bg: null, group: "value", ...K.box(cx - K.textW(r, f.size, 900) / 2, y0 + (i + 0.5) * f.size * 0.96 - f.size * 0.42, K.textW(r, f.size, 900) + deep * 0.8, f.size * 0.84 + deep * 0.8) }));
    if (fp) K.text(fp.rows[0], cx, y0 - fp.size * 0.55, fp.size, C.off, { weight: 800, role: "value", id: "value-about", group: "value", shadow: true });
  } }];
} }; };
X.chart = s => { const p = s.props, n = p.bars.length; return { texts: list(title({ ...p.title, t: s.t0 }, null, { sizes: K.W > K.H ? [66, 42] : [72, 46], lines: 3 }), body(p.group, { lines: 2 })), keep: 1, layouts: ["top"], solo: true, hold: true, opts: () => ({ clear: true }), events: [ev(s.t0), ...p.bars.map((b, i) => ev(b.value.t, "change", i ? 0.8 : 0.6))], state: t => p.bars.filter(b => t > b.value.t).length, build: V => {
  const { x0, x1, y0 } = V.R, y1 = V.rest, W = x1 - x0, max = Math.max(...p.bars.map(b => b.value.hi)), cols = [["#f2b33d", "#a8661c"], ["#4fc3b0", "#1d6b70"], ["#f0806b", "#8f3848"], ["#8fb4f0", "#3a5596"]];
  const grow = (b, t) => pr(t, b.value.t - 0.15, 0.85);
  if (V.wide) {                                            // towers that rise from the ground. 0 is the ground line
    const cw = (W - 120) / n, bw = Math.min(210, cw * 0.56), lf = p.bars.map(b => inks(b.label.text, cw - 30, 2, [42, 36])), vf = p.bars.map(b => inks(b.value.text, cw - 10, 1, [60, 40])), lh = Math.max(...lf.map(q => q.rows.length * q.size * 1.16)), foot = y1 - lh - 16, top = y0 + 78, py = v => (foot - top) * v / max;
    V.fits = V.fits && [...lf, ...vf].every(q => q.ok) && foot - top > 150;
    return [{ Z: 1.06, logs: true, draw: t => { if (!K.ctx.dry) K.shadeBox((x0 + x1) / 2, (y0 + y1) / 2 + 20, W * 1.3, (y1 - y0) * 1.6, 0.85); K.line([[x0 + 50, foot], [x1, foot]], 7, C.mint); K.line([[x0 + 50, foot], [x0 + 50, top]], 5, C.mint); K.text("0", x0 + 22, foot, 40, C.mint, { role: "axis", id: "axis0", shadow: true }); if (p.unit) K.text(p.unit, x0 + 22, top, 40, C.mint, { role: "axis", id: "axis-unit", shadow: true });
      p.bars.forEach((b, i) => { const x = x0 + 90 + cw * (i + 0.5), g = grow(b, t), hi = py(b.value.hi) * g, lo = py(b.value.lo) * g, [c0, c1] = cols[i % 4], d = 26; if (!K.ctx.dry) fill(P.rr(x - bw / 2 - 12, foot - 12, bw + 24, 16, 6), "#2f6fa0");
        if (g > 0) { const post = (a, h0, h1) => A(a, () => { fill(poly([[x + bw / 2, foot - h0], [x + bw / 2 + d, foot - h0 - d * 0.6], [x + bw / 2 + d, foot - h1 - d * 0.6], [x + bw / 2, foot - h1]]), c1); fill(poly([[x - bw / 2, foot - h1], [x - bw / 2 + d, foot - h1 - d * 0.6], [x + bw / 2 + d, foot - h1 - d * 0.6], [x + bw / 2, foot - h1]]), mix(c0, "#ffffff", 0.4)); K.shaded(P.rr(x - bw / 2, foot - h1, bw, h1 - h0, 0), c0, c1, 10, 0, 0.4, 0.2); }); if (!K.ctx.dry) { post(1, 0, lo); if (b.value.hi > b.value.lo) { post(0.5, lo, hi); K.ctx.save(); K.ctx.setLineDash([10, 9]); K.ctx.strokeStyle = "#ffffff"; K.ctx.lineWidth = 3; K.ctx.strokeRect(x - bw / 2, foot - hi, bw, hi - lo); K.ctx.restore(); } } K.log({ k: "bar", id: `bar${i}`, a: K.alpha() * clamp(g * 8), from: K.pt(0, foot)[1], len: hi * K.scaleNow(), value: b.value.hi, low: b.value.lo, lowLen: lo * K.scaleNow(), done: g >= 1 }); }
        A(pr(t, s.when(b.label), 0.28), () => lf[i].rows.forEach((r, j) => K.text(r, x, foot + 14 + (j + 0.5) * lf[i].size * 1.16, lf[i].size, C.off, { role: "axis", id: `bar${i}l#${j}`, shadow: true })));
        A(pr(t, b.value.t + 0.5, 0.3), () => K.text(vf[i].rows[0], x + 8, foot - py(b.value.hi) - 46, vf[i].size, C.hi, { weight: 800, role: "value", id: `bar${i}v`, shadow: true }));
      }); } }];
  }
  const lf = p.bars.map(b => inks(b.label.text, W - 20, 2, [46, 38])), vf = p.bars.map(b => inks(b.value.text, 400, 1, [60, 42])), vw = Math.max(...vf.map(q => q.w)) + 40, foot = y1 - 56, rowH = (foot - y0) / n, lh = Math.max(...lf.map(q => q.rows.length * q.size * 1.14)), bh = Math.min(96, rowH - lh - 26), ax = x0 + 30, px = v => (x1 - ax - vw) * v / max;   // beams that slide out from one wall
  V.fits = V.fits && [...lf, ...vf].every(q => q.ok) && bh > 36 && x1 - ax - vw > 240;
  return [{ Z: 1.06, logs: true, draw: t => { if (!K.ctx.dry) { K.shadeBox(0, (y0 + y1) / 2, W * 1.6, (y1 - y0) * 1.55, 0.88); block(ax - 46, y0 - 10, 40, foot - y0 + 24, 8, "#4f86c0", "#1d3f78", 8, { n: 0 }); } K.line([[ax, y0], [ax, foot]], 6, C.mint); K.line([[ax, foot], [x1 - vw + 20, foot]], 5, C.mint); K.text("0", ax, foot + 34, 40, C.mint, { role: "axis", id: "axis0", shadow: true }); if (p.unit) K.text(p.unit, x1 - vw + 20, foot + 34, 40, C.mint, { role: "axis", id: "axis-unit", align: "right", shadow: true });
    p.bars.forEach((b, i) => { const y = y0 + rowH * i, by = y + lh + 10, g = grow(b, t), hi = px(b.value.hi) * g, lo = px(b.value.lo) * g, [c0, c1] = cols[i % 4], d = 16; if (!K.ctx.dry) fill(P.rr(ax - 6, by - 8, 14, bh + 16, 5), "#8fd0dc");
      if (g > 0) { const beam = (a, w0, w1) => A(a, () => { fill(poly([[ax + w0, by + bh], [ax + w0 + d, by + bh + d], [ax + w1 + d, by + bh + d], [ax + w1, by + bh]]), c1); fill(poly([[ax + w1, by], [ax + w1 + d, by + d], [ax + w1 + d, by + bh + d], [ax + w1, by + bh]]), mix(c1, "#000018", 0.2)); K.shaded(P.rr(ax + w0, by, w1 - w0, bh, 0), c0, c1, 0, 8, 0.4, 0.2); }); if (!K.ctx.dry) { beam(1, 0, lo); if (b.value.hi > b.value.lo) { beam(0.5, lo, hi); K.ctx.save(); K.ctx.setLineDash([10, 9]); K.ctx.strokeStyle = "#ffffff"; K.ctx.lineWidth = 3; K.ctx.strokeRect(ax + lo, by, hi - lo, bh); K.ctx.restore(); } } K.log({ k: "bar", id: `bar${i}`, a: K.alpha() * clamp(g * 8), from: K.pt(ax, 0)[0], len: hi * K.scaleNow(), value: b.value.hi, low: b.value.lo, lowLen: lo * K.scaleNow(), done: g >= 1 }); }
      A(pr(t, s.when(b.label), 0.28), () => lf[i].rows.forEach((r, j) => K.text(r, ax + 14, y + (j + 0.5) * lf[i].size * 1.14, lf[i].size, C.off, { role: "axis", id: `bar${i}l#${j}`, align: "left", shadow: true })));
      A(pr(t, b.value.t + 0.5, 0.3), () => K.text(vf[i].rows[0], ax + px(b.value.hi) + 30, by + bh / 2, vf[i].size, C.hi, { weight: 800, role: "value", id: `bar${i}v`, align: "left", shadow: true }));
    }); } }];
} }; };

/* ---------- a claim, then its larger, brighter correction. The claim stays up, but dim */
X.correction = s => { const { claim, correction } = s.props, wide = K.W > K.H; return { texts: [{ k: "small", text: "The claim", t: claim.t, id: "claim-head", color: "#cfdde2" }, body(claim, { color: "#cfdde2", role: "claim", sizes: wide ? [44, 38] : [48, 40], lines: 4, dimAt: correction.t }), { k: "small", text: "The correction", t: correction.t - 0.05, id: "correction-head", color: C.hi }, title(correction, null, { role: "correction", sizes: wide ? [80, 54] : [84, 58], lines: 4 })], solo: true, events: [ev(claim.t, "reveal", 0.5), ev(correction.t, "change", 0.9)] }; };

/* ---------- sources, medicines, questions, warnings, urgent help and the advice line */
X.source = s => { const p = s.props; return { texts: list(body(p.source, { color: C.hi, lines: 2 }), title(p.text, null, { lines: 4, sizes: K.W > K.H ? [78, 46] : [82, 50] })), hero: p.object, search: p.object === "study" ? 0 : 1, events: said(p.source, p.text) }; };
X.medicine = s => { const p = s.props; return { texts: list(title(p.name, null, { lines: 2 }), ...turns(list(body(p.text, { lines: 3 }), body(p.also, { lines: 3 })), "about")), hero: s.form, stand: true, events: said(p.name, p.text, p.also) }; };
X.ask = s => { const p = s.props; return { texts: list(body(p.who, { color: C.hi, lines: 1 }), title(p.question, p.highlight, { lines: 4, sizes: K.W > K.H ? [76, 44] : [82, 48] })), hero: p.object, opts: () => ({ bare: true }), events: said(p.who || p.question, p.who && p.question) }; };
X.warning = s => { const p = s.props; return { texts: list(title(p.cause, null, { lines: 4, sizes: K.W > K.H ? [72, 46] : [76, 48] }), body(p.effect, { color: C.hi, lines: 3 }), body(p.action, { lines: 3 })), hero: p.subject, tilt: [(p.effect || p.cause).t + 0.1, p.action?.t ?? 1e9], events: said(p.cause, p.effect, p.action) }; };
X["urgent-help"] = s => { const p = s.props, wide = K.W > K.H; return { texts: [title(p.action, null, { lines: 4, color: C.hi, sizes: wide ? [64, 46] : [62, 46] }), body(p.sign, { lines: 6, color: C.off, sizes: wide ? [48, 42] : [50, 44] })].sort((a, b) => a.t - b.t), hero: "phone", intro: true, ring: s.props.action.t, lift: (p.sign.t + p.sign.end) / 2, state: t => (t > (p.sign.t + p.sign.end) / 2 + 0.4 ? 1 : 0), events: said(...[p.action, p.sign].sort((a, b) => a.t - b.t)) }; };
X.advice = s => ({ texts: [title(s.props.text, null, { lines: 4, quick: true, sizes: K.W > K.H ? [84, 52] : [92, 54] })], hero: s.props.subject, opts: () => ({ bare: true }), events: said(s.props.text) });
})();
