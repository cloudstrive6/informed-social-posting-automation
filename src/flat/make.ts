/**
 * Makes one piece: script with its fact check, voice, shots, render, mix, post text, cover and the technical check.
 * Every step writes files, and the next steps read only those. See state.ts for how a run continues safely.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { log } from "../lib/log.js";
import { DATA } from "../lib/config.js";
import { guidance } from "./retention-choice.js";
import type { Agent, Task } from "./agent.js";
import { coverProblems, fileProblems, measure, medicalSpans, picturesPerCall } from "./media.js";
import type { PostingCheck } from "./release.js";
import { ACCENT_PICTURES, URGENT_AFTER_ACTION, WARNING_MOST, ADVICE_CALM_WORDS, ADVICE_MARGIN, ADVICE_REST, ADVICE_SAY, adviceRest, adviceWindow, BEFORE_PLANS, builderPlans, builderProblems, PLAIN_PICTURES, plainDraft, plainMolecules, END_PLANS, guardPoses, guardVessels, endMoves, estimateTiming, type Kind, LINE_WORDS, LONG_LAST_LINE_WORDS, LONG_REWARD_SUBJECTS, LONG_WORLDS_LEAST, paceBand, PLANS_MOST, type Read, READS, readPaces, readTiming, picturePoses, pictureSubjects, pictureWorlds, shotLines, twoPictures, TWO_PICTURES, windowSay, wordSeconds, WORLDS_LEAST } from "./build.js";
import {
  draftFromLines, draftSchema, factSchema, factTakenSchema, linesFromDraft, postSchema, shortDraftSchema, shotsSchema,
  type Draft, type FactResult, type Finding, type Lesson, type PostText, type Settled, type ShortDraft, type Shots,
} from "./schema.js";
import { LABEL_NAMES } from "./words.js";
import { alignPair, reviewPlan } from "./review-window.js";
import { ADVICE, FRAMEWORKS, SAME_PLANS, OWN_VOICE_STOP, SLOT_VOICE_STOP, VOICE_STOPPED, SPOKEN_NAMES, MOOD, PEAK, VOICE_COST, VOICE_SLOT_PIECES, VOICE_STOPS, shouldFindings, type Limits, type Mode, type VideoKind } from "./settings.js";
import { flatCodeHash, hashOf, loadJson, Again, Pause, Skip, type Piece, type RunDeps, type State, type Step, type StuckWord } from "./state.js";
import { voiceSpent, type Kit, type VoiceRecord } from "./store.js";
import { catalogueFeatures, commands, hearWarnings, lookWarnings, PEAK_EXITS, WEAK_PEAK, weakPeakOnly, python, reportProblems, voiceCost, VoiceFailed, VoiceStuck, voiceReady, type Exec, type Look, type Supported } from "./tools.js";
import { MOST_IMAGES } from "./agent.js";
import { attemptsAt, finishOnlyRun, gateOf, slotOf, stoppedAt, type Work } from "./plan.js";
import { ownHealthTurn,
  voiceGate, bare, coverFallbackWords, coverPictureClash, ownCoverWords, coverPostProblem, coverCaption, disclaimer, postCoverFallback, SAFE_COVER_RULES, factProblems, formProblems, labelNameProblems, labelTimeProblems, hormonesIn, SHORT_WORDS_LEAST, shortWordProblems, softFactHold, isCheckerGap, isRecordGap, LETTER_TERM, MEDICINE_AGAIN, medicineRepeatProblems, spokenNameProblems, letterTermProblems, plainProblems, postProblems, prescriberLine, lineLeftProblem, mendablePostProblem, mendPost, rewordingsOf, rewriteProblems, RISKY_FORM, scriptFile, scriptProblems, sentences, straightAll, swapProblems, timingProblems,
  type Catalogue, type Timing, type VoiceChange,
} from "./words.js";

export interface Deps extends RunDeps {
  agent: Agent; exec: Exec; limits: Limits; posting: PostingCheck;
  kit: () => Kit; supported: () => Supported;
  /** Save the one-time claim for paying for this voice. False means it may already have been paid for. */
  claimVoice: (p: Piece) => Promise<boolean>;
  /** Whether the mixer has its pre-render --peak-check yet (tools.peakCheckReady). */
  peakCheckReady: () => boolean;
  /** The piece's voice cost records in the private store, kept across jobs, re-runs and lost runners. */
  voiceRecords: { read: (s: Pick<State, "mode" | "date" | "piece">) => Promise<VoiceRecord[]>; add: (s: Pick<State, "mode" | "date" | "piece">, r: VoiceRecord) => Promise<void> };
  /** the private ledger rows from earlier videos */
  ledger: () => object[];
  /** keeps every paid take's WAV and the word record privately for 14 days (store.keepTakes); a failure here never stops the piece */
  keepTakes?: (p: Piece, before?: string) => Promise<number>;
}
export type FlatStep = Step<Deps>;

/**
 * Ask an agent, check its answer with fixed code, and give it the problems to fix, at most `fixes` times. Every answer is
 * saved first, so a stopped run doesn't get extra tries.
 */
async function attempts<T>(p: Piece, d: Deps, dir: string, fixes: number, task: (last?: T, problems?: string[]) => Task,
  check: (t: T, n: number) => string[] | Promise<string[]>, later?: (problem: string) => boolean, tidy: (t: T) => T = t => t,
  /** stop before another paid try when this round made no progress on the round before (sameProblems) */
  stuck?: (before: string[], now: string[]) => boolean,
  /** after the last try, versions code can make of it without an agent; the first that passes the same check is the answer */
  rescue?: (t: T, problems: string[]) => T[]): Promise<T> {
  let last: T | undefined, problems: string[] = [];
  for (let n = 0; n <= fixes; n++) {
    const file = `${dir}/try-${n}.json`;
    if (!p.has(file)) p.write(file, tidy((await d.agent<T>(task(last, problems))).out));
    last = p.json<T>(file);
    const before = problems;
    problems = await check(last, n);
    // why this try was refused, beside the try itself (2026-12-15: a batch's refusals had to be worked out again afterwards)
    if (problems.length) p.write(`${dir}/try-${n}-refused.json`, problems);
    if (!problems.length) return last;
    // problems a later step also handles are given back to fix while there are tries left, but never stop the last one
    if (n === fixes && later && problems.every(later)) return last;
    if (n === fixes || (problems.length === 1 && (problems[0].startsWith("advice-time ") || (problems[0].includes(LABEL_NAMES) && !p.has(`${dir}/try-${n+1}.json`))))) for (const x of rescue?.(last, problems) ?? []) { const left = await check(x, n); if (!left.length || (n === fixes && later && left.every(later))) return x; }
    if (n > 0 && n < fixes && stuck?.(before, problems)) throw new Skip(`no progress after ${n} ${n === 1 ? "fix" : "fixes"}, the same problems twice: ${problems.slice(0, 6).join("; ")}`);
  }
  throw new Skip(`after ${fixes} fixes: ${problems.slice(0, 6).join("; ")}`);
}

/**
 * Parts whose words are safety lines, the question, or must show whole: code never takes their text away, and never drops
 * their shot. 2026-12-15 review: dropping a too-short correction shot would leave "X cures Y" on screen while the voice says
 * "It does not".
 */
export const KEEP_TEXT: ReadonlySet<string> = new Set(["advice", "warning", "urgent-help", "medicine", "correction", "source", "ask"]);

/**
 * A problem without its measured numbers (seconds, shares, frames), so "lasts 3.9 s" and "lasts 3.6 s" count as the same
 * problem. Ids and places stay: "shot c1" and "shot c2", or "word 0" and "word 3", are different problems.
 */
export const problemKey = (x: string) => x.replace(/^PROBLEM /, "").replace(/(?<![\w-])\d+\.\d+|(?<![\w-])\d+(?= ?(?:s\b|frames?\b|%|percent\b))/g, "#").trim();
/** No progress: the fix left exactly the same problems as the round before (numbers aside). Another paid try won't help. */
export function sameProblems(before: string[], now: string[]): boolean {
  const a = new Set(before.map(problemKey)), b = new Set(now.map(problemKey));
  return a.size > 0 && a.size === b.size && [...a].every(x => b.has(x));
}

/** What the voice's free word check found, as problems the writer fixes in its own tries. */
export const VOICE_WORD = "the voice can't say";
export const voiceWordProblems = (changes: VoiceChange[]) =>
  changes.map(c => `${c.scene}: ${VOICE_WORD} "${c.word}" (${c.problem}). ${c.rewrite} Any scene may change to keep within the limits.`);

/** What the writer is told about a script word the voice kept getting wrong. */
export const SWAP_JOB = "The voice was heard wrong on the words in `voice_changes`, take after take. In each listed scene, put another short, plain word in place of that one word, and change nothing else: at most 4 words may take its place, and only a small word right beside it, such as \"a\" or \"the\", may bend to fit it. Where hook_text, key_warning or the scene's cause quotes the changed words, change it the same way, so it is still copied exactly from the scene. Keep exactly the same medical meaning. The new word must sound clearly different, must not be the word that was heard, and must not be a number, a \"not\", a direction or another part of the body.";
export const stuckChanges = (words: StuckWord[]): VoiceChange[] => words.map((w, place) => ({
  scene: w.scene, place, word: w.word, problem: `heard as ${w.heard.map(h => `"${h}"`).join(" or ") || "nothing"} in ${w.takes} takes`, rewrite: "Say it with another everyday word that means the same." }));
/** The scenes a must-fix finding names at its start ("s3", or "s3: the line"). */
const scenesIn = (found: Finding[]) => [...new Set(found.filter(f => f.severity === "must").flatMap(f => /^s\d+\b/.exec(f.line)?.[0] ?? []))];

const keyOf = (v: unknown) => hashOf(v).slice(0, 12);
export const lessonsFor = (p: Piece, who: Lesson["for"]): Lesson[] => (p.has("lessons-in.json") ? p.json<Lesson[]>("lessons-in.json") : []).filter(l => l.for === who);

// ---------- findings: every problem raised about the words ----------

export const findingsOf = (p: Piece): Finding[] => (p.has("findings.json") ? p.json<Finding[]>("findings.json") : []);

/** Must-fixes first (one a check already called settled after the open ones), then should, then tiny. Caps what one rewrite round has to settle (S43 hit F16 still open). */
export const FINDINGS_PER_ROUND = 8;
export function priorityFindings(all: Finding[], most = FINDINGS_PER_ROUND, settled: (id: string) => boolean = () => false): Finding[] {
  const rank = (f: Finding) => (f.severity === "must" ? (settled(f.id) ? 1 : 0) : f.severity === "should" ? 2 : 3);
  return [...all].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id)).slice(0, most);
}

/** Findings are only ever added. `from` is unique, so adding them again after a stop changes nothing. */
export function addFindings(p: Piece, from: string, found: Omit<Finding, "id" | "from">[]) {
  const all = findingsOf(p);
  found.forEach((f, i) => {
    const key = `${from}#${i}`;
    if (!all.some(x => x.from === key)) all.push({ id: `F${all.length + 1}`, from: key, line: f.line, severity: f.severity, problem: f.problem, fix: f.fix });
  });
  p.write("findings.json", all);
}

// ---------- script ----------

export interface FactFile { reuse?: {fingerprint:string; count:number}; reviewedAt?: number; evidenceDigests?: string[]; out: FactResult; opened: string[]; searches: number; /** only when the script went on with a should-level finding (onlyShouldLeft): every should-level finding of its fact check, by id */ went_on?: string[] }

/**
 * Is a should-level finding all that is left of this fact check? Then, with shouldFindings "warn", the script goes on with it
 * as a warning once no draft is left (the owner, 2026-12-29: "Yes, warn only"). Every other line stops it as before: a
 * must-fix, now or from an earlier round, a HOLD, a claim that isn't supported or checked, a medicine action, a care value,
 * a missing advice line, or a gap in the check's own record.
 */
export function onlyShouldLeft(r: FactResult, problems: string[], earlier: Pick<Finding, "id" | "severity">[]): boolean {
  if (r.verdict === "HOLD" || !problems.length || r.findings.some(f => f.severity !== "should" && f.severity !== "tiny")) return false;
  const open = (x: string) => { const id = /^earlier finding (F\d+) is still open$/.exec(x)?.[1]; return !!id && earlier.filter(f => f.id === id).length === 1 && earlier.find(f => f.id === id)!.severity === "should"; };
  return problems.some(x => x === "an open should-fix" || open(x)) && problems.every(x => x === "the verdict is REVISE" || x === "an open should-fix" || open(x));
}

/**
 * May this script go on with what is left (onlyShouldLeft)? Two more things must hold, which one answer can't show (review,
 * 2026-12-29). The round's first reply counts as well as the retry that filled its record: a must-fix, a HOLD, or a claim
 * found false or unsupported there isn't gone because the retry didn't repeat it. And every must-fix of the script's own
 * check was put to a later check and answered as settled the last time: a round asks about 8 findings at most, so one it
 * left out may still be open.
 */
export function mustsSettled(first: FactResult, musts: string[], answers: Settled[][]): boolean {
  if (first.verdict === "HOLD" || first.findings.some(f => f.severity !== "should" && f.severity !== "tiny") || first.claims.some(c => c.result === "conflict" || c.result === "unsupported")) return false;
  return musts.every(id => calledSettled(id, answers));
}
/** Was this finding answered as settled the last time a check was asked about it? `answers` holds each round's, both replies of a round together: one "still open" in the round wins. */
export function calledSettled(id: string, answers: Settled[][]): boolean {
  const last = answers.map(a => a.filter(s => s.finding === id)).filter(a => a.length).at(-1);
  return !!last && last.every(s => s.how === "fixed" || s.how === "no_longer_applies");
}

// Only propose a change to the final calm line of an unapproved long draft.
// The caller must rerun the entire validator and independent medical review.
export function adviceVariants(d: Draft, problems: string[]): Draft[] {
  const scene = d.scenes.find(s => s.care === "advice");
  if (!scene || problems.length !== 1 || !problems[0].startsWith("advice-time " + scene.id + ":")) return [];
  const lines = d.lines?.filter(l => l.scene === scene.id);
  if (!lines || !d.audit || lines[0]?.text !== ADVICE || ![2,3].includes(lines.length) ||
      lines.map(l => l.text).join(" ") !== scene.text) return [];
  const line = lines.at(-1)!;
  const pairs = [["would you like to talk through?", "would you like to talk through with your prescriber?"], ["questions do you have about your digestion and how it fits into the bigger picture of your overall health?", "would you like to ask your prescriber about your digestion and your health at your next appointment together?"], ["plain everyday language.", "plain language."], ["your goals.", "your personal goals."], ["answer questions about ", "answer your questions about "]];
  for (const [from, to] of pairs) {
    if (!line.text.includes(" " + from)) continue;
    const x = structuredClone(d), l = x.lines![d.lines!.indexOf(line)];
    l.text = line.text.replace(" " + from, " " + to);
    x.scenes[d.scenes.indexOf(scene)].text = x.lines!.filter(t => t.scene === scene.id).map(t => t.text).join(" ");
    const delta = to.trim().split(" ").length - from.trim().split(" ").length;
    x.audit!.words += delta;
    x.audit!.counted_words += delta;
    return [x];
  }
  return [];
}

// A reviewer may suggest presentation polish even though the original words are safe.
// Never apply the suggested edit here. Only an unchanged, fully checked draft can proceed.
export function presentationOnly(r: FactResult): boolean {
  const notes = r.findings.filter(f => f.severity !== "tiny");
  return r.verdict === "REVISE" && notes.length > 0 && notes.every(f =>
    f.severity === "should" && /^Optional (rhythm|repetition|style) only$/i.test(f.problem.trim()) &&
    r.claims.some(c => c.text === f.line && ["supported", "question", "no_claim"].includes(c.result))
  );
}

