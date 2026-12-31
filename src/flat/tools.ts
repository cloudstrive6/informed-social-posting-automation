/**
 * Small adapters for the contract's commands and for ffmpeg. There's never a shell: every argument is passed on its own.
 * A command's output can hold private text, so it's saved in the piece's private folder and never printed.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/config.js";
import { log } from "../lib/log.js";
import { cleanEnv } from "./agent.js";
import { cinematicRehearsal, VOICE_COST, VOICE_STOPS } from "./settings.js";
import { fileSha, hashOf, loadJson, Pause, Skip, writeWhole, type Piece, type StuckWord } from "./state.js";
import { plainWords, type Catalogue, type VoiceChange } from "./words.js";

export interface Ran { code: number; out: Buffer; err: string; /** it ran past its time limit and was stopped */ timedOut?: boolean }
export interface ExecOptions { keys?: RegExp; env?: Record<string, string>; minutes?: number }
/** Replaced in the tests. A program gets the plain variables plus the keys named here, and nothing else. */
export type Exec = (cmd: string, args: string[], o?: ExecOptions) => Promise<Ran>;

export const exec: Exec = (cmd, args, o = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { cwd: ROOT, shell: false, env: { ...cleanEnv(process.env, o.keys), ...o.env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const out: Buffer[] = []; let err = "";
  // first ask it to stop, so it can finish cleanly. After a minute, force it to stop.
  let force: NodeJS.Timeout | undefined, late = false;
  const timer = setTimeout(() => { late = true; p.kill("SIGTERM"); force = setTimeout(() => p.kill("SIGKILL"), 60_000); }, (o.minutes ?? 10) * 60_000);
  p.stdout.on("data", d => out.push(d));
  p.stderr.on("data", d => { err = (err + d).slice(-4_000_000); });
  p.on("error", () => { clearTimeout(timer); reject(new Error(`${cmd.split(/[\\/]/).pop()} couldn't start`)); });
  p.on("close", code => { clearTimeout(timer); clearTimeout(force); resolve({ code: code ?? 1, out: Buffer.concat(out), err, ...(late ? { timedOut: true } : {}) }); });
});

export const python = () => process.env.PYTHON || "python";
/**
 * The voice has its own locked Python environment (python/flat_voice_lock.txt), set up by flat.yml. The paid voice never
 * runs without it. The free word check and --hear may fall back to the plain Python.
 */
export const voiceReady = () => !!process.env.FLAT_VOICE_PYTHON;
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
/** a cover report's problems: plain strings only, at most 10 */
function coverSaid(file: string): string[] {
  try { const r = loadJson<{ problems?: unknown }>(file); return Array.isArray(r.problems) ? r.problems.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 300)).slice(0, 10) : []; } catch { return []; }
}
/**
 * The recent videos' shots, for the kit's check that no background becomes fixed across videos. The kit requires it
 * (validate.mjs and render.mjs --recent). The pull step saves it from the private store, as an empty list before the
 * first video. Without it nothing is checked or rendered.
 */
export function recentFile(p: Piece): string {
  if (!p.has("recent-in.json")) throw new Error("recent-in.json is missing, so the kit can't check backgrounds across videos");
  return p.path("recent-in.json");
}
/**
 * Only the paid voice run gets the Gemini key. The word check, the Whisper download and --hear get no keys. The voice's own
 * Telegram alert can never fire by design: it never gets the Telegram keys. Its stops reach the owner through this
 * pipeline's alerts instead.
 */
const VOICE_KEYS = /^GEMINI_TTS_API_KEY$/;

/** The paid voice stopped. `code` is its exit code, so a stop that must never be retried can be recorded. */
export class VoiceFailed extends Skip {
  constructor(readonly code: number, why = "") { super(`voice failed (exit ${code}${VOICE_STOPS[code] ? `: ${VOICE_STOPS[code]}` : ""})${why ? `: ${why}` : ""}`); }
}

