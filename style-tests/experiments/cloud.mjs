// A single disposable runner. No external output, uploads, provider or publishing keys.
import {chromium} from 'playwright'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import {spawn,execFileSync} from 'node:child_process'
import fs from 'node:fs'
const smoke=process.argv[2]==='smoke'
if(!smoke && process.argv[2]!=='episode')throw Error('mode')
const url=pathToFileURL('InforMed-sitting.html').href
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--mute-audio']})
try{
 const page=await browser.newPage({serviceWorkers:'block'})
 await page.route('**/*',r=>r.request().url()===url?r.continue():r.abort())
 await page.goto(url)
 await page.waitForFunction(()=>window.ready,null,{timeout:60000})
 await page.evaluate(()=>{
   const c=document.querySelector('canvas').getContext('2d')
   const draw=c.drawImage.bind(c)
   let count=0
   c.drawImage=(img,...args)=>{
     if(img instanceof HTMLCanvasElement){
       count++
       if(args.length!==2||args[0]||args[1]||c.globalAlpha!==1||!c.getTransform().isIdentity||c.filter!=='none'||img.width!==1920||img.height!==1080)throw Error('Degraded scene')
     }
     draw(img,...args)
   }
   window.sample=i=>{
     count=0
     window.frame(i/60)
     if(count!==1)throw Error('Layered scene')
     return c.canvas.toDataURL('image/jpeg',.96).split(',')[1]
   }
 })
 const list=[]
 for(let ch=0;ch<(smoke?1:16);ch++){
   const name='part-'+ch+'.mp4'
   const enc=spawn('ffmpeg',['-loglevel','error','-n','-framerate','60','-f','image2pipe','-c:v','mjpeg','-i','-','-vf','scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-c:v','libx264','-threads','2','-preset','veryfast','-crf','16','-g','120',name],{stdio:['pipe','ignore','inherit']})
   const done=once(enc,'close')
   const positions=smoke?[0,448,449,450,451,838,839,840,841,1168,1169,1170,1171,1799]:Array.from({length:1800},(_,i)=>i+1800*ch)
   try{
     for(const i of positions){
       const bytes=Buffer.from(await page.evaluate(n=>window.sample(n),i),'base64')
       if(!enc.stdin.write(bytes))await once(enc.stdin,'drain')
     }
   }finally{enc.stdin.end()}
   if((await done)[0]!==0)throw Error('encoding')
   if(Number(JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','json',name])).streams[0].nb_frames)!==positions.length)throw Error('incomplete')
   list.push("file '"+name+"'")
   console.log('Verified segment',ch+1,positions.length,'frames')
 }
 if(!smoke){
   fs.writeFileSync('segments.txt',list.join('\n'))
   execFileSync('ffmpeg',['-v','error','-n','-f','concat','-i','segments.txt','-i','voice.m4a','-i','episode.ffmeta','-map','0:v:0','-map','1:a:0','-map_metadata','2','-map_chapters','2','-c','copy','review.mp4'])
   const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_chapters','-of','json','review.mp4']))
   const [v,a]=probe.streams
   if(v.nb_frames!=='28800'||v.width!==1920||v.height!==1080||v.r_frame_rate!=='60/1'||+v.duration!==480||+a.duration!==480||a.channels!==2||probe.chapters.length!==16)throw Error('bad master')
   execFileSync('ffmpeg',['-v','error','-xerror','-i','review.mp4','-f','null','-'])
   console.log('Private build validated. 480 seconds, 28800 frames, stereo. No upload or publication.')
 }
}finally{await browser.close()}
