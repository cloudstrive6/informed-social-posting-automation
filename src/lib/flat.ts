/**
 * flat-space items: what they are, and their saved records (one small file per post).
 *
 * data/ops/flat-space/<date>/<id>/<platform>.json  the claim on a post, then its result. Nothing is sent without it.
 * data/ops/flat-space/<date>/<id>/pulled.json      the item was pulled. This file is never removed.
 *
 * The records win over the item's own JSON. Only the run that made a claim writes its result (another run may only
 * mark it unclear), and they go straight to main (src/publish/pushMain.ts). So a merge of the item's JSON, including
 * `git pull --rebase -X theirs`, can't turn a sent post back into one that still needs posting.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./config.js";
import type { ContentItem, PostTarget } from "./items.js";

export const FLAT_SPACE = "flat-space";
type Flat = { format?: unknown; release?: unknown };

/** An item with a release record counts even if its format label was lost, so no other code path can pick it up. */
export const isFlat = (i: Flat | undefined): boolean =>
  !!i && ((typeof i.format === "string" && i.format.trim() === FLAT_SPACE) || i.release !== undefined);

/** For commands that would change or repeat a post: only its own publisher may touch a flat-space item. */
export function refuseFlat(item: Flat | undefined, what: string) {
  if (isFlat(item)) throw new Error(`${what} isn't allowed for flat-space items, so nothing was changed`);
}

type Ref = { date: string; id: string };
export const refOf = (i: Ref) => `${i.date}/${i.id}`;

/** A real date, and an id like S1-some-topic (at most 48 characters, so the Telegram pull button fits). */
export function validRef(i: Ref): boolean {
  if (typeof i.id !== "string" || i.id.length > 48 || !/^[SL][1-9][0-9]?(-[a-z0-9]+)+$/.test(i.id)) return false;
  if (typeof i.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(i.date)) return false;
  const t = Date.parse(`${i.date}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(i.date);
}

/** What the last run saved about one post. */
export type PostRecord = { claim: string; at: string }
  & Pick<PostTarget, "status" | "slot" | "remote_id" | "url" | "error" | "published_at" | "private_at">;

// paths inside the repo
const dirOf = (i: Ref) => `data/ops/flat-space/${refOf(i)}`;
export const itemFile = (i: Ref) => `data/queue/${refOf(i)}.json`;
export const recordFile = (i: Ref, platform: string) => `${dirOf(i)}/${platform}.json`;
export const pullFile = (i: Ref) => `${dirOf(i)}/pulled.json`;

export const isPulled = (i: Ref) => validRef(i) && existsSync(join(ROOT, pullFile(i)));

const PLATFORMS = ["youtube", "instagram", "tiktok", "facebook"];
const SAVED = ["sending", "unclear", "scheduled", "published", "held"];

/** Put the saved records on top of an item just read from its JSON. A record that can't be read counts as unclear. */
export function applyRecords(item: ContentItem): ContentItem {
  if (!isFlat(item)) return item;
  // a damaged flat-space item can't post, and it mustn't stop the other items either
  item.package ??= {}; item.media ??= {}; item.plan ??= {} as ContentItem["plan"];
  if (!Array.isArray(item.posts) || item.posts.some(p => !p || typeof p !== "object")) item.posts = [];
  if (!validRef(item)) return item;
  if (isPulled(item)) item.status = "held";
  for (const p of item.posts) {
    if (!PLATFORMS.includes(p.platform)) continue;
    const file = join(ROOT, recordFile(item, p.platform));
    if (!existsSync(file)) continue;
    let r: Partial<PostRecord> = {};
    try { r = JSON.parse(readFileSync(file, "utf8")) ?? {}; } catch { /* unclear, below */ }
    const { claim, at, ...saved } = r;
    Object.assign(p, saved, { status: SAVED.includes(saved.status!) ? saved.status : "unclear" });
  }
  return item;
}
