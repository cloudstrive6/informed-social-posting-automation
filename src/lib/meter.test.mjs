import test from 'node:test';
import assert from 'node:assert/strict';
import {dayOf,reserve,record,charge,UsageHold,ledger,oneOffExtra} from './meter.mjs';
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

test('a workflow share stops one workflow without touching the others, and a cooldown stops every start until its reset',async()=>{
 const {CoolingLimit,setCooldown}=await import('./meter.mjs');
 const budget={shares:{flat:2,radar:1,other:1},unknownLimitCooldownHours:5};
 const db=mock();
 const at=n=>start+n;
 await reserve(db,'1'.repeat(64),()=>at(0),async()=>{},{workflow:'flat',budget});
 await reserve(db,'2'.repeat(64),()=>at(0),async()=>{},{workflow:'flat',budget});
 await assert.rejects(reserve(db,'3'.repeat(64),()=>at(0),async()=>{},{workflow:'flat',budget}),/workflow share/);
 await reserve(db,'4'.repeat(64),()=>at(0),async()=>{},{workflow:'radar',budget});
 assert.deepEqual((await db.read()).value.entries.map(e=>e.w),['flat','flat','radar']);
 await setCooldown(db,start+7200000,'limit',()=>start,async()=>{});
 await assert.rejects(reserve(db,'5'.repeat(64),()=>at(60000),async()=>{},{workflow:'radar',budget}),CoolingLimit);
 assert.equal((await db.read()).value.entries.length,3);
 await setCooldown(db,start+7200000,'held',()=>start,async()=>{});
 await assert.rejects(reserve(db,'5'.repeat(64),()=>at(60000),async()=>{},{workflow:'radar',budget}),e=>e instanceof UsageHold&&!(e instanceof CoolingLimit));
});
// 2026-12-17, the owner: one finish-only run above the day's cap, to finish two voiced Shorts. The allowance is dated,
// for one workflow, and for a finish-only run only; anything else about it gives nothing and never a hold
test('one-off allowance: only its day, its workflow and a finish-only run',async()=>{
 const day=dayOf(start),budget={shares:{flat:2,daily:2,other:1},unknownLimitCooldownHours:5,oneOff:{day,workflow:'flat',extra:2}};
 const k=n=>String(n).repeat(64).slice(0,64);
 const db=mock();
 for(const n of [1,2])await reserve(db,k(n),()=>start,async()=>{},{workflow:'flat',budget});
 await assert.rejects(reserve(db,k(3),()=>start,async()=>{},{workflow:'flat',budget}),/workflow share/,'a normal run keeps the share');
 await assert.rejects(reserve(db,k(3),()=>start,async()=>{},{workflow:'daily',budget,finishOnly:true}).then(()=>reserve(db,k(4),()=>start,async()=>{},{workflow:'daily',budget,finishOnly:true})).then(()=>reserve(db,k(5),()=>start,async()=>{},{workflow:'daily',budget,finishOnly:true})),/workflow share/,'another workflow gets nothing');
 for(const n of [6,7])await reserve(db,k(n),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await assert.rejects(reserve(db,k(8),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true}),/workflow share/,'never more than the share plus the extra');
 const next=mock();
 await reserve(next,k(1),()=>start+86400000,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await reserve(next,k(2),()=>start+86400000,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await assert.rejects(reserve(next,k(3),()=>start+86400000,async()=>{},{workflow:'flat',budget,finishOnly:true}),/workflow share/,'the next day it has expired');
});
test('one-off allowance: it raises the day limit for its run only',async()=>{
 const budget={shares:{flat:75,other:1},unknownLimitCooldownHours:5,oneOff:{day:dayOf(start),workflow:'flat',extra:3}};
 const db=mock(74);
 await reserve(db,key,()=>start,async()=>{},{workflow:'flat',budget});
 await assert.rejects(reserve(db,'b'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget}),/daily AI limit/,'a normal run stops at 75');
 await reserve(db,'b'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await reserve(db,'c'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await reserve(db,'d'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await assert.rejects(reserve(db,'e'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true}),/daily AI limit/,'75 plus the extra, never more');
});
test('one-off allowance: an invalid or expired value gives nothing',()=>{
 const day=dayOf(start),b=o=>({shares:{flat:1,other:1},unknownLimitCooldownHours:5,oneOff:o});
 assert.equal(oneOffExtra(b({day,workflow:'flat',extra:30}),'flat',day,true),30);
 for(const o of [undefined,null,[],{day,workflow:'flat',extra:0},{day,workflow:'flat',extra:41},{day,workflow:'flat',extra:'30'},{day,workflow:'flat',extra:2.5},
   {day:'2026-12-7',workflow:'flat',extra:3},{day:day+'x',workflow:'flat',extra:3},{day,workflow:'other',extra:3},{day,workflow:'flat',extra:3,more:1},{workflow:'flat',extra:3}])
   assert.equal(oneOffExtra(b(o),'flat',day,true),0,JSON.stringify(o));
 assert.equal(oneOffExtra(b({day:'2026-12-09',workflow:'flat',extra:3}),'flat',day,true),0,'another day');
 assert.equal(oneOffExtra(b({day,workflow:'flat',extra:3}),'daily',day,true),0,'another workflow');
 for(const f of [false,undefined,'true',1])assert.equal(oneOffExtra(b({day,workflow:'flat',extra:3}),'flat',day,f),0,`run kind ${f}`);
});
