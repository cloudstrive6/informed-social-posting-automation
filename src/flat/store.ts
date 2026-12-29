/**
 * The private store: one folder in InforMed's private B2 bucket. It's the only place private files are kept between
 * jobs, because GitHub's artifacts, caches, releases and logs are public.
 *
 * Nothing in it is ever changed. Every save has its own name, so two jobs can't overwrite each other's work:
 * - blobs/<sha256>: a file, stored once under its own hash
 * - pieces/<real|test>/<date>/<piece>/<time>-<run>.json: a saved piece. It's a list of files and their hashes, saved
 *   after those files, so a save that was cut off doesn't count. The newest one is used.
 * - claims/: one-time claims, saved before a voice is paid for
 * - voice/: what each paid voice run cost, or that it stopped for good
 * - ledger/<file hash>.json: one video's score, and lessons/, results/, reports/ and alerts/
 * - kit/<sha256>/: the scoring kit. Its list of files must match the hash that flat.yml pins.
 */
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assertContentDate, assertPieceId } from "../plan/pieceIds.js";
import type { Mode } from "./settings.js";
import type { Draft, PostText, Shots } from "./schema.js";
import { fileSha, loadJson, Piece, saveJson, sha256, skipPiece, stable, type State } from "./state.js";

export interface Store {
  /** undefined means it isn't there. Any other problem throws. */
  get(key: string): Promise<Buffer | undefined>;
  put(key: string, data: Buffer): Promise<void>;
  list(prefix: string): Promise<string[]>;
  download(key: string, file: string): Promise<boolean>;
  upload(key: string, file: string): Promise<void>;
  remove(key: string): Promise<void>;
}

const SAFE_KEY = /^[a-z0-9][a-zA-Z0-9._-]*(\/[a-zA-Z0-9][a-zA-Z0-9._-]*)*\/?$/;
export function assertKey(key: string) {
  if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error("unsafe storage key");
}

const missing = (e: unknown) => ["NoSuchKey", "NotFound"].includes((e as { name?: string }).name ?? "");

/** The real store. `private/flat/` in the private bucket, apart from the archive and the posting tokens. */
export function b2Store(env: NodeJS.ProcessEnv = process.env): Store {
  const need = (k: string) => { if (!env[k]) throw new Error(`${k} is missing`); return env[k]!; };
  const region = env.B2_REGION || "us-west-004", Bucket = env.B2_BUCKET || "informed-lab-media";
  const s3 = new S3Client({
    region, endpoint: env.B2_ENDPOINT || `https://s3.${region}.backblazeb2.com`, forcePathStyle: true,
    credentials: { accessKeyId: need("B2_KEY_ID"), secretAccessKey: need("B2_APPLICATION_KEY") },
  });
  const full = (key: string) => { assertKey(key); return `private/flat/${key}`; };
  return {
    async get(key) {
      try { return Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket, Key: full(key) }))).Body!.transformToByteArray()); }
      catch (e) { if (missing(e)) return undefined; throw e; }
    },
    async put(key, data) { await s3.send(new PutObjectCommand({ Bucket, Key: full(key), Body: data })); },
    async list(prefix) {
      const out: string[] = [], start = full(prefix);
      for (let token: string | undefined; ;) {
        const r = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: start, ContinuationToken: token }));
        out.push(...(r.Contents ?? []).map(c => c.Key!.slice("private/flat/".length)));
        if (!r.IsTruncated) return out.sort();
        token = r.NextContinuationToken;
        if (!token) throw new Error("the private store's list was cut off");
      }
    },
    async download(key, file) {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket, Key: full(key) }));
        mkdirSync(dirname(file), { recursive: true });
        await pipeline(r.Body as Readable, createWriteStream(file));
        return true;
      } catch (e) { if (missing(e)) return false; throw e; }
    },
    async upload(key, file) {
      await new Upload({ client: s3, queueSize: 4, partSize: 16 * 1024 * 1024, params: { Bucket, Key: full(key), Body: createReadStream(file) } }).done();
    },
    async remove(key) { await s3.send(new DeleteObjectCommand({ Bucket, Key: full(key) })); },
  };
}

// ---------- every paid take, kept for the owner's ear ----------

/** How long each take's WAV is kept in the private store (voice team, 2026-12-10). */
export const TAKES_DAYS = 14;

