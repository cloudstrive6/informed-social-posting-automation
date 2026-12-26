// Measures each place and picture as the render's two colour checks see them (lib/film.mjs), with the kit's own drawing:
//   film-palette (paletteOf, paletteProblems): a place whose family is more than two steps from the video's main family
//   film-colours (measure): a video needs a colour group beside the ink-teal and blue
//
//   node src/flat/kit/tests/palette-places.mjs --save      everything the builder's lists need, into palette-places.json
//   node src/flat/kit/tests/palette-places.mjs [short|long] [--pictures | --places a,b] [--backdrops a,b] [--variants 0,1]
//        [--turns 2] [--json <file>] [--keep <dir> --names a,b]   (3 settled frames of each named place, raw RGBA)
//
// For each palette variant (a video's id picks one), each backdrop and each turn of the camera moves, one test video
// visits every place in turn for about 3 s, one move each, with no subject unless the place needs one (--pictures: every
// place with each subject it holds). Only the looks taken while a place is settled are read, as the render does.
//   refused: the palette check refuses the place in at least one of these videos (of the places alone, or of every picture).
//   hues:    each picture's vivid patches and their hue families, per settled look, as film-colours counts them, the mean
//            of a variant's videos (a video's id picks its variant, which decides a picture's colours).
//   accents: the pictures with ACCENT_LEAST patches a look outside the ink-teal and blue in two variants or more, which
//            the writer is told of when the kit's check finds a Short all one colour.
// Draws frames only (no encoding), one page at a time. scripts/flat-build-selftest.ts keeps the builder's lists
// (OFF_PALETTE_PLACES and ACCENT_PICTURES in src/flat/build.ts) equal to palette-places.json, and measures again when the kit's files have
// changed since (fingerprint).
import crypto from "node:crypto"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { openKit } from "../lib/browser.mjs";
import { areas, EVERY, hueCounts, look, paletteOf, paletteProblems } from "../lib/film.mjs";
import { makeGrid, shrink } from "../lib/pixels.mjs";
import { CAT, FIRST_MOVES, buildPlan } from "../lib/plan.mjs";
import { fakeTiming } from "./timing.mjs";

export const VARIANTS = 3;   // K.VARIANTS in page/paint.js
/** the places a Short's pictures may use, plus the safety parts' own places. A long video may also use the shelf */
export const PLACES = { short: [...new Set([...CAT.parts.look.props.world.values, "consult", "space", "help"])], long: [...new Set([...CAT.parts.look.props.world.values, "consult", "space", "help", "shelf"])] };
/** the places and, for the places that hold subjects and need one, each subject they hold ("kitchen/meal"), in an order
 * where no place comes twice in a row */
export function pictures(kind = "short") {
  const by = new Map(PLACES[kind].map(w => [w, [w]]));
  for (const w of PLACES[kind]) if (CAT.worldGuide[w]?.must) by.set(w, Object.keys(CAT.subjects).filter(k => CAT.worldGuide[w].holds?.includes(CAT.subjects[k].group)).map(k => `${w}/${k}`));
  const out = [], left = [...by.values()].map(l => [...l]);
  while (left.some(l => l.length)) { left.sort((a, b) => b.length - a.length); const l = left.find(x => x.length && x[0].split("/")[0] !== out.at(-1)?.split("/")[0]); if (!l) break; out.push(l.shift()); }
  return out;
}
/** wide and close moves in turn, one per place, turned by three places in each run, so every place is seen with several framings */
export const MOVES = ["truck", "orbit", "pedestal", "rack-focus", "dolly-out", "dolly-in", "crane", "fast-push"];
/** what the builder's lists rest on: a change to any of these files can change what the two checks see */
export const KIT_FILES = ["assets/Montserrat.ttf", "catalogue.json", "lib/browser.mjs", "lib/film.mjs", "lib/pixels.mjs", "lib/plan.mjs", "lib/text.mjs", "tests/palette-places.mjs", "tests/timing.mjs", ...fs.readdirSync(new URL("../page/", import.meta.url)).map(f => `page/${f}`)].sort();
/** one sha-256 of those files, with line ends made equal in the text files (the font is read as it is) */
export function fingerprint() {
  const h = crypto.createHash("sha256");
  for (const f of KIT_FILES) { const u = new URL(`../${f}`, import.meta.url); h.update(`${f}\n`).update(f.endsWith(".ttf") ? fs.readFileSync(u) : fs.readFileSync(u, "utf8").replace(/\r\n/g, "\n")); }
  return h.digest("hex").slice(0, 16);
}
/** the saved measure (palette-places.json): the places refused in any test video, of the places alone or of every
 * picture, and each picture's colours in each variant (hues), from which the builder estimates a plan's colour groups */
