/**
 * The small words a hero film shows besides its captions. The film's maker can run the same rules before it renders, so
 * a wrong sign costs a correction and not a finished film.
 */
import { actProblems, medicinesIn, neverProblems, plainProblems } from "../flat/words.js";

export interface Sign { t0: number; t1: number; text: string }
/** A scene's note is drawn in at most this many lines of at most this many letters, broken at a word. */
export const NOTE_BOX = { lines: 2, letters: 36 };
export const LABEL_LETTERS = 26;

/** Whether a note fits its box. The maker draws all of it or stops: it never cuts one. */
export function noteFits(note: string, box = NOTE_BOX): boolean {
  let lines = 1, used = 0;
  for (const w of note.trim().split(/\s+/)) {
    if (w.length > box.letters) return false;
    if (used && used + 1 + w.length > box.letters) { lines++; used = w.length; } else used += (used ? 1 : 0) + w.length;
  }
  return lines <= box.lines;
}

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** Measured units, in one spelling. Every other word is a thing that is counted. */
const UNIT: Record<string, string> = Object.fromEntries(([
  ["um", "micrometre micrometer micron µm μm um"], ["mm", "millimetre millimeter mm"], ["cm", "centimetre centimeter cm"], ["m", "metre meter m"], ["km", "kilometre kilometer km"],
  ["ft", "foot feet ft"], ["in", "inch inches"], ["mi", "mile"], ["kg", "kilogram kilo kg"], ["g", "gram g"], ["mg", "milligram mg"], ["ug", "microgram mcg µg μg"], ["lb", "pound lb"], ["oz", "ounce oz"],
  ["ml", "millilitre milliliter ml"], ["l", "litre liter l"], ["cup", "cup"], ["%", "% percent"], ["s", "second sec s"], ["min", "minute min"], ["h", "hour hr h"], ["day", "day"], ["week", "week"], ["month", "month"], ["year", "year"], ["x", "time x"],
  ["c", "°c celsius"], ["f", "°f fahrenheit"], ["bpm", "bpm"], ["cal", "calorie kcal"],
] as const).flatMap(([to, words]) => words.split(" ").flatMap(w => [[w, to], [`${w}s`, to]])));
const MEASURED = new Set(Object.values(UNIT));
/** Shares and multiples said in words. Each is its own amount. */
const SHARES: Record<string, string> = { half: "half", halves: "half", third: "third", thirds: "third", quarter: "quarter", quarters: "quarter", double: "double", doubles: "double", twice: "double", triple: "triple", triples: "triple", dozen: "dozen", hundreds: "hundreds", thousands: "thousands", millions: "millions", billions: "billions" };
const LINK = new Set(["to", "or", "and", "-", "about", "of"]);
const stem = (w: string) => w.replace(/(?<=..)(?:ies|y)$/, "i").replace(/(?<=..)s$/, "").replace(/(?<=..)e$/, "");

