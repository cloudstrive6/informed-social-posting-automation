/**
 * Scores a finished piece once, after every check that can block has passed. A low score never blocks it: its lessons go
 * to the next one. But a missing or failed score run does block, because the owner's rule says missing checks are never
 * overridden. All reports stay private.
 *
 * Order: lock a prediction, run the viewer panel, get a separate reviewer's scores, run the scoring tool, and let fixed
 * code sort the result. Then the trust check answers every issue the scores raised, and lessons are saved.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { config } from "../lib/config.js";
import { answerProblems, assertGate, rubric, subject, trustTask, viewerLook, type CheckFile, type FollowupFile, type Raised, type ScoreFile } from "./checks.js";
import { lessonsFor, postAsMade, runGates, type Deps, type FlatStep, type Technical } from "./make.js";
import {
  followupSchema, lessonCheckSchema, lessonsSchema, panelSchema, predictionSchema, reviewSchema, visualSchema,
  type Answer, type Draft, type Lesson, type PostText, type Review,
} from "./schema.js";
import { OVERRIDE_DATE } from "./settings.js";
import { hashOf, Pause, saveJson, Skip, writeWhole, type Piece } from "./state.js";
import { putOnce, readAll, type Store } from "./store.js";
import { python } from "./tools.js";
import { lessonProblems, type Timing } from "./words.js";

/**
 * The only errors that count as a low score. Every one is about a score, a floor, a lower fix round or the channel's
 * bar. Anything else blocks the piece, including a new or reworded error.
 */
const SCORE_ERRORS = [
  /^Virality Score \d+(\.\d+)? below pass \d+(\.\d+)?$/,
  /^brain-system sub-score below \d+(\.\d+)?: [a-z]+ \d+(\.\d+)?(, [a-z]+ \d+(\.\d+)?)*$/,
  /^below floor \d+(\.\d+)?: [a-z]+(, [a-z]+)*$/,
  /^fix round must not score lower: \d+(\.\d+)? is below version [a-z0-9]+ \(\d+(\.\d+)?\)$/,
  /^score must rise: \d+(\.\d+)? is below the channel bar \d+(\.\d+)? \([a-zA-Z0-9-]+( [a-z0-9]+)?\)$/,
];

/** Sorts the scoring tool's result. undefined means it isn't only about scores, so the piece is blocked. */
export function sortScore(result: unknown, errors: unknown): ScoreFile["result"] | undefined {
  if (!Array.isArray(errors) || errors.some(e => typeof e !== "string")) return undefined;
  if (result === "PASS") return errors.length === 0 ? "PASS" : undefined;
  return result === "FAIL" && errors.length > 0 && errors.every(e => SCORE_ERRORS.some(re => re.test(e))) ? "FAIL_SCORE_ONLY" : undefined;
}

export const VIEWERS = { short: 5, long: 12 } as const;
const CHANNEL = "informed", VERSION = "v1";

interface Row {
  channel?: string; video?: string; version?: string; stage?: string; result?: string; errors?: unknown; reconstructed?: boolean; trust_gate?: string;
  vscore?: number; scores?: Record<string, number>; systems?: Record<string, number>; gates?: { sha256?: string }; override?: object;
}
export interface FullScore extends ScoreFile {
  override?: string; vscore: number; areas: Record<string, number>; systems: Record<string, number>; raised: string[]; proposed: Review["lessons"]; row: Row;
}

/** Each part of the score runs once for this exact video. Its answer is saved, so a re-run never gets a second try. */
async function part<T>(p: Piece, file: string, make: () => Promise<T>): Promise<T> {
  if (!p.has(file)) p.write(file, await make());
  return p.json<T>(file);
}

interface Prediction { band: string; p: Record<string, number>; bet: string }
/** Scale the chances so they add up to 1, which the scoring tool requires. */
export function evenOut(x: Prediction): Prediction {
  const sum = Object.values(x.p).reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error("the prediction has no chances");
  return { ...x, p: Object.fromEntries(Object.entries(x.p).map(([k, v]) => [k, v / sum])) };
}

