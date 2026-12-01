/* Puts a whole video together: shots, the carrier that moves through every change, camera, limits, logo and captions.
 * The carrier is one solid object (a round window or a panel). It changes place and shape between shots and is never off screen.
 * Around each change: the old picture leaves, then its limits, then the new limits arrive, then the new picture. */
(() => {
const { C, clamp, lerp, sm, pr, cyc, A, G, at, circ, fill, rr, line, TAU } = K;
const LOW = 0.905;                                         // the carrier's smaller size; a push from here to 1 is a clear, 10% change
const LEAD = 0.08;                                         // captions and labels lead the voice by this much
let plan = null, shots = [], joins = [], notes = [], caps = [], logo = null, cards = new Map();

/* ---------- limits */
function noteRows(limits, wide) { const size = wide ? 34 : 36, out = []; for (const l of limits) out.push(...K.fit(l, wide ? 1180 : 812, 9, [size, size]).rows); return out; }
const noteBox = (rows, wide) => { const lh = wide ? 44 : 46, size = wide ? 34 : 36, h = rows.length * lh + 14, w = Math.max(...rows.map(r => K.textW(r, size))) + 48, bottom = wide ? 924 : 1398; return { x: wide ? 960 : 500, y: bottom - h / 2, w, h, size, lh }; };

/* compositions take turns, starting from a different one in each video, so neighbours differ */
function looks(i, wide, seed) {
  const all = wide ? ["right", "corner", "left", "middle", "band"] : ["below", "side", "above", "card"], n = all.length, step = wide ? 2 : 1, a = (seed % n + i * step) % n;
  return all.map((_, k) => all[(a + k) % n]);
}
/* ---------- plan the whole timeline once */
K.setup = p => {
  plan = p; K.T = p.T; K.W = p.W; K.H = p.H; cards = new Map();
  const wide = p.W > p.H, R = K.rng(p.seed), styleStart = Math.floor(R() * 3), theta0 = R() * TAU, flipStart = R() < 0.5;
  shots = p.shots.map((s, i) => ({ ...s, i, flip: (i % 2 === 1) !== flipStart, looks: looks(i, wide, p.seed), style: (styleStart + i + Math.floor(i / 3)) % 3, rows: noteRows(s.limits, wide), key: s.limits.join("|") }));
  const join = (a, b, B, loop) => {
    /* old words and picture leave, limits change if they must, the carrier travels, then the new words arrive in clear space */
    const swap = a.key !== b.key, early = loop ? 0 : clamp(b.pause - 0.12, 0, b.part === "advice" ? 0.36 : 0.22), j = { a, b, B, swap, loop };
    const edge = (q, sx, sy) => [q.x + sx * q.w / 2, q.y + sy * q.h / 2], far = a.L && b.L ? Math.max(...[-1, 1].flatMap(s => [Math.abs(edge(a.L.box, s, 0)[0] - edge(b.L.box, s, 0)[0]), Math.abs(edge(a.L.box, 0, s)[1] - edge(b.L.box, 0, s)[1])])) : 0;
    const more = loop || a.form || b.form ? 0 : clamp((far - 420) / 2600, 0, 0.2);   // longer journeys take longer, so nothing races past
    const lay = out0 => {
      j.out0 = out0; j.out1 = out0 + (loop ? 0.15 : 0.18); let c = j.out1 + 0.01; delete j.oldNote; delete j.newNote;
      if (swap && a.rows.length) { j.oldNote = c; c += 0.15; } if (swap && b.rows.length) { j.newNote = c; c += 0.17; }
      j.m0 = a.form ? j.out1 + 0.01 : j.out1 - 0.05; j.m1 = j.m0 + (loop ? 0.37 : 0.44) + more; j.in0 = Math.max(j.m0 + (loop ? 0.3 : 0.37) + more, swap ? c + 0.01 : 0, b.form ? j.m1 + 0.01 : 0); j.in1 = j.in0 + (loop ? 0.21 : 0.24);
    };
    lay(0); lay(loop ? B - 0.03 - j.in1 : B + 0.3 - early - j.in1);
    j.sw = loop ? B - 0.28 : B;                            // when the same picture is on both sides, the new shot takes it over here
    return j;
  };
  for (const s of shots) { s.note = s.rows.length ? noteBox(s.rows, wide) : null; s.raw = s.props; }
  for (let pass = 0; pass < 2; pass++) {                   // the first layout shows how far the carrier goes; the second uses the final times
    joins = shots.slice(1).map((s, i) => join(shots[i], s, s.t0, false)); if (p.loop) joins.push(join(shots.at(-1), shots[0], p.T, true));
    shots.forEach(arrange);
  }
  function arrange(s, i) {
    const before = joins[i - 1], after = joins[i];
    s.show = i ? before.in0 : -9; s.hide = after ? after.out0 : p.T + 9; s.gone = after ? after.out1 : p.T + 9; s.full = i ? before.in1 : 0;
    const near = [s, shots[i - 1] || (p.loop && shots.at(-1)), shots[i + 1] || (p.loop && shots[0])].filter(q => q && q.note).map(q => q.note.y - q.note.h / 2 - (wide ? 34 : 38));   // neighbours' limits keep their space too
    s.Z = { wide, top: wide ? 122 : 226, bottom: Math.min(wide ? 890 : 1368, ...near) };
    const tidy = o => { if (Array.isArray(o)) return o.map(tidy); if (o && typeof o === "object") { if (typeof o.text === "string" && "t" in o) { const need = Math.max(1, 0.15 + 0.23 * o.text.split(" ").length) + 0.42, said = o.t - LEAD, latest = Math.max(said - 0.9, Math.min(said, s.hide - need));   // up to 0.9 s early, if that's what it takes to read it
      return { ...o, t: i ? (o.t < s.t0 + 0.7 ? s.show : Math.max(latest, s.show)) : o.key === "props.title" || o.key === "props.text" ? -1 : Math.max(latest, 0.35) }; }
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, tidy(v)])); } return o; };
    s.props = tidy(s.raw); s.L = K.PARTS[s.part](s, s.Z); s.hero = s.L.hero; s.calm = s.care !== "none"; s.steady = s.care === "breathing" || s.hero?.name === "lungs";   // steady: nothing that could look like a breath
    if (i && s.hero && s.L.stack.length) {                 // a picture doesn't wait alone for long: its first words may arrive up to 1.8 s early
      const t = Math.min(...s.L.stack.map(b => b.t)); if (t - s.show < 1.8) { for (const b of s.L.stack) if (b.t === t) b.t = s.show; for (const e of s.L.events) if (e.t === t) e.t = s.show; }
    }
    s.fits = s.L.fits && s.rows.length <= (wide ? 3 : 4);
    for (const b of s.L.stack) if (i === 0 && (b.k === "title")) b.t = -1;                                   // the first frame is complete
    /* fill long gaps with a clear camera push or pull, on a word where possible */
    const ev = s.L.events.map(e => ({ ...e, t: Math.max(e.t, i ? s.t0 : 0) })).filter(e => e.t < s.hide).sort((a, b) => a.t - b.t), marks = [i ? s.t0 : 0, ...ev.map(e => e.t), s.t1]; s.frames = i ? [] : [0.04];
    if (!s.form) for (let k = 1; k < marks.length; k++) {
      const g = marks[k] - marks[k - 1], n = Math.ceil(g / 2.65) - 1;
      for (let q = 1; q <= n; q++) { const want = marks[k - 1] + g * q / (n + 1) - 0.35, near = s.words.reduce((m, w) => (Math.abs(w - want) < Math.abs(m - want) ? w : m), 1e9), t = Math.abs(near - want) < 0.3 ? near : want; if (t > (s.frames.at(-1) ?? -9) + 1.3 && t < s.hide - 0.55) s.frames.push(t); }
    }
    s.events = [...ev.map(e => ({ ...e, shot: i })), ...(s.peak === null ? [] : [{ t: s.peak, kind: "peak", weight: 1, shot: i }]), ...s.frames.map(t => ({ t, kind: "move", weight: 0.3, shot: i, frame: true }))].sort((a, b) => a.t - b.t);
  }
  for (const j of joins) j.same = !j.swap && !!j.a.hero && !!j.b.hero && j.a.hero.name === j.b.hero.name && !j.a.form && !j.b.form;
  notes = [];                                              // one box per run of shots with the same limits
  shots.forEach((s, i) => {
    if (!s.rows.length) return; const last = notes.at(-1), before = joins[i - 1];
    if (last && last.end === i - 1 && !before.swap) last.end = i; else notes.push({ start: i, end: i, rows: s.rows, box: s.note });
  });
  for (const n of notes) { n.in = n.start ? joins[n.start - 1].newNote : -9; n.out = joins[n.end] ? joins[n.end].swap ? joins[n.end].oldNote : 1e9 : 1e9; }
  if (p.loop && joins.at(-1).newNote !== undefined) notes.push({ rows: shots[0].rows, box: shots[0].note, in: joins.at(-1).newNote, out: 1e9 });
  /* camera: one stop per shot. A Short's camera goes once around a closed shape, so its end meets its start */
  const step = wide ? 720 : 620, nj = joins.length; let x = 0, y = 0; const stops = [[0, 0]];
  joins.forEach((j, i) => { const th = p.loop ? theta0 + TAU * i / Math.max(2, nj) : theta0 + i * 2.17; x += Math.cos(th) * step; y += Math.sin(th) * step; stops.push([x, y]); });
  K.stops = stops; K.prepareBackdrop({ ...p, rooms: nj + 1 });
  caps = p.captions.map((c, i) => { const n = p.captions[i + 1], on = c.words[0].start - LEAD, end = c.words.at(-1).end; let off = end + 0.25; if (n) { const next = n.words[0].start - LEAD; if (next - off < 0.34) off = next; } return { ...c, i, on: Math.max(0, on), off: p.loop ? Math.min(off, p.T - 0.05) : off }; });
  if (!K.ctx.dry) for (const s of shots) if (s.hero && !K.ART[s.hero.name]) throw new Error("unknown subject");
  return { shots: shots.map(s => ({ id: s.id, part: s.part, t0: s.t0, t1: s.t1, show: s.show, full: s.full, hide: s.hide, gone: s.gone, fits: s.fits, calm: s.calm, events: s.events })), joins: joins.map(j => ({ B: j.B, out0: j.out0, in1: j.in1, loop: j.loop, swap: j.swap })) };
};

