/**
 * Flat space settings. `videos` in config/channel.json is the one format setting: it decides which pipeline may make
 * Shorts and long videos. A missing or damaged setting makes no videos at all. Whether a finished piece may be posted is
 * a separate check (src/flat/release.ts).
 */
import { config } from "../lib/config.js";
import { HERO_DIORAMA } from "../lib/flat.js";
import { canProduce, formatApproved, pauseDamaged, type Kind } from "../lib/pause.js";

export const FLAT = "flat-space";
export type VideoKind = "short" | "long";
export type Mode = "real" | "test";

/**
 * What a should-level finding of the final medical, trust or copy check does when the one fix round can't clear it
 * (config.flatSpace.shouldFindings; the owner chooses, 2026-12-17). "block": it stops the piece, as before. "warn": it gets
 * one fix attempt when that needs no new voice, and otherwise the finished video books with it as a warning for the next
 * video's lessons. The script's own fact check follows it too, once no draft is left (the owner, 2026-12-29; make.ts
 * onlyShouldLeft). Anything except exactly "warn" is "block", so a missing or damaged value never loosens a check.
 * Must-level findings, cover safety rules and broken files block whatever the value (checks.ts standing).
 */
export type ShouldFindings = "block" | "warn";
export const shouldFindings = (): ShouldFindings => (config.flatSpace?.shouldFindings === "warn" ? "warn" : "block");

/** The most the owner allows. The setting can ask for less, never more. It doesn't depend on any cost estimate. */
const MOST = { shortPerDay: 3, longPerWeek: 3 } as const;

const videos = () => (config as unknown as { videos?: Record<string, unknown> }).videos;
export const videoFormat = (): string => (typeof videos()?.format === "string" ? (videos()!.format as string) : "");

/** One of the amounts. Anything unexpected counts as 0. */
function amount(name: keyof typeof MOST): number {
  if (videoFormat() !== FLAT || pauseDamaged() || config.paused!.formats.includes(FLAT)) return 0;
  const n = videos()?.[name];
  return Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MOST[name] ? (n as number) : 0;
}

/** The most flat space videos of this kind for one posting date. Long videos have a weekly limit too: see weekHasRoom. */
export const flatQuota = (kind: VideoKind): number => (kind === "short" ? amount("shortPerDay") : Math.min(1, amount("longPerWeek")));

/**
 * The most hero-diorama Shorts for one posting date (config.heroDiorama.shortPerDay; the owner sets it). 0 while the format
 * isn't approved, and for anything unexpected. Shorts of any format on that date count towards it, so formats never stack.
 */
export function heroQuota(kind: VideoKind): number {
  const n = config.heroDiorama?.shortPerDay;
  return kind === "short" && formatApproved(HERO_DIORAMA) && Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MOST.shortPerDay ? (n as number) : 0;
}

/** Would one more long video on this date keep every 7 days in a row within the weekly limit? */
export function weekHasRoom(taken: string[], date: string): boolean {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400_000, t = day(date), days = taken.map(day), most = amount("longPerWeek");
  return [0, 1, 2, 3, 4, 5, 6].every(n => days.filter(x => x >= t - n && x <= t - n + 6).length < most);
}

/** May the original pipeline (plan, produce, replacements) make this kind? Carousels don't depend on the video format. */
export const oldPipelineMakes = (kind: Kind): boolean =>
  canProduce(kind) && (kind === "carousel" || videoFormat() === "flat-vector");

export function refuseOldPipeline(kind: VideoKind) {
  if (!oldPipelineMakes(kind)) throw new Error(`the original pipeline may not make a ${kind} video: it's paused, or videos.format isn't "flat-vector"`);
}

