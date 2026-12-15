/**
 * Ops watchdog: runs inside the always-on publisher (every ~10 min) and keeps production and posting moving
 * without anyone watching. Known problems get a known fix (start a late production run, re-run a failed job,
 * give a transient publish failure a second chance, re-upload a YouTube video that never processed, make a
 * scheduled video public). Anything new or persistent is handed to the Ops Engineer agent (ops.yml), which
 * diagnoses, fixes and reports on Telegram. Every action is recorded in data/ops/state.json (no repeats).
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { config, DATA } from "../lib/config.js";
import { isFlat } from "../lib/flat.js";
import { readJson, writeJson } from "../lib/fsx.js";
import { loadItems, saveItem, type ContentItem, type PostTarget } from "../lib/items.js";
import { log } from "../lib/log.js";
import { canProduce, isPaused, pauseDamaged } from "../lib/pause.js";
import { nothingToMake } from "../plan/planDay.js";
import { addDays, localDate, slotTime } from "../lib/time.js";
import { claudeCooling } from "../lib/aiBudget.js";
import type { Cooldown } from "../lib/meter.mjs";
import { MAX_SHORT_REPLACEMENTS_PER_DAY, pickShortReplacementSlot } from "./shortReplacement.js";

const STATE = join(DATA, "ops", "state.json");
const EVERY_MIN = 10;
const MAX_ESCALATIONS_PER_DAY = 4;

interface State { last_run?: string; done: Record<string, string>; escalations: Record<string, number> }
const H = 3600_000;

function load(): State {
  const s = readJson<State>(STATE, { done: {}, escalations: {} });
  // forget actions older than 7 days
  for (const [k, t] of Object.entries(s.done)) if (Date.now() - Date.parse(t) > 7 * 24 * H) delete s.done[k];
  return s;
}

// WATCHDOG_DRY=1: report what would be started/re-run instead of doing it (local testing)
const DRY = process.env.WATCHDOG_DRY === "1";
const gh = (args: string[]) => {
  if (DRY && ((args[0] === "workflow" && args[1] === "run") || (args[0] === "run" && args[1] === "rerun"))) {
    log.info(`[dry] gh ${args.map(a => a.split("\n")[0].slice(0, 160)).join(" ")}`);
    return "";
  }
  return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }).trim();
};
const ghJson = <T>(args: string[]): T => JSON.parse(gh(args) || "null");

const TRANSIENT = /\b(410|429|5\d\d)\b|Gone|timeout|timed out|ETIMEDOUT|ECONNRESET|socket hang up|fetch failed|network|temporar|try again|is_transient":true|Invalid Carousel Children|not ready after|rate.?limit|overloaded/i;

export type Run = { databaseId: number; status: string; conclusion: string; createdAt: string; updatedAt: string; event: string; attempt: number; displayTitle: string };

export async function watchdog(force = false) {
  const s = load();
  claudeDown = false; // decided afresh each pass, so alerts resume once Claude is back
  // After a confirmed Claude limit nothing below starts a run, a re-run or the Ops Engineer until the reset time (no retry storms).
  cooling = DRY ? undefined : await claudeCooling();
  if (cooling) log.info(`watchdog: Claude is cooling down until ${new Date(cooling.until).toISOString()}; no production run, re-run or Ops Engineer call will start`);
  if (!force && s.last_run && Date.now() - Date.parse(s.last_run) < EVERY_MIN * 60_000) return;
  s.last_run = new Date().toISOString();
  const { notify } = await import("../notify/telegram.js");
  const once = (key: string, cooldownH = 24 * 7) => {
    const t = s.done[key];
    if (t && Date.now() - Date.parse(t) < cooldownH * H) return false;
    s.done[key] = new Date().toISOString();
    return true;
  };
  const escalate = async (key: string, title: string, details: string) => {
    if (claudeDown) return; // already reported to the owner; the Ops Engineer can't run without Claude either
    if (cooling) {
      if (once(`cooling-note:${key}`, 12)) await notify(`🚧 <b>Blocker</b> (Claude is cooling down until ${esc(new Date(cooling.until).toISOString())}, so the Ops Engineer was not called)\n${esc(title)}\n\n<code>${esc(details.slice(0, 1500))}</code>`);
      return;
    }
    if (!once(`escalate:${key}`, 12)) return;
    const day = new Date().toISOString().slice(0, 10);
    s.escalations[day] = (s.escalations[day] ?? 0) + 1;
    for (const d of Object.keys(s.escalations)) if (d < addDays(day, -7)) delete s.escalations[d];
    if (s.escalations[day] > MAX_ESCALATIONS_PER_DAY) {
      await notify(`🚧 <b>Blocker</b> (Ops Engineer daily limit reached, needs a look)\n${esc(title)}\n\n<code>${esc(details.slice(0, 1500))}</code>`);
      return;
    }
    const incident = `${title}\n\n${details}`.slice(0, 12_000);
    try {
      gh(["workflow", "run", "ops.yml", "--ref", "main", "-f", `incident=${incident}`]);
      await notify(`🛠️ <b>Ops Engineer called in</b>\n${esc(title)}`, { silent: true });
      log.warn(`watchdog: escalated ${key}`);
    } catch (e) {
      await notify(`🚧 <b>Blocker</b> (couldn't start the Ops Engineer: ${esc((e as Error).message.slice(0, 200))})\n${esc(title)}\n\n<code>${esc(details.slice(0, 1500))}</code>`);
    }
  };

  if (pauseDamaged() && once("pause-damaged", 24)) {
    await notify("⚠️ The pause setting (<code>paused</code> in config/channel.json) is missing or damaged, so everything is paused, carousels too. The owner needs to fix it.");
  }
  const checks: [string, () => Promise<void>][] = [
    ["production", () => checkProduction(once, escalate, notify)],
    ["posts", () => checkPosts(once, escalate, notify)],
    ["youtube", () => checkYouTube(once, escalate, notify)],
    ["long", () => checkLongVideo(once, escalate, notify)],
    ["short", () => checkShortReplacement(once, notify)],
    ["funnel", () => checkFunnel(once)],
    ["first-comment", () => checkFirstComments()],
  ];
  for (const [name, fn] of checks) {
    try { await fn(); } catch (e) { log.warn(`watchdog ${name} check failed: ${(e as Error).message.slice(0, 300)}`); }
  }
  writeJson(STATE, s);
}

type Once = (key: string, cooldownH?: number) => boolean;

/** Hourly: point recent Shorts at the day's long video once it's live (it often goes public after the Shorts). */
async function checkFunnel(once: Once) {
  if (DRY || !once("funnel-refresh", 1)) return;
  const { refreshFunnel } = await import("../publish/funnel.js");
  const today = localDate(config.audience.timezone, now());
  const r = await refreshFunnel({ dates: [addDays(today, -1), today], max: 3 });
  if (r.updated.length) log.info(`watchdog: funnel links updated: ${r.updated.join("; ")}`);
}
/**
 * Every pass: the channel's first comment on each long video once it is public (src/publish/firstComment.ts).
 * Idempotent (data/ops/first-comments.json), at most 3 attempts per video, never throws.
 */
