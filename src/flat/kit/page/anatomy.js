/* Anatomy, drawn as simplified front views (the person faces you, so their right is on your left), except the brain (side view).
 * Each drawing fits about 100 units around 0,0. hull: circles [x, y, r] that cover it, for the checks.
 * Nothing here moves as a process. micro: true means the picture fills a round window, so its cells are always cut by the edge. */
(() => {
const { shaded, path, line, tube, A, G, circ, oval, fill, TAU, rng, ball, cyc } = K;
const ART = K.ART = {};
const S = (pts, base, dark, d = 12, k = 0.5, hi = 0.14) => shaded(path(pts), base, dark, d, d, k, hi);
const gloss = (x, y, a, b, r, al = 0.32) => { oval(x, y, a, b, r); fill("#fff", al); };

/* ---------- stomach: gullet, fundus, body, outlet to the small bowel */
ART.stomach = { hull: [[38, -38, 56], [42, 8, 52], [8, 38, 50], [-40, 36, 34], [-82, 58, 22], [-6, -92, 18]], draw() {
  tube([[-74, 32], [-96, 34, -94, 48, -92, 74]], 25, "#e79a86", "#a9564c");
  const body = [[-21, -100], [-22, -108, -2, -110, -1, -100], [0, -84, 2, -74, 6, -62], [12, -82, 24, -91, 40, -91], [74, -92, 97, -52, 91, 4], [82, 68, 22, 92, -22, 70], [-42, 58, -56, 48, -76, 46], [-82, 38, -82, 28, -76, 19], [-56, 18, -36, 20, -22, 8], [-4, -8, -12, -34, -15, -62], [-17, -78, -20, -88, -21, -100]];
  S(body, "#ec9283", "#a64b46", 15, 0.55, 0.17);
  A(0.5, () => { for (const p of [[[22, -70], [44, -40, 40, 10, 2, 42]], [[44, -72], [68, -36, 58, 24, 14, 56]], [[64, -60], [84, -20, 70, 34, 36, 60]], [[-60, 33], [-44, 33, -30, 38, -14, 46]]]) line(p, 4.2, "#c4625a"); });
  line([[-69, 22], [-63, 28, -63, 36, -69, 43]], 4, "#a64b46");                          // the outlet's ring of muscle
  gloss(26, -74, 13, 5, -0.5);
} };

/* ---------- gut: large bowel frame around the small bowel */
const COLON = [[-62, 70], [-80, 40, -78, 0, -74, -40], [-70, -66, -44, -48, 0, -46], [44, -48, 70, -72, 76, -42], [80, 0, 80, 26, 70, 52], [58, 74, 34, 52, 16, 70], [8, 80, 6, 90, 6, 100]];
const along = (pts, n) => { const out = []; let [x, y] = pts[0]; for (const p of pts.slice(1)) { const q = [[x, y], [p[0], p[1]], [p[2], p[3]], [p[4], p[5]]]; for (let i = 0; i < n; i++) out.push(K.bez(q, i / n)); [x, y] = [p[4], p[5]]; } out.push([x, y]); return out; };
const even = (pts, step) => { const a = along(pts, 40), out = [a[0]]; let left = step; for (let i = 1; i < a.length; i++) { const d = Math.hypot(a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1]); left -= d; if (left <= 0) { out.push(a[i]); left += step; } } return out; };
const HAUSTRA = even(COLON, 14.5);
const COILS = [[34, -54], [34, -24, 8, -27, -14, -28], [-60, -30, -60, 4, -14, 0], [10, -2, 20, -10, 38, -5], [64, 4, 56, 36, 30, 32], [6, 28, -24, 22, -50, 64]];   // starts behind the large bowel and joins it once
ART.gut = { hull: [[-72, 10, 26], [-70, 52, 26], [-72, -42, 26], [-40, -50, 24], [0, -48, 22], [40, -52, 24], [74, -46, 26], [78, 0, 24], [72, 44, 26], [40, 64, 24], [6, 86, 24], [0, 0, 62], [-30, 40, 30]], draw() {
  oval(0, 8, 64, 52); fill("#7c3a3d", 0.55);
  tube(COILS, 19, "#f3b29c", "#b5665a", { hi: 0.34 });
  for (const [x, y] of HAUSTRA) { circ(x, y, 15.5); fill("#8f4340"); }
  for (const [x, y] of HAUSTRA) { circ(x, y, 13); fill("#d97a6c"); }
  line(COLON.slice(0, 5), 5, "#eba192"); HAUSTRA.forEach(([x, y]) => { circ(x - 4.5, y - 5, 3.2); fill("#fff", 0.3); });
  line([[-62, 72], [-58, 84, -50, 88, -46, 84]], 5, "#d97a6c");                           // appendix
} };

/* ---------- brain, side view: folds, hindbrain and stem */
ART.brain = { hull: [[-38, -18, 60], [20, -30, 66], [44, -4, 56], [0, 10, 56], [58, 52, 34], [34, 78, 24]], draw() {
  S([[12, 38], [20, 58, 22, 80, 24, 103], [34, 108, 42, 106, 46, 100], [42, 78, 44, 58, 46, 40]], "#e3a89c", "#94544f", 9);
  S([[30, 40], [50, 28, 92, 30, 92, 54], [92, 78, 50, 86, 36, 70], [28, 60, 26, 48, 30, 40]], "#d98f88", "#8c4a4c", 10);
  for (let i = 0; i < 4; i++) line([[40 + i * 3, 46 + i * 8], [56, 40 + i * 9, 72, 42 + i * 8, 86 - i * 4, 50 + i * 7]], 3, "#a85f5d");
  const cer = [[-95, -2], [-100, -34, -78, -66, -48, -78], [-18, -98, 36, -100, 66, -74], [96, -54, 106, -10, 86, 18], [76, 36, 50, 36, 30, 36], [14, 50, -18, 58, -42, 48], [-52, 44, -56, 36, -58, 28], [-78, 30, -92, 18, -95, -2]];
  S(cer, "#f2b2a9", "#a85f62", 15, 0.5, 0.2);
  const g = (p, w = 5) => { line(p, w, "#bf7374"); };
  g([[-56, 27], [-36, 14, -10, 20, 34, 0]], 6.5);                                          // the fold between the lower and upper parts
  g([[6, -93], [0, -70, 18, -58, 4, -30]], 6);
  g([[-34, -82], [-44, -62, -22, -54, -32, -34], [-38, -22, -26, -14, -20, -8]]); g([[-70, -62], [-58, -50, -74, -38, -60, -26], [-52, -18, -60, -8, -66, -4]]); g([[-18, -66], [-8, -52, -18, -40, -10, -24]]);
  g([[32, -90], [24, -72, 44, -62, 32, -44], [26, -34, 38, -26, 34, -18]]); g([[62, -72], [48, -58, 68, -48, 56, -32], [50, -22, 64, -14, 58, -2]]); g([[86, -40], [74, -32, 84, -18, 74, -8]]); g([[-40, 38], [-20, 30, 0, 40, 20, 24]]); g([[40, 24], [54, 12, 66, 24, 78, 10]]); g([[-84, -18], [-76, -12, -82, 0, -74, 8]]);
  gloss(-52, -64, 13, 5, -0.55); gloss(40, -80, 9, 4, 0.35, 0.22);
} };

/* ---------- pancreas in the curve of the small bowel */
const PAN = (() => { const R = rng(4), a = []; for (let i = 0; i <= 22; i++) { const s = i / 22, p = K.bez([[-44, 34], [-30, -6], [26, 14], [84, -42]], s), w = K.lerp(25, 10, s); a.push([p[0], p[1], w]); if (i % 2) a.push([p[0] + (R() - 0.5) * 9, p[1] + (R() < 0.5 ? -1 : 1) * w * 0.55, w * 0.62]); } return a; })();
ART.pancreas = { hull: [[-70, -8, 30], [-72, 34, 28], [-48, 68, 30], [-14, 72, 24], [-36, 26, 34], [0, 8, 32], [38, -8, 28], [74, -34, 26], [-34, -42, 22]], draw() {
  tube([[-26, -42], [-64, -50, -84, -22, -84, 12], [-84, 56, -62, 78, -30, 74], [-14, 72, -4, 70, 6, 66]], 25, "#e79a86", "#a9564c");
  for (const [x, y, r] of PAN) { circ(x, y, r + 3); fill("#a87434"); }
  for (const [x, y, r] of PAN) { circ(x, y, r); fill("#eebd77"); }
  const R = rng(11); for (const [x, y, r] of PAN) { A(0.5, () => { line([[x - r * 0.4, y + r * 0.3], [x, y + r * 0.62, x + r * 0.5, y + r * 0.2]], 2.6, "#cf9449"); }); if (R() < 0.6) { circ(x - r * 0.34, y - r * 0.42, r * 0.14); fill("#fff", 0.45); } }
  line([[-62, 40], [-34, 22, 20, 18, 76, -36]], 4, "#fbe6bd");                              // its duct
} };

/* ---------- liver with the gallbladder under it */
ART.liver = { hull: [[-46, 4, 56], [-10, -14, 50], [34, -22, 42], [72, -32, 30], [-20, 46, 26], [-60, 34, 40]], draw() {
  S([[-26, 36], [-34, 52, -32, 68, -20, 70], [-8, 70, -6, 52, -10, 32]], "#7fae5d", "#3f6a37", 8);
  S([[-96, 6], [-96, -44, -56, -62, -14, -60], [24, -60, 62, -64, 96, -46], [102, -38, 92, -24, 72, -14], [40, 2, 22, 26, -6, 36], [-28, 44, -44, 70, -70, 66], [-90, 62, -96, 36, -96, 6]], "#b9574d", "#6b2a2d", 16, 0.55, 0.17);
  line([[18, -60], [14, -34, 16, -8, 24, 14]], 5, "#8c3b39");
  A(0.5, () => { line([[-70, 46], [-52, 40, -40, 30, -26, 26]], 4, "#8c3b39"); line([[-84, -14], [-66, -40, -44, -46, -24, -48]], 5, "#d98175"); });
  gloss(-60, -38, 18, 6, -0.45, 0.28); gloss(48, -46, 14, 4, -0.1, 0.2);
} };

/* ---------- kidneys with their main vessels and tubes down */
const BEAN = m => [[m * 22, -46], [m * 44, -62, m * 88, -50, m * 90, -2], [m * 90, 44, m * 50, 60, m * 26, 42], [m * 12, 28, m * 42, 18, m * 38, 0], [m * 36, -16, m * 8, -26, m * 22, -46]];
ART.kidneys = { hull: [[-56, 4, 50], [56, -4, 50], [0, 0, 20], [0, -50, 16], [0, 50, 16], [-28, 72, 22], [28, 70, 22]], draw() {
  for (const m of [-1, 1]) { const y = m < 0 ? 4 : -4; tube([[m * 42, y + 2], [m * 22, y + 20, m * 30, y + 50, m * 24, 94]], 9, "#f1cf8f", "#a27c3d"); }
  tube([[-9, -62], [-9, 66]], 13, "#5f93ad", "#2f566d"); tube([[9, -62], [9, 66]], 13, "#de6a60", "#8f3535");
  for (const m of [-1, 1]) { const y = m < 0 ? 4 : -4; tube([[-9, y - 4], [m * 46, y - 6]], 8, "#5f93ad", "#2f566d"); tube([[9, y + 8], [m * 46, y + 5]], 8, "#de6a60", "#8f3535"); }
  for (const m of [-1, 1]) K.at(0, m < 0 ? 4 : -4, 1, 0, () => {
    S(BEAN(m), "#c8605a", "#742c35", 13, 0.55, 0.18);
    A(0.55, () => line([[m * 40, -42], [m * 74, -40, m * 80, 34, m * 42, 36]], 4, "#9a4043"));
    gloss(m > 0 ? 46 : -66, -38, 11, 4, m > 0 ? 0.1 : -0.5, 0.3);
  });
} };

/* ---------- lungs: the same as the approved Short. They never swell and shrink */
ART.lungs = { hull: [[-54, 4, 46], [54, 4, 46], [-50, -34, 34], [50, -34, 34], [-58, 46, 40], [58, 46, 40], [0, -78, 16], [0, -48, 18]], draw() {
  const lobe = m => [[m * 14, -52], [m * 30, -94, m * 76, -64, m * 90, 6], [m * 100, 60, m * 96, 92, m * 62, 86], m < 0 ? [-34, 82, -16, 62, -14, 30] : [44, 84, 46, 62, 34, 48], ...(m < 0 ? [] : [[22, 36, 14, 34, 14, 22]])];
  for (const m of [-1, 1]) S(lobe(m), "#ec9c90", "#b25a55", 14, 0.55, 0.16);
  A(0.6, () => { line([[-88, 22], [-64, 24, -40, 40, -22, 56]], 3.4, "#c0695f"); line([[-80, -18], [-62, -10, -44, -8, -28, -10]], 3.4, "#c0695f"); line([[84, -6], [70, 16, 58, 34, 44, 52]], 3.4, "#c0695f"); });
  line([[0, -100], [0, -44]], 13, "#a9b9bd"); line([[0, -100], [0, -44]], 10, "#f2f1f0");
  for (let y = -94; y < -52; y += 9) line([[-5, y], [5, y]], 2.4, "#b9c9cb");
  for (const m of [-1, 1]) { line([[0, -46], [m * 14, -28, m * 34, -14]], 8, "#f2f1f0"); for (const [a, b] of [[60, -28], [66, 10], [46, 34]]) line([[m * 32, -15], [m * 44, (b - 14) / 2, m * a, b]], 5, "#f2f1f0"); }
  gloss(-52, -52, 12, 5, -0.8, 0.28);
} };

/* ---------- heart with its great vessels */
ART.heart = { hull: [[-16, 14, 58], [18, 20, 60], [30, 52, 40], [-10, -62, 40], [26, -58, 34], [-50, -50, 26], [56, -34, 26], [-52, 34, 26]], draw(t, o = {}) {
  if (!o.bare) {   /* bare: the heart alone, when the picture draws its vessels itself (never a loose vein by the windpipe) */
  tube([[-44, -98], [-44, -30]], 21, "#5f93ad", "#2f566d"); tube([[-42, 30], [-46, 50, -46, 58, -46, 66]], 19, "#5f93ad", "#2f566d");
  for (const [x, y, e] of [[2, -100, -3], [18, -104, 0], [34, -98, 4]]) tube([[x, -70], [x + e, y]], 10, "#e2665d", "#8d3136");
  tube([[-14, -20], [-22, -88, 56, -104, 56, -44], [56, -30]], 27, "#e2665d", "#8d3136"); }
  S([[-58, -16], [-66, -44, -34, -56, -18, -40], [-4, -24, -10, 10, -30, 22], [-50, 22, -58, 6, -58, -16]], "#b94b4a", "#6e242e", 9);
  S([[-40, -22], [-12, -46, 34, -46, 62, -26], [92, 0, 82, 56, 40, 88], [34, 94, 26, 92, 18, 88], [-30, 66, -72, 30, -40, -22]], "#db5f58", "#84283a", 16, 0.55, 0.17);
  if (!o.bare) tube([[0, 6], [2, -28, 14, -50, 44, -56]], 24, "#5f93ad", "#2f566d");
  S([[50, -30], [66, -42, 84, -28, 76, -12], [66, -10, 54, -14, 50, -30]], "#b94b4a", "#6e242e", 6);
  line([[20, -6], [36, 20, 34, 52, 28, 80]], 5, "#f3c8a0"); line([[33, 22], [46, 26, 54, 34, 60, 44]], 4, "#f3c8a0"); line([[-26, 6], [-20, 26, -6, 44, 10, 56]], 4, "#f3c8a0");
  gloss(-22, -12, 13, 5, -0.6, 0.26);
} };

/* ---------- pictures that fill a round window */
const micro = (bg, fn) => function (t) { K.ctx.save(); circ(0, 0, 100); K.ctx.clip(); fill(bg); fn(t); K.ctx.restore(); };
const cutCount = cells => cells.filter(c => Math.hypot(c[0], c[1]) + c[2] > 100 && Math.hypot(c[0], c[1]) - c[2] < 100).length;
const note = (name, cells) => K.log({ k: "set", id: name, cut: cutCount(cells), n: cells.length, a: K.alpha() });

const FAT = [[-34, -32, 45], [56, -44, 41], [26, 38, 47], [-62, 52, 42], [-112, -8, 36], [8, -112, 36], [106, 24, 36], [-28, 118, 34], [94, 104, 40], [-96, -92, 38], [110, -100, 30]];
const fatPath = (x, y, r, w) => { K.ctx.beginPath(); for (let i = 0; i <= 40; i++) { const a = i / 40 * TAU, q = r * (1 + 0.03 * Math.sin(3 * a + w) + 0.025 * Math.sin(2 * a - w)); K.ctx[i ? "lineTo" : "moveTo"](x + Math.cos(a) * q, y + Math.sin(a) * q); } K.ctx.closePath(); };
ART["fat-cells"] = { micro: true, hull: [[0, 0, 100]], draw: micro("#5c2c39", t => {
  note("fat-cells", FAT);
  line([[-110, 22], [-60, 4, -30, 24, -8, 8], [14, -8, 22, -26, 8, -60], [4, -80, 14, -100, 20, -120]], 11, "#c24f4b"); line([[-110, 22], [-60, 4, -30, 24, -8, 8], [14, -8, 22, -26, 8, -60], [4, -80, 14, -100, 20, -120]], 6, "#dd7268");
  FAT.forEach(([x, y, r], i) => {
    const w = i + 0.5 * cyc(t, 9, i * 0.13);
    shaded(() => fatPath(x, y, r, w), "#e9cf92", "#a9793c", 9, 9, 0.4, 0.2);                // thin rim of the cell
    shaded(() => fatPath(x, y, r * 0.87, w), "#fbeec2", "#dcb56c", 10, 10, 0.5, 0.3);       // one large store of fat
    const a = i * 2.1 + 0.6; oval(x + Math.cos(a) * r * 0.91, y + Math.sin(a) * r * 0.91, r * 0.17, r * 0.08, a + Math.PI / 2); fill("#8a4f86");   // its nucleus, pushed to the edge
    gloss(x - r * 0.4, y - r * 0.5, r * 0.2, r * 0.09, -0.7, 0.6);
  });
}) };

const FIBRES = [[-96, -50], [-60, -78], [-18, -62], [26, -80], [70, -58], [104, -34], [-84, 2], [-42, -14], [2, -8], [48, -14], [92, 12], [-104, 50], [-62, 46], [-18, 40], [26, 38], [68, 54], [-38, 92], [8, 88], [50, 100], [98, 92], [-84, 96], [0, -110], [-40, -118], [48, -118]].map(([x, y]) => [x, y, 27]);
const hex = (x, y, r) => () => { K.ctx.beginPath(); for (let i = 0; i < 6; i++) { const a0 = i / 6 * TAU + 0.3, a1 = (i + 1) / 6 * TAU + 0.3, m = (a0 + a1) / 2, p = [x + Math.cos(a1) * r, y + Math.sin(a1) * r]; if (!i) K.ctx.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r); K.ctx.quadraticCurveTo(x + Math.cos(m) * r * 1.06, y + Math.sin(m) * r * 1.06, ...p); } K.ctx.closePath(); };
ART.muscle = { micro: true, hull: [[0, 0, 100]], draw: micro("#f0c9ae", () => {           // the cut end of a bundle of muscle fibres
  note("muscle", FIBRES);
  for (const [x, y, r] of FIBRES) {
    shaded(hex(x, y, r - 1.5), "#cf6258", "#83323a", 6, 6, 0.5, 0.16);
    A(0.5, () => { const R = rng(Math.round(x * 31 + y)); for (let i = 0; i < 9; i++) { const a = R() * TAU, d = Math.sqrt(R()) * r * 0.66; circ(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.7); fill("#f0a493"); } });
    oval(x + r * 0.68, y - r * 0.42, 4.6, 2.2, 0.9); fill("#5d2f5d");                      // nuclei sit at the edge of each fibre
  }
}) };

