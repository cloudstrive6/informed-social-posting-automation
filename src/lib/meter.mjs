import {createHmac,randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// Same implementation in the producer and private worker. Separate 90-start pools.
// Never write a prompt, credential, claim or topic to the ledger.
// The host consumes this credential before constructing any agent or tool environment.
const accountingToken=process.env.INFORMED_METER_TOKEN;
delete process.env.INFORMED_METER_TOKEN;
export const LIMIT=90;
// Scoped to the verified Hero recovery window. The global hold continues for other callers.
export function heroRun(env){
  return env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY==='cloudstrive6/informed-social-posting-automation'
    && env.GITHUB_EVENT_NAME==='repository_dispatch' && env.GITHUB_REF==='refs/heads/main'
    && env.GITHUB_WORKFLOW_REF===env.GITHUB_REPOSITORY+'/.github/workflows/flat-hero.yml@refs/heads/main'
    && env.FLAT_MODE==='real';
}
// Temporary verified desktop bridge. Only a manual V3 test on the default branch.
export function localV3(env){
  const repo='cloudstrive6/informed-social-posting-automation';
  return env.GITHUB_REPOSITORY===repo && env.GITHUB_ACTIONS==='true' && env.GITHUB_REF==='refs/heads/main'
    && env.GITHUB_EVENT_NAME==='workflow_dispatch' && env.GITHUB_RUN_ATTEMPT==='1'
    && env.GITHUB_WORKFLOW_REF===repo+'/.github/workflows/flat.yml@refs/heads/main'
    && env.FLAT_MODE==='test' && env.FLAT_V3_TEST==='1' && !!env.INFORMED_LOCAL_LINK
    && !!env.RELAY_SOURCE_TOKEN && Date.now()<1799002800000;
}
export function cloudHero(env){
  return heroRun(env)&&env.INFORMED_HERO_CLOUD==='verified';
}
export function cloudV3(env){
  const repo='cloudstrive6/informed-social-posting-automation';
  return env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY===repo && env.GITHUB_REF==='refs/heads/main'
    && env.GITHUB_WORKFLOW_REF===repo+'/.github/workflows/flat.yml@refs/heads/main'
    && ['schedule','repository_dispatch'].includes(env.GITHUB_EVENT_NAME) && env.GITHUB_RUN_ATTEMPT==='1'
    && env.FLAT_MODE==='test' && env.FLAT_AUTO_V3==='1' && env.FLAT_V3_TEST==='1'
    && env.V3_TRANSPORT==='verified' && !env.INFORMED_LOCAL_LINK;
}
export const cloudWorker=env=>cloudHero(env)||cloudV3(env);
export function localHero(env){
  if(env.FLAT_MODE==='test' && env.GITHUB_EVENT_NAME==='workflow_dispatch'){
    const repo='cloudstrive6/informed-social-posting-automation';
    return env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY===repo && env.GITHUB_REF==='refs/heads/main'
      && env.GITHUB_WORKFLOW_REF===repo+'/.github/workflows/flat-hero.yml@refs/heads/main' && env.GITHUB_RUN_ATTEMPT==='1'
      && env.PIECE_ID==='S60' && env.CONTENT_DATE==='2027-01-02'
      && !!env.INFORMED_LOCAL_LINK && !!env.RELAY_SOURCE_TOKEN
      && Date.now()>=Date.parse('2027-01-02T11:10:00Z') && Date.now()<Date.parse('2027-01-03T11:00:00Z');
  }
  return heroRun(env)&&!cloudHero(env)&&!!env.INFORMED_LOCAL_LINK&&Date.now()<1799002800000;
}
const branch='codex/informed-usage';
export class UsageHold extends Error {}
// A confirmed Claude limit is still cooling down: Claude is not called, but the private backup may be tried.
export class CoolingLimit extends UsageHold {constructor(until){super('Claude limit cooling down');this.until=until}}
export const dayOf=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Pacific/Auckland'}).format(now);
const hold=why=>{throw new UsageHold(why)};

// Per-workflow shares and the cooldown length live in config/channel.json under aiBudget (one place, no copies).
export function loadBudget(root=process.cwd()){
  let b;
  try{b=JSON.parse(readFileSync(join(root,'config','channel.json'),'utf8')).aiBudget}catch{hold('AI budget settings unreadable')}
  const ok=b&&b.shares&&typeof b.shares==='object'&&Number.isInteger(b.shares.other)&&b.shares.other>=0
    &&Object.values(b.shares).every(n=>Number.isInteger(n)&&n>=0&&n<=LIMIT)&&Number.isFinite(b.unknownLimitCooldownHours)&&b.unknownLimitCooldownHours>0;
  if(!ok)hold('AI budget settings invalid');
  return b;
}
// The workflow file name, as a share group: radar, daily, flat, analytics ... A name with no share of its own is "other".
export function workflowOf(env=process.env,budget){
  const m=/\/\.github\/workflows\/([a-z0-9-]+)\.ya?ml@/i.exec(env.GITHUB_WORKFLOW_REF||'');
  const name=m?m[1].toLowerCase():'';
  const shares=budget?.shares??{};
  if(Object.hasOwn(shares,name)&&name!=='other')return name;
  const head=name.split('-')[0];
  return head&&head!=='other'&&Object.hasOwn(shares,head)?head:'other';
}
// When a confirmed limit ends. Uses the reset the message gives; otherwise now plus the configured hours.
export function resetFrom(m,now,hours){
  const fallback=now+hours*3600000;
  const at=m?.rate_limit_info?.resetsAt;
  if(typeof at==='number'&&Number.isFinite(at)){
    const ms=at<1e12?at*1000:at;
    if(ms>now&&ms<=now+8*86400000)return Math.floor(ms);
  }
  const text=[m?.result,...(Array.isArray(m?.errors)?m.errors:[])].filter(x=>typeof x==='string').join(' ');
  const t=/resets\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*\((UTC|GMT)\)/i.exec(text);
  if(t){
    let h=Number(t[1])%12; if((t[3]||'').toLowerCase()==='pm')h+=12; if(!t[3]&&Number(t[1])===12)h=12;
    const d=new Date(now);
    let reset=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),h,Number(t[2]||0));
    if(reset<=now)reset+=86400000;
    if(reset-now<=2*86400000)return reset;
  }
  return fallback;
}
// A dated one-off allowance (aiBudget.oneOff: {day, workflow, extra}), for a finish-only run only: it adds extra starts to
// that workflow's share and to the day's limit on that Auckland day. Any other day, workflow or run kind, or any value
// that isn't exactly right, gives 0 and never a hold (the owner, 2026-12-17: one run to finish two voiced Shorts).
export const ONE_OFF_MOST=40;
export function oneOffExtra(budget,workflow,day,finishOnly){
  const o=budget?.oneOff;
  if(finishOnly!==true||!o||typeof o!=='object'||Array.isArray(o))return 0;
  if(Object.keys(o).some(k=>!['day','workflow','extra'].includes(k)))return 0;
  if(typeof o.day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(o.day)||o.day!==day)return 0;
  if(typeof o.workflow!=='string'||o.workflow==='other'||o.workflow!==workflow)return 0;
  if(!Number.isInteger(o.extra)||o.extra<=0||o.extra>ONE_OFF_MOST)return 0;
  return o.extra;
}
export function ledger(repo,token,request=fetch){
  if(!['cloudstrive6/informed-verifier','cloudstrive6/informed-social-posting-automation'].includes(repo)||!token)hold('accounting unavailable');
  const url='https://api.github.com/repos/'+repo+'/contents/informed-usage.json';
  async function api(path,opts={}){
    const res=await request(url+path,{redirect:'error',signal:AbortSignal.timeout(12000),...opts,
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','Cache-Control':'no-cache'}});
    return res;
  }
  return {
    async read(){
      const r=await api('?ref='+encodeURIComponent(branch));
      if(!r.ok)hold('accounting read failed');
      const {content,sha}=await r.json();
      if(!sha||!content)hold('missing accounting record');
      return {sha,value:JSON.parse(Buffer.from(content,'base64').toString('utf8'))};
    },
    async write(sha,value){
      const r=await api('',{method:'PUT',body:JSON.stringify({branch,sha,message:'codex: InforMed usage reservation [skip ci]',content:Buffer.from(JSON.stringify(value)).toString('base64')})});
      if(r.status===409)return false;
      if(!r.ok)hold('accounting update failed');
      return true;
    }
  };
}
export async function reserve(store,key,clock=Date.now,backoff=sleep,ctx={}){
  const id=randomUUID();
  for(let turn=0;turn<6;turn++){
    const {sha,value:s}=await store.read();
    const now=clock(),day=dayOf(now);
    if(!s||s.v!==1||!/^\d{4}-\d\d-\d\d$/.test(s.day)||s.day>day||!Array.isArray(s.entries)
      ||s.entries.some(e=>!e||!Number.isSafeInteger(e.at)||!e.id||!/^[a-f0-9]{64}$/.test(e.key)||(e.w!==undefined&&typeof e.w!=='string')||(e.x!==undefined&&e.x!==1))
      ||(s.cool!==undefined&&(!s.cool||!Number.isSafeInteger(s.cool.until)||!['limit','held'].includes(s.cool.kind))))hold('invalid accounting record');
    // A cooldown after a confirmed Claude limit outlives the day. Nothing is spent while it lasts.
    const cool=s.cool&&s.cool.until>now?s.cool:undefined;
    if(cool && !(ctx.cloudBackup && (cool.kind==='limit'||cool.until===1799002800000))){
      if(cool.kind==='limit'||(ctx.localHero&&cool.until===1799002800000))throw new CoolingLimit(cool.until);
      hold('Claude and the private backup are cooling down');
    }
    const entries=s.day===day?s.entries:[];
    const carry=s.day===day?(s.carry??0):0;
    if(!Number.isInteger(carry)||carry<0||carry>LIMIT)hold('invalid accounting carry');
    // One workflow can never use more than its share, so flat space cannot starve radar, daily, analytics or telegram.
    const w=ctx.workflow,cap=w&&ctx.budget?.shares?(ctx.budget.shares[w]??ctx.budget.shares.other):undefined;
    // A start a finish-only run takes above the normal limits is tagged x:1. Every normal limit counts untagged starts
    // only, so the one-off never takes another workflow's room; tagged starts count only against the one-off's extra.
    const normal=entries.filter(e=>e.x!==1),tagged=entries.length-normal.length;
    const extra=cap!==undefined?oneOffExtra(ctx.budget,w,day,ctx.finishOnly):0;
    const overDay=normal.length+carry>=LIMIT;
    const overShare=cap!==undefined&&normal.filter(e=>e.w===w).length>=cap;
    const above=(overDay||overShare)&&extra>0&&tagged<extra;
    if(overDay&&!above)hold('daily AI limit reached');
    if(overShare&&!above)hold('workflow share of the daily AI limit used');
    const prior=entries.filter(e=>e.key===key && e.outcome!=="ok");
    if(prior.length>=2)hold('identical task already retried');
    if(prior.length && prior[0].outcome!=="transient")hold("unchanged task needs corrected input");
    if(prior.length && now-prior.at(-1).at<3600000)hold('identical task cooling down');
    const reason=prior.length?'transient failure, one retry after 60 minute cooldown':'new input';
    const next={v:1,day,carry,...(cool?{cool}:{}),entries:[...entries,{key,id,at:now,...(w?{w}:{}),...(above?{x:1}:{})}]};
    if(await store.write(sha,next)){
      if(dayOf(clock())!==day)hold('date changed during reservation');
      return {id,used:next.entries.length+carry,reason};
    }
    await backoff(80*(1+turn)+Math.floor(Math.random()*120));
  }
  hold('concurrent accounting updates');
}
// A missing outcome (including crash or failed evidence) never permits an unchanged retry.
export async function record(store,id,outcome){
  if(!['ok','transient'].includes(outcome))return;
  for(let turn=0;turn<5;turn++){
    const {sha,value}=await store.read();
    const entry=value.entries.find(e=>e.id===id);
    if(!entry || entry.outcome)return;
    const entries=value.entries.map(e=>e.id===id?{...e,outcome}:e);
    if(await store.write(sha,{...value,entries}))return;
    await sleep(100*(turn+1));
  }
  hold('could not record outcome');
}
// Record a cooldown after a confirmed Claude limit ('limit': the private backup may still run) or after the private
// backup also held ('held': nothing runs). The longer end wins and 'held' is never downgraded while it lasts.
export async function setCooldown(store,until,kind,clock=Date.now,backoff=sleep){
  if(!['limit','held'].includes(kind)||!Number.isSafeInteger(until))hold('invalid cooldown');
  for(let turn=0;turn<5;turn++){
    const {sha,value}=await store.read();
    const now=clock(),cur=value.cool&&value.cool.until>now?value.cool:undefined;
    const merged={until:Math.max(until,cur?.until??0),kind:kind==='held'||cur?.kind==='held'?'held':'limit'};
    if(cur&&cur.until===merged.until&&cur.kind===merged.kind)return merged;
    if(await store.write(sha,{...value,cool:merged}))return merged;
    await backoff(100*(turn+1));
  }
  hold('could not record cooldown');
}
export async function currentCooldown(store,clock=Date.now){
  const {value}=await store.read();
  return value?.cool&&value.cool.until>clock()?value.cool:undefined;
}
// The same Claude ledger charge() uses, or undefined where there is none (a local run, another repository).
function claudeStore(env,request){
  if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_REPOSITORY!=='cloudstrive6/informed-social-posting-automation')return undefined;
  const token=accountingToken||env.RELAY_SOURCE_TOKEN||env.GH_TOKEN||env.GITHUB_TOKEN;
  return token?ledger(env.GITHUB_REPOSITORY,token,request):undefined;
}
// Free pre-check before any Claude work. Never throws: when the ledger cannot be read the real reservation decides.
export async function coolingNow(env=process.env,request=fetch,clock=Date.now){
  try{const store=claudeStore(env,request);return store?await currentCooldown(store,clock):undefined}catch{return undefined}
}
// How many more normal starts this workflow may make today: 0 in a cooldown, undefined when the ledger can't be read (the
// real reservation then decides). Free, and it reserves nothing. For work that is only worth starting when it can finish.
export async function roomNow(env=process.env,request=fetch,clock=Date.now){
  try{
    const store=claudeStore(env,request);if(!store)return undefined;
    const {value:s}=await store.read(),now=clock(),budget=loadBudget(),w=workflowOf(env,budget);
    if(s.cool&&s.cool.until>now&&!(((localHero(env)||localV3(env))&&s.cool.until===1799002800000)||(cloudWorker(env)&&(s.cool.kind==="limit"||s.cool.until===1799002800000))))return 0;
    const today=s.day===dayOf(now),normal=today?s.entries.filter(e=>e.x!==1):[],cap=budget.shares[w]??budget.shares.other;
    const left=Math.min(LIMIT-(today?s.carry??0:0)-normal.length,cap-normal.filter(e=>e.w===w).length);
    return Number.isInteger(left)?Math.max(0,left):undefined;
  }catch{return undefined}
}
// Called when Claude confirms its limit, or when the private handoff held. Never throws, never blocks the caller.
export async function noteLimit(kind,message,env=process.env,request=fetch,clock=Date.now){
  try{
    const store=claudeStore(env,request);
    if(!store)return undefined;
    const budget=loadBudget();
    // a limit on one model (seven_day_opus, seven_day_sonnet) must not stop every other model: no global cooldown
    if(kind==='limit'&&!['five_hour','seven_day',undefined].includes(message?.rate_limit_info?.rateLimitType))return undefined;
    // a held note only upgrades a cooldown that is still running (keeping its end); it never starts one
    if(kind==='held'){
      const cur=await currentCooldown(store,clock);
      if(!cur)return undefined;
      const r=await setCooldown(store,cur.until,'held',clock);
      console.error('[AI usage] Claude held cooldown until '+new Date(r.until).toISOString());
      return r;
    }
    // a held handoff with no message of its own keeps the reset time already recorded for the limit
    const known=message===undefined?await currentCooldown(store,clock):undefined;
    const until=known?known.until:resetFrom(message,clock(),budget.unknownLimitCooldownHours);
    const r=await setCooldown(store,until,kind,clock);
    console.error('[AI usage] Claude '+r.kind+' cooldown until '+new Date(r.until).toISOString());
    return r;
  }catch{console.error('[AI usage] cooldown not recorded');return undefined}
}
export async function chargeHero(identity,env=process.env){
  if(!cloudWorker(env))hold('unverified cloud worker');
  return charge('claude',['cloud-handoff',identity],env,true);
}
export async function charge(provider,identity,env=process.env,backup=false){
  if(env.GITHUB_ACTIONS!=='true')return;
  try {
    const repo=env.GITHUB_REPOSITORY;
    const expected=provider==='claude'?'cloudstrive6/informed-social-posting-automation':'cloudstrive6/informed-verifier';
    if(repo!==expected)hold('wrong accounting repository');
    const salt=env.INFORMED_METER_SALT||env.CLAUDE_CODE_OAUTH_TOKEN;
    if(!salt)hold('missing accounting identity');
    const key=createHmac('sha256',salt).update(JSON.stringify([provider,identity])).digest('hex');
    const store=ledger(repo,accountingToken || (provider==="claude" ? env.RELAY_SOURCE_TOKEN : undefined));
    const budget=provider==='claude'?loadBudget(env.GITHUB_WORKSPACE||process.cwd()):undefined;
    const result=await reserve(store,key,Date.now,sleep,{cloudBackup:backup&&cloudWorker(env),localHero:localHero(env)||localV3(env)||cloudWorker(env),workflow:budget?workflowOf(env,budget):undefined,budget,finishOnly:env.FLAT_FINISH_ONLY==='true'});
    console.error('[AI usage] '+provider+' '+result.used+'/'+LIMIT+' '+result.reason);
    return async outcome=>{
      try{await record(store,result.id,outcome)}
      catch{console.error('[AI usage] outcome unavailable, reservation retained')}
    };
  } catch(e){
    if(e instanceof UsageHold)throw e;
    hold('AI accounting unavailable');
  }
}
