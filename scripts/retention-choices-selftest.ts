import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, feedback, guidance, rowsFor, select } from "../src/flat/retention-choice.js";

const data = mkdtempSync(join(tmpdir(), "informed-retention-"));
const when = "2026-11-10", id = "S1-test";
const file = (dir:string,name:string,value:unknown) => {
  mkdirSync(join(data,dir),{recursive:true});
  writeFileSync(join(data,dir,name), JSON.stringify(value));
};
const remote = "abC_dEFGh-1";
const post = { platform:"youtube", format:"short", status:"scheduled", remote_id:remote };
const queued = {date:when,id,kind:"short",status:"ready",posts:[post],script:{scenes:[{narration:"Your body reacts. Why? Here is how."}]}};
const curve = {window:[when,"2026-11-17"],captured_at:"2026-11-19T12:00:00Z",hold_pct:{s5:90,s30:42},curve_pct:Array(100).fill(50)};
const save = (m:unknown, format="short",video_id=remote) => file("analytics/retention",remote+".json",{format,video_id,published:when,duration_sec:67,milestones:{d7:m}});
const queue = (x:unknown) => file("queue/"+when,id+".json",x);
try {
  assert.equal(guidance(data,"short").videos,0);
  queue(queued); save(curve);
  assert.equal(rowsFor(data,"short")[0].opening,90);
  assert.equal(rowsFor(data,"long").length,0);
  assert.equal(rowsFor(data,"short", Date.parse("2026-11-18")).length,0);
  for (const item of [{...queued,status:"held"},{...queued,posts:[{...post,status:"failed"}]}, {...queued,posts:[{...post,platform:"tiktok"}]}]) {
    queue(item); assert.equal(rowsFor(data,"short").length,0);
  }
  queue(queued);
  for (const bad of [{empty:true},{window:[when,"2026-11-13"]},{captured_at:when},{curve_pct:[55,88]}, {curve_pct:Array(100).fill(null)}, {curve_pct:Array(100).fill(0)}, {hold_pct:{s5:null}}]) {
    save({...curve,...bad}); assert.equal(rowsFor(data,"short").length,0);
  }
  save(curve,"long"); assert.equal(rowsFor(data,"short").length,0);
  save(curve,"short","other"); assert.equal(rowsFor(data,"short").length,0);
  save(curve);
  file("queue/"+when,"S2.json",{...queued,id:"S2"});
  assert.equal(rowsFor(data,"short").length,1);
  const tags = feedback(id,{framework:"five-beat-reveal", scenes:[{text:"Three steps matter."}]} as any);
  assert.deepEqual(tags,{retention_v1:{id,framework:"five-beat-reveal",hook:"number_statement",middle:"middle_statement"}});
  assert.deepEqual(feedback(id,{} as any),{});
  file("published","topics.json",[{date:when,kind:"short",...tags}]);
  queue({...queued,script:undefined});
  assert.equal(rowsFor(data,"short")[0].framework,"five-beat-reveal");
  assert.equal(rowsFor(data,"short")[0].hook,"number_statement");
  assert.equal(describe(["What now?"])?.hook,"question");
  assert.equal(describe(["Your body changes."])?.hook,"viewer_statement");
  assert.equal(describe(["One two why? four five"])?.middle,"middle_question");
  const rows = Array.from({length:12},(_,i)=>({id:String(i), seconds:60, opening:i<6?95:45,story:i<6?20:70,
    framework:i<6?"myth-bust":"five-beat-reveal",hook:i<6?"viewer_statement" as const:"number_statement" as const,
    middle:i<6?"middle_question" as const:"middle_statement" as const}));
  const result=select(rows,"short");
  assert.equal(result.hook.preferred,"viewer_statement");
  assert.equal(result.framework.preferred,"five-beat-reveal");
  assert.equal(result.middle.preferred,"middle_statement");
  assert.equal(select(rows.slice(0,9),"short").hook.preferred,null);
  assert.equal(select(rows.map(r=>({...r,opening:60})),"long").hook.preferred,null);
  assert.equal(select(rows.map((r,i)=>({...r,seconds:i<6?20:120})),"short").hook.preferred,null);
  assert.equal(select(rows.map(r=>({...r,hook:"question"})),"short").hook.preferred,null);
  assert.equal(select(rows.map(r=>({...r,opening:150-r.opening})),"long").hook.preferred,"number_statement");
  console.log("PASS: verified joins, age, exclusions, deduplication, future labels, cohorts, independent choices and fallback.");
} finally { rmSync(data,{recursive:true,force:true}); }
