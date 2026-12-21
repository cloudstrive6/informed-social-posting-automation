/**
 * The one fix round on a finished piece, with the real kit finish (src/flat/kit/finish.mjs) and real files
 * (2026-12-17, run 49955095501: a fix round re-rendered a finished Short in place, and its finish could never write over
 * the earlier final, so the piece was lost). No AI, no network and nothing paid: a 1 s picture and noise are made here.
 *
 *   npx tsx scripts/flat-fixround-selftest.ts             the tests
 *   npx tsx scripts/flat-fixround-selftest.ts --revert    proves the test catches the old fault: the fix round's finish
 *                                                         runs without the kept copy, and must fail
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearFinals, dropKept, hasKept, keepFinished, restoreKept } from "../src/flat/kept.js";
import { Piece } from "../src/flat/state.js";
import { commands, exec } from "../src/flat/tools.js";
import { topic } from "./flat-make-fixtures.js";

const { levels } = (await import(new URL("../src/flat/kit/finish.mjs", import.meta.url).href)) as { levels: (file: string) => Promise<{ lufs: number }> };
const REVERT = process.argv.includes("--revert");
const dir = mkdtempSync(join(tmpdir(), "flat-fixround-")), ff = (args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
let failed = 0, passed = 0;
async function test(name: string, run: () => Promise<void> | void) {
  try { await run(); passed++; console.log(`ok ${name}`); } catch (e) { failed++; console.log(`TEST FAILED: ${name}\n  ${(e as Error).message.split("\n").slice(0, 6).join("\n  ")}`); }
}

/** A clean 1080x1920, 60 fps, BT.709 picture of n frames, as the kit's own file tests draw it. */
function picture(file: string, color: string, n = 60) {
  const raw = join(dir, "raw.mp4");
  ff(["-f", "lavfi", "-i", `color=c=${color}:s=1080x1920:r=60`, "-frames:v", String(n), "-vf", "format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709", "-c:v", "libx264", "-preset", "ultrafast", "-threads", "2", "-video_track_timescale", "15360", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", raw]);
  ff(["-i", raw, "-c", "copy", "-map_metadata", "-1", "-video_track_timescale", "15360", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-empty_hdlr_name", "1", "-bsf:v", "filter_units=remove_types=6", file]);
}
/** 48 kHz stereo noise of exactly n frames (800 samples a frame), at -14 LUFS. */
const noise = (n: number, seed: number) => { const out = new Float32Array(n * 800); for (let i = 0, v = 0, s = seed; i < out.length; i++) { s = (s * 16807) % 2147483647; v += 0.12 * (s / 1073741824 - 1 - v); out[i] = v * (0.7 + 0.3 * Math.sin(i / 9000)); } return out; };
function wav(file: string, x: Float32Array, gain: number) {
  const b = Buffer.alloc(44 + x.length * 4); b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 4, 40);
  for (let i = 0; i < x.length; i++) { const v = Math.round(Math.max(-1, Math.min(1, x[i] * gain)) * 32767); b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); }
  writeFileSync(file, b);
}
async function mix(file: string, seed: number) { const x = noise(120, seed); wav(file, x, 1); const got = await levels(file); wav(file, x, 10 ** ((-14 - got.lufs) / 20)); }

const sha = (p: Piece, f: string) => p.sha(f);
await test("fix round: the real kit finish writes the fix round's own final on a piece whose final exists, and the kept set stays whole", async () => {
  const p = Piece.create(join(dir, "pieces"), { date: "2026-12-17", piece: "S1", kind: "short", mode: "real", topic: structuredClone(topic) as any });
  picture(p.path("silent.mp4"), "0x0a2c40", 120); await mix(p.path("mix.wav"), 7);
  await commands.finish(exec, p);
  const first = { video: sha(p, p.video), report: readFileSync(p.path("finish.json"), "utf8"), silent: sha(p, "silent.mp4"), mix: sha(p, "mix.wav") };
  assert.ok(first.video, "the first final was made");
  writeFileSync(p.path(p.cover), "a cover"); p.state.steps = { finish: { in: "x", out: { [p.video]: first.video! }, at: "t" } }; p.save();
  // the fix round: the finished set is kept, then a new picture and mix are made in the piece's own folder
  if (!REVERT) keepFinished(p);
  assert.equal(p.has(p.video), REVERT, "the working final is taken out only by keeping it");
  picture(p.path("silent.mp4"), "0x0a3c60", 120); await mix(p.path("mix.wav"), 11);
  await commands.finish(exec, p);                      // throws "the final file already exists" without the kept copy
  const second = sha(p, p.video);
  assert.ok(second && second !== first.video, "the fix round's finish wrote a final of its own");
  assert.equal(sha(p, `kept/${p.video}`), first.video, "the kept final's bytes never changed");
  assert.equal(readFileSync(p.path("kept/finish.json"), "utf8"), first.report);
  // a fix round that fails afterwards puts the whole finished set back, consistent with its step records
  restoreKept(p);
  assert.deepEqual([sha(p, p.video), sha(p, "silent.mp4"), sha(p, "mix.wav"), readFileSync(p.path("finish.json"), "utf8"), readFileSync(p.path(p.cover), "utf8")], [first.video, first.silent, first.mix, first.report, "a cover"]);
  assert.equal(p.state.steps.finish.out[p.video], first.video);
  dropKept(p); assert.equal(hasKept(p), false);
});
await test("fix round: a final is never taken out unless it is kept, and a set is never kept twice", () => {
  const p = Piece.create(join(dir, "pieces2"), { date: "2026-12-17", piece: "S1", kind: "short", mode: "real", topic: structuredClone(topic) as any });
  writeFileSync(p.path("silent.mp4"), "x"); mkdirSync(p.path("final"), { recursive: true }); writeFileSync(p.path(p.cover), "c");
  assert.throws(() => clearFinals(p), /would be lost/);
  keepFinished(p); assert.throws(() => keepFinished(p), /already kept/);
  assert.equal(readFileSync(p.path(`kept/${p.cover}`), "utf8"), "c");
});
await test("fix round: when the kept set comes back, the fix round's own logs and reports stay readable, and never join a set", () => {
  // 2026-12-20: a fix round's final hear check failed; putting the kept set back removed the report that said what it heard
  const p = Piece.create(join(dir, "pieces3"), { date: "2026-12-17", piece: "S1", kind: "short", mode: "real", topic: structuredClone(topic) as any });
  mkdirSync(p.path("logs"), { recursive: true }); mkdirSync(p.path("final"), { recursive: true });
  writeFileSync(p.path("heard.json"), JSON.stringify({ ok: true, problems: [] })); writeFileSync(p.path("logs/hear.txt"), "first run");
  writeFileSync(p.path(p.video), "first final"); writeFileSync(p.path(p.cover), "c");
  keepFinished(p);
  writeFileSync(p.path("heard.json"), JSON.stringify({ ok: false, problems: ["chunk 2: a code"] })); writeFileSync(p.path("logs/hear.txt"), "fix round"); writeFileSync(p.path("mix.wav"), "sound");
  restoreKept(p);
  assert.deepEqual(JSON.parse(readFileSync(p.path("heard.json"), "utf8")), { ok: true, problems: [] }, "the kept set is back");
  assert.deepEqual(JSON.parse(readFileSync(p.path("fix-round/heard.json"), "utf8")), { ok: false, problems: ["chunk 2: a code"] }, "the fix round's report is kept");
  assert.equal(readFileSync(p.path("fix-round/logs/hear.txt"), "utf8"), "fix round");
  assert.equal(p.has("fix-round/mix.wav"), false, "only logs and reports, never sound, pictures or video");
  assert.equal(p.has("fix-round/state.json"), false);
  dropKept(p); keepFinished(p);
  assert.equal(p.has("kept/fix-round/heard.json"), false, "the record is never part of a kept set");
  restoreKept(p);
  assert.equal(readFileSync(p.path("fix-round/logs/hear.txt"), "utf8"), "first run", "a later restore records that round's own files");
});

rmSync(dir, { recursive: true, force: true });
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
