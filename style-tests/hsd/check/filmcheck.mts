import { readFileSync } from "node:fs"; import { createHash } from "node:crypto";
import { filmProblems } from "../../../src/hero/piece.js";
const d = process.argv[2], j = (f: string) => JSON.parse(readFileSync(f, "utf8")), sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");
const given = j(`${d}/script.json`), timing = j(`${d}/timing.json`);
// the practice script came without the publisher's draft, so the draft is rebuilt from the same words
const draft: any = { title: given.title, hook_text: given.hook_text, scenes: given.shots.map((s: any, i: number) => ({ id: timing.scenes[i].id, text: s.text, limits: s.note ? s.note.split(" / ") : [], care: s.care })), medicines: given.medicines ?? [], key_warning: given.key_warning ?? "" };
const run = (o: any = {}) => filmProblems({ given, back: j(`${d}/film/script.json`), draft, timing, timeline: j(`${d}/film/timeline.json`), signs: j(`${d}/film/signs.json`), report: j(`${d}/film/cover.json`), video: sha(`${d}/film/final.mp4`), cover: sha(`${d}/film/cover.jpg`), ...o });
console.log("filmProblems on the six files:", JSON.stringify(run(), null, 1));
if (run().length) process.exitCode = 1;
console.log("control, wrong video:", run({ video: "0" }).length, "| control, invented sign:", JSON.stringify(run({ signs: [{ t0: 1, t1: 2, text: "Holds 77 liters" }] })));
