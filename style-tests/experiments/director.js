let shot=-1,state,root,duration
const shots=window.INFO.plan,cut=window.INFO.timing.map(f=>f/60)
let clock=0
const joint=window.INFO.joints||{}
const rides=()=>false
function gesturePhase(u,at){
 return u<=at ? .29*u/at : .29+.71*(u-at)/(1-at)
}
function bridgePose(a,b,k){return a.map((f,j)=>mix(f,b[j],k))}

function reset(i){
 if(root){
 let released=new Set()
 root.traverse(o=>{
 if(o.geometry&&![sphere,cylinder,cube,cone].includes(o.geometry)&&!released.has(o.geometry)){released.add(o.geometry);o.geometry.dispose()}
 if(o.material?.map){if(o.material.map!==tex)o.material.map.dispose();o.material.dispose()}
 })
 world.remove(root)}
 root=group(world);seed=1349+(rides(i)?i<10?4:28:i);shot=i;duration=cut[i+1]-cut[i]
 let [obj,v]=shots[i],[k,d,a]=obj.split('.')
 if(k==='studio')state=studio(root,d,v)
 else if(['town','street','bridge','park'].includes(k))state=outdoors(root,k,d,v)
 else if(k==='counter'){let z=group(root,0,1,0);box(root,'#b87742',0,.84,0,3.55,.3,1.98);for(let i=0;i<4;i++)box(root,'#573827',1.45*(i%2?1:-1),.39,i<2?-.76:.76,.1,.78,.1);let make=meal(z,d);state={run(t,u){make(t,u,a);return [0,1.25,0,v==='top'?3.67:3.2+.65*u,v==='top'?1.42:.29+.29*u,-.43+.74*u]}}}
 else if(['kitchen','lab','office','bedroom','clinic'].includes(k))state=indoors(root,k,d,a,v)
 else if(['train','hills'].includes(k))state=range(root,k,d,v)
 else if(['meter','clock','samples','calendar','pump'].includes(k))state=instrument(root,k,d,v)
 else state=science(root,k,d,v)
 sun.intensity=state.night?1.17:2.39;rim.intensity=state.night?3.4:2.1
}
let stars=Array.from({length:120},()=>[rand()*W,rand()*H,rand()*2.2])
function type(str,x,y,size,color,face='Title',align='left',max=1770){
 g.fillStyle=color;g.textAlign=align;g.font='bold '+size+'px "'+face+'"';g.fillText(str,x,y,max)
}
window.frame=time=>{
 let t=clock=Math.min(cut.at(-1)-.001,time),ch=Math.floor(t/30),i=cut.findIndex(x=>x>t)-1
 if(i!==shot)reset(i)
 let local=t-cut[i],u=local/duration,step=.34*u+.66*ease(u)
 const mark=window.INFO.marks?.[i]?.at
 if(mark!=null){
   // Ease toward the spoken object, settle on its word, then drift forward.
   // Absolute narration, object animation seconds and caption times never move.
   const landed=.35+.4*mark
   step=u<mark?landed*ease(u/mark):landed+(1-landed)*ease((u-mark)/(1-mark))
   u=step
 }
 let id=shots[i][0].split('.')[0]
 let [x,y,z,d,alt,az]=state.run(['blood','tub'].includes(id)?t:local,step)
 if(id!=='blood'&&!rides(i)){
 let drift=S(i*2.31)*.12
 az+=drift*(.4+u);alt+=.046*C(i*.87)*S(pi*u)
 d*=1+.07*C(i*2.1)*(1-2*u)
 if(id==='bars'||id==='curve'){az+=i%2?.09:-.085}
 }
 // A shared pose joins related views. Other cuts preserve a motion vector,
 // with the greatest speed at the cue, and keep explanatory charts stable.
 let pose=[x,y,z,d,alt,az]
 if(joint[i])pose=bridgePose(joint[i],pose,ease(local/1.62))
 if(joint[i+1])pose=bridgePose(joint[i+1],pose,ease((duration-local)/1.62))
 ;[x,y,z,d,alt,az]=pose
 for(let n of [i,i+1]){
  if(n===0||n>=shots.length||joint[n]||rides(i)||n%4===2)continue
  let delta=t-cut[n]
  if(window.INFO.marks){
    // No added sweep across a protected diagram, warning or a spoken reveal.
    const left=window.INFO.marks[n-1],right=window.INFO.marks[n]
    if(!left || !right || left.at!=null || right.at!=null)continue
  }
  let strength=id==='blood'?.16:['bars','curve','calendar','clock','samples'].includes(id)?.31:1
  if(n%4===0){
   if(delta<0){let f=ease((delta+1.05)/1.05);d*=1-.058*f*strength;az+=.042*f*strength}
   continue
  }
  let k=Math.pow(Math.max(0,1-Math.abs(delta)/.88),2)*(delta<0?1:-1)*strength
  if(n%3===0)az+=.059*k*(n%2===0?1:-1)
  else if(n%3===1)d*=1-.048*k
  else {d*=1-.022*k;alt+=.028*k}
 }
 cam.position.set(x+d*S(az)*C(alt),y+d*S(alt),z+d*C(az)*C(alt));cam.lookAt(x,y,z);cam.setViewOffset(W,H,0,38,W,H);cam.updateProjectionMatrix()
 let bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,state.sky||'#102944');bg.addColorStop(.59,state.sky?'#f9cf9d':'#28516a');bg.addColorStop(1,'#061727')
 g.fillStyle=bg;g.fillRect(0,0,W,H)
 if(!state.sky){g.fillStyle='#d7f7ff8a';for(let [xx,yy,r] of stars)g.fillRect((xx+t*.88)%W,yy,r,r)}
 renderer.render(scene,cam)
 g.drawImage(renderer.domElement,0,0)
 let band=g.createLinearGradient(0,0,0,H);band.addColorStop(0,'#01172ad6');band.addColorStop(.18,'#01172a00');band.addColorStop(.68,'#01172a00');band.addColorStop(.96,'#011727ef');band.addColorStop(1,'#011727')
 g.fillStyle=band;g.fillRect(0,0,W,H)
 if(window.INFO.background)return canvas
 g.drawImage(logo,70,48,166,166*logo.height/logo.width)
 type('SCIENCE DIORAMA    /    '+String(ch+1).padStart(2,'0'),1846,94,24,ice,'Segoe UI','right')
 let desc=shots[i][2],note=state.label||window.INFO.names[ch]
 g.save();g.globalAlpha=ease(local/.19)*(1-ease((local-duration+.17)/.17))
 type(note.toUpperCase(),82,902,26,mint,'Segoe UI')
 type(desc,79,989,71,ice,'Title','left',1364)
 let src=window.INFO.source
 type(src,1848,982,26,ice,'Segoe UI','right');g.restore()
 g.fillStyle=mint;g.fillRect(0,1075,W*t/480,5)
}
if(!window.INFO.background)window.frame(0);window.ready=true
})()
