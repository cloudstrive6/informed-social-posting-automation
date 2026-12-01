import { join } from "node:path";
import { config, DATA, ScheduleKey } from "./config.js";
import { applyRecords, isFlat } from "./flat.js";
import { listDirs, readJson, writeJson } from "./fsx.js";
import type { Carousel, FactCheck, PlannedPiece, Script, SocialCopy, ThumbConcept } from "./schemas.js";
import { slotTime } from "./time.js";
import type { Release } from "../publish/release.js";
import { readdirSync, existsSync } from "node:fs";

export type Platform = "youtube" | "instagram" | "facebook" | "tiktok" | "threads";
export type PostFormat = "long" | "short" | "reel" | "carousel" | "post";

export interface PostTarget {
  platform: Platform; format: PostFormat; slotKey: ScheduleKey; slot: string;
  /** flat-space only: "sending" = claimed, no result saved yet; "unclear" = it may have gone out. Never post either again. */
  status: "pending" | "scheduled" | "published" | "failed" | "held" | "skipped" | "sending" | "unclear";
  remote_id?: string; url?: string; error?: string; attempts: number; published_at?: string;
  /** YouTube long video: id of the channel's own first comment (src/publish/firstComment.ts); also kept in data/ops/first-comments.json */
  first_comment_id?: string;
  /** flat-space: when a pulled YouTube video was made private */
  private_at?: string;
  /** flat-space, Instagram only: what reading its AI label back showed. Missing here = not answered yet. */
  label?: "yes" | "missing" | "unconfirmed";
}

/** Per-post fields logged by the publisher and kept in analytics rows (growth strategy step 0). */
export interface PostMeta {
  /** growth experiment arms, e.g. { "short-length": "tight", "hook-archetype": "negation" } */
  experiments?: Record<string, string>;
  /** spoken words: the sum of the script's scene narration */
  words?: number;
  /** rendered video duration in seconds (item.media.duration) */
  length_s?: number;
  /** number of script scenes */
  scenes?: number;
}

export interface ContentItem {
  id: string; date: string; kind: "long" | "short" | "carousel"; plan: PlannedPiece;
  /** Visual format. Unset on everything made by the original pipeline: see formatOf() in src/lib/pause.ts. */
  format?: string;
  status: "ready" | "held" | "failed";
  hold_reason?: string; review_issue?: number; approved_by?: string;
  factcheck?: FactCheck; script?: Script; carousel?: Carousel;
  package: {
    title?: string; title_candidates?: string[]; description?: string; tags?: string[]; pinned_comment?: string;
    thumbnail?: ThumbConcept; social?: SocialCopy; chapters?: string;
  };
  /** tiktok_cover_ms (flat-space): which moment of the video TikTok shows as the cover */
  media: { video?: string; thumbnail?: string; slides?: string[]; duration?: number; tiktok_cover_ms?: number };
  /** pronunciations learned while narrating this item (merged into data/pronunciations.json at finalize) */
  pronunciations?: Record<string, string>;
  /** Whisper + visual QA results */
  qa?: Record<string, unknown>;
  release_tag?: string;
  /** growth experiment arms this item belongs to, e.g. { "short-length": "tight" } (read by the analyst) */
  experiments?: Record<string, string>;
  /** permanent copy in Backblaze B2 (b2://bucket/content/<date>/<id>/) */
  archive_url?: string;
  /** Public URLs of carousel images (needed by the Instagram API). */
  image_urls?: string[];
  posts: PostTarget[];
  /** flat-space only: the checks this exact piece passed. Hashes, results and dates only (src/publish/release.ts). */
  release?: Release;
  created_at: string;
}

export const queueDir = (date: string) => join(DATA, "queue", date);
export const itemPath = (date: string, id: string) => join(queueDir(date), `${id}.json`);
export const saveItem = (item: ContentItem) => writeJson(itemPath(item.date, item.id), item);

/** Has what the publisher needs to handle it. A damaged flat-space item counts if it says which item it is, so it can still be held. */
const usable = (i: any): boolean => {
  const object = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x);
  if (!object(i) || typeof i.id !== "string" || typeof i.date !== "string") return false;
  return isFlat(i) || (object(i.package) && object(i.plan) && object(i.media)
    && Array.isArray(i.posts) && i.posts.every((p: any) => object(p) && typeof p.slot === "string"));
};

/**
 * `bad` collects the files that can't be read or used, and skips them, so one damaged file can't stop the others. The
 * publisher tells the owner about each one. Without `bad`, a file that can't be read throws.
 */
export function loadItems(dates?: string[], bad?: string[]): ContentItem[] {
  const ds = dates ?? listDirs(join(DATA, "queue"));
  const out: ContentItem[] = [];
  for (const d of ds) {
    const dir = queueDir(d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".json") || f === "plan.json") continue;
      try {
        const item = applyRecords(readJson<ContentItem>(join(dir, f)));
        if (bad && !usable(item)) bad.push(`${d}/${f}`);
        else out.push(item);
      } catch (e) {
        if (!bad) throw e;
        bad.push(`${d}/${f}`);
      }
    }
  }
  return out;
}

/** Which platforms/slots each kind of content goes to. Index i = i-th piece of that kind today. */
export function targetsFor(kind: ContentItem["kind"], index: number, date: string): PostTarget[] {
  const tz = config.audience.timezone;
  const p = config.platforms;
  // every platform of a kind shares the kind's slot, so a piece drops everywhere at the same moment
  const times = config.schedule[kind] ?? [];
  if (!times.length) return [];
  const slot = slotTime(date, times[index % times.length], tz).toISOString();
  const mk = (platform: Platform, format: PostFormat): PostTarget[] =>
    p[platform] ? [{ platform, format, slotKey: kind, slot, status: "pending", attempts: 0 }] : [];
  if (kind === "long") return mk("youtube", "long");
  if (kind === "short") return [...mk("youtube", "short"), ...mk("instagram", "reel"), ...mk("tiktok", "short"), ...mk("facebook", "reel")];
  return [...mk("instagram", "carousel"), ...mk("facebook", "post"), ...mk("tiktok", "carousel"), ...mk("threads", "carousel")];
}
