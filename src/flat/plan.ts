/**
 * Chooses what to make. Each run first continues any piece that stopped part-way, and then makes pieces for the earliest
 * posting date, from today to LIMITS.planDays ahead, that still has room. A piece that was skipped, or found no topic,
 * still counts for its date, so nothing retries forever.
 */
import { slotGiveUpAfter } from "../lib/aiBudget.js";
import { config } from "../lib/config.js";
import { targetsFor, type ContentItem } from "../lib/items.js";
import { addDays, localDate } from "../lib/time.js";
import { assertPieceId } from "../plan/pieceIds.js";
import type { CoveredTopic } from "../plan/planDay.js";
import { sourceUrl, type Agent } from "./agent.js";
import { longDays, slotDay } from "./release.js";
import { topicCheckSchema, topicsSchema, type Topic, type TopicCheck } from "./schema.js";
import { flatQuota, LIMITS, SAME_PLANS, OWN_VOICE_STOP, SLOT_VOICE_STOP, VOICE_STOPPED, SPOKEN_NAMES, weekHasRoom, type Limits, type Mode, type VideoKind } from "./settings.js";
import { flatCodeHash, publicReason, skipPiece, type Piece, type State } from "./state.js";
import type { Supported } from "./tools.js";
import { noHashtags, straightAll, topicProblems } from "./words.js";

/** A date and id that found no topic. Its slot stays empty. */
export interface NoTopic { date: string; piece: string; reason: string; privateReasons?: string[] }
export interface Ref { date: string; piece: string }

/** The posting date a test piece is made for: two days ahead, as a real piece made in good time. */
export const targetDate = (now: number) => addDays(localDate(config.audience.timezone, new Date(now)), 2);
/** The dates a real run may plan for, in order: today to `days` ahead, in New York. */
export const planDates = (now: number, days: number = LIMITS.planDays) =>
  Array.from({ length: days + 1 }, (_, i) => addDays(localDate(config.audience.timezone, new Date(now)), i));

const unfinished = (s: State) => s.status === "making" || s.status === "paused";

/**
 * Steps after the paid voice whose skip a later code fix can answer without anything new being paid for: the cover (a
 * fixed-code cover since 2026-12-16). Two finished, voiced Shorts were skipped there on 2026-12-16, and the owner wants
 * them posted, not made again.
 */
export const RETRY_GATES: readonly string[] = ["cover"];
/**
 * May this skipped piece continue from where it stopped? Only when it was skipped at a RETRY_GATES step, or after its paid
 * voice and finished video (finishedVideo: it continues from its last finished set, 2026-12-17), on other code than
 * the code that runs now, and was never continued on this code: once per piece per code version, never a loop (and
 * beginRun's run count still caps every piece). A skip with no recorded code (before 2026-12-16) isn't continued.
 */
export function retryable(s: State | undefined, code = flatCodeHash()): boolean {
  return !!s && s.status === "skipped" && (RETRY_GATES.includes(gateOf(s) ?? "") || (finishedVideo(s) && (canStillAct(s) || regateOnly(s)))) && !followupBlocker(s) && s.code !== undefined && s.code !== code && s.retriedOn !== code;
}
/**
 * The follow-up trust check ruled one of the viewers' issues a blocker: false, unsafe, misleading or private. That ruling is
 * about the finished video, not the code, so a new code version never continues it (2026-12-17: its cached answers
 * would only stop it again, and it would take a make job from a fresh piece each time).
 */
export const followupBlocker = (s: State) => /^followup: issue \S+ is a blocker/.test(s.reason ?? "");
/**
 * A finished piece the gate stopped after its one fix round (review 14): its checks are all done and saved, so on new code
 * it goes back to the gate, which judges the saved results again with the rules that run now. It keeps its once-per-code
 * retry, so a rule change can book it, but it never holds planning (finishedFirst), and if the gate stops it again it stops
 * for that code. It can use Claude, always within the piece's own limits, in two ways: checks saved before they answered
 * whether a fault is also in the video are asked again before the gate, once per code (checks.ts reaskOld), and when all
 * that blocks it is in its post text, tags or cover, the gate starts its one post-only round for this code (startPostRound).
 * It never gets a new voice, render or video.
 */
