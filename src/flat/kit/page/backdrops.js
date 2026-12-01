/* Backdrops: deep colour, drifting specks and a few large, soft objects that fit the topic.
 * They are unlabelled, low in contrast, always cut by the frame's edge so they can't be counted, and never joined to the picture.
 * There is no planet, moon or ringed world here, and the checks refuse any kind of object that isn't in this list. */
(() => {
const { circ, oval, fill, line, tube, shaded, path, rr, A, rng, cyc, ball, TAU, C } = K;
const S = (pts, base, dark, d = 10) => shaded(path(pts), base, dark, d, d, 0.5, 0.15);

/* extra soft shapes, used only in backdrops; about 100 units around 0,0 */
const EXTRA = {
  "red-cells": () => {                                     // blood cells inside their vessel, which runs off the frame at both ends
    const v = [[0, -420], [-46, -140, 46, 140, 0, 420]];
    tube(v, 150, "#c45d57", "#8f3d3c", { cap: "butt", hi: 0.12 }); line(v, 106, "#8c2730", { cap: "butt" });
    for (let i = 0; i < 19; i++) { const q = K.bez([[0, -420], [-46, -140], [46, 140], [0, 420]], (i + 0.5) / 19); K.redCell(q[0] + [-28, 4, 29][i % 3], q[1], 20, i * 1.7); }
  },
  "fat-group": () => {                                     // a packed patch of fat cells with flat sides, never single balls
    const cells = [[-62, -50], [0, -62], [60, -44], [-94, 6], [-32, -2], [30, 4], [90, 12], [-62, 58], [0, 64], [62, 66]];
    for (const [w, c] of [[40, "#5e4220"], [36, "#a98443"], [30, "#c9a868"]]) for (const [x, y] of cells) { K.ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.52; K.ctx[i ? "lineTo" : "moveTo"](x + Math.cos(a) * w, y + Math.sin(a) * w); } K.ctx.closePath(); fill(c); K.ctx.strokeStyle = c; K.ctx.lineWidth = 8; K.ctx.lineJoin = "round"; K.ctx.stroke(); }
    for (const [x, y] of cells) { oval(x + 20, y - 27, 7, 4, 0.6); fill("#8a4f86"); }
  },
  neuron: () => {
    for (const p of [[[0, 0], [-40, -30, -50, -60, -90, -80]], [[-52, -50], [-60, -30, -84, -30, -98, -36]], [[0, 0], [-40, 10, -60, 30, -96, 28]], [[-58, 24], [-64, 44, -80, 54, -92, 70]], [[0, 0], [0, -40, 20, -60, 16, -98]], [[8, -58], [28, -66, 40, -80, 54, -92]], [[0, 0], [-10, 40, -20, 60, -26, 96]]]) line(p, 9, "#8fc7d8");
    line([[0, 0], [40, 10, 60, 40, 98, 62]], 10, "#8fc7d8"); for (const [x, y, r] of [[50, 27, 0.7], [80, 49, 0.62]]) { oval(x, y, 15, 8, r); fill("#d7ecf2"); }
    S([[-34, 0], [-34, -24, -20, -36, 0, -36], [24, -36, 40, -20, 40, 2], [40, 26, 20, 36, 0, 36], [-22, 36, -34, 22, -34, 0]], "#5fb0c8", "#1f5f78", 9); ball(2, 0, 14, "#7c6fb5", "#3d3470");
  },
  alveoli: () => {
    tube([[-96, -96], [-60, -60, -30, -40, -6, -10]], 20, "#e9b3a6", "#a9645c");
    for (const [x, y, r] of [[6, 34, 34], [-34, 10, 30], [44, -2, 34], [10, -34, 28], [54, 46, 30], [-20, 60, 28], [22, 74, 26], [78, 20, 24]]) shaded(() => circ(x, y, r), "#f0a79a", "#b25a55", 7, 7);
    for (const p of [[[-60, 40], [-20, 20, 20, 60, 60, 20]], [[-10, 84], [20, 50, 60, 66, 92, 30]]]) line(p, 5, "#c2504b");
  },
  "muscle-bands": () => { for (let i = 0; i < 5; i++) { const y = -92 + i * 46; S([[-420, y - 18], [-200, y - 34, 200, y - 2, 420, y - 18], [420, y + 20], [200, y + 36, -200, y + 4, -420, y + 20]], "#c9655c", "#7d3038", 7); A(0.4, () => { for (let x = -400; x < 400; x += 20) line([[x, y - 12 - 8 * Math.sin(x / 130)], [x, y + 14 - 8 * Math.sin(x / 130)]], 5, "#8f3d44"); }); } },
};

K.BACKDROPS = {
  molecules: ["carbon-dioxide", "water-molecule", "oxygen"],
  cells: ["cell", "red-cells"],
  "fat-cells": ["fat-group", "cell"],
  "blood-vessels": ["red-cells", "cell"],
  stomach: ["stomach", "cell"],
  gut: ["gut", "cell"],
  brain: ["neuron", "brain"],
  heart: ["heart", "red-cells"],
  lungs: ["alveoli", "lungs"],
  kidneys: ["kidneys", "red-cells"],
  "liver-pancreas": ["liver", "pancreas"],
  muscle: ["muscle-bands", "cell"],
  medicine: [],                                            // its one form comes from the fixed list of medicines
};
const LONG = new Set(["red-cells", "muscle-bands"]);   // these cross a corner and leave the frame at both ends

const THEMES = [                                           // all stay in InforMed's ink-teal, with its blue and green
  { g: ["#06182a", "#0a2c40", "#0d4148"], a: [[0.17, 0.32, "35,177,220", 0.2], [0.86, 0.62, "149,202,91", 0.12]], tint: "#1d6076" },
  { g: ["#071a30", "#0b2f4a", "#0c3a55"], a: [[0.85, 0.22, "35,177,220", 0.2], [0.15, 0.8, "35,177,220", 0.14]], tint: "#215f86" },
  { g: ["#051b26", "#08313c", "#0e464b"], a: [[0.2, 0.75, "149,202,91", 0.09], [0.8, 0.2, "35,177,220", 0.18]], tint: "#1f6b70" },
  { g: ["#08172b", "#10304a", "#143f4c"], a: [[0.5, 0.15, "35,177,220", 0.18], [0.9, 0.85, "217,103,95", 0.09]], tint: "#2a5c78" },
  { g: ["#041b2b", "#073348", "#0b4a58"], a: [[0.1, 0.15, "149,202,91", 0.12], [0.75, 0.75, "35,177,220", 0.2]], tint: "#1b6a80" },
];
let V = null;                                              // the prepared backdrop for this video
const HALF = 380;                                          // half size of a painted object, in pixels

function painted(kind, hue, tint, blur) {                       // painted once, tinted towards the background and softened
  const make = () => { const c = document.createElement("canvas"); c.width = c.height = HALF * 2; return c; };
  const R = LONG.has(kind) ? 0.95 : 3, a = make(), g = a.getContext("2d"), keep = K.ctx, rec = K.rec, w = K.W, h = K.H;
  K.rec = null; K.useCanvas(g); g.translate(HALF, HALF); g.scale(R, R); K.W = K.H = HALF * 2;
  if (K.MOLS[kind]) K.molecule(kind, 0, kind === "water-molecule" ? -8 : 0, 30, 0, { plain: true }); else (EXTRA[kind] || (() => K.ART[kind].draw(1.3)))();
  K.W = w; K.H = h; K.useCanvas(keep); K.rec = rec;
  g.setTransform(1, 0, 0, 1, 0, 0); const keepShape = document.createElement("canvas"); keepShape.width = keepShape.height = HALF * 2; keepShape.getContext("2d").drawImage(a, 0, 0);
  g.globalCompositeOperation = "color"; g.globalAlpha = 0.72; g.fillStyle = hue; g.fillRect(0, 0, HALF * 2, HALF * 2);
  g.globalCompositeOperation = "source-over"; g.globalAlpha = 0.34; g.fillStyle = tint; g.fillRect(0, 0, HALF * 2, HALF * 2); g.globalCompositeOperation = "destination-in"; g.globalAlpha = 1; g.drawImage(keepShape, 0, 0);
  const b = make(), f = b.getContext("2d"); f.filter = `blur(${blur}px)`; f.drawImage(a, 0, 0); return { c: b, R };
}

/* places where the frame always cuts the object, clear of the titles, limits, captions and logo: [x, y, size]; and the mixes each room uses */
const WIDE = { at: [[0.065, 0.925, 0.145], [0.935, 0.925, 0.145], [0.94, 0.085, 0.13], [0.36, -0.01, 0.085]], mix: [[0, 2], [1, 3], [0, 1], [1, 2], [0, 3]] };
const TALL = { at: [[0.83, 0.952, 0.178], [0.17, 0.952, 0.178], [0.5, 0.955, 0.18], [0.07, 0.048, 0.105], [0.93, 0.048, 0.105]], mix: [[0, 3], [1, 4], [0, 1], [2, 3], [1, 0, 4]] };

/* rooms: one per camera stop, each with its own objects. A Short's last room is its first one again */
K.prepareBackdrop = plan => {
  const R = rng(plan.seed ^ 0x5bd1), W = K.W, H = K.H, th = THEMES[plan.theme % THEMES.length], wide = W > H, { at, mix } = wide ? WIDE : TALL;
  const med = plan.backdrop === "medicine", mol = plan.backdrop === "molecules", list = med ? [plan.backdropForm] : K.BACKDROPS[plan.backdrop];
  const unit = Math.min(W, H), start = Math.floor(R() * mix.length), jit = k => (R() - 0.5) * k;
  V = { th, med, rooms: [], specks: [], spr: {} };
  for (let i = 0; i < plan.rooms; i++) {
    if (plan.loop && i === plan.rooms - 1) { V.rooms.push(V.rooms[0]); continue; }
    let longUsed = false;
    V.rooms.push(mix[(start + i) % mix.length].slice(0, med ? 1 : 3).map((e, n) => {   // one medicine at most: two could look like a dose
      let kind = list[(i + n) % list.length]; const [ex, ey, es] = at[e];
      if (LONG.has(kind)) { if (longUsed || ey < 0.5) kind = list.find(k => !LONG.has(k)) || kind; else longUsed = true; }
      const o = { kind, x: ex * W, y: ey * H, size: es * unit * 1.15, rot: med ? 0 : jit(0.5), dep: med ? 0 : 0.045 + 0.03 * R(), ph: R(), sec: 9 + R() * 6, hue: n % 2 };
      if (mol) { o.size = unit * 0.2; o.rot = jit(0.8) + (ey < 0.5 ? 0.5 : -0.5); o.y = ey < 0.5 ? 14 : H - 14; }   // one size, and the edge goes through the middle
      if (LONG.has(kind)) {                                // a band across a bottom corner, below the captions
        const left = ex < 0.5, k = wide ? 1.2 : 1.5, d = wide ? 66 : 112, flat = kind === "muscle-bands" ? 0 : -Math.PI / 2;
        Object.assign(o, { x: left ? d : W - d, y: H - d, rot: (left ? 1 : -1) * Math.PI / 4 + flat, size: 100 * k });
      }
      return o;
    }));
  }
  for (const [n, size, al, dep] of [[64, 1.6, 0.42, 0.25], [64, 2.4, 0.5, 0.5], [30, 4.2, 0.36, 0.8]])
    for (let i = 0; i < n; i++) V.specks.push({ x: R() * (W + 120), y: R() * (H + 120), r: size * (0.55 + R() * 0.7), a: al * (0.5 + R() * 0.5), c: R() < 0.7 ? C.off : C.mint, dep, sec: 4 + R() * 6, ph: R() });
  if (K.ctx.dry) return;
  for (const kind of new Set(list)) V.spr[kind] = [C.blue, "#6fc3a0"].map(hue => painted(kind, hue, th.tint, 3));
  V.base = document.createElement("canvas"); V.base.width = W; V.base.height = H;
  const g = V.base.getContext("2d"), q = g.createLinearGradient(0, 0, W * 0.1, H); th.g.forEach((c, i) => q.addColorStop([0, 0.55, 1][i], c)); g.fillStyle = q; g.fillRect(0, 0, W, H);
  const im = g.getImageData(0, 0, W, H), D = rng(9);
  for (let i = 0; i < im.data.length; i += 4) { const n = D() < 0.5 ? 0 : 1; im.data[i] += n; im.data[i + 1] += n; im.data[i + 2] += n; }   // fine dither, so the dark gradient has no bands
  g.putImageData(im, 0, 0);
};

/* cam: where the camera is. rooms: [{i, x, y, a}], the rooms that show now, with their camera stops. dim: quieter behind charts */
K.drawBackdrop = (t, cam, rooms, dim) => {
  const ctx = K.ctx, W = K.W, H = K.H, wrap = (v, n) => ((v % n) + n) % n;
  if (!ctx.dry) {
    ctx.drawImage(V.base, 0, 0);
    V.th.a.forEach(([ax, ay, col, al], i) => {
      const X = ax * W + 80 * cyc(t, 13 + 4 * i, i * 0.3), Y = ay * H + 60 * cyc(t, 11 + 3 * i, 0.2 + i * 0.4), r = Math.max(W, H) * 0.42, q = ctx.createRadialGradient(X, Y, 0, X, Y, r);
      q.addColorStop(0, `rgba(${col},${al})`); q.addColorStop(1, `rgba(${col},0)`); ctx.fillStyle = q; ctx.fillRect(X - r, Y - r, 2 * r, 2 * r);
    });
    for (const s of V.specks) { ctx.globalAlpha = s.a * (0.75 + 0.25 * cyc(t, s.sec, s.ph)); ctx.fillStyle = s.c; circ(wrap(s.x - cam.x * s.dep, W + 120) - 60, wrap(s.y - cam.y * s.dep, H + 120) - 60, s.r); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  for (const room of rooms) for (const [n, o] of V.rooms[room.i].entries()) {
    const m = V.med ? 0 : 1, x = o.x + (room.x - cam.x) * o.dep + 7 * m * cyc(t, o.sec, o.ph), y = o.y + (room.y - cam.y) * o.dep + 8 * m * cyc(t, o.sec, o.ph + 0.25);
    const a = 0.66 * room.a ** 2 * (1 - 0.45 * dim), rot = o.rot + 0.035 * m * cyc(t, o.sec + 3, o.ph), long = LONG.has(o.kind), h = o.size * 0.8;
    if (!long && (x + h < -40 || x - h > W + 40 || y + h < -40 || y - h > H + 40)) continue;
    const cut = long || x - h < 0 || x + h > W || y - h < 0 || y + h > H;
    const hull = long ? [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(q => { const an = rot + (o.kind === "muscle-bands" ? 0 : Math.PI / 2); return [x + Math.cos(an) * q * o.size * 0.95, y + Math.sin(an) * q * o.size * 0.95, o.size * (o.kind === "muscle-bands" ? 1.2 : 0.8)]; }) : [[x, y, o.size * 0.86]];
    K.log({ k: "bg", id: `bg${room.i}-${n}`, kind: o.kind, a, x, y, hull, cut, still: V.med });
    if (K.MOLS[o.kind]) { const r = o.size * 0.3, M = K.MOLS[o.kind], cs = Math.cos(rot), sn = Math.sin(rot); K.log({ k: "mol", type: o.kind, set: "backdrop", r, a, glow: 0, bonds: M.bonds, atoms: M.atoms.map(q => ({ el: q[0], x: x + (q[1] * cs - q[2] * sn) * r, y: y + (q[1] * sn + q[2] * cs) * r, r })) }); }
    if (ctx.dry || a < 0.005) continue;
    const q = V.spr[o.kind][o.hue], k = o.size / (100 * q.R);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); ctx.rotate(rot); ctx.scale(k, k); ctx.imageSmoothingQuality = "low"; ctx.drawImage(q.c, -HALF, -HALF); ctx.restore();
  }
};
})();
