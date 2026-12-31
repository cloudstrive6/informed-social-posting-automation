/**
 * The link to the posting check (src/publish/release.ts), and finalize.
 *
 * `notConnected` always blocks, and is kept for tests. The real link is src/flat/posting.ts (connected 2026-12-08),
 * which calls the functions each method names.
 *
 * Finalize uploads, archives and queues the exact checked file once. It never uses the old finalizer, the
 * Editor-in-Chief or any other agent.
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { config } from "../lib/config.js";
import { targetsFor, type ContentItem, type PostTarget } from "../lib/items.js";
import { addDays, localDate } from "../lib/time.js";
import { assertPassed } from "./checks.js";
import { postAsMade, shotTimes, tiktokCoverMs, type Deps } from "./make.js";
import type { PostText, Shots } from "./schema.js";
import { feedback } from "./retention-choice.js";
import type { Draft } from "./schema.js";
import { HERO_DIORAMA } from "../lib/flat.js";
import { FLAT, flatQuota, heroQuota, OVERRIDE_DATE, weekHasRoom, type VideoKind } from "./settings.js";
import { fileSha, hashOf, stable, type Piece } from "./state.js";
import { postFields, type Timing } from "./words.js";

export interface Check { result: "PASS"; video: string }
/** The same fields as `Release` in src/publish/release.ts. */
export interface ReleaseRecord {
  item: string; /** only a hero-diorama record names its format */ format?: string; video: string; cover: string; posts: Record<string, string>;
  checks: { medical: Check; picture: Check; trust: Check; technical: Check; copy: Check & { posts: Record<string, string>; cover: string } };
  score: { result: "PASS" } | { result: "FAIL_SCORE_ONLY"; override: string };
  approved: { by: "automation"; at: string };
}
export type FlatItem = ContentItem & { release?: ReleaseRecord; media: ContentItem["media"] & { tiktok_cover_ms?: number } };

export interface PostingCheck {
  connected: boolean;
  /** Exactly what each platform gets, and its hash. Real: buildPost(item, p).body and postHashes(item), with release.cover set. */
  preview(item: FlatItem, cover: string): Record<string, { body: unknown; hash: string }>;
  /** Every reason it can't post. Real: releaseProblems(item, files) and slotProblems(item). */
  problems(item: FlatItem, files: { video: string; cover: string }): string[];
  /** Put a Short's cover on the media branch. Real: the missing publishCover(item, file) in storage.ts. */
  publishCover(item: FlatItem, file: string): Promise<void>;
  /**
   * Save the item and its covered topic to main in one push. Real: pushToMain(). It must refuse if the queue file is
   * already there, unless it's the same item and video ("already").
   */
  queue(item: FlatItem, covered: object): Promise<"queued" | "already">;
}

const NOT_CONNECTED = "the posting check isn't connected yet, so nothing can be released";
export const notConnected: PostingCheck = {
  connected: false,
  // Only for test runs, so the checkers have something to read. A release never accepts these hashes.
  preview: item => Object.fromEntries(Object.entries(postFields(item.package as unknown as PostText, item.kind as VideoKind)).map(([post, body]) => {
    const sent = { post, body, ai_label: "on", links: "none", tags: post.startsWith("youtube") ? item.package.tags : [], tiktok_cover_ms: post.startsWith("tiktok") ? item.media.tiktok_cover_ms : null };
    return [post, { body: sent, hash: `not-connected-${hashOf(sent)}` }];
  })),
  problems: () => [NOT_CONNECTED],
  publishCover: async () => { throw new Error(NOT_CONNECTED); },
  queue: async () => { throw new Error(NOT_CONNECTED); },
};

// ---------- the item ----------

/** The format a piece posts as. */
export const formatOf = (p: Piece): string => (p.state.hero ? HERO_DIORAMA : FLAT);

