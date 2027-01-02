/**
 * Fakes for scripts/flat-make-selftest.ts. Everything is made by code, with no private data. Import this file first: it
 * blocks all network, and moves to a temporary folder that has no .env file before anything loads the config.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
export const base = mkdtempSync(join(tmpdir(), "flat-make-"));
export const root = join(base, "repo");
export const blocked: string[] = [];
// the paid voice only starts from its locked environment. The tests fake every command, so any name will do.
process.env.FLAT_VOICE_PYTHON = "python";
globalThis.fetch = (async (url: unknown) => { blocked.push(String(url)); throw new Error("network blocked by the test"); }) as typeof fetch;
net.Socket.prototype.connect = function () { blocked.push("socket"); throw new Error("network blocked by the test"); } as never;

mkdirSync(join(root, "data", "queue"), { recursive: true });
for (const d of ["config", "agents"]) cpSync(join(REPO, d), join(root, d), { recursive: true });
process.chdir(root);
process.on("exit", () => { process.chdir(tmpdir()); try { rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Windows can keep a file open for a moment */ } });

const { LIMITS, ADVICE } = await import("../src/flat/settings.js");
const { Piece, runSteps, beginRun, fileSha, hashOf, sha256, stable } = await import("../src/flat/state.js");
const { cleanEnv } = await import("../src/flat/agent.js");
const { folderStore, keepTakes, openKit, voiceFolder } = await import("../src/flat/store.js");
const { MIXER } = await import("../src/flat/tools.js");
const { steps } = await import("../src/flat/cli.js");
const { voiceClaim, peakPlaceProblems } = await import("../src/flat/make.js");
const { disclaimer, sentences } = await import("../src/flat/words.js");
const schema = await import("../src/flat/schema.js");
const { packKit } = await import("./flat-make-kit.js");
type Deps = import("../src/flat/make.js").Deps;
type PieceT = import("../src/flat/state.js").Piece;
type Task = import("../src/flat/agent.js").Task;
type Draft = import("../src/flat/schema.js").Draft;
type Planted = { start: number; end: number; x: number; y: number; w: number; h: number };

export const NOW = Date.parse("2026-12-01T07:00:00Z");
/** what the fake voice says each run cost, in US dollars */
export const VOICE_PAID = 0.12;
export const CANARY = { script: "canaryscript", lesson: "canarylesson", kit: "canarykit", key: "canarykey", report: "canaryreport" };

/** Smaller limits, so the test videos can be short. Every other rule is the real one. */
export const limits = structuredClone(LIMITS) as typeof LIMITS;
Object.assign(limits.short, { words: [40, 160], seconds: [8, 88] });
// these fixtures are in the scenes format, for the AI shot planner's path (long videos, and Shorts from before the builder
// format). The builder has its own tests, with its own switch on.
limits.builder = { short: false, long: false };
Object.assign(limits.long, { words: [40, 2200], seconds: [8, 910], scenes: [5, 130] });

// ---------- good data ----------

export const topic = {
  topic: "Where stored body fat goes when it is burned", angle: "Follow the carbon from stored fat to the lungs.", working_title: "Where Does Stored Fat Go?",
  target_keyword: "where does fat go", pillar: "", why: "A common question.", trend_stage: "evergreen" as const,
  sentence: "After this, someone curious about weight will understand where most stored fat goes about their own body.",
  medicine: "", name_reason: "no_name" as const, parts: ["fat-cell", "lungs"],
};
topic.pillar = JSON.parse(readFileSync("config/channel.json", "utf8")).youtube.playlists[0].pillar;

const scene = (id: string, text: string, more: object = {}) => ({ id, text, limits: [] as string[], care: "none" as Draft["scenes"][number]["care"], cause: "", corrects: "", ...more });
/** A myth-bust script that fits the real Short limits: 75 words, with the re-hook at 39% of them, and under 24 s. */
export const draft = (kind: "short" | "long" = "short"): Draft => ({
  title: "Where Does Stored Fat Go?", sentence: topic.sentence, medicines: [], answer_scene: "s2", key_warning: "Forcing extra breathing can make you dizzy.",
  // scene 1 is a myth, so there's no on-screen hook text: a myth is never shown as fact
  framework: "myth-bust", hook_text: "",
  rehook_scene: kind === "short" ? "s4" : "", rehooks: kind === "short" ? [] : ["s4"],
  scenes: [
    scene("s1", "You were probably told that burned fat turns into heat and energy."),
    scene("s2", "Most of its mass leaves as carbon dioxide.", { limits: ["Amounts aren't compared."], corrects: "s1" }),
    scene("s3", "But how does that carbon get to your lungs?"),
    scene("s4", "You see, your blood carries the carbon there."),
    scene("s5", "Then your lungs let it out as you breathe.", { care: "breathing" }),
    scene("s6", "Don't force extra breathing to lose fat. Forcing extra breathing can make you dizzy.", { care: "warning", cause: "Forcing extra breathing can make you dizzy", corrects: "s5" }),
    scene("s7", ADVICE, { care: "advice" }),
    scene("s8", "So stored fat can leave as a gas."),
  ],
  beats: ["myth", "bust", "science", "science", "science", "fix", "fix", "reward"].map((beat, i) => ({ scene: `s${i + 1}`, beat })),
  settled: [],
});

