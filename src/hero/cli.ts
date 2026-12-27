/**
 * Commands that check and book one finished Hero Science Diorama Short. Each runs in its own workflow step, with only the
 * keys it needs, like src/flat/cli.ts:
 *
 *   prepare      no keys: turns the maker's folder (HERO_IN) into a piece and checks that its files agree
 *   pull         the private store: the scoring kit, the score history and the channel's recent videos
 *   run local    no keys: the listening and file checks
 *   run claude   the subscription login: the fact check, the final checks and the score
 *   finish       GitHub, the private archive and Telegram: uploads and queues a piece that passed everything
 *
 * A piece is never saved to the private store, because the flat space run would pick it up there. A run that stops is
 * simply started again. This log is public, so it only prints ids, step names and statuses.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "../lib/config.js";
import { HERO_DIORAMA } from "../lib/flat.js";
import { loadItems, type ContentItem } from "../lib/items.js";
import { log } from "../lib/log.js";
import { addDays, localDate } from "../lib/time.js";
import { assertContentDate, assertPieceId } from "../plan/pieceIds.js";
import { coveredPath } from "../plan/planDay.js";
import { publishedVideos, RECENT_VIDEOS, type RecentForTrust } from "../flat/checks.js";
import { assetSha, deps, modeOf, privateDir } from "../flat/cli.js";
import type { Deps } from "../flat/make.js";
import { connectedPosting } from "../flat/posting.js";
import { finalizePiece, type FinalizeDeps } from "../flat/release.js";
import { readLedger } from "../flat/score.js";
import { heroQuota } from "../flat/settings.js";
import { b2Store, fetchKit, recentVideos } from "../flat/store.js";
import { beginRun, loadJson, Pause, Piece, runSteps, saveJson } from "../flat/state.js";
import { heroPiece, heroSteps } from "./piece.js";

const env = process.env;
const pieces = () => join(privateDir(), "hero");
export const heroPosting = connectedPosting(undefined, undefined, HERO_DIORAMA);

function ref() {
  assertPieceId(env.PIECE_ID); assertContentDate(env.CONTENT_DATE);
  if (env.PIECE_ID[0] !== "S") throw new Error("only Shorts are made in this format");
  return { date: env.CONTENT_DATE, piece: env.PIECE_ID };
}
const heroDeps = (p: Piece): Deps => ({ ...deps(p), posting: heroPosting });
const open = () => { const { date, piece } = ref(); return Piece.open(pieces(), date, piece); };

/** Why a real run may not start: every one of these is the owner's to change (config/channel.json). undefined means it may. */
export function notReady(items: Pick<ContentItem, "date" | "id">[], o: { date: string; piece: string }): string | undefined {
  if (!heroPosting.connected) return "the owner hasn't let the automation approve this format (heroDiorama.automationMayApprove)";
  if (!heroQuota("short")) return "the owner hasn't approved this format, or set how many a day (paused.approvedFormats, heroDiorama.shortPerDay)";
  if (items.some(i => i.date === o.date && i.id.split("-")[0] === o.piece)) return "this id is already used on this date";
  return undefined;
}

const commands: Record<string, () => Promise<void>> = {
  prepare: async () => {
    const { date, piece } = ref(), mode = modeOf(env.HERO_MODE);
    if (!env.HERO_IN) throw new Error("HERO_IN is missing");
    // said before any AI is used, so a switched-off format costs nothing
    const why = mode === "real" ? notReady(loadItems(), { date, piece }) : undefined;
    if (why) { log.error(`${piece}: not started: ${why}`); process.exitCode = 1; return; }
    const { supported } = await import("../flat/tools.js");
    const p = heroPiece(pieces(), env.HERO_IN, { date, piece, mode, names: supported().names });
    beginRun(p); p.save();
    log.info(`${piece}: the maker's files agree`);
  },
  pull: async () => {
    const store = b2Store(), p = open(), today = localDate(config.audience.timezone), dates = Array.from({ length: 20 }, (_, i) => addDays(today, i - 15));
    p.write(RECENT_VIDEOS, { this_format: await recentVideos(store, dates, p.state), published_by_the_channel: publishedVideos(loadJson(coveredPath)) } satisfies RecentForTrust);
    saveJson(join(privateDir(), "ledger.json"), await readLedger(store));
    await fetchKit(store, join(privateDir(), "kit"), env.FLAT_KIT_SHA256);
  },
  run: async () => {
    const needs = process.argv[3];
    if (needs !== "claude" && needs !== "local") throw new Error("run needs claude or local");
    const p = open();
    await runSteps(p, heroSteps, heroDeps(p), needs);
    log.info(`${p.state.piece}: ${p.state.status}${p.state.step ? `, last step ${p.state.step}` : ""} (${p.state.calls} Claude calls so far)`);
    if (p.state.status === "skipped" || p.state.status === "paused") process.exitCode = 1;
  },
  finish: async () => {
    const { notify } = await import("../notify/telegram.js"), { esc } = await import("../lib/html.js");
    const p = open(), s = p.state, name = `${s.date} ${s.piece}`;
    let problem: string | undefined;
    if (s.status !== "ready") problem = s.reason ?? `it stopped at ${s.step ?? "the start"}`;
    else {
      const { archiveItem } = await import("../publish/b2.js"), { uploadToRelease } = await import("../publish/storage.js");
      const f: FinalizeDeps = { items: loadItems, assetSha, upload: uploadToRelease, archive: archiveItem };
      try { problem = await finalizePiece(p, heroDeps(p), f, modeOf(env.HERO_MODE)); }
      catch (e) { problem = (e as Error).message; }
    }
    const queued = (p.state.status as string) === "queued", warnings = s.warnings ?? [];
    log.info(`${name}: ${queued ? "queued" : "not queued"}`);
    if (problem || warnings.length) {
      await notify([`InforMed ${name} (Hero Science Diorama): ${queued ? "booked" : "NOT booked"}`, ...(problem ? [esc(problem.slice(0, 700))] : []), ...warnings.slice(0, 6).map(w => esc(`For the next video: ${w}`.slice(0, 300)))].join("\n"));
    }
    if (!queued) process.exitCode = 1;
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
