/**
 * The only code that posts, holds or pulls flat-space items. The rules for what may post are in release.ts.
 *
 * 1. Never post twice. A post is claimed on main ("sending") before the first call that could create anything. If the
 *    claim isn't on main, nothing is sent and the post stays pending. After the claim a possible send is never repeated. A lost reply or
 *    missing id makes the post "unclear". A run that finds a post already "sending" marks it unclear too.
 * 2. Send exactly what was approved: the text from buildPost, and the bytes whose hash was just checked.
 * 3. One time for every platform. YouTube is uploaded early and scheduled. Spacing may move the item only before
 *    anything is sent. A post more than 6 hours late is never sent.
 * 4. A pull is for good. It makes the YouTube video private and holds every post that hasn't gone out. It works from the
 *    saved records, so a missing or damaged queue file can't stop it.
 * 5. If Instagram's AI label is known to be missing, no other platform can be claimed.
 *
 * State goes straight to main (pushMain.ts) as one record per post (lib/flat.ts). Tested in scripts/flat-release-selftest.ts.
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { config, DATA, env, ROOT } from "../lib/config.js";
import { isFlat, isPulled, itemFile, parseObject, PLATFORMS, pullFile, readRecord, recordFile, refOf, releaseFormat, savedRefs, validRef, type PostRecord } from "../lib/flat.js";
import { listDirs, writeJson, writeText } from "../lib/fsx.js";
import { http, sleep } from "../lib/http.js";
import { loadItems, type ContentItem, type PostTarget } from "../lib/items.js";
import { log } from "../lib/log.js";
import { formatApproved, isPaused, pauseDamaged } from "../lib/pause.js";
import { addDays, localDate } from "../lib/time.js";
import { probeDuration } from "../media/exec.js";
import { notify } from "../notify/telegram.js";
import { facebookReelOnce, instagramAiLabel, instagramReelOnce } from "./meta.js";
import { addToPlaylists } from "./playlists.js";
import { postForMeEnabled, recoverTikTok, tiktokAccount, tiktokOnce, tiktokUpload } from "./postforme.js";
import { pushToMain, type Change, type Read } from "./pushMain.js";
import { buildPost, coverProblems, lengthProblems, postKey, releaseProblems, sha256, slotProblems, stableJson } from "./release.js";
import { coverUrl, mediaFile, releaseAssetUrl } from "./storage.js";
import { makePrivate, setThumbnail, uploadOnce, videoStatus, youtubeToken } from "./youtube.js";

const MIN = 60_000;
const MAX_LATE = 6 * 60 * MIN;
/** replaced in the tests */
export const flatDeps = { push: pushToMain, duration: probeDuration, notify, now: () => Date.now() };

/**
 * Items from the last 30 days on: flat-space ones can be scheduled days ahead, and pulled long after they post. Files
 * that can't be used are skipped, and added to `bad`.
 */
export const recentItems = (bad: string[] = []) => {
  const from = addDays(localDate(config.audience.timezone), -30);
  return loadItems(listDirs(join(DATA, "queue")).filter(d => d >= from), bad);
};

/** It went out, is booked, or may have gone out. */
const OUT: string[] = ["sending", "unclear", "scheduled", "published"];
const started = (i: ContentItem) => i.posts.some(p => OUT.includes(p.status));
const iso = (t = flatDeps.now()) => new Date(t).toISOString();
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const esc = (t: string) => String(t).replace(/[<>&]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]!));

// ---------- owner alerts ----------

const SEEN = join(DATA, "ops", "flat-alerts.json");
const seen = (): Record<string, string> => parseObject(readLocal("data/ops/flat-alerts.json")) ?? {}; // damaged = start again
const within = (key: string, ms: number) => { const t = seen()[key]; return !!t && flatDeps.now() - Date.parse(t) < ms; };
function mark(key: string) {
  const s = { ...seen(), [key]: iso() };
  for (const [k, t] of Object.entries(s)) if (!(flatDeps.now() - Date.parse(t) < 60 * 24 * 60 * MIN)) delete s[k];
  try { writeJson(SEEN, s); } catch (e) { log.error(`alerts file: ${(e as Error).message}`); } // must never stop a pull
}

