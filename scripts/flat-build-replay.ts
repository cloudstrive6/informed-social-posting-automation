/**
 * Replays the builder (src/flat/build.ts) on saved pieces, with no AI and nothing paid: for every piece folder that holds
 * an approved draft.json and the voice's timing.json, it builds the shot plan and runs the kit's real validator on it
 * (lib/plan.mjs, and with --dry every frame's drawing checks, as validate.mjs does). It also runs the check that now
 * comes before the voice (builderProblems, with estimated word times) and says whether it agreed with the real timing.
 *
 *   npx tsx scripts/flat-build-replay.ts --dir <folder of piece folders, outside the repo> [--dry] [--save] [--bounds] [--only <name>] [--verbose]
 *
 * A draft from before the builder format has no `lines`, so it is adapted first, without changing a spoken word, a limit
 * or a care value: its sentences become the numbered lines, and each line's pictures are the worlds and subjects of the
 * `look` and `open` shots the old AI planner gave that sentence in the piece's own saved shot tries, kept only where the
 * catalogue allows them for that scene. Where a line has too few, or shares a world or subject with the line before,
 * a fixed rotation of worlds the scene itself names, then neutral ones, fills in. A missing urgent "action" is the words
 * after the sign. Nothing else changes, so a script that breaks one of the writer's new bounds still fails here, with
 * the rule. --save writes each built plan as shots-built.json in its piece folder. Prints no script words.
 */
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "../src/lib/config.js";
import { type Kind, CELL_WORLDS, builderProblems, buildShots, estimateTiming, lineProblems, pictureProblem, pictureSubjects, pictureWorlds, sceneTokens, sentenceSpans, TWO_PICTURES, VOICE_PACE } from "../src/flat/build.js";
import { editProblems, shotProblems } from "../src/flat/make.js";
import type { Draft, Line, Picture, Shots } from "../src/flat/schema.js";
import { LIMITS } from "../src/flat/settings.js";
import { loadJson } from "../src/flat/state.js";
import { supported } from "../src/flat/tools.js";
import { words, type Timing } from "../src/flat/words.js";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = (name: string) => process.argv.includes(`--${name}`);

const NEUTRAL: Picture[] = [
  { world: "lab", subject: "" }, { world: "path", subject: "" }, { world: "landmark", subject: "" },
  { world: "space", subject: "bulb" }, { world: "calendar-pages", subject: "" }, { world: "consult", subject: "" }, { world: "desk", subject: "notebook" }, { world: "bedroom", subject: "" },
];

