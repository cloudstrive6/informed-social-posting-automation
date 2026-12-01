// Contact sheets to look at by eye.
//   node tests/sheets.mjs <folder>                                          every part (three moments each) and every backdrop, in both formats
//   node tests/sheets.mjs <folder> <name> script.json timing.json shots.json   one video: every transition (eight frames each), and one frame every 1.5 s
import fs from "node:fs"; import path from "node:path";
import { openKit } from "../lib/browser.mjs"; import { CAT, buildPlan } from "../lib/plan.mjs";
import { build } from "./gallery.mjs";

const [, , dir, name, ...files] = process.argv; fs.mkdirSync(dir, { recursive: true });
const kit = await openKit(), page = await kit.page();
/** draws moments [{t, label}] as one picture */
async function sheet(file, plan, cols, width, pick) {
  const info = await page.evaluate(q => K.open(q), plan), moments = pick(info);
  const jpg = await page.evaluate(([list, cols, tw]) => {
    const th = Math.round(tw * K.H / K.W), c = document.createElement("canvas"); c.width = cols * tw; c.height = Math.ceil(list.length / cols) * (th + 24); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.fillStyle = "#000"; g.fillRect(0, 0, c.width, c.height);
    list.forEach(({ t, label }, i) => { K.renderAt(t); const x = (i % cols) * tw, y = Math.floor(i / cols) * (th + 24); g.drawImage(document.getElementById("c"), x, y + 20, tw - 4, th); g.fillStyle = "#fff"; g.font = "14px sans-serif"; g.fillText(label, x + 4, y + 15); });
    return c.toDataURL("image/jpeg", 0.9).slice(23);
  }, [moments, cols, width]);
  fs.writeFileSync(path.join(dir, file), Buffer.from(jpg, "base64")); console.log(file, moments.length);
}
const last = p => p.T - 1 / 60;
if (!files.length) {
  for (const [kind, tag, cols, w] of [["short", "9x16", 9, 230], ["long", "16x9", 6, 400]]) {
    const { script, timing, shots } = build(kind), { plan, problems } = buildPlan(script, timing, shots); if (!plan) throw new Error(problems.join("; "));
    const all = info => info.shots.flatMap(s => { const end = Math.min(s.hide - 0.05, last(plan)); return [0.12, 0.55, 1].map(f => ({ t: s.full < 0 ? f * end : s.full + (end - s.full) * f, label: `${s.part} ${(s.full + (end - s.full) * f).toFixed(1)}` })); });
    for (let part = 0, size = kind === "short" ? 9 : 8; part * size < plan.shots.length; part++) await sheet(`parts-${tag}-${part + 1}.jpg`, plan, cols, w, info => all(info).slice(part * size * 3, (part + 1) * size * 3));
    const one = build(kind, { lines: undefined }), names = Object.keys(CAT.backdrops), base = buildPlan(one.script, one.timing, one.shots).plan;
    const jpg = await page.evaluate(async ([p, names, tw, cols]) => {
      const th = Math.round(tw * p.H / p.W), c = document.createElement("canvas"); c.width = cols * tw; c.height = Math.ceil(names.length * 2 / cols) * (th + 24); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; let n = 0;
      for (const [i, b] of names.entries()) { await K.open({ ...p, theme: i, backdrop: b, backdropForm: b === "medicine" ? "tablet" : null }); for (const t of [9.5, 43.5]) { K.renderAt(t); const x = (n % cols) * tw, y = Math.floor(n / cols) * (th + 24); g.drawImage(document.getElementById("c"), x, y + 20, tw - 4, th); g.fillStyle = "#fff"; g.font = "14px sans-serif"; g.fillText(b, x + 4, y + 15); n++; } }
      return c.toDataURL("image/jpeg", 0.9).slice(23);
    }, [base, names, w, kind === "short" ? 8 : 6]);
    fs.writeFileSync(path.join(dir, `backdrops-${tag}.jpg`), Buffer.from(jpg, "base64")); console.log(`backdrops-${tag}.jpg`, names.length * 2);
  }
} else {
  const [script, timing, shots] = files.map(f => JSON.parse(fs.readFileSync(f, "utf8"))), { plan, problems } = buildPlan(script, timing, shots); if (!plan) throw new Error(problems.join("; "));
  const tall = plan.H > plan.W, per = tall ? 4 : 8, w = tall ? 245 : 250;
  const joins = info => info.joins.flatMap(j => [-0.04, 0.12, 0.26, 0.4, 0.54, 0.68, 0.84, 1.02].map(f => ({ t: Math.min(last(plan), j.out0 + (j.in1 - j.out0) * f), label: (j.out0 + (j.in1 - j.out0) * f).toFixed(2) })));
  const total = plan.shots.length - (plan.loop ? 0 : 1);
  for (let k = 0; k * per < total; k++) await sheet(`${name}-transitions-${k + 1}.jpg`, plan, 8, w, info => joins(info).slice(k * per * 8, (k + 1) * per * 8));
  const n = Math.ceil(plan.T / 1.5), size = tall ? 32 : 36; for (let k = 0; k * size < n; k++) await sheet(`${name}-frames-${k + 1}.jpg`, plan, tall ? 8 : 6, tall ? 245 : 330, () => Array.from({ length: Math.min(size, n - k * size) }, (_, i) => { const t = Math.min(last(plan), (k * size + i) * 1.5); return { t, label: t.toFixed(1) }; }));
}
if (kit.errors.length) console.error("page error", kit.errors[0]); await kit.close();
