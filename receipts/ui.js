"use strict";
const E=window.AgentReceipt,$=id=>document.getElementById(id);
const n=x=>x===null||x===undefined?"—":x.toLocaleString("en-US"),sec=x=>x===null?"—":x<60?x+"s":Math.floor(x/60)+"m "+x%60+"s";
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
let current=null,synthetic=false,busy=false;
function metric(label,val,foot){const x=el("div",undefined,"metric");x.append(el("span",label),el("strong",val),el("small",foot));return x}
function render(report,isDemo){current=report;synthetic=isDemo;$("results").hidden=false;$("clear").disabled=false;
 $("scope").textContent=isDemo?"SYNTHETIC demonstration · no customer data":report.files+" selected log files · new receipt IDs for this selection";
 const rs=report.receipts,sub=rs.reduce((s,x)=>s+x.subagent.uncached,0),uncached=rs.reduce((s,x)=>s+x.total.uncached,0);
 $("kpis").replaceChildren(metric("Root tasks",n(rs.length),report.coverage.observed_root_completions+" completions observed"),metric("Model responses",n(report.coverage.attributed_responses),"deduplicated and attributed"),metric("Uncached input",n(uncached),"tokens, not charges"),metric("Subagent uncached",n(sub),uncached?Math.round(sub/uncached*100)+"% of observed uncached":"no observed share"));
 for(const k of ["baseline","candidate"]){const opts=rs.map(r=>{const o=el("option",r.receipt+" · "+n(r.total.uncached)+" uncached · "+r.subagent_threads+" agents");o.value=r.receipt;return o});const blank=el("option","Select a receipt");blank.value="";$(k).replaceChildren(blank,...opts)}
 if(rs.length){$("baseline").value=rs[0].receipt;if(rs.length>1)$("candidate").value=rs[1].receipt}
 resetVerdicts();$("rows").replaceChildren(...rs.slice(0,250).map(r=>{const tr=el("tr");for(const v of [r.receipt,r.root_status,sec(r.root_elapsed_seconds),n(r.subagent_threads),n(r.total.input),n(r.total.uncached),n(r.total.output)])tr.append(el("td",v));return tr}));
 $("quality").textContent="Attributed "+report.coverage.attributed_responses+" of "+report.coverage.valid_responses+" validated responses. Displaying "+Math.min(rs.length,250)+" of "+rs.length+" receipts. "+Object.entries(report.exclusions).map(([k,v])=>k.replaceAll("_"," ")+": "+v).join("; ");
 $("limits").replaceChildren(...report.caveats.map(v=>el("li",v)));compare()
}
function resetVerdicts(){$("verdictA").value="unassessed";$("verdictB").value="unassessed";$("same").checked=false}
function receipt(r,name){const x=el("article",undefined,"receipt");x.append(el("div",name,"eyebrow"),el("h3",r.receipt+" · "+r.root_status),el("p",r.models.join(", ")||"Unreported model","small"));
 const stack=el("div",undefined,"stack"),unc=r.total.uncached;for(const v of [r.root.uncached,r.subagent.uncached,r.other_linked.uncached]){const s=el("span");s.style.width=(unc?100*v/unc:0)+"%";stack.append(s)}x.append(stack,el("div","Uncached split: root "+n(r.root.uncached)+" · subagent "+n(r.subagent.uncached)+" · other "+n(r.other_linked.uncached),"legend"));
 const dl=el("dl");for(const [a,b] of [["Total input",n(r.total.input)],["Cached input",n(r.total.cached)],["Uncached input",n(r.total.uncached)],["Output",n(r.total.output)],["Root elapsed",sec(r.root_elapsed_seconds)],["Subagent threads",n(r.subagent_threads)],["Completed agent-turn seconds",sec(r.subagent_sum_seconds)],["Agent-covered clock seconds",sec(r.subagent_union_seconds)],["Concurrent overlap",sec(r.parallel_overlap_seconds)],["Subagent completions after root",n(r.subagent_completions_after_root)],["Non-complete linked turns",n(r.noncomplete_linked_turns)]])dl.append(el("dt",a),el("dd",b));x.append(dl);return x}
