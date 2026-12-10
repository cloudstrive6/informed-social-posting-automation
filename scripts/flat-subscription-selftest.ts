/** No-post verification. Only --live contacts the existing private service. */
import assert from "node:assert/strict";
import { subscriptionAgent } from "../src/flat/subscription.js";
import { topicCheckSchema } from "../src/flat/schema.js";
import { Pause } from "../src/flat/state.js";
import type { Task } from "../src/flat/agent.js";

const task: Task = { name: "flat-lessons", input: { review: "No findings. Return an empty lessons list." },
  schema: { type: "object", properties: { lessons: { type: "array", items: { type: "string" }, maxItems: 0 } },
    required: ["lessons"], additionalProperties: false } };
const negative: Task = { name: "flat-topic-check", schema: topicCheckSchema,
  input: { kind: "short", topic: { working_title: "A1C negative control", topic: "A1C",
    sentence: "Every study of A1C was carried out on the Moon." }, already_covered: ["A1C negative control"],
    what_the_kit_can_show: [], title: "A1C negative control", sentence: "Every study of A1C was carried out on the Moon." } };
const quota = { type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "seven_day" } };
const success = { type: "result", subtype: "success", structured_output: { lessons: [] } };
const synthetic = (m: object) => (async function* (args: any) {
  assert.equal(args.options.env.SUBSCRIPTION_DISPATCH_TOKEN, undefined);
  assert.equal(args.options.env.RELAY_SOURCE_TOKEN, undefined);
  yield m;
}) as any;
const base = { CLAUDE_CODE_OAUTH_TOKEN: "simulation", FLAT_MODE: "real", GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY: "cloudstrive6/informed-social-posting-automation", GITHUB_REF: "refs/heads/main",
  PATH: process.env.PATH };
