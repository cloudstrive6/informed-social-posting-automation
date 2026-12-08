// Test helper: makes a timing.json for a script. Either made up from word lengths, or matched to a list of heard words.
//   node tests/timing.mjs script.json out.json [heard.words.json duration]
import fs from "node:fs"; import { fileURLToPath } from "node:url";
import { clean } from "../lib/text.mjs";

export function fakeTiming(script, speed = 1) {
  let t = 0.16; const scenes = script.scenes.map(s => {
    const start = t, words = s.text.trim().split(/\s+/).map(w => {
      const d = (0.11 + 0.042 * w.replace(/[^a-z0-9]/gi, "").length) / speed, o = { w, start: +t.toFixed(3), end: +(t + d).toFixed(3) };
      t += d + (/[.?!]$/.test(w) ? 0.34 : /[,;:]$/.test(w) ? 0.16 : 0.015); return o;
    });
    const end = words.at(-1).end; t += 0.1; return { id: s.id, start: +start.toFixed(3), end, words };
  });
  return { fps: 60, duration: Math.ceil((scenes.at(-1).end + 0.27) * 60) / 60, scenes };
}
/** heard: [[word, start, end], ...]. Matches the script's words to them in order, then fills any gaps evenly. */
export function matchTiming(script, heard, duration) {
  const want = script.scenes.flatMap((s, si) => s.text.trim().split(/\s+/).map(w => ({ w, si }))), n = want.length, m = heard.length;
  const same = (a, b) => { const x = clean(a), y = clean(b); return x === y ? 2 : x[0] && x[0] === y[0] ? 0.6 : 0; }, D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) D[i][j] = Math.max(D[i + 1][j], D[i][j + 1], same(want[i].w, heard[j][0]) + D[i + 1][j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) { const q = same(want[i].w, heard[j][0]); if (q && Math.abs(D[i][j] - q - D[i + 1][j + 1]) < 1e-9) { want[i].start = heard[j][1]; want[i].end = heard[j][2]; i++; j++; } else if (D[i + 1][j] >= D[i][j + 1]) i++; else j++; }
  for (let i = 0; i < n; i++) if (want[i].start === undefined) { let k = i; while (k < n && want[k].start === undefined) k++; const a = i ? want[i - 1].end : 0.05, b = k < n ? Math.max(want[k].start, a + 0.08 * (k - i)) : duration - 0.2; for (let q = i; q < k; q++) { want[q].start = a + (b - a) * (q - i) / (k - i); want[q].end = a + (b - a) * (q - i + 0.95) / (k - i); } }
  let last = 0; for (const w of want) { w.start = Math.max(w.start, last + 0.02); w.end = Math.max(w.end, w.start + 0.05); last = w.start; }
  const scenes = script.scenes.map((s, si) => { const ws = want.filter(w => w.si === si).map(w => ({ w: w.w, start: +w.start.toFixed(3), end: +Math.min(w.end, duration).toFixed(3) })); return { id: s.id, start: ws[0].start, end: ws.at(-1).end, words: ws }; });
  return { fps: 60, duration: Math.round(duration * 60) / 60, scenes };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , inp, out, heardFile, secs] = process.argv, script = JSON.parse(fs.readFileSync(inp, "utf8"));
  const heard = heardFile && JSON.parse(fs.readFileSync(heardFile, "utf8")).segments.flatMap(s => s.words);
  fs.writeFileSync(out, JSON.stringify(heard ? matchTiming(script, heard, Number(secs)) : fakeTiming(script)));
}
