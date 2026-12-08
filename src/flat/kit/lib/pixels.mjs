// Pixel checks on the real frames (raw RGBA). They need nothing but Node, and catch what the drawing checks can't see.
//   pops: a patch that changes in one frame and stays changed (jump), or changes and comes straight back (flash)
//   frozen: nothing at all moves for 0.5 s     dull: no clear change for over 3.6 s     blank: an empty frame     loop: last against first
// Captions change in one frame on purpose, so their area is left out. The drawing checks cover it.
import { EVERY, look } from "./film.mjs";
const Q = 4, PW = 10, PH = 30;                              // quarter size, then patches of 40 x 120 px, like the approved pop scanner
const FLOOR = 1.1, RATIO = 3.4, LEAST = 4, LONE = 9;       // a faint pop (4) counts in two patches; a lone patch needs 9, because a slowing edge that enters it can look like a small jump

export function makeGrid(W, H) {
  const w = W / Q, h = H / Q, gx = Math.floor(w / PW), gy = Math.floor(h / PH), skip = new Uint8Array(gx * gy), cap = W > H ? [300, 925, 1620, 1010] : [60, 1405, 965, 1550];
  for (let y = 0; y < gy; y++) for (let x = 0; x < gx; x++) { const X = x * PW * Q, Y = y * PH * Q; if (X < cap[2] && X + PW * Q > cap[0] && Y < cap[3] && Y + PH * Q > cap[1]) skip[y * gx + x] = 1; }
  return { W, H, w, h, gx, gy, skip, n: gx * gy };
}
/** quarter-size colour picture, averaged */
export function shrink(buf, g) {
  const { W, w, h } = g, out = new Uint8Array(w * h * 3);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 3) {
    let r = 0, gg = 0, b = 0;
    for (let j = 0; j < Q; j++) { let p = ((y * Q + j) * W + x * Q) * 4; for (let i = 0; i < Q; i++, p += 4) { r += buf[p]; gg += buf[p + 1]; b += buf[p + 2]; } }
    out[o] = r >> 4; out[o + 1] = gg >> 4; out[o + 2] = b >> 4;
  }
  return out;
}
/** each patch's mean change, in the colour that changed most */
function change(a, b, g) {
  const out = new Float32Array(g.n), { w, gx, gy } = g;
  for (let py = 0, k = 0; py < gy; py++) for (let px = 0; px < gx; px++, k++) {
    let r = 0, gr = 0, bl = 0;
    for (let j = 0; j < PH; j++) { let p = ((py * PH + j) * w + px * PW) * 3; for (let i = 0; i < PW; i++, p += 3) { r += Math.abs(a[p] - b[p]); gr += Math.abs(a[p + 1] - b[p + 1]); bl += Math.abs(a[p + 2] - b[p + 2]); } }
    out[k] = Math.max(r, gr, bl) / (PW * PH);
  }
  return out;
}
/** each patch's mean brightness, times 64 */
function thumb(a, g) {
  const out = new Uint16Array(g.n), { w, gx, gy } = g;
  for (let py = 0, k = 0; py < gy; py++) for (let px = 0; px < gx; px++, k++) {
    let s = 0; for (let j = 0; j < PH; j++) { let p = ((py * PH + j) * w + px * PW) * 3; for (let i = 0; i < PW; i++, p += 3) s += 0.2126 * a[p] + 0.7152 * a[p + 1] + 0.0722 * a[p + 2]; }
    out[k] = Math.round(64 * s / (PW * PH));
  }
  return out;
}