async function script(p: Piece, d: Deps) {
  // a piece with no voice yet will need a paid one: when its slot can't pay for another, it stops before any writer call
  const full = p.state.steps.voice ? undefined : await slotVoiceRefusal(p.state, d);
  if (full) throw new Skip(full);
  const { kind, topic, fix } = p.state, { names, catalogue } = d.supported(), L = d.limits;
  // a word the voice kept getting wrong: the checked script again, with only that word changed, and the whole fact check on it
  const swap = fix.script ? undefined : p.state.voiceSwap;
  const dir = `script/${keyOf([topic, fix.script ?? null, ...(swap ? [swap] : [])])}`;
  // the final checks' one fix is one rewrite and one full recheck, with no more tries. A swapped word gets one more try,
  // which may also change another scene the fact check has a must-fix on
  const rounds = fix.script ? 0 : swap ? 1 : L.scriptFixes;
  const before = (fix.script || swap) && p.has("draft.json") ? p.json<Draft>("draft.json") : undefined;
  if (swap && !p.has(`${dir}/old-findings.json`)) p.write(`${dir}/old-findings.json`, findingsOf(p).map(f => f.id));
  // settled when the script passed the first time, so they aren't asked again
  const old = swap ? new Set(p.json<string[]>(`${dir}/old-findings.json`)) : new Set<string>();
  if (before && !p.has(`${dir}/before.json`)) p.write(`${dir}/before.json`, before);

  let draft = p.has(`${dir}/before.json`) ? p.json<Draft>(`${dir}/before.json`) : undefined;
  // The writer returns the builder format, and the builder's own check (and the kit's, with the voice's pace estimated)
  // runs inside the writer's tries, so a script no legal shot plan can hold never reaches the paid voice. Shorts, and
  // long videos from 2026-12-15
  const builder = L.builder[kind];
  const recent = builder && p.has("recent-in.json") ? p.json<Shots[]>("recent-in.json") : [];
  // a pose on a scene the person guard keeps a person out of becomes a plain look in code, never a rewrite (guardPoses)
  const shape = (x: Draft): Draft => straightAll(builder && !Array.isArray((x as Partial<Draft>).beats) ? guardVessels(guardPoses(draftFromLines(x as unknown as ShortDraft), catalogue.raw), catalogue.raw, kind) : x);
  // a look-only finding of the kit (lib/look.mjs) gets the writer's first try only; after that it never refuses a draft,
  // and the render records it as a warning (the owner, 2026-12-16: a Short posts on time while the look improves)
  const kitBefore = async (x: Draft, look: Look): Promise<string[]> => {
    p.write("script-try.json", scriptFile(p.state.id, kind, x));
    return beforeVoiceProblems(x, L.fps, plansBeforeVoice(x, catalogue.raw, L, recent, kind), async (plan, t) => {
      // the same filter as the build after the voice (builtShots): a plan code refuses never reaches the kit, and what code
      // found is that plan's refusal. So this check can't pass on a plan the build would leave out (2026-12-15 review)
      const local = builtPlanProblems(plan, x, t, catalogue, L, kind).problems;
      if (local.length) return local.join("\n");
      p.write("timing-est.json", t); p.write("shots-est.json", plan);
      return commands.validateFiles(d.exec, p, "script-try.json", "timing-est.json", "shots-est.json", look);
    }, plan => endMoves(plan, catalogue.raw, kind), kind);
  };
  // the voice's free word check (no keys, no cost) runs on every draft try, so the writer fixes words the voice can't say
  // with every scene free to change. The narrow rewrite for the voice below stays as the backstop.
  const wordsFor = (x: Draft) => { p.write("script-try.json", scriptFile(p.state.id, kind, x)); return commands.words(d.exec, p, "script-try.json", x.scenes.map(s => s.id)); };
  // where the advice line isn't in every video, the fact checker says whether the script is about something people take.
  // Its "yes" or "unsure" stands for every later draft: a rewrite can't word its way out of the line
  const asks = !!L.adviceOnItsTurn, takenFile = `${dir}/taken.json`, facts = asks ? factTakenSchema : factSchema;
  // the answer that put the advice line in this script stands for the swapped word too, or the line itself would be refused
  const oldTaken = `script/${keyOf([topic, null])}/taken.json`;
  if (swap && asks && !p.has(takenFile) && p.has(oldTaken) && before?.scenes.some(s => s.care === "advice")) p.write(takenFile, { ...p.json<{ why: string }>(oldTaken), round: -1 });
  // Only drafts of later rounds: a run that goes on after a pause reads its saved tries again from the first round, and an
  // answer given after a draft passed must never refuse that draft (review, 2026-12-28)
  const takenWhy = (now: number) => { const t = asks && p.has(takenFile) ? p.json<{ why: string; round: number }>(takenFile) : undefined; return t && t.round < now ? t.why : undefined; };
  // Freeze the initial comparison across retries. Never steer an existing script fix or voice swap.
  const evidence = `${dir}/retention-v1.json`;
  const selection = () => {
    if (!p.has(evidence)) p.write(evidence, guidance(DATA, kind));
    return p.json<ReturnType<typeof guidance>>(evidence);
  };
  let priorReview: Parameters<typeof reviewPlan>[1];
  let lastOpen: string[] | undefined;
  for (let round = 0; round <= rounds; round++) {
    // later rounds add findings, so each round answers only the ones it was given
    const known = `${dir}/known-${round}.json`;
    // what every check up to a round answered about the earlier findings
    const answers = (upTo: number) => Array.from({ length: Math.max(0, upTo + 1) }, (_, n) => [`${dir}/fact-${n}.json`, `${dir}/fact-${n}-record.json`].filter(f => p.has(f)).flatMap(f => p.json<FactFile>(f).out.settled));
    if (!p.has(known)) p.write(known, priorityFindings(findingsOf(p).filter(f => !old.has(f.id)), FINDINGS_PER_ROUND, id => calledSettled(id, answers(round - 1)) ||
      // a fix round starts from a script that passed: the final checks' own findings come before what its check settled then
      (!!fix.script && findingsOf(p).some(f => f.id === id && f.from.startsWith("script/") && !f.from.startsWith(`${dir}/`)))));
    const earlier = p.json<Finding[]>(known), previous = draft;
    const rules = (x: Draft) => [
      ...scriptProblems(x, kind, names, L, { id: p.state.id, topic, taken: takenWhy(round) }),
      ...earlier.filter(f => x.settled.filter(s => s.finding === f.id).length !== 1).map(f => `finding ${f.id} needs one answer in "settled"`),
      ...(builder ? builderProblems(x, catalogue.raw, L, recent, kind) : []),
    ];
    // a rewording for the voice may change only the listed scenes. In the builder format the writer returns the whole
    // script again, so code keeps every other scene and its lines exactly as they were (2026-12-15: a local batch lost a
    // script after 3 tries to "a rewrite for the voice may only change the words of the listed scenes")
    const write = (job: string, from: Draft | undefined, changes: VoiceChange[], folder: string, extra: (x: Draft) => string[] | Promise<string[]>, later?: (problem: string) => boolean, only?: string[]) => attempts<Draft>(p, d, folder, 2, (last, problems) => ({
      name: "flat-writer", schema: builder ? shortDraftSchema(pictureWorlds(catalogue.raw), pictureSubjects(catalogue.raw), kind, kind === "short" ? picturePoses(catalogue.raw) : []) : draftSchema, tries: 2,
      input: {
        ...(!fix.script && !swap && !from && !last && round === 0 ? { retention_choice: selection() } : {}),
        job, format: builder ? "builder" : "scenes", ...(builder ? { builder_rules: builderRules(L, kind, catalogue.raw) } : {}),
        kind, topic, limits: { ...L[kind], words_in_a_scene: L.sceneWords, hook_words: L.hookWords }, frameworks: FRAMEWORKS, names_the_voice_can_say: names, names_reliable_in_speech: SPOKEN_NAMES, advice_line: ADVICE,
        ...(L.adviceOnItsTurn && !ownHealthTurn(p.state.id) ? { advice_rule: "The advice scene is needed when the topic or script is about a medicine, mentions GLP-1, or has a word such as medicine, drug, dose, shot, pen, pill, capsule, injection or treatment anywhere, whatever it means there, or is about people taking, needing or stopping a medicine, hormone or supplement. Any other script leaves it out." } : {}),
        what_the_pictures_can_show: catalogue.raw, notes_from_earlier_videos: lessonsFor(p, "script").map(l => l.rule),
        findings: earlier, previous_script: builder && (last ?? from) ? linesFromDraft((last ?? from)!) : last ?? from ?? null, problems_to_fix: problems ?? [], voice_changes: changes,
      },
    }), async (x, n) => {
      const found = [...rules(x), ...(await extra(x))];
      // the kit's check runs unless a problem this try must fix is open: a problem a later step also handles (a word the
      // voice can't read) never switches it off (2026-12-15 review: a last try with only such a problem skipped it)
      if (!builder || found.some(f => !later?.(f))) return found;
      return [...found, ...(await kitBefore(x, n === 0 ? "block" : "warn"))];
    }, later, x => (only && from && (builder || swap) ? keepOtherScenes(from, shape(x), only) : shape(x)), undefined,
    // only the small notes or the molecules themselves are left: plain pictures in place of molecules, never new words
    (x, problems) => !swap && !only && problems.length === 1 && problems[0].includes(LABEL_NAMES) ? alignPair(x, problems) : builder && kind === "long" && !swap && problems[0]?.startsWith("advice-time ") ? adviceVariants(x, problems) : (builder && problems.every(y => later?.(y) || NOTE_FAULT.test(y)) ? [false, true].map(all => plainMolecules(x, catalogue.raw, all)).filter((y, i, all) => y !== undefined && (i === 0 || JSON.stringify(y) !== JSON.stringify(all[0]))) as Draft[] : []));

    // what every draft is checked for besides the rules. A swapped word may add no new problem of these
    const more = async (x: Draft) => [...voiceWordProblems(await wordsFor(x)), ...letterTermProblems(x), ...formProblems(x), ...labelNameProblems(x), ...(kind === "short" ? shortWordProblems(x) : []), ...medicineRepeatProblems(x, names), ...spokenNameProblems(x, SPOKEN_NAMES)];
    const flagged = swap ? scenesIn(earlier).filter(id => previous!.scenes.some(s => s.id === id) && !swap.words.some(w => w.scene === id)) : [], listed = swap ? [...new Set([...swap.words.map(w => w.scene), ...flagged])] : [];
    const written = swap ? p.json<Draft>(`${dir}/before.json`) : await write(previous ? "Rewrite the script. Answer every finding in `findings`, and keep everything else that works." : "Write the script.",
      previous, [], `${dir}/draft-${round}`, more, x => x.includes(VOICE_WORD) || x.includes(LETTER_TERM) || x.includes(RISKY_FORM) || x.includes(MEDICINE_AGAIN));

    // the voice's free word check, before the fact check. Any rewording is checked again as part of the full fact check.
    let current = written;
    if (swap) {
      const had = new Set(await more(written));
      current = await write(round ? `${SWAP_JOB} Also answer every finding in \`findings\`, by changing only the listed scenes and the scenes a must-fix finding names.` : SWAP_JOB, written, stuckChanges(swap.words), `${dir}/swap-${round}`,
        async x => [...rewriteProblems(written, x, listed), ...swapProblems(written, x, swap.words), ...(await more(x)).filter(y => !had.has(y))], undefined, listed);
    }
    for (let n = 0; ; n++) {
      p.write("script-try.json", scriptFile(p.state.id, kind, current));
      const changes = await commands.words(d.exec, p, "script-try.json", current.scenes.map(s => s.id));
      if (!changes.length) break;
      if (n >= L.voiceFixes) throw new Skip(`the voice still can't read: ${changes.slice(0, 8).map(c => `"${c.word}" (${c.problem})`).join(", ")}`);
      const before = current;
      current = await write("Reword only the scenes in `voice_changes`, so the voice can read them. Keep exactly the same medical meaning. Change nothing else.",
        before, changes, `${dir}/voice-${round}-${n}`, x => rewriteProblems(before, x, changes.map(c => c.scene)), undefined, changes.map(c => c.scene));
    }
    draft = current;
    // another scene the fact check asked to change doesn't keep its meaning: it is checked in full, like every line. The
    // scene of the stuck word always has to keep it
    const reworded = rewordingsOf(written, current).filter(r => !flagged.includes(r.scene));

    const file = `${dir}/fact-${round}.json`;
    // The writer's eight-item brief does not limit the final independent check.
    const reviewEarlier = cinematicRehearsal(p.state) && p.state.date==="2027-01-03" && p.state.piece==="L98" && round===4 && !swap
      ? [...earlier, ...findingsOf(p).filter(f=>f.severity==="must" && !old.has(f.id) &&
          !earlier.some(x=>x.id===f.id) && !calledSettled(f.id, answers(round-1)))] : earlier;
    if(reviewEarlier.length>200) throw new Skip("Unresolved review findings exceed the record capacity");
    const input = {
      kind, title: current.title, sentence: current.sentence, scenes: current.scenes,
      framework: current.framework, beats: current.beats,
      lines_to_check: [
        ...current.scenes.flatMap(s => [...sentences(s.text), ...s.limits].map(text => ({ scene: s.id, text }))),
        // the on-screen hook text is read on its own, so it's checked on its own too
        ...(current.hook_text ? [{ scene: "hook", text: current.hook_text }] : []),
      ],
      ...(asks ? { taken_question: true, topic: { topic: topic.topic, angle: topic.angle, working_title: topic.working_title, sentence: topic.sentence } } : {}),
      advice_line: ADVICE, earlier_findings: reviewEarlier, reworded_for_the_voice: reworded,
      // so a fix is one the writer can use (2026-12-26: a Short spent its 5 drafts on fixes that named insulin out loud, or
      // made the last line longer than it may be)
      what_the_writer_may_use: { medicine_and_hormone_names_in_spoken_lines: SPOKEN_NAMES, names_on_screen: "hormones and medicine classes can be named in the scene's limits, and a medicine only if the script declares it", ...(kind === "short" ? { last_line_words: `5 to ${LAST_LINE_WORDS}`, all_on_screen_limits_of_a_scene: d.limits.noteSays ?? `${LIMIT_ROWS} lines of about ${LIMIT_ROW} characters` } : {}) },
    };
    if (!p.has(file)) {
      const plan = reviewPlan(input, priorReview);
      const r = await d.agent<FactResult>({ name: "flat-fact-check", schema: facts, input: plan.input });
      p.write(file, plan.merge({ reviewedAt: Date.now(), out: r.out, opened: r.opened, searches: r.searches, ...(r.evidenceDigest ? { evidenceDigests: [r.evidenceDigest] } : {}) }));
    }
    let fact = p.json<FactFile>(file), checked = file;
    let problems = factProblems(current, fact.out, fact.opened, fact.searches, reviewEarlier, reworded);
    // gaps in the checker's own record (empty limits/against, or unchecked claims) go back to the checker, once.
    // The writer can't fill them (third real run, 2026-12-10; S53 on 2026-12-10 left s1/s2 unchecked).
    const gaps = problems.filter(isCheckerGap);
    if (gaps.length && (fact.out.verdict !== "HOLD" || softFactHold(fact.out) || gaps.some(g => /\bis unchecked\b/.test(g)))) {
      checked = `${dir}/fact-${round}-record.json`;
      if (!p.has(checked)) {
        const plan = reviewPlan(input, {input, fact});
        const reply = await d.agent<FactResult>({ name: "flat-fact-check", schema: facts, input: { ...plan.input, your_last_check: fact.out, fix_your_record: gaps } });
        const r = plan.merge({out:reply.out, opened:reply.opened, searches:reply.searches, reviewedAt:Date.now(), evidenceDigests:reply.evidenceDigest?[reply.evidenceDigest]:undefined});
        // pages opened in the first check still count: code saw them open, in the same check of the same script. So do the
        // first check's medicine-action listings: a retry that fills record gaps never clears a sentence the first call
        // listed (2026-12-16 review)
        const listed = [...(Array.isArray(fact.out.medicine_actions) ? fact.out.medicine_actions : []), ...r.out.medicine_actions];
        const medicine_actions = listed.filter((x, i) => listed.findIndex(y => y.where === x.where && bare(y.text) === bare(x.text)) === i);
        const taken = [fact.out.taken, r.out.taken].find(t => t && t.answer !== "no") ?? r.out.taken;
        // Keep the historical union for the complete check, but never certify it for reuse.
        const ownSources = r.searches >= 2 && new Set(reply.opened).size >= 2 && r.out.claims.every(c=>c.sources.every(s=>r.opened.includes(s.url)));
        p.write(checked, { reuse:r.reuse, reviewedAt: ownSources ? r.reviewedAt : undefined, out: { ...r.out, medicine_actions, ...(taken ? { taken } : {}) }, opened: [...new Set([...fact.opened, ...r.opened])], searches: fact.searches + r.searches, evidenceDigests: [...(fact.evidenceDigests ?? []), ...(r.evidenceDigests ?? [])] } satisfies FactFile);
      }
      fact = p.json<FactFile>(checked);
      problems = factProblems(current, fact.out, fact.opened, fact.searches, reviewEarlier, reworded);
    }
    if (asks && fact.out.taken?.answer !== "no") {
      const why = (fact.out.taken?.why ?? "it gave no answer").replace(/\s+/g, " ").slice(0, 300);
      if (!p.has(takenFile)) p.write(takenFile, { why, round });
      if (!current.scenes.some(s => s.care === "advice")) problems.push(`the advice scene is missing. The script is about something people take: ${why}`);
    }
    // after one checker retry, unchecked claims are the checker's failure, not the writer's (S53, 2026-12-10)
    const stillUnchecked = problems.filter(x => /\bis unchecked\b/.test(x));
    if (stillUnchecked.length) throw new Skip(`the fact check left claims unchecked after a retry: ${stillUnchecked.slice(0, 4).join("; ")}`);
    const ranked = [...fact.out.findings].sort((a, b) => ({ must: 0, should: 1, tiny: 2 }[a.severity] - { must: 0, should: 1, tiny: 2 }[b.severity]));
    addFindings(p, checked, ranked.filter((f, i) => i < FINDINGS_PER_ROUND || f.severity === "must"));
    // a must-fix only the round's first reply named isn't lost to the retry that filled its record: the next draft answers it too
    const lost = checked === file ? [] : p.json<FactFile>(file).out.findings.filter(f => f.severity === "must" && !fact.out.findings.some(x => x.severity === "must" && x.line === f.line && x.problem === f.problem));
    addFindings(p, `${file}:first`, lost);
    // a run that goes on after a pause reads its saved rounds again: a must-fix of a later round isn't held against an earlier one
    const yet = (f: Finding) => !f.from.startsWith(`${dir}/fact-`) || parseInt(f.from.slice(`${dir}/fact-`.length), 10) <= round;
    // nor may a round's first reply have held the idea itself, whatever the retry said: that is never only a should-fix
    const held = Array.from({ length: round + 1 }, (_, n) => p.json<FactFile>(`${dir}/fact-${n}.json`).out).some(r => r.verdict === "HOLD" && !softFactHold(r));
    const mustIds = findingsOf(p).filter(f=>f.severity==="must" && !old.has(f.id) && yet(f)).map(f=>f.id);
    if (held) throw new Skip("the fact check stopped it: original safety hold (fact check didn't pass)");
    if (!problems.length && !mustsSettled(p.json<FactFile>(file).out, mustIds, answers(round)))
      problems.push("an earlier medical finding or conflicting claim still requires independent resolution");
    if (!problems.length) {
      p.write("draft.json", current);
      p.write("script.json", scriptFile(p.state.id, kind, current));
      // a script that went on before, now with a word swapped for the voice: the finding it went on with still only warns
      const before = p.has("facts.json") ? p.json<FactFile>("facts.json").went_on : undefined;
      p.write("facts.json", { ...fact, ...(before?.length ? { went_on: before } : {}) } satisfies FactFile);
      return;
    }
    // what code found in the claims goes on the record too, so the next draft has to answer it. Gaps in the checker's own
    // record don't: the writer can't fill them.
    addFindings(p, `${checked}:code`, problems.filter(x => !/^(the verdict|an open|earlier finding)/.test(x) && !isCheckerGap(x)).slice(0, 6).map(problem => ({ line: "whole script", severity: "must" as const, problem, fix: "Fix this, or remove the line." })));
    // HOLD still kills an unsafe or unsalvageable idea. A soft HOLD (only unsupported/unchecked lines, no conflict and
    // no unsafe must-fix) is treated as REVISE so the writer can drop or soften those lines (S21/S33 on 2026-12-10).
    if (fact.out.verdict === "HOLD" && !softFactHold(fact.out)) throw new Skip(`the fact check stopped it: ${problems.slice(0, 4).join("; ")}`);
    const mild = shouldFindings() === "warn" && !held && onlyShouldLeft(fact.out, problems, earlier) &&
      mustsSettled(p.json<FactFile>(file).out, mustIds, answers(round));
    // Never accelerate a record repair or carry forward an unresolved finding.
    const polish = mild && checked === file && presentationOnly(fact.out) &&
      !earlier.some(e => e.severity !== "tiny") && !problems.some(x => x.startsWith("earlier finding "));
    if (mild && (round === rounds || polish)) {
      const still = problems.flatMap(x => /^earlier finding (F\d+) is still open$/.exec(x)?.[1] ?? []);
      const left = findingsOf(p).filter(f => f.severity === "should" && (f.from.startsWith(`${checked}#`) || still.includes(f.id)));
      // the findings themselves stay in the piece's private state, for the owner's message and the next script. The public log gets a count
      p.state.warnings = [...new Set([...(p.state.warnings ?? []), ...left.map(f => `script: should-fix still open after ${polish ? "presentation review" : "the last draft"}: ${f.problem}`.replace(/\s+/g, " ").slice(0, 400))])].slice(0, 60);
      p.save();
      console.error(`[${p.state.piece}] WARN script: goes on with ${left.length} should-level finding(s) after ${polish ? "presentation review" : "the last draft"}`);
      p.write("draft.json", current);
      p.write("script.json", scriptFile(p.state.id, kind, current));
      // the same finding gets a new id in every round, so an older copy of it counts too: every should-level one of the script's own check
      p.write("facts.json", { ...fact, went_on: findingsOf(p).filter(f => f.severity === "should" && f.from.startsWith("script/")).map(f => f.id) } satisfies FactFile);
      return;
    }
    if (round === rounds) throw new Skip(`the fact check didn't pass: ${problems.slice(0, 6).join("; ")}`);
    // 2026-12-15 (the owner): a rewrite that leaves exactly the same open findings (the same lines flagged at the same severity,
    // and the same problems, measured numbers aside) made no progress, so the piece stops here instead of paying for more
    // rounds. It is skipped exactly as when the rounds run out; a round that changed or cleared any finding goes on.
    const open = openFindings([...fact.out.findings, ...lost], problems);
    // Substantive should-level feedback retains the normal revision allowance.
    if (!mild && lastOpen && sameProblems(lastOpen, open)) throw new Skip(`the fact check didn't pass, and the rewrite made no progress (the same open findings twice): ${problems.slice(0, 6).join("; ")}`);
    priorReview = {input, fact};
    lastOpen = open;
  }
}

/**
 * A builder-format rewrite of only the `listed` scenes: every other scene, its lines and its pictures stay exactly as they
 * were in `before`, and a listed scene keeps its limits, care and place. Only its words, its lines, and its cause and action
 * come from the new answer. The key warning and the answers to findings may follow the new words, and the hook text only
 * when scene 1 is one of the listed scenes (it is copied from scene 1).
 */
export function keepOtherScenes(before: Draft, now: Draft, listed: string[]): Draft {
  // the plain format has no lines: the same, scene by scene
  if (!before.lines?.length && !now.lines?.length) return { ...before, hook_text: listed.includes(before.scenes[0]?.id ?? "") ? now.hook_text : before.hook_text, key_warning: now.key_warning, settled: now.settled,
    scenes: before.scenes.map(s => { const n = listed.includes(s.id) ? now.scenes.find(x => x.id === s.id) : undefined; return n ? { ...s, text: n.text, cause: n.cause, ...(n.action ? { action: n.action } : {}) } : s; }) };
  if (!before.lines?.length || !now.lines?.length) return now;
  const fresh = (id: string) => (listed.includes(id) ? now.scenes.find(s => s.id === id) : undefined);
  const scenes = before.scenes.map(s => { const n = fresh(s.id); return n ? { ...s, text: n.text, cause: n.cause, ...(n.action ? { action: n.action } : {}) } : s; });
  const lines = before.scenes.flatMap(s => ((fresh(s.id) ? now.lines! : before.lines!).filter(l => l.scene === s.id))).map((l, i) => ({ ...l, n: i + 1 }));
  return { ...before, hook_text: listed.includes(before.scenes[0]?.id ?? "") ? now.hook_text : before.hook_text, key_warning: now.key_warning, settled: now.settled, scenes, lines, audit: { ...(now.audit ?? before.audit!), sentences: lines.length, scenes: scenes.length } };
}

/** The advice shot's shortest and longest length in a Short, in seconds: the kit's own (catalogue.json, parts.advice.shortSeconds; the builder's self-test keeps them equal). */
export const ADVICE_SECONDS = [4.1, 6.5] as const;
/** The builder format's numbers, for the writer up front, from the same constants the checks use. */
/**
 * The advice scene's rule, said the same way as the writer's prompt and adviceSay: the advice line, then about 18 to 20
 * calm words that code cuts onto a picture of their own. `rest` is that calm shot's length: ADVICE_REST for a Short, the
 * wide frame's own (adviceRest) for a long video. Review 13: the long rules said "one calm sentence of 10 to 12 words",
 * from before the advice split; the check (adviceWindow on the long fixture) needs 14 to 27 calm words there.
 */
