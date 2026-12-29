const assert=require("node:assert/strict");
const {test}=require("node:test");
const {createScanner,analyze,supportNote}=require("./engine.js");
const base="2026-12-29T";
const row=(kind,at,payload)=>JSON.stringify({type:kind,timestamp:base+at+":00Z",payload});
const meta=(s="PRIVATE-ID",a="PRIVATE-ACCOUNT")=>row("session_meta","08:00",{id:s,creator_account_id:a,cwd:"/private/path",base_instructions:"SECRET"});
const turn=(at,id,effort="high")=>row("turn_context",at,{turn_id:id,model:"gpt-6.3-astra",effort});
const use=(at,rid,t,cached,thread="PRIVATE-ID",session="SHARED-ROOT")=>row("token_usage_record",at,{response_id:rid,thread_id:thread,session_id:session,turn_id:t,model:"gpt-6.3-astra",usage:{input_tokens:20000,cached_input_tokens:cached,output_tokens:10,reasoning_output_tokens:3,total_tokens:20010}});
const tokens=(i,c,o,r)=>({input_tokens:i,cached_input_tokens:c,output_tokens:o,reasoning_output_tokens:r});
const snap=(at,pct,total=null,last=null,reset=1798704000)=>row("event_msg",at,{type:"token_count",rate_limits:{limit_id:"codex",primary:{window_minutes:300,used_percent:pct,resets_at:reset}},info:total?{total_token_usage:total,last_token_usage:last}:undefined});
const sample=()=>[meta(),turn("08:00","A"),use("08:00","a","A",19800),turn("10:00","B"),use("10:00","b","B",1000),snap("10:01",0),use("10:02","c","B",19800),snap("10:02",17,null,null,1798704002)];
function collect(files,since=0,times=false){const counts={};const parts=files.map((rows,i)=>{const s=createScanner("file-"+i,counts);rows.forEach(s.add);return s.finish()});return analyze(parts,counts,since,times)}
test("modern response IDs deduplicate, preserve zero baseline and recovery",()=>{
 const r=collect([sample(),sample()]);assert.equal(r.responses,3);assert.equal(r.input_tokens,60000);assert.equal(r.incident_candidates,1);assert.equal(r.recovered_candidates,1);assert.equal(r.exclusions.duplicate_response_records,3);const e=r.candidates[0];assert.equal(e.uncached_input,19000);assert.equal(e.quota_observations[0].before_pct,0);assert.equal(e.quota_observations[0].observed_change_pp,17);assert.equal(e.quota_observations[0].observation,"first-to-next after response");
});
test("shared session distinct threads never generate phantom incident",()=>{const r=collect([[meta(),turn("08:00","A"),use("08:00","a","A",19800,"thread-1"),turn("10:00","B"),use("10:00","b","B",1000,"thread-2")]]);assert.equal(r.sessions,2);assert.equal(r.incident_candidates,0)});
test("known compaction and effort change exclude candidate",()=>{let a=sample();a.splice(3,0,row("compacted","09:00",{message:"SECRET"}));assert.equal(collect([a]).incident_candidates,0);a=sample();a[3]=turn("10:00","B","low");assert.equal(collect([a]).incident_candidates,0)});
test("zero-valued post-resume readings not joined across reset cycles",()=>{const a=sample();a[a.length-1]=snap("10:02",17,null,null,1798704060);assert.equal(collect([a]).candidates[0].quota_observations.length,0)});
test("unknown account snapshots stay same file",()=>{const a=[meta("PRIVATE-ID",null),turn("08:00","A"),use("08:00","a","A",19800),turn("10:00","B"),use("10:00","b","B",1000)];assert.equal(collect([a,[meta("other",null),snap("10:01",0),snap("10:02",17)]]).candidates[0].quota_observations.length,0);a.push(snap("10:01",0),snap("10:02",17));assert.equal(collect([a]).candidates[0].quota_observations[0].observed_change_pp,17)});
test("legacy counters validated and never double-counted",()=>{const a=meta(),t=tokens(20000,19800,10,3),l=[a,snap("08:00",0,t,t),snap("08:00",0,t,t),snap("08:03",0,tokens(40000,20800,20,6),tokens(20000,1000,10,3))];assert.equal(collect([l]).responses,2);const r=collect([l,sample()]);assert.equal(r.responses,3);assert.equal(r.legacy_responses,0)});
test("conflicting IDs quarantined, malformed modern never replaced by legacy",()=>{const r=collect([sample(),[meta(),turn("10:00","B"),use("10:00","b","B",5000)]]);assert.equal(r.responses,2);assert.equal(r.exclusions.conflicting_response_ids,1);const m=collect([[meta(),row("token_usage_record","08:00",{response_id:"bad"}),snap("08:00",0,tokens(10,5,1,0),tokens(10,5,1,0))]]);assert.equal(m.responses,0)});
test("report redacts sensitive IDs, content, paths and absolute times",()=>{const r=collect([sample().concat(row("response_item","10:03",{content:"SECRET_TEXT"}))]);for(const document of [JSON.stringify(r),supportNote(r)])for(const s of ["PRIVATE-ID","PRIVATE-ACCOUNT","SHARED-ROOT","/private/path","SECRET_TEXT","2026-12-29T10:00"])assert(!document.includes(s));assert(supportNote(collect([sample()],0,true)).includes("2026-12-29T10:00:00"));assert.equal(collect([["invalid","[]"]]).cache_pct,null)});

test("synthetic public-report shape: 9 to 7 percent remaining is 91 to 93 percent used",()=>{
 const a=[meta(),turn("08:00","A"),use("08:00","a","A",19800),snap("08:00",91),turn("10:20","B"),use("10:20","b","B",1500),snap("10:20",93),snap("10:21",100)];
 const r=collect([a]);const e=r.candidates[0],q=e.quota_observations[0];assert.equal(e.idle_minutes,140);assert.equal(q.before_pct,93);assert.equal(q.after_pct,100);assert.equal(q.observed_change_pp,7);
 assert(supportNote(r).includes("% used"));assert(supportNote(r).includes("93% → 100%"));assert(!supportNote(r).includes("91% → 93%"));
});
test("remaining-only field is not misread as used quota",()=>{
 const a=sample().slice(0,5);const p={type:"token_count",rate_limits:{limit_id:"codex",primary:{window_minutes:300,remaining_percent:7,resets_at:1798704000}}};
 a.push(row("event_msg","10:01",p),row("event_msg","10:02",{...p,rate_limits:{limit_id:"codex",primary:{...p.rate_limits.primary,remaining_percent:0}}}));assert.equal(collect([a]).candidates[0].quota_observations.length,0);
});
