// Runs every frame without painting it and checks what it would draw.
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
    const problems = checks.finish(); return { info, problems, onscreen: checks.onscreen, frames: checks.seen };
  } finally { await kit.close(); }
}
