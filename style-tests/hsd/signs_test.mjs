// A sign never sounds surer than the voice. node signs_test.mjs
import assert from 'node:assert'; import { tooSure } from './signs_check.mjs';
const V = ['Each is about one millimeter tall or less.', 'It would cover about 32 square meters.', 'Up to 90% goes in. It takes 3 to 5 hours.', 'You have two kidneys. About two liters pass each day.'];
const bad = t => tooSure([{ text: t }], V).length;
for (const t of ['One millimeter', '1 mm', '32 square meters', '90%', '90']) assert.equal(bad(t), 1, t);
for (const t of ['About one millimeter', 'About 1 mm', 'About 32 square meters', 'Up to 90%', '3 to 5 hours', 'Two kidneys', 'More surface', 'Blood', '1 mm or less', 'Nearly 32']) assert.equal(bad(t), 0, t);
console.log('sign tests passed');