/* ---------- where things are */
const steady = x => { x = clamp(x); const a = 0.3, v = 1 / (1 - a); return x < a ? v * x * x / (2 * a) : x > 1 - a ? 1 - v * (1 - x) * (1 - x) / (2 * a) : v * (x - a / 2); };   // soft start and stop, even speed between
const bump = u => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 2);
function pose(s, t) {                                      // the carrier for one shot
  let z = LOW, up = false; for (const f of s.frames) { const q = pr(t, f, s.calm ? 1.2 : 0.8); z = lerp(z, up ? LOW : 1, q); up = !up; }
  const slide = s.steady ? 46 * (z - LOW) / (1 - LOW) * (s.L.box.x > K.W / 2 ? 1 : -1) : 0; if (s.steady) z = LOW;   // a zoom could look like breathing, so the camera slides instead
  const b = s.L.box, still = s.form ? 0 : 1, big = b.w > b.h * 1.02 || b.r < b.h / 2 - 1;
  if (still && !s.calm && !s.steady) for (const e of s.events) if (!e.frame) z += 0.014 * e.weight * bump((t - e.t) / 0.5);
  return { x: b.x + slide + still * (big ? 4 : 9) * cyc(t, 6.4, s.i * 0.17), y: b.y + still * (big ? 5 : 9) * cyc(t, 5.1, s.i * 0.29), w: b.w, h: b.h, r: b.r, z };
}
function carrier(t) {                                      // the one carrier: its pose, and how much it looks like each shot's own style
  let busy = 0, g = pose(shots[0], t), mix = [[shots[0], 1]], cur = shots[0];
  for (const j of joins) {
    if (t < j.m0) break;
    const q = steady((t - j.m0) / (j.m1 - j.m0)), to = pose(j.b, j.loop ? t - K.T : t), bend = Math.sin(Math.PI * q) * (j.b.i % 2 ? 46 : -46), from = g, dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy) || 1;
    g = {}; for (const k of ["x", "y", "w", "h", "r", "z"]) g[k] = lerp(from[k], to[k], q);
    g.r = Math.min(g.r, g.w / 2, g.h / 2); g.x += -dy / d * bend * Math.min(1, d / 300); g.y += dx / d * bend * Math.min(1, d / 300); g.z *= 1 - 0.06 * Math.sin(Math.PI * q);
    mix = q >= 1 ? [[j.b, 1]] : [...mix.map(([s, v]) => [s, v * (1 - q)]), [j.b, q]]; if (q > 0.5) cur = j.b; 
  }
  for (const j of joins) busy = Math.max(busy, Math.min(pr(t, j.m0 - 0.15, 0.15), 1 - pr(t, j.m1 - 0.03, 0.15)));   // the edge dots are hidden before it moves and return as it stops
  return { ...g, mix, cur, busy };
}
function camera(t) {
  let x = 0, y = 0; const rooms = [], w = joins.map(j => sm((t - (j.m0 - 0.1)) / (j.m1 - j.m0 + 0.2)));
  if (plan.loop && joins.length) { const j = joins.at(-1); w[w.length - 1] = sm((t - (j.m0 - 0.45)) / (K.T - j.m0 + 0.45)); }
  joins.forEach((j, i) => { x += (K.stops[i + 1][0] - K.stops[i][0]) * w[i]; y += (K.stops[i + 1][1] - K.stops[i][1]) * w[i]; });
  for (let i = 0; i <= joins.length; i++) { const a = Math.min(i ? w[i - 1] : 1, i < joins.length ? 1 - w[i] : 1); if (a > 0.004) rooms.push({ i, x: K.stops[i][0], y: K.stops[i][1], a }); }
  return { x: x + 16 * cyc(t, 17), y: y + 16 * cyc(t, 13, 0.25), rooms };
}

