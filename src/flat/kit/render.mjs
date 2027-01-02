// node src/flat/kit/render.mjs script.json timing.json shots.json --out silent.mp4 --hits hits.json --report kit.json [--workers 4] [--batch 240]
// Checks everything first, then renders in batches: draw, check, encode, check the segment, delete only that batch's frames.
// Each batch draws the last 4 frames of the one before again. They must be identical, and the pop check runs across the join.
// Finished batches are kept, so a stopped job carries on from there. Exits 0 only on success.
import { spawnSync } from "node:child_process"; import { createHash } from "node:crypto"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { KIT, PAGES, REPO, openKit } from "./lib/browser.mjs";
import { contrast } from "./lib/checks.mjs";
import { filmProblems, measure, paletteOf, paletteProblems } from "./lib/film.mjs";
import { ENCODE, brief, checkVideo, join, joinList, run, sha256, startEncoder } from "./lib/media.mjs";
import { habit, placeShares } from "./lib/plan.mjs";
import { framesChecked, unlisted } from "./lib/onscreen.mjs";
import { PopScan, flatProblems, makeGrid, wholeVideo, wordProblems, wordTrouble, worstContrast } from "./lib/pixels.mjs";
import { say, validate } from "./validate.mjs";
import { splitLook } from "./lib/look.mjs";