/**
 * Every paid take's WAV, as the voice wrote it, and the word record beside them, under listen/takes/<date>/<piece>/, so
 * the owner can judge what failed (real run 6: "trisepatide", and endings cut off at -20 to -30 dB). Takes from content
 * dates more than TAKES_DAYS ago are removed. `before`: a folder of their own for takes of words the script then changed. Nothing goes in the log. Returns how many takes were kept.
 */
export async function keepTakes(store: Store, p: Piece, now = Date.now(), before = ""): Promise<number> {
  const dir = p.path("voice/take"), prefix = `listen/takes/${p.state.date}/${p.state.piece}${before}`, takes = join(dir, "takes");
  const wavs = existsSync(takes) ? readdirSync(takes).filter(f => /^t\d\d_r\d+_\d+\.wav$/.test(f)).sort() : [];
  for (const f of wavs) await store.upload(`${prefix}/${f}`, join(takes, f));
  if (existsSync(join(dir, "word_diffs.json"))) await store.upload(`${prefix}/word_diffs.json`, join(dir, "word_diffs.json"));
  const cutoff = new Date(now - TAKES_DAYS * 86400_000).toISOString().slice(0, 10);
  for (const key of await store.list("listen/takes/")) {
    const day = key.split("/")[2] ?? "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < cutoff) await store.remove(key);
  }
  return wavs.length;
}

// ---------- saved pieces ----------

const SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const base = (mode: Mode, date: string, piece: string) => `pieces/${mode}/${date}/${piece}`;

const files = (dir: string, at = dir): string[] => readdirSync(at, { withFileTypes: true }).flatMap(f =>
  (f.isDirectory() ? files(dir, join(at, f.name)) : f.isFile() && !f.name.endsWith(".part") ? [relative(dir, join(at, f.name)).replaceAll("\\", "/")] : []));

/** Not saved, because they can be made again: checker pictures, the voice's work folder and the kit's raw frames (very large). */
const keep = (f: string) => !/^(look|voice)\/|\.work-[0-9a-f]+\//.test(f);

/** Save a piece. The list is saved last, so a save only counts when every file in it is there. */
export async function savePiece(store: Store, p: Piece, run: string, now = Date.now()): Promise<void> {
  const s = p.state, list: Record<string, string> = {};
  for (const f of files(p.dir).filter(keep)) {
    if (!SAFE_FILE.test(f)) throw new Error("a piece has a file with an unsafe name");
    const sha = fileSha(p.path(f));
    if (!(await store.list(`blobs/${sha}`)).includes(`blobs/${sha}`)) await store.upload(`blobs/${sha}`, p.path(f));
    list[f] = sha;
  }
  if (!/^[A-Za-z0-9-]{1,40}$/.test(run)) throw new Error("bad run name");
  await store.put(`${base(s.mode, s.date, s.piece)}/${String(now).padStart(15, "0")}-${run}.json`, Buffer.from(stable({ files: list })));
}

/** Bring back the newest saved piece, checking every file's hash. False means it was never saved. */
export async function restorePiece(store: Store, root: string, mode: Mode, date: string, piece: string): Promise<boolean> {
  const old = Piece.folders(root, date, piece);
  const newest = (await store.list(`${base(mode, date, piece)}/`)).at(-1);
  if (!newest) return false;
  const saved = JSON.parse((await store.get(newest))!.toString("utf8")) as { files: Record<string, string> };
  const tmp = join(root, date, `${piece}.part`);
  rmSync(tmp, { recursive: true, force: true });
  for (const [f, sha] of Object.entries(saved.files)) {
    if (!SAFE_FILE.test(f) || f.includes("..") || !/^[0-9a-f]{64}$/.test(sha)) throw new Error("a saved piece has an unsafe entry");
    if (!(await store.download(`blobs/${sha}`, join(tmp, f))) || fileSha(join(tmp, f)) !== sha) throw new Error("a saved file is missing or damaged");
  }
  const state = loadJson<State>(join(tmp, "state.json"));
  if (state.piece !== piece || state.date !== date) throw new Error("the saved piece is for another id or date");
  const dir = Piece.folder(root, date, state.id);
  for (const f of old) rmSync(f, { recursive: true, force: true });
  renameSync(tmp, dir);
  if (Piece.open(root, date, piece).state.mode !== mode) throw new Error("the saved piece is for another mode");
  return true;
}

