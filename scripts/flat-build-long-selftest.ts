/**
 * Tests of the builder for long videos (src/flat/build.ts with kind "long", 2026-12-15): the writer's builder format with
 * a long video's own bounds, the plans built from it, and the producer's path with no AI shot planner. They run at the end
 * of scripts/flat-build-selftest.ts, alone or inside scripts/flat-make-selftest.ts. No AI, no network, nothing paid.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as build from "../src/flat/build.js";
import { adviceVariants, longDraftTarget, builderRules, builtPlanProblems, kitToWriter, pieceVoiceLimit, shotProblems, shotTimes } from "../src/flat/make.js";
import { draftFromLines, linesFromDraft, schemaProblems, shortDraftSchema, type Draft, type Line, type Picture, type ShortDraft, type Shots } from "../src/flat/schema.js";
import { ADVICE, LIMITS, VOICE_COST } from "../src/flat/settings.js";
import { scriptProblems, words, type Timing } from "../src/flat/words.js";

type Test = (name: string, fn: () => unknown) => Promise<void>;
type Fixtures = { world: () => any; newPiece: (w: any, o?: any) => { p: any }; runJob: (w: any, stopAfter?: string) => Promise<any>; limits: typeof LIMITS };
const clone = <T>(x: T): T => structuredClone(x);
/** the voice's fastest, usual and slowest whole read for this script (build.paceBand) */
const paces = (d: Draft) => { const b = build.paceBand(d, 60); return [b.fast, b.usual, b.slow]; };
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const raw = JSON.parse(readFileSync(join(ROOT, "src/flat/kit/catalogue.json"), "utf8")), L = LIMITS;
const catalogue = { parts: Object.entries(raw.parts as Record<string, { formats: string[] }>).map(([name, x]) => ({ name, formats: x.formats })), raw };
const kitScript = (d: Draft) => ({ id: "selftest", kind: "long", ...(d.hook_text ? { hook_text: d.hook_text } : {}), scenes: d.scenes.map(s => ({ id: s.id, text: s.text, care: s.care, limits: s.limits })) });

function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const WORDS = "your body makes this signal after each meal and the brain reads it slowly over time while cells answer with small steady changes that people rarely notice until later".split(" ");
/** places a scene may use (the kitchen only when its sentence says "meal"; drifting-cells was off the palette from 2026-12-16 to 2026-12-26). The last two are also where code shows a warning or the advice line */
const QUIET: Picture[] = [{ world: "lab", subject: "" }, { world: "path", subject: "" }, { world: "landmark", subject: "" }, { world: "calendar-pages", subject: "" }, { world: "bedroom", subject: "" }, { world: "kitchen", subject: "meal" }, { world: "desk", subject: "book" }];
const NEUTRAL: Picture[] = [...QUIET, { world: "space", subject: "bulb" }, { world: "consult", subject: "" }];
const WARNING = "Stomach pain that keeps getting worse can be a sign of something serious, so tell your doctor soon.";
const URGENT = "A sudden severe pain in your upper belly that keeps getting stronger needs urgent medical help right away.";

/**
 * A long video in the builder format, made by a seeded generator so it is the same on every run: 100 scenes, about 1,950
 * words. Its sentences are plain words in no real order: the tests are about counts, times and pictures, not meaning.
 * `loose` draws sentence lengths, limits and pictures more widely, so only some scripts keep every bound.
 */
