// node src/flat/kit/tests/pops-replay.mjs [filter] [--keep <dir>]
// Renders, in full and one after another, the saved Short plans that the render's pixel check once refused
// (tests/pops/<name>/: script.json, timing.json, shots.json, and why.txt with the refusal it once got).
// A plan passes when render.mjs exits 0, or, when the folder has expect.txt, when the render's problems are exactly the
// lines of expect.txt: a plan the builder no longer makes, whose only refusal is a look check of the whole video that
// the validator now makes before any frame is rendered (docs/FLAT-BUILDER.md, Colours). Any pixel problem fails.
// About 2 to 4 minutes a plan, so this is run by hand before a kit change goes for review; it isn't part of the quick
// selftest. Exits 0 only when every plan passed.
import { spawnSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), POPS = path.join(here, "pops"), args = process.argv.slice(2);
const at = args.indexOf("--keep"), keep = at >= 0 ? path.resolve(args[at + 1] || "") : null, filter = args.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1));
if (at >= 0 && !args[at + 1]) { console.error("use: pops-replay.mjs [filter] [--keep <dir>]"); process.exit(2); }
const names = fs.readdirSync(POPS).filter(n => fs.existsSync(path.join(POPS, n, "shots.json")) && (!filter || n.includes(filter))).sort();
if (!names.length) { console.error("no saved plan matches"); process.exit(2); }
const root = keep || fs.mkdtempSync(path.join(os.tmpdir(), "pops-")); fs.mkdirSync(root, { recursive: true });
let bad = 0;
for (const n of names) {
  const src = path.join(POPS, n), out = path.join(root, n); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "recent.json"), "[]");
  const t0 = Date.now(), r = spawnSync(process.execPath, [path.join(here, "..", "render.mjs"), path.join(src, "script.json"), path.join(src, "timing.json"), path.join(src, "shots.json"),
    "--out", path.join(out, "silent.mp4"), "--hits", path.join(out, "hits.json"), "--report", path.join(out, "kit.json"), "--recent", path.join(out, "recent.json")], { encoding: "utf8", maxBuffer: 64 << 20 });
  const secs = Math.round((Date.now() - t0) / 1000), lines = ((r.stdout || "") + "\n" + (r.stderr || "")).split("\n");
  const expectFile = path.join(src, "expect.txt"), expect = fs.existsSync(expectFile) ? fs.readFileSync(expectFile, "utf8").split(/\r?\n/).filter(Boolean) : null;
  const got = fs.existsSync(path.join(out, "kit.json")) ? JSON.parse(fs.readFileSync(path.join(out, "kit.json"), "utf8")).problems ?? [] : null;
  const ok = expect ? r.status !== 0 && !!got && JSON.stringify([...got].sort()) === JSON.stringify([...expect].sort()) : r.status === 0;
  if (!ok) bad++;
  console.log(`${ok ? "ok    " : "FAILED"} ${n} (${secs} s)${ok ? (expect ? ": refused as expected, by " + expect.map(x => x.split(":")[0]).join(", ") : "") : ": " + (lines.filter(l => l.startsWith("PROBLEM ") || l.startsWith("FAILED ")).slice(0, 4).join("; ") || "exit " + r.status)}`);
  if (!keep) fs.rmSync(out, { recursive: true, force: true });
}
if (!keep) fs.rmSync(root, { recursive: true, force: true });
console.log(bad ? `${bad} of ${names.length} saved plans failed` : `all ${names.length} saved plans passed`);
process.exit(bad ? 1 : 0);