function selected(){if(!current)return [];return ["baseline","candidate"].map(k=>current.receipts.find(r=>r.receipt===$(k).value))}
function compare(){const [a,b]=selected();const c=E.comparison(a,b,$("verdictA").value,$("verdictB").value,$("same").checked);$("comparison").replaceChildren(...[a&&receipt(a,"Baseline"),b&&receipt(b,"Candidate")].filter(Boolean));
 if(!c){$("conclusion").textContent="Select two distinct receipts.";return}
 const delta=Object.entries(c.observed_delta_pct).map(([k,v])=>k+": "+(v===null?"—":(v>0?"+":"")+v+"%")).join(" · ");$("conclusion").textContent=c.conclusion+" "+delta;
}
async function ingest(files){if(busy)return;busy=true;const selected=[...files].filter(f=>f.name.endsWith(".jsonl")).sort((a,b)=>b.lastModified-a.lastModified).slice(0,100);if(!selected.length){$("status").textContent="Choose JSONL files.";busy=false;return}for(const k of ["pick","folder","demo"])$(k).disabled=true;
 const stats={},parts=[];try{for(let i=0;i<selected.length;i++){const f=selected[i],s=E.scanner(stats),reader=f.stream().pipeThrough(new TextDecoderStream()).getReader();let pending="";while(true){const {done,value}=await reader.read();if(done)break;pending+=value;const lines=pending.split("\n");pending=lines.pop();for(const l of lines)if(l.trim())s.add(l)}if(pending.trim())s.add(pending);parts.push(s.finish());$("status").textContent="Read "+(i+1)+" / "+selected.length+" logs locally";await new Promise(r=>setTimeout(r,0))}const r=E.analyze(parts,stats);r.files=selected.length;render(r,false);$("status").textContent="Done. "+r.coverage.root_tasks+" root task receipts; no files uploaded."}catch{$("status").textContent="A selected file could not be read. Try selecting fewer files."}finally{busy=false;for(const k of ["pick","folder","demo"])$(k).disabled=false}}
function demo(){const s=E.scanner({});const rec=(type,payload)=>s.add(JSON.stringify({type,timestamp:"2026-12-29T01:00:00Z",payload}));
 rec("session_meta",{id:"leader",thread_source:"user"});for(let i=1;i<=3;i++)rec("session_meta",{id:"worker"+i,thread_source:"subagent"});
 const use=(rid,root,turn,thread,input,cached,output)=>rec("token_usage_record",{response_id:rid,root_turn_id:root,turn_id:turn,thread_id:thread,model:"gpt-6.3-astra",usage:{input_tokens:input,cached_input_tokens:cached,output_tokens:output,reasoning_output_tokens:10,total_tokens:input+output}});
 const life=(root,turn,start,end)=>rec("event_msg",{type:"task_complete",root_turn_id:root,turn_id:turn,started_at:start,completed_at:end});
 use("a","a","a","leader",250000,200000,1500);life("a","a",1000,1300);
 for(let i=1;i<=3;i++){use("w"+i,"a","w"+i,"worker"+i,160000,100000,1000);life("a","w"+i,1010+i*15,1180+i*15)}
 use("b","b","b","leader",210000,195000,1800);life("b","b",2000,2230);
 use("wb","b","wb","worker1",80000,70000,600);life("b","wb",2020,2140);
 const r=E.analyze([s.finish()]);r.files=0;render(r,true);$("status").textContent="Synthetic examples only. Set independent verdicts to see how the gate works."}
function save(kind){if(!current)return;const [a,b]=selected(),c=E.comparison(a,b,$("verdictA").value,$("verdictB").value,$("same").checked);let payload;
 if(kind==="json")payload=JSON.stringify({...current,synthetic_demo:synthetic,comparison:c},null,2);else{payload="# Agent Receipt comparison\n\n"+(synthetic?"SYNTHETIC DEMO — NOT REAL DATA\n\n":"")+(c?c.conclusion+"\n\n"+JSON.stringify(c,null,2)+"\n\n"+JSON.stringify({baseline:a,candidate:b},null,2):"Select two distinct receipts before comparing.")+"\n\nLimitations:\n"+current.caveats.map(x=>"- "+x).join("\n")}
 const url=URL.createObjectURL(new Blob([payload],{type:kind==="json"?"application/json":"text/markdown"}));const aTag=el("a");aTag.href=url;aTag.download="agent-receipt"+(synthetic?"-demo":"")+"."+kind;aTag.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
$("pick").onclick=()=>$("files").click();$("folder").onclick=()=>$("folderfiles").click();for(const k of ["files","folderfiles"])$(k).onchange=e=>ingest(e.target.files);$("demo").onclick=demo;$("clear").onclick=()=>{current=null;synthetic=false;resetVerdicts();$("results").hidden=true;for(const k of ["kpis","baseline","candidate","comparison","rows","limits"])$(k).replaceChildren();for(const k of ["scope","conclusion","quality"])$(k).textContent="";$("files").value="";$("folderfiles").value="";$("clear").disabled=true;$("status").textContent="Cleared."};
for(const k of ["baseline","candidate"])$(k).onchange=()=>{resetVerdicts();compare()};for(const k of ["verdictA","verdictB","same"])$(k).onchange=compare;$("download").onclick=()=>save("json");$("md").onclick=()=>save("md");if(location.hash==="#demo")demo();
