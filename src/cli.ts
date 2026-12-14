import { join } from "node:path";
import { runAnalytics } from "./analytics/analyze.js";
import { config, OUT, ROOT } from "./lib/config.js";
import { hasRecords, isFlat, refOf, refuseFlat, validRef } from "./lib/flat.js";
import { ContentItem } from "./lib/items.js";
import { readJson, writeJson } from "./lib/fsx.js";
import { log } from "./lib/log.js";
import { canProduce, type Kind } from "./lib/pause.js";
import { localDate } from "./lib/time.js";
import { run } from "./media/exec.js";
import { planDay, planReplacementLong, planReplacementShort } from "./plan/planDay.js";
import { produceCarousel } from "./produce/carousel.js";
import { produceLong } from "./produce/long.js";
import { produceShort } from "./produce/short.js";
import { assertContentDate, assertPieceId } from "./plan/pieceIds.js";
import { finalizeDay, publishDue, publishNow } from "./publish/publisher.js";
import { reportFailure, syncReviews } from "./review/issues.js";
import { notify, pollTelegram } from "./notify/telegram.js";
import { refreshThreadsToken } from "./publish/threads.js";
import { runRadar } from "./trends/radar.js";

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name: string) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
const date = flag("date") ?? localDate(config.audience.timezone);

async function produce(kind: string, pieceId: string) {
  const fn = { long: produceLong, short: produceShort, carousel: produceCarousel }[kind];
  if (!fn) throw new Error(`unknown kind ${kind}`);
  if (!canProduce(kind as Kind)) throw new Error(`${kind} is paused, so nothing was made: ${config.paused?.reason}`);
  let item: ContentItem;
  try {
    item = await fn(date, pieceId);
    refuseFlat(item, "making this item here"); // this pipeline can't make flat-space items
  } catch (e) {
    await reportFailure(`Production failed: ${kind} ${pieceId} (${date})`, `\`\`\`\n${(e as Error).stack?.slice(0, 3000)}\n\`\`\``);
    throw e;
  }
  writeJson(join(OUT, date, item.id, "item.json"), item);
  log.info(`produced ${item.id} (${item.status}${item.hold_reason ? `: ${item.hold_reason}` : ""})`);
}

