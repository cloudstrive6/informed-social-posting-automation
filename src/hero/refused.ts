/**
 * Why a film was refused, for the owner only. The film's maker leaves a report on its shelf in the private store
 * (style-tests/hsd/store.mjs), whatever happened. This reads the unpacked report as plain data: nothing in it is run, and
 * only files with these exact names are opened. It holds private words, so the public log gets counts only.
 */
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";

/** Telegram takes captions of 1,024 characters and photos of 10 MB. Ten pictures are enough for every sheet the reviewer gets (eight). */
const CAPTION = 1000, PICTURES = 10, BIG = 10 * 1024 * 1024;

/** The newest report a run left on its shelf: maker/<date>-<run>-<attempt>/report.tar. The run is its number and nothing else. */
export function newestReport(keys: string[], run: string | undefined): string {
  if (!/^\d{5,20}$/.test(run ?? "")) throw new Error("name the film run by its number");
  const mine = keys.flatMap(k => { const m = /^maker\/(\d{8})-(\d+)-(\d+)\/report\.tar$/.exec(k); return m && m[2] === run ? [{ k, n: Number(m[3]), d: m[1] }] : []; });
  mine.sort((a, b) => a.n - b.n || a.d.localeCompare(b.d));
  if (!mine.length) throw new Error("this run left no report, or it was cleared after a week");
  return mine[mine.length - 1].k;
}