async function checkFirstComments() {
  const { firstCommentEnabled, runFirstComments } = await import("../publish/firstComment.js");
  if (!firstCommentEnabled()) return;
  const { findChannelComment, postTopLevelComment, videoInfo } = await import("../publish/youtube.js");
  const today = localDate(config.audience.timezone);
  const items = loadItems([-3, -2, -1, 0].map(d => addDays(today, d)));
  const r = await runFirstComments({ items, api: { info: videoInfo, find: findChannelComment, post: postTopLevelComment }, dry: DRY, saveItem });
  if (r.posted.length || r.found.length || r.failed.length) log.info(`watchdog: first comments posted ${r.posted.length}, already there ${r.found.length}, failed ${r.failed.length}, waiting ${r.waiting}`);
}

/** set when this pass found that Claude can't run at all; escalating to the (Claude-based) Ops Engineer is pointless then */
let claudeDown = false;
/** the recorded cooldown after a confirmed Claude limit, if one is still running (see src/lib/meter.mjs) */
let cooling: Cooldown | undefined;
/** when this process last ordered a replacement run (long or Short): a new run may not show in `gh run list` for a minute */
let lastReplacementStart = 0;
type Escalate = (key: string, title: string, details: string) => Promise<void>;
type Notify = (html: string, opts?: { silent?: boolean }) => Promise<unknown>;
const esc = (t: string) => t.replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]!));

