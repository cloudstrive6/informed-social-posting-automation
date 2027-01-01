/**
 * The final checks of the exact finished piece, the one fix round, and the gate.
 *
 * Each check is a separate agent call that gets only what it needs, and its verdict alone never passes anything. Code
 * checks that every part was answered, and records which video, cover and post text it was for. If any of them changes,
 * the pass no longer counts. A check that fails to run, or misses a planted fault, hasn't passed.
 */
import { createHash } from "node:crypto";
import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Picture, Reply, Task } from "./agent.js";
import { clipName, foundAll, makeControl, type Planted } from "./faults.js";
import { addFindings, findingsOf, notePiece, postAsMade, shotTimes, voiceRefusal, warnPiece, type Deps, type FactFile, type FlatStep, type Technical } from "./make.js";
import { closeLook, glance, LOOK, loopStrip, medicalSpans, realClips, still } from "./media.js";
import { buildItem } from "./release.js";
import {
  ANATOMY_LINES, anatomySchema, type AnatomyResult, copySchema, MEDICAL_PARTS, medicalSchema, PICTURE_LINES, pictureSchema, TRUST_LINES, trustSchema, withOldAnswers,
  type Answer, type CopyResult, type Draft, type Fault, type FixTarget, type Issue, type MedicalResult, type OldAnswer, type PictureResult, type PostText, type Shots, type TrustResult,
} from "./schema.js";
import { blocksAnyway, dropKept, hasKept, keepFinished, keptView, restoreKept, WARN_CHECKS } from "./kept.js";
import { finishOnlyRun } from "./plan.js";
import { shouldFindings, SPOKEN_NAMES, type ShouldFindings } from "./settings.js";
import { flatCodeHash, hashOf, loadJson, nextStep, Pause, RUNS_MOST, Skip, type Piece } from "./state.js";
import type { Kit, RecentVideo } from "./store.js";
import { bare, careProblems, cutVersions, HORMONES, medicineActionProblems, medicinesIn, prescriberLine, settledProblems, SMALL, type Timing } from "./words.js";

// ---------- what a check is for ----------

/** The exact video, cover and posts, worked out from the files on disk every time. */
export interface Subject { video: string; cover: string; posts: Record<string, string>; connected: boolean }
export function subject(p: Piece, d: Deps): Subject {
  const video = p.sha(p.video), cover = p.sha(p.cover);
  if (!video || !cover) throw new Error("the finished video or cover is missing");
  const posts = Object.fromEntries(Object.entries(d.posting.preview(buildItem(p), cover)).map(([k, v]) => [k, v.hash]));
  return { video, cover, posts, connected: d.posting.connected };
}

export type CheckName = "medical" | "picture" | "anatomy" | "trust" | "copy";
export const CHECKS: CheckName[] = ["medical", "picture", "anatomy", "copy", "trust"];
export interface CheckFile {
  check: CheckName; subject: Subject;
  /** NO_RESULT: it failed to run, or missed a planted fault. That's never a pass. */
  result: "PASS" | "FAIL" | "NO_RESULT";
  /** a part that did run found a real problem. It stays a failure even if another part couldn't run. */
  failed: boolean;
  problems: string[]; issues: Issue[]; looked: { frames: number; pictures: number; of: number };
  /** the words and facts it was for */
  words: string;
}
const fileFor = (name: CheckName) => `check-${name}.json`;
const wordsHash = (p: Piece) => hashOf([p.sha("draft.json"), p.sha("facts.json"), p.sha("timing.json"), p.sha("post.json")]);

/** What cancels each check when it changes. The picture check is about the video alone, so new post text doesn't cancel it. */
const scope = (name: CheckName, s: Subject, words: string) => hashOf(name === "picture" ? [s.video] : [s, words]);

const times = (problems: string[], at: string, all: string[], wanted: readonly string[]) => {
  for (const w of wanted) if (all.filter(x => x === w).length !== 1) problems.push(`${at}: ${w} needs exactly one answer`);
  if (all.some(x => !wanted.includes(x))) problems.push(`${at}: there's an answer to something that wasn't asked`);
};
const blocking = (i: { severity: string }) => i.severity !== "tiny";

type Found = Omit<CheckFile, "check" | "subject" | "words">;
type Old = { problems: string[]; issues: Issue[] };
/** The hash of the post text without TikTok's chosen moment: another moment alone never makes an old text a new one. */
export function textSha(p: Piece): string {
  const { tiktok_cover: moment, ...rest } = p.json<PostText>("post.json");
  return moment === undefined ? p.sha("post.json") : createHash("sha256").update(`${JSON.stringify(rest, null, 2)}\n`).digest("hex");
}
/** What this check said of this very post text before it was asked again (reaskOld), if it was. */
const oldOf = (p: Piece, name: CheckName): Old | undefined => { const r = p.state.reasks?.at(-1); return r && r.post === textSha(p) ? r.old[name] : undefined; };
/** Is this the post text that a piece's old answers stopped? It never books, whatever a second answer says: only a new text can. */
const sameOldText = (p: Piece) => !!p.state.reasks?.some(r => r.post === textSha(p));
const OLD_TEXT = "its post text is still the one its old checks stopped";
/** The old findings with no answer yet, each with its id. */
const unanswered = (old: Old) => old.issues.filter(i => i.severity !== "tiny" && i.also_in_video === undefined).map((i, n) => ({ id: `P${n + 1}`, i }));
/** A check's task, with the question about its old findings when it is asked again. Any other task is as it was. */
function asking(p: Piece, name: CheckName, task: { input: object; schema: Parameters<typeof withOldAnswers>[0] }): { input: object; schema: Task["schema"] } {
  const old = oldOf(p, name);
  if (!old) return task;
  return { schema: withOldAnswers(task.schema), input: { ...task.input, old_findings: {
    what_to_do: "Do your whole check as usual. Then answer one more question about each finding here, which this check made earlier of these same files. Nothing was changed since, so each one still stands, whatever you answer. Give each id exactly one entry in `old_answers`: is the same fault also in the video, in what is spoken, on screen or in the pictures? `no` only when you looked and it isn't there; `yes` when it is; `unsure` when you can't tell.",
    findings: unanswered(old).map(({ id, i }) => ({ id, line: i.line, severity: i.severity, problem: i.problem, fix: i.fix })),
  } } };
}
/**
 * The new answer beside the old one, which stands whole: every old finding, failed part, verdict, rule and open line stays,
 * and only each old finding's missing answer is filled in. New findings and problems are added and block as usual. A
 * finding is "no" only when every call that was asked says so, once; one with any other answer, or none, is a problem of its own.
 */
export function withOld(old: Old, r: Found, replies: OldAnswer[][]): Found {
  const asked = unanswered(old), more: string[] = [], said = new Map<Issue, string | undefined>();
  if (!replies.length) more.push("the old findings weren't answered");
  for (const a of replies) times(more, "the old findings", a.map(x => x.finding), asked.map(x => x.id));
  for (const { id, i } of asked) {
    const all = replies.map(a => { const mine = a.filter(x => x.finding === id); return mine.length === 1 ? mine[0].also_in_video : undefined; });
    // a finding listed again, however small, that says something else about the same line or fault is no clear "no" either
    const other = r.issues.find(x => (x.line === i.line || x.problem === i.problem) && x.also_in_video !== "no");
    const answer = !all.length || all.includes(undefined) ? undefined : all.find(x => x !== "no") ?? (other ? "unsure" : "no");
    said.set(i, answer);
    if (answer !== "no") more.push(`old finding ${id} may also be in the video`);
  }
  const issues = [...old.issues.map(i => { const x = said.get(i); return x === undefined ? i : { ...i, also_in_video: x }; }), ...r.issues];
  return { ...r, result: r.result === "NO_RESULT" ? "NO_RESULT" : "FAIL", failed: true, problems: [...new Set([...old.problems, ...r.problems, ...more])], issues: [...new Map(issues.map(i => [hashOf(i), i])).values()] };
}

/** Run one check and save its result for the exact files. They're measured before and after the check. */
async function runCheck(p: Piece, d: Deps, name: CheckName, body: (s: Subject) => Promise<Found & { old?: (OldAnswer[] | undefined)[] }>) {
  const s = subject(p, d), words = wordsHash(p);
  let r: Found & { old?: (OldAnswer[] | undefined)[] };
  try { r = await body(s); }
  catch (e) {
    if (e instanceof Pause) throw e;
    r = { result: "NO_RESULT", failed: false, problems: [`it couldn't run: ${(e as Error).message}`.slice(0, 300)], issues: [], looked: { frames: 0, pictures: 0, of: 0 } };
  }
  if (scope(name, subject(p, d), wordsHash(p)) !== scope(name, s, words)) throw new Skip(`a file changed during the ${name} check`);
  const { old: replies, ...own } = r, before = oldOf(p, name);
  p.write(fileFor(name), { check: name, subject: s, words, ...(before ? withOld(before, own, (replies ?? []).map(x => x ?? [])) : own) } satisfies CheckFile);
}

/** Save each call's answer, so a stopped run continues with the next call and never asks the same one again. */
async function once<T>(p: Piece, file: string, make: () => Promise<T>): Promise<T> {
  if (!p.has(file)) p.write(file, await make());
  return p.json<T>(file);
}

/** Set once a check was asked again for its missing answer (reaskOld), so neither its step nor its saved answers count as done. Empty for every other piece. */
const askedAgain = (p: Piece, name: CheckName) => { const n = (p.state.reasks ?? []).filter(r => r.old[name]).length; return n ? [n] : []; };
/** A new folder for each version of the files, for the one rerun and for a check asked again. */
const roundDir = (p: Piece, name: CheckName, s: Subject) => `${name}/${hashOf([scope(name, s, wordsHash(p)), p.state.rerun.includes(name), ...askedAgain(p, name)]).slice(0, 12)}`;

// ---------- what the checkers see ----------

const spoken = (p: Piece) => {
  const t = p.json<Timing>("timing.json");
  return p.json<Draft>("draft.json").scenes.map((s, i) => ({ scene: s.id, start: t.scenes[i].start, end: t.scenes[i].end, text: s.text, limits: s.limits, care: s.care }));
};
const changes = (p: Piece) => shotTimes(p.json<Shots>("shots.json"), p.json<Timing>("timing.json")).slice(1).map(x => x.start);
const bodies = (p: Piece, d: Deps) => Object.fromEntries(Object.entries(d.posting.preview(buildItem(p), p.sha(p.cover))).map(([k, v]) => [k, v.body]));
/** The form of the channel's prescriber line that code chose for this piece, or that it carries none. The words check already holds every post to it. */
const lineFor = (p: Piece) => prescriberLine(p.json<Draft>("draft.json"), p.state.id);
/** What the final checks are given of the script's fact check. That a finding was let through isn't part of it: they judge for themselves. */
const claims = (p: Piece) => { const { went_on: _w, ...rest } = p.json<FactFile>("facts.json"); return rest; };
/** The should-level findings the script went on with (make.ts onlyShouldLeft). A must-level one never counts. */
const wentOn = (p: Piece, earlier: { id: string; severity: string }[]) => { const ids = p.has("facts.json") ? p.json<FactFile>("facts.json").went_on : undefined; return Array.isArray(ids) ? ids.filter(id => earlier.some(e => e.id === id && e.severity === "should")) : []; };
const total = (p: Piece, d: Deps) => Math.round(p.json<Timing>("timing.json").duration * d.limits.fps);

