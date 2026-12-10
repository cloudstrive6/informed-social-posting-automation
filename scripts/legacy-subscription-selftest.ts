/** No production side effects. --live sends one deliberately false fixture to the private verifier. */
import assert from "node:assert/strict";
import { runAgent, type AgentRun } from "../src/lib/agent.js";
import { capped, legacyBackup, HandoffHeld, primaryEnv } from "../src/lib/legacySubscription.js";
import { topicScreenSchema, factCheckSchema } from "../src/lib/schemas.js";

const quota = { type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "seven_day" } };
const simulate = (m: object) => (async function* () { yield m; }) as any;
const fixture: AgentRun<any> = { agent: "fact-checker", web: true, schema: topicScreenSchema, input: {
  mode: "topic_screen", topics: [{ id: "C1", kind: "carousel", topic: "A1C", angle: "All A1C studies took place on the Moon.",
    working_title: "Every A1C study was conducted on the Moon" }] } };
const rejected = { decisions: [{ id: "C1", verdict: "reject", notes: "Synthetic control", safer_angle: "" }] };
const env = { GITHUB_REF: "refs/heads/main", GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: "cloudstrive6/informed-social-posting-automation",
  LEGACY_RELAY_PYTHON: "fixture", SUBSCRIPTION_DISPATCH_TOKEN: "fixture", RELAY_SOURCE_TOKEN: "fixture", CLAUDE_CODE_OAUTH_TOKEN: "fake" };
const urls = ["12345678","23456789"].map(id => "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id="+id+"&retmode=xml");
const proof = { opened: urls, searches: 2, searched: true, evidenceDigest: "a".repeat(64) };
const child = (answer: object, evidence: object = proof) => ((_c: string, _a: string[], o: any) => {
  assert.equal(o.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(o.env.SUBSCRIPTION_DISPATCH_TOKEN, "fixture");
  return {status:0,stdout:JSON.stringify({answer:JSON.stringify(answer),...evidence})};
}) as any;
process.env.CLAUDE_CODE_OAUTH_TOKEN = "synthetic";
if (process.argv.includes("--live")) {
  const r = await runAgent(fixture,simulate(quota));
  if (r.decisions.length!==1 || r.decisions[0].id!=="C1" || r.decisions[0].verdict!=="reject") throw new Error("Unverified negative control");
  console.log("INFORMED_LEGACY_OK: false topic rejected by verified private reviewer.");
} else {
  assert.equal(primaryEnv(env).SUBSCRIPTION_DISPATCH_TOKEN,undefined);
  assert.equal(primaryEnv(env).RELAY_SOURCE_TOKEN,undefined);
  assert.equal(primaryEnv({...env,ANTHROPIC_API_KEY:"fake"}).ANTHROPIC_API_KEY,undefined);
  assert.ok(capped(quota));
  for(const event of [{type:"result",is_error:true,api_error_status:429}, {type:"result",is_error:true,result:"timeout"},
    {type:"result",is_error:true,result:"auth error"}, {type:"result",is_error:true,result:"You've hit your weekly limit",api_error_status:401},
    {type:"rate_limit_event",rate_limit_info:{status:"rejected",rateLimitType:"seven_day",overageInUse:true}},
    {type:"result",is_error:false,result:"You've hit your weekly limit"}]) assert.ok(!capped(event));
  let calls=0;
  const backup = (async () => {calls++;return rejected;}) as typeof legacyBackup;
  const ok={type:"result",subtype:"success",structured_output:rejected};
  assert.deepEqual(await runAgent(fixture,simulate(ok),backup),rejected);
  assert.equal(calls,0);
  await runAgent(fixture,simulate(quota),backup);
  assert.equal(calls,1);
  await assert.rejects(runAgent(fixture,simulate(quota),async()=>{throw new HandoffHeld();}),HandoffHeld);
  assert.deepEqual(await legacyBackup(fixture,"",env,child(rejected)),rejected);
  for (const evidence of [{...proof,opened:[urls[0],urls[0]]},{...proof,opened:[urls[0],"https://nih.gov.invalid"]},
    {...proof,searches:1},{...proof,evidenceDigest:"invalid"},{...proof,searched:false}])
    await assert.rejects(legacyBackup(fixture,"",env,child(rejected,evidence)),HandoffHeld);
  for (const answer of [{},{decisions:[]},{decisions:[{...rejected.decisions[0],id:"C2"}]}])
    await assert.rejects(legacyBackup(fixture,"",env,child(answer)),HandoffHeld);
  const content={...fixture,schema:factCheckSchema,input:{mode:"content_check"}};
  await assert.rejects(legacyBackup(content,"",env,child({verdict:"PASS",summary:"",issues:[],verified_sources:[]})),HandoffHeld);
  const schema={type:"object",properties:{value:{enum:["fixture"]}},required:["value"],additionalProperties:false};
  const noSearch={opened:[],searched:false,searches:0};
  for(const agent of ["playlist-curator","quality-coach","performance-analyst","social-copywriter","carousel-designer"] as const) {
    const task={agent,input:{},schema};
    assert.deepEqual(await legacyBackup(task,"",env,child({value:"fixture"},noSearch)),{value:"fixture"});
    await assert.rejects(legacyBackup(task,"",env,child({value:"fixture"})),HandoffHeld);
  }
  for(const agent of ["trend-scout","growth-strategist","ops-engineer","scriptwriter-long","editor-in-chief"] as const)
    await assert.rejects(legacyBackup({agent,input:{},schema},"",env,child({value:"fixture"},noSearch)),HandoffHeld);
  console.log("PASS: legacy routing, proof, schema, blocked roles, outages and credential isolation.");
}