const adviceScene = (rest: readonly [number, number]) => `the advice line first, word for word, then about ${ADVICE_CALM_WORDS[0]} to ${ADVICE_CALM_WORDS[1]} calm words in one or two sentences about what your prescriber can do for you (no dose, and no advice to start, stop or change a medicine), about 7 to 9 s of scene at the usual pace. Code cuts the advice shot (${(ADVICE_SECONDS[0] + ADVICE_MARGIN).toFixed(2)} to ${ADVICE_SECONDS[1]} s) at a word start and shows the rest of the calm words on their own picture (${rest[0]} to ${rest[1]} s), at the fastest and the slowest read the voice may give. Give each calm sentence its pictures by the usual rules, never in consult or space`;
// Leave a small margin at both accepted voice speeds, including after evidence revisions.
// This is drafting guidance only. Every draft must still pass the measured pace sweeps.
export function longDraftTarget(L: Limits): [number, number] {
  const [slow, fast] = voiceGate();
  const [floor, ceiling] = L.long.words;
  const [min, max] = L.long.seconds;
  const low = Math.max(floor, Math.ceil((min + 20) * fast / 60));
  const high = Math.min(ceiling, Math.floor((max - 20) * slow / 60));
  return low <= high ? [low, Math.min(low + 120, high)] : [floor, ceiling];
}

export const builderRules = (L: Limits, kind: Kind = "short", raw?: unknown) => kind === "long" ? {
  line_words_most: LINE_WORDS, pictures_for_a_line: `1 to 3, in different worlds; 2 or more when the line has ${twoPictures(kind)} words or more`,
  worlds_least: LONG_WORLDS_LEAST, worlds_in_a_row: "a line never uses a world that either of the two lines before it uses",
  advice_scene: adviceScene(adviceRest(raw, "long")) + " Use one open question after the disclaimer, with no factual premise about what a clinician can do. Keep adjacent scenes free of personal advice or repeated consultation instructions. Prefer 20 calm words with short words near the cut. Word count alone cannot guarantee a cut at a word start across all voice speeds.",
  scene_shortest: "a shot lasts 2.2 to 5.5 s, so a scene has 10 words or more, or 8 or fewer when neither it nor the scene before has limits, to stay on that scene's shot; inside a scene a sentence under 10 words shares its shot with the sentence beside it, and the two together stay under about 15 words",
  new_limits_scene: "a scene whose limits differ from the scene before lasts at least 2.65 s: 10 words or more", warning_scene: "3.45 s or more: 13 words or more", urgent_scene: "4.25 s or more: 16 words or more",
  last_scene: `one line of 10 to ${LONG_LAST_LINE_WORDS} words, with no limits, whose first picture has one of these subjects: ${LONG_REWARD_SUBJECTS.join(", ")}`,
  pace: `A long video lasts ${L.long.seconds[0]} to ${L.long.seconds[1]} s. Aim for ${longDraftTarget(L).join(" to ")} words even after revisions. Check both ${voiceGate().join(" and ")} words per minute. Keep a margin for changes. Add only useful evidence-backed explanation, never filler, repeated analogies or unsupported claims. Preserve the answer, rehooks and safety qualifications.`,
} : ({
  line_words_most: LINE_WORDS, pictures_for_a_line: `1 to 3, in different worlds; 2 or more when the line has ${TWO_PICTURES} words or more`,
  worlds_least: WORLDS_LEAST, advice_scene: adviceScene(ADVICE_REST),
  new_limits_scene: "a scene whose limits differ from the scene before lasts at least 2.65 s: 11 words or more", warning_scene: `3.45 to ${WARNING_MOST} s: 14 to 21 words (it is one shot, and the picture needs something new every few seconds)`, urgent_scene: `4.25 s or more: 17 words or more, with its action said last (at most ${URGENT_AFTER_ACTION} s from the action's first word to the next scene: nothing new shows after it)`,
  word_minimums: `a minimum counts words of the usual length, and one or two words over it is enough. Reach it by saying one more true thing, never with small filler words: the voice reads a script of very short words too fast (it needs ${SHORT_WORDS_LEAST} letters or more a spoken word, where a letter name or a digit is a word of its own)`,
  last_scene: `one line of 5 to ${LAST_LINE_WORDS} short words, with no limits, whose first picture has a subject. The picture can't change during it, so with its pause it must be over in about ${END_LINE_SECONDS} s`, pace: `natural narration, about 3.2 words a second. Finish the story without padding or rushing. The shared Short delivery ceiling is ${L.short.seconds[1]} s, never a target`,
});

/**
 * The kit's refusal of a plan built with estimated word times, as problems the writer can fix: each names what to change
 * in the script, and which line a shot shows. The kit's messages never hold the script's words.
 */
/**
 * The check before the paid voice: the kit's real validator on plans built from estimated word times, at each read of
 * the script's own pace band (READS: the usual pace, then the fastest and the slowest read the voice step's speed gate
 * accepts, with the advice scene at its own stray on top of each read (SCENE_STRAY), the last line at 1.22 at the slow
 * read (SCENE_SLOW), and at the fast read the pause before a warning or urgent scene at its shortest (readTiming)), one
 * after another and never side by side.
 * At each read the kit sees the first BEFORE_PLANS plans of the same list the build after the voice uses. A read with no
 * plan, or none the kit accepts, sends its reason to the writer, in the writer's terms. There is no grace: every read is
 * one the voice can deliver, so a refusal at any of them stands (paceBand has the evidence).
 */
/** The plans the check before the voice tries (kitBefore): the build's, with the advice scene cut, never the one-shot alternative the build after the voice adds. */
export const plansBeforeVoice = (x: Draft, raw: unknown, L: Limits, recent: Shots[] = [], kind: Kind = "short") => (t: Timing) => builderPlans(x, t, raw, L, recent, { before: true, kind });
/**
 * How far short the limit texts' reading time is in these writer lines, in seconds, when every line is about a limit
 * text's reading time (kitToWriter's "limits" lines); otherwise undefined.
 */
export function limitShortfall(lines: string[]): number | undefined {
  const short = lines.map(x => /is fully bright for ([\d.]+) s, and reading it needs ([\d.]+) s\./.exec(x)).map(m => (m ? Number(m[2]) - Number(m[1]) : undefined));
  return lines.length && short.every(v => v !== undefined) ? short.reduce((a, b) => a! + b!, 0) : undefined;
}
export async function beforeVoiceProblems(x: Draft, fps: number, plansOf: (t: Timing) => { plans: { shots: Shots }[]; problems: string[] }, validate: (plan: Shots, t: Timing, read: Read) => Promise<string>, others: (plan: Shots) => Shots[] = () => [], kind: Kind = "short"): Promise<string[]> {
  const band = paceBand(x, fps);
  // A limit text that is short of reading time at one read is shorter still at a faster one, so a fix sized at the first
  // read can miss at the next by a frame (2026-12-20: two writer fixes, then a miss of one frame at the fast read). When a
  // read is refused only for that, the other reads are checked too, and the writer gets the read where it is furthest short.
  let worst: { lines: string[]; short: number } | undefined;
  for (const read of READS) {
    const paces = readPaces(x, read, fps, band), timing = readTiming(x, read, fps, band), built = plansOf(timing), start = KIT_BEFORE[read];
    if (!built.plans.length) return (built.problems.length ? built.problems : ["no shot plan can be built"]).map(why => `${start}the builder: ${why}`);
    let first: string[] = [], ends = 0, passed = false;
    plans: for (const plan of built.plans.slice(0, BEFORE_PLANS)) {
      const said = await validate(plan.shots, timing, read);
      if (!said) { passed = true; break; }
      // only the end of the video stands still: the last shot's other camera moves, as the build after the voice tries them
      if (endOnly(said, timing.duration) && ends++ < END_PLANS) for (const other of others(plan.shots)) if (!(await validate(other, timing, read))) { passed = true; break plans; }
      if (!first.length) first = kitToWriter(said, x, plan.shots, timing.duration, { read, scale: band[read], paces, timing, kind });
    }
    if (passed) continue;
    const lines = first.length ? first : [`${start}no shot plan passed`], short = limitShortfall(lines);
    if (short === undefined) return worst ? worst.lines : lines;
    if (!worst || short > worst.short) worst = { lines, short };
  }
  return worst ? worst.lines : [];
}
/** The kit refused a plan only because nothing changes in the last seconds of the video: the one refusal another camera move for the last shot can answer. */
export function endOnly(said: string, duration: number): boolean {
  const lines = said.split("\n").map(x => x.replace(/^PROBLEM /, "").trim()).filter(x => x && !/^\d+ problems$/.test(x) && !/^FAILED /.test(x));
  return lines.length > 0 && lines.every(x => { const m = /^change: nothing useful changes from [\d.]+ to ([\d.]+) s/.exec(x); return !!m && Number(m[1]) > duration - 0.5; });
}

/**
 * How long a Short's last line may last, from its first word to the end of the video, and the words that always fit.
 * The kit wants a change at least every 2 s. During the last line the only one is the last shot's camera move, which
 * counts about 0.6 s after the line starts, and the video's end counts 0.13 s before its last frame: 2.73 s was refused
 * by one frame and 2.54 s passed. Longer lines pass only when a second move happens to count.
 */
export const END_LINE_SECONDS = 2.6, LAST_LINE_WORDS = 8;
/** A refusal before the voice that molecule pictures can cause: they touch, or their "not to scale" note crowds the limits */
export const NOTE_FAULT = /^the visuals kit, with the voice's pace estimated[^:]*: (?:molecule-overlap: |scale-note: |limits(?: \w+)?: .*on-screen limit)/;
/** How a refusal before the voice starts, by the read of the estimated word times. */
export const KIT_BEFORE: Record<Read, string> = {
  usual: "the visuals kit, with the voice's pace estimated: ",
  fast: "the visuals kit, with the voice's pace estimated and the fastest read the voice step accepts: ",
  slow: "the visuals kit, with the voice's pace estimated and the slowest read the voice step accepts: ",
};
/**
 * The box for a Short's on-screen limits: 4 lines (film.js), and a drawing's own note, such as "Simplified illustration, not
 * to scale", takes one of them. So 3 are always free. A line holds about 36 characters.
 */
export const LIMIT_ROWS = 3, LIMIT_ROW = 36;
/** Why a scene's limits are too long for the box, or undefined when they fit it for sure. */
export function limitsSay(scene: string, limits: string[], read = ""): string | undefined {
  const rows = limits.map(l => Math.ceil(l.length / LIMIT_ROW)), all = rows.reduce((a, b) => a + b, 0);
  return all <= LIMIT_ROWS ? undefined : `limits ${scene}: ${read}its on-screen limits don't fit. Together they need about ${all} lines, and ${LIMIT_ROWS} always fit, with about ${LIMIT_ROW} characters in a line (${limits.map((l, i) => `"${l}" has ${l.length} characters, so ${rows[i]} ${rows[i] === 1 ? "line" : "lines"}`).join("; ")}). Say the same in fewer words, or say one of them out loud instead, and never drop who was studied, what it was compared with, how long it lasted, or that a result is an average or a secondary one`;
}
/**
 * `scale` is the read's pace for the whole script, and `paces` each scene's pace at that read when they differ (readPaces:
 * the advice scene at its stray on top of the read, SCENE_STRAY, and at the slow read the last line at SCENE_SLOW). A message's word counts use the pace its
 * scene was really timed at (2026-12-16 review: they used the band's slow read for the last line too).
 */
export function kitToWriter(said: string, d: Draft, s: Shots, duration: number, o: { read?: Read; scale?: number; paces?: number[]; timing?: Timing; kind?: Kind } = {}): string[] {
  const lines = shotLines(d, s), last = d.scenes.at(-1)?.id ?? "", scale = o.scale ?? 1, which: Read = o.read ?? "usual";
  /** about how long one more spoken word lasts in this scene, at the pace it was timed at */
  const perIn = (id: string | undefined) => { const i = d.scenes.findIndex(c => c.id === id); return wordSeconds(i >= 0 && o.paces?.[i] !== undefined ? o.paces[i] : scale); };
  const where = (x: string) => { const ids = [...x.matchAll(/\bshot ([a-z][a-z0-9]{0,11})\b/g)].map(m => m[1]).filter(id => lines[id] !== undefined); return ids.length ? ` (${[...new Set(ids)].map(id => `shot ${id} shows line ${lines[id]}`).join(", ")})` : ""; };
  const read = which === "fast" ? "at a fast read " : which === "slow" ? "at a slow read " : "";
  const advice = d.scenes.find(c => c.care === "advice")?.id ?? "the advice scene";
  // a limit text is named by the second it comes in ("limit2.566"): the scene that starts then, or the last one before it
  const limitScene = (at: number) => o.timing?.scenes.filter(c => (d.scenes.find(x => x.id === c.id)?.limits ?? []).length && c.words[0]?.start <= at + 0.75).at(-1)?.id;
  // A warning or urgent scene that brings new limits while the scene before has others: the kit changes the limits between
  // the two scenes' captions, and at a fast read the cause isn't whole and bright before its first caption (2026-12-15: the
  // confirming writer batch lost 3 tries to "cause-first" as the kit words it; with the limits of the scene before, or
  // none, the same two scripts passed)
  const newLimits = (shot: string) => {
    const i = d.scenes.findIndex(c => c.id === s.shots.find(y => y.id === shot)?.scene), now = d.scenes[i]?.limits ?? [], was = d.scenes[i - 1]?.limits ?? [];
    return i > 0 && now.length && was.length && JSON.stringify(now) !== JSON.stringify(was) ? d.scenes[i] : undefined;
  };
  // A warning or urgent scene straight after another safety scene: the change between two safety shots stays gentle, so at
  // a fast read the second one's cause or sign isn't whole before its first caption (2026-12-15: a long plan passed every
  // frame at the usual and the slow pace and failed this by 3 frames at the fast one; with one calm scene between, it passed).
  // Long videos only: a Short's writer gets the kit's own lines, as on main (review 13)
  const afterSafety = (shot: string) => { if (o.kind !== "long") return undefined; const i = d.scenes.findIndex(c => c.id === s.shots.find(y => y.id === shot)?.scene); return i > 0 && ["warning", "urgent", "advice"].includes(d.scenes[i - 1].care) ? d.scenes[i] : undefined; };
  const firstShots = [...said.matchAll(/cause-first: shot ([a-z][a-z0-9]{0,11}): a caption shows without its whole/g)].map(m => m[1]);
  const causeShots = new Set([...firstShots.filter(newLimits), ...firstShots.filter(afterSafety), ...firstShots.filter(afterSafety).map(id => s.shots[s.shots.findIndex(y => y.id === id) - 1]?.id ?? "")]);
  const out = said.split("\n").map(x => x.replace(/^PROBLEM /, "").trim()).filter(x => x && !/^\d+ problems$/.test(x) && !/^FAILED /.test(x))
    .filter(x => { const m = /^pop: shot ([a-z][a-z0-9]{0,11}) props\.(cause|sign):/.exec(x); return !(m && causeShots.has(m[1])); }).map(x => {
    const cause = /^cause-first: shot ([a-z][a-z0-9]{0,11}): a caption shows without its whole (cause|sign)/.exec(x), scene = cause && newLimits(cause[1]), near = cause && !scene && afterSafety(cause[1]);
    if (cause && near) return `safety-gap ${near.id}: ${read}this ${near.care} scene comes straight after another warning, urgent or advice scene, so its ${cause[2]} can't be whole on screen before its first words${where(x)}. Put one calm scene (care none) between the two scenes`;
    if (cause && scene) return `limits ${scene.id}: ${read}this ${scene.care === "urgent" ? "urgent" : "warning"} scene brings new on-screen limits while the scene before it has other limits, so its ${cause[2]} can't be whole on screen before its first words${where(x)}. Give ${scene.id} exactly the same limits as the scene before it (one list that fits both), or give ${scene.id} no limits and say what its limit says in the spoken line`;
    if (/^shot a (title|text): leaves out/.test(x)) return `hook_text: ${x.replace(/^shot a (title|text): /, "")}. hook_text shows alone on screen, so it must hold its sentence's condition (start it at the sentence's first word) and any "not" beside it. If that takes too many words, reword line 1 so its condition comes first and is short ("After meals, ..."), and keep line 1 two or three words longer than hook_text`;
    const title = /^read-time: shot a props\.(?:title|text): fully bright for ([\d.]+) s, needs ([\d.]+) s/.exec(x);
    if (title) { const more = Math.max(1, Math.ceil((Number(title[2]) - Number(title[1])) / perIn(d.scenes[0]?.id))) + 1; return `hook_text: ${read}it is fully bright for ${title[1]} s, and reading it needs ${title[2]} s${where(x)}. Make line 1 about ${more} words longer, or hook_text shorter. Keep its condition ("After meals") and any "not" in it either way`; }
    // the kit only says "don't fit", so a writer had to guess what was too long (2026-12-26: a Short's 3 tries, and another's
    // first). When the scene's limits need more lines than the box has for sure, the message says so, once for each scene
    const tight = /^text-fits: shot ([a-z][a-z0-9]{0,11}): its words or limits don't fit/.exec(x), noted = tight && d.scenes.find(c => c.id === s.shots.find(y => y.id === tight[1])?.scene);
    if (tight && noted && o.kind !== "long") { const say = limitsSay(noted.id, noted.limits, read); if (say) return say; }
    if (/^loop: something extra is on the last frame/.test(x)) return `limits ${last}: the last scene's limits would still be on the last frame, and the last frame must match the first so the video loops. Leave the last scene without limits: say what matters out loud, or in an earlier scene`;
    if (/^frame0: no large subject/.test(x)) return `line 1: the first frame needs one large subject, and here it is too small beside the hook text. Use a hook_text of 4 words or fewer, or give line 1 a first picture that fills the frame: a body world its scene names with no subject, or one organ or object in space`;
    if (/^reward: /.test(x) && o.kind === "long") return `${x}${where(x)}. In a long video the last line's first picture has one of the subjects that fill the wide frame (${LONG_REWARD_SUBJECTS.join(", ")}). If it has one already, leave the subject out of the other shot this names`;
    if (/^reward: /.test(x)) return `${x}${where(x)}. Give the last line's first picture one subject that can fill the frame (an organ in organ-space, or one object in space), and leave the subject out of the other shot it names`;
    const end = /^change: nothing useful changes from [\d.]+ to ([\d.]+) s/.exec(x);
    if (end && Number(end[1]) > duration - 0.5) {
      // The last line is one shot, and captions don't count as a change: the only change in it is the camera's one move as
      // it starts, so the line, with the pause after it, must be over within about END_LINE_SECONDS (2026-12-15: the kit's
      // own list of changes, read on 4 refused scripts. "End with a short phrase after a comma" changed nothing)
      const from = o.timing?.scenes.at(-1)?.words[0]?.start, lasts = from === undefined ? 0 : duration - from, n = (d.scenes.at(-1)?.text ?? "").split(/\s+/).filter(Boolean).length, fewer = Math.max(1, Math.ceil((lasts - END_LINE_SECONDS) / perIn(last)));
      return `last line: ${read}the end of the video would hold still for more than 2 s. The last line is one shot, and the picture can't change during it${lasts ? `, so at ${lasts.toFixed(2)} s it is too long` : ""}. Make the last line ${lasts ? `about ${fewer} ${fewer === 1 ? "word" : "words"} shorter (it has ${n})` : "shorter"}: ${LAST_LINE_WORDS} short words or fewer always fit`;
    }
    // the advice line needs its time fully bright. Since 2026-12-16 the builder cuts the advice shot at the first word at
    // least ADVICE_MARGIN past the part's shortest length (adviceCut), whatever the pace, so more calm words don't move the
    // cut: what is short is what the change from the scene before takes of the shot
    const bright = /^advice: fully bright for only ([\d.]+) s, and it needs ([\d.]+) s/.exec(x);
    if (bright) {
      const start = `advice ${advice}: ${read}the advice line is fully bright on screen for ${bright[1]} s, and it needs ${bright[2]} s before the next shot`;
      const times = o.timing && shotTimes(s, o.timing), k = s.shots.findIndex(z => z.part === "advice"), shot = times?.[k], cutIn = k >= 0 && s.shots[k + 1]?.scene === s.shots[k].scene;
      if (!o.timing || !shot) return `${start}. ${ADVICE_SAY}`;
      const taken = shot.end - shot.start - Number(bright[1]);
      // one shot at this pace: the scene is too short to cut, so more calm words lengthen the shot, and past about 6 s the
      // builder cuts it in two. The window: the shot's bright time and what the change takes at the fast read, up to the
      // longest two-shot scene at the slow read
      if (!cutIn) return `${start}. At this pace the advice scene is one shot of ${(shot.end - shot.start).toFixed(2)} s, and the change from the scene before takes ${taken.toFixed(2)} s of it. ${windowSay(adviceWindow(d, o.timing.fps, Math.max(ADVICE_SECONDS[0] + ADVICE_MARGIN, Number(bright[2]) + taken), ADVICE_SECONDS[1])!, "the calm words after the advice line")}`;
      return `${start}. The advice shot lasts ${(shot.end - shot.start).toFixed(2)} s, up to where its calm words begin, and the change from the scene before takes ${taken.toFixed(2)} s of it. Change the scene before the advice scene: a warning or urgent scene straight before it takes longest, so put a calm scene between them`;
    }
    // the finished video's colour check, which the kit's check now runs on the frames it reads (2026-12-16: a Short of only
    // cool places passed every frame and was refused there): the writer is told which pictures carry an accent colour
    if (/^film-colours: /.test(x)) return `colours: the whole video would be one colour, the ink-teal and blue, and the finished video's colour check needs a second colour for a few seconds. Give two or three lines, for longer, one of these pictures in a warmer colour (a world with that subject): ${ACCENT_PICTURES.join(", ")}`;
    // an on-screen limit text needs time to be read: fewer words in it, or more spoken words while it shows
    const limit = /^read-time: shot - limit([\d.]+): fully bright for ([\d.]+) s, needs ([\d.]+) s/.exec(x);
    if (limit) { const short = Number(limit[3]) - Number(limit[2]), sc = limitScene(Number(limit[1])), more = Math.max(1, Math.ceil(short / perIn(sc))), fewer = Math.max(1, Math.ceil(short / READ_TIME.limitPerWord - 1e-9)); return `limits${sc ? ` ${sc}` : ""}: ${read}the on-screen limit text that comes in at ${Number(limit[1]).toFixed(1)} s is fully bright for ${limit[2]} s, and reading it needs ${limit[3]} s. Make that limit text about ${fewer} ${fewer === 1 ? "word" : "words"} shorter, or give the scenes that carry it about ${more} more spoken ${more === 1 ? "word" : "words"}`; }
    return `${x}${where(x)}`;
  });
  return [...new Set(out)].slice(0, 8).map(x => `${KIT_BEFORE[which]}${x}`);
}

