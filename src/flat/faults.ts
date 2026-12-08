/**
 * The picture check's control clip: a copy of part of this video with two planted faults. Code picks the kinds, places
 * and times at random for every call, so no one can learn them. It measures that each fault really shows and that it
 * falls in the pictures the checker gets. The answers stay in this process and the private folder: the checker only
 * ever gets pictures, with the same kind of random name as the real clips.
 */
import { randomBytes, randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fullTimes, greyRegion } from "./media.js";
import type { Fault } from "./schema.js";
import type { Limits, VideoKind } from "./settings.js";
import type { Exec } from "./tools.js";

export const clipName = () => randomBytes(4).toString("hex");

export const FAULT_KINDS = ["block", "hole", "mirror", "upside_down", "shifted", "copied"] as const;
export interface Planted { kind: (typeof FAULT_KINDS)[number]; start: number; end: number; x: number; y: number; w: number; h: number; dx: number; dy: number; colour: string }
const random = (min: number, max: number) => randomInt(min, Math.max(min + 1, max));

/** How long a fault lasts: long enough to be in the overview and in one full-size frame, for both kinds of video. */
const LASTS = { short: 1.4, long: 4 } as const;
const even = (n: number) => Math.round(n / 2) * 2;

function pick(kind: VideoKind, fault: Planted["kind"], at: number, length: number, L: Limits): Planted {
  const { width: W, height: H } = L[kind];
  const w = even(random(Math.round(W * 0.2), Math.round(W * 0.3))), h = even(random(Math.round(H * 0.1), Math.round(H * 0.16)));
  // keep the region, and where it might be copied or moved to, inside the frame
  const x = even(random(0, W - w)), y = even(random(Math.round(H * 0.12), Math.round(H * 0.8) - h));
  const dx = even(x > W / 2 ? -Math.min(x, w) : Math.min(W - w - x, w));
  const dy = fault === "copied" ? even(y > H / 2 ? -h : h) : 0;
  const start = Math.max(0, Math.min(at - LASTS[kind] / 2, length - LASTS[kind]));
  return { kind: fault, start, end: start + LASTS[kind], x, y, w, h, dx, dy, colour: ["0xE0563C", "0x35C46B", "0xE7B53A", "0x4C7BE8"][random(0, 4)] };
}

/** One fault as an ffmpeg filter. Every value is a number made above, so no text from an agent is ever part of it. */
function filter(f: Planted, n: number): string {
  const on = `enable='between(t,${f.start.toFixed(3)},${f.end.toFixed(3)})'`, box = `${f.w}:${f.h}:${f.x}:${f.y}`;
  const paint = (colour: string) => `drawbox=x=${f.x}:y=${f.y}:w=${f.w}:h=${f.h}:color=${colour}:t=fill:${on}`;
  const patch = (change: string, x: number, y: number) => `split[m${n}][c${n}];[c${n}]crop=${box}${change}[p${n}];[m${n}][p${n}]overlay=${x}:${y}:${on}`;
  switch (f.kind) {
    case "block": return paint(f.colour);
    case "hole": return paint("0x050508");
    case "mirror": return patch(",hflip", f.x, f.y);
    case "upside_down": return patch(",vflip", f.x, f.y);
    case "shifted": case "copied": return patch("", f.x + f.dx, f.y + f.dy);
  }
}

/** Where the picture really changes: a moved or copied part changes the place it lands on. */
const changed = (f: Planted) => (f.kind === "shifted" || f.kind === "copied" ? { x: f.x + f.dx, y: f.y + f.dy, w: f.w, h: f.h } : { x: f.x, y: f.y, w: f.w, h: f.h });

/** How different two grey regions are: the average difference, and the share of pixels that clearly changed. */
export function difference(a: Buffer, b: Buffer) {
  let sum = 0, many = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > 20) many++; }
  return { mean: sum / a.length, share: many / a.length };
}
export const shows = (d: { mean: number; share: number }) => d.mean >= 10 && d.share >= 0.15;

/** How much a fault would change this grey frame, worked out in memory. The real clip is still measured afterwards. */
function preview(frame: Buffer, W: number, f: Planted) {
  const to = changed(f), before = Buffer.alloc(Math.ceil(f.w / 2) * Math.ceil(f.h / 2)), after = Buffer.alloc(before.length);
  const rgb = parseInt(f.colour, 16), luma = 0.299 * (rgb >> 16) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);
  let n = 0;
  for (let j = 0; j < f.h; j += 2) for (let i = 0; i < f.w; i += 2, n++) {
    before[n] = frame[(to.y + j) * W + to.x + i];
    after[n] = f.kind === "block" ? luma : f.kind === "hole" ? 5
      : frame[(f.y + (f.kind === "upside_down" ? f.h - 1 - j : j)) * W + f.x + (f.kind === "mirror" ? f.w - 1 - i : i)];
  }
  return difference(before, after);
}