/** WATCHDOG_NOW=<ISO time>: pretend it's that time in the production check (local testing). */
const now = () => (process.env.WATCHDOG_NOW ? new Date(process.env.WATCHDOG_NOW) : new Date());

/** The content date daily.yml would produce right now: tomorrow when within 6 h of midnight (audience time). */
function contentDate(at = now()) { return localDate(config.audience.timezone, new Date(at.getTime() + 6 * H)); }
function localHour(at = now()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: config.audience.timezone, hour: "numeric", hourCycle: "h23" }).format(at));
}

const isFailed = (r: Run) => r.status === "completed" && ["failure", "timed_out", "startup_failure"].includes(r.conclusion);
/** Claude is unavailable: a usage limit, a cooldown after one, or the private handoff held. */
export const isClaudeDownLog = (t: string) => /cooling down|Private verification unavailable|hit your (?:weekly |session |subscription )?(?:usage )?limit/i.test(t);

/**
 * The run to re-run after a Claude stop, or undefined. Takes the day's production runs (content date D by the time
 * each run started; replacements and quick duplicate-guard exits left out) and looks only at the newest: it counts
 * when it finished, failed, and its log shows Claude was unavailable. A newer success or a run in progress means
 * there is nothing to retry.
 */
export function claudeRetryTarget(runs: Run[], D: string, logOf: (r: Run) => string): Run | undefined {
  const quick = (r: Run) => r.conclusion === "success" && Date.parse(r.updatedAt) - Date.parse(r.createdAt) < 3 * 60_000;
  const newest = runs
    .filter(r => !r.displayTitle.startsWith("Replacement") && !quick(r) && contentDate(new Date(r.createdAt)) === D)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  if (!newest || !isFailed(newest)) return undefined;
  return isClaudeDownLog(logOf(newest)) ? newest : undefined;
}