/** What is still open after a fact check, for the no-progress stop: each finding a fix must answer, by its line and severity, and every problem code found. */
export const openFindings = (findings: { severity: string; line: string }[], problems: string[]) =>
  [...findings.filter(f => f.severity !== "tiny").map(f => `${f.severity}-fix on "${f.line.trim().toLowerCase()}"`), ...problems];

// ---------- shots ----------

/** When each shot is on screen, worked out from the script's words. */
export function shotTimes(s: Shots, t: Timing): { id: string; scene: string; start: number; end: number }[] {
  const starts = s.shots.map((x, i) => (i === 0 ? 0 : t.scenes.find(c => c.id === x.scene)?.words[x.at]?.start ?? NaN));
  return s.shots.map((x, i) => ({ id: x.id, scene: x.scene, start: starts[i], end: starts[i + 1] ?? t.duration }));
}

/** Every name in the catalogue's lists, such as its parts and settings. The lists themselves can change. */
const catalogueNames = (raw: unknown) => new Set(Object.values(raw as object).flatMap(x => (x && typeof x === "object" && !Array.isArray(x) ? Object.keys(x) : [])));

/** Catalogue names used in recent videos, with how many of them used each one. None of their words are kept. */
export function recentChoices(recent: Shots[], raw: unknown): Record<string, number> {
  const names = catalogueNames(raw), out: Record<string, number> = {};
  for (const { format: _f, peak: _p, rehook: _r, shots: list, ...choices } of recent) {
    for (const n of new Set([...stringsIn(Object.values(choices)), ...list.flatMap(x => [x.part, ...stringsIn(Object.values(x.props))])])) if (names.has(n)) out[n] = (out[n] ?? 0) + 1;
  }
  return out;
}

/** What a prop may say without using the scene's words: the catalogue's names, its choices for props, its fixed labels and camera moves. */
function catalogueWords(raw: any): Set<string> {
  const names = (v: unknown): string[] => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [...(Array.isArray(v) ? [] : [k]), ...names(x)]) : []);
  return new Set([...names(raw), ...stringsIn(Object.values(raw.parts ?? {}).map((x: any) => x?.props)), ...stringsIn(raw.fixedLabels), ...stringsIn(raw.cameras)]);
}
const stringsIn = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [...(Array.isArray(v) ? [] : [k]), ...stringsIn(x)]) : []);

/** The shortest a part may last, in seconds, from the catalogue (Shorts use shortSeconds), or 0 when it doesn't say. */
export function partLeast(raw: unknown, part: string, kind: VideoKind): number {
  const p = (raw as { parts?: Record<string, { seconds?: number[]; shortSeconds?: number[] }> } | null)?.parts?.[part];
  return (kind === "short" ? p?.shortSeconds ?? p?.seconds : p?.seconds)?.[0] ?? 0;
}

/** The longest a part may last, in seconds, from the catalogue (Shorts use shortSeconds), or Infinity when it doesn't say. */
export function partMost(raw: unknown, part: string, kind: VideoKind): number {
  const p = (raw as { parts?: Record<string, { seconds?: number[]; shortSeconds?: number[] }> } | null)?.parts?.[part];
  return (kind === "short" ? p?.shortSeconds ?? p?.seconds : p?.seconds)?.[1] ?? Infinity;
}

/** The planner can only choose: every text it uses must be in the catalogue, or word for word from its own scene. */
export function shotProblems(s: Shots, d: Draft, t: Timing, catalogue: Catalogue, format: string): string[] {
  const out: string[] = [], known = catalogueWords(catalogue.raw);
  // other choices can only be catalogue names. The kit decides which fields there are, and what each may be.
  const { format: _f, peak: _p, rehook: _r, shots: _s, ...choices } = s, names = catalogueNames(catalogue.raw);
  if (Object.values(choices).some(v => typeof v !== "string" || !names.has(v))) out.push("choices_json has something that isn't a name from the catalogue");
  if (new Set(s.shots.map(x => x.id)).size !== s.shots.length || s.shots.some(x => !/^[a-z][a-z0-9]{0,11}$/.test(x.id))) out.push("shot ids must be different, short and lower case");
  for (const x of s.shots) {
    const scene = d.scenes.find(c => c.id === x.scene), part = catalogue.parts.find(c => c.name === x.part);
    if (!scene) { out.push(`shot ${x.id}: there's no such scene`); continue; }
    if (!part?.formats.includes(format)) out.push(`shot ${x.id}: the catalogue doesn't have this part for ${format}`);
    for (const text of stringsIn(x.props)) {
      if (known.has(text)) continue;
      if (plainProblems("", text).length || !text.trim() || ![scene.text, ...scene.limits].some(line => ` ${bare(line)} `.includes(` ${bare(text)} `))) out.push(`shot ${x.id}: "props" has text that isn't in the catalogue or this scene`);
    }
  }
  const times = shotTimes(s, t);
  // the kit's length limits for each part, and its rule that a scene's first shot starts at its first word (plan.mjs): a
  // plan that breaks them is refused there, so they're caught here too, where code can repair it, and a repair can never
  // make them worse (2026-12-09, real run 8: S23's advice shot lasted 2.8 s against its 4.1 s; the local long run's repair
  // dropped a scene's first shot, which left a reveal at 5.6 s against 5 s)
  const kindOf = format === "16:9" ? "long" : "short";
  times.forEach((x, i) => {
    const shot = s.shots[i], len = x.end - x.start, fore = shot.props?.foreshadow === true;
    const normalMin = partLeast(catalogue.raw, shot.part, kindOf);
    const least = fore ? FORESHADOW_SECONDS[0] : i === 0 && s.shots[1]?.props?.foreshadow === true ? Math.min(1, normalMin) : normalMin;
    const most = fore ? FORESHADOW_SECONDS[1] : partMost(catalogue.raw, shot.part, kindOf);
    if (i > 0 && times[i - 1].scene !== x.scene && shot.at !== 0) out.push(`shot ${x.id}: the first shot in a scene must start at its first word`);
    if (len < least - 1e-6) out.push(`shot ${x.id}: ${shot.part} lasts ${len.toFixed(1)} s, less than its shortest ${least} s`);
    if (len > most + 1e-6) out.push(`shot ${x.id}: ${shot.part} lasts ${len.toFixed(1)} s, more than its longest ${most} s`);
  });
  // only that the word exists. The kit's validator decides whether it's a good place for the peak.
  if (!t.scenes.find(c => c.id === s.peak?.scene)?.words[s.peak.at]) out.push("the peak isn't on a spoken word");
  else out.push(...peakPlaceProblems(s.peak, d, t));
  if (times.some((x, i) => !(x.end > x.start) || (i > 0 && !(x.start > times[i - 1].start)))) out.push("the shots aren't in time order, or one starts on a word that doesn't exist");
  // the kit's rule (round 7, 2026-12-08): a shot that brings new limits lasts at least NEW_LIMITS_SECONDS.alone, or
  // .beforeMore when the next shot brings other limits again, because they come in after the scene before has been said,
  // and before this place shows. Quick foreshadow shots are left out.
  const limitsOf = (id: string) => JSON.stringify(d.scenes.find(c => c.id === id)?.limits ?? []);
  for (const [i, x] of times.entries()) {
    if (i === 0 || s.shots[i].props?.foreshadow === true || limitsOf(x.scene) === "[]" || limitsOf(x.scene) === limitsOf(times[i - 1].scene)) continue;
    const next = times[i + 1], need = next && limitsOf(next.scene) !== "[]" && limitsOf(next.scene) !== limitsOf(x.scene) ? NEW_LIMITS_SECONDS.beforeMore : NEW_LIMITS_SECONDS.alone;
    if (x.end - x.start < need - 1e-6) out.push(`shot ${x.id} brings new limits, so it needs at least ${need} s on screen, not ${(x.end - x.start).toFixed(2)} s`);
  }
  // a subject never sits in a world made of its own smaller parts (the kit's OWN_PARTS, round 7)
  for (const x of s.shots) {
    const subject = x.props?.subject, world = x.props?.world;
    if (typeof subject === "string" && typeof world === "string" && OWN_PARTS[subject]?.includes(world)) out.push(`shot ${x.id}: '${world}' is made of smaller parts of the ${subject}, so the ${subject} can't be shown in it. Choose another world`);
  }
  return [...new Set(out)];
}
/** The shortest shot that brings new limits, in seconds (kit round 7): alone, and when the next shot brings other limits. */
export const NEW_LIMITS_SECONDS = { alone: 2.0, beforeMore: 2.4 } as const;
/** A quick foreshadow shot's shortest and longest time on screen, in seconds. */
export const FORESHADOW_SECONDS = [0.6, 1.2] as const;
/**
 * A copy of the kit's reading-time and advice rules (READ_TIME, ADVICE_BRIGHT and readNeed in src/flat/kit/lib/checks.mjs).
 * The self-test compares them with the kit's, so the planner is told exactly what the kit measures.
 */
export const READ_TIME = { base: 0.15, perWord: 0.23, least: 1, most: 5, limitLeast: 2, limitPerWord: 0.24 } as const;
export const ADVICE_BRIGHT = 3.5;
export const readNeed = (words: number, limit = false) => (limit ? Math.max(READ_TIME.limitLeast, READ_TIME.limitPerWord * words) : Math.min(READ_TIME.most, Math.max(READ_TIME.least, READ_TIME.base + READ_TIME.perWord * words)));

/**
 * The rules the shot checks enforce, for the planner up front (2026-12-15: 9 of 16 pieces on 2026-12-13 and 2026-12-14 were
 * skipped at shots after 4 Claude calls each, mostly on part lengths and reading time the planner was never told). Every
 * number comes from the same constants and functions as shotProblems, editProblems and the kit's checks, and the scene
 * times are worked out from the voice's own word times, so the planner doesn't have to.
 */
export function shotRules(d: Draft, t: Timing, raw: unknown, kind: VideoKind, L: Limits) {
  const format = L[kind].format, parts = (raw as { parts?: Record<string, { formats?: string[] }> } | null)?.parts ?? {};
  const limitsOf = (i: number) => JSON.stringify(d.scenes[i]?.limits ?? []);
  const r2 = (x: number | undefined) => (typeof x === "number" ? Math.round(x * 100) / 100 : null);
  return {
    part_seconds_on_screen: Object.fromEntries(Object.entries(parts).filter(([, v]) => v?.formats?.includes(format)).map(([name]) => [name, [partLeast(raw, name, kind), partMost(raw, name, kind)]])),
    foreshadow_seconds: FORESHADOW_SECONDS,
    new_limits_seconds: { ...NEW_LIMITS_SECONDS, rule: `a shot that brings new limits stays at least ${NEW_LIMITS_SECONDS.alone} s, or ${NEW_LIMITS_SECONDS.beforeMore} s when the next shot brings other limits again` },
    pace: `in a scene whose care is none, a shot may stay at most ${L[kind].change + PACE_SLACK} s (${NEW_LIMITS_SECONDS.beforeMore + L[kind].change + PACE_SLACK} s when it brings new limits); the pause after a scene's last word counts for at most ${PACE_PAUSE} s`,
    read_time: `every text on screen stays fully bright for at least min(${READ_TIME.most}, max(${READ_TIME.least}, ${READ_TIME.base} + ${READ_TIME.perWord} x its words)) s, and a limit for at least max(${READ_TIME.limitLeast}, ${READ_TIME.limitPerWord} x its words) s, so choose a phrase said early in its shot, or a shorter one`,
    advice: `the advice line is fully bright for at least ${ADVICE_BRIGHT} s before the video ends or the next shot`,
    copied_text: "a title or text copied from a scene keeps its condition: a phrase never leaves out an if, unless, when, while, until, only, before or after clause of its sentence, unless the limits on screen hold it, and never leaves out a \"not\" beside it",
    foreshadow: "a foreshadow shot's part, world and subject come back in a later scene that has exactly the same limits as scene 1",
    scenes: d.scenes.map((s, i) => {
      const c = t.scenes.find(x => x.id === s.id);
      let at = 0;
      const starts = sentences(s.text).map(line => { const w = c?.words[at], out = { at, start: r2(w?.start) }; at += line.split(/\s+/).filter(Boolean).length; return out; });
      return { scene: s.id, care: s.care, start: r2(c?.start), end: r2(c?.end), brings_new_limits: i > 0 && limitsOf(i) !== "[]" && limitsOf(i) !== limitsOf(i - 1), sentence_starts: starts };
    }),
  };
}
/**
 * A copy of the kit's OWN_PARTS (src/flat/kit/lib/plan.mjs, round 7): the worlds made of each subject's own smaller parts.
 * The self-test compares it with the kit's, so a change on either side fails a test instead of a video.
 */
export const OWN_PARTS: Record<string, string[]> = { lungs: ["air-sacs"], liver: ["liver-tissue"], kidneys: ["kidney"], pancreas: ["pancreas-cells"], stomach: ["inside-stomach"], gut: ["inside-gut"], heart: ["inside-vessel"], brain: ["nerves"] };

// ---------- pace, camera, foreshadowing and the re-hook (the course frameworks, 2026-12-07) ----------

/**
 * Cuts can only land on word starts, so a shot may run this much past its pace limit, in seconds (6 frames). The first
 * real run (2026-12-09) skipped a Short over a shot of 2.010 s against 2.0 s.
 */
export const PACE_SLACK = 0.1;
/**
 * The pause after a scene's last word counts toward its last shot's pace for at most this long, in seconds: a cut can't land
 * inside a pause, so a short last sentence followed by a long pause could never be fixed (2026-12-11: a Short's voice passed,
 * then its shots were refused for a 2.50 s shot that held 1.7 s of words and 0.8 s of pause).
 */
export const PACE_PAUSE = 0.4;

/**
 * Before a shot plan's pace or sentence-start refusal goes back to the planner, code tries to fix it itself, one word at a
 * time: a shot that stays too long ends a word earlier (the next shot starts a word earlier) or starts a word later, and a
 * sentence without its own shot gets the shot that starts one word before or after it moved onto its first word. A move
 * is kept only when the plan then has fewer problems in all. And the shot after one that ends before the kit's minimum for
 * it (bringing new limits, or its part's shortest length) may be dropped, when that leaves fewer problems. `problems` is every
 * check before the kit's own (shotProblems and editProblems). Deterministic, and no Claude call (2026-12-09: real run 8's
 * S23 was skipped at shots after 3 tries; its second try's only problem was a shot that brings new limits cut to 1.60 s).
 */
/** Force each scene's first shot onto word 0. The planner often leaves `at` mid-scene; S32 on 2026-12-10 burned both shot fixes on this. */
export function repairSceneStarts(s: Shots): { shots: Shots; moved: string[] } {
  const moved: string[] = [];
  const shots = s.shots.map((x, i, all) => {
    if ((i === 0 || all[i - 1].scene !== x.scene) && x.at !== 0) {
      moved.push(x.id);
      return { ...x, at: 0 };
    }
    return x;
  });
  return { shots: moved.length ? { ...s, shots } : s, moved };
}

export function repairPace(s: Shots, t: Timing, problems: (x: Shots) => string[]): { shots: Shots; moved: string[] } {
  let cur = s;
  const moved: string[] = [];
  const sizes = new Map(t.scenes.map(c => [c.id, c.words.length]));
  const move = (x: Shots, i: number, at: number): Shots => ({ ...x, shots: x.shots.map((y, k) => (k === i ? { ...y, at } : y)) });
  for (let round = 0; round < s.shots.length; round++) {
    const now = problems(cur), free = (scene: string, at: number) => at >= 0 && at < (sizes.get(scene) ?? 0) && !cur.shots.some(y => y.scene === scene && y.at === at);
    const options: { what: string; plan: Shots }[] = [];
    for (const p of now) {
      const slow = /^shot (\S+) stays /.exec(p)?.[1], start = /^(\S+): the sentence starting at word (\d+) needs its own new shot/.exec(p);
      if (slow) {
        const i = cur.shots.findIndex(x => x.id === slow), own = cur.shots[i], next = cur.shots[i + 1];
        if (next && next.at > 0 && free(next.scene, next.at - 1)) options.push({ what: next.id, plan: move(cur, i + 1, next.at - 1) });
        if (i > 0 && free(own.scene, own.at + 1)) options.push({ what: own.id, plan: move(cur, i, own.at + 1) });
      }
      if (start) {
        const [, scene, word] = start, at = Number(word);
        cur.shots.forEach((y, i) => { if (y.scene === scene && Math.abs(y.at - at) === 1 && free(scene, at)) options.push({ what: y.id, plan: move(cur, i, at) }); });
      }
      const short = /^shot (\S+)(?: brings new limits, so it needs at least |: \S+ lasts [\d.]+ s, less than its shortest )/.exec(p)?.[1];
      if (short) {
        const i = cur.shots.findIndex(x => x.id === short), own = cur.shots[i], next = cur.shots[i + 1];
        if (next && !KEEP_TEXT.has(next.part)) options.push({ what: `-${next.id}`, plan: { ...cur, shots: cur.shots.filter((_, k) => k !== i + 1) } });
        // 2026-12-15: 5 of 9 shot skips on 2026-12-13/14 were a part a word too short or too long. Lengthen it from either end,
        // or fold it into the shot before in its own scene. The checks decide, so a move is kept only when it leaves fewer problems.
        if (next && free(next.scene, next.at + 1)) options.push({ what: next.id, plan: move(cur, i + 1, next.at + 1) });
        if (own && i > 0 && own.at > 0 && free(own.scene, own.at - 1)) options.push({ what: own.id, plan: move(cur, i, own.at - 1) });
        if (own && i > 0 && !KEEP_TEXT.has(own.part) && cur.shots[i - 1].scene === own.scene) options.push({ what: `-${own.id}`, plan: { ...cur, shots: cur.shots.filter((_, k) => k !== i) } });
      }
      const long = /^shot (\S+): \S+ lasts [\d.]+ s, more than its longest /.exec(p)?.[1];
      if (long) {
        const i = cur.shots.findIndex(x => x.id === long), own = cur.shots[i], next = cur.shots[i + 1];
        if (next && next.at > 0 && free(next.scene, next.at - 1)) options.push({ what: next.id, plan: move(cur, i + 1, next.at - 1) });
        if (own && i > 0 && free(own.scene, own.at + 1)) options.push({ what: own.id, plan: move(cur, i, own.at + 1) });
      }
    }
    let best: { what: string; plan: Shots } | undefined, fewest = now.length;
    for (const o of options) { const n = problems(o.plan).length; if (n < fewest) { fewest = n; best = o; } }
    if (!best) break;
    moved.push(best.what);
    cur = best.plan;
  }
  return { shots: cur, moved };
}

/** Slow push-ins and slow zooms are banned, whatever the catalogue calls them. */
export const SLOW_MOVE = /slow[-_ ]?(push|zoom|dolly|creep)|(push|zoom|dolly)[-_ ]?(in|out)?[-_ ]?slow|ken[-_ ]?burns|creep[-_ ]?in/i;

/** `pace` holds the problems (also in `problems`) that are about the pace alone: a sentence without its own shot, and a shot that stays too long. */
export interface EditCheck { problems: string[]; skipped: string[]; pace: string[] }

/**
 * What can be measured from shots.json and the draft: each sentence starts a shot, the pace, the pictures the checkers
 * would need, the camera moves, the quick foreshadow shots in the first scene and the re-hook's change. Scenes whose care
 * isn't "none" stay calm, so the kit's own rules decide their shots. The camera, foreshadow and world checks run once the
 * catalogue declares those features (catalogueFeatures in tools.ts). Until then they're skipped, with a note.
 */
