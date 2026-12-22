/**
 * Private Telegram alerts. Each cause is sent at most once a day, or only once for something that happens once, such as
 * a skipped piece. It only counts as sent if Telegram didn't refuse it. Nothing here goes in the public log.
 */
import type { ContentItem } from "../lib/items.js";
import { slotGiveUpAfter } from "../lib/aiBudget.js";
import { slotGiveUp, slotOf, type NoTopic, type Ref } from "./plan.js";
import { buffered } from "./release.js";
import type { LessonFile } from "./score.js";
import { flatQuota, SLOT_VOICE_STOP, VOICE_COST, VOICE_SLOT_PIECES } from "./settings.js";
import { sha256, type State } from "./state.js";
import { putOnce, type Store } from "./store.js";

/** Only count this plan. A previous queued piece, even one with the same ID, cannot mask a failure. */
/**
 * `stopped`: the pieces this run's plan step stopped at their slot's paid voice limit (plan-push's "stopped" output). They
 * never reach the plan's job list, saved piece or not, so without them a run whose only gap is such a slot read "info".
 */
export function productionOutcome(plan: Ref[], rejected: number, states: Pick<State, "date" | "piece" | "mode" | "status" | "reason" | "warnings">[], stopped: Ref[] = []) {
  if (!Array.isArray(plan) || !Array.isArray(stopped) || !Number.isSafeInteger(rejected) || rejected < 0) throw new Error("Invalid plan totals");
  const key = (r: Ref) => JSON.stringify([r.date, r.piece]);
  const expected = new Set(plan.map(key)), stops = new Set(stopped.map(key).filter(k => !expected.has(k)));
  const saved = new Map(states.filter(s => s.mode === "real").map(s => [key(s), s]));
  // a stop at a slot's paid voice limit is the limit working, not a fault
  let queued = 0, paused = 0, quota = 0, budget = 0, fault = 0, missing = 0, capped = 0, warned = 0;
  for (const id of expected) {
    const s = saved.get(id);
    if (!s) missing++;
    else if (s.status === "queued") { queued++; if (s.warnings?.length) warned++; }
    else if (s.status === "paused") { paused++; if (s.reason === "claude") quota++; else if (s.reason === "budget") budget++; else if (s.reason === "usage") fault++; }
    else if (s.status === "skipped" && (s.reason ?? "").includes(SLOT_VOICE_STOP)) capped++;
  }
  capped += stops.size;
  const total = expected.size + rejected + stops.size;
  // A fault of the AI usage controls themselves (settings or accounting, reason "usage") is not waiting: it fails the run
  // whatever else was queued (2026-12-16 review). A slot stopped at its voice limit is still a missed post, so never
  // "info"; when it's the only gap, with no fault, it's a "warn", since the limit worked (2026-12-16 review). A piece the owner's own AI usage
  // controls paused (a spend hold) is waiting, as planned, and a later run continues it: when that is all that is
  // unfinished, the run did what it was allowed to do, so it warns and doesn't fail (2026-12-15: a run failed on one such
  // piece, and its line read "Claude limit: 0").
  // A capped slot and a spend wait are the only gaps that make a run that queued nothing a "warn"; a failed piece beside
  // them is still an "error".
  // every piece queued, some with warnings (findings that never stop a piece): a "warn", never a failed run (2026-12-16)
  const level = fault ? "error" : total === queued ? (warned ? "warn" : "info") : total - capped === queued + budget ? "warn" : queued === 0 ? "error" : "warn";
  const message = total === 0 ? "No videos due in this plan." :
    `Queued ${queued} of ${total}. Paused: ${paused} (Claude limit: ${quota}, AI usage controls: ${budget}, AI usage controls failing: ${fault}). No topic: ${rejected}. Missing state: ${missing}. Stopped at a slot's voice limit: ${capped}. Other unfinished: ${total - queued - paused - rejected - missing - capped}.${warned ? ` Queued with warnings: ${warned}.` : ""}`;
  return { level, message };
}

export interface Alert { cause: string; text: string; /** tell the owner again on another day */ daily: boolean }

/** A slot the plan step stopped at its paid voice limit (voice-slot-stops/ in the private store), saved piece or not. */
export interface SlotStop { date: string; piece: string; kind: State["kind"]; why: string }
export interface ReportInput { states: State[]; none: NoTopic[]; items: ContentItem[]; finalize: { piece: string; problem: string }[]; lessons: { piece: string; file: LessonFile }[]; now: number; slotStops?: SlotStop[]; /** something the report itself couldn't read */ warnings?: string[] }

