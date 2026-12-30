import { appendFileSync, readdirSync, readFileSync, existsSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { config, DATA, OUT } from "../lib/config.js";
import { ContentItem, itemPath, loadItems, PostTarget, saveItem } from "../lib/items.js";
import { hasRecords, isFlat, parseObject, refOf, refuseFlat } from "../lib/flat.js";
import { ensureDir, readJson, writeJson } from "../lib/fsx.js";
import { log } from "../lib/log.js";
import { isPaused } from "../lib/pause.js";
import { addElevenUsage } from "../lib/usage.js";
import { addDays, localDate } from "../lib/time.js";
import { coveredPath, CoveredTopic } from "../plan/planDay.js";
import { openReviewIssue, reportFailure } from "../review/issues.js";
import { facebookAlbumPost, facebookReel, facebookVideo, instagramCarousel, instagramReel } from "./meta.js";
import { mediaFile as media, publishImages, releaseAssetUrl, uploadToRelease } from "./storage.js";
import { cleanDeep } from "../lib/text.js";
import { http } from "../lib/http.js";
import { archiveItem } from "./b2.js";
import { recordQuality, updateCraftNotes } from "../analytics/quality.js";
import { notify, notifyDecision, notifyReview } from "../notify/telegram.js";
import { applyDecision, editorDecision } from "../review/autoReview.js";
import { saveLearned } from "../media/pronounce.js";
import { tiktokPost } from "./tiktok.js";
import { postForMeEnabled, tiktokPhotosViaPostForMe, tiktokViaPostForMe } from "./postforme.js";
import { threadsCarousel, threadsText } from "./threads.js";
import { makePublicNow, setThumbnail, uploadVideo } from "./youtube.js";
import { addToPlaylists } from "./playlists.js";
import { postMeta } from "../analytics/measure.js";
import { alertOwner, privatePulled, recentItems, sendFlat, tidyFlat } from "./flatSpace.js";
import { releaseProblems, sha256 } from "./release.js";
import { longDescription, refreshFunnel, rememberFunnel, shortDescription, watchNextFor } from "./funnel.js";

const LOG = join(DATA, "published", "log.jsonl");
const MAX_ATTEMPTS = 3;

function logPost(item: ContentItem, p: PostTarget, at = new Date().toISOString()) {
  ensureDir(join(DATA, "published"));
  appendFileSync(LOG, JSON.stringify({
    at, date: item.date, id: item.id, kind: item.kind, platform: p.platform, format: p.format,
    slot: p.slot, slotKey: p.slotKey, status: p.status, remote_id: p.remote_id, url: p.url, error: p.error,
    title: item.package.title, topic: item.plan.topic, hook: item.script?.hook_pattern, thumb_layout: item.package.thumbnail?.layout, trend_stage: item.plan.trend_stage,
    ...postMeta(item), // experiments, words, length_s, scenes: arm tables and the readout join on these
  }) + "\n");
}

/**
 * The item's own carousel slides as local files. Downloaded from its per-item public URLs, never from the day's
 * release by bare name: two carousels on the same day used to share names (slide-01.jpg…), so the later upload
 * replaced the earlier one's slides in the release and Facebook posted the wrong images.
 */
async function slideFiles(item: ContentItem): Promise<string[]> {
  if (!item.image_urls?.length) return Promise.all(item.media.slides!.map(f => media(item, f)));
  const dir = ensureDir(join(OUT, ".slides", item.date, item.id));
  const files: string[] = [];
  for (const [i, url] of item.image_urls.entries()) {
    const file = join(dir, `${String(i + 1).padStart(2, "0")}-${basename(new URL(url).pathname)}`);
    if (!existsSync(file)) {
      const r = await http(url, { retries: 2 });
      if (!r.ok) throw new Error(`slide ${url}: HTTP ${r.status}`);
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    files.push(file);
  }
  return files;
}

/** When a post goes live: its slot, or now if the slot has passed. */
const liveAt = (p: PostTarget) => new Date(Math.max(Date.parse(p.slot), Date.now()));

/** Publish (or schedule) a single post. YouTube uses native scheduling (publishAt); others post at slot time. */
export async function publishOne(item: ContentItem, p: PostTarget) { // exported for the tests
  refuseFlat(item, "the normal publisher"); // flat-space only goes through sendFlat
  item = { ...item, package: cleanDeep(item.package) }; // last guard: no mojibake or em/en dashes reach a platform (local copy, not saved)
  const s = item.package.social;
  const disclaimer = config.safety.disclaimer;
  switch (`${p.platform}:${p.format}`) {
    case "youtube:long": {
      const next = await watchNextFor(item, liveAt(p)).catch(e => { log.warn(`watch next: ${e.message}`); return undefined; });
      const id = await uploadVideo({ file: await media(item, item.media.video!), title: item.package.title!, description: longDescription(item.package.description!, next), tags: item.package.tags ?? [], publishAt: p.slot });
      if (next) rememberFunnel(id, next.id);
      // the day's Shorts may have gone up before this video existed: point them at it now
      await refreshFunnel({ dates: [item.date], max: 3 }).catch(e => log.warn(`funnel refresh: ${e.message}`));
      if (item.media.thumbnail) await setThumbnail(id, await media(item, item.media.thumbnail)).catch(e => log.warn(`thumbnail: ${e.message}`));
      await addToPlaylists(item, id);
      return { id, url: `https://youtu.be/${id}`, scheduled: Date.parse(p.slot) > Date.now() + 5 * 60_000 };
    }
    case "youtube:short": {
      const next = await watchNextFor(item, liveAt(p)).catch(e => { log.warn(`full breakdown link: ${e.message}`); return undefined; });
      const id = await uploadVideo({ file: await media(item, item.media.video!), title: s!.youtube_short_title, description: shortDescription(s!.youtube_short_description, next), tags: item.package.tags ?? [], publishAt: p.slot });
      if (next) rememberFunnel(id, next.id);
      await addToPlaylists(item, id);
      return { id, url: `https://youtube.com/shorts/${id}`, scheduled: Date.parse(p.slot) > Date.now() + 5 * 60_000 };
    }
    case "instagram:reel": {
      const url = item.release_tag && process.env.GITHUB_REPOSITORY ? releaseAssetUrl(item.release_tag, basename(item.media.video!)) : undefined;
      return { ...(await instagramReel(await media(item, item.media.video!), s!.instagram_caption, url)), scheduled: false };
    }
    case "instagram:carousel": return { ...(await instagramCarousel(item.image_urls!, s!.instagram_caption)), scheduled: false };
    case "tiktok:short": {
      const file = await media(item, item.media.video!);
      return { ...(postForMeEnabled() ? await tiktokViaPostForMe(file, s!.tiktok_caption) : await tiktokPost(file, s!.tiktok_caption)), scheduled: false };
    }
    case "facebook:reel": {
      const file = await media(item, item.media.video!);
      // the Reels API takes 3–90 s; longer Shorts go up as a regular Page video
      if ((item.media.duration ?? 0) > 90) {
        const url = item.release_tag && process.env.GITHUB_REPOSITORY ? releaseAssetUrl(item.release_tag, basename(item.media.video!)) : undefined;
        return { ...(await facebookVideo(file, s!.facebook_caption, url)), scheduled: false };
      }
      return { ...(await facebookReel(file, s!.facebook_caption)), scheduled: false };
    }
    case "tiktok:carousel": return { ...(await tiktokPhotosViaPostForMe(item.image_urls!, s!.tiktok_caption, item.package.title ?? "")), scheduled: false };
    case "threads:carousel": return { ...(await threadsCarousel(item.image_urls!, threadsText(s!.threads_caption || s!.instagram_caption))), scheduled: false };
    case "facebook:post": {
      const imgs = await slideFiles(item);
      return { ...(await facebookAlbumPost(imgs, s!.facebook_caption || `${item.package.title}\n\n${disclaimer}`)), scheduled: false };
    }
  }
  throw new Error(`no publisher for ${p.platform}:${p.format}`);
}

async function attempt(item: ContentItem, p: PostTarget) {
  if (isFlat(item)) return attemptFlat(item, p);
  p.attempts++;
  try {
    const r = await publishOne(item, p);
    p.status = r.scheduled ? "scheduled" : "published";
    p.remote_id = r.id; p.url = r.url ?? undefined; p.error = undefined;
    p.published_at = r.scheduled ? p.slot : new Date().toISOString();
    log.info(`✓ ${item.id} → ${p.platform}/${p.format} ${p.status} ${p.url ?? ""}`);
    await notify(`${p.status === "scheduled" ? "🗓️ Scheduled" : "✅ Posted"} · <b>${p.platform} ${p.format}</b>\n${(item.package.title ?? item.plan.working_title).replace(/[<>&]/g, "")}${p.url ? `\n${p.url}` : ""}${p.status === "scheduled" ? `\nGoes live ${new Date(p.slot).toLocaleString("en-US", { timeZone: config.audience.timezone, dateStyle: "medium", timeStyle: "short" })}` : ""}`, { silent: true });
  } catch (e) {
    p.error = (e as Error).message.slice(0, 800);
    log.error(`✗ ${item.id} → ${p.platform}/${p.format}: ${p.error}`);
    if (p.attempts >= MAX_ATTEMPTS) {
      p.status = "failed";
      await reportFailure(`Publish failed: ${p.platform} ${p.format} — ${item.package.title ?? item.id}`, `Item \`${item.date}/${item.id}\`\n\n\`\`\`\n${p.error}\n\`\`\``);
    }
  }
  logPost(item, p);
  saveItem(item);
}

/** flat-space: sendFlat does every check, the claim and the saving. Its items are never saved from here. */
async function attemptFlat(item: ContentItem, p: PostTarget, items?: ContentItem[]) {
  if (await sendFlat(item, p, items)) logPost(item, p);
}

/** Every cycle: pulls and interrupted posts first, then every flat-space post that's due. Never throws. */
async function publishFlat() {
  // before the queue is read, so nothing in it can stop a pull
  await privatePulled().catch(e => log.error(`flat-space pulls: ${(e as Error).message}`));
  try {
    const bad: string[] = [], items = recentItems(bad);
    for (const f of bad) {
      const file = join(DATA, "queue", f);
      await alertOwner(`file:${f}:${existsSync(file) ? sha256(readFileSync(file)).slice(0, 12) : ""}`, `data/queue/${f} can't be read or used, so nothing in it can post. Please fix it.`);
    }
    const flat = items.filter(isFlat).sort((a, b) => String(a.posts?.[0]?.slot).localeCompare(String(b.posts?.[0]?.slot)));
    await tidyFlat(flat, (item, post) => logPost(item, post, post.published_at));
    for (const item of flat) {
      if (item.status !== "ready" || isPaused(item)) continue;
      for (const p of item.posts) {
        try { await attemptFlat(item, p, items); } catch (e) { log.error(`flat-space ${refOf(item)} ${p.platform}: ${(e as Error).message}`); }
      }
    }
  } catch (e) {
    log.error(`flat-space: ${(e as Error).message}`);
    await alertOwner("stopped", `the flat-space publisher stopped with an error: ${(e as Error).message.slice(0, 300)}`, 12 * 3600_000).catch(() => undefined);
  }
}

/** Called after all production jobs: move media to storage, open reviews, pre-schedule YouTube. */
export async function finalizeDay(date: string) {
  const dayOut = join(OUT, date);
  const ids = existsSync(dayOut) ? readdirSync(dayOut).filter(d => existsSync(join(dayOut, d, "item.json"))) : [];
  if (!ids.length) { log.warn(`no produced items found in ${dayOut}`); return; }
  const tag = `content-${date}`;
  const covered = readJson<CoveredTopic[]>(coveredPath, []);

  for (const id of ids) {
    const item = readJson<ContentItem>(join(dayOut, id, "item.json"));
    // this pipeline can't make flat-space items, or overwrite one (checked before any upload replaces its files)
    const flatFile = (x: string) => { // one that can't be read might be flat-space, so it counts
      if (!existsSync(itemPath(date, x))) return hasRecords({ date, id: x });
      const there = parseObject(readFileSync(itemPath(date, x), "utf8"));
      return !there || isFlat(there) || hasRecords({ date, id: x });
    };
    if (isFlat(item) || [id, item.id].some(flatFile)) {
      log.error(`${date}/${id} skipped: flat-space items don't come from this pipeline`);
      await notify(`🚨 <b>Flat space</b>\nDaily production tried to make or overwrite <code>${date}/${id}</code>. Nothing was changed.`);
      continue;
    }
    const finalDir = join(dayOut, id, "final");
    // release assets are shared by the whole day: give slides item-unique names so one carousel can't overwrite another's
    if (item.media.slides) item.media.slides = item.media.slides.map(s => {
      const name = basename(s);
      if (name.startsWith(`${id}-`)) return join(finalDir, name);
      if (existsSync(join(finalDir, name))) renameSync(join(finalDir, name), join(finalDir, `${id}-${name}`));
      return join(finalDir, `${id}-${name}`);
    });
    // an item that failed before rendering (e.g. a long video dropped at the fact-check) has no final/ folder
    const files = existsSync(finalDir) ? readdirSync(finalDir).map(f => join(finalDir, f)) : [];
    await uploadToRelease(tag, files);
    item.release_tag = tag;
    item.archive_url = await archiveItem(date, id, join(dayOut, id));
    if (item.media.video) item.media.video = basename(item.media.video);
    if (item.media.thumbnail) item.media.thumbnail = basename(item.media.thumbnail);
    if (item.media.slides) {
      item.image_urls = await publishImages(item.media.slides, `${date}/${item.id}`);
      item.media.slides = item.media.slides.map(f => basename(f));
    }
    // Test runs: everything waits for a human, nothing is scheduled.
    if (process.env.TEST_RUN === "1") {
      item.status = "held";
      item.hold_reason = [item.hold_reason, "test run: review before publishing"].filter(Boolean).join("; ");
    }

    if (item.status === "held" && config.review.mode === "auto" && process.env.TEST_RUN !== "1") {
      // fully automated: the Editor-in-Chief makes the final call; the owner just gets an FYI (with a veto button)
      for (const p of item.posts) p.status = "held";
      const d = await editorDecision(item);
      applyDecision(item, d);
      await notifyDecision(item, d);
    } else if (item.status === "held") {
      for (const p of item.posts) p.status = "held";
      item.review_issue = await openReviewIssue(item);
      if (item.review_issue) {
        const local = (n?: string) => (n ? join(finalDir, basename(n)) : undefined);
        await notifyReview(item, item.review_issue,
          { video: local(item.media.video), slides: item.media.slides?.map(s => join(finalDir, basename(s))), thumbnail: local(item.media.thumbnail) },
          process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/tag/${tag}` : undefined);
      }
    }
    saveItem(item);
    recordQuality(item);
    if (item.pronunciations) saveLearned(item.pronunciations);
    covered.push({ date, kind: item.kind, topic: item.plan.topic, angle: item.plan.angle, title: item.package.title });
    // merge ElevenLabs spend from the parallel production jobs into the shared monthly counter
    const credits = Number(item.qa?.elevenCredits ?? 0);
    if (credits && process.env.GITHUB_ACTIONS) addElevenUsage(item.kind, credits, false);
  }
  writeJson(coveredPath, covered.slice(-400));
  // learn from today's QA findings so tomorrow's first drafts avoid them
  await updateCraftNotes();

  // daily summary for the owner
  const all = loadItems([date], []); // damaged files are skipped here, and the publisher reports them
  const line = (i: ContentItem) => `${i.status === "ready" ? "🟢" : i.status === "held" ? "🟡" : "🔴"} ${i.kind} · ${String(i.package.title ?? i.plan.working_title ?? i.id).replace(/[<>&]/g, "").slice(0, 80)}`; // a damaged item may have no title
  await notify([
    `📦 <b>Daily production ${date}</b>`,
    `${all.filter(i => i.status === "ready").length} ready · ${all.filter(i => i.status === "held").length} held for review · ${all.filter(i => i.status === "failed").length} failed`,
    "", ...all.map(line),
    "", config.review.mode === "auto" ? `Posting follows the schedule (${config.audience.timezone}). 🟡 = dropped by the Editor-in-Chief.` : `Posting starts ${config.schedule.short?.[0] ?? ""} (${config.audience.timezone}). Held items need your ✅ above.`,
  ].join("\n"));

  // Slots that already passed (late production) or collide are moved to the next spaced-out time.
  spaceOut();

  // YouTube supports native scheduling: upload now, it goes public exactly at the slot.
  for (const item of loadItems([date], [])) {
    if (item.status !== "ready" || isFlat(item) || isPaused(item)) continue;
    for (const p of item.posts) if (p.platform === "youtube" && p.status === "pending") await attempt(item, p);
  }
}

/**
 * Manual override: publish one item right now on the given platforms, even if it's held for review
 * (a human asked for it). Used by the Publisher workflow's `item` input.
 */
export async function publishNow(ref: string, platforms: string[]) {
  const [date, id] = ref.split("/");
  const items = loadItems([date], []);
  const item = items.find(i => i.id === id) ?? items.find(i => !isFlat(i) && i.id.startsWith(`${id}-`)); // flat-space needs its full id
  if (!item) throw new Error(`item ${ref} not found in data/queue/${date}`);
  if (isFlat(item)) return publishFlatNow(item, platforms);
  if (isPaused(item)) throw new Error(`${ref} not published: ${config.paused?.reason}`);
  const targets = item.posts.filter(p => !platforms.length || platforms.includes(p.platform));
  // one post per platform: the first slot for that platform
  const seen = new Set<string>();
  for (const p of targets) {
    if (seen.has(p.platform) || ["published", "sending", "unclear"].includes(p.status)) continue;
    seen.add(p.platform);
    if (p.platform === "youtube" && p.status === "scheduled" && p.remote_id) {
      // already uploaded and waiting for its slot: go public now instead of uploading a second copy
      await makePublicNow(p.remote_id);
      p.status = "published"; p.slot = p.published_at = new Date().toISOString();
      log.info(`✓ ${item.id} → youtube scheduled video made public now ${p.url ?? ""}`);
      saveItem(item);
      continue;
    }
    p.slot = new Date().toISOString(); p.attempts = 0;
    await attempt(item, p);
  }
  log.info(`publish-now ${item.id}: ${targets.filter(p => seen.has(p.platform)).map(p => `${p.platform} ${p.status}${p.url ? ` ${p.url}` : ""}`).join(" | ")}`);
}

/** publish-now for flat-space: the same checks and times as the publisher. It can't post early, release a hold or move a slot. */
async function publishFlatNow(item: ContentItem, platforms: string[]) {
  const problems = releaseProblems(item);
  if (problems.length || isPaused(item)) throw new Error(`${refOf(item)} not published, it's paused or blocked: ${problems.join("; ") || config.paused?.reason}`);
  const targets = item.posts.filter(p => !platforms.length || platforms.includes(p.platform));
  for (const p of targets) await attemptFlat(item, p);
  log.info(`publish-now ${item.id}: ${targets.map(p => `${p.platform} ${p.status} (slot ${p.slot})`).join(" | ")}`);
}

const gapMs = (kind: ContentItem["kind"]) => (config.spacing?.[kind] ?? 0) * 3600_000 - 60_000; // 1 min tolerance
/** When each platform last got (or is scheduled to get) a piece of each kind. */
function lastPosted(items: ContentItem[]) {
  const last = new Map<string, number>();
  for (const i of items) for (const p of i.posts) {
    if (!["published", "scheduled", "sending", "unclear"].includes(p.status)) continue; // the last two may be out (flat-space)
    const t = Date.parse(p.status === "published" ? p.published_at ?? p.slot : p.slot);
    const k = `${p.platform}:${i.kind}`;
    if (!Number.isFinite(t)) continue; // a damaged time can't switch the spacing off
    if (!last.has(k) || t > last.get(k)!) last.set(k, t);
  }
  return last;
}

/**
 * Give every pending piece a slot that is (a) not in the past and (b) at least `spacing[kind]` hours after the
 * previous piece of that kind on each of its platforms. A piece keeps one shared slot across its platforms.
 */
export function spaceOut() {
  const today = localDate(config.audience.timezone);
  const items = loadItems([-3, -2, -1, 0, 1, 2].map(d => addDays(today, d)), []);
  const last = lastPosted(items);
  const earliest = Date.now() + 10 * 60_000;
  // flat-space items have their own spacing (makeRoom), because their slot is fixed once YouTube is scheduled
  const pending = items.filter(i => i.status === "ready" && !isFlat(i) && !isPaused(i) && i.posts.some(p => p.status === "pending"))
    .sort((a, b) => Math.min(...a.posts.map(p => Date.parse(p.slot))) - Math.min(...b.posts.map(p => Date.parse(p.slot))));
  for (const item of pending) {
    const posts = item.posts.filter(p => p.status === "pending");
    const want = Math.min(...posts.map(p => Date.parse(p.slot)));
    const t = Math.max(want, earliest, ...posts.map(p => (last.get(`${p.platform}:${item.kind}`) ?? 0) + gapMs(item.kind)));
    if (t !== want) log.info(`spacing: ${item.id} moved to ${new Date(t).toISOString()}`);
    for (const p of posts) { p.slot = new Date(t).toISOString(); last.set(`${p.platform}:${item.kind}`, t); }
    saveItem(item);
  }
}

/** Runs every minute (publisher loop): publish every pending post whose slot has arrived. */
export async function publishDue() {
  await publishFlat();
  const today = localDate(config.audience.timezone);
  // a few days back so late human approvals still get published
  const items = loadItems([-3, -2, -1, 0, 1].map(d => addDays(today, d)), []); // publishFlat has reported the damaged ones
  const now = Date.now();
  const last = lastPosted(items);
  let n = 0, deferred = false;
  for (const item of items.sort((a, b) => Math.min(...a.posts.map(p => Date.parse(p.slot))) - Math.min(...b.posts.map(p => Date.parse(p.slot))))) {
    if (item.status !== "ready" || isFlat(item) || isPaused(item)) continue;
    for (const p of item.posts) {
      if (p.status !== "pending" || Date.parse(p.slot) > now + 3 * 60_000) continue;
      if (p.attempts >= MAX_ATTEMPTS) continue;
      // backlog / catch-up guard: never two pieces of a kind on a platform closer than the spacing
      const prev = last.get(`${p.platform}:${item.kind}`);
      if (prev && now - prev < gapMs(item.kind)) { deferred = true; continue; }
      await attempt(item, p);
      if ((p.status as PostTarget["status"]) === "published") last.set(`${p.platform}:${item.kind}`, now);
      n++;
    }
  }
  if (deferred) spaceOut(); // re-plan anything held back so its new time is explicit
  log.info(`publisher: ${n} post(s) processed`);
}
