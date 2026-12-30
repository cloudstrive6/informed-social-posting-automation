import * as T from '../three.module.js';
(async()=>{
const ep=window.INFO.ep;
const W=1920,H=1080,pi=Math.PI,S=Math.sin,C=Math.cos,V=T.Vector3;
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,alpha:true});renderer.setSize(W,H);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
const scene=new T.Scene(),cam=new T.PerspectiveCamera(34,W/H,.1,130),canvas=document.createElement('canvas'),g=canvas.getContext('2d',{alpha:false});canvas.width=W;canvas.height=H;document.body.append(canvas);
let font=new FontFace('Title','url(Oswald-Bold.ttf)');await font.load();document.fonts.add(font);let logo=new Image();logo.src='logo-white.png';await logo.decode();
let seed=67;function rand(){seed=(seed*16807)%2147483647;return seed/2147483647}
const ink='#071727',gold='#ffbc55',mint='#62edd4',ice='#f3faf4',muted='#a9c6d2',red='#ff6149';
const group=(p,x=0,y=0,z=0)=>{let a=new T.Group();a.position.set(x,y,z);p.add(a);return a};
const mats={};function mat(c){return mats[c]??=(c[0]=='!'?new T.MeshBasicMaterial({color:c.slice(1)}):new T.MeshStandardMaterial({color:c,roughness:.7}))}
const cube=new T.BoxGeometry(),sphere=new T.SphereGeometry(1,18,12),cylinder=new T.CylinderGeometry(1,1,1,28),cone=new T.ConeGeometry(1,1,9);
function m(p,geo,c,x,y,z,w,h,d){let o=new T.Mesh(geo,mat(c));o.scale.set(w,h,d);o.position.set(x,y,z);o.castShadow=o.receiveShadow=c[0]!='!';p.add(o);return o}
const box=(p,c,...v)=>m(p,cube,c,...v),ball=(p,c,x,y,z,a,b=a,d=a)=>m(p,sphere,c,x,y,z,a,b,d),cyl=(p,c,x,y,z,a,b)=>m(p,cylinder,c,x,y,z,a,b,a);
const world=group(scene);
let sun=new T.DirectionalLight(0xffecd5,2.3);sun.position.set(-7,13,7);sun.castShadow=true;Object.assign(sun.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:.1,far:45});sun.shadow.mapSize.set(1024,1024);sun.shadow.normalBias=.009;scene.add(sun,new T.HemisphereLight(0xd3efff,0x756278,1.45));
let rim=new T.DirectionalLight(0x74deff,2.4);rim.position.set(1,5,-8);scene.add(rim);
scene.fog=new T.FogExp2(0x113658,.022);
const glowC=document.createElement('canvas');glowC.width=glowC.height=128;let cg=glowC.getContext('2d'),grad=cg.createRadialGradient(64,64,0,64,64,64);grad.addColorStop(0,'#ffffff');grad.addColorStop(.19,'#ffffff77');grad.addColorStop(1,'#ffffff00');cg.fillStyle=grad;cg.fillRect(0,0,128,128);const tex=new T.CanvasTexture(glowC);
function glow(p,x,y,z,c,s){let a=new T.Sprite(new T.SpriteMaterial({map:tex,color:c,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.62}));a.position.set(x,y,z);a.scale.set(s,s,1);p.add(a);return a}
function tree(p,x,z,s){let t=group(p,x,0,z);t.scale.setScalar(s);cyl(t,'#784937',0,.46,0,.105,.92);for(let i=0;i<3;i++){const r=.63-.12*i;m(t,cone,['#196665','#228575','#41a881'][i],0,.94+i*.43,0,r,1.26,r)}}
function sign(p,label,color,x,y,z,w,h){
 const q=document.createElement('canvas');q.width=768;q.height=146;let ctx=q.getContext('2d');ctx.fillStyle='#0b2232';ctx.fillRect(0,0,768,146);ctx.fillStyle=color;ctx.font='bold 100px Segoe UI';ctx.textAlign='center';ctx.fillText(label,384,110);let tx=new T.CanvasTexture(q);tx.colorSpace=T.SRGBColorSpace;tx.anisotropy=8;let a=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:tx}));a.position.set(x,y,z);p.add(a)}

