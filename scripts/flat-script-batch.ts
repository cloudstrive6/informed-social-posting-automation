/**
 * Local batch test of the plan and script steps (test mode). It picks fresh topics and writes and fact-checks a script
 * for each, exactly as a real run does, then counts how many pass and why the others stopped. It runs on this computer's
 * Claude Code login (the subscription), never an API key, and starts no paid voice: the voice's free word check runs as
 * in a real run. Nothing is saved to the private store, posted or published.
 *
 *   npx tsx scripts/flat-script-batch.ts --out <full path outside the repo> [--count 10] [--jobs 4] [--topics <topics.json>] [--writer-only]
 *       [--kind long] [--writer-calls 20]
 *
 * --topics reuses the topics of an earlier batch (its topics.json), so a fix can be measured on the same topics.
 * --writer-only stops each piece once its first draft has passed every code check (the builder's and the kit's, with the
 * voice's pace estimated, for a Short), before any fact check: it measures the writer's format alone, at 1 to 3 calls a piece.
 * --kind long writes long videos (use --jobs 1: the kit's check before the voice runs a browser, one at a time).
 * --writer-calls caps the writer's calls over the whole batch: a piece that would pass the cap stops, and says so.
 * Writes <out>/topics.json, <out>/results.json and <out>/summary.txt. The pieces stay in <out>/pieces for reading.
 * Needs PYTHON (or FLAT_VOICE_PYTHON) set to a Python with the voice's word list, as in the workflow.
 */
import { query } from "@anthropic-ai/claude-agent-sdk";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { DATA, ROOT } from "../src/lib/config.js";
import { readJson } from "../src/lib/fsx.js";
import { loadItems } from "../src/lib/items.js";
import type { Radar } from "../src/lib/schemas.js";
import { coveredPath, type CoveredTopic } from "../src/plan/planDay.js";
import { countedAgent, makeAgent } from "../src/flat/agent.js";
import { makeSteps, findingsOf, type Deps } from "../src/flat/make.js";
import { coveredTopics, pickTopic } from "../src/flat/plan.js";
import type { Topic } from "../src/flat/schema.js";
import { LIMITS } from "../src/flat/settings.js";
import { loadJson, Pause, Piece, Skip } from "../src/flat/state.js";
import { exec, supported, unapprovedNames } from "../src/flat/tools.js";
import { formProblems, letterTermProblems } from "../src/flat/words.js";

const arg = (name: string, fallback?: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const out = resolve(arg("out") ?? "");
const inside = relative(ROOT, out);
if (!arg("out") || !isAbsolute(out) || !(inside.startsWith("..") || isAbsolute(inside))) throw new Error("--out must be a full path outside the repo");
const count = Number(arg("count", "10")), jobs = Number(arg("jobs", "4")), reuse = arg("topics");
const kind = arg("kind", "short") === "long" ? "long" : "short", writerCalls = Number(arg("writer-calls", "0")), CAPPED = "the batch's cap on writer calls was reached";
let written = 0;
if (!process.env.PYTHON && !process.env.FLAT_VOICE_PYTHON) throw new Error("set PYTHON to a Python with the voice's word list");
mkdirSync(join(out, "pieces"), { recursive: true });

// The subscription login: the agent's own short environment, without its token switch and its empty settings folder.
const local = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME ?? process.env.USERPROFILE, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA };
const viaLogin: typeof query = (a: any) => {
  const { CLAUDE_CODE_OAUTH_TOKEN: _t, CLAUDE_CONFIG_DIR: _c, ...env } = a.options.env;
  return query({ ...a, options: { ...a.options, env: { ...env, ...local } } });
};
const agent = makeAgent(viaLogin, { CLAUDE_CODE_OAUTH_TOKEN: "login", PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, ...local } as any);

const kit = supported(), items = loadItems(), date = new Date().toISOString().slice(0, 10);
const radar = readJson<Radar>(join(DATA, "radar", "latest.json"), { summary: "", candidates: [] }).candidates.filter(c => c.safety === "ok");
const covered = coveredTopics(readJson<CoveredTopic[]>(coveredPath, []), items, [], Date.now());
const topics: (Topic | null)[] = reuse ? loadJson<(Topic | null)[]>(reuse).slice(0, count) : Array(count).fill(null);
for (const t of topics) if (t) covered.push(`${t.topic} ${t.working_title}`); // a fresh pick never repeats a reused topic
const noTopic: string[] = [], waiting = new Set<string>();
const names = (texts: string[]) => unapprovedNames(exec, texts);
// topics are picked one at a time, so each pick sees the ones before it as covered (the scripts still run side by side)
let picking: Promise<unknown> = Promise.resolve();
const oneAtATime = <T>(f: () => Promise<T>): Promise<T> => { const r = picking.then(f); picking = r.catch(() => undefined); return r; };

interface Result { dir: string; piece: string; title: string; passed: boolean; reason: string; calls: number; tokens: { in: number; out: number }; minutes: number; rounds: number; codeFindings: string[] }
const results: Result[] = [];

const writerOnly = process.argv.includes("--writer-only"), WRITER_ONLY = "writer-only: the draft passed every code check";
function deps(p: Piece): Deps {
  const all = countedAgent(agent, p, LIMITS.calls[kind]);
  const counted = (async (t: any) => { if (t.name === "flat-writer" && writerCalls && ++written > writerCalls) throw new Skip(CAPPED); return all(t); }) as typeof all;
  return {
    now: () => Date.now(), deadline: Date.now() + 6 * 3600_000, limits: LIMITS, exec, supported: () => kit,
    agent: writerOnly ? (async (t: any) => { if (t.name === "flat-fact-check") throw new Skip(WRITER_ONLY); return counted(t); }) as any : counted,
  } as unknown as Deps; // the script step uses only these
}

