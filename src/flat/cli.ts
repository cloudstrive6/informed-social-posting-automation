/**
 * Commands for .github/workflows/flat.yml. Each one runs in its own workflow step, with only the keys it needs:
 *
 *   plan-pull, plan-push, pull, save   the private store
 *   plan, run claude                   isolated subscription editor credentials
 *   run voice                          Modal, and the private store for the voice's cost guard (no agent runs here)
 *   run local                          no keys
 *   finish                             the private store, GitHub and Telegram (real runs only)
 *   get                                the private store: copies a saved piece to FLAT_DIR so a person can look at it
 *
 * This job's log is public, so it only ever prints ids, step names and statuses. Values come from environment variables
 * (PIECE_ID, CONTENT_DATE and others) and are checked before use.
 */
import { appendFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { localV3 } from "../lib/meter.mjs";
import { claudeCooling } from "../lib/aiBudget.js";
import { config, DATA, ROOT } from "../lib/config.js";
import { readJson } from "../lib/fsx.js";
import { loadItems, type ContentItem } from "../lib/items.js";
import { log } from "../lib/log.js";
import { addDays, localDate } from "../lib/time.js";
import type { Radar } from "../lib/schemas.js";
import { assertContentDate, assertPieceId } from "../plan/pieceIds.js";
import { coveredPath, type CoveredTopic } from "../plan/planDay.js";
import { subscriptionAgent } from "./subscription.js";
import { countedAgent } from "./agent.js";
import { checkSteps, publishedVideos, reaskOld, RECENT_VIDEOS, type RecentForTrust } from "./checks.js";
import { freezeLessons, inheritWork, makeSteps, slotVoiceStops, voiceClaim, type Deps, type FlatStep } from "./make.js";
import { agedOut, continueRetry, endAgedPieces, coveredTopics, DAYS_BACK, finishOnlyRun, lastDayStop, pickTopic, titleWordsRefused, planDates, planWork, slotOf, testResumes, type NoTopic, type Ref } from "./plan.js";
import { connectedPosting } from "./posting.js";
import { finalizePiece, type FinalizeDeps, type FlatItem } from "./release.js";
import { findAlerts, productionOutcome, sendAlerts, type SlotStop } from "./report.js";
import { activeLessons, readLedger, saveRecords, scoreSteps, type LessonFile } from "./score.js";
import { claimNarration } from "./long-voice-budget.js";
import { cinematicRehearsal, LIMITS, type Mode, type VideoKind } from "./settings.js";
import { beginRun, nextStep, fileSha, loadJson, Pause, Piece, runSteps, saveJson, skipPiece, type State } from "./state.js";
import { oldFixRound, resumeOldFix } from "./kept.js";
import { b2Store, bringBackFinished, fetchKit, keepTakes, openKit, planningHolds, putOnce, readAll, recentShots, recentVideos, recordHold, restorePiece, savedStates, savePiece, voiceRecordsFor, type Store } from "./store.js";
import { exec, supported, peakCheckReady, unapprovedNames } from "./tools.js";

/** Every step, in order. */
export const steps: FlatStep[] = [...makeSteps, ...checkSteps, ...scoreSteps];

const env = process.env;

/**
 * The link to the posting check (src/flat/posting.ts), connected for the launch (2026-12-08). It counts as connected
 * only while the owner's switch config.flatSpace.automationMayApprove is true; otherwise real runs make nothing.
 */
export const posting = connectedPosting();

/** Only "real" can ever be released. Anything else is a test. */
export const modeOf = (v: string | undefined): Mode => (v === "real" ? "real" : "test");

/** The private folder. It must be outside the repo, so nothing in it can be committed, cached or uploaded. */
export function privateDir(v = env.FLAT_DIR): string {
  if (!v || !isAbsolute(v)) throw new Error("FLAT_DIR must be a full path outside the repo");
  const dir = resolve(v), inside = relative(ROOT, dir);
  if (!inside || (!inside.startsWith("..") && !isAbsolute(inside))) throw new Error("FLAT_DIR must be a full path outside the repo");
  return dir;
}

const pieces = () => join(privateDir(), "pieces");
const run = () => `${env.GITHUB_RUN_ID ?? "0"}-${env.GITHUB_RUN_ATTEMPT ?? "1"}`;

function pieceRef(): Ref {
  assertPieceId(env.PIECE_ID); assertContentDate(env.CONTENT_DATE);
  return { date: env.CONTENT_DATE, piece: env.PIECE_ID };
}
function openPiece(): Piece {
  const { date, piece } = pieceRef(), p = Piece.open(pieces(), date, piece);
  if (p.state.mode !== modeOf(env.FLAT_MODE)) throw new Error("this piece is for another kind of run");
  return p;
}

/** The voice's cost records: the store in a step with its keys, else the copy that pull or plan-pull made (store.ts). */
const voiceStore = () => voiceRecordsFor(join(privateDir(), "voice-records.json"), env.B2_KEY_ID ? () => b2Store() : undefined);

export function deps(p?: Piece): Deps {
  const agent = subscriptionAgent(env);
  return {
    // FLAT_DEADLINE is the job's stop time in seconds. If it's missing, no step can start.
    now: () => Date.now(), deadline: Number(env.FLAT_DEADLINE ?? 0) * 1000, limits: LIMITS, exec, posting, supported: () => supported(),
    agent: p ? countedAgent(agent, p, LIMITS.calls[p.state.kind]) : agent,
    kit: () => openKit(join(privateDir(), "kit"), env.FLAT_KIT_SHA256),
    ledger: () => loadJson<object[]>(join(privateDir(), "ledger.json")),
    claimVoice: piece => claimNarration(b2Store(), piece.state.kind, voiceClaim(piece), run()),
    peakCheckReady: () => peakCheckReady(),
    voiceRecords: voiceStore(),
    keepTakes: (p, before) => keepTakes(b2Store(), p, Date.now(), before),
  };
}

/** Dates a piece could still be unfinished for, from two weeks ago to a few days ahead. */
const dates = () => Array.from({ length: DAYS_BACK + 5 }, (_, i) => addDays(localDate(config.audience.timezone), i - DAYS_BACK));

const noneFor = async (store: Store) => (await readAll<NoTopic>(store, "none/")).filter(n => dates().includes(n.date));

/** A name a topic needed that the voice isn't approved for yet. The owner listens to these in a batch. */
interface WaitingName { name: string; date: string; piece: string }
interface PlanFile { holds?: Ref[]; waitFor?: Ref[]; states: State[]; none: NoTopic[]; made: (Ref & { from?: Ref })[]; failed: NoTopic[]; pieces: Ref[]; waiting?: WaitingName[]; slotStops?: SlotStop[]; /** paused pieces that age out with no make job this run (agedOut) */ aged?: Ref[] }
const planFile = () => join(privateDir(), "plan.json");

const commands: Record<string, () => Promise<void>> = {
  // read-only, before a test dispatch: the saved test pieces it would continue first, of any kind (plan.ts testResumes).
  // It reads the private store, so it needs the store keys; it writes nothing
  "test-pieces": async () => {
    console.log(JSON.stringify(testResumes(await savedStates(b2Store(), "test", dates())), null, 1));
  },
  "plan-pull": async () => {
    const store = b2Store();
    saveJson(planFile(), { holds: await planningHolds(store, modeOf(env.FLAT_MODE), dates()), states: await savedStates(store, modeOf(env.FLAT_MODE), dates()), none: await noneFor(store), made: [], failed: [], pieces: [], waiting: [] } satisfies PlanFile);
    // the plan step has no store keys: it checks each slot's paid voice limit against this copy (one day more, for midnight)
    await voiceStore().copyDays(modeOf(env.FLAT_MODE), planDates(Date.now(), LIMITS.planDays + 1));
  },

  plan: async () => {
    const f = loadJson<PlanFile>(planFile()), mode = modeOf(env.FLAT_MODE), now = Date.now(), items = loadItems();
    const testKind: VideoKind | undefined = mode === "test" ? (env.TEST_KIND === "long" ? "long" : "short") : undefined;
    if (env.FLAT_V3_TEST === "1") {
      await resumeVerifiedL98(f, mode, testKind);
      saveJson(planFile(), f);
      log.info("Resuming the approved L98 test topic only");
      return;
    }
    // until the posting check is connected, real runs make nothing: it couldn't be released, and would waste Claude usage
    const off = mode === "real" && !posting.connected;
    const finishOnly = finishOnlyRun();
    if (finishOnly) log.info("finish-only run: no topics or new pieces; only saved pieces with a paid voice and a finished video");
    const work = off ? { resume: [], fresh: [] } : planWork({ mode, now, states: f.states, none: f.none, items, testKind, finishOnly, holds: f.holds ?? [] });
    if (off) log.warn("the posting check isn't connected, so this real run makes nothing");
    if (work.waitFor?.length) f.waitFor = work.waitFor;
    if (work.waitFor?.length) log.info(`${work.waitFor.length} finished piece(s) continue first, so this run plans no new pieces; new topics wait for the next run`);
    f.pieces = [...work.resume];
    for (const g of work.givenUp ?? []) log.warn(`${g.date} ${g.piece}: gave up, two skipped pieces failed at the same step (${g.gate}). No more AI for this slot today.`);
    // a piece whose slot can't pay for another voice gets no topic or writer call. It's saved as skipped with the slot's
    // latest topic, so the planner stops the slot for the day and the report says why (not a fault, not a retry)
    const stops = await slotVoiceStops(work.fresh, f.states, mode, voiceStore());
    for (const s of stops) {
      log.warn(`${s.date} ${slotOf(s.piece)}: ${s.why}`);
      // plan-push saves every stop, so the report says why the slot is empty even when no piece could be saved for it
      f.slotStops = [...(f.slotStops ?? []), { date: s.date, piece: s.piece, kind: s.kind, why: s.why }];
      if (!s.topic) continue;
      skipPiece(Piece.create(pieces(), { date: s.date, piece: s.piece, kind: s.kind, mode, topic: s.topic }), `voice: ${s.why}`);
      f.made.push({ date: s.date, piece: s.piece });
    }
    work.fresh = work.fresh.filter(x => !stops.some(s => s.date === x.date && s.piece === x.piece));
    // a replacement that starts from the skipped attempt's approved script keeps its topic: no topic call (2026-12-15).
    // plan-push copies the script, fact check and voice from the private store. After the voice's finished narration
    // failed, it keeps only the approved topic and topic check, and writes a fresh script (the owner, 2026-12-15).
    const fresh = work.fresh.filter(x => !x.from);
    for (const x of work.fresh.filter(x => x.from)) {
      const src = f.states.find(s => s.date === x.from!.date && s.piece === x.from!.piece);
      // the same slot's own attempt only: same date, kind and mode, never reused before (planWork checked its window)
      if (!src || src.date !== x.date || src.kind !== x.kind || src.mode !== mode || src.reusedFrom) { fresh.push({ date: x.date, piece: x.piece, kind: x.kind }); continue; }
      const p = Piece.create(pieces(), { date: x.date, piece: x.piece, kind: x.kind, mode, topic: structuredClone(src.topic) });
      // marked from the start, whatever plan-push then manages to copy: the topic is the same, so the two never both book
      // (planWork). inheritWork marks it "work" once the script is copied
      p.state.reusedFrom = { date: src.date, piece: src.piece, keeps: "topic" }; p.save();
      if (x.keep === "topic") {
        log.info(`${x.date} ${x.piece}: keeps ${src.piece}'s approved topic and writes a fresh script`);
        f.made.push({ date: x.date, piece: x.piece });
      } else f.made.push({ date: x.date, piece: x.piece, from: x.from });
      f.pieces.push({ date: x.date, piece: x.piece });
    }
    // While the private backup is held too, planning new topics only fails: skip the model call (saved pieces still continue)
    const held = fresh.length ? await claudeCooling() : undefined;
    if (held?.kind === "held") log.warn(`Topic planning skipped: Claude and the private backup are cooling down until ${new Date(held.until).toISOString()}.`);
    if (fresh.length && held?.kind !== "held") {
      const d = deps(), kit = d.supported();
      const radar = readJson<Radar>(join(DATA, "radar", "latest.json"), { summary: "", candidates: [] }).candidates.filter(c => c.safety === "ok");
      const covered = coveredTopics(readJson<CoveredTopic[]>(coveredPath, []), items, f.states, now);
      const names = (texts: string[]) => unapprovedNames(exec, texts), refusedInTitles = await titleWordsRefused(names);
      for (const x of fresh) {
        const result = await pickTopic({ kind: x.kind, agent: d.agent, supported: kit, radar, covered, limits: LIMITS, names, refusedInTitles })
          .catch((e: unknown) => {
            if (!(e instanceof Pause) || e.why === "time" || e.why === "usage" || (e.why !== "budget" && !f.pieces.length)) throw e;
            log.warn("Topic planning paused. Unused slots remain available and saved work can continue.");
            return undefined;
          });
        if (!result) break;
        const { topic, reasons, waiting } = result;
        f.waiting = [...(f.waiting ?? []), ...waiting.map(name => ({ name, date: x.date, piece: x.piece }))];
        if (!topic) { f.failed.push({ date: x.date, piece: x.piece, reason: reasons.join("; ").slice(0, 500), privateReasons: reasons }); continue; }
        covered.push(`${topic.topic} ${topic.working_title}`);
        Piece.create(pieces(), { ...x, mode, topic });
        f.made.push({ date: x.date, piece: x.piece }); f.pieces.push({ date: x.date, piece: x.piece });
      }
    }
    // a paused piece on its last day that gets no make job here is ended by plan-push, named, so none ages out unseen
    const aged = agedOut(f.states.filter(s => s.mode === mode), f.pieces, now);
    if (aged.length) f.aged = aged;
    saveJson(planFile(), f);
    log.info(`${work.resume.length} to continue, ${f.made.length} new, ${f.failed.length} without a topic`);
    if (!work.resume.length && !work.fresh.length && !f.failed.length) {
      log.info(`no slots open in the next ${LIMITS.planDays} days (used pieces, none records, ready posts, or weekly long limit)`);
    }
  },

  "plan-push": async () => {
    const store = b2Store(), f = loadJson<PlanFile>(planFile());
    for (const r of f.made) {
      const p = Piece.open(pieces(), r.date, r.piece);
      if (r.from) {
        // never stops the plan: without the saved work, the piece writes its own script for the same approved topic
        try {
          const kept = (await restorePiece(store, pieces(), modeOf(env.FLAT_MODE), r.from.date, r.from.piece)) ? inheritWork(Piece.open(pieces(), r.from.date, r.from.piece), p, makeSteps, deps(p)) : [];
          log.info(`${r.date} ${r.piece}: starts from ${r.from.piece}'s approved work (${kept.join(", ") || "none was reusable, so it writes its own script"})`);
        } catch (e) { log.warn(`${r.date} ${r.piece}: ${r.from.piece}'s saved work couldn't be read (${(e as Error).name}), so it writes its own script`); }
      }
      await savePiece(store, p, run());
    }
    // never stops the plan: a piece that can't be read is left for the next run, which tries again (plan.ts endAgedPieces)
    await endAgedPieces(f.aged ?? [], {
      restore: r => restorePiece(store, pieces(), modeOf(env.FLAT_MODE), r.date, r.piece), open: r => Piece.open(pieces(), r.date, r.piece),
      save: async p => { await savePiece(store, p, run()); await saveRecords(store, p, Date.now()); }, warn: m => log.warn(m),
    }, Date.now());
    // each run a finished piece held planning is counted, so it holds it for at most HOLD_RUNS runs (plan.ts)
    if (modeOf(env.FLAT_MODE) === "real") for (const r of f.waitFor ?? []) await recordHold(store, "real", r, run());
    if (modeOf(env.FLAT_MODE) === "real") for (const n of f.failed) await putOnce(store, `none/${n.date}-${n.piece}.json`, n);
    // names waiting for the owner's ear, one file each, kept from the first time a topic needed it. Never logged.
    if (modeOf(env.FLAT_MODE) === "real") for (const s of f.slotStops ?? []) await putOnce(store, `voice-slot-stops/${s.date}-${slotOf(s.piece)}.json`, s);
    for (const w of f.waiting ?? []) if (/^[a-z][a-z0-9-]{1,40}$/.test(w.name)) await putOnce(store, `names-waiting/${w.name}.json`, { ...w, mode: modeOf(env.FLAT_MODE) });
    if (env.FLAT_V3_TEST === "1" && (modeOf(env.FLAT_MODE) !== "test" || f.pieces.length !== 1 || f.pieces[0].piece !== "L98" || f.pieces[0].date !== "2027-01-03"))
      throw Error("Invalid L98 rehearsal. The rehearsal did not pass.");
    emitPieces(f.pieces);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `rejected=${f.failed.length}\n`);
    // the slots this plan stopped at their voice limit, so the run's outcome counts them (they're never in the job list)
    const stopped = (f.slotStops ?? []).map(({ date, piece }) => { assertContentDate(date); assertPieceId(piece); return { date, piece }; });
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `stopped=${JSON.stringify(stopped)}\n`);
  },

  pull: async () => {
    const store = b2Store(), { date, piece } = pieceRef(), mode = modeOf(env.FLAT_MODE);
    if (!(await restorePiece(store, pieces(), mode, date, piece))) throw new Error("this piece was never saved");
    // a fix round from older code worked on the finished set in place: its last finished set comes back first (kept.ts)
    const old = openPiece();
    if (env.FLAT_V3_TEST === "1" && (mode !== "test" || date !== "2027-01-03" || piece !== "L98" ||
      old.sha("state.json") !== "165361030aaf6712ae23cfd2aa38a3045da374b71b5d954b0fa25a048d5e33a0"))
      throw Error("L98 checkpoint changed. No rehearsal may start.");
    if (env.FLAT_V3_TEST === "1") {
      if (old.state.status !== "skipped" || old.state.step !== "script" || old.state.kind !== "long" ||
          old.sha("script/8bb1a3e6a432/draft-0/try-2.json") !== "51646f9526f4ea87f9e5f79f7db00fbd21dd07e7208201318ae71c3994cd03ff" ||
          old.has("narration.wav") || old.has("facts.json") || Object.keys(old.state.steps).length ||
          old.state.starts.script !== 3 || old.state.starts.script >= LIMITS.starts || old.state.total >= LIMITS.steps)
        throw Error("Expected only the known, unvoiced test draft");
      if (!String(old.state.reason).startsWith("script: after 2 fixes: advice-time s79:") || old.state.runs !== 3 || old.state.total !== 3) throw Error("Wrong checkpoint");
      if (old.sha("script/8bb1a3e6a432/draft-1/try-1.json") !== "7d8f9833d79469ff0ba59801117308d6135726bbc78bd30c7ac34bdd1ca72418") throw Error("Wrong revised draft");
      if (old.sha("script/8bb1a3e6a432/draft-2/try-2.json") !== "6507d6d73cbf4557a82a3495d09ead8cf92e49e3467ce5de4ee5f92d14347a77") throw Error("Scene repair draft changed");
      if (old.sha("script/8bb1a3e6a432/draft-4/try-2.json") !== "ce169c65b4db8279b763a0ba8176622100a953ed1ca919eca1f59e6d7c7b0e35") throw Error("Last draft changed");
      old.state.status = "making";
      old.save();
    }
    if (oldFixRound(old)) {
      // a saved file that can't be read stops this piece, named, once: never a throw on every run (review 7)
      const how = await bringBackFinished(store, pieces(), mode, date, piece), back = how === "back";
      // its picture and post fixes go on, on a kept copy of that set; its script fixes stand as they are
      const goes = back && resumeOldFix(openPiece(), old.state.fix);
      log.warn(`${piece}: a fix round from older code changed its finished set; ${back ? `the last finished set is back${goes ? ", and its picture and post fixes go on" : ""}` : how === "stopped" ? "a saved file couldn't be read, so it stops" : "no whole finished set was saved, so it goes on as it is"}`);
    }
    const p = openPiece();
    // the steps without the store's keys (the final checks) read the voice's cost records from this copy
    await voiceStore().copyDays(mode, [date]);
    continueRetry(p);
    beginRun(p);
    const lessons = await readAll<Parameters<typeof activeLessons>[0][number]>(store, "lessons/");
    saveJson(join(privateDir(), "lessons.json"), activeLessons(lessons, await readAll(store, "results/")));
    freezeLessons(p, privateDir());
    // the kit always checks that no background becomes fixed across videos, so the history must be read: an empty list
    // only means there are no finished videos yet. A problem reading it stops this run, and the next run tries again.
    if (!p.has("recent-in.json")) p.write("recent-in.json", await recentShots(store, dates()));
    // the trust check compares the video with the channel's recent ones. Read afresh on every run, never kept from a saved
    // copy: a piece moved to another slot by hand brings its old files. A problem reading either list stops this run
    p.write(RECENT_VIDEOS, { this_format: await recentVideos(store, dates(), p.state), published_by_the_channel: publishedVideos(loadJson(coveredPath)) } satisfies RecentForTrust);
    saveJson(join(privateDir(), "ledger.json"), await readLedger(store));
    await fetchKit(store, join(privateDir(), "kit"), env.FLAT_KIT_SHA256);
    await savePiece(store, p, run()); // so this run counts, even if its runner is lost
  },

  "verify-cinematic": async () => {
    const p = openPiece(), d = deps(p);
    if (!cinematicRehearsal(p.state) || p.state.status !== "made" || nextStep(p, steps, d))
      throw Error("No complete V3 rehearsal with intact production checks");
    const kit = p.json<{ ok: boolean; cinematic?: { renderer: string; eligible: number }; sha256: string }>("kit.json");
    if (!kit.ok || kit.cinematic?.renderer !== "v3" || !(kit.cinematic.eligible > 0) || kit.sha256 !== p.sha("silent.mp4"))
      throw Error("V3 renderer evidence is missing");
    const { mkdtempSync } = await import("node:fs");
    const { verifyStoredFile } = await import("./cinematic-readback.js");
    const dir = mkdtempSync(join(privateDir(), "readback-")), store = b2Store();
    for (const [i, name] of [p.video, p.cover, "facts.json", "timing.json", "kit.json"].entries())
      await verifyStoredFile(store, p.sha(name), join(dir, String(i)));
    log.info("Private V3 test completed with matching stored files. No release or scheduling permission.");
  },

  cinematic: async () => {
    const { cinematicInput } = await import("./cinematic.js");
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync } = await import("node:fs");
    const p = openPiece(), d = deps(p);
    if (process.argv.includes("--generate")) {
      if (p.state.mode !== "test" || p.state.kind !== "long" || p.state.status !== "making" || p.state.steps.voice)
        throw Error("Expected a test long-form topic before narration");
      // Use the normal research, writer and fact-checker. runSteps stops at the voice boundary.
      await runSteps(p, steps, d, "claude");
      if (p.state.status !== "making") throw Error("No clean script checkpoint for this review");
    }
    const input = cinematicInput(p, d);
    const out = mkdtempSync(join(privateDir(), "review-"));
    execFileSync(process.execPath, [join(ROOT, "style-tests/experiments/generated.mjs"), out, process.argv[3] === "sample" ? "sample" : "full"], {
      input: JSON.stringify(input), stdio: ["pipe", "inherit", "inherit"], timeout: 18000000,
      env: { PATH: env.PATH, SystemRoot: env.SystemRoot, HOME: env.HOME, USERPROFILE: env.USERPROFILE, TEMP: env.TEMP, TMP: env.TMP, THREE_BUILD: env.THREE_BUILD },
    });
  },

  run: async () => {
    const needs = process.argv[3];
    if (needs !== "claude" && needs !== "voice" && needs !== "local") throw new Error("run needs claude, voice or local");
    const p = openPiece();
    const d = deps(p);
    if (needs === "claude") reaskOld(p, d, steps);
    await runSteps(p, steps, d, needs);
    log.info(`${p.state.piece}: ${p.state.status}${p.state.step ? `, last step ${p.state.step}` : ""} (${p.state.calls} Claude calls so far)`);
  },

  save: async () => {
    const store = b2Store(), p = openPiece();
    // a piece still paused on its last day in the planning window would age out unseen: it ends here, named (review 10)
    const end = lastDayStop(p.state, Date.now());
    if (end) { log.warn(`${p.state.piece}: ${end}`); skipPiece(p, end); }
    await savePiece(store, p, run());
    await saveRecords(store, p, Date.now());
  },

  get: async () => {
    const { date, piece } = pieceRef();
    if (!(await restorePiece(b2Store(), pieces(), modeOf(env.FLAT_MODE), date, piece))) throw new Error("this piece was never saved");
  },

  /** Real runs only: finalize every ready piece, one at a time, and then send the alerts. */
  finish: async () => {
    if (modeOf(env.FLAT_MODE) !== "real") throw new Error("this is a test run, so nothing may be released");
    const store = b2Store(), d = deps(), problems: { piece: string; problem: string }[] = [], lessons: { piece: string; file: LessonFile }[] = [];
    const queued: ContentItem[] = [], items = () => [...loadItems(), ...queued];
    const { archiveItem } = await import("../publish/b2.js");
    const { uploadToRelease } = await import("../publish/storage.js");
    const { notify } = await import("../notify/telegram.js");
    const f: FinalizeDeps = { items, assetSha, upload: uploadToRelease, archive: archiveItem };
    for (const s of (await savedStates(store, "real", dates())).filter(x => x.status === "ready")) {
      const name = `${s.date}-${s.piece}`;
      try {
        await restorePiece(store, pieces(), "real", s.date, s.piece);
        const p = Piece.open(pieces(), s.date, s.piece);
        const remember = { ...d.posting, queue: async (item: FlatItem, covered: object) => { const r = await d.posting.queue(item, covered); queued.push(item); return r; } };
        const problem = await finalizePiece(p, { ...d, posting: remember }, f, env.FLAT_MODE);
        if (problem) problems.push({ piece: name, problem });
        if (p.has("lessons-out.json")) lessons.push({ piece: name, file: p.json("lessons-out.json") });
        await savePiece(store, p, run());
      } catch (e) { problems.push({ piece: name, problem: (e as Error).message.slice(0, 600) }); }
      log.info(`${name}: ${problems.some(x => x.piece === name) ? "not finished" : "finished"}`);
    }
    const states = await savedStates(store, "real", dates());
    // a failed read of the saved slot stops never fails this step (the posts are booked above): the report says so instead
    const { stops: slotStops, warning } = await slotStopsFor(store, new Set(dates()));
    if (warning) { log.warn(warning); if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, warning + "\n"); }
    const alerts = findAlerts({ states, none: await noneFor(store), items: items(), finalize: problems, lessons, now: Date.now(), slotStops, warnings: warning ? [warning] : [] });
    log.info(`${await sendAlerts(store, alerts, notify, Date.now())} alerts sent`);
    // Always finalize and alert, even after a failed plan. Never credit older work to this run.
    if (env.FLAT_PLAN_RESULT !== "success") {
      log.error("No successful plan for this run");
      process.exitCode = 1;
      return;
    }
    const result = productionOutcome(JSON.parse(env.FLAT_PLANNED ?? ""), Number(env.FLAT_REJECTED || "invalid"), states, JSON.parse(env.FLAT_STOPPED || "[]"));
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, result.message + "\n");
    if (result.level === "error") { log.error(result.message); process.exitCode = 1; }
    else if (result.level === "warn") log.warn(result.message);
    else log.info(result.message);
  },
};

