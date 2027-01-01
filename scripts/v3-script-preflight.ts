import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { LIMITS } from "../src/flat/settings.js";
import { b2Store } from "../src/flat/store.js";

// Read only. An edited script can never use the identical-output replay exemption.
function available(script: number, total: number) {
  assert(Number.isSafeInteger(script) && script >= 0 && Number.isSafeInteger(total) && total >= script, "Invalid counters");
  return script < LIMITS.starts && total < LIMITS.steps;
}
async function main() {
  const [date, piece, hash] = process.argv.slice(2);
  if (date === "--selftest") {
    assert(available(LIMITS.starts - 1, LIMITS.steps - 1));
    assert(!available(LIMITS.starts, LIMITS.starts));
    assert(!available(0, LIMITS.steps));
    assert.throws(() => available(-1, 0));
    assert.throws(() => available(2, 1));
    console.log("V3 script counter tests passed");
    return;
  }
  assert(/^\d{4}-\d\d-\d\d$/.test(date) && /^L[5-9]\d$/.test(piece) && /^[a-f0-9]{64}$/.test(hash), "Expected test date, long piece and reviewed state SHA256");
  const store = b2Store();
  const latest = (await store.list(`pieces/test/${date}/${piece}/`)).at(-1);
  assert(latest, "No test checkpoint");
  const manifest = await store.get(latest);
  assert(manifest && JSON.parse(manifest.toString()).files["state.json"] === hash, "Checkpoint changed");
  const bytes = await store.get("blobs/" + hash);
  assert(bytes && createHash("sha256").update(bytes).digest("hex") === hash, "Invalid state digest");
  const s = JSON.parse(bytes.toString());
  assert(s.date === date && s.piece === piece && s.kind === "long" && s.mode === "test" &&
    s.step === "script" && s.status === "skipped", "Wrong checkpoint");
  if (!available(s.starts.script, s.total)) {
    console.error("STOP. No script revision available. Preserve the checkpoint. Do not dispatch or reset counters.");
    process.exitCode = 2;
  } else console.log("Script start available. All remaining review gates still apply.");
}
main().catch(() => { console.error("V3 preflight unverified. Do not dispatch."); process.exitCode = 1; });