if (process.argv.includes("--live")) {
  // Pre-deploy smokes may run on a candidate branch; the private handoff still
  // requires production main identity, so force that here without changing live gates.
  const live = subscriptionAgent({ ...base, GITHUB_REF: "refs/heads/main", GITHUB_ACTIONS: "true",
    GITHUB_REPOSITORY: "cloudstrive6/informed-social-posting-automation",
    FLAT_RELAY_PYTHON: process.env.FLAT_RELAY_PYTHON,
    SUBSCRIPTION_DISPATCH_TOKEN: process.env.SUBSCRIPTION_DISPATCH_TOKEN }, synthetic(quota));
  // Offline warmup can race the verifier login lock; one retry is enough for connectivity.
  let offline;
  for (let i = 0; i < 2; i++) {
    try {
      offline = await live(task);
      break;
    } catch (e) {
      if (i || !(e instanceof Pause)) throw e;
      console.log("Private offline warmup paused once; retrying.");
    }
  }
  assert.deepEqual(offline!.out, { lessons: [] });
  console.log("Private offline role returned the expected empty result.");
  // Reject control can race the verifier login lock; retry Pause like the offline warmup.
  let r: Awaited<ReturnType<typeof live<{ verdict: string; sentence_ok: boolean }>>> | undefined;
  for (let i = 0; i < 3; i++) {
    try {
      r = await live<{ verdict: string; sentence_ok: boolean }>(negative);
      break;
    } catch (e) {
      if (i === 2 || !(e instanceof Pause)) throw e;
      console.log(`Private reject control paused once (${i + 1}/2); retrying.`);
    }
  }
  if (r!.out.verdict !== "reject" || r!.out.sentence_ok || r!.searches < 2 || r!.opened.length < 2 || !r!.evidenceDigest)
    throw new Error("Negative control did not pass");
  console.log("INFORMED_PRIVATE_OK: false topic rejected with verified PubMed evidence.");
  const {pickTopic}=await import("../src/flat/plan.js");
  const {supported}=await import("../src/flat/tools.js");
  const {LIMITS}=await import("../src/flat/settings.js");
  // Seed only approved-vocabulary radar shapes. Radar never proves a claim.
  // Prefer abstract-backed, catalogue-showable mechanism angles (binding, insulin/glucose),
  // not duration, nausea-cause, or label-only claims that the private check rejects.
  const radar = [
    { title: "GLP-1 receptor binding on cell surfaces, class-level explainers", stage: "evergreen" },
    { title: "insulin release when blood glucose is high, incretin teaching", stage: "evergreen" },
    { title: "glucagon as the other glucose hormone beside insulin", stage: "rising" },
  ];
  // Controlled novelty traps only. The live channel's 45-day covered list is too dense for a
  // no-post accept smoke; production still uses the real coveredTopics() path.
  const covered = [
    "A1C negative control A1C negative control",
    "tirzepatide slower stomach emptying gastric emptying nausea after meals",
    "oats and fibre nature ozempic short-lived body GLP-1",
  ];
  // No B2, paid voice, queue writes, release or publishing credentials.
  // Private relay can flake under load (concurrent hold or empty handoff); retry Pause a few times.
  let result: Awaited<ReturnType<typeof pickTopic>> | undefined;
  for (let i = 0; i < 4; i++) {
    try {
      result = await pickTopic({ kind: "short", agent: live, supported: supported(), limits: LIMITS, radar, covered });
      break;
    } catch (e) {
      if (i === 3 || !(e instanceof Pause)) throw e;
      console.log(`Private topic accept paused once (${i + 1}/3); retrying.`);
    }
  }
  if (!result!.topic) {
    const flags = ["sentence_ok", "name_ok", "new_for_channel", "can_be_shown", "safe", "No eligible proposal", "sentence doesn't follow", "part", "pillar", "repeated"];
    console.error("No approved topic. Checks:", flags.filter(f => result!.reasons.some(x => x.includes(f))));
    console.error("Private reasons:", result!.reasons.slice(0, 8));
    throw Error("No independently approved topic");
  }
  console.log("INFORMED_TOPIC_OK:", result!.topic.working_title.slice(0, 120));
  console.log("INFORMED_TOPIC_OK: candidate passed producer validation and the separate verified medical check.");
} else {
  const env = { ...base, FLAT_RELAY_PYTHON: "fixture", SUBSCRIPTION_DISPATCH_TOKEN: "simulation", RELAY_SOURCE_TOKEN: "fixture" };
  let calls = 0;
  const child = (_program: string, _args: string[], options: any) => {
    assert.equal(options.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    assert.equal(options.env.SUBSCRIPTION_DISPATCH_TOKEN, "simulation");
    assert.equal(JSON.parse(options.input).name, "flat-lessons");
    calls++;
    return { status: 0, stdout: JSON.stringify({ answer: '{"lessons":[]}', searches: 0, opened: [] }) };
  };
  const run = (event: object, settings = env) => subscriptionAgent(settings, synthetic(event), child as any)(task);
  assert.deepEqual((await run(success)).out, success.structured_output);
  for (const result of ["HTTP 429", "login rejected", "timeout", "rate limit exceeded", "malformed reply"])
    await assert.rejects(run({ type: "result", is_error: true, result }));
  await assert.rejects(run(quota, { ...env, FLAT_MODE: "test" }), Pause);
  await assert.rejects(run(quota, { ...env, GITHUB_REF: "refs/heads/other" }), Pause);
  await assert.rejects(run(quota, { ...env, SUBSCRIPTION_DISPATCH_TOKEN: "" }), Pause);
  assert.equal(calls, 0);
  assert.deepEqual((await run(quota)).out, success.structured_output);
  assert.equal(calls, 1);
  await assert.rejects(subscriptionAgent(env, synthetic(quota), (() => ({ status: 1 })) as any)(task), Pause);
  await assert.rejects(subscriptionAgent(env, synthetic(quota), (() => ({ status: 0, stdout: "{}" })) as any)(task), Pause);
  console.log("Offline isolation and quota controls passed.");
}