export const SAVED = new URL("./palette-places.json", import.meta.url);
export async function measureAll({ turns = 2, log = () => {} } = {}) {
  const places = await measurePlaces({ kind: "short", turns, log }), pics = await measurePlaces({ kind: "short", places: pictures("short"), turns: 1, log });
  const long = await measurePlaces({ kind: "long", turns: 1, log });
  return { fingerprint: fingerprint(), measured: new Date().toISOString().slice(0, 10), turns,
    short: { refused: [...new Set([...places.refused, ...pics.refused])].sort(), accentLeast: ACCENT_LEAST, accents: accentsOf(pics.hues, [...new Set([...places.refused, ...pics.refused])]), hues: pics.hues },
    long: { refused: long.refused, note: "reported only: the long video's builder doesn't read this" },
    families: summary([...places.runs, ...pics.runs]) };
}
/** a picture named to the writer as an accent: this many patches a settled look outside hue families 4 to 8 (the ink-teal
 * and blue, and their neighbours) in at least two of the three variants */
export const ACCENT_LEAST = 40;
export function accentsOf(hues, refused = []) {
  const outside = h => h.slice(1).reduce((a, c, f) => a + (f >= 4 && f <= 8 ? 0 : c), 0), names = [...new Set(Object.values(hues).flatMap(o => Object.keys(o)))];
  return names.filter(n => !refused.includes(n.split("/")[0]) && Object.values(hues).filter(o => o[n] && outside(o[n]) >= ACCENT_LEAST).length >= 2).sort();
}
/** each place's families over all runs (looks of each family) and how many runs refused it */
function summary(runs) {
  const out = {};
  for (const r of runs) for (const [n, l] of Object.entries(r.each)) { const o = (out[n] ??= { looks: {}, refused: 0, runs: 0 }); o.runs++; if (r.refused.includes(n)) o.refused++; for (const f of l) o.looks[f] = (o.looks[f] ?? 0) + 1; }
  return out;
}
const say = w => (CAT.worldGuide[w]?.needs?.[0]) || "place";

