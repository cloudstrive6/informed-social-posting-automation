// The maker's own shelf in the project's private store:  ../../node_modules/.bin/tsx store.mjs <command>. Only this and film-pull/film-push hold the store's keys.
//   send <name.tar> | fetch <name.tar>   one packed file between this run's jobs, under maker/<HSD_SHELF>/
//   people                               facts about the people in recent videos -> work/recent_people.json (a damaged or missing one is left out)
//   person                               this video's person -> maker/people/<mode>/<date>-<piece>.json
//   clear                                removes this run's packed files except report.tar, and shelves over 7 days old. Nothing outside maker/ is ever touched.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url'; import { clean } from './people_check.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), env = process.env, SHELF = /^\d{8}-\d+-\d+$/, NAME = /^[a-z0-9-]+\.tar$/, DAYS = 7, PEOPLE = 30;
export async function run(cmd, arg, s, now = Date.now()) {
  const shelf = () => { if (!SHELF.test(env.HSD_SHELF || '')) throw new Error('no shelf'); return `maker/${env.HSD_SHELF}`; };
  const name = () => { if (!NAME.test(arg || '')) throw new Error('bad name'); return arg; };
  const mode = () => { if (!['real', 'test'].includes(env.FLAT_MODE)) throw new Error('no mode'); return env.FLAT_MODE; };
  const own = () => { if (!/^\d{4}-\d\d-\d\d$/.test(env.CONTENT_DATE || '') || !/^S\d+$/.test(env.PIECE_ID || '')) throw new Error('no piece'); return `${env.CONTENT_DATE}-${env.PIECE_ID}.json`; };
  if (cmd === 'send') { await s.upload(`${shelf()}/${name()}`, path.join(here, arg)); return 'sent'; }
  if (cmd === 'fetch') { if (!(await s.download(`${shelf()}/${name()}`, path.join(here, arg)))) throw new Error('it is not there'); return 'fetched'; }
  if (cmd === 'people') {
    const at = `maker/people/${mode()}/`, keys = (await s.list(at)).filter(k => !k.endsWith('/' + own())).slice(-PEOPLE), out = [];
    for (const k of keys) { let p; try { p = clean(JSON.parse(String(await s.get(k)))); } catch { /* damaged */ } if (p) out.push(p); }
    fs.mkdirSync(path.join(here, 'work'), { recursive: true }); fs.writeFileSync(path.join(here, 'work/recent_people.json'), JSON.stringify(out)); return `${out.length} recent people, ${keys.length - out.length} not readable`;
  }
  if (cmd === 'person') { const f = path.join(here, 'work/person_summary.json'); if (!fs.existsSync(f)) return 'nobody in this video'; const p = clean(JSON.parse(fs.readFileSync(f, 'utf8'))); if (p) await s.put(`maker/people/${mode()}/${own()}`, Buffer.from(JSON.stringify(p))); return 'person kept'; }
  if (cmd === 'clear') {
    const cut = new Date(now - DAYS * 86400e3).toISOString().slice(0, 10).replace(/-/g, ''), me = shelf().slice(6); let n = 0;
    for (const k of await s.list('maker/')) { const [top, id, file, more] = k.split('/'); if (top !== 'maker' || !SHELF.test(id) || !NAME.test(file || '') || more !== undefined) continue; if ((id === me && file !== 'report.tar') || id.slice(0, 8) < cut) { await s.remove(k); n++; } }
    return `${n} removed`;
  }
  throw new Error('unknown command');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv[3]; process.chdir(path.join(here, '../..'));                          // the project's code finds its settings from the repo's top folder
  const { heroStore } = await import('../../src/hero/cli.ts'), { b2Store } = await import('../../src/flat/store.ts');
  try { console.log('store:', await run(process.argv[2], arg, heroStore(b2Store()))); } catch (e) { console.log(`store: ${process.argv[2]} failed (${e?.name})`); process.exitCode = 1; }
}
