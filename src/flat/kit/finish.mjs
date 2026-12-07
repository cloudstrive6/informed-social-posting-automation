// node src/flat/kit/finish.mjs --video silent.mp4 --audio mix.wav --out final/<id>.mp4 --report finish.json
// Joins picture and sound without encoding the picture again, checks the file, and only then gives it its final name.
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL } from "node:url";
import { CLEAN, brief, checkVideo, run, sha256 } from "./lib/media.mjs";

export const PEAK = -1.5, LOUD = -14;                      // dBTP and LUFS, measured on the finished file's own sound
const pictures = f => run("ffmpeg", ["-v", "error", "-i", f, "-map", "0:v:0", "-c", "copy", "-bsf:v", "h264_mp4toannexb", "-f", "hash", "-hash", "sha256", "-"]);
const pcm = async f => { const b = await run("ffmpeg", ["-v", "error", "-i", f, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { raw: true }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength - (b.byteLength % 4))); };

/** Is every picture byte the same in both files? */
export const samePicture = async (made, video) => ((await pictures(made)).trim() === (await pictures(video)).trim() ? [] : ["the picture changed"]);
/** Does the sound line up with the mix? Tries every lag up to 50 ms, in small steps and then single samples */
export async function lineUp(mix, made) {
  const x = await pcm(mix), y = await pcm(made), L = Math.min(x.length, y.length, 48000 * 30), score = lag => { let p = 0, q = 0, r = 0; for (let i = 4800; i < L - 4800; i += 3) { const m = x[i], n = y[i + lag]; p += m * n; q += m * m; r += n * n; } return q && r ? p / Math.sqrt(q * r) : 0; };
  let best = [0, score(0)]; for (let lag = -2400; lag <= 2400; lag += 8) { const c = score(lag); if (c > best[1]) best = [lag, c]; } const mid = best[0]; for (let lag = mid - 8; lag <= mid + 8; lag++) { const c = score(lag); if (c > best[1]) best = [lag, c]; }
  return { offsetMs: +(best[0] / 48).toFixed(2), match: +best[1].toFixed(4), problems: Math.abs(best[0]) > 48 || !(best[1] >= 0.95) ? ["the sound doesn't line up with the mix"] : [] };
}
/** Loudness and peak level of the sound that people will hear */
export async function levels(file) {
  const ear = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], { errors: true });
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(ear)?.[1]), truePeak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(ear)?.[1]), problems = [];
  if (!(Math.abs(lufs - LOUD) <= 1)) problems.push(`the sound isn't within 1 LU of ${LOUD} LUFS`); if (!(truePeak <= PEAK)) problems.push(`the sound peaks above ${PEAK} dBTP`);
  return { lufs, truePeak, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const opt = {}, args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) opt[args[i].replace(/^--/, "")] = args[i + 1];
  if (args.length !== 8 || !["video", "audio", "out", "report"].every(k => opt[k])) { console.error("use: finish.mjs --video silent.mp4 --audio mix.wav --out final/<id>.mp4 --report finish.json"); process.exit(2); }
  const report = { ok: false, problems: [] }, tmp = opt.out + ".part.mp4", bad = report.problems;
  const done = code => { fs.mkdirSync(path.dirname(path.resolve(opt.report)), { recursive: true }); fs.writeFileSync(opt.report, JSON.stringify(report, null, 1)); if (code) { fs.rmSync(tmp, { force: true }); for (const p of bad) console.error("PROBLEM " + p); } process.exit(code); };
  try {
    if (fs.existsSync(opt.out)) { bad.push("the final file already exists, and its bytes must never change"); done(1); }
    const probe = async f => JSON.parse(await run("ffprobe", ["-v", "error", "-count_packets", "-show_streams", "-of", "json", f]));
    const v = (await probe(opt.video)).streams.find(s => s.codec_type === "video"), a = (await probe(opt.audio)).streams.find(s => s.codec_type === "audio"), N = Number(v?.nb_read_packets), size = { W: v?.width, H: v?.height, N };
    if (!((size.W === 1080 && size.H === 1920) || (size.W === 1920 && size.H === 1080))) bad.push("the picture is the wrong size");
    if (!a || a.sample_rate !== "48000" || a.channels !== 2 || !/^pcm_/.test(a.codec_name)) bad.push("the mix must be a 48 kHz stereo WAV");
    else if (Math.abs(Number(a.duration_ts) - N * 800) > 1) bad.push(`the mix is ${((Number(a.duration_ts) - N * 800) / 48).toFixed(1)} ms longer or shorter than the picture`);   // 800 samples a frame
    if (!bad.length) bad.push(...await checkVideo(opt.video, size)); if (bad.length) done(1);
    fs.mkdirSync(path.dirname(path.resolve(opt.out)), { recursive: true });
    await run("ffmpeg", ["-v", "error", "-y", "-i", opt.video, "-i", opt.audio, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2", "-video_track_timescale", "15360", ...CLEAN, "-flags:a", "+bitexact", "-movflags", "+faststart", tmp]);

    bad.push(...await checkVideo(tmp, { ...size, audio: true }), ...await samePicture(tmp, opt.video));
    const out = await probe(tmp), s = out.streams.find(q => q.codec_type === "audio"); if (s?.codec_name !== "aac" || s.sample_rate !== "48000" || s.channels !== 2) bad.push("wrong sound format"); if (!(Math.abs(Number(s?.duration) - N / 60) <= 0.05) || !(Math.abs(Number(s?.start_time)) <= 0.001)) bad.push("the sound's length or start is wrong");
    const sync = await lineUp(opt.audio, tmp), level = await levels(tmp); bad.push(...sync.problems, ...level.problems);
    Object.assign(report, { offsetMs: sync.offsetMs, match: sync.match, lufs: level.lufs, truePeak: level.truePeak });
    if (bad.length) done(1);
    Object.assign(report, { ok: true, sha256: await sha256(tmp), bytes: fs.statSync(tmp).size, frames: N, seconds: N / 60 }); fs.renameSync(tmp, opt.out); console.log(`ok: ${N} frames, sound offset ${report.offsetMs} ms`); done(0);
  } catch (e) { bad.push(brief(e)); done(1); }
}