async function score(p: Piece, d: Deps) {
  assertGate(p, d);
  const { kind, id } = p.state, video = p.sha(p.video), dir = `score/${video.slice(0, 16)}`, kit = d.kit();
  if (existsSync(p.path("score")) && readdirSync(p.path("score")).some(x => x !== video.slice(0, 16))) throw new Skip("another version of this video has already been scored");
  const text = postAsMade(p), timing = p.json<Timing>("timing.json"), draft = p.json<Draft>("draft.json");
  const transcript = draft.scenes.map((s, i) => ({ start: timing.scenes[i].start, end: timing.scenes[i].end, text: s.text }));

  // saved before anyone scores the video
  const prediction = await part(p, `${dir}/prediction.json`, async () => ({
    locked_at: new Date(d.now()).toISOString(), video,
    ...evenOut((await d.agent<Prediction>({ name: "flat-predict", schema: predictionSchema, tries: 2, input: { kind, title: text.title, cover: text.cover, transcript } })).out),
  }));

  const look = await viewerLook(p, d, dir);
  const images = [{ file: p.path(p.cover), label: "the cover or thumbnail" }, ...look.pictures];
  const seen = { title: text.title, cover_words: text.cover.words, length_seconds: timing.duration, transcript, on_screen_words: p.json<Technical>("technical.json").on_screen };
  const panel = await part(p, `${dir}/panel.json`, async () => (await d.agent<object>({
    name: "flat-panel", schema: panelSchema(VIEWERS[kind]), tries: 2, images,
    input: { viewers: VIEWERS[kind], audience: config.audience.description, ...seen },
  })).out);

  // the reviewer gets what each score means, but not the weights, the pass score, the floors or anyone else's scores
  const criteria = rubric(kit).criteria.map(({ id: area, name, anchors }) => ({ area, name, anchors }));
  const areas = criteria.map(c => c.area);
  const review = await part(p, `${dir}/review.json`, async () => (await d.agent<Review>({
    name: "flat-review", schema: reviewSchema(areas), tries: 2, images, input: { areas: criteria, panel, ...seen },
  })).out);

  const visual = await part(p, `${dir}/visual.json`, async () => {
    // this one never blocks. If it fails, the record says it wasn't scored.
    try { return (await d.agent<{ scores: Record<string, number>; trust_issues: string[] }>({ name: "flat-visual", schema: visualSchema, tries: 2, images, input: seen })).out; }
    catch (e) { if (e instanceof Pause) throw e; return { scores: {}, trust_issues: [], not_scored: true }; }
  });

  // the scoring tool, on a private copy of the ledger
  const gates = await runGates(p, d), ledger = p.path(`${dir}/ledger.jsonl`), card = p.path(`${dir}/card.json`), report = p.path(`${dir}/gates.json`);
  const old = d.ledger();
  saveJson(report, gates);
  saveJson(card, {
    channel: CHANNEL, video: id, version: VERSION, format: kind, genre: "health", stage: "final", title: text.title,
    scorer: `panel-${VIEWERS[kind]} + reviewer`, trust_gate: "pass", // assertGate() above proved it for this file
    prediction: { band: prediction.band, p: prediction.p, bet: prediction.bet }, inputs: ["frames", "transcript", "on-screen words"], scores: review.scores, notes: review.notes,
  });
  writeWhole(ledger, old.map(r => JSON.stringify(r) + "\n").join(""));
  const tool = (...args: string[]) => d.exec(python(), ["-I", kit.file("score_tool"), ...args], { env: { VIRALITY_LEDGER: ledger }, minutes: 10 });
  const last = (): Row => {
    const rows = readFileSync(ledger, "utf8").split("\n").filter(Boolean);
    if (rows.length !== old.length + 1) throw new Skip("the scoring tool didn't add exactly one record");
    return JSON.parse(rows.at(-1)!);
  };

  const ran = await tool("score", card, "--record", "--gates-json", report);
  let row = last();
  const right = row.channel === CHANNEL && row.video === id && row.version === VERSION && row.stage === "final" && !row.reconstructed && row.trust_gate === "pass"
    && row.gates?.sha256 === video && hashOf(row.scores) === hashOf(review.scores) && typeof row.vscore === "number" && (ran.code === 0) === (row.result === "PASS");
  if (!right) throw new Skip("the scoring record isn't for this exact video and these scores");
  const result = sortScore(row.result, row.errors);
  if (!result) throw new Skip("the score has errors that aren't only about scores");

  if (result === "FAIL_SCORE_ONLY") {
    const words = readFileSync(kit.file("override_words"), "utf8").trim(), day = new Date(d.now()).toISOString().slice(0, 10);
    const o = await tool("override", "--channel", CHANNEL, "--video", id, "--version", VERSION, "--words", words, "--lessons", day);
    row = last();
    if (o.code !== 0 || row.result !== "OVERRIDE" || !row.override) throw new Skip("the owner's override couldn't be recorded");
  }
  // the tool's own publishing check, on the exact file
  const check = await tool("check", "--channel", CHANNEL, "--video", id, "--version", VERSION, "--file", p.path(p.video));
  if (check.code !== 0 || p.sha(p.video) !== video) throw new Skip("the scoring tool's publishing check blocked this file");

  p.write("score.json", {
    result, ...(result === "FAIL_SCORE_ONLY" ? { override: OVERRIDE_DATE } : {}), video, vscore: row.vscore!, areas: review.scores, systems: row.systems ?? {},
    raised: [...review.trust_issues, ...visual.trust_issues, ...(panel as { viewers: { confused_or_misread: string }[] }).viewers.map(v => v.confused_or_misread)],
    proposed: review.lessons, row,
    visual: { blind_review: visual.scores, note: "One AI looked at pictures. It didn't watch the video." },
    sound: { measured: p.json<Technical>("technical.json").measured, note: "Measured from the file. Nobody listened to it, so these aren't voice or music scores." },
  } as FullScore & { visual: object; sound: object });
}