/** Tell the owner once, or again after `again` ms. It only counts as told when Telegram accepted the message. */
export async function alertOwner(key: string, text: string, again = Infinity, icon = "🚨") {
  if (within(key, again)) return;
  log.error(text);
  if (await flatDeps.notify(`${icon} <b>Flat space</b>\n${esc(text)}`)) mark(key);
}

// ---------- saving to main ----------

/** Change the item's JSON as it is on main. */
function editItem(read: Read, item: { date: string; id: string }, edit: (i: ContentItem) => void): Record<string, string> {
  const text = read(itemFile(item));
  if (text === undefined) throw new Error(`${itemFile(item)} isn't on main`);
  const it = JSON.parse(text) as ContentItem;
  edit(it);
  return { [itemFile(item)]: json(it) };
}
/** The same after something happened: the record still has to be saved, even if the item's JSON can't be changed. */
function tryEdit(read: Read, item: { date: string; id: string }, edit: (i: ContentItem) => void): Record<string, string> {
  try { return editItem(read, item, edit); } catch (e) { log.warn(`${refOf(item)}: ${(e as Error).message}`); return {}; }
}
function readLocal(path: string): string | undefined {
  return existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), "utf8") : undefined;
}

/**
 * Save something that already happened. If main can't be reached, leave it in the working folder for commit-data.sh.
 * Only for a change no other run can also be making, because that copy wins when it's merged. True = it's on main.
 */
async function save(message: string, change: Change): Promise<boolean> {
  try { await flatDeps.push(message, change); return true; }
  catch (e) {
    log.error(`${message}: ${(e as Error).message}`);
    try { for (const [path, text] of Object.entries(change(readLocal))) writeText(join(ROOT, path), text); }
    catch (e2) { log.error(`${message}: ${(e2 as Error).message}`); }
    await alertOwner("save", `results can't be saved to main right now (first: ${message}). The run will try again when it commits its data.`, 12 * 60 * MIN);
    return false;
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
    if (read(pullFile(item)) !== undefined) throw new Error("the item was pulled"); // first, even if our claim is already there
    const old = read(file);
    if (old !== undefined) {
      if (parseObject(old)?.claim === claim) return {}; // our push worked, but we didn't get the reply
      throw new Error("another run has already claimed this post");
    }
    const ig = parseObject(read(recordFile(item, "instagram")));
    if (ig?.label === "missing") throw new Error("Instagram doesn't show the AI label");
    if (ig?.status === "published" && !ig.label && item.posts.find(x => x.platform === "instagram")?.status !== "published") throw new Error("another run posted to Instagram, and this one hasn't checked its label yet");
    const live = JSON.parse(read("config/channel.json") ?? "{}");
    if (stableJson([live.paused, live.flatSpace, live.heroDiorama]) !== stableJson([config.paused, config.flatSpace, config.heroDiorama])) throw new Error("the pause or approval settings are different on main");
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
  const old = parseObject(read(recordFile(item, p.platform))) ?? {};
  if (old.claim && old.claim !== claim) return {};
  if (old.status === "published" && status === "unclear") return {};
  const result = { status, remote_id, url, error, published_at };
  return {
    ...tryEdit(read, item, it => { Object.assign(it.posts.find(x => x.platform === p.platform)!, result, { attempts: 1 }); }),
    [recordFile(item, p.platform)]: json({ at: iso(), ...old, claim, slot, ...result }),
  };
});

/** A stopped worker may have posted. Look up the original claim without creating a new one. */
async function reconcileTikTok(item: ContentItem, p: PostTarget) {
  const record = readRecord(item, "tiktok");
  if (record?.status !== "unclear" || !record.claim || record.claim === "none" || !record.at ||
      !(flatDeps.now() - Date.parse(record.at) < 24 * 60 * MIN) || !postForMeEnabled()) return false;
  const key = "tiktok-check:" + record.claim;
  if (within(key, 10 * MIN)) return false;
  mark(key);
  const body = buildPost(item, p).body.tiktok;
  if (!body) return false;
  const found = await recoverTikTok(await tiktokAccount(), record.claim, body.caption);
  if (!found) return false;
  const result = { status: "published" as const, remote_id: found.id, url: found.url,
    published_at: Number.isFinite(Date.parse(found.created)) ? found.created : record.at, error: undefined };
  await flatDeps.push(`bot - matched TikTok result ${refOf(item)}`, read => {
    const file = recordFile(item, "tiktok");
    const live = parseObject(read(file));
    if (live?.claim !== record.claim || live?.status !== "unclear") throw new Error("TikTok claim changed");
    return {
      ...tryEdit(read, item, it => Object.assign(it.posts.find(x => x.platform === "tiktok")!, result)),
      [file]: json({ ...live, ...result }),
    };
  });
  Object.assign(p, result);
  return true;
}

