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
import { onScreenProblems, runGates, makeSteps, warnPiece, type Deps, type FactFile, type FlatStep, type OnScreen, type Technical } from "../flat/make.js";
import { coverProblems, fileProblems, measure } from "../flat/media.js";
import { scoreSteps } from "../flat/score.js";
import { labelCheckSchema, sceneNotesSchema, type Draft, type LabelCheck, type PostText, type SceneNotes, type Shots, type Topic } from "../flat/schema.js";
import { LIMITS, type Limits } from "../flat/settings.js";
import { Piece, Skip, skipPiece, stable, type State } from "../flat/state.js";
import { commands, hearWarnings, reportProblems } from "../flat/tools.js";
import { actProblems, hormonesIn, labelNameProblems, labelTimeProblems, medicinesIn, nameProblems, neverProblems, plainProblems, type Timing } from "../flat/words.js";
import { LABEL_LETTERS, NOTE_BOX, noteFits, signProblems, type Sign } from "./signs.js";
import { dayOf } from "../lib/meter.mjs";

/** What the maker gets as script.json. It sends the same file back, unchanged. */
export interface FilmScript {
  id: string; title: string; hook_text?: string; shots: { s: number; lab: string; text: string; key: string[]; note?: string; names?: string[]; care: string; beat?: string; rehook?: true }[];
  picture_facts: string[]; cover: { words: string }; medicines: string[]; key_warning: string; topic: Topic;
}
/** `hook`: scene 1's short words, drawn from the first frame. Left out when there are none, or scene 1 is too short to read them. */
export interface Timeline { dur: number; hook?: { text: string; t0: number; t1: number }; shots: { s: number; lab: string; note?: string; t0: number; t1: number; words: [number, string, number][] }[] }

/** The files the maker sends back, under the piece's film/ folder. */
export const FILM_FILES = ["final.mp4", "cover.jpg", "cover.json", "timeline.json", "signs.json", "script.json"] as const;
const film = (p: Piece) => FILM_FILES.map(f => p.sha(`film/${f}`));

/**
 * Flat space's limits, but the writer's plain format: the builder format plans pictures from flat space's own picture kit.
 * Share the story-led Short rules. The sandbox accepts 40 files including four metadata files, leaving 36 sets.
 */
export const heroLimits: Limits = {
  ...LIMITS, builder: { short: false, long: false }, adviceOnItsTurn: true,
  // the writer reads this object, so the box is said in words too
  short: { ...LIMITS.short, scenes: [1, 36], ...{ all_limits_of_one_scene_together: `at most ${NOTE_BOX.lines} lines of ${NOTE_BOX.letters} letters, counting " / " between them, and at most 6 letters for each word spoken in the scene. This replaces the 3 lines in your instructions. A hormone's name for the viewer is a limit of its own with nothing else in it, such as "Insulin": it is shown on the thing itself, not in these lines, so it doesn't count toward them. At most 2 hormone names in one scene, and a scene with one needs at least 8 spoken words` } },
  noteSays: `${NOTE_BOX.lines} lines of ${NOTE_BOX.letters} letters, counting " / " between them, and at most 6 letters for each word spoken in the scene. A hormone's name alone is a limit of its own and takes no room there. At most 2 hormone names in one scene, and a scene with one needs at least 8 spoken words`,
  noteProblem: (limits, said) => [
    ...(namesOf(limits).length > NAMES_MOST ? [`it names ${namesOf(limits).length} hormones on screen, and the most is ${NAMES_MOST}`] : []),
    ...(namesOf(limits).length && said.split(/\s+/).length < NAME_WORDS ? [`it names a hormone on screen, so it needs at least ${NAME_WORDS} spoken words for the name to be read`] : []),
    ...(!noteOf(limits) || noteFits(noteOf(limits)) ? [] : [`its limits don't fit on screen. Joined with " / ", they must fit ${NOTE_BOX.lines} lines of ${NOTE_BOX.letters} letters. Shorten them, or say one out loud`]),
    // it is up for as long as the scene is spoken: about 6 letters can be read for each spoken word
    ...(noteOf(limits).length > said.split(/\s+/).length * 6 ? [`its limits can't be read in the time the scene takes. They may have at most 6 letters for each spoken word in the scene`] : [])],
};

export function newHeroPiece(root: string, o: { date: string; piece: string; mode: State["mode"]; topic: Topic }): Piece {
  const p = Piece.create(root, { ...o, kind: "short" });
  // its one fix round is used from the start, and `hero` alone rules out a post-only round (checks.ts)
  p.state.hero = { tiktokCoverMs: 0 }; p.state.fixRound = 1;
  p.save();
  return p;
}