/** The cover, and the frame TikTok will use as its cover. */
async function covers(p: Piece, d: Deps): Promise<Picture[]> {
  const out: Picture[] = [{ file: p.path(p.cover), label: "the cover or thumbnail" }], ms = buildItem(p).media.tiktok_cover_ms;
  if (ms !== undefined) {
    await still(d.exec, p.path(p.video), ms / 1000, p.path("tiktok-cover.jpg"));
    out.push({ file: p.path("tiktok-cover.jpg"), label: "the frame TikTok shows as its cover" });
  }
  return out;
}

// ---------- medical ----------

export function medicalProblems(r: MedicalResult, earlier: Parameters<typeof settledProblems>[0], scenes: Draft["scenes"]): string[] {
  const out: string[] = [];
  if (r.verdict !== "PASS") out.push(`the verdict is ${r.verdict}`);
  times(out, "what it looked at", r.looked_at.map(x => x.part), MEDICAL_PARTS);
  for (const x of r.looked_at) if (x.result !== "pass") out.push(`${x.part} didn't pass`);
  for (const i of r.issues.filter(blocking)) out.push(`${i.severity}-fix: ${i.problem}`);
  return [...out, ...careProblems(scenes, r.care), ...settledProblems(earlier, r.settled)];
}

/** Failed fixed-list lines of a trust reply that came with no non-tiny finding at all: the check gave no result (as medical). */
export const trustLinesWithoutIssue = (r: TrustResult) =>
  r.issues.some(i => i.severity !== "tiny") || (Array.isArray(r.medicine_actions) && r.medicine_actions.length)
    ? [] : r.lines.filter(x => x.result !== "pass").map(x => `${x.line} failed with no issue`);

/** Failed parts of one medical reply that came with no non-tiny finding at all. */
export const medicalPartsWithoutIssue = (r: MedicalResult) =>
  r.issues.some(i => i.severity !== "tiny") ? [] : r.looked_at.filter(x => x.result !== "pass").map(x => `${x.part} failed with no issue`);

/** One part of a check failing to run mustn't lose what the other parts found. */
async function tryPart<T>(noResult: string[], run: () => Promise<T>): Promise<T | undefined> {
  try { return await run(); }
  catch (e) {
    if (e instanceof Pause) throw e;
    noResult.push(`it couldn't run: ${(e as Error).message}`.slice(0, 300));
    return undefined;
  }
}
const verdict = (noResult: string[], problems: string[]) => ({
  result: noResult.length ? "NO_RESULT" as const : problems.length ? "FAIL" as const : "PASS" as const,
  failed: problems.length > 0, problems: [...new Set([...noResult, ...problems])],
});

const medical = (p: Piece, d: Deps) => runCheck(p, d, "medical", async s => {
  const { kind } = p.state, { duration } = p.json<Timing>("timing.json"), dir = roundDir(p, "medical", s);
  // parts are shorter where the changes are dense, so no call goes over the picture limit
  const spans = medicalSpans(kind, duration, changes(p));
  const earlier = await once(p, `${dir}/earlier.json`, async () => findingsOf(p));
  const onScreen = p.json<Technical>("technical.json").on_screen;
  const noResult: string[] = [], problems: string[] = [], issues: Issue[] = [], old: (OldAnswer[] | undefined)[] = [], looked = { frames: 0, pictures: 0, of: total(p, d) };
  for (const [i, [start, end]] of spans.entries()) {
    const part = await tryPart(noResult, () => once(p, `${dir}/part-${i}.json`, async () => {
      const look = await closeLook(d.exec, { video: p.path(p.video), dir: p.path(`look/${dir}/${i}`), kind, start, end, changes: changes(p), label: `from ${start} s` }, false);
      const images = [...(await covers(p, d)), ...look.pictures];
      const reply = await d.agent<MedicalResult>({
        name: "flat-medical", images, ...asking(p, "medical", { schema: medicalSchema, input: {
          kind, these_pictures_cover: `${start.toFixed(1)} to ${end.toFixed(1)} s of ${duration} s. The text below is for the whole video.`,
          title: postAsMade(p).title, cover_words: postAsMade(p).cover.words,
          spoken: spoken(p), captions: onScreen.filter(x => x.kind === "caption"), on_screen_words: onScreen.filter(x => x.kind !== "caption"),
          claims_and_sources: claims(p), earlier_findings: earlier, posts: bodies(p, d), prescriber_line: lineFor(p),
          // another studio made this film, so its list of words is only as good as what it says it drew
          ...(p.state.hero ? { words_drawn_in_the_film: "`captions` and `on_screen_words` should list every readable word in the frames of the video. A readable word or number in a frame that isn't in them is a `must` issue, with target `shots`. The cover is a separate picture: check `cover_words` and the InforMed channel logo. Check every other word against its own list." } : {}),
        } }),
      });
      return { r: reply.out, frames: look.frames, pictures: images.length, ...(reply.evidenceDigest ? { evidenceDigest: reply.evidenceDigest, opened: reply.opened } : {}) };
    }));
    old.push(part?.r.old_answers);
    if (!part) continue;
    problems.push(...medicalProblems(part.r, earlier, p.json<Draft>("draft.json").scenes)); issues.push(...part.r.issues);
    // a part that failed with no finding of its own says nothing a fix could act on: the check didn't give a result, as the
    // anatomy check's checklist already requires (review 7, 2026-12-17)
    noResult.push(...medicalPartsWithoutIssue(part.r));
    looked.frames += part.frames; looked.pictures += part.pictures;
  }
  return { ...verdict(noResult, problems), issues, looked, old };
});

// ---------- picture ----------

export interface Clip { name: string; start: number; real: boolean; last: boolean }

export { realClips } from "./media.js";

/** The rules for one call. The answers come from code, not from the checker. */
export function pictureProblems(r: PictureResult, clips: Clip[], planted: Planted[], loopShown: boolean, o: { kind: "short" | "long"; length: number; limits: Deps["limits"] }): { noResult: string[]; problems: string[]; faults: (Fault & { at: number })[] } {
  const noResult: string[] = [], problems: string[] = [];
  times(noResult, "clips", r.clips.map(c => c.clip), clips.map(c => c.name));
  for (const c of r.clips) times(noResult, "the checklist", c.checklist.map(x => x.line), PICTURE_LINES);
  const control = clips.find(c => !c.real);
  if (!control || !foundAll(planted, r.clips.find(c => c.clip === control.name)?.faults ?? [], o.kind, o.length, o.limits)) noResult.push("it didn't find both planted faults, so this check doesn't count");
  const faults = clips.filter(c => c.real).flatMap(c => (r.clips.find(x => x.clip === c.name)?.faults ?? []).map(f => ({ ...f, at: c.start })));
  for (const f of faults.filter(x => x.severity === "must")) problems.push(`must-fix at ${(f.at + f.start).toFixed(1)} s: ${f.what}`);
  if (loopShown && r.loop.result === "not_shown") noResult.push("the loop wasn't checked");
  if (loopShown && r.loop.result === "fault") problems.push(`the loop: ${r.loop.why}`);
  return { noResult, problems, faults };
}

const picture = (p: Piece, d: Deps) => runCheck(p, d, "picture", async s => {
  const { kind } = p.state, { duration } = p.json<Timing>("timing.json"), l = LOOK[kind], dir = roundDir(p, "picture", s);
  const length = Math.min(l.clip, duration), starts = realClips(duration, length), video = p.path(p.video), cuts = changes(p);
  const problems: string[] = [], noResult: string[] = [], issues: Issue[] = [], looked = { frames: 0, pictures: 0, of: total(p, d) };
  for (let call = 0; call * l.real < starts.length; call++) {
    const mine = starts.slice(call * l.real, (call + 1) * l.real), loopShown = kind === "short" && mine.includes(starts.at(-1)!);
    const saved = await tryPart(noResult, () => once(p, `${dir}/call-${call}.json`, async () => {
      // the control comes from a part of the video this call isn't checking, so the two can't be compared
      const others = starts.filter(x => mine.every(m => Math.abs(m - x) >= length));
      const pool = others.length ? others : starts;
      const from = pool[randomInt(pool.length)], answerFile = p.path(`look/${dir}/${call}-${clipName()}.mp4`);
      const planted = await makeControl({ run: d.exec, video, kind, start: from, length, file: answerFile, limits: d.limits });
      const clips: Clip[] = [...mine.map(start => ({ name: clipName(), start, real: true, last: start === starts.at(-1) })), { name: clipName(), start: from, real: false, last: false }]
        .sort((a, b) => (a.name < b.name ? -1 : 1)); // the names are random, so this order is too
      const images: Picture[] = [];
      let frames = 0;
      for (const c of clips) {
        const look = await closeLook(d.exec, {
          video: c.real ? video : answerFile, dir: p.path(`look/${dir}/${call}/${c.name}`), kind, label: `clip ${c.name}`,
          start: c.real ? c.start : 0, end: (c.real ? c.start : 0) + length, changes: c.real ? cuts : cuts.map(t => t - from),
        }, true);
        if (c.real) frames += look.frames;
        images.push(...look.pictures);
      }
      if (loopShown) {
        const look = { pictures: [] as Picture[], frames: 0 }, loopDir = p.path(`look/${dir}/${call}/${clips[0].name}/loop`);
        mkdirSync(loopDir, { recursive: true });
        await loopStrip(d.exec, { video, dir: loopDir, kind, start: 0, end: duration, changes: [], label: "the video" }, duration, look);
        images.push(...look.pictures); frames += look.frames;
      }
      const reply = await d.agent<PictureResult>({
        name: "flat-picture", schema: pictureSchema, images,
        input: {
          method: readFileSync(d.kit().file("picture_guide"), "utf8"),
          video_size: `${d.limits[kind].width}x${d.limits[kind].height}`, clip_seconds: length, clips: clips.map(c => c.name), checklist: PICTURE_LINES,
          loop: loopShown ? "shown after the clips" : "not shown",
        },
      });
      return { out: reply.out, clips, planted, frames, pictures: images.length };
    }));
    if (!saved) continue;
    const r = pictureProblems(saved.out, saved.clips, saved.planted, loopShown, { kind, length, limits: d.limits });
    noResult.push(...r.noResult); problems.push(...r.problems);
    issues.push(...r.faults.map(f => ({ line: `picture at ${(f.at + f.start).toFixed(1)} to ${(f.at + f.end).toFixed(1)} s`, severity: f.severity, problem: f.what, fix: f.fix, target: "shots" as const })));
    if (r.problems.some(x => x.startsWith("the loop"))) issues.push({ line: "the loop", severity: "must", problem: saved.out.loop.why, fix: "Choose a first and last shot that match.", target: "shots" });
    looked.frames += saved.frames; looked.pictures += saved.pictures;
  }
  return { ...verdict(noResult, problems), issues, looked };
});

