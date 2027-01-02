function indoors(p,k,d,a,v){
let bed=a==='sleep'||a==='wake',food=k==='kitchen',lab=k==='lab',night=d==='night'
let set=rooms(p,k),pers=group(p,bed?-.54:0,bed?1:0,bed?0:-.86)
let animate=actor(pers,bed?'sleeper':lab||k==='clinic'?'doctor':ep==='order'?'guest':'hero'),act=()=>{}
if(food){let plate=group(p,0,1.008,0);plate.scale.setScalar(.69);act=meal(plate,d)}
if(k==='clinic'&&!bed){let visitor=group(p,1.49,0,0);visitor.rotation.y=-.81;act=actor(visitor,'patient');pers.rotation.y=.51}
if(lab&&d==='dish'){cyl(p,'#86cce5',0,1.04,.07,.39,.08);for(let j=0;j<9;j++)ball(p,gold,.22*S(j*2.4),1.1,.22*C(j*2.4),.07)}
if(lab||k==='office'){let book=group(p,.05,1.03,-.18);box(book,navy,0,0,0,.89,.06,.57);for(let i=0;i<6;i++)for(let j=-5;j<6;j++)box(book,ice,j*.072,.04,i*.076-.18,.062,.02,.055)}
return {night,run(t,u){
// The thinking gesture reaches its fullest pose at 0.29 in the actor rig.
const target=window.INFO.marks?.[shot]?.at
const phase=target!=null && a==='think' ? gesturePhase(t/duration,target) : u
set?.(t,u);animate(t,phase,a);act(t,phase,food?a:'think')
let detail=v==='table'||v==='top'||v==='food'||food&&v==='side'
if(detail)return [a==='serve'?-.83*(1-u):d==='bread'?.13:0,a==='pour'?1.39:1.17,0,(v==='food'?2.55:2.9)+.7*(1-u),v==='top'?1.36:v==='side'?.29:.66-.26*u,.43-.79*u]
if(v==='face'||v==='chest'){
let w=a==='watch',height=w?1.18:bed?1.38:1.49
return [bed?-1:0,height,bed?0:-.71,(bed?3.6:w?2.1:v==='face'?2.8:3.7)-.64*u,bed?.83:.16,.32-.62*u]}
return [bed?-.42:0,1.13,-.15,v==='wide'?13-4*u:v==='side'?6.7-1.1*u:9.6-3.5*u,.48-.24*u,v==='side'?-.9+.39*u:.44-.74*u]
}}}
function range(p,k,d,v){
let train=k==='train',hills=group(p);box(hills,'#39947d',0,-1.22,0,34,1.8,12)
for(let j=-3;j<=3;j++){
let r= j===0?(d==='narrow'?1.75:d==='broad'?5.9:3.9):2.76
ball(hills,j===0?'#51ad74':'#307e74',j*5,-.6,j===0?0:-2.4,r,j===0?(d==='broad'?3.1:5):2.84,2.54)
for(let i=0;i<3;i++)tree(hills,5*j+i*.7,-.1+rand()*2,.47+rand()*.33)
}
for(let j=0;j<5;j++)ball(p,ice,j*4-8,4+rand()*1.3,-4,1.4,.34,.49)
if(train){
for(let a of [-1,1]){box(p,'#8e4831',0,2+a*1.36,5.45,8,.26,.3);box(p,cream,a*2.5,2,5.45,.21,3,.32);for(let i=0;i<6;i++)cyl(p,i%2?coral:'#c64937',a*(2.34-i*.105),2,5.65,.129,2.8)}
box(p,navy,0,.04,5.6,9,1.22,.41)
}
return {sky:'#88ccde',run(t,u){if(train){let s=(clock-cut[28])/(cut[31]-cut[28]);hills.position.y=-1.36;hills.position.x=5.6-11.2*s;return [0,2,5.4,5.65-.78*S(pi*s),.027,.15-.29*s]}
return [0,1.64,0,d==='full'?11+6*u:12.4,.17+.35*u,.73-1.26*u]}}
}
function instrument(p,k,d,v){
let move=()=>{},cy=1.15,dist=6.8,tilt=.34,base=group(p)
pad(base,0,0,0,3.1)
if(k==='clock'){
let face=group(base,0,1.63,0);cy=1.63;tilt=.08
for(let [r,z,c] of [[1.59,0,coral],[1.49,.1,cream],[1.32,.17,navy]])cyl(face,c,0,0,z,r,.19).rotation.x=pi/2
for(let i=0;i<60;i++){let a=pi*i/30;box(face,i%5?muted:ice,1.18*S(a),1.18*C(a),.28,.038,i%5?.06:.17,.03).rotation.z=-a}
const arms=[group(face),group(face)]
arms.forEach((a,i)=>box(a,i?gold:mint,0,.43-.15*i,.33+i*.07,.068+i*.04,.94-.23*i,.052))
ball(face,coral,0,0,.47,.119)
let [start,end]=({sleep:[-1,7.5],reverse:ep==='sleep'?[7.5,-1]:[3,0],morning:[-1,7.5],short:[1,5],hour:[0,1],three:[0,.05],fast:[-4,8],pause:[1/6,1/3],half:[0,.5],zero:[.5,0],bread:[0,1],chicken:[1/3,1]})[d]||[0,.5]
move=(t,u)=>{let val=mix(start,end,ease(u));arms[0].rotation.z=-val*pi*2;arms[1].rotation.z=-val*pi/6}
}else if(k==='samples'){
let n=({last:7,first:1,pair:2,two:2,seven:7,sensor:9})[d];let tubes=[];cy=1.01
for(let j=0;j<n;j++){
let x=(j-(n-1)/2)*.61,r=group(base,x,0,0);tubes.push(r)
if(d==='sensor'){box(r,teal,0,.74,0,.48,1.46,.19);box(r,mint,0,.97,.115,.34,.56,.03);sign(r,String(j*5),ice,0,.53,.118,.412,.22)}
else{cyl(r,ice,0,1,0,.195,1.74);cyl(r,'#a13740',0,.81,0,.204,1.27);cyl(r,j===n-1?gold:teal,0,1.9,0,.237,.31);sign(r,d==='two'||d==='pair'?'AB'[j]:String(j*30),ice,0,.98,.218,.5,.24)}
}box(base,'#507d90',0,.21,0,.61*n+.27,.42,.9);dist=n>=7?7.77:5
move=(t,u)=>{tubes.forEach((r,i)=>r.position.y=(ep==='order'&&shot===30)?0:(d==='last'&&i===6?.75:0)+.53*(1-ease(u*3-i/n*1.8)))}
}else if(k==='calendar'){
let days=d==='visits'?3:d==='gap'?30:14,leaves=[];cy=1.55
for(let j=0;j<days;j++){
let x=d==='visits'?(j-1)*1.42:(j%7-3)*.61,y=(days===30?2.54:1.92)-.46*Math.floor(j/7)
let r=group(base,x,y,0);if(d==='visits')r.scale.setScalar(2.2);leaves.push(r);box(r,ice,0,0,0,.55,.425,.13);sign(r,''+(j+1),ice,0,0,.087,.455,.31)}
move=(t,u)=>leaves.forEach((r,i)=>{let active=d==='visits'?i<3*ease(u):i<days*ease(u);r.position.z=active?.24:0;r.children[0].material=mat(active?gold:ice)})
}else if(k==='meter'){
let watch=d==='activity';cy=1.35;dist=5.7
if(watch)box(base,'#db673a',0,1.5,0,1.03,3,.34)
box(base,teal,0,cy,0,2.21,1.92,.58);box(base,navy,0,cy,.32,2.01,1.69,.09);sign(base,watch?'MOVE':d==='sleep'?'SLEEP':d==='index'?'INDEX':'GLUCOSE',mint,0,1.8,.39,1.65,.37)
let wave=[];for(let i=0;i<28;i++)wave.push(box(base,i%2?gold:ice,(i-13.5)*.059,1.1,.39,.042,.4,.035))
move=t=>wave.forEach((r,i)=>r.scale.y=.095+.36*(1+S(.26*i-2*t))*.59)
}else if(k==='pump'){
let flow=[]
for(let j of d==='pair'?[-1,1]:[0]){
let m=group(base,j*1.42)
box(m,ice,0,1.3,0,1.83,2.4,.79);box(m,navy,0,1.76,.41,1.58,1.05,.06);sign(m,'GLUCOSE',mint,0,2,.45,1.46,.3)
cyl(m,teal,0,.75,.49,.351,.24).rotation.x=pi/2;let pointer=group(m,0,.75,.63);box(pointer,gold,0,.14,0,.061,.27,.05)
cyl(m,ice,-1.13,1.6,0,.053,3.25);box(m,navy,-.8,3.18,0,.8,.07,.09);cyl(m,'#73d5df',-.64,2.87,0,.19,.53)
let bars=[];for(let i=0;i<13;i++)bars.push(box(m,mint,(i-6)*.102,1.54,.47,.066,.2,.05));flow.push([pointer,bars,j])
}
cy=1.49;dist=d==='pair'?8:5.9;move=(t,u)=>flow.forEach(([arm,b,j])=>{let rate=d==='slow'||j===1?.75:1;arm.rotation.z=-2.44*ease(u)*rate;b.forEach((a,i)=>a.scale.y=.12+.23*(1+S(t*5*rate-i*.58))*.5)})
}
return {run(t,u){move(t,u);return [d==='last'&&v!=='pull'?1.2*u:0,cy,.12,dist*(v==='pull'?.86+.72*u:v==='macro'?1-.22*u:1.16-.16*u),v==='over'?.53:tilt,v==='side'?.61-.58*u:-.28+.39*u]}}
}
