// node call_test.mjs     the follower of a Claude call: slow, stalled, too long, failed, and through the real maker with a made-up Claude. No key, no Claude
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync } from 'child_process'; import { fileURLToPath } from 'url';
import { follow, LIMITS, QUIET, EVERY } from './call.mjs';
const bad = [], ok = (x, why) => { if (!x) bad.push(why); }, wait = ms => new Promise(r => { const t = setTimeout(r, ms); if (ms >= 60000) t.unref(); }), SECRET = 'pancreas';
const start = { type: 'stream_event', event: { type: 'message_start' } }, ping = { type: 'stream_event', event: { type: 'ping' } }, think = { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 100, estimated_tokens_delta: 1000 }, text = { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: SECRET.repeat(200) } } }, retry = { type: 'system', subtype: 'api_retry', attempt: 1, error_status: 529, error: SECRET }, result = { type: 'result', subtype: 'success', result: SECRET };
/** A made-up call: [ms to wait, message] in turn. Like the real one, it throws a raw abort when it is stopped. */
async function run(steps, o = {}) {
  let cut, stops = 0; const aborted = new Promise((_, no) => { cut = () => { stops++; no(new Error('Operation aborted')); }; }); aborted.catch(() => {});
  const calls = async function* () { for (const [ms, m] of steps) { await Promise.race([wait(ms), aborted]); if (m instanceof Error) throw m; yield m; } }, lines = [], t0 = Date.now(); let out, err;
  try { out = await follow('scenes', calls(), cut, m => m.type === 'result' ? m.result : undefined, { limit: 2500, quiet: 400, every: 100, log: x => lines.push(x), ...o }); } catch (e) { err = e; }
  return { out, err, stops, lines, log: lines.join('\n'), ms: Date.now() - t0 };
}
const many = (n, ms, m) => Array.from({ length: n }, () => [ms, m]);
const [slow, mid, never, pings, long, late, limit, twice, none] = await Promise.all([
  run([[10, start], ...many(12, 60, think), ...many(6, 60, text), [10, result]]),
  run([[10, start], ...many(3, 20, think), [60000, result]]),
  run([[60000, start]]),
  run([[10, start], ...many(100, 50, ping)]),
  run([[10, start], ...many(200, 50, text)], { limit: 700 }),
  run([[10, start], [10, result], [60000, ping]]),
  run([[10, start], [10, new Error('CLAUDE_LIMIT five_hour')]]),
  run([[10, retry], [10, start], [10, think], [10, start], [10, result]]),
  run([[10, start], [10, think]])]);
ok(slow.out === SECRET && !slow.stops && !slow.err, 'a slow call that keeps going was stopped'); ok(slow.ms > 800 && slow.lines.length > 4 && /thinking, about \d+k thinking tokens/.test(slow.log) && /writing, about 12k thinking tokens, \d+k characters/.test(slow.log), 'a slow call does not say how it is going');
ok(/answered in 1 s, about 12k thinking tokens, 10k characters written, 1 started, 0 retried/.test(slow.log), 'the last line of a good call is wrong: ' + slow.lines.at(-1));
for (const [k, r] of Object.entries({ mid, never, pings })) ok(r.err?.stopped === 'quiet' && r.stops === 1 && r.ms < 1500 && /no sign of life/.test(r.err.message) && /STOPPED/.test(r.log) && !/Operation aborted/.test(r.err.message), `a stalled call (${k}) did not stop early with its reason: ${r.err?.message}`);
ok(/nothing yet/.test(never.log) && /thinking, about 3k/.test(mid.log), 'a call that never began looks like one that stalled later');
ok(long.err?.stopped === 'long' && long.stops === 1 && /still working at its limit/.test(long.err.message) && long.ms < 1500, 'a call over its limit did not stop with its reason');
ok(late.out === SECRET && !late.err && late.ms < 1500, 'a whole answer was thrown away because the call did not close'); ok(limit.err?.message === 'CLAUDE_LIMIT five_hour' && !limit.err.stopped && !limit.stops, 'another fault was given the wrong reason');
ok(/2 started, 1 retried/.test(twice.log) && twice.out === SECRET, 'a call that began again is not counted'); ok(none.out === undefined && !none.err, 'a call that ended with no answer has one');
for (const r of [slow, mid, never, pings, long, late, twice]) ok(!r.log.includes(SECRET) && !String(r.err?.message).includes(SECRET), 'the log has a word of the answer');
ok(QUIET <= 10 * 60000 && QUIET >= 5 * 60000 && LIMITS.scenes > 1.5 * 30 * 60000 && EVERY < QUIET, 'the limits are not sensible');
const here = path.dirname(fileURLToPath(import.meta.url)), wf = fs.readFileSync(path.join(here, '../../.github/workflows/hsd-maker.yml'), 'utf8'), job = Number(/make:[\s\S]*?timeout-minutes: (\d+)/.exec(wf)?.[1]);
ok(job >= (3 * LIMITS.scenes + 3 * LIMITS.look) / 60000 + 30, `the job (${job} minutes) ends before its calls may`);
// through the real maker: the answer is written down, a failed call ends the step
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hsd-call-')), J = (f, x) => fs.writeFileSync(path.join(d, f), typeof x === 'string' ? x : JSON.stringify(x));
J('script.json', { title: SECRET, cover: { words: '' }, shots: [{ text: 'It rests.', lab: 'REST', care: 'none' }] }); J('timeline.json', { dur: 2, shots: [{ t0: 0, t1: 2, lab: 'REST', words: [['It', 'it', 0, .3]] }] });
J('sdk.mjs', `export async function* query({ options }) { if (!options.includePartialMessages || !options.abortController) throw new Error('not followed'); yield ${JSON.stringify(start)}; yield ${JSON.stringify(think)}; if (process.env.FAKE === 'fail') { yield { type: 'result', subtype: 'error_during_execution', is_error: true }; return; } yield { type: 'result', subtype: 'success', result: '${SECRET} plan\\n\`\`\`python\\nx = 1\\n\`\`\`' }; }`);
const env = { ...process.env, HSD_DIR: d, HSD_SDK: path.join(d, 'sdk.mjs') }; for (const k of ['GITHUB_ACTIONS', 'HSD_LOCAL', 'INFORMED_METER_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']) delete env[k];
const go = more => spawnSync(process.execPath, [path.join(here, 'maker.mjs'), 'write'], { env: { ...env, ...more }, encoding: 'utf8' }), good = go({}), written = fs.existsSync(path.join(d, 'work/scenes.py')) && fs.readFileSync(path.join(d, 'work/scenes.py'), 'utf8'); fs.rmSync(path.join(d, 'work'), { recursive: true, force: true }); const fail = go({ FAKE: 'fail' });
ok(good.status === 0 && written === 'x = 1\n' && /agent scenes: answered/.test(good.stdout) && /WROTE scenes.py/.test(good.stdout), 'the maker did not write the answer down: ' + good.stderr.slice(0, 300)); ok(!(good.stdout + good.stderr).includes(SECRET), 'the maker wrote a word of the answer in the log');
ok(fail.status !== 0 && /the agent ended with error_during_execution/.test(fail.stderr) && !fs.existsSync(path.join(d, 'work/scenes.py')), 'a failed call went on');
fs.rmSync(d, { recursive: true, force: true });
if (bad.length) { console.log('FAIL', bad.join('; ')); process.exit(1); } console.log('call tests passed');
