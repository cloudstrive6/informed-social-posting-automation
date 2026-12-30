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
// Exercise the live page implementation in both directions, including at subframe boundaries.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const draw = { alpha: 1, globalAlpha: 1, save() {}, restore() {}, beginPath() {}, fill() {}, arc() {}, fillRect() {} };
const K = {
  W: 1920, H: 1080, ctx: draw, placeWords: 1, clamp,
  P: { lin: () => "#f00", rad: () => "#f00", mix: () => "#000" },
  sm: x => { x = clamp(x); return x*x*x*(10+x*(6*x-15)); },
  lerp: (a,b,t) => a+(b-a)*t, locked: (_,fn) => fn(), log: rec => { K.pass = rec; }
};
runInNewContext(readFileSync(new URL("../page/changes.js", import.meta.url), "utf8"), { K });
const shot = { heroC: [0, 0], shots: [] }, cam = { x: 0, y: 0, z: 0, r: 0 };
for (const kind of ["whip", "zoom-through"]) for (const dir of [1,-1]) {
  const j = { ...join(10, kind), t0: 9.525, t1: 10.475, a: shot, b: shot, cols: ["#123456","#abcdef"], dir };
  const [hit] = makeHits(plan, { shots: [{ events: [] }], joins: [j] }).filter(h => h.camera);
  assert.equal(hit.t, 10);
  let previous = 0, fullyCovered = false;
  for (let i = 0; i <= 57; ++i) {
    const u = i / 57, places = [];
    const paint = side => (m, share) => { assert.equal(draw.globalAlpha, 1); places.push({side,m,share}); };
    K.change(j, u, paint("a"), paint("b"), cam, cam);
    const { cover } = K.pass;
    assert(cover >= 0 && cover <= 1);
    assert.equal(places.length, cover === 1 ? 0 : 1);
    if (!places.length) fullyCovered = true;
    else {
      const [{side,m,share}] = places;
      assert.equal(side, u < .5 ? "a" : "b");
      assert(Math.abs(share + cover - 1) < 1e-6);
      if (kind === "whip") assert(Math.abs(m.x) <= .14*K.W);
      else assert(1.1/(1.1-m.set.z) <= 1.35);
    }
    if (kind === "whip") assert(Math.abs(cover - previous) * K.W <= 100);
    if (i === 0 || i === 57) assert.equal(cover, 0);
    previous = cover;
  }
  assert(fullyCovered);
  assert.equal(K.placeWords, 1);
}
console.log("Wide native covers, camera travel, one opaque scene, cue apex and endpoint checks passed");
