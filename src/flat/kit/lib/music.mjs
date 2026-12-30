// What the music needs from the kit: care scenes, the one peak, and hits.json.
// The position rules use the mixer's own arithmetic (python/flat_mix.py), so a peak that passes here can't fail there.
// Whether a scene needs care comes only from script.json's `care`. Nothing here reads the script's words to decide that.
import fs from "node:fs"; import path from "node:path";
import { REPO } from "./browser.mjs";
import { clean } from "./text.mjs";

export const CARES = ["none", "warning", "advice", "urgent", "breathing"];
const KINDS = ["reveal", "change", "label", "peak", "move", "hook"], SR = 48000, PER_FRAME = SR / 60;
const library = path.join(REPO, "assets/flat/library.json");
/** One bar of music, in samples. The music library decides it; the number here is its value on 2026-12-01. */
export const BAR = fs.existsSync(library) ? JSON.parse(fs.readFileSync(library, "utf8")).bar : 106560;
if (!Number.isInteger(BAR) || BAR <= 0) throw new Error("the music library has no valid bar length");
const BEAT = Math.floor(BAR / 4);

/** [start, end] of each run of care scenes, with any pause between two of them. Scenes: [{start, end, care}]. */
export function careZones(scenes) {
  const zones = []; let open = false;
  for (const s of scenes) { if (s.care === "none") open = false; else if (open) zones.at(-1)[1] = s.end; else { zones.push([s.start, s.end]); open = true; } }
  return zones;
}
/** Why a peak can't go at time t (seconds), or null. N is the number of frames. */
export function peakPlace(kind, N, scenes, t) {
  const n = N * PER_FRAME, p = Math.round(t * SR), grid = p % BAR;
  const first = kind === "short" ? p % BEAT : 0, stop = n + first - 4 * BEAT - (n % BEAT);
  const full = kind === "short" ? Math.floor(Math.floor((stop - grid) / BEAT) / 4) : Math.floor((n - grid) / BAR) - 2, bar = Math.round((p - grid) / BAR);
  if (full < 6) return "the video is too short for the music";
  if (!(p > 2 * SR && bar >= 1)) return "the peak is too close to the start";
  if (bar > full - 1 || t > n / SR - 0.35) return "the peak is too close to the end";
  for (const [a, b] of careZones(scenes)) {
    if (t > a - 0.35 && t < b + 0.15) return "the peak is in or beside a care scene";
    if (a > t && !(a - t >= 2)) return "the peak is less than 2 s before a care scene";
  }
  return null;
}

const SMALL = new Set("about above after again also although among another around because been before being below between both could does doing down during each even ever every from have having here into itself just like many might more most much must need only other over same several should some such than that their them then there these they this those though through under until upon very want were what when where which while will with within without would your yours".split(" "));
/** A clearly spoken word: at least 4 letters, not a small linking word, and at least 0.2 s long. */
export const clearWord = w => clean(w.w).replace(/[^a-z]/g, "").length >= 4 && !SMALL.has(clean(w.w)) && w.end - w.start >= 0.2;

/** scene 1's first spoken word, which the music marks as the hook. None if scene 1 needs care */
export const hookAt = plan => (plan.scenes[0].care === "none" && plan.captions[0] ? +plan.captions[0].words[0].start.toFixed(3) : null);
// changes.js: veil peaks at the middle of a whip or zoom. In door(),
// the log zoom is 0.55*smoothstep(u)+0.45*u², fastest at 7/11.
// Reverse the curve on exit. Never infer motion from a change of caption.
const apex = new Map([["whip", 0.5], ["zoom-through", 0.5], ["carry", 7/11], ["out", 4/11]]);
function cameraHits(plan, joins, zones, out) {
  let previous = -Infinity;
  for (const j of joins) {
    if (!apex.has(j.kind) || j.loop || j.calm || j.hold || j.quick || j.medicine || j.steady || j.spoken) continue;
    const span = j.t1 - j.t0, t = j.t0 + span * apex.get(j.kind);
    if (span < 0.6 || span > 1.2 || t < 1 || t >= plan.T - 0.6 || t - previous < 4 ||
        Math.abs(t - plan.peak.t) < 0.7 || zones.some(([a,b]) => j.t1 >= a && j.t0 <= b)) continue;
    const camera = j.kind === "whip" ? (j.dir > 0 ? "right" : "left") : j.kind === "out" ? "out" : "in";
    // Replace the stock shot marker. Reveal, hook and peak still take priority.
    for (let i = out.length - 1; i >= 0; --i) {
      if (out[i].kind === "move" && Math.abs(out[i].t - t) < 0.6) out.splice(i, 1);
    }
    out.push({ t, kind: "change", camera, span: +span.toFixed(3), weight: 0.72 });
    previous = t;
  }
}
/** hits.json. Care scenes have no hits, and neither do the changes into and out of them. */
export function makeHits(plan, info) {
  const zones = careZones(plan.scenes).map(([a, b]) => [a - 0.6, b + 0.15]), out = [];
  for (const s of info.shots) { if (s !== info.shots[0]) out.push({ t: s.t0, kind: "move", weight: 0.4 }); for (const e of s.events) if (e.t > 0.2 && !e.frame && e.kind !== "peak") out.push({ t: e.t, kind: e.kind, weight: e.weight }); }
  if (plan.W > plan.H && !plan.loop) cameraHits(plan, info.joins ?? [], zones, out);
  const ok = out.filter(h => h.t < plan.T - 0.6 && Math.abs(h.t - plan.peak.t) >= 0.3 && !zones.some(([a, b]) => h.t > a && h.t < b)).sort((a, b) => a.t - b.t || b.weight - a.weight), kept = [];
  for (const h of ok) { const l = kept.at(-1); if (l && h.t - l.t < 0.25) { if (h.weight > l.weight) kept[kept.length - 1] = h; } else kept.push(h); }
  const hook = hookAt(plan), list = hook === null ? kept : [...kept.filter(h => Math.abs(h.t - hook) >= 0.25), { t: hook, kind: "hook", weight: 0.8 }];
  return [...list.map(h => ({ t: +h.t.toFixed(3), kind: h.kind, weight: +h.weight.toFixed(2), ...(h.camera ? { camera: h.camera, span: h.span } : {}) })), { t: plan.peak.t, kind: "peak", weight: 1 }].sort((a, b) => a.t - b.t);
}
/** Checks the finished list, exactly as it will be written. */
export function checkHits(plan, hits) {
  const bad = [], zones = careZones(plan.scenes), peaks = hits.filter(h => h.kind === "peak");
  if (!hits.every((h, i) => KINDS.includes(h.kind) && h.t >= 0 && h.t < plan.T && h.weight >= 0 && h.weight <= 1 && (!i || h.t >= hits[i - 1].t))) bad.push("hits: a hit isn't valid or in order");
  if (hits.some(h => zones.some(([a, b]) => h.t >= a && h.t <= b))) bad.push("hits: a hit is inside a care scene");
  const hooks = hits.filter(h => h.kind === "hook"), hook = hookAt(plan); if (hook === null ? hooks.length : hooks.length !== 1 || hooks[0].t !== hook) bad.push("hits: scene 1's first word needs exactly one hook hit, unless scene 1 needs care");
  if (peaks.length !== 1) bad.push(`hits: ${peaks.length} peaks instead of 1`);
  else { if (peaks[0].t !== plan.peak.t) bad.push("hits: the peak isn't on the planner's word"); const why = peakPlace(plan.loop ? "short" : "long", plan.N, plan.scenes, peaks[0].t); if (why) bad.push(`hits: ${why}`); }
  return bad;
}
