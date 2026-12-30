// Processor-only renderer (SwiftShader). HSD_CHROME = path to Chrome. node render.mjs still 2 12 22 32 | clip 10 15 24 out.mp4 | info
import http from 'http';import fs from 'fs';import path from 'path';import {spawn} from 'child_process';import {createRequire} from 'module';
const puppeteer=createRequire(process.env.HSD_PPTR||import.meta.url)('puppeteer-core');
const here=path.dirname((await import('url')).fileURLToPath(import.meta.url)),kit=process.env.HSD_KIT||path.join(path.dirname((await import('url')).fileURLToPath(import.meta.url)),'node_modules');
const type={'.js':'text/javascript','.html':'text/html','.ttf':'font/ttf','.json':'application/json'};
const srv=http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=u.startsWith('/nm/')?kit+u.slice(3):path.join(here,u);
  if(f.includes('..')||!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':type[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r)}).listen(0,'127.0.0.1');
await new Promise(r=>srv.on('listening',r));
const b=await puppeteer.launch({executablePath:process.env.HSD_CHROME,headless:true,protocolTimeout:110000,args:['--no-sandbox','--use-angle=swiftshader','--use-gl=angle','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--hide-scrollbars','--mute-audio']});
const [mode,...a]=process.argv.slice(2);
try{
  const p=await b.newPage();await p.setViewport({width:1080,height:1920});p.on('pageerror',e=>console.log('PAGEERROR',e.message));p.on('console',m=>['error','warn'].includes(m.type())&&!/GPU stall/.test(m.text())&&console.log(m.type(),m.text().slice(0,400)));
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`);await p.waitForFunction('window.ready===true',{timeout:60000});
  if(mode==='edges'){
    // Browser regression with the actual scene player, including unjoined cuts.
    const count=await p.evaluate(async requireAll=>{
      const {shots}=await (await fetch('scenes/shots.json')).json();
      const tl=await (await fetch('timeline.json')).json();
      const {cameraPlan}=await import('./camera.js');
      const {joins}=cameraPlan(shots,tl);
      if(!joins.length) throw Error('No active camera join tested');
      if(requireAll) for(const mode of ['dolly','track','into','out']){
        if(!joins.some(j=>j.mode===mode)) throw Error('Missing join '+mode);
      }
      const list=[...document.querySelectorAll('canvas')];
      if(list.length!==1) throw Error('Expected one native scene canvas');
      const [canvas]=list;
      let count=0;
      const proto=CanvasRenderingContext2D.prototype, original=proto.drawImage;
      proto.drawImage=function(source,...args){
        if(source instanceof HTMLCanvasElement) throw Error('Unexpected scene composite');
        return original.call(this,source,...args);
      };
      try{
        for(const shot of shots.slice(1)){
          const cut=Math.ceil(shot.t0*60-1e-8);
          for(const delta of [-6,-2,-1,0,1,2,6]){
            renderAt((cut+delta)/60);
            const style=getComputedStyle(canvas);
            if(document.querySelectorAll('canvas').length!==1 || canvas.width!==1080 || canvas.height!==1920 ||
               style.filter!=='none'||style.transform!=='none'||style.opacity!=='1'||style.display==='none'||
               canvas.clientWidth!==1080||canvas.clientHeight!==1920) throw Error('Non-native frame near '+shot.id);
            count++;
          }
        }
      }finally{proto.drawImage=original}
      return {frames:count,active:joins.length};
    },a.includes('all'));
    console.log('Sharp transition samples passed:',count);
  }
  if(mode=='info'){console.log(await p.evaluate(()=>{const g=document.querySelector('canvas').getContext('webgl2'),e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_RENDERER_WEBGL)}))}
  if(mode=='still'){for(const t of a){const t0=Date.now();await p.evaluate(t=>renderAt(t),+t);const n=`stills/${(a.tag||'s')}${String(Math.floor(+t/10)+1)}.jpg`;await p.screenshot({path:path.join(here,n),type:'jpeg',quality:92});console.log(n,Date.now()-t0,'ms')}}
  if(mode=='clip'){const[s,e,fps,out]=a,f=+fps;const ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-c:v','mjpeg','-r',fps,'-i','-','-vf','scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-crf','17','-preset','fast','-threads','3','-r',fps,path.join(here,out)],{stdio:['pipe','inherit','inherit']});
    const t0=Date.now(),n0=Math.round(s*f),n1=Math.round(e*f);for(let i=n0;i<n1;i++){await p.evaluate(t=>renderAt(t),i/f);const j=await p.screenshot({type:'jpeg',quality:95});if(!ff.stdin.write(j))await new Promise(r=>ff.stdin.once('drain',r))}
    ff.stdin.end();await new Promise(r=>ff.on('close',r));console.log(out,n1-n0,'frames',((Date.now()-t0)/(n1-n0)).toFixed(0),'ms/frame')}
  if(mode=='check'){ // measure every shot and write scenes/screen_report.json: what the frame shows against what the shot says it is about
    const P=await p.evaluate(()=>plan()),W=[],E=(await p.evaluate(()=>fits())),rows=[];
    for(const s of P.shots){const ts=[0.1,0.3,0.5,0.7,0.9].map(k=>s.t0+k*(s.t1-s.t0)).concat(P.keys.filter(k=>k>=s.t0&&k+0.15<s.t1).map(k=>k+0.15)).concat(s.ups||[]),R=[],K=[];
      for(const t of ts)R.push(await p.evaluate(t=>probe(t),t));for(const t of (P.hook?[.02,.35,.65,.95]:[]).map(k=>P.hook.t0+k*(P.hook.t1-P.hook.t0)).filter(t=>t>=s.t0&&t<s.t1))K.push(await p.evaluate(t=>probe(t),t));      // the hook's own moments: they never count in the shares below
      rows.push(...R,...K);const f=[...new Set(R.map(x=>x.focus))].filter(Boolean),at=x=>x.t.toFixed(1)+' s';
      if(R.some(x=>x.focus&&!x.found))W.push(`shot ${s.id}: its focus '${R.find(x=>x.focus&&!x.found).focus}' is not in the scene that was built`);
      const seen=R.filter(x=>x.found&&x.rect),hid=seen.filter(x=>x.h<0.004),big=seen.filter(x=>x.h>=0.004);
      if(seen.length&&hid.length>=seen.length*0.6)W.push(`shot ${s.id}: '${hid[0].focus}' is hidden or a speck for most of the shot (for example at ${at(hid[0])}). Name the thing the viewer is looking at, and change the focus over time with [[t, name], ...] when the subject changes`);
      else{const out=big.filter(x=>x.inFrame<0.5);if(big.length&&out.length>=big.length*0.4)W.push(`shot ${s.id}: '${out[0].focus}' is partly or wholly out of frame (for example at ${at(out[0])}, ${Math.round(out[0].inFrame*100)}% in frame). Aim the camera at it`);
        const mx=Math.max(0,...big.map(x=>x.h));if(big.length&&mx<0.045)W.push(`shot ${s.id}: '${big[0].focus}' is never taller than ${Math.round(mx*100)}% of the frame, too small to read on a phone. Move the camera closer or make it bigger`);
        const cov=big.filter(x=>x.capOver>0.3);if(cov.length>=2)W.push(`shot ${s.id}: the caption sits on '${cov[0].focus}' (for example at ${at(cov[0])}, the word "${cov[0].cap}"). Captions fill 66% to 78% of the frame height: frame the subject so its centre is above 55%`);}
      const hd=R.filter(x=>x.labOnHead);if(hd.length)W.push(`shot ${s.id}: the label pill sits on the person's head (for example at ${at(hd[0])}). Move the camera back or aim it higher, so the top of the hair is below 21% of the frame height`);
      const un=R.concat(K).find(x=>x.hook?.signs.length);if(un)W.push(`shot ${s.id}: the tag '${un.hook.signs[0]}' sits under the hook text at ${at(un)}. Keep every sign below 34% of the frame height until ${P.hook.t1.toFixed(1)} s, or show it after that`);
      const hk=R.concat(K).filter(x=>x.hookOnHead||x.hookOver>0.15);if(hk.length)W.push(`shot ${s.id}: the hook text covers ${hk[0].hookOnHead?"the person's head":`'${hk[0].focus}'`} (for example at ${at(hk[0])}). The hook text fills 20% to 33% of the frame height for the first ${P.hook.t1.toFixed(1)} s: frame the opening so the thing to look at sits below 34%`);
      const lost=[...new Set(R.flatMap(x=>x.tagsLost))];for(const g of lost)E.push(`shot ${s.id}: the tag '${g}' points at something far outside the picture, so it would sit on the wrong thing. Aim the camera so its point is in view, or drop the tag`);
      const off=[...new Set(R.flatMap(x=>x.tagsOff))];if(off.length)W.push(`shot ${s.id}: the tag '${off[0]}' had to be moved far to stay readable, so it no longer sits on the thing it names. Aim the camera so its point is in view, or change its point`);
      const bad=new Map();for(const x of R)for(const[g,why,name]of x.tagsBad)if(!bad.has(g))bad.set(g,[why,name,at(x)]);
      for(const[g,[why,name,when]]of bad)name?E.push(`the name '${g}' in shot ${s.id} is not on its thing at ${when}: the sign or its thing ${why}. Keep the thing in clear view while its name is up`):W.push(`shot ${s.id}: the tag '${g}' is on a thing, but at ${when} the sign or the thing ${why}`);
      for(const g of new Set(R.flatMap(x=>x.namesMoved)))if(!bad.has(g))E.push(`the name '${g}' in shot ${s.id} had to be moved off its thing to stay readable. Aim the camera so the thing is between 25% and 60% of the frame height while its name is up`);
      const low=R.reduce((a,x)=>a+x.fillLow,0)/R.length,all=R.reduce((a,x)=>a+x.fill,0)/R.length;
      if(low<0.1)W.push(`shot ${s.id}: the bottom quarter of the frame is empty (${Math.round(low*100)}% filled). Put the floor, a surface or part of the subject there, or move the camera`);
      const flat=R.filter(x=>x.fill<0.04);
      if(flat.length>=2&&flat.length>=R.length*0.3)E.push(`shot ${s.id}: the frame is one flat colour at ${flat.slice(0,3).map(at).join(', ')}. Something is filling the view or the camera is inside a shape: check the size of every object near the camera and where the camera stands`);
      else if(all<0.12)W.push(`shot ${s.id}: almost the whole frame is empty background (${Math.round(all*100)}% filled). Move the camera closer`);}
    const L=await p.evaluate(()=>loopGap());if(L.mean>9||L.changed>.12)W.push(`the last picture is not the first one: ${Math.round(L.changed*100)}% of the frame differs. A Short plays in a loop, so end in the opening place with the same camera, light, pose and number of things`);
    fs.writeFileSync(path.join(here,'scenes','screen_report.json'),JSON.stringify({errors:E,warnings:W,loop:L,samples:rows},null,1));console.log('SCREEN_CHECK',E.length,'errors',W.length,'warnings');for(const x of E.concat(W))console.log(' -',x)}
  if(mode=='covers'){ // covers <script.json> <cover_t.txt> <times.json>: keeps the chosen second when its picture can be a cover, or takes the nearest one that can. It never stops the film
    const words=JSON.parse(fs.readFileSync(a[0],'utf8')).cover.words,want=+fs.readFileSync(a[1],'utf8'),lines=JSON.parse(fs.readFileSync(a[2],'utf8')),shots=(await p.evaluate(()=>plan())).shots,home=shots.find(s=>want<s.t1)?.id;
    const first=await p.evaluate((t,w)=>coverFit(t,w),want,words);let best=first.bad.length?null:first,n=1;
    if(!best){// Short lines may have only a sample 150 ms after a cut. Also test the
      // settled middle of each eligible shot within its permitted cover line.
      const middles=shots.map(s=>+((s.t0+s.t1)/2).toFixed(2)).filter(t=>lines.some(([x,y])=>t>=x&&t<y));
      const ts=lines.flatMap(([x,y])=>Array.from({length:Math.max(1,Math.floor((y-x-.3)/.7))},(_,i)=>+(x+.15+i*.7).toFixed(2))).concat(first.bad.includes("camera in transit")?middles:[]).sort((x,y)=>Math.abs(x-want)-Math.abs(y-want)).slice(0,30),good=[],settled=[];
      for(const t of ts){n++;const c=await p.evaluate((t,w)=>coverFit(t,w),t,words);if(!c.bad.length)good.push(c);if(!c.bad.includes('camera in transit'))settled.push(c)}
      const rank=c=>(c.shot===home?2:0)+(c.face>=.07&&c.face<=.34?1.5:0)-Math.abs(c.t-want)/40;best=good.sort((x,y)=>rank(y)-rank(x))[0];if(!best&&first.bad.includes('camera in transit')&&settled.length){const c=settled[0];best=c;console.log('COVER_CHECK settled fallback warnings:',c.bad.join('; ')); } }
    if(best&&best!==first)fs.writeFileSync(a[1],best.t.toFixed(2)+'\n');console.log('COVER_CHECK',best===first?'the chosen picture passes':best?`moved: ${first.bad.join('; ')}`:`no picture passes, so the chosen one stays: ${first.bad.join('; ')}`,`(${n} looked at)`)}
  if(mode=='cover'){ // cover <seconds> <script.json> <out.jpg>: the words come from the script file, never from the command line
    const words=JSON.parse(fs.readFileSync(a[1],'utf8')).cover.words,px=await p.evaluate((t,w)=>cover(t,w),+a[0],words);if(!px)throw new Error('the cover words do not fit');
    await p.screenshot({path:path.resolve(a[2]),type:'jpeg',quality:93});console.log('COVER',px,'px')}
  if(mode=='sheet'){ // contact sheets for the picture review: three moments of every shot, 8 to a sheet, each stamped with its time
    const P=await p.evaluate(()=>plan()),dir=path.join(here,'sheets');fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir);let n=0;const list=[];
    await p.evaluate(()=>{const d=document.createElement('div');d.id='stamp';d.style.cssText='position:absolute;left:0;top:0;z-index:99;background:#000;color:#fff;font:600 54px sans-serif;padding:6px 16px';document.body.appendChild(d)});
    for(const s of P.shots)for(const k of (s.t1-s.t0>3.2?[0.08,0.3,0.55,0.8,0.96]:[0.12,0.5,0.9])){const t=s.t0+k*(s.t1-s.t0);await p.evaluate((t,l)=>{renderAt(t);document.getElementById('stamp').textContent=l},t,`${t.toFixed(1)} s  shot ${s.id}`);
      await p.screenshot({path:path.join(dir,`f${String(n++).padStart(3,'0')}.jpg`),type:'jpeg',quality:88});list.push({n:n-1,t:+t.toFixed(2),shot:s.id})}
    await new Promise(r=>spawn('ffmpeg',['-v','error','-y','-framerate','1','-i',path.join(dir,'f%03d.jpg'),'-vf','scale=384:-2,tile=4x2:padding=6:color=white','-q:v','3',path.join(dir,'sheet%02d.jpg')],{stdio:'inherit'}).on('close',r));
    for(const f of fs.readdirSync(dir))if(f.startsWith('f'))fs.unlinkSync(path.join(dir,f));
    // full-size looks: the first two seconds, and every shot with the person in it (small sheets once hid a hand sunk in a table)
    const full=[0.05,0.9,1.8].map(t=>({t,shot:(P.shots.find(s=>t<s.t1)||P.shots[0]).id}));for(const s of P.shots)if(s.person)for(const k of [0.35,0.75])full.push({t:s.t0+k*(s.t1-s.t0),shot:s.id});
    const big=[];for(const f of full.slice(0,16)){await p.evaluate((t,l)=>{renderAt(t);document.getElementById('stamp').textContent=l},f.t,`${f.t.toFixed(1)} s  shot ${f.shot}`);const n=`full${String(big.length).padStart(2,'0')}.jpg`;await p.screenshot({path:path.join(dir,n),type:'jpeg',quality:86});big.push({file:n,t:+f.t.toFixed(2),shot:f.shot})}
    fs.writeFileSync(path.join(dir,'full.json'),JSON.stringify(big));fs.writeFileSync(path.join(dir,'frames.json'),JSON.stringify(list));console.log('SHEETS',fs.readdirSync(dir).filter(f=>/^sheet/.test(f)).length,'sheets',n,'frames',big.length,'full size')}
}finally{await b.close();srv.close()}