const SMALL_WORDS = new Set("a an the of in on at to into onto from and or your you its it is are after before under inside with by for as".split(" "));
const stem = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(?<=..)s$/, "").replace(/(?<=..)e$/, "");
const stems = (t: string) => t.split(/[\s-]+/).map(stem).filter(Boolean);

/** A word as the film's captions show it. */
export const shown = (w: string) => w.replace(/^[^\w]+|[^\w%]+$/g, "");
/** Names of things in the body that words.ts HORMONES leaves out, because its other rules are about hormones the voice describes. */
const MORE_NAMES = new Set(["glp1", "gip", "oxytocin", "dopamine", "serotonin", "growthhormone", "peptideyy", "pyy", "aldosterone", "thyroidhormone"]);
const plainName = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
/**
 * A limit that is only a hormone's name. It names a thing in the picture, so the film pins it to that thing: under the
 * caption it landed on whatever was behind it, and the name of the hormone sat on its receptor (2026-12-28).
 */
export const isName = (limit: string) => { const h = hormonesIn(limit); return (h.length === 1 && plainName(h[0]) === plainName(limit)) || MORE_NAMES.has(plainName(limit)); };
export const namesOf = (limits: string[]) => limits.filter(isName).map(x => x.trim()).filter((x, i, all) => all.findIndex(y => plainName(y) === plainName(x)) === i);
/** Every other small line, which must stay on screen while the scene is shown. The maker shows one line for each scene. */
export const noteOf = (limits: string[]) => limits.filter(x => !isName(x)).map(x => x.trim()).join(" / ");
/** The least time a name must be up in its scene, in stretches long enough to read. */
export const NAME_SECONDS = 1, NAME_STRETCH = 0.5;
/** Names in one scene at most, and the fewest spoken words of a scene that has one: a shorter scene is over before a name can be read (the maker stops under 1.4 s, after the voice is paid for). */
export const NAMES_MOST = 2, NAME_WORDS = 8;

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
    // the rules for every other word on screen, and no claim of its own: its words come from the script or a sourced fact.
    // A line that is corrected later is never where a label's words come from
    const at = `${s.scene}: its label`;
    out.push(...plainProblems(at, s.label), ...neverProblems(at, s.label), ...actProblems(at, s.label), ...nameProblems(at, s.label, [], []),
      ...labelNameProblems({ scenes: [{ id: s.scene, text: said, limits: [s.label] }] }));
    const wrong = new Set(draft.scenes.map(x => x.corrects).filter(Boolean)), from = new Set(stems([...draft.scenes.filter(x => !wrong.has(x.id)).map(x => x.text), ...x.picture_facts.map(f => f.fact)].join(" ")));
    if (s.label.split(/[\s-]+/).some(w => !SMALL_WORDS.has(w.toLowerCase()) && !from.has(stem(w)))) out.push(`${s.scene}: the label has a word that isn't in the script or your picture facts, or only in a line that is corrected later`);
    if (i && s.label.toLowerCase() === x.scenes[i - 1].label.toLowerCase()) out.push(`${s.scene}: the same label as the scene before`);
    if (!said.split(/\s+/).map(shown).includes(s.stress)) out.push(`${s.scene}: \`stress\` isn't one word of the scene`);
  });
  x.picture_facts.forEach((f, i) => { const u = sourceUrl(f.source); if (!u || !opened.includes(u)) out.push(`picture fact ${i + 1}: its source isn't an allowed page you opened`); });
  return out;
}

export function labelProblems(r: LabelCheck, x: SceneNotes): string[] {
  if (r.labels.map(l => l.scene).join() !== x.scenes.map(s => s.scene).join()) return ["the labels weren't all checked"];
  return r.labels.filter(l => l.result !== "pass").map(l => `${l.scene}: a second reader refused its label: ${l.why || "no reason given"}`);
}

/**
 * The advice scene's label is the channel's own words, always the same. A label written for it drops the "not" and reads as
 * an order ("Ask your prescriber"), and the second reader rightly refuses that: a test piece was lost to it (2026-12-28).
 * The second reader still reads this one with the others.
 */
