/**
 * Commands for Hero Science Diorama Shorts (src/hero/piece.ts). Each runs in its own workflow step, with only the keys that
 * step needs, like src/flat/cli.ts:
 *
 *   plan-pull    the private store: which pieces exist
 *   plan         the subscription login: continues a piece, or picks and checks a topic for one new piece
 *   plan-push    the private store: saves the new piece, and says which piece this run works on
 *   pull         the private store: brings the piece, the scoring kit and the records back
 *   run claude   the subscription login: the words before the film, and the final checks after it
 *   run voice    the voice key, and the private store for its claim and cost records
 *   run local    no keys: takes the film in, and checks the file
 *   save         the private store
 *   give         the private store: hands the piece over to the film's maker. Save after it: it counts the try
 *   film-pull    the private store: for the maker, what it was given, into FILM_DIR
 *   film-push    the private store: for the maker, its six files from FILM_DIR
 *   take         the private store: brings the film into the piece
 *   show-pull    the private store, reading only: the film and its cover, into FILM_DIR
 *   show         Telegram: sends that film to the owner's own chat, to watch before anything is decided
 *   why-pull     the private store, reading only: what the voice's takes and the final checks said, into FILM_DIR. The log gets counts only
 *   why          Telegram: sends that to the owner's own chat as a text file
 *   takes-pull   the private store, reading only: a piece's script and its saved voice takes, into FILM_DIR
 *   takes-show   Telegram: sends the chosen takes (TAKES, up to 4 names) to the owner's own chat, to listen to
 *   refused-pull the private store, reading only: the report a film run (FILM_RUN) left, still packed, into FILM_DIR
 *   refused      Telegram: sends what stopped that film, and the pictures of it, to the owner's own chat. The log gets counts only
 *   finish       GitHub, the private store and Telegram: uploads and queues a piece that passed everything
 *
 * Pieces are saved under their own part of the private store, so a flat space run never picks one up. This log is public:
 * it only prints ids, step names and statuses.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { config, DATA } from "../lib/config.js";
import { HERO_DIORAMA } from "../lib/flat.js";
import { loadItems, type ContentItem } from "../lib/items.js";
import { log } from "../lib/log.js";
import { addDays, localDate } from "../lib/time.js";
import { assertContentDate, assertPieceId } from "../plan/pieceIds.js";
import { coveredPath, type CoveredTopic } from "../plan/planDay.js";
import { CHECKS, publishedVideos, RECENT_VIDEOS, type CheckFile, type RecentForTrust } from "../flat/checks.js";
import { assetSha, deps, modeOf, privateDir } from "../flat/cli.js";
import { voiceClaim, type Deps } from "../flat/make.js";
import { coveredTopics, pickTopic, titleWordsRefused } from "../flat/plan.js";
import { connectedPosting } from "../flat/posting.js";
import { finalizePiece, slotDay, type FinalizeDeps } from "../flat/release.js";
import type { Topic } from "../flat/schema.js";
import { readLedger, saveRecords } from "../flat/score.js";
import { heroQuota, type Mode } from "../flat/settings.js";
import { b2Store, claimOnce, putOnce, fetchKit, keepTakes, recentVideos, restorePiece, savedStates, savePiece, voiceRecordsFor, type Store } from "../flat/store.js";
import { beginRun, loadJson, Pause, Piece, runSteps, saveJson, type State } from "../flat/state.js";
import { unapprovedNames } from "../flat/tools.js";
import { newestReport, refusedReport } from "./refused.js";
import { takeNames } from "./takes.js";
import { FILM_FILES, heroLimits, heroSteps, holdFilm, newHeroPiece, orderFilm, waitsForFilm } from "./piece.js";
import { roomNow } from "../lib/meter.mjs";

const env = process.env;
type Ref = { date: string; piece: string };
const pieces = () => join(privateDir(), "hero");
const run = () => `${env.GITHUB_RUN_ID ?? "local"}-${env.GITHUB_RUN_ATTEMPT ?? "1"}`;
export const heroPosting = connectedPosting(undefined, undefined, HERO_DIORAMA);

/** The same private store, under hero/. */
export function heroStore(s: Store): Store {
  const at = (k: string) => `hero/${k}`;
  return {
    get: k => s.get(at(k)), put: (k, d) => s.put(at(k), d), list: async k => (await s.list(at(k))).map(x => x.slice("hero/".length)),
    download: (k, f) => s.download(at(k), f), upload: (k, f) => s.upload(at(k), f), remove: k => s.remove(at(k)),
  };
}
const store = () => heroStore(b2Store());

