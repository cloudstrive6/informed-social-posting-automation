/**
 * Tests of the builder (src/flat/build.ts): the writer's builder format, the check before the voice, and the shot plans
 * it builds. They run as part of scripts/flat-make-selftest.ts, or alone:
 *
 *   npx tsx scripts/flat-build-selftest.ts
 *
 * No AI, no network and nothing paid. The kit's own plan checks (src/flat/kit/lib/plan.mjs) judge every built plan, and
 * the frame checks judge the fixture's.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as build from "../src/flat/build.js";
import { ADVICE_BRIGHT, ADVICE_SECONDS, READ_TIME, beforeVoiceProblems, builderRules, plansBeforeVoice, builtPlanProblems, endOnly, LAST_LINE_WORDS, keepOtherScenes, kitToWriter, makeSteps, NOTE_FAULT, onScreen, shotsAt, RENDER_FAULT_NEAR, renderRefusal, shotProblems, shotTimes, type Deps } from "../src/flat/make.js";
import { kitAnswer } from "../src/flat/tools.js";
import { reuseOf } from "../src/flat/plan.js";
import { draftFromLines, linesFromDraft, schemaProblems, shortDraftSchema, type Draft, type Line, type Picture, type ShortDraft, type Shots } from "../src/flat/schema.js";
import { ADVICE, LIMITS, SAME_PLANS } from "../src/flat/settings.js";
import type { State } from "../src/flat/state.js";
import { actSentences, rewriteProblems, scriptProblems, SHORT_WORDS_LEAST, shortWordProblems, spokenWords, voiceGate, words, type Timing } from "../src/flat/words.js";
import * as ACT from "./flat-act-fixtures.js";

type Test = (name: string, fn: () => unknown) => Promise<void>;
const clone = <T>(x: T): T => structuredClone(x);

/** A myth-bust Short in the builder format that keeps every rule: 112 words, 87 of them outside the advice scene, whose 18 calm words have their own pictures (2026-12-16: the advice scene in two shots). */
export const builderShort = (): ShortDraft => ({
  title: "Why Hunger Starts in Your Brain", sentence: "After this, someone curious about hunger will understand that the brain helps set hunger about why they feel hungry.",
  medicines: [], framework: "myth-bust", hook_text: "", rehook_scene: "s5", answer_scene: "s2", key_warning: "",
  scenes: [
    { id: "s1", beat: "myth", care: "none", limits: [], cause: "", corrects: "", action: "" },
    { id: "s2", beat: "bust", care: "none", limits: [], cause: "", corrects: "s1", action: "" },
    { id: "s3", beat: "science", care: "none", limits: [], cause: "", corrects: "", action: "" },
    { id: "s4", beat: "science", care: "none", limits: ["Simplified illustration, not to scale"], cause: "", corrects: "", action: "" },
    { id: "s5", beat: "science", care: "none", limits: [], cause: "", corrects: "", action: "" },
    { id: "s6", beat: "fix", care: "none", limits: [], cause: "", corrects: "", action: "" },
    { id: "s7", beat: "fix", care: "none", limits: [], cause: "", corrects: "", action: "" },
    { id: "s8", beat: "fix", care: "advice", limits: [], cause: "", corrects: "", action: "" },
    { id: "s9", beat: "reward", care: "none", limits: [], cause: "", corrects: "", action: "" },
  ],
  lines: [
    { n: 1, scene: "s1", text: "Hunger can feel like a job for your stomach alone.", pictures: [{ world: "organ-space", subject: "stomach" }, { world: "lab", subject: "" }] },
    { n: 2, scene: "s2", text: "Your brain helps set it too, through areas that track fullness.", pictures: [{ world: "space", subject: "brain" }, { world: "path", subject: "" }] },
    { n: 3, scene: "s3", text: "A gut hormone called GLP-1 rises after you eat a meal.", pictures: [{ world: "kitchen", subject: "meal" }, { world: "landmark", subject: "" }] },
    { n: 4, scene: "s4", text: "It reaches receptors on cells that help your brain sense fullness.", pictures: [{ world: "cell-surface", subject: "" }, { world: "calendar-pages", subject: "" }] },
    { n: 5, scene: "s5", text: "You see, that signal fades between meals, so hunger returns.", pictures: [{ world: "bedroom", subject: "" }, { world: "desk", subject: "notebook" }] },
    { n: 6, scene: "s6", text: "Slower meals give that signal more time to arrive.", pictures: [{ world: "path", subject: "" }, { world: "space", subject: "clock" }] },
    { n: 7, scene: "s7", text: "Protein and fibre at a meal can help you stay full for longer.", pictures: [{ world: "kitchen", subject: "meal" }, { world: "lab", subject: "" }] },
    { n: 8, scene: "s8", text: ADVICE, pictures: [{ world: "consult", subject: "" }] },
    { n: 9, scene: "s8", text: "They can explain what fits your health, your other medicines, and the plans you have for living well.", pictures: [{ world: "desk", subject: "notebook" }, { world: "calendar-pages", subject: "" }] },
    { n: 10, scene: "s9", text: "Hunger is a conversation between your gut and your brain, every day.", pictures: [{ world: "organ-space", subject: "brain" }] },
  ],
  audit: { words: 112, counted_words: 87, sentences: 10, scenes: 9 },
  settled: [],
});

// the real kit, from this repo: the producer's own self-test runs in a temporary folder with a small stand-in catalogue
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const raw = JSON.parse(readFileSync(join(ROOT, "src/flat/kit/catalogue.json"), "utf8")), L = LIMITS;
const catalogue = { parts: Object.entries(raw.parts as Record<string, { formats: string[] }>).map(([name, x]) => ({ name, formats: x.formats })), raw };
const kitScript = (d: Draft) => ({ id: "selftest", kind: "short", ...(d.hook_text ? { hook_text: d.hook_text } : {}), scenes: d.scenes.map(s => ({ id: s.id, text: s.text, care: s.care, limits: s.limits })) });
const good = () => draftFromLines(builderShort());
/** change the fixture in its own format, then read it as the checks do */
const changed = (f: (r: ShortDraft) => void, renumber = true) => { const r = builderShort(); f(r); if (renumber) { r.lines.forEach((l, i) => { l.n = i + 1; }); r.audit.sentences = r.lines.length; r.audit.scenes = r.scenes.length; } return draftFromLines(r); };

/** every timing the check before the voice builds a script at: the three reads and the whole paces between the band's ends */
const sweep = (d: Draft): { name: string; t: Timing }[] => {
  const band = build.paceBand(d, 60);
  return [...build.READS.map(r => ({ name: r, t: build.readTiming(d, r, 60) })), ...[...Array(build.ADVICE_SWEEP + 1).keys()].map(k => { const pace = band.fast + (band.slow - band.fast) * k / build.ADVICE_SWEEP; return { name: pace.toFixed(3), t: build.estimateTiming(d.scenes, pace, 60) }; })];
};
/** a small seeded random number generator, so a failure can be run again */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const WORDS = "your body makes this signal after each meal and the brain reads it slowly over time while cells answer with small steady changes that people rarely notice until later".split(" ");
const POOL: Picture[] = [{ world: "lab", subject: "" }, { world: "path", subject: "" }, { world: "landmark", subject: "" }, { world: "calendar-pages", subject: "" }, { world: "bedroom", subject: "" }, { world: "space", subject: "bulb" }, { world: "desk", subject: "notebook" }, { world: "space", subject: "home" }, { world: "desk", subject: "book" }, { world: "consult", subject: "" }];

/** A random script in the builder format. Only some keep every bound; builderProblems says which. */
function randomScript(r: () => number): Draft {
  const pick = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), sentence = (n: number) => { const w = Array.from({ length: n }, () => WORDS[pick(0, WORDS.length - 1)]); if (n > 6 && r() < 0.5) w[pick(2, n - 3)] += ","; w[0] = w[0][0].toUpperCase() + w[0].slice(1); return `${w.join(" ")}.`; };
  const n = pick(7, 11), advice = n - 2, warning = r() < 0.3 ? advice - 1 : -1, scenes: ShortDraft["scenes"] = [], lines: Line[] = [];
  let before: Picture[] = [];
  for (let i = 0; i < n; i++) {
    const id = `s${i + 1}`, care = i === advice ? "advice" : i === warning ? "warning" : "none";
    // the advice line and 13 to 20 calm words, in one or two sentences, each with pictures of its own (2026-12-16)
    const calmWords = pick(13, 20), two = r() < 0.4 ? pick(6, calmWords - 6) : 0;
    const texts = care === "advice" ? [ADVICE, ...(two ? [sentence(two), sentence(calmWords - two)] : [sentence(calmWords)])] : care === "warning" ? [sentence(pick(8, 20))] : i === n - 1 ? [sentence(pick(3, 14))] : Array.from({ length: r() < 0.2 ? 2 : 1 }, () => sentence(pick(3, 18)));
    const limits = care === "none" && i > 0 && i < n - 1 && r() < 0.35 ? [`Limit ${pick(1, 3)}.`] : [];
    scenes.push({ id, beat: i === n - 1 ? "reward" : i === 0 ? "myth" : i === 1 ? "bust" : i < n / 2 ? "science" : "fix", care, limits, cause: care === "warning" ? texts[0].split(" ").slice(0, 4).join(" ") : "", corrects: "", action: "" });
    for (const text of texts) {
      const calm = care === "none" || (care === "advice" && text !== ADVICE);
      const want = !calm ? 1 : words(text).length >= build.TWO_PICTURES || r() < 0.3 ? 2 : 1, pictures: Picture[] = [];
      const pool = [...POOL].sort(() => r() - 0.5).filter(p => (i !== n - 1 || p.subject) && (care !== "advice" || text === ADVICE || !["consult", "space"].includes(p.world)));
      for (const p of pool) if (pictures.length < want && !pictures.some(q => q.world === p.world) && (!calm || !before.some(q => q.world === p.world || (p.subject && q.subject === p.subject)))) pictures.push(p);
      if (calm) before = pictures; else before = [];
      lines.push({ n: lines.length + 1, scene: id, text, pictures });
    }
  }
  // the writer's own rule: the re-hook scene starts between 35% and 65% of the words
  const total = lines.reduce((k, l) => k + words(l.text).length, 0), share = (i: number) => lines.filter(l => Number(l.scene.slice(1)) <= i).reduce((k, l) => k + words(l.text).length, 0) / total;
  const mid = scenes.map((s, i) => ({ s, i })).filter(x => x.i > 0 && x.i < n - 1 && x.s.care === "none" && share(x.i) >= 0.35 && share(x.i) <= 0.65)[0];
  return draftFromLines({ title: "A Random Script", sentence: "", medicines: [], framework: "myth-bust", hook_text: "", rehook_scene: mid?.s.id ?? "s1", answer_scene: "s2", key_warning: "", scenes, lines, audit: { words: 0, counted_words: 0, sentences: lines.length, scenes: n }, settled: [] });
}
/** the voice at one steady pace, or with each word and pause a little faster or slower */
function voiced(d: Draft, r: () => number, scale: number, jitter: number): Timing {
  const base = build.estimateTiming(d.scenes, scale, 60), wobble = () => 1 + jitter * (2 * r() - 1);
  if (!jitter) return base;
  let shift = 0, last = 0;
  const scenes = base.scenes.map(s => {
    const ws = s.words.map(w => { const gap = (w.start - last) * wobble(), len = (w.end - w.start) * wobble(), start = last + shift * 0 + gap; last = w.start; return { w: w.w, gap, len, start }; });
    return { id: s.id, ws };
  });
  let t = 0;
  const out = scenes.map(s => { const wordsOut = s.ws.map(w => { t += w.gap; const o = { w: w.w, start: +t.toFixed(3), end: +(t + w.len).toFixed(3) }; return o; }); return { id: s.id, start: wordsOut[0].start, end: wordsOut.at(-1)!.end, words: wordsOut }; });
  shift = out.at(-1)!.end;
  return { fps: 60, duration: Math.ceil((shift + 0.33 + 0.2 * r()) * 60) / 60, scenes: out };
}

/** the fixture world with the builder switched on, and the real catalogue in place of the stand-in */
function builderOn(w: any, limits: typeof LIMITS) { const was = w.deps.supported; w.deps = { ...w.deps, limits: { ...limits, builder: { short: true, long: true } }, supported: () => ({ ...was(), catalogue }) }; }

