// Scores any video with the kit's own film measures, so old and new videos are compared by the same code.
//   node tests/measure.mjs video.mp4 [more.mp4 ...]
import { spawn } from "node:child_process"; import path from "node:path";
import { look, measure } from "../lib/film.mjs"; import { run } from "../lib/media.mjs"; import { makeGrid } from "../lib/pixels.mjs";

export async function looksOf(file) {
  const v = JSON.parse(await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", file])).streams[0], g = makeGrid(v.width, v.height), size = g.w * g.h * 3, looks = [];
  const p = spawn("ffmpeg", ["-v", "error", "-threads", "4", "-i", file, "-vf", `fps=4,scale=${g.w}:${g.h}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  let buf = Buffer.alloc(0); for await (const d of p.stdout) { buf = Buffer.concat([buf, d]); while (buf.length >= size) { looks.push(look(buf.subarray(0, size), g)); buf = buf.subarray(size); } }
  return { looks, g };
}
if (process.argv[1]?.endsWith("measure.mjs")) {
  const rows = {}; for (const f of process.argv.slice(2)) { const { looks, g } = await looksOf(f); rows[`${path.basename(path.dirname(f))}/${path.basename(f)}`] = measure(looks, g); }
  console.table(rows);
}
