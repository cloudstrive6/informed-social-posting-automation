import { createHash } from "node:crypto";
import type { Draft, FactResult } from "./schema.js";
import type { FactFile } from "./make.js";
import { hormonesIn, labelNameProblems, LABEL_NAMES } from "./words.js";

type Line = {scene: string; text: string};
type Context = Pick<Draft, "title" | "sentence" | "scenes" | "framework" | "beats"> & {
  kind: string; lines_to_check: Line[];
  earlier_findings: {line:string; severity:string}[];
  reworded_for_the_voice: unknown[];
};
type Prior = {input:Context; fact:FactFile};
const key = (l:Line) => JSON.stringify([l.scene,l.text]);
const meta = (x:Context) => JSON.stringify([x.kind,x.title,x.sentence,x.framework,x.beats,x.lines_to_check.filter(l=>l.scene==="hook")]);

// Evidence belongs to one private script lineage. It never supplies a verdict,
// safety decision, medicine action, care classification, or a resolved finding.
export function reviewPlan(input:Context, prior?:Prior, now=Date.now()) {
  const full = {input, merge:(f:FactFile)=>f};
  if (!prior || meta(input)!==meta(prior.input) || input.reworded_for_the_voice.length ||
      prior.input.reworded_for_the_voice.length || prior.input.scenes.length!==input.scenes.length) return full;
  const {fact}=prior, r=fact.out;
  if (!Number.isFinite(now) || !Number.isFinite(fact.reviewedAt) || !fact.reviewedAt || now<fact.reviewedAt || now-fact.reviewedAt>3600000 ||
      fact.searches<2 || new Set(fact.opened).size<2 ||
      (fact.evidenceDigests!==undefined && (!fact.evidenceDigests.length || !fact.evidenceDigests.every(x=>/^[0-9a-f]{64}$/.test(x)))) ||
      r.verdict==="HOLD" || r.medicine_actions.length || r.claims.some(c=>c.result==="conflict")) return full;
  // An unchanged source may support one line but not its neighbours.
  // Recheck all unresolved and high-risk contexts, including the adjacent scenes.
  const order=input.scenes.map(s=>s.id);
  if(new Set(order).size!==order.length || order.some((id,i)=>prior.input.scenes[i].id!==id))return full;
  const dirty=new Set<string>(["hook",order[0],order[order.length-1]]);
  function mark(i:number){for(const id of order.slice(Math.max(0,i-1),i+2))dirty.add(id);}
  for(const f of [...r.findings,...input.earlier_findings]){
    const matches=prior.input.lines_to_check.filter(l=>l.text===f.line);
    if(matches.length!==1 || matches[0].scene==="hook")return full;
    mark(order.indexOf(matches[0].scene));
  }
  for(const c of r.claims){
    if(["unchecked","unsupported","conflict_explained","inference"].includes(c.result)){
      if(!order.includes(c.scene))return full;
      mark(order.indexOf(c.scene));
    }
  }
  for(const [i,s] of input.scenes.entries()){
    const old=prior.input.scenes[i];
    if(s.action!==old.action || s.care!==old.care || s.corrects!==old.corrects || s.cause!==old.cause)return full;
    if(s.care!=="none" || s.corrects || JSON.stringify(s)!==JSON.stringify(old))mark(i);
  }
  const keep=new Map<string,FactResult["claims"][number]>();
  const lines=input.lines_to_check;
  if(new Set(lines.map(key)).size!==lines.length)return full;
  for(const l of lines){
    if(/\b(?:you|your|they|these|those|this|that|it|dose|prescriber|medicine|treatment|risk|adverse)\b|\d/i.test(l.text) || dirty.has(l.scene)||!order.includes(l.scene)||!prior.input.lines_to_check.some(x=>key(x)===key(l)))continue;
    const hits=r.claims.filter(c=>key(c)===key(l));
    if(hits.length!==1)continue;
    const c=hits[0];
    if(c.result!=="supported" || c.against.trim().length<20 || c.limits.trim().length<5 ||
       !c.sources.length || c.sources.some(s=>!fact.opened.includes(s.url)||!s.supports.trim()))continue;
    keep.set(key(l),c);
  }
  const pending=lines.filter(l=>!keep.has(key(l)));
  if(!keep.size || pending.length<2 || !pending.some(l=>r.claims.some(c=>c.scene===l.scene && c.result==="supported")))return full;
  const carried=[...keep.values()];
  return {input:{...input,lines_to_check:pending,verified_context:carried,
    review_scope:"Check all scenes together for meaning, safety, omissions, care, title, hook, earlier findings and medicine actions. Return claims only for lines_to_check. The host restores verified_context. If context undermines any restored claim, flag it as must and REVISE or HOLD."},
    merge(f:FactFile):FactFile {
      const answers=new Map(f.out.claims.map(c=>[key(c),c]));
      if(answers.size!==pending.length || f.out.claims.length!==pending.length || pending.some(l=>!answers.has(key(l))))throw Error("Incomplete independent review");
      if(f.searches<2||new Set(f.opened).size<2)throw Error("Incomplete fresh source review");
      for(const c of f.out.claims){
        if(["supported","inference","conflict_explained"].includes(c.result) && (!c.sources.length || !c.sources.every(s=>f.opened.includes(s.url)&&s.supports.trim())))
          throw Error("Fresh review used an unopened citation");
      }
      const claims=lines.map(l=>answers.get(key(l))??keep.get(key(l))!);
      const fingerprint=createHash("sha256").update(JSON.stringify([fact.evidenceDigests,carried])).digest("hex");
      return {...f,out:{...f.out,claims},opened:[...new Set([...f.opened,...carried.flatMap(c=>c.sources.map(s=>s.url))])],
        reviewedAt:fact.reviewedAt,reuse:{fingerprint,count:carried.length},evidenceDigests:f.evidenceDigests?.length?[...f.evidenceDigests,...(fact.evidenceDigests??[])]:undefined};
    }};
}

// The exact same pair must already be stated in the note. Never infer the
// referents from another scene, a comparison, negation, or a partial mention.
export function alignPair(d:Draft,problems:string[]):Draft[]{
  if(problems.length!==1||!problems[0].includes(LABEL_NAMES))return [];
  const x=structuredClone(d);
  const s=x.scenes.find(s=>problems[0].startsWith(s.id+":"));
  if(!s || s.care!=="none" || s.limits.length!==1 || !/^([a-z]+) is released alongside ([a-z]+)\.$/i.test(s.limits[0]) ||
    !/^(?:Those|These|The) cells can release two different hormones together(?: after a meal)?\./.test(s.text) ||
    s.text.split("two different hormones").length!==2)return [];
  const names=hormonesIn(s.limits[0]);
  if(names.length!==2 || hormonesIn(s.text).length || s.corrects || s.cause)return [];
  const replace=(t:string)=>t.replace("two different hormones",names.join(" and "));
  if(x.lines){
    const lines=x.lines.filter(l=>l.scene===s.id);
    if(lines.map(l=>l.text).join(" ")!==s.text||!lines[0]?.text.includes("two different hormones"))return [];
    lines[0].text=replace(lines[0].text);
  }
  s.text=replace(s.text);
  return labelNameProblems(x).length?[]:[x];
}