// ---------- anatomy: the frame accuracy gate (coordinator, 2026-12-08) ----------

/** The most frames in one anatomy call. A long video is split into several calls. */
export const ANATOMY_FRAMES = 40;
/** Parts that draw organs, vessels or airways themselves, whatever their subject. */
const ORGAN_PARTS = ["breathe-out", "blood-route", "oxygen-in", "routes", "reveal", "travel", "follow", "wave", "signal", "hero-scene"];
export interface Sample { t: number; shot: string; why: "middle" | "late" | "change" }

/**
 * The frames the anatomy check sees: the middle of every shot, 80% of the way into any shot over 3 s (things that only
 * show mid-move), and the middle of every change into or out of an organ shot (the kit's changes are centred on the cut,
 * so that's the cut's time). Times are rounded to the frame, and no time is taken twice.
 */
export function anatomySamples(times: { id: string; start: number; end: number }[], shots: Shots["shots"], raw: any, duration: number): Sample[] {
  const organs = new Set(Object.entries(raw?.subjects ?? {}).filter(([k, s]: [string, any]) => s?.group === "anatomy" && k !== "cell").map(([k]) => k));
  const body = new Set(Object.entries(raw?.worldGuide ?? {}).filter(([, w]: [string, any]) => w?.kind === "body").map(([k]) => k));
  const organShot = (i: number) => { const x = shots[i]; return !!x && (ORGAN_PARTS.includes(x.part) || organs.has(String(x.props?.subject)) || body.has(String(x.props?.world))); };
  const out: Sample[] = [], seen = new Set<number>();
  const add = (t: number, shot: string, why: Sample["why"]) => { const f = Math.min(Math.round(t * 60), Math.round(duration * 60) - 1); if (f >= 0 && !seen.has(f)) { seen.add(f); out.push({ t: f / 60, shot, why }); } };
  times.forEach((x, i) => {
    if (i > 0 && (organShot(i) || organShot(i - 1))) add(x.start, `${times[i - 1].id}>${x.id}`, "change");
    add((x.start + x.end) / 2, x.id, "middle");
    if (x.end - x.start > 3) add(x.start + 0.8 * (x.end - x.start), x.id, "late");
    // a hero shot is a whole scene, with cuts and camera moves inside it, so it's seen every 1.5 s
    if (shots[i]?.part === "hero-scene") for (let t = x.start + 0.75; t < x.end; t += 1.5) add(t, x.id, "late");
  });
  return out.sort((a, b) => a.t - b.t);
}

/** What the checker is told about one frame: its time, its shot, what the shot asked the kit to draw, and the words. */
export const anatomyLabel = (name: string, x: Sample, shot: Shots["shots"][number] | undefined, said: string, shown: string[]) =>
  `frame ${name}: ${x.t.toFixed(2)} s, ${x.why === "change" ? `the change from shot ${x.shot.replace(">", " to shot ")}` : `shot ${x.shot}${x.why === "late" ? ", late in the shot" : ""}`}. `
  + `Drawn: ${shot ? `${shot.part} in ${shot.props?.world ?? "?"}${shot.props?.subject ? `, subject ${shot.props.subject}` : ""}` : "?"}. Spoken: "${said}". On screen: ${JSON.stringify(shown)}`;

/** The rules for one anatomy call: every line answered once, and every failed line has an issue. Must-fixes block. */
export function anatomyProblems(r: AnatomyResult, frames: string[]): { noResult: string[]; problems: string[] } {
  const noResult: string[] = [], problems: string[] = [];
  times(noResult, "the anatomy checklist", r.checklist.map(x => x.line), ANATOMY_LINES);
  for (const c of r.checklist) if (c.result === "fail" && !r.issues.some(i => i.line === c.line && i.severity !== "tiny")) noResult.push(`${c.line} failed with no issue`);
  for (const i of r.issues) if (!frames.includes(i.frame)) noResult.push(`an issue names a frame it wasn't shown (${i.frame.slice(0, 12)})`);
  for (const i of r.issues.filter(x => x.severity === "must")) problems.push(`must-fix at ${i.at.toFixed(1)} s (${i.line}): ${i.problem}`.slice(0, 400));
  return { noResult, problems };
}

const anatomy = (p: Piece, d: Deps) => runCheck(p, d, "anatomy", async s => {
  const { kind } = p.state, timing = p.json<Timing>("timing.json"), shots = p.json<Shots>("shots.json"), dir = roundDir(p, "anatomy", s);
  const samples = anatomySamples(shotTimes(shots, timing), shots.shots, d.supported().catalogue.raw, timing.duration);
  if (!samples.length) throw new Error("there are no frames to check");
  const said = (t: number) => {
    const scene = timing.scenes.find(c => t >= c.start - 0.3 && t <= c.end + 0.3);
    return scene ? p.json<Draft>("draft.json").scenes.find(c => c.id === scene.id)?.text ?? "" : "";
  };
  const shown = (t: number) => p.json<Technical>("technical.json").on_screen.filter(x => x.kind !== "caption" && t >= x.start && t <= x.end).map(x => x.text);
  const noResult: string[] = [], problems: string[] = [], issues: Issue[] = [], looked = { frames: 0, pictures: 0, of: total(p, d) };
  for (let call = 0; call * ANATOMY_FRAMES < samples.length; call++) {
    const mine = samples.slice(call * ANATOMY_FRAMES, (call + 1) * ANATOMY_FRAMES);
    const part = await tryPart(noResult, () => once(p, `${dir}/call-${call}.json`, async () => {
      const folder = p.path(`look/${dir}/${call}`);
      mkdirSync(folder, { recursive: true });
      const images: Picture[] = call === 0 ? (await covers(p, d)).map((c, i) => ({ ...c, label: `frame c${i + 1}: ${c.label}` })) : [];
      const frames = images.map((_, i) => `c${i + 1}`);
      for (const [n, x] of mine.entries()) {
        const name = `f${call * ANATOMY_FRAMES + n + 1}`, file = join(folder, `${name}.jpg`), shot = shots.shots.find(y => y.id === x.shot.split(">").at(-1));
        await still(d.exec, p.path(p.video), x.t, file, true);
        images.push({ file, label: anatomyLabel(name, x, shot, said(x.t), shown(x.t)) });
        frames.push(name);
      }
      const reply = await d.agent<AnatomyResult>({ name: "flat-anatomy", schema: anatomySchema, images, input: { kind, video_seconds: timing.duration, rubric_lines: ANATOMY_LINES, frames } });
      return { r: reply.out, frames, pictures: images.length };
    }));
    if (!part) continue;
    const r = anatomyProblems(part.r, part.frames);
    noResult.push(...r.noResult); problems.push(...r.problems);
    issues.push(...part.r.issues.map(i => ({ line: `frame at ${i.at.toFixed(1)} s, ${i.line}`, severity: i.severity, problem: i.problem, fix: i.fix, target: i.target })));
    looked.frames += part.frames.length; looked.pictures += part.pictures;
  }
  return { ...verdict(noResult, problems), issues, looked };
});

// ---------- post text and cover ----------

interface Rubric { trust_gate: string[]; criteria: { id: string; name: string; anchors: Record<string, string> }[] }
export const rubric = (kit: Kit) => loadJson<Rubric>(kit.file("rubric"));
export const trustRules = (kit: Kit) => {
  const rules = rubric(kit).trust_gate;
  if (!Array.isArray(rules) || !rules.length) throw new Error("the kit has no trust rules");
  return rules.map((rule, i) => ({ rule: i + 1, text: rule }));
};

/** the findings a post-only round is for, on the piece's record (make.ts addFindings) */
const POST_ROUND = "post-round";
export function copyProblems(r: CopyResult, posts: string[], earlier: Parameters<typeof settledProblems>[0] = []): string[] {
  const out: string[] = [];
  times(out, "posts", r.posts.map(x => x.post), posts);
  for (const x of r.posts) for (const k of ["facts", "trust", "cuts", "settings"] as const) if (x[k] !== "pass") out.push(`${x.post}: ${k} didn't pass`);
  if (r.cover.result !== "pass") out.push("the cover didn't pass");
  for (const i of r.issues.filter(blocking)) out.push(`${i.severity}-fix: ${i.problem}`);
  return [...out, ...settledProblems(earlier, r.settled)];
}

const copy = (p: Piece, d: Deps) => runCheck(p, d, "copy", async s => {
  const dir = roundDir(p, "copy", s), text = postAsMade(p), images = await covers(p, d);
  // only a post-only round gives this check findings to settle: the one it stopped the piece on may be its own
  const earlier = await once(p, `${dir}/earlier.json`, async () => findingsOf(p).filter(f => f.from.startsWith(`${POST_ROUND}-`)));
  const r = await once(p, `${dir}/answer.json`, async () => (await d.agent<CopyResult>({
    name: "flat-copy", images, ...asking(p, "copy", { schema: copySchema, input: {
      kind: p.state.kind, posts_as_sent: bodies(p, d), cut_versions: cutVersions(text, p.state.kind), cover: text.cover,
      prescriber_line: lineFor(p), video_words: spoken(p), key_warning: p.json<Draft>("draft.json").key_warning, claims_and_sources: claims(p).out.claims, earlier_findings: earlier,
      trust_rules: trustRules(d.kit()), ethics: readFileSync(d.kit().file("ethics"), "utf8"),
    } }),
  })).out);
  return { ...verdict([], copyProblems(r, Object.keys(s.posts), earlier)), issues: r.issues, looked: { frames: 0, pictures: images.length, of: 0 }, old: [r.old_answers] };
});

// ---------- trust ----------

export interface Raised { id: string; from: string; issue: string }

