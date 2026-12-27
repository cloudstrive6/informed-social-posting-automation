// Which rule blocked a film, for the public log: rule names and counts, never a word of the script, a tag or a finding.
//   node rules.mjs <a folder with work/ and scenes/ from a saved report> [script.json]
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const flat = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}%.]/gu, '');
const RULES = [
  ['stray', /^the word "([\s\S]*)" is painted in the picture/], ['screen-fit', /^(line \d+: the (label|note)|the caption word at \S+ s) is /], ['screen-sign-lost', /^shot \S+: the tag '.*' points at something far outside/], ['screen-flat', /^shot \S+: the frame is one flat colour/],
  ['screen-not-measured', /^(the build was never measured|the built scenes could not be opened)/], ['not-reviewed', /^the pictures were never reviewed/], ['code', /^not allowed in the file: /], ['person-repeat', /^the person is too close to one/],
  ['sign-new-word', /^the tag "[\s\S]*" has a word that is not in the script/], ['sign-too-sure', /^the tag "[\s\S]*" gives a number in another way/], ['sign-number', /^sign \d+ has a number or unit/], ['sign-medicine', /^sign \d+ names a medicine/], ['sign-damaged', /^sign \d+ is damaged/], ['sign-publisher-other', /^sign \d+\b/],
  ['sign-list', /^(the sign rules could not be loaded|the build left no list|the film doesn't list)/], ['reviewer-safety', /^safety, shot /], ['reviewer-broken', /^broken, shot /], ['build', /^(the scenes file was not built|the build left no report)/],
];
export const ruleOf = text => RULES.find(([, r]) => r.test(String(text)))?.[0] ?? 'build-or-other';
/** What sort of word was called stray: one of our own words on screen, a tag read in part, or something else. */
export function strayKind(word, signs = [], script) {
  const w = flat(word), tags = signs.map(s => flat(s.text));
  if (/^inform(ed)?$/.test(w)) return 'logo';
  if (script) { const s = script.shots ?? []; if (s.some(x => flat(x.lab) === w)) return 'label'; if (s.some(x => x.note && (flat(x.note) === w || x.note.split(' / ').some(n => flat(n) === w)))) return 'note'; if (s.some(x => String(x.text).split(/\s+/).some(y => flat(y).replace(/\.$/, '') === w.replace(/\.$/, '')))) return 'caption-word'; }
  const plain = t => ` ${String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, ' ').trim()} `;
  if (w && signs.some(s => plain(s.text).includes(plain(word)))) return 'part-of-a-tag'; if (tags.some(t => t && w.includes(t))) return 'more-than-a-tag';
  return [...w].length < 3 ? 'one-or-two-letters' : /^[\d.%]+$/.test(w) ? 'number' : 'other';
}
export function rules(block, signs, script) {
  const n = {}; for (const b of block) { const r = ruleOf(b), k = r === 'stray' ? `stray:${strayKind(/^the word "([\s\S]*)" is painted/.exec(b)[1], signs, script)}` : r; n[k] = (n[k] || 0) + 1; }
  return n;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, scr] = process.argv.slice(2), get = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const v = get(path.join(dir, 'work/verdict.json')), s = get(path.join(dir, 'scenes/signs.json'), []), script = scr && get(scr);
  if (!v) { console.log('no verdict in this report'); process.exit(1); }
  console.log('RULES', JSON.stringify(rules(v.block, s, script)), script ? 'with the script' : 'without the script');
}
