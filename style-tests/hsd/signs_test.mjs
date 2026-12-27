// A sign never sounds surer than the voice, or limits a number another way. node signs_test.mjs
import assert from 'node:assert'; import { tooSure } from './signs_check.mjs';
const t = (voice, bad, good) => { for (const x of bad) assert.equal(tooSure([{ text: x }], [voice]).length, 1, `should block: "${x}" for "${voice}"`); for (const x of good) assert.equal(tooSure([{ text: x }], [voice]).length, 0, `should pass: "${x}" for "${voice}"`); };
t('Each is about one millimeter tall or less.', ['One millimeter', '1 mm', 'Over 1 mm'], ['About one millimeter', 'About 1 mm', '1 mm or less', 'Tiny fingers']);
t('It would cover about 32 square meters.', ['32 square meters', 'Up to 32 square meters', '32'], ['About 32 square meters']);
t('Up to 90% goes in.', ['90%', '90', 'Over 90%', 'About 90%', '90 percent'], ['Up to 90%', 'Up to ninety percent']);
t('It takes 3 to 5 hours.', ['5 hours', '3 hours'], ['3 to 5 hours', '3-5 hours', 'Three to five hours']);
t('About five to 10 percent do.', ['10%', '5 to 10%'], ['About 5 to 10%']);
t('Less than 5 percent.', ['Over 5%', '5%'], ['Less than 5%', 'Under 5%']);
t('It lasts about 30 minutes, for about thirty seconds each.', ['Over 30 minutes', '30 seconds'], ['About 30 minutes', 'About 30 seconds']);
t('About fifteen percent.', ['15%'], ['About 15%']);
t('This one matters. It holds about one liter.', ['1 liter', 'One liter'], ['About 1 liter']);
t('About a quarter, or about a million.', ['A quarter', '1 million'], ['About a quarter', 'About 1 million']);
t('Over 24 hours, your kidneys filter blood.', ['Up to 24 hours'], ['24 hours', 'Over 24 hours']);
t('About one in five people.', ['1 in 5'], ['About 1 in 5']);
t('One in five people sleep 7 to 9 hours. You have two kidneys, and half is left.', ['Over 2 kidneys', '9 hours'], ['1 in 5', '7 to 9 hours', 'Two kidneys', 'Half', '2 kidneys']);
t('About twenty five of them, up to 1,500 a day.', ['25', '1500 a day'], ['About 25', 'Up to 1500 a day']);
console.log('sign tests passed');