/** A draft from before the builder format, as the builder's input. No spoken word, limit or care value changes. */
export function adapt(d: Draft, raw: any, tries: { shots: { scene: string; at: number; part: string; props_json?: string; props?: Record<string, unknown> }[] }[]): Draft {
  if (d.lines?.length) return d;
  const spans = sentenceSpans(d), old = tries.at(-1)?.shots ?? [], lines: Line[] = [];
  const named = (text: string): Picture[] => {
    const have = sceneTokens(text), out: Picture[] = [];
    for (const s of Object.keys(raw.subjects)) if (raw.subjects[s].group === "anatomy" && s !== "cell" && raw.subjects[s].needs.some((w: string) => have.has(w))) out.push({ world: "organ-space", subject: s }, { world: "space", subject: s });
    for (const w of pictureWorlds(raw)) if (raw.worldGuide[w].needs?.length && raw.worldGuide[w].needs.some((x: string) => have.has(x))) out.push({ world: w, subject: "" });
    for (const s of pictureSubjects(raw)) if (["object", "food"].includes(raw.subjects[s].group) && raw.subjects[s].needs.length && raw.subjects[s].needs.some((w: string) => have.has(w))) out.push({ world: "space", subject: s });
    return out;
  };
  let before: Picture[] = [];
  for (const [i, s] of spans.entries()) {
    const scene = d.scenes[s.si], calm = scene.care === "none" || scene.care === "breathing", need = words(s.text).length >= TWO_PICTURES ? 2 : 1;
    const organ = (p: Picture) => !!p.subject && p.subject !== "cell" && raw.subjects[p.subject]?.group === "anatomy", clash = (p: Picture, q: Picture) => (organ(p) && CELL_WORLDS.includes(q.world)) || (organ(q) && CELL_WORLDS.includes(p.world));
    const ok = (p: Picture, mine: Picture[]) => !pictureProblem(p, scene.text, raw) && !mine.some(q => q.world === p.world || clash(p, q)) && !before.some(q => q.world === p.world || (p.subject && q.subject === p.subject) || clash(p, q));
    const pictures: Picture[] = [];
    if (calm) {
      const fromOld = old.filter(x => x.scene === s.scene && x.at >= s.at && x.at < s.at + s.words && ["look", "open"].includes(x.part)).map(x => { const p = x.props ?? JSON.parse(x.props_json ?? "{}"); return p.foreshadow ? null : { world: String(p.world ?? ""), subject: typeof p.subject === "string" ? p.subject : "" }; }).filter(Boolean) as Picture[];
      const last = i === spans.length - 1, pool = [...fromOld, ...named(scene.text), ...NEUTRAL.slice(i % NEUTRAL.length), ...NEUTRAL.slice(0, i % NEUTRAL.length)];
      // the reward holds one large subject, so its first picture has one
      for (const p of last ? [...pool.filter(x => x.subject), ...pool] : pool) { if (pictures.length < Math.max(need, Math.min(3, fromOld.length)) && ok(p, pictures)) pictures.push(p); }
      before = pictures;
    } else { pictures.push({ world: "consult", subject: "" }); before = []; }
    lines.push({ n: i + 1, scene: s.scene, text: s.text, pictures });
  }
  const scenes = d.scenes.map(s => {
    if (s.care !== "urgent" || s.action) return s;
    const at = s.text.indexOf(s.cause), after = at >= 0 ? s.text.slice(at + s.cause.length).replace(/^[\s,;:]+(means\s+)?/, "").replace(/[.!?]+$/, "") : "";
    return { ...s, action: after };
  });
  const total = d.scenes.reduce((n, s) => n + words(s.text).length, 0);
  return { ...d, scenes, lines, audit: { words: total, counted_words: d.scenes.filter(s => s.care === "none").reduce((n, s) => n + words(s.text).length, 0), sentences: lines.length, scenes: d.scenes.length } };
}

const CALM = "Your prescriber knows your health and can help you decide.";
/**
 * --bounds: the two changes the writer's new bounds would have asked for, so the builder can be tried on the rest of each
 * script. (1) An advice scene that lasts under 4.1 s to the next scene gets one calm sentence after the advice line, with
 * its word times estimated from the voice's measured pace, and every later word moved back by that much. (2) Done by the
 * caller: when the kit refuses the hook title for leaving out its condition, hook_text is emptied.
 */
export function withBounds(d: Draft, t: Timing): { draft: Draft; timing: Timing; changed: string[] } {
  const a = d.scenes.findIndex(s => s.care === "advice"), next = t.scenes[a + 1];
  if (a < 0 || !next || next.words[0].start - t.scenes[a].words[0].start >= 4.1) return { draft: d, timing: t, changed: [] };
  const from = t.scenes[a].words.at(-1)!.end + VOICE_PACE.sentence, est = estimateTiming([{ id: "x", text: CALM }]).scenes[0], zero = est.words[0].start;
  const added = est.words.map(w => ({ w: w.w, start: +(from + w.start - zero).toFixed(3), end: +(from + w.end - zero).toFixed(3) })), by = added.at(-1)!.end - t.scenes[a].words.at(-1)!.end;
  const move = (x: number) => +(x + by).toFixed(3);
  const timing: Timing = { ...t, duration: Math.ceil((t.duration + by) * t.fps - 1e-6) / t.fps, scenes: t.scenes.map((s, i) => (i < a ? s : i === a ? { ...s, end: added.at(-1)!.end, words: [...s.words, ...added] } : { ...s, start: move(s.start), end: move(s.end), words: s.words.map(w => ({ ...w, start: move(w.start), end: move(w.end) })) })) };
  const draft: Draft = { ...d, scenes: d.scenes.map((s, i) => (i === a ? { ...s, text: `${s.text} ${CALM}` } : s)), lines: undefined, audit: undefined };
  return { draft, timing, changed: [`advice scene: one calm sentence added (${words(CALM).length} words, ${by.toFixed(2)} s, estimated times)`] };
}

export interface Replayed { piece: string; adapted: boolean; format: string[]; before: string[]; built: boolean; build: string[]; local: string[]; kit: string[]; dry: string[]; shots: number; plansTried: number; notes: string[] }

