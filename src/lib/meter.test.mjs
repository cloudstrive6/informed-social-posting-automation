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
 const db=mock(919);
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
 const budget={shares:{flat:920,other:1},unknownLimitCooldownHours:5,oneOff:{day:dayOf(start),workflow:'flat',extra:3}};
 const db=mock(919);
 await reserve(db,key,()=>start,async()=>{},{workflow:'flat',budget});
 await assert.rejects(reserve(db,'b'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget}),/daily AI limit/,'a normal run stops at 920');
 await reserve(db,'b'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await reserve(db,'c'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await reserve(db,'d'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true});
 await assert.rejects(reserve(db,'e'.repeat(64),()=>start,async()=>{},{workflow:'flat',budget,finishOnly:true}),/daily AI limit/,'920 plus the extra, never more');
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
// Review 5: starts above the normal limits are tagged x:1 and never take another workflow's room
const realBudget=async()=>{const {readFileSync}=await import('node:fs');return JSON.parse(readFileSync(new URL('../../config/channel.json',import.meta.url),'utf8')).aiBudget};
const today=(b,extra=30)=>({...b,oneOff:{day:dayOf(start),workflow:'flat',extra}});
const kk=(n,p='f')=>(Buffer.from(p).toString('hex')+String(n).padStart(8,'0')).padEnd(64,'0');
function seeded(rows){let value={v:1,day:dayOf(start),carry:0,entries:rows},sha=0;return {read:async()=>({sha,value}),write:async(s,v)=>{if(s!==sha)return false;sha++;value=v;return true}}}
const rows=(w,n,p)=>Array.from({length:n},(_,i)=>({key:kk(i,p),id:p+i,at:start,w,outcome:'ok'}));
const go=(db,k,w,b,finishOnly,at=start)=>reserve(db,k,()=>at,async()=>{},{workflow:w,budget:b,finishOnly});
test('one-off: after the whole extra is used, other workflows keep their normal room and normal flat stays held at its share',async()=>{
 const b=today(await realBudget());
 assert.equal(b.shares.flat,900);
 const db=seeded([...rows('flat',900,'a'),...rows('daily',3,'b')]);
 for(let i=0;i<30;i++)await go(db,kk(i,'c'),'flat',b,true);
 await assert.rejects(go(db,kk(99,'c'),'flat',b,true),/workflow share/,'the extra is 30, never more');
 const v=(await db.read()).value;
 assert.equal(v.entries.filter(e=>e.x===1).length,30,'every start above the share is tagged');
 assert.ok(v.entries.filter(e=>e.x===1).every(e=>e.w==='flat'));
 await assert.rejects(go(db,kk(1,'d'),'flat',b,false),/workflow share/,'a normal flat call is held at 900');
 for(const [w,p] of [['daily','e'],['radar','g'],['telegram','h']])await go(db,kk(0,p),w,b,false);
 for(let i=1;i<b.shares.radar;i++)await go(db,kk(i,'g'),'radar',b,false);
 await assert.rejects(go(db,kk(98,'g'),'radar',b,false),/workflow share/,'radar gets exactly its normal share');
 const room=920-(900+3+1+b.shares.radar+1);
 for(let i=1;i<=room;i++)await go(db,kk(i,'e'),'daily',b,false);
 await assert.rejects(go(db,kk(98,'e'),'daily',b,false),/daily AI limit/,'the day stops at 920 normal starts, not 920 minus the tagged ones');
 const v2=(await db.read()).value;
 assert.equal(v2.entries.filter(e=>!e.x).length,920,'the normal total is all 920'); assert.equal(v2.entries.length,950);
});
test('one-off: a finish-only run uses normal room first, and two finish-only runs get the extra once in total',async()=>{
 const b=today(await realBudget());
 const db=seeded([...rows('flat',895,'a'),...rows('daily',3,'b')]);
 for(let i=0;i<5;i++)await go(db,kk(i,'c'),'flat',b,true);
 assert.equal((await db.read()).value.entries.filter(e=>e.x===1).length,0,'within the share nothing is tagged');
 for(let i=0;i<18;i++)await go(db,kk(i,'r'),'flat',b,true);
 for(let i=0;i<12;i++)await go(db,kk(i,'s'),'flat',b,true);
 await assert.rejects(go(db,kk(12,'s'),'flat',b,true),/workflow share/,'the second run stops when the two together used 30');
 assert.equal((await db.read()).value.entries.filter(e=>e.x===1).length,30);
});
test('one-off: the day limit is also normal-only, and the next Auckland day carries nothing from tagged starts',async()=>{
 const b=today({...(await realBudget()),shares:{...(await realBudget()).shares,flat:920}});
 const db=seeded(rows('flat',920,'a'));
 await assert.rejects(go(db,kk(0,'c'),'flat',b,false),/daily AI limit/);
 for(let i=0;i<30;i++)await go(db,kk(i,'c'),'flat',b,true);
 await assert.rejects(go(db,kk(30,'c'),'flat',b,true),/daily AI limit/);
 const nb=await realBudget(),next=start+86400000;
 for(let i=0;i<900;i++)assert.equal((await go(db,kk(i,'n'),'flat',nb,false,next)).used,i+1,'a fresh day starts at 0');
 await assert.rejects(go(db,kk(900,'n'),'flat',nb,false,next),/workflow share/);
 const v=(await db.read()).value;
 assert.equal(v.carry,0); assert.equal(v.entries.filter(e=>e.x).length,0);
});
test('one-off: a tag other than 1 makes the record invalid',async()=>{
 for(const x of [0,2,'1',true])await assert.rejects(go(seeded([{...rows('flat',1,'a')[0],x}]),kk(0,'c'),'flat',await realBudget(),false),/invalid accounting record/,String(x));
});
