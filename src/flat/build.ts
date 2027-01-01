/**
 * The builder: turns a Short's approved script and its voice timing into a shot plan, with no AI (2026-12-15).
 *
 * The writer and the builder are a pair. The writer's output is a strict format: numbered spoken sentences (`lines`), each
 * in a scene with a framework beat, and each with the pictures that show it, chosen from the catalogue's own names. The
 * builder accepts only that format and works mechanically: one shot per sentence, a long sentence split at a word start,
 * the hook set first, camera moves from the catalogue's list by beat with no move twice in a row, and every length rule of
 * the visuals kit met by how the cuts are chosen. When no legal plan exists it says which rule and which scene, and that
 * goes back to the writer before the voice is paid for (builderProblems, with the voice's pace estimated). After the voice
 * the same builder runs on the real word times.
 *
 * From 2026-12-12 to 2026-12-14 the AI shot planner used 38 Claude starts and 9 of 13 pieces stopped at it.
 */
import { FORESHADOW_SECONDS, LAST_LINE_WORDS, NEW_LIMITS_SECONDS, OWN_PARTS, PACE_PAUSE, PACE_SLACK, SLOW_MOVE } from "./make.js";
import type { Draft, Line, Picture, Shot, Shots } from "./schema.js";
import { ADVICE, ANSWER_GRACE, PEAK, type Limits } from "./settings.js";
import { readFileSync } from "node:fs";
import { medicinesIn, sentences, SHORT_WORDS_LEAST, spokenWords, voiceGate, words as split, type Timing } from "./words.js";

// ---------- the catalogue, as the builder reads it ----------

interface PartSpec { seconds?: number[]; shortSeconds?: number[]; props?: Record<string, { values?: string[] }>; poses?: Record<string, { needs: string[]; worlds: string[]; acts?: string[] }>; avoid?: string[]; acts?: string[] }
interface Cat {
  parts: Record<string, PartSpec>; worlds: string[];
  worldGuide: Record<string, { kind?: string; needs?: string[]; holds?: string[]; must?: boolean }>;
  subjects: Record<string, { group: string; needs?: string[]; avoid?: string[]; acts?: string[] }>;
  backdrops: Record<string, { needs?: string[]; formats?: string[] }>; cameraGuide: Record<string, { framing: string }>; actionWords?: string[];
}
const cat = (raw: unknown) => raw as Cat;
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** The kit's own word rules (clean and tokens in src/flat/kit/lib/text.mjs). The self-test keeps them equal. */
export const cleanWord = (w: string) => w.toLowerCase().replace(/[‘’]/g, "'").replace(/^[^a-z0-9%$]+|[^a-z0-9%$]+$/g, "");
export const tokensOf = (s: string) => String(s).split(/\s+/).map(cleanWord).filter(Boolean);
/** A scene's words as the kit matches them against a world's or subject's `needs`: hyphenated words count whole and in parts. */
export const sceneTokens = (text: string) => new Set([...tokensOf(text), ...tokensOf(text.replace(/-/g, " "))]);
const says = (have: Set<string>, need: string[] | undefined) => !need?.length || need.some(w => have.has(w));

/**
 * Places the render's palette check (film-palette) refuses: in at least one test video, in some palette variant, their
 * colour family was more than two steps from the video's own. A Short's builder never uses them, and the writer isn't
 * offered them. Measured by the kit itself (src/flat/kit/tests/palette-places.mjs, saved in palette-places.json); the
 * builder's self-test keeps this list equal to that file, and fails when the kit's files have changed until it is
 * measured again. A place the owner approves as drawn (PALETTE_ALLOWED in src/flat/kit/lib/film.mjs: muscle-fibres,
 * fat, inside-stomach, liver-tissue) is never refused, so it isn't here.
 */
export const OFF_PALETTE_PLACES: readonly string[] = [];
/**
 * Pictures with a colour outside the ink-teal and blue, named to the writer when the kit's check finds a Short all one
 * colour (film-colours, which the kit's check runs on the frames it reads; kitToWriter in make.ts): each has at least
 * ACCENT_LEAST patches a settled look in a hue family outside 4 to 8, in at least two of the three palette variants.
 * A first setting, measured with the list above (palette-places.json) and kept equal to it by the same test.
 */
export const ACCENT_PICTURES: readonly string[] = ["inside-gut", "kitchen/fruit", "kitchen/hot-drink", "kitchen/jug", "kitchen/meal", "kitchen/small-cup", "kitchen/soup", "kitchen/toast", "kitchen/water", "organ-space/brain", "organ-space/gut"];
export const ACCENT_LEAST = 40;

/** The worlds a sentence's picture may use: the ones the `look` part offers (the `open` part offers the same), less the places the palette check refuses. */
export const pictureWorlds = (raw: unknown): string[] => (cat(raw).parts.look?.props?.world?.values ?? []).filter(w => !OFF_PALETTE_PLACES.includes(w));
/** The subjects a picture may hold: everything some world can hold. "" is no subject. */
export const pictureSubjects = (raw: unknown): string[] => {
  const c = cat(raw), groups = new Set(pictureWorlds(raw).flatMap(w => c.worldGuide[w]?.holds ?? []));
  return Object.keys(c.subjects).filter(s => groups.has(c.subjects[s].group));
};

/** The kit's own medicine names (kit/medicines.json, the list plan.mjs reads), so a person is kept away from them here too */
const KIT_MEDICINES: string[] = (JSON.parse(readFileSync(new URL("./kit/medicines.json", import.meta.url), "utf8")).medicines as { names: string[] }[]).flatMap(m => m.names.map(n => n.toLowerCase()));
/** Medicine names in a scene, by the kit's list and the voice's wider pattern, so the builder refuses at least what plan.mjs refuses */
export const personMedicines = (sceneText: string): string[] => { const have = sceneTokens(sceneText); return [...new Set([...KIT_MEDICINES.filter(n => have.has(n)), ...medicinesIn(sceneText)])]; };
/** The person poses a picture may use (the kit's `person` part, 2026-12-21). */
export const picturePoses = (raw: unknown): string[] => Object.keys(cat(raw).parts.person?.poses ?? {});
/**
 * The first word in a scene that keeps a person out of it, or "": a word on the person part's avoid list (medicine, a
 * dosing schedule, a condition, a body size, one person's own story) or a medicine's name. plan.mjs refuses the same.
 */
export function personGuard(sceneText: string, raw: unknown): string {
  const have = sceneTokens(sceneText);
  return (cat(raw).parts.person?.avoid ?? []).find(x => have.has(x)) ?? personMedicines(sceneText)[0] ?? "";
}
/**
 * The picture as it is shown. A pose on a scene the guard keeps a person out of is dropped in code, so the line shows a
 * plain look instead of going back to the writer ("take a walk" says "take", "once the meal ends" says "once"). A pose
 * that acted out the scene's action word ("walk") hands it to a subject that acts it out in the same world, the shoe.
 */
/** The only subject groups that may stand in for a dropped pose: plain things, never anything person-like. A new group stays out until it is added here on purpose */
export const STAND_IN_GROUPS: readonly string[] = ["object"];
export function shownPicture(p: Picture, sceneText: string, raw: unknown): Picture {
  if (!p.pose || !personGuard(sceneText, raw)) return p;
  const { pose, ...look } = p, c = cat(raw), have = sceneTokens(sceneText), acts = (c.parts.person?.poses?.[pose]?.acts ?? []).filter(w => have.has(w));
  if (!acts.length || look.subject) return look;
  const actor = pictureSubjects(raw).find(k => STAND_IN_GROUPS.includes(c.subjects[k].group) && c.subjects[k].acts?.some(w => acts.includes(w)) && c.worldGuide[look.world]?.holds?.includes(c.subjects[k].group));
  return actor ? { ...look, subject: actor } : look;
}
/** A draft with every picture as it is shown (shownPicture): the writer's answer and the builder both go through it */
export function guardPoses(d: Draft, raw: unknown): Draft {
  if (!d.lines?.some(l => l.pictures.some(p => p.pose))) return d;
  const text = new Map(d.scenes.map(s => [s.id, s.text]));
  return { ...d, lines: d.lines.map(l => ({ ...l, pictures: l.pictures.map(p => shownPicture(p, text.get(l.scene) ?? l.text, raw)) })) };
}
/** A scene about sugar or glucose: the kit's vessel shows only red cells, so there it says the red cells are the sugar's source */
export const SUGAR_WORDS = /\b(?:sugars?|glucose)\b/i;
/** A line about cells may show loose ones, and one that names an organ may not */
const CELL_WORDS = /\bcell(?:s|ular)?\b/i, ORGAN_WORDS = /\b(?:stomachs?|guts?|intestines?|bowels?|livers?|kidneys?|pancreas|lungs?|nerves?|hearts?|brains?|muscles?)\b/i;
/** Whole cells under a line about a hormone or the blood, or right after one that goes into the blood, say that the cells themselves travel there */
const HORMONE_WORDS = /\bhormones?\b/i, BLOOD_WORDS = /\bblood(?:stream)?\b/i, IN_BLOOD = /\b(?:in|into|through|around|enters?|reach(?:es)?) (?:the |your )?blood(?:stream)?\b(?! (?:sugar|glucose|pressure|cells?|tests?)\b)/i;
/**
 * The writer's answer with a blood vessel in a scene about sugar changed to a plain picture in code, never a rewrite
 * (2026-12-27 S43: "keeping your blood sugar steady" over red cells alone was a must-fix, on a finished and paid Short).
 * Only the writer's answer goes through it, never a saved draft in the builder, so a piece whose voice is paid for keeps its
 * plans. The plain picture shares no world and no subject with its own line or the lines beside it (two each side in a long
 * video), and has a subject on the first and last lines. The bulb comes last: the red cells backdrop shows behind it. With no
 * such picture the vessel stays, for the checks.
 * Loose cells on a line that names an organ, and no cells, change the same way (2026-12-28 S1: "your meal stays in your
 * stomach" over drifting cells was a must-fix). Never to an organ's own place: that could mislead beside a medicine or a
 * feeling. They stay where the change would leave a video short of different worlds.
 * Loose cells on a line about a hormone or the blood, or right after one that goes into the blood, change too (2026-12-28 S51:
 * whole cells after "both are released into your blood" were a must-fix twice, because the fix round keeps the pictures).
 * An advice scene never gets the bulb: its calm shot can't be in space.
 */
export function guardVessels(d: Draft, raw: unknown, kind: Kind = "short"): Draft {
  if (!d.lines?.some(l => l.pictures.some(p => p.world === "inside-vessel" || p.world === "drifting-cells"))) return d;
  const text = new Map(d.scenes.map(s => [s.id, s.text])), lines = d.lines.map(l => ({ ...l, pictures: [...l.pictures] })), far = kind === "long" ? 2 : 1;
  const [bulb, first3] = [PLAIN_PICTURES.filter(p => p.world === "space"), PLAIN_PICTURES.filter(p => p.world !== "space")];
  // the lines the builder's own count of different worlds takes
  const care = new Map(d.scenes.map(s => [s.id, s.care])), counted = (x: Line) => { const c = care.get(x.scene); return c === "none" || c === "breathing" || (c === "advice" && x.text !== ADVICE); };
  for (const [i, l] of lines.entries()) for (const j of l.pictures.keys()) {
    const said = text.get(l.scene) ?? l.text;
    const loose = l.pictures[j].world === "drifting-cells" && !l.pictures[j].pose
      && (((ORGAN_WORDS.test(l.text) || HORMONE_WORDS.test(l.text)) && !CELL_WORDS.test(l.text)) || BLOOD_WORDS.test(l.text) || IN_BLOOD.test(lines[i - 1]?.text ?? ""));
    if (!loose && (l.pictures[j].world !== "inside-vessel" || !SUGAR_WORDS.test(said))) continue;
    const others = new Set(lines.flatMap((x, a) => (counted(x) ? x.pictures.filter((_, b) => a !== i || b !== j).map(p => p.world) : [])));
    const fewer = (world: string) => loose && !others.has("drifting-cells") && others.has(world) && others.size < (kind === "short" ? WORLDS_LEAST : LONG_WORLDS_LEAST);
    const near = lines.slice(Math.max(0, i - far), i + far + 1).flatMap(x => x.pictures), end = i === 0 || i === lines.length - 1;
    const plain = [...first3.map((_, n) => first3[(n + i) % first3.length]), ...bulb].find(x => (!end || x.subject) && !(x.world === "space" && care.get(l.scene) === "advice") && !near.some(y => y.world === x.world || (x.subject && y.subject === x.subject)) && !fewer(x.world) && !pictureProblem(x, said, raw));
    if (plain) l.pictures[j] = { ...plain };
  }
  return { ...d, lines };
}
/** Why a person can't do this pose in this picture's world for this scene (plan.mjs checks the same), or "". Only worlds that need no subject, so the shot can fall back to a plain look */
function poseProblem(p: Picture, sceneText: string, raw: unknown): string {
  const c = cat(raw), person = c.parts.person, pose = person?.poses?.[p.pose ?? ""], have = sceneTokens(sceneText);
  if (!person || !pose) return `"${p.pose}" isn't a pose. Use one of: ${picturePoses(raw).join(", ")}, or ""`;
  if (p.subject) return `a picture with a pose shows a person and no subject, so its subject is ""`;
  if (!pose.worlds.includes(p.world) || c.worldGuide[p.world]?.must || OFF_PALETTE_PLACES.includes(p.world)) return `the pose "${p.pose}" can only be shown in: ${pose.worlds.filter(x => !c.worldGuide[x]?.must && !OFF_PALETTE_PLACES.includes(x)).join(", ")}`;
  if (!says(have, pose.needs)) return `the pose "${p.pose}" needs its scene to say one of: ${pose.needs.slice(0, 8).join(", ")}`;
  const near = personGuard(sceneText, raw); if (near) return `a person can't be shown in a scene that says "${near}": it could read as a patient's own story or as treatment`;
  return "";
}

