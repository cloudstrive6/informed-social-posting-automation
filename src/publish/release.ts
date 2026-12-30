/**
 * The posting check for flat-space items (owner, 2026-12-01). An item may post only with a release record showing
 * that this exact video, cover and text passed every check. Anything missing, extra, misspelled or changed blocks it.
 * A low quality or virality score doesn't: it's recorded as FAIL_SCORE_ONLY with the date of the owner's override.
 *
 * buildPost makes exactly what each platform gets. The record holds that output's hash, and src/publish/flatSpace.ts
 * sends that same output. Only the slot, file addresses and platform ids are added later, so spacing can move the slot.
 *
 * This repo is public: the record holds hashes, results and dates only. Tested in scripts/flat-release-selftest.ts.
 */
import { createHash } from "node:crypto";
import { config } from "../lib/config.js";
import { HERO_DIORAMA, isPulled, refOf, RELEASE_FORMATS, validRef } from "../lib/flat.js";
import type { ContentItem, PostTarget } from "../lib/items.js";
import { cleanDeep } from "../lib/text.js";
import { stripVideoLinks } from "./funnel.js";
import { cleanDescription, trimTags } from "./youtube.js";

/** A check that passed, and the SHA-256 of the video it looked at. */
export interface Check { result: "PASS"; video: string }
export interface Release {
  /** <date>/<id> of the one item this record is for */
  item: string;
  /** SHA-256 of the video, and of the cover if there is one */
  video: string; cover?: string;
  /** SHA-256 of exactly what each platform gets, e.g. { "youtube:short": "..." } (the release-preview command prints them) */
  posts: Record<string, string>;
  checks: {
    medical: Check; picture: Check; trust: Check; technical: Check;
    /** fact and trust check of the post text and the cover */
    copy: Check & { posts: Record<string, string>; cover?: string };
  };
  /** override: date of the owner's override (YYYY-MM-DD, UTC), only with FAIL_SCORE_ONLY */
  score: { result: "PASS" } | { result: "FAIL_SCORE_ONLY"; override: string };
  /**
   * Only on a hero-diorama record, where it must be exactly "hero-diorama": the record is then valid under that label
   * alone, so a hero video can't post under flat-space's approval, and flat-space records are unchanged.
   */
  format?: string;
  /** at: UTC time, e.g. 2026-12-01T09:00:00Z. "automation" needs that format's own switch: config.flatSpace or config.heroDiorama automationMayApprove */
  approved: { by: "owner" | "automation"; at: string };
}
export interface FileHashes { video: string; cover?: string }

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** JSON with every object's keys sorted, so the same content always gives the same text. */
export const stableJson = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);

const POSTS: Record<string, string[]> = {
  short: ["youtube:short", "instagram:reel", "tiktok:short", "facebook:reel"],
  long: ["youtube:long"],
};
type Post = Pick<PostTarget, "platform" | "format">;
export const postKey = (p: Post) => `${p?.platform}:${p?.format}`;

// ---------- what each platform gets ----------

export interface PostBody {
  /** SHA-256 of the cover this platform gets, or null for none (TikTok uses a moment of the video; Shorts can't have one) */
  cover: string | null;
  youtube?: { snippet: Record<string, unknown>; status: Record<string, unknown> };
  instagram?: Record<string, string>;
  tiktok?: { caption: string; media: { thumbnail_timestamp_ms: number }; configuration: Record<string, unknown> };
  facebook?: Record<string, string>;
}

