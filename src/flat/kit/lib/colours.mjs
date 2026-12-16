// The film-colours check, run before a render on the only frames it reads: one look every 2 s from 1 s (measure() in
// film.mjs takes looks[4], looks[12], ... of the looks taken every EVERY frames). The frames are drawn as the render draws
// them (K.open, K.send) and measured with the same code, so a plan this passes isn't refused for its colours after
// rendering, and one it refuses would be. 2026-12-16: two Shorts of only cool places passed every check before the
// render and were refused there; the check needs about 15 to 20 frames.
import { openKit } from "./browser.mjs";
import { areas, EVERY, FILM_LIMITS, groupsOf, hueCounts, look } from "./film.mjs";
import { makeGrid, shrink } from "./pixels.mjs";

const PER = 4;   // looks a second (film.mjs)
/** the frames whose looks film-colours reads, for a video of N frames */
export function colourFrames(N) { const looks = Math.ceil(N / EVERY), out = []; for (let k = PER; k < looks; k += 2 * PER) out.push(k * EVERY); return out; }
/** the film-colours problems of a plan, measured on its drawn frames ([] when the video is too short for that check) */
export async function colourProblems(plan) {
  const [key, limit, least, what, from] = FILM_LIMITS["film-colours"], frames = colourFrames(plan.N);
  if (Math.ceil(plan.N / EVERY) / PER < from || key !== "colours" || !least) return [];
  const g = makeGrid(plan.W, plan.H), got = new Map();
  const kit = await openKit({ onFrame: async (q, body) => { got.set(Number(q.get("i")), look(shrink(body, g), g)); } });
  try {
    const page = await kit.page(); await page.evaluate(q => K.open(q), plan);
    for (const i of frames) await page.evaluate(([i, u]) => K.send(i, u, false), [i, `${kit.frameUrl}?b=0`]);
    if (kit.errors.length) throw new Error("page error: " + kit.errors[0]);
  } finally { await kit.close(); }
  const { count, vivid } = hueCounts(frames.map(i => got.get(i)), areas(g)), colours = groupsOf(count, vivid);
  return colours < limit ? [{ id: "film-colours", msg: `${what} (${colours}, but it must be at least ${limit})`, first: 0, frames: 1 }] : [];
}
