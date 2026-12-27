// A sign never sounds surer than the voice, or limits a number another way. node signs_test.mjs
import assert from 'node:assert'; import { lostNot, tooSure } from './signs_check.mjs';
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
for (const [v, bad, good] of [['No more than 30 grams a day.', 'More than 30 grams', 'No more than 30 grams'], ['Never drink more than 4 cups.', 'More than 4 cups', 'Up to 4 cups'], ['Aim for no less than 7 hours.', 'Less than 7 hours', 'At least 7 hours'], ['It is not over 40 degrees.', 'Over 40 degrees', 'Not over 40 degrees'],
  ["You shouldn't have more than 4 cups.", 'More than 4 cups', 'No more than 4 cups'], ['Rest for 30 minutes at most.', '30 minutes', '30 minutes at most'], ['It takes 30 minutes or so.', '30 minutes', 'About 30 minutes'], ['A maximum of 3 days.', '3 days', 'Up to 3 days'], ['Wait 2 hours or longer.', '2 hours', 'At least 2 hours']]) t(v, [bad], [good]);
t('That is not true. More than 30 grams is common.', ['30 grams', 'Up to 30 grams'], ['More than 30 grams']);
t('Do not sit longer than 30 minutes.', ['Longer than 30 minutes', '30 minutes'], ['Up to 30 minutes', 'No longer than 30 minutes']);
t('It is no bigger than 2 millimeters.', ['Bigger than 2 mm', '2 mm'], ['No bigger than 2 mm']);
t('It is not small: it is more than 20 feet long.', ['Up to 20 feet', '20 feet'], ['More than 20 feet']);
t('You do not feel it, but over 100,000 beats pass each day.', ['Up to 100,000 beats', '100,000 beats'], ['Over 100,000 beats']);
const no = (voice, bad, good) => { for (const x of bad) assert.equal(lostNot([{ text: x }], voice).length, 1, `should block: "${x}"`); for (const x of good) assert.equal(lostNot([{ text: x }], voice).length, 0, `should pass: "${x}"`); };
no(['Nothing cures heart disease.', 'Your heart is not a bag, but it stores blood.'], ['Cures heart disease'], ['Nothing cures heart disease', 'Heart', 'Stores blood', 'Heart disease and age']);
no(["It doesn't burn fat overnight.", 'Coffee never causes dehydration.', 'You should not skip meals.', 'Cells burn fat all day'], ['Causes dehydration', 'Skip meals', 'Burns fat overnight'], ['Burn fat', 'Never skip meals', 'Coffee']);
console.log('sign tests passed');