export async function builderTests(test: Test, fixtures?: { world: () => any; newPiece: (w: any, o?: any) => { p: any }; runJob: (w: any, stopAfter?: string) => Promise<any>; limits: typeof LIMITS }) {
  const kit = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/plan.mjs")).href), text = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/text.mjs")).href), music = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/music.mjs")).href);

  // ---- the format ----
  await test("builder: the fixture is in the writer's schema, and reads as a draft every older check accepts", () => {
    assert.deepEqual(schemaProblems(builderShort(), shortDraftSchema(build.pictureWorlds(raw), build.pictureSubjects(raw))), []);
    const d = good();
    assert.deepEqual(scriptProblems(d, "short", [], L), []);
    assert.equal(d.scenes[7].text, `${ADVICE} They can explain what fits your health, your other medicines, and the plans you have for living well.`);
    assert.deepEqual(d.beats.map(b => b.beat), ["myth", "bust", "science", "science", "science", "fix", "fix", "fix", "reward"]);
    assert.deepEqual([d.audit!.words, d.audit!.counted_words], [d.scenes.reduce((n, s) => n + words(s.text).length, 0), d.scenes.filter(s => s.care === "none").reduce((n, s) => n + words(s.text).length, 0)], "the fixture's own audit is right");
    assert.deepEqual(draftFromLines(linesFromDraft(d)), d, "the writer sees its last answer in its own format");
  });
  // poses offered to the writer: "" is no person, and every picture must carry one under the strict schema
  const poses = build.picturePoses(raw), posed = (r: ShortDraft) => { for (const l of r.lines) for (const p of l.pictures) p.pose ??= ""; return r; };
  await test("builder: with poses offered, a script with no person is in the schema and builds exactly as before", () => {
    assert.deepEqual(poses, ["eating", "waiting", "walking", "feeling-full", "thinking"]);
    const offered = shortDraftSchema(build.pictureWorlds(raw), build.pictureSubjects(raw), "short", poses), r = posed(builderShort());
    assert.deepEqual(schemaProblems(r, offered), []);
    assert.match(schemaProblems(builderShort(), offered).join(" | "), /pose is missing/, "the writer must fill pose, with \"\" for no person");
    const d = draftFromLines(r);
    assert.deepEqual(d, good(), "the draft is the same as one written before poses were offered");
    const t = build.estimateTiming(d.scenes, 1, 60);
    assert.equal(JSON.stringify(build.buildShots(d, t, raw, L, { most: 4 })), JSON.stringify(build.buildShots(good(), t, raw, L, { most: 4 })), "and so are its shots");
    assert.ok(!JSON.stringify(build.buildShots(d, t, raw, L, { most: 4 }).plans).includes('"person"'));
  });
  await test("builder: a picture with a pose builds a person shot the kit accepts", () => {
    const r = posed(builderShort()); r.lines[5].pictures = [{ world: "space", subject: "", pose: "waiting" }, { world: "path", subject: "", pose: "" }];
    const offered = shortDraftSchema(build.pictureWorlds(raw), build.pictureSubjects(raw), "short", poses);
    assert.deepEqual(schemaProblems(r, offered), []);
    const d = draftFromLines(r);
    assert.deepEqual(build.builderProblems(d, raw, L), []);
    const t = build.estimateTiming(d.scenes, 1, 60), built = build.buildShots(d, t, raw, L, { most: 4 });
    assert.ok(built.plans.length > 0, built.problems.join(" | "));
    // the plans differ in where a shot is free; those that can show the person do, once, and the kit accepts them
    const withPerson = built.plans.filter(x => x.shots.shots.some(y => y.part === "person"));
    assert.ok(withPerson.length > 0, "a plan shows the person");
    for (const plan of withPerson) {
      const person = plan.shots.shots.filter(x => x.part === "person");
      assert.equal(person.length, 1, "one person shot");
      assert.deepEqual([person[0].props.world, person[0].props.pose], ["space", "waiting"]);
      assert.equal(person[0].scene, "s6");
      assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(plan.shots)).problems, [], "the kit's plan checks accept it");
    }
  });
  await test("builder: a walking person acts out \"walk\" as the shoe does", () => {
    const r = posed(builderShort()); r.lines[5].text = "Some people walk to the shop and back after dinner."; r.lines[5].pictures = [{ world: "path", subject: "", pose: "walking" }, { world: "space", subject: "clock", pose: "" }];
    const d = draftFromLines(r);
    assert.ok(!build.builderProblems(d, raw, L).some(x => /action word "walk"/.test(x)), build.builderProblems(d, raw, L).join(" | "));
    const still = posed(builderShort()); still.lines[5].text = r.lines[5].text; still.lines[5].pictures = [{ world: "path", subject: "", pose: "" }, { world: "space", subject: "clock", pose: "" }];
    assert.ok(build.builderProblems(draftFromLines(still), raw, L).some(x => /action word "walk"/.test(x)), "with no one walking it is still refused");
  });
  await test("builder: a person is never shown with a dosing schedule, a medicine's name or a condition (plan.mjs refuses the same)", () => {
    const shown = (text: string, pose: string, world = "space") => build.shownPicture({ world, subject: "", pose }, text, raw);
    for (const [text, word] of [["Most people take it once a week.", "take"], ["Most people get their jab every week.", "jab"], ["Ozempic sits on the table beside the lunch.", "ozempic"], ["People with diabetes eat lunch too.", "diabetes"]]) {
      const pose = /lunch/i.test(text) ? "eating" : "waiting";
      assert.equal(build.personGuard(text, raw), word, text);
      assert.deepEqual(shown(text, pose), { world: "space", subject: "" }, `${text}: the pose is dropped in code, a plain look`);
      assert.equal(build.pictureProblem({ world: "space", subject: "", pose }, text, raw), "", `${text}: and that costs no rewrite`);
    }
    assert.equal(build.personGuard("Lunch today is a bowl of rice and beans.", raw), "");
    assert.deepEqual(shown("Lunch today is a bowl of rice and beans.", "eating"), { world: "space", subject: "", pose: "eating" }, "an everyday line keeps its person");
    assert.equal(build.pictureProblem({ world: "space", subject: "", pose: "waiting" }, "The bus comes back in an hour.", raw), "", "and so does an everyday wait");
    assert.match(build.pictureProblem({ world: "space", subject: "", pose: "waiting" }, "Check your schedule.", raw), /needs its scene to say/, "\"schedule\" alone no longer calls for a waiting person");
    // the fuel store is never the picture of a measured amount of fat (2026-12-27 S32)
    assert.equal(build.pictureProblem({ world: "desk", subject: "fat-store" }, "Spare fuel is stored as fat.", raw), "");
    for (const x of ["On average, fat mass fell most.", "The scans showed less fat."]) assert.match(build.pictureProblem({ world: "desk", subject: "fat-store" }, x, raw), /is about how much fat was measured/);
    assert.equal(build.pictureProblem({ world: "desk", subject: "fat-store" }, "Muscle mass matters, and spare fuel is stored as fat.", raw), "");
    assert.deepEqual([build.backdropIn({}, "9:16"), build.backdropIn({ formats: ["16:9"] }, "9:16"), build.backdropIn({ formats: ["16:9"] }, "16:9")], [true, false, true], "a backdrop the kit keeps for long videos is never given to a Short");
    // the backdrop: fat cells last, and no blood cells in a video that goes inside the gut
    const topical = (k: string) => k !== "mixed-cells", all = ["mixed-cells", "fat-cells", "red-blood-cells"];
    assert.deepEqual(build.backdropOrder(all, ["space", "lab"], topical), ["red-blood-cells", "mixed-cells", "fat-cells"]);
    assert.deepEqual(build.backdropOrder(all, ["space", "inside-gut"], topical), ["mixed-cells", "red-blood-cells", "fat-cells"]);
    assert.deepEqual(build.backdropOrder(["mixed-cells", "fat-cells"], ["space"], topical), ["mixed-cells", "fat-cells"]);
  });
  // ordinary lines that trip the person guard keep a plain look, and build with no problem for the writer (2026-12-22)
  const guarded: [string, Picture, Picture][] = [
    ["You can take a short walk around the block after dinner.", { world: "path", subject: "", pose: "walking" }, { world: "path", subject: "shoe" }],
    ["Once the meal ends, the signal keeps building for a while.", { world: "space", subject: "", pose: "eating" }, { world: "space", subject: "" }],
    ["You can take your time with each bite at dinner.", { world: "space", subject: "", pose: "eating" }, { world: "space", subject: "" }],
    ["Whatever your condition, you may notice it after lunch.", { world: "space", subject: "", pose: "thinking" }, { world: "space", subject: "" }],
  ];
  const guardedShort = (text: string, picture: Picture) => { const r = posed(builderShort()); r.lines[5] = { ...r.lines[5], text, pictures: [picture, { world: picture.world === "path" ? "space" : "path", subject: "", pose: "" }] }; return r; };
  await test("builder: a scene whose two short sentences share one shot still shows what acts out its action word", () => {
    // 2026-12-28 S13: the shot kept the first sentence's meal and dropped the second's shoe, so the kit refused "walk" on three tries
    const d = changed(r => {
      const i = r.lines.findIndex(l => l.scene === "s7"), after = r.lines.filter(l => l.scene !== "s7").slice(i);
      r.lines = [...r.lines.slice(0, i), { n: 0, scene: "s7", text: "Your meal goes further.", pictures: [{ world: "kitchen", subject: "meal" }] }, { n: 0, scene: "s7", text: "An easy walk counts.", pictures: [{ world: "path", subject: "shoe" }] }, ...after];
    });
    assert.deepEqual(build.builderProblems(d, raw, L), []);
    let plans = 0, shared = 0;
    for (const { name, t } of sweep(d)) for (const plan of build.buildShots(d, t, raw, L, { most: 4 }).plans) {
      const own = plan.shots.shots.filter(x => x.scene === "s7"); plans++; if (own.length === 1) shared++;
      assert.ok(own.some(x => x.props.subject === "shoe"), `${name}: ${JSON.stringify(own)}`);
      assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(plan.shots)).problems.filter((x: string) => /acts it out/.test(x)), [], name);
    }
    assert.ok(plans > 0 && shared > 0, `${plans} plans, ${shared} with one shot for both sentences`);
  });
  await test("builder: the picture that acts out a word comes up by the end of its own sentence, never over a later one", () => {
    const d = changed(r => {
      const i = r.lines.findIndex(l => l.scene === "s7"), after = r.lines.filter(l => l.scene !== "s7").slice(i);
      r.lines = [...r.lines.slice(0, i), { n: 0, scene: "s7", text: "Your meal helps.", pictures: [{ world: "kitchen", subject: "meal" }] }, { n: 0, scene: "s7", text: "A walk counts too.", pictures: [{ world: "path", subject: "shoe" }] },
        { n: 0, scene: "s7", text: "Your notebook can hold the plans you make for each day.", pictures: [{ world: "desk", subject: "notebook" }, { world: "calendar-pages", subject: "" }] }, ...after];
    });
    let plans = 0;
    for (const { name, t } of sweep(d)) for (const plan of build.buildShots(d, t, raw, L, { most: 4 }).plans) {
      const own = plan.shots.shots.filter(x => x.scene === "s7"); plans++;   // words 3 to 6 are the walk
      assert.ok(own.some(x => x.props.subject === "shoe" && x.at <= 6) && !own.some(x => x.props.subject === "shoe" && x.at > 6), `${name}: ${JSON.stringify(own)}`);
    }
    assert.ok(plans > 0, "no plan at all");
  });
  await test("builder: only a plain object stands in for a dropped walking pose, never a person-like subject", () => {
    // a planted person-like subject that walks, listed first and held by the path, as a later catalogue might add one
    const planted = clone(raw) as any;
    planted.subjects = { "strider": { group: "people", acts: ["walk", "walks", "walking", "walked"] }, ...planted.subjects };
    planted.worldGuide.path.holds = [...planted.worldGuide.path.holds, "people"];
    const text = "You can take a short walk to the corner shop and back.", picture = { world: "path", subject: "", pose: "walking" };
    assert.ok(build.pictureSubjects(planted).includes("strider"), "the planted subject is one a picture could use");
    assert.deepEqual(build.shownPicture(picture, text, planted), { world: "path", subject: "shoe" }, "the shoe, never the planted walker");
    assert.ok(!build.STAND_IN_GROUPS.includes("people"));
  });
  await test("builder: a line the person guard trips keeps a plain look, builds, and never shows a person", () => {
    for (const [text, picture, plain] of guarded) {
      const d = draftFromLines(guardedShort(text, picture));
      assert.deepEqual(build.guardPoses(d, raw).lines![5].pictures[0], plain, text);
      assert.deepEqual(build.builderProblems(d, raw, L), [], text);
      const t = build.estimateTiming(d.scenes, 1, 60), built = build.buildShots(d, t, raw, L, { most: 4 });
      assert.ok(built.plans.length > 0, `${text}: ${built.problems.join(" | ")}`);
      for (const plan of built.plans) {
        assert.ok(!plan.shots.shots.some(x => x.part === "person"), `${text}: no person shot`);
        assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(plan.shots)).problems, [], `${text}: the kit accepts the plan`);
      }
      // plan.mjs still refuses a person on these lines: kit faults.mjs, "a person on an ordinary guarded line"
    }
  });
  await test("builder: loose cells on a line that names an organ become a plain picture, never an organ's inside", () => {
    // 2026-12-28 S1: loose cells under "your meal stays in your stomach" read as what the stomach holds
    const at = (text: string, f: (r: ShortDraft) => void = () => {}) => changed(r => { r.lines[5].text = text; r.lines[5].pictures = [{ world: "drifting-cells", subject: "" }]; f(r); });
    const said = "Your meal stays in your stomach for a while.", swap = (d: Draft) => build.guardVessels(d, raw), world = (d: Draft) => swap(d).lines![5].pictures[0].world;
    for (const text of [said, "Your stomach feels full sooner.", "Your liver stores some of it.", "Your brain gets a signal."]) {
      const all = swap(at(text)).lines!, p = all[5].pictures[0];
      assert.ok(build.PLAIN_PICTURES.some(x => x.world === p.world && x.subject === p.subject), `${text} ${JSON.stringify(p)}`);
      assert.ok(![...all[4].pictures, ...all[6].pictures].some(y => y.world === p.world), "not a neighbour's");
    }
    // 2026-12-28 S51: a hormone, the blood, and the line right after one that goes into the blood, even one about cells
    const after = (before: string, text: string) => at(text, r => { r.lines[4].text = before; });
    for (const text of ["This partner hormone is your body's own.", "Both are released into your blood.", "Beta cells release it into your bloodstream."]) assert.notEqual(world(at(text)), "drifting-cells", text);
    for (const before of ["When you eat, both are released into your blood.", "It then travels in the bloodstream.", "It enters your bloodstream.", "It moves through your blood vessels."]) assert.notEqual(world(after(before, "This takes a little time.")), "drifting-cells", before);
    for (const before of ["That shows up in your blood sugar.", "It shows in blood tests."]) assert.equal(world(after(before, "This takes a little time.")), "drifting-cells", before);
    // an advice scene never gets the bulb, which its calm shot can't use
    const care = changed(() => {}), calm = care.lines.findIndex(l => l.scene === care.scenes.find(s => s.care === "advice")!.id && l.text !== build.ADVICE);
    assert.ok(calm > 0 && calm < care.lines.length - 1);
    const advice = changed(r => { r.lines[calm].text = "They can explain what fits your hormones."; r.lines[calm].pictures = [{ world: "drifting-cells", subject: "" }, { world: "path", subject: "" }]; r.lines[calm + 1].pictures = [{ world: "desk", subject: "notebook" }, { world: "landmark", subject: "" }]; });
    assert.ok(!swap(advice).lines![calm].pictures.some(p => p.world === "space"));
    // a line about cells, or one that names no organ, keeps them
    for (const text of ["Cells in your stomach make acid.", "This takes a little time.", "Insulin helps sugar move along."]) assert.equal(world(at(text)), "drifting-cells", text);
    // the change never leaves a Short with too few different worlds
    const few = at(said, r => { const five = ["lab", "desk", "path", "landmark", "space"]; r.lines.forEach((l, i) => { if (i !== 5) l.pictures = [{ world: i === 4 || i === 6 ? "lab" : five.slice(1, 4)[i % 3], subject: "" }]; }); });
    const worlds = (d: Draft) => new Set(d.lines!.flatMap(l => l.pictures.map(p => p.world))).size;
    assert.equal(worlds(few), 5); assert.ok(worlds(swap(few)) >= 5);
    const got = swap(at("Your meal stays in your stomach longer.")); assert.deepEqual(swap(got), got, "done once");
    assert.deepEqual(build.builderProblems(got, raw, L), []);
  });
  await test("builder: a blood vessel in a scene about sugar becomes a plain picture in code, and stays in any other scene", () => {
    // 2026-12-27 S43: red cells alone under "keeping your blood sugar steady" read as the sugar's source
    const at = (text: string, f: (r: ShortDraft) => void = () => {}) => changed(r => { r.lines[5].text = text; r.lines[5].pictures = [{ world: "inside-vessel", subject: "" }]; f(r); }), said = "Slower meals keep your blood sugar steady.";
    const cases: [string, (r: ShortDraft) => void][] = [["as it is", () => {}],
      // 2026-12-27 review: the lines beside it count whole, not only the picture next to it
      ["the line before uses the arches first", r => { r.lines[4].pictures = [{ world: "landmark", subject: "" }, { world: "bedroom", subject: "" }]; }],
      ["the line after uses the arches last", r => { r.lines[6].pictures = [{ world: "kitchen", subject: r.lines[6].pictures.find(p => p.world === "kitchen")?.subject ?? "meal" }, { world: "landmark", subject: "" }]; }]];
    for (const [name, f] of cases) {
      const d = at(said, f), got = build.guardVessels(d, raw), all = got.lines!, p = all[5].pictures[0], beside = [...all[4].pictures, ...all[6].pictures];
      assert.ok(build.PLAIN_PICTURES.some(x => x.world === p.world && x.subject === p.subject), `${name}: ${JSON.stringify(p)}`);
      assert.ok(!beside.some(y => y.world === p.world || (p.subject && y.subject === p.subject)), `${name}: nothing it shares with the lines beside it`);
      assert.deepEqual(build.guardVessels(got, raw), got, "done once");
      assert.deepEqual(all.map(l => l.text), d.lines!.map(l => l.text), "no word changes");
      const had = new Set(build.lineProblems(d, raw)); assert.deepEqual(build.lineProblems(got, raw).filter(x => !had.has(x)), [], `${name}: no new problem`);
    }
    assert.deepEqual(build.builderProblems(build.guardVessels(at(said), raw), raw, L), []);
    assert.equal(build.guardVessels(at("The signal travels in your blood after a meal."), raw).lines![5].pictures[0].world, "inside-vessel");
    // a saved draft in the builder is left as it is, so a paid piece keeps its plans
    const saved = at(said); assert.equal(build.guardPoses(saved, raw), saved);
  });
  await test("builder: the fixture passes the check before the voice, at every pace", () => {
    assert.deepEqual(build.lineProblems(good(), raw), []);
    assert.deepEqual(build.builderProblems(good(), raw, L), []);
  });
  await test("builder: the schema's worlds and subjects are the catalogue's own, and a name outside them is refused", () => {
    const s = shortDraftSchema(build.pictureWorlds(raw), build.pictureSubjects(raw)), bad = builderShort();
    const all = (raw as { parts: { look: { props: { world: { values: string[] } } } } }).parts.look.props.world.values;
    assert.deepEqual(build.pictureWorlds(raw), all.filter(w => !build.OFF_PALETTE_PLACES.includes(w)), "the catalogue's look worlds less the places a Short can't use");
    assert.ok(build.pictureWorlds(raw).length >= 16 && !build.pictureWorlds(raw).includes("help") && !build.pictureWorlds(raw).includes("shelf"));
    assert.ok(build.pictureSubjects(raw).includes("brain") && !build.pictureSubjects(raw).includes("phone"));
    bad.lines[0].pictures[0].world = "the-moon";
    assert.match(schemaProblems(bad, s).join("; "), /isn't one of the allowed values/);
  });

  // ---- planted faults: each out-of-bounds input is refused with its exact rule ----
  const planted: [string, (r: ShortDraft) => void, RegExp][] = [
    ["two sentences in one line", r => { r.lines[2].text = "A gut hormone rises. It rises after a meal."; }, /^line 3: each line is exactly one sentence/],
    ["lines out of number order", r => { r.lines[1].n = 7; }, /^lines: number them 1, 2, 3/],
    ["a scene with no line", r => { r.lines.splice(4, 1); }, /every scene needs at least one line/],
    ["a line of 23 words", r => { r.lines[2].text = `${Array(22).fill("meal").join(" ")} meal.`.replace(/^m/, "M"); }, /^line 3: it has 23 words, and one sentence may have at most 22/],
    ["an 11-word line with one picture", r => { r.lines[1].pictures.pop(); }, /^line 2: a sentence of 8 words or more is shown in two shots, so it needs 2 pictures/],
    ["two pictures in one world", r => { r.lines[1].pictures[1] = { world: "space", subject: "" }; }, /^line 2: its pictures must be in different worlds/],
    ["a body world its scene doesn't name", r => { r.lines[5].pictures[1] = { world: "kidney", subject: "" }; }, /^line 6 picture 2: the world "kidney" shows one part of the body, so its scene must say one of: kidney/],
    ["a subject its scene doesn't name", r => { r.lines[5].pictures[0] = { world: "space", subject: "heart" }; }, /^line 6 picture 1: the subject "heart" needs its scene to say one of: heart/],
    ["a subject in a world that holds none", r => { r.lines[3].pictures[0] = { world: "cell-surface", subject: "cell" }; }, /^line 4 picture 1: the world "cell-surface" can't hold the subject "cell"/],
    ["a world that needs a subject, without one", r => { r.lines[4].pictures[1] = { world: "desk", subject: "" }; }, /^line 5 picture 2: the world "desk" needs a subject/],
    ["an organ in a world made of its own parts", r => { r.lines[1].pictures[1] = { world: "pancreas-cells", subject: "" }; r.lines[1].pictures[0] = { world: "pancreas-cells", subject: "pancreas" }; r.lines[1].text = "Your brain and pancreas help set it, through areas that track fullness."; }, /can't hold the subject "pancreas"/],
    ["a place the palette check refuses", r => { r.lines[0].pictures[1] = { world: "drifting-cells", subject: "" }; }, /^line 1 picture 2: the world "drifting-cells" can't be used in a Short: its colours fall outside the channel's palette/],
    ["two lines in a row in one world", r => { r.lines[2].pictures[1] = { world: "path", subject: "" }; }, /^line 3: it uses the world "path", and so does line 2 just before it/],
    ["two lines in a row with one subject", r => { r.lines[1].pictures[0] = { world: "space", subject: "stomach" }; r.lines[1].text = "Your stomach and brain help set it too, through areas that track fullness."; }, /^line 2: it uses the subject "stomach", and so does line 1/],
    ["an organ next to a world full of cells", r => { r.lines[2].pictures[1] = { world: "cell-surface", subject: "" }; r.lines[2].text = "A gut hormone called GLP-1 reaches cells after you eat a meal."; r.lines[3].pictures[0] = { world: "landmark", subject: "" }; }, /^line 3: it uses a world full of cells \(cell-surface or fat\), next to line 2, which shows an organ/],
    ["fewer than 5 worlds", r => { for (const [i, l] of r.lines.entries()) if (i < 7) l.pictures = i % 2 ? [{ world: "lab", subject: "" }, { world: "path", subject: "" }] : [{ world: "landmark", subject: "" }, { world: "bedroom", subject: "" }]; r.lines[8].pictures = [{ world: "lab", subject: "" }, { world: "path", subject: "" }]; r.lines[9].pictures = [{ world: "lab", subject: "bulb" }]; }, /^lines: the pictures use 4 different worlds, and a Short needs at least 5/],
    ["an action word with no subject acting it out", r => { r.lines[5].text = "Some people walk to the bus stop each morning."; }, /^s6: it says the action word "walk", so the first picture of one of its lines needs a subject that acts it out: shoe/],
    ["an action word only a moving part can show", r => { r.lines[2].text = "A gut hormone rises as your stomach empties after a meal."; }, /^s3: it says "empties", which only a moving part of the kit can act out/],
    ["a reward with no subject", r => { r.lines[9].pictures = [{ world: "landmark", subject: "" }]; }, /^line 10: the reward's first picture needs a subject/],
    ["a reward in two lines", r => { r.lines.push({ n: 11, scene: "s9", text: "It never stops.", pictures: [{ world: "space", subject: "bulb" }] }); }, /^lines: the last scene, the reward, is exactly one line/],
    ["an urgent scene with no action", r => { Object.assign(r.scenes[6], { care: "urgent", cause: "Protein and fibre at a meal" }); }, /^s7: an urgent scene needs "action"/],
    // 2026-12-16 review: the action was matched as a substring here and as whole words by the urgent timing rule, which then skipped the scene
    ["an urgent action that is part of a word", r => { Object.assign(r.scenes[6], { care: "urgent", cause: "Severe stomach pain that keeps getting worse", action: "all your local emergency number right away" }); r.lines[6].text = "Severe stomach pain that keeps getting worse means call your local emergency number right away."; r.lines[6].pictures = [{ world: "help", subject: "" }]; }, /^s7: an urgent scene needs "action": the exact words of what to do, copied from its text as whole words/],
    ["an action in a scene that isn't a warning", r => { r.scenes[5].action = "give that signal more time"; }, /^s6: only a warning or urgent scene has an "action"/],
    ["an advice scene that opens with its calm sentence", r => { [r.lines[7].text, r.lines[8].text] = [r.lines[8].text, r.lines[7].text]; }, /^advice-line s8: the advice scene's first line must be exactly "Not personal advice, so ask your prescriber\."/],
    ["the re-hook's line in the world of the line before it", r => { r.lines[4].pictures = [{ world: "calendar-pages", subject: "" }, { world: "desk", subject: "notebook" }]; r.lines[3].pictures = [{ world: "cell-surface", subject: "" }, { world: "landmark", subject: "" }]; r.lines[2].pictures[1] = { world: "lab", subject: "" }; r.lines[3].pictures[1] = { world: "calendar-pages", subject: "" }; }, /^line 5: it uses the world "calendar-pages", and so does line 4/],
    ["an audit that wasn't counted", r => { r.audit.sentences = 9; }, /^audit: it says 9 sentences in 9 scenes, and there are 10 lines in 9 scenes/],
  ];
  // the palette case only runs while the measured list holds its place (it is empty since 2026-12-26)
  for (const [name, change, why] of planted.filter(([n]) => n !== "a place the palette check refuses" || build.OFF_PALETTE_PLACES.includes("drifting-cells"))) await test(`builder refuses, with the rule: ${name}`, () => {
    const found = build.builderProblems(changed(change, !/number order|wasn't counted/.test(name)), raw, L);
    assert.ok(found.some(x => why.test(x)), `expected ${why}, got: ${found.join(" | ").slice(0, 500)}`);
  });
  const timed: [string, (r: ShortDraft) => void, RegExp][] = [
    ["an advice scene of only the advice line, before a last line too long to stay on its shot", r => { r.lines.splice(8, 1); r.lines[8].text = "Hunger is a long and patient conversation between your gut and your brain, every single day."; }, /^advice-time s8: the advice scene is the advice shot \(4\.55 to 6\.5 s\) alone, or that shot and then a calm shot of its last words \(1\.45 to 6 s\) cut at a word start, at every pace the voice may take\. From its first word to the next scene it lasts [\d.]+ s at the fast pace and [\d.]+ s at the slow one, and it needs 4\.55 s or more at the fast pace and about 1[12]\.\d\d s or less at the slow one\. The calm words after the advice line fits with \d+ to \d+ words of the usual length \(it has 0\).*Give the advice scene the advice line plus about 18 to 20 calm words/],
    ["an advice scene of 40 calm words", r => { r.lines[8].text = "They can explain what fits your health, your other medicines, and the plans you have for living well, and they can help you weigh the choices, the costs, the timing and the support around you."; }, /^advice-time s8: the advice scene is the advice shot \(4\.55 to 6\.5 s\) alone, or that shot and then a calm shot .* it lasts [\d.]+ s at the fast pace and 1[3-9]\.\d\d s at the slow one.*\(it has 3\d\)/],
    // its limits are the scene before's, so it can't share that shot, and 4 words may be spoken in under a shot's 1.2 s (2026-12-27)
    ["a 4-word scene that keeps the limits of the scene before", r => { r.scenes[2].limits = [...r.scenes[3].limits]; r.lines[3].text = "It reaches brain cells."; r.lines[3].pictures.pop(); r.lines[4].pictures[0] = { world: "landmark", subject: "" }; r.lines[2].pictures[1] = { world: "lab", subject: "" }; }, /^shot-time s4: this scene needs a shot of its own of at least 1\.2 s\. Its 4 words are guessed at [\d.]+ s, and the voice may say them faster\. Make it at least 5 words, or join it to the scene beside it \(a scene with limits can't share the shot before it\)/],
    ["a scene with new limits of 4 words", r => { r.lines[3].text = "It reaches brain cells."; r.lines[3].pictures.pop(); r.lines[4].pictures[0] = { world: "landmark", subject: "" }; r.lines[2].pictures[1] = { world: "lab", subject: "" }; }, /^new-limits-time s4: a scene that brings new limits needs a first shot of at least 2 s, and this scene lasts [\d.]+ s \(4 words\), with 0\.25 s to spare before the voice/],
    ["a warning of 6 words", r => { Object.assign(r.scenes[6], { care: "warning", cause: "Eating too fast" }); r.lines[6].text = "Eating too fast can upset you."; r.key_warning = "Eating too fast can upset you."; }, /^warning-time s7: a warning scene is one shot for the whole scene, and that shot lasts 3\.2 to 7\.6 s, with 0\.25 s to spare before the voice, at every pace the voice may take\. This scene lasts [\d.]+ s at the fast pace and [\d.]+ s at the slow one\. This scene fits with \d+ to \d+ words of the usual length \(it has 6\)/],
    // 2026-12-16, a local run: a 24-word warning passed the builder (its shot may last 16 s), and the kit refused every plan after a slow voice for "no new content"
    ["a warning whose sentence is too long for the screen", r => { const t = "Swallowing everything extremely quickly sometimes produces considerable uncomfortable bloating, persistent stomach cramping, unpleasant nausea and troublesome heartburn."; Object.assign(r.scenes[6], { care: "warning", cause: "Swallowing everything extremely quickly" }); r.lines[6].text = t; r.key_warning = t; },
      /^s7: the warning's sentence has 1\d\d characters, and the screen shows it whole, at most 110\. Say it shorter/],
    ["a warning of 22 long words", r => { const t = "Swallowing everything extremely quickly sometimes produces considerable uncomfortable bloating.", more = "Persistent stomach cramping, unpleasant nausea, troublesome heartburn and surprisingly stubborn indigestion occasionally follow afterwards."; Object.assign(r.scenes[6], { care: "warning", cause: "Swallowing everything extremely quickly" }); r.lines[6].text = t; r.lines.splice(7, 0, { ...r.lines[6], text: more }); r.key_warning = t; },
      /^warning-time s7: a warning scene is one shot for the whole scene, and that shot lasts 3\.2 to 7\.6 s, .* This scene lasts [\d.]+ s at the fast pace and (7\.[7-9]|[89]\.|1\d\.)[\d.]* s at the slow one\. This scene fits with \d+ to \d+ words of the usual length \(it has 2\d\): with fewer it is too short at a fast read, and with more it is too long at a slow read/],
    ["a reward of 22 words", r => { r.lines[9].text = "Hunger is a long and patient conversation between your gut and your brain, and it goes on through each and every day."; }, /^reward-time s9: the last line is one shot of 1\.2 to 5\.5 s, and it lasts [\d.]+ s \(22 words\)\. Shorten it to at most 8 short words/],
    ["an answer that ends too late at the slow pace", r => { r.answer_scene = "s3"; }, /^answer-time s3: at the voice's slow pace the answer ends at about [\d.]+ s, and it must end by 7 s/],
  ];
  for (const [name, change, why] of timed) await test(`builder refuses before the voice, with the rule and its numbers: ${name}`, () => {
    const found = build.builderProblems(changed(change), raw, L);
    assert.ok(found.some(x => why.test(x)), `expected ${why}, got: ${found.join(" | ").slice(0, 600)}`);
  });
  await test("builder: a short scene that shares its shot with the scene after it isn't refused, before the voice or after it", () => {
    // 2026-12-27 review: the check read the scene's own time only, and refused a paid piece that had plans
    const d = changed(r => { r.lines[4].text = "That signal fades."; r.lines[4].pictures.splice(1); r.lines[5].text = "Slower meals give that signal more time."; r.scenes[4].limits = []; r.scenes[5].limits = []; r.rehook_scene = "s7"; });
    const own = (x: string[]) => x.filter(y => /^shot-time s5: this scene needs/.test(y));
    assert.deepEqual(own(build.builderProblems(d, raw, L)), []);
    // and after the voice the check never speaks: only the cuts decide
    const short = changed(r => { r.scenes[2].limits = [...r.scenes[3].limits]; r.lines[3].text = "It reaches brain cells."; r.lines[3].pictures.pop(); });
    for (const pace of [0.7, 0.85, 1, 1.2]) for (const x of [d, short]) assert.ok(!build.buildShots(x, build.estimateTiming(x.scenes, pace, 60), raw, L).problems.some(y => /this scene needs a shot of its own/.test(y)));
  });
  await test("builder: the advice shot shows the fixed advice line, never the calm sentence beside it", () => {
    // 2026-12-15 review (M2): the shot took the scene's first sentence, so a calm sentence written first went on screen in its place
    const usual = build.buildShots(good(), build.estimateTiming(good().scenes, 1, 60), raw, L, { most: 12 });
    assert.ok(usual.plans.length > 0);
    for (const plan of usual.plans) assert.deepEqual(plan.shots.shots.filter(x => x.part === "advice").map(x => x.props.text), [ADVICE]);
    // an old-format draft (one short calm sentence) with the calm sentence first: built the old way, one advice shot
    const r = builderShort(); r.lines[8].text = "They can help you choose what really fits your own health."; [r.lines[7].text, r.lines[8].text] = [r.lines[8].text, r.lines[7].text];
    const swapped = draftFromLines(r), built = build.buildShots(swapped, build.estimateTiming(swapped.scenes, 1, 60), raw, L, { most: 12 });
    assert.ok(built.plans.length > 0, built.problems.join(" | "));
    for (const plan of built.plans) assert.deepEqual(plan.shots.shots.filter(x => x.part === "advice").map(x => x.props.text), [ADVICE]);
  });
  await test("builder: an advice scene in the writer's window has a legal plan at every advice pace from 0.75 to 1.40, cut in two once it is too long for one shot", () => {
    // 2026-12-16: the advice scene is the advice shot and then a calm look shot of its last words, cut at a word start
    const calmText: Record<number, string> = {
      16: "They can explain what fits your health, your other medicines, and the plans you have now.",
      17: "They can explain what fits your health, your other medicines, and the plans you have for life.",
      18: "They can explain what fits your health, your other medicines, and the plans you have for living well.",
      19: "They can explain what fits your health, your other medicines, and the plans you have for living well today.",
      20: "They can explain what fits your health, your other medicines, and the plans you have for living well at home.",
    };
    const lo = ADVICE_SECONDS[0] + build.ADVICE_MARGIN, hi = ADVICE_SECONDS[1];
    let cuts = 0, ones = 0;
    for (const n of [16, 17, 18, 19, 20]) {
      const d = changed(r => { r.lines[8].text = calmText[n]; });
      assert.equal(words(d.lines![8].text).length, n);
      assert.deepEqual(build.builderProblems(d, raw, L), [], `${n} calm words pass before the voice`);
      const a = d.scenes.findIndex(x => x.care === "advice");
      for (let k = 0; k <= 13; k++) {
        const pace = +(0.75 + 0.05 * k).toFixed(2), t = build.estimateTiming(d.scenes, d.scenes.map((_, i) => (i === a ? pace : 1)), 60);
        const built = build.buildShots(d, t, raw, L, { most: 2 });
        assert.ok(built.plans.length, `${n} words at advice pace ${pace}: ${built.problems.join(" | ")}`);
        const plan = built.plans[0].shots, times = shotTimes(plan, t), mine = plan.shots.map((x, i) => ({ x, i })).filter(o => o.x.scene === "s8");
        const len = (i: number) => times[i].end - times[i].start, scene = t.scenes[a + 1].words[0].start - t.scenes[a].words[0].start;
        assert.equal(mine[0].x.part, "advice");
        assert.ok(len(mine[0].i) >= ADVICE_SECONDS[0] - 1e-6 && len(mine[0].i) <= hi + 1e-6, `${n} words at ${pace}: the advice shot lasts ${len(mine[0].i).toFixed(2)} s`);
        if (scene > hi) {
          // too long for one shot: cut at a word start into a calm look shot with no text of its own
          assert.equal(mine.length, 2, `${n} words at ${pace}: ${mine.map(o => o.x.part).join(", ")}`);
          const look = mine[1];
          assert.equal(look.x.part, "look");
          assert.ok(!("text" in look.x.props) && !("cause" in look.x.props), "the calm shot shows no new text");
          assert.ok(!["consult", "space"].includes(String(look.x.props.world)), "never the advice shot's own places");
          assert.ok(t.scenes[a].words.some(w => Math.abs(w.start - times[look.i].start) < 1 / 60 + 1e-6) || Math.abs(times[look.i].start - t.scenes[a].words[look.x.at].start) < 1e-6, "cut at a word start");
          assert.ok(len(mine[0].i) >= lo - 1e-6 && len(look.i) >= build.ADVICE_REST[0] - 1e-6 && len(look.i) <= build.ADVICE_REST[1] + 1e-6, `${n} words at ${pace}: ${len(mine[0].i).toFixed(2)} + ${len(look.i).toFixed(2)} s`);
          assert.deepEqual(plan.shots.filter(x => x.part === "advice").map(x => x.props.text), [ADVICE], "the advice line on screen, never a calm sentence");
          cuts++;
        } else ones++;
        assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(plan)).problems, [], `${n} words at ${pace}: the kit's plan checks`);
      }
    }
    assert.ok(cuts >= 30 && ones >= 3, `${cuts} cut, ${ones} one shot`);
  });
  await test("builder: after a warning or urgent scene the advice shot is cut at the last legal word, as long as its rules allow", () => {
    // 2026-12-16, a stand-in voice: after a warning the kit found the advice line bright for 3.15 s of 3.5 on the first legal cut
    const ws = Array.from({ length: 30 }, (_, i) => ({ start: i * 0.3 })), adv = [4.55, 6.5] as const, rest = [1.45, 6] as const;
    assert.equal(build.adviceCut(ws, 9, 4, adv, rest), 16, "the first word 4.55 s in");
    assert.equal(build.adviceCut(ws, 9, 4, adv, rest, true), 21, "the last word that leaves 1.45 s");
    const d = changed(r => { Object.assign(r.scenes[6], { care: "warning", cause: "Eating too fast" }); r.lines[6].text = "Eating too fast can upset your stomach and leave you feeling quite sick for several hours afterwards."; r.key_warning = r.lines[6].text; });
    const t = build.estimateTiming(d.scenes, 1, 60), a = d.scenes.findIndex(x => x.care === "advice"), cutOf = (x: Draft) => build.adviceSplit(x, t, raw, [ADVICE_SECONDS[0] + build.ADVICE_MARGIN, ADVICE_SECONDS[1]]).get(a)!.at;
    assert.ok(cutOf(d) > cutOf(good()), `${cutOf(d)} after a warning, ${cutOf(good())} after a calm scene`);
  });
  await test("script: advice to change a medicine or its dose is refused in any scene, and reported facts and a prescriber's part are not", () => {
    // 2026-12-16 review: a reviewer's 72 such sentences, 62 passed the first version. The fixture (scripts/flat-act-fixtures.ts)
    // is the measure: at least 95% of BAD refused, every escape listed, and every GOOD sentence passes
    let refused = 0, all = 0;
    const escapes: string[] = [];
    for (const [group, list] of Object.entries(ACT.BAD)) for (const x of list) { all++; if (actSentences(x).length) refused++; else escapes.push(x); }
    assert.ok(all >= 100 && refused / all >= 0.95, `${refused} of ${all}`);
    assert.deepEqual(escapes, Object.keys(ACT.ESCAPES), "every escape is listed with why");
    assert.ok(ACT.GOOD.length >= 40);
    assert.deepEqual(ACT.GOOD.filter(x => actSentences(x).length), [], "no needed sentence is refused");
    // through scriptProblems, in the advice scene, a calm scene, a limit text and the title, with the writer's message
    const x = "You can lower the dose on your own.";
    for (const i of [8, 4]) {
      const d = changed(r => { r.lines[i].text = x; }, false), said = scriptProblems(d, "short", [], L).filter(m => /tells the viewer to change a medicine/.test(m));
      assert.deepEqual(said, [`${d.scenes[i === 8 ? 7 : 4].id} tells the viewer to change a medicine or its dose ("${x}"). Never say what the viewer should do with a medicine or a dose, not even that it is fine or safe: say what a trial found, or what a prescriber can do for them`]);
    }
    for (const g of ACT.GOOD.slice(0, 12)) assert.deepEqual(scriptProblems(changed(r => { r.lines[4].text = g; }, false), "short", [], L).filter(m => /tells the viewer/.test(m)), [], g);
    assert.ok(scriptProblems(changed(r => { r.scenes[3].limits = ["Skip a dose if you feel sick"]; }, false), "short", [], L).some(m => /^s4 tells the viewer/.test(m)));
    assert.ok(scriptProblems(changed(r => { r.title = "Never Skip Your Shot"; }, false), "short", [], L).some(m => /^the title tells the viewer/.test(m)));
  });
  await test("builder: after the voice a cut advice scene keeps its one-shot plan as a later alternative when it fits one shot", () => {
    // 2026-12-16 review: an old-format draft with its calm picture outside consult, voiced so the scene fits both shapes
    const d = changed(r => { r.lines[8].text = "They can help you choose what really fits your own health."; r.lines[8].pictures = [{ world: "desk", subject: "notebook" }, { world: "calendar-pages", subject: "" }]; });
    const a = d.scenes.findIndex(x => x.care === "advice"), lenAt = (pace: number) => { const t = build.estimateTiming(d.scenes, d.scenes.map((_, i) => (i === a ? pace : 1)), 60); return { t, len: t.scenes[a + 1].words[0].start - t.scenes[a].words[0].start }; };
    const pace = [...Array(60).keys()].map(k => 0.9 + k * 0.01).find(x => { const { t, len } = lenAt(x); return len >= 6.05 && len <= 6.45 && build.adviceSplit(d, t, raw, [ADVICE_SECONDS[0] + build.ADVICE_MARGIN, ADVICE_SECONDS[1]]).has(a); });
    assert.ok(pace, "a pace where the scene can be cut and also fits one advice shot");
    const { t } = lenAt(pace!), shape = (x: Shots) => x.shots.filter(y => y.scene === d.scenes[a].id).map(y => y.part).join("+");
    const after = build.buildShots(d, t, raw, L, { most: 3 });
    assert.ok(after.plans.length >= 2, after.problems.join(" | "));
    const shapes = after.plans.map(x => shape(x.shots)).join(", ");
    assert.match(shapes, /^(advice\+look, )+advice(, advice)*$/, "the cut plans first, then the one-shot plans");
    for (const x of after.plans) assert.equal(x.notes.includes("the advice scene as one shot, a later alternative"), shape(x.shots) === "advice");
    assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(after.plans.at(-1)!.shots)).problems, [], "the kit's plan checks accept it");
    // before the voice the cut is the scene's one shape
    assert.ok(build.buildShots(d, t, raw, L, { most: 3, before: true }).plans.every(x => shape(x.shots) === "advice+look"));
  });
  await test("builder: the check before the voice (kitBefore's plans) never tries the advice scene's one-shot alternative", async () => {
    // 2026-12-16 review: builderPlans had no "before" option, so the kit check before the voice could pass on a one-shot plan
    // the voice might not leave room for. The same old-format draft as above, at the reads the check uses
    const draftWith = (text: string) => changed(r => { r.lines[8].text = text; r.lines[8].pictures = [{ world: "desk", subject: "notebook" }, { world: "calendar-pages", subject: "" }]; });
    const later = "the advice scene as one shot, a later alternative";
    const run = async (d: Draft, plansOf: (t: Timing) => build.BuildResult) => {
      const offered: string[][] = []; let tried = 0;
      // the kit passes every plan (this draft's advice scene is too short at the fast read, so the check stops there); a read
      // where the scene can't be cut has one advice shot, which is fine
      await beforeVoiceProblems(d, 60, t => { const b = plansOf(t); offered.push(...b.plans.map(x => x.notes)); return b; }, async () => { tried++; return ""; });
      return { alternatives: offered.filter(n => n.includes(later)).length, offered: offered.length, tried };
    };
    // an advice line whose length, at a read the check uses, both cuts and fits one shot: without "before" that read offers the alternative
    const base = "They can help you choose what really fits your own health";
    let d: Draft | undefined;
    for (const more of ["", " today", " right now", " and your plans", " and your own plans", " over the coming months", " and the life you want to live"]) {
      const x = draftWith(`${base}${more}.`);
      if ((await run(x, t => build.builderPlans(x, t, raw, L))).alternatives > 0) { d = x; break; }
    }
    assert.ok(d, "an advice line whose read offers the one-shot alternative without \"before\"");
    const now = await run(d!, plansBeforeVoice(d!, raw, L));
    assert.ok(now.offered > 0 && now.tried > 0);
    assert.equal(now.alternatives, 0, "no one-shot alternative is offered before the voice");
  });
  await test("builder: the fastest read before the voice has the shortest real pause before a warning or urgent scene", () => {
    // 2026-12-16: a stand-in voice with the pause before a warning at 0.85 of the estimate was refused "cause-first" after the
    // voice; the real narrations' shortest pause before one is 0.36 s
    const d = changed(r => { Object.assign(r.scenes[6], { care: "warning", cause: "Eating too fast" }); r.lines[6].text = "Eating too fast can upset your stomach and leave you feeling quite sick for several hours afterwards."; r.key_warning = r.lines[6].text; });
    const w = d.scenes.findIndex(x => x.care === "warning"), gap = (t: Timing, i: number) => t.scenes[i].words[0].start - t.scenes[i - 1].words.at(-1)!.end;
    assert.equal(build.WARNING_PAUSE_LEAST, 0.36);
    const band = build.paceBand(d, 60), plain = build.estimateTiming(d.scenes, build.readPaces(d, "fast", 60), 60), fast = build.readTiming(d, "fast", 60);
    assert.ok(gap(plain, w) > 0.36 + 0.02, `the estimate's own pause is ${gap(plain, w).toFixed(3)} s`);
    assert.ok(Math.abs(gap(fast, w) - 0.36) < 0.002, `${gap(fast, w)}`);
    for (let i = 1; i < d.scenes.length; i++) if (i !== w) assert.ok(Math.abs(gap(fast, i) - gap(plain, i)) < 0.002, `scene ${i}'s pause is unchanged`);
    assert.ok(Math.abs((plain.duration - fast.duration) - (gap(plain, w) - 0.36)) < 1 / 60 + 1e-6, "everything after it comes earlier");
    // the usual and slow reads keep the estimate's pause, and so does the build after the voice
    assert.deepEqual(build.readTiming(d, "slow", 60), build.estimateTiming(d.scenes, build.readPaces(d, "slow", 60), 60));
    assert.ok(band.fast < 1);
  });
  await test("builder: an old-format advice scene (one short calm sentence) that fits one shot still builds the old way", () => {
    // drafts written before 2026-12-16, with one calm sentence of 10 or 11 words in consult, build as one advice shot
    const d = changed(r => { r.lines[8].text = "They can help you choose what really fits your own health."; r.lines[8].pictures = [{ world: "consult", subject: "" }]; });
    const t = build.estimateTiming(d.scenes, 1, 60), built = build.buildShots(d, t, raw, L, { most: 4 });
    assert.ok(built.plans.length, built.problems.join(" | "));
    for (const plan of built.plans) assert.deepEqual(plan.shots.shots.filter(x => x.scene === "s8").map(x => x.part), ["advice"]);
    assert.deepEqual(build.adviceSplit(d, t, raw, [ADVICE_SECONDS[0] + build.ADVICE_MARGIN, ADVICE_SECONDS[1]]).size, 0, "no cut: too short, and its calm picture is in consult");
  });
  await test("builder: the advice scene's calm words never show in consult or space, and never give a dose", () => {
    const inConsult = changed(r => { r.lines[8].pictures = [{ world: "consult", subject: "" }, { world: "calendar-pages", subject: "" }]; }, false);
    assert.ok(build.lineProblems(inConsult, raw).some(x => /^line 9: the advice scene's calm words get a picture of their own after the advice shot, so it can't be in consult or space, the advice shot's own places\. Choose another world$/.test(x)), build.lineProblems(inConsult, raw).join(" | "));
    const dose = changed(r => { r.lines[8].text = "They can explain whether 5 mg fits your health, your other medicines, and the plans you have."; }, false);
    assert.ok(scriptProblems(dose, "short", [], L).some(x => /a dose/.test(x)), scriptProblems(dose, "short", [], L).join(" | "));
    const change = changed(r => { r.lines[8].text = "They can explain when to stop taking your medicine, and what fits your health and your plans."; }, false);
    assert.ok(scriptProblems(change, "short", [], L).some(x => /advice to change a medicine/.test(x)));
  });
  await test("builder: after the voice, a script the real word times can't hold is refused with the same rule", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), a = 7;
    // the voice read the advice scene far faster than usual: its shot would last under 4.3 s, and the last line can't stay on it for long enough either
    const squeeze = (x: number) => (x <= t.scenes[a].start ? x : t.scenes[a].start + (x - t.scenes[a].start) * 0.3);
    const fast: Timing = { ...t, duration: Math.ceil(squeeze(t.duration) * 60) / 60, scenes: t.scenes.map(s => ({ ...s, start: squeeze(s.start), end: squeeze(s.end), words: s.words.map(w => ({ w: w.w, start: squeeze(w.start), end: squeeze(w.end) })) })) };
    const r = build.buildShots(d, fast, raw, L);
    assert.equal(r.plans.length, 0);
    assert.match(r.problems.join(" | "), /^advice-time s8: the advice shot must last 4\.55 to 6\.5 s\. Here it lasts [\d.]+ s to the next scene.*Give the advice scene the advice line plus about 18 to 20 calm words/);
  });

  // ---- the built plan ----
  await test("builder: one shot per sentence, the hook set first, safety shots whole, and the kit's plan checks pass at every pace", () => {
    for (const scale of build.READS) {
      const d = good(), t = build.readTiming(d, scale, 60), r = build.buildShots(d, t, raw, L);
      assert.ok(r.plans.length >= 1, r.problems.join("; "));
      for (const { shots: s } of r.plans) {
        assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(s)).problems, [], `pace ${scale}`);
        assert.deepEqual(shotProblems(s, d, t, catalogue, "9:16"), []);
        // every sentence of a scene whose care is none starts a shot
        for (const line of build.sentenceSpans(d)) if (d.scenes[line.si].care === "none") assert.ok(s.shots.some(x => x.scene === line.scene && x.at === line.at), `line at ${line.scene} word ${line.at}`);
        assert.equal(s.shots[0].part, "open");
        const advice = s.shots.filter(x => x.part === "advice");
        assert.deepEqual([advice.length, advice[0].scene, advice[0].at, advice[0].props.text], [1, "s8", 0, ADVICE]);
        assert.equal(s.shots.at(-1)!.scene, "s9", "the reward has its own shot");
        assert.deepEqual([s.shots.at(-1)!.props.world, s.shots.at(-1)!.props.subject], ["organ-space", "brain"]);
        const moves = s.shots.map(x => x.props.camera as string);
        assert.ok(moves.every((m, i) => typeof m === "string" && m !== moves[i - 1] && m !== "static-locked"), "a camera move on every shot, never the same twice in a row");
        assert.ok(["fast-push", "dolly-in", "whip-pan", "crane", "orbit"].includes(moves[0]), "the money shot gets a fast move");
        const re = s.shots.findIndex(x => x.scene === "s5" && x.at === 0);
        assert.ok(re > 0 && s.shots[re].part !== s.shots[re - 1].part && s.shots[re].props.world !== s.shots[re - 1].props.world, "the re-hook changes part and world");
        assert.equal(s.rehook, "s5");
      }
      const fore = r.plans[0].shots.shots.filter(x => x.props.foreshadow === true);
      // scene 1 has no limits, and later lines with the same limits can be foreshadowed: the hook set is the money shot plus 1 or 2 quick shots
      assert.ok(fore.length <= 2 && fore.every(x => x.scene === "s1" && x.part === "look") && (scale !== "usual" || fore.length >= 1), `the hook set at pace ${scale}: ${fore.length} foreshadow shots`);
      for (const f of fore) assert.ok(r.plans[0].shots.shots.some(x => x.scene !== "s1" && x.part === "look" && x.props.world === f.props.world && x.props.subject === f.props.subject), "a foreshadow's picture comes back");
    }
  });
  await test("builder: the same script and timing always build the same plans", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60);
    assert.equal(JSON.stringify(build.buildShots(d, t, raw, L)), JSON.stringify(build.buildShots(clone(d), clone(t), raw, L)));
  });
  // what the render's pixel check refused on 2026-12-15, and the validator can't see: no jump inside one place
  const noJumps = (shots: Shots, where: string) => {
    for (const [i, x] of shots.shots.entries()) {
      const y = shots.shots[i - 1], z = shots.shots[i + 1], calm = (q?: typeof x) => !!q && (q.part === "look" || q.part === "open") && !q.props.foreshadow;
      if (y && calm(x) && calm(y) && x.props.world === y.props.world) assert.ok(x.props.subject || y.props.subject, `${where}: shots ${y.id} and ${x.id} both show "${x.props.world}" with no subject`);
      if (x.props.camera === build.SWAY) assert.ok(x.props.world !== y?.props.world && x.props.world !== z?.props.world, `${where}: shot ${x.id} sways beside a shot in its own place, "${x.props.world}"`);
    }
  };
  await test("builder: a sentence whose one picture has no subject is never cut in two, at any pace", () => {
    // line 2 has 11 words and a comma: at every pace the builder would split it on its clause, into two shots of one place
    const d = changed(r => { r.lines[1].pictures = [{ world: "path", subject: "" }]; });
    for (const { name: scale, t } of sweep(d)) {
      const built = build.builderPlans(d, t, raw, L);
      assert.ok(built.plans.length, `pace ${scale}: ${built.problems.join("; ").slice(0, 300)}`);
      for (const { shots } of built.plans) { noJumps(shots, `pace ${scale}`); assert.equal(shots.shots.filter(x => x.scene === "s2").length, 1, `pace ${scale}: line 2 is one shot`); }
    }
  });
  await test("builder: two sentences in a row in one place with no subject are refused as same-place, with the line to change", () => {
    const d = changed(r => { r.lines[1].pictures = [{ world: "path", subject: "" }]; r.lines[2].pictures = [{ world: "path", subject: "" }, { world: "landmark", subject: "" }]; });
    for (const { name: scale, t } of sweep(d)) {
      const built = build.builderPlans(d, t, raw, L);
      assert.equal(built.plans.length, 0, `pace ${scale}: a plan was built`);
      assert.match(built.problems.join(" | "), /^same-place s3: two shots in a row show "path" with no subject \(line 3\)/);
    }
  });
  await test("builder: a shot beside another in its own place never takes the hand-held move, whose sway starts and stops in one frame", () => {
    // line 2's second picture lends its world to line 3's first: two shots in a row in the kitchen, each with its own
    // subject. Without the rule the builder gives line 3's shot the hand-held move at every pace (2026-12-16)
    const d = changed(r => { r.lines[1].pictures[1] = { world: "kitchen", subject: "jug" }; });
    let pairs = 0;
    for (const { name: scale, t } of sweep(d)) {
      const built = build.builderPlans(d, t, raw, L);
      assert.ok(built.plans.length, `pace ${scale}: ${built.problems.join("; ").slice(0, 300)}`);
      for (const { shots } of built.plans) { noJumps(shots, `pace ${scale}`); pairs += shots.shots.filter((x, i) => i > 0 && x.props.world === shots.shots[i - 1].props.world).length; }
    }
    assert.ok(pairs >= 3, `only ${pairs} shots follow one in their own place`);
  });
  await test("builder: a warning keeps its whole cause, an urgent scene its whole sign and action, and neither is ever split or dropped", () => {
    const d = changed(r => {
      r.scenes.splice(7, 0, { id: "s8", beat: "fix", care: "warning", limits: [], cause: "Eating very fast after a long fast", corrects: "", action: "" }, { id: "s9", beat: "fix", care: "urgent", limits: [], cause: "Severe stomach pain that keeps getting worse", corrects: "", action: "call your local emergency number right away" });
      r.scenes[9].id = "s10"; r.scenes[10].id = "s11";
      for (const l of r.lines) if (l.scene === "s9") l.scene = "s11"; else if (l.scene === "s8") l.scene = "s10";
      r.lines.splice(7, 0, { n: 0, scene: "s8", text: "Eating very fast after a long fast can leave you feeling sick and bloated.", pictures: [{ world: "consult", subject: "" }] }, { n: 0, scene: "s9", text: "Severe stomach pain that keeps getting worse means call your local emergency number right away.", pictures: [{ world: "consult", subject: "" }] });
      r.key_warning = "Eating very fast after a long fast can leave you feeling sick and bloated.";
    });
    assert.deepEqual(build.lineProblems(d, raw), []);
    const t = build.estimateTiming(d.scenes, 1, 60), r = build.buildShots(d, t, raw, L);
    assert.ok(r.plans.length, r.problems.join("; "));
    const s = r.plans[0].shots, warn = s.shots.filter(x => x.scene === "s8"), urgent = s.shots.filter(x => x.scene === "s9");
    assert.deepEqual(warn.map(x => [x.part, x.at, x.props.cause, x.props.effect]), [["warning", 0, "Eating very fast after a long fast can leave you feeling sick and bloated", undefined]]);
    assert.deepEqual(urgent.map(x => [x.part, x.at, x.props.world, x.props.sign, x.props.action]), [["urgent-help", 0, "help", "Severe stomach pain that keeps getting worse", "call your local emergency number right away"]]);
    assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(s)).problems, []);
  });
  await test("builder: an urgent scene with a long stretch after its action is refused before the voice, and one with its action last is not, however long", () => {
    // 2026-12-16, the kit's real validator: action early, 8.25 s after it: "no new content"; action last, 10.77 s: accepted
    const urgent = (text: string, sign: string) => changed(r => {
      Object.assign(r.scenes[6], { care: "urgent", cause: sign, action: "call your local emergency number right away" });
      r.lines[6] = { n: 7, scene: "s7", text, pictures: [{ world: "help", subject: "" }] };
      r.key_warning = text;
    });
    const early = urgent("Severe stomach pain that keeps getting worse means call your local emergency number right away, even late at night when the pain seems to ease for a while, and even when you feel a little better after resting at home.", "Severe stomach pain that keeps getting worse");
    const last = urgent("Severe stomach pain that keeps getting worse after a meal, with vomiting that will not stop and a fever that keeps rising through the evening, means call your local emergency number right away.", "Severe stomach pain that keeps getting worse after a meal, with vomiting that will not stop and a fever that keeps rising through the evening");
    for (const d of [early, last]) assert.deepEqual(build.lineProblems(d, raw), []);
    const slow = build.readTiming(early, "slow"), i = 6, k = build.actionWord(early.scenes[i].text, early.scenes[i].action!);
    assert.equal(k, 8);
    const after = slow.scenes[i + 1].words[0].start - slow.scenes[i].words[k].start;
    assert.ok(after > build.URGENT_AFTER_ACTION, `${after} s after the action at the slow read`);
    const said = build.builderProblems(early, raw, L).find(x => x.startsWith("urgent-help-time s7"));
    assert.match(String(said), new RegExp(`^urgent-help-time s7: in an urgent scene the picture shows nothing new after the action \\("call your local emergency number right away"\\) starts, and the kit wants something new at least every 6\\.6 s\\. At the slow pace ${after.toFixed(2).replace(".", "\\.")} s pass from the action's first word to the next scene, and at most 6\\.6 s may\\. Say the action last in the scene, or say less after it \\(about \\d+ words? fewer\\)$`));
    const tl = build.readTiming(last, "slow");
    assert.ok(tl.scenes[i + 1].words[0].start - tl.scenes[i].words[0].start > build.WARNING_MOST, "longer than a warning may be");
    assert.ok(!build.builderProblems(last, raw, L).some(x => x.startsWith("urgent-help-time")), "and still accepted: the action is last");
    assert.equal(build.URGENT_AFTER_ACTION, 6.6);
    assert.equal(build.actionWord("Chest pain, then call for help now.", "call for help now"), 3);
    assert.equal(build.actionWord("Chest pain.", "call for help"), -1);
    // the writer hears it up front
    assert.ok(readFileSync(join(ROOT, "agents/flat-writer.md"), "utf8").includes("Say the action last, or close to it: nothing new shows on screen after it."));
  });

  // ---- property: every script inside the writer's bounds builds a legal plan, whatever the voice's pace ----
  await test("builder property: random scripts inside the bounds always build a plan the kit's plan checks accept", () => {
    const r = rng(20261215);
    let inside = 0, tried = 0, steady = 0, wobbly = 0, wobblyOk = 0;
    const refusals = new Map<string, number>();
    while (inside < 60 && tried < 4000) {
      tried++;
      const d = randomScript(r), before = build.builderProblems(d, raw, L);
      if (before.length) { for (const x of before) { const k = x.split(/[ :]/)[0]; refusals.set(k, (refusals.get(k) ?? 0) + 1); } continue; }
      inside++;
      for (let k = 0; k < 6; k++) {
        // any steady pace between the fastest and slowest the bounds cover, and the two reads with the advice scene at its own stray (SCENE_STRAY)
        const band = build.paceBand(d, 60), scale = k < 3 ? [band.fast, band.usual, band.slow][k] : band.fast + r() * (band.slow - band.fast), t = k >= 4 ? build.readTiming(d, k === 4 ? "fast" : "slow", 60) : voiced(d, r, scale, 0), built = build.buildShots(d, t, raw, L, { most: 2 });
        assert.ok(built.plans.length, `script ${tried} (k ${k}) at pace ${scale.toFixed(3)}, band ${band.fast} to ${band.slow}: ${built.problems.join("; ")}`);
        assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(built.plans[0].shots)).problems, [], `script ${tried} at pace ${scale.toFixed(3)}`);
        assert.deepEqual(shotProblems(built.plans[0].shots, d, t, catalogue, "9:16"), []);
        assert.deepEqual(builtPlanProblems(built.plans[0].shots, d, t, catalogue, L).problems, [], `script ${tried} at pace ${scale.toFixed(3)}: the edit rules the producer refuses a built plan on`);
        steady++;
      }
      for (let k = 0; k < 3; k++) {
        // and with every word and pause up to 6% faster or slower than its neighbours, on top of a pace inside the bounds
        const band = build.paceBand(d, 60), t = voiced(d, r, band.fast + (band.slow - band.fast) * r(), 0.06), built = build.buildShots(d, t, raw, L, { most: 2 });
        wobbly++;
        if (built.plans.length) { assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(built.plans[0].shots)).problems, [], `script ${tried}, uneven pace`); wobblyOk++; }
        else assert.match(built.problems[0], /^[a-z-]+(-time)? ?s?\d*:|^[a-z-]+ s\d+:|^peak:|^worlds|^rehook|^parts|^camera|^foreshadow|^length|^organ-cells|^subjects|^shot-time/, "a refusal always names its rule");
      }
    }
    assert.ok(inside >= 60, `only ${inside} of ${tried} random scripts were inside the bounds (refusals: ${[...refusals].map(([k, v]) => `${k} ${v}`).join(", ")})`);
    // An uneven pace can leave the bounds the writer was held to, so a build may be refused there, always with its rule
    // (asserted above). The rate this test tolerates is 5% of the uneven-pace builds; on 2026-12-15 it was 0 of 180.
    const UNEVEN_REFUSED_MOST = 0.05;
    assert.ok(wobbly - wobblyOk <= UNEVEN_REFUSED_MOST * wobbly, `with an uneven pace ${wobbly - wobblyOk} of ${wobbly} builds were refused, and at most ${UNEVEN_REFUSED_MOST * 100}% may be`);
    console.log(`  builder property: ${inside} random scripts inside the bounds (of ${tried} drawn); ${steady} of ${steady} steady-pace builds legal; ${wobblyOk} of ${wobbly} uneven-pace builds legal`);
  });

  await test("builder: a built plan is refused on the edit rules (camera, pictures for a final check, foreshadow, worlds, re-hook), and only the pace stays a note", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), plan = () => clone(build.buildShots(d, t, raw, L).plans[0].shots);
    assert.deepEqual(builtPlanProblems(plan(), d, t, catalogue, L).problems, []);
    const repeat = plan(); repeat.shots[3].props.camera = repeat.shots[2].props.camera;
    assert.match(builtPlanProblems(repeat, d, t, catalogue, L).problems.join("\n"), /repeats the camera move of the shot before/);
    const slowMove = plan(); slowMove.shots[2].props.camera = "slow-push-in";
    assert.match(builtPlanProblems(slowMove, d, t, catalogue, L).problems.join("\n"), /"camera" must be one of the catalogue's camera moves|slow push-ins and slow zooms aren't allowed/);
    const none = plan(); delete none.shots[4].props.camera;
    assert.match(builtPlanProblems(none, d, t, catalogue, L).problems.join("\n"), /"camera" must be one of the catalogue's camera moves/);
    // a plan that changes shot too often for one final check to look at every change
    const many = plan(), words = t.scenes.flatMap(c => c.words.map((_w: unknown, at: number) => ({ scene: c.id, at })));
    many.shots = words.map((w: { scene: string; at: number }, i: number) => ({ ...clone(many.shots[0]), id: `x${i}`, scene: w.scene, at: w.at, props: { world: "lab", camera: i % 2 ? "truck" : "crane" } }));
    assert.match(builtPlanProblems(many, d, t, catalogue, L).problems.join("\n"), /a final check would need \d+ pictures in one call/);
    // the pace alone never refuses a built plan: it is written down
    let paced = 0;
    for (let i = 1; i < plan().shots.length; i++) {
      const fewer = plan(); fewer.shots.splice(i, 1);
      const r = builtPlanProblems(fewer, d, t, catalogue, L);
      if (r.edit.pace.length) paced++;
      assert.ok(r.edit.pace.every(x => !r.problems.includes(x)), "a pace problem is a note, never a refusal");
    }
    assert.ok(paced > 0, "taking a shot away breaks the pace somewhere");
    for (const move of raw.cameras as string[]) assert.ok(!/slow|ken[-_ ]?burns|creep/i.test(move) || !build.buildShots(d, t, raw, L).plans.some(x => x.shots.shots.some(y => y.props.camera === move)), `${move} is never chosen`);
  });

  // ---- the two colour checks of the finished video (film-palette and film-colours), answered before any frame is drawn ----
  await test("builder: a place the palette check refuses is never offered to the writer nor built, and naming it gets the reason", () => {
    // the measured list may be empty (since 2026-12-26 it is: the one place it held was only refused on a backdrop Shorts no longer use); the loops below then check nothing, and the next test still holds the list to the measure
    const schema = JSON.stringify(shortDraftSchema(build.pictureWorlds(raw), build.pictureSubjects(raw))), t = build.estimateTiming(good().scenes, 1, 60);
    for (const w of build.OFF_PALETTE_PLACES) {
      assert.ok(raw.parts.look.props.world.values.includes(w), `${w} is a catalogue world`);
      assert.ok(!build.pictureWorlds(raw).includes(w) && !schema.includes(`"${w}"`), `${w} isn't offered to the writer`);
      assert.match(build.pictureProblem({ world: w, subject: "" }, "Here the muscle, the liver, the fat and the stomach are shown.", raw), new RegExp(`^the world "${w}" can't be used in a Short: its colours fall outside the channel's palette`));
      // a line that offers it and another world is built with the other one, at every pace
      const two = changed(r => { r.lines[3].pictures = [{ world: w, subject: "" }, { world: "lab", subject: "" }]; });
      for (const { name: scale, t: tt } of sweep(two)) for (const x of build.buildShots(two, tt, raw, L).plans) assert.ok(x.shots.shots.every(y => y.props.world !== w), `pace ${scale}: ${w} is never built`);
      // a line that offers only it can't be built, and the builder says why
      const one = changed(r => { r.lines[3].pictures = [{ world: w, subject: "" }]; }), r = build.buildShots(one, t, raw, L);
      assert.equal(r.plans.length, 0);
      assert.match(r.problems.join("\n"), new RegExp(`^palette line 4: every picture it offers is in a place a Short can't use, because the finished video's colour check refuses its colours \\(${w}\\)`));
    }
  });

  await test("builder: the advice scene's calm look shot never shows a place the palette check refuses", () => {
    // the advice scene in two shots (adviceSplit): its calm picture is the first one the line offers that the scene allows,
    // so an off-palette place offered first is passed over, at every timing the check before the voice builds
    for (const w of build.OFF_PALETTE_PLACES) {
      const d = changed(r => { r.lines[8].text = "They can help you choose what really fits your own health."; r.lines[8].pictures = [{ world: w, subject: "" }, { world: "desk", subject: "notebook" }]; });
      const a = d.scenes.findIndex(x => x.care === "advice"), lenAt = (pace: number) => build.estimateTiming(d.scenes, d.scenes.map((_, i) => (i === a ? pace : 1)), 60);
      const cut = [...Array(60).keys()].map(k => lenAt(0.9 + k * 0.01)).find(t => build.adviceSplit(d, t, raw, [ADVICE_SECONDS[0] + build.ADVICE_MARGIN, ADVICE_SECONDS[1]]).has(a));
      assert.ok(cut, `${w}: a pace where the advice scene is cut in two`);
      assert.equal(build.adviceSplit(d, cut!, raw, [ADVICE_SECONDS[0] + build.ADVICE_MARGIN, ADVICE_SECONDS[1]]).get(a)!.picture.world, "desk", `${w}: the calm picture is the next one offered`);
      let looks = 0;
      for (const { name, t } of [{ name: "cut", t: cut! }, ...sweep(d)]) for (const x of build.buildShots(d, t, raw, L).plans) {
        assert.ok(x.shots.shots.every(y => y.props.world !== w), `${name}: ${w} is never built`);
        looks += x.shots.shots.filter(y => y.scene === d.scenes[a].id && y.part === "look").length;
      }
      assert.ok(looks > 0, `${w}: some plan has the calm look shot`);
    }
  });

  await test("producer: the kit's colour refusal (film-colours) reaches the writer with the pictures that carry a second colour", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), plan = build.buildShots(d, t, raw, L).plans[0].shots;
    const said = kitToWriter("PROBLEM film-colours: the whole video is one colour, with no accents (1, but it must be at least 2) (1 frames, from 0.00 s)\n1 problems", d, plan, t.duration, { timing: t });
    // a colour refusal is not one the render repair answers with another plan: it isn't a pixel line
    const colour = "PROBLEM film-colours: the whole video is one colour, with no accents (1, but it must be at least 2) (1 frames, from 0.00 s)";
    assert.equal(renderRefusal(`${colour}\n1 problems`), undefined);
    assert.equal(renderRefusal(`PROBLEM pixel-pop: 38 patches jump in one frame, near 800, 1800 (1 frames, from 9.82 s)\n${colour}`), undefined);
    assert.deepEqual(renderRefusal("PROBLEM pixel-pop: 38 patches jump in one frame, near 800, 1800 (1 frames, from 9.82 s)"), [{ at: 9.82, until: 9.837, why: "pixel-pop: 38 patches jump in one frame, near 800, 1800 (1 frames, from 9.82 s)" }]);
    assert.equal(said.length, 1);
    assert.equal(said[0], `the visuals kit, with the voice's pace estimated: colours: the whole video would be one colour, the ink-teal and blue, and the finished video's colour check needs a second colour for a few seconds. Give two or three lines, for longer, one of these pictures in a warmer colour (a world with that subject): ${build.ACCENT_PICTURES.join(", ")}`);
    assert.ok(build.ACCENT_PICTURES.length > 0 && build.ACCENT_PICTURES.every(x => build.pictureWorlds(raw).includes(x.split("/")[0]) && (!x.includes("/") || build.pictureSubjects(raw).includes(x.split("/")[1]))), "every accent picture is one a Short may use");
  });

  await test("builder: its two colour lists are the kit's own measure (palette-places.json), and a changed kit fails at once until it is measured again", async () => {
    const pp = await import(pathToFileURL(join(ROOT, "src/flat/kit/tests/palette-places.mjs")).href), saved = JSON.parse(readFileSync(pp.SAVED, "utf8"));
    const lists = (m: { short: { refused: string[]; accents: string[]; accentLeast: number } }) => ({ refused: m.short.refused, accents: m.short.accents, least: m.short.accentLeast });
    assert.deepEqual({ refused: [...build.OFF_PALETTE_PLACES].sort(), accents: [...build.ACCENT_PICTURES], least: build.ACCENT_LEAST }, lists(saved), "build.ts holds the lists palette-places.json measured");
    const variants = /K\.VARIANTS = \[(.*)\];/.exec(readFileSync(join(ROOT, "src/flat/kit/page/paint.js"), "utf8"))?.[1] ?? "";
    assert.equal(variants.split("{").length - 1, pp.VARIANTS, "the measure covers every palette variant the kit has");
    const now = pp.fingerprint();
    if (now === saved.fingerprint) return;
    // the kit's drawing, catalogue, font or checks changed since the lists were measured. Measuring again takes about 35
    // minutes, so it runs only when asked (FLAT_REMEASURE=1); otherwise this fails at once with the command that does it
    const save = "node src/flat/kit/tests/palette-places.mjs --save";
    if (process.env.FLAT_REMEASURE !== "1") assert.fail(`the kit changed since palette-places.json was measured (${saved.fingerprint} -> ${now}): run ${save} (about 35 minutes), copy any changed lists into build.ts, and commit both. FLAT_REMEASURE=1 measures here instead`);
    console.log(`  the kit changed since palette-places.json (${saved.fingerprint} -> ${now}): measuring again`);
    const m = await pp.measureAll();
    assert.deepEqual(lists(m), lists(saved), `the kit now measures other lists: run ${save} and copy its lists into build.ts`);
    assert.fail(`the lists still hold on the changed kit: run ${save} to record its fingerprint (${now})`);
  });

  // ---- what the builder copies from the kit stays equal to the kit ----
  await test("builder: its copies of the kit's word rules, moves and cell worlds match the kit", () => {
    for (const s of ["Hello, world!", "It's 12% (about) GLP-1's ‘quoted’ end.", "half-life and re-hook", "  spaced   out  "]) assert.deepEqual(build.tokensOf(s), text.tokens(s));
    const r = rng(7);
    for (let i = 0; i < 400; i++) { const w = { w: `${WORDS[Math.floor(r() * WORDS.length)]}${r() < 0.2 ? "," : ""}`, start: 1, end: 1 + r() * 0.5 }; assert.equal(build.clearWord(w), music.clearWord(w), w.w); }
    for (const w of ["about", "because", "through", "without", "yours", "heart", "carbon"]) assert.equal(build.clearWord({ w, start: 0, end: 0.3 }), music.clearWord({ w, start: 0, end: 0.3 }), w);
    assert.deepEqual(build.FIRST_MOVES, kit.FIRST_MOVES);
    assert.deepEqual(build.STEADY_MOVES, kit.STEADY_MOVES.filter((m: string) => m !== "static-locked"), "a Short never uses the locked camera");
    assert.ok(readFileSync(join(ROOT, "src/flat/kit/page/film.js"), "utf8").replace(/ /g, "").includes(`cells:v.scene.cells??${JSON.stringify(build.CELL_WORLDS)}.includes(v.name)`), "the worlds always drawn full of cells");
    assert.ok(Math.abs(raw.parts.advice.shortSeconds[0] - (ADVICE_BRIGHT + 0.6)) < 1e-9, "the advice part's shortest length is the bright time plus its fades, and the builder adds its margin to that");
    for (const k of Object.values(build.BEAT_MOVES).flat()) assert.ok(raw.cameras.includes(k), `${k} is a catalogue camera move`);
  });
  if (existsSync(join(ROOT, "src/flat/kit/lib/dry.mjs"))) await test("builder: every frame of the fixture's built plan passes the kit's drawing checks", async () => {
    const dry = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/dry.mjs")).href), d = good(), t = build.estimateTiming(d.scenes, 1, 60), r = build.buildShots(d, t, raw, L);
    let ok = false; const said: string[] = [];
    for (const plan of r.plans) {
      const made = kit.buildPlan(kitScript(d), t, clone(plan.shots)), x = await dry.dryRun(made.plan, { workers: 2 }), found = [...music.checkHits(made.plan, music.makeHits(made.plan, x.info)), ...x.problems.map((p: any) => `${p.id}: ${p.msg}`)];
      assert.equal(x.frames, made.plan.N);
      if (!found.length) { ok = true; break; }
      said.push(found[0]);
    }
    assert.ok(ok, `none of ${r.plans.length} plans passed: ${said.join(" | ")}`);
  });

  // ---- the kit's refusals, as problems the writer can fix ----
  await test("builder: the kit's refusal before the voice names what the writer must change", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), s = build.buildShots(d, t, raw, L).plans[0].shots;
    const said = ["PROBLEM shot a title: leaves out its condition (5 words before it). Include them, or leave this text out and let the picture tell this part", "PROBLEM loop: something extra is on the last frame (1 frames, from 30.00 s)", `PROBLEM change: nothing useful changes from ${(t.duration - 2.2).toFixed(1)} to ${(t.duration - 0.1).toFixed(1)} s (1 frames, from 28.00 s)`, "PROBLEM organ-cells: shot c: cells are drawn in a picture with an organ", "4 problems"].join("\n");
    const out = kitToWriter(said, d, s, t.duration);
    assert.equal(out.length, 4);
    assert.match(out[0], /^the visuals kit, with the voice's pace estimated: hook_text: leaves out its condition \(5 words before it\)/);
    assert.match(kitToWriter("PROBLEM read-time: shot a props.title: fully bright for 1.45 s, needs 1.53 s: choose a phrase said earlier in its shot (1 frames, from 1.43 s)\n1 problems", d, s, t.duration)[0], /hook_text: it is fully bright for 1\.45 s, and reading it needs 1\.53 s.*Make line 1 about 2 words longer/);
    assert.match(out[1], /limits s9: the last scene's limits would still be on the last frame/);
    assert.match(out[2], /last line: the end of the video would hold still for more than 2 s\. The last line is one shot, and the picture can't change during it\. Make the last line shorter: 8 short words or fewer always fit/);
    // 2026-12-15: with the word times, the writer hears how long the last line is and how many words to cut. Captions
    // aren't a change, so "end on a short phrase after a comma" is never said (it changed nothing on 2 real scripts)
    const long = clone(d); long.scenes.at(-1)!.text = "Your pancreas and your gut both cut the very same protein, in two different ways.";
    const tl = build.estimateTiming(long.scenes, 1.1, 60), lasts = tl.duration - tl.scenes.at(-1)!.words[0].start;
    const told = kitToWriter(`PROBLEM change: nothing useful changes from ${(tl.duration - 2.3).toFixed(1)} to ${(tl.duration - 0.1).toFixed(1)} s (1 frames, from 30.00 s)\n1 problems`, long, s, tl.duration, { read: "slow", scale: 1.1, timing: tl })[0];
    assert.match(told, new RegExp(`the slowest read the voice step accepts: last line: at a slow read the end of the video would hold still for more than 2 s\\. The last line is one shot, and the picture can't change during it, so at ${lasts.toFixed(2).replace(".", "\\.")} s it is too long\\. Make the last line about (\\d+) words shorter \\(it has ${long.scenes.at(-1)!.text.split(" ").length}\\): 8 short words or fewer always fit$`));
    const cut = Number(/about (\d+) words shorter/.exec(told)![1]);
    assert.ok(lasts - cut * build.wordSeconds(1.1) <= 2.6 + 1e-6 && lasts - (cut - 1) * build.wordSeconds(1.1) > 2.6, `${cut} words off ${lasts.toFixed(2)} s`);
    assert.ok(!/caption|comma/.test(told));
    assert.match(out[3], /shot c: cells are drawn in a picture with an organ \(shot c shows line \d+\)/);
  });
  await test("builder: at the slow read the writer's word counts use the pace each scene was timed at (the last line at 1.22, not the band's slow read)", () => {
    // 2026-12-16 review: the last line and the advice scene are timed at SCENE_SLOW at the slow read, but the message
    // counted words at the band's own slow read
    const d = clone(good()); d.scenes.at(-1)!.text = "Your pancreas and your gut both cut the very same protein, in two different ways.";
    const band = { wpm: 200, fast: 0.85, usual: 1, slow: 1.08 }, paces = build.readPaces(d, "slow", 60, band), tl = build.estimateTiming(d.scenes, paces, 60);
    assert.equal(paces.at(-1), build.SCENE_SLOW.last);
    const s = build.builderPlans(d, build.estimateTiming(d.scenes, 1, 60), raw, L).plans[0].shots, lasts = tl.duration - tl.scenes.at(-1)!.words[0].start;
    const said = `PROBLEM change: nothing useful changes from ${(tl.duration - 2.3).toFixed(1)} to ${(tl.duration - 0.1).toFixed(1)} s (1 frames, from 30.00 s)\n1 problems`;
    const told = kitToWriter(said, d, s, tl.duration, { read: "slow", scale: band.slow, paces, timing: tl })[0], cut = Number(/about (\d+) words? shorter/.exec(told)![1]);
    const at = (pace: number) => Math.max(1, Math.ceil((lasts - 2.6) / build.wordSeconds(pace)));
    assert.equal(cut, at(build.SCENE_SLOW.last), `${told}`);
    assert.notEqual(at(build.SCENE_SLOW.last), at(band.slow), "the fixture tells the two paces apart");
  });
  await test("builder: a refusal at a fast read reaches the writer in its own terms, with how many words to add or cut", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 0.9, 60), s = build.builderPlans(d, t, raw, L).plans[0].shots;
    const at = t.scenes[3].words[0].start;
    const said = [`PROBLEM advice: fully bright for only 3.08 s, and it needs 3.5 s on screen before the video ends or the next shot: give the advice line and what follows it more time (a longer pause, or a longer closing line on the advice shot) (1 frames, from 0.00 s)`,
      `PROBLEM read-time: shot - limit${at}: fully bright for 3.03 s, needs 3.12 s: choose a phrase said earlier in its shot, a shorter phrase, or a longer shot (1 frames, from 5.73 s)`, "2 problems"].join("\n");
    const out = kitToWriter(said, d, s, t.duration, { read: "fast", scale: 0.9, timing: t });
    assert.equal(out.length, 2);
    assert.ok(out.every(x => x.startsWith("the visuals kit, with the voice's pace estimated and the fastest read the voice step accepts: ")));
    // since 2026-12-16 the advice shot is cut at the first word past 4.55 s whatever the pace, so what is short is what the
    // change from the scene before takes of it: more calm words would change nothing
    const k = s.shots.findIndex(x => x.part === "advice"), shot = shotTimes(s, t)[k], taken = shot.end - shot.start - 3.08;
    assert.deepEqual([s.shots[k + 1].scene, s.shots[k + 1].part], ["s8", "look"], "the fixture's advice scene is cut in two at this pace");
    assert.equal(out[0].split(": ").slice(1).join(": "), `advice s8: at a fast read the advice line is fully bright on screen for 3.08 s, and it needs 3.5 s before the next shot. The advice shot lasts ${(shot.end - shot.start).toFixed(2)} s, up to where its calm words begin, and the change from the scene before takes ${taken.toFixed(2)} s of it. Change the scene before the advice scene: a warning or urgent scene straight before it takes longest, so put a calm scene between them`);
    // at a pace where the scene is one shot, the window of calm words, both ends in one message (2026-12-15 review)
    const t1 = build.readTiming(d, "fast", 60), s1 = build.builderPlans(d, t1, raw, L).plans[0].shots, k1 = s1.shots.findIndex(x => x.part === "advice"), one = shotTimes(s1, t1)[k1], taken1 = one.end - one.start - 3.08;
    assert.notEqual(s1.shots[k1 + 1].scene, "s8", "one shot at the fast read");
    const win = build.adviceWindow(d, 60, Math.max(ADVICE_SECONDS[0] + build.ADVICE_MARGIN, 3.5 + taken1), ADVICE_SECONDS[1])!;
    assert.equal(kitToWriter(said, d, s1, t1.duration, { read: "fast", scale: 0.9, timing: t1 })[0].split(": ").slice(1).join(": "), `advice s8: at a fast read the advice line is fully bright on screen for 3.08 s, and it needs 3.5 s before the next shot. At this pace the advice scene is one shot of ${(one.end - one.start).toFixed(2)} s, and the change from the scene before takes ${taken1.toFixed(2)} s of it. ${build.windowSay(win, "the calm words after the advice line")}`);
    assert.ok(win.fewest > win.words && win.most > win.fewest, "more calm words, inside a window");
    assert.match(out[1], /limits s4: at a fast read the on-screen limit text that comes in at [\d.]+ s is fully bright for 3\.03 s, and reading it needs 3\.12 s\. Make that limit text about 1 word shorter, or give the scenes that carry it about 1 more spoken word$/);
    assert.ok(!out.join(" ").includes("limit" + at), "the kit's own name for the limit text never reaches the writer");
    // a warning that brings new limits after a scene with other limits: the kit's "cause-first" and its "pop" lines become one line about the limits
    const w = changed(r => { Object.assign(r.scenes[6], { care: "warning", cause: "Protein and fibre at a meal", limits: ["Mostly mild in the trials"] }); r.scenes[5].limits = ["Simplified illustration, not to scale"]; });
    const ws = clone(s); ws.shots = ws.shots.map(x => (x.scene === "s7" ? { ...x, id: "k" } : x));
    const cause = kitToWriter(["PROBLEM cause-first: shot k: a caption shows without its whole cause (3 frames, from 18.32 s)", "PROBLEM pop: shot k props.cause: opacity changes by 49% in one frame (5 frames, from 18.35 s)", "PROBLEM pop: shot b props.world: opacity changes by 30% in one frame"].join("\n"), w, ws, t.duration, { read: "fast", scale: 0.9, timing: t });
    assert.equal(cause.length, 2, cause.join(" | "));
    assert.match(cause[0], /limits s7: at a fast read this warning scene brings new on-screen limits while the scene before it has other limits, so its cause can't be whole on screen before its first words \(shot k shows line 7\)\. Give s7 exactly the same limits as the scene before it \(one list that fits both\), or give s7 no limits and say what its limit says in the spoken line$/);
    assert.match(cause[1], /pop: shot b props\.world/, "another shot's problem stays");
    // with the same limits as the scene before, the kit's own words stay: that case has another cause
    const same = changed(r => { Object.assign(r.scenes[6], { care: "warning", cause: "Protein and fibre at a meal", limits: ["Simplified illustration, not to scale"] }); r.scenes[5].limits = ["Simplified illustration, not to scale"]; });
    assert.match(kitToWriter("PROBLEM cause-first: shot k: a caption shows without its whole cause (3 frames, from 18.32 s)", same, ws, t.duration, { read: "fast", scale: 0.9, timing: t })[0], /cause-first: shot k: a caption shows without its whole cause/);
    // the usual pace keeps its own start, and says nothing of a fast read
    assert.match(kitToWriter(said, d, s, t.duration)[0], /^the visuals kit, with the voice's pace estimated: advice s8: the advice line is fully bright/);
  });
  await test("builder: a slowly read script has an advice scene that fits, now that it is two shots (the 189 words a minute floor is gone)", () => {
    // 2026-12-16: with the advice shot the whole scene, no advice scene fitted a script read under about 189 words a minute.
    // Cut in two, the scene may last 4.55 to about 12 s, and the window no longer depends on the script's pace
    const slow = changed(r => {
      r.lines[2].text = "Researchers measured gastrointestinal hormones increasing substantially following every balanced meal.";
      r.lines[3].text = "Specialised receptors throughout neighbouring tissues communicate fullness information towards appetite centres.";
      r.lines[4].text = "Understandably, that particular signal diminishes between mealtimes, therefore hunger eventually returns.";
      r.lines[5].text = "Unhurried mealtimes provide additional time, allowing satisfaction signals sufficient arrival.";
      r.lines[6].text = "Combining protein alongside wholegrain fibre at a meal encourages satisfaction considerably longer.";
      r.lines[8].text = "They can explain what fits your health, your other medicines, your daily routine, and the plans you have for living well.";
    }, false);
    // since 2026-12-17 its very long words go back to the writer (SHORT_WORDS_MOST); the advice fit tested here is the builder's own
    assert.ok(build.paceBand(slow, 60).wpm < 189 && !shortWordProblems(slow).some(x => x.startsWith("short words")));
    assert.ok(shortWordProblems(slow).some(x => x.startsWith("long words")));
    assert.ok(!build.builderProblems(slow, raw, L).some(x => /^advice-time/.test(x)), build.builderProblems(slow, raw, L).join(" | "));
    for (const gone of ["adviceWpmLeast", "adviceNoFitCause"]) assert.ok(!(gone in build), `${gone} is gone`);
    const prompt = readFileSync(join(ROOT, "agents/flat-writer.md"), "utf8");
    assert.ok(prompt.includes("aim for about 4 to 5 letters a spoken word") && !prompt.includes("189"));
    assert.ok(4 >= SHORT_WORDS_LEAST, "the range never asks for words the short-word rule refuses");
  });
  await test("builder: a rule that pulls both ways gives the writer one message, with the fewest and the most words that fit a fast and a slow read", () => {
    // words of the usual length (4 and 5 letters by turns), as the estimate counts a word
    const calm = (n: number) => { const w: string[] = Array.from({ length: n }, (_, i) => (i % 2 ? "words" : "calm")); w[0] = "Calm"; return `${w.join(" ")}.`; };
    const withCalm = (n: number) => changed(r => { r.lines[8].text = calm(n); });
    const said = build.builderProblems(withCalm(8), raw, L).find(x => /^advice-time/.test(x)) ?? "";
    const m = /^advice-time s8: the advice scene is the advice shot \(4\.55 to 6\.5 s\) alone, or that shot and then a calm shot of its last words \(1\.45 to 6 s\) cut at a word start, at every pace the voice may take\. .*The calm words after the advice line fits with (\d+) to (\d+) words of the usual length \(it has 8\): with fewer it is too short at a fast read, and with more it is too long at a slow read\. Give the advice scene the advice line plus about 18 to 20 calm words \(one or two sentences\), about 7 to 9 s of scene at the usual pace: .*\. Keep the last line to 8 short words or fewer$/.exec(said);
    // one number for the last line in every message and rule (2026-12-15 review: two messages still said 13)
    assert.equal(LAST_LINE_WORDS, 8);
    for (const f of ["src/flat/build.ts", "src/flat/make.ts", "agents/flat-writer.md"]) assert.ok(!/(at most|to) 13 (short )?words|13 words or fewer/.test(readFileSync(join(ROOT, f), "utf8")), f);
    assert.ok(m, said);
    // the window is true: every count in it passes, one fewer doesn't, and from the top the window may be one word short, never one over
    const [fewest, most] = [Number(m![1]), Number(m![2])], advice = (n: number) => build.builderProblems(withCalm(n), raw, L).filter(x => /^advice-time/.test(x));
    assert.ok(fewest < most && fewest <= 16 && most >= 18, `${fewest} to ${most}: the writer's 16 to 18 sit inside it`);
    for (let n = fewest; n <= most; n++) assert.deepEqual(advice(n), [], `${n} words`);
    assert.equal(advice(fewest - 1).length, 1);
    assert.equal(advice(most + 2).length, 1);
    assert.deepEqual(ADVICE_SECONDS, raw.parts.advice.shortSeconds, "the advice shot's lengths are the kit's own");
    assert.deepEqual(build.ADVICE_REST, [raw.parts.look.shortSeconds[0] + build.BEFORE_MARGIN, raw.parts.look.shortSeconds[1]], "the calm shot's lengths are the look part's own, with the margin before the voice");
    // a warning has a shortest and a longest shot too
    const warn = build.builderProblems(changed(r => { Object.assign(r.scenes[6], { care: "warning", cause: "Eating too fast" }); r.lines[6].text = "Eating too fast can upset you."; r.key_warning = "Eating too fast can upset you."; }), raw, L).find(x => /^warning-time/.test(x)) ?? "";
    const k = /This scene fits with (\d+) to (\d+) words of the usual length \(it has 6\)/.exec(warn);
    assert.ok(k && Number(k[1]) > 6 && Number(k[2]) > Number(k[1]) && Number(k[2]) < 30, warn);
    assert.equal(build.WARNING_MOST, 7.6);
    // a warning of usual length still passes
    assert.ok(!build.builderProblems(changed(r => { const t = "Eating too fast can upset your stomach and leave you feeling quite sick for several hours afterwards."; Object.assign(r.scenes[6], { care: "warning", cause: "Eating too fast" }); r.lines[6].text = t; r.key_warning = t; }), raw, L).some(x => /^warning-time/.test(x)));
    // a window narrower than one word is given in letters, and a closed one is said plainly
    assert.match(build.windowSay(build.wordWindow(11, 5.05, 6.2, 5.13, 6.5, [0.9, 1.1]), "this scene"), /^This scene fits with exactly 12 words of the usual length \(it has 11\)/);
    assert.equal(build.windowSay(build.wordWindow(11, 5.1, 6.4, 5.13, 6.5, [0.9, 1.1]), "this scene"), "No whole number of words fits both a fast and a slow read: keep this scene at 11 words and make them 2 to 2 letters longer in total, by swapping words for longer ones");
    assert.equal(build.windowSay(build.wordWindow(11, 4.9, 6.45, 5.13, 6.5, [0.9, 1.1]), "this scene"), "No length of this scene fits both a fast and a slow read here");
  });
  await test("builder: a validator that never finished is never read as a refusal", () => {
    const ran = (code: number, err = "", timedOut = false) => ({ code, out: Buffer.from(code ? "" : "ok: 14 shots, 1800 frames checked in 20 s"), err, ...(timedOut ? { timedOut } : {}) });
    assert.equal(kitAnswer(ran(0)), "");
    assert.equal(kitAnswer(ran(1, "PROBLEM pop: shot b props.world: opacity changes by 30% in one frame\n1 problems")), "PROBLEM pop: shot b props.world: opacity changes by 30% in one frame\n1 problems");
    const down = [ran(2, "use: validate.mjs script.json timing.json shots.json --recent recent.json"), ran(1, "FAILED page.goto: Timeout 30000ms exceeded"), ran(1, "PROBLEM pop: shot b\nFAILED the browser closed"), ran(1), ran(1, "Error: Cannot find module"), ran(1, "PROBLEM pop: shot b\n1 problems", true), ran(0, "", true), ran(137, "PROBLEM pop: shot b")];
    assert.deepEqual(down.map(kitAnswer), down.map(() => undefined));
  });
  await test("builder: the rewording check refuses a changed action outside the listed scenes, with no tidy step before it", () => {
    const before = good(), after = clone(before);
    after.scenes[4].action = "Call for help now.";
    assert.match(rewriteProblems(before, after, ["s3"]).join("\n"), /may only change the words of the listed scenes/);
    const listed = clone(before); listed.scenes[2].action = "Call for help now.";
    assert.deepEqual(rewriteProblems(before, listed, ["s3"]), [], "a listed scene's action may follow its new words");
    const none = clone(before); delete (none.scenes[4] as { action?: string }).action;
    assert.deepEqual(rewriteProblems(before, none, ["s3"]), [], "a missing action and an empty one are the same");
  });
  await test("builder: the check before the voice asks the kit at the usual pace, then the fastest and the slowest read the voice step accepts, one after another, on the build's own first plans", async () => {
    const d = good(), plansOf = (t: Timing) => build.builderPlans(d, t, raw, L);
    const calls: { read: build.Read; duration: number; plan: string }[] = []; let busy = 0;
    const ok = async (plan: Shots, t: Timing, read: build.Read) => { assert.equal(++busy, 1, "never two validations side by side"); await new Promise(r => setTimeout(r, 2)); busy--; calls.push({ read, duration: t.duration, plan: JSON.stringify(plan) }); return ""; };
    assert.deepEqual(await beforeVoiceProblems(d, 60, plansOf, ok), []);
    assert.deepEqual(calls.map(c => c.read), ["usual", "fast", "slow"]);
    assert.ok(calls[1].duration < calls[0].duration && calls[0].duration < calls[2].duration);
    for (const c of calls) assert.equal(c.plan, JSON.stringify(build.builderPlans(d, build.readTiming(d, c.read, 60), raw, L).plans[0].shots), "the first plan of the build's own list");
    // refused at the fast read: every one of the first BEFORE_PLANS plans is shown there, nothing is asked in between, the slow read is never reached, and the writer hears why
    calls.length = 0;
    const fast = await beforeVoiceProblems(d, 60, plansOf, async (plan, t, read) => { calls.push({ read, duration: t.duration, plan: JSON.stringify(plan) }); return read === "fast" ? "PROBLEM advice: fully bright for only 3.32 s, and it needs 3.5 s on screen before the video ends or the next shot" : ""; });
    const shown = Math.min(build.BEFORE_PLANS, build.builderPlans(d, build.readTiming(d, "fast", 60), raw, L).plans.length);
    assert.deepEqual(calls.map(c => c.read), ["usual", ...Array(shown).fill("fast")]);
    assert.equal(new Set(calls.slice(1).map(c => c.duration)).size, 1, "one fast read, and no second one half way back");
    assert.equal(new Set(calls.slice(1, 1 + shown).map(c => c.plan)).size, shown, "a different plan each time");
    assert.match(fast.join("\n"), /the fastest read the voice step accepts: advice s8: at a fast read the advice line is fully bright on screen for 3\.32 s, and it needs 3\.5 s before the next shot\. At this pace the advice scene is one shot of [\d.]+ s/);
    // a plan refused first and accepted second passes
    let n = 0;
    assert.deepEqual(await beforeVoiceProblems(d, 60, plansOf, async () => (n++ === 0 ? "PROBLEM pop: something" : "")), []);
    // 2026-12-15 review (S3): no plan at all sends the builder's own reason, never a silent pass
    const none = await beforeVoiceProblems(d, 60, t => (t.duration < build.estimateTiming(d.scenes, 1, 60).duration ? { plans: [], problems: ["peak: no clearly spoken word of 4 letters or more"] } : plansOf(t)), async () => "");
    assert.deepEqual(none, ["the visuals kit, with the voice's pace estimated and the fastest read the voice step accepts: the builder: peak: no clearly spoken word of 4 letters or more"]);
  });
  await test("builder: a limit text short of reading time is sized at the read where it is furthest short, in the kit's own seconds a word", async () => {
    // 2026-12-20: the writer was told the usual read's shortfall, fixed that, and then missed at the fast read by a frame
    const d = good(), plansOf = (t: Timing) => build.builderPlans(d, t, raw, L);
    const kit = (bright: number, need: number) => `PROBLEM read-time: shot - limit5.250: fully bright for ${bright.toFixed(2)} s, needs ${need.toFixed(2)} s: choose a phrase said earlier in its shot, a shorter phrase, or a longer shot (1 frames, from 7.00 s)\n1 problems`;
    const reads: string[] = [];
    const told = await beforeVoiceProblems(d, 60, plansOf, async (_p, _t, read) => { reads.push(read); return read === "usual" ? kit(2.5, 2.88) : read === "fast" ? kit(2.2, 2.88) : ""; });
    assert.deepEqual([...new Set(reads)], ["usual", "fast", "slow"], "a read refused only for a limit's reading time doesn't end the check");
    assert.equal(told.length, 1);
    assert.match(told[0], /the fastest read the voice step accepts: limits[^:]*: at a fast read the on-screen limit text that comes in at 5\.3 s is fully bright for 2\.20 s, and reading it needs 2\.88 s\. Make that limit text about 3 words shorter/);
    assert.equal(READ_TIME.limitPerWord, 0.24, "0.68 s is 3 limit words at the kit's 0.24 s");
    assert.match(kitToWriter(kit(2.40, 2.88), d, build.builderPlans(d, build.readTiming(d, "usual", 60), raw, L).plans[0].shots, 30)[0], /about 2 words shorter/, "0.48 s is exactly 2 limit words, not 3");
    // any other refusal still ends the check where it is found, and a limit refusal before it is what the writer hears
    const other = await beforeVoiceProblems(d, 60, plansOf, async (_p, _t, read) => (read === "usual" ? kit(2.5, 2.88) : read === "fast" ? "PROBLEM pop: shot b props.world: opacity changes by 30% in one frame" : ""));
    assert.match(other.join("\n"), /^the visuals kit, with the voice's pace estimated: limits[^:]*: the on-screen limit text .* for 2\.50 s/);
    const slow = await beforeVoiceProblems(d, 60, plansOf, async (_p, _t, read) => (read === "slow" ? "PROBLEM pop: shot b" : ""));
    assert.equal(slow.length, 1);
    assert.match(slow[0], /^the visuals kit, with the voice's pace estimated and the slowest read the voice step accepts: pop: shot b/);
  });
  await test("builder: the paces checked before the voice are the script's own, from the voice step's speed gate, and a refusal at either end stands", async () => {
    // 2026-12-16: the fixed 0.9 to 1.1 band with its grace let through 2 of 5 graced scripts that the build after the voice
    // then refused at a pace the voice gate accepts. The band is now what the gate can deliver for this script
    const d = good(), band = build.paceBand(d, 60), [least, most] = voiceGate();
    assert.deepEqual([least, most], [185, 235]);
    assert.match(readFileSync(join(ROOT, "python/flat_voice.py"), "utf8"), /^SPEED = \(185, 235\)/m, "the gate is read from the voice step's own file");
    // counted the voice step's way: the larger of the written and the spoken word count, over first word start to last word end
    const text = d.scenes.map(x => x.text).join(" "), count = Math.max(text.split(/\s+/).length, spokenWords(text).length);
    const wpm = (pace: number) => { const t = build.estimateTiming(d.scenes, pace, 60); return 60 * count / (t.scenes.at(-1)!.words.at(-1)!.end - t.scenes[0].words[0].start); };
    assert.ok(count > text.split(/\s+/).length, "GLP-1 is said as 4 words, so the spoken count is the larger here");
    assert.ok(Math.abs(band.wpm - wpm(1)) < 1e-6, `${band.wpm} against ${wpm(1)}`);
    assert.ok(wpm(band.fast) >= most - 0.05 && wpm(band.fast) < most + 0.5, `the fast read is ${wpm(band.fast).toFixed(2)} words a minute`);
    assert.ok(wpm(band.slow) <= least + 0.05 && wpm(band.slow) > least - 0.5, `the slow read is ${wpm(band.slow).toFixed(2)} words a minute`);
    assert.ok(band.fast < 1 && band.slow > 1.1 && band.usual === 1, JSON.stringify(band));
    // the usual pace stays inside the band when the estimate itself is outside the gate
    const quick = build.paceBand({ scenes: [{ id: "s1", text: "We go up to it and we see it is ok to do so in the end." }] }), heavy = build.paceBand({ scenes: [{ id: "s1", text: "Gastrointestinal complications occasionally accompany pharmaceutical interventions." }] });
    assert.ok(quick.wpm > most && quick.fast > 1 && quick.usual === quick.fast, JSON.stringify(quick));
    assert.ok(heavy.wpm < least && heavy.slow < 1 && heavy.usual === heavy.slow, JSON.stringify(heavy));
    // one scene's own margin: the advice scene at its stray on top of the band at both reads (SCENE_STRAY), the last line at 1.22 at the slow read
    const a = d.scenes.findIndex(x => x.care === "advice"), slow = build.readPaces(d, "slow", 60);
    assert.deepEqual([build.SCENE_SLOW, build.SCENE_STRAY], [{ last: 1.22 }, { advice: [0.83, 1.15] }]);
    assert.deepEqual(slow, d.scenes.map((_, i) => (i === a ? +(band.slow * 1.15).toFixed(4) : i === d.scenes.length - 1 ? Math.max(band.slow, 1.22) : band.slow)));
    assert.ok(slow.at(-1)! > band.slow, "the fixture's last line is checked slower than the rest");
    assert.deepEqual(build.readPaces(d, "fast", 60), d.scenes.map((_, i) => (i === a ? +(band.fast * 0.83).toFixed(4) : band.fast)));
    assert.deepEqual(build.readPaces(d, "usual", 60), d.scenes.map(() => 1));
    const ts = build.readTiming(d, "slow", 60), steady = build.estimateTiming(d.scenes, band.slow, 60), len = (t: Timing, i: number) => (t.scenes[i + 1]?.words[0].start ?? t.duration) - t.scenes[i].words[0].start;
    assert.ok(Math.abs(len(ts, 0) - len(steady, 0)) < 0.01 && len(ts, d.scenes.length - 1) > len(steady, d.scenes.length - 1) * 1.02);
    // no grace: a refusal at exactly the fast or the slow read stands, in that read's words, and nothing is asked half way back
    const plansOf = (t: Timing) => build.builderPlans(d, t, raw, L), no = "PROBLEM advice: fully bright for only 3.48 s, and it needs 3.5 s on screen before the video ends or the next shot";
    for (const edge of ["fast", "slow"] as const) {
      const asked: number[] = [];
      const stands = await beforeVoiceProblems(d, 60, plansOf, async (_p, t, read) => { asked.push(t.duration); return read === edge ? no : ""; });
      assert.match(stands.join("\n"), edge === "fast" ? /^the visuals kit, with the voice's pace estimated and the fastest read the voice step accepts: advice s8: at a fast read .*3\.48 s/ : /^the visuals kit, with the voice's pace estimated and the slowest read the voice step accepts: advice s8: at a slow read .*3\.48 s/);
      assert.equal(new Set(asked).size, edge === "fast" ? 2 : 3, `asked at durations ${[...new Set(asked)].join(", ")}`);
    }
    for (const gone of ["EDGE_GRACE", "insidePace", "PACE_SCALES", "BEFORE_PACES"]) assert.ok(!(gone in build), `${gone} is gone`);
    assert.ok(!/grace-try|GRACE_FILE|graced script/.test(readFileSync(join(ROOT, "src/flat/make.ts"), "utf8")), "and the grace record with it");
    // the builder's own length rules use the same reads: a calm sentence the old one-shot rule took at the band alone is
    // refused once the advice scene's own stray is on top of the band
    const calm = (n: number) => { const w: string[] = Array.from({ length: n }, (_, i) => (i % 2 ? "words" : "calm")); w[0] = "Calm"; return `${w.join(" ")}.`; };
    const withCalm = (n: number) => changed(r => { r.lines[8].text = calm(n); });
    const alone = (x: Draft, t: Timing) => t.scenes[a + 1].words[0].start - t.scenes[a].words[0].start;
    const edge = [8, 9, 10, 11, 12].map(withCalm).find(x => alone(x, build.estimateTiming(x.scenes, build.paceBand(x, 60).fast, 60)) >= 4.55 && alone(x, build.readTiming(x, "fast", 60)) < 4.55);
    assert.ok(edge, "a calm sentence that fits the band alone and not with the stray");
    assert.match(build.builderProblems(edge!, raw, L).join("\n"), /^advice-time s8: the advice scene is the advice shot \(4\.55 to 6\.5 s\) alone, or that shot and then a calm shot/);
  });
  await test("builder: when only the end of the video stands still, the last shot's other camera moves are tried before the writer is asked", async () => {
    // 2026-12-15, first real runs: 2 of 6 scripts went back to the writer as "last caption", where another move for the last shot passed
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), plansOf = (x: Timing) => build.builderPlans(d, x, raw, L), first = plansOf(t).plans[0].shots;
    const others = build.endMoves(first, raw), cam = (x: Shots) => String(x.shots.at(-1)!.props.camera), end = (x: Timing) => `PROBLEM change: nothing useful changes from ${(x.duration - 2.2).toFixed(1)} to ${(x.duration - 0.13).toFixed(1)} s (1 frames, from ${(x.duration - 2.2).toFixed(2)} s)\n1 problems`;
    assert.ok(others.length >= 2 && others.length <= build.END_MOVES, `${others.length} other moves`);
    // at most END_MOVES of them, the other framing first: a try then costs at most 3 reads of 4 plans + 2 x 3 moves
    assert.equal(build.END_MOVES, 3);
    assert.equal(build.READS.length * (build.BEFORE_PLANS + build.END_PLANS * build.END_MOVES), 30);
    const framing = (x: string) => raw.cameraGuide[x].framing, pool = (raw.parts[first.shots.at(-1)!.part].props.camera.values as string[]).filter(x => x !== "static-locked" && x !== first.shots.at(-1)!.props.camera && x !== first.shots.at(-2)!.props.camera);
    assert.ok(pool.length > build.END_MOVES, `${pool.length} moves in the part's list`);
    for (const o of others) {
      assert.equal(JSON.stringify(o.shots.slice(0, -1)), JSON.stringify(first.shots.slice(0, -1)), "only the last shot changes");
      assert.deepEqual({ ...o.shots.at(-1)!, props: { ...o.shots.at(-1)!.props, camera: "" } }, { ...first.shots.at(-1)!, props: { ...first.shots.at(-1)!.props, camera: "" } }, "and only its camera move");
      assert.ok(cam(o) !== cam(first) && cam(o) !== String(first.shots.at(-2)!.props.camera), "never its first move, nor the move of the shot before");
      assert.deepEqual(builtPlanProblems(o, d, t, catalogue, L).problems, [], `${cam(o)}: the edit rules accept it`);
    }
    assert.equal(new Set(others.map(cam)).size, others.length);
    const kinds = others.map(o => (framing(cam(o)) === framing(cam(first)) ? "same" : "other"));
    // the other framing comes first, unless the three shots before the last already share it (then a fourth would break the
    // kit's run rule): the fixture's advice scene in two shots, 2026-12-16, ends wide, wide, wide, close
    const run = new Set([2, 3, 4].map(q => framing(String(first.shots.at(-q)!.props.camera)))), blocked = run.size === 1 && !run.has(framing(cam(first)));
    assert.equal(kinds[0], blocked ? "same" : "other", "the other framing comes first when the run rule allows it");
    assert.ok(others.every(o => !(blocked && framing(cam(o)) !== framing(cam(first)))), "never a fourth shot of one framing");
    assert.deepEqual(kinds, [...kinds].sort(), kinds.join(", "));
    assert.equal(endOnly(end(t), t.duration), true);
    assert.equal(endOnly(`PROBLEM change: nothing useful changes from 10.0 to 12.3 s (1 frames, from 10.00 s)\n1 problems`, t.duration), false, "a still stretch in the middle is the writer's");
    assert.equal(endOnly(`${end(t).split("\n")[0]}\nPROBLEM pop: shot b\n2 problems`, t.duration), false, "with any other problem beside it, too");
    assert.equal(endOnly("", t.duration), false);
    // the kit refuses every plan whose last shot keeps the builder's own move, and accepts one other move
    const want = cam(others.at(-1)!), builders = new Set(build.READS.flatMap(s => plansOf(build.readTiming(d, s, 60)).plans.map(x => JSON.stringify(x.shots))));
    // (any other move: each read's plan has its own last moves, and the fixture's differ between reads since 2026-12-16)
    const kit = async (plan: Shots, x: Timing) => (!builders.has(JSON.stringify(plan)) ? "" : end(x));
    const asked: string[] = [];
    assert.deepEqual(await beforeVoiceProblems(d, 60, plansOf, async (plan, x) => { asked.push(JSON.stringify(plan)); return kit(plan, x); }, x => build.endMoves(x, raw)), []);
    assert.ok(asked.some(x => !builders.has(x)) && want);
    // without the other moves the same answers go back to the writer
    assert.match((await beforeVoiceProblems(d, 60, plansOf, kit)).join("\n"), /^the visuals kit, with the voice's pace estimated: last line: /);
    // another kind of refusal never tries them
    let tried = 0;
    assert.ok((await beforeVoiceProblems(d, 60, plansOf, async () => "PROBLEM pop: shot b\n1 problems", x => { tried++; return build.endMoves(x, raw); })).length > 0);
    assert.equal(tried, 0);
    // and they are tried on END_PLANS plans at most at one pace
    const seen = new Set<string>();
    await beforeVoiceProblems(d, 60, plansOf, async (_p, x) => end(x), x => { seen.add(JSON.stringify(x)); return []; });
    assert.ok(seen.size >= 1 && seen.size <= build.END_PLANS, `${seen.size} plans`);
  });
  await test("builder: the check before the voice and the build after it take their plans from one call, in one order", () => {
    // 2026-12-15, second writer batch: a script passed the check on its 4th plan. A shorter list is always the start of the longer one
    const d = good();
    for (const scale of [0.9, 1, 1.1]) {
      const t = build.estimateTiming(d.scenes, scale, 60), all = build.builderPlans(d, t, raw, L).plans.map(x => JSON.stringify(x.shots));
      assert.equal(JSON.stringify(build.builderPlans(d, t, raw, L)), JSON.stringify(build.buildShots(d, t, raw, L, { recent: [], most: build.PLANS_MOST })));
      for (const most of [1, 3, 6]) { const few = build.buildShots(d, t, raw, L, { most }).plans.map(x => JSON.stringify(x.shots)); assert.deepEqual(few, all.slice(0, few.length), `most ${most} at pace ${scale}`); }
    }
    const src = readFileSync(join(ROOT, "src/flat/make.ts"), "utf8");
    assert.ok(!/\bbuildShots\(/.test(src), "the producer builds plans only through builderPlans");
  });
  await test("builder: the writer's prompt gives the last line's and the advice scene's lengths as the kit really needs them", () => {
    // 2026-12-15, first real runs: "end on a short phrase after a comma" was followed and changed nothing, and "10 to 12
    // words" is one word short when a warning comes straight before the advice scene. 2026-12-16: the counts are those that
    // fit the script's own pace band (on the 53 saved tries the calm sentence's window most often held 10, then 11)
    const w = readFileSync(join(ROOT, "agents/flat-writer.md"), "utf8");
    assert.ok(w.includes("- **The last scene** is one line of 5 to 8 short words with no `limits`"));
    assert.ok(!/2 to 4 words after a comma|5 to 13 words/.test(w));
    // 2026-12-16: the advice scene in two shots, so a window of calm words, the same in the prompt, the rules and the messages
    assert.ok(w.includes("then about 18 to 20 calm words, in one or two sentences") && w.includes("about 7 to 9 seconds of scene at the usual pace"));
    assert.ok(!/10 or 11 words|calm sentence 11 words|10 to 12 words/.test(w));
    assert.deepEqual(build.ADVICE_CALM_WORDS, [18, 20]);
    assert.ok(build.ADVICE_SAY.includes("about 18 to 20 calm words") && build.ADVICE_SAY.includes("about 7 to 9 s"));
    assert.match(builderRules(L).advice_scene, /^the advice line first, word for word, then about 18 to 20 calm words in one or two sentences .*about 7 to 9 s of scene at the usual pace\. Code cuts the advice shot \(4\.55 to 6\.5 s\) at a word start and shows the rest of the calm words on their own picture \(1\.45 to 6 s\)/);
    assert.ok(w.includes("- **A warning scene** needs 14 to 21 words, and an urgent scene 17 or more. A warning is one shot, so a longer one leaves the picture with nothing new for too long."));
    assert.ok(w.includes("- **A word minimum** counts words of the usual length, and one or two words over it is enough. Reach it by saying one more true thing, never with small filler words."));
    assert.ok(w.includes('Never write a word in capitals for emphasis ("NOT", "STOP"): capitals are only for letter terms such as "FDA".'));
    assert.ok(w.includes('a script made only of very short words is read too fast, and the voice counts each letter name and digit as a word ("GLP-1" is 4)'));
    // the fixture itself is a usual script
    assert.deepEqual(shortWordProblems(good()), []);
  });
  await test("builder: the writer's prompt says a hormone or supplement name outside the approved list is described in plain words, from the first draft", () => {
    // 2026-12-15, second writer batch: "insulin" cost 3 of 12 topics one try each. The voice's check stays as it is
    const w = readFileSync(join(ROOT, "agents/flat-writer.md"), "utf8");
    assert.ok(w.includes("- Only name medicines in `names_the_voice_can_say`, and list each one in `medicines`."));
    assert.ok(w.includes("The voice treats every hormone, supplement and other drug name as a medicine name too"));
    assert.ok(w.includes("If a name isn't in `names_the_voice_can_say`, never write it in a spoken line, in your first draft too."));
    assert.ok(w.includes('such as "the hormone that lowers blood sugar" for insulin'));
  });
  await test("builder: a rewording for the voice changes only the listed scenes, whatever else the writer's new answer changed", () => {
    const before = good(), r = builderShort();
    r.title = "Another Title"; r.rehook_scene = "s4";
    r.lines[2].text = "A gut hormone rises after you eat a meal."; r.lines[2].pictures = [{ world: "inside-gut", subject: "" }, { world: "lab", subject: "" }];   // s3: the listed scene
    r.lines[5].text = "Slow meals give that signal time."; r.lines[5].pictures.pop();                                                                             // s6: not listed
    r.scenes[3].limits = []; r.scenes[2].limits = ["A new limit."];
    const kept = keepOtherScenes(before, draftFromLines(r), ["s3"]);
    assert.equal(kept.scenes[2].text, "A gut hormone rises after you eat a meal.");
    assert.deepEqual(kept.lines![2].pictures, [{ world: "inside-gut", subject: "" }, { world: "lab", subject: "" }]);
    assert.deepEqual(kept.scenes[2].limits, before.scenes[2].limits, "a listed scene keeps its limits");
    assert.deepEqual([kept.title, kept.rehook_scene, kept.scenes[5], kept.lines![5], kept.scenes[3]], [before.title, before.rehook_scene, before.scenes[5], before.lines![5], before.scenes[3]]);
    assert.deepEqual(kept.lines!.map(l => l.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(build.lineProblems(kept, raw), []);
    // 2026-12-15 review (M1) and the second writer batch: the rewording check compared `lines` and `audit` too, so no
    // rewording in the builder format could ever pass
    assert.deepEqual(rewriteProblems(before, kept, ["s3"]), [], "the kept rewording passes the rewording check");
  });
  await test("builder: the rewording check still refuses a changed line, picture or hook text outside the listed scenes", () => {
    const before = good(), reworded = () => { const r = builderShort(); r.lines[2].text = "A gut hormone rises after you eat a meal."; return draftFromLines(r); };
    const SAME = "a rewrite for the voice may only change the words of the listed scenes";
    assert.deepEqual(rewriteProblems(before, reworded(), ["s3"]), []);
    const text = reworded(); text.lines![5].text = "Slow meals give that signal time."; text.scenes[5].text = "Slow meals give that signal time.";
    assert.ok(rewriteProblems(before, text, ["s3"]).includes(SAME), "another scene's words");
    const line = reworded(); line.lines![5].text = "Slow meals give that signal time.";
    assert.ok(rewriteProblems(before, line, ["s3"]).includes(SAME), "another scene's line alone");
    const picture = reworded(); picture.lines![5].pictures = [{ world: "lab", subject: "" }];
    assert.ok(rewriteProblems(before, picture, ["s3"]).includes(SAME), "another scene's picture");
    const moved = reworded(); moved.lines![5].scene = "s7";
    assert.ok(rewriteProblems(before, moved, ["s3"]).includes(SAME), "a line moved to another scene");
    // the hook text follows scene 1 only: keepOtherScenes keeps it when scene 1 isn't listed
    const hooked = builderShort(); hooked.hook_text = "Hunger can feel"; hooked.lines[2].text = "A gut hormone rises after you eat a meal.";
    assert.equal(keepOtherScenes(before, draftFromLines(hooked), ["s3"]).hook_text, before.hook_text);
    assert.equal(keepOtherScenes(before, draftFromLines(hooked), ["s1", "s3"]).hook_text, "Hunger can feel");
  });
  await test("builder: a slot whose builder refused keeps its topic and writes a fresh script, never the same script again", () => {
    const s = (reason: string) => ({ status: "skipped", reason, steps: { script: {} } } as unknown as State);
    assert.equal(reuseOf(s("shots: builder: advice-time s8: the advice shot must last 4.55 to 6.5 s")), "topic");
    assert.equal(reuseOf(s("shots: after 3 fixes: shot a: look lasts 1.1 s")), "work", "the AI planner's path still keeps the script and voice");
    // only the music refused: the builder would make the same plans again, so its piece keeps the topic; the AI planner's keeps the work
    assert.equal(reuseOf(s(`shots: the music's peak check found no strong enough peak in 2 places (s4 word 2: too weak, s5 word 3: place refused). ${SAME_PLANS}`)), "topic");
    assert.equal(reuseOf(s("shots: the music's peak check found no strong enough peak in 2 places (s4 word 2: too weak, s5 word 3: place refused)")), "work");
  });

  // ---- the whole producer: a Short in the builder format needs no shot planner ----
  if (fixtures) await test("builder: a Short is written, checked by the kit before the voice, voiced and built with no shot planner call", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    const seen: string[][] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (/validate\.mjs$/.test(args[0] ?? "")) seen.push(args); return keep(cmd, args, o); };
    w.answer["flat-writer"] = (_o: unknown, task: any) => {
      assert.equal(task.input.format, "builder");
      assert.deepEqual(task.schema.properties.lines.items.properties.pictures.items.properties.world.enum, build.pictureWorlds(raw));
      // 2026-12-16: the advice scene in two shots, a window of calm words
      assert.ok(task.input.builder_rules.advice_scene.includes("then about 18 to 20 calm words in one or two sentences"), task.input.builder_rules.advice_scene);
      assert.ok(task.input.builder_rules.last_scene.includes("5 to 8 short words"), task.input.builder_rules.last_scene);
      assert.ok(task.input.builder_rules.warning_scene.startsWith("3.45 to 7.6 s: 14 to 21 words"), task.input.builder_rules.warning_scene);
      // a word minimum is no call for filler (2026-12-15, S11: a script of very short words was read too fast in every take)
      assert.ok(task.input.builder_rules.word_minimums.includes("one or two words over it is enough") && task.input.builder_rules.word_minimums.includes("never with small filler words"));
      assert.ok(Array.isArray(task.input.names_the_voice_can_say) && Array.isArray(task.input.names_reliable_in_speech), "the approved spoken names go to the writer");
      return { ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const draft = p.json("draft.json") as Draft, shots = p.json("shots.json") as Shots;
    assert.equal(draft.lines!.length, 10);
    assert.equal(w.counts["flat-shots"], undefined, "no shot planner call");
    assert.equal(w.counts["flat-writer"], 1);
    const before = seen.filter(a => a[2].endsWith("timing-est.json")), after = seen.filter(a => a[2].endsWith("timing.json"));
    assert.ok(before.length >= 1 && before.every(a => a[1].endsWith("script-try.json") && a[3].endsWith("shots-est.json")), "the kit checked a plan built on estimated times, before the voice");
    assert.ok(after.length >= 1 && after.every(a => a[3].endsWith("shots-try.json")), "and the plan built on the real word times, after it");
    assert.ok(w.counts.voice === 1 && seen.indexOf(before[0]) < seen.indexOf(after[0]));
    assert.deepEqual(kit.buildPlan(p.json("script.json"), p.json("timing.json"), clone(shots)).problems, []);
    assert.deepEqual((p.json("shots-pace.json") as any).refused, []);
    assert.equal((p.json("peak-check.json") as any).tried.at(-1).result, "ok");
  });
  // people (2026-12-21): the writer of a Short is offered the kit's poses, "" for none
  if (fixtures) await test("builder: the writer is offered poses, and a script with no person builds as before", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => {
      const pic = task.schema.properties.lines.items.properties.pictures.items;
      assert.deepEqual(pic.properties.pose.enum, ["", ...poses]);
      assert.ok(pic.required.includes("pose"), "strict: every picture names its pose, \"\" for none");
      return { ...posed(builderShort()), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const draft = p.json("draft.json") as Draft, shots = p.json("shots.json") as Shots;
    assert.deepEqual(draft.lines, good().lines, "no pose field is kept for a picture with no person");
    assert.ok(!shots.shots.some(x => x.part === "person"));
  });
  // a changed kit catalogue moves supported().hash, so every saved piece runs its shots step again: the builder makes the
  // same files with no AI call, so a piece already at its start limit goes on, and the start is given back
  if (fixtures) await test("builder: a shots re-run only because the catalogue hash moved spends no start, even at the limit", async () => {
    const { runSteps } = await import("../src/flat/state.js"), { steps } = await import("./flat-make-fixtures.js");
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const files = { ...p.state.steps.shots.out }, calls = p.state.calls, list = steps.slice(0, steps.findIndex((s: any) => s.name === "shots") + 1);
    p.state.starts.shots = fixtures.limits.starts; p.save();
    const was = w.deps.supported; w.deps.supported = () => ({ ...was(), hash: "a-moved-catalogue-hash" });
    for (const needs of ["claude", "voice", "claude"] as const) await runSteps(p, list, w.deps, needs);
    assert.ok(["made", "ready"].includes(p.state.status), String(p.state.reason));
    assert.deepEqual([p.state.starts.shots, p.state.calls, p.state.steps.shots.out], [fixtures.limits.starts, calls, files], "no start, no call, the same files");
  });
  if (fixtures) await test("builder: a line the person guard trips costs no writer retry, and the saved draft has no person there", async () => {
    for (const [text, picture, plain] of guarded) {
      const w = fixtures.world();
      builderOn(w, fixtures.limits);
      const { p } = fixtures.newPiece(w);
      let writes = 0;
      w.answer["flat-writer"] = (_o: unknown, task: any) => { writes++; return { ...guardedShort(text, picture), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) }; };
      await fixtures.runJob(w, "shots");
      assert.equal(p.state.status, "making", `${text}: ${p.state.reason}`);
      assert.equal(writes, 1, `${text}: one writer call`);
      assert.deepEqual((p.json("draft.json") as Draft).lines![5].pictures[0], plain, text);
      assert.ok(!(p.json("shots.json") as Shots).shots.some(x => x.part === "person"), text);
    }
  });
  if (fixtures) await test("builder: a script with a person builds a person shot", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => {
      const r = posed(builderShort()); r.lines[5].pictures = [{ world: "space", subject: "", pose: "waiting" }, { world: "path", subject: "", pose: "" }];
      return { ...r, settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const shots = p.json("shots.json") as Shots, person = shots.shots.filter(x => x.part === "person");
    assert.equal(person.length, 1);
    assert.equal(person[0].props.pose, "waiting");
    assert.deepEqual(kit.buildPlan(p.json("script.json"), p.json("timing.json"), clone(shots)).problems, []);
  });
  // warn-only (the owner, 2026-12-16): a look-only finding of the kit before the voice gets the writer's first try only;
  // after that the kit runs with --look warn and the draft goes on (the render records the finding as a warning)
  if (fixtures) await test("builder: a look-only finding before the voice gets the writer's first try only, then the draft goes on", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w), looks: string[] = [];
    w.tool.validate = (_p: unknown, a: string[]) => { const look = a[a.indexOf("--look") + 1]; if (a[2].endsWith("timing-est.json")) looks.push(look); return look === "block" ? 1 : undefined; };
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    assert.equal(w.counts["flat-writer"], 2, "one more try for the look finding, and no third");
    // the first try's checks (each plan it tries) in block mode, every later one in warn mode
    const first = looks.lastIndexOf("block");
    assert.ok(first >= 0 && looks.length > first + 1 && looks.slice(0, first + 1).every(x => x === "block") && looks.slice(first + 1).every(x => x === "warn"), looks.join());
  });
  if (fixtures) await test("builder: a script accepted before the voice is built after it at every deliverable pace, with each scene's own stray", async () => {
    // 2026-12-16: c02 and f09 passed before the voice and were refused after the stand-in voice at a pace the voice gate
    // accepts. The voice here reads the whole script at the gate's fastest and slowest pace, with the advice scene a further
    // 0.83 or 1.15 of that (SCENE_STRAY) and the last line at 1.22 at the slow end. The scripts are the fixture and the
    // shortest and longest advice scenes the check before the voice accepts, where a missed pace would show first
    const calm = (k: number) => { const x: string[] = Array.from({ length: k }, (_, i) => (i % 2 ? "words" : "calm")); x[0] = "Calm"; return `${x.join(" ")}.`; };
    const withCalm = (k?: number) => { const r = builderShort(); if (k) r.lines[8].text = calm(k); return r; };
    const passes = [...Array(30).keys()].map(k => k + 6).filter(k => !build.builderProblems(draftFromLines(withCalm(k)), raw, L).length);
    assert.ok(passes.length >= 8, passes.join(", "));
    for (const k of [undefined, passes[0], passes.at(-1)]) {
    const d0 = draftFromLines(withCalm(k)), band = build.paceBand(d0, 60), a = d0.scenes.findIndex(x => x.care === "advice"), n = d0.scenes.length;
    const reads: [string, number[]][] = [];
    for (const [name, base] of [["fast", band.fast], ["usual", 1], ["slow", band.slow]] as const)
      for (const stray of [0.83, 1, 1.15]) reads.push([`${k ?? "the fixture's"} calm words, ${name}, advice x${stray}`, d0.scenes.map((_, i) => (i === a ? base * stray : name === "slow" && i === n - 1 ? Math.max(base, build.SCENE_SLOW.last) : base))]);
    for (const [name, paces] of reads) {
      const w = fixtures.world();
      builderOn(w, fixtures.limits);
      const { p } = fixtures.newPiece(w);
      w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...withCalm(k), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
      w.tool.voice = (q: any) => {
        const said = q.json("timing.json"), est = build.estimateTiming(d0.scenes, paces, 60);
        assert.deepEqual(est.scenes.map(x => x.words.length), said.scenes.map((x: any) => x.words.length), "the estimate counts the voice's words");
        q.write("timing.json", { ...est, scenes: est.scenes.map((x, i) => ({ ...x, words: x.words.map((y, k) => ({ ...y, w: said.scenes[i].words[k].w })) })) });
      };
      await fixtures.runJob(w, "shots");
      assert.equal(p.state.status, "making", `${name}: ${p.state.reason}`);
      assert.deepEqual(kit.buildPlan(p.json("script.json"), p.json("timing.json"), clone(p.json("shots.json"))).problems, [], name);
      assert.equal(w.counts["flat-writer"], 1, `${name}: accepted before the voice at the first try`);
    }
    }
  });
  if (fixtures) await test("builder: a word the voice can't read is reworded in its own scene, and the rewording passes and reaches the fact check", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    const change = { scene: "s3", place: 3, word: "called", problem: "unknown word", rewrite: "Use a plain word." };
    // the draft's own tries hear nothing wrong, then the voice's check before the fact check asks for one scene
    w.tool.words = (_p: unknown, args: string[], n: number) => { const changes = n === 1 ? [change] : []; writeFileSync(join(args[args.indexOf("--work") + 1], "text_report.json"), JSON.stringify({ ok: !changes.length, changes })); return changes.length ? 2 : 0; };
    w.answer["flat-writer"] = (_o: unknown, task: any, n: number) => {
      const r = builderShort();
      if (n === 1) {
        assert.deepEqual(task.input.voice_changes, [change]);
        r.lines[2].text = "A gut hormone named GLP-1 rises after you eat a meal.";
        r.lines[5].pictures = [{ world: "lab", subject: "" }, { world: "space", subject: "clock" }];   // outside the listed scene: code puts it back
      }
      return { ...r, settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w, "script");
    assert.deepEqual([w.counts["flat-writer"], p.has("draft.json")], [2, true], `${p.state.status}: ${p.state.reason}`);
    const draft = p.json("draft.json") as Draft;
    assert.equal(draft.scenes[2].text, "A gut hormone named GLP-1 rises after you eat a meal.");
    assert.deepEqual(draft.lines![5].pictures, builderShort().lines[5].pictures);
    assert.equal(w.counts["flat-fact-check"], 1);
  });
  if (fixtures) await test("builder: when the music refuses a peak, even for a level away from it, the next plan's peak is tried", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    let checks = 0;
    w.tool.peak = () => (checks++ === 0 ? 5 : undefined);   // exit 5: a music level fails away from the peak
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const tried = (p.json("peak-check.json") as any).tried, shots = p.json("shots.json") as Shots;
    assert.deepEqual([tried[0].result, tried[0].exit, tried.at(-1).result], ["stopped", 5, "ok"]);
    assert.ok(tried[0].scene !== tried.at(-1).scene || tried[0].at !== tried.at(-1).at, "another place for the peak");
    assert.deepEqual([shots.peak.scene, shots.peak.at], [tried.at(-1).scene, tried.at(-1).at]);
    assert.equal(w.counts["flat-shots"], undefined);
  });
  /** the fixture with an oxygen molecule on its fifth line */
  const oxygen = () => { const r = builderShort(); r.lines[4].text = "Your body also uses the oxygen you breathe in all day."; r.lines[4].pictures = [{ world: "organ-space", subject: "oxygen" }, { world: "lab", subject: "" }]; return r; };
  await test("builder: plain pictures take the molecules' place, and nothing else changes", () => {
    const d = draftFromLines(oxygen()), all = build.plainMolecules(d, raw, true)!;
    assert.ok(all, "swapped");
    assert.ok(!all.lines!.some(l => l.pictures.some(p => p.subject === "oxygen")));
    assert.deepEqual(all.scenes, d.scenes, "the words and the limits stay");
    all.lines!.forEach((l, i) => l.pictures.forEach((p, j) => { if (d.lines![i].pictures[j].subject !== "oxygen") assert.deepEqual(p, d.lines![i].pictures[j]); }));
    assert.equal(build.plainMolecules(good(), raw, true), undefined, "none to swap");
    const bare = { ...d, scenes: d.scenes.map(s => ({ ...s, limits: [] })) };
    assert.equal(build.plainMolecules(bare, raw, false), undefined, "with no limits anywhere only `all` swaps");
    assert.ok(build.plainMolecules(bare, raw, true));
  });
  await test("builder: only a refusal molecules can cause is one their plain pictures may answer", () => {
    const at = "the visuals kit, with the voice's pace estimated";
    for (const x of [`${at}: scale-note: molecules show without a note`, `${at} and the fastest read the voice step accepts: limits s3: at a fast read the on-screen limit text that comes in at 12.4 s is fully bright`, `${at}: molecule-overlap: two molecules touch`, `${at} and the fastest read the voice step accepts: limits: at a fast read the on-screen limit text that comes in at 4.1 s is fully bright`]) assert.ok(NOTE_FAULT.test(x), x);
    for (const x of [`${at}: scene s8: it says the action word 'walk'`, `${at}: reward: shot p: the last line's own subject`, "finding f1 needs one answer in \"settled\"", "line 1: scale-note: "]) assert.ok(!NOTE_FAULT.test(x), x);
  });
  if (fixtures) for (const [name, fault, done] of [["only the molecules' notes stop it", "scale-note: molecules show without a 'not to scale' note", true], ["anything else stops it", "motion: nothing moves", false]] as const) await test(`builder: after the writer's last fix, plain pictures are tried when ${name}`, async () => {
    const w = fixtures.world();
    builderOn(w, { ...fixtures.limits, scriptFixes: 0 });
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...oxygen(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.tool.validate = (_p: unknown, a: string[]) => (readFileSync(a[3], "utf8").includes('"oxygen"') ? 1 : 0);
    const real = w.deps.exec;
    w.deps.exec = async (c: any, a: any, o: any) => { const r = await real(c, a, o); if (/validate\.mjs$/.test(a[0] ?? "") && r.code) r.out = Buffer.from(r.out.toString().replace("shot a1: the kit refused it", fault)); return r; };
    await fixtures.runJob(w, "script");
    assert.equal(w.counts["flat-writer"], 3, `the writer's own tries come first: ${p.state.reason}`);
    assert.equal(p.has("draft.json"), done, String(p.state.reason));
    if (done) assert.ok(!JSON.stringify((p.json("draft.json") as Draft).lines).includes("oxygen\"")); else assert.equal(p.state.status, "skipped");
  });
  if (fixtures) await test("builder: a script the kit refuses before the voice goes back to the writer with the reason, and no voice is paid for", async () => {
    const w = fixtures.world();
    builderOn(w, { ...fixtures.limits, scriptFixes: 0 });
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.tool.validate = () => 1;
    await fixtures.runJob(w);
    assert.equal(p.state.status, "skipped");
    assert.match(p.state.reason ?? "", /^script: after 2 fixes: the visuals kit, with the voice's pace estimated: /);
    assert.equal(w.counts.voice, undefined);
    assert.equal(w.counts["flat-writer"], 3);
    assert.match(JSON.stringify(w.tasks.filter((t: any) => t.name === "flat-writer")[1].input.problems_to_fix), /the visuals kit, with the voice's pace estimated/);
  });
  if (fixtures) await test("builder: a script that breaks a bound is refused in the writer's own tries, with the rule, before the kit or the voice run", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    const validated: number[] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (/validate\.mjs$/.test(args[0] ?? "")) validated.push(JSON.parse(readFileSync(args[1], "utf8")).scenes.at(-1).text.split(" ").length); return keep(cmd, args, o); };
    w.answer["flat-writer"] = (_o: unknown, task: any, n: number) => {
      const r = builderShort();
      // the advice line alone, before a last line too long to stay on its shot: no legal advice shot
      if (n === 0) { r.lines.splice(8, 1); r.lines[8].n = 9; r.lines[8].text = "Hunger is a long and patient conversation between your gut and your brain, every single day."; r.audit.sentences = 9; }
      else assert.match(JSON.stringify(task.input.problems_to_fix), /advice-time s8: the advice scene is the advice shot \(4\.55 to 6\.5 s\) alone, or that shot and then a calm shot/);
      return { ...r, settled: [] };
    };
    await fixtures.runJob(w, "script");
    assert.deepEqual([w.counts["flat-writer"], p.has("draft.json")], [2, true], `${p.state.status}: ${p.state.reason}`);
    assert.deepEqual(validated, [12, 12, 12], "the kit saw only the script that kept the bounds (a 12-word last line, not the 16-word one), once at each pace");
    // why the first try was refused is saved beside it
    const dir = join(p.path("script"), readdirSync(p.path("script"))[0], "draft-0");
    assert.match(JSON.parse(readFileSync(join(dir, "try-0-refused.json"), "utf8")).join("\n"), /advice-time s8: the advice scene is the advice shot \(4\.55 to 6\.5 s\) alone, or that shot and then a calm shot/);
    assert.ok(existsSync(join(dir, "try-1.json")) && !existsSync(join(dir, "try-1-refused.json")), "the accepted try has no refusal file");
  });
  if (fixtures) await test("builder: a word the voice can't read on the last try never switches off the kit's check before the voice", async () => {
    // 2026-12-15 review (S2) and the second writer batch: the last draft try had only a problem a later step also handles,
    // so it went on with no kit check at all
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    const change = { scene: "s3", place: 3, word: "called", problem: "unknown word", rewrite: "Use a plain word." };
    w.tool.words = (_p: unknown, args: string[]) => { writeFileSync(join(args[args.indexOf("--work") + 1], "text_report.json"), JSON.stringify({ ok: false, changes: [change] })); return 2; };
    w.tool.validate = () => 1;
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    await fixtures.runJob(w, "script");
    assert.equal(p.state.status, "skipped");
    assert.match(p.state.reason ?? "", /the visuals kit, with the voice's pace estimated: /);
    assert.deepEqual([w.counts["flat-writer"], w.counts.voice, w.counts["flat-fact-check"]], [3, undefined, undefined]);
  });
  // the owner, 2026-12-25 ("just warn"): a peak that is only too weak warns, on the builder's plans as well
  for (const [name, problems, code, books] of [
    ["only too weak at every peak: the first such plan is used with a warning", ["peak too weak on a phone"], 4, true],
    ["too weak with another level fault still stops", ["peak too weak on a phone", "music too close to the voice"], 4, false],
    ["a refused place never counts as only too weak", ["peak too weak on a phone"], 3, false],
  ] as const) if (fixtures) await test(`builder: ${name}`, async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.tool.peak = (q: any) => { q.write("peak-report.json", { ok: false, problems }); return code; };
    await fixtures.runJob(w, "shots");
    const music = (p.state.warnings ?? []).filter((x: string) => x.startsWith("music: "));
    if (!books) { assert.equal(p.state.status, "skipped"); assert.match(p.state.reason ?? "", /found no strong enough peak/); assert.equal(music.length, 0); return; }
    assert.notEqual(p.state.status, "skipped", String(p.state.reason));
    const r = p.json("peak-check.json"), used = r.tried.find((x: any) => x.result === "too weak");
    assert.equal(r.note, "no strong enough peak: the first place where a weak peak is the only fault is used");
    assert.deepEqual(p.json("shots.json").peak, { scene: used.scene, at: used.at });
    assert.equal(music.length, 1, JSON.stringify(p.state.warnings));
  });
  if (fixtures) await test("builder: when the kit accepts a plan and only the music refuses every peak, the stop names the music, and the next attempt keeps the topic and writes a fresh script", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.tool.peak = () => 3;   // every place for the peak is refused
    await fixtures.runJob(w);
    assert.equal(p.state.status, "skipped");
    assert.match(p.state.reason ?? "", /^shots: the music's peak check found no strong enough peak in \d+ places \(s\d+ word \d+: place refused/);
    assert.ok(!/builder:/.test(p.state.reason ?? ""));
    // 2026-12-15: the same script and voice build the same plans, and the mixer answered the same for them under the next
    // attempts' ids, so keeping the work would only repeat this stop
    assert.ok((p.state.reason ?? "").endsWith(SAME_PLANS));
    assert.equal(reuseOf(p.state), "topic");
    assert.equal(w.counts["flat-shots"], undefined);
  });
  if (fixtures) await test("builder: before the voice the kit never sees a plan the build's own filter refuses", async () => {
    const w = fixtures.world();
    builderOn(w, { ...fixtures.limits, foreshadowShots: 0 });   // every plan with a foreshadow shot now breaks an edit rule, and no shot rule
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    const marked: number[] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (/validate\.mjs$/.test(args[0] ?? "") && args[2].endsWith("timing-est.json")) marked.push(JSON.parse(readFileSync(args[3], "utf8")).shots.filter((x: any) => x.props?.foreshadow === true).length); return keep(cmd, args, o); };
    await fixtures.runJob(w, "script");
    assert.ok(p.has("draft.json"), `${p.state.status}: ${p.state.reason}`);
    const d = p.json("draft.json") as Draft, first = build.builderPlans(d, build.estimateTiming(d.scenes, 1, 60), raw, L, []).plans[0].shots;
    assert.ok(first.shots.some(x => x.props.foreshadow === true), "the builder's first plan has a foreshadow shot");
    assert.ok(marked.length >= 3 && marked.every(n => n === 0), `the kit was asked about plans with ${marked.join(", ")} foreshadow shots`);
  });
  if (fixtures) await test("builder: after the voice a built plan that breaks an edit rule is left out before the kit, and the next plan is built", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    // the voice at the estimate's own pace, where the builder's first plan has a foreshadow shot and its second has none
    w.tool.voice = (_p: unknown, args: string[]) => { const script = JSON.parse(readFileSync(args[args.indexOf("--script") + 1], "utf8")); writeFileSync(args[args.indexOf("--timing") + 1], JSON.stringify(build.estimateTiming(script.scenes, 1, 60))); };
    await fixtures.runJob(w, "voice");
    // from here every plan with a foreshadow shot breaks an edit rule. The shot rules alone still accept it
    w.deps = { ...w.deps, limits: { ...w.deps.limits, foreshadowShots: 0 } };
    const marked: number[] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (/validate\.mjs$/.test(args[0] ?? "") && args[2].endsWith("timing.json")) marked.push(JSON.parse(readFileSync(args[3], "utf8")).shots.filter((x: any) => x.props?.foreshadow === true).length); return keep(cmd, args, o); };
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const d = p.json("draft.json") as Draft, t = p.json("timing.json") as Timing, first = build.builderPlans(d, t, raw, L, p.has("recent-in.json") ? p.json("recent-in.json") : []).plans[0].shots;
    assert.ok(first.shots.some(x => x.props.foreshadow === true), "the builder's first plan has a foreshadow shot");
    assert.deepEqual(shotProblems(first, d, t, catalogue, L.short.format), [], "which the shot rules alone accept");
    assert.match((p.json("shots-pace.json") as any).refused[0], /there are 1 foreshadow shots, and the most is 0/);
    assert.ok((p.json("shots.json") as Shots).shots.every(x => x.props.foreshadow !== true), "the plan that was taken has none");
    assert.ok(marked.length >= 1 && marked.every(n => n === 0), "and the kit was never asked about the refused plan");
  });
  if (fixtures) await test("builder: after the voice, a plan whose end stands still is built again with another camera move for its last shot", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.tool.voice = (_p: unknown, args: string[]) => { const script = JSON.parse(readFileSync(args[args.indexOf("--script") + 1], "utf8")); writeFileSync(args[args.indexOf("--timing") + 1], JSON.stringify(build.estimateTiming(script.scenes, 1, 60))); };
    await fixtures.runJob(w, "voice");
    const d = p.json("draft.json") as Draft, t = p.json("timing.json") as Timing, plans = build.builderPlans(d, t, raw, L, p.has("recent-in.json") ? p.json("recent-in.json") : []).plans.map(x => JSON.stringify(x.shots.shots));
    // from here the kit refuses every plan as the builder made it: only the end of the video stands still
    const asked: string[] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => {
      if (/validate\.mjs$/.test(args[0] ?? "") && args[2].endsWith("timing.json")) { const shots = JSON.stringify(JSON.parse(readFileSync(args[3], "utf8")).shots); asked.push(shots); if (plans.includes(shots)) return { code: 1, out: Buffer.from(`PROBLEM change: nothing useful changes from ${(t.duration - 2.2).toFixed(1)} to ${(t.duration - 0.13).toFixed(1)} s (1 frames, from ${(t.duration - 2.2).toFixed(2)} s)\n1 problems`), err: "" }; }
      return keep(cmd, args, o);
    };
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const now = p.json("shots.json") as Shots, first = JSON.parse(plans[0]) as Shots["shots"];
    assert.equal(JSON.stringify(now.shots.slice(0, -1)), JSON.stringify(first.slice(0, -1)), "the first plan, but for its last shot");
    assert.notEqual(now.shots.at(-1)!.props.camera, first.at(-1)!.props.camera);
    assert.deepEqual(asked.slice(0, 2), [plans[0], JSON.stringify(now.shots)], "the kit saw the plan as built, then the one it accepted");
    assert.match((p.json("shots-pace.json") as any).built.join("\n"), /the last shot's camera move is /);
  });
  // ---- a render the pixel check refuses ----
  await test("builder: the render's refusal is read from what it printed, and mapped to the shots on screen at that second", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), s = build.builderPlans(d, t, raw, L).plans[0].shots, times = shotTimes(s, t);
    // 2026-12-16, a local run: the kit's own lines
    assert.deepEqual(renderRefusal("ok: 14 shots\nFAILED a pop\nPROBLEM pixel-pop: 18 patches flash for one frame, near 80, 1680 (1 frames, from 5.33 s)\n"), [{ at: 5.33, until: 5.347, why: "pixel-pop: 18 patches flash for one frame, near 80, 1680 (1 frames, from 5.33 s)" }]);
    // every refused second of one render, once each (2026-12-16 review: only the first was kept)
    assert.deepEqual(renderRefusal("FAILED a pop\nPROBLEM pixel-pop: 2 patches jump in one frame, near 440, 840 (1 frames, from 17.05 s)\nPROBLEM pixel-pop: again (1 frames, from 19 s)\nPROBLEM pixel-pop: more (2 frames, from 19 s)")?.map(x => x.at), [17.05, 19], "every refused frame");
    // a crash, a refusal with no time, or a check that isn't a pixel check is not one of these, and neither is a refusal
    // with a pixel line beside another check's line: another plan answers only part of it
    for (const other of ["", "FAILED page.goto: Timeout 30000ms exceeded", "Error: Cannot find module", "PROBLEM pixel-pop: something with no time", "PROBLEM change: nothing useful changes from 10.0 to 12.3 s (1 frames, from 10.00 s)",
      "FAILED a pop\nPROBLEM pixel-pop: 18 patches flash for one frame (1 frames, from 5.33 s)\nPROBLEM change: nothing useful changes from 10.0 to 12.3 s (1 frames, from 10.00 s)",
      "PROBLEM pixel-pop: 18 patches flash for one frame (1 frames, from 5.33 s)\nPROBLEM pixel-pop: something with no time"]) assert.equal(renderRefusal(other), undefined, other);
    // in the middle of a shot: that shot alone. Within RENDER_FAULT_NEAR of a cut: the shots on both sides
    const k = times.findIndex(x => x.end - x.start > 2 * RENDER_FAULT_NEAR + 0.2 && x.start > 0), mid = (times[k].start + times[k].end) / 2;
    assert.ok(k > 0);
    assert.deepEqual(onScreen(s, t, mid).map(x => x.id), [s.shots[k].id]);
    assert.deepEqual(onScreen(s, t, times[k].start + 0.1).map(x => x.id), [s.shots[k - 1].id, s.shots[k].id]);
    assert.equal(RENDER_FAULT_NEAR, 0.5);
    // a whole-video line spans its whole stretch (2026-12-16 review: pixel-dull was mapped to half a second round its start)
    const dull = renderRefusal(`PROBLEM pixel-dull: no clear change for 4.0 s (240 frames, from ${times[1].start.toFixed(2)} s)`)!;
    assert.deepEqual(dull.map(x => [x.at, x.until]), [[Number(times[1].start.toFixed(2)), +(Number(times[1].start.toFixed(2)) + 4).toFixed(3)]]);
    const spanned = onScreen(s, t, dull[0].at, dull[0].until).map(x => x.id);
    assert.deepEqual(spanned, s.shots.filter((_, i) => times[i].start < dull[0].until + RENDER_FAULT_NEAR && times[i].end > dull[0].at - RENDER_FAULT_NEAR).map(x => x.id));
    assert.ok(spanned.length > onScreen(s, t, dull[0].at).length, "more shots than the half second round its start");
  });
  await test("builder: the kit prints its other checks' lines before its whole-video pixel lines, as the render repair's guard needs", () => {
    // renderRefusal takes the repair only when every printed PROBLEM line is a pixel line; the kit prints at most 30, so
    // a line of another check must come first. This pins the order in the kit's own render.mjs and validate.mjs
    const src = readFileSync(join(ROOT, "src/flat/kit/render.mjs"), "utf8"), at = (x: string) => { const i = src.indexOf(x); assert.ok(i >= 0, x); return i; };
    assert.ok(at("bad.push(...counted.problems)") < at("const whole = wholeVideo(") && at("bad.push(...filmProblems(film)") < at("const whole = wholeVideo(") && at("bad.push(...paletteProblems(palette)") < at("const whole = wholeVideo("));
    assert.ok(/for \(const p of list\.slice\(0, 30\)\) console\.error\("PROBLEM " \+ p\)/.test(src), "the kit prints its first 30 problems");
    assert.ok(readFileSync(join(ROOT, "src/flat/kit/validate.mjs"), "utf8").includes("export const say = p => `${p.id}: ${p.msg} (${p.frames} frames, from ${(p.first / 60).toFixed(2)} s)`;"), "the line format renderRefusal reads");
  });
  /** a builder piece made up to its post text, with its plans, and a render that refuses what `refuses` says */
  const upToRender = async (refuses: (shots: Shots, t: Timing, plans: Shots[]) => number | number[] | undefined, extra = "") => {
    const w = fixtures!.world();
    builderOn(w, fixtures!.limits);
    const { p } = fixtures!.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.tool.voice = (_p: unknown, args: string[]) => { const script = JSON.parse(readFileSync(args[args.indexOf("--script") + 1], "utf8")); writeFileSync(args[args.indexOf("--timing") + 1], JSON.stringify(build.estimateTiming(script.scenes, 1, 60))); };
    w.answer["flat-post"] = (o: any) => { o.cover.shot = "a"; };   // the fixture's cover names a shot of its stand-in plan
    await fixtures!.runJob(w, "post");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const d = p.json("draft.json") as Draft, t = p.json("timing.json") as Timing, plans = build.builderPlans(d, t, raw, L, p.has("recent-in.json") ? p.json("recent-in.json") : []).plans.map(x => x.shots);
    const rendered: Shots[] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => {
      if (/render\.mjs$/.test(args[0] ?? "")) {
        const shots = JSON.parse(readFileSync(args[3], "utf8")) as Shots, at = refuses(shots, t, plans);
        rendered.push(shots);
        if (at !== undefined) return { code: 1, out: Buffer.from("ok: the plan checks pass\n"), err: `FAILED a pop\n${[at].flat().map(x => `PROBLEM pixel-pop: 18 patches flash for one frame, near 80, 1680 (1 frames, from ${x.toFixed(2)} s)\n`).join("")}${extra}` };
      }
      return keep(cmd, args, o);
    };
    return { w, p, d, t, plans, rendered };
  };
  const shows = (s: Shots, t: Timing, at: number) => JSON.stringify(onScreen(s, t, at).map(({ id: _id, ...x }) => x));
  /** a second of the video where one of the builder's later plans shows something else than its first plan */
  const differsAt = (plans: Shots[], t: Timing) => { for (let at = 0.5; at < t.duration - 0.5; at += 0.25) if (plans.some(x => shows(x, t, at) !== shows(plans[0], t, at))) return at; return undefined; };
  /** and one where every plan shows the same */
  const sameAt = (plans: Shots[], t: Timing) => { for (let at = 0.5; at < t.duration - 0.5; at += 0.25) if (plans.every(x => shows(x, t, at) === shows(plans[0], t, at))) return at; return undefined; };
  if (fixtures) await test("builder: a render the pixel check refuses is built again from the builder's next plan that differs at that second, and that plan is rendered", async () => {
    // 2026-12-16, a local run: 6 of 7 renders were refused by pixel-pop, and each slot's next attempt rebuilt the same plan
    let at = -1;
    const { w, p, t, plans, rendered } = await upToRender((shots, tm, all) => { if (at < 0) at = differsAt(all, tm) ?? -2; return at >= 0 && shows(shots, tm, at) === shows(all[0], tm, at) ? at : undefined; });
    await fixtures.runJob(w);
    assert.ok(at >= 0, "the fixture's plans differ somewhere");
    assert.ok(["made", "ready"].includes(p.state.status), `${p.state.status}: ${p.state.reason}`);
    const faults = p.json("render-faults.json") as any[], now = p.json("shots.json") as Shots;
    assert.equal(faults.length, 1);
    assert.deepEqual([faults[0].at, JSON.stringify(faults[0].plan.shots), faults[0].shots], [Number(at.toFixed(2)), JSON.stringify(plans[0].shots), onScreen(plans[0], t, at).map(x => x.id)], "the refused plan is kept, with its second and the shots on screen then");
    assert.notEqual(shows(now, t, at), shows(plans[0], t, at), "the plan that was rendered shows something else there");
    assert.equal(JSON.stringify(now.shots), JSON.stringify(plans.find(x => shows(x, t, at) !== shows(plans[0], t, at))!.shots), "and it is the builder's next such plan, in the builder's own order");
    assert.equal(JSON.stringify(rendered[0].shots), JSON.stringify(plans[0].shots));
    assert.equal(rendered.length, 2, "the refused plan once and the new plan once: the step's second start renders nothing");
    assert.equal(JSON.stringify(rendered[1].shots), JSON.stringify(now.shots));
    assert.ok((p.state.notes ?? []).some((x: string) => x.startsWith("the render's pixel check refused the plan at")), JSON.stringify(p.state.notes));
    assert.ok(p.state.starts.render <= 2, `${p.state.starts.render} render starts`);
    // the cost the docs state: the post text names a cover shot from shots.json, so the new plan writes it once more
    assert.equal(w.counts["flat-post"], 2, "one more post text call, and only one");
    assert.equal(p.state.starts.post, 2);
  });
  if (fixtures) await test("builder: when no plan differs where the render refused, the piece stops after one render and its slot keeps the topic and writes a fresh script", async () => {
    let at = -1;
    const { w, p, rendered } = await upToRender((_s, tm, all) => { if (at < 0) at = sameAt(all, tm) ?? -2; return at >= 0 ? at : undefined; });
    await fixtures.runJob(w);
    assert.ok(at >= 0);
    assert.equal(p.state.status, "skipped");
    assert.match(String(p.state.reason), /^render: builder: the render's pixel check refused shots? [a-z0-9]+( and [a-z0-9]+)* at [\d.]+ s \(pixel-pop: 18 patches flash for one frame.*, and none of the \d+ plans this script and voice build shows anything else there\. The builder makes the same plans from the same script and voice, so the next attempt keeps only the topic$/);
    assert.equal(rendered.length, 1, "it is never rendered again");
    assert.equal(reuseOf(p.state as State), "topic");
    assert.equal((p.json("render-faults.json") as any[]).length, 1);
  });
  if (fixtures) await test("builder: a render that refuses every plan can't loop: each plan is rendered once at most, then the slot writes a fresh script", async () => {
    let at = -1;
    const { w, p, plans, rendered } = await upToRender((_s, tm, all) => { if (at < 0) at = differsAt(all, tm) ?? -2; return at >= 0 ? at : undefined; });
    await fixtures.runJob(w);
    assert.equal(p.state.status, "skipped");
    assert.match(String(p.state.reason), /^render: builder: the render's pixel check refused .*The builder makes the same plans from the same script and voice, so the next attempt keeps only the topic$/);
    assert.ok(rendered.length >= 2 && rendered.length <= plans.length, `${rendered.length} renders for ${plans.length} plans`);
    assert.equal(new Set(rendered.map(x => JSON.stringify(x.shots))).size, rendered.length, "no plan was rendered twice");
    assert.equal((p.json("render-faults.json") as any[]).length, rendered.length);
    assert.equal(reuseOf(p.state as State), "topic");
    assert.equal(p.state.starts.render, 1, "all in one start of the render step");
  });
  if (fixtures) await test("builder: a render that fails with no pixel line still stops the piece as before", async () => {
    const { w, p, rendered } = await upToRender(() => undefined);
    const keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => (/render\.mjs$/.test(args[0] ?? "") ? { code: 1, out: Buffer.alloc(0), err: "FAILED page.goto: Timeout 30000ms exceeded\n" } : keep(cmd, args, o));
    await fixtures.runJob(w);
    assert.deepEqual([p.state.status, p.state.reason], ["skipped", "render: render failed (exit 1)"]);
    assert.ok(!p.has("render-faults.json") && rendered.length === 0);
    assert.equal(reuseOf(p.state as State), "work", "the script and the voice are kept, as before");
  });
  if (fixtures) await test("builder: a render refused at two seconds keeps both, and the plan rendered next differs at each of them", async () => {
    // 2026-12-16 review: only the first pixel second of a refusal was kept, so the next plan could show the same at the second
    let secs: number[] = [];
    const { w, p, t, plans, rendered } = await upToRender((shots, tm, all) => {
      if (!secs.length) {
        // two seconds where some later plan differs from the first at both
        const cand: number[] = []; for (let at = 0.5; at < tm.duration - 0.5; at += 0.25) cand.push(at);
        const pick = all.slice(1).map(x => cand.filter(at => shows(x, tm, at) !== shows(all[0], tm, at))).find(l => l.length >= 2 && l.at(-1)! - l[0] > 2 * RENDER_FAULT_NEAR);
        secs = pick ? [pick[0], pick.at(-1)!] : [-1];
      }
      return secs[0] >= 0 && secs.some(at => shows(shots, tm, at) === shows(all[0], tm, at)) ? secs : undefined;
    });
    await fixtures.runJob(w);
    assert.ok(secs[0] >= 0, "the fixture's plans differ at two seconds apart");
    assert.ok(["made", "ready"].includes(p.state.status), `${p.state.status}: ${p.state.reason}`);
    const faults = p.json("render-faults.json") as any[], now = p.json("shots.json") as Shots;
    assert.deepEqual(faults.map(f => f.at), secs.map(x => Number(x.toFixed(2))), "both seconds of the one render are kept");
    assert.ok(faults.every(f => JSON.stringify(f.plan.shots) === JSON.stringify(plans[0].shots)));
    for (const at of secs) assert.notEqual(shows(now, t, at), shows(plans[0], t, at), `the plan rendered next shows something else at ${at} s`);
    assert.equal(rendered.length, 2);
  });
  if (fixtures) await test("builder: a render refused at a pixel second and by another check stops the piece as before, with no other plan tried", async () => {
    let at = -1;
    const { w, p, rendered } = await upToRender((_s, tm, all) => { if (at < 0) at = differsAt(all, tm) ?? -2; return at >= 0 ? at : undefined; }, "PROBLEM change: nothing useful changes from 10.0 to 12.3 s (1 frames, from 10.00 s)\n");
    await fixtures.runJob(w);
    assert.ok(at >= 0);
    assert.equal(p.state.status, "skipped");
    assert.equal(rendered.length, 1, "rendered once, never rebuilt");
    assert.ok(!p.has("render-faults.json"), "no plan is left out");
    assert.equal(reuseOf(p.state as State), "work", "the script and the voice are kept, as for any other render failure");
  });
  if (fixtures) await test("builder: a render fault found on another script or voice leaves no plan out", async () => {
    const { w, p, t, plans, rendered } = await upToRender(() => undefined);
    const at = differsAt(plans, t)!;
    p.write("render-faults.json", [{ basis: "of-an-earlier-voice", at, why: "pixel-pop: old", shots: onScreen(plans[0], t, at).map(x => x.id), plan: plans[0] }]);
    await fixtures.runJob(w);
    assert.ok(["made", "ready"].includes(p.state.status), `${p.state.status}: ${p.state.reason}`);
    assert.ok(rendered.length >= 1 && rendered.every(x => JSON.stringify(x.shots) === JSON.stringify(plans[0].shots)), "the builder's first plan is still the one rendered");
  });
  if (fixtures) await test("builder: a script the kit refuses only at the fastest read the voice step accepts goes back to the writer, with no grace and no paid voice", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    let voiced = 0;
    w.tool.voice = (_p: unknown, args: string[]) => { voiced++; const script = JSON.parse(readFileSync(args[args.indexOf("--script") + 1], "utf8")); writeFileSync(args[args.indexOf("--timing") + 1], JSON.stringify(build.estimateTiming(script.scenes, 1, 60))); };
    // before the voice the kit refuses every plan at exactly the fastest read of this script's own band, and nowhere else
    const keep = w.deps.exec, no = "PROBLEM advice: fully bright for only 3.48 s, and it needs 3.5 s on screen before the video ends or the next shot", asked = new Set<number>();
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => {
      if (/validate\.mjs$/.test(args[0] ?? "") && args[2].endsWith("timing-est.json")) {
        const script = JSON.parse(readFileSync(args[1], "utf8")), t = JSON.parse(readFileSync(args[2], "utf8")) as Timing;
        asked.add(t.duration);
        if (Math.abs(t.duration - build.readTiming(script, "fast", 60).duration) < 0.005) return { code: 1, out: Buffer.from(`${no}\n`), err: "" };
      }
      return keep(cmd, args, o);
    };
    await fixtures.runJob(w, "voice");
    assert.equal(p.state.status, "skipped", String(p.state.reason));
    assert.match(String(p.state.reason), /^script: .*the fastest read the voice step accepts: advice s8: at a fast read the advice line is fully bright on screen for 3\.48 s/);
    assert.equal(voiced, 0, "the voice was never paid for");
    const d = good();
    assert.deepEqual([...asked].sort(), [build.readTiming(d, "usual", 60).duration, build.readTiming(d, "fast", 60).duration].sort(), "the usual pace and the fast read only: nothing half way back");
    assert.ok(!p.has("grace-try.json"));
  });
  const never: [string, { code: number; err: string; timedOut?: boolean }][] = [["it was called wrongly (exit 2)", { code: 2, err: "use: validate.mjs script.json timing.json shots.json --recent recent.json" }], ["its browser crashed", { code: 1, err: "FAILED page.goto: Timeout 30000ms exceeded" }],
    ["it ran out of time", { code: 1, err: "", timedOut: true }], ["it stopped with no problem list", { code: 1, err: "Error: Cannot find module" }]];
  for (const [name, ran] of never) if (fixtures) await test(`builder: before the voice, a validator that never finished (${name}) pauses the step and spends no writer try`, async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    let down = true, calls = 0; const keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (down && /validate\.mjs$/.test(args[0] ?? "")) { calls++; return { ...ran, out: Buffer.from("") }; } return keep(cmd, args, o); };
    await fixtures.runJob(w, "script");
    assert.deepEqual([p.state.status, p.state.reason, p.state.step], ["paused", "tool", "script"]);
    assert.deepEqual([w.counts["flat-writer"], w.counts.voice, calls], [1, undefined, 2], "one writer call, no voice, and the validator was run once more before the pause");
    const dir = join(p.path("script"), readdirSync(p.path("script"))[0], "draft-0");
    assert.ok(existsSync(join(dir, "try-0.json")) && !existsSync(join(dir, "try-0-refused.json")), "the try is kept, and nothing is held against it");
    assert.ok(p.has("logs/validate-down.txt"), "what the validator printed stays in the piece's private folder");
    assert.equal(p.state.starts.script, 1, "the start stays counted, so a check that never finishes can't pause the piece for ever");
    // the next run checks the same try again, with no new writer call
    down = false; p.state.status = "making"; p.save();
    await fixtures.runJob(w, "script");
    assert.deepEqual([p.has("draft.json"), w.counts["flat-writer"]], [true, 1], `${p.state.status}: ${p.state.reason}`);
  });
  if (fixtures) await test("builder: after the voice, a validator that never finished pauses the build, and the script and the paid voice stay", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    let down = true; const keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => (down && /validate\.mjs$/.test(args[0] ?? "") && args[2].endsWith("timing.json") ? { code: 1, out: Buffer.from(""), err: "FAILED browserType.launch: the browser closed" } : keep(cmd, args, o));
    await fixtures.runJob(w, "shots");
    assert.deepEqual([p.state.status, p.state.reason, p.state.step], ["paused", "tool", "shots"]);
    down = false; p.state.status = "making"; p.save();
    await fixtures.runJob(w, "shots");
    assert.deepEqual([p.has("shots.json"), w.counts["flat-writer"], w.counts.voice], [true, 1, 1], `${p.state.status}: ${p.state.reason}`);
  });
  // ---- the whole producer with the builder on, to the final checks and through their one fix round ----
  const anatomyMust = (o: any, t: any) => { o.issues = [{ at: 9.5, frame: t.input.frames.at(-1), line: "airway", severity: "must", problem: "An airway runs below the lungs into a fork.", fix: "Show the windpipe above the lungs.", target: "shots" }]; o.checklist.find((c: any) => c.line === "airway").result = "fail"; };
  const writes = (w: any) => {
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    w.answer["flat-post"] = (o: any) => { o.cover.shot = "a"; };   // the fixture's cover names a shot of its stand-in plan
  };
  if (fixtures) await test("builder: a Short goes through the final checks to ready with no shot planner call", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    await fixtures.runJob(w);
    assert.equal(p.state.status, "ready", String(p.state.reason));
    assert.deepEqual([w.counts["flat-shots"], p.state.fixRound, w.counts.render], [undefined, 0, 1]);
    // the safety shots are all there, whole
    const shots = p.json("shots.json") as Shots;
    assert.deepEqual(shots.shots.filter(x => x.part === "advice").map(x => x.props.text), [ADVICE]);
  });
  if (fixtures) await test("builder: a fault the final checks find in the shots goes to the builder's next plan, never to the shot planner", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    let seen = 0;
    w.answer["flat-anatomy"] = (o: any, t: any) => { if (seen++ === 0) anatomyMust(o, t); };
    await fixtures.runJob(w);
    assert.equal(p.state.status, "ready", String(p.state.reason));
    assert.deepEqual([p.state.fixRound, w.counts.render, w.counts["flat-anatomy"], w.counts["flat-shots"]], [1, 2, 2, undefined], "built again, rendered again, checked again, and no planner");
    const faulted = p.json("shots-faulted.json") as Shots, now = p.json("shots.json") as Shots;
    assert.notEqual(JSON.stringify(now.shots), JSON.stringify(faulted.shots), "another plan, not the faulted one with a new peak");
    assert.deepEqual(kit.buildPlan(p.json("script.json"), p.json("timing.json"), clone(now)).problems, []);
  });
  if (fixtures) await test("builder: a wrong picture every plan shows is swapped for a plain one, and only that picture (2026-12-25)", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    let seen = 0;
    w.answer["flat-anatomy"] = (o: any, t: any) => { if (seen++ === 0) { anatomyMust(o, t); o.issues[0].at = 0.7; } };
    await fixtures.runJob(w);
    assert.equal(p.state.status, "ready", String(p.state.reason));
    assert.deepEqual([p.state.fixRound, w.counts.render, w.counts["flat-anatomy"], w.counts["flat-shots"], w.counts.voice], [1, 2, 2, undefined, 1], "rendered and checked again in full, on the same voice");
    const t = p.json("timing.json"), was = p.json("shots-faulted.json") as Shots, now = p.json("shots.json") as Shots;
    const at = (s: Shots) => onScreen(s, t, 0.7).map(x => x.props.world);
    assert.notDeepEqual(at(now), at(was));
    assert.ok(at(now).some(x => build.PLAIN_PICTURES.some(q => q.world === x)), JSON.stringify(at(now)));
    // the draft and its words stay as they were: only what is drawn changes
    assert.ok(p.state.notes?.some((x: string) => /swapped for a plain one/.test(x)));
    // the same wrong picture again after the one fix still stops the piece
    const again = fixtures.world(); builderOn(again, fixtures.limits); writes(again);
    const { p: q } = fixtures.newPiece(again);
    again.answer["flat-anatomy"] = (o: any, t: any) => { anatomyMust(o, t); o.issues[0].at = 0.7; };
    await fixtures.runJob(again);
    assert.equal(q.state.status, "skipped");
    assert.match(q.state.reason ?? "", /^gate: still failing after the one fix/);
    assert.equal(again.counts.render, 2, "one fix, never a loop");
  });
  /** every text the kit really draws for this plan */
  const drawn = async (d: Draft, t: Timing, shots: Shots): Promise<{ text: string; kind: string }[]> => { const dry: any = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/dry.mjs")).href); return (await dry.dryRun(kit.buildPlan(kitScript(d), t, clone(shots)).plan, { workers: 2 })).onscreen; };
  /** the good script with one warning scene, as the test above builds it */
  const warned = (text: string, cause: string, action = "") => changed(r => {
    r.scenes.splice(7, 0, { id: "s8", beat: "fix", care: "warning", limits: [], cause, corrects: "", action }); r.scenes[8].id = "s9"; r.scenes[9].id = "s10";
    for (const l of r.lines) if (l.scene === "s9") l.scene = "s10"; else if (l.scene === "s8") l.scene = "s9";
    r.lines.splice(7, 0, { n: 0, scene: "s8", text, pictures: [{ world: "consult", subject: "" }] }); r.key_warning = text;
  });
  await test("builder: a warning that also says what to do keeps what can happen on screen (2026-12-26)", async () => {
    const c = "Changing blood pressure medicines on your own", ask = "ask your prescriber first", h = (line: string, most = 110) => { const r = build.warningHeadline(line, c, ask, most); return [r.cause, r.action]; };
    // the whole sentence, whatever it says: never cut mid-thought, and no "not" or "unless" lost
    for (const x of ["can be unsafe, so ask your prescriber first", "is safe only when you ask your prescriber first", "isn't dangerous, but ask your prescriber first", "can be unsafe unless you ask your prescriber first", "can be unsafe"]) assert.deepEqual(h(`${c} ${x}.`), [`${c} ${x}`, x.includes(ask) ? "" : ask], x);
    assert.deepEqual(h(`So, ${c.toLowerCase()} can be unsafe.`), [`So, ${c.toLowerCase()} can be unsafe`, ask], "a cause later in the line");
    assert.deepEqual(h(`${c} can be unsafe, so ask your prescriber first.`, 60), [c, ask], "too long for the screen: as before");
    assert.deepEqual(h(`${c} can be unsafe.`), [`${c} can be unsafe`, ask], "what to do, said in the next sentence, keeps its own label");
    // and a new script never gets that far: the writer is told before the voice is paid for
    const long = "Stopping prescribed anticoagulant medication unexpectedly can substantially increase cardiovascular complications.", far = build.lineProblems(warned(long, "Stopping prescribed anticoagulant medication unexpectedly"), raw);
    assert.ok(far.some(x => /^s8: the warning's sentence has 113 characters, and the screen shows it whole, at most 110\./.test(x)), JSON.stringify(far));
    const cause = "Changing blood pressure medicines on your own", d = warned(`${cause} can be unsafe, so ask your prescriber first.`, cause, "ask your prescriber first");
    assert.deepEqual(build.lineProblems(d, raw), []);
    const t = build.estimateTiming(d.scenes, build.readPaces(d, "usual", 60), 60), plans = build.builderPlans(d, t, raw, L).plans; assert.ok(plans.length);
    for (const p of plans) { const w = p.shots.shots.find(x => x.part === "warning")!; assert.deepEqual([w.props.cause, w.props.effect, w.props.action], [`${cause} can be unsafe, so ask your prescriber first`, undefined, undefined]); }
    // what the kit really draws, not only what the shot asks for: the bare cause is never a label of its own
    const onscreen = await drawn(d, t, plans[0].shots), labels = onscreen.map(x => x.text.toLowerCase()); assert.ok(labels.some(x => x.includes("can be unsafe") && x.includes("on your own")), JSON.stringify(labels)); assert.ok(!labels.includes(cause.toLowerCase()));
  });
  await test("builder: a fault inside a warning's own words swaps no picture beside it (2026-12-26)", () => {
    const d = warned("Eating very fast after a long fast can leave you feeling sick and bloated.", "Eating very fast after a long fast"), t = build.estimateTiming(d.scenes, build.readPaces(d, "usual", 60), 60), s = build.builderPlans(d, t, raw, L).plans[0].shots, times = shotTimes(s, t), i = s.shots.findIndex(x => x.part === "warning"); assert.ok(i > 0);
    assert.deepEqual(shotsAt(s, t, times[i].start, times[i].end), [s.shots[i].id], "the whole shot, and nothing it only touches");
    assert.equal(build.plainDraft(d, s, [shotsAt(s, t, times[i].start, times[i].end)], raw), undefined);
    assert.deepEqual(shotsAt(s, t, times[i - 1].start + 0.3, times[i].end - 0.3), [s.shots[i - 1].id, s.shots[i].id], "a range over two shots is both");
    assert.deepEqual(shotsAt(s, t, times[i].start - 0.1, times[i].start + 0.1), [s.shots[i - 1].id, s.shots[i].id], "a short range at a cut is both sides of it");
  });
  await test("builder: the plain swap changes only the shots it is given, and never when it can't (2026-12-25)", () => {
    const d = good(), t = build.estimateTiming(d.scenes, build.readPaces(d, "usual", 60), 60), s = build.builderPlans(d, t, raw, L).plans[0].shots, times = shotTimes(s, t);
    const flat = (x: Draft) => x.lines!.flatMap(l => l.pictures), looks = s.shots.filter(y => y.part === "open" || y.part === "look");
    let swaps = 0;
    for (const x of looks) for (let turn = 0; turn < build.PLAIN_PICTURES.length; turn++) {
      const plain = build.plainDraft(d, s, [[x.id]], raw, turn);
      if (!plain) continue;
      swaps++;
      const was = flat(d), now = flat(plain), moved = was.map((_, i) => i).filter(i => JSON.stringify(was[i]) !== JSON.stringify(now[i]));
      assert.equal(moved.length, 1, `${x.id}: exactly the refused picture`);
      const i = moved[0];
      assert.equal(was[i].world, x.props.world); assert.ok(build.PLAIN_PICTURES.some(q => q.world === now[i].world && q.subject === now[i].subject));
      assert.ok(![now[i - 1]?.world, now[i + 1]?.world, was[i].world].includes(now[i].world), "not the place it replaces or the one beside it");
      const scene = plain.lines!.find(l => l.pictures.includes(now[i]))!.scene;
      assert.equal(build.pictureProblem(now[i], d.scenes.find(c => c.id === scene)!.text, raw), "");
      assert.deepEqual(plain.scenes, d.scenes); assert.deepEqual(plain.lines!.map(l => l.text), d.lines!.map(l => l.text));
    }
    assert.ok(swaps > looks.length, "most shots can be swapped");
    // the last line keeps a subject at every turn
    const last = s.shots.at(-1)!;
    for (let turn = 0; turn < 4; turn++) { const x = build.plainDraft(d, s, [[last.id]], raw, turn); if (x) assert.ok(x.lines!.at(-1)!.pictures[0].subject, `turn ${turn}`); }
    assert.ok([0, 1, 2, 3].some(turn => build.plainDraft(d, s, [[last.id]], raw, turn)));
    // the same shot named by two faults is swapped once, and every second must have a picture that can be
    assert.deepEqual(build.plainDraft(d, s, [[looks[1].id], [looks[1].id]], raw), build.plainDraft(d, s, [[looks[1].id]], raw));
    const advice = s.shots.find(x => x.part === "advice")!.id;
    for (const none of [[], [[]], [[advice]], [[looks[1].id], [advice]]] as string[][][]) assert.equal(build.plainDraft(d, s, none, raw), undefined, JSON.stringify(none));
    assert.deepEqual(build.plainDraft(d, s, [[advice, looks[1].id]], raw), build.plainDraft(d, s, [[looks[1].id]], raw), "a range over the advice shot swaps the others");
    // near a cut: the shot the second falls in, never a neighbour 0.3 s away (the review's case), and both inside a scene change
    for (const [i, x] of s.shots.entries()) if (i && times[i].end - times[i].start > 0.8) {
      assert.deepEqual(shotsAt(s, t, times[i].start + 0.3), [x.id]);
      assert.deepEqual(shotsAt(s, t, times[i].start + 0.05), [s.shots[i - 1].id, x.id]);
    }
    for (const q of build.PLAIN_PICTURES) assert.ok(raw.worldGuide[q.world].kind === "place" && !/cells/.test(raw.worldGuide[q.world].shows) && (!q.subject || raw.subjects[q.subject].group === "object"), `${q.world} is plain`);
  });
  if (fixtures) await test("builder: a must-fix to the shots at a second every plan shows the same way, with no plain picture to take, stops at the shots, before any post, render or check call (2026-12-17)", async () => {
    const w = fixtures.world();
    const plain = build.PLAIN_PICTURES.splice(0);
    try {
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    // the first shot is the same in every plan the builder makes: only the peak, the foreshadows and the end differ
    w.answer["flat-anatomy"] = (o: any, t: any) => { anatomyMust(o, t); o.issues[0].at = 0.7; };
    await fixtures.runJob(w);
    assert.equal(p.state.status, "skipped");
    assert.match(p.state.reason ?? "", /^gate: still failing after the one fix: it stopped at shots \(shots: builder: the final checks' must-fix to the shots names a picture at 0\.70 s, and none of the \d+ plans this script and voice build shows anything else there\. The builder makes the same plans/);
    assert.deepEqual([w.counts.render, w.counts["flat-post"], w.counts["flat-anatomy"], w.counts["flat-shots"]], [1, 1, 1, undefined], "one render, one post, one round of checks: nothing spent on the doomed fix");
    assert.equal(reuseOf(p.state), "topic", "the slot keeps the topic and writes a fresh script");
    } finally { build.PLAIN_PICTURES.push(...plain); }
  });
  if (fixtures) await test("builder: a fault in the shots when no other plan can be built stops the piece for a fresh script, with no planner call", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-anatomy"] = anatomyMust;
    // after the fault, the kit refuses every other plan
    let faulted = false; const keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (p.state.fixRound === 1 && /validate\.mjs$/.test(args[0] ?? "")) { faulted = true; return { code: 1, out: Buffer.from("PROBLEM shot b: the kit refused it\n1 problems"), err: "" }; } return keep(cmd, args, o); };
    await fixtures.runJob(w);
    assert.ok(faulted);
    assert.equal(p.state.status, "skipped");
    // since 2026-12-17 the fix round falls back to the finished set, whose must-fix stands, and the gate names the step's stop
    assert.match(p.state.reason ?? "", /^gate: still failing after the one fix: it stopped at shots \(shots: builder: none of its \d+ plans passed the kit and the music's peak check/);
    assert.deepEqual([w.counts["flat-shots"], reuseOf(p.state)], [undefined, "topic"]);
  });
  const scriptMust = (o: any) => { if (o.verdict) o.verdict = "REVISE"; o.issues = [{ line: "a line", severity: "must", problem: "This would mislead someone.", fix: "Change it.", target: "script", also_in_video: "yes" }]; };
  if (fixtures) await test("builder: a script fault from the final checks is rewritten in the builder format, voiced and built again, with no planner", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-medical"] = (o: any, _t: unknown, n: number) => { if (n === 0) scriptMust(o); };
    w.answer["flat-writer"] = (_o: unknown, task: any, n: number) => {
      const r = builderShort();
      assert.equal(task.input.format, "builder");
      if (n > 0) { assert.equal(task.input.previous_script.lines.length, 10); r.lines[5].text = "Slower meals give that signal more time to land."; }
      return { ...r, settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w);
    assert.equal(p.state.status, "ready", String(p.state.reason));
    assert.deepEqual([w.counts["flat-writer"], w.counts["flat-fact-check"], w.counts.voice, w.counts.render, w.counts["flat-shots"]], [2, 2, 2, 2, undefined]);
    assert.equal((p.json("draft.json") as Draft).lines![5].text, "Slower meals give that signal more time to land.");
  });
  if (fixtures) await test("builder: a script fix on a draft written before the builder format is rewritten in the builder format", async () => {
    const w = fixtures.world(), limits = fixtures.limits;
    const { p } = fixtures.newPiece(w);
    // the first pass runs on the older path (the fixtures' own writer and planner); the builder is switched on before the fix round
    // (in place: the running step holds this same deps object)
    const on = () => { const was = w.deps.supported; w.deps.limits = { ...limits, builder: { short: true, long: true } }; w.deps.supported = () => ({ ...was(), catalogue }); };
    w.answer["flat-medical"] = (o: any, _t: unknown, n: number) => { if (n === 0) { scriptMust(o); on(); } };
    const formats: string[] = [];
    w.answer["flat-writer"] = (o: any, task: any, n: number) => {
      formats.push(task.input.format);
      if (n === 0) return;
      assert.deepEqual(task.input.previous_script.lines, [], "the older draft has no lines to show");
      return { ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote it." })) };
    };
    w.answer["flat-post"] = (o: any, _t: unknown, n: number) => { if (n > 0) o.cover.shot = "a"; };
    await fixtures.runJob(w);
    assert.deepEqual(formats, ["scenes", "builder"]);
    assert.equal((p.json("draft.json") as Draft).lines?.length, 10, `${p.state.status}: ${p.state.reason}`);
    assert.equal(w.counts["flat-shots"], 1, "the planner made the first plan only: the rewritten script is built in code");
  });
  if (fixtures) await test("builder: at the Claude quota fallback the built plan is saved with narration only, and the music's peak isn't checked", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits); writes(w);
    const { p } = fixtures.newPiece(w);
    await fixtures.runJob(w, "voice");
    p.state.quotaNarration = { pieceId: p.state.id, stage: "script", role: "flat-writer" }; p.save();
    await fixtures.runJob(w, "shots");
    const peak = p.json("peak-check.json") as any;
    assert.deepEqual([peak.checked, peak.note, w.counts.peak, w.counts["flat-shots"]], [false, "Claude quota fallback: narration only", undefined, undefined]);
    assert.deepEqual(kit.buildPlan(p.json("script.json"), p.json("timing.json"), clone(p.json("shots.json"))).problems, []);
  });
  if (fixtures) await test("builder: when the real word times can't be built, the piece stops at shots with the builder's rule, and no planner is called", async () => {
    const w = fixtures.world();
    builderOn(w, fixtures.limits);
    const { p } = fixtures.newPiece(w);
    w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderShort(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) });
    // the kit refuses every plan built on the real times (it accepted the estimate before the voice)
    w.tool.validate = (_p: unknown, args: string[]) => (args[2].endsWith("timing-est.json") ? 0 : 1);
    await fixtures.runJob(w);
    assert.equal(p.state.status, "skipped");
    assert.match(p.state.reason ?? "", /^shots: builder: none of its \d+ plans passed the kit and the music's peak check: /);
    assert.equal(w.counts["flat-shots"], undefined);
    assert.equal(reuseOf(p.state), "topic");
  });
  // ---- long videos (2026-12-15) ----
  await (await import("./flat-build-long-selftest.js")).builderLongTests(test, fixtures);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let passed = 0; const failed: string[] = [];
  await builderTests(async (name, fn) => { try { await fn(); passed++; } catch (e) { failed.push(name); console.error(`TEST FAILED: ${name}\n  ${(e as Error).stack?.split("\n").slice(0, 6).join("\n  ")}`); } });
  console.log(`TEST ${failed.length ? "FAILED" : "PASSED"}: ${passed} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}
void makeSteps; void ({} as Deps);
