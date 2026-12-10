import {createHmac,randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';

// Same implementation in the producer and private worker. Separate 75-start pools.
// Never write a prompt, credential, claim or topic to the ledger.
// The host consumes this credential before constructing any agent or tool environment.
const accountingToken=process.env.INFORMED_METER_TOKEN;
delete process.env.INFORMED_METER_TOKEN;
export const LIMIT=75;
const branch='codex/informed-usage';
export class UsageHold extends Error {}
export const dayOf=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Pacific/Auckland'}).format(now);
const hold=why=>{throw new UsageHold(why)};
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
export async function reserve(store,key,clock=Date.now,backoff=sleep){
  const id=randomUUID();
  for(let turn=0;turn<6;turn++){
    const {sha,value:s}=await store.read();
    const now=clock(),day=dayOf(now);
    if(!s||s.v!==1||!/^\d{4}-\d\d-\d\d$/.test(s.day)||s.day>day||!Array.isArray(s.entries)
      ||s.entries.some(e=>!e||!Number.isSafeInteger(e.at)||!e.id||!/^[a-f0-9]{64}$/.test(e.key)))hold('invalid accounting record');
    const entries=s.day===day?s.entries:[];
    const carry=s.day===day?(s.carry??0):0;
    if(!Number.isInteger(carry)||carry<0||carry>LIMIT)hold('invalid accounting carry');
    if(entries.length+carry>=LIMIT)hold('daily AI limit reached');
    const prior=entries.filter(e=>e.key===key && e.outcome!=="ok");
    if(prior.length>=2)hold('identical task already retried');
    if(prior.length && prior[0].outcome!=="transient")hold("unchanged task needs corrected input");
    if(prior.length && now-prior.at(-1).at<3600000)hold('identical task cooling down');
    const reason=prior.length?'transient failure, one retry after 60 minute cooldown':'new input';
    const next={v:1,day,carry,entries:[...entries,{key,id,at:now}]};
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
export async function charge(provider,identity,env=process.env){
  if(env.GITHUB_ACTIONS!=='true')return;
  try {
    const repo=env.GITHUB_REPOSITORY;
    const expected=provider==='claude'?'cloudstrive6/informed-social-posting-automation':'cloudstrive6/informed-verifier';
    if(repo!==expected)hold('wrong accounting repository');
    const salt=env.INFORMED_METER_SALT||env.CLAUDE_CODE_OAUTH_TOKEN;
    if(!salt)hold('missing accounting identity');
    const key=createHmac('sha256',salt).update(JSON.stringify([provider,identity])).digest('hex');
    const store=ledger(repo,accountingToken || (provider==="claude" ? env.RELAY_SOURCE_TOKEN : undefined));
    const result=await reserve(store,key);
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
