// Test script and shot list that use every part. Every line is made up for testing and isn't health advice.
//   node tests/gallery.mjs short|long <folder>      writes script.json, timing.json and shots.json
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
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
  P("Standing up too fast after a long rest can make you feel dizzy, so please take your time.", "warning", { subject: "brain", cause: "Standing up too fast after a long rest", effect: "can make you feel dizzy", action: "please take your time" }),
  P("If someone faints and does not wake up, call your local emergency number right away, and stay with them.", "urgent-help", { sign: "If someone faints and does not wake up", action: "call your local emergency number right away" }),
  P("The health service leaflet says to eat slowly and to stop when you feel full.", "source", { object: "label", source: "The health service leaflet", text: "eat slowly and to stop when you feel full" }),
  P("Not personal advice, so ask your prescriber about your own plan and your own health.", "advice", { text: "Not personal advice, so ask your prescriber", subject: "talk" }),
  P("Now for part two, the habits that last.", "chapter", { title: "the habits that last", highlight: "that last", subject: "shoe" }, { wide: true }),
  P("So remember the basics: take a walk, eat slowly, keep your notes, and ask early if you are not sure.", "recap", { title: "remember the basics", items: ["take a walk", "eat slowly", "keep your notes", "ask early"] }, { wide: true }),
  P("And that is how one small habit slowly grows.", "subject", { text: "one small habit slowly grows", highlight: "slowly grows", subject: "clipboard" }),
];

/** lines: which lines to use. Returns {script, timing, shots}. */
export function build(kind, { lines = LINES, id = "kit-gallery", backdrop = "cells", speed = 0.82 } = {}) {
  const use = lines.filter(l => kind === "long" || !l.wide), script = { id, kind, scenes: use.map((l, i) => ({ id: `g${i + 1}`, text: l.text, ...(l.limits ? { limits: l.limits } : {}) })) };
  const shots = use.flatMap((l, i) => l.shots.map(([from, part, props], n) => ({ id: `g${i + 1}${n ? "b" : ""}`, scene: `g${i + 1}`, at: from ? findAll(l.text.split(/\s+/), from)[0].start : 0, part, props })));
  return { script, timing: fakeTiming(script, speed), shots: { format: kind === "short" ? "9:16" : "16:9", backdrop, shots } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , kind, folder] = process.argv, files = build(kind); fs.mkdirSync(folder, { recursive: true });
  for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(folder, `${n}.json`), JSON.stringify(v, null, 1));
}