/** Production starts at 22:00 audience time (GitHub's cron is often hours late), finishes, and gets re-run if it fails. */
async function checkProduction(once: Once, escalate: Escalate, notify: Notify) {
  const D = contentDate();
  if (nothingToMake(D)) return; // every kind due that day is paused by the owner: an empty day is expected, not a fault
  const hour = localHour();
  const produced = existsSync(join(DATA, "queue", D, "plan.json"));
  const runs = ghJson<Run[]>(["run", "list", "--workflow", "daily.yml", "--limit", "40", "--json", "databaseId,status,conclusion,createdAt,updatedAt,event,attempt,displayTitle"]) ?? [];
  const recent = runs.filter(r => Date.now() - Date.parse(r.createdAt) < 12 * H);
  // scheduled starts that only hit the duplicate guard succeed in well under a minute: ignore them
  const real = recent.filter(r => !(r.conclusion === "success" && Date.parse(r.updatedAt) - Date.parse(r.createdAt) < 3 * 60_000));
  const isReplacement = (r: Run) => r.displayTitle.startsWith("Replacement");
  const active = real.find(r => r.status !== "completed" && !isReplacement(r));

  // 1) kick off: from 22:05 until 16:00 audience time, if nothing has started for D
  // until 16:00 audience time: a late start (e.g. after a usage-limit reset) still gets the day's content out
  const inWindow = hour >= 22 || hour < 16;
  if (inWindow && !produced && !active && !real.some(r => r.conclusion === "success" && !isReplacement(r))) {
    const minute = Number(new Intl.DateTimeFormat("en-US", { timeZone: config.audience.timezone, minute: "numeric" }).format(now()));
    if ((hour > 22 || hour < 10 || minute >= 5) && cooling?.kind !== "held" && once(`kickoff:${D}`, 3)) {
      gh(["workflow", "run", "daily.yml", "--ref", "main", "-f", `date=${D}`]);
      log.info(`watchdog: started production for ${D}`);
      await notify(`▶️ Watchdog started production for <b>${D}</b> (GitHub's schedule hadn't started it yet).`, { silent: true });
    }
  }

  // failed-job logs, fetched at most once per run per pass
  const logs = new Map<number, string>();
  const failLog = (r: Run) => {
    if (!logs.has(r.databaseId)) {
      let t = "";
      try { t = gh(["run", "view", String(r.databaseId), "--log-failed"]).split("\n").slice(-200).join("\n"); } catch { /* logs may not be ready */ }
      logs.set(r.databaseId, t);
    }
    return logs.get(r.databaseId)!;
  };

  // 2) a run that failed: re-run its failed jobs once, then escalate
  for (const r of real.filter(isFailed)) {
    if (produced && real.some(o => o.conclusion === "success" && Date.parse(o.createdAt) > Date.parse(r.createdAt))) continue;
    // Claude completely unavailable (subscription weekly cap AND backup API key out of credit): retrying now and
    // calling the Ops Engineer (also Claude) can't help. Tell the owner once, exactly what to do. If the plan was
    // already made, step 2b re-runs the failed jobs every hour so production resumes the same day once Claude is
    // back; if not, the kickoff above starts the day again.
    const failText = failLog(r);
    if (isClaudeDownLog(failText)) {
      claudeDown = true;
      const reset = /resets ([^)\n]+\))/i.exec(failText)?.[1] ?? "later this week";
      if (once(`claude-down:${D}`, 12)) {
        await notify(`🚨 <b>Production is stopped: no Claude available</b>\nThe Claude subscription hit its weekly limit (resets ${esc(reset)}). There is no paid API backup (the owner switched it off); the only backup is the private subscription relay.\n\nNothing needs doing: no model call starts until the reset, then the watchdog re-runs the failed jobs by itself until 16:00 New York time.`);
      }
      continue;
    }
    if (r.attempt < 2 && !cooling && once(`rerun:${r.databaseId}`)) {
      gh(["run", "rerun", String(r.databaseId), "--failed"]);
      log.info(`watchdog: re-running failed jobs of daily run ${r.databaseId}`);
      await notify(`🔁 Watchdog re-running the failed jobs of today's production (run ${r.databaseId}).`, { silent: true });
    } else if (r.attempt >= 2) {
      let logTail = "";
      try { logTail = gh(["run", "view", String(r.databaseId), "--log-failed"]).split("\n").slice(-120).join("\n"); } catch { /* logs may not be ready */ }
      await escalate(`daily-failed:${r.databaseId}`, `Daily production failed twice (run ${r.databaseId}, content date ${D})`,
        `Run: https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${r.databaseId}\nThe watchdog already re-ran the failed jobs once.\n\nLast lines of the failed jobs:\n${logTail}`);
    }
  }

  // 2b) Claude came back after a stop: re-run only the failed jobs of the day's newest run (same plan, so nothing
  // already made or posted is made twice), at most once an hour, while the day's content can still go out.
  // Looks at all of the day's runs, not just the last 12 h, so a stop early in the night is still retried later.
  // Only once the plan exists: before that, the kickoff in step 1 starts the day again.
  const downRun = produced ? claudeRetryTarget(runs, D, failLog) : undefined;
  if (downRun) {
    claudeDown = true;
    if (once(`claude-down-seen:${downRun.databaseId}:${downRun.attempt}`, 24)) {
      once(`claude-retry:${D}`, 1); // first sight of this stop: first retry an hour from now, not straight away
    } else if (inWindow && !active && !cooling && once(`claude-retry:${D}`, 1)) {
      try {
        gh(["run", "rerun", String(downRun.databaseId), "--failed"]);
        log.info(`watchdog: Claude was unavailable for ${D}; re-running the failed jobs of run ${downRun.databaseId} (attempt ${downRun.attempt + 1})`);
      } catch (e) {
        log.warn(`watchdog: re-run after the Claude stop failed (run ${downRun.databaseId}): ${(e as Error).message.slice(0, 200)}`);
      }
    }
  }

  // 3) a run that's been going far longer than usual (~3.5 h)
  if (active && Date.now() - Date.parse(active.createdAt) > 5.5 * H) {
    await escalate(`daily-slow:${active.databaseId}`, `Daily production still running after ${((Date.now() - Date.parse(active.createdAt)) / H).toFixed(1)} h (run ${active.databaseId})`,
      `Run: https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${active.databaseId}\nUsual duration is about 3–3.5 h. Find the stuck job and decide whether to let it finish or cancel and re-run it.`);
  }

  // 4) past the first slot of D and still nothing produced
  if (!produced && !active && hour >= 7 && hour < 22 && D === localDate(config.audience.timezone, now())) {
    await escalate(`no-content:${D}`, `No content produced for ${D} and no production run active`,
      `Recent daily.yml runs:\n${recent.map(r => `${r.databaseId} ${r.event} ${r.status} ${r.conclusion} ${r.createdAt}`).join("\n") || "(none)"}`);
  }
}