async function doctor() {
  const check = async (name: string, f: () => Promise<unknown>) => {
    try { await f(); console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name} — ${(e as Error).message.split("\n")[0].slice(0, 160)}`); }
  };
  console.log("Tools");
  await check("ffmpeg", () => run("ffmpeg", ["-version"], { quiet: true }));
  await check("python + kokoro", () => run(process.env.PYTHON ?? "python", ["-c", "import kokoro, soundfile"], { quiet: true }));
  await check("gh CLI", () => run("gh", ["--version"], { quiet: true }));
  console.log("Secrets / environment");
  const groups: Record<string, string[]> = {
    "Claude (agents)": ["CLAUDE_CODE_OAUTH_TOKEN"],
    "ElevenLabs (voice, music, SFX)": ["ELEVENLABS_API_KEY"],
    "Backblaze B2 archive (optional)": ["B2_KEY_ID", "B2_APPLICATION_KEY"],
    "YouTube upload": ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN"],
    "YouTube research (optional)": ["YOUTUBE_API_KEY"],
    "Instagram + Facebook": ["META_PAGE_ACCESS_TOKEN", "META_PAGE_ID", "META_IG_USER_ID"],
    "TikTok": ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_REFRESH_TOKEN"],
    "Reddit (optional)": ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"],
  };
  for (const [g, keys] of Object.entries(groups)) {
    const missing = keys.filter(k => !process.env[k]);
    console.log(`  ${missing.length === 0 ? "✓" : missing.length < keys.length && g.includes("≥1") ? "✓" : "✗"} ${g}${missing.length ? ` — missing: ${missing.join(", ")}` : ""}`);
  }
}

const commands: Record<string, () => Promise<unknown>> = {
  radar: () => runRadar({ reuseToday: rest.includes("--reuse-today") }),
  plan: () => (rest.includes("--replace-long") ? planReplacementLong(date) : rest.includes("--replace-short") ? planReplacementShort(date) : planDay(date)),
  produce: async () => {
    assertPieceId(rest[1]); assertContentDate(date);
    return produce(rest[0], rest[1]);
  },
  finalize: () => finalizeDay(date),
  publish: async () => {
    // ops watchdog (every ~10 min): keeps production and posting moving, calls in the Ops Engineer for new problems
    try { const { watchdog } = await import("./ops/watchdog.js"); await watchdog(); }
    catch (e) { log.warn(`watchdog failed: ${(e as Error).message.slice(0, 300)}`); }
    await publishDue();
  },
  // playlist-sync <name>: make the curated playlist config/playlists/<name>.json exist on YouTube with exactly those videos
  "playlist-sync": async () => {
    const { syncCuratedPlaylist, syncSeriesPlaylists } = await import("./publish/playlists.js");
    if (rest[0] === "series") {
      const { loadItems } = await import("./lib/items.js");
      const added = await syncSeriesPlaylists(loadItems().sort((a, b) => a.date.localeCompare(b.date)));
      await notify(`📃 Series playlists synced: ${Object.entries(added).map(([t, n]) => `${t} +${n}`).join(", ") || "nothing missing"}`);
      return;
    }
    const id = await syncCuratedPlaylist(rest[0]);
    await notify(`📃 Playlist synced: https://www.youtube.com/playlist?list=${id}`);
  },
  // growth: weekly Growth Strategist review (growth.yml)
  growth: async () => { const { runGrowthReview } = await import("./analytics/growth.js"); await runGrowthReview(); },
  // trailer-publish: upload the rendered trailers to YouTube and set the channel trailer for non-subscribers
  "trailer-publish": async () => { const { publishTrailers } = await import("./produce/trailer.js"); await publishTrailers(); },
  // trailer <name>: render config/trailers/<name>.json as a channel trailer (trailers release + Telegram preview)
  trailer: async () => { const { produceTrailer } = await import("./produce/trailer.js"); for (const n of rest.filter(r => !r.startsWith("--"))) await produceTrailer(n); },
  // watchdog: run the ops checks now (normally part of every publish cycle, at most every 10 min)
  watchdog: async () => { const { watchdog } = await import("./ops/watchdog.js"); await watchdog(true); },
  // ops-doctor: the Ops Engineer agent works on the incident in $INCIDENT (ops.yml)
  "ops-doctor": async () => { const { opsDoctor } = await import("./ops/doctor.js"); await opsDoctor(process.env.INCIDENT ?? rest.join(" ")); },
  // publish-now <date>/<item-id> [--platforms youtube,tiktok,instagram,facebook]
  // youtube-fix-description <date>/<item-id>: strip stray social captions from a long video's description (stored + live)
  "youtube-fix-description": async () => {
    const { itemPath, saveItem } = await import("./lib/items.js");
    const { cleanDescription, updateDescription } = await import("./publish/youtube.js");
    const [d, id] = rest[0].split("/");
    const item = readJson<ContentItem>(itemPath(d, id));
    refuseFlat(item, "changing the description");
    const before = item.package.description ?? "";
    item.package.description = cleanDescription(before);
    saveItem(item);
    const yt = item.posts.find(p => p.platform === "youtube" && p.remote_id);
    if (yt?.remote_id) await updateDescription(yt.remote_id, item.package.description);
    log.info(`description cleaned (${before.length} → ${item.package.description.length} chars)${yt?.remote_id ? `, updated on YouTube ${yt.remote_id}` : ""}`);
  },
  // youtube-replace <date>/<item-id>: the item's video in the release was remade; delete the old YouTube upload and
  // publish the new one now (same title, cleaned description, thumbnail, playlists)
  "youtube-replace": async () => {
    const { itemPath, saveItem } = await import("./lib/items.js");
    const { cleanDescription, deleteVideo } = await import("./publish/youtube.js");
    const { deleteAndRepost } = await import("./publish/repost.js");
    const [d, id] = rest[0].split("/");
    await deleteAndRepost(rest[0], "youtube", {
      load: () => readJson<ContentItem>(itemPath(d, id)), save: saveItem, remove: deleteVideo,
      prepare: item => { item.package.description = cleanDescription(item.package.description ?? ""); },
      reset: () => ({ status: "pending", attempts: 0, remote_id: undefined, url: undefined, published_at: undefined, slot: new Date().toISOString() }),
      publish: () => publishNow(rest[0], ["youtube"]),
    });
  },
  // youtube-playlists <date>/<item-id> [...]: put each item's uploaded YouTube video in exactly its playlists
  // (adds where missing, removes it from our playlists it no longer belongs in, e.g. after a topic-focus change)
  "youtube-playlists": async () => {
    const { loadItems, saveItem } = await import("./lib/items.js");
    const { syncPlaylists } = await import("./publish/playlists.js");
    for (const ref of rest.flatMap(r => r.split(/\s+/)).filter(Boolean)) {
      const [d, id] = ref.split("/");
      const item = loadItems([d]).find(i => i.id === id || i.id.startsWith(`${id}-`));
      if (!item) { log.warn(`${ref}: item not found`); continue; }
      const yt = item.posts.find(p => p.platform === "youtube" && p.remote_id);
      if (!yt?.remote_id) { log.warn(`${ref}: no uploaded YouTube video`); continue; }
      await syncPlaylists(item, yt.remote_id);
      if (!isFlat(item)) saveItem(item); // keeps the pillar the curator chose
    }
  },
  // funnel [max] [--longs] [--dry]: add/upgrade verified "Full breakdown" links on uploaded Shorts (and "Watch next" on
  // long videos with --longs), most viewed first. ~51 quota units each, so capped per run (default 15).
  "funnel": async () => {
    const { refreshFunnel } = await import("./publish/funnel.js");
    const max = Number(rest.find(r => /^\d+$/.test(r)) ?? 15);
    const r = await refreshFunnel({ max, longs: rest.includes("--longs"), dry: rest.includes("--dry") });
    log.info(`funnel: ${r.updated.length} updated, ${r.skipped} already linked or no live long video`);
    if (r.updated.length && !rest.includes("--dry")) await notify(`🔗 Added verified watch-next links to ${r.updated.length} YouTube video(s):\n${r.updated.slice(0, 15).map(u => `• ${u}`).join("\n")}`);
  },
  // facebook-inspect <date>/<item-id>: print the images and caption actually on the item's Facebook post
  "facebook-inspect": async () => {
    const { itemPath } = await import("./lib/items.js");
    const { facebookPostImages } = await import("./publish/meta.js");
    const [d, id] = rest[0].split("/");
    const fb = readJson<ContentItem>(itemPath(d, id)).posts.find(p => p.platform === "facebook" && p.remote_id);
    if (!fb?.remote_id) throw new Error("no Facebook post for this item");
    const { message, images } = await facebookPostImages(fb.remote_id);
    console.log(JSON.stringify({ post: fb.remote_id, message: message.slice(0, 120), images }, null, 1));
  },
  // facebook-repost <date>/<item-id>: delete the item's Facebook post and post it again with the item's own slides
  "facebook-repost": async () => {
    const { itemPath, saveItem } = await import("./lib/items.js");
    const { deleteFacebookPost } = await import("./publish/meta.js");
    const { deleteAndRepost } = await import("./publish/repost.js");
    const [d, id] = rest[0].split("/");
    await deleteAndRepost(rest[0], "facebook", {
      load: () => readJson<ContentItem>(itemPath(d, id)), save: saveItem, remove: deleteFacebookPost,
      reset: () => ({ status: "pending", attempts: 0, remote_id: undefined, url: undefined, published_at: undefined, error: undefined }),
      publish: () => publishNow(rest[0], ["facebook"]),
    });
  },
  // remake <date>/<item-id>: re-voice and re-render a published Short or long video from its approved script with
  // the current voice and visual engine. Output: out/remake/<id>/final/<same file name>, plus a QA summary.
  remake: async () => {
    const { itemPath } = await import("./lib/items.js");
    const { buildVideo } = await import("./media/buildVideo.js");
    const { directNarration, narrateChecked } = await import("./produce/common.js");
    const { rmSync } = await import("node:fs");
    const { basename } = await import("node:path");
    const { ensureDir } = await import("./lib/fsx.js");
    const { assertNotPaused } = await import("./lib/pause.js");
    const [d, id] = rest[0].split("/");
    const item = readJson<ContentItem>(itemPath(d, id));
    refuseFlat(item, "a remake");
    assertNotPaused(item, rest[0]); // first: remake.yml later overwrites the release's master video
    if (item.kind === "carousel" || !item.script) throw new Error("remake works for Shorts and long videos only");
    const dir = join(OUT, "remake", id);
    rmSync(dir, { recursive: true, force: true });
    const name = basename(item.media.video ?? `${id}.mp4`);
    const out = join(ensureDir(join(dir, "final")), name);
    const spoken = await directNarration(item.script.scenes);
    const narration = await narrateChecked(spoken, dir, item.kind === "short" ? config.voice.kokoroShortVoice : undefined, item.kind);
    const sources = (item as any).factcheck?.verified_sources?.length ? (item as any).factcheck.verified_sources : item.script.sources;
    const { qa } = await buildVideo({
      id, dir, out, vertical: item.kind === "short", topic: item.plan.topic, fallbackQuery: item.plan.target_keyword,
      scenes: item.script.scenes, sources, timeline: narration.timeline, narrationWav: narration.wav,
      spokenText: narration.spokenText, narrationWer: narration.wer, spokenScenes: spoken,
    });
    const summary = { file: out, voice: narration.provider, minutes: +(narration.timeline.duration / 60).toFixed(2), blocking: qa.blocking, visualScore: qa.visual.avgScore, audio: qa.audio };
    writeJson(join(dir, "remake-summary.json"), summary);
    log.info(`REMAKE ${JSON.stringify(summary)}`);
  },
  // youtube-unschedule <date>/<item-id>: keep a scheduled video from going public (it stays private). A flat-space item
  // is pulled for good: its video is made private now, and no other post can start. That works from its saved records,
  // even if its queue file is missing or damaged.
  "youtube-unschedule": async () => {
    const { itemPath, loadItems } = await import("./lib/items.js");
    const { makePrivate } = await import("./publish/youtube.js");
    const [d, id] = rest[0].split("/");
    const { existsSync, readFileSync } = await import("node:fs");
    const { parseObject, readRecord } = await import("./lib/flat.js");
    const ref = { date: d, id }, flat = loadItems([d], []).filter(i => i.id === id && isFlat(i));
    const file = itemPath(d, id), there = existsSync(file) ? parseObject(readFileSync(file, "utf8")) : undefined;
    // a file that can't be read might be flat-space, and so might a missing one with saved records. A ref with neither
    // (a typo) saves no pull: it fails below with "File not found".
    if (validRef(ref) && ((existsSync(file) && (!there || isFlat(there) || flat.length > 0)) || hasRecords(ref))) {
      const { holdPosts, isPrivate, privatePulled, pullItem } = await import("./publish/flatSpace.js");
      const saved = await pullItem(ref, "command");
      for (const i of flat) await holdPosts(i);
      await privatePulled(flat, true); // now: never wait for the publisher's last try
      const sent = !flat.length || !!readRecord(ref, "youtube") || flat.some(i => i.posts.some(p => p.platform === "youtube" && p.remote_id));
      if (!saved || (sent && !isPrivate(ref))) throw new Error(`${refOf(ref)} isn't fully pulled yet: ${saved ? "its YouTube video isn't confirmed private, so check YouTube Studio" : "the pull isn't on main"}. The publisher keeps trying.`);
      log.info(`${refOf(ref)} is pulled`);
      return;
    }
    const yt = readJson<ContentItem>(itemPath(d, id)).posts.find(p => p.platform === "youtube" && p.remote_id);
    if (!yt?.remote_id) throw new Error("no uploaded YouTube video for this item");
    await makePrivate(yt.remote_id);
    log.info(`YouTube ${yt.remote_id} is now private (unscheduled)`);
  },
  // release-preview <item.json>: for a flat-space item, print exactly what each platform would get, the hashes for its
  // release record, where its files go, and every problem left. Offline; posts and changes nothing.
  "release-preview": async () => {
    const { buildPost, postHashes, postKey, releaseProblems, slotProblems } = await import("./publish/release.js");
    const { coverPath } = await import("./publish/storage.js");
    const item = readJson<ContentItem>(rest[0]);
    const problems = [...releaseProblems(item), ...slotProblems(item)];
    console.log(JSON.stringify({
      ready: problems.length === 0, problems,
      posts: postHashes(item),
      sends: Object.fromEntries(item.posts.map(p => [postKey(p), buildPost(item, p).body])),
      files: {
        queue: `data/queue/${refOf(item)}.json`,
        release: { tag: `content-${item.date}`, video: `${item.id}.mp4`, ...(item.media.thumbnail ? { cover: `${item.id}-cover.jpg` } : {}) },
        ...(item.media.thumbnail && item.kind === "short" ? { coverOnMediaBranch: coverPath(item) } : {}),
      },
    }, null, 2));
  },
  // release-cover <item.json> <cover.jpg>: put a checked flat-space Short's cover on the public media branch, at the
  // address release-preview prints. It refuses a cover that isn't the one in the release record, and never replaces a
  // different file. It's safe to run again.
  "release-cover": async () => {
    const { coverPath, publishCover } = await import("./publish/storage.js");
    const item = readJson<ContentItem>(rest[0]);
    await publishCover(item, rest[1]);
    log.info(`the cover is on the media branch: ${coverPath(item)}`);
  },
  "publish-now": () => publishNow(rest[0], (flag("platforms") ?? "").split(",").filter(Boolean)),
  "review-sync": () => syncReviews(),
  // Telegram button presses → review labels → queued items
  // listen for up to N seconds (default 270), applying each decision as soon as it's tapped
  "telegram-poll": () => pollTelegram(Number(rest[0] ?? 270), () => syncReviews()),
  analytics: () => runAnalytics(),
  // beat-sync audit of any rendered video against its script: beat-audit <video.mp4> <script.json> [--words whisper.json]
  "beat-audit": async () => {
    const { beatAudit } = await import("./qa/beatSync.js");
    const r = await beatAudit(rest[0], rest[1], flag("words"));
    console.log(r.summary);
    for (const b of r.beats.filter(x => x.status !== "ok")) console.log(`  ${b.id} ${b.status}: heard ${b.heard ?? "?"} s, change ${b.change ?? "?"} s${b.note ? ` (${b.note})` : ""}`);
  },
  // keep the 60-day Threads token alive (stored in B2); alert if renewal fails
  "threads-refresh": async () => { if (!(await refreshThreadsToken())) await notify("⚠️ Threads token renewal failed. Posting to Threads will stop when the token expires; generate a new one in the Meta app (Threads API → Settings → User Token Generator)."); },
  doctor,
};

const fn = commands[cmd];
if (!fn) {
  console.log(`Usage: tsx src/cli.ts <${Object.keys(commands).join("|")}> [args] [--date YYYY-MM-DD]`);
  process.exit(1);
}
fn().then(() => process.exit(0)).catch(e => { log.error(e?.stack ?? e); process.exit(1); });
