/**
 * Checking and booking a finished Hero Science Diorama Short: npx tsx scripts/hero-book-selftest.ts
 * No network, keys, agents or private data: the flat space test world (flat-make-fixtures.ts) fakes everything outside.
 */
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { base, CANARY, disclaimer, draft, fileSha, newPiece, postText, REPO, SOURCE, timingFor, topic, world, type World } from "./flat-make-fixtures.js";

const { config } = await import("../src/lib/config.js");
const hero = await import("../src/hero/piece.js");
const { notReady } = await import("../src/hero/cli.js");
const { connectedPosting } = await import("../src/flat/posting.js");
const { finalizePiece, formatOf } = await import("../src/flat/release.js");
const { heroQuota } = await import("../src/flat/settings.js");
const { runSteps } = await import("../src/flat/state.js");
const { releaseProblems } = await import("../src/publish/release.js");
const { prescriberLine } = await import("../src/flat/words.js");

let passed = 0; const failed: string[] = [];
const live = structuredClone({ paused: config.paused, heroDiorama: config.heroDiorama, flatSpace: config.flatSpace });
/** The owner's three switches, set here so a change to the live settings never breaks a test. */
function switches(o: { approved?: boolean; automation?: unknown; perDay?: unknown } = {}) {
  config.paused = { ...live.paused!, formats: ["flat-vector"], approvedFormats: ["flat-space", ...(o.approved === false ? [] : ["hero-diorama"])] };
  config.heroDiorama = { automationMayApprove: "automation" in o ? o.automation as boolean : true, shortPerDay: "perDay" in o ? o.perDay as number : 3 };
  config.flatSpace = { automationMayApprove: false, shouldFindings: "warn" };
}
async function test(name: string, fn: () => unknown) {
  const { log, warn, error } = console; console.log = console.warn = console.error = () => undefined;
  let e: Error | undefined;
  try { switches(); await fn(); passed++; } catch (x) { e = x as Error; failed.push(name); }
  finally { Object.assign(console, { log, warn, error }); Object.assign(config, structuredClone(live)); }
  if (e) console.error(`TEST FAILED: ${name}\n  ${e.stack?.split("\n").slice(0, 8).join("\n  ")}`);
}

