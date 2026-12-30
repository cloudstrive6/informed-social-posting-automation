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
import {cloudHero,dayOf} from '../src/lib/meter.mjs';
const cloud={...env,INFORMED_HERO_CLOUD:'verified'};
assert.equal(cloudHero(cloud),true);
assert.equal(localHero(cloud),false);
assert.equal(cloudHero({...cloud,INFORMED_LOCAL_LINK:''}),true);
assert.equal(cloudHero({...cloud,GITHUB_EVENT_NAME:'workflow_dispatch'}),false);
assert.equal(cloudHero({...cloud,GITHUB_REF:'refs/heads/dev'}),false);
assert.equal(cloudHero({...cloud,FLAT_MODE:'test'}),false);
const now=until+1000;
const future={kind:'limit',until:now+3600000};
const state={v:1,day:dayOf(now),cool:future,entries:[]};
const store={read:async()=>({sha:'test',value:state}),write:async(sha,v)=>{Object.assign(state,v);return true;}};
const ctx={workflow:'flat',budget:{shares:{flat:1,other:1}},cloudBackup:true};
const attempt=(args=ctx)=>reserve(store,'a'.repeat(64),()=>now,async()=>{},args);
await assert.rejects(attempt({...ctx,cloudBackup:false}),CoolingLimit);
assert.equal((await attempt()).used,1);
assert.deepEqual(state.cool,future);
await assert.rejects(attempt(),/workflow share/);
state.entries=[];state.cool={...future,kind:'held'};
await assert.rejects(attempt(),/cooling down/);
assert.equal(state.entries.length,0);
console.log('PASS cloud priority, expiry, daily share and preservation of quota');