/** Everything any other checker raised, however small. The trust check must answer every one. */
export function raised(p: Piece): Raised[] {
  const list: Omit<Raised, "id">[] = [
    ...findingsOf(p).map(f => ({ from: "script check", issue: `${f.severity}, "${f.line}": ${f.problem}` })),
    ...claims(p).out.claims.filter(c => c.wrong_readings.trim().length > 3).map(c => ({ from: "script check, possible wrong reading", issue: `"${c.text}": ${c.wrong_readings}` })),
    ...p.json<Technical>("technical.json").warnings.map(w => ({ from: "technical check", issue: String(w) })),
    ...(["medical", "picture", "copy"] as const).flatMap(name => {
      const c = p.json<CheckFile>(fileFor(name));
      return [...c.issues.map(i => `${i.severity}, ${i.line}: ${i.problem}`), ...(c.issues.length ? [] : c.problems)].map(issue => ({ from: `${name} check`, issue }));
    }),
  ];
  return list.map((x, i) => ({ id: `T${i + 1}`, ...x }));
}

export function answerProblems(list: Raised[], answers: Answer[]): string[] {
  const out: string[] = [];
  times(out, "issues", answers.map(a => a.issue), list.map(x => x.id));
  for (const a of answers) if (a.decision === "blocker") out.push(`issue ${a.issue} is a blocker: ${a.why}`);
  return out;
}

const MEDICINE_ACTION = "It tells or invites the viewer to change a medicine or its dose";
/** Each sentence the trust check found that tells the viewer to change a medicine, as a must-fix the one fix round can answer: the post text when it was in a post, the script when it was spoken or on screen. */
export const medicineIssues = (r: TrustResult): Issue[] => (Array.isArray(r.medicine_actions) ? r.medicine_actions : []).map(x => ({
  line: `${x.where}: ${x.text}`.slice(0, 400), severity: "must" as const, problem: `${MEDICINE_ACTION}: ${x.why}`.slice(0, 1500),
  fix: "Remove it, or say what a trial found or what a prescriber can do for them.", target: placeOf(x.where), ...(x.also_in_video === undefined ? {} : { also_in_video: x.also_in_video }),
}));
/**
 * Which fix answers a medicine action the trust check found (2026-12-16 review). The script, and so a new paid voice, only
 * for an explicit spoken or on-screen place (spoken, on_screen, a scene id such as s3, or hook) with no platform or post word
 * in it. Everything else goes to a fresh post text: a platform or post word anywhere ("the facebook caption", "Instagram Reel
 * caption"), and any place it can't name. There is one fix round, so an unknown place gets the post fix only: if the recheck
 * still lists the sentence, the piece stops after the one fix. It is never sent only to the path that can buy a voice.
 */
const POST_WORD = /\b(?:youtube|instagram|tiktok|facebook|reels?|shorts?|posts?|captions?|descriptions?|titles?|covers?|tags?|hashtags?)\b/i;
const SCRIPT_PLACE = /^(?:spoken|on[_ -]?screen|s\d+|hook)\b/i;
export const placeOf = (where: string): "script" | "post" => (SCRIPT_PLACE.test(where.trim()) && !POST_WORD.test(where) ? "script" : "post");
export function trustProblems(r: TrustResult, rules: number, list: Raised[]): string[] {
  const out: string[] = [];
  times(out, "the fixed list", r.lines.map(x => x.line), TRUST_LINES);
  times(out, "the trust rules", r.gate.map(x => String(x.rule)), Array.from({ length: rules }, (_, i) => String(i + 1)));
  for (const x of r.lines) if (x.result !== "pass") out.push(`${x.line} didn't pass`);
  for (const x of r.gate) if (x.result !== "pass") out.push(`trust rule ${x.rule} didn't pass`);
  for (const i of r.issues.filter(blocking)) out.push(`${i.severity}-fix: ${i.problem}`);
  out.push(...medicineActionProblems(r.medicine_actions));
  return [...out, ...answerProblems(list, r.answers)];
}

/**
 * Only the faults in the shape of a trust answer: a fixed line, a trust rule or a raised issue answered no times or
 * twice, or an answer to something that wasn't asked. Never a finding about the video or the post.
 */
export function trustShapeProblems(r: TrustResult, rules: number, list: Raised[]): string[] {
  const out: string[] = [];
  times(out, "the fixed list", r.lines.map(x => x.line), TRUST_LINES);
  times(out, "the trust rules", r.gate.map(x => String(x.rule)), Array.from({ length: rules }, (_, i) => String(i + 1)));
  times(out, "issues", r.answers.map(a => a.issue), list.map(x => x.id));
  return out;
}

/** What the trust check, and later the scores, see of the video. */
export const viewerLook = (p: Piece, d: Deps, dir: string, more: number[] = []) =>
  glance(d.exec, { video: p.path(p.video), dir: p.path(`look/${dir}`), kind: p.state.kind, changes: [...new Set([...changes(p), ...more])].sort((a, b) => a - b), label: "" }, p.json<Timing>("timing.json").duration);
/**
 * The seconds the trust check must see on top of the shot changes: each on-screen note's start, and each caption that
 * starts while a note is up, so a note and the words beside it are seen together (2026-12-17: a note naming one
 * hormone over a caption describing another was seen only by the follow-up, after scoring).
 */
export function noteTimes(on: Technical["on_screen"]): number[] {
  const notes = on.filter(x => x.kind !== "caption");
  return [...new Set([...notes.map(x => x.start), ...on.filter(x => x.kind === "caption" && notes.some(n => x.start >= n.start && x.start < n.end)).map(x => x.start)])].sort((a, b) => a - b);
}

/** What the pull step saves for the trust check: the channel's recent videos. */
export interface RecentForTrust { this_format: RecentVideo[]; published_by_the_channel: { date: string; kind: string; topic: string; title: string }[] }
export const RECENT_VIDEOS = "recent-videos.json";
/**
 * One trust rule is about near copies of the channel's own recent videos, so the check can't answer it without them. They
 * were never in its input: it was refused for a missing list, not for the video. No list still means no result.
 */
export function recentForTrust(p: Piece): RecentForTrust {
  const r = p.has(RECENT_VIDEOS) ? p.json<Partial<RecentForTrust>>(RECENT_VIDEOS) : undefined;
  if (!Array.isArray(r?.this_format) || !Array.isArray(r.published_by_the_channel)) throw new Error(`${RECENT_VIDEOS} is missing or damaged, so the trust check can't compare this video with the recent ones`);
  return r as RecentForTrust;
}
/** The channel's newest published videos, any format, from its public list (carousels aren't videos). A list that can't be read throws. */
export function publishedVideos(list: unknown, most = 12): RecentForTrust["published_by_the_channel"] {
  if (!Array.isArray(list)) throw new Error("the list of published videos can't be read");
  return (list as { date: string; kind: string; topic: string; title?: string }[]).filter(x => x.kind === "short" || x.kind === "long").sort((a, b) => a.date.localeCompare(b.date)).slice(-most)
    .map(x => ({ date: x.date, kind: x.kind, topic: x.topic, title: x.title ?? "" }));
}

/** Everything a trust question needs, apart from the issues. */
export async function trustTask(p: Piece, d: Deps, dir: string, issues: Raised[]): Promise<{ input: object; images: Picture[]; frames: number }> {
  const recent = recentForTrust(p);
  const look = await viewerLook(p, d, dir, noteTimes(p.json<Technical>("technical.json").on_screen)), text = postAsMade(p);
  return {
    images: [...(await covers(p, d)), ...look.pictures], frames: look.frames,
    input: {
      kind: p.state.kind, title: text.title, cover: text.cover, posts_as_sent: bodies(p, d), cut_versions: cutVersions(text, p.state.kind), prescriber_line: lineFor(p),
      spoken: spoken(p), on_screen_words: p.json<Technical>("technical.json").on_screen.filter(x => x.kind !== "caption"),
      claims_and_sources: claims(p).out.claims, recent_videos: recent, trust_rules: trustRules(d.kit()),
      ethics: readFileSync(d.kit().file("ethics"), "utf8"), channel: readFileSync(d.kit().file("channel"), "utf8"), issues_to_answer: issues,
    },
  };
}

const trust = (p: Piece, d: Deps) => runCheck(p, d, "trust", async s => {
  const dir = roundDir(p, "trust", s), list = raised(p), key = hashOf(list).slice(0, 8);
  const r = await once(p, `${dir}/answer-${key}.json`, async () => {
    const t = await trustTask(p, d, dir, list);
    const ask = async () => (await d.agent<TrustResult>({ name: "flat-trust", ...asking(p, "trust", { schema: trustSchema, input: t.input }), images: t.images } satisfies Task) as Reply<TrustResult>).out;
    let out = await ask();
    // An answer that skips or repeats a question says nothing about the video, so the same question is asked once more
    // and that answer is judged by the same rules (2026-12-24: a finished Short stopped on two questions left blank).
    if (trustShapeProblems(out, trustRules(d.kit()).length, list).length) {
      console.error(`[${p.state.piece}] trust: its answer skipped or repeated a question, so it is asked once more`);
      out = await ask();
    }
    return { out, frames: t.frames, pictures: t.images.length };
  });
  return { ...verdict(trustLinesWithoutIssue(r.out), trustProblems(r.out, trustRules(d.kit()).length, list)), issues: [...r.out.issues, ...medicineIssues(r.out)], looked: { frames: r.frames, pictures: r.pictures, of: total(p, d) }, old: [r.out.old_answers] };
});

// ---------- the gate and the one fix round ----------

/** Why the checks don't all pass for the exact files on disk. An empty list means they do. */
export function checkProblems(p: Piece, d: Deps): string[] {
  const out: string[] = [], s = subject(p, d), words = wordsHash(p);
  const t = p.json<Technical>("technical.json");
  if (t.result !== "PASS" || t.problems.length) out.push("the technical check didn't pass");
  if (t.video !== s.video || t.cover !== s.cover) out.push("the technical check was for other files");
  if (sameOldText(p)) out.push(OLD_TEXT);
  for (const name of CHECKS) {
    const c = p.json<CheckFile>(fileFor(name));
    if (c.check !== name || c.result !== "PASS" || c.failed !== false || c.problems.length) out.push(`the ${name} check didn't pass`);
    if (scope(name, c.subject, c.words) !== scope(name, s, words)) out.push(`the ${name} check was for other files or words`);
  }
  return out;
}

