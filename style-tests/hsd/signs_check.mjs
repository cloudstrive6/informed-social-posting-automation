/** A sign may not sound surer than the voice, or say something else: if a number is only ever said as "about 32", the signs "32" and "Over 32" are wrong. */
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SCALE = { hundred: 1e2, thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 }, PART = { half: .5, halves: .5, third: 1 / 3, thirds: 1 / 3, quarter: .25, quarters: .25 };
const UNIT = { mm: 'millimeter', cm: 'centimeter', m: 'meter', km: 'kilometer', '%': 'percent', l: 'liter', ml: 'milliliter', g: 'gram', mg: 'milligram', kg: 'kilogram', s: 'second', sec: 'second', min: 'minute', h: 'hour', hr: 'hour', litre: 'liter', metre: 'meter', millimetre: 'millimeter', centimetre: 'centimeter', foot: 'foot', feet: 'foot' };
const TIME = /^(second|minute|hour|day|night|week|month|year)$/;
const BEFORE = [['about', /(^| )(about|around|roughly|approximately|nearly|almost|close to)$/], ['most', /(^| )(up to|under|below|(less|fewer|shorter|smaller|lower|younger|lighter|thinner|narrower|slower|colder|cooler|earlier|sooner) than|at most|as (many|much) as|(maximum|max|limit)( of)?)$/], ['least', /(^| )(over|above|(more|longer|bigger|larger|higher|greater|taller|older|heavier|wider|thicker|deeper|farther|further|faster|hotter|warmer|later) than|at least|(minimum|min)( of)?)$/]];
const AFTER = [['about', /^( \S+){0,3} or so( |$)/], ['most', /^( \S+){0,3} (or (less|fewer|under|below|lower|shorter)|at (the )?most|maximum|max|tops)( |$)/], ['least', /^( \S+){0,3} ((or|and) (more|over|above|higher|longer|up)|at (the )?least|minimum|min)( |$)/]];
const NOT = /(^| )(no|not|never|cannot|without|(don|doesn|didn|shouldn|mustn|can|won|isn|aren) t)( \S+){0,3}$/;      // "never more than 4" is a most, not a least
const unit = x => { if (!x) return ''; const y = x.replace(/(?<=..)s$/, ''); return UNIT[x] || UNIT[y] || y; };
const words = t => (String(t).toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(?:\.\d+)?|[a-z]+|%|[.!?,;:](?=\s|$)|[-\u2013\u2014]/g) || []).filter((x, i, a) => !/^[-\u2013\u2014]$/.test(x) || /^\d/.test(a[i - 1] || '') && /^\d/.test(a[i + 1] || '')).map(x => /^[-\u2013\u2014]$/.test(x) ? 'to' : /^[.!?,;:]$/.test(x) ? '|' : x);
/** Every number in a text: its value, the words after it, and what limits it (about, most, least, range). */
export function numbers(text) {
  const a = words(text), out = [];
  for (let i = 0; i < a.length;) {
    let v = null, j = i;
    if (/^\d/.test(a[i])) { v = Number(a[i]); j = i + 1; }
    else if (ONES.includes(a[i])) { v = ONES.indexOf(a[i]); j = i + 1; }
    else if (TENS.includes(a[i])) { v = 20 + 10 * TENS.indexOf(a[i]); j = i + 1; const o = ONES.indexOf(a[j]); if (o > 0 && o < 10) { v += o; j++; } }
    else if (/^an?$/.test(a[i]) && (a[i + 1] in SCALE || a[i + 1] in PART)) { v = 1; j = i + 1; }
    else if (a[i] in SCALE || /^hal(f|ves)$/.test(a[i])) v = 1;
    if (v === null) { i++; continue; }
    while (a[j] in SCALE) v *= SCALE[a[j++]];
    if (a[j] in PART) v *= PART[a[j++]];
    let b = i; while (b > 0 && /^(an?|the|only|just)$/.test(a[b - 1])) b--;
    const left = a.slice(Math.max(0, b - 9), b).join(' ').split('|').at(-1).trim(), right = ' ' + a.slice(j, j + 6).join(' ').split(' |')[0], lim = new Set();
    for (const [k, r] of BEFORE) if (r.test(left)) lim.add(k !== 'about' && NOT.test(left.replace(r, '').trim()) ? (k === 'most' ? 'least' : 'most') : k);
    for (const [k, r] of AFTER) if (r.test(right)) lim.add(k);
    const next = a.slice(j, j + 3).join(' ').split('|')[0].trim().split(' ').filter(Boolean).map(unit), p = out.at(-1), gap = p ? a.slice(p.end, i).join(' ') : '';
    // "about 5 to 10 percent" limits both ends, and "about 1 in 5" both numbers
    if (p && /^(\S+ ){0,2}(to|or)$/.test(gap) && !/ ?up to$/.test(gap) || p && gap === 'and' && a[p.start - 1] === 'between') { p.lim.forEach(k => lim.add(k)); lim.add('range'); p.lim.add('range'); if (!p.next.some(n => next.includes(n))) p.next.push(...next); }
    else if (p && /^(in|out of|of)$/.test(gap)) p.lim.forEach(k => lim.add(k));
    out.push({ v, next, lim, start: i, end: j, loose: /(^| )over$/.test(left) && !lim.has('most') && next.some(n => TIME.test(n)) }); i = j;      // "over 24 hours" can mean "during"
  }
  return out;
}
export function tooSure(signs, known) {
  const said = known.flatMap(numbers);
  const ok = (s, u) => { const h = new Set(s.lim), k = new Set(u.lim); if (k.delete('range') !== h.delete('range')) return false;
    if (!h.size) return !k.size || u.loose; if (!k.size) return h.size === 1 && h.has('about'); return [...h].every(x => k.has(x)); };
  return signs.flatMap(s => { const bad = numbers(s?.text).filter(n => {
    const same = said.filter(u => Math.abs(u.v - n.v) < 1e-9), unitOf = n.next[0], near = unitOf ? same.filter(u => u.next.includes(unitOf)) : same, uses = near.length || n.v === 1 ? near : same;      // "this one" is not "one liter"
    return uses.length > 0 && !uses.some(u => ok(n, u)); });
    return bad.length ? [`the tag "${s.text}" gives a number in another way than the voice (surer, a different limit, or one end of a range). Say it on the tag as the voice does, with its "about", "up to" or "less than", or leave the number out`] : []; });
}
const NEG = /\b(no|not|never|nothing|none|nobody|neither|nor|without|cannot|hardly|rarely|seldom|barely|few|little|fail(s|ed)?|unlikely|instead of|stops?|prevents?|avoids?|myths?|false|wrong|untrue|thinks?|thought|believes?d?|says?|said|claims?|claimed|heard|supposed(ly)?|feels? like|seems?|doubts?|\w+n['\u2019]t)\b/gi, PLAIN = new Set('a an the of in on at to and or is are was be it its your you this that with for by from as'.split(' '));
const root = w => w.replace(/['\u2019]s$/, '').replace(/(?<=...)(ies|es|s|ed|ing)$/, '').replace(/(?<=...)e$/, '').replace(/y$/, 'i');
const core = t => (String(t).toLowerCase().match(/[a-z][a-z'\u2019]*/g) || []).filter(w => !PLAIN.has(w)).map(root);
const BACK = /^\s*((but|and|well|actually|in fact)\s+)*(no\b|nope|not\b|wrong|false|(it|that|this|they|these|those|there)(['\u2019]s|['\u2019]re|\s+(is|does|do|did|are|was|were|has|have|had|will|would|can|could)\b)|(it|that|this|they)\s+(cannot|never|\w+n['\u2019]t))/i;
const nots = t => (String(t).match(NEG) || []).length + /\?\s*$/.test(t);
/** A sign of two or more words keeps every "not" of the voice: "Nothing cures it" never becomes "Cures it", and a belief the voice asks about or then denies is not shown as a fact. Texts come in spoken order. */
export function lostNot(signs, known) {
  const read = c => ({ n: nots(c), has: new Set(core(c)), back: nots(c) > 0 && BACK.test(c), size: String(c).trim().split(/\s+/).length }), lines = known.map(read), clauses = known.flatMap(k => String(k).split(/(?<=[.!?;:,])(?=\s|$)|\s(?=but\s)/).filter(x => x.trim())).map(read);
  clauses.forEach((c, i) => { for (const d of clauses.slice(i + 1, i + 4)) { if (d.back) { c.n += 1; break; } if (d.size > 5) break; } });           // "It does not." "That is not true." "No."
  return signs.flatMap(s => { const w = core(s?.text), mine = nots(s?.text); if (w.length < 2) return []; const all = c => w.every(x => c.has.has(x)), from = clauses.filter(all);
    // words picked from different parts of a line: every "not" in that line counts
    return (from.length ? from.every(c => c.n > mine) : lines.some(c => all(c) && c.n > mine)) ? [`the tag "${s.text}" leaves out the voice's "not". Say it with the "not", or leave the tag out`] : []; });
}