/** One batch. Feed its frames in order, starting with the frames it shares with the batch before. */
export class PopScan {
  /** busy(i): is frame i inside a scene change? */
  constructor(g, busy = () => false) { this.g = g; this.isBusy = busy; this.small = []; this.one = []; this.two = []; this.first = null; this.problems = []; this.thumbs = []; this.looks = []; }
  push(i, buf) {
    const g = this.g, s = shrink(buf, g), n = this.small.length; if (this.first === null) this.first = i;
    this.one.push(n ? change(s, this.small[n - 1], g) : null); this.two.push(n > 1 ? change(s, this.small[n - 2], g) : null); this.small.push(s); this.thumbs.push(thumb(s, g)); if (i % EVERY === 0) this.looks.push([i, look(s, g)]);
    if (n >= 3) this.look(n - 1);                          // everything about the frame before is now known
    if (n === 1 && i === 1) this.look(1, true);
    if (n > 3) { this.small[n - 4] = null; this.one[n - 4] = this.two[n - 4] = null; }
  }
  /* something that sweeps past comes in from one neighbour and leaves into the opposite one, and is about as strong in both.
   * A real pop or flash stays in its place, and is stronger than whatever moves beside it */
  sweeps(p, before, b, after) {
    const { gx, gy } = this.g, x = p % gx, y = Math.floor(p / gx), min = Math.max(3, 0.45 * b[p])   /* a thin line can straddle two patches, so each half is a little under half as strong */, at = (X, Y) => (X < 0 || Y < 0 || X >= gx || Y >= gy ? -1 : Y * gx + X);
    const was = q => q >= 0 && before[q] > min, next = q => q >= 0 && after[q] > min, some = (list, f) => list.some(([X, Y]) => f(at(X, Y))), off = list => list.every(([X, Y]) => at(X, Y) < 0);
    for (const s of [-1, 1]) {
      const beside = d => [1, 2, 3].flatMap(n => [-1, 0, 1].map(m => [x + d * n, y + m])), above = d => [-1, 0, 1].map(m => [x + m, y + d]);
      for (const side of [beside, above]) { const from = side(-s), to = side(s), a = some(from, was), c = some(to, next); if ((a && c) || (a && off(to)) || (c && off(from))) return true; }
    }
    return false;
  }
  look(k, edge = false) {
    const g = this.g, b = this.one[k], before = this.one[k - 1], after = this.one[k + 1], back = this.two[k + 1]; if (edge || !before || !after || !back) return;
    let jump = 0, flash = 0, at = 0, top = 0;
    for (let p = 0; p < g.n; p++) {
      if (g.skip[p]) continue;
      if (b[p] > LEAST && b[p] > RATIO * Math.max(before[p], after[p], FLOOR) && !this.sweeps(p, before, b, after)) { jump++; at = p; top = Math.max(top, b[p]); }
      const both = Math.min(b[p], after[p]); if (both > LEAST && both > RATIO * Math.max(back[p], FLOOR) && !this.sweeps(p, before, b, after)) { flash++; at = p; }
    }
    const f = this.first + k, crossing = this.isBusy(f), enough = crossing ? jump > 9 : jump > 1 || top > LONE; if (crossing && flash < 4) flash = 0; const where = `near ${(at % g.gx) * PW * Q}, ${Math.floor(at / g.gx) * PH * Q}`; if (enough) this.problems.push({ id: "pixel-pop", msg: `${jump} patches jump in one frame, ${where}`, first: f, frames: 1, top }); if (flash) this.problems.push({ id: "pixel-pop", msg: `${flash} patches flash for one frame, ${where}`, first: f, frames: 1 });
  }
}

