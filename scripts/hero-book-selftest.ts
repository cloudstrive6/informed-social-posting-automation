/**
 * Hero Science Diorama Shorts, from topic to booking: npx tsx scripts/hero-book-selftest.ts
 * No network, keys, agents or private data: the flat space test world (flat-make-fixtures.ts) fakes everything outside,
 * and `filmed` stands in for the film's maker.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { base, CANARY, draft, fileSha, limits, newPiece, REPO, SOURCE, topic, world, type World } from "./flat-make-fixtures.js";

const { config } = await import("../src/lib/config.js");
const hero = await import("../src/hero/piece.js");
const cli = await import("../src/hero/cli.js");
const signs = await import("../src/hero/signs.js");
const words = await import("../src/flat/words.js");
const { connectedPosting } = await import("../src/flat/posting.js");
const { finalizePiece, formatOf, slotDay } = await import("../src/flat/release.js");
const settings = await import("../src/flat/settings.js"), { heroQuota } = settings;
const { beginRun, runSteps } = await import("../src/flat/state.js"), { keepOtherScenes, makeSteps, SWAP_JOB } = await import("../src/flat/make.js");
const { folderStore, restorePiece, savePiece, savedStates } = await import("../src/flat/store.js");
const { releaseProblems } = await import("../src/publish/release.js");
type PieceT = import("../src/flat/state.js").Piece;

let passed = 0; const failed: string[] = [];
const live = structuredClone({ paused: config.paused, heroDiorama: config.heroDiorama, flatSpace: config.flatSpace });
/** The owner's switches, set here so a change to the live settings never breaks a test. */
function switches(o: { approved?: boolean; automation?: unknown; perDay?: unknown } = {}) {
  config.paused = { ...live.paused!, formats: ["flat-vector"], approvedFormats: ["flat-space", ...(o.approved === false ? [] : ["hero-diorama"])] };
  config.heroDiorama = { automationMayApprove: "automation" in o ? o.automation as boolean : true, shortPerDay: "perDay" in o ? o.perDay as number : 3 };
  config.flatSpace = { automationMayApprove: false, shouldFindings: "warn" };
}
/** `npx tsx scripts/hero-book-selftest.ts 2/3` runs the second of three parts. Every test stands alone. */
const part = /^([1-9]\d*)\/([1-9]\d*)$/.exec(process.argv[2] ?? "");
if (process.argv[2] && (!part || Number(part[1]) > Number(part[2]))) throw new Error("the part must look like 2/3");
let seen = 0;
async function test(name: string, fn: () => unknown) {
  if (part && seen++ % Number(part[2]) !== Number(part[1]) - 1) return;
  const { log, warn, error } = console; console.log = console.warn = console.error = () => undefined;
  let e: Error | undefined;
  try { switches(); await fn(); passed++; } catch (x) { e = x as Error; failed.push(name); }
  finally { Object.assign(console, { log, warn, error }); Object.assign(config, structuredClone(live)); }
  if (e) console.error(`TEST FAILED: ${name}\n  ${e.stack?.split("\n").slice(0, 8).join("\n  ")}`);
}