const sat=x=>Math.max(0,Math.min(1,x)),ease=x=>(x=sat(x),x*x*(3-2*x)),mix=(x,y,u)=>x+(y-x)*u;
function rod(p,c,a,b,r){let v=new V(...a),w=new V(...b),dir=w.clone().sub(v);let o=cyl(p,c,...v.add(w).multiplyScalar(.5).toArray(),r,dir.length());o.quaternion.setFromUnitVectors(new V(0,1,0),dir.normalize());return o}
const coral='#fe7759',navy='#122b44',teal='#2f8888',cream='#ffebc8',lilac='#bcacf9'
function light(p,x,y,z){cyl(p,navy,x,y+1.12,z,.047,2.24);ball(p,'!#ffe4a4',x,y+2.21,z,.17);glow(p,x,y+2.2,z,gold,1.55)}
function pad(p,x,y,z,r=2){cyl(p,navy,x,y-.25,z,r,.45);cyl(p,'!'+mint,x,y-.086,z,r+.008,.038);cyl(p,'#427388',x,y-.04,z,r,.08)}
function blocks(p,n=12){for(let i=0;i<n;i++){let x=(i-n/2)*2.3,y=1+rand()*5,z=-6-rand()*3;box(p,'#2f5267',x,y/2-1,z,2,y,2);for(let j=0;j<4;j++)box(p,j%2?'!#ffd38c':'#79a5b7',x+.38*(j%2?1:-1),y-1.4-.48*(j>>1),z+1.01,.38,.23,.04)}}
function outdoors(p,k,d,v){
 const parade=ep==='walk'&&shot>=4&&shot<=7
 let town=k==='town',park=k==='park',bridge=k==='bridge',night=!parade&&['night','dusk','dinner'].includes(d)
 let sky=night?'#19284e':d==='dawn'?'#e18363':'#70b7ce'
 blocks(p)
 ball(p,'!'+(night?ice:'#ffe7a1'),4,5,-6,.69)
 box(p,'#315469',0,-.49,0,20,.8,7.6)
 box(p,bridge?'#349bb2':park?'#62ab7b':'#8cb4aa',0,-.09,0,20,.12,7.6)
 box(p,bridge?'#a86243':'#d6c7ab',0,-.03,.28,20,.06,2.13)
 if(bridge){
 for(let z of [-.82,1.4]){
 for(let x of [-6,-3,0,3,6]){cyl(p,navy,x,.5,z,.072,1);ball(p,gold,x,1,z,.083)}
 box(p,navy,0,.92,z,17,.091,.09)}
 for(let x of [-5,4]){box(p,coral,x,1.75,-.95,.25,3.5,.23);for(let a of [-1,1])rod(p,ice,[x,3.4,-.93],[x+a*3.8,.07,-.92],.049)}
 for(let i=0;i<22;i++)box(p,'#6bdeed',rand()*17-8,-.01,1.5+rand()*2,.8,.02,.07)
 }else if(park){
 for(let j=-7;j<=7;j++){let s=.7+rand()*.9;tree(p,j*1.22,-2-rand(),s);if(d==='autumn')ball(p,j%2?gold:coral,j*1.22,1.78,-2,.73,.87,.72)}
 for(let k of [-3,2.5]){box(p,'#b56640',k,.48,-1.24,1.84,.11,.5);box(p,'#b56640',k,.84,-1.47,1.84,.37,.08);for(let s of [-1,1])box(p,navy,k+s*.7,.23,-1.24,.08,.46,.41)}
 for(let i=0;i<30;i++)ball(p,i%2?gold:ice,rand()*16-8,.12,1.6+rand(),.075)
 }else{
 let shift=parade?0:({breakfast:1,lunch:0,dinner:-1}[d]||0)*3.75
 for(let i=-2;i<=2;i++){
 let x=i*3.75+shift,shop=group(p,x,0,-2.27),c=[teal,coral,'#327cb4',gold,teal][i+2]
 box(shop,cream,0,1.52,0,3.65,3.04,2.3);box(shop,c,0,3.05,0,3.75,.2,2.48)
 for(let j of [-1,1]){box(shop,navy,j*.99,1,1.16,1.4,1.78,.08);box(shop,night?'!#ffd18a':'#88c9d0',j*.99,1,1.21,1.29,1.54,.05);box(shop,cream,j*.99,1,1.25,.06,1.58,.07)}
 box(shop,teal,0,.93,1.19,.65,1.86,.13);ball(shop,gold,.19,.87,1.29,.044)
 for(let j=0;j<9;j++){box(shop,j%2?ice:c,(j-4)*.403,2.08,1.4,.403,.12,.79).rotation.x=.29}
 sign(shop,d==='lab'&&i===0?'RESEARCH':['BAKERY','BREAKFAST','LUNCH','DINNER','MARKET'][i+2],ice,0,2.6,1.19,2.95,.57)
 }
 }
 for(let x of [-5.7,-1.94,1.94,5.7])light(p,x,0,-.72)
 let a=group(p),act=actor(a,ep==='sleep'?'sleeper':'hero')
 let reversed=d==='rewind',watch=v==='watch'
 return {sky,night,run:(t,u)=>{
 if(parade){
 let q=(clock-cut[4])/(cut[8]-cut[4]),x=-6+12*q
 a.position.set(x,0,.24);a.rotation.y=pi/2;act((x+6)/1.16,u,'walk')
 let stops=[[0,0,1.15,0,17,.69,.34],[.25,-3.34,1.31,.2,9.5,.32,.15],[.45,-1.17,1.25,.1,6.9,.17,-.31],[.69,2.24,1.17,.08,7.3,.23,.18],[1,5.62,1.16,.17,5,.21,.69]]
 let n=Math.max(1,stops.findIndex(r=>r[0]>=q)),l=stops[n-1],r=stops[n],w=(q-l[0])/(r[0]-l[0])
 return l.map((f,j)=>mix(f,r[j],.38*w+.62*ease(w))).slice(1)
 }
 let x=(watch?0:(reversed?-1:1)*(t-duration/2)*1.16);a.position.set(x,0,.24);a.rotation.y=watch?-.35:pi/2
 act(reversed?duration-t:t,u,watch?'watch':'walk')
 if(town)return [3.6*(reversed?1-2*u:2*u-1),1,0,17-4*u,.77-.38*u,.38-.68*u]
 let feet=v==='feet',lead=v==='lead',wide=v==='wide',face=v==='face'
 return [x+(wide?.45:0),feet?.31:face||watch?1.42:1,.24,feet?2.45:watch||face?2.76:wide?10.4:5.1+1.35*u,feet?.17:wide?.51-.23*u:.16+.15*u,lead?1.17-.61*u:v==='rear'?-.93+.57*u:face?.79+.48*u:watch?.55-u:.33-.61*u]
 }}
}