/** Why this picture can't show this scene, by the catalogue's own rules (plan.mjs checks the same), or "". */
export function pictureProblem(picture: Picture, sceneText: string, raw: unknown): string {
  const p = shownPicture(picture, sceneText, raw), c = cat(raw), have = sceneTokens(sceneText), w = c.worldGuide[p.world];
  if (p.pose) { const why = poseProblem(p, sceneText, raw); if (why) return why; }
  if (OFF_PALETTE_PLACES.includes(p.world)) return `the world "${p.world}" can't be used in a Short: its colours fall outside the channel's palette, and the finished video's colour check refuses it. Show this sentence in another world`;
  if (!pictureWorlds(raw).includes(p.world) || !w) return `"${p.world}" isn't a world a picture can use`;
  if (!says(have, w.needs)) return `the world "${p.world}" shows one part of the body, so its scene must say one of: ${w.needs!.slice(0, 6).join(", ")}. Use a neutral world, or one the scene names`;
  if (!p.subject) return w.must && !p.pose ? `the world "${p.world}" needs a subject` : "";
  const s = c.subjects[p.subject];
  if (!s || !pictureSubjects(raw).includes(p.subject)) return `"${p.subject}" isn't a subject a picture can use`;
  if (!w.holds?.includes(s.group)) return `the world "${p.world}" can't hold the subject "${p.subject}"${w.holds?.length ? "" : " (it holds no subject)"}. Worlds that can: ${pictureWorlds(raw).filter(x => c.worldGuide[x]?.holds?.includes(s.group)).join(", ")}`;
  if (!says(have, s.needs)) return `the subject "${p.subject}" needs its scene to say one of: ${s.needs!.slice(0, 8).join(", ")}`;
  if (s.avoid?.some(x => tokensOf(sceneText).includes(x))) return `the subject "${p.subject}" could mislead in a scene that says "${s.avoid.find(x => tokensOf(sceneText).includes(x))}"`;
  // the store shows one chain of stored fuel. Beside a measured amount of fat it read as what the body scan saw (2026-12-27 S32)
  const measured = p.subject === "fat-store" ? FAT_MEASURED.exec(sceneText)?.[0] : undefined;
  if (measured) return `the subject "fat-store" shows stored fuel, and a scene that says "${measured}" is about how much fat was measured. Use another subject, such as a clipboard`;
  if (OWN_PARTS[p.subject]?.includes(p.world)) return `"${p.world}" is made of smaller parts of the ${p.subject}, so the ${p.subject} can't be shown in it`;
  return "";
}

/** Words that make a line about a measured amount of fat, never the store itself */
export const FAT_MEASURED = /\bfat mass\b|\b(?:body )?scan(?:s|ned)?\b/i;

// ---------- the voice's pace, estimated ----------

/**
 * How the approved voice paces a script, measured from the 17 real narrations of 2026-12-09 to 2026-12-15 (1,700 words):
 * a word takes `word` + `letter` x its letters seconds, a comma adds `comma`, a sentence end inside a scene adds
 * `sentence`, and a new scene `scene`. The first word starts at `lead`, and `tail` follows the last one. Over those
 * narrations the estimate of a scene's time was within 0.83 to 1.15 of the real time for 8 in 10 scenes, and closer for
 * longer stretches, so every check before the paid voice must hold at each read of the script's own pace band (paceBand),
 * with BEFORE_MARGIN on top for the scenes that have a shortest length.
 */
export const VOICE_PACE = { lead: 0.13, word: 0.096, letter: 0.0321, comma: 0.1, sentence: 0.44, scene: 0.47, tail: 0.38 } as const;
/**
 * Before the voice, a scene that must last at least so long (new limits, a warning, an urgent sign, the last line) needs
 * this many seconds more than the kit's own minimum: a short scene's real time strays further from the estimate than a
 * long one's, mostly through the pause after it (0.03 to 1.08 s in the real narrations).
 */
export const BEFORE_MARGIN = 0.25;
/** The fewest words a Short's middle scene may have when it can't share the shot before it, checked before the voice. */
export const OWN_SHOT_WORDS = 5;
/**
 * The longest a warning scene may last before the voice, from its first word to the next scene's. The catalogue lets the
 * warning shot last far longer, but the kit also wants new content at least every 6.6 s, and a warning scene is one shot
 * whose only new content comes about a second in: so a scene over about 7.7 s is refused for "no new content" whatever
 * the plan. 2026-12-16, a local run: a 24-word warning lasted 8.02 s at the slow read and 8.62 s with a stand-in voice
 * 12% slow, and the kit refused all 9 plans (it accepted the scene at 7.66 s). The writer was told 57 words would fit.
 */
export const WARNING_MOST = 7.6;
/**
 * The same "new content every 6.6 s" rule holds for an urgent scene, but it ends a different stretch. The urgent-help shot
 * shows its sign whole at the start, its phone changes state part way through the sign, and its action text appears when
 * the action is said: so what runs out is the time from the action's first word to the next scene, not the scene.
 * 2026-12-16, a local run with the kit's real validator (the builder's fixture, one scene stretched, 4 plans a pace):
 * an urgent scene with its action last passed at every length tried, up to 10.77 s; one with its action early passed
 * with 7.22 s after the action (a 10.22 s scene) and was refused for "no new content" with 8.25 s (11.68 s). A warning
 * with its cause alone, in the same run, was refused at 8.22 s. So a cap of WARNING_MOST on the whole urgent scene would
 * refuse scenes the kit accepts; the stretch after the action is capped at the kit's own 6.6 s, at the slowest read.
 */
export const URGENT_AFTER_ACTION = 6.6;
/** The index of the scene word where `action` starts (it is copied word for word from the text), or -1. */
export function actionWord(text: string, action: string): number {
  const bare = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, ""), t = split(text).map(bare), a = split(action).map(bare).filter(Boolean);
  if (!a.length) return -1;
  for (let k = 0; k + a.length <= t.length; k++) if (a.every((w, j) => t[k + j] === w)) return k;
  return -1;
}
/**
 * The plans one script and timing give, for the check before the voice and for the build after it alike: the same call,
 * so the first can never accept a plan the second wouldn't make (builderPlans). The check before the voice shows the kit
 * the first BEFORE_PLANS of them at each read of the script's pace band (READS), one after another: the usual pace first,
 * then the fastest and the slowest read the voice step accepts. A refusal there costs one writer call; a failure after the
 * voice costs the paid voice, a fresh script and a fresh fact check (2026-12-15: 4 of 11 accepted scripts of a writer batch
 * had no legal plan at a fast read).
 */
export const PLANS_MOST = 12, BEFORE_PLANS = 4;
/**
 * The reads a script is checked at before the voice, in this order: the usual pace, then the two real extremes.
 */
export const READS = ["usual", "fast", "slow"] as const;
export type Read = typeof READS[number];
/**
 * The margin for one scene straying from the whole read's pace. On the 6 voiced builder-era Shorts of 2026-12-09 to
 * 2026-12-11 (whole reads 205 to 219 words a minute, 1.00 to 1.11 of the estimate) the advice scene ran 0.83 to 1.15 of
 * its estimate and the last line 0.87 to 1.22. These two scenes carry the rules with the narrowest windows (the advice
 * shot's length and bright time, the end of the video), so they alone get a margin, each at its own end:
 * - The last line, long: at the slow read it is checked at 1.22 of its estimate when the band's own slow read is less.
 *   Short: BEFORE_MARGIN (0.25 s) at the fast read; a last line of 2.3 s at 0.87 is 0.1 s shorter than at 0.915.
 * - The advice scene, both ends on top of the band (SCENE_STRAY): at the fast read at 0.83 of the band's fast pace, and
 *   at the slow read at 1.15 of its slow pace. That was impossible while the advice shot was the whole scene (4.55 to
 *   6.5 s, a ratio of 1.43, against 1.27 x 1.39 = 1.76); since 2026-12-16 the scene is two shots (adviceCut), and fits
 *   from about 6 to 12.5 s.
 * A wider whole read would ask every scene and the answer deadline for a pace the voice gate never lets through. No
 * narration has yet been at the gate's edge, so what a scene does there isn't measured: docs/FLAT-BUILDER.md says when
 * to look again.
 */
export const SCENE_SLOW = { last: 1.22 } as const;
/**
 * The paces one script can really be delivered at. The voice step refuses a take outside its speed gate (voiceGate, 185
 * to 235 words a minute), counted its way: the larger of the written and the spoken word count, over the time from the
 * first word's start to the last word's end. So the script's estimated words a minute at the usual pace (`wpm`) give the
 * fastest and the slowest read any accepted narration can have, as scales of the estimate: wpm / 235 and wpm / 185. A
 * script of 226 estimated words a minute is checked from 0.961 to 1.222, and one of 207 from 0.88 to 1.119. Nothing is
 * added for the whole read: the gate is the real limit. `usual` is the estimate itself, kept inside the band.
 * Before 2026-12-16 the band was a fixed 0.9 to 1.1 with a grace half way back. In a local run 2 of the first 5 graced
 * reads were then refused after the voice, which was the grace's own rule for ending it: one at 198 words a minute, a
 * pace inside the gate and inside this band, and one at 243, which the gate itself refuses.
 */
export function paceBand(d: { scenes: { id: string; text: string }[] }, fps = 60): { wpm: number; fast: number; usual: number; slow: number } {
  const t = estimateTiming(d.scenes, 1, fps), text = d.scenes.map(s => s.text).join(" "), [least, most] = voiceGate();
  const count = Math.max(split(text).length, spokenWords(text).length), span = Math.max(0.1, (t.scenes.at(-1)?.end ?? 0) - (t.scenes[0]?.words[0]?.start ?? 0));
  const wpm = 60 * count / span, fast = Math.floor(1000 * wpm / most) / 1000, slow = Math.ceil(1000 * wpm / least) / 1000;
  return { wpm, fast, usual: Math.min(slow, Math.max(fast, 1)), slow };
}
/** Each scene's pace at a read: the band's, but the advice scene at its own stray on top (SCENE_STRAY), and the last line at the slow read at SCENE_SLOW. */
export function readPaces(d: { scenes: { id: string; text: string; care?: string }[] }, read: Read, fps = 60, band = paceBand(d, fps)): number[] {
  const stray = read === "fast" ? SCENE_STRAY.advice[0] : read === "slow" ? SCENE_STRAY.advice[1] : 1;
  return d.scenes.map((s, i) => (s.care === "advice" ? +(band[read] * stray).toFixed(4) : read === "slow" && i === d.scenes.length - 1 ? Math.max(band.slow, SCENE_SLOW.last) : band[read]));
}
/** The estimated word times of a script at one read of its pace band. */
/**
 * The shortest pause before a warning or urgent scene in the saved real narrations (17 Shorts of 2026-12-09 to
 * 2026-12-15: 0.36 to 0.875 s, the estimate 0.47 s at the usual pace). The kit wants a warning's cause whole on screen
 * before its first caption, and a short pause leaves it less time (2026-12-16: a stand-in voice with that pause at 0.85 of
 * the estimate was refused "cause-first" after the voice, at a pace the gate accepts).
 */
export const WARNING_PAUSE_LEAST = 0.36;
/** A read's word times: each scene at its read pace, and at the fast read the pause before a warning or urgent scene at its shortest. */
export const readTiming = (d: { scenes: { id: string; text: string; care?: string }[] }, read: Read, fps = 60, band = paceBand(d, fps)): Timing =>
  read === "fast" ? shortWarningPauses(d, estimateTiming(d.scenes, readPaces(d, read, fps, band), fps)) : estimateTiming(d.scenes, readPaces(d, read, fps, band), fps);
/** The same word times with each pause before a warning or urgent scene cut to WARNING_PAUSE_LEAST, and everything after it earlier. */
export function shortWarningPauses(d: { scenes: { care?: string }[] }, t: Timing): Timing {
  const fps = t.fps;
  let shift = 0;
  const scenes = t.scenes.map((s, i) => {
    const gap = i > 0 ? s.words[0].start - t.scenes[i - 1].words.at(-1)!.end : 0;
    if (i > 0 && ["warning", "urgent"].includes(String(d.scenes[i].care)) && gap > WARNING_PAUSE_LEAST) shift += gap - WARNING_PAUSE_LEAST;
    const by = (x: number) => +(x - shift).toFixed(3);
    return { ...s, start: by(s.start), end: by(s.end), words: s.words.map(w => ({ ...w, start: by(w.start), end: by(w.end) })) };
  });
  return { ...t, duration: Math.ceil((t.duration - shift) * fps) / fps, scenes };
}
/** The check before the voice and the build after it try the last shot's other camera moves on this many plans at most. */
export const END_PLANS = 2;
/**
 * And this many other moves for one plan, those with the other framing (close or wide) first: they differ most from the
 * move the kit refused. So a read costs at most BEFORE_PLANS + END_PLANS * END_MOVES validations (10), and a try at most
 * 3 times that (the usual pace, the fastest read and the slowest): 30.
 */
export const END_MOVES = 3;
/** About how long one more spoken word lasts at a pace, for the numbers in messages to the writer. */
export const wordSeconds = (scale = 1) => (VOICE_PACE.word + VOICE_PACE.letter * 4.5) * scale;

/**
 * A timing file for a script the voice hasn't read yet: `scale` 1 is the usual pace, and above 1 is slower. `pace` is one
 * number for the whole read, or one for each scene (its words and the pause after it).
 */
export function estimateTiming(scenes: { id: string; text: string }[], pace: number | number[] = 1, fps = 60): Timing {
  const of = (i: number) => typeof pace === "number" ? pace : pace[i] ?? 1;
  let now: number = VOICE_PACE.lead * of(0), scale = of(0);
  const out = scenes.map((s, i) => {
    scale = of(i);
    const list = split(s.text), start = now;
    const ws = list.map((w, k) => {
      const said = (VOICE_PACE.word + VOICE_PACE.letter * w.replace(/[^A-Za-z0-9]/g, "").length) * scale, at = now;
      now += said + (/[,;]$/.test(w) ? VOICE_PACE.comma * scale : 0) + (k < list.length - 1 && /[.?!:]$/.test(w) ? VOICE_PACE.sentence * scale : 0);
      return { w, start: +at.toFixed(3), end: +(at + said).toFixed(3) };
    });
    const end = ws.at(-1)?.end ?? start;
    now = end + VOICE_PACE.scene * scale;
    return { id: s.id, start: +start.toFixed(3), end, words: ws };
  });
  const last = out.at(-1)?.end ?? 0;
  return { fps, duration: Math.ceil((last + VOICE_PACE.tail * scale) * fps) / fps, scenes: out };
}

// ---------- the script as sentences ----------

/** Each scene's sentences, as the checks split them (`sentences` in words.ts), with where each starts in its scene. */
export function sentenceSpans(d: { scenes: { id: string; text: string }[] }): { scene: string; si: number; at: number; words: number; text: string }[] {
  return d.scenes.flatMap((s, si) => { let at = 0; return sentences(s.text).map(text => { const n = split(text).length, o = { scene: s.id, si, at, words: n, text }; at += n; return o; }); });
}