export function editProblems(s: Shots, d: Draft, t: Timing, raw: unknown, kind: VideoKind, L: Limits): EditCheck {
  const out: string[] = [], skipped: string[] = [], pace: string[] = [], has = catalogueFeatures(raw);
  const slow = (x: string) => { out.push(x); pace.push(x); };
  out.push(...has.problems.map(x => `the catalogue: ${x}`));
  const times = shotTimes(s, t), care = (id: string) => d.scenes.find(c => c.id === id)?.care ?? "none";
  const lastWord = t.scenes.at(-1)?.words.at(-1)?.end ?? t.duration;

  // each sentence starts a new shot, unless that would cut the shot before below the kit's minimum for it (a shot that brings
  // new limits, or its part's shortest length): the kit's rule wins, and the kit itself decides whether the scene may stay
  // on the shot before (2026-12-09, real run 8: S23's "What about low blood sugar?" lasts 1.6 s and opens a scene with new
  // limits; its last scene starts 2.8 s into an advice shot that must last 4.1 s)
  const limitsOf = (id: string) => JSON.stringify(d.scenes.find(c => c.id === id)?.limits ?? []);
  const brings = (i: number) => i > 0 && s.shots[i]?.props?.foreshadow !== true && limitsOf(times[i].scene) !== "[]" && limitsOf(times[i].scene) !== limitsOf(times[i - 1].scene);
  for (const scene of d.scenes) {
    if (scene.care !== "none") continue;
    let at = 0;
    for (const line of sentences(scene.text)) {
      const word = t.scenes.find(c => c.id === scene.id)?.words[at], i = word ? times.findLastIndex(x => x.start <= word.start + 1e-6) : -1;
      const next = times[i + 1], need = next && limitsOf(next.scene) !== "[]" && limitsOf(next.scene) !== limitsOf(times[i]?.scene ?? "") ? NEW_LIMITS_SECONDS.beforeMore : NEW_LIMITS_SECONDS.alone;
      const yields = i >= 0 && word!.start - times[i].start < Math.max(brings(i) ? need : 0, partLeast(raw, s.shots[i].part, kind)) - 1e-6;
      if (!yields && !s.shots.some(x => x.scene === scene.id && x.at === at)) slow(`${scene.id}: the sentence starting at word ${at} needs its own new shot`);
      at += line.split(/\s+/).filter(Boolean).length;
    }
  }

  // where a shot that stays too long can be cut: the word starts that leave both parts inside the limits (real run 5,
  // 2026-12-09: the planner kept a 2.19 s shot for 3 tries, because its time ran through the pause after its scene)
  const said = t.scenes.flatMap(c => c.words.map((w, at) => ({ scene: c.id, at, w: w.w, start: w.start })));
  // the shortest each part may stay, from the catalogue (Shorts use shortSeconds): a cut that leaves a part shorter than
  // that is refused by the kit (2026-12-11: the planner followed the hint, the kit refused "open lasts 1.0 s", and the
  // planner went back to the plan before)
  const shortest = (part: string) => {
    const p = (raw as { parts?: Record<string, { seconds?: number[]; shortSeconds?: number[] }> }).parts?.[part];
    return (kind === "short" ? p?.shortSeconds ?? p?.seconds : p?.seconds)?.[0] ?? 0;
  };
  // where a sentence starts: every one has its own shot, so a shot can't start or end anywhere else between two of them
  const starts = new Set(d.scenes.flatMap(c => { let at = 0; return sentences(c.text).map(line => { const k = `${c.id}:${at}`; at += line.split(/\s+/).filter(Boolean).length; return k; }); }));
  const shotAt = (id: string) => s.shots.find(y => y.id === id);
  const cutsFor = (x: { id: string; scene: string; start: number }, end: number, least: number, first: number, rest: number) => {
    const part = s.shots.find(y => y.id === x.id)?.part ?? "", keep = Math.max(least, shortest(part));
    const fits = said.filter(w => w.start - x.start >= keep - 1e-6 && w.start - x.start <= first + 1e-6 && end - w.start >= shortest(part) - 1e-6
      && w.start > x.start + 1e-6 && !s.shots.some(y => y.scene === w.scene && y.at === w.at));
    const both = fits.filter(w => end - w.start <= rest + 1e-6), pick = (both.length ? both : fits).slice(0, 4);
    const place = `Its time runs from ${(x.start).toFixed(2)} s to ${end.toFixed(2)} s, pauses included.`;
    return pick.length === 0 ? "" : `${place} Start a new shot at one of these words: ${pick.map(w => `${w.scene} word ${w.at} "${w.w}" (${w.start.toFixed(2)} s)`).join(", ")}`;
  };
  // a useful change at least every L[kind].change seconds. A shot that brings new limits must stay at least 2 or 2.4 s
  // (kit round 7), and the limits coming in are its change, so it may stay that long plus one more change.
  for (const [i, x] of times.entries()) {
    if (care(x.scene) !== "none") continue;
    const sceneEnd = t.scenes.find(c => c.id === x.scene)?.end ?? x.end;
    const end = i === times.length - 1 ? Math.min(x.end, lastWord) : times[i + 1].scene !== x.scene ? Math.min(x.end, sceneEnd + PACE_PAUSE) : x.end;
    const brings = i > 0 && limitsOf(x.scene) !== "[]" && limitsOf(x.scene) !== limitsOf(times[i - 1].scene);
    const most = brings ? NEW_LIMITS_SECONDS.beforeMore + L[kind].change : L[kind].change;
    if (end - x.start > most + PACE_SLACK + 1e-6) {
      const hint = cutsFor(x, end, brings ? NEW_LIMITS_SECONDS.alone : 0, most + PACE_SLACK, L[kind].change + PACE_SLACK), own = shotAt(x.id), next = times[i + 1] && shotAt(times[i + 1].id);
      // a whole sentence too short to split (no cut leaves both parts their shortest length) and too long for the pace can't
      // be planned any other way: its shot stands (2026-12-11, a 2.18 s sentence against 2.10 s, with parts of at least 1.2 s)
      const whole = own && starts.has(`${own.scene}:${own.at}`) && (!next || starts.has(`${next.scene}:${next.at}`));
      if (!hint && whole) continue;
      slow(`shot ${x.id} stays ${(end - x.start).toFixed(2)} s, more than ${(most + PACE_SLACK).toFixed(2)} s: something must change at least every ${L[kind].change} s. ${hint || `Its time runs from ${x.start.toFixed(2)} s to ${end.toFixed(2)} s, pauses included. No word starts where a cut would leave both parts long enough, so move where this shot starts or ends`}`);
    }
  }

  // the final checks look closely at every change, so a plan can't need more pictures than one call can take
  const cuts = times.slice(1).map(x => x.start).filter(Number.isFinite);
  if (Number.isFinite(t.duration) && t.duration > 0) {
    const per = picturesPerCall(kind, t.duration, cuts), most = Math.max(per.picture, per.trust);
    if (most > MOST_IMAGES) out.push(`this plan changes shot so often that a final check would need ${most} pictures in one call, and the most is ${MOST_IMAGES}`);
    try { medicalSpans(kind, t.duration, cuts); } catch (e) { out.push((e as Error).message); }
  }

  // every shot names its camera move from the catalogue, never the same twice in a row, and never a slow one
  if (!has.on.has("camera")) skipped.push("the catalogue doesn't declare the camera feature yet, so the camera checks were skipped");
  else s.shots.forEach((x, i) => {
    const move = x.props?.camera;
    if (typeof move !== "string" || !(has.cameras[x.part] ?? []).includes(move)) out.push(`shot ${x.id}: "camera" must be one of the catalogue's camera moves for ${x.part}`);
    else if (SLOW_MOVE.test(move)) out.push(`shot ${x.id}: slow push-ins and slow zooms aren't allowed`);
    if (i > 0 && typeof move === "string" && move === s.shots[i - 1].props?.camera) out.push(`shot ${x.id} repeats the camera move of the shot before`);
  });

  // foreshadow shots are the ones the planner marks with "foreshadow": true, as the kit reads them (coordinator, 2026-12-08).
  // At most 3, inside scene 1 after its opening shot, showing only a world and subject that a later scene shows again.
  // Other shots after the opener in scene 1 are normal shots.
  const first = d.scenes[0]?.id, marked = s.shots.filter(x => x.props?.foreshadow === true);
  for (const x of s.shots) if (x.props?.foreshadow !== undefined && typeof x.props.foreshadow !== "boolean") out.push(`shot ${x.id}: "foreshadow" must be true or false`);
  if (marked.length > L.foreshadowShots) out.push(`there are ${marked.length} foreshadow shots, and the most is ${L.foreshadowShots}`);
  for (const x of marked) {
    if (x.scene !== first || x === s.shots[0]) out.push(`shot ${x.id}: a foreshadow shot goes inside the first scene, after its first shot`);
    if (Object.keys(x.props).some(k => !["world", "subject", "camera", "foreshadow"].includes(k))) out.push(`shot ${x.id}: a foreshadow shot shows only its world and subject, with no words`);
    const matches = s.shots.filter(y => y.scene !== first && y.part === x.part && y.props?.world === x.props.world && (x.props.subject === undefined || y.props?.subject === x.props.subject));
    // and, like the kit (flat-worlds a4b26390), one of those later scenes has scene 1's limits, so no limit goes missing
    const limitsOf = (id: string) => JSON.stringify(d.scenes.find(c => c.id === id)?.limits ?? []);
    if (!matches.length) out.push(`shot ${x.id}: a foreshadow shot's part, world and subject must come back in a later scene`);
    else if (!matches.some(y => limitsOf(y.scene) === limitsOf(first))) out.push(`shot ${x.id}: the later scene with this picture has other limits than scene 1, so a foreshadow would show it without them`);
  }
  if (!has.on.has("foreshadow")) skipped.push("the catalogue doesn't declare the foreshadow feature yet, so the foreshadow parts weren't checked");
  else for (const x of marked) if (has.foreshadow[x.part] !== true) out.push(`shot ${x.id}: the catalogue doesn't allow ${x.part} to foreshadow`);

  // every shot's world is one its part offers in the catalogue (round 7 took air-sacs from breathe-out and blood-route)
  if (has.on.has("world")) for (const x of s.shots) {
    const w = x.props?.world, allowed = has.worlds[x.part];
    if (allowed && !(typeof w === "string" && allowed.includes(w))) out.push(`shot ${x.id}: "world" must be one the catalogue offers for ${x.part}`);
  }

  // the re-hook is the biggest change: a new part in a new world
  for (const id of [d.rehook_scene, ...d.rehooks].filter(Boolean)) {
    const i = s.shots.findIndex(x => x.scene === id && x.at === 0), x = s.shots[i], before = s.shots[i - 1];
    if (!x || !before) { out.push(`${id}: the re-hook needs its own new shot at its first word`); continue; }
    if (x.part === before.part) out.push(`shot ${x.id}: the re-hook must change to a different part from the shot before`);
    if (!has.on.has("world")) skipped.push("the catalogue doesn't declare the world feature yet, so the re-hook's change of world wasn't checked");
    else {
      const a = x.props?.world, b = before.props?.world;
      if (typeof a !== "string" || !(has.worlds[x.part] ?? []).includes(a) || a === b) out.push(`shot ${x.id}: the re-hook must move to a different world from the shot before`);
    }
  }
  return { problems: [...new Set(out)], skipped: [...new Set(skipped)], pace: [...new Set(pace)] };
}

/**
 * What code refuses in a plan the builder made, before the kit sees it: the shot rules, and every edit rule but the pace.
 * The builder treats the pace as a preference (a kit rule on a shot's shortest length wins over it), so those two stay
 * notes. The pictures one final check can take, the medical spans, the camera moves, the foreshadow shots, the worlds and
 * the re-hook's change are refused here, as they are for the AI planner (2026-12-15 review: they were only written down).
 */
export function builtPlanProblems(plan: Shots, d: Draft, t: Timing, catalogue: Catalogue, L: Limits, kind: Kind = "short"): { problems: string[]; edit: EditCheck } {
  const edit = editProblems(plan, d, t, catalogue.raw, kind, L);
  return { problems: [...shotProblems(plan, d, t, catalogue, L[kind].format), ...edit.problems.filter(x => !edit.pace.includes(x))], edit };
}

// ---------- the music's peak ----------

/** Where the peak may go: a clearly spoken word, after bar 1 of the music, and well before any careful scene. */
export function peakPlaceProblems(peak: Shots["peak"], d: Draft, t: Timing): string[] {
  const i = t.scenes.findIndex(c => c.id === peak.scene), w = t.scenes[i]?.words[peak.at], out: string[] = [];
  if (!w) return ["the peak isn't on a spoken word"];
  // a Short names its one re-hook scene, and a long video lists its re-hooks
  const end = PEAK.end[d.rehook_scene ? "short" : "long"];
  if (w.start > t.duration - end) out.push(`the peak is too near the end: the music needs ${end} s after it`);
  if (d.scenes[i]?.care !== "none") out.push("the peak must be in a scene whose care is none");
  if (w.start < PEAK.earliest) out.push(`the peak is at ${w.start.toFixed(2)} s, before the music's first bar at ${PEAK.earliest} s`);
  if (w.end - w.start < PEAK.word || bare(w.w).length < 3) out.push("the peak must be on a clearly spoken word");
  if (d.scenes.some((c, j) => c.care !== "none" && t.scenes[j] && t.scenes[j].start >= w.start && t.scenes[j].start - w.start < PEAK.beforeCare)) out.push(`the peak must be at least ${PEAK.beforeCare} s before any scene whose care isn't none`);
  return out;
}

/**
 * The places to try the peak, best first: the planner's choice, then the other clearly spoken words in its line, nearest
 * first, then the longest clear word of each other line, nearest line first. Only places that follow the rules.
 */
export function peakCandidates(first: Shots["peak"], d: Draft, t: Timing, most: number = PEAK.tries): Shots["peak"][] {
  const ok = (x: Shots["peak"]) => !peakPlaceProblems(x, d, t).length, home = t.scenes.findIndex(c => c.id === first.scene);
  const words = (i: number) => (t.scenes[i]?.words ?? []).map((w, at) => ({ scene: t.scenes[i].id, at, w }));
  const same = words(home).filter(x => x.at !== first.at).sort((a, b) => Math.abs(a.at - first.at) - Math.abs(b.at - first.at));
  const others = t.scenes.map((_, i) => i).filter(i => i !== home).sort((a, b) => Math.abs(a - home) - Math.abs(b - home) || b - a)
    .flatMap(i => words(i).filter(x => ok(x)).sort((a, b) => (b.w.end - b.w.start) - (a.w.end - a.w.start)).slice(0, 1));
  return [first, ...same, ...others].map(({ scene, at }) => ({ scene, at })).filter(ok).slice(0, most);
}

export interface PeakRecord { checked: boolean; note: string; tried: { scene: string; at: number; result: "kit refused" | "place refused" | "too weak" | "stopped" | "ok"; exit?: number }[] }

/**
 * A finding that never stops the piece, recorded with it (state.warnings), logged as a warning, and given to the next
 * video's lessons. `text` names what was measured, never the script's words, since the log is public.
 */
export function warnPiece(p: Piece, check: string, text: string) {
  const w = `${check}: ${text}`.replace(/\s+/g, " ").slice(0, 400);
  console.error(`[${p.state.piece}] WARN ${w}`);
  const all = p.state.warnings ?? [];
  if (!all.includes(w)) { p.state.warnings = [...all, w]; p.save(); }
}

/**
 * The post text as it was made: the cover is the one actually drawn. When the post writer's cover was refused at the
 * cover step, the kit drew a cover of the script's own words (cover.json's fallback), and every later check, the
 * release and the score read that one.
 */
export function postAsMade(p: Piece): PostText {
  const post = p.json<PostText>("post.json");
  try {
    const used = p.has("cover.json") ? loadJson<{ ok?: boolean; fallback?: { used?: { words?: unknown; shot?: unknown } } }>(p.path("cover.json")) : undefined;
    const u = used?.ok === true ? used.fallback?.used : undefined;
    if (u && typeof u.words === "string" && typeof u.shot === "string") return { ...post, cover: { ...post.cover, words: u.words, shot: u.shot } };
  } catch { /* an unreadable report: the cover step's own check refuses it */ }
  return post;
}

/** A check that couldn't run is recorded in the piece's state, so it reaches the owner's alerts, and logged. */
export function notePiece(p: Piece, note: string) {
  log.warn(`${p.state.piece}: ${note}`);
  const notes = p.state.notes ?? [];
  if (!notes.includes(note)) { p.state.notes = [...notes, note]; p.save(); }
}

/**
 * No place gave a strong enough peak, and at this one a weak peak was the only fault (the owner, 2026-12-25: "just warn").
 * The video goes on with it and a warning. Any other music level fault, near the peak or away from it, still stops.
 */
const WEAK_NOTE = "no strong enough peak: the first place where a weak peak is the only fault is used";
function weakPeak(p: Piece, plan: Shots, tried: PeakRecord["tried"]): Shots {
  warnPiece(p, "music", `the music can't make a strong enough peak in ${tried.length} places, so the first place where that is the only fault is used`);
  p.write("peak-check.json", { checked: true, note: WEAK_NOTE, tried } satisfies PeakRecord);
  return plan;
}

/**
 * Check the planned peak with the mixer before rendering, and move it to the next-best place when the music can't make a
 * strong enough peak there. Every new place is checked by the kit's validator first. Stops after PEAK.tries places.
 */
async function settlePeak(p: Piece, d: Deps, s: Shots, draft: Draft, timing: Timing): Promise<Shots> {
  if (quotaVoice(p)) {
    p.write("peak-check.json", { checked: false, note: "Claude quota fallback: narration only", tried: [] } satisfies PeakRecord);
    return s;
  }
  if (!d.peakCheckReady()) {
    const note = "the mixer has no --peak-check yet, so the peak wasn't checked against the music";
    notePiece(p, note);
    p.write("peak-check.json", { checked: false, note, tried: [] } satisfies PeakRecord);
    return s;
  }
  const tried: PeakRecord["tried"] = [];
  let weak: Shots | undefined;
  for (const peak of peakCandidates(s.peak, draft, timing)) {
    const plan = { ...s, peak }, at = timing.scenes.find(c => c.id === peak.scene)!.words[peak.at].start;
    if (peak.scene !== s.peak.scene || peak.at !== s.peak.at) {
      p.write("shots-try.json", plan);
      if (await commands.validate(d.exec, p, "shots-try.json")) { tried.push({ ...peak, result: "kit refused" }); continue; }
    }
    const r = await commands.peakCheck(d.exec, p, at, MOOD);
    if (r.code === PEAK_EXITS.ok) { tried.push({ ...peak, result: "ok", exit: 0 }); p.write("peak-check.json", { checked: true, note: "", tried } satisfies PeakRecord); return plan; }
    if (PEAK_EXITS.move.includes(r.code)) { if (weakPeakOnly(r)) weak ??= plan; tried.push({ ...peak, result: r.code === 3 ? "place refused" : "too weak", exit: r.code }); continue; }
    // an input problem, or a level that fails away from the peak: moving the peak won't help, so stop now
    tried.push({ ...peak, result: "stopped", exit: r.code });
    const why = `the music's peak check stopped at once (exit ${r.code}: ${PEAK_EXITS.why[r.code] ?? "an unexpected error"})${r.problems.length ? `: ${r.problems.join("; ")}` : ""}`;
    p.write("peak-check.json", { checked: true, note: why, tried } satisfies PeakRecord);
    throw new Skip(why);
  }
  if (weak) return weakPeak(p, weak, tried);
  p.write("peak-check.json", { checked: true, note: "no strong enough peak", tried } satisfies PeakRecord);
  throw new Skip(`the music's peak check found no strong enough peak in ${tried.length} places (${tried.map(x => `${x.scene} word ${x.at}: ${x.result}`).join(", ")})`);
}

/**
 * A render the kit's pixel check refused must not be a dead end (2026-12-16). The pixel checks run only on drawn frames,
 * so no check before the render can see them: in a local run 6 of 7 builder Shorts were refused by "pixel-pop" (patches
 * that flash or jump for one frame), each at one second of the video, and the slot's next attempt rebuilt the same plan
 * from the same script and voice, met the same refusal and gave the slot up.
 *
 * Now the refusal's time is mapped to the shots on screen then, the refused plan is kept with it (RENDER_FAULTS), and the
 * builder's next plan that shows something else at that second is rendered: another camera move or another picture
 * there. Plans are chosen as before (builderPlans, best first, then the kit and the music): the faults only leave plans
 * out. Every refusal leaves out at least the plan it refused, so this ends after at most the builder's plans. When no
 * plan differs there, the piece stops with SAME_PLANS in its reason, and its slot keeps the topic and writes a fresh
 * script (reuseOf), as after a music-only stop. Only a builder Short does this: the AI planner's shots have their own fix round.
 */
