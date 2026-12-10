// Silent regression for the Run 8 transition. No saved production inputs or credentials.
import assert from "node:assert/strict";
import { FAST, lineFor, build } from "./gallery.mjs";
import { buildPlan } from "../lib/plan.mjs";
import { dryRun } from "../lib/dry.mjs";

for (const speed of [1.05, 1.1]) {
  const lines = structuredClone([...FAST.slice(0, 5), ...lineFor("warning"), ...FAST.slice(5)]);
  lines[0].shots.splice(1);
  lines[4].limits = ["Sample note for testing only."];
  lines[5].limits = ["A different sample note."];
  const f = build("short", { lines, pad: false, speed, id: "test-tight" });
  f.script.hook_text = "so heavy in your stomach?";
  delete f.shots.shots[0].props.title;
  const { plan, problems } = buildPlan(f.script, f.timing, f.shots);
  assert.ok(plan, JSON.stringify(problems));
  const result = await dryRun(plan);
  assert.equal(result.frames, plan.N);
  // The faster example leaves only 3.45 s. Keep rejecting it even after fixing the caption.
  assert.deepEqual(result.problems.map(p => p.id), speed === 1.05 ? [] : ["advice"]);
  console.log(`Checked ${plan.N} frames at speed ${speed}`);
}
