/** Paused formats: npx tsx scripts/pause-selftest.ts (no network, no writes). */
import assert from "node:assert/strict";
import { config } from "../src/lib/config.js";
import { canProduce, formatOf, isPaused } from "../src/lib/pause.js";
import { nothingToMake, planReplacementLong, planReplacementShort, quotaFor } from "../src/plan/planDay.js";

const TUE = "2026-12-01", WED = "2026-12-02";
const before = config.paused;

config.paused = { formats: ["flat-vector"], since: "2026-12-01", reason: "test" };
assert.equal(formatOf({ kind: "short" }), "flat-vector");
assert.equal(formatOf({ kind: "long" }), "flat-vector");
assert.equal(formatOf({ kind: "carousel" }), "carousel");
assert.equal(isPaused({ kind: "short" }), true);
assert.equal(isPaused({ kind: "long" }), true);
assert.equal(isPaused({ kind: "carousel" }), false);
assert.equal(isPaused({ kind: "short", format: "flat-space" }), false, "a new format is not caught by the old format's pause");
assert.equal(canProduce("short"), false);
assert.deepEqual(quotaFor(TUE), { long: 0, short: 0, carousel: 1 }, "carousels keep running on Tue");
assert.deepEqual(quotaFor(WED), { long: 0, short: 0, carousel: 0 });
assert.equal(nothingToMake(TUE), false);
assert.equal(nothingToMake(WED), true);
await assert.rejects(planReplacementLong(WED), /paused/);
await assert.rejects(planReplacementShort(WED), /paused/);

config.paused = undefined;
assert.equal(isPaused({ kind: "short" }), false);
assert.deepEqual(quotaFor(WED), { long: config.cadence.longPerDay, short: config.cadence.shortPerDay, carousel: 0 });

config.paused = before;
console.log("pause-selftest: all checks passed");