/** A separate trust check answers every issue the panel and reviewers raised. A blocker stops the piece. */
async function followup(p: Piece, d: Deps) {
  assertGate(p, d);
  const s = subject(p, d), file = p.json<FullScore>("score.json"), sha = p.sha("score.json");
  const list: Raised[] = file.raised.map((issue, i) => ({ id: `V${i + 1}`, from: "viewer panel or score reviewer", issue }));
  if (list.length) {
    const answers = await part(p, `followup/${hashOf([s, sha]).slice(0, 12)}.json`, async () => {
      const t = await trustTask(p, d, `followup/${hashOf(s).slice(0, 12)}`, list);
      return (await d.agent<{ answers: Answer[] }>({ name: "flat-trust", schema: followupSchema, images: t.images, input: { ...t.input, only: "Answer the issues. Nothing else is asked this time." } })).out.answers;
    });
    const problems = answerProblems(list, answers);
    if (problems.length) throw new Skip(problems.slice(0, 5).join("; "));
  }
  if (hashOf(subject(p, d)) !== hashOf(s)) throw new Skip("a file changed during the trust check");
  p.write("followup.json", { result: "PASS", subject: s, score: sha } satisfies FollowupFile);
}

// ---------- lessons ----------

export interface LessonResult { lesson: string; piece: string; area: string; before: number; after: number; change: "up" | "same" | "down" }
export interface LessonFile { made: Lesson[]; results: LessonResult[]; failed?: boolean }

/** Did each lesson this piece used raise its own area's score? The overall score doesn't count. */
export function lessonResults(used: Lesson[], areas: Record<string, number>, piece: string): LessonResult[] {
  return used.filter(l => typeof areas[l.area] === "number").map(l => {
    const after = areas[l.area];
    return { lesson: l.id, piece, area: l.area, before: l.before, after, change: after > l.before ? "up" : after < l.before ? "down" : "same" };
  });
}

