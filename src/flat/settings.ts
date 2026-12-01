/**
 * Flat space settings. `videos` in config/channel.json is the one format setting: it decides which pipeline may make
 * Shorts and long videos. A missing or damaged setting makes no videos at all. Whether a finished piece may be posted is
 * a separate check (src/flat/release.ts).
 */
import { config } from "../lib/config.js";
import { canProduce, pauseDamaged, type Kind } from "../lib/pause.js";

export const FLAT = "flat-space";
export type VideoKind = "short" | "long";
export type Mode = "real" | "test";

/** The most the owner allows in a day. The setting can ask for less, never more. */
const MOST = { short: 3, long: 1 } as const;

const videos = () => (config as unknown as { videos?: Record<string, unknown> }).videos;
export const videoFormat = (): string => (typeof videos()?.format === "string" ? (videos()!.format as string) : "");

/** Flat space videos to make for one posting date. Anything unexpected counts as 0. */
export function flatQuota(kind: VideoKind): number {
  if (videoFormat() !== FLAT || pauseDamaged() || config.paused!.formats.includes(FLAT)) return 0;
  const n = videos()?.[kind === "short" ? "shortPerDay" : "longPerDay"];
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MOST[kind] ? (n as number) : 0;
}

/** May the original pipeline (plan, produce, replacements) make this kind? Carousels don't depend on the video format. */
export const oldPipelineMakes = (kind: Kind): boolean =>
  canProduce(kind) && (kind === "carousel" || videoFormat() === "flat-vector");

export function refuseOldPipeline(kind: VideoKind) {
  if (!oldPipelineMakes(kind)) throw new Error(`the original pipeline may not make a ${kind} video: it's paused, or videos.format isn't "flat-vector"`);
}

/** Every limit in one place. Tests may pass smaller numbers. Nothing at run time can change them. */
export const LIMITS = {
  short: { words: [100, 160], seconds: [38, 88], scenes: [5, 14], answerWords: 20, answerBy: 6.5, width: 1080, height: 1920, format: "9:16" },
  long: { words: [1150, 2200], seconds: [470, 910], scenes: [40, 130], answerWords: 75, answerBy: 30, width: 1920, height: 1080, format: "16:9" },
  sceneWords: 34,
  fps: 60,
  /** a correction starts this soon after the line it corrects, in seconds */
  correctionGap: 3,
  scriptFixes: 2, shotFixes: 2, postFixes: 2,
  /** Claude calls for one piece, including the one fix round. Over this, the piece is skipped. */
  calls: { short: 60, long: 120 },
  /** times one step may start (resumes and lost runners count), and steps in one piece, so nothing can loop */
  starts: 4, steps: 60,
  /** topics tried for one slot */
  topics: 4,
  /** hours between making a piece ready and its slot */
  leadHours: 48,
};
export type Limits = typeof LIMITS;

/** The date of the owner's schedule-and-learn decision. A low score alone never holds a post. */
export const OVERRIDE_DATE = "2026-12-01";
export const ADVICE = "Not personal advice, so ask your prescriber.";
/** Contract: the voice is the only one, and this is the one music mood. */
export const MOOD = "curious";
