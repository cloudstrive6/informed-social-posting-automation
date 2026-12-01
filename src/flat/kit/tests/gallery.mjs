// Test script and shot list that use every part. Every line is made up for testing and isn't health advice.
//   node tests/gallery.mjs short|long <folder>      writes script.json, timing.json and shots.json
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { clearWord, peakPlace } from "../lib/music.mjs";
import { findAll } from "../lib/text.mjs";
import { fakeTiming } from "./timing.mjs";

const MADE = ["Made-up example for testing only."];
const P = (text, part, props, more = {}) => ({ text, shots: [["", part, props]], ...more });
export const LINES = [
  P("Where does your food go first? Is it the gut, the liver, or the stomach?", "hero-question", { title: "Where does your food go first?", highlight: "go first", subject: "stomach", guesses: ["the gut", "the liver", "the stomach"] }),
  P("Your kidneys help keep your fluids in balance every single day.", "subject", { text: "Your kidneys help keep your fluids in balance", highlight: "in balance", subject: "kidneys", also: "every single day" }),
  P("This is the brain. It gets signals about hunger and sleep all day long.", "close-up", { name: "This is the brain", subject: "brain", callouts: ["signals about hunger", "all day long"] }),
  P("Food moves from the stomach into the gut, and then some of it reaches the liver over time.", "journey", { stops: [{ subject: "stomach", label: "the stomach" }, { subject: "gut", label: "the gut" }, { subject: "liver", label: "the liver" }] }),
  P("First, sit down with a small meal. Then, eat it slowly. After that, stop when you feel full and rest.", "steps", { steps: ["sit down with a small meal", "eat it slowly", "stop when you feel full"], subject: "meal" }),
  P("A hormone from the gut binds to its receptor on the cell, and then the cell gets the message from outside.", "signal", { signal: "A hormone from the gut", receptor: "its receptor on the cell", bind: "binds to", result: "the cell gets the message" }),
  P("A printed leaflet and a trial report are both worth reading slowly.", "compare", { left: { subject: "label", label: "A printed leaflet" }, right: { subject: "study", label: "a trial report" }, same: "both worth reading slowly" }),
  P("In this example, about forty-two percent of people drank more water over twelve weeks at home.", "number", { value: "about forty-two percent", measure: "of people drank more water", period: "over twelve weeks" }, { limits: MADE }),
  P("In the same example, it was about thirty to forty percent in group one, twenty percent in group two, and five percent in group three, all measured the same way.", "chart", { title: "all measured the same way", bars: [{ label: "group one", value: "about thirty to forty percent" }, { label: "group two", value: "twenty percent" }, { label: "group three", value: "five percent" }] }, { limits: MADE }),
  P("In the early weeks it feels new, by the third month it feels normal, and later on it becomes a quiet habit.", "timeline", { points: ["In the early weeks it feels new", "by the third month it feels normal", "later on it becomes a quiet habit"] }),
  P("Bring your questions, a list of your medicines, and any notes you made to the visit.", "checklist", { title: "Bring", items: ["your questions", "a list of your medicines", "any notes you made"] }),
  P("People say one slow week means nothing is working. But one slow week says very little on its own, good or bad.", "correction", { claim: "one slow week means nothing is working", correction: "one slow week says very little on its own" }),
  P("Some people pick plain toast, a little warm soup, or small sips of water for a while.", "food", { items: [{ object: "toast", label: "plain toast" }, { object: "soup", label: "a little warm soup" }, { object: "water", label: "small sips of water" }] }),
  P("Give the new routine about four weeks before you judge it.", "calendar", { object: "calendar", time: "about four weeks", text: "before you judge it" }),
  P("Zepbound comes in a pen, and this picture only shows its general shape.", "medicine", { name: "Zepbound", form: "pen", text: "only shows its general shape" }),
  P("Not sure? Ask your pharmacist how your other medicines fit with this plan.", "ask", { object: "talk", question: "Ask your pharmacist how your other medicines fit with this plan", highlight: "your other medicines" }),
  P("Standing up too fast after a long rest can make you feel dizzy, so please take your time.", "warning", { subject: "brain", cause: "Standing up too fast after a long rest", effect: "can make you feel dizzy", action: "please take your time" }, { care: "warning" }),
  P("If someone faints and does not wake up, call your local emergency number right away, and stay with them.", "urgent-help", { sign: "If someone faints and does not wake up", action: "call your local emergency number right away" }, { care: "urgent" }),
  P("The health service leaflet says to eat slowly and to stop when you feel full.", "source", { object: "label", source: "The health service leaflet", text: "eat slowly and to stop when you feel full" }),
  P("Not personal advice, so ask your prescriber. They know your plan.", "advice", { text: "Not personal advice, so ask your prescriber", subject: "talk" }, { care: "advice" }),
  P("Now for part two, the habits that last.", "chapter", { title: "the habits that last", highlight: "that last", subject: "shoe" }, { wide: true }),
  P("So remember the basics: take a walk, eat slowly, keep your notes, and ask early if you are not sure.", "recap", { title: "remember the basics", items: ["take a walk", "eat slowly", "keep your notes", "ask early"] }, { wide: true }),
  P("And that is how one small habit slowly grows.", "subject", { text: "one small habit slowly grows", highlight: "slowly grows", subject: "clipboard" }),
];

