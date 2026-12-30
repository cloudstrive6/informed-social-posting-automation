/**
 * The flat-space posting check, from release record to pull: npx tsx scripts/flat-release-selftest.ts
 *
 * Runs the real publisher in a temporary shallow clone whose "GitHub" is a local bare repo. Keys are fake. Every request
 * goes to a fake (one it doesn't know fails the test), sockets are blocked, and gh and Claude can't sign in. Each request
 * that could create a post also checks that its claim is already on main. All items here are made up.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ContentItem, PostTarget } from "../src/lib/items.js";

// ---------- a safe place: temporary folders, fake keys, no network ----------

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Delete a test folder. Git makes its object files read-only, and Windows can refuse for a moment, so it tries for a while. */
function removeTree(dir: string) {
  for (const f of readdirSync(dir, { recursive: true }) as string[]) if (f.includes("objects")) try { chmodSync(join(dir, f), 0o700); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
}
const TSX = import.meta.resolve("tsx");
const MARK = ".flat-release-selftest", TEMP_ROOT = tmpdir();
// Windows can refuse to delete a folder for a while (a virus scan, a git process ending): a later run finishes the job.
// Only folders this test marked, and only ones over 2 hours old, so a run still going is never touched.
for (const d of readdirSync(TEMP_ROOT).filter(d => d.startsWith("informed-flat-"))) {
  try { if (existsSync(join(TEMP_ROOT, d, MARK)) && Date.now() - statSync(join(TEMP_ROOT, d, MARK)).mtimeMs > 2 * 3600_000) removeTree(join(TEMP_ROOT, d)); } catch { /* next time */ }
}
const base = mkdtempSync(join(TEMP_ROOT, "informed-flat-"));
writeFileSync(join(base, MARK), "made by scripts/flat-release-selftest.ts\n");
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
// the owner's real automation switch is only read here; every test starts with it off and turns it on itself
const realSwitch = baseConfig.flatSpace.automationMayApprove; baseConfig.flatSpace.automationMayApprove = false;
// the same for hero-diorama: every test starts with it switched off, whatever the live settings say
baseConfig.paused.approvedFormats = (baseConfig.paused.approvedFormats ?? []).filter((f: string) => f !== "hero-diorama"); delete baseConfig.heroDiorama;
cpSync(join(REPO, "config"), join(seed, "config"), { recursive: true });
git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "start"); git(seed, "push", "-q", "origin", "main", "main:media");
git(base, "clone", "-q", "--depth", "1", pathToFileURL(bare).href, work);
process.chdir(work); // before the imports: the code works in the current folder

const { config } = await import("../src/lib/config.js");
const { isFlat, recordFile, pullFile, itemFile, validRef } = await import("../src/lib/flat.js");
const { loadItems } = await import("../src/lib/items.js");
const { canProduce, isPaused } = await import("../src/lib/pause.js");
const { addDays, localDate } = await import("../src/lib/time.js");
const { buildPost, lengthProblems, postHashes, releaseProblems, sha256, slotProblems } = await import("../src/publish/release.js");
const { flatDeps, holdPosts, privatePulled, pullItem, sendFlat } = await import("../src/publish/flatSpace.js");
const { coverUrl, publishCover } = await import("../src/publish/storage.js");
const { pushToMain } = await import("../src/publish/pushMain.js");
const { publishDue, publishNow, publishOne, spaceOut } = await import("../src/publish/publisher.js");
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

interface Req { method: string; url: string; body: any; raw?: Buffer; auth?: string | null }
let reqs: Req[] = [], told: string[] = [], buttons: string[] = [], updates: any[] = [], broken: string[] = [];
let served = new Map<string, Buffer>(), videos: Record<string, any> = {}, label: unknown = true, checkClaims = true;
/** planted fault: answers a request instead of the fake platform */
let fault: (r: Req) => Response | undefined = () => undefined;
const ok = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers });
const down = () => new Response("down", { status: 503 });
const onMain = (path: string): any => { try { return JSON.parse(git(bare, "show", `main:${path}`)); } catch { return undefined; } };
/** Storing TikTok's file with Post for Me: these two calls create no post, so they may come before the claim. */
const stores = (r: Req) => /^https:\/\/api\.postforme\.dev\/v1\/media\/create-upload-url$|^https:\/\/pfm\.test\/put$/.test(r.url);
/** requests that could create or change something on a platform */
const changes = () => reqs.filter(r => r.method !== "GET" && !stores(r) && !/oauth2\.googleapis\.com|api\.telegram\.org/.test(r.url));
const calls = (re: RegExp) => reqs.filter(r => re.test(`${r.method} ${r.url}`));
/**
 * Each platform refuses a request without its sign-in (HTTP 401), as the real one would. The keys are all "fake".
 * Presigned upload addresses and public file downloads need none, as in real life.
 */