K.redCell = (x, y, r, tilt, squash = 0.62) => { shaded(() => oval(x, y, r, r * squash, tilt), "#d8473f", "#8b2328", r * 0.2, r * 0.2, 0.5, 0.12); oval(x, y, r * 0.5, r * squash * 0.46, tilt); fill("#a52f30", 0.85); };
ART["blood-vessel"] = { micro: true, hull: [[0, 0, 100]], draw: micro("#173c4e", t => {   // a vessel cut along its length, running off both sides of the window
  const wall = [[-130, -44], [-60, -70, 40, -30, 130, -58], [130, 58], [40, 84, -60, 40, -130, 70]];
  shaded(path(wall), "#e58b7c", "#8f3d3c", 0, 10, 0.5, 0.2);
  const inner = path([[-130, -24], [-60, -50, 40, -10, 130, -38], [130, 38], [40, 64, -60, 20, -130, 50]]);
  K.ctx.save(); inner(); fill("#8c2730"); K.ctx.clip();
  A(0.35, () => { K.ctx.translate(0, 12); inner(); fill("#c4453f"); });
  K.ctx.restore(); K.ctx.save(); inner(); K.ctx.clip();
  const N = 14, turns = Math.max(1, Math.round(K.T / 12)), cells = [];                        // evenly spaced, so the window's edge always cuts some
  for (let i = 0; i < N; i++) { const x = -128 + 256 * ((i / N + turns * t / K.T) % 1); cells.push([x, 7 + [-21, 1, 21][i % 3] * (i === N - 1 ? 0.6 : 1) + 9 * Math.sin((x + 30) / 42), 11.5, i]); }
  note("blood-vessel", cells);
  for (const [x, y, r, i] of cells) K.redCell(x, y, r, 0.5 * Math.sin(i * 2.4) + 0.15 * cyc(t, 8, i / 9));
  K.ctx.restore();
  A(0.5, () => { for (let x = -118; x < 125; x += 27) { oval(x, -36 - 9 * Math.sin((x + 40) / 42), 8, 2.6, 0.1); fill("#8f3d3c"); } });
}) };

