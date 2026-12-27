/**
 * The small words a hero film shows besides its captions. The film's maker can run the same rules before it renders, so
 * a wrong sign costs a correction and not a finished film.
 */
import { actProblems, medicinesIn, plainProblems } from "../flat/words.js";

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

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** One spelling for each unit, longest first. */
const UNITS: [RegExp, string][] = [
  [/\b(?:micromet(?:re|er)s?|microns?|µm|μm)(?![a-z])/g, "um"], [/\b(?:millimet(?:re|er)s?)\b/g, "mm"], [/\b(?:centimet(?:re|er)s?)\b/g, "cm"], [/\bmet(?:re|er)s?\b/g, "m"],
  [/\b(?:kilograms?|kilos?)\b/g, "kg"], [/\bmilligrams?\b/g, "mg"], [/\bgrams?\b/g, "g"], [/\b(?:millilit(?:re|er)s?)\b/g, "ml"], [/\blit(?:re|er)s?\b/g, "l"],
  [/\bper ?cent\b/g, "%"], [/\b(?:seconds?|secs?)\b/g, "s"], [/\b(?:minutes?|mins?)\b/g, "min"], [/\b(?:hours?|hrs?)\b/g, "h"], [/\bdays\b/g, "day"], [/\bweeks\b/g, "week"], [/\bmonths\b/g, "month"], [/\byears\b/g, "year"], [/\btimes\b/g, "x"],
];
/** Every number with the unit or word straight after it: "about 1 mm" gives "1 mm". */
function amounts(text: string): string[] {
  let s = text.toLowerCase().replace(/[µμ]m\b/g, " um").replace(/(\d),(?=\d{3}\b)/g, "$1");
  s = s.replace(new RegExp(`\\b(?:${SMALL.join("|")})\\b`, "g"), w => String(SMALL.indexOf(w)));
  s = s.replace(/(\d)([a-z%°])/g, "$1 $2").replace(/-/g, " ");
  for (const [re, to] of UNITS) s = s.replace(re, to);
  return [...s.matchAll(/(\d+(?:\.\d+)?)(?:\s+([a-z%°]+))?/g)].map(m => (m[2] ? `${m[1]} ${m[2]}` : m[1]));
}

/** What's wrong with a film's signs. `known` is everything a number may come from: the script, its notes and the picture facts. */
export function signProblems(signs: unknown, o: { seconds: number; known: string[] }): string[] {
  if (!Array.isArray(signs)) return ["the film doesn't list its signs"];
  const out: string[] = [], ok = new Set(o.known.flatMap(amounts)), bare = new Set([...ok].map(x => x.split(" ")[0]));
  signs.forEach((s, i) => {
    const at = `sign ${i + 1}`;
    if (typeof s?.text !== "string" || !s.text.trim() || !Number.isFinite(s.t0) || !Number.isFinite(s.t1) || !(s.t0 >= 0 && s.t1 > s.t0 && s.t0 < o.seconds)) { out.push(`${at} is damaged`); return; }
    for (const a of amounts(s.text)) if (!(a.includes(" ") ? ok : bare).has(a)) out.push(`${at} has a number or unit that isn't in the script or the picture facts`);
    if (medicinesIn(s.text).length) out.push(`${at} names a medicine`);
    out.push(...plainProblems(at, s.text), ...actProblems(at, s.text));
  });
  return [...new Set(out)];
}
