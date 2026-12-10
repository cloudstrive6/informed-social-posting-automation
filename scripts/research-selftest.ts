import assert from "node:assert/strict";
import { legacyBackup, HandoffHeld } from "../src/lib/legacySubscription.js";
import { radarSchema } from "../src/lib/schemas.js";

const growth = { agent: "growth-strategist" as const, web:true, input:{demo:"private-control"},
  schema:{type:"object",additionalProperties:false,required:["playbook_markdown","experiments"],
    properties:{playbook_markdown:{type:"string",enum:["private-control"]},experiments:{type:"array",items:{
       type:"object",required:["status"],additionalProperties:false,properties:{status:{type:"string",enum:["running"]}}}}}}};
const answer={playbook_markdown:"private-control",experiments:[{status:"running"}]};
const env={GITHUB_REF:"refs/heads/main",GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:"cloudstrive6/informed-social-posting-automation",
  SUBSCRIPTION_DISPATCH_TOKEN:"fixture",LEGACY_RELAY_PYTHON:"fixture"};
const pages=[1,2].map(i=>"https://support.google.com/youtube/answer/"+i);
const child=(out:object,opened:string[],searches=opened.length)=> (()=>({status:0,stdout:JSON.stringify({
  answer:JSON.stringify(out),searched:true,searches,opened,evidenceDigest:"b".repeat(64)})})) as any;
if(process.argv.includes("--live")){
  const out=await legacyBackup(growth,"Read-only control. Do not advise or create a playbook. Copy input.demo into playbook_markdown, return a single placeholder experiment with status running. Cite the two verified policy pages in citations.");
  assert.deepEqual(out,answer);
  console.log("INFORMED_RESEARCH_OK: public Help pages verified and offline control returned.");
} else {
  assert.deepEqual(await legacyBackup(growth,"",env,child(answer,pages)),answer);
  for(const urls of [pages.slice(0,1),[pages[0],pages[0]+"?hl=en"],[pages[0],"https://example.org"]])
    await assert.rejects(legacyBackup(growth,"",env,child(answer,urls)),HandoffHeld);
  const task={agent:"trend-scout" as const,web:true,schema:radarSchema,input:{signals:[]}};
  const urls=Array.from({length:8},(_,i)=>"https://www.fda.gov/fixture-"+i);
  const out={summary:"test",candidates:Array.from({length:12},(_,i)=>({topic:"Fixture "+i,angle:"x",keywords:[],stage:"rising",momentum:10,
    predicted_peak:"x",why_now:"x",competition:"high",evidence:i<8?[{source:"fixture",url:urls[i],signal:"test"}]:[],safety:"reject",formats:[]}))};
  assert.deepEqual(await legacyBackup(task,"",env,child(out,urls)),out);
  await assert.rejects(legacyBackup(task,"",env,child(out,urls,7)),HandoffHeld);
  out.candidates[1].evidence[0].url=pages[0];
  await assert.rejects(legacyBackup(task,"",env,child(out,urls)),HandoffHeld);
  console.log("PASS: public research role contracts and insufficient evidence holds.");
}
