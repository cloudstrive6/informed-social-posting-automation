/**
 * The Claude starts one piece needs, worked out from the code: no AI, no network and nothing paid. Each agent call is one
 * start (src/flat/agent.ts charges every try), so these are the fewest for a piece that passes each step on its first
 * try. Retries, a fix round and the topic step's share of a plan run come on top.
 *
 *   npx tsx scripts/flat-starts.ts [script.json timing.json shots.json]
 *
 * With no files it uses the long builder self-test's fixture, built at the usual read. The per-call counts are the
 * checks' own: medicalSpans, realClips with LOOK[kind].real clips a call, and anatomySamples in ANATOMY_FRAMES a call.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import * as build from "../src/flat/build.js";
import { ANATOMY_FRAMES, anatomySamples } from "../src/flat/checks.js";
import { builtPlanProblems, shotTimes } from "../src/flat/make.js";
import { LOOK, closeLookCount, medicalSpans, picturesPerCall, realClips } from "../src/flat/media.js";
import { MOST_IMAGES } from "../src/flat/agent.js";
import { draftFromLines, type Shots } from "../src/flat/schema.js";
import { LIMITS, type VideoKind } from "../src/flat/settings.js";
import type { Timing } from "../src/flat/words.js";

/** Starts outside the final checks, for a step that passes on its first try (the writer's usual 2, from the batches in docs/FLAT-AI-USAGE.md). */
export const FIXED_STARTS = { topic: 2, writer: 2, "fact-check": 1, shots: 0, post: 1, copy: 1, trust: 1, score: 4, followup: 1, lessons: 2 } as const;

export interface StartCount { kind: VideoKind; seconds: number; shots: number; medical: number; picture: number; anatomy: number; fixed: number; total: number; pictureImages: number; anatomyFrames: number }

/** The code's own count of final-check calls for these shots, plus FIXED_STARTS. */
export function codeStarts(kind: VideoKind, s: Shots, t: Timing, raw: unknown): StartCount {
  const times = shotTimes(s, t), cuts = times.slice(1).map(x => x.start), d = t.duration, l = LOOK[kind];
  const medical = medicalSpans(kind, d, cuts).length;
  const picture = Math.ceil(realClips(d, Math.min(l.clip, d)).length / l.real);
  const samples = anatomySamples(times, s.shots, raw, d).length, anatomy = Math.ceil(samples / ANATOMY_FRAMES);
  const fixed = Object.values(FIXED_STARTS).reduce((a: number, b: number) => a + b, 0);
  return { kind, seconds: Math.round(d), shots: s.shots.length, medical, picture, anatomy, fixed, total: fixed + medical + picture + anatomy, pictureImages: picturesPerCall(kind, d, cuts).picture, anatomyFrames: samples };
}

/**
 * A proposal only: how many clips one picture call could take and stay under the agent's image limit, counted the way
 * picturesPerCall counts (each real clip's close look with full frames, plus one control clip). Nothing uses it.
 */
export function pictureClipsThatFit(kind: VideoKind, d: number, cuts: number[], most = MOST_IMAGES): number {
  const l = LOOK[kind], length = Math.min(l.clip, d), starts = realClips(d, length);
  const worst = Math.max(...starts.map(x => closeLookCount(kind, x, x + length, cuts, true)));
  return Math.max(1, Math.floor(most / worst) - 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raw = JSON.parse(readFileSync(new URL("../src/flat/kit/catalogue.json", import.meta.url), "utf8"));
  let kind: VideoKind = "long", s: Shots, t: Timing;
  if (process.argv.length >= 5) {
    const script = JSON.parse(readFileSync(process.argv[2], "utf8"));
    t = JSON.parse(readFileSync(process.argv[3], "utf8")); s = JSON.parse(readFileSync(process.argv[4], "utf8"));
    kind = script.kind === "short" ? "short" : "long";
  } else {
    const { builderLong } = await import("./flat-build-long-selftest.js");
    const d = draftFromLines(builderLong()), catalogue = { parts: Object.entries(raw.parts as Record<string, { formats: string[] }>).map(([name, x]) => ({ name, formats: x.formats })), raw };
    t = build.readTiming(d, "usual", 60);
    const plan = build.builderPlans(d, t, raw, LIMITS, [], { kind: "long" }).plans.find(x => !builtPlanProblems(x.shots, d, t, catalogue, LIMITS, "long").problems.length);
    if (!plan) throw new Error("the fixture has no plan");
    s = plan.shots;
  }
  const c = codeStarts(kind, s, t, raw), cuts = shotTimes(s, t).slice(1).map(x => x.start);
  console.log(JSON.stringify(c));
  console.log(`proposal only: picture clips a call could take under ${MOST_IMAGES} images: ${pictureClipsThatFit(kind, t.duration, cuts)} (now ${LOOK[kind].real}); anatomy frames a call: now ${ANATOMY_FRAMES}, the image limit allows ${MOST_IMAGES - 2}`);
}
