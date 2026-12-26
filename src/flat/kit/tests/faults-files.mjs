// Planted-fault tests for the finished pixels, the slideshow limits, the words really painted, covers, files and sound. faults.mjs runs them.
import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { checkCover, checkSpec } from "../cover.mjs";
import { levels, lineUp, samePicture } from "../finish.mjs";
import { KIT, openKit } from "../lib/browser.mjs";
import { contrast } from "../lib/checks.mjs";
import { dryRun } from "../lib/dry.mjs";
import { colourFrames } from "../lib/colours.mjs";
import { validate } from "../validate.mjs";
import { LOOK, splitLook } from "../lib/look.mjs";
import { EVERY, FILM_LIMITS, filmProblems, measure, PALETTE_ALLOWED, paletteOf, paletteProblems } from "../lib/film.mjs";
import { checkVideo, join, joinList, startEncoder } from "../lib/media.mjs";
import { framesChecked, unlisted } from "../lib/onscreen.mjs";
import { PopScan, flatProblems, makeGrid, wholeVideo, wordProblems } from "../lib/pixels.mjs";
import { FILL, build } from "./gallery.mjs";

export async function fileFaults({ result, runs, caught, plan, one, lineFor }) {
  const W = 1080, H = 1920, g = makeGrid(W, H);
  /* ---------- pixels: made-up frames with one fault each */
  if (runs("pixel-pop", "pixels")) {
    const bg = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; bg[p] = 10 + (y >> 6); bg[p + 1] = 40 + (x >> 5); bg[p + 2] = 70 + (y >> 5); bg[p + 3] = 255; }
    const square = (b, x, y, w, c, h = w, mix = 1) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = ((y + j) * W + x + i) * 4; for (let k = 0; k < 3; k++) b[p + k] += (c[k] - b[p + k]) * mix; } };
    const pops = (change, busy) => { const s = new PopScan(g, busy); for (let i = 0; i < 14; i++) { const b = Buffer.from(bg); square(b, 200 + 4 * i, 700, 200, [240, 240, 240]); change(i, b); s.push(i + 300, b); } return s.problems.length; };
    const Y = [255, 216, 61], line = (i, b) => { for (let q = 0; q < 60; q++) if (40 + 46 * i < 1070) square(b, 40 + 46 * i, 900 + 4 * q, 4, [200, 255, 230]); }, test = (name, change, busy) => result(pops(change, busy) > 0, `pixel-pop: ${name}`), fine = (name, change, busy) => result(pops(change, busy) === 0, `pixel-pop: ${name} passes`);
    fine("steady movement", () => {}); fine("a thin line sweeping past at 46 px a frame", line); caught.add("pixel-pop");
    test("a 60 px square that appears", (i, b) => i >= 7 && square(b, 600, 1200, 60, Y)); test("a 60 px square that flashes", (i, b) => i === 7 && square(b, 600, 1200, 60, Y));
    test("a 26 px dot that appears", (i, b) => i >= 7 && square(b, 640, 1230, 26, [255, 255, 255])); test("a jump 3 frames before the end of a batch", (i, b) => i >= 11 && square(b, 600, 1200, 60, Y));
    test("a faint change, about 6 levels, over a 160 px square", (i, b) => i >= 7 && square(b, 600, 1150, 160, [255, 255, 255], 160, 0.04));
    test("a pop on top of a moving object", (i, b) => i >= 7 && square(b, 290, 760, 70, [20, 40, 90])); test("a pop just ahead of a moving object, on its path", (i, b) => i >= 7 && square(b, 470, 760, 70, Y));
    test("a flash while a line sweeps past elsewhere", (i, b) => { line(i, b); if (i === 7) square(b, 600, 1580, 60, Y); }); test("a tall thin shape that flashes", (i, b) => { for (let q = 0; q < 8; q++) if (i === 7) square(b, 560, 1000 + 30 * q, 24, [255, 255, 255]); });
    test("a large pop during a scene change", (i, b) => i >= 7 && square(b, 520, 800, 400, Y), () => true);
  }
  if (runs("pixel-frozen", "pixel-dull", "pixel-blank", "pixel-loop", "pixels")) {
    const still = () => { const t = new Uint16Array(g.n); for (let i = 0; i < g.n; i++) t[i] = 64 * (20 + (i % 37) * 2); return t; }, lively = n => Array.from({ length: n }, (_, f) => { const t = still(), on = Math.floor(f / 90) % 2; for (let i = 0; i < 60; i++) t[i] += 64 * (on ? 20 : 0); for (let i = 100; i < 140; i++) t[i] += Math.round(60 * Math.sin(f / 12 + i)); return t; });
    const whole = (t, loop = false) => wholeVideo(t, g, { loop }).problems.map(p => p.id), test = (id, name, t, loop) => { caught.add(id); result(whole(t, loop).includes(id), `${id}: ${name}`); };
    result(!whole(lively(720)).length, "pixels: a lively video passes", whole(lively(720)).join());
    let t = lively(720); for (let i = 200; i < 260; i++) t[i] = t[200]; test("pixel-frozen", "a frozen second", t);
    t = lively(720).map((x, f) => { const s = still(); for (let i = 100; i < 140; i++) s[i] += Math.round(60 * Math.sin(f / 12 + i)); return s; }); test("pixel-dull", "only small drifting", t);
    t = lively(720); t[300] = new Uint16Array(g.n); test("pixel-blank", "one empty frame", t);
    t = lively(720); t[719] = t[719].map((v, i) => v + (i % 5 ? 0 : 64 * 20)); test("pixel-loop", "a last frame that doesn't match", t, true);
  }

  /* ---------- the flat look: a made-up frame of flat shapes and specks, then with a soft glow, then with fine grain */
  if (runs("pixel-glow", "pixel-texture", "flat")) {
    const frame = (glow, grain) => { const b = Buffer.alloc(W * H * 4); let s = 7; const R = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; let c = y > 1200 && y < 1500 && x > 200 && x < 880 ? [54, 86, 107] : [10, 44, 64]; if ((x * 7 + y * 13) % 9973 === 0) c = [242, 241, 240];
        if (glow) { const d = Math.hypot(x - 540, y - 700) / 220, a = d < 1 ? 0.4 * (Math.exp(-4.6 * d * d) - 0.01) : 0; c = c.map(v => v + (242 - v) * Math.max(0, a)); }
        if (grain && R() < 0.5) { const k = R() * 0.06; c = c.map(v => v + ((R() < 0.5 ? 0 : 255) - v) * k); } b[p] = c[0]; b[p + 1] = c[1]; b[p + 2] = c[2]; b[p + 3] = 255; }
      return b; };
    const ids = b => flatProblems(b, W, H).map(p => p.id); caught.add("pixel-glow"); caught.add("pixel-texture");
    result(!ids(frame(0, 0)).length, "flat: flat shapes and round specks pass", ids(frame(0, 0)).join());
    result(ids(frame(1, 0)).join() === "pixel-glow", "pixel-glow: a soft halo of light", ids(frame(1, 0)).join()); { const words = flatProblems(frame(1, 0), W, H, [[360, 560, 360, 260]]).map(p => p.id), aside = flatProblems(frame(1, 0), W, H, [[700, 1300, 300, 80]]).map(p => p.id); result(!words.length && aside.join() === "pixel-glow", "pixel-glow: words' own shadows are left out, but the same halo elsewhere in the picture still counts", JSON.stringify([words, aside])); } result(ids(frame(0, 1)).join() === "pixel-texture", "pixel-texture: fine grain", ids(frame(0, 1)).join());
  }
  /* ---------- one palette: two made-up places, the same family, then one in another */
  if (runs("film-palette", "palette")) {
    const tint = rgb => { const a = new Uint8Array(g.n * 4); for (let k = 0; k < g.n; k++) { const j = (k % 7) * 3; a[k * 4] = rgb[0] + j; a[k * 4 + 1] = rgb[1] + j; a[k * 4 + 2] = rgb[2] + j; a[k * 4 + 3] = 30; } return a; };
    const film = second => Array.from({ length: 40 }, (_, n) => tint(n < 20 ? [12, 60, 82] : second)), at = f => (f / EVERY < 20 ? "space" : "inside-gut"), ids = second => paletteProblems(paletteOf(film(second), g, at)).map(p => p.id);
    caught.add("film-palette"); result(!ids([14, 70, 88]).length, "palette: two places in the ink-teal family pass", ids([14, 70, 88]).join()); result(ids([210, 92, 84]).join() === "film-palette", "film-palette: one place in crimson", ids([210, 92, 84]).join());
    // the owner's exception (PALETTE_ALLOWED): an approved place in another family passes, in its own shots only; the same
    // colour in any other place still fails, and the list in film.mjs is the only one
    const as = (name, second, main = "space") => paletteProblems(paletteOf(film(second), g, f => (f / EVERY < 20 ? main : name)));
    result(PALETTE_ALLOWED.join() === "muscle-fibres,fat,inside-stomach,liver-tissue", "film-palette: the owner's exception holds the four places approved (muscle-fibres 2026-12-15; fat, inside-stomach, liver-tissue 2026-12-16)", PALETTE_ALLOWED.join());
    for (const n of PALETTE_ALLOWED) result(!as(n, [210, 92, 84]).length, `film-palette: ${n} in crimson passes (approved by the owner)`, JSON.stringify(as(n, [210, 92, 84])));
    const others = ["inside-gut", "drifting-cells", "cell-surface", "kitchen"].filter(n => as(n, [210, 92, 84]).map(p => p.id).join() !== "film-palette");
    result(!others.length, "film-palette: the same crimson in any place not on the list still fails", others.join());
    const sole = paletteOf(film([210, 92, 84]), g, f => (f / EVERY < 10 ? "space" : "muscle-fibres"));
    result(sole.main === sole.places.space && !paletteProblems(sole).length, "film-palette: an approved place never sets the video's main family, even when it fills most of it", JSON.stringify(sole));
    const lists = fs.readdirSync(new URL("../", import.meta.url), { recursive: true }).filter(f => /\.(m?js)$/.test(f) && !/node_modules/.test(f) && /PALETTE_ALLOWED\s*=/.test(fs.readFileSync(new URL(`../${f.replace(/\\/g, "/")}`, import.meta.url), "utf8")));
    result(lists.length === 1 && /film\.mjs$/.test(lists[0]), "film-palette: the exception list is defined once, in lib/film.mjs", lists.join());
  }

  /* ---------- the colour check before the render reads the same frames as film-colours: a made-up 40 s film that is
   * teal except on those frames, where half of each picture is crimson, has 2 groups; moved by one look, it has 1 */
  if (runs("film-colours", "colours")) {
    const N = 2400, n = Math.ceil(N / EVERY), paint = (k, red) => { const a = new Uint8Array(g.n * 4); for (let q = 0; q < g.n; q++) { const c = red && q % 2 ? [200, 40, 60] : [12, 60, 82]; a[q * 4] = c[0]; a[q * 4 + 1] = c[1]; a[q * 4 + 2] = c[2]; a[q * 4 + 3] = 30; } return a; };
    const at = new Set(colourFrames(N).map(i => i / EVERY)), film = shift => Array.from({ length: n }, (_, k) => paint(k, at.has(k - shift))), on = measure(film(0), g).colours, off = measure(film(1), g).colours;
    result(on === 2 && off === 1 && colourFrames(N).every(i => i % EVERY === 0), "film-colours: the check before the render reads the frames film-colours reads", JSON.stringify({ on, off, frames: colourFrames(N).length }));
    // and the validator runs it: two saved Short plans (tests/pops, from the 2026-12-15 survey) that the render refused
    // for one colour (t12) and passed (t02)
    const recent = path.join(os.tmpdir(), `colours-recent-${process.pid}.json`); fs.writeFileSync(recent, "[]");
    try {
      const check = async c => (await validate(["script", "timing", "shots"].map(f => fileURLToPath(new URL(`./pops/${c}/${f}.json`, import.meta.url))), { workers: 2, recent })).problems;
      const one = await check("d12-1"), two = await check("c02-1");
      result(one.length === 1 && one[0].startsWith("film-colours: ") && two.length === 0, "film-colours: the validator refuses a saved Short of one colour and passes one of two", JSON.stringify({ one, two }));
      // --look warn (the owner, 2026-12-16): the same one-colour Short passes, with the finding kept as a warning
      const warned = await validate(["script", "timing", "shots"].map(f => fileURLToPath(new URL(`./pops/d12-1/${f}.json`, import.meta.url))), { workers: 2, recent, look: "warn" });
      result(!warned.problems.length && warned.warnings.length === 1 && warned.warnings[0].startsWith("film-colours: "), "look: with --look warn a one-colour Short passes the validator, and film-colours is its warning", JSON.stringify(warned.problems.concat(warned.warnings)));
    } finally { fs.rmSync(recent, { force: true }); }
  }

  /* ---------- which checks only warn with --look warn (lib/look.mjs), as the owner ruled on 2026-12-16 */
  if (runs("look")) {
    const warn = ["pixel-pop", "pixel-glow", "pixel-frozen", "pixel-texture", "pixel-dull", "pixel-loop", "pixel-busy", ...Object.keys(FILM_LIMITS), "film-palette", "pop", "repeat", "transitions", "look", "one-note", "loop", "change", "camera", "no-rhythm", "even-fade", "headline", "frame0", "reward", "subject-size", "on-word", "in-frame", "join-frame"];
    const block = ["pixel-blank", "pixel-contrast", "pixel-covered", "pixel-limits", "onscreen", "all-frames", "read-time", "under-label", "captions", "caption-clear", "cause-first", "text-cut", "text-size", "text-contrast", "text-overlap", "text-fits", "text-source", "text-shots", "wipe-label", "note-early", "limits", "advice", "correction", "medicine-still", "molecule", "molecule-overlap", "countable", "scale-note", "organ-cells", "co2-place", "vessel-entry", "wrong-place", "chart", "trend", "equal-pair", "banned", "panels", "full-screen", "blink", "joined", "hits", "hook-frame"];
    const line = id => `${id}: something (3 frames, from 1.00 s)`, split = splitLook([...warn, ...block].map(line), "warn");
    result(warn.every(id => split.warnings.includes(line(id))) && block.every(id => split.problems.includes(line(id))), "look: each look-only check warns and every other check still refuses", JSON.stringify({ blocked: warn.filter(id => !split.warnings.includes(line(id))), warned: block.filter(id => !split.problems.includes(line(id))) }));
    /* a cover change: how it is drawn only warns, so a finished video always books; a place outside the catalogue or a banned thing crossing the frame still refuses */
    { const lines = ["join-frame: a stripes change shows two places at once: a seam inside the frame (2 frames, from 3.00 s)", "full-screen: a place that isn't in the catalogue (1 frames, from 3.00 s)", "banned: something that isn't allowed crosses the frame (1 frames, from 3.00 s)"], s = splitLook(lines, "warn");
      result(s.warnings.length === 1 && s.warnings[0].startsWith("join-frame: ") && s.problems.length === 2 && s.problems.every(x => /^(full-screen|banned): /.test(x)), "look: a cover's join-frame finding warns, while full-screen and banned still refuse", JSON.stringify(s)); }
    result(splitLook(warn.map(line), "block").problems.length === warn.length && [...LOOK].every(id => warn.includes(id)), "look: without --look warn everything refuses, and the list holds nothing else");
  }

  /* ---------- slideshow limits: a made-up 40 s film, then the same film with one fault. shot: a new place every 2.5 s */
  if (runs("film")) {
    const rnd = (a, b, c) => { const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); }, hue = h => [0, 4, 2].map(k => 90 + 80 * Math.cos((h + k * 60) * Math.PI / 180));
    const film = (change = () => {}, looks = 160) => Array.from({ length: looks }, (_, n) => { const a = new Uint8Array(g.n * 4), shot = Math.floor(n / 10), o = { n, shot, hue: shot * 95, live: 0.6, detail: 60, at: n }; change(o); for (let k = 0; k < g.n; k++) { const c = o.fixed && rnd(k, 1, 2) < 0.7 ? [30, 90, 100] : hue(o.hue).map((v, q) => v + 70 * (rnd(k, o.shot, q) - 0.5) + (rnd(k, 3, 4) < o.live ? 30 * Math.sin(o.at * 1.3 + k) : 0)); for (let q = 0; q < 3; q++) a[k * 4 + q] = Math.max(0, Math.min(255, c[q])); a[k * 4 + 3] = rnd(k, 5, 6) < (o.empty ?? 0) ? 0 : o.detail; } return a; });
    const ids = change => filmProblems(measure(film(change), g)).map(p => p.id), good = ids(); result(!good.length, "film: a made-up film passes", good.join());
    for (const [id, name, change] of [["film-fixed", "the same background in every shot", o => { o.fixed = true; }], ["film-still", "pictures that hold still", o => { o.at = 0; }], ["film-fill", "most of each frame is plain", o => { o.empty = 0.6; }], ["film-empty", "some frames are nearly empty", o => { if (o.n % 20 < 2) o.empty = 0.9; }],
      ["film-move", "only a small part moves", o => { o.live = 0.05; }], ["film-change", "one picture that never changes", o => { o.shot = 0; o.hue = 0; o.live = 0.2; }], ["film-fresh", "two pictures that take turns", o => { o.shot %= 2; o.hue = o.shot * 95; }], ["film-colours", "one colour all the way through", o => { o.hue = 180; }]]) { caught.add(id); const got = ids(change); result(got.includes(id), `${id}: ${name}`, got.join()); }
    // a long video that comes back to its places minutes later still repeats itself: every earlier picture counts, not only
    // those within 90 s (an unapproved loosening, reverted 2026-12-16)
    { const back = filmProblems(measure(film(o => { o.shot %= 72; o.hue = o.shot * 95; }, 2400), g)).map(p => p.id); result(back.includes("film-fresh"), "film-fresh: a 10-minute video that comes back to its places 3 minutes later repeats itself", back.join()); }
    result(Object.keys(FILM_LIMITS).every(id => caught.has(id)), "film: every limit is tested");
  }

  /* ---------- the words really painted on real frames */
  if (runs("pixel-contrast", "pixel-busy", "pixel-limits", "pixel-covered", "onscreen")) {
    const f = build("short", { lines: lineFor("look", "number") }), p = plan(f).plan, { onscreen } = await dryRun(p), kit = await openKit({ onFrame: async () => {} }), at = Math.round((p.shots[1].t1 - 1.2) * 60);
    const frame = async (i, js = "") => { const page = await kit.page(); await page.evaluate(q => K.open(q), p); if (js) await page.evaluate(js); const r = await page.evaluate(([n, u]) => K.send(n, u, true), [i, `${kit.frameUrl}?b=0`]); await page.context().close(); return { ids: wordProblems(r.seen, contrast).map(q => q.id), extra: unlisted(onscreen, r.words, i), n: r.seen.length }; };
    const paint = js => `{ const real = K.sampleBlocks; K.sampleBlocks = (...a) => { const c = K.ctx; ${js} return real(...a); }; }`, test = async (id, name, i, js) => { caught.add(id); const r = await frame(i, js); result(r.ids.includes(id), `${id}: ${name}`, JSON.stringify(r)); };
    const a = await frame(150), b = await frame(at); result(!a.ids.length && !b.ids.length && !a.extra && !b.extra && a.n > 1 && b.n > 1, "words: real frames pass", JSON.stringify([a, b]));
    await test("pixel-contrast", "words on a bright place", 150, paint('c.fillStyle = "#e8e2c8"; c.fillRect(0, 0, K.W, K.H);'));
    await test("pixel-busy", "stripes behind the words", 150, paint('for (let x = 0; x < K.W; x += 40) { c.fillStyle = x % 80 ? "#000000" : "#777777"; c.fillRect(x, 0, 40, K.H); }'));
    await test("pixel-contrast", "a caption on a bright place", 150, 'K.halo = () => {}; { const real = K.hooks; K.hooks.after = () => { K.ctx.fillStyle = "#f2ece0"; K.ctx.fillRect(0, 1380, K.W, 200); }; }');
    await test("pixel-limits", "a shadow that dims the limits", at, 'K.hooks.after = () => { K.ctx.fillStyle = "rgba(0,0,0,.3)"; K.ctx.fillRect(0, 1200, K.W, 300); };');
    await test("pixel-covered", "something drawn over words inside a place", at, 'K.hooks.after = () => { K.ctx.fillStyle = "#3a8f6a"; K.ctx.fillRect(0, 200, 540, 900); };');
    caught.add("onscreen"); const stray = await frame(150, 'K.hooks.after = () => { K.ctx.fillStyle = "#ffffff"; K.ctx.font = "40px Brand"; K.ctx.fillText("Guaranteed results", 200, 1250); };'), quiet = await frame(150, 'K.hooks.after = () => { const real = K.log; K.log = () => {}; K.text("Guaranteed results", 500, 1250, 40, "#ffffff", {}); K.log = real; };');
    result(stray.extra > 0, "onscreen: words painted straight onto the canvas", JSON.stringify(stray)); result(quiet.extra > 0, "onscreen: words that aren't recorded", JSON.stringify(quiet));
    const still = await frame(150, '{ const real = K.P.sprite; K.hooks.after = () => K.P.put(real("planted", 300, 60, () => { K.ctx.fillStyle = "#fff"; K.ctx.font = "40px Brand"; K.ctx.fillText("Guaranteed results", 0, 0); })); }'); result(still.extra > 0, "onscreen: words hidden inside painted scenery", JSON.stringify(still));
    result(unlisted(onscreen, [onscreen.find(x => x.kind === "limit").text], 10) === 1, "onscreen: a limit that's listed for another time"); await kit.close();
    result(framesChecked(100, { drawing: 100, pixels: 100 }).problems.length === 0 && framesChecked(100, { drawing: 100, pixels: 99 }).problems.length === 1 && framesChecked(100, { drawing: 100, pixels: 99 }).checked === 99 && framesChecked(100, { drawing: undefined }).problems.length === 1, "all-frames: one missed frame, or a missing count, fails the report");
  }

  /* ---------- covers */
  if (runs("cover")) {
    const text = "Plain notes help you think about what to ask. If you feel faint, sit down and rest. This is not a sign of danger. It was about forty percent in all.", make = () => build("short", { lines: [{ text: text.split(". ")[0] + ".", shots: [["", "look", { world: "desk", subject: "notebook", text: "Plain notes help" }]] }, { text: text.slice(text.indexOf("If you")), shots: [["", "look", { world: "consult" }]] }, ...lineFor("number", "warning", "advice"), ...lineFor("medicine"), ...FILL] });
    const f = make(); f.shots.shots.splice(2, 0, { id: "more", scene: "g2", at: 9, part: "look", props: { world: "space" } });
    const made = plan(f); if (!made.plan) return result(false, "cover", made.problems.join("; ")); const p = made.plan, { onscreen } = await dryRun(p), spec = { format: "9:16", words: "what to ask", shot: "more" };
    const says = (name, want, change) => { const s = { ...spec }; change(s); const got = checkSpec(s, f.script, p, onscreen).problems; result(got.some(x => want.test(x)), `cover: ${name}`, JSON.stringify(got)); };
    const ok = checkSpec(spec, f.script, p, onscreen); result(!ok.problems.length, "cover: a good choice passes", ok.problems.join("; "));
    says("an unknown field", /unknown field/, s => { s.colour = "red"; }); says("the wrong format", /format/, s => { s.format = "16:9"; }); says("a shot that doesn't exist", /no such shot/, s => { s.shot = "zz"; }); says("five words", /more than 4/, s => { s.words = "think about what to ask"; });
    says("words that aren't in the script", /aren't in the script/, s => { s.words = "lose weight fast"; }); says("words that lose their 'not'", /leave out a "not"/, s => { s.words = "a sign of danger"; }); says("an action without its 'if'", /condition/, s => { s.words = "sit down and rest"; });
    says("a number without its 'about'", /in front of the number/, s => { s.words = "forty percent in all"; }); says("words whose scene has limits", /limits or needs care/, s => { s.words = "drank more water"; }); says("words from a warning", /limits or needs care/, s => { s.words = "make you feel dizzy"; });
    says("a whole line that's on screen", /repeat a whole line/, s => { s.words = "Plain notes help"; }); says("a warning shot", /can't be a cover/, s => { s.shot = p.shots.find(x => x.part === "warning").id; }); says("the first shot, which would repeat frame 0", /can't be the first shot/, s => { s.shot = p.shots[0].id; }); says("an advice shot", /can't be a cover/, s => { s.shot = p.shots.find(x => x.part === "advice").id; }); says("a medicine shot", /advert/, s => { s.shot = p.shots.find(x => x.form).id; });
    const kit = await openKit(), page = await kit.page(), shot = p.shots[0], got = await page.evaluate(async ([q, id]) => { await K.load(); K.canvas(q); K.rec = []; const g2 = K.cover(q, id, "What to ask"), records = K.rec; K.rec = null; return { g2, records }; }, [p, "g1"]); await kit.close();
    const drawn = (name, want, change) => { const c = structuredClone(got); change(c.g2, c.records); const bad = checkCover(c.g2, c.records, p, shot, "What to ask"); result(bad.some(x => want.test(x)), `cover: ${name}`, JSON.stringify(bad)); }, rec = (r, k) => r.find(x => x.k === k);
    const clean = checkCover(got.g2, got.records, p, shot, "What to ask"); result(!clean.length, "cover: a real drawing passes", clean.join("; "));
    drawn("words that don't fit", /don't fit/, c => { c.fits = false; }); drawn("an organ among fat cells", /among fat cells/, (c, r) => { const w = rec(r, "world"); w.topic = "fat-cells"; w.share = 1; r.push({ k: "obj", kind: "lungs", a: 1, hull: [] }); }); drawn("words too small for a phone", /px tall at 168/, c => { c.size = 90; }); drawn("words outside the 3:4 crop", /3:4 crop/, c => { c.box.y = 100; }); drawn("words on a bright picture", /stand out/, c => { c.back = "#d8d8c8"; }); drawn("no logo", /logo/, (c, r) => { rec(r, "logo").k = "x"; });
    drawn("another place", /own full-screen place/, (c, r) => { rec(r, "world").name = "kitchen"; }); drawn("other words on it", /other words/, (c, r) => { rec(r, "text").s = "Guaranteed"; }); drawn("its subject behind the words", /behind the words/, (c, r) => { rec(r, "obj").hull = [[c.box.x + 50, c.box.y + 20, 60]]; }); drawn("a small subject", /of the short side/, (c, r) => { rec(r, "obj").hull = [[540, 1300, 60]]; }); drawn("a picture that isn't allowed", /isn't allowed/, (c, r) => { rec(r, "obj").kind = "planet"; });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-cover-")), file = n => path.join(dir, n); for (const [n, v] of Object.entries({ script: f.script, timing: f.timing, shots: f.shots, good: spec, bad: { ...spec, words: "sit down and rest" } })) fs.writeFileSync(file(n + ".json"), JSON.stringify(v));
    const cover = name => { let code = 0; try { execFileSync(process.execPath, [path.join(KIT, "cover.mjs"), file("script.json"), file("timing.json"), file("shots.json"), "--spec", file(name + ".json"), "--out", file(name + ".jpg"), "--report", file(name + "-report.json")], { stdio: "ignore" }); } catch (e) { code = e.status; } return { code, made: fs.existsSync(file(name + ".jpg")), report: JSON.parse(fs.readFileSync(file(name + "-report.json"), "utf8")) }; };
    const x = cover("good"), y = cover("bad"); result(x.code === 0 && x.made && x.report.ok === true && /^[0-9a-f]{64}$/.test(x.report.sha256), "cover: the command makes a cover and a report", JSON.stringify(x)); result(y.code !== 0 && !y.made && y.report.ok === false && y.report.problems.length > 0, "cover: the command refuses a bad choice and leaves no cover", JSON.stringify(y)); fs.rmSync(dir, { recursive: true, force: true });
    { /* the cover command on a Short the builder really planned (tests/pops/b13-1), as the producer runs it: a spec of the
       * script's own words on a large subject passes, and a teaser the post writer made up is refused with a reason
       * (2026-12-16, first real run: S1 and S3 both stopped at the cover; the checks above only used hand-made specs) */
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kit-cover-real-")), at = n => path.join(tmp, n), saved = n => fileURLToPath(new URL(`./pops/b13-1/${n}.json`, import.meta.url)), run = (spec, tag, more = []) => { const sp = at(`spec-${tag}.json`), out = at(`b13-${tag}.jpg`), rep = at(`b13-${tag}.json`); fs.writeFileSync(sp, JSON.stringify(spec)); let code = 0, said = ""; try { said = execFileSync(process.execPath, [path.join(KIT, "cover.mjs"), saved("script"), saved("timing"), saved("shots"), "--spec", sp, "--out", out, "--report", rep, ...more], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { code = e.status; said = `${e.stdout}${e.stderr}`; } return { code, said, made: fs.existsSync(out), report: fs.existsSync(rep) ? JSON.parse(fs.readFileSync(rep, "utf8")) : null }; };
      const good = run({ format: "9:16", words: "lean mass", shot: "i" }, "good"), teaser = run({ format: "9:16", words: "Muscle or fat?", shot: "i" }, "teaser");
      result(good.code === 0 && good.made && teaser.code === 1 && !teaser.made && /PROBLEM words: they aren't in the script, in this order/.test(teaser.said), "cover: on a real Short's plan, the script's own words pass and a made-up teaser is refused", JSON.stringify([good.code, teaser.code, teaser.said.slice(0, 200)]));
      /* --fallback (the producer's cover step): the same refused teaser on the first shot becomes a cover of the script's own
       * words on another shot, held to every rule; the report keeps what was refused and what was used */
      // the words come only from the producer's list, which passed the post's cover rules (2026-12-16 review): the kit pairs them
      // with shots, tries the first tier before the second, and never makes up words of its own
      const words = (tag, w) => { const f = at(`words-${tag}.json`); fs.writeFileSync(f, JSON.stringify(w)); return ["--fallback", f]; };
      const fb = run({ format: "9:16", words: "Muscle or fat?", shot: "a" }, "fallback", words("one", { words: ["lean mass"], later: ["Muscle or fat"] })), used = fb.report?.fallback?.used;
      const again = used && run(used, "again");
      result(fb.code === 0 && fb.made && fb.report.ok === true && used?.shot !== "a" && fb.report.fallback.given_problems.some(x => /aren't in the script/.test(x)) && fb.report.fallback.given_problems.some(x => /first shot/.test(x)) && again?.code === 0,
        "cover: --fallback turns a refused teaser on the first shot into a cover of the script's own words that passes on its own", JSON.stringify([fb.code, fb.report?.fallback, fb.said.slice(0, 200)]));
      result(used?.words === "lean mass", "cover: --fallback uses the producer's first-tier words before the second", JSON.stringify(used));
      const second = run({ format: "9:16", words: "Muscle or fat?", shot: "a" }, "second", words("two", { words: [], later: ["lean mass"] }));
      result(second.code === 0 && second.report.fallback?.used?.words === "lean mass", "cover: --fallback falls back to the second tier when the first is empty", JSON.stringify([second.code, second.report.fallback?.used]));
      const empty = run({ format: "9:16", words: "Muscle or fat?", shot: "a" }, "empty", words("none", { words: [], later: [] }));
      result(empty.code === 1 && !empty.made && empty.report.problems.some(x => /no cover of the script's own words passed in 0 tries/.test(x)), "cover: --fallback with no allowed words makes no cover of its own", JSON.stringify([empty.code, empty.report.problems]));
      const none = run({ format: "9:16", words: "Muscle or fat?", shot: "a" }, "nofallback");
      result(none.code === 1 && !none.made && !none.report.fallback, "cover: without --fallback a refused cover is still refused", JSON.stringify([none.code])); fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  /* ---------- files: wrong frame rate, count, colour and metadata */
  if (runs("file", "finish")) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-faults-")), want = { W, H, N: 30 }, ff = args => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
    const draw = (name, o = {}) => {
      const f = path.join(dir, name + ".mp4"), raw = path.join(dir, "raw.mp4"), tags = o.range === "pc" ? "range=pc" : "range=tv";
      ff(["-f", "lavfi", "-i", `color=c=${o.color || "0x0a2c40"}:s=${W}x${H}:r=${o.fps || 60}`, "-frames:v", String(o.n || 30), "-vf", `format=yuv420p,setparams=${tags}:color_primaries=bt709:color_trc=bt709:colorspace=bt709`, "-c:v", "libx264", "-preset", "ultrafast", "-threads", "2", "-video_track_timescale", "15360", "-color_range", o.range || "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", raw]);
      ff(["-i", raw, "-c", "copy", "-map_metadata", "-1", "-video_track_timescale", "15360", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-empty_hdlr_name", "1", ...(o.sei ? [] : ["-bsf:v", "filter_units=remove_types=6"]), ...(o.meta ? ["-metadata", "title=private"] : []), f]); return f;
    };
    if (runs("file")) {
      const good = await checkVideo(draw("clean"), want); result(!good.length, "file: a clean file passes", good.join("; "));
      /* a spare box at the end of a clean file: the bare letters are chance, the letters with a version are a real tag */
      const boxed = (name, text) => { const f = path.join(dir, name + ".mp4"), body = Buffer.from(text, "latin1"), head = Buffer.alloc(8); head.writeUInt32BE(8 + body.length); head.write("free", 4, "latin1"); fs.writeFileSync(f, Buffer.concat([fs.readFileSync(path.join(dir, "clean.mp4")), head, body])); return f; };
      for (const [name, text, named] of [["the encoder's letters by chance", "\x07Lavf\x00\x91Lavc\xfe6x.Lavf6\x00", false], ["an encoder tag with its version", "Lavf60.16.100", true], ["a codec tag with its version", "\x00Lavc61.3.100 libx264", true], ["the short codec name a bit-exact encode leaves", "\x0cLavc libx264\x00", true], ["a tag that starts at the very end of one read and ends in the next", "\x00".repeat(65536 - 8 - 4 - (fs.statSync(path.join(dir, "clean.mp4")).size % 65536 || 65536) % 65536) + "Lavf60.16.100", true]]) { const got = await checkVideo(boxed(name.replace(/\W/g, "_"), text), want); result(got.some(x => /names its encoder/.test(x)) === named && (named || !got.length), `file: ${name} ${named ? "is refused" : "passes"}`, got.join("; ")); }
      for (const [name, o, re] of [["30 fps", { fps: 30 }, /60 fps/], ["a missing frame", { n: 29 }, /29 frames/], ["full-range colour", { range: "pc" }, /limited range/], ["a title tag", { meta: true }, /metadata/], ["encoder settings inside", { sei: true }, /encoder/]]) { const got = await checkVideo(draw(name.replace(/\W/g, "_"), o), want); result(got.some(x => re.test(x)), `file: ${name}`, got.join("; ")); }
      /* a 15-minute video in 77-frame batches. Each batch lasts 1283.33 ms, so any rounding adds up over 702 joins */
      const size = 64, encoder = startEncoder(path.join(dir, "seg.mp4"), size, size); for (let i = 0; i < 77; i++) await encoder.write(Buffer.alloc(size * size * 4, 40 + i)); await encoder.end();
      const list = joinList(Array(702).fill({ file: "seg.mp4", frames: 77 })), listFile = path.join(dir, "list.txt"), joined = path.join(dir, "joined.mp4");
      const joins = async text => { fs.writeFileSync(listFile, text); await join(listFile, joined); return checkVideo(joined, { W: size, H: size, N: 702 * 77 }); };
      const right = await joins(list), rounded = await joins(list.replace(/^duration.*\n/gm, "")); result(!right.length, "file: 702 joined batches keep exact frame times", right.join("; ")); result(rounded.some(x => /even/.test(x)), "file: joined without each batch's exact length", rounded.join("; "));
    }
    /* ---------- finish.mjs: sync, peak level, loudness and an unchanged picture. The sound is made-up noise in 5 s of video */
    if (runs("finish")) {
      const n = 300 * 800, noise = new Float32Array(n); for (let i = 0, v = 0, s = 7; i < n; i++) { s = (s * 16807) % 2147483647; v += 0.12 * (s / 1073741824 - 1 - v); noise[i] = v * (0.7 + 0.3 * Math.sin(i / 9000)); }
      const wav = (name, gain, change = v => v) => { const b = Buffer.alloc(44 + n * 4), f = path.join(dir, name + ".wav"); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40); for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, change(noise[i] * gain, i))); for (const c of [0, 2]) b.writeInt16LE(Math.round(v * 32767), 44 + i * 4 + c); } fs.writeFileSync(f, b); return f; };
      const first = await levels(wav("first", 1)), gain = 10 ** ((-14 - first.lufs) / 20), mix = wav("mix", gain), video = draw("picture", { n: 300 }), tone = amp => (v, i) => (i > 96000 && i < 97200 ? amp * Math.sin(i / 8) : v);
      const finish = (audio, out) => { let code = 0; const rep = path.join(dir, out + ".json"); try { execFileSync(process.execPath, [path.join(KIT, "finish.mjs"), "--video", video, "--audio", audio, "--out", path.join(dir, out + ".mp4"), "--report", rep], { stdio: "ignore" }); } catch (e) { code = e.status; } return { code, made: fs.existsSync(path.join(dir, out + ".mp4")), report: JSON.parse(fs.readFileSync(rep, "utf8")) }; };
      const good = finish(mix, "good"), final = path.join(dir, "good.mp4"); result(good.code === 0 && good.made && good.report.ok && good.report.truePeak <= -1.5, "finish: a good mix passes", JSON.stringify(good.report));
      const loud = finish(wav("loud", gain, tone(10 ** (-2.1 / 20))), "loud"); result(loud.code !== 0 && !loud.made && loud.report.truePeak > -1.5 && loud.report.truePeak < -0.9 && loud.report.problems.some(x => /-1.5 dBTP/.test(x)), "finish: a peak between -1.5 and -1 dBTP, which the old limit let through", JSON.stringify(loud.report));
      const quiet = await levels(wav("quiet", gain * 0.7)); result(quiet.problems.some(x => /LUFS/.test(x)), "finish: sound that's 3 LU too quiet", JSON.stringify(quiet));
      const early = wav("early", gain, (v, i) => (i + 144 < n ? noise[i + 144] * gain : 0)), late = wav("late", gain, (v, i) => (i >= 2000 ? noise[i - 2000] * gain : 0)), other = wav("other", gain, (v, i) => noise[n - 1 - i] * gain);
      for (const [name, f] of [["3 ms early", early], ["42 ms late", late], ["from another mix", other]]) { const got = await lineUp(mix, f); result(got.problems.length > 0, `finish: sound that's ${name}`, JSON.stringify(got)); }
      const same = await lineUp(mix, final); result(!same.problems.length && Math.abs(same.offsetMs) < 0.2, "finish: the finished file's own sound lines up", JSON.stringify(same));
      result(!(await samePicture(final, video)).length, "finish: an unchanged picture passes"); result((await samePicture(final, draw("changed", { n: 300, color: "0x0a3c60" }))).length === 1, "finish: a picture that changed colour");
      const again = finish(mix, "good"); result(again.code !== 0 && again.report.problems.some(x => /already exists/.test(x)), "finish: a finished file is never replaced");
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
