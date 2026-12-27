// store.mjs against a pretend store. node store_test.mjs
import assert from 'assert'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import { run } from './store.mjs'; import { repeats, alike, clean } from './people_check.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), P = (o = {}) => ({ gender: 0, age: 40, height: 1.7, weight: .5, skin: [.4, .3, .2], hair: { colour: [.02, .02, .02], texture: 'smooth', length: 0, beard: false }, top: { colour: [.1, .5, .3], sleeve: 1 }, low: { kind: 'trousers', colour: [0, 0, .1] }, ...o });
const keep = { 'maker/20261228-5-1/built.tar': 1, 'maker/20261228-5-1/report.tar': 1, 'maker/20261228-6-1/built.tar': 1, 'maker/20261220-1-1/report.tar': 1, 'maker/people/test/2026-01-01-S60.json': JSON.stringify(P()), 'maker/people/test/2026-12-27-S61.json': '{bad', 'maker/people/real/2026-12-27-S61.json': JSON.stringify(P()), 'handover/test/x': 1, 'pieces/real/x': 1, 'maker/20200101-1-1/other/built.tar': 1 };
const m = new Map(Object.entries(keep)), s = { list: async p => [...m.keys()].filter(k => k.startsWith(p)).sort(), get: async k => m.get(k) && Buffer.from(String(m.get(k))), put: async (k, d) => void m.set(k, String(d)), remove: async k => void m.delete(k), upload: async k => void m.set(k, 1), download: async k => m.has(k) };
Object.assign(process.env, { HSD_SHELF: '20261228-5-1', FLAT_MODE: 'test', CONTENT_DATE: '2026-12-29', PIECE_ID: 'S62' });
await run('clear', '', s, Date.parse('2026-12-28T12:00:00Z'));
assert.deepEqual([...m.keys()].sort(), Object.keys(keep).filter(k => !['maker/20261228-5-1/built.tar', 'maker/20261220-1-1/report.tar'].includes(k)).sort());
for (const bad of ['../x.tar', 'a/b.tar', 'x.sh', '']) await assert.rejects(run('send', bad, s)); await assert.rejects(run('fetch', 'no.tar', s));
process.env.HSD_SHELF = 'people'; await assert.rejects(run('clear', '', s)); process.env.HSD_SHELF = '20261228-5-1';
const f = path.join(here, 'work/recent_people.json'), was = fs.existsSync(f) ? fs.readFileSync(f) : null; assert.equal(await run('people', '', s), '1 recent people, 1 not readable'); was ? fs.writeFileSync(f, was) : fs.rmSync(f);
assert.equal(repeats(P(), [P()]).length, 1); assert.equal(repeats(P({ age: 70, top: { colour: [.6, .1, .1], sleeve: 1 } }), [P()]).length, 0); assert.equal(repeats(null, [P()]).length, 0); assert.equal(clean({ age: 3 }), undefined); assert.equal(alike(P(), P()).length, 6);
console.log('store and people tests passed');
