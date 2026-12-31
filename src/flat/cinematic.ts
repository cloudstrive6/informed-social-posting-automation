import { builderPlans, estimateTiming, paceBand } from "./build.js";
import { makeSteps, type Deps, type FactFile } from "./make.js";
import { nextStep, type Piece } from "./state.js";
import { factProblems } from "./words.js";
import type { Draft } from "./schema.js";

// Private pre-voice review. Never mint completion records or consume a voice attempt.
export function cinematicInput(p: Piece, d: Deps) {
  const script = makeSteps.find(s => s.name === "script");
  if (p.state.kind !== "long" || !script || nextStep(p, [script], d))
    throw Error("Cinematic review requires an intact long script checkpoint");
  const draft = p.json<Draft>("draft.json"), f = p.json<FactFile>("facts.json");
  if (f.out.verdict !== "PASS" || f.went_on?.length || !f.opened.length ||
      factProblems(draft, f.out, f.opened, f.searches, []).length)
    throw Error("Cinematic review requires verified sources and a clean medical pass");
  const timing = estimateTiming(draft.scenes, paceBand(draft, 60).usual, 60);
  const built = builderPlans(draft, timing, d.supported().catalogue.raw, d.limits, [], { kind: "long" });
  if (!built.plans.length) throw Error("No eligible long shot plan");
  return { script: p.json("script.json"), timing, shots: built.plans[0].shots };
}
