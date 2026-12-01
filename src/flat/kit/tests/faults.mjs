// Plants a fault for every check and makes sure that check fails. First, clean videos must pass.
//   node tests/faults.mjs [part of a name]      exits 0 only when every fault is caught
import { execFileSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { CHECKS, contrast } from "../lib/checks.mjs";
import { dryRun } from "../lib/dry.mjs";
import { checkVideo, join, joinList, startEncoder } from "../lib/media.mjs";
import { openKit } from "../lib/browser.mjs";
import { BAR, careZones, checkHits, makeHits, peakPlace } from "../lib/music.mjs";
import { PIXEL_CHECKS, PopScan, makeGrid, wholeVideo, worstContrast } from "../lib/pixels.mjs";
import { buildPlan } from "../lib/plan.mjs";
import { chartValue, numberWords, toDigits } from "../lib/text.mjs";
import { FILL, LINES, build } from "./gallery.mjs";
import { fakeTiming } from "./timing.mjs";

const only = process.argv[2] || "", caught = new Set(); let failed = 0, count = 0;
const result = (ok, name, why = "") => { count++; if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : "  " + why}`); };
const part = (...names) => names.map(n => LINES.find(l => l.shots[0][1] === n));
const clone = o => JSON.parse(JSON.stringify(o));
const plan = f => buildPlan(f.script, f.timing, f.shots);

/* ---------- clean videos pass */
const cases = { short: () => build("short"), long: () => build("long") };
if (!only) for (const [n, make] of Object.entries(cases)) { const p = plan(make()); let bad = p.problems; if (p.plan) bad = (await dryRun(p.plan, { workers: 4 })).problems.map(q => `${q.id}: ${q.msg} at ${(q.first / 60).toFixed(1)} s`); result(!bad.length, `clean ${n} gallery passes`, bad.slice(0, 5).join("; ")); }

/* ---------- choices: each change must give a problem that matches */
const base = () => build("short", { lines: [...part("hero-question", "subject", "number", "food", "advice"), LINES.at(-1)] });
const choice = (name, want, change, make = base) => { if (only && !name.includes(only)) return; const f = clone(make()); change(f); let got; try { got = plan(f).problems; } catch (e) { got = ["crashed: " + e.message]; } result(got.some(p => want.test(p)) && !got.some(p => p.startsWith("crashed")), `choice: ${name}`, `got ${JSON.stringify(got.slice(0, 3))}`); };
const shot = (f, i) => f.shots.shots[i], P = (f, i) => shot(f, i).props;
choice("unknown part", /unknown part/, f => { shot(f, 1).part = "planet"; });
choice("a part named like a built-in", /unknown part/, f => { shot(f, 1).part = "constructor"; });
choice("unknown prop", /unknown field/, f => { P(f, 1).colour = "red"; });
choice("a position in the props", /unknown field/, f => { P(f, 1).x = 40; });
choice("unknown top-level field", /unknown field/, f => { f.shots.code = "alert(1)"; });
choice("text that isn't in the script", /isn't in the scene/, f => { P(f, 1).text = "Your kidneys cure everything"; });
choice("a number that isn't in the script", /isn't in the scene/, f => { P(f, 2).value = "about ninety percent"; });
choice("a number without its 'about'", /in front of the number/, f => { P(f, 2).value = "forty-two percent"; });
choice("a phrase that loses its 'not'", /leaves out a "not"/, f => { f.shots.shots[4].props.text = "personal advice"; f.shots.shots[1].props.also = undefined; }, () => { const f = base(); f.shots.shots[4].part = "subject"; f.shots.shots[4].props = { text: "x", subject: "talk" }; return f; });
choice("words spoken after the shot ends", /spoken after this shot/, f => { f.shots.shots.splice(2, 0, { id: "late", scene: "g2", at: 5, part: "subject", props: { text: "every single day", subject: "kidneys" } }); }, base);
choice("a banned subject", /not an allowed choice/, f => { P(f, 1).subject = "planet"; });
choice("a subject the script never mentions", /never mentions/, f => { P(f, 1).subject = "lungs"; });
choice("a clock dial in a scene about weight", /could mislead/, f => { P(f, 1).subject = "clock"; }, () => { const l = { text: "Your weight can change from morning to night, and that is normal.", shots: [["", "subject", { text: "that is normal", subject: "label" }]] }; return build("short", { lines: [...part("hero-question"), l, LINES.at(-1)] }); });
choice("an unknown backdrop", /unknown backdrop/, f => { f.shots.backdrop = "planets"; });
choice("a backdrop off the topic", /doesn't fit/, f => { f.shots.backdrop = "heart"; });
choice("a shot that's too short", /lasts/, f => { f.shots.shots.splice(1, 0, { id: "q", scene: "g1", at: 1, part: "hero-question", props: P(f, 0) }); });
choice("a chapter in a Short", /isn't allowed in 9:16/, f => { shot(f, 1).part = "chapter"; shot(f, 1).props = { title: "every single day", subject: "kidneys" }; });
choice("a Short in 16:9", /can't use/, f => { f.shots.format = "16:9"; });
choice("a first shot that isn't at the start", /first word/, f => { shot(f, 0).at = 2; });
choice("a scene that shares a shot but has other limits", /no shot starts/, f => { f.shots.shots.splice(2, 1); });
choice("shots out of order", /out of order/, f => { [f.shots.shots[1], f.shots.shots[2]] = [f.shots.shots[2], f.shots.shots[1]]; });
choice("an advice scene without the advice part", /advice scenes need the advice part/, f => { shot(f, 4).part = "subject"; shot(f, 4).props = { text: "Not personal advice", subject: "talk" }; });
choice("part of the advice line", /whole sentence/, f => { P(f, 4).text = "so ask your prescriber"; });
/* care comes only from script.json */
const careful = () => build("short", { lines: [...part("subject", "food", "warning", "urgent-help", "advice"), LINES.at(-1), ...FILL.slice(0, 3)] });
choice("a scene with no care", /care must be/, f => { delete f.script.scenes[1].care; });
choice("a care value that isn't allowed", /care must be/, f => { f.script.scenes[1].care = "careful"; });
choice("a care value that isn't text", /care must be/, f => { f.script.scenes[1].care = ["none"]; });
choice("the warning part in a scene with care none", /warning doesn't suit a scene whose care is none/, f => { f.script.scenes[2].care = "none"; }, careful);
choice("the urgent-help part in a warning scene", /urgent-help doesn't suit a scene whose care is warning/, f => { f.script.scenes[3].care = "warning"; }, careful);
choice("the advice part in a scene with care none", /advice doesn't suit a scene whose care is none/, f => { f.script.scenes[4].care = "none"; }, careful);
choice("a food part in a warning scene", /food doesn't suit a scene whose care is warning/, f => { f.script.scenes[1].care = "warning"; }, careful);
for (const [i, care, need] of [[2, "warning", "warning"], [3, "urgent", "urgent-help"]]) choice(`a ${care} scene without its own part`, new RegExp(`${care} scenes need the ${need} part`), f => { shot(f, i).part = "subject"; shot(f, i).props = { text: f.script.scenes[i].text.split(" ").slice(0, 4).join(" "), subject: "label" }; }, careful);
choice("an urgent scene that shares the shot before it", /its care differs/, f => { f.shots.shots.splice(3, 1); }, careful);
choice("a scene with care none that stays on an urgent shot", /its care differs/, f => { f.script.scenes[4].care = "none"; f.shots.shots.splice(4, 1); }, careful);
choice("overlapping scene times", /scene times overlap/, f => { f.timing.scenes[1].start = f.timing.scenes[0].end - 0.2; });
/* the one peak */
const word = (f, t, ok = () => true) => { const all = f.timing.scenes.flatMap(s => s.words.map((w, at) => ({ scene: s.id, at, w }))).filter(x => ok(x.w)); const { scene, at } = all.reduce((a, b) => (Math.abs(b.w.start - t) < Math.abs(a.w.start - t) ? b : a)); return { scene, at }; };
choice("no peak", /needs one peak/, f => { delete f.shots.peak; });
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
choice("a video too short for the music", /too short for the music/, f => { f.shots.peak = word(f, 6); }, () => ({ ...build("short", { lines: part("hero-question", "subject"), pad: false }) }));
choice("guesses out of order", /spoken order/, f => { P(f, 0).guesses.reverse(); });
choice("a medicine that isn't in the list", /fixed list/, f => { P(f, 1).name = "this picture"; }, () => build("short", { lines: part("subject", "medicine") }));
choice("the wrong form of a medicine", /fixed list/, f => { P(f, 1).form = "tablet"; }, () => build("short", { lines: part("subject", "medicine") }));
choice("a form the scene doesn't say", /doesn't say this form/, f => { P(f, 1).form = "vial"; }, () => build("short", { lines: part("subject", "medicine") }));
choice("a medicine as the first shot", /can't be medicine/, () => {}, () => build("short", { lines: part("medicine") }));
choice("one subject four times in a row", /four times in a row/, f => { for (const i of [1, 2, 3, 4]) { shot(f, i).props = { ...P(f, i), subject: "label" }; } });
choice("a chart with two units", /different units/, f => { f.script.scenes[0].text = f.script.scenes[0].text.replace("twenty percent", "twenty weeks"); f.timing.scenes[0].words.forEach((w, i, a) => { if (a[i - 1]?.w === "twenty" && w.w === "percent") w.w = "weeks"; }); P(f, 0).bars[1].value = "twenty weeks"; }, () => build("short", { lines: part("chart") }));
choice("a chart of words that aren't a value", /honestly/, f => { P(f, 0).bars[1].value = "in group two"; }, () => build("short", { lines: part("chart") }));
choice("a correction that comes first", /must come after/, f => { [P(f, 0).claim, P(f, 0).correction] = [P(f, 0).correction, P(f, 0).claim]; }, () => build("short", { lines: part("correction") }));
choice("a signal without a receptor", /word this prop needs/, f => { P(f, 0).receptor = "on the cell"; }, () => build("short", { lines: part("signal") }));
choice("a journey the script doesn't describe", /doesn't say what journey/, f => { f.script.scenes[0].text = f.script.scenes[0].text.replace("moves", "sits").replace("reaches", "near"); f.timing.scenes[0].words.forEach(w => { w.w = w.w.replace("moves", "sits").replace("reaches", "near"); }); }, () => build("short", { lines: part("journey") }));
choice("a timing word that's different", /don't match the script/, f => { f.timing.scenes[1].words[2].w = "hurt"; });
choice("a missing timing word", /don't match the script/, f => { f.timing.scenes[1].words.splice(2, 1); });
choice("word times out of order", /out of order/, f => { f.timing.scenes[1].words[2].start = 0; });
choice("a duration that isn't whole frames", /whole number of frames/, f => { f.timing.duration += 0.004; });
choice("the wrong frame rate", /60/, f => { f.timing.fps = 30; });
choice("a bad script id", /bad id/, f => { f.script.id = "../x"; });
choice("a shot that isn't an object", /not an object/, f => { f.shots.shots[1] = 5; });
choice("one part three times in a row", /ask 3 times in a row/, f => { for (const i of [1, 2, 3]) { shot(f, i).part = "ask"; shot(f, i).props = { object: "talk", question: "x" }; } });
choice("subject five times in a row", /subject 5 times in a row/, f => { for (const i of [0, 1, 2, 3, 4]) shot(f, i).part = "subject"; });
if (!only || "sharing".includes(only)) {
  const f = build("short", { lines: [...FILL, ...part("advice"), { ...LINES.at(-1), text: "Remember that." }], pad: false }), end = f.shots.shots.pop(), got = plan(f);
  result(!!got.plan && got.plan.shots.length === f.shots.shots.length && got.plan.captions.at(-1).words.at(-1).w === "that.", "sharing: a short closing scene with care none can stay on the advice shot", JSON.stringify([end.id, got.problems]));
  const g = build("short", { lines: [...part("hero-question", "subject", "food"), ...FILL] }); g.script.scenes[1].text = "Not personal advice, but a warning about breathing and urgent signs."; g.script.scenes[1].care = "none"; g.timing = fakeTiming(g.script, 0.82); Object.assign(g.shots.shots[1], { part: "subject", props: { text: "Not personal advice", subject: "label" } }); const free = plan(g).problems.filter(p => !/^peak/.test(p));
  result(!free.length, "sharing: care is never guessed from the words", JSON.stringify(free));
}
if (!only) {
  let ok = true; for (let n = 0; n < 1000; n++) if (toDigits(numberWords(n).replace(/(ty) (one|two|three|four|five|six|seven|eight|nine)\b/g, "$1-$2"), true) !== String(n)) ok = false; result(ok, "numbers: 0 to 999 turn into the right digits");
  result(["up to four percent", "more than thirty percent", "one and three-quarters percent", "a fifty-two-week trial"].every(s => chartValue(s) === null) && chartValue("about fifteen to twenty-one percent").hi === 21, "numbers: a bar refuses values it can't show honestly");
}

/* ---------- drawing: JavaScript run in the page before setup plants each fault */
const draw = async (id, name, names, inject) => {
  if (only && !`${id} ${name}`.includes(only)) return; caught.add(id);
  const lines = [...names.map(n => (typeof n === "string" ? part(n)[0] : n)), ...(names.includes("advice") || names.includes(LINES.at(-1)) ? [] : [LINES.at(-1)])], f = build("short", { lines }), p = plan(f); if (!p.plan) return result(false, `${id}: ${name}`, p.problems.slice(0, 3).join("; "));
  if (id === "text-fits") { const got = (await dryRun(p.plan)).problems; return result(got.some(q => q.id === id), `${id}: ${name}`); }   // this fault is in the files, not the drawing
  const clean = (await dryRun(p.plan, { workers: 2 })).problems.filter(q => q.id === id), got = (await dryRun(p.plan, { workers: 2, inject })).problems;
  result(!clean.length && got.some(q => q.id === id), `${id}: ${name}`, clean.length ? `fails before the fault: ${clean[0].msg}` : `got ${[...new Set(got.map(q => q.id))].join(", ") || "nothing"}`);
};
const after = js => `K.hooks.after = t => { K.cur = 0; ${js}; K.cur = null; };`, wrap = (fn, js) => `{ const real = K.${fn}; K.${fn} = (...a) => { ${js} }; }`;
await draw("text-fits", "limits that need too many lines", [{ ...part("subject")[0], limits: ["This made-up limit is long on purpose, so it needs far more room than the limit box has, even after it wraps onto several lines of small text.", "And this second made-up limit makes it longer still, so the two of them together can't possibly fit."] }, LINES.at(-1)], "");
await draw("text-cut", "a label past the edge", ["subject"], after('K.text("Not to scale", 1010, 700, 40, "#ffffff")'));
await draw("text-cut", "a label under the app buttons", ["subject"], after('K.text("The claim", 900, 1300, 40, "#ffffff")'));
await draw("text-overlap", "two labels on top of each other", ["subject"], after('K.text("Not to scale", 540, 1392, 40, "#ffffff"); K.text("The claim", 540, 1400, 40, "#ffffff")'));
await draw("text-size", "a 20 px label", ["subject"], after('K.text("Not to scale", 540, 1392, 20, "#ffffff")'));
await draw("text-contrast", "grey words on a dark box", ["subject"], after('K.text("Not to scale", 540, 1392, 40, "#35566b", { bg: "#0a2e43" })'));
await draw("read-time", "a label that shows for half a second", ["subject"], after('K.A(K.pr(t, 2, 0.2) * (1 - K.pr(t, 2.5, 0.2)), () => K.text("Not to scale", 540, 1392, 40, "#ffffff", { id: "brief" }))'));
await draw("limits", "limits at 80%", ["number"], wrap("text", 'if (a[5]?.role !== "limit") return real(...a); K.A(0.8, () => real(...a));'));
await draw("advice", "the advice line starts 3.4 s before its shot ends", ["subject", "advice"], '{ const real = K.PARTS.advice; K.PARTS.advice = (s, Z) => { const L = real(s, Z); L.stack[0].t = s.t1 - 3.4; return L; }; }');
await draw("advice", "a frozen picture behind the advice", ["subject", "advice"], wrap("subject", "a[1] = 1; a[2] = 500; a[3] = 600; a[4] = 200; return real(...a);"));
const actionFirst = { text: "Call your local emergency number right away if someone faints and does not wake up.", care: "urgent", shots: [[0, "urgent-help", { sign: "if someone faints and does not wake up", action: "Call your local emergency number right away" }]] };
await draw("cause-first", "an urgent action that shows before its sign, when the script says the action first", ["subject", actionFirst], '{ const real = K.PARTS["urgent-help"]; K.PARTS["urgent-help"] = (s, Z) => { const L = real(s, Z); L.stack.forEach(b => { b.t = b.cause ? s.props.sign.t : s.props.action.t; b.after = b.cause = false; }); return L; }; }');
await draw("cause-first", "a warning's effect that shows before its cause", ["subject", "warning"], '{ const real = K.PARTS.warning; K.PARTS.warning = (s, Z) => { const L = real(s, Z); L.stack.forEach(b => { b.t = b.cause ? s.t0 + 3 : s.t0; b.after = b.cause = false; }); return L; }; }');
await draw("cause-first", "a cause with a line missing", ["subject", "warning"], wrap("log", 'if (a[0].role === "title" && /cause#1$/.test(a[0].id)) return; return real(...a);'));
await draw("under-label", "a picture behind the title", ["subject"], 'K.hooks.after = t => { const q = K.rec && K.rec.find(r => r.role === "title"); if (q) { K.cur = 0; K.subject("cell", t, q.x + q.w / 2, q.y, 60, { id: "extra" }); K.cur = null; } };');
await draw("under-label", "a backdrop object behind the logo", ["subject"], after('K.log({ k: "bg", id: "bgx", kind: "cell", a: 0.5, x: 540, y: 140, hull: [[540, 140, 80]], cut: true })'));
await draw("caption-clear", "a picture behind the caption", ["subject"], after('K.subject("cell", t, 500, 1500, 60, { id: "extra" })'));
await draw("even-fade", "a label that fades apart from its line", ["subject"], after('K.A(0.5, () => K.text("Not to scale", 540, 1392, 40, "#ffffff", { group: "pair1" })); K.log({ k: "pointer", id: "pair1", a: 1, to: [0, 0], target: "x", group: "pair1" })'));
await draw("pop", "a label that appears in one frame", ["subject"], after('if (t >= 3) K.text("Not to scale", 540, 1392, 40, "#ffffff")'));
await draw("pop", "a picture that jumps", ["subject"], wrap("subject", 'if (a[1] > 3) a[2] += 130; return real(...a);'));
await draw("blink", "a label that shows for 6 frames", ["subject"], after('const u = (t - 3) * 60; if (u > 0 && u < 6) K.A(u < 1 ? 0.2 : u > 5 ? 0.2 : 0.4, () => K.text("Not to scale", 540, 1392, 40, "#ffffff", { id: "blinker" }))'));
await draw("empty", "the carrier almost vanishes", ["subject"], "K.hooks.before = (t, { g }) => { if (t > 3 && t < 3.3) { g.w = g.h = 40; g.r = 20; } };");
await draw("empty", "the bead is missing from a change", ["subject", "food"], wrap("log", 'if (a[0].k === "bead") return; return real(...a);'));
await draw("empty", "the picture and words are missing for 1.5 s", ["subject"], "K.hooks.before = (t, { live }) => { if (t > 2 && t < 3.5) live.length = 0; };");
await draw("change", "nothing happens for 5 s", ["number", "food"], "K.hooks.time = t => (t > 5.2 && t < 10.2 ? 5.2 : t);");
await draw("molecule", "carbon dioxide with a single bond", ["subject"], 'K.MOLS["carbon-dioxide"].bonds[0][2] = 1;' + after('K.molecule("carbon-dioxide", 540, 1392, 17)'));
await draw("molecule", "straight water", ["subject"], 'K.MOLS["water-molecule"].atoms[1][2] = 0; K.MOLS["water-molecule"].atoms[2][2] = 0;' + after('K.molecule("water-molecule", 540, 1392, 17)'));
await draw("molecule", "a glowing molecule", ["subject"], after('K.ctx.save(); K.ctx.shadowBlur = 20; K.molecule("oxygen", 540, 1392, 17); K.ctx.restore()'));
await draw("molecule", "two sizes in the backdrop", ["subject"], after('K.molecule("oxygen", 300, 1392, 17, 0, { set: "backdrop" }); K.molecule("oxygen", 700, 1392, 22, 0, { set: "backdrop" })'));
await draw("countable", "a whole set of cells", ["subject"], after('K.log({ k: "set", id: "cells", n: 5, cut: 0, a: 1 })'));
await draw("countable", "a backdrop object that isn't cut off", ["subject"], wrap("log", 'if (a[0].k === "bg") a[0].cut = a[0].x > 100 && a[0].x < 900 ? false : a[0].y < 400 ? false : a[0].cut; return real(...a);'));
await draw("joined", "a label's line that misses its object", ["signal"], wrap("log", 'if (a[0].k === "pointer") a[0].to = [a[0].to[0] + 120, a[0].to[1]]; return real(...a);'));
await draw("joined", "a route that stops short", ["journey"], wrap("log", 'if (a[0].k === "join") a[0].to = [a[0].to[0] - 60, a[0].to[1]]; return real(...a);'));
await draw("text-source", "invented words", ["subject"], after('K.text("Guaranteed results", 540, 1392, 40, "#ffffff")'));
await draw("text-source", "another scene's words", ["subject", "number"], after('K.text("over 12 weeks", 540, 1392, 40, "#ffffff")'));
await draw("banned", "a planet", ["subject"], "K.ART.planet = K.ART.cell;" + after('K.subject("planet", t, 300, 1200, 60)'));
await draw("banned", "a planet in the backdrop", ["subject"], after('K.log({ k: "bg", id: "bgx", kind: "planet", a: 0.5, x: 0, y: 0, hull: [], cut: true })'));
await draw("frame0", "no subject on frame 0", ["hero-question"], '{ const real = K.PARTS["hero-question"]; K.PARTS["hero-question"] = (s, Z) => ({ ...real(s, Z), hero: null }); }');
await draw("frame0", "nothing moves in the first 0.5 s", ["hero-question"], "K.hooks.time = t => (t < 0.6 ? 0 : t);");
await draw("loop", "the last frame is from earlier", ["subject"], "K.hooks.time = t => (t > K.T - 0.1 ? K.T - 3 : t);");
await draw("captions", "a missing caption word", ["subject"], wrap("setup", "a[0] = JSON.parse(JSON.stringify(a[0])); a[0].captions[1].words.pop(); return real(...a);"));
await draw("captions", "a word that lights 0.3 s late", ["subject"], wrap("setup", "a[0] = JSON.parse(JSON.stringify(a[0])); a[0].captions[1].words[1].start += 0.3; return real(...a);"));
await draw("captions", "a word spelled another way", ["subject"], wrap("setup", 'a[0] = JSON.parse(JSON.stringify(a[0])); a[0].captions[1].words[0].w = "kidnees"; return real(...a);'));
await draw("captions", "captions that blink off", ["subject"], wrap("log", 'if (a[0].k === "cap" && Math.floor(K.now * 60) % 90 < 6 && K.now > 1) return; return real(...a);') + "K.hooks.before = t => { K.now = t; };");
await draw("medicine-still", "a medicine that drifts", ["subject", "medicine"], wrap("subject", 'if (K.ART[a[0]].medicine) a[2] += 8 * Math.sin(a[1] * 3); return real(...a);'));
await draw("medicine-still", "a form that wasn't chosen", ["subject"], after('K.subject("vial", t, 300, 1200, 60)'));
await draw("equal-pair", "one side drawn larger", ["compare"], wrap("log", 'if (a[0].k === "pair" && a[0].i) a[0].r *= 1.1; return real(...a);'));
await draw("correction", "a correction smaller than its claim", ["correction"], wrap("text", 'if (a[5]?.role === "correction") a[3] *= 0.5; return real(...a);'));
await draw("chart", "a bar longer than its number", ["chart"], wrap("setup", "a[0] = JSON.parse(JSON.stringify(a[0])); a[0].shots[0].props.bars[1].value.hi = a[0].shots[0].props.bars[1].value.lo = 30; return real(...a);"));
await draw("no-rhythm", "lungs that swell and shrink", [{ text: "Your lungs move air in and out all day and all night long.", shots: [["", "subject", { text: "Your lungs move air in and out", subject: "lungs", also: "all night long" }]] }, LINES.at(-1)], wrap("subject", 'if (a[0] === "lungs") a[4] *= 1 + 0.04 * Math.sin(a[1] * 2); return real(...a);'));
const restful = { text: "Sit down somewhere quiet and let your shoulders drop as you rest for a while.", care: "breathing", shots: [["", "subject", { text: "let your shoulders drop", subject: "label", also: "as you rest for a while" }]] };
await draw("no-rhythm", "a picture that pulses in a breathing scene", ["subject", restful], wrap("subject", 'if (a[0] === "label") a[4] *= 1 + 0.03 * Math.sin(a[1] * 2); return real(...a);'));
await draw("no-rhythm", "a window that pulses in a breathing scene", ["subject", restful], "K.hooks.before = (t, { g, live }) => { if (live.some(l => l[0].care === 'breathing')) g.z *= 1 + 0.02 * Math.sin(t * 2); };");
await draw("in-frame", "a subject cut off by the edge", ["subject"], wrap("subject", 'if (a[5]?.id === "hero") a[2] -= 420; return real(...a);'));

/* ---------- hits.json: none in care scenes, whatever the words say, and exactly one peak */
if (!only || "hits".includes(only)) {
  const quiet = { text: "Sit down somewhere quiet and let your shoulders drop as you rest for a while.", care: "breathing", shots: [["", "subject", { text: "as you rest for a while", subject: "label", also: "for a while" }]] };
  quiet.shots[0][2] = { text: "let your shoulders drop", subject: "label", also: "as you rest for a while" };
  const wordy = { text: "Here breathing is only a word, and so is warning, so this scene keeps its sounds.", shots: [["", "subject", { text: "Here breathing is only a word", subject: "book", also: "this scene keeps its sounds" }]] };
  const f = build("short", { lines: [...part("subject", "warning", "advice"), quiet, wordy, ...FILL] }), p = plan(f);
  if (!p.plan) result(false, "hits", p.problems.join("; ")); else {
    const { info, problems } = await dryRun(p.plan), hits = makeHits(p.plan, info), zones = careZones(p.plan.scenes), w = p.plan.scenes[4], peak = hits.find(h => h.kind === "peak");
    result(!problems.length && !checkHits(p.plan, hits).length && hits.length > 4, "hits: the real list passes", JSON.stringify([problems[0]?.msg, checkHits(p.plan, hits)]));
    result(zones.length === 1 && hits.some(h => h.t > w.start && h.t < w.end), "hits: a scene with care none keeps its hits, whatever its words say", JSON.stringify(zones));
    const off = { ...p.plan, scenes: p.plan.scenes.map(s => ({ ...s, care: "none" })) }, says = (hs, re) => checkHits(p.plan, hs).some(m => re.test(m));
    result(says(makeHits(off, info), /inside a care scene/), "hits: a hit in a care scene, including one that never says 'breathing'"); result(says(hits.filter(h => h !== peak), /0 peaks/), "hits: a list without its peak");
    result(says([...hits, { ...peak, t: peak.t + 1 }].sort((a, b) => a.t - b.t), /2 peaks/), "hits: a list with two peaks"); result(says(hits.map(h => (h === peak ? { ...h, t: h.t + 0.2 } : h)).sort((a, b) => a.t - b.t), /planner's word/), "hits: a peak that isn't on the planner's word"); result(says([...hits].reverse(), /isn't valid or in order/), "hits: a list out of order");
  }
  const none = [{ start: 0, end: 60, care: "none" }], at = (kind, t) => peakPlace(kind, 3600, none, t), bar = BAR / 48000;
  result(!at("short", bar + 0.001) && /start/.test(at("short", bar - 0.001)) && !at("short", 60 - 2.3 * bar) && /end/.test(at("short", 60 - 1.5 * bar)) && !at("long", 60 - 3 * bar) && /end/.test(at("long", 60 - 2.99 * bar)), "hits: the peak's limits are exact, to the bar, for both kinds");
}

/* ---------- pixels: made-up frames with one fault each */
if (!only || "pixel".includes(only)) {
  const W = 1080, H = 1920, g = makeGrid(W, H), bg = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; bg[p] = 10 + (y >> 6); bg[p + 1] = 40 + (x >> 5); bg[p + 2] = 70 + (y >> 5); bg[p + 3] = 255; }
  const square = (b, x, y, s, c) => { for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) { const p = ((y + j) * W + x + i) * 4; b[p] = c[0]; b[p + 1] = c[1]; b[p + 2] = c[2]; } };
  const pops = change => { const s = new PopScan(g); for (let i = 0; i < 14; i++) { const b = Buffer.from(bg); square(b, 200 + 4 * i, 700, 200, [240, 240, 240]); change(i, b); s.push(i + 300, b); } return s.problems.length; };
  result(pops(() => {}) === 0, "pixel-pop: steady movement passes");
  result(pops((i, b) => i >= 7 && square(b, 600, 1200, 60, [255, 216, 61])) > 0, "pixel-pop: a 60 px square that appears"); result(pops((i, b) => i === 7 && square(b, 600, 1200, 60, [255, 216, 61])) > 0, "pixel-pop: a 60 px square that flashes");
  result(pops((i, b) => i >= 7 && square(b, 640, 1230, 26, [255, 255, 255])) > 0, "pixel-pop: a 26 px dot that appears"); result(pops((i, b) => i >= 11 && square(b, 600, 1200, 60, [255, 216, 61])) > 0, "pixel-pop: a jump 3 frames before the end of a batch");
  result(pops((i, b) => { for (let q = 0; q < 60; q++) 40 + 46 * i < 1070 && square(b, 40 + 46 * i, 900 + 4 * q, 4, [200, 255, 230]); }) === 0, "pixel-pop: a thin line sweeping past at 46 px a frame passes");
  result(pops((i, b) => { for (let q = 0; q < 60; q++) 40 + 46 * i < 1070 && square(b, 40 + 46 * i, 900 + 4 * q, 4, [200, 255, 230]); if (i === 7) square(b, 600, 1500 + 80, 60, [255, 216, 61]); }) > 0, "pixel-pop: a flash is still caught while a line sweeps past elsewhere");
  result(pops((i, b) => { for (let q = 0; q < 8; q++) i === 7 && square(b, 560, 1000 + 30 * q, 24, [255, 255, 255]); }) > 0, "pixel-pop: a tall thin shape that flashes"); caught.add("pixel-pop");
  const still = () => { const t = new Uint16Array(g.n); for (let i = 0; i < g.n; i++) t[i] = 64 * (20 + (i % 37) * 2); return t; }, lively = n => Array.from({ length: n }, (_, f) => { const t = still(), on = Math.floor(f / 90) % 2; for (let i = 0; i < 60; i++) t[i] += 64 * (on ? 20 : 0); for (let i = 100; i < 140; i++) t[i] += Math.round(60 * Math.sin(f / 12 + i)); return t; });
  const whole = (t, loop = false) => wholeVideo(t, g, { loop }).problems.map(p => p.id);
  result(!whole(lively(720)).length, "pixels: a lively video passes", whole(lively(720)).join()); const test = (id, name, t, loop) => { caught.add(id); result(whole(t, loop).includes(id), `${id}: ${name}`); };
  let t = lively(720); for (let i = 200; i < 260; i++) t[i] = t[200]; test("pixel-frozen", "a frozen second", t);
  t = lively(720).map((x, f) => { const s = still(); for (let i = 100; i < 140; i++) s[i] += Math.round(60 * Math.sin(f / 12 + i)); return s; }); test("pixel-dull", "only small drifting", t);
  t = lively(720); t[300] = new Uint16Array(g.n); test("pixel-blank", "one empty frame", t);
  t = lively(720); t[719] = t[719].map((v, i) => v + (i % 5 ? 0 : 64 * 20)); test("pixel-loop", "a last frame that doesn't match", t, true);
}

if (!only || "pixel-contrast".includes(only)) {              // the real page reads what is behind its unboxed words
  caught.add("pixel-contrast"); const kit = await openKit({ onFrame: async () => {} }), p = plan(build("short", { lines: part("subject", "food") })).plan, page = await kit.page(); await page.evaluate(q => K.open(q), p);
  const look = () => page.evaluate(u => K.send(150, u, true), `${kit.frameUrl}?b=0`).then(s => worstContrast(s, contrast)), good = await look(); await page.evaluate(() => { K.hooks.after = () => K.text("Not to scale", 540, 1392, 44, "#1d5a66"); }); const worse = await look(); await kit.close();
  result(good.ratio >= good.need && good.ratio < 99, "pixel-contrast: real titles pass", JSON.stringify(good)); result(worse.ratio < worse.need, "pixel-contrast: dark unboxed words on the dark backdrop", JSON.stringify(worse));
}

/* ---------- files: wrong frame rate, count, colour and metadata */
if (!only || "file".includes(only)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-faults-")), want = { W: 1080, H: 1920, N: 30 };
  const make = async (name, o = {}) => { const f = path.join(dir, name + ".mp4"), raw = path.join(dir, "raw.mp4"), tags = o.range === "pc" ? "range=pc" : "range=tv"; execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=0x0a2c40:s=1080x1920:r=${o.fps || 60}`, "-frames:v", String(o.n || 30), "-vf", `format=yuv420p,setparams=${tags}:color_primaries=bt709:color_trc=bt709:colorspace=bt709`, "-c:v", "libx264", "-preset", "ultrafast", "-threads", "2", "-video_track_timescale", "15360", "-color_range", o.range || "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", raw]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", raw, "-c", "copy", "-map_metadata", "-1", "-video_track_timescale", "15360", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-empty_hdlr_name", "1", ...(o.sei ? [] : ["-bsf:v", "filter_units=remove_types=6"]), ...(o.meta ? ["-metadata", "title=private"] : []), f]); return checkVideo(f, want); };
  result(!(await make("clean")).length, "file: a clean file passes", (await make("clean")).join("; ")); for (const [name, o, re] of [["30 fps", { fps: 30 }, /60 fps/], ["a missing frame", { n: 29 }, /29 frames/], ["full-range colour", { range: "pc" }, /limited range/], ["a title tag", { meta: true }, /metadata/], ["encoder settings inside", { sei: true }, /encoder/]]) { const got = await make(name.replace(/\W/g, "_"), o); result(got.some(x => re.test(x)), `file: ${name}`, got.join("; ")); }
  /* a 15-minute video in 77-frame batches. Each batch lasts 1283.33 ms, so any rounding adds up over 702 joins */
  const size = 64, encoder = startEncoder(path.join(dir, "seg.mp4"), size, size); for (let i = 0; i < 77; i++) await encoder.write(Buffer.alloc(size * size * 4, 40 + i)); await encoder.end();
  const list = joinList(Array(702).fill({ file: "seg.mp4", frames: 77 })), listFile = path.join(dir, "list.txt"), joined = path.join(dir, "joined.mp4");
  const joins = async text => { fs.writeFileSync(listFile, text); await join(listFile, joined); return checkVideo(joined, { W: size, H: size, N: 702 * 77 }); };
  const right = await joins(list), rounded = await joins(list.replace(/^duration.*\n/gm, ""));
  result(!right.length, "file: 702 joined batches keep exact frame times", right.join("; ")); result(rounded.some(x => /even/.test(x)), "file: joined without each batch's exact length", rounded.join("; "));
  fs.rmSync(dir, { recursive: true, force: true });
}
if (!only) { const missing = [...Object.keys(CHECKS), ...Object.keys(PIXEL_CHECKS)].filter(id => !caught.has(id)); result(!missing.length, "every check has a planted fault", missing.join(", ")); }
console.log(failed ? `\n${failed} of ${count} FAILED` : `\nall ${count} passed`); process.exit(failed ? 1 : 0);