/**
 * The job list for GitHub. Code made every id and date, and both are checked again here. Long videos go first: they take
 * the longest, and the release waits for every job, so starting them first ends the run sooner.
 */
/** The saved slot stops (plan-push) for these dates. A failed read gives a warning for the report, never a thrown error. */
export async function slotStopsFor(store: Store, days: Set<string>): Promise<{ stops: SlotStop[]; warning?: string }> {
  try { return { stops: (await readAll<SlotStop>(store, "voice-slot-stops/")).filter(s => days.has(s.date)) }; }
  catch (e) { return { stops: [], warning: `The saved voice-limit stops couldn't be read (${(e as Error).name}), so a slot stopped at its paid voice limit may have no line in this report. Nothing else in the finish step was affected.` }; }
}

export function emitPieces(list: Ref[], out = env.GITHUB_OUTPUT) {
  for (const r of list) { assertPieceId(r.piece); assertContentDate(r.date); if (r.piece[0] === "C") throw new Error("carousels aren't made here"); }
  const order = [...list.filter(r => r.piece[0] === "L"), ...list.filter(r => r.piece[0] !== "L")];
  const line = `pieces=${JSON.stringify(order.map(({ date, piece }) => ({ date, piece })))}\n`;
  if (out) appendFileSync(out, line); else log.info(line.trim());
}

