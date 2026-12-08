/**
 * Measures the exact finished file with ffmpeg, and cuts it into the pictures that the checkers look at.
 * Black and frozen moments are checked on every frame, and silence and loudness on all the sound. Anything that can't
 * be measured is a problem.
 */
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MOST_IMAGES, type Picture } from "./agent.js";
import type { Limits, VideoKind } from "./settings.js";
import type { Exec } from "./tools.js";

const ff = async (run: Exec, args: string[], minutes = 30) => {
  const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", ...args], { minutes });
  if (r.code !== 0) throw new Error("ffmpeg failed");
  return r;
};

// ---------- the finished file ----------

export interface Measured {
  seconds: number; frames: number; width: number; height: number; fps: string; codec: string; pixels: string;
  streams: string[]; tags: string[];
  black: number[]; frozen: number[]; silent: number[];
  lufs: number; peak: number; range: number;
}

export async function measure(run: Exec, file: string): Promise<Measured> {
  const probe = await run("ffprobe", ["-v", "error", "-count_packets", "-print_format", "json", "-show_streams", "-show_format", file]);
  if (probe.code !== 0) throw new Error("ffprobe failed");
  const j = JSON.parse(probe.out.toString("utf8"));
  const v = j.streams.find((s: any) => s.codec_type === "video") ?? {};
  // one pass over every frame and all the sound
  const r = await ff(run, ["-i", file, "-filter_complex",
    "[0:v]split=2[a][b];[a]blackdetect=d=0.05:pix_th=0.08[o1];[b]scale=480:-2,freezedetect=n=-60dB:d=1[o2];[0:a]silencedetect=n=-50dB:d=1,ebur128=peak=true[o3]",
    "-map", "[o1]", "-f", "null", "-", "-map", "[o2]", "-f", "null", "-", "-map", "[o3]", "-f", "null", "-"], 60);
  const times = (re: RegExp) => [...r.err.matchAll(re)].map(m => Number(m[1]));
  const summary = r.err.slice(r.err.lastIndexOf("Summary:"));
  const value = (re: RegExp) => Number(re.exec(summary)?.[1] ?? NaN);
  return {
    seconds: Number(j.format.duration), frames: Number(v.nb_read_packets), width: v.width, height: v.height, fps: v.r_frame_rate, codec: v.codec_name, pixels: v.pix_fmt,
    streams: j.streams.map((s: any) => String(s.codec_type)).sort(),
    tags: [...new Set([j.format, ...j.streams].flatMap((x: any) => Object.keys(x.tags ?? {}).map(k => k.toLowerCase())))],
    black: times(/black_start:([\d.]+)/g), frozen: times(/freeze_start: ?([\d.]+)/g), silent: times(/silence_start: ?(-?[\d.]+)/g),
    lufs: value(/I:\s+(-?[\d.]+) LUFS/), range: value(/LRA:\s+(-?[\d.]+) LU/), peak: value(/Peak:\s+(-?[\d.]+) dBFS/),
  };
}

/** Other tags could carry a name, a comment or a folder path. */
const PLAIN_TAGS = ["major_brand", "minor_version", "compatible_brands", "encoder", "language", "handler_name", "vendor_id", "creation_time"];

export function fileProblems(m: Measured, kind: VideoKind, duration: number, L: Limits): string[] {
  const l = L[kind], out: string[] = [];
  const need = (ok: boolean, why: string) => { if (!ok) out.push(why); };
  need(m.streams.join() === "audio,video", "it must have exactly one video and one sound stream");
  need(m.codec === "h264" && m.pixels === "yuv420p", "the video must be h264 yuv420p");
  need(m.width === l.width && m.height === l.height, `the size must be ${l.width}x${l.height}`);
  need(m.fps === `${L.fps}/1`, `it must be ${L.fps} fps`);
  need(m.frames === Math.round(duration * L.fps), `it has ${m.frames} frames, not ${Math.round(duration * L.fps)}`);
  need(Math.abs(m.seconds - duration) <= 0.06, `it's ${m.seconds} s, not ${duration} s`);
  need(m.seconds >= l.seconds[0] && m.seconds <= l.seconds[1], `the length must be ${l.seconds.join(" to ")} s`);
  need(m.lufs >= -15 && m.lufs <= -13, `the loudness is ${m.lufs} LUFS`);
  need(m.peak <= -1, `the true peak is ${m.peak} dBTP`);
  need(!m.black.length, `it has black at ${m.black.slice(0, 3).join(", ")} s`);
  need(!m.frozen.length, `it's frozen at ${m.frozen.slice(0, 3).join(", ")} s`);
  need(!m.silent.length, `it's silent at ${m.silent.slice(0, 3).join(", ")} s`);
  need(m.tags.every(t => PLAIN_TAGS.includes(t)), "the file has extra information in its tags");
  return out;
}