/** The voice stopped early, on script words it got wrong in several takes (exit 7), and said which and what it had spent. */
export class VoiceStuck extends VoiceFailed {
  constructor(readonly words: StuckWord[], readonly cost: number) { super(7, "the same word was misheard in several takes"); }
}
/** stuck.json must be exactly {words: [{scene, word, heard, takes}], cost_usd}. Anything else is an ordinary failed voice. */
export function readStuck(file: string, cap: number, script: { scenes: { id: string; text: string }[] }): VoiceStuck | undefined {
  try {
    const r = loadJson<{ words?: StuckWord[]; cost_usd?: unknown }>(file), cost = r.cost_usd;
    const good = Array.isArray(r.words) && r.words.length > 0 && r.words.length <= 3 && typeof cost === "number" && cost > 0 && cost < cap
      && r.words.every(w => /^s\d{1,3}$/.test(w.scene) && /^[a-z0-9]{1,40}$/.test(w.word) && Array.isArray(w.heard) && w.heard.every(h => typeof h === "string") && Number.isInteger(w.takes) && w.takes > 1
        && plainWords(script.scenes.find(s => s.id === w.scene)?.text ?? "").includes(w.word));
    return good ? new VoiceStuck(r.words!, cost as number) : undefined;
  } catch { return undefined; }
}

/**
 * Why the voice stopped with exit 6 (the finished narration or video failed), for the public log. Its reasons are rule
 * names and numbers (python/flat_voice.py finish, flat_voice_text.compare "codes never hold words", flat_voice_timing), but
 * only reasons of exactly those known shapes are shown; anything else is counted, never printed, since it could hold a
 * script word (2026-12-16: S31 stopped with only "voice failed (exit 6)" in the log).
 */
