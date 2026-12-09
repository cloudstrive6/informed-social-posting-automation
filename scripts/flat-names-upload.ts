/**
 * Puts a name listen pack (python/flat_voice_names_pack.py) in the private store and prints only its keys, so the owner's
 * blind listening page can fetch them. The repo is public: the audio and what Whisper heard never go in the log.
 *
 *   npx tsx scripts/flat-names-upload.ts <work folder>      (B2_KEY_ID, B2_APPLICATION_KEY; GITHUB_RUN_ID)
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { b2Store } from "../src/flat/store.js";

const dir = process.argv[2], run = process.env.GITHUB_RUN_ID ?? "local";
if (!dir || !/^[0-9a-z-]+$/.test(run)) throw new Error("use: flat-names-upload.ts <work folder>");
const files = readdirSync(dir).filter(f => /^[a-z]+-(alone|sentence)(-respelled)?-\d\.wav$/.test(f) || f === "heard.json").sort();
if (!files.includes("heard.json") || files.length < 2) throw new Error("the pack is missing its takes or heard.json");
const store = b2Store(), prefix = `listen/names/${new Date().toISOString().slice(0, 10)}-${run}`;
for (const f of files) {
  await store.upload(`${prefix}/${f}`, join(dir, f));
  console.log(`${prefix}/${f}`);
}