/** a scene and its shot that shows this place with no subject (or the catalogue's urgent example for "help") */
function sceneFor(name, i, turn) {
  // a safety part, as "warning:bedroom" or "advice:space/talk": the catalogue's own example in that world
  const safe = /^(warning|advice):([^/]+)(?:\/(.+))?$/.exec(name);
  if (safe) { const ex = CAT.parts[safe[1]].example; return { scene: { id: `p${i}`, text: ex.scene, care: ex.care }, shot: { id: `p${i}`, scene: `p${i}`, at: 0, part: safe[1], props: { ...ex.props, world: safe[2], ...(safe[3] ? { subject: safe[3] } : { subject: undefined }) } } }; }   // the kit picks its camera move
  const [w, given] = name.split("/");
  if (w === "help") { const ex = CAT.parts["urgent-help"].example; return { scene: { id: `p${i}`, text: ex.scene, care: ex.care }, shot: { id: `p${i}`, scene: `p${i}`, at: 0, part: "urgent-help", props: { ...ex.props, world: "help", camera: "pedestal" } } }; }
  if (w === "shelf") { const ex = CAT.parts.medicine.example; return { scene: { id: `p${i}`, text: ex.scene, care: "none" }, shot: { id: `p${i}`, scene: `p${i}`, at: 0, part: "medicine", props: { ...ex.props } } }; }
  const subject = given ?? (CAT.worldGuide[w]?.must ? Object.keys(CAT.subjects).find(k => CAT.worldGuide[w].holds?.includes(CAT.subjects[k].group)) : undefined), word = subject ? (CAT.subjects[subject].needs?.[0] ?? subject) : undefined;
  let camera = MOVES[(i + turn) % MOVES.length]; if (i === 0 && !FIRST_MOVES.includes(camera)) camera = "dolly-in"; if (subject === "lungs") camera = "tilt-reveal";   // the lungs take a steady move
  return { scene: { id: `p${i}`, text: `Here the ${say(w)}${word ? ` and the ${word}` : ""} are shown slowly, in calm and plain detail.`, care: "none" }, shot: { id: `p${i}`, scene: `p${i}`, at: 0, part: i % 2 ? "look" : "open", props: { world: w, ...(subject ? { subject } : {}), camera } } };
}
/** One test video: every place in turn */
export async function measureOnce(kit, places, { kind = "short", backdrop = "mixed-cells", variant = 0, turn = 0, keep = null } = {}) {
  const made = places.map((w, i) => sceneFor(w, i, turn)), script = { id: `palette-${kind}`, kind, scenes: made.map(m => m.scene) }, timing = fakeTiming(script, 1);
  const { plan, problems } = buildPlan(script, timing, { format: kind === "short" ? "9:16" : "16:9", backdrop, peak: { scene: "p2", at: Math.max(0, made[2].scene.text.split(" ").indexOf("shown")) }, shots: made.map(m => m.shot) });
  if (!plan) throw new Error(`the test video's plan: ${problems.slice(0, 3).join("; ")}`);
  plan.seed = plan.seed - (plan.seed % VARIANTS) + variant;   // the variant follows the seed (page/film.js)
  const g = makeGrid(plan.W, plan.H), looks = [], got = new Map();
  kit.onLook = (i, body) => got.set(i, look(shrink(body, g), g));
  const page = await kit.page(), info = await page.evaluate(q => K.open(q), plan);
  try {
    const placeAt = f => { const t = f / 60; if (info.joins.some(j => t >= j.t0 - 0.05 && t <= j.t1 + 0.05)) return null; return info.visits.filter(v => v.t0 <= t + 1e-6).at(-1)?.name ?? null; };
    const at = new Map(); for (let k = 0; k * EVERY < plan.N; k++) { const n = placeAt(k * EVERY); if (n) { if (!at.has(n)) at.set(n, []); at.get(n).push(k * EVERY); } }
    const saved = new Set(keep ? [...at].filter(([n]) => keep.names.includes(n)).flatMap(([, l]) => [l[Math.floor(l.length * 0.2)], l[Math.floor(l.length * 0.5)], l[Math.floor(l.length * 0.8)]]) : []);
    for (let k = 0; k * EVERY < plan.N; k++) {
      const i = k * EVERY, name = placeAt(i); if (!name) { looks.push(null); continue; }
      if (saved.has(i)) { const dir = path.join(keep.dir, name); fs.mkdirSync(dir, { recursive: true }); kit.keep = path.join(dir, `${kind}-${backdrop}-variant${variant}-turn${turn}-${(i / 60).toFixed(2)}s-${plan.W}x${plan.H}.rgba`); }
      await page.evaluate(([i, u]) => K.send(i, u, false), [i, `${kit.frameUrl}?b=0`]);
      looks.push(got.get(i)); got.delete(i);
    }
    // paletteOf reads only the looks where placeAt names a place, so the empty ones are never read
    const p = paletteOf(looks.map(a => a ?? new Uint8Array(g.n * 4)), g, placeAt), refused = paletteProblems(p).map(q => /'([^']+)'/.exec(q.msg)[1]);
    // a place's own looks, by the picture it shows ("kitchen/meal" when a subject is named in the list)
    const pictureAt = f => { const n = placeAt(f); if (!n) return null; const v = info.visits.filter(x => x.t0 <= f / 60 + 1e-6).at(-1); return places[v.shots[0]] ?? n; };
    const own = {}; looks.forEach((a, k) => { const n = a && pictureAt(k * EVERY); if (n) (own[n] ??= []).push(a); });
    // each settled look's own family, for the record: a short visit's family is the mode of only a few of them
    const each = Object.fromEntries(Object.entries(own).map(([n, l]) => [n, l.map(a => paletteOf([a], g, () => "x").places.x)]));
    // each picture's colours as film-colours counts them: vivid patches, and how many of them in each of the 12 hue
    // families, for one settled look on average
    const use = areas(g), hues = Object.fromEntries(Object.entries(own).map(([n, l]) => { const h = hueCounts(l, use); return [n, [h.vivid / l.length, ...h.count.map(c => c / l.length)]]; }));
    return { kind, backdrop, variant, turn, main: p.main, places: p.places, refused, each, hues };
  } finally { await page.context().close(); }
}
/** every variant, backdrop and turn: {runs, refused, hues: {variant: {picture: [vivid, family 0, ..., family 11]}}}, the
 * hues the mean of the variant's runs, per settled look, to one decimal */
