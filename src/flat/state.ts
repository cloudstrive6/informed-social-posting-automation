/**
 * One piece's folder and its one state file, state.json.
 *
 * Each step records the hash of what it read and of every file it made. A step counts as done only while both still
 * match, so a re-run continues at the right step, and a changed word, setting or file cancels everything based on it.
 * Files are written whole and then renamed, so a stopped run never leaves half a file that looks finished.
 */
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { slugify } from "../lib/fsx.js";
import { assertContentDate, assertPieceId } from "../plan/pieceIds.js";
import { dropKept, hasKept, onFixFailed, restoreKept } from "./kept.js";
import type { FixTarget, Issue, Topic } from "./schema.js";
import type { Mode, VideoKind } from "./settings.js";

export const sha256 = (v: string | Uint8Array) => createHash("sha256").update(v).digest("hex");
/** JSON with sorted keys, so the same content always gives the same text. */
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x) ?? "null";
export const hashOf = (v: unknown) => sha256(stable(v));

/** SHA-256 of a file, or "" if it's missing. Read in blocks, because long videos are large. */
export function fileSha(file: string): string {
  if (!existsSync(file)) return "";
  const h = createHash("sha256"), buf = Buffer.alloc(1 << 20), fd = openSync(file, "r");
  try { for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n)); } finally { closeSync(fd); }
  return h.digest("hex");
}

