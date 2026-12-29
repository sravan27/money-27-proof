/* Local-only Codex metadata analyzer. No fetch, storage, or telemetry. */
(function(root,factory){
  const engine=factory();
  if(typeof module==="object"&&module.exports) module.exports=engine; else root.QuotaIncident=engine;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const increment=(c,k,n=1)=>{c[k]=(c[k]||0)+n};
  const id=v=>typeof v==="string"&&v.length>0&&v.length<300?v:null;
  const obj=v=>v&&typeof v==="object"&&!Array.isArray(v);
  const time=v=>typeof v==="string"&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
  const model=v=>typeof v==="string"&&/^(?:gpt|codex|chatgpt|o[1-9])[a-zA-Z0-9._-]{0,64}$/.test(v)?v.toLowerCase():"unreported";
  const effort=v=>["none","minimal","low","medium","high","xhigh","max","ultra"].includes(v)?v:"unreported";
  const fields=["input_tokens","cached_input_tokens","output_tokens","reasoning_output_tokens"];
  function usage(v,direct=false){
    if(!obj(v)||fields.slice(0,3).some(k=>!(k in v)))return null;
    const a=fields.map(k=>v[k]??0);
    if(a.some(x=>!Number.isSafeInteger(x)||x<0)||a[1]>a[0])return null;
    if(direct&&(a[3]>a[2]||("total_tokens" in v&&v.total_tokens!==a[0]+a[2])))return null;
    return a;
  }
  function createScanner(fileAlias,c){
    let sid=fileAlias,account=null,modern=false,previous=null;
    const direct=[],legacy=[],snapshots=[],compactions=[],turns=new Map(),lc={};
    function add(line){
      let row;try{row=JSON.parse(line)}catch{increment(c,"invalid_json");return}
      if(!obj(row)||!obj(row.payload))return;
      const p=row.payload,t=time(row.timestamp),scope=account?"account:"+account:"file:"+fileAlias;
      if(row.type==="session_meta"){sid=id(p.id)||id(p.session_id)||sid;account=id(p.creator_account_id);return}
      if(row.type==="turn_context"){
        const k=id(p.turn_id);if(k){const v=[model(p.model),effort(p.effort)],old=turns.get(k);turns.set(k,old&&JSON.stringify(old)!==JSON.stringify(v)?["unreported","unreported"]:v)}return;
      }
      if(row.type==="compacted"&&t!==null){compactions.push([sid,t]);return}
      if(row.type==="token_usage_record"){
        modern=true;const a=usage(p.usage,true),rid=id(p.response_id);
        if(!a||!rid||t===null){increment(c,"invalid_response_records");return}
        direct.push({t,sid:id(p.thread_id)||id(p.session_id)||sid,rid,account,scope,turn:id(p.turn_id),model:model(p.model),
          input:a[0],cached:a[1],output:a[2],reasoning:a[3],source:"response"});return;
      }
      if(p.type!=="token_count"||t===null)return;
      if(obj(p.rate_limits))for(const slot of ["primary","secondary"]){
        const w=p.rate_limits[slot];if(!obj(w))continue;
        const reset=w.resets_at,mins=w.window_minutes,pct=w.used_percent;
        if(![reset,mins,pct].every(Number.isFinite)||pct<0||pct>100||mins<=0||mins>100000||reset*1000<=t||reset>4102444800)continue;
        snapshots.push({scope,limit:id(p.rate_limits.limit_id)||"unknown",slot,mins:Math.floor(mins),reset:Math.floor(reset),t,pct});
      }
      if(!obj(p.info))return;
      const total=usage(p.info.total_token_usage),last=usage(p.info.last_token_usage);
      if(!total||!last){increment(lc,"legacy_invalid_usage");return}
      if(previous&&total.every((x,i)=>x===previous[i])){increment(lc,"legacy_duplicate_usage_rows");return}
      if(previous){
        const delta=total.map((x,i)=>x-previous[i]);previous=total;
        if(delta.some(x=>x<0)){increment(lc,"legacy_counter_resets");return}
        if(delta.some((x,i)=>x!==last[i])){increment(lc,"legacy_nonmatching_delta_rows");return}
      }else{
        previous=total;
        if(total.some((x,i)=>x!==last[i])){increment(lc,"legacy_initial_partial_counter");return}
      }
      legacy.push({t,sid,rid:null,account,scope,model:"unreported",effort:"unreported",input:last[0],cached:last[1],output:last[2],reasoning:last[3],source:"legacy"});
    }
    function finish(){
      for(const e of direct){const [m,ef]=turns.get(e.turn)||["unreported","unreported"];e.effort=m==="unreported"||m===e.model?ef:"unreported";delete e.turn}
      increment(c,modern?"modern_files":"legacy_files");
      if(!modern)for(const [k,v] of Object.entries(lc))increment(c,k,v);
      return {events:modern?direct:legacy,snapshots,compactions};
    }
    return {add,finish};
  }
  const percent=e=>e.input?e.cached/e.input:null, rp=e=>percent(e)===null?null:Math.round(percent(e)*10000)/100;
  const round=(n,d=1)=>Math.round(n*10**d)/10**d;
  const mapPush=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v)};
  function unique(events,c){
    const direct=new Map(),legacy=new Map(),conflict=new Set(),modernThreads=new Set(events.filter(e=>e.rid).map(e=>e.sid));
    for(const e of events){
      if(!e.rid){const k=JSON.stringify([e.sid,e.t,e.input,e.cached,e.output,e.reasoning]);if(legacy.has(k))increment(c,"duplicate_legacy_rows");else legacy.set(k,e);continue}
      if(conflict.has(e.rid))continue;
      const a=direct.get(e.rid);
      if(!a){direct.set(e.rid,{...e});continue}
      if(["sid","model","input","cached","output","reasoning"].some(k=>a[k]!==e[k])||(a.account&&e.account&&a.account!==e.account)){conflict.add(e.rid);direct.delete(e.rid);increment(c,"conflicting_response_ids");continue}
      increment(c,"duplicate_response_records");a.t=Math.min(a.t,e.t);a.account=a.account||e.account;if(a.account)a.scope="account:"+a.account;if(a.effort!==e.effort)a.effort="unreported";
    }
    const l=[...legacy.values()].filter(e=>!modernThreads.has(e.sid));increment(c,"legacy_rows_in_modern_sessions_excluded",legacy.size-l.length);
    return [...direct.values(),...l].sort((a,b)=>a.t-b.t||a.sid.localeCompare(b.sid));
  }
  function cycles(snapshots,c){
    const m=new Map();for(const x of snapshots){if(x.scope.startsWith("file:"))increment(c,"same_file_unscoped_quota_snapshots");mapPush(m,JSON.stringify([x.scope,x.limit,x.slot,x.mins]),x)}
    const result=[];
    for(const [key,rows] of m){
      const [scope,limit,slot,mins]=JSON.parse(key),groups=[];
      for(const x of rows.sort((a,b)=>a.reset-b.reset||a.t-b.t)){
        let g=groups[groups.length-1];if(!g||x.reset-g.anchor>5){g={anchor:x.reset,points:new Map()};groups.push(g)}
        if(!g.points.has(x.t))g.points.set(x.t,new Set());g.points.get(x.t).add(x.pct);
      }
      for(const g of groups){const points=[];for(const [t,p] of g.points){if(p.size===1)points.push({t,pct:[...p][0]});else increment(c,"conflicting_quota_timestamps")}points.sort((a,b)=>a.t-b.t);if(points.length)result.push({scope,limit,slot,mins,points})}
    }
    return result;
  }
  function nearby(event,cy,ev){
    const result=[];
    for(const g of cy){
      if(g.scope!==event.scope)continue;
      let i=g.points.findIndex(p=>p.t>event.t);if(i<0)i=g.points.length;
      let before=g.points[i-1],after=g.points[i],observation="bracketing";
      if(!before||!after||event.t-before.t>600000||after.t-event.t>600000){
        const first=g.points.findIndex(p=>p.t>=event.t);
        if(first<0||first+1>=g.points.length||g.points[first].t-event.t>60000)continue;
        before=g.points[first];after=g.points[first+1];if(after.t-before.t>600000)continue;observation="first-to-next after response";
      }
      const other=ev.filter(e=>e!==event&&e.scope===event.scope&&e.t>=before.t&&e.t<=after.t).length;
      result.push({window_minutes:g.mins,window:g.slot,limit:g.limit==="codex"?"codex":"other/unreported",scope:g.scope.startsWith("account:")?"observed account":"same log file; account unreported",observation,before_pct:before.pct,after_pct:after.pct,observed_change_pp:round(after.pct-before.pct,2),interval_seconds:Math.round((after.t-before.t)/1000),other_observed_responses:other});
    }
    return result;
  }
  function analyze(parts,c={},since=0,includeTimes=false){
    const all=unique(parts.flatMap(p=>p.events),c),relevant=all.filter(e=>e.t>=since),threads=new Map(),comp=new Map(),cy=cycles(parts.flatMap(p=>p.snapshots),c);
    for(const e of all)mapPush(threads,e.sid,e);
    for(const [sid,t] of parts.flatMap(p=>p.compactions))mapPush(comp,sid,t);
    const aliases=new Map([...new Set(relevant.map(e=>e.sid))].sort().map((s,i)=>[s,"S"+String(i+1).padStart(3,"0")]));
    const candidates=[];
    for(const [sid,rows] of threads){
      const ct=comp.get(sid)||[];
      for(let i=1;i<rows.length;i++){
        const prev=rows[i-1],e=rows[i],gap=(e.t-prev.t)/60000,pc=percent(prev),cc=percent(e);
        if(e.t<since||gap<60||e.input<10000||pc===null||cc===null||pc<.8||cc>.2)continue;
        if(ct.some(t=>prev.t<=t&&t<=e.t)){increment(c,"candidate_compaction_excluded");continue}
        if(["model","effort"].some(k=>prev[k]!==e[k]&&prev[k]!=="unreported"&&e[k]!=="unreported")){increment(c,"candidate_config_change_excluded");continue}
        const same=["model","effort"].every(k=>prev[k]===e[k]&&e[k]!=="unreported");
        let follow=null;
        for(const n of rows.slice(i+1,i+4)){
          if(n.t-e.t>900000||ct.some(t=>e.t<=t&&t<=n.t)||["model","effort"].some(k=>e[k]!==n[k]))break;
          if(percent(n)!==null){follow=n;if(percent(n)>=.8)break}
        }
        const candidate={session:aliases.get(sid),model:e.model,effort:e.effort,comparison:same?"same reported model and effort":"configuration not fully reported",source:e.source,idle_minutes:round(gap,1),previous_input:prev.input,previous_cache_pct:rp(prev),current_input:e.input,current_cache_pct:rp(e),uncached_input:e.input-e.cached,followup_cache_pct:follow?rp(follow):null,followup_delay_seconds:follow?Math.round((follow.t-e.t)/1000):null,quota_observations:nearby(e,cy,all)};
        if(includeTimes)candidate.utc=new Date(e.t).toISOString();candidates.push(candidate);
      }
    }
    candidates.sort((a,b)=>b.uncached_input-a.uncached_input);
    const input=relevant.reduce((s,e)=>s+e.input,0),cached=relevant.reduce((s,e)=>s+e.cached,0);
    return {version:"1.0-web",schema:"context-os/quota-incident/v1",date_scope:includeTimes?"UTC timestamps included":"response times omitted",
      responses:relevant.length,modern_responses:relevant.filter(e=>e.source==="response").length,legacy_responses:relevant.filter(e=>e.source==="legacy").length,sessions:aliases.size,input_tokens:input,cached_input_tokens:cached,uncached_input_tokens:input-cached,cache_pct:input?round(100*cached/input,2):null,output_tokens:relevant.reduce((s,e)=>s+e.output,0),
      incident_candidates:candidates.length,same_reported_configuration:candidates.filter(e=>e.comparison.startsWith("same")).length,candidate_uncached_input:candidates.reduce((s,e)=>s+e.uncached_input,0),recovered_candidates:candidates.filter(e=>(e.followup_cache_pct||0)>=80).length,candidates:candidates.slice(0,25),exclusions:Object.fromEntries(Object.entries(c).filter(([,v])=>v).sort()),caveats:[
        "Local observations, not server-side billing telemetry or proof of a provider defect.",
        "Quota readings use percent used, not percent remaining, and are rounded and account-wide; other users/devices may be outside the scanned logs.",
        "Candidates are heuristics. Cache eligibility, context changes, and unreported configuration remain uncertain.",
        "Input includes cached input. No dollar estimates; reasoning tokens are not added to output."
      ]};
  }
  const fmt=n=>n===null||n===undefined?"—":n.toLocaleString("en-US");
  function supportNote(r){
    const lines=["# Codex quota incident evidence","",r.date_scope,
      `Responses: ${fmt(r.responses)} (${fmt(r.modern_responses)} modern, ${fmt(r.legacy_responses)} validated legacy); weighted cache: ${fmt(r.cache_pct)}%; uncached input: ${fmt(r.uncached_input_tokens)}.`,
      `Candidates: ${r.incident_candidates}; ${r.recovered_candidates} recovered to ≥80% in comparable follow-up responses.`,"",
      "| Thread | Gap min | Cache before | Cache after | Follow-up | Uncached input | Model / effort |","|---|---:|---:|---:|---:|---:|---|"];
    for(const e of r.candidates)lines.push(`| ${e.session}${e.utc?" "+e.utc:""} | ${e.idle_minutes} | ${e.previous_cache_pct}% | ${e.current_cache_pct}% | ${fmt(e.followup_cache_pct)} | ${fmt(e.uncached_input)} | ${e.model} / ${e.effort} |`);
    lines.push("","## Nearby quota usage (% used), not attributed");
    for(const e of r.candidates)for(const q of e.quota_observations)lines.push(`- ${e.session}: ${q.window_minutes} min window, ${q.before_pct}% → ${q.after_pct}% (${q.observed_change_pp} pp / ${q.interval_seconds}s), ${q.observation}, ${q.scope}; ${q.other_observed_responses} other observed responses.`);
    lines.push("","## Interpretation limits",...r.caveats.map(c=>"- "+c),"","Produced locally by Context OS Quota Incident. Review before sharing.");
    return lines.join("\n")+"\n";
  }
  return {createScanner,analyze,supportNote,fmt};
});
