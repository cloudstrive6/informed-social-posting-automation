// Every way a film can be blocked has a rule name, and no name gives away a word. node rules_test.mjs
import assert from 'node:assert'; import fs from 'fs'; import { ruleOf, rules, strayKind } from './rules.mjs'; import { tooSure } from './signs_check.mjs'; import { repeats } from './people_check.mjs';
const p = { gender: 0, age: 40, height: .5, weight: .5, skin: [.5, .4, .3], hair: { colour: [.1, .1, .1], length: .3 }, top: { colour: [.2, .5, .5] }, low: { colour: [.1, .1, .3] } };
assert.equal(ruleOf(tooSure([{ text: '32 square meters' }], ['about 32 square meters'])[0]), 'sign-too-sure'); assert.equal(ruleOf(repeats(p, [p])[0]), 'person-repeat');
// the messages as they stand in the other files
const has = (f, t) => assert(fs.readFileSync(new URL(f, import.meta.url), 'utf8').includes(t), `${f} no longer says: ${t}`);
for (const [f, part, line, rule] of [['maker.mjs', 'is painted in the picture but', 'the word "x" is painted in the picture but', 'stray'], ['maker.mjs', 'has a word that is not in the script', 'the tag "x" has a word that is not in the script', 'sign-new-word'], ['maker.mjs', "'not allowed in the file: '", 'not allowed in the file: line 3', 'code'],
  ['render.mjs', ': its focus \'', "shot a1: its focus 'x' is not", 'screen-focus'], ['render.mjs', 'points at something far outside', "shot a1: the tag 'x' points at something far outside", 'screen-sign-lost'], ['render.mjs', 'the frame is one flat colour', 'shot a1: the frame is one flat colour at', 'screen-flat'],
  ['round.sh', 'the built scenes could not be opened', 'the built scenes could not be opened and measured', 'screen-not-measured'], ['maker.mjs', 'the pictures were never reviewed', 'the pictures were never reviewed, so', 'not-reviewed']]) { has('./' + f, part); assert.equal(ruleOf(line), rule); }
assert.equal(ruleOf('sign 2 has a number or unit that isn\'t in'), 'sign-number'); assert.equal(ruleOf('safety, shot a1 at 2 s: x'), 'reviewer-safety');
const script = { shots: [{ lab: 'Your heart', text: 'It beats all day.', note: 'At rest / Not personal advice' }] }, signs = [{ text: 'About 5 liters' }];
for (const [w, k] of [['InforMed', 'logo'], ['YOUR HEART', 'label'], ['Not personal advice', 'note'], ['BEATS', 'caption-word'], ['liters', 'part-of-a-tag'], ['ABOUT 5 LITERS A DAY', 'more-than-a-tag'], ['H', 'one-or-two-letters'], ['120', 'number'], ['cures', 'other']]) assert.equal(strayKind(w, signs, script), k, w);
const out = JSON.stringify(rules(['the word "SECRETWORD" is painted in the picture', 'odd SECRETWORD'], signs, script)); assert(!out.includes('SECRET')); assert.equal(out, '{"stray:other":1,"build-or-other":1}');
console.log('rule name tests passed');