export async function measurePlaces({ kind = "short", places = PLACES[kind], backdrops = Object.keys(CAT.backdrops), variants = [...Array(VARIANTS).keys()], turns = 2, keep = null, log = () => {} } = {}) {
  const kit = await openKit({ onFrame: async (q, body) => { kit.onLook?.(Number(q.get("i")), body); if (kit.keep) { fs.writeFileSync(kit.keep, body); kit.keep = null; } } }), runs = [];
  try {
    const format = kind === "short" ? "9:16" : "16:9";   /* a backdrop kept to one format is measured only there */
    for (const variant of variants) for (const backdrop of backdrops.filter(k => (CAT.backdrops[k].formats ?? [format]).includes(format))) for (let t = 0; t < turns; t++) { const r = await measureOnce(kit, places, { kind, backdrop, variant, turn: t * 3, keep }); runs.push(r); log(r); }
  } finally { await kit.close(); }
  const hues = Object.fromEntries(variants.map(v => { const of = runs.filter(r => r.variant === v); return [v, Object.fromEntries(places.filter(n => of.some(r => r.hues[n])).map(n => { const l = of.filter(r => r.hues[n]).map(r => r.hues[n]); return [n, l[0].map((_, i) => +(l.reduce((a, x) => a + x[i], 0) / l.length).toFixed(1))]; }))]; }));
  if (!runs.length) throw new Error(`nothing to measure: no ${kind} video may use ${backdrops.join(", ")}`);
  return { runs, refused: [...new Set(runs.flatMap(r => r.refused))].sort(), hues };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes("--save")) {
  // measure everything the builder's lists need and save it (about 40 minutes)
  const t0 = Date.now(), r = await measureAll({ log: x => console.log(`${x.kind} ${x.backdrop} variant ${x.variant} turn ${x.turn}: main ${x.main}; refused ${x.refused.join(", ") || "none"}`) });
  fs.writeFileSync(SAVED, `${JSON.stringify(r, null, 1)}\n`);
  console.log(`saved: refused ${r.short.refused.join(", ") || "none"}; long videos (reported only): ${r.long.refused.join(", ")} (${((Date.now() - t0) / 60000).toFixed(0)} min)`);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = n => { const i = a.indexOf(`--${n}`); return i >= 0 ? a[i + 1] : undefined; }, kind = a.find(x => x === "short" || x === "long") || "short";
  const t0 = Date.now(), r = await measurePlaces({ kind, places: a.includes("--pictures") ? pictures(kind) : opt("places")?.split(",") ?? PLACES[kind], backdrops: opt("backdrops")?.split(",") ?? Object.keys(CAT.backdrops), turns: Number(opt("turns") ?? 2), ...(opt("variants") ? { variants: opt("variants").split(",").map(Number) } : {}),
    keep: opt("keep") ? { dir: opt("keep"), names: (opt("names") ?? "").split(",") } : null,
    log: x => console.log(`${x.kind} ${x.backdrop} variant ${x.variant} turn ${x.turn}: main ${x.main}; refused ${x.refused.join(", ") || "none"}; ${Object.entries(x.places).map(([k, v]) => `${k} ${v}`).join(", ")}`) });
  if (opt("json")) fs.writeFileSync(opt("json"), JSON.stringify(r, null, 1));
  console.log(`refused in any run: ${r.refused.join(", ") || "none"} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
}