/** Put new scenes after scene number `after` (from 1), and renumber every id and every reference to one. */
export function insertScenes(d: Draft, after: number, add: { text: string; beat: string; more?: object }[]): Draft {
  const old = d.scenes.map(s => s.id);
  const list = [...d.scenes.slice(0, after).map((s, i) => ({ s, b: d.beats[i].beat })), ...add.map(x => ({ s: scene("new", x.text, x.more), b: x.beat })), ...d.scenes.slice(after).map((s, i) => ({ s, b: d.beats[after + i].beat }))];
  const id = new Map(old.map(o => [o, `s${list.findIndex(x => x.s.id === o) + 1}`]));
  const map = (x: string) => (x ? id.get(x) ?? x : x);
  const scenes = list.map((x, i) => ({ ...x.s, id: `s${i + 1}`, corrects: map(x.s.corrects) }));
  return { ...d, scenes, beats: list.map((x, i) => ({ scene: `s${i + 1}`, beat: x.b })), answer_scene: map(d.answer_scene), rehook_scene: map(d.rehook_scene), rehooks: d.rehooks.map(map) };
}

export function timingFor(script: { scenes: { id: string; text: string }[] }) {
  let t = 0.17;
  const scenes = script.scenes.map(s => {
    const start = t, w = s.text.split(" ").map(x => { const word = { w: x, start: +t.toFixed(3), end: +(t + 0.26).toFixed(3) }; t += 0.28; return word; });
    const end = w.at(-1)!.end;
    t = end + 0.3;
    return { id: s.id, start, end, words: w };
  });
  return { fps: 60, duration: Math.ceil((t + 0.5) * 60) / 60, scenes };
}

/** `line` and `tiktok` are the prescriber line's two texts, as the post step gives them to the writer (words.ts prescriberLine). */
export const postText = (kind: "short" | "long", line = "Talk to your doctor or prescriber about your own health.", tiktok = "Not medical advice: talk to your doctor or prescriber about your own health.") => {
  const text = (extra = "") => `Where does stored fat go? Forcing extra breathing can make you dizzy.\n\nMost of its mass leaves as carbon dioxide.${extra}\n\n#HumanBody\n\n${`${disclaimer()} ${line}`.trim()}`;
  const title = "Where Does Stored Fat Go?";
  return {
    title, description: text(), tags: ["where does fat go", "human body"], cover: { words: "Follow the fat", shot: "a1" }, tiktok_cover: "",
    social: kind === "long" ? { youtube_short_title: "", youtube_short_description: "", instagram_caption: "", tiktok_caption: "", facebook_caption: "" } : {
      youtube_short_title: title, youtube_short_description: text(), instagram_caption: text(" What was your guess?"),
      tiktok_caption: `Where does stored fat go? Forcing extra breathing can make you dizzy. ${tiktok} #HumanBody`, facebook_caption: text(),
    },
  };
};

/**
 * The catalogue layout agreed with the kit (2026-12-07): `features`, a top-level `cameras` list and `worlds` list, and on
 * every part a `camera` prop, a `world` prop and a true or false `foreshadow`. "slow-zoom" is listed so the ban is tested
 * even when the kit offers it.
 */
const camera = { type: "camera" }, worldProp = { type: "world", values: ["soft-cells", "park", "planets"] }, foreshadow = { type: "flag", optional: true };
export const catalogue = {
  features: ["camera", "foreshadow", "world"],
  cameras: ["whip-pan", "tilt-up", "orbit", "slow-zoom"],
  parts: {
    "fat-cell": { formats: ["9:16", "16:9"], never: "for comparisons", foreshadow: true, props: { label: { type: "text" }, size: { type: "enum", values: ["whole", "close"] }, world: worldProp, camera, foreshadow } },
    lungs: { formats: ["9:16", "16:9"], foreshadow: false, props: { label: { type: "text" }, world: worldProp, camera, foreshadow } }, "wide-only": { formats: ["16:9"], foreshadow: false, props: { world: worldProp, camera, foreshadow } },
    molecule: { formats: ["9:16", "16:9"], foreshadow: true, props: { world: worldProp, camera, foreshadow } },
  },
  // made-up list names, because the code mustn't depend on the kit's
  worlds: { "soft-cells": { for: "anything" }, park: { for: "anything" }, planets: { for: "anything" } }, fixedLabels: ["Not to scale"],
};
export const parts = Object.entries(catalogue.parts).map(([name, x]) => ({ name, formats: x.formats }));

/**
 * A good shot plan: a shot for every sentence, cut every 5 words, so nothing stays over 1.7 s. Calm scenes get one shot.
 * A scene that brings new limits waits 8 words (2.24 s) for its first cut, because that shot needs 2 s (kit round 7).
 * Each scene has its own part and world, so the re-hook changes both, and the camera move changes on every shot.
 */