/** Every JSON file under a folder, in name order (a long video's planner tries sit one folder deeper, by part). */
const jsonUnder = (dir: string): any[] => readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(e => (e.isDirectory() ? jsonUnder(join(dir, e.name)) : e.name.endsWith(".json") ? [loadJson<any>(join(dir, e.name))] : []));
export async function replayOne(dir: string, o: { dry: boolean; save: boolean; bounds?: boolean; noHook?: boolean }): Promise<Replayed> {
  const { catalogue } = supported(), raw = catalogue.raw as any, L = LIMITS;
  const kit = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/plan.mjs")).href), dryKit = o.dry ? await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/dry.mjs")).href) : null;
  const music = await import(pathToFileURL(join(ROOT, "src/flat/kit/lib/music.mjs")).href);
  const first = loadJson<Draft>(join(dir, "draft.json")), bound = o.bounds ? withBounds(first, loadJson<Timing>(join(dir, "timing.json"))) : undefined;
  const saved: Draft = { ...(bound?.draft ?? first), ...(o.noHook ? { hook_text: "" } : {}) }, timing = bound?.timing ?? loadJson<Timing>(join(dir, "timing.json"));
  const tryDir = join(dir, "shots"), tries = existsSync(tryDir) ? jsonUnder(tryDir).filter(x => Array.isArray(x?.shots)) : [];
  const draft = adapt(saved, raw, tries), dropped = !!o.bounds && draft.scenes.at(-1)!.limits.length > 0 && JSON.stringify(draft.scenes.at(-1)!.limits) !== JSON.stringify(draft.scenes[0].limits);
  // --bounds (3): the kit's loop check can't take a last scene with limits of its own (they stay on the last frame), so the writer's bound leaves them out
  if (dropped) draft.scenes = draft.scenes.map((s, i) => (i === draft.scenes.length - 1 ? { ...s, limits: [] } : s));
  // a long piece says so in its own script.json; a piece from before that file is a Short
  const kind: Kind = existsSync(join(dir, "script.json")) && loadJson<{ kind?: string }>(join(dir, "script.json")).kind === "long" ? "long" : "short";
  const script = { id: "replay", kind, ...(draft.hook_text ? { hook_text: draft.hook_text } : {}), scenes: draft.scenes.map(s => ({ id: s.id, text: s.text, care: s.care, limits: s.limits })) };
  const out: Replayed = { piece: dir.split(/[\\/]/).pop()!, adapted: !saved.lines?.length, format: lineProblems(draft, raw, [], kind), before: builderProblems(draft, raw, L, [], kind), built: false, build: [], local: [], kit: [], dry: [], shots: 0, plansTried: 0, notes: [] };
  let r = buildShots(draft, timing, raw, L, { kind, most: 8 });
  // what the writer's own fix round would do with the builder's "worlds" refusal: move one sentence out of the world that fills too much
  for (let round = 0; round < 6 && !r.plans.length; round++) {
    const world = /^worlds: "([a-z-]+)" fills/.exec(r.problems[0] ?? "")?.[1], lines = draft.lines ?? [];
    if (!world) break;
    const uses = lines.map((l, i) => ({ l, i })).filter(x => x.l.pictures.some(p => p.world === world) && ["none", "breathing"].includes(draft.scenes.find(s => s.id === x.l.scene)!.care) && x.i < lines.length - 1);
    const target = uses[round % Math.max(1, uses.length)];
    if (!target) break;
    const scene = draft.scenes.find(s => s.id === target.l.scene)!, near = [lines[target.i - 1], lines[target.i + 1]].flatMap(l => l?.pictures ?? []);
    const swap = NEUTRAL.find(p => p.world !== world && p.world !== "consult" && p.world !== "space" && !pictureProblem(p, scene.text, raw) && !target.l.pictures.some(q => q.world === p.world) && !near.some(q => q.world === p.world || (p.subject && q.subject === p.subject)));
    if (!swap) break;
    target.l.pictures = target.l.pictures.map(p => (p.world === world ? swap : p));
    r = buildShots(draft, timing, raw, L, { kind, most: 8 });
  }
  const changed = [...(bound?.changed ?? []), ...(dropped ? ["last scene: its on-screen limits left out (the kit's loop check refuses them)"] : []), ...(o.noHook ? ["hook_text emptied (the kit refused it for leaving out its condition)"] : [])];
  out.build = r.problems;
  for (const plan of r.plans) {
    out.plansTried++;
    const local = [...shotProblems(plan.shots, draft, timing, catalogue, L[kind].format), ...editProblems(plan.shots, draft, timing, raw, kind, L).problems];
    const made = kit.buildPlan(script, timing, JSON.parse(JSON.stringify(plan.shots)));
    let dry: string[] = [];
    if (made.plan && dryKit) { const x = await dryKit.dryRun(made.plan, { workers: 4 }); dry = [...music.checkHits(made.plan, music.makeHits(made.plan, x.info)), ...x.problems.map((p: any) => `${p.id}: ${p.msg} (${p.frames} frames, from ${(p.first / 60).toFixed(2)} s)`)]; }
    out.local = local; out.kit = made.problems; out.dry = dry; out.shots = plan.shots.shots.length; out.notes = plan.notes;
    if (!made.problems.length && !dry.length) { out.built = true; if (o.save) { writeFileSync(join(dir, "shots-built.json"), JSON.stringify(plan.shots, null, 2)); writeFileSync(join(dir, "script-built.json"), JSON.stringify(script, null, 2)); writeFileSync(join(dir, "timing-built.json"), JSON.stringify(timing, null, 2)); } break; }
  }
  if (o.save && !out.built && r.plans.length) for (const [name, v] of [["shots-refused.json", r.plans.at(-1)!.shots], ["script-built.json", script], ["timing-built.json", timing]] as const) writeFileSync(join(dir, name), JSON.stringify(v, null, 2));
  out.notes = [...changed.map(x => `changed: ${x}`), ...out.notes];
  if (o.bounds && !o.noHook && !out.built && out.kit.some(x => /title: leaves out its condition/.test(x))) return replayOne(dir, { ...o, noHook: true });
  return out;
}