/** A cover must be a real JPEG of the right size. */
export async function coverProblems(run: Exec, file: string, kind: VideoKind): Promise<string[]> {
  const r = await run("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", file]);
  if (r.code !== 0) return ["the cover can't be read"];
  const s = JSON.parse(r.out.toString("utf8")).streams?.[0] ?? {};
  const [w, h] = kind === "short" ? [1080, 1920] : [1280, 720];
  return s.codec_name === "mjpeg" && s.width === w && s.height === h ? [] : [`the cover must be a ${w}x${h} JPEG`];
}

// ---------- pictures for the checkers ----------

/**
 * How closely each kind is looked at. `fps` is the overview rate, `full` the seconds between full-size frames, and
 * `strip` the frames around each change. `clip` is the picture check's clip length in seconds, and `real` is how many
 * clips of the real video each call gets. A control clip is added to every call.
 */
export const LOOK = {
  short: { fps: 4, cell: "360:640", tile: "4x2", full: 1.5, parts: "1x3", nParts: 3, strip: { frames: 12, fps: 20, cell: "270:480", tile: "6x2" }, clip: 6, real: 2, span: 45 },
  long: { fps: 1, cell: "640:360", tile: "3x3", full: 10, parts: "2x1", nParts: 2, strip: { frames: 4, fps: 10, cell: "480:270", tile: "4x1" }, clip: 20, real: 3, span: 120 },
} as const;
const area = (tile: string) => tile.split("x").map(Number).reduce((a, b) => a * b, 1);
const s2 = (n: number) => n.toFixed(2);

export interface Look { pictures: Picture[]; frames: number }
export interface LookOptions { video: string; dir: string; kind: VideoKind; start: number; end: number; /** times of changes in the video */ changes: number[]; label: string }

/** Pictures named 001.jpg, 002.jpg and so on. The labels give times from the start of this part, and nothing else. */
async function shoot(run: Exec, o: { dir: string; from: number }, args: string[], expected: number): Promise<string[]> {
  await ff(run, [...args, "-q:v", "3", "-map_metadata", "-1", "-start_number", String(o.from), "-y", join(o.dir, "%03d.jpg")]);
  const files = Array.from({ length: expected }, (_, i) => `${String(o.from + i).padStart(3, "0")}.jpg`);
  const there = readdirSync(o.dir);
  if (files.some(f => !there.includes(f))) throw new Error("some of the pictures for a checker are missing");
  return files.map(f => join(o.dir, f));
}

/** Small frames at a steady rate, for the whole part. */
export async function overview(run: Exec, o: LookOptions, look: Look, rate?: number): Promise<void> {
  const l = LOOK[o.kind], per = area(l.tile), fps = rate ?? l.fps, length = o.end - o.start;
  const frames = Math.max(1, Math.floor(length * fps + 1e-6)), sheets = Math.ceil(frames / per);
  const files = await shoot(run, { dir: o.dir, from: look.pictures.length + 1 },
    ["-ss", s2(o.start), "-t", s2(length), "-i", o.video, "-an", "-vf", `fps=${fps}:start_time=0,trim=end_frame=${frames},scale=${l.cell},tile=${l.tile}:padding=6`, "-frames:v", String(sheets)], sheets);
  files.forEach((file, i) => look.pictures.push({ file, label: `${o.label}: overview from ${s2((i * per) / fps)} s, one frame every ${s2(1 / fps)} s, left to right and then down` }));
  look.frames += frames;
}