/** The final checks whose results belong to the finished set they checked (checks.ts CHECKS). */
const CHECK_FILES = ["medical", "picture", "anatomy", "copy", "trust"].map(n => [n, `check-${n}.json`] as const);
const matches = (state: State, files: Record<string, string>, names = Object.keys(state.steps ?? {})) =>
  names.every(n => { const r = state.steps?.[n]; return !!r && Object.entries(r.out).every(([f, sha]) => !keep(f) || files[f] === sha); });

/**
 * Bring back a piece's last finished set from its saved versions, when a fix round on older code wrote over it (2026-12-17,
 * S3: the fix round's shots, post, render and mix replaced the finished ones, and its finish failed). The set is the newest
 * save from before the fix round that has a finished video and matches its step records, with the final checks' results
 * from the first save of the fix round (they checked exactly that set, before the fix round changed anything). Everything
 * the piece has used since (its runs, starts, calls, the used fix round, its status) comes from the newest save, so no
 * count goes back. Nothing is downloaded until a whole set is found; false means none was.
 */
export async function restoreFinishedSet(store: Store, root: string, mode: Mode, date: string, piece: string): Promise<boolean> {
  const keys = await store.list(`${base(mode, date, piece)}/`), read = async (key: string) => JSON.parse((await store.get(key))!.toString("utf8")) as { files: Record<string, string> };
  const stateOf = async (files: Record<string, string>) => JSON.parse((await store.get(`blobs/${files["state.json"]}`))!.toString("utf8")) as State;
  if (!keys.length) return false;
  const newest = await stateOf((await read(keys.at(-1)!)).files);
  let before: { files: Record<string, string>; state: State } | undefined, checked: { files: Record<string, string>; state: State } | undefined;
  for (const key of keys) {
    const v = await read(key), s = await stateOf(v.files);
    // only saves of this very piece: the same id, date and mode as its newest save
    if (s.id !== newest.id || s.piece !== piece || s.date !== date || s.mode !== mode) continue;
    if (s.fixRound === 0 && s.steps?.voice && s.steps?.finish && matches(s, v.files)) { before = { files: v.files, state: s }; checked = undefined; }
    else if (before && !checked && s.fixRound === 1) checked = { files: v.files, state: s };
  }
  if (!before || !checked || !matches(checked.state, checked.files, CHECK_FILES.map(([n]) => n))) return false;
  const files = { ...before.files };
  for (const [, f] of CHECK_FILES) files[f] = checked.files[f];
  delete files["gate.json"];
  const tmp = join(root, date, `${piece}.part`);
  rmSync(tmp, { recursive: true, force: true });
  for (const [f, sha] of Object.entries(files)) {
    if (f === "state.json") continue;
    if (!SAFE_FILE.test(f) || f.includes("..") || !/^[0-9a-f]{64}$/.test(sha)) throw new Error("a saved piece has an unsafe entry");
    if (!(await store.download(`blobs/${sha}`, join(tmp, f))) || fileSha(join(tmp, f)) !== sha) throw new Error("a saved file is missing or damaged");
  }
  const steps = { ...before.state.steps, ...Object.fromEntries(CHECK_FILES.map(([n]) => [n, checked!.state.steps[n]])) };
  // the finished set's records, with no fix to make: the one fix round stays used, and the gate judges the set as it stands
  const state: State = { ...newest, steps, fix: {}, rerun: [], fixFailed: newest.fixFailed ?? "an older code's fix round, which wrote over the finished set" };
  if (state.piece !== piece || state.date !== date || state.mode !== mode) throw new Error("the saved piece is for another id, date or mode");
  saveJson(join(tmp, "state.json"), state);
  for (const f of Piece.folders(root, date, piece)) rmSync(f, { recursive: true, force: true });
  renameSync(tmp, Piece.folder(root, date, state.id));
  return true;
}

/**
 * restoreFinishedSet for the pull: "back" when the set is back, "none" when no whole set was saved, and "stopped" when a
 * saved file couldn't be read. That stops this piece, named, on this code (the skip records the code, so the planner
 * doesn't continue it again on it): never a throw on every run (review 7).
 */
export async function bringBackFinished(store: Store, root: string, mode: Mode, date: string, piece: string): Promise<"back" | "none" | "stopped"> {
  try { return (await restoreFinishedSet(store, root, mode, date, piece)) ? "back" : "none"; }
  catch (e) {
    rmSync(join(root, date, `${piece}.part`), { recursive: true, force: true });
    skipPiece(Piece.open(root, date, piece), `pull: its last finished set couldn't be brought back from the saved versions (${(e as Error).message.slice(0, 120)})`);
    return "stopped";
  }
}

