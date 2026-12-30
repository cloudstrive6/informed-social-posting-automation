function science(p,k,d,v){
 let move=()=>{},cy=1.32,dist=6.51,tilt=.28,label='',ground=group(p)
 if(k!=='blood')pad(ground,0,0,0,k==='crowd'?4.6:3.18)
 if(k==='crowd'){
 let count=Number(d),columns=Math.ceil(Math.sqrt(count*1.55)),people=[];dist=count>20?12.5:8
 for(let j=0;j<count;j++){let f=group(p,(j%columns-(columns-1)/2)*.8,0,(Math.floor(j/columns)-Math.floor(count/columns)/2)*.99);people.push(f);ball(f,[teal,coral,gold,lilac][j%4],.0,.6,0,.244,.46,.215);ball(f,['#8a4e3b','#d7844d','#ffd5b0'][j%3],0,1.16,0,.21);ball(f,ink,0,1.27,-.06,.22,.145,.21);for(let a of [-1,1])cyl(f,navy,a*.105,.24,0,.079,.48)}
 move=(t,u)=>people.forEach((x,i)=>x.scale.setScalar(.01+.99*ease(6*u-4*i/count)));tilt=.68
 }else if(k==='curve'){
 dist=7;cy=1.33;tilt=.08
 let steps=[];for(let i=0;i<70;i++){
 let x=-2.65+i*.076,h=d==='base'?.012:.018+2.18*Math.exp(-(((i-24)/14)**2))
 if(d==="net"&&i>47)h=-.19*Math.sin(pi*(i-47)/23); let fill=box(p,h<0?coral:d==='both'?gold:teal,x,.47+h*.5,0,.074,h,.17),point=ball(p,'!'+mint,x,.47+h,.08,.043);steps.push([fill,point,h])}
 box(p,cream,0,.435,0,5.55,.065,.1)
 for(let i=0;i<=7;i++)sign(p,i+' h',ice,-2.65+i*.75,.204,.088,.59,.24)
 move=(t,u)=>steps.forEach(([bar,point,h],i)=>{let z=(d==='area'||d==='both')?1:ease(4*u-i/22);point.visible=(ep==="walk"&&shot===34)||z>.36;bar.visible=d!=='start'&&d!=='base'&&(d!=='peak'||i===24);bar.scale.y=Math.abs(h)*Math.max(.001,z)*(d==='both'?(.45+.55*ease(u)):1);if(d==='both')point.position.y=.47+bar.scale.y;bar.position.y=.47+Math.sign(h)*bar.scale.y/2})
 label='Illustrative curve · 7 h'
 }else if(k==='bars'){
 const [unit,...pairs]=window.INFO.charts[d]
 let max=Math.max(...pairs.map(x=>x[1])),items=[]
 label=unit;cy=1.55;dist=7.94;tilt=.12
 pairs.forEach(([name,h],j)=>{let x=(j-(pairs.length-1)*.5)*2.09,b=box(p,[gold,mint,coral][j],x,.3,0,1.27,1,.94)
 sign(p,name,ice,x,.26,.6,2.02,.44)
 let f=group(p,x,0,.23);if(d!=='match')sign(f,String(h),ice,0,0,0,1.55,.52)
 items.push([b,h,f])})
 move=(t,u)=>items.forEach(([b,h,f],j)=>{b.scale.y=.15+2.29*(ep==='walk'&&([42,47].includes(shot)||shot===41&&j===0)?1:ease((u-.088*j)*1.94))*h/max;b.position.y=.32+b.scale.y*.5;f.position.y=b.scale.y+.69})
 }else if(k==='tub'){
 box(p,ice,0,.12,0,4,.24,2.25)
 for(let j of [-1,1]){box(p,ice,1.94*j,.9,0,.14,1.61,2.28);box(p,ice,0,j===1?.23:.91,1.07*j,4,j===1?.4:1.6,.12)}
 box(p,'#439ec7',0,.79,0,3.75,1.1,2.02);box(p,gold,0,1.33,1.03,3.83,.035,.047)
 rod(p,gold,[-1.68,1.4,-.32],[-1.68,2.62,-.32],.084);rod(p,gold,[-1.68,2.62,-.32],[-1,2.62,-.32],.084)
 let droplets=[];for(let i=0;i<24;i++)droplets.push(ball(p,'!#8ffaff',0,0,0,.065,.106,.065))
 cyl(p,navy,1.35,1.35,.05,.24,.04)
 if(d==='fill'){rod(p,mint,[1.47,1.53,-.72],[1.47,2.68,-.72],.107);rod(p,mint,[1.47,2.68,-.72],[.61,2.68,-.72],.105);cyl(p,'!#61edd4',.61,2.03,-.72,.058,1.28);sign(p,'PUMP',mint,1.08,2.95,-.72,1.03,.34)}
 move=t=>droplets.forEach((o,i)=>{o.visible=d!=='drain'||i%3===0;let q=(i/24+t*(d==='drain'?.23:.4))%1;o.position.set(-1+2.35*sat((q-.26)*1.38),1.39+1.19*Math.max(0,1-q*4)**2,-.18+.17*S(i*3+t))})
 }else if(k==='blood'){
 let items=[];dist=4.53;tilt=.03
 ball(p,'#570f2a',0,1.3,-11,3)
 let wall=new T.Mesh(new T.CylinderGeometry(2.1,2.1,25,52,1,true),new T.MeshBasicMaterial({color:'#6e1d37',side:T.DoubleSide}));wall.rotation.x=pi/2;wall.position.y=1.3;p.add(wall)
 for(let i=0;i<46;i++){let redcell=i%3===0,o=group(p)
 if(redcell){m(o,new T.TorusGeometry(.24,.113,9,28),'#e53346',0,0,0,1,1,.68);ball(o,'#b72a39',0,0,0,.254,.254,.052)}
 else {ball(o,'!'+(d==='tracer'&&i%2?mint:gold),0,0,0,.071);glow(o,0,0,.02,gold,.45)}
 items.push([o,redcell])}
 move=(t,u)=>items.forEach(([o,r],i)=>{let h=i*2.4+.41*t,q=(i*.37+t*.171)%1,rad=(.52+.86*(i%5)/5)*(r?1.31:d==='exit'?mix(1,q*2.2,ease(u*3)):d==='supply'?mix(q*2.2,(1-q)*2,ease(u*3)):1);o.position.set(rad*S(h),1.3+rad*C(h),-7+10.5*q);o.rotation.set(i*.33+t*.86,i*.81+t*.63,h);o.visible=rad<2})
 label='Conceptual flow'
 }else if(k==='cell'||k==='dish'){
 let cells=[],cell=group(p);cy=1.58;dist=6.8
 cyl(p,'#b5e7ed',0,.11,0,2.03,.15)
 for(let j=0;j<(k==='dish'?14:1);j++){let h=2.4*j,r=Math.sqrt(j)*.428;let o=group(cell,r*S(h),k==='dish'?.54:1.59,r*C(h));if(k==='dish')o.scale.setScalar(.24)
 ball(o,'#3589a8',0,0,0,1.38);ball(o,'#7359b1',0,0,1.13,.544)
 for(let i=0;i<22;i++)ball(o,mint,1.35*S(i*2.4)*C(i),1.35*S(i),1.35*C(i*2.4)*C(i),.104)}
 for(let i=0;i<22;i++)cells.push(ball(p,'!'+gold,0,0,0,.074))
 move=(t,u)=>{cell.rotation.y=.55*t;cells.forEach((o,i)=>{let h=i*2.4+t*.51,r=2.69-1.72*((i/22+t*(d==='uptake'?.09:.24))%1);o.position.set(r*S(h),1.49+.77*S(i*2.1),r*C(h))})}
 label='Illustrative model'
 }else if(k==='stomach'){
 // Front-facing schematic. Keep the fundus above the inlet and taper toward the outlet.
 const curve=new T.CatmullRomCurve3([[.04,3.72,0],[.05,3.08,0],[.31,2.79,0],[.74,2.62,0],[.81,2.08,0],[.51,1.49,0],[-.12,1.16,0],[-.77,1.17,0],[-1.28,1.33,0],[-1.62,1.01,0],[-1.41,.51,0],[-.66,.38,0]].map(a=>new V(...a)))
 const radii=[.118,.134,.257,.633,.692,.606,.438,.204,.168,.151,.148,.137]
 let vertices=[],indices=[]
 for(let i=0;i<=110;i++){
 let pos=curve.getPoint(i/110),tangent=curve.getTangent(i/110),w=Math.min(10,Math.floor(i/10)),r=mix(radii[w],radii[w+1],ease((i-w*10)/10))
 for(let j=0;j<32;j++){
 let a=j*pi/16;vertices.push(pos.x-tangent.y*C(a)*r,pos.y+tangent.x*C(a)*r,r*S(a))
 if(i){let l=i*32+j,h=i*32+(j+1)%32;indices.push(l-32,h,l,l-32,h-32,h)}
 }}
 let geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setIndex(indices);geo.computeVertexNormals()
 let tube=m(p,geo,coral,0,0,0,1,1,1);ball(p,coral,.67,2.58,0,.66,.69,.626);
 sign(p,'STOMACH',ice,1.89,2.93,.83,1.62,.36);sign(p,'INTESTINE',ice,-1.94,.65,.61,1.6,.36)
 let bead=ball(p,'!'+gold,0,0,0,.111);move=(t,u)=>{bead.position.copy(curve.getPoint(u*.72));bead.position.z=.79};cy=1.89;label='Possible mechanism · schematic'
 }else throw Error(k)
 return {label,run(t,u){move(t,u)
 let chart=k==='bars'||k==='curve',blood=k==='blood'
 return [0,cy,0,dist*(blood?1-u*.17:chart?1.12-.12*u:v==='macro'?.92-.24*u:1.26-.22*u),blood?.02:tilt+(v==='top'?.84:v==='over'?.17:0),blood?.04*S(t):chart?(v==='side'?.36-.27*u:-.18+.29*u):.68-.95*u]}}
}
