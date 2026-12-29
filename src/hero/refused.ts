/**
 * Why a film was refused, for the owner only. The film's maker leaves a report on its shelf in the private store
 * (style-tests/hsd/store.mjs), whatever happened. This reads the unpacked report as plain data: nothing in it is run, and
 * only files with these exact names are opened. It holds private words, so the public log gets counts only.
 */
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Telegram's limit for a picture's caption, and pictures enough to see every fault without filling the chat. */
const CAPTION = 1000, PICTURES = 10, BIG = 20 * 1024 * 1024;

/** The newest report a run left on its shelf: maker/<date>-<run>-<attempt>/report.tar. The run is its number and nothing else. */
export function newestReport(keys: string[], run: string | undefined): string {
  if (!/^\d{5,20}$/.test(run ?? "")) throw new Error("name the film run by its number");
  const mine = keys.flatMap(k => { const m = /^maker\/(\d{8})-(\d+)-(\d+)\/report\.tar$/.exec(k); return m && m[2] === run ? [{ k, n: Number(m[3]), d: m[1] }] : []; });
  mine.sort((a, b) => a.n - b.n || a.d.localeCompare(b.d));
  if (!mine.length) throw new Error("this run left no report, or it was cleared after a week");
  return mine[mine.length - 1].k;
}

interface Finding { kind: string; shot: string; t: number; what: string; fix: string }
export interface Refused { text: string; pictures: { file: string; caption: string }[]; counts: string }

/** Everything the last round said, and the pictures its findings are about. */
export function refusedReport(dir: string, name: string): Refused {
  const plain = (f: string) => { try { const s = lstatSync(join(dir, f)); return s.isFile() && s.size > 0 && s.size < BIG; } catch { return false; } };
  const read = (f: string): any => { if (!plain(f)) return undefined; try { return JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { return undefined; } };
  const list = (x: unknown): any[] => (Array.isArray(x) ? x : []), words = (x: unknown) => list(x).filter(v => typeof v === "string") as string[];
  const verdict = read("work/verdict.json"), look = read("work/look.json"), block = words(verdict?.block), soft = words(verdict?.lookOnly);
  const all = list(look?.findings).filter((f): f is Finding => !!f && typeof f.kind === "string" && Number.isFinite(f.t));
  const must = all.filter(f => f.kind !== "look"), at = (f: Finding) => `${f.kind}, shot ${f.shot} at ${f.t} s: ${f.what} Fix: ${f.fix}`;
  const lines = list(read("script.json")?.shots).map((s, i) => `  ${i + 1}. ${s?.text ?? ""}`);
  const text = [`${name}: what stopped this film`, "",
    ...(verdict ? [`MUST FIX (${block.length})`, ...block.map(x => `  - ${x}`), "", `HOW IT LOOKS (${soft.length}), never a reason to stop it`, ...soft.map(x => `  - ${x}`)] : ["The film step stopped before anything was judged, so this report holds no findings."]),
    ...(verdict && !look ? ["", "Nobody reviewed the pictures of this last build."] : []),
    ...(lines.length ? ["", "THE SCRIPT", ...lines] : [])].join("\n");

  // the picture nearest to each fault: a full-size one of the same shot if there is one, and the sheet with that moment
  const pictures = new Map<string, string[]>(), add = (file: string, caption: string) => { if (plain(file)) pictures.set(file, [...(pictures.get(file) ?? []), caption]); };
  const near = (xs: any[], f: Finding) => xs.filter(x => String(x?.shot) === String(f.shot) && Number.isFinite(x?.t)).sort((a, b) => Math.abs(a.t - f.t) - Math.abs(b.t - f.t))[0];
  const full = list(read("sheets/full.json")).filter(x => /^full\d{2}\.jpg$/.test(x?.file)), frames = list(read("sheets/frames.json")).filter(x => Number.isInteger(x?.n) && x.n >= 0);
  for (const f of must) {
    const small = near(frames, f), big = near(full, f);
    if (small) add(`sheets/sheet${String(Math.floor(small.n / 8) + 1).padStart(2, "0")}.jpg`, `Frame marked ${Number(small.t).toFixed(1)} s, shot ${small.shot}. ${at(f)}`); // eight frames to a sheet, each stamped with its time
    if (big) add(`sheets/${big.file}`, `${Number(big.t).toFixed(1)} s, shot ${big.shot}, the nearest full-size picture. ${at(f)}`);
  }
  const cut = (s: string) => { const c = [...s]; return c.length > CAPTION ? `${c.slice(0, CAPTION - 1).join("")}…` : s; };
  const sent = [...pictures].slice(0, PICTURES).map(([file, c]) => ({ file: join(dir, file), caption: cut(c.join("\n\n")) }));
  return { text, pictures: sent, counts: verdict ? `${block.length} must-fix, ${soft.length} look, ${must.length} seen in the pictures, ${sent.length} pictures` : "no verdict in this report" };
}
