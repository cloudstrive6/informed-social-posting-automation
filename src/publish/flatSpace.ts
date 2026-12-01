/**
 * The only code that posts, holds or pulls flat-space items. The rules for what may post are in release.ts.
 *
 * 1. Never post twice. A post is claimed on main ("sending") before the first call that could create anything. If the
 *    claim isn't on main, nothing is sent and the post stays pending. After the claim there are no retries: any error or
 *    missing id makes the post "unclear". A run that finds a post already "sending" marks it unclear too.
 * 2. Send exactly what was approved: the text from buildPost, and the bytes whose hash was just checked.
 * 3. One time for every platform. YouTube is uploaded early and scheduled. Spacing may move the item only before
 *    anything is sent. A post more than 6 hours late is never sent.
 * 4. A pull is for good. It makes the YouTube video private and holds every post that hasn't gone out.
 *
 * State goes straight to main (pushMain.ts) as one record per post (lib/flat.ts). Tested in scripts/flat-release-selftest.ts.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { config, DATA, env, ROOT } from "../lib/config.js";
import { FLAT_SPACE, isFlat, isPulled, itemFile, pullFile, recordFile, refOf, validRef, type PostRecord } from "../lib/flat.js";
import { listDirs, readJson, writeJson, writeText } from "../lib/fsx.js";
import { http } from "../lib/http.js";
import { loadItems, type ContentItem, type PostTarget } from "../lib/items.js";
import { log } from "../lib/log.js";
import { formatApproved, isPaused, pauseDamaged } from "../lib/pause.js";
import { addDays, localDate } from "../lib/time.js";
import { probeDuration } from "../media/exec.js";
import { notify } from "../notify/telegram.js";
import { facebookReelOnce, instagramAiLabel, instagramReelOnce } from "./meta.js";
import { addToPlaylists } from "./playlists.js";
import { postForMeEnabled, tiktokAccount, tiktokOnce } from "./postforme.js";
import { pushToMain, type Change, type Read } from "./pushMain.js";
import { buildPost, lengthProblems, postKey, releaseProblems, sha256, slotProblems, stableJson } from "./release.js";
import { coverUrl, mediaFile, releaseAssetUrl } from "./storage.js";
import { makePrivate, setThumbnail, uploadOnce, videoStatus, youtubeToken } from "./youtube.js";

const MIN = 60_000;
const MAX_LATE = 6 * 60 * MIN;
/** replaced in the tests */
export const flatDeps = { push: pushToMain, duration: probeDuration, notify, now: () => Date.now() };

/** Items from the last 30 days on: flat-space ones can be scheduled days ahead, and pulled long after they post. */
export const recentItems = () => {
  const from = addDays(localDate(config.audience.timezone), -30);
  return loadItems(listDirs(join(DATA, "queue")).filter(d => d >= from));
};

/** Something went out, is booked, or may have gone out. */
const started = (i: ContentItem) => i.posts.some(p => ["sending", "unclear", "scheduled", "published"].includes(p.status));
const iso = (t = flatDeps.now()) => new Date(t).toISOString();
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const esc = (t: string) => t.replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]!));

// ---------- owner alerts ----------

const SEEN = join(DATA, "ops", "flat-alerts.json");
const seen = (): Record<string, string> => { try { return readJson(SEEN, {}); } catch { return {}; } };
const within = (key: string, ms: number) => { const t = seen()[key]; return !!t && flatDeps.now() - Date.parse(t) < ms; };
function mark(key: string) {
  const s = { ...seen(), [key]: iso() };
  for (const [k, t] of Object.entries(s)) if (!(flatDeps.now() - Date.parse(t) < 60 * 24 * 60 * MIN)) delete s[k];
  writeJson(SEEN, s);
}

/** Tell the owner once, or again after `again` ms. It only counts as told when Telegram accepted the message. */
export async function alertOwner(key: string, text: string, again = Infinity) {
  if (within(key, again)) return;
  log.error(text);
  if (await flatDeps.notify(`🚨 <b>Flat space</b>\n${esc(text)}`)) mark(key);
}

// ---------- saving to main ----------

