import assert from 'node:assert/strict';
import {cameraPlan, smooth} from './camera.js';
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
console.log('Camera timing, care, anchors, lens, axis, spacing and repeatability passed');