/** Whole frames at full size, cut into parts so nothing is shrunk. */
export async function fullSize(run: Exec, o: LookOptions, look: Look): Promise<void> {
  const l = LOOK[o.kind];
  for (const t of fullTimes(o.kind, o.end - o.start)) {
    const files = await shoot(run, { dir: o.dir, from: look.pictures.length + 1 },
      ["-ss", s2(o.start + t), "-i", o.video, "-an", "-vf", `trim=end_frame=1,untile=${l.parts}`, "-frames:v", String(l.nParts)], l.nParts);
    files.forEach((file, i) => look.pictures.push({ file, label: `${o.label}: full size at ${s2(t)} s, part ${i + 1} of ${l.nParts} (${o.kind === "short" ? `y from ${i * 640}` : `x from ${i * 960}`})` }));
    look.frames++;
  }
}
/** Times of the full-size frames, from the start of the part. */
export function fullTimes(kind: VideoKind, length: number): number[] {
  const every = LOOK[kind].full, out: number[] = [];
  for (let t = every / 2; t < length - 0.05; t += every) out.push(t);
  return out.length ? out : [length / 2];
}

/** Close frames around every change in this part. */
export async function strips(run: Exec, o: LookOptions, look: Look): Promise<void> {
  const l = LOOK[o.kind].strip, half = l.frames / l.fps / 2;
  for (const t of o.changes.filter(c => c >= o.start && c < o.end)) {
    // the last frames of a part can run into the next one. That's fine, but they can't run past the end of the video
    const from = Math.max(0, t - half);
    const [file] = await shoot(run, { dir: o.dir, from: look.pictures.length + 1 },
      ["-ss", s2(from), "-t", s2(half * 2), "-i", o.video, "-an", "-vf", `fps=${l.fps}:start_time=0,scale=${l.cell},tile=${l.tile}:padding=4`, "-frames:v", "1"], 1);
    look.pictures.push({ file, label: `${o.label}: ${l.frames} frames around the change at ${s2(t - o.start)} s, ${s2(1 / l.fps)} s apart` });
    look.frames += l.frames;
  }
}

/** The end of a Short followed by its start, frame by frame. */
export async function loopStrip(run: Exec, o: LookOptions, duration: number, look: Look): Promise<void> {
  const n = 6, t = n / 60;
  const [file] = await shoot(run, { dir: o.dir, from: look.pictures.length + 1 },
    ["-ss", (duration - t).toFixed(4), "-i", o.video, "-t", t.toFixed(4), "-i", o.video, "-an", "-filter_complex",
      `[0:v]trim=end_frame=${n},setpts=N/60/TB[a];[1:v]trim=end_frame=${n},setpts=N/60/TB[b];[a][b]concat=n=2:v=1,scale=270:480,tile=6x2:padding=4`, "-frames:v", "1"], 1);
  look.pictures.push({ file, label: `${o.label}: the loop. Top row: the last ${n} frames. Bottom row: the first ${n} frames` });
  look.frames += n * 2;
}

/** One frame from the middle of each shot, and the first 6 seconds more closely. Used for trust and scores. */
export async function glance(run: Exec, o: Omit<LookOptions, "start" | "end">, duration: number): Promise<Look> {
  mkdirSync(o.dir, { recursive: true });
  const look: Look = { pictures: [], frames: 0 }, l = LOOK[o.kind], per = area(l.tile);
  await overview(run, { ...o, start: 0, end: Math.min(6, duration), label: "opening" }, look, 4);
  const starts = [...new Set([0, ...o.changes])].sort((a, b) => a - b), middles = starts.map((t, i) => (t + (starts[i + 1] ?? duration)) / 2);
  // pick the frames by number, so one pass over the video is enough
  const numbers = middles.map(t => Math.floor(t * 60));
  const sheets = Math.ceil(numbers.length / per);
  const files = await shoot(run, { dir: o.dir, from: look.pictures.length + 1 },
    ["-i", o.video, "-an", "-vf", `select='${numbers.map(n => `eq(n,${n})`).join("+")}',scale=${l.cell},tile=${l.tile}:padding=6`, "-fps_mode", "passthrough", "-frames:v", String(sheets)], sheets);
  files.forEach((file, i) => look.pictures.push({ file, label: `one frame from each shot, at ${middles.slice(i * per, (i + 1) * per).map(s2).join(", ")} s` }));
  look.frames += numbers.length;
  return look;
}

// ---------- how many pictures each checker call gets (worked out exactly as the functions above make them) ----------