/** Change the item's JSON as it is on main. */
function editItem(read: Read, item: ContentItem, edit: (i: ContentItem) => void): Record<string, string> {
  const text = read(itemFile(item));
  if (text === undefined) throw new Error(`${itemFile(item)} isn't on main`);
  const it = JSON.parse(text) as ContentItem;
  edit(it);
  return { [itemFile(item)]: json(it) };
}
/** The same after something happened: the record still has to be saved, even if the item's JSON can't be changed. */
function tryEdit(read: Read, item: ContentItem, edit: (i: ContentItem) => void): Record<string, string> {
  try { return editItem(read, item, edit); } catch (e) { log.warn(`${refOf(item)}: ${(e as Error).message}`); return {}; }
}
const readLocal: Read = path => (existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8") : undefined);

/** Save something that already happened. If main can't be reached, leave it in the working folder for commit-data.sh. */
async function save(message: string, change: Change) {
  try { await flatDeps.push(message, change); }
  catch (e) {
    log.error(`${message}: ${(e as Error).message}`);
    try { for (const [path, text] of Object.entries(change(readLocal))) writeText(join(ROOT, path), text); }
    catch (e2) { log.error(`${message}: ${(e2 as Error).message}`); }
    await alertOwner(`save:${message}`, `${message}: couldn't save to main. The run will try again when it commits its data.`, 60 * MIN);
  }
}

/** Refuse if main has a different version of this item. Post results may differ; the platforms and slots may not. */
function assertSame(onMain: ContentItem, item: ContentItem) {
  const part = (i: ContentItem) => stableJson({ ...i, posts: i.posts.map(p => [p.platform, p.format, p.slot]) });
  if (part(onMain) !== part(item)) throw new Error("the item is different on main");
}

/** Claim one post on main. Throws unless the claim is there and it's ours. */
async function claimPost(item: ContentItem, p: PostTarget, claim: string) {
  const file = recordFile(item, p.platform), at = iso();
  await flatDeps.push(`bot - flat-space claim ${refOf(item)} ${p.platform}`, read => {
    const old = read(file);
    if (old !== undefined) {
      if (JSON.parse(old).claim === claim) return {}; // our push worked, but we didn't get the reply
      throw new Error("another run has already claimed this post");
    }
    if (read(pullFile(item)) !== undefined) throw new Error("the item was pulled");
    const live = JSON.parse(read("config/channel.json") ?? "{}");
    if (stableJson([live.paused, live.flatSpace]) !== stableJson([config.paused, config.flatSpace])) throw new Error("the pause or approval settings are different on main");
    const files = editItem(read, item, it => {
      assertSame(it, item);
      const post = it.posts.find(x => x.platform === p.platform)!;
      if (post.status !== "pending") throw new Error(`this post is ${post.status} on main`);
      Object.assign(post, { status: "sending", attempts: 1 });
    });
    const record: PostRecord = { claim, at, status: "sending", slot: p.slot };
    return { ...files, [file]: json(record) };
  });
}

/** Save a post's result, unless another run owns the claim. */
const saveResult = (item: ContentItem, p: PostTarget, claim: string) => save(`bot - flat-space result ${refOf(item)} ${p.platform}`, read => {
  const { status, slot, remote_id, url, error, published_at } = p;
  const old = JSON.parse(read(recordFile(item, p.platform)) ?? "{}") as Partial<PostRecord>;
  if (old.claim && old.claim !== claim) return {};
  const result = { status, remote_id, url, error, published_at };
  return {
    ...tryEdit(read, item, it => { Object.assign(it.posts.find(x => x.platform === p.platform)!, result, { attempts: 1 }); }),
    [recordFile(item, p.platform)]: json({ at: iso(), ...old, claim, slot, ...result }),
  };
});

/** A run stopped after its claim. The post may be out, so never send it again. */
async function markUnclear(item: ContentItem, p: PostTarget) {
  p.status = "unclear";
  p.error ??= "a run stopped after claiming this post, so it may or may not be out";
  await save(`bot - flat-space unclear ${refOf(item)} ${p.platform}`, read => {
    const text = read(recordFile(item, p.platform));
    const old = JSON.parse(text ?? "{}") as Partial<PostRecord>;
    if (text !== undefined && old.status !== "sending") return {}; // the run that claimed it has saved its result
    const result = { status: p.status, error: p.error };
    return {
      ...tryEdit(read, item, it => { Object.assign(it.posts.find(x => x.platform === p.platform)!, result); }),
      [recordFile(item, p.platform)]: json({ claim: "none", at: iso(), slot: p.slot, ...old, ...result }),
    };
  });
  await alertUnclear(item, p);
}
const alertUnclear = (item: ContentItem, p: PostTarget) => alertOwner(`unclear:${refOf(item)}:${p.platform}`,
  `${refOf(item)} on ${p.platform}: unclear whether it's out. It won't be tried again, so please check ${p.platform}.${p.remote_id ? ` Its id there is ${p.remote_id}; if it's scheduled, it can still go public.` : ""} ${p.error ?? ""}`);

// ---------- sending one post ----------

/** The first time from `now` on (or the item's own later slot) that keeps the spacing to every other piece of its kind. */
export function spacedSlot(item: ContentItem, items: ContentItem[], now: number): number {
  const gap = (config.spacing?.[item.kind] ?? 0) * 60 * MIN - MIN; // 1 minute tolerance
  const want = Date.parse(item.posts[0].slot), mine = item.posts.map(p => p.platform);
  const taken: number[] = [];
  for (const o of items) {
    if (o.kind !== item.kind || refOf(o) === refOf(item)) continue;
    const fixed = isFlat(o) ? started(o) : true; // an unsent flat-space item can still move, so it makes room itself
    for (const p of o.posts) {
      const going = p.status === "pending" && o.status === "ready" && fixed && !isPaused(o);
      if (mine.includes(p.platform) && (going || ["sending", "unclear", "scheduled", "published"].includes(p.status))) {
        taken.push(Date.parse(p.status === "published" ? p.published_at ?? p.slot : p.slot));
      }
    }
  }
  let t = Math.max(want, now);
  for (const other of taken.sort((a, b) => a - b)) if (Math.abs(t - other) < gap) t = other + gap;
  return t === Math.max(want, now) ? want : t;
}

/** Move the whole item before anything is sent. The new time must be on main before it counts. */
async function makeRoom(item: ContentItem, items: ContentItem[]) {
  const t = spacedSlot(item, items, flatDeps.now());
  if (t === Date.parse(item.posts[0].slot)) return;
  const slot = iso(t);
  await flatDeps.push(`bot - flat-space spacing ${refOf(item)}`, read => {
    if (item.posts.some(p => read(recordFile(item, p.platform)) !== undefined)) throw new Error("something was already sent, so its slot can't move");
    return editItem(read, item, it => { assertSame(it, item); for (const p of it.posts) p.slot = slot; });
  });
  for (const p of item.posts) p.slot = slot;
  log.info(`spacing: ${refOf(item)} moved to ${slot}`);
}

interface Files { video: Buffer; cover?: Buffer }
/** Read the real files (a cached copy too) and check them. These same bytes are sent. */
async function approvedFiles(item: ContentItem): Promise<Files> {
  const paths = [item.media.video!, ...(item.media.thumbnail ? [item.media.thumbnail] : [])].map(name => mediaFile(item, name));
  const [videoPath, coverPath] = await Promise.all(paths);
  const files = { video: readFileSync(videoPath), cover: coverPath ? readFileSync(coverPath) : undefined };
  const hashes = { video: sha256(files.video), cover: files.cover && sha256(files.cover) };
  // a wrong cached download is fetched again on the next try; nothing is sent this time
  const cache = join(ROOT, ".cache", "media");
  if (hashes.video !== item.release!.video && videoPath.startsWith(cache)) rmSync(videoPath);
  if (coverPath && hashes.cover !== item.release!.cover && coverPath.startsWith(cache)) rmSync(coverPath);
  const problems = [...releaseProblems(item, hashes), ...lengthProblems(item, await flatDeps.duration(videoPath))];
  // the platforms would only refuse a bad cover after the claim
  const coverMB = item.kind === "long" ? 2 : 8; // YouTube's and Instagram's limits
  if (files.cover && (files.cover.length > coverMB * 1024 * 1024 || files.cover.readUIntBE(0, 3) !== 0xffd8ff)) problems.push(`the cover must be a JPEG of ${coverMB} MB or less`);
  if (problems.length) throw new Error(problems.join("; "));
  return files;
}

/** Does this public address serve exactly these bytes right now? */
async function assertServes(url: string, hash: string) {
  const r = await http(url, { timeoutMs: 15 * MIN, headers: { "cache-control": "no-cache" } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  if (sha256(Buffer.from(await r.arrayBuffer())) !== hash) throw new Error(`${url} doesn't serve the approved file`);
}

/** What came back. Filled in as it's known, so an error after the id still saves the id. */
interface Sent { id?: string; url?: string; scheduled?: boolean }

/** Do every check that only reads, and return the function that sends. Nothing is created until that function runs. */
async function prepare(item: ContentItem, p: PostTarget, files: Files): Promise<(sent: Sent) => Promise<void>> {
  const { body, problems } = buildPost(item, p);
  if (problems.length) throw new Error(problems.join("; "));
  const { youtube, instagram, tiktok, facebook } = body;
  if (youtube) {
    await youtubeToken();
    return async sent => {
      sent.scheduled = Date.parse(p.slot) > flatDeps.now() + 5 * MIN;
      const status = sent.scheduled ? { ...youtube.status, privacyStatus: "private", publishAt: p.slot } : youtube.status;
      sent.id = await uploadOnce(files.video, { snippet: youtube.snippet, status });
      sent.url = item.kind === "long" ? `https://youtu.be/${sent.id}` : `https://youtube.com/shorts/${sent.id}`;
      if (body.cover) await setThumbnail(sent.id, files.cover!);
    };
  }
  if (instagram) {
    env("META_PAGE_ACCESS_TOKEN", true); env("META_IG_USER_ID", true);
    const video = releaseAssetUrl(item.release_tag!, item.media.video!), cover = body.cover ? coverUrl(item) : undefined;
    await assertServes(video, item.release!.video);
    if (cover) await assertServes(cover, body.cover!);
    return async sent => { Object.assign(sent, await instagramReelOnce(instagram, video, cover)); };
  }
  if (tiktok) {
    if (!postForMeEnabled()) throw new Error("TikTok needs Post for Me, because the direct API sends no AI label");
    const account = await tiktokAccount();
    return async sent => { Object.assign(sent, await tiktokOnce(account, files.video, tiktok)); };
  }
  if (facebook) {
    env("META_PAGE_ACCESS_TOKEN", true); env("META_PAGE_ID", true);
    return sent => facebookReelOnce(files.video, facebook, id => { sent.id = id; sent.url = `https://www.facebook.com/reel/${id}`; });
  }
  throw new Error(`no flat-space publisher for ${postKey(p)}`);
}

/**
 * Send one post if it's allowed, approved and due. Returns true if it was claimed (look at p.status for the result).
 * `items` lets a run see its own changes when it works out the spacing.
 */
export async function sendFlat(item: ContentItem, p: PostTarget, items: ContentItem[] = recentItems()): Promise<boolean> {
  const key = `${refOf(item)}:${p.platform}`, now = flatDeps.now();
  if (p.status !== "pending" || isPaused(item) || releaseProblems(item).length) return false;
  const moved = slotProblems(item);
  if (moved.length) { await alertOwner(`slot:${key}`, `${refOf(item)} isn't posting on ${p.platform}: ${moved.join("; ")}`); return false; }
  // YouTube goes up early and is scheduled; the others go out at the slot
  const due = () => p.platform === "youtube" || Date.parse(p.slot) <= now + 3 * MIN;
  const late = now - Date.parse(p.slot) > MAX_LATE;
  if (late) { await alertOwner(`late:${key}`, `${refOf(item)} wasn't posted on ${p.platform}: its slot (${p.slot}) passed more than 6 hours ago.`); return false; }
  if (!due() || within(`wait:${key}`, 5 * MIN)) return false;

  const claim = randomUUID();
  let send: (sent: Sent) => Promise<void>;
  try {
    if (!started(item)) await makeRoom(item, items);
    if (!due()) return false;
    const files = await approvedFiles(item);
    send = await prepare(item, p, files);
    p.status = "sending";
    await claimPost(item, p, claim);
  } catch (e) {
    p.status = "pending"; // nothing was sent
    mark(`wait:${key}`);
    const why = (e as Error).message.slice(0, 600);
    await alertOwner(`blocked:${key}:${sha256(why).slice(0, 12)}`, `${refOf(item)} wasn't sent to ${p.platform} (nothing was posted): ${why}`, 12 * 60 * MIN);
    return false;
  }

  // from here on, nothing is ever sent again for this post
  const sent: Sent = {};
  p.attempts = 1;
  try {
    await send(sent);
    if (!sent.id) throw new Error("no id came back");
    p.status = sent.scheduled ? "scheduled" : "published";
    p.published_at = sent.scheduled ? p.slot : iso();
    p.error = undefined;
  } catch (e) {
    p.status = "unclear";
    p.error = (e as Error).message.slice(0, 800);
  }
  p.remote_id = sent.id; p.url = sent.url;
  await saveResult(item, p, claim);
  if ((p.status as PostTarget["status"]) === "unclear") await alertUnclear(item, p);
  else {
    log.info(`✓ ${refOf(item)} → ${postKey(p)} ${p.status} ${p.url ?? ""}`);
    const when = new Date(p.slot).toLocaleString("en-US", { timeZone: config.audience.timezone, dateStyle: "medium", timeStyle: "short" });
    await flatDeps.notify(`${sent.scheduled ? "🗓️ Scheduled" : "✅ Posted"} · <b>${p.platform} ${p.format}</b>\n${esc(item.plan.working_title)}${p.url ? `\n${p.url}` : ""}${sent.scheduled ? `\nGoes live ${when}` : ""}`,
      { silent: true, buttons: [[{ text: "🛑 Pull it", callback_data: `pull:${refOf(item)}` }]] });
    if (p.platform === "youtube") await addToPlaylists(item, p.remote_id!, true).catch(e => log.warn(`playlists: ${(e as Error).message}`));
  }
  if (p.platform === "instagram" && p.remote_id) await checkInstagramLabel(item, p);
  return true;
}

/** If Instagram doesn't show the AI label, stop the platforms that haven't been sent yet. */
async function checkInstagramLabel(item: ContentItem, p: PostTarget) {
  let labelled: boolean;
  try { labelled = await instagramAiLabel(p.remote_id!); }
  catch (e) {
    await alertOwner(`label-read:${refOf(item)}`, `${refOf(item)}: couldn't check Instagram's AI label, so please check it (${p.url ?? p.remote_id}). ${(e as Error).message.slice(0, 200)}`);
    return;
  }
  if (labelled) return;
  const rest = item.posts.filter(x => x.status === "pending");
  for (const x of rest) { x.status = "held"; x.error = "Instagram didn't show the AI label"; }
  await save(`bot - flat-space stop ${refOf(item)}`, read => {
    const stop = rest.filter(x => read(recordFile(item, x.platform)) === undefined);
    if (!stop.length) return {};
    return {
      ...tryEdit(read, item, it => { for (const x of it.posts) if (stop.some(s => s.platform === x.platform)) Object.assign(x, { status: "held", error: "Instagram didn't show the AI label" }); }),
      ...Object.fromEntries(stop.map(x => [recordFile(item, x.platform), json({ claim: "none", at: iso(), status: "held", slot: x.slot, error: x.error })])),
    };
  });
  await alertOwner(`label:${refOf(item)}`, `${refOf(item)}: Instagram doesn't show the AI label (${p.url ?? p.remote_id}). Stopped: ${rest.map(x => x.platform).join(", ") || "nothing left to stop"}. Please add the label in Instagram.`);
}

// ---------- pulls ----------

/**
 * Pull an item for good. Any workflow can do this, even one without posting keys: the pull goes straight to main, where
 * every claim looks for it. The publisher makes YouTube private on its next cycle. False = not on main yet.
 */
export async function pullItem(item: { date: string; id: string }, by: "owner" | "issue" | "command" | "check"): Promise<boolean> {
  if (!validRef(item)) throw new Error("not a flat-space item");
  const file = pullFile(item), text = readLocal(file) ?? json({ at: iso(), by });
  writeText(join(ROOT, file), text); // stops this run too, and is the backup if the push fails
  try {
    await flatDeps.push(`bot - flat-space pull ${refOf(item)}`, (read): Record<string, string> => (read(file) === undefined ? { [file]: text } : {}));
    return true;
  } catch (e) {
    log.error(`pull ${refOf(item)}: ${(e as Error).message}`);
    await alertOwner(`pull:${refOf(item)}`, `${refOf(item)} is pulled in this run, but the pull isn't on main yet, so it could still post. Please check YouTube Studio and pull it again.`, 10 * MIN);
    return false;
  }
}

/** Hold every post of a held or pulled item that hasn't gone out, and make its YouTube video private. Safe to repeat. */
export async function enforcePull(item: ContentItem) {
  const unsent = (p: PostTarget) => ["pending", "failed", "skipped"].includes(p.status);
  const onDisk = JSON.parse(readLocal(itemFile(item)) ?? "{}") as Partial<ContentItem>;
  if (item.posts.some(unsent) || (isPulled(item) && onDisk.status !== "held")) {
    for (const p of item.posts) if (unsent(p)) p.status = "held";
    await save(`bot - flat-space hold ${refOf(item)}`, read => editItem(read, item, it => {
      it.status = "held";
      it.hold_reason ??= "Pulled";
      for (const p of it.posts) if (unsent(p) && read(recordFile(item, p.platform)) === undefined) p.status = "held";
    }));
  }
  const yt = item.posts.find(p => p.platform === "youtube");
  if (!yt || yt.private_at || !isPulled(item)) return;
  if (!yt.remote_id) {
    if (["sending", "unclear"].includes(yt.status)) await alertOwner(`private:${refOf(item)}`, `${refOf(item)} is pulled, but its YouTube upload is unclear and has no id. If it's in YouTube Studio, please make it private.`, 60 * MIN);
    return;
  }
  // every minute at first, then every 15 minutes, so a long outage can't use up YouTube's daily quota
  const pulledAt = Date.parse(JSON.parse(readLocal(pullFile(item)) ?? "{}").at ?? "") || 0;
  if (flatDeps.now() - pulledAt > 15 * MIN && within(`try-private:${refOf(item)}`, 15 * MIN)) return;
  mark(`try-private:${refOf(item)}`);
  try {
    await makePrivate(yt.remote_id, true);
    const st = await videoStatus(yt.remote_id); // undefined = YouTube no longer has it
    if (st && (st.privacyStatus !== "private" || st.publishAt)) throw new Error(`YouTube still says ${st.privacyStatus}${st.publishAt ? `, going public at ${st.publishAt}` : ""}`);
  } catch (e) {
    await alertOwner(`private:${refOf(item)}`, `${refOf(item)} is pulled, but its YouTube video ${yt.remote_id} could NOT be made private. Please do it in YouTube Studio now. The publisher keeps trying. ${(e as Error).message.slice(0, 300)}`, 60 * MIN);
    return;
  }
  const result = { status: "held" as const, private_at: iso() };
  Object.assign(yt, result);
  await save(`bot - flat-space private ${refOf(item)}`, read => ({
    ...tryEdit(read, item, it => { Object.assign(it.posts.find(p => p.platform === "youtube")!, result); }),
    [recordFile(item, "youtube")]: json({ claim: "none", at: iso(), slot: yt.slot, remote_id: yt.remote_id, url: yt.url, ...JSON.parse(read(recordFile(item, "youtube")) ?? "{}"), ...result }),
  }));
  await flatDeps.notify(`🛑 <b>Pulled</b>: ${esc(refOf(item))}\nIts YouTube video is private, and nothing else will post.`);
}

/** Every publisher cycle, before anything is sent: settle interrupted posts, enforce pulls, report blocked items. */
export async function tidyFlat(items: ContentItem[]) {
  for (const item of items) {
    try {
      if (!validRef(item) || !item.posts.length) {
        await alertOwner(`bad:${refOf(item)}`, `${refOf(item)} can't post: its id, date or posts aren't valid.`);
        continue;
      }
      for (const p of item.posts) {
        if (p.status === "sending") await markUnclear(item, p);
        else if (p.status === "unclear") await alertUnclear(item, p); // only if the owner hasn't been told yet
      }
      const yt = item.posts.find(p => p.platform === "youtube");
      const booked = !!yt?.remote_id && ["scheduled", "unclear"].includes(yt.status) && Date.parse(yt.slot) > flatDeps.now();
      // Pull it if it's held after something went out. Also pull it if YouTube is booked and the owner pauses the format
      // or a check is no longer a PASS. Any other problem only blocks it: a later code change must not pull what's booked.
      const paused = !pauseDamaged() && !formatApproved(FLAT_SPACE);
      const withdrawn = (["medical", "picture", "trust", "technical", "copy"] as const).some(c => item.release?.checks?.[c]?.result !== "PASS");
      const stop = item.status !== "ready" ? started(item) : booked && (paused || withdrawn);
      if (stop && !isPulled(item)) {
        await alertOwner(`stop:${refOf(item)}`, `${refOf(item)} is being pulled because ${item.status !== "ready" ? "it's held" : paused ? "flat-space is paused" : "a check is no longer a PASS"}.`);
        await pullItem(item, "check");
      }
      if (item.status !== "ready" || isPulled(item)) { await enforcePull(item); continue; }
      const problems = releaseProblems(item);
      if (problems.length && (booked || item.posts.some(p => p.status === "pending")) && formatApproved(FLAT_SPACE)) {
        await alertOwner(`check:${refOf(item)}:${sha256(problems.join()).slice(0, 12)}`, `${refOf(item)} can't post${booked ? " anywhere else. Its YouTube video is still booked, so pull it if that's wrong" : ""}: ${problems.join("; ").slice(0, 1500)}`);
      }
    } catch (e) {
      await alertOwner(`tidy:${refOf(item)}`, `${refOf(item)}: ${(e as Error).message.slice(0, 500)}`, 60 * MIN);
    }
  }
}
