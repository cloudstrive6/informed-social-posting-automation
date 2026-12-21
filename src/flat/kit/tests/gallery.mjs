// Test scripts and shot lists that use every part, world and subject. The parts' lines are the catalogue's own examples, so those are tested too.
// Every line is made up for testing and isn't health advice.
//   node tests/gallery.mjs short|long|worlds <folder>      writes script.json, timing.json and shots.json
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { clearWord, peakPlace } from "../lib/music.mjs";
import { CAT } from "../lib/plan.mjs";
import { findAll } from "../lib/text.mjs";
import { fakeTiming } from "./timing.mjs";

const P = (text, part, props, more = {}) => ({ text, shots: [["", part, props]], ...more });
/** one line for each part, from the catalogue */
export const LINES = Object.entries(CAT.parts).map(([name, p]) => P(p.example.scene, name, p.example.props, { care: p.example.care, limits: p.example.limits, wide: !p.formats.includes("9:16") }));
export const lineFor = (...names) => names.map(n => LINES.find(l => l.shots[0][1] === n));

const look = (text, world, more = {}) => P(text, "look", { world, ...more });
/** short, ordinary lines. Short test clips use some of these, because the music needs about 21 s */
export const FILL = [
  look("A short walk is a good time to think about what you want to ask.", "space", { subject: "shoe", text: "a good time to think" }),
  P("This reading guide says to take each page slowly, and then to keep it somewhere safe.", "source", { world: "desk", object: "study", source: "This reading guide", text: "take each page slowly" }),
  look("Every part of you is made of living cells, in many shapes.", "drifting-cells"),
  look("A quiet evening is a good time to read your notes again.", "bedroom"),
  P("A short list of questions helps you remember what matters most to you on the day.", "ask", { world: "consult", object: "clipboard", question: "what matters most to you" }),
  look("It can take a few weeks before a new habit feels easy.", "calendar-pages"),
];
/** every world and every subject that the examples don't already show */
export const WORLD_LINES = [
  look("Fat is a living tissue that your body uses in many ways.", "fat", { text: "a living tissue" }), look("Your nerves reach almost every part of your body.", "nerves", { text: "almost every part" }),
  P("The pancreas sits behind your stomach.", "reveal", { world: "pancreas-cells", text: "behind your stomach" }), look("The liver is the largest organ inside your body.", "liver-tissue", { text: "the largest organ" }),
  look("Each kidney is about the size of your own fist.", "kidney"), P("Your lungs hold millions of tiny air sacs.", "reveal", { world: "air-sacs", text: "millions of tiny air sacs" }),
  look("A cell has many different receptors on its surface.", "cell-surface", { text: "many different receptors" }), look("Muscle is a busy, living tissue too.", "muscle-fibres"),
  look("The stomach wall has many deep, soft folds.", "inside-stomach", { text: "many deep, soft folds" }), look("The gut has many small folds along its wall.", "inside-gut"),
  P("Your blood flows past in every second of the day.", "travel", { world: "inside-vessel", text: "every second of the day" }), look("A new trial looks at many people over a long time.", "lab", { subject: "book" }),
  P("At first it was new, and then, after a while, it was normal.", "timeline", { world: "path", points: ["At first it was new", "it was normal"] }), P("In the stomach it comes first, and in the gut it comes next.", "timeline", { world: "inside-gut", points: ["In the stomach it comes first", "in the gut it comes next"] }),
  P("The artery comes first, and the small vessel comes after it.", "timeline", { world: "inside-vessel", points: ["The artery comes first", "the small vessel comes after it"] }),
  P("In this story the plane was climbing, and then it was levelling off.", "trend", { world: "path", traveller: "plane", stages: [{ text: "the plane was climbing", direction: "up" }, { text: "it was levelling off", direction: "flat" }] }),
];
const SHOWN = { anatomy: "organ-space", molecule: "organ-space", food: "kitchen", object: "desk" }, seenIn = JSON.stringify(Object.values(CAT.parts).map(p => p.example.props));
/** one line for each remaining subject: it says one of that subject's own words */
export const SUBJECT_LINES = Object.entries(CAT.subjects).filter(([k, s]) => SHOWN[s.group] && !seenIn.includes(`"${k}"`)).map(([k, s], i) => { const text = `Here is one plain line about the ${s.needs[0] || "picture"}, and nothing else.`; return i % 2 ? look(text, SHOWN[s.group], { subject: k }) : P(text, "open", { world: SHOWN[s.group], subject: k, title: "Here is one plain line" }); });

