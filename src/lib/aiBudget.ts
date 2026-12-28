/**
 * Rules that stop Claude usage being spent where it can't help (owner, 2026-12-15: "eliminate wastage of credits as
 * much as possible, especially those tries when production are paused"). The counting itself is in meter.mjs. This file
 * holds the free checks that run first, so a scheduled job spends nothing when:
 *   - Claude is cooling down after a confirmed usage limit (or the private handoff held),
 *   - every format that would use the result is paused,
 *   - nothing new was published since the last time the same AI step ran,
 *   - today's radar already exists.
 * Tests: scripts/ai-budget-selftest.ts.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { config, DATA } from "./config.js";
import { readJson, writeJson } from "./fsx.js";
import { log } from "./log.js";
import { canProduce } from "./pause.js";
import { coolingNow, type Cooldown } from "./meter.mjs";
import { flatQuota, heroQuota } from "../flat/settings.js";

/** The cooldown that is still running, if any. Free. Where the ledger can't be read this says no and the real reservation decides. */
export const claudeCooling = (env: NodeJS.ProcessEnv = process.env): Promise<Cooldown | undefined> => coolingNow(env);

/** Log one line (a time, never a prompt) and say true when Claude must not be called now. */
export async function skipForCooldown(what: string, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const c = await claudeCooling(env);
  if (!c) return false;
  log.warn(`${what}: skipped, Claude is cooling down until ${new Date(c.until).toISOString()} (${c.kind === "held" ? "private backup held too" : "confirmed usage limit"}). No model call was started.`);
  return true;
}

/** Does anything that consumes a radar result run? Flat space Shorts or long videos, Hero Science Diorama Shorts, or carousels (the old pipeline's one live kind). */
export const radarWanted = (): boolean => flatQuota("short") > 0 || flatQuota("long") > 0 || heroQuota("short") > 0 || canProduce("carousel");

/** The radar file's time is in the same UTC day as `now`. */
export function radarIsFromToday(latest: { at?: unknown } | undefined, now = Date.now()): boolean {
  const at = typeof latest?.at === "string" ? Date.parse(latest.at) : NaN;
  return Number.isFinite(at) && at <= now + 60_000 && new Date(at).toISOString().slice(0, 10) === new Date(now).toISOString().slice(0, 10);
}
export const radarFromToday = (now = Date.now()): boolean => radarIsFromToday(readJson<{ at?: string } | undefined>(join(DATA, "radar", "latest.json"), undefined), now);

// ---- skip an AI step when nothing new happened since it last ran ----

const GATE = join(DATA, "usage", "ai-last-run.json");
type Seen = Record<string, { count: number; at: string }>;

/** Distinct posts that went live (platform and remote id), from the publish log. */
export function publishedCount(file = join(DATA, "published", "log.jsonl")): number {
  if (!existsSync(file)) return 0;
  const seen = new Set<string>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as { status?: string; platform?: string; remote_id?: string };
      if (r.status === "published" && r.remote_id) seen.add(`${r.platform}:${r.remote_id}`);
    } catch { /* a damaged line is not a post */ }
  }
  return seen.size;
}

/** Lines in a log file (quality records). */
export function lineCount(file: string): number {
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(l => l.trim()).length : 0;
}

/** True when `count` is more than the count saved the last time `name` finished. A missing record means "yes, run". */
export const hasNewSince = (name: string, count: number, file = GATE): boolean => count > (readJson<Seen>(file, {})[name]?.count ?? -1);
/** Save that `name` ran with `count`. Call only after the AI step succeeded, so a failed run is tried again. */
export function markRan(name: string, count: number, file = GATE, now = new Date()) {
  const seen = readJson<Seen>(file, {});
  seen[name] = { count, at: now.toISOString() };
  writeJson(file, seen);
}

/**
 * Should this scheduled AI step start? `name` is its saved key. Says false, with the reason logged, when Claude is
 * cooling down or nothing new was published since it last ran.
 */
export async function aiStepWanted(name: string, count: number, env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  if (!hasNewSince(name, count)) { log.info(`${name}: skipped, nothing new since the last run (${count} posts). No model call was started.`); return false; }
  return !(await skipForCooldown(name, env));
}

/** The giving-up count, from config (never fewer than 1). */
export const slotGiveUpAfter = (): number => Math.max(1, Math.floor(config.aiBudget?.slotGiveUpAfter ?? 2));
