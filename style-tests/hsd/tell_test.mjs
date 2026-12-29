// tell.mjs: the owner gets every finding and the right pictures, and the log gets counts only. Made-up words, no network. node tell_test.mjs
import assert from 'node:assert'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath } from 'url'; import { make, send } from './tell.mjs';
const top = fs.mkdtempSync(path.join(os.tmpdir(), 'tell-')), dir = path.join(top, 'r'), out = path.join(top, 'o'), W = (f, x) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof x === 'string' ? x : JSON.stringify(x)); };
try {
  const block = ['safety, shot b1 at 5 s: SECRETWORD is upside down Fix: turn it', "scene two, 2.0 s (scene time): the right hand goes through 'table'"];
  W('work/verdict.json', { block, lookOnly: ['shot a1: dull'] }); W('work/verdict1.json', { block: ['OLDFAULT'] }); W('work/verdict2.json', { block });
  W('scenes/shots.json', { shots: [{ id: 'a1', scene: 'one' }, { id: 'b1', scene: 'one' }, { id: 'c1', scene: 'two' }] });
  W('sheets/frames.json', Array.from({ length: 24 }, (_, n) => ({ n, shot: n < 8 ? 'a1' : n < 16 ? 'b1' : 'c1' }))); W('sheets/full.json', [['full00.jpg', 'a1'], ['full01.jpg', 'b1'], ['full02.jpg', 'c1'], ['../work/verdict.json', 'c1']].map(([file, shot]) => ({ file, shot })));
  for (const f of ['full00', 'full01', 'full02', 'sheet01', 'sheet02', 'sheet03']) W(`sheets/${f}.jpg`, f);
  assert.deepEqual(make(dir, out, { piece: 'S60' }), { must: 2, look: 1, pictures: 4 });
  assert.deepEqual(fs.readdirSync(out).sort(), ['findings.txt', 'full01.jpg', 'full02.jpg', 'sheet02.jpg', 'sheet03.jpg']);
  const text = fs.readFileSync(path.join(out, 'findings.txt'), 'utf8'); for (const x of [...block, 'shot a1: dull', 'ROUND 1 WAS REFUSED FOR', 'OLDFAULT']) assert(text.includes(x), x); assert(!text.includes('ROUND 2'));
  // what is sent, and to whom
  const calls = [], ok = async (url, o) => { calls.push([url.split('/').pop(), o.body.get('chat_id'), [...o.body.keys()].length]); return { json: async () => ({ ok: true }) }; }, env = { TELEGRAM_BOT_TOKEN: 'KEY123', TELEGRAM_CHAT_ID: '42' };
  assert.equal(await send(out, env, ok), 4); assert.deepEqual(calls, [['sendDocument', '42', 3], ['sendMediaGroup', '42', 6]]);
  for (const f of ['full02', 'sheet02', 'sheet03']) fs.rmSync(path.join(out, `${f}.jpg`)); calls.length = 0; await send(out, env, ok); assert.deepEqual(calls.map(x => x[0]), ['sendDocument', 'sendPhoto']);
  fs.rmSync(path.join(out, 'full01.jpg')); calls.length = 0; await send(out, env, ok); assert.deepEqual(calls.map(x => x[0]), ['sendDocument']);
  // a failure is an error, and gives away neither the key nor a word
  for (const bad of [async u => { throw new Error('failed ' + u); }, async () => ({ json: async () => ({ ok: false, error_code: 400, description: 'SECRETWORD KEY123' }) })]) await assert.rejects(send(out, env, bad), e => !/KEY123|SECRET/.test(e.message + (e.cause ?? '')));
  await assert.rejects(send(out, {}, ok));
  // many pictures: never more than one album, and always some of both kinds
  W('sheets/full.json', Array.from({ length: 16 }, (_, i) => ({ file: `full${String(i).padStart(2, '0')}.jpg`, shot: 'b1' }))); for (let i = 0; i < 16; i++) W(`sheets/full${String(i).padStart(2, '0')}.jpg`, 'x'); assert.equal(make(dir, out).pictures, 10); assert(fs.existsSync(path.join(out, 'sheet02.jpg')));
  // the command itself: counts only
  const me = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tell.mjs'), r = spawnSync(process.execPath, [me, 'make', dir, out], { encoding: 'utf8' }); assert.equal(r.status, 0); assert.equal(r.stdout.trim(), '2 must-fix, 1 look faults, 10 pictures'); assert.equal(r.stderr, '');
  W('work/verdict.json', '{"block": ["SECRETWORD'); const q = spawnSync(process.execPath, [me, 'make', dir, out], { encoding: 'utf8' }); assert.equal(q.status, 1); assert(!/SECRET/.test(q.stdout + q.stderr));
  fs.rmSync(path.join(dir, 'sheets'), { recursive: true }); fs.rmSync(path.join(dir, 'scenes'), { recursive: true }); W('work/verdict.json', { block }); assert.equal(make(dir, out).pictures, 0);
  console.log('telling tests passed');
} finally { fs.rmSync(top, { recursive: true, force: true }); }
