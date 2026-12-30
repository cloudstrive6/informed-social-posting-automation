// node src/flat/kit/tests/camera-air.mjs
import assert from "node:assert/strict";
import { makeHits } from "../lib/music.mjs";
const plan = { W: 1920, H: 1080, loop: false, T: 80, scenes: [
  {start: 0, end: 30, care: "none"}, {start: 30, end: 36, care: "warning"}
], captions: [], peak: {t: 20} };
const join = (t, kind = "whip", extra = {}) => ({ t0: t - .5, t1: t + .5, kind, dir: 1, ...extra });
const joins = [join(4), join(5), join(10,"out"), join(15,"carry"), join(20), join(25,"stripes"), join(30),
  join(40,"zoom-through"), join(46,"whip",{dir:-1}), ...["calm","steady","quick","medicine","spoken","hold","loop"].map(k=>join(52,"whip",{[k]:true}))];
const info = { shots: [{events:[]},{t0:4.1,events:[]}], joins };
const hits = makeHits(plan,info);
assert.deepEqual(hits.filter(h=>h.camera).map(h=>[h.t,h.camera]),
  [[4,"right"],[9.864,"out"],[15.136,"in"],[40,"in"],[46,"left"]]);
assert.equal(hits.some(h=>h.kind==="move"),false);
assert.equal(hits.filter(h=>h.kind==="peak").length,1);
assert.deepEqual(hits, makeHits(plan,info));
for (const p of [{...plan,loop:true}, {...plan,W:1080,H:1920}]) {
  assert.deepEqual(makeHits(p,info),makeHits(p,{...info,joins:[]}));
}
console.log("Camera cue timing, exclusions, spacing, directions and replay passed");
