/**
 * One Hero Science Diorama Short, from its topic to a finished, checked file. It is an ordinary flat space piece whose
 * pictures are made somewhere else, so every rule about words and safety is the flat space one, run by the same code:
 *
 *   script   flat space's writer and independent fact check, with every rewrite round, before anything is paid for
 *   scenes   a label for each scene, and checked facts about how things really look, for the film's maker
 *   post     flat space's post text and cover words
 *   voice    flat space's paid voice, with its one-time claim, its cost cap and its records
 *   handover what the maker gets. The piece then waits
 *   film     what came back: final.mp4, cover.jpg, cover.json, timeline.json, signs.json, and the script it was made from
 *   then flat space's own final checks, gate and score
 *
 * A must-fix in the words is settled before the film is made. Nothing after the film can change it, so there is no fix
 * round: the gate books it, books it with warnings, or stops it, by the owner's standing rules.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { sourceUrl } from "../flat/agent.js";
import { checkSteps } from "../flat/checks.js";
import { onScreenProblems, runGates, makeSteps, type Deps, type FactFile, type FlatStep, type OnScreen, type Technical } from "../flat/make.js";
import { coverProblems, fileProblems, measure } from "../flat/media.js";
import { scoreSteps } from "../flat/score.js";
import { sceneNotesSchema, type Draft, type PostText, type SceneNotes, type Shots, type Topic } from "../flat/schema.js";
import { LIMITS, type Limits } from "../flat/settings.js";
import { Piece, Skip, stable, type State } from "../flat/state.js";
import { commands, hearWarnings, reportProblems } from "../flat/tools.js";
import { medicinesIn, type Timing } from "../flat/words.js";
import { LABEL_LETTERS, NOTE_BOX, noteFits, signProblems, type Sign } from "./signs.js";

/** What the maker gets as script.json. It sends the same file back, unchanged. */
export interface FilmScript {
  id: string; title: string; shots: { s: number; lab: string; text: string; key: string[]; note?: string; care: string }[];
  picture_facts: string[]; cover: { words: string }; medicines: string[]; key_warning: string; topic: Topic;
}
export interface Timeline { dur: number; shots: { s: number; lab: string; note?: string; t0: number; t1: number; words: [number, string, number][] }[] }

/** The files the maker sends back, under the piece's film/ folder. */
export const FILM_FILES = ["final.mp4", "cover.jpg", "cover.json", "timeline.json", "signs.json", "script.json"] as const;
const film = (p: Piece) => FILM_FILES.map(f => p.sha(`film/${f}`));

/**
 * Flat space's limits, but the writer's plain format: the builder format plans pictures from flat space's own picture kit.
 * 8 scenes at most, since every scene is a set to build. The words, and the 50 s most for safety lines, stay as they are.
 */
export const heroLimits: Limits = {
  ...LIMITS, builder: { short: false, long: false },
  // the writer reads this object, so the box is said in words too
  short: { ...LIMITS.short, scenes: [6, 8], ...{ all_limits_of_one_scene_together: `at most ${NOTE_BOX.lines} lines of ${NOTE_BOX.letters} letters, counting " / " between them` } },
  noteProblem: limits => (noteFits(noteOf(limits)) ? [] : [`its limits don't fit on screen. Joined with " / ", they must fit ${NOTE_BOX.lines} lines of ${NOTE_BOX.letters} letters. Shorten them, or say one out loud`]),
};

export function newHeroPiece(root: string, o: { date: string; piece: string; mode: State["mode"]; topic: Topic }): Piece {
  const p = Piece.create(root, { ...o, kind: "short" });
  // its one fix round is used from the start, and `hero` alone rules out a post-only round (checks.ts)
  p.state.hero = { tiktokCoverMs: 0 }; p.state.fixRound = 1;
  p.save();
  return p;
}

