// Why a film was refused, for the owner's own chat: every finding in full, with the pictures of the faulted shots.
//   node tell.mjs make <a folder with a saved report> <out folder>     findings.txt and up to ten pictures. No keys
//   node tell.mjs send <out folder>                                    to TELEGRAM_CHAT_ID only
// The repo and its log are public: the log gets counts, never a word of the script, a sign or a finding.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const MOST = 10, PIC = /^(sheet|full)\d+\.jpg$/;                       // ten: the most one Telegram album holds
const get = (f, or) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return or; } }, list = x => Array.isArray(x) ? x : [];
export function make(dir, out, name = {}) {
  const v = get(path.join(dir, 'work/verdict.json')); if (!v || !Array.isArray(v.block)) throw new Error('no verdict in this report');
  const look = list(v.lookOnly), rounds = [1, 2, 3].map(n => [n, get(path.join(dir, `work/verdict${n}.json`))]).filter(([, x]) => Array.isArray(x?.block)), part = (title, xs) => [title, ...(xs.length ? xs.map(x => `- ${x}`) : ['- none']), ''];
  const text = [`InforMed ${name.date ?? ''} ${name.piece ?? ''} (${name.mode ?? ''}), film run ${name.shelf ?? ''}`, v.block.length ? 'The last build was refused.' : 'The last build was not refused.', '',
    ...part('MUST FIX (these stop the film)', v.block), ...part('COULD LOOK BETTER (these never stop it)', look), ...(rounds.length > 1 ? rounds.slice(0, -1).flatMap(([n, x]) => part(`ROUND ${n} WAS REFUSED FOR`, x.block)) : [])].join('\n');
  // the pictures: full-size looks at the faulted shots first, then the small sheets those shots are on
  const shots = list(get(path.join(dir, 'scenes/shots.json'), {})?.shots), bad = new Set();
  for (const x of v.block) { const s = /\bshot ([A-Za-z0-9_-]{1,16})\b/.exec(x)?.[1], c = /^scene ([a-z][a-z0-9_]{0,15}),/.exec(x)?.[1]; if (s) bad.add(s); if (c) for (const k of shots) if (k.scene === c) bad.add(k.id); }
  const frames = list(get(path.join(dir, 'sheets/frames.json'))), full = list(get(path.join(dir, 'sheets/full.json'))).filter(f => bad.has(f.shot)).map(f => f.file);
  const sheets = [...new Set(frames.filter(f => bad.has(f.shot)).map(f => `sheet${String(Math.floor(f.n / 8) + 1).padStart(2, '0')}.jpg`))];
  const there = f => PIC.test(f) && fs.existsSync(path.join(dir, 'sheets', f)), a = full.filter(there), b = sheets.filter(there), keep = [...a.slice(0, Math.max(MOST - b.length, 4)), ...b].slice(0, MOST);
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'findings.txt'), text);
  for (const f of keep) fs.copyFileSync(path.join(dir, 'sheets', f), path.join(out, f));
  return { must: v.block.length, look: look.length, pictures: keep.length };
}
export async function send(out, env = process.env, ask = fetch) {
  const { TELEGRAM_BOT_TOKEN: bot, TELEGRAM_CHAT_ID: chat } = env; if (!bot || !chat) throw new Error("Telegram isn't set up");
  const post = async (method, fill) => {                             // an error never carries the address, which holds the bot's key, or Telegram's own words
    const form = new FormData(); form.append('chat_id', chat); fill(form); let j;
    try { j = await (await ask(`https://api.telegram.org/bot${bot}/${method}`, { method: 'POST', body: form, signal: AbortSignal.timeout(120000) })).json(); } catch { throw new Error(`${method}: no answer`); }
    if (!j?.ok) throw new Error(`${method}: refused, code ${Number(j?.error_code) || 'unknown'}`);
  };
  const jpg = f => new Blob([fs.readFileSync(path.join(out, f))], { type: 'image/jpeg' }), pics = fs.readdirSync(out).filter(f => PIC.test(f)).sort().slice(0, MOST);
  await post('sendDocument', f => { f.append('caption', 'Why this film was refused. Nothing is booked by this message.'); f.append('document', new Blob([fs.readFileSync(path.join(out, 'findings.txt'))], { type: 'text/plain' }), 'film-findings.txt'); });
  if (pics.length === 1) await post('sendPhoto', f => f.append('photo', jpg(pics[0]), pics[0]));
  if (pics.length > 1) await post('sendMediaGroup', f => { f.append('media', JSON.stringify(pics.map((_, i) => ({ type: 'photo', media: `attach://p${i}` })))); pics.forEach((x, i) => f.append(`p${i}`, jpg(x), x)); });
  return pics.length;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, a, b] = process.argv.slice(2), e = process.env;
  try {
    if (cmd === 'make') { const r = make(a, b, { piece: e.PIECE_ID, date: e.CONTENT_DATE, mode: e.FLAT_MODE, shelf: e.HSD_SHELF }); console.log(`${r.must} must-fix, ${r.look} look faults, ${r.pictures} pictures`); }
    else if (cmd === 'send') console.log(`sent to the owner: the findings and ${await send(a)} pictures`);
    else throw new Error('unknown command');
  } catch (x) { console.log('NOT SENT:', cmd === 'send' || /^(no verdict|unknown)/.test(x.message) ? x.message : 'the report could not be read'); process.exit(1); }
}