async function one(i: number) {
  const piece = `${kind === "long" ? "L" : "S"}${i + 1}`, started = Date.now();
  let topic = topics[i];
  // a reused topic gets the topic stage's name check too: a real run would have refused it there and picked another
  const missing = topic && reuse ? await names([topic.working_title]) : [];
  if (missing.length) { missing.forEach(n => waiting.add(n)); console.log(`${piece}: its old topic needs ${missing.join(", ")}, so a new one is picked`); topic = null; }
  if (!topic) {
    const r = await oneAtATime(async () => {
      const x = await pickTopic({ kind, agent, supported: kit, radar, covered, limits: LIMITS, names });
      if (x.topic) covered.push(`${x.topic.topic} ${x.topic.working_title}`);
      return x;
    });
    r.waiting.forEach(n => waiting.add(n));
    if (!r.topic) { noTopic.push(`${piece}: ${r.reasons.join("; ").slice(0, 400)}`); return; }
    topic = topics[i] = r.topic;
    writeFileSync(join(out, "topics.json"), JSON.stringify(topics, null, 1));
  }
  const p = Piece.create(join(out, "pieces"), { date, piece, kind, mode: "test", topic });
  // the kit's check before the voice compares with the recent videos: none here, as before a first video
  if (!p.has("recent-in.json")) p.write("recent-in.json", []);
  let passed = false, reason = "";
  try { await makeSteps[0].run(p, deps(p)); passed = true; } catch (e) {
    reason = e instanceof Skip ? (e as Error).message : e instanceof Pause ? `paused: ${(e as Pause).why}` : `error: ${(e as Error).message}`;
    if (reason === WRITER_ONLY) { passed = true; reason = ""; }
  }
  const dir = readdirSync(join(p.dir, "script"))[0] ?? "";
  const rounds = dir ? readdirSync(join(p.dir, "script", dir)).filter(f => /^fact-\d+\.json$/.test(f)).length : 0;
  const codeFindings = findingsOf(p).filter(f => f.from.includes(":code")).map(f => f.problem);
  results.push({ dir: p.dir, piece, title: topic.working_title, passed, reason, calls: p.state.calls, tokens: p.state.tokens, minutes: Math.round((Date.now() - started) / 60_000), rounds, codeFindings });
  writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 1));
  console.log(`${piece}: ${passed ? "PASS" : "FAIL"} in ${rounds} rounds, ${p.state.calls} calls${passed ? "" : ` | ${reason.slice(0, 300)}`}`);
}

/** A problem without its scene ids, quotes and numbers, so the same kind of problem counts together. */
const kindOf = (s: string) => s.replace(/^script: /, "").replace(/"[^"]*"/g, '"…"').replace(/\bs\d+\b/g, "sN").replace(/\bF\d+\b/g, "FN").replace(/\d+(\.\d+)?/g, "N").slice(0, 160);

let next = 0;
await Promise.all(Array.from({ length: jobs }, async () => { while (next < count) await one(next++); }));

const tally = (list: string[]) => Object.entries(list.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
const finals = results.filter(r => !r.passed).flatMap(r => r.reason.replace(/^script: /, "").replace(/^the fact check didn't pass: /, "").split("; ").map(kindOf));
const findings = results.flatMap(r => r.codeFindings.map(kindOf));
const passed = results.filter(r => r.passed).length;
/**
 * Words in a passing script that takes are often heard wrong on, for the voice team: single-letter terms, sentence starts
 * like "Eaten", and a word ending just before a letter name ("developed GLP-1"), where the ending runs into the letters.
 */
function riskyWords(dir: string): string[] {
  const s = loadJson<{ scenes: { id: string; text: string }[] }>(join(dir, "script.json"));
  const before = s.scenes.flatMap(x => [...x.text.matchAll(/\b([A-Za-z]+(?:ed|en|ing|s))\s+([A-Z]{2,}[A-Za-z0-9-]*)/g)].map(m => `${x.id}: "${m[1]} ${m[2]}" (an ending before a letter name)`));
  return [...letterTermProblems(s), ...formProblems(s)].map(x => x.split(", ")[0].split(" which")[0]).concat(before);
}
// a writer-only piece stops before script.json is written
const risky = results.filter(r => r.passed && existsSync(join(r.dir, "script.json"))).flatMap(r => riskyWords(r.dir).map(x => `${r.piece} ${x}`));
const lines = [
  `batch ${date}: ${passed} of ${results.length} scripts passed (${noTopic.length} without a topic)`,
  `rounds used: ${results.map(r => `${r.piece}=${r.rounds}`).join(" ")}`,
  `Claude calls: ${results.reduce((n, r) => n + r.calls, 0)}, minutes per piece: ${results.map(r => r.minutes).join(" ")}`,
  "", "final stop reasons (by kind):", ...tally(finals).map(([k, n]) => `  ${n} x ${k}`),
  "", "code findings handed to the writer (by kind):", ...tally(findings).map(([k, n]) => `  ${n} x ${k}`),
  "", `names waiting for the owner's ear: ${[...waiting].join(", ") || "none"}`,
  "", `risky words in the passing scripts (${risky.length}):`, ...risky.map(x => `  ${x}`),
  ...(noTopic.length ? ["", "without a topic:", ...noTopic.map(x => `  ${x}`)] : []),
];
writeFileSync(join(out, "summary.txt"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
if (!existsSync(join(out, "topics.json"))) writeFileSync(join(out, "topics.json"), JSON.stringify(topics, null, 1));