/** Every limit in one place. Tests may pass smaller numbers. Nothing at run time can change them. */
export const LIMITS = {
  /**
   * The voice runs at about 200 to 220 words a minute, so 95 words is about 27 to 29 s. `change` is the longest a shot may
   * stay on screen, in seconds. A Short's re-hook starts within `rehook` of its words; a long video has one at least every
   * `rehookEvery` words (about 45 to 50 s).
   *
   * No editorial runtime or word target for Shorts. The shared master must qualify for
   * YouTube Shorts. The scene ceiling comes from the script schema, not a writing target.
   *
   * Long words start at 1,750 (2026-12-08; it was 1,150). The voice's approved takes run at 202 to 218 words a minute,
   * pauses included, so 1,150 words is about 5.5 minutes, under the 470 s that the timing step needs after the voice is
   * paid for. 1,750 words is about 8.0 to 8.7 minutes at that pace, and 2,200 stays under 910 s even at the voice's slowest.
   */
  short: { seconds: [1, 180], scenes: [1, 140], answerWords: 21, answerBy: 7.0, change: 2.0, rehook: [0.35, 0.65], width: 1080, height: 1920, format: "9:16" },
  long: { words: [1750, 2200], seconds: [470, 910], scenes: [40, 130], answerWords: 75, answerBy: 30, change: 3.0, rehookEvery: 170, width: 1920, height: 1080, format: "16:9" },
  sceneWords: 34,
  /** the most words in `hook_text`, and the most quick foreshadow shots in the first scene */
  hookWords: 6, foreshadowShots: 3,
  fps: 60,
  /**
   * Shorts are planned by the builder (src/flat/build.ts), with no AI: the writer returns the builder format, and code
   * turns it and the voice's timing into the shots (2026-12-15). Long videos too, from the same day. A piece whose script
   * was written before the builder format keeps the AI shot planner. Tests of that older path turn this off.
   */
  builder: { short: true, long: true },
  /** a correction starts this soon after the line it corrects, in seconds */
  correctionGap: 3,
  /** Script rewrite rounds after the first draft (2026-12-10: 4, was 2). Soft HOLDs and open findings need the extra room. */
  scriptFixes: 4, shotFixes: 3, postFixes: 2,
  /** times the writer may rewrite words the voice can't read */
  voiceFixes: 2,
  /** Claude calls for one piece, including the one fix round. Over this, the piece is skipped. */
  calls: { short: 60, long: 120 },
  /** times one step may start (resumes and lost runners count), and steps in one piece, so nothing can loop */
  starts: 4, steps: 60,
  /** topics tried for one slot */
  topics: 4,
  /**
   * The fewest hours between a piece being finalized and its slot (launch value, 2026-12-08; it was 48). The publisher
   * uploads YouTube as soon as the piece is queued and schedules it, and the other platforms post at the slot, so 4 hours
   * covers the upload, YouTube's processing and a publisher run that's late or retried. With it, a piece finalized by
   * 09:00 UTC can take the 13:00 UTC Short slot (08:00 in New York), and one finalized by 15:00 UTC the 19:00 UTC long one.
   */
  leadHours: 4,
  /**
   * A safe time to make one piece, in hours: a Short's make job may run for 355 minutes (flat.yml). A failed slot gets
   * a replacement (at most plan.REPLACEMENTS) only while its posting time is at least leadHours plus this far away (planWork).
   */
  makeHours: { short: 6, long: 16 } as Record<"short" | "long", number>,
  /**
   * How many days ahead the planner fills. Each run plans the earliest posting date, from today to this many days ahead,
   * that still has room, one date for each kind. A new or empty schedule starts today, and the buffer then builds up to
   * this many days. 5 (from 2 on 2026-12-10) so exhausted none/skipped slots on today still leave open days.
   */
  planDays: 5,
};
/**
 * Medicine names that may be spoken (voice team, 2026-12-10): only names heard right in at least 80% of the recorded takes
 * that said them. Spoken lines name at most one medicine, and only from this list; others are referred to generically
 * ("a new daily pill", "the newer weekly shot"), while titles, on-screen text and captions may still name them.
 * The evidence on 2026-12-10, real runs 5 and 6, the names listen pack (run 48228376158) and the owner's blind picks from it:
 *   Wegovy: all 6 pack takes right by ear, and with Whisper's spellings of them now approved, run 5's 6 script takes heard
 *     as "wagovi" or "wigovie" count as right too (11 of 12 with a spelling on the list);
 *   semaglutide: the owner approved 3 of 6 pack takes, and Whisper writes "semaglutide" for bad takes too, so a take can't
 *     be proved right by text (docs/FLAT-VOICE.md); tirzepatide 1 of 6 in a script (5 heard as "trisepatide");
 *   retatrutide 4 of 6; orforglipron 0 of 6; glucagon 3 of 3 alone but none in a script yet; Ozempic, Mounjaro, Zepbound,
 *   Rybelsus and Foundayo: no recorded takes yet.
 * A name is added here only when its takes reach 80%.
 */
export const SPOKEN_NAMES: string[] = ["Wegovy"];

/**
 * The real voice says about 3.2 words a second, pauses included (2026-12-11: 24 words ended at 7.55 s, 23 at 7.44 s and
 * 18 at 5.54 s), so a Short's answer gets 21 words to land by 7 s, and the timing check after the paid voice allows this
 * much over, in seconds, so a voice that passed isn't thrown away for a fraction of a second.
 */
export const ANSWER_GRACE = 0.6;

/** `noteProblem`: another format's rule for what fits on screen as a scene's note, and `noteSays` the same rule in words. Flat space has its own, in the kit. */
export type Limits = typeof LIMITS & { noteProblem?: (limits: string[], said: string) => string[]; noteSays?: string; /** a script about no medicine has the advice scene only on its turn, about one in fifteen */ adviceOnItsTurn?: boolean };

/**
 * The script frameworks (the owner's chosen course frameworks, 2026-12-07), adapted to health. Each beat
 * lists the scenes it may have in a Short. A scene whose care isn't "none", or that corrects the line before it, never
 * counts toward a beat's most, so a safety point never has to be cut to fit. Long videos keep the order, with no ranges.
 * The reward is always the last scene, alone.
 */