export const ADVICE_LABEL = "Not personal advice";
export const fixedLabels = (x: SceneNotes, draft: Draft): SceneNotes =>
  ({ ...x, scenes: x.scenes.map(s => (draft.scenes.find(d => d.id === s.scene)?.care === "advice" ? { ...s, label: ADVICE_LABEL } : s)) });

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
    last = fixedLabels(r.out, draft); problems = sceneNoteProblems(last, draft, [...opened]);
    // a label is read alone, over a film that can't be changed later, so someone else reads them all before the voice is paid for
    if (!problems.length) {
      const read = `scenes/labels-${n}-${p.sha("draft.json")!.slice(0, 12)}.json`;
      if (!p.has(read)) p.write(read, (await d.agent<LabelCheck>({ name: "flat-label-check", schema: labelCheckSchema, input: {
        title: draft.title, scenes: last.scenes.map((s, i) => ({ scene: s.scene, label: s.label, spoken: draft.scenes[i].text, shown_under_the_picture: draft.scenes[i].limits, corrects: draft.scenes[i].corrects })),
        claims_and_sources: fact.out.claims, facts_for_the_pictures: last.picture_facts,
      } })).out);
      problems = labelProblems(p.json<LabelCheck>(read), last);
    }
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
    id: p.state.id, title: draft.title, ...(draft.hook_text ? { hook_text: draft.hook_text } : {}),
    shots: draft.scenes.map((s, i) => ({ s: i, lab: notes.scenes[i].label, text: s.text, key: [notes.scenes[i].stress.toLowerCase()], ...(noteOf(s.limits) ? { note: noteOf(s.limits) } : {}), ...(namesOf(s.limits).length ? { names: namesOf(s.limits) } : {}), care: s.care,
      ...(draft.beats.some(b => b.scene === s.id) ? { beat: draft.beats.find(b => b.scene === s.id)!.beat } : {}), ...([draft.rehook_scene, ...draft.rehooks].includes(s.id) ? { rehook: true as const } : {}) })),
    picture_facts: notes.picture_facts.map(f => f.fact), cover: { words: post.cover.words }, medicines: draft.medicines, key_warning: draft.key_warning, topic: p.state.topic,
  };
}

/** When a scene's name is up: signs with exactly its words, cut to the scene and joined where they overlap, without flashes. */
export function nameTimes(name: string, x: { t0: number; t1: number }, signs: Sign[]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of signs.filter(s => s.text === name).map(s => [Math.max(s.t0, x.t0), Math.min(s.t1, x.t1)] as [number, number]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0])) {
    const last = out.at(-1);
    if (last && a <= last[1] + 0.02) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out.filter(([a, b]) => b - a >= NAME_STRETCH - 0.01);
}
/** Every word the film shows: the hook text, the captions word by word, each scene's label, its small notes and names, and the signs in the picture. */
export const heroOnScreen = (t: Timeline, draft: Draft, signs: Sign[]): OnScreen[] => [...(t.hook ? [{ kind: "label" as const, scene: draft.scenes[0].id, text: t.hook.text, start: t.hook.t0, end: t.hook.t1 }] : []), ...t.shots.flatMap((x, i) => {
  const scene = draft.scenes[i].id, all = draft.scenes[i].limits, limits = all.filter(l => !isName(l));
  return [
    { kind: "caption" as const, scene, text: x.words.map(w => w[1]).join(" "), start: x.words[0][0], end: x.t1 },
    { kind: "label" as const, scene, text: x.lab, start: x.t0, end: x.t1 },
    ...(limits.length && x.note === noteOf(limits) ? limits : x.note ? [x.note] : []).map(text => ({ kind: "limit" as const, scene, text, start: x.t0, end: x.t1 })),
    ...namesOf(all).flatMap(text => nameTimes(text, x, signs).map(([start, end]) => ({ kind: "limit" as const, scene, text, start, end }))),
  ];
}), ...signs.map(s => ({ kind: "label" as const, scene: draft.scenes[Math.max(0, t.shots.findLastIndex(x => x.t0 <= s.t0))].id, text: s.text, start: s.t0, end: Math.min(s.t1, t.dur) })),
  // The persistent logo is drawn by style-tests/hsd/index.html outside the shot and sign lists.
  { kind: "label", scene: draft.scenes[0].id, text: "InforMed", start: 0, end: t.dur },
];

/** What the maker says about its own files: which video and cover its lists describe, and the words it drew on the cover. */
export interface CoverReport { tiktok_cover_ms?: unknown; words?: unknown; video_sha256?: unknown; cover_sha256?: unknown }