/** Whole-video checks, from every frame's thumbnail (one Uint16Array per frame, in order). */
export function wholeVideo(thumbs, g, { loop }) {
  const out = [], N = thumbs.length, diff = (a, b) => { let big = 0, max = 0, sum = 0, n = 0; for (let p = 0; p < g.n; p++) { if (g.skip[p]) continue; const d = Math.abs(a[p] - b[p]) / 64; if (d > 5) big++; if (d > max) max = d; sum += d; n++; } return { big: big / n, max, mean: sum / n }; };
  let last = 0, worst = 0, worstAt = 0, frozen = 0;
  for (let i = 0; i < N; i++) {
    let s = 0, s2 = 0; for (const v of thumbs[i]) { s += v / 64; s2 += (v / 64) ** 2; } const mean = s / g.n, sd = Math.sqrt(Math.max(0, s2 / g.n - mean * mean));
    if (sd < 6 || mean < 8) out.push({ id: "pixel-blank", msg: "the frame is almost empty", first: i, frames: 1 });
    if (i >= 30) {
      const d = diff(thumbs[i], thumbs[i - 30]); if (d.max < 0.35) { if (!frozen++) out.push({ id: "pixel-frozen", msg: "nothing moves for 0.5 s", first: i - 30, frames: 30 }); } else frozen = 0;
      if (d.big >= 0.02) { const gap = i - 15 - last; if (gap > worst) { worst = gap; worstAt = last; } last = i - 15; }
    }
  }
  if (N - last > worst) { worst = N - last; worstAt = last; }
  if (worst > 198) out.push({ id: "pixel-dull", msg: `no clear change for ${(worst / 60).toFixed(1)} s`, first: worstAt, frames: worst });
  if (loop) { const d = diff(thumbs[0], thumbs[N - 1]); if (d.mean > 1.2 || d.max > 12) out.push({ id: "pixel-loop", msg: `the last frame doesn't match the first (${d.mean.toFixed(2)} on average, ${d.max.toFixed(1)} at most)`, first: N - 1, frames: 1 }); }
  return { problems: out, longestDull: +(worst / 60).toFixed(2) };
}
/** The worst of the unboxed words the page sampled: {ratio, need}. Large words (40 px and up) need 3, smaller ones 4.5. */
export const worstContrast = (seen, contrast) => seen.filter(x => x.back).map(x => ({ ratio: contrast(x.color, x.back), need: x.size >= 40 ? 3 : 4.5 })).reduce((a, b) => (b.ratio / b.need < a.ratio / a.need ? b : a), { ratio: 99, need: 1 });
/** the busiest background behind any words (how much its brightness varies), and the dimmest line of the limits */
export const wordTrouble = seen => ({ busy: Math.max(0, ...seen.filter(x => x.back).map(x => x.busy || 0)), limit: Math.min(255, ...seen.filter(x => x.limit !== undefined).map(x => x.limit)), covered: Math.max(0, ...seen.map(x => x.covered || 0)) });
export const BUSIEST = 34, LIMIT_LEAST = 222, MOST_COVERED = 0.03;              // brightness steps out of 255. Both are judgement calls: the limits' own colour is 241
/** One frame's problems with its words. A frame is only kept when this list is empty */
export function wordProblems(seen, contrast) {
  const low = worstContrast(seen, contrast), q = wordTrouble(seen), out = [];
  if (low.ratio < low.need) out.push({ id: "pixel-contrast", msg: `unboxed words have a contrast of ${low.ratio.toFixed(1)}, but they need ${low.need}` });
  if (q.busy > BUSIEST) out.push({ id: "pixel-busy", msg: `the background behind some words is too busy (${q.busy.toFixed(0)}, but it must be at most ${BUSIEST})` });
  if (q.limit < LIMIT_LEAST) out.push({ id: "pixel-limits", msg: `a line of the limits isn't fully bright (${q.limit.toFixed(0)})` });
  if (q.covered > MOST_COVERED) out.push({ id: "pixel-covered", msg: `something covers ${Math.round(q.covered * 100)}% of some words inside a place` });
  return out;
}
/** The flat look, measured on one full-size RGBA frame. Returns {texture, glow}, both as parts of the frame.
 *  texture: tiny specks of grain or stipple. A pixel counts when it is brighter or darker than all four neighbours by more than 4 levels,
 *           on every third row. Flat shapes, their edges and lines of 3 px or more have none; a few round specks hardly count.
 *  glow:    soft halos and light falloff. On a quarter-size picture, a run of 10 or more pixels (40 px) that keeps rising or falling gently,
 *           by 0.6 to 6 levels a pixel and at least 14 in all, with no hard edge in it, rising from about the line's usual brightness to well above it.
 *           The page's own gentle ink gradient is far below this, and the dark shade behind words falls the other way. */