/** The public queue item. It holds no script, reports, scores or private paths. */
export function buildItem(p: Piece, posts: PostTarget[] = targetsFor(p.state.kind, 0, p.state.date)): FlatItem {
  const { id, date, kind, piece, topic: t } = p.state, post = postAsMade(p), timing = p.json<Timing>("timing.json");
  const shot = shotTimes(p.json<Shots>("shots.json"), timing).find(s => s.id === post.cover.shot);
  if (!shot) throw new Error("the cover's shot doesn't exist");
  return {
    id, date, kind, format: formatOf(p), status: "ready", approved_by: "automation",
    plan: { id: piece, kind, topic: t.topic, angle: t.angle, working_title: t.working_title, target_keyword: t.target_keyword, trend_stage: t.trend_stage, why: t.why, pillar: t.pillar },
    package: { title: post.title, description: post.description, tags: post.tags, ...(kind === "short" ? { social: { ...post.social, threads_caption: "" } } : {}) },
    media: {
      video: basename(p.video), thumbnail: basename(p.cover), duration: timing.duration,
      // the hook frame, unless a fix of the post chose a caption: frame 0 shows the hook title whole, before the first
      // caption. The middle of the cover's shot could land on half a sentence, which reads as a claim of its own
      ...(kind === "short" ? { tiktok_cover_ms: p.state.hero ? p.state.hero.tiktokCoverMs : tiktokCoverMs(p, post) } : {}),
    },
    release_tag: `content-${date}`, posts, created_at: new Date(0).toISOString(),
  };
}

// ---------- slots ----------

const OFF = ["failed", "held", "skipped"];
const live = (i: ContentItem) => (i.status === "ready" ? i.posts.filter(x => !OFF.includes(x.status)) : []);
/** The New York date of a slot, or "" if its time can't be read. */
export const slotDay = (slot: string) => (Number.isFinite(Date.parse(slot)) ? localDate(config.audience.timezone, new Date(slot)) : "");
/** The posting date of every long video that has a slot. */
export const longDays = (items: ContentItem[]) => items.filter(i => i.kind === "long").flatMap(i => [...new Set(live(i).map(x => slotDay(x.slot)))]);
const bookedOn = (items: ContentItem[], kind: VideoKind, date: string) =>
  items.filter(i => i.kind === kind && live(i).some(x => slotDay(x.slot) === date)).length;

/**
 * The first free schedule slot at least `leadHours` away that fits the daily and weekly amounts, and the spacing on every platform.
 * A skipped piece's slot stays empty unless a finished piece can still use it. undefined means there's no free slot, or
 * that a booked slot's time can't be read, so the spacing can't be checked. With `date` (the piece's posting date), a
 * slot more than a day before it is passed over, because the posting check refuses it (slotProblems).
 */
export function pickSlot(kind: VideoKind, items: ContentItem[], now: number, leadHours: number, date?: string, quota = flatQuota(kind)): PostTarget[] | undefined {
  const today = localDate(config.audience.timezone, new Date(now)), gap = config.spacing[kind] * 3600_000;
  if (!(gap > 0) || !quota) return undefined;
  const earliest = date === undefined ? -Infinity : Date.parse(`${date}T00:00:00Z`) - 86400_000;
  for (let n = 0; n < 10; n++) {
    const day = addDays(today, n);
    if (bookedOn(items, kind, day) >= quota || (kind === "long" && !weekHasRoom(longDays(items), day))) continue;
    for (let i = 0; i < config.schedule[kind].length; i++) {
      const posts = targetsFor(kind, i, day), t = Date.parse(posts[0]?.slot ?? "");
      if (!(t >= now + leadHours * 3600_000) || !(t >= earliest)) continue;
      const clash = items.some(x => x.kind === kind && live(x).some(y => posts.some(z => z.platform === y.platform) && !(Math.abs(Date.parse(y.slot) - t) >= gap)));
      if (!clash) return posts;
    }
  }
  return undefined;
}

/** Finished pieces that are queued and still to come. */
export const buffered = (items: ContentItem[], kind: VideoKind, now: number) =>
  items.filter(i => i.format === FLAT && i.kind === kind && live(i).some(x => Date.parse(x.slot) > now)).length;

// ---------- the release record ----------

export function buildRelease(p: Piece, d: Deps, item: FlatItem, now: number): ReleaseRecord {
  if (!d.posting.connected) throw new Error(NOT_CONNECTED);
  const r = assertPassed(p, d); // every check, against the bytes on disk right now
  const check = { result: "PASS" as const, video: r.video };
  return {
    item: `${item.date}/${item.id}`, ...(p.state.hero ? { format: formatOf(p) } : {}), video: r.video, cover: r.cover, posts: r.posts,
    checks: { medical: check, picture: check, trust: check, technical: check, copy: { ...check, posts: r.posts, cover: r.cover } },
    score: r.score === "PASS" ? { result: "PASS" } : { result: "FAIL_SCORE_ONLY", override: OVERRIDE_DATE },
    approved: { by: "automation", at: new Date(now).toISOString() },
  };
}

