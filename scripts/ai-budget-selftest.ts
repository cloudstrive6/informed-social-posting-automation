/**
 * Claude usage controls (owner, 2026-12-15): per-workflow shares, the cooldown after a confirmed limit, no retry storms,
 * skip-when-nothing-new, paused formats spend nothing, a flat space slot gives up after two same-gate skips, and no paid API.
 *
 * Nothing here can reach a model or the network: globalThis.fetch is replaced by an in-memory GitHub ledger that throws for
 * any other address, the agent SDK is never given a prompt (every path under test stops before it), and the private backup is
 * a fake. Run: npx tsx scripts/ai-budget-selftest.ts
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ---- an in-memory GitHub ledger. Any other request is a failure of the test. ----
const LEDGER = /^https:\/\/api\.github\.com\/repos\/cloudstrive6\/informed-social-posting-automation\/contents\/informed-usage\.json/;
let stored: any, sha = 1, puts = 0, requests = 0;
const resetLedger = (v: any) => { stored = JSON.parse(JSON.stringify(v)); sha = 1; puts = 0; };
globalThis.fetch = (async (url: any, opts: any = {}) => {
  requests++;
  assert.match(String(url), LEDGER, "a request left the in-memory ledger");
  if (!opts.method || opts.method === "GET") return Response.json({ sha: String(sha), content: Buffer.from(JSON.stringify(stored)).toString("base64") });
  const body = JSON.parse(opts.body);
  if (body.sha !== String(sha)) return new Response(null, { status: 409 });
  stored = JSON.parse(Buffer.from(body.content, "base64").toString()); sha++; puts++;
  return Response.json({});
}) as typeof fetch;

process.env.GITHUB_ACTIONS = "true";
process.env.GITHUB_REPOSITORY = "cloudstrive6/informed-social-posting-automation";
process.env.INFORMED_METER_SALT = "synthetic-salt";
process.env.RELAY_SOURCE_TOKEN = "synthetic-token";
process.env.CLAUDE_CODE_OAUTH_TOKEN = "synthetic";
process.env.GITHUB_WORKFLOW_REF = "cloudstrive6/informed-social-posting-automation/.github/workflows/radar.yml@refs/heads/main";

const meter = await import("../src/lib/meter.mjs");
const { config, ROOT, DATA } = await import("../src/lib/config.js");
const budgetLib = await import("../src/lib/aiBudget.js");
const { runAgent } = await import("../src/lib/agent.js");
const { HandoffHeld, RelayDown } = await import("../src/lib/legacySubscription.js");
const plan = await import("../src/flat/plan.js");

let passed = 0;
const test = async (name: string, f: () => unknown | Promise<unknown>) => { await f(); passed++; console.log(`ok  ${name}`); };
const T0 = Date.parse("2026-12-15T01:00:00Z"), HOUR = 3600_000;
const day = meter.dayOf(T0);
const key = (n: number) => n.toString(16).padStart(64, "0");
const entries = (w: string, n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ key: key(from + i), id: `${w}-${from + i}`, at: T0 - 1000, w }));
const mock = (value: any) => { let v = JSON.parse(JSON.stringify(value)), s = 0; return { read: async () => ({ sha: s, value: JSON.parse(JSON.stringify(v)) }), write: async (sh: number, nv: any) => { if (sh !== s) return false; s++; v = nv; return true; }, get value() { return v; } }; };
const budget = meter.loadBudget();
const reserve = (db: any, k: string, w: string, at = T0) => meter.reserve(db, k, () => at, async () => {}, { workflow: w, budget });

// ---------------- 2. shares ----------------
await test("config: the shares are in one place and flat leaves room for radar, daily, analytics and telegram", () => {
  const s = budget.shares;
  assert.equal(s.flat, 70);
  assert.ok(s.flat + s.radar + s.analytics + s.growth + s.telegram <= meter.LIMIT, "flat and the small workflows fit in the day");
  assert.ok(meter.LIMIT - s.flat >= s.radar + s.analytics + s.growth + s.telegram, "what flat leaves covers the small workflows");
  assert.ok(Object.values(s).every(n => Number.isInteger(n) && n >= 0 && n <= meter.LIMIT));
  assert.ok(typeof s.other === "number", "a workflow with no entry has a share");
  assert.equal(readFileSync(join(ROOT, "src/lib/meter.mjs"), "utf8").match(/\b55\b/g)?.length ?? 0, 0, "no share number is copied into the meter");
});
await test("shares: workflow names map to their group", () => {
  const w = (ref: string) => meter.workflowOf({ GITHUB_WORKFLOW_REF: `cloudstrive6/x/.github/workflows/${ref}@refs/heads/main` }, budget);
  assert.deepEqual(["flat.yml", "flat-subscription-smoke.yml", "radar.yml", "daily.yml", "analytics.yml", "growth.yml", "telegram.yml", "publish.yml", "ops.yml", "remake.yml", "other.yml"].map(w),
    ["flat", "flat", "radar", "daily", "analytics", "growth", "telegram", "publish", "ops", "other", "other"]);
  assert.equal(meter.workflowOf({}, budget), "other");
});
await test("shares: flat stops at its share and the others can still start", async () => {
  const db = mock({ v: 1, day, carry: 0, entries: entries("flat", budget.shares.flat - 1) });
  await reserve(db, key(900), "flat");
  await assert.rejects(reserve(db, key(901), "flat"), /workflow share/);
  assert.equal(db.value.entries.length, budget.shares.flat, "the refused start was not counted");
  for (const [i, w] of ["radar", "daily", "analytics", "growth", "telegram"].entries()) await reserve(db, key(910 + i), w);
  assert.equal(db.value.entries.at(-1).w, "telegram");
  await assert.rejects(reserve(mock({ v: 1, day, carry: 0, entries: entries("radar", budget.shares.radar) }), key(920), "radar"), /workflow share/);
  const unnamed = mock({ v: 1, day, carry: 0, entries: entries("other", budget.shares.other) });
  await assert.rejects(reserve(unnamed, key(921), "other"), /workflow share/);
  // the whole day cap still applies on top of every share
  await assert.rejects(reserve(mock({ v: 1, day, carry: 0, entries: [...entries("flat", 70), ...entries("daily", 20, 100)] }), key(930), "radar"), /daily AI limit/);
});
await test("shares: old rows with no workflow still count toward the day, and the next day starts fresh", async () => {
  const old = Array.from({ length: 10 }, (_, i) => ({ key: key(i + 1), id: `o${i}`, at: T0 - 1000 }));
  const db = mock({ v: 1, day, carry: 0, entries: old });
  assert.equal((await reserve(db, key(940), "flat")).used, 11);
  assert.equal((await reserve(mock({ v: 1, day, carry: 0, entries: entries("flat", 70) }), key(941), "flat", T0 + 24 * HOUR)).used, 1);
});
await test("shares: the reservation row holds only opaque fields (no topic, prompt or secret)", async () => {
  const db = mock({ v: 1, day, carry: 0, entries: [] });
  await reserve(db, key(950), "radar");
  assert.deepEqual(Object.keys(db.value.entries[0]).sort(), ["at", "id", "key", "w"]);
});

// ---------------- 3. cooldown ----------------
await test("cooldown: the reset time comes from the message, or now + 5 hours when unknown", () => {
  const h = budget.unknownLimitCooldownHours;
  assert.equal(h, 5);
  const r = (m: unknown, now = T0) => meter.resetFrom(m, now, h);
  assert.equal(r(undefined), T0 + 5 * HOUR);
  assert.equal(r({ type: "rate_limit_event", rate_limit_info: { resetsAt: (T0 + 2 * HOUR) / 1000 } }), T0 + 2 * HOUR, "seconds");
  assert.equal(r({ rate_limit_info: { resetsAt: T0 + 3 * HOUR } }), T0 + 3 * HOUR, "milliseconds");
  assert.equal(r({ rate_limit_info: { resetsAt: (T0 - HOUR) / 1000 } }), T0 + 5 * HOUR, "a reset in the past is not believed");
  assert.equal(r({ rate_limit_info: { resetsAt: (T0 + 30 * 86400_000) / 1000 } }), T0 + 5 * HOUR, "nor one a month away");
  assert.equal(r({ result: "You've hit your session limit · resets 3:00am (UTC)" }), Date.parse("2026-12-15T03:00:00Z"));
  assert.equal(r({ result: "You've hit your session limit · resets 12:30am (UTC)" }, T0 + 2 * HOUR), Date.parse("2026-12-16T00:30:00Z"), "a clock time already passed means tomorrow");
  assert.equal(r({ result: "You've hit your weekly limit · resets Mon 9am" }), T0 + 5 * HOUR, "an unreadable reset falls back");
});
await test("cooldown: a limit lets only the private backup run, a held backup stops everything, both until the reset", async () => {
  const db = mock({ v: 1, day, carry: 0, entries: [] });
  await meter.setCooldown(db, T0 + 2 * HOUR, "limit", () => T0, async () => {});
  await assert.rejects(reserve(db, key(1), "flat", T0 + HOUR), (e: any) => e instanceof meter.CoolingLimit && e.until === T0 + 2 * HOUR);
  assert.equal(db.value.entries.length, 0, "nothing was reserved while cooling");
  await meter.setCooldown(db, T0 + 2 * HOUR, "held", () => T0, async () => {});
  await assert.rejects(reserve(db, key(1), "daily", T0 + HOUR), (e: any) => e instanceof meter.UsageHold && !(e instanceof meter.CoolingLimit) && /cooling/.test(e.message));
  assert.equal((await reserve(db, key(1), "daily", T0 + 2 * HOUR)).used, 1, "the reset time passes and Claude starts again");
  assert.equal(db.value.cool, undefined, "an old cooldown is dropped on the next write");
});
await test("cooldown: the longer end wins, held is not downgraded, and the day rolling over keeps it", async () => {
  const db = mock({ v: 1, day, carry: 0, entries: [] });
  await meter.setCooldown(db, T0 + 8 * HOUR, "held", () => T0, async () => {});
  assert.deepEqual(await meter.setCooldown(db, T0 + 3 * HOUR, "limit", () => T0, async () => {}), { until: T0 + 8 * HOUR, kind: "held" });
  assert.deepEqual(await meter.setCooldown(db, T0 + 9 * HOUR, "limit", () => T0, async () => {}), { until: T0 + 9 * HOUR, kind: "held" });
  await meter.setCooldown(db, T0 + 30 * HOUR, "limit", () => T0, async () => {});
  assert.equal(meter.dayOf(T0 + 12 * HOUR), "2026-12-16", "12 hours later is the next Auckland day");
  await assert.rejects(reserve(db, key(2), "flat", T0 + 12 * HOUR), /cooling/);
  for (const bad of [{ until: "x", kind: "limit" }, { until: T0, kind: "other" }, null]) await assert.rejects(reserve(mock({ v: 1, day, carry: 0, entries: [], cool: bad }), key(3), "flat"), /invalid accounting record/);
  await assert.rejects(meter.setCooldown(db, NaN, "limit"), /invalid cooldown/);
});
await test("cooldown: recording an outcome keeps it", async () => {
  const db = mock({ v: 1, day, carry: 0, entries: [] });
  const { id } = await reserve(db, key(4), "radar");
  await meter.setCooldown(db, T0 + 2 * HOUR, "limit", () => T0, async () => {});
  await meter.record(db, id, "ok");
  assert.equal(db.value.cool.kind, "limit");
});
await test("cooldown: noteLimit and claudeCooling use the real ledger code, never throw, and need Actions", async () => {
  resetLedger({ v: 1, day, carry: 0, entries: [] });
  const before = requests;
  assert.equal(await meter.coolingNow({}), undefined, "outside Actions there is no ledger");
  assert.equal(await meter.noteLimit("limit", undefined, { ...process.env, GITHUB_ACTIONS: "false" }), undefined);
  assert.equal(requests, before, "and no request is made");
  assert.equal(await meter.coolingNow(process.env), undefined, "no cooldown yet");
  const r = await meter.noteLimit("limit", { rate_limit_info: { resetsAt: (Date.now() + 2 * HOUR) / 1000 } });
  assert.equal(r?.kind, "limit");
  assert.equal((await budgetLib.claudeCooling())?.kind, "limit");
  assert.equal(await budgetLib.skipForCooldown("test step"), true);
  // a held handoff with no message of its own keeps the reset already recorded, not now + 5 h
  const held = await meter.noteLimit("held", undefined);
  assert.equal(held?.kind, "held");
  assert.equal(held?.until, r?.until);
  // an unreadable ledger never throws from the free pre-check
  const keep = globalThis.fetch; globalThis.fetch = (async () => new Response(null, { status: 500 })) as typeof fetch;
  assert.equal(await meter.coolingNow(process.env), undefined); assert.equal(await meter.noteLimit("limit", undefined), undefined);
  globalThis.fetch = keep;
});
await test("the AI usage controls: only a spend hold is a wait; every other hold is a fault", async () => {
  const { SPEND_HOLDS, spendHold } = await import("../src/flat/agent.js");
  // every hold the controls can raise is classified here, so a new one must be decided on
  const all = [...readFileSync(join(process.cwd(), "src/lib/meter.mjs"), "utf8").matchAll(/hold\((['"])(.+?)\1\)/g)].map(m => m[2]);
  assert.ok(all.length >= 20, `${all.length} holds found`);
  for (const w of SPEND_HOLDS) assert.ok(all.includes(w), `${w} is one of the controls' holds`);
  assert.deepEqual([...SPEND_HOLDS].sort(), ["Claude and the private backup are cooling down", "daily AI limit reached", "identical task cooling down", "workflow share of the daily AI limit used"]);
  for (const w of all) assert.equal(spendHold(new meter.UsageHold(w)), SPEND_HOLDS.includes(w), w);
  for (const w of ["AI budget settings unreadable", "AI budget settings invalid", "AI accounting unavailable", "accounting unavailable", "accounting read failed", "accounting update failed", "wrong accounting repository", "could not record outcome", "unchanged task needs corrected input", "identical task already retried"]) {
    assert.ok(all.includes(w), w); assert.equal(spendHold(new meter.UsageHold(w)), false, `${w} is a fault`);
  }
  assert.equal(spendHold(new Error("daily AI limit reached")), false, "only the controls' own holds");
});

await test("no retry storm: during a cooldown runAgent never reserves or starts Claude, and a held backup stops everything", async () => {
  const fixture = { agent: "trend-scout", web: true, schema: { type: "object" }, input: { x: 1 } } as any;
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  resetLedger({ v: 1, day: meter.dayOf(Date.now()), carry: 0, entries: [], cool: { until: Date.now() + 2 * HOUR, kind: "limit" } });
  let backups = 0;
  const reply = await runAgent<any>(fixture, query, (async () => { backups++; return { candidates: [] }; }) as any);
  assert.deepEqual(reply, { candidates: [] });
  assert.equal(backups, 1, "the private backup answered");
  assert.equal(puts, 0, "no start was reserved: the ledger was not written");
  // the backup holds too: the cooldown becomes "held", so the next call stops without asking anyone
  // a backup that is merely not covered, or whose evidence was rejected, is a plain HandoffHeld: the cooldown stays a limit
  await assert.rejects(runAgent<any>(fixture, query, (async () => { throw new HandoffHeld(); }) as any), HandoffHeld);
  assert.equal(stored.cool.kind, "limit", "not covered or rejected evidence is not a relay failure");
  await assert.rejects(runAgent<any>(fixture, query, (async () => { throw new RelayDown(); }) as any), HandoffHeld);
  assert.equal(stored.cool.kind, "held");
  assert.equal(stored.entries.length, 0);
  await assert.rejects(runAgent<any>(fixture, query, (async () => { backups++; return {}; }) as any), meter.UsageHold);
  assert.equal(backups, 1, "nothing was asked during the held cooldown");
  assert.equal(stored.entries.length, 0);
});
await test("no retry storm: flat space steps pause cleanly, and use only the private backup while a limit cools", async () => {
  const { makeAgent } = await import("../src/flat/agent.js");
  const { Pause } = await import("../src/flat/state.js");
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const task = { name: "flat-topic", input: { a: 1 }, schema: { type: "object", additionalProperties: false, required: ["ok"], properties: { ok: { type: "boolean" } } } } as any;
  const env = { CLAUDE_CODE_OAUTH_TOKEN: "synthetic", PATH: process.env.PATH ?? "" } as NodeJS.ProcessEnv;
  let asked = 0;
  const verifier = async () => { asked++; return { out: { ok: true }, opened: [], searches: 0, tokens: { in: 0, out: 0 } }; };
  resetLedger({ v: 1, day: meter.dayOf(Date.now()), carry: 0, entries: [], cool: { until: Date.now() + 2 * HOUR, kind: "limit" } });
  const r = await makeAgent(query, env, verifier as any)<{ ok: boolean }>(task);
  assert.equal(r.out.ok, true); assert.equal(asked, 1); assert.equal(puts, 0);
  await assert.rejects(makeAgent(query, env)(task), (e: any) => e instanceof Pause && e.why === "claude", "no backup wired: pause, don't call");
  // held: nothing runs
  resetLedger({ v: 1, day: meter.dayOf(Date.now()), carry: 0, entries: [], cool: { until: Date.now() + 2 * HOUR, kind: "held" } });
  await assert.rejects(makeAgent(query, env, verifier as any)(task), (e: any) => e instanceof Pause && e.why === "budget");
  assert.equal(asked, 1); assert.equal(puts, 0);
  // a fault of the controls themselves (a broken accounting record): the step stops as "usage", never as a wait, and no call starts
  for (const [what, broken] of [["an invalid carry", { v: 1, day: meter.dayOf(Date.now()), carry: "x", entries: [] }], ["an unknown record", { v: 9 }]] as const) {
    resetLedger(broken);
    await assert.rejects(makeAgent(query, env, verifier as any)(task), (e: any) => e instanceof Pause && e.why === "usage", what);
    assert.equal(asked, 1, what); assert.equal(puts, 0, what);
  }
  // the backup is down: the cooldown becomes held
  resetLedger({ v: 1, day: meter.dayOf(Date.now()), carry: 0, entries: [], cool: { until: Date.now() + 2 * HOUR, kind: "limit" } });
  await assert.rejects(makeAgent(query, env, (async () => { throw new Error("evidence rejected"); }) as any)(task), (e: any) => e instanceof Pause && e.why === "claude");
  assert.equal(stored.cool.kind, "limit", "a verifier failure that is not a relay failure leaves the cooldown a limit");
  const { RelayDown: FlatRelayDown } = await import("../src/flat/state.js");
  await assert.rejects(makeAgent(query, env, (async () => { throw new FlatRelayDown(); }) as any)(task), (e: any) => e instanceof Pause && e.why === "claude");
  assert.equal(stored.cool.kind, "held");
});

await test("held note never starts a cooldown, and a model-specific limit records none", async () => {
  resetLedger({ v: 1, day, carry: 0, entries: [] });
  assert.equal(await meter.noteLimit("held", undefined), undefined, "no cooldown active: nothing is created");
  assert.equal(stored.cool, undefined);
  // the limit ended a minute ago while the backup ran: a late held note leaves nothing behind
  resetLedger({ v: 1, day, carry: 0, entries: [], cool: { until: Date.now() - 60_000, kind: "limit" } });
  assert.equal(await meter.noteLimit("held", undefined), undefined);
  assert.equal(await meter.coolingNow(process.env), undefined);
  // an active one is upgraded and keeps its end
  const until = Date.now() + HOUR;
  resetLedger({ v: 1, day, carry: 0, entries: [], cool: { until, kind: "limit" } });
  assert.deepEqual(await meter.noteLimit("held", undefined), { until, kind: "held" });
  // model-specific weekly limits cool nothing down
  resetLedger({ v: 1, day, carry: 0, entries: [] });
  for (const t of ["seven_day_opus", "seven_day_sonnet"]) assert.equal(await meter.noteLimit("limit", { rate_limit_info: { rateLimitType: t, resetsAt: (Date.now() + HOUR) / 1000 } }), undefined, t);
  assert.equal(stored.cool, undefined);
  for (const t of ["five_hour", "seven_day"]) { resetLedger({ v: 1, day, carry: 0, entries: [] }); assert.equal((await meter.noteLimit("limit", { rate_limit_info: { rateLimitType: t } }))?.kind, "limit", t); }
});
await test("watchdog: the Claude-down check matches the new failure text, and only a held cooldown blocks the kickoff", async () => {
  const { isClaudeDownLog } = await import("../src/ops/watchdog.js");
  for (const t of ["Error: Claude limit cooling down", "Private verification unavailable or incomplete. Hold for retry.", "You've hit your weekly limit · resets Mon", "You've hit your session limit"]) assert.equal(isClaudeDownLog(t), true, t);
  assert.equal(isClaudeDownLog("TypeError: x is undefined"), false);
  assert.match(readFileSync(join(ROOT, "src/ops/watchdog.ts"), "utf8"), /cooling\?\.kind !== "held" && once\(`kickoff/);
  assert.match(readFileSync(join(ROOT, "src/flat/report.ts"), "utf8"), /\$\{slotGiveUpAfter\(\)\} skipped pieces/);
});

// ---------------- 4. radar ----------------
await test("radar: daily reuses today's radar; only a missing or older one runs again", () => {
  const now = Date.parse("2026-12-15T02:00:00Z");
  assert.equal(budgetLib.radarIsFromToday({ at: "2026-12-15T01:17:44.000Z" }, now), true);
  assert.equal(budgetLib.radarIsFromToday({ at: "2026-12-14T21:17:44.000Z" }, now), false);
  for (const bad of [undefined, {}, { at: "nope" }, { at: 5 }, { at: "2026-12-15T09:00:00Z" }]) assert.equal(budgetLib.radarIsFromToday(bad as any, now), false, JSON.stringify(bad));
  const daily = readFileSync(join(ROOT, ".github/workflows/daily.yml"), "utf8");
  assert.match(daily, /npm run radar -- --reuse-today/);
  assert.doesNotMatch(daily, /21600|Refresh radar if stale/, "the 6 hour rerun is gone");
  assert.match(readFileSync(join(ROOT, "src/cli.ts"), "utf8"), /runRadar\(\{ reuseToday: rest\.includes\("--reuse-today"\) \}\)/);
});

// ---------------- 5. nothing new ----------------
await test("skip when nothing is new: analytics, growth and the craft notes run once per new post or record", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-budget-"));
  try {
    const log = join(dir, "log.jsonl"), gate = join(dir, "gate.json");
    const row = (id: string, status = "published", platform = "youtube") => JSON.stringify({ status, platform, remote_id: id });
    writeFileSync(log, [row("a"), row("a"), row("b", "failed"), "not json", row("c", "published", "tiktok"), ""].join("\n"));
    assert.equal(budgetLib.publishedCount(log), 2, "distinct published posts only");
    assert.equal(budgetLib.publishedCount(join(dir, "none.jsonl")), 0);
    assert.equal(budgetLib.hasNewSince("analytics", 2, gate), true, "never ran: run");
    budgetLib.markRan("analytics", 2, gate);
    assert.equal(budgetLib.hasNewSince("analytics", 2, gate), false, "no new post: skip");
    assert.equal(budgetLib.hasNewSince("growth", 2, gate), true, "each step keeps its own count");
    writeFileSync(log, row("a") + "\n" + row("d") + "\n" + row("c", "published", "tiktok") + "\n");
    assert.equal(budgetLib.publishedCount(log), 3);
    assert.equal(budgetLib.hasNewSince("analytics", 3, gate), true);
    writeFileSync(join(dir, "q.jsonl"), "{}\n{}\n\n");
    assert.equal(budgetLib.lineCount(join(dir, "q.jsonl")), 2);
    // the three AI steps call it before runAgent and mark only after success
    for (const [file, name] of [["src/analytics/analyze.ts", "analytics"], ["src/analytics/growth.ts", "growth"], ["src/analytics/quality.ts", "craft-notes"]]) {
      const src = readFileSync(join(ROOT, file), "utf8");
      assert.ok(src.indexOf(`aiStepWanted("${name}"`) > 0 && src.indexOf(`aiStepWanted("${name}"`) < src.indexOf("await runAgent"), `${file} checks before it asks Claude`);
      assert.ok(src.indexOf(`markRan("${name}"`) > src.indexOf("await runAgent"), `${file} marks after it succeeded`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
await test("skip when nothing is new: a cooling Claude skips the step even with new posts", async () => {
  resetLedger({ v: 1, day, carry: 0, entries: [], cool: { until: Date.now() + HOUR, kind: "limit" } });
  const dir = mkdtempSync(join(tmpdir(), "ai-budget-"));
  try {
    const ok = await (async () => { const f = budgetLib.aiStepWanted; return f("analytics-test-" + Math.random(), 5); })();
    assert.equal(ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  resetLedger({ v: 1, day, carry: 0, entries: [] });
  assert.equal(await budgetLib.aiStepWanted("analytics-test-" + Math.random(), 5), true);
});

// ---------------- 6. paused formats ----------------
await test("paused formats spend nothing: the radar, the trailer and the daily plan start no model call", async () => {
  const keep = { videos: JSON.stringify((config as any).videos), paused: JSON.stringify(config.paused) }, heroBefore = config.heroDiorama;
  const { runRadar } = await import("../src/trends/radar.js");
  const before = requests;
  try {
    // flat space and Hero Science Diorama off (whatever the live settings say) and carousels paused: nothing uses a radar
    (config as any).videos = { ...(config as any).videos, shortPerDay: 0, longPerWeek: 0 };
    config.paused = { ...config.paused!, formats: [...new Set([...config.paused!.formats, "carousel"])], approvedFormats: ["flat-space", "hero-diorama"] };
    config.heroDiorama = { automationMayApprove: true, shortPerDay: 1 };
    assert.equal(budgetLib.radarWanted(), true, "Hero Science Diorama alone uses one");
    config.heroDiorama = { automationMayApprove: true, shortPerDay: 0 };
    assert.equal(budgetLib.radarWanted(), false);
    assert.equal(await runRadar(), undefined, "the radar made no web request and no model call");
    assert.equal(requests, before, "not even the cooldown ledger was read");
  } finally { (config as any).videos = JSON.parse(keep.videos); config.paused = JSON.parse(keep.paused); config.heroDiorama = heroBefore; }
  assert.equal(budgetLib.radarWanted(), true, "restored: flat space makes Shorts");
  // the original pipeline's paused format: a trailer is refused before any narration or agent
  const { produceTrailer } = await import("../src/produce/trailer.js");
  const trailers = readdirSync(join(ROOT, "config", "trailers")).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));
  assert.ok(trailers.length > 0);
  for (const name of trailers) await assert.rejects(produceTrailer(name), /paused with its format/, name);
  // the daily plan returns before runAgent when every kind is paused or off
  const planSrc = readFileSync(join(ROOT, "src/plan/planDay.ts"), "utf8");
  assert.ok(planSrc.indexOf("if (nothingToMake(date))") < planSrc.indexOf("await runAgent<DayPlan>"));
  const cli = readFileSync(join(ROOT, "src/cli.ts"), "utf8");
  assert.ok(cli.indexOf("if (!canProduce(kind as Kind))") > 0 && cli.indexOf("assertNotPaused(item, rest[0])") < cli.indexOf("await runAgent") || !cli.includes("await runAgent"));
  // flat space plans and continues only kinds with a quota, before any topic call
  const { planWork } = plan;
  const states: any[] = [{ date: "2026-12-15", piece: "S1", kind: "short", mode: "real", status: "paused", topic: {}, id: "S1-x" }];
  const saved = JSON.stringify((config as any).videos);
  try {
    (config as any).videos = { ...(config as any).videos, shortPerDay: 0 };
    assert.deepEqual(planWork({ mode: "real", now: Date.parse("2026-12-13T02:00:00Z"), states, none: [], items: [], dates: ["2026-12-15"] }), { resume: [], fresh: [] });
  } finally { (config as any).videos = JSON.parse(saved); }
});
await test("a day with nothing to make ends quietly: the planner's skip reaches the job that would look for its plan", () => {
  const daily = readFileSync(join(ROOT, ".github/workflows/daily.yml"), "utf8"), plan = readFileSync(join(ROOT, "src/plan/planDay.ts"), "utf8");
  assert.match(plan, /nothingToMake\(date\)\) \{[\s\S]{0,300}skip=true/);
  assert.match(daily, /^      skip: \$\{\{ steps\.guard\.outputs\.skip \|\| steps\.plan\.outputs\.skip \}\}/m);
  assert.match(daily, /^  finalize:[\s\S]{0,200}needs\.plan\.outputs\.skip != 'true'/m);
});

await test("every scheduled AI path checks its pause or cooldown before it asks Claude", () => {
  const src = (f: string) => readFileSync(join(ROOT, f), "utf8");
  const first = (s: string, a: string, b: string) => { assert.ok(s.includes(a), a); assert.ok(s.indexOf(a) < s.indexOf(b), `${a} before ${b}`); };
  first(src("src/trends/radar.ts"), "radarWanted()", "await runAgent");
  first(src("src/trends/radar.ts"), "skipForCooldown(", "await runAgent");
  first(src("src/analytics/analyze.ts"), "aiStepWanted(", "await runAgent");
  first(src("src/analytics/growth.ts"), "aiStepWanted(", "await runAgent");
  first(src("src/analytics/quality.ts"), "aiStepWanted(", "await runAgent");
  first(src("src/produce/trailer.ts"), "oldPipelineMakes(kind)", "narrateChecked(spoken");
  first(src("src/flat/cli.ts"), "claudeCooling()", "await pickTopic");
  const wd = src("src/ops/watchdog.ts");
  for (const g of ["cooling?.kind !== \"held\" && once(`kickoff", "!cooling && once(`replace-long", "!cooling && once(`replace-short", "!cooling && once(`claude-retry"]) assert.ok(wd.includes(g), g);
  assert.ok(wd.includes("r.attempt < 2 && !cooling && once(`rerun"));
  assert.ok(wd.includes("if (cooling) {") && wd.indexOf("if (cooling) {") < wd.indexOf('"ops.yml"'), "the Ops Engineer is not started during a cooldown");
});

// ---------------- 1. flat slot cap ----------------
// these planner tests use their own amount, whatever the channel makes today (0 since the owner paused flat space)
(config as any).videos = { ...(config as any).videos, format: "flat-space", shortPerDay: 3, longPerWeek: 0 };
await test("flat slot: two skips at the same gate end the slot's replacements, and the reason is kept", () => {
  const D = "2026-12-15", now = Date.parse("2026-12-13T02:00:00Z");
  const st = (piece: string, status: string, reason?: string): any => ({ date: D, piece, kind: "short", mode: "real", status, topic: {}, id: `${piece}-x`, ...(reason ? { reason } : {}) });
  const work = (states: any[], none: any[] = []) => plan.planWork({ mode: "real", now, states, none, items: [], dates: [D] });
  const pieces = (w: any) => w.fresh.map((x: any) => x.piece);
  assert.equal(plan.slotGiveUp([st("S1", "skipped", "shots: too many")], D, "S1"), undefined, "one skip is not enough");
  assert.deepEqual(pieces(work([st("S1", "skipped", "shots: a")])), ["S11", "S2", "S3"]);
  const two = [st("S1", "skipped", "shots: a long reason"), st("S11", "skipped", "shots: another reason")];
  assert.equal(plan.slotGiveUp(two, D, "S1"), "shots");
  const w = work(two);
  assert.deepEqual(pieces(w), ["S2", "S3"], "no S21: the slot gave up, the other slots are untouched");
  assert.deepEqual(w.givenUp, [{ date: D, piece: "S1", gate: "shots" }]);
  assert.equal(plan.slotGiveUp([st("S1", "skipped", "shots: a"), st("S11", "skipped", "script: b")], D, "S1"), undefined, "different gates keep trying");
  assert.deepEqual(pieces(work([st("S1", "skipped", "shots: a"), st("S11", "skipped", "script: b")])), ["S21", "S2", "S3"]);
  assert.equal(plan.slotGiveUp([st("S1", "skipped"), st("S11", "skipped")], D, "S1"), undefined, "no recorded gate: never counts as the same");
  assert.equal(plan.slotGiveUp([st("S1", "skipped", "shots: a"), st("S11", "making")], D, "S1"), undefined, "a piece still being made is not a failure");
  assert.equal(plan.slotGiveUp([st("S1", "skipped", "shots: a"), st("S11", "queued")], D, "S1"), undefined);
  // the last two count, not the first two
  assert.equal(plan.slotGiveUp([st("S1", "skipped", "script: a"), st("S11", "skipped", "shots: b"), st("S21", "skipped", "shots: c")], D, "S1"), "shots");
  assert.equal(plan.slotGiveUp([st("S1", "skipped", "shots: a"), st("S11", "skipped", "script: b"), st("S21", "skipped", "script: c")], D, "S1"), "script");
  assert.equal(plan.slotGiveUp(two, "2026-12-16", "S1"), undefined, "another day's slot starts fresh");
  // the alert says why, once
  assert.match(readFileSync(join(ROOT, "src/flat/report.ts"), "utf8"), /gave up after \$\{slotGiveUpAfter\(\)\} skipped pieces failed at the same step/);
  assert.equal(config.aiBudget.slotGiveUpAfter, 2);
  // the B2 checkpoint resume is untouched: a paused piece still continues
  assert.deepEqual(work([st("S1", "paused")]).resume, [{ date: D, piece: "S1" }]);
});

await test("flat slot: the give-up counts only skips made on the code that runs now, so a fix reopens the slot, and the daily share is untouched", async () => {
  // 2026-12-15: three runs failed at gates fixed the same day, and the fourth found the day's slots already given up
  const state = await import("../src/flat/state.js");
  const D = "2026-12-15", now = Date.parse("2026-12-13T02:00:00Z"), cur = state.flatCodeHash(), old = "0".repeat(64);
  assert.match(cur, /^[0-9a-f]{64}$/);
  const st = (piece: string, reason: string, code?: string): any => ({ date: D, piece, kind: "short", mode: "real", status: "skipped", topic: {}, id: `${piece}-x`, reason, ...(code ? { code } : {}) });
  const work = (states: any[]) => plan.planWork({ mode: "real", now, states, none: [], items: [], dates: [D] });
  const pieces = (w: any) => w.fresh.map((x: any) => x.piece);
  // two skips on the old code, then a fix: the slot is tried again
  const before = [st("S1", "shots: a", old), st("S11", "shots: b", old)];
  assert.equal(plan.slotGiveUp(before, D, "S1"), undefined);
  assert.deepEqual(pieces(work(before)), ["S21", "S2", "S3"]);
  assert.deepEqual(work(before).givenUp ?? [], []);
  assert.equal(plan.slotGiveUp(before, D, "S1", 2, old), "shots", "on that code itself the slot had given up");
  // two on the code that runs now: it gives up
  const here = [st("S1", "shots: a", cur), st("S11", "shots: b", cur)];
  assert.equal(plan.slotGiveUp(here, D, "S1"), "shots");
  assert.deepEqual(pieces(work(here)), ["S2", "S3"]);
  assert.deepEqual(work(here).givenUp, [{ date: D, piece: "S1", gate: "shots" }]);
  // after the fix one more skip isn't enough, and the second on the new code ends the slot again
  assert.equal(plan.slotGiveUp([...before, st("S21", "shots: c", cur)], D, "S1"), undefined);
  assert.deepEqual(pieces(work([...before, st("S21", "shots: c", cur)])), ["S31", "S2", "S3"]);
  assert.equal(plan.slotGiveUp([...before, st("S21", "shots: c", cur), st("S31", "shots: d", cur)], D, "S1"), "shots");
  // a state with no hash (skipped before this rule) counts as it always did, alone or beside a new one
  assert.equal(plan.slotGiveUp([st("S1", "shots: a"), st("S11", "shots: b")], D, "S1"), "shots");
  assert.equal(plan.slotGiveUp([st("S1", "shots: a"), st("S11", "shots: b", cur)], D, "S1"), "shots");
  assert.equal(plan.slotGiveUp([st("S1", "shots: a"), st("S11", "shots: b", old)], D, "S1"), undefined);
  // the hash: the flat-space code and prompts, and nothing else
  const root = mkdtempSync(join(tmpdir(), "flat-code-")) + "/", put = (f: string, text: string) => { mkdirSync(join(root, f, ".."), { recursive: true }); writeFileSync(join(root, f), text); };
  try {
    put("src/flat/make.ts", "a"); put("src/flat/kit/lib/checks.mjs", "b"); put("agents/flat-writer.md", "c"); put("agents/radar.md", "d"); put("python/flat_voice.py", "e"); put("python/other.py", "f"); put("docs/FLAT-BUILDER.md", "g"); put("scripts/flat-make-selftest.ts", "h");
    const h = state.flatCodeHash(root);
    assert.equal(state.flatCodeHash(root), h, "the same files give the same hash");
    for (const f of ["docs/FLAT-BUILDER.md", "scripts/flat-make-selftest.ts", "agents/radar.md", "python/other.py", "src/flat/kit/tests/timing.mjs"]) { put(f, "changed"); assert.equal(state.flatCodeHash(root), h, `${f} is not flat-space code`); }
    let last = h;
    for (const f of ["src/flat/make.ts", "src/flat/kit/lib/checks.mjs", "agents/flat-writer.md", "python/flat_voice.py", "src/flat/new.ts"]) { put(f, "changed"); const next = state.flatCodeHash(root); assert.notEqual(next, last, `${f} changes the hash`); last = next; }
    // the privately fetched kit, by the hash the run pins (FLAT_KIT_SHA256), is part of the code too (2026-12-16 review):
    // a new kit can answer a failure as a code fix can. No pinned kit (a local run) leaves the files' hash alone
    const kitA = "a".repeat(64), kitB = "b".repeat(64), files = state.flatCodeHash(root, "");
    assert.equal(files, last);
    assert.notEqual(state.flatCodeHash(root, kitA), files, "a pinned kit changes the hash");
    assert.notEqual(state.flatCodeHash(root, kitB), state.flatCodeHash(root, kitA), "another kit, another hash");
    assert.equal(state.flatCodeHash(root, kitA), state.flatCodeHash(root, kitA.toUpperCase()), "the same kit however it is written");
    const was = process.env.FLAT_KIT_SHA256;
    try { process.env.FLAT_KIT_SHA256 = kitA; assert.equal(state.flatCodeHash(root), state.flatCodeHash(root, kitA), "read from the variable by default"); }
    finally { if (was === undefined) delete process.env.FLAT_KIT_SHA256; else process.env.FLAT_KIT_SHA256 = was; }
  } finally { rmSync(root, { recursive: true, force: true }); }
  // both jobs that work the hash out get the pinned kit: the plan job's topic step (slotGiveUp) and the make job (the skip)
  {
    const wf = readFileSync(join(ROOT, ".github/workflows/flat.yml"), "utf8"), planStep = wf.slice(wf.indexOf("run: npx tsx src/flat/cli.ts plan\n"), wf.indexOf("run: npx tsx src/flat/cli.ts plan-push"));
    assert.match(planStep, /\n\s+FLAT_KIT_SHA256: \$\{\{ vars\.FLAT_KIT_SHA256 \}\}\n/, "the plan step gets the pinned kit");
    const makeJob = wf.slice(wf.indexOf("\n  make:\n"));
    assert.match(makeJob.slice(0, makeJob.indexOf("steps:")), /\n\s+FLAT_KIT_SHA256: \$\{\{ vars\.FLAT_KIT_SHA256 \}\}\n/, "the make job gets the pinned kit");
  }
  // a skip writes the hash into the state, and a pause or a finished piece writes none
  const pieces2 = mkdtempSync(join(tmpdir(), "flat-skip-"));
  try {
    const deps = { now: () => now, deadline: now + 3600_000, limits: { starts: 4, steps: 60 } };
    const step = (run: () => Promise<void>) => [{ name: "script", needs: "local" as const, minutes: () => 1, in: () => 1, out: () => [], run }];
    const make = (piece: string) => state.Piece.create(pieces2, { date: D, piece, kind: "short", mode: "test", topic: { topic: "A topic" } as any });
    const skipped = make("S1"); await state.runSteps(skipped, step(async () => { throw new state.Skip("the kit refused it"); }), deps, "local");
    assert.deepEqual([skipped.state.status, skipped.state.reason, skipped.state.code], ["skipped", "script: the kit refused it", cur]);
    assert.equal(state.Piece.open(pieces2, D, "S1").state.code, cur, "and it is saved");
    const paused = make("S2"); await state.runSteps(paused, step(async () => { throw new state.Pause("time"); }), deps, "local");
    assert.deepEqual([paused.state.status, paused.state.code], ["paused", undefined]);
    const done = make("S3"); await state.runSteps(done, step(async () => {}), deps, "local");
    assert.deepEqual([done.state.status, done.state.code], ["made", undefined]);
  } finally { rmSync(pieces2, { recursive: true, force: true }); }
  // the daily share is untouched: a reopened slot starts nothing the workflow's share no longer allows
  assert.deepEqual([budget.shares.flat, config.aiBudget.shares.flat, config.aiBudget.slotGiveUpAfter], [70, 70, 2]);
  const full = mock({ v: 1, day, carry: 0, entries: entries("flat", budget.shares.flat) });
  await assert.rejects(reserve(full, key(990), "flat"), /workflow share of the daily AI limit used/);
  assert.equal(full.value.entries.length, budget.shares.flat);
  const src = readFileSync(join(ROOT, "src/flat/plan.ts"), "utf8");
  assert.ok(!/meter\.mjs|aiBudget\.shares|reserve\(/.test(src), "the planner never reads or changes the usage ledger");
});

// ---------------- 1b. paid work is never thrown away (2026-12-15) ----------------
await test("flat slot: a replacement starts from a skipped attempt's approved script after shots or render, never after a voice failure", () => {
  const D = "2026-12-15", now = Date.parse("2026-12-13T02:00:00Z");
  const st = (piece: string, reason: string, more: object = { steps: { script: { in: "x", out: {}, at: "" } } }): any => ({ date: D, piece, kind: "short", mode: "real", status: "skipped", topic: {}, id: `${piece}-x`, reason, ...more });
  const next = (states: any[]) => plan.planWork({ mode: "real", now, states, none: [], items: [], dates: [D] }).fresh.find((x: any) => x.piece === "S11");
  const fromOf = (states: any[]) => { const x = next(states); return x?.keep === "work" ? x.from : undefined; };
  assert.deepEqual(fromOf([st("S1", "shots: after 3 fixes: a")]), { date: D, piece: "S1" });
  assert.deepEqual(fromOf([st("S1", "render: render failed (exit 1)")]), { date: D, piece: "S1" });
  // 2026-12-15 review: exit 6 mostly means the heard words didn't match, which depends on the words, and the state keeps only the code
  for (const why of ["voice: voice failed (exit 6)", "voice: voice failed (exit 1)", "voice: voice failed (exit 3: no good takes)", "voice: voice failed (exit 4: the cost cap)", "voice: voice failed (exit 5: Gemini or its key)",
    "voice: this voice was already started once, and may have been paid for, so it isn't started again", "script: the fact check didn't pass", "timing: the answer ends late"])
    assert.equal(fromOf([st("S1", why)]), undefined, why);
  assert.equal(fromOf([st("S1", "shots: a", {})]), undefined, "no approved script, nothing to reuse");
  assert.equal(fromOf([st("S1", "shots: a", { steps: { script: {} }, reusedFrom: { date: D, piece: "S0" } })]), undefined, "a script is reused once");
  const third = plan.planWork({ mode: "real", now, states: [st("S1", "script: a"), st("S11", "render: b")], none: [], items: [], dates: [D] }).fresh.find((x: any) => x.piece === "S21");
  assert.deepEqual(third?.from, { date: D, piece: "S11" });
  assert.equal(plan.planWork({ mode: "real", now, states: [st("S1", "shots: a"), st("S11", "shots: b")], none: [], items: [], dates: [D] }).fresh.some((x: any) => x.piece === "S21"), false, "the give-up rule still ends the slot");
  const cli = readFileSync(join(ROOT, "src/flat/cli.ts"), "utf8");
  assert.ok(cli.indexOf("work.fresh.filter(x => x.from)") < cli.indexOf("await claudeCooling()"), "a reused piece needs no topic call, and is made even while Claude cools down");
  assert.match(cli, /inheritWork\(Piece\.open\(pieces\(\), r\.from\.date, r\.from\.piece\), p, makeSteps, deps\(p\)\)/);
});

await test("flat slot: a slot stopped at its paid voice limit gets no replacement that day (the owner, 2026-12-16)", () => {
  const D = "2026-12-15", now = Date.parse("2026-12-13T02:00:00Z");
  const st = (piece: string, reason: string, date = D): any => ({ date, piece, kind: "short", mode: "real", status: "skipped", topic: {}, id: `${piece}-x`, reason, steps: {} });
  const fresh = (states: any[]) => plan.planWork({ mode: "real", now, states, none: [], items: [], dates: [D] }).fresh.map((x: any) => x.piece);
  assert.ok(fresh([st("S1", "script: a")]).includes("S11"), "an ordinary skip gets its replacement");
  // different gates, so the give-up rule alone would not end the slot
  const capped = [st("S1", "render: a"), st("S11", "script: the slot's paid voice limit: the pieces for ...")];
  assert.ok(!fresh(capped).some((p: string) => ["S21", "S31", "S41", "S51"].includes(p)), "no replacement for the stopped slot");
  assert.ok(!fresh([st("S1", "script: a"), st("S11", "voice: the slot's paid voice limit: ...")]).includes("S21"), "nor after the plan step's own stop");
  assert.ok(!(plan.planWork({ mode: "real", now, states: capped, none: [], items: [], dates: [D] }).givenUp ?? []).length, "not a give-up: its own report line says why");
  assert.ok(fresh([st("S2", "script: a"), ...capped]).includes("S12"), "other slots go on");
  assert.deepEqual(["S1", "S11", "S21", "S51", "L1", "L11", "S10", "S20"].map(plan.slotOf), ["S1", "S1", "S1", "S1", "L1", "L1", "S10", "S10"]);
});

await test("flat slot: after the voice's finished narration fails (exit 6), the next attempt keeps the approved topic and writes a fresh script (the owner, 2026-12-15)", () => {
  const D = "2026-12-15", now = Date.parse("2026-12-13T02:00:00Z");
  const st = (piece: string, reason: string, more: object = { steps: { script: { in: "x", out: {}, at: "" } } }): any => ({ date: D, piece, kind: "short", mode: "real", status: "skipped", topic: {}, id: `${piece}-x`, reason, ...more });
  const next = (states: any[], id = "S11") => plan.planWork({ mode: "real", now, states, none: [], items: [], dates: [D] }).fresh.find((x: any) => x.piece === id);
  assert.deepEqual(next([st("S1", "voice: voice failed (exit 6)")]), { date: D, piece: "S11", kind: "short", from: { date: D, piece: "S1" }, keep: "topic" });
  assert.equal(plan.reuseOf(st("S1", "voice: voice failed (exit 6)")), "topic");
  assert.equal(plan.reusable(st("S1", "voice: voice failed (exit 6)")), false, "never its words");
  // a new topic after a script or fact check skip, any other voice stop, or a topic used once already
  const others = [st("S1", "script: the fact check didn't pass: a"), st("S1", "script: the fact check didn't pass, and the rewrite made no progress (the same open findings twice): a"),
    st("S1", "voice: voice failed (exit 3: no good takes)"), st("S1", "voice: voice failed (exit 2)"), st("S1", "voice: voice failed (exit 1)"), st("S1", "voice: voice failed (exit 6)", { steps: {} }),
    st("S1", "voice: voice failed (exit 6)", { steps: { script: {} }, reusedFrom: { date: D, piece: "S0", keeps: "topic" } }), { ...st("S1", "voice: voice failed (exit 6)"), status: "paused" }];
  for (const s of others) assert.equal(next([s])?.from, undefined, JSON.stringify([s.reason, s.reusedFrom, s.status]));
  // the give-up rule still ends a slot that keeps failing at the voice
  const two = [st("S1", "voice: voice failed (exit 6)"), st("S11", "voice: voice failed (exit 6)", { steps: { script: {} }, reusedFrom: { date: D, piece: "S1", keeps: "topic" } })];
  assert.equal(plan.planWork({ mode: "real", now, states: two, none: [], items: [], dates: [D] }).fresh.some((x: any) => x.piece === "S21"), false, "two voice skips: the slot gives up");
  const cli = readFileSync(join(ROOT, "src/flat/cli.ts"), "utf8");
  assert.ok(cli.includes("src.date !== x.date || src.kind !== x.kind || src.mode !== mode || src.reusedFrom"), "the same slot's own attempt, used once");
  assert.ok(cli.includes('p.state.reusedFrom = { date: src.date, piece: src.piece, keeps: "topic" }'), "marked, so its topic isn't reused twice");
  const topicOnly = cli.slice(cli.indexOf('if (x.keep === "topic") {'), cli.indexOf("} else f.made.push({ date: x.date, piece: x.piece, from: x.from });"));
  assert.ok(topicOnly.length > 0 && topicOnly.includes("f.made.push({ date: x.date, piece: x.piece });") && !topicOnly.includes("from:"), "a topic-only piece copies no work in plan-push");
});

await test("daily: the duplicate guard runs before the radar, so a duplicate start spends no Claude call", () => {
  const daily = readFileSync(join(ROOT, ".github/workflows/daily.yml"), "utf8");
  const guard = daily.indexOf("      - id: guard"), radar = daily.indexOf("npm run radar -- --reuse-today"), planStep = daily.indexOf("      - id: plan");
  assert.ok(guard > 0 && guard < radar && radar < planStep, "guard, then radar, then plan");
  assert.match(daily.slice(guard, radar), /Today's production already started in another run; skipping\./);
  assert.match(daily.slice(radar - 400, radar), /if: steps\.guard\.outputs\.skip != 'true'/);
  assert.match(daily.slice(planStep, planStep + 200), /if: steps\.guard\.outputs\.skip != 'true'/);
  for (const k of ["long", "short", "carousel"]) assert.ok(daily.includes(`${k}: \${{ steps.plan.outputs.${k} || steps.guard.outputs.${k} || '[]' }}`), `${k} is [] when the guard skips`);
  assert.ok(daily.includes("date: ${{ steps.guard.outputs.date }}") && daily.includes("skip: ${{ steps.guard.outputs.skip || steps.plan.outputs.skip }}"));
});

// ---------------- 7. no paid API ----------------
await test("no paid API: the config, the code and the workflows have no Anthropic API fallback", () => {
  assert.equal("fallbackApi" in (config as any), false);
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
  for (const f of [...walk(join(ROOT, "src")), ...walk(join(ROOT, ".github")), join(ROOT, "config/channel.json")].filter(f => /\.(ts|mjs|yml|json)$/.test(f))) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /ANTHROPIC_FALLBACK_API_KEY|secrets\.ANTHROPIC_API_KEY|fallbackApi|anthropic-api\.json/, f);
  }
  assert.doesNotMatch(readFileSync(join(ROOT, "src/ops/watchdog.ts"), "utf8"), /top up|add credit|console\.anthropic\.com|monthlyBudgetUsd/i);
  assert.equal(readdirSync(join(DATA, "usage")).includes("anthropic-api.json"), false);
});

console.log(`ai-budget selftest: ${passed} groups passed`);
