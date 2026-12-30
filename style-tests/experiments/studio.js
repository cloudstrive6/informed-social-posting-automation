function studio(p,d,v){
 const treadmill=d==='walk',seat=['chair','desk','sit','rise','empty'].includes(d)
 const w=group(p)
 box(w,'#49556c',0,-.16,0,7,.31,4.7)
 for(let i=-9;i<=9;i++)box(w,i%2?'#dcbc8a':'#e6cc9c',i*.367,-.02,0,.361,.04,4.6)
 box(w,'#255269',0,1.65,-2.26,7,3.3,.1)
 box(w,'#70a6ae',-3.45,1.64,0,.1,3.3,4.6)
 for(let x of [-2,1.92]){
 box(w,'#143b52',x,1.94,-2.17,2.25,1.95,.12)
 for(let j of [-1,1])box(w,'!#98dbe3',x+j*.535,1.94,-2.08,1,1.79,.06)
 for(let y of [2.55,2.74])box(w,cream,x,y,-2.01,2.27,.09,.11)
 }
 sign(w,seat?'DESK':'MOVEMENT',mint,0,2.56,-2.12,1.49,.39)
 for(let x of [-2.54,2.6]){cyl(w,coral,x,.27,-1.61,.3,.54);for(let j=-2;j<=2;j++)ball(w,j%2?'#2b9569':'#5abd82',x+j*.117,.77,-1.61,.11,.356,.11).rotation.z=-.21*j}
 const a=group(p),pose=actor(a,'hero')
 a.visible=d!=='empty'
 if(seat){
  box(w,teal,0,.367,-.12,.66,.105,.62)
  box(w,teal,0,.724,-.412,.66,.73,.1)
  cyl(w,ink,0,.17,-.12,.061,.33)
  for(let j=0;j<5;j++){let h=2*pi*j/5
   rod(w,navy,[0,.1,-.12],[.34*S(h),.071,-.12+.34*C(h)],.036);ball(w,navy,.34*S(h),.063,-.12+.34*C(h),.064)}
  if(d==='desk'){box(w,cream,0,.736,.87,1.9,.092,.78)
  for(let x of [-.8,.8])box(w,navy,x,.35,.86,.076,.71,.51)
  box(w,navy,0,.798,.61,.65,.04,.23);box(w,ink,-.42,1.08,.96,.86,.49,.05);cyl(w,ice,.67,.923,.87,.105,.27)}
 }
 let tracks=[]
 if(treadmill){
  box(w,navy,0,.11,0,1.08,.22,2.6);box(w,'#4c6376',0,.228,0,.94,.024,2.42)
  for(let i=0;i<8;i++)tracks.push(box(w,'#aabfc9',0,.244,0,.87,.007,.024))
  for(let x of [-.51,.51])rod(w,teal,[x,.2,1.02],[x,1.37,.97],.041)
  box(w,navy,0,1.36,.97,1.04,.18,.087);sign(w,'LIGHT WALK',ice,0,1.36,1.02,.92,.177);a.position.y=.243
 }
 return {run(t,u){
  pose(t,u,seat?(d==='rise'?'rise':'sit'):d)
  tracks.forEach((m,i)=>m.position.z=1.19-((i*.30+t*1.16)%2.4))
  let feet=v==='feet',face=v==='face',side=v==='side'
  return [0,feet?.5:face?(seat?1.22:1.66):seat?.8:1.03,0,feet?2.68:face?2.71:v==='wide'?7.81-2.29*u:5.13-1.25*u,feet?.15:v==='wide'?.44-.14*u:.16,side?1.39-.39*u:d==='desk'?1.26-.42*u:.63-.91*u]
 }}
}