export function writeWhole(file: string, data: string | Uint8Array) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(4).toString("hex")}.part`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}
export const saveJson = (file: string, v: unknown) => writeWhole(file, JSON.stringify(v, null, 2) + "\n");
/** A missing or damaged file throws. Nothing here has a quiet default. */
export const loadJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

/**
 * One hash of the flat-space code and prompts in this checkout: every file under src/flat (the kit with it), the flat
 * agents' prompts (agents/flat-*) and the voice and mixer code and lists (python/flat_*), each by its path and its bytes.
 * It is written on a piece when the piece is skipped, so the slot give-up rule (slotGiveUp in plan.ts) can tell a failure
 * of the code that runs now from one a later fix may have answered. The self-tests (the kit's own in src/flat/kit/tests
 * too) and the docs aren't in it: changing them changes nothing a piece does. The privately fetched scoring kit is in it too, by the hash the run pins it to
 * (`kit`, the FLAT_KIT_SHA256 variable, which the plan job and the make job both get): a new kit can answer a failure as a
 * code fix can (2026-12-16 review). Without the variable (local runs) the hash is the files' alone. Worked out once for a
 * process and kit.
 */
let codeNow: { kit: string; hash: string } | undefined;
export function flatCodeHash(root = fileURLToPath(new URL("../../", import.meta.url)), kit = process.env.FLAT_KIT_SHA256 ?? ""): string {
  const own = root === fileURLToPath(new URL("../../", import.meta.url));
  if (own && codeNow?.kit === kit) return codeNow.hash;
  const walk = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  const named = (dir: string, start: string) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).filter(f => f.startsWith(start)).map(f => `${dir}/${f}`) : []);
  const files = [...walk("src/flat").filter(f => !f.startsWith("src/flat/kit/tests/")), ...named("agents", "flat-"), ...named("python", "flat_")].sort();
  const hash = sha256(files.map(f => `${f} ${fileSha(join(root, f))}`).join("\n") + (kit.trim() ? `\nprivate kit ${kit.trim().toLowerCase()}` : ""));
  if (own) codeNow = { kit, hash };
  return hash;
}

/** This piece can't go on. The reason goes to the owner and the private state file, never to the public log. */
export class Skip extends Error {}
/**
 * Stop cleanly and continue in a later run: "claude" (usage limit), "time" (not enough time left in the job), "budget" (the
 * AI usage controls' spend holds: the day's limit or a cooldown), or "tool" (a checking tool never finished, so it found
 * nothing for or against the work). "usage" keeps the work too, but it is a fault of the AI usage controls themselves
 * (settings or accounting): the run fails, and a later run meets it again until it is fixed.
 */
export class Pause extends Error { constructor(readonly why: "claude" | "time" | "budget" | "tool" | "usage") { super(why); } }

/** The private relay itself failed (it didn't start, was unreachable or refused). Only this lets a "held" cooldown be recorded. */
export class RelayDown extends Pause { constructor() { super("claude"); } }

/** One script word misheard in several takes, as python/flat_voice.py names it in stuck.json. */
export interface StuckWord { scene: string; word: string; heard: string[]; takes: number }
/**
 * making: can continue. paused: stopped cleanly and continues next run. skipped: never posts. made: a finished test.
 * ready: passed everything and waits for finalize. queued: finalized once, and now the posting check owns it.
 */
export type Status = "making" | "paused" | "skipped" | "made" | "ready" | "queued";
export interface State {
  // Set by countedAgent only after an accepted private quota handoff for this piece.
  quotaNarration?: { pieceId: string; stage: string; role: string };
  v: 1; date: string; piece: string; id: string; kind: VideoKind; mode: Mode; topic: Topic;
  status: Status; step?: string; reason?: string;
  /** A finished video made outside this builder (src/hero/): the format it posts as, and the moment TikTok shows as its cover. Missing: flat space. */
  /** `films`: times it was handed to the film's maker. `asked`: its checks without a result were asked once more. */
  hero?: { tiktokCoverMs: number; films?: number; asked?: true };
  /**
   * The script words the voice kept getting wrong, once per piece: the writer gives each another word, the script is fact
   * checked again, and the voice starts once more with what is left of its cap (`cost_usd` is what the first job cost).
   */
  voiceSwap?: { words: StuckWord[]; cost_usd: number };
  steps: Record<string, { in: string; out: Record<string, string>; at: string }>;
  /** how many times each step started, and all steps together, across every run */
  starts: Record<string, number>; total: number;
  /** runs that have opened this piece */
  runs: number;
  /** the one fix round: 0 = not used yet. Saved before the fix starts, and never reset. */
  fixRound: 0 | 1;
  /**
   * The post-only rounds this piece has used, as the code (flatCodeHash) each ran on: once per piece per code, counted apart
   * from the fix round, saved before the round starts and never given back (checks.ts startPostRound).
   */
  postRounds?: string[];
  /** which post-only round the post text in the working folder is from. It belongs to the set, so kept.ts puts it back with it. */
  postOf?: number;
  /**
   * The times saved checks from before `also_in_video` were asked again, once per piece per code (checks.ts reaskOld):
   * the post text they were for (its sha), and what each check said then. All of it stands for that text.
   */
  reasks?: { code: string; post: string; old: Record<string, { problems: string[]; issues: Issue[] }> }[];
  fix: Partial<Record<FixTarget, Issue[]>>;
  /** checks that gave no result. They run once more as part of the fix round. */
  rerun: string[];
  /** findings of the final checks the one fix round can't change (no voice may be bought, or the voice rules forbid it): judged as they stand (checks.ts gate) */
  unfixed?: (Issue & { why: string })[];
  /** the step the one fix round stopped at, and why; the last finished set was put back (kept.ts onFixFailed) */
  fixFailed?: string;
  fixStop?: string;
  calls: number; tokens: { in: number; out: number };
  updated: string;
  /** checks that couldn't run yet, such as ones the kit or the mixer doesn't support. They reach the owner's alerts. */
  notes?: string[];
  /**
   * What a check found that never stops the piece (the owner, 2026-12-16: "do not block production/publishing"): each
   * names its check and what it measured. They reach the run summary, the owner's alerts and the next video's lessons.
   */
  warnings?: string[];
  /** the skipped attempt at this slot whose approved script (and paid voice) this piece started from. A script is reused once. */
  reusedFrom?: { date: string; piece: string; /** "topic": only the approved topic and its check */ keeps?: "work" | "topic" };
  /**
   * The flat-space code and prompts this piece was skipped on (flatCodeHash), written with the skip. A piece skipped before
   * 2026-12-16 has none, and counts for its slot's give-up rule as it always did.
   */
  code?: string;
  /** the code (flatCodeHash) a piece skipped at a retryable step (plan.ts RETRY_GATES) was continued on, once per code */
  retriedOn?: string;
}

const ID = /^[SL][1-9][0-9]?(-[a-z0-9]+)+$/;

export class Piece {
  private constructor(readonly dir: string, readonly state: State) {}

  /** The contract's folder, <date>/<full id>/. The other parts also check this name. */
  static folder(root: string, date: string, id: string) {
    assertContentDate(date);
    if (!ID.test(id) || id.length > 48) throw new Error("unsafe full id");
    return join(root, date, id);
  }

  /** Every folder that belongs to this piece. There should never be more than one. */
  static folders(root: string, date: string, piece: string): string[] {
    assertContentDate(date); assertPieceId(piece);
    const day = join(root, date);
    return existsSync(day) ? readdirSync(day).filter(f => ID.test(f) && f.startsWith(`${piece}-`)).map(f => join(day, f)) : [];
  }

  static create(root: string, o: { date: string; piece: string; kind: VideoKind; mode: Mode; topic: Topic }): Piece {
    if (Piece.folders(root, o.date, o.piece).length) throw new Error("this piece already exists");
    if (o.piece[0] !== { short: "S", long: "L" }[o.kind]) throw new Error("the piece's id and kind don't match");
    const id = `${o.piece}-${slugify(o.topic.topic, 40) || "video"}`;
    const p = new Piece(Piece.folder(root, o.date, id), {
      v: 1, date: o.date, piece: o.piece, id, kind: o.kind, mode: o.mode, topic: o.topic,
      status: "making", steps: {}, starts: {}, total: 0, runs: 0, fixRound: 0, fix: {}, rerun: [], calls: 0, tokens: { in: 0, out: 0 }, updated: "",
    });
    p.save();
    return p;
  }

  /** Throws if the state file is missing, damaged or for another piece, so no piece ever restarts with fresh counters. */
  static open(root: string, date: string, piece: string): Piece {
    const found = Piece.folders(root, date, piece);
    if (found.length !== 1) throw new Error("the piece's folder is missing, or there's more than one");
    const s = loadJson<State>(join(found[0], "state.json"));
    const counts = [s.total, s.runs, s.calls, ...Object.values(s.starts ?? { none: -1 })];
    if (s.v !== 1 || s.date !== date || s.piece !== piece || !ID.test(s.id) || s.id.split("-")[0] !== piece || Piece.folder(root, date, s.id) !== found[0] || s.id.length > 48
      || piece[0] !== { short: "S", long: "L" }[s.kind] || !["real", "test"].includes(s.mode) || ![0, 1].includes(s.fixRound)
      || (s.postRounds !== undefined && !(Array.isArray(s.postRounds) && s.postRounds.every(x => typeof x === "string")))
      || (s.reasks !== undefined && !(Array.isArray(s.reasks) && s.reasks.every(x => typeof x?.code === "string" && typeof x.post === "string" && !!x.old && Object.values(x.old).every(c => Array.isArray(c?.problems) && Array.isArray(c.issues)))))
      || !s.steps || !s.fix || !Array.isArray(s.rerun) || counts.some(n => !Number.isInteger(n) || n < 0)) throw new Error("the piece's state file is damaged");
    return new Piece(found[0], s);
  }

  path(name: string) { return join(this.dir, name); }
  sha(name: string) { return fileSha(this.path(name)); }
  has(name: string) { return existsSync(this.path(name)); }
  json<T>(name: string) { return loadJson<T>(this.path(name)); }
  write(name: string, v: unknown) { saveJson(this.path(name), v); }
  get video() { return `final/${this.state.id}.mp4`; }
  get cover() { return `final/${this.state.id}-cover.jpg`; }
  save() { this.state.updated = new Date().toISOString(); this.write("state.json", this.state); }
}

export interface Step<D> {
  name: string;
  /** the one key this step may have: the Claude login, the voice service's, or none */
  needs: "claude" | "voice" | "local";
  /** the longest it should take. It doesn't start if the job has less time left. */
  minutes: (p: Piece) => number;
  /** everything it depends on */
  in: (p: Piece, d: D) => unknown;
  /** every file it makes */
  out: (p: Piece) => string[];
  run: (p: Piece, d: D) => Promise<void>;
}

/** The first step that isn't done, or whose inputs or files have changed since. */
export function nextStep<D>(p: Piece, steps: Step<D>[], d: D): { step: Step<D>; in: string } | undefined {
  for (const step of steps) {
    const now = hashOf(step.in(p, d)), done = p.state.steps[step.name];
    if (!done || done.in !== now || step.out(p).some(f => !done.out[f] || p.sha(f) !== done.out[f])) return { step, in: now };
  }
  return undefined;
}

export interface RunDeps { now: () => number; deadline: number; limits: { starts: number; steps: number } }

/** A step saved something that an earlier step depends on, so that step runs again: neither a stop nor a finished step. The start stays counted. */
export class Again extends Error {}

/** Stop a piece before any step runs (the plan step's slot voice stop), recorded like any skip. */
export const skipPiece = (p: Piece, reason: string) => stop(p, "skipped", reason);

function stop(p: Piece, status: Status, reason?: string) {
  p.state.status = status; p.state.reason = reason;
  // which code the skip was made on. A hash that can't be worked out is left out, and the skip then counts as before
  if (status === "skipped") { try { p.state.code = flatCodeHash(); } catch { delete p.state.code; } }
  p.save();
}

/**
 * Pieces running a step one start past its limit, in this process only (never saved). Such a re-run may call no AI
 * (countedAgent refuses), and it counts only if its files come out byte for byte as before (runSteps).
 */
const pastLimit = new WeakSet<Piece>();
export const pastLimitRun = (p: Piece) => pastLimit.has(p);

/**
 * Run every step that needs this key, then stop at the first one that needs another.
 *
 * A re-run that calls no AI and makes the same files, byte for byte, as the step's last finished run (the shots step run
 * again only because the kit's catalogue hash moved) gives its own start back. The start is still saved before the step runs,
 * and only given back after it, in the same save that records the step: a runner lost in between keeps the start spent.
 * The piece's total of steps is never given back: it stays a hard backstop against any loop.
 * A step already at its start limit may run once more on those terms: no AI call (countedAgent refuses one), and its files
 * must come out the same, or the piece stops as before. That try happens only at exactly the limit, so a lost runner (or a
 * tool pause, which keeps its start) leaves the count past the limit and the piece stops at its next run.
 */
export async function runSteps<D extends RunDeps>(p: Piece, steps: Step<D>[], d: D, needs: Step<D>["needs"]): Promise<void> {
  const s = p.state;
  while (s.status === "making") {
    let next: { step: Step<D>; in: string } | undefined;
    try { next = nextStep(p, steps, d); }
    catch (e) { return stop(p, "skipped", `couldn't work out the next step: ${(e as Error).message}`); }
    if (!next) return stop(p, s.mode === "real" ? "ready" : "made");
    const { step } = next;
    if (step.needs !== needs) return;
    if (!(d.now() + step.minutes(p) * 60_000 <= d.deadline)) return stop(p, "paused", "time");
    const before = s.steps[step.name], used = s.starts[step.name] ?? 0;
    // one more try at exactly the limit, for a step that finished before: it must be free and make the same files. Never the
    // paid voice, which spends money without an AI call
    const free = step.needs !== "voice", past = free && used === d.limits.starts && !!before && s.total < d.limits.steps;
    if ((used >= d.limits.starts && !past) || s.total >= d.limits.steps) {
      // a fix round that can't go on puts the last finished set back (kept.ts), and the piece goes on from there
      if (onFixFailed(p, step.name, `${step.name}: started too many times`)) continue;
      return stop(p, "skipped", `${step.name}: started too many times`);
    }
    s.step = step.name;
    s.starts[step.name] = used + 1; s.total++;
    p.save(); // before it starts, so a lost runner still counts
    const calls = s.calls;
    if (past) pastLimit.add(p);
    try {
      await step.run(p, d);
      const out = Object.fromEntries(step.out(p).map(f => [f, p.sha(f)]));
      const missing = Object.keys(out).filter(f => !out[f]);
      if (missing.length) throw new Skip(`it didn't make ${missing.join(", ")}`);
      const same = free && !!before && s.calls === calls && Object.keys(out).length === Object.keys(before.out).length && Object.entries(out).every(([f, h]) => before.out[f] === h);
      if (past && !same) {
        pastLimit.delete(p);
        if (onFixFailed(p, step.name, `${step.name}: started too many times`)) continue;
        return stop(p, "skipped", `${step.name}: started too many times`);
      }
      // a free re-run that made the same files gives its own start back, in the same save that records the step. The total
      // stays spent: it is the backstop that never refunds
      if (same) s.starts[step.name]--;
      // what the step started from: if that changed while it ran, it's done again
      s.steps[step.name] = { in: next.in, out, at: new Date(d.now()).toISOString() };
      p.save();
      pastLimit.delete(p);
    } catch (e) {
      pastLimit.delete(p);
      if (e instanceof Again) { p.save(); continue; }
      if (e instanceof Pause) {
        // A tool that never finished keeps its start and its run counted, so a check that can never finish stops the piece at
        // the step's start limit instead of pausing it for ever.
        if (e.why === "tool") return stop(p, "paused", e.why);
        // Scheduled retries during a subscription outage must not consume the crash budget.
        if (e.why !== "time" && s.runs > 0) s.runs--;
        s.starts[step.name]--; s.total--;
        // a finish-only run can never pay for a fix round, so it falls back to the last finished set now. In any other run a
        // usage hold ("budget": the day's limit or the workflow's share) only waits: the piece pauses with its kept set and its
        // fix round as they are, and the next run goes on with them (2026-12-17, review 9: a hold mustn't count as a failed fix
        // and stop the piece). A pause for time, Claude's limit or a tool waits too. (plan.ts finishOnlyRun)
        if (e.why === "budget" && process.env.FLAT_FINISH_ONLY === "true" && onFixFailed(p, step.name, `${step.name}: it can't be paid for in this run`)) continue;
        return stop(p, "paused", e.why);
      }
      const why = `${step.name}: ${(e as Error).message}`.slice(0, 1500);
      // One-line public pointer only (full text stays in private state / Telegram). Helps live debugging.
      console.error(`[${s.piece}] skipped at ${step.name}: ${publicReason(why)}`);
      if (onFixFailed(p, step.name, why)) continue;
      return stop(p, "skipped", why);
    }
  }
}

