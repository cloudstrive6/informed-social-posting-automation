/**
 * The flat-space posting check, from release record to pull: npx tsx scripts/flat-release-selftest.ts
 *
 * Runs the real publisher in a temporary shallow clone whose "GitHub" is a local bare repo. Keys are fake. Every request
 * goes to a fake (one it doesn't know fails the test), sockets are blocked, and gh and Claude can't sign in. Each request
 * that could create a post also checks that its claim is already on main. All items here are made up.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ContentItem, PostTarget } from "../src/lib/items.js";

// ---------- a safe place: temporary folders, fake keys, no network ----------

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const TSX = import.meta.resolve("tsx");
const base = mkdtempSync(join(tmpdir(), "informed-flat-"));
const bare = join(base, "main.git"), seed = join(base, "seed"), work = join(base, "work"), home = join(base, "home"), shim = join(base, "shim");
for (const d of [seed, home, shim]) mkdirSync(d);
writeFileSync(join(home, "gitconfig"), "[user]\n\tname = test\n\temail = test@example.invalid\n");
// no gh: on Windows drop its folder from the path, elsewhere put a gh that always fails in front
writeFileSync(join(shim, "gh"), "#!/bin/sh\nexit 1\n"); chmodSync(join(shim, "gh"), 0o755);
const PATH = [shim, ...(process.env.PATH ?? "").split(delimiter).filter(d => process.platform !== "win32" || !existsSync(join(d, "gh.exe")))].join(delimiter);
const KEYS = ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN", "META_PAGE_ACCESS_TOKEN", "META_PAGE_ID", "META_IG_USER_ID",
  "POSTFORME_API_KEY", "THREADS_ACCESS_TOKEN", "TELEGRAM_BOT_TOKEN", "GH_TOKEN"];
const DEAD = "http://127.0.0.1:9";
const ENV: Record<string, string> = {
  ...Object.fromEntries(KEYS.map(k => [k, "fake"])), PATH, TELEGRAM_CHAT_ID: "42", GITHUB_REPOSITORY: "example/example", WATCHDOG_DRY: "1",
  TIKTOK_PRIVACY: "private", // must not change what a flat-space post sends
  HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home, CLAUDE_CONFIG_DIR: home, GH_CONFIG_DIR: home,
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(home, "gitconfig"), HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, ALL_PROXY: DEAD, NO_PROXY: "",
  SystemRoot: process.env.SystemRoot ?? "", TEMP: base, TMP: base, TMPDIR: base,
};
for (const k of Object.keys(process.env)) if (!/^(SystemRoot|windir|ComSpec|PATHEXT)$/i.test(k)) delete process.env[k];
Object.assign(process.env, ENV);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
  const to = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof to === "number" || to?.port !== undefined) throw new Error("the test blocks all network connections");
  return (connect as any).apply(this, args); // named pipes between this machine's own processes
} as any;
const wait = globalThis.setTimeout;
globalThis.setTimeout = ((fn: any, _ms?: number, ...a: any[]) => wait(fn, 0, ...a)) as any; // no real waiting

// ---------- main (a bare repo), someone else's clone (seed) and the publisher's shallow clone (work) ----------

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
git(base, "init", "-q", "--bare", "-b", "main", bare);
git(base, "init", "-q", "-b", "main", seed);
git(seed, "remote", "add", "origin", bare);
const baseConfig = JSON.parse(readFileSync(join(REPO, "config", "channel.json"), "utf8"));
cpSync(join(REPO, "config"), join(seed, "config"), { recursive: true });
git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "start"); git(seed, "push", "-q", "origin", "main");
git(base, "clone", "-q", "--depth", "1", pathToFileURL(bare).href, work);
process.chdir(work); // before the imports: the code works in the current folder

const { config } = await import("../src/lib/config.js");
const { isFlat, recordFile, pullFile, itemFile, validRef } = await import("../src/lib/flat.js");
const { loadItems } = await import("../src/lib/items.js");
const { canProduce, isPaused } = await import("../src/lib/pause.js");
const { addDays, localDate } = await import("../src/lib/time.js");
const { buildPost, lengthProblems, postHashes, releaseProblems, sha256, slotProblems } = await import("../src/publish/release.js");
const { enforcePull, flatDeps, pullItem, sendFlat } = await import("../src/publish/flatSpace.js");
const { pushToMain } = await import("../src/publish/pushMain.js");
const { publishDue, publishNow, spaceOut } = await import("../src/publish/publisher.js");
const { deleteAndRepost } = await import("../src/publish/repost.js");
const { refreshFunnel } = await import("../src/publish/funnel.js");
const { dueFirstComments } = await import("../src/publish/firstComment.js");
const { applyDecision, editorDecision } = await import("../src/review/autoReview.js");
const { syncReviews } = await import("../src/review/issues.js");
const { pollTelegram } = await import("../src/notify/telegram.js");
const { watchdog } = await import("../src/ops/watchdog.js");
const { assignIds, PIECE_ID } = await import("../src/plan/pieceIds.js");
const { flatIds } = await import("../src/plan/planDay.js");

type Item = ContentItem;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const HOUR = 3600_000;
let clock = Date.now();
flatDeps.now = () => clock;
flatDeps.duration = async () => 60;
const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const DAY = localDate(config.audience.timezone);

// ---------- the fake internet ----------

interface Req { method: string; url: string; body: any; raw?: Buffer }
let reqs: Req[] = [], told: string[] = [], buttons: string[] = [], updates: any[] = [], broken: string[] = [];
let served = new Map<string, Buffer>(), videos: Record<string, any> = {}, label: unknown = true, checkClaims = true;
/** planted fault: answers a request instead of the fake platform */
let fault: (r: Req) => Response | undefined = () => undefined;
const ok = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers });
const down = () => new Response("down", { status: 503 });
const onMain = (path: string): any => { try { return JSON.parse(git(bare, "show", `main:${path}`)); } catch { return undefined; } };
/** requests that could create or change something on a platform */
const changes = () => reqs.filter(r => r.method !== "GET" && !/oauth2\.googleapis\.com|api\.telegram\.org/.test(r.url));
const calls = (re: RegExp) => reqs.filter(r => re.test(`${r.method} ${r.url}`));
const PLATFORM: [RegExp, string][] = [[/upload\/youtube\/v3\/videos|\/\/upload\.test/, "youtube"], [/\/fake\/media/, "instagram"], [/video_reels|rupload\.test/, "facebook"], [/postforme|pfm\.test/, "tiktok"]];

globalThis.fetch = (async (input: any, init: any = {}) => {
  const b = init.body, r: Req = { method: init.method ?? "GET", url: String(input), body: undefined };
  if (b instanceof URLSearchParams) r.body = Object.fromEntries(b);
  else if (typeof b === "string") r.body = JSON.parse(b);
  else if (b instanceof Uint8Array) r.raw = Buffer.from(b);
  reqs.push(r);
  const platform = r.method !== "GET" && PLATFORM.find(([re]) => re.test(r.url))?.[1];
  if (platform && checkClaims) {
    const claimed = flat.some(i => onMain(recordFile(i, platform))?.status === "sending" && onMain(itemFile(i)).posts.some((p: PostTarget) => p.platform === platform && p.status === "sending"));
    if (!claimed) broken.push(`${r.method} ${r.url.slice(0, 80)} before its claim was on main`);
  }
  const planted = fault(r);
  if (planted) return planted;
  const u = r.url, is = (re: RegExp) => re.test(`${r.method} ${u}`);
  if (is(/oauth2\.googleapis\.com/)) return ok({ access_token: "fake", expires_in: 3600 });
  if (is(/api\.telegram\.org.*sendMessage/)) { told.push(r.body.text); buttons.push(...(r.body.reply_markup?.inline_keyboard ?? []).flat().map((x: any) => x.callback_data)); return ok({ ok: true, result: {} }); }
  if (is(/api\.telegram\.org.*getUpdates/)) return ok({ ok: true, result: updates.splice(0) });
  if (is(/api\.telegram\.org/)) return ok({ ok: true, result: {} });
  if (is(/^POST .*upload\/youtube\/v3\/videos/)) { videos.next = r.body.status; return ok({}, { location: "https://upload.test/session" }); }
  if (is(/^PUT https:\/\/upload\.test/)) { videos.YT1 = videos.next; return ok({ id: "YT1" }); }
  if (is(/^PUT .*youtube\/v3\/videos\?part=status/)) { videos[r.body.id] = r.body.status; return ok({}); }
  if (is(/^GET .*youtube\/v3\/videos/)) return ok({ items: Object.entries(videos).filter(([id]) => u.includes(`id=${id}`)).map(([id, status]) => ({ id, snippet: { title: "t", description: "d" }, status: { uploadStatus: "processed", ...status } })) });
  if (is(/thumbnails\/set/)) return ok({});
  if (is(/playlists|playlistItems/)) return ok({ id: "PL1", items: [] });
  if (is(/is_ai_generated/)) return ok(label === undefined ? {} : { is_ai_generated: label });
  if (is(/^GET .*graph\.facebook.*status_code/)) return ok({ status_code: "FINISHED" });
  if (is(/^GET .*graph\.facebook/)) return ok({ permalink: "https://instagram.test/p" });
  if (is(/^POST .*\/fake\/media/)) return ok({ id: u.includes("publish") ? "IG1" : "CONTAINER" });
  if (is(/^POST .*video_reels/)) return ok(r.body.upload_phase === "start" ? { video_id: "FB1", upload_url: "https://rupload.test/x" } : { success: true });
  if (is(/rupload\.test|pfm\.test/)) return ok({});
  if (is(/postforme.*social-accounts/)) return ok({ data: [{ id: "acct", username: "informedlab", status: "connected" }] });
  if (is(/postforme.*create-upload-url/)) return ok({ upload_url: "https://pfm.test/put", media_url: "https://pfm.test/media" });
  if (is(/postforme.*social-post-results/)) return ok({ data: [{ success: true, platform_data: { id: "TT1" } }] });
  if (is(/postforme.*social-posts/)) return ok({ id: "PFM1", status: "processing" });
  if (served.has(u)) return new Response(new Uint8Array(served.get(u)!), { status: 200 });
  broken.push(`unexpected request: ${r.method} ${u}`);
  throw new Error("unexpected request");
}) as any;