export function flatness(buf, W, H, skip = []) {
  const lum = p => 0.2126 * buf[p] + 0.7152 * buf[p + 1] + 0.0722 * buf[p + 2];
  let specks = 0, seen = 0;
  for (let y = 2; y < H - 2; y += 3) for (let x = 2; x < W - 2; x++) {
    const p = (y * W + x) * 4, v = lum(p), n = [lum(p - 4), lum(p + 4), lum(p - 4 * W), lum(p + 4 * W)]; seen++;
    if (n.every(q => v - q > 4) || n.every(q => q - v > 4)) specks++;
  }
  const w = W >> 2, h = H >> 2, L = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += lum(((y * 4 + j) * W + x * 4 + i) * 4); L[y * w + x] = s / 16; }
  const soft = new Uint8Array(w * h);
  const scan = (n, len, at) => {                          // one line of the quarter-size picture
    let start = 0, way = 0; const all = Array.from({ length: len }, (_, k) => L[at(k)]).sort((x, y) => x - y), mid = all[len >> 1];
    /* light falloff: it rises from about the line's usual brightness to something clearly brighter. A dark shade behind words falls below it instead */
    const close = end => { const a = L[at(start)], b = L[at(end)]; if (end - start >= 10 && Math.abs(b - a) >= 14 && Math.max(a, b) > mid + 12 && Math.min(a, b) <= mid + 6) for (let k = start; k <= end; k++) soft[at(k)] = 1; };
    for (let k = 1; k < len; k++) {
      const d = L[at(k)] - L[at(k - 1)], s = Math.abs(d) >= 0.6 && Math.abs(d) <= 6 ? Math.sign(d) : 0;
      if (!s || s !== way) { close(k - 1); start = k - 1; way = s; }
    }
    close(len - 1);
  };
  for (let y = 0; y < h; y++) scan(y, w, k => y * w + k);
  for (let x = 0; x < w; x++) scan(x, h, k => k * w + x);
  for (const [x, y, bw, bh] of skip) { const pad = Math.max(12, bh * 0.6), x0 = Math.max(0, Math.floor((x - pad) / 4)), x1 = Math.min(w - 1, Math.ceil((x + bw + pad) / 4)), y0 = Math.max(0, Math.floor((y - pad) / 4)), y1 = Math.min(h - 1, Math.ceil((y + bh + pad) / 4)); for (let yy = y0; yy <= y1; yy++) soft.fill(0, yy * w + x0, yy * w + x1 + 1); }   // words and their own shadows are the approved caption and title style, not light in the picture
  let glow = 0; for (const v of soft) glow += v;
  return { texture: specks / seen, glow: glow / (w * h) };
}
export const GLOW_MOST = 0.03, TEXTURE_MOST = 0.005;       // clean flat frames measure up to 0.023 and 0.0002; a small soft glow 0.035, light grain 0.07
/** one frame's flat-look problems */
export function flatProblems(buf, W, H, skip = []) {
  const q = flatness(buf, W, H, skip), out = [];
  if (q.glow > GLOW_MOST) out.push({ id: "pixel-glow", msg: `soft light halos cover ${(100 * q.glow).toFixed(1)}% of the frame, but they must stay under ${100 * GLOW_MOST}%` });
  if (q.texture > TEXTURE_MOST) out.push({ id: "pixel-texture", msg: `fine grain or stipple covers ${(100 * q.texture).toFixed(2)}% of the frame, but it must stay under ${100 * TEXTURE_MOST}%` });
  return out;
}
export const PIXEL_CHECKS = {
  "pixel-glow": "the look is flat: no soft halos or light falloff", "pixel-texture": "the look is flat: no grain or stipple texture",
  "film-palette": "one palette: every place keeps the video's own colour family",
  "pixel-covered": "nothing is drawn over the words inside a place",
  "pixel-busy": "nothing too busy is behind any words", "pixel-limits": "every line of the limits is fully bright in the finished picture",
  "pixel-pop": "no one-frame jumps or flashes, including across every batch join", "pixel-frozen": "something moves in every 0.5 s", "pixel-dull": "a clear change on screen at least every 3.3 s", "pixel-blank": "no empty frame", "pixel-loop": "a Short's last frame matches its first", "pixel-contrast": "words and captions stand out from what is really behind them" };
