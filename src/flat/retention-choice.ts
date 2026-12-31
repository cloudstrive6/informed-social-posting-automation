/** Offline YouTube evidence. No title, transcript or free-form analytics text enters a prompt. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Draft } from "./schema.js";
import { FRAMEWORK_NAMES, type VideoKind } from "./settings.js";

const hooks = ["viewer_statement", "number_statement", "direct_statement", "question"] as const;
const middles = ["middle_question", "middle_statement"] as const;
type Tags = { hook: typeof hooks[number]; middle: typeof middles[number]; framework?: string };
type Row = Tags & { id: string; seconds: number; opening: number; story: number };
const read = (path: string) => {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return undefined; }
};
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const median = (a: number[]) => {
  const b = a.slice().sort((x,y) => x-y);
  return (b[Math.floor((b.length-1)/2)] + b[Math.floor(b.length/2)]) / 2;
};
const round = (x: number) => Math.round(x * 10) / 10;

// Use identical features on historical narration and the final approved draft.
// Never infer a framework from a title, an old hook description or a recommendation.
export function describe(lines: string[]): Tags | undefined {
  if (!lines.length || !lines.every(s => typeof s === "string" && s.trim())) return;
  const first = lines[0].trim().split(/(?<=[.?!])\s+/)[0];
  const words = lines.join(" ").trim().split(/\s+/);
  return {
    hook: first.includes("?") ? "question" : /\byou(?:r|rs)?\b/i.test(first) ? "viewer_statement"
      : /\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(first) ? "number_statement" : "direct_statement",
    middle: words.slice(Math.floor(.4*words.length), Math.floor(.6*words.length)).some(w => w.includes("?")) ? "middle_question" : "middle_statement",
  };
}

export function feedback(id: string, draft: Draft) {
  if (!Array.isArray(draft?.scenes)) return {};
  const tags = describe(draft.scenes.map(s => s?.text));
  if (!tags || !FRAMEWORK_NAMES.includes(draft.framework)) return {};
  return { retention_v1: { id, ...tags, framework: draft.framework } };
}

function validTags(t: any): t is Tags & {id: string} {
  return !!t && hooks.includes(t.hook) && middles.includes(t.middle) && FRAMEWORK_NAMES.includes(t.framework);
}

/** Join a ready release to its own published YouTube ID. A scheduled post needs
 * an actual post-publication analytics curve too. One sample per video, only D7. */
export function rowsFor(data: string, kind: VideoKind, now = Date.now()): Row[] {
  const byKey = new Map<string, Tags>();
  const topics = read(join(data, "published", "topics.json"));
  if (Array.isArray(topics)) for (const x of topics) {
    const t = x?.retention_v1;
    if (x?.kind === kind && validTags(t)) byKey.set(x.date + "/" + t.id, { hook: t.hook, middle: t.middle, framework: t.framework });
  }
  const rows = new Map<string, Row>();
  const root = join(data, "queue");
  for (const date of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().reverse()) {
    for (const name of readdirSync(join(root,date)).sort()) {
      if (!name.endsWith(".json") || name === "plan.json") continue;
      const item = read(join(root,date,name));
      if (item?.kind !== kind || item.status !== "ready" || item.date !== date || name !== item.id + ".json" || !Array.isArray(item.posts)) continue;
      const post = item.posts.find((p: any) => p?.platform === "youtube" && p.format === kind && ["published","scheduled"].includes(p.status));
      const id = post?.remote_id;
      if (typeof id !== "string" || !/^[\w-]{11}$/.test(id) || rows.has(id)) continue;
      const file = read(join(data, "analytics", "retention", id + ".json"));
      const m = file?.milestones?.d7, curve = m?.curve_pct, seconds = file?.duration_sec;
      const at = kind === "short" ? 5 : 30;
      if (file?.video_id !== id || file.format !== kind || !Number.isFinite(seconds) || seconds < at ||
          !Array.isArray(m?.window) || m.window[0] !== file.published || Date.parse(m.window[1]) !== Date.parse(file.published) + 7 * 86400000 ||
          !(Date.parse(m.captured_at) >= Date.parse(m.window[1]) && Date.parse(m.captured_at) <= now) ||
          m.empty || !Array.isArray(curve) || curve.length !== 100 || !curve.every((v: number) => Number.isFinite(v) && v >= 0) ||
          !curve.some((v: number) => v > 0)) continue;
      const opening = kind === "short" ? m.hold_pct?.s5 : m.hold_pct?.s30;
      if (!Number.isFinite(opening) || opening < 0) continue;
      const old = item.script?.scenes;
      const tags = byKey.get(date + "/" + item.id) ?? (Array.isArray(old) ? describe(old.map(s => s?.narration)) : undefined);
      if (!tags) continue;
      // Cap replay spikes. Average several late positions, not just a looping last frame.
      rows.set(id, { ...tags, id, seconds, opening: Math.min(150, opening), story: mean(curve.slice(59,90).map((v: number) => Math.min(150,v))) });
    }
  }
  return [...rows.values()];
}

// Equal votes per video. Compare to other videos of similar duration in the same
// format, then shrink small samples towards neutral. No winner for a weak gap.
function rank(rows: Row[], key: keyof Tags, metric: "opening" | "story") {
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const label = row[key];
    if (!label || (key === "hook" && label === "question")) continue;
    const peers = rows.filter(p => (key !== "hook" || p.hook !== "question") && p.id !== row.id && Math.max(p.seconds,row.seconds) <= Math.min(p.seconds,row.seconds) * 1.5);
    if (peers.length < 4) continue;
    const a = groups.get(label) ?? [];
    a.push(row[metric] - median(peers.map(p => p[metric])));
    groups.set(label,a);
  }
  const options = [...groups].filter(([,v]) => v.length >= 4).map(([label,v]) => ({
    label, videos: v.length, adjusted_points: round(median(v) * v.length / (v.length + 5)),
  })).sort((a,b) => b.adjusted_points - a.adjusted_points || a.label.localeCompare(b.label));
  const preferred = options.length >= 2 && options[0].adjusted_points > 0 &&
    options[0].adjusted_points - options[1].adjusted_points >= 2 ? options[0].label : null;
  return { preferred, options };
}
export function select(rows: Row[], kind: VideoKind) {
  return { format: kind, day: 7, videos: rows.length, opening_second: kind === "short" ? 5 : 30,
    hook: rank(rows,"hook","opening"), middle: rank(rows,"middle","story"), framework: rank(rows,"framework","story") };
}
export function guidance(data: string, kind: VideoKind) {
  try { return select(rowsFor(data,kind),kind); }
  catch { return select([],kind); } // analytics availability must not stop a medically sound script
}
