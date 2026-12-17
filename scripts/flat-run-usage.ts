// Read-only: how many AI starts a flat space run used, per piece and per agent, from its saved log.
//   gh run view <run id> --log > run.log
//   npx tsx scripts/flat-run-usage.ts run.log [more.log ...]
//   npx tsx scripts/flat-run-usage.ts --selftest
// Give several runs' logs to add up a piece across runs (a piece is its content date and id).
// It only reads the files it is given, and prints counts: no script words, no paths, nothing is sent anywhere.
// A start is one "agent <name>: starting" line (each try is charged on its own); "[AI usage] claude n/75" lines are the
// ledger's reservations, counted beside them as a cross-check. Phases come from the order of the agents in each job:
// planning (topics), lessons, first pass (script to final checks), fix round (any making agent after a final check has
// run, and the checks after it), scoring.
import { readFileSync } from "node:fs";

const PLANNING = ["flat-topic", "flat-topic-check"];
const LESSONS = ["flat-lessons", "flat-lessons-check"];
const SCORING = ["flat-predict", "flat-panel", "flat-review", "flat-visual"];
const CHECKS = ["flat-medical", "flat-picture", "flat-anatomy", "flat-copy", "flat-trust"];
const MAKERS = ["flat-writer", "flat-fact-check", "flat-shots", "flat-post"];
export type Phase = "planning" | "lessons" | "first pass" | "fix round" | "scoring" | "other";
const PHASES: Phase[] = ["planning", "lessons", "first pass", "fix round", "scoring", "other"];

export interface Usage {
  /** piece (or job name when it names none) -> phase -> agent -> starts */
  starts: Map<string, Map<Phase, Map<string, number>>>;
  reserved: Map<string, number>;
  holds: Map<string, number>;
  highest: number;
}

/** The piece a job worked on, from its name ("make (2026-12-01, S7)" gives "2026-12-01 S7"), or the job's own name. */
const pieceOf = (job: string) => {
  const piece = /\b([SL]\d{1,3})\b/.exec(job)?.[1], date = /\b(\d{4}-\d{2}-\d{2})\b/.exec(job)?.[1];
  return piece ? (date ? `${date} ${piece}` : piece) : job.split(" ")[0] || "?";
};

export function readUsage(text: string): Usage {
  const u: Usage = { starts: new Map(), reserved: new Map(), holds: new Map(), highest: 0 };
  const seenCheck = new Map<string, boolean>(), fixing = new Map<string, boolean>();
  for (const raw of text.split(/\r?\n/)) {
    const cols = raw.split("\t"), job = cols.length >= 3 ? cols[0] : "", line = cols.length >= 3 ? cols.slice(2).join("\t") : raw;
    const who = pieceOf(job || "run");
    const res = /\[AI usage\] \S+ (\d+)\/(\d+) /.exec(line);
    if (res) { u.reserved.set(who, (u.reserved.get(who) ?? 0) + 1); u.highest = Math.max(u.highest, Number(res[1])); continue; }
    if (/workflow share of the daily AI limit used|daily AI limit reached/.test(line)) { u.holds.set(who, (u.holds.get(who) ?? 0) + 1); continue; }
    const a = /agent (flat-[a-z-]+): starting \(try \d+/.exec(line)?.[1];
    if (!a) continue;
    let phase: Phase;
    if (PLANNING.includes(a)) phase = "planning";
    else if (LESSONS.includes(a)) phase = "lessons";
    else if (SCORING.includes(a)) phase = "scoring";
    else if (CHECKS.includes(a)) { phase = fixing.get(who) ? "fix round" : "first pass"; seenCheck.set(who, true); }
    else if (MAKERS.includes(a)) { if (seenCheck.get(who)) fixing.set(who, true); phase = fixing.get(who) ? "fix round" : "first pass"; }
    else phase = "other";
    const byPhase = u.starts.get(who) ?? new Map<Phase, Map<string, number>>(); u.starts.set(who, byPhase);
    const byAgent = byPhase.get(phase) ?? new Map<string, number>(); byPhase.set(phase, byAgent);
    byAgent.set(a, (byAgent.get(a) ?? 0) + 1);
  }
  return u;
}

const sum = (m?: Map<string, number>) => [...(m?.values() ?? [])].reduce((x, y) => x + y, 0);

export function report(u: Usage): string {
  const out: string[] = [], who = [...new Set([...u.starts.keys(), ...u.reserved.keys(), ...u.holds.keys()])].sort();
  out.push(["piece", ...PHASES, "starts", "reserved", "holds"].join("\t"));
  let total = 0, reserved = 0;
  for (const w of who) {
    const p = u.starts.get(w), row = PHASES.map(ph => sum(p?.get(ph))), n = row.reduce((x, y) => x + y, 0);
    total += n; reserved += u.reserved.get(w) ?? 0;
    out.push([w, ...row, n, u.reserved.get(w) ?? 0, u.holds.get(w) ?? 0].join("\t"));
  }
  out.push(`run total: ${total} starts, ${reserved} reservations, highest ledger count seen ${u.highest}`);
  out.push("", "per agent:", ["piece", "phase", "agent", "starts"].join("\t"));
  for (const w of who) for (const ph of PHASES) for (const [a, n] of [...(u.starts.get(w)?.get(ph) ?? new Map()).entries()].sort()) out.push([w, ph, a, n].join("\t"));
  return out.join("\n");
}

function selftest() {
  const L = (job: string, msg: string) => `${job}\tRun\t2026-12-01T09:20:00.0000000Z ${msg}`;
  const log = [
    L("plan", "[AI usage] claude 1/75 ok"), L("plan", "[09:20:01] agent flat-topic: starting (try 1, 0 images)"),
    L("plan", "[AI usage] claude 2/75 ok"), L("plan", "[09:20:02] agent flat-topic-check: starting (try 1, 0 images)"),
    ...["flat-writer", "flat-fact-check", "flat-shots", "flat-post", "flat-medical", "flat-trust", "flat-shots", "flat-medical", "flat-predict", "flat-panel"]
      .flatMap((a, i) => [L("make (2026-12-01, S7)", `[AI usage] claude ${3 + i}/75 ok`), L("make (2026-12-01, S7)", `[09:21:00] agent ${a}: starting (try 1, 2 images)`)]),
    L("make (2026-12-01, S8)", "[09:30:00] WARN workflow share of the daily AI limit used"),
  ].join("\n");
  const u = readUsage(log), s1 = u.starts.get("2026-12-01 S7")!;
  const want = { "first pass": 6, "fix round": 2, scoring: 2 } as const;
  for (const [ph, n] of Object.entries(want)) if (sum(s1.get(ph as Phase)) !== n) throw new Error(`${ph}: ${sum(s1.get(ph as Phase))} not ${n}`);
  if (sum(u.starts.get("plan")?.get("planning")) !== 2 || u.reserved.get("2026-12-01 S7") !== 10 || u.holds.get("2026-12-01 S8") !== 1 || u.highest !== 12) throw new Error("plan, reserved, holds or highest wrong");
  if (!/run total: 12 starts, 12 reservations, highest ledger count seen 12/.test(report(u))) throw new Error("report total wrong");
  console.log("flat-run-usage selftest passed");
}

const args = process.argv.slice(2);
if (args[0] === "--selftest") selftest();
else if (!args.length) { console.error("usage: flat-run-usage.ts <saved run log> [...] | --selftest"); process.exit(2); }
else console.log(report(readUsage(args.map(f => readFileSync(f, "utf8")).join("\n"))));