/** Lessons for the next piece: the newest five for each job, without any that failed to help twice. */
export function activeLessons(all: Lesson[], results: LessonResult[]): Lesson[] {
  const failed = (l: Lesson) => results.filter(r => r.lesson === l.id && r.change !== "up").length >= 2;
  const good = all.filter(l => !failed(l) && !lessonProblems(l.rule).length).sort((a, b) => b.made.localeCompare(a.made) || a.id.localeCompare(b.id));
  return (["script", "shots"] as const).flatMap(who => good.filter(l => l.for === who).slice(0, 5));
}

/** Lessons never block a piece. If they fail, the record says so and the owner is told. */
async function lessons(p: Piece, d: Deps) {
  const s = p.json<FullScore>("score.json"), piece = `${p.state.date}-${p.state.id}`;
  const out: LessonFile = { made: [], results: lessonResults([...lessonsFor(p, "script"), ...lessonsFor(p, "shots")], s.areas, piece) };
  try {
    const picture = p.json<CheckFile>("check-picture.json").issues.map(i => i.problem);
    const made = (await d.agent<{ lessons: Pick<Lesson, "area" | "for" | "rule">[] }>({
      name: "flat-lessons", schema: lessonsSchema(Object.keys(s.areas)), tries: 2, input: { reviewer_ideas: s.proposed, small_picture_faults: picture.slice(0, 30), warnings_this_video_went_on_with: (p.state.warnings ?? []).slice(0, 20) },
    })).out.lessons.filter(l => !lessonProblems(l.rule).length);
    const checks = made.length ? (await d.agent<{ checks: { n: number; keep: boolean }[] }>({ name: "flat-lessons-check", schema: lessonCheckSchema, tries: 2, input: { lessons: made.map((l, n) => ({ n, ...l })) } })).out.checks : [];
    out.made = made.filter((_l, n) => checks.filter(c => c.n === n).length === 1 && checks.find(c => c.n === n)!.keep)
      .map((l, n) => ({ ...l, id: `${piece}-${n + 1}`, before: s.areas[l.area], from: piece, made: new Date(d.now()).toISOString() }));
  } catch (e) {
    if (e instanceof Pause) throw e;
    out.failed = true;
  }
  p.write("lessons-out.json", out);
}

/**
 * Save this piece's private records. Each has its own name, so two jobs at once can't overwrite each other, and saving
 * again changes nothing. Test pieces are never saved here.
 */
export async function saveRecords(store: Store, p: Piece, now: number): Promise<void> {
  const s = p.state, piece = `${s.date}-${s.id}`;
  if (s.mode !== "real" || !p.has("score.json") || !s.steps.score) return;
  const full = p.json<FullScore>("score.json");
  await putOnce(store, `ledger/${full.video}.json`, { at: now, row: full.row });
  await putOnce(store, `reports/${piece}.json`, full);
  if (!p.has("lessons-out.json") || !s.steps.lessons) return;
  const l = p.json<LessonFile>("lessons-out.json");
  for (const x of l.made) await putOnce(store, `lessons/${x.id}.json`, x);
  for (const x of l.results) await putOnce(store, `results/${x.piece}/${x.lesson}.json`, x);
}

/** Every saved score, oldest first. Two jobs saving at once both end up here. */
export const readLedger = async (store: Store) => (await readAll<{ at: number; row: Row }>(store, "ledger/")).sort((a, b) => a.at - b.at).map(x => x.row as object);

const basis = (p: Piece, d: Deps) => [subject(p, d), p.sha("gate.json"), d.kit().hash];

export const scoreSteps: FlatStep[] = [
  { name: "score", needs: "claude", minutes: () => 25, in: basis, out: () => ["score.json"], run: score },
  { name: "followup", needs: "claude", minutes: () => 10, in: (p, d) => [basis(p, d), p.sha("score.json")], out: () => ["followup.json"], run: followup },
  { name: "lessons", needs: "claude", minutes: () => 8, in: p => [p.sha("score.json")], out: () => ["lessons-out.json"], run: lessons },
];