export const FRAMEWORKS = {
  // A myth is a belief, never a fact, so each myth scene is corrected by the scene straight after it. A Short has exactly
  // one; a long video may pair more myths with their own busts (myth, bust, myth, bust).
  "myth-bust": [
    { beat: "myth", scenes: [1, 1] }, { beat: "bust", scenes: [1, 2] }, { beat: "science", scenes: [2, 140] }, { beat: "fix", scenes: [1, 140] }, { beat: "reward", scenes: [1, 1] },
  ],
  "five-beat-reveal": [
    { beat: "reversal-hook", scenes: [1, 2] }, { beat: "callout", scenes: [1, 2] }, { beat: "bridge", scenes: [1, 1] }, { beat: "mechanism", scenes: [2, 140] },
    { beat: "reframe", scenes: [1, 140] }, { beat: "reward", scenes: [1, 1] },
  ],
  "pattern-interrupt": [
    { beat: "interrupt", scenes: [1, 2] }, { beat: "hook", scenes: [1, 2] }, { beat: "problem", scenes: [2, 140] }, { beat: "value", scenes: [1, 140] }, { beat: "reward", scenes: [1, 1] },
  ],
} as const satisfies Record<string, readonly { beat: string; scenes: readonly [number, number] }[]>;
export type Framework = keyof typeof FRAMEWORKS;
export const FRAMEWORK_NAMES = Object.keys(FRAMEWORKS) as Framework[];
export const BEATS = [...new Set(Object.values(FRAMEWORKS).flatMap(f => f.map(b => b.beat)))];
/** Beats whose lines always carry a claim (or a reported belief), so the fact check may never call them "no claim". */
export const CLAIM_BEATS = ["myth", "bust", "reversal-hook", "interrupt"];

/**
 * The voice's paid API caps (CAPS in python/flat_voice_gemini.py), in US dollars. `job` is the most one voice run may
 * cost. `piece` is the most one piece may spend on its voice: its first voice and the one script fix. Each run counts at
 * its full `job` cap, or at what it reported if that's more, so an overspend shows and is never hidden.
 */
/** A rehearsal can never opt a real release or a Short into a new renderer. */
export const cinematicRehearsal = (s: { mode: Mode; kind: VideoKind }) =>
  s.mode === "test" && s.kind === "long" && process.env.FLAT_V3_TEST === "1";

export const cinematicRender = (s: { mode: Mode; kind: VideoKind }) =>
  (s.mode === "real" && s.kind === "long") || cinematicRehearsal(s);

export const VOICE_COST = { short: { job: 0.25, piece: 0.5 }, long: { job: 1.5, piece: 3.0 } } as const;
/**
 * The most one posting slot (its date and slot: the first piece and every replacement) may spend on paid voice, in
 * pieces' limits: 2 x `piece`, so US$1.00 for a Short slot and US$6.00 for a long one. When the next paid run could pass
 * it, the slot stops for the day before any more AI is spent on it (the owner, 2026-12-16: no wasted credits in loops).
 */
export const VOICE_SLOT_PIECES = 2;
/** Every stop at a slot's voice limit says this, so the planner, the report and the run's outcome know it. */
export const SLOT_VOICE_STOP = "the slot's paid voice limit";
/** How the other two refusals of a paid voice begin: the piece's own limit, and a voice run that stopped (plan.ts reads them) */
export const OWN_VOICE_STOP = "this piece's voice may have cost up to", VOICE_STOPPED = "the voice stopped before";
/**
 * The voice's exit codes that stop a piece's voice for good: it's never started again automatically after these. Exit 6
 * (the finished narration failed) isn't one: it's recorded as "failed", at the job's full cap (make.ts, the voice step's
 * record), so the piece and slot limits count it as if the whole cap was spent, however many rounds it used.
 */
export const VOICE_STOPS: Record<number, string> = { 3: "no good takes", 4: "the cost cap", 5: "Gemini or its key" };

/**
 * The music's peak (2026-12-08): never before bar 1 of the music (`earliest`, in seconds), at least `beforeCare` seconds
 * before any scene whose care isn't "none", on a clearly spoken word (`word` seconds or longer), and at least `end`
 * seconds before the end. The mixer needs a whole bar after the peak, and a Short's loop bar (2 bars of 2.22 s), or 3 bars
 * in a long video (plan_music in python/flat_mix.py); the mixer's own check has the last word. The peak check may move it
 * to another word, `tries` times at most, after which the piece stops.
 */
export const PEAK = { earliest: 2.22, beforeCare: 2, word: 0.15, end: { short: 4.44, long: 6.66 }, tries: 5 } as const;

/** The date of the owner's schedule-and-learn decision. A low score alone never holds a post. */
export const OVERRIDE_DATE = "2026-12-01";
export const ADVICE = "Not personal advice, so ask your prescriber.";
/** Contract: the voice is the only one, and this is the one music mood. */
export const MOOD = "curious";
/** How a builder piece's music-only stop ends, so reuseOf can tell it from the AI planner's (whose next plan may differ). */
export const SAME_PLANS = "The builder makes the same plans from the same script and voice, so the next attempt keeps only the topic";