/* evidence for later: the first frame the glow check refuses is kept as a PNG beside the report (never changes the result) */
let glowKept = false; const glowFrame = (buf, i, W, H) => { if (glowKept) return; glowKept = true; try { const out = path.join(path.dirname(path.resolve(opt.report)), `pixel-glow-frame-${i}.png`); fs.mkdirSync(path.dirname(out), { recursive: true }); spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-i", "-", "-frames:v", "1", out], { input: buf, timeout: 30000, killSignal: "SIGKILL" }); } catch {} };
const SHARED = 4, TRIES = 3, STALL_MS = 120_000;   // the flat-look check reads every 12th settled frame: a scene change magnifies a place for a moment            // a frame gets one try and at most two more
const args = process.argv.slice(2), opt = { workers: 4, batch: 240 }, files = [];
const usage = () => { console.error("use: render.mjs script.json timing.json shots.json --out silent.mp4 --hits hits.json --report kit.json --recent recent.json [--workers 4] [--batch 240] [--look warn]"); process.exit(2); };
for (let i = 0; i < args.length; i++) { if (args[i].startsWith("--")) { const k = args[i].slice(2); if (!["out", "hits", "report", "workers", "batch", "recent", "look", "cinematic"].includes(k) || args[i + 1] === undefined) usage(); opt[k] = args[++i]; } else files.push(args[i]); }
opt.workers = Number(opt.workers); opt.batch = Number(opt.batch);
opt.look ??= "block"; if (!["warn", "block"].includes(opt.look)) usage();
if (files.length !== 3 || !opt.out || !opt.hits || !opt.report || !(opt.workers >= 1 && opt.workers <= 8) || !(Number.isInteger(opt.batch) && opt.batch >= 30 && opt.batch <= 600)) usage();

const t0 = Date.now(), secs = () => +((Date.now() - t0) / 1000).toFixed(1), report = { ok: false, problems: [], warnings: [] };
/* --look warn: a look-only finding (lib/look.mjs) is kept in report.warnings, and only the rest refuse */
const keep = list => { const { warnings, problems } = splitLook(list, opt.look); for (const w of warnings) if (!report.warnings.includes(w) && report.warnings.length < 60) report.warnings.push(w); return problems; };
const atomic = (f, data) => { fs.writeFileSync(f + ".part", data); fs.renameSync(f + ".part", f); };
const finish = code => { report.seconds = secs(); fs.mkdirSync(path.dirname(path.resolve(opt.report)), { recursive: true }); atomic(opt.report, JSON.stringify(report, null, 1)); process.exit(code); };
const fail = (msg, list = []) => { console.error("FAILED " + msg); for (const p of list.slice(0, 30)) console.error("PROBLEM " + p); report.failed = msg; report.problems = list; finish(1); };
let kit = null, encoder = null; const textBoxes = new Map();   // each glow-checked frame's text, which the glow check leaves out

try {
  for (const f of [opt.out, opt.hits]) { fs.mkdirSync(path.dirname(path.resolve(f)), { recursive: true }); fs.rmSync(f, { force: true }); }   // an old result never looks like a new one
  const { problems, warnings: before, plan, info, hits, onscreen, frames: drawing, recentSkipped } = await validate(files, { workers: Math.min(opt.workers, 4), recent: opt.recent, look: opt.look }); if (problems.length) fail("the checks before rendering", problems); keep(before ?? []);
  report.notes = plan.notes; report.places = placeShares(plan); report.habit = habit(plan); report.recentSkipped = recentSkipped; report.frames = plan.N; report.format = plan.format; report.checkSeconds = secs(); console.log(`checked ${plan.shots.length} shots and ${plan.N} frames in ${secs()} s`);

  /* the work folder's name is made from everything that decides the picture, so old work is never mixed in */
  const key = createHash("sha256"); key.update(JSON.stringify([plan, ENCODE, SHARED, opt.batch]));
  for (const f of PAGES.map(n => path.join(KIT, `page/${n}.js`)).concat(path.join(KIT, "assets/Montserrat.ttf"), path.join(REPO, "brand/logo-horizontal-white.png"))) key.update(fs.readFileSync(f));
  let v3, source;
  if (opt.cinematic !== undefined) {
    if (opt.cinematic !== "v3" || plan.W !== 1920 || plan.H !== 1080) fail("invalid cinematic mode");
    v3 = await import("../../../style-tests/experiments/generated.mjs");
    source = v3.player();
    const eligible = plan.shots.map(v3.setting).filter(Boolean).length;
    if (!eligible) fail("no eligible V3 sets");
    key.update(source).update(String(v3.setting)).update(String(v3.spokenPlan)).update(String(v3.installV3));
    report.cinematic = { renderer: "v3", eligible };
  }
  const id = key.digest("hex"), work = `${path.resolve(opt.out)}.work-${id.slice(0, 12)}`, size = plan.W * plan.H * 4, grid = makeGrid(plan.W, plan.H); fs.mkdirSync(work, { recursive: true });
  const newFrame = (b, i) => path.join(work, `b${b}_f${String(i).padStart(6, "0")}.new`), frameFile = (b, i) => path.join(work, `b${b}_f${String(i).padStart(6, "0")}.rgba`), seg = (b, ext) => path.join(work, `seg_${String(b).padStart(4, "0")}.${ext}`);
  const batches = []; for (let s = 0; s < plan.N; s += opt.batch) batches.push({ b: batches.length, from: s, to: Math.min(plan.N, s + opt.batch), draw: Math.max(0, s - SHARED) });
  if (batches.length > 1 && batches.at(-1).to - batches.at(-1).from < 8) { const x = batches.pop(); batches.at(-1).to = x.to; }          // never a tiny last batch

  let lastFrame = Date.now(), peak = 0, peakDisk = 0, lowDisk = Infinity, low = { ratio: 99, need: 1 }, words = { busy: 0, limit: 255 }, stamp = 0, retries = 0, drawn = 0; const t1 = Date.now();
  const alarm = setInterval(() => {
    peak = Math.max(peak, os.totalmem() - os.freemem());
    if (Date.now() - lastFrame > STALL_MS) { console.error("STALLED: nothing has finished for 2 minutes"); report.failed = "stalled"; finish(3); }
  }, 2000);
  const post = new Map();
  kit = await openKit({ cinematic: !!v3, onFrame: async (q, body) => {
    const i = Number(q.get("i")), b = Number(q.get("b")); if (body.length !== size) throw new Error("wrong frame size");
    const f = newFrame(b, i); await fs.promises.writeFile(f + ".part", body); await fs.promises.rename(f + ".part", f); post.set(`${b}/${i}`, true);
  } });
  const newPage = async () => { const p = await kit.page(); if (v3) await v3.installV3(p, plan, kit, source); else await p.evaluate(q => K.open(q), plan); return p; };
  const pages = Array(opt.workers).fill(null), uses = Array(opt.workers).fill(0);

  async function draw({ b, to, draw: from }) {
    const todo = []; for (let i = from; i < to; i++) { let have = false; try { have = fs.statSync(frameFile(b, i)).size === size; } catch { /* not drawn yet */ } if (!have) todo.push(i); }
    const disk = fs.statfsSync(work), free = disk.bavail * disk.bsize; lowDisk = Math.min(lowDisk, free); if (free < todo.length * size + 1.5e9) throw new Error("not enough free disk for the next batch");
    await Promise.all(pages.map(async (_, w) => {
      while (todo.length) {
        const i = todo.shift();
        for (let n = 1; ; n++) {
          try {
            if (!pages[w] || uses[w] > 900) { await pages[w]?.context().close(); pages[w] = await newPage(); uses[w] = 0; }          // a fresh page now and then keeps memory flat
            const c = await Promise.race([pages[w].evaluate(([i, u, s]) => K.send(i, u, s), [i, `${kit.frameUrl}?b=${b}`, true]), new Promise((_, no) => setTimeout(() => no(new Error("a frame took over 60 s")), 60_000).unref())]);
            if (!post.delete(`${b}/${i}`)) throw new Error("a frame wasn't saved");
            const missing = unlisted(onscreen, c.words, i); if (missing) throw Object.assign(new Error("words that aren't in the list"), { list: [`onscreen: frame ${i} draws ${missing} words or phrases that aren't in the list`] });   // every painted frame is checked, not only the dry run
            const wrong = keep(wordProblems(c.seen, contrast).map(q => `${q.id}: ${q.msg} at ${(i / 60).toFixed(2)} s`)); if (wrong.length) throw Object.assign(new Error("words that can't be read"), { list: wrong });   // before the frame is kept, so a resumed render can't skip this
            fs.renameSync(newFrame(b, i), frameFile(b, i)); if (i % 12 === 0) textBoxes.set(i, c.boxes || []); const x = worstContrast(c.seen, contrast); if (x.ratio / x.need < low.ratio / low.need) low = { ...x, frame: i }; const w2 = wordTrouble(c.seen); if (w2.busy > words.busy) Object.assign(words, { busy: w2.busy, busyAt: i }); if (w2.limit < words.limit) Object.assign(words, { limit: w2.limit, limitAt: i });
            break;
          } catch (e) { if (e.list) throw e; retries++; await pages[w]?.context().close().catch(() => {}); pages[w] = null; if (n >= TRIES) throw new Error(`frame ${i} failed ${TRIES} times: ${brief(e)}`); }
        }
        uses[w]++; drawn++; lastFrame = Date.now();
      }
    }));
  }
  async function pack({ b, from, to, draw: start }) {                                  // check, encode, check the segment, then delete this batch's own frames
    const scan = new PopScan(grid, i => info.joins.some(j => i / 60 >= j.t0 - 0.05 && i / 60 <= j.t1 - 0.02)), flat = [], hashes = [], tmp = seg(b, "part.mp4"); encoder = startEncoder(tmp, plan.W, plan.H); let bytes = 0, head = null;
    for (let i = start; i < to; i++) {
      const buf = await fs.promises.readFile(frameFile(b, i)); if (buf.length !== size) throw new Error("a saved frame is the wrong size"); bytes += buf.length;
      hashes.push([i, createHash("sha256").update(buf).digest("hex")]); scan.push(i, buf); if (i >= from && i % 12 === 0 && !info.joins.some(j => i / 60 >= j.t0 - 0.05 && i / 60 <= j.t1 + 0.05)) for (const q of flatProblems(buf, plan.W, plan.H, textBoxes.get(i))) { flat.push({ ...q, first: i, frames: 1 }); if (q.id === "pixel-glow") glowFrame(buf, i, plan.W, plan.H); } textBoxes.delete(i); if (i === from) head = buf; if (i >= from) await encoder.write(buf); lastFrame = Date.now();
    }
    await encoder.end(); encoder = null; const pops = keep(scan.problems.map(say)), flats = keep(flat.map(say)), looked = report.warnings.slice(); if (pops.length) throw Object.assign(new Error("a pop"), { list: pops }); if (flats.length) throw Object.assign(new Error("not flat"), { list: flats });
    const bad = await checkVideo(tmp, { W: plan.W, H: plan.H, N: to - from, segment: true }); lastFrame = Date.now();
    const back = await run("ffmpeg", ["-v", "error", "-i", tmp, "-frames:v", "1", "-vf", "scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=rgba", "-f", "rawvideo", "-"], { raw: true });   // the colours must survive
    let d = 0, n = 0; for (let p = 0; p < size; p += 4 * 97, n++) d += Math.abs(back[p] - head[p]) + Math.abs(back[p + 1] - head[p + 1]) + Math.abs(back[p + 2] - head[p + 2]); if (!(d / (3 * n) < 2.5)) bad.push("its colours changed");
    if (bad.length) throw Object.assign(new Error(`segment ${b}`), { list: bad });
    fs.renameSync(tmp, seg(b, "mp4")); const thumbs = scan.thumbs.slice(from - start); atomic(seg(b, "thumbs"), Buffer.concat(thumbs.map(t => Buffer.from(t.buffer, t.byteOffset, t.byteLength)))); atomic(seg(b, "looks"), Buffer.concat(scan.looks.filter(([i]) => i >= from).map(([, l]) => Buffer.from(l))));
    const meta = { id, from, to, shared: hashes.slice(0, from - start), hashes: hashes.slice(from - start), sha: await sha256(seg(b, "mp4")), thumbs: await sha256(seg(b, "thumbs")), looks: await sha256(seg(b, "looks")), audited: to - from, contrast: low, words: { ...words }, warnings: looked };
    peakDisk = Math.max(peakDisk, fs.readdirSync(work).reduce((s, f) => { try { return s + fs.statSync(path.join(work, f)).size; } catch { return s; } }, 0));
    atomic(seg(b, "json"), JSON.stringify(meta)); for (let i = start; i < to; i++) fs.rmSync(frameFile(b, i), { force: true });
    if (secs() - stamp > 30 || to === plan.N) { stamp = secs(); console.log(`${to} of ${plan.N} frames (${(drawn / ((Date.now() - t1) / 1000)).toFixed(1)} per second)`); }
  }
  const finished = async ({ b, from, to }) => { try { const m = JSON.parse(fs.readFileSync(seg(b, "json"), "utf8")); if (m.id !== id || m.from !== from || m.to !== to || m.sha !== await sha256(seg(b, "mp4")) || m.thumbs !== await sha256(seg(b, "thumbs")) || m.looks !== await sha256(seg(b, "looks"))) return false; if (m.contrast && m.contrast.ratio / m.contrast.need < low.ratio / low.need) low = m.contrast; if (m.words.busy > words.busy) Object.assign(words, { busy: m.words.busy, busyAt: m.words.busyAt }); if (m.words.limit < words.limit) Object.assign(words, { limit: m.words.limit, limitAt: m.words.limitAt }); return true; } catch { return false; } };

  let packing = Promise.resolve(), reused = 0;                                         // one batch is packed while the next is drawn
  for (const x of batches) { if (await finished(x)) { reused++; lastFrame = Date.now(); continue; } await draw(x); await packing; packing = pack(x); packing.catch(() => {}); }
  await packing; const errors = kit.errors.slice(); await kit.close(); kit = null; if (errors.length) throw new Error("page error: " + brief(errors[0]));
  report.renderSeconds = +((Date.now() - t1) / 1000).toFixed(1);

  /* joins, whole-video checks and one digest of every frame, which doesn't depend on the batch size */
  const metas = batches.map(x => JSON.parse(fs.readFileSync(seg(x.b, "json"), "utf8"))), all = createHash("sha256"), bad = [], per = grid.n * 2, thumbs = [], looks = []; let next = 0;
  metas.forEach((m, b) => {
    if (b) for (const [i, h] of m.shared) { const p = metas[b - 1].hashes.find(q => q[0] === i); if (!p || p[1] !== h) bad.push(`frame ${i} was drawn differently in the next batch`); }
    for (const [i, h] of m.hashes) { if (i !== next++) bad.push("frames are missing or out of order"); all.update(h); }
    const t = fs.readFileSync(seg(b, "thumbs")); for (let o = 0; o < t.length; o += per) thumbs.push(new Uint16Array(t.buffer.slice(t.byteOffset + o, t.byteOffset + o + per)));
    const q = fs.readFileSync(seg(b, "looks")); for (let o = 0; o < q.length; o += grid.n * 4) looks.push(q.subarray(o, o + grid.n * 4));
  });
  if (next !== plan.N || thumbs.length !== plan.N) bad.push("the number of frames is wrong");
  report.words = { busiest: +words.busy.toFixed(1), dimmestLimit: +words.limit.toFixed(0) };
  const counted = framesChecked(plan.N, { "drawing checks": drawing, "pixel checks": thumbs.length, "word checks": metas.reduce((s, m) => s + m.audited, 0) }); report.checked_frames = counted.checked; bad.push(...counted.problems);
  const film = measure(looks, grid); report.film = film; bad.push(...filmProblems(film).map(say));
  const placeAt = f => { const t = f / 60; if (info.joins.some(j => t >= j.t0 - 0.05 && t <= j.t1 + 0.05)) return null; return info.visits.filter(v => v.t0 <= t + 1e-6).at(-1)?.name ?? null; };
  const palette = paletteOf(looks, grid, placeAt); report.palette = palette; bad.push(...paletteProblems(palette).map(say));
  const whole = wholeVideo(thumbs, grid, { loop: plan.loop }); bad.push(...whole.problems.map(say));
  for (const m of metas) keep(Array.isArray(m.warnings) ? m.warnings : []);   // a reused batch's own look warnings too
  const refused = keep(bad); if (refused.length) fail("the checks after rendering", refused);
  for (const w of report.warnings) console.error("WARN " + w);

  fs.writeFileSync(path.join(work, "list.txt"), joinList(batches.map(x => ({ file: path.basename(seg(x.b, "mp4")), frames: x.to - x.from }))));
  const made = path.join(work, "joined.mp4"); await join(path.join(work, "list.txt"), made);
  const fileBad = await checkVideo(made, { W: plan.W, H: plan.H, N: plan.N }); if (fileBad.length) fail("the joined file", fileBad);
  clearInterval(alarm); fs.renameSync(made, opt.out); atomic(opt.hits, JSON.stringify(hits)); fs.rmSync(work, { recursive: true, force: true });
  Object.assign(report, { ok: true, onscreen, sha256: await sha256(opt.out), framesDigest: all.digest("hex"), bytes: fs.statSync(opt.out).size, batches: batches.length, batchSize: opt.batch, sharedFrames: SHARED, batchesReused: reused, workers: opt.workers, framesDrawn: drawn, framesPerSecond: +(drawn / report.renderSeconds).toFixed(2), retries, peakWorkFolderGB: +(peakDisk / 1e9).toFixed(2), lowestFreeDiskGB: +(lowDisk / 1e9).toFixed(1), peakSystemMemoryGB: +(peak / 1e9).toFixed(1), nodeMemoryGB: +(process.resourceUsage().maxRSS / 1e6).toFixed(2), longestDullSeconds: whole.longestDull, lowestContrast: low.frame === undefined ? null : +low.ratio.toFixed(2), hits: hits.length });
  console.log(`ok: ${plan.N} frames in ${secs()} s, ${report.framesPerSecond} frames per second, ${(report.bytes / 1e6).toFixed(1)} MB`); finish(0);
} catch (e) {
  encoder?.kill(); await kit?.close().catch(() => {}); fail(brief(e), e.list || []);
}