const sceneNotes = (i: any) => ({
  scenes: i.scenes.map((s: any, n: number) => ({ scene: s.scene, label: `Place ${"ABCDEFGHIJKLMN"[n]}`, stress: s.text.split(" ").at(-1).replace(/[^\w'-]/g, "") })),
  picture_facts: [1, 2, 3].map(n => ({ fact: `The lungs sit in this place in the chest, fact ${n}, seen from A, B, C, D, E, F, G and H.`, source: SOURCE })),
});
const labelsOk = (i: any) => ({ labels: i.scenes.map((x: any) => ({ scene: x.scene, result: "pass", why: "" })) });
/** The fixture's script is about no medicine and it isn't its turn, so it has no advice scene in this format. */
const notTaken = (o: any) => { o.taken = { answer: "no", why: "It is only about what the body does." }; };
const noAdvice = (o: any) => {
  const at = o.scenes.findIndex((s: any) => s.care === "advice"); if (at < 0) return;
  o.scenes.splice(at, 1); o.beats.splice(at, 1);
  o.scenes[2].text = "But how does that carbon get all the way to your lungs?"; // enough words without that scene
  o.scenes.forEach((s: any, i: number) => { s.id = `s${i + 1}`; }); o.beats.forEach((b: any, i: number) => { b.scene = `s${i + 1}`; });
};
const heroWorld = (): World => {
  const w = world();
  w.answer["flat-writer"] = noAdvice; w.answer["flat-fact-check"] = notTaken;
  // the real posting code, so the hashes in the checks are the ones the publisher works out
  w.deps = { ...w.deps, limits: { ...hero.heroLimits, long: limits.long }, posting: connectedPosting((async () => undefined) as any, async () => undefined, "hero-diorama") };
  w.answer["flat-scenes"] = (_o, t) => sceneNotes(t.input);
  w.answer["flat-label-check"] = (_o, t) => labelsOk(t.input);
  w.answer["flat-post"] = o => { o.cover.shot = "h1"; };
  return w;
};
let n = 0;
function start(w: World, mode: "real" | "test" = "real"): PieceT {
  const p = hero.newHeroPiece(join(base, `hero-${++n}`), { date: "2026-12-03", piece: "S60", mode, topic: structuredClone(topic) });
  p.write("lessons-in.json", []); p.write("recent-in.json", []); p.write("recent-videos.json", { this_format: [], published_by_the_channel: [] });
  w.piece = p;
  return p;
}
/** The jobs before the film: the login, the voice, the login. */
async function wordsOf(w: World, mode?: "real" | "test") {
  const p = start(w, mode);
  for (const needs of ["claude", "voice", "claude"] as const) await runSteps(p, hero.heroSteps, w.deps, needs);
  return p;
}
type Film = { script: any; timeline: any; cover: any; signs: any };
/** The film's maker: captions one word at a time, and its labels and notes from the script it was given. */
function filmed(p: PieceT, change: (f: Film) => void = () => undefined, leave: string[] = []) {
  const script = p.json<any>("film-script.json"), t = p.json<any>("timing.json");
  const f: Film = { script, cover: { tiktok_cover_ms: Math.round((t.scenes[3].start + t.scenes[3].end) * 500) }, signs: [{ t0: 1, t1: 2, text: "Blood" }], timeline: { dur: t.duration, shots: script.shots.map((s: any, i: number) => ({
    s: i, lab: s.lab, ...(s.note ? { note: s.note } : {}), t0: i ? t.scenes[i].start - 0.05 : 0, t1: t.scenes[i + 1] ? t.scenes[i + 1].start - 0.05 : t.duration,
    words: t.scenes[i].words.map((w: any) => { const x = hero.shown(w.w); return [w.start, x, s.key.includes(x.toLowerCase()) ? 1 : 0]; }) })) } };
  mkdirSync(p.path("film"), { recursive: true });
  for (const name of ["final.mp4", "cover.jpg"]) if (!leave.includes(name)) writeFileSync(p.path(`film/${name}`), `${name} ${n}`);
  Object.assign(f.cover, { words: script.cover.words, video_sha256: p.sha("film/final.mp4"), cover_sha256: p.sha("film/cover.jpg") });
  change(f);
  for (const [name, x] of Object.entries({ "script.json": f.script, "timeline.json": f.timeline, "cover.json": f.cover, "signs.json": f.signs })) if (!leave.includes(name)) writeFileSync(p.path(`film/${name}`), JSON.stringify(x));
}
async function checked(w: World, p: PieceT) { for (const needs of ["local", "claude"] as const) await runSteps(p, hero.heroSteps, w.deps, needs); return p; }
async function whole(w: World, mode?: "real" | "test") { const p = await wordsOf(w, mode); assert.ok(hero.waitsForFilm(p), `${p.state.status}: ${p.state.reason}`); filmed(p); return checked(w, p); }
const queue = async (w: World, p: PieceT, sent: any[] = [], items: any[] = []) => {
  const push = async (m: string, make: any) => { sent.push(m); const f = make(() => undefined); if (f) Object.assign(sent, { files: f }); };
  const posting = connectedPosting(push as any, async () => { sent.push("cover"); }, "hero-diorama"), up: Record<string, string> = {};
  const problem = await finalizePiece(p, { ...w.deps, posting }, {
    items: () => items, assetSha: async (_t, name) => up[name], upload: async (_t, files) => { for (const x of files) up[x.split(/[\\/]/).pop()!] = fileSha(x)!; }, archive: async () => "b2://x",
  }, "real");
  return { problem, item: p.state.status === "queued" ? JSON.parse((sent as any).files[`data/queue/2026-12-03/${p.state.id}.json`]) : undefined };
};
const CHECKERS = ["flat-medical", "flat-picture", "flat-anatomy", "flat-copy", "flat-trust"];
const issue = (severity: string, target = "script", line = "s2") => ({ line, severity, problem: "This could be misread by a viewer.", fix: "Say it more plainly next time.", target, also_in_video: "yes" });

await test("the words, fact check, post and voice are all done before the film, and then the piece waits", async () => {
  const w = heroWorld(), p = await wordsOf(w);
  assert.ok(hero.waitsForFilm(p), `${p.state.status}: ${p.state.reason}`);
  for (const name of ["flat-writer", "flat-fact-check", "flat-scenes", "flat-post", "voice"]) assert.equal(w.counts[name], 1, name);
  for (const name of [...CHECKERS, "flat-shots", "flat-lessons", "validate", "render", "mix", "finish", "cover", "cover-try"]) assert.equal(w.counts[name], undefined, `${name} must not run`);
  assert.equal(w.claims.size, 1, "one paid claim"); assert.ok(w.voiceRecords.length >= 2, "its cost is recorded");
  const s = p.json<any>("film-script.json"), d = p.json<any>("draft.json");
  assert.deepEqual(s.shots.map((x: any) => [x.s, x.text, x.care]), d.scenes.map((x: any, i: number) => [i, x.text, x.care]));
  assert.equal(s.shots[1].note, d.scenes[1].limits[0]); assert.equal(s.shots[0].note, undefined);
  assert.equal(s.picture_facts.length, 3); assert.equal(s.cover.words, p.json<any>("post.json").cover.words); assert.equal(s.topic.pillar, topic.pillar);
  await runSteps(p, hero.heroSteps, w.deps, "claude");
  assert.ok(hero.waitsForFilm(p), "another run with the login changes nothing");
});

await test("the film then goes through every flat space check, and it books with a record the real publisher accepts", async () => {
  const w = heroWorld(), p = await whole(w), sent: any[] = [];
  assert.equal(p.state.status, "ready", `${p.state.reason}`);
  for (const name of [...CHECKERS, "flat-predict"]) assert.ok((w.counts[name] ?? 0) >= 1, `${name} ran`);
  assert.ok(w.counts.hear && w.counts.gates && w.counts.control, "the listening check, the machine check and the planted faults");
  assert.equal(w.counts.voice, 1); assert.equal(w.counts["flat-writer"], 1);
  const { item, problem } = await queue(w, p, sent);
  assert.equal(problem, undefined);
  assert.deepEqual([item.format, item.release.format, item.release.approved.by, item.media.tiktok_cover_ms], ["hero-diorama", "hero-diorama", "automation", p.json<any>("film/cover.json").tiktok_cover_ms]);
  assert.deepEqual(releaseProblems(item, { video: p.sha(p.video), cover: p.sha(p.cover) }), []);
  assert.match(sent.find(x => String(x).includes("queue")), /^hero-diorama: queue /);
  const text = JSON.stringify(item);
  for (const x of [CANARY.report, "picture_facts", "But how does that carbon", base.slice(-12)]) assert.ok(!text.includes(x), "no private text in the public item");
  switches({ automation: false });
  assert.match(releaseProblems(item, { video: p.sha(p.video), cover: p.sha(p.cover) }).join("; "), /automation may not approve/);
});

await test("each of the owner's switches alone stops it, before any AI and at booking", async () => {
  assert.equal(cli.notReady(), undefined);
  for (const o of [{ approved: false }, { automation: false }, { automation: "true" }, { automation: undefined }, { perDay: 0 }, { perDay: undefined }, { perDay: 4 }, { perDay: 1.5 }, { perDay: "3" }]) {
    switches(o); assert.ok(cli.notReady(), JSON.stringify(o));
  }
  switches(); assert.equal(heroQuota("short"), 3); assert.equal(heroQuota("long"), 0);
  const w = heroWorld(), p = await whole(w);
  switches({ perDay: 0 });
  assert.match((await queue(w, p)).problem!, /no free slot/);
  switches({ automation: false });
  await assert.rejects(queue(w, p), /isn't connected|not connected/i);
});

await test("the live settings leave this format off", () => {
  Object.assign(config, structuredClone(live));
  if (!(live.paused?.approvedFormats ?? []).includes("hero-diorama")) assert.ok(cli.notReady());
});

await test("flat space's switch doesn't let this format through, and this one doesn't open flat space", () => {
  const on = () => [connectedPosting().connected, connectedPosting(undefined, undefined, "hero-diorama").connected];
  config.flatSpace = { automationMayApprove: true }; config.heroDiorama = { automationMayApprove: false, shortPerDay: 3 };
  assert.deepEqual(on(), [true, false]);
  config.flatSpace = { automationMayApprove: false }; config.heroDiorama = { automationMayApprove: true, shortPerDay: 3 };
  assert.deepEqual(on(), [false, true]);
  assert.equal(formatOf(newPiece(world()).p), "flat-space");
});

await test("Shorts of the other format count towards the day, so formats never stack", async () => {
  switches({ perDay: 1 });
  const w = heroWorld(), first = await queue(w, await whole(w)), slot = (x: any) => x.posts[0].slot;
  const other = { ...first.item, id: "S1-other", format: "flat-space" };
  const w2 = heroWorld(), second = await queue(w2, await whole(w2), [], [other]);
  assert.equal(second.problem, undefined);
  assert.notEqual(slotDay(slot(second.item)), slotDay(slot(other)), `${slot(second.item)} ${slot(other)}`);
});

await test("a must-fix in the words goes back to the writer, and one that stays stops it before anything is paid for", async () => {
  const bad = (o: any) => { notTaken(o); o.verdict = "REVISE"; o.findings = [{ line: "s1", severity: "must", problem: "This is wrong as said.", fix: "Say it right." }]; };
  const w = heroWorld(); w.answer["flat-fact-check"] = (o, _t, k) => { notTaken(o); if (k === 0) bad(o); };
  assert.ok(hero.waitsForFilm(await wordsOf(w))); assert.equal(w.counts["flat-writer"], 2);
  const w2 = heroWorld(); w2.answer["flat-fact-check"] = bad;
  assert.equal((await wordsOf(w2)).state.status, "skipped"); assert.equal(w2.counts.voice, undefined);
  const w3 = heroWorld(); w3.answer["flat-fact-check"] = o => { notTaken(o); o.medicine_actions = [{ where: "s1", text: "Stop taking it.", why: "It tells the viewer to stop." }]; };
  assert.equal((await wordsOf(w3)).state.status, "skipped"); assert.equal(w3.counts.voice, undefined);
});

await test("a should-fix left on the script after the last draft warns, and the film still books, even when the medical check still sees it", async () => {
  const mild = (o: any) => { notTaken(o); o.verdict = "REVISE"; o.findings = [{ line: "s1", severity: "should", problem: "Stronger than its evidence.", fix: "Say often." }]; };
  for (const verdict of ["PASS", "REVISE"]) {
    const w = heroWorld(); w.answer["flat-fact-check"] = mild;
    w.answer["flat-medical"] = (o: any) => { o.verdict = verdict; for (const x of o.settled) x.how = "still_open"; };
    const p = await whole(w);
    assert.equal(p.state.status, "ready", `${verdict}: ${p.state.reason}`); assert.equal(w.counts["flat-writer"], 5);
    assert.ok(p.state.warnings?.some(x => /^script: should-fix/.test(x))); assert.ok((await queue(w, p)).item);
  }
  // a part that failed without a reason beside it: the medical check is asked once more, and the film books
  const again = heroWorld(); again.answer["flat-fact-check"] = mild;
  again.answer["flat-medical"] = (o: any, _t: unknown, n: number) => { if (n) return; o.verdict = "REVISE"; o.looked_at.find((x: any) => x.part === "sources_and_claims").result = "fail"; for (const x of o.settled) x.how = "still_open"; };
  const asked = await whole(again); assert.equal(asked.state.status, "ready", `${asked.state.reason}`); assert.ok(again.counts["flat-medical"] >= 2);
  // a must-fix the medical check finds still stops it
  const w = heroWorld(); w.answer["flat-fact-check"] = mild;
  w.answer["flat-medical"] = (o: any) => { o.verdict = "REVISE"; o.issues = [issue("must")]; for (const x of o.settled) x.how = "still_open"; };
  assert.equal((await whole(w)).state.status, "skipped");
});

await test("scene notes: each rule refuses on its own, by name", async () => {
  const d = draft(), base0 = sceneNotes({ scenes: d.scenes.map(x => ({ scene: x.id, text: x.text })) });
  // every word used below is in a fact, so only the rule under test can refuse it
  base0.picture_facts[0].fact += " One two three four five fat melts skip stop your shot medicine Zepbound lungs lungsies cures diabetes insulin another hormone 90.";
  assert.deepEqual(hero.sceneNoteProblems(base0, d, [SOURCE]), []);
  const bad: [string, RegExp, (o: any) => void][] = [
    ["a missing scene", /exactly one entry/, o => { o.scenes.pop(); }], ["five words", /more than 4 words/, o => { o.scenes[1].label = "one two three four five"; }], ["a sentence", /no sentence marks/, o => { o.scenes[1].label = "Fat melts."; }],
    ["a number", /a number the scene doesn't say/, o => { o.scenes[1].label = "Lungs 90"; }], ["a medicine", /names a medicine/, o => { o.scenes[1].label = "Zepbound"; }], ["the same twice", /same label/, o => { o.scenes[1].label = o.scenes[0].label; }],
    ["too long", /more than 26 letters/, o => { o.scenes[1].label = "Lungs lungs lungs lungsies"+"s"; }], ["a word from nowhere", /isn't in the script/, o => { o.scenes[1].label = "Magic"; }], ["words from a corrected line", /isn't in the script/, o => { o.scenes[0].label = "Burned energy"; }],
    ["an order about a medicine", /s2: its label/, o => { o.scenes[1].label = "Stop your medicine"; }],
    ["a stress word that isn't there", /isn't one word/, o => { o.scenes[0].stress = "danger"; }], ["a page it didn't open", /isn't an allowed page/, o => { o.picture_facts[0].source = "https://www.nhs.uk/x"; }], ["a site that isn't allowed", /isn't an allowed page/, o => { o.picture_facts[0].source = "https://example.com/x"; }],
  ];
  for (const [name, why, change] of bad) { const o = structuredClone(base0); change(o); assert.match(hero.sceneNoteProblems(o, d, [SOURCE, "https://example.com/x"]).join("; "), why, name); }
  const other = draft(); other.scenes[3].text = "You see, another hormone tells your brain to rest."; const o = structuredClone(base0); o.scenes[3].label = "Insulin"; o.scenes[3].stress = "brain";
  assert.match(hero.sceneNoteProblems(o, other, [SOURCE]).join("; "), /names a hormone while/);
});

await test("scene notes that stay bad stop the piece before the voice, and a second reader can refuse a label", async () => {
  const w = heroWorld(); w.answer["flat-scenes"] = (_o, t) => { const o = sceneNotes(t.input); o.scenes.pop(); return o; };
  assert.equal((await wordsOf(w)).state.status, "skipped"); assert.deepEqual([w.counts["flat-scenes"], w.counts.voice], [3, undefined]);
  const w2 = heroWorld(); w2.answer["flat-scenes"] = (_o, t, k) => { const o = sceneNotes(t.input); if (k === 0) o.scenes.pop(); return o; };
  assert.ok(hero.waitsForFilm(await wordsOf(w2)));
  const refuse = (o: any) => { o.labels[1] = { ...o.labels[1], result: "fail", why: "The scene denies it." }; };
  const w3 = heroWorld(); w3.answer["flat-label-check"] = (_o, t, k) => { const o = labelsOk(t.input); if (k === 0) refuse(o); return o; };
  assert.ok(hero.waitsForFilm(await wordsOf(w3))); assert.equal(w3.counts["flat-scenes"], 2);
  const w4 = heroWorld(); w4.answer["flat-label-check"] = (_o, t) => { const o = labelsOk(t.input); refuse(o); return o; };
  assert.equal((await wordsOf(w4)).state.status, "skipped"); assert.equal(w4.counts.voice, undefined);
});

await test("a film is ordered twice at most, and never when one is already here", async () => {
  const p = await wordsOf(heroWorld());
  assert.ok(hero.orderFilm(p)); filmed(p); assert.equal(hero.orderFilm(p), false); assert.equal(p.state.status, "making"); assert.equal(p.state.hero!.films, 1);
  rmSync(p.path("film/final.mp4")); assert.ok(hero.orderFilm(p)); assert.equal(hero.orderFilm(p), false);
  assert.match(p.state.reason!, /no film came back/);
});

await test("with too few AI starts left for a whole film the piece waits: no try, no run, and it goes on later", async () => {
  const p = await wordsOf(heroWorld()); p.state.runs = 1;
  for (const left of [undefined, hero.FILM_CALLS, 70]) assert.equal(hero.holdFilm(p, left), false, String(left));
  for (const left of [0, hero.FILM_CALLS - 1]) {
    p.state.runs = 1;
    assert.equal(hero.holdFilm(p, left), true); assert.deepEqual([p.state.status, p.state.reason, p.state.runs, p.state.hero!.films ?? 0], ["paused", "budget", 0, 0]);
    assert.equal(hero.orderFilm(p), false, "nothing is ordered while it waits");
    beginRun(p); assert.equal(p.state.status, "making"); assert.ok(hero.waitsForFilm(p), "the next run goes on with it");
  }
  assert.ok(hero.orderFilm(p, "2026-12-01")); filmed(p); assert.equal(hero.holdFilm(p, 0, "2026-12-01"), false, "a film that is already here never waits");
  rmSync(p.path("film/final.mp4")); p.state.runs = 1;
  assert.equal(hero.holdFilm(p, 70, "2026-12-01"), true, "never twice on one day"); assert.deepEqual([p.state.reason, p.state.runs, p.state.hero!.films], ["film", 0, 1]); assert.ok(cli.WAITS.film);
  beginRun(p); assert.equal(hero.holdFilm(p, 70, "2026-12-02"), false, "the next day it may"); assert.ok(hero.orderFilm(p, "2026-12-02")); assert.equal(hero.holdFilm(p, 0), false, "a piece out of tries is stopped, not kept waiting"); assert.equal(hero.orderFilm(p), false); assert.match(p.state.reason!, /no film came back/);
  assert.match(cli.WAITS.budget, /AI starts/);
  // the day is the AI meter's (it changes at 11:00 UTC), not the audience's (05:00 UTC): a wait that ended early would spend the last try on nothing
  const q = await wordsOf(heroWorld()), real = Date.now, at = (iso: string) => { Date.now = () => Date.parse(iso); };
  try {
    at("2026-12-10T20:17:00Z"); assert.ok(hero.orderFilm(q)); q.state.runs = 1; assert.equal(hero.holdFilm(q, 70), true);
    at("2026-12-11T06:17:00Z"); beginRun(q); assert.equal(hero.holdFilm(q, 70), true, "a new day in New York, the same day for the meter");
    at("2026-12-11T13:17:00Z"); beginRun(q); assert.equal(hero.holdFilm(q, 70), false); assert.ok(hero.orderFilm(q));
  } finally { Date.now = real; }
  // the number comes from the maker's own workflow: one write, a look in every review, a fix after every review but the last
  const y = readFileSync(join(REPO, ".github/workflows/hsd-maker.yml"), "utf8"), n = (re: RegExp) => (y.match(re) ?? []).length, reviews = n(/round\.sh review \d/g);
  assert.equal(n(/maker\.mjs write/g) + reviews + (reviews - 1), hero.FILM_CALLS);
});

await test("a film that came back late is used, even after the last order; one nobody ordered is not", async () => {
  const p = await wordsOf(heroWorld()), s = cli.heroStore(folderStore(join(base, "store-late"))), send = async () => { filmed(p); for (const f of hero.FILM_FILES) await s.upload(`h/out/${f}`, p.path(`film/${f}`)); rmSync(p.path("film"), { recursive: true }); };
  await send(); assert.equal(await cli.returned(s, p, "h/out"), false);
  assert.ok(hero.orderFilm(p)); assert.ok(hero.orderFilm(p)); await cli.sendIn(s, p, "h/in", "h/out"); assert.equal(await cli.returned(s, p, "h/out"), false);
  await send(); assert.equal(await cli.returned(s, p, "h/out"), true); assert.equal(hero.orderFilm(p), false); assert.equal(p.state.status, "making"); assert.equal(p.state.hero!.films, 2);
});

await test("a note that can't be read in its scene goes back to the writer", () => {
  const rule = hero.heroLimits.noteProblem!;
  assert.deepEqual(rule(["Amounts aren't compared."], "Most of its mass leaves as carbon dioxide."), []); assert.match(rule(["Amounts aren't compared."], "It leaves.").join(), /can't be read/); assert.deepEqual(rule([], "Yes."), []);
});

await test("a must-fix on the film stops it, with no fix round, and it can't be booked", async () => {
  for (const name of ["flat-medical", "flat-copy", "flat-trust"]) {
    const w = heroWorld();
    w.answer[name] = o => { o.issues = [issue("must", name === "flat-copy" ? "post" : "script")]; if (o.verdict) o.verdict = "REVISE"; };
    const p = await whole(w);
    assert.equal(p.state.status, "skipped", name);
    assert.deepEqual([w.counts["flat-predict"], w.counts["flat-writer"], w.counts["flat-post"], w.counts.voice, p.state.postRounds], [undefined, 1, 1, 1, undefined], name);
    await assert.rejects(queue(w, p), /isn't ready/);
  }
  const w = heroWorld();
  w.answer["flat-anatomy"] = o => { o.checklist[0].result = "fail"; o.issues = [{ at: 1, frame: "f1", line: "organ_shape_place_count", severity: "must", problem: "The organ is on the wrong side.", fix: "Move it.", target: "shots" }]; };
  assert.equal((await whole(w)).state.status, "skipped", "anatomy");
});

await test("a should-fix on the film books with a warning, by the owner's setting, and blocks without it", async () => {
  const should = (o: any) => { o.issues = [issue("should")]; o.verdict = "REVISE"; o.looked_at[0].result = "fail"; };
  const w = heroWorld(); w.answer["flat-medical"] = should;
  const p = await whole(w);
  assert.equal(p.state.status, "ready", `${p.state.reason}`);
  assert.ok(p.state.warnings?.some(x => /medical/.test(x))); assert.ok((await queue(w, p)).item);
  config.flatSpace = { automationMayApprove: false, shouldFindings: "block" };
  const w2 = heroWorld(); w2.answer["flat-medical"] = should;
  assert.equal((await whole(w2)).state.status, "skipped");
});

await test("a broken file, a machine error or a voice that isn't heard right stops it before the film's AI checks", async () => {
  const w = heroWorld(); w.gateErrors = ["black at the start"];
  const w2 = heroWorld(); w2.tool.hear = () => 6;
  const w3 = heroWorld(); w3.tool.hear = (_p, args) => { writeFileSync(args[args.indexOf("--report") + 1], JSON.stringify({ ok: true, problems: [], sha256: "0".repeat(64) })); };
  for (const x of [w, w2, w3]) { assert.equal((await whole(x)).state.status, "skipped"); for (const name of CHECKERS) assert.equal(x.counts[name], undefined, name); }
});

await test("a film that doesn't match the script and voice is refused, and the reason names the fault", async () => {
  const w = heroWorld(), p = await wordsOf(w);
  const problems = (change: (f: Film) => void) => {
    filmed(p, change);
    return hero.filmProblems({ given: p.json("film-script.json"), back: p.json("film/script.json"), draft: p.json("draft.json"), timing: p.json("timing.json"), timeline: p.json("film/timeline.json"), signs: p.json("film/signs.json"), report: p.json("film/cover.json"), video: p.sha("film/final.mp4"), cover: p.sha("film/cover.jpg") }).join("; ");
  };
  assert.equal(problems(() => undefined), "");
  const bad: [string, (f: Film) => void, RegExp][] = [
    ["another script", f => { f.script.shots[0].text = "Something else."; }, /wasn't made from/], ["a field left out", f => { delete f.script.picture_facts; }, /wasn't made from/],
    ["other words on screen", f => { f.timeline.shots[1].words[0][1] = "never"; }, /captions don't match/], ["a missing caption word", f => { f.timeline.shots[0].words.pop(); }, /captions don't match/],
    ["a caption at the wrong time", f => { f.timeline.shots[2].words[0][0] = 0; }, /wrong time/],
    ["another label", f => { f.timeline.shots[0].lab = "Heart"; }, /label or note/], ["a note left out", f => { delete f.timeline.shots[1].note; }, /label or note.*limit isn't on screen/],
    ["another length", f => { f.timeline.dur += 1; }, /different lengths/], ["a shot missing", f => { f.timeline.shots.pop(); }, /scenes aren't the script's/],
    ["an older video", f => { f.cover.video_sha256 = "0".repeat(64); }, /don't belong/], ["another cover", f => { f.cover.cover_sha256 = "0".repeat(64); }, /don't belong/], ["other words on the cover", f => { f.cover.words = "Melt fat"; }, /cover's words/],
    ["a note that flashes by", f => { f.timeline.shots[1].t1 = f.timeline.shots[1].t0 + 0.01; }, /wrong time/], ["a note up in the next scene", f => { f.timeline.shots[1].t0 += 2; }, /wrong time/], ["one late caption word", f => { f.timeline.shots[3].words[4][0] += 1; }, /caption is at the wrong time/], ["an early end", f => { f.timeline.shots.at(-1).t1 -= 1; }, /wrong time/],
    ["no list of signs", f => { f.signs = null; }, /list its signs/], ["a sign with an unknown number", f => { f.signs[0].text = "about 40 mm"; }, /number or unit/], ["no report of its own files", f => { f.cover = {}; }, /don't belong/],
  ];
  for (const [name, change, why] of bad) assert.match(problems(change), why, name);
  // a sign that names one hormone while the voice describes another
  filmed(p, f => { f.signs = [{ t0: 0, t1: 3, text: "Insulin" }]; });
  const t = p.json<any>("timing.json"); "another hormone from the stomach tells your brain".split(" ").forEach((x, i) => { t.scenes[0].words[i].w = x; });
  assert.match(hero.filmProblems({ given: p.json("film-script.json"), back: p.json("film/script.json"), draft: p.json("draft.json"), timing: t, timeline: p.json("film/timeline.json"), signs: p.json("film/signs.json"), report: p.json("film/cover.json"), video: p.sha("film/final.mp4"), cover: p.sha("film/cover.jpg") }).join("; "), /names a hormone while/);
  filmed(p, f => { f.timeline.shots[0].lab = "Heart"; });
  assert.equal((await checked(w, p)).state.status, "skipped"); assert.equal(w.counts.hear, undefined);
  const w2 = heroWorld(), p2 = await wordsOf(w2); filmed(p2, undefined, ["cover.jpg"]);
  assert.match((await checked(w2, p2)).state.reason!, /without cover\.jpg/);
});

await test("a hormone's name is pinned to the thing itself, never put in the small line, and a film without it is refused", async () => {
  assert.deepEqual([hero.namesOf(["Insulin", "Adults only."]), hero.noteOf(["Insulin", "Adults only."]), hero.noteOf(["Insulin"])], [["Insulin"], "Adults only.", ""]);
  assert.deepEqual(hero.namesOf(["Insulin was measured once", "Insulin and glucagon", "One trial"]), [], "only a name alone is a name");
  const room = hero.heroLimits.noteProblem!, six = "Your cells answer to it less after that.";
  assert.deepEqual(room(["Insulin"], six), [], "a name takes no room in the small line"); assert.match(room(["Insulin"], "It leaves.").join(), /at least 8 spoken words/); assert.match(room(["Insulin", "Leptin", "Ghrelin"], six).join(), /the most is 2/);
  assert.deepEqual(hero.namesOf(["GLP-1", "Peptide YY"]), ["GLP-1", "Peptide YY"]);
  const up = (s: [number, number][]) => hero.nameTimes("Insulin", { t0: 2, t1: 4 }, s.map(([t0, t1]) => ({ t0, t1, text: "Insulin" })));
  assert.deepEqual([up([[1, 6]]), up([[2, 2.6], [2.2, 3.1]]), up([[2, 2.1], [2.5, 2.6]]), up([[2, 2.5], [2, 2.5]])], [[[2, 4]], [[2, 3.1]], [], [[2, 2.5]]]);
  const w = heroWorld(); w.answer["flat-writer"] = o => { noAdvice(o); o.scenes[1].limits = ["Insulin", "Amounts aren't compared."]; };
  const p = await wordsOf(w); assert.ok(hero.waitsForFilm(p), `${p.state.reason}`);
  const s = p.json<any>("film-script.json"); assert.deepEqual([s.shots[1].names, s.shots[1].note, s.shots[0].names], [["Insulin"], "Amounts aren't compared.", undefined]);
  const at = p.json<any>("timing.json").scenes[1].start, say = (signs: any[]) => {
    filmed(p, f => { f.signs = signs; });
    return hero.filmProblems({ given: s, back: p.json("film/script.json"), draft: p.json("draft.json"), timing: p.json("timing.json"), timeline: p.json("film/timeline.json"), signs: p.json("film/signs.json"), report: p.json("film/cover.json"), video: p.sha("film/final.mp4"), cover: p.sha("film/cover.jpg") }).join("; ");
  };
  assert.equal(say([{ t0: at, t1: at + 1.2, text: "Insulin" }]), "");
  for (const [why, signs] of Object.entries({ none: [], "too short": [{ t0: at, t1: at + 0.5, text: "Insulin" }], "in the scene before": [{ t0: 0, t1: 1.2, text: "Insulin" }], "other words": [{ t0: at, t1: at + 1.2, text: "Receptor" }], "small letters": [{ t0: at, t1: at + 1.2, text: "insulin" }], "two at once": [{ t0: at, t1: at + 0.6, text: "Insulin" }, { t0: at, t1: at + 0.6, text: "Insulin" }] })) assert.match(say(signs), /a name isn't shown on the thing itself/, why);
  say([{ t0: at, t1: at + 1.2, text: "Insulin" }]); assert.equal((await checked(w, p)).state.steps.technical !== undefined, true, `${p.state.reason}`);
});

await test("the advice line: a script about no medicine has it only on its turn, and one about a medicine always", () => {
  const L = hero.heroLimits, bare: any = draft(), id = (turn: boolean) => { for (let i = 0; ; i++) if (words.ownHealthTurn(`x-${i}`) === turn) return `x-${i}`; };
  noAdvice(bare);
  const say = (d: any, x: string, limits: any = L) => words.scriptProblems(d, "short", [], limits, { id: x }).filter(y => /advice/.test(y));
  assert.deepEqual(say(bare, id(false)), []); assert.match(say(draft(), id(false)).join(), /isn't its turn/);
  assert.match(say(bare, id(true)).join(), /exactly one advice scene/); assert.deepEqual(say(draft(), id(true)), []);
  const med = (d: any) => { d.title = "Where Does Fat Go on a Weight Loss Medicine?"; return d; };
  assert.match(say(med(structuredClone(bare)), id(false)).join(), /exactly one advice scene/); assert.deepEqual(say(med(draft()), id(false)), []);
  // a doubt keeps the line: the topic, GLP-1 anywhere, and hormones people take
  const line = (text: string, limits: string[] = []) => { const d = structuredClone(bare); Object.assign(d.scenes[3], { text, limits }); return d; };
  // real scripts can't say these names, so the name is only on screen
  for (const [x, name] of [["Some people need this hormone every day.", "Insulin"], ["Too much of this hormone can cause a low.", "Insulin"], ["People take this hormone before bed.", "Melatonin"]]) assert.match(say(line(x, [name]), id(false)).join(), /exactly one advice scene/, x);
  for (const x of ["It takes sugar out of your blood.", "Your body makes more of it every day."]) assert.deepEqual(say(line(x, ["Insulin"]), id(false)), [], x);
  assert.deepEqual(say(line("Adults who quit smoking breathe easier."), id(false)), []);
  assert.match(words.scriptProblems(bare, "short", [], L, { id: id(false), taken: "people take it" }).join(), /exactly one advice scene.*people take it/);
  for (const x of ["Some people need insulin every day.", "Many people use insulin before meals.", "Too much insulin can cause a low.", "GLP-1 keeps working for a whole week.", "Melatonin before bed may help you nod off.", "In the trial, people who stopped regained weight."]) assert.match(say(line(x), id(false)).join(), /exactly one advice scene.*needed because/, x);
  for (const x of ["Your muscle cells answer less to insulin.", "Your body makes melatonin when it gets dark."]) assert.deepEqual(say(line(x), id(false)), [], x);
  assert.match(say({ ...structuredClone(bare), sentence: "After this, someone taking a weekly GLP-1 shot will understand fullness." }, id(false)).join(), /exactly one advice scene/);
  assert.match(words.scriptProblems(bare, "short", [], L, { id: id(false), topic: { ...topic, medicine: "Wegovy" } }).join(), /exactly one advice scene/);
  const stray = line(settings.ADVICE); assert.match(say(stray, id(false)).join(), /leave the advice scene out/, "the line in a plain scene");
  assert.match(say(bare, id(false), limits).join(), /exactly one advice scene/, "flat space keeps its own rule");
});

await test("the fact checker decides whether a script is about something people take: any doubt brings the advice line back, before the voice", async () => {
  for (const answer of ["yes", "unsure"]) {
    const w = heroWorld(); let calls = 0;
    w.answer["flat-fact-check"] = (o, t) => { calls++; assert.equal((t.input as any).taken_question, true); o.taken = { answer, why: "Scene 2 is about people taking it." }; };
    w.answer["flat-writer"] = (o, t) => { if (!/fact checker found|advice scene is missing/.test(JSON.stringify(t.input))) noAdvice(o); };
    const p = await wordsOf(w); assert.ok(hero.waitsForFilm(p), `${answer}: ${p.state.reason}`);
    assert.equal(calls, 2, `${answer}`); assert.equal(p.json<any>("draft.json").scenes.filter((s: any) => s.care === "advice").length, 1);
  }
  const w = heroWorld(); w.answer["flat-fact-check"] = o => { o.taken = { answer: "yes", why: "It is about people taking it." }; };
  const p = await wordsOf(w); assert.equal(p.state.status, "skipped"); assert.equal(w.claims.size, 0, "a writer that never adds it costs no voice");
});

await test("a pause after the fact checker's yes never refuses the drafts that passed before it", async () => {
  const w = heroWorld(), short = (o: any) => { noAdvice(o); o.scenes[1].text = "It leaves."; };
  w.answer["flat-fact-check"] = o => { if (!o.taken) o.taken = { answer: "yes", why: "It is about people taking it." }; };
  let calls = 0, limit = true;
  // the last try of the first round is the one that passes, and the plan's limit is met on the next call
  w.answer["flat-writer"] = o => { calls++; if (calls <= 2) return short(o); if (calls === 3) return noAdvice(o); if (limit) throw new Error("the plan's limit"); };
  const p = start(w); await runSteps(p, hero.heroSteps, w.deps, "claude");
  assert.ok(calls >= 4 && p.has("draft.json") === false, `${calls} ${p.state.reason}`);
  limit = false; p.state.status = "making"; delete p.state.reason; p.save();
  await runSteps(p, hero.heroSteps, w.deps, "claude");
  assert.ok(p.has("draft.json"), p.state.reason ?? ""); assert.equal(p.json<any>("draft.json").scenes.filter((s: any) => s.care === "advice").length, 1);
});

await test("the advice scene's label is always the channel's own words, and the second reader still reads it", async () => {
  // a writer that keeps giving an order as the label: once this cost the whole piece
  const withAdvice = () => { const w = heroWorld(); w.answer["flat-fact-check"] = o => { o.taken = { answer: "yes", why: "It is about people taking it." }; }; w.answer["flat-writer"] = (o, t) => { if (!/fact checker found|advice scene is missing/.test(JSON.stringify(t.input))) noAdvice(o); }; return w; };
  const w = withAdvice(); let read: any[] = [];
  w.answer["flat-scenes"] = (_o, t) => { const o = sceneNotes(t.input), i = (t.input as any).scenes.findIndex((s: any) => s.text.includes(settings.ADVICE)); assert.ok(i > 0); o.scenes[i].label = "Ask your prescriber"; return o; };
  w.answer["flat-label-check"] = (_o, t) => { read = (t.input as any).scenes; const o = labelsOk(t.input); read.forEach((s, i) => { if (/^ask/i.test(s.label)) Object.assign(o.labels[i], { result: "fail", why: "It tells the viewer to do something." }); }); return o; };
  const p = await wordsOf(w); assert.ok(hero.waitsForFilm(p), p.state.reason ?? ""); assert.equal(w.counts["flat-scenes"], 1);
  assert.equal(read.find(s => s.spoken.includes(settings.ADVICE))?.label, hero.ADVICE_LABEL); assert.ok(settings.ADVICE.startsWith(hero.ADVICE_LABEL));
  // a refusal of that label still counts
  const w2 = withAdvice(); w2.answer["flat-label-check"] = (_o, t) => { const o = labelsOk(t.input); Object.assign(o.labels[(t.input as any).scenes.findIndex((s: any) => s.label === hero.ADVICE_LABEL)], { result: "fail", why: "No." }); return o; };
  assert.equal((await wordsOf(w2)).state.status, "skipped"); assert.equal(w2.counts.voice, undefined);
});

await test("several notes on one scene are shown as one line, and every one still counts", () => {
  const d = draft(); d.scenes[1].limits = ["Adults only.", "One trial"];
  const t: any = { dur: 9, shots: d.scenes.map((s, i) => ({ s: i, lab: "x", t0: i, t1: i + 1, words: [[i, "a", 0]], ...(s.limits.length ? { note: hero.noteOf(s.limits) } : {}) })) };
  assert.deepEqual(hero.heroOnScreen(t, d, []).filter(x => x.kind === "limit").map(x => x.text), ["Adults only.", "One trial"]);
});

await test("TikTok's cover moment is in a plain scene, or it's the first frame", async () => {
  const p = await wordsOf(heroWorld()); filmed(p);
  const t = p.json<any>("film/timeline.json"), d = p.json<any>("draft.json"), mid = (i: number) => Math.round((t.shots[i].t0 + t.shots[i].t1) * 500);
  assert.equal(hero.tiktokMoment(mid(3), t, d), mid(3));
  d.scenes[6].care = "advice"; // this script has no advice scene of its own
  // s1 is a myth, s2 has a note, s5 is corrected, s6 is a warning, s7 is advice
  for (const i of [0, 1, 4, 5, 6]) assert.equal(hero.tiktokMoment(mid(i), t, d), 0, `s${i + 1}`);
  for (const x of [undefined, "1500", 1.5, -4, 9e6]) assert.equal(hero.tiktokMoment(x, t, d), 0);
});

await test("a check that gives no result is asked once more, and stops the piece if it stays silent", async () => {
  const w = heroWorld(); let bad = 1;
  const broken = (o: any) => { if (bad-- > 0) o.looked_at = []; };
  w.answer["flat-medical"] = broken;
  const p = await whole(w);
  assert.equal(p.state.status, "ready", `${p.state.reason}`); assert.equal(p.state.hero!.asked, true);
  const plain = heroWorld(); await whole(plain);
  assert.deepEqual(CHECKERS.slice(1, 4).map(x => w.counts[x]), CHECKERS.slice(1, 4).map(x => plain.counts[x]), "the other checks aren't asked again (trust is: it answers what medical found)");
  const w2 = heroWorld(); w2.answer["flat-medical"] = o => { o.looked_at = []; };
  const p2 = await whole(w2); assert.equal(p2.state.status, "skipped"); assert.match(p2.state.reason!, /^gate: .*medical check gave no result/);
  // the trust check may call the missing answer itself a blocker: that is no finding about the film
  const w4 = heroWorld(); let missing = 1; w4.answer["flat-medical"] = o => { if (missing-- > 0) o.looked_at = []; };
  w4.answer["flat-trust"] = (o, t) => { (t.input as any).issues_to_answer?.forEach((x: any, i: number) => { if (/couldn't run/.test(x.issue)) o.answers[i] = { ...o.answers[i], decision: "blocker", why: "The medical check never ran." }; }); };
  const p4 = await whole(w4); assert.equal(p4.state.status, "ready", `${p4.state.reason}`);
  // a part failed with nothing named is no answer either. Its second answer counts
  const vague = (o: any) => { o.verdict = "REVISE"; o.looked_at[0].result = "fail"; };
  const w5 = heroWorld(); let once = 1; w5.answer["flat-medical"] = o => { if (once-- > 0) vague(o); };
  assert.equal((await whole(w5)).state.status, "ready"); const w6 = heroWorld(); w6.answer["flat-medical"] = vague; assert.equal((await whole(w6)).state.status, "skipped");
  // a HOLD, and a blocker of the trust check's own, are answers
  const w7 = heroWorld(); w7.answer["flat-medical"] = o => { vague(o); o.verdict = "HOLD"; };
  const w8 = heroWorld(); w8.answer["flat-medical"] = o => { o.looked_at = []; }; w8.answer["flat-trust"] = o => { o.answers[0] = { ...o.answers[0], decision: "blocker", why: "It misleads." }; };
  for (const [x, name] of [[w7, "HOLD"], [w8, "blocker"]] as const) { const q = await whole(x); assert.deepEqual([q.state.status, q.state.hero!.asked], ["skipped", undefined], name); }
  const w3 = heroWorld(); w3.answer["flat-medical"] = o => { o.looked_at = []; }; w3.answer["flat-trust"] = o => { o.issues = [issue("must")]; };
  const p3 = await whole(w3); assert.equal(p3.state.status, "skipped"); assert.equal(p3.state.hero!.asked, undefined, "a must-fix is never asked away");
});

await test("the anatomy check sees a hero scene at least every 1.5 seconds", async () => {
  const { anatomySamples } = await import("../src/flat/checks.js");
  const s = anatomySamples([{ id: "h1", start: 0, end: 10 }], [{ id: "h1", scene: "s1", at: 0, part: "hero-scene", props: {} }] as any, {}, 10).map(x => x.t);
  assert.ok([0, ...s, 10].every((t, i, a) => !i || t - a[i - 1] <= 1.51), s.join());
});

await test("signs: numbers and units must come from the script or the facts, and no medicine is named", () => {
  const known = ["It is about one millimetre wide.", "Food stays for 2 to 4 hours, 90 percent of it.", "A cell is 10 micrometres across, in 1,500 rows."];
  const bad = (text: string, more: object = {}) => signs.signProblems([{ t0: 0, t1: 2, text, ...more }], { seconds: 20, known }).length > 0;
  for (const x of ["Blood", "about 1 mm", "1mm", "4 hours", "4 h", "90%", "10 micrometres", "1500 rows"]) assert.ok(!bad(x), x);
  for (const x of ["2 mm", "1 cm", "1 m", "90 mm", "10 hours", "10 µm", "Zepbound", "Ozempic", ""]) assert.ok(bad(x), x);
  for (const more of [{ t0: 3 }, { t0: -1 }, { t0: 20, t1: 21 }, { t1: "2" }]) assert.ok(bad("Blood", more), JSON.stringify(more));
  assert.deepEqual(signs.signProblems([], { seconds: 20, known }), []);
});

await test("signs reach the medical and trust checks, which are told to look for unlisted words", async () => {
  const w = heroWorld(), seen: Record<string, any> = {};
  for (const name of ["flat-medical", "flat-trust"]) w.answer[name] = (_o, t) => { seen[name] = t.input; };
  assert.equal((await whole(w)).state.status, "ready");
  for (const name of ["flat-medical", "flat-trust"]) assert.ok(seen[name].on_screen_words.some((x: any) => x.text === "Blood"), name);
  assert.match(seen["flat-medical"].words_drawn_in_the_film, /must/);
});

await test("a note that doesn't fit its box goes back to the writer before the voice", async () => {
  assert.ok(signs.noteFits("Get medical help now if you have trouble breathing")); assert.ok(signs.noteFits("x".repeat(36))); assert.ok(!signs.noteFits("x".repeat(37)));
  assert.ok(!signs.noteFits("Adults with obesity and knee osteoarthritis / One trial lasting 68 weeks"));
  const long = "Adults with obesity and knee osteoarthritis in one trial that lasted 68 weeks";
  const w = heroWorld(); w.answer["flat-writer"] = o => { o.scenes[1].limits = [long]; };
  assert.equal((await wordsOf(w)).state.status, "skipped"); assert.equal(w.counts.voice, undefined); assert.ok(w.counts["flat-writer"] > 1);
});

await test("a checked file that changes afterwards can't be booked, and neither can a test run", async () => {
  const w = heroWorld(), p = await whole(w);
  writeFileSync(p.path(p.video), "another video");
  await assert.rejects(queue(w, p));
  const w2 = heroWorld(), p2 = await whole(w2, "test");
  assert.equal(p2.state.status, "made"); await assert.rejects(queue(w2, p2), /test run/);
});

await test("a hero piece never starts a post-only round: its cover was drawn from the post's words", async () => {
  // a finding only the post has: flat space would write the post again. Here the film's cover carries its words
  const w2 = heroWorld(); w2.answer["flat-copy"] = o => { o.issues = [{ ...issue("must", "post", "the YouTube title"), problem: "The YouTube title says more than the sources do.", fix: "Say less in the title.", also_in_video: "no" }]; if (o.verdict) o.verdict = "REVISE"; };
  const p2 = await whole(w2);
  assert.deepEqual([p2.state.status, p2.state.postRounds, w2.counts["flat-post"]], ["skipped", undefined, 1]);
});

await test("saved pieces have their own place, so a flat space run never sees one", async () => {
  const w = heroWorld(), p = await wordsOf(w), all = folderStore(join(base, "store-hero")), own = cli.heroStore(all);
  await savePiece(own, p, "1-1");
  assert.deepEqual(await savedStates(all, "real", ["2026-12-03"]), []);
  assert.equal((await savedStates(own, "real", ["2026-12-03"])).length, 1);
  assert.ok((await all.list("hero/")).length > 1); assert.deepEqual((await own.list("")).length, (await all.list("hero/")).length);
  const root = join(base, "back"); assert.ok(await restorePiece(own, root, "real", "2026-12-03", "S60"));
  await own.remove((await own.list("pieces/"))[0]); assert.equal((await savedStates(own, "real", ["2026-12-03"])).length, 0);
});

await test("a piece and its film change hands through the private store, all of it or nothing", async () => {
  const w = heroWorld(), p = await wordsOf(w), s = cli.heroStore(folderStore(join(base, "store-hand"))), dir = join(base, "maker"), back = join(base, "back-film");
  await s.put("h/out/final.mp4", Buffer.from("an older film"));
  await cli.sendIn(s, p, "h/in", "h/out");
  assert.deepEqual((await s.list("h/")).sort(), ["h/in/narration.wav", "h/in/script.json", "h/in/timing.json"], "the older film is gone");
  assert.ok(await cli.copyFrom(s, "h/in", ["script.json", "narration.wav", "timing.json"], dir));
  assert.equal(fileSha(join(dir, "script.json")), p.sha("film-script.json"));
  filmed(p);
  for (const f of hero.FILM_FILES.slice(0, 5)) await s.upload(`h/out/${f}`, p.path(`film/${f}`));
  assert.equal(await cli.copyFrom(s, "h/out", [...hero.FILM_FILES], back), false);
  assert.throws(() => readFileSync(join(back, "final.mp4")), /ENOENT/, "a half-sent film leaves nothing behind");
});

await test("the workflow: no artifacts or caches, real runs only from its own event on main, and keys only where they belong", () => {
  const y = readFileSync(join(REPO, ".github/workflows/flat-hero.yml"), "utf8"), code = y.split("\n").filter(l => !l.trim().startsWith("#")).join("\n");
  assert.ok(!/upload-artifact|download-artifact|actions\/cache|secrets: inherit|schedule:/.test(code));
  assert.match(code, /FLAT_MODE: \$\{\{ github\.event_name == 'repository_dispatch' && github\.event\.action == 'hero-real' && github\.ref == 'refs\/heads\/main' && 'real' \|\| 'test' \}\}/);
  const steps = code.split(/\n      - /).slice(1);
  for (const x of steps) {
    const has = (k: string) => x.includes(`secrets.${k}`), runs = (c: string) => x.includes(`src/hero/cli.ts ${c}`);
    if (has("GEMINI_TTS_API_KEY")) assert.ok(runs("run voice")); if (has("CLAUDE_CODE_OAUTH_TOKEN") && !x.includes("uses: ./")) assert.ok(runs("run claude") || runs("plan"), x.slice(0, 60));
    if (runs("run local")) assert.ok(!x.split("- name:")[0].includes("secrets."));
  }
  // a word that had to change: the new script is saved, then voiced, then the rest is written, all before the hand-over
  const jobs = [...code.matchAll(/src\/hero\/cli\.ts (pull|run claude|run voice|save|give)\n/g)].map(m => m[1]);
  assert.deepEqual(jobs.slice(0, 13), ["pull", "run claude", "save", "run voice", "save", "run claude", "save", "run voice", "save", "run claude", "give", "save", "pull"]);
  // the count of a hand-over, and a paid voice, are saved even when something after them fails
  assert.match(code, /cli\.ts run voice[\s\S]*?if: always\(\)\n        run: npx tsx src\/hero\/cli\.ts save[\s\S]*?cli\.ts give[\s\S]*?if: always\(\)\n        run: npx tsx src\/hero\/cli\.ts save/);
});

await test("the timer: one planned time starts both formats, and a failed start of one never holds the other", () => {
  const code = readFileSync(join(REPO, ".github/workflows/flat-start.yml"), "utf8").replace(/\r/g, "").split("\n").filter(l => !l.trim().startsWith("#")).join("\n"), steps = code.split(/\n      - /).slice(1);
  assert.deepEqual(steps.map(x => /-f event_type=(\S+)/.exec(x)?.[1]), ["flat-real", "hero-real"]);
  assert.match(steps[1], /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.ok(!code.includes("secrets."), "it needs only the run's own token");
  assert.match(code, /^on:\n  workflow_dispatch:\n/m); assert.match(code, /if: github\.ref == 'refs\/heads\/main'/);
});

await test("a real run that stops always tells the owner, also before it has a piece", () => {
  const y = readFileSync(join(REPO, ".github/workflows/flat-hero.yml"), "utf8").replace(/\r/g, ""), finish = y.slice(y.indexOf("\n  finish:"), y.indexOf("\n  alert:")), alert = y.slice(y.indexOf("\n  alert:"));
  assert.match(alert, /needs: plan\n    if: always\(\) && github\.event_name == 'repository_dispatch' && \(needs\.plan\.result == 'failure' \|\| needs\.plan\.result == 'cancelled'\)/);
  assert.match(alert, /permissions: \{\}/); assert.ok(!/CLAUDE|B2_|GEMINI|github\.token/.test(alert));
  assert.match(finish, /id: tell\n        run: npx tsx src\/hero\/cli\.ts finish/); assert.match(finish, /if: \$\{\{ !success\(\) && steps\.tell\.outputs\.told != 'true' \}\}/);
  assert.match(readFileSync(join(REPO, ".github/workflows/notify-failures.yml"), "utf8"), /"Flat space start"/);
});

await test("the film's workflow: started only by another one, no artifacts, one job that may write, and no key beside code an AI wrote", () => {
  const y = readFileSync(join(REPO, ".github/workflows/hsd-maker.yml"), "utf8"), code = y.split("\n").filter(l => !l.trim().startsWith("#")).join("\n"), caller = readFileSync(join(REPO, ".github/workflows/flat-hero.yml"), "utf8");
  assert.match(code, /^on:\n  workflow_call:\n/m); assert.ok(!/^  (?:push|schedule|workflow_dispatch|repository_dispatch|pull_request\w*):/m.test(code));
  assert.ok(!/upload-artifact|download-artifact|actions\/cache|secrets: inherit/.test(code)); assert.match(code, /^permissions: \{\}$/m);
  const jobs = code.slice(code.indexOf("\njobs:\n") + 7).split(/\n  (?=[a-z]+:\n)/).filter(x => x.trim());
  assert.deepEqual(jobs.filter(j => /^\s+contents: write/m.test(j)).map(j => j.trim().split(":")[0]), ["make"]);
  for (const j of jobs) assert.ok(/^\s+contents: (?:read|write)\b/m.test(j), "every job says what it may do");
  const steps = code.split(/\n      - /).slice(1);
  for (const x of steps) if (/secrets\.|github\.token/.test(x)) assert.ok(!/round\.sh build|box\.sh|box_test\.sh|render\.mjs|assemble\.sh/.test(x), x.slice(0, 60));
  assert.ok(steps.some(x => x.includes("box_test.sh")), "the box is attacked in every run"); assert.ok(code.indexOf("box_test.sh") < code.indexOf("maker.mjs write"));
  // what it asks for is what it is given, by name
  const asks = [...code.slice(0, code.indexOf("\npermissions:")).matchAll(/^      ([A-Z][A-Z0-9_]+): \{/gm)].map(m => m[1]).sort(), film = caller.slice(caller.indexOf("\n  film:"), caller.indexOf("\n  checks:"));
  const gated = "      INFORMED_LOCAL_LINK: ${{ needs.plan.outputs.mode == 'real' && secrets.INFORMED_LOCAL_LINK || '' }}";
  assert.equal(film.split("\n").filter(l => l.includes("INFORMED_LOCAL_LINK")).join("\n"), gated);
  assert.equal(film.split("\n").filter(l=>l.includes("SUBSCRIPTION_DISPATCH_TOKEN")).join("\n"),gated.replaceAll("INFORMED_LOCAL_LINK","SUBSCRIPTION_DISPATCH_TOKEN"));
  assert.deepEqual(steps.filter(x=>x.includes('SUBSCRIPTION_DISPATCH_TOKEN')),steps.filter(x=>x.includes('INFORMED_LOCAL_LINK')));
  const relaySteps = steps.filter(x=>x.includes("INFORMED_LOCAL_LINK"));
  assert.equal(relaySteps.length,4);
  for(const step of relaySteps){
    assert.ok(step.includes("INFORMED_LOCAL_LINK: ${{ inputs.mode == 'real' && secrets.INFORMED_LOCAL_LINK || '' }}"));
    assert.ok(step.includes("CLAUDE_CODE_OAUTH_TOKEN:") && !step.includes("B2_APPLICATION_KEY:"));
  }
  assert.deepEqual(["INFORMED_LOCAL_LINK","SUBSCRIPTION_DISPATCH_TOKEN", ...[...film.matchAll(/^      ([A-Z][A-Z0-9_]+): \$\{\{ secrets\.\1 \}\}/gm)].map(m => m[1])].sort(), asks);
  for (const k of ["piece", "date", "mode"]) assert.ok(new RegExp(`^      ${k}: \\{ type: string, required: true`, "m").test(code) && new RegExp(`^      ${k}: `, "m").test(film), k);
});

await test("a film goes to the owner's own chat only: the store's keys and the bot's are never in one step, and a failed send is an error", async () => {
  const code = readFileSync(join(REPO, ".github/workflows/hero-show.yml"), "utf8").split("\n").filter(l => !l.trim().startsWith("#")).join("\n");
  assert.match(code, /^on:\n  workflow_dispatch:\n/m); assert.match(code, /^permissions: \{ contents: read \}$/m); assert.ok(!/upload-artifact|actions\/cache|contents: write|github\.token/.test(code));
  for (const x of code.split(/\n      - /).slice(1)) assert.ok(!(/B2_/.test(x) && /TELEGRAM_/.test(x)), x.slice(0, 60));
  const { FILM_BYTES, filmKbps, sendFilm, sendPicture, sendTake, sendText } = await import("../src/notify/telegram.js"), dir = join(base, "show"), was = { fetch: globalThis.fetch, t: process.env.TELEGRAM_BOT_TOKEN, c: process.env.TELEGRAM_CHAT_ID };
  for (const sec of [15, 30.5, 60, 180]) assert.ok((filmKbps(sec) + 192) * 1000 / 8 * sec < FILM_BYTES, `${sec} s`);
  mkdirSync(dir, { recursive: true }); const v = join(dir, "final.mp4"), c = join(dir, "cover.jpg"); writeFileSync(v, "film"); writeFileSync(c, "cover");
  const sent: string[] = []; let ok = true;
  try {
    globalThis.fetch = (async (u: any, o: any) => { sent.push(`${String(u).split("/").pop()} to ${o.body.get("chat_id")}`); return { json: async () => ({ ok, result: {}, description: "no" }) }; }) as any;
    process.env.TELEGRAM_BOT_TOKEN = ""; process.env.TELEGRAM_CHAT_ID = ""; await assert.rejects(sendFilm(v, c, "x")); assert.deepEqual(sent, []);
    process.env.TELEGRAM_BOT_TOKEN = "test-bot"; process.env.TELEGRAM_CHAT_ID = "42"; await sendFilm(v, c, "x"); assert.deepEqual(sent, ["sendPhoto to 42", "sendVideo to 42"]);
    ok = false; sent.length = 0; await assert.rejects(sendFilm(v, c, "x")); assert.equal(sent.length, 1, "a refusal is not tried again");
    // a dropped connection is tried once more, and only once
    ok = true; sent.length = 0; let drops = 1; const answer = globalThis.fetch;
    globalThis.fetch = (async (u: any, o: any) => { if (drops-- > 0) throw new TypeError("fetch failed"); return answer(u, o); }) as any;
    await sendText(c, "checks.txt", "x", 1); assert.deepEqual(sent, ["sendDocument to 42"]);
    drops = 2; await assert.rejects(sendText(c, "checks.txt", "x", 1));
    drops = 0; sent.length = 0; await sendTake(c, "t00_r1_0.mp3", "x", 1); assert.deepEqual(sent, ["sendAudio to 42"]);
    sent.length = 0; await sendPicture(c, "x", 1); assert.deepEqual(sent, ["sendPhoto to 42"]);
    ok = false; await assert.rejects(sendTake(c, "t00_r1_0.mp3", "x", 1)); await assert.rejects(sendPicture(c, "x", 1));
  } finally { globalThis.fetch = was.fetch; process.env.TELEGRAM_BOT_TOKEN = was.t ?? ""; process.env.TELEGRAM_CHAT_ID = was.c ?? ""; }
});

await test("a refused film: the owner gets every fault and its picture, the public log only counts, and the report is read as plain data", async () => {
  const { newestReport, refusedReport } = await import("../src/hero/refused.js"), dir = join(base, "refused"), put = (f: string, x: unknown) => { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), typeof x === "string" ? x : JSON.stringify(x)); };
  const keys = ["maker/20261229-52506849283-1/report.tar", "maker/20261230-52506849283-2/report.tar", "maker/20261231-52506849283-3/built.tar", "maker/20261229-152506849283-9/report.tar", "maker/people/test/x.json", "maker/20261229-52506849283-7/x/report.tar"];
  assert.equal(newestReport(keys, "52506849283"), keys[1]); assert.equal(newestReport(["maker/20261229-52506849283-9/report.tar", "maker/20261229-52506849283-10/report.tar"], "52506849283"), "maker/20261229-52506849283-10/report.tar");
  for (const bad of [undefined, "", "../1", "52506849283-1", "11111111111"]) assert.throws(() => newestReport(keys, bad), String(bad));
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  assert.match(refusedReport(dir, "X").text, /stopped before anything was judged/); assert.deepEqual(refusedReport(dir, "X").pictures, []);
  const fault = (kind: string, shot: string, t: number, what: string) => ({ kind, shot, t, what, fix: "secret fix" });
  put("work/verdict.json", { block: ["safety, shot s2 at 9 s: secret fault Fix: secret fix", "broken, shot s1 at 1 s: secret two Fix: secret fix", "scene a: the right hand goes through it"], lookOnly: ["secret look"] });
  put("work/look.json", { findings: [fault("safety", "s2", 9, "secret fault"), fault("broken", "s1", 1, "secret two"), fault("look", "s1", 1, "secret look")] });
  put("script.json", { shots: [{ text: "secret line" }] });
  put("sheets/frames.json", [...Array(8)].map((_, n) => ({ n, t: n, shot: "s1" })).concat([{ n: 8, t: 8.6, shot: "s2" }, { n: 9, t: 12, shot: "s2" }]));
  put("sheets/full.json", [{ file: "full00.jpg", t: 0.9, shot: "s1" }, { file: "../full01.jpg", t: 9, shot: "s2" }]);
  for (const f of ["sheets/sheet01.jpg", "sheets/sheet02.jpg", "sheets/full00.jpg", "full01.jpg"]) put(f, "jpg");
  const r = refusedReport(dir, "X");
  for (const x of ["MUST FIX (3)", "secret fault", "goes through it", "HOW IT LOOKS (1)", "1. secret line"]) assert.ok(r.text.includes(x), x);
  assert.deepEqual(r.pictures.map(p => p.file.slice(dir.length + 1).replace(/\\/g, "/")), ["sheets/sheet02.jpg", "sheets/sheet01.jpg", "sheets/full00.jpg"], "a name with a path in it is never opened");
  assert.match(r.pictures[0].caption, /^sheet02\.jpg\nthe frame marked 8\.6 s: safety, shot s2 at 9 s: secret fault Fix: secret fix$/);
  assert.equal(r.counts, "3 must-fix, 1 look, 2 from the picture review, 3 pictures"); assert.ok(!/secret/.test(r.counts));
  put("work/look.json", { findings: [fault("safety", "s2", 9, "\u{1F600}".repeat(3000))] }); assert.ok(refusedReport(dir, "X").pictures.every(p => p.caption.length <= 1024 && !/[\uD800-\uDBFF]…/.test(p.caption))); assert.match(refusedReport(dir, "X").text, /The last picture review was cut short/, "an older verdict beside a new review is said to be older");
  put("work/look.json", { findings: [...Array(60)].map((_, i) => fault("safety", "s1", 1, `${i} ${"y".repeat(99)}`)) }); assert.ok(refusedReport(dir, "X").pictures.every(p => p.caption.length <= 1024), "a crowd of faults on one sheet");
  // twelve faults on eight sheets: every one is in a picture that is sent, and is named there
  const many = [...Array(12)].map((_, i) => fault("safety", `x${i}`, i, `fault-${i} ${"y".repeat(900)}`)); put("work/look.json", { findings: many });
  put("sheets/frames.json", [...Array(60)].map((_, n) => ({ n, t: n / 5, shot: `x${Math.floor(n / 5)}` }))); put("sheets/full.json", [...Array(12)].map((_, i) => ({ file: `full${String(i).padStart(2, "0")}.jpg`, t: i, shot: `x${i}` })));
  for (let i = 1; i <= 8; i++) put(`sheets/sheet0${i}.jpg`, "jpg"); for (let i = 0; i < 12; i++) put(`sheets/full${String(i).padStart(2, "0")}.jpg`, "jpg");
  const lots = refusedReport(dir, "X"); assert.equal(lots.pictures.length, 10); for (const f of many) assert.ok(lots.pictures.some(p => p.caption.includes(f.what.split(" ")[0] + " ")), f.shot); assert.ok(lots.pictures.every(p => p.caption.length <= 1024));
  const named = [...lots.text.matchAll(/(?:sheet|full)\d{2}\.jpg/g)].map(m => m[0]), went = lots.pictures.map(p => p.caption.split("\n")[0]); assert.deepEqual([...new Set(named)].sort(), [...went].sort(), "the text names only pictures that were sent");
  put("work/look.json", { findings: [fault("safety", "shot x3", 3.05, "z")] }); assert.match(refusedReport(dir, "X").pictures[0].caption, /^sheet02\.jpg\nthe frame marked 3\.0 s/, "a shot it can't match is found by its time");
  // two shots in one finding, the program's own faults by scene time, by a cut and by nothing it can find, whatever is missing
  put("scenes/shots.json", { scenes: [{ id: "meal", t0: 4 }], shots: [{ id: "x3", scene: "body", t0: 3 }, { id: "x4", scene: "meal", t0: 4 }, { id: "x9", scene: "meal", t0: 9 }] });
  const both = fault("safety", "X1/x9", 1, "two shots"), arm = "scene meal, 5.2 s (scene time): the right hand goes through it", gap = "shots x3 and x4 do not meet: 1 then 2", stray = 'the word "zz" is painted in the picture but is not one of the tags';
  put("work/look.json", { findings: [both] }); put("work/verdict.json", { block: [`safety, shot X1/x9 at 1 s: two shots Fix: secret fix`, arm, gap, stray], lookOnly: [] });
  const w = refusedReport(dir, "X").text.split("WHERE TO SEE IT")[1].split("\n  - ").slice(1); assert.equal(w.length, 4);
  assert.match(w[0], /see: sheet01\.jpg, the frame marked 1\.0 s; full01\.jpg.*; sheet06\.jpg, the frame marked 9\.0 s; full09\.jpg/); assert.match(w[1], /see: sheet06\.jpg, the frame marked 9\.2 s/, "scene time is turned into the video's time"); assert.match(w[2], /sheet03\.jpg/); assert.match(w[3], /see: no picture/);
  put("work/verdict.json", { block: ["shot x3: the frame is one flat colour at 3.6 s", arm], lookOnly: [] }); put("work/look.json", { findings: [] });
  assert.match(refusedReport(dir, "X").text, /see: sheet03\.jpg, the frame marked 3\.6 s/, "a fault's own time is used");
  for (const f of [undefined, { findings: [fault("safety", "x1", 1, "new")] }]) { // an older build's faults beside a newer build's pictures
    if (f) put("work/look.json", f); else rmSync(join(dir, "work/look.json")); const o = refusedReport(dir, "X"); assert.ok(o.text.includes(arm)); assert.ok(!o.pictures.some(p => p.caption.includes("scene meal")), "never shown on the newer pictures"); }
  put("scenes/shots.json", { shots: [...Array(200000)].map((_, i) => ({ id: `q${i}`, scene: "meal", t0: 4 })) }); put("work/verdict.json", { block: [arm], lookOnly: [] }); put("work/look.json", { findings: [] }); assert.ok(refusedReport(dir, "X").text.includes(arm), "a list without end stops nothing");
  put("scenes/shots.json", { shots: [{ id: "s", t0: 0 }, { id: "s-2", t0: 1 }] }); put("work/look.json", { findings: [fault("safety", "s-2", 5, "dash")] }); put("work/verdict.json", { block: ["safety, shot s-2 at 5 s: dash Fix: secret fix"], lookOnly: [] });
  const kept = readFileSync(join(dir, "sheets/frames.json"), "utf8"); put("sheets/frames.json", [{ n: 0, t: 4.9, shot: "s" }, { n: 8, t: 4, shot: "s-2" }]); assert.match(refusedReport(dir, "X").pictures[0].caption, /^sheet02\.jpg/, "a dash in a name"); put("sheets/frames.json", kept);
  put("work/look.json", { findings: [both] }); rmSync(join(dir, "work/verdict.json")); const none = refusedReport(dir, "X"); assert.match(none.text, /stopped before anything was judged[\s\S]*WHERE TO SEE IT[\s\S]*two shots/); assert.ok(none.pictures.length); put("work/verdict.json", { block: [arm], lookOnly: [] }); rmSync(join(dir, "scenes/shots.json"));
  const odd = { toString: 1, valueOf: 1 }; put("script.json", { shots: [{ text: odd }, null] }); put("sheets/frames.json", [{ n: 0, t: 1, shot: odd }]); put("work/look.json", { findings: [{ kind: "safety", shot: odd, t: 1, what: odd, fix: odd }] }); assert.equal(refusedReport(dir, "X").pictures.length, 1, "values of an odd kind never stop the message");
  put("work/look.json", { findings: [null, { kind: "safety" }, "x"] }); put("sheets/frames.json", "not json"); put("sheets/full.json", { a: 1 }); assert.deepEqual(refusedReport(dir, "X").pictures, [], "a damaged report still sends what can be read");
  rmSync(join(dir, "work/look.json")); assert.match(refusedReport(dir, "X", "run 1").text, /^X: why no film came back\nFrom run 1\n\nThe last build was never judged/, "an older build's verdict is never passed off as the reason");
  put("work/verdict.json", { block: ["the pictures were never reviewed, so this build may not be filmed"], lookOnly: [] }); assert.match(refusedReport(dir, "X").text, /Nobody reviewed the pictures of this last build/);
  put("work/verdict.json", { block: [], lookOnly: [] }); put("work/look.json", { findings: [] }); assert.match(refusedReport(dir, "X").text, /found nothing that stops the film\. A later step/);
});

await test("a refused film's report: sent by the same keys-apart workflow, for tests and real runs alike, and it holds nothing up", () => {
  const strip = (f: string) => readFileSync(join(REPO, ".github/workflows", f), "utf8").replace(/\r/g, "").split("\n").filter(l => !l.trim().startsWith("#")).join("\n"), show = strip("hero-show.yml"), y = strip("flat-hero.yml");
  const job = y.slice(y.indexOf("\n  refused:"), y.indexOf("\n  finish:"));
  assert.match(job, /needs: \[plan, words, film\]\n    if: always\(\) && \(needs\.film\.result == 'failure' \|\| needs\.film\.result == 'cancelled'\)\n    uses: \.\/\.github\/workflows\/hero-show\.yml/); assert.match(job, /contents: read/); assert.match(job, /run: \$\{\{ github\.run_id \}\}/); assert.match(job, /what: refused/);
  assert.ok(!/CLAUDE|GEMINI|SUBSCRIPTION|contents: write/.test(job)); assert.ok(!/needs: \[[^\]]*refused/.test(y), "nothing waits for it");
  const steps = show.split(/\n      - /).slice(1).filter(x => x.includes("inputs.what == 'refused'")); assert.equal(steps.length, 3);
  assert.match(steps[0], /refused-pull/); assert.match(steps[1], /tar -xf .*--no-same-owner > \/dev\/null 2>&1/); assert.ok(!steps[1].includes("secrets."), "it is unpacked with no keys at hand"); assert.match(steps[2], /cli\.ts refused\n/);
  for (const x of show.split(/\n      - /).slice(1)) assert.ok(!/run:.*\$\{\{/.test(x), "an input is never text inside a command");
});

await test("only named takes are sent, and a name is never a path", async () => {
  const { takeNames } = await import("../src/hero/takes.js");
  assert.deepEqual(takeNames("t00_r2_0, t00_r3_0 t00_r2_0"), ["t00_r2_0", "t00_r3_0"]);
  for (const bad of [undefined, "", "../t00_r2_0", "t00_r2_0.wav", "all", "t00_r1_0 t00_r1_1 t00_r1_2 t00_r2_0 t00_r2_1"]) assert.throws(() => takeNames(bad), String(bad));
});

await test("the owner is told all the final checks said, and the public log only names and counts", async () => {
  const p = await wordsOf(heroWorld()); p.state.reason = "secret reason";
  p.write("check-medical.json", { check: "medical", result: "FAIL", problems: ["secret problem"], issues: [{ severity: "must", target: "shots", line: "at 3 s", problem: "secret fault", fix: "secret fix" }] });
  const w = cli.whyText(p);
  for (const x of ["secret reason", "secret problem", "must-fix (shots) at at 3 s: secret fault", "secret fix", "TRUST: not run"]) assert.ok(w.text.includes(x), x);
  assert.match(w.counts, /^medical FAIL \(must 1, should 0, tiny 0, problems 1\); picture not run/); assert.ok(!/secret/.test(w.counts));
});

// 2026-12-29 (the owner): "Fix the word first": three takes of a Short were refused for the same word
const STUCK = [{ scene: "s4", word: "carries", heard: ["carry"], takes: 3 }], OLD = "You see, your blood carries the carbon there.", NEW = "You see, your blood takes the carbon there.";
/** A voice that stops on the stuck word while the script still has it, and a writer that puts `text` there. */
function stuckWorld(text: (t: any) => string = () => NEW, stuck: any = { words: STUCK, cost_usd: 0.11 }) {
  const w = heroWorld(), voiced: string[][] = [], asked: any[] = [], checked: any[] = [], facts = w.answer["flat-fact-check"];
  w.tool.voice = (p: any, args: string[]) => {
    voiced.push(args);
    if (!readFileSync(args[args.indexOf("--script") + 1], "utf8").includes("carries")) return undefined;
    for (const f of ["narration.wav", "timing.json"]) rmSync(p.path(f), { force: true });
    writeFileSync(join(args[args.indexOf("--work") + 1]!, "stuck.json"), typeof stuck === "string" ? stuck : JSON.stringify(stuck));
    return 7;
  };
  w.answer["flat-writer"] = (o: any, t: any) => {
    noAdvice(o); asked.push(t.input);
    if (t.input.voice_changes.length) { o.scenes[3].text = text(t.input); o.scenes[1].text = "The writer changed another whole scene here too."; o.title = "Another title"; }
  };
  w.answer["flat-fact-check"] = (o: any, t: any) => { checked.push(t.input); return (facts as any)(o, t); };
  return { w, voiced, asked, checked };
}
const twoVoices = async (w: World, p = start(w, "test")) => { for (const needs of ["claude", "voice", "claude", "voice", "claude"] as const) await runSteps(p, hero.heroSteps, w.deps, needs); return p; };

await test("a word the voice keeps getting wrong: only that word changes, the facts are checked again, and the second voice gets what is left of the same cap", async () => {
  const { w, voiced, asked, checked } = stuckWorld(), p = await twoVoices(w), d = p.json<any>("draft.json");
  assert.ok(hero.waitsForFilm(p), `${p.state.status}: ${p.state.reason}`);
  assert.deepEqual([d.scenes[3].text, d.scenes[1].text, d.title], [NEW, "Most of its mass leaves as carbon dioxide.", "Where Does Stored Fat Go?"], "nothing but the word changes, whatever the writer sends");
  assert.deepEqual([voiced.length, w.counts["flat-writer"], w.counts["flat-fact-check"], w.counts["flat-scenes"], w.counts["flat-label-check"], w.counts["flat-post"]], [2, 2, 2, 2, 2, 2], "labels and post text follow the new words");
  assert.deepEqual(asked[1].voice_changes.map((c: any) => [c.scene, c.word]), [["s4", "carries"]]);
  assert.deepEqual(checked[1].reworded_for_the_voice, [{ scene: "s4", before: OLD, after: NEW }]);
  assert.equal(checked[1].lines_to_check.length, checked[0].lines_to_check.length, "every line is checked again, not only the new one");
  const order = w.tasks.map(t => t.name); assert.ok(order.lastIndexOf("flat-fact-check") < order.lastIndexOf("flat-scenes"));
  assert.ok(voiced[0].includes("--swap") && !voiced[0].includes("--spent"));
  assert.ok(!voiced[1].includes("--swap"), "once per video"); assert.equal(voiced[1][voiced[1].indexOf("--spent") + 1], "0.110000");
  const runs = w.voiceRecords.map(x => x.record); assert.equal(w.claims.size, 2);
  assert.deepEqual(runs.map(r => [r.result, r.exit, Math.round(r.cap_usd * 100) / 100]), [["started", 0, 0.25], ["failed", 7, 0.25], ["started", 0, 0.14], ["done", 0, 0.14]]);
  assert.equal(p.json<any>("film-script.json").shots[3].text, NEW);
  const why = cli.whyText(p); assert.match(why.text, /WORDS CHANGED FOR THE VOICE\n  s4: "carries", heard as "carry" in 3 takes/); assert.ok(!why.counts.includes("carr"));
});

await test("a swapped word: no new voice is paid for until the fact check passes, and it may ask for one more try", async () => {
  // the check refuses twice: no second voice
  const a = stuckWorld(); let n = 0;
  const no = (o: any, line = "s4") => { o.verdict = "REVISE"; o.findings = [{ line, severity: "must", problem: "The new word changes the meaning.", fix: "Use a word that keeps it." }]; };
  a.w.answer["flat-fact-check"] = (o: any) => { notTaken(o); if (++n > 1) no(o, `s${n + 2}`); };
  const p = await twoVoices(a.w); assert.equal(p.state.status, "skipped"); assert.match(p.state.reason!, /^script: the fact check didn't pass/); assert.deepEqual([a.voiced.length, a.w.claims.size, a.w.counts["flat-fact-check"]], [1, 1, 3]);
  // it refuses the first new word only: the second try answers the finding, and then the voice goes on
  let m = 0; const b = stuckWorld(t => (t.findings.length ? NEW : "You see, your blood grabs the carbon there."));
  b.w.answer["flat-fact-check"] = (o: any) => { notTaken(o); if (++m === 2) no(o); };
  const q = await twoVoices(b.w); assert.ok(hero.waitsForFilm(q), `${q.state.reason}`); assert.deepEqual([b.voiced.length, m, q.json<any>("draft.json").scenes[3].text], [2, 3, NEW]);
  // a changed meaning is refused even with no finding
  let k = 0; const c = stuckWorld();
  c.w.answer["flat-fact-check"] = (o: any) => { notTaken(o); if (++k > 1) o.rewordings.forEach((r: any) => { r.meaning = "changed"; }); };
  assert.equal((await twoVoices(c.w)).state.status, "skipped"); assert.equal(c.voiced.length, 1);
});

await test("a swapped word: the should-fix the script went on with still only warns after it", async () => {
  const { w } = stuckWorld(); let k = 0;
  w.answer["flat-fact-check"] = (o: any) => { notTaken(o); if (++k <= 5) { o.verdict = "REVISE"; o.findings = [{ line: "s1", severity: "should", problem: "Stronger than its evidence.", fix: "Say often." }]; } };
  w.answer["flat-medical"] = (o: any) => { o.verdict = "REVISE"; for (const x of o.settled) x.how = "still_open"; };
  const p = await twoVoices(w, start(w)); assert.ok(hero.waitsForFilm(p), `${p.state.reason}`); assert.equal(k, 6);
  filmed(p); await checked(w, p); assert.equal(p.state.status, "ready", `${p.state.reason}`);
});

await test("a swapped word: a note on another scene opens nothing, a must-fix opens only its own scene, and the hook text and the advice line follow", async () => {
  const S2 = "Most of its mass leaves as carbon dioxide.", again = (severity: string) => {
    const x = stuckWorld(t => (t.findings.length ? NEW : "You see, your blood grabs the carbon there.")); let n = 0;
    x.w.answer["flat-fact-check"] = (o: any, t: any) => { notTaken(o); x.checked.push(t.input); if (++n === 2) { o.verdict = "REVISE"; o.findings = [{ line: "s4", severity: "must", problem: "The new word changes the meaning.", fix: "Another word." }, { line: "s2", severity, problem: "This line needs care.", fix: "Say it plainly." }]; } };
    return x;
  };
  const a = again("should"), p = await twoVoices(a.w); assert.ok(hero.waitsForFilm(p), `${p.state.reason}`); assert.equal(p.json<any>("draft.json").scenes[1].text, S2);
  assert.deepEqual(a.checked[2].reworded_for_the_voice, [{ scene: "s4", before: OLD, after: NEW }], "the swapped line keeps its meaning in the last try too");
  const b = again("must"), q = await twoVoices(b.w); assert.ok(hero.waitsForFilm(q), `${q.state.reason}`); assert.equal(q.json<any>("draft.json").scenes[1].text, "The writer changed another whole scene here too.");
  assert.deepEqual(b.checked[2].reworded_for_the_voice, [{ scene: "s4", before: OLD, after: NEW }]);
  assert.match(SWAP_JOB, /hook_text, key_warning or the scene's cause/);
  // the hook text is a piece of scene 1, so a word swapped there has to change in both
  const was = draft(); was.beats[0].beat = "hook"; was.scenes[1].corrects = ""; was.scenes[0].text = "Burned fat turns into a gas."; was.hook_text = "turns into a gas";
  const now = structuredClone(was); now.scenes[0].text = "Burned fat becomes a gas.";
  const copied = (d: any) => words.shapeProblems(d, "short", limits).some(x => /copied exactly from scene 1/.test(x));
  assert.deepEqual([copied(was), copied(now), copied({ ...now, hook_text: "becomes a gas" })], [false, true, false]);
  assert.equal(keepOtherScenes(was, { ...now, hook_text: "becomes a gas" }, ["s1"]).hook_text, "becomes a gas"); assert.equal(keepOtherScenes(was, { ...now, hook_text: "becomes a gas" }, ["s2"]).hook_text, was.hook_text);
  // the fact checker once asked for the advice line. It stays for the swapped word, even when the checker says "no" now
  const c = stuckWorld(), writer = c.w.answer["flat-writer"] as any; let f = 0;
  c.w.answer["flat-writer"] = (o: any, t: any) => { if (/fact checker found|advice scene is missing/.test(JSON.stringify(t.input))) return; writer(o, t); };
  c.w.answer["flat-fact-check"] = (o: any) => { o.taken = { answer: ++f <= 2 ? "yes" : "no", why: "It is about people taking it." }; };
  const r = await twoVoices(c.w), done = r.json<any>("draft.json"); assert.ok(hero.waitsForFilm(r), `${r.state.reason}`);
  assert.deepEqual([done.scenes[3].text, done.scenes.filter((s: any) => s.care === "advice").length, c.voiced.length], [NEW, 1, 2]);
});

await test("a swap that keeps the word, changes others or adds a not is refused, and a word stuck twice stops the piece", async () => {
  for (const bad of [OLD, "You see, your blood moves all of that carbon right up there.", "You see, your blood never takes the carbon there.", "You see, your heart takes the carbon there.", "You see, your blood stops moving the carbon there."]) {
    const { w, voiced } = stuckWorld(() => bad), p = await twoVoices(w);
    assert.equal(p.state.status, "skipped", bad); assert.match(p.state.reason!, /^script: after 2 fixes/); assert.deepEqual([voiced.length, w.counts["flat-writer"], w.counts["flat-fact-check"]], [1, 4, 1], bad);
  }
  const { w, voiced } = stuckWorld(); w.tool.voice = (p: any, args: string[]) => { voiced.push(args); for (const f of ["narration.wav", "timing.json"]) rmSync(p.path(f), { force: true }); writeFileSync(join(args[args.indexOf("--work") + 1], "stuck.json"), JSON.stringify({ words: STUCK, cost_usd: 0.11 })); return 7; };
  const p = await twoVoices(w); await runSteps(p, hero.heroSteps, w.deps, "voice");
  assert.equal(p.state.status, "skipped"); assert.match(p.state.reason!, /voice failed \(exit 7\)/); assert.equal(voiced.length, 2, "never a third voice");
});

await test("a broken note about the stuck word is an ordinary failed voice, and the format made here never swaps", async () => {
  for (const bad of ["{", { words: [], cost_usd: 0.1 }, { words: STUCK }, { words: STUCK, cost_usd: 0.3 }, { words: STUCK, cost_usd: -1 }, { words: [{ ...STUCK[0], word: "carries the" }], cost_usd: 0.1 }, { words: [{ ...STUCK[0], takes: 1 }], cost_usd: 0.1 }, { words: [{ ...STUCK[0], scene: "s99" }], cost_usd: 0.1 }, { words: [{ ...STUCK[0], word: "zebra" }], cost_usd: 0.1 }]) {
    const { w, voiced } = stuckWorld(undefined, bad), p = await twoVoices(w);
    assert.equal(p.state.status, "skipped", JSON.stringify(bad)); assert.match(p.state.reason!, /voice failed \(exit 7\)/); assert.deepEqual([voiced.length, w.voiceRecords.at(-1)!.record.cost_usd], [1, 0.25], "it counts at its whole cap");
  }
  const only = (text: string) => { const a = draft(), b = draft(); b.scenes[3].text = text; return words.swapProblems(a, b, [{ scene: "s4", word: "carries" }]).length; };
  for (const [t, ok] of [[NEW, true], ["You see, your blood brings carbon there.", true], ["You see, your blood is what moves the carbon there.", true], ["You see, blood takes the carbon there.", false], ["You see, your blood takes the carbon here.", false],
    ["You see, your blood is what then slowly moves the carbon there.", false], ["Your blood takes the carbon there.", false], ["You see, your blood barely moves the carbon there.", false], ["You see, your blood doubles the carbon there.", false],
    ["You see, your blood loses 90% of the carbon there.", false], ["You see, your blood sugar moves the carbon there.", false], ["You see, your blood removes the carbon there.", false], ["You see, your blood might take the carbon there.", false], [OLD, false]] as const) assert.equal(only(t), ok ? 0 : 1, t);
  const pair = (was: string, now: string, word: string) => { const a = draft(), b = draft(); a.scenes[3].text = was; b.scenes[3].text = now; return words.swapProblems(a, b, [{ scene: "s4", word }]).length; };
  assert.deepEqual([["It moves from liver to blood.", "It moves to organ from blood.", "liver"], ["Your liver works.", "Your kidney works.", "liver"], ["Your liver works.", "Your organ works.", "liver"], ["It is a door.", "It is an entry.", "door"], ["It becomes gas.", "It turns into gas.", "becomes"]].map(x => pair(x[0], x[1], x[2]) > 0), [true, true, false, false, false]);
  const w = world(), args: string[][] = []; w.tool.voice = (_p: any, a) => { args.push(a); return undefined; };
  const { p } = newPiece(w); for (const needs of ["claude", "voice"] as const) await runSteps(p, makeSteps, w.deps, needs);
  assert.equal(args.length, 1); assert.ok(!args[0].includes("--swap"));
});

await test("the hook text: sent with the script, checked when the film comes back, and never a number cut short", async () => {
  const p = await wordsOf(heroWorld()), plain = p.json<any>("film-script.json");
  assert.equal(plain.hook_text, undefined, "none on a myth"); assert.deepEqual([plain.shots[0].beat, plain.shots.map((s: any) => s.rehook === true)], ["myth", p.json<any>("draft.json").scenes.map((s: any) => s.id === "s4")]);
  const HOOK = "burned fat turns into heat", d = p.json<any>("draft.json"); d.hook_text = HOOK; p.write("draft.json", d);
  const given = hero.filmScript(p); assert.equal(given.hook_text, HOOK); p.write("film-script.json", given);
  const said = (change: (f: Film) => void) => { filmed(p, change); return hero.filmProblems({ given, back: p.json("film/script.json"), draft: d, timing: p.json("timing.json"), timeline: p.json("film/timeline.json"), signs: p.json("film/signs.json"), report: p.json("film/cover.json"), video: p.sha("film/final.mp4"), cover: p.sha("film/cover.jpg") }).join("; "); };
  const end = p.json<any>("timing.json").scenes[1].start;
  assert.equal(said(() => undefined), "", "a film without the hook text still counts");
  assert.equal(said(f => { f.timeline.hook = { text: HOOK, t0: 0, t1: 2.3 }; }), "");
  const seen = hero.heroOnScreen(p.json("film/timeline.json"), d, []); assert.deepEqual(seen[0], { kind: "label", scene: "s1", text: HOOK, start: 0, end: 2.3 }, "the readers of the finished film see it");
  assert.deepEqual(seen.filter(x => x.text === "InforMed"), [
    { kind: "label", scene: d.scenes[0].id, text: "InforMed", start: 0, end: (p.json("film/timeline.json") as {dur:number}).dur },
  ], "the persistent channel word is listed for the whole film");
  for (const [bad, why] of [[{ text: "burned fat turns", t0: 0, t1: 2 }, /isn't the script's/], [{ t0: 0, t1: 2 }, /isn't the script's/], [null, /isn't the script's/], [{ text: HOOK, t0: 0.5, t1: 2 }, /wrong time/], [{ text: HOOK, t0: 0, t1: end + 1 }, /wrong time/], [{ text: HOOK, t0: 0 }, /wrong time/], [{ text: HOOK, t0: 0, t1: "2.3" }, /wrong time/], [{ text: HOOK, t0: 0, t1: [2] }, /wrong time/], [{ text: HOOK, t0: 0, t1: true }, /wrong time/], [{ text: HOOK, t0: 0, t1: 0.01 }, /wrong time/]] as const)
    assert.match(said(f => { f.timeline.hook = bad; }), why, JSON.stringify(bad));
  d.hook_text = ""; assert.match(said(f => { f.timeline.hook = { text: HOOK, t0: 0, t1: 2 }; }), /isn't the script's/, "a hook the script doesn't have");
  // before the voice: a number is never cut short, and the words fit the screen
  for (const [text, part, cut] of [["About 2.5 pounds go.", "About 2", true], ["90% of it leaves.", "90", true], ["90 percent of it leaves.", "90", true], ["You lose 5 to 10 pounds.", "10 pounds", true], ["Two thirds of it leaves.", "Two", true], ["It fell by 1,000 steps.", "000 steps", true],
    ["You can lose 2.5kg of fat.", "5kg of fat", true], ["You need B12.5 of it.", "You need B12", true], ["1 in 5 adults has it.", "5 adults has it", true], ["Only one out of ten people know.", "ten people know", true], ["Two point five pounds go.", "five pounds go", true],
    ["You lose 5 pounds to 10 pounds.", "You lose 5 pounds", true], ["You lose 5 pounds a week.", "You lose 5 pounds", true], ["You lose 5 pounds in a week.", "You lose 5 pounds", true], ["You lose 5 pounds weekly.", "You lose 5 pounds", true], ["You lose 5 pounds to 10 pounds.", "10 pounds", true],
    ["Two organs clean your blood every minute.", "Two organs clean your blood", false], ["One hormone falls every night.", "One hormone falls", false], ["This one hormone rises every meal.", "This one hormone rises", false], ["Two hormones and three organs help.", "Two hormones", false], ["1 in 5 adults has it.", "1 in 5 adults", false],
    ["Your body makes GLP-1 after every meal.", "Your body makes GLP-1", false], ["Type 2 diabetes is common.", "Type 2", false], ["In 2020 it changed.", "In 2020", false], ["No one told you this.", "No one", false], ["GLP-1 levels rise when you eat.", "GLP-1 levels rise", false],
    ["Two thirds of it leaves.", "Two thirds", false], ["Your body burns 2.5 pounds.", "2.5 pounds", false], ["Someone knows it.", "Someone", false], ["In 2020, it changed.", "In 2020", false], ["The liver has four jobs.", "four jobs", false]] as const) {
    assert.equal(words.cutsNumber(text, part), cut, `${text} | ${part}`);
    const x = draft(); x.beats[0].beat = "hook"; x.scenes[1].corrects = ""; x.scenes[0].text = text; x.hook_text = part; assert.equal(words.shapeProblems(x, "short", limits).some(y => /cuts a number short/.test(y)), cut);
  }
});

await test("why the voice was refused: the owner reads every word, and the public log only kinds, numbers and scene ids", async () => {
  const p = await wordsOf(heroWorld());
  assert.ok(!/voice/.test(cli.whyText(p).counts), "a piece with no voice record says nothing about it");
  const heard = (h: string, scene = "s3") => ({ scenes: ["s1", "s3"], differences: [{ scene, expected: "secret word", heard: h }] });
  const take = (n: number, ok: boolean, ...problems: string[]) => ({ take: `t00_r1_${n}`, tokens: 1, max_tokens: 2, wpm: 200 + n, ok, problems });
  p.write("logs/voice-words.json", [heard("secret bird"), take(0, false, "words differ in 1 places", "medicine name 1/0"), heard("secret herd"), take(1, false, "words differ in 1 places", "a secret new reason"),
    take(2, false, "length: 240 words a minute", "pitch +3.4 semitones from the nearest approved take"), { scenes: ["s1"], tolerated: [{ scene: "s1", expected: "secret", heard: "secrets" }] }, take(3, true), heard("secret alone", "s1"), { finished: "t00_r1_3", problems: ["chunk 0: words differ in 1 places"] }, heard("secret settled", "s1"), { finished: "t00_r1_3", problems: ["1 plain places heard differently only on their own"], settled: true }, heard("secret late", "secret-id"), take(4, false, "the last 4 words aren't heard exactly")]);
  const w = cli.whyText(p);
  for (const x of ['t00_r1_0: refused, 200 words a minute; words differ in 1 places; medicine name 1/0', 's3: the script says "secret word", heard "secret bird"', '2 of 5 takes, s3: "secret word" heard as "secret bird" (1), "secret herd" (1)', "a secret new reason", "t00_r1_3: passes", "t00_r1_3: refused in the finished sound; chunk 0: words differ in 1 places", 'a part on its own heard "secret alone"', "t00_r1_3: settled in the finished sound", 'a part on its own heard "secret settled"']) assert.ok(w.text.includes(x), x);
  assert.match(w.counts, /voice 1 of 5 takes passed, 200 to 204 words a minute; finished sounds refused 1; settled 1; words differ 2; medicine name 1; other 1; pace 1; pitch 1; last words 1; one place in s3 in 2 takes \(2 words, heard as 2 different things\); one place in a scene in 1 takes/);
  assert.ok(!/secret|bird|herd/.test(w.counts));
});

await test("replaying saved takes: read only, the store's keys in one step, and only this piece's own takes", async () => {
  const code = readFileSync(join(REPO, ".github/workflows/hero-voice-replay.yml"), "utf8").split("\n").filter(l => !l.trim().startsWith("#")).join("\n");
  assert.match(code, /^on:\n  workflow_dispatch:\n/m); assert.match(code, /^permissions: \{ contents: read \}$/m);
  assert.ok(!/upload-artifact|actions\/cache|contents: write|github\.token|GEMINI|CLAUDE_CODE|TELEGRAM/.test(code));
  const keyed = code.split(/\n      - /).filter(x => /secrets\./.test(x));
  assert.equal(keyed.length, 1); assert.match(keyed[0], /cli\.ts takes-pull/);
});

await test("the topic radar runs for this format only while it is switched on", async () => {
  const { radarWanted } = await import("../src/lib/aiBudget.js"), quota = (config as any).videos;
  try {
    (config as any).videos = { ...quota, shortPerDay: 0, longPerWeek: 0 };
    const only = () => { config.paused = { ...config.paused!, formats: [...config.paused!.formats, "carousel"] }; return radarWanted(); };
    switches(); assert.equal(only(), true);
    switches({ approved: false }); assert.equal(only(), false);
    switches({ perDay: 0 }); assert.equal(only(), false);
  } finally { (config as any).videos = quota; switches(); }
});

await test("the plan: goes on with an open piece first, then the first date with room, and it stops after its extra tries", () => {
  const s = (piece: string, status: string, date = "2026-12-03", mode = "real") => ({ piece, status, date, mode }) as any, o = { mode: "real" as const, today: "2026-12-03", items: [] as any[], quota: 1 };
  assert.deepEqual(cli.planHero({ ...o, states: [] }), { fresh: { date: "2026-12-03", piece: "S60" } });
  for (const open of ["making", "paused", "ready"]) assert.deepEqual(cli.planHero({ ...o, states: [s("S60", "skipped"), s("S61", open)] }), { resume: { date: "2026-12-03", piece: "S61" } }, open);
  assert.deepEqual(cli.planHero({ ...o, states: [s("S60", "skipped")] }), { fresh: { date: "2026-12-03", piece: "S61" } });
  assert.equal(cli.planHero({ ...o, states: ["S60", "S61", "S62"].map(x => s(x, "skipped")) }).fresh!.date, "2026-12-04", "one a day and two extra tries");
  assert.deepEqual(cli.planHero({ ...o, states: ["03", "04", "05"].flatMap(d => ["S60", "S61", "S62"].map(x => s(x, "skipped", `2026-12-${d}`))) }), {});
  assert.deepEqual(cli.planHero({ ...o, states: [s("S60", "making", "2026-11-20")] }), { fresh: { date: "2026-12-03", piece: "S60" } }, "one too old is left");
  const booked = { id: "S1-x", date: "2026-12-02", kind: "short", status: "ready", format: "flat-space", posts: [{ status: "scheduled", slot: "2026-12-03T18:00:00Z" }] } as any;
  assert.equal(cli.planHero({ ...o, states: [], items: [booked] }).fresh!.date, "2026-12-04", "another format's Short fills the day");
  assert.deepEqual(cli.planHero({ ...o, mode: "test", states: [s("S60", "making")] }), { fresh: { date: "2026-12-04", piece: "S60" } }, "test and real pieces are apart");
});

process.chdir(REPO);
// Windows can hold a file for a moment: a leftover temp folder is no test result
try { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the system to clear */ }
if (failed.length) { console.error(`hero-book-selftest: ${passed} passed, ${failed.length} FAILED: ${failed.join(" | ")}`); process.exit(1); }
console.log(`hero-book-selftest: ${passed} tests passed`);
