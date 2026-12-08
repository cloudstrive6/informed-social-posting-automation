/**
 * Private Telegram alerts. Each cause is sent at most once a day, or only once for something that happens once, such as
 * a skipped piece. It only counts as sent if Telegram didn't refuse it. Nothing here goes in the public log.
 */
import type { ContentItem } from "../lib/items.js";
import type { NoTopic } from "./plan.js";
import { buffered } from "./release.js";
import type { LessonFile } from "./score.js";
import { flatQuota } from "./settings.js";
import { sha256, type State } from "./state.js";
import { putOnce, type Store } from "./store.js";

export interface Alert { cause: string; text: string; /** tell the owner again on another day */ daily: boolean }

export interface ReportInput { states: State[]; none: NoTopic[]; items: ContentItem[]; finalize: { piece: string; problem: string }[]; lessons: { piece: string; file: LessonFile }[]; now: number }

export function findAlerts(o: ReportInput): Alert[] {
  const out: Alert[] = [];
  const add = (cause: string, text: string, daily = true) => out.push({ cause, text, daily });
  for (const s of o.states.filter(x => x.mode === "real")) {
    const name = `${s.date} ${s.piece} "${s.topic.working_title}"`, key = `${s.date}-${s.piece}`;
    if (s.status === "skipped") add(`skipped-${key}`, `${name} was skipped. ${s.reason ?? "No reason was saved."} Its slot stays empty unless a finished video can use it.`, false);
    if (s.status === "paused") add(`paused-${key}`, `${name} stopped at ${s.step ?? "the start"}: ${s.reason === "claude" ? "the Claude usage limit was reached" : "the job ran out of time"}. The next run continues it. No paid key was used.`);
    if (s.status === "making") add(`lost-${key}`, `${name}: its runner stopped without finishing. The next run continues from the last save.`);
    if (s.notes?.length) add(`notes-${key}`, `${name}: some checks didn't run: ${s.notes.join("; ")}.`, false);
  }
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