/** The most words in one sentence of a scene whose care is none: at the voice's slowest pace two shots of the kit's longest length still hold it. */
export const LINE_WORDS = 22;
/** The longest a shot in a breathing scene should stay, in seconds: its camera only slides, which the kit's change check doesn't count. */
export const BREATHING_PACE = 3.2;
/** A sentence of this many words or more can be split into two shots, so it needs two pictures in different worlds. */
export const TWO_PICTURES = 8;
/** The fewest different worlds in a Short (the kit needs 4 when there are 8 shots or more; one more leaves room). */
export const WORLDS_LEAST = 5;
/** The fewest different worlds in a long video (the kit needs 8 once it lasts 2 minutes; one more leaves room). */
export const LONG_WORLDS_LEAST = 9;
export type Kind = "short" | "long";
/**
 * The subjects that can be a long video's reward. The kit wants the last line's subject to be the largest picture after
 * the hook (checks.mjs, "reward"), and in the wide frame a subject's size as the last shot depends on the subject alone.
 * Measured 2026-12-15 with the kit's own frame checks, every subject in turn as the last shot of the same 217 s plan: these
 * are 61% to 63% of the frame's short side, and every other shot is 59% or less once no shot with a subject pushes in
 * (PUSH_IN). The rest are 49% to 59% (the brain 57%, the liver and the heart 58%, the home 55%), so the kit refuses them.
 */
export const LONG_REWARD_SUBJECTS = ["kidneys", "cell", "water", "hot-drink", "meal", "clock", "dumbbell", "label", "clipboard", "notebook", "book", "bulb", "jug", "fat-store"];
/** A long video's last line: the most words it may have (its one shot, 2026-12-15 measured on the fixture with the kit). A Short's is LAST_LINE_WORDS. */
export const LONG_LAST_LINE_WORDS = 13;
/** A long video's sentence needs 2 pictures from this many words: a shorter one is under 4.4 s, too short for two shots of 2.2 s. */
export const LONG_TWO_PICTURES = 14;
export const twoPictures = (kind: Kind) => (kind === "short" ? TWO_PICTURES : LONG_TWO_PICTURES);
/** A part's shortest and longest time on screen for this kind of video (the kit: shortSeconds is only for 9:16). */
export const partSeconds = (raw: unknown, part: string, kind: Kind): number[] | undefined => { const p = cat(raw).parts[part]; return (kind === "short" ? p?.shortSeconds : undefined) ?? p?.seconds; };
/** Every re-hook scene: a Short's one, or a long video's list. */
export const rehookIds = (d: Draft): Set<string> => new Set([d.rehook_scene, ...(d.rehooks ?? [])].filter(Boolean));
/** Worlds that are always drawn full of cells (src/flat/kit/page/film.js). The kit never shows an organ among cells, a scene change included, so an organ's picture is never next to one of these. */
export const CELL_WORLDS = ["cell-surface", "fat"];
/**
 * The advice shot's own margin over the kit's shortest length (4.1 s), in seconds. The line must be fully bright for 3.5 s,
 * and its fades took 0.68 s on one real piece (a 4.13 s shot, bright for 3.45 s) and about 0.9 s on a writer's draft whose
 * scene before had other limits, so the builder asks for 4.55 s.
 */
export const ADVICE_MARGIN = 0.45;
/**
 * The advice scene in two shots (2026-12-16): the advice shot, then one calm `look` shot for the rest of the scene. The
 * advice shot used to be the whole scene, so the scene itself had to last 4.55 to 6.5 s, a ratio of 1.43, at every pace
 * the voice may take. The band alone is 1.27 wide, and on top of it one scene strays 0.83 to 1.15 from the whole read
 * (SCENE_STRAY), 1.76 in all: in a writer batch 2 of 6 accepted scripts were then refused after a stand-in voice. Now the
 * builder cuts the advice shot at a word start (adviceCut), so the scene may last from 6 s to 12.5 s.
 * ADVICE_REST is the calm shot's length: the look part's own shortest (1.2 s) with BEFORE_MARGIN, and its longest.
 */
export const ADVICE_REST: readonly [number, number] = [1.45, 6];
/** The advice scene's calm shot's length for this kind of video: ADVICE_REST in a Short, and in a long video the wide frame's own look part with BEFORE_MARGIN. */
export const adviceRest = (raw: unknown, kind: Kind = "short"): readonly [number, number] => {
  const look = kind === "short" ? undefined : partSeconds(raw, "look", kind);
  return look ? [Math.round((look[0] + BEFORE_MARGIN) * 100) / 100, look[1]] : ADVICE_REST;
};
/** How far the advice scene's own pace strays from the whole read's, at each end: measured 0.83 to 1.15 (SCENE_SLOW's note), put on top of the band. */
export const SCENE_STRAY = { advice: [0.83, 1.15] } as const;
/** How many paces between the fast read and the slow one the advice scene is checked at, the two ends included, plus one. */
export const ADVICE_SWEEP = 12;
/**
 * The calm words the writer is asked for after the advice line, about 7 to 9 s of scene at the usual pace. Writers aim for
 * the fewest, so that number must always fit: 22 real scripts took 15 to 23 words, and one with a slow change before the
 * advice scene needed 18, had the 16 it was asked for, and stopped (2026-12-26).
 */
export const ADVICE_CALM_WORDS = [18, 20] as const;
/** The advice scene's format, as every message to the writer states it. */
export const adviceSay = (rest: readonly [number, number] = ADVICE_REST) => `Give the advice scene the advice line plus about ${ADVICE_CALM_WORDS[0]} to ${ADVICE_CALM_WORDS[1]} calm words (one or two sentences), about 7 to 9 s of scene at the usual pace: the advice shot is cut at a word ${rest[0]} to ${rest[1]} s before the next scene, and the calm words show on their own picture after it`;
export const ADVICE_SAY = adviceSay();
/**
 * Where an advice scene's advice shot ends and its calm look shot starts: the first word, after the advice line's own
 * `lead` words, that starts at least advice[0] and at most advice[1] seconds into the scene and leaves rest[0] to rest[1]
 * seconds to `end` (the next scene's first word, or the video's end). -1 when no word does. The one rule for the check
 * before the voice and the build after it.
 */
export function adviceCut(words: readonly { start: number }[], end: number, lead: number, advice: readonly [number, number], rest: readonly [number, number], late = false): number {
  const s0 = words[0]?.start ?? 0;
  let found = -1;
  for (let k = Math.max(1, lead); k < words.length; k++) {
    const into = words[k].start - s0, left = end - words[k].start;
    if (into < advice[0] - 1e-6) continue;
    if (into > advice[1] + 1e-6 || left < rest[0] - 1e-6) break;
    if (left <= rest[1] + 1e-6) { found = k; if (!late) return k; }
  }
  return found;
}
/**
 * Each advice scene's cut (adviceCut). After a warning or urgent scene the cut is the last legal word, not the first: the
 * change from that scene takes more of the advice shot (2026-12-16, a stand-in voice: the advice line bright for 3.15 s of
 * 3.5 on the shortest legal advice shot after a warning), so the advice shot is made as long as its rules allow.
 * Then, as its scene index, the word it falls on and the picture its calm shot shows: the
 * first picture of the line the cut falls in that the catalogue allows for the scene and that isn't in one of the advice
 * shot's own places (consult or space), so the calm shot is always a new place. A scene whose words or pictures don't allow
 * a cut is left out, and keeps the one-shot advice scene of before (old drafts in flight build as they always did).
 */
export function adviceSplit(d: Draft, t: Timing, raw: unknown, advice: readonly [number, number], rest: readonly [number, number] = ADVICE_REST): Map<number, { at: number; picture: Picture }> {
  const out = new Map<number, { at: number; picture: Picture }>(), spans = sentenceSpans(d), lead = split(ADVICE).length, own = cat(raw).parts.advice?.props?.world?.values ?? [];
  for (const [si, s] of d.scenes.entries()) {
    if (s.care !== "advice" || si === d.scenes.length - 1 || sentences(s.text)[0] !== ADVICE) continue;
    const late = si > 0 && ["warning", "urgent"].includes(String(d.scenes[si - 1].care));
    const ws = t.scenes[si]?.words ?? [], at = adviceCut(ws, t.scenes[si + 1]?.words[0]?.start ?? t.duration, lead, advice, rest, late);
    if (at < 0) continue;
    const line = spans.findLastIndex(x => x.si === si && x.at <= at), picture = d.lines?.[line]?.pictures.find(p => !own.includes(p.world) && !pictureProblem(p, s.text, raw));
    if (picture) out.set(si, { at, picture });
  }
  return out;
}
const isOrgan = (raw: unknown, subject: string) => !!subject && subject !== "cell" && cat(raw).subjects[subject]?.group === "anatomy";
/** The longest phrases the kit's safety parts can show, in characters (the catalogue's `max` for each prop). */
const partMax = (raw: unknown, part: string, prop: string, fallback: number) => ((cat(raw).parts[part]?.props?.[prop] as { max?: number } | undefined)?.max ?? fallback);

/**
 * The writer's builder format, checked without any timing: the numbered sentences match the scenes word for word, each
 * has pictures the catalogue allows for its scene, and the pictures change from one sentence to the next. Every message
 * names its line or scene and the exact rule.
 */
export function lineProblems(d: Draft, raw: unknown, recent: Shots[] = [], kind: Kind = "short"): string[] {
  d = guardPoses(d, raw);
  const out: string[] = [], lines = d.lines ?? [], c = cat(raw);
  if (!lines.length) return ["lines: the builder format needs every spoken sentence as a numbered line"];
  if (lines.some((l, i) => l.n !== i + 1)) out.push("lines: number them 1, 2, 3 and so on, in spoken order");
  const order = lines.map(l => d.scenes.findIndex(s => s.id === l.scene));
  if (order.some(i => i < 0)) out.push("lines: every line's scene must be one of the scene ids");
  else if (order.some((i, k) => k > 0 && i < order[k - 1]) || d.scenes.some((_, i) => !order.includes(i))) out.push("lines: every scene needs at least one line, and the lines follow the scenes' order");
  if (out.length) return out;
  const spans = sentenceSpans(d);
  if (spans.length !== lines.length || spans.some((s, i) => s.text !== lines[i].text || s.scene !== lines[i].scene)) {
    const i = spans.findIndex((s, k) => s.text !== lines[k]?.text || s.scene !== lines[k]?.scene);
    return [`line ${lines[Math.min(i < 0 ? spans.length : i, lines.length - 1)].n}: each line is exactly one sentence: it starts with a capital letter or a digit and ends with a full stop, question mark or exclamation mark, with no colon or other sentence end inside it. The checks read ${spans.length} sentences in these ${lines.length} lines`];
  }
  // the advice scene's calm words have a picture of their own since 2026-12-16 (adviceSplit), so they keep the picture rules
  const care = (i: number) => d.scenes[order[i]].care, calm = (i: number) => care(i) === "none" || care(i) === "breathing" || (care(i) === "advice" && lines[i].text !== ADVICE);
  // the advice shot starts with its scene and shows the advice line, so that line is the scene's first, word for word
  for (const s of d.scenes) if (s.care === "advice" && lines.find(l => l.scene === s.id)?.text !== ADVICE) out.push(`advice-line ${s.id}: the advice scene's first line must be exactly "${ADVICE}", and its calm sentence comes after it`);
  for (const [i, l] of lines.entries()) {
    const n = split(l.text).length, scene = d.scenes[order[i]];
    if (care(i) === "none" && n > LINE_WORDS) out.push(`line ${l.n}: it has ${n} words, and one sentence may have at most ${LINE_WORDS}, so that two shots can always hold it. Split it into two sentences`);
    if (!calm(i)) continue;                                // a warning, urgent or advice scene has its own fixed picture
    if (l.pictures.length < 1 || l.pictures.length > 3) { out.push(`line ${l.n}: it needs 1 to 3 pictures`); continue; }
    if (new Set(l.pictures.map(p => p.world)).size !== l.pictures.length) out.push(`line ${l.n}: its pictures must be in different worlds`);
    if (n >= twoPictures(kind) && l.pictures.length < 2 && i < lines.length - 1) out.push(`line ${l.n}: a sentence of ${twoPictures(kind)} words or more is shown in two shots, so it needs 2 pictures in different worlds (it has ${n} words and 1 picture)`);
    for (const [k, p] of l.pictures.entries()) { const why = pictureProblem(p, scene.text, raw); if (why) out.push(`line ${l.n} picture ${k + 1}: ${why}`); }
    { const own = c.parts.advice?.props?.world?.values ?? []; if (care(i) === "advice" && l.pictures.some(p => own.includes(p.world))) out.push(`line ${l.n}: the advice scene's calm words get a picture of their own after the advice shot, so it can't be in ${own.join(" or ")}, the advice shot's own places. Choose another world`); }
    const before = lines.slice(0, i).findLast((_, k) => calm(k)), beforeAt = before ? lines.indexOf(before) : -1;
    // only a neighbour with no warning, urgent or advice shot between them: those shots break a run
    if (before && beforeAt === i - 1) {
      const world = l.pictures.find(p => before.pictures.some(q => q.world === p.world))?.world, subject = l.pictures.find(p => p.subject && before.pictures.some(q => q.subject === p.subject))?.subject;
      if (world) out.push(`line ${l.n}: it uses the world "${world}", and so does line ${before.n} just before it. Two sentences in a row never share a world, so every sentence brings a new place`);
      if (subject) out.push(`line ${l.n}: it uses the subject "${subject}", and so does line ${before.n} just before it. Two sentences in a row never share a subject`);
      // a long video: the kit refuses a composition that comes back with only one other place between (checks.mjs, "repeat")
      const back = kind === "long" && i > 1 && calm(i - 2) ? lines[i - 2] : undefined, again = back && l.pictures.find(p => back.pictures.some(q => q.world === p.world))?.world;
      if (again) out.push(`line ${l.n}: it uses the world "${again}", and so does line ${back!.n}, two sentences before it. In a long video a world comes back only after two other sentences`);
      const organ = [l, before].find(x => x.pictures.some(p => isOrgan(raw, p.subject))), cells = [l, before].find(x => x.pictures.some(p => CELL_WORLDS.includes(p.world)));
      if (organ && cells && organ !== cells) out.push(`line ${cells.n}: it uses a world full of cells (${CELL_WORLDS.join(" or ")}), next to line ${organ.n}, which shows an organ. An organ is never shown among cells, a scene change included, so give line ${cells.n} another world`);
    }
    if (l.pictures.some(p => isOrgan(raw, p.subject)) && l.pictures.some(p => CELL_WORLDS.includes(p.world))) out.push(`line ${l.n}: one of its pictures shows an organ and another is a world full of cells (${CELL_WORLDS.join(" or ")}). An organ is never shown among cells, so change one of them`);
  }
  const shown = lines.filter((_, i) => calm(i)), worlds = new Set(shown.flatMap(l => l.pictures.map(p => p.world)));
  { const least = kind === "short" ? WORLDS_LEAST : LONG_WORLDS_LEAST; if (worlds.size < least) out.push(`lines: the pictures use ${worlds.size} different worlds, and ${kind === "short" ? "a Short" : "a long video"} needs at least ${least}`); }
  // pictures act out the words (the kit's actionWords): a scene that says one needs a picture whose subject acts it out
  for (const [si, s] of d.scenes.entries()) {
    if (s.care !== "none") continue;
    for (const w of new Set(tokensOf(s.text).filter(x => (c.actionWords ?? []).includes(x)))) {
      const actors = Object.keys(c.subjects).filter(k => c.subjects[k].acts?.includes(w));
      // a person whose pose acts the word out (the kit's person part: walking) counts as well as a subject
      const poseActs = Object.entries(c.parts.person?.poses ?? {}).filter(([, x]) => x.acts?.includes(w)).map(([k]) => k);
      const mine = lines.filter((_, i) => order[i] === si);
      if (poseActs.length && mine.some(l => poseActs.includes(l.pictures[0]?.pose ?? ""))) continue;
      if (!actors.length) out.push(`${s.id}: it says "${w}", which only a moving part of the kit can act out, and the builder can't use that part yet. Say it another way (for "empties", say the food "leaves your stomach")`);
      else if (!mine.some(l => actors.includes(l.pictures[0]?.subject))) out.push(`${s.id}: it says the action word "${w}", so the first picture of one of its lines needs a subject that acts it out: ${actors.join(", ")}`);
    }
  }
  // the reward holds one large, clear subject for its whole line
  const last = lines.at(-1)!;
  if (order.at(-1) !== d.scenes.length - 1 || lines.filter((_, i) => order[i] === d.scenes.length - 1).length !== 1) out.push("lines: the last scene, the reward, is exactly one line");
  else if (!last.pictures[0]?.subject) out.push(`line ${last.n}: the reward's first picture needs a subject, so one large, clear thing holds the whole last line`);
  else if (kind === "long" && !LONG_REWARD_SUBJECTS.includes(last.pictures[0].subject)) out.push(`line ${last.n}: in a long video the reward's first picture needs a subject that fills the wide frame, so it is the largest picture after the hook: ${LONG_REWARD_SUBJECTS.filter(x => !pictureProblem({ world: last.pictures[0].world, subject: x }, d.scenes.at(-1)!.text, raw) || !pictureProblem({ world: "space", subject: x }, d.scenes.at(-1)!.text, raw)).join(", ") || LONG_REWARD_SUBJECTS.join(", ")} ("${last.pictures[0].subject}" is too small there)`);
  // the kit's safety parts show whole phrases, each with a longest length
  for (const s of d.scenes) {
    // the screen shows the warning's whole sentence (warningHeadline), so one too long for it goes back before the voice
    const said = s.care === "warning" && s.cause ? sentences(s.text).find(x => x.includes(s.cause))?.trim().replace(/[.!]+$/, "") : undefined;
    if (said && s.cause.length <= partMax(raw, "warning", "cause", 110) && said.length > partMax(raw, "warning", "cause", 110)) out.push(`${s.id}: the warning's sentence has ${said.length} characters, and the screen shows it whole, at most ${partMax(raw, "warning", "cause", 110)}. Say it shorter, or put what to do in a sentence of its own`);
    if (s.care === "warning" && s.cause.length > partMax(raw, "warning", "cause", 110)) out.push(`${s.id}: the warning's cause has ${s.cause.length} characters, and the screen can show at most ${partMax(raw, "warning", "cause", 110)}`);
    if (s.care === "urgent") {
      if (s.cause.length > partMax(raw, "urgent-help", "sign", 150)) out.push(`${s.id}: the urgent sign has ${s.cause.length} characters, and the screen can show at most ${partMax(raw, "urgent-help", "sign", 150)}`);
      const a = s.action ?? "";
      if (!a || actionWord(s.text, a) < 0 || split(a).length < 2 || a.length > partMax(raw, "urgent-help", "action", 110)) out.push(`${s.id}: an urgent scene needs "action": the exact words of what to do, copied from its text as whole words, at most ${partMax(raw, "urgent-help", "action", 110)} characters`);
      else if (s.cause.includes(a) || a.includes(s.cause)) out.push(`${s.id}: "action" and "cause" must be different parts of the sentence: the sign in "cause", and what to do in "action"`);
    } else if (s.action && s.care !== "warning") out.push(`${s.id}: only a warning or urgent scene has an "action"`);
    else if (s.action && (!s.text.includes(s.action) || s.action.length > partMax(raw, "warning", "action", 70) || s.cause.includes(s.action))) out.push(`${s.id}: a warning's "action" is copied exactly from its text, apart from its cause, at most ${partMax(raw, "warning", "action", 70)} characters, or left empty`);
  }
  // no background becomes a habit from video to video (the kit's habitProblems): the opening world
  const firsts = recent.slice(-2).map(r => r.shots?.[0]?.props?.world);
  if (firsts.length === 2 && firsts[0] === firsts[1] && lines[0].pictures[0]?.world === firsts[0]) out.push(`line 1: the last 2 videos also opened in "${firsts[0]}". Open in a different world`);
  // the audit block: the counts that code can't get wrong must be right, so the writer has really counted
  if (d.audit && (d.audit.sentences !== lines.length || d.audit.scenes !== d.scenes.length)) out.push(`audit: it says ${d.audit.sentences} sentences in ${d.audit.scenes} scenes, and there are ${lines.length} lines in ${d.scenes.length} scenes`);
  return [...new Set(out)];
}