const SHOWN_FINISH = [/^sharpness \d+(\.\d+)?$/, /^loudness -?\d+(\.\d+)? LUFS, true peak -?\d+(\.\d+)? dB$/, /^words \d\.\d{3}$/, /^medicine name \d+\/\d+$/, /^medical term$/,
  /^(negative|turning word|number or unit) \d+\/\d+$/, /^(no words heard|a script word with no letters|no words matched|a whole chunk couldn't be found|a long pause that isn't between two words|words don't fit between two real pauses|a pause moved a word too far|a chunk with no sound|too many words couldn't be found in the sound|a word is too short or too long)$/,
  /^(length isn't a whole number of frames, or the WAV's length is different|the words don't rebuild the script|scene times don't match their words|word times out of order, overlapping or outside the sound|a scene doesn't start and end with its sound)$/];
export function voiceStopShown(out: string): string {
  const line = out.split(/\r?\n/).reverse().find(l => l.startsWith("voice: STOP: "));
  if (!line) return "";
  const why = line.slice("voice: STOP: ".length).trim();
  if (/^takes were still wrong after the finished sound was put together \d+ times$/.test(why) || why === "the saved WAV's length or format is wrong") return why;
  const m = /^the finished narration failed: (.*)$/.exec(why);
  if (!m) return "a reason the public log doesn't show (see the piece's private voice log)";
  const parts = m[1].split("; "), shown = parts.filter(x => SHOWN_FINISH.some(r => r.test(x))), hidden = parts.length - shown.length;
  return `the finished narration failed: ${[...shown, ...(hidden ? [`${hidden} more not shown`] : [])].join("; ")}`;
}

/** `swap`: it may stop early on a stuck word. `spent`: what this piece's first job cost, which comes off this one's cap. */
export interface VoiceJob { swap?: boolean; spent?: number }
async function paidVoice(run: Exec, p: Piece, o: VoiceJob) {
  if (!voiceReady()) throw new Skip("the voice's locked Python environment isn't set up (FLAT_VOICE_PYTHON)");
  log.info(`${p.state.piece}: voice`);
  const r = await run(voicePython(), ["python/flat_voice.py", "--script", p.path("script.json"), "--work", p.path("voice/take"), "--out", p.path("narration.wav"),
    "--timing", p.path("timing.json"), ...(o.swap ? ["--swap"] : []), ...(o.spent ? ["--spent", o.spent.toFixed(6)] : [])], { keys: VOICE_KEYS, minutes: 150 });
  writeWhole(p.path("logs/voice.txt"), Buffer.concat([r.out, Buffer.from(`\n${r.err}`)]));
  // the voice notes each take's word differences (expected and heard words, scene ids, no audio). They stay in the piece's
  // private record, so a stop names the exact words.
  const diffs = join(p.path("voice/take"), "word_diffs.json");
  if (existsSync(diffs)) writeWhole(p.path("logs/voice-words.json"), readFileSync(diffs));
  if (r.code === 6) {
    const why = voiceStopShown(r.out.toString("utf8"));
    if (why) console.error(`[${p.state.piece}] voice: STOP (exit 6): ${why}`);
    throw new VoiceFailed(r.code, why);
  }
  if (r.code === 7) throw (o.swap && readStuck(join(p.path("voice/take"), "stuck.json"), VOICE_COST[p.state.kind].job, p.json("script.json"))) || new VoiceFailed(r.code);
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

/** The voice's word for a name it hasn't been approved to say (python/flat_voice_text.py REWRITE). */
export const NOT_APPROVED = "medicine name not approved";

/**
 * Names in a topic's title that the voice hasn't been approved to say, from its free word check (no keys).
 * A new name needs the owner's ear, so such a topic is refused before any script is written. In the batch test
 * (2026-12-10), a glucagon topic used a whole script's work before the voice refused the word.
 */
export async function unapprovedNames(run: Exec, texts: string[]): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), "flat-topic-words-"));
  try {
    const ids = texts.map((_, i) => `s${i + 1}`), script = join(dir, "script.json"), work = join(dir, "work");
    writeWhole(script, JSON.stringify({ id: "S1-topic", kind: "short", scenes: texts.map((t, i) => ({ id: ids[i], text: /[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`, limits: [], care: "none" })) }));
    const r = await run(voicePython(), ["python/flat_voice.py", "--script", script, "--work", work, "--text-only"]);
    const found = readTextReport(join(work, "text_report.json"), r.code, ids).filter(c => c.problem === NOT_APPROVED);
    return [...new Set(found.map(c => c.word.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, "").replace(/['’]s$/, "")))];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const commands = {
  /**
   * The paid step. Only call it after the one-time claim and the piece's cost check. The voice refuses to replace its
   * output files, so old ones go first.
   */
  voice: (run: Exec, p: Piece, o: VoiceJob = {}) => {
    for (const f of ["narration.wav", "timing.json"]) rmSync(p.path(f), { force: true });
    return paidVoice(run, p, o);
  },   /** The voice's free word check. It gets no keys, so it can't start anything. [] means the voice can read every word. */
  words: async (run: Exec, p: Piece, script: string, scenes: string[]): Promise<VoiceChange[]> => {
    const work = p.path("voice/words");
    rmSync(work, { recursive: true, force: true });
    const r = await run(voicePython(), ["python/flat_voice.py", "--script", p.path(script), "--work", work, "--text-only"]);
    return readTextReport(join(work, "text_report.json"), r.code, scenes);
  },
  /**
   * The mixer's cheap pre-render check of one peak time (flat-music, 2026-12-08), with the same inputs as the mix. Its exit
   * code says what to do (PEAK_EXITS). The problems come from its report, which holds numbers and rule names, never words.
   * It needs no keys.
   */
  peakCheck: async (run: Exec, p: Piece, t: number, mood: string): Promise<{ code: number; problems: string[] }> => {
    p.write("peak-hits.json", [{ t, kind: "peak", weight: 1 }]);
    rmSync(p.path("peak-report.json"), { force: true });
    const r = await run(python(), peakCheckArgs(p, mood), { minutes: 10 });
    writeWhole(p.path("logs/peak-check.txt"), Buffer.concat([r.out, Buffer.from(`\n${r.err}`)]));
    let problems: string[] = [];
    try { const rep = loadJson<{ problems?: unknown }>(p.path("peak-report.json")); problems = Array.isArray(rep.problems) ? rep.problems.filter((x): x is string => typeof x === "string").slice(0, 3) : []; } catch { /* no report */ }
    return { code: r.code, problems };
  },
  /**
   * Returns the kit's error list for the shot planner, or "" if the shots are valid. With `sure` (the builder's plans, which
   * no AI can fix), a validator that never finished is never read as a refusal: it is run once more, then throws KitDown.
   */
  /** After the voice, a look-only finding never refuses a plan (--look warn): the render records it as a warning. */
  validate: (run: Exec, p: Piece, shots: string, sure = false): Promise<string> => kitCheck(run, p, ["script.json", "timing.json", shots], sure, "warn"),
  /**
   * The same validator on a script and timing that aren't the piece's own yet: the check before the voice, with estimated
   * word times. A validator that never finished is run once more, then throws KitDown: it is never the writer's fault.
   */
  /** Before the voice: `look` "block" gives the writer its one try at a look-only finding, "warn" lets it pass. */
  validateFiles: (run: Exec, p: Piece, script: string, timing: string, shots: string, look: Look = "warn"): Promise<string> => kitCheck(run, p, [script, timing, shots], true, look),
  render: (run: Exec, p: Piece) => command(run, p, "render", NODE, [`${KIT}/render.mjs`, p.path("script.json"), p.path("timing.json"), p.path("shots.json"),
    ...(cinematicRehearsal(p.state) ? ["--cinematic", "v3"] : []), "--out", p.path("silent.mp4"), "--hits", p.path("hits.json"), "--report", p.path("kit.json"), "--workers", "4", "--recent", recentFile(p), "--look", "warn"], { minutes: 200 }),
  /** The mixer also needs --script, for each scene's care value. */
  mix: (run: Exec, p: Piece, mood: string) => command(run, p, "mix", python(), mixArgs(p, mood), { minutes: 40 }),
  finish: (run: Exec, p: Piece) => command(run, p, "finish", NODE, [`${KIT}/finish.mjs`, "--video", p.path("silent.mp4"), "--audio", p.path("mix.wav"),
    "--out", p.path(p.video), "--report", p.path("finish.json")], { minutes: 30 }),
  /** Not in the contract yet: a cover drawn only from the kit's own art. */
  cover: async (run: Exec, p: Piece): Promise<{ given: string[]; words: number; shot: string; used: string } | undefined> => {
    try {
      await command(run, p, "cover", NODE, [`${KIT}/cover.mjs`, p.path("script.json"), p.path("timing.json"), p.path("shots.json"),
        "--spec", p.path("cover-spec.json"), "--out", p.path(p.cover), "--report", p.path("cover.json"), "--fallback", p.path("cover-fallback.json")], { minutes: 10 });
      // the spec it was given was refused and a fixed-code cover was drawn: its problems (rule texts) and what it used
      // never a raw error here: its text holds the piece's private path. A missing report is refused by the step itself
      let f: { given_problems?: unknown; used?: { words?: unknown; shot?: unknown } } | undefined;
      try { f = loadJson<{ fallback?: typeof f }>(p.path("cover.json")).fallback; } catch { return undefined; }
      if (!f) return undefined;
      const given = Array.isArray(f.given_problems) ? f.given_problems.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 300)).slice(0, 10) : [];
      const used = typeof f.used?.words === "string" ? f.used.words : "";
      return { given, words: used ? used.split(/\s+/).length : 0, shot: typeof f.used?.shot === "string" ? f.used.shot.replace(/[^\w-]/g, "").slice(0, 8) : "?", used };
    } catch (e) {
      // the cover's problems are its own rule texts and numbers, never the script's words, so they are shown in full in the
      // public log (2026-12-16: two covers failed with only "cover failed (exit 1)" to go on)
      const said = coverSaid(p.path("cover.json"));
      for (const x of said) console.error(`[${p.state.piece}] cover: PROBLEM ${x}`);
      if (e instanceof Skip && said.length) throw new Skip(`${e.message}: ${said.join("; ")}`);
      throw e;
    }
  },
  /**
   * The same cover drawn and checked from a candidate spec before the post text is accepted, into files of its own: the
   * post writer gets the cover's problems back to fix, instead of the piece stopping at the cover step after the render
   * (2026-12-16: S1 and S3 were both skipped there). Returns [] when the cover passes. A run that left no problems to read
   * returns [] too: the cover step itself still checks it.
   */
  coverTry: async (run: Exec, p: Piece, spec: object): Promise<string[]> => {
    p.write("cover-spec-try.json", spec);
    rmSync(p.path("cover-try.json"), { force: true });
    const r = await run(NODE, [`${KIT}/cover.mjs`, p.path("script.json"), p.path("timing.json"), p.path("shots.json"),
      "--spec", p.path("cover-spec-try.json"), "--out", p.path("cover-try.jpg"), "--report", p.path("cover-try.json")], { minutes: 10 });
    writeWhole(p.path("logs/cover-try.txt"), Buffer.concat([r.out, Buffer.from(`\n${r.err}`)]));
    rmSync(p.path("cover-try.jpg"), { force: true });
    return r.code === 0 ? [] : coverSaid(p.path("cover-try.json"));
  },
  /**
   * Not in the contract yet: the voice part's Whisper check, run on the finished sound. It needs no key. The narration goes
   * with it as proof: it is listened to alone only when the mix is heard differently (flat_voice.py voice_proof()).
   */
  hear: async (run: Exec, p: Piece) => {
    log.info(`${p.state.piece}: hear`);
    const r = await run(voicePython(), ["python/flat_voice.py", "--hear", p.path(p.video), "--script", p.path("script.json"), "--report", p.path("heard.json"),
      ...(p.has("narration.wav") ? ["--proof", p.path("narration.wav")] : [])], { minutes: 60 });
    writeWhole(p.path("logs/hear.txt"), Buffer.concat([r.out, Buffer.from(`\n${r.err}`)]));
    if (r.code === 6) { const why = hearStopShown(p); if (why) console.error(`[${p.state.piece}] hear: STOP (exit 6): ${why}`); }
    if (r.code !== 0) throw new Skip(`hear failed (exit ${r.code})`);
  },
};

/**
 * Why the listening check stopped a finished video (exit 6), for the public log (2026-12-24: finished Shorts stopped with
 * only "hear failed (exit 6)"). Each problem is "whole video: <code>" or "chunk <n>: <code>", and only codes of the known
 * shapes are shown (SHOWN_FINISH, the count of differing places, a chunk that wasn't found). Anything else is counted,
 * never printed, since it could hold a script word.
 */
const SHOWN_HEAR = [...SHOWN_FINISH, /^words differ in \d+ places$/, /^not found$/];
export function hearStopShown(p: Piece): string {
  let all: unknown;
  try { all = p.json<Report>("heard.json").problems; } catch { return ""; }
  if (!Array.isArray(all) || !all.length) return "";
  const shown = all.filter((x): x is string => { const m = typeof x === "string" ? /^(?:whole video|chunk \d{1,3}): (.*)$/.exec(x) : null; return !!m && SHOWN_HEAR.some(r => r.test(m[1])); }).slice(0, 20);
  const hidden = all.length - shown.length;
  return [...shown, ...(hidden ? [`${hidden} more not shown`] : [])].join("; ");
}

/**
 * The listening check's warnings, which never stop the video (owner, 2026-12-25): one ordinary word heard differently in
 * one chunk, up to 4 word endings or sound-alikes when the voice alone is heard exactly, or short parts heard differently
 * when the whole video is heard exactly. Only a warning of exactly
 * these shapes is passed on, and at most one, since the log is public.
 */
const HEAR_WARNING = /^chunk \d{1,3}: one ordinary word was heard differently$|^the voice alone is heard exactly; in the mix [1-4] word endings or sound-alikes were heard differently$|^every word is heard exactly in the whole video; \d{1,3} short parts were heard differently on their own$/;
export function hearWarnings(p: Piece): string[] {
  try {
    const w = p.json<Report>("heard.json").warnings;
    return Array.isArray(w) ? w.filter((x): x is string => typeof x === "string" && HEAR_WARNING.test(x)).slice(0, 1) : [];
  } catch { return []; }
}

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

// ---------- the mixer's command line (python/flat_mix.py on flat-music, 2026-12-08) ----------

/**
 * A copy of the mixer's own flags (main() in python/flat_mix.py). The self-test compares it with the real mixer's argparse
 * whenever that file is there, so a change on either side fails a test instead of a video.
 */
export const MIXER = {
  flags: ["peak-check", "narration", "timing", "hits", "out", "report", "script", "kind", "mood", "date", "peak-time"],
  required: ["narration", "timing"],
  moods: ["curious", "wonder", "reassuring", "careful"],
} as const;
/**
 * The peak check's exit codes (the top of python/flat_mix.py): 0 the peak works; 3 its place breaks a rule and 4 the music
 * can't lift on that word, so try another word; 2 an input is wrong and 5 a level fails away from the peak, so moving it
 * won't help. Any other code stops too.
 */
/** The mixer's one peak finding that only warns (python/flat_mix.py WEAK_PEAK; the owner, 2026-12-25). */
export const WEAK_PEAK = "peak too weak on a phone";
/** The peak check refused this place only because the music can't lift enough there: nothing else is wrong near it or away from it. */
export const weakPeakOnly = (r: { code: number; problems: string[] }) => r.code === 4 && r.problems.length === 1 && r.problems[0] === WEAK_PEAK;
export const PEAK_EXITS = { ok: 0, move: [3, 4] as number[], why: { 2: "an input is missing or breaks the contract", 3: "its place breaks a music rule", 4: "the music can't lift there", 5: "a music level fails away from the peak" } as Record<number, string> };
const mixInputs = (p: Piece, mood: string) => ["--narration", p.path("narration.wav"), "--timing", p.path("timing.json"), "--script", p.path("script.json"), "--kind", p.state.kind, "--mood", mood];
export const mixArgs = (p: Piece, mood: string) => ["python/flat_mix.py", ...mixInputs(p, mood), "--hits", p.path("hits.json"), "--out", p.path("mix.wav"), "--report", p.path("mix.json")];
export const peakCheckArgs = (p: Piece, mood: string) => ["python/flat_mix.py", "--peak-check", ...mixInputs(p, mood), "--hits", p.path("peak-hits.json"), "--report", p.path("peak-report.json")];

/**
 * The kit's validator never finished its check: it crashed or its browser did (it prints "FAILED"), it was called wrongly
 * (exit 2), it ran out of time, or it stopped without a problem list. That says nothing for or against the shots or the
 * script, so it is never a refusal. The step pauses, and a later run checks the same work again: no writer try is spent, and
 * the script, its tries and the voice stay as they are.
 */
export class KitDown extends Pause { constructor() { super("tool"); } }

/**
 * How one run of the validator ended: "" when it passed, its problem list when it refused the shots, and undefined when it
 * never finished. A refusal is exit 1 with at least one "PROBLEM" line and no "FAILED" line, as validate.mjs prints them.
 */
export function kitAnswer(r: Ran): string | undefined {
  const said = `${r.out.toString("utf8")}\n${r.err}`.trim(), lines = said.split("\n").map(x => x.trim());
  if (r.timedOut) return undefined;
  if (r.code === 0) return "";
  if (r.code !== 1 || lines.some(x => /^FAILED\b/.test(x)) || !lines.some(x => /^PROBLEM /.test(x))) return undefined;
  return said.slice(0, 6000);
}

export type Look = "warn" | "block";
/** The look-only findings a render reported (kit.json warnings): check name and measured numbers, at most 30. */
export function lookWarnings(file: string): string[] {
  try { const w = loadJson<{ warnings?: unknown }>(file).warnings; return Array.isArray(w) ? w.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 300)).slice(0, 30) : []; } catch { return []; }
}
async function kitCheck(run: Exec, p: Piece, files: [string, string, string], sure: boolean, look: Look = "block"): Promise<string> {
  const args = [`${KIT}/validate.mjs`, ...files.map(f => p.path(f)), "--recent", recentFile(p), "--look", look];
  for (let n = 0; ; n++) {
    const ran = await run(NODE, args), r = { ...ran, out: Buffer.from(ran.out.toString("utf8").split("\n").filter(x => !x.startsWith("WARN ")).join("\n")) }, said = `${r.out.toString("utf8")}\n${r.err}`.trim();   // a look warning is never a refusal
    if (!sure) return r.code === 0 ? "" : said.slice(0, 6000) || "the shots aren't valid";
    const answer = kitAnswer(r);
    if (answer !== undefined) return answer;
    // what it printed can hold private text, so it stays in the piece's private folder
    writeWhole(p.path("logs/validate-down.txt"), Buffer.from(`exit ${r.code}${r.timedOut ? ", stopped at its time limit" : ""}\n${said.slice(0, 6000)}\n`));
    if (n === 1) throw new KitDown();
  }
}

/** Until the mixer on main has --peak-check, the peak isn't checked against the music, and the piece records that. */
export const peakCheckReady = (file = join(ROOT, "python", "flat_mix.py")) => existsSync(file) && readFileSync(file, "utf8").includes("--peak-check");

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
  const declared = catalogueFeatures(raw);
  if (declared.problems.length) throw new Error(`the kit's catalogue declares features it doesn't have: ${declared.problems.join("; ")}`);
  return { catalogue: { parts, raw }, names, hash: hashOf([fileSha(catalogueFile), fileSha(namesFile)]) };
}

/**
 * The features the planner's checks need, agreed with the kit (2026-12-07). The catalogue turns each on with a top-level
 * `"features": ["camera", "foreshadow", "world"]`. Until a feature is declared its checks are skipped, and the skip is
 * recorded. Once it's declared, a missing or damaged list is an error.
 * - camera: a top-level `cameras` list of names, and a `camera` prop on every part, whose `values` (if any) come from it
 * - foreshadow: a true or false `foreshadow` on every part
 * - world: a top-level `worlds` list (names, or named entries), and a `world` prop on every part, whose `values` come from it
 */
export const FEATURES = ["camera", "foreshadow", "world"] as const;
export type Feature = (typeof FEATURES)[number];
export interface Features {
  on: Set<Feature>; problems: string[];
  /** each part's allowed camera moves and worlds */
  cameras: Record<string, string[]>; worlds: Record<string, string[]>; foreshadow: Record<string, boolean>;
}
export function catalogueFeatures(raw: unknown): Features {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>, problems: string[] = [];
  const out: Features = { on: new Set(), problems, cameras: {}, worlds: {}, foreshadow: {} };
  const parts: [string, any][] = c.parts && typeof c.parts === "object" && !Array.isArray(c.parts) ? Object.entries(c.parts) : [];
  const names = (v: unknown): string[] | undefined => (Array.isArray(v) && v.length && v.every(x => typeof x === "string" && x) && new Set(v).size === v.length ? v as string[] : undefined);
  if (c.features === undefined) return out;
  // an empty list declares nothing yet, like no list
  if (Array.isArray(c.features) && c.features.length === 0) return out;
  if (!names(c.features)) { problems.push("its features list is damaged"); return out; }
  for (const f of c.features as string[]) {
    if ((FEATURES as readonly string[]).includes(f)) out.on.add(f as Feature);
    else problems.push(`its features list has a name the producer doesn't know: "${f}"`);
  }
  /** a per-part prop that takes its values from a top-level list */
  const fromList = (feature: Feature, list: string[] | undefined, prop: string, into: Record<string, string[]>) => {
    if (!list) { problems.push(`${feature}: the top-level list is missing or damaged`); return; }
    for (const [name, part] of parts) {
      const spec = part?.props?.[prop];
      const values = spec && typeof spec === "object" && !Array.isArray(spec) ? (spec.values === undefined ? list : names(spec.values)) : undefined;
      if (!values || values.some(v => !list.includes(v))) problems.push(`${feature}: part ${name} has no valid "${prop}" prop`);
      else into[name] = values;
    }
  };
  if (out.on.has("camera")) fromList("camera", names(c.cameras), "camera", out.cameras);
  if (out.on.has("world")) {
    const list = Array.isArray(c.worlds) ? names(c.worlds) : c.worlds && typeof c.worlds === "object" && Object.keys(c.worlds).length ? Object.keys(c.worlds) : undefined;
    fromList("world", list, "world", out.worlds);
  }
  if (out.on.has("foreshadow")) for (const [name, part] of parts) {
    if (typeof part?.foreshadow === "boolean") out.foreshadow[name] = part.foreshadow;
    else problems.push(`foreshadow: part ${name} has no true or false "foreshadow"`);
  }
  return out;
}