export function findAlerts(o: ReportInput): Alert[] {
  const out: Alert[] = [];
  const add = (cause: string, text: string, daily = true) => out.push({ cause, text, daily });
  for (const s of o.states.filter(x => x.mode === "real")) {
    const name = `${s.date} ${s.piece} "${s.topic.working_title}"`, key = `${s.date}-${s.piece}`;
    if (s.status === "skipped") add(`skipped-${key}`, `${name} was skipped. ${s.reason ?? "No reason was saved."} Its slot stays empty unless a finished video can use it.`, false);
    if (s.status === "paused" && s.reason === "usage") add(`paused-${key}`, `${name} stopped at ${s.step ?? "the start"}: the AI usage controls failed (their settings or accounting), so nothing ran. This is a fault, not a wait: its work is kept, and a later run meets the same fault until it is fixed. No paid key was used.`);
    else if (s.status === "paused") add(`paused-${key}`, `${name} stopped at ${s.step ?? "the start"}: ${s.reason === "claude" ? "the Claude usage limit was reached" : s.reason === "budget" ? "the AI usage controls paused this task" : s.reason === "tool" ? "a checking tool didn't finish, so nothing was decided about the work" : "the job ran out of time"}. The next run continues it. No paid key was used.`);
    if (s.status === "making" && s.postOf && (s.step === "gate" || s.step === "post")) add(`post-round-${key}`, `${name}: its post text and cover are being written again for the final checks. The next run finishes it.`);
    else if (s.status === "making") add(`lost-${key}`, `${name}: its runner stopped without finishing. The next run continues from the last save.`);
    if (s.notes?.length) add(`notes-${key}`, `${name}: some checks didn't run: ${s.notes.join("; ")}.`, false);
    if (s.warnings?.length) add(`warnings-${key}`, `${name}: went on with warnings, for the next video to fix: ${s.warnings.join("; ")}.`, false);
  }
  // a slot that reached its paid voice limit stops for the day: the limit working, so it says so once, not as a fault
  const capped = new Set<string>();
  // the plan step's own record too: a slot it stopped with no topic to save has no piece, and would be empty with no reason
  const stopped = [...o.states.filter(x => x.mode === "real" && x.status === "skipped" && (x.reason ?? "").includes(SLOT_VOICE_STOP)), ...(o.slotStops ?? [])];
  // a slot that queued a piece that day (the cap was raised, or a carried voice went on) isn't stopped: no stale line
  const filled = new Set([
    ...o.states.filter(x => x.mode === "real" && (x.status === "queued" || x.status === "ready")).map(x => `${x.date}-${slotOf(x.piece)}`),
    ...o.items.map(i => `${i.date}-${slotOf(String(i.id).split("-")[0])}`),
  ]);
  for (const s of stopped) {
    const slot = slotOf(s.piece), key = `${s.date}-${slot}`;
    if (capped.has(key) || filled.has(key)) continue;
    capped.add(key);
    add(`voicecap-${key}`, `${s.date} ${slot}: stopped for today at the slot's paid voice limit (US$${(VOICE_SLOT_PIECES * VOICE_COST[s.kind].piece).toFixed(2)}, ${VOICE_SLOT_PIECES} pieces' voice). This isn't a fault: no more AI or paid voice is started for this slot today.`, false);
  }
  // a slot that kept failing the same gate stops getting replacement pieces (no more Claude usage for it), so say why
  const gaveUp = new Set<string>();
  for (const s of o.states.filter(x => x.mode === "real" && x.status === "skipped")) {
    const base = slotOf(s.piece), key = `${s.date}-${base}`;
    if (gaveUp.has(key)) continue;
    const gate = slotGiveUp(o.states.filter(x => x.mode === "real"), s.date, base);
    if (gate) { gaveUp.add(key); add(`giveup-${key}`, `${s.date} ${base}: gave up after ${slotGiveUpAfter()} skipped pieces failed at the same step (${gate}). No more AI is started for this slot today.`, false); }
  }
  for (const w of o.warnings ?? []) add(`warning-${sha256(w).slice(0, 12)}`, w);
  for (const n of o.none) add(`topic-${n.date}-${n.piece}`, `${n.date} ${n.piece}: no topic passed, so nothing was made. ${n.reason}`, false);
  for (const f of o.finalize) add(`finalize-${f.piece}`, `${f.piece}: ${f.problem}`);
  for (const l of o.lessons.filter(x => x.file.failed)) add(`lessons-${l.piece}`, `${l.piece}: its lessons couldn't be made. The video wasn't held.`, false);
  for (const kind of ["short", "long"] as const) {
    // two days of Shorts. Long videos aren't made every day, so one is enough.
    const want = flatQuota(kind) * (kind === "short" ? 2 : 1), have = buffered(o.items, kind, o.now);
    if (have < want) add(`buffer-${kind}`, `The ${kind} video buffer is ${have ? "low" : "empty"}: ${have} of ${want} ready.`);
  }
  return out;
}

const esc = (t: string) => t.replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

/** Send the new alerts. `notify` returns false if Telegram refused the message. */
export async function sendAlerts(store: Store, alerts: Alert[], notify: (html: string) => Promise<unknown>, now: number): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10);
  let sent = 0;
  for (const a of alerts) {
    const key = `alerts/${a.daily ? day : "once"}/${sha256(a.cause).slice(0, 24)}.json`;
    if ((await store.list(key)).includes(key)) continue;
    if ((await notify(`🚨 <b>Flat space</b>\n${esc(a.text).slice(0, 1500)}`)) === false) continue;
    await putOnce(store, key, { cause: a.cause, at: new Date(now).toISOString() });
    sent++;
  }
  return sent;
}