// ---------- finalize ----------

export interface FinalizeDeps {
  items: () => ContentItem[];
  /** SHA-256 of a file already on the public release, or undefined if it isn't there */
  assetSha: (tag: string, name: string) => Promise<string | undefined>;
  upload: (tag: string, files: string[]) => Promise<void>;
  archive: (date: string, id: string, dir: string) => Promise<string | undefined>;
}

/**
 * Finalize one piece. It's safe to run again after a stop at any point: a matching upload isn't sent again, a different
 * one is never replaced, and the queue save happens once. Returns a problem for the owner, if there is one.
 */
export async function finalizePiece(p: Piece, d: Deps, f: FinalizeDeps, jobMode: string | undefined): Promise<string | undefined> {
  const s = p.state;
  // a test piece can never be released, even by a real job, and a test job can't release a real piece
  if (s.mode !== "real" || jobMode !== "real") throw new Error("this is a test run, so nothing may be released");
  if (s.status === "queued") return undefined;
  if (s.status !== "ready") throw new Error("this piece isn't ready");
  if (!d.posting.connected) throw new Error(NOT_CONNECTED);

  const now = d.now(), items = f.items();
  // the queue save worked just before a stop: nothing is sent or booked again
  const before = items.find(i => i.date === s.date && i.id === s.id) as FlatItem | undefined;
  if (before) {
    if (before.format !== formatOf(p) || before.release?.video !== fileSha(p.path(p.video))) throw new Error("another item with this id is already queued");
    s.status = "queued"; s.reason = undefined;
    p.save();
    return undefined;
  }
  const posts = pickSlot(s.kind, items, now, d.limits.leadHours, s.date, s.hero ? heroQuota(s.kind) : undefined);
  if (!posts) return `there's no free slot that fits the schedule, the spacing and the ${d.limits.leadHours}-hour lead`;

  let item = buildItem(p, posts);
  item.created_at = new Date(now).toISOString();
  item = { ...item, release: buildRelease(p, d, item, now) };
  const files = { video: fileSha(p.path(p.video)), cover: fileSha(p.path(p.cover)) };
  let tags: ReturnType<typeof feedback> = {};
  try { if (p.has("draft.json")) tags = feedback(s.id, p.json<Draft>("draft.json")); }
  catch { /* Older checkpoints can lack optional creative metadata. */ }
  const problems = d.posting.problems(item, files);
  if (problems.length) throw new Error(`the posting check refused it: ${problems.slice(0, 5).join("; ")}`);

  for (const [file, sha] of [[p.path(p.video), files.video], [p.path(p.cover), files.cover]]) {
    const name = basename(file), there = await f.assetSha(item.release_tag!, name);
    if (there && there !== sha) throw new Error("a different file with this name is already on the release, so nothing was replaced");
    if (!there) await f.upload(item.release_tag!, [file]);
    if ((await f.assetSha(item.release_tag!, name)) !== sha) throw new Error("the uploaded file doesn't match the checked one");
  }
  if (s.kind === "short") await d.posting.publishCover(item, p.path(p.cover));
  // only the public files go to the archive, never the voice, reports or scores
  const dir = p.path("archive");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "final"), { recursive: true });
  for (const file of [p.path(p.video), p.path(p.cover)]) copyFileSync(file, join(dir, "final", basename(file)));
  writeFileSync(join(dir, "item.json"), stable(item));
  item.archive_url = await f.archive(s.date, s.id, dir);
  rmSync(dir, { recursive: true, force: true });
  if (fileSha(p.path(p.video)) !== files.video || fileSha(p.path(p.cover)) !== files.cover) throw new Error("a finished file changed during finalize");
  await d.posting.queue(item, { date: s.date, kind: s.kind, topic: s.topic.topic, angle: s.topic.angle, title: item.package.title,
    // Allowlisted editorial labels from the finished script only. The release record stays unchanged.
    ...tags });
  s.status = "queued"; s.reason = undefined;
  p.save();
  return item.archive_url ? undefined : "it's queued, but the B2 archive copy failed";
}
