import test from 'node:test';
import assert from 'node:assert/strict';
import {dayOf,reserve,record,charge,UsageHold,ledger} from './meter.mjs';
const start=Date.parse('2026-12-10T11:00:00Z');
function mock(carry=0){
 let value={v:1,day:dayOf(start),entries:[],carry},sha=0;
 return {read:async()=>({sha,value}),write:async(s,v)=>{if(s!==sha)return false;sha++;value=v;return true}};
}
const key='a'.repeat(64);
test('shared last slot, no refund on failure, Auckland reset',async()=>{
 const db=mock(74);
 const results=await Promise.allSettled([key,'b'.repeat(64)].map(k=>reserve(db,k,()=>start,async()=>{})));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(dayOf(start-1),'2026-12-10');
 await assert.rejects(reserve(db,key,()=>start+86399999),/daily/);
 assert.equal((await reserve(db,key,()=>start+86400000)).used,1);
});
test('identical input gets one delayed retry only',async()=>{
 const db=mock();
 const {id}=await reserve(db,key,()=>start);
 await assert.rejects(reserve(db,key,()=>start+3600000),/corrected input/);
 await record(db,id,'transient');
 await assert.rejects(reserve(db,key,()=>start+3599999),/cooling/);
 assert.match((await reserve(db,key,()=>start+3600000)).reason,/cooldown/);
 await assert.rejects(reserve(db,key,()=>start+7200000),/already/);
});
test('missing credentials, bad records, conflicts and repository mismatch stop calls',async()=>{
 await assert.rejects(charge('claude',[],{GITHUB_ACTIONS:'true'}),UsageHold);
 assert.throws(()=>ledger('cloudstrive6/informed-verifier',''),UsageHold);
 await assert.rejects(reserve(mock(-1),key,()=>start),UsageHold);
 await assert.rejects(reserve({...mock(),write:async()=>false},key,()=>start,async()=>{}),/concurrent/);
});
test('host reservation records only opaque identifiers and fails closed on denied writes',async()=>{
 const repo='cloudstrive6/informed-verifier';
 let saved;
 const store=ledger(repo,'synthetic',async(url,opts)=>{
   assert.match(url,/\/contents\/informed-usage\.json/);
   if(!opts.method)return Response.json({sha:'parent',content:Buffer.from(JSON.stringify({v:1,day:dayOf(start),entries:[]})).toString('base64')});
   saved=JSON.parse(opts.body);
   return new Response(null,{status:403});
 });
 await assert.rejects(reserve(store,key,()=>start),UsageHold);
 assert.equal(saved.branch,'codex/informed-usage');
 assert.equal(saved.sha,'parent');
 const row=JSON.parse(Buffer.from(saved.content,'base64')).entries[0];
 assert.deepEqual(Object.keys(row).sort(),['at','id','key']);
 assert.doesNotMatch(JSON.stringify(saved),/synthetic/);
});

test('completed work still counts and does not block a later independent request',async()=>{
 const db=mock();
 const {id}=await reserve(db,key,()=>start);
 await record(db,id,'ok');
 assert.equal((await reserve(db,key,()=>start+10)).used,2);
});
