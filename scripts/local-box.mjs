import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
export const repo='cloudstrive6/informed-social-posting-automation';
export const branch='codex/informed-local';
export const path=process.env.FLAT_V3_TEST==='1'?'/contents/v3-box.json':process.env.FLAT_MODE==='test'&&process.env.GITHUB_EVENT_NAME==='workflow_dispatch'?'/contents/hero-preview-box.json':'/contents/local-box.json';
export function seal(key,kind,id,data){
  const nonce=randomBytes(12), cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'base64'),nonce);
  cipher.setAAD(Buffer.from([repo,kind,id].join('/')));
  return Buffer.concat([nonce,cipher.update(JSON.stringify(data)),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
export function open(key,kind,id,body){
  if(!/^[a-f0-9]{32}$/.test(id)||typeof body!=='string'||body.length>44000000)throw Error('invalid frame');
  const raw=Buffer.from(body,'base64');
  const d=createDecipheriv('aes-256-gcm',Buffer.from(key,'base64'),raw.subarray(0,12));
  d.setAAD(Buffer.from([repo,kind,id].join('/')));
  d.setAuthTag(raw.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(raw.subarray(12,-16)),d.final()]));
}
export function box(token){
  async function api(route,method='GET',payload){
    const r=await fetch('https://api.github.com/repos/'+repo+route,{method,redirect:'error',signal:AbortSignal.timeout(45000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Cache-Control':'no-cache'},body:payload&&JSON.stringify(payload)});
    if(!r.ok)throw Error('mailbox HTTP '+r.status);
    return r.json();
  }
  return {
    api,
    async read(){
      const {content,sha}=await api(path+'?ref='+encodeURIComponent(branch));
      return {sha,...JSON.parse(Buffer.from(content,'base64'))};
    },
    async put(sha,entry){
      return api(path,'PUT',{branch,sha,message:'codex: private relay packet [skip ci]',content:Buffer.from(JSON.stringify(entry)).toString('base64')});
    },
    async send(sha,key,kind,id,data){
      const content=seal(key,kind,id,data);
      if(content.length>44000000)throw Error('packet too large');
      const blob=(await api('/git/blobs','POST',{content,encoding:'base64'})).sha;
      await this.put(sha,{kind,id,blob,at:Date.now()});
    },
    async receive(key,{id,kind,blob}){
      if(!/^[a-f0-9]{40}$/.test(blob))throw Error('invalid pointer');
      return open(key,kind,id,(await api('/git/blobs/'+blob)).content.replace(/\s/g,''));
    }
  };
}
export async function requestLocal(task,token,key,env=process.env){
  if(!key||!token||env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_ACTIONS!=='true')throw Error('relay unavailable');
  const full=env.FLAT_V3_TEST==='1' && env.FLAT_MODE==='test' && env.PIECE_ID==='L98' && env.CONTENT_DATE==='2027-01-03' && task.name==='flat-fact-check';
  const b=box(token), id=randomBytes(16).toString('hex'), start=Date.now();
  const entry=await b.read();
  if(entry.kind==='request'&&start-entry.at<(env.FLAT_V3_TEST==="1"?1500000:900000))throw Error('relay busy');
  await b.send(entry.sha,key,'request',id,{at:start,run:env.GITHUB_RUN_ID,sha:env.GITHUB_SHA,task});
  while(Date.now()-start<(full?1500000:900000)){
    await sleep(9000);
    const reply=await b.read();
    if(reply.id!==id)throw Error('relay changed');
    if(reply.kind==='reply'){
      const data=await b.receive(key,reply);
      if(!data.ok)throw Error('relay held');
      return data.result;
    }
  }
  throw Error('relay timeout');
}
