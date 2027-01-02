import { cloudV3, type Cooldown } from "../lib/meter.mjs";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { claimOnce, putOnce, type Store } from "./store.js";
import type { Piece } from "./state.js";
import { verifyStoredFile } from "./cinematic-readback.js";

const key = "qualification/cinematic-v3-202701.json";
const claim = "cinematic-v3-202701";
const start = Date.parse("2027-01-02T11:00:00Z");
const validRun = (run: string) => /^[1-9]\d+-1$/.test(run);
const digest = (s: unknown) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

// Allow headroom for image batches, scoring, and a bounded correction.
export function enoughRoom(room: number | undefined, cooling: boolean, env: NodeJS.ProcessEnv) {
  return (room ?? 0) >= 45 && (!cooling ||
    (cloudV3(env) && env.V3_DISPATCH_READY === "true" && !!env.FLAT_RELAY_PYTHON));
}

export function topicHold(c: Cooldown | undefined, env: NodeJS.ProcessEnv) {
  return c?.kind === "held" && !(cloudV3(env) && c.until === 1799002800000) ? c : undefined;
}

async function owns(store: Store, run: string) {
  const prefix = "claims/" + claim + "/";
  const keys = await store.list(prefix);
  return validRun(run) && keys.length === 1 && keys[0].startsWith(prefix + run + "-");
}
export async function qualified(store: Store) {
  const raw = await store.get(key);
  if (!raw) return false;
  const proof = JSON.parse(raw.toString());
  if (proof.renderer !== "v3" || proof.status !== "made" || proof.mode !== "test" ||
      !/^L[5-9]\d$/.test(proof.piece) || !Array.isArray(proof.files) || proof.files.length !== 5 ||
      !proof.files.every(digest) || !await owns(store, proof.run))
    throw Error("Invalid private qualification record");
  return true;
}
export async function route(store: Store, run: string, eligible: boolean, now: number) {
  if (await qualified(store)) return "live";
  if (eligible && now >= start && validRun(run) && await claimOnce(store, claim, run)) return "qualify";
  return "hold";
}
export async function checkMaster(store: Store, p: Piece, root: string, autoRun?: string) {
  const s = p.state;
  if (s.kind !== "long" || (s.mode === "test" ? s.status !== "made" : s.mode !== "real" || s.status !== "ready"))
    throw Error("Incomplete V3 master");
  if (autoRun !== undefined && (s.mode !== "test" || !/^L[5-9]\d$/.test(s.piece) || !await owns(store,autoRun)))
    throw Error("Unclaimed qualification");
  if (s.mode === "real" && !await qualified(store)) throw Error("V3 qualification pending");
  const kit = p.json<{ ok: boolean; cinematic?: { renderer: string; eligible: number }; sha256: string }>("kit.json");
  if (kit.ok !== true || kit.cinematic?.renderer !== "v3" || !(kit.cinematic.eligible > 0) || kit.sha256 !== p.sha("silent.mp4"))
    throw Error("V3 renderer evidence is missing");
  const dir = mkdtempSync(join(root, "readback-"));
  const files = [p.video, p.cover, "facts.json", "timing.json", "kit.json"].map(n => p.sha(n));
  for (const [i, sha] of files.entries()) await verifyStoredFile(store, sha, join(dir, String(i)));
  if (autoRun !== undefined) {
    await putOnce(store,key,{ renderer:"v3", status:s.status, mode:s.mode, piece:s.piece, run:autoRun, files });
    if (!await qualified(store)) throw Error("V3 proof missing after write");
  }
}