function ref(): Ref {
  assertPieceId(env.PIECE_ID); assertContentDate(env.CONTENT_DATE);
  if (env.PIECE_ID[0] !== "S") throw new Error("only Shorts are made in this format");
  return { date: env.CONTENT_DATE, piece: env.PIECE_ID };
}
const open = () => { const { date, piece } = ref(), p = Piece.open(pieces(), date, piece); if (!p.state.hero || p.state.mode !== modeOf(env.FLAT_MODE)) throw new Error("this isn't a hero piece of this kind of run"); return p; };
const voiceStore = () => voiceRecordsFor(join(privateDir(), "voice-records.json"), env.B2_KEY_ID ? store : undefined);
const heroDeps = (p?: Piece): Deps => ({
  ...deps(p), limits: heroLimits, posting: heroPosting, voiceRecords: voiceStore(),
  claimVoice: x => claimOnce(store(), voiceClaim(x), run()), keepTakes: (x, before) => keepTakes(store(), x, Date.now(), before),
});

/** What the owner is told about a piece that waits. The next run goes on with it by itself. */
export const WAITS: Record<string, string> = {
  budget: "it waits because too few AI starts are left for now", claude: "it waits because Claude's usage limit was reached", time: "it waits because the run was out of time",
  film: "its first film didn't work, so it is filmed once more tomorrow",
  tool: "it waits because a tool didn't finish", usage: "it waits because the AI usage controls failed",
};
/** Why a real run may not start: every one of these is the owner's to change (config/channel.json). undefined means it may. */
export function notReady(): string | undefined {
  if (!heroPosting.connected) return "the owner hasn't let the automation approve this format (heroDiorama.automationMayApprove)";
  if (!heroQuota("short")) return "the owner hasn't approved this format, or set how many a day (paused.approvedFormats, heroDiorama.shortPerDay)";
  return undefined;
}

/** New pieces a posting date may start beyond its daily number, when the first ones fail. After that the date stays as it is. */
export const EXTRA_TRIES = 2;
/** Times a day that no topic may pass. After that the next try is tomorrow. */
export const TOPIC_TRIES = 2;
const DAYS_AHEAD = 2, DAYS_KEPT = 5, FIRST_ID = 60, LAST_ID = 89;
const isLive = (i: ContentItem) => i.status === "ready" && i.posts.some(x => !["failed", "held", "skipped"].includes(x.status));

/** What one run works on: a piece that isn't finished, else one new one for the first date with room, else nothing. */
export function planHero(o: { mode: Mode; today: string; states: State[]; items: ContentItem[]; quota: number }): { resume?: Ref; fresh?: Ref } {
  const states = o.states.filter(s => s.mode === o.mode), old = addDays(o.today, -DAYS_KEPT);
  const going = states.filter(s => (s.status === "making" || s.status === "paused" || s.status === "ready") && s.date >= old).sort((a, b) => (a.date + a.piece).localeCompare(b.date + b.piece))[0];
  if (going) return { resume: { date: going.date, piece: going.piece } };
  const free = (date: string): Ref | undefined => {
    const used = new Set([...states.filter(s => s.date === date).map(s => s.piece), ...o.items.filter(i => i.date === date).map(i => String(i.id).split("-")[0])]);
    for (let n = FIRST_ID; n <= LAST_ID; n++) if (!used.has(`S${n}`)) return { date, piece: `S${n}` };
    return undefined;
  };
  if (o.mode === "test") return { fresh: free(addDays(o.today, 1)) };
  for (let n = 0; n <= DAYS_AHEAD; n++) {
    const date = addDays(o.today, n);
    const booked = o.items.filter(i => i.kind === "short" && isLive(i) && i.posts.some(x => slotDay(x.slot) === date)).length;
    if (booked >= o.quota || states.filter(s => s.date === date).length >= o.quota + EXTRA_TRIES) continue;
    return { fresh: free(date) };
  }
  return {};
}

