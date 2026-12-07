// Proves that batch sizes don't change the result, and that a stopped job resumes safely. Takes a few minutes.
//   node tests/batches.mjs <work folder> [workers]
import { spawn } from "node:child_process"; import { createHash } from "node:crypto"; import fs from "node:fs"; import path from "node:path";
import { KIT } from "../lib/browser.mjs"; import { run } from "../lib/media.mjs";
import { GALLERIES } from "./gallery.mjs";

const dir = path.resolve(process.argv[2] || "batches-test"), workers = process.argv[3] || "4"; let bad = 0;
const result = (ok, name, why = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name} ${why}`); };
fs.rmSync(path.join(dir, "job"), { recursive: true, force: true }); fs.mkdirSync(path.join(dir, "job"), { recursive: true });
const recent = path.join(dir, "recent.json"); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(recent, "[]");   // a first video: no earlier ones
const files = GALLERIES.fast(), job = ["script", "timing", "shots"].map(n => { const f = path.join(dir, "job", n + ".json"); fs.writeFileSync(f, JSON.stringify(files[n])); return f; });
const render = (name, batch, stopAfter = 0) => new Promise(done => {
  const out = path.join(dir, name + ".mp4"), p = spawn(process.execPath, [path.join(KIT, "render.mjs"), ...job, "--recent", recent, "--out", out, "--hits", out + ".hits.json", "--report", out + ".json", "--workers", workers, "--batch", String(batch)], { stdio: ["ignore", "pipe", "inherit"] });
  if (stopAfter) { const t = setInterval(() => { const w = fs.readdirSync(dir).find(f => f.startsWith(name + ".mp4.work-")); if (w && fs.readdirSync(path.join(dir, w)).filter(f => /^seg_\d+\.json$/.test(f)).length >= stopAfter) { clearInterval(t); p.kill(); } }, 100); p.on("close", () => clearInterval(t)); }
  p.on("close", code => done({ code, out, report: fs.existsSync(out + ".json") ? JSON.parse(fs.readFileSync(out + ".json", "utf8")) : {} }));
});
const decoded = f => run("ffmpeg", ["-v", "error", "-i", f, "-map", "0:v:0", "-f", "framemd5", "-"]).then(s => s.split("\n").filter(l => l && !l.startsWith("#")).map(l => l.split(",").slice(1, 4).map(x => x.trim()).join()));

const A = await render("a", 120), B = await render("b", 77);
result(A.code === 0 && B.code === 0, "both batch sizes render");
result(A.report.framesDigest && A.report.framesDigest === B.report.framesDigest, "every drawn frame is identical (120 and 77 frames a batch)", String(A.report.framesDigest).slice(0, 16));
const [da, db] = A.code || B.code ? [[], [0]] : [await decoded(A.out), await decoded(B.out)]; result(da.length === db.length && da.length === A.report.frames && da.join("|") === db.join("|"), "both files have the same frame times", `${da.length} frames`);
const hits = x => (fs.existsSync(x.out + ".hits.json") ? fs.readFileSync(x.out + ".hits.json", "utf8") : ""); result(hits(A) && hits(A) === hits(B), "the hits are the same");
result(!fs.readdirSync(dir).some(f => f.includes(".work-")), "no work folders or frames are left");

await render("c", 120, 2); const work = fs.readdirSync(dir).find(f => f.startsWith("c.mp4.work-")), seg = work && path.join(dir, work, "seg_0000.mp4"), before = seg && createHash("sha256").update(fs.readFileSync(seg)).digest("hex");
result(!!work && !fs.existsSync(path.join(dir, "c.mp4")), "a stopped job leaves finished batches and no video");
if (work) { const d = fs.readFileSync(path.join(dir, work, "seg_0001.mp4")); d[Math.floor(d.length / 2)] ^= 255; fs.writeFileSync(path.join(dir, work, "seg_0001.mp4"), d); }   // damage one finished batch
const C = await render("c", 120); result(C.code === 0 && C.report.framesDigest === A.report.framesDigest, "the resumed video has the same frames"); result(C.report.batchesReused >= 1 && !!before, `it kept ${C.report.batchesReused} finished batches and made the damaged one again`);
result(C.report.sha256 === A.report.sha256, "the resumed file has exactly the same bytes as the first");
console.log(bad ? `\n${bad} FAILED` : "\nall passed"); process.exit(bad ? 1 : 0);