/** the first word, from the middle onwards and then from the start, that could be the peak */
function findPeak(script, timing, shots) {
  const scenes = timing.scenes.map((s, i) => ({ start: s.start, end: s.end, care: script.scenes[i].care })), N = Math.round(timing.duration * 60), starts = shots.map(x => ({ t: timing.scenes.find(s => s.id === x.scene).words[x.at].start, care: script.scenes.find(s => s.id === x.scene).care }));
  starts[0].t = 0; const found = timing.scenes.flatMap((s, i) => s.words.map((w, at) => ({ scene: s.id, at, w, t: +w.start.toFixed(3), care: scenes[i].care }))).filter(({ w, t, care }) => { const k = starts.filter(x => x.t <= t).length - 1; return care === "none" && starts[k].care === "none" && clearWord(w) && t >= starts[k].t + 0.4 && t <= (starts[k + 1]?.t ?? timing.duration) - 1.2 && !peakPlace(script.kind, N, scenes, t); });
  const best = found.find(x => x.t > timing.duration / 2) || found[0]; return best ? { scene: best.scene, at: best.at } : undefined;
}
/** no part or world may come up too often in a row, so a long gallery is put in a varied order. The first line stays first */
export function mixUp(lines) {
  const left = [...lines], out = [left.shift()], part = l => l.shots[0][1], world = l => l.shots[0][2].world;
  while (left.length) {                                     // the line whose part and world are the most common in those left
    const count = (f, v) => left.filter(l => f(l) === v).length, score = l => (part(l) === part(out.at(-1)) ? -100 : 0) + (world(l) === world(out.at(-1)) ? -60 : 0) + count(part, part(l)) + count(world, world(l));
    out.push(...left.splice(left.reduce((best, l, i) => (score(l) > score(left[best]) ? i : best), 0), 1));
  }
  return out;
}
/** lines: which lines to use. Returns {script, timing, shots} */
export function build(kind, { lines = LINES, id = "kit-gallery", backdrop = "mixed-cells", speed = 0.82, pad = true } = {}) {
  lines = JSON.parse(JSON.stringify(lines));                // fresh objects every time
  const use = lines.filter(l => kind === "long" || !l.wide); for (const l of FILL) if (pad && use.reduce((s, x) => s + x.text.length, 0) < 420) use.push(l);
  const script = { id, kind, scenes: use.map((l, i) => ({ id: `g${i + 1}`, text: l.text, care: l.care || "none", ...(l.limits ? { limits: l.limits } : {}) })) };
  const shots = use.flatMap((l, i) => l.shots.map(([from, part, props], n) => ({ id: `g${i + 1}${n ? "bcd"[n - 1] : ""}`, scene: `g${i + 1}`, at: from ? findAll(l.text.split(/\s+/), from)[0].start : 0, part, props })));
  const t0 = shots[0]?.props, hook = t0 && (t0.title ?? t0.text); if (typeof hook === "string" && hook.split(/\s+/).length <= 6) script.hook_text = hook;   // the first title is the script's hook text
  const timing = fakeTiming(script, speed); return { script, timing, shots: { format: kind === "short" ? "9:16" : "16:9", backdrop, peak: findPeak(script, timing, shots), shots } };
}
/** a Short at the new voice's pace (about 210 words a minute, 20 to 30 s): a hook, two foreshadow shots, a re-hook, and the advice holding the last line */
const fore = (world, more = {}) => ["", "look", { world, foreshadow: true, ...more }];
export const FAST = [
  { text: "Why does a big meal feel so heavy in your stomach?", shots: [["", "open", { world: "organ-space", subject: "stomach", title: "So heavy in your stomach?", camera: "fast-push" }], ["feel", ...fore("space").slice(1)], ["your", ...fore("calendar-pages").slice(1)]] },
  P("After a large meal, the stomach empties more slowly than after a small one.", "wave", { world: "inside-stomach", text: "After a large meal", word: "slowly" }),
  P("A short walk after you eat can help you feel more comfortable.", "look", { world: "space", subject: "shoe", text: "feel more comfortable", camera: "dolly-in" }),
  P("A small plate and a glass of water can make the next meal easier.", "items", { world: "kitchen", items: [{ object: "meal", label: "A small plate" }, { object: "water", label: "a glass of water" }] }),
  P("It can take a few weeks before a new habit feels easy.", "look", { world: "calendar-pages", camera: "truck" }),
  P("Not personal advice, so ask your prescriber.", "advice", { world: "consult", subject: "talk", text: "Not personal advice, so ask your prescriber." }, { care: "advice" }),
  { text: "Your notes help each visit go well.", shots: [] },
];

/* the person part (2026-12-21) goes in just before the last line, outside the mix, so every other line keeps its place and timing in the galleries */
const notPerson = l => l.shots[0][1] !== "person", withPerson = lines => [...lines.slice(0, -1), ...LINES.filter(l => !notPerson(l)), ...lines.slice(-1)];
/** three galleries: every part in a Short, every part in a long video, and then every world and subject in a long video */
export const GALLERIES = {
  fast: () => { const f = build("short", { lines: FAST, pad: false, speed: 1.1, id: "kit-fast" }); f.shots.rehook = "g5"; f.script.hook_text = "so heavy in your stomach?"; delete f.shots.shots[0].props.title; return f; },
  short: () => build("short", { lines: withPerson(mixUp([...LINES.filter(notPerson), ...FILL])) }),
  long: () => build("long", { lines: withPerson(mixUp([...LINES.filter(notPerson), ...FILL])) }),
  worlds: () => build("long", { lines: [...mixUp([FILL[0], ...WORLD_LINES, ...SUBJECT_LINES, ...lineFor("notes", "correction", "ask", "compare", "open", "source", "items", "number")]), P("Your notes help each visit go well.", "look", { world: "consult", subject: "clipboard" })], id: "kit-worlds", backdrop: "red-blood-cells", speed: 0.76 }),
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , name, folder] = process.argv, files = GALLERIES[name](); fs.mkdirSync(folder, { recursive: true });
  for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(folder, `${n}.json`), JSON.stringify(v, null, 1));
}