export const regateOnly = (s: State) => finishedVideo(s) && s.fixRound === 1 && /^gate: still failing after the one fix\b/.test(s.reason ?? "");
/**
 * Can a skipped piece with a finished video still do AI work on new code (review 9, 2026-12-17)? Only when it never used
 * its fix round, or when a fix round from older code is still there to continue (its fixes saved, it didn't fail on this
 * code's fix round rules, and the gate didn't judge it). A piece whose fix round fell back to its finished set before the
 * gate stays stopped; one the gate stopped after its fix round only goes back to the gate (regateOnly).
 */
export const canStillAct = (s: State) =>
  (s.fixRound ?? 0) === 0 || (s.fixRound === 1 && Object.keys(s.fix ?? {}).length > 0 && !s.fixFailed && gateOf(s) !== "gate");
/** How many runs a finished piece may hold new planning for (review 9): a pull that fails before it continues can't hold it for ever. */
export const HOLD_RUNS = 2;

/**
 * Before a make job's run: a retryable piece continues from the step it stopped at. Every step it finished is kept (its
 * paid voice first), and the code it continues on is saved first, so a crash can't retry it twice on this code. The old
 * reason goes to the public log. Returns whether it continues.
 */
export function continueRetry(p: Piece, code = flatCodeHash()): boolean {
  if (!retryable(p.state, code)) return false;
  const was = gateOf(p.state);
  console.error(`[${p.state.piece}] continues from the ${was} step once on new code: it was skipped there on older code (${publicReason(p.state.reason ?? "")})`);
  p.state.retriedOn = code; p.state.status = "paused"; p.state.reason = `retry: was skipped at ${was} on older code`;
  p.save();
  return true;
}

/**
 * A failed slot's replacements: S11 replaces S1, then S21, S31, ... (L11 and L21 for L1). Real run 4 (2026-12-09) planned
 * nothing, because every slot from 2026-12-08 to 2026-12-10 had a piece that failed in runs 1 to 3, though some posting
 * times were hours away. Before run 8 (2026-12-09) every slot in the window had used its one replacement, so a slot then
 * got up to 2 replacements (3 attempts). On 2026-12-10 topic rejects and a skipped S21 burned those again across the
 * short window, so REPLACEMENTS is 5 (6 attempts) and planDays is wider until the buffer rebuilds.
 */
export const REPLACES = 10;
export const REPLACEMENTS = 5;
/** the most new pieces of one kind one run may start, replacements included (3 Shorts; a long video's own count is 1) */
export const NEW_PER_RUN = 3;
export const replacementId = (piece: string) => `${piece[0]}${Number(piece.slice(1)) + REPLACES}`;
/** the slot an attempt is for: S1 for S1, S11, S21, ... */
export const slotOf = (piece: string) => { const n = Number(piece.slice(1)); return `${piece[0]}${n > REPLACES ? ((n - 1) % REPLACES) + 1 : n}`; };
/** the attempts at one slot, in order: S1, S11, S21, S31, ... */
export const attemptsAt = (piece: string) => Array.from({ length: REPLACEMENTS + 1 }, (_, k) => `${piece[0]}${Number(piece.slice(1)) + k * REPLACES}`);
const letter = { short: "S", long: "L" } as const;

/** The step a skipped piece stopped at: its reason starts "<step>: ...". Anything else (too many runs) is its own gate. No reason, no gate. */
export const gateOf = (s: State): string | undefined => (s.reason ?? "").split(":")[0].trim().slice(0, 60) || undefined;
/** The step a skipped piece stopped at, counting a fix round that stopped at a step and fell back to its finished set. */
export const stoppedAt = (s: State) => gateOf({ ...s, reason: failedReason(s) });
/** A skip's own reason, or for a fix round that stopped at a step and fell back to its finished set, that step's reason. */
export const failedReason = (s: State) => (s.fixStop && /^gate: still failing after the one fix: it stopped at /.test(s.reason ?? "") ? s.fixStop : s.reason);

