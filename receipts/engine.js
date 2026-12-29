/* Agent Receipt. Local metadata only; no prompts, paths, IDs, commands, or API calls exported. */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.AgentReceipt=api})(globalThis,function(){
"use strict";
const obj=x=>x&&typeof x==="object"&&!Array.isArray(x);
const id=x=>typeof x==="string"&&x.length>0&&x.length<=300?x:null;
const count=x=>Number.isSafeInteger(x)&&x>=0;
const epoch=x=>Number.isSafeInteger(x)&&x>0&&x<4102444800;
const timestamp=x=>typeof x==="string"&&/(Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const safeModel=x=>typeof x==="string"&&/^(gpt|codex|chatgpt|o[1-9])[a-zA-Z0-9._-]{0,64}$/.test(x)?x:"unreported";
const add=(o,k,v=1)=>{o[k]=(o[k]||0)+v};
const array=(m,k)=>{if(!m.has(k))m.set(k,[]);return m.get(k)};
const key=(...x)=>JSON.stringify(x);
function scanner(stats={}){
 const responses=[],events=[],meta=[];
 return {add(line){let row;try{row=JSON.parse(line)}catch{add(stats,"malformed_lines");return}
 const p=row?.payload;if(!obj(p))return;const t=timestamp(row.timestamp);
 if(row.type==="session_meta"){const thread=id(p.id),source=p.thread_source;if(thread&&["user","subagent"].includes(source))meta.push([thread,source]);return}
 if(row.type==="token_usage_record"){
  const rid=id(p.response_id),root=id(p.root_turn_id),turn=id(p.turn_id),thread=id(p.thread_id),session=id(p.session_id),u=p.usage;
  if(!rid||!root||!turn||!thread||!obj(u)||t===null||![u.input_tokens,u.cached_input_tokens,u.output_tokens,u.reasoning_output_tokens??0].every(count)||u.cached_input_tokens>u.input_tokens||(u.reasoning_output_tokens??0)>u.output_tokens||("total_tokens"in u&&u.total_tokens!==u.input_tokens+u.output_tokens)){add(stats,"invalid_or_unattributed_responses");return}
  responses.push({rid,root,turn,thread,session,model:safeModel(p.model),input:u.input_tokens,cached:u.cached_input_tokens,output:u.output_tokens,reasoning:u.reasoning_output_tokens??0,t});return
 }
 if(row.type!=="event_msg"||!["task_started","task_complete","turn_aborted"].includes(p.type))return;
 const root=id(p.root_turn_id)||id(p.turn_attribution?.root_turn_id),turn=id(p.turn_id),start=p.started_at;
 if(!root||!turn||!epoch(start)){add(stats,"invalid_lifecycle_records");return}
 const end=p.type==="task_complete"&&epoch(p.completed_at)&&p.completed_at>=start?p.completed_at:null;
 if(p.type==="task_complete"&&end===null){add(stats,"invalid_completion");return}
 events.push({root,turn,type:p.type,start,end});
 },finish(){return {responses,events,meta}}}
}
function union(intervals){let sum=0,last=null;for(const [start,end] of intervals.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1])){if(last===null||start>last){sum+=end-start;last=end}else if(end>last){sum+=end-last;last=end}}return sum}
function analyze(parts,stats={}){
 const records=new Map(),conflicts=new Set(),metas=new Map(),turns=new Map(),lifecycle=new Map();
 for(const part of parts){
  for(const [thread,source] of part.meta){if(!metas.has(thread))metas.set(thread,new Set());metas.get(thread).add(source)}
  for(const e of part.events){const k=key(e.root,e.turn);if(!lifecycle.has(k))lifecycle.set(k,new Map());const m=lifecycle.get(k),ek=key(e.type,e.start,e.end);if(m.has(ek))add(stats,"replayed_lifecycle_rows");else m.set(ek,e)}
  for(const e of part.responses){
   if(conflicts.has(e.rid))continue;const old=records.get(e.rid);
   if(!old){records.set(e.rid,e);continue}
   if(["root","turn","thread","model","input","cached","output","reasoning"].some(k=>old[k]!==e[k])){records.delete(e.rid);conflicts.add(e.rid);add(stats,"conflicting_response_ids");continue}
   add(stats,"duplicate_response_records");old.t=Math.min(old.t,e.t)
  }
 }
 for(const e of records.values())array(turns,key(e.root,e.turn)).push(e);
 const groups=new Map();
 for(const [k,rows] of turns){
  const [root,turn]=JSON.parse(k),threads=new Set(rows.map(e=>e.thread));
  if(threads.size!==1){add(stats,"ambiguous_turn_thread_responses",rows.length);continue}
  const thread=[...threads][0],source=metas.get(thread),isRoot=root===turn;
  const role=isRoot?"root":source?.size===1&&source.has("subagent")?"subagent":"linked";
  const ev=[...(lifecycle.get(k)?.values()||[])],starts=new Set(ev.filter(x=>x.type==="task_started").map(x=>x.start)),finished=ev.filter(x=>x.type==="task_complete"),aborts=ev.filter(x=>x.type==="turn_aborted");
  // Copied/forked histories can contain an abort plus the authoritative completion.
  // Count a completion only for an attributed turn with an unambiguous recorded start/end.
  const uniqueComplete=new Map(finished.map(e=>[key(e.start,e.end),e]));
  const exact=uniqueComplete.size===1?[...uniqueComplete.values()][0]:null;
  const valid=exact&&(starts.size===0||(starts.size===1&&starts.has(exact.start)));
  const status=valid?"completed":finished.length?"ambiguous":aborts.length&&starts.size<=1?"abort observed":"no completion observed";
  if(valid&&aborts.length)add(stats,"completed_turns_with_replayed_or_earlier_abort");
  if(status==="ambiguous")add(stats,"ambiguous_lifecycles");
  let g=groups.get(root);if(!g){g=[];groups.set(root,g)}
  g.push({role,thread,status,interval:valid?[exact.start,exact.end]:null,responses:rows.length,
     input:rows.reduce((s,x)=>s+x.input,0),cached:rows.reduce((s,x)=>s+x.cached,0),output:rows.reduce((s,x)=>s+x.output,0),reasoning:rows.reduce((s,x)=>s+x.reasoning,0),models:[...new Set(rows.map(x=>x.model))]});
 }
 const ids=[...groups.keys()].sort(),receipts=[];
 for(let i=0;i<ids.length;i++){
  const all=groups.get(ids[i]),root=all.find(x=>x.role==="root"),rest=all.filter(x=>x.role!=="root"),sub=rest.filter(x=>x.role==="subagent");
  const intervals=sub.filter(x=>x.interval).map(x=>x.interval),sum=intervals.reduce((s,[a,b])=>s+b-a,0),span=union(intervals);
  const totals=xs=>({responses:xs.reduce((s,x)=>s+x.responses,0),input:xs.reduce((s,x)=>s+x.input,0),cached:xs.reduce((s,x)=>s+x.cached,0),uncached:xs.reduce((s,x)=>s+x.input-x.cached,0),output:xs.reduce((s,x)=>s+x.output,0),reasoning:xs.reduce((s,x)=>s+x.reasoning,0)});
  const total=totals(all),subTotal=totals(sub),rootTotal=totals(root?[root]:[]);
  const complete=root?.status==="completed",wall=root?.interval?root.interval[1]-root.interval[0]:null;
  const afterRoot=root?.interval?intervals.filter(x=>x[1]>root.interval[1]).length:null;
  receipts.push({receipt:"T"+String(i+1).padStart(3,"0"),root_status:root?.status||"root not observed",root_elapsed_seconds:wall,
    turns:all.length,subagent_threads:new Set(sub.map(x=>x.thread)).size,subagent_turns:sub.length,other_linked_turns:rest.length-sub.length,
    completed_subagent_turns:intervals.length,subagent_sum_seconds:sum,subagent_union_seconds:span,parallel_overlap_seconds:sum-span,subagent_completions_after_root:afterRoot,
    noncomplete_linked_turns:rest.filter(x=>x.status!=="completed").length,root:rootTotal,subagent:subTotal,other_linked:totals(rest.filter(x=>x.role==="linked")),total,
    models:[...new Set(all.flatMap(x=>x.models))].sort(),outcome:"not assessed"});
 }
 receipts.sort((a,b)=>b.total.uncached-a.total.uncached||a.receipt.localeCompare(b.receipt));
 return {schema:"agent-receipt/v1",receipts,coverage:{valid_responses:records.size,attributed_responses:receipts.reduce((s,x)=>s+x.total.responses,0),root_tasks:receipts.length,observed_root_completions:receipts.filter(x=>x.root_status==="completed").length},exclusions:stats,caveats:["Observed local records only. Missing logs and unsupported legacy records can undercount; no billing equivalence.","Root completion is not task success. Verify outcomes independently; linked turns are not automatically subagents.","Agent-seconds sum concurrent work; union measures covered clock seconds, not model compute or idle-free time.","Copied lifecycle rows deduplicated by root/turn/start/end. Conflicts are not treated as proven completion.","Reasoning is a subset of output, and cached input is a subset of input. No estimated dollars."]};
}
function comparison(a,b,va="unassessed",vb="unassessed",same=false){
 if(!a||!b||a.receipt===b.receipt)return null;
 const passed=same&&va==="pass"&&vb==="pass"&&a.root_status==="completed"&&b.root_status==="completed";
 const delta=(x,y)=>x>0?Math.round(1000*(y-x)/x)/10:null;
 return {baseline:a.receipt,candidate:b.receipt,acceptance:{baseline:va,candidate:vb,same_criteria:!!same},comparable_accepted:passed,
 observed_delta_pct:{input:delta(a.total.input,b.total.input),uncached:delta(a.total.uncached,b.total.uncached),output:delta(a.total.output,b.total.output),elapsed:a.root_elapsed_seconds!==null&&b.root_elapsed_seconds!==null?delta(a.root_elapsed_seconds,b.root_elapsed_seconds):null},
 conclusion:passed?"Both marked passing against the same criteria; observed resource differences are comparable, not causal proof.":"Descriptive comparison only. No efficiency win claimed until both outputs pass the same independent criteria."}
}
return {scanner,analyze,comparison,union};
});
