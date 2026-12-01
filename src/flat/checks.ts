/**
 * The final checks of the exact finished piece, the one fix round, and the gate.
 *
 * Each check is a separate agent call that gets only what it needs, and its verdict alone never passes anything. Code
 * checks that every part was answered, and records which video, cover and post text it was for. If any of them changes,
 * the pass no longer counts. A check that fails to run, or misses a planted fault, hasn't passed.
 */
import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import type { Picture, Reply, Task } from "./agent.js";
import { clipName, foundAll, makeControl, type Planted } from "./faults.js";
import { addFindings, findingsOf, shotTimes, type Deps, type FactFile, type FlatStep, type Technical } from "./make.js";
import { closeLook, glance, LOOK, loopStrip, still } from "./media.js";
import { buildItem } from "./release.js";
import {
  copySchema, MEDICAL_PARTS, medicalSchema, PICTURE_LINES, pictureSchema, TRUST_LINES, trustSchema,
  type Answer, type CopyResult, type Draft, type Fault, type FixTarget, type Issue, type MedicalResult, type PictureResult, type PostText, type Shots, type TrustResult,
} from "./schema.js";
import { hashOf, loadJson, Pause, Skip, type Piece } from "./state.js";
import type { Kit } from "./store.js";
import { careProblems, cutVersions, settledProblems, type Timing } from "./words.js";

// ---------- what a check is for ----------

/** The exact video, cover and posts, worked out from the files on disk every time. */
export interface Subject { video: string; cover: string; posts: Record<string, string>; connected: boolean }
export function subject(p: Piece, d: Deps): Subject {
  const video = p.sha(p.video), cover = p.sha(p.cover);
  if (!video || !cover) throw new Error("the finished video or cover is missing");
  const posts = Object.fromEntries(Object.entries(d.posting.preview(buildItem(p), cover)).map(([k, v]) => [k, v.hash]));
  return { video, cover, posts, connected: d.posting.connected };
}

export type CheckName = "medical" | "picture" | "trust" | "copy";
export const CHECKS: CheckName[] = ["medical", "picture", "copy", "trust"];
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

/** Run one check and save its result for the exact files. They're measured before and after the check. */
async function runCheck(p: Piece, d: Deps, name: CheckName, body: (s: Subject) => Promise<Omit<CheckFile, "check" | "subject" | "words">>) {
  const s = subject(p, d), words = wordsHash(p);
  let r: Omit<CheckFile, "check" | "subject" | "words">;
  try { r = await body(s); }
  catch (e) {
    if (e instanceof Pause) throw e;
    r = { result: "NO_RESULT", failed: false, problems: [`it couldn't run: ${(e as Error).message}`.slice(0, 300)], issues: [], looked: { frames: 0, pictures: 0, of: 0 } };
  }
  if (scope(name, subject(p, d), wordsHash(p)) !== scope(name, s, words)) throw new Skip(`a file changed during the ${name} check`);
  p.write(fileFor(name), { check: name, subject: s, words, ...r } satisfies CheckFile);
}

/** Save each call's answer, so a stopped run continues with the next call and never asks the same one again. */
async function once<T>(p: Piece, file: string, make: () => Promise<T>): Promise<T> {
  if (!p.has(file)) p.write(file, await make());
  return p.json<T>(file);
}

/** A new folder for each version of the files, and for the one rerun. */
const roundDir = (p: Piece, name: CheckName, s: Subject) => `${name}/${hashOf([scope(name, s, wordsHash(p)), p.state.rerun.includes(name)]).slice(0, 12)}`;

// ---------- what the checkers see ----------

const spoken = (p: Piece) => {
  const t = p.json<Timing>("timing.json");
  return p.json<Draft>("draft.json").scenes.map((s, i) => ({ scene: s.id, start: t.scenes[i].start, end: t.scenes[i].end, text: s.text, limits: s.limits, care: s.care }));
};
const changes = (p: Piece) => shotTimes(p.json<Shots>("shots.json"), p.json<Timing>("timing.json")).slice(1).map(x => x.start);
const bodies = (p: Piece, d: Deps) => Object.fromEntries(Object.entries(d.posting.preview(buildItem(p), p.sha(p.cover))).map(([k, v]) => [k, v.body]));
const claims = (p: Piece) => p.json<FactFile>("facts.json");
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
  const { kind } = p.state, { duration } = p.json<Timing>("timing.json"), dir = roundDir(p, "medical", s), span = LOOK[kind].span;
  const earlier = await once(p, `${dir}/earlier.json`, async () => findingsOf(p));
  const onScreen = p.json<Technical>("technical.json").on_screen;
  const noResult: string[] = [], problems: string[] = [], issues: Issue[] = [], looked = { frames: 0, pictures: 0, of: total(p, d) };
  for (let i = 0; i * span < duration - 0.05; i++) {
    const start = i * span, end = Math.min(duration, start + span);
    const part = await tryPart(noResult, () => once(p, `${dir}/part-${i}.json`, async () => {
      const look = await closeLook(d.exec, { video: p.path(p.video), dir: p.path(`look/${dir}/${i}`), kind, start, end, changes: changes(p), label: `from ${start} s` }, false);
      const images = [...(await covers(p, d)), ...look.pictures];
      const reply = await d.agent<MedicalResult>({
        name: "flat-medical", schema: medicalSchema, images,
        input: {
          kind, these_pictures_cover: `${start.toFixed(1)} to ${end.toFixed(1)} s of ${duration} s. The text below is for the whole video.`,
          title: p.json<PostText>("post.json").title, cover_words: p.json<PostText>("post.json").cover.words,
          spoken: spoken(p), captions: onScreen.filter(x => x.kind === "caption"), on_screen_words: onScreen.filter(x => x.kind !== "caption"),
          claims_and_sources: claims(p), earlier_findings: earlier, posts: bodies(p, d),
        },
      });
      return { r: reply.out, frames: look.frames, pictures: images.length };
    }));
    if (!part) continue;
    problems.push(...medicalProblems(part.r, earlier, p.json<Draft>("draft.json").scenes)); issues.push(...part.r.issues);
    looked.frames += part.frames; looked.pictures += part.pictures;
  }
  return { ...verdict(noResult, problems), issues, looked };
});

