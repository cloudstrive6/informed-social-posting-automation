/* Everyday objects, papers, plain medicine forms and molecules. Same rules as anatomy.js: about 100 units around 0,0.
 * No people, hands, scales, brands, numbers or readings. Medicine never moves by itself and has no marks, window or needle. */
(() => {
const { shaded, path, line, A, circ, oval, fill, rr, lerp, cyc, C } = K, ART = K.ART;
const S = (pts, base, dark, d = 10, k = 0.5, hi = 0.16) => shaded(path(pts), base, dark, d, d, k, hi);
const B = (x, y, w, h, r, base, dark, d = 8, k = 0.5) => shaded(() => rr(x, y, w, h, r), base, dark, d, d, k, 0.16);
const gloss = (x, y, a, b, r, al = 0.32) => { oval(x, y, a, b, r); fill("#fff", al); };
const bars = (x, y, w, n, gap, c, h = 7) => { for (let i = 0; i < n; i++) { rr(x, y + i * gap, w * [1, 0.82, 0.94, 0.6][i % 4], h, h / 2); fill(c); } };

/* ---------- food and drink */
ART.water = { hull: [[0, -50, 58], [0, 0, 56], [0, 50, 52]], draw(t) {
  const glass = [[-50, -86], [-38, 78], [-37, 90, -30, 92, -22, 92], [22, 92], [30, 92, 37, 90, 38, 78], [50, -86]];
  K.ctx.save(); path(glass)(); fill("#bfe3ea", 0.2); K.ctx.clip();
  const y = -44, s = 3 * cyc(t, 5); K.ctx.beginPath(); K.ctx.moveTo(-60, y + s); K.ctx.bezierCurveTo(-20, y - 5 + s, 20, y + 5 - s, 60, y - s); K.ctx.lineTo(60, 100); K.ctx.lineTo(-60, 100); K.ctx.closePath(); fill("#4fc0e0");
  A(0.5, () => { K.ctx.beginPath(); K.ctx.moveTo(14, -80); K.ctx.lineTo(60, -80); K.ctx.lineTo(60, 100); K.ctx.lineTo(4, 100); K.ctx.closePath(); fill("#1a86ab"); });
  oval(0, y, 47, 6); fill("#a5e2f2", 0.9); K.ctx.restore();
  line([[-50, -86], [-38, 78], [-37, 90, -30, 92, -22, 92], [22, 92], [30, 92, 37, 90, 38, 78], [50, -86]], 6, "#e6f5f7"); oval(0, -86, 50, 7); K.ctx.strokeStyle = "#e6f5f7"; K.ctx.lineWidth = 5; K.ctx.stroke();
  A(0.55, () => line([[-34, -66], [-28, 40]], 7, "#fff"));
} };
ART["hot-drink"] = { hull: [[-12, 12, 66], [58, 8, 34], [-10, 64, 46], [-12, -30, 56]], draw() {
  line([[44, -14], [92, -22, 92, 44, 38, 36]], 15, "#a9b9bd"); line([[44, -14], [92, -22, 92, 44, 38, 36]], 10, "#f2f1f0");
  B(-72, -42, 122, 122, 30, "#f2f1f0", "#8aa0a8", 14); rr(-72, 8, 122, 22, 0); fill(C.blue);
  oval(-11, -42, 61, 15); fill("#dfe6e6"); oval(-11, -41, 52, 11); fill("#7a4a33"); oval(-22, -43, 26, 4, -0.06); fill("#a36a4a", 0.8);
  oval(-11, 82, 72, 11); fill("#a9b9bd"); oval(-11, 79, 72, 11); fill("#dfe6e6"); B(-72, 20, 122, 58, 28, "#f2f1f0", "#8aa0a8", 14); rr(-72, 14, 122, 18, 0); fill(C.blue);
} };
ART.toast = { hull: [[0, -22, 78], [0, 24, 76], [-60, 70, 32], [60, 70, 32], [0, 74, 30]], draw() {
  oval(0, 74, 96, 18); fill("#a9b9bd"); oval(0, 70, 96, 18); fill("#f2f1f0"); oval(0, 69, 66, 10); fill("#cfdadd");
  const slice = d => [[-52 + d, 66 - d], [-52 + d, -8], [-86 + d, -24, -74 + d, -78 + d, -30, -76 + d], [30, -76 + d], [74 - d, -78 + d, 86 - d, -24, 52 - d, -8], [52 - d, 66 - d]];
  S(slice(0), "#c98a4b", "#7d4a22", 10); S(slice(9), "#f3cf94", "#cc9450", 8, 0.35);
  A(0.6, () => { for (const [x, y] of [[-24, -40], [12, -50], [30, -18], [-10, -8], [22, 22], [-28, 28], [0, 44], [-34, -2]]) { oval(x, y, 5, 3, x); fill("#cf9a58"); } });
} };
ART.soup = { hull: [[0, 10, 86], [-40, 30, 50], [40, 30, 50], [66, -50, 30]], draw() {
  line([[88, -74], [40, -8]], 10, "#a9b9bd"); line([[87, -75], [40, -8]], 6, "#e6eeee");
  S([[-92, -8], [-88, 48, -50, 74, 0, 74], [50, 74, 88, 48, 92, -8]], "#4fa3b8", "#1a5266", 15); rr(-34, 70, 68, 14, 7); fill("#2a6479");
  oval(0, -8, 92, 25); fill("#8fd0dc"); oval(0, -6, 80, 19); fill("#f0b95e"); oval(-10, -10, 52, 9); fill("#f8d48c", 0.8);
  for (const [x, y, c] of [[-38, -6, "#95ca5b"], [14, 0, "#e8845a"], [40, -9, "#95ca5b"], [-8, -13, "#e8845a"]]) { oval(x, y, 8, 4.4, x); fill(c); }
} };
ART.meal = { hull: [[0, 0, 96]], draw() {                  // beans, greens and grains, drawn whole; no portions are shown
  shaded(() => circ(0, 0, 94), "#f2f1f0", "#93a7ae", 13, 13, 0.5, 0); circ(0, 0, 70); fill("#d3dee0"); circ(-2, -2, 67); fill("#e9efef");
  for (const [x, y, r] of [[-30, -30, 19], [-8, -42, 17], [-42, -8, 16], [-18, -16, 15]]) { shaded(() => circ(x, y, r), "#7fb548", "#3f6f25", 5, 5); line([[x - r * 0.5, y + r * 0.3], [x, y - r * 0.4, x + r * 0.5, y + r * 0.2]], 2.4, "#a9d977"); }
  for (const [x, y, a] of [[22, -36, 0.4], [40, -22, 1.2], [30, -8, 0.1], [46, 0, 0.8], [12, -20, 1.6], [50, -38, 0.2]]) { shaded(() => oval(x, y, 11, 7, a), "#b5523f", "#6b2a26", 3, 3); gloss(x - 3, y - 3, 3, 1.4, a, 0.5); }
  shaded(() => { K.ctx.beginPath(); K.ctx.ellipse(0, 34, 46, 24, 0, 0, K.TAU); }, "#f1cd83", "#b98a3c", 6, 6);
  for (let i = 0; i < 16; i++) { oval(-34 + (i * 29) % 70, 22 + (i * 17) % 25, 4.6, 2.2, i); fill("#fbe6b4"); }
} };
ART.fruit = { hull: [[-20, 16, 70], [46, 34, 48], [-18, -62, 30]], draw() {
  S([[-20, -32], [-60, -52, -96, -14, -84, 34], [-76, 74, -44, 92, -20, 82], [4, 92, 40, 74, 46, 34], [56, -14, 18, -52, -20, -32]], "#e2665d", "#8d3136", 15);
  line([[-20, -34], [-20, -54, -14, -70, -6, -80]], 7, "#7a4a33"); S([[-12, -60], [4, -84, 34, -84, 46, -70], [30, -52, 6, -48, -12, -60]], "#95ca5b", "#4f7f2a", 6); gloss(-58, -8, 8, 18, 0.35, 0.35);
  K.ball(54, 48, 36, "#f5a94a", "#b5652a"); oval(52, 16, 6, 3); fill("#6b8f3a");
} };

/* ---------- time, home and health tools */
ART.calendar = { hull: [[-40, -30, 62], [40, -30, 62], [-40, 40, 62], [40, 40, 62]], draw() {   // no days to count
  B(-86, -72, 172, 162, 20, "#f2f1f0", "#93a7ae", 12);
  K.ctx.save(); rr(-86, -72, 172, 162, 20); K.ctx.clip(); rr(-86, -72, 172, 50, 0); fill(C.blue); A(0.35, () => { rr(20, -72, 70, 50, 0); fill("#0d5f82"); }); K.ctx.restore();
  for (const x of [-46, 46]) { rr(x - 8, -92, 16, 42, 8); fill("#0b2430"); rr(x - 5, -90, 10, 36, 5); fill("#c9dde2"); }
  rr(-64, 0, 128, 22, 11); fill("#d3dee0"); rr(-64, 38, 74, 22, 11); fill("#d3dee0"); shaded(() => circ(52, 49, 16), "#95ca5b", "#4f7f2a", 4, 4);
} };
ART.clock = { hull: [[0, 0, 94]], draw(t) {
  shaded(() => circ(0, 0, 92), "#4c7187", "#17303f", 13, 13); circ(0, 0, 76); fill("#f2f1f0"); A(0.4, () => { K.ctx.beginPath(); K.ctx.arc(0, 0, 76, -0.4, 2.2); K.ctx.closePath(); fill("#b8c8cd"); });
  for (let i = 0; i < 12; i++) K.at(0, 0, 1, i * K.TAU / 12, () => { rr(-2.5, -70, 5, i % 3 ? 9 : 16, 2.5); fill("#36566b"); });
  K.at(0, 0, 1, 0.9, () => { rr(-4, -42, 8, 48, 4); fill("#0b2430"); }); K.at(0, 0, 1, 2.4 + K.TAU * t / Math.max(1, K.T) * Math.max(1, Math.round(K.T / 14)), () => { rr(-3, -60, 6, 68, 3); fill(C.blue); }); circ(0, 0, 8); fill("#0b2430");
} };
ART.bed = { hull: [[-70, 4, 34], [-36, 20, 34], [10, 26, 32], [58, 28, 34], [-86, -30, 22], [0, 52, 26], [80, 54, 24], [-78, 54, 24]], draw() {   // an empty bed with its head end raised
  for (const x of [-84, 78]) { rr(x, 40, 10, 34, 4); fill("#213d4e"); }
  B(-96, -64, 15, 122, 7, "#4c7187", "#17303f", 5); B(-92, 36, 184, 18, 8, "#36566b", "#14293a", 5); B(84, 8, 13, 48, 6, "#4c7187", "#17303f", 4);
  S([[-80, 36], [-80, -14], [-74, -22, -66, -20, -60, -16], [-12, 12], [78, 12], [88, 12, 88, 36, 78, 36]], "#f2f1f0", "#93a7ae", 7, 0.5, 0);
  S([[-16, 10], [20, 4, 50, 6, 84, 10], [90, 22, 88, 32, 82, 38], [-10, 38], [-20, 30, -22, 18, -16, 10]], "#3f9fc0", "#17586f", 8);
  K.at(-54, -19, 1, 0.53, () => B(-20, -11, 44, 21, 10, "#d7ecf2", "#8aa9b5", 4));
} };
ART.cuff = { hull: [[-38, 20, 58], [52, 28, 46], [8, -50, 40], [-40, -30, 34]], draw() {   // a home blood pressure cuff; its display is always blank
  line([[-24, -34], [-16, -96, 54, -92, 52, -10]], 10, "#14293a"); line([[-24, -34], [-16, -96, 54, -92, 52, -10]], 5, "#4c7187");
  S([[-92, -14], [-92, -44, -2, -44, -2, -14], [-2, 52], [-2, 82, -92, 82, -92, 52]], "#2f7f9b", "#123f52", 11); oval(-47, -18, 45, 17); fill("#9fd0de"); oval(-47, -16, 34, 11); fill("#123f52"); rr(-40, 12, 32, 48, 6); fill("#5fb0c8");
  B(14, -16, 80, 92, 16, "#f2f1f0", "#93a7ae", 9); rr(24, -5, 60, 42, 8); fill("#123f52"); line([[32, 24], [46, 8]], 5, "#2f7f9b"); circ(54, 56, 10); fill(C.green);
} };
ART.dumbbell = { hull: [[-64, 0, 46], [64, 0, 46], [0, 0, 44]], draw() {
  K.at(0, 0, 1, -0.3, () => { rr(-60, -8, 120, 16, 6); fill("#a9c0c9"); rr(-60, 2, 120, 6, 3); fill("#6f8a96"); for (const m of [-1, 1]) { B(m * 88 - 11, -26, 22, 52, 9, "#36566b", "#14293a", 6); B(m * 64 - 15, -44, 30, 88, 12, "#4c7187", "#17303f", 8); } });
} };
ART.shoe = { hull: [[-52, 0, 48], [-10, 18, 46], [46, 24, 46], [-60, 36, 30], [80, 38, 22]], draw() {
  S([[-92, 44], [-92, -8], [-92, -36, -62, -46, -40, -40], [-26, -22], [-6, 2, 30, 4, 62, 14], [90, 22, 98, 34, 96, 50]], "#2f9fc4", "#125068", 13);
  S([[-96, 46], [98, 46], [100, 62, 92, 68, 80, 68], [-82, 68], [-94, 68, -98, 60, -96, 46]], "#f2f1f0", "#93a7ae", 7);
  for (let i = 0; i < 4; i++) line([[-24 + i * 14, -16 + i * 8], [-10 + i * 13, -28 + i * 9]], 5, "#f2f1f0"); line([[-70, 20], [-40, 32, 0, 22, 34, 34]], 6, C.green);
} };
ART.phone = { hull: [[0, -50, 58], [0, 0, 54], [0, 50, 58]], draw() {
  B(-50, -96, 100, 192, 22, "#36566b", "#101f2b", 12); rr(-41, -84, 82, 168, 13); fill("#f2f1f0"); A(0.5, () => { K.ctx.save(); rr(-41, -84, 82, 168, 13); K.ctx.clip(); path([[41, -84], [41, 84], [-30, 84]])(); fill("#d3e3e7"); K.ctx.restore(); });
  circ(0, -14, 30); fill(C.green); K.ctx.save(); K.ctx.translate(0, -14); K.ctx.rotate(-0.72);            // a plain call button
  line([[-12, -2], [-10, 9, 10, 9, 12, -2]], 6.5, "#fff"); K.ctx.fillStyle = "#fff"; for (const m of [-1, 1]) { rr(m * 12 - 5.5, -10, 11, 12, 4); K.ctx.fill(); } K.ctx.restore();
  bars(-26, 34, 52, 2, 15, "#8aa9b5"); rr(-14, -92, 28, 5, 2.5); fill("#101f2b");
} };

/* ---------- papers and conversation. The lines on them are never words */
const sheet = (x, y, w, h) => { B(x, y, w, h, 12, "#f2f1f0", "#93a7ae", 9); };
ART.label = { hull: [[0, -46, 64], [0, 0, 64], [0, 46, 64]], draw() {
  K.at(7, 5, 1, 0.07, () => sheet(-64, -90, 128, 176)); K.at(0, 0, 1, -0.035, () => { sheet(-66, -92, 132, 180); rr(-48, -74, 70, 15, 7); fill(C.blue); bars(-48, -44, 96, 4, 17, "#a9bcc3"); rr(-48, 28, 96, 40, 8); K.ctx.strokeStyle = "#4c7187"; K.ctx.lineWidth = 4; K.ctx.stroke(); bars(-36, 39, 72, 2, 12, "#4c7187", 5); });
} };
ART.study = { hull: [[-14, -40, 66], [-14, 34, 66], [40, 34, 44], [74, 74, 26]], draw() {
  K.at(-14, -2, 1, -0.05, () => { sheet(-64, -88, 128, 172); rr(-46, -70, 60, 14, 7); fill(C.green); bars(-46, -40, 92, 4, 17, "#a9bcc3"); bars(-46, 34, 60, 3, 15, "#a9bcc3"); });
  line([[60, 58], [86, 86]], 19, "#14293a"); line([[60, 58], [86, 86]], 12, "#4c7187"); circ(36, 32, 37); fill("#9fdcec", 0.5); K.ctx.strokeStyle = "#14293a"; K.ctx.lineWidth = 13; K.ctx.stroke(); K.ctx.strokeStyle = C.mint; K.ctx.lineWidth = 7; K.ctx.stroke(); A(0.7, () => line([[16, 30], [18, 14, 28, 10]], 6, "#fff"));
} };
ART.clipboard = { hull: [[0, -44, 68], [0, 8, 66], [0, 50, 66]], draw() {
  B(-70, -82, 140, 176, 18, "#b9824f", "#6f4526", 10); rr(-57, -66, 114, 148, 9); fill("#f2f1f0"); B(-30, -96, 60, 28, 10, "#4c7187", "#17303f", 6); circ(0, -86, 5); fill("#c9dde2");
  for (let i = 0; i < 3; i++) { circ(-36, -32 + i * 40, 11); fill("#d9ecd0"); line([[-41, -32 + i * 40], [-37, -27 + i * 40], [-30, -38 + i * 40]], 4.5, "#5f9a35"); bars(-14, -42 + i * 40, 60, 2, 13, "#a9bcc3", 6); }
} };
ART.talk = { hull: [[-28, -30, 70], [34, 34, 62], [-60, 34, 26], [62, 80, 22]], draw(t) {  // two speech bubbles; nobody is drawn
  const s = 1.5 * cyc(t, 6);
  K.at(0, s, 1, 0, () => { S([[-92, -62], [-92, -82, -82, -90, -62, -90], [16, -90], [36, -90, 46, -82, 46, -62], [46, -16], [46, 4, 36, 12, 16, 12], [-34, 12], [-66, 42], [-62, 12], [-82, 12, -92, 4, -92, -16]], C.blue, "#0d5f82", 12); for (let i = 0; i < 3; i++) { circ(-51 + i * 28, -39, 8.5); fill("#f2f1f0"); } });
  K.at(0, -s, 1, 0, () => { S([[-28, 18], [-28, 0, -18, -8, 0, -8], [72, -8], [90, -8, 98, 0, 98, 18], [98, 44], [98, 62, 90, 70, 72, 70], [76, 98], [44, 70], [0, 70], [-18, 70, -28, 62, -28, 44]], "#f2f1f0", "#93a7ae", 10); bars(-6, 12, 82, 3, 17, "#7d97a3", 8); });
} };

/* ---------- medicine: plain, still, no brand, dose mark, window, needle or use */
ART.tablet = { medicine: true, hull: [[0, 0, 92]], draw() {
  oval(6, 44, 74, 20); fill("#03131f", 0.4);
  shaded(() => oval(0, 22, 78, 46), "#c3d1d5", "#6f8791", 8, 14, 0.5, 0); shaded(() => oval(0, 2, 78, 46), "#f2f1f0", "#b6c6cb", 12, 10, 0.5, 0.2); oval(0, 1, 63, 34); K.ctx.strokeStyle = "#d9e3e5"; K.ctx.lineWidth = 4; K.ctx.stroke(); gloss(-28, -18, 18, 7, -0.35, 0.8);
} };
ART.pen = { medicine: true, hull: [[-60, 50, 34], [-30, 26, 34], [0, 0, 36], [30, -26, 34], [60, -50, 34]], draw() {   // a capped pen: no window, dial or needle
  K.at(0, 0, 1, -0.7, () => { B(-98, -19, 88, 38, 17, "#9fb4bb", "#4c6570", 8); B(-18, -22, 96, 44, 12, "#f2f1f0", "#93a7ae", 9); B(70, -18, 28, 36, 12, "#4c7187", "#17303f", 6); rr(-16, -22, 8, 44, 3); fill("#4c7187"); A(0.6, () => line([[-84, -9], [-30, -9]], 5, "#fff")); });
} };
ART.vial = { medicine: true, hull: [[0, -64, 40], [0, -14, 56], [0, 44, 60]], draw() {
  const glass = [[-21, -52], [-21, -44], [-24, -34, -52, -34, -52, -10], [-52, 78], [-52, 90, -46, 94, -36, 94], [36, 94], [46, 94, 52, 90, 52, 78], [52, -10], [52, -34, 24, -34, 21, -44], [21, -52]];
  K.ctx.save(); path(glass)(); fill("#cfe9ef", 0.38); K.ctx.clip(); rr(-60, -4, 120, 110, 0); fill("#dff3f7", 0.6); A(0.35, () => { rr(24, -60, 40, 170, 0); fill("#5f93a3"); }); K.ctx.restore();
  line(glass, 5, "#e6f5f7", { close: true }); rr(-52.5, 18, 105, 52, 0); fill("#f2f1f0"); A(0.35, () => { rr(26, 18, 26.5, 52, 0); fill("#93a7ae"); });
  B(-29, -78, 58, 30, 6, "#b9c9cf", "#5c7682", 6); B(-24, -92, 48, 18, 6, "#4c7187", "#17303f", 5); for (let i = 0; i < 5; i++) line([[-20 + i * 10, -68], [-20 + i * 10, -56]], 2.4, "#7d97a3"); A(0.5, () => line([[-38, -10], [-38, 8]], 7, "#fff"));
} };

/* ---------- one correct molecule, large */
for (const type of Object.keys(K.MOLS)) ART[type] = { molecule: true, hull: type === "water-molecule" ? [[0, 8, 78]] : [[-56, 0, 40], [0, 0, 44], [56, 0, 40]], draw(t) { K.molecule(type, 0, type === "water-molecule" ? -8 : 0, type === "carbon-dioxide" ? 31 : 40, 0.1 * cyc(t, 7)); } };

/* a subject at x, y with radius R. Soft, natural movement for anatomy and objects; none at all for medicine and lungs */
K.subject = (name, t, x, y, R, o = {}) => {
  const a = ART[name]; if (!a) throw new Error("unknown subject " + name);
  const ph = (K.hash(name) % 100) / 100, still = a.medicine || a.micro || name === "lungs", s = R / 100;
  const wob = still ? 0 : 1, kx = 1 + 0.012 * wob * cyc(t, 4.3, ph), ky = 1 - 0.012 * wob * cyc(t, 4.3, ph), rot = (o.rot || 0) + (still ? 0 : 0.022 * cyc(t, 6.1, ph + 0.3)), dy = still ? 0 : R * 0.022 * cyc(t, 5.2, ph);
  K.G(o.a ?? 1, () => {
    K.ctx.save(); K.ctx.translate(x, y + dy); K.ctx.rotate(rot); K.ctx.scale(s * kx, s * ky);
    K.log({ k: "obj", id: o.id || name, kind: name, role: o.role || "subject", a: K.alpha(), medicine: !!a.medicine, pair: o.pair || null, group: o.group || null, scene: o.scene ?? null, pose: [...K.pt(0, 0), s, rot], hull: a.hull.map(([hx, hy, hr]) => [...K.pt(hx, hy), hr * K.scaleNow()]) });
    a.draw(t); K.ctx.restore();
  }, [x, y, R * 1.25, R * 1.25]);
};
})();