/** A word as the film's captions show it. */
const shown = (w: string) => w.replace(/[^\w'-]/g, "");
/** Every small line that must stay on screen while the scene is shown. The maker shows one line for each scene. */
export const noteOf = (limits: string[]) => limits.map(x => x.trim()).join(" / ");

export function sceneNoteProblems(x: SceneNotes, draft: Draft, opened: string[]): string[] {
  const out: string[] = [];
  if (x.scenes.map(s => s.scene).join() !== draft.scenes.map(s => s.id).join()) return ["`scenes` needs exactly one entry for each scene, in order"];
  x.scenes.forEach((s, i) => {
    const said = draft.scenes[i].text, words = s.label.trim().split(/\s+/);
    if (s.label.trim().length > LABEL_LETTERS) out.push(`${s.scene}: the label has more than ${LABEL_LETTERS} letters`);
    if (words.length > 4) out.push(`${s.scene}: the label has more than 4 words`);
    if (/[.!?:;]/.test(s.label)) out.push(`${s.scene}: the label is a name, with no sentence marks`);
    const numbers = (t: string): string[] => t.match(/\d+(?:\.\d+)?/g) ?? [];
    for (const n of numbers(s.label)) if (!numbers(said).includes(n)) out.push(`${s.scene}: the label has a number the scene doesn't say`);
    if (medicinesIn(s.label).length) out.push(`${s.scene}: the label names a medicine`);
    if (i && s.label.toLowerCase() === x.scenes[i - 1].label.toLowerCase()) out.push(`${s.scene}: the same label as the scene before`);
    if (!said.split(/\s+/).map(shown).includes(s.stress)) out.push(`${s.scene}: \`stress\` isn't one word of the scene`);
  });
  x.picture_facts.forEach((f, i) => { const u = sourceUrl(f.source); if (!u || !opened.includes(u)) out.push(`picture fact ${i + 1}: its source isn't an allowed page you opened`); });
  return out;
}

async function scenes(p: Piece, d: Deps) {
  const draft = p.json<Draft>("draft.json"), fact = p.json<FactFile>("facts.json");
  let last: SceneNotes | undefined, problems: string[] = [];
  const opened = new Set<string>();
  for (let n = 0; n < 3; n++) {
    const file = `scenes/try-${n}-${p.sha("draft.json")!.slice(0, 12)}.json`;
    if (!p.has(file)) {
      const r = await d.agent<SceneNotes>({ name: "flat-scenes", schema: sceneNotesSchema, input: {
        title: draft.title, scenes: draft.scenes.map(s => ({ scene: s.id, text: s.text, shown_under_the_picture: s.limits })),
        sources_already_used: [...new Set(fact.out.claims.flatMap(c => c.sources.map(s => s.url)))], previous: last ?? null, problems_to_fix: problems,
      } });
      p.write(file, { out: r.out, opened: r.opened });
    }
    const r = p.json<{ out: SceneNotes; opened: string[] }>(file);
    for (const u of r.opened) opened.add(u);
    last = r.out; problems = sceneNoteProblems(last, draft, [...opened]);
    if (!problems.length) {
      p.write("scenes.json", last);
      // one shot for each scene, so the reviewers look closely at every cut
      p.write("shots.json", { format: "short", peak: { scene: "s1", at: 0 }, shots: last.scenes.map((s, i) => ({ id: `h${i + 1}`, scene: s.scene, at: 0, part: "hero-scene", props: { world: s.label } })) } satisfies Shots);
      return;
    }
  }
  throw new Skip(`after 2 fixes: ${problems.slice(0, 6).join("; ")}`);
}

export function filmScript(p: Piece): FilmScript {
  const draft = p.json<Draft>("draft.json"), notes = p.json<SceneNotes>("scenes.json"), post = p.json<PostText>("post.json");
  return {
    id: p.state.id, title: draft.title,
    shots: draft.scenes.map((s, i) => ({ s: i, lab: notes.scenes[i].label, text: s.text, key: [notes.scenes[i].stress.toLowerCase()], ...(s.limits.length ? { note: noteOf(s.limits) } : {}), care: s.care })),
    picture_facts: notes.picture_facts.map(f => f.fact), cover: { words: post.cover.words }, medicines: draft.medicines, key_warning: draft.key_warning, topic: p.state.topic,
  };
}

/** Every word the film shows: the captions word by word, each scene's label, its small notes, and the signs in the picture. */
export const heroOnScreen = (t: Timeline, draft: Draft, signs: Sign[]): OnScreen[] => [...t.shots.flatMap((x, i) => {
  const scene = draft.scenes[i].id, limits = draft.scenes[i].limits;
  return [
    { kind: "caption" as const, scene, text: x.words.map(w => w[1]).join(" "), start: x.words[0][0], end: x.t1 },
    { kind: "label" as const, scene, text: x.lab, start: x.t0, end: x.t1 },
    ...(limits.length && x.note === noteOf(limits) ? limits : x.note ? [x.note] : []).map(text => ({ kind: "limit" as const, scene, text, start: x.t0, end: x.t1 })),
  ];
}), ...signs.map(s => ({ kind: "label" as const, scene: draft.scenes[Math.max(0, t.shots.findLastIndex(x => x.t0 <= s.t0))].id, text: s.text, start: s.t0, end: Math.min(s.t1, t.dur) }))];

/** Everything the film must agree with. An empty list means it was made from this script and this voice. */
export function filmProblems(o: { given: FilmScript; back: unknown; draft: Draft; timing: Timing; timeline: Timeline; signs: unknown; tiktokCoverMs: unknown }): string[] {
  const { given, draft, timing, timeline } = o, out: string[] = [];
  if (stable(o.back) !== stable(given)) out.push("the film wasn't made from this piece's script");
  const list = timeline?.shots;
  if (!Array.isArray(list) || list.length !== given.shots.length || list.some(x => !Array.isArray(x?.words) || !x.words.length)) return [...out, "the film's scenes aren't the script's"];
  if (!(Math.abs(timeline.dur - timing.duration) <= 0.001)) out.push("the film and the voice have different lengths");
  list.forEach((x, i) => { if (x.lab !== given.shots[i].lab || (x.note ?? "") !== (given.shots[i].note ?? "")) out.push(`${draft.scenes[i].id}: its label or note on screen isn't the script's`); });
  const signs = signProblems(o.signs, { seconds: timing.duration, known: [...draft.scenes.flatMap(s => [s.text, ...s.limits]), ...given.picture_facts] });
  out.push(...signs, ...onScreenProblems(heroOnScreen(timeline, draft, signs.length ? [] : o.signs as Sign[]), draft, timing));
  const ms = o.tiktokCoverMs;
  if (!Number.isInteger(ms) || (ms as number) < 0 || (ms as number) >= timing.duration * 1000) out.push("TikTok's cover moment isn't in the film");
  return [...new Set(out)];
}

async function takeFilm(p: Piece) {
  const missing = FILM_FILES.filter(f => !p.has(`film/${f}`));
  if (missing.length) throw new Skip(`the film came back without ${missing.join(", ")}`);
  const draft = p.json<Draft>("draft.json"), timeline = p.json<Timeline>("film/timeline.json"), signs = p.json<Sign[]>("film/signs.json"), ms = p.json<{ tiktok_cover_ms?: unknown }>("film/cover.json").tiktok_cover_ms;
  const problems = filmProblems({ given: p.json("film-script.json"), back: p.json("film/script.json"), draft, timing: p.json("timing.json"), timeline, signs, tiktokCoverMs: ms });
  if (problems.length) throw new Skip(`the film can't be used: ${problems.slice(0, 8).join("; ")}`);
  p.write("on-screen.json", heroOnScreen(timeline, draft, signs));
  mkdirSync(p.path("final"), { recursive: true });
  copyFileSync(p.path("film/cover.jpg"), p.path(p.cover));
  copyFileSync(p.path("film/final.mp4"), p.path(p.video));
  p.state.hero = { tiktokCoverMs: ms as number };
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
  if (problems.length) throw new Skip(`failed: ${problems.slice(0, 6).join("; ")}`);
}

const flat = (name: string): FlatStep => {
  const s = makeSteps.find(x => x.name === name);
  if (!s) throw new Error(`flat space has no ${name} step`);
  return s;
};
const shas = (p: Piece, ...names: string[]) => names.map(n => p.sha(n));

/** Every step, in order. "film" is the first one after the voice that needs no key, so a run with the login stops there and waits. */
export const heroSteps: FlatStep[] = [
  flat("script"),
  { name: "scenes", needs: "claude", minutes: () => 25, in: p => shas(p, "draft.json", "facts.json"), out: () => ["scenes.json", "shots.json"], run: scenes },
  flat("post"),
  flat("voice"),
  flat("timing"),
  {
    name: "handover", needs: "claude", minutes: () => 1, in: p => shas(p, "draft.json", "scenes.json", "post.json", "timing.json"), out: () => ["film-script.json"],
    run: async p => { p.write("film-script.json", filmScript(p)); },
  },
  { name: "film", needs: "local", minutes: () => 5, in: p => [film(p), shas(p, "film-script.json", "draft.json", "timing.json")], out: p => [p.video, p.cover, "on-screen.json"], run: takeFilm },
  { name: "technical", needs: "local", minutes: () => 30, in: (p, d) => [shas(p, p.video, p.cover, "narration.wav", "draft.json", "timing.json", "on-screen.json"), d.kit().hash], out: () => ["technical.json", "gates.json", "heard.json"], run: technical },
  ...checkSteps,
  ...scoreSteps.filter(s => s.name !== "lessons"),
];
/** The words, voice and handover are done, and only the film is missing. */
export const waitsForFilm = (p: Piece) => p.state.status === "making" && !!p.state.steps.handover && !p.state.steps.film;
