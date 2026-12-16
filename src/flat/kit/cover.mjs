// node src/flat/kit/cover.mjs script.json timing.json shots.json --spec cover.json --out cover.jpg --report cover-report.json
// Draws a cover from one shot's own place: its main subject large, at most 4 words from the script, and the logo.
// Covers are 1080x1920 (9:16, which also works cropped to 3:4) or 1280x720 (16:9). Exits 0 only when there are no problems.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
import { openKit } from "./lib/browser.mjs";
import { contrast, wrongPlace } from "./lib/checks.mjs";
import { dryRun } from "./lib/dry.mjs";
import { brief, sha256 } from "./lib/media.mjs";
import { CAT, buildPlan } from "./lib/plan.mjs";
import { display, findAll, losesCondition, losesHedge, losesNot, squash, tokens } from "./lib/text.mjs";
import { readJson } from "./validate.mjs";

const PHONE = 168, LEAST = 16;                             // at 168 px wide, capitals must be at least 16 px tall on a Short's cover, and 11 px on a 16:9 one
const same = s => squash(s).toLowerCase().replace(/[^a-z0-9%]/g, "");

/** Checks the spec. Returns {problems, shot, text}. onscreen is the video's list of on-screen words. */
export function checkSpec(spec, script, plan, onscreen) {
  const problems = [], bad = m => problems.push(m);
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return { problems: ["the spec isn't a JSON object"] };
  for (const k of Object.keys(spec)) if (!["format", "words", "shot"].includes(k)) bad(`spec: unknown field "${k.replace(/[^\w-]/g, "").slice(0, 20)}"`);
  if (spec.format !== plan.format) bad("spec: the format isn't the video's format");
  const i = plan.shots.findIndex(s => s.id === spec.shot), shot = plan.shots[i]; if (!shot) bad("spec: there's no such shot");
  if (typeof spec.words !== "string" || !spec.words.trim() || spec.words.length > 60 || /[\r\n\t]/.test(spec.words)) { bad("spec: words must be 1 to 60 characters"); return { problems }; }
  const text = display(spec.words.trim()), n = text.split(/\s+/).length; if (n > 4 || tokens(spec.words).length > 4) bad("words: more than 4");
  const hit = script.scenes.flatMap(s => { const raw = s.text.split(/\s+/); return findAll(raw, spec.words).map(h => ({ raw, h, s })); });
  if (!hit.length) bad("words: they aren't in the script, in this order");
  else {                                                   // one place in the script must pass every rule
    const why = ({ raw, h, s }) => (losesNot(raw, h) ? "they leave out a \"not\" beside them, which changes the meaning" : losesCondition(raw, h) ? "they leave out their sentence's condition, such as its \"if\", \"when\" or \"before\" part" : /^\d/.test(text) && losesHedge(raw, h) ? "they leave out a word in front of the number, such as \"about\"" : s.limits?.length || s.care !== "none" ? "their scene has limits or needs care, and a cover can't carry those" : null);
    if (hit.every(why)) bad(`words: ${why(hit[0])}`);
  }
  if (onscreen.some(x => x.kind !== "limit" && same(x.text) === same(text)) || script.scenes.some(s => same(s.text) === same(text))) bad("words: they repeat a whole line that's on screen");
  /* a cover can't carry limits, and never shows care scenes or a medicine. Any other action shows only its place: no result, comparison or process */
  if (shot) {
    if (i === 0) bad("shot: the cover can't be the first shot, because it must never repeat frame 0. Choose the moment the title is about");
    if (shot.care !== "none") bad("shot: warnings, advice, urgent and breathing shots can't be a cover"); if (shot.form) bad("shot: a medicine can't be a cover, because it could look like an advert");
  }
  return { problems, shot, text };
}
/** Checks what was drawn: size, place, 3:4 crop, phone size and contrast. */
export function checkCover(got, records, plan, shot, text) {
  const bad = [], { W, H } = plan, wide = W > H, b = got.box, crop = wide ? { t: 0, b: H } : { t: (H - W * 4 / 3) / 2, b: (H + W * 4 / 3) / 2 }, pad = wide ? 70 : 50;
  if (!got.fits) bad.push("words: they don't fit at a size that can be read");
  if (got.size * 0.72 * PHONE / W < (wide ? 11 : LEAST)) bad.push(`words: their capitals are only ${(got.size * 0.72 * PHONE / W).toFixed(0)} px tall at ${PHONE} px wide`);
  if (b.x < pad || b.x + b.w > W - pad || b.y < crop.t + 30 || b.y + b.h > crop.b - 30) bad.push("words: they're too close to an edge, or outside the 3:4 crop");
  if (!got.back || contrast("#f2f1f0", got.back) < 4.5 || contrast("#ffd83d", got.back) < 3) bad.push("words: they don't stand out from what's behind them");
  { const why = wrongPlace(records.filter(r => r.k === "obj"), records.filter(r => r.k === "world"), plan.organs); if (why) bad.push(`picture: ${why}`); }
  const logo = records.find(r => r.k === "logo"); if (!logo || logo.y < crop.t + 16 || logo.y + logo.h > crop.b - 16) bad.push("the logo is missing, or outside the 3:4 crop");
  if (logo && b.x < logo.x + logo.w && logo.x < b.x + b.w && b.y < logo.y + logo.h + 10 && logo.y < b.y + b.h) bad.push("the words and the logo overlap");
  const world = records.find(r => r.k === "world"); if (!world || world.name !== shot.world || world.share < 0.999) bad.push("the cover isn't this shot's own full-screen place");
  const objects = records.filter(r => r.k === "obj"); for (const o of objs(objects)) { if (!Object.hasOwn(CAT.subjects, o.kind) || o.medicine) bad.push("a picture that isn't allowed"); if (o.hull.some(([x, y, r]) => x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h)) bad.push("the main subject is behind the words"); if (o.hull.some(([x, y, r]) => y - r < crop.t - 4 || y + r > crop.b + 4)) bad.push("the main subject is outside the 3:4 crop"); }
  const words = records.filter(r => r.k === "text"); if (words.some(r => !same(text).includes(same(r.s)))) bad.push("words: the cover has other words on it"); if (records.some(r => r.k === "mol" && r.glow)) bad.push("a molecule glows");
  const span = Math.max(0, ...objects.map(o => Math.max(...o.hull.map(c => c[1] + c[2])) - Math.min(...o.hull.map(c => c[1] - c[2])))), focus = records.find(r => r.k === "focus"), size = Math.max(span, objects.length ? 0 : focus?.h || 0) / Math.min(W, H);
  if (size < 0.42) bad.push(`the main subject is only ${Math.round(100 * size)}% of the short side`);
  return [...new Set(bad)];
}
const objs = list => list.filter(o => o.a > 0.02);

