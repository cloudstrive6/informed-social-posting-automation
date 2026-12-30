// Actor-local units are metres. The origin is the floor or, in bed, the hip's projection.
function actor(p,kind='hero'){
 const [skin,hair,coat,pants,trim]=({
 hero:['#bc6943','#2c2436','#f45c2a','#16324e','#ffcb52'],
 doctor:['#764535','#232237','#edf9ff','#185059','#15bab4'],
 guest:['#edab7e','#a74b2e','#1c9583','#41365e','#f8ca54'],
 patient:['#cb8754','#57424a','#9b63c6','#2f2853','#ffe178'],
 sleeper:['#e49c76','#443344','#4c91b9','#284269','#88f2e7']
 }[kind]||['#c78362','#34233c','#e97148','#25405b','#ffd569'])
 const V=T.Vector3,v=(...a)=>new V(...a),Y=v(0,1,0),pi=Math.PI,S=Math.sin,C=Math.cos,slate='#122538',white='#fff5df'
 const smooth=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x)}
 const base=group(p),core=group(base),head=group(core,0,.714,.018)
 const b=(...args)=>ball(...args)
 b(core,pants,0,.01,0,.196,.142,.132)
 b(core,coat,0,.252,0,.227,.32,.159)
 cyl(core,skin,0,.51,0,.096,.19)
 b(core,trim,0,.455,0,.166,.067,.137)
 box(core,trim,0,.235,.151,.015,.37,.015)
 if(kind==='doctor'){
  box(core,'#268a92',.101,.307,.149,.109,.083,.016)
  box(core,white,.101,.307,.16,.062,.015,.005)
  box(core,white,.101,.307,.16,.015,.06,.005)
 }
 b(head,skin,0,0,0,.254,.267,.237)
 b(head,hair,0,.092,-.048,.273,.222,.232)
 for(let i=-1;i<=1;i++)b(head,hair,.127*i,.188+i*.022,.12,.152,.098,.124).rotation.z=.26
 if(kind==='guest'||kind==='doctor')b(head,hair,0,.265,-.177,.149,.15,.137)
 if(kind==='hero'){
  b(head,trim,0,.229,-.026,.272,.109,.247)
  b(head,trim,0,.203,.203,.25,.026,.156)
  b(head,coat,0,.333,-.02,.032,.019,.032)
 }
 b(head,skin,0,-.04,.234,.035,.032,.037)
 const lip=b(head,'#602e35',0,-.113,.216,.053,.013,.013)
 const eyes=[],arms=[],legs=[]
 function part(o,col,r){return cyl(o,col,0,0,0,r,1)}
 for (let s of [-1,1]){
  b(head,skin,.245*s,-.008,0,.053,.067,.036)
  let eye=group(head,.092*s,.006,.219);eyes.push(eye)
  b(eye,'#191b30',0,0,0,.029,.044,.018)
  b(eye,'!#fff4cf',-.006,.013,.016,.009)
  b(head,hair,.094*s,.085,.214,.056,.011,.012).rotation.z=s*.13
  if(kind==='doctor'||kind==='patient'){
   let frame=new T.Mesh(new T.TorusGeometry(.077,.009,6,24),new T.MeshStandardMaterial({color:slate}))
   frame.position.set(.092*s,.005,.251);head.add(frame)
  }
  const foot=group(base)
  b(foot,white,0,-.044,.046,.096,.034,.162)
  b(foot,coat,0,-.003,.041,.09,.066,.148)
  box(foot,trim,0,.033,.116,.145,.016,.04)
  legs.push({s,thigh:part(base,pants,.085),shin:part(base,pants,.073),knee:b(base,pants,0,0,0,.086),foot})
  const palm=group(core)
  b(palm,skin,0,0,0,.064,.074,.064)
  b(palm,skin,-s*.042,.036,.021,.033,.044,.035)
  arms.push({s,palm,cap:b(core,coat,0,0,0,.086),upper:part(core,coat,.085),joint:b(core,coat,0,0,0,.079),fore:part(core,coat,.067),cuff:part(core,trim,.069)})
 }
 if(kind==='doctor'||kind==='patient')box(head,slate,0,.014,.251,.039,.012,.008)
 const watch=group(core);b(watch,slate,0,0,0,.081,.074,.074)
 box(watch,'#193649',0,.057,.028,.095,.029,.078)
 box(watch,'!#6cf3d3',0,.076,.028,.076,.008,.057)
 const spoon=group(core),cup=group(core),index=group(core)
 box(spoon,'#c0d5df',0,.09,0,.016,.22,.022)
 b(spoon,'#ecfbff',0,.207,0,.049,.012,.06)
 b(spoon,'#fcba63',0,.22,0,.039,.02,.04)
 cyl(cup,'#c3f5ff',0,.033,0,.071,.176)
 cyl(cup,'#ffaf22',0,.032,0,.074,.151)
 b(index,skin,0,0,.064,.028,.026,.085)
 function link(o,a,z){
  const d=z.clone().sub(a)
  o.position.copy(a).lerp(z,.5);o.scale.y=d.length();o.quaternion.setFromUnitVectors(Y,d.normalize())
 }
 function bend(a,d,pole,len){
  let m=a.clone().lerp(d,.5),ax=d.clone().sub(a),h=Math.sqrt(Math.max(0,len*len-ax.lengthSq()/4))
  ax.normalize();pole.addScaledVector(ax,-ax.dot(pole)).normalize()
  return m.addScaledVector(pole,h)
 }
 function pose(t,u,action='idle'){
  const walk=action==='walk',sleep=action==='sleep',wake=action==='wake',bed=sleep||wake,rise=wake?smooth((u-.14)/.61):0
  const rep=.5-.5*C(2*pi*t/2.8)
  const sit=action==='sit'?1:action==='rise'?1-smooth((u-.22)/.54):0
  const squat=action==='squat'?rep:0,heel=action==='calf'?rep:0
  const phase=2*pi*t,breath=S(2.68*t),hip=.778-.296*sit-.19*squat+.044*heel+(walk?-.036*Math.abs(C(phase)):.003*breath)
  const lift=smooth((u-.09)/.37)*(1-smooth((u-.63)/.32)),gesture=smooth(u/.29)*(1-smooth((u-.82)/.18))
  base.rotation.set(0,0,0);base.position.set(0,0,0)
  if(bed){base.rotation.set(-pi/2,0,pi/2);base.position.y=.27}
  core.position.set(walk?.026*S(phase):0,bed?0:hip,-.1*sit-.19*squat)
  core.rotation.set(bed?rise*1.32:walk?.065:action==='type'?.115:.28*squat+.06*sit,walk?.104*C(phase):.021*S(2*t),bed?0:.02*breath)
  head.rotation.set((action==='watch'?.46*gesture:action==='type'?.29:action==='think'?-.15:action==='eat'?.16*(1-lift):wake?.17*rise:walk?-.06:.042*breath),action==='watch'?.22*gesture:action==='point'?.58*gesture:action==='think'?-.34*gesture:bed?-.14:.125*S(1.51*t),action==='think'?-.17*gesture:action==='sip'?-.082*lift:.022*breath)
  head.position.y=.714+.004*breath
  const blink=1-.93*Math.pow(Math.max(0,C(t*1.98+.9)),150)
  for(const eye of eyes)eye.scale.y=Math.max(.065,blink*(bed?smooth((u-.08)/.16)*Number(wake):1))
  lip.scale.y=.013*(action==='talk'?1.3+1.2*S(t*16):action==='eat'?1+1.3*lift:1)
  for(let {s,thigh,shin,knee,foot} of legs){
   let c=((t+(s>0?.5:0))%1+1)%1, swing=Math.max(0,(c-.5)*2)
   let z=walk?(c<.5?.29-c*1.16:-.29+.58*smooth(swing)):.029*s
   const a=v(s*.107,bed?0:hip,-.1*sit-.19*squat),d=v(s*.118,bed?-.689:.078+(walk?.117*S(pi*swing):0),z)
   a.z=-.1*sit-.19*squat
   d.z+=.34*sit
   d.y+=.044*heel
   if(action==='knee'){const flex=Math.max(0,S(pi*t/1.53)*s);d.z+=.27*flex;d.y+=.263*flex}
   let j=bend(a,d,v(0,0,1),.356)
   link(thigh,a,j);link(shin,j,d);knee.position.copy(j);foot.position.copy(d)
   foot.rotation.x=walk?.35*S(2*pi*swing):.27*heel
  }
  spoon.visible=action==='eat';cup.visible=action==='sip';index.visible=action==='point'
  for(let {s,palm,upper,joint,fore,cap,cuff} of arms){
   const a=v(s*.203,.375,0)
   let d=v(s*.28,-.085,.081),pole=v(s*.46,-1,-.48)
   if(sit||squat)d.lerp(v(s*.16,.29,.49),Math.max(sit,squat))
   if(walk){d.set(s*.277,-.05+.082*C(phase)**2,.084+s*.278*C(phase));pole.set(s*.2,-.4,-1)}
   if(bed)d.set(s*.249,.002,.152)
   if(action==='type')d.set(s*.114,.283+.022*S(t*14+s),.435+.036*C(t*7+s))
   if(action==='talk')d.set(s*(.295+.05*S(t*3)),.19+.07*C(t*4+s),.309+.065*S(t*3+s))
   if(action==='point'&&s===1){d.lerp(v(.5,.454,.393),gesture);index.position.copy(d);index.rotation.y=.73}
   if(action==='watch'){d.lerp(s===1?v(-.036,.355,.333):v(.062,.33,.446),gesture)}
   if(action==='think'&&s===-1)d.lerp(v(-.071,.542,.258),gesture)
   if(action==='eat'&&s===-1){
    d.set(-.163+.069*lift,.292+.13*lift,.454-.099*lift)
    spoon.position.copy(d);spoon.rotation.set(-.52,0,-.418)
   }
   if(action==='sip'&&s===-1){
    d.set(-.236+.125*lift,.296+.171*lift,.398-.061*lift)
    cup.position.copy(d).add(v(.093,.012,0));cup.rotation.x=-.55*lift
   }
   const elbow=bend(a,d,pole,.253)
   cap.position.copy(a);joint.position.copy(elbow);palm.position.copy(d)
   link(upper,a,elbow);link(fore,elbow,d);link(cuff,elbow.clone().lerp(d,.66),elbow.clone().lerp(d,.82))
   if(s===1)watch.position.copy(elbow).lerp(d,.71)
  }
 }
 pose(0,0)
 return pose
}