/** Posts: give transient failures one more round, escalate the rest, and catch anything overdue. */
async function checkPosts(once: Once, escalate: Escalate, notify: Notify) {
  const today = localDate(config.audience.timezone);
  const items = loadItems([-2, -1, 0, 1].map(d => addDays(today, d)), []); // the publisher reports damaged files
  for (const item of items) {
    if (item.status !== "ready" || isPaused(item)) continue;
    if (isFlat(item)) continue; // never retried or sent to the Ops Engineer: its own publisher tells the owner (src/publish/flatSpace.ts)
    let changed = false;
    for (const p of item.posts) {
      const ref = `${item.date}/${item.id.split("-")[0]}`;
      const key = `${item.date}/${item.id}:${p.platform}`;
      if (p.status === "failed") {
        if (TRANSIENT.test(p.error ?? "") && once(`retry:${key}`)) {
          p.status = "pending"; p.attempts = 0; changed = true;
          log.info(`watchdog: second chance for ${key} (${(p.error ?? "").slice(0, 120)})`);
          await notify(`🔁 Watchdog retrying <b>${esc(p.platform)}</b> for ${esc(ref)} after a temporary error.`, { silent: true });
        } else {
          await escalate(`post-failed:${key}`, `Publishing failed: ${p.platform} ${p.format} for ${ref} (${item.kind})`,
            `Item file: data/queue/${item.date}/${item.id}.json\nTitle: ${item.package.title ?? item.plan.working_title}\nSlot: ${p.slot}\nAttempts: ${p.attempts}${s2(key)}\nError:\n${p.error ?? "(none recorded)"}`);
        }
      } else if (p.status === "pending" && Date.now() - Date.parse(p.slot) > 45 * 60_000) {
        await escalate(`post-overdue:${key}`, `Post overdue: ${p.platform} ${p.format} for ${ref} is ${Math.round((Date.now() - Date.parse(p.slot)) / 60_000)} min past its slot`,
          `Item file: data/queue/${item.date}/${item.id}.json\nSlot: ${p.slot}\nAttempts: ${p.attempts}\nLast error: ${p.error ?? "(none)"}\nThe publisher loop runs every minute; find out why this post isn't going out.`);
      }
    }
    if (changed) saveItem(item);
  }
  function s2(key: string) { return readJson<State>(STATE, { done: {}, escalations: {} }).done[`retry:${key}`] ? "\nThe watchdog already gave it a second round of attempts." : ""; }
}

