import assert from 'node:assert/strict';
import {localV3,localHero,cloudHero,reserve,CoolingLimit,UsageHold} from '../src/lib/meter.mjs';
const repo='cloudstrive6/informed-social-posting-automation';
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:repo+'/.github/workflows/flat.yml@refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'1',FLAT_MODE:'test',FLAT_V3_TEST:'1',INFORMED_LOCAL_LINK:'fake',RELAY_SOURCE_TOKEN:'fake'};
const real=Date.now;
try{
  Date.now=()=>1799002799000;
  assert(localV3(env)&&!localHero(env)&&!cloudHero(env));
  for(const key of Object.keys(env))assert(!localV3({...env,[key]:''}));
  assert(!localV3({...env,FLAT_MODE:'real'}));
  const check=(env,until)=>reserve({read:async()=>({value:{v:1,day:'2027-01-04',entries:[],cool:{kind:'held',until}}})},'f'.repeat(64),Date.now,async()=>{},{localHero:localV3(env)});
  await assert.rejects(check(env,1799002800000),CoolingLimit);
  for(const [e,u] of [[{...env,FLAT_MODE:'real'},1799002800000],[env,1799002800001]])
    await assert.rejects(check(e,u),x=>x instanceof UsageHold&&!(x instanceof CoolingLimit));
  Date.now=()=>1799002800000;
  assert(!localV3(env));
}finally{Date.now=real}
console.log('V3 scope, exact hold, isolation and expiry pass')
