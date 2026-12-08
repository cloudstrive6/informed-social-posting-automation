/* More everyday objects, in the same style and at the same scale as objects.js: about 100 units around 0,0, lit from the upper left. */
(() => {
const { shaded, path, line, A, oval, fill, cyc } = K, ART = K.ART, S = (pts, base, dark, d = 10) => shaded(path(pts), base, dark, d, d, 0.5, 0.16);

/* a jug of water. It has no measuring marks */
ART.jug = { hull: [[-10, -44, 56], [-14, 14, 60], [-14, 44, 52], [62, -6, 34]], draw(t) {
  line([[34, -52], [96, -62, 92, 40, 40, 36]], 17, "#9fc4cf"); line([[34, -52], [96, -62, 92, 40, 40, 36]], 9, "#e6f5f7");
  const glass = [[-62, -88], [-50, -60, -50, -44, -62, -10], [-76, 30, -70, 92, -44, 92], [20, 92], [46, 92, 52, 30, 40, -10], [30, -44, 30, -60, 38, -88]];
  K.ctx.save(); path(glass)(); fill("#bfe3ea", 0.22); K.ctx.clip(); const y = -30, s = 3 * cyc(t, 5); K.ctx.beginPath(); K.ctx.moveTo(-90, y + s); K.ctx.bezierCurveTo(-40, y - 6 + s, 10, y + 6 - s, 60, y - s); K.ctx.lineTo(60, 100); K.ctx.lineTo(-90, 100); K.ctx.closePath(); fill("#4fc0e0"); A(0.5, () => { K.ctx.beginPath(); K.ctx.rect(4, -80, 70, 190); fill("#1a86ab"); }); oval(-12, y, 47, 6); fill("#a5e2f2", 0.9); K.ctx.restore();
  line([...glass], 6, "#e6f5f7", { close: true }); oval(-12, -88, 50, 8); K.ctx.strokeStyle = "#e6f5f7"; K.ctx.lineWidth = 5; K.ctx.stroke(); S([[-62, -88], [-84, -98], [-70, -78]], "#e6f5f7", "#9fc4cf", 3); A(0.6, () => line([[-52, -6], [-60, 30, -56, 60, -50, 74]], 7, "#fff"));
} };
/* the phone's screen can be off. K.phoneOff: 1 is dark */
const phone = ART.phone.draw; K.phoneOff = 0;
ART.phone.draw = t => { phone(t); if (K.phoneOff > 0) A(K.phoneOff, () => { K.rr(-42, -85, 84, 170, 14); fill("#14293a"); A(0.35, () => { K.rr(-34, -76, 22, 120, 11); fill("#4c7187"); }); }); };
/* a small cup for small sips */
ART["small-cup"] = { hull: [[0, 2, 50], [0, 40, 46], [-40, 78, 22], [40, 78, 22], [0, 74, 26]], draw(t) {
  oval(0, 84, 74, 13); fill("#a9b9bd"); oval(0, 80, 74, 13); fill("#f2f1f0"); oval(0, 80, 50, 7); fill("#cfdadd");
  const cup = [[-50, -34], [-46, 20, -40, 76, -22, 78], [22, 78], [40, 76, 46, 20, 50, -34]]; S(cup, "#f2b35c", "#a3622d", 12); oval(0, -34, 50, 13); fill("#ffd9a0"); oval(0, -32, 43, 9); fill("#4fc0e0"); oval(-9 + 2 * cyc(t, 4), -34, 22, 3.4); fill("#d5f2f9", 0.9);
  K.ctx.save(); path(cup)(); K.ctx.clip(); K.ctx.beginPath(); K.ctx.rect(-60, 14, 120, 15); fill("#2f9fc4"); K.ctx.restore(); A(0.5, () => line([[-38, -10], [-32, 46]], 6, "#fff"));
} };
})();
