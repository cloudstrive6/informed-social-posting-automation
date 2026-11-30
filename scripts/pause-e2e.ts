/**
 * Paused formats, end to end: npx tsx scripts/pause-e2e.ts
 * Runs the REAL commands (publish-now, publish with the watchdog, youtube-replace, facebook-repost, remake, plan and
 * trailer-publish) as separate processes in a temporary folder. They get fake keys, no .env, no gh and no Claude login. Every
 * request they make is blocked and recorded, and any process they start gets a dead proxy. Each paused case must make no request and change no item. Its control runs with the
 * format allowed and must make a request, which proves the test would notice one.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const TSX = import.meta.resolve("tsx");
const base = mkdtempSync(join(tmpdir(), "informed-pause-"));
const PRELOAD = join(base, "preload.mjs");
// answers just enough to get past sign-in, so a missing check would show the request that matters (delete, update, post)
writeFileSync(PRELOAD, `import { appendFileSync } from "node:fs";
globalThis.fetch = async (url, init) => {
  appendFileSync(process.env.FAKE_LOG, (init?.method ?? "GET") + " " + String(url).split("?")[0] + "\\n");
  if (String(url).includes("/token")) return new Response(JSON.stringify({ access_token: "fake" }), { status: 200 });
  if ((init?.method ?? "GET") === "GET" && String(url).includes("/youtube/v3/videos")) return new Response(JSON.stringify({ items: [{ id: "LIVE", snippet: { title: "t", description: "d" }, status: { uploadStatus: "processed", privacyStatus: "private" } }] }), { status: 200 });
  if (init?.method === "DELETE") return new Response(null, { status: 204 });
  return new Response("{}", { status: 418 });
};
`);
const config = JSON.parse(readFileSync(join(REPO, "config", "channel.json"), "utf8"));
const ET = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: config.audience.timezone }).format(d);
const DAY = ET(new Date()), PAST = new Date(Date.now() - 40 * 60_000).toISOString(), LATE = new Date(Date.now() - 2 * 3600_000).toISOString();

type Post = { platform: string; format: string; status: string; remote_id?: string; slot?: string };
function item(kind: string, posts: Post[], extra: object = {}) {
  return {
    id: "X1-test", date: DAY, kind, status: "ready", plan: { id: "X1", kind, topic: "t", angle: "a", working_title: "t", pillar: "p" },
    package: { title: "t", description: "d", tags: [], social: { youtube_short_title: "t", youtube_short_description: "d", instagram_caption: "c", tiktok_caption: "c", facebook_caption: "c", threads_caption: "c" } },
    script: { scenes: [], sources: [] }, media: kind === "carousel" ? { slides: ["s.jpg"] } : { video: "x.mp4" },
    image_urls: kind === "carousel" ? ["https://example.invalid/s.jpg"] : undefined, release_tag: "content-x",
    posts: posts.map(p => ({ slotKey: kind, slot: PAST, attempts: 0, ...p })), created_at: PAST, ...extra,
  };
}

const PAUSED = { formats: ["flat-vector"], approvedFormats: [], since: "x", reason: "paused for the test" };
const ALLOWED = { formats: [], approvedFormats: ["flat-vector"], since: "x", reason: "" };
let n = 0;
function run(args: string[], paused: unknown, it?: object) {
  const dir = join(base, String(++n));
  for (const d of ["config", join("data", "queue", DAY), join("data", "published"), join("data", "ops"), "out"]) mkdirSync(join(dir, d), { recursive: true });
  cpSync(join(REPO, "config"), join(dir, "config"), { recursive: true });
  writeFileSync(join(dir, "config", "channel.json"), JSON.stringify({ ...config, paused }));
  const file = join(dir, "data", "queue", DAY, "X1-test.json");
  if (it) writeFileSync(file, JSON.stringify(it, null, 2));
  const log = join(dir, "requests.txt"), out = join(dir, "github-output.txt");
  writeFileSync(log, ""); writeFileSync(out, "");
  const home = join(dir, "home"), DEAD = "http://127.0.0.1:9";
  mkdirSync(home);
  const keys = Object.fromEntries(["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN", "META_PAGE_ACCESS_TOKEN", "META_PAGE_ID", "META_IG_USER_ID", "POSTFORME_API_KEY", "THREADS_ACCESS_TOKEN", "THREADS_USER_ID"].map(k => [k, "fake"]));
  keys.GITHUB_REPOSITORY = "example/example"; // only used to build a made-up download address
  const final = join(dir, "out", DAY, "X1-test", "final");
  mkdirSync(final, { recursive: true });
  for (const f of ["x.mp4", "s.jpg"]) writeFileSync(join(final, f), "fake");
  const r = spawnSync(process.execPath, ["--import", TSX, "--import", pathToFileURL(PRELOAD).href, join(REPO, "src", "cli.ts"), ...args], {
    cwd: dir, encoding: "utf8", timeout: 120_000,
    // nothing from this machine: no .env, no gh, no real keys
    env: { PATH: dirname(process.execPath), SystemRoot: process.env.SystemRoot, TEMP: dir, TMP: dir, TMPDIR: dir, FAKE_LOG: log, GITHUB_OUTPUT: out, WATCHDOG_DRY: "1",
      // a Claude agent would be its own process, which the blocked fetch can't stop: no login or profile, and a dead proxy
      HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home, CLAUDE_CONFIG_DIR: home,
      HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, ALL_PROXY: DEAD, NO_PROXY: "", ...keys } as NodeJS.ProcessEnv,
  });
  assert.equal(r.error, undefined, String(r.error));
  return {
    code: r.status, text: `${r.stdout}${r.stderr}`, requests: readFileSync(log, "utf8").split("\n").filter(Boolean),
    same: !it || readFileSync(file, "utf8") === JSON.stringify(it, null, 2), output: readFileSync(out, "utf8"), dir,
  };
}

const ref = `${DAY}/X1-test`;
const live = (platform: string, format: string): Post => ({ platform, format, status: "published", remote_id: "LIVE" });
const due = (platform: string, format: string): Post => ({ platform, format, status: "pending" });
let checks = 0;
function blocked(name: string, args: string[], it: object, fails = true) {
  const r = run(args, PAUSED, it);
  // Direct commands: nothing at all. The publisher loop may sign in and read (for example, "is this long video public
  // yet?" before a first comment), but it may not change anything.
  const changes = fails ? r.requests : r.requests.filter(q => !q.startsWith("GET ") && q !== "POST https://oauth2.googleapis.com/token");
  assert.deepEqual(changes, [], `${name}: no request may ${fails ? "be made" : "change anything"}\n${r.text.slice(-600)}`);
  assert.equal(r.same, true, `${name}: the item must not change`);
  if (fails) { assert.notEqual(r.code, 0, `${name}: must fail loudly`); assert.match(r.text, /paused/i, name); }
  else assert.equal(r.code, 0, `${name}\n${r.text.slice(-600)}`);
  checks++;
  return r;
}
function control(name: string, args: string[], it: object, expect: RegExp, paused: unknown = ALLOWED) {
  const r = run(args, paused, it);
  assert.ok(r.requests.some(q => expect.test(q)), `${name} control: expected ${expect}, got ${JSON.stringify(r.requests)}\n${r.text.slice(-900)}`);
  checks++;
}

try {
  // 1. post one item by hand
  for (const status of ["pending", "scheduled"]) {
    const s = item("short", [{ platform: "youtube", format: "short", status, remote_id: status === "scheduled" ? "LIVE" : undefined }]);
    blocked(`publish-now, ${status} Short`, ["publish-now", ref], s);
    if (status === "scheduled") control(`publish-now, ${status} Short`, ["publish-now", ref], s, /^PUT .*youtube\/v3\/videos/);
  }
  control("publish-now, due Facebook video", ["publish-now", ref], item("short", [due("facebook", "reel")], { media: { video: "x.mp4", duration: 120 } }), /./);

  // 2. videos dressed up as carousels
  for (const [name, posts, extra] of [
    ["youtube:post, scheduled", [{ platform: "youtube", format: "post", status: "scheduled", remote_id: "LIVE" }], {}],
    ["youtube:short", [due("youtube", "short")], {}],
    ["an mp4 slide", [due("tiktok", "carousel")], { image_urls: ["https://example.invalid/v.mp4"] }],
    ["a video file", [due("instagram", "carousel")], { media: { video: "x.mp4" } }],
  ] as [string, Post[], object][]) blocked(`publish-now, carousel with ${name}`, ["publish-now", ref], item("carousel", posts, extra));
  control("publish-now, real carousel", ["publish-now", ref], item("carousel", [due("instagram", "carousel"), due("tiktok", "carousel")]), /./, PAUSED);

  // 3. the minute-by-minute publisher and its watchdog
  blocked("publisher, due Short", ["publish"], item("short", [due("facebook", "reel")], { media: { video: "x.mp4", duration: 120 } }), false);
  control("publisher, due Short", ["publish"], item("short", [due("facebook", "reel")], { media: { video: "x.mp4", duration: 120 } }), /facebook/i);
  for (const [kind, format] of [["short", "short"], ["long", "long"], ["carousel", "post"]]) {
    const it = item(kind, [{ platform: "youtube", format, status: "scheduled", remote_id: "LIVE", slot: LATE }]);
    blocked(`watchdog, private YouTube video on a ${kind}`, ["publish"], it, false);
    if (kind !== "carousel") control(`watchdog, private YouTube video on a ${kind}`, ["publish"], it, /^PUT .*youtube\/v3\/videos/);
  }
  // a post that failed with a temporary error gets a second chance only when its format is allowed
  const failed = item("short", [{ ...due("facebook", "reel"), status: "failed", error: "HTTP 503", attempts: 3 } as Post], { media: { video: "x.mp4", duration: 120 } });
  blocked("watchdog, failed post", ["publish"], failed, false);
  assert.equal(run(["publish"], ALLOWED, failed).same, false, "control: an allowed failed post gets its second chance");
  control("publisher, real carousel", ["publish"], item("carousel", [due("instagram", "carousel")]), /./, PAUSED);

  // 4. repairs that delete a live post
  const yt = item("short", [live("youtube", "short")]), fb = item("short", [live("facebook", "reel")]);
  blocked("youtube-replace", ["youtube-replace", ref], yt);
  control("youtube-replace", ["youtube-replace", ref], yt, /^DELETE .*youtube\/v3\/videos/);
  blocked("facebook-repost", ["facebook-repost", ref], fb);
  control("facebook-repost", ["facebook-repost", ref], fb, /^DELETE .*facebook/i);
  blocked("youtube-replace, carousel with youtube:carousel", ["youtube-replace", ref], item("carousel", [live("youtube", "carousel")]));
  control("facebook-repost, real carousel", ["facebook-repost", ref], item("carousel", [live("facebook", "post")]), /^DELETE .*facebook/i, PAUSED);

  // 5. a remake stops before it removes or makes any file, and trailers stop before any request
  const re = run(["remake", ref], PAUSED, yt);
  assert.notEqual(re.code, 0); assert.match(re.text, /paused/i); assert.deepEqual(re.requests, []); assert.equal(existsSync(join(re.dir, "out", "remake")), false);
  const tr = run(["trailer-publish"], PAUSED);
  assert.notEqual(tr.code, 0); assert.match(tr.text, /paused/i); assert.deepEqual(tr.requests, []); assert.equal(existsSync(join(tr.dir, "data", "trailers.json")), false);
  checks += 2;

  // 6. an empty day is skipped (finalize doesn't run and doesn't fail); replacements are refused
  const empty = run(["plan", "--date", "2026-12-02"], PAUSED);
  assert.equal(empty.code, 0, empty.text.slice(-600)); assert.match(empty.output, /^skip=true$/m); assert.deepEqual(empty.requests, []);
  assert.equal(existsSync(join(empty.dir, "data", "queue", "2026-12-02", "plan.json")), false);
  for (const flag of ["--replace-long", "--replace-short"]) {
    const r = run(["plan", "--date", "2026-12-02", flag], PAUSED);
    assert.notEqual(r.code, 0); assert.match(r.text, /paused/i); assert.deepEqual(r.requests, []);
  }
  checks += 3;

  // 7. a missing or damaged pause stops everything, even real carousels
  for (const bad of [undefined, null, { formats: "flat-vector" }]) {
    for (const it of [item("short", [due("facebook", "reel")], { media: { video: "x.mp4", duration: 120 } }), item("carousel", [due("instagram", "carousel")])]) {
      const r = run(["publish-now", ref], bad, it);
      assert.notEqual(r.code, 0); assert.deepEqual(r.requests, [], JSON.stringify(bad)); assert.equal(r.same, true);
      checks++;
    }
  }
  console.log(`pause-e2e: all ${checks} checks passed (${n} real command runs, every request blocked)`);
} finally {
  rmSync(base, { recursive: true, force: true });
}