/** SHA-256 of a file on the public release, downloaded again each time. undefined means it isn't there. */
export async function assetSha(tag: string, name: string): Promise<string | undefined> {
  const { run: gh } = await import("../media/exec.js");
  const repo = env.GITHUB_REPOSITORY;
  if (!repo) throw new Error("GITHUB_REPOSITORY is missing");
  let list: string;
  try { list = await gh("gh", ["release", "view", tag, "--repo", repo, "--json", "assets", "--jq", ".assets[].name"], { quiet: true }); }
  catch (e) { if (/release not found/i.test((e as Error).message)) return undefined; throw e; } // any other error stops finalize
  if (!list.split("\n").map(x => x.trim()).includes(name)) return undefined;
  const dir = join(privateDir(), "assets");
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  await gh("gh", ["release", "download", tag, "--repo", repo, "--pattern", name, "--dir", dir], { quiet: true });
  const sha = fileSha(join(dir, name));
  rmSync(dir, { recursive: true, force: true });
  if (!sha) throw new Error("the uploaded file couldn't be read back");
  return sha;
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const name = process.argv[2] ?? "";
  const cmd = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!cmd) { log.error("unknown command"); process.exit(1); }
  cmd().catch(e => {
    // an error can hold private text, so only its kind is printed. The details are in the piece's private folder.
    if (e instanceof Pause) log.error(e.why === "claude" ? "Paused at Claude usage limit" : e.why === "budget" ? "Paused by AI usage controls" : e.why === "usage" ? "Stopped: the AI usage controls failed (a fault, not a wait)" : "Paused at job deadline");
    else log.error(`${name} failed (${(e as Error).name})`);
    try { saveJson(join(privateDir(), `error-${name}.json`), { message: (e as Error).message, stack: (e as Error).stack }); } catch { /* nowhere private to save it */ }
    process.exitCode = 1;
  });
}

async function resumeVerifiedL98(f: PlanFile, mode: Mode, testKind?: VideoKind) {
  const saved = f.states.find(s => s.piece === "L98" && s.date === "2027-01-03");
  if (!localV3(env) || mode !== "test" || testKind !== "long" || !saved || saved.mode !== "test" ||
      saved.status !== "skipped" || saved.kind !== "long" || saved.step !== "script" || !saved.topic ||
      saved.starts.script !== 3 || saved.total >= LIMITS.steps || Object.keys(saved.steps).length || (await claudeCooling())?.until !== 1799002800000)
    throw Error("Expected the authorized L98 script checkpoint and active quota receipt");
  f.pieces = [{ date: saved.date, piece: saved.piece }];
}
