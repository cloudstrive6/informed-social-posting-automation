// Planted-fault tests: every check must catch its fault, and clean videos must pass.
//   node tests/faults.mjs [part of a test's name]
// This file tests the shot choices, the catalogue, the drawing and the hits. faults-files.mjs tests the pixels, words, covers and files.
import { DrawChecks, CHECKS } from "../lib/checks.mjs";
import { dryRun } from "../lib/dry.mjs";
import { FILM_LIMITS } from "../lib/film.mjs";
import { BAR, careZones, checkHits, makeHits, peakPlace } from "../lib/music.mjs";
import { PIXEL_CHECKS } from "../lib/pixels.mjs";
import { CAT, buildPlan, habit, habitProblems, sameWay } from "../lib/plan.mjs";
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

/* ---------- the catalogue explains everything the planner needs, and each example passes the validator */
function catalogueProblems(cat) {
  const out = [], told = (x, what) => { for (const k of ["allowed", "use", "example"]) if (x?.[k] === undefined || x[k] === "") out.push(`${what}: no ${k}`); if (x?.required !== true) out.push(`${what}: doesn't say if it's required`); };
  const ex = cat.example, files = { script: ex.script, timing: fakeTiming(ex.script, 0.82), shots: ex.shots }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const p of buildPlan(files.script, files.timing, files.shots).problems) out.push(`example: ${p}`);
  for (const k of Object.keys(ex.shots)) if (!cat.fields[k]) out.push(`fields: ${k} isn't explained`);
  for (const k of Object.keys(ex.shots.shots[0])) if (!cat.fields.shots?.each?.[k]) out.push(`fields: shots.${k} isn't explained`);
  for (const [k, f] of Object.entries(cat.fields)) { told(f, `fields.${k}`); if (!(k === "shots" ? f.example?.length && f.example.every((s, i) => same(s, ex.shots.shots[i])) : same(f.example, ex.shots[k]))) out.push(`fields.${k}: its example isn't from the tested example`); }
  for (const [k, f] of Object.entries(cat.fields.shots?.each || {})) { told(f, `fields.shots.${k}`); if (!ex.shots.shots.some(s => same(s[k], f.example))) out.push(`fields.shots.${k}: its example isn't from the tested example`); }
  for (const [name, part] of Object.entries(cat.parts)) {
    const walk = p => { if (!cat.propTypes[p.type]) out.push(`propTypes: ${p.type} isn't explained`); if (p.item) walk(p.item); if (p.props) Object.values(p.props).forEach(walk); }; Object.values(part.props).forEach(walk);
    if (!part.example || !part.use || !part.never) { out.push(`parts.${name}: no example, use or never`); continue; }
    const line = L(part.example.scene, name, part.example.props, { care: part.example.care, limits: part.example.limits }), first = ["chapter", "medicine", "urgent-help"].includes(name), f = build(part.formats.includes("9:16") ? "short" : "long", { lines: [...(first ? [FILL[0]] : []), line, FILL[2]] });
    for (const p of plan(f).problems) if (p.startsWith(`shot g${first ? 2 : 1}`) || p.startsWith(`scene g${first ? 2 : 1}`)) out.push(`parts.${name}: its example fails: ${p}`);
  }
  for (const [k, w] of Object.entries(cat.worlds)) if (!w.shows || !w["good-for"] || !w["could-suggest"] || !w.never) out.push(`worlds.${k}: not fully explained`);
  for (const [k, b] of Object.entries(cat.backdrops)) if (!b.for) out.push(`backdrops.${k}: not explained`);
  const seen = new Map(); for (const list of ["parts", "worlds", "subjects", "backdrops", "formats"]) for (const n of Object.keys(cat[list])) { if (seen.has(n)) out.push(`${n} is in both ${seen.get(n)} and ${list}, so its count isn't clear`); seen.set(n, list); }
  return out;
}
if (runs("catalogue")) {
  const now = catalogueProblems(CAT); result(!now.length, "catalogue: everything is explained, and every example is valid", now.slice(0, 4).join("; "));
  const broken = (name, want, change) => { const c = clone(CAT); change(c); const got = catalogueProblems(c); result(got.some(p => want.test(p)), `catalogue: ${name}`, JSON.stringify(got.slice(0, 2))); };
  for (const k of Object.keys(CAT.fields)) broken(`"${k}" isn't explained`, new RegExp(`fields: ${k} isn't`), c => { delete c.fields[k]; });
  for (const k of Object.keys(CAT.fields.shots.each)) broken(`a shot's "${k}" isn't explained`, new RegExp(`shots.${k} isn't`), c => { delete c.fields.shots.each[k]; });
  broken("a field has no example", /fields.backdrop: no example/, c => { delete c.fields.backdrop.example; }); broken("a field's example isn't the tested one", /isn't from the tested/, c => { c.fields.backdrop.example = "planets"; });
  broken("the whole example is wrong", /example: shot c/, c => { c.example.shots.shots[2].props.items[0] = "words nobody says"; }); broken("a part's example is wrong", /parts.look: its example fails/, c => { c.parts.look.example.props.text = "words nobody says"; });
  broken("a part has no example", /parts.number: no example/, c => { delete c.parts.number.example; }); broken("a prop type isn't explained", /propTypes: highlight/, c => { delete c.propTypes.highlight; });
  broken("a world doesn't say what it's good for", /worlds.park/, c => { delete c.worlds.park["good-for"]; }); broken("one name is in two lists", /count isn't clear/, c => { c.worlds.stomach = c.worlds.park; });
}

/* ---------- choices: each change must give a problem that matches */
const base = () => build("short", { lines: [...lineFor("open", "look", "number", "items", "advice"), ...FILL] });
const choice = (name, want, change, make = base) => { if (!runs(`choice: ${name}`)) return; const f = clone(make()); change(f); let got; try { got = plan(f).problems; } catch (e) { got = ["crashed: " + e.message]; } result(got.some(p => want.test(p)) && !got.some(p => p.startsWith("crashed")), `choice: ${name}`, `got ${JSON.stringify(got.slice(0, 3))}`); };
const shot = (f, i) => f.shots.shots[i], P = (f, i) => shot(f, i).props;
/** one line, then ordinary ones */
const one = (text, part, props, more) => () => build("short", { lines: [L(text, part, props, more), ...FILL] });

for (const k of Object.keys(CAT.fields)) choice(`no "${k}"`, new RegExp(`"${k}" is missing|needs one peak`), f => { delete f.shots[k]; });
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
choice("words spoken after the shot ends", /spoken after this shot/, f => { f.shots.shots.splice(2, 0, { id: "late", scene: "g2", at: 6, part: "look", props: { world: "park" } }); P(f, 1).text = "write down what you notice"; });
choice("a subject that isn't listed", /not an allowed choice/, f => { P(f, 1).subject = "syringe"; });
choice("a subject the scene never mentions", /never mentions/, f => { P(f, 0).subject = "lungs"; });
choice("a clock dial in a scene about weight", /could mislead/, f => { P(f, 0).subject = "clock"; }, one("Your weight can change from morning to night, and that is normal at any time.", "look", { world: "desk", subject: "notebook" }));
choice("an unknown backdrop", /unknown backdrop/, f => { f.shots.backdrop = "stars"; });
choice("a backdrop off the topic", /doesn't fit/, f => { f.shots.backdrop = "fat-cells"; });
choice("a shot that's too short", /lasts/, f => { f.shots.shots.splice(1, 0, { id: "q", scene: "g1", at: 1, part: "look", props: { world: "consult" } }); });
choice("a chapter in a Short", /isn't allowed in 9:16/, f => { Object.assign(shot(f, 1), { part: "chapter", props: { world: "park", title: "write down what you notice" } }); });
choice("a Short in 16:9", /can't use/, f => { f.shots.format = "16:9"; });
choice("a first shot that isn't at the start", /first word/, f => { shot(f, 0).at = 2; });
choice("a scene that shares a shot but has other limits", /no shot starts/, f => { f.shots.shots.splice(2, 1); });
choice("shots out of order", /out of order/, f => { [f.shots.shots[1], f.shots.shots[2]] = [f.shots.shots[2], f.shots.shots[1]]; });
choice("an advice scene without the advice part", /advice scenes need the advice part/, f => { Object.assign(shot(f, 4), { part: "look", props: { world: "park" } }); });
choice("part of the advice line", /whole sentence/, f => { P(f, 4).text = "so ask your prescriber"; });

/* places: any listed place may be used for any topic. Only the medical rules and the variety rules limit them */
choice("a place that isn't listed", /not a world this part can use/, f => { P(f, 1).world = "planet"; });
choice("a place this part can't use", /not a world this part can use/, f => { P(f, 2).world = "kitchen"; });
choice("a body part the scene never names", /shows one part of the body/, f => { P(f, 1).world = "liver-tissue"; delete P(f, 1).subject; });
choice("nerves for a worry", /shows one part of the body/, f => { P(f, 0).world = "nerves"; }, one("Feeling worried about this is very common, and you can ask about it.", "look", { world: "bedroom" }));
choice("a place that can't hold its subject", /can't hold/, f => { P(f, 1).world = "kitchen"; });
choice("a place that needs a subject", /needs a subject/, f => { delete P(f, 1).subject; });
choice("a place filling over a third of the video", /becoming a fixed background/, f => { for (const i of [0, 1, 5, 6, 8, 9]) Object.assign(shot(f, i), { part: "look", props: { world: "park" } }); });
choice("four shots in a row in one place", /four shots in a row/, f => { for (const i of [5, 6, 7, 8]) Object.assign(shot(f, i), { part: "look", props: { world: "path" } }); });
choice("too few places", /different worlds/, f => { f.shots.shots.forEach((s, i) => Object.assign(s, { part: "look", props: { world: ["park", "path", "bedroom"][i % 3] } })); });
choice("words on most 'look' shots", /more than half of the 'look' shots/, f => { f.shots.shots.forEach((s, i) => { if (i !== 4 && i !== 2) Object.assign(s, { part: "look", props: { world: ["park", "path", "bedroom", "landmark"][i % 4], text: f.script.scenes[i].text.split(" ").slice(0, 4).join(" ") } }); }); });
if (runs("sharing: scenery")) for (const w of ["park", "path", "landmark", "bedroom"]) { const p = plan(one("Your kidneys help keep your fluids in balance every single day, all year.", "look", { world: w })()); result(!!p.plan, `sharing: scenery such as '${w}' may be used for any topic`, p.problems.slice(0, 2).join("; ")); }
if (runs("habit")) {
  const p = plan(example()).plan, me = habit(p), other = { id: "other", first: "kitchen", main: "kitchen", worlds: ["kitchen", "desk"] }, says = (list, re) => habitProblems(p, list).some(x => re.test(x));
  result(!habitProblems(p, []).length && !habitProblems(p, [other, other, other]).length && !habitProblems(p, [{ ...other, first: me.first }]).length, "habit: a different video passes");
  result(says([{ ...other, first: me.first }, { ...other, id: "o2", first: me.first }], /also opened in/), "habit: the third video in a row that opens in one place"); result(says([{ ...other, main: me.main }, { ...other, id: "o2", main: me.main }], /main world/), "habit: the third video in a row with one main place");
  result(says([{ ...me, id: "o1" }], /exactly the same worlds/), "habit: the same places as the last video"); result(says([{ id: 1 }], /damaged/) && says("x", /damaged/), "habit: a damaged list");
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
  choice(`a ${care} scene without its own part`, new RegExp(`${care} scenes need the ${need} part`), f => { Object.assign(shot(f, i), { part: "look", props: { world: "park" } }); }, careful);
  choice(`a ${care} scene split into two shots`, /needs exactly one shot/, f => { f.shots.shots.splice(i + 1, 0, { id: "x", scene: f.script.scenes[i].id, at: 8, part: "look", props: { world: "consult" } }); }, careful);
  choice(`a ${care} scene whose own part starts late`, /starting at word 0|must start at its first word/, f => { shot(f, i).at = 3; }, careful);
}
choice("another part's words in a breathing scene", /only its own part can have words/, f => { P(f, 1).text = "let your shoulders drop"; }, () => build("short", { lines: [FILL[0], L("Sit down somewhere quiet and let your shoulders drop as you rest.", "look", { world: "park" }, { care: "breathing" }), ...FILL.slice(1)] }));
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
choice("a correction that comes first", /must come after/, f => { [P(f, 0).claim, P(f, 0).correction] = [P(f, 0).correction, P(f, 0).claim]; }, () => build("short", { lines: lineFor("correction") }));
choice("a signal without a receptor", /word this prop needs/, f => { P(f, 0).receptor = "on the cell"; }, () => build("short", { lines: lineFor("signal") }));
choice("a slow stomach the scene doesn't describe", /doesn't say what wave would show/, f => { f.script.scenes[0].text = f.script.scenes[0].text.replace("more slowly", "as usual"); f.timing.scenes[0].words.forEach(w => { if (w.w === "more") w.w = "as"; if (w.w === "slowly") w.w = "usual"; }); P(f, 0).word = "usual"; }, () => build("short", { lines: lineFor("wave") }));
choice("blood cells the scene never mentions", /doesn't say what follow would show/, f => { Object.assign(shot(f, 1), { part: "follow", props: { world: "inside-vessel", text: "write down what you notice" } }); });
choice("a rising line for words that say it levelled off", /don't say this direction/, f => { P(f, 0).stages[1].direction = "up"; }, () => build("short", { lines: lineFor("trend") }));
choice("a falling line for 'kept going, but more slowly'", /don't say this direction/, f => { P(f, 0).stages = [{ text: "kept going, but more slowly", direction: "down-gently" }]; }, () => build("short", { lines: [L("In this made-up study, it kept going, but more slowly, for months.", "trend", { world: "path", stages: [] }), ...FILL] }));
choice("a plane the script never mentions", /doesn't mention a plane/, f => { P(f, 0).traveller = "plane"; }, () => build("short", { lines: lineFor("trend") }));
if (runs("trend words")) result(sameWay("it did not fall", "down") === false && sameWay("rose and then fell", "up") === false && sameWay("fell slowly", "down") === false && sameWay("fell slowly", "down-gently"), "trend words: a negative, mixed or differently paced phrase never counts");

choice("a timing word that's different", /don't match the script/, f => { f.timing.scenes[1].words[2].w = "hurt"; });
choice("a missing timing word", /don't match the script/, f => { f.timing.scenes[1].words.splice(2, 1); });
choice("word times out of order", /out of order/, f => { f.timing.scenes[1].words[2].start = 0; });
choice("a duration that isn't whole frames", /whole number of frames/, f => { f.timing.duration += 0.004; });
choice("the wrong frame rate", /60/, f => { f.timing.fps = 30; });
choice("a bad script id", /bad id/, f => { f.script.id = "../x"; });
choice("a shot that isn't an object", /not an object/, f => { f.shots.shots[1] = 5; });
choice("one part three times in a row", /ask 3 times in a row/, f => { for (const i of [1, 2, 3]) Object.assign(shot(f, i), { part: "ask", props: { world: "consult", object: "talk", question: "x" } }); });
choice("'look' four times in a row", /look 4 times in a row/, f => { for (const i of [0, 1, 2, 3]) Object.assign(shot(f, i), { part: "look", props: { world: ["park", "path"][i % 2] } }); });
if (runs("sharing")) {
  const f = build("short", { lines: [...FILL, ...lineFor("advice"), L("Remember that.", "look", { world: "park" })], pad: false }), end = f.shots.shots.pop(), got = plan(f);
  result(!!got.plan && got.plan.shots.length === f.shots.shots.length && got.plan.captions.at(-1).words.at(-1).w === "that.", "sharing: a short closing scene with care none can stay on the advice shot", JSON.stringify([end.id, got.problems]));
  const g = build("short", { lines: [L("This line talks about breathing, a warning and urgent signs, as words only.", "look", { world: "desk", subject: "book", text: "as words only" }), ...FILL] }), free = plan(g).problems; result(!free.length, "sharing: care is never guessed from the words", JSON.stringify(free));
}
if (runs("numbers")) {
  let ok = true; for (let n = 0; n < 1000; n++) if (toDigits(numberWords(n).replace(/(ty) (one|two|three|four|five|six|seven|eight|nine)\b/g, "$1-$2"), true) !== String(n)) ok = false; result(ok, "numbers: 0 to 999 turn into the right digits");
  result(["up to four percent", "more than thirty percent", "one and three-quarters percent", "a fifty-two-week trial"].every(s => chartValue(s) === null) && chartValue("about fifteen to twenty-one percent").hi === 21, "numbers: a bar refuses values it can't show honestly");
}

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
await draw("full-screen", "a shot drawn in another listed place", [A], wrap("log", 'if (a[0].k === "world" && a[0].name === "park") a[0] = { ...a[0], name: "bedroom" }; return real(...a);'));
await draw("subject-size", "a tiny main subject", ["look", A], wrap("subject", 'if (a[5]?.id === "hero") a[4] *= 0.25; return real(...a);'));
await draw("change", "nothing happens for 5 s", ["number", "items"], "K.hooks.time = t => (t > 5.2 && t < 10.2 ? 5.2 : t);");
await draw("on-word", "a number that lights 1.2 s late", [A, "number"], act("number", "const f = r.state; r.state = t => f(t - 1.2)"));
await draw("on-word", "a signal that never fits its receptor", [A, "signal"], act("signal", "r.state = () => 0"));
await draw("repeat", "the same composition in neighbouring places", [A, "items", B, "notes"], wrap("setup", "const r = real(...a); r.visits[2].sig = r.visits[0].sig; return r;"));
await draw("repeat", "one composition used too often", [...FILL, "look", "open", "items"], wrap("setup", "const r = real(...a); r.visits.forEach((v, i) => { if (i % 3 === 0) v.sig = 'same'; }); return r;"));
await draw("repeat", "the same scene change twice in a row", [A, "items", B, "notes"], wrap("setup", "const r = real(...a); r.joins[1].kind = r.joins[0].kind; return r;"));
await draw("panels", "a window with a picture in it", [A], after('K.log({ k: "window", id: "window", a: 1 })'));
await draw("panels", "pages on screen most of the time", [A, "notes", "items", "compare", B], after('K.log({ k: "sheet", id: "page", a: 1, x: 0, y: 0, w: 5, h: 5 })'));
await draw("trend", "a line that rises when its words say it levelled off", [A, "trend"], wrap("log", 'if (a[0].k === "trend") a[0] = { ...a[0], ys: a[0].ys.map((y, i) => y - 80 * i) }; return real(...a);'));
await draw("trend", "a line without 'Not to scale'", [A, "trend"], wrap("text", 'if (a[5]?.role === "foot") return; return real(...a);'));
await draw("molecule", "carbon dioxide with a single bond", [A], 'K.MOLS["carbon-dioxide"].bonds[0][2] = 1;' + after('K.molecule("carbon-dioxide", 500, 1250, 17)'));
await draw("molecule", "straight water", [A], 'K.MOLS["water-molecule"].atoms[1][2] = 0; K.MOLS["water-molecule"].atoms[2][2] = 0;' + after('K.molecule("water-molecule", 500, 1250, 17)'));
await draw("molecule", "a glowing molecule", [A], after('K.ctx.save(); K.ctx.shadowBlur = 20; K.molecule("oxygen", 500, 1250, 17); K.ctx.restore()'));
await draw("countable", "two molecules", [A], after('K.molecule("oxygen", 300, 1250, 17); K.molecule("oxygen", 700, 1250, 17)'));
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
const lungs = L("Your lungs move air in and out all day and all night long.", "look", { world: "organ-space", subject: "lungs", text: "Your lungs move air in and out" }), restful = L("Sit down somewhere quiet and let your shoulders drop as you rest for a while.", "look", { world: "park" }, { care: "breathing" });
await draw("no-rhythm", "lungs that swell and shrink", [A, lungs], wrap("subject", 'if (a[0] === "lungs") a[4] *= 1 + 0.04 * Math.sin(a[1] * 2); return real(...a);'));
await draw("no-rhythm", "a camera that zooms in and out in a breathing scene", [A, restful], wrap("log", 'if (a[0].k === "world") a[0] = { ...a[0], cam: [a[0].cam[0], a[0].cam[1], a[0].cam[2] + 0.03 * Math.sin(K.now * 2), 0] }; return real(...a);') + timed);
await draw("in-frame", "a subject cut off by the edge", ["look", A], wrap("subject", 'if (a[5]?.id === "hero") a[2] -= 620; return real(...a);'));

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
  const quiet = L("Sit somewhere quiet and let your shoulders drop.", "look", { world: "park" }, { care: "breathing" }), wordy = L("Here breathing is only a word, and so is warning, so this keeps its sounds.", "look", { world: "desk", subject: "book", text: "Here breathing is only a word", also: "this keeps its sounds" });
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

await fileFaults({ result, runs, caught, base, plan, one, lineFor });
if (!only) { const missing = [...Object.keys(CHECKS), ...Object.keys(PIXEL_CHECKS), ...Object.keys(FILM_LIMITS)].filter(id => !caught.has(id)); result(!missing.length, "every check has a planted fault", missing.join(", ")); }
console.log(failed ? `\n${failed} of ${count} FAILED` : `\nall ${count} passed`); process.exit(failed ? 1 : 0);
