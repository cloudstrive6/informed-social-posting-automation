import assert from "node:assert/strict";
import { reviewPlan,alignPair } from "../src/flat/review-window.js";
import { labelNameProblems } from "../src/flat/words.js";
for(const kind of ["long","short"]){
 const scenes=Array.from({length:10},(_,i)=>({id:"s"+i,text:"Example statement "+String.fromCharCode(65+i)+".",limits:[],care:"none",cause:"",corrects:""}));
 const lines=scenes.map(s=>({scene:s.id,text:s.text}));
 const input:any={kind,title:"Test",framework:"test",scenes,lines_to_check:lines,earlier_findings:[],reworded_for_the_voice:[]};
 const claims=lines.map(l=>({...l,result:"supported",sources:[{url:"a",supports:"fixture"}],against:"Test against contrary evidence",limits:"limited"}));
 const fact:any={out:{claims,verdict:"REVISE",medicine_actions:[],findings:[]},reviewedAt:500,searches:2,opened:["a","b"]};
 const prior={input:structuredClone(input),fact};
 input.scenes[4].text=lines[4].text="Changed line.";
 const plan=reviewPlan(input,prior,1000);
 assert.deepEqual(plan.input.lines_to_check.map(l=>l.scene),["s0","s3","s4","s5","s9"]);
 const fresh=structuredClone(fact);fresh.out.claims=plan.input.lines_to_check.map(l=>({...claims.find(c=>c.scene===l.scene),...l}));
 const mixed=structuredClone(fresh);
 mixed.out.claims[0].sources.push({url:"unopened",supports:"more"});
 assert.throws(()=>plan.merge(mixed));
 const result=plan.merge(fresh);assert.equal(result.out.claims.length,10);assert.equal(result.out.verdict,"REVISE");
 assert.equal(result.out.claims[4].text,"Changed line.");
 assert.throws(()=>plan.merge(fact));assert.throws(()=>plan.merge({...fresh,opened:["z","y"]}));
 for(const override of [{reviewedAt:0},{reviewedAt:2000},{evidenceDigests:["broken"]},{opened:["x","y"]},{searches:1},{out:{...fact.out,verdict:"HOLD"}},{out:{...fact.out,medicine_actions:[{}]}},{out:{...fact.out,findings:[{line:"whole script"}]}}]){
   assert.equal(reviewPlan(input,{input:prior.input,fact:{...fact,...override}},1000).input,input);
 }
 assert.equal(reviewPlan(input,prior,3600501).input,input);
 const hook={...input,lines_to_check:[...lines,{scene:"hook",text:"Changed hook"}]};
 assert.equal(reviewPlan(hook,prior,1000).input,hook);
 const scene={...scenes[3],text:"These cells can release two different hormones together.",limits:["Amylin is released alongside insulin."]};
 const d:any={scenes:[scene],lines:[{scene:scene.id,text:scene.text}]};
 const problems=labelNameProblems(d);assert.equal(problems.length,1);
 const [x]=alignPair(d,problems);assert.equal(x.scenes[0].text,x.lines![0].text);assert.deepEqual(labelNameProblems(x),[]);
 assert.equal(alignPair(d,[...problems,"other"]).length,0);
 assert.equal(alignPair({...d,scenes:[{...scene,care:"warning"}]},problems).length,0);
 scene.limits=["Amylin is not released alongside insulin."];assert.equal(alignPair(d,problems).length,0);
 console.log(kind,"PASS cache scope, expiry, complete merge, source isolation, caption consistency and ambiguity");
}
