/**
 * A finished Hero Science Diorama Short, brought into the flat space pipeline's own piece record, so the pipeline's own
 * reviewers, gate, score and release code judge it exactly as they judge a flat space Short. Nothing here decides that a
 * video is good: this file only converts the maker's files, checks that they agree with each other, and lists the steps.
 *
 * The maker's folder holds: final.mp4, cover.jpg, narration.wav, script.json, timing.json, timeline.json and package.json.
 *
 * There is no fix round here: this side can't draw or voice the video again. So the piece starts with its one fix round and
 * its post-only round used, and the gate books it, books it with warnings, or stops it, by the owner's standing rules.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { checkSteps } from "../flat/checks.js";
import { addFindings, onScreenProblems, runGates, warnPiece, type Deps, type FactFile, type FlatStep, type OnScreen, type Technical } from "../flat/make.js";
import { coverProblems, fileProblems, measure } from "../flat/media.js";
import { scoreSteps } from "../flat/score.js";
import { CARE, factSchema, type Care, type Draft, type FactResult, type PostText, type Shots, type Topic } from "../flat/schema.js";
import { ADVICE, LIMITS, SPOKEN_NAMES } from "../flat/settings.js";
import { flatCodeHash, loadJson, Piece, Skip, type State } from "../flat/state.js";
import { commands, hearWarnings, reportProblems } from "../flat/tools.js";
import { coverPostProblem, disclaimer, factProblems, isCheckerGap, mendablePostProblem, mendPost, postProblems, scriptFile, sentences, timingProblems, type Timing } from "../flat/words.js";

export interface HeroScript {
  title: string; shots: { s: number; lab: string; text: string; note?: string; care?: string }[];
  /** what the video answers, for the reviewers and the queue. The maker's topic step writes it */
  topic: Topic;
  medicines?: string[]; key_warning?: string; sources?: string[];
}
export interface HeroTimeline { dur: number; shots: { s: number; lab: string; note?: string; t0: number; t1: number; words: [number, string, number][] }[] }
export interface HeroPackage { title: string; description: string; tags: string[]; social: PostText["social"] & { threads_caption?: string }; cover: { words: string }; tiktok_cover_ms: number }

export const HERO_FILES = ["final.mp4", "cover.jpg", "narration.wav", "script.json", "timing.json", "timeline.json", "package.json"] as const;
const id = (i: number) => `s${i + 1}`;
const text = (v: unknown, name: string, most: number): string => {
  if (typeof v !== "string" || !v.trim() || v.length > most) throw new Skip(`${name} is missing or too long`);
  return v.trim();
};

/** The maker's script as the draft every reviewer reads. A line shown on screen under the picture is a limit. */
export function heroDraft(s: HeroScript): Draft {
  if (!Array.isArray(s.shots) || !s.shots.length || s.shots.length > 20) throw new Skip("the script needs 1 to 20 shots");
  const scenes = s.shots.map((x, i) => {
    const care = x.care ?? "none";
    if (!(CARE as readonly string[]).includes(care)) throw new Skip(`shot ${i + 1} has an unknown care value`);
    return { id: id(i), text: text(x.text, `shot ${i + 1}'s words`, 400), limits: x.note === undefined ? [] : [text(x.note, `shot ${i + 1}'s note`, 120)], care: care as Care, cause: "", corrects: "" };
  });
  const medicines = s.medicines ?? [];
  if (!Array.isArray(medicines) || medicines.some(m => typeof m !== "string")) throw new Skip("the script's medicines aren't a list of names");
  return {
    title: text(s.title, "the script's title", 100), sentence: text(s.topic?.sentence, "the topic's sentence", 400), medicines,
    // this script wasn't written to a framework, so it names no framework, beat or answer scene
    framework: "none" as unknown as Draft["framework"], beats: [], hook_text: "", rehook_scene: "", rehooks: [],
    answer_scene: "", key_warning: s.key_warning ?? "", scenes, settled: [],
  };
}

/** One shot per scene, starting at its first word, so the reviewers look closely at every cut. */
export const heroShots = (s: HeroScript): Shots => ({
  format: "short", peak: { scene: "s1", at: 0 },
  shots: s.shots.map((x, i) => ({ id: `h${i + 1}`, scene: id(i), at: 0, part: "hero-scene", props: { world: x.lab } })),
});

/** What the page drew over the picture: the captions word by word, each scene's label, and its small note. */
export const heroOnScreen = (t: HeroTimeline): OnScreen[] => t.shots.flatMap((x, i) => [
  { kind: "caption" as const, scene: id(i), text: x.words.map(w => w[1]).join(" "), start: x.words[0][0], end: x.t1 },
  { kind: "label" as const, scene: id(i), text: x.lab, start: x.t0, end: x.t1 },
  ...(x.note ? [{ kind: "limit" as const, scene: id(i), text: x.note, start: x.t0, end: x.t1 }] : []),
]);

