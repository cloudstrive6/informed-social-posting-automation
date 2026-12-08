// Words, phrases and numbers. Everything on screen starts as the script's own words, found in order.
export const clean = w => w.toLowerCase().replace(/[‘’]/g, "'").replace(/^[^a-z0-9%$]+|[^a-z0-9%$]+$/g, "");
export const tokens = s => String(s).split(/\s+/).map(clean).filter(Boolean);
export const squash = s => String(s).replace(/\s+/g, "");

/** Every place where the phrase's words appear in order. */
export function findAll(words, phrase) {
  const p = tokens(phrase), out = []; if (!p.length) return out;
  for (let i = 0; i + p.length <= words.length; i++) if (p.every((w, j) => clean(words[i + j]) === w)) out.push({ start: i, end: i + p.length });
  return out;
}

const NEG = /^(not|never|no|without|cannot|neither|nor|none|nobody|nothing|hardly|unless|.*n't)$/;
const HEDGE = /^(about|around|roughly|approximately|nearly|almost|over|under|least|most|than|up|some|between|averaged?|only|just)$/;
const STOP = /[.,;:?!]["')\]]*$/;
/** A phrase must not lose the "not" just before or after it: "don't stop" can't become "stop". */
export function losesNot(words, { start, end }) {
  for (let i = start - 1; i >= Math.max(0, start - 5); i--) { if (STOP.test(words[i])) break; if (NEG.test(clean(words[i]))) return true; }
  return end < words.length && !STOP.test(words[end - 1]) && /^(not|never)$/.test(clean(words[end]));
}
const CONDITION = /^(if|unless)$/, AFTER = /^(if|unless|when|whenever|while|until|except|before|after|once|only)$/, OPENS = /^(if|unless|when|whenever|while|until|except|once|for|before|after)$/;
/** A phrase must keep its condition. This only looks at grammar and word order, never at medical meaning:
 *   "If you feel dizzy, call them"      can't become "call them"     (the sentence opens with a condition, so a phrase must start there)
 *   "Call them if you feel dizzy"       can't become "Call them"     (a condition comes next in the same part of the sentence)
 *   "Drink more, unless told not to"    can't become "Drink more"    (a later part is a condition), unless the limits on screen hold it
 * Returns the words that are missing, or null. */
export function losesCondition(words, { start, end }, limits = []) {
  let a = start, b = end; while (a > 0 && !/[.?!]["')\]]*$/.test(words[a - 1])) a--; while (b < words.length && !/[.?!]["')\]]*$/.test(words[b - 1])) b++;
  const shown = list => limits.some(l => findAll(l.split(/\s+/), list.join(" ")).length), say = list => list.join(" ");
  if (start > a && OPENS.test(clean(words[a]))) { const list = words.slice(a, start); if (!shown(list)) return say(list); }
  let from = start; while (from > a && !/[,;:]["')\]]*$/.test(words[from - 1])) from--;
  for (let i = from; i < start; i++) if (CONDITION.test(clean(words[i]))) { const list = words.slice(i, start); if (!shown(list)) return say(list); }
  if (end < b) {                                           // the rest of this part of the sentence, then each later part
    let i = end; if (!/[,;:]["')\]]*$/.test(words[end - 1])) { while (i < b && !/[,;:]["')\]]*$/.test(words[i])) i++; i = Math.min(b, i + 1); const list = words.slice(end, i), k = list.findIndex((w, n) => (n === 0 ? AFTER : CONDITION).test(clean(w))); if (k >= 0 && !shown(list.slice(k))) return say(list.slice(k)); }
    while (i < b) { let j = i; while (j < b && !/[,;:]["')\]]*$/.test(words[j])) j++; j = Math.min(b, j + 1); const list = words.slice(i, j), w = clean(list[0]), open = ["and", "but", "then"].includes(w) ? clean(list[1] || "") : w; if (CONDITION.test(open) && !shown(list)) return say(list); i = j; }
  }
  return null;
}
/** A number must keep the "about", "up to" or "at least" in front of it. */
export const losesHedge = (words, { start }) => start > 0 && !STOP.test(words[start - 1]) && (HEDGE.test(clean(words[start - 1])) || (clean(words[start - 1]) === "to" && clean(words[start - 2] || "") === "up"));

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** 72 -> "seventy two" (0 to 999,999). */
export function numberWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " hundred" + (n % 100 ? " " + numberWords(n % 100) : "");
  return numberWords(Math.floor(n / 1000)) + " thousand" + (n % 1000 ? " " + numberWords(n % 1000) : "");
}
const UNITS = /^(percent|points?|weeks?|months?|days?|hours?|minutes?|years?|ounces?|grams?|milligrams?|pounds?|kilograms?|centimet(?:er|re)s?|inches|times|events?)$/;
const isNum = w => ONES.includes(w) || TENS.includes(w) && w || w === "hundred" || w === "thousand";

/** Reads one spoken number starting at atom i. Returns {text, next} or null. */
function readNumber(a, i) {
  let j = i, total = 0, cur = 0, any = false; const used = [], word = k => a[k]?.w;
  const step = () => { used.push(word(j)); j++; };
  for (; j < a.length;) {
    const w = word(j);
    if (TENS.includes(w) && w && (cur % 100 === 0)) { cur += TENS.indexOf(w) * 10; any = true; step(); } else if (ONES.includes(w) && (!any || (cur % 10 === 0 && ONES.indexOf(w) < 10 && ONES.indexOf(w) > 0 && cur % 100 !== 10 && cur % 100 !== 0) || (cur % 100 === 0 && cur > 0))) { cur += ONES.indexOf(w); any = true; step(); } else if (w === "hundred" && any && cur > 0 && cur < 10) { cur *= 100; step(); } else if (w === "thousand" && any) { total += cur * 1000; cur = 0; step(); } else if (w === "and" && any && cur % 100 === 0 && cur > 0 && isNum(word(j + 1))) j++;
    else break;
    if (STOP.test(a[j - 1].raw)) break;
  }
  if (!any) return null;
  let text = String(total + cur);
  if (used.join(" ") !== numberWords(total + cur)) return null;        // read back: the digits must say exactly the same words
  if (word(j) === "point" && ONES.slice(0, 10).includes(word(j + 1))) { text += "."; j++; while (ONES.slice(0, 10).includes(word(j))) { text += ONES.indexOf(word(j)); j++; if (STOP.test(a[j - 1].raw)) break; } }
  else if (word(j) === "and" && word(j + 1) === "a" && word(j + 2) === "half") { text += ".5"; j += 3; }
  return { text, next: j, big: Number(text) >= 10 || text.includes(".") };
}

/** "about seventy-two weeks" -> "about 72 weeks". Small numbers stay as words unless they carry a unit, or `all` is set. */
export function toDigits(str, all = false) {
  const a = []; for (const part of String(str).trim().split(/\s+/)) { const bits = part.split("-"), num = bits.length > 1 && isNum(clean(bits[0])); (num ? bits : [part]).forEach((raw, k, l) => a.push({ raw, w: clean(raw), glue: k < l.length - 1 ? "-" : " " })); }
  const out = []; let i = 0;
  const unitAt = k => UNITS.test(a[k]?.w || "");
  while (i < a.length) {
    const n = readNumber(a, i);
    if (n) {
      const last = a[n.next - 1], tail = (/[^a-z0-9]+$/i.exec(last.raw) || [""])[0], next = a[n.next]?.w;
      const second = next === "to" || next === "in" || next === "and" ? readNumber(a, n.next + 1) : null, ratio = next === "in" && (second || (a[n.next + 1]?.w === "a" && a[n.next + 2]?.w === "hundred"));
      const use = all || n.big || unitAt(n.next) || ratio || (second && (second.big || unitAt(second.next))) || out.at(-1)?.open;
      if (use) {
        const pc = next === "percent" && !tail, end = pc ? a[n.next] : last, t2 = pc ? (/[^a-z0-9]+$/i.exec(end.raw) || [""])[0] : tail;
        out.push({ s: n.text + (pc ? "%" : "") + t2, glue: end.glue }); i = n.next + (pc ? 1 : 0);
        if (ratio) { out.push({ s: "in", glue: " " }); if (!second) { const q = a[i + 2]; out.push({ s: "100" + ((/[^a-z0-9]+$/i.exec(q.raw) || [""])[0]), glue: " " }); i += 3; } else { out.at(-1).open = true; i += 1; } } else if (second && next === "to") { out.push({ s: "to", glue: " ", open: true }); i += 1; }
        continue;
      }
    }
    if (n) { for (; i < n.next; i++) out.push({ s: a[i].raw, glue: a[i].glue }); } else { out.push({ s: a[i].raw, glue: a[i].glue }); i++; }
  }
  return out.map((o, k) => o.s + (k < out.length - 1 ? o.glue : "")).join("");
}

/** How a phrase looks on screen: its own words, digits for larger numbers, a capital first letter and no comma or full stop at the end. */
export function display(phrase, all = false) {
  const s = toDigits(phrase, all).replace(/[,;:.]+$/, "").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A value for a chart: one number or a "low to high" range, with its unit. Returns null when a bar can't show it honestly. */
export function chartValue(phrase) {
  const s = toDigits(phrase, true).replace(/[,;:.]+$/, "").trim(), low = s.toLowerCase();
  if (/\b(up to|at least|at most|more|less|fewer|over|under|nearly|almost|between|minus|below|above|half|third|thirds|quarter|quarters|dozen)\b/.test(low)) return null;
  if (!/^(?:about |around |roughly |approximately )?\d/.test(low)) return null;      // "in group two" isn't a value of 2
  const nums = low.match(/\d+(?:\.\d+)?/g) || [], of = /(\d+(?:\.\d+)?) in (\d+)/.exec(low);
  if (of) return nums.length === 2 ? { text: s, lo: +of[1], hi: +of[1], unit: `in ${of[2]}` } : null;
  const range = /(\d+(?:\.\d+)?)%? to (?:about )?(\d+(?:\.\d+)?)/.exec(low);
  if (nums.length !== (range ? 2 : 1)) return null;
  const hi = +nums.at(-1), lo = +nums[0], unit = low.includes("%") ? "%" : low.slice(low.lastIndexOf(nums.at(-1)) + nums.at(-1).length).trim();
  if (unit && unit !== "%" && !UNITS.test(unit)) return null;       // only a plain unit, so the axis can name it
  return hi > 0 && lo <= hi ? { text: s.charAt(0).toUpperCase() + s.slice(1), lo, hi, unit } : null;
}