export interface Refused { text: string; pictures: { file: string; caption: string }[]; counts: string }
/** Report values are data of any shape: only words and numbers are shown or compared. */
const str = (x: unknown) => (typeof x === "string" || typeof x === "number" ? String(x) : "");
/** Counted the way Telegram counts, and never through the middle of an emoji. */
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/, "")}…` : s);

/** Everything the last round said, and the pictures its findings are about. `shelf` is the attempt the report is from. */
export function refusedReport(dir: string, name: string, shelf = ""): Refused {
  const plain = (f: string) => { // a real file inside the report, never something a link leads to
    try { const s = lstatSync(join(dir, f)), real = realpathSync(join(dir, f)); return s.isFile() && s.size > 0 && s.size < BIG && real === join(realpathSync(dir), f); } catch { return false; }
  };
  const read = (f: string): any => { if (!plain(f)) return undefined; try { return JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { return undefined; } };
  const list = (x: unknown): any[] => (Array.isArray(x) ? x.slice(0, 500) : []), words = (x: unknown) => list(x).map(str).filter(Boolean);
  const verdict = read("work/verdict.json"), look = read("work/look.json"), block = words(verdict?.block), soft = words(verdict?.lookOnly);
  const must = list(look?.findings).filter(f => str(f?.kind) && f.kind !== "look" && Number.isFinite(f.t)).map(f => ({ shot: str(f.shot), t: f.t as number, says: `${str(f.kind)}, shot ${str(f.shot)} at ${f.t} s: ${str(f.what)} Fix: ${str(f.fix)}` }));
  // a build clears the picture review but not the verdict before it, so a verdict with no review of its own can be an older build's
  const old = !!verdict && !look && !block.some(x => x.startsWith("the pictures were never reviewed"));
  /** The picture review is newer than the verdict beside it. */
  const ahead = !!verdict && !!look && must.some(f => !block.includes(f.says));
  const why = !verdict ? ["The film step stopped before anything was judged, so what is below, if anything, was never weighed."]
    : ahead ? ["The last picture review was cut short before it was judged. MUST FIX is from the build before it; WHERE TO SEE IT is from the last one."]
    : old ? ["The last build was never judged: its review broke, or the step stopped first. The faults below are from the build before it, and may be fixed since."]
    : !block.length ? ["The last review found nothing that stops the film. A later step (packing, drawing or joining) broke."]
    : look ? [] : ["Nobody reviewed the pictures of this last build."];

  // the pictures nearest to each fault: the sheet with that moment, and a full-size one if there is one. The same shot first, or else by time alone
  type Spot = { says: string; shots: string[]; t?: number };
  const plan = read("scenes/shots.json"), cuts = list(plan?.shots).filter(x => str(x?.id) && Number.isFinite(x.t0)), full = list(read("sheets/full.json")).filter(x => /^full\d{2}\.jpg$/.test(str(x?.file)) && Number.isFinite(x.t)), frames = list(read("sheets/frames.json")).filter(x => Number.isInteger(x?.n) && x.n >= 0 && Number.isFinite(x.t));
  const ids = [...new Set([...cuts.map(x => str(x.id)), ...frames.map(x => str(x.shot))])].filter(Boolean);
  const named = (s: string) => { if (ids.includes(s)) return [s]; const w = new Set(s.toLowerCase().match(/[a-z0-9_-]+/g) ?? []); return [...w].flatMap(x => ids.filter(id => id.toLowerCase() === x)); }; // a reviewer may name two shots at once: "c1/c2"
  /** The program's own faults name a shot, two shots, or a scene and the time inside it. One that names neither goes as words only. */
  const programs = (says: string): Spot => {
    const at = /^scene (\w+), (\d+(?:\.\d+)?) s \(scene time\)/.exec(says);
    if (at) { const own = cuts.filter(x => str(x.scene) === at[1]), from = list(plan?.scenes).find(x => str(x?.id) === at[1])?.t0, start = Number.isFinite(from) ? from as number : Math.min(...own.map(x => x.t0 as number)); return own.length ? { says, shots: own.map(x => str(x.id)), t: start + Number(at[2]) } : { says, shots: [] }; }
    const shots = named([...says.slice(0, 300).matchAll(/\bshots? ([\w-]+)(?: and ([\w-]+))?/g)].map(m => `${m[1]} ${m[2] ?? ""}`).join(" ")), when = / at (\d+(?:\.\d+)?) s\b/.exec(says); return { says, shots, ...(shots.length && when ? { t: Number(when[1]) } : {}) };
  };
  const spots: Spot[] = [...must.map(f => ({ says: f.says, shots: named(f.shot), t: f.t })), ...(old || ahead ? [] : block.filter(x => !must.some(f => f.says === x)).map(programs))]; // an older build's faults are never shown on a newer build's pictures
  const seen = new Map<string, string[]>(), found = spots.map(f => {
    const where: { file: string; at: string }[] = [], add = (file: string, at: string) => { if (!plain(file) || where.some(w => w.file === file)) return; seen.set(file, [...(seen.get(file) ?? []), `${at}: ${f.says}`]); where.push({ file, at }); };
    const near = (xs: any[]) => [...xs].sort((a, b) => Math.abs(a.t - f.t!) - Math.abs(b.t - f.t!))[0];
    // a time inside a scene belongs to one of its shots; a finding or a cut that names two shots shows both
    const groups = /^scene /.test(f.says) || !f.shots.length ? [f.shots] : f.shots.map(x => [x]);
    for (const g of groups) {
      if (!g.length && f.t === undefined) continue;
      const mine = (xs: any[]) => xs.filter(x => !g.length || g.includes(str(x.shot))), a = mine(frames), small = f.t === undefined ? a[Math.floor(a.length / 2)] : near(a), b = g.length ? mine(full) : [], big = f.t === undefined ? b[0] : near(b);
      if (small) add(join("sheets", `sheet${String(Math.floor(small.n / 8) + 1).padStart(2, "0")}.jpg`), `the frame marked ${small.t.toFixed(1)} s`); // eight frames to a sheet, each stamped with its time
      if (big) add(join("sheets", big.file), `full size, ${big.t.toFixed(1)} s`);
    }
    return { says: f.says, where };
  });
  // the sheets go first: there are at most eight, so every fault is in a picture that is sent
  const order = [...seen].sort(([a], [b]) => Number(basename(b).startsWith("sheet")) - Number(basename(a).startsWith("sheet"))).slice(0, PICTURES);
  const pictures = order.map(([file, says]) => { const each = Math.floor(CAPTION / says.length) - 2; return { file: join(dir, file), caption: cut(`${file.slice(7)}\n${says.map(s => cut(s, Math.max(20, each - 14))).join("\n\n")}`, CAPTION) }; });
  const went = new Set(order.map(([file]) => file)), see = found.map(s => `  - ${s.says}\n    see: ${s.where.filter(w => went.has(w.file)).map(w => `${w.file.slice(7)}, ${w.at}`).join("; ") || "no picture"}`);
  const script = list(read("script.json")?.shots).map((s, i) => `  ${i + 1}. ${str(s?.text)}`);
  const text = [`${name}: why no film came back`, ...(shelf ? [`From ${shelf}`] : []), "", ...why,
    ...(verdict ? ["", `MUST FIX (${block.length})`, ...block.map(x => `  - ${x}`), "", `HOW IT LOOKS (${soft.length}), never a reason to stop it`, ...soft.map(x => `  - ${x}`)] : []),
    ...(see.length ? ["", "WHERE TO SEE IT", ...see] : []), ...(script.length ? ["", "THE SCRIPT", ...script] : [])].join("\n");
  return { text, pictures, counts: verdict ? `${block.length} must-fix, ${soft.length} look, ${must.length} from the picture review, ${pictures.length} pictures${old ? ", from the build before the last" : ""}` : "no verdict in this report" };
}