/* ---------- drawing */
function body_(g, t) {
  const ctx = K.ctx, w = g.w * g.z, h = g.h * g.z, r = g.r * g.z, X = g.x - w / 2, Y = g.y - h / 2;
  K.log({ k: "carrier", id: "carrier", a: 1, x: X, y: Y, w, h, r, z: g.z });
  if (ctx.dry) return;
  const big = Math.max(w, h), p = ctx.createRadialGradient(g.x, g.y, big * 0.3, g.x, g.y, big * 0.78);
  p.addColorStop(0, "rgba(35,140,180,.3)"); p.addColorStop(1, "rgba(35,140,180,0)"); ctx.fillStyle = p; ctx.fillRect(g.x - big * 0.8, g.y - big * 0.8, big * 1.6, big * 1.6);
  const round = clamp((r / (Math.min(w, h) / 2) - 0.5) * 2);
  rr(X, Y, w, h, r); fill(K.PANEL_BG);
  A(round, () => { const q = ctx.createRadialGradient(g.x - w * 0.14, g.y - h * 0.16, 8, g.x, g.y, w * 0.56); q.addColorStop(0, "#155069"); q.addColorStop(1, "#0b344a"); ctx.fillStyle = q; rr(X, Y, w, h, r); ctx.fill(); });
  A(0.34 * round, () => {                                  // instrument marks: this is a window, and can't be taken for a planet
    ctx.strokeStyle = "#5fb0c8"; ctx.lineWidth = 2; for (const k of [0.4, 0.8]) { ctx.save(); const bit = TAU * r * k / 120; ctx.setLineDash(k < 0.5 ? [] : [bit * 0.25, bit * 0.75]); rr(g.x - w * k / 2, g.y - h * k / 2, w * k, h * k, Math.max(4, r * k)); ctx.stroke(); ctx.restore(); }
    for (let i = 0; i < 24; i++) { const an = i * TAU / 24 + TAU * Math.max(1, Math.round(K.T / 60)) * t / K.T, c = Math.cos(an), s = Math.sin(an), m = i % 6 ? 0.93 : 0.87; line([[g.x + c * w / 2 * m, g.y + s * h / 2 * m], [g.x + c * w / 2 * 0.97, g.y + s * h / 2 * 0.97]], 3, "#8fd0dc"); }
  });
  for (let i = 0; i < 16; i++) { const an = i * 2.4 + 0.25 * cyc(t, 11, i / 16), d = 0.2 + 0.7 * ((i * 0.618) % 1), sx = g.x + Math.cos(an) * w * 0.46 * d + 6 * cyc(t, 5 + i % 4, i * 0.3), sy = g.y + Math.sin(an) * h * 0.46 * d + 7 * cyc(t, 6 + i % 3, i * 0.21); circ(sx, sy, 2 + (i % 4)); fill(i % 3 ? "#5fb0c8" : C.mint, 0.34); }
}
function ring(g, t) {                                      // three looks: a riveted window, a light halo and a cell membrane
  const ctx = K.ctx; if (ctx.dry) return;
  const w = g.w * g.z, h = g.h * g.z, r = g.r * g.z, X = g.x - w / 2, Y = g.y - h / 2, turn = Math.max(1, Math.round(K.T / 3));
  const edge = (o, lw, col) => { rr(X - o, Y - o, w + 2 * o, h + 2 * o, Math.max(4, r + o)); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); };
  /* each shot keeps its own number of dots while it zooms, or they would all jump.
   * While it travels they are hidden: moving about half a gap per frame, they would flicker in place */
  const dots = (box, o, size, gap, col, dir) => { const around = (w, h, r) => 2 * (w - 2 * r) + 2 * (h - 2 * r) + TAU * r, n = Math.max(8, Math.round(around(box.w, box.h, box.r) / gap)), step = around(w + 2 * o, h + 2 * o, r + o) / n;
    if (g.busy > 0.99) return; ctx.save(); ctx.globalAlpha *= 1 - g.busy; ctx.lineCap = "round"; ctx.setLineDash([0.01, step - 0.01]); ctx.lineDashOffset = -dir * step * ((turn * t / K.T) % 1); edge(o, size, col); ctx.restore(); };
  const looks = [b => { edge(8, 16, C.slate); ctx.save(); ctx.beginPath(); ctx.moveTo(X + w + 80, Y + h * 0.2); ctx.lineTo(X + w + 80, Y + h + 80); ctx.lineTo(X + w * 0.2, Y + h + 80); ctx.closePath(); ctx.clip(); A(0.6, () => edge(8, 16, "#1b3444")); ctx.restore(); edge(20, 4, C.mint); dots(b, 8, 9, 118, C.mint, 1); },
    b => { edge(2, 5, C.mint); A(0.55, () => edge(18, 3, "#5fb0c8")); dots(b, 18, 11, 190, C.hi, -1); },
    b => { edge(13, 22, "#1a5a6c"); dots(b, 4, 13, 23, "#6fb9ab", 0); dots(b, 22, 15, 23.6, C.mint, 0); edge(13, 3, "#4d9c93"); A(0.8 * g.busy, () => edge(21, 5, C.mint)); }];
  for (const [s, v] of g.mix) A(v, () => looks[s.style](s.L.box));
}
/* a picture that carries through a change also changes size smoothly */
function heroAt(s, t) {                                    // [size, x, y], as shares of the carrier
  const v = q => [q.hero.k || 1, q.hero.fx || 0, q.hero.fy || 0], own = v(s), b = joins[s.i - 1], a = joins[s.i], mix = (j, t) => v(j.a).map((x, i) => lerp(x, v(j.b)[i], steady((t - j.m0) / (j.m1 - j.m0))));
  if (t < 0) { const j = joins.at(-1); return j.same ? mix(j, t + K.T) : own; }
  return b?.same && t < b.m1 ? mix(b, t) : a?.same && t > a.m0 ? mix(a, t) : own;
}
function heroDraw(s, g, t, a, size) {
  const art = K.ART[s.hero.name], R = Math.min(g.w, g.h) * g.z / 2, tl = s.form ? 0 : 1, [k0, fx, fy] = heroAt(s, t), k = art.micro ? 0.998 : 0.76 * k0; let act = 0, tip = 0;
  if (!s.calm && !s.steady && !art.micro && !art.medicine) s.events.forEach((e, n) => { if (!e.frame) { const big = e.kind === "peak", b = bump((t - e.t) / (big ? 0.9 : 0.55)); act += (big ? 0.1 : 0.055) * b;   // the picture answers the peak most
       tip += (n % 2 ? 1 : -1) * 0.035 * b; } });
  if (s.L.tilt && !art.micro && !art.medicine && s.hero.name !== "lungs") tip += 0.13 * (pr(t, s.L.tilt[0], 1.1) - pr(t, Math.min(s.L.tilt[1], s.hide - 1), 0.9));   // a warning is acted out calmly
  K.subject(s.hero.name, t, g.x + fx * g.w * g.z, g.y + fy * g.h * g.z, R * k * (1 + act) * (fades(s, art) ? 1 : size), { a: fades(s, art) ? a : clamp(size * 3), rot: tip * tl, steady: s.steady, id: "hero", scene: s.scene });
}
function content(s, g, t, vis, heroA, size) {
  const art = s.hero && K.ART[s.hero.name];
  K.cur = t < 0 ? "loop" : s.i; if (art && art.micro && heroA > 0) heroDraw(s, g, t, heroA, size); K.cur = null;
  return () => {
    K.cur = t < 0 ? "loop" : s.i;
    if (art && !art.micro && (fades(s, art) ? heroA : size) > 0.01) heroDraw(s, g, t, heroA, size);
    if (s.L.inner && vis > 0.004) G(vis, () => at(g.x, g.y, g.z, 0, () => s.L.inner(t)), [g.x, g.y, g.w * 0.6, g.h * 0.6]);
    if (vis > 0.004) { if (s.L.stackIn) at(g.x, g.y, g.z, 0, () => K.drawStack(s.L, t, s, vis)); else K.drawStack(s.L, t, s, vis); }
    K.cur = null;
  };
}
/* the bead: a picture shrinks into it, it travels with the carrier, and the next picture grows out of it. Never beside a medicine */
function bead(t, g, halo) {
  for (const j of joins) {
    if (j.same || j.a.form || j.b.form) continue;
    const k = Math.min(pr(t, j.out1 - (j.a.hero ? 0.16 : 0.1), j.a.hero ? 0.16 : 0.13), 1 - pr(t, Math.max(j.in0 + (j.b.hero ? 0.04 : -0.03), j.b.L.wait ?? -9), j.b.hero ? 0.17 : 0.13)); if (k <= 0.004) continue;
    const q = steady((t - j.m0) / (j.m1 - j.m0)), at0 = s => (s.hero ? [s.hero.fx || 0, s.hero.fy || 0] : [0, 0]), [ax, ay] = at0(j.a), [bx, by] = at0(j.b), x = g.x + lerp(ax, bx, q) * g.w * g.z, y = g.y + lerp(ay, by, q) * g.h * g.z, r = k * Math.min(g.w, g.h) * g.z * 0.058;   // it grows and shrinks, always solid and on top, so nothing shows through it
    if (halo) { circ(x, y, r * (1.7 + 0.25 * cyc(t, 1.1))); fill(C.mint, 0.26); } else { K.ball(x, y, r, C.mint, "#4d9c93"); K.log({ k: "bead", id: "bead", a: 1, x: x - r, y: y - r, w: 2 * r, h: 2 * r }); }
  }
}
function drawNotes(t) {
  for (const n of notes) {
    const a = Math.min(pr(t, n.in, 0.16), 1 - pr(t, n.out, 0.14)); if (a <= 0.004) continue; const b = n.box;
    G(a, () => {
      rr(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 18); K.ctx.fillStyle = C.note; K.ctx.fill(); K.ctx.strokeStyle = "#2f6a78"; K.ctx.lineWidth = 2; K.ctx.stroke();
      n.rows.forEach((r, i) => K.text(r, b.x, b.y + (i - (n.rows.length - 1) / 2) * b.lh, b.size, C.off, { bg: C.note, role: "limit", id: `limit${n.in}#${i}`, group: `limit${n.in}` }));
    }, [b.x, b.y, b.w / 2 + 4, b.h / 2 + 4]);
  }
}