type Files = { script: any; timing: any; timeline: any; pack: any };
let n = 0;
/** What the maker hands over: the same words as the flat space fixtures, as a hero script. */
function made(change: (f: Files) => void = () => undefined): string {
  const d = draft("short"), dir = join(base, `hero-in-${++n}`);
  const script: any = {
    title: d.title, topic: structuredClone(topic), medicines: d.medicines, key_warning: d.key_warning, sources: ["A trial"],
    shots: d.scenes.map((s, i) => ({ s: i, lab: `Scene ${i + 1}`, text: s.text, care: s.care, ...(s.limits.length ? { note: s.limits[0] } : {}) })),
  };
  const timing: any = timingFor(d), line = prescriberLine(d, `S7-x`), p = postText("short", line.line, line.tiktok);
  const timeline = { dur: timing.duration, shots: script.shots.map((s: any, i: number) => ({
    s: i, lab: s.lab, ...(s.note ? { note: s.note } : {}), t0: i ? timing.scenes[i].start - 0.05 : 0, t1: timing.scenes[i + 1] ? timing.scenes[i + 1].start - 0.05 : timing.duration,
    words: timing.scenes[i].words.map((w: any) => [w.start, w.w.replace(/[^\w'-]/g, ""), 0]) })) };
  const pack = { title: p.title, description: p.description, tags: p.tags, social: { ...p.social, threads_caption: "" }, cover: { words: p.cover.words }, tiktok_cover_ms: 1500 };
  const f: Files = { script, timing, timeline, pack };
  change(f);
  mkdirSync(dir, { recursive: true });
  for (const [name, x] of [["script", f.script], ["timing", f.timing], ["timeline", f.timeline], ["package", f.pack]] as const) writeFileSync(join(dir, `${name}.json`), JSON.stringify(x));
  for (const name of ["final.mp4", "cover.jpg", "narration.wav"]) writeFileSync(join(dir, name), `${name} ${n}`);
  return dir;
}
const NAMES = ["tirzepatide", "Zepbound"];
function piece(w: World, change?: (f: Files) => void, mode: "real" | "test" = "real") {
  const p = hero.heroPiece(join(base, `hero-${n + 1}`), made(change), { date: "2026-12-03", piece: "S7", mode, names: NAMES });
  p.write("recent-videos.json", { this_format: [], published_by_the_channel: [] });
  w.piece = p;
  return p;
}
async function check(w: World, change?: (f: Files) => void, mode?: "real" | "test") {
  const p = piece(w, change, mode);
  await runSteps(p, hero.heroSteps, w.deps, "local");
  await runSteps(p, hero.heroSteps, w.deps, "claude");
  return p;
}
const CHECKERS = ["flat-fact-check", "flat-medical", "flat-picture", "flat-anatomy", "flat-copy", "flat-trust"];
const issue = (severity: string, target = "script", line = "s2") => ({ line, severity, problem: "This could be misread by a viewer.", fix: "Say it more plainly next time.", target, also_in_video: "yes" });

await test("a good video goes through every flat space check, and nothing is written, drawn or voiced again", async () => {
  const w = world(), p = await check(w);
  assert.equal(p.state.status, "ready", `${p.state.reason}`);
  for (const name of CHECKERS) assert.ok((w.counts[name] ?? 0) >= 1, `${name} ran`);
  for (const name of ["flat-writer", "flat-shots", "flat-post", "flat-lessons", "render", "voice", "mix", "finish", "cover"]) assert.equal(w.counts[name], undefined, `${name} must not run`);
  assert.equal(w.counts.hear, 1); assert.ok(w.counts.gates); assert.ok(w.counts.control, "the picture check had planted faults to find");
  assert.equal(w.envs.hear.B2_KEY_ID, undefined);
});

const queue = async (w: World, p: any, sent: any[], items: any[] = []) => {
  const push = async (_m: string, make: any) => { sent.push(_m); const f = make(() => undefined); if (f) Object.assign(sent, { files: f }); };
  const posting = connectedPosting(push as any, async () => { sent.push("cover"); }, "hero-diorama"), up: Record<string, string> = {};
  const problem = await finalizePiece(p, { ...w.deps, posting }, {
    items: () => items, assetSha: async (_t, name) => up[name], upload: async (_t, files) => { for (const x of files) up[x.split(/[\\/]/).pop()!] = fileSha(x)!; }, archive: async () => "b2://x",
  }, "real");
  return { problem, up, item: p.state.status === "queued" ? JSON.parse((sent as any).files[`data/queue/2026-12-03/${p.state.id}.json`]) : undefined };
};
/** Checked with the real posting code, so the hashes in the checks are the ones the publisher works out. */
const real = (w: World) => { w.deps = { ...w.deps, posting: connectedPosting((async () => undefined) as any, async () => undefined, "hero-diorama") }; return w; };

await test("it books with a record the real publisher accepts, that names the format and holds no private text", async () => {
  const w = real(world()), p = await check(w), sent: any[] = [];
  assert.equal(p.state.status, "ready", `${p.state.reason}`);
  const { item, problem } = await queue(w, p, sent);
  assert.equal(problem, undefined);
  assert.deepEqual([item.format, item.release.format, item.release.approved.by, item.media.tiktok_cover_ms], ["hero-diorama", "hero-diorama", "automation", 1500]);
  assert.deepEqual(releaseProblems(item, { video: p.sha(p.video), cover: p.sha(p.cover) }), []);
  assert.match(sent.find(x => String(x).includes("queue")), /^hero-diorama: queue /);
  assert.ok(!JSON.stringify(item).includes(CANARY.report));
  // the same item is refused the moment the owner turns the automation off
  switches({ automation: false });
  assert.match(releaseProblems(item, { video: p.sha(p.video), cover: p.sha(p.cover) }).join("; "), /automation may not approve/);
});

await test("each of the owner's switches alone stops it, before any AI is used and at booking", async () => {
  const at = { date: "2026-12-03", piece: "S7" };
  assert.equal(notReady([], at), undefined);
  for (const o of [{ approved: false }, { automation: false }, { automation: "true" }, { automation: undefined }, { perDay: 0 }, { perDay: undefined }, { perDay: 4 }, { perDay: 1.5 }, { perDay: "3" }]) {
    switches(o); assert.ok(notReady([], at), JSON.stringify(o));
  }
  switches({ perDay: 0 });
  assert.equal(heroQuota("short"), 0);
  switches(); assert.equal(heroQuota("short"), 3); assert.equal(heroQuota("long"), 0);
  assert.match(notReady([{ date: "2026-12-03", id: "S7-something" }], at)!, /already used/);
  const w = real(world()), p = await check(w);
  switches({ perDay: 0 });
  assert.match((await queue(w, p, [])).problem!, /no free slot/);
  switches({ automation: false });
  await assert.rejects(queue(w, p, []), /isn't connected|not connected/i);
});

await test("flat space's own switch doesn't let this format through, and this one doesn't open flat space", () => {
  config.flatSpace = { automationMayApprove: true }; config.heroDiorama = { automationMayApprove: false, shortPerDay: 3 };
  assert.deepEqual([connectedPosting().connected, connectedPosting(undefined, undefined, "hero-diorama").connected], [true, false]);
  config.flatSpace = { automationMayApprove: false }; config.heroDiorama = { automationMayApprove: true, shortPerDay: 3 };
  assert.deepEqual([connectedPosting().connected, connectedPosting(undefined, undefined, "hero-diorama").connected], [false, true]);
});

await test("Shorts of the other format count towards the day, so formats never stack", async () => {
  const w = real(world()), p = await check(w);
  switches({ perDay: 1 });
  const first = await queue(w, p, []);
  const day = (x: any) => x.posts[0].slot;
  const other = { ...first.item, id: "S1-other", format: "flat-space" };
  const w2 = real(world()), p2 = await check(w2);
  const second = await queue(w2, p2, [], [other]);
  assert.ok(second.problem || Date.parse(day(second.item)) - Date.parse(day(other)) >= 12 * 3600_000, "the same day was used twice");
});

await test("a must-fix from any check stops it, with no fix round, and it can't be booked", async () => {
  for (const name of ["flat-medical", "flat-copy", "flat-trust"]) {
    const w = real(world());
    w.answer[name] = o => { o.issues = [issue("must")]; if (o.verdict) o.verdict = "REVISE"; };
    const p = await check(w);
    assert.equal(p.state.status, "skipped", name);
    assert.equal(w.counts["flat-predict"], undefined, "no score for a video that can't post");
    await assert.rejects(queue(w, p, []), /isn't ready/);
  }
  const w = world();
  w.answer["flat-anatomy"] = o => { o.checklist[0].result = "fail"; o.issues = [{ at: 1, frame: "f1", line: "organ_shape_place_count", severity: "must", problem: "The organ is on the wrong side.", fix: "Move it.", target: "shots" }]; };
  assert.equal((await check(w)).state.status, "skipped", "anatomy");
});

await test("a should-fix from the medical or trust check books with a warning, by the owner's setting, and blocks without it", async () => {
  const should = (o: any) => { o.issues = [issue("should")]; o.verdict = "REVISE"; o.looked_at[0].result = "fail"; };
  const w = real(world()); w.answer["flat-medical"] = should;
  const p = await check(w);
  assert.equal(p.state.status, "ready", `${p.state.reason}`);
  assert.ok(p.state.warnings?.some(x => /medical/.test(x)));
  assert.ok((await queue(w, p, [])).item);
  config.flatSpace = { automationMayApprove: false, shouldFindings: "block" };
  const w2 = real(world()); w2.answer["flat-medical"] = should;
  assert.equal((await check(w2)).state.status, "skipped");
});

await test("the fact check: false, unsupported or unsafe stops it before the picture checks; a should-fix goes on the record", async () => {
  const bad: [string, (o: any) => void][] = [
    ["a must-fix", o => { o.verdict = "REVISE"; o.findings = [{ line: "s1", severity: "must", problem: "This is wrong as said.", fix: "Say it right." }]; }],
    ["an unsupported claim", o => { o.claims[0].result = "unsupported"; }],
    ["a conflict", o => { o.claims[0].result = "conflict"; }],
    ["HOLD", o => { o.verdict = "HOLD"; }],
    ["REVISE with no finding", o => { o.verdict = "REVISE"; }],
    ["a medicine action", o => { o.medicine_actions = [{ where: "s1", text: "Stop taking it.", why: "It tells the viewer to stop." }]; }],
    ["a line that wasn't checked", o => { o.claims.pop(); }],
    ["a different care value", o => { o.care[0].care = "urgent"; }],
  ];
  for (const [name, change] of bad) {
    const w = world(); w.answer["flat-fact-check"] = o => { change(o); };
    const p = await check(w);
    assert.equal(p.state.status, "skipped", name); assert.equal(w.counts["flat-medical"], undefined, `${name}: nothing after it ran`);
  }
  const w = world();
  w.answer["flat-fact-check"] = o => { o.verdict = "REVISE"; o.findings = [{ line: "s1", severity: "should", problem: "This could be misread.", fix: "Add the limit." }]; };
  const p = await check(w);
  assert.equal(p.state.status, "ready", `${p.state.reason}`);
  assert.equal((w.tasks.find(t => t.name === "flat-medical")!.input as any).earlier_findings.length, 1, "the medical check has to settle it");
});

await test("a broken file, a machine error or a voice that isn't heard right stops it before any AI", async () => {
  const w = world(); w.gateErrors = ["black at the start"];
  assert.equal((await check(w)).state.status, "skipped");
  const w2 = world(); w2.tool.hear = () => 6;
  assert.equal((await check(w2)).state.status, "skipped");
  const w3 = world(); w3.measured = undefined; w3.tool.hear = (_p, args) => { writeFileSync(args[args.indexOf("--report") + 1], JSON.stringify({ ok: true, problems: [], sha256: "0".repeat(64) })); };
  assert.equal((await check(w3)).state.status, "skipped", "a report for another file");
  for (const x of [w, w2, w3]) for (const name of CHECKERS) assert.equal(x.counts[name], undefined, name);
});

await test("files that don't belong together are refused, and the reason names the fault", () => {
  const bad: [string, (f: Files) => void, RegExp][] = [
    ["other words on screen", f => { f.timeline.shots[1].words[0][1] = "never"; }, /captions don't match/],
    ["a missing caption word", f => { f.timeline.shots[0].words.pop(); }, /captions don't match/],
    ["another label", f => { f.timeline.shots[0].lab = "Heart"; }, /label or note/],
    ["another length", f => { f.timeline.dur += 1; }, /different lengths/],
    ["a scene missing from the voice", f => { f.timing.scenes.pop(); }, /scenes aren't the script's/],
    ["a shot missing from the page", f => { f.timeline.shots.pop(); }, /shots aren't the script's/],
    ["no topic", f => { delete f.script.topic; }, /topic/],
    ["an unknown care value", f => { f.script.shots[0].care = "calm"; }, /care value/],
    ["no disclaimer in the posts", f => { f.pack.social.youtube_short_description = "Short text."; }, /maker's files can't be used/],
    ["TikTok's cover after the end", f => { f.pack.tiktok_cover_ms = 9e6; }, /cover moment/],
  ];
  for (const [name, change, why] of bad) assert.throws(() => piece(world(), change), why, name);
  assert.ok(disclaimer().length > 20 && SOURCE.startsWith("https://"));
});

await test("stray tags, too many hashtags and a long TikTok caption are put right in code, and said", () => {
  const p = piece(world(), f => {
    f.pack.social.instagram_caption += " #One #Two #Three #Four #Five #Six"; f.pack.tags.push("quantum teapot");
    f.pack.social.tiktok_caption = f.pack.social.tiktok_caption.replace("Not medical", "Your blood carries the carbon there. ".repeat(8) + "Not medical");
  }), post = p.json<any>("post.json");
  assert.ok((post.social.instagram_caption.match(/#\w+/g) ?? []).length <= 5); assert.ok(!post.tags.includes("quantum teapot"));
  assert.match(post.social.tiktok_caption, /Not medical advice/); assert.ok(p.state.warnings?.length);
});

await test("a checked file that changes afterwards can't be booked", async () => {
  const w = real(world()), p = await check(w);
  writeFileSync(p.path(p.video), "another video");
  await assert.rejects(queue(w, p, []));
});

await test("a test run is never booked, and a flat space piece still says flat-space with no format in its record", async () => {
  const w = real(world()), p = await check(w, undefined, "test");
  assert.equal(p.state.status, "made");
  await assert.rejects(queue(w, p, []), /test run/);
  const flat = newPiece(world()).p;
  assert.deepEqual([formatOf(flat), formatOf(p)], ["flat-space", "hero-diorama"]);
});

process.chdir(REPO);
rmSync(base, { recursive: true, force: true });
if (failed.length) { console.error(`hero-book-selftest: ${passed} passed, ${failed.length} FAILED: ${failed.join(" | ")}`); process.exit(1); }
console.log(`hero-book-selftest: ${passed} tests passed`);
