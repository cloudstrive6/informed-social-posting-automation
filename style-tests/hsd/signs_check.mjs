/** A sign may not sound surer than the voice: if a number is only ever said as "about 32", the sign "32" is wrong. */
const HEDGE = /^(about|around|roughly|approximately|nearly|almost|over|under|below|above|(?:up|close) to|(?:more|less|fewer) than|at (?:least|most)|as (?:many|much|few|little) as)$/;
const NUMBER = /^(\d[\d.,]*%?|half|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion)$/, DIGIT = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
export function tooSure(signs, known) {
  const w = t => String(t).toLowerCase().match(/\d[\d.,]*%?|[a-z]+/g)?.map(x => x.replace(/[.,%]+$/, '')).map(x => DIGIT.includes(x) ? String(DIGIT.indexOf(x)) : x) || [];
  const softAt = (a, i) => [1, 2, 3].some(n => i >= n && HEDGE.test(a.slice(i - n, i).join(' '))) || [1, 2, 3].some(n => /^(or|and) (less|more|fewer|so)$/.test(a.slice(i + n, i + n + 2).join(' ')));      // "about 32", "32 square meters or more"
  const said = known.map(w);
  return signs.flatMap(s => { const a = w(s?.text), bad = a.filter((x, i) => {
    if (!NUMBER.test(x) || softAt(a, i)) return false;
    const uses = said.flatMap(b => b.flatMap((y, j) => y === x ? [softAt(b, j)] : []));
    return uses.length > 0 && uses.every(Boolean); }); return bad.length ? [`the tag "${s.text}" sounds surer than the voice, which only gives ${bad.join(', ')} as about, up to, or less. Keep that word on the tag`] : []; });
}