/* ---------- captions: white capitals, dark outline and soft shadow, no box, spoken word in yellow */
function layCard(c) {
  const wide = K.W > K.H, words = c.words.map(w => w.w.toUpperCase()), max = wide ? 1240 : 840, len = words.join(" ").length, sizes = wide ? [52, 48, 44] : [52, 48, 44], size = wide ? Math.max(44, Math.min(52, Math.floor(52 * max / K.textW(words.join(" "), 52, 900)))) : len <= 26 ? sizes[0] : len <= 40 ? sizes[1] : sizes[2];
  const tw = x => K.textW(x, size, 900), sp = tw(" "), wid = (a, b) => words.slice(a, b).reduce((s, x) => s + tw(x), 0) + sp * Math.max(0, b - a - 1);
  let cut = 0; if (!wide && wid(0, words.length) > max) for (let i = 1, best = 1e9; i < words.length; i++) { const m = Math.max(wid(0, i), wid(i, words.length)); if (m < best) { best = m; cut = i; } }   // the most even two rows
  const all = words.map((_, n) => n), rows = cut ? [all.slice(0, cut), all.slice(cut)] : [all];
  const pos = [], base = wide ? 988 : 1518, mid = wide ? 960 : 500;
  rows.forEach((row, ri) => { const rw = row.reduce((s, n) => s + tw(words[n]), 0) + sp * (row.length - 1); let x = mid - rw / 2; const y = base - (rows.length - 1 - ri) * size * 1.14; for (const n of row) { pos[n] = { x, y, w: tw(words[n]), s: words[n] }; x += pos[n].w + sp; } });
  return { size, pos };
}
function captions(t) {
  const c = caps.find(q => t >= q.on && t < q.off); if (!c) return;
  if (!cards.has(c.i)) { if (cards.size > 4) cards.clear(); cards.set(c.i, layCard(c)); }
  const q = cards.get(c.i), ctx = K.ctx; let lit = -1; c.words.forEach((w, n) => { if (t >= w.start - LEAD - 1e-6) lit = n; });
  q.pos.forEach((p, n) => K.log({ k: "cap", card: c.i, n, s: p.s, raw: c.words[n].w, on: n === lit, a: 1, size: q.size, x: p.x - 4, y: p.y - q.size * 0.74, w: p.w + 8, h: q.size * 0.98 }));
  if (ctx.dry) return;
  if (!q.img) {
    q.img = document.createElement("canvas"); const x0 = Math.min(...q.pos.map(p => p.x)) - 40, y0 = Math.min(...q.pos.map(p => p.y)) - 90; q.ox = Math.floor(x0); q.oy = Math.floor(y0);
    q.img.width = Math.ceil(Math.max(...q.pos.map(p => p.x + p.w)) - x0 + 50); q.img.height = Math.ceil(Math.max(...q.pos.map(p => p.y)) - y0 + 60);
    const g = q.img.getContext("2d"); g.translate(-q.ox, -q.oy); g.font = `900 ${q.size}px Brand`; g.textBaseline = "alphabetic"; g.lineJoin = "round";
    for (const p of q.pos) { g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 12; g.shadowOffsetY = 4; g.strokeStyle = "rgba(6,20,32,.95)"; g.lineWidth = 8; g.strokeText(p.s, p.x, p.y); g.restore(); }
    for (const p of q.pos) { g.fillStyle = "#fff"; g.fillText(p.s, p.x, p.y); }
  }
  ctx.drawImage(q.img, q.ox, q.oy);
  if (lit >= 0) { const p = q.pos[lit]; ctx.font = `900 ${q.size}px Brand`; ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillStyle = C.hi; ctx.fillText(p.s, p.x, p.y); }
}