/** The newest state of every piece saved for these dates. */
export const savedStates = async (store: Store, mode: Mode, dates: string[]): Promise<State[]> => (await savedPieces(store, mode, dates)).map(x => x.state);

/** The shots of the newest finished real videos, oldest first and newest last (the kit compares a new video with the end of this list). They were saved with each piece. */
export async function recentShots(store: Store, dates: string[], most = 5): Promise<Shots[]> {
  const done = (await savedPieces(store, "real", dates)).filter(x => (x.state.status === "ready" || x.state.status === "queued") && x.files["shots.json"]);
  const newest = done.sort((a, b) => `${b.state.date} ${b.state.piece}`.localeCompare(`${a.state.date} ${a.state.piece}`)).slice(0, most).reverse(), out: Shots[] = [];
  for (const { files: list } of newest) {
    const data = await store.get(`blobs/${list["shots.json"]}`);
    if (!data || sha256(data) !== list["shots.json"]) throw new Error("a saved file is missing or damaged");
    out.push(JSON.parse(data.toString("utf8")));
  }
  return out;
}

/** One recent video, as the trust check compares it: what it says and shows, in order. No ids, scores or reports. */
export interface RecentVideo { date: string; kind: string; title: string; hook: string; spoken: string[]; shots: { part: string; place: string; words: string[] }[] }

/**
 * The newest finished real videos (as recentShots), with the words a comparison needs, oldest first. `own` is the piece
 * being checked, by its slot (an id has no date, so another day's copy of the same video can share it and must be seen):
 * it's never compared with itself. A saved file that is missing or damaged throws, so an empty list only
 * ever means that there are none.
 */
export async function recentVideos(store: Store, dates: string[], own: { date: string; piece: string }, most = 5): Promise<RecentVideo[]> {
  const done = (await savedPieces(store, "real", dates)).filter(x => (x.state.status === "ready" || x.state.status === "queued") && !(x.state.date === own.date && x.state.piece === own.piece));
  const newest = done.sort((a, b) => `${b.state.date} ${b.state.piece}`.localeCompare(`${a.state.date} ${a.state.piece}`)).slice(0, most).reverse(), out: RecentVideo[] = [];
  for (const { state, files: list } of newest) {
    const read = async <T>(f: string): Promise<T> => {
      const data = list[f] ? await store.get(`blobs/${list[f]}`) : null;
      if (!data || sha256(data) !== list[f]) throw new Error("a saved file is missing or damaged");
      return JSON.parse(data.toString("utf8")) as T;
    };
    const draft = await read<Draft>("draft.json"), shots = await read<Shots>("shots.json"), post = await read<PostText>("post.json");
    const texts = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(texts) : []);
    out.push({
      date: state.date, kind: state.kind, title: post.title, hook: draft.hook_text ?? "", spoken: draft.scenes.map(s => s.text),
      shots: shots.shots.map(s => { const { world, camera: _c, ...props } = s.props as Record<string, unknown>; return { part: s.part, place: typeof world === "string" ? world : "", words: texts(props) }; }),
    });
  }
  return out;
}

async function savedPieces(store: Store, mode: Mode, dates: string[]): Promise<{ state: State; files: Record<string, string> }[]> {
  const out: { state: State; files: Record<string, string> }[] = [];
  for (const date of dates) {
    const newest = new Map((await store.list(`pieces/${mode}/${date}/`)).map(k => [k.split("/")[3], k]));
    for (const key of newest.values()) {
      const saved = JSON.parse((await store.get(key))!.toString("utf8")) as { files: Record<string, string> };
      const data = await store.get(`blobs/${saved.files["state.json"]}`);
      if (!data || sha256(data) !== saved.files["state.json"]) throw new Error("a saved state is missing or damaged");
      out.push({ state: JSON.parse(data.toString("utf8")), files: saved.files });
    }
  }
  return out;
}

// ---------- the private scoring kit ----------

/** What each kit file is for. The kit's own list gives the paths, so none of them are in this repo. */
export const KIT_ROLES = ["score_tool", "gates_tool", "rubric", "ethics", "channel", "picture_guide", "override_words"] as const;
export type KitRole = (typeof KIT_ROLES)[number];
export interface Kit { dir: string; hash: string; file: (role: KitRole) => string }