interface PlanFile { states: State[]; flat: State[]; /** runs today in which no topic passed */ none: number; work?: Ref; fresh?: Topic; why?: string }
const planFile = () => join(privateDir(), "hero-plan.json");
const dates = () => Array.from({ length: 21 }, (_, i) => addDays(localDate(config.audience.timezone), i - 15));
const output = (name: string, value: string) => { if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${name}=${value}\n`); };

/** What the maker is given: the piece's file, and the name it goes by there. */
export const GIVEN = [["film-script.json", "script.json"], ["narration.wav", "narration.wav"], ["timing.json", "timing.json"]] as const;
/** The place in the private store where a piece and its film change hands. Nothing here goes through GitHub's artifacts, which anyone signed in can download. */
function handover(way: "in" | "out") { const { date, piece } = ref(); return `handover/${modeOf(env.FLAT_MODE)}/${date}/${piece}/${way}`; }
function filmDir() { if (!env.FILM_DIR) throw new Error("FILM_DIR is missing"); mkdirSync(env.FILM_DIR, { recursive: true }); return env.FILM_DIR; }
/** An older film for this piece is cleared first, so it can never be taken for the new one. */
export async function sendIn(s: Store, p: Piece, to = handover("in"), back = handover("out")) {
  for (const f of FILM_FILES) await s.remove(`${back}/${f}`);
  for (const [own, name] of GIVEN) await s.upload(`${to}/${name}`, p.path(own));
}
/** Whether the film this piece waits for is in, brought from the store if it is there. An order clears the shelf first, so what is on it is the answer to the last order. */
export async function returned(s: Store, p: Piece, from = handover("out")) { return waitsForFilm(p) && !!p.state.hero!.films && (FILM_FILES.every(f => p.has(`film/${f}`)) || await copyFrom(s, from, [...FILM_FILES], p.path("film"))); }
/** Every file or none: a half-sent film is no film. */
export async function copyFrom(s: Store, from: string, files: string[], dir: string): Promise<boolean> {
  mkdirSync(dir, { recursive: true });
  for (const f of files) if (!(await s.download(`${from}/${f}`, join(dir, f)))) { for (const x of files) rmSync(join(dir, x), { force: true }); return false; }
  return true;
}

/** One entry of the voice's private record (python/flat_voice.py note_take, note_finish and note_words). The word entries of a take, or of a finished sound, come just before it. */
interface VoiceNote { take?: string; finished?: string; settled?: boolean; wpm?: number; ok?: boolean; problems?: string[]; differences?: { scene: string; expected: string; heard: string }[] }
/** The voice's own problem codes, by kind. Only these names reach the public log: any other reason is counted as "other". */
const VOICE_KINDS: [RegExp, string][] = [[/^words differ in /, "words differ"], [/^words \d/, "words far off"], [/^medicine name /, "medicine name"], [/^medical term$/, "medical term"],
  [/^(negative|turning word|number or unit) /, "a negative, turning word or number"], [/^the first \d+ words/, "opening words"], [/^the last \d+ words/, "last words"],
  [/^something was heard /, "extra sound heard as words"], [/ s of sound (before|after) /, "extra sound"], [/^the (first|last) heard word lasts /, "a stretched word"], [/^cut off /, "cut off"],
  [/^starts with the sound already on/, "starts clipped"], [/^pitch /, "pitch"], [/^length: /, "pace"]];
/** Why the voice's takes were refused: every reason and word for the owner, and only kinds, numbers and scene ids for the public log. */
export function voiceWhy(notes: VoiceNote[]): { text: string[]; counts: string } {
  const takes = notes.filter(n => typeof n.take === "string"), kinds = new Map<string, number>(), spots = new Map<string, { scene: string; expected: string; heard: Map<string, number>; takes: number }>();
  const text = ["VOICE TAKES"];
  let dropped = 0, settled = 0;
  let words: NonNullable<VoiceNote["differences"]> = [];
  for (const n of notes) {
    if (n.finished) {
      if (n.settled) settled++; else dropped++;
      text.push(`  ${n.finished}: ${n.settled ? "settled" : "refused"} in the finished sound${n.problems?.length ? `; ${n.problems.join("; ")}` : ""}`, ...words.map(w => `    ${w.scene}: the script says "${w.expected}", a part on its own heard "${w.heard}"`));
      words = []; continue;
    }
    if (!n.take) { words.push(...(n.differences ?? [])); continue; }
    text.push(`  ${n.take}: ${n.ok ? "passes" : "refused"}, ${n.wpm ?? 0} words a minute${n.problems?.length ? `; ${n.problems.join("; ")}` : ""}`, ...words.map(w => `    ${w.scene}: the script says "${w.expected}", heard "${w.heard}"`));
    for (const k of new Set((n.problems ?? []).map(x => VOICE_KINDS.find(([r]) => r.test(x))?.[1] ?? "other"))) kinds.set(k, (kinds.get(k) ?? 0) + 1);
    for (const key of new Set(words.map(w => JSON.stringify([w.scene, w.expected])))) {
      const [scene, expected] = JSON.parse(key) as [string, string], at = spots.get(key) ?? { scene, expected, heard: new Map<string, number>(), takes: 0 };
      at.takes++;
      for (const w of words) if (w.scene === scene && w.expected === expected) at.heard.set(w.heard, (at.heard.get(w.heard) ?? 0) + 1);
      spots.set(key, at);
    }
    words = [];
  }
  const often = [...spots.values()].sort((a, b) => b.takes - a.takes), size = (x: string) => x.split(" ").filter(Boolean).length, wpm = takes.map(t => t.wpm ?? 0);
  text.push("", "  Heard differently, most often first:", ...often.map(s => `    ${s.takes} of ${takes.length} takes, ${s.scene}: "${s.expected}" heard as ${[...s.heard].map(([h, n]) => `"${h}" (${n})`).join(", ")}`), "");
  const id = (x: string) => (/^s\d{1,3}$/.test(x) ? x : "a scene");
  return { text, counts: [`voice ${takes.filter(t => t.ok).length} of ${takes.length} takes passed, ${Math.min(...wpm)} to ${Math.max(...wpm)} words a minute`, ...(dropped ? [`finished sounds refused ${dropped}`] : []), ...(settled ? [`settled ${settled}`] : []),
    ...[...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`), ...often.slice(0, 5).map(s => `one place in ${id(s.scene)} in ${s.takes} takes (${size(s.expected)} words, heard as ${s.heard.size} different things)`)].join("; ") };
}