/** Exactly what one platform gets. Text that cleaning or a length limit would change is a problem, never a quiet edit. */
export function buildPost(item: ContentItem, p: Post): { body: PostBody; problems: string[] } {
  const key = postKey(p), pk = item.package ?? {}, social = (pk.social ?? {}) as unknown as Record<string, unknown>;
  const cover = item.release?.cover ?? null;
  const problems: string[] = [];
  const text = (name: string, raw: unknown, max: number, ...clean: ((s: string) => string)[]): string => {
    if (typeof raw !== "string" || !raw.trim()) { problems.push(`${key}: no ${name}`); return ""; }
    if (/\p{Cs}/u.test(raw)) problems.push(`${key}: the ${name} has half of an emoji or symbol, so it would be changed when it's sent`);
    const sent = clean.reduce((s, f) => f(s), cleanDeep(raw)).trim().slice(0, max);
    if (sent !== raw) problems.push(`${key}: cleaning or the ${max}-character limit would change the ${name}`);
    return sent;
  };
  const youtube = (title: unknown, description: unknown, cov: string | null): PostBody => {
    const snippet = {
      title: text("title", title, 100, s => s.replace(/[<>]/g, "")), // YouTube refuses "<" and ">"
      description: text("description", description, 4900, stripVideoLinks, cleanDescription),
      tags: pk.tags ?? [], categoryId: "27", defaultLanguage: "en", defaultAudioLanguage: "en",
    };
    if (Buffer.byteLength(snippet.description) > 5000) problems.push(`${key}: the description is over YouTube's 5,000 bytes`);
    const tags = snippet.tags as unknown;
    if (!Array.isArray(tags) || tags.some(t => typeof t !== "string" || /\p{Cs}/u.test(t)) || stableJson(trimTags(cleanDeep(tags))) !== stableJson(tags)) problems.push(`${key}: cleaning or the length limit would change the tags`);
    return { cover: cov, youtube: { snippet, status: { privacyStatus: "public", selfDeclaredMadeForKids: false, embeddable: true, license: "youtube", containsSyntheticMedia: true } } };
  };
  switch (key) {
    case "youtube:short": return { body: youtube(social.youtube_short_title, social.youtube_short_description, null), problems };
    case "youtube:long": return { body: youtube(pk.title, pk.description, cover), problems };
    case "instagram:reel": {
      const caption = text("caption", social.instagram_caption, 2200);
      if ((caption.match(/#[\p{L}\p{N}_]/gu) ?? []).length > 5) problems.push(`${key}: Instagram allows 5 hashtags at most`);
      return { problems, body: { cover, instagram: { media_type: "REELS", caption, share_to_feed: "true", is_ai_generated: "true" } } };
    }
    case "tiktok:short": {
      const ms = item.media?.tiktok_cover_ms as number;
      if (!Number.isInteger(ms) || ms < 0 || !(ms < (item.media.duration ?? 0) * 1000)) problems.push(`${key}: media.tiktok_cover_ms must be a whole number of milliseconds inside the video`);
      const configuration = { privacy_status: "public", allow_comment: true, allow_duet: true, allow_stitch: true, is_ai_generated: true };
      const caption = text("caption", social.tiktok_caption, 2200);
      if ((caption.match(/#[\p{L}\p{N}_]/gu) ?? []).length > 5) problems.push(`${key}: TikTok allows 5 hashtags at most`);
      return { problems, body: { cover: null, tiktok: { caption, media: { thumbnail_timestamp_ms: ms }, configuration } } };
    }
    case "facebook:reel": return { problems, body: { cover: null, facebook: { upload_phase: "finish", video_state: "PUBLISHED", description: text("caption", social.facebook_caption, 5000), is_ai_generated: "true" } } };
  }
  return { body: { cover: null }, problems: [`${key} isn't a flat-space post`] };
}

/** The hash the release record must hold for this post. */
export const postHash = (item: ContentItem, p: Post) => sha256(stableJson({ post: postKey(p), ...buildPost(item, p).body }));
export const postHashes = (item: ContentItem) => Object.fromEntries(item.posts.map(p => [postKey(p), postHash(item, p)]));

// ---------- the check ----------

const isObject = (x: unknown): x is Record<string, any> => !!x && typeof x === "object" && !Array.isArray(x);
/** Every problem with the keys: the `must` ones have to be there, and only they and the `may` ones are allowed. */
const keyProblems = (name: string, x: unknown, must: string[], may: string[] = []): string[] => !isObject(x) ? [`${name} is missing`] : [
  ...must.filter(k => !Object.hasOwn(x, k)).map(k => `${name}.${k} is missing`),
  ...Object.keys(x).filter(k => !must.includes(k) && !may.includes(k)).map(k => `${name}.${k.slice(0, 30)} isn't allowed`),
];
const isHash = (x: unknown) => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
/** A real UTC time. Comparing it with the parsed time refuses days like 30 February. */
const isTime = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{3})?Z$/.test(x)
  && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().startsWith(x.slice(0, 19));
const STATUSES = ["pending", "scheduled", "published", "failed", "held", "skipped", "sending", "unclear"];

/**
 * Every reason this item may not post; none = it may. Pass the hashes of the real files just before sending them.
 * Never throws: a check that can't run is a problem too.
 */
export function releaseProblems(item: ContentItem, files?: FileHashes): string[] {
  try { return findProblems(item, files); }
  catch (e) { return [`the release check couldn't run: ${(e as Error).message}`]; }
}

function findProblems(item: ContentItem, files?: FileHashes): string[] {
  const out: string[] = [];
  const need = (ok: boolean, problem: string) => { if (!ok) out.push(problem); };

  // the item
  need(typeof item.format === "string" && RELEASE_FORMATS.includes(item.format), `format must be exactly ${RELEASE_FORMATS.map(f => `"${f}"`).join(" or ")}`);
  need(item.status === "ready", "the item is held");
  need(!isPulled(item), "the item was pulled");
  need(validRef(item), "the id or date isn't valid");
  need((item.kind === "short" || item.kind === "long") && String(item.id)[0] === { short: "S", long: "L" }[item.kind], "kind must be short (S ids) or long (L ids)");
  const pillars = (config.youtube?.playlists ?? []).map(l => l.pillar);
  need(isObject(item.plan) && item.plan.id === String(item.id).split("-")[0] && item.plan.kind === item.kind
    && [item.plan.topic, item.plan.working_title].every(t => typeof t === "string" && !!t.trim())
    && pillars.includes(item.plan.pillar ?? ""), "plan needs the same id and kind, a topic and working_title (text), and a known pillar");
  const posts = Array.isArray(item.posts) ? item.posts : [];
  const keys = posts.map(postKey);
  need(keys.length > 0 && new Set(keys).size === keys.length, "posts must list each platform once");
  for (const p of posts) {
    need(!!POSTS[item.kind]?.includes(postKey(p)), `${postKey(p)} isn't a flat-space post`);
    need(STATUSES.includes(p?.status), `${postKey(p)} has an unknown status`);
  }

  // the files
  const m = item.media ?? {}, seconds = m.duration as number;
  need(m.video === `${item.id}.mp4`, "media.video must be <id>.mp4");
  need(m.thumbnail === undefined || m.thumbnail === `${item.id}-cover.jpg`, "media.thumbnail must be <id>-cover.jpg");
  need(!m.slides && !item.image_urls, "slides aren't allowed");
  need(item.release_tag === `content-${item.date}`, "release_tag must be content-<date>");
  out.push(...lengthProblems(item, seconds));

  // the release record
  out.push(...keyProblems("release", item.release, ["item", "video", "posts", "checks", "score", "approved"], ["cover", "format"]));
  need(item.format === HERO_DIORAMA ? item.release?.format === HERO_DIORAMA : item.release?.format === undefined, "the release record is for another format");
  const r: Partial<Release> = isObject(item.release) ? item.release : {};
  need(r.item === refOf(item), "release.item is for another item");
  need(isHash(r.video), "release.video isn't a SHA-256");
  need(r.cover === undefined || isHash(r.cover), "release.cover isn't a SHA-256");
  need((r.cover === undefined) === (m.thumbnail === undefined), "release.cover and media.thumbnail must come together");

  const hashes: Record<string, string> = {};
  for (const p of posts) {
    out.push(...buildPost(item, p).problems);
    hashes[postKey(p)] = postHash(item, p);
    need(r.posts?.[postKey(p)] === hashes[postKey(p)], `${postKey(p)}: the text or settings aren't the approved ones`);
  }
  need(stableJson(r.posts) === stableJson(hashes), "release.posts must list exactly this item's posts");

  const checks = ["medical", "picture", "trust", "technical", "copy"] as const;
  out.push(...keyProblems("release.checks", r.checks, [...checks]));
  for (const name of checks) {
    const c = r.checks?.[name];
    out.push(...keyProblems(`release.checks.${name}`, c, name === "copy" ? ["result", "video", "posts"] : ["result", "video"], name === "copy" ? ["cover"] : []));
    need(c?.result === "PASS", `the ${name} check isn't a PASS`);
    need(!!c?.video && c.video === r.video, `the ${name} check was for another video`);
  }
  need(stableJson(r.checks?.copy?.posts) === stableJson(hashes), "the copy check was for other text or settings");
  need(r.checks?.copy?.cover === r.cover, "the copy check was for another cover");

  const score = r.score as { result?: string; override?: string };
  out.push(...keyProblems("release.score", score, score?.result === "FAIL_SCORE_ONLY" ? ["result", "override"] : ["result"]));
  need(score?.result === "PASS" || score?.result === "FAIL_SCORE_ONLY", "the score result must be PASS or FAIL_SCORE_ONLY");
  if (score?.result === "FAIL_SCORE_ONLY") {
    const day = `${score.override}T00:00:00Z`;
    need(typeof score.override === "string" && isTime(day) && Date.parse(day) <= Date.now(),
      "FAIL_SCORE_ONLY needs the date of the override (YYYY-MM-DD, UTC, not in the future)");
  }

  out.push(...keyProblems("release.approved", r.approved, ["by", "at"]));
  need(r.approved?.by === "owner" || (r.approved?.by === "automation" && (item.format === HERO_DIORAMA ? config.heroDiorama : config.flatSpace)?.automationMayApprove === true), "not approved by the owner (automation may not approve)");
  need(isTime(r.approved?.at) && Date.parse(r.approved!.at) <= Date.now(), "release.approved.at must be a UTC time that has passed");

  // the real files, just before they're sent
  if (files) {
    need(files.video === r.video, "the video file isn't the approved one");
    need(files.cover === r.cover, "the cover file isn't the approved one");
  }
  return [...new Set(out)];
}

/** Length limits for the item's own number, and again for the length measured from the real file. */
export function lengthProblems(item: ContentItem, seconds: number): string[] {
  const out: string[] = [];
  if (!(typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0)) return ["the video length (media.duration, in seconds) is missing"];
  if (Math.abs(seconds - item.media.duration!) > 0.5) out.push(`the file is ${seconds.toFixed(1)} s, not ${item.media.duration} s`);
  if (item.kind === "short" && seconds > 178) out.push("a Short can't be over 178 s");
  // Facebook's API for longer videos has no AI label
  if (item.posts?.some?.(p => postKey(p) === "facebook:reel") && (seconds < 3 || seconds > 90)) out.push("a Facebook Reel must be 3 to 90 s");
  return out;
}

/** Problems with the real cover. The platforms would only refuse it after the claim. */
export function coverProblems(item: ContentItem, cover: Buffer): string[] {
  const mb = item.kind === "long" ? 2 : 8; // YouTube's and Instagram's limits
  return cover.length >= 3 && cover.length <= mb * 1024 * 1024 && cover.readUIntBE(0, 3) === 0xffd8ff ? [] : [`the cover must be a JPEG of ${mb} MB or less`];
}

/**
 * The whole item posts at one time. Once YouTube is scheduled its time is fixed, so a moved slot on any post is a problem.
 * It must also be near the item's date. That catches a wrong year, and the publisher only reads 30 days of items, so a
 * hold on a booked video must come within that time.
 */
export function slotProblems(item: ContentItem): string[] {
  if (!item.posts.every(p => isTime(p.slot))) return ["every slot must be a UTC time like 2026-12-01T18:00:00.000Z"];
  if (new Set(item.posts.map(p => Date.parse(p.slot))).size !== 1) return ["the posts don't all have the same slot"];
  const days = (Date.parse(item.posts[0].slot) - Date.parse(`${item.date}T00:00:00Z`)) / 86400_000;
  return days >= -1 && days <= 28 ? [] : [`the slot (${item.posts[0].slot}) is too far from the item's date (${item.date}), so check its day and year`];
}
