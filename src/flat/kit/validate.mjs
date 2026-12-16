// node src/flat/kit/validate.mjs script.json timing.json shots.json [--workers 2] [--recent habits.json]
// Checks the choices, then checks what every frame would draw, and the video's colours on the frames film-colours reads
// (lib/colours.mjs). Exits 0 only when there are no problems. With --look warn, a finding of a check that is only about how
// the video looks (lib/look.mjs) prints as a WARN line and doesn't refuse.
import fs from "node:fs"; import { pathToFileURL } from "node:url";
import { buildPlan, habitProblems, readRecent } from "./lib/plan.mjs";
import { colourProblems } from "./lib/colours.mjs";
import { dryRun } from "./lib/dry.mjs";
import { brief } from "./lib/media.mjs";
import { checkHits, makeHits } from "./lib/music.mjs";
import { splitLook } from "./lib/look.mjs";

export function readJson(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new Error("a JSON file can't be read"); } }
export const say = p => `${p.id}: ${p.msg} (${p.frames} frames, from ${(p.first / 60).toFixed(2)} s)`;
export async function validate(files, opts = {}) {
  const { problems: built, plan } = buildPlan(...files.map(readJson)); if (!plan) return { problems: built, warnings: [], plan: null };
  if (!opts.recent) return { problems: ["recent: --recent is required (the earlier videos' shots.json or habits, or an empty list for a first video)"], plan: null };
  const recent = readJson(opts.recent), same = habitProblems(plan, recent), recentSkipped = readRecent(recent).skipped; if (same.length) return { problems: same, plan: null };
  const dry = await dryRun(plan, opts), hits = makeHits(plan, dry.info), colours = await colourProblems(plan);
  const { problems, warnings } = splitLook([...checkHits(plan, hits), ...dry.problems.map(say), ...colours.map(say)], opts.look);
  return { problems, warnings, plan, info: dry.info, hits, onscreen: dry.onscreen, frames: dry.frames, recentSkipped };
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const a = process.argv.slice(2), w = a.indexOf("--workers"), workers = w >= 0 ? Number(a.splice(w, 2)[1]) : 2, h = a.indexOf("--recent"), recent = h >= 0 ? a.splice(h, 2)[1] : null, l = a.indexOf("--look"), look = l >= 0 ? a.splice(l, 2)[1] : "block";
  if (a.length !== 3 || !(workers >= 1) || !recent || !["warn", "block"].includes(look)) { console.error("use: validate.mjs script.json timing.json shots.json --recent recent.json [--workers 2] [--look warn]"); process.exit(2); }
  try {
    const t = Date.now(), r = await validate(a, { workers, recent, look });
    for (const x of (r.warnings ?? []).slice(0, 60)) console.log("WARN " + x);
    for (const p of r.problems.slice(0, 60)) console.error("PROBLEM " + p);
    if (r.problems.length) { console.error(`${r.problems.length} problems`); process.exit(1); }
    for (const n of r.plan.notes) console.log(`note: ${n}`); if (r.recentSkipped) console.log(`note: ${r.recentSkipped} older recent entries had no worlds and were skipped`);
    console.log(`ok: ${r.plan.shots.length} shots, ${r.plan.N} frames checked in ${((Date.now() - t) / 1000).toFixed(0)} s`);
  } catch (e) { console.error("FAILED " + brief(e)); process.exit(1); }
}