/** YouTube: a scheduled upload must be public and processed after its slot. */
async function checkYouTube(once: Once, escalate: Escalate, notify: Notify) {
  const { videoStatus, makePublicNow } = await import("../publish/youtube.js");
  const today = localDate(config.audience.timezone);
  const items = loadItems([-2, -1, 0].map(d => addDays(today, d)), []);
  const verified = readJson<Record<string, string>>(join(DATA, "ops", "youtube-verified.json"), {});
  let checked = 0;
  for (const item of items) {
    if (isPaused(item)) continue; // a paused video must stay private: never make it public or upload it again
    for (const p of item.posts.filter(p => p.platform === "youtube" && p.remote_id && (p.status === "scheduled" || p.status === "published"))) {
      if (verified[p.remote_id!] || Date.now() - Date.parse(p.slot) < 30 * 60_000 || checked >= 12) continue;
      checked++;
      const key = `${item.date}/${item.id}:youtube`;
      const st = await videoStatus(p.remote_id!);
      if (isFlat(item)) {
        // only tell the owner, who may have made it private on purpose: never upload it again or make it public
        if (st?.uploadStatus === "processed" && st.privacyStatus === "public") verified[p.remote_id!] = new Date().toISOString();
        else if (once(`flat-yt:${key}`)) await notify(`⚠️ ${esc(item.date)}/${esc(item.id)}: its YouTube video ${esc(p.remote_id!)} should be public by now, but YouTube says ${esc(st ? `${st.uploadStatus}, ${st.privacyStatus}` : "it doesn't exist")}. Nothing was changed, so please check YouTube Studio.`);
        continue;
      }
      if (!st || st.uploadStatus === "deleted") {
        // gone from YouTube: may have been deleted on purpose (e.g. replaced by hand), so never re-upload blindly
        await escalate(`yt-missing:${key}`, `YouTube video for ${item.date}/${item.id} is missing or deleted`,
          `Video id ${p.remote_id} (${p.url ?? ""}) no longer exists on the channel. Check whether the owner removed it on purpose before doing anything; if it was lost by mistake, re-upload it.`);
        verified[p.remote_id!] = new Date().toISOString();
      } else if (["failed", "rejected"].includes(st.uploadStatus)) {
        if (once(`yt-reupload:${key}`)) {
          reupload(item, p);
          await notify(`🔁 Watchdog re-uploading ${esc(item.package.title ?? item.id)} to YouTube (previous upload ${esc(st?.uploadStatus ?? "missing")}${st?.failureReason ? `: ${esc(st.failureReason)}` : ""}${st?.rejectionReason ? `: ${esc(st.rejectionReason)}` : ""}).`);
        } else {
          await escalate(`yt-broken:${key}`, `YouTube upload broken again for ${item.date}/${item.id}`, `Video ${p.remote_id}: ${JSON.stringify(st)}`);
        }
      } else if (st.uploadStatus === "uploaded") {
        // still "processing" well after its slot: the upload never finished on YouTube's side
        if (Date.now() - Date.parse(p.slot) > 2 * H && once(`yt-reupload:${key}`)) {
          reupload(item, p);
          await notify(`🔁 Watchdog re-uploading ${esc(item.package.title ?? item.id)}: YouTube never finished processing the first upload.`);
        }
      } else if (st.privacyStatus !== "public") {
        if (once(`yt-public:${key}`)) {
          await makePublicNow(p.remote_id!);
          p.status = "published"; p.published_at = new Date().toISOString(); saveItem(item);
          await notify(`🔓 Watchdog made ${esc(item.package.title ?? item.id)} public on YouTube (it was still ${esc(st.privacyStatus)} after its slot).`, { silent: true });
        } else {
          await escalate(`yt-private:${key}`, `YouTube video still ${st.privacyStatus} after its slot: ${item.date}/${item.id}`, `Video ${p.remote_id}: ${JSON.stringify(st)}`);
        }
      } else {
        verified[p.remote_id!] = new Date().toISOString();
      }
    }
  }
  for (const [id, t] of Object.entries(verified)) if (Date.now() - Date.parse(t) > 14 * 24 * H) delete verified[id];
  writeJson(join(DATA, "ops", "youtube-verified.json"), verified);

  function reupload(item: ContentItem, p: PostTarget) {
    log.warn(`watchdog: re-uploading ${item.date}/${item.id} to YouTube (old id ${p.remote_id})`);
    p.status = "pending"; p.remote_id = undefined; p.url = undefined; p.attempts = 0;
    p.slot = new Date().toISOString();
    saveItem(item);
  }
}

/**
 * No day without a long video: when a day's long video was dropped by review (or its production failed), plan and
 * produce a replacement (daily.yml replace_long), up to 3 tries per day. Applies to today and the date being produced.
 */
async function checkLongVideo(once: Once, escalate: Escalate, notify: Notify) {
  if (!canProduce("long")) return; // paused by the owner: no replacements
  const today = localDate(config.audience.timezone, now());
  const runs = ghJson<Run[]>(["run", "list", "--workflow", "daily.yml", "--limit", "20", "--json", "databaseId,status,conclusion,createdAt,updatedAt,event,attempt,displayTitle"]) ?? [];
  const busy = runs.some(r => r.status !== "completed");
  for (const D of [...new Set([today, contentDate()])]) {
    if (!existsSync(join(DATA, "queue", D, "plan.json"))) continue;
    const longs = loadItems([D]).filter(i => i.kind === "long" && !isTestHold(i) && !isFlat(i)); // a flat-space item never orders a replacement
    const good = longs.some(i => i.status === "ready" || i.posts.some(p => p.status === "published" || p.status === "scheduled"));
    if (good) continue;
    // production (or a replacement) still running for this date: its long video may still arrive
    if (busy && (runs.some(r => r.status !== "completed" && r.displayTitle.includes(D)) || runs.some(r => r.status !== "completed" && !r.displayTitle.startsWith("Replacement")))) continue;
    if (!longs.length) continue; // nothing produced yet: the production checks handle that
    const replacements = runs.filter(r => r.displayTitle === `Replacement long video ${D}`);
    // a replacement that failed only because Claude was unavailable doesn't use up a try; wait an hour before the next
    const claudeStopped = replacements.filter(r => {
      if (!isFailed(r)) return false;
      try { return isClaudeDownLog(gh(["run", "view", String(r.databaseId), "--log-failed"]).split("\n").slice(-200).join("\n")); } catch { return false; }
    });
    if (claudeStopped.some(r => Date.now() - Date.parse(r.updatedAt) < H)) { claudeDown = true; continue; }
    const tries = replacements.length - claudeStopped.length;
    const why = longs.map(i => `${i.id}: ${(i.hold_reason ?? i.status).slice(0, 300)}`).join("\n");
    if (tries >= 3) {
      await escalate(`long-missing:${D}`, `No long video for ${D}: original and ${tries} replacement(s) were all dropped or failed`, why);
      continue;
    }
    if (!cooling && once(`replace-long:${D}:${replacements.length + 1}`, 12)) {
      gh(["workflow", "run", "daily.yml", "--ref", "main", "-f", `date=${D}`, "-f", "replace_long=true"]);
      lastReplacementStart = Date.now();
      log.info(`watchdog: replacement long video ${tries + 1} for ${D}`);
      await notify(`🔁 <b>Making a replacement long video</b> for ${D} (try ${tries + 1} of 3). The original was dropped:\n${esc(why.slice(0, 600))}\n\nIt posts as soon as it's ready and approved (about 3–4 h).`, { silent: claudeStopped.length > 0 });
    }
  }
}