/**
 * The part of a stop reason the public Actions log may show (review 17: a follow-up stop printed an on-screen label and the
 * spoken words). Agents write free text after a finding's id and kind, and may quote the script anywhere, so the line keeps
 * only the code-written start: a follow-up stop is cut to its issue id and kind ("followup: issue V1 is a blocker"), any
 * other reason is cut at its first must-, should- or tiny-fix, or after "can't be fixed" (checks.ts puts the checker's own
 * words after it, with no quotes; review 19), and quoted text is dropped. The full reason stays in the piece's private state.
 */
export function publicReason(why: string): string {
  const follow = /^(followup: issue \S+ is an? \w+)/.exec(why);
  if (follow) return follow[1];
  const fix = /\b(?:must|should|tiny)-fix\b|\bcan['’]t be fixed\b/.exec(why);
  const head = fix ? why.slice(0, fix.index + fix[0].length) : why;
  // a single quote opens only where no letter is before it, so "can't" and "isn't" stay as they are
  return head.replace(/(?<![A-Za-z])'.*?'(?![A-Za-z])|"[^"]*"|‘[^’]*’|“[^”]*”/g, "[quoted]").replace(/(?<![A-Za-z])'[^']*$|"[^"]*$|‘[^’]*$|“[^”]*$/, "[quoted]").slice(0, 240);
}

/** the most runs that may open one piece */
export const RUNS_MOST = 8;
/** A new run continues a piece that stopped cleanly, or that was lost part-way. The count stops endless restarts. */
export function beginRun(p: Piece, most = RUNS_MOST) {
  if (p.state.status !== "making" && p.state.status !== "paused") return;
  if (++p.state.runs > most) {
    // a post-only round that pauses used up can't end: the finished set it kept comes back whole, so it stays as it was
    if (p.state.postOf && hasKept(p)) { restoreKept(p); dropKept(p); }
    return stop(p, "skipped", "too many runs");
  }
  stop(p, "making");
}