function signInProblem(r: Req): string | undefined {
  const u = r.url, bearer = r.auth === "Bearer fake";
  if (/oauth2\.googleapis\.com/.test(u)) return undefined; // the sign-in itself
  if (/googleapis\.com\/(youtube|upload\/youtube)\/|\/\/upload\.test\//.test(u)) return bearer ? undefined : "YouTube";
  if (/graph\.facebook\.com\//.test(u)) return /[?&]access_token=fake(&|$)/.test(u) || r.body?.access_token === "fake" ? undefined : "Meta Graph";
  if (/rupload\.test\//.test(u)) return r.auth === "OAuth fake" ? undefined : "Facebook upload";
  if (/api\.postforme\.dev\//.test(u)) return bearer ? undefined : "Post for Me";
  if (/api\.telegram\.org\//.test(u)) return u.includes("/botfake/") ? undefined : "Telegram";
  return undefined;
}
const PLATFORM: [RegExp, string][] = [[/upload\/youtube\/v3\/videos|\/\/upload\.test/, "youtube"], [/\/fake\/media/, "instagram"], [/video_reels|rupload\.test/, "facebook"], [/postforme|pfm\.test/, "tiktok"]];

globalThis.fetch = (async (input: any, init: any = {}) => {
  const b = init.body, r: Req = { method: init.method ?? "GET", url: String(input), body: undefined };
  if (b instanceof URLSearchParams) r.body = Object.fromEntries(b);
  else if (typeof b === "string") r.body = JSON.parse(b);
  else if (b instanceof Uint8Array) r.raw = Buffer.from(b);
  else if (b instanceof FormData) r.body = Object.fromEntries([...b].filter(([, v]) => typeof v === "string"));
  r.auth = new Headers(init.headers ?? {}).get("authorization");
  reqs.push(r);
  const unsigned = signInProblem(r);
  if (unsigned) { broken.push(`${r.method} ${r.url.split("?")[0].slice(0, 80)} without ${unsigned}'s sign-in`); return new Response('{"error":{"code":401}}', { status: 401 }); }
  // TikTok's file goes to Post for Me's storage first, which is on no account and creates no post
  const platform = r.method !== "GET" && !stores(r) && PLATFORM.find(([re]) => re.test(r.url))?.[1];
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
  if (is(/postforme.*social-post-results/)) return ok({ data: [{ post_id: "PFM1", social_account_id: "acct", success: true, platform_data: { id: "TT1" } }] });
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
  const slot = o.slot ?? at(5); // worked out once: the clock can move on between two posts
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
    posts: (o.posts ?? (kind === "short" ? SHORT : ["youtube:long"])).map(p => ({ platform: p.split(":")[0], format: p.split(":")[1], slotKey: kind, slot, status: "pending", attempts: 0 })),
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
/** Private with no publish time. A booked video is already "private", so that alone proves nothing. */
const assertUnbooked = (name = "") => assert.deepEqual([videos.YT1.privacyStatus, videos.YT1.publishAt], ["private", undefined], name);
const passed: string[] = [];
/** `npx tsx scripts/flat-release-selftest.ts pull` runs only the tests with "pull" in their name; `2/4` runs the second of four equal parts. */
const only = process.argv[2] ?? "";
const part = /^([1-9]\d*)\/([1-9]\d*)$/.exec(only);
if (part && Number(part[1]) > Number(part[2])) throw new Error(`there is no part ${only}`);
let seen = 0;
/** every test still runs after a failure, and all the failures are listed at the end */
const failed: string[] = [];
/** `after`: it uses what the test before it made, so both run in the same part */
async function test(name: string, fn: () => unknown, after = false) {
  if (part ? (after ? seen - 1 : seen++) % Number(part[2]) !== Number(part[1]) - 1 : !name.includes(only)) return;
  const { log, warn, error } = console, out: string[] = [];
  console.log = console.warn = console.error = (...a: unknown[]) => { out.push(a.join(" ")); };
  try { await fn(); assert.deepEqual(broken, []); assert.deepEqual(told.filter(t => /nothing (else )?(will|can) post\b(?! from it while)/i.test(t)), [], "a message promises too much"); passed.push(name); }
  catch (e) { failed.push(`${name}: ${(e as Error).message}\n${(e as Error).stack?.split("\n").filter(l => l.includes("selftest")).slice(0, 3).join("\n")}\n--- log\n${out.slice(-12).join("\n")}`); }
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
  // like YouTube, refuse a call without its sign-in, and log it so the test sees it
  if (u.includes("googleapis.com/youtube") && new Headers(init?.headers ?? {}).get("authorization") !== "Bearer fake") { appendFileSync(process.env.FAKE_LOG, "NO SIGN-IN " + m + " " + u.split("?")[0] + "\\n"); return new Response("{}", { status: 401 }); }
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
  const requests = readFileSync(logFile, "utf8").split("\n").filter(Boolean);
  broken.push(...requests.filter(q => q.startsWith("NO SIGN-IN")));
  return { code: r.status, stdout: r.stdout, text: r.stdout + r.stderr, requests };
}

try {
  // ==================== 1. the release record ====================

  await test("valid items pass", () => {
    start([]);
    const tags30 = make("short"); tags30.package.social!.instagram_caption = Array.from({ length: 30 }, (_, n) => `#tag${n}`).join(" ");
    assert.deepEqual(releaseProblems(sign(tags30)), []);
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
    ["approved by something that is neither the owner nor the automation", i => { rel(i).approved.by = "bot"; }, /not approved by the owner/], // the switch itself has its own test below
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
      ["6 hashtags on Instagram", (i: Item) => { i.package.social!.instagram_caption = Array.from({ length: 6 }, (_, n) => `#tag${n}`).join(" "); }, /5 hashtags at most/],
      ["6 hashtags on TikTok", (i: Item) => { i.package.social!.tiktok_caption = "#a #b #c #d #e #f"; }, /5 hashtags at most/],
      ["half an emoji in a caption", (i: Item) => { i.package.social!.instagram_caption = "hi " + String.fromCharCode(0xd83d); }, /half of an emoji/],
      ["half an emoji in a tag", (i: Item) => { i.package.tags = ["hi " + String.fromCharCode(0xde00)]; }, /would change the tags/],
      ["a number as the working_title", (i: Item) => { i.plan.working_title = 123 as any; }, /plan needs/],
      ["an object as the topic", (i: Item) => { i.plan.topic = {} as any; }, /plan needs/],
      ["an empty working_title", (i: Item) => { i.plan.working_title = " "; }, /plan needs/],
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
  }, true);

  await test("the automation switch is off unless it's exactly true", () => {
    for (const flatSpace of [undefined, null, {}, [], "on", { automationMayApprove: "true" }, { automationMayApprove: 1 }, { automationMayApprove: null }, { automationMayApprove: false }]) {
      start([], { flatSpace });
      const i = make("short"); rel(i).approved.by = "automation";
      assert.equal(isPaused(i), true, JSON.stringify(flatSpace));
    }
    start([], { flatSpace: { automationMayApprove: true } });
    const i = make("short"); rel(i).approved.by = "automation";
    assert.equal(isPaused(i), false);
    assert.equal(typeof realSwitch, "boolean", "the owner's real switch is exactly true or false");
  });

  await test("a valid record isn't enough if the format is paused, not approved, or the setting is damaged", () => {
    for (const paused of [undefined, null, {}, { formats: "x" }, { formats: [], approvedFormats: [] }, { formats: ["flat-space"], approvedFormats: ["flat-space"] }, { formats: [] }]) {
      start([], { paused });
      assert.equal(isPaused(make("short")), true, JSON.stringify(paused));
    }
  });

  const hero = (edit: (i: Item) => void = () => {}) => { const i = make("short"); i.format = "hero-diorama"; sign(i); (i.release as any).format = "hero-diorama"; edit(i); return i; };
  const heroApproved = { ...baseConfig.paused, approvedFormats: [...(baseConfig.paused.approvedFormats ?? []), "hero-diorama"] as string[] };
  await test("hero-diorama: the same full record is needed, and only that format's own approval lets it post", () => {
    const P = baseConfig.paused, both = heroApproved.approvedFormats;
    start([]);
    assert.deepEqual(releaseProblems(hero()), [], "the record is judged the same way");
    assert.equal(isPaused(hero()), true, "flat-space's approval doesn't cover it");
    start([], { paused: { ...P, approvedFormats: both } });
    assert.equal(isPaused(hero()), false, "approved by name, with a full record");
    assert.equal(isPaused(make("short")), false, "flat-space is unchanged");
    const bare = hero(); delete bare.release;
    assert.equal(isPaused(bare), true, "the label alone posts nothing");
    assert.match(releaseProblems(bare).join(), /release is missing/);
    const noCheck = hero(); (noCheck.release as any).checks.medical.result = "FIX";
    assert.equal(isPaused(noCheck), true, "a check that isn't a PASS");
    const unnamed = hero(); delete (unnamed.release as any).format;
    assert.match(releaseProblems(unnamed).join(), /record is for another format/, "a hero record must name its format");
    const asFlat = hero(); asFlat.format = "flat-space";
    assert.match(releaseProblems(asFlat).join(), /record is for another format/, "a hero record can't post under the flat-space label");
    assert.equal(isPaused(asFlat), true);
    const named = make("short"); (named.release as any).format = "flat-space";
    assert.match(releaseProblems(named).join(), /record is for another format/, "flat-space records stay as they were");
    // automation: each format has its own switch
    const auto = (i: Item) => { (i.release as any).approved.by = "automation"; return i; };
    for (const heroDiorama of [undefined, null, {}, "on", { automationMayApprove: "true" }, { automationMayApprove: false }]) {
      start([], { paused: { ...P, approvedFormats: both }, flatSpace: { automationMayApprove: true }, heroDiorama });
      assert.equal(isPaused(auto(hero())), true, `flat-space's switch doesn't cover it: ${JSON.stringify(heroDiorama)}`);
      assert.equal(isPaused(auto(make("short"))), false);
    }
    start([], { paused: { ...P, approvedFormats: both }, flatSpace: { automationMayApprove: false }, heroDiorama: { automationMayApprove: true } });
    assert.equal(isPaused(auto(hero())), false);
    assert.equal(isPaused(auto(make("short"))), true, "its switch doesn't cover flat-space");
    start([], { paused: { ...P, approvedFormats: both } });
    for (const f of ["hero-diorama ", "Hero-Diorama", "hero", "hero_diorama"]) {
      const i = hero(); i.format = f;
      assert.match(releaseProblems(i).join(), /format must be exactly/, f);
      assert.equal(isPaused(i), true, f);
    }
    start([], { paused: { ...P, formats: [...P.formats, "hero-diorama"], approvedFormats: both } });
    assert.equal(isPaused(hero()), true, "paused by name");
    assert.equal(isPaused(make("short")), false, "pausing it leaves flat-space alone");
    start([], { paused: { ...P, formats: [...P.formats, "flat-space"], approvedFormats: both } });
    assert.equal(isPaused(hero()), false, "pausing flat-space leaves it alone");
    assert.equal(isPaused(make("short")), true);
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
      external_id: "informed-tiktok-" + record(i, "tiktok").claim,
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
    const before = at(-1), old = make("short", { slot: before });
    for (const p of old.posts) Object.assign(p, { status: "published", published_at: before });
    const a = make("short", { slot: at(1) }), b = make("short", { slot: at(1.5) });
    start([old, a, b]);
    await cycle();
    const [x, y] = [a, b].map(i => onMain(itemFile(i)) as Item);
    for (const i of [x, y]) assert.equal(new Set(i.posts.map(p => p.slot)).size, 1, "every platform moves together");
    const gap = 4 * HOUR - 60_000;
    assert.equal(Date.parse(x.posts[0].slot), Date.parse(before) + gap);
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
  for (const mode of ["lost reply", "late result", "wrong account", "two matches", "connection refused", "reset without receipt"]) {
    await test(`TikTok recovery: ${mode}`, async () => {
      const i = make("short", { posts: ["tiktok:short"], slot: at(0) });
      start([i]);
      let creates = 0;
      let available = mode !== "late result";
      fault = r => {
        if (r.method === "POST" && r.url.endsWith("/social-posts")) {
          creates++;
          assert.equal(r.body.external_id, "informed-tiktok-" + record(i, "tiktok").claim);
          if (mode === "connection refused" && creates > 1) return;
          const code = mode === "connection refused" ? "ECONNREFUSED" : "ECONNRESET";
          throw Object.assign(new Error("fetch failed"), { cause: { code } });
        }
        if (r.url.includes("/social-posts?external_id=")) {
          if (!available || mode === "reset without receipt") return ok({ data: [] });
          const post = { external_id: "informed-tiktok-" + record(i, "tiktok").claim, id: "PFM1",
            caption: "TikTok text", social_accounts: [{ id: mode === "wrong account" ? "other" : "acct" }] };
          return ok({ data: mode === "two matches" ? [post, post] : [post] });
        }
      };
      await cycle();
      if (!available) assert.equal(statuses(i).tiktok, "unclear");
      available = true;
      clock += HOUR;
      await cycle();
      await cycle();
      assert.equal(creates, mode === "connection refused" ? 2 : 1);
      const success = ["lost reply", "late result", "connection refused"].includes(mode);
      assert.equal(statuses(i).tiktok, success ? "published" : "unclear");
      assert.equal(record(i, "tiktok").remote_id, success ? "TT1" : undefined);
    });
  }

  // TikTok's file goes up before the claim: a stored file is no post, so a failure there waits and is tried again
  for (const [name, re, answer] of [
    ["upload address call fails", /create-upload-url/, down], ["upload address is missing", /create-upload-url/, () => ok({})],
    ["upload fails", /pfm\.test\/put/, down], ["upload is refused", /pfm\.test\/put/, () => new Response("no", { status: 403 })],
  ] as [string, RegExp, () => Response][]) await test(`before the claim, TikTok's ${name}: nothing is posted, it waits, then posts once`, async () => {
    const i = make("short", { posts: ["tiktok:short"], slot: at(0) }); start([i]);
    fault = r => (re.test(`${r.method} ${r.url}`) ? answer() : undefined);
    await cycle();
    assert.equal(statuses(i).tiktok, "pending"); assert.equal(record(i, "tiktok"), undefined, "no claim");
    assert.equal(calls(/^POST .*\/social-posts$/).length, 0);
    fault = () => undefined; clock += 6 * 60_000;
    await cycle(); clock += HOUR; await cycle();
    assert.equal(calls(/^POST .*\/social-posts$/).length, 1, "posted once");
    assert.deepEqual([statuses(i).tiktok, record(i, "tiktok").status], ["published", "published"]);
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
    assert.equal(alerts(/couldn't read Instagram's AI label/), 1);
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
    assertUnbooked();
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
    assertUnbooked();
    assert.ok(onMain(pullFile(i)));
  });

  await test("hero-diorama: not approved, the real publisher sends nothing; approved, it books YouTube", async () => {
    const i = hero(); start([i]);
    await cycle(); clock += 6 * 60_000; await cycle();
    assert.deepEqual(changes().map(r => r.url), [], "flat-space's approval sends nothing for it");
    const j = hero(); start([j], { paused: heroApproved });
    await cycle();
    assert.ok(changes().length > 0 && onMain(recordFile(j, "youtube"))?.remote_id, "booked once it's approved by name");
  });

  await test("pausing one release format pulls only its own booked video, even when the label was lost", async () => {
    const off = (f: string) => ({ ...heroApproved, formats: [...heroApproved.formats, f] });
    const run = async (i: Item, paused: object, lose: boolean | string = false) => {
      start([i], { paused: heroApproved });
      await cycle();
      assert.ok(onMain(recordFile(i, "youtube"))?.remote_id, "booked first");
      if (lose) { const it = onMain(itemFile(i)); if (typeof lose === "string") it.format = lose; else delete it.format; editMain({ [itemFile(i)]: it }); }
      config.paused = paused as typeof config.paused;
      editMain({ "config/channel.json": { ...baseConfig, paused } });
      await cycle(); await cycle();
      return !!onMain(pullFile(i));
    };
    assert.equal(await run(hero(), off("hero-diorama")), true, "hero paused: its booked video is pulled");
    assert.equal(await run(hero(), off("flat-space")), false, "flat-space paused: hero stays booked");
    assert.equal(await run(make("short"), off("hero-diorama")), false, "hero paused: flat-space stays booked");
    assert.equal(await run(make("short"), off("flat-space")), true, "flat-space paused: pulled, as before");
    assert.equal(await run(hero(), off("hero-diorama"), true), true, "a hero item that lost its label is still pulled when hero is paused");
    assert.equal(await run(hero(), off("flat-space"), true), false, "and stays booked when only flat-space is paused");
    assert.equal(await run(hero(), off("hero-diorama"), "flat-space"), true, "a hero item relabelled flat-space is still pulled when hero is paused");
    assert.equal(await run(make("short"), off("hero-diorama"), true), false, "a flat-space item that lost its label is judged as flat-space, as before");
  });

  await test("flat-space approved by the automation with its switch off: the real publisher sends nothing", async () => {
    const i = make("short"); (i.release as any).approved.by = "automation";
    start([i], { flatSpace: { automationMayApprove: false } });
    await cycle(); clock += 6 * 60_000; await cycle();
    assert.deepEqual(changes().map(r => r.url), []);
    assert.ok(alerts(/can't post/) > 0, "the owner is told why");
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
    assertUnbooked();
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

  // ==================== 8. a missing or damaged queue file can't stop a pull or a hold ====================

  /** Change any file on main as text. undefined deletes it. */
  function rawMain(path: string, data?: string) {
    git(seed, "fetch", "-q", "origin", "main"); git(seed, "reset", "-q", "--hard", "FETCH_HEAD");
    if (data === undefined) rmSync(join(seed, path)); else write(join(seed, path), data);
    git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "raw"); git(seed, "push", "-q", "origin", "HEAD:main");
  }
  const edit = (i: Item, f: (it: any) => void) => { const it = onMain(itemFile(i)); f(it); editMain({ [itemFile(i)]: it }); };
  const OTHER = `data/queue/${DAY}/C9-other.json`;
  /** A Short whose YouTube video is booked. */
  async function bookedShort(): Promise<Item> {
    const i = make("short"); start([i]);
    await cycle();
    assert.equal(videos.YT1.publishAt, i.posts[0].slot);
    pull(); reqs = []; told = [];
    return i;
  }
  const privateCalls = () => calls(/^PUT .*part=status/).length;
  async function assertPulled(i: Item, name = "") {
    for (let n = 0; n < 4; n++) { await cycle(); clock += 60_000; }
    assert.deepEqual([videos.YT1.privacyStatus, videos.YT1.publishAt], ["private", undefined], name);
    assert.ok(onMain(pullFile(i)) && record(i, "youtube").private_at, name);
    assert.deepEqual([changes().length, privateCalls()], [1, 1], `${name}: made private once, and nothing else`);
    assert.equal(alerts(/<b>Pulled<\/b>/), 1, `${name}: the owner is told once`);
    clock = Date.parse(i.posts[0].slot);
    await cycle();
    assert.equal(changes().length, 1, `${name}: nothing posts at the slot`);
  }

  const damage: [string, (i: Item) => void][] = [
    ["its YouTube post was removed", i => edit(i, it => { it.posts.shift(); })],
    ["its posts are [null]", i => edit(i, it => { it.posts = [null]; })],
    ["its posts are missing", i => edit(i, it => { delete it.posts; })],
    ["its queue file was deleted", i => rawMain(itemFile(i))],
    ["its file isn't valid JSON", i => rawMain(itemFile(i), "{<<<<<<< ours")],
    ["its file is empty", i => rawMain(itemFile(i), "")],
    ["its file is null", i => rawMain(itemFile(i), "null")],
    ["its file is {}", i => rawMain(itemFile(i), "{}")],
    ["it lost its format and release", i => edit(i, it => { delete it.format; delete it.release; })],
    ["its id was changed", i => edit(i, it => { it.id = "S1 other"; })],
    ["another file isn't valid JSON", () => rawMain(OTHER, "{<<<")],
    ["another file is empty", () => rawMain(OTHER, "")],
    ["another file is null", () => rawMain(OTHER, "null")],
    ["its YouTube record is damaged", i => rawMain(recordFile(i, "youtube"), "{<<<")],
  ];
  for (const [name, hurt] of damage) await test(`a pull still works when ${name}`, async () => {
    const i = await bookedShort();
    hurt(i); pull();
    tap(`pull:${DAY}/${i.id}`); await pollTelegram(0);
    assert.equal(alerts(/can still go public until it's made private/), 1, "Telegram only promises what's true");
    await assertPulled(i, name);
  });
  await test("a pull still works when the pull file itself is damaged", async () => {
    const i = await bookedShort();
    rawMain(pullFile(i), "{<<<");
    for (let n = 0; n < 2; n++) await cycle();
    assertUnbooked();
    assert.equal(privateCalls(), 1);
  });
  await test("a pull still works when the rest of the publisher fails", async () => {
    const i = await bookedShort();
    await pullItem(i, "owner"); pull();
    config.audience.timezone = "Not/A_Zone"; // everything that works out today's date throws
    await assert.rejects(publishDue(), /time zone/i, "control: the rest of the publisher really fails");
    assert.equal(alerts(/publisher stopped with an error/), 1);
    assertUnbooked();
  });
  await test("YouTube wrongly lists nothing: it's still made private", async () => {
    const i = await bookedShort();
    await pullItem(i, "owner");
    fault = r => (r.method === "GET" && /youtube\/v3\/videos/.test(r.url) ? ok({ items: [] }) : undefined);
    await assertPulled(i);
  });
  await test("a 404 for a video that's still listed: an alert, and it keeps trying", async () => {
    const i = await bookedShort();
    await pullItem(i, "owner");
    fault = r => (r.method === "PUT" && /part=status/.test(r.url) ? new Response("{}", { status: 404 }) : undefined);
    await cycle(); clock += 60_000; await cycle();
    assert.deepEqual([alerts(/could NOT be made private/), record(i, "youtube").private_at, privateCalls()], [1, undefined, 2]);
    fault = () => undefined; clock += 60_000;
    await cycle();
    assertUnbooked();
  });
  await test("a new upload looks missing for a while: it isn't taken for deleted, and ends up private", async () => {
    const i = await bookedShort(), until = clock + 12 * 60_000;
    await pullItem(i, "owner");
    fault = r => (clock < until && /youtube\/v3\/videos/.test(r.url) ? (r.method === "PUT" ? new Response("{}", { status: 404 }) : ok({ items: [] })) : undefined);
    for (let n = 0; n < 20; n++) { await cycle(); clock += 60_000; }
    assert.deepEqual([videos.YT1.privacyStatus, videos.YT1.publishAt, alerts(/<b>Pulled/), alerts(/no longer on YouTube/)], ["private", undefined, 1, 0]);
  });
  await test("the owner already deleted the video in Studio: a few tries, one message, done", async () => {
    const i = await bookedShort();
    await pullItem(i, "owner");
    fault = r => (/youtube\/v3\/videos/.test(r.url) ? (r.method === "PUT" ? new Response("{}", { status: 404 }) : ok({ items: [] })) : undefined);
    for (let n = 0; n < 30; n++) { await cycle(); clock += n < 12 ? 5 * 60_000 : 20 * 60_000; } // 7 hours
    assert.ok(privateCalls() <= 8, `${privateCalls()} write calls`);
    assert.deepEqual([alerts(/no longer on YouTube/), told.length], [1, 1]);
    assert.ok(record(i, "youtube").private_at);
  });

  const holds: [string, (i: Item) => void][] = [
    ["a normal hold after booking", i => edit(i, it => { it.status = "held"; })],
    ["a hold, while another file isn't valid JSON", i => { rawMain(OTHER, "{<<<"); edit(i, it => { it.status = "held"; }); }],
    ["a hold that also removes the YouTube post", i => edit(i, it => { it.status = "held"; it.posts.shift(); })],
    ["a hold that also empties the posts", i => edit(i, it => { it.status = "held"; it.posts = []; })],
    ["a hold with a typo, so the file can't be read", i => rawMain(itemFile(i), text({ ...onMain(itemFile(i)), status: "held" }).replace('"held",', '"held"'))],
    ["a hold that leaves the status out", i => edit(i, it => { delete it.status; })],
    ["deleting the queue file to cancel it", i => rawMain(itemFile(i))],
    ["emptying the queue file to cancel it", i => rawMain(itemFile(i), "")],
  ];
  for (const [name, hold] of holds) await test(`it's pulled after ${name}`, async () => {
    const i = await bookedShort();
    hold(i);
    await assertPulled(i, name);
    assert.equal(alerts(/is being pulled because/), 1, "the owner is told why, once");
  });
  await test("a hold before anything is sent isn't a pull", async () => {
    const i = make("short"); i.status = "held"; start([i]);
    await cycle(); await cycle();
    assert.deepEqual([onMain(pullFile(i)), changes(), new Set(Object.values(statuses(i))), onMain(itemFile(i)).hold_reason], [undefined, [], new Set(["held"]), "Held"]);
  });
  await test("only our own copy of the queue file is missing: not pulled, because main still has it", async () => {
    const i = await bookedShort();
    for (const data of [undefined, "{<<<"]) {
      pull();
      if (data === undefined) rmSync(join(work, itemFile(i))); else write(join(work, itemFile(i)), data);
      await publishDue();
    }
    assert.deepEqual([onMain(pullFile(i)), changes()], [undefined, []]);
    git(work, "checkout", "-q", "--", "data");
  });
  await test("main can't be reached to check a missing file: it's pulled anyway", async () => {
    const i = await bookedShort();
    rawMain(itemFile(i)); pull();
    flatDeps.push = () => Promise.reject(new Error("main can't be reached"));
    await publishDue();
    assertUnbooked();
    assert.equal(alerts(/another post could still start/), 1, "it doesn't promise more than it knows");
  });
  await test("a queue file deleted after the video is public changes nothing", async () => {
    const i = await bookedShort();
    clock = Date.parse(i.posts[0].slot) + HOUR;
    rawMain(itemFile(i));
    await cycle(); await cycle();
    assert.deepEqual([onMain(pullFile(i)), changes()], [undefined, []]);
  });
  await test("held during an upload that never finished, with the YouTube post removed: pulled, and one message about the missing id", async () => {
    const i = make("short"); start([i]);
    editMain({ [recordFile(i, "youtube")]: { claim: "x", at: at(0), status: "sending", slot: i.posts[0].slot }, [itemFile(i)]: { ...i, status: "held", posts: i.posts.slice(1) } });
    for (let n = 0; n < 12; n++) { await cycle(); clock += 2 * HOUR; } // a day
    assert.ok(onMain(pullFile(i)));
    assert.equal(alerts(/has no id in our records/), 1, "one message in a day, not one an hour");
    assert.deepEqual(changes(), []);
  });

  await test("unschedule, veto and a rejected label all work when the queue file is deleted or damaged", async () => {
    for (const data of [undefined, "{<<<"]) {
      const a = await bookedShort();
      rawMain(itemFile(a), data); pull();
      const r = cli("youtube-unschedule", `${DAY}/${a.id}`);
      assert.equal(r.code, 0, r.text.slice(-600));
      assert.equal(r.requests.filter(q => /^PUT .*"privacyStatus":"private"/.test(q)).length, 1);
      assert.ok(onMain(pullFile(a)) && record(a, "youtube").private_at);

      for (const how of [async (i: Item) => { tap(`veto:${DAY}/${i.id}`); await pollTelegram(0); }, (i: Item) => syncReviews(labelled("rejected", i))]) {
        const i = await bookedShort();
        rawMain(itemFile(i), data); pull();
        await how(i);
        assert.ok(onMain(pullFile(i)), "pulled straight away, not only later because its file is missing");
        await assertPulled(i);
      }
    }
  });
  await test("a file that can't be read, with nothing sent yet: pulled, but never reported as stopped", async () => {
    const i = make("short"); start([i]);
    rawMain(itemFile(i), "{<<<"); pull();
    tap(`veto:${DAY}/${i.id}`); await pollTelegram(0);
    assert.deepEqual([alerts(/Can't confirm it's stopped/), alerts(/Pull saved/)], [1, 0]);
    assert.ok(onMain(pullFile(i)));
    for (const label of ["approved", "rejected"]) await assert.rejects(syncReviews(labelled(label, i)), /missing or can't be read/);
    const r = cli("youtube-unschedule", `${DAY}/${i.id}`);
    assert.notEqual(r.code, 0); assert.match(r.text, /isn't confirmed private/);
    // fixed later: it still can't post
    rawMain(itemFile(i), text(i));
    await cycle();
    assert.deepEqual(changes(), []);
  });
  await test("unschedule still works on another format's item that's only partly damaged", () => {
    const old = { id: "S95-old-format", date: DAY, kind: "short", status: "ready", posts: [{ platform: "youtube", format: "short", status: "scheduled", remote_id: "YT9" }] } as unknown as Item;
    start([old]);
    const r = cli("youtube-unschedule", `${DAY}/${old.id}`);
    assert.equal(r.code, 0, r.text.slice(-400));
    assert.equal(r.requests.filter(q => /^PUT .*"id":"YT9","status":\{"privacyStatus":"private","selfDeclaredMadeForKids":false\}/.test(q)).length, 1, "exactly the same request as before");
    assert.equal(onMain(pullFile(old)), undefined);
  });
  await test("one refused decision doesn't lose the others", async () => {
    const i = make("short"), c = { ...copy(i), id: "C1-carousel", kind: "carousel", format: undefined, release: undefined, status: "held", posts: [{ ...i.posts[0], platform: "instagram", format: "carousel", status: "held" }] } as unknown as Item;
    start([i, c]);
    const both = async (args: string[]) => (args[1] === "list" ? JSON.stringify(args.includes("approved") ? [i, c].map((x, n) => ({ number: n, body: `<!-- informed-item:${x.date}/${x.id} -->` })) : []) : "");
    await assert.rejects(syncReviews(both), /can't approve it/);
    assert.equal(JSON.parse(readFileSync(itemFile(c), "utf8")).status, "ready");
    assert.match(readFileSync(join(REPO, ".github", "workflows", "review.yml"), "utf8"), /- if: always\(\)\n {8}run: bash scripts\/commit-data\.sh/, "review.yml saves it even after the refusal");
  });

  await test("damaged queue files can't stop a carousel, the planner or finalize, and each is reported once", async () => {
    const carousel = (id: string) => ({
      id, date: DAY, kind: "carousel", status: "ready", plan: { id: "C1", kind: "carousel", topic: "t", working_title: "t" }, media: { slides: ["a.jpg", "b.jpg"] },
      image_urls: ["https://example.invalid/a.jpg", "https://example.invalid/b.jpg"], package: { title: "t", social: { instagram_caption: "Carousel text" } },
      posts: [{ platform: "instagram", format: "carousel", slotKey: "carousel", slot: at(-0.5), status: "pending", attempts: 0 }],
    });
    start([carousel("C1-due") as unknown as Item]);
    const noPlan = { ...carousel("C2-bad"), plan: undefined }, noSlot = { ...carousel("C3-bad"), posts: [{ platform: "instagram", format: "carousel", status: "published" }] };
    const badFiles = ["{<<<", "", "null", "5", "[]", "{}", '"text"', text({ ...carousel("C4-bad"), posts: [null] }), text(noPlan), text(noSlot), text({ ...carousel("C5-bad"), id: 5 }), text({ format: "flat-space" })];
    git(seed, "fetch", "-q", "origin", "main"); git(seed, "reset", "-q", "--hard", "FETCH_HEAD");
    badFiles.forEach((data, n) => write(join(seed, `data/queue/${DAY}/S${n + 10}-bad.json`), data));
    write(join(seed, `data/queue/${DAY}/C6-damaged.json`), text({ id: "C6-damaged", date: DAY, kind: "carousel", format: "flat-space", posts: [{ platform: "instagram", format: "carousel", status: "published" }] }));
    git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "bad files"); git(seed, "push", "-q", "origin", "HEAD:main");
    checkClaims = false;
    await cycle();
    assert.equal(JSON.parse(readFileSync(itemFile({ date: DAY, id: "C1-due" }), "utf8")).posts[0].status, "published");
    for (let n = 0; n < 5; n++) { clock += HOUR; await publishDue(); }
    assert.equal(calls(/media_publish/).length, 1, "and the carousel posts only once");
    assert.equal(alerts(/can't be read or used/), badFiles.length, "one message for each file, not one for each cycle");
    assert.deepEqual(flatIds(DAY).filter(id => /^S1\d$/.test(id)).length, 10, "the planner doesn't throw, or reuse a damaged file's ID");
    pull();
    write(join(work, "out", DAY, "S10-bad", "item.json"), text(carousel("S10-bad")));
    const r = cli("finalize", "--date", DAY);
    assert.equal(r.code, 0, r.text.slice(-600));
    assert.equal(readFileSync(`data/queue/${DAY}/S10-bad.json`, "utf8"), "{<<<", "finalize doesn't replace a file it can't read");
  });

  // ==================== 9. Instagram's label survives a stopped run ====================

  /** Instagram is out and its result is saved, but a run stopped there. */
  function stoppedAfterInstagram(extra: object = {}): Item {
    const i = make("short", { slot: at(0), posts: SHORT.slice(1) }); start([i]);
    const result = { status: "published", remote_id: "IG1", published_at: at(0), ...extra };
    editMain({
      [recordFile(i, "instagram")]: { claim: "stopped", at: at(0), slot: i.posts[0].slot, ...result },
      [itemFile(i)]: { ...i, posts: i.posts.map(p => (p.platform === "instagram" ? { ...p, ...result, label: undefined } : p)) },
    });
    return i;
  }
  const reads = () => calls(/^GET .*is_ai_generated/).length;
  const othersSent = () => calls(/postforme|video_reels/).filter(r => !stores(r)).length;
  const unreadable = (r: Req) => (r.method === "GET" && /is_ai_generated/.test(r.url) ? new Response("no", { status: 400 }) : undefined);

  for (const value of [false, undefined]) await test(`stopped after Instagram was saved, and its label is ${value}: nothing else is sent`, async () => {
    const i = stoppedAfterInstagram(); label = value;
    await cycle(); clock += HOUR; await cycle();
    assert.deepEqual([othersSent(), statuses(i).tiktok, statuses(i).facebook, record(i, "instagram").label, alerts(/doesn't show the AI label/)], [0, "held", "held", "missing", 1]);
  });
  await test("stopped after the label read as missing: later failed reads can't let anything out", async () => {
    const i = stoppedAfterInstagram({ label: "missing" });
    fault = unreadable;
    await cycle(); clock += HOUR; await cycle();
    assert.deepEqual([othersSent(), statuses(i).tiktok, statuses(i).facebook, alerts(/doesn't show the AI label/)], [0, "held", "held", 1]);
  });
  await test("missing is on main before the second read, and one real answer after that is enough", async () => {
    for (const second of ["true", "error"]) {
      const i = make("short", { slot: at(0) }); start([i]);
      let n = 0;
      fault = r => {
        if (r.method !== "GET" || !/is_ai_generated/.test(r.url)) return undefined;
        if (++n === 1) return ok({});
        if (n === 2) assert.equal(record(i, "instagram").label, "missing", "saved before anything else");
        return second === "true" ? ok({ is_ai_generated: true }) : down();
      };
      await cycle();
      if (second === "true") assert.deepEqual([record(i, "instagram").label, statuses(i).facebook, alerts(/label/)], ["yes", "published", 0], "a slow label isn't a missing one");
      else assert.deepEqual([record(i, "instagram").label, othersSent(), statuses(i).facebook], ["missing", 0, "held"]);
    }
  });
  await test("the stop can't be saved: missing still blocks every claim, and the next run finishes it", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    label = false;
    flatDeps.push = (m, change) => (/flat-space stop/.test(m) ? Promise.reject(new Error("main can't be reached")) : pushToMain(m, change));
    await cycle();
    assert.deepEqual([othersSent(), statuses(i).tiktok], [0, "pending"]);
    flatDeps.push = pushToMain; fault = unreadable; clock += 6 * 60_000;
    await cycle();
    assert.deepEqual([othersSent(), statuses(i).tiktok, statuses(i).facebook], [0, "held", "held"]);
  });
  await test("it can't be read: the others post, there's one message, and it keeps reading until there's an answer", async () => {
    for (const answer of [true, false]) {
      const i = make("short", { slot: at(0) }); start([i]);
      fault = unreadable;
      for (let n = 0; n < 12; n++) { await cycle(); clock += 10 * 60_000; }
      assert.deepEqual([statuses(i).tiktok, statuses(i).facebook, alerts(/couldn't read Instagram's AI label/), record(i, "instagram").label], ["published", "published", 1, undefined]);
      assert.ok(reads() >= 8, `${reads()} reads`);
      fault = () => undefined; label = answer; clock += 16 * 60_000;
      await cycle(); await cycle();
      assert.deepEqual([record(i, "instagram").label, alerts(/doesn't show the AI label/)], answer ? ["yes", 0] : ["missing", 1]);
      const n = reads(); clock += HOUR;
      await cycle();
      assert.equal(reads(), n, "an answer is final");
    }
  });
  await test("it can't be read, then reads as missing before the next platform: that one is stopped", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    let n = 0;
    fault = r => (r.method === "GET" && /is_ai_generated/.test(r.url) ? (++n === 1 ? new Response("no", { status: 400 }) : ok({ is_ai_generated: false })) : undefined);
    await cycle();
    assert.deepEqual([othersSent(), statuses(i).tiktok, statuses(i).facebook, record(i, "instagram").label], [calls(/social-accounts/).length, "held", "held", "missing"], "only the account lookup, which sends nothing");
  });
  await test("it stops reading after 24 hours", async () => {
    stoppedAfterInstagram({ published_at: at(-25) });
    fault = unreadable; clock += 7 * HOUR; // too late for the others to post
    await cycle();
    assert.equal(reads(), 0);
  });
  await test("an unknown field means unconfirmed: a clear message, no more reads, and the others post", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    const error = { error: { message: "(#100) Tried accessing nonexisting field (is_ai_generated)", code: 100 } };
    fault = r => (r.method === "GET" && /is_ai_generated/.test(r.url) ? new Response(JSON.stringify(error), { status: 400 }) : undefined);
    await cycle(); clock += HOUR; await cycle();
    assert.deepEqual([record(i, "instagram").label, reads(), statuses(i).facebook, alerts(/can't confirm the AI label/)], ["unconfirmed", 1, "published", 1]);
  });
  await test("a message that throws after Instagram posts can't skip its label", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    label = false;
    const real = flatDeps.notify;
    flatDeps.notify = async () => { throw new Error("broken message"); };
    try { await cycle(); } finally { flatDeps.notify = real; }
    assert.deepEqual([othersSent(), record(i, "instagram").label], [0, "missing"]);
  });
  await test("a claim also checks Instagram's record on main, in case this run's copy is out of date", async () => {
    for (const extra of [{ label: "missing" }, {}]) {
      const i = make("short", { slot: at(0), posts: ["tiktok:short", "instagram:reel"] }); start([i]);
      let n = 0;
      flatDeps.push = (m, change) => {
        if (n++ === 0) editMain({ [recordFile(i, "instagram")]: { claim: "other", at: at(0), slot: i.posts[0].slot, status: "published", remote_id: "IG9", ...extra } });
        return pushToMain(m, change);
      };
      await publishDue();
      assert.deepEqual([calls(/^POST .*postforme|pfm\.test/).filter(r => !stores(r)).length, record(i, "tiktok")], [0, undefined]);
    }
  });

  // ==================== 10. one alert for each cause, and no lost results ====================

  await test("main refuses every push for 30 minutes: one message, even though the error changes every time", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    let n = 0;
    flatDeps.push = () => Promise.reject(new Error(`Command failed: git push -q origin ${sha256(String(++n))}:refs/heads/main\nrequest id AbCdEfGhIjKlMnOpQrStUvWxYz${n}`));
    for (let m = 0; m < 30; m++) { await cycle(); clock += 60_000; }
    assert.ok(n >= 20, `${n} refused pushes`);
    assert.deepEqual([alerts(/nothing was posted/), told.length, changes()], [1, 1, []]);
  });
  await test("errors that keep changing send at most 6 messages for one item in 12 hours", async () => {
    const i = make("short", { slot: at(0) }); start([i]);
    let n = 0;
    flatDeps.push = () => Promise.reject(new Error(`strange error ${"abcdefghijklmnopqrstuvwxyz"[n++ % 26]}`));
    for (let m = 0; m < 12; m++) { await cycle(); clock += 6 * 60_000; }
    assert.deepEqual([alerts(/nothing was posted/), n > 20], [6, true]);
  });
  await test("an alerts file that's null, a list or damaged doesn't block posts or pulls", async () => {
    for (const data of ["null", "[]", "5", "{<<<"]) {
      const i = make("short", { posts: ["youtube:short"] }); start([i]);
      write(join(work, "data", "ops", "flat-alerts.json"), data);
      await cycle();
      assert.equal(statuses(i).youtube, "scheduled", data);
      await pullItem(i, "owner"); write(join(work, "data", "ops", "flat-alerts.json"), data);
      await cycle();
      assertUnbooked(data);
    }
  });
  await test("marking a post unclear can't overwrite another run's result, even through commit-data.sh", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    const rec = { claim: "run A", at: at(0), slot: i.posts[0].slot };
    editMain({ [recordFile(i, "youtube")]: { ...rec, status: "sending" } }); pull();
    flatDeps.push = () => Promise.reject(new Error("main can't be reached")); // run B finds "sending"
    await publishDue();
    editMain({ [recordFile(i, "youtube")]: { ...rec, status: "scheduled", remote_id: "YT1" } }); // run A finishes
    commitData();
    assert.deepEqual([record(i, "youtube").status, record(i, "youtube").remote_id], ["scheduled", "YT1"]);
  });
  await test("run B's out-of-date \"unclear\" doesn't replace a result that's already on main", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    const rec = { claim: "run A", at: at(0), slot: i.posts[0].slot };
    editMain({ [recordFile(i, "youtube")]: { ...rec, status: "sending" } }); pull();
    editMain({ [recordFile(i, "youtube")]: { ...rec, status: "scheduled", remote_id: "YT1" } });
    await publishDue();
    assert.deepEqual([record(i, "youtube").status, record(i, "youtube").remote_id], ["scheduled", "YT1"]);
  });
  await test("a run can't save its result over another run's claim", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    const theirs = { claim: "another run", at: at(0), slot: i.posts[0].slot, status: "published", remote_id: "THEIRS" };
    fault = r => { if (/^https:\/\/upload\.test/.test(r.url)) editMain({ [recordFile(i, "youtube")]: theirs }); return undefined; };
    checkClaims = false;
    await cycle();
    assert.deepEqual(record(i, "youtube"), theirs);
  });

  // ==================== 11. guards that had no test ====================

  await test("spacing never moves an item that main says was already sent", async () => {
    const old = make("short", { slot: at(-1) });
    for (const p of old.posts) Object.assign(p, { status: "published", published_at: at(-1) });
    const i = make("short", { slot: at(1) }); start([old, i]);
    editMain({ [recordFile(i, "youtube")]: { claim: "other", at: at(0), status: "scheduled", slot: i.posts[0].slot, remote_id: "YT1" } });
    await publishDue(); // this run hasn't seen that record yet
    assert.deepEqual([new Set((onMain(itemFile(i)) as Item).posts.map(p => p.slot)), changes()], [new Set([i.posts[0].slot]), []]);
  });
  await test("a record can only hold a final status, and a pull always holds the item", async () => {
    const i = make("short"); start([i]);
    for (const status of ["pending", "failed", "", undefined, 5]) {
      editMain({ [recordFile(i, "youtube")]: { claim: "x", at: at(0), status, slot: i.posts[0].slot } }); pull();
      assert.equal(local(i).posts[0].status, "unclear", String(status));
    }
    editMain({ [pullFile(i)]: {} }); pull();
    assert.deepEqual([local(i).status, onMain(itemFile(i)).status], ["held", "ready"]);
  });
  await test("sendFlat checks for itself, and the normal publisher refuses a flat-space item", async () => {
    const i = make("short", { posts: ["youtube:short"] });
    start([i]);
    config.paused = { ...baseConfig.paused, formats: ["flat-vector", "flat-space"] };
    editMain({ "config/channel.json": { ...baseConfig, paused: config.paused } });
    assert.equal(await sendFlat(local(i), local(i).posts[0]), false, "the format is paused");
    start([i]);
    for (const hurt of [(x: Item) => { x.status = "held"; }, (x: Item) => { delete x.release; }, (x: Item) => { x.package.tags = ["other"]; }]) {
      const x = local(i); hurt(x);
      assert.equal(await sendFlat(x, x.posts[0]), false);
    }
    await assert.rejects(publishOne(local(i), local(i).posts[0]), /isn't allowed for flat-space/);
    assert.deepEqual(changes(), []);
  });
  await test("the owner turns automatic approval off during a cycle: no claim", async () => {
    const on = { flatSpace: { automationMayApprove: true } };
    const i = make("short", { slot: at(0) }); rel(i).approved.by = "automation"; start([i], on);
    editMain({ "config/channel.json": { ...baseConfig, flatSpace: { automationMayApprove: false } } });
    await publishDue(); // this run still thinks it's on
    assert.deepEqual([changes(), record(i, "youtube")], [[], undefined]);
    start([i], on);
    await cycle();
    assert.equal(statuses(i).youtube, "published", "control: it posts while the switch is on");
  });
  for (const post of SHORT.slice(1)) await test(`${post} never goes out more than 3 minutes early`, async () => {
    const i = make("short", { posts: [post] }); start([i]);
    const slot = Date.parse(i.posts[0].slot);
    for (const early of [120, 59, 45, 10, 4]) {
      clock = slot - early * 60_000;
      await cycle();
      assert.deepEqual(changes(), [], `${early} minutes early`);
    }
    clock = slot - 2 * 60_000;
    await cycle();
    assert.equal(Object.values(statuses(i))[0], "published");
  });
  await test("YouTube never goes public more than 5 minutes early", async () => {
    for (const [minutes, status] of [[180, "private"], [90, "private"], [30, "private"], [6, "private"], [4, "public"]] as const) {
      const i = make("short", { posts: ["youtube:short"] }); start([i]);
      clock = Date.parse(i.posts[0].slot) - minutes * 60_000;
      await cycle();
      const sent = calls(/^POST .*upload\/youtube/)[0].body.status;
      assert.deepEqual([sent.privacyStatus, sent.publishAt], [status, status === "private" ? i.posts[0].slot : undefined], `${minutes} minutes before`);
    }
  });
  await test("the push reply is lost and the owner pulls before the retry: nothing is sent", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    flatDeps.push = async (m, change) => {
      await pushToMain(m, change);
      if (/claim/.test(m)) { editMain({ [pullFile(i)]: { at: at(0), by: "owner" } }); await pushToMain(m, change); }
    };
    await cycle();
    assert.deepEqual(changes(), []);
    flatDeps.push = pushToMain;
    await cycle();
    assert.deepEqual([record(i, "youtube").status, changes()], ["unclear", []]);
  });
  await test("a slot in the wrong year, or far from the item's date, is blocked", async () => {
    const day = (n: number) => new Date(Date.parse(`${DAY}T12:00:00Z`) + n * 24 * HOUR).toISOString();
    for (const [n, fits] of [[0, true], [27, true], [29, false], [365, false], [-3, false], [-365, false]] as const) {
      assert.equal(slotProblems(make("short", { slot: day(n) })).length === 0, fits, `${n} days`);
    }
    const i = make("short", { slot: day(365) }); start([i]);
    await cycle();
    assert.deepEqual([changes(), alerts(/check its day and year/) > 0], [[], true]);
  });

  // ==================== 12. public commits: the cover, the queue, names and dates ====================

  const media = (path: string) => execFileSync("git", ["show", `media:${path}`], { cwd: bare, stdio: ["ignore", "pipe", "pipe"] });
  const mediaTip = () => git(bare, "rev-parse", "media");
  const who = (branch: string) => git(bare, "log", "-1", "--format=%an <%ae> %ad|%cn <%ce> %cd", "--date=format:%z", branch);
  const BOT = "informed-bot <informed-bot@users.noreply.github.com> +0000|informed-bot <informed-bot@users.noreply.github.com> +0000";
  /** A machine with another time zone, and someone else's name and dates in its settings. */
  async function elsewhere<T>(fn: () => Promise<T> | T): Promise<T> {
    Object.assign(process.env, { TZ: "EST5", GIT_AUTHOR_NAME: "Someone", GIT_AUTHOR_EMAIL: "someone@example.invalid", GIT_COMMITTER_NAME: "Someone", GIT_AUTHOR_DATE: "2026-01-02T03:04:05+0900", GIT_COMMITTER_DATE: "2026-01-02T03:04:05+0900" });
    try { return await fn(); }
    finally { for (const k of ["TZ", "GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_AUTHOR_DATE", "GIT_COMMITTER_DATE"]) delete process.env[k]; }
  }

  await test("publishCover: the same bytes at release-preview's address, as the bot, in UTC, and only once", async () => {
    const i = make("short", { cover: true });
    // bytes that change if anything treats them as text
    files.get(i.id)!.cover = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(Array.from({ length: 512 }, (_, n) => n % 256)), Buffer.from("\r\n\r\n\n ")]);
    sign(i); start([i]);
    const file = join(base, "cover.jpg"), draft = join(base, "draft.json");
    writeFileSync(file, files.get(i.id)!.cover); writeFileSync(draft, text(i));
    const path = JSON.parse(cli("release-preview", draft).stdout).files.coverOnMediaBranch;
    await elsewhere(() => publishCover(i, file));
    assert.ok(media(path).equals(files.get(i.id)!.cover), "byte for byte");
    assert.equal(who("media"), BOT);
    assert.equal(coverUrl(i), `https://raw.githubusercontent.com/example/example/media/${path}`);
    const tip = mediaTip();
    await publishCover(i, file);
    const r = cli("release-cover", draft, file); // the real command
    assert.deepEqual([r.code, r.requests, mediaTip()], [0, [], tip], "running it again adds nothing, and it makes no API call");
    assert.equal(git(work, "status", "--porcelain", "--untracked-files=no"), "", "the working folder isn't touched");
  });
  await test("publishCover refuses any cover that isn't the checked one, before it pushes anything", async () => {
    const good = make("short", { cover: true }), file = join(base, "cover2.jpg"), other = join(base, "other.jpg");
    start([good]);
    writeFileSync(file, files.get(good.id)!.cover); writeFileSync(other, Buffer.concat([files.get(good.id)!.cover, Buffer.from("x")]));
    const change = (f: (i: Item) => void) => { const i = copy(good); f(i); return i; };
    const tip = mediaTip();
    const refused: [string, Item, string][] = [
      ["another cover", good, other],
      ["another hash in the record", change(i => { i.release!.cover = H; }), file],
      ["no record", change(i => { delete i.release; }), file],
      ["a failed check", change(i => { rel(i).checks.copy.result = "FAIL"; }), file],
      ["changed text", change(i => { i.package.social!.tiktok_caption += "!"; }), file],
      ["a held item", change(i => { i.status = "held"; }), file],
      ["another item's record", change(i => { i.id = "S1-another"; i.media.video = "S1-another.mp4"; i.media.thumbnail = "S1-another-cover.jpg"; i.plan.id = "S1"; }), file],
      ["an unsafe id", change(i => { i.id = "../x"; }), file],
      ["not a flat-space item", change(i => { delete i.format; }), file],
    ];
    for (const [name, i, f] of refused) { await assert.rejects(publishCover(i, f), /wasn't published/, name); assert.equal(mediaTip(), tip, name); }
    const long = make("long", { cover: true }), png = make("short", { cover: true });
    files.get(png.id)!.cover = Buffer.from("\x89PNG not a jpeg"); sign(png);
    for (const i of [long, png]) {
      writeFileSync(file, files.get(i.id)!.cover);
      await assert.rejects(publishCover(i, file), i === long ? /only a Short/ : /must be a JPEG/);
    }
    await assert.rejects(publishCover(good, join(base, "missing.jpg")));
    assert.equal(mediaTip(), tip);
  });
  await test("publishCover never replaces a different file, and keeps what others add at the same time", async () => {
    const i = make("short", { cover: true }), file = join(base, "cover3.jpg"); start([i]);
    const addMedia = (path: string, data: string) => {
      git(seed, "fetch", "-q", "origin", "media"); git(seed, "checkout", "-q", "--detach", "FETCH_HEAD");
      write(join(seed, path), data); git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "media"); git(seed, "push", "-q", "origin", "HEAD:media");
      git(seed, "checkout", "-q", "-f", "main");
    };
    writeFileSync(file, files.get(i.id)!.cover);
    // the branch moves between our read and our push, the first time only
    const hook = join(bare, "hooks", "pre-receive");
    write(hook, `#!/bin/sh\nif [ ! -f "${base.replace(/\\/g, "/")}/moved" ]; then touch "${base.replace(/\\/g, "/")}/moved"; exit 1; fi\n`); chmodSync(hook, 0o755);
    try { await publishCover(i, file); } finally { rmSync(hook); }
    addMedia("carousels/other.jpg", "other");
    const b = make("short", { cover: true }), fileB = join(base, "cover4.jpg");
    writeFileSync(fileB, files.get(b.id)!.cover);
    await publishCover(b, fileB);
    assert.equal(media("carousels/other.jpg").toString(), "other");
    assert.ok(media(`covers/${i.date}/${i.id}-cover.jpg`).equals(files.get(i.id)!.cover));
    const c = make("short", { cover: true }), fileC = join(base, "cover5.jpg"), taken = `covers/${c.date}/${c.id}-cover.jpg`;
    writeFileSync(fileC, files.get(c.id)!.cover);
    addMedia(taken, "someone else's file");
    const tip = mediaTip();
    await assert.rejects(publishCover(c, fileC), /a different file is already at/);
    assert.deepEqual([media(taken).toString(), mediaTip()], ["someone else's file", tip]);
  });

  await test("pushToMain never replaces a different queue item, and posts as the bot in UTC", async () => {
    const i = make("short"); start([i]);
    const path = itemFile(i), put = (x: unknown) => pushToMain("save", () => ({ [path]: typeof x === "string" ? x : text(x), "data/published/topics.json": "[]\n" }));
    const tip = git(bare, "rev-parse", "main");
    const changed: [string, unknown][] = [
      ["another item", make("short")], ["another video", { ...i, release: { ...i.release, video: H } }], ["other text", { ...i, package: {} }],
      ["no format", { ...i, format: undefined }], ["a removed post", { ...i, posts: i.posts.slice(1) }], ["another platform", { ...i, posts: i.posts.map(p => ({ ...p, platform: "x" })) }],
      ["no posts", { ...i, posts: undefined }], ["text that isn't JSON", "{<<<"], ["null", "null"],
    ];
    for (const [name, x] of changed) await assert.rejects(put(x), /wasn't replaced/, name);
    assert.deepEqual([git(bare, "rev-parse", "main"), onMain("data/published/topics.json")], [tip, undefined], "nothing in that push is saved");
    await put({ ...i, status: "held", hold_reason: "x", posts: i.posts.map(p => ({ ...p, status: "held", slot: at(9) })) });
    assert.equal(onMain(path).status, "held", "results, holds and slots may change");
    rawMain(path, "{<<<");
    await assert.rejects(put(i), /wasn't replaced/, "a damaged file isn't replaced either");

    // the way the producer queues an item: the item and its topic in one push, once
    const b = make("long");
    const queue = async () => {
      let before = false;
      await pushToMain("queue", (read): Record<string, string> => {
        const old = read(itemFile(b)); before = old !== undefined;
        if (old === undefined) return { [itemFile(b)]: text(b), "data/published/topics.json": text([b.plan.topic]) };
        if (JSON.parse(old).release.video === b.release!.video) return {};
        throw new Error("another item is there");
      });
      return before ? "already" : "queued";
    };
    assert.deepEqual([await elsewhere(queue), await queue(), onMain("data/published/topics.json")], ["queued", "already", [b.plan.topic]]);
    assert.equal(who("main"), BOT);
  });

  /** The real commit-data.sh, in the publisher's folder. */
  function commitData() {
    const bash = process.platform === "win32" ? join(git(work, "--exec-path"), "..", "..", "..", "bin", "bash.exe") : "bash";
    execFileSync(bash, [join(REPO, "scripts", "commit-data.sh").replace(/\\/g, "/"), "bot - test"], { cwd: work, stdio: "pipe", env: { ...process.env, GITHUB_REF_NAME: "main" } });
  }
  await test("commit-data.sh keeps UTC dates after a real rebase on a machine in another time zone", async () => {
    start([]);
    process.env.TZ = "EST5";
    try {
      write(join(work, "data", "mine.json"), "1\n");
      git(seed, "fetch", "-q", "origin", "main"); git(seed, "reset", "-q", "--hard", "FETCH_HEAD");
      write(join(seed, "data", "theirs.json"), "2\n");
      git(seed, "add", "-A"); git(seed, "commit", "-q", "-m", "theirs"); git(seed, "push", "-q", "origin", "HEAD:main");
      assert.match(who("main"), /-0500\|.*-0500/, "control: git on this machine really uses that time zone");
      commitData();
    } finally { delete process.env.TZ; }
    assert.deepEqual([onMain("data/mine.json"), onMain("data/theirs.json"), who("main")], [1, 2, BOT]);
  });
  await test("everything that commits or rebases in public sets UTC first", () => {
    for (const f of ["scripts/commit-data.sh", ...readdirSync(join(REPO, ".github", "workflows")).map(f => `.github/workflows/${f}`)]) {
      const code = readFileSync(join(REPO, f), "utf8"), first = code.search(/git (commit|pull|rebase|merge|cherry-pick)\b/);
      if (first >= 0) assert.ok(code.lastIndexOf("export TZ=UTC0", first) >= 0, `${f} must run "export TZ=UTC0" first`);
    }
  });

  // ==================== 13. re-review 2 ====================

  await test("unschedule right after the publisher's failed try still makes it private (no waiting)", async () => {
    const i = await bookedShort();
    editMain({ [pullFile(i)]: { at: new Date(Date.now() - 20 * 60_000).toISOString(), by: "owner" } }); pull();
    clock = Date.now();
    fault = r => (r.method === "PUT" && /part=status/.test(r.url) ? down() : undefined);
    await cycle();
    assert.equal(alerts(/could NOT be made private/), 1, "control: the publisher's try failed");
    fault = () => undefined;
    const r = cli("youtube-unschedule", `${DAY}/${i.id}`);
    assert.equal(r.requests.filter(q => /^PUT .*"privacyStatus":"private"/.test(q)).length, 1, r.text.slice(-300));
    assert.equal(r.code, 0, r.text.slice(-300));
  });
  await test("pulled 20 minutes before the slot, YouTube failing for 16 minutes: private before the slot", async () => {
    const i = await bookedShort();
    const slot = Date.parse(i.posts[0].slot);
    clock = slot - 20 * 60_000;
    await pullItem(i, "owner"); pull();
    let fails = true;
    fault = r => (fails && r.method === "PUT" && /part=status/.test(r.url) ? down() : undefined);
    for (; clock < slot - 4 * 60_000; clock += 60_000) await cycle();
    fails = false;
    for (; clock < slot; clock += 60_000) await cycle();
    assertUnbooked("still booked at the slot");
  });
  await test("far from the slot, a failing private call is tried every 15 minutes, not every minute", async () => {
    const i = await bookedShort();
    clock = Date.parse(i.posts[0].slot) - 4 * HOUR;
    editMain({ [pullFile(i)]: { at: new Date(clock - 20 * 60_000).toISOString(), by: "owner" } }); // pulled 20 minutes ago
    // a refusal isn't retried inside one call, so each try is exactly one request
    fault = r => (r.method === "PUT" && /part=status/.test(r.url) ? new Response("no", { status: 403 }) : undefined);
    for (let n = 0; n < 60; n++) { await cycle(); clock += 60_000; }
    assert.equal(privateCalls(), 4, "once every 15 minutes");
  });
  await test("a typo in the unschedule ref saves no pull", async () => {
    const i = make("short"); start([i]);
    for (const ghost of [`${addDays(DAY, 1)}/${i.id}`, `${DAY}/S1-no-such-item`]) {
      const r = cli("youtube-unschedule", ghost);
      assert.notEqual(r.code, 0);
      assert.match(r.text, /File not found/);
      assert.deepEqual([onMain(`data/ops/flat-space/${ghost}/pulled.json`), existsSync(join(work, `data/ops/flat-space/${ghost}`)), r.requests], [undefined, false, []], ghost);
    }
  });
  await test("Instagram posted over 15 minutes ago, its last read was just now, and it now reads false: TikTok isn't claimed", async () => {
    const i = stoppedAfterInstagram({ published_at: at(-0.4) });
    pull(); // this run knows Instagram is out
    write(join(work, "data", "ops", "flat-alerts.json"), text({ [`label-try:${DAY}/${i.id}`]: new Date(clock).toISOString() }));
    label = false;
    await publishDue(); // no pull: the alerts file stays
    assert.equal(reads(), 4, "read just before the claim, not in the background");
    const created = calls(/^(POST|PUT) .*(\/social-posts|video_reels|rupload)/).length; // what's before it only reads, or stores the file
    assert.deepEqual([created, record(i, "tiktok")?.status, record(i, "tiktok")?.claim, record(i, "instagram").label, statuses(i).tiktok], [0, "held", "none", "missing", "held"]);
  });
  await test("Instagram uses its own fixed Graph version, whatever META_GRAPH_VERSION says", async () => {
    process.env.META_GRAPH_VERSION = "v99.0";
    try {
      const i = make("short", { slot: at(0) }); start([i]);
      await cycle();
      const graph = calls(/graph\.facebook\.com/).map(r => `${r.method} ${r.url.split("?")[0]}`);
      assert.ok(graph.length >= 5 && graph.every(u => /\/v(23|27)\.0\//.test(u)), graph.join("\n"));
      assert.ok(calls(/is_ai_generated/).every(r => /\/v23\.0\//.test(r.url)), "the label is read with the version it was posted with");
    } finally { delete process.env.META_GRAPH_VERSION; }
  });
  await test("a retry log line never shows a key from the address", async () => {
    const { http } = await import("../src/lib/http.js");
    const said: string[] = [], warn = console.warn;
    console.warn = (...a: unknown[]) => { said.push(a.join(" ")); };
    fault = r => (/retry-check/.test(r.url) ? new Response("busy", { status: 503 }) : undefined);
    // signed in with the fake key, so the fake answers 503 and the call is retried (a wrong key would get a 401)
    try { await http("https://graph.facebook.com/v23.0/retry-check?fields=x&access_token=fake", { retries: 1 }); }
    finally { console.warn = warn; }
    assert.ok(said.some(s => /HTTP 503/.test(s)), "control: the retry was logged");
    assert.ok(said.every(s => !/access_token|fields=|\?/.test(s)), said.join("\n"));
  });
  await test("with no time for Instagram's post, its label isn't read again for ever", async () => {
    const i = make("short", { slot: at(-0.5), posts: ["instagram:reel"] }); start([i]);
    const result = { status: "published", remote_id: "IG1" };
    editMain({ [recordFile(i, "instagram")]: { claim: "x", at: at(0), slot: i.posts[0].slot, ...result }, [itemFile(i)]: { ...i, posts: [{ ...i.posts[0], ...result }] } });
    fault = unreadable;
    for (let n = 0; n < 5; n++) { await cycle(); clock += 20 * 60_000; }
    assert.equal(reads(), 0);
  });

  await test("makePrivate sends YouTube's sign-in, with and without its options", async () => {
    start([]);
    const { makePrivate } = await import("../src/publish/youtube.js");
    await makePrivate("VID1");
    await makePrivate("VID2", true, true);
    const puts = calls(/^PUT .*part=status/);
    assert.deepEqual(puts.map(p => [p.body.id, p.auth]), [["VID1", "Bearer fake"], ["VID2", "Bearer fake"]]);
    assert.deepEqual([videos.VID1?.privacyStatus, videos.VID2?.containsSyntheticMedia], ["private", true]);
  });
  await test("a request without its sign-in is refused, as the real platforms would", async () => {
    start([]);
    const { http } = await import("../src/lib/http.js");
    for (const url of ["https://www.googleapis.com/youtube/v3/videos?part=status", "https://graph.facebook.com/v23.0/x", "https://rupload.test/x", "https://api.postforme.dev/v1/social-posts"]) {
      assert.equal((await http(url, { method: "PUT", retries: 0 })).status, 401, url);
    }
    assert.equal(broken.length, 4, "and the test is told");
    broken = [];
    const r = cli("youtube-unschedule", `${DAY}/S1-missing-item`);
    assert.ok(!r.requests.some(q => q.startsWith("NO SIGN-IN")), "the commands' fake checks it too");
  });

  // ==================== 14. YouTube's quota when a pulled video won't go private ====================

  for (const [kind, answer] of [["503", () => down()], ["403", () => new Response("no", { status: 403 })], ["accepted but still booked", null]] as const) {
    await test(`quota: YouTube keeps answering ${kind} for 3 hours around the slot: one request a try, and few tries`, async () => {
      const i = await bookedShort();
      const slot = Date.parse(i.posts[0].slot);
      clock = slot - 2 * HOUR;
      await pullItem(i, "owner"); pull();
      fault = r => {
        if (r.method === "PUT" && /part=status/.test(r.url)) return answer ? answer() : ok({}); // accepted, but...
        if (!answer && r.method === "GET" && /youtube\/v3\/videos/.test(r.url)) return ok({ items: [{ id: "YT1", status: { uploadStatus: "processed", privacyStatus: "private", publishAt: i.posts[0].slot } }] }); // ...still booked
        return undefined;
      };
      const per = { before: 0, near: 0, after: 0 };
      for (let n = 0; n < 180; n++) {
        const was = privateCalls();
        await cycle();
        const sent = privateCalls() - was;
        assert.ok(sent <= 1, `${sent} requests in one cycle`);
        per[clock < slot - HOUR ? "before" : clock < slot ? "near" : "after"] += sent;
        clock += 60_000;
      }
      // the first 15 minutes after the pull every cycle, then every 15 minutes; every cycle in the last hour before the
      // slot; every 5 minutes in the hour after it. 90 requests in 3 hours, about 4,500 of the 10,000 daily units.
      assert.deepEqual(per, { before: 18, near: 60, after: 12 }, JSON.stringify(per));
      assert.equal(alerts(/could NOT be made private/), 3, "one an hour");
      assert.equal(told.length, 3, "and no other message");
    });
  }
  await test("quota: the owner's manual command still gets the usual retries for a short outage", async () => {
    const i = await bookedShort();
    let n = 0;
    fault = r => (r.method === "PUT" && /part=status/.test(r.url) && n++ < 2 ? down() : undefined);
    await pullItem(i, "owner"); pull();
    flatDeps.now = () => clock; // keep the publisher out of it
    const { privatePulled: now } = await import("../src/publish/flatSpace.js");
    await now([local(i)], true);
    assert.deepEqual([privateCalls(), videos.YT1.privacyStatus, videos.YT1.publishAt], [3, "private", undefined], "two 503s, then made private in one command");
  });

  // a pull pass never touches an item that's fine
  await test("enforcing a pull on an item that isn't pulled does nothing to its video", async () => {
    const i = make("short", { posts: ["youtube:short"] }); start([i]);
    await cycle(); pull(); reqs = [];
    await holdPosts(local(i)); await privatePulled(); await privatePulled([local(i)]);
    assert.deepEqual(changes(), []);
  });

  if (!failed.length && !passed.length) throw new Error(`no test has "${only}" in its name`);
  if (failed.length) throw new Error(`${failed.length} failed, ${passed.length} passed\n\n${failed.join("\n\n")}`);
  console.log(`flat-release-selftest: ${only ? `only "${only}":` : "all"} ${passed.length} tests passed (${faults.length} planted record and text faults, ${steps.length + 1} errors after the claim, all requests faked)`);
} finally {
  process.chdir(REPO);
  try { removeTree(base); }
  catch (e) {
    // a failed delete may already have removed the mark, so it's written again for the later run to find
    try { writeFileSync(join(base, MARK), "made by scripts/flat-release-selftest.ts\n"); } catch { /* nothing more to do */ }
    console.error(`couldn't delete ${base} yet, so a later run will: ${(e as Error).message.split("\n")[0]}`);
  }
}