/** At most this many fallback covers are drawn before the fallback gives up. */
export const FALLBACK_DRAWS = 12;
/**
 * The fixed-code covers to try, in order, when the spec it was given is refused (--fallback): words of the script itself,
 * 2 to 4 in a row, the hook text's first, then each plain scene's from its start; and shots that may be a cover, those
 * with a subject first, at most 2 word choices each, and pairs whose words name the shot's subject or world before
 * the rest. Words never end on a small linking word. Only pairs that pass checkSpec are returned, so every one keeps every word rule. 2026-12-16: two
 * finished, voiced Shorts stopped at the cover over a made-up teaser and the first shot.
 */
export function fallbackSpecs(script, plan, onscreen, format) {
  const words = [], add = w => { const t = w.trim(); if (t && !words.includes(t)) words.push(t); };
  // never words that stop on a small linking word ("Fullness isn't only about"): the cover must read as a whole phrase
  const loose = /^(a|an|the|of|to|and|or|but|so|your|my|our|their|its|is|isn't|are|aren't|was|that|this|these|those|with|for|in|on|at|by|from|how|when|if|about|only|can|may|it|you|they|we)$/i;
  const starts = s => { const raw = String(s).split(/\s+/).filter(Boolean); for (const n of [4, 3, 2]) if (raw.length >= n) { const w = raw.slice(0, n).join(" ").replace(/[.,;:!?]+$/, ""); if (!loose.test(w.split(" ").at(-1).replace(/[^\w']/g, ""))) add(w); } };
  if (typeof script.hook_text === "string") { const h = script.hook_text.trim(); if (h.split(/\s+/).length <= 4) add(h.replace(/[.,;:!?]+$/, "")); starts(h); }
  for (const sc of script.scenes) if (sc.care === "none" && !sc.limits?.length) for (const sentence of sc.text.split(/(?<=[.!?])\s+/)) starts(sentence);
  const shots = plan.shots.filter((x, i) => i > 0 && x.care === "none" && !x.form), withSubject = [...shots.filter(x => x.props?.subject), ...shots.filter(x => !x.props?.subject)];
  const out = [];
  // at most 2 word choices a shot: a shot whose subject is too small fails whatever the words, so the tries move on. A
  // shot whose own subject or world the words name comes first, so the picture shows what the words say
  for (const shot of withSubject) for (const w of words) {
    const spec = { format, words: w, shot: shot.id };
    if (out.filter(x => x.shot === shot.id).length < 2 && !checkSpec(spec, script, plan, onscreen).problems.length) out.push(spec);
  }
  const names = sp => { const sh = plan.shots.find(x => x.id === sp.shot), t = tokens(sp.words); return [sh.props?.subject, ...String(sh.world).split("-")].some(n => typeof n === "string" && n.length > 2 && t.includes(n.toLowerCase())); };
  out.sort((a, b) => Number(names(b)) - Number(names(a)) || (names(a) ? a.words.split(" ").length - b.words.split(" ").length : 0));   // a named subject in the fewest words reads best
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), files = [], opt = {}; for (let i = 0; i < args.length; i++) if (args[i].startsWith("--")) opt[args[i].slice(2)] = args[++i]; else files.push(args[i]);
  if (files.length !== 3 || !["out,report,spec", "fallback,out,report,spec"].includes(Object.keys(opt).sort().join()) || (opt.fallback !== undefined && opt.fallback !== "yes") || Object.values(opt).some(v => !v)) { console.error("use: cover.mjs script.json timing.json shots.json --spec cover.json --out cover.jpg --report cover-report.json [--fallback yes]"); process.exit(2); }
  const report = { ok: false, problems: [] }, part = opt.out + ".part"; let kit = null;
  const done = async code => { await kit?.close().catch(() => {}); fs.rmSync(part, { force: true }); if (code) fs.rmSync(opt.out, { force: true }); fs.mkdirSync(path.dirname(path.resolve(opt.report)), { recursive: true }); fs.writeFileSync(opt.report, JSON.stringify(report, null, 1)); for (const p of report.problems) console.error("PROBLEM " + p); process.exit(code); };
  try {
    fs.rmSync(opt.out, { force: true }); const [script, timing, shots] = files.map(readJson), spec = readJson(opt.spec), { problems, plan } = buildPlan(script, timing, shots);
    if (!plan) { report.problems = problems; await done(1); }
    const { onscreen } = await dryRun(plan), wide = plan.W > plan.H;
    const draw = async (sp) => {
      const { problems: wrong, shot, text } = checkSpec(sp, script, plan, onscreen); if (wrong.length) return { problems: wrong };
      if (!kit) kit = await openKit(); const page = await kit.page();
      const r = await page.evaluate(async ([p, id, words, w, h]) => {
        const load = K.load; await load(); const c = K.canvas(p); K.rec = []; const got = K.cover(p, id, words), records = K.rec; K.rec = null;
        let out = c; if (w !== p.W) { out = document.createElement("canvas"); out.width = w; out.height = h; const g = out.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, w, h); }
        return { got, records, jpg: out.toDataURL("image/jpeg", 0.93).split(",")[1] };
      }, [plan, shot.id, text, wide ? 1280 : 1080, wide ? 720 : 1920]);
      await page.close().catch(() => {});
      if (kit.errors.length) throw new Error("page error: " + kit.errors[0]);
      return { problems: checkCover(r.got, r.records, plan, shot, text), jpg: r.jpg };
    };
    let got = await draw(spec);
    // the spec it was given is refused: with --fallback, a cover of the script's own words on another shot, still held to
    // every rule above. Its problems stay in the report, so the writer's lesson isn't lost
    if (got.problems.length && opt.fallback === "yes") {
      const given = got.problems; let draws = 0;
      for (const sp of fallbackSpecs(script, plan, onscreen, plan.format)) {
        if (draws++ >= FALLBACK_DRAWS) break;
        const next = await draw(sp); if (!next.problems.length) { got = next; report.fallback = { given_problems: given, used: sp, drawn: draws }; break; }
      }
      if (!report.fallback) got = { problems: [...given, `fallback: no cover of the script's own words passed in ${Math.min(draws, FALLBACK_DRAWS)} tries`] };
      else console.error("FALLBACK the cover it was given was refused, so a cover of the script's own words was used: " + given.join("; "));
    }
    report.problems = got.problems; if (report.problems.length) await done(1);
    fs.mkdirSync(path.dirname(path.resolve(opt.out)), { recursive: true }); fs.writeFileSync(part, Buffer.from(got.jpg, "base64")); fs.renameSync(part, opt.out);
    report.ok = true; report.sha256 = await sha256(opt.out); console.log("ok: the cover is ready"); await done(0);
  } catch (e) { report.problems.push(brief(e)); await done(1); }
}