// ---------- the builder ----------

/** Whether the kit offers this backdrop in this format: with no list of its own, in every one */
export const backdropIn = (b: { formats?: string[] }, format: string): boolean => !b.formats || b.formats.includes(format);
/** Places inside the gut: a crowd of blood cells drifting through the change into one reads as blood filling it */
export const HOLLOW_WORLDS: readonly string[] = ["inside-gut", "inside-stomach"];
/**
 * The backdrops that fit, best first. The one a video uses drifts behind every space, lab and calendar shot, whatever that
 * shot says. The fat cells came out larger than a person, a brain and a microscope, and both Shorts that used them were
 * stopped by the anatomy check, twice each (2026-12-23 S3, 2026-12-27 S32), so they come last. Blood cells come last too in
 * a video that goes inside the gut (2026-12-24 S1).
 */
export function backdropOrder(fits: string[], worlds: string[], topical: (k: string) => boolean): string[] {
  const late = (k: string) => (k === "fat-cells" ? 2 : k === "red-blood-cells" && worlds.some(w => HOLLOW_WORLDS.includes(w)) ? 1 : 0);
  return [...fits.filter(topical), ...fits.filter(k => !topical(k))].sort((a, b) => late(a) - late(b));
}
type Ending = "any" | "own" | "ride";
/** the hand-held move: the kit's film adds its sway for that shot only */
export const SWAY = "handheld-drift";
interface Word { si: number; at: number; start: number; end: number; w: string; line: number; lineStart: boolean; clause: boolean }
export interface Built { shots: Shots; notes: string[] }
export interface BuildResult { plans: Built[]; problems: string[] }

export const BEAT_MOVES: Record<string, string[]> = {
  hook: ["fast-push", "dolly-in", "whip-pan", "crane", "orbit"],
  fore: ["whip-pan", "dolly-in", "fast-push", "truck"],
  setup: ["truck", "handheld-drift", "dolly-out", "orbit", "rack-focus"],
  turn: ["whip-pan", "tilt-reveal", "crane", "fast-push", "dolly-out"],
  how: ["dolly-in", "orbit", "rack-focus", "truck", "handheld-drift"],
  use: ["pedestal", "dolly-out", "crane", "rack-focus", "truck"],
  end: ["dolly-out", "crane", "pedestal", "tilt-reveal"],
  calm: ["pedestal", "truck", "tilt-reveal", "dolly-out", "crane"],
};
/** Each framework beat's kind of camera move (the library above). The hook, a turn and the end get the strongest change. */
const BEAT_KIND: Record<string, keyof typeof BEAT_MOVES> = {
  myth: "setup", callout: "setup", problem: "setup", interrupt: "setup", "reversal-hook": "setup",
  bust: "turn", bridge: "turn", hook: "turn",
  science: "how", mechanism: "how",
  fix: "use", value: "use", reframe: "use", reward: "end",
};
export const FIRST_MOVES = ["fast-push", "dolly-in", "orbit", "truck", "whip-pan", "crane", "pedestal", "tilt-reveal", "dolly-out"];
export const STEADY_MOVES = ["truck", "pedestal", "tilt-reveal"];
/** The moves that end nearest the subject (measured 2026-12-15 on a 590 s plan: a book is 63% of the frame's short side under fast-push, 60% under dolly-in, and no subject is over 59% under any other move). */
export const PUSH_IN = ["fast-push", "dolly-in"];
/** The kit's list of small linking words a peak can't be on (SMALL in src/flat/kit/lib/music.mjs); the self-test keeps them equal. */
const SMALL = new Set("about above after again also although among another around because been before being below between both could does doing down during each even ever every from have having here into itself just like many might more most much must need only other over same several should some such than that their them then there these they this those though through under until upon very want were what when where which while will with within without would your yours".split(" "));
export const clearWord = (w: { w: string; start: number; end: number }) => cleanWord(w.w).replace(/[^a-z]/g, "").length >= 4 && !SMALL.has(cleanWord(w.w)) && w.end - w.start >= 0.2;
/** Where the music lets a Short's peak be, in seconds from each end (the catalogue's rule 13, a little inside it). */
export const PEAK_ROOM = { start: 2.35, end: 5.2, /** a long video: the music keeps three whole bars after the peak (peakPlace in the kit's music.mjs), and a bar is 2.22 s */ endLong: 9.0, beforeCare: 2.05, afterCare: 0.2, inShot: [0.42, 1.22] } as const;

/** The on-screen hook title needs this long from the first frame to the first cut (the catalogue's reading-time rule). */
const titleNeed = (hook: string) => (hook ? Math.max(2.15, 1.15 + 0.23 * split(hook).length) : 0);

/**
 * Build the shot plans for a Short, best first. Each plan differs only in where the music's peak is, or in leaving out the
 * quick foreshadow shots, so the caller can try the next one when the kit or the mixer refuses one. `problems` is filled
 * only when there's no plan at all, and names the rule and the scene.
 */
