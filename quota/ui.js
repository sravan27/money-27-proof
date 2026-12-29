"use strict";
const $=id=>document.getElementById(id);
const engine=window.QuotaIncident;
let selected=[],report=null,busy=false,demoMode=false;
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function setFiles(files,folderMode=false){
  if(busy)return;
  const matching=Array.from(files).filter(f=>/\.jsonl$/i.test(f.name));
  selected=folderMode?matching.sort((a,b)=>b.lastModified-a.lastModified).slice(0,100):matching;
  $("selection").textContent=selected.length?`${selected.length} JSONL file(s) selected${folderMode&&matching.length>selected.length?" (newest 100 of "+matching.length+")":""} · ${(selected.reduce((s,f)=>s+f.size,0)/1048576).toFixed(1)} MB`:"No JSONL files selected";
  $("run").disabled=!selected.length;$("clear").disabled=!selected.length&&!report;
  $("status").textContent=selected.length?"Ready to analyze on-device.":"Choose files ending in .jsonl.";
}
function toggleBusy(v){busy=v;$("pick").disabled=v;$("folder").disabled=v;$("demo").disabled=v;$("run").disabled=v||!selected.length;$("clear").disabled=v||(!selected.length&&!report);$("days").disabled=v;$("times").disabled=v}
async function ingest(file,scanner,onBytes){
  const reader=file.stream().getReader(),decoder=new TextDecoder();let tail="";
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;onBytes(value.byteLength);const chunk=tail+decoder.decode(value,{stream:true}),lines=chunk.split("\n");tail=lines.pop();for(const line of lines){if(line.trim())scanner.add(line)}}
    const end=tail+decoder.decode();if(end.trim())scanner.add(end);
  }finally{reader.releaseLock()}
}
function card(label,value,sub){const root=el("div","card");root.append(el("span","",label),el("b","",value),el("small","",sub));return root}
function bar(label,n){const row=el("div","barrow "+label.toLowerCase()),track=el("div","track"),fill=el("i");fill.style.width=(n===null?0:Math.min(100,Math.max(0,n)))+"%";track.append(fill);row.append(el("span","",label),track,el("strong","",n===null?"—":n+"%"));return row}
function render(r,synthetic){
  report=r;demoMode=synthetic;$("results").hidden=false;$("clear").disabled=false;
  $("result-tag").textContent=synthetic?"SYNTHETIC DEMO · NOT REAL DATA":"Local report · review before sharing";
  $("coverage").textContent=`${engine.fmt(r.modern_responses)} response-ID records · ${engine.fmt(r.legacy_responses)} validated legacy records · ${r.date_scope}`;
  $("cards").replaceChildren(card("Validated responses",engine.fmt(r.responses),`${r.sessions} pseudonymized threads`),
    card("Weighted cache",r.cache_pct===null?"—":r.cache_pct+"%","Cached input ÷ total input"),
    card("Uncached input",engine.fmt(r.uncached_input_tokens),"Tokens, not dollars"),
    card("Candidate incidents",r.incident_candidates,`${r.recovered_candidates} recovered; ${r.same_reported_configuration} same reported configuration`));
  const incidentEls=[];
  for(const e of r.candidates){
    const a=el("article"),head=el("div","incident-head"),left=el("div"),miss=el("div","miss");left.append(el("h3","",e.session+" · "+e.model),el("p","",e.comparison+" · effort "+e.effort+" · "+(e.utc||"time redacted")));miss.append(el("b","",engine.fmt(e.uncached_input)),el("small","","uncached tokens"));head.append(left,miss);
    a.append(head,el("div","gap",e.idle_minutes+" min observed gap"),bar("Before",e.previous_cache_pct),bar("After",e.current_cache_pct),bar("Follow-up",e.followup_cache_pct),el("p","small",`Input: ${engine.fmt(e.previous_input)} → ${engine.fmt(e.current_input)} tokens.`));
    const q=el("div","quota");q.append(el("strong","","Nearby quota usage (% used) · not attributed"));
    if(e.quota_observations.length){const ul=el("ul");for(const v of e.quota_observations)ul.append(el("li","",`${v.window_minutes} min ${v.window} window: ${v.before_pct}% → ${v.after_pct}% (${v.observed_change_pp} pp over ${v.interval_seconds}s). ${v.observation}; ${v.scope}; ${v.other_observed_responses} other observed responses.`));q.append(ul)}else q.append(el("p","","No eligible nearby readings."));
    a.append(q);incidentEls.push(a);
  }
  if(!incidentEls.length){const a=el("article");a.append(el("h3","","No matching cache-drop candidates"),el("p","","This is not confirmation that the quota meter is correct. Review the coverage and test a comparable task if needed."));incidentEls.push(a)}
  $("incidents").replaceChildren(...incidentEls);
  const trs=[];for(const [k,v] of Object.entries(r.exclusions)){const tr=el("tr");tr.append(el("td","",k.replaceAll("_"," ")),el("td","",engine.fmt(v)));trs.push(tr)}$("quality").replaceChildren(...trs);
  $("limits").replaceChildren(...r.caveats.map(v=>el("li","",v)));
}
async function run(){
  if(busy||!selected.length)return;toggleBusy(true);$("progress").hidden=false;$("progress").value=0;
  $("status").textContent="Reading selected files locally…";const c={},parts=[];let bytes=0,total=selected.reduce((s,f)=>s+f.size,0);
  try{
    for(let i=0;i<selected.length;i++){
      const scanner=engine.createScanner("local-file-"+i,c);
      await ingest(selected[i],scanner,n=>{bytes+=n;$("progress").value=total?100*bytes/total:100});
      parts.push(scanner.finish());$("status").textContent=`Processed ${i+1} of ${selected.length} files…`;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    const days=Number($("days").value),result=engine.analyze(parts,c,days?Date.now()-days*86400000:0,$("times").checked);
    render(result,false);$("status").textContent=`Done. ${result.responses.toLocaleString()} validated responses · ${result.incident_candidates} candidate incidents. No log data left your device.`;
  }catch{$("status").textContent="Unable to read one or more files. Try selecting a smaller set or use the Python CLI."}
  finally{$("progress").hidden=true;toggleBusy(false)}
}
function demo(){
  if(busy)return;const c={},scanner=engine.createScanner("demo-file",c),base="2026-12-29T";
  const record=(type,at,payload)=>scanner.add(JSON.stringify({type,timestamp:base+at+":00Z",payload}));
  const use=(at,rid,turn,cached)=>record("token_usage_record",at,{response_id:rid,thread_id:"synthetic-thread",session_id:"synthetic-root",turn_id:turn,model:"gpt-6.3-astra",usage:{input_tokens:20000,cached_input_tokens:cached,output_tokens:10,reasoning_output_tokens:3,total_tokens:20010}});
  const snap=(at,pct)=>record("event_msg",at,{type:"token_count",rate_limits:{limit_id:"codex",primary:{window_minutes:300,used_percent:pct,resets_at:1798704000}}});
  record("session_meta","08:00",{id:"synthetic-thread",creator_account_id:"synthetic-account"});
  record("turn_context","08:00",{turn_id:"A",model:"gpt-6.3-astra",effort:"high"});use("08:00","r1","A",19800);
  record("turn_context","10:00",{turn_id:"B",model:"gpt-6.3-astra",effort:"high"});use("10:00","r2","B",1000);
  snap("10:01",0);use("10:02","r3","B",19800);snap("10:02",17);
  render(engine.analyze([scanner.finish()],c,0,$("times").checked),true);
  $("status").textContent="Synthetic demonstration. These values are illustrative, not customer data.";
}
function download(kind){
  if(!report)return;
  const content=kind==="json"?JSON.stringify({...report,synthetic_demo:demoMode},null,2):((demoMode?"SYNTHETIC DEMO — NOT REAL DATA\n\n":"")+engine.supportNote(report));
  const url=URL.createObjectURL(new Blob([content],{type:kind==="json"?"application/json":"text/markdown"}));
  const a=el("a");a.href=url;a.download="quota-incident"+(demoMode?"-synthetic-demo":"")+"."+(kind==="json"?"json":"md");a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$("pick").addEventListener("click",()=>$("files").click());$("folder").addEventListener("click",()=>$("folder-input").click());$("folder-input").addEventListener("change",e=>setFiles(e.target.files,true));$("files").addEventListener("change",e=>setFiles(e.target.files));
for(const name of ["dragover","dragenter"])$("drop").addEventListener(name,e=>{e.preventDefault();$("drop").classList.add("drag")});
$("drop").addEventListener("dragleave",()=>$("drop").classList.remove("drag"));$("drop").addEventListener("drop",e=>{e.preventDefault();$("drop").classList.remove("drag");setFiles(e.dataTransfer.files)});
$("run").addEventListener("click",run);$("demo").addEventListener("click",demo);
$("clear").addEventListener("click",()=>{selected=[];report=null;demoMode=false;$("files").value="";$("folder-input").value="";$("results").hidden=true;$("cards").replaceChildren();$("incidents").replaceChildren();$("quality").replaceChildren();setFiles([]);$("status").textContent="Cleared selected files and report."});
$("markdown").addEventListener("click",()=>download("markdown"));$("json").addEventListener("click",()=>download("json"));$("print").addEventListener("click",()=>window.print());
if(location.hash==="#demo")demo();
