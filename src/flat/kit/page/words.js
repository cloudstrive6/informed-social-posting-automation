/* Words in the open space of a world. No boxes or panels: a soft shade of the world's own dark colour sits behind them and fades with them.
 * A tag is the one exception. It's a small luggage tag on a thread, tied to the object it names. */
(() => {
const { C, P, A, G, at, rr, fill, circ, pr, clamp } = K;
const SIZES = { title: [[104, 52], [96, 48]], body: [[62, 42], [58, 40]], small: [[40, 36], [38, 34]] };

/** fit a block of words into a width */
K.block = (b, w, wide) => { const f = K.fit(b.text, Math.min(w, b.w || w), b.lines || 3, b.sizes || SIZES[b.k][wide ? 1 : 0], b.k === "small" ? 700 : 800); return { ...b, ...f, weight: b.k === "small" ? 700 : 800, h: f.size * 1.12 * f.rows.length }; };
/** blocks that share a slot take turns in the same place. Returns the rows of slots and their total height */
K.stackUp = (blocks, gap = 26) => {
  const slots = []; for (const b of blocks) { const s = slots.find(q => q.id === (b.slot || b.id)); if (s) { s.h = Math.max(s.h, b.h); s.list.push(b); } else slots.push({ id: b.slot || b.id, h: b.h, list: [b] }); }
  return { slots, h: slots.reduce((s, q) => s + q.h, 0) + gap * Math.max(0, slots.length - 1), w: Math.max(0, ...blocks.map(b => b.w)), gap };
};
K.placeStack = (st, x, top, align) => { let y = top; for (const s of st.slots) { for (const b of s.list) Object.assign(b, { x, align, y: y + b.h / 2 }); y += s.h + st.gap; } };

/* which words of a block are highlighted: the first place the highlight phrase appears */
function marks(b) {
  if (!b.hi) return null; const w = b.rows.join(" ").split(" "), q = b.hi.split(" "), n = x => x.toLowerCase().replace(/[^a-z0-9%]/g, "");
  for (let i = 0; i + q.length <= w.length; i++) if (q.every((x, j) => n(x) === n(w[i + j]))) return [i, i + q.length];
  return null;
}
K.tone = "#07152b";                                       // the current place's own dark colour
const shade = tone => P.sprite(`shade${tone}`, 100, 100, () => { K.ctx.fillStyle = P.rad(0, 0, 0, 100, P.range(10, i => [i / 9, P.rgba(tone, i === 9 ? 0 : +(Math.exp(-3.4 * (i / 9) ** 2) - 0.033).toFixed(3))])); K.ctx.fillRect(-100, -100, 200, 200); }, { res: 0.64 });
K.shadeBox = (x, y, w, h, a) => { const c = K.ctx; if (c.dry || a <= 0.004) return; c.save(); c.globalAlpha *= a; c.translate(x, y); c.scale(w / 200, h / 200); P.put(shade(P.mix(K.tone, "#040a1c", 0.45))); c.restore(); };

/** each word rises a little as it arrives; a marker line is then drawn under the highlight */
const showing = (b, t, out) => [b.until === undefined ? 1 : 1 - pr(t, b.until, 0.16), pr(t, b.from, b.rise || 0.3), out];
/* a soft dark halo that follows the letters, so bright scenery can sit right behind them. Painted once, at half size. Only the shadow is drawn: the letters themselves are far off its canvas */
const HALOS = new Map();
function halo(b, tone) {
  const key = [b.rows.join("|"), b.size, b.weight, b.align, b.lh, b.deep, tone].join(); if (HALOS.has(key)) return HALOS.get(key); if (HALOS.size > 60) HALOS.clear();
  const pad = Math.min(110, b.size * 1.4), s = 0.5, lh = b.lh || 1.12, c = document.createElement("canvas"), x0 = b.align === "left" ? 0 : -b.w / 2; c.width = Math.ceil((b.w + 2 * pad) * s); c.height = Math.ceil((b.h + 2 * pad) * s);
  const g = c.getContext("2d"), far = 4000; g.font = `${b.weight} ${b.size * s}px Brand`; g.textBaseline = "middle"; g.textAlign = "left"; g.lineJoin = "round"; g.shadowOffsetX = far; g.shadowColor = P.mix(tone, "#040a1c", 0.5);
  K.letters(() => { for (const [blur, line, n] of [[0.5, 0.16, 2], [0.2, 0.3, b.deep ? 4 : 2]]) for (let k = 0; k < n; k++) { g.shadowBlur = b.size * blur * s * 2; g.lineWidth = b.size * line * s; b.rows.forEach((r, i) => { const w = K.textW(r, b.size, b.weight), x = (b.align === "left" ? 0 : -w / 2) - x0, y = b.h / 2 + (i - (b.rows.length - 1) / 2) * b.size * lh; g.strokeText(r, (x + pad) * s - far, (y + pad) * s); }); } });
  const q = { c, x: x0 - pad, y: -b.h / 2 - pad, w: c.width / s, h: c.height / s }; HALOS.set(key, q); return q;
}
/** (x, y): the block's anchor, and the middle of its height */
K.halo = (b, x, y, a, tone = K.tone) => { if (a > 0.004 && !K.ctx.dry) { const q = halo(b, tone); A(a, () => K.ctx.drawImage(q.c, x + q.x, y + q.y, q.w, q.h)); } };
K.shadeBlock = (b, t, out, tone = K.tone) => { const a = Math.min(...showing(b, t, out)); K.halo(b, b.x, b.y, 0.82 * a, tone); K.shadeBox(b.align === "left" ? b.x + b.w / 2 : b.x, b.y, b.w * (b.tight ? 1.1 : 1.45) + (b.tight ? 130 : 330), b.h * (b.tight ? 1.1 : 1.7) + (b.tight ? 70 : 250), 0.62 * a); };
K.drawBlock = (b, t, out) => {
  const until = b.until === undefined ? 1 : 1 - pr(t, b.until, 0.16), gone = Math.min(out, until), inn = pr(t, b.from, b.rise || 0.3); if (Math.min(gone, inn) <= 0.004) return;
  const lh = b.size * 1.12, hl = marks(b), lit = b.lit === undefined ? 0 : pr(t, Math.max(b.lit, b.from + 1), 0.5), col = b.k === "title" ? C.off : b.color || C.off, words = b.rows.map(r => r.split(" ")), space = K.textW(" ", b.size, b.weight); let wi = 0;
  if (b.lit !== undefined) K.log({ k: "state", id: `${b.id} lit`, v: lit > 0.5 ? 1 : 0 });
  b.rows.forEach((r, i) => {
    const y = b.y + (i - (b.rows.length - 1) / 2) * lh, widths = words[i].map(w => K.textW(w, b.size, b.weight)), total = widths.reduce((x, q) => x + q, 0) + space * (widths.length - 1), left = b.align === "left" ? b.x : b.x - total / 2;
    let x = left, low = 1, high = 0, from = null, to = null;
    words[i].forEach((w, j) => {
      const at0 = b.from + 0.03 * wi * (b.quick ? 0 : 1), a = pr(t, at0, b.rise || 0.26), on = hl && wi >= hl[0] && wi < hl[1]; low = Math.min(low, a); high = Math.max(high, a); if (on) { from ??= x; to = x + widths[j]; }
      A(Math.min(a, gone), () => K.text(w, x, y + (1 - a) * 30, b.size, b.paint || col, { weight: b.weight, align: "left", quiet: true, shadow: true })); x += widths[j] + space; wi++;
    });
    if (from !== null && b.k === "title") { const u = pr(t, b.from + 0.03 * wi + 0.1, 0.45) * gone; if (u > 0.01) { const yy = y + b.size * 0.5; A(0.95, () => P.curve([[from, yy + 3], [from + (to - from) * 0.5 * u, yy - 4], [from + (to - from) * u, yy + 2]], b.size * 0.085, C.mark)); } }   // one headline style: off-white words, the highlight underlined in brand blue
    const al = Math.min(low, gone);
    const seen = Math.max(al, Math.min(high, gone));      // a: the faintest word, for reading time. seen: the clearest, for the list of what's on screen
    A(seen, () => { K.log({ k: "text", s: r, id: `${b.id}#${i}`, role: b.role || b.k, size: b.size, a: K.alpha() * al / Math.max(seen, 1e-9), seen: K.alpha(), color: b.paint || col, bg: null, on: null, group: null, x: left, y: y - b.size * 0.42, w: total, h: b.size * 0.84 }); });
  });
};
/** reads what is really behind the words, just before they are drawn. Only some frames do this */
K.sampleBlocks = (list, t) => { if (K.onText && !K.ctx.dry) for (const [b, out] of list) if (b.from !== undefined && t > b.from + 0.3 && out > 0.99 && (b.until === undefined || t < b.until)) K.onText(b); };

/** a tag tied to an object: the tag and its thread fade as one. anchor: [x, y] on the object. All in the current space */
K.tag = (id, f, x, y, anchor, a, o = {}) => { const pw = K.placeWords; K.placeWords = 1; try { return K.unlocked(() => tagNow(id, f, x, y, anchor, a * pw * (K.molFade ?? 1), o)); }   /* a molecule's label leaves with it */ finally { K.placeWords = pw; } };   // the tag and its thread fade as one   // a tag keeps the look card's own colours
const tagNow = (id, f, x, y, anchor, a, o) => {
  if (a <= 0.004) return; const fs = f.size, w = f.w + fs * 1.7, h = fs * (0.7 + 1.16 * f.rows.length), below = Math.abs(anchor[1] - y) > h / 2 + 4, from = below ? [clamp(anchor[0], x - w / 2 + 18, x + w / 2 - 18), y + Math.sign(anchor[1] - y) * h / 2] : [x + (Math.sign(anchor[0] - x) || 1) * w / 2, clamp(anchor[1], y - h / 2 + 10, y + h / 2 - 10)];   /* the thread leaves from the nearest point of the label's edge, which slides as the target moves: never a jump */
  A(a, () => {
    K.line([from, anchor], 4, C.off); circ(anchor[0], anchor[1], 8); fill(C.off); K.log({ k: "pointer", id, a: K.alpha(), to: K.pt(...anchor), target: o.target, group: id });
    rr(x - w / 2 + 4, y - h / 2 + 6, w, h, 16); fill("#000c14", 0.4); rr(x - w / 2, y - h / 2, w, h, 16); fill(C.off);   // flat: a hard-edged shadow
    rr(x - w / 2, y - h / 2, 12, h, [16, 0, 0, 16]); fill(o.bar || C.coral); K.log({ k: "tag", id, group: id, a: K.alpha(), ...K.box(x - w / 2, y - h / 2, w, h) });
    f.rows.forEach((r, i) => K.text(r, x + 4, y + fs * 0.04 + (i - (f.rows.length - 1) / 2) * fs * 1.16, fs, C.ink, { bg: C.off, id: `${id}#${i}`, role: "tag", group: id }));
  });
  return { w, h };
};
K.tagSize = f => [f.w + f.size * 1.7, f.size * (0.7 + 1.16 * f.rows.length)];
})();