const main = async () => {
  const dir = resolve(arg("dir") ?? ""), inside = relative(ROOT, dir);
  if (!arg("dir") || !isAbsolute(dir) || !(inside.startsWith("..") || isAbsolute(inside))) throw new Error("--dir must be a full path outside the repo");
  const only = arg("only"), pieces = readdirSync(dir).filter(f => existsSync(join(dir, f, "draft.json")) && existsSync(join(dir, f, "timing.json")) && (!only || f.includes(only))).sort();
  const rows: Replayed[] = [];
  for (const f of pieces) {
    const r = await replayOne(join(dir, f), { dry: flag("dry"), save: flag("save"), bounds: flag("bounds") }); rows.push(r);
    const fail = r.built ? "" : (r.build[0] ?? r.kit[0] ?? r.dry[0] ?? "?");
    console.log(`${r.built ? "PASS" : "FAIL"} ${r.piece}${r.adapted ? " (adapted)" : ""}${r.notes.filter(x => x.startsWith("changed")).length ? ` [${r.notes.filter(x => x.startsWith("changed")).map(x => x.slice(9, 40)).join("; ")}]` : ""}: ${r.shots} shots, plan ${r.plansTried}; before the voice: ${r.before.length ? `refused (${r.before.map(x => x.split(/[ :]/)[0]).join(", ")})` : "ok"}; producer checks: ${r.local.length}${fail ? `; ${fail.replace(/"[^"]*"/g, '"..."').slice(0, 260)}` : ""}`);
    if (flag("verbose")) for (const x of [...r.format.map(y => `format: ${y}`), ...r.before.map(y => `before: ${y}`), ...r.local.map(y => `producer: ${y}`), ...r.kit.map(y => `kit: ${y}`), ...r.dry.map(y => `dry: ${y}`), ...r.notes.map(y => `note: ${y}`)]) console.log(`    ${x.slice(0, 400)}`);
  }
  const pass = rows.filter(r => r.built).length, agree = rows.filter(r => (r.before.length === 0) === r.built).length;
  console.log(`\n${pass} of ${rows.length} built a plan with no kit problems${flag("dry") ? " (every frame checked)" : " (plan checks only; add --dry for the frame checks)"}`);
  console.log(`before the voice: ${rows.filter(r => !r.before.length).length} accepted, of which ${rows.filter(r => !r.before.length && r.built).length} then built; ${rows.filter(r => r.before.length).length} refused, of which ${rows.filter(r => r.before.length && !r.built).length} could not be built either; agreement ${agree} of ${rows.length}`);
};
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