export function builderLong(o: { seed?: number; scenes?: number; loose?: boolean } = {}): ShortDraft {
  const r = rng(o.seed ?? 7), n = o.scenes ?? 100, loose = !!o.loose, pick = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const sentence = (k: number) => { const w = Array.from({ length: k }, () => WORDS[pick(0, WORDS.length - 1)]); if (r() < 0.4) w[pick(2, k - 3)] += ","; w[0] = w[0][0].toUpperCase() + w[0].slice(1); return `${w.join(" ")}.`; };
  const warning = Math.floor(n * 0.6), urgent = warning + 2, advice = n - 2, limited = Math.floor(n * 0.3), scenes: ShortDraft["scenes"] = [], lines: Line[] = [];
  const calmLines: Picture[][] = [];
  let turn = 0;
  for (let i = 0; i < n; i++) {
    const id = `s${i + 1}`, care = i === advice ? "advice" : i === warning ? "warning" : i === urgent ? "urgent" : "none";
    const nearSafety = Math.abs(i - warning) <= 3 || Math.abs(i - urgent) <= 3 || i >= advice - 3;
    const limits = care === "none" && (i === limited || (loose && i > 2 && i < advice - 2 && !nearSafety && r() < 0.05)) ? ["Simplified illustration, not to scale"] : [];
    const len = () => (loose ? pick(9, 15) : pick(9, 11));
    const texts = care === "advice" ? [ADVICE, "They can help you choose what really fits your own health.", "It should fit your habits and your daily life."] : care === "warning" ? [WARNING] : care === "urgent" ? [URGENT]
      : i === n - 1 ? ["Small steady changes are what your body reads best, over time."] : i === 0 ? [sentence(10)] : i === 1 ? [sentence(12)] : [sentence(limits.length ? 11 : len()), ...(loose && r() < 0.15 ? [] : [sentence(len())])];
    scenes.push({
      id, beat: i === n - 1 ? "reward" : i === 0 ? "myth" : i === 1 ? "bust" : i < n / 2 ? "science" : "fix", care, limits, corrects: i === 1 ? "s1" : "",
      cause: care === "warning" ? "Stomach pain that keeps getting worse" : care === "urgent" ? "A sudden severe pain in your upper belly that keeps getting stronger" : "", action: care === "urgent" ? "urgent medical help right away" : "",
    });
    for (const text of texts) {
      let pictures: Picture[];
      // the advice scene's calm sentences are shown on their own pictures after the advice shot (adviceSplit), each in a new world
      if (care === "advice") pictures = [[{ world: "lab", subject: "" }], [{ world: "path", subject: "" }], [{ world: "bedroom", subject: "" }]][texts.indexOf(text)];
      else if (care !== "none") pictures = [{ world: "lab", subject: "" }];
      else if (i === n - 1) pictures = [{ world: "desk", subject: "notebook" }];
      else {
        // the next places in turn that neither of the two sentences before uses; near a safety scene, and before the reward, the quiet ones
        const pool = nearSafety ? QUIET.filter(p => i < advice - 3 || p.world !== "desk") : NEUTRAL, want = words(text).length >= build.LONG_TWO_PICTURES ? 2 : 1, used = calmLines.slice(-2).flat();
        pictures = [];
        for (let k = 0; k < pool.length && pictures.length < want; k++) { const p = pool[(turn + k) % pool.length]; if ((p.subject !== "meal" || /\bmeal\b/i.test(text)) && !used.some(q => q.world === p.world) && !pictures.some(q => q.world === p.world) && !(p.subject && calmLines.at(-1)?.some(q => q.subject === p.subject))) pictures.push(p); }
        turn += loose ? pick(1, 3) : 1;
      }
      // a safety shot between two calm sentences is one place between them, and a world comes back only after two others
      calmLines.push(care === "none" ? pictures : [{ world: "consult", subject: "" }]);
      lines.push({ n: lines.length + 1, scene: id, text, pictures });
    }
  }
  const rehooks: string[] = [];
  for (let i = 6; i < advice; i += 6) { const k = [i, i + 1, i - 1].find(x => scenes[x].care === "none" && !scenes[x].limits.length && !scenes[x].corrects); if (k !== undefined) rehooks.push(scenes[k].id); }
  const count = (f: (care: string) => boolean) => lines.filter(l => f(scenes.find(s => s.id === l.scene)!.care)).reduce((k, l) => k + words(l.text).length, 0);
  return {
    title: "How Your Body Reads a Meal", sentence: "After this, someone curious about meals will understand that the body answers a meal slowly about why changes take time.",
    medicines: [], framework: "myth-bust", hook_text: "", rehooks, answer_scene: "s2", key_warning: WARNING, scenes, lines,
    audit: { words: count(() => true), counted_words: count(c => c === "none"), sentences: lines.length, scenes: n }, settled: [],
  };
}
const good = () => draftFromLines(builderLong());
const changed = (f: (r: ShortDraft) => void) => { const r = builderLong(); f(r); return draftFromLines(r); };
/** the voice with each word and pause a little faster or slower than the usual pace */
function uneven(d: Draft, r: () => number, scale: number, jitter: number): Timing {
  const base = build.estimateTiming(d.scenes, scale, 60);
  let last = 0, t = 0;
  const scenes = base.scenes.map(s => { const ws = s.words.map(w => { const gap = (w.start - last) * (1 + jitter * (2 * r() - 1)), len = (w.end - w.start) * (1 + jitter * (2 * r() - 1)); last = w.start; t += gap; return { w: w.w, start: +t.toFixed(3), end: +(t + len).toFixed(3) }; }); return { id: s.id, start: ws[0].start, end: ws.at(-1)!.end, words: ws }; });
  return { fps: 60, duration: Math.ceil((scenes.at(-1)!.end + 0.4) * 60) / 60, scenes };
}
/** the stays in one world, in order: what the kit calls a visit */
const stays = (s: Shots) => s.shots.map(x => String(x.props.world)).filter((w, i, a) => i === 0 || a[i - 1] !== w);

