// Follows one Claude call: counts what comes back, says so in the log now and then, and stops a call that has gone quiet or runs too long.
// The log of a cloud run is public, so only times, counts and error numbers are written, never a word of the script or the answer.
export const LIMITS = { scenes: 50 * 60000, look: 15 * 60000 }, QUIET = 8 * 60000, EVERY = 2 * 60000;      // the scenes took 17 to 19 minutes in every good run up to 2026-12-28; Claude shows life about once a second, also while it thinks

/** Reads the messages of `calls` to the end. `use(m)` sees each one and returns the answer when it has it. Throws a plain reason, with `.stopped` 'quiet' or 'long', when this stopped the call.
 *  An error of the Claude program itself can quote anything, so only its exit code is passed on, unless `raw` (a run on a PC). What `use` throws is ours and goes on as it is. */
export async function follow(name, calls, stop, use, { limit = LIMITS[name], quiet = QUIET, every = EVERY, grace = 20000, raw = false, log = console.log } = {}) {
  if (!(limit > 0)) throw new Error('no time limit for ' + name);
  const t0 = Date.now(), s = x => Math.round(x / 1000); let last = t0, thought = 0, wrote = 0, starts = 0, retries = 0, status = '', out, why, ours, leave; const left = new Promise((_, no) => { leave = no; }); left.catch(() => {});
  const now = () => `${s(Date.now() - t0)} s: ${!starts ? 'nothing yet' : wrote ? 'writing' : 'thinking'}, about ${Math.round(thought / 1000)}k thinking tokens, ${Math.round(wrote / 1000)}k characters written, ${starts} started, ${retries} retried${status}, last sign of life ${s(Date.now() - last)} s ago`;
  const end = (kind, text) => { if (why) return; why = Object.assign(new Error(`agent ${name} was stopped: ${text}`), { stopped: kind }); if (out === undefined) log(`agent ${name}: STOPPED, ${text}. ${now()}`); stop(); setTimeout(() => leave(why), grace).unref(); };      // a program that ignores the stop is not waited for
  const say = setInterval(() => { if (out === undefined && !why) log(`agent ${name}: ${now()}`); }, every);
  const look = setInterval(() => { if (Date.now() - last >= quiet) end('quiet', `no sign of life for ${s(quiet)} s`); else if (Date.now() - t0 >= limit) end('long', `still working at its limit of ${s(limit)} s`); }, Math.min(5000, quiet / 4, limit / 4));
  const it = calls[Symbol.asyncIterator]();
  try {
    for (;;) {
      const { done, value: m } = await Promise.race([it.next(), left]); if (done) break;
      const e = m.type === 'stream_event' ? m.event : undefined;
      if (e?.type === 'message_start') { starts++; last = Date.now(); }                                      // a retry waiting its turn, or a ping, is no sign of life
      else if (e?.type === 'content_block_delta') { last = Date.now(); wrote += (e.delta?.text ?? e.delta?.partial_json ?? '').length; }
      else if (m.type === 'system' && m.subtype === 'thinking_tokens') { last = Date.now(); thought += Number(m.estimated_tokens_delta) || 0; }
      else if (m.type === 'system' && m.subtype === 'api_retry') { retries++; status = Number.isInteger(m.error_status) ? ` (last error ${m.error_status})` : ' (no answer)'; }
      else if (m.type === 'assistant' || m.type === 'result') last = Date.now();
      let got; try { got = await use(m); } catch (e) { ours = e; throw e; } if (got !== undefined) out = got;
    }
  } catch (e) {
    let t; await Promise.race([Promise.resolve(it.return?.()).catch(() => {}), new Promise(r => { t = setTimeout(r, Math.min(grace, 5000)); })]); clearTimeout(t);      // closes the program, as a plain loop would, but never waits for it without end
    if (ours) throw ours;
    if (!why) throw raw ? e : new Error(`agent ${name}: the Claude program failed${/code (\d+)/.exec(e?.message)?.[1] ? ', exit code ' + /code (\d+)/.exec(e.message)[1] : ''}, after ${now()}`);
    if (out === undefined) throw why;                                                                       // stopped by this: its reason, not the raw abort. A whole answer that is already in is kept
  }
  finally { clearInterval(say); clearInterval(look); }
  if (out === undefined && why) throw why;
  if (out !== undefined) log(`agent ${name}: answered in ${s(Date.now() - t0)} s, about ${Math.round(thought / 1000)}k thinking tokens, ${Math.round(wrote / 1000)}k characters written, ${starts} started, ${retries} retried`);
  return out;
}
