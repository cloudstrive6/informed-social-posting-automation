// Silent, private animatic. Only the kit draws medical information, warnings and captions.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {openKit} from '../../src/flat/kit/lib/browser.mjs'
import {buildPlan} from '../../src/flat/kit/lib/plan.mjs'

const here=path.dirname(fileURLToPath(import.meta.url))
export function player(){
  const kit=path.join(here,'../hsd')
  const three=process.env.THREE_BUILD||path.join(kit,'node_modules/three/build')
  const uri=(type,data)=>'data:'+type+';base64,'+Buffer.from(data).toString('base64')
  const core=uri('text/javascript',fs.readFileSync(path.join(three,'three.core.js')))
  const module=uri('text/javascript',fs.readFileSync(path.join(three,'three.module.js'),'utf8').replaceAll('./three.core.js',core))
  return ['opening','rooms','food','cast','studio','interior','special','director']
    .map(n=>fs.readFileSync(path.join(here,n+'.js'),'utf8')).join('\n')
    .replace('../three.module.js',module)
    .replace('Oswald-Bold.ttf',uri('font/ttf',fs.readFileSync(path.join(kit,'fonts/Oswald-Bold.ttf'))))
    .replace('logo-white.png',uri('image/png',fs.readFileSync(path.join(kit,'assets/logo-white.png'))))
}

export function setting(s){
  if(s.part!=='look'||s.care!=='none'||s.limits.length||s.fore||s.peak!=null||
     Object.keys(s.props).some(k=>k!=='world'&&s.props[k]))return null
  return new Map([['lab','lab.day.think'],['bedroom','bedroom.night.sleep'],
    ['consult','clinic.day.think'],['desk','office.day.think']]).get(s.world)||null
}

// Only direct non-medical establishing shots. Keep authored actions and safety
// shots on the kit clock. Never use the frame index as a proxy for speech.
export function spokenPlan(plan,sets){
  const words=plan.captions.flatMap(c=>c.words)
  const targets={lab:/^(lab|laboratory|sample|samples|researcher|researchers)$/,bedroom:/^(sleep|sleeping|bed|asleep|night)$/,consult:/^(clinic|doctor|prescriber|appointment|visit)$/,desk:/^(office|desk|work|working)$/}
  return plan.shots.map((s,i)=>{
    if(!sets[i])return null
    const span=s.t1-s.t0
    const beat=words.find(w=>w.start>=s.t0 && w.start<s.t1 && targets[s.world]?.test(w.w.toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g,'')))
    const at=beat ? (beat.start-s.t0)/span : null
    // Start already framed for an early word. Never race to a late reveal.
    const view=at!==null ? (at<.28?'medium':'wide') : /wide|pull|out/.test(s.camera||'')?'wide':/side|track|arc/.test(s.camera||'')?'side':'medium'
    return {view,at:at!==null && at>=.28 && at<=.78 && span>=1.8 ? at:null}
  })
}

export async function installV3(page,plan,kit,source=player()){
    const sets=plan.shots.map(setting)
    if(plan.W!==1920||plan.H!==1080||!sets.some(Boolean))throw Error('No eligible V3 scene')
    await page.evaluate(async({plan,sets,marks})=>{
      await K.open(plan)
      window.INFO={ep:'generated',background:true,marks,plan:sets.map((x,i)=>[x||'lab.day.think',marks[i]?.view||'medium']),
        timing:[...plan.shots.map(s=>s.t0*60),plan.N]}
      window.used=new Set()
      const draw=K.drawScene
      K.drawScene=function(scene,t,...args){
        const i=K.cur
        if(!sets[i])return draw.call(this,scene,t,...args)
        const s=plan.shots[i]
        const image=window.frame(Math.max(s.t0+.0001,Math.min(t,s.t1-.0001)))
        K.ctx.drawImage(image,0,0)
        window.used.add(i)
      }
    },{plan,sets,marks:spokenPlan(plan,sets)})
    await page.addScriptTag({type:'module',content:source})
    await page.waitForFunction(()=>window.ready,null,{timeout:30000}).catch(e=>{throw Error(kit.errors[0]?.slice(0,150)||e.message)})
}

export async function preview({script,timing,shots},dir,sample=false){
  const {plan,problems}=buildPlan(script,timing,shots)
  if(script.kind!=='long'||problems.length||!plan||plan.W!==1920||plan.H!==1080)throw Error('Invalid wide plan')
  const sets=plan.shots.map(setting)
  if(!sets.some(Boolean))throw Error('No matching V3 sets')
  const kit=await openKit({cinematic:true})
  let enc
  try{
    const page=await kit.page()
    await installV3(page,plan,kit)
    const frames=sample?[...new Set([0,...plan.shots.flatMap((s,i)=>sets[i]?
      [Math.floor((s.t0+s.t1)*30),Math.ceil(s.t1*60)-1]:[]),plan.N-1])].sort((a,b)=>a-b):null
    const count=frames?.length??plan.N
    const file=path.join(dir,sample?'sample.mp4':'animatic.mp4')
    enc=spawn('ffmpeg',['-loglevel','error','-n','-framerate','60','-f','image2pipe','-c:v','mjpeg','-i','-','-an','-c:v','libx264','-threads','2','-pix_fmt','yuv420p',file],{stdio:['pipe','ignore','inherit']})
    const done=once(enc,'close')
    enc.stdin.on('error',()=>{})
    for(let n=0;n<count;n++){
      const data=await page.evaluate(i=>{
        K.renderAt(i/60)
        return K.ctx.canvas.toDataURL('image/jpeg',.96).split(',')[1]
      },frames?.[n]??n)
      if(kit.errors.length||enc.stdin.destroyed)throw Error('Preview interrupted')
      await new Promise((resolve,reject)=>enc.stdin.write(Buffer.from(data,'base64'),e=>e?reject(e):resolve()))
    }
    enc.stdin.end()
    const used=await page.evaluate(()=>window.used.size)
    if((await done)[0])throw Error('Encoding failed')
    const [video]=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames,width,height,avg_frame_rate','-of','json',file],{encoding:'utf8'})).streams
    if(!used||Number(video.nb_frames)!==count||video.width!==1920||video.height!==1080||video.avg_frame_rate!=='60/1')throw Error('Incomplete preview')
    console.log(JSON.stringify({sample,frames:count,shots:sets.length,cinematic:used}))
  }finally{enc?.kill();await kit.close()}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const data=[];for await(const chunk of process.stdin)data.push(chunk)
  await preview(JSON.parse(Buffer.concat(data)),process.argv[2],process.argv[3]==='sample')
}