/** Every fix the failed checks allow, or why there isn't one. */
export function planFix(files: CheckFile[]): { fix: Partial<Record<FixTarget, Issue[]>>; rerun: CheckName[]; why?: string } {
  const fix: Partial<Record<FixTarget, Issue[]>> = {}, rerun: CheckName[] = [];
  for (const c of files.filter(x => x.result !== "PASS")) {
    // it may run again only if nothing that did run found a problem. Otherwise, that problem must be fixed first.
    if (c.result === "NO_RESULT" && !c.failed) { rerun.push(c.check); continue; }
    const must = c.issues.filter(i => (c.check === "picture" || c.check === "anatomy" ? i.severity === "must" : blocking(i)));
    if (!must.length) return { fix, rerun, why: `the ${c.check} check failed and gave no fix: ${c.problems.slice(0, 3).join("; ")}` };
    for (const i of must) {
      if (i.target === "none") return { fix, rerun, why: `the ${c.check} check found a problem that can't be fixed: ${i.problem}` };
      (fix[i.target] ??= []).push(i);
    }
  }
  return { fix, rerun };
}

// ---------- what blocks, the last finished set and the fallback (2026-12-17) ----------

/** The checks whose should-level findings follow the owner's setting (settings.ts shouldFindings). */
const SHOULD_CHECKS = WARN_CHECKS;
/** The gate's record: PASS, a fix round, or WARN (the set books with warnings; nothing in it blocks). */
export interface GateFile { result: "PASS" | "FIX" | "WARN"; subject?: Subject; basis?: string; why?: string }
const gateBasis = (p: Piece) => hashOf([CHECKS.map(n => p.sha(fileFor(n))), p.sha("technical.json")]);

/**
 * What stands against the finished set on disk now: what blocks it and what only warns, in the checks' own words (they
 * stay in the piece's private state, the owner's alerts and the next video's lessons; the public log gets counts only).
 * Always blocking: must-level findings (medical, trust, anatomy, picture and copy), the copy check's cover and fact rules,
 * a check that gave no result or was for other files, and a technical fault. With "block", every check that didn't pass
 * blocks, exactly as before the setting. With "warn", should-level findings of the medical, trust and copy checks, and
 * the parts of a failed check that only repeat them, become warnings. Picture and anatomy should-fixes never fail a
 * check, so they are warnings either way.
 */
export function standing(p: Piece, d: Deps, mode: ShouldFindings = shouldFindings()): { blocking: string[]; warnings: string[] } {
  const blocking: string[] = [], warnings: string[] = [], s = subject(p, d), words = wordsHash(p);
  const t = p.json<Technical>("technical.json");
  if (t.result !== "PASS" || t.problems.length) blocking.push("the technical check didn't pass");
  if (t.video !== s.video || t.cover !== s.cover) blocking.push("the technical check was for other files");
  const earlier = findingsOf(p);
  for (const name of CHECKS) {
    const c = p.json<CheckFile>(fileFor(name));
    if (c.check !== name || scope(name, c.subject, c.words) !== scope(name, s, words)) { blocking.push(`the ${name} check was for other files or words`); continue; }
    const failed = c.result !== "PASS" || c.failed !== false || c.problems.length > 0;
    if (c.result === "NO_RESULT") blocking.push(`the ${name} check gave no result`);
    // a check that passed: its should-fixes (picture and anatomy list them without failing) are warnings
    if (!failed) { for (const i of c.issues) if (i.severity !== "tiny") warnings.push(`${name}: ${i.severity}-fix: ${i.problem}`); continue; }
    // a must-fix always blocks, even if a check didn't list it as a problem line
    for (const i of c.issues) if (i.severity === "must") blocking.push(`${name}: must-fix: ${i.problem}`);
    for (const x of c.problems) {
      const kind = problemKind(c, x, earlier, mode, wentOn(p, earlier));
      if (kind !== "skip") (kind === "block" ? blocking : warnings).push(`${name}: ${x}`);
    }
    // "block" is exactly the rule before the setting: any check that didn't pass stops the piece
    if (mode === "block") blocking.push(`the ${name} check didn't pass`);
  }
  if (sameOldText(p)) blocking.push(OLD_TEXT);
  return { blocking: [...new Set(blocking)].map(x => x.slice(0, 400)), warnings: [...new Set(warnings)].map(x => x.slice(0, 400)) };
}

/**
 * One problem line of a failed check. A line that names a finding blocks by its severity. With "warn", a line that only
 * repeats should-fixes (a REVISE verdict, a medical part, a post's cuts or settings, an earlier should-fix still open)
 * warns, but only when the check found should-fixes and no must-fix; anything else (trust rules, facts, the cover, a
 * check that couldn't run) blocks.
 */
/**
 * The trust check's fixed-list lines that may warn under "warn", and the should-fix each one can repeat: its fix target,
 * and for the title and cover also the element itself, named in the finding's own place ("line", review 12). The place is
 * free text written by the checker, so only the plain word counts; without it the line blocks (never a guess). Every
 * other line always blocks.
 */
export const TRUST_WARN_LINES: Readonly<Record<string, { targets: readonly FixTarget[]; place?: RegExp }>> = {
  title_matches: { targets: ["post"], place: /\btitles?\b/i },
  cover_matches: { targets: ["post"], place: /\b(?:covers?|thumbnails?)\b/i },
  opening_matches: { targets: ["script", "shots"] },
};
/** Does this should-fix repeat what that failed trust line says? */
export const repeatsLine = (line: string, i: Pick<Issue, "severity" | "target" | "line">): boolean => {
  const w = TRUST_WARN_LINES[line];
  return !!w && i.severity === "should" && w.targets.includes(i.target) && (!w.place || w.place.test(i.line ?? ""));
};
/**
 * Medical parts that warn only beside a should-fix with one of these fix targets (review 14). The claims and sources have
 * no place of their own in a finding, so the pair is by target: a claim is fixed in the spoken words ("script"), or the
 * finding names no element to fix ("none"). Beside only a shots or post should-fix, or with no should-fix, it blocks.
 */
export const MEDICAL_PAIRED_PARTS: Readonly<Record<string, readonly FixTarget[]>> = { sources_and_claims: ["script", "none"] };
function problemKind(c: CheckFile, x: string, earlier: { id: string; severity: string }[], mode: ShouldFindings, carried: string[] = []): "skip" | "block" | "warn" {
  const sev = /^(must|should|tiny)-fix(: | at )/.exec(x)?.[1];
  if (sev) return sev === "tiny" ? "skip" : sev === "must" || mode === "block" || !SHOULD_CHECKS.includes(c.check) ? "block" : "warn";
  if (mode === "block") return "block";
  const onlyShould = c.result === "FAIL" && c.issues.some(i => i.severity === "should") && !c.issues.some(i => i.severity === "must");
  // the script went on with this very finding by the owner's setting, so the medical check still seeing it says nothing new:
  // it warns even when the check didn't list it again among its own findings (2026-12-29). Beside a must-fix it blocks
  const open = (y: string) => { const id = /^earlier finding (F\d+) is still open$/.exec(y)?.[1]; return !!id && carried.includes(id); };
  if (c.check === "medical" && c.result === "FAIL" && !c.issues.some(i => i.severity === "must") && (open(x) || (x === "the verdict is REVISE" && c.problems.some(open)))) return "warn";
  if (!onlyShould) return "block";
  if (c.check === "medical") {
    const part = /^([a-z_]+) didn't pass$/.exec(x)?.[1];
    const paired = part ? MEDICAL_PAIRED_PARTS[part] : undefined;
    if (x === "the verdict is REVISE" || (part && !paired)) return "warn";
    if (paired) return c.issues.some(i => i.severity === "should" && paired.includes(i.target)) ? "warn" : "block";
    const f = /^earlier finding (F\d+) is still open$/.exec(x);
    if (f) return earlier.find(e => e.id === f[1])?.severity === "should" ? "warn" : "block";
  }
  // only the misleading-level lines may warn, and only when a should-fix that line could repeat is in the same result
  // (review 11). Safety, copied work, privacy, the AI label, platform rules and the channel's never list always block, as
  // do a trust rule that didn't pass, a missing or repeated line or rule, a medicine action and an unanswered finding
  // (the owner, 2026-12-17 NZ: "Yes, trust warns too", for should-fixes likely to mislead)
  if (c.check === "trust") {
    const line = /^([a-z_]+) didn't pass$/.exec(x)?.[1];
    if (line && c.issues.some(i => repeatsLine(line, i))) return "warn";
  }
  return "block";
}

// ---------- the post-only round ----------

/** a place a viewer reads beside the video, never in it. Read after quoted words are taken out: a spoken line may hold "cover" or "post" */
const POST_PLACE = /\b(?:youtube|instagram|tiktok|facebook|reels?|posts?|captions?|descriptions?|titles?|covers?|thumbnails?|tags?|hashtags?)\b/i;
/**
 * Any other part of the piece, as a checker may name it: the script and its lines, the voice, the pictures, the music, a
 * time. A finding that mentions one in its place, its problem or its fix may be about that part, and a new post text can't
 * answer that (review 31: "the script makes the claim too" got a new post text, and the video kept the claim). A second
 * guard only: no list holds every word for it, so the checker's own answer comes first (also_in_video, review 32). Wide on
 * purpose: a word too many only keeps the ordinary stop.
 */
