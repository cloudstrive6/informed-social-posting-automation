/**
 * The last finished set, kept whole while the one fix round runs (2026-12-17, run 49955095501: a fix round re-rendered a
 * finished, voiced Short in place, its finish could never write over the earlier final, and the piece was lost).
 *
 * Before a fix round starts, every file of the finished piece (script, voice, timing, shots, post, silent picture, mix,
 * final video, cover, finish report, check results) is copied to `kept/`, with the state's step records as they were. The
 * fix round then works on the piece's own folder. The finished video and cover there are removed (their copies in `kept/`
 * keep their bytes), so the fix round's finish writes a final of its own and the kit's rule that a final's bytes never
 * change stays true for each final. Only a fix round that passes everything replaces the set; a fix round that fails, pauses
 * or can't run puts the kept set back (restoreKept), so a fix round never leaves a piece worse off than before it.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Issue } from "./schema.js";
import { shouldFindings } from "./settings.js";
import { loadJson, saveJson, type Piece, type State } from "./state.js";

export const KEPT = "kept";
/**
 * The fix round's own logs and reports, copied here before the kept set comes back, so what made it stop can still be read
 * (2026-12-20: a fix round's final hear check failed, and putting the kept set back removed its report and log). Saved with
 * the piece in the private store; never part of a set.
 */
export const FIX_ROUND = "fix-round";
const STATE = "state.json";

/** Files that belong to the set: everything but the state file, the kept copy itself, the fix round's record and what is never saved (store.ts). */
const own = (f: string) => f !== STATE && !f.startsWith(`${KEPT}/`) && !f.startsWith(`${FIX_ROUND}/`) && !/^(look|voice)\/|\.work-[0-9a-f]+\/|\.part$/.test(f);
/** The fix round's record: its logs and its JSON reports, never its pictures, sound or video. */
const record = (f: string) => f.startsWith("logs/") || (!f.includes("/") && f.endsWith(".json"));
function filesIn(dir: string, at = dir): string[] {
  if (!existsSync(at)) return [];
  return readdirSync(at, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? filesIn(dir, join(at, e.name)) : e.isFile() ? [relative(dir, join(at, e.name)).replaceAll("\\", "/")] : []));
}
const copy = (from: string, to: string) => { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); };

/** What the kept copy holds besides its files: the step records and warnings the finished set had. */
export interface KeptState { steps: State["steps"]; fix: State["fix"]; rerun: State["rerun"]; warnings?: string[]; notes?: string[]; postOf?: number; /** where the fix round this set outlived stopped, and why */ fixFailed?: string; fixStop?: string; at: string }

export const hasKept = (p: Piece) => p.has(`${KEPT}/${STATE}`);

/**
 * Copy the finished set to kept/, then take its final video and cover out of the working folder. Never twice. A post-only
 * round ("video-stays") makes no new video, so there the final video stays where it is and only the cover goes.
 */
export function keepFinished(p: Piece, at = new Date().toISOString(), finals: "clear" | "video-stays" = "clear") {
  if (hasKept(p)) throw new Error("a finished set is already kept");
  rmSync(p.path(KEPT), { recursive: true, force: true });
  for (const f of filesIn(p.dir).filter(own)) copy(p.path(f), p.path(`${KEPT}/${f}`));
  // written last: a kept copy without its state file doesn't count, so a lost runner can't leave half a copy that looks kept
  saveJson(p.path(`${KEPT}/${STATE}`), { steps: structuredClone(p.state.steps), fix: structuredClone(p.state.fix), rerun: [...p.state.rerun], warnings: p.state.warnings, notes: p.state.notes, postOf: p.state.postOf, fixFailed: p.state.fixFailed, fixStop: p.state.fixStop, at } satisfies KeptState);
  if (finals === "clear") clearFinals(p); else rmSync(p.path(p.cover), { force: true });
}

/** The working folder's final video and cover go, so a fix round's finish and cover make their own. Their kept copies stay. */
export function clearFinals(p: Piece) {
  for (const f of [p.video, p.cover]) if (!p.has(`${KEPT}/${f}`) && p.has(f)) throw new Error("a final would be lost: it isn't kept");
  for (const f of [p.video, p.cover]) rmSync(p.path(f), { force: true });
}

/**
 * Put the kept set back as the piece's working set: its files exactly, and its step records. The piece's counters, its
 * used fix round and its findings stay as they are now, so nothing is counted twice or given back. The kept copy stays
 * until dropKept, so a fix round can go on with only its parts that need no voice (onFixFailed).
 */
export function restoreKept(p: Piece) {
  if (!hasKept(p)) throw new Error("there's no kept finished set");
  const k = loadJson<KeptState>(p.path(`${KEPT}/${STATE}`)), kept = filesIn(p.path(KEPT)).filter(f => f !== STATE);
  rmSync(p.path(FIX_ROUND), { recursive: true, force: true });
  for (const f of filesIn(p.dir).filter(own).filter(record)) copy(p.path(f), p.path(`${FIX_ROUND}/${f}`));
  for (const f of filesIn(p.dir).filter(own)) rmSync(p.path(f), { force: true });
  for (const f of kept) copy(p.path(`${KEPT}/${f}`), p.path(f));
  // the step records, and the fix and rerun lists they were made with, so no step of the kept set looks changed and runs again
  p.state.steps = structuredClone(k.steps); p.state.fix = structuredClone(k.fix); p.state.rerun = [...k.rerun];
  if (k.postOf === undefined) delete p.state.postOf; else p.state.postOf = k.postOf;
  if (k.fixFailed === undefined) delete p.state.fixFailed; else p.state.fixFailed = k.fixFailed;
  if (k.fixStop === undefined) delete p.state.fixStop; else p.state.fixStop = k.fixStop;
  const warnings = [...new Set([...(k.warnings ?? []), ...(p.state.warnings ?? [])])];
  if (warnings.length) p.state.warnings = warnings;
  p.save();
}