export function buildShots(d: Draft, t: Timing, raw: unknown, L: Limits, o: { kind?: Kind; recent?: Shots[]; most?: number; /** the check before the voice: estimated times, so shortest lengths get BEFORE_MARGIN */ before?: boolean } = {}): BuildResult {
  d = guardPoses(d, raw);
  const c = cat(raw), S = d.scenes, nS = S.length, problems: string[] = [];
  const kind = o.kind ?? "short", K = L[kind], re = rehookIds(d), isRe = (id?: string) => !!id && re.has(id), name = kind === "short" ? "a Short" : "a long video";
  // a picture in a place the palette check refuses is never used, even in a draft saved before that place was left out
  const lines = (d.lines ?? []).map(l => ({ ...l, pictures: l.pictures.filter(p => !OFF_PALETTE_PLACES.includes(p.world)) })), spans = sentenceSpans(d);
  if (lines.length !== spans.length) return { plans: [], problems: ["lines: the script isn't in the builder format (its lines don't match its sentences)"] };
  { const bare = lines.findIndex((l, i) => !l.pictures.length && !!d.lines?.[i].pictures.length); if (bare >= 0) return { plans: [], problems: [`palette line ${lines[bare].n}: every picture it offers is in a place ${name} can't use, because the finished video's colour check refuses its colours (${d.lines![bare].pictures.map(p => p.world).join(", ")}). Show it in another world`] }; }
  if (t.scenes.length !== nS || t.scenes.some((x, i) => x.words.length !== split(S[i].text).length)) return { plans: [], problems: ["timing: the voice's word times don't match the script"] };
  const W: Word[] = [];
  { let line = -1; for (const [si, s] of t.scenes.entries()) { const starts = new Set(spans.filter(x => x.si === si).map(x => x.at)); s.words.forEach((w, at) => { if (starts.has(at)) line++; W.push({ si, at, start: w.start, end: w.end, w: w.w, line, lineStart: starts.has(at), clause: at > 0 && /[,;:]$/.test(s.words[at - 1].w) }); }); } }
  const n = W.length, T = t.duration, first = (si: number) => W.findIndex(w => w.si === si), time = (p: number) => (p >= n ? T : p === 0 ? 0 : W[p].start);
  const key = (si: number) => JSON.stringify(S[si].limits ?? []), has = (si: number) => (S[si].limits ?? []).length > 0;
  const brings = (si: number) => si > 0 && has(si) && key(si) !== key(si - 1);
  const secs = (part: string) => partSeconds(raw, part, kind) ?? [1.2, 6];
  const calmLo = Math.max(secs("look")[0], secs("open")[0]), calmHi = Math.min(secs("look")[1], secs("open")[1]);
  const adviceLo = secs("advice")[0] + ADVICE_MARGIN;
  // the advice scene in two shots: where each one's advice shot is cut (adviceSplit), as a word of W
  // splitOn false: the one-shot advice plan, kept after the voice as a later alternative when it fits (see the plans below)
  let splitOn = true;
  const rest = adviceRest(raw, kind), cuts2 = adviceSplit(d, t, raw, [adviceLo, secs("advice")[1]], rest), cutAt = (si: number) => (splitOn && cuts2.has(si) ? W.findIndex(w => w.si === si) + cuts2.get(si)!.at : -1);
  const partOf = (si: number) => ({ advice: "advice", warning: "warning", urgent: "urgent-help" } as Record<string, string>)[S[si].care] ?? "look";
  const count = (si: number) => t.scenes[si].words.length, lastWordEnd = W[n - 1].end;
  const sceneSpan = (si: number) => time(si + 1 < nS ? first(si + 1) : n) - time(first(si));
  const hook = titleNeed(d.hook_text), spare = o.before ? BEFORE_MARGIN : 0;
  const fmt = (x: number) => x.toFixed(2);

  /**
   * may scene `si` stay on a shot that started in scene `sp`? (plan.mjs: the same limits and care, and 8 words or fewer.)
   * Only a scene with no limits: the kit's list of on-screen words wants a scene's limits shown from a shot of its own, and
   * refused a plan whose 8-word scene shared its limits and its shot with the scene before (2026-12-15, a writer batch).
   */
  const rides = (sp: number, si: number) => !has(si) && key(si) === key(sp) && (S[si].care === S[sp].care || (S[si].care === "none" && S[sp].care === "advice")) && (S[sp].care === "advice" || count(si) <= 8) && !["warning", "urgent", "advice"].includes(S[si].care);

  /** one shot from word p to word q (n is the end): its cost, or null when the kit would refuse it */
  const shot = (p: number, q: number, block: (k: number) => boolean, ending: Ending = "any"): number | null => {
    const sp = W[p].si, sq = q < n ? W[q].si : nS, care = S[sp].care;
    // the advice scene in two shots: the advice shot ends at its cut, and the calm look shot runs from there to the next scene
    const calmRest = care === "advice" && W[p].at !== 0, adviceEnd = care === "advice" && q < n && sq === sp, part = calmRest ? "look" : partOf(sp);
    if (calmRest && (p !== cutAt(sp) || q !== (sp + 1 < nS ? first(sp + 1) : n))) return null;
    if (part === "advice" && cutAt(sp) >= 0 && q !== cutAt(sp)) return null;   // a scene the builder can cut is always cut: one shape, a new place for the calm words
    if (adviceEnd && !calmRest && q !== cutAt(sp)) return null;
    if (q < n && W[q].at !== 0 && sq !== sp) return null;   // the first shot in a scene starts at its first word
    if (q < n && block(q)) return null;
    // no cut inside a sentence whose one picture has no subject: both halves would show the same place (see "same-place")
    if (q < n && !W[q].lineStart && part === "look" && lines[W[q].line].pictures.length === 1 && !lines[W[q].line].pictures[0].subject) return null;
    const lastIn = q < n && sq === sp ? sp : sq - 1;
    if (part !== "look" && (W[p].at !== 0 || lastIn < sp || (q < n && sq === sp && !adviceEnd))) return null;   // a safety part is its scene's one shot
    if ((part === "warning" || part === "urgent-help") && lastIn !== sp) return null;
    for (let si = sp + 1; si <= lastIn; si++) if (!rides(sp, si) || isRe(S[si].id)) return null;   // the re-hook starts its own shot
    if (q >= n && sp !== nS - 1 && (part !== "advice" || ending === "own")) return null;   // the last line has its own shot, or stays on the advice
    if (ending === "ride" && part === "advice" && q < n) return null;
    if (sp === nS - 1 && (W[p].at !== 0 || q < n)) return null;      // the reward is one shot for its whole line
    const len = time(q) - time(p), [lo, hi] = calmRest ? rest : part === "look" ? [calmLo, calmHi] : part === "advice" ? [adviceLo, secs(part)[1]] : secs(part);
    if (len < lo - 1e-6 || len > hi + 1e-6) return null;
    if (calmRest) return 0;
    const fresh = p > 0 && W[p].at === 0 && brings(sp);
    if (fresh && len < (q < n && has(sq) && key(sq) !== key(sp) ? NEW_LIMITS_SECONDS.beforeMore : NEW_LIMITS_SECONDS.alone) - 1e-6) return null;
    let cost = 0;
    if ((care === "none" || care === "breathing") && sp !== nS - 1) {
      // the pace: something changes at least every K.change seconds; new limits coming in, and the hook title, are a change
      const end = q >= n ? Math.min(T, lastWordEnd) : sq !== sp ? Math.min(time(q), W[q - 1].end + PACE_PAUSE) : time(q);
      // a breathing scene has only `look` shots with a steady camera, and the kit allows 3 of those in a row, so its shots run longer
      const most = Math.max(fresh ? NEW_LIMITS_SECONDS.beforeMore + K.change : K.change, p === 0 ? hook : 0, care === "breathing" ? BREATHING_PACE : 0) + PACE_SLACK;
      if (end - time(p) > most + 1e-6) cost += 60 + 100 * (end - time(p) - most);
      if (p === 0 && hook && len < hook) cost += 200 + 100 * (hook - len);
      if (len < 1.5) cost += 3 * (1.5 - len);
    }
    for (let k = p + 1; k < Math.min(q, n); k++) if (W[k].lineStart && (part === "look" || W[k].si !== sp)) cost += part === "advice" ? 25 : kind === "long" ? 400 : 40;   // each sentence starts a new shot (in a long video the worlds' order depends on it: a sentence that rides the shot before never shows its world, and the worlds around it then come back too soon)
    if (!W[p].lineStart) cost += W[p].clause ? 4 : 9;      // a split lands on a new clause when it can
    return cost;
  };

  /** the cheapest legal cuts from word `from` to the end, or the last word a legal plan could reach */
  const path = (from: number, block: (k: number) => boolean, ending: Ending): { cuts: number[]; cost: number } | { reach: number } => {
    const best = new Array<number>(n + 1).fill(Infinity), back = new Array<number>(n + 1).fill(-1);
    best[from] = 0;
    for (let p = from; p < n; p++) {
      if (best[p] === Infinity) continue;
      for (let q = p + 1; q <= n; q++) {
        if (time(q) - time(p) > 20.5) break;
        const cost = shot(p, q, block, ending);
        if (cost !== null && best[p] + cost < best[q]) { best[q] = best[p] + cost; back[q] = p; }
      }
    }
    if (best[n] === Infinity) return { reach: best.findLastIndex(x => x < Infinity) };
    const cuts: number[] = [];
    for (let q = back[n]; q >= from; q = back[q]) { cuts.unshift(q); if (q === from) break; }
    return { cuts, cost: best[n] };
  };

  // ---- the rules a script can break before any cut is chosen, each with its numbers ----
  for (let si = 0; si < nS; si++) {
    const part = partOf(si), span = sceneSpan(si), [lo, hi] = part === "advice" ? [adviceLo, secs(part)[1]] : secs(part);
    if ((part === "warning" || part === "urgent-help") && (span < lo + spare - 1e-6 || span > hi + 1e-6)) problems.push(`${part}-time ${S[si].id}: a ${S[si].care} scene is one shot for the whole scene, and that shot lasts ${lo} to ${hi} s. This scene lasts ${fmt(span)} s (${count(si)} words). ${span < lo ? "Make it longer: say the whole cause, and what can happen" : "Make it shorter"}${spare ? ` (before the voice it needs ${spare} s to spare)` : ""}`);
    if (part === "advice") {
      const ends = [...Array(nS - si).keys()].map(k => si + 1 + k).filter(k => { for (let x = si + 1; x < k; x++) if (!rides(si, x)) return false; return true; });
      const lens = ends.map(k => ({ k, len: time(k < nS ? first(k) : n) - time(first(si)) }));
      if (!cuts2.has(si) && !lens.some(x => x.len >= lo - 1e-6 && x.len <= hi + 1e-6)) {
        const alone = lens[0]?.len ?? span, whole = lens.find(x => x.k === nS)?.len;
        problems.push(`advice-time ${S[si].id}: the advice shot must last ${lo} to ${hi} s. Here it lasts ${fmt(alone)} s to the next scene${whole !== undefined ? `, or ${fmt(whole)} s when the rest of the video stays on it` : ` (the scenes after it have limits or a care value of their own, so they can't stay on it)`}. ${ADVICE_SAY}`);
      }
    }
    if (part === "look" && brings(si)) {
      let k = si + 1; while (k < nS && rides(si, k)) k++;
      const room = time(k < nS ? first(k) : n) - time(first(si)), need = k < nS && has(k) && key(k) !== key(si) ? NEW_LIMITS_SECONDS.beforeMore : NEW_LIMITS_SECONDS.alone;
      if (room < need + spare - 1e-6) problems.push(`new-limits-time ${S[si].id}: a scene that brings new limits needs a first shot of at least ${need} s${need > NEW_LIMITS_SECONDS.alone ? " (the next scene changes the limits again)" : ""}, and this scene lasts ${fmt(room)} s (${count(si)} words)${spare ? `, with ${spare} s to spare before the voice` : ""}. Make it at least ${Math.ceil((need + spare) * 3.6)} words${kind === "short" && count(si) < OWN_SHOT_WORDS ? "" : ", or give it the same limits as the scene before"}`);
    }
    // a middle scene that can't stay on the shot before needs a shot of its own. The time guessed before the voice isn't enough
    // here: a 4-word scene was guessed at 1.53 s and spoken in 1.13 s, after the voice was paid for (2026-12-27). Only before
    // the voice: after it, the cuts themselves decide, so this never refuses a paid piece that has a plan
    if (o.before && kind === "short" && part === "look" && si > 0 && si < nS - 1 && !brings(si) && (isRe(S[si].id) || cuts2.has(si - 1) || !rides(si - 1, si))) {
      let k = si + 1; while (k < nS - 1 && rides(si, k) && !isRe(S[k].id)) k++;   // the scenes after it that may share its shot
      const own = time(first(k)) - time(first(si));
      if (own < calmLo + spare - 1e-6 || (k === si + 1 && count(si) < OWN_SHOT_WORDS)) problems.push(`shot-time ${S[si].id}: this scene needs a shot of its own of at least ${calmLo} s. Its ${count(si)} words are guessed at ${fmt(own)} s, and the voice may say them faster. Make it at least ${Math.max(OWN_SHOT_WORDS, count(si) + 1)} words, or join it to the scene beside it${has(si) ? " (a scene with limits can't share the shot before it)" : ""}`);
    }
    const onAdvice = si === nS - 1 && si > 0 && partOf(si - 1) === "advice" && rides(si - 1, si) && T - time(first(si - 1)) >= adviceLo - 1e-6 && T - time(first(si - 1)) <= secs("advice")[1] + 1e-6;
    if (part === "look" && si === nS - 1 && (span < calmLo + spare - 1e-6 || span > calmHi + 1e-6) && !onAdvice) problems.push(`reward-time ${S[si].id}: the last line is one shot of ${calmLo} to ${calmHi} s, and it lasts ${fmt(span)} s (${count(si)} words). ${span > calmHi ? (kind === "short" ? `Shorten it to at most ${LAST_LINE_WORDS} short words` : `Shorten it to at most ${LONG_LAST_LINE_WORDS} words`) : `Make it at least ${kind === "short" ? 5 : 10} words`}`);
  }
  // the kit's own bounds for the re-hook (plan.mjs): its scene starts between 25% and 80% of the way through
  if (kind === "short") { const r = S.findIndex(s => s.id === d.rehook_scene), at = r > 0 ? time(first(r)) / T : -1; if (d.rehook_scene && (r <= 0 || at < 0.25 || at > 0.8)) problems.push(`rehook-time ${d.rehook_scene}: the re-hook scene must start between 25% and 80% of the way through the video${r > 0 ? `, and it starts at ${Math.round(100 * at)}%` : ""}. Choose a scene nearer the middle`); }
  if (T < K.seconds[0] - 1e-6 || T > K.seconds[1] + 1e-6) problems.push(`length: the video lasts ${fmt(T)} s, and ${name} lasts ${K.seconds[0]} to ${K.seconds[1]} s`);
  if (problems.length) return { plans: [], problems };

  // ---- the music's peak: every clear word it may be on, best first ----
  const endRoom = kind === "short" ? PEAK_ROOM.end : PEAK_ROOM.endLong, worldsWant = kind === "short" ? 4 : Math.min(8, Math.floor(T / 15));
  const zones: [number, number][] = [];
  { let open = false; for (const [si, s] of S.entries()) { if (s.care === "none") open = false; else if (open) zones.at(-1)![1] = t.scenes[si].end; else { zones.push([t.scenes[si].start, t.scenes[si].end]); open = true; } } }
  const beatOf = (si: number) => d.beats.find(b => b.scene === S[si].id)?.beat ?? "";
  const clear = W.map((w, k) => ({ w, k })).filter(({ w }) => S[w.si].care === "none" && w.si !== 0 && clearWord(w) && w.start >= Math.max(PEAK_ROOM.start, PEAK.earliest) && w.start <= T - endRoom
    && !zones.some(([a, b]) => w.start > a - PEAK_ROOM.beforeCare && w.start < b + PEAK_ROOM.afterCare))
    .sort((a, b) => b.w.si - a.w.si || (b.w.end - b.w.start) - (a.w.end - a.w.start));
  // the high point belongs late in the video, so the latest scene's two longest clear words come first, then the scene
  // before it, and so on: the music may refuse one place and take another a few seconds away
  const nth = (k: number) => clear.filter((x, i) => clear.slice(0, i).filter(y => y.w.si === x.w.si).length === k);
  const peaks = [...[...nth(0), ...nth(1)].sort((a, b) => b.w.si - a.w.si), ...nth(2)];
  if (!peaks.length) return { plans: [], problems: [`peak: no clearly spoken word of 4 letters or more is at least ${PEAK_ROOM.start} s from the start, ${endRoom} s from the end and ${PEAK_ROOM.beforeCare} s before any warning, advice or urgent scene. The video lasts ${fmt(T)} s: give it more words before the first of those scenes`] };

  // ---- the hook set: the money shot, then up to two quick foreshadow shots of what's coming, inside scene 1 ----
  const s1End = nS > 1 ? first(1) : n;
  const foreTargets = (): { line: number; picture: Picture }[] => {
    const have = sceneTokens(S[0].text), seen = new Set<string>([lines[0].pictures[0]?.world ?? ""]), out: { line: number; picture: Picture }[] = [];
    for (const [i, l] of lines.entries()) {
      const si = spans[i].si, p = l.pictures[0];
      if (si < 2 || si === nS - 1 || S[si].care !== "none" || key(si) !== key(0) || isRe(S[si].id) || !p || seen.has(p.world)) continue;
      if (!says(have, c.worldGuide[p.world]?.needs) || (p.subject && (!says(have, c.subjects[p.subject]?.needs) || c.subjects[p.subject]?.avoid?.some(x => have.has(x))))) continue;
      seen.add(p.world); out.push({ line: i, picture: p });
    }
    return out;
  };
  const targets = S[0].care === "none" ? foreTargets() : [];
  /** scene 1 as the money shot and 1 or 2 foreshadow shots: the cuts, or null when its words don't fall that way */
  const hookCuts = (): number[] | null => {
    const lo = Math.max(1, hook), inside = [...Array(s1End).keys()].filter(k => k > 0), end = time(s1End);
    let pick: number[] | null = null, bestCost = Infinity;
    const ok = (a: number, b: number) => b - a >= FORESHADOW_SECONDS[0] - 1e-6 && b - a <= FORESHADOW_SECONDS[1] + 1e-6;
    for (const a of inside) {
      if (time(a) < lo - 1e-6 || time(a) > Math.max(K.change, hook) + PACE_SLACK + 1e-6) continue;
      const price = (k: number) => (W[k].lineStart ? 0 : W[k].clause ? 1 : 3);
      if (ok(time(a), end) && price(a) + 2 < bestCost) { pick = [0, a]; bestCost = price(a) + 2; }
      if (targets.length > 1) for (const b of inside) if (b > a && ok(time(a), time(b)) && ok(time(b), end) && price(a) + price(b) < bestCost) { pick = [0, a, b]; bestCost = price(a) + price(b); }
    }
    return pick;
  };
  const withFore = targets.length && nS > 1 && !brings(1) ? hookCuts() : null;

  // ---- the action words each scene says, and what acts each one out (plan.mjs refuses a plan where no shot does) ----
  const sayActs = S.map(s => [...new Set(tokensOf(s.text).filter(w => (c.actionWords ?? []).includes(w)))]);
  const subjectActs = (subject: string, w: string) => !!c.subjects[subject]?.acts?.includes(w);
  const poseActs = (pose: string, w: string) => !!c.parts.person?.poses?.[pose]?.acts?.includes(w);

  // ---- one plan for a set of cuts ----
  const assemble = (cuts: number[], fore: number, peak: { si: number; at: number }): Built | string => {
    const m = cuts.length, notes: string[] = [];
    const lineShot = new Map<number, number>();           // how many shots each line has had so far
    // a safety part's own place: the calm room or the open dock, whichever the video uses less, and never the place of the shot before
    const lookTime = new Map<string, number>();
    { const seen = new Map<number, number>(); for (const [i, p] of cuts.entries()) { const w = W[p]; if (partOf(w.si) !== "look" || (i > 0 && i <= fore)) continue; const l = lines[w.line], k = seen.get(w.line) ?? 0; seen.set(w.line, k + 1); const x = l.pictures[k % l.pictures.length].world; lookTime.set(x, (lookTime.get(x) ?? 0) + time(cuts[i + 1] ?? n) - time(p)); } }
    const calmPlace = (i: number, before: string) => { const len = time(cuts[i + 1] ?? n) - time(cuts[i]), free = ["consult", "space"].filter(x => x !== before), far = long ? free.filter(x => x !== runs.at(-2)) : free, pick = (far.length ? far : free).sort((a, b) => (lookTime.get(a) ?? 0) - (lookTime.get(b) ?? 0))[0]; lookTime.set(pick, (lookTime.get(pick) ?? 0) + len); return pick; };
    const shots: Shot[] = [], meta: { si: number; care: string; fore: boolean; world: string; subject: string; line: number; pose: string }[] = [];
    // A long video has some 200 shots, and the kit refuses a composition that comes back with only one other place between
    // (checks.mjs, "repeat"). So there a world comes back only after two other worlds: `runs` is the worlds so far, one
    // entry for each unbroken stay, and a sentence's next shot takes the first of its pictures that keeps the rule, or stays
    // where it is.
    const long = kind === "long", runs: string[] = [];
    for (const [i, p] of cuts.entries()) {
      const w = W[p], care = S[w.si].care, isFore = i > 0 && i <= fore, id = i < 26 ? String.fromCharCode(97 + i) : `${String.fromCharCode(97 + Math.floor(i / 26) - 1)}${String.fromCharCode(97 + (i % 26))}`;
      const calmRest = care === "advice" && w.at !== 0;   // the advice scene's calm look shot, after its cut (adviceSplit)
      let part = calmRest ? "look" : partOf(w.si), props: Record<string, unknown> = {}, world = "", subject = "", pose = "";
      if (isFore) { const x = targets[i - 1].picture; world = x.world; subject = x.subject; props = { world, ...(subject ? { subject } : {}), foreshadow: true }; }
      else if (part === "look") {
        const l = lines[w.line], k = lineShot.get(w.line) ?? 0, turn = l.pictures.map((_, j) => l.pictures[(k + j) % l.pictures.length]);
        const x = calmRest ? cuts2.get(w.si)!.picture : long ? turn.find(y => y.world !== runs.at(-1) && y.world !== runs.at(-2)) ?? turn.find(y => y.world === runs.at(-1)) ?? turn[0] : turn[0];
        lineShot.set(w.line, k + 1);
        world = x.world; subject = x.subject; pose = calmRest ? "" : x.pose ?? ""; props = { world, ...(subject ? { subject } : {}) };
      } else if (part === "advice") {
        world = calmPlace(i, meta.at(-1)?.world ?? ""); subject = "talk";
        // the fixed advice line itself, by identity, never "the scene's first sentence" (2026-12-15 review: a calm sentence written first went on screen in its place)
        props = { world, subject, text: sentences(S[w.si].text).find(x => x === ADVICE) ?? ADVICE };
      } else if (part === "warning") {
        world = calmPlace(i, meta.at(-1)?.world ?? "");
        const text = S[w.si].text, cause = S[w.si].cause, line = sentences(text).find(x => x.includes(cause)) ?? text;
        const act = S[w.si].action ?? "", shown = warningHeadline(line, cause, act, partMax(raw, "warning", "cause", 110));
        props = { world, cause: shown.cause, ...(shown.action ? { action: shown.action } : {}) };
      } else { world = "help"; props = { world, sign: S[w.si].cause, action: S[w.si].action ?? "" }; }
      shots.push({ id, scene: S[w.si].id, at: w.at, part, props });
      meta.push({ si: w.si, care, fore: isFore, world, subject, line: w.line, pose });
      if (runs.at(-1) !== world) runs.push(world);
    }
    // two short sentences can share one shot, and the picture that acts a word out may be the one left out (2026-12-28 S13:
    // "walk" with its shoe dropped, so the kit refused the script three times). Then the calm shot on screen while the word is said takes it
    for (const [si, acts] of sayActs.entries()) for (const w of acts) {
      const own = [...meta.keys()].filter(i => meta[i].si === si);
      if (own.some(i => subjectActs(meta[i].subject, w) || poseActs(meta[i].pose, w))) continue;
      const x = lines.filter((_, i) => spans[i].si === si).flatMap(l => l.pictures).find(p => subjectActs(p.subject, w));
      const at = W.findIndex(q => q.si === si && tokensOf(q.w).includes(w));
      const i = x && own.find(i => cuts[i] <= at && at < (cuts[i + 1] ?? n) && i > fore && shots[i].part === "look" && meta[i].care === "none" && meta[i - 1]?.world !== x.world && meta[i + 1]?.world !== x.world
        && !targets.slice(0, fore).some(y => y.line === meta[i].line && y.picture.world === meta[i].world));
      if (x && i !== undefined) { shots[i].props = { world: x.world, subject: x.subject }; Object.assign(meta[i], { world: x.world, subject: x.subject, pose: "" }); }
    }
    if (long) {
      const stays: { world: string; i: number }[] = [];
      meta.forEach((x, i) => { if (stays.at(-1)?.world !== x.world) stays.push({ world: x.world, i }); });
      for (let j = 2; j < stays.length; j++) if (stays[j].world === stays[j - 2].world) { const a = meta[stays[j].i], b = meta[stays[j - 1].i]; return `repeat ${S[a.si].id}: "${a.world}" comes back with only one other place between (at line ${lines[a.line]?.n ?? "?"}, after line ${lines[b.line]?.n ?? "?"}). In a long video a world comes back only after two other worlds${["consult", "space", "help"].includes(a.world) ? ", and a warning, urgent or advice scene is shown in consult, space or help" : ""}. Give line ${lines[(a.care === "none" ? a : b).line]?.n ?? "?"} a world that the two sentences around it don't use`; }
      const often = new Map<string, number>(); for (const x of stays) often.set(x.world, (often.get(x.world) ?? 0) + 1);
      const top = [...often].sort((a, b) => b[1] - a[1])[0], fifth = Math.max(2, Math.ceil(stays.length / 5));
      if (top && top[1] > fifth) return `worlds: "${top[0]}" is shown ${top[1]} times in ${stays.length} changes of place, and no world may take more than a fifth of them (${fifth}). Use it in fewer sentences`;
    }
    // a foreshadow's picture comes back later as a `look` shot
    const mustLook = new Set<number>();
    for (let i = 1; i <= fore; i++) {
      const k = meta.findIndex((x, j) => j > fore && !x.fore && x.line === targets[i - 1].line && shots[j].part === "look" && x.world === targets[i - 1].picture.world);
      if (k < 0) return "foreshadow: the picture it shows doesn't come back";
      mustLook.add(k);
    }
    // `open` for the first shot and for the start of a new beat; never 4 `look` or 3 `open` in a row; the re-hook changes part
    const calm = (i: number) => shots[i].part === "look" || shots[i].part === "open";
    for (let i = 0; i < m; i++) {
      if (!calm(i) || meta[i].fore || meta[i].care !== "none") continue;
      const startsBeat = W[cuts[i]].at === 0 && meta[i].si > 0 && beatOf(meta[i].si) !== beatOf(meta[i].si - 1) && meta[i].si !== nS - 1;
      if ((i === 0 || startsBeat) && !mustLook.has(i)) shots[i].part = "open";
    }
    const run = (i: number, part: string) => { let k = 0; for (let j = i - 1; j >= 0 && shots[j].part === part; j--) k++; return k; };
    const free = (i: number) => calm(i) && !meta[i].fore && meta[i].care === "none" && i > 0;
    for (let i = 1; i < m; i++) {
      if (!calm(i)) continue;
      const rehook = isRe(S[meta[i].si].id) && W[cuts[i]].at === 0;
      if (rehook && shots[i].part === shots[i - 1].part) {
        if (free(i) && !mustLook.has(i)) shots[i].part = shots[i].part === "look" ? "open" : "look";
        else if (free(i - 1) && !mustLook.has(i - 1)) shots[i - 1].part = shots[i - 1].part === "look" ? "open" : "look";
        else return "rehook: its shot can't change to a different part from the shot before";
      }
      if (shots[i].part === "look" && run(i, "look") >= 3) {
        const k = [i, i - 1, i - 2].find(j => free(j) && !mustLook.has(j) && !(isRe(S[meta[j].si].id) && W[cuts[j]].at === 0) && !(isRe(S[meta[j + 1]?.si]?.id) && W[cuts[j + 1]]?.at === 0));
        if (k === undefined) return "parts: four `look` shots in a row, and none of them can change";
        shots[k].part = "open";
      }
      if (shots[i].part === "open" && run(i, "open") >= 2) { if (meta[i].care !== "none") return "parts: three `open` shots in a row"; shots[i].part = "look"; }
    }
    // a picture with a pose becomes the kit's `person` shot (2026-12-21, the owner: people "so viewers can relate to them"): never the
    // first shot, a foreshadow, a care shot or a foreshadow's return, and never two in a row. Otherwise it stays a plain look at its world
    for (let i = 1; i < m; i++) if (meta[i].pose && free(i) && !mustLook.has(i) && shots[i - 1].part !== "person") { shots[i].part = "person"; shots[i].props = { world: meta[i].world, pose: meta[i].pose }; }
    // the kit's own rule, here so that another plan is tried in place of one it would refuse
    for (const [si, acts] of sayActs.entries()) for (const w of acts) {
      const own = [...meta.keys()].filter(i => meta[i].si === si), by = own.length ? own : [...meta.keys()].filter(i => meta[i].si < si).slice(-1);
      if (!by.some(i => (shots[i].part === "person" ? poseActs(meta[i].pose, w) : subjectActs(meta[i].subject, w)) || c.parts[shots[i].part]?.acts?.includes(w))) return `acts ${S[si].id}: it says "${w}", and no shot acts it out`;
    }
    for (let i = 1; i < m; i++) {
      const rehook = isRe(S[meta[i].si].id) && W[cuts[i]].at === 0;
      if (rehook && shots[i].part === shots[i - 1].part) return "rehook: its shot can't change to a different part from the shot before";
      if (calm(i) && run(i, shots[i].part) >= (shots[i].part === "look" ? 3 : 2)) return `parts: too many ${shots[i].part} shots in a row`;
      if (rehook && meta[i].world === meta[i - 1].world) return `rehook ${S[meta[i].si].id}: the re-hook's first picture is in "${meta[i].world}", the same world as the shot before it. Give the re-hook a world the sentence before doesn't use`;
      // Two shots in a row in one world, neither with a subject, share one place in the kit's film, and there the camera
      // cuts to the new move's first framing in one frame. The render's pixel check refuses that jump (2026-12-15: a real
      // long draft, at 17.30 s, 189 patches). The validator's frame checks can't see it, so it is refused here, in a Short
      // too: the kit's film is the same for both.
      if (!meta[i].subject && !meta[i - 1].subject && meta[i].world === meta[i - 1].world && !meta[i].fore && !meta[i - 1].fore && partOf(meta[i].si) === "look" && partOf(meta[i - 1].si) === "look")
        return `same-place ${S[meta[i].si].id}: two shots in a row show "${meta[i].world}" with no subject (line ${lines[meta[i].line]?.n ?? "?"}), and the picture jumps where they meet. Give line ${lines[meta[i].line]?.n ?? "?"} a subject, or a second picture in another world`;
      if (i > 2 && [1, 2, 3].every(q => meta[i - q].world === meta[i].world)) return `worlds ${S[meta[i].si].id}: four shots in a row are in "${meta[i].world}". Give the sentences around line ${lines[meta[i].line]?.n ?? "?"} different worlds`;
      if (i > 2 && meta[i].subject && [1, 2, 3].every(q => meta[i - q].subject === meta[i].subject)) return `subjects ${S[meta[i].si].id}: one subject, "${meta[i].subject}", four shots in a row`;
      if ((isOrgan(raw, meta[i].subject) && CELL_WORLDS.includes(meta[i - 1].world)) || (isOrgan(raw, meta[i - 1].subject) && CELL_WORLDS.includes(meta[i].world))) return `organ-cells ${S[meta[i].si].id}: a shot that shows an organ is next to one in a world full of cells (${CELL_WORLDS.join(" or ")}). Give line ${lines[meta[CELL_WORLDS.includes(meta[i].world) ? i : i - 1].line]?.n ?? "?"} another world`;
    }
    const share = new Map<string, number>();
    meta.forEach((x, i) => share.set(x.world, (share.get(x.world) ?? 0) + time(cuts[i + 1] ?? n) - time(cuts[i])));
    const most = [...share].sort((a, b) => b[1] - a[1])[0];
    if (m >= 8 && share.size < worldsWant) return `worlds: the shots use ${share.size} different worlds, and ${name} of this length needs at least ${worldsWant}`;
    if (m >= 8 && most[1] > 0.34 * T) return `worlds: "${most[0]}" fills ${Math.round(100 * most[1] / T)}% of the video, and no world may fill more than 34%. Use it in fewer sentences`;

    // camera moves: from the beat's own list, never the same twice in a row, no move on more than 30% of the shots,
    // never 4 close or 4 wide in a row, and the re-hook changes the framing
    const quota = Math.max(2, Math.ceil(0.3 * m)), framing = (x: string) => c.cameraGuide[x]?.framing ?? "close";
    const allowed = shots.map((s, i) => {
      // never a move the edit rules refuse: the list falls back to every move of the part, so a slow one is taken out here
      let v = (c.parts[s.part]?.props?.camera?.values ?? []).filter(x => x !== "static-locked" && !SLOW_MOVE.test(x));
      if (meta[i].care === "breathing" || meta[i].subject === "lungs") v = v.filter(x => STEADY_MOVES.includes(x));
      if (i === 0) v = v.filter(x => FIRST_MOVES.includes(x));
      // In the wide frame at 60 fps the kit's rack focus slides a soft near shape across the place, and where its edge
      // crosses a bright page the render's pixel check sees a one-frame jump (2026-12-15: a real long draft, 15.28 s,
      // in "calendar-pages"). The kit's own fix for it is on a branch that isn't merged, so a long video doesn't use
      // the move until it is.
      if (long) { const rest = v.filter(x => x !== "rack-focus"); if (rest.length) v = rest; }
      // A long video's reward must be the largest picture after the hook, among some 60 shots that show a subject
      // (checks.mjs, "reward"). A move toward the subject makes it larger than any reward can be, so no other shot with a
      // subject takes one. The reward's own size doesn't depend on its move.
      if (long && i > 0 && i < m - 1 && meta[i].subject && (s.part === "look" || s.part === "open")) { const rest = v.filter(x => !PUSH_IN.includes(x)); if (rest.length) v = rest; }
      // The kit's film adds the hand-held sway the moment a shot with that move starts, and drops it the moment the next
      // shot starts. Between two places the change hides it. Inside one place the picture jumps in one frame, and the
      // render's pixel check refuses the video (2026-12-15: a long draft at 2.37 s, and a Short whose two shots of one
      // jug met at 20.05 s, 152 patches; the validator's frame checks can't see it). So a shot beside another in the
      // same world never takes that move.
      if ((i > 0 && meta[i - 1].world === meta[i].world) || (i < m - 1 && meta[i + 1].world === meta[i].world)) { const rest = v.filter(x => x !== SWAY); if (rest.length) v = rest; }
      const kind = i === 0 ? "hook" : meta[i].fore ? "fore" : meta[i].care !== "none" ? "calm" : BEAT_KIND[beatOf(meta[i].si)] ?? "setup";
      const liked = BEAT_MOVES[kind].filter(x => v.includes(x)), r = liked.length ? i % liked.length : 0;
      return [...liked.slice(r), ...liked.slice(0, r), ...v.filter(x => !liked.includes(x))];
    });
    const moves: string[] = [], used = new Map<string, number>();
    let steps = 0;
    const place = (i: number): boolean => {
      if (i === m) return true;
      if (++steps > 20000) return false;
      const rehook = isRe(S[meta[i].si].id) && W[cuts[i]].at === 0;
      for (const x of allowed[i]) {
        if (x === moves[i - 1] || (used.get(x) ?? 0) >= quota) continue;
        if (i >= 3 && [1, 2, 3].every(q => framing(moves[i - q]) === framing(x))) continue;
        if (rehook && i > 0 && framing(moves[i - 1]) === framing(x)) continue;
        moves[i] = x; used.set(x, (used.get(x) ?? 0) + 1);
        if (place(i + 1)) return true;
        used.set(x, used.get(x)! - 1); moves.length = i;
      }
      return false;
    };
    if (!place(0)) return "camera: no set of moves fits the catalogue's rules";
    shots.forEach((s, i) => { s.props.camera = moves[i]; });

    // the backdrop: one that fits the script's words, and not the one both of the last 2 videos used
    const all = new Set(S.flatMap(s => [...sceneTokens(s.text)])), fits = Object.keys(c.backdrops).filter(k => says(all, c.backdrops[k].needs) && backdropIn(c.backdrops[k], K.format));
    const lastTwo = (o.recent ?? []).slice(-2).map(r => r.backdrop), tired = lastTwo.length === 2 && lastTwo[0] === lastTwo[1] ? lastTwo[0] : undefined;
    const backdrop = backdropOrder(fits, shots.map(s => String(s.props.world ?? "")), k => (c.backdrops[k].needs ?? []).length > 0).find(k => k !== tired) ?? fits[0] ?? "mixed-cells";
    notes.push(`${m} shots, ${fore} foreshadow, ${share.size} worlds`);
    return { shots: { backdrop, format: K.format, peak: { scene: S[peak.si].id, at: peak.at }, ...(kind === "short" && d.rehook_scene ? { rehook: d.rehook_scene } : {}), shots }, notes };
  };

  // ---- plans, best first: each clear word as the peak, with the hook set and then without it ----
  const plans: Built[] = [], why: string[] = [];
  let reach = -1;
  // After the voice, an advice scene that is cut also keeps its one-shot plan when the scene fits one advice shot: one more
  // plan after the cut ones, so a piece already voiced never loses a plan that would pass (2026-12-16 review). Before the
  // voice only the cut plans are checked, as the scene's one shape
  const ways = !o.before && cuts2.size ? [true, false] : [true];
  for (const way of ways) {
  splitOn = way;
  const room = way ? (o.most ?? 6) : plans.length + 1, had = plans.length;
  for (const { w } of peaks) {
    if (plans.length >= room) break;
    const block = (k: number) => k > 0 && W[k].start > w.start - PEAK_ROOM.inShot[0] + 1e-6 && W[k].start < w.start + PEAK_ROOM.inShot[1] - 1e-6;
    // the hook set, then without it, and for the first peak the other ways the video can end (the last line on its own shot, or on the advice shot)
    for (const [hookSet, ending] of ([[withFore, "any"], [null, "any"], ...(w === peaks[0].w ? [[null, "own"], [null, "ride"]] : [])] as [number[] | null, Ending][])) {
      if (hookSet && (hookSet.slice(1).some(block) || block(s1End))) continue;   // the hook set's own cuts, and the cut after it, leave the peak's shot whole
      const rest = path(hookSet ? s1End : 0, block, ending);
      if ("reach" in rest) { if (ending === "any") reach = Math.max(reach, rest.reach); continue; }
      const cuts = hookSet ? [...hookSet, ...rest.cuts] : rest.cuts, made = assemble(cuts, hookSet ? hookSet.length - 1 : 0, { si: w.si, at: w.at });
      if (typeof made === "string") { why.push(made); continue; }
      const over = made.shots.shots.filter((_, i) => { const p = cuts[i], q = cuts[i + 1] ?? n; return S[W[p].si].care === "none" && time(q) - time(p) > K.change + PACE_SLACK + 1e-6; }).length;
      made.notes.push(`cost ${rest.cost.toFixed(1)}, ${over} shots longer than the pace`);
      if (!plans.some(x => JSON.stringify(x.shots) === JSON.stringify(made.shots))) plans.push(made);
    }
  }
  if (!way) for (const x of plans.slice(had)) x.notes.push("the advice scene as one shot, a later alternative");
  }
  if (plans.length) return { plans, problems: [] };
  if (why.length) return { plans: [], problems: [...new Set(why)].slice(0, 4) };
  // no legal cuts: say where a plan stops, with the scene's own numbers
  const si = reach >= 0 && reach < n ? W[reach].si : 0, stuck = Math.min(nS - 1, reach >= 0 && reach < n && W[reach].at === 0 ? si : si + 1);
  return { plans: [], problems: [`shot-time ${S[stuck].id}: no legal shot holds this scene. It lasts ${fmt(sceneSpan(stuck))} s (${count(stuck)} words), its care is ${S[stuck].care}, and a shot lasts ${calmLo} to ${calmHi} s. A scene under ${calmLo} s can only stay on the shot before when it has 8 words or fewer, the same care, and neither scene has limits (never the re-hook). Make it at least ${kind === "short" ? 5 : 10} words${kind === "long" ? `. Inside a scene, a sentence under 10 words shares its shot with the sentence beside it, and the two together must stay under ${calmHi} s (about 15 words)` : ""}`] };
}

/** Every plan for a script and its word times, best first: the one call both the check before the voice and the build after it use. */
/**
 * The same plan with each other camera move its last shot may take, by the builder's own camera rules (its part's moves,
 * no slow or locked move, never the move of the shot before, the 30% share, never 4 close or 4 wide in a row).
 * Why: in a Short the kit wants something to change at least every 2 s, and during the last line the only change is the
 * last shot's camera. Which moves count there depends on the line's length to within a few frames, so the kit is asked
 * (2026-12-15: 2 of 6 real scripts died on this as "last caption", and another move passed where the first was refused).
 */
export function endMoves(plan: Shots, raw: unknown, kind: Kind = "short"): Shots[] {
  const c = cat(raw), m = plan.shots.length, last = plan.shots[m - 1];
  if (m < 2 || !last || last.props.subject === "lungs") return [];
  const moves = plan.shots.map(s => String(s.props.camera ?? "")), framing = (x: string) => c.cameraGuide[x]?.framing ?? "close", quota = Math.max(2, Math.ceil(0.3 * m));
  return (c.parts[last.part]?.props?.camera?.values ?? []).filter(x => x !== "static-locked" && !SLOW_MOVE.test(x) && !(kind === "long" && x === "rack-focus") && x !== moves[m - 1] && x !== moves[m - 2]
    && moves.slice(0, -1).filter(y => y === x).length < quota && !(m >= 4 && [2, 3, 4].every(q => framing(moves[m - q]) === framing(x))))
    .map((x, i) => ({ x, i, same: framing(x) === framing(moves[m - 1]) ? 1 : 0 })).sort((a, b) => a.same - b.same || a.i - b.i).slice(0, END_MOVES).map(o => o.x)
    .map(x => ({ ...plan, shots: plan.shots.map((s, i) => (i === m - 1 ? { ...s, props: { ...s.props, camera: x } } : s)) }));
}
/** The build's plans. `before`: the check before the voice (estimated times), where the advice scene's only shape is the cut. */
export const builderPlans = (d: Draft, t: Timing, raw: unknown, L: Limits, recent: Shots[] = [], o: { before?: boolean; kind?: Kind } = {}): BuildResult =>
  buildShots(d, t, raw, L, { kind: o.kind, recent, most: PLANS_MOST, before: o.before });

/**
 * What a warning's screen says: its whole sentence, word for word. The cause alone stood as a bare headline, "Changing blood
 * pressure medicines on your own", since the kit draws a separate effect as a ring of dots with no words, and a finished
 * Short stopped at the trust check for it (2026-12-25). Nothing is ever cut out of the sentence, so it can't lose a "not", an
 * "unless" or what to do. Only a sentence too long for the screen keeps its cause and action as before.
 */
export const warningHeadline = (line: string, cause: string, action: string, most: number): { cause: string; action: string } => {
  const whole = line.trim().replace(/[.!]+$/, "");
  return whole.length <= most && !/\?$/.test(whole) ? { cause: whole, action: action && whole.toLowerCase().includes(action.toLowerCase()) ? "" : action } : { cause, action };
};
/**
 * Plain pictures with nothing of the body or of cells in them, best first: what a picture the final checks refused is
 * swapped for. Not a study paper, which could look like evidence, nor the lab or the calendar, which have giant cells behind them.
 */
export const PLAIN_PICTURES: Picture[] = [{ world: "desk", subject: "notebook" }, { world: "landmark", subject: "" }, { world: "path", subject: "" }, { world: "space", subject: "bulb" }];
/**
 * The draft with its molecule pictures swapped for plain ones, or undefined when it has none or one can't be. A molecule
 * brings its own small "not to scale" note, so the notes on screen can change faster than they can be read (2026-12-28 S23:
 * refused on every try for that, and passed with plain pictures). `all` false: only in scenes with limits of their own and
 * the scenes beside them. The words, the limits and every other picture stay.
 */
export function plainMolecules(d: Draft, raw: unknown, all: boolean): Draft | undefined {
  if (!d.lines?.length) return undefined;
  const c = cat(raw), text = new Map(d.scenes.map(s => [s.id, s.text])), lines = d.lines.map(l => ({ ...l, pictures: [...l.pictures] }));
  const beside = new Set(d.scenes.flatMap((_, i) => (d.scenes.slice(Math.max(0, i - 1), i + 2).some(s => s.limits.length) ? [d.scenes[i].id] : [])));
  let swapped = 0;
  for (const [i, l] of lines.entries()) for (const j of l.pictures.keys()) {
    if (c.subjects[l.pictures[j].subject]?.group !== "molecule" || (!all && !beside.has(l.scene))) continue;
    const near = lines.slice(Math.max(0, i - 1), i + 2).flatMap(x => x.pictures), end = i === 0 || i === lines.length - 1;
    const plain = PLAIN_PICTURES.map((_, n) => PLAIN_PICTURES[(n + swapped) % PLAIN_PICTURES.length]).find(p => (!end || p.subject) && !near.some(x => x.world === p.world || (p.subject && x.subject === p.subject)) && !pictureProblem(p, text.get(l.scene) ?? l.text, raw));
    if (!plain) return undefined;
    l.pictures[j] = { ...plain }; swapped++;
  }
  return swapped ? { ...d, lines } : undefined;
}

/**
 * The draft with only the refused pictures swapped for plain ones, or undefined when one can't be (2026-12-25: finished,
 * voiced Shorts stopped because every plan showed the same wrong picture, though a plain one would have been true).
 * `faults`: for each second a must-fix names, the shots on screen at that second itself. Every one of them is swapped but
 * the advice shot, and each second has at least one. A plain picture must pass the picture rules for its scene, isn't the
 * place it replaces or the one just before or after it, and has a subject on the first and last lines, which need one.
 * `turn` starts further down the list. The words, the voice and every other picture stay.
 */
export function plainDraft(d: Draft, s: Shots, faults: string[][], raw: unknown, turn = 0): Draft | undefined {
  if (!d.lines?.length || !faults.length) return undefined;
  const of = shotLines(d, s), text = new Map(d.scenes.map(x => [x.id, x.text])), lines = d.lines.map(l => ({ ...l, pictures: [...l.pictures] }));
  const done = new Set<string>();                         // each picture once: two shots can show the same one
  const swap = (x: Shots["shots"][number]): boolean => {
    const line = lines.find(l => l.n === of[x.id]), key = JSON.stringify([line?.n, x.props.world, x.props.subject ?? ""]);
    if (done.has(key)) return true;
    const i = line?.pictures.findIndex(p => p.world === x.props.world && (p.subject || "") === String(x.props.subject ?? "")) ?? -1;
    if (!line || i < 0) return false;
    const flat = lines.flatMap(l => l.pictures), at = flat.indexOf(line.pictures[i]), near = [flat[at - 1]?.world, flat[at + 1]?.world, line.pictures[i].world], end = line === lines[0] || line === lines.at(-1);
    const plain = PLAIN_PICTURES.map((_, n) => PLAIN_PICTURES[(n + turn + done.size) % PLAIN_PICTURES.length]).find(p => (!end || p.subject) && !near.includes(p.world) && !pictureProblem(p, text.get(line.scene) ?? line.text, raw));
    if (!plain) return false;
    line.pictures[i] = { ...plain };
    done.add(key);
    return true;
  };
  for (const ids of faults) {
    const on = s.shots.filter(x => ids.includes(x.id) && (x.part === "open" || x.part === "look"));
    if (!on.length || !on.every(swap)) return undefined;
  }
  return { ...d, lines };
}

/** Which numbered line each shot shows, for messages to the writer: {a: 1, b: 2, ...}. */
export function shotLines(d: Draft, s: Shots): Record<string, number> {
  const spans = sentenceSpans(d), out: Record<string, number> = {};
  for (const x of s.shots) { const i = spans.findLastIndex(l => l.scene === x.scene && l.at <= x.at); out[x.id] = d.lines?.[i]?.n ?? i + 1; }
  return out;
}

/**
 * The builder's check before the voice is paid for: the script's format, and a legal plan at each pace the voice may
 * take (paceBand: the usual pace and the fastest and slowest read the voice step accepts), with the word times estimated. The answer deadline is checked at the slow pace too, since the timing
 * check after the voice can't be met by a script that already misses it here. Every problem names its rule and its scene.
 */
/**
 * A rule that pulls both ways: the words must last at least `lo` seconds at the fast read and at most `hi` at the slow one.
 * `fast` and `slow` are how long they last now at those two reads. Returns the fewest and the most words that fit (a word
 * of the usual length added or taken away), and how many letters longer the same number of words may be, for a window
 * narrower than one word. One message then holds the whole window, so the writer isn't told "longer" on one try and
 * "shorter" on the next (2026-12-15 review: the advice scene was). `paces` are those two reads' paces for these words.
 */
export function wordWindow(words: number, fast: number, slow: number, lo: number, hi: number, paces: readonly [number, number]): { words: number; fewest: number; most: number; letters: [number, number] } {
  const [quick, slack] = paces, up = (x: number) => Math.ceil(x - 1e-9), down = (x: number) => Math.floor(x + 1e-9);
  return { words, fewest: words + up((lo - fast) / wordSeconds(quick)), most: words + down((hi - slow) / wordSeconds(slack)),
    letters: [up((lo - fast) / (VOICE_PACE.letter * quick)), down((hi - slow) / (VOICE_PACE.letter * slack))] };
}
/** The window as one sentence for the writer. `what` names the words it counts ("this scene"). */
export function windowSay(w: ReturnType<typeof wordWindow>, what: string): string {
  const cap = what[0].toUpperCase() + what.slice(1), [a, b] = w.letters;
  if (w.fewest <= w.most && w.most >= 1) return `${cap} fits with ${w.fewest === w.most ? `exactly ${w.most}` : `${Math.max(1, w.fewest)} to ${w.most}`} words of the usual length (it has ${w.words}): with fewer it is too short at a fast read, and with more it is too long at a slow read`;
  if (a <= b) return `No whole number of words fits both a fast and a slow read: keep ${what} at ${w.words} words and make them ${a >= 0 ? `${a} to ${b} letters longer` : b <= 0 ? `${-b} to ${-a} letters shorter` : `at most ${-a} letters shorter or ${b} letters longer`} in total, by swapping words for ${a >= 0 ? "longer" : b <= 0 ? "shorter" : "other"} ones`;
  return `No length of ${what} fits both a fast and a slow read here`;
}
/**
 * The calm words after the advice line: how many let the builder cut the advice scene (adviceCut) at a fast and a slow
 * read, each with the advice scene at its own stray. `lo` and `hi` are the advice shot's shortest and longest; the scene
 * then needs at least lo at the fast read (one shot) and at most hi + ADVICE_REST[1] at the slow one (two shots), with one
 * word to spare there so a word start falls inside the cut's window. An estimate for the writer: the check is adviceCut.
 */
export function adviceWindow(d: Draft, fps: number, lo: number, hi: number, rest: readonly [number, number] = ADVICE_REST): (ReturnType<typeof wordWindow> & { scene: [number, number]; need: [number, number] }) | undefined {
  const a = d.scenes.findIndex(s => s.care === "advice");
  if (a < 0) return undefined;
  const band = paceBand(d, fps), paces = [readPaces(d, "fast", fps, band), readPaces(d, "slow", fps, band)];
  const [fast, slow] = paces.map(p => { const t = estimateTiming(d.scenes, p, fps); return (t.scenes[a + 1]?.words[0].start ?? t.duration) - t.scenes[a].words[0].start; });
  const need: [number, number] = [lo, hi + rest[1] - wordSeconds(paces[1][a])];
  return { ...wordWindow(Math.max(0, split(d.scenes[a].text).length - split(ADVICE).length), fast, slow, need[0], need[1], [paces[0][a], paces[1][a]]), scene: [fast, slow], need };
}

export function adviceRepair(w: NonNullable<ReturnType<typeof adviceWindow>>, kind: Kind): string {
  if (kind === "long" && w.words >= w.fewest && w.words <= w.most && w.scene[0] >= w.need[0] && w.scene[1] <= w.need[1])
    return `The ${w.words} calm words fit the estimated length but there is no valid cut at a word start at one or more speeds. Keep the advice line verbatim. Change only the rhythm of the calm sentence, for example by adding or removing one short word without changing meaning. Do not repeat the same wording`;
  return windowSay(w, "the calm words after the advice line");
}

export function builderProblems(d: Draft, raw: unknown, L: Limits, recent: Shots[] = [], kind: Kind = "short"): string[] {
  const format = lineProblems(d, raw, recent, kind);
  // Picture errors can prevent shot construction, but not an independent pace estimate.
  // Report both in the same bounded revision. Never attempt a shot build on malformed lines.
  if (format.length) {
    if (kind !== "long" || !d.scenes.length || !d.scenes.every(s => typeof s.text === "string" && s.text.trim())) return format;
    const band = paceBand(d, L.fps);
    const fast = shortWarningPauses(d, estimateTiming(d.scenes, readPaces(d, "fast", L.fps, band), L.fps)).duration;
    const slow = estimateTiming(d.scenes, readPaces(d, "slow", L.fps, band), L.fps).duration;
    const [min, max] = L.long.seconds;
    const timing: string[] = [];
    if (fast < min - 1e-6) timing.push(`length: at the fast pace the script lasts ${fast.toFixed(2)} s, short by ${(min-fast).toFixed(2)} s. Reach at least ${min} s with useful supported detail, without filler or new unsupported claims.`);
    if (slow > max + 1e-6) timing.push(`length: at the slow pace the script lasts ${slow.toFixed(2)} s. Cut at least ${(slow-max).toFixed(2)} s while retaining required qualifications.`);
    return [...timing, ...format];
  }
  const out = new Map<string, string>(), band = paceBand(d, L.fps);
  const paces = { fast: readPaces(d, "fast", L.fps, band), usual: readPaces(d, "usual", L.fps, band), slow: readPaces(d, "slow", L.fps, band) };
  // Only the fast read gets the shortest real pause before a warning or urgent scene (shortWarningPauses, as readTiming does
  // for the check before the voice): the usual and slow reads, the plain end reads and the sweeps below keep the estimate's pauses
  const reads = { fast: shortWarningPauses(d, estimateTiming(d.scenes, paces.fast, L.fps)), usual: estimateTiming(d.scenes, paces.usual, L.fps), slow: estimateTiming(d.scenes, paces.slow, L.fps) };
  // The advice shot has two legal ways to end: at the next scene, or at the end of the video with the last line on it. One
  // of them must hold at every pace. Each holding at a different pace isn't enough: between the two there can be a pace
  // where neither does (a random script in the self-test built at 0.9, 1 and 1.1 of the pace and not at 1.016).
  // Or, since 2026-12-16, the builder cuts the advice scene in two (adviceSplit) at every read: the same rule it builds by.
  // Each read has the advice scene at its own stray on top of the band (SCENE_STRAY).
  const a = d.scenes.findIndex(s => s.care === "advice"), partSecs = partSeconds(raw, "advice", kind) ?? [4.1, 6.5], calmSecs = partSeconds(raw, "open", kind) ?? [1.2, 5.5];
  if (a >= 0 && a < d.scenes.length - 1) {
    const lo = partSecs[0] + ADVICE_MARGIN, hi = partSecs[1], restSecs = adviceRest(raw, kind), fits = (x: number) => x >= lo - 1e-6 && x <= hi + 1e-6, rest = d.scenes.slice(a + 1);
    const at = [reads.fast, reads.usual, reads.slow].map(t => ({ alone: t.scenes[a + 1].words[0].start - t.scenes[a].words[0].start, whole: t.duration - t.scenes[a].words[0].start }));
    const whole = rest.every(s => s.care === "none" && !s.limits.length) && !rest.some(s => rehookIds(d).has(s.id)) && at.every(x => fits(x.whole));
    // one shot to the next scene (with a last line that fits its own shot), or two shots cut by adviceSplit: one of them at
    // every pace from the fast read to the slow one, the reads between included, since the two meet without a gap only
    // when a word start falls in the cut's window where the one shot stops fitting
    const oneWay = (t: Timing) => {
      const alone = t.scenes[a + 1].words[0].start - t.scenes[a].words[0].start, last = t.duration - t.scenes.at(-1)!.words[0].start;
      return (fits(alone) && (a + 1 < d.scenes.length - 1 || (last >= calmSecs[0] + BEFORE_MARGIN - 1e-6 && last <= calmSecs[1] + 1e-6))) || adviceSplit(d, t, raw, [lo, hi], restSecs).has(a);
    };
    const between = [...Array(ADVICE_SWEEP + 1).keys()].map(k => estimateTiming(d.scenes, paces.fast.map((f, i) => f + (paces.slow[i] - f) * k / ADVICE_SWEEP), L.fps));
    if (!whole && !between.every(oneWay)) {
      const w = adviceWindow(d, L.fps, lo, hi, restSecs)!;
      out.set(`advice-time ${d.scenes[a].id}`, `advice-time ${d.scenes[a].id}: the advice scene is the advice shot (${lo.toFixed(2)} to ${hi} s) alone, or that shot and then a calm shot of its last words (${restSecs[0]} to ${restSecs[1]} s) cut at a word start, at every pace the voice may take. From its first word to the next scene it lasts ${w.scene[0].toFixed(2)} s at the fast pace and ${w.scene[1].toFixed(2)} s at the slow one, and it needs ${w.need[0].toFixed(2)} s or more at the fast pace and about ${w.need[1].toFixed(2)} s or less at the slow one. ${adviceRepair(w, kind)}. ${adviceSay(restSecs)}. Keep the last line to ${kind === "short" ? `${LAST_LINE_WORDS} short words` : `${LONG_LAST_LINE_WORDS} words`} or fewer`);
    }
  }
  // a warning or urgent scene is one shot for the whole scene, with a shortest and a longest length: both ends in one message
  const starts = [reads.fast, reads.slow];
  for (const [i, s] of d.scenes.entries()) {
    const part = s.care === "warning" ? "warning" : s.care === "urgent" ? "urgent-help" : "", secs = part ? partSeconds(raw, part, kind) : undefined;
    if (!part || !secs) continue;
    const [fast, slow] = starts.map(t => (t.scenes[i + 1]?.words[0].start ?? t.duration) - t.scenes[i].words[0].start), lo = secs[0] + BEFORE_MARGIN;
    const most = part === "warning" ? Math.min(secs[1], WARNING_MOST) : secs[1];   // the kit's "new content" rule ends a warning sooner than its shot's own limit
    // an urgent scene shows something new when its action is said, so the kit's "new content" rule ends the stretch from the
    // action's first word to the next scene instead of the whole scene (URGENT_AFTER_ACTION)
    if (part === "urgent-help" && fast >= lo - 1e-6 && slow <= most + 1e-6) {
      const at = actionWord(s.text, s.action ?? ""), t = reads.slow;
      const after = (t.scenes[i + 1]?.words[0].start ?? t.duration) - t.scenes[i].words[Math.max(0, at)].start;   // fails closed: an action not found counts from the first word
      if (after > URGENT_AFTER_ACTION + 1e-6) out.set(`${part}-time ${s.id}`, `${part}-time ${s.id}: in an urgent scene the picture shows nothing new after the action ("${s.action}") starts, and the kit wants something new at least every 6.6 s. At the slow pace ${after.toFixed(2)} s pass from the action's first word to the next scene, and at most ${URGENT_AFTER_ACTION} s may. Say the action last in the scene, or say less after it (about ${Math.max(1, Math.ceil((after - URGENT_AFTER_ACTION) / wordSeconds(paces.slow[i])))} ${Math.ceil((after - URGENT_AFTER_ACTION) / wordSeconds(paces.slow[i])) <= 1 ? "word" : "words"} fewer)`);
      continue;
    }
    if (fast >= lo - 1e-6 && slow <= most + 1e-6) continue;
    out.set(`${part}-time ${s.id}`, `${part}-time ${s.id}: a ${s.care} scene is one shot for the whole scene, and that shot lasts ${secs[0]} to ${most} s, with ${BEFORE_MARGIN} s to spare before the voice, at every pace the voice may take. This scene lasts ${fast.toFixed(2)} s at the fast pace and ${slow.toFixed(2)} s at the slow one. ${windowSay(wordWindow(split(s.text).length, fast, slow, lo, most, [paces.fast[i], paces.slow[i]]), "this scene")}${fast < lo ? ". To make it longer, say the whole cause, and what can happen" : ""}`);
  }
  for (const read of ["fast", "usual", "slow"] as const) {
    const t = reads[read], built = buildShots(d, t, raw, L, { kind, recent, most: 1, before: true });
    for (const p of built.problems) { const k = p.split(":")[0]; if (!out.has(k)) out.set(k, `${p} (worked out at the voice's ${read} pace)`); }
    const answer = t.scenes.find(s => s.id === d.answer_scene);
    // the read's own whole pace with the advice scene at it too: its stray is a margin, so the plain read must build as well
    if (read !== "usual") for (const p of buildShots(d, estimateTiming(d.scenes, band[read], L.fps), raw, L, { kind, recent, most: 1, before: true }).problems) { const k = p.split(":")[0]; if (!out.has(k)) out.set(k, `${p} (worked out at the voice's ${read} pace)`); }
    if (read === "slow" && answer && answer.end > L[kind].answerBy + ANSWER_GRACE) out.set("answer-time", `answer-time ${d.answer_scene}: at the voice's slow pace the answer ends at about ${answer.end.toFixed(1)} s, and it must end by ${L[kind].answerBy} s. Say the answer in fewer words, or earlier`);
  }
  // and the whole paces between the band's ends: a plan's world shares and pace move with the cuts, so a script can build at
  // both ends and not at a pace between them (2026-12-16, the property self-test: one at 0.864 of 0.847 to 1.077)
  if (!out.size) for (let k = 1; k < ADVICE_SWEEP; k++) {
    const pace = band.fast + (band.slow - band.fast) * k / ADVICE_SWEEP;
    for (const p of buildShots(d, estimateTiming(d.scenes, pace, L.fps), raw, L, { kind, recent, most: 1, before: true }).problems) { const key = p.split(":")[0]; if (!out.has(key)) out.set(key, `${p} (worked out at ${pace.toFixed(3)} of the usual pace, between the fastest and the slowest read)`); }
  }
  return [...out.values()];
}