const OTHER_PART = new RegExp("\\b(?:" + [
  "scripts?|scripted|lines?|narrat\\w+|voic\\w+|re-?voic\\w+|voice-?over|spoken|speak\\w*|speech|says? (?:it )?aloud|audio|sounds?|soundtrack|music\\w*|songs?|dialogue|transcripts?|subtitles?",
  "videos?|clips?|footage|films?|movies?|scenes?|shots?|frames?|pictur\\w+|images?|imagery|visual\\w*|draw\\w*|drew|re-?draw\\w*|re-?drew|show\\w*|animat\\w+|re-?animat\\w+|renders?|render\\w+|re-?render\\w*|illustrat\\w+|diagrams?|graphics?|storyboards?",
  "organs?|anatom\\w+|labels?|on[- _]?screen|burn(?:ed|t)[- ]in|re-?(?:record|shoot|cut)\\w*|record\\w*|upside|mirrored|blurr\\w*|colou?rs?|shapes?|hooks?|openings?|intros?|outros?|endings?",
  "shorts?|reels?|screens?|hears?|heard|hearing|listen\\w*|said|aloud|overlay\\w*|presenters?|speakers?|commentary|explanation|key warnings?|warnings?|drafts?|written source|at source|source text|flip\\w*|backwards?",
  "(?:liver|kidney|heart|lung|stomach|gut|brain|pancreas|muscle|bone|cell|vein|arter(?:y|ie)|nerve|skin|intestine|bowel|colon|thyroid|eye|spine)s?\\b.*\\b(?:side|left|right(?!-population| population| for you)|place|position|above|below|behind|looks?|upside)",
  "both|re-?ma(?:k|d)e|re-?do(?:ne)?|twice|as well|too(?=\\s*(?:[.,;:!?)]|$))|piece|throughout|everywhere|elsewhere|seconds?|secs?|minutes?|mins?|timestamps?|timecodes?|\\d+(?:st|nd|rd|th) sec\\w*|s\\d+|\\d{1,2}:\\d\\d|\\d+(?:\\.\\d+)? ?s",
].join("|") + ")\\b", "i");
const QUOTED = /"([^"]*)"|\u201c([^\u201d]*)\u201d/g;
/** 'single quotes': one opens after a space or a bracket and closes before a space or a stop, so an apostrophe opens none */
const SINGLE = /(?<![^\s(\[:])['\u2018]((?:[^'\u2019]|['\u2019](?=[a-z]))+)['\u2019](?![a-z])/gi;
/** a fix that is only the new text: "Use: '...'" with nothing after it */
const NEW_TEXT = /^\s*(?:(?:use|write|change it to|change to)\s*:?\s*)?['\u2018]([\s\S]+)['\u2019][.\s]*$/i;
/** what a finding says the post left out: "It leaves out overweight or obesity, ..." */
const LEFT_OUT = /\b(?:leaves? out|omits?)\s+([^,.;:(]+)/gi;
/** "The video says ...": a whole sentence, with nothing but places in its bracket */
const VIDEO_SAYS = /(?<=^|[.;]\s+)the video(?: \((?:s\d+|the|and|on-screen|limits?|captions?|,|\s)+\))? (?:states|says|gives|names) ([^.;]+)(?=[.;]|$)/gi;
/** a part of the video named inside the checker's new text: then it isn't only a text */
const SINGLE_PART = /\b(?:videos?|scripts?|voice\w*|narrat\w+|scenes?|shots?|pictures?|screens?|spoken|re-?render\w*)\b/i;
/** the only words a "the video says" sentence may add to the script's own */
const FILLER = new Set(["the", "group", "was", "were", "and", "with", "without"]);
const POST_ONLY = /,? so (?:this|the) fault is in the post only$/i;
/** the post's own name for a thing may hold "video", "Short" or "reel": "the Reel caption", "tiktok:short" */
const POST_NAMES = /(?<=\b(?:youtube|instagram|tiktok|facebook)):(?:short|long|reel)\b|\b(?:video|short|reel)(?:['\u2019]s)? (?=(?:title|description|caption|cover|tag|hashtag)s?\b)/gi;
/** words that carry a meaning of their own, so two of them can be a claim */
const meaningful = (x: string) => x.split(" ").filter(w => !SMALL.has(w)).length;
/** What the viewer reads beside the video, and what the video itself says: a finding is looked up in both. */
export interface PostWords { post: string; script: string }
const postWords = (p: Piece): PostWords => {
  const t = p.json<PostText>("post.json"), d = p.json<Draft>("draft.json");
  return {
    post: bare([t.title, t.description, ...Object.values(t.social), ...t.tags, t.cover.words].join(" | ")),
    script: bare([d.hook_text, ...d.scenes.flatMap(s => [s.text, ...s.limits])].join(" | ")),
  };
};
/**
 * Is this finding of this check about the post text, the tags or the cover words, and nothing else? In doubt the answer is
 * no. It needs the checker's own clear "no" to "is the same fault also in the video?" (also_in_video): a missing answer,
 * "unsure" or anything else refuses. And it needs proof: the finding is marked for the post, and names a post or platform place or quotes words only the post
 * has. And nothing in it may speak of another part of the piece (OTHER_PART), nor quote words of two or more meanings that
 * the script says too. A medical finding is about a claim, so a place isn't enough: its exact words must be in the post and
 * not in the script. What the picture and anatomy checks find is in the pictures, whatever it is marked for.
 */
export function aboutPost(i: Pick<Issue, "target" | "line" | "problem"> & Partial<Pick<Issue, "fix" | "also_in_video">>, check: string, at: PostWords): boolean {
  if (i.also_in_video !== "no") return false;
  if (i.target !== "post" || check === "picture" || check === "anatomy") return false;
  const inside = (text: string, x: string) => ` ${text} `.includes(` ${x} `);
  const plain = (s: string) => s.replace(QUOTED, " ").replace(/_/g, " ").replace(POST_NAMES, "");
  // a quote with a gap in it is two quotes
  const quoted = (s: string) => [...s.matchAll(QUOTED)].flatMap(m => (m[1] ?? m[2]).split(/\.{3}|\u2026/)).map(bare).filter(Boolean);
  // a line with no quotes may be "place: the words", or the words alone. Words the post doesn't have are read as the checker's own
  const quotes = quoted(i.line), split = quotes.length ? -1 : i.line.indexOf(": "), rest = bare(split > 0 ? i.line.slice(split + 2) : i.line), words = !quotes.length && !!rest && inside(at.post, rest);
  const place = quotes.length ? plain(i.line) : words ? plain(split > 0 ? i.line.slice(0, split) : "") : plain(i.line);
  const said = [...quotes, ...(quotes.length || !rest ? [] : [rest]), ...quoted(i.problem), ...quoted(i.fix ?? "")];
  // Single quotes are the checker's too. They are taken out only when every word in them is the post's own; any other stays in
  // the text and is read as the checker's words, so one that swallows "the video" still stops here.
  const singles = [i.line, i.problem, i.fix ?? ""].flatMap(s => [...s.matchAll(SINGLE)].flatMap(m => m[1].split(/\.{3}|\u2026/)).map(bare).filter(Boolean));
  const mine = (s: string) => s.replace(SINGLE, (all, q: string) => (inside(at.post, bare(q)) ? " " : all));
  const wanted = NEW_TEXT.exec(i.fix ?? "")?.[1], newText = wanted && !SINGLE_PART.test(wanted) && !/['\u2019](?![a-z])/i.test(wanted) ? wanted : undefined;
  // What the post left out, proved to be in the video: the script or its limits hold those very words. Only then may a sentence
  // say "the video says" them, or "states the full" group, and still be about the post alone (2026-12-26, a finished Short
  // stopped for one caption that left out part of the trial's group).
  const faulty = [...quoted(i.line), ...[...i.line.matchAll(SINGLE)].map(m => bare(m[1])), ...(words ? [rest] : [])].filter(x => inside(at.post, x));   // the post's own words it is about
  const lost = [...i.problem.matchAll(LEFT_OUT)].map(m => bare(m[1])).filter(x => x && inside(at.script, x) && faulty.length > 0 && !faulty.some(y => inside(y, x)));
  const problem = mine(i.problem).replace(VIDEO_SAYS, (all, what: string) => { const x = bare(what.replace(POST_ONLY, "")); return (lost.some(y => inside(x, y)) && x.split(" ").every(w => FILLER.has(w) || inside(at.script, w))) || (lost.length > 0 && /^the full (?:population|group)$/.test(x)) ? " " : all; });
  if ([mine(i.line).replace(QUOTED, " "), problem, newText === undefined ? mine(i.fix ?? "") : ""].some(x => OTHER_PART.test(plain(x))) || OTHER_PART.test(plain(mine(place)))) return false;
  if (singles.some(x => inside(at.script, x) && (meaningful(x) > 1 || (check === "medical" && x.includes(" "))))) return false;
  if (said.some(x => inside(at.script, x) && (meaningful(x) > 1 || (check === "medical" && x.includes(" "))))) return false;
  // code sends a medicine action to the post when the checker named no place it knows (placeOf), so there the place must say it
  if (i.problem.startsWith(MEDICINE_ACTION) && !POST_PLACE.test(place)) return false;
  // "captions" with no platform may be the words burned into the video
  if (/\bcaptions\b/i.test(`${plain(i.problem)} ${plain(i.fix ?? "")}`)) return false;
  if (/\bcaptions\b/i.test(place) && !/\b(?:youtube|instagram|tiktok|facebook|reels?|posts?)\b/i.test(place)) return false;
  const own = [...said, ...singles].some(x => x.includes(" ") && inside(at.post, x) && !inside(at.script, x));
  if (check === "medical") return own;
  return own || (POST_PLACE.test(place) && (quotes.length > 0 || split > 0 || bare(place).split(" ").length <= 6));
}
/** Parts of a check that are about the post, the tags or the cover by their own name. */
const POST_PARTS: Readonly<Record<string, readonly string[]>> = { medical: ["post_text", "title_and_cover"], trust: ["title_matches", "cover_matches"] };
/** Verdicts that name no place. The checker lists a finding for each, so they are about the post only when all its findings are. */
const NO_PLACE = /^(?:the verdict is REVISE|(?:safety|copied_work|privacy|ai_label|platform_rules|channel_never_list|trust rule \d+) didn't pass)$/;

/**
 * The findings a fresh post text and cover could answer, when nothing else blocks the finished set; undefined when anything
 * that blocks is about the video, the voice, the script or the pictures, gave no result, or doesn't say what it is about.
 * `read` is how each finding is read: as it was saved, but for oldAnswers.
 */
export function postOnlyFindings(p: Piece, d: Deps, mode: ShouldFindings = shouldFindings(), read: (i: Issue) => Issue = i => i): Issue[] | undefined {
  const s = subject(p, d), words = wordsHash(p), t = p.json<Technical>("technical.json"), earlier = findingsOf(p), at = postWords(p), out: Issue[] = [];
  if (t.result !== "PASS" || t.problems.length || t.video !== s.video || t.cover !== s.cover) return undefined;
  const files = new Map(CHECKS.map(n => { const c = p.json<CheckFile>(fileFor(n)); return [n, { ...c, issues: c.issues.map(read) }] as const; }));
  /** every finding of this check that isn't tiny */
  const found = (c: CheckFile) => c.issues.filter(i => i.severity !== "tiny");
  for (const [name, c] of files) {
    if (c.check !== name || c.result === "NO_RESULT" || scope(name, c.subject, c.words) !== scope(name, s, words)) return undefined;
    const failed = c.result !== "PASS" || c.failed !== false || c.problems.length > 0, stops = c.issues.filter(i => i.severity === "must" || (failed && blocksAnyway(i, name, mode)));
    if (!failed && !stops.length) continue;
    const mine = (i: Issue) => aboutPost(i, name, at);
    if (stops.some(i => !mine(i))) return undefined;
    for (const x of c.problems) {
      if (/^(must|should|tiny)-fix(: | at )/.test(x)) {
        // a finding's own line: its finding was judged above
        if (problemKind(c, x, earlier, mode, wentOn(p, earlier)) === "block" && !stops.some(i => x === `${i.severity}-fix: ${i.problem}`)) return undefined;
        continue;
      }
      if (problemKind(c, x, earlier, mode, wentOn(p, earlier)) !== "block") continue;
      // a medicine action in a named post: its finding was judged above too
      if (stops.some(i => i.problem.startsWith(MEDICINE_ACTION) && x.startsWith(`${i.line.split(": ")[0]} tells or invites the viewer`))) continue;
      const part = /^([a-z_]+) didn't pass$/.exec(x)?.[1], blocker = /^issue (T\d+) is a blocker: /.exec(x)?.[1];
      if (part && POST_PARTS[name]?.includes(part) && found(c).some(mine)) continue;
      if (name === "copy" && /^(?:(?:youtube|instagram|tiktok|facebook):(?:short|long|reel): (?:facts|trust|cuts|settings)|the cover) didn't pass$/.test(x) && found(c).some(mine)) continue;
      if (NO_PLACE.test(x) && found(c).length && found(c).every(mine)) continue;
      // Beside a warning about another part, only "REVISE" and the platforms' own rules may come from the post's fault, never
      // safety, copied work, privacy, the never list or a trust rule. The warning stays a warning, and every check but the
      // pictures' own looks at the whole piece again (2026-12-26: a finished Short stopped for one caption, beside a warning about a label)
      if (/^(?:the verdict is REVISE|platform_rules didn't pass)$/.test(x) && stops.length && found(c).every(i => mine(i) || i.severity === "should")) continue;
      // the trust check held up another check's finding: that finding says what it is about
      const r = blocker ? raised(p).find(y => y.id === blocker) : undefined, by = r ? files.get(r.from.replace(/ check$/, "") as CheckName) : undefined;
      const of = r && by?.issues.find(i => `${i.severity}, ${i.line}: ${i.problem}` === r.issue);
      if (of && by && aboutPost(of, by.check, at)) { out.push(of); continue; }
      return undefined;
    }
    out.push(...found(c).filter(mine));
  }
  return out.length ? [...new Map(out.map(i => [`${i.line}\n${i.problem}`, i])).values()] : undefined;
}

/** Claude calls after the gate, at the most: the score's four, the follow-up and the lessons' two (score.ts). */
const CALLS_AFTER_GATE = 7;
/**
 * Why a post-only round couldn't be finished within the piece's own limits, if it couldn't. It isn't started then: the
 * rewrite would be paid for and thrown away. It counts the starts and steps, the runs (its cover needs a job phase with no
 * login, so it may end in the next run) and the Claude calls, with every try the post writer has. This gate's own start is
 * already counted, and it needs one more. `first` and `firstCalls` are what must run before it (reaskOld).
 */
function cantFinish(p: Piece, d: Deps, first: string[] = [], firstCalls = 0): string | undefined {
  const s = p.state, again = ["post", "cover", "technical", ...CHECKS, "gate", "score", "followup", "lessons"];
  if (s.total + first.length + again.length > d.limits.steps) return "the piece's steps have no starts left";
  const step = again.find(n => (s.starts[n] ?? 0) + first.filter(x => x === n).length >= d.limits.starts);
  if (step) return `the piece's ${step} step has no starts left`;
  if (s.runs >= RUNS_MOST) return "the piece has no run left to finish it in";
  const timing = p.json<Timing>("timing.json"), shots = p.json<Shots>("shots.json");
  const frames = anatomySamples(shotTimes(shots, timing), shots.shots, d.supported().catalogue.raw, timing.duration).length;
  const calls = d.limits.postFixes + 1 + medicalSpans(s.kind, timing.duration, changes(p)).length + Math.ceil(frames / ANATOMY_FRAMES) + 2 + CALLS_AFTER_GATE;
  return s.calls + firstCalls + calls > d.limits.calls[s.kind] ? "the piece hasn't enough Claude calls left" : undefined;
}
/**
 * A finished piece whose fix round is spent, and that only its post text, tags or cover still stop, gets those written again
 * once per code: the post, the cover and the final checks run again, and the voice, the pictures, the sound and the final
 * video don't. It has its own counter (state.postRounds). The set is kept whole first, so a round that fails puts it back
 * and the gate judges it as before. The findings it is for go on the piece's record, so the checks that run again must settle
 * each one: a finding that stopped the piece is never just asked about a second time. Returns whether the round started.
 */
function startPostRound(p: Piece, d: Deps): boolean {
  // this side can't draw the cover's words again on a film made elsewhere
  if (p.state.hero || p.state.fixRound !== 1) return false;
  let code: string;
  try { code = flatCodeHash(); } catch { return false; } // with no code to count by, there's no round
  const used = p.state.postRounds ?? [];
  if (used.includes(code)) return false;
  const post = postOnlyFindings(p, d);
  if (!post) return false;
  const cant = cantFinish(p, d);
  if (cant) { notePiece(p, `the post text wasn't written again for the final checks: ${cant}`); return false; }
  // the fix round's own kept set, when there is one, stays the set to fall back to
  if (hasKept(p)) rmSync(p.path(p.cover), { force: true }); else keepFinished(p, undefined, "video-stays");
  addFindings(p, `${POST_ROUND}-${used.length + 1}`, post);
  p.state.postRounds = [...used, code]; p.state.postOf = used.length + 1; p.state.fix = { ...p.state.fix, post };
  // this round is new work. Where the fix round stopped is kept with the set, and comes back with it (kept.ts)
  delete p.state.fixFailed; delete p.state.fixStop;
  p.save();
  p.write("gate.json", { result: "FIX" } satisfies GateFile);
  console.error(`[${p.state.piece}] only its post text, tags or cover stop it (${post.length} findings): they are written again once, and the video stays as it is`);
  return true;
}

// ---------- old answers, asked again once ----------

/** The checks whose findings answer `also_in_video` since review 32. The picture and anatomy checks never do. */
const ANSWERS_VIDEO: readonly CheckName[] = ["medical", "copy", "trust"];
/**
 * What the checks to ask again say now; undefined when asking can't help. Everything that blocks must come from checks
 * saved before the field, and all of it (findings, failed parts, verdicts, rules, open lines) must be what a new post text
 * could answer, by the rules of the post-only round. For that question alone, each missing answer is tried as "no": the
 * piece itself never gets that answer from code. A finding whose own words name another part is refused by the word guard,
 * and nothing is asked when the trust check ruled a finding a blocker.
 */
export function oldAnswers(p: Piece, d: Deps, mode: ShouldFindings = shouldFindings()): Record<string, { problems: string[]; issues: Issue[] }> | undefined {
  const files = new Map(ANSWERS_VIDEO.map(n => [n, p.json<CheckFile>(fileFor(n))])), at = postWords(p);
  const tried = (i: Issue): Issue => (i.also_in_video === undefined ? { ...i, also_in_video: "no" } : i);
  const old = (n: CheckName) => files.get(n)!.result === "FAIL" && files.get(n)!.issues.some(i => i.also_in_video === undefined && blocksAnyway(i, n, mode));
  const ask = new Set<CheckName>();
  for (const x of standing(p, d, mode).blocking) {
    if (/^the (?:medical|copy|trust) check didn't pass$/.test(x)) continue;   // "block" mode adds it beside the check's own lines
    const name = /^(medical|copy|trust): /.exec(x)?.[1] as CheckName | undefined;
    if (!name || !old(name) || /^trust: issue \S+ is a blocker/.test(x)) return undefined;
    ask.add(name);
  }
  const checks = ANSWERS_VIDEO.filter(n => ask.has(n));
  if (!checks.length || checks.some(n => files.get(n)!.issues.some(i => i.severity !== "tiny" && !aboutPost(tried(i), n, at)))) return undefined;
  if (!postOnlyFindings(p, d, mode, tried)) return undefined;
  return Object.fromEntries(checks.map(n => [n, { problems: files.get(n)!.problems, issues: files.get(n)!.issues }]));
}
/**
 * A finished piece an older code stopped at the gate, back for its once-per-code look (plan.ts regateOnly), whose checks
 * were saved before they had to say whether the fault is also in the video. A missing answer is never read as "no", so
 * without this it could never get a post-only round. Its old checks are asked again, once per piece per code, on the files
 * as they stand: no voice, render or new video. The trust check answers what the others raise, so it runs again when that
 * changed, as it always does. The new answer only adds: all the old one said stands with it (withOld), and the same post
 * text never books (sameOldText). So the one way on is a post-only round that writes a new text.
 *
 * It runs before the gate, not in it: a gate start spent on the old answers would leave none for the post-only round. It is
 * refused, and the gate then stops the piece as before, unless its own starts, steps, runs and Claude calls cover the
 * questions, the gate, and a whole post-only round after it. Saved before any check starts. Returns whether it asks.
 */
export function reaskOld(p: Piece, d: Deps, steps: FlatStep[]): boolean {
  const s = p.state;
  if (s.hero || s.status !== "making" || s.fixRound !== 1 || s.retriedOn === undefined || hasKept(p)) return false;
  let code: string;
  try { code = flatCodeHash(); } catch { return false; } // with no code to count by, nothing is asked
  if (s.retriedOn !== code || s.reasks?.some(r => r.code === code) || s.postRounds?.includes(code)) return false;
  try {
    // only a piece that would go straight to the gate with its saved answers
    if (nextStep(p, steps, d)?.step.name !== "gate") return false;
    const old = oldAnswers(p, d);
    if (!old) return false;
    const run = [...new Set([...Object.keys(old), "trust"])];
    const calls = run.reduce((n, x) => n + (x === "medical" ? medicalSpans(s.kind, p.json<Timing>("timing.json").duration, changes(p)).length : 1), 0);
    const cant = cantFinish(p, d, [...run, "gate"], calls);
    if (cant) { notePiece(p, `its old checks weren't asked again whether the fault is also in the video: ${cant}`); return false; }
    s.reasks = [...(s.reasks ?? []), { code, post: textSha(p), old }];
    p.save();
    console.error(`[${s.piece}] its saved ${Object.keys(old).join(", ")} answers are from before the checks said whether a fault is also in the video: asked again once, and the video stays as it is`);
    return true;
  } catch (e) {
    if (e instanceof Pause) throw e;
    return false; // a damaged file is the steps' own to name, as before
  }
}

/** Why the gate settles a piece whose fix round is spent, read when it is said: the kept set brings its own back with it. */
const stillFailing = (p: Piece) => (p.state.fixFailed ? `still failing after the one fix: it stopped at ${p.state.fixFailed}${p.state.fixStop ? ` (${p.state.fixStop.slice(0, 300)})` : ""}` : "still failing after the one fix");
/**
 * The end of every fix round, and of a gate that can't start one. The fix round's own set books when nothing in it blocks;
 * otherwise the last finished set is judged, and comes back and books when nothing in it blocks. Only when neither books may
 * a post-only round start, so a set that could book is never put at risk for one (review 30). Otherwise the piece stops,
 * naming what blocks. Never leaves a piece worse off than its last finished set.
 */
function settle(p: Piece, d: Deps, reason?: string) {
  let v = standing(p, d), why = reason ?? stillFailing(p);
  if (v.blocking.length && hasKept(p)) {
    if (standing(keptView(p), d).blocking.length && startPostRound(p, d)) return;
    // what still blocks the fix round's own set is named, then the last finished set is back and judged
    const own = v.blocking.slice(0, 3).join("; ");
    restoreKept(p); v = standing(p, d);
    why = `${reason ?? stillFailing(p)}: the fix round's set still has ${own}; the last finished set is back`;
  }
  if (v.blocking.length && startPostRound(p, d)) return;
  dropKept(p);
  if (v.blocking.length) throw new Skip(`${why}: ${v.blocking.slice(0, 5).join("; ")}`);
  const all = p.state.warnings ?? [];
  p.state.warnings = [...new Set([...all, ...v.warnings.map(w => `checks: ${w}`)])].slice(0, 60);
  p.save();
  console.error(`[${p.state.piece}] books its finished set with ${v.warnings.length} warning(s) from the final checks`);
  p.write("gate.json", { result: "WARN", subject: subject(p, d), basis: gateBasis(p), why: why.slice(0, 300) } satisfies GateFile);
}

/**
 * Why a script finding asks for something the writer's voice rules forbid, or undefined. A finding that asks for a name in
 * the spoken lines that isn't reliable in speech (settings.ts SPOKEN_NAMES) can never be fixed by a rewrite: the writer must
 * leave it out (run 49955095501: two paid rewrites and fact checks spent on "name the hormone"). Its fix names it.
 */
export function forbiddenName(i: Pick<Issue, "severity" | "problem" | "fix" | "target">, reliable: string[] = SPOKEN_NAMES): string | undefined {
  // a must-fix keeps its normal handling: the writer gets it, and the checks judge the result (review 7)
  if (i.severity !== "should" || i.target !== "script" || !/\bnam(e|ed|es|ing)\b/i.test(`${i.problem} ${i.fix}`)) return undefined;
  const ok = reliable.map(n => n.toLowerCase()), asked = [...medicinesIn(i.fix), ...[...i.fix.matchAll(HORMONES)].map(m => m[0].toLowerCase())];
  const bad = [...new Set(asked.filter(n => !ok.includes(n)))];
  return bad.length ? `it asks the spoken lines to name ${bad.length} name(s) the voice rules don't allow` : undefined;
}

/** A line that fails a part or gives a verdict and names no fault. A HOLD, a trust rule, a must-fix or a medicine action is never one of these. */
const NAMES_NO_FAULT = /^(?:the verdict is REVISE|(?!trust rule )[a-z_ ]+ (?:didn't pass|failed with no issue)|it couldn't run: .*)$/;
/**
 * The checks that said nothing usable about a film: they couldn't run, or failed it without naming anything wrong. One that
 * names a must-fix, or anything else that could be a real fault, has said something: it is never asked away. A finding the
 * script went on with (`carried`) is nothing new, so beside a part that failed without a reason the check is asked again.
 */
export const silentChecks = (files: CheckFile[], carried: string[] = []): CheckName[] => files.filter(c => c.result === "NO_RESULT" && !c.issues.some(i => i.severity === "must") &&
  (!c.failed || (!c.issues.some(i => i.severity !== "tiny") && c.problems.every(x => NAMES_NO_FAULT.test(x) || carried.some(id => x === `earlier finding ${id} is still open`))))).map(c => c.check);
/** Whether the trust check stopped only over another check's missing answer. It is asked again by itself once that answer is there. */
export function onlyEchoes(p: Piece, trust: CheckFile | undefined, silent: CheckName[]): boolean {
  if (!trust?.failed || trust.issues.some(i => i.severity !== "tiny")) return false;
  const about = new Set(raised(p).filter(r => silent.some(n => r.from === `${n} check`)).map(r => r.id));
  return trust.problems.every(x => { const id = /^issue (T\d+) is a blocker: /.exec(x)?.[1]; return !!id && about.has(id); });
}

async function gate(p: Piece, d: Deps) {
  const problems = checkProblems(p, d), files = CHECKS.map(n => p.json<CheckFile>(fileFor(n)));
  if (!problems.length) { dropKept(p); p.write("gate.json", { result: "PASS", subject: subject(p, d) }); return; }
  // a finished film from elsewhere has no fix round, but a check that gave no result says nothing about it: that check is
  // asked once more, when nothing else stands in the way. One that names a must-fix has said something: it is never asked away
  if (p.state.hero && !p.state.hero.asked) {
    const silent = silentChecks(files, wentOn(p, findingsOf(p))), only = [...silent, ...(onlyEchoes(p, files.find(c => c.check === "trust"), silent) ? ["trust"] : [])];
    if (silent.length && standing(p, d).blocking.every(b => only.some(n => b.startsWith(`${n}: `) || b.startsWith(`the ${n} check`)))) {
      // what else they noticed is kept: the new answer replaces theirs
      for (const c of files.filter(x => silent.includes(x.check))) for (const i of c.issues) if (i.severity === "should") warnPiece(p, c.check, `should-fix, before it was asked again: ${i.problem}`);
      p.state.hero.asked = true; p.state.rerun = silent;
      p.save();
      p.write("gate.json", { result: "FIX" } satisfies GateFile);
      return;
    }
  }
  if (p.state.fixRound !== 0) return settle(p, d);
  const { fix, rerun, why } = planFix(files);
  if (why) return settle(p, d, why);
  // a fix to the script's words needs a new paid voice. When none may be bought (a finish-only run, the voice's limit or a
  // stop), or the finding asks for a name the voice rules forbid, that part can't be fixed: nothing is spent on it, and it is
  // judged as it stands (2026-12-16 and 2026-12-17 reviews)
  const script = fix.script ?? [];
  const noVoice = script.length && p.state.steps.voice ? (finishOnlyRun() ? "a finish-only run never buys a voice" : await voiceRefusal(p, d)) : undefined;
  // with "warn", a should-fix that needs a new voice is never bought: it stays as a warning (settings.ts shouldFindings)
  const from = (i: Issue) => files.find(c => c.issues.includes(i))?.check;
  const warnOnly = (i: Issue) => i.severity === "should" && shouldFindings() === "warn" && WARN_CHECKS.includes(from(i) ?? "");
  const cant = script.filter(i => noVoice || forbiddenName(i) || warnOnly(i));
  if (cant.length) {
    p.state.unfixed = cant.map(i => ({ ...i, why: noVoice ? `the checks want the script's words changed, which needs a new voice, and ${noVoice}` : forbiddenName(i) ?? "a should-fix that needs a new voice is a warning" }));
    const can = script.filter(i => !cant.includes(i));
    if (can.length) fix.script = can; else delete fix.script;
    if (cant.some(i => blocksAnyway(i, from(i)))) return settle(p, d, noVoice ? `the checks want the script's words changed, which needs a new voice, and ${noVoice}` : `a finding asks for a name the voice rules forbid`);
  }
  if (!Object.keys(fix).length && !rerun.length) return settle(p, d, "the fix round has nothing it can change");
  // the finished set is kept whole first, findings file included; the fix round works on the piece's own folder (kept.ts)
  keepFinished(p);
  for (const c of files) addFindings(p, `final-${c.check}`, c.issues.filter(i => i.target === "script" && !cant.includes(i) && !forbiddenName(i)));
  // used now, before the fix starts. It's never given back.
  p.state.fixRound = 1; p.state.fix = fix; p.state.rerun = rerun;
  p.save();
  p.write("gate.json", { result: "FIX" } satisfies GateFile);
}

/** For scoring and release: throws unless every check passes for the files on disk right now, or the gate booked them with warnings. */
export function assertGate(p: Piece, d: Deps) {
  const problems = checkProblems(p, d);
  if (!problems.length) return;
  const g = p.has("gate.json") ? p.json<GateFile>("gate.json") : undefined;
  if (g?.result === "WARN" && g.subject && hashOf(g.subject) === hashOf(subject(p, d)) && g.basis === gateBasis(p) && !standing(p, d).blocking.length) return;
  throw new Skip(problems.slice(0, 4).join("; "));
}

export interface ScoreFile { result: "PASS" | "FAIL_SCORE_ONLY"; video: string }
export interface FollowupFile { result: "PASS"; subject: Subject; score: string }

/** Everything a release needs, or it throws: the gate, the score, and the trust check's answers to the issues the scores raised. */
export function assertPassed(p: Piece, d: Deps): Subject & { score: ScoreFile["result"] } {
  assertGate(p, d);
  const s = subject(p, d), score = p.json<ScoreFile>("score.json"), after = p.json<FollowupFile>("followup.json");
  if (!["PASS", "FAIL_SCORE_ONLY"].includes(score.result) || score.video !== s.video) throw new Skip("there's no score for this exact video");
  if (after.result !== "PASS" || hashOf(after.subject) !== hashOf(s) || after.score !== p.sha("score.json")) throw new Skip("the issues the scores raised aren't answered for these exact files");
  return { ...s, score: score.result };
}

/** Anything that would cancel a check: the exact files and words, and whether it's the one rerun. */
const basis = (name: CheckName) => (p: Piece, d: Deps) => [scope(name, subject(p, d), wordsHash(p)), d.kit().hash, p.state.rerun.includes(name), ...askedAgain(p, name)];

export const checkSteps: FlatStep[] = [
  { name: "medical", needs: "claude", minutes: p => (p.state.kind === "short" ? 20 : 60), in: basis("medical"), out: () => [fileFor("medical")], run: medical },
  { name: "picture", needs: "claude", minutes: p => (p.state.kind === "short" ? 30 : 90), in: basis("picture"), out: () => [fileFor("picture")], run: picture },
  { name: "anatomy", needs: "claude", minutes: p => (p.state.kind === "short" ? 30 : 90), in: basis("anatomy"), out: () => [fileFor("anatomy")], run: anatomy },
  { name: "copy", needs: "claude", minutes: () => 10, in: basis("copy"), out: () => [fileFor("copy")], run: copy },
  {
    name: "trust", needs: "claude", minutes: () => 20, out: () => [fileFor("trust")], run: trust,
    in: (p, d) => [basis("trust")(p, d), hashOf(raised(p))],
  },
  { name: "gate", needs: "claude", minutes: () => 1, in: p => [CHECKS.map(n => p.sha(fileFor(n))), p.sha("technical.json"), p.state.fixRound, ...(p.state.hero?.asked ? ["asked"] : []), ...(p.state.postRounds?.length ? [p.state.postRounds.length] : [])], out: () => ["gate.json"], run: gate },
];
