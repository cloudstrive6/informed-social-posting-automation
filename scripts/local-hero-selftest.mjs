import assert from 'node:assert/strict';
import {localHero,reserve,UsageHold,CoolingLimit} from '../src/lib/meter.mjs';
const repo='cloudstrive6/informed-social-posting-automation';
const env={GITHUB_REPOSITORY:repo,GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'repository_dispatch',GITHUB_REF:'refs/heads/main',
 GITHUB_WORKFLOW_REF:repo+'/.github/workflows/flat-hero.yml@refs/heads/main',FLAT_MODE:'real',INFORMED_LOCAL_LINK:'fixture'};
const until=1799002800000;
assert.equal(localHero(env),Date.now()<until);
for (const k of Object.keys(env))assert.equal(localHero({...env,[k]:''}),false);
for(const [enabled,end,allowed] of [[false,until,false],[true,until,true],[true,until+1,false]]){
 const store={read:async()=>({sha:'fixture',value:{v:1,day:'2026-12-30',entries:[],cool:{kind:'held',until:end}}}),write:async()=>assert.fail('changed hold')};
 await assert.rejects(reserve(store,'test',()=>until-1000,async()=>{},{localHero:enabled}),err=>err instanceof UsageHold && (err instanceof CoolingLimit)===allowed);
}
console.log('PASS scoped Hero activation, held and unrelated quota windows');