/**
 * A slot stops getting replacements once its last `slotGiveUpAfter()` (2) attempts were skipped at the same gate. Every
 * attempt costs many Claude calls (7 to 12 each on 2026-12-14), and a piece that fails the same gate twice is failing for a
 * reason a third topic won't fix. The slot stays empty that day, no more AI is started for it, and the reason goes to the
 * owner's alert (report.ts). `id` is any attempt's id; the answer is the gate, or undefined while the slot may still try.
 *
 * Only skips made on the code that runs now count (`code`, flatCodeHash): a skip records the hash of the flat-space code
 * and prompts it was made on, and one made on other code says nothing against the code after a fix. So a slot that gave
 * up is tried again once the code changes, and gives up again only after `most` more skips at one gate on the new code.
 * A skip with no hash (made before 2026-12-16) counts as it always did. The give-up is still by posting date and slot,
 * and nothing here touches the AI budget: a slot that is tried again starts only what its workflow's share still allows.
 * 2026-12-15: three runs failed at gates that were fixed the same day, and the fourth found its slots already given up.
 */
export function slotGiveUp(states: State[], date: string, id: string, most = slotGiveUpAfter(), code = flatCodeHash()): string | undefined {
  const chain = attemptsAt(id).map(a => states.find(s => s.date === date && s.piece === a));
  const last = chain.reduce((n, s, i) => (s ? i : n), -1);
  if (last < 0) return undefined;
  const tail = chain.slice(Math.max(0, last - most + 1), last + 1);
  if (tail.length < most || tail.some(s => !s || s.status !== "skipped")) return undefined;
  if (tail.some(s => s!.code !== undefined && s!.code !== code)) return undefined;
  const gates = new Set(tail.map(s => gateOf(s!)));
  return gates.size === 1 ? [...gates][0] : undefined; // a skipped piece with no recorded reason has no gate, so it never counts as "the same"
}

/**
 * May a slot's next attempt start from this skipped attempt's approved script (and its voice, if made)? Yes when it was
 * skipped after its script passed the fact check, at a step that doesn't depend on its words: the shots or the render. A script is reused
 * once, so a reused piece that fails again gets a new topic, and the give-up rule (slotGiveUp) still ends a slot that keeps
 * failing at the same step. 2026-12-15: every skip on 2026-12-13/14 at shots, render or voice exit 6 threw away a script
 * that had cost 2 to 8 Claude calls, and the replacement spent 2 more on a new topic.
 */
export function reusable(s: State | undefined): boolean {
  return reuseOf(s) === "work";
}

/**
 * What a slot's next attempt keeps from this skipped attempt. "work": its approved script, fact check and voice (see
 * reusable). "topic": its approved topic and topic check only, with a fresh script: after the voice's finished narration
 * failed (exit 6), which says nothing against the topic but may be the words' fault (the owner, 2026-12-15). Nothing after a
 * script or fact check skip, or any other voice stop, and never twice: a piece that reused anything gets a new topic.
 */
