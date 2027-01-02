import assert from "node:assert/strict";
import {cloudV3, cloudHero, roomNow, charge, CoolingLimit, UsageHold} from "../src/lib/meter.mjs";
import {enoughRoom,topicHold} from "../src/flat/qualification.js";
import {privateReviewer} from "../src/flat/subscription.js";
const repo="cloudstrive6/informed-social-posting-automation";
const env={GITHUB_ACTIONS:"true",GITHUB_REPOSITORY:repo,GITHUB_REF:"refs/heads/main",
 GITHUB_WORKFLOW_REF:repo+"/.github/workflows/flat.yml@refs/heads/main",
 GITHUB_EVENT_NAME:"repository_dispatch",GITHUB_RUN_ATTEMPT:"1",FLAT_MODE:"test",FLAT_AUTO_V3:"1",
 FLAT_V3_TEST:"1",V3_TRANSPORT:"verified"};
assert(cloudV3(env)&&!cloudHero(env));
assert(cloudV3({...env,GITHUB_EVENT_NAME:"schedule"}));
for(const k of Object.keys(env)) assert(!cloudV3({...env,[k]:""}),k);
for(const invalid of [{GITHUB_EVENT_NAME:"workflow_dispatch"},{GITHUB_RUN_ATTEMPT:"2"},
 {FLAT_MODE:"real"},{INFORMED_LOCAL_LINK:"local"},{GITHUB_REF:"refs/heads/dev"}])
 assert(!cloudV3({...env,...invalid}));
const fake={...env,RELAY_SOURCE_TOKEN:"fake",CLAUDE_CODE_OAUTH_TOKEN:"test",FLAT_RELAY_PYTHON:"python",SUBSCRIPTION_DISPATCH_TOKEN:"fake"};
const ready={...fake,V3_DISPATCH_READY:"true"};
assert(enoughRoom(45,true,ready));
assert(!enoughRoom(44,true,ready));
assert(!enoughRoom(undefined,false,ready));
assert(!enoughRoom(70,true,fake));
assert(!enoughRoom(70,true,{...ready,FLAT_RELAY_PYTHON:""}));
assert(enoughRoom(70,false,env));
let state:any={v:1,day:"2027-01-02",entries:[],cool:{kind:"held",until:1799002800000}};
const now=Date.now,fetcher=globalThis.fetch;
try {
 Date.now=()=>Date.parse("2027-01-02T13:17:00Z");
 globalThis.fetch=async (url,o)=>{
   assert(String(url).startsWith("https://api.github.com/repos/"+repo+"/contents/informed-usage.json"));
   if(o?.method==="PUT")state=JSON.parse(Buffer.from(JSON.parse(String(o.body)).content,"base64").toString());
   return Response.json({sha:"fake",content:Buffer.from(JSON.stringify(state)).toString("base64")});
 };
 assert.equal(topicHold(state.cool,fake),undefined);
 assert.equal(topicHold(state.cool,{...fake,FLAT_AUTO_V3:""}),state.cool);
 assert.equal(await roomNow(fake),70);
 assert.equal(await roomNow({...fake,FLAT_AUTO_V3:""}),0);
 await assert.rejects(charge("claude","first",fake),CoolingLimit);
 let n=0;
 const send=(cmd:string,args:string[],opts:any)=>{
   assert.equal(opts.env.INFORMED_HERO_CLOUD,"verified");
   assert.equal(opts.env.CLAUDE_CODE_OAUTH_TOKEN,undefined);
   n++; return {status:0,stdout:JSON.stringify({opened:[],searches:0,answer:"{}"})};
 };
 const ask=privateReviewer(fake,send as any);
 await ask({name:"flat-lessons",system:"",input:{},schema:{},images:[]} as any);
 assert.equal(n,1);assert.equal(state.entries.length,1);
 assert.equal(state.entries[0].w,"flat");assert.equal(state.entries[0].outcome,"ok");
 assert.equal(await roomNow(fake),69);
 state.cool.until++;
 assert.equal(topicHold(state.cool,fake),state.cool);
 await assert.rejects(ask({name:"flat-lessons",system:"",input:{},schema:{},images:[]} as any),UsageHold);
 assert.equal(n,1);
 assert.equal(await roomNow(fake),0);
} finally {Date.now=now;globalThis.fetch=fetcher}
console.log("PASS private qualification, real/manual isolation, budget reset, holds, slim relay and accounting");
