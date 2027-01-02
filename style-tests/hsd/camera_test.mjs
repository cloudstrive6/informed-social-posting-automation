import assert from 'node:assert/strict';
import {cameraPlan, smooth, cutMotion, frameTime} from './camera.js';
const key = (t,d=3) => [t,[0,-d,0],[0,0,0],40];
const shots = Array.from({length:16},(_,i)=>({scene:String(i),t0:i,t1:i+1,cam:[key(i),key(i+1)]}));
const tl={dur:16,shots:shots.map(({t0,t1})=>({t0,t1,care:'none'}))};
const plan=cameraPlan(shots,tl);
assert.equal(plan.joins.length,15);
assert.equal(plan.cues.length,10);
assert.deepEqual(plan,cameraPlan(structuredClone(shots),structuredClone(tl)));
for(const [i,c] of plan.cues.entries()){
  assert.equal(c.kind,'travel');
  assert.ok(c.start>=0 && c.end<=16 && (!i || plan.cues[i-1].end<=c.start));
  assert.equal((c.start+c.end)/2,i+1);
}
assert.deepEqual([-1,0,.5,1,2].map(smooth),[0,0,.5,1,1]);
const a=shots[0],b=shots[1];
const test=(x,y=b,t=tl)=>cameraPlan([x,y],t);
for(const focus of ['board','chart','grid']) assert.equal(test({...a,focus}).joins.length,0);
assert.equal(test({...a,tags:[{t0:.8,t1:1}]}).joins.length,0);
for(const flags of [{care:'risk'},{names:['name']},{rehook:true}])
  assert.deepEqual(test(a,b,{dur:2,shots:[{t0:1,t1:2,...flags}]}),{joins:[],cues:[]});
assert.equal(test({...a,focus:'dial'}).joins[0].mode,'into');
assert.equal(test(a,{...b,focus:'clock'}).joins[0].mode,'out');
const same={...b,scene:a.scene};
assert.equal(test(a,same).cues.length,0);
assert.equal(test(a,{...same,cam:[key(1,-3)]}).joins.length,0);
assert.equal(test(a,{...same,cam:[key(1,1)]}).cues[0].kind,'push');
assert.equal(cameraPlan([{...a,cam:[key(0,1),key(1)]}],tl).cues[0].kind,'pull');
assert.deepEqual(cameraPlan([],tl),{joins:[],cues:[]});
// The native frame must not be layered or softened around an edit.
for(const j of plan.joins){
  const mid=(j.start+j.end)/2, h=(j.end-j.start)/2;
  assert.equal(cutMotion(j,j.start,false),0);
  assert.equal(cutMotion(j,j.end,true),0);
  assert.ok(cutMotion(j,mid,false)>0 && cutMotion(j,mid,false)<=1);
  assert.ok(cutMotion(j,mid-.5*h,false)<cutMotion(j,mid-1/60,false));
  for(const frame of [0,1,2,4,7]){
    const a=cutMotion(j,mid-frame/60,false), b=cutMotion(j,mid+frame/60,true);
    assert.ok(a>=0 && b<=0 && Math.abs(a+b)<1e-10);
  }
}
assert.ok(cutMotion({start:0,end:.24},.12,false)<.4);
assert.equal(cutMotion({start:0,end:0},0,false),0);
console.log('Camera timing, care, anchors, lens, axis, spacing and repeatability passed');

// Publication, QC and cover use one absolute clock, including after 100 s.
for (const t of [0, 50, 99.99, 100, 100.01, 120, 180-1/60]) assert.equal(frameTime(t,180), t);
assert.equal(frameTime(181,180), 179.999);
assert.equal(frameTime(-1,180), 0);

const marked=t=>({...tl,shots:[{t0:0,t1:2,words:[[t,'signal',1]]}]});
for(const t of [.93,1,1.12]){
  assert.deepEqual(test(a,b,marked(t)),{joins:[],cues:[]});
}
const trimmed=test(a,b,marked(1.27));
assert.equal(trimmed.joins.length,1);
assert.ok(trimmed.joins[0].end<=1.17+1e-8);
assert.equal(trimmed.cues[0].end,trimmed.joins[0].end);
const pan=(s,y,dx)=>({...s,cam:[[s.t0,[0,y,0],[0,0,0],40],[s.t1,[dx,y,0],[dx,0,0],40]]});
assert.equal(test(pan(a,3,1)).joins[0].dir,-1);
assert.equal(test(pan(a,3,1),pan(b,-3,1)).joins.length,0);
assert.equal(test(pan(a,3,1),pan(b,-3,-1)).joins.length,1);
console.log('Spoken reveal, camera-relative travel and matched cue boundaries passed');
