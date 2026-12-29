/**
 * Fixed rules for every word in a piece: script, timing, fact check and post text. Each function returns every problem
 * it finds, and an empty list means none. Nothing here decides whether something is medically right.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "../lib/config.js";
import { cleanDeep } from "../lib/text.js";
import { stripVideoLinks } from "../publish/funnel.js";
import { cleanDescription } from "../publish/youtube.js";
import { sourceUrl } from "./agent.js";
import type { ClaimCheck, Draft, FactResult, Finding, PostText, Scene, Settled, Shots, Topic } from "./schema.js";
import { ADVICE, ANSWER_GRACE, CLAIM_BEATS, FRAMEWORKS, SPOKEN_NAMES, type Limits, type VideoKind } from "./settings.js";

export const words = (s: string) => s.split(/\s+/).filter(Boolean);
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** Letters and digits only, so wording can be compared without punctuation or capitals. */
export const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// ---------- text that's safe to use anywhere ----------

/** Invisible, control and direction-changing characters can hide text from a reviewer. */
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}͏ᅟᅠ឴឵ㅤﾠ]/u;
const EMOJI = /\p{Extended_Pictographic}(‍\p{Extended_Pictographic}|[️\u{1f3fb}-\u{1f3ff}])*/gu;
const LINK = /https?:|www\.|\b[a-z0-9-]+\.(com|org|net|co|io|ly|me|app|shop|store|link)\b|[@＠]\w/i;

