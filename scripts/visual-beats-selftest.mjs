import assert from 'node:assert/strict'
import fs from 'node:fs'
import {setting,spokenPlan} from '../style-tests/experiments/generated.mjs'
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8')
const shots=['lab','lab','desk','consult','bedroom'].map((world,i)=>({
  part:'look',props:{world},world,care:i===3?'warning':'none',limits:[],t0:i*4,t1:i*4+4
}))
const captions=[{words:[{w:'lab',start:.2},{w:'Lab.',start:6},{w:'doctor',start:14},{w:'sleep',start:19.9}]}]
const plan={shots,captions}, sets=shots.map(setting)
const marks=spokenPlan(plan,sets)
assert.deepEqual(marks.map(m=>m?.at),[null,.5,null,undefined,null])
assert.equal(marks[3],null)
assert.equal(marks[0].view,'medium')
assert.equal(marks[1].view,'wide')
assert.deepEqual(spokenPlan(structuredClone(plan),sets),marks)
assert.equal(setting({...shots[0],peak:1}),null)
assert.equal(setting({...shots[0],limits:['context']}),null)
for(const path of ['agents/flat-writer.md','agents/flat-shots.md','agents/flat-visual.md','style-tests/hsd/agent_scenes.md','style-tests/hsd/agent_look.md'])
  assert.match(read(path),/Dopamine Loop/)
assert.match(read('agents/flat-writer.md'),/each chapter resolves/)
assert.match(read('src/flat/kit/render.mjs'),/String\(v3.spokenPlan\)/)
console.log('V3 spoken beats, protected shots, camera cache and story routes passed')

// Replay the native director with a deterministic measuring rig. Run out of
// order as well, because cloud rendering divides an episode across workers.
const {runInNewContext}=await import('node:vm')
const director=read('style-tests/experiments/director.js')
const sub=(a,b)=>director.slice(director.indexOf(a),director.indexOf(b,director.indexOf(a)))
const rig=runInNewContext(sub('function gesturePhase','function bridgePose')+
  '((u,mark)=>{const time=u,ease=x=>x*x*(3-2*x); let step=.34*u+.66*ease(u);'+
  sub('if(mark!=null){','let id=shots[i]')+
  'return [step,gesturePhase(time,mark)]})')
for(const mark of [.28,.35,.5,.67,.78]){
  const frames=Array.from({length:241},(_,i)=>rig(i/240,mark)[0])
  assert.equal(frames[0],0)
  assert.equal(frames.at(-1),1)
  assert.ok(frames.every((v,i)=>!i || (v>=frames[i-1] && v-frames[i-1]<.012)))
  const p=rig(mark,mark)[0]
  assert.ok(Math.abs(p-rig(mark-.0001,mark)[0])<1e-6)
  assert.ok(Math.abs(p-rig(mark+.0001,mark)[0])<1e-6)
  assert.ok(Math.abs(rig(mark,mark)[1]-.29)<1e-9)
  for(const i of [240,119,0,151])assert.equal(rig(i/240,mark)[0],frames[i])
}
console.log('Camera and gesture phase passed 5 reveal positions at 60 fps')