export const RENDER_FAULTS = "render-faults.json", RENDER_OF = "render-of.json", RENDER_FAULTED = "the render's pixel check refused";
/** A change between two shots shows both, so the shots within this many seconds of the refused frame count as on screen. */
export const RENDER_FAULT_NEAR = 0.5;
export interface RenderFault { /** the script and voice the plan was built from */ basis: string; at: number; /** the end of the refused stretch: a whole-video line spans seconds (none in faults kept before 2026-12-16) */ until?: number; why: string; /** ids of the shots on screen then */ shots: string[]; plan: Shots }
/**
 * Every second the render's pixel check refused, from what render.mjs printed: each one's second and the kit's own line,
 * in the order printed, one entry a second. Only a refusal made of pixel lines alone is one: when any PROBLEM line is
 * another check (or a pixel line with no time), another plan answers only part of it, so the piece stops as before
 * (2026-12-16 review). A render that printed no PROBLEM line at all (a crash, a timeout) is not one either.
 */
export function renderRefusal(printed: string): { at: number; until: number; why: string }[] | undefined {
  // The guard leans on the kit's order (src/flat/kit/render.mjs): it prints at most 30 PROBLEM lines, and pushes its other
  // checks (frames, film, palette) before the whole-video pixel lines, so any line of another check is among those printed.
  const lines = printed.split("\n").map(x => x.trim()).filter(x => /^PROBLEM /.test(x)), out: { at: number; until: number; why: string }[] = [];
  for (const line of lines) {
    const m = /^PROBLEM (pixel-[a-z-]+: .*\((\d+) frames?, from (\d+(?:\.\d+)?) s\))$/.exec(line);
    if (!m) return undefined;
    // the whole refused stretch: a whole-video line (pixel-dull, pixel-frozen) spans seconds, a frame line one frame
    const at = Number(m[3]), until = +(at + Number(m[2]) / 60).toFixed(3), had = out.find(x => x.at === at);
    if (had) had.until = Math.max(had.until, until); else out.push({ at, until, why: m[1] });
  }
  return out.length ? out : undefined;
}
export const CHECK_FAULTED = "the final checks' must-fix to the shots names a picture";
/**
 * The seconds a must-fix to the shots names: its own numeric time (an anatomy finding's "at"), or in its "line" only a
 * frame time ("frame at 1.35 s", "at 1.35 s") or an explicit range ("7.15-8.45 s", "7.15–8.45 s", "7.15 to 8.45 s", "between 7.15 and
 * 8.45 s"). A length or a gap ("the 4 s shot", "2 s apart") gives nothing (review 17). A should-fix or a tiny one leaves no
 * plan out: it doesn't stop a piece. A must-fix with no seconds can't be placed, so it leaves out only the faulted plan.
 */
const N = String.raw`(\d+(?:\.\d+)?)`;
const FAULT_TIME = new RegExp(String.raw`\bbetween\s+${N}\s*(?:s\s+)?and\s+${N}\s*s\b|${N}\s*(?:s\s*)?(?:-|–|\bto\b)\s*${N}\s*s\b|\bat\s+${N}\s*s\b`, "gi");
export function checkFaultSeconds(issues: { severity: string; line?: string; at?: unknown }[]): { at: number; until: number }[] {
  const out: { at: number; until: number }[] = [];
  const add = (at: number, until: number) => { if (Number.isFinite(at) && Number.isFinite(until) && until >= at && !out.some(x => x.at === at && x.until === until)) out.push({ at, until }); };
  for (const i of issues.filter(x => x.severity === "must")) {
    if (typeof i.at === "number") add(i.at, i.at);
    for (const m of (i.line ?? "").matchAll(FAULT_TIME)) {
      if (m[1] !== undefined) add(Number(m[1]), Number(m[2]));
      else if (m[3] !== undefined) add(Number(m[3]), Number(m[4]));
      else add(Number(m[5]), Number(m[5]));
    }
  }
  return out;
}
/** The shots on screen at a second of the video, as the plan has them, with no ids: two plans show the same there when these match. */
export function onScreen(s: Shots, t: Timing, at: number, until = at): Shots["shots"] {
  const times = shotTimes(s, t);
  return s.shots.filter((_, i) => times[i].start < until + RENDER_FAULT_NEAR && times[i].end > at - RENDER_FAULT_NEAR);
}
/**
 * The ids of the shots a must-fix's own second (or range) falls in, and of one it is within a scene change of (CUT_NEAR),
 * where both are on screen. Narrower than onScreen(), which also takes the neighbours, to tell two plans apart.
 */
const CUT_NEAR = 0.2;
export function shotsAt(s: Shots, t: Timing, at: number, until = at): string[] {
  const times = shotTimes(s, t), on = (a: number, b: number) => s.shots.filter((_, i) => times[i].start < b && times[i].end > a).map(x => x.id);
  // a range is the shots it covers, not the ones it only touches at its ends (2026-12-26: a fault in a warning's own words
  // swapped the innocent pictures before and after it)
  const inside = until - at > 2 * CUT_NEAR ? on(at + CUT_NEAR, until - CUT_NEAR) : [];
  return inside.length ? inside : on(at - CUT_NEAR, until + CUT_NEAR);
}
const sameOnScreen = (a: Shots, b: Shots, t: Timing, at: number, until = at) => JSON.stringify(onScreen(a, t, at, until).map(({ id: _id, ...x }) => x)) === JSON.stringify(onScreen(b, t, at, until).map(({ id: _id, ...x }) => x));
/** Does plan `x` show, at any of a must-fix's seconds, what the faulted plan showed there? */
export const showsCheckFault = (x: Shots, faulted: Shots, seconds: { at: number; until: number }[], t: Timing) => seconds.some(f => sameOnScreen(x, faulted, t, f.at, f.until));
const faultBasis = (p: Piece) => hashOf(shas(p, "script.json", "timing.json"));
/** The piece's render faults for the script and voice it has now. Faults of an earlier script or voice say nothing of these plans. */
function renderFaults(p: Piece): RenderFault[] {
  return p.has(RENDER_FAULTS) ? p.json<RenderFault[]>(RENDER_FAULTS).filter(f => f.basis === faultBasis(p)) : [];
}
/**
 * The render step. A builder Short whose render the pixel check refused is built again from the builder's next plan that
 * differs at the refused second, and rendered again, here: the builder, the kit's validator and the music's peak check
 * need no key. A refusal with no pixel line and no time (the render crashed, or another check failed) stops the piece as
 * before. So does a Short the AI planner made.
 */
/**
 * Each on-screen note that names a hormone, with the seconds a plan keeps it up: the kit draws a scene's note over that
 * scene's shots, so it stays until the last of them ends, which can be after the scene's own words (2026-12-17: a note was
 * still up into the next scene). The hook text is up over the first shot. Then labelTimeProblems. A plan with a problem
 * here is left out by the builder (builtShots) and sent back to the AI planner, so another plan is chosen when one avoids it.
 */
export const NOTE_OVER_WORDS = "every plan keeps a note naming a hormone on screen over spoken words that describe another";
export function planNoteProblems(s: Shots, draft: Draft, timing: Timing): string[] {
  const times = shotTimes(s, timing);
  const notes = draft.scenes.flatMap((sc, i) => {
    const mine = times.filter(x => x.scene === sc.id), names = hormonesIn([...(sc.limits ?? [])].join(" "));
    const hook = i === 0 && draft.hook_text ? hormonesIn(draft.hook_text) : [];
    return [...(names.length && mine.length ? [{ scene: sc.id, names, start: Math.min(...mine.map(x => x.start)), end: Math.max(...mine.map(x => x.end)) }] : []),
      ...(hook.length && times.length ? [{ scene: sc.id, names: hook, start: 0, end: times[0].end }] : [])];
  });
  return labelTimeProblems(notes, timing);
}
export const noteProblems = (p: Piece) => planNoteProblems(p.json<Shots>("shots.json"), p.json<Draft>("draft.json"), p.json<Timing>("timing.json"));
import { cinematicRehearsal } from "./settings.js";
export function renderInputs(p: Piece) {
  const inputs = shas(p, "script.json", "timing.json", "shots.json");
  return cinematicRehearsal(p.state) ? [inputs, "cinematic-v3-test-1"] : inputs;
}
async function render(p: Piece, d: Deps) {
  if (cinematicRehearsal(p.state)) {
    const { cinematicInput } = await import("./cinematic.js");
    cinematicInput(p, d);
  }
  const kind = p.state.kind, draft = d.limits.builder[kind] ? p.json<Draft>("draft.json") : undefined;
  // A plan changed here makes the step's record stale (it names the plan the step started from), so the step is started
  // once more. The video it then asks for is the one already rendered from these same files: it isn't rendered twice.
  const of = () => hashOf(renderInputs(p));
  if (p.has(RENDER_OF) && p.json<{ of: string }>(RENDER_OF).of === of() && ["silent.mp4", "hits.json", "kit.json"].every(f => p.has(f))) return;
  // a note naming a hormone must never be up over spoken words describing another (2026-12-17). The builder and the planner
  // already leave such plans out (planNoteProblems); this is the last guard, before anything is rendered or checked
  const notes = noteProblems(p);
  if (notes.length) throw new Skip(`${NOTE_OVER_WORDS.replace(/^every plan keeps/, "the plan keeps")} (the note of ${notes[0].split(":")[0]})`);
  for (let n = 0; ; n++) {
    try {
      await commands.render(d.exec, p); if (n) p.write(RENDER_OF, { of: of() });
      // a look-only finding never refuses a render (--look warn): it goes on as a warning, check and number named
      for (const w of lookWarnings(p.path("kit.json"))) warnPiece(p, "look", w);
      return;
    } catch (e) {
      const log = p.path("logs/render.txt"), refused = draft?.lines?.length && e instanceof Skip && existsSync(log) ? renderRefusal(readFileSync(log, "utf8")) : undefined;
      if (!refused || n >= PLANS_MOST) throw e;
      const plan = p.json<Shots>("shots.json"), timing = p.json<Timing>("timing.json"), basis = faultBasis(p);
      // every refused second of this render, each with the shots on screen then: a plan that shows the same at any of them
      // is left out. Kept before anything else, so a run that is lost here still leaves the refused plan out
      const found = refused.map(r => ({ basis, ...r, shots: onScreen(plan, timing, r.at, r.until).map(x => x.id), plan } satisfies RenderFault));
      p.write(RENDER_FAULTS, [...renderFaults(p), ...found]);
      const on = [...new Set(found.flatMap(f => f.shots))];
      notePiece(p, `${RENDER_FAULTED} the plan at ${found.map(f => `${f.at.toFixed(2)}`).join(", ")} s, with ${on.length === 1 ? "shot" : "shots"} ${on.join(" and ")} on screen (${found[0].why.slice(0, 160)}). The builder's next plan that differs there is taken`);
      // another render needs the render step's own time: 30 minutes for a Short, 200 for a long video
      if (!(d.now() + (kind === "short" ? 30 : 200) * 60_000 <= d.deadline)) throw new Pause("time");
      const fix = p.state.fix.shots && p.has("shots-faulted.json") ? p.json<Shots>("shots-faulted.json") : undefined;
      // Whatever stops the builder here, the cause is the render's refusal, and a new attempt on the same script and voice
      // would only meet it again: the slot keeps the topic (reuseOf reads RENDER_FAULTED and SAME_PLANS)
      try { await builtShots(p, d, draft!, timing, fix, kind); } catch (stop) {
        if (!(stop instanceof Skip)) throw stop;
        throw new Skip(stop.message.includes(RENDER_FAULTED) ? stop.message : `builder: ${RENDER_FAULTED} the plan at ${found.map(f => f.at.toFixed(2)).join(", ")} s, and no other plan could be built: ${stop.message.replace(/^builder: /, "").slice(0, 600)}. ${SAME_PLANS}`);
      }
    }
  }
}

export interface RawShots { choices_json: string; peak: Shots["peak"]; shots: { id: string; scene: string; at: number; part: string; props_json: string }[] }

/**
 * A Short in the builder format: code builds the shots from the script and the voice's real word times, and the kit's
 * validator and the music's peak check choose among the builder's plans, best first. No Claude call. A plan differs from
 * the one before only in where the peak is, in leaving out the quick foreshadow shots, or in how the video ends.
 */
async function builtShots(p: Piece, d: Deps, draft: Draft, timing: Timing, faulted?: Shots, kind: Kind = "short") {
  const { catalogue } = d.supported(), L = d.limits, recent = p.has("recent-in.json") ? p.json<Shots[]>("recent-in.json") : [];
  const all = builderPlans(draft, timing, catalogue.raw, L, recent, { kind });
  if (!all.plans.length) throw new Skip(`builder: ${all.problems.slice(0, 4).join("; ")}`);
  // the final checks' one fix to the shots: the plan they faulted is left out, whatever its peak, and the next one is built.
  // With no other plan the script can't be shown any other way, so the piece stops and its slot writes a fresh script.
  // The render's pixel check leaves plans out too: every plan that shows, at the second it refused, what a refused plan showed
  const faults = renderFaults(p), again = (x: Shots) => faults.some(f => sameOnScreen(x, f.plan, timing, f.at, f.until ?? f.at));
  // the final checks' must-fixes to the shots that give their seconds: a plan showing at those seconds what the faulted plan
  // showed would only be faulted again (2026-12-17: the next plan moved only the music's peak, and the same picture
  // was refused at the same seconds after another render and a round of check calls), so it's left out too
  const checked = faulted ? checkFaultSeconds(p.state.fix.shots ?? []) : [], shown = (x: Shots) => !!faulted && showsCheckFault(x, faulted, checked, timing);
  const same = (x: Shots) => (!!faulted && JSON.stringify(x.shots) === JSON.stringify(faulted.shots)) || again(x) || shown(x);
  // a plan that keeps a note naming a hormone up over words describing another is never built: another plan is chosen when
  // one avoids it, and only when none does the piece stops here, before the post and the render (review 17)
  const noted = (x: Shots) => planNoteProblems(x, draft, timing).length > 0;
  const built = { ...all, plans: all.plans.filter(x => !same(x.shots) && !noted(x.shots)) };
  // every plan of this script and voice shows the picture a must-fix refused: only that picture is swapped for a plain one,
  // and the plans built from it go through the same rules, kit, music, render and final checks as any other (2026-12-25).
  // Not when the script is fixed too: the faulted plan's seconds and shots are the old words'
  if (!built.plans.length && checked.length && !p.state.fix.script && all.plans.some(x => shown(x.shots))) {
    const at = checked.map(f => shotsAt(faulted!, timing, f.at, f.until));
    for (let turn = 0; turn < PLAIN_PICTURES.length; turn++) {   // every peak of each: a peak the music refuses once is never asked again
      const plain = plainDraft(draft, faulted!, at, catalogue.raw, turn);
      if (plain) built.plans.push(...builderPlans(plain, timing, catalogue.raw, L, recent, { kind }).plans.filter(x => !same(x.shots) && !noted(x.shots)).map(x => ({ ...x, notes: [...x.notes, "a picture the final checks refused is a plain one"] })));
    }
    built.plans = [...new Map(built.plans.map(x => [JSON.stringify([x.shots.shots.map(({ id: _id, ...y }) => y), x.shots.peak]), x])).values()];   // no plan twice
    if (built.plans.length) notePiece(p, "a picture the final checks refused was swapped for a plain one, since every plan showed it");
  }
  if (!built.plans.length && all.plans.some(x => !same(x.shots) && noted(x.shots)))
    throw new Skip(`builder: ${NOTE_OVER_WORDS} (the note of ${planNoteProblems(all.plans.find(x => !same(x.shots))!.shots, draft, timing)[0].split(":")[0]}), and none of the ${all.plans.length} plans this script and voice build avoids it. ${SAME_PLANS}`);
  if (!built.plans.length && checked.length && all.plans.some(x => shown(x.shots)))
    throw new Skip(`builder: ${CHECK_FAULTED} at ${checked.map(f => (f.until > f.at ? `${f.at.toFixed(2)} to ${f.until.toFixed(2)}` : f.at.toFixed(2))).join(", ")} s, and none of the ${all.plans.length} plans this script and voice build shows anything else there. ${SAME_PLANS}`);
  if (!built.plans.length && faults.length && all.plans.some(x => again(x.shots))) {
    // the last render's refusal: every second it refused, with the shots on screen at any of them
    const last = JSON.stringify(faults.at(-1)!.plan.shots), mine = faults.filter(f => JSON.stringify(f.plan.shots) === last), on = [...new Set(mine.flatMap(f => f.shots))];
    throw new Skip(`builder: ${RENDER_FAULTED} ${on.length === 1 ? "shot" : "shots"} ${on.join(" and ")} at ${mine.map(f => f.at.toFixed(2)).join(", ")} s (${mine[0].why.slice(0, 200)}), and none of the ${all.plans.length} plans this script and voice build shows anything else there. ${SAME_PLANS}`); }
  if (!built.plans.length) throw new Skip("builder: the final checks found a fault in its shots, and this script and voice build no other plan");
  const tried: PeakRecord["tried"] = [], refused: string[] = [], peaks = new Map<string, "ok" | "move">();
  let levels = "";
  const save = (plan: Shots, notes: string[], record: PeakRecord) => {
    const edit = editProblems(plan, draft, timing, catalogue.raw, kind, L);
    p.write("shots-skipped.json", edit.skipped);
    p.write("shots-pace.json", { repaired: [], built: notes, refused, pace_notes: edit.pace.slice(0, 20) });
    p.write("peak-check.json", record);
    p.write("shots.json", plan);
  };
  let ends = 0, weakPlan: { plan: Shots; notes: string[] } | undefined;
  for (const { shots: built1, notes } of built.plans) {
    let plan = built1;
    const key = `${plan.peak.scene}:${plan.peak.at}`;
    if (peaks.get(key) === "move") continue;
    const local = builtPlanProblems(plan, draft, timing, catalogue, L, kind).problems;
    p.write("shots-try.json", plan);
    // a validator that never finished is not a refusal: the step pauses (KitDown), and the script and the paid voice stay
    let said = local.length ? local.join("\n") : await commands.validate(d.exec, p, "shots-try.json", true);
    // only the end of the video stands still: the last shot's other camera moves, as the check before the voice tried them
    if (said && !local.length && endOnly(said, timing.duration) && ends++ < END_PLANS) for (const other of endMoves(plan, catalogue.raw, kind)) {
      if (same(other) || builtPlanProblems(other, draft, timing, catalogue, L, kind).problems.length) continue;
      p.write("shots-try.json", other);
      if (!(await commands.validate(d.exec, p, "shots-try.json", true))) { plan = other; said = ""; notes.push(`the last shot's camera move is ${String(other.shots.at(-1)?.props.camera)}: the first one left the end of the video without a change`); break; }
    }
    if (said) { refused.push(said.split("\n").filter(Boolean).slice(0, 3).join(" | ").slice(0, 600)); tried.push({ ...plan.peak, result: "kit refused" }); continue; }
    if (quotaVoice(p)) return save(plan, notes, { checked: false, note: "Claude quota fallback: narration only", tried });
    if (!d.peakCheckReady()) {
      const note = "the mixer has no --peak-check yet, so the peak wasn't checked against the music";
      notePiece(p, note);
      return save(plan, notes, { checked: false, note, tried });
    }
    if (!peaks.has(key)) {
      const at = timing.scenes.find(c => c.id === plan.peak.scene)!.words[plan.peak.at].start, r = await commands.peakCheck(d.exec, p, at, MOOD);
      if (r.code === PEAK_EXITS.ok) peaks.set(key, "ok");
      else if (PEAK_EXITS.move.includes(r.code)) { peaks.set(key, "move"); if (weakPeakOnly(r)) weakPlan ??= { plan, notes }; tried.push({ ...plan.peak, result: r.code === 3 ? "place refused" : "too weak", exit: r.code }); continue; }
      // a level that fails away from the peak (exit 5) depends on where the peak puts the music's sections, so the builder's
      // next peak may pass: on the 2026-12-09 S23 narration the mixer refused a peak at 24.18 s this way and took one at 20.5 s
      else if (r.code === 5) { peaks.set(key, "move"); levels = r.problems.join("; "); tried.push({ ...plan.peak, result: "stopped", exit: r.code }); continue; }
      else {
        tried.push({ ...plan.peak, result: "stopped", exit: r.code });
        const why = `the music's peak check stopped at once (exit ${r.code}: ${PEAK_EXITS.why[r.code] ?? "an unexpected error"})${r.problems.length ? `: ${r.problems.join("; ")}` : ""}`;
        p.write("peak-check.json", { checked: true, note: why, tried } satisfies PeakRecord);
        throw new Skip(why);
      }
    }
    tried.push({ ...plan.peak, result: "ok", exit: 0 });
    return save(plan, notes, { checked: true, note: "", tried });
  }
  if (weakPlan) { weakPeak(p, weakPlan.plan, tried); return save(weakPlan.plan, weakPlan.notes, { checked: true, note: WEAK_NOTE, tried }); }
  p.write("peak-check.json", { checked: true, note: "no plan passed", tried } satisfies PeakRecord);
  // The kit accepted a plan and only the music refused every peak: this stop names the music, and "builder:" stays for a
  // script no plan can hold (2026-12-15 review). The slot's next attempt keeps the topic and writes a fresh script
  // (reuseOf, by SAME_PLANS): with the same script and voice the builder makes the same plans, and the mixer gave the same
  // answer at every peak time under the next attempts' piece ids (2026-12-15: 15 peak times on a real narration, 3 ids)
  const music = tried.filter(x => x.result !== "kit refused");
  if (music.length) throw new Skip(`the music's peak check found no strong enough peak in ${music.length} places (${music.map(x => `${x.scene} word ${x.at}: ${x.result}`).join(", ").slice(0, 700)})${levels ? `: ${levels.slice(0, 300)}` : ""}. ${SAME_PLANS}`);
  throw new Skip(`builder: none of its ${built.plans.length} plans passed the kit and the music's peak check: ${refused[0] ?? `${tried.map(x => `${x.scene} word ${x.at}: ${x.result}`).join(", ")}${levels ? ` (${levels})` : ""}`}`);
}