/** What the final checks said about a piece: the whole of it for the owner, and only names and counts for the public log. */
export function whyText(p: Piece): { text: string; counts: string } {
  const s = p.state, out = [`InforMed ${s.date} ${s.piece} (${s.mode}): ${s.status}${s.step ? `, last step ${s.step}` : ""}`, s.reason ? `Why: ${s.reason}` : "", ""], counts: string[] = [];
  for (const name of CHECKS) {
    const f = `check-${name}.json`;
    if (!p.has(f)) { out.push(`${name.toUpperCase()}: not run`, ""); counts.push(`${name} not run`); continue; }
    const c = p.json<CheckFile>(f), n = (x: string) => c.issues.filter(i => i.severity === x).length;
    out.push(`${name.toUpperCase()}: ${c.result}`, ...c.problems.map(x => `  problem: ${x}`), ...c.issues.map(i => `  ${i.severity}-fix (${i.target}) at ${i.line}: ${i.problem}\n    fix: ${i.fix}`), "");
    counts.push(`${name} ${c.result} (must ${n("must")}, should ${n("should")}, tiny ${n("tiny")}, problems ${c.problems.length})`);
  }
  const notes = p.has("logs/voice-words.json") ? p.json<VoiceNote[]>("logs/voice-words.json") : [];
  if (notes.some(n => n.take)) { const v = voiceWhy(notes); out.push(...v.text); counts.push(v.counts); }
  if (s.voiceSwap) {
    const v = p.has("logs/voice-words-before-swap.json") ? voiceWhy(p.json<VoiceNote[]>("logs/voice-words-before-swap.json")).text : [];
    out.push("WORDS CHANGED FOR THE VOICE", ...s.voiceSwap.words.map(w => `  ${w.scene}: "${w.word}", heard as ${w.heard.map(h => `"${h}"`).join(", ")} in ${w.takes} takes`), "", "  Before the change:", ...v);
    counts.push(`${s.voiceSwap.words.length} words changed for the voice`);
  }
  if (s.warnings?.length) out.push("WARNINGS", ...s.warnings.map(x => `  ${x}`), "");
  if (s.notes?.length) out.push("NOTES", ...s.notes.map(x => `  ${x}`), "");
  return { text: out.join("\n"), counts: counts.join("; ") };
}

