/* A person, for the story (2026-12-21, the owner: "include characters/people to help/do with the storytelling as well so viewers can relate to them").
 * One friendly, generic adult built from simple shapes, in the kit's flat look: no realistic face (two dots and a small curve), no likeness to anyone,
 * never a patient. The person never holds or shows a medicine, a dose, a needle, a scale or a treatment: only a bowl, a clock or nothing.
 * Same rules as objects.js: about 100 units around 0,0 (head at the top, feet at the bottom), lit from the upper left.
 * o.pose: eating, waiting (looks at a clock), walking, feeling-full (hands on the middle) or thinking. o.look: 0 to 8, chosen by the video's seed (three builds times three skin tones). */
(() => {
const { shaded, line, A, circ, oval, fill, rr, cyc, lerp, C } = K, ART = K.ART;
const SKIN = [["#f2c9a6", "#b98663"], ["#c98f63", "#8a5a3a"], ["#8a5a3e", "#553321"]];
const BUILD = [{ w: 50, hip: 44, head: 25, tall: 0 }, { w: 60, hip: 54, head: 26, tall: -4 }, { w: 72, hip: 64, head: 27, tall: 2 }];
const TOP = [["#3f8fd0", "#225a8c"], ["#e0708f", "#9a3f5c"], ["#2f9fa8", "#1d6470"]], HAIR = ["#7a4f36", "#9a6a42", "#5e4a63"], LEGS = ["#2c3c5e", "#1b2742"];
K.POSES = ["eating", "waiting", "walking", "feeling-full", "thinking"];
K.personLook = seed => ({ build: seed % 3, skin: Math.floor(seed / 3) % 3, top: Math.floor(seed / 9) % 3 });

/** an arm or a leg: from a joint, through an elbow or knee, to a hand or foot. Round ends */
const limb = (pts, w, col, dark) => { line(pts, w + 5, dark); line(pts, w, col); };
const hand = (x, y, skin) => { circ(x, y, 9.5); fill(skin[1]); circ(x - 1, y - 1, 8); fill(skin[0]); };

function person(t, o = {}) {
  const pose = K.POSES.includes(o.pose) ? o.pose : "thinking", L = o.look || { build: 1, skin: 0, top: 0 }, B = BUILD[L.build % 3], skin = SKIN[L.skin % 3], top = TOP[L.top % 3], hair = HAIR[(L.build + L.skin) % 3];
  const walk = pose === "walking", step = walk ? cyc(t, 1.1) : 0, bob = walk ? 2.5 * Math.abs(cyc(t, 1.1)) : 0, sway = cyc(t, 4.4) * (walk ? 0 : 1.2);
  const hy = -72 + B.tall - bob, sh = -44 + B.tall - bob, hipY = 18 - bob, hw = B.w / 2;
  /* legs and shoes */
  const legs = walk ? [[-0.42 * step], [0.42 * step]] : [[0.04], [-0.04]];
  legs.forEach(([a], i) => { const x0 = (i ? 1 : -1) * B.hip * 0.24, knee = [x0 + Math.sin(a) * 38, hipY + Math.cos(a) * 38], foot = [knee[0] + Math.sin(a * 0.6) * 36, Math.min(96, knee[1] + 36)];
    limb([[x0, hipY], knee, foot], 19, LEGS[0], LEGS[1]); oval(foot[0] + (i ? 7 : -7) * (walk ? 1 : 0.6), foot[1] + 4, 14, 7); fill("#1d2233"); });
  /* body: a rounded top over the hips */
  shaded(() => rr(-hw, sh, B.w, hipY - sh + 8, Math.min(24, hw)), top[0], top[1], 8, 8, 0.5, 0.18);
  rr(-B.hip / 2, hipY - 6, B.hip, 16, 8); fill(LEGS[0]);
  A(0.5, () => { rr(-hw + 7, sh + 10, 9, hipY - sh - 14, 4); fill("#ffffff", 0.25); });
  /* neck and head. The face is two dots and a small curve, nothing more */
  rr(-7, hy + 18, 14, 14, 5); fill(skin[1]);
  const tilt = pose === "waiting" ? -0.16 : pose === "thinking" ? 0.12 : pose === "eating" ? 0.06 : 0, hx = Math.sin(tilt) * 10 + sway;
  K.ctx.save(); K.ctx.translate(hx, hy); K.ctx.rotate(tilt);
  shaded(() => circ(0, 0, B.head), skin[0], skin[1], 6, 6, 0.45, 0.14);
  /* hair: three plain styles */
  if (L.build === 0) { K.ctx.beginPath(); K.ctx.arc(0, -2, B.head + 1.5, Math.PI * 1.02, Math.PI * 1.98); K.ctx.quadraticCurveTo(B.head * 0.4, -B.head * 0.55, -B.head * 0.95, -4); K.ctx.closePath(); fill(hair); }
  else if (L.build === 1) { K.ctx.beginPath(); K.ctx.arc(0, -3, B.head + 1.5, Math.PI * 1.05, Math.PI * 1.95); K.ctx.quadraticCurveTo(0, -B.head * 0.45, -B.head * 0.97, -6); K.ctx.closePath(); fill(hair); circ(0, -B.head - 7, 11); fill(hair); }
  else { for (let i = 0; i < 7; i++) { const a = Math.PI * (1.02 + i * 0.16); circ(Math.cos(a) * B.head * 0.92, Math.sin(a) * B.head * 0.92 - 1, 9); fill(hair); } }
  const look = pose === "waiting" ? [4, -5] : pose === "eating" ? [1, 3] : [2, -1];
  /* a friendly face: two dot eyes with a small light in each, and a small smile (an open round mouth while eating). Still no nose, lips or likeness */
  for (const s of [-1, 1]) { circ(s * 8.5 + look[0], -1 + look[1], 3.9); fill("#1d2233"); circ(s * 8.5 + look[0] - 1.2, -2.3 + look[1], 1.2); fill("#ffffff", 0.85); }
  K.ctx.beginPath(); if (pose === "eating") K.ctx.ellipse(look[0], 11 + look[1], 3.4, 2.8, 0, 0, K.TAU); else K.ctx.arc(look[0], 5 + look[1], 7.5, 0.18 * Math.PI, 0.82 * Math.PI); K.ctx.lineWidth = 3; K.ctx.lineCap = "round"; K.ctx.strokeStyle = "#5a2f2a"; if (pose === "eating") fill("#5a2f2a"); else K.ctx.stroke();
  oval(-14 + look[0], 6 + look[1], 4.8, 2.8); fill("#e98d8d", 0.45); oval(14 + look[0], 6 + look[1], 4.8, 2.8); fill("#e98d8d", 0.45);
  K.ctx.restore();
  /* arms and what the hands do */
  const S = [-hw + 4, sh + 9], R = [hw - 4, sh + 9], arm = (from, elbow, at) => limb([from, elbow, at], 15, top[0], top[1]);
  if (walk) { const a = 0.45 * step; arm(S, [S[0] - 4 - Math.sin(a) * 18, S[1] + 30], [S[0] - 2 - Math.sin(a) * 34, S[1] + 58]); hand(S[0] - 2 - Math.sin(a) * 34, S[1] + 60, skin); arm(R, [R[0] + 4 + Math.sin(a) * 18, R[1] + 30], [R[0] + 2 + Math.sin(a) * 34, R[1] + 58]); hand(R[0] + 2 + Math.sin(a) * 34, R[1] + 60, skin); }
  else if (pose === "eating") {                            // a bowl of greens and grains held low, and a spoon that goes up and back down. No portion or amount
    const u = 0.5 + 0.5 * cyc(t, 2.4), bx = 2, by = sh + 46, spoon = [lerp(bx + 10, hx + 8, u), lerp(by - 8, hy + 14, u)];
    arm(S, [S[0] - 6, S[1] + 32], [bx - 22, by + 4]); hand(bx - 22, by + 4, skin);
    shaded(() => { K.ctx.beginPath(); K.ctx.moveTo(bx - 30, by - 6); K.ctx.quadraticCurveTo(bx - 28, by + 22, bx, by + 22); K.ctx.quadraticCurveTo(bx + 28, by + 22, bx + 30, by - 6); K.ctx.closePath(); }, "#f2f1f0", "#93a7ae", 5, 5, 0.5, 0.1);
    oval(bx, by - 6, 30, 7); fill("#d3dee0"); for (const [x, c] of [[-14, "#7fb548"], [-2, "#d0a85c"], [10, "#7fb548"], [18, "#c0584a"]]) { circ(bx + x, by - 8, 6); fill(c); }
    arm(R, [R[0] + 16, R[1] + 26 - 14 * u], [spoon[0] + 6, spoon[1] + 6]); line([[spoon[0] + 4, spoon[1] + 6], [spoon[0] - 6, spoon[1] - 8]], 4, "#c9d4d8"); oval(spoon[0] - 8, spoon[1] - 10, 5, 3.4, 0.9); fill("#c9d4d8"); hand(spoon[0] + 6, spoon[1] + 8, skin);
  } else if (pose === "waiting") {                           // looks up at a plain round clock. Its hands turn; it has no numbers or marks that could read as a scale
    const cx = hw + 34, cy = hy - 4, r = 19;
    arm(S, [S[0] - 8, S[1] + 32], [S[0] - 4, S[1] + 60]); hand(S[0] - 4, S[1] + 62, skin);
    arm(R, [R[0] + 18, R[1] + 6], [cx - 20, cy + 22]); hand(cx - 20, cy + 22, skin);
    circ(cx, cy, r + 4); fill("#14293a"); shaded(() => circ(cx, cy, r), "#f2f1f0", "#a9b9bd", 3, 3, 0.4, 0.1);
    const m = t * 1.6, hr = t * 0.25; line([[cx, cy], [cx + Math.sin(m) * r * 0.78, cy - Math.cos(m) * r * 0.78]], 3, "#2b3a4a"); line([[cx, cy], [cx + Math.sin(hr) * r * 0.5, cy - Math.cos(hr) * r * 0.5]], 4, C.coral); circ(cx, cy, 3); fill("#2b3a4a");
  } else if (pose === "feeling-full") {                         // both hands rest on the middle and move a little, calm: no pain, no distress
    const w = 3 * cyc(t, 2.6), y = hipY - 22;
    arm(S, [S[0] - 10, S[1] + 26], [-8 + w, y]); arm(R, [R[0] + 10, R[1] + 26], [10 + w, y + 4]); hand(-8 + w, y, skin); hand(10 + w, y + 4, skin);
  } else {                                                 // thinking: a hand at the chin, and three dots that come up one by one in a small bubble
    arm(S, [S[0] - 8, S[1] + 32], [S[0] - 4, S[1] + 60]); hand(S[0] - 4, S[1] + 62, skin);
    arm(R, [R[0] + 14, R[1] + 30], [hx + 12, hy + 26]); hand(hx + 12, hy + 26, skin);
    const bx = hw + 14, by = hy - 8; A(0.95, () => { circ(bx - 16, by + 26, 3); fill("#e6f5f7"); circ(bx - 9, by + 18, 4.5); fill("#e6f5f7"); rr(bx - 4, by - 16, 46, 28, 14); fill("#e6f5f7"); });
    for (let i = 0; i < 3; i++) { const on = 0.5 + 0.5 * cyc(t, 1.8, -i * 0.12); circ(bx + 8 + i * 11, by - 2, 3.6); fill(C.blue, 0.35 + 0.65 * on); }
  }
}
/* the space the person takes, for the checks (under-label, caption-clear, in-frame) and the camera: head and hair, body, legs and shoes, and the clock or
   thought bubble beside the head, at its widest build, so no label, note or caption can be placed over any of it */
/* reach: the size cap (film.js heroAt) counts the person by this instead of its hull, and tall: the camera frames it by its height, not by a circle
   round it, so it stands larger: at the old size it read small and plain against the frame (2026-12-21 review). Hair is mid-brown or plum: a darker
   colour was locked to the space's own ink and vanished, so the head read as cut flat */
ART.figure = { tall: true, reach: 0.8, hull: [[0, -78, 36], [0, -22, 40], [0, 28, 36], [0, 76, 28], [70, -80, 28]], draw: person };
})();
