// Runs every frame without painting it and checks what it would draw. Also makes hits.json's list.
import { openKit } from "./browser.mjs";
import { DrawChecks } from "./checks.mjs";
const CHUNK = 60;

/** inject: JavaScript run in each page before setup. Only the tests use it, to plant faults. */
export async function dryRun(plan, { workers = 2, inject = null } = {}) {
  const kit = await openKit(); let info = null, checks = null;
  try {
    const pages = await Promise.all(Array.from({ length: Math.max(1, workers) }, async () => {
      const p = await kit.page(); if (inject) await p.evaluate(inject); const got = await p.evaluate(q => K.openDry(q), plan); info ||= got; return p;
    }));
    checks = new DrawChecks(plan, info);
    const chunks = Math.ceil(plan.N / CHUNK), jobs = new Map(); let next = 0;
    const start = (p, c) => p.evaluate(([a, b]) => K.records(a, b), [c * CHUNK, Math.min(plan.N, (c + 1) * CHUNK)]).then(r => ({ p, r }));
    for (const p of pages) if (next < chunks) { jobs.set(next, start(p, next)); next++; }
    for (let c = 0; c < chunks; c++) {                     // pages work ahead; the checks read the frames in order
      const { p, r } = await jobs.get(c); jobs.delete(c); if (next < chunks) { jobs.set(next, start(p, next)); next++; }
      r.forEach((rec, i) => checks.frame(c * CHUNK + i, rec));
    }
    if (kit.errors.length) throw new Error("page error: " + kit.errors[0]);
    return { info, problems: checks.finish() };
  } finally { await kit.close(); }
}

const PEAKS = new Set(["subject", "hero-question", "close-up", "number", "chart", "correction", "signal", "journey", "steps", "recap"]);
/** Moments for the music and effects. Warnings, advice and breathing scenes have none, and neither does the change into them. */
export function makeHits(plan, info) {
  const quiet = plan.shots.map((s, i) => [info.shots[i].t0 - 0.6, info.shots[i].t1]).filter((_, i) => plan.shots[i].hitless), out = [];
  for (const s of info.shots) { if (s !== info.shots[0]) out.push({ t: s.t0, kind: "move", weight: 0.4 }); for (const e of s.events) if (e.t > 0.2 && !e.frame) out.push({ t: e.t, kind: e.kind, weight: e.weight, part: s.part }); }
  const ok = out.filter(h => h.t < plan.T - 0.6 && !quiet.some(([a, b]) => h.t >= a && h.t < b)).sort((a, b) => a.t - b.t || b.weight - a.weight), kept = [];
  for (const h of ok) { const l = kept.at(-1); if (l && h.t - l.t < 0.25) { if (h.weight > l.weight) kept[kept.length - 1] = h; } else kept.push(h); }
  const late = kept.filter(h => h.t > plan.T * 0.55 && h.t < plan.T * 0.92 && h.kind !== "move" && PEAKS.has(h.part));   // never on a label, a source or "ask your prescriber" if (late.length) { const top = late.reduce((a, b) => (b.weight > a.weight ? b : a)); top.kind = "peak"; top.weight = 1; }
  return kept.map(h => ({ t: +h.t.toFixed(3), kind: h.kind, weight: +h.weight.toFixed(2) }));
}