/**
 * Held or dropped Short: if its slot (or the day's last Short slot) is still at least 2 h away, plan and produce ONE
 * replacement Short (daily.yml replace_short, named "Replacement short <date>" so the duplicate guard and the
 * Claude-stop retry ignore it). At most 2 a day, never while any daily.yml run is active. Applies to today and the
 * date being produced.
 */
/** test runs (daily.yml test_run) hold every item on purpose: never replace those */
const isTestHold = (i: ContentItem) => /test run/i.test(i.hold_reason ?? "");

async function checkShortReplacement(once: Once, notify: Notify) {
  if (!canProduce("short")) return; // paused by the owner: no replacements
  if (Date.now() - lastReplacementStart < 15 * 60_000) return; // the long check just started a run; it may not be listed yet
  const today = localDate(config.audience.timezone, now());
  const runs = ghJson<Run[]>(["run", "list", "--workflow", "daily.yml", "--limit", "20", "--json", "databaseId,status,conclusion,createdAt,updatedAt,event,attempt,displayTitle"]);
  if (!runs) return; // gh failed: unknown state, do nothing
  if (runs.some(r => r.status !== "completed")) return; // production or another replacement still running
  const tz = config.audience.timezone;
  for (const D of [...new Set([today, contentDate()])]) {
    if (!existsSync(join(DATA, "queue", D, "plan.json"))) continue;
    const shorts = loadItems([D]).filter(i => i.kind === "short" && !isTestHold(i));
    const tries = runs.filter(r => r.displayTitle === `Replacement short ${D}`).length;
    const slotTimes = (config.schedule.short ?? []).map(t => slotTime(D, t, tz).toISOString());
    const slotIndex = pickShortReplacementSlot({
      shorts: shorts.map(i => ({ slot: i.posts[0]?.slot, dropped: i.status !== "ready" && !isFlat(i) })), slotTimes, now: now().getTime(), tries, // flat-space: never replaced
    });
    if (slotIndex === undefined) continue;
    if (!cooling && once(`replace-short:${D}:${tries + 1}`, 12)) {
      gh(["workflow", "run", "daily.yml", "--ref", "main", "-f", `date=${D}`, "-f", "replace_short=true"]);
      lastReplacementStart = Date.now();
      const why = shorts.filter(i => i.status !== "ready").map(i => `${i.id}: ${(i.hold_reason ?? i.status).slice(0, 200)}`).join("\n");
      log.info(`watchdog: replacement Short ${tries + 1} for ${D} (slot ${config.schedule.short?.[slotIndex]})`);
      await notify(`🔁 <b>Making a replacement Short</b> for ${D} (try ${tries + 1} of ${MAX_SHORT_REPLACEMENTS_PER_DAY}, slot ${config.schedule.short?.[slotIndex]}). A Short was held or dropped:\n${esc(why.slice(0, 500))}`, { silent: true });
      return; // one run at a time
    }
  }
}