// ---------- picture ----------

export interface Clip { name: string; start: number; real: boolean; last: boolean }

/** Split the video into equal clips. The last one ends at the end of the video, so it may overlap the one before it. */
export function realClips(duration: number, length: number): number[] {
  const n = Math.max(1, Math.ceil((duration - 1e-6) / length));
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.min(i * length, duration - length)));
}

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

// ---------- post text and cover ----------

interface Rubric { trust_gate: string[]; criteria: { id: string; name: string; anchors: Record<string, string> }[] }
export const rubric = (kit: Kit) => loadJson<Rubric>(kit.file("rubric"));
export const trustRules = (kit: Kit) => {
  const rules = rubric(kit).trust_gate;
  if (!Array.isArray(rules) || !rules.length) throw new Error("the kit has no trust rules");
  return rules.map((rule, i) => ({ rule: i + 1, text: rule }));
};

export function copyProblems(r: CopyResult, posts: string[]): string[] {
  const out: string[] = [];
  times(out, "posts", r.posts.map(x => x.post), posts);
  for (const x of r.posts) for (const k of ["facts", "trust", "cuts", "settings"] as const) if (x[k] !== "pass") out.push(`${x.post}: ${k} didn't pass`);
  if (r.cover.result !== "pass") out.push("the cover didn't pass");
  for (const i of r.issues.filter(blocking)) out.push(`${i.severity}-fix: ${i.problem}`);
  return out;
}