export async function builderLongTests(test: Test, fixtures?: Fixtures) {
  const kit = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/plan.mjs")).href);
  const schema = shortDraftSchema(build.pictureWorlds(raw), build.pictureSubjects(raw), "long");

  await test("long builder: the fixture is in the long answer format, and keeps every script rule and every bound", () => {
    const r = builderLong(), d = good();
    assert.deepEqual(schemaProblems(r, schema), []);
    assert.ok(!("rehook_scene" in (schema as any).properties) && "rehooks" in (schema as any).properties, "a long answer lists its re-hooks and has no rehook_scene");
    assert.deepEqual([(schema as any).properties.scenes.maxItems, (schema as any).properties.lines.maxItems], [140, 320]);
    assert.deepEqual([d.rehook_scene, d.rehooks.length > 8, d.scenes.length, d.lines!.length > 150], ["", true, 100, true]);
    const total = d.scenes.reduce((k, s) => k + words(s.text).length, 0);
    assert.ok(total >= L.long.words[0] && total <= L.long.words[1], `${total} words`);
    assert.deepEqual(scriptProblems(d, "long", [], L), []);
    assert.deepEqual(build.builderProblems(d, raw, L, [], "long"), []);
    const back = linesFromDraft(d);
    assert.deepEqual([back.rehooks, "rehook_scene" in back], [d.rehooks, false], "shown back to the writer in its own format");
    assert.deepEqual(schemaProblems(back, schema), []);
    assert.deepEqual("rehook_scene" in linesFromDraft(draftFromLines({ ...builderLong(), rehooks: undefined, rehook_scene: "s5" } as ShortDraft)), true, "a Short keeps its one re-hook scene");
  });

  // what the render's pixel check refused on 2026-12-15, and the validator can't see: no jump inside one place
  const noJumps = (shots: Shots) => {
    for (const [i, x] of shots.shots.entries()) {
      const y = shots.shots[i - 1], z = shots.shots[i + 1], w = (q?: typeof x) => q?.props.world, sub = (q?: typeof x) => q?.props.subject ?? "", calm = (q: typeof x) => q.part === "look" || q.part === "open";
      assert.notEqual(x.props.camera, "rack-focus", `shot ${x.id}`);
      if (x.props.camera === build.SWAY) assert.ok(w(y) !== w(x) && w(z) !== w(x), `shot ${x.id} sways beside a shot in its own place`);
      if (y && calm(x) && calm(y) && !x.props.foreshadow && !y.props.foreshadow) assert.ok(w(y) !== w(x) || sub(x) || sub(y), `shots ${y.id} and ${x.id} show "${w(x)}" with no subject, in a row`);
    }
  };
  await test("long builder: sentences whose picture has no subject stay one shot each, so the camera never cuts inside a place", () => {
    // every second calm sentence in the middle loses its subject: before the rule, the pace cut such a sentence in two
    // (a script with sentences of up to 15 words: those run past the pace, so the pace wants a cut inside them)
    const r = builderLong({ seed: 1002, scenes: 96, loose: true });
    for (const l of r.lines) if (l.n > 12 && l.n < r.lines.length - 12 && l.pictures.length === 1) l.pictures = [{ ...l.pictures[0], subject: "" }];
    const d = draftFromLines(r);
    let seen = 0;
    for (const scale of paces(d)) {
      const t = build.estimateTiming(d.scenes, scale, 60), built = build.builderPlans(d, t, raw, L, [], { kind: "long" });
      assert.ok(built.plans.length, `pace ${scale}: ${built.problems.join("; ").slice(0, 400)}`);
      for (const { shots } of built.plans.slice(0, 2)) { noJumps(shots); seen += shots.shots.filter(x => (x.part === "look" || x.part === "open") && !x.props.subject).length; }
    }
    assert.ok(seen > 60, `only ${seen} shots without a subject`);
  });

  await test("long builder: a shot beside another in its own place never takes the hand-held move, whose sway starts and stops in one frame", () => {
    // every second sentence with a subject lends its place to the sentence after it: two shots in a row in one place, each
    // with its own subject. Before the rule, 4 of this draft's shots swayed there, at every pace (seed 1018 since the fixture
    // follows main's palette and advice rules, 2026-12-17: seed 1002 then shared only 3 places)
    const r = builderLong({ seed: 1018, scenes: 96, loose: true });
    let k = 0, shared = 0;
    for (const l of r.lines) if (l.n > 3 && l.n < r.lines.length - 6 && l.pictures.length === 1 && l.pictures[0].subject && k++ % 2 === 0) {
      const next = r.lines.find(x => x.n === l.n + 1);
      if (next && next.pictures.length === 1 && next.pictures[0].subject && next.pictures[0].subject !== l.pictures[0].subject) { next.pictures = [{ ...next.pictures[0], world: l.pictures[0].world }]; shared++; }
    }
    assert.ok(shared >= 4, `only ${shared} sentences share a place`);
    const d = draftFromLines(r);
    for (const scale of paces(d)) {
      const t = build.estimateTiming(d.scenes, scale, 60), built = build.builderPlans(d, t, raw, L, [], { kind: "long" });
      assert.ok(built.plans.length, `pace ${scale}: ${built.problems.join("; ").slice(0, 400)}`);
      let pairs = 0;
      for (const { shots } of built.plans.slice(0, 2)) { noJumps(shots); pairs += shots.shots.filter((x, i) => i > 0 && x.props.world === shots.shots[i - 1].props.world).length; }
      assert.ok(pairs >= 4, `pace ${scale}: only ${pairs} shots follow one in their own place`);
    }
  });

  await test("long builder: at every pace it builds a 16:9 plan that the kit's plan checks and the producer's own rules accept", () => {
    const d = good();
    for (const scale of paces(d)) {
      const t = build.estimateTiming(d.scenes, scale, 60), built = build.builderPlans(d, t, raw, L, [], { kind: "long" });
      assert.ok(built.plans.length >= 2, `pace ${scale}: ${built.problems.join("; ")}`);
      for (const { shots } of built.plans.slice(0, 2)) {
        assert.deepEqual([shots.format, "rehook" in shots], ["16:9", false]);
        assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(shots)).problems, [], `pace ${scale}`);
        assert.deepEqual(shotProblems(shots, d, t, catalogue, "16:9"), []);
        assert.deepEqual(builtPlanProblems(shots, d, t, catalogue, L, "long").problems, []);
        // the long video's own rules, on the plan itself
        noJumps(shots);
        const v = stays(shots), again = v.findIndex((w, i) => i > 1 && v[i - 2] === w);
        assert.equal(again, -1, `"${v[again]}" comes back with one place between, at stay ${again}`);
        const often = Math.max(...[...new Set(v)].map(w => v.filter(x => x === w).length));
        assert.ok(often <= Math.ceil(v.length / 5), `one world takes ${often} of ${v.length} stays`);
        const pushed = shots.shots.filter((x, i) => i > 0 && i < shots.shots.length - 1 && x.props.subject && ["look", "open"].includes(x.part) && build.PUSH_IN.includes(String(x.props.camera)));
        assert.deepEqual(pushed.map(x => x.id), [], "no shot with a subject pushes in, so the reward stays the largest picture");
        assert.ok(build.LONG_REWARD_SUBJECTS.includes(String(shots.shots.at(-1)!.props.subject)));
        const times = shotTimes(shots, t), calm = times.filter(x => ["look", "open"].includes(shots.shots.find(y => y.id === x.id)!.part) && !shots.shots.find(y => y.id === x.id)!.props.foreshadow);
        assert.ok(calm.slice(1).every(x => x.end - x.start >= 1.8 - 1e-6 && x.end - x.start <= 6 + 1e-6), "a long video's shots keep the wide frame's lengths, not a Short's");
        assert.ok(new Set(shots.shots.map(x => x.props.world)).size >= 8);
      }
    }
  });

  await test("long builder: a calm line timing change never edits the required sentence or other scenes", () => {
    const d = good(), scene = d.scenes.find(s => s.care === "advice")!;
    const line = d.lines!.filter(l => l.scene === scene.id).at(-1)!;
    line.text = "Ask how the options fit your goals.";
    scene.text = ADVICE + " " + line.text;
    d.lines = d.lines!.filter(l => l.scene !== scene.id || l === line);
    d.lines.splice(d.lines.indexOf(line), 0, { ...line, text: ADVICE });
    const old = clone(d), error = "advice-time " + scene.id + ": no cut";
    assert.deepEqual(adviceVariants(d, [error, "another error"]), []);
    const [x] = adviceVariants(d, [error]);
    assert.deepEqual(old, d);
    assert.equal(x.scenes[d.scenes.indexOf(scene)].text, ADVICE + " Ask how the options fit your personal goals.");
    assert.deepEqual(adviceVariants(x, [error]), []);
    assert.deepEqual(x.lines!.map(l => l.pictures), d.lines!.map(l => l.pictures));
    d.lines!.splice(d.lines!.indexOf(line), 0, { ...line, text: "Ask a question." });
    line.text = "Discuss it in plain everyday language.";
    scene.text = ADVICE + " Ask a question. " + line.text;
    const [y] = adviceVariants(d, [error]);
    assert.equal(y.scenes[d.scenes.indexOf(scene)].text, ADVICE + " Ask a question. Discuss it in plain language.");
    assert.equal(y.audit!.words, d.audit!.words - 1);
    assert.deepEqual(adviceVariants(y, [error]), []);
  });

  await test("long builder: the first brief and rewrites leave headroom at both voice speeds", () => {
    const [low,high] = longDraftTarget(L);
    assert.ok(low > 1801 && low >= L.long.words[0] && high <= L.long.words[1]);
    assert.ok(low * 60 / 235 >= L.long.seconds[0] + 20);
    assert.ok(high * 60 / 185 <= L.long.seconds[1] - 20);
    assert.ok(builderRules(L,"long",raw).pace.includes([low,high].join(" to ")));
    assert.ok(!builderRules(L,"short",raw).pace.includes([low,high].join(" to ")));
  });

  await test("long builder: report pacing and picture errors together before spending a revision", () => {
    const d = changed(r => { r.lines[12].pictures = clone(r.lines[10].pictures); });
    for (const [seconds, pace] of [[[1200, 1500], "fast"], [[1, 2], "slow"]] as const) {
      const limits = { ...L, long: { ...L.long, seconds: [...seconds] as [number, number] } };
      const issues = build.builderProblems(d, raw, limits, [], "long");
      assert.ok(issues.some(x => x.startsWith("line 13:")));
      assert.ok(issues.some(x => x.startsWith("length:") && x.includes(pace)));
    }
  });

  await test("long builder: the line rules a long video adds each name their line and the rule", () => {
    const has = (d: Draft, re: RegExp) => assert.ok(build.lineProblems(d, raw, [], "long").some(x => re.test(x)), `${re}: ${build.lineProblems(d, raw, [], "long").slice(0, 3).join(" | ")}`);
    has(changed(r => { r.lines[12].pictures = clone(r.lines[10].pictures); }), /^line 13: it uses the world "[a-z-]+", and so does line 11, two sentences before it\. In a long video a world comes back only after two other sentences/);
    assert.ok(!build.lineProblems(changed(r => { r.lines[12].pictures = clone(r.lines[10].pictures); }), raw, [], "short").some(x => /two sentences before/.test(x)), "a Short keeps its own rule");
    has(changed(r => { r.lines.at(-1)!.pictures = [{ world: "space", subject: "home" }]; }), /^line \d+: in a long video the reward's first picture needs a subject that fills the wide frame, .*notebook.* \("home" is too small there\)/);
    has(changed(r => { for (const l of r.lines) if (l.pictures[0].world === "consult" || l.pictures[0].world === "path") l.pictures = [{ world: "lab", subject: "" }]; }), /^lines: the pictures use \d different worlds, and a long video needs at least 9/);
    const thirteen = "Your body makes this signal after each meal and the brain reads it.", fourteen = "Your body makes this signal after each meal and the brain reads it slowly.";
    assert.deepEqual([words(thirteen).length, words(fourteen).length], [13, 14]);
    assert.ok(!build.lineProblems(changed(r => { r.lines[20].text = thirteen; }), raw, [], "long").some(x => /^line 21: a sentence of/.test(x)), "13 words are one shot in a long video");
    has(changed(r => { r.lines[20].text = fourteen; }), /^line 21: a sentence of 14 words or more is shown in two shots, so it needs 2 pictures/);
    const rules = builderRules(L, "long", raw) as Record<string, unknown>;
    assert.deepEqual([rules.worlds_least, String(rules.last_scene).includes("notebook"), String(rules.pace).includes(`${L.long.seconds[0]} to ${L.long.seconds[1]} s`), String(rules.pictures_for_a_line).includes("14 words")], [9, true, true, true]);
    assert.ok(String((builderRules(L) as Record<string, unknown>).pace).includes(`Short delivery ceiling is ${L.short.seconds[1]} s, never a target`), "a Short's numbers are its own");
    // review 13: the long rules' advice scene says what the prompt and adviceSay say (18 to 20 calm words in one or two
    // sentences), with the long calm shot's own length, and that many words is what the check takes on the long fixture
    const longRest = build.adviceRest(raw, "long"), longAdvice = String(builderRules(L, "long", raw).advice_scene);
    assert.match(longAdvice, /^the advice line first, word for word, then about 18 to 20 calm words in one or two sentences /);
    assert.ok(longAdvice.includes(`on their own picture (${longRest[0]} to ${longRest[1]} s)`) && build.adviceSay(longRest).includes(`${longRest[0]} to ${longRest[1]} s`), longAdvice);
    assert.ok(!/10 to 12 words/.test(longAdvice), "no rule from before the advice split");
    const adv = build.partSeconds(raw, "advice", "long")!, win = build.adviceWindow(good(), 60, adv[0] + build.ADVICE_MARGIN, adv[1], longRest)!;
    const missed = { ...win, words: 19, fewest: 12, most: 25, scene: [5.8,10.23] as [number,number], need: [4.55,12.19] as [number,number] };
    assert.match(build.adviceRepair(missed, "long"), /no valid cut.*verbatim.*one short word/);
    assert.doesNotMatch(build.adviceRepair(missed, "short"), /no valid cut/);
    assert.doesNotMatch(build.adviceRepair({...missed, words: 11}, "long"), /no valid cut/);
    assert.doesNotMatch(build.adviceRepair({...missed, scene: [4,10]}, "long"), /no valid cut/);
    assert.match(longAdvice, /word start across all voice speeds/);
    assert.match(longAdvice, /open question after the disclaimer/);
    assert.ok(win.fewest <= build.ADVICE_CALM_WORDS[0] && build.ADVICE_CALM_WORDS[1] <= win.most, `the check takes ${win.fewest} to ${win.most} calm words`);
  });

  await test("long builder: a world that comes back too soon around a safety scene is refused by the build, with the line to change", () => {
    // the line after the warning scene's neighbour uses the calm room, where code shows the warning or the urgent scene
    const d = changed(r => { const at = r.lines.findIndex(l => l.scene === "s60"); r.lines[at].pictures = [{ world: "consult", subject: "" }]; r.lines[at - 1].pictures = [{ world: "space", subject: "bulb" }]; });
    const t = build.estimateTiming(d.scenes, 1, 60), built = build.buildShots(d, t, raw, L, { kind: "long", most: 2 });
    if (built.plans.length) for (const x of built.plans) { const v = stays(x.shots); assert.equal(v.findIndex((w, i) => i > 1 && v[i - 2] === w), -1, "a plan that is built never breaks the rule"); }
    else assert.match(built.problems.join(" | "), /^repeat s\d+: "(consult|space|help)" comes back with only one other place between \(at line \d+, after line \d+\)\. In a long video a world comes back only after two other worlds, and a warning, urgent or advice scene is shown in consult, space or help\. Give line \d+ a world/);
  });

  await test("long builder: the kit's reward refusal tells the writer which subjects fill the wide frame", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 1, 60), plan = build.buildShots(d, t, raw, L, { kind: "long", most: 1 }).plans[0].shots, last = plan.shots.at(-1)!.id;
    const said = `PROBLEM reward: shot ${last}: the last line's own subject is 54% of the frame's short side, but shot c's is 60%. The reward must be the largest picture after the hook (1 frames, from 587.67 s)\n1 problems`;
    const long = kitToWriter(said, d, plan, t.duration, { timing: t, kind: "long" }), short = kitToWriter(said, d, plan, t.duration, { timing: t });
    assert.equal(long.length, 1);
    assert.match(long[0], /In a long video the last line's first picture has one of the subjects that fill the wide frame \(kidneys, cell, .*fat-store\)/);
    assert.match(short[0], /an organ in organ-space, or one object in space/);
  });

  await test("long builder: a safety scene straight after another one, refused by the kit at a fast read, reaches the writer as one clear problem", () => {
    const d = good(), t = build.estimateTiming(d.scenes, 0.9, 60), plan = build.buildShots(d, t, raw, L, { kind: "long", most: 1 }).plans[0].shots;
    // as if the urgent scene came straight after the warning: the kit's own lines from 2026-12-15, with this plan's shot ids
    const u = d.scenes.findIndex(c => c.care === "urgent"), close = { ...d, scenes: d.scenes.map((c, i) => (i === u - 1 ? { ...c, care: "warning" as const } : c)) };
    const at = plan.shots.findIndex(x => x.scene === d.scenes[u].id), dp = plan.shots[at].id, before = plan.shots[at - 1].id;
    const said = [`PROBLEM cause-first: shot ${dp}: a caption shows without its whole sign (3 frames, from 324.30 s)`, `PROBLEM pop: shot ${before} props.cause: opacity changes by 46% in one frame (1 frames, from 324.32 s)`, `PROBLEM pop: shot ${dp} props.sign: opacity changes by 46% in one frame (3 frames, from 324.32 s)`, "3 problems"].join("\n");
    const out = kitToWriter(said, close, plan, t.duration, { read: "fast", scale: 0.9, timing: t, kind: "long" });
    assert.equal(out.length, 1, out.join(" | "));
    // main labels the kit's lines by the read: a fast one is "the fastest read the voice step accepts"
    assert.match(out[0], new RegExp(`the fastest read the voice step accepts: safety-gap ${d.scenes[u].id}: at a fast read this urgent scene comes straight after another warning, urgent or advice scene, so its sign can't be whole on screen before its first words \\(shot ${dp} shows line \\d+\\)\\. Put one calm scene \\(care none\\) between the two scenes$`));
    // with a calm scene between them, the same kit lines stay as the kit worded them
    const apart = kitToWriter(said, d, plan, t.duration, { read: "fast", scale: 0.9, timing: t, kind: "long" });
    assert.ok(apart.some(x => /cause-first: shot/.test(x)) && !apart.some(x => /safety-gap/.test(x)), apart.join(" | "));
    // review 13: a Short's writer gets main's message, byte for byte, with all three kit lines (main's own output on this
    // fixture, 2026-12-18): the safety-gap rewrite and its hidden pop lines are for long videos only
    const label = "the visuals kit, with the voice's pace estimated and the fastest read the voice step accepts: ";
    assert.deepEqual(kitToWriter(said, close, plan, t.duration, { read: "fast", scale: 0.9, timing: t }), [
      `${label}cause-first: shot ${dp}: a caption shows without its whole sign (3 frames, from 324.30 s) (shot ${dp} shows line 122)`,
      `${label}pop: shot ${before} props.cause: opacity changes by 46% in one frame (1 frames, from 324.32 s) (shot ${before} shows line 121)`,
      `${label}pop: shot ${dp} props.sign: opacity changes by 46% in one frame (3 frames, from 324.32 s) (shot ${dp} shows line 122)`,
    ]);
  });

  // ---- property: every long script inside the writer's bounds builds a legal plan, whatever the voice's pace ----
  await test("long builder property: random long scripts inside the bounds always build a plan the kit's plan checks accept", () => {
    const r = rng(20261216);
    let inside = 0, tried = 0, steady = 0, wobbly = 0, wobblyOk = 0;
    const refusals = new Map<string, number>();
    while (inside < 12 && tried < 400) {
      tried++;
      const d = draftFromLines(builderLong({ seed: 1000 + tried, scenes: 96 + Math.floor(r() * 10), loose: true })), before = build.builderProblems(d, raw, L, [], "long");
      if (before.length) { for (const x of before) { const k = x.split(/[ :]/)[0]; refusals.set(k, (refusals.get(k) ?? 0) + 1); } continue; }
      inside++;
      for (let k = 0; k < 4; k++) {
        const P = paces(d), scale = k < 3 ? P[k] : P[0] + r() * (P[2] - P[0]), t = build.estimateTiming(d.scenes, scale, 60), built = build.buildShots(d, t, raw, L, { kind: "long", most: 2 });
        assert.ok(built.plans.length, `script ${tried} at pace ${scale.toFixed(3)}: ${built.problems.join("; ")}`);
        assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(built.plans[0].shots)).problems, [], `script ${tried} at pace ${scale.toFixed(3)}`);
        assert.deepEqual(builtPlanProblems(built.plans[0].shots, d, t, catalogue, L, "long").problems, [], `script ${tried} at pace ${scale.toFixed(3)}: the rules the producer refuses a built plan on`);
        const v = stays(built.plans[0].shots);
        assert.equal(v.findIndex((w, i) => i > 1 && v[i - 2] === w), -1, `script ${tried} at pace ${scale.toFixed(3)}: a world comes back with one place between`);
        steady++;
      }
      for (let k = 0; k < 2; k++) {
        const t = uneven(d, r, 0.9 + 0.2 * r(), 0.06), built = build.buildShots(d, t, raw, L, { kind: "long", most: 2 });
        wobbly++;
        if (built.plans.length) { assert.deepEqual(kit.buildPlan(kitScript(d), t, clone(built.plans[0].shots)).problems, [], `script ${tried}, uneven pace`); wobblyOk++; }
        else assert.match(built.problems[0], /^[a-z-]+(-time)? ?s?\d*:|^[a-z-]+ s\d+:|^peak:|^worlds|^repeat|^parts|^camera|^foreshadow|^length|^organ-cells|^subjects|^shot-time/, "a refusal always names its rule");
      }
    }
    assert.ok(inside >= 12, `only ${inside} of ${tried} random long scripts were inside the bounds (refusals: ${[...refusals].map(([k, v]) => `${k} ${v}`).join(", ")})`);
    // an uneven pace can leave the bounds the writer was held to, so a build may be refused there, always with its rule
    const UNEVEN_REFUSED_MOST = 0.1;
    assert.ok(wobbly - wobblyOk <= UNEVEN_REFUSED_MOST * wobbly, `with an uneven pace ${wobbly - wobblyOk} of ${wobbly} long builds were refused, and at most ${UNEVEN_REFUSED_MOST * 100}% may be`);
    console.log(`  long builder property: ${inside} random long scripts inside the bounds (of ${tried} drawn); ${steady} of ${steady} steady-pace builds legal; ${wobblyOk} of ${wobbly} uneven-pace builds legal`);
  });

  await test("long video: a test of a long video pays for one voice run only, and every other piece keeps its own limit", () => {
    assert.equal(pieceVoiceLimit({ mode: "test", kind: "long" }), VOICE_COST.long.job);
    assert.equal(pieceVoiceLimit({ mode: "test", kind: "long" }), 1.5, "the owner's approval for the long test (2026-12-17)");
    assert.deepEqual([pieceVoiceLimit({ mode: "real", kind: "long" }), pieceVoiceLimit({ mode: "test", kind: "short" }), pieceVoiceLimit({ mode: "real", kind: "short" })], [VOICE_COST.long.piece, VOICE_COST.short.piece, VOICE_COST.short.piece]);
  });

  await test("long video: the Claude starts its final checks need, as the checks count them", async () => {
    // imported here, not at the top: flat-starts.ts imports this file for its fixture, and a cycle of top-level imports
    // left `npx tsx scripts/flat-starts.ts` with no arguments waiting on itself (review 13)
    const { codeStarts } = await import("./flat-starts.js");
    const d = good(), t = build.readTiming(d, "usual", 60), plan = build.builderPlans(d, t, raw, L, [], { kind: "long" }).plans.find(x => !builtPlanProblems(x.shots, d, t, catalogue, L, "long").problems.length);
    assert.ok(plan, "the fixture has a plan");
    const c = codeStarts("long", plan!.shots, t, raw);
    // 589 s and 195 shots: 5 medical parts of up to 120 s, 30 clips of 20 s in calls of 3, and 298 anatomy frames in calls of 40
    assert.deepEqual([c.medical, c.picture, c.anatomy], [5, 10, 8], JSON.stringify(c));
    assert.ok(c.total >= 35 && c.total <= 45, JSON.stringify(c));
  });

  if (!fixtures) return;
  // ---- the producer, with the long builder on and the real catalogue in place of the fixtures' stand-in ----
  const on = (w: any, limits: typeof LIMITS) => { const was = w.deps.supported; w.deps = { ...w.deps, limits: { ...limits, builder: { short: true, long: true } }, supported: () => ({ ...was(), catalogue }) }; };
  const writes = (w: any) => { w.answer["flat-writer"] = (_o: unknown, task: any) => ({ ...builderLong(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) }); };
  // the voice at the usual pace, in place of the fixtures' own (which reads every word in 0.28 s)
  const voiced = (w: any) => { w.tool.voice = (_p: unknown, args: string[]) => { const script = JSON.parse(readFileSync(args[args.indexOf("--script") + 1], "utf8")); writeFileSync(args[args.indexOf("--timing") + 1], JSON.stringify(build.estimateTiming(script.scenes, 1, 60))); }; };

  await test("long builder: a long video's shots are built in code, checked by the kit before and after the voice, with no shot planner call", async () => {
    const w = fixtures.world();
    on(w, fixtures.limits); voiced(w);
    const { p } = fixtures.newPiece(w, { kind: "long" });
    const seen: string[][] = [], keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => { if (/validate\.mjs$/.test(args[0] ?? "")) seen.push(args); return keep(cmd, args, o); };
    w.answer["flat-writer"] = (_o: unknown, task: any) => {
      assert.deepEqual([task.input.format, task.input.kind], ["builder", "long"]);
      assert.deepEqual([task.schema.properties.lines.maxItems, "rehooks" in task.schema.properties, "rehook_scene" in task.schema.properties], [320, true, false]);
      assert.equal(task.input.builder_rules.worlds_least, 9);
      return { ...builderLong(), settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w, "script");
    assert.equal(w.counts.voice, undefined);
    const { cinematicInput } = await import("../src/flat/cinematic.js");
    const review = cinematicInput(p, w.deps);
    assert.deepEqual(kit.buildPlan(review.script, review.timing, clone(review.shots)).problems, []);
    const original = p.json("facts.json");
    p.write("facts.json", { ...original, opened: [] });
    assert.throws(() => cinematicInput(p, w.deps), /checkpoint/);
    p.write("facts.json", original);
    await fixtures.runJob(w, "shots");
    assert.equal(p.state.status, "making", String(p.state.reason));
    const draft = p.json("draft.json") as Draft, shots = p.json("shots.json") as Shots;
    assert.deepEqual([draft.lines!.length > 150, draft.rehooks.length > 8, shots.format, shots.shots.length > 150], [true, true, "16:9", true]);
    assert.deepEqual([w.counts["flat-shots"], w.counts["flat-writer"], w.counts.voice], [undefined, 1, 1], "no shot planner call");
    const before = seen.filter(a => a[2].endsWith("timing-est.json")), after = seen.filter(a => a[2].endsWith("timing.json"));
    assert.equal(before.length, 3, "the kit checked a plan at the usual pace, a fast read and a slow read, before the voice");
    assert.ok(after.length >= 1 && seen.indexOf(before.at(-1)!) < seen.indexOf(after[0]), "and the plan built on the real word times, after it");
    assert.deepEqual(kit.buildPlan(p.json("script.json"), p.json("timing.json"), clone(shots)).problems, []);
    assert.equal((p.json("peak-check.json") as any).tried.at(-1).result, "ok");
  });

  await test("long builder: a long script from before the builder format keeps the AI shot planner", async () => {
    const w = fixtures.world();
    const { p } = fixtures.newPiece(w, { kind: "long" });
    await fixtures.runJob(w, "voice");                      // the fixtures' own writer: the scenes format, with no lines
    assert.equal((p.json("draft.json") as Draft).lines, undefined);
    w.deps.limits = { ...fixtures.limits, builder: { short: true, long: true } };
    await fixtures.runJob(w, "shots");
    assert.deepEqual([w.counts["flat-shots"], p.has("shots.json")], [1, true], `${p.state.status}: ${p.state.reason}`);
  });

  await test("long builder: a script the builder refuses goes back to the writer with the rule, and no voice is paid for", async () => {
    const w = fixtures.world();
    on(w, { ...fixtures.limits, scriptFixes: 0 }); voiced(w);
    const { p } = fixtures.newPiece(w, { kind: "long" });
    const problems: string[][] = [];
    w.answer["flat-writer"] = (_o: unknown, task: any) => {
      problems.push(task.input.problems_to_fix);
      const r = builderLong(); r.lines.at(-1)!.pictures = [{ world: "space", subject: "home" }];
      return { ...r, settled: task.input.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
    };
    await fixtures.runJob(w);
    assert.deepEqual([p.state.status, w.counts.voice, w.counts.validate], ["skipped", undefined, undefined], String(p.state.reason));
    assert.ok(problems.length >= 2 && problems[1].some(x => /in a long video the reward's first picture needs a subject that fills the wide frame/.test(x)), problems[1]?.join(" | "));
  });

  await test("long builder: a validator that never finished pauses a long video's build, and the script and the paid voice stay", async () => {
    const w = fixtures.world();
    on(w, fixtures.limits); voiced(w); writes(w);
    const { p } = fixtures.newPiece(w, { kind: "long" });
    let down = true; const keep = w.deps.exec;
    w.deps.exec = async (cmd: string, args: string[], o: unknown) => (down && /validate\.mjs$/.test(args[0] ?? "") && args[2].endsWith("timing.json") ? { code: 1, out: Buffer.from(""), err: "FAILED browserType.launch: the browser closed" } : keep(cmd, args, o));
    await fixtures.runJob(w, "shots");
    assert.deepEqual([p.state.status, p.state.reason, p.state.step], ["paused", "tool", "shots"]);
    down = false; p.state.status = "making"; p.save();
    await fixtures.runJob(w, "shots");
    assert.deepEqual([p.has("shots.json"), w.counts["flat-writer"], w.counts.voice, w.counts["flat-shots"]], [true, 1, 1, undefined], `${p.state.status}: ${p.state.reason}`);
  });
}