/** A run stopped after its claim. The post may be out, so never send it again. */
async function markUnclear(item: ContentItem, p: PostTarget) {
  p.status = "unclear";
  p.error ??= "a run stopped after claiming this post, so it may or may not be out";
  // No local copy if this fails: commit-data.sh could put it over the result (and the id) of a run that was still
  // sending. Nothing is lost, because the next cycle finds "sending" again.
  await flatDeps.push(`bot - flat-space unclear ${refOf(item)} ${p.platform}`, read => {
    const text = read(recordFile(item, p.platform)), old = parseObject(text) ?? {};
    if (text !== undefined && old.status !== "sending") return {}; // the run that claimed it has saved its result
    const result = { status: p.status, error: p.error };
    return {
      ...tryEdit(read, item, it => { Object.assign(it.posts.find(x => x.platform === p.platform)!, result); }),
      [recordFile(item, p.platform)]: json({ claim: "none", at: iso(), slot: p.slot, ...old, ...result }),
    };
  }).catch(e => log.error(`unclear ${refOf(item)} ${p.platform}: ${(e as Error).message}`));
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
  if (files.cover) problems.push(...coverProblems(item, files.cover));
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
async function prepare(item: ContentItem, p: PostTarget, files: Files, claim: string): Promise<(sent: Sent) => Promise<void>> {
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
    const account = await tiktokAccount(), url = await tiktokUpload(files.video); // before the claim: it creates no post
    return async sent => { Object.assign(sent, await tiktokOnce(account, url, tiktok, claim)); };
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
    if (slotProblems(item).length) throw new Error(slotProblems(item).join("; "));
    const files = await approvedFiles(item);
    send = await prepare(item, p, files, claim);
    if (p.platform !== "instagram") await checkLabel(item);
    if ((p.status as PostTarget["status"]) !== "pending") return false; // the label is missing, so this was just stopped
    p.status = "sending";
    await claimPost(item, p, claim);
  } catch (e) {
    p.status = "pending"; // nothing was sent
    mark(`wait:${key}`);
    const why = (e as Error).message.slice(0, 600);
    // One alert for each cause, whichever of the item's platforms hits it first. Words with a digit and long words
    // (commit, request and folder ids) change every time, so they don't count. At most 6 different causes in 12 hours,
    // in case something else keeps changing.
    const group = `blocked:${refOf(item)}:`, cause = `${group}${sha256(why.replace(/\S*\d\S*|\S{25,}/g, "#")).slice(0, 12)}`;
    const told = Object.keys(seen()).filter(k => k.startsWith(group) && within(k, 12 * 60 * MIN));
    if (told.length < 6) await alertOwner(cause, `${refOf(item)} is waiting, first on ${p.platform} (nothing was posted there; the publisher keeps trying): ${why}`, 12 * 60 * MIN);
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
  if (p.platform === "instagram") await checkLabel(item); // before anything else that could fail
  if ((p.status as PostTarget["status"]) === "unclear") await alertUnclear(item, p);
  else {
    log.info(`✓ ${refOf(item)} → ${postKey(p)} ${p.status} ${p.url ?? ""}`);
    const when = new Date(p.slot).toLocaleString("en-US", { timeZone: config.audience.timezone, dateStyle: "medium", timeStyle: "short" });
    await flatDeps.notify(`${sent.scheduled ? "🗓️ Scheduled" : "✅ Posted"} · <b>${p.platform} ${p.format}</b>\n${esc(item.plan.working_title)}${p.url ? `\n${p.url}` : ""}${sent.scheduled ? `\nGoes live ${when}` : ""}`,
      { silent: true, buttons: [[{ text: "🛑 Pull it", callback_data: `pull:${refOf(item)}` }]] });
    if (p.platform === "youtube") await addToPlaylists(item, p.remote_id!, true).catch(e => log.warn(`playlists: ${(e as Error).message}`));
  }
  return true;
}

// ---------- Instagram's AI label ----------

/** Save the label result with everything else we know about the post, because main may still say "sending". */
const saveLabel = (item: ContentItem, ig: PostTarget, label: PostTarget["label"]) => {
  ig.label = label;
  const { status, slot, remote_id, url, published_at } = ig, result = { status, remote_id, url, published_at, label };
  return save(`bot - flat-space label ${refOf(item)}`, read => ({
    ...tryEdit(read, item, it => { Object.assign(it.posts.find(x => x.platform === "instagram")!, result); }),
    [recordFile(item, "instagram")]: json({ claim: "none", at: iso(), ...parseObject(read(recordFile(item, "instagram"))), slot, ...result }),
  }));
};

/**
 * Read Instagram's AI label back, until there's an answer. Runs right after it posts, before every other platform is
 * sent, and then in later cycles (recheckLabel), so a stopped run can't skip it. The answer is saved in its record:
 * - yes: nothing more to do.
 * - missing: saved the first time it reads false or absent, so no other platform can be claimed. It's read again for
 *   about a minute, in case Instagram is slow. Then the platforms not yet sent are held for good.
 * - unconfirmed: this API version doesn't know the field, so it can't confirm the label.
 * If it can't be read, there's no answer yet. The others can still post, because each sends its own label.
 */
async function checkLabel(item: ContentItem) {
  const ig = item.posts.find(x => x.platform === "instagram");
  if (ig?.status !== "published" || !ig.remote_id || ig.label === "yes" || ig.label === "unconfirmed") return;
  const where = `${refOf(item)} (${ig.url ?? ig.remote_id})`;
  for (let n = 0; n < 4 && (ig.label !== "missing" || item.posts.some(x => x.status === "pending")); n++) {
    if (n) await sleep(20_000);
    let labelled = false;
    try { labelled = await instagramAiLabel(ig.remote_id); }
    catch (e) {
      if (ig.label === "missing") continue; // we already know it's missing
      const why = (e as Error).message;
      if (/nonexist\w* field|unknown field/i.test(why)) {
        await saveLabel(item, ig, "unconfirmed");
        await alertOwner(`label-read:${refOf(item)}:unknown`, `${where}: this Instagram API version can't confirm the AI label, and it may have ignored the label when posting. Please check the post in Instagram now, and add the label if it's missing. The other platforms send their own labels and still post.`);
      } else await alertOwner(`label-read:${refOf(item)}`, `${where}: couldn't read Instagram's AI label yet, so please check the post in Instagram. The publisher keeps trying for 24 hours. The other platforms send their own labels and still post. ${why.slice(0, 200)}`);
      return;
    }
    if (labelled) { await saveLabel(item, ig, "yes"); return; }
    if (!ig.label) await saveLabel(item, ig, "missing");
  }
  const rest = item.posts.filter(x => x.status === "pending"), error = "Instagram doesn't show the AI label";
  for (const x of rest) { x.status = "held"; x.error = error; }
  // No local copy if this fails: "missing" already blocks every claim, and the next cycle tries again.
  if (rest.length) await flatDeps.push(`bot - flat-space stop ${refOf(item)}`, read => {
    const stop = rest.filter(x => read(recordFile(item, x.platform)) === undefined);
    if (!stop.length) return {};
    return {
      ...tryEdit(read, item, it => { for (const x of it.posts) if (stop.some(s => s.platform === x.platform)) Object.assign(x, { status: "held", error }); }),
      ...Object.fromEntries(stop.map(x => [recordFile(item, x.platform), json({ claim: "none", at: iso(), status: "held", slot: x.slot, error })])),
    };
  }).catch(e => log.error(`stop ${refOf(item)}: ${(e as Error).message}`));
  await alertOwner(`label:${refOf(item)}`, `${where}: Instagram doesn't show the AI label, so the platforms not yet sent are stopped. Please add the label in Instagram.`);
}

/** In later cycles: every minute for 15 minutes after it posts, then every 15 minutes for 24 hours. */
async function recheckLabel(item: ContentItem) {
  const ig = item.posts.find(x => x.platform === "instagram");
  if (ig && !ig.label) {
    const age = flatDeps.now() - Date.parse(ig.published_at ?? ""), key = `label-try:${refOf(item)}`;
    // a missing or unreadable time counts as too old, so this can't go on for ever
    if (!(age <= 24 * 60 * MIN) || (age > 15 * MIN && within(key, 15 * MIN))) return;
    if (age > 15 * MIN) mark(key);
  }
  await checkLabel(item);
}

// ---------- pulls ----------

type Ref = { date: string; id: string };
const pulledAt = (i: Ref) => Date.parse(parseObject(readLocal(pullFile(i)))?.at) || 0;

/**
 * Pull an item for good. Any workflow can do this, even one without posting keys: the pull goes straight to main, where
 * every claim looks for it. The publisher makes YouTube private on its next cycle. It needs nothing from the queue file.
 * False = not on main yet.
 */
export async function pullItem(item: Ref, by: "owner" | "issue" | "command" | "check"): Promise<boolean> {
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

/** Hold every post of a held or pulled item that hasn't gone out, so its JSON says so too. Safe to repeat. */
export async function holdPosts(item: ContentItem) {
  const unsent = (p: PostTarget) => ["pending", "failed", "skipped"].includes(p.status);
  if (!item.posts.some(unsent) && (!isPulled(item) || parseObject(readLocal(itemFile(item)))?.status === "held")) return;
  for (const p of item.posts) if (unsent(p)) p.status = "held";
  await save(`bot - flat-space hold ${refOf(item)}`, read => tryEdit(read, item, it => {
    it.status = "held";
    it.hold_reason ??= isPulled(item) ? "Pulled" : "Held";
    for (const p of it.posts) if (unsent(p) && read(recordFile(item, p.platform)) === undefined) p.status = "held";
  }));
}

/** Made private in this cycle. The working folder only shows it after the next git pull. */
const madePrivate = new Set<string>();
export const isPrivate = (i: Ref) => madePrivate.has(refOf(i)) || !!readRecord(i, "youtube")?.private_at;

/**
 * Make every pulled video private. Called twice each cycle. The first time, with no items, it uses only the saved
 * records, so nothing wrong with the queue can stop it. The second time, after the queue is read, it also looks in the
 * items, in case a record is damaged, and tells the owner about pulls that have no video to make private.
 */
export async function privatePulled(items?: ContentItem[], now = false) {
  if (!items) madePrivate.clear(); // a new cycle
  for (const ref of savedRefs().filter(isPulled)) {
    const name = refOf(ref);
    try {
      if (isPrivate(ref)) continue;
      const posts = (items ?? []).filter(i => refOf(i) === name).flatMap(i => i.posts).filter(p => p.platform === "youtube");
      const yt: Partial<PostTarget> = { ...(posts.find(p => p.remote_id) ?? posts[0]), ...readRecord(ref, "youtube") };
      if (yt.remote_id) await privateVideo(ref, yt, now);
      else if (items && flatDeps.now() - pulledAt(ref) < 30 * 24 * 60 * MIN) {
        if (yt.status && OUT.includes(yt.status)) await alertOwner(`noid:${name}`, `${name} is pulled, but its YouTube video has no id in our records. If it's in YouTube Studio, please make it private.${alsoOut(ref)}`);
        else await alertOwner(`pulled:${name}`, `${name} is pulled. There's no record of a YouTube upload.${alsoOut(ref)}`, Infinity, "🛑");
      }
    } catch (e) {
      await alertOwner(`tidy:${name}`, `${name} is pulled, but something went wrong, so please check YouTube Studio: ${(e as Error).message.slice(0, 300)}`, 12 * 60 * MIN);
    }
  }
}

/** Posts on the other platforms that a pull can't take back. */
function alsoOut(ref: Ref): string {
  const out = PLATFORMS.filter(x => x !== "youtube" && OUT.includes(readRecord(ref, x)?.status ?? ""));
  return out.length ? ` Already out, or may be out: ${out.join(", ")}. Please remove those by hand.` : "";
}

/** now: the owner's manual command (youtube-unschedule), which never waits for the publisher's last try. */
async function privateVideo(ref: Ref, yt: Partial<PostTarget>, now = false) {
  const name = refOf(ref), id = yt.remote_id!, age = flatDeps.now() - pulledAt(ref);
  // How often to try, so a video YouTube keeps refusing can't use up the day's quota (50 units a call, 10,000 a day):
  // - every cycle (half a minute) in the hour before its slot, and in the first 15 minutes after the pull
  // - every 5 minutes in the hour after its slot (it's public by then, and the owner has the Studio alert)
  // - otherwise every 15 minutes
  const toSlot = Date.parse(yt.slot ?? "") - flatDeps.now(); // NaN if the slot can't be read
  const wait = within(`gone:${name}`, 30 * MIN) ? 5 * MIN
    : toSlot <= 0 ? (toSlot >= -60 * MIN ? 5 * MIN : 15 * MIN)
    : toSlot <= 60 * MIN || age <= 15 * MIN ? MIN / 2 : 15 * MIN;
  if (!now && within(`try-private:${name}`, wait)) return;
  mark(`try-private:${name}`);
  let gone = false;
  try {
    // always try this first: YouTube may wrongly list nothing for a video that's still booked
    // one request a try (the schedule above is the retry), except the owner's manual command, which keeps the usual retries
    await makePrivate(id, true, !now).catch(e => { if (!/^HTTP 404 /.test((e as Error).message)) throw e; gone = true; });
    const st = await videoStatus(id); // undefined = not listed
    if (st && (st.privacyStatus !== "private" || st.publishAt)) throw new Error(`YouTube still says ${st.privacyStatus}${st.publishAt ? `, going public at ${st.publishAt}` : ""}`);
    if (st) gone = false;
  } catch (e) {
    await alertOwner(`private:${name}`, `${name} is pulled, but its YouTube video ${id} could NOT be made private. Please do it in YouTube Studio now. The publisher keeps trying. ${(e as Error).message.slice(0, 300)}`, (age < 3 * 60 * MIN ? 1 : 12) * 60 * MIN);
    return;
  }
  if (gone) {
    // not found and not listed: the owner may have deleted it, but a new upload can also look like this for a while
    if (!seen()[`gone:${name}`]) mark(`gone:${name}`);
    if (within(`gone:${name}`, 30 * MIN)) return;
  }
  madePrivate.add(name);
  const result = { status: "held" as const, private_at: iso() };
  const saved = await save(`bot - flat-space private ${name}`, read => ({
    ...tryEdit(read, ref, it => { Object.assign(it.posts.find(p => p.platform === "youtube")!, result); }),
    ...(read(pullFile(ref)) === undefined ? { [pullFile(ref)]: readLocal(pullFile(ref)) ?? json({ at: iso(), by: "check" }) } : {}),
    // a record that can't be read is replaced, or this would run again every cycle
    [recordFile(ref, "youtube")]: json({ claim: "none", at: iso(), slot: yt.slot, remote_id: id, url: yt.url, ...parseObject(read(recordFile(ref, "youtube"))), ...result }),
  }));
  await flatDeps.notify(`🛑 <b>Pulled</b>: ${esc(name)}\nIts YouTube video ${gone ? "is no longer on YouTube" : "is private"}. ${saved ? "No other post can start." : "The pull isn't on main yet, so another post could still start."}${esc(alsoOut(ref))}`);
}

/**
 * A booked video whose queue file is missing, empty or damaged. Nothing shows whether it was held (deleting the file is
 * a natural way to cancel a post), so it's pulled, unless main still has a readable copy of the item.
 */
async function pullLost(ref: Ref) {
  let lost = true;
  try {
    await flatDeps.push(`bot - flat-space check ${refOf(ref)}`, read => {
      const i = parseObject(read(itemFile(ref)));
      lost = !(i && isFlat(i) && i.id === ref.id && i.date === ref.date);
      return {};
    });
  } catch (e) { log.error(`${refOf(ref)}: ${(e as Error).message}`); } // main can't be reached: go by our own copy
  if (!lost) return;
  await pullItem(ref, "check"); // before the message, in case that fails
  await alertOwner(`stop:${refOf(ref)}`, `${refOf(ref)} is being pulled because its queue file is missing or damaged, and its YouTube video hasn't gone out yet.`);
}

/** Every publisher cycle, before anything is sent: enforce holds and pulls, settle interrupted posts, report blocked items. */
export async function tidyFlat(items: ContentItem[], onRecovered: (item: ContentItem, post: PostTarget) => void) {
  // YouTube was sent, and its slot hasn't passed (or can't be read)
  const waiting = (yt: Partial<PostTarget> | undefined) =>
    !!yt?.status && !yt.private_at && ["sending", "scheduled", "unclear"].includes(yt.status) && !(Date.parse(yt.slot ?? "") <= flatDeps.now());
  for (const item of items) {
    const name = refOf(item);
    try {
      if (!validRef(item)) { await alertOwner(`bad:${name}`, `${name} can't post: its id or date isn't valid.`); continue; }
      // the records still count if their posts were removed from the item
      const yt: Partial<PostTarget> = { ...item.posts.find(p => p.platform === "youtube"), ...readRecord(item, "youtube") };
      const booked = waiting(yt) && !!yt.remote_id;
      // Pull it if it's held after something went out. Also pull it if YouTube is booked and the owner pauses the format
      // or a check is no longer a PASS. Any other problem only blocks it: a later code change must not pull what's booked.
      const paused = !pauseDamaged() && !formatApproved(releaseFormat(item));
      const withdrawn = (["medical", "picture", "trust", "technical", "copy"] as const).some(c => item.release?.checks?.[c]?.result !== "PASS");
      const wentOut = started(item) || PLATFORMS.some(x => OUT.includes(readRecord(item, x)?.status ?? ""));
      const stop = item.status !== "ready" ? wentOut : booked && (paused || withdrawn);
      if (stop && !isPulled(item)) {
        await pullItem(item, "check"); // before the message, in case that fails
        await alertOwner(`stop:${name}`, `${name} is being pulled because ${item.status !== "ready" ? "it's held" : paused ? `${releaseFormat(item)} is paused` : "a check is no longer a PASS"}.`);
      }
      for (const p of item.posts) {
        if (p.status === "sending") await markUnclear(item, p);
        else if (p.status === "unclear") {
          if (p.platform === "tiktok" && await reconcileTikTok(item, p).catch(() => false)) {
            onRecovered(item, p);
            continue;
          }
          await alertUnclear(item, p);
        }
      }
      await recheckLabel(item);
      if (!isPulled(item) && (!item.posts.length || !["ready", "held", "failed"].includes(item.status))) await alertOwner(`bad:${name}`, `${name} can't post: its posts or status are missing or damaged.${booked ? " Its YouTube video is still booked, so pull it if that's wrong." : ""}`);
      if (item.status !== "ready" || isPulled(item)) { await holdPosts(item); continue; }
      const problems = releaseProblems(item);
      if (problems.length && (booked || !item.posts.length || item.posts.some(p => p.status === "pending")) && formatApproved(releaseFormat(item))) {
        await alertOwner(`check:${name}:${sha256(problems.join()).slice(0, 12)}`, `${name} can't post${booked ? " anywhere else. Its YouTube video is still booked, so pull it if that's wrong" : ""}: ${problems.join("; ").slice(0, 1500)}`);
      }
    } catch (e) {
      await alertOwner(`tidy:${name}`, `${name}: ${(e as Error).message.slice(0, 500)}`, 12 * 60 * MIN);
    }
  }
  for (const ref of savedRefs()) {
    try {
      if (!isPulled(ref) && waiting(readRecord(ref, "youtube")) && !items.some(i => refOf(i) === refOf(ref))) await pullLost(ref);
    } catch (e) {
      await alertOwner(`tidy:${refOf(ref)}`, `${refOf(ref)}: ${(e as Error).message.slice(0, 500)}`, 12 * 60 * MIN);
    }
  }
  await privatePulled(items);
}
