// Processor-only renderer (SwiftShader). HSD_CHROME = path to Chrome. node render.mjs still 2 12 22 32 | clip 10 15 24 out.mp4 | info
import http from 'http';import fs from 'fs';import path from 'path';import {spawn} from 'child_process';import {createRequire} from 'module';
const puppeteer=createRequire(import.meta.url)('puppeteer-core');
const here=path.dirname((await import('url')).fileURLToPath(import.meta.url)),kit=path.join(path.dirname((await import('url')).fileURLToPath(import.meta.url)),'node_modules');
const type={'.js':'text/javascript','.html':'text/html','.ttf':'font/ttf','.json':'application/json'};
const srv=http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=u.startsWith('/nm/')?kit+u.slice(3):path.join(here,u);
  if(f.includes('..')||!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':type[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r)}).listen(0,'127.0.0.1');
await new Promise(r=>srv.on('listening',r));
const b=await puppeteer.launch({executablePath:process.env.HSD_CHROME,headless:true,protocolTimeout:110000,args:['--no-sandbox','--use-angle=swiftshader','--use-gl=angle','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--hide-scrollbars','--mute-audio']});
const [mode,...a]=process.argv.slice(2);
try{
  const p=await b.newPage();await p.setViewport({width:1080,height:1920});p.on('pageerror',e=>console.log('PAGEERROR',e.message));p.on('console',m=>['error','warn'].includes(m.type())&&!/GPU stall/.test(m.text())&&console.log(m.type(),m.text().slice(0,400)));
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`);await p.waitForFunction('window.ready===true',{timeout:60000});
  if(mode=='info'){console.log(await p.evaluate(()=>{const g=document.querySelector('canvas').getContext('webgl2'),e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_RENDERER_WEBGL)}))}
  if(mode=='still'){for(const t of a){const t0=Date.now();await p.evaluate(t=>renderAt(t),+t);const n=`stills/${(a.tag||'s')}${String(Math.floor(+t/10)+1)}.jpg`;await p.screenshot({path:path.join(here,n),type:'jpeg',quality:92});console.log(n,Date.now()-t0,'ms')}}
  if(mode=='clip'){const[s,e,fps,out]=a,f=+fps;const ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-c:v','mjpeg','-r',fps,'-i','-','-c:v','libx264','-crf','17','-preset','fast','-threads','3','-pix_fmt','yuv420p','-r',fps,path.join(here,out)],{stdio:['pipe','inherit','inherit']});
    const t0=Date.now(),n0=Math.round(s*f),n1=Math.round(e*f);for(let i=n0;i<n1;i++){await p.evaluate(t=>renderAt(t),i/f);const j=await p.screenshot({type:'jpeg',quality:95});if(!ff.stdin.write(j))await new Promise(r=>ff.stdin.once('drain',r))}
    ff.stdin.end();await new Promise(r=>ff.on('close',r));console.log(out,n1-n0,'frames',((Date.now()-t0)/(n1-n0)).toFixed(0),'ms/frame')}
}finally{await b.close();srv.close()}