const commands: Record<string, () => Promise<void>> = {
  "plan-pull": async () => {
    const mode = modeOf(env.FLAT_MODE);
    // the flat space pieces too, so this format never takes a topic flat space is making
    saveJson(planFile(), { none: (await store().list(`none/${mode}/${localDate(config.audience.timezone)}/`)).length, states: await savedStates(store(), mode, dates()), flat: await savedStates(b2Store(), "real", dates()) } satisfies PlanFile);
  },
  plan: async () => {
    const f = loadJson<PlanFile>(planFile()), mode = modeOf(env.FLAT_MODE), off = mode === "real" ? notReady() : undefined;
    // said before any AI is used, so a switched-off format costs nothing
    if (off) { log.warn(`nothing is made: ${off}`); return; }
    const items = loadItems(), work = planHero({ mode, today: localDate(config.audience.timezone), states: f.states, items, quota: heroQuota("short") });
    if (mode === "test" && (work.resume?.date !== "2027-01-02" || work.resume.piece !== "S60" ||
        env.GITHUB_RUN_ATTEMPT !== "1" || Date.now() < Date.parse("2027-01-02T11:10:00Z") || Date.now() >= Date.parse("2027-01-03T11:00:00Z")))
      throw Error("Only the approved saved preview may resume");
    if (work.resume) { f.work = work.resume; saveJson(planFile(), f); log.info(`${work.resume.date} ${work.resume.piece}: continues`); return; }
    if (!work.fresh) { log.info("no date has room"); return; }
    if (f.none >= TOPIC_TRIES) { log.warn("no topic passed today, so the next try is tomorrow"); return; }
    const d = heroDeps(), radarFile = join(DATA, "radar", "latest.json"), names = (texts: string[]) => unapprovedNames(d.exec, texts);
    const radar = existsSync(radarFile) ? (loadJson<{ candidates?: { safety: string }[] }>(radarFile).candidates ?? []).filter(c => c.safety === "ok") : [];
    const covered = coveredTopics(existsSync(coveredPath) ? loadJson<CoveredTopic[]>(coveredPath) : [], items, [...f.states, ...f.flat], Date.now());
    const { topic, reasons } = await pickTopic({ kind: "short", agent: d.agent, supported: d.supported(), radar, covered, limits: heroLimits, names, refusedInTitles: await titleWordsRefused(names) });
    if (!topic) { f.why = reasons.join("; ").slice(0, 2000); saveJson(planFile(), f); log.error("no topic passed the check"); process.exitCode = 1; return; }
    f.work = work.fresh; f.fresh = topic; saveJson(planFile(), f);
    log.info(`${work.fresh.date} ${work.fresh.piece}: new`);
  },
  "plan-push": async () => {
    const f = loadJson<PlanFile>(planFile()), mode = modeOf(env.FLAT_MODE);
    if (f.why) await putOnce(store(), `none/${mode}/${localDate(config.audience.timezone)}/${run()}.json`, { why: f.why });
    if (!f.work) { output("piece", ""); return; }
    assertPieceId(f.work.piece); assertContentDate(f.work.date);
    if (f.fresh) await savePiece(store(), newHeroPiece(pieces(), { ...f.work, mode, topic: f.fresh }), run());
    output("piece", f.work.piece); output("date", f.work.date);
  },
  pull: async () => {
    const { date, piece } = ref(), mode = modeOf(env.FLAT_MODE), s = store();
    if (!(await restorePiece(s, pieces(), mode, date, piece))) throw new Error("this piece was never saved");
    const p = open();
    if (mode === "test" && (date !== "2027-01-02" || piece !== "S60" ||
        p.sha("narration.wav") !== "1b7a31ff3d54150a70a8f7d176bb21381c29d60cd9e70b29ea4c904d5e78274c" ||
        (env.HERO_FIRST === "true" && (p.state.hero?.films !== 1 || p.sha("state.json") !== "b830ebd5b4605769c3b124d633c468f1376ba7e93a9c91a0e3a643e819a1df28"))))
      throw Error("Saved preview changed");
    await voiceStore().copyDays(mode, [date]);
    // one run is several jobs, and each brings the piece back: only the first one counts
    if (env.HERO_FIRST === "true") beginRun(p);
    p.write(RECENT_VIDEOS, { this_format: await recentVideos(s, dates(), p.state), published_by_the_channel: publishedVideos(loadJson(coveredPath)) } satisfies RecentForTrust);
    saveJson(join(privateDir(), "ledger.json"), await readLedger(b2Store()));
    await fetchKit(b2Store(), join(privateDir(), "kit"), env.FLAT_KIT_SHA256);
    await savePiece(s, p, run());
  },
  run: async () => {
    const needs = process.argv[3];
    if (needs !== "claude" && needs !== "voice" && needs !== "local") throw new Error("run needs claude, voice or local");
    const p = open();
    if (p.state.mode === "test" && needs === "voice") return;
    // the film isn't here yet: the piece waits as it is
    if (needs === "local" && waitsForFilm(p) && !p.has("film/final.mp4")) { log.info(`${p.state.piece}: waits for its film`); return; }
    await runSteps(p, heroSteps, heroDeps(p), needs);
    log.info(`${p.state.piece}: ${p.state.status}${p.state.step ? `, last step ${p.state.step}` : ""} (${p.state.calls} Claude calls so far)`);
  },
  save: async () => {
    const p = open();
    await savePiece(store(), p, run());
    // the scores go beside flat space's, so every video is measured against all of the channel's
    await saveRecords(b2Store(), p, Date.now());
  },
  give: async () => {
    const p = open();
    // a film that came back after its run had ended is used: a new one is neither made nor counted
    if (await returned(store(), p)) log.info(`${p.state.piece}: its film is already here`);
    if (holdFilm(p, await roomNow())) { log.info(`${p.state.piece}: ${p.state.reason === "film" ? "its first film failed today, so the next try is tomorrow" : "too few AI starts are left today for a film, so it waits for the next run"}`); output("film", "false"); return; }
    const wait = orderFilm(p); // the next save step keeps its count
    if (wait) { await sendIn(store(), p); log.info(`${p.state.piece}: ready to film`); } else log.info(`${p.state.piece}: no film is needed now`);
    output("film", wait ? "true" : "false");
  },
  "film-pull": async () => {
    const dir = filmDir();
    if (!(await copyFrom(store(), handover("in"), GIVEN.map(([, f]) => f), dir))) throw new Error("nothing was handed over for this piece");
  },
  "film-push": async () => {
    const dir = filmDir(), missing = FILM_FILES.filter(f => !existsSync(join(dir, f)));
    if (missing.length) throw new Error(`the film is missing ${missing.join(", ")}`);
    for (const f of FILM_FILES) await store().upload(`${handover("out")}/${f}`, join(dir, f));
  },
  take: async () => {
    const p = open();
    if (!waitsForFilm(p)) { log.info(`${p.state.piece}: isn't waiting for a film`); return; }
    if (!(await returned(store(), p))) { log.info(`${p.state.piece}: its film isn't here yet`); return; }
    log.info(`${p.state.piece}: the film is in`);
  },
  "show-pull": async () => {
    if (!(await copyFrom(store(), handover("out"), ["final.mp4", "cover.jpg"], filmDir()))) throw new Error("this piece has no film");
  },
  show: async () => {
    const { sendFilm } = await import("../notify/telegram.js"), { date, piece } = ref(), dir = filmDir();
    await sendFilm(join(dir, "final.mp4"), join(dir, "cover.jpg"), `InforMed ${date} ${piece} (${modeOf(env.FLAT_MODE)}): a film to watch. Nothing is booked by this message.`);
    log.info(`${date} ${piece}: sent`);
  },
  "why-pull": async () => {
    const { date, piece } = ref();
    if (!(await restorePiece(store(), pieces(), modeOf(env.FLAT_MODE), date, piece))) throw new Error("this piece was never saved");
    const p = open(), w = whyText(p);
    writeFileSync(join(filmDir(), "checks.txt"), w.text);
    log.info(`${piece}: ${p.state.status}${p.state.step ? `, last step ${p.state.step}` : ""}; ${w.counts}`);
  },
  "takes-pull": async () => {
    const { date, piece } = ref(), dir = filmDir(), s = store(), at = `listen/takes/${date}/${piece}/`;
    if (!(await restorePiece(s, pieces(), modeOf(env.FLAT_MODE), date, piece))) throw new Error("this piece was never saved");
    writeFileSync(join(dir, "script.json"), JSON.stringify(open().json("script.json")));
    const takes = (await s.list(at)).filter(k => /^t\d\d_r\d+_\d+\.wav$/.test(k.slice(at.length)));
    for (const k of takes) await s.download(k, join(dir, "takes", k.slice(at.length)));
    if (!takes.length) throw new Error("this piece has no saved takes");
    log.info(`${piece}: ${takes.length} saved takes`);
  },
  "takes-show": async () => {
    const { sendTake } = await import("../notify/telegram.js"), { date, piece } = ref(), names = takeNames(env.TAKES);
    for (const n of names) await sendTake(join(filmDir(), "takes", `${n}.mp3`), `InforMed-${date}-${piece}-${n}.mp3`, `InforMed ${date} ${piece}: voice take ${n}, to listen to. Nothing is booked by this message.`);
    log.info(`${date} ${piece}: ${names.length} takes sent`);
  },
  why: async () => {
    const { sendText } = await import("../notify/telegram.js"), { date, piece } = ref();
    await sendText(join(filmDir(), "checks.txt"), `InforMed-${date}-${piece}-checks.txt`, `What the final checks said about ${date} ${piece}. Nothing is booked by this message.`);
    log.info(`${date} ${piece}: sent`);
  },
  "refused-pull": async () => {
    const s = store(), key = newestReport(await s.list("maker/"), env.FILM_RUN);
    if (!(await s.download(key, join(filmDir(), "report.tar")))) throw new Error("the report is not there");
    writeFileSync(join(filmDir(), "shelf.txt"), key.split("/")[1]);
    log.info("the film's report is in");
  },
  refused: async () => {
    const { sendPicture, sendText } = await import("../notify/telegram.js"), { date, piece } = ref(), name = `InforMed ${date} ${piece} (${modeOf(env.FLAT_MODE)})`;
    const dir = filmDir(), r = refusedReport(join(dir, "report"), name, `film run ${readFileSync(join(dir, "shelf.txt"), "utf8")} (date, run, attempt)`);
    writeFileSync(join(dir, "refused.txt"), r.text);
    await sendText(join(dir, "refused.txt"), `InforMed-${date}-${piece}-refused.txt`, `${name}: why no film came back. Nothing was booked or posted.`);
    let lost = 0; for (const p of r.pictures) try { await sendPicture(p.file, p.caption); } catch { lost++; } // one that is turned away never holds back the others
    log.info(`${date} ${piece}: sent; ${r.counts}${lost ? `; ${lost} not sent` : ""}`);
    if (lost) process.exitCode = 1;
  },
  finish: async () => {
    const { notify } = await import("../notify/telegram.js"), { esc } = await import("../lib/html.js");
    const { date, piece } = ref(), mode = modeOf(env.FLAT_MODE), s = store();
    if (mode !== "real") throw new Error("this is a test run, so nothing may be released");
    await restorePiece(s, pieces(), mode, date, piece);
    const p = open();
    if (p.state.status === "queued") { log.info(`${date} ${piece}: already queued`); return; }
    let problem: string | undefined;
    if (p.state.status === "paused") problem = `${WAITS[p.state.reason ?? ""] ?? `it waits (${p.state.reason ?? "no reason saved"})`}. A later run goes on with it.`;
    else if (p.state.status !== "ready") problem = p.state.reason ?? (waitsForFilm(p) ? "it has no film yet" : `it stopped at ${p.state.step ?? "the start"}`);
    else {
      const { archiveItem } = await import("../publish/b2.js"), { uploadToRelease } = await import("../publish/storage.js");
      const f: FinalizeDeps = { items: loadItems, assetSha, upload: uploadToRelease, archive: archiveItem };
      try { problem = await finalizePiece(p, heroDeps(p), f, mode); } catch (e) { problem = (e as Error).message; }
      await savePiece(s, p, run());
    }
    const queued = (p.state.status as string) === "queued", warnings = p.state.warnings ?? [];
    log.info(`${date} ${piece}: ${queued ? "queued" : "not queued"}`);
    if (problem || warnings.length) {
      await notify([`InforMed ${date} ${piece} (Hero Science Diorama): ${queued ? "booked" : "NOT booked"}`, ...(problem ? [esc(problem.slice(0, 700))] : []), ...warnings.slice(0, 6).map(w => esc(`For the next video: ${w}`.slice(0, 300)))].join("\n"));
    }
    output("told", "true"); // whatever there was to say has been said, so the workflow's own alert stays quiet
    // a pause goes on by itself in the next run
    if (!queued && p.state.status !== "paused") process.exitCode = 1;
  },
};

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const name = process.argv[2] ?? "", cmd = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!cmd) { log.error("unknown command"); process.exit(1); }
  cmd().catch(e => {
    // an error can hold private text, so only its kind is printed (src/flat/cli.ts does the same)
    log.error(e instanceof Pause ? `Paused: ${e.why}` : `${name} failed (${(e as Error).name})`);
    try { saveJson(join(privateDir(), `error-${name}.json`), { message: (e as Error).message, stack: (e as Error).stack }); } catch { /* nowhere private to save it */ }
    process.exitCode = 1;
  });
}