export function planShots(script: { scenes: { id: string; text: string; care: string; limits?: string[] }[] }) {
  const cams = ["whip-pan", "tilt-up", "orbit"], places = ["soft-cells", "park", "planets"], out: { id: string; scene: string; at: number; part: string; props: Record<string, unknown> }[] = [];
  for (const [n, s] of script.scenes.entries()) {
    const starts: number[] = [], fresh = n > 0 && !!s.limits?.length && JSON.stringify(s.limits) !== JSON.stringify(script.scenes[n - 1].limits ?? []);
    if (s.care !== "none") starts.push(0);
    else { let at = 0; for (const [i, line] of sentences(s.text).entries()) { const k = line.split(" ").length; for (let j = 0; j < k; j += fresh && i === 0 && j === 0 ? 8 : 5) starts.push(at + j); at += k; } }
    for (const at of starts) out.push({ id: `a${out.length + 1}`, scene: s.id, at, part: n % 2 ? "lungs" : "fat-cell", props: { world: places[n % 3], camera: cams[out.length % 3] } });
  }
  return out;
}
export const SOURCE = "https://pubmed.ncbi.nlm.nih.gov/12345";
const AREAS = ["hook", "payoff"];

// ---------- a fake scoring kit ----------

export const kitDir = join(base, "kit");
export const kitHash = (() => {
  const src = join(base, "kit-src");
  mkdirSync(src);
  const put = (name: string, text: string) => { writeFileSync(join(src, name), text); return join(src, name); };
  const files = {
    "tools/score.py": put("score.py", "# fake"), "tools/gates.py": put("gates.py", "# fake"),
    "team/rubric.json": put("rubric.json", JSON.stringify({ pass_score: 77, floor: 2, system_floor: 66, trust_gate: ["rule one", "rule two"], criteria: AREAS.map(id => ({ id, name: id, weight: 44, anchors: { 1: "poor", 5: "good" } })) })),
    "team/ethics.md": put("ethics.md", `ethics ${CANARY.kit}`), "team/channel.md": put("channel.md", "the channel"),
    "team/picture.md": put("picture.md", `method ${CANARY.kit}`), "team/words.txt": put("words.txt", "the owner's words"),
  };
  const roles = { score_tool: "tools/score.py", gates_tool: "tools/gates.py", rubric: "team/rubric.json", ethics: "team/ethics.md", channel: "team/channel.md", picture_guide: "team/picture.md", override_words: "team/words.txt" };
  return packKit({ files, roles }, kitDir);
})();
export const openedKit = join(base, "kit-open");
cpSync(join(kitDir, "files"), openedKit, { recursive: true });
cpSync(join(kitDir, "manifest.json"), join(openedKit, "manifest.json"));

// ---------- the world ----------

export interface World {
  deps: Deps;
  /** change one agent's answer. `n` counts that agent's calls from 0. */
  answer: Record<string, (out: any, task: Task, n: number) => any>;
  /** run after a command made its files, or instead of it by throwing or returning an exit code */
  tool: Record<string, (p: PieceT, args: string[], n: number) => number | void>;
  /** errors from the fake scoring tool (none = PASS) */
  scoreErrors: string[]; gateErrors: string[];
  measured: { out: any; err: string } | undefined;
  tasks: Task[]; counts: Record<string, number>; envs: Record<string, Record<string, string>>;
  /** one-time voice claims. Share them between worlds to test a lost runner. */
  claims: Set<string>;
  /** the voice's cost records, as the private store keeps them. Share them between worlds like the claims. */
  voiceRecords: { folder: string; record: any }[];
  /** where the voice step keeps its takes (store.keepTakes) */
  takeStore: import("../src/flat/store.js").Store;
  /** whether the fake mixer has --peak-check (the real one gets it on flat-music) */
  peakReady: boolean;
  sent: string[]; queued: any[]; piece?: PieceT;
  real: boolean;
}

const arg = (args: string[], name: string) => args[args.indexOf(name) + 1];
const JPEG = Buffer.from("ffd8ffe000104a464946", "hex");

