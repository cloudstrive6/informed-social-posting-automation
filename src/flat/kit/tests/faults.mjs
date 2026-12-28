// Planted-fault tests: every check must catch its fault, and clean videos must pass.
//   node tests/faults.mjs [part of a test's name]
// This file tests the shot choices, the catalogue, the drawing and the hits. faults-files.mjs tests the pixels, words, covers and files.
import { spawnSync } from "node:child_process"; import { readFileSync } from "node:fs"; import { fileURLToPath } from "node:url";
import { openKit } from "../lib/browser.mjs";
import { DrawChecks, CHECKS, READ_TIME } from "../lib/checks.mjs";
import { dryRun } from "../lib/dry.mjs";
import { FILM_LIMITS } from "../lib/film.mjs";
import { BAR, careZones, checkHits, makeHits, peakPlace } from "../lib/music.mjs";
import { PIXEL_CHECKS } from "../lib/pixels.mjs";
import { CAT, buildPlan, habit, habitProblems, makeCaptions, readRecent, sameWay } from "../lib/plan.mjs";
import { chartValue, losesCondition, numberWords, toDigits } from "../lib/text.mjs";
import { fileFaults } from "./faults-files.mjs";
import { FILL, GALLERIES, LINES, build, lineFor } from "./gallery.mjs";
import { fakeTiming } from "./timing.mjs";

const only = process.argv[2] || "", caught = new Set(); let failed = 0, count = 0;
const result = (ok, name, why = "") => { count++; if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : "  " + why}`); };
const runs = (...names) => !only || names.some(n => n.includes(only));
const clone = o => JSON.parse(JSON.stringify(o)), plan = f => buildPlan(f.script, f.timing, f.shots);
const L = (text, part, props, more = {}) => ({ text, shots: [["", part, props]], ...more });

/* ---------- clean videos pass, including the catalogue's own example */
const example = () => ({ script: clone(CAT.example.script), timing: fakeTiming(CAT.example.script, 0.82), shots: clone(CAT.example.shots) });
if (!only || only === "clean") for (const [n, make] of Object.entries({ ...GALLERIES, "catalogue's example": example })) { const p = plan(make()); let bad = p.problems; if (p.plan) bad = (await dryRun(p.plan, { workers: 4 })).problems.map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`); result(!bad.length, `clean: ${n} passes`, bad.slice(0, 5).join("; ")); }