/** Stray tags and hashtags and a long TikTok caption are put right by the same code as in flat space (make.ts post), so they never stop a finished video. */
export function heroPost(post: PostText, o: { id: string; script: HeroScript; draft: Draft; names: string[] }): { post: PostText; did: string[] } {
  const check = { kind: "short" as const, id: o.id, draft: o.draft, shots: heroShots(o.script), names: o.names, disclaimer: disclaimer(), topic: o.script.topic };
  return postProblems(post, check).some(mendablePostProblem) ? mendPost(post, check) : { post, did: [] };
}

/** Everything that must agree before any AI is used. An empty list means the files belong together. */
export function heroProblems(o: { id: string; script: HeroScript; draft: Draft; timing: Timing; timeline: HeroTimeline; post: PostText; names: string[]; tiktokCoverMs: number }): string[] {
  const { script, draft, timing, timeline } = o, out = timingProblems(draft, timing, "short", LIMITS);
  if (timing.scenes.length !== draft.scenes.length) return out;
  if (!Array.isArray(timeline.shots) || timeline.shots.length !== script.shots.length || timeline.shots.some(x => !Array.isArray(x.words) || !x.words.length)) return [...out, "the timeline's shots aren't the script's"];
  if (Math.abs(timeline.dur - timing.duration) > 0.001) out.push("the timeline and the voice have different lengths");
  timeline.shots.forEach((x, i) => { if (x.lab !== script.shots[i].lab || (x.note ?? "") !== (script.shots[i].note ?? "")) out.push(`${id(i)}: its label or note on screen isn't the script's`); });
  out.push(...onScreenProblems(heroOnScreen(timeline), draft, timing));
  // the same fixed post rules as flat space. Only the packaging rules for a cover the kit draws are left out
  out.push(...postProblems(o.post, { kind: "short", id: o.id, draft, shots: heroShots(script), names: o.names, disclaimer: disclaimer(), topic: script.topic }).filter(x => !coverPostProblem(x)));
  if (!Number.isInteger(o.tiktokCoverMs) || o.tiktokCoverMs < 0 || o.tiktokCoverMs >= timing.duration * 1000) out.push("TikTok's cover moment isn't in the video");
  return [...new Set(out)];
}

/** Make the piece from the maker's folder. It throws, with nothing left to post, if the files don't belong together. */
export function heroPiece(root: string, from: string, o: { date: string; piece: string; mode: State["mode"]; names: string[] }): Piece {
  const read = <T>(f: string) => loadJson<T>(join(from, f));
  const script = read<HeroScript>("script.json"), timing = read<Timing>("timing.json"), timeline = read<HeroTimeline>("timeline.json"), pack = read<HeroPackage>("package.json");
  const topic = script.topic;
  for (const k of ["topic", "angle", "working_title", "target_keyword", "pillar", "why", "trend_stage"] as const) text(topic?.[k], `the topic's ${k}`, 400);
  const draft = heroDraft(script), shots = heroShots(script);
  const { threads_caption: _none, ...social } = pack.social;
  const given: PostText = { title: pack.title, description: pack.description, tags: pack.tags, social, cover: { words: pack.cover?.words ?? "", shot: "h1" } };
  const p = Piece.create(root, { date: o.date, piece: o.piece, kind: "short", mode: o.mode, topic });
  const { post, did } = heroPost(given, { id: p.state.id, script, draft, names: o.names });
  const problems = heroProblems({ id: p.state.id, script, draft, timing, timeline, post, names: o.names, tiktokCoverMs: pack.tiktok_cover_ms });
  if (problems.length) throw new Skip(`the maker's files can't be used: ${problems.slice(0, 8).join("; ")}`);
  mkdirSync(p.path("final"), { recursive: true });
  copyFileSync(join(from, "final.mp4"), p.path(p.video));
  copyFileSync(join(from, "cover.jpg"), p.path(p.cover));
  copyFileSync(join(from, "narration.wav"), p.path("narration.wav"));
  p.write("draft.json", draft); p.write("script.json", scriptFile(p.state.id, "short", draft)); p.write("shots.json", shots);
  p.write("timing.json", timing); p.write("post.json", post); p.write("on-screen.json", heroOnScreen(timeline)); p.write("sources.json", script.sources ?? []);
  Object.assign(p.state, { hero: { tiktokCoverMs: pack.tiktok_cover_ms }, fixRound: 1, postRounds: [flatCodeHash()] });
  p.save();
  if (did.length) warnPiece(p, "post", `code took out ${did.join(", ")}`);
  return p;
}

