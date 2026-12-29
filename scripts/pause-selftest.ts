/** Paused formats: npx tsx scripts/pause-selftest.ts (no network, no writes). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { config } from "../src/lib/config.js";
import { loadItems, type ContentItem } from "../src/lib/items.js";
import { deleteAndRepost } from "../src/publish/repost.js";
import { canProduce, formatOf, isPaused } from "../src/lib/pause.js";
import { nothingToMake, quotaFor } from "../src/plan/planDay.js";

const TUE = "2026-12-01", WED = "2026-12-02";
const before = config.paused;

config.paused = { formats: ["flat-vector"], since: "2026-12-01", reason: "test" };
assert.equal(formatOf({ kind: "short" }), "flat-vector");
assert.equal(formatOf({ kind: "long" }), "flat-vector");
assert.equal(formatOf({ kind: "carousel" }), "carousel");
assert.equal(isPaused({ kind: "short" }), true);
assert.equal(isPaused({ kind: "long" }), true);
assert.equal(isPaused({ kind: "carousel" }), false);
for (const format of ["", "  ", "flat_space", "Flat-Vector", "flat-space", "carousel"]) {
  assert.equal(isPaused({ kind: "short", format }), true, `a Short with format ${JSON.stringify(format)} stays paused until approved`);
  assert.equal(isPaused({ kind: "long", format }), true);
}
assert.equal(isPaused({ kind: "short", format: 5 as never }), true);
assert.equal(isPaused({ kind: "Short" as never }), true, "an unknown kind is paused");
assert.equal(isPaused({ kind: "carousel", format: "carousel" }), false);
assert.equal(isPaused({ kind: "carousel", format: "flat-space" }), true, "a video format on a carousel is a mistake");
config.paused.approvedFormats = ["flat-space"];
// since 2026-12-01 the label alone posts nothing: an item also needs a valid release record (flat-release-selftest.ts)
assert.equal(isPaused({ kind: "short", format: "flat-space" }), true, "an approved flat-space label with no release record stays paused");
assert.equal(isPaused({ kind: "carousel", release: {} }), true, "a release record on a carousel is a mistake");
assert.equal(isPaused({ kind: "short", format: "" }), true);
assert.equal(isPaused({ kind: "short", format: "flat-vector" }), true);
config.paused.approvedFormats = ["flat-space", "flat-vector"];
assert.equal(isPaused({ kind: "short" }), true, "a paused format stays paused even if it is also listed as approved");
config.paused.approvedFormats = [];
config.paused = { formats: ["flat-vector"], since: "2026-12-01", reason: "test" };
assert.equal(canProduce("short"), false);
assert.deepEqual(quotaFor(TUE), { long: 0, short: 0, carousel: 1 }, "carousels keep running on Tue");
assert.deepEqual(quotaFor(WED), { long: 0, short: 0, carousel: 0 });
assert.equal(nothingToMake(TUE), false);
assert.equal(nothingToMake(WED), true);
// Replacements are checked in pause-e2e.ts. Never call the planner here: if its check were missing, it would run real
// Claude agents with this machine's login (it happened on 2026-12-01, during mutation testing).

// a missing, empty or damaged pause never un-pauses anything
for (const bad of [undefined, null, {}, [], "off", { formats: "flat-vector" }, { formats: [1] }, { formats: [], approvedFormats: "flat-vector" }]) {
  config.paused = bad as never;
  for (const kind of ["short", "long", "carousel"] as const) assert.equal(isPaused({ kind }), true, `${JSON.stringify(bad)} ${kind}`);
  assert.equal(nothingToMake(TUE), true);
}
config.paused = { formats: [], since: "", reason: "test" };
assert.equal(isPaused({ kind: "short" }), true, "an empty list approves nothing");
assert.equal(isPaused({ kind: "long", format: "anything" }), true);
assert.equal(isPaused({ kind: "carousel" }), false);

// the owner's un-pause
config.paused = { formats: [], approvedFormats: ["flat-vector"], since: "", reason: "test" };
assert.equal(isPaused({ kind: "short" }), false);
assert.equal(isPaused({ kind: "short", format: "flat-space" }), true);
assert.deepEqual(quotaFor(WED), { long: 0, short: 0, carousel: 0 }, "un-pausing alone isn't enough while the videos are flat-space");
Object.assign(config, { videos: { format: "flat-vector" } });
assert.deepEqual(quotaFor(WED), { long: config.cadence.longPerDay, short: config.cadence.shortPerDay, carousel: 0 });

// a carousel is slides and carousel posts only
config.paused = { formats: ["flat-vector"], approvedFormats: [], since: "", reason: "test" };
const post = (pair: string) => ({ platform: pair.split(":")[0], format: pair.split(":")[1] });
const good = ["instagram:carousel", "tiktok:carousel", "threads:carousel", "facebook:post"].map(post);
assert.equal(isPaused({ kind: "carousel", posts: good, media: {} }), false);
assert.equal(isPaused({ kind: "carousel", posts: good, media: { slides: ["a.jpg", "b.PNG"] }, image_urls: ["https://x/a.jpeg?v=1", "https://x/b.webp"] }), false);
for (const pair of ["youtube:short", "youtube:long", "youtube:post", "youtube:carousel", "instagram:reel", "instagram:post", "facebook:reel", "facebook:carousel", "tiktok:short", "tiktok:post", "threads:post", "YouTube:post", ":", "x:carousel"]) {
  assert.equal(isPaused({ kind: "carousel", posts: [...good, post(pair)] }), true, `carousel with ${pair}`);
}
for (const bad of ["a.mp4", "a.jpg.mp4", "a", "", "a.mp4?x=.jpg", "a.mp4#.jpg"]) {
  assert.equal(isPaused({ kind: "carousel", posts: good, media: { slides: ["a.jpg", bad] } }), true, `slide ${bad}`);
  assert.equal(isPaused({ kind: "carousel", posts: good, image_urls: [`https://x/${bad}`] }), true, `url ${bad}`);
}
assert.equal(isPaused({ kind: "carousel", posts: good, image_urls: "a.jpg" as never }), true);
assert.equal(isPaused({ kind: "carousel", posts: [null] as never }), true);
assert.equal(isPaused({ kind: "carousel", posts: {} as never }), true);
assert.equal(isPaused({ kind: "carousel", posts: [post("instagram:carousel")], media: { video: "x.mp4" } }), true, "a video can't hide in a carousel");
assert.equal(isPaused({ kind: "carousel", posts: good, media: { video: "x.mp4" } }), true);

// every real carousel still passes, and every real Short and long video is paused
const bad: string[] = [], real = loadItems(undefined, bad);
assert.deepEqual(bad, [], "the publisher can use every real queue file, so it skips none");
const n = { carousel: 0, video: 0 };
for (const item of real) {
  if (item.kind === "carousel") { n.carousel++; assert.equal(isPaused(item), false, `${item.date}/${item.id}`); }
  else { n.video++; assert.equal(isPaused(item), true, `${item.date}/${item.id}`); }
}
assert.ok(n.carousel > 0 && n.video > 0, "real items were checked");

// repairs: a paused item is never deleted, changed, saved or posted; an allowed one runs in order, once
async function repair(kind: "short" | "carousel", platform: "youtube" | "facebook") {
  const calls: string[] = [];
  const item = { id: "X", date: "2026-11-01", kind, media: {}, package: {}, posts: [{ platform, format: kind === "short" ? "short" : "post", status: "published", remote_id: "live", attempts: 1 }] } as unknown as ContentItem;
  const saved = JSON.stringify(item);
  const run = deleteAndRepost("2026-11-01/X", platform, {
    load: () => item, save: () => { calls.push("save"); }, remove: async id => { calls.push(`delete ${id}`); },
    prepare: () => { calls.push("prepare"); }, reset: () => ({ status: "pending", remote_id: undefined }), publish: async () => { calls.push("publish"); },
  });
  return { run, calls, same: () => JSON.stringify(item) === saved };
}
for (const platform of ["youtube", "facebook"] as const) {
  const a = await repair("short", platform);
  await assert.rejects(a.run, /paused/);
  assert.deepEqual(a.calls, [], `${platform}: nothing is deleted or saved`);
  assert.equal(a.same(), true, `${platform}: the item is unchanged`);
}
const b = await repair("carousel", "facebook");
await b.run;
assert.deepEqual(b.calls, ["delete live", "prepare", "save", "publish"]);
// both commands use the checked path, and nothing else in the CLI deletes a live post
const cli = readFileSync("src/cli.ts", "utf8");
assert.equal((cli.match(/await deleteAndRepost\(/g) ?? []).length, 2);
// the real settings: only formats the owner has approved by name (hero-diorama comes and goes with the owner's switch), and the old format is still paused
assert.deepEqual([before?.formats, before?.approvedFormats?.filter(f => f !== "hero-diorama"), before?.since], [["flat-vector"], ["flat-space"], "2026-12-01"]);
assert.equal(/await delete(Video|FacebookPost)\(/.test(cli), false);

config.paused = before;
console.log("pause-selftest: all checks passed");
