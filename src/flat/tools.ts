/**
 * Small adapters for the contract's commands and for ffmpeg. There's never a shell: every argument is passed on its own.
 * A command's output can hold private text, so it's saved in the piece's private folder and never printed.
 */
import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../lib/config.js";
import { log } from "../lib/log.js";
import { cleanEnv } from "./agent.js";
import { VOICE_STOPS } from "./settings.js";
import { fileSha, hashOf, loadJson, Skip, writeWhole, type Piece } from "./state.js";
import type { Catalogue, VoiceChange } from "./words.js";

export interface Ran { code: number; out: Buffer; err: string }
export interface ExecOptions { keys?: RegExp; env?: Record<string, string>; minutes?: number }
/** Replaced in the tests. A program gets the plain variables plus the keys named here, and nothing else. */
export type Exec = (cmd: string, args: string[], o?: ExecOptions) => Promise<Ran>;

export const exec: Exec = (cmd, args, o = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { cwd: ROOT, shell: false, env: { ...cleanEnv(process.env, o.keys), ...o.env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const out: Buffer[] = []; let err = "";
  // first ask it to stop, so it can finish cleanly. After a minute, force it to stop.
  let force: NodeJS.Timeout | undefined;
  const timer = setTimeout(() => { p.kill("SIGTERM"); force = setTimeout(() => p.kill("SIGKILL"), 60_000); }, (o.minutes ?? 10) * 60_000);
  p.stdout.on("data", d => out.push(d));
  p.stderr.on("data", d => { err = (err + d).slice(-4_000_000); });
  p.on("error", () => { clearTimeout(timer); reject(new Error(`${cmd.split(/[\\/]/).pop()} couldn't start`)); });
  p.on("close", code => { clearTimeout(timer); clearTimeout(force); resolve({ code: code ?? 1, out: Buffer.concat(out), err }); });
});

export const python = () => process.env.PYTHON || "python";
/** The voice has its own locked Python environment (python/flat_voice_lock.txt), set up by flat.yml. */
const voicePython = () => process.env.FLAT_VOICE_PYTHON || python();
const NODE = process.execPath;

/** Run one contract command. Any failure stops the piece; its output stays private. */
async function command(run: Exec, p: Piece, name: string, cmd: string, args: string[], o: ExecOptions = {}) {
  log.info(`${p.state.piece}: ${name}`);
  const r = await run(cmd, args, o);
  writeWhole(p.path(`logs/${name}.txt`), Buffer.concat([r.out, Buffer.from(`\n${r.err}`)]));
  if (r.code !== 0) throw new Skip(`${name} failed (exit ${r.code})`);
}

const KIT = "src/flat/kit";
/** Only the paid voice run gets the Gemini key. The word check, the Whisper download and --hear get no keys. */
const VOICE_KEYS = /^GEMINI_TTS_API_KEY$/;

/** The paid voice stopped. `code` is its exit code, so a stop that must never be retried can be recorded. */
export class VoiceFailed extends Skip {
  constructor(readonly code: number) { super(`voice failed (exit ${code}${VOICE_STOPS[code] ? `: ${VOICE_STOPS[code]}` : ""})`); }
}

async function paidVoice(run: Exec, p: Piece) {
  log.info(`${p.state.piece}: voice`);
  const r = await run(voicePython(), ["python/flat_voice.py", "--script", p.path("script.json"), "--work", p.path("voice/take"), "--out", p.path("narration.wav"),
    "--timing", p.path("timing.json")], { keys: VOICE_KEYS, minutes: 150 });
  writeWhole(p.path("logs/voice.txt"), Buffer.concat([r.out, Buffer.from(`\n${r.err}`)]));
  if (r.code !== 0) throw new VoiceFailed(r.code);
}

/** What the finished voice run says it cost, from its own numbers (voice.json). undefined if it can't be read. */
export function voiceCost(p: Piece): number | undefined {
  try {
    const c = loadJson<{ cost_usd?: unknown }>(p.path("voice/take/voice.json")).cost_usd;
    return typeof c === "number" && Number.isFinite(c) && c >= 0 ? c : undefined;
  } catch { return undefined; }
}

/** text_report.json must be exactly {ok, changes: [{scene, place, word, problem, rewrite}]}. Anything else stops the piece. */
export function readTextReport(file: string, code: number, scenes: string[]): VoiceChange[] {
  if (code !== 0 && code !== 2) throw new Skip(`the voice's word check failed (exit ${code})`);
  let r: { ok?: unknown; changes?: VoiceChange[] };
  try { r = loadJson(file); } catch { throw new Skip("the voice's word check gave no report"); }
  const good = Array.isArray(r?.changes) && r.ok === (code === 0) && (r.changes.length === 0) === (code === 0)
    && r.changes.every(c => scenes.includes(c?.scene) && Number.isInteger(c.place) && [c.word, c.problem, c.rewrite].every(x => typeof x === "string"));
  if (!good) throw new Skip("the voice's word check gave a report that doesn't make sense");
  return r.changes!;
}

export const commands = {
  /**
   * The paid step. Only call it after the one-time claim and the piece's cost check. The voice refuses to replace its
   * output files, so old ones go first.
   */
  voice: (run: Exec, p: Piece) => {
    for (const f of ["narration.wav", "timing.json"]) rmSync(p.path(f), { force: true });
    return paidVoice(run, p);
  },   /** The voice's free word check. It gets no keys, so it can't start anything. [] means the voice can read every word. */
  words: async (run: Exec, p: Piece, script: string, scenes: string[]): Promise<VoiceChange[]> => {
    const work = p.path("voice/words");
    rmSync(work, { recursive: true, force: true });
    const r = await run(voicePython(), ["python/flat_voice.py", "--script", p.path(script), "--work", work, "--text-only"]);
    return readTextReport(join(work, "text_report.json"), r.code, scenes);
  },
  /** Returns the kit's error list for the shot planner, or "" if the shots are valid. */
  validate: async (run: Exec, p: Piece, shots: string): Promise<string> => {
    const r = await run(NODE, [`${KIT}/validate.mjs`, p.path("script.json"), p.path("timing.json"), p.path(shots)]);
    const said = `${r.out.toString("utf8")}\n${r.err}`.trim().slice(0, 6000);
    return r.code === 0 ? "" : said || "the shots aren't valid";
  },
  render: (run: Exec, p: Piece) => command(run, p, "render", NODE, [`${KIT}/render.mjs`, p.path("script.json"), p.path("timing.json"), p.path("shots.json"),
    "--out", p.path("silent.mp4"), "--hits", p.path("hits.json"), "--report", p.path("kit.json"), "--workers", "4"], { minutes: 200 }),
  /** The mixer also needs --script, for each scene's care value. */
  mix: (run: Exec, p: Piece, mood: string) => command(run, p, "mix", python(), ["python/flat_mix.py", "--narration", p.path("narration.wav"), "--timing", p.path("timing.json"),
    "--hits", p.path("hits.json"), "--script", p.path("script.json"), "--kind", p.state.kind, "--mood", mood, "--out", p.path("mix.wav"), "--report", p.path("mix.json")], { minutes: 40 }),
  finish: (run: Exec, p: Piece) => command(run, p, "finish", NODE, [`${KIT}/finish.mjs`, "--video", p.path("silent.mp4"), "--audio", p.path("mix.wav"),
    "--out", p.path(p.video), "--report", p.path("finish.json")], { minutes: 30 }),
  /** Not in the contract yet: a cover drawn only from the kit's own art. */
  cover: (run: Exec, p: Piece) => command(run, p, "cover", NODE, [`${KIT}/cover.mjs`, p.path("script.json"), p.path("timing.json"), p.path("shots.json"),
    "--spec", p.path("cover-spec.json"), "--out", p.path(p.cover), "--report", p.path("cover.json")], { minutes: 10 }),
  /** Not in the contract yet: the voice part's Whisper check, run on the finished sound. It needs no key. */
  hear: (run: Exec, p: Piece) => command(run, p, "hear", voicePython(), ["python/flat_voice.py", "--hear", p.path(p.video), "--script", p.path("script.json"),
    "--report", p.path("heard.json")], { minutes: 60 }),
};

/**
 * Every report must say ok, list no problems, and give the SHA-256 of the file it checked. A report with an old or
 * missing hash counts as a failed check.
 */
export interface Report { ok: boolean; problems: unknown[]; sha256: string; [k: string]: unknown }
export function reportProblems(p: Piece, name: string, file: string): string[] {
  try {
    const r = p.json<Report>(name);
    return [
      ...(r.ok === true && Array.isArray(r.problems) && r.problems.length === 0 ? [] : [`${name} isn't clean`]),
      ...(r.sha256 && r.sha256 === p.sha(file) ? [] : [`${name} is for another file`]),
    ];
  } catch { return [`${name} is missing or damaged`]; }
}

// ---------- what the kit and the voice support ----------

const CATALOGUE = join(ROOT, KIT, "catalogue.json"), NAMES = join(ROOT, "python", "flat_voice_names.json");
export interface Supported { catalogue: Catalogue; names: string[]; hash: string }

/** Throws if either list is missing or has an unexpected layout. Without them, nothing may be planned or made. */
export function supported(catalogueFile = CATALOGUE, namesFile = NAMES): Supported {
  if (!existsSync(catalogueFile)) throw new Error("the kit's catalogue is missing");
  if (!existsSync(namesFile)) throw new Error("the voice's list of names is missing");
  // the kit's parts are a map from each part's name to its rules. Its other lists can change, so nothing here names them.
  const raw = loadJson<{ parts?: Record<string, { formats: string[] }>; fixedLabels?: unknown }>(catalogueFile);
  const names = loadJson<{ names?: string[] }>(namesFile).names;
  const ok = (x: unknown): x is string[] => Array.isArray(x) && x.length > 0 && x.every(s => typeof s === "string" && s !== "");
  const parts = Object.entries(raw.parts ?? {}).map(([name, x]) => ({ name, formats: x?.formats }));
  if (Array.isArray(raw.parts) || !parts.length || !parts.every(x => ok(x.formats)) || (raw.fixedLabels !== undefined && !ok(raw.fixedLabels))) throw new Error("the kit's catalogue has an unexpected layout");
  if (!ok(names)) throw new Error("the voice's list of names has an unexpected layout");
  return { catalogue: { parts, raw }, names, hash: hashOf([fileSha(catalogueFile), fileSha(namesFile)]) };
}