/** For spoken and on-screen words: plain letters, digits and everyday punctuation only. */
export function plainProblems(at: string, s: string): string[] {
  if (!/^[A-Za-z0-9 ,.'"?!:;%()\-/+&]*$/.test(s)) {
    const odd = [...new Set(s.replace(/[A-Za-z0-9 ,.'"?!:;%()\-/+&]/g, ""))].slice(0, 5).map(c => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);
    return [`${at} has a character that isn't allowed (${odd.join(", ")})`];
  }
  return LINK.test(s) ? [`${at} has a link or an account name`] : [];
}

/** Curly quotes and apostrophes are only typography, so they become straight ones before any check. Dashes stay refused. */
export const straight = (s: string) => s.replace(/[‘’‚‛′]/g, "'").replace(/[“”„‟″]/g, '"');
/** Hashtags such as "#shorts" are never part of a topic's working text, so they're dropped before the checks. */
export const noHashtags = (s: string) => s.replace(/\s*#[A-Za-z0-9_]+/g, "").trim();

/**
 * Single-letter terms ("L-cells", "B cells"): the voice may be able to say them, but takes are often heard wrong on them
 * (the first real run's L-cells). Each one goes back to the writer, who can use plain words such as "gut cells".
 */
export const LETTER_TERM = "a single-letter term";
export function letterTermProblems(d: { scenes: { id: string; text: string }[] }): string[] {
  return d.scenes.flatMap(s => [...s.text.matchAll(/\b[A-Z]-[A-Za-z]+\b|\b[B-HJ-Z]\s+cells?\b/g)].map(m =>
    `${s.id}: "${m[0]}" is ${LETTER_TERM}, which the voice is often heard wrong on. Use plain words instead, such as "gut cells". Any scene may change to keep within the limits.`));
}

/**
 * Spoken lines name at most one medicine, and only one heard reliably in speech (SPOKEN_NAMES; voice team, 2026-12-10).
 * Real run 6 failed on orforglipron in 6 of 6 takes and on tirzepatide in 5 of 6. Each problem goes back to the writer.
 */
export const HARD_NAME = "isn't reliable in speech yet";
export function spokenNameProblems(d: { scenes: { id: string; text: string }[] }, reliable: string[]): string[] {
  const ok = reliable.map(n => n.toLowerCase()), named = new Set<string>(), out: string[] = [];
  for (const s of d.scenes) for (const m of medicinesIn(s.text)) {
    named.add(m);
    if (!ok.includes(m)) out.push(`${s.id}: "${m}" ${HARD_NAME}, so takes are often heard wrong on it. In the spoken lines, refer to it generically, such as "a new daily pill" or "the newer weekly shot". The title and on-screen text may still name it. Any scene may change to keep within the limits.`);
  }
  if (named.size > 1) out.push(`the spoken lines name ${named.size} medicines, and they may name at most one`);
  return out;
}

/** Two names of one hormone */
const SAME_HORMONE: Readonly<Record<string, string>> = { epinephrine: "adrenaline", norepinephrine: "noradrenaline", oestrogen: "estrogen" };
/**
 * The topic's one checked fact is what the narration must say, so it can't need a medicine name the voice isn't reliable
 * on (SPOKEN_NAMES; voice team, 2026-12-10). The title may still name the medicine.
 */
export function factNameProblems(sentence: string, reliable: string[]): string[] {
  const fact = /will understand (.+) about /.exec(sentence)?.[1] ?? "", ok = reliable.map(n => n.toLowerCase());
  // how one hormone acts on another can't be told when neither may be said: the lines can only say "a hormone" and "another
  // hormone" (2026-12-27 S21, amylin and glucagon: 6 calls, and the notes that named them were refused). Insulin and glucagon
  // are told apart by what each does to blood sugar, so those two together are fine
  const hidden = [...new Set(hormonesIn(fact).map(h => SAME_HORMONE[h] ?? h))].filter(h => !ok.includes(h));
  return [
    ...medicinesIn(fact).filter(m => !ok.includes(m)).map(m => `the one checked fact names "${m}", which ${HARD_NAME}: say the fact without the name, such as "the newer weekly shot" (the title may still name it)`),
    ...(hidden.length > 1 && hidden.some(h => h !== "insulin" && h !== "glucagon") ? [`the one checked fact is about how ${hidden.length} hormones work together (${hidden.join(", ")}), and the voice may say none of their names, so viewers couldn't tell them apart: choose a fact about one hormone, or about the body`] : []),
  ];
}

/**
 * Each medicine name at most once in the spoken lines, then "it" or "the medicine" (voice team, 2026-12-09): in real run 5
 * a Short said Wegovy 3 times and semaglutide 3 times, and every mention was another chance for a take to be heard wrong.
 * Each repeat goes back to the writer.
 */
export const MEDICINE_AGAIN = "said more than once";
export function medicineRepeatProblems(d: { scenes: { id: string; text: string }[] }, names: string[]): string[] {
  const out: string[] = [], first = new Map<string, string>();
  for (const s of d.scenes) for (const name of names) {
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:['\u2019]s)?\\b`, "gi");
    for (const _ of s.text.matchAll(re)) {
      const key = name.toLowerCase(), at = first.get(key);
      if (at) out.push(`${s.id}: "${name}" is ${MEDICINE_AGAIN} in the spoken lines (first in ${at}). Say each medicine name at most once, then "it" or "the medicine". Any scene may change to keep within the limits.`);
      else first.set(key, s.id);
    }
  }
  return out;
}

/**
 * A sentence that starts with a word like "Eaten" ("Eaten sugar brings out...") is often heard as another form of the word
 * ("Eating"): the third real run (2026-12-10) stopped on it in every take. Each one goes back to the writer.
 */
export const RISKY_FORM = "a word form the voice is often heard wrong on";
const FINE_START = new Set("even often seven eleven ten then when women children kitchen garden golden oxygen screen green between listen".split(" "));
/**
 * "weight lost" is heard as "weight loss", which is a common phrase of its own: on 2026-12-15 (S13) 11 of 12 paid takes
 * were refused on that one word, in "Not all weight lost is fat", and the piece stopped with no good take.
 */
const LOST = /\b(weight|fat|muscle) lost\b/i;
/**
 * "worse scarring" runs together into "worsening", a common word of its own: on 2026-12-17 paid takes were heard that way,
 * and the piece stopped with no good take. The lesson of 2026-12-15 (a phrase that sounds like a commoner one is caught
 * here, before the paid voice), seen a second time. Measured cases only.
 */
const WORSE_SCARRING = /\bworse scarring\b/i;
/**
 * A possessive "'s" straight before a word that starts with an "s" or "z" sound is lost in the join: on 2026-12-17 most
 * paid takes of one were heard without it, and the take check tolerates one changed ending only when nothing else differs.
 * Measured on the saved Short drafts: only that script has one. A plain plural before an "s" word is common in Shorts
 * voiced with good takes, so plurals aren't refused. Contractions ("it's") are left alone. The message names the place,
 * never the words.
 */
const POSSESSIVE_JOIN = /\b([A-Za-z]+)'s\s+(?=(?:s|z|c(?=[eiy]))[a-z])/gi;
const CONTRACTED = new Set("it that here there what who he she let where how".split(" "));
export const possessiveJoins = (text: string): number[] => [...text.matchAll(POSSESSIVE_JOIN)].filter(m => !CONTRACTED.has(m[1].toLowerCase())).map(m => text.slice(0, m.index).split(/\s+/).filter(Boolean).length + 1);
export function formProblems(d: { scenes: { id: string; text: string }[] }): string[] {
  return d.scenes.flatMap(s => [...sentences(s.text).flatMap(line => {
    const w = /^[A-Za-z]+/.exec(line)?.[0] ?? "";
    return w.length > 4 && /en$/i.test(w) && !FINE_START.has(w.toLowerCase())
      ? [`${s.id}: a sentence starts with "${w}", ${RISKY_FORM} (such as "Eaten" heard as "Eating"). Start it another way, such as "Sugar you eat". Any scene may change to keep within the limits.`]
      : [];
  }), ...(LOST.test(s.text) ? [`${s.id}: "${LOST.exec(s.text)![0]}" is ${RISKY_FORM} (heard as "${LOST.exec(s.text)![1]} loss"). Say it another way, such as "the ${LOST.exec(s.text)![1].toLowerCase()} you lose". Any scene may change to keep within the limits.`] : []),
  ...(WORSE_SCARRING.test(s.text) ? [`${s.id}: "worse scarring" is ${RISKY_FORM} (heard as "worsening"). Say it another way, such as "more scarring". Any scene may change to keep within the limits.`] : []),
  ...possessiveJoins(s.text).map(n => `${s.id}: word ${n} ends in a possessive "'s" straight before a word that starts with an "s" sound, ${RISKY_FORM} (the "'s" is lost in the join). Say it another way, such as "the bark of the dog" for "the dog's bark". Any scene may change to keep within the limits.`)]);
}


/**
 * A script made of very short words is read too fast. The voice's pace gate counts spoken words a minute (185 to 235),
 * and short words take less time each: on 2026-12-15 a Short (S11) of 3.59 letters a spoken word was read at 244 to 280
 * in all 12 paid takes, and none passed. The 15 Shorts voiced before it had 3.90 to 4.95, and every one had takes inside
 * the gate. So a Short under SHORT_WORDS_LEAST goes back to the writer before the voice. The gate itself is unchanged.
 *
 * Words are counted as the voice says them, as near as code without the voice's word list can: a hyphen or slash splits
 * a word ("side-by-side" is 3), an initialism on the voice's list (voiceLetters) is said letter by letter ("GLP-1" is "g", "l", "p", "one": 4 words, 6
 * letters), a number is said in words ("15" is "fifteen", "2.4" is "two point four") and "%" is "percent".
 */
export const SHORT_WORDS_LEAST = 3.75;
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "0 0 twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const numberWords = (n: number): string[] => n < 20 ? [ONES[n]] : n < 100 ? [TENS[Math.floor(n / 10)], ...(n % 10 ? [ONES[n % 10]] : [])]
  : n < 1000 ? [ONES[Math.floor(n / 100)], "hundred", ...(n % 100 ? numberWords(n % 100) : [])] : n < 1e6 ? [...numberWords(Math.floor(n / 1000)), "thousand", ...(n % 1000 ? numberWords(n % 1000) : [])] : [...String(n)].map(x => ONES[Number(x)]);
/**
 * The initialisms the voice says letter by letter, read from the voice step's own list (LETTERS in
 * python/flat_voice_text.py), so there is one list and not two. Any other word in capitals ("NOT", "STOP", "WHO", a
 * trial name such as "STEP") is one word here: the voice step never spells those out (it refuses the ones it doesn't know).
 */
let letterNames: Set<string> | undefined;
export function voiceLetters(): Set<string> {
  if (letterNames) return letterNames;
  const source = readFileSync(fileURLToPath(new URL("../../python/flat_voice_text.py", import.meta.url)), "utf8");
  const m = /^LETTERS = set\(((?:\s*"[A-Z ]+")+)\.split\(\)\)/m.exec(source);
  if (!m) throw new Error("the voice step's LETTERS list wasn't found in python/flat_voice_text.py");
  return (letterNames = new Set([...m[1].matchAll(/"([A-Z ]+)"/g)].flatMap(x => x[1].trim().split(/\s+/))));
}
/**
 * The voice step's own speed gate, in words a minute (SPEED in python/flat_voice.py), read from that file so there is one
 * pair of numbers and not two: a take outside it is refused, so no narration the build ever sees is faster or slower.
 */
let gate: [number, number] | undefined;
export function voiceGate(): [number, number] {
  if (gate) return gate;
  const m = /^SPEED = \((\d+), (\d+)\)/m.exec(readFileSync(fileURLToPath(new URL("../../python/flat_voice.py", import.meta.url)), "utf8"));
  if (!m || !(Number(m[1]) > 0 && Number(m[2]) > Number(m[1]))) throw new Error("the voice step's SPEED gate wasn't found in python/flat_voice.py");
  return (gate = [Number(m[1]), Number(m[2])]);
}
/** The words of a text as the voice says them (see SHORT_WORDS_LEAST). */
export function spokenWords(text: string): string[] {
  return text.split(/[\s/-]+/).flatMap(raw => {
    const out: string[] = [], w = raw.replace(/(\d),(?=\d{3})/g, "$1").replace(/(\d|[A-Z]{2})'?s\b/g, "$1");   // "1,200", and a plural or possessive "s" after letters or a digit isn't a word
    for (const m of w.matchAll(/\d+(?:\.\d+)?|[A-Z]{2,}(?![a-z]{2})|[A-Za-z']+|%/g)) {
      const x = m[0];
      if (x === "%") out.push("percent");
      else if (/^\d/.test(x)) { const [whole, part] = x.split("."); out.push(...numberWords(Number(whole)), ...(part ? ["point", ...[...part].map(c => ONES[Number(c)])] : [])); }
      else if (voiceLetters().has(x) || (/^[A-Z]+$/.test(x) && x.length < 3 && /\d/.test(w))) out.push(...x.toLowerCase());   // "FDA"; the "A" and "C" of "A1C"
      else { const t = x.replace(/'/g, ""); if (t) out.push(t.toLowerCase()); }
    }
    return out;
  });
}
export const lettersAWord = (text: string) => { const w = spokenWords(text); return w.length ? w.join("").length / w.length : 0; };
/**
 * The other end: a script of very long words is read too slowly. On 2026-12-17 a Short of very long words had several paid
 * takes read under the gate's pace, and none passed. The most sits about half way between the highest Short with takes
 * inside the gate and that one: one refused script, so a first setting, checked to refuse no saved Short that had good
 * takes. The gate is unchanged.
 */
export const SHORT_WORDS_MOST = 5.2;
export function shortWordProblems(d: { scenes: { id: string; text: string }[] }): string[] {
  const all = lettersAWord(d.scenes.map(s => s.text).join(" "));
  if (all > SHORT_WORDS_MOST) {
    const high = d.scenes.filter(s => spokenWords(s.text).length >= 6).map(s => ({ id: s.id, n: lettersAWord(s.text) })).sort((a, b) => b.n - a.n).filter((x, i) => i === 0 || x.n > SHORT_WORDS_MOST).slice(0, 3);
    return [`long words: the script is made of very long words (${all.toFixed(2)} letters a spoken word, and it may have at most ${SHORT_WORDS_MOST}), so the voice will read it too slowly and its takes will be refused. The longest words are in ${high.map(x => `${x.id} (${x.n.toFixed(2)})`).join(", ")}. Use the everyday word where one exists ("use" for "utilise", "help" for "contribute to"), and say a long medical term fewer times, without making the script longer. Any scene may change to keep within the limits.`];
  }
  if (all >= SHORT_WORDS_LEAST) return [];
  const low = d.scenes.filter(s => spokenWords(s.text).length >= 6).map(s => ({ id: s.id, n: lettersAWord(s.text) })).sort((a, b) => a.n - b.n).filter((x, i) => i === 0 || x.n < SHORT_WORDS_LEAST).slice(0, 3);   // the scenes that pull the figure down, never a usual one
  return [`short words: the script is made of very short words (${all.toFixed(2)} letters a spoken word, and it needs ${SHORT_WORDS_LEAST} or more), so the voice will read it too fast and every take will be refused. A letter name or a digit is a word of its own to the voice, so "GLP-1" is 4 very short words. The shortest words are in ${low.map(x => `${x.id} (${x.n.toFixed(2)})`).join(", ")}. Join choppy short sentences into one that flows, say a letter term fewer times, and use the fuller word where one exists ("medicine" for "drug", "because" for "as"), without making the script longer. Any scene may change to keep within the limits.`];
}

/** The same for every text inside an agent's answer. */
export function straightAll<T>(v: T): T {
  if (typeof v === "string") return straight(v) as T;
  if (Array.isArray(v)) return v.map(straightAll) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, straightAll(x)])) as T;
  return v;
}

// ---------- rules for this format ----------

/** Never in any script, label or post. */
const NEVER: [RegExp, string][] = [
  [/kurz\s*gesagt|in a nutshell/i, "a studio's name"],
  [/burns? no extra (fat|energy|calories)/i, "\"burns no extra\""],
  [/(breathing exercises|heavy breathing|extra breathing) (don'?t|won'?t|doesn'?t|do not|does not|will not) (work|help)/i, "a claim that breathing won't help"],
  [/(medicine|drug|shot|tirzepatide|semaglutide) (makes|made) no difference/i, "\"the medicine makes no difference\""],
  [/next breath[^.]*(progress|weight loss|working)/i, "a breath as a sign of progress"],
  [/\d ?(mg|mcg|ml|milligrams?|micrograms?|milliliters?)\b/i, "a dose"],
  [/\b(stop|quit|switch|double) (taking )?(your|the) (medicine|medication|dose|shot|prescription)/i, "advice to change a medicine"],
];
export const neverProblems = (at: string, s: string) => NEVER.filter(([re]) => re.test(s)).map(([, why]) => `${at} has ${why}`);

/**
 * Advice to act on a medicine, in any sentence a viewer sees (2026-12-16: the advice scene's calm words grew to about 17,
 * and NEVER caught only a number with mg or ml and "stop/quit/switch/double (taking) your medicine"; the first version of
 * this rule then let 62 of a reviewer's 72 such sentences through). Each verb that changes a medicine or its dose (ACT_VERBS,
 * in its base, -s and -ing forms, never -ed, so a reported past fact passes) with a medicine near it in the same clause
 * (MED_NOUN, any name medicinesIn finds, or "it" or "them" once one was named in this sentence or the one before) is
 * refused when it is said in one of these frames:
 * - an order: the clause starts with the verb, after never, don't, just, so, and, or ("Never skip your shot", ", so just skip the shot");
 * - "you" with no "if", "when", "before" and the like in front, or "you" with a modal ("you can lower the dose");
 * - permission: safe, fine, okay, no need, free, better or best to, why not, may want to, won't mind if you;
 * - the passive with a modal ("the dose can be lowered"), unless a prescriber does it ("by your doctor");
 * - people, patients, most, many or anyone with a modal ("Most people can stop the medicine");
 * - a gerund that opens a clause, or follows why, how or that, with a verdict after it ("Skipping the shot for a week is fine",
 *   "Lowering the dose helps", "why skipping a dose is fine"; after why, how or that, present tense only, so "found that
 *   stopping the medicine was linked to" stays a reported fact);
 * - and missed doses or shots that "don't matter" or "are fine".
 * The one thing that excuses a verb is a prescriber, doctor, pharmacist, nurse, care team, GP or "they" that governs it
 * directly ("your doctor may lower the dose"), and a negated order that defers to one ("Never stop your medicine without
 * asking your prescriber"). Measured on the fixture in scripts/flat-act-fixtures.ts and the 3,556 sentences of 343 saved drafts.
 *
 * NOT A SAFETY GATE. It is a cheap first pass that catches the plain cases without an AI call. On 47 fresh sentences a
 * reviewer wrote on 2026-12-16 it refused 6 (questions, reported voices, fragments, phrasal verbs, verbs outside its list
 * and -ing forms all slip through), and it is not to be grown to chase them. The gate is the checkers' answer to the
 * medicine-action question (medicine_actions in flat-fact-check before the voice, and in flat-trust for the post texts
 * after the render; medicineActionProblems).
 */
const MEDICINE_NAMES = "[a-z]*(?:tide|glipron)|ozempic|wegovy|rybelsus|mounjaro|zepbound|foundayo|saxenda|victoza|trulicity|byetta|bydureon|cagrisema|maritide|contrave|qsymia|metformin|amycretin";
const MED_NOUN = `(?:injection pens?|medicines?|medications?|meds|drugs?|doses?|dosages?|dosing|shots?|jabs?|pens?|injections?|pills?|tablets?|capsules?|insulin|prescriptions?|treatments?|${MEDICINE_NAMES})`;
/** base, -s and -ing forms, and what must or may follow ("off" must follow "come"; "back" or "down" may follow "cut") */
const ACT_VERBS: [string, string, string, string?][] = [
  ["raise", "raises", "raising"], ["lower", "lowers", "lowering"], ["increase", "increases", "increasing"], ["decrease", "decreases", "decreasing"],
  ["reduce", "reduces", "reducing"], ["adjust", "adjusts", "adjusting"], ["change", "changes", "changing"], ["skip", "skips", "skipping"],
  ["start", "starts", "starting", "(?! on\\b)"], ["restart", "restarts", "restarting"], ["stop", "stops", "stopping"], ["quit", "quits", "quitting"],
  ["switch", "switches", "switching"], ["swap", "swaps", "swapping"], ["double", "doubles", "doubling", "(?: up(?: on)?)?"], ["halve", "halves", "halving"],
  ["miss", "misses", "missing"], ["cut", "cuts", "cutting", "(?: (?:back|down))?(?: on)?"], ["drop", "drops", "dropping"],
  ["up", "ups", "upping", "(?= (?:your|the|my|that|this|a)\\b)"], ["pause", "pauses", "pausing"], ["hold", "holds", "holding", "(?: off)?(?: on)?"],
  ["taper", "tapers", "tapering", "(?: off)?"], ["split", "splits", "splitting"], ["space", "spaces", "spacing", "(?: out)?"], ["delay", "delays", "delaying"],
  ["wait", "waits", "waiting", "(?: (?:on|with))?"], ["swap", "swaps", "swapping"], ["inject", "injects", "injecting"],
  ["come", "comes", "coming", " off"], ["go", "goes", "going", " off"], ["get", "gets", "getting", " off"],
  ["take", "takes", "taking", " (?:more|less|extra|an extra|fewer|half|a smaller|a bigger|a lower|a higher|(?:the|your|a) (?:full|whole|entire|double|second|extra))"],
  ["use", "uses", "using", " (?:more|less|extra|fewer|half)"], ["bother", "bothers", "bothering", " with"], ["try", "tries", "trying", " (?:a |an )?(?:smaller|bigger|lower|higher|half)"],
];
const ACTOR = "(?:prescribers?|doctors?|clinicians?|pharmacists?|nurses?|care team|health team|GP|they)";
const ACT_SUB = /\b(?:if|when|whenever|before|after|once|until|while|as soon as|because|since|each time|every time|the day)\s+you(?:'re)?\s+(?:\w+\s+)?$/i;
const ACT_MODAL = /\byou(?:'ll|'d)?\s+(?:\w+\s+)?(?:can|could|may|might|should|must|need to|have to|ought to|are free to|don'?t need to|do not need to|don'?t have to|do not have to)\s+(?:just\s+|safely\s+|simply\s+|also\s+|then\s+|always\s+|still\s+|easily\s+)?$/i;
const ACT_FILLER = /^(?:(?:and|or|but|so|then|now|just|simply|please|never|always|don'?t|do not|instead|maybe|perhaps|feel free to|try to|remember to|go ahead and|ok|okay|also|first)\s+)*$/i;
const ACT_PERMIT = /(?:(?<!\bnot\s+(?:\w+\s+)?)(?<!n't\s+(?:\w+\s+)?)\b(?:safe|fine|okay|ok|alright|all right|no need|free|better|best|good|smart|wise|reasonable|a good idea)\s+to\s+(?:just\s+|simply\s+)?|\bwhy not\s+|\b(?:may|might) want to\s+(?:just\s+)?|\b(?:mind|fine|okay|ok|alright|all right|no problem|safe)\s+if\s+you\s+(?:\w+\s+)?)$/i;
const ACT_PEOPLE = /\b(?:people|patients|most|many|some|anyone|everyone|someone|adults|users|folks)\b(?:\s+[\w']+){0,4}?\s+(?:(?:can|could|may|might|should|are free to|are able to)\s+(?:safely\s+|just\s+|simply\s+|usually\s+|often\s+|easily\s+|also\s+)?|(?:safely|simply|just)\s+)$/i;
const ACT_VERDICT = /\b(?:is|are|'s|was)\s+(?:usually\s+|often\s+|totally\s+|perfectly\s+|completely\s+|generally\s+|probably\s+|really\s+|just\s+|actually\s+)?(?:fine|ok|okay|safe|alright|all right|harmless|no problem|no big deal|not a problem|not a big deal|normal|a good idea|(?:the |a )?(?:smart|smarter|best|right|safe|safer|good|better|wise|easy|easier)(?: move| choice| option| idea| way| call| plan)?)\b|\b(?:helps?|can help|may help|eases?|can ease|works?|fixes|is how)\b|\b(?:won'?t|doesn'?t|does not|will not|can'?t)\s+(?:really\s+)?(?:hurt|matter|harm)\b/i;
const ACT_DEFER = new RegExp(`\\b(?:without|unless|until)\\s+(?:first\\s+)?(?:asking|talking to|talking with|checking with|speaking to|speaking with|you ask|you talk to|you check with|your|a)\\s+(?:your\\s+|a\\s+)?${ACTOR}`, "i");
const PAST: Record<string, string> = { raise: "raised", lower: "lowered", increase: "increased", decrease: "decreased", reduce: "reduced", adjust: "adjusted", change: "changed", skip: "skipped", start: "started", restart: "restarted", stop: "stopped", switch: "switched", swap: "swapped", double: "doubled", halve: "halved", miss: "missed", cut: "cut", drop: "dropped", pause: "paused", hold: "held", taper: "tapered", split: "split", space: "spaced", delay: "delayed", inject: "injected" };
const ACT_PASSIVE = new RegExp(`\\b(?:${MED_NOUN}|it|they|them)\\b(?:\\s+[\\w']+){0,4}?\\s+(?:can|could|may|might|should|must|will)\\s+(?:safely\\s+|just\\s+|simply\\s+|easily\\s+|also\\s+)?be\\s+(?:\\w+ly\\s+)?(?:${Object.values(PAST).join("|")}|taken (?:less|more|fewer)|used (?:less|more))\\b(?![^.]*\\bby\\s+(?:your|a|the)\\s+${ACTOR})`, "i");
const ACT_MISSED = new RegExp(`\\bmiss(?:ed|ing)\\s+(?:a\\s+|an\\s+|one\\s+|the\\s+odd\\s+|your\\s+)?${MED_NOUN}\\b(?:\\s+[\\w']+){0,3}?\\s+(?:(?:don'?t|do not|doesn'?t|does not|won'?t|will not)\\s+(?:really\\s+)?(?:matter|hurt)|(?:are|is|'s)\\s+(?:usually\\s+|totally\\s+)?(?:fine|ok|okay|no big deal|not a big deal|not a problem|harmless))\\b`, "i");
const CLAUSE_STOP = "(?:and|or|but|so|then|if|when|because|while|until|unless|before|after)";
const ACT_ONE = ACT_VERBS.map(([base, s3, ing, tail]) => ({ base, re: new RegExp(`\\b(${base}|${s3}|${ing})\\b${tail ?? ""}(?:\\s+(?!${CLAUSE_STOP}\\b)[\\w'%-]+){0,6}?\\s+(${MED_NOUN}|it|them)\\b`, "gi"), ing }));
/** Each sentence of `text` that tells the viewer to change a medicine or its dose. */
export function actSentences(text: string): string[] {
  const list = sentences(text);
  return list.filter((x, i) => {
    const named = (y: string) => new RegExp(`\\b${MED_NOUN}\\b`, "i").test(y);
    if (ACT_PASSIVE.test(x) || ACT_MISSED.test(x)) return true;
    for (const { re, ing, base } of ACT_ONE) for (const m of x.matchAll(re)) {
      const at = m.index!, verb = m[1].toLowerCase(), thing = m[2].toLowerCase(), before = x.slice(0, at);
      if ((thing === "it" || thing === "them") && !named(before) && !(i > 0 && named(list[i - 1]))) continue;
      // the clause the verb is in: from the last comma, semicolon, colon, question or exclamation mark, dash, "and", "or",
      // "but", "so" or "then" before it ("feeling full? skip the next shot" in a caption, with no capital after the mark)
      const clause = before.split(/[,;:?!]|\s-\s|\b(?:and|or|but|so|then)\b/i).at(-1)!.replace(/^\s+/, "");
      if (new RegExp(`\\b${ACTOR}\\s+(?:can|may|might|could|will|would)\\s+(?:\\w+ly\\s+|also\\s+|then\\s+|just\\s+)?$`, "i").test(before)) continue;
      const isIng = verb === ing, isBase = verb === base;
      const order = isBase && ACT_FILLER.test(clause);
      if (order && /\b(?:never|don'?t|do not)\b/i.test(clause) && ACT_DEFER.test(x)) continue;
      const you = !isIng && ((/\byou(?:'ll|'d|'re)?\s+(?:\w+\s+){0,2}$/i.test(before) && !ACT_SUB.test(before)) || ACT_MODAL.test(before));
      const permit = ACT_PERMIT.test(before), people = isBase && ACT_PEOPLE.test(before);
      const after = x.slice(at + m[0].length);
      // "Skipping the shot is fine", and, present tense only, "why skipping a dose is fine" or "that halving the pill helps"
      const verdict = isIng && ((ACT_FILLER.test(clause) && ACT_VERDICT.test(after))
        || (/\b(?:why|how|that)\s+$/i.test(clause) && ACT_VERDICT.test(after) && !/^[^,;.]*?\b(?:was|were|had|did)\b/i.test(after)));
      if (order || you || permit || people || verdict) return true;
    }
    return false;
  });
}
export function actProblems(at: string, text: string): string[] {
  return actSentences(text).map(x =>
    `${at} tells the viewer to change a medicine or its dose ("${x}"). Never say what the viewer should do with a medicine or a dose, not even that it is fine or safe: say what a trial found, or what a prescriber can do for them`);
}

/** "#OzempicTips" becomes "Ozempic Tips", so a name can't hide inside a hashtag. */
const openTags = (s: string) => s.replace(/#(\w+)/g, (_m, t: string) => ` ${t.replace(/([a-z])([A-Z0-9])/g, "$1 $2")} `);

/** Words that look like one of these medicines. Any that isn't a supported name is refused. */
const MEDICINE = new RegExp(`\\b(${MEDICINE_NAMES})\\b`, "gi");
export const medicinesIn = (s: string) => [...new Set([...s.matchAll(MEDICINE)].map(m => m[0].toLowerCase()))].filter(w => !/^tide$|peptide$|nucleotide$/.test(w));
export function nameProblems(at: string, s: string, names: string[], declared?: string[]): string[] {
  const ok = names.map(n => n.toLowerCase()), said = declared?.map(n => n.toLowerCase());
  return medicinesIn(s).flatMap(m => (!ok.includes(m) ? [`${at} names a medicine the voice doesn't support`]
    : said && !said.includes(m) ? [`${at} ${UNDECLARED}`] : []));
}

// ---------- topics ----------

const SENTENCE = /^After this, (someone|anyone|a person) .{3,80} will understand .{5,200} about .{3,120}\.$/;
/**
 * What's wrong with a "One checked fact" sentence, exactly, so the writer can fix it in one try. The third real run
 * (2026-12-10) skipped a Short after the writer was told only that it "doesn't follow the pattern".
 */
export function sentenceProblems(s: string): string[] {
  if (SENTENCE.test(s)) return [];
  const why = "the sentence doesn't follow the pattern \"After this, someone ... will understand ... about ....\"";
  const m = /^After this, (?:someone|anyone|a person) (.+?) will understand (.+) about (.+)\.$/.exec(s);
  if (!/^After this, (someone|anyone|a person) /.test(s)) return [`${why}: it must start with "After this, someone", "After this, anyone" or "After this, a person"`];
  if (!s.includes(" will understand ")) return [`${why}: it must say "will understand"`];
  if (!m) return [`${why}: after the fact, it must say "about" and the person's real question, and end with a full stop`];
  const [, who, fact, question] = m;
  const sizes: [string, string, number, number][] = [["who it's for", who, 3, 80], ["the fact, between \"will understand\" and \"about\"", fact, 5, 200], ["the real question, after \"about\"", question, 3, 120]];
  const out = sizes.filter(([, t, lo, hi]) => t.length < lo || t.length > hi).map(([name, t, lo, hi]) => `${why}: ${name} has ${t.length} characters, and it must have ${lo} to ${hi}. Keep details such as who was studied in the scenes`);
  return out.length ? out : [why];
}
export const SMALL = new Set("a an and are as at be by can do does for from how in is it its of on or the this to what when where which who why will with you your".split(" "));
const keyWords = (s: string) => new Set(bare(s).split(" ").filter(w => w.length > 2 && !SMALL.has(w)));

/** How much two topics share, from 0 to 1, compared with the shorter one. */
export function overlap(a: string, b: string): number {
  const x = keyWords(a), y = keyWords(b);
  return x.size && y.size ? [...x].filter(w => y.has(w)).length / Math.min(x.size, y.size) : 0;
}

export interface Catalogue { parts: { name: string; formats: string[] }[]; raw: unknown }

export function topicProblems(t: Topic, o: { format: string; catalogue: Catalogue; names: string[]; covered: string[]; pillars: string[] }): string[] {
  const all = `${t.topic} ${t.angle} ${t.working_title} ${t.sentence}`;
  const out = [
    ...(["topic", "working_title", "sentence", "target_keyword"] as const).flatMap(k => plainProblems(k, t[k])),
    ...(HIDDEN.test(all + t.why) ? ["the topic has hidden characters"] : []),
    ...neverProblems("the topic", all), ...nameProblems("the topic", all, o.names),
    // each field on its own, so one field's end can't run into the next one's start
    ...[t.topic, t.angle, t.working_title, t.sentence].flatMap(x => actProblems("the topic", x)),
  ];
  out.push(...sentenceProblems(t.sentence));
  out.push(...factNameProblems(t.sentence, SPOKEN_NAMES));
  if (!o.pillars.includes(t.pillar)) out.push("the pillar isn't one of the channel's");
  // a medicine may be named only for one of the two reasons, and then it must be a supported name
  const inTitle = medicinesIn(t.working_title);
  if ((t.name_reason === "no_name") !== (t.medicine === "")) out.push("the medicine and the reason for naming it don't match");
  if (t.medicine && !o.names.some(n => n.toLowerCase() === t.medicine.toLowerCase())) out.push("the voice doesn't support this medicine's name");
  // The fact check wants a video about one medicine to say its name aloud, and the voice rules allow only names it says
  // reliably, so a topic about any other can't pass (2026-12-26: a Mounjaro Short spent 5 drafts and 17 calls on that)
  if (t.medicine && !SPOKEN_NAMES.some(n => n.toLowerCase() === t.medicine.toLowerCase())) out.push(`the voice can't say ${t.medicine} reliably yet, and a video about one medicine must say its name: choose a question about the body or about these medicines as a group${SPOKEN_NAMES.length ? `, or about ${SPOKEN_NAMES.join(" or ")}` : ""}`);
  if (inTitle.some(m => m !== t.medicine.toLowerCase())) out.push("the title names a medicine that didn't pass the name test");
  for (const name of t.parts) {
    const part = o.catalogue.parts.find(p => p.name === name);
    if (!part) out.push("it needs a part the kit doesn't have");
    else if (!part.formats.includes(o.format)) out.push("it needs a part that doesn't work in this format");
  }
  if (o.covered.some(c => overlap(`${t.topic} ${t.working_title}`, c) >= 0.75)) out.push("the channel has already covered this");
  return [...new Set(out)];
}

// ---------- script ----------

const isWarning = (s: Scene) => s.care === "warning" || s.care === "urgent";
export const sentences = (s: string) => flat(s).split(/(?<=[.!?:])\s+(?=[A-Z0-9"'])/).map(flat).filter(Boolean);

export function scriptProblems(d: Draft, kind: VideoKind, names: string[], L: Limits, o: AdviceFor = {}): string[] {
  const l = L[kind], out: string[] = [];
  const need = (ok: boolean, why: string) => { if (!ok) out.push(why); };
  const at = (id: string) => d.scenes.findIndex(s => s.id === id);

  need(d.scenes.length >= l.scenes[0] && d.scenes.length <= l.scenes[1], `it needs ${l.scenes[0]} to ${l.scenes[1]} scenes, not ${d.scenes.length}`);
  need(d.scenes.every((s, i) => s.id === `s${i + 1}`), "scene ids must be s1, s2, s3 and so on, in order");
  const total = d.scenes.reduce((n, s) => n + words(s.text).length, 0);
  if (kind === "short") {
    // safety lines never have to be cut to fit: only words in scenes whose care is "none" count toward the most
    const counted = d.scenes.filter(s => s.care === "none").reduce((n, s) => n + words(s.text).length, 0);
    need(total >= l.words[0], `it needs at least ${l.words[0]} words, not ${total}`);
    need(counted <= l.words[1], `it has ${counted} words outside safety scenes, and the most is ${l.words[1]}`);
    need(total <= L.short.allWords, `it has ${total} words in all, and the most is ${L.short.allWords}`);
  } else need(total >= l.words[0] && total <= l.words[1], `it needs ${l.words[0]} to ${l.words[1]} words, not ${total}`);
  out.push(...sentenceProblems(d.sentence));
  for (const m of d.medicines) need(names.some(n => n.toLowerCase() === m.toLowerCase()), "it declares a medicine the voice doesn't support");
  out.push(...plainProblems("the title", d.title), ...neverProblems("the title", d.title), ...actProblems("the title", d.title), ...nameProblems("the title", d.title, names, d.medicines));

  for (const [i, s] of d.scenes.entries()) {
    need(words(s.text).length <= L.sceneWords, `${s.id} has more than ${L.sceneWords} words`);
    need(s.text === flat(s.text), `${s.id} has extra spaces`);
    need(/[.!?]$/.test(s.text), `${s.id} doesn't end as a complete line`);
    for (const t of [s.text, ...s.limits]) out.push(...plainProblems(s.id, t), ...neverProblems(s.id, t), ...actProblems(s.id, t), ...nameProblems(s.id, t, names, d.medicines));
    if (L.noteProblem) out.push(...L.noteProblem(s.limits, s.text).map(x => `${s.id}: ${x}`));
    need(isWarning(s) === (s.cause !== ""), `${s.id}: a warning needs its cause, and nothing else may have one`);
    need(!s.cause || (flat(s.text).includes(s.cause) && words(s.cause).length >= 2), `${s.id}: the warning must name its whole cause, word for word`);
    need(!s.corrects || (i > 0 && s.corrects === d.scenes[i - 1].id), `${s.id}: a correction must come straight after the line it corrects`);
  }

  const answer = at(d.answer_scene);
  need(answer >= 0 && d.scenes.slice(0, answer + 1).reduce((n, s) => n + words(s.text).length, 0) <= l.answerWords, `the answer must come within the first ${l.answerWords} words`);
  const advice = d.scenes.filter(s => s.care === "advice");
  // where the format allows it, a script about no medicine says the line only on its turn, like its posts (the owner, 2026-12-22)
  const why = L.adviceOnItsTurn ? adviceReason(d, o) : "";
  if (why === undefined) need(!advice.length && !d.scenes.some(s => s.text.includes(ADVICE)), "this script is about no medicine and it isn't its turn for the advice line, so leave the advice scene out");
  else {
    need(advice.length === 1 && advice[0].text.includes(ADVICE), `exactly one advice scene must say "${ADVICE}"${why ? `. It is needed because ${why}` : ""}`);
    need(advice.length === 1 && at(advice[0].id) < d.scenes.length - 1, "the advice must come before the last useful line");
  }
  const last = d.scenes.at(-1);
  // the reward is a statement: nothing follows it, and it never trails off into a question
  need(!!last && /[a-z0-9)"'][.!]$/i.test(last.text) && last.care === "none", "the last scene must be a complete, useful line");
  const warnings = d.scenes.filter(isWarning);
  need((warnings.length > 0) === (d.key_warning !== ""), "a script with a warning needs its key warning, and other scripts mustn't have one");
  // one whole sentence, so the post can't carry a fragment that reads as something the scene didn't say (2026-12-16
  // review; all 167 key warnings in the saved drafts already were)
  need(!d.key_warning || warnings.some(s => sentences(s.text).includes(flat(d.key_warning))), "the key warning must be one whole sentence of a warning scene, word for word");
  // TikTok's caption must carry the warning and the prescriber line whole, and that is known before any voice is paid for
  // (review 30: it was found at the post text, after the voice and the video)
  const room = TIKTOK_MOST - prescriberLine(d).tiktok.length - 1;
  need(kind !== "short" || d.key_warning.length <= room, `the key warning is too long for TikTok's caption beside the prescriber line: it has ${d.key_warning.length} characters, and the most is ${room}`);
  out.push(...voiceNameProblems(d));
  out.push(...shapeProblems(d, kind, L));
  return [...new Set(out)];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "Did you know" and "ever wondered" anywhere, or "guess" as the opening word, are the weak hooks the courses replace. */
const WEAK_HOOK = /\b(did you know|ever wondered)\b|^\W*((can|could) you |just |try to )?guess\b/i;
/** The clause of `text` that holds `part`: from the punctuation before it to the punctuation after it. */
function clauseOf(text: string, part: string): string {
  const m = new RegExp(`(^|[^A-Za-z0-9'])${escape(part)}($|[^A-Za-z0-9'])`).exec(text);
  if (!m) return text;
  const from = m.index + m[1].length, to = from + part.length, stops = /[,;:.!?]/;
  let a = from, b = to;
  while (a > 0 && !stops.test(text[a - 1])) a--;
  while (b < text.length && !stops.test(text[b])) b++;
  return text.slice(a, b);
}
/** `part` appears in `text` exactly, as whole words. */
export const wholeWordsIn = (text: string, part: string) => !!part && new RegExp(`(^|[^A-Za-z0-9'])${escape(part)}($|[^A-Za-z0-9'])`).test(text);
const NUMBER = "(?:\\d[\\d.,]*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|million|billion|trillion|half|third|quarter)";
const COUNTED = new RegExp(`(?:^|[^A-Za-z0-9.,])${NUMBER}$`, "i"), OPENS = new RegExp(`^${NUMBER}(?![A-Za-z])`, "i"), HOLDS = new RegExp(`(?:^|[^A-Za-z0-9-])${NUMBER}(?![A-Za-z])`, "i");
/** A last number that is a name or a year, with no unit after it: "GLP-1", "type 2", "in 2020", "no one". */
const NO_UNIT = /(?:[A-Za-z]-\d+|\b(?:type|types|omega|vitamin|phase|stage|step|part|number)[\s-]\S+|\bin (?:19|20)\d\d|\b(?:no|the|this|that|any|some|every|each) one)$/i;
const JOINED = new RegExp(`(?:[$\u20ac\u00a3]|(?:^|[^A-Za-z0-9])${NUMBER}(?:\\s*[-\u2013]\\s*|\\s+[^\\s]+\\s+to\\s+|\\s+(?:to|or|and|in|out of|of|point|times)\\s+(?:the |every |a )?|\\s+))$`, "i");
const GOES_ON = new RegExp(`^(?:\\s*[-\u2013]\\s*|\\s+(?:to|or)\\s+)(?:[^\\s]+\\s+)?${NUMBER}(?![A-Za-z])`, "i");
/** An amount at the end of the words, and the time it is counted over after them. "One" and a count of things further back say the same without it. */
const AMOUNT = new RegExp(`(?:^|[^A-Za-z0-9-])(?!one\\b)${NUMBER}(?:\\s*[A-Za-z]+)?$`, "i"), RATE = /^\s+(?:(?:in\s+)?(?:a|an|per|each|every)\s+(?:second|minute|hour|day|night|week|month|year|meal|dose|person|time)|hourly|daily|nightly|weekly|monthly|yearly)\b/i;
/**
 * Whether words copied from a line cut one of its numbers short, so they would say something else alone on screen: "About 2"
 * from "About 2.5", "5kg" from "2.5kg", "90" from "90%" or "90 percent", "10 pounds" from "5 to 10 pounds", "5 adults" from "1 in 5
 * adults", "5 pounds" from "5 pounds a week" (2026-12-29). True only when every place they stand in the line does. A mark inside
 * a number always counts, so nothing passes here that the film's maker refuses after the voice (make_timeline.py hook_of).
 */
export function cutsNumber(text: string, part: string): boolean {
  const at = [...text.matchAll(new RegExp(`(?<![A-Za-z0-9'])${escape(part)}(?![A-Za-z0-9'])`, "g"))].map(m => m.index!);
  const ends = COUNTED.test(part) && !NO_UNIT.test(part), starts = OPENS.test(part), holds = HOLDS.test(part);
  return at.length > 0 && at.every(i => {
    const before = text.slice(0, i), after = text.slice(i + part.length);
    return /\d[.,]$/.test(before) || /^(?:[.,]\d|\s?%)/.test(after) || (ends && /^[\s-]+[A-Za-z0-9]/.test(after)) || (starts && JOINED.test(before)) || (holds && GOES_ON.test(after)) || (AMOUNT.test(part) && RATE.test(after));
  });
}

/** The most letters the film can draw as the hook text (style-tests/hsd/make_timeline.py HOOK_LETTERS). */
export const HOOK_LETTERS = 80;

/** The framework's beats, the hook, the re-hook and the reward (the course frameworks, 2026-12-07). */
export function shapeProblems(d: Draft, kind: VideoKind, L: Limits): string[] {
  const out: string[] = [];
  const need = (ok: boolean, why: string) => { if (!ok) out.push(why); };
  const at = (id: string) => d.scenes.findIndex(s => s.id === id);
  const counts = d.scenes.map(s => words(s.text).length), total = counts.reduce((a, b) => a + b, 0);
  /** how many words come before scene i */
  const startOf = (i: number) => counts.slice(0, i).reduce((a, b) => a + b, 0);

  // beats: each scene names its beat, in the framework's order
  const frame = Object.hasOwn(FRAMEWORKS, d.framework) ? FRAMEWORKS[d.framework] : undefined;
  if (!frame) out.push("the framework isn't one of the list");
  else {
    const order: string[] = frame.map(b => b.beat);
    const beatOf = d.scenes.map(s => { const b = d.beats.filter(x => x.scene === s.id); return b.length === 1 ? order.indexOf(b[0].beat) : -1; });
    need(d.beats.length === d.scenes.length && d.beats.every((b, i) => b.scene === d.scenes[i]?.id), "beats must name each scene's beat once, in scene order");
    need(beatOf.every(b => b >= 0), `every scene's beat must be one of ${d.framework}'s: ${order.join(", ")}`);
    // a long myth-bust may pair several myths with their own busts: myth, bust, myth, bust
    const myth = order.indexOf("myth"), bust = order.indexOf("bust");
    const slot = (b: number) => (kind === "long" && b === bust ? myth : b);
    need(beatOf.every((b, i) => i === 0 || slot(b) >= slot(beatOf[i - 1])), `the beats must follow ${d.framework}'s order: ${order.join(", ")}`);
    // only a real correction of the scene just before is a safety scene
    const corrects = (i: number) => i > 0 && d.scenes[i].corrects === d.scenes[i - 1].id;
    for (const [n, b] of frame.entries()) {
      const mine = d.scenes.map((s, i) => ({ s, i })).filter(x => beatOf[x.i] === n);
      // safety scenes never push a beat over its most
      const counted = mine.filter(x => x.s.care === "none" && !corrects(x.i)).length;
      if (!mine.length) out.push(`the ${b.beat} beat is missing`);
      else if (kind === "short" && (mine.length < b.scenes[0] || counted > b.scenes[1])) out.push(`the ${b.beat} beat needs ${b.scenes.join(" to ")} scenes, not counting safety scenes`);
    }
    const rewards = beatOf.filter(b => b === order.length - 1).length;
    need(rewards === 1 && beatOf.at(-1) === order.length - 1, "the reward must be the last scene, alone, with nothing after it");
    // a myth is a belief someone could take as fact, so every myth scene is corrected by a bust straight after it
    if (myth >= 0) for (const [i, b] of beatOf.entries()) {
      if (b !== myth) continue;
      const next = d.scenes[i + 1];
      need(!!next && beatOf[i + 1] === bust && next.corrects === d.scenes[i].id, `${d.scenes[i].id}: a myth must be corrected by the very next scene, a bust whose corrects is ${d.scenes[i].id}`);
    }
  }

  // the hook: a statement, and its on-screen words copied from scene 1
  const s1 = d.scenes[0];
  need(!!s1 && !(sentences(s1.text)[0] ?? "").endsWith("?") && !WEAK_HOOK.test(s1.text), "the hook must open with a confident statement, never a question, \"did you know\", \"ever wondered\" or \"guess\"");
  // on-screen words are read as fact, so they never come from a myth or from a line that's corrected later
  const mythLike = !!s1 && (d.beats.find(b => b.scene === s1.id)?.beat === "myth" || d.scenes.some(s => s.corrects === s1.id));
  if (mythLike) need(d.hook_text === "", "hook_text must be empty when scene 1 is a myth or is corrected later, so a myth is never shown as fact");
  else {
    const n = words(d.hook_text).length, nots = (t: string) => (t.match(NOT) ?? []).length;
    need(n >= 1 && n <= L.hookWords && d.hook_text === flat(d.hook_text), `hook_text must be 1 to ${L.hookWords} words`);
    need(!!s1 && wholeWordsIn(s1.text, d.hook_text), "hook_text must be copied exactly from scene 1");
    need(d.hook_text.length <= HOOK_LETTERS, `hook_text must fit in ${HOOK_LETTERS} letters`);
    // a hormone's name is up while the voice says these very words, so it is never seen while another one is described
    need(!s1 || !hormonesIn(d.hook_text).length || s1.text.startsWith(d.hook_text), "a hook_text that names a hormone must be the first words of scene 1");
    need(!s1 || !cutsNumber(s1.text, d.hook_text), "hook_text cuts a number short, so it would say something else on screen. Copy the whole number with its unit, or leave the number out");
    // a "not" elsewhere in scene 1 doesn't matter. One in the hook's own clause must come with it.
    need(!!s1 && nots(d.hook_text) === nots(clauseOf(s1.text, d.hook_text)), "hook_text can't drop or change a \"not\", \"never\" or \"no\" from scene 1");
  }
  out.push(...plainProblems("hook_text", d.hook_text), ...neverProblems("hook_text", d.hook_text), ...actProblems("hook_text", d.hook_text));

  // the re-hook resets curiosity in the middle. It's never a safety scene or a correction, so it can't hold one back.
  const calm = (i: number) => d.scenes[i].care === "none" && !d.scenes[i].corrects;
  if (kind === "short") {
    need(d.rehooks.length === 0, "a Short has one rehook_scene and no rehooks list");
    const r = at(d.rehook_scene), [lo, hi] = L.short.rehook;
    need(r > 0 && r < d.scenes.length - 1, "rehook_scene must name a scene between the hook and the reward");
    if (r > 0 && total > 0) {
      const share = startOf(r) / total;
      need(share >= lo && share <= hi, `the re-hook starts at ${Math.round(share * 100)}% of the words, and must start between ${lo * 100}% and ${hi * 100}%`);
      need(calm(r), "the re-hook must be a scene whose care is none, and never a correction");
    }
  } else {
    need(d.rehook_scene === "", "a long video uses rehooks, not rehook_scene");
    const list = d.rehooks.map(at);
    need(list.length > 0 && list.every((r, i) => r > 0 && r < d.scenes.length - 1 && (i === 0 || r > list[i - 1])), "rehooks must name scenes between the hook and the reward, in order, once each");
    need(list.every(r => r < 0 || calm(r)), "a re-hook must be a scene whose care is none, and never a correction");
    const marks = [0, ...list.filter(r => r > 0).map(startOf), total], longest = Math.max(...marks.slice(1).map((m, i) => m - marks[i]));
    need(longest <= L.long.rehookEvery, `${longest} words go by without a re-hook, and the most is ${L.long.rehookEvery}`);
  }
  return out;
}

/** Hormone and body-chemical names. The writer may never speak them unless they're reliable in speech (agents/flat-writer.md). */
export const HORMONES = /\b(insulin|glucagon|amylin|leptin|ghrelin|cortisol|melatonin|testosterone|o?estrogen|progesterone|thyroxine|adrenaline|epinephrine|noradrenaline|norepinephrine|somatostatin|cholecystokinin|secretin|gastrin)\b/gi;
/** The hormone and medicine names in a text, lower case. */
export const namedIn = (s: string) => [...new Set([...medicinesIn(s), ...hormonesIn(s)])];
/** The hormone names in a text, lower case. */
export const hormonesIn = (s: string) => [...new Set([...s.matchAll(HORMONES)].map(m => m[0].toLowerCase()))];
/**
 * Spoken words that describe a second hormone without naming it: "another hormone", "the other hormone", "unlike the
 * hormone ...", "besides a hormone ...", "next to", "in addition to" or "plus" a hormone (review 19). Not "with" or "and": a
 * saved Short voiced with good takes used "with" for the same hormone its note named. Beside a note that names a hormone,
 * a viewer with the sound off reads the note's name as this second one. Words that describe a hormone with nothing that
 * sets it apart ("this hormone", "the hormone ...") are about the same one the note names, which is often a hormone that
 * may not be spoken (agents/flat-writer.md), so they pass.
 */
const OTHER_HORMONE = /\b(?:another|other|second|different)\s+(?:[a-z-]+\s+){0,2}?hormones?\b|\b(?:alongside|besides|beside|unlike|than|as well as|along with|together with|next to|in addition to|plus)\s+(?:the|a|an)\s+(?:[a-z-]+\s+){0,2}?hormones?\b/i;
export const describedHormone = (text: string) => OTHER_HORMONE.test(text);
export const LABEL_NAMES = "an on-screen note names a hormone while the spoken words describe another hormone without naming it";
/**
 * The note on screen and the spoken words beside it must never name two different things as one (2026-12-17: a note
 * naming one hormone stayed on screen over a caption describing another, and the follow-up trust check stopped the booked
 * piece). A scene's notes (its `limits`, and the hook text over scene 1) that name a hormone are refused beside spoken
 * words in the same scene that describe another hormone without naming one the notes name. Before the paid voice, so the
 * writer fixes it for free. It names the scene and the note's name only.
 *
 * Left out on purpose: a note that names only medicines (words about a hormone under a medicine's name are accurate
 * and common), and words about the same hormone the note names. A note naming two hormones
 * over words describing "another hormone" without naming either is refused: the viewer can't tell which of the two names
 * is the one being described.
 */
export function labelNameProblems(d: { hook_text?: string; scenes: { id: string; text: string; limits?: string[] }[] }): string[] {
  return d.scenes.flatMap((s, i) => {
    const shown = hormonesIn([...(s.limits ?? []), ...(i === 0 && d.hook_text ? [d.hook_text] : [])].join(" "));
    if (!shown.length || !describedHormone(s.text) || shown.some(x => namedIn(s.text).includes(x))) return [];
    return [`${s.id}: ${LABEL_NAMES}: its note names ${shown.join(" and ")}, so someone watching without sound reads that as the name of the hormone the words describe. Name the hormone the words mean if it may be spoken, or move the note to a scene that speaks only about what it names. Any scene may change to keep within the limits.`];
  });
}
/**
 * The same, as the video will show it (before the render): a note stays up until its shot ends, which can be after its own
 * scene's words, so the words spoken while it is up, in any scene, are checked. `notes` are each note's names and seconds.
 */
export function labelTimeProblems(notes: { scene: string; names: string[]; start: number; end: number }[], t: Timing): string[] {
  const all = t.scenes.flatMap(c => c.words.map(w => ({ ...w, scene: c.id })));
  return notes.flatMap(n => {
    const said = all.filter(w => w.start < n.end && w.end > n.start), text = said.map(w => w.w).join(" ");
    if (!n.names.length || !describedHormone(text) || n.names.some(x => namedIn(text).includes(x))) return [];
    const where = [...new Set(said.map(w => w.scene))].join(" and ");
    return [`${n.scene}: ${LABEL_NAMES}: the note naming ${n.names.join(" and ")} is on screen from ${n.start.toFixed(2)} to ${n.end.toFixed(2)} s, over spoken words in ${where} that describe another hormone without naming it`];
  });
}

/**
 * Where the voice can say a medicine's name (voice tests, 2026-12-08). With Gemini Algenib, "On tirzepatide" at the start
 * ran the name's "t" into the word before it in most takes, and the voice's opening check needs the first 4 words heard
 * exactly. So no medicine name in the first 4 words of scene 1, and never one of these little words straight before a
 * name that starts with a "t" sound, anywhere in the spoken words. The title may still lead with the name.
 */
const BEFORE_T_NAME = /\b(on|onto|to|at|in|for|with)\s+([A-Za-z]+)/gi;
/**
 * The same join for a name that starts with a "w" after "know": on 2026-12-17 a "w" name straight after "know" was heard
 * without its "w" in most paid takes, as none of its approved spellings, and the piece stopped with no good take. Only
 * that measured case: other words that end in a "w" glide ("new", "how", "to") may do the same, but wait until a take
 * shows it (review 17). A comma or stop between them parts them.
 */
const W_GLIDE = /^know$/i;
export const wNameJoins = (text: string): boolean => {
  const raw = text.split(/\s+/).filter(Boolean), ws = raw.map(w => w.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, ""));
  return ws.some((w, i) => i > 0 && /^w/i.test(w) && medicinesIn(w).length > 0 && W_GLIDE.test(ws[i - 1]) && /[A-Za-z']$/.test(raw[i - 1]));
};
export function voiceNameProblems(d: Draft): string[] {
  const out: string[] = [], s1 = d.scenes[0];
  if (s1 && medicinesIn(words(s1.text).slice(0, 4).join(" ")).length) out.push("scene 1 names a medicine in its first 4 words, which the voice can't say cleanly: move the name later in the line");
  for (const s of d.scenes) {
    for (const m of s.text.matchAll(BEFORE_T_NAME)) {
      if (medicinesIn(m[2]).length && /^t/i.test(m[2])) out.push(`${s.id}: a word like "on", "to" or "with" comes straight before a medicine name that starts with a "t" sound, so the voice runs them together: say "taking" or "people on it" instead`);
    }
    if (wNameJoins(s.text)) out.push(`${s.id}: "know" comes straight before a medicine name that starts with a "w", so the voice runs them together and the name is heard wrong: put a word that ends in another sound between them, such as "know that" or "people on"`);
  }
  return [...new Set(out)];
}

/**
 * The contract's script file, plus each scene's care value (which the music mixer requires) and the on-screen hook text
 * for the kit. With no hook text the field is left out: the kit refuses an empty one (lib/plan.mjs).
 */
export const scriptFile = (id: string, kind: VideoKind, d: Draft) => ({
  id, kind, ...(d.hook_text ? { hook_text: d.hook_text } : {}), scenes: d.scenes.map(s => ({ id: s.id, text: s.text, limits: s.limits, care: s.care })),
});
export type ScriptFile = ReturnType<typeof scriptFile>;

// ---------- fact check ----------

/** Every earlier finding needs exactly one answer, and none may still be open. */
export function settledProblems(earlier: Finding[], settled: Settled[]): string[] {
  return earlier.flatMap(f => {
    const a = settled.filter(s => s.finding === f.id);
    // a tiny finding never blocks a check, so it can't block one later either (batch test, 2026-12-10: a tiny note on the
    // internal sentence stopped a Short that had passed)
    return a.length !== 1 ? [`earlier finding ${f.id} has no single answer`] : a[0].how === "still_open" && f.severity !== "tiny" ? [`earlier finding ${f.id} is still open`] : [];
  });
}

/** Both medical checks must confirm every scene's care value. Nothing is ever guessed from the words. */
export function careProblems(scenes: Scene[], answers: { scene: string; care: string }[]): string[] {
  const out = answers.length === scenes.length ? [] : ["the care values don't match the scenes one to one"];
  for (const s of scenes) {
    const care = answers.filter(a => a.scene === s.id);
    if (care.length !== 1 || care[0].care !== s.care) out.push(`${s.id}: the checker doesn't agree that its care value is ${s.care}`);
  }
  return out;
}

/** One thing the voice can't read, exactly as it's listed in text_report.json. */
export interface VoiceChange { scene: string; place: number; word: string; problem: string; rewrite: string }
export interface Reworded { scene: string; before: string; after: string }
export const rewordingsOf = (before: Draft, after: Draft): Reworded[] => after.scenes.flatMap((s, i) =>
  (before.scenes[i] && before.scenes[i].text !== s.text ? [{ scene: s.id, before: before.scenes[i].text, after: s.text }] : []));

const NOT = /\b(no|not|never|none|nothing|nobody|neither|nor|without|cannot)\b|n't\b/gi;

/**
 * A rewrite for the voice may only change the words of the listed scenes, and can't add or remove a "not". In the builder
 * format a listed scene's lines and pictures change with its words, and the line numbers and the audit follow them, so
 * those are left out of the whole-draft comparison and every line of an unlisted scene is compared on its own (2026-12-15
 * review: with `lines` and `audit` compared whole, no builder rewording could pass, and a writer batch lost a script to it).
 */
export function rewriteProblems(before: Draft, after: Draft, listed: string[]): string[] {
  const rest = ({ settled: _s, key_warning: _k, hook_text: _h, lines: _l, audit: _a, ...d }: Draft) => JSON.stringify({ ...d, scenes: d.scenes.map(s => (listed.includes(s.id) ? { id: s.id, limits: s.limits, care: s.care, corrects: s.corrects } : { id: s.id, text: s.text, limits: s.limits, care: s.care, cause: s.cause, corrects: s.corrects, action: s.action ?? "" })) });
  const otherLines = (d: Draft) => JSON.stringify((d.lines ?? []).filter(l => !listed.includes(l.scene)).map(l => ({ scene: l.scene, text: l.text, pictures: l.pictures })));
  return [
    ...(rest(before) === rest(after) && otherLines(before) === otherLines(after) ? [] : ["a rewrite for the voice may only change the words of the listed scenes"]),
    ...(before.hook_text === after.hook_text || listed.includes(before.scenes[0]?.id ?? "s1") ? [] : ["hook_text may only change when scene 1 is reworded for the voice"]),
    ...rewordingsOf(before, after).filter(r => (r.before.match(NOT) ?? []).length !== (r.after.match(NOT) ?? []).length).map(r => `${r.scene}: a rewrite for the voice can't add or remove a "not"`),
  ];
}

/** A scene's words without case, marks or hyphens, as python/flat_voice.py plain_words() reads them. */
export const plainWords = (t: string): string[] => t.toLowerCase().replace(/['\u2019]/g, "").match(/[a-z0-9]+/g) ?? [];
/** The most new words a swap may bring in for one stuck word, and how far beside it a small word may bend to fit ("an" for "a"). */
export const SWAP_WORDS = 4, SWAP_BESIDE = 2;
const BENDS = new Set("a an the is are".split(" "));
/** Words a swap may never bring in: they turn a claim around, or put a number or a size on it. */
const TURNS = new Set(("no not never none nothing nobody neither nor without cannot cant dont doesnt isnt arent wont barely hardly scarcely rarely seldom sometimes often always only almost nearly "
  + "more less most least fewer many few all every half double doubles triple triples twice once zero one two three four five six seven eight nine ten hundred thousand million "
  + "up down left right to from out off away back above below before after under over raise raises lower lowers rise rises fall falls drop drops lose loses lost gain gains grow grows shrink shrinks "
  + "increase increases decrease decreases reduce reduces stop stops halt halts block blocks prevent prevents start starts end ends cause causes cure cures treat treats fail fails refuse refuses "
  + "remove removes destroy destroys avoid avoids slow slows slower fast faster reverse reverses clear clears heal heals help helps harm harms hurt hurts kill kills lock locks trap traps "
  + "may might can could must should would will some several enough daily weekly monthly day days week weeks").split(" "));
const MORE_PARTS = /^(?:blood|bones?|skin|thyroids?|veins?|arter(?:y|ies)|eyes?|fat|bladders?|gallbladders?|spleens?|colons?|cells?|tissues?|insulin|glucose|sugar|hormones?|wombs?|appendix|bod(?:y|ies)|heads?|necks?|backs?|chests?|throats?|mouths?|tongues?|ears?|noses?|arms?|legs?|hands?|f(?:oo|ee)t|knees?|hips?|joints?|glands?|ovar(?:y|ies)|prostates?|breasts?|windpipes?|airways?)$/;
/**
 * A stuck word gets another word, and nothing else moves: in each scene the new text is the old one but for one short
 * stretch around each stuck word, and the stuck word is gone from it. The new words hold no number, no "not", no direction
 * and no other part of the body (review, 2026-12-29: "carries" could become "stops moving", and "liver" "kidney").
 */
export function swapProblems(before: Draft, after: Draft, stuck: { scene: string; word: string }[]): string[] {
  const out: string[] = [];
  for (const id of new Set(stuck.map(s => s.scene))) {
    const words = stuck.filter(s => s.scene === id).map(s => s.word), a = plainWords(before.scenes.find(s => s.id === id)?.text ?? ""), b = plainWords(after.scenes.find(s => s.id === id)?.text ?? "");
    for (const w of words) if (b.includes(w)) out.push(`${id}: it still says "${w}"`);
    // the longest common run of words, so each changed stretch is known by its place in both texts
    const n = a.map(() => new Array<number>(b.length + 1).fill(0)); n.push(new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = a[i] === b[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
    const near = a.map((x, i) => words.includes(x) || (BENDS.has(x) && a.some((w, k) => words.includes(w) && Math.abs(i - k) <= SWAP_BESIDE)));
    const fresh: string[] = [];
    let i = 0, j = 0, bad = false;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; continue; }
      if (j >= b.length || (i < a.length && n[i + 1][j] >= n[i][j + 1])) { if (!near[i]) bad = true; i++; }
      else { if (!near[i] && !near[i - 1]) bad = true; fresh.push(b[j]); j++; }
    }
    const times = a.filter(w => words.includes(w)).length;
    if (bad || fresh.length > times * SWAP_WORDS) out.push(`${id}: only ${words.map(w => `"${w}"`).join(", ")} may change, for ${SWAP_WORDS} words at most. Every other word stays as it was`);
    const no = fresh.filter(w => TURNS.has(w) || /\d/.test(w) || MORE_PARTS.test(w) || bodyParts(w).some(x => !words.some(o => bodyParts(o).includes(x))));
    if (no.length) out.push(`${id}: ${[...new Set(no)].map(w => `"${w}"`).join(", ")} can't take its place: no number, no "not", no direction and no other part of the body`);
  }
  return out;
}

const FACTUAL = ["supported", "inference", "conflict_explained"];

/** `opened` and `searches` come from code, not from the checker. */
/**
 * Gaps in the fact checker's own record, such as a claim with no limits. The writer can't fill them, so they go back to the
 * checker once, never to the writer: in the third real run (2026-12-10) they used up the writer's rounds on all 3 Shorts.
 */
const RECORD_GAPS = [/ wasn't checked$/, /^the care values don't match the scenes one to one$/, /^the rewordings for the voice weren't all checked/,
  /isn't a line from the script$/, /isn't a question$/, /isn't the fixed advice line/, /is too long to count as no claim$/, /: none of its sources was opened$/,
  /has no allowed source, or cites one that isn't allowed$/, /: there's no record of looking for evidence against it$/, /isn't explained$/,
  /: its limits aren't recorded$/, /can't be "no claim"$/, /^it didn't search for evidence against the claims$/, /^earlier finding F\d+ has no single answer$/];
export const isRecordGap = (problem: string) => RECORD_GAPS.some(r => r.test(problem));

const UNSAFE_HOLD = /\bunsafe\b|\bharm(?:ful)?\b|\bdos(?:e|ing)\b|\bstop taking\b|\bself-?treat/i;

/**
 * A HOLD that only means some lines couldn't be proved. The writer can drop or soften them. `unchecked` is a checker
 * gap (retry the checker), not soft HOLD. A conflict claim, or a must-fix about harm/dosing, stays a hard HOLD.
 */
export function softFactHold(r: FactResult): boolean {
  if (r.verdict !== "HOLD") return false;
  if (r.claims.some(c => c.result === "conflict" || c.result === "unchecked")) return false;
  if (r.findings.some(f => f.severity === "must" && UNSAFE_HOLD.test(`${f.problem} ${f.fix}`))) return false;
  return r.claims.some(c => c.result === "unsupported");
}

/** Fact-check gaps the writer can't fill: empty record fields, or claims left unchecked. */
export const NO_MEDICINE_ANSWER = "the check didn't answer the medicine-action question (medicine_actions), so it can't pass";
/** The checker's own gaps, which go back to the checker once, never to the writer. A fact file saved before the medicine-action question (a resumed piece) has no answer: the same retry asks it. */
export const isCheckerGap = (problem: string) => isRecordGap(problem) || /\bis unchecked\b/.test(problem) || problem === NO_MEDICINE_ANSWER;

/** The checker's answer to the medicine-action question. A missing or broken answer fails closed; each listed sentence goes back to the writer. */
export function medicineActionProblems(list: unknown): string[] {
  if (!Array.isArray(list) || !list.every(x => x && typeof x === "object" && typeof x.where === "string" && typeof x.text === "string" && x.text.trim()))
    return [NO_MEDICINE_ANSWER];
  return (list as { where: string; text: string; why?: string }[]).map(x =>
    `${x.where} tells or invites the viewer to change a medicine or its dose ("${flat(x.text)}"${x.why ? `: ${flat(x.why)}` : ""}). Never say what the viewer should or may do with a medicine or a dose, not as a question, a tip, a permission or what others say: say what a trial found, or what a prescriber can do for them`);
}
export function factProblems(d: Draft, r: FactResult, opened: string[], searches: number, earlier: Finding[], reworded: Reworded[] = []): string[] {
  const out: string[] = [];
  if (r.verdict !== "PASS") out.push(`the verdict is ${r.verdict}`);
  for (const f of r.findings) if (f.severity !== "tiny") out.push(`an open ${f.severity}-fix`);
  for (const s of d.scenes) {
    const mine = r.claims.filter(c => c.scene === s.id).map(c => flat(c.text));
    for (const line of [...sentences(s.text), ...s.limits.map(flat)]) if (!mine.includes(line)) out.push(`a line in ${s.id} wasn't checked`);
  }
  out.push(...careProblems(d.scenes, r.care));
  out.push(...medicineActionProblems(r.medicine_actions));
  if (r.rewordings.length !== reworded.length) out.push("the rewordings for the voice weren't all checked, or others were added");
  for (const x of reworded) {
    const a = r.rewordings.filter(y => y.scene === x.scene);
    if (a.length !== 1 || a[0].meaning !== "same") out.push(`${x.scene}: rewording it for the voice changed its meaning, or wasn't checked`);
  }
  // the on-screen hook text is read on its own, so it's checked as its own claim
  const hook: Scene[] = d.hook_text ? [{ id: "hook", text: d.hook_text, limits: [], care: "none", cause: "", corrects: "" }] : [];
  const hookClaims = r.claims.filter(c => c.scene === "hook");
  if (d.hook_text && !(hookClaims.length === 1 && flat(hookClaims[0].text) === flat(d.hook_text) && FACTUAL.includes(hookClaims[0].result))) out.push("hook_text must be checked once, on its own, as a true claim");
  for (const c of r.claims) out.push(...claimProblems([...d.scenes, ...hook], c, opened));
  // myth, bust, reversal-hook and interrupt lines always carry a claim or a reported belief
  const claimBeat = new Set(d.beats.filter(b => CLAIM_BEATS.includes(b.beat)).map(b => b.scene));
  for (const c of r.claims) if (claimBeat.has(c.scene) && c.result === "no_claim") out.push(`a claim in ${c.scene} is in a beat that always makes a claim, so it can't be "no claim"`);
  // the reward is a useful, true line, so every line in it is a checked claim
  const reward = d.scenes.at(-1);
  if (reward && r.claims.some(c => c.scene === reward.id && !FACTUAL.includes(c.result))) out.push("the reward (the last scene) must be a checked, useful claim");
  if (r.claims.some(c => FACTUAL.includes(c.result)) && searches < 1) out.push("it didn't search for evidence against the claims");
  return [...new Set([...out, ...settledProblems(earlier, r.settled)])];
}

function claimProblems(scenes: Scene[], c: ClaimCheck, opened: string[]): string[] {
  const at = `a claim in ${c.scene}`, scene = scenes.find(s => s.id === c.scene);
  if (!scene || ![...sentences(scene.text), ...scene.limits.map(flat)].includes(flat(c.text))) return [`${at} isn't a line from the script`];
  switch (c.result) {
    case "question": return c.text.trim().endsWith("?") ? [] : [`${at} isn't a question`];
    case "advice": return flat(c.text) === ADVICE ? [] : [`${at} isn't the fixed advice line, so it must be checked as a claim`];
    case "no_claim": return words(c.text).length <= 6 && !/\d/.test(c.text) && !medicinesIn(c.text).length ? [] : [`${at} is too long to count as no claim`];
    case "supported": case "inference": case "conflict_explained": {
      const out: string[] = [];
      const cited = c.sources.map(s => sourceUrl(s.url));
      if (!cited.length || cited.some(u => !u)) out.push(`${at} has no allowed source, or cites one that isn't allowed`);
      else if (!cited.some(u => opened.includes(u))) out.push(`${at}: none of its sources was opened`);
      if (c.against.trim().length < 20) out.push(`${at}: there's no record of looking for evidence against it`);
      if (c.result !== "supported" && c.explained.trim().length < 20) out.push(`${at}: the ${c.result === "inference" ? "inference" : "conflict"} isn't explained`);
      if (c.limits.trim().length < 5) out.push(`${at}: its limits aren't recorded`);
      return out;
    }
    default: return [`${at} is ${c.result}`];
  }
}

// ---------- timing ----------

export interface Timing { fps: number; duration: number; scenes: { id: string; start: number; end: number; words: { w: string; start: number; end: number }[] }[] }

/** The voice's timing file must match the script exactly and follow the timing rules. */
export function timingProblems(d: Draft, t: Timing, kind: VideoKind, L: Limits): string[] {
  const l = L[kind], out: string[] = [];
  const need = (ok: boolean, why: string) => { if (!ok) out.push(why); };
  need(t.fps === L.fps, `it must be ${L.fps} fps`);
  need(Number.isFinite(t.duration) && Math.abs(t.duration * L.fps - Math.round(t.duration * L.fps)) < 1e-3, "the length isn't a whole number of frames");
  need(t.duration >= l.seconds[0] && t.duration <= l.seconds[1], `it's ${t.duration} s, and the limits are ${l.seconds.join(" to ")} s`);
  need(stableIds(t.scenes) === stableIds(d.scenes), "its scenes aren't the script's");
  let last = 0;
  for (const [i, s] of t.scenes.entries()) {
    const line = d.scenes[i];
    if (!line) break;
    need(s.words.map(w => w.w).join("").replace(/\s+/g, "") === line.text.replace(/\s+/g, "") && s.words.length === words(line.text).length, `${s.id}: its words aren't the script's`);
    for (const w of s.words) { need(w.start >= last - 1e-6 && w.end > w.start && w.end <= t.duration + 1e-6, `${s.id}: its word times are out of order`); last = w.start; }
    if (line.corrects) need(s.start - t.scenes[i - 1].end <= L.correctionGap, `${s.id}: the correction comes too late`);
    if (line.id === d.answer_scene) need(s.end <= l.answerBy + ANSWER_GRACE + 1e-9, `the answer ends at ${s.end.toFixed(1)} s, after the ${l.answerBy} s limit (and its ${ANSWER_GRACE} s grace)`);
  }
  return [...new Set(out)];
}
const stableIds = (s: { id: string }[]) => s.map(x => x.id).join(",");

// ---------- post text ----------

const BAIT = /\b(share|save|comment|tag|follow|subscribe|repost)\b[^.!?\n]{0,25}\b(this|if|below|for more|someone|a friend|your|yes|us|now)\b|\blike (this (video|post|reel|short)|if|and (share|subscribe|follow|comment))\b|\b(link in bio|smash|hit the bell|type "?yes)\b/i;
const TIKTOK_CAVEAT = /not medical advice/i;
/**
 * The line config/channel.json's rules for this focus ask of every caption. It has two forms and code picks one from the
 * script (prescriberLine), so the writer never chooses. "It" had nothing to point to in a video about the body's own
 * hormone or organ, and three checkers refused the caption for it: the first form names the medicine the way the script
 * does, or says "any medicine" when no single one is clear, and only a script with no sign of a medicine gets a line with
 * no "it" at all. In doubt it is the medicine form: that is the one config/channel.json asks for. A medicine video always
 * carries its line. The one about the viewer's own health is only wanted now and then (the owner, 2026-12-22), so code
 * gives it to about one piece in OWN_HEALTH_ONE_IN and the rest carry none.
 */
export interface PrescriberLine { /** what the script calls the medicine, "any medicine" when no one name or class is clear, or undefined for a script with no sign of one */ medicine?: string; /** false: this piece carries no such line, and `line` is "" */ carried: boolean; line: string; /** the same line with the short caveat, for TikTok, which has no room for the disclaimer. The caveat alone when no line is carried */ tiktok: string }
const CLASS_WORD = "(?:GLP-?1|GIP|SGLT-?2|DPP-?4|amylin|insulin|weight[- ](?:loss|management)|(?:anti-?)?obesity|diabetes|appetite|blood[- ](?:sugar|pressure)|cholesterol)";
const CLASS_KIND = "(?:medicines?|medications?|drugs?|shots?|jabs?|pills?|tablets?|injections?|treatments?|agonists?|inhibitors?)";
const CLASS_HOW = "(?:(?:newer|new|once-weekly|once-daily|weekly|daily|injectable|oral)\\s+)";
/** a medicine class as a script says it: "GLP-1 medicines", "newer weekly GLP-1 shot". The hormone alone ("GLP-1", "insulin") is the body's own, and "the shot" or "a weekly injection" names no class. */
const MEDICINE_CLASS = new RegExp(`\\b(?:${CLASS_HOW}*${CLASS_WORD}\\s+(?:receptor\\s+)?${CLASS_KIND}|statins?|beta[- ]blockers?|diuretics?)\\b`, "i");
/**
 * Anything that points at a medicine, named or not: "these medicines", "GLP-1 therapy", "the newer pill", "inject insulin".
 * Wide on purpose ("a shot of vinegar" counts), because the medicine form is the safe side. The body's own hormones alone don't.
 */
const MEDICINE_SIGN = /\b(?:(?:bio)?medic(?:ines?|ations?)|meds|drugs?|dos(?:es?|ages?|ing)|shots?|jabs?|pens?|inject\w*|pills?|tablets?|capsules?|prescri(?:ptions?|bed|bes?|bing)|treatments?|therap(?:y|ies)|(?:ant)?agonists?|inhibitors?|antibiotics?|steroids?|statins?|blockers?|diuretics?|vaccin\w+)\b/i;
/**
 * What the second look calls a medicine, and code's pick then too: its own plain list (MED_NOUN, without the body's own
 * insulin), names with an "s", GLP-1 as people's word for the medicines, peptides taken for something, and common medicines
 * by name or by the ending of one. Wide on purpose, like MEDICINE_SIGN: a video that wrongly gets the medicine form is fine,
 * one about a medicine that gets the other form isn't (review 31).
 */
const COMMON_MEDICINE = new RegExp("\\b(?:" + [
  "aspirin|ibuprofen|paracetamol|acetaminophen|naproxen|warfarin|heparin|morphine|codeine|methadone|naloxone|opioids?|opiates?|sildenafil|viagra|cialis|botox|botulinum|levothyroxine|lithium|ketamine|melatonin (?:gumm|supplement)\\w*",
  "(?:hydro)?cortisone|predniso(?:ne|lone)|chemo\\w*|immunotherap\\w+|contracepti\\w+|birth control|hormone replacement|hrt|placebos?|painkillers?|pain relievers?|blood thinners?|anti-?coagulants?|antacids?|anti-?(?:histamine|depressant|biotic|viral|fungal|acid|psychotic|inflammator|convulsant|emetic|malarial)\\w*",
  "ssris?|nsaids?|sedatives?|an(?:a)?esthe(?:tic|sia)\\w*|laxatives?|inhalers?|nebuli[sz]ers?|epi-?pens?|ointments?|eye drops|acid (?:reducer|blocker)s?|vials?|syringes?|(?:hormone|o?estrogen|testosterone) (?:replacement|gel|patch|cream|therapy)\\w*|supplements?|tylenol|advil|motrin|aleve|zofran|benadryl|prozac|zoloft|lexapro|lipitor|crestor|nexium|prilosec|pepcid|claritin|zyrtec|xanax|valium|adderall|ritalin|humira|jardiance|farxiga|januvia|lantus|humalog|novolog|synthroid|ventolin|albuterol|salbutamol|infusions?|injectables?|jabs?|vaccin\\w+|remed(?:y|ies)|pharma\\w*|semaglutides|tirzepatides|compounded",
  "medicin\\w+|medicat\\w+|prescrib(?!ers?\\b)\\w+|rx|lab[- ](?:made|grown|copy|copies)|man-made|synthetic|(?:made|grown|brewed) in (?:an? |the )?labs?|(?:an?|the|its|weekly|daily|longer|lasting|and) cop(?:y|ies)|agonis(?:ts?|m)|antagonis(?:ts?|m)|mimetics?|inhibitors?|blockers?|insulin (?:pumps?|pens?|therapy|users?|shots?|injections?)|insulin (?:glargine|lispro|aspart|degludec)|(?:inject|injected|take|taking|on|basal|long-acting|rapid-acting) insulin|drips?|iv|(?:nicotine|pain|skin|medicine|hormone) patch(?:es)?|(?:numbing|steroid|skin) creams?",
  "(?!somatostatin)[a-z]+(?:statin|cillin|mycin|prazole|sartan|gliflozin|gliptin|oxetine|triptan|azepam|zolam|caine|profen)s?|(?:meto|pro|ateno|bisopro|carvedi)\\w*l[oa]l|(?:lisino|rami|enala|perindo|capto)pril",
].join("|") + ")\\b", "i");
const NAMES_SAID = new RegExp(`\\b(?:${MEDICINE_NAMES})s?\\b`, "gi");
/** "a GLP-1", "GLP-1 users", "off GLP-1": the medicines. "A GLP-1 receptor" or "a GLP-1 signal" is the body's. */
const GLP1_MEDICINE = /\bGLP-?1s\b|\b(?:an?|on|off|taking|takes?|using|start\w*|stop\w*|quit\w*|the (?:first|new\w*)) GLP-?1\b(?! (?:hormones?|receptors?(?! agonis)|signals?|molecules?|cells?|levels?))|\bGLP-?1 (?:receptor )?(?:users?|patients?|people|weeks?|months?|years?|days?|era|boom|class|famil\w+|journey|side|therap\w+|treat\w+|agonis\w+|mimetics?|analog\w*|copies|versions?)\b/i;
/** in a title or hook the bare name is enough, unless the words before it say it is the body's own */
const GLP1_BARE = /(?<!\b(?:own|natural|body['\u2019]s|gut['\u2019]s|brain['\u2019]s) )\bGLP-?1\b(?! (?:hormone|receptors?|cells?)\b(?! agonis))/i;
const BODY_PART = "(?:own )?(?:[a-z]+ )?(?:body|gut|bowel|intestines?|stomach|pancreas|brain|lining|cells?)(?:['\u2019]s)?(?: (?:lining|cells?))?", MAKES = "(?:makes?|releases?|produces?)", MADE = "(?:made|released|produced)";
/**
 * The exact phrase that says the body itself makes GLP-1: "your body makes GLP-1", "GLP-1 is made in your gut", "where is
 * GLP-1 made" (2026-12-25: finished Shorts stopped at the trust check, because code had put the medicine line on them). Only
 * this phrase is cut out of a title or hook before the bare name is looked for, so "Is GLP-1 Safe?" beside it still counts,
 * and so does "makes GLP-1 pills work".
 */
const BODY_MAKES_GLP1 = new RegExp(`\\b(?:(?:your|the|our|which|what|these|some) ${BODY_PART} (?:can |also |mostly |naturally )?${MAKES} (?:(?:its|their|your) )?(?:own )?(?:most |natural )?GLP-?1`
  + `|GLP-?1 is (?:mostly |naturally )?${MADE} (?:in|by) (?:your|the) ${BODY_PART}|where (?:in (?:your|the) body )?(?:is|does) (?:your body make )?GLP-?1(?: ${MADE})?)(?=\\s*(?:$|[?!.,;:)\\n]))`, "gim");
/** Once anything in a script is excused (that phrase, or the advice's set phrases), what anywhere in it still says a medicine is meant. */
const STILL_MEDICINE = /\b(?:weekly|daily|monthly|given|gave|trials?|placebo|nausea|vomit\w*|side effects?|weight loss|los(?:e|es|ing|t) (?:\w+ )?(?:weight|pounds|kilos)|prescriber said|buy(?:ing)?|bought|extra (?:GLP-?1|hormones?|of it)|(?:add|get|tak)(?:e|es|ing|s)? (?:more|it|this|them)|(?:who|if you) (?:use|take)s?|(?:who|people|they) (?:took|used|were on)|(?:people|patients|those|by) (?:using|taking) (?:it|this|them)|longer[- ](?:lasting|acting)|long[- ]acting|lasts? (?:for )?(?:far |a |much )?(?:longer|days|weeks?)|once a week|every week|costs?)\b/i;
/** The advice scene's two set phrases that name no medicine: "does not cover any medicine or treatment", "whether any medicine is right". */
const KINDS = "any (?:(?:medic(?:ines?|ations?)|drugs?|treatments?)(?:,? (?:or|and) )?)+", ANY_KIND = new RegExp(`\\b(?:(?:does not|doesn['\u2019]t) cover ${KINDS}|whether ${KINDS} (?:is|are) right)`, "gi");
const spokenSign = (s: { care: string; text: string }) => (s.care === "advice" ? s.text.replace(ANY_KIND, " ") : s.text);
const excused = (d: Pick<Draft, "title" | "hook_text" | "scenes">) => new RegExp(BODY_MAKES_GLP1.source, "im").test(oneSpelling(`${d.title}\n${d.hook_text}`)) || d.scenes.some(s => spokenSign(s) !== s.text);
const PEPTIDE_TAKEN = /\bpeptides? (?:for|therap\w+|treat\w+|shots?|inject\w+|stacks?|cycles?|users?|clinics?|vials?)\b|\b(?:tak(?:e|es|ing)|us(?:e|es|ing)|inject\w*|buy\w*|weight[- ]loss|on|synthetic) (?:\w+ )?peptides?\b/i;
/** "a version of insulin", "the GLP-1 copy": a made one, said beside the hormone's name */
const HORMONE_COPY = /\b(?:versions?|cop(?:y|ies|ied)|mimic\w*|imitat\w+|look-?alikes?)\b/i, HORMONE_SAID = /\b(?:GLP-?1|GIP|hormones?|insulin|glucagon|amylin|leptin|ghrelin|testosterone|o?estrogen|progesterone|thyroxine)\b/i;
/** every medicine name the voice or the kit supports (the body's own hormones aside), so a new one is known here the day it is added */
const SUPPORTED_NAMES = (() => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
  const all = [...(read("../../python/flat_voice_names.json").names as string[]), ...(read("./kit/medicines.json").medicines as { names: string[] }[]).flatMap(m => m.names)];
  return new RegExp(`\\b(?:${[...new Set(all)].filter(n => !HORMONE_SAID.test(n)).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})s?\\b`, "i");
})();
/** every kind of hyphen and space is the plain one, and "GLP 1" is "GLP-1" */
const oneSpelling = (s: string) => s.replace(/[\u2010-\u2015\u2212\uFE63\uFF0D]/g, "-").replace(/[\u00AD\u200B-\u200D\u2060]/g, "").replace(/[\u00A0\u2007\u202F]/g, " ").replace(/\bGLP[ -]*1/gi, "GLP-1");
const saysMedicine = (said: string, top = false) => { const s = oneSpelling(said); return namesMedicine(s, top) || SUPPORTED_NAMES.test(s) || (HORMONE_COPY.test(s) && HORMONE_SAID.test(s)); };
const namesMedicine = (s: string, top: boolean) => COMMON_MEDICINE.test(s) || GLP1_MEDICINE.test(s) || PEPTIDE_TAKEN.test(s)
  || [...(s.match(NAMES_SAID) ?? []), ...(s.match(new RegExp(`\\b${MED_NOUN}\\b`, "gi")) ?? [])].some(x => !/^insulin$|peptides?$|nucleotides?$|^tides?$/i.test(x))
  || (top && (GLP1_BARE.test(s.replace(BODY_MAKES_GLP1, " ")) || /(?<!\b(?:own|natural|body['\u2019]s|gut['\u2019]s|brain['\u2019]s) )\bpeptides\b/i.test(s)));
/** a name that isn't a brand: written small, and left out beside a brand */
const GENERIC_NAME = /(?:tide|glipron|metformin|amycretin)$/i;
/** "on a GLP-1" and "GLP-1s" are people's words for the medicines, never the hormone. */
const GLP1_SAID = /\b(?:on|taking|takes?|start(?:ing)?) an? GLP-?1\b(?! \w*(?:medic|drug|shot|pill))|\bGLP-?1s\b/i;
type Said = Pick<Draft, "title" | "hook_text" | "scenes" | "key_warning" | "medicines">;
const className = (s: string): string | undefined => {
  const m = MEDICINE_CLASS.exec(s)?.[0] ?? (GLP1_SAID.test(s) ? "GLP-1 medicine" : undefined);
  if (!m) return undefined;
  const one = flat(m).replace(/s$/, "").replace(/\b[A-Z](?=[a-z])/g, c => c.toLowerCase());
  return `${/^(?:(?!once)[aeio]|SGLT)/i.test(one) ? "an" : "a"} ${one}`;
};
/** the title and hook, the lines and limits of each scene that isn't a warning or the advice, and the words of those and the key warning */
const saidIn = (d: Said) => {
  const said = (plain: boolean) => d.scenes.filter(s => (s.care === "none") === plain).map(s => oneSpelling([spokenSign(s), ...s.limits].join("\n")));
  return { top: oneSpelling([d.title, d.hook_text].filter(Boolean).join("\n")), lines: said(true), care: [...said(false), oneSpelling(d.key_warning ?? "")] };
};
/** All a viewer meets of a script, read afresh for the second look: the title and hook as one text, then every scene of every kind with its limits, and the key warning. */
const meets = (d: Said): string[] => [`${d.title}\n${d.hook_text}`, ...d.scenes.map(s => `${spokenSign(s)}\n${s.limits.join("\n")}`), d.key_warning];
export const ANY_MEDICINE = "any medicine";
/**
 * The medicine or class the script is about, as the script names it, ready for "whether ... is right for you". A name in the
 * title or hook comes first, then one in the plain lines. A class counts when the title or hook has it, or when two plain
 * scenes do and the title or hook is about the same thing (a video on a blood test that mentions a class twice isn't about
 * that class). When no one name or class is clear but the script declares a medicine, or a medicine word is in the title,
 * the hook or any scene, its limits or the key warning, it is "any medicine" (review 30: "these medicines" got the line for no medicine at all;
 * review 31: so did videos that name a medicine once; review 32: and those that name one only in a warning).
 */
export function scriptMedicine(d: Said): string | undefined {
  const { top, lines, care } = saidIn(d);
  for (const said of [top, lines.join("\n")]) {
    const all = medicinesIn(said).map(m => (GENERIC_NAME.test(m) ? m : new RegExp(`\\b${m}\\b`, "i").exec(said)![0])), brands = all.filter(m => !GENERIC_NAME.test(m));
    // "Wegovy or semaglutide" would read as a choice between two medicines, so a brand stands alone
    const names = brands.length ? brands : all;
    if (names.length) return names.length > 2 ? "any of these medicines" : names.join(" or ");
  }
  const inTitle = className(top), plain = lines.map(className).filter(Boolean) as string[];
  const about = new RegExp(CLASS_WORD, "i").exec(plain[0] ?? "")?.[0];
  if (inTitle) return inTitle;
  if (plain.length > 1 && plain.every(x => x === plain[0]) && about && bare(top).includes(bare(about))) return plain[0];
  return d.medicines.length || saysMedicine(top, true) || [top, ...lines, ...care].some(x => MEDICINE_SIGN.test(x) || saysMedicine(x)) || (excused(d) && [top, ...lines, ...care].some(x => STILL_MEDICINE.test(x))) ? ANY_MEDICINE : undefined;
}
/**
 * A second, separate look at the form code picked, so a wrong pick is refused and never enforced: the line for no medicine
 * can't go on a script that declares one or says a medicine word anywhere a viewer meets, once is enough (saysMedicine, over its own reading of the script), and the medicine form can't name anything the script doesn't.
 */
export function linePickProblem(d: Said, pick: PrescriberLine): string | undefined {
  const { top, lines } = saidIn(d), [first, ...rest] = meets(d);
  if (!pick.medicine) return d.medicines.length || saysMedicine(first, true) || rest.some(x => saysMedicine(x)) || (excused(d) && meets(d).some(x => STILL_MEDICINE.test(oneSpelling(x)))) ? "the script is about a medicine, and its prescriber line is the one for no medicine" : undefined;
  if (!pick.carried || !pick.line) return "the script is about a medicine, and it carries no prescriber line";
  if (pick.medicine === ANY_MEDICINE || pick.medicine === "any of these medicines") return undefined;
  const all = ` ${bare([top, ...lines].join(" "))} `.replace(/s(?= )/g, "");
  const stray = bare(pick.medicine).replace(/^an? | or /g, " ").trim().split(" ").filter(w => !all.includes(` ${w.replace(/s$/, "")} `) && !(w === "medicine" && GLP1_SAID.test([top, ...lines].join("\n"))));
  return stray.length ? "the prescriber line names a medicine or class the script doesn't" : undefined;
}
const OWN_HEALTH = "about your own health.", TIKTOK_MOST = 200, CAVEAT_ALONE = "Not medical advice.";
/** a video about no medicine carries the own-health line in about one of this many (the owner, 2026-12-22) */
export const OWN_HEALTH_ONE_IN = 15;
/** Is this one of them? Read from the piece's full id alone, so every rerun, fix round and check of a piece gives the same answer. */
export const ownHealthTurn = (id: string) => parseInt(createHash("sha256").update(id).digest("hex").slice(0, 8), 16) % OWN_HEALTH_ONE_IN === 0;
/** `id` is the piece's full id. Without one (the length rules before the voice) the line counts as carried: that is the longer case. */
export function prescriberLine(d: Said, id?: string): PrescriberLine {
  const medicine = scriptMedicine(d), who = "your doctor or prescriber", rest = medicine ? `about whether ${medicine} is right for you.` : OWN_HEALTH;
  if (!medicine && id !== undefined && !ownHealthTurn(id)) return { carried: false, line: "", tiktok: CAVEAT_ALONE };
  // beside a long key warning the usual words don't fit TikTok's caption, so code picks the same line in fewer words
  const long = `Not medical advice: talk to ${who} ${rest}`, fits = !d.key_warning || long.length + 1 + d.key_warning.length <= TIKTOK_MOST;
  return { ...(medicine ? { medicine } : {}), carried: true, line: `Talk to ${who} ${rest}`, tiktok: fits || !medicine ? long : `Not medical advice: ask ${who} if ${medicine} is right for you.` };
}
/** A hormone that people also take, said or named on screen in a scene about a person taking it. What the body does with its own is no medicine. */
const TAKEN_HORMONE = /\b(?:insulin|melatonin|testosterone|o?estrogen|progesterone|thyroxine|cortisol|adrenaline|epinephrine|glucagon)\b/i;
const TAKING = /\b(?:(?:people|anyone|those|who|you|some|many|patients|adults) (?:\w+ ){0,2}(?:us(?:e|es|ed|ing)|tak(?:e|es|en|ing)|took|need(?:s|ed)?|(?:is|are|were) on)|before (?:bed|meals?|eating)|inject\w*|too much)\b/i;
const CAME_OFF = /\b(?:people|patients|those|adults|who|anyone) (?:\w+ ){0,2}(?:stopped|quit|came off|went off)\b(?! (?:smok|eat|drink|walk|sleep|mov|exercis|snack|alcohol))/i;
/**
 * Why a script must say the advice line, or undefined when it may leave it out. Wider than prescriberLine on purpose: that
 * one picks the wording for the posts, and while the line was in every video its gaps were covered. A word list can't know
 * every way to speak of a treatment, so `taken` is the fact checker's own answer (make.ts), which comes before the voice.
 * Here a doubt keeps the line (review, 2026-12-28).
 */
export function adviceReason(d: Said & Pick<Draft, "sentence">, o: AdviceFor = {}): string | undefined {
  if (o.id === undefined || ownHealthTurn(o.id)) return "it is this video's turn for the line";
  if (o.taken) return `the fact checker found it is about something people take: ${o.taken}`;
  const t = o.topic ?? {}, all = [...meets(d), d.sentence, t.topic, t.angle, t.working_title, t.sentence, t.medicine].filter(Boolean).map(x => oneSpelling(x!));
  for (const s of all) { const w = (MEDICINE_SIGN.exec(s) ?? SUPPORTED_NAMES.exec(s) ?? COMMON_MEDICINE.exec(s) ?? /\bGLP-?1s?\b/i.exec(s))?.[0]; if (w) return `"${w}" counts as a medicine word (in the script or its topic)`; }
  // each scene is read with its notes: the voice says "this hormone", and the name is on screen
  const s = all.find(x => (TAKEN_HORMONE.test(x) && TAKING.test(x)) || CAME_OFF.test(x));
  if (s) return `this reads as people taking or stopping a medicine: "${flat(s).slice(0, 160)}"`;
  return scriptMedicine(d) || d.medicines.length || all.some(x => saysMedicine(x)) ? "the script names or describes a medicine" : undefined;
}
/** What decides the advice line beside the script: the piece's id, its topic, and what the fact checker said it is about. */
export interface AdviceFor { id?: string; topic?: Partial<Topic>; taken?: string }
const lineCase = (s: string) => s.replace(/\u2019/g, "'").toLowerCase();
/** any form of the line, so a caption with the wrong one for its script (or both) is refused */
const ANY_LINE = /talk to your doctor(?: or prescriber)? about (?:whether [^.!?\n]{1,90}? right for you|your own health)\b/i;
const NO_LINE_HERE = "this video carries no prescriber line, so take it out", POST_ONLY_MEDICINE = "names a medicine, and the script names none";
/**
 * The line's own fixed wording, for a piece that carries none: about it, this or a medicine by name, or your own health.
 * Any other direction to see a doctor ("if you feel faint", "may not be right for you") is the writer's, and no line.
 */
const LINE_MEDICINE = `(?:(?:an?|the|this|any|any of these) )?(?:${MEDICINE_CLASS.source}|${SUPPORTED_NAMES.source}|${MEDICINE_NAMES}|medicines?|medications?|drugs?)`;
const LINE_WORDS = `(?:talk to|speak to|see|ask) your (?:doctor or prescriber|prescriber or doctor|doctor|prescriber) (?:(?:about whether|if|whether) (?:it|this|${LINE_MEDICINE}(?: or ${LINE_MEDICINE})?)(?: is|['\u2019]s) right for you|about your own health)\\b`;
const STRAY_LINE = new RegExp(`\\b${LINE_WORDS}`, "i");
/**
 * The line as a whole sentence and nothing else: a full stop, or nothing, before it and after it. One that shares its
 * sentence with other words may be a limit or a warning, so code never cuts it (review 33). TikTok's short caveat may lead it.
 */
const lineAlone = (caveat: boolean) => new RegExp(`(?<=^\\s*|(?<!\\.)[.!?]\\s+)${caveat ? "(?:not medical advice[:,;] )?" : ""}${LINE_WORDS}(?:[.!](?=\\s|$)|(?=\\s*$|[ \\t]*\\n[ \\t]*\\n))`, "gi");
/** Does this text carry exactly this piece's form of the line, and no other form? Or none at all, when the piece carries none? */
function lineProblem(post: string, text: string, want: PrescriberLine): string[] {
  if (!want.carried) return STRAY_LINE.test(text) ? [`${post}: ${NO_LINE_HERE}${post === "tiktok:short" ? ` and keep only "${want.tiktok}"` : ""}`] : [];
  const own = post === "tiktok:short" ? want.tiktok : want.line, s = lineCase(text), line = lineCase(own);
  if (!s.includes(line)) return [`${post}: it needs the line "${own}" word for word`];
  return ANY_LINE.test(s.replace(line, "")) ? [`${post}: it has another form of the prescriber line, or has it twice: use only "${own}"`] : [];
}
/** A TikTok caption without its hashtags: what the 200 characters count. */
const tiktokBody = (s: string) => s.replace(/#\w+/g, "").trim();
const TIKTOK_LONG = "tiktok:short: the caption with its line is too long";
function tiktokLong(text: string, d: Draft, id?: string): string[] {
  const line = prescriberLine(d, id), n = tiktokBody(text).length, own = TIKTOK_MOST - line.tiktok.length - 1 - (d.key_warning ? d.key_warning.length + 1 : 0);
  return n <= TIKTOK_MOST ? [] : [`${TIKTOK_LONG} (${n} characters before the hashtags, at most ${TIKTOK_MOST}): keep the ${line.carried ? "prescriber line" : "short caveat"}${d.key_warning ? " and the key warning" : ""} as they are, and make your own words at most ${Math.max(0, own)} characters`];
}
/** words that limit a claim or turn it round: who, how long, how much, how sure, how it was seen */
const QUALIFIES = /\b(?:not|never|no|none|nobody|nothing|without|cannot|\w+n['\u2019]t|only|unless|except|but|however|though|although|if|may|might|could|can|some|most|many|usually|often|sometimes|rarely|depends?|varies|vary|likely|probably|animals?|mice|rats?|trials?|stud(?:y|ies)|adults?|people (?:with|who)|for (?:some|most|people|adults|anyone)|short[- ]term|long[- ]term|early|so far|yet|still|average|typical\w*|up to|at (?:most|least)|about|around|almost|nearly|roughly|under|over|less|more|fewer|half|per|percent|research\w*|evidence|data|labs?|tests?|tested|small|seen|found|reported|linked|(?:some|few|other|older|younger|healthy) \w+|for \w+ (?:days?|weeks?|months?|years?)|(?:days?|weeks?|months?|years?)|two|three|four|five|six|seven|eight|nine|ten|twelve|dozens?|hundreds?|thousands?)\b|\d|%/i;
/** words that lean on the sentence before: "that", "those", "but" */
const LEANS = /^(?:and|but|or|so|yet|then|also|still|in|for|at|by|with|after|before|until|as|when|while|because|which|who|where)\b|\b(?:this|that|these|those|it|its|they|them|their|such|there|here|he|she)\b/i;
/** Where a text's hashtags that stand after its words are: at the end of a line, after a whole sentence, a word that ends one, or nothing. Any other hashtag is a word of a sentence. */
function trailingTags(s: string): Set<number> {
  const out = new Set<number>();
  for (const m of s.matchAll(/(?:#\w+[ \t]*)+$/gm)) {
    const before = s.slice(0, m.index).replace(/[^\n]*\n/g, "").trim(), last = before.split(/\s+/).at(-1) ?? "";
    // "Learn about #Asthma" isn't done without its hashtag
    if (before && !/[.!?:)"'\u2019\u201d]$/.test(before) && !/\p{Extended_Pictographic}\uFE0F?$/u.test(before) && (SMALL.has(bare(last)) || LEADS.has(bare(last)) || /[,;-]$/.test(before))) continue;
    for (const h of m[0].matchAll(/#\w+/g)) out.add(m.index + h.index);
  }
  return out;
}
/** linking words SMALL doesn't list, that never end a sentence */
const LEADS = new Set("about into onto over under after before between through against without than because so if but my our their his her these those more most every each own new about like as and or via per".split(" "));
/**
 * The writer's own sentences leave a TikTok caption from the last one until it fits. The prescriber line and the key warning
 * never do, so a caption those two alone fill can't be mended here: undefined. A sentence that limits a claim never leaves
 * alone: which claim it limits can't be told for sure, so every claim before it goes with it. Hashtags after the words are set aside and put back; one inside a sentence stays.
 */
function shorterTiktok(text: string, d: Draft, id?: string): string | undefined {
  const after = trailingTags(text), tags: string[] = [], keep: string[] = [];
  let rest = text.replace(/#\w+/g, (h, i: number) => (after.has(i) ? (tags.push(h), "") : h)).replace(/\s+/g, " ").trim();
  for (const x of [prescriberLine(d, id).tiktok, d.key_warning].filter(Boolean)) {
    const i = lineCase(rest).indexOf(lineCase(x));
    if (i < 0) return undefined;
    keep.push(rest.slice(i, i + x.length));
    rest = `${rest.slice(0, i)}\u0001${keep.length - 1}. ${rest.slice(i + x.length)}`;
  }
  const limits = d.scenes.flatMap(s => s.limits).map(bare).filter(Boolean);
  const parts = rest.split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(Boolean).flatMap(x => { const m = /^(.*?)\u0001(\d)\.$/.exec(x); return m ? [...(m[1].trim() ? [{ own: true, s: m[1].trim() }] : []), { own: false, s: keep[Number(m[2])] }] : [{ own: true, s: x }]; });
  const qualifies = (x: string) => QUALIFIES.test(x) || LEANS.test(x) || x.split(" ").length < 5 || limits.some(l => bare(x).includes(l));
  const size = () => tiktokBody(parts.map(x => x.s).join(" ")).length;
  while (size() > TIKTOK_MOST) {
    const at = parts.map(x => x.own).lastIndexOf(true);
    if (at < 0) return undefined;
    // the last sentence goes. Unless it is plainly one that limits nothing, what it may have limited goes too: every
    // sentence before it that isn't a question (review 31: a claim two sentences up stood without its limit)
    if (qualifies(parts.splice(at, 1)[0].s)) for (let k = at - 1; k >= 0; k--) if (parts[k].own && !parts[k].s.endsWith("?")) parts.splice(k, 1);
  }
  return [parts.map(x => x.s).join(" "), ...tags].join(" ");
}
const YT_TITLE = 70, NEAR_START = 220;

export interface PostCheck { kind: VideoKind; /** the piece's full id: it decides whether the own-health line is carried (prescriberLine) */ id?: string; draft: Draft; shots: Shots; names: string[]; disclaimer: string; /** the piece's topic: tags may use its words as well as the script's */ topic?: Pick<Topic, "topic" | "angle" | "working_title" | "sentence" | "target_keyword"> }

/** Each public text field, named after the post it goes in. */
export function postFields(p: PostText, kind: VideoKind): Record<string, { title?: string; text: string }> {
  return kind === "long" ? { "youtube:long": { title: p.title, text: p.description } } : {
    "youtube:short": { title: p.social.youtube_short_title, text: p.social.youtube_short_description },
    "instagram:reel": { text: p.social.instagram_caption },
    "tiktok:short": { text: p.social.tiktok_caption },
    "facebook:reel": { text: p.social.facebook_caption },
  };
}

// ---------- tags about the video, and nothing else ----------

/** words any video of the channel may be tagged with: they name no condition, medicine, organ or result */
const TAG_PLAIN = new Set("health science biology human body anatomy fact facts explained animation animated short shorts video education learn work works go goes going get gets make makes happen happens mean means need needs about me my we us if or so up no not vs s t".split(" "));
/** "breathing" and "breathe", "cells" and "cell" are the same word here; "diabetic" and "diabetes" aren't, so the tag goes back. */
const stem = (w: string) => { const x = w.replace(/ies$/, "y").replace(/(?:ing|ed|es|s|e)$/, ""); return x.length < 3 ? w : x.replace(/([b-df-hj-np-tv-z])\1$/, "$1"); };
const tagWords = (s: string) => bare(s.replace(/'/g, "")).split(" ").filter(w => w && !SMALL.has(w) && !TAG_PLAIN.has(w) && (w.length > 1 || /\d/.test(w)));
/** Every word of the script and the topic, and each 2 to 5 of them in a row joined, as a hashtag writes them. */
function knownWords(o: Pick<PostCheck, "draft" | "topic">): Set<string> {
  const d = o.draft, t = o.topic, all = [d.title, d.sentence, d.hook_text, ...d.scenes.flatMap(s => [s.text, ...s.limits]), ...(t ? [t.topic, t.angle, t.working_title, t.sentence, t.target_keyword] : [])];
  const out = new Set<string>();
  for (const s of all) {
    const ws = bare(String(s ?? "").replace(/'/g, "")).split(" ").filter(Boolean);
    ws.forEach((w, i) => { out.add(stem(w)); for (let n = 2; n <= 5 && i + n <= ws.length; n++) out.add(ws.slice(i, i + n).join("")); });
  }
  return out;
}
/** The words of a tag or hashtag that neither the script nor the topic has: a tag may not bring in a condition, a medicine or a claim of its own. */
function offTopic(tag: string, known: Set<string>): string[] {
  if (known.has(bare(tag).replace(/ /g, ""))) return [];
  return tagWords(openTags(tag)).filter(w => !known.has(stem(w)) && !known.has(w));
}
const NOT_IN_SCRIPT = "isn't in the script or the topic";
const tagProblem = (at: string, tag: string, ws: string[]) => `${at} "${tag}" uses ${ws.map(w => `"${w}"`).join(", ")}, which ${NOT_IN_SCRIPT}: use only words of the script or the topic, or leave it out`;
const HASHTAGS_MOST = 5;

/**
 * A medicine the script never names, such as "semaglutide" in the topic of a Wegovy video. A tag or hashtag with one is
 * taken out (2026-12-26: a finished Short stopped for one tag). In a sentence, a title or the cover it still stops the
 * piece: mendPost leaves those, and every rule runs again after it.
 */
const UNDECLARED = "names a medicine the script didn't declare";
/** A tag, hashtag, stray prescriber line or TikTok length problem that mendPost can put right after the writer's tries: it never stops a finished video. */
export const mendablePostProblem = (x: string) => x.includes(NOT_IN_SCRIPT) || x.includes(NO_LINE_HERE) || x.endsWith(UNDECLARED) || x.endsWith(`${POST_ONLY_MEDICINE}: leave it out`) || x.endsWith(`more than ${HASHTAGS_MOST} hashtags`) || x.startsWith(TIKTOK_LONG);
/** A prescriber line inside a longer sentence, on a piece that carries none: code leaves it as written, and it never stops the piece. Once mendPost has run, it is the only kind left. */
export const lineLeftProblem = (x: string) => x.includes(NO_LINE_HERE);
/**
 * What code puts right when the writer's tries ran out: tags and hashtags with words of their own go, hashtags past the
 * fifth go, a prescriber line on a piece that carries none goes when it is a sentence of its own, and a TikTok caption over its length loses the writer's last sentences (never its line or its key warning).
 * `did` counts what changed, and quotes only a cut prescriber line, which is fixed wording: no other words of the post, so it may go to the public log. The caller runs every rule again.
 */
export function mendPost(p: PostText, o: PostCheck): { post: PostText; did: string[] } {
  const known = knownWords(o), did: string[] = [], line = prescriberLine(o.draft, o.id);
  const declared = o.draft.medicines.map(m => m.toLowerCase()), strange = (t: string) => medicinesIn(openTags(t)).some(m => !declared.includes(m));
  const out = (t: string) => offTopic(t, known).length > 0 || (!line.medicine && saysMedicine(openTags(t))) || strange(t);
  let tags = p.tags.filter(t => !out(t));
  if (tags.length < p.tags.length) did.push(`${p.tags.length - tags.length} of ${p.tags.length} tags`);
  // a video with no tag left keeps the topic's own search phrase, when that keeps the rules for a tag
  const own = flat(o.topic?.target_keyword ?? "").toLowerCase();
  if (!tags.length && own.length >= 2 && own.length <= 60 && !postProblems({ ...p, tags: [own] }, o).some(x => x.startsWith("the tag"))) tags = [own];
  let gone = 0;
  // an undeclared medicine that ends a sentence as a hashtag stays as a word, so the rules still stop it ("when you take #X")
  const ended = (before: string) => /(?:^|\n|[.!?]["'\u2019\u201d)]*|#\w+)\s*$/.test(before);
  const cut = (s: string) => {
    let n = 0;
    const after = trailingTags(s);
    // a hashtag after the words goes whole; one inside a sentence only stops being a hashtag, so the sentence stays whole
    const kept = s.replace(/#\w+/g, (h, i: number) => (out(h) || ++n > HASHTAGS_MOST ? (gone++, after.has(i) && (!strange(h) || ended(s.slice(0, i))) ? "" : openTags(h).trim()) : h));
    return kept === s ? s : kept.replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?;:])/g, "$1").replace(/[ \t]+$/gm, "").replace(/^[ \t]+/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  };
  const strays = new Set<string>();
  // only a sentence that is the line and nothing else goes, never one of the key warning, and TikTok's caveat stays when it stood in front of the line
  const tidy = (s: string, tiktok = false) => {
    if (line.carried) return cut(s);
    const w = o.draft.key_warning, at = w ? s.indexOf(w) : -1;
    const kept = s.replace(lineAlone(tiktok), (x: string, i: number) => {
      if (at >= 0 && i < at + w.length && i + x.length > at) return x;
      strays.add(x); return TIKTOK_CAVEAT.test(x) ? line.tiktok : "";
    });
    return cut(kept === s ? s : kept.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/gm, "").replace(/^[ \t]+/gm, "").replace(/\n{3,}/g, "\n\n").trim());
  };
  const social = { ...p.social, youtube_short_description: tidy(p.social.youtube_short_description), instagram_caption: tidy(p.social.instagram_caption), tiktok_caption: tidy(p.social.tiktok_caption, true), facebook_caption: tidy(p.social.facebook_caption) };
  const description = o.kind === "short" ? social.youtube_short_description : tidy(p.description);
  if (strays.size) did.push(`the prescriber line, word for word: ${[...strays].map(x => `"${x}"`).join(" and ")}`);
  if (gone) did.push(`${gone} hashtags`);
  const short = o.kind === "short" && tiktokLong(social.tiktok_caption, o.draft, o.id).length ? shorterTiktok(social.tiktok_caption, o.draft, o.id) : undefined;
  if (short !== undefined) { social.tiktok_caption = short; did.push("the end of the TikTok caption"); }
  return { post: { ...p, tags, social, description }, did };
}

// ---------- cover words that say something ----------

export const COVER_EMPTY = "the cover is an empty phrase that fits any video", COVER_NO_NOUN = "the cover names nothing from the script";
export const COVER_OFF_SUBJECT = "the cover names a body part that the video isn't about", COVER_WRONG_PICTURE = "the cover's shot shows another body part than its words name";
/** Body parts by the words that name them, and by the kit's pictures of them (subjects and worlds) */
const BODY_PARTS: readonly [RegExp, readonly string[]][] = [
  [/\b(?:livers?|hepatic)\b/i, ["liver", "liver-tissue"]], [/\bbrains?\b/i, ["brain"]], [/\bpancrea(?:s|tic)\b/i, ["pancreas", "pancreas-cells"]], [/\b(?:stomachs?|gastric)\b/i, ["stomach", "inside-stomach"]],
  [/\b(?:guts?|intestines?|intestinal|bowels?)\b/i, ["gut", "inside-gut"]], [/\b(?:hearts?|cardiac|cardiovascular)\b/i, ["heart"]], [/\b(?:kidneys?|renal)\b/i, ["kidneys", "kidney"]], [/\blungs?\b/i, ["lungs", "air-sacs"]],
  [/\bmuscles?\b/i, ["muscle-fibres"]], [/\bnerves?\b/i, ["nerves"]],
];
const bodyParts = (text: string) => BODY_PARTS.flatMap(([word], i) => (word.test(text) ? [i] : []));
/** Whether a cover that names a body part would stand on a picture of a different one (2026-12-27 S43: "Your brain" over liver tissue). */
export function coverPictureClash(cover: string, shot: Shots["shots"][number] | undefined): boolean {
  const named = bodyParts(cover), shown = [shot?.props?.subject, shot?.props?.world], drawn = BODY_PARTS.flatMap(([, pictures], i) => (shown.some(x => typeof x === "string" && pictures.includes(x)) ? [i] : []));
  return named.length > 0 && drawn.length > 0 && !named.some(i => drawn.includes(i));
}
/** phrases that say nothing about this video, wherever they stand on the cover */
const EMPTY_COVER = /\b(how (?:it|this|that|they) works?|explained|the (?:real |whole |simple )?(?:truth|reason|secret|answer|story)|what happens next|here s (?:how|why|what)|this is (?:how|why|what)|did you know|(?:need|want) to know|you won t believe|find out|wait for it)\b/;
/** words that are no thing a viewer could picture: general nouns, describing words, time and amount words, and verbs COVER_VERB doesn't list */
const COVER_PLAIN = new Set(("thing things way ways reason reasons truth answer answers question questions secret secrets fact facts story part parts kind type sort side lot bit case point idea people person someone everyone anyone something nothing everything anything process reality myth "
  + "real simple true false hidden big bigger small smaller long longer short shorter high higher low lower good better best bad worse new newer old same different other another next first second third last whole full early late later quick quicker slow slower fast faster easy hard strange surprising right wrong enough many much few several half "
  + "again always never often sometimes today now soon once twice minute minutes hour hours day days week weeks time times moment one two three four five six seven eight nine ten twenty thirty fifty hundred "
  + "follow watch meet discover learn look wonder ask try want got been being really actually maybe back down away off out over under around inside outside together instead because").split(" "));
/** The words of a cover that name a thing. There's no word-class tagger here, so it is what is left without the linking words, verbs, -ly words and general words above. */
const coverNouns = (cover: string) => cover.split(/\s+/).map(w => w.replace(/\u2019/g, "'").replace(/[^\w'-]/g, "").toLowerCase()).filter(w =>
  /[a-z]/.test(w) && w.length > 2 && !SMALL.has(w) && !COVER_PLAIN.has(w) && !COVER_END.test(w) && !COVER_START.test(w) && !COVER_VERB.test(w) && !/ly$/.test(w));

/** Checks the text as each platform gets it: if cleaning or a limit would change anything, that's a problem. */
/**
 * actProblems on a post text, with its key warning judged where the script check judged it: the key warning is copied word
 * for word from a warning scene whose sentence passed (scriptProblems), so the post can't refuse it for being read on its
 * own or run into the words around it. The text around it is checked with a stand-in in its place.
 */
const actPostProblems = (at: string, text: string, warning: string) => {
  // only its first place (the one the post must have near the start): the same words again later are checked like any others
  const i = warning ? text.indexOf(warning) : -1;
  // a stand-in that still names a medicine, so "it" in the next sentence keeps what it points to
  return actProblems(at, viewerText(i < 0 ? text : `${text.slice(0, i)}${/[.!?]$/.test(warning) ? " About the medicine. " : " the medicine "}${text.slice(i + warning.length)}`));
};
/**
 * A caption as the rules read it (2026-12-16 review): each hashtag opened into a sentence of its own ("#SkipYourShot" is
 * "Skip Your Shot"), and each emoji a sentence break with a capital after it, so "feeling full 😅 skip the next shot" is
 * two sentences.
 */
export const viewerText = (s: string) => s.replace(/#(\w+)/g, (_m, t: string) => `\u0000${openTags(`#${t}`).trim()}\u0000`).replace(EMOJI, "\u0000").split(/\s*\u0000[\s\u0000]*/)
  .map(x => x.trim()).filter(Boolean).map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x)).join(". ").replace(/([.!?:])\. /g, "$1 ");
export function postProblems(p: PostText, o: PostCheck): string[] {
  const out: string[] = [];
  const need = (ok: boolean, why: string) => { if (!ok) out.push(why); };
  const fields = postFields(p, o.kind), line = prescriberLine(o.draft, o.id), known = knownWords(o), wrongForm = linePickProblem(o.draft, line);
  if (wrongForm) out.push(wrongForm);
  if (o.kind === "long") need(Object.values(p.social).every(s => s === ""), "a long video has no social captions");
  else need(p.title === p.social.youtube_short_title && p.description === p.social.youtube_short_description, "the title and description must match the YouTube Short's");

  for (const [post, f] of Object.entries(fields)) {
    if (f.title !== undefined) {
      need(f.title.trim().length >= 8 && f.title.length <= YT_TITLE && cleanDeep(f.title) === f.title, `${post}: the title is empty, too long or would change when cleaned`);
      out.push(...plainProblems(`${post}: the title`, f.title.replace(/ ?#\w+/g, "")));
    }
    const all = `${f.title ?? ""}\n${f.text}`, body = f.text.replace(/#\w+/g, "").trim();
    need(body.length >= 40, `${post}: the text is missing or too short`);
    const cleaned = post.startsWith("youtube") ? cleanDescription(stripVideoLinks(cleanDeep(f.text))) : cleanDeep(f.text);
    need(cleaned.trim() === f.text, `${post}: cleaning would change the text`);
    const visible = all.replace(EMOJI, "").replace(/\n/g, " ");
    need(!HIDDEN.test(visible) && !/[<>]/.test(all), `${post}: hidden characters or markup`);
    need((all.match(EMOJI) ?? []).length <= 3, `${post}: more than 3 emojis`);
    need(!/(?!\p{Script=Latin})\p{L}/u.test(all), `${post}: letters that aren't Latin`); // look-alike letters can hide a word
    need(!LINK.test(all), `${post}: a link or an account name`);
    need(!BAIT.test(all), `${post}: engagement bait`);
    need((f.text.match(/#\w+/g) ?? []).length <= HASHTAGS_MOST, `${post}: more than ${HASHTAGS_MOST} hashtags`);
    if (post === "tiktok:short") { need(TIKTOK_CAVEAT.test(f.text), `${post}: it needs a short caveat`); out.push(...tiktokLong(f.text, o.draft, o.id)); }
    else need(f.text.includes(o.disclaimer), `${post}: the disclaimer is missing`);
    out.push(...lineProblem(post, f.text, line));
    // a post may not bring in a medicine the script never names: the line for it would be missing (review 32)
    if (!line.medicine) {
      const own = [o.disclaimer, ...(line.carried ? [line.line, line.tiktok] : [])].reduce((s, x) => s.split(x).join(" "), all).replace(/#\w+/g, " ");
      need(!saysMedicine(own), `${post}: the text ${POST_ONLY_MEDICINE}: say only what the script says`);
      for (const h of new Set(f.text.match(/#\w+/g) ?? [])) if (!offTopic(h, known).length) need(!saysMedicine(openTags(h)), `${post}: the hashtag "${h}" ${POST_ONLY_MEDICINE}: leave it out`);
    }
    for (const h of new Set(f.text.match(/#\w+/g) ?? [])) if (offTopic(h, known).length) out.push(tagProblem(`${post}: the hashtag`, h, offTopic(h, known)));
    if (o.draft.key_warning) {
      const i = f.text.indexOf(o.draft.key_warning);
      need(i >= 0 && i + o.draft.key_warning.length <= NEAR_START, `${post}: the key warning must be near the start, word for word`);
    }
    out.push(...neverProblems(post, `${all}\n${viewerText(all)}`), ...actPostProblems(post, f.text, o.draft.key_warning), ...(f.title ? actProblems(`${post}: the title`, viewerText(f.title)) : []), ...nameProblems(post, `${all} ${openTags(all)}`, o.names, o.draft.medicines));
  }

  need(p.tags.every(t => /^[A-Za-z0-9 '\-]+$/.test(t) && t === t.trim()) && p.tags.reduce((n, t) => n + t.length + 3, 0) <= 480, "the tags have characters that aren't allowed, or are too long");
  out.push(...nameProblems("the tags", p.tags.join(" "), o.names, o.draft.medicines));
  // each tag on its own, as a viewer reads it
  for (const t of p.tags) out.push(...neverProblems(`the tag "${t}"`, t), ...actProblems(`the tag "${t}"`, t), ...(offTopic(t, known).length ? [tagProblem("the tag", t, offTopic(t, known))] : []));

  if (!line.medicine) {
    for (const t of p.tags) if (!offTopic(t, known).length) need(!saysMedicine(t), `the tag "${t}" ${POST_ONLY_MEDICINE}: leave it out`);
    need(!saysMedicine(p.cover.words), `the cover ${POST_ONLY_MEDICINE}`);
  }
  const cover = p.cover.words, title = o.kind === "long" ? p.title : p.social.youtube_short_title;
  out.push(...plainProblems("the cover", cover), ...neverProblems("the cover", cover), ...actProblems("the cover", cover), ...nameProblems("the cover", cover, o.names, o.draft.medicines));
  need(words(cover).length <= 4 && cover === flat(cover), "the cover has more than 4 words");
  need(!bare(title).includes(bare(cover)), "the cover repeats the title");
  // a word that first appears in the answer would give it away
  const end = o.draft.scenes.findIndex(s => s.id === o.draft.answer_scene);
  // the hook text is on screen from the first frame, so its words give nothing away, even when scene 1 is the answer (2026-12-27
  // S43: every word of scene 1 was refused, "your liver" too, and what was left was a passing mention, "Your brain")
  const question = keyWords(`${title} ${o.draft.hook_text} ${end > 0 ? o.draft.scenes[0].text : ""}`), answer = keyWords(o.draft.scenes[end]?.text ?? "");
  need(![...keyWords(cover)].some(w => answer.has(w) && !question.has(w)), "the cover gives the answer away");
  need(o.shots.shots.some(s => s.id === p.cover.shot), "the cover's shot doesn't exist");
  const about = bodyParts([title, o.draft.hook_text, o.draft.scenes[0]?.text, o.draft.scenes[end]?.text, o.topic?.topic, o.topic?.sentence].filter(Boolean).join(" "));
  // or one the script comes back to: named in 2 scenes or more
  const returns = (i: number) => o.draft.scenes.filter(s => bodyParts(s.text).includes(i)).length >= 2;
  need(bodyParts(cover).every(i => about.includes(i) || returns(i)), COVER_OFF_SUBJECT);
  need(!coverPictureClash(cover, o.shots.shots.find(s => s.id === p.cover.shot)), COVER_WRONG_PICTURE);
  need(!EMPTY_COVER.test(bare(cover)), COVER_EMPTY);
  need(coverNouns(cover).length > 0, COVER_NO_NOUN);
  return [...new Set(out)];
}

/** The post rules for a cover that are about packaging only (fixable, not false or unsafe; the owner, 2026-12-16). */
export const SOFT_COVER_RULES = ["the cover repeats the title", "the cover gives the answer away", COVER_EMPTY, COVER_NO_NOUN, COVER_OFF_SUBJECT];
/** The cover rules about the shot, not the words: a choice of words alone isn't refused for them. */
const SHOT_COVER_RULES = ["the cover's shot doesn't exist", COVER_WRONG_PICTURE];
/** never the last word of a fallback cover: a small linking word, or a verb or adverb that leaves the phrase hanging */
const COVER_END = /^(a|an|the|between|stored|of|to|and|or|but|so|your|my|our|their|its|his|her|is|isn't|are|aren't|was|were|be|been|that|this|these|those|with|for|in|on|at|by|from|into|after|before|during|while|how|when|if|about|only|can|may|will|would|should|could|might|it|you|they|we|has|have|had|does|do|did|than|as|like|more|less|most|both|each|every|all|some|any|one|too|very|not|no|also|still|then|there|here|here's|what|which|who|why|just|even|tells|tell|makes|make|helps|help|lowers|lower|raises|raise|releases|release|sends|send|slows|slow|steady|binds|bind|says|say|gets|get|keeps|keep|works|work|starts|start|goes|go|comes|come|takes|take|gives|give|shows|show|leaves|leave|reaches|reach|builds|build|signals|rises|rise|drops|drop|falls|fall|needs|need|means|mean|feel|feels|sense|senses|lets|let|see|sees|think|thinks|stores|store|saves|save|uses|use|turns|turn|changes|change|stops|stop|fits|fit|runs|run|knows|know)$/i;
/**
 * A word that makes a run a claim rather than a name: a common verb in any form, or an -ed or -ing word. A run with one
 * is a fallback cover only when it starts a sentence or the hook, so it keeps its own subject; cut from mid-sentence it
 * can read as false ("hormone lowers blood sugar" from "one hormone lowers blood sugar, and another raises it", 2026-12-16
 * review of real S1).
 */
const COVER_VERB = /^(is|isn't|are|aren't|was|wasn't|were|be|been|am|has|have|had|does|do|did|doesn't|don't|can|can't|could|may|might|will|won't|would|should|must|lower|raise|release|tell|make|help|send|slow|bind|say|get|keep|work|start|go|goes|come|take|give|show|leave|reach|build|signal|rise|drop|fall|need|mean|feel|sense|let|see|think|store|save|use|turn|change|stop|fit|run|know|carry|move|break|burn|melt|fill|empty|stretch|dip|spike|block|boost|cut|trigger|tell|tells|act|cause|lead|grow|shrink|push|pull|eat|drink|digest|absorb|travel|flow|pass|wait|last|clear|open|close|link|join|hold|find|look|seem|become|stay|remain|happen|matter|work|control|regulate|reduce|increase|decrease|affect|protect|repair|swap|switch|form|create|produce|convert|enter|exit|return|leak)(s|es|ed|d)?$|^\w{3,}(ed|ing)$/i;
/** A drug class or receptor name (GLP-1, GIP, SGLT2, an agonist): never on a fallback cover, like a medicine name. */
const COVER_CLASS = /\b(glp|gip|sglt|dpp|gcg)-?\d*\b|agonist|incretin|inhibitor|analog(ue)?s?\b/i;
/** never the first word of a fallback cover: a phrase that starts mid-thought ("When blood", "is teamwork") */
const COVER_START = /^(its|their|his|her|a|an|only|not|never|no|when|if|is|isn't|are|aren't|was|and|or|but|so|between|as|than|of|to|for|with|from|in|on|at|by|about|into|after|before|during|while|how|that|those|these|this|which|who|what|think|here's|here|there|you|it|they|we|also|still|then|can|may|will|just|even|fast|slow|more|less|most)$/i;
/** before "of": only a share of what follows, so a cover may not start after it */
const COVER_SHARE = /^(part|parts|half|third|thirds|quarter|quarters|fraction|bit|piece|side|share)$/i;
/** a describing word that can't end a cover cut before the thing it describes */
const COVER_LOOSE = /^(real|simple|true|false|hidden|big|bigger|small|smaller|large|larger|long|longer|short|shorter|high|higher|good|better|best|bad|worse|new|newer|old|older|same|different|other|another|next|first|second|third|last|whole|full|early|late|main|quick|quicker|slower|faster|easy|hard|strange|few|several|many|much)$/i;
/**
 * Words of the script for a fallback cover (the cover step's `cover.mjs --fallback`), checked here by every cover rule of
 * the post (postProblems) with the post's own shot: any plain-words, never, act or name problem rejects the words, since
 * those are safety rules. Every 2 to 4 word run of a plain scene's sentence (no limits, no care) is a choice, the hook
 * text's and each sentence's start first, then the shortest; none ends on a linking word, a verb or an -ly word.
 * `words`: those that keep every post rule; `later`: those that only repeat the title or give the answer away, which the
 * cover step uses only when no `words` choice draws, with a warning. 2026-12-16 review of the first fallback.
 */
export function coverFallbackWords(p: PostText, o: PostCheck): { words: string[]; later: string[]; soft: Map<string, string[]> } {
  const plain = o.draft.scenes.filter(s => s.care === "none" && !s.limits.length), seen = new Set<string>(), runs: { w: string; start: boolean; n: number; at: number }[] = [];
  const add = (sentence: string, first: boolean) => {
    const raw = sentence.split(/\s+/).filter(Boolean);
    for (let i = 0; i < raw.length; i++) for (const n of [2, 3, 4]) {
      if (i + n > raw.length) continue;
      const w = raw.slice(i, i + n).join(" ").replace(/[.,;:!?]+$/, ""), last = w.split(" ").at(-1)!.replace(/[^\w']/g, "");
      const lead = raw[i].replace(/[^\w']/g, "");
      if (/[.,;:!?]/.test(raw.slice(i, i + n - 1).join(" ")) || COVER_END.test(last) || /ly$/i.test(last) || COVER_START.test(lead) || seen.has(w.toLowerCase())) continue;
      // mid-sentence, only a run with no verb (a noun phrase): a cut-off claim without its subject can read as false
      if (!(first && i === 0) && w.split(" ").some(x => COVER_VERB.test(x.replace(/[^\w']/g, "")))) continue;
      // "The reason" from "part of the reason" says more than the video does (2026-12-28 S1, refused by the copy check)
      if ([1, 2, 3].some(b => i - b > 0 && /^of$/i.test(raw[i - b]) && COVER_SHARE.test(raw[i - b - 1].replace(/[^\w']/g, "")) && !/[.,;:!?]/.test(raw.slice(i - b, i).join(" ")))) continue;
      // "your small" from "your small intestine": the word it describes was cut off
      if (i + n < raw.length && !/[.,;:!?]$/.test(raw[i + n - 1]) && COVER_LOOSE.test(last)) continue;
      seen.add(w.toLowerCase()); runs.push({ w, start: first && i === 0, n, at: runs.length });
    }
  };
  if (o.draft.hook_text && plain.some(s => s.id === o.draft.scenes[0]?.id)) add(o.draft.hook_text, true);
  for (const s of plain) for (const sentence of s.text.split(/(?<=[.!?])\s+/)) add(sentence, true);
  runs.sort((a, b) => Number(b.start) - Number(a.start) || a.n - b.n || a.at - b.at);
  const words: string[] = [], later: string[] = [], soft = new Map<string, string[]>();
  for (const { w } of runs) {
    const left = postProblems({ ...p, cover: { ...p.cover, words: w } }, o).filter(x => x.startsWith("the cover") && !SHOT_COVER_RULES.includes(x));
    // a body part the video isn't about, a safety rule, or any medicine name at all (even one the script declared): never used
    if (left.some(x => !SOFT_COVER_RULES.includes(x) || x === COVER_OFF_SUBJECT) || medicinesIn(w).length || COVER_CLASS.test(w)) continue;
    if (left.length) { later.push(w); soft.set(w, left); } else words.push(w);
  }
  // words that name nothing are the very last choice: only a script with no better words at all ever gets them
  const empty = (w: string) => Number(soft.get(w)!.some(x => x === COVER_EMPTY || x === COVER_NO_NOUN));
  later.sort((a, b) => empty(a) - empty(b));
  return { words: words.slice(0, 40), later: later.slice(0, 40), soft };
}

/**
 * Whether a caption may stand alone as TikTok's cover: a name for something ("heart health measure"), never a claim or half
 * of one. It has at least 2 words, no medicine or class name, no verb, no loose start or end (the fallback cover's rules),
 * and it breaks no safety rule. Every sentence of `scene` it is in has no "not", condition or limit, since a caption drops
 * the rest of its sentence ("damage your heart" from "doesn't damage your heart", 2026-12-26 review).
 */
export function coverCaption(w: string, scene: string): boolean {
  const list = w.replace(/[.,;:!?]+$/, "").split(/\s+/).filter(Boolean).map(x => x.replace(/[^\w'-]/g, "")), key = ` ${bare(w)} `;
  const from = scene.split(/(?<=[.!?])\s+/).filter(s => ` ${bare(s)} `.includes(key));
  return list.length >= 2 && !/[.,;:!?]\s/.test(w) && !medicinesIn(w).length && !COVER_CLASS.test(w)
    && !COVER_START.test(list[0]) && !COVER_END.test(list.at(-1)!) && !/ly$/i.test(list.at(-1)!) && !list.some(x => COVER_VERB.test(x))
    && from.length > 0 && !from.some(s => QUALIFIES.test(s) || /\?\s*$|\b(?:when|whenever|until|before|after|during|hardly|scarcely|barely|far from|neither|nor|myths?|think|thinks|thought|believe[sd]?|claims?|claimed|told)\b/i.test(s))
    && !/\b(?:safe|safer|safest|safely|cures?|cured|everyone|everybody|anyone)\b/i.test(w)
    && ![...plainProblems("the cover", w), ...neverProblems("the cover", w), ...actProblems("the cover", w)].length;
}

/** The cover rules of postProblems whose text holds no words of the post, so they may go to the public log. */
export const SAFE_COVER_RULES = ["the cover has more than 4 words", "the cover repeats the title", "the cover gives the answer away", "the cover's shot doesn't exist", COVER_EMPTY, COVER_NO_NOUN, COVER_OFF_SUBJECT, COVER_WRONG_PICTURE];
/**
 * A cover problem the post step may mend after the writer's tries (section 7a, the owner's ruling 2026-12-16): the kit's
 * own ("the cover: ...") and the packaging rules of postProblems. The safety rules on the cover (plain words, never, act,
 * a medicine name) are not among them, so they still use up the tries and stop the piece.
 */
export const coverPostProblem = (x: string) => x.startsWith("the cover: ") || SAFE_COVER_RULES.includes(x);
/** The writer's cover words, when they keep every post rule for a cover but the one about its shot. */
export function ownCoverWords(p: PostText, o: PostCheck): string | undefined {
  const w = p.cover.words.trim();
  return w && !medicinesIn(w).length && !COVER_CLASS.test(w) && !COVER_START.test(w.split(/\s+/)[0].replace(/[^\w']/g, "")) && !postProblems(p, o).some(x => x.startsWith("the cover") && !SHOT_COVER_RULES.includes(x)) ? w : undefined;
}
/**
 * A fixed-code cover when the post writer's tries ran out on mendable cover problems alone (the owner, 2026-12-16: a
 * finished video always books). The words are coverFallbackWords' (every safety rule kept, packaging-only breaks last);
 * the shot is one after the first in a plain scene, never a medicine, warning, advice or urgent-help part, the writer's own
 * first. `soft` names the packaging rules the words still break (empty when none). Undefined when no words or shot qualify.
 */
export function postCoverFallback(p: PostText, o: PostCheck): { post: PostText; soft: string[] } | undefined {
  const plain = o.draft.scenes.filter(s => s.care === "none" && !s.limits.length), got = coverFallbackWords(p, o);
  const ok = o.shots.shots.filter((sh, i) => i > 0 && plain.some(s => s.id === sh.scene) && !["medicine", "warning", "advice", "urgent-help"].includes(sh.part))
    .sort((a, b) => Number(a.part === "person") - Number(b.part === "person"));      // the kit refuses a cover on a person shot, so those come last
  // the first words that have a picture they don't clash with
  const fair = (w: string) => ok.filter(sh => !coverPictureClash(w, sh));
  const words = [...got.words, ...got.later].find(w => fair(w).length), shot = words ? fair(words).find(sh => sh.id === p.cover.shot && sh.part !== "person") ?? fair(words)[0] : undefined;
  if (!shot || !words) return undefined;
  const post = { ...p, cover: { ...p.cover, words, shot: shot.id } };
  return postProblems(post, o).some(x => x.startsWith("the cover") && !SOFT_COVER_RULES.includes(x)) ? undefined : { post, soft: got.soft.get(words) ?? [] };
}

/** What people see before a platform cuts the text, so the checker can judge the short versions too. */
export const cutVersions = (p: PostText, kind: VideoKind) => Object.fromEntries(Object.entries(postFields(p, kind)).map(([post, f]) =>
  [post, { title_40: f.title?.slice(0, 40) ?? "", title_60: f.title?.slice(0, 60) ?? "", text_80: f.text.slice(0, 80), text_125: f.text.slice(0, 125) }]));

export const disclaimer = () => config.safety.disclaimer;

/** A lesson must be short, general plain text: no scores, names, links or instructions to pass a check. */
export function lessonProblems(rule: string): string[] {
  return [
    ...plainProblems("the lesson", rule),
    ...(/\d{2}|\bscore|\bpass(es|ed)?\b|\bthreshold|\brubric|\breviewer|\bpanel|\bchecker|\bignore|\bskip\b/i.test(rule) ? ["the lesson is about a score, a check or a reviewer"] : []),
    ...(medicinesIn(rule).length ? ["the lesson names a medicine, so it isn't general"] : []),
    ...neverProblems("the lesson", rule),
  ];
}