async function shots(p: Piece, d: Deps) {
  const { kind, fix } = p.state, { catalogue, hash } = d.supported(), format = d.limits[kind].format;
  const draft = p.json<Draft>("draft.json"), timing = p.json<Timing>("timing.json"), made = p.json<unknown>("script.json");
  // a piece in the builder format (a Short, or a long video from 2026-12-15) needs no AI planner, in the final checks' one fix round too: a fault they send back to
  // the shots goes to the builder's next plan, with the faulted plan left out (2026-12-15 review). The faulted plan is
  // kept in its own file, so a step that runs again after a stop still leaves out the right one.
  if (d.limits.builder[kind] && draft.lines?.length) {
    if (fix.shots && !p.has("shots-faulted.json") && p.has("shots.json")) p.write("shots-faulted.json", p.json<Shots>("shots.json"));
    return builtShots(p, d, draft, timing, fix.shots && p.has("shots-faulted.json") ? p.json<Shots>("shots-faulted.json") : undefined, kind);
  }
  const object = (text: string): Record<string, unknown> => {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
    return v;
  };
  // the fixed fields go last, so a choice can never replace one
  // a Short's re-hook scene goes in shots.json as "rehook", which the kit reads (flat-worlds, 2026-12-08). Long videos
  // have a list of re-hooks, and the kit takes only one, so they leave it out.
  const rehook = kind === "short" && draft.rehook_scene ? { rehook: draft.rehook_scene } : {};
  const read = (raw: RawShots): Shots => ({ ...object(raw.choices_json), format, peak: raw.peak, ...rehook, shots: raw.shots.map(({ props_json, ...x }) => ({ ...x, props: object(props_json) })) });
  // scene-first-shot at=0, then a pace or sentence-start move of one word, before any refusal (S32, 2026-12-10)
  const fixed = (raw: RawShots) => {
    const started = repairSceneStarts(read(raw));
    const paced = repairPace(started.shots, timing, s => [...shotProblems(s, draft, timing, catalogue, format), ...editProblems(s, draft, timing, catalogue.raw, kind, d.limits).problems]);
    return { shots: paced.shots, moved: [...started.moved.map(id => `${id}:scene-start`), ...paced.moved] };
  };
  const dir = `shots/${keyOf([p.sha("script.json"), p.sha("timing.json"), hash, fix.shots ?? null])}`;
  let skipped: string[] = [], best: { shots: Shots; moved: string[] } | undefined;
  // a fix round re-does only the shots its problems name (and their neighbours); code puts every other shot back as it was
  let previous: RawShots | undefined, change: string[] | undefined;
  const local = (x: Shots) => [...shotProblems(x, draft, timing, catalogue, format), ...editProblems(x, draft, timing, catalogue.raw, kind, d.limits).problems];
  // the kit ends a refusal with its count ("3 problems"). That line names no shot, so with it shotsToChange could never
  // keep the other shots as they were, and every fix round re-planned the whole video (2026-12-15)
  const kitSays = async (x: Shots) => { p.write("shots-try.json", x); const said = await commands.validate(d.exec, p, "shots-try.json"); return said ? said.split("\n").map(y => y.trim()).filter(y => y && !KIT_COUNT.test(y)).slice(0, 40) : []; };
  const raw = await attempts<RawShots>(p, d, dir, d.limits.shotFixes, (last, problems) => {
    previous = last; change = undefined;
    if (last && problems?.length) { try { change = shotsToChange(read(last), problems); } catch { /* a damaged answer: change anything */ } }
    return {
      name: "flat-shots", schema: shotsSchema, tries: 2,
      input: {
        format, script: made, timing, catalogue: catalogue.raw, notes_from_earlier_videos: lessonsFor(p, "shots").map(l => l.rule),
        plan: {
          hook_text: draft.hook_text, rehook_scenes: [draft.rehook_scene, ...draft.rehooks].filter(Boolean), reward_scene: draft.scenes.at(-1)?.id ?? "",
          beats: draft.beats, change_every_seconds: d.limits[kind].change, foreshadow_shots: d.limits.foreshadowShots,
        },
        rules_the_checks_use: shotRules(draft, timing, catalogue.raw, kind, d.limits),
        choices_in_recent_videos: p.has("recent-in.json") ? recentChoices(p.json<Shots[]>("recent-in.json"), catalogue.raw) : {},
        faults_to_fix: (fix.shots ?? []).map(({ line, problem, fix: how }) => ({ where: line, problem, fix: how })),
        previous_shots: last ?? null, problems_to_fix: problems ?? [], shots_to_change: change ?? [],
      },
    };
  }, async x => {
    let s: Shots, moved: string[];
    try { ({ shots: s, moved } = fixed(x)); } catch { return ["choices_json and every props_json must be a JSON object"]; }
    const edit = editProblems(s, draft, timing, catalogue.raw, kind, d.limits);
    skipped = edit.skipped;
    const problems = [...shotProblems(s, draft, timing, catalogue, format), ...edit.problems, ...planNoteProblems(s, draft, timing)];
    if (problems.length) return problems;
    const said = await kitSays(s);
    if (!said.length) { best = { shots: s, moved }; return []; }
    // text the kit can't give its reading time, or that drops its condition, is left out by code, as the kit suggests
    const dropped = await dropTexts(s, said, draft, local, kitSays);
    if (dropped.problems.length) return dropped.problems;
    best = { shots: dropped.shots, moved: [...moved, ...dropped.moved] };
    return [];
  }, undefined, x => (previous && change?.length ? keepOthers(previous, x, change) : x), sameProblems);
  // the piece records which checks the catalogue couldn't support yet, so a skip is never silent: its state (and so the
  // owner's alerts) and shots-skipped.json both have them
  for (const note of skipped) notePiece(p, note);
  p.write("shots-skipped.json", skipped);
  const final = best ?? fixed(raw);
  p.write("shots-pace.json", { repaired: final.moved });
  p.write("shots.json", await settlePeak(p, d, final.shots, draft, timing));
}

/** The last line of a refusal by the kit's validator: how many problems it printed. */
export const KIT_COUNT = /^\d+ problems?$/;
const ANY_SHOT = /foreshadow|nothing later uses this|other limits than scene 1|can only be used once|times in a row|two chapters in a row/;

/**
 * The shots a fix round may change: every shot a problem names, and its neighbours, since a length is set by where the next
 * shot starts. undefined (change anything) when a problem names no shot, such as the peak or the number of pictures.
 */
export function shotsToChange(s: Shots, problems: string[]): string[] | undefined {
  const ids = s.shots.map(x => x.id), named = new Set<string>();
  // the fix for these can be in another shot, often a later one (a foreshadow needs a later scene to show the same picture,
  // a part used twice or a run of one part can change anywhere), so every shot may change (2026-12-15 review)
  if (problems.some(pr => ANY_SHOT.test(pr))) return undefined;
  for (const pr of problems) {
    const found = [...pr.matchAll(/\bshot (?!-)([a-z][a-z0-9]{0,11})\b/g)].map(m => m[1]).filter(id => ids.includes(id));
    if (!found.length) return undefined;
    found.forEach(id => named.add(id));
  }
  const out = new Set<string>();
  for (const id of named) { const i = ids.indexOf(id); [i - 1, i, i + 1].forEach(k => { if (ids[k]) out.add(ids[k]); }); }
  return ids.filter(id => out.has(id));
}

/**
 * Puts back every shot outside `change` as it was in the round before, so a fix can't break shots that passed. The planner's
 * own answer is kept when that would leave the shots out of time order (it moved things on purpose).
 */
export function keepOthers(before: RawShots, now: RawShots, change: string[]): RawShots {
  const was = new Map(before.shots.map(x => [x.id, x])), allowed = new Set(change);
  const shots = now.shots.map(x => (allowed.has(x.id) || !was.has(x.id) ? x : was.get(x.id)!));
  const order = before.shots.map(x => x.scene).filter((v, i, a) => a.indexOf(v) === i);
  const place = (x: RawShots["shots"][number]) => [order.indexOf(x.scene), x.at];
  const ok = new Set(shots.map(x => x.id)).size === shots.length && shots.every((x, i) => {
    if (i === 0) return true;
    const [a, b] = place(shots[i - 1]), [c, e] = place(x);
    return a >= 0 && c >= 0 && (c > a || (c === a && e > b));
  });
  return ok ? { ...now, shots } : now;
}


/**
 * The kit's reading-time and lost-condition problems name a shot's text, and the kit itself says the text may be left out so
 * the picture tells that part. Code does that, one problem at a time, and keeps a change only when every check before the
 * kit's still passes and the kit then finds fewer problems. Never in the first shot (the hook), a scene whose care isn't
 * "none", or a part whose words are a safety line. No Claude call (2026-12-15).
 */
export async function dropTexts(s: Shots, said: string[], d: Draft, local: (x: Shots) => string[], kit: (x: Shots) => Promise<string[]>, rounds = 2): Promise<{ shots: Shots; moved: string[]; problems: string[] }> {
  let cur = s, problems = said;
  const moved: string[] = [];
  for (let n = 0; n < rounds && problems.length; n++) {
    const target = problems.map(x => /\bshot ([a-z][a-z0-9]{0,11}) (?:props\.)?(title|text|highlight|also)\b(?::| *[#:])/.exec(x)).find(m => {
      if (!m || !/fully bright for|leaves out its condition/.test(m.input)) return false;
      const i = cur.shots.findIndex(x => x.id === m[1]), shot = cur.shots[i];
      return i > 0 && !!shot && typeof shot.props?.[m[2]] === "string" && !KEEP_TEXT.has(shot.part) && (d.scenes.find(c => c.id === shot.scene)?.care ?? "none") === "none";
    });
    if (!target) break;
    const [, id, key] = target, next: Shots = { ...cur, shots: cur.shots.map(x => (x.id === id ? { ...x, props: Object.fromEntries(Object.entries(x.props).filter(([k]) => k !== key)) } : x)) };
    if (local(next).length) break;
    const after = await kit(next);
    if (after.length >= problems.length) break;
    cur = next; problems = after; moved.push(`-${id}.${key}`);
  }
  return { shots: cur, moved, problems };
}

// ---------- post text ----------

const COVER_PROBLEM = "the cover: ";

/**
 * The moments TikTok may show as its cover beside the first frame: the captions of a finished video's plain scenes (care
 * "none", no limits). TikTok takes no cover picture, only a moment of the video, and the first frame shows the hook's words
 * alone, which can drop an "a little" (2026-12-26: a finished Short stopped for that, and no post text could change it).
 */
export function tiktokCovers(p: Piece): OnScreen[] {
  if (p.state.kind !== "short" || !p.has("technical.json")) return [];
  const plain = new Map(p.json<Draft>("draft.json").scenes.filter(s => s.care === "none" && !s.limits.length).map(s => [s.id, s.text]));
  return (p.json<Technical>("technical.json").on_screen ?? []).filter(x => x.kind === "caption" && x.start > 0 && plain.has(x.scene) && coverCaption(x.text, plain.get(x.scene)!));
}
/** The same moments for the writer, each with the picture part behind it, so a word is never chosen beside the wrong picture. */
export function tiktokCoverChoices(p: Piece): { text: string; picture: string }[] {
  const list = tiktokCovers(p);
  if (!list.length) return [];
  const s = p.json<Shots>("shots.json"), at = shotTimes(s, p.json<Timing>("timing.json"));
  return list.filter((x, i) => list.findIndex(y => y.text === x.text) === i).map(x => {
    const mid = (x.start + x.end) / 2, shot = at.find(t => mid >= t.start && mid < t.end);
    return { text: x.text, picture: s.shots.find(y => y.id === shot?.id)?.part ?? "" };
  });
}
/** Which moment TikTok shows, in milliseconds: the middle of the caption the post chose, or the first frame. */
export function tiktokCoverMs(p: Piece, post: PostText): number {
  const x = post.tiktok_cover ? tiktokCovers(p).find(c => c.text === post.tiktok_cover) : undefined;
  return x ? Math.round((x.start + x.end) * 500) : 0;
}

async function post(p: Piece, d: Deps) {
  const { kind, fix } = p.state, draft = p.json<Draft>("draft.json"), s = p.json<Shots>("shots.json"), fact = p.json<FactFile>("facts.json");
  const dir = `post/${keyOf([p.sha("draft.json"), p.sha("shots.json"), fix.post ?? null, ...(p.state.postOf ? [p.state.postOf] : [])])}`;
  const names = d.supported().names;
  const check = { kind, id: p.state.id, draft, shots: s, names, disclaimer: disclaimer(), topic: p.state.topic }, line = prescriberLine(draft, p.state.id), covers = tiktokCoverChoices(p);
  let text = await attempts<PostText>(p, d, dir, d.limits.postFixes, (last, problems) => ({
    name: "flat-post", schema: postSchema, tries: 2,
    input: {
      kind, title_idea: draft.title, script: draft.scenes.map(x => ({ scene: x.id, text: x.text, limits: x.limits })),
      checked_claims: fact.out.claims.map(({ text, result, limits, wrong_readings }) => ({ text, result, limits, wrong_readings })),
      answer_scene: draft.answer_scene, key_warning: draft.key_warning, disclaimer: disclaimer(), prescriber_line: line.line, tiktok_line: line.tiktok, topic_words: [p.state.topic.topic, p.state.topic.target_keyword], medicines: draft.medicines,
      shots_for_the_cover: s.shots.map(x => ({ shot: x.id, scene: x.scene, part: x.part })),
      tiktok_cover_choices: covers,
      problems_from_the_checks: fix.post ?? [], previous: last ?? (fix.post && p.has("post.json") ? p.json("post.json") : null), problems_to_fix: problems ?? [],
    },
  }), async x => {
    const own = postProblems(x, check);
    // a hero film's cover is drawn from the film itself, by its maker
    if (own.length || p.state.hero) return own;
    // the cover is drawn and checked now, so its rules are met before the render (2026-12-16, first real run). Its problems
    // are given back while there are tries, but never stop the last one: the cover step then draws a fixed-code cover
    return (await commands.coverTry(d.exec, p, { format: d.limits[kind].format, ...x.cover })).map(m => `${COVER_PROBLEM}${m}`);
  }, x => coverPostProblem(x) || mendablePostProblem(x));   // the kit's cover problems, the post's packaging ones, stray tags and a long TikTok caption never stop the last try; safety ones do
  // stray tags and a long TikTok caption that outlived the tries are put right in code, and every rule is checked again
  if (postProblems(text, check).some(mendablePostProblem)) {
    const m = mendPost(text, check), now = postProblems(m.post, check), still = now.filter(x => !coverPostProblem(x) && !lineLeftProblem(x));
    if (still.length) throw new Skip(`after ${d.limits.postFixes} fixes, code couldn't put the post text right: ${still.slice(0, 6).join("; ")}`);
    if (m.did.length) warnPiece(p, "post", `after the writer's tries, code took out ${m.did.join(", ")}`);
    const kept = now.filter(lineLeftProblem).map(x => x.slice(0, x.indexOf(": ")));
    if (kept.length) warnPiece(p, "post", `after the writer's tries, a prescriber line inside a longer sentence was left as written, on a video that carries none, in ${kept.join(", ")}`);
    text = m.post;
  }
  // the last try kept a packaging rule broken on the cover alone: a fixed-code cover of the script's own words, with a warning.
  // A cover that no fallback can mend still stops the piece (2026-12-16)
  const left = postProblems(text, check).filter(coverPostProblem);
  if (left.length) {
    const mended = postCoverFallback(text, check);
    if (!mended) throw new Skip(`the cover breaks the post rules after ${d.limits.postFixes} fixes, and no cover of the script's own words passes them: ${left.filter(x => SAFE_COVER_RULES.includes(x)).join("; ") || `${left.length} rules`}`);
    const shown = left.filter(x => SAFE_COVER_RULES.includes(x)), hidden = left.length - shown.length;
    warnPiece(p, "cover", `the post writer's cover broke the post rules (${[...shown, ...(hidden ? [`${hidden} more`] : [])].join("; ")}), so a fixed cover of ${mended.post.cover.words.split(/\s+/).length} words of the script on shot ${mended.post.cover.shot} was used`);
    if (mended.soft.length) warnPiece(p, "cover", `the fixed cover's words break ${mended.soft.join(" and ")}: no choice of the script's own words that keeps every rule was found`);
    text = mended.post;
  }
  // only a moment that code offered: anything else is the first frame, which the checks see and judge as before
  // (the field is left out then, so a text written again word for word is still the same file)
  if (!covers.some(c => c.text === text.tiktok_cover)) { const { tiktok_cover: _, ...rest } = text; text = rest; }
  p.write("post.json", text);
}

// ---------- render, mix and technical check ----------

export interface OnScreen { kind: "caption" | "line" | "label" | "limit"; scene: string; text: string; start: number; end: number }

/** Every spoken word must be on screen as a caption or a large line, near its own scene, and every limit must be there. */
export function onScreenProblems(all: unknown, draft: Draft, t: Timing): string[] {
  if (!Array.isArray(all) || !all.length || all.some(x => typeof x?.text !== "string" || !["caption", "line", "label", "limit"].includes(x.kind) || !(x.end > x.start))) return ["kit.json doesn't list the on-screen words"];
  const out: string[] = [], list = all as OnScreen[];
  for (const [i, s] of draft.scenes.entries()) {
    const mine = list.filter(x => x.scene === s.id), said = mine.filter(x => x.kind === "caption" || x.kind === "line");
    if (bare(said.map(x => x.text).join(" ")) !== bare(s.text)) out.push(`${s.id}: the captions don't match the script`);
    if (said.some(x => x.start < t.scenes[i].start - 0.5 || x.start > t.scenes[i].end)) out.push(`${s.id}: a caption is at the wrong time`);
    for (const limit of s.limits) if (!mine.some(x => x.kind === "limit" && bare(x.text) === bare(limit))) out.push(`${s.id}: a limit isn't on screen`);
  }
  return out;
}

/** Only scenes with a care value of "none" have hits, so music and effects stay calm there. */
export function hitProblems(hits: unknown, draft: Draft, t: Timing): string[] {
  if (!Array.isArray(hits) || hits.some(h => !(h?.t >= 0 && h.t <= t.duration))) return ["hits.json is damaged"];
  return draft.scenes.flatMap((s, i) => (s.care !== "none" && hits.some(h => h.t >= t.scenes[i].start && h.t <= t.scenes[i].end) ? [`${s.id}: a ${s.care} scene has a hit`] : []));
}

/** The kit must give exactly one peak. Its validator checks where it is. */
export const peakProblems = (hits: unknown): string[] =>
  (Array.isArray(hits) && hits.filter(h => h?.kind === "peak").length === 1 ? [] : ["hits.json needs exactly one peak"]);

export interface Technical {
  result: "PASS" | "FAIL"; video: string; cover: string; problems: string[]; warnings: string[];
  /** measured from the file, not listened to */
  measured: Record<string, number>; on_screen: OnScreen[];
}

async function technical(p: Piece, d: Deps) {
  const { kind } = p.state, draft = p.json<Draft>("draft.json"), timing = p.json<Timing>("timing.json");
  const video = p.sha(p.video), cover = p.sha(p.cover);
  await commands.hear(d.exec, p);
  const m = await measure(d.exec, p.path(p.video));
  const kitReport = p.json<{ frames?: number; checked_frames?: number; onscreen?: unknown }>("kit.json");
  const frames = Math.round(timing.duration * d.limits.fps);

  // the scoring kit's own machine checks. Their errors block; their warnings go to the trust check.
  const gates = await runGates(p, d);
  p.write("gates.json", gates);
  const problems = [
    ...reportProblems(p, "kit.json", "silent.mp4"), ...reportProblems(p, "mix.json", "mix.wav"), ...reportProblems(p, "finish.json", p.video),
    ...reportProblems(p, "cover.json", p.cover), ...reportProblems(p, "heard.json", p.video),
    ...(kitReport.frames === frames && kitReport.checked_frames === frames ? [] : ["the kit didn't check every frame"]),
    ...onScreenProblems(kitReport.onscreen, draft, timing), ...hitProblems(p.json("hits.json"), draft, timing), ...peakProblems(p.json("hits.json")),
    ...fileProblems(m, kind, timing.duration, d.limits), ...(await coverProblems(d.exec, p.path(p.cover), kind)),
    ...gates.errors,
    ...(p.sha(p.video) === video && p.sha(p.cover) === cover && video && cover ? [] : ["a file changed during the technical check"]),
  ];
  if (!problems.length) for (const w of hearWarnings(p)) warnPiece(p, "hear", w);        // one ordinary word heard differently never stops the video
  p.write("technical.json", {
    result: problems.length ? "FAIL" : "PASS", video, cover, problems, warnings: gates.warnings,
    measured: { seconds: m.seconds, frames: m.frames, loudness_lufs: m.lufs, true_peak_dbtp: m.peak, loudness_range_lu: m.range },
    on_screen: problems.length ? [] : (kitReport.onscreen as OnScreen[]),
  } satisfies Technical);
  // no writer or planner can fix a broken file, so there's no fix round for this
  if (problems.length) throw new Skip(`failed: ${problems.slice(0, 6).join("; ")}`);
}

export interface Gates { file: string; sha256: string; errors: string[]; warnings: string[] }
export async function runGates(p: Piece, d: Deps): Promise<Gates> {
  const r = await d.exec(python(), ["-I", d.kit().file("gates_tool"), p.path(p.video), "--format", p.state.kind, "--json"], { minutes: 30 });
  let g: Gates;
  try { g = JSON.parse(r.out.toString("utf8")); } catch { throw new Error("the kit's machine check gave no report"); }
  if (!Array.isArray(g.errors) || !Array.isArray(g.warnings) || g.sha256 !== p.sha(p.video) || (r.code === 0) !== (g.errors.length === 0)) throw new Error("the kit's machine check gave a bad report");
  return g;
}

// ---------- the steps ----------

const spokenWords = (p: Piece) => p.json<Draft>("draft.json").scenes.map(s => [s.id, s.text]);
/** The name of the one-time claim for this piece's voice. New spoken words need a new claim, and nothing else does. */
export const voiceClaim = (p: Piece) => `${p.state.mode}-${p.state.date}-${p.state.id}-${keyOf(spokenWords(p))}`;

const shas = (p: Piece, ...names: string[]) => names.map(n => p.sha(n));

export function quotaVoice(p: Piece): boolean {
  const q = p.state.quotaNarration;
  return p.state.mode === "real" && !!q && q.pieceId === p.state.id && ["script", "shots", "post"].includes(q.stage);
}

export async function narrationOnly(p: Piece, run: Exec) {
  if (!quotaVoice(p)) throw new Skip("no confirmed quota fallback for this video");
  const input = p.path("narration.wav"), frames = Math.round(p.json<Timing>("timing.json").duration * 60);
  const probe = await run("ffprobe", ["-v", "error", "-show_streams", "-of", "json", input]);
  const streams = probe.code === 0 ? JSON.parse(probe.out.toString()).streams : [];
  const a = streams[0], samples = frames * 800;
  if (streams.length !== 1 || a.codec_type !== "audio" || a.channels !== 1 || a.sample_rate !== "48000" ||
      a.time_base !== "1/48000" || !(frames > 0) || Number(a.duration_ts) !== samples)
    throw new Skip("narration is missing or does not match the approved timing");
  const result = await run("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", input, "-map", "0:a:0",
    "-af", "pan=stereo|c0=c0|c1=c0,loudnorm=I=-14:TP=-2.5:LRA=11,aresample=48000",
    "-ar", "48000", "-ac", "2", "-c:a", "pcm_s24le", p.path("mix.wav")], { minutes: 20 });
  if (result.code !== 0 || !p.sha("mix.wav")) throw new Skip("narration mastering failed");
  p.write("mix.json", { ok: true, problems: [], sha256: p.sha("mix.wav"), source: p.sha("narration.wav"),
    audio: "narration-only", quota: p.state.quotaNarration });
}