/** Download the kit. Its list must match the pinned hash, and every file must match the list. */
export async function fetchKit(store: Store, dir: string, pinned: string | undefined): Promise<void> {
  if (!pinned || !/^[0-9a-f]{64}$/.test(pinned)) throw new Error("the scoring kit's pinned hash is missing");
  const data = await store.get(`kit/${pinned}/manifest.json`);
  if (!data || sha256(data) !== pinned) throw new Error("the scoring kit's list is missing or doesn't match the pinned hash");
  const list = JSON.parse(data.toString("utf8")) as { files: Record<string, string> };
  for (const [f, sha] of Object.entries(list.files)) {
    if (!SAFE_FILE.test(f) || f.includes("..")) throw new Error("the scoring kit has an unsafe entry");
    if (!(await store.download(`kit/${pinned}/files/${f}`, join(dir, f))) || fileSha(join(dir, f)) !== sha) throw new Error("a scoring kit file is missing or damaged");
  }
  mkdirSync(dir, { recursive: true });
  await store.download(`kit/${pinned}/manifest.json`, join(dir, "manifest.json"));
}

/** Open the downloaded kit, checking every hash again. */
export function openKit(dir: string, pinned: string | undefined): Kit {
  const manifest = join(dir, "manifest.json");
  if (!pinned || !existsSync(manifest) || fileSha(manifest) !== pinned) throw new Error("the scoring kit is missing or isn't the pinned one");
  const { files: list, roles } = loadJson<{ files: Record<string, string>; roles: Record<KitRole, string> }>(manifest);
  for (const [f, sha] of Object.entries(list)) if (fileSha(join(dir, f)) !== sha) throw new Error("a scoring kit file has changed");
  for (const r of KIT_ROLES) if (!list[roles?.[r]]) throw new Error("the scoring kit is missing a part");
  return { dir, hash: pinned, file: r => join(dir, roles[r]) };
}

// ---------- the voice's cost records ----------

/**
 * One record for each thing a paid voice run did, under voice/<mode>-<date>-<piece>/. "started" is saved before it's
 * paid for, then "done" with its real cost, or "failed" or "stopped". Records are never changed or removed.
 */
export interface VoiceRecord { claim: string; result: "started" | "done" | "failed" | "stopped"; exit: number; cost_usd: number; cap_usd: number }
export const voiceFolder = (s: Pick<State, "mode" | "date" | "piece">) => `voice/${s.mode}-${s.date}-${s.piece}/`;
/** What a piece may have spent on its voice: each run at its full cap, or at what it reported if that's more. */
export function voiceSpent(records: VoiceRecord[]): number {
  const runs = new Map<string, VoiceRecord[]>();
  for (const r of records) runs.set(r.claim, [...(runs.get(r.claim) ?? []), r]);
  return [...runs.values()].reduce((n, list) => n + Math.max(...list.map(r => Math.max(r.cap_usd, r.cost_usd))), 0);
}
export const voiceRecords = (store: Store) => ({
  read: (s: Pick<State, "mode" | "date" | "piece">) => readAll<VoiceRecord>(store, voiceFolder(s)),
  add: async (s: Pick<State, "mode" | "date" | "piece">, r: VoiceRecord) => { await putOnce(store, `${voiceFolder(s)}${r.claim}-${r.result}.json`, r); },
});
/** Every voice record of one posting date, by folder, from one list of the date's prefix. */
export async function voiceRecordsOn(store: Store, mode: Mode, date: string): Promise<Record<string, VoiceRecord[]>> {
  const out: Record<string, VoiceRecord[]> = {};
  for (const key of await store.list(`voice/${mode}-${date}-`)) {
    const data = await store.get(key);
    if (!data) throw new Error("a private record is missing");
    (out[key.slice(0, key.lastIndexOf("/") + 1)] ??= []).push(JSON.parse(data.toString("utf8")) as VoiceRecord);
  }
  return out;
}
/**
 * The voice's cost records for every step of a job, with or without the private store's keys. A step with the keys
 * (`store` given) reads and saves in the store itself. Steps without them (the final checks ask whether the voice may
 * run again) read a copy that a step with the keys made of whole posting dates (`copyDays`, in pull and plan-pull), and
 * that every save in this job adds to. A date that wasn't copied throws: an empty list would hide what was spent.
 * 2026-12-16: the final checks read the store directly, and in the workflow they run without its keys.
 */
