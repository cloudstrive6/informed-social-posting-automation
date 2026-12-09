/**
 * The flat kick, a backup: GitHub's timer for flat.yml is unreliable (2026-12-09: none fired the day before, one came
 * about 4 hours late and one sat pending for hours), so an outside timer calls flat-start.yml at the same planned times.
 * If both miss, the Publisher loop, which runs every minute, still starts the run. Every few minutes the Publisher calls
 * this. If no real flat run (schedule or repository_dispatch) has started since the latest planned time in flat.yml, and
 * that time is at least KICK_AFTER_MINUTES old, it sends one repository_dispatch of type flat-real for that time. Each kick
 * is recorded in data/flat-kick.json, and a dispatch already waiting counts too, so a time is never kicked twice. The
 * flat-real concurrency group stops two real runs from overlapping.
 *
 *   npx tsx src/flat/kick.ts            (GH_TOKEN: the Publisher's github.token; GITHUB_REPOSITORY)
 *
 * The token needs actions: read (to list flat.yml's runs) and contents: write (to send repository_dispatch); a dispatch
 * sent with GITHUB_TOKEN does start a workflow run. The Publisher already has both. Its log shows only times and ids.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DATA, ROOT } from "../lib/config.js";
import { saveJson } from "./state.js";

export const KICK_AFTER_MINUTES = 10;
/** Kicks older than this are dropped from the record: a planned time is never more than a day back. */
const KEEP_DAYS = 3;

export interface RunInfo { event: string; status: string; created_at: string; run_started_at?: string | null }
export interface Kick { slot: string; at: string; by_run: string }

/** flat.yml's planned times ("17 6 * * *" and the like), as [hour, minute] in UTC. */
export function plannedTimes(workflow: string): [number, number][] {
  return [...workflow.matchAll(/^\s*- cron: "(\d{1,2}) (\d{1,2}) \* \* \*"/gm)].map(m => [Number(m[2]), Number(m[1])] as [number, number]).sort((a, b) => a[0] * 60 + a[1] - (b[0] * 60 + b[1]));
}

/** The latest planned time at or before `now`, in ms. */
export function latestSlot(now: number, times: [number, number][]): number {
  const day = Math.floor(now / 86400_000) * 86400_000;
  const all = [-1, 0].flatMap(d => times.map(([h, m]) => day + d * 86400_000 + (h * 60 + m) * 60_000));
  return Math.max(...all.filter(t => t <= now));
}

const REAL = new Set(["schedule", "repository_dispatch"]);
const WAITING = new Set(["queued", "waiting", "pending", "requested"]);

/** Whether to kick now, and why. Pure: the self-test runs it with made-up runs and times. */
export function kickDecision(o: { now: number; times: [number, number][]; runs: RunInfo[]; kicks: Kick[] }): { slot: string; kick: boolean; why: string } {
  if (!o.times.length) return { slot: "", kick: false, why: "flat.yml has no planned times" };
  const slotMs = latestSlot(o.now, o.times), slot = new Date(slotMs).toISOString();
  const started = o.runs.some(r => REAL.has(r.event) && !WAITING.has(r.status) && Date.parse(r.run_started_at ?? "") >= slotMs);
  if (started) return { slot, kick: false, why: "a real run started after the planned time" };
  if (o.now < slotMs + KICK_AFTER_MINUTES * 60_000) return { slot, kick: false, why: `waiting ${KICK_AFTER_MINUTES} minutes for GitHub's own timer` };
  if (o.kicks.some(k => k.slot === slot)) return { slot, kick: false, why: "already kicked for this time" };
  if (o.runs.some(r => r.event === "repository_dispatch" && Date.parse(r.created_at) >= slotMs)) return { slot, kick: false, why: "a dispatched run is already waiting" };
  return { slot, kick: true, why: "no real run has started since the planned time" };
}

const FILE = join(DATA, "flat-kick.json");

async function main() {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GH_TOKEN;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) throw new Error("the kick needs GITHUB_REPOSITORY and GH_TOKEN");
  const api = (path: string, init: RequestInit = {}) => fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(init.headers ?? {}) },
  });
  const now = Date.now(), times = plannedTimes(readFileSync(join(ROOT, ".github", "workflows", "flat.yml"), "utf8"));
  const since = new Date(latestSlot(now, times) - 86400_000).toISOString();
  const res = await api(`/actions/workflows/flat.yml/runs?per_page=50&created=%3E%3D${encodeURIComponent(since)}`);
  if (!res.ok) throw new Error(`couldn't list flat.yml's runs (${res.status})`);
  const runs = ((await res.json()) as { workflow_runs?: RunInfo[] }).workflow_runs ?? [];
  const kicks = (existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as Kick[]) : []).filter(k => Date.parse(k.at) > now - KEEP_DAYS * 86400_000);
  const d = kickDecision({ now, times, runs, kicks });
  if (!d.kick) { console.log(`flat kick: no (${d.why}; planned ${d.slot})`); return; }
  const sent = await api("/dispatches", { method: "POST", body: JSON.stringify({ event_type: "flat-real" }) });
  if (sent.status !== 204) throw new Error(`the dispatch was refused (${sent.status})`);
  // recorded once sent. If this record is lost, the waiting dispatched run still stops a second kick
  saveJson(FILE, [...kicks, { slot: d.slot, at: new Date(now).toISOString(), by_run: process.env.GITHUB_RUN_ID ?? "local" }]);
  console.log(`flat kick: sent for ${d.slot}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
