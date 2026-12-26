// Does it look like a film or a slideshow? These measures read only pixels, so they work on any video, four times a second.
// Each "look" keeps every patch's average colour and how much detail it has. The caption and logo areas are left out.
export const EVERY = 15;                                   // one look for every 15 frames
const PER = 4;                                             // looks a second

/** the patches of one quarter-size picture (see pixels.mjs): red, green, blue and detail, one byte each */
export function look(a, g) {
  const PW = g.w / g.gx | 0, PH = g.h / g.gy | 0, out = new Uint8Array(g.n * 4);
  for (let py = 0, k = 0; py < g.gy; py++) for (let px = 0; px < g.gx; px++, k++) {
    let r = 0, gr = 0, b = 0, s = 0, s2 = 0; const n = PW * PH;
    for (let j = 0; j < PH; j++) { let p = ((py * PH + j) * g.w + px * PW) * 3; for (let i = 0; i < PW; i++, p += 3) { r += a[p]; gr += a[p + 1]; b += a[p + 2]; const l = 0.2126 * a[p] + 0.7152 * a[p + 1] + 0.0722 * a[p + 2]; s += l; s2 += l * l; } }
    out[k * 4] = r / n; out[k * 4 + 1] = gr / n; out[k * 4 + 2] = b / n; out[k * 4 + 3] = Math.min(255, 4 * Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)));
  }
  return out;
}
const part = (list, f) => list.filter(f).length / Math.max(1, list.length), at = (list, p) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))] ?? 0; };
export function areas(g) {                                        // patches that aren't behind the captions or the logo
  const tall = g.H > g.W, cellW = g.W / g.gx, cellH = g.H / g.gy, out = [];
  for (let k = 0; k < g.n; k++) { const x = (k % g.gx + 0.5) * cellW, y = (Math.floor(k / g.gx) + 0.5) * cellH; if (!(tall ? (y > 1340 && y < 1580) || (y < 210 && x > 360 && x < 720) : (y > 910 && x > 260 && x < 1660) || (y < 110 && x < 290))) out.push(k); }
  return out;
}
const apart = (a, b, k) => Math.abs(a[k * 4] - b[k * 4]) + Math.abs(a[k * 4 + 1] - b[k * 4 + 1]) + Math.abs(a[k * 4 + 2] - b[k * 4 + 2]);
/** how much of the frame changes between two looks: patches whose colour moves by more than 14 in total */
const moved = (a, b, use) => part(use, k => apart(a, b, k) > 14);
/** the frame's main colour family, 0 to 11 round the colour wheel */
function family(a, use) { let x = 0, y = 0; for (const k of use) { const r = a[k * 4], g = a[k * 4 + 1], b = a[k * 4 + 2]; x += r - (g + b) / 2; y += (g - b) * 0.866; } return Math.floor(((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * 12); }

/** each hue family's count of vivid patches (a spread of 40 or more) in these looks, and how many were vivid */
export function hueCounts(looks, use) {
  const count = new Array(12).fill(0); let vivid = 0;
  for (const a of looks) for (const k of use) { const r = a[k * 4], g = a[k * 4 + 1], b = a[k * 4 + 2]; if (Math.max(r, g, b) - Math.min(r, g, b) < 40) continue; vivid++; count[Math.floor(((Math.atan2((g - b) * 0.866, r - (g + b) / 2) / (2 * Math.PI) + 1) % 1) * 12)]++; }
  return { count, vivid };
}
/** the groups of colour in a hue count: families with at least `least` of the vivid patches, neighbouring families one group */
export function groupsOf(count, vivid, least = 0.02) {
  const on = Array.from({ length: 12 }, (_, f) => (count[f] || 0) >= least * vivid), n = on.filter(Boolean).length;
  return n === 12 ? 12 : on.filter((v, f) => v && !on[(f + 11) % 12]).length;   // the whole wheel: every colour
}
/** how many separate groups of colour the video's vivid patches use (families of at least 2% of them; neighbouring families are one group). One palette still has its accents: coral or gold apart from the ink-teal and blue */
function accents(pick, use) { const { count, vivid } = hueCounts(pick, use); return groupsOf(count, vivid); }
/** looks: one Uint8Array for each 0.25 s, in order */
export function measure(looks, g) {
  const use = areas(g), N = looks.length, fill = looks.map(a => part(use, k => a[k * 4 + 3] >= 16)), move = [], change = [], pick = [], round = v => +v.toFixed(3);   // detail of 4 or more
  for (let i = 2; i < N; i++) move.push(moved(looks[i - 2], looks[i], use));                       // 0.5 s apart
  for (let i = 10; i < N; i++) change.push(moved(looks[i - 10], looks[i], use));                   // 2.5 s apart
  for (let i = PER; i < N; i += 2 * PER) pick.push(looks[i]);                                      // a picture every 2 s
  /* fixed: patches that keep nearly the same colour for the whole video, like a slideshow's background */
  let fixed = 0; for (const k of use) { let v = 0; for (let c = 0; c < 3; c++) { const m = pick.reduce((s, a) => s + a[k * 4 + c], 0) / pick.length; v += pick.reduce((s, a) => s + (a[k * 4 + c] - m) ** 2, 0) / pick.length; } if (Math.sqrt(v) < 25) fixed++; }
  /* fresh: how different each picture is from the most similar one at least 6 s away */
  const fresh = pick.map((a, i) => Math.min(765, ...pick.filter((_, j) => Math.abs(i - j) >= 3).map(b => use.reduce((s, k) => s + apart(a, b, k), 0) / use.length)));
  const second = []; for (let i = 0; i + PER <= move.length; i += PER) second.push(Math.max(...move.slice(i, i + PER)));
  return {
    seconds: round(N / PER), fillLowest: round(at(fill, 0.02)), fillMedian: round(at(fill, 0.5)), moveMedian: round(at(move, 0.5)), stillSeconds: round(part(second, v => v < 0.06)),
    changeMedian: round(at(change, 0.5)), fixed: round(fixed / use.length), fresh: round(at(fresh, 0.5)), colours: accents(pick, use),
  };
}

/** Places whose own drawn colour the owner approved as an exception to film-palette: the check doesn't refuse their own settled
 * shots, and they don't set the video's main family. Nothing else about the check changes. Approved one by one after seeing
 * their frames; this list is the only place the exception lives. 2026-12-15, muscle-fibres: "Allow them as is."
 * 2026-12-16, fat, inside-stomach and liver-tissue in Shorts, as drawn: "Yes, should be alright for now" (drifting-cells,
 * which takes the fat-cells backdrop's colour, was not approved; since 2026-12-26 Shorts can't use that backdrop). */
export const PALETTE_ALLOWED = ["muscle-fibres", "fat", "inside-stomach", "liver-tissue"];
/** One palette for the whole video: each place's colour family, from the looks taken while it is settled (none during a scene change).
 * looks: one per EVERY frames, in order. placeAt(frame): the place's name, or null during a change. Returns {main, places: {name: family}} */
export function paletteOf(looks, g, placeAt) {
  const use = areas(g), by = new Map(), mode = list => { const c = new Map(); for (const v of list) c.set(v, (c.get(v) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]; };
  looks.forEach((a, k) => { const p = placeAt(k * EVERY); if (p) { if (!by.has(p)) by.set(p, []); by.get(p).push(family(a, use)); } });
  const places = Object.fromEntries([...by].map(([p, f]) => [p, mode(f)])), all = [], own = [...by].filter(([p]) => !PALETTE_ALLOWED.includes(p));
  for (const [p, f] of own.length ? own : [...by]) for (let i = 0; i < f.length; i++) all.push(places[p]);
  return { main: mode(all) ?? null, places };
}
/** a place whose family is more than two steps (60 degrees) round the colour wheel from the video's main family is a change of palette */
export function paletteProblems(p) {
  const far = (a, b) => Math.min(Math.abs(a - b), 12 - Math.abs(a - b));
  return Object.entries(p.places).filter(([name, f]) => far(f, p.main) > 2 && !PALETTE_ALLOWED.includes(name)).map(([name, f]) => ({ id: "film-palette", msg: `'${name}' is in another colour family (${f}) from the rest of the video (${p.main}), so the palette changes within the video`, first: 0, frames: 1 }));
}

/** [limit, whether the value must be at least it, what it means, shortest video in seconds].
 * `fixed` and `stillSeconds` come from the approved Short (0.44 and 0.11). The other limits are our own full-screen standard:
 * they sit between the rejected videos and the first good ones, and the approved Short doesn't meet them either. They are judgement calls.
 * film-colours fell from 3 to 2 with the one channel palette: ink-teal and blue are one family, so a video needs at least one more. */
export const FILM_LIMITS = {
  "film-fixed": ["fixed", 0.46, false, "too much of the frame stays the same for the whole video", 30],
  "film-still": ["stillSeconds", 0.2, false, "too many seconds where almost nothing moves", 10],
  "film-fill": ["fillMedian", 0.53, true, "the pictures don't fill the frame", 10],
  "film-empty": ["fillLowest", 0.3, true, "some frames are nearly empty", 10],
  "film-move": ["moveMedian", 0.11, true, "too little of the picture moves", 10],
  "film-change": ["changeMedian", 0.6, true, "the picture changes too little every 2.5 s", 10],
  "film-fresh": ["fresh", 45, true, "the same compositions keep coming back", 30],
  "film-colours": ["colours", 2, true, "the whole video is one colour, with no accents", 30],   // one palette: the ink-teal and blue family, and at least one accent
};
/** problems: the limits this video misses. m: the result of measure() */
export function filmProblems(m) {
  return Object.entries(FILM_LIMITS).filter(([, [key, limit, least, , from]]) => m.seconds >= from && (least ? m[key] < limit : m[key] > limit)).map(([id, [key, limit, least, what]]) => ({ id, msg: `${what} (${m[key]}, but it must be at ${least ? "least" : "most"} ${limit})`, first: 0, frames: 1 }));
}