/** The moment TikTok shows as its cover: the maker's choice when it's in a plain scene, else the first frame, as in flat space. */
export function tiktokMoment(ms: unknown, t: Timeline, draft: Draft): number {
  if (!Number.isInteger(ms) || (ms as number) <= 0) return 0;
  const i = t.shots.findIndex(x => (ms as number) / 1000 >= x.t0 && (ms as number) / 1000 < x.t1), s = draft.scenes[i];
  return s && s.care === "none" && !s.limits.length && !draft.scenes.some(x => x.corrects === s.id) ? ms as number : 0;
}

/** How long the hook text is up when scene 1 is long enough, as the film's maker works it out (make_timeline.py hook_of). */
const hookSeconds = (t: string) => Math.max(2.15, 1.15 + 0.23 * t.split(" ").length);

/** Everything the film must agree with. An empty list means it was made from this script and this voice. */
export function filmProblems(o: { given: FilmScript; back: unknown; draft: Draft; timing: Timing; timeline: Timeline; signs: unknown; report: CoverReport; video: string | undefined; cover: string | undefined }): string[] {
  const { given, draft, timing, timeline } = o, out: string[] = [];
  if (stable(o.back) !== stable(given)) out.push("the film wasn't made from this piece's script");
  if (!o.video || o.report?.video_sha256 !== o.video || !o.cover || o.report.cover_sha256 !== o.cover) out.push("its lists don't belong to this video and cover");
  if (o.report?.words !== given.cover.words) out.push("the cover's words aren't the ones it was given");
  const list = timeline?.shots;
  if (!Array.isArray(list) || list.length !== given.shots.length || list.some(x => !Array.isArray(x?.words) || !x.words.length)) return [...out, "the film's scenes aren't the script's"];
  if (!(Math.abs(timeline.dur - timing.duration) <= 0.001)) out.push("the film and the voice have different lengths");
  list.forEach((x, i) => { if (x.lab !== given.shots[i].lab || (x.note ?? "") !== (given.shots[i].note ?? "")) out.push(`${draft.scenes[i].id}: its label or note on screen isn't the script's`); });
  // the hook text is the script's own, up from the first frame and gone by the end of scene 1. A film without it still counts
  const hook = timeline.hook as Timeline["hook"] | null;
  if (hook !== undefined && (!draft.hook_text || hook?.text !== draft.hook_text)) out.push("the hook text on screen isn't the script's");
  else if (hook && !(hook.t0 === 0 && Number.isFinite(hook.t1) && hook.t1 <= list[0].t1 + 0.001 && hook.t1 >= Math.min(list[0].t1, hookSeconds(draft.hook_text)) - 0.01)) out.push("the hook text is up at the wrong time");
  // a hook that was refused is never read any further
  if (out.some(x => x.startsWith("the hook text"))) return [...new Set(out)];
  // each scene's label and note stay up from its own start to the next one's, and every caption word is on time
  list.forEach((x, i) => {
    const said = timing.scenes[i].words, from = i ? list[i - 1].t1 : 0;
    if (!(Math.abs(x.t0 - from) <= 0.05 && Math.abs(x.t0 - (i ? timing.scenes[i].start : 0)) <= 0.5 && x.t1 > x.t0) || (i === list.length - 1 && !(Math.abs(x.t1 - timeline.dur) <= 0.05))) out.push(`${draft.scenes[i].id}: the scene is at the wrong time`);
    if (x.words.length !== said.length || x.words.some((w, n) => !(Math.abs(w[0] - said[n].start) <= 0.15))) out.push(`${draft.scenes[i].id}: a caption is at the wrong time`);
  });
  // word by word, so "2.5" is never shown as "25", or "90%" as "90"
  list.forEach((x, i) => { const said = draft.scenes[i].text.split(/\s+/).map(shown); if (x.words.length !== said.length || x.words.some((w, n) => w[1] !== said[n])) out.push(`${draft.scenes[i].id}: a caption word isn't the script's`); });
  const signs = signProblems(o.signs, { seconds: timing.duration, known: [...draft.scenes.flatMap(s => [s.text, ...s.limits]), ...given.picture_facts] });
  const seen = heroOnScreen(timeline, draft, signs.length ? [] : o.signs as Sign[]);
  // a name the script gives is on the thing itself, long enough to read
  if (!signs.length) list.forEach((x, i) => { for (const n of given.shots[i].names ?? []) if (nameTimes(n, x, o.signs as Sign[]).reduce((t, [a, b]) => t + b - a, 0) < NAME_SECONDS - 0.01) out.push(`${draft.scenes[i].id}: a name isn't shown on the thing itself for ${NAME_SECONDS} s`); });
  // a word naming one hormone is never up while the voice describes another
  const hormones = seen.filter(x => x.kind !== "caption").map(x => ({ scene: x.scene, names: hormonesIn(x.text), start: x.start, end: x.end })).filter(x => x.names.length);
  out.push(...signs, ...onScreenProblems(seen, draft, timing), ...labelTimeProblems(hormones, timing));
  return [...new Set(out)];
}