export interface ControlOptions {
  run: Exec; video: string; kind: VideoKind; start: number; length: number; file: string; limits: Limits;
  /** for the tests: which kind the first fault must be */
  first?: Planted["kind"];
}

const shuffled = <T>(list: readonly T[]): T[] => list.map(x => ({ x, k: randomInt(1 << 30) })).sort((a, b) => a.k - b.k).map(y => y.x);

/**
 * Make the control clip and return its answers: two different kinds of fault at two different times. For each one, it
 * tries many random places on the real frame, and only uses a place where the fault clearly shows. Then it encodes the
 * clip and measures both faults in it. If none would show, it throws, and the picture check has no result.
 */
export async function makeControl(o: ControlOptions): Promise<Planted[]> {
  const { width: W, height: H } = o.limits[o.kind];
  mkdirSync(dirname(o.file), { recursive: true });
  const planted: Planted[] = [];
  for (const at of shuffled(fullTimes(o.kind, o.length))) {
    const frame = await greyRegion(o.run, o.video, o.start + at, { x: 0, y: 0, w: W, h: H });
    const kinds = shuffled(FAULT_KINDS.filter(k => (planted.length ? k !== planted[0].kind : !o.first || k === o.first)));
    for (let n = 0; n < 600; n++) {
      const f = pick(o.kind, kinds[n % kinds.length], at, o.length, o.limits), d = preview(frame, W, f);
      // a little more than the real limit, because encoding softens the picture
      if (d.mean >= 14 && d.share >= 0.2) { planted.push(f); break; }
    }
    if (planted.length === 2) break;
  }
  if (planted.length !== 2) throw new Error("no planted faults would show in the control clip");

  const r = await o.run("ffmpeg", ["-hide_banner", "-nostats", "-nostdin", "-ss", o.start.toFixed(3), "-t", o.length.toFixed(3), "-i", o.video, "-an", "-filter_complex",
    `[0:v]setpts=PTS-STARTPTS,${planted.map(filter).join(",")}[v]`, "-map", "[v]", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10", "-pix_fmt", "yuv420p",
    "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-y", o.file], { minutes: 10 });
  if (r.code !== 0) throw new Error("the control clip couldn't be made");
  const answers = planted.map(f => ({ ...f, ...changed(f) }));
  for (const f of answers) {
    // in the full-size frame the checker gets, not just somewhere in the clip
    const t = fullTimes(o.kind, o.length).find(x => x > f.start + 0.05 && x < f.end - 0.05);
    if (t === undefined || !shows(difference(await greyRegion(o.run, o.video, o.start + t, f), await greyRegion(o.run, o.file, t, f)))) throw new Error("a planted fault doesn't show in the control clip");
  }
  return answers;
}

/** A report that covers a large part of the frame or clip proves nothing, so it doesn't count. */
const usable = (f: Fault, size: { width: number; height: number }, length: number) =>
  f.severity !== "tiny" && f.end >= f.start && f.end - f.start <= length * 0.5 && f.w * f.h <= size.width * size.height * 0.12;

/**
 * Did the checker find both planted faults? It must report each one as its own fault, at the right time and place.
 * Covering the clip with guesses doesn't count: together, its reports may cover at most 35% of the frame and time.
 */
export function foundAll(planted: Planted[], faults: Fault[], kind: VideoKind, length: number, L: Limits): boolean {
  const size = L[kind], slack = size.width * 0.04, good = faults.filter(f => usable(f, size, length));
  const covered = good.reduce((n, f) => n + ((f.w * f.h) / (size.width * size.height)) * (Math.max(f.end - f.start, 1) / length), 0);
  if (planted.length !== 2 || covered > 0.35) return false;
  const matches = planted.map(p => good.flatMap((f, i) => {
    const time = f.start <= p.end + 0.5 && f.end >= p.start - 0.5;
    const place = f.x <= p.x + p.w + slack && f.x + f.w >= p.x - slack && f.y <= p.y + p.h + slack && f.y + f.h >= p.y - slack;
    return time && place ? [i] : [];
  }));
  return matches[0].some(a => matches[1].some(b => a !== b));
}