const fades = (s, art) => s.form || art.micro || s.steady;   // these never grow or shrink
/* with no change of limits, one picture hands over to the next almost at once; otherwise each waits for its own limits */
const meet = j => (j.m0 + j.m1) / 2 - 0.02;
const soft = u => 0.5 - 0.5 * Math.cos(Math.PI * clamp(u));
const leave = (t, j) => { const a = j.out0 - 0.12, b = j.swap ? j.out1 : meet(j); return 1 - soft((t - a) / (b - a)); };
const grow = (t, j) => { const a = j.swap || j.b.form ? j.in0 : meet(j), b = j.loop ? j.in1 : j.in1 + 0.1; return soft((t - a) / (b - a)); };
K.hooks = { before: null, after: null };                   // used only by the tests, to plant faults
K.renderAt = (t, o = {}) => {
  const ctx = K.ctx, W = K.W, H = K.H; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  if (K.hooks.time) t = K.hooks.time(t);
  const g = carrier(t), cam = camera(t), live = [];
  for (const s of shots) {                                 // which shots show, and how strongly
    const before = joins[s.i - 1], after = joins[s.i], vis = Math.min(s.i ? pr(t, before.in0, 0.24) : 1, after ? 1 - pr(t, after.out0, after.out1 - after.out0) : 1);
    let hero = vis; if (before?.same && t < before.in1) hero = t >= before.sw ? 1 : 0; if (after?.same && t >= after.out0) hero = t < after.sw ? 1 : 0;
    let size = Math.min(before ? grow(t, before) : 1, after ? leave(t, after) : 1); if (before?.same && t < before.in1 + 0.2) size = hero; if (after?.same && t >= after.out0 - 0.2) size = hero;
    if (vis > 0.004 || hero > 0.004 || (s.hero && size > 0.01)) live.push([s, t, vis, hero, size]);
  }
  const last = joins.at(-1);
  if (plan.loop && last && t >= last.out0) { const v = pr(t, last.in0, last.in1 - last.in0), h = last.same ? (t >= last.sw ? 1 : 0) : v; const z = last.same ? h : grow(t, last); if (v > 0.004 || h > 0.004 || z > 0.01) live.push([shots[0], t - K.T, v, h, z]); }
  if (K.hooks.before) K.hooks.before(t, { live, g });
  K.drawBackdrop(t, cam, cam.rooms, g.cur.L.dim || 0);
  body_(g, t);
  const rest = live.map(([s, tt, v, h, z]) => content(s, g, tt, v, h, z));
  ring(g, t); bead(t, g, true); rest.forEach(f => f()); bead(t, g, false);
  drawNotes(t);
  if (!ctx.dry) { const lw = W > H ? 190 : 230, lh = lw * logo.height / logo.width, lx = W > H ? 60 : (W - lw) / 2, ly = W > H ? 40 : 118; A(0.92, () => { ctx.imageSmoothingQuality = "high"; ctx.drawImage(logo, lx, ly, lw, lh); }); }
  K.log({ k: "logo", id: "logo", a: 0.92, x: W > H ? 60 : (W - 230) / 2, y: W > H ? 40 : 118, w: W > H ? 190 : 230, h: W > H ? 42 : 51 });
  for (const s of live) K.log({ k: "shot", id: s[0].id, i: s[0].i, a: s[2], calm: s[0].calm, form: s[0].form || null });
  if (K.hooks.after) K.hooks.after(t);
  if (o.captions !== false) captions(t);
};