/** Why the paid voice may not run again for this piece, or undefined when one more run fits. The voice step and the final gate (a fix to the script's words) both ask this. */
/**
 * The most one piece may spend on paid voice: VOICE_COST's piece limit, except a long video in test mode, which gets one
 * voice run only (US$1.50): the owner approved at most US$1.50 for the long test in total (2026-12-17). Never more than
 * the piece limit.
 */
export const pieceVoiceLimit = (s: Pick<State, "mode" | "kind">): number => (s.mode === "test" && s.kind === "long" ? VOICE_COST.long.job : VOICE_COST[s.kind].piece);
export async function voiceRefusal(p: Piece, d: Deps): Promise<string | undefined> {
  const cost = VOICE_COST[p.state.kind], before = await d.voiceRecords.read(p.state);
  const stop = before.find(r => r.result === "stopped");
  if (stop) return `${VOICE_STOPPED} (exit ${stop.exit}: ${VOICE_STOPS[stop.exit] ?? "a stop"}), so it never starts again by itself`;
  const spent = voiceSpent(before), limit = pieceVoiceLimit(p.state);
  if (spent + cost.job > limit + 1e-9) return `${OWN_VOICE_STOP} $${spent.toFixed(2)}, and another run could pass its $${limit.toFixed(2)} limit`;
  return slotVoiceRefusal(p.state, d);
}

/**
 * Why a posting slot can't pay for another voice run, or undefined when one more fits. A slot (date and slot) may spend at
 * most `VOICE_SLOT_PIECES` pieces' limits on paid voice, counted over its first piece and every replacement from the same
 * records the per-piece limit reads, so a crash or a second run that day can't reset it. A carried voice is never a run.
 */
export async function slotVoiceRefusal(s: Pick<State, "mode" | "date" | "piece" | "kind">, d: Pick<Deps, "voiceRecords">): Promise<string | undefined> {
  const cost = VOICE_COST[s.kind], cap = VOICE_SLOT_PIECES * cost.piece, slot = slotOf(s.piece);
  let spent = 0;
  for (const piece of new Set([...attemptsAt(slot), s.piece])) spent += voiceSpent(await d.voiceRecords.read({ mode: s.mode, date: s.date, piece }));
  if (spent + cost.job <= cap + 1e-9) return undefined;
  return `${SLOT_VOICE_STOP}: the pieces for ${s.date} ${slot} may have spent up to US$${spent.toFixed(2)} on paid voice, and another run (up to US$${cost.job.toFixed(2)}) could pass the slot's US$${cap.toFixed(2)} (${VOICE_SLOT_PIECES} pieces' voice limits), so the slot stops for today`;
}

/**
 * The planned pieces whose slot can't pay for another voice, checked before any topic or writer call is spent on them. A
 * replacement that carries its skipped attempt's voice (keeps "work") pays nothing and is never stopped. `topic` is the
 * slot's latest saved topic, so the plan step can save the stop as a skipped piece that the planner and the report see.
 */
export async function slotVoiceStops(fresh: Work["fresh"], states: State[], mode: Mode, records: Deps["voiceRecords"]) {
  const out: { date: string; piece: string; kind: VideoKind; why: string; topic?: State["topic"] }[] = [];
  for (const x of fresh) {
    const src = x.from && states.find(s => s.mode === mode && s.date === x.from!.date && s.piece === x.from!.piece);
    if (x.keep === "work" && src && src.steps?.voice) continue;
    const why = await slotVoiceRefusal({ mode, date: x.date, piece: x.piece, kind: x.kind }, { voiceRecords: records });
    if (!why) continue;
    const tries = attemptsAt(slotOf(x.piece)), last = states.filter(s => s.mode === mode && s.date === x.date && tries.includes(s.piece))
      .sort((a, b) => tries.indexOf(b.piece) - tries.indexOf(a.piece))[0];
    out.push({ date: x.date, piece: x.piece, kind: x.kind, why, ...(last ? { topic: structuredClone(last.topic) } : {}) });
  }
  return out;
}
export const makeSteps: FlatStep[] = [
  {
    name: "script", needs: "claude", minutes: p => (p.state.kind === "short" ? 60 : 120),
    in: p => [p.state.topic, p.state.fix.script ?? null, ...(p.state.voiceSwap ? [p.state.voiceSwap] : [])], out: () => ["draft.json", "script.json", "facts.json"], run: script,
  },
  {
    name: "voice", needs: "voice", minutes: p => (p.state.kind === "short" ? 30 : 150),
    // only the spoken words, so a new title, limit or care value never buys the same voice again
    in: spokenWords, out: () => ["narration.wav", "timing.json"],
    run: async (p, d) => {
      // A stop for no good takes, the cost cap or Gemini is final: nothing starts the voice again by itself, whatever
      // the words. Every run counts against the piece's own limit, at its full cap unless it finished with its real cost.
      if (!voiceReady()) throw new Skip("the voice's locked Python environment isn't set up (FLAT_VOICE_PYTHON), so the paid voice can't start");
      // a finish-only run never buys a voice: the piece waits for a normal run (the owner's one-off, 2026-12-17)
      if (finishOnlyRun()) { notePiece(p, "a finish-only run never buys a voice, so this piece waits for a normal run"); throw new Pause("budget"); }
      // Keep a complete draft intact if even the fast estimate misses the shared delivery window.
      if (p.state.kind === "short" && exceedsShortWindow(p.json<Draft>("draft.json"), d.limits)) {
        throw new Skip("The full story needs a longer format. Keep the reviewed draft intact. No voice requested.");
      }
      if (cinematicRehearsal(p.state)) {
        const { cinematicInput } = await import("./cinematic.js");
        cinematicInput(p, d);
      }
      const cost = VOICE_COST[p.state.kind], refused = await voiceRefusal(p, d);
      if (refused) throw new Skip(refused);
      // saved before anything is paid for. If an earlier attempt failed or was lost, it's unclear what was paid, so it
      // never starts again by itself.
      if (!(await d.claimVoice(p))) throw new Skip("this voice was already started once, and may have been paid for, so it isn't started again");
      // a word misheard take after take gets another word, once per piece: the script and its fact check run again, then the
      // voice once more with what is left of the same cap. Only for a Short filmed elsewhere (src/hero/), whose runs come back here
      const swapped = p.state.voiceSwap, swap = !!p.state.hero && p.state.kind === "short" && !swapped, cap = cost.job - (swapped?.cost_usd ?? 0);
      const claim = voiceClaim(p), record = (result: VoiceRecord["result"], exit: number, paid: number = cap) => d.voiceRecords.add(p.state, { claim, result, exit, cost_usd: paid, cap_usd: cap });
      let stuck = false;
      await record("started", 0);
      try { await commands.voice(d.exec, p, { swap, spent: swapped?.cost_usd }); } catch (e) {
        if (e instanceof VoiceStuck) {
          stuck = true;
          await record("failed", e.code, e.cost);
          p.state.voiceSwap = { words: e.words, cost_usd: e.cost };
          if (p.has("logs/voice-words.json")) p.write("logs/voice-words-before-swap.json", p.json("logs/voice-words.json"));
          log.info(`${p.state.piece}: ${e.words.length} script words were misheard in several takes, so the script changes them and is fact checked again before the voice goes on`);
          throw new Again();
        }
        if (e instanceof VoiceFailed) await record(VOICE_STOPS[e.code] ? "stopped" : "failed", e.code);
        throw e;
      } finally {
        // every take, good or bad, for the owner's ear (voice team, 2026-12-10). Never stops the piece.
        try { if (d.keepTakes) log.info(`${p.state.piece}: kept ${await d.keepTakes(p, stuck ? "-before-swap" : "")} takes privately`); } catch { log.warn(`${p.state.piece}: the takes couldn't be kept`); }
      }
      // the real reported cost, never lowered, so an overspend shows. Without a report, the run counts at its cap.
      const paid = voiceCost(p) ?? cap;
      if (paid > cap) log.warn(`${p.state.piece}: the voice reported $${paid.toFixed(4)}, over its $${cap.toFixed(2)} cap`);
      await record("done", 0, paid);
    },
  },
  {
    // free, and separate from the paid step, so it can run again when only the script's details change
    name: "timing", needs: "claude", minutes: () => 1,
    in: p => shas(p, "draft.json", "timing.json"), out: () => ["timing-check.json"],
    run: async (p, d) => {
      const problems = timingProblems(p.json("draft.json"), p.json("timing.json"), p.state.kind, d.limits);
      if (problems.length) throw new Skip(problems.slice(0, 6).join("; "));
      p.write("timing-check.json", { ok: true });
    },
  },
  {
    name: "shots", needs: "claude", minutes: p => (p.state.kind === "short" ? 20 : 50),
    // the render's faults are part of what the shots are built from, once there are any: a piece with none keeps its hash
    in: (p, d) => [shas(p, "script.json", "draft.json", "timing.json"), d.supported().hash, p.state.fix.shots ?? null, ...(p.has(RENDER_FAULTS) ? [p.sha(RENDER_FAULTS)] : [])], out: () => ["shots.json", "shots-skipped.json", "peak-check.json"], run: shots,
  },
  {
    name: "post", needs: "claude", minutes: () => 15,
    in: p => [shas(p, "draft.json", "facts.json", "shots.json"), p.state.fix.post ?? null, ...(p.state.postOf ? [p.state.postOf] : [])], out: () => ["post.json"], run: post,
  },
  {
    name: "render", needs: "local", minutes: p => (p.state.kind === "short" ? 30 : 200),
    in: renderInputs, out: () => ["silent.mp4", "hits.json", "kit.json"], run: render,
  },
  {
    name: "mix", needs: "local", minutes: () => 40,
    in: p => [shas(p, "script.json", "narration.wav", "timing.json", "hits.json"), quotaVoice(p) ? "quota-narration-v1" : MOOD], out: () => ["mix.wav", "mix.json"],
    run: async (p, d) => {
      const problems = [...hitProblems(p.json("hits.json"), p.json("draft.json"), p.json("timing.json")), ...peakProblems(p.json("hits.json"))];
      if (problems.length) throw new Skip(problems[0]);
      if (quotaVoice(p)) return narrationOnly(p, d.exec);
      await commands.mix(d.exec, p, MOOD);
      // the mix passes with a weak peak and says so (the owner, 2026-12-25): it goes on the piece's record
      const said = p.json<{ warnings?: unknown }>("mix.json").warnings;
      if (Array.isArray(said) && said.includes(WEAK_PEAK)) warnPiece(p, "music", "the mix's peak is weaker than the limit");
    },
  },
  {
    name: "finish", needs: "local", minutes: () => 15,
    in: p => shas(p, "silent.mp4", "mix.wav"), out: p => [p.video, "finish.json"],
    // this step runs only when its record isn't current, so a final video still in the folder was joined from an older
    // picture or mix (a saved, finished piece whose picture was made again on new code). The tool never writes over a
    // final file, so the stale one goes first; every saved version of it stays in the store
    run: (p, d) => { for (const f of [p.video, "finish.json"]) rmSync(p.path(f), { force: true }); return commands.finish(d.exec, p); },
  },
  {
    name: "cover", needs: "local", minutes: () => 10,
    in: (p, d) => [shas(p, "script.json", "timing.json", "shots.json"), d.limits[p.state.kind].format, p.json<PostText>("post.json").cover], out: p => [p.cover, "cover.json"],
    run: async (p, d) => {
      const post = p.json<PostText>("post.json"), check = { kind: p.state.kind, id: p.state.id, draft: p.json<Draft>("draft.json"), shots: p.json<Shots>("shots.json"), names: d.supported().names, disclaimer: disclaimer(), topic: p.state.topic };
      p.write("cover-spec.json", { format: d.limits[p.state.kind].format, ...post.cover });
      // the words a fallback cover may use: every one passed the post's safety rules for a cover (coverFallbackWords)
      const fallback = coverFallbackWords(post, check), own = ownCoverWords(post, check);
      if (own) fallback.words = [own, ...fallback.words.filter(w => w !== own)];      // the writer's own words first, on another shot
      // the kit may put any of these words on any shot, so words that would clash with one of the pictures aren't offered
      const safe = (w: string) => !check.shots.shots.some((s, i) => i > 0 && coverPictureClash(w, s));
      p.write("cover-fallback.json", { words: fallback.words.filter(safe), later: fallback.later.filter(safe) });
      // a finished, voiced video never dies over its cover's words: a refused cover is replaced by a fixed-code one of the
      // script's own words, held to every cover rule. A piece with no cover that passes still stops (2026-12-16)
      const used = await commands.cover(d.exec, p);
      if (used) {
        warnPiece(p, "cover", `the post writer's cover was refused (${used.given.join("; ")}), so a fixed cover of ${used.words} words of the script on shot ${used.shot} was used`);
        // no choice kept every packaging rule: the one used only repeats the title or gives the answer away
        const soft = fallback.soft.get(used.used);
        if (soft?.length) warnPiece(p, "cover", `the fixed cover's words break ${soft.join(" and ")}: no choice of the script's own words that keeps every rule could be drawn`);
        else if (!fallback.words.includes(used.used)) throw new Skip("the fixed cover's words aren't ones the post rules allow");
      }
    },
  },
  {
    name: "technical", needs: "local", minutes: p => (p.state.kind === "short" ? 20 : 60),
    in: (p, d) => [shas(p, p.video, p.cover, "silent.mp4", "mix.wav", "draft.json", "timing.json", "hits.json", "kit.json", "mix.json", "finish.json", "cover.json"), d.kit().hash],
    out: () => ["technical.json", "gates.json", "heard.json"], run: technical,
  },
];

/**
 * Paid work is never thrown away (2026-12-15): a slot's next attempt starts from the skipped attempt's approved script and
 * fact check, and from its voice when that was made, so it starts at the step that failed instead of at a new topic. The
 * files are copied unchanged (script.json is written again for the new id) and their step records are made from the copies,
 * so nextStep checks them as it checks any finished step: a changed input still makes that step run again. Returns the
 * steps that were carried over. Only for the same topic, kind and date, and only a script that had no fix round.
 */
export function inheritWork(src: Piece, dst: Piece, steps: FlatStep[] = makeSteps, d?: Deps): string[] {
  const a = src.state, b = dst.state, done: string[] = [];
  if (a.date !== b.date || a.kind !== b.kind || a.mode !== b.mode || hashOf(a.topic) !== hashOf(b.topic) || a.fix.script || b.fix.script) return done;
  const at = new Date().toISOString(), record = (name: string) => {
    const step = steps.find(x => x.name === name)!;
    b.steps[name] = { in: hashOf(step.in(dst, d as Deps)), out: Object.fromEntries(step.out(dst).map(f => [f, dst.sha(f)])), at };
    done.push(name);
  };
  const ok = (name: string) => { const r = a.steps[name]; return !!r && Object.entries(r.out).every(([f, sha]) => src.sha(f) === sha); };
  if (!ok("script")) return done;
  for (const f of ["draft.json", "facts.json", "findings.json"]) if (src.has(f)) copyFileSync(src.path(f), dst.path(f));
  dst.write("script.json", scriptFile(b.id, b.kind, dst.json<Draft>("draft.json")));
  record("script");
  // the paid voice and its free timing check, when both were done for exactly these words
  if (ok("voice") && ok("timing") && a.steps.voice.in === hashOf(spokenWords(src))) {
    for (const f of ["narration.wav", "timing.json", "timing-check.json"]) copyFileSync(src.path(f), dst.path(f));
    record("voice"); record("timing");
    // after a post text that ran out of tries, everything after the voice that was done before the post is kept too: the
    // shots and, when a fix round reran the post after them, the render, mix and finished video. Each only when its record
    // is current in the skipped attempt (its files and its inputs there, with the same kit, unchanged since it ran), so a
    // step whose input changed runs again. The inputs differ only by script.json, written again above for the new id. The
    // post itself and everything that reads it (the cover, the checks) are always made afresh
    // The render, mix and finished video only when they were made on the code that runs now (a skip records it), and never
    // a mix made as narration only after a quota stop (quotaNarration): the new piece has its own music (2026-12-16 review).
    const sameCode = (() => { try { return !!a.code && a.code === flatCodeHash(); } catch { return false; } })();
    if (d && stoppedAt(a) === "post") for (const name of ["shots", "render", "mix", "finish"]) {
      const step = steps.find(x => x.name === name)!;
      if (name !== "shots" && !sameCode) break;
      if (name === "mix" && quotaVoice(src)) break;
      if (!ok(name) || a.steps[name].in !== hashOf(step.in(src, d))) break;
      const to = step.out(dst);
      step.out(src).forEach((f, i) => { mkdirSync(dirname(dst.path(to[i])), { recursive: true }); copyFileSync(src.path(f), dst.path(to[i])); });
      record(name);
    }
  }
  b.reusedFrom = { date: a.date, piece: a.piece, keeps: "work" };
  dst.save();
  return done;
}

/** The lessons a piece uses are fixed when it starts, so new ones can't change it part-way. */
export function freezeLessons(p: Piece, root: string) {
  const all = join(root, "lessons.json");
  if (p.has("lessons-in.json")) return;
  if (existsSync(all)) { loadJson(all); copyFileSync(all, p.path("lessons-in.json")); } else p.write("lessons-in.json", []);
}

export function exceedsShortWindow(draft: Draft, limits: Limits): boolean {
  return readTiming(draft, "fast", limits.fps).duration > limits.short.seconds[1];
}