async function takeFilm(p: Piece) {
  const missing = FILM_FILES.filter(f => !p.has(`film/${f}`));
  if (missing.length) throw new Skip(`the film came back without ${missing.join(", ")}`);
  const read = <T>(f: string): T => { try { return p.json<T>(`film/${f}`); } catch { throw new Skip(`the film's ${f} can't be read`); } };
  const draft = p.json<Draft>("draft.json"), timeline = read<Timeline>("timeline.json"), signs = read<Sign[]>("signs.json"), report = read<CoverReport>("cover.json");
  const problems = filmProblems({ given: p.json("film-script.json"), back: read("script.json"), draft, timing: p.json("timing.json"), timeline, signs, report, video: p.sha("film/final.mp4"), cover: p.sha("film/cover.jpg") });
  if (problems.length) throw new Skip(`the film can't be used: ${problems.slice(0, 8).join("; ")}`);
  if (draft.hook_text && !timeline.hook) warnPiece(p, "film", "it doesn't show the hook text");
  p.write("on-screen.json", heroOnScreen(timeline, draft, signs));
  mkdirSync(p.path("final"), { recursive: true });
  copyFileSync(p.path("film/cover.jpg"), p.path(p.cover));
  copyFileSync(p.path("film/final.mp4"), p.path(p.video));
  p.state.hero = { ...p.state.hero, tiktokCoverMs: tiktokMoment(report.tiktok_cover_ms, timeline, draft) };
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
  // as in flat space: one ordinary word heard differently is a note for the owner, never a question for the trust check
  if (!problems.length) for (const w of hearWarnings(p)) warnPiece(p, "hear", w);
  p.write("technical.json", {
    result: problems.length ? "FAIL" : "PASS", video, cover, problems, warnings: gates.warnings,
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
/** The words, voice and handover are done, and the film isn't checked in yet. */
export const waitsForFilm = (p: Piece) => p.state.status === "making" && !!p.state.steps.handover && !p.state.steps.film;
/** Times one piece may be handed to the film's maker. */
export const FILM_TRIES = 2;
/** The most Claude starts one film may use: the scenes once, three reviews and two fixes (hsd-maker.yml, style-tests/hsd/round.sh). */
export const FILM_CALLS = 6;
const FILM_ORDER = "film-order.json";
/**
 * A film has no other provider to go on with, so one that runs out of the day's AI starts half way is lost, and its try with
 * it. With too few left (`left`; undefined when that can't be read) the piece waits for the next run instead. Like every wait
 * for the allowance, it doesn't count as a run. A second film also waits for the next day, by the AI
 * meter's own clock (not the audience's): the meter refuses the same
 * task again on the day it failed, so a try on that day could be spent on nothing. True when it waits.
 */
export function holdFilm(p: Piece, left: number | undefined, today = dayOf(Date.now())): boolean {
  if (!waitsForFilm(p) || FILM_FILES.every(f => p.has(`film/${f}`)) || (p.state.hero!.films ?? 0) >= FILM_TRIES) return false;
  const again = p.has(FILM_ORDER) && p.json<{ day: string }>(FILM_ORDER).day === today;
  if (!again && (left === undefined || left >= FILM_CALLS)) return false;
  p.state.status = "paused"; p.state.reason = again ? "film" : "budget"; if (p.state.runs > 0) p.state.runs--; p.save();
  return true;
}
/** Whether the piece needs a film now. Counted before the film starts, so a film job that dies is counted too. A film that is already here is never ordered again. */
export function orderFilm(p: Piece, today = dayOf(Date.now())): boolean {
  if (!waitsForFilm(p) || FILM_FILES.every(f => p.has(`film/${f}`))) return false;
  const n = p.state.hero!.films ?? 0;
  if (n >= FILM_TRIES) { skipPiece(p, `no film came back after ${FILM_TRIES} tries`); return false; }
  p.write(FILM_ORDER, { day: today }); p.state.hero!.films = n + 1; p.save();
  return true;
}