/* short test clips get some of these, because the music needs about 21 s */
export const FILL = [
  P("This reading guide says to take each page slowly, and then to keep it somewhere safe.", "source", { object: "label", source: "This reading guide", text: "take each page slowly" }),
  P("Good notes make every visit easier, so write down what you notice during each week.", "subject", { text: "Good notes make every visit easier", subject: "notebook", also: "write down what you notice" }),
  P("This is the stomach. It sits near the top of your belly and it holds every meal.", "close-up", { name: "This is the stomach", subject: "stomach", callouts: ["near the top", "every meal"] }),
  P("A short list of questions helps you remember what matters most to you on the day.", "subject", { text: "A short list of questions", subject: "bulb", also: "what matters most to you" }),
];
/** the first word, from the middle onwards and then from the start, that could be the peak */
function findPeak(script, timing, shots) {
  const scenes = timing.scenes.map((s, i) => ({ start: s.start, end: s.end, care: script.scenes[i].care })), N = Math.round(timing.duration * 60), starts = shots.map(x => ({ t: timing.scenes.find(s => s.id === x.scene).words[x.at].start, care: script.scenes.find(s => s.id === x.scene).care }));
  starts[0].t = 0; const found = timing.scenes.flatMap((s, i) => s.words.map((w, at) => ({ scene: s.id, at, w, t: +w.start.toFixed(3), care: scenes[i].care }))).filter(({ w, t, care }) => { const k = starts.filter(x => x.t <= t).length - 1; return care === "none" && starts[k].care === "none" && clearWord(w) && t >= starts[k].t + 0.4 && t <= (starts[k + 1]?.t ?? timing.duration) - 1.2 && !peakPlace(script.kind, N, scenes, t); });
  const best = found.find(x => x.t > timing.duration / 2) || found[0]; return best ? { scene: best.scene, at: best.at } : undefined;
}
/** lines: which lines to use. Returns {script, timing, shots}. */
export function build(kind, { lines = LINES, id = "kit-gallery", backdrop = "cells", speed = 0.82, pad = true } = {}) {
  const use = lines.filter(l => kind === "long" || !l.wide); for (const l of FILL) if (pad && use.reduce((s, x) => s + x.text.length, 0) < 420) use.push(l);
  const script = { id, kind, scenes: use.map((l, i) => ({ id: `g${i + 1}`, text: l.text, care: l.care || "none", ...(l.limits ? { limits: l.limits } : {}) })) };
  const shots = use.flatMap((l, i) => l.shots.map(([from, part, props], n) => ({ id: `g${i + 1}${n ? "b" : ""}`, scene: `g${i + 1}`, at: from ? findAll(l.text.split(/\s+/), from)[0].start : 0, part, props })));
  const timing = fakeTiming(script, speed); return { script, timing, shots: { format: kind === "short" ? "9:16" : "16:9", backdrop, peak: findPeak(script, timing, shots), shots } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , kind, folder] = process.argv, files = build(kind); fs.mkdirSync(folder, { recursive: true });
  for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(folder, `${n}.json`), JSON.stringify(v, null, 1));
}