/** The faults in a control clip, read from its ffmpeg command. A real checker can never see this. */
export function plantedIn(filter: string): Planted[] {
  const out: Planted[] = [];
  const re = /drawbox=x=(\d+):y=(\d+):w=(\d+):h=(\d+)[^']*'between\(t,([\d.]+),([\d.]+)\)'|crop=(\d+):(\d+):\d+:\d+[^;]*;\[m\d\]\[p\d\]overlay=(\d+):(\d+):enable='between\(t,([\d.]+),([\d.]+)\)'/g;
  for (const m of filter.matchAll(re)) {
    const n = m.slice(1).map(Number);
    out.push(m[1] !== undefined ? { x: n[0], y: n[1], w: n[2], h: n[3], start: n[4], end: n[5] } : { w: n[6], h: n[7], x: n[8], y: n[9], start: n[10], end: n[11] });
  }
  return out;
}

export function world(o: { real?: boolean } = {}): World {
  const takeStore = folderStore(join(base, "take-stores", String(Math.random()).slice(2)));
  const planted = new Map<string, Planted[]>(), controls = new Map<string, Planted[]>();
  const w: World = {
    answer: {}, tool: {}, scoreErrors: [], gateErrors: [], measured: undefined, tasks: [], counts: {}, envs: {}, claims: new Set(), voiceRecords: [], peakReady: true, sent: [], queued: [], real: !!o.real, takeStore,
    deps: undefined as never,
  };
  const count = (k: string) => { const n = w.counts[k] ?? 0; w.counts[k] = n + 1; return n; };

  const good = (t: Task): any => {
    const i = t.input as any;
    // a check asked again about the findings it saved before `also_in_video` (checks.ts reaskOld)
    const asked = i.old_findings ? { old_answers: i.old_findings.findings.map((f: any) => ({ finding: f.id, also_in_video: "no" })) } : {};
    switch (t.name) {
      case "flat-writer": return { ...draft(i.kind), settled: i.findings.map((f: any) => ({ finding: f.id, how: "Rewrote the line." })) };
      case "flat-fact-check": return {
        verdict: "PASS", findings: [], care: i.scenes.map((s: any) => ({ scene: s.id, care: s.care })), medicine_actions: [],
        rewordings: i.reworded_for_the_voice.map((r: any) => ({ scene: r.scene, meaning: "same", why: "It says the same thing." })),
        settled: i.earlier_findings.map((f: any) => ({ finding: f.id, how: "fixed", why: "The line was rewritten." })),
        claims: i.lines_to_check.map((l: any) => ({
          ...l, result: l.text.endsWith("?") ? "question" : l.text === ADVICE ? "advice" : "supported",
          sources: l.text.endsWith("?") || l.text === ADVICE ? [] : [{ title: "A trial", url: SOURCE, supports: "It supports this line." }],
          against: "Searched for studies that disagree and found none.", explained: "", limits: "Adults only.", wrong_readings: "",
        })),
      };
      case "flat-shots": return { choices_json: '{"look":"soft-cells"}', peak: pickPeak(i.script, i.timing), shots: planShots(i.script).map(({ props, ...x }) => ({ ...x, props_json: JSON.stringify(props) })) };
      case "flat-post": return postText(i.kind, i.prescriber_line, i.tiktok_line);
      case "flat-medical": return { ...asked,
        verdict: "PASS", issues: [], care: i.spoken.map((s: any) => ({ scene: s.scene, care: s.care })), looked_at: schema.MEDICAL_PARTS.map(part => ({ part, result: "pass", evidence: "Looked at all of it." })),
        settled: i.earlier_findings.map((f: any) => ({ finding: f.id, how: "fixed", why: "It's gone from the final words." })),
      };
      case "flat-picture": return {
        clips: i.clips.map((clip: string) => ({
          clip, checklist: schema.PICTURE_LINES.map(line => ({ line, answer: "Checked, none." })),
          faults: (controls.get(clip) ?? []).map(f => ({ ...f, severity: "must", what: "Something is out of place.", fix: "Choose another shot." })),
        })),
        loop: { result: i.loop.startsWith("shown") ? "clean" : "not_shown", why: "Compared both ends." },
      };
      case "flat-anatomy": return { checklist: schema.ANATOMY_LINES.map(line => ({ line, result: "pass", answer: "Checked every frame for this." })), issues: [] };
      case "flat-copy": return { ...asked,
        posts: Object.keys(i.posts_as_sent).map(post => ({ post, facts: "pass", trust: "pass", cuts: "pass", settings: "pass", evidence: "Read the exact text." })),
        cover: { result: "pass", evidence: "Looked at both images." }, issues: [],
        settled: i.earlier_findings.map((f: any) => ({ finding: f.id, how: "fixed", why: "It's gone from the final text." })),
      };
      case "flat-trust": {
        const answers = i.issues_to_answer.map((x: any) => ({ issue: x.id, decision: "note", why: "Fair as it is, because of the limits." }));
        if (i.only) return { answers };
        return { ...asked,
          lines: schema.TRUST_LINES.map(line => ({ line, result: "pass", evidence: "Checked against the words." })),
          gate: i.trust_rules.map((r: any) => ({ rule: r.rule, result: "pass", evidence: "Not in this video." })), answers, issues: [], medicine_actions: [],
        };
      }
      case "flat-predict": return { band: "median", p: { under: 0.3, median: 0.4, over: 0.2, breakout: 0.2 }, bet: "It does about as well as usual." };
      case "flat-panel": return { viewers: Array.from({ length: i.viewers }, (_, n) => ({
        profile: `Viewer number ${n + 1}`, watching: { at_1s: true, at_3s: true, at_30s: false, at_end: false, why: "Got the answer." },
        feeling: { what: "surprise", strength: 3, when: "5 s" }, share: { would: false, who_and_message: "no" }, comment: { would: false, text: "no" },
        confused_or_misread: `Might think it's about them ${CANARY.report}`,
      })) };
      case "flat-review": return {
        scores: Object.fromEntries(AREAS.map(a => [a, 3])), notes: Object.fromEntries(AREAS.map(a => [a, "Evidence for and against this score."])),
        trust_issues: ["Someone could think this shows their progress."], lessons: [{ area: "hook", change: "Start with a moving subject." }],
      };
      case "flat-visual": return { scores: Object.fromEntries(schema.VISUAL_AREAS.map(a => [a, 4])), reasons: Object.fromEntries(schema.VISUAL_AREAS.map(a => [a, "It looks planned."])), trust_issues: [] };
      case "flat-lessons": return { lessons: [{ area: "hook", for: "script", rule: "Open with one clear question about the body." }] };
      case "flat-lessons-check": return { checks: i.lessons.map((l: any) => ({ n: l.n, keep: true, why: "Clear and safe." })) };
      case "flat-topic": return { topics: [topic] };
      case "flat-topic-check": return { verdict: "approve", sentence_ok: true, name_ok: true, new_for_channel: true, can_be_shown: true, safe: true, sources: [{ title: "A trial", url: SOURCE }], why: "Supported." };
    }
  };

  /** Like the real one: an answer that breaks its schema throws. */
  const agent: Deps["agent"] = async <T>(task: Task) => {
    w.tasks.push(structuredClone({ ...task, images: task.images }));
    for (const i of task.images ?? []) assert.ok(existsSync(i.file), `${task.name} got a picture that doesn't exist`);
    const n = count(task.name);
    let out = good(task);
    const change = w.answer[task.name];
    const reply: any = { opened: [SOURCE], searches: 2, tokens: { in: 1000, out: 100 } };
    if (change) { const r = await change(out, task, n); if (r?.reply) { Object.assign(reply, r.reply); out = r.out ?? out; } else if (r !== undefined) out = r; }
    // a writer offered poses must give every picture one, and "" means no person: the fake writer's pictures have none
    if (task.name === "flat-writer" && JSON.stringify(task.schema).includes('"pose"')) for (const l of (out as any)?.lines ?? []) for (const x of l?.pictures ?? []) if (x && typeof x === "object" && !("pose" in x)) x.pose = "";
    const problems = schema.schemaProblems(out, task.schema);
    if (problems.length) throw new Error(`${task.name}: ${problems[0]}`);
    if (w.piece) { w.piece.state.calls++; w.piece.save(); }
    return { out: out as T, ...reply };
  };

  const ffmpegReal = (cmd: string, args: string[]) => {
    const r = spawnSync(cmd, args, { env: cleanEnv(process.env), maxBuffer: 1 << 28, windowsHide: true });
    return { code: r.status ?? 1, out: r.stdout ?? Buffer.alloc(0), err: String(r.stderr ?? r.error) };
  };
  const video = (file: string, seconds: number, size: string) => {
    mkdirSync(dirname(file), { recursive: true });
    const r = ffmpegReal("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=${size}:r=60:d=${seconds}`, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-pix_fmt", "yuv420p", "-y", file]);
    assert.equal(r.code, 0, r.err);
  };

  const exec: Deps["exec"] = async (cmd, args, opt = {}) => {
    const name = cmd.split(/[\\/]/).pop()!.replace(/\.exe$/i, ""), p = w.piece!;
    const ok = (out = "", code = 0) => ({ code, out: Buffer.from(out), err: "" });

    if (name === "ffmpeg" || name === "ffprobe") {
      // remember the planted faults, and which clip's pictures come from the control
      const filter = arg(args, "-filter_complex") ?? "", found = plantedIn(filter), to = args.at(-1)!;
      if (found.length) planted.set(to, found);
      const from = planted.get(arg(args, "-i"));
      if (from && to.endsWith("%03d.jpg")) controls.set(dirname(to).split(/[\\/]/).pop()!, from);
      count(found.length ? "control" : name);
      if (w.real) return ffmpegReal(cmd, args);
      if (name === "ffprobe") {
        if (to.endsWith(".jpg")) return ok(JSON.stringify({ streams: [p.state.kind === "short" ? { codec_name: "mjpeg", width: 1080, height: 1920 } : { codec_name: "mjpeg", width: 1280, height: 720 }] }));
        if (w.measured) return ok(JSON.stringify(w.measured.out));
        const l = limits[p.state.kind], { duration } = p.json<any>("timing.json");
        return ok(JSON.stringify({ format: { duration: String(duration), tags: { encoder: "x" } }, streams: [
          { codec_type: "video", codec_name: "h264", pix_fmt: "yuv420p", width: l.width, height: l.height, r_frame_rate: "60/1", nb_read_packets: String(Math.round(duration * 60)) }, { codec_type: "audio", codec_name: "aac" }] }));
      }
      if (to.endsWith("%03d.jpg")) { const first = Number(arg(args, "-start_number")), n = Math.max(12, Number(arg(args, "-frames:v")) || 0); for (let i = 0; i < n; i++) writeFileSync(join(dirname(to), `${String(first + i).padStart(3, "0")}.jpg`), JPEG); return ok(); }
      if (to === "-" && args.includes("rawvideo")) {
        const [, width, height] = /crop=(\d+):(\d+)/.exec(arg(args, "-vf"))!;
        const out = Buffer.alloc(Number(width) * Number(height), 250);
        // an uneven picture for the real video, and something else for a control clip
        if (!planted.has(arg(args, "-i"))) for (let i = 0; i < out.length; i++) out[i] = (i * 7919) % 101;
        return { code: 0, out, err: "" };
      }
      if (to === "-") return { code: 0, out: Buffer.alloc(0), err: w.measured?.err ?? "Summary:\n I: -14.0 LUFS\n LRA: 5.0 LU\n Peak: -1.6 dBFS\n" };
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, JPEG);
      return ok();
    }

    const script = args.find(a => /\.(py|mjs)$/.test(a))!.split(/[\\/]/).pop()!;
    const what = script === "flat_voice.py" ? (args.includes("--hear") ? "hear" : args.includes("--text-only") ? "words" : "voice") : script === "flat_mix.py" ? (args.includes("--peak-check") ? "peak" : "mix") : script === "score.py" ? args[2] : script === "cover.mjs" && arg(args, "--out").endsWith("cover-try.jpg") ? "cover-try" : script.replace(/\.(py|mjs)$/, "");
    const n = count(what);
    w.envs[what] = { ...cleanEnv({ ...process.env, GEMINI_TTS_API_KEY: CANARY.key, MODAL_TOKEN_ID: CANARY.key, B2_KEY_ID: CANARY.key, CLAUDE_CODE_OAUTH_TOKEN: CANARY.key }, opt.keys), ...opt.env };
    const report = (file: string, sha: string, more: object = {}) => writeFileSync(file, JSON.stringify({ ok: true, problems: [], sha256: sha, ...more }));
    const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
    let code: number | void = 0, out = `private output ${CANARY.script}`;
    const ledger = opt.env?.VIRALITY_LEDGER;
    const rows = () => (ledger ? readFileSync(ledger, "utf8").split("\n").filter(Boolean).map(x => JSON.parse(x)) : []);
    const save = (r: object[]) => writeFileSync(ledger!, r.map(x => JSON.stringify(x) + "\n").join(""));

    switch (what) {
      case "voice":
        assert.ok(!existsSync(arg(args, "--out")) && !existsSync(arg(args, "--timing")), "the real voice refuses to replace its files");
        put(arg(args, "--out"), `narration ${sha256(readFileSync(arg(args, "--script")))}`); put(arg(args, "--timing"), JSON.stringify(timingFor(JSON.parse(readFileSync(arg(args, "--script"), "utf8")))));
        // the real voice's own numbers, with what the run cost
        put(join(arg(args, "--work"), "voice.json"), JSON.stringify({ requests: 3, cost_usd: VOICE_PAID, cap_usd: 0.25 }));
        // like the real voice: every paid take's WAV, and the word record
        for (const t of ["t00_r1_0", "t00_r1_1", "t00_r1_2"]) put(join(arg(args, "--work"), "takes", `${t}.wav`), `take ${t}`);
        put(join(arg(args, "--work"), "word_diffs.json"), "[]");
        break;
      case "words": put(join(arg(args, "--work"), "text_report.json"), '{"ok": true, "changes": []}'); break;
      case "peak": {
        // like the real mixer: argparse refuses unknown or missing flags with exit 2, and so does a broken input
        const bad = mixerArgsProblem(args, true);
        if (bad) { code = 2; out = bad; break; }
        const hits = JSON.parse(readFileSync(arg(args, "--hits"), "utf8"));
        assert.ok(Array.isArray(hits) && hits.length === 1 && hits[0].kind === "peak" && existsSync(arg(args, "--narration")) && existsSync(arg(args, "--timing")) && existsSync(arg(args, "--script")));
        out = ""; break;
      }
      case "validate": {
        // like the real kit: --recent is required (the recent videos' shots), and a hook_text that's there must be 1 to 6
        // words, so an empty one is refused (lib/plan.mjs)
        if (!Array.isArray(JSON.parse(readFileSync(arg(args, "--recent"), "utf8")))) throw new Error("validate.mjs needs --recent");
        const s = JSON.parse(readFileSync(args[1], "utf8"));
        out = "";
        if (s.hook_text !== undefined && !(typeof s.hook_text === "string" && s.hook_text.trim())) code = 1;
        break;
      }
      case "render": {
        if (!Array.isArray(JSON.parse(readFileSync(arg(args, "--recent"), "utf8")))) throw new Error("render.mjs needs --recent");
        const d = p.json<Draft>("draft.json"), t = p.json<any>("timing.json"), l = limits[p.state.kind], to = arg(args, "--out");
        if (w.real) video(to, t.duration, `${l.width}x${l.height}`); else put(to, `silent ${p.sha("shots.json")} ${p.sha("timing.json")}`);
        // the kit's hits: since 2026-12-08 one "hook" on s1's first word in a Short, and exactly one "peak"
        const peak = p.json<any>("shots.json").peak, at = t.scenes.find((c: any) => c.id === peak.scene).words[peak.at].start;
        put(arg(args, "--hits"), JSON.stringify([...(p.state.kind === "short" ? [{ t: t.scenes[0].words[0].start, kind: "hook", weight: 0.8 }] : []),
          { t: t.scenes[0].start + 0.5, kind: "reveal", weight: 0.6 }, { t: at, kind: "peak", weight: 1 }]));
        const frames = Math.round(t.duration * 60), onscreen = d.scenes.flatMap((s, i) => [
          { kind: s.care === "none" ? "caption" : "line", scene: s.id, text: s.text, start: t.scenes[i].start, end: t.scenes[i].end },
          ...s.limits.map(text => ({ kind: "limit", scene: s.id, text, start: t.scenes[i].start, end: t.scenes[i].end }))]);
        report(arg(args, "--report"), fileSha(to), { frames, checked_frames: frames, onscreen });
        break;
      }
      case "mix": {
        const bad = mixerArgsProblem(args, false);
        if (bad) { code = 2; out = bad; break; }
        // the real mixer's own rules
        const s = JSON.parse(readFileSync(arg(args, "--script"), "utf8")), folder = dirname(arg(args, "--script"));
        assert.ok(s.id === folder.split(/[\\/]/).pop() && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dirname(folder).split(/[\\/]/).pop()!), "the mixer needs <date>/<full id>/");
        assert.ok(s.scenes.every((x: any) => schema.CARE.includes(x.care)));
        const t = p.json<any>("timing.json"), to = arg(args, "--out");
        if (w.real) {
          const r = ffmpegReal("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `anoisesrc=c=pink:r=48000:d=${t.duration}:a=0.5:seed=3`, "-af", "lowpass=f=3000,loudnorm=I=-14:TP=-2:LRA=5", "-ac", "2", "-ar", "48000", "-t", String(t.duration), "-y", to]);
          assert.equal(r.code, 0, r.err);
        } else put(to, "mix");
        report(arg(args, "--report"), fileSha(to));
        break;
      }
      case "finish": {
        const to = arg(args, "--out");
        mkdirSync(dirname(to), { recursive: true });
        if (w.real) { const r = ffmpegReal("ffmpeg", ["-v", "error", "-i", arg(args, "--video"), "-i", arg(args, "--audio"), "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-map", "0:v", "-map", "1:a", "-y", to]); assert.equal(r.code, 0, r.err); }
        else put(to, `final ${fileSha(arg(args, "--video"))}`);
        report(arg(args, "--report"), fileSha(to));
        break;
      }
      case "cover": {
        const to = arg(args, "--out"), size = p.state.kind === "short" ? "1080x1920" : "1280x720";
        if (w.real) { const r = ffmpegReal("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=${size}:r=1:d=1`, "-frames:v", "1", "-y", to]); assert.equal(r.code, 0, r.err); }
        else put(to, `cover ${readFileSync(arg(args, "--spec"), "utf8")}`);
        report(arg(args, "--report"), fileSha(to));
        break;
      }
      case "cover-try": put(arg(args, "--out"), "cover try"); report(arg(args, "--report"), fileSha(arg(args, "--out"))); break;   // the post step's cover check, as the real cover passes it
      case "hear": report(arg(args, "--report"), fileSha(arg(args, "--hear"))); break;
      case "gates": {
        const file = args[2];
        out = JSON.stringify({ file, sha256: fileSha(file), errors: w.gateErrors, warnings: ["few cuts"] }); code = w.gateErrors.length ? 1 : 0;
        break;
      }
      case "score": {
        const card = JSON.parse(readFileSync(args[3], "utf8")), gates = JSON.parse(readFileSync(arg(args, "--gates-json"), "utf8"));
        const { channel, video: id, version, stage, trust_gate, scores } = card;
        save([...rows(), { channel, video: id, version, stage, trust_gate, scores, vscore: w.scoreErrors.length ? 55 : 88, systems: { attention: 60 }, reconstructed: false, gates: { sha256: gates.sha256 }, result: w.scoreErrors.length ? "FAIL" : "PASS", errors: w.scoreErrors }]);
        code = w.scoreErrors.length ? 1 : 0;
        break;
      }
      case "override": { const r = rows(); Object.assign(r.at(-1)!, { result: "OVERRIDE", override: { words: arg(args, "--words") } }); save(r); break; }
      case "check": { const r = rows().at(-1)!; code = ["PASS", "OVERRIDE"].includes(r.result) && r.gates.sha256 === fileSha(arg(args, "--file")) ? 0 : 1; break; }
      default: throw new Error(`no fake for ${what}`);
    }
    const change = w.tool[what];
    if (change) { const r = change(p, args, n); if (typeof r === "number") code = r; }
    return { code: code as number, out: Buffer.from(what === "validate" && code ? `PROBLEM shot a1: the kit refused it\n1 problems` : out), err: "" };   // a refusal exactly as validate.mjs prints it: its PROBLEM lines, then the count
  };

  const preview: Deps["posting"]["preview"] = (item, cover) => Object.fromEntries(item.posts.map(x => {
    const key = `${x.platform}:${x.format}`, body = { key, package: item.package, cover, ms: item.media.tiktok_cover_ms ?? null, ai_label: true };
    return [key, { body, hash: hashOf(body) }];
  }));
  w.deps = {
    now: () => NOW, deadline: NOW + 400 * 60_000, limits, agent, exec,
    kit: () => openKit(openedKit, kitHash), ledger: () => [],
    claimVoice: async p => { const c = voiceClaim(p); if (w.claims.has(c)) return false; w.claims.add(c); return true; },
    peakCheckReady: () => w.peakReady,
    keepTakes: (p, before) => keepTakes(w.takeStore, p, NOW, before),
    voiceRecords: {
      read: async s => w.voiceRecords.filter(x => x.folder === voiceFolder(s)).map(x => structuredClone(x.record)),
      add: async (s, record) => { if (!w.voiceRecords.some(x => x.folder === voiceFolder(s) && x.record.claim === record.claim && x.record.result === record.result)) w.voiceRecords.push({ folder: voiceFolder(s), record: structuredClone(record) }); },
    },
    // These legacy fixtures use the scenes planner. The builder has separate long-form tests.
    cinematicPreflight: async () => {},
    supported: () => ({ catalogue: { parts, raw: catalogue }, names: ["tirzepatide", "Zepbound"], hash: hashOf(catalogue) }),
    posting: { connected: true, preview, problems: () => [], publishCover: async () => { w.sent.push("cover"); }, queue: async item => { w.sent.push("queue"); w.queued.push(structuredClone(item)); return "queued"; } },
  };
  return w;
}

let made = 0;
/** A new piece in its own folder. */
export function newPiece(w: World, o: { kind?: "short" | "long"; mode?: "real" | "test"; lessons?: object[]; piece?: string } = {}) {
  const dir = join(base, "pieces", String(++made)), kind = o.kind ?? "short";
  const p = Piece.create(dir, { date: "2026-12-03", piece: o.piece ?? (kind === "short" ? "S1" : "L1"), kind, mode: o.mode ?? "real", topic: structuredClone(topic) });
  p.write("lessons-in.json", o.lessons ?? []);
  // what the pull step saves: the recent videos' shots, an empty list before the first video
  p.write("recent-in.json", []);
  p.write("recent-videos.json", { this_format: [], published_by_the_channel: [] });
  w.piece = p;
  return { p, dir };
}

/** The real mixer's argparse rules (main() in python/flat_mix.py): its flags, the two it always needs, and each mode's own. */
export function mixerArgsProblem(args: string[], peakCheck: boolean): string {
  const flags = args.filter(a => a.startsWith("--")).map(a => a.slice(2)), has = (f: string) => flags.includes(f);
  const value = (f: string) => args[args.indexOf(`--${f}`) + 1];
  if (flags.some(f => !(MIXER.flags as readonly string[]).includes(f))) return "unrecognized arguments";
  if (MIXER.required.some(f => !has(f))) return "the following arguments are required";
  if (has("kind") && !["short", "long"].includes(value("kind"))) return "invalid choice for --kind";
  if (has("mood") && !(MIXER.moods as readonly string[]).includes(value("mood"))) return "invalid choice for --mood";
  // read_inputs needs script.json. The producer always passes it, so the fake refuses a peak check without it.
  if (peakCheck) return has("hits") === has("peak-time") ? "the peak check needs --hits or --peak-time, not both" : has("script") ? "" : "the peak check needs script.json";
  return ["hits", "out", "report", "kind", "mood"].every(has) && !has("peak-time") ? "" : "the mix needs --hits, --out, --report, --kind and --mood";
}

/** Like a good planner: s4's second word, or else the first word anywhere that follows the peak rules. */
function pickPeak(script: any, timing: any) {
  for (const scene of ["s4", ...script.scenes.map((s: any) => s.id)]) {
    const n = timing.scenes.find((c: any) => c.id === scene)?.words.length ?? 0;
    for (let at = scene === "s4" ? 1 : 0; at < n; at++) if (!peakPlaceProblems({ scene, at }, script, timing).length) return { scene, at };
  }
  return { scene: "s4", at: 1 };
}

/** One job: the same commands as flat.yml, in the same order. A piece may leave it unfinished (nextRun). */
export async function runJob(w: World, stopAfter?: string): Promise<PieceT> {
  const p = w.piece!, list = stopAfter ? steps.slice(0, steps.findIndex(s => s.name === stopAfter) + 1) : steps;
  for (const needs of ["claude", "voice", "claude", "local", "claude", "voice", "claude", "local", "claude"] as const) {
    if (stopAfter && list.every(s => p.state.steps[s.name])) return p;
    const status = p.state.status;
    await runSteps(p, list, w.deps, needs);
    if (stopAfter && status === "making" && (p.state.status === "ready" || p.state.status === "made")) { p.state.status = "making"; p.save(); return p; }
  }
  return p;
}

/** The next run's job, for a piece the last one left unfinished: a post-only round that starts in a job's last phase needs a step with no login (the cover). */
export async function nextRun(w: World): Promise<PieceT> { beginRun(w.piece!); return runJob(w); }

export { ADVICE, beginRun, disclaimer, fileSha, hashOf, LIMITS, Piece, sentences, sha256, stable, steps };