/* ---------- one cell: membrane, nucleus and a few parts inside */
ART.cell = { hull: [[0, 0, 98]], draw(t) {
  const out = r => () => { K.ctx.beginPath(); for (let i = 0; i <= 60; i++) { const a = i / 60 * TAU, q = r * (1 + 0.018 * Math.sin(3 * a + 0.5 * cyc(t, 8)) + 0.012 * Math.sin(5 * a + 1)); K.ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * q, Math.sin(a) * q); } K.ctx.closePath(); };
  shaded(out(94), "#3f9a98", "#0f4350", 16, 16, 0.6, 0.2);
  K.ctx.save(); out(90)(); K.ctx.strokeStyle = "#bfe9dc"; K.ctx.lineWidth = 3; K.ctx.stroke(); out(83)(); K.ctx.lineWidth = 2; K.ctx.stroke(); out(81)(); fill("#15566a"); K.ctx.restore();
  const mito = (x, y, r) => K.at(x, y, 1, r, () => { shaded(() => K.rr(-17, -9, 34, 18, 9), "#f0a06a", "#a75a33", 4, 4); line([[-10, 5], [-7, -5], [-3, 5], [1, -5], [5, 5], [9, -4]], 2.4, "#8f4a2a"); });
  mito(-46, 34, -0.6); mito(46, -44, 0.5); mito(34, 50, 0.1);
  for (let i = 0; i < 3; i++) line([[-64 + i * 6, -8 - i * 9], [-56 + i * 5, -34 - i * 3, -30, -52 - i * 5 + i * 8]], 4, "#8fd0c3");
  for (const [x, y, r] of [[54, 10, 6], [-20, 62, 5], [6, -66, 5], [62, -14, 4], [-62, 8, 4]]) ball(x, y, r, "#95ca5b", "#4f7f2a");
  ball(2, 2, 33, "#7c6fb5", "#3d3470"); circ(8, 6, 11); fill("#544890"); line([[-18, -8], [-8, -20, 8, -22, 18, -14]], 3, "#a79bd8");
} };
})();
