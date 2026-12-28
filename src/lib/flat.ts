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
import { listDirs } from "./fsx.js";
import type { ContentItem, PostTarget } from "./items.js";

export const FLAT_SPACE = "flat-space";
/** The Hero Science Diorama format (owner, 2026-12-27): made outside this repo's flat builder, posted by the same checked route. */
export const HERO_DIORAMA = "hero-diorama";
/** Formats that post only with a complete release record (src/publish/release.ts), through src/publish/flatSpace.ts. */
export const RELEASE_FORMATS: readonly string[] = [FLAT_SPACE, HERO_DIORAMA];
type Flat = { format?: unknown; release?: unknown };

/** An item with a release record counts even if its format label was lost, so no other code path can pick it up. */
export const isFlat = (i: Flat | undefined): boolean =>
  !!i && ((typeof i.format === "string" && RELEASE_FORMATS.includes(i.format.trim())) || i.release !== undefined);

/**
 * The format whose approval decides whether a booked release-record item is pulled. A format named in the record wins (a
 * hero-diorama record always names it and a flat-space one never does, src/publish/release.ts), so pausing hero-diorama
 * pulls its booked video even if the label was lost or changed. Then the label. With neither, it's flat-space, as before.
 */
export const releaseFormat = (i: Flat | undefined): string => {
  const r = i?.release as { format?: unknown } | null | undefined;
  const named = [r?.format, i?.format].map(f => (typeof f === "string" ? f.trim() : ""));
  return named.find(f => RELEASE_FORMATS.includes(f)) ?? FLAT_SPACE;
};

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
  & Pick<PostTarget, "status" | "slot" | "remote_id" | "url" | "error" | "published_at" | "private_at" | "label">;

// paths inside the repo
const RECORDS = "data/ops/flat-space";
const dirOf = (i: Ref) => `${RECORDS}/${refOf(i)}`;
export const itemFile = (i: Ref) => `data/queue/${refOf(i)}.json`;
export const recordFile = (i: Ref, platform: string) => `${dirOf(i)}/${platform}.json`;
export const pullFile = (i: Ref) => `${dirOf(i)}/pulled.json`;

export const isPulled = (i: Ref) => validRef(i) && existsSync(join(ROOT, pullFile(i)));

/** Every item with saved records or a pull, whatever has happened to its queue file. */
export const savedRefs = (): Ref[] =>
  listDirs(join(ROOT, RECORDS)).flatMap(date => listDirs(join(ROOT, RECORDS, date)).map(id => ({ date, id }))).filter(validRef);
export const PLATFORMS = ["youtube", "instagram", "tiktok", "facebook"];
/** At least one post was claimed, so it's certainly flat-space. A pull alone doesn't show that. */
export const hasRecords = (i: Ref) => validRef(i) && PLATFORMS.some(p => existsSync(join(ROOT, recordFile(i, p))));
const SAVED = ["sending", "unclear", "scheduled", "published", "held"];

/** A JSON object, or undefined if the text is missing, damaged or something else. Never throws. */
export function parseObject(text: string | undefined): Record<string, any> | undefined {
  try { const x = JSON.parse(text ?? ""); return x && typeof x === "object" && !Array.isArray(x) ? x : undefined; } catch { return undefined; }
}

/** The saved record of one post in the working folder, or undefined if there's none. One that can't be read is unclear. */
export function readRecord(i: Ref, platform: string): Partial<PostRecord> & { status: PostTarget["status"] } | undefined {
  const file = join(ROOT, recordFile(i, platform));
  if (!validRef(i) || !PLATFORMS.includes(platform) || !existsSync(file)) return undefined;
  let r: Partial<PostRecord> | undefined;
  try { r = parseObject(readFileSync(file, "utf8")); } catch { /* unclear */ }
  return { ...r, status: SAVED.includes(r?.status ?? "") ? r!.status! : "unclear" };
}

/** Put the saved records on top of an item just read from its JSON. */
export function applyRecords(item: ContentItem): ContentItem {
  if (!isFlat(item)) return item;
  // a damaged flat-space item can't post, and it mustn't stop the other items either
  item.package ??= {}; item.media ??= {}; item.plan ??= {} as ContentItem["plan"];
  if (!Array.isArray(item.posts) || item.posts.some(p => !p || typeof p !== "object")) item.posts = [];
  if (!validRef(item)) return item;
  if (isPulled(item)) item.status = "held";
  for (const p of item.posts) {
    const r = readRecord(item, p.platform);
    if (!r) continue;
    const { claim, at, ...saved } = r;
    Object.assign(p, saved);
  }
  return item;
}
