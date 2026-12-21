// Which kit checks are about how a video looks only, and which mean a broken, unreadable or misleading video.
// The owner, 2026-12-16: "Fix the things that's needed to be fixed, but do not block production/publishing". With
// --look warn, render.mjs and validate.mjs report a LOOK check's finding as a warning instead of a refusal, so a finished,
// correct video still posts and the finding goes to the next video's lessons. Every other check still refuses. A check
// whose side was unsure stays out of LOOK (it blocks) until the owner rules on it.

/** how it looks only: a finding never makes the video false, unsafe, unreadable or broken */
export const LOOK = new Set([
  // pixels of the finished frames
  "pixel-pop", "pixel-glow", "pixel-frozen", "pixel-texture", "pixel-dull", "pixel-loop", "pixel-busy",
  // the whole film's measures
  "film-fixed", "film-still", "film-fill", "film-empty", "film-move", "film-change", "film-fresh", "film-colours", "film-palette",
  // the drawing checks' style rules
  "pop", "repeat", "transitions", "look", "one-note", "loop", "change", "camera", "no-rhythm", "even-fade", "headline", "frame0",
  "reward", "subject-size", "on-word", "in-frame",
  // how a full-frame cover change is drawn; a place that isn't allowed (full-screen) or something banned crossing the frame still refuses
  "join-frame",
]);
/** the check a problem line came from: "pixel-pop: ..." gives "pixel-pop" */
export const checkOf = line => String(line).replace(/^(PROBLEM|WARN) /, "").split(":")[0].trim();
export const isLook = line => LOOK.has(checkOf(line));
/** a list of problem lines, split into those that only warn (with --look warn) and those that still refuse */
export function splitLook(lines, mode) {
  if (mode !== "warn") return { warnings: [], problems: lines };
  return { warnings: lines.filter(isLook), problems: lines.filter(x => !isLook(x)) };
}