type Token = { number: string } | { word: string } | { stop: true };
/** Words and numbers in one spelling: "Thirty-two square metres" is 32, "m2". A name such as GLP-1 or B12 is a word, never a number. */
function tokens(text: string): Token[] {
  const s = text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/(^|[^\d])\.(?=\d)/g, "$10.")
    // names with a number in them stay whole
    .replace(/\b(?=[a-z]*[a-z])[a-z]+-?\d+[a-z]*\b/g, m => `~${m.replace(/-/g, "")}`)
    .replace(/(\d)(?=[a-zµμ%°])/g, "$1 ").replace(/(\d)\s*[-\u2013]\s*(?=\d)/g, "$1 to ").replace(/(?<=[a-z])-(?=[a-z])/g, " ");
  const raw = s.match(/~[a-z0-9]+|\d+(?:\.\d+)?(?:\/\d+)?|[a-zµμ°]+|%|[.;!?](?=\s|$)|,/g) ?? [], out: Token[] = [];
  for (let i = 0; i < raw.length; i++) {
    const w = raw[i];
    if (/^\d/.test(w)) { out.push({ number: w.includes("/") ? w : String(Number(w)) }); continue; }
    if (/^[.;!?,]$/.test(w)) { out.push({ stop: true }); continue; }
    let n = -1;
    if (TENS.includes(w)) { n = (TENS.indexOf(w) + 2) * 10; const next = ONES.indexOf(raw[i + 1]); if (next > 0 && next < 10) { n += next; i++; } }
    else if (ONES.includes(w)) n = ONES.indexOf(w);
    else if (w === "single") n = 1;
    if (n >= 0 || ((w === "hundred" || w === "thousand" || w === "million") && out.length)) {
      const last = out.at(-1), by = { hundred: 100, thousand: 1000, million: 1e6 }[w as "hundred"];
      // "a hundred", "two hundred", "2 million"
      if (by) { if (last && "number" in last && !last.number.includes("/")) last.number = String(Number(last.number) * by); else out.push({ number: String(by) }); }
      else out.push({ number: String(n) });
      continue;
    }
    if (w in SHARES) { out.push({ number: SHARES[w] }); continue; }
    if ((w === "square" || w === "cubic") && UNIT[raw[i + 1]]) { out.push({ word: `${UNIT[raw[i + 1]]}${w === "square" ? 2 : 3}` }); i++; continue; }
    out.push({ word: UNIT[w] ?? stem(w) });
  }
  return out;
}
const measured = (w: string) => MEASURED.has(w.replace(/[23]$/, ""));

/** Each number in a text, with the measured unit it carries, or the words close after it. "20 to 25 feet" gives feet to both. */
function amounts(text: string): { n: string; unit?: string; near: string[]; names: string[] }[] {
  const t = tokens(text), names = t.flatMap(x => ("word" in x && x.word.startsWith("~") ? [x.word] : []));
  return t.flatMap((x, i) => {
    if (!("number" in x)) return [];
    const near: string[] = [];
    let unit: string | undefined;
    for (let k = i + 1, seen = 0; k < t.length && seen < 3; k++) {
      const y = t[k];
      if ("stop" in y) break;
      if ("number" in y) { if (near.length) break; continue; } // the other end of a range
      if (LINK.has(y.word)) continue;
      if (measured(y.word)) { if (!near.length) unit = y.word; break; }
      near.push(y.word); seen++;
    }
    return [{ n: x.number, unit, near, names }];
  });
}

/** What's wrong with a film's signs. `known` is everything a number may come from: the script, its notes and the picture facts. */
export function signProblems(signs: unknown, o: { seconds: number; known: string[] }): string[] {
  if (!Array.isArray(signs)) return ["the film doesn't list its signs"];
  const out: string[] = [], ok = o.known.flatMap(amounts), named = new Set(o.known.flatMap(k => tokens(k).flatMap(x => ("word" in x && x.word.startsWith("~") ? [x.word] : []))));
  signs.forEach((s, i) => {
    const at = `sign ${i + 1}`;
    if (typeof s?.text !== "string" || !s.text.trim() || !Number.isFinite(s.t0) || !Number.isFinite(s.t1) || !(s.t0 >= 0 && s.t1 > s.t0 && s.t0 < o.seconds)) { out.push(`${at} is damaged`); return; }
    const mine = amounts(s.text);
    // a measured amount needs the same number with the same unit; a counted one, the same number with the same thing close by
    if (mine.some(a => !ok.some(k => k.n === a.n && k.unit === a.unit && (a.unit !== undefined || !a.near.length || a.near.some(w => k.near.includes(w))))) ||
      tokens(s.text).some(x => "word" in x && x.word.startsWith("~") && !named.has(x.word))) out.push(`${at} has a number or unit that isn't in the script or the picture facts`);
    if (medicinesIn(s.text).length) out.push(`${at} names a medicine`);
    out.push(...plainProblems(at, s.text), ...neverProblems(at, s.text), ...actProblems(at, s.text));
  });
  return [...new Set(out)];
}