// ---------- items ----------

let count = 0;
const files = new Map<string, { video: Buffer; cover: Buffer }>();
const SHORT = ["youtube:short", "instagram:reel", "tiktok:short", "facebook:reel"];
function make(kind: "short" | "long", o: { slot?: string; cover?: boolean; posts?: string[] } = {}): Item {
  const n = ++count, piece = `${kind === "short" ? "S" : "L"}${(n % 99) + 1}`, id = `${piece}-made-up-${n}`;
  files.set(id, { video: Buffer.from(`video of ${id}`), cover: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(`cover of ${id}`)]) });
  const item = {
    id, date: DAY, kind, format: "flat-space", status: "ready", created_at: at(-1), release_tag: `content-${DAY}`,
    plan: { id: piece, kind, topic: "a made-up topic", angle: "", working_title: "A made-up title", target_keyword: "", trend_stage: "", why: "", pillar: "myths" },
    package: {
      title: "A made-up title", description: "First line.\n\nNot personal advice.", tags: ["made up", "test tag"],
      social: { youtube_short_title: "A made-up Short", youtube_short_description: "Short text.\n#test", instagram_caption: "Instagram text", tiktok_caption: "TikTok text", facebook_caption: "Facebook text", threads_caption: "" },
    },
    media: { video: `${id}.mp4`, duration: 60, ...(kind === "short" ? { tiktok_cover_ms: 1500 } : {}), ...(o.cover ? { thumbnail: `${id}-cover.jpg` } : {}) },
    posts: (o.posts ?? (kind === "short" ? SHORT : ["youtube:long"])).map(p => ({ platform: p.split(":")[0], format: p.split(":")[1], slotKey: kind, slot: o.slot ?? at(5), status: "pending", attempts: 0 })),
  } as unknown as Item;
  return sign(item);
}
/** A complete record for the item as it is now. */
function sign(item: Item): Item {
  const f = files.get(item.id)!, video = sha256(f.video), cover = item.media.thumbnail ? { cover: sha256(f.cover) } : {}, pass = { result: "PASS" as const, video };
  item.release = { item: `${item.date}/${item.id}`, video, ...cover, posts: {}, checks: {} as any, score: { result: "PASS" }, approved: { by: "owner", at: at(-1) } };
  item.release.posts = postHashes(item);
  item.release.checks = { medical: { ...pass }, picture: { ...pass }, trust: { ...pass }, technical: { ...pass }, copy: { ...pass, posts: { ...item.release.posts }, ...cover } };
  return item;
}

let flat: Item[] = [];
const write = (file: string, data: string | Buffer) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); };
const text = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const cached = (i: Item, name: string) => join(work, ".cache", "media", i.release_tag!, name);
function putFiles(i: Item) {
  const f = files.get(i.id); if (!f) return;
  write(cached(i, `${i.id}.mp4`), f.video); write(cached(i, `${i.id}-cover.jpg`), f.cover);
  served.set(`https://github.com/example/example/releases/download/${i.release_tag}/${i.id}.mp4`, f.video);
  served.set(`https://raw.githubusercontent.com/example/example/media/covers/${i.date}/${i.id}-cover.jpg`, f.cover);
}
/** The publisher's `git pull` at the start of each cycle. */
const pull = () => { git(work, "fetch", "-q", "origin", "main"); git(work, "reset", "-q", "--hard", "FETCH_HEAD"); };
/** Someone else changes files on main. null deletes one. */
function editMain(change: Record<string, unknown>) {
  git(seed, "fetch", "-q", "origin", "main"); git(seed, "reset", "-q", "--hard", "FETCH_HEAD");
  for (const [path, v] of Object.entries(change)) v === null ? rmSync(join(seed, path), { force: true }) : write(join(seed, path), text(v));
  git(seed, "add", "-A"); git(seed, "commit", "-q", "--allow-empty", "-m", "someone else"); git(seed, "push", "-q", "origin", "HEAD:main");
}
/** A fresh start: these items (and config changes) on main, pulled by the publisher. `paths` overrides where an item is saved. */
function start(items: Item[], cfg: object = {}, paths: string[] = []) {
  rmSync(join(seed, "data"), { recursive: true, force: true });
  git(seed, "add", "-A"); git(seed, "commit", "-q", "--allow-empty", "-m", "clear"); git(seed, "push", "-q", "-f", "origin", "HEAD:main");
  for (const k of Object.keys(config)) delete (config as any)[k];
  Object.assign(config, copy({ ...baseConfig, ...cfg }));
  editMain({ "config/channel.json": { ...baseConfig, ...cfg }, ...Object.fromEntries(items.map((i, n) => [paths[n] ?? itemFile(i), i])) });
  pull(); git(work, "clean", "-fdxq");
  reqs = []; told = []; buttons = []; updates = []; broken = []; videos = {}; label = true; checkClaims = true; served = new Map();
  fault = () => undefined; clock = Date.now(); flatDeps.push = pushToMain; flatDeps.duration = async () => 60;
  flat = items.filter(i => isFlat(i) && validRef(i)); flat.forEach(putFiles);
}
async function cycle() { pull(); await publishDue(); assert.deepEqual(broken, []); }
const statuses = (i: Item) => Object.fromEntries((onMain(itemFile(i)) as Item).posts.map(p => [p.platform, p.status]));
const record = (i: Item, platform: string) => onMain(recordFile(i, platform));
const local = (i: Item) => loadItems([i.date]).find(x => x.id === i.id)!;
const alerts = (re: RegExp) => told.filter(t => re.test(t)).length;
const raw = (re: RegExp) => calls(re).map(r => r.raw!.toString());
const passed: string[] = [];
/** `npx tsx scripts/flat-release-selftest.ts pull` runs only the tests with "pull" in their name. */
const only = process.argv[2] ?? "";
async function test(name: string, fn: () => unknown) {
  if (!name.includes(only)) return;
  const { log, warn, error } = console, out: string[] = [];
  console.log = console.warn = console.error = (...a: unknown[]) => { out.push(a.join(" ")); };
  try { await fn(); assert.deepEqual(broken, []); passed.push(name); }
  catch (e) { throw new Error(`${name}: ${(e as Error).message}\n${(e as Error).stack?.split("\n").filter(l => l.includes("selftest")).slice(0, 3).join("\n")}\n--- log\n${out.slice(-12).join("\n")}`); }
  finally { Object.assign(console, { log, warn, error }); }
}

/** The real command as its own process, in the publisher's folder, with every request answered by a tiny fake. */
const PRELOAD = join(base, "preload.mjs");
writeFileSync(PRELOAD, `import { appendFileSync } from "node:fs";
let status = { uploadStatus: "processed", privacyStatus: "private", publishAt: "2030-01-01T00:00:00Z" };
globalThis.fetch = async (url, init) => {
  const m = init?.method ?? "GET", u = String(url);
  if (!u.includes("telegram")) appendFileSync(process.env.FAKE_LOG, m + " " + u.split("?")[0] + " " + (typeof init?.body === "string" ? init.body : "") + "\\n");
  if (u.includes("telegram")) return new Response('{"ok":true,"result":{}}');
  if (u.includes("/token")) return new Response('{"access_token":"fake","expires_in":3600}');
  if (u.includes("/youtube/v3/videos") && m === "PUT") { status = { uploadStatus: "processed", ...JSON.parse(init.body).status }; return new Response("{}"); }
  if (u.includes("/youtube/v3/videos") && m === "GET") return new Response(JSON.stringify({ items: [{ status, snippet: { description: "d" } }] }));
  return new Response("{}", { status: 418 });
};
`);
function cli(...args: string[]) {
  const logFile = join(base, "requests.txt");
  writeFileSync(logFile, "");
  const r = spawnSync(process.execPath, ["--import", TSX, "--import", pathToFileURL(PRELOAD).href, join(REPO, "src", "cli.ts"), ...args],
    { cwd: work, encoding: "utf8", timeout: 120_000, env: { ...ENV, FAKE_LOG: logFile } as NodeJS.ProcessEnv });
  assert.equal(r.error, undefined);
  return { code: r.status, stdout: r.stdout, text: r.stdout + r.stderr, requests: readFileSync(logFile, "utf8").split("\n").filter(Boolean) };
}