const copy = (p: Piece, d: Deps) => runCheck(p, d, "copy", async s => {
  const dir = roundDir(p, "copy", s), text = p.json<PostText>("post.json"), images = await covers(p, d);
  const r = await once(p, `${dir}/answer.json`, async () => (await d.agent<CopyResult>({
    name: "flat-copy", schema: copySchema, images,
    input: {
      kind: p.state.kind, posts_as_sent: bodies(p, d), cut_versions: cutVersions(text, p.state.kind), cover: text.cover,
      video_words: spoken(p), key_warning: p.json<Draft>("draft.json").key_warning, claims_and_sources: claims(p).out.claims,
      trust_rules: trustRules(d.kit()), ethics: readFileSync(d.kit().file("ethics"), "utf8"),
    },
  })).out);
  return { ...verdict([], copyProblems(r, Object.keys(s.posts))), issues: r.issues, looked: { frames: 0, pictures: images.length, of: 0 } };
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

export function trustProblems(r: TrustResult, rules: number, list: Raised[]): string[] {
  const out: string[] = [];
  times(out, "the fixed list", r.lines.map(x => x.line), TRUST_LINES);
  times(out, "the trust rules", r.gate.map(x => String(x.rule)), Array.from({ length: rules }, (_, i) => String(i + 1)));
  for (const x of r.lines) if (x.result !== "pass") out.push(`${x.line} didn't pass`);
  for (const x of r.gate) if (x.result !== "pass") out.push(`trust rule ${x.rule} didn't pass`);
  for (const i of r.issues.filter(blocking)) out.push(`${i.severity}-fix: ${i.problem}`);
  return [...out, ...answerProblems(list, r.answers)];
}

/** What the trust check, and later the scores, see of the video. */
export const viewerLook = (p: Piece, d: Deps, dir: string) =>
  glance(d.exec, { video: p.path(p.video), dir: p.path(`look/${dir}`), kind: p.state.kind, changes: changes(p), label: "" }, p.json<Timing>("timing.json").duration);

/** Everything a trust question needs, apart from the issues. */
export async function trustTask(p: Piece, d: Deps, dir: string, issues: Raised[]): Promise<{ input: object; images: Picture[]; frames: number }> {
  const look = await viewerLook(p, d, dir), text = p.json<PostText>("post.json");
  return {
    images: [...(await covers(p, d)), ...look.pictures], frames: look.frames,
    input: {
      kind: p.state.kind, title: text.title, cover: text.cover, posts_as_sent: bodies(p, d), cut_versions: cutVersions(text, p.state.kind),
      spoken: spoken(p), on_screen_words: p.json<Technical>("technical.json").on_screen.filter(x => x.kind !== "caption"),
      claims_and_sources: claims(p).out.claims, trust_rules: trustRules(d.kit()),
      ethics: readFileSync(d.kit().file("ethics"), "utf8"), channel: readFileSync(d.kit().file("channel"), "utf8"), issues_to_answer: issues,
    },
  };
}

const trust = (p: Piece, d: Deps) => runCheck(p, d, "trust", async s => {
  const dir = roundDir(p, "trust", s), list = raised(p), key = hashOf(list).slice(0, 8);
  const r = await once(p, `${dir}/answer-${key}.json`, async () => {
    const t = await trustTask(p, d, dir, list);
    const reply: Reply<TrustResult> = await d.agent<TrustResult>({ name: "flat-trust", schema: trustSchema, input: t.input, images: t.images } satisfies Task);
    return { out: reply.out, frames: t.frames, pictures: t.images.length };
  });
  return { ...verdict([], trustProblems(r.out, trustRules(d.kit()).length, list)), issues: r.out.issues, looked: { frames: r.frames, pictures: r.pictures, of: total(p, d) } };
});

// ---------- the gate and the one fix round ----------

/** Why the checks don't all pass for the exact files on disk. An empty list means they do. */
export function checkProblems(p: Piece, d: Deps): string[] {
  const out: string[] = [], s = subject(p, d), words = wordsHash(p);
  const t = p.json<Technical>("technical.json");
  if (t.result !== "PASS" || t.problems.length) out.push("the technical check didn't pass");
  if (t.video !== s.video || t.cover !== s.cover) out.push("the technical check was for other files");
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
    const must = c.issues.filter(i => (c.check === "picture" ? i.severity === "must" : blocking(i)));
    if (!must.length) return { fix, rerun, why: `the ${c.check} check failed and gave no fix: ${c.problems.slice(0, 3).join("; ")}` };
    for (const i of must) {
      if (i.target === "none") return { fix, rerun, why: `the ${c.check} check found a problem that can't be fixed: ${i.problem}` };
      (fix[i.target] ??= []).push(i);
    }
  }
  return { fix, rerun };
}

async function gate(p: Piece, d: Deps) {
  const problems = checkProblems(p, d), files = CHECKS.map(n => p.json<CheckFile>(fileFor(n)));
  if (!problems.length) { p.write("gate.json", { result: "PASS", subject: subject(p, d) }); return; }
  const said = files.flatMap(c => (c.result === "PASS" ? [] : c.problems.slice(0, 3).map(x => `${c.check}: ${x}`)));
  if (p.state.fixRound !== 0) throw new Skip(`still failing after the one fix: ${[...said, ...problems].slice(0, 5).join("; ")}`);
  const { fix, rerun, why } = planFix(files);
  if (why) throw new Skip(why);
  if (!Object.keys(fix).length && !rerun.length) throw new Skip(problems.slice(0, 4).join("; "));
  for (const c of files) addFindings(p, `final-${c.check}`, c.issues.filter(i => i.target === "script"));
  // used now, before the fix starts. It's never given back.
  p.state.fixRound = 1; p.state.fix = fix; p.state.rerun = rerun;
  p.save();
  p.write("gate.json", { result: "FIX" });
}

/** For scoring and release: throws unless every check passes for the files on disk right now. */
export function assertGate(p: Piece, d: Deps) {
  const problems = checkProblems(p, d);
  if (problems.length) throw new Skip(problems.slice(0, 4).join("; "));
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
const basis = (name: CheckName) => (p: Piece, d: Deps) => [scope(name, subject(p, d), wordsHash(p)), d.kit().hash, p.state.rerun.includes(name)];

export const checkSteps: FlatStep[] = [
  { name: "medical", needs: "claude", minutes: p => (p.state.kind === "short" ? 20 : 60), in: basis("medical"), out: () => [fileFor("medical")], run: medical },
  { name: "picture", needs: "claude", minutes: p => (p.state.kind === "short" ? 30 : 90), in: basis("picture"), out: () => [fileFor("picture")], run: picture },
  { name: "copy", needs: "claude", minutes: () => 10, in: basis("copy"), out: () => [fileFor("copy")], run: copy },
  {
    name: "trust", needs: "claude", minutes: () => 20, out: () => [fileFor("trust")], run: trust,
    in: (p, d) => [basis("trust")(p, d), hashOf(raised(p))],
  },
  { name: "gate", needs: "claude", minutes: () => 1, in: p => [CHECKS.map(n => p.sha(fileFor(n))), p.sha("technical.json"), p.state.fixRound], out: () => ["gate.json"], run: gate },
];