export function voiceRecordsFor(file: string, store?: () => Store) {
  type Copy = Record<string, Record<string, VoiceRecord[]>>;
  const copy = (): Copy => (existsSync(file) ? loadJson<Copy>(file) : {});
  const day = (s: Pick<State, "mode" | "date">) => `${s.mode}-${s.date}`;
  return {
    async copyDays(mode: Mode, dates: string[]) {
      if (!store) throw new Error("the voice's cost records can't be copied without the private store's keys");
      const all = copy();
      for (const date of dates) all[day({ mode, date })] = await voiceRecordsOn(store(), mode, date);
      saveJson(file, all);
    },
    async read(s: Pick<State, "mode" | "date" | "piece">): Promise<VoiceRecord[]> {
      if (store) return voiceRecords(store()).read(s);
      const found = copy()[day(s)];
      if (!found) throw new Error(`the voice's cost records for ${s.date} weren't copied at the start of this job`);
      return structuredClone(found[voiceFolder(s)] ?? []);
    },
    async add(s: Pick<State, "mode" | "date" | "piece">, r: VoiceRecord) {
      if (!store) throw new Error("the voice's cost records can't be saved without the private store's keys");
      await voiceRecords(store()).add(s, r);
      const all = copy(), found = all[day(s)];
      if (!found) return;
      const list = (found[voiceFolder(s)] ??= []);
      if (!list.some(x => x.claim === r.claim && x.result === r.result)) { list.push(r); saveJson(file, all); }
    },
  };
}

// ---------- small private records ----------

/** One record for each run a finished piece held new planning (plan.ts HOLD_RUNS): one file per piece and run. */
export async function recordHold(store: Store, mode: Mode, r: { date: string; piece: string }, run: string): Promise<void> {
  assertContentDate(r.date); assertPieceId(r.piece);
  if (!/^[A-Za-z0-9-]{1,40}$/.test(run)) throw new Error("bad run name");
  await putOnce(store, `planning-holds/${mode}/${r.date}-${r.piece}-${run}.json`, { date: r.date, piece: r.piece });
}
export const planningHolds = async (store: Store, mode: Mode, dates: string[]) =>
  (await readAll<{ date: string; piece: string }>(store, `planning-holds/${mode}/`)).filter(h => dates.includes(h.date));

export async function putOnce(store: Store, key: string, value: unknown): Promise<boolean> {
  if ((await store.list(key)).includes(key)) return false;
  await store.put(key, Buffer.from(stable(value)));
  return true;
}
/**
 * A one-time claim, saved before anything is paid for. Each run saves its own claim first and then lists them all, so
 * if two start together, neither goes on. A claim is never removed. If it can't be saved or read, this throws.
 */
export async function claimOnce(store: Store, name: string, run: string): Promise<boolean> {
  const folder = `claims/${name}/`, mine = `${folder}${run}-${randomBytes(6).toString("hex")}.json`;
  if ((await store.list(folder)).length) return false;
  await store.put(mine, Buffer.from("{}"));
  const all = await store.list(folder);
  return all.length === 1 && all[0] === mine;
}
export async function readAll<T>(store: Store, prefix: string): Promise<T[]> {
  const out: T[] = [];
  for (const key of await store.list(prefix)) {
    const data = await store.get(key);
    if (!data) throw new Error("a private record is missing");
    out.push(JSON.parse(data.toString("utf8")) as T);
  }
  return out;
}

/** A store in a local folder, for the tests. */
export function folderStore(root: string): Store {
  const at = (key: string) => { assertKey(key); return join(root, key); };
  const copy = async (from: string, to: string) => { mkdirSync(dirname(to), { recursive: true }); await pipeline(createReadStream(from), createWriteStream(to)); };
  const self: Store = {
    async get(key) { const f = at(key); return existsSync(f) && statSync(f).isFile() ? Buffer.concat(await createReadStream(f).toArray()) : undefined; },
    async put(key, data) { const f = at(key); mkdirSync(dirname(f), { recursive: true }); await new Promise<void>((ok, no) => createWriteStream(f).on("error", no).end(data, () => ok())); },
    async list(prefix) { assertKey(prefix); return existsSync(root) ? files(root).filter(f => f.startsWith(prefix)).sort() : []; },
    async download(key, file) { if (!existsSync(at(key))) return false; await copy(at(key), file); return true; },
    async upload(key, file) { await copy(file, at(key)); },
    async remove(key) { rmSync(at(key), { force: true }); },
  };
  return self;
}