K.load = async () => {
  const f = new FontFace("Brand", "url(Montserrat.ttf)", { weight: "100 900" }); await f.load(); document.fonts.add(f);
  for (const w of [700, 800, 900]) await document.fonts.load(`${w} 40px Brand`);
  logo = new Image(); logo.src = "logo.png"; await logo.decode();
};
/* a real canvas that is read back often, so Chromium keeps it in normal memory */
K.open = async p => {
  await K.load(); let c = document.getElementById("c"); if (!c) { c = document.createElement("canvas"); c.id = "c"; document.body.append(c); }
  c.width = p.W; c.height = p.H; K.useCanvas(c.getContext("2d", { willReadFrequently: true, alpha: false })); return K.setup(p);
};
/* every frame's records, without painting: frames [from, to) */
K.openDry = async p => { await K.load(); K.useCanvas(K.newDry()); return K.setup(p); };
K.records = (from, to) => { const out = []; for (let i = from; i < to; i++) { K.rec = []; K.renderAt(i / 60); out.push(K.rec); } K.rec = null; return out; };
/* paint one frame and send its raw pixels to the renderer */
K.send = async (i, url, sample) => {
  const seen = [], main = K.ctx;                           // sometimes also read what is really behind the unboxed words: the brightest part counts
  K.onText = !sample ? null : (c, b, s, color, size) => {
    if (c !== main || K.alpha() < 0.99 || b.x < 0 || b.y < 0) return;
    const d = c.getImageData(Math.floor(b.x), Math.floor(b.y), Math.ceil(b.w), Math.ceil(b.h)).data, v = [];
    for (let p = 0; p < d.length; p += 4 * 23) v.push([0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2], d[p], d[p + 1], d[p + 2]]);
    const q = v.sort((m, n) => m[0] - n[0])[Math.floor(v.length * 0.97)]; seen.push({ color, size, back: "#" + q.slice(1).map(x => x.toString(16).padStart(2, "0")).join("") });
  };
  K.renderAt(i / 60); K.onText = null; const d = K.ctx.getImageData(0, 0, K.W, K.H).data;
  const r = await fetch(`${url}&i=${i}`, { method: "POST", body: new Blob([d]) });   // a Blob is sent about 7 times faster than the bare bytes
  if (!r.ok) throw new Error("frame " + i + " was not saved");
  return seen;
};
})();