/* ---------- a video with no hook opens with 'open' and no title (a myth-bust Short), and renders */
if (runs("open")) { const f = example(); delete f.script.hook_text; f.shots.shots[0] = { ...f.shots.shots[0], part: "open", props: { world: "consult", subject: "clipboard", camera: "fast-push" } }; const p = plan(f); let bad = p.problems; if (p.plan) { try { bad = (await dryRun(p.plan, { workers: 4 })).problems.map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`); } catch (e) { bad = [`it crashed: ${e.message}`]; } } else if (!bad.length) bad = ["no plan"]; result(!bad.length, "open: a video with no hook title opens with 'open' and renders", bad.slice(0, 5).join("; ")); }

/* ---------- the loop: a Short whose last scene has other limits than its first. The loop brings the first limits back, and
   they are the first frame's own (same box, words and name), fully up by the last frame and needing no reading time of their
   own. Until 2026-12-15 their new name failed "limit-9 doesn't match the first frame" though the pixels matched */
if (runs("loop-limits")) {
  const first = L("If you feel faint after a meal, sit down and rest for a while.", "look", { world: "consult", subject: "clipboard", camera: "fast-push" }, { limits: ["Made-up example for testing only."] });
  const last = L("A calm walk after dinner can feel good.", "look", { world: "space", subject: "shoe" }, { limits: ["Another made-up limit for testing."] });
  const p = plan(build("short", { lines: [first, FILL[1], FILL[2], FILL[4], last], pad: false })); let bad = p.problems;
  if (p.plan) bad = (await dryRun(p.plan, { workers: 4 })).problems.map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`);
  result(!bad.length, "loop-limits: other limits at the end still loop back to the first frame's own", bad.slice(0, 4).join("; "));
}

/* ---------- the catalogue explains everything the planner needs, and each example passes the validator */
function catalogueProblems(cat) {
  const out = [], told = (x, what) => { for (const k of ["allowed", "use", "example"]) if (x?.[k] === undefined || x[k] === "") out.push(`${what}: no ${k}`); if (typeof x?.required !== "boolean") out.push(`${what}: doesn't say if it's required`); };
  const ex = cat.example, files = { script: ex.script, timing: fakeTiming(ex.script, 0.82), shots: ex.shots }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const p of buildPlan(files.script, files.timing, files.shots).problems) out.push(`example: ${p}`);
  for (const k of Object.keys(ex.shots)) if (!cat.fields[k]) out.push(`fields: ${k} isn't explained`);
  for (const k of Object.keys(ex.shots.shots[0])) if (!cat.fields.shots?.each?.[k]) out.push(`fields: shots.${k} isn't explained`);
  for (const [k, f] of Object.entries(cat.fields)) { told(f, `fields.${k}`); if (!(k === "shots" ? f.example?.length && f.example.every((s, i) => same(s, ex.shots.shots[i])) : same(f.example, ex.shots[k]))) out.push(`fields.${k}: its example isn't from the tested example`); }
  for (const [k, f] of Object.entries(cat.fields.shots?.each || {})) { told(f, `fields.shots.${k}`); if (!ex.shots.shots.some(s => same(s[k], f.example))) out.push(`fields.shots.${k}: its example isn't from the tested example`); }
  for (const [name, part] of Object.entries(cat.parts)) {
    const walk = p => { if (!cat.propTypes[p.type]) out.push(`propTypes: ${p.type} isn't explained`); if (p.item) walk(p.item); if (p.props) Object.values(p.props).forEach(walk); }; Object.values(part.props).forEach(walk);
    if (!part.example || !part.use || !part.never) { out.push(`parts.${name}: no example, use or never`); continue; }
    const line = L(part.example.scene, name, part.example.props, { care: part.example.care, limits: part.example.limits }), first = true, f = build(part.formats.includes("9:16") ? "short" : "long", { lines: [...(first ? [FILL[0]] : []), line, FILL[2]] });
    for (const p of plan(f).problems) if (p.startsWith(`shot g${first ? 2 : 1}`) || p.startsWith(`scene g${first ? 2 : 1}`)) out.push(`parts.${name}: its example fails: ${p}`);
  }
  for (const [k, w] of Object.entries(cat.worldGuide)) if (!w.shows || !w["good-for"] || !w["could-suggest"] || !w.never) out.push(`worlds.${k}: not fully explained`);
  for (const [k, b] of Object.entries(cat.backdrops)) if (!b.for) out.push(`backdrops.${k}: not explained`);
  for (const [k, b] of Object.entries(cat.backdrops)) if (b.formats !== undefined && !(Array.isArray(b.formats) && b.formats.length && b.formats.every(f => Object.hasOwn(cat.formats, f)))) out.push(`backdrops.${k}: formats must list known formats`);
  for (const f of Object.keys(cat.formats)) if (!Object.values(cat.backdrops).some(b => !(b.needs || []).length && (b.formats ?? [f]).includes(f))) out.push(`backdrops: no backdrop fits any ${f} video`);
  const seen = new Map(); for (const list of ["parts", "worldGuide", "subjects", "backdrops", "formats"]) for (const n of Object.keys(cat[list])) { if (seen.has(n)) out.push(`${n} is in both ${seen.get(n)} and ${list}, so its count isn't clear`); seen.set(n, list); }
  /* the names the producer reads */
  const list = x => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === "string" && v);
  if (!list(cat.features) || cat.features.some(f => !["camera", "foreshadow", "world"].includes(f))) out.push("features: must list only camera, foreshadow and world");
  if (!list(cat.cameras) || !list(cat.worlds)) out.push("cameras and worlds must be lists of names");
  else for (const [name, p] of Object.entries(cat.parts)) {
    if (typeof p.foreshadow !== "boolean") out.push(`parts.${name}: foreshadow must be true or false`);
    if (!p.props.camera || p.props.camera.values.some(v => !cat.cameras.includes(v))) out.push(`parts.${name}: its camera values must come from cameras`);
    if (p.props.world && p.props.world.values.some(v => !cat.worlds.includes(v))) out.push(`parts.${name}: its world values must come from worlds`);
    if (p.foreshadow !== !!p.props.foreshadow) out.push(`parts.${name}: foreshadow and its prop disagree`);
  }
  for (const k of list(cat.cameras) ? cat.cameras : []) if (!cat.cameraGuide?.[k]?.framing) out.push(`cameraGuide.${k}: missing`);
  for (const k of list(cat.worlds) ? cat.worlds : []) if (!cat.worldGuide?.[k]) out.push(`worldGuide.${k}: missing`);
  return out;
}
if (runs("catalogue")) {
  const now = catalogueProblems(CAT); result(!now.length, "catalogue: everything is explained, and every example is valid", now.slice(0, 4).join("; "));
  const broken = (name, want, change) => { const c = clone(CAT); change(c); const got = catalogueProblems(c); result(got.some(p => want.test(p)), `catalogue: ${name}`, JSON.stringify(got.slice(0, 2))); };
  for (const k of Object.keys(CAT.fields)) broken(`"${k}" isn't explained`, new RegExp(`fields: ${k} isn't`), c => { delete c.fields[k]; });
  for (const k of Object.keys(CAT.fields.shots.each)) broken(`a shot's "${k}" isn't explained`, new RegExp(`shots.${k} isn't`), c => { delete c.fields.shots.each[k]; });
  broken("a backdrop kept to an unknown format", /backdrops.fat-cells: formats must list known formats/, c => { c.backdrops["fat-cells"].formats = ["16x9"]; }); broken("a format with no backdrop for any topic", /no backdrop fits any 9:16 video/, c => { c.backdrops["mixed-cells"].formats = ["16:9"]; });
  broken("a field has no example", /fields.backdrop: no example/, c => { delete c.fields.backdrop.example; }); broken("a field's example isn't the tested one", /isn't from the tested/, c => { c.fields.backdrop.example = "planets"; });
  broken("the whole example is wrong", /example: shot c/, c => { c.example.shots.shots[2].props.items[0] = "words nobody says"; }); broken("a part's example is wrong", /parts.look: its example fails/, c => { c.parts.look.example.props.text = "words nobody says"; });
  broken("a part has no example", /parts.number: no example/, c => { delete c.parts.number.example; }); broken("a prop type isn't explained", /propTypes: highlight/, c => { delete c.propTypes.highlight; });
  broken("a world doesn't say what it's good for", /worlds.space/, c => { delete c.worldGuide.space["good-for"]; }); broken("one name is in two lists", /count isn't clear/, c => { c.worldGuide.stomach = c.worldGuide.space; });
  broken("features lists something that isn't there", /features/, c => { c.features.push("lighting"); }); broken("cameras isn't a list of names", /lists of names/, c => { c.cameras = c.cameraGuide; });
  broken("foreshadow as a string", /foreshadow must be true or false/, c => { c.parts.look.foreshadow = "true"; }); broken("a part with no foreshadow value", /foreshadow must be true or false/, c => { delete c.parts.chart.foreshadow; });
  broken("a camera move that isn't in cameras", /camera values must come from cameras/, c => { c.parts.look.props.camera.values.push("zoom"); }); broken("a world that isn't in worlds", /world values must come from worlds/, c => { c.parts.look.props.world.values.push("moon"); });
}

/* ---------- choices: each change must give a problem that matches */
const base = () => build("short", { lines: [...lineFor("open", "look", "number", "items", "advice"), ...FILL] });
const choice = (name, want, change, make = base) => { if (!runs(`choice: ${name}`)) return; const f = clone(make()); change(f); let got; try { got = plan(f).problems; } catch (e) { got = ["crashed: " + e.message]; } result(got.some(p => want.test(p)) && !got.some(p => p.startsWith("crashed")), `choice: ${name}`, `got ${JSON.stringify(got.slice(0, 3))}`); };
const shot = (f, i) => f.shots.shots[i], P = (f, i) => shot(f, i).props;
/** one line, then ordinary ones */
const one = (text, part, props, more) => () => build("short", { lines: [L(text, part, props, more), ...FILL] });

for (const k of Object.keys(CAT.fields).filter(k => CAT.fields[k].required)) choice(`no "${k}"`, new RegExp(`"${k}" is missing|needs one peak`), f => { delete f.shots[k]; });
for (const k of ["id", "scene", "at", "part", "props"]) choice(`a shot with no "${k}"`, /^shot/, f => { delete shot(f, 1)[k]; });
choice("unknown part", /unknown part/, f => { shot(f, 1).part = "planet"; });
choice("a part named like a built-in", /unknown part/, f => { shot(f, 1).part = "constructor"; });
choice("unknown prop", /unknown field/, f => { P(f, 1).colour = "red"; });
choice("a position in the props", /unknown field/, f => { P(f, 1).x = 40; });
choice("unknown top-level field", /unknown field/, f => { f.shots.code = "alert(1)"; });
choice("text that isn't in the script", /isn't in the scene/, f => { P(f, 1).text = "This habit cures everything"; });
choice("a number that isn't in the script", /isn't in the scene/, f => { P(f, 2).value = "about ninety percent"; });
choice("a number without its 'about'", /in front of the number/, f => { P(f, 2).value = "forty-two percent"; });
choice("a phrase that loses its 'not'", /leaves out a "not"/, f => { P(f, 0).text = "a sign of danger"; delete P(f, 0).highlight; }, one("This is not a sign of danger on its own for most people.", "look", { world: "consult", text: "This is not a sign" }));
choice("words spoken after the shot ends", /spoken after this shot/, f => { f.shots.shots.splice(2, 0, { id: "late", scene: "g2", at: 6, part: "look", props: { world: "space" } }); P(f, 1).text = "write down what you notice"; });
choice("a subject that isn't listed", /not an allowed choice/, f => { P(f, 1).subject = "syringe"; });
choice("a subject the scene never mentions", /never mentions/, f => { P(f, 0).subject = "lungs"; });
choice("a clock dial in a scene about weight", /could mislead/, f => { P(f, 0).subject = "clock"; }, one("Your weight can change from morning to night, and that is normal at any time.", "look", { world: "desk", subject: "notebook" }));
choice("an unknown backdrop", /unknown backdrop/, f => { f.shots.backdrop = "stars"; });
choice("a backdrop off the topic", /doesn't fit/, f => { f.shots.backdrop = "fat-cells"; });
{ const fat = () => build("short", { backdrop: "fat-cells", lines: [L("Fat is a living tissue that your body uses in many ways.", "look", { world: "drifting-cells", text: "a living tissue" }), ...lineFor("items")] });
  choice("the fat-cells backdrop in a Short", /'fat-cells' backdrop isn't for a 9:16 video\. Use mixed-cells/, () => {}, fat);
  if (runs("choice: a Short about fat is never offered the fat-cells backdrop")) { const p = plan({ ...fat(), shots: { ...fat().shots, backdrop: "mixed-cells" } }); result(!!p.plan && !p.plan.fits.includes("fat-cells") && p.plan.fits.includes("mixed-cells"), "choice: a Short about fat is never offered the fat-cells backdrop", JSON.stringify(p.plan ? p.plan.fits : p.problems.slice(0, 2))); } }
choice("a shot that's too short", /lasts/, f => { f.shots.shots.splice(1, 0, { id: "q", scene: "g1", at: 1, part: "look", props: { world: "consult" } }); });
choice("a chapter in a Short", /isn't allowed in 9:16/, f => { Object.assign(shot(f, 1), { part: "chapter", props: { world: "space", title: "write down what you notice" } }); });
choice("a Short in 16:9", /can't use/, f => { f.shots.format = "16:9"; });
choice("a first shot that isn't at the start", /first word/, f => { shot(f, 0).at = 2; });
choice("a scene that shares a shot but has other limits", /no shot starts/, f => { f.shots.shots.splice(2, 1); });
choice("shots out of order", /out of order/, f => { [f.shots.shots[1], f.shots.shots[2]] = [f.shots.shots[2], f.shots.shots[1]]; });
choice("an advice scene without the advice part", /advice scenes need the advice part/, f => { Object.assign(shot(f, 4), { part: "look", props: { world: "space" } }); });
choice("part of the advice line", /whole sentence/, f => { P(f, 4).text = "so ask your prescriber"; });

/* places: any listed place may be used for any topic. Only the medical rules and the variety rules limit them */
choice("a place that isn't listed", /not a world this part can use/, f => { P(f, 1).world = "planet"; });
choice("a place this part can't use", /not a world this part can use/, f => { P(f, 2).world = "kitchen"; });
choice("a body part the scene never names", /shows one part of the body/, f => { P(f, 1).world = "liver-tissue"; delete P(f, 1).subject; });
choice("nerves for a worry", /shows one part of the body/, f => { P(f, 0).world = "nerves"; }, one("Feeling worried about this is very common, and you can ask about it.", "look", { world: "bedroom" }));
choice("a place that can't hold its subject", /can't hold/, f => { P(f, 1).world = "kitchen"; });
choice("a place that needs a subject", /needs a subject/, f => { delete P(f, 1).subject; });
choice("a place filling over a third of the video", /becoming a fixed background/, f => { for (const i of [0, 1, 5, 6, 8, 9]) Object.assign(shot(f, i), { part: "look", props: { world: "space" } }); });
choice("four shots in a row in one place", /four shots in a row/, f => { for (const i of [5, 6, 7, 8]) Object.assign(shot(f, i), { part: "look", props: { world: "path" } }); });
choice("too few places", /different worlds/, f => { f.shots.shots.forEach((s, i) => Object.assign(s, { part: "look", props: { world: ["space", "path", "bedroom"][i % 3] } })); });
choice("words on most 'look' shots", /more than half of the 'look' shots/, f => { f.shots.shots.forEach((s, i) => { if (i !== 4 && i !== 2) Object.assign(s, { part: "look", props: { world: ["space", "path", "bedroom", "landmark"][i % 4], text: f.script.scenes[i].text.split(" ").slice(0, 4).join(" ") } }); }); });
if (runs("sharing: scenery")) for (const w of ["space", "path", "landmark", "bedroom"]) { const p = plan(one("Your kidneys help keep your fluids in balance every single day, all year.", "look", { world: w, text: "keep your fluids in balance" })()); result(!!p.plan, `sharing: scenery such as '${w}' may be used for any topic`, p.problems.slice(0, 2).join("; ")); }
if (runs("habit")) {
  const p = plan(example()).plan, me = habit(p), other = { id: "other", first: "kitchen", main: "kitchen", worlds: ["kitchen", "desk"] }, says = (list, re) => habitProblems(p, list).some(x => re.test(x));
  result(!habitProblems(p, []).length && !habitProblems(p, [other, other, other]).length && !habitProblems(p, [{ ...other, first: me.first }]).length, "habit: a different video passes");
  result(says([{ ...other, first: me.first }, { ...other, id: "o2", first: me.first }], /also opened in/), "habit: the third video in a row that opens in one place"); result(says([{ ...other, main: me.main }, { ...other, id: "o2", main: me.main }], /main world/), "habit: the third video in a row with one main place");
  result(says([{ ...me, id: "o1" }], /exactly the same worlds/), "habit: the same places as the last video"); result(!habitProblems(p, [{ ...me }]).length, "habit: a re-render with its own entry in the list doesn't compare with itself"); result(says([{ id: 1 }], /damaged/) && says("x", /damaged/) && says([{ shots: [null] }], /damaged/), "habit: a damaged list");
  const old = { format: "9:16", shots: [{ props: {} }, { props: { camera: "truck" } }] }; result(!habitProblems(p, [old, old, other]).length && readRecent([old, other, old]).skipped === 2 && readRecent([old]).list.length === 0, "habit: an older shots.json with no worlds is skipped and counted, not damaged");
}

/* conditions and instructions. These use only grammar and word order, never medical meaning */
const loses = (name, text, phrase, limits) => choice(name, /leaves out its condition/, f => { P(f, 0).text = phrase; }, one(text, "look", { world: "consult" }, limits ? { limits } : {}));
loses("an action without the 'if' before it", "If you feel faint after a meal, sit down and rest for a while.", "sit down and rest");
loses("an action without the 'if' after it", "Sit down and rest for a while if you feel faint after a meal.", "Sit down and rest");
loses("an action without its 'unless'", "Keep to the same plan each week, unless your prescriber changes it.", "Keep to the same plan");
loses("a claim without its 'while'", "People kept the weight off while they stayed on the treatment for years.", "People kept the weight off");
if (runs("choice: conditions")) {
  const w = s => s.split(" "), a = w("If you feel faint, sit down."); result(losesCondition(a, { start: 4, end: 6 }) !== null && losesCondition(a, { start: 0, end: 6 }) === null, "choice: conditions: the whole sentence passes, and the action alone doesn't");
  result(losesCondition(a, { start: 4, end: 6 }, ["Only if you feel faint."]) === null || losesCondition(a, { start: 4, end: 6 }, ["If you feel faint"]) === null, "choice: conditions: one that its limits show is enough");
}
choice("an instruction in a scene with limits that don't hold its condition", /leaves out its condition/, f => { P(f, 0).text = "sit down and rest"; }, one("If you feel faint after a meal, sit down and rest for a while.", "look", { world: "consult" }, { limits: ["Made-up example for testing only."] }));

/* care comes only from script.json */
const careful = () => build("short", { lines: [FILL[0], ...lineFor("items", "warning", "urgent-help", "advice"), ...FILL.slice(1)] });
choice("a scene with no care", /care must be/, f => { delete f.script.scenes[1].care; });
choice("a care value that isn't allowed", /care must be/, f => { f.script.scenes[1].care = "careful"; });
choice("a care value that isn't text", /care must be/, f => { f.script.scenes[1].care = ["none"]; });
choice("the warning part in a scene with care none", /warning doesn't suit a scene whose care is none/, f => { f.script.scenes[2].care = "none"; }, careful);
choice("the urgent-help part in a warning scene", /urgent-help doesn't suit a scene whose care is warning/, f => { f.script.scenes[3].care = "warning"; }, careful);
choice("the advice part in a scene with care none", /advice doesn't suit a scene whose care is none/, f => { f.script.scenes[4].care = "none"; }, careful);
choice("a food part in a warning scene", /items doesn't suit a scene whose care is warning/, f => { f.script.scenes[1].care = "warning"; }, careful);
for (const [i, care, need] of [[2, "warning", "warning"], [3, "urgent", "urgent-help"]]) {
  choice(`a ${care} scene without its own part`, new RegExp(`${care} scenes need the ${need} part`), f => { Object.assign(shot(f, i), { part: "look", props: { world: "space" } }); }, careful);
  choice(`a ${care} scene split into two shots`, /needs exactly one shot/, f => { f.shots.shots.splice(i + 1, 0, { id: "x", scene: f.script.scenes[i].id, at: 8, part: "look", props: { world: "consult" } }); }, careful);
  choice(`a ${care} scene whose own part starts late`, /starting at word 0|must start at its first word/, f => { shot(f, i).at = 3; }, careful);
}
choice("another part's words in a breathing scene", /only its own part can have words/, f => { P(f, 1).text = "let your shoulders drop"; }, () => build("short", { lines: [FILL[0], L("Sit down somewhere quiet and let your shoulders drop as you rest.", "look", { world: "space" }, { care: "breathing" }), ...FILL.slice(1)] }));
choice("urgent help as the first shot", /first shot can't be urgent-help/, () => {}, () => build("short", { lines: [...lineFor("urgent-help"), ...FILL] }));
choice("an urgent scene that shares the shot before it", /its care differs|needs exactly one shot/, f => { f.shots.shots.splice(3, 1); }, careful);
choice("a scene with care none that stays on an urgent shot", /its care differs/, f => { f.script.scenes[4].care = "none"; f.shots.shots.splice(4, 1); }, careful);
choice("overlapping scene times", /scene times overlap/, f => { f.timing.scenes[1].start = f.timing.scenes[0].end - 0.2; });

/* the one peak */
const word = (f, t, ok = () => true) => { const all = f.timing.scenes.flatMap(s => s.words.map((w, at) => ({ scene: s.id, at, w }))).filter(x => ok(x.w)); const { scene, at } = all.reduce((a, b) => (Math.abs(b.w.start - t) < Math.abs(a.w.start - t) ? b : a)); return { scene, at }; };
choice("a list of two peaks", /needs one peak/, f => { f.shots.peak = [f.shots.peak, f.shots.peak]; });
choice("a peak with an extra field", /peak: unknown field/, f => { f.shots.peak.t = 9; });
choice("a peak on a word that doesn't exist", /isn't one of the script's words/, f => { f.shots.peak.at = 99; });
choice("a peak in an unknown scene", /isn't one of the script's words/, f => { f.shots.peak.scene = "g99"; });
choice("a peak in the first 2 s", /too close to the start/, f => { f.shots.peak = word(f, 1.4); });
choice("a peak near the end", /too close to the end/, f => { f.shots.peak = word(f, f.timing.duration - 3); });
choice("a peak in a care scene", /in or beside a care scene/, f => { f.shots.peak = word(f, (f.timing.scenes[2].start + f.timing.scenes[2].end) / 2); }, careful);
choice("a peak just after a care scene", /in or beside a care scene/, f => { f.shots.peak = { scene: "g6", at: 0 }; f.timing.scenes[4].end = f.timing.scenes[5].words[0].start - 0.1; }, careful);
choice("a peak 1.5 s before a care scene", /less than 2 s before a care scene/, f => { f.shots.peak = word(f, f.timing.scenes[2].start - 1.5); }, careful);
choice("a peak on a small linking word", /choose a clear word/, f => { f.shots.peak = word(f, f.timing.duration / 2, w => /^(the|and|your|about|with|then)$/i.test(w.w)); });
choice("a peak on a word that's too quick", /choose a clear word/, f => { const w = f.timing.scenes.find(s => s.id === f.shots.peak.scene).words[f.shots.peak.at]; w.end = w.start + 0.12; });
choice("a peak on its shot's first word", /at least 0.4 s after/, f => { f.shots.peak = { scene: "g3", at: 0 }; });
choice("a peak as its shot ends", /1.2 s before the shot ends/, f => { f.shots.peak = word(f, f.timing.scenes[3].words[0].start - 0.5); });
choice("a video too short for the music", /too short for the music/, f => { f.shots.peak = word(f, 6); }, () => ({ ...build("short", { lines: lineFor("open", "look"), pad: false }) }));

/* what each part shows must be what its scene says */
choice("guesses out of order", /spoken order/, f => { P(f, 0).guesses.reverse(); });
const med = () => build("short", { lines: [FILL[0], ...lineFor("medicine"), ...FILL.slice(1)] });
choice("a medicine that isn't in the list", /fixed list/, f => { P(f, 1).name = "this picture"; }, med);
choice("the wrong form of a medicine", /fixed list/, f => { P(f, 1).form = "tablet"; }, med);
choice("a form the scene doesn't say", /doesn't say this form/, f => { P(f, 1).form = "vial"; }, med);
choice("a medicine as the first shot", /can't be medicine/, () => {}, () => build("short", { lines: lineFor("medicine") }));
choice("one subject four times in a row", /four times in a row/, f => { for (const i of [0, 1, 2, 3]) Object.assign(shot(f, i), { part: i % 2 ? "look" : "open", props: { world: "desk", subject: "notebook" } }); });
choice("a chart with two units", /different units/, f => { f.script.scenes[0].text = f.script.scenes[0].text.replace("twenty percent", "twenty weeks"); f.timing.scenes[0].words.forEach((w, i, a) => { if (a[i - 1]?.w === "twenty" && w.w === "percent") w.w = "weeks"; }); P(f, 0).bars[1].value = "twenty weeks"; }, () => build("short", { lines: lineFor("chart") }));
choice("a chart of words that aren't a value", /honestly|has no number/, f => { P(f, 0).bars[1].value = "in group two"; }, () => build("short", { lines: lineFor("chart") }));
choice("a correction that comes first", /must come after/, f => { [P(f, 1).claim, P(f, 1).correction] = [P(f, 1).correction, P(f, 1).claim]; }, () => build("short", { lines: [FILL[0], ...lineFor("correction")] }));
choice("a signal without a receptor", /word this prop needs/, f => { P(f, 0).receptor = "on the cell"; }, () => build("short", { lines: lineFor("signal") }));
choice("a slow stomach the scene doesn't describe", /doesn't say what wave would show/, f => { f.script.scenes[0].text = f.script.scenes[0].text.replace("more slowly", "as usual"); f.timing.scenes[0].words.forEach(w => { if (w.w === "more") w.w = "as"; if (w.w === "slowly") w.w = "usual"; }); P(f, 0).word = "usual"; }, () => build("short", { lines: lineFor("wave") }));
choice("blood cells the scene never mentions", /doesn't say what follow would show/, f => { Object.assign(shot(f, 1), { part: "follow", props: { world: "inside-vessel", text: "write down what you notice" } }); });
choice("a rising line for words that say it levelled off", /don't say this direction/, f => { P(f, 1).stages[1].direction = "up"; }, () => build("short", { lines: [FILL[0], ...lineFor("trend")] }));
choice("a falling line for 'kept going, but more slowly'", /don't say this direction/, f => { P(f, 1).stages = [{ text: "kept going, but more slowly", direction: "down-gently" }]; }, () => build("short", { lines: [FILL[0], L("In this made-up study, it kept going, but more slowly, for months.", "trend", { world: "path", stages: [] }), ...FILL] }));
choice("a plane the script never mentions", /doesn't mention a plane/, f => { P(f, 1).traveller = "plane"; }, () => build("short", { lines: [FILL[0], ...lineFor("trend")] }));
if (runs("trend words")) result(sameWay("it did not fall", "down") === false && sameWay("rose and then fell", "up") === false && sameWay("fell slowly", "down") === false && sameWay("fell slowly", "down-gently"), "trend words: a negative, mixed or differently paced phrase never counts");

choice("a timing word that's different", /don't match the script/, f => { f.timing.scenes[1].words[2].w = "hurt"; });
choice("a missing timing word", /don't match the script/, f => { f.timing.scenes[1].words.splice(2, 1); });
choice("word times out of order", /out of order/, f => { f.timing.scenes[1].words[2].start = 0; });
choice("a duration that isn't whole frames", /whole number of frames/, f => { f.timing.duration += 0.004; });
choice("the wrong frame rate", /60/, f => { f.timing.fps = 30; });
choice("a bad script id", /bad id/, f => { f.script.id = "../x"; });
choice("a shot that isn't an object", /not an object/, f => { f.shots.shots[1] = 5; });
choice("one part three times in a row", /ask 3 times in a row/, f => { for (const i of [1, 2, 3]) Object.assign(shot(f, i), { part: "ask", props: { world: "consult", object: "talk", question: "x" } }); });
choice("'look' four times in a row", /look 4 times in a row/, f => { for (const i of [0, 1, 2, 3]) Object.assign(shot(f, i), { part: "look", props: { world: ["space", "path"][i % 2] } }); });
if (runs("sharing")) {
  const f = build("short", { lines: [...FILL, ...lineFor("advice"), L("Remember that.", "look", { world: "space" })], pad: false }), end = f.shots.shots.pop(), got = plan(f);
  result(!!got.plan && got.plan.shots.length === f.shots.shots.length && got.plan.captions.at(-1).words.at(-1).w === "that.", "sharing: a short closing scene with care none can stay on the advice shot", JSON.stringify([end.id, got.problems]));
  const g = build("short", { lines: [L("This line talks about breathing, a warning and urgent signs, as words only.", "look", { world: "desk", subject: "book", text: "as words only" }), ...FILL] }), free = plan(g).problems; result(!free.length, "sharing: care is never guessed from the words", JSON.stringify(free));
}
if (runs("numbers")) {
  let ok = true; for (let n = 0; n < 1000; n++) if (toDigits(numberWords(n).replace(/(ty) (one|two|three|four|five|six|seven|eight|nine)\b/g, "$1-$2"), true) !== String(n)) ok = false; result(ok, "numbers: 0 to 999 turn into the right digits");
  result(["up to four percent", "more than thirty percent", "one and three-quarters percent", "a fifty-two-week trial"].every(s => chartValue(s) === null) && chartValue("about fifteen to twenty-one percent").hi === 21, "numbers: a bar refuses values it can't show honestly");
}

if (runs("gallery")) { const a = GALLERIES.fast(); a.shots.shots[0].props.world = "changed"; a.script.scenes[0].text = "changed"; const b = GALLERIES.fast(); result(b.shots.shots[0].props.world !== "changed" && b.script.scenes[0].text !== "changed" && JSON.stringify(GALLERIES.fast()) === JSON.stringify(b), "gallery: fast() gives fresh objects every time"); }

/* ---------- pictures act out the words */
{ const walking = one("Two friends walk along the river path on a Sunday.", "look", { world: "space", subject: "shoe" });
  if (runs("choice: words")) { const p = plan(walking()); result(!p.problems.length, "words: a walking shoe under 'walk' passes", p.problems.slice(0, 2).join("; ")); }
  choice("an empty dock under 'walk', with nothing walking", /no shot acts it out/, f => { delete f.shots.shots[0].props.subject; }, walking); }

/* ---------- drawing: JavaScript run in the page before setup plants each fault. inject can also be a function of the plan */
const draw = async (id, name, lines, inject, kind = "short") => {
  if (!runs(`${id}: ${name}`)) return; caught.add(id);
  const f = build(kind, { lines: lines.flatMap(n => (typeof n === "string" ? lineFor(n) : [n])) }), p = plan(f); if (!p.plan) return result(false, `${id}: ${name}`, p.problems.slice(0, 3).join("; "));
  if (id === "text-fits") { const got = (await dryRun(p.plan)).problems; return result(got.some(q => q.id === id), `${id}: ${name}`); }   // this fault is in the files, not the drawing
  const js = typeof inject === "function" ? inject(p.plan) : inject, clean = (await dryRun(p.plan, { workers: 2 })).problems.filter(q => q.id === id), got = (await dryRun(p.plan, { workers: 2, inject: js })).problems;
  result(!clean.length && got.some(q => q.id === id), `${id}: ${name}`, clean.length ? `fails before the fault: ${clean[0].msg}` : `got ${[...new Set(got.map(q => q.id))].join(", ") || "nothing"}`);
};
const after = js => `K.hooks.after = t => { K.cur = 0; ${js}; K.cur = null; };`, wrap = (fn, js) => `{ const real = K.${fn}; K.${fn} = (...a) => { ${js} }; }`, timed = "K.hooks.before = t => { K.now = t; };", act = (part, js) => `{ const real = K.ACTS["${part}"]; K.ACTS["${part}"] = s => { const r = real(s); ${js}; return r; }; }`;
const label = (x, y, size = 40, o = "{}", s = "Not to scale") => `K.text("${s}", ${x}, ${y}, ${size}, "#ffffff", ${o})`, A = FILL[0], B = FILL[2];
await draw("text-fits", "limits that need too many lines", [{ ...A, limits: ["This made-up limit is long on purpose, so it needs far more room than the limit box has, even after it wraps onto several lines of small text.", "And this second made-up limit makes it longer still, so the two of them together can't possibly fit in there at all, whatever else is done.", "A third made-up limit takes up even more of the frame, right to the top, so that there's no room left for the picture or for its words.", "The fourth one makes quite sure of it, because it's just as long as the others, and it never says anything that's useful to anyone."] }], "");
await draw("text-cut", "a label past the edge", [A], after(label(1010, 700)));
await draw("text-cut", "a label under the app buttons", [A], after(label(900, 1290)));
await draw("text-cut", "words past the edge of their page", [A, "notes"], wrap("log", 'if (a[0].k === "sheet") a[0] = { ...a[0], w: a[0].w * 0.5 }; return real(...a);'));
await draw("text-overlap", "two labels on top of each other", [A], after(`${label(500, 1250)}; ${label(500, 1258, 40, '{ id: "second" }', "The claim")}`));
await draw("text-size", "a 20 px label", [A], after(label(500, 1250, 20)));
await draw("text-contrast", "grey words on a dark box", [A], after('K.text("Not to scale", 500, 1250, 40, "#35566b", { bg: "#0a2e43" })'));
await draw("read-time", "a label that shows for half a second", [A], after(`K.A(K.pr(t, 2, 0.2) * (1 - K.pr(t, 2.5, 0.2)), () => ${label(500, 1250, 40, '{ id: "brief" }')})`));
await draw("limits", "limits at 80%", [A, "number"], wrap("text", 'if (a[5]?.role !== "limit") return real(...a); K.A(0.8, () => real(...a));'));
await draw("advice", "the advice line shows for less than 3.5 s", [A, "advice"], wrap("log", 'if (a[0].k === "text" && /^props\\.text/.test(a[0].id) && a[0].role === "title" && K.cur === 1 && K.now < K.late) a[0] = { ...a[0], a: 0.5 }; return real(...a);') + timed + "K.late = 0; { const real = K.setup; K.setup = p => { K.late = p.shots[1].t1 - 3.2; return real(p); }; }");
await draw("advice", "a frozen picture behind the advice", [A, "advice"], p => `K.hooks.time = t => (t > ${p.shots[1].t0 + 1.2} && t < ${p.shots[1].t1 - 0.9} ? ${p.shots[1].t0 + 1.2} : t);`);
await draw("under-label", "a picture behind the title", [A], 'K.hooks.after = t => { const q = K.rec && K.rec.find(r => r.k === "text" && r.role === "title"); if (q) { K.cur = 0; K.subject("cell", t, q.x + q.w / 2, q.y, 60, { id: "extra" }); K.cur = null; } };');
await draw("under-label", "a page behind a label", [A], after(`K.log({ k: "sheet", id: "page", a: 1, x: 300, y: 1150, w: 400, h: 200 }); ${label(500, 1250)}`));
await draw("caption-clear", "a picture behind the caption", [A], after('K.subject("cell", t, 500, 1500, 60, { id: "extra" })'));
await draw("even-fade", "a label that fades apart from its thread", [A], after(`K.A(0.5, () => ${label(500, 1250, 40, '{ group: "pair1" }')}); K.log({ k: "pointer", id: "pair1", a: 1, to: [0, 0], target: "x", group: "pair1" })`));
await draw("pop", "a label that appears in one frame", [A], after(`if (t >= 3) ${label(500, 1250)}`));
await draw("pop", "a picture that jumps", ["look", A], wrap("subject", "if (a[1] > 3) a[2] += 130; return real(...a);"));
await draw("pop", "a picture that vanishes", ["look", A], wrap("subject", "if (a[1] > 3) return; return real(...a);"));
await draw("blink", "a label that shows for 6 frames", [A], after(`const u = (t - 3) * 60; if (u > 0 && u < 6) K.A(u < 1 || u > 5 ? 0.2 : 0.4, () => ${label(500, 1250, 40, '{ id: "blinker" }')})`));
await draw("full-screen", "a place that fills only 80% of the frame", [A], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], share: a[0].share * 0.8 }; return real(...a);'));
await draw("full-screen", "a place that isn't in the catalogue", [A], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], name: "planet" }; return real(...a);'));
await draw("full-screen", "a shot drawn in another listed place", [A], wrap("log", 'if (a[0].k === "world" && a[0].name === "space") a[0] = { ...a[0], name: "bedroom" }; return real(...a);'));
await draw("subject-size", "a tiny main subject", ["look", A], wrap("subject", 'if (a[5]?.id === "hero") a[4] *= 0.25; return real(...a);'));
await draw("change", "nothing happens for 5 s", [A, "number", "items"], "K.hooks.time = t => (t > 5.2 && t < 10.2 ? 5.2 : t);");
await draw("on-word", "a number that lights 1.2 s late", [A, "number"], act("number", "const f = r.state; r.state = t => f(t - 1.2)"));
await draw("on-word", "a signal that never fits its receptor", [A, "signal"], act("signal", "r.state = () => 0"));
await draw("repeat", "the same composition in neighbouring places", [A, "items", B, "notes"], wrap("setup", "const r = real(...a); r.visits[2].sig = r.visits[0].sig; return r;"));
await draw("repeat", "one composition used too often", [...FILL, "look", "open", "items"], wrap("setup", "const r = real(...a); r.visits.forEach((v, i) => { if (i % 3 === 0) v.sig = 'same'; }); return r;"));
await draw("transitions", "a second kind of scene change", [A, "items", B, "notes"], wrap("setup", "const r = real(...a); r.joins[1].kind = 'skin'; return r;"));
await draw("panels", "a window with a picture in it", [A], after('K.log({ k: "window", id: "window", a: 1 })'));
await draw("panels", "pages on screen most of the time", [A, "notes", "items", "compare", B], after('K.log({ k: "sheet", id: "page", a: 1, x: 0, y: 0, w: 5, h: 5 })'));
await draw("trend", "a line that rises when its words say it levelled off", [A, "trend"], wrap("log", 'if (a[0].k === "trend") a[0] = { ...a[0], ys: a[0].ys.map((y, i) => y - 80 * i) }; return real(...a);'));
await draw("trend", "a line without 'Not to scale'", [A, "trend"], wrap("text", 'if (a[5]?.role === "limit" && /not to scale/i.test(a[0])) return; return real(...a);'));
await draw("molecule", "carbon dioxide with a single bond", [A], 'K.MOLS["carbon-dioxide"].bonds[0][2] = 1;' + after('K.molecule("carbon-dioxide", 500, 1250, 17)'));
await draw("molecule", "straight water", [A], 'K.MOLS["water-molecule"].atoms[1][2] = 0; K.MOLS["water-molecule"].atoms[2][2] = 0;' + after('K.molecule("water-molecule", 500, 1250, 17)'));
await draw("molecule", "a glowing molecule", [A], after('K.ctx.save(); K.ctx.shadowBlur = 20; K.molecule("oxygen", 500, 1250, 17); K.ctx.restore()'));
await draw("text-shots", "a faint word of the next shot on top of this shot's words", [A], after('K.cur = 0; K.text("Not to scale", 540, 1000, 40, "#ffffff", { id: "planted0" }); K.cur = 1; K.A(0.01, () => K.text("Not to scale", 540, 1000, 40, "#ffffff", { id: "planted1" }))'));
await draw("wipe-label", "a label that stays up through a scene change", [A, "items"], wrap("tag", "const pw = K.placeWords; K.placeWords = 1; try { return real(...a); } finally { K.placeWords = pw; }"));
await draw("note-early", "a note while the first scene is still being said", [A, "items"], p => after(`if (t > ${p.scenes[0].start + 0.1} && t < ${p.scenes[0].end - 0.1}) { K.cur = ${p.shots.length - 1}; K.log({ k: "limits", id: "limitE", a: 1, x: 100, y: 1250, w: 400, h: 60 }); }`));
await draw("scale-note", "an oxygen close-up with its note taken away", [A, "oxygen-in"], wrap("text", 'if (a[5]?.role === "limit") return; return real(...a);'));
await draw("organ-cells", "far cells drawn round the lungs", [A, "breathe-out"], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], cells: true }; return real(...a);'));
await draw("co2-place", "carbon dioxide left in the dark between the air sacs", [{ ...lineFor("some-marked")[0], shots: [[lineFor("some-marked")[0].shots[0][0], "some-marked", { ...lineFor("some-marked")[0].shots[0][2], world: "air-sacs" }]] }], wrap("log", 'if (a[0].k === "sacs") a[0] = { ...a[0], sacs: a[0].sacs.map(([x, y, r]) => [x, y, r * 0.2]), w: a[0].w * 0.2 }; return real(...a);'));
await draw("molecule", "a carbon dioxide bent into an L", [A, "some-marked"], wrap("log", 'if (a[0].k === "mol" && a[0].type === "carbon-dioxide" && a[0].atoms.length === 3) { const [o1, c, o2] = a[0].atoms, d = Math.hypot(o2.x - c.x, o2.y - c.y); a[0] = { ...a[0], atoms: [o1, c, { ...o2, x: c.x, y: c.y + d }] }; } return real(...a);'));
await draw("molecule-overlap", "two carbon dioxides drawn touching", [A, "some-marked"], wrap("log", 'if (a[0].k === "mol" && a[0].a > 0.3 && a[0].set) { real(...a); return real({ ...a[0], atoms: a[0].atoms.map(p => ({ ...p, x: p.x + p.r * 1.2 })) }); } return real(...a);'));
await draw("vessel-entry", "the blood route's vessels ending at the lungs' upper outer edges", [A, "blood-route"], wrap("log", 'if (a[0].k === "route-end") a[0] = { ...a[0], ends: a[0].ends.map(([x, y], n) => [x + (n ? 75 : -75), y - 110]) }; return real(...a);'));
await draw("one-note", "a second note box", [A, "items"], after('K.log({ k: "limits", id: "limitA", a: 1, x: 100, y: 1250, w: 400, h: 60 }); K.log({ k: "limits", id: "limitB", a: 1, x: 100, y: 1150, w: 400, h: 60 })'));
await draw("headline", "a headline moved to the left", [A, "items"], wrap("drawBlock", "if (a[0].k === 'title') a[0] = { ...a[0], x: a[0].x - 200 }; return real(...a);"));
/* the change rules, each proved by its own message: gentle beside care, rings only for the quick opening, and no kind takes over when plain and calm scenes alternate */
const kinds = async (name, f, setup, want) => { if (!runs(`transitions: ${name}`)) return; caught.add("transitions"); const p = plan(f); if (!p.plan) return result(false, `transitions: ${name}`, p.problems[0]); const clean = (await dryRun(p.plan, { workers: 2 })).problems.filter(q => q.id === "transitions"), got = setup ? (await dryRun(p.plan, { workers: 2, inject: wrap("setup", `const r = real(...a); ${setup}; return r;`) })).problems.filter(q => q.id === "transitions") : []; result(!clean.length && (!want || got.some(q => want.test(q.msg))), `transitions: ${name}`, clean.length ? `fails before the fault: ${clean[0].msg}` : `got ${got.map(q => q.msg).join("; ") || "nothing"}`); };
await kinds("a carry beside a warning, the other changes varied", build("short", { lines: [A, ...lineFor("warning"), B, FILL[3]] }), "const n = r.joins.findIndex(j => j.calm && !j.hold), k = ['carry', 'out'].find(x => x !== r.joins[n - 1]?.kind && x !== r.joins[n + 1]?.kind); r.joins[n].kind = k", /stay gentle/);
await kinds("a whip between the opening's quick shots", GALLERIES.fast(), "r.joins.forEach(j => { if (j.quick) j.kind = 'whip'; })", /ring or iris/);
await kinds("a stripes cover beside a warning", build("short", { lines: [A, ...lineFor("warning"), B, FILL[3]] }), "const n = r.joins.findIndex(j => j.calm && !j.hold); r.joins[n].kind = 'stripes'", /stay gentle/);
await kinds("a zoom-through between the opening's quick shots", GALLERIES.fast(), "r.joins.forEach(j => { if (j.quick) j.kind = 'zoom-through'; })", /ring or iris/);
/* full-frame covers (2026-12-21): each cover kind, forced onto every plain change of a real Short, shows one place at a time and fills the frame
   with its cover; then planted faults: a seam (two places at once), a cover that never fills the frame, a missing cover, a see-through place */
{ const COVER_KINDS = ["stripes", "zoom-through", "whip"], HARD = ["join-frame", "full-screen", "banned", "wipe-label", "pop", "blink", "text-cut", "text-overlap", "in-frame"];
  /* only this cover fits, so the film's own picker uses it on every other plain change (the picker takes turns between rings and covers) */
  for (const k of COVER_KINDS) if (runs(`join-frame: only ${k} as the cover`)) {
    caught.add("join-frame"); const p = plan(GALLERIES.fast()), r = p.plan && await dryRun(p.plan, { workers: 2, inject: `K.ZOOM_THROUGH_ON = true; { const real = K.coverFits; K.coverFits = (j, n) => n === ${JSON.stringify(k)} && real(j, n); }` });
    const used = r ? r.info.joins.filter(j => j.kind === k).length : 0, bad = r ? r.problems.filter(q => HARD.includes(q.id)) : [];
    result(!!r && used >= 1 && !bad.length, `join-frame: only ${k} as the cover: one place at a time, a full cover, nothing popping`, r ? `${used} used; ${bad.map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(2)} s`).slice(0, 3).join("; ")}` : p.problems[0]);
  }
  const planted = async (name, js, want) => {
    if (!runs(`join-frame: ${name}`)) return; caught.add("join-frame"); const p = plan(GALLERIES.fast()); if (!p.plan) return result(false, `join-frame: ${name}`, p.problems[0]);
    const clean = (await dryRun(p.plan, { workers: 2 })), covers = clean.info.joins.filter(j => COVER_KINDS.includes(j.kind)).length, got = (await dryRun(p.plan, { workers: 2, inject: js })).problems.filter(q => q.id === "join-frame");
    result(covers > 0 && !clean.problems.some(q => q.id === "join-frame") && got.some(q => want.test(q.msg)), `join-frame: ${name}`, `${covers} covers; clean ${clean.problems.filter(q => q.id === "join-frame").length}; got ${got.map(q => q.msg).slice(0, 2).join("; ") || "nothing"}`);
  };
  const isCover = `["stripes", "zoom-through", "whip"].includes(a[0].kind)`;
  await planted("a cover with the old place still showing beside the new one (a seam)", wrap("log", `if (a[0].k === "pass" && ${isCover} && a[0].cover > 0.3) { real({ k: "world", id: "seam", name: "space", share: 0.3, ga: 1 }); a[0] = { ...a[0], cover: a[0].cover - 0.3 }; } return real(...a);`), /two places at once/);
  await planted("a cover that never fills the whole frame", wrap("log", `if (a[0].k === "pass" && ${isCover}) a[0] = { ...a[0], cover: Math.min(a[0].cover, 0.9) }; return real(...a);`), /never fills the whole frame/);
  await planted("a cover change with no cover drawn", wrap("log", `if (a[0].k === "pass" && ${isCover}) return; return real(...a);`), /doesn't draw its cover/);
  await planted("a place drawn see-through during a change (a double image)", wrap("log", `if (a[0].k === "world" && K.part !== undefined && a[0].share > 0.05) a[0] = { ...a[0], ga: 0.6 }; return real(...a);`), /double image/);
}
/* a person (2026-12-21): the pose is what the line says, in a world that suits it, never near a medicine or a patient's story, and the figure is only drawn in a person shot */
{ const person = (text, props) => one(text, "person", props);
  if (runs("choice: person")) { const p = plan(person("Lunch today is a bowl of rice and beans.", { world: "space", pose: "eating" })()); result(!p.problems.length, "person: eating under 'lunch' passes", p.problems.slice(0, 2).join("; ")); }
  if (runs("choice: person walks")) { const p = plan(person("Two friends walk along the river path on a Sunday.", { world: "path", pose: "walking" })()); result(!p.problems.length, "person: walking acts out 'walk'", p.problems.slice(0, 2).join("; ")); }
  choice("a person whose pose the line never says", /never says what 'waiting' shows/, () => {}, person("Lunch today is a bowl of rice and beans.", { world: "space", pose: "waiting" }));
  choice("a person eating in the kitchen", /can't be shown in 'kitchen'/, () => {}, person("Lunch today is a bowl of rice and beans.", { world: "kitchen", pose: "eating" }));
  choice("a person beside a medicine", /can't be shown with these words/, () => {}, person("The medicine box sits on the table beside the lunch.", { world: "space", pose: "eating" }));
  choice("a person telling their own story", /can't be shown with these words/, () => {}, person("I had my lunch on the bus today.", { world: "space", pose: "eating" }));
  /* a dosing schedule is never a person's everyday wait: "take", "once", "weekly", a shot or a jab keeps the person away (review 27) */
  choice("a person waiting for a weekly dose", /can't be shown with these words/, () => {}, person("Most people take it once a week.", { world: "space", pose: "waiting" }));
  choice("a person waiting for a weekly jab", /can't be shown with these words/, () => {}, person("Most people get their jab every week.", { world: "space", pose: "waiting" }));
  choice("a person beside a medicine's name", /can't be shown with these words \('Ozempic'\)/, () => {}, person("Ozempic sits on the table beside the lunch.", { world: "space", pose: "eating" }));
  choice("a person standing for a condition", /can't be shown with these words/, () => {}, person("People with diabetes eat lunch too.", { world: "space", pose: "eating" }));
  /* ordinary lines the person guard trips: the builder shows them as plain looks, and a plan that still carries a person there is refused */
  for (const [text, props] of [["You can take a short walk around the block after dinner.", { world: "path", pose: "walking" }], ["Once the meal ends, the signal keeps building for a while.", { world: "space", pose: "eating" }], ["You can take your time with each bite at dinner.", { world: "space", pose: "eating" }], ["Whatever your condition, you may notice it after lunch.", { world: "space", pose: "thinking" }]])
    choice(`a person on an ordinary guarded line (${props.pose}): ${text.slice(0, 24)}`, /can't be shown with these words/, () => {}, person(text, props));
  choice("a person in a warning", /not an allowed|care|can't/, f => { f.script.scenes[0].care = "warning"; }, person("Lunch today is a bowl of rice and beans.", { world: "space", pose: "eating" }));
  choice("two person shots in a row", /two person shots in a row/, () => {}, () => build("short", { lines: [L("Lunch today is a bowl of rice and beans.", "person", { world: "space", pose: "eating" }), L("You may wonder why the bus is late.", "person", { world: "space", pose: "thinking" }), ...FILL] }));
  choice("the figure as a look's subject", /not an allowed choice|can't hold/, () => {}, one("Lunch today is a bowl of rice and beans.", "look", { world: "space", subject: "figure" }));
  await draw("banned", "a person drawn outside a person shot", [A], wrap("subject", "if (a[2] !== undefined && a[5]?.id === 'hero') a[0] = 'figure'; return real(...a);"));
}
/* new limits wait for every scene before them, even one with no shot of its own, and a shot that brings them is long enough */
if (runs("transitions: a hold")) {   /* a hold change keeps its full length (its sweep and its limit notes are timed from it), and a visit's camera beats stay in order (2026-12-16 review: a Short's 1.3 s hold became 1.11 s) */
  const dir = new URL("./pops/d12-1/", import.meta.url), r = n => JSON.parse(readFileSync(new URL(n, dir), "utf8")), p = buildPlan(r("script.json"), r("timing.json"), r("shots.json")).plan, info = p && (await dryRun(p, { workers: 2 })).info;
  const holds = info ? info.joins.filter(j => j.hold) : [], short = holds.filter(j => Math.abs(j.t1 - j.t0 - 1.3) > 1e-6), order = info ? info.visits.filter(v => v.beats.some((t, i) => i && t < v.beats[i - 1])).map(v => v.name) : [];
  result(holds.length > 0 && !short.length && !order.length, "transitions: a hold change keeps its full length, and the camera's beats stay in order", JSON.stringify({ holds: holds.length, short: short.map(j => [j.t0, j.t1]), order })); }
if (runs("note-early: new limits after a scene with no shot")) { const f = build("short", { lines: [L("Here is one plain line about your visits.", "look", { world: "space", subject: "book" }), { text: "That part is short.", shots: [] }, L("Your notes help each visit go well.", "look", { world: "desk", subject: "notebook" }, { limits: ["Made-up example for testing only."] }), ...lineFor("items", "notes", "source")] }); const p = plan(f); const got = p.plan ? (await dryRun(p.plan, { workers: 2 })).problems : p.problems.map(msg => ({ id: "plan", msg })); result(p.plan && !got.some(q => q.id === "note-early" || q.id === "limits"), "note-early: new limits after a scene with no shot wait for that scene too", got.filter(q => q.id === "note-early" || q.id === "limits").slice(0, 3).map(q => `${q.id}: ${q.msg}`).join("; ")); }
if (runs("note-early: a short shot")) { const p = plan(build("short", { lines: [A, L("Rest a moment now.", "look", { world: "space" }, { limits: ["Made-up example for testing only."] }), FILL[2]] })); result(p.problems.some(m => /brings new limits, so it needs at least 2 s/.test(m)), "note-early: a shot too short to bring new limits is refused", p.problems.slice(0, 2).join("; ")); }
await kinds("an opening question, then a warning", build("short", { lines: [L("Where does lost fat go?", "open", { world: "path", subject: "fat-store", title: "Where does lost fat go?" }), ...lineFor("warning", "items")] }));
{ const med = lineFor("medicine")[0]; await kinds("plain, plain, then three medicine changes in a row", build("short", { pad: false, lines: [A, ...lineFor("items"), med, ...lineFor("notes"), { ...med, text: med.text.replace("Zepbound comes in a pen", "Zepbound also comes in a pen") }] })); }
if (runs("note-early: changes that wait")) { const f = build("short", { lines: [L("Here is one plain line about your visits.", "look", { world: "space", subject: "book" }), L("Your notes help each visit go well at the clinic.", "look", { world: "consult", subject: "clipboard" }, { limits: ["Made-up example for testing only."] }), L("A plan can change from week to week for you.", "look", { world: "calendar-pages" }, { limits: ["Not personal advice."] }), ...lineFor("items", "source")] }), p = plan(f); if (!p.plan) result(p.problems.some(m => /needs at least 2.4 s/.test(m)), "note-early: changes that wait never overlap (or plan refuses the shot)", p.problems[0]); else { const { info, problems } = await dryRun(p.plan, { workers: 2 }), joins = info.joins, over = joins.slice(1).some((k, n) => joins[n].t1 > k.t0 + 1e-6); result(!over && !problems.some(q => q.id === "note-early"), "note-early: changes that wait never overlap (or plan refuses the shot)", JSON.stringify(joins.map(j => [j.t0.toFixed(2), j.t1.toFixed(2)]))); } }
{ const breath = (t, w) => L(t, "look", { world: w }, { care: "breathing" }), f = build("short", { pad: false, lines: [A, breath("Sit somewhere quiet and let your shoulders drop.", "landmark"), breath("Let each breath out be slow and easy.", "drifting-cells"), ...lineFor("items"), breath("Rest your hands and let your jaw go loose.", "path")] });   // five changes, every one beside a breathing scene: two kinds taking turns would make one of them 3 of 5
  await kinds("plain and calm scenes alternate, and no gentle change takes over", f); if (runs("transitions: plain")) { const p = plan(f).plan, info = p && (await dryRun(p, { workers: 2 })).info, free = info ? info.joins.filter(j => !j.hold) : []; result(free.length === 5 && free.every(j => j.calm), "transitions: that script really has five calm changes", JSON.stringify(free.map(j => [j.kind, j.calm]))); } }
await draw("transitions", "the same change four times in a row", [A, "items", B, "notes", FILL[3]], wrap("setup", "const r = real(...a); r.joins.forEach(j => { if (!j.hold) j.kind = 'carry'; }); return r;"));
/* ---------- the loop back to the opening. It is always a cover that fills the frame, and the last caption leaves before the first place shows
   again: a magnifying glass grew a pancreas out of a brain while the caption still said "brain" (2026-12-25, a Short stopped by the trust check) */
{ const first = L("Your pancreas has a busy job after you eat.", "look", { world: "space", subject: "pancreas", camera: "fast-push" }), last = L("The same thing is true in your brain too.", "look", { world: "organ-space", subject: "brain" });
  const tail = f => { f.timing.duration = Math.ceil((f.timing.scenes.at(-1).end + 0.38) * 60) / 60; return f; };   // the paid voice's own tail (build.ts VOICE_PACE.tail), not the test timing's shorter one
  const f = tail(build("short", { lines: [first, FILL[1], FILL[2], FILL[4], last], pad: false }));
  const SHOWS = { whip: 0.6, cells: 0.55 }, over = (p, r) => { const j = r.info.joins.at(-1), end = Math.max(...r.onscreen.filter(x => x.kind === "caption").map(x => x.end)), shows = j.t0 + SHOWS[j.kind] * (j.t1 - j.t0), said = p.plan.captions.at(-1).words.at(-1).end; return { kind: j.kind, len: +(j.t1 - j.t0).toFixed(3), end, shows: +shows.toFixed(3), said, frames: +((end - shows) * 60).toFixed(1) }; };
  if (runs("loop-cover")) { const p = plan(f); if (!p.plan) result(false, "loop-cover: the loop is a whip, and the last caption is gone within 2 frames of the first place showing", p.problems[0]); else {
    const r = await dryRun(p.plan, { workers: 2 }), j = r.info.joins.at(-1), o = over(p, r);
    result(!r.problems.length && j.loop && !j.hold && o.kind === "whip" && o.len === 0.9 && o.frames <= 2 && o.end >= o.said - 1 / 60, "loop-cover: the loop is a whip, and the last caption is gone within 2 frames of the first place showing", JSON.stringify({ problems: r.problems.slice(0, 3).map(q => `${q.id}: ${q.msg}`), ...o })); } }
  await kinds("a magnifying glass at the loop", f, "r.joins.at(-1).kind = 'glass-carries'", /at the loop/);
  await kinds("a way out of the first subject at the loop", f, "r.joins.at(-1).kind = 'out'", /at the loop/);
  /* every way the loop can come out: after another whip, beside a care line, and with other limits at the end (a hold). The caption is gone within 2.5 frames each time */
  const each = async (name, g, inject, want) => { if (!runs("loop-cover")) return; const p = plan(g); if (!p.plan) return result(false, `loop-cover: ${name}`, p.problems[0]);
    const r = await dryRun(p.plan, { workers: 2, ...(inject ? { inject } : {}) }), j = r.info.joins.at(-1), end = Math.max(...r.onscreen.filter(x => x.kind === "caption").map(x => x.end)), said = p.plan.captions.at(-1).words.at(-1).end, shows = j.t0 + (j.hold ? 0.73 : SHOWS[j.kind]) * (j.t1 - j.t0)   /* a hold's slower sweep opens the first place at 0.731 */, frames = +((end - shows) * 60).toFixed(1), bad = r.problems.filter(q => !["transitions", "change"].includes(q.id));   // look-only ids: a still breathing line at the end has its own "change" finding
    result(!bad.length && j.loop && want(j, r.info.joins) && frames <= 2.5 && end >= said - 1 / 60, `loop-cover: ${name}`, JSON.stringify({ bad: bad.slice(0, 2).map(q => `${q.id}: ${q.msg}`), kinds: r.info.joins.map(q => q.kind), hold: j.hold, calm: j.calm, frames, end, said })); };
  await each("after a whip, the loop is still a whip", tail(build("short", { lines: [first, FILL[1], FILL[2], last], pad: false })), wrap("coverFits", "return a[1] === 'whip' && real(...a);"), (j, js) => js.at(-2).kind === "whip" && j.kind === "whip");   // only the whip fits, so the plain changes go whip, ring, whip
  await each("beside a care line, the loop is a whip", tail(build("short", { lines: [first, FILL[1], FILL[2], FILL[4], { ...last, care: "breathing" }], pad: false })), null, j => j.calm && !j.hold && j.kind === "whip");
  { const lim = (l, text) => ({ ...l, limits: [text] }); await each("with other limits at the end, the bands hold the frame and the caption still leaves first", tail(build("short", { lines: [lim(first, "Made-up example for testing only."), FILL[1], FILL[2], FILL[4], lim(last, "Another made-up limit for testing.")], pad: false })), null, j => j.hold && j.kind === "cells"); } }
await draw("in-frame", "a molecule cut by the frame's edge", [A], after('K.molecule("oxygen", 6, 1000, 30)'));
await draw("molecule", "a fat chain with one hydrogen per carbon", [A, "reaction"], wrap("log", 'if (a[0].k === "chain") a[0] = { ...a[0], h: a[0].h.map(() => 1) }; return real(...a);'));
await draw("molecule", "oxygen bonded onto the fat chain", [A, "oxygen-in"], wrap("fatChain", "real(...a); K.molecule(\"oxygen\", a[0] + a[2] * 5.6, a[1], a[2]);"));
await draw("countable", "two molecules", [A], after('K.molecule("oxygen", 300, 1250, 17); K.molecule("oxygen", 700, 1250, 17)'));
for (const part of ["oxygen-in", "some-marked"]) await draw("countable", `${part}: a stream seen from far back, where the edge cuts none`, [A, part], wrap("pt", "const q = real(...a); return [K.W / 2 + (q[0] - K.W / 2) * 0.3, K.H / 2 + (q[1] - K.H / 2) * 0.3];"));
await draw("countable", "a whole set of cells", [A], after('K.log({ k: "set", id: "cells", n: 5, cut: 0, a: 1 })'));
await draw("joined", "a label's thread that misses its object", [A, "signal"], wrap("log", 'if (a[0].k === "pointer") a[0].to = [a[0].to[0] + 160, a[0].to[1]]; return real(...a);'));
await draw("text-source", "invented words", [A], after(label(500, 1250, 40, "{}", "Guaranteed results")));
await draw("text-source", "another scene's words", [A, "number"], after(label(500, 1250, 40, "{}", "over 12 weeks")));
await draw("onscreen", "a limit that's drawn with a word missing", [A, "number"], wrap("log", 'if (a[0].role === "limit") a[0] = { ...a[0], s: a[0].s.replace("only", "") }; return real(...a);'));
await draw("banned", "a needle", ["look", A], "K.ART.syringe = K.ART.cell;" + after('K.subject("syringe", t, 300, 1200, 60)'));
await draw("banned", "a picture that isn't in the catalogue", ["look", A], "K.ART.planet = K.ART.cell;" + after('K.subject("planet", t, 300, 1200, 60)'));
await draw("banned", "something unlisted crossing the frame", [A, B], wrap("log", 'if (a[0].k === "pass") a[0] = { ...a[0], kind: "hand" }; return real(...a);'));
await draw("frame0", "no large subject on frame 0", ["look", A], wrap("subject", 'if (a[5]?.id === "hero" && a[1] < 0.5) a[4] *= 0.2; return real(...a);'));
await draw("frame0", "a title that isn't complete on frame 0", ["look", A], wrap("log", 'if (a[0].role === "title" && K.now < 0.3) a[0] = { ...a[0], a: 0.4 }; return real(...a);') + timed);
await draw("frame0", "nothing moves in the first 0.5 s", ["look", A], "K.hooks.time = t => (t < 0.6 ? 0 : t);");
/* frame 0 is the TikTok cover: a hook title that isn't whole there, or a caption already up, is refused (hook-frame never only warns) */
await draw("hook-frame", "a hook title still fading in on frame 0", ["look", A], wrap("log", 'if (a[0].role === "title" && K.now < 0.3) a[0] = { ...a[0], a: 0.4 }; return real(...a);') + timed);
await draw("hook-frame", "a hook title missing its last word on frame 0", ["look", A], wrap("log", 'if (a[0].role === "title" && K.cur === 0) { const w = String(a[0].s).trim().split(/\\s+/); if (w.length > 1) a[0] = { ...a[0], s: w.slice(0, -1).join(" ") }; } return real(...a);'));
await draw("hook-frame", "a caption already up on frame 0", ["look", A], wrap("log", 'if (a[0].role === "title" && K.cur === 0 && !K.capped) { K.capped = true; real({ k: "cap", card: 0, n: 0, s: "Plain", raw: "Plain", on: false, a: 1, size: 60, x: 100, y: 1500, w: 200, h: 60 }); } return real(...a);') + timed);
/* TikTok's grid crops frame 0 to its middle 3:4: a hook title partly above or below that is refused */
await draw("hook-frame", "a hook title above the 3:4 crop on frame 0", ["look", A], wrap("log", 'if (a[0].role === "title" && K.cur === 0) a[0] = { ...a[0], y: a[0].y - 60 }; return real(...a);') + timed);
await draw("hook-frame", "a hook title below the 3:4 crop on frame 0", ["look", A], wrap("log", 'if (a[0].role === "title" && K.cur === 0) a[0] = { ...a[0], y: 1620 }; return real(...a);') + timed);
/* the pancreas's two layouts show different cells: the scene's words choose, whatever the video's id. A re-saved video has a
   new id, and the same shots under the same words then drew enzyme cells where the hormone cells belong */
if (runs("place-view: the pancreas's cells follow the words, not the video's id")) {
  const kit = await openKit(), page = await kit.page(), wrong = [], P = text => L(text, "look", { world: "pancreas-cells" });
  try {
    for (const [what, text, want] of [["a hormone", "After a meal, your pancreas sends a hormone into your blood.", 0], ["enzymes", "Enzymes from the pancreas help to break food down.", 1], ["enzymes and a hormone", "Your pancreas makes enzymes, and a hormone too.", 0], ["neither", "Your pancreas sits just behind your stomach.", 0]]) for (let k = 0; k < 12; k++) {
      const p = plan(build("short", { id: `kit-view-${k}`, lines: [FILL[0], FILL[1], P(text), FILL[2]] })); if (!p.plan) { wrong.push(`${what}: ${p.problems[0]}`); break; }
      const got = (await page.evaluate(q => K.openDry(q), p.plan)).visits.filter(v => v.name === "pancreas-cells").map(v => v.view); if (got.length !== 1 || got[0] !== want) wrong.push(`${what}, id ${k}: layout ${got}`);
    }
  } finally { await kit.close(); }
  result(!wrong.length, "place-view: the pancreas's cells follow the words, not the video's id", `${wrong.length} wrong: ${wrong.slice(0, 3).join("; ")}`);
}
if (runs("place-view: the cell's receptor is the kind the words name")) {
  const kit = await openKit(), page = await kit.page(), wrong = [], P = text => L(text, "look", { world: "cell-surface" });
  try {
    for (const [what, lines, want] of [["glucagon", [P("Glucagon reaches its receptor on a liver cell.")], 1], ["insulin", [P("Insulin reaches its receptor on a muscle cell.")], 2], ["both in one scene", [P("Glucagon and insulin each have a receptor on the cell.")], 0], ["neither", [P("A receptor sits in the skin of the cell.")], 0], ["two scenes in one visit that name different kinds", [P("Glucagon reaches its receptor on a liver cell."), P("Insulin reaches its receptor on the same cell.")], 0], ["a signal shot beside another hormone's name", [L("Leptin binds to its receptor on the cell, even when insulin is high.", "signal", { world: "cell-surface", signal: "Leptin", receptor: "its receptor on the cell", bind: "binds to", result: "insulin is high" })], 0], ["an insulin signal shot", [L("Insulin binds to its receptor on the cell, and then the cell gets the message.", "signal", { world: "cell-surface", signal: "Insulin", receptor: "its receptor on the cell", bind: "binds to", result: "the cell gets the message" })], 2], ["GLP 1 with a space", [P("GLP 1 reaches its receptor on the cell.")], 1]]) for (let k = 0; k < 4; k++) {
      const p = plan(build("short", { id: `kit-receptor-${k}`, lines: lines.length > 1 ? [...lines, ...lineFor("items", "notes")] : [FILL[0], FILL[1], ...lines, FILL[2]] })); if (!p.plan) { wrong.push(`${what}: ${p.problems[0]}`); break; }
      const got = (await page.evaluate(q => K.openDry(q), p.plan)).visits.filter(v => v.name === "cell-surface").map(v => v.view); if (got.length !== 1 || got[0] !== want) wrong.push(`${what}, id ${k}: receptor ${got}`);
    }
  } finally { await kit.close(); }
  result(!wrong.length, "place-view: the cell's receptor is the kind the words name, and a plain one when they name both kinds or neither", wrong.slice(0, 3).join("; "));
}
/* a loop from a last scene with no limits back to the first scene's limits: they credit the first claim, so they never come back while the last line is still spoken (2026-12-27, a Short stopped at the follow-up check) */
if (runs("loop-limits: a last scene with no limits")) {
  const first = L("If you feel faint after a meal, sit down and rest for a while.", "look", { world: "consult", subject: "clipboard", camera: "fast-push" }, { limits: ["Made-up example for testing only."] });
  const plain = L("A calm walk after dinner can feel good.", "look", { world: "space", subject: "shoe" }), ADV = "Not personal advice, so ask your prescriber what would suit you best this year.", advice = { text: ADV, shots: [["", "advice", { world: "consult", subject: "talk", text: ADV }]], care: "advice" };
  const wrong = [];
  for (const [what, last, tailS] of [["a plain last line", plain, 0.38], ["advice last", advice, 0.38], ["advice last, a longer tail", advice, 0.5]]) {
    const f = build("short", { lines: [first, FILL[1], FILL[2], FILL[4], last], pad: false }); f.timing.duration = Math.ceil((f.timing.scenes.at(-1).end + tailS) * 60) / 60;   // 0.38 s is the paid voice's own tail (build.ts VOICE_PACE.tail), not the test timing's shorter one
    const p = plan(f); if (!p.plan) { wrong.push(`${what}: ${p.problems[0]}`); continue; }
    const r = await dryRun(p.plan, { workers: 4 }), word = Math.max(...p.plan.captions.map(c => c.words.at(-1).end)), back = r.onscreen.filter(x => (x.text || "").includes("Made-up example") && x.start > p.plan.N / 120), bad = r.problems.filter(q => q.id !== "reward")   /* the fixture's small advice picture is not what this test is about */ .map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`);
    if (!back.length) bad.push("the first scene's limits never come back for the loop"); else { if (back[0].start < word - 0.02) bad.push(`the first scene's limits come back at ${back[0].start.toFixed(2)} s, but the last word ends at ${word.toFixed(2)} s`);
      const adv = r.onscreen.filter(x => (x.text || "").includes("Not personal advice")), end = Math.max(-1, ...adv.map(x => x.end)); if (end > back[0].start + 0.16) bad.push(`the advice is still up at ${end.toFixed(2)} s, after the first scene's limits are full at ${(back[0].start + 0.13).toFixed(2)} s`); }
    if (bad.length) wrong.push(`${what}: ${bad.slice(0, 3).join("; ")} (last word ${word.toFixed(2)} s, video ${(p.plan.N / 60).toFixed(2)} s)`);
  }
  result(!wrong.length, "loop-limits: the first scene's limits come back only after the last spoken word, and the advice has left by then", wrong.slice(0, 3).join(" | "));
}
if (runs("rack-focus: no shapes over the subject")) { const page = readFileSync(new URL("../page/film.js", import.meta.url), "utf8"); result(!/focusPull|v\.bokeh/.test(page), "rack-focus: the camera move draws no shapes over the subject", "film.js draws rack-focus shapes again"); }
/* a molecule as the subject, in a close-up too short to read its scale note: the note waits for the limits before it to leave, the molecule waits for the note, and the note stays over the plain shot after it (2026-12-28 S23: 18 frames of a molecule with no note, and a note fully bright for 0.53 s) */
if (runs("scale-note: a short molecule close-up after limits")) {
  const first = L("If you feel faint after a meal, sit down and rest for a while.", "look", { world: "consult", subject: "clipboard", camera: "fast-push" }, { limits: ["Made-up example for testing only."] });
  const mol = { text: "Your cells use oxygen you breathe in, and then they get on with the work of the day.", shots: [["", "look", { world: "space", subject: "oxygen" }], ["you breathe", "look", { world: "drifting-cells" }]] };
  const p = plan(build("short", { lines: [first, mol, FILL[1], FILL[2]] })); let bad = p.problems, shared = false;
  if (p.plan) { const r = await dryRun(p.plan, { workers: 2 }); bad = r.problems.filter(q => q.id === "scale-note" || q.id === "read-time" || q.id === "limits" || q.id === "one-note" || q.id === "text-overlap").map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`); const m = p.plan.shots.findIndex(q => q.props.subject === "oxygen"); shared = m >= 0 && p.plan.shots[m + 1].t0 - p.plan.shots[m].t0 < 2; }
  result(p.plan && shared && !bad.length, "scale-note: a short molecule close-up after limits keeps its note long enough to read, and never shows without it", !p.plan ? bad[0] : !shared ? "the fixture's close-up isn't short" : bad.slice(0, 3).join("; "));
}
/* the same close-up in the cases an independent review found (2026-12-28): the note never gets stuck, never comes before its molecule or on frame 0, never sits over the advice, and the molecule never outstays it before limits */
if (runs("scale-note: where the note may stay")) {
  const SRC = { ...FILL[1], limits: ["Made-up example for testing only."] }, SEEN = /not to scale/i, IDS = ["scale-note", "one-note", "text-overlap", "loop", "limits", "note-early"];
  const short = { text: "Your cells use oxygen you breathe in, and then they get on with the work of the day.", shots: [["", "look", { world: "space", subject: "oxygen" }], ["you breathe", "look", { world: "drifting-cells" }]] };
  const brief = L("Cells use oxygen.", "look", { world: "space", subject: "oxygen" }), alone = L("Your cells use the oxygen that you breathe in.", "look", { world: "space", subject: "oxygen" }), ADV = "Not personal advice, so ask your prescriber what would suit you best this year.", advice = { text: ADV, shots: [["", "advice", { world: "consult", subject: "talk", text: ADV }]], care: "advice" };
  const cases = [
    ["two plain shots share the next place", [FILL[0], SRC, short, FILL[2], FILL[4], FILL[3]], (r, p, at) => { const rows = r.onscreen.filter(x => SEEN.test(x.text || "")); return rows.length && Math.max(...rows.map(x => x.end)) < p.N / 60 - 3 ? "" : `the note shows until ${rows.length ? Math.max(...rows.map(x => x.end)).toFixed(1) : "never"} s of ${(p.N / 60).toFixed(1)}`; }],
    ["a hook before it and limits after it", [FILL[0], alone, SRC, FILL[4], FILL[3]], (r, p, at) => { const early = r.onscreen.filter(x => SEEN.test(x.text || "") && x.start < at - 0.5); return early.length ? `the note shows from ${early[0].start.toFixed(2)} s, before its molecule at ${at.toFixed(2)} s` : ""; }],
    ["the advice after it", [FILL[0], SRC, brief, advice], (r, p, at) => { const a = p.shots.find(q => q.part === "advice"), over = r.onscreen.filter(x => SEEN.test(x.text || "") && x.end > a.t0 + 0.6); return over.length ? `the note is still up ${(over[0].end - a.t0).toFixed(2)} s into the advice` : ""; }],
  ];
  const wrong = [];
  for (const [what, lines, also] of cases) { const p = plan(build("short", { lines })); if (!p.plan) { wrong.push(`${what}: ${p.problems[0]}`); continue; }
    const r = await dryRun(p.plan, { workers: 2 }), bad = r.problems.filter(q => IDS.includes(q.id)).map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`), at = p.plan.shots.find(q => q.props.subject === "oxygen").t0, more = also(r, p.plan, at);
    if (bad.length || more) wrong.push(`${what}: ${[...bad, more].filter(Boolean).slice(0, 2).join("; ")}`); }
  result(!wrong.length, "scale-note: the note stays over a whole plain place only, never before its molecule, on frame 0 or over the advice, and never gets stuck", wrong.slice(0, 3).join(" | "));
}
if (runs("scale-note: the page's reading time")) { const page = readFileSync(new URL("../page/film.js", import.meta.url), "utf8").match(/K\.NOTE_READ = ([\d.]+);/); result(page && Number(page[1]) === READ_TIME.limitLeast, "scale-note: the page's reading time for a note is the check's own", `page ${page?.[1]}, check ${READ_TIME.limitLeast}`); }
/* a fixed two-word unit: "blood cells" stays on one caption card wherever it falls in a sentence */
if (runs("captions: blood cells stay together")) {
  const fill = ["Each", "day", "the", "body", "keeps", "on", "making", "new", "and", "fresh", "ones", "too"]; let split = 0, n = 0;
  for (let a = 0; a <= fill.length; a++) for (let b = 1; b <= 4; b++) {
    const words = [...fill.slice(0, a), "blood", "cells", ...fill.slice(0, b - 1), `${fill[b - 1]}.`].map((w, i) => ({ w, start: i * 0.3, end: i * 0.3 + 0.25 })), cards = makeCaptions({ words }, false); n++;
    if (cards.some((c, k) => c.words.at(-1).w === "blood" && cards[k + 1]?.words[0].w === "cells")) split++;
  }
  result(split === 0, "captions: blood cells stay together", `${split} of ${n} sentences split them`);
}
if (runs("hook-frame: refuses, never only a warning")) { const { isLook } = await import("../lib/look.mjs"); result(!isLook("hook-frame: the hook title isn't whole and fully bright on frame 0, the TikTok cover"), "hook-frame: refuses, never only a warning"); }
await draw("loop", "the last frame is from earlier", [A], "K.hooks.time = t => (t > K.T - 0.1 ? K.T - 3 : t);");
const cards = js => wrap("setup", `a[0] = JSON.parse(JSON.stringify(a[0])); ${js}; return real(...a);`);
await draw("captions", "a missing caption word", [A], cards("a[0].captions[1].words.pop()"));
await draw("captions", "a word that lights 0.3 s late", [A], cards("a[0].captions[1].words[1].start += 0.3"));
await draw("captions", "a word spelled another way", [A], cards('a[0].captions[1].words[0].w = "kidnees"'));
await draw("captions", "captions that blink off", [A], wrap("log", 'if (a[0].k === "cap" && Math.floor(K.now * 60) % 90 < 6 && K.now > 1) return; return real(...a);') + timed);
await draw("medicine-still", "a medicine that drifts", [A, "medicine"], wrap("log", 'if (a[0].medicine) a[0] = { ...a[0], fixed: [Math.sin(K.now * 3)] }; return real(...a);') + timed);
await draw("medicine-still", "a medicine in a place that moves", [A, "medicine"], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], still: false }; return real(...a);'));
await draw("medicine-still", "a form that wasn't chosen", [A, "medicine"], after('K.subject("vial", t, 300, 1200, 60)'));
await draw("equal-pair", "one side drawn larger", [A, "compare"], wrap("log", 'if (a[0].k === "pair" && a[0].i) a[0].r *= 1.1; return real(...a);'));
await draw("correction", "a correction smaller than its claim", [A, "correction"], wrap("log", 'if (a[0].role === "correction") a[0] = { ...a[0], size: 20 }; return real(...a);'));
await draw("chart", "a bar longer than its number", [A, "chart"], wrap("log", 'if (a[0].k === "bar" && a[0].id === "bar1") a[0] = { ...a[0], len: a[0].len * 1.2 }; return real(...a);'));
const lungs = L("Your lungs move air in and out all day and all night long.", "look", { world: "organ-space", subject: "lungs", text: "Your lungs move air in and out" }), restful = L("Sit down somewhere quiet and let your shoulders drop as you rest for a while.", "look", { world: "space" }, { care: "breathing" });
await draw("wrong-place", "lungs inside their own air sacs", [A, lungs], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], name: "air-sacs" }; return real(...a);'));
choice("the lungs in the air-sacs world", /made of smaller parts of the lungs/, f => { const a = f.shots.shots.find(s => s.part === "advice"); a.props.subject = "lungs"; a.props.world = "air-sacs"; }, example);
await draw("wrong-place", "a crowd of fat cells sweeping across the lungs", [A, lungs], p => after(`if (t > ${p.shots[1].t0 + 1} && t < ${p.shots[1].t0 + 1.4}) K.log({ k: "pass", id: "pass", kind: "cells", a: 1, topic: "fat-cells", cover: 0 })`));
await draw("wrong-place", "lungs among fat cells", [A, lungs], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], topic: "fat-cells" }; return real(...a);'));
if (runs("wrong-place: a fat video")) { const p = plan(build("long", { backdrop: "fat-cells", lines: [L("Fat is a living tissue that your body uses in many ways.", "look", { world: "drifting-cells", text: "a living tissue" }), lungs, ...lineFor("items")] })), got = p.plan ? (await dryRun(p.plan, { workers: 2 })).problems.filter(q => q.id === "wrong-place") : [{ msg: p.problems[0] }]; result(p.plan && !got.length, "wrong-place: in a video about fat, the lungs' places leave the fat cells out", got[0]?.msg || ""); }
await draw("no-rhythm", "lungs that swell and shrink", [A, lungs], wrap("subject", 'if (a[0] === "lungs") a[4] *= 1 + 0.04 * Math.sin(a[1] * 2); return real(...a);'));
await draw("no-rhythm", "a camera that zooms in and out on a route into the lungs", [A, L("Blood takes it to your lungs, with or without the medicine.", "routes", { world: "space", a: "with", b: "without the medicine", end: "lungs" }, { limits: ["Amount and speed aren't compared."] })], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], cam: [a[0].cam[0], a[0].cam[1], a[0].cam[2] + 0.03 * Math.sin(K.now * 2), 0] }; return real(...a);') + timed);
await draw("no-rhythm", "a camera that zooms in and out in a breathing scene", [A, restful], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], cam: [a[0].cam[0], a[0].cam[1], a[0].cam[2] + 0.03 * Math.sin(K.now * 2), 0] }; return real(...a);') + timed);
await draw("in-frame", "a subject cut off by the edge", ["look", A], wrap("subject", 'if (a[5]?.id === "hero") a[2] -= 620; return real(...a);'));

/* ---------- the loop back to the same place. A Short that ends where it began shows the same room: the same view and the same things in it.
   A desk whose books changed at the loop was refused by the picture check twice (2026-12-26). Another visit to that place keeps its own things */
if (runs("onscreen: a limit that leaves and comes back at the loop")) { const lim = "Made-up example for testing only.", f = build("short", { pad: false, lines: [L("If you feel faint after a meal, sit down and rest for a while.", "look", { world: "desk", subject: "notebook" }, { limits: [lim] }), ...lineFor("items", "notes"), L("Your notes help each visit go well.", "look", { world: "desk", subject: "book" })] }), p = plan(f);
  if (!p.plan) result(false, "onscreen: a limit that leaves and comes back at the loop", p.problems[0]); else { const r = await dryRun(p.plan, { workers: 2 }), rows = r.onscreen.filter(x => x.kind === "limit" && x.text === lim), s0 = p.plan.scenes[0], gaps = rows.slice(1).map((x, i) => +(x.start - rows[i].end).toFixed(2));
    result(r.info.joins.at(-1).loop && rows.length === 2 && rows[0].start < 1 && rows[0].end <= s0.end + 1 && rows[1].start > s0.end + 5 && !r.problems.some(q => q.id === "onscreen"), "onscreen: a limit that leaves and comes back at the loop is listed once for each time it's up", JSON.stringify({ rows: rows.map(x => [x.scene, x.start, x.end]), scene0: [s0.start, s0.end], N: p.plan.N / 60, gaps, bad: r.problems.filter(q => q.id === "onscreen").map(q => q.msg) })); } }
if (runs("onscreen: a limit that stays up across two scenes")) { const lim = "Made-up example for testing only.", f = build("short", { pad: false, lines: [L("Here is one plain line about your visits.", "look", { world: "space", subject: "book" }), L("If you feel faint after a meal, sit down and rest for a while.", "look", { world: "desk", subject: "notebook" }, { limits: [lim] }), L("Your notes help each visit go well, so bring them along.", "look", { world: "consult", subject: "clipboard" }, { limits: [lim] }), ...lineFor("items", "notes")] }), p = plan(f);
  if (!p.plan) result(false, "onscreen: a limit that stays up across two scenes", p.problems[0]); else { const r = await dryRun(p.plan, { workers: 2 }), rows = r.onscreen.filter(x => x.kind === "limit" && x.text === lim), ids = p.plan.scenes.filter(x => x.limits.includes(lim)).map(x => x.id);
    result(ids.length === 2 && rows.length === 2 && ids.every(id => rows.filter(x => x.scene === id).length === 1) && !r.problems.some(q => q.id === "onscreen"), "onscreen: a limit that stays up across two scenes is listed once for each scene, not split", JSON.stringify({ rows: rows.map(x => [x.scene, x.start, x.end]), ids })); } }
if (runs("onscreen: a title that leaves and comes back at the loop")) { const f = build("short", { pad: false, lines: [L("A notebook keeps your notes in one place each day.", "look", { world: "desk", subject: "notebook" }), ...lineFor("items", "notes"), L("Your notes help each visit go well.", "look", { world: "desk", subject: "book" })] }); f.script.hook_text = "A notebook keeps your notes"; f.shots.shots[0] = { ...f.shots.shots[0], part: "open", props: { ...f.shots.shots[0].props, title: "A notebook keeps your notes" } }; const p = plan(f);
  if (!p.plan) result(false, "onscreen: a title that leaves and comes back at the loop", p.problems[0]); else { const r = await dryRun(p.plan, { workers: 2 }), end = p.plan.N / 60, labels = r.onscreen.filter(x => x.kind === "label"), first = labels.filter(x => x.start < 1), back = labels.filter(x => first.some(y => y.text === x.text) && x.start > end - 2);
    result(r.info.joins.at(-1).loop && first.length > 0 && back.length === first.length && first.every(x => x.end < end / 2) && !r.problems.some(q => q.id === "onscreen"), "onscreen: a title that leaves and comes back at the loop is listed once for each time it's up", JSON.stringify({ rows: labels.map(x => [x.start, x.end]), end })); } }
if (runs("loop-same-place")) { const d = (text, subject) => L(text, "look", { world: "desk", subject }), LOOK = ["transitions", "change"];   // look-only ids
  const same = async (name, lines, want) => { const p = plan(build("short", { lines, pad: false })); if (!p.plan) return result(false, `loop-same-place: ${name}`, p.problems[0]);
    const r = await dryRun(p.plan, { workers: 2 }), vs = r.info.visits, a = vs[0], z = vs.at(-1), bad = r.problems.filter(q => !LOOK.includes(q.id));
    result(!bad.length && vs.length >= 3 && z.name === a.name && typeof a.room === "string" && z.room === a.room && z.view === a.view && r.info.joins.at(-1).loop && want(vs, a), `loop-same-place: ${name}`, JSON.stringify({ bad: bad.slice(0, 2).map(q => `${q.id}: ${q.msg}`), rooms: vs.map(v => [v.name, v.room, v.layout]) })); };
  await same("the last scene is the same room as the first, and a visit in between keeps its own things", [{ ...d("A notebook can help you keep track of your day.", "notebook"), camera: "fast-push" }, FILL[1], d("Some people write a few plain notes each night.", "book"), FILL[2], d("So keep the notebook where you can see it.", "notebook")], (vs, a) => a.name === "desk" && vs.slice(1, -1).some(v => v.name === a.name && v.room !== a.room));
  await same("a room that ends on advice keeps the same table as it opened with", [L("A calm talk can start with one plain question.", "look", { world: "consult", subject: "clipboard", camera: "fast-push" }), FILL[1], FILL[2], ...lineFor("advice")]   /* the catalogue's advice example is in the consult room */, (vs, a) => a.name === "consult" && a.room.endsWith("|true")); }

/* an action never shows before its cause or sign, or without it: labels, numbers, the phone, captions and the loop */
const lateSign = 'r.causeFirst = false; r.texts.forEach(b => { b.t = b.cause ? s.t0 + 3 : s.t0; b.quick = b.cause = b.after = false; })';
await draw("cause-first", "an urgent action before its sign, when the script says the action first", [A, "urgent-help"], act("urgent-help", lateSign));
await draw("cause-first", "a warning's effect before its cause", [A, "warning"], act("warning", lateSign));
await draw("cause-first", "a warning's cause that leaves before its last caption", [A, "warning"], p => wrap("log", `if (a[0].role === "title" && /cause/.test(a[0].id) && K.now > ${p.shots[1].t1 - 1.4}) return; return real(...a);`) + timed);
await draw("cause-first", "a warning's action that stays up after its cause has gone", [A, "warning"], p => after(`if (t > ${p.shots[1].t1} && t < ${p.shots[1].t1 + 1}) { K.cur = 1; ${label(500, 1250, 40, '{ id: "props.action#0" }', "please take your time")} }`));
await draw("cause-first", "a cause with a line missing", [A, "warning"], wrap("log", 'if (a[0].role === "title" && /cause#1$/.test(a[0].id)) return; return real(...a);'));
await draw("cause-first", "a phone that's lit before its sign shows", [A, "urgent-help"], wrap("log", 'if (a[0].k === "call") a[0] = { ...a[0], a: 1 }; return real(...a);'));
await draw("cause-first", "a lit phone outside urgent help", [A], after('K.log({ k: "call", id: "call", a: 1 })'));
await draw("cause-first", "a sign that arrives after its scene's first caption", [A, "urgent-help"], p => wrap("log", `if (a[0].role === "title" && /sign/.test(a[0].id) && K.now < ${p.shots[1].t0 + 0.6}) return; return real(...a);`) + timed);
await draw("cause-first", "a warning straight after another, with its cause still missing", [A, "warning", "urgent-help"], p => wrap("log", `if (a[0].role === "title" && /sign/.test(a[0].id) && K.now < ${p.shots[2].t0 + 0.3}) return; return real(...a);`) + timed);
if (runs("cause-first")) for (const list of [["warning", "urgent-help"], ["urgent-help", "warning"]]) { const f = build("short", { lines: [A, ...lineFor(...list), ...FILL.slice(1)] }), got = (await dryRun(plan(f).plan, { workers: 2 })).problems; result(!got.length, `cause-first: ${list.join(" straight into ")} passes`, got.slice(0, 2).map(q => `${q.id} ${q.msg}`).join("; ")); }

if (runs("all-frames")) { caught.add("all-frames"); const p = plan(base()).plan, { info, frames } = await dryRun(p), few = new DrawChecks(p, info).finish(); result(frames === p.N && few.some(q => q.id === "all-frames"), "all-frames: the drawing checks say so if they missed a frame"); }

/* ---------- hits.json: none in care scenes, whatever the words say, and exactly one peak */
if (runs("hits")) {
  const quiet = L("Sit somewhere quiet and let your shoulders drop.", "look", { world: "space" }, { care: "breathing" }), wordy = L("Here breathing is only a word, and so is warning, so this keeps its sounds.", "look", { world: "desk", subject: "book", text: "Here breathing is only a word", also: "this keeps its sounds" });
  const f = build("short", { lines: [A, ...lineFor("warning", "advice"), quiet, wordy, ...FILL.slice(1)] }), p = plan(f);
  if (!p.plan) result(false, "hits", p.problems.join("; ")); else {
    const { info, problems } = await dryRun(p.plan), hits = makeHits(p.plan, info), zones = careZones(p.plan.scenes), w = p.plan.scenes[4], peak = hits.find(h => h.kind === "peak");
    result(!problems.length && !checkHits(p.plan, hits).length && hits.length > 4, "hits: the real list passes", JSON.stringify([problems[0]?.msg, checkHits(p.plan, hits)]));
    result(zones.length === 1 && hits.some(h => h.t > w.start && h.t < w.end), "hits: a scene with care none keeps its hits, whatever its words say", JSON.stringify(zones));
    const off = { ...p.plan, scenes: p.plan.scenes.map(s => ({ ...s, care: "none" })) }, says = (hs, re) => checkHits(p.plan, hs).some(m => re.test(m)), zone = zones[0], inside = [...hits, { ...hits.find(h => h.kind !== "peak"), t: +((zone.start + zone.end) / 2).toFixed(3) }].sort((a, b) => a.t - b.t);
    result(says(inside, /inside a care scene/) || says(makeHits(off, info), /inside a care scene/), "hits: a hit in a care scene, including one that never says 'breathing'"); result(says(hits.filter(h => h !== peak), /0 peaks/), "hits: a list without its peak");
    result(says([...hits, { ...peak, t: peak.t + 1 }].sort((a, b) => a.t - b.t), /2 peaks/), "hits: a list with two peaks"); result(says(hits.map(h => (h === peak ? { ...h, t: h.t + 0.2 } : h)).sort((a, b) => a.t - b.t), /planner's word/), "hits: a peak that isn't on the planner's word"); result(says([...hits].reverse(), /isn't valid or in order/), "hits: a list out of order");
  }
  const none = [{ start: 0, end: 60, care: "none" }], at = (kind, t) => peakPlace(kind, 3600, none, t), bar = BAR / 48000;
  result(!at("short", bar + 0.001) && /start/.test(at("short", bar - 0.001)) && !at("short", 60 - 2.3 * bar) && /end/.test(at("short", 60 - 1.5 * bar)) && !at("long", 60 - 3 * bar) && /end/.test(at("long", 60 - 2.99 * bar)), "hits: the peak's limits are exact, to the bar, for both kinds");
}


/* ---------- the course rules (2026-12-07): hook, foreshadow, pace, camera, re-hook, reward last, look card */
const fast = () => GALLERIES.fast(), F = (f, id) => f.shots.shots.find(s => s.id === id);
choice("a hook title of 7 words", /hook title has 7 words/, f => { P(f, 0).title = "a big meal feel so heavy in"; delete P(f, 0).highlight; }, fast);
choice("hook text on a first shot that can't show it", /can't show the script's hook_text/, f => { Object.assign(shot(f, 0), { part: "number", props: { world: "landmark" } }); }, fast);
choice("hook text that isn't scene 1's words", /copied exactly, in order, from scene 1/, f => { f.script.hook_text = "so heavy in your belly?"; }, fast);
choice("hook text of 7 words", /hook_text must be 1 to 6 words/, f => { f.script.hook_text = "a big meal feel so heavy in"; }, fast);
choice("a first title that isn't the hook text", /must be the script's hook_text/, f => { P(f, 0).title = "Why does a big meal"; }, fast);
choice("a script field that isn't allowed", /script: unknown field/, f => { f.script.hook = "x"; }, fast);
choice("a Short shot shorter than its Short minimum", /allowed 1.2 to 6/, f => { f.shots.shots.splice(f.shots.shots.indexOf(F(f, "g3")) + 1, 0, { id: "x", scene: "g3", at: 11, part: "look", props: { world: "path" } }); }, fast);
choice("a long-video shot shorter than its minimum", /allowed 1.8 to 6/, f => { f.shots.shots.splice(1, 0, { id: "x", scene: "g1", at: 12, part: "look", props: { world: "space" } }); }, () => build("long", { lines: [L("Here is a long first line with many words in it for this test.", "look", { world: "desk", subject: "book", text: "a long first line" }), ...lineFor("notes", "items")] }));
if (runs("hook text")) {
  const p = plan(fast()).plan, q = plan(example()).plan, none = { ...example() }; none.script = { ...none.script }; delete none.script.hook_text; const r = plan(none).plan;
  result(p.shots[0].props.title.text === "So heavy in your stomach?" && p.hook && !p.notes.length, "hook text: the script's hook_text becomes the first shot's title", JSON.stringify(p.shots[0].props.title));
  result(!r, "hook text: without it, a first title is refused");
  const bare = clone(none); delete bare.shots.shots[0].props.title; delete bare.shots.shots[0].props.highlight; const s = plan(bare).plan;
  result(q.hook && s && s.hook === false && s.notes.some(n => /no hook_text/.test(n)), "hook text: without it there's no hook layer, and the plan says so", JSON.stringify(s?.notes));
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL("../validate.mjs", import.meta.url)), "a.json", "b.json", "c.json"]); result(cli.status === 2, "recent: validate.mjs refuses to run without --recent");
}
choice("a first shot with a locked camera", /isn't allowed here/, f => { P(f, 0).camera = "rack-focus"; }, fast);
choice("a foreshadow shot from a part that can't", /unknown field "foreshadow"/, f => { Object.assign(F(f, "g1b"), { part: "items", props: { world: "kitchen", foreshadow: true, items: [{ object: "meal", label: "meal" }, { object: "water", label: "meal" }] } }); }, fast);
choice("a foreshadow shot outside the first scene", /goes inside the first scene/, f => { F(f, "g3").props.foreshadow = true; }, fast);
choice("a foreshadow shot with words", /shows only its world and subject/, f => { F(f, "g1b").props.text = "So heavy"; }, fast);
choice("a foreshadow of a later picture that has its own limits", /other limits than scene 1/, f => { f.script.scenes[2].limits = ["Made-up example for testing only."]; }, fast);
choice("a medicine named only in the limits", /only drawn when the spoken words name it/, f => { f.script.scenes[1].text = f.script.scenes[1].text.replace("Zepbound", "This medicine"); f.script.scenes[1].limits = ["Zepbound comes in a pen."]; f.timing = fakeTiming(f.script, 0.82); }, med);
choice("a foreshadow shot that nothing later uses", /nothing later uses this/, f => { F(f, "g1b").props.world = "path"; }, fast);
choice("a foreshadow shot that lasts too long", /allowed 0.6 to 1.2 for a foreshadow shot/, f => { F(f, "g1c").at = 8; }, fast);
choice("four foreshadow shots", /more than 3 foreshadow shots/, f => { f.shots.shots.splice(1, 0, ...[1, 2].map(n => ({ id: `x${n}`, scene: "g1", at: n, part: "look", props: { world: "space", foreshadow: true } }))); }, fast);
choice("a long scene that stays on the shot before", /each sentence starts a new shot/, f => { f.shots.shots = f.shots.shots.filter(s => s.scene !== "g3"); }, fast);
choice("a last line without its own shot", /last line needs its own shot/, f => { const l = L("Notes help.", "look", { world: "space" }); f.script.scenes.push({ id: "g99", text: "Good notes help you remember the most important things.", care: "none" }); f.timing = fakeTiming(f.script, 1.1); }, () => build("short", { lines: [FILL[0], ...lineFor("look", "number"), FILL[3]], pad: false }));
choice("the same move twice in a row", /twice in a row/, f => { F(f, "g2").props.camera = "truck"; F(f, "g3").props.camera = "truck"; }, fast);
choice("one move on too many shots", /may be on at most/, f => { f.shots.shots.forEach((s, i) => { s.props.camera = i % 2 ? "orbit" : "truck"; }); delete F(f, "g6").props.camera; }, () => build("long", { lines: [...lineFor("open", "look", "notes", "items", "compare", "source", "ask", "correction", "number", "chart")] }));
choice("four wide shots in a row", /4 wide shots in a row/, f => { ["truck", "crane", "pedestal", "dolly-out"].forEach((m, i) => { shot(f, i + 1).props.camera = m; }); }, () => build("long", { lines: [...lineFor("open", "look", "notes", "items", "compare", "source", "ask")] }));
choice("a move this part can't use", /isn't a move this part can use/, f => { F(f, "g2").props.camera = "static-locked"; }, fast);
choice("a zoom in a breathing scene", /isn't allowed here/, f => { P(f, 1).camera = "dolly-in"; }, () => build("short", { lines: [FILL[0], L("Sit somewhere quiet and let your shoulders drop.", "look", { world: "space" }, { care: "breathing" }), ...FILL.slice(1)] }));
choice("lungs on the advice shot when the script never talks about breathing", /only for the video's last shot/, f => { f.shots.shots.find(s => s.part === "advice").props.subject = "lungs"; }, example);
choice("lungs on the advice shot when the script names the lungs but never breathing", /when the script talks about breathing out/, f => { f.shots.shots.find(s => s.part === "advice").props.subject = "lungs"; f.script.scenes[1].text = f.script.scenes[1].text.replace(/\.$/, ", and smoking harms your lungs."); f.timing = fakeTiming(f.script, 0.82); }, example);
choice("lungs on the advice shot in the consult room", /this world can't hold that subject/, f => { const a = f.shots.shots.find(s => s.part === "advice"); a.props.subject = "lungs"; a.props.world = "consult"; }, example);
choice("a re-hook that isn't a scene", /rehook: it must be a scene id/, f => { f.shots.rehook = "g99"; }, fast);
choice("a re-hook too early", /Choose a scene between 25% and 80%/, f => { f.shots.rehook = "g2"; }, fast);
choice("a re-hook in the same world", /re-hook shot needs a different world/, f => { Object.assign(F(f, "d").props, { world: "desk", subject: "book", camera: "crane" }); }, example);
choice("a re-hook with the same framing", /needs the other framing/, f => { F(f, "g4").props.camera = "truck"; F(f, "g5").props.camera = "crane"; }, fast);
if (runs("habit: producer")) {
  const p = plan(fast()).plan, them = { format: "9:16", backdrop: p.backdrop, peak: {}, shots: [{ props: { world: p.shots[0].world } }, { props: { world: "desk" } }] }, x = habitProblems(p, [them, them]);
  result(x.some(m => /also opened in/.test(m)), "habit: the producer's own shots.json files are read as recent history", JSON.stringify(x));
  const fat = build("short", { lines: [L("Your blood is a living tissue that your body uses in many ways.", "look", { world: "drifting-cells", text: "a living tissue" }), ...FILL] }), q = plan(fat).plan,   /* a blood Short: two backdrops fit it. A fat Short has only one, since fat-cells is for long videos */ same = { ...habit(q), id: "old", first: "kitchen", main: "kitchen", worlds: ["kitchen"] };
  result(habitProblems(q, [same, { ...same, id: "old2" }]).some(m => /backdrop/.test(m)) && !habitProblems(p, [{ ...same, backdrop: p.backdrop }, { ...same, id: "o2", backdrop: p.backdrop }]).some(m => /backdrop/.test(m)), "habit: the same backdrop 3 times only fails when another one fits");
  { const lean = plan(build("short", { lines: [L("Fat is a living tissue that your body uses in many ways.", "look", { world: "drifting-cells", text: "a living tissue" }), ...FILL] })).plan, was = { ...habit(lean), id: "m1", first: "kitchen", main: "kitchen", worlds: ["kitchen"], backdrop: "mixed-cells" }, got = habitProblems(lean, [was, { ...was, id: "m2" }]);
    result(lean.backdrop === "mixed-cells" && !got.some(m => /backdrop/.test(m)), "habit: a Short about fat, after 2 videos on mixed-cells, isn't asked for another backdrop", JSON.stringify(got)); }
}
await draw("change", "a Short with no useful change for 2.3 s", [A, "items", B, "notes"], "K.hooks.time = t => (t > 6 && t < 8.3 ? 6 : t);");
await draw("camera", "a slow zoom", [A, "items", B, "notes"], wrap("log", 'if (a[0].k === "world" && K.now > 3 && K.now < 9) a[0] = { ...a[0], cam: [0, 0, 0.05 + 0.0002 * Math.round(K.now * 60), 0] }; return real(...a);') + timed);
await draw("medicine-still", "a medicine shown before its name", [A, "medicine"], wrap("subject", "if (a[5] && a[5].a !== undefined) a[5] = { ...a[5], a: 1 }; return real(...a);"));
await draw("reward", "a last picture smaller than a middle one", [A, "items", L("Your notes help each visit go well.", "look", { world: "desk", subject: "notebook" })], p => wrap("log", `if (K.cur === ${p.shots.length - 1}) { if (a[0].k === "focus") a[0] = { ...a[0], w: a[0].w * 0.6, h: a[0].h * 0.6 }; if (a[0].id === "hero" && a[0].hull) a[0] = { ...a[0], hull: a[0].hull.map(([x, y, r]) => [x, y, r * 0.6]) }; } return real(...a);`));
await draw("reward", "a small last picture", [A, "items", B], p => wrap("log", `if (K.cur === ${p.shots.length - 1}) { if (a[0].k === "focus") a[0] = { ...a[0], w: a[0].w * 0.3, h: a[0].h * 0.3 }; if (a[0].id === "hero" && a[0].hull) a[0] = { ...a[0], hull: a[0].hull.map(([x, y, r]) => [x, y, r * 0.3]) }; } return real(...a);`));
await draw("look", "a world whose colours change when it comes back", [A, "items", L("A short walk is also a good time to rest your eyes.", "look", { world: "space", subject: "shoe" })], wrap("log", 'if (a[0].k === "world" && K.now > 9) a[0] = { ...a[0], mix: (a[0].mix + 1) % 3 }; return real(...a);') + timed);
await draw("look", "a caption in another style", [A, B], wrap("log", 'if (a[0].k === "cap") a[0] = { ...a[0], size: 46 }; return real(...a);'));
await draw("frame0", "a hook title of more than 6 words", ["look", A], wrap("log", 'if (a[0].role === "title" && K.cur === 0) a[0] = { ...a[0], s: a[0].s + " and more words here" }; return real(...a);'));
if (runs("hits: hook")) {
  const f = fast(), p = plan(f).plan, { info } = await dryRun(p), hits = makeHits(p, info), hook = hits.filter(h => h.kind === "hook"), says = (hs, re) => checkHits(p, hs).some(m => re.test(m));
  result(hook.length === 1 && hook[0].t === p.captions[0].words[0].start && !checkHits(p, hits).length, "hits: scene 1's first word has the one hook hit", JSON.stringify(hook));
  result(says(hits.filter(h => h.kind !== "hook"), /hook hit/), "hits: a list without its hook"); result(says(hits.map(h => (h.kind === "hook" ? { ...h, t: h.t + 0.3 } : h)), /hook hit/), "hits: a hook that isn't on the first word");
  const c = { ...p, scenes: p.scenes.map((s, i) => (i ? s : { ...s, care: "warning" })) }; result(checkHits(c, hits).some(m => /hook hit|care scene/.test(m)) && !makeHits(c, info).some(h => h.kind === "hook"), "hits: no hook when scene 1 needs care");
}

await fileFaults({ result, runs, caught, base, plan, one, lineFor });
if (!only) { const missing = [...Object.keys(CHECKS), ...Object.keys(PIXEL_CHECKS), ...Object.keys(FILM_LIMITS)].filter(id => !caught.has(id)); result(!missing.length, "every check has a planted fault", missing.join(", ")); }
console.log(failed ? `\n${failed} of ${count} FAILED` : `\nall ${count} passed`); process.exit(failed ? 1 : 0);
