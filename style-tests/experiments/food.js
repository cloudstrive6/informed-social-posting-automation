// Food in table-local coordinates. Every pose is seekable from normalized shot time.
function meal(p,kind){
 const root=group(p),tray=group(root,-.17,0,0),glass=group(root,.91,0,-.32),silver='#b8d6e1';
 const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
 const pair=kind==='sandwich',brunch=kind==='breakfast',both=kind==='full';
 const white='#fff5db',leaf=['#347e43','#86bd3b','#529443','#adcf51'];

 // Flattened ceramic with a glazed lip and double pinstripe.
 const disk=(p,c,y,r,h)=>cyl(p,c,0,y,0,r,h);
 disk(tray,'#376d7b',.019,.565,.038);
 disk(tray,'#cef0e8',.042,.68,.033);
 disk(tray,'#207b85',.063,.725,.022);
 disk(tray,'#f8f8ec',.077,.714,.013);
 disk(tray,'#d8af55',.085,.655,.006);
 disk(tray,'#fffdf6',.089,.645,.004);
 const china=group(tray,0,.091,0);
 // Frosted tumbler. Thin open wall leaves the fill level visible from above.
 disk(glass,'#a6d5e0',.025,.205,.05);
 const wall=new T.Mesh(new T.CylinderGeometry(.222,.202,.65,40,1,true),new T.MeshStandardMaterial({color:0xb6edf7,transparent:true,opacity:.16,roughness:.22,side:T.DoubleSide,depthWrite:false}));
 wall.position.y=.375;glass.add(wall);
 const band=(p,y,r,w,col)=>{
   const a=new T.Mesh(new T.TorusGeometry(r,w,7,40),new T.MeshStandardMaterial({color:col,roughness:.25}));
   a.position.y=y;a.rotation.x=Math.PI/2;p.add(a)
 };
 band(glass,.7,.222,.009,'#daf9fc');band(glass,.058,.201,.007,silver);
 const fill=group(glass,0,.05,0),juice=kind!=='dinner';
 disk(fill,juice?'#ff9016':'#8ad6e4',.264,.196,.528);
 disk(fill,juice?'#ffbd32':'#b0e5f5',.525,.196,.012);
 for(let i=0;i<6;i++)ball(fill,'#fff4ad',-.105+.045*i,.533,-.09+.027*Math.sin(i*4),.012+i*.001,.005,.012);
 const stream=group(glass,0,.575,0);disk(stream,'#ffaa18',.45,.042,.9);
 for(let i=0;i<2;i++)box(glass,'!#e6f9fc',-.094+i*.032,.426,.19+i*.011,.011-i*.004,.38-i*.1,.003).rotation.x=.034;
 // Folded napkin, stitched border and four-prong fork.
 const cloth=group(root,.899,0,.319);
 box(cloth,'#287e8e',0,.016,0,.346,.032,.785);
 for(let i of [-1,1])box(cloth,'#eba958',i*.139,.033,0,.011,.002,.76);
 const utensil=group(root);
 box(utensil,silver,0,0,.545,.045,.022,.461);
 ball(utensil,silver,0,0,.754,.04,.012,.047);
 box(utensil,silver,0,0,.292,.026,.023,.114);
 ball(utensil,silver,0,0,.201,.078,.019,.075);
 for(let j=0;j<4;j++)box(utensil,silver,(j-1.5)*.039,.008,.084,.017,.013,.17).rotation.x=.097;
 const portions=[];
 function item(parent,x,y,z,role){
   const q=group(parent,x,y,z);portions.push({q,x,y,z,role});return q
 }
 function loaf(q,w,d,top){
   // Ciabatta slices with crumb, cracked crust and irregular air holes.
   const slab=(c,y,r,h)=>{
     const a=box(q,c,0,y,0,1,1,1);
     const path=new T.Shape(),x=w/2-r,z=d/2-r;
     path.moveTo(-x,-z-r);path.lineTo(x,-z-r);path.quadraticCurveTo(x+r,-z-r,x+r,-z);
     path.lineTo(x+r,z);path.quadraticCurveTo(x+r,z+r,x,z+r);path.lineTo(-x,z+r);
     path.quadraticCurveTo(-x-r,z+r,-x-r,z);path.lineTo(-x-r,-z);path.quadraticCurveTo(-x-r,-z-r,-x,-z-r);
     a.geometry=new T.ExtrudeGeometry(path,{depth:h,bevelThickness:.014,bevelSize:.014,bevelSegments:3,curveSegments:4});
     a.rotation.x=-Math.PI/2
   };
   slab('#c47a34',.014,.093,.083);
   if(top){
     ball(q,'#e99c46',0,.095,0,w*.515,.06,d*.515);
     for(let i=-1;i<=1;i++)ball(q,'#ffe3a1',.032*i,.15-.016*Math.abs(i),i*d*.252,w*.297,.007,.025).rotation.y=-.24;
   }else{
     const crumb=group(q);crumb.scale.set(.91,1,.92);
     ball(crumb,'#ffe7af',0,.107,0,w*.53,.021,d*.526);
     for(let i=0;i<9;i++){
       const t=i*2.4,r=.11+i*.034;
       ball(q,'#d8a762',w*r*Math.sin(t),.128-.018*r,d*r*Math.cos(t),.009+i*.001,.004,.011)
     }
   }
 }
 function fillet(q,w,d){
   ball(q,'#c07634',0,.064,0,w,.074,d);
   ball(q,'#faad53',0,.094,0,w*.98,.083,d*.98);
   for(let j=-2;j<=2;j++)ball(q,'#86411f',j*w*.30,.176-.0048*j*j,0,.014,.008,d*(.83-.131*Math.abs(j))).rotation.y=-.32;
 }
 function salad(q,r,count){
   for(let i=0;i<count;i++){
     const a=i*2.398,v=i%3*.19+.32;
     const l=ball(q,leaf[i%4],r*v*Math.cos(a),.054+.016*(i%4),r*v*Math.sin(a),r*.48,.044,r*.285);
     l.rotation.order='YXZ';l.rotation.y=-a;l.rotation.z=.38+.09*(i%3)
   }
   for(let i=0;i<3;i++){
     const a=i*2.09+.22;
     let c=group(q,r*.6*Math.cos(a),.121,r*.56*Math.sin(a));c.rotation.z=.17*i-.29;
     disk(c,'#2c7840',0,.092,.043);disk(c,'#caea80',.022,.079,.005);
     for(let k=0;k<3;k++)ball(c,'#f9f3cb',.037*Math.cos(k*2.09),.025,.037*Math.sin(k*2.09),.009,.004,.018).rotation.y=-2.09*k;
     const x=r*.47*Math.cos(a+1),z=r*.47*Math.sin(a+1);
     ball(q,'#f33924',x,.152,z,.086,.078,.083);
     ball(q,'#ffb690',x-.035,.211,z+.026,.018,.012,.017);
   }
 }
 let halves=[],pickup;
 if(pair){
   for(const s of [-1,1]){
     const h=group(china,s*.266,0,0);halves.push([h,s]);
     loaf(h,.498,.649,false);
     const veg=item(h,0,.103,0,'greens');salad(veg,.202,7);
     const cut=item(h,0,.224,0,'meat');fillet(cut,.25,.304);
     const cap=item(h,0,.38,0,'cap');loaf(cap,.498,.649,true);
   }
   pickup=[.088,.635,0]
 }else if(brunch){
   const toast=item(china,-.217,0,.061,'bread');toast.rotation.y=-.31;loaf(toast,.468,.614,true);
   const eggs=item(china,.196,0,-.06,'meat');
   ball(eggs,white,0,.045,0,.304,.055,.238);ball(eggs,white,.067,.047,.125,.186,.047,.182);
   ball(eggs,'#ffb115',.017,.111,.039,.124,.087,.124);
   for(let j=0;j<8;j++)ball(china,'#43509a',.21+.09*Math.cos(j*2.4),.069+.018*(j%2),.35+.083*Math.sin(j*2.4),.044);
   pickup=[.077,.23,.04]
 }else{
   if(kind==='bread'||both){
     for(let j=0;j<2;j++){
       const q=item(china,(both?-.348:-.04)+.055*j,.119*j,.104-.145*j,'bread');q.rotation.y=.22*j-.14;
       loaf(q,both?.345:.618,both?.521:.718,j===1)
     }
     pickup=[both?-.458:-.16,.365,-.021]
   }
   if(kind!=='bread'){
     const x=both?.205:0;
     const a=item(china,x,0,-.236,'greens');salad(a,both?.255:.33,14);
     const b=item(china,x,0,.231,'meat');b.rotation.y=-.27;
     fillet(b,both?.27:.41,.201);pickup=[x-.17,.258,.244]
   }
 }
 const bite=group(utensil,0,-.04,.067);
 ball(bite,brunch?white:'#eaa354',0,0,0,.103,.061,.09);
 ball(bite,'#865329',0,.048,0,.013,.008,.068).rotation.y=.31;
 return function(t,u,action){
   const k=ease(u),intro=action==='serve'?1-k:action==='remove'?k:0;
   root.position.x=-2.8*intro;root.position.z=-.21*intro;
   let level=1;stream.visible=false;
   if(action==='pour'||action==='reverse'){
     level=.008+.992*ease((u-.05)/.56);
     stream.visible=action==='pour'&&u>.017&&u<.66;
     stream.position.y=.05+level*.526;stream.scale.y=(1.412-stream.position.y)/.9;
     stream.scale.x=stream.scale.z=ease(u*12)*(1-ease((u-.56)*10))
   }
   if(action==='breadFirst'||action==='chickenFirst')level=1-.99*ease((u-(action==='breadFirst'?.08:.68))/.29);
   fill.scale.y=level;
   for(const [h,s] of halves){
     const f=action==='split'?k:action==='reverse'?1-k:0;
     h.position.x=s*(.266+f*.095);h.position.z=-s*.114*f;h.rotation.y=-s*.19*f;
   }
   let i=0;
   for(const {q,x,y,z,role} of portions){
     q.position.set(x,y,z);q.scale.setScalar(1);
     if(action==='assemble'||action==='split'&&!pair){
       const pos={bread:.04,greens:.19,meat:.34,cap:.53}[role];
       q.position.y+=(.34+pos)*(action==='assemble'?1-ease((u-pos)/.39):ease((u-pos)/.39))
     }
     if(action==='reverse'&&!pair){
       if(role==='bread'){q.position.x+=(i===0?-.51:.42)*(1-ease((u-.56)/.41));q.position.y+=.26*(1-ease((u-.55)/.42))}
       else q.position.y+=(role==='meat'?.82:.29)*(1-ease((u-.21)/.41))
     }
     if(action==='breadFirst'||action==='chickenFirst'){
       const early=(role==='bread')===(action==='breadFirst');
       q.scale.setScalar(1-.999*ease((u-(early?.045:.59)-i*.02)/.28))
     }
     i++
   }
   const reach=action==='fork'?ease((u-.06)/.45):0,raise=action==='fork'?ease((u-.58)/.38):0;
   utensil.position.set(.895+(pickup[0]-.895)*reach+.24*raise,.044+(.044+pickup[1]-.044)*reach+.38*Math.sin(Math.PI*reach)+.63*raise,-.051+(pickup[2]+.051)*reach+.09*raise);
   utensil.rotation.y=.93*reach;utensil.rotation.x=-.38*reach;
   bite.visible=action==='fork'&&u>=.536
 }
}
