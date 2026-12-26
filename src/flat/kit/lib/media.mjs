// ffmpeg and ffprobe helpers: run a command, encode raw frames, and check the files.
import { spawn } from "node:child_process"; import { createHash } from "node:crypto"; import fs from "node:fs";

/** One short line with no file paths, so logs stay private. */
export const brief = e => String(e?.message || e).split("\n")[0].replace(/(?:[A-Za-z]:)?[\\/][^\s'",]*[\\/][^\s'",]*/g, "(a file)").slice(0, 200);
export function run(cmd, args, { raw = false, errors = false } = {}) {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }), out = []; let err = "";
    p.stdout.on("data", d => out.push(d)); p.stderr.on("data", d => { err = (err + d).slice(-2000); }); p.on("error", no);
    p.on("close", c => (c === 0 ? ok(errors ? err : raw ? Buffer.concat(out) : Buffer.concat(out).toString("utf8")) : no(new Error(`${cmd} failed (${c}): ${brief(err.trim().split("\n").at(-1))}`))));
  });
}
export const sha256 = file => new Promise((ok, no) => { const h = createHash("sha256"); fs.createReadStream(file).on("data", d => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", no); });

/** x264 settings. Every batch starts with its own complete key frame, so batches join without being encoded again. */
export const ENCODE = ["-c:v", "libx264", "-preset", "medium", "-crf", "16", "-profile:v", "high", "-level:v", "4.2", "-pix_fmt", "yuv420p", "-g", "120", "-bf", "2", "-flags", "+cgop",
  "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709:flags=bicubic+accurate_rnd+full_chroma_int,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
  "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-video_track_timescale", "15360", "-fps_mode", "cfr"];
export const CLEAN = ["-map_metadata", "-1", "-map_chapters", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-empty_hdlr_name", "1", "-write_tmcd", "0"];
/** The list of segments to join: [{file, frames}]. Each exact length is given, because ffmpeg rounds a file's own length to about 1 ms.
 * That error grows with every join, so many batches whose length isn't whole milliseconds would move frames. */
export const joinList = segments => segments.map(s => `file '${s.file}'\nduration ${(s.frames / 60).toFixed(6)}\n`).join("");
export const join = (list, out) => run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-map", "0:v:0", "-c", "copy", ...JOIN, "-video_track_timescale", "15360", ...CLEAN, "-movflags", "+faststart", out]);
/** Those lengths are in microseconds, so every frame is then put back on its exact time (256 ticks of 1/15360 s).
 * Type 6 units are where x264 writes its settings. */
const JOIN = ["-bsf:v", "filter_units=remove_types=6,setts=pts=round(PTS/256)*256:dts=round(DTS/256)*256:duration=256"];

export function startEncoder(file, W, H, threads = 4) {
  const p = spawn("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-color_range", "pc", "-video_size", `${W}x${H}`, "-framerate", "60", "-i", "-", "-an", ...ENCODE, "-threads", String(threads), ...CLEAN, "-f", "mp4", file], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true });
  let err = "", dead = null; p.stderr.on("data", d => { err = (err + d).slice(-1000); }); p.stdin.on("error", e => { dead = e; });
  const done = new Promise((ok, no) => { p.on("error", no); p.on("close", c => (c === 0 ? ok() : no(new Error("the encoder failed: " + brief(err.trim().split("\n").at(-1)))))); }); done.catch(() => {});
  return {
    write: buf => new Promise((ok, no) => { if (dead) return no(dead); p.stdin.write(buf, e => (e ? no(e) : ok())); }),
    end: () => { p.stdin.end(); return done; }, kill: () => p.kill(),
  };
}

/** Frame count, size, constant 60 fps, colour and metadata. Returns a list of problems. */
export async function checkVideo(file, { W, H, N, audio = false, segment = false }) {
  const bad = [], j = JSON.parse(await run("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file])), v = j.streams.find(s => s.codec_type === "video"), a = j.streams.filter(s => s.codec_type === "audio");
  if (!v) return ["there's no video"]; if (j.streams.length !== (audio ? 2 : 1) || a.length !== (audio ? 1 : 0)) bad.push("wrong streams");
  if (v.codec_name !== "h264" || v.width !== W || v.height !== H || v.pix_fmt !== "yuv420p") bad.push("wrong codec, size or pixel format");
  if (v.r_frame_rate !== "60/1" || v.avg_frame_rate !== "60/1") bad.push("not a constant 60 fps");
  if (v.color_range !== "tv" || v.color_space !== "bt709" || v.color_transfer !== "bt709" || v.color_primaries !== "bt709") bad.push("not BT.709 limited range");
  const pts = (await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts", "-of", "csv=p=0", file])).split(/\s+/).map(x => x.replace(/,/g, "")).filter(Boolean).map(Number).sort((x, y) => x - y);
  const [tn, td] = v.time_base.split("/").map(Number), step = td / tn / 60;
  if (pts.length !== N) bad.push(`${pts.length} frames instead of ${N}`); if (pts[0] !== 0 || pts.some((x, i) => i && x - pts[i - 1] !== step)) bad.push("frame times aren't even, or don't start at 0");
  const decoded = Number((await run("ffprobe", ["-v", "error", "-threads", "4", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", file])).replace(/\D/g, "")); if (decoded !== N) bad.push(`${decoded} frames decode instead of ${N}`);
  if (segment) return bad;                                 // the joined file is cleaned of metadata, so only it is checked for that
  const okTags = new Set(["major_brand", "minor_version", "compatible_brands", "language", "vendor_id", "handler_name"]);
  for (const t of [j.format.tags, ...j.streams.map(s => s.tags)]) for (const [k, x] of Object.entries(t || {})) if (!okTags.has(k) || (k === "handler_name" && !["", "VideoHandler", "SoundHandler"].includes(x))) bad.push(`unexpected metadata: ${k.slice(0, 30)}`);
  if (await holds(file, /x264 -|Lavc libx264|Lav[fc]\d{2,3}\.\d/)) bad.push("the file names its encoder");   // a real tag carries its version ("Lavf60.16.100") or, with bitexact on, reads "Lavc libx264"; the bare 4 letters turn up by chance in compressed picture data
  return bad;
}
async function holds(file, re) { let tail = ""; for await (const d of fs.createReadStream(file)) { const s = tail + d.toString("latin1"); if (re.test(s)) return true; tail = s.slice(-16); } return false; }