try {
  // ==================== 1. the release record ====================

  await test("valid items pass", () => {
    start([]);
    const scoreOnly = make("short"); scoreOnly.release!.score = { result: "FAIL_SCORE_ONLY", override: "2026-12-01" };
    for (const i of [make("short"), make("short", { cover: true }), make("long"), make("long", { cover: true }), make("short", { posts: ["youtube:short", "tiktok:short"] }), scoreOnly]) {
      assert.deepEqual([...releaseProblems(i), ...slotProblems(i)], []);
      assert.deepEqual(releaseProblems(i, { video: i.release!.video, cover: i.release!.cover }), []);
      assert.equal(isPaused(i), false);
      assert.equal(isPaused(copy(i)), false, "the order of keys and a copy make no difference");
    }
    const i = make("short"), shuffled = { ...i, release: Object.fromEntries(Object.entries(i.release!).reverse()) } as unknown as Item;
    assert.equal(isPaused(shuffled), false);
  });

  const H = "a".repeat(64);
  const rel = (i: Item) => i.release as any;
  const faults: [string, (i: Item) => void, RegExp, ("long" | "cover")?][] = [
    ["only the label", i => { delete i.release; }, /release is missing/],
    ["a null record", i => { (i as any).release = null; }, /release is missing/],
    ["an empty record", i => { (i as any).release = {}; }, /release.checks is missing/],
    ["a list as the record", i => { (i as any).release = []; }, /release is missing/],
    ["no label", i => { delete i.format; }, /format must be exactly/],
    ["a label with a space", i => { i.format = "flat-space "; }, /format must be exactly/],
    ["a held item with a full record", i => { i.status = "held"; }, /the item is held/],
    ["a failed item", i => { i.status = "failed"; }, /the item is held/],
    ["another item's record", i => { rel(i).item = `${DAY}/S1-other`; }, /for another item/],
    ["a note in the record", i => { rel(i).note = "x"; }, /release.note isn't allowed/],
    ["a note in a check", i => { rel(i).checks.trust.note = "x"; }, /trust.note isn't allowed/],
    ["an extra check", i => { rel(i).checks.style = { result: "PASS", video: rel(i).video }; }, /checks.style isn't allowed/],
    ...(["medical", "picture", "trust", "technical", "copy"] as const).flatMap(c => [
      ...["FAIL", "pass", "PASS ", "FAIL_SCORE_ONLY", "", true, null, undefined].map(v => [`${c} = ${JSON.stringify(v)}`, (i: Item) => { rel(i).checks[c].result = v; }, new RegExp(`${c} check isn't a PASS`)] as [string, (i: Item) => void, RegExp]),
      [`no ${c} check`, i => { delete rel(i).checks[c]; }, new RegExp(`checks.${c} is missing`)] as [string, (i: Item) => void, RegExp],
      [`${c} checked another video`, i => { rel(i).checks[c].video = H; }, new RegExp(`${c} check was for another video`)] as [string, (i: Item) => void, RegExp],
      [`${c} names no video`, i => { delete rel(i).checks[c].video; }, new RegExp(`${c} check was for another video`)] as [string, (i: Item) => void, RegExp],
    ]),
    ["a wrong video hash", i => { rel(i).video = H; }, /check was for another video/],
    ["a video hash in capitals", i => { rel(i).video = rel(i).video.toUpperCase(); }, /release.video isn't a SHA-256/],
    ["no video hash", i => { delete rel(i).video; }, /release.video is missing/],
    ["a wrong text hash", i => { rel(i).posts["tiktok:short"] = H; }, /tiktok:short: the text or settings aren't the approved ones/],
    ["a missing text hash", i => { delete rel(i).posts["tiktok:short"]; }, /tiktok:short: the text or settings/],
    ["an extra text hash", i => { rel(i).posts["threads:post"] = H; }, /release.posts must list exactly/],
    ["the copy check saw other text", i => { rel(i).checks.copy.posts["instagram:reel"] = H; }, /copy check was for other text/],
    ["the copy check named no text", i => { delete rel(i).checks.copy.posts; }, /copy check was for other text/],
    ["the copy check saw another cover", i => { rel(i).checks.copy.cover = H; }, /copy check was for another cover/, "cover"],
    ["the copy check saw no cover", i => { delete rel(i).checks.copy.cover; }, /copy check was for another cover/, "cover"],
    ["a changed cover hash", i => { rel(i).cover = H; }, /copy check was for another cover/, "cover"],
    ["a cover with no hash", i => { delete rel(i).cover; delete rel(i).checks.copy.cover; }, /must come together/, "cover"],
    ["a hash with no cover", i => { delete i.media.thumbnail; }, /must come together/, "cover"],
    ...["PASS ", "FAIL", "fail_score_only", "", null, true].map(v => [`score = ${JSON.stringify(v)}`, (i: Item) => { rel(i).score = { result: v }; }, /score result must be/] as [string, (i: Item) => void, RegExp]),
    ["no score", i => { delete rel(i).score; }, /release.score is missing/],
    ["a score FAIL with no override", i => { rel(i).score = { result: "FAIL_SCORE_ONLY" }; }, /needs the date of the override/],
    ...["yesterday", "2026-13-01", "2026-02-30", "2999-01-01", "2026-12-1", true].map(v => [`override ${v}`, (i: Item) => { rel(i).score = { result: "FAIL_SCORE_ONLY", override: v }; }, /needs the date of the override/] as [string, (i: Item) => void, RegExp]),
    ["an override on a PASS", i => { rel(i).score = { result: "PASS", override: "2026-12-01" }; }, /score.override isn't allowed/],
    ["no approval", i => { delete rel(i).approved; }, /not approved by the owner/],
    ...["Owner", "editor-in-chief", "", null].map(v => [`approved by ${v}`, (i: Item) => { rel(i).approved.by = v; }, /not approved by the owner/] as [string, (i: Item) => void, RegExp]),
    ["automation, with the switch off", i => { rel(i).approved.by = "automation"; }, /automation may not approve/],
    ...["2026-12-01", "2999-01-01T00:00:00Z", "2026-12-01T09:00:00+02:00", undefined].map(v => [`approved at ${v}`, (i: Item) => { rel(i).approved.at = v; }, /must be a UTC time that has passed/] as [string, (i: Item) => void, RegExp]),
    // text and settings
    ["one character of the title", i => { i.package.social!.youtube_short_title += "!"; }, /youtube:short: the text or settings/],
    ["one character of a description", i => { i.package.social!.youtube_short_description = "Short text!\n#test"; }, /youtube:short: the text or settings/],
    ["one character of the long title", i => { i.package.title = "A made-up titlE"; }, /youtube:long: the text or settings/, "long"],
    ["a changed tag", i => { i.package.tags![0] = "made  up"; }, /youtube:short: the text or settings/],
    ["tags in another order", i => { i.package.tags!.reverse(); }, /youtube:short: the text or settings/],
    ["one character of the Instagram caption", i => { i.package.social!.instagram_caption += "."; }, /instagram:reel: the text or settings/],
    ["one character of the TikTok caption", i => { i.package.social!.tiktok_caption += "."; }, /tiktok:short: the text or settings/],
    ["one character of the Facebook caption", i => { i.package.social!.facebook_caption += "."; }, /facebook:reel: the text or settings/],
    ["another TikTok cover time", i => { i.media.tiktok_cover_ms = 1501; }, /tiktok:short: the text or settings/],
    ["a post added later", i => { i.posts.push({ ...i.posts[0], platform: "threads", format: "post" }); }, /threads:post isn't a flat-space post/],
    // text that cleaning or a limit would change, even when the record matches it
    ...([
      ["an em dash", (i: Item) => { i.package.social!.instagram_caption = "One \u2014 two"; }, /instagram:reel: cleaning .* the caption/],
      ["an en dash in a tag", (i: Item) => { i.package.tags = ["2\u20134 weeks"]; }, /would change the tags/],
      ["a hash sign in a tag", (i: Item) => { i.package.tags = ["#one"]; }, /would change the tags/],
      ["too many tags", (i: Item) => { i.package.tags = Array.from({ length: 60 }, (_, n) => `a long tag ${n}`); }, /would change the tags/],
      ["a title over 100", (i: Item) => { i.package.social!.youtube_short_title = "x".repeat(101); }, /the title/],
      ["a title with <", (i: Item) => { i.package.social!.youtube_short_title = "a < b"; }, /the title/],
      ["a description over 4,900", (i: Item) => { i.package.social!.youtube_short_description = "x".repeat(4901); }, /the description/],
      ["a description over 5,000 bytes", (i: Item) => { i.package.social!.youtube_short_description = "é".repeat(2600); }, /5,000 bytes/],
      ["a pasted caption in a description", (i: Item) => { i.package.social!.youtube_short_description = "Text\nTIKTOK CAPTION: hi"; }, /the description/],
      ["a video link in a description", (i: Item) => { i.package.social!.youtube_short_description = "Text\nhttps://youtu.be/abc"; }, /the description/],
      ["a TikTok caption over 2,200", (i: Item) => { i.package.social!.tiktok_caption = "x".repeat(2201); }, /the caption/],
      ["an Instagram caption over 2,200", (i: Item) => { i.package.social!.instagram_caption = "x".repeat(2201); }, /the caption/],
      ["a trailing space", (i: Item) => { i.package.social!.facebook_caption = "text "; }, /the caption/],
      ["an empty caption", (i: Item) => { i.package.social!.facebook_caption = ""; }, /no caption/],
      ["no TikTok cover time", (i: Item) => { delete i.media.tiktok_cover_ms; }, /tiktok_cover_ms/],
      ["a cover time after the end", (i: Item) => { i.media.tiktok_cover_ms = 60_000; }, /tiktok_cover_ms/],
      ["Facebook over 90 s", (i: Item) => { i.media.duration = 90.1; }, /Facebook Reel must be 3 to 90 s/],
      ["a Short over 178 s", (i: Item) => { i.media.duration = 178.5; i.posts.pop(); }, /over 178 s/],
      ["no length", (i: Item) => { delete i.media.duration; }, /video length .* is missing/],
      ["another video name", (i: Item) => { i.media.video = "x.mp4"; }, /media.video must be/],
      ["slides", (i: Item) => { i.media.slides = ["a.jpg"]; }, /slides aren't allowed/],
      ["another release tag", (i: Item) => { i.release_tag = "content-2026-01-01"; }, /release_tag must be/],
      ["a platform twice", (i: Item) => { i.posts.push({ ...i.posts[0] }); }, /list each platform once/],
      ["no posts", (i: Item) => { i.posts = []; }, /list each platform once/],
      ["a long post on a Short", (i: Item) => { i.posts[0].format = "long"; }, /youtube:long isn't a flat-space post/],
      ["an unknown status", (i: Item) => { (i.posts[0] as any).status = "new"; }, /unknown status/],
      ["an unknown pillar", (i: Item) => { i.plan.pillar = "x"; }, /known pillar/],
      ["another piece's plan", (i: Item) => { i.plan.id = "S99"; }, /plan needs the same id/],
      ["a carousel", (i: Item) => { (i as any).kind = "carousel"; }, /kind must be short/],
    ] as [string, (i: Item) => void, RegExp][]).map(([n, f, re]) => [n, (i: Item) => { f(i); sign(i); }, re] as [string, (i: Item) => void, RegExp]),
  ];
  const bad: Item[] = [], badPaths: string[] = [];
  await test("every planted fault blocks the item", () => {
    for (const [name, plant, expect, kind] of faults) {
      const i = make(kind === "long" ? "long" : "short", { cover: kind === "cover", slot: at(-1) });
      badPaths.push(itemFile(i));
      plant(i);
      const problems = releaseProblems(i);
      assert.ok(problems.some(p => expect.test(p)), `${name}: expected ${expect}, got ${JSON.stringify(problems)}`);
      assert.equal(isPaused(i), true, `${name} must be paused`);
      bad.push(i);
    }
    const i = make("short"), b = make("short", { cover: true });
    assert.match(releaseProblems(i, { video: H }).join(), /video file isn't the approved one/);
    assert.match(releaseProblems(b, { video: b.release!.video, cover: H }).join(), /cover file isn't/);
    assert.match(releaseProblems(b, { video: b.release!.video }).join(), /cover file isn't/);
    assert.match(releaseProblems(i, { video: i.release!.video, cover: H }).join(), /cover file isn't/);
    assert.ok(releaseProblems(undefined as any).length && releaseProblems({} as any).length, "a check that can't run is a problem");
    const many = make("short"); rel(many).checks.trust.result = "FAIL"; rel(many).score = {}; many.status = "held";
    assert.ok(releaseProblems(many).length >= 3, "every problem is listed, not just the first");
    assert.match(lengthProblems(i, 90.2).join(), /90.2 s, not 60 s.*|Facebook/);
    for (const id of ["S1", "S1-", "S0-a", "S1-A", "S1-a_b", "S1-../x", `S1-${"a".repeat(46)}`, "C1-a", "X1-a", ""]) assert.equal(validRef({ date: DAY, id }), false, id);
    for (const date of ["2026-02-30", "2026-1-1", "", "../x"]) assert.equal(validRef({ date, id: "S1-a" }), false, date);
    assert.equal(validRef({ date: "2026-12-02", id: "S1-ozempic-face" }), true);
  });

  await test("the real publisher sends nothing for any planted fault", async () => {
    start(bad, {}, badPaths);
    bad.forEach(i => putFiles({ ...i, release_tag: `content-${DAY}` } as Item));
    await cycle();
    clock += 6 * 60_000;
    await cycle();
    assert.deepEqual(changes().map(r => r.url), []);
    assert.ok(alerts(/can't post/) > 50, "the owner is told why");
  });

  await test("the automation switch is off unless it's exactly true", () => {
    for (const flatSpace of [undefined, null, {}, [], "on", { automationMayApprove: "true" }, { automationMayApprove: 1 }, { automationMayApprove: null }, { automationMayApprove: false }]) {
      start([], { flatSpace });
      const i = make("short"); rel(i).approved.by = "automation";
      assert.equal(isPaused(i), true, JSON.stringify(flatSpace));
    }
    start([], { flatSpace: { automationMayApprove: true } });
    const i = make("short"); rel(i).approved.by = "automation";
    assert.equal(isPaused(i), false);
    assert.equal(baseConfig.flatSpace.automationMayApprove, false, "the real switch is off");
  });

  await test("a valid record isn't enough if the format is paused, not approved, or the setting is damaged", () => {
    for (const paused of [undefined, null, {}, { formats: "x" }, { formats: [], approvedFormats: [] }, { formats: ["flat-space"], approvedFormats: ["flat-space"] }, { formats: [] }]) {
      start([], { paused });
      assert.equal(isPaused(make("short")), true, JSON.stringify(paused));
    }
  });

  // ==================== 2. posting ====================

  await test("a Short: YouTube early, the rest at the slot, exactly as approved, once", async () => {
    const i = make("short", { cover: true }); start([i]);
    const f = files.get(i.id)!;
    await cycle();
    const yt = calls(/^POST .*upload\/youtube/);
    assert.equal(yt.length, 1);
    assert.deepEqual(yt[0].body, {
      snippet: { title: "A made-up Short", description: "Short text.\n#test", tags: ["made up", "test tag"], categoryId: "27", defaultLanguage: "en", defaultAudioLanguage: "en" },
      status: { privacyStatus: "private", publishAt: i.posts[0].slot, selfDeclaredMadeForKids: false, embeddable: true, license: "youtube", containsSyntheticMedia: true },
    });
    assert.deepEqual(yt[0].body.snippet, buildPost(i, i.posts[0]).body.youtube!.snippet);
    assert.deepEqual(raw(/^PUT https:\/\/upload\.test/), [f.video.toString()], "exactly the checked bytes");
    assert.equal(calls(/thumbnails\/set|commentThreads|PUT .*part=snippet/).length, 0, "no thumbnail on a Short, no comment, no text change");
    assert.deepEqual(statuses(i), { youtube: "scheduled", instagram: "pending", tiktok: "pending", facebook: "pending" });
    assert.equal(record(i, "youtube").remote_id, "YT1");
    assert.ok(buttons.includes(`pull:${DAY}/${i.id}`), "the message has a pull button");
    assert.ok(buttons.every(b => b.length <= 64));
    assert.equal(git(bare, "log", "-1", "--format=%an %cn %ad %cd", "--date=format:%z", "main"), "informed-bot informed-bot +0000 +0000");
    assert.equal(git(work, "status", "--porcelain", "data/queue", "data/ops/flat-space"), "", "nothing of ours is left for commit-data.sh to merge");
    reqs = [];
    await cycle();
    assert.deepEqual(changes(), [], "nothing more before the slot");

    clock = Date.parse(i.posts[0].slot);
    await cycle();
    const ig = calls(/^POST .*\/fake\/media$/)[0];
    assert.match(ig.url, /graph\.facebook\.com\/v23\.0\//);
    assert.deepEqual({ ...ig.body, access_token: "" }, {
      media_type: "REELS", caption: "Instagram text", share_to_feed: "true", is_ai_generated: "true", access_token: "",
      video_url: `https://github.com/example/example/releases/download/content-${DAY}/${i.id}.mp4`,
      cover_url: `https://raw.githubusercontent.com/example/example/media/covers/${DAY}/${i.id}-cover.jpg`,
    });
    const at0 = reqs.indexOf(ig);
    for (const url of served.keys()) assert.ok(reqs.findIndex(r => r.url === url) >= 0 && reqs.findIndex(r => r.url === url) < at0, `${url} is checked first`);
    const tt = calls(/^POST .*\/social-posts$/)[0].body;
    assert.deepEqual(tt, {
      caption: "TikTok text", social_accounts: ["acct"], media: [{ url: "https://pfm.test/media", thumbnail_timestamp_ms: 1500 }],
      account_configurations: [{ social_account_id: "acct", configuration: { privacy_status: "public", allow_comment: true, allow_duet: true, allow_stitch: true, is_ai_generated: true } }],
    });
    assert.deepEqual(raw(/^PUT https:\/\/pfm\.test/), [f.video.toString()]);
    const fb = calls(/^POST .*video_reels/);
    assert.equal(fb.length, 2);
    for (const r of fb) assert.match(r.url, /graph\.facebook\.com\/v27\.0\//);
    assert.deepEqual({ ...fb[1].body, access_token: "" }, { upload_phase: "finish", video_state: "PUBLISHED", description: "Facebook text", is_ai_generated: "true", video_id: "FB1", access_token: "" });
    assert.deepEqual(raw(/rupload\.test/), [f.video.toString()]);
    assert.deepEqual(statuses(i), { youtube: "scheduled", instagram: "published", tiktok: "published", facebook: "published" });
    const sent = changes().length;
    clock += HOUR;
    await cycle(); await cycle();
    assert.equal(changes().length, sent, "nothing is ever sent twice");
    assert.equal(alerts(/🚨/), 0);
    assert.equal(readFileSync(join(work, "data", "published", "log.jsonl"), "utf8").trim().split("\n").length, 4);
  });

  await test("a long video with its thumbnail, no first comment and no link added", async () => {
    const i = make("long", { cover: true }); start([i]);
    await cycle();
    assert.equal(calls(/^POST .*upload\/youtube/)[0].body.snippet.description, "First line.\n\nNot personal advice.");
    assert.equal(calls(/^POST .*upload\/youtube/)[0].body.status.containsSyntheticMedia, true);
    assert.deepEqual(raw(/thumbnails\/set/), [files.get(i.id)!.cover.toString()]);
    assert.deepEqual(statuses(i), { youtube: "scheduled" });
    pull();
    const now = local(i);
    assert.deepEqual(dueFirstComments([now], {}, Date.parse(i.posts[0].slot) + HOUR), []);
    assert.equal(dueFirstComments([{ ...now, format: undefined, release: undefined }], {}, Date.parse(i.posts[0].slot) + HOUR).length, 1, "control: a normal long video would get one");
    // a live long video that a link could point to
    const other = { ...copy(now), id: "L9-old-format", format: undefined, release: undefined, posts: [{ ...now.posts[0], remote_id: "YT9", status: "published" }] } as unknown as Item;
    editMain({ [itemFile(other)]: other }); pull();
    videos.YT9 = { privacyStatus: "public" };
    reqs = [];
    await refreshFunnel({ dates: [DAY], longs: true });
    assert.equal(calls(/^PUT .*part=snippet/).filter(r => r.body.id === "YT1").length, 0, "the funnel never touches a flat-space description");
  });

  await test("a score-only FAIL with an override posts", async () => {
    const i = make("short"); i.release!.score = { result: "FAIL_SCORE_ONLY", override: "2026-12-01" }; start([i]);
    await cycle();
    assert.equal(statuses(i).youtube, "scheduled");
  });

  for (const which of ["video", "cover"] as const) await test(`a stale cached ${which} isn't sent, then the right file is`, async () => {
    const i = make("short", { cover: true }); start([i]);
    const name = which === "video" ? `${i.id}.mp4` : `${i.id}-cover.jpg`;
    write(cached(i, name), "an old or changed file");
    await cycle();
    assert.deepEqual(changes(), []);
    assert.equal(statuses(i).youtube, "pending");
    assert.equal(alerts(new RegExp(`the ${which} file isn't the approved one`)), 1);
    assert.equal(existsSync(cached(i, name)), false, "the wrong copy is dropped, so the next try downloads it again");
    putFiles(i); clock += 6 * 60_000;
    await cycle();
    assert.equal(statuses(i).youtube, "scheduled");
  });

  await test("the real file's length is checked", async () => {
    const i = make("short"); start([i]);
    for (const seconds of [95, 61, 0, NaN]) {
      flatDeps.duration = async () => seconds; clock += 6 * 60_000;
      await cycle();
    }
    flatDeps.duration = async () => { throw new Error("ffprobe failed"); }; clock += 6 * 60_000;
    await cycle();
    assert.deepEqual(changes(), []);
  });

  await test("a cover that isn't a JPEG, or is too big, stops before the claim", async () => {
    const png = make("long", { cover: true }), big = make("short", { cover: true });
    files.get(png.id)!.cover = Buffer.from("\u0089PNG");
    files.get(big.id)!.cover = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8 * 1024 * 1024)]);
    start([sign(png), sign(big)]);
    await cycle();
    assert.deepEqual([changes(), alerts(/the cover must be a JPEG/)], [[], 2]);
  });

  for (const which of ["video", "cover"] as const) await test(`Instagram's ${which} address serves other bytes: never given to Instagram`, async () => {
    const i = make("short", { cover: true, posts: ["instagram:reel"], slot: at(0) }); start([i]);
    const url = [...served.keys()].find(u => u.endsWith(which === "video" ? ".mp4" : ".jpg"))!;
    for (const answer of [Buffer.from("other"), undefined]) {
      answer ? served.set(url, answer) : (fault = r => (r.url === url ? new Response("", { status: 404 }) : undefined));
      clock += 6 * 60_000;
      await cycle();
    }
    assert.deepEqual(changes(), []);
    assert.equal(statuses(i).instagram, "pending");
  });

  await test("TikTok without Post for Me, and missing Meta keys, stop before the claim", async () => {
    const i = make("short", { posts: ["tiktok:short", "instagram:reel", "facebook:reel"], slot: at(0) }); start([i]);
    for (const k of ["POSTFORME_API_KEY", "META_PAGE_ACCESS_TOKEN"]) delete process.env[k];
    try { await cycle(); } finally { Object.assign(process.env, ENV); }
    assert.deepEqual(changes(), []);
    assert.deepEqual(new Set(Object.values(statuses(i))), new Set(["pending"]));
  });

  await test("a late post: up to 6 hours is sent now, over 6 hours never, and the owner is told once", async () => {
    const late = make("short", { slot: at(-5.9), posts: ["youtube:short"] }), tooLate = make("long", { slot: at(-6.1) });
    start([late, tooLate]);
    await cycle(); await cycle();
    assert.equal(calls(/^POST .*upload\/youtube/).length, 1);
    const { status } = calls(/^POST .*upload\/youtube/)[0].body;
    assert.deepEqual([status.privacyStatus, status.publishAt, status.containsSyntheticMedia], ["public", undefined, true]);
    assert.deepEqual([statuses(late).youtube, statuses(tooLate).youtube], ["published", "pending"]);
    assert.equal(alerts(/more than 6 hours ago/), 1);
  });

  // ==================== 3. the slot ====================

  await test("spacing moves the whole item before YouTube is scheduled, and never after", async () => {
    const old = make("short", { slot: at(-1) });
    for (const p of old.posts) Object.assign(p, { status: "published", published_at: at(-1) });
    const a = make("short", { slot: at(1) }), b = make("short", { slot: at(1.5) });
    start([old, a, b]);
    await cycle();
    const [x, y] = [a, b].map(i => onMain(itemFile(i)) as Item);
    for (const i of [x, y]) assert.equal(new Set(i.posts.map(p => p.slot)).size, 1, "every platform moves together");
    const gap = 4 * HOUR - 60_000;
    assert.ok(Math.abs(Date.parse(x.posts[0].slot) - (Date.parse(at(-1)) + gap)) < 60_000);
    assert.equal(Date.parse(y.posts[0].slot) - Date.parse(x.posts[0].slot), gap, "the second item sees the first one's new time in the same run");
    assert.deepEqual(calls(/^POST .*upload\/youtube/).map(r => r.body.status.publishAt), [x.posts[0].slot, y.posts[0].slot]);
    // a piece that turns up later can't move it
    const late = { ...copy(old), id: "S98-old-format", format: undefined, release: undefined, posts: old.posts.map(p => ({ ...p, published_at: x.posts[0].slot, slot: x.posts[0].slot })) } as unknown as Item;
    editMain({ [itemFile(late)]: late }); pull();
    spaceOut();
    assert.equal(git(work, "status", "--porcelain", "data/queue"), "", "spaceOut doesn't save flat-space items"); // before the next pull hides it
    await cycle();
    assert.deepEqual((onMain(itemFile(a)) as Item).posts.map(p => p.slot), x.posts.map(p => p.slot));
    clock = Date.parse(x.posts[0].slot);
    await cycle();
    assert.deepEqual(statuses(a), { youtube: "scheduled", instagram: "published", tiktok: "published", facebook: "published" });
  });

  for (const which of ["every post", "one post"]) await test(`a slot moved after YouTube is scheduled (${which}) blocks the rest`, async () => {
    const i = make("short"); start([i]);
    await cycle();
    const moved = onMain(itemFile(i)) as Item;
    for (const p of which === "every post" ? moved.posts : moved.posts.slice(1, 2)) p.slot = at(0);
    editMain({ [itemFile(i)]: moved });
    reqs = [];
    await cycle();
    clock = Date.parse(i.posts[0].slot);
    await cycle();
    assert.deepEqual(changes(), []);
    assert.ok(alerts(/don't all have the same slot/) >= 1);
  });

  // ==================== 4. never twice ====================

  await test("the claim can't be pushed: nothing is sent and the post stays pending", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    git(bare, "config", "receive.denyCurrentBranch", "refuse");
    write(join(bare, "hooks", "pre-receive"), "#!/bin/sh\nexit 1\n"); chmodSync(join(bare, "hooks", "pre-receive"), 0o755);
    try { await cycle(); } finally { rmSync(join(bare, "hooks", "pre-receive")); }
    assert.deepEqual(changes(), []);
    assert.deepEqual(new Set(Object.values(statuses(i))), new Set(["pending"]));
    assert.equal(record(i, "youtube"), undefined);
    assert.ok(alerts(/nothing was posted/) >= 1);
    clock += 6 * 60_000;
    const it = local(i);
    flatDeps.push = () => Promise.reject(new Error("main can't be reached"));
    assert.deepEqual([await sendFlat(it, it.posts[0]), it.posts[0].status, changes()], [false, "pending", []], "this run puts it back to pending too");
    flatDeps.push = pushToMain;
    clock += 6 * 60_000;
    await cycle();
    assert.deepEqual(statuses(i), { youtube: "published", instagram: "published", tiktok: "published", facebook: "published" }, "it posts once the push works");
  });

  await test("main moves while we claim: the claim is made again on top, and nothing is lost", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    let raced = false;
    flatDeps.push = (m, change) => pushToMain(m, read => {
      const out = change(read);
      if (!raced) { raced = true; editMain({ "data/other.json": { kept: true } }); }
      return out;
    });
    await cycle();
    assert.equal(statuses(i).youtube, "scheduled");
    assert.deepEqual(onMain("data/other.json"), { kept: true });
    assert.equal(calls(/^POST .*upload\/youtube/).length, 1);
  });

  await test("two runs want the same post: only the one whose claim is on main sends it", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    let raced = false;
    flatDeps.push = (m, change) => pushToMain(m, read => {
      const out = change(read);
      if (!raced) { raced = true; editMain({ [recordFile(i, "youtube")]: { claim: "the other run", at: at(0), status: "sending", slot: i.posts[0].slot } }); }
      return out;
    });
    await cycle();
    assert.deepEqual(changes(), []);
    assert.equal(record(i, "youtube").claim, "the other run");
  });

  await test("the push worked but its reply was lost: the claim is recognised as ours", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    flatDeps.push = async (m, change) => { await pushToMain(m, change); await pushToMain(m, change); };
    await cycle();
    assert.equal(calls(/^POST .*upload\/youtube/).length, 1);
    assert.equal(statuses(i).youtube, "scheduled");
  });

  for (const [name, edit] of [
    ["was pulled", (i: Item) => ({ [pullFile(i)]: { at: at(0), by: "owner" } })],
    ["was held", (i: Item) => ({ [itemFile(i)]: { ...i, status: "held" } })],
    ["has new text", (i: Item) => ({ [itemFile(i)]: { ...i, package: { ...i.package, title: "x" } } })],
    ["has a new slot", (i: Item) => ({ [itemFile(i)]: { ...i, posts: i.posts.map(p => ({ ...p, slot: at(9) })) } })],
    ["was already sent", (i: Item) => ({ [itemFile(i)]: { ...i, posts: i.posts.map(p => ({ ...p, status: "published" })) } })],
    ["was deleted", (i: Item) => ({ [itemFile(i)]: null })],
    ["format was paused", () => ({ "config/channel.json": { ...baseConfig, paused: { ...baseConfig.paused, formats: ["flat-vector", "flat-space"] } } })],
    ["settings are gone", () => ({ "config/channel.json": null })],
  ] as [string, (i: Item) => Record<string, unknown>][]) await test(`after this run's pull, the item or its ${name} on main: no claim`, async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    editMain(edit(i));
    await publishDue(); // this run's copy is out of date
    assert.deepEqual(changes(), []);
    assert.equal(record(i, "youtube"), undefined);
  });

  await test("a run stopped after its claim: unclear, never sent, owner told once", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    const onlyJson = make("long", { slot: at(0) }); onlyJson.posts[0].status = "sending"; // the status without a record
    editMain({
      [recordFile(i, "youtube")]: { claim: "stopped", at: at(0), status: "sending", slot: i.posts[0].slot },
      [itemFile(i)]: { ...i, posts: i.posts.map(p => ({ ...p, status: p.platform === "youtube" ? "sending" : "held" })) },
      [itemFile(onlyJson)]: onlyJson,
    });
    await cycle(); await cycle(); await cycle();
    assert.deepEqual(changes(), []);
    assert.deepEqual([record(i, "youtube").status, statuses(i).youtube, record(onlyJson, "youtube").status, statuses(onlyJson).youtube], ["unclear", "unclear", "unclear", "unclear"]);
    assert.equal(alerts(/unclear whether it's out/), 2, "once per item");
    await publishNow(`${DAY}/${i.id}`, ["youtube"]); // publish-now leaves it alone too
    assert.deepEqual(changes(), []);
  });

  await test("Telegram is down: the owner is still told once it's back", async () => {
    const i = make("short", { posts: ["youtube:short"] }); i.posts[0].status = "unclear"; start([i]);
    fault = r => (/telegram/.test(r.url) ? down() : undefined);
    await cycle();
    fault = () => undefined;
    await cycle(); await cycle();
    assert.equal(alerts(/unclear whether it's out/), 1);
  });

  await test("a stale run's `git pull --rebase -X theirs` can't undo a claim", async () => {
    const i = make("short", { posts: ["youtube:short"], slot: at(0) }); start([i]);
    const stale = join(base, "stale");
    git(base, "clone", "-q", bare, stale);
    await cycle();
    assert.equal(statuses(i).youtube, "published");
    // the stale run saves its old copy with nearby lines changed, so git picks its "pending" over our result
    const mine = JSON.parse(readFileSync(join(stale, itemFile(i)), "utf8"));
    Object.assign(mine.posts[0], { attempts: 7, error: "stale" });
    write(join(stale, itemFile(i)), text(mine).replace('"status": "pending"', '"status":  "pending"'));
    git(stale, "add", "-A"); git(stale, "commit", "-q", "-m", "stale");
    git(stale, "pull", "-q", "--rebase", "-X", "theirs", "origin", "main"); git(stale, "push", "-q", "origin", "HEAD:main");
    assert.equal(statuses(i).youtube, "pending", "control: the item's own JSON really was undone");
    reqs = []; clock += 6 * 60_000;
    await cycle();
    assert.equal(local(i).posts[0].status, "published", "the record wins");
    assert.deepEqual(changes(), []);
  });

  await test("a record that can't be read counts as unclear, and a claim won't replace it", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    git(seed, "fetch", "-q", "origin", "main"); git(seed, "reset", "-q", "--hard", "FETCH_HEAD");
    write(join(seed, recordFile(i, "youtube")), "{<<<<<<< damaged");
    git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "damage"); git(seed, "push", "-q", "origin", "HEAD:main");
    await publishDue(); // before the pull: the claim has to notice
    await cycle();
    assert.equal(local(i).posts[0].status, "unclear");
    assert.deepEqual(changes(), []);
  });

  // an error at each step after the claim: one try, unclear, no retry
  const steps: [string, string, RegExp, () => Response, number, string?][] = [
    ["YouTube's first call fails", "youtube:short", /^POST .*upload\/youtube/, down, 1],
    ["YouTube's upload fails", "youtube:short", /^PUT https:\/\/upload\.test/, down, 1],
    ["YouTube's upload session is gone", "youtube:short", /^PUT https:\/\/upload\.test/, () => new Response("", { status: 410 }), 1],
    ["YouTube gives no upload address", "youtube:short", /^POST .*upload\/youtube/, () => ok({}), 1],
    ["YouTube returns no id", "youtube:short", /^PUT https:\/\/upload\.test/, () => ok({}), 1],
    ["the thumbnail fails", "youtube:long", /thumbnails\/set/, () => new Response("no", { status: 403 }), 1, "YT1"],
    ["Instagram's container call fails", "instagram:reel", /^POST .*\/fake\/media$/, down, 1],
    ["Instagram can't use the video address", "instagram:reel", /status_code/, () => ok({ status_code: "ERROR", status: "bad url" }), 1],
    ["Instagram's publish call fails", "instagram:reel", /media_publish/, down, 1],
    ["Instagram returns no id", "instagram:reel", /media_publish/, () => ok({}), 1],
    ["the TikTok upload address call fails", "tiktok:short", /create-upload-url/, down, 1],
    ["the TikTok upload fails", "tiktok:short", /pfm\.test\/put/, down, 1],
    ["the TikTok post call fails", "tiktok:short", /^POST .*\/social-posts$/, down, 1],
    ["TikTok says it failed", "tiktok:short", /social-post-results/, () => ok({ data: [{ success: false, error: "x" }] }), 1],
    ["TikTok gives no id", "tiktok:short", /social-post-results/, () => ok({ data: [{ success: true }] }), 1],
    ["TikTok never answers", "tiktok:short", /social-post-results/, () => ok({ data: [] }), 40],
    ["Facebook's start call fails", "facebook:reel", /^POST .*video_reels/, down, 1],
    ["Facebook gives no id", "facebook:reel", /^POST .*video_reels/, () => ok({}), 1],
    ["the Facebook upload fails", "facebook:reel", /rupload\.test/, down, 1, "FB1"],
  ];
  for (const [name, post, re, answer, tries, id] of steps) await test(`after the claim, ${name}: one try, then unclear for good`, async () => {
    const platform = post.split(":")[0];
    const i = post === "youtube:long" ? make("long", { cover: true, slot: at(0) }) : make("short", { posts: [post], slot: at(0) });
    start([i]);
    fault = r => (re.test(`${r.method} ${r.url}`) ? answer() : undefined);
    await cycle();
    assert.equal(calls(re).length, tries);
    assert.equal(calls(/ig-api-upload|graph-video/).length, 0, "no direct-upload or plain-video fallback");
    assert.deepEqual([record(i, platform).status, statuses(i)[platform], record(i, platform).remote_id], ["unclear", "unclear", id]);
    fault = () => undefined; reqs = []; clock += HOUR;
    await cycle(); await watchdog(true);
    await publishNow(`${DAY}/${i.id}`, []);
    assert.deepEqual(changes(), []);
    assert.equal(statuses(i)[platform], "unclear");
    assert.equal(alerts(/unclear whether it's out/), 1);
  });
  await test("Facebook doesn't confirm the Reel: unclear, with its id", async () => {
    const i = make("short", { posts: ["facebook:reel"], slot: at(0) }); start([i]);
    fault = r => (r.body?.upload_phase === "finish" ? ok({ success: false }) : undefined);
    await cycle();
    assert.deepEqual([record(i, "facebook").status, record(i, "facebook").remote_id, calls(/^POST .*video_reels/).length], ["unclear", "FB1", 2]);
  });

  await test("the result can't be pushed: it's left for commit-data.sh, and still never sent again", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    flatDeps.push = (m, change) => (/claim/.test(m) ? pushToMain(m, change) : Promise.reject(new Error("main can't be reached")));
    await cycle();
    assert.equal(local(i).posts[0].status, "scheduled");
    assert.equal(record(i, "youtube").status, "sending");
    // what commit-data.sh does
    git(work, "add", "data"); git(work, "commit", "-q", "-m", "bot - publish"); git(work, "pull", "-q", "--rebase", "-X", "theirs", "origin", "main"); git(work, "push", "-q", "origin", "HEAD:main");
    assert.deepEqual([record(i, "youtube").status, record(i, "youtube").remote_id], ["scheduled", "YT1"]);
    flatDeps.push = pushToMain; reqs = [];
    await cycle();
    assert.deepEqual(changes(), []);
  });

  await test("playlists get one try and can't change the result", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    fault = r => (r.method === "POST" && /playlistItems|youtube\/v3\/playlists/.test(r.url) ? down() : undefined);
    await cycle();
    assert.equal(statuses(i).youtube, "scheduled");
    assert.equal(calls(/^POST .*playlistItems/).length, 0);
    assert.equal(calls(/^POST .*v3\/playlists/).length, 2, "one for each of its two playlists");
  });

  // ==================== 5. Instagram's AI label ====================

  for (const value of [false, undefined, null, "yes"]) await test(`Instagram's label reads back as ${value}: the rest is stopped and the owner told`, async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    label = value;
    await cycle(); clock += HOUR; await cycle();
    assert.deepEqual(statuses(i), { youtube: "published", instagram: "published", tiktok: "held", facebook: "held" });
    assert.deepEqual([record(i, "tiktok").status, record(i, "facebook").status], ["held", "held"]);
    assert.equal(calls(/postforme|video_reels/).length, 0);
    assert.equal(alerts(/doesn't show the AI label/), 1);
  });
  await test("Instagram's label can't be read: the owner is told", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    fault = r => (/is_ai_generated/.test(r.url) && r.method === "GET" ? new Response("no", { status: 400 }) : undefined);
    await cycle();
    assert.equal(alerts(/couldn't check Instagram's AI label/), 1);
    assert.equal(statuses(i).facebook, "published");
  });

  // ==================== 6. holds and pulls ====================

  const tap = (data: string) => updates.push({ update_id: 1, callback_query: { id: "q", data, message: { message_id: 1, chat: { id: 42 } } } });
  const labelled = (want: string, i: Item) => async (args: string[]) =>
    args[1] === "list" ? JSON.stringify(args.includes(want) ? [{ number: 5, body: `<!-- informed-item:${i.date}/${i.id} -->` }] : []) : "";

  await test("the editor, an approved label and Telegram's Approve can't release a held item", async () => {
    const i = make("short", { slot: at(0) }); i.status = "held"; for (const p of i.posts) p.status = "held"; start([i]);
    await assert.rejects(editorDecision(copy(i)), /isn't allowed for flat-space/);
    for (const decision of ["publish", "drop"] as const) {
      const it = copy(i);
      assert.throws(() => applyDecision(it, { decision, reason: "", risk: "low" }), /isn't allowed for flat-space/);
      assert.deepEqual(it, i);
    }
    await assert.rejects(syncReviews(labelled("approved", i)), /can't approve it/); // the Telegram button calls this too, and shows its error
    await assert.rejects(publishNow(`${DAY}/${i.id}`, []), /the item is held/);
    assert.deepEqual(JSON.parse(readFileSync(itemFile(i), "utf8")), i, "nothing changed");
    await cycle(); await watchdog(true);
    assert.deepEqual(changes(), []);
    assert.equal(onMain(itemFile(i)).status, "held");
  });

  for (const [name, how] of [
    ["Telegram's Pull button", async (i: Item) => { tap(`pull:${DAY}/${i.id}`); await pollTelegram(0); }],
    ["Telegram's veto button", async (i: Item) => { tap(`veto:${DAY}/${i.id}`); await pollTelegram(0); }],
    ["a rejected label", (i: Item) => syncReviews(labelled("rejected", i))],
    ["a hold in its JSON", async (i: Item) => editMain({ [itemFile(i)]: { ...onMain(itemFile(i)), status: "held" } })],
    ["a check that's no longer a PASS", async (i: Item) => { const it = onMain(itemFile(i)); it.release.checks.medical.result = "FAIL"; editMain({ [itemFile(i)]: it }); }],
  ] as [string, (i: Item) => Promise<unknown>][]) await test(`pulled by ${name}: YouTube goes private, nothing else posts, and it stays that way`, async () => {
    const i = make("short"); start([i]);
    await cycle();
    assert.equal(videos.YT1.publishAt, i.posts[0].slot);
    pull(); await how(i);
    assert.deepEqual(calls(/^PUT .*part=status/), [], "only the publisher makes it private");
    reqs = [];
    await cycle(); await cycle();
    assert.deepEqual(changes().map(r => `${r.method} ${r.url.split("?")[1]}`), ["PUT part=status"], "one change, and never a delete");
    assert.deepEqual(videos.YT1, { privacyStatus: "private", selfDeclaredMadeForKids: false, embeddable: true, license: "youtube", containsSyntheticMedia: true }, "private, no publish time, AI label kept");
    assert.deepEqual(statuses(i), { youtube: "held", instagram: "held", tiktok: "held", facebook: "held" });
    assert.ok(onMain(pullFile(i)) && record(i, "youtube").private_at && onMain(itemFile(i)).status === "held");
    // even if its JSON is later made ready again, at and after its slot
    const it = onMain(itemFile(i)) as Item; it.status = "ready"; for (const p of it.posts) p.status = p.platform === "youtube" ? "scheduled" : "pending";
    it.release!.checks.medical.result = "PASS";
    editMain({ [itemFile(i)]: it });
    reqs = []; clock = Date.parse(i.posts[0].slot) + HOUR;
    const realNow = Date.now; Date.now = () => clock;
    try { await cycle(); await watchdog(true); await cycle(); } finally { Date.now = realNow; }
    assert.deepEqual(changes(), []);
    assert.equal(videos.YT1.privacyStatus, "private");
    await assert.rejects(publishNow(`${DAY}/${i.id}`, []), /pulled/);
  });

  await test("the owner pauses flat-space: a booked YouTube video is pulled, but a damaged setting pulls nothing", async () => {
    const i = make("short"); start([i]);
    await cycle();
    (config as any).paused = { formats: "damaged" };
    await cycle();
    assert.equal(onMain(pullFile(i)), undefined);
    config.paused = { ...baseConfig.paused, formats: ["flat-vector", "flat-space"] };
    await cycle(); await cycle();
    assert.equal(videos.YT1.privacyStatus, "private");
    assert.ok(onMain(pullFile(i)));
  });

  await test("a booked video isn't pulled because a hash no longer matches, only blocked and reported", async () => {
    const i = make("short"); start([i]);
    await cycle();
    const it = onMain(itemFile(i)); it.package.social.tiktok_caption += "!"; editMain({ [itemFile(i)]: it });
    clock = Date.parse(i.posts[0].slot) - HOUR; reqs = [];
    await cycle();
    assert.deepEqual([changes(), onMain(pullFile(i)), alerts(/still booked/)], [[], undefined, 1]);
    clock = Date.parse(i.posts[0].slot);
    await cycle();
    assert.deepEqual(changes(), []);
  });

  await test("YouTube can't be made private: a loud alert, and it keeps trying until YouTube says it's private", async () => {
    const i = make("short"); start([i]);
    await cycle();
    await pullItem(i, "owner");
    fault = r => (r.method === "PUT" && /part=status/.test(r.url) ? new Response("no", { status: 403 }) : undefined);
    await cycle();
    fault = r => (r.method === "PUT" && /part=status/.test(r.url) ? ok({}) : undefined); // it says yes, but changes nothing
    clock += 60_000;
    await cycle();
    assert.equal(record(i, "youtube").private_at, undefined);
    assert.equal(alerts(/could NOT be made private/), 1, "and again every hour, not every minute");
    clock += HOUR;
    await cycle();
    assert.equal(alerts(/could NOT be made private/), 2);
    fault = () => undefined; clock += 16 * 60_000;
    await cycle();
    assert.equal(videos.YT1.privacyStatus, "private");
    assert.ok(record(i, "youtube").private_at);
  });

  await test("a pull before anything is sent, a pull that can't be pushed, and one with an unknown YouTube id", async () => {
    const i = make("short"); start([i]);
    await pullItem(i, "owner"); await cycle();
    assert.deepEqual([changes(), new Set(Object.values(statuses(i)))], [[], new Set(["held"])]);

    const b = make("short", { slot: at(0) }); start([b]);
    flatDeps.push = () => Promise.reject(new Error("main can't be reached"));
    tap(`pull:${DAY}/${b.id}`); await pollTelegram(0);
    assert.ok(alerts(/NOT pulled yet/) === 1 && alerts(/isn't on main yet/) === 1);
    assert.equal(calls(/editMessageReplyMarkup/).length, 0, "the button stays, so the owner can press it again");
    flatDeps.push = pushToMain;
    await publishDue();
    assert.deepEqual(changes(), [], "this run already stops");

    const c = make("short"); c.posts[0].status = "unclear"; start([c]);
    await pullItem(c, "owner"); await cycle();
    assert.equal(alerts(/has no id/), 1);
    await assert.rejects(pullItem({ date: "..", id: "x" }, "owner"), /not a flat-space item/);
  });

  await test("the watchdog only reports a flat-space video that isn't public, and never retries a post", async () => {
    const i = make("long", { slot: at(-1) }); Object.assign(i.posts[0], { status: "scheduled", remote_id: "YT1" });
    const f = make("short", { slot: at(-1), posts: ["facebook:reel"] }); Object.assign(f.posts[0], { status: "failed", error: "HTTP 503", attempts: 3 });
    for (const st of [{ privacyStatus: "private" }, { privacyStatus: "private", uploadStatus: "failed" }, { privacyStatus: "public", uploadStatus: "uploaded" }]) {
      start([i, f]);
      videos.YT1 = st;
      await watchdog(true); await watchdog(true);
      assert.deepEqual(changes(), []);
      assert.equal(alerts(/should be public by now/), 1);
      assert.equal(git(work, "status", "--porcelain", "data/queue"), "", "no item is changed");
    }
  });

  // ==================== 7. every other way in ====================

  await test("repairs refuse a valid flat-space item before they change anything", async () => {
    const i = make("short"); start([i]);
    for (const platform of ["youtube", "facebook"] as const) {
      const did: string[] = [];
      await assert.rejects(deleteAndRepost("x", platform, {
        load: () => copy(i), save: () => { did.push("save"); }, remove: async () => did.push("remove"), publish: async () => did.push("publish"), reset: () => ({ status: "pending" }),
      }), /isn't allowed for flat-space/);
      assert.deepEqual(did, []);
    }
    const old = { ...copy(i), kind: "carousel", format: undefined, release: undefined, media: {}, posts: [{ platform: "facebook", format: "post", status: "unclear", slot: at(0) }] } as unknown as Item;
    await assert.rejects(deleteAndRepost("x", "facebook", { load: () => old, save: () => assert.fail(), remove: async () => assert.fail(), publish: async () => assert.fail(), reset: () => ({}) }), /can't be posted again/);
  });

  await test("the real commands: repairs, remakes and publish-now", () => {
    const i = make("short"); Object.assign(i.posts[0], { status: "scheduled", remote_id: "YT1" }); Object.assign(i.posts[3], { status: "published", remote_id: "FB1" });
    const labelOnly = make("short", { slot: at(0) }); delete labelOnly.release;
    start([i, labelOnly]);
    const ref = `${DAY}/${i.id}`, before = readFileSync(itemFile(i), "utf8");
    for (const args of [["youtube-replace", ref], ["facebook-repost", ref], ["youtube-fix-description", ref], ["remake", ref], ["publish-now", `${DAY}/${labelOnly.id}`], ["publish-now", `${DAY}/${i.id.split("-")[0]}`]]) {
      const r = cli(...args);
      assert.notEqual(r.code, 0, `${args[0]} must fail\n${r.text.slice(-400)}`);
      assert.deepEqual(r.requests, [], args.join(" "));
      assert.equal(readFileSync(itemFile(i), "utf8"), before, args[0]);
      assert.match(r.text, /flat-space|release is missing|not found/);
    }
    const now = cli("publish-now", ref, "--platforms", "instagram");
    assert.deepEqual([now.code, now.requests], [0, []], "publish-now can't post before the slot");
    assert.equal(git(work, "status", "--porcelain", "data/queue"), "");
  });

  await test("youtube-unschedule pulls a flat-space item for good", () => {
    const i = make("short"); Object.assign(i.posts[0], { status: "scheduled", remote_id: "YT1" }); start([i]);
    const r = cli("youtube-unschedule", `${DAY}/${i.id}`);
    assert.equal(r.code, 0, r.text.slice(-800));
    assert.deepEqual(r.requests.filter(q => !/^GET|token/.test(q)).map(q => [/^PUT .*youtube\/v3\/videos/.test(q), /"privacyStatus":"private"/.test(q), /"containsSyntheticMedia":true/.test(q)]), [[true, true, true]]);
    assert.ok(onMain(pullFile(i)) && record(i, "youtube").private_at);
    assert.deepEqual(new Set(Object.values(statuses(i))), new Set(["held"]));
  });

  await test("release-preview prints the hashes offline and changes nothing", () => {
    const i = make("short", { cover: true }), file = join(base, "draft.json");
    start([]);
    const want = i.release!.posts;
    for (const ready of [true, false]) {
      if (!ready) i.release!.posts = {};
      writeFileSync(file, text(i));
      const r = cli("release-preview", file), out = JSON.parse(r.stdout);
      assert.deepEqual([r.code, r.requests, out.ready, out.posts], [0, [], ready, want]);
      assert.equal(readFileSync(file, "utf8"), text(i));
      assert.equal(out.sends["instagram:reel"].instagram.caption, "Instagram text");
      assert.equal(out.files.coverOnMediaBranch, `covers/${DAY}/${i.id}-cover.jpg`);
    }
  });

  await test("daily production can't reuse an ID, overwrite an item, or make flat-space, Shorts or long videos", () => {
    const i = make("short"); start([i]);
    const piece = i.id.split("-")[0];
    assert.match(piece, PIECE_ID);
    assert.deepEqual(flatIds(DAY), [piece]);
    assert.deepEqual(flatIds(addDays(DAY, 1)), [], "a day with no items, and no plan.json, is fine");
    const pieces = assignIds(Array.from({ length: 3 }, () => ({ id: "", kind: "short" as const })), ["S1", "S3"]);
    assert.deepEqual(pieces.map(p => p.id), ["S2", "S4", "S5"]);
    assert.deepEqual([canProduce("short"), canProduce("long"), canProduce("carousel")], [false, false, true], "the real settings");
    for (const kind of ["short", "long"]) {
      const r = cli("produce", kind, kind === "short" ? "S1" : "L1", "--date", DAY);
      assert.notEqual(r.code, 0); assert.match(r.text, /is paused, so nothing was made/); assert.deepEqual(r.requests, []);
    }
    // an old-format item with the same id, and a new one labelled flat-space
    const same = { ...copy(i), format: undefined, release: undefined, package: { title: "overwritten" } }, made = make("long");
    write(join(work, "out", DAY, i.id, "item.json"), text(same));
    write(join(work, "out", DAY, i.id, "final", `${i.id}.mp4`), "replacement");
    write(join(work, "out", DAY, made.id, "item.json"), text(made));
    const before = readFileSync(itemFile(i), "utf8"), r = cli("finalize", "--date", DAY);
    assert.equal(r.code, 0, r.text.slice(-800));
    assert.equal((r.text.match(/skipped: flat-space items don't come from this pipeline/g) ?? []).length, 2);
    assert.deepEqual([r.requests, readFileSync(itemFile(i), "utf8") === before, existsSync(itemFile(made))], [[], true, false]);
    const dog = readFileSync(join(REPO, "src", "ops", "watchdog.ts"), "utf8");
    assert.ok(dog.includes('i.kind === "long" && !isTestHold(i) && !isFlat(i)') && dog.includes('dropped: i.status !== "ready" && !isFlat(i)'), "a flat-space item never orders a replacement");
  });

  await test("carousels still post, flat-vector stays paused, and a damaged flat-space item stops neither", async () => {
    const good = make("short", { posts: ["youtube:short"] });
    const carousel = {
      id: "C1-made-up", date: DAY, kind: "carousel", status: "ready", created_at: at(-1), plan: { id: "C1", kind: "carousel", topic: "t", working_title: "t" }, media: { slides: ["a.jpg", "b.jpg"] },
      image_urls: ["https://example.invalid/a.jpg", "https://example.invalid/b.jpg"], package: { title: "t", social: { instagram_caption: "Carousel text" } },
      posts: [{ platform: "instagram", format: "carousel", slotKey: "carousel", slot: at(-0.5), status: "pending", attempts: 0 }],
    } as unknown as Item;
    const old = { ...copy(good), id: "S97-old-format", format: undefined, release: undefined, posts: good.posts.map(p => ({ ...p, slot: at(-0.5) })) } as unknown as Item;
    const damaged = { id: "S96-damaged", date: DAY, kind: "short", format: "flat-space", posts: [null], release: 5 } as unknown as Item;
    start([good, carousel, old, damaged]);
    checkClaims = false; // a carousel has no claim
    await cycle();
    assert.equal(JSON.parse(readFileSync(itemFile(carousel), "utf8")).posts[0].status, "published");
    assert.equal(calls(/^POST .*\/fake\/media$/).filter(r => r.body.media_type === "CAROUSEL").length, 1);
    assert.equal(statuses(good).youtube, "scheduled");
    assert.deepEqual([statuses(old).youtube, calls(/^POST .*upload\/youtube/).length], ["pending", 1]);
    assert.ok(alerts(/S96-damaged/) >= 1);
  });

  // enforcePull alone never touches an item that's fine
  await test("enforcing a pull on an item that isn't pulled does nothing to its video", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    await cycle(); pull(); reqs = [];
    await enforcePull(local(i));
    assert.deepEqual(changes(), []);
  });

  console.log(`flat-release-selftest: ${only ? `only "${only}":` : "all"} ${passed.length} tests passed (${faults.length} planted record and text faults, ${steps.length + 1} errors after the claim, all requests faked)`);
} finally {
  process.chdir(REPO);
  try {
    for (const f of readdirSync(base, { recursive: true }) as string[]) if (f.includes("objects")) chmodSync(join(base, f), 0o700); // git makes these read-only
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  } catch (e) { console.error(`couldn't delete ${base}: ${(e as Error).message}`); }
}