const overviewCount = (kind: VideoKind, length: number, rate?: number) => {
  const l = LOOK[kind];
  return Math.ceil(Math.max(1, Math.floor(length * (rate ?? l.fps) + 1e-6)) / area(l.tile));
};
/** closeLook's pictures for one part */
export const closeLookCount = (kind: VideoKind, start: number, end: number, changes: number[], withFull: boolean) =>
  overviewCount(kind, end - start) + (withFull ? fullTimes(kind, end - start).length * LOOK[kind].nParts : 0) + changes.filter(c => c >= start && c < end).length;
/** glance's pictures: the opening, and one frame from each shot */
export const glanceCount = (kind: VideoKind, duration: number, changes: number[]) =>
  overviewCount(kind, Math.min(6, duration), 4) + Math.ceil(new Set([0, ...changes]).size / area(LOOK[kind].tile));
/** a call can also get the cover and TikTok's cover frame */
export const COVER_PICTURES = 2;

/** Split the video into equal clips. The last one ends at the end of the video, so it may overlap the one before it. */
export function realClips(duration: number, length: number): number[] {
  const n = Math.max(1, Math.ceil((duration - 1e-6) / length));
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.min(i * length, duration - length)));
}

/**
 * The medical check's parts. Each is LOOK.span long, and shorter where the changes are dense, so a call never gets more
 * than `most` pictures. Throws if even a short part can't fit.
 */
export function medicalSpans(kind: VideoKind, duration: number, changes: number[], most = MOST_IMAGES): [number, number][] {
  const out: [number, number][] = [], fits = (s: number, e: number) => closeLookCount(kind, s, e, changes, false) + COVER_PICTURES <= most;
  for (let s = 0; s < duration - 0.05;) {
    let e = Math.min(duration, s + LOOK[kind].span);
    for (let tries = 0; !fits(s, e); tries++) {
      const inside = changes.filter(c => c > s && c < e).sort((a, b) => a - b);
      if (tries > 60 || inside.length < 2) throw new Error("the shot changes are too dense for the medical check's pictures");
      e = inside[Math.floor(inside.length / 2)];
    }
    out.push([s, e]);
    s = e;
  }
  return out;
}

/** The most pictures one picture-check call and one trust or score call would get for these changes. */
export function picturesPerCall(kind: VideoKind, duration: number, changes: number[]): { picture: number; trust: number } {
  const l = LOOK[kind], length = Math.min(l.clip, duration), starts = realClips(duration, length);
  let picture = 0;
  for (let call = 0; call * l.real < starts.length; call++) {
    const mine = starts.slice(call * l.real, (call + 1) * l.real), others = starts.filter(x => mine.every(m => Math.abs(m - x) >= length));
    const control = Math.max(...(others.length ? others : starts).map(from => closeLookCount(kind, from, from + length, changes, true)));
    const loop = kind === "short" && mine.includes(starts.at(-1)!) ? 1 : 0;
    picture = Math.max(picture, mine.reduce((n, m) => n + closeLookCount(kind, m, m + length, changes, true), 0) + control + loop);
  }
  return { picture, trust: glanceCount(kind, duration, changes) + COVER_PICTURES };
}

/** Everything in one part of the video: the overview, the close frames around each change, and full size if asked. */
export async function closeLook(run: Exec, o: LookOptions, withFull: boolean): Promise<Look> {
  mkdirSync(o.dir, { recursive: true });
  const look: Look = { pictures: [], frames: 0 };
  await overview(run, o, look);
  if (withFull) await fullSize(run, o, look);
  await strips(run, o, look);
  return look;
}

/** One frame as a JPEG, for example TikTok's cover. `full` keeps the video's own size, for checking small details. */
export const still = (run: Exec, video: string, t: number, file: string, full = false) =>
  ff(run, ["-ss", t.toFixed(3), "-i", video, "-an", "-frames:v", "1", ...(full ? [] : ["-vf", "scale=540:-2"]), "-q:v", full ? "4" : "3", "-map_metadata", "-1", "-y", file]);

/** Part of one frame as grey values from 0 to 255, for comparing two pictures. */
export async function greyRegion(run: Exec, video: string, t: number, r: { x: number; y: number; w: number; h: number }): Promise<Buffer> {
  const { out } = await ff(run, ["-ss", t.toFixed(3), "-i", video, "-an", "-frames:v", "1", "-vf", `crop=${r.w}:${r.h}:${r.x}:${r.y},format=gray`, "-f", "rawvideo", "-"]);
  if (out.length !== r.w * r.h) throw new Error("a frame couldn't be read");
  return out;
}