export function reuseOf(s: State | undefined): "work" | "topic" | undefined {
  if (!s || s.status !== "skipped" || s.reusedFrom) return undefined;
  const reason = failedReason(s) ?? "";
  if (/^voice: voice failed \(exit 6\)/.test(reason) && s.steps?.script) return "topic";
  // the builder has no AI and no chance in it: the same script and voice would build the same refused plan again, so only
  // the topic is kept and the script is written afresh (2026-12-15)
  if (/^shots: builder:/.test(reason) && s.steps?.script) return "topic";
  // and the same holds when only the music refused every place the builder's plans put the peak: the same voice builds the
  // same plans, and the mixer answers the same for them, so keeping the script and voice would only repeat the stop
  if (/^shots: the music's peak check found no strong enough peak/.test(reason) && reason.includes(SAME_PLANS) && s.steps?.script) return "topic";
  // and when the render's pixel check refused every plan the builder has for the second it faulted (make.ts, RENDER_FAULTED):
  // found in the render step, or in the shots step of a run that continued after it
  if (/^(render|shots): builder: the render's pixel check refused/.test(reason) && reason.includes(SAME_PLANS) && s.steps?.script) return "topic";
  // and when the final checks' must-fix to the shots named seconds where no other plan shows anything else (make.ts, CHECK_FAULTED)
  if (/^shots: builder: the final checks' must-fix to the shots names a picture/.test(reason) && reason.includes(SAME_PLANS) && s.steps?.script) return "topic";
  // and when every plan kept a note naming a hormone up over words describing another (make.ts, NOTE_OVER_WORDS)
  if (/^shots: builder: every plan keeps a note naming a hormone/.test(reason) && reason.includes(SAME_PLANS) && s.steps?.script) return "topic";
  if (!s.steps?.script) return undefined;
  // never after a voice failure: exit 6 (the finished narration) mostly means the heard words or their times didn't match,
  // which depends on the words, and the state records only the exit code (2026-12-15 review)
  // a post text that ran out of tries keeps everything made before it too, the paid voice first: only a fresh post text is
  // written (2026-12-16 review: a post refusal must never cost a paid voice)
  // a fix round that stopped at one of those steps now puts the finished set back and stops at the gate (checks.ts settle,
  // 2026-12-17): it keeps the same work as a stop at that step did before
  const gate = stoppedAt(s);
  return gate === "shots" || gate === "render" || gate === "post" ? "work" : undefined;
}

export interface Work { resume: Ref[]; /** finished pieces this run continues first: no new pieces are planned beside them (finishedFirst) */ waitFor?: Ref[]; fresh: { date: string; piece: string; kind: VideoKind; /** start from this skipped attempt's script (keep "work"), or only its topic (keep "topic") */ from?: Ref; keep?: "work" | "topic" }[]; /** slots that stopped getting replacements, with the gate they kept failing at */ givenUp?: { date: string; piece: string; gate: string }[] }

/**
 * What this run should do, worked out by code. `testKind` is set only in a test run. `dates` are the posting dates a real
 * run may plan for (planDates); each kind gets pieces for the first of them that still has room.
 */
/** A finish-only run (repository_dispatch flat-real with client_payload.finish_only true, the owner, 2026-12-17). */
export const finishOnlyRun = (env: NodeJS.ProcessEnv = process.env) => env.FLAT_FINISH_ONLY === "true";
/** A saved piece that already has its paid voice and its finished video: what a finish-only run may continue. */
export const finishedVideo = (s: State) => !!s.steps?.voice && !!s.steps?.finish;
/** Stopped because no more paid voice may run for it (make.ts voiceRefusal: its slot's limit, its own, or a voice that stopped): new code doesn't change that */
const voiceLimitStop = (s: State) => s.status === "skipped" && [SLOT_VOICE_STOP, OWN_VOICE_STOP, VOICE_STOPPED].some(x => (s.reason ?? "").includes(x));
/** Stopped at the last listen to its finished video. That runs again first; if it passes, the later checks follow, sharing the run with new pieces */
const hearStop = (s: State) => s.status === "skipped" && /^technical: hear failed\b/.test(s.reason ?? "");
/**
 * The finished pieces that continue on this code (retryable), which a run plans nothing new beside. One a voice
 * limit stopped still goes on, but never holds planning: it held a whole run and stopped on the same limit (2026-12-26 S51).
 * Nor does one the last listen stopped (2026-12-26: 2026-12-28 S11 held a run alone, and was misheard the same way again).
 */
export const finishedFirst = (states: State[], code: string, holds: Ref[] = []): Ref[] =>
  states.filter(s => finishedVideo(s) && !voiceLimitStop(s) && !hearStop(s) && ((retryable(s, code) && !regateOnly(s)) || midFixRound(s)) && holds.filter(h => h.date === s.date && h.piece === s.piece).length < HOLD_RUNS)
    .map(s => ({ date: s.date, piece: s.piece }));
/**
 * A finished piece paused in the middle of its fix round (a usage hold, Claude's limit or time; review 10): its kept set
 * and fix are saved with it, and it goes on next run, so it gets the run's starts first too (within HOLD_RUNS).
 */
export const midFixRound = (s: State) => s.status === "paused" && s.fixRound === 1 && Object.keys(s.fix ?? {}).length > 0 && !s.fixFailed;

/** How many days back planning sees saved pieces (cli dates()). A piece older than that is never planned again. */
export const DAYS_BACK = 14;
/**
 * A paused piece on the last day planning still sees it can't go on in a later run, so it ends with a named skip instead of
 * ageing out unseen (review 10). Returns the reason, or undefined while it can still go on.
 */
export function lastDayStop(s: Pick<State, "status" | "date">, now: number): string | undefined {
  if (s.status !== "paused") return undefined;
  const oldest = addDays(localDate(config.audience.timezone, new Date(now)), -DAYS_BACK);
  return s.date <= oldest ? `ageing out: its content date ${s.date} leaves the ${DAYS_BACK}-day planning window, so no later run can go on with it` : undefined;
}
/**
 * The saved test pieces a test dispatch continues before it starts a new one (planWork's test resume list), of any kind.
 * Read-only, for a check before a test dispatch: only ids, kind, status and step, never a reason (it can hold private text).
 */
export const testResumes = (states: State[], code = flatCodeHash()) =>
  states.filter(s => s.mode === "test" && (unfinished(s) || retryable(s, code))).map(s => ({ date: s.date, piece: s.piece, kind: s.kind, status: s.status, step: s.step ?? null }));

/**
 * The paused pieces on their last day in the planning window that this run gives no make job (their kind switched off, the
 * format paused, a finish-only run, or no posting check): no save step would end them, so plan-push does, named (review 14).
 */
export const agedOut = (states: State[], jobs: Ref[], now: number): Ref[] =>
  states.filter(s => lastDayStop(s, now) && !jobs.some(r => r.date === s.date && r.piece === s.piece)).map(s => ({ date: s.date, piece: s.piece }));

/**
 * plan-push's end for the pieces agedOut listed: each is restored from the private store, and if it is still paused on its
 * last day it ends with the named "ageing out" skip and is saved. One that can't be read or saved is left for the next
 * run, with a warning; it never stops the plan. Returns the pieces it ended.
 */
export async function endAgedPieces(refs: Ref[], d: { restore: (r: Ref) => Promise<boolean>; open: (r: Ref) => Piece; save: (p: Piece) => Promise<void>; warn: (m: string) => void }, now: number): Promise<Ref[]> {
  const ended: Ref[] = [];
  for (const r of refs) {
    try {
      if (!(await d.restore(r))) continue;
      const p = d.open(r), end = lastDayStop(p.state, now);
      if (!end) continue;
      d.warn(`${r.date} ${r.piece}: ${end}`); skipPiece(p, end);
      await d.save(p); ended.push(r);
    } catch (e) { d.warn(`${r.date} ${r.piece}: couldn't be ended for ageing out (${(e as Error).name}); the next run tries again`); }
  }
  return ended;
}

export function planWork(o: { mode: Mode; now: number; states: State[]; none: NoTopic[]; items: ContentItem[]; testKind?: VideoKind; freshTest?: boolean; dates?: string[]; code?: string; finishOnly?: boolean; /** the runs each finished piece already held planning for (store.ts planningHolds) */ holds?: Ref[] }): Work {
  const states = o.states.filter(s => s.mode === o.mode), code = o.code ?? flatCodeHash();
  // a real piece isn't continued while its kind is switched off, or the owner has paused the format. A piece skipped at a
  // retryable step on older code continues too, once (retryable)
  // a skipped piece whose topic or work another piece carries on is left alone while that one is alive or booked: both
  // passing would post the same video twice (2026-12-27 review)
  const carriedOn = (s: State) => s.status === "skipped" && states.some(x => x.reusedFrom?.date === s.date && x.reusedFrom.piece === s.piece && (x.status !== "skipped" || retryable(x, code)));
  // and the other way round: a skipped copy never continues once the piece it came from is alive or booked again
  const sourceLives = (s: State) => !!s.reusedFrom && states.some(x => x.date === s.reusedFrom!.date && x.piece === s.reusedFrom!.piece && x.status !== "skipped");
  const resume = states.filter(s => (unfinished(s) || (retryable(s, code) && !carriedOn(s) && !sourceLives(s))) && (o.mode === "test" || flatQuota(s.kind) > 0)).map(s => ({ date: s.date, piece: s.piece }));
  // a finish-only run: no topics, no replacements, no new pieces; only saved pieces past their voice and finished video
  if (o.finishOnly) return { resume: resume.filter(r => finishedVideo(states.find(s => s.date === r.date && s.piece === r.piece)!)), fresh: [] };
  // a finished piece that continues on this code gets the run's starts first: no topics or new pieces are planned beside it
  // (2026-12-17, so S3's one fix round isn't starved by topic planning). Only a piece that really continues now holds
  // planning (retryable: once per code), so one that stopped for good never holds it again. The planned "finished pieces
  // first" reserve inside the daily cap will replace this.
  const waitFor = finishedFirst(states, code, o.holds).filter(r => resume.some(x => x.date === r.date && x.piece === r.piece));
  if (o.mode === "real" && waitFor.length) return { resume, fresh: [], waitFor };
  const usedOn = (date: string) => new Set([...states, ...(o.mode === "real" ? o.none : [])].filter(x => x.date === date).map(x => x.piece));

  if (o.mode === "test") {
    const date = targetDate(o.now), used = usedOn(date);
    if ((resume.length && !o.freshTest) || !o.testKind) return { resume, fresh: [] };
    // test ids count down from 99, so they're never a real piece's id
    let n = 99;
    while (used.has(`${letter[o.testKind]}${n}`)) n--;
    if (n < 50) throw new Error("too many test pieces for one date");
    return { resume: [], fresh: [{ date, piece: `${letter[o.testKind]}${n}`, kind: o.testKind }] };
  }

  // every long video started in the last 7 days counts for the week, even if it was skipped, because it may have cost money
  const started = states.filter(s => s.kind === "long");
  const taken = [...started.map(s => s.date), ...longDays(o.items.filter(i => !started.some(s => s.id === i.id && s.date === i.date)))];
  /** the new pieces this kind needs on this date */
  const gaveUp: NonNullable<Work["givenUp"]> = [];
  const needed = (kind: VideoKind, date: string): Work["fresh"] => {
    const used = usedOn(date), queued = new Set(o.items.filter(i => i.date === date).map(i => String(i.id).split("-")[0]));
    // a replacement fills the slot its failed piece already counts for
    const planned = [...used].filter(id => id[0] === letter[kind] && Number(id.slice(1)) <= REPLACES).length;
    // an earlier piece that was late may already have a slot on this date
    const others = o.items.filter(i => i.kind === kind && i.status === "ready" && !(i.date === date && used.has(String(i.id).split("-")[0]))
      && i.posts.some(x => !["failed", "held", "skipped"].includes(x.status) && slotDay(x.slot) === date)).length;
    if (kind === "long" && !weekHasRoom(taken, date)) return [];
    const out: Work["fresh"] = [];
    // a slot whose latest attempt failed (skipped, or no topic) gets a replacement with a fresh topic, up to REPLACEMENTS,
    // while its posting time still leaves the lead and a safe make time. The failed pieces' records stay as they are.
    // a piece that continues (retryable) hasn't failed its slot: it gets no replacement beside it. One that is only judged
    // again (regateOnly) has: it can't be repaired any more, and after each code change every such piece kept its slot from a
    // new Short for a whole run (2026-12-27: 2 of 3 slots). If it does pass, booking gives each piece its own free slot
    const failed = (id: string) => states.some(s => s.date === date && s.piece === id && s.status === "skipped" && (!retryable(s, code) || regateOnly(s))) || o.none.some(n => n.date === date && n.piece === id);
    for (const id of [...used].filter(id => id[0] === letter[kind] && Number(id.slice(1)) <= REPLACES).sort()) {
      const tries = attemptsAt(id), next = tries.findIndex(x => !used.has(x) && !queued.has(x));
      const at = Date.parse(targetsFor(kind, Number(id.slice(1)) - 1, date)[0]?.slot ?? "");
      // a slot that stopped at its paid voice limit stays stopped that day: no replacement, so no topic or writer call
      if (next > 0 && states.some(s => s.date === date && tries.includes(s.piece) && s.status === "skipped" && (s.reason ?? "").includes(SLOT_VOICE_STOP))) continue;
      const gate = next > 0 ? slotGiveUp(states, date, id) : undefined;
      if (gate) { gaveUp.push({ date, piece: id, gate }); continue; }
      if (next > 0 && failed(tries[next - 1]) && at >= o.now + (LIMITS.leadHours + LIMITS.makeHours[kind]) * 3600_000) {
        const before = states.find(s => s.date === date && s.piece === tries[next - 1]);
        // beside a piece that is judged again and may still book, only a new topic: never the same video twice
        const keep = retryable(before, code) ? undefined : reuseOf(before);
        out.push({ date, piece: tries[next], kind, ...(keep ? { from: { date, piece: tries[next - 1] }, keep } : {}) });
      }
    }
    for (let need = flatQuota(kind) - planned - others, n = 1; need > 0; n++) {
      const piece = `${letter[kind]}${n}`;
      assertPieceId(piece);
      if (!used.has(piece) && !queued.has(piece)) { out.push({ date, piece, kind }); need--; }
    }
    return out;
  };
  const fresh: Work["fresh"] = [];
  for (const kind of ["short", "long"] as const) {
    for (const date of o.dates ?? planDates(o.now)) {
      const add = needed(kind, date);
      if (add.length) { fresh.push(...add.slice(0, NEW_PER_RUN)); break; }
    }
  }
  const givenUp = [...new Map(gaveUp.map(g => [`${g.date}-${g.piece}`, g])).values()];
  return givenUp.length ? { resume, fresh, givenUp } : { resume, fresh };
}

/** Topics from the last 45 days: the channel's list, the queue, and every piece that's being made. */
export function coveredTopics(list: CoveredTopic[], items: ContentItem[], states: State[], now: number): string[] {
  const since = now - 45 * 86400_000, recent = (d: string) => Date.parse(d) > since;
  return [...new Set([
    ...list.filter(c => recent(c.date)).map(c => `${c.topic} ${c.title ?? ""}`),
    ...items.filter(i => recent(i.date) && i.plan?.topic).map(i => `${i.plan.topic} ${i.package?.title ?? ""}`),
    ...states.map(s => `${s.topic.topic} ${s.topic.working_title}`),
  ].map(s => s.trim()))];
}

export interface TopicInput {
  kind: VideoKind; agent: Agent; supported: Supported; radar: unknown[]; covered: string[]; limits: Limits;
  /** Names in these texts that the voice hasn't been approved to say (tools.unapprovedNames). */
  names?: (texts: string[]) => Promise<string[]>;
  /** The common words of this subject the voice can't say yet (titleWordsRefused), so the first round already avoids them. */
  refusedInTitles?: string[];
}

/** Words topics about this subject often want in the title. The voice's own check says which of them it can't say yet. */
export const TITLE_WORDS = ["insulin", "glucagon", "amylin", "leptin", "ghrelin", "cortisol", "incretin", "metformin", "semaglutide", "tirzepatide", "liraglutide"];
/** 2026-12-27: 4 of 5 empty slots were spent on titles with "insulin", which the voice wasn't approved to say. Never stops the plan. */
export async function titleWordsRefused(names: (texts: string[]) => Promise<string[]>): Promise<string[]> {
  try { const no = new Set(await names(TITLE_WORDS)); return TITLE_WORDS.filter(w => no.has(w)); } catch { return []; }
}

/** Calls for topics before a slot is left empty: later rounds get prior problems to fix. */
export const TOPIC_ROUNDS = 3;

/**
 * One call suggests up to four topics. They're tried in order, and the first that passes the rules and the check is used.
 * If none does, the next call gets the reasons and suggests new topics. Curly quotes become straight ones first.
 */
export async function pickTopic(o: TopicInput): Promise<{ topic?: Topic; reasons: string[]; waiting: string[] }> {
  const all: string[] = [], waiting: string[] = [];
  const seen = new Set<string>();
  for (let round = 0; round < TOPIC_ROUNDS; round++) {
    const r = await topicRound(o, seen, round ? [...new Set(all)].slice(0, 12) : [], waiting);
    all.push(...r.reasons);
    if (r.topic) return { topic: r.topic, reasons: all, waiting: [...new Set(waiting)] };
  }
  return { reasons: all, waiting: [...new Set(waiting)] };
}

async function topicRound(o: TopicInput, seen: Set<string>, problemsToFix: string[], waiting: string[]): Promise<{ topic?: Topic; reasons: string[] }> {
  const { kind, supported } = o, format = o.limits[kind].format, reasons: string[] = [];
  const pillars = (config.youtube?.playlists ?? []).map(x => x.pillar);
    const { out } = await o.agent<{ topics: Topic[] }>({
    name: "flat-topic", schema: topicsSchema, tries: 2,
    // Code enforces novelty against the full 45-day covered list in topicProblems. The private prompt
    // gets a recent sample in full and the rest cut short: with the recent ones alone, most suggestions for five slots
    // were topics it couldn't see were taken (2026-12-27).
    input: { kind, format, pillars, names_the_voice_can_say: supported.names, names_reliable_in_speech: SPOKEN_NAMES, what_the_pictures_can_show: supported.catalogue.raw, radar: o.radar, already_covered: o.covered.slice(-40), also_covered: o.covered.slice(0, -40).map(c => c.slice(0, 90)), never_in_a_title: o.refusedInTitles ?? [], problems_to_fix: problemsToFix },
  });
  if (!out.topics.length) reasons.push("No eligible proposal. Try another research subject and keep all evidence checks.");
  const tidy = (t: Topic): Topic => ({ ...t, topic: noHashtags(t.topic), working_title: noHashtags(t.working_title), sentence: noHashtags(t.sentence), target_keyword: noHashtags(t.target_keyword) });
  for (const t of straightAll(out.topics).map(tidy).slice(0, o.limits.topics)) {
    const problems = topicProblems(t, { format, catalogue: supported.catalogue, names: supported.names, covered: o.covered, pillars });
    if (problems.length) { reasons.push(`"${String(t.working_title).slice(0, 80)}": ${problems[0]}`); continue; }
    // a name the voice hasn't been approved for needs the owner's ear first, so the topic waits; the name is noted for him.
    // Only the title, which names the subject: a name in the sentence can be said in plain words, such as "a hormone that
    // lowers blood sugar" for insulin (batch test, 2026-12-10).
    const names = o.names ? await o.names([t.working_title]) : [];
    if (names.length) {
      waiting.push(...names);
      reasons.push(`"${String(t.working_title).slice(0, 80)}": the voice isn't approved yet for ${names.map(n => `"${n}"`).join(", ")}, so choose a topic that doesn't need ${names.length > 1 ? "these names" : "that name"}`);
      continue;
    }
    const fingerprint = JSON.stringify(t);
    if (seen.has(fingerprint)) { reasons.push("Already checked this proposal. Change the topic."); continue; }
    seen.add(fingerprint);
    const r = await o.agent<TopicCheck>({
      name: "flat-topic-check", schema: topicCheckSchema,
      input: { kind, topic: t, title: t.working_title, sentence: t.sentence, what_the_pictures_can_show: supported.catalogue.raw, already_covered: o.covered.slice(-40) },
    });
    const c = r.out, cited = c.sources.map(s => sourceUrl(s.url));
    const gates = (["sentence_ok","name_ok","new_for_channel","can_be_shown","safe"] as const).filter(k => c[k] !== true);
    if (c.verdict !== "approve" || gates.length) reasons.push(`"${String(t.working_title).slice(0, 80)}": the topic check said no [${gates.join(", ") || "verdict"}]${typeof c.why === "string" ? `: ${c.why.slice(0, 1200)}` : ""}`);
    else if (!cited.length || cited.some(u => !u) || !cited.some(u => r!.opened.includes(u))) reasons.push(`"${String(t.working_title).slice(0, 80)}": the topic check didn't open an allowed source`);
    else return { topic: t, reasons };
  }
  return { reasons };
}