/** The flat space technical check, without the reports of the kit's own drawing, mixing and cover tools, which didn't run. */
async function technical(p: Piece, d: Deps) {
  const draft = p.json<Draft>("draft.json"), timing = p.json<Timing>("timing.json"), seen = p.json<OnScreen[]>("on-screen.json");
  const video = p.sha(p.video), cover = p.sha(p.cover);
  await commands.hear(d.exec, p);
  const m = await measure(d.exec, p.path(p.video)), gates = await runGates(p, d);
  p.write("gates.json", gates);
  const problems = [
    ...reportProblems(p, "heard.json", p.video), ...onScreenProblems(seen, draft, timing),
    ...fileProblems(m, "short", timing.duration, d.limits), ...(await coverProblems(d.exec, p.path(p.cover), "short")), ...gates.errors,
    ...(p.sha(p.video) === video && p.sha(p.cover) === cover && video && cover ? [] : ["a file changed during the technical check"]),
  ];
  p.write("technical.json", {
    result: problems.length ? "FAIL" : "PASS", video, cover, problems, warnings: [...gates.warnings, ...hearWarnings(p)],
    measured: { seconds: m.seconds, frames: m.frames, loudness_lufs: m.lufs, true_peak_dbtp: m.peak, loudness_range_lu: m.range },
    on_screen: problems.length ? [] : seen,
  } satisfies Technical);
  if (problems.length) throw new Skip(problems.slice(0, 6).join("; "));
}

/** The writer's framework rule for its last scene. It says nothing about whether the words are true. */
const REWARD = "the reward (the last scene) must be a checked, useful claim";
/**
 * What the fact check found that stops a finished video. A should-fix goes on the piece's record instead: the medical check
 * must settle it and the trust check must answer it, and the gate then judges it by the owner's setting for should-fixes.
 */
export function factStops(problems: string[], r: FactResult): string[] {
  const onlyShould = r.verdict === "REVISE" && r.findings.some(f => f.severity === "should") && !r.findings.some(f => f.severity === "must");
  return problems.filter(x => x !== REWARD && x !== "an open should-fix" && !(onlyShould && x === "the verdict is REVISE"));
}

/** The flat space fact check of every spoken line and note, by its own agent, with sources it opened itself. */
async function facts(p: Piece, d: Deps) {
  const draft = p.json<Draft>("draft.json");
  const input = {
    kind: "short", title: draft.title, sentence: draft.sentence, scenes: draft.scenes, framework: "none", beats: [],
    lines_to_check: draft.scenes.flatMap(s => [...sentences(s.text), ...s.limits].map(text => ({ scene: s.id, text }))),
    advice_line: ADVICE, earlier_findings: [], reworded_for_the_voice: [], sources_the_maker_named: p.json("sources.json"),
    what_the_writer_may_use: { medicine_and_hormone_names_in_spoken_lines: SPOKEN_NAMES },
  };
  const ask = async (file: string, more: object = {}): Promise<FactFile> => {
    if (!p.has(file)) {
      const r = await d.agent<FactResult>({ name: "flat-fact-check", schema: factSchema, input: { ...input, ...more } });
      p.write(file, { out: r.out, opened: r.opened, searches: r.searches, ...(r.evidenceDigest ? { evidenceDigests: [r.evidenceDigest] } : {}) } satisfies FactFile);
    }
    return p.json<FactFile>(file);
  };
  const problemsOf = (f: FactFile) => factProblems(draft, f.out, f.opened, f.searches, []);
  let fact = await ask("fact/first.json");
  const gaps = problemsOf(fact).filter(isCheckerGap);
  if (gaps.length) {
    // gaps in the checker's own record go back to it once, and all it listed the first time still counts (make.ts script)
    const first = fact, again = await ask("fact/record.json", { your_last_check: first.out, fix_your_record: gaps });
    const listed = [...(Array.isArray(first.out.medicine_actions) ? first.out.medicine_actions : []), ...(Array.isArray(again.out.medicine_actions) ? again.out.medicine_actions : [])];
    fact = {
      out: { ...again.out, ...(Array.isArray(again.out.medicine_actions) ? { medicine_actions: listed } : {}) }, opened: [...new Set([...first.opened, ...again.opened])], searches: first.searches + again.searches,
      evidenceDigests: [...(first.evidenceDigests ?? []), ...(again.evidenceDigests ?? [])],
    };
    addFindings(p, "facts-first", first.out.findings);
  }
  const stops = factStops(problemsOf(fact), fact.out);
  if (stops.length) throw new Skip(`the fact check stopped it: ${stops.slice(0, 6).join("; ")}`);
  addFindings(p, "facts", fact.out.findings);
  p.write("facts.json", fact);
}

/** Every step, in order. From the medical check on, they are the flat space steps themselves. */
export const heroSteps: FlatStep[] = [
  { name: "technical", needs: "local", minutes: () => 30, in: p => ["final", "narration.wav", "draft.json", "timing.json", "on-screen.json"].map(f => (f === "final" ? [p.sha(p.video), p.sha(p.cover)] : p.sha(f))), out: () => ["technical.json"], run: technical },
  { name: "facts", needs: "claude", minutes: () => 25, in: p => [p.sha("draft.json"), p.sha("sources.json")], out: () => ["facts.json"], run: facts },
  ...checkSteps,
  ...scoreSteps.filter(s => s.name !== "lessons"),
];
