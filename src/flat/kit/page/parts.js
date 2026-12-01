/* The parts a planner can choose. Each one returns a layout for its shot, made separately for 9:16 and 16:9:
 *   box     the carrier's shape: {x, y, w, h, r}, centred on x, y
 *   hero    the subject inside it (drawn by the engine, so it can carry through a change), or null
 *   inner   draws other things inside the carrier, in its own space (0,0 is its middle)
 *   stack   text blocks beside, above or below the carrier
 *   events  useful changes: {t, kind, weight}
 * Every text prop arrives as {text, t}: its exact words and the moment they are spoken. No part adds a fact. */
(() => {
const { C, clamp, lerp, sm, pr, back, line, circ, fill, rr, A, G, at, cyc, TAU } = K;
const DARK = K.PANEL_BG = "#0a2e43";                        // the carrier's inside, used for contrast
const P = K.PARTS = {};
const BAR = [C.blue, C.green, C.hi, C.coral];

/* ---------- text blocks */
const SIZES = { title: [[92, 56], [88, 52]], body: [[66, 46], [62, 42]], tag: [[44, 36], [42, 34]], note: [[38, 36], [36, 34]] };
function measure(b, w, Z) {
  const sizes = b.sizes || SIZES[b.k === "tag" ? "tag" : b.k][Z.wide ? 1 : 0], weight = b.k === "tag" || b.k === "note" ? 700 : 800;
  const f = K.fit(b.text, b.k === "tag" ? w - sizes[0] * 2.2 : w, b.lines || (b.k === "tag" ? 2 : 3), sizes, weight);
  const h = b.k === "tag" ? f.size * (0.75 + 1.2 * f.rows.length) : f.size * 1.12 * f.rows.length;
  return { ...b, ...f, weight, h, boxW: b.k === "tag" ? f.w + f.size * 2.15 : f.w };
}
const GAP = 30;
const stackH = bs => bs.reduce((s, b) => s + b.h, 0) + GAP * Math.max(0, bs.length - 1);
/* lay blocks out one under another; align "left" or "center" at x */
function place(blocks, x, top, align) { let y = top; return blocks.map(b => { const o = { ...b, x, y: y + b.h / 2, align }; y += b.h + GAP; return o; }); }

/* One subject and its words. Each format has its own compositions, and a shot takes the first one in its own order that fits well:
 *   9:16  words above, words below, a huge window running off the side, or a card
 *   16:9  words right, words left, a huge window running off the top corner, a centred stack, or a wide band */
const LOOKS = {
  above(b, Z, o) { return tallLook(b, Z, o, false); },
  below(b, Z, o) { return tallLook(b, Z, o, true); },
  side(b, Z, o, right) {                                   // 9:16, off one side
    const h = stackH(b), R = Math.min(450, (Z.bottom - Z.top - h - 50) / 2), x = right ? 700 : 350, top = Z.top + Math.max(0, (Z.bottom - Z.top - h - 50 - 2 * R) / 3);
    return { box: { x, y: Z.bottom - R, w: 2 * R, h: 2 * R, r: R }, stack: place(b, 540, top, "center"), ok: R > 395 && x + R > 1104 - (right ? 0 : 1e4) && (right || x - R < -24), hero: { k: 0.86, fx: (right ? -0.06 : 0.07), fy: 0 } };
  },
  card(b, Z) {
    const h = stackH(b), R = Math.min(250, (Z.bottom - Z.top - h - 190) / 2), H = 2 * R + h + 170, y = (Z.top + Z.bottom) / 2;
    return { box: { x: 505, y, w: 870, h: H, r: 72 }, stack: place(b, 0, -H / 2 + 2 * R + 112, "center"), ok: R >= 185 && b.every(q => q.boxW < 780), inside: true, hero: { k: R / Math.min(435, H / 2) / 0.76 * 0.93, fx: 0, fy: (-H / 2 + R + 56) / H } };
  },
  left(b, Z, o) { return wideLook(b, Z, o, true); },
  right(b, Z, o) { return wideLook(b, Z, o, false); },
  corner(b, Z) {                                           // 16:9, off the top right; never over the logo or the captions
    const h = stackH(b), R = Math.min(600, Z.bottom - 240), x = 1920 - R * 0.8, y = Z.bottom - R - 4, w = Math.max(...b.map(q => q.boxW));
    return { box: { x, y, w: 2 * R, h: 2 * R, r: R }, stack: place(b, Math.max(110, (x - R - w) / 2), (Z.top + Z.bottom) / 2 - h / 2 + 10, "left"), ok: w < x - R - 200 && R >= 520, hero: { k: Math.min(0.78, (Z.bottom - 90) / 2 / R / 0.76), fx: -0.05, fy: ((40 + Z.bottom) / 2 - y) / (2 * R) } };
  },
  middle(b, Z) {
    const h = stackH(b), R = Math.min(290, (Z.bottom - Z.top - h - 64) / 2 + 12), total = 2 * R + 64 + h, top = Math.max(Z.top - 40, (Z.top + Z.bottom - total) / 2);
    return { box: { x: 960, y: top + R, w: 2 * R, h: 2 * R, r: R }, stack: place(b, 960, top + 2 * R + 64, "center"), ok: R >= 215 && top + total <= Z.bottom + 8 };
  },
  band(b, Z, o, flip) {
    const h = stackH(b), w = Math.max(...b.map(q => q.boxW)), H = Math.max(500, h + 130), R = H / 2 - 58, W = 2 * R + w + 290, y = (Z.top + Z.bottom) / 2;
    return { box: { x: 960, y, w: W, h: H, r: 96 }, stack: place(b, flip ? -W / 2 + 100 : -W / 2 + 2 * R + 190, -h / 2, "left"), ok: H <= Z.bottom - Z.top && W <= 1640, inside: true, hero: { k: R / (H / 2) / 0.76 * Math.min(1.12, 260 / R), fx: (flip ? W / 2 - R - 78 : -W / 2 + R + 78) / W, fy: 0 } };
  },
};
function tallLook(b, Z, o, below) {
  const h = stackH(b), space = Z.bottom - Z.top - h - 54, R = Math.min(o.maxR || 350, space / 2), extra = Math.max(0, space - 2 * R), top = below ? Z.bottom - h - Math.min(extra / 2, 60) : Z.top + Math.min(extra / 3, 40);
  const y = below ? Z.top + R + (top - 54 - Z.top - 2 * R) / 2 : top + h + 54 + R + (Z.bottom - top - h - 54 - 2 * R) / 2;
  return { box: { x: below ? 520 : 540, y, w: 2 * R, h: 2 * R, r: R }, stack: place(b, below ? 505 : 540, top, "center"), ok: R >= 165 };
}
function wideLook(b, Z, o, textLeft) {
  const h = stackH(b), mid = (Z.top + Z.bottom) / 2 + 8, R = Math.min(o.maxR || 365, (Z.bottom - Z.top) / 2 - 6), w = Math.max(...b.map(q => q.boxW)), gap = 110, left = (1920 - 2 * R - gap - w) / 2 + 10;
  return { box: { x: textLeft ? left + w + gap + R : left + R, y: mid, w: 2 * R, h: 2 * R, r: R }, stack: place(b, textLeft ? left : left + 2 * R + gap, mid - h / 2, "left"), ok: h <= Z.bottom - Z.top + 20 };
}
function heroStack(s, Z, list, o = {}) {
  const micro = K.ART[o.name]?.micro, order = (o.looks || s.looks).filter(l => !((micro || o.plain) && (l === "card" || l === "band"))), base = Z.wide ? ["right", "left"] : ["above", "below"];
  for (const look of [...order, ...base]) {
    const tw = { above: 900, below: 830, side: 900, card: 740, left: 840, right: 840, corner: 700, middle: 1500, band: 760 }[look], b = list.filter(Boolean).map(q => measure(q, tw, Z));
    const L = LOOKS[look](b, Z, o, s.flip);
    if (b.every(q => q.ok) && L.ok) return { ...L, look, fits: true, hero: { ...(micro ? { fx: 0, fy: 0 } : {}), ...(L.hero && !micro ? L.hero : {}) }, stackIn: !!L.inside };
  }
  const b = list.filter(Boolean).map(q => measure(q, 830, Z)); return { ...LOOKS[base[0]](b, Z, o, false), look: base[0], fits: false, hero: {} };
}
/* a large panel that holds everything. Its title, if any, sits above it */
function panel(s, Z, o = {}) {
  const heads = (o.heads || []).filter(Boolean).map(b => measure(b, Z.wide ? 1500 : 870, Z)), hh = heads.length ? stackH(heads) + 40 : 0;
  const w = o.w || (Z.wide ? 1480 : 870), cx = Z.wide ? 960 : 505, max = Z.bottom - Z.top - hh, h = Math.min(o.h || max, max), free = max - h, top = Z.top + free / 2;
  return { box: { x: cx, y: top + hh + h / 2, w, h, r: o.r || 56 }, stack: place(heads, cx, top, "center"), fits: heads.every(b => b.ok) && max >= (o.min || 300) };
}
const ev = (t, kind = "reveal", weight = 0.6) => ({ t, kind, weight });
const texts = (...l) => l.filter(Boolean).map(x => ev(x.t, "label", 0.45));
const title = (p, hi, o = {}) => p && { k: "title", text: p.text, t: p.t, hi: hi?.text, id: p.key, ...o };
const body = (p, o = {}) => p && { k: "body", text: p.text, t: p.t, id: p.key, ...o };
const tag = (p, i = 0, o = {}) => p && { k: "tag", text: p.text, t: p.t, bar: BAR[i % BAR.length], id: p.key, ...o };
/* text inside the carrier: fitted once, recorded against the carrier's colour */
const inner = (str, w, lines, sizes, weight = 700) => K.fit(str, w, lines, sizes, weight);
function rows(f, x, y, color, o = {}) { f.rows.forEach((r, i) => K.text(r, x, y + (i - (f.rows.length - 1) / 2) * f.size * 1.18, f.size, color, { weight: 700, bg: DARK, on: "carrier", role: "inner", align: "center", ...o, id: o.id ? `${o.id}#${i}` : undefined })); }
const seen = (t, at0, d = 0.28) => pr(t, at0, d);
const high = f => Math.max(...f.map(q => q.rows.length * q.size * 1.18));
/* a small round window with one subject inside: fades in as one object */
function port(name, t, x, y, R, a, o = {}) {
  if (a <= 0.004) return;
  const micro = K.ART[name].micro, k = 0.9 + 0.1 * a;
  G(a, () => at(x, y, o.grow === false ? 1 : k, 0, () => {
    K.log({ k: "dock", id: o.id, a: K.alpha(), group: o.group || null, c: [...K.pt(0, 0), R * 1.09 * K.scaleNow()] });
    circ(0, 0, R); fill("#0f4258"); if (!micro) { circ(-R * 0.12, -R * 0.14, R * 0.82); fill("#155470"); }
    K.subject(name, t, 0, 0, micro ? R * 0.97 : R * 0.72, { id: o.id, pair: o.pair, group: o.group, role: "item" });
    circ(0, 0, R); K.ctx.strokeStyle = C.slate; K.ctx.lineWidth = R * 0.085; K.ctx.stroke(); circ(0, 0, R * 1.07); K.ctx.strokeStyle = C.mint; K.ctx.lineWidth = 3.5; K.ctx.stroke(); A(o.lit || 0, () => { circ(0, 0, R * 1.07); K.ctx.strokeStyle = C.hi; K.ctx.lineWidth = 6; K.ctx.stroke(); });   // its edge turns yellow smoothly
  }), [x, y, R * 1.2, R * 1.2]);
}

/* ---------- 1. the opening question, or a question part way through */
P["hero-question"] = (s, Z) => {
  const p = s.props, g = p.guesses || [];
  const L = heroStack(s, Z, [title(p.title, p.highlight, g.length ? { sizes: Z.wide ? [80, 52] : [76, 56], lines: 2 } : {}), ...g.map((x, i) => tag(x, i, { badge: "?", lines: 1 }))], { name: p.subject, looks: g.length ? (Z.wide ? ["corner", ...s.looks] : ["above"]) : null });
  return { ...L, hero: { ...L.hero, name: p.subject }, events: [ev(p.title.t, "reveal", 0.8), ...g.map(x => ev(x.t, "label", 0.5))] };
};
/* ---------- 2. the honest fallback: one subject and the script's words */
P.subject = (s, Z) => { const p = s.props, L = heroStack(s, Z, [title(p.text, p.highlight, { sizes: Z.wide ? [84, 46] : [84, 48] }), body(p.also, { sizes: Z.wide ? [56, 40] : [56, 42], color: C.mint })], { name: p.subject }); return { ...L, hero: { ...L.hero, name: p.subject }, events: [ev(p.text.t, "reveal", 0.6), ...texts(p.also)] }; };
/* ---------- 3. a closer look: named, with up to 3 callouts as they are said */
P["close-up"] = (s, Z) => { const p = s.props, L = heroStack(s, Z, [body(p.name, { color: C.hi, lines: 2 }), ...p.callouts.map((x, i) => tag(x, i))], { name: p.subject, looks: Z.wide ? ["corner", "right", "left"] : ["side", "above"] }); return { ...L, hero: { k: 1.1, ...L.hero, name: p.subject }, events: [ev(p.name.t, "reveal", 0.6), ...texts(...p.callouts)] }; };

/* ---------- 4. a journey between 2 or 3 places the script names in order */
P.journey = (s, Z) => {                                    // all the places are there from the start; the route and names follow the words
  const st = s.props.stops, n = st.length, L = panel(s, Z, { h: Z.wide ? 690 : 380 * n + 40, min: Z.wide ? 560 : 260 * n }), { w, h } = L.box, f = st.map(x => Z.wide ? inner(x.label.text, 430, 2, [58, 40]) : inner(x.label.text, 260, 3, [54, 40]));
  const R = Z.wide ? Math.min(185, (h - high(f) - 130) / 2.18) : Math.min(142, (h - 60) / n / 2 - 18), gap = (h - 2.18 * R - high(f)) / 3;
  const at0 = i => Z.wide ? [((i + 0.5) / n - 0.5) * (w - 80), -h / 2 + gap + 1.09 * R] : [i % 2 ? -10 : -w / 2 + R + 56, lerp(-h / 2 + R + 46, h / 2 - R - 46, i / (n - 1))];
  const route = i => { const [x1, y1] = at0(i), [x2, y2] = at0(i + 1), d = Math.hypot(x2 - x1, y2 - y1), k = R * 1.11 / d; return [[lerp(x1, x2, k), lerp(y1, y2, k)], [lerp(x2, x1, k), lerp(y2, y1, k)]]; };
  return { ...L, fits: L.fits && f.every(q => q.ok), hero: null, events: st.map((x, i) => ev(x.label.t, i ? "move" : "reveal", 0.6)), inner(t) {
    for (let i = 0; i < n - 1; i++) {
      const [a, b] = route(i), m = pr(t, st[i + 1].label.t - 0.75, 0.8), v = Math.min(seen(t, st[i + 1].label.t - 0.95, 0.3), seen(t, st[i].label.t, 0.3)), len = Math.hypot(b[0] - a[0], b[1] - a[1]), dots = Math.max(3, Math.round(len / 22));
      A(v, () => {
        K.log({ k: "join", id: `route${i}`, a: K.alpha(), from: K.pt(...a), to: K.pt(...b), A: `stop${i}`, B: `stop${i + 1}`, half: m < 1 });
        for (let q = 0; q <= dots; q++) { const u = q / dots; circ(lerp(a[0], b[0], u), lerp(a[1], b[1], u), 4.5); fill("#5f93a3"); circ(lerp(a[0], b[0], u), lerp(a[1], b[1], u), 4.5); fill(C.hi, clamp((m - u) * 10 + 0.5) * clamp(m * 20)); }
        circ(lerp(a[0], b[0], m), lerp(a[1], b[1], m), 13); fill(C.hi, Math.min(clamp(m * 12), clamp((1 - m) * 12)));
      });
    }
    st.forEach((x, i) => {
      const [X, Y] = at0(i), v = 1, on = seen(t, x.label.t - 0.04, 0.25);
      port(x.subject, t, X, Y, R, v, { id: `stop${i}`, lit: on, grow: false });
      A(on, () => Z.wide ? rows(f[i], X, Y + 1.09 * R + gap + high(f) / 2, C.off, { id: `stop${i}t` }) : rows(f[i], X + R + 34, Y, C.off, { id: `stop${i}t`, align: "left" }));
    });
  } };
};

/* ---------- 5. 2 or 3 steps. One object moves along them as each is said */
P.steps = (s, Z) => {
  const st = s.props.steps, n = st.length, L = panel(s, Z, { heads: [body(s.props.title, { lines: 2 })], h: Z.wide ? 640 : 320 * n + 50, min: Z.wide ? 500 : 230 * n }), { w, h } = L.box, f = st.map(x => Z.wide ? inner(x.text, (w - 60) / n - 70, 3, [64, 40]) : inner(x.text, w - 2 * 108 - 150, 4, [62, 40]));
  const R = Z.wide ? Math.min(150, (h - high(f) - 130) / 2.18) : 108, gap = (h - 2.18 * R - high(f)) / 3;
  const spot = i => Z.wide ? [((i + 0.5) / n - 0.5) * (w - 60), -h / 2 + gap + 1.09 * R] : [-w / 2 + R + 56, lerp(-h / 2 + R + 46, h / 2 - R - 46, i / (n - 1))];
  const where = t => { let v = 0; for (let i = 1; i < n; i++) v += pr(t, st[i].t - 0.5, 0.65); return v; };
  return { ...L, fits: L.fits && f.every(q => q.ok), hero: null, events: st.map((x, i) => ev(x.t, i ? "move" : "reveal", 0.6)), inner(t) {
    const u = where(t); K.log({ k: "state", id: "step", v: Math.round(u) });
    const i0 = Math.min(n - 2, Math.floor(u)), [x0, y0] = spot(i0), [x1, y1] = spot(i0 + 1), q = u - i0, X = lerp(x0, x1, q), Y = lerp(y0, y1, q);
    line([spot(0), spot(n - 1)], 12, "#22566c"); line([spot(0), [X, Y]], 12, C.hi);
    st.forEach((x, i) => { const [a, b] = spot(i); circ(a, b, 22); fill("#3b7488"); circ(a, b, 22); fill(C.hi, sm((u - i + 0.14) / 0.14)); circ(a, b, 11); fill(DARK); });
    port(s.props.subject, t, X, Y, R, 1, { id: "traveller", lit: 1 });
    st.forEach((x, i) => { const [a, b] = spot(i), v = seen(t, x.t); A(v, () => Z.wide ? rows(f[i], a, b + 1.09 * R + gap + high(f) / 2, C.off, { id: `step${i}` }) : rows(f[i], a + R + 40, b, C.off, { id: `step${i}`, align: "left" })); });
  } };
};

/* ---------- 6. a signal fits its receptor, which crosses the cell's membrane. Neutral shapes, not a drug's structure */
P.signal = (s, Z) => {
  const p = s.props, L = panel(s, Z, { heads: [body(p.result, { lines: 2, color: C.hi })], h: Z.wide ? 700 : 880, min: 560 }), { w, h } = L.box, cx = Z.wide ? -260 : -235, my = h / 2 - (Z.wide ? 285 : 320), lw = Z.wide ? 560 : 430;
  const fs = inner(p.signal.text, lw, 2, [56, 40]), fr = inner(p.receptor.text, lw, 2, [56, 40]), fn = inner("Simplified illustration, not to scale", w - 90, 1, [40, 38]);
  const lx = cx + 165, cup = my - 88, top = Math.min(-h / 2 + 100, cup - 130), tBind = p.bind.t, IN = "#1d7283";
  return { ...L, fits: L.fits && [fs, fr, fn].every(q => q.ok), hero: null, events: [ev(Math.min(p.signal.t, p.receptor.t), "reveal"), ...texts(p.signal.t < p.receptor.t ? p.receptor : p.signal), ev(tBind + 0.25, "change", 0.8), ...texts(p.result)], inner(t) {
    const d = sm((t - tBind + 0.55) / 0.9), sy = lerp(top, cup, d) + (1 - d) * 7 * cyc(t, 3.2), sx = cx + (1 - d) * 12 * cyc(t, 4.1, 0.3), on = pr(t, tBind + 0.32, 0.4);
    K.log({ k: "state", id: "bound", v: on > 0.5 ? 1 : 0 });
    K.ctx.save(); rr(-w / 2, -h / 2, w, h, L.box.r); K.ctx.clip();
    rr(-w / 2, my + 26, w, h, 0); fill("#15566a"); fill(IN, on);
    for (let x = -w / 2 + 8; x < w / 2 + 20; x += 24) if (Math.abs(x - cx) > 78) { line([[x, my + 14], [x, my + 36]], 5, "#5aa79b"); circ(x, my + 5, 10.5); fill(C.mint); circ(x, my + 45, 10.5); fill("#7fc5b6"); }
    K.ctx.restore(); K.log({ k: "block", id: "membrane", a: K.alpha(), ...K.box(-w / 2, my - 6, w, 62) });
    G(seen(t, Math.min(p.receptor.t, s.show + 0.1)), () => {                  // a bundle through the membrane, with a round pocket on top
      K.line([[cx - 62, cup - 18], [cx - 62, cup + 62, cx + 62, cup + 62, cx + 62, cup - 18]], 40, "#8a4030"); K.line([[cx - 62, cup - 18], [cx - 62, cup + 62, cx + 62, cup + 62, cx + 62, cup - 18]], 32, "#e0825f"); A(on, () => K.line([[cx - 62, cup - 18], [cx - 62, cup + 62, cx + 62, cup + 62, cx + 62, cup - 18]], 32, "#f5ad76"));
      for (const i of [-1.5, -0.5, 0.5, 1.5]) { K.shaded(() => rr(cx + i * 34 - 17, my - 26, 34, 190, 17), "#e0825f", "#8a4030", 8, 5); A(on, () => K.shaded(() => rr(cx + i * 34 - 17, my - 26, 34, 190, 17), "#f5ad76", "#a5583a", 8, 5)); }
      K.log({ k: "dock", id: "receptor", a: K.alpha(), c: [...K.pt(cx, my + 100), 84 * K.scaleNow()] });
    }, [cx, my, 110, 230]);
    G(seen(t, Math.min(p.signal.t, s.show + 0.1)), () => { K.ball(sx, sy, 40, C.hi, "#a97a08"); K.log({ k: "dock", id: "signal", a: K.alpha(), c: [...K.pt(sx, sy), 42 * K.scaleNow()] }); }, [sx, sy, 50, 50]);
    /* each label's line starts only when its object is clear, moves with it and fades with its label */
    const named = (id, y, a, x, fit, bg) => A(a, () => { const to = [x, y]; line([[lx - 22, y], to], 4, C.off); K.log({ k: "pointer", id, a: K.alpha(), to: K.pt(...to), target: id, group: id }); rows(fit, lx, y, C.off, { id, align: "left", group: id, bg }); });
    named("signal", sy, seen(t, Math.max(p.signal.t, s.show + 0.42)), sx + 46, fs, DARK);
    named("receptor", my + 140, seen(t, Math.max(p.receptor.t, s.show + 0.42)), cx + 76, fr, IN);
    rows(fn, 0, h / 2 - 42, C.off, { id: "illustration", bg: IN });
  } };
};

/* ---------- 7. two things shown exactly equal: same size, height, colour, time and movement */
P.compare = (s, Z) => {
  const { left, right, same } = s.props, L = panel(s, Z, { heads: [body(same, { lines: 2 })], h: Z.wide ? 700 : 720, min: 520 }), { w, h } = L.box, dx = w / 4, lw = w / 2 - 70;
  const fit = [left, right].map(x => inner(x.label.text, lw, 3, [Z.wide ? 54 : 48, 40])), size = Math.min(...fit.map(f => f.size)), f = [left, right].map(x => inner(x.label.text, lw, 3, [size, size])), n = inner("Shown side by side, not ranked", w - 90, 1, [40, 40]);
  const R = Math.min(Z.wide ? 190 : 168, (h - high(f) - 210) / 2.18), free = h - 2.18 * R - high(f) - 116, y = -h / 2 + free * 0.42 + 1.09 * R;
  const t0 = Math.min(left.label.t, right.label.t);
  return { ...L, fits: L.fits && fit.every(q => q.ok) && f.every(q => q.ok) && R >= 95, hero: null, events: [ev(t0, "reveal"), ...texts(same)], inner(t) {
    const v = seen(t, t0); rr(-2, -h / 2 + 46, 4, h - 160, 2); fill("#2f6a80");
    [left, right].forEach((x, i) => { const X = i ? dx : -dx; port(x.subject, t, X, y, R, v, { id: `side${i}`, pair: "compare" }); A(v, () => { K.log({ k: "pair", id: "compare", i, a: K.alpha(), y: K.pt(X, y)[1], size: f[i].size, r: R * K.scaleNow() }); rows(f[i], X, y + 1.09 * R + free * 0.25 + high(f) / 2, C.off, { id: `side${i}t`, group: "pair" }); }); });
    rows(n, 0, h / 2 - 46, C.mint, { id: "not-ranked" });
  } };
};

/* ---------- 8. one number or range, with what it measures */
P.number = (s, Z) => {
  const p = s.props, L = heroStack(s, Z, [body(p.measure && { ...p.measure, t: s.show }, { lines: 4, sizes: Z.wide ? [64, 42] : [62, 44] }), tag(p.group, 0, { lines: 3 }), tag(p.period, 1)], { looks: Z.wide ? (s.flip ? ["left", "right"] : ["right", "left"]) : s.flip ? ["below", "above"] : ["above", "below"], maxR: 370 }), R = L.box.r;
  const q = /^(about|around|roughly|nearly|almost|up to|at least|at most|more than|less than|fewer than|over|under|only|just) (.+)$/i.exec(p.value.text), fp = q && K.fit(q[1], R, 1, [Math.min(84, R * 0.24), 50], 800), up = fp ? fp.size * 0.6 : 0;
  let f; for (let top = 190; top >= 80; top -= 10) { f = K.fit(q ? q[2] : p.value.text, R * 1.55, 3, [top, 70], 800); if (f.rows.length * f.size * 1.18 + 2 * up < R * 1.45) break; }
  return { ...L, fits: L.fits && f.ok && (!fp || fp.ok) && f.rows.length * f.size * 1.18 + 2 * up < R * 1.5, hero: null, wait: p.value.t - 0.08, events: [ev(p.value.t, "reveal", 0.9), ...texts(p.group, p.period)], inner(t) {
    const v = seen(t, p.value.t, 0.3), k = back((t - p.value.t) / 0.5, 1.2);
    A(v, () => at(0, 0, 0.9 + 0.1 * k, 0, () => { if (fp) rows(fp, 0, up - f.rows.length * f.size * 0.59 - fp.size * 0.5, C.off, { id: "value-about", role: "value", weight: 800, group: "value" }); rows(f, 0, up, C.hi, { id: p.value.key, role: "value", weight: 800, group: "value" }); }));
    const y = up + f.rows.length * f.size * 0.59 + 30, u = pr(t, p.value.t + 0.2, 0.6); if (u > 0) line([[-110 * u, y], [110 * u, y]], 10, C.blue);
  } };
};

/* ---------- 9. a chart of the script's own numbers. Every bar starts at 0 and shares one axis */
P.chart = (s, Z) => {
  const p = s.props, n = p.bars.length, L = panel(s, Z, { heads: [body({ ...p.title, t: s.show }, { lines: 3, sizes: Z.wide ? [56, 42] : [56, 44] })], h: Z.wide ? 190 * n + 170 : 235 * n + (p.group ? 190 : 130), min: 110 * n + 120 }), { w, h } = L.box;
  const lf = p.bars.map(b => inner(b.label.text, Z.wide ? 420 : w - 120, 2, [Z.wide ? 50 : 48, 40])), vf = p.bars.map(b => inner(b.value.text, Z.wide ? 420 : 380, 1, [60, 40], 800)), lw = Z.wide ? Math.max(...lf.map(f => f.w)) + 40 : 0, vw = Math.max(...vf.map(f => f.w)) + 36;
  const gf = p.group && inner(p.group.text, w - 120, 2, [40, 40]), foot = 64 + (gf ? gf.rows.length * 48 + 12 : 0), x0 = -w / 2 + 64 + lw, x1 = w / 2 - 56 - vw, max = Math.max(...p.bars.map(b => b.value.hi)), top = -h / 2 + 44, rowH = (h - 44 - foot - 24) / n, bh = Z.wide ? Math.min(96, rowH * 0.6) : Math.min(96, rowH - 90), axis = top + rowH * n + 6;
  const px = v => (x1 - x0) * v / max;
  return { ...L, fits: L.fits && [...lf, ...vf, ...(gf ? [gf] : [])].every(q => q.ok) && bh >= 34 && x1 - x0 > 260, hero: null, dim: 1, events: [ev(s.show, "reveal"), ...p.bars.map((b, i) => ev(b.value.t, "change", i === 0 ? 0.6 : 0.8))], inner(t) {
    line([[x0, top - 6], [x0, axis]], 5, C.mint); line([[x0, axis], [x1 + 16, axis]], 5, C.mint);
    K.text("0", x0, axis + 34, 40, C.mint, { bg: DARK, on: "carrier", role: "inner", id: "axis0" });
    if (p.unit) K.text(p.unit, x1 + 16, axis + 34, 40, C.mint, { bg: DARK, on: "carrier", role: "inner", id: "axis-unit", align: "right" });
    p.bars.forEach((b, i) => {
      const y = top + rowH * i, by = Z.wide ? y + (rowH - bh) / 2 : y + 70, g = pr(t, b.value.t - 0.1, 0.7), v = seen(t, Math.min(b.label.t, b.value.t), 0.28), lo = px(b.value.lo) * g, hi = px(b.value.hi) * g, range = b.value.hi > b.value.lo;
      A(v, () => Z.wide ? rows(lf[i], x0 - 26, by + bh / 2, C.off, { id: `bar${i}l`, align: "right" }) : rows(lf[i], x0 + 8, y + 34, C.off, { id: `bar${i}l`, align: "left" }));
      if (g <= 0) return;
      K.ctx.save(); K.ctx.globalAlpha *= clamp(g * 12);
      K.log({ k: "bar", id: `bar${i}`, a: K.alpha(), from: K.pt(x0, by)[0], len: hi * K.scaleNow(), value: b.value.hi, low: b.value.lo, lowLen: lo * K.scaleNow(), done: g >= 1, unit: b.value.unit });
      K.shaded(() => rr(x0 + 2, by, Math.max(6, lo), bh, [0, 12, 12, 0]), BAR[i % 2], i % 2 ? "#4f7f2a" : "#0d5f82", 0, 9, 0.5, 0.2);
      if (range) { rr(x0 + lo, by + 5, Math.max(0, hi - lo), bh - 10, [0, 12, 12, 0]); fill(BAR[i % 2], 0.42); K.ctx.save(); K.ctx.setLineDash([9, 8]); K.ctx.strokeStyle = C.off; K.ctx.lineWidth = 3; K.ctx.stroke(); K.ctx.restore(); }
      K.ctx.restore();
      A(pr(t, b.value.t + 0.5, 0.3), () => K.text(vf[i].rows[0], x0 + hi + 26, by + bh / 2, vf[i].size, C.off, { weight: 800, bg: DARK, on: "carrier", role: "value", id: `bar${i}v`, align: "left" }));
    });
    if (gf) A(seen(t, p.group.t), () => rows(gf, 0, h / 2 - 30 - gf.rows.length * 24, C.off, { id: "chart-group" }));
  } };
};

/* ---------- 10. an order in time. Equal spacing, and it says so */
P.timeline = (s, Z) => {
  const pts = s.props.points, n = pts.length, L = panel(s, Z, { h: Z.wide ? 740 : 300 * n + 160, min: Z.wide ? 500 : 190 * n + 90 }), { w, h } = L.box, note = inner("Not to scale", w - 100, 1, [40, 40]);
  const sp = i => Z.wide ? [((i + 0.5) / n - 0.5) * (w - 50), -h / 2 + (h - 100) / 2 + 10] : [-w / 2 + 96, lerp(-h / 2 + 150, h / 2 - 220, i / (n - 1))];
  let f; for (let top = 64; top >= 40; top -= 4) { f = pts.map(x => inner(x.text, Z.wide ? (w - 50) / n - 50 : w - 250, 4, [top, 40])); if (high(f) < (Z.wide ? (h - 100) / 2 - 96 : (h - 370) / (n - 1) - 24)) break; }
  const where = t => { let v = 0; for (let i = 1; i < n; i++) v += pr(t, pts[i].t - 0.55, 0.7); return v; };
  return { ...L, fits: L.fits && f.every(q => q.ok) && high(f) < (Z.wide ? (h - 100) / 2 - 90 : (h - 370) / (n - 1) - 10), hero: null, events: pts.map((x, i) => ev(x.t, i ? "move" : "reveal", 0.6)), inner(t) {
    const u = where(t); K.log({ k: "state", id: "point", v: Math.round(u) });
    const a = sp(0), b = sp(n - 1), q = u / (n - 1), X = lerp(a[0], b[0], q), Y = lerp(a[1], b[1], q);
    line([a, b], 14, "#22566c"); line([a, [X, Y]], 14, C.blue);
    pts.forEach((x, i) => { const [x0, y0] = sp(i), on = sm((u - i + 0.12) / 0.12); circ(x0, y0, 30); fill("#3b7488"); circ(x0, y0, 30 * on); fill(BAR[i % 4]); circ(x0, y0, 12); fill(DARK); });
    K.ball(X, Y, 20, C.off, "#93a7ae");
    pts.forEach((x, i) => { const [x0, y0] = sp(i); A(seen(t, x.t), () => Z.wide ? rows(f[i], x0, y0 + (i % 2 ? 1 : -1) * (72 + f[i].rows.length * f[i].size * 0.59), C.off, { id: `point${i}` }) : rows(f[i], x0 + 78, y0, C.off, { id: `point${i}`, align: "left" })); });
    rows(note, 0, h / 2 - 52, C.mint, { id: "not-to-scale" });
  } };
};

/* ---------- 11. a checklist: each tick lands as it is said. 22. a recap: cards that light up one by one */
function list(s, Z, items, cards) {
  const n = items.length, grid = cards && Z.wide && n > 2, L = panel(s, Z, { heads: [body(s.props.title, { lines: 2 })], h: grid ? 640 : (Z.wide ? 190 : 235) * n + 70, w: Z.wide && !grid ? 1360 : undefined, min: grid ? 420 : 118 * n + 40 }), { w, h } = L.box;
  const cols = grid ? 2 : 1, rowsN = Math.ceil(n / cols), cw = (w - 70 - 30 * (cols - 1)) / cols, rh = (h - 70) / rowsN, tw = cw - (cards ? 130 : 160);
  const fit = items.map(x => inner(x.text, tw, 3, [Z.wide ? 62 : 64, 40])), f = fit.map((q, i) => inner(items[i].text, tw, 3, [Math.min(...fit.map(z => z.size)), 40]));
  const pos = i => [-w / 2 + 35 + (i % cols) * (cw + 30), -h / 2 + 35 + Math.floor(i / cols) * rh];
  return { ...L, fits: L.fits && f.every(q => q.ok && q.rows.length * q.size * 1.18 < rh - 16), hero: null, events: items.map(x => ev(x.t, "reveal", 0.55)), inner(t) {
    items.forEach((x, i) => {
      const [x0, y0] = pos(i), my = y0 + rh / 2, v = seen(t, x.t), tick = pr(t, x.t + 0.12, 0.4);
      if (cards) {
        rr(x0, y0 + 8, cw, rh - 16, 26); fill("#0f3d55"); A(v, () => { rr(x0, y0 + 8, cw, rh - 16, 26); fill("#164f69"); rr(x0, y0 + 8, 14, rh - 16, [26, 0, 0, 26]); fill(BAR[i % 4]); circ(x0 + 62, my, 17); fill(BAR[i % 4]); rows(f[i], x0 + 104, my, C.off, { id: `item${i}`, align: "left", bg: "#164f69" }); });
      } else {
        if (i) { rr(x0, y0 - 2, cw, 3, 1.5); fill("#22566c"); }
        circ(x0 + 62, my, 40); fill("#184c63"); circ(x0 + 62, my, 40 * back((t - x.t) / 0.4, 1.2) * (t > x.t ? 1 : 0)); fill(C.green);
        if (tick > 0) { const a = [x0 + 43, my + 2], b = [x0 + 57, my + 17], c = [x0 + 83, my - 16], q = tick * 2; line(q < 1 ? [a, [lerp(a[0], b[0], q), lerp(a[1], b[1], q)]] : [a, b, [lerp(b[0], c[0], q - 1), lerp(b[1], c[1], q - 1)]], 10, C.ink); }
        A(v, () => rows(f[i], x0 + 136, my, C.off, { id: `item${i}`, align: "left" }));
      }
    });
  } };
}
P.checklist = (s, Z) => list(s, Z, s.props.items, false);
P.recap = (s, Z) => list(s, Z, s.props.items, true);

/* ---------- 12. a claim and its correction. The correction is bigger and brighter, and stays at least as long */
P.correction = (s, Z) => {
  const { claim, correction } = s.props, L = panel(s, Z, { h: Z.wide ? 660 : 860, min: Z.wide ? 560 : 640, w: Z.wide ? 1500 : undefined }), { w, h } = L.box, pad = 40;
  const cw = Z.wide ? w * 0.36 : w - 2 * pad, ch = Z.wide ? h - 2 * pad : h * 0.31, kw = Z.wide ? w - cw - 3 * pad : w - 2 * pad, kh = Z.wide ? h - 2 * pad : h - ch - 3 * pad;
  const a = { x: -w / 2 + pad, y: -h / 2 + pad }, b = Z.wide ? { x: a.x + cw + pad, y: a.y } : { x: a.x, y: a.y + ch + pad };
  const fk = K.fit(correction.text, kw - 90, Z.wide ? 5 : 5, [Z.wide ? 74 : 70, 48], 800), fc = inner(claim.text, cw - 70, Z.wide ? 6 : 3, [Math.min(50, fk.size - 6), 40]);
  return { ...L, fits: L.fits && fk.ok && fc.ok && fk.rows.length * fk.size * 1.18 < kh - 110 && fc.rows.length * fc.size * 1.18 < ch - 100, hero: null, events: [ev(claim.t, "reveal", 0.5), ev(correction.t, "change", 0.9)], inner(t) {
    const v = seen(t, claim.t), c = seen(t, correction.t - 0.1, 0.3), dim = 1 - 0.35 * c;
    A(dim, () => { rr(a.x, a.y, cw, ch, 30); fill("#123f56"); K.ctx.strokeStyle = "#4c7187"; K.ctx.lineWidth = 4; K.ctx.stroke(); K.text("The claim", a.x + cw / 2, a.y + 46, 40, "#b9d3dc", { bg: "#123f56", on: "carrier", role: "inner", id: "claim-head" }); A(v, () => rows(fc, a.x + cw / 2, a.y + ch / 2 + 28, "#d7e5ea", { id: "claim", role: "claim", bg: "#123f56" })); });
    rr(b.x, b.y, kw, kh, 30); fill("#0f3a50"); K.ctx.save(); K.ctx.setLineDash([14, 14]); K.ctx.strokeStyle = "#2f6a80"; K.ctx.lineWidth = 4; K.ctx.stroke(); K.ctx.restore();
    G(c, () => at(b.x + kw / 2, b.y + kh / 2, 0.95 + 0.05 * c, 0, () => { K.shaded(() => rr(-kw / 2, -kh / 2, kw, kh, 30), C.off, "#b9cacf", 10, 10, 0.5, 0); rr(-kw / 2, -kh / 2 + 34, 14, kh - 68, 7); fill(C.green); K.text("The correction", 0, -kh / 2 + 56, 44, "#2c6b1f", { bg: C.off, on: "carrier", role: "inner", id: "correction-head", weight: 800 }); rows(fk, 0, 32, C.ink, { id: "correction", role: "correction", bg: C.off, weight: 800 }); }));
  } };
};

/* ---------- 13. food or drink: one to three things from the fixed list */
P.food = (s, Z) => {
  const it = s.props.items, n = it.length;
  if (n === 1) { const L0 = heroStack(s, Z, [title(it[0].label, null, { sizes: Z.wide ? [84, 48] : [84, 50] })]); return { ...L0, hero: { ...L0.hero, name: it[0].object }, events: [ev(it[0].label.t)] }; }
  const L = panel(s, Z, { h: Z.wide ? 690 : 400 * n + 30, min: Z.wide ? 540 : 230 * n }), { w, h } = L.box, R0 = Math.min(150, (h - 40) / n / 2 - 18), f = it.map(x => Z.wide ? inner(x.label.text, (w - 60) / n - 60, 2, [62, 40]) : inner(x.label.text, w - 2 * R0 - 140, 4, [62, 40]));
  const R = Z.wide ? Math.min(190, (h - high(f) - 130) / 2.18) : R0, gap = (h - 2.18 * R - high(f)) / 3;
  const pos = i => Z.wide ? [((i + 0.5) / n - 0.5) * (w - 60), -h / 2 + gap + 1.09 * R] : [-w / 2 + R + 54, -h / 2 + 20 + (h - 40) / n * (i + 0.5)];
  return { ...L, fits: L.fits && f.every(q => q.ok), hero: null, events: it.map(x => ev(x.label.t)), inner(t) {
    it.forEach((x, i) => { const [X, Y] = pos(i), v = seen(t, x.label.t); port(x.object, t, X, Y, R, 1, { id: `food${i}`, lit: v }); A(v, () => Z.wide ? rows(f[i], X, Y + 1.09 * R + gap + high(f) / 2, C.off, { id: `food${i}t` }) : rows(f[i], X + R + 40, Y, C.off, { id: `food${i}t`, align: "left" })); });
  } };
};

/* ---------- the remaining parts: one subject with its own words and rules */
const one = (name, blocks, o = {}) => (s, Z) => { const p = s.props, b = blocks(p, Z).filter(Boolean), nm = typeof name === "function" ? name(p, s) : name, L = heroStack(s, Z, b, { ...o, name: nm }); return { ...L, hero: { k: o.k, ...L.hero, name: nm }, tilt: o.tilt ? o.tilt(p) : null, events: b.map((x, i) => ev(x.t, i ? "label" : "reveal", i ? 0.45 : 0.6)) }; };
P.calendar = one(p => p.object, p => [title(p.time, null, { color: C.hi }), body(p.text)]);
P.medicine = one((p, s) => s.form, p => [title(p.name, null, { lines: 2 }), tag(p.text, 0, { lines: 3 }), tag(p.also, 1, { lines: 3 })], { k: 0.92, plain: true });
P.ask = one(p => p.object, p => [tag(p.who, 1), title(p.question, p.highlight, { sizes: [80, 46], lines: 4 })]);
/* the cause shows first, whatever order it's spoken in. Nothing else shows until all of it does (see drawStack).
   If it's spoken later, it turns yellow then, like the captions */
const causeFirst = (cause, ...rest) => { const list = rest.filter(Boolean), other = Math.min(...list.map(b => b.t)), late = cause.t > other; return [{ ...cause, t: late ? other - 0.02 : cause.t, lit: late ? cause.t : null, cause: true }, ...list.map(b => ({ ...b, after: true }))]; };
P.warning = one(p => p.subject, p => causeFirst(title(p.cause, null, { sizes: [78, 46], lines: 4 }), body(p.effect, { color: C.hi, lines: 4 }), tag(p.action, 1, { lines: 3 })), { tilt: p => [(p.effect || p.cause).t + 0.1, p.action?.t ?? 1e9] });
P["urgent-help"] = one("phone", p => causeFirst(body(p.sign, { lines: 5, sizes: [58, 42] }), title(p.action, null, { sizes: [72, 46], lines: 4, color: C.hi })));
P.source = one(p => p.object, p => [tag(p.source, 0), body(p.text, { lines: 5 })]);
P.advice = one(p => p.subject, p => [title(p.text, null, { sizes: [82, 52], lines: 4 })]);
P.chapter = one(p => p.subject, p => [title(p.title, p.highlight, { sizes: [108, 60] })], { k: 1.06 });

/* ---------- drawing the text blocks */
function tagBlock(b, a, dx) {                              // off-white luggage tag with a punched hole: box, badge and words fade as one
  const fs = b.size, w = b.boxW, h = b.h, cx = b.align === "left" ? b.x + w / 2 : b.x;
  G(a, () => at(cx + dx, b.y, 1, 0, () => {
    K.ctx.save(); K.ctx.shadowColor = "rgba(0,12,20,.4)"; K.ctx.shadowBlur = 14; K.ctx.shadowOffsetX = 4; K.ctx.shadowOffsetY = 5; rr(-w / 2, -h / 2, w, h, 18); K.ctx.fillStyle = C.off; K.ctx.fill(); K.ctx.restore();
    rr(w / 2 - 13, -h / 2, 13, h, [0, 18, 18, 0]); fill(b.bar || C.blue);
    const hx = -w / 2 + fs * 0.72; circ(hx, 0, fs * (b.badge ? 0.42 : 0.2)); fill("#173949");
    if (b.badge) K.text(b.badge, hx, fs * 0.03, fs * 0.62, C.off, { weight: 800, quiet: true });
    K.log({ k: "tag", id: b.id, group: b.id, on: b.on || null, a: K.alpha(), ...K.box(-w / 2, -h / 2, w, h) });
    b.rows.forEach((r, i) => K.text(r, -w / 2 + fs * 1.3, fs * 0.04 + (i - (b.rows.length - 1) / 2) * fs * 1.2, fs, C.ink, { align: "left", bg: C.off, id: `${b.id}#${i}`, role: "tag", on: b.on, group: b.id }));
  }), [cx, b.y, w / 2 + 30, h / 2 + 30]);
}
/* which words of a title are highlighted: the first place the highlight phrase appears */
function marks(b) {
  if (!b.hi) return null; const w = b.rows.join(" ").split(" "), q = b.hi.split(" "), n = x => x.toLowerCase().replace(/[^a-z0-9%]/g, "");
  for (let i = 0; i + q.length <= w.length; i++) if (q.every((x, j) => n(x) === n(w[i + j]))) return [i, i + q.length]; return null;
}
const blend = (a, b, k) => "#" + [1, 3, 5].map(i => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), k)).toString(16).padStart(2, "0")).join("");
function titleBlock(b, t, t0, out) {
  const lh = b.size * 1.12, hl = marks(b), lit = b.lit ? pr(t, b.lit, 0.4) : 0; let wi = 0;
  if (b.lit) K.log({ k: "state", id: `${b.id} lit`, v: lit > 0.5 ? 1 : 0 });
  b.rows.forEach((r, i) => {
    const a = Math.min(pr(t, t0 + 0.05 * i, 0.3), out), y = b.y + (i - (b.rows.length - 1) / 2) * lh + (1 - pr(t, t0 + 0.05 * i, 0.3)) * 16, words = r.split(" "), first = wi; wi += words.length;
    if (a <= 0.004) return;
    const parts = []; words.forEach((w, j) => { const on = hl && first + j >= hl[0] && first + j < hl[1], last = parts.at(-1); if (last && last.on === on) last.s += " " + w; else parts.push({ s: w, on }); });
    const space = K.textW(" ", b.size, b.weight), widths = parts.map(q => K.textW(q.s, b.size, b.weight)), total = widths.reduce((x, y2) => x + y2, 0) + space * (parts.length - 1);
    let x = b.align === "left" ? b.x : b.x - total / 2; const col = lit ? blend(b.color || C.off, C.hi, lit) : b.color || C.off;
    A(a, () => {
      K.log({ k: "text", s: r, id: `${b.id}#${i}`, role: "title", size: b.size * K.scaleNow(), a: K.alpha(), color: col, bg: b.bg || null, on: b.on || null, group: null, ...K.box(x, y - b.size * 0.42, total, b.size * 0.84) });
      if (K.onText && !K.ctx.dry && !b.bg) K.onText(K.ctx, K.box(x, y - b.size * 0.42, total, b.size * 0.84), r, col, b.size);
      parts.forEach((q, j) => { K.text(q.s, x, y, b.size, q.on ? C.hi : col, { weight: b.weight, align: "left", quiet: true, shadow: true }); x += widths[j] + space; });
    });
  });
}
K.drawStack = (L, t, s, out) => { let whole = 0; for (const b0 of L.stack) { const b = L.stackIn ? { ...b0, on: "carrier", bg: DARK } : b0; const t0 = Math.max(b.t ?? s.show, s.show, b.after ? whole : -9); if (b.cause) whole = t0 + 0.3 + 0.05 * b.rows.length; if (b.k === "tag") tagBlock(b, Math.min(pr(t, t0, 0.28), out), (1 - pr(t, t0, 0.28)) * -14); else titleBlock(b, t, t0, out); } };
})();