/** The kept set as a piece of its own, to judge without touching the working folder. Read only: it is never saved. */
export function keptView(p: Piece): Piece {
  const k = loadJson<KeptState>(p.path(`${KEPT}/${STATE}`));
  const refuse = () => { throw new Error("the kept set is only read"); };
  return Object.create(p, { dir: { value: p.path(KEPT) }, state: { value: { ...structuredClone(p.state), steps: k.steps, fix: k.fix, rerun: k.rerun } }, save: { value: refuse }, write: { value: refuse } }) as Piece;
}

/** The fix round is over: its set passed, or the kept set is back. Removes the kept copy. */
export function dropKept(p: Piece) {
  rmSync(p.path(KEPT), { recursive: true, force: true });
}

/**
 * The checks whose should-fixes may warn with "warn": medical and trust. The owner ruled on medical first (2026-12-17 NZ),
 * then, asked whether the trust check's should-fixes ("likely to mislead") should also warn and let a finished Short
 * book, answered "Yes, trust warns too" (2026-12-17 NZ). The copy check's should-fixes still block. Must-fixes, the trust
 * rules and fixed-list coverage, a check without a result, cover safety and technical faults always block. A constant:
 * only the owner widens it.
 */
export const WARN_CHECKS: readonly string[] = ["medical", "trust"];
/** Would this finding of this check block if it stays, whatever else happens (settings.ts shouldFindings)? A finding of an unknown check blocks. */
export const blocksAnyway = (i: Pick<Issue, "severity">, check: string | undefined, mode = shouldFindings()) =>
  i.severity === "must" || (i.severity === "should" && (mode === "block" || !WARN_CHECKS.includes(check ?? "")));
/**
 * Which final check found this finding, by its own words in the check files on disk. Every check file that holds it counts:
 * when the same words are also a finding of a check that may not warn, that check is the answer, so it blocks (review 8).
 */
export function checkOf(p: Piece, i: Pick<Issue, "severity" | "problem">): string | undefined {
  const found = ["medical", "picture", "anatomy", "copy", "trust"].filter(name => {
    const f = `check-${name}.json`;
    return p.has(f) && !!loadJson<{ issues?: Issue[] }>(p.path(f)).issues?.some(x => x.problem === i.problem && x.severity === i.severity);
  });
  return found.find(name => !WARN_CHECKS.includes(name)) ?? found[0];
}

/**
 * A step of the fix round stopped (a skip, a start limit, or a voice that can't be paid for). The last finished set comes
 * back, whole, and the gate then judges it (checks.ts settle): it books when nothing in it blocks, and stops otherwise.
 * Returns whether the piece goes on (runSteps). A script fix can only fail here when its finding blocks anyway (a should-fix
 * that needs a voice is never bought with "warn", and blocks with "block"), so nothing else is lost with it.
 */
export function onFixFailed(p: Piece, step: string, why: string): boolean {
  if (p.state.fixRound !== 1 || !hasKept(p)) return false;
  restoreKept(p);
  dropKept(p);
  p.state.fixFailed = step; p.state.fixStop = why.slice(0, 1500);
  p.save();
  console.error(`[${p.state.piece}] the fix round stopped at ${step}; the last finished set is back, and the fix round's own logs and reports are kept privately in ${FIX_ROUND}/`);
  return true;
}

/**
 * A fix round started on older code has no kept copy, and works on the finished set in place: its finish can never write
 * the final again, and a failure leaves a mixed set (2026-12-17, S1 and S3). Such a piece, once resumed, gets its last
 * finished set back first (store.ts restoreFinishedSet). This says whether it needs that.
 */
export const oldFixRound = (p: Piece) => p.state.fixRound === 1 && !hasKept(p) && !!p.state.steps.finish && Object.keys(p.state.fix).length > 0
  && p.has("gate.json") && loadJson<{ result?: string }>(p.path("gate.json")).result === "FIX";

/**
 * After its last finished set is back (store.ts restoreFinishedSet), an older fix round's own picture and post fixes go on,
 * as the one fix round they were: a failed script fix never loses them (2026-12-17, S1 stopped at the writer before its
 * shot fixes ran; S3's finish failed after them). The set is kept first, so they work on a copy. Its script fixes are
 * never bought again: they stand as they are. Returns whether a fix goes on.
 */
export function resumeOldFix(p: Piece, was: State["fix"]): boolean {
  const rest: State["fix"] = { ...(was.shots ? { shots: was.shots } : {}), ...(was.post ? { post: was.post } : {}) };
  if (was.script?.length) p.state.unfixed = [...(p.state.unfixed ?? []), ...was.script.map(i => ({ ...i, why: "an older code's fix round couldn't change the script" }))];
  // nothing to fix without a voice, or a script finding that blocks whatever the picture fixes do: no AI is spent on it
  if (!Object.keys(rest).length || was.script?.some(i => blocksAnyway(i, checkOf(p, i))) || p.state.fixRound !== 1 || Object.keys(p.state.fix).length || hasKept(p)) { p.save(); return false; }
  delete p.state.fixFailed; delete p.state.fixStop;   // before the set is kept, so they don't come back with it
  keepFinished(p);
  p.state.fix = rest;
  p.save();
  return true;
}
