/* Synthetic-only verifier for recorded HubSpot list API responses. No network. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PageVerifier=factory()})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const cursor=x=>typeof x==='string'&&x.length>0&&x===x.trim();
const stable=x=>Array.isArray(x)?'['+x.map(stable).join(',')+']':obj(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
const validRecord=r=>obj(r)&&cursor(r.id)&&obj(r.properties)&&Object.values(r.properties).every(v=>v===null||typeof v==='string');
const validQuery=q=>obj(q)&&Number.isInteger(q.limit)&&q.limit>=1&&q.limit<=100&&typeof q.archived==='boolean'&&!own(q,'after')&&Object.values(q).every(v=>v===null||['string','boolean','number'].includes(typeof v)||(Array.isArray(v)&&v.every(x=>typeof x==='string')));
const copy=x=>JSON.parse(JSON.stringify(x));
function retryHint(headers, observedAt){
 if(!obj(headers))return null;
 const key=Object.keys(headers).find(k=>k.toLowerCase()==='retry-after');
 if(!key)return null;
 const v=headers[key];
 if(typeof v!=='string')return {raw:null,seconds:null,valid:false};
 if(/^\d+$/.test(v)&&Number.isSafeInteger(Number(v)))return {raw:v,seconds:Number(v),valid:true};
 const d=Date.parse(v),start=Date.parse(observedAt);
 if(/^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d\d:\d\d:\d\d GMT$/.test(v)&&Number.isFinite(d)&&Number.isFinite(start)&&new Date(d).toUTCString()===v) return {raw:v,seconds:Math.max(0,Math.ceil((d-start)/1000)),valid:true};
 return {raw:v,seconds:null,valid:false};
}
function verify(input){
 if(!obj(input)||!['contacts','companies'].includes(input.endpoint)||!validQuery(input.query)||!Array.isArray(input.frames))throw new TypeError('Expected endpoint (contacts/companies), query (limit/archived and captured parameters), and frames array');
 const endpoint=input.endpoint,query=copy(input.query);
 const cp=input.checkpoint;
 let expected=null,accepted=[],all=new Map(),finished=false,acceptedFrames=[];
 if(cp!==undefined){
   if(!obj(cp)||cp.schema!=='offline-page-review-v2'||cp.endpoint!==endpoint||!validQuery(cp.query)||stable(cp.query)!==stable(query)||!Array.isArray(cp.frames)||cp.frames.length<1||!cursor(cp.nextAfter))throw new TypeError('Invalid synthetic checkpoint');
   const prior=verify({endpoint,query,frames:cp.frames});
   if(prior.status!=='INCOMPLETE'||!prior.checkpoint||prior.checkpoint.nextAfter!==cp.nextAfter||prior.acceptedPageCount!==cp.frames.length)throw new TypeError('Checkpoint history must replay as an accepted nonterminal cursor chain');
   expected=cp.nextAfter;
   acceptedFrames=copy(cp.frames);
   for(const f of acceptedFrames){
     accepted.push(f.requestAfter);
     const b=typeof f.body==='string'?JSON.parse(f.body):f.body;
     for(const r of b.results)all.set(r.id,copy(r));
   }
 }
 const events=[];
 function finish(status,reason,detail={}){
  const complete=status==='COMPLETE';
  return {schema:'offline-page-review-v2',endpoint,query,status,complete,reason,...detail,acceptedPageCount:accepted.length,stagedRecordCount:all.size,completeRecordCount:complete?all.size:null,events,checkpoint:!complete&&expected!==null&&!finished?{schema:'offline-page-review-v2',endpoint,query,nextAfter:expected,frames:copy(acceptedFrames)}:null,completeRecords:complete?[...all.values()]:null,notice:'Synthetic recorded-response verifier only. No external requests, retries, credentials or FileMaker writes. COMPLETE means supplied frame history (including checkpoint replay) ended in a valid terminal page. Capture provenance and query metadata are operator assertions, not authenticated; no live-account completeness guarantee.'}
 }
 for(let ix=0;ix<input.frames.length;ix++){
  const f=input.frames[ix],fail=(code,note,detail={})=>{events.push({frame:ix+1,action:code,note});return finish(code,note,{failedFrame:ix+1,...detail})};
  if(finished)return fail('BLOCK_EXTRA_FRAME','Additional response supplied after terminal page');
  if(!obj(f)||f.endpoint!==endpoint||!validQuery(f.query)||stable(f.query)!==stable(query))return fail('BLOCK_REQUEST_IDENTITY','Recorded endpoint/query does not match the reviewed stream');
  if(!own(f,'requestAfter')||f.requestAfter!==expected)return fail('BLOCK_REQUEST_CURSOR','Recorded request cursor does not match checkpoint');
  if(!Number.isInteger(f.httpStatus)||f.httpStatus<100||f.httpStatus>599)return fail('BLOCK_STATUS','Missing or invalid HTTP status');
  if(f.httpStatus===429)return fail('PAUSE_RATE_LIMIT','429 response. No automatic retry; resume only with same cursor after operator review.',{retryAfter:retryHint(f.headers,f.observedAt)});
  if(f.httpStatus!==200)return fail('BLOCK_HTTP','Expected HTTP 200; error response cannot be terminal',{httpStatus:f.httpStatus});
  let body=f.body;
  if(typeof body==='string'){try{body=JSON.parse(body)}catch{return fail('BLOCK_BODY','Response is not valid JSON')}}
  if(!obj(body)||!Array.isArray(body.results)||own(body,'status')||own(body,'error')||own(body,'errors')||own(body,'category')||own(body,'message')||own(body,'total'))return fail('BLOCK_BODY','Expected success envelope with results array, not error envelope');
  if(body.results.length>query.limit||body.results.some(r=>!validRecord(r)))return fail('BLOCK_RECORD','Invalid record ID/properties or page exceeds the recorded request limit');
  let next=null;
  if(own(body,'paging')){
   if(!obj(body.paging)||!obj(body.paging.next)||!cursor(body.paging.next.after))return fail('BLOCK_PAGING','Paging is present but next.after is absent or malformed');
   next=body.paging.next.after;
   if(next===expected||accepted.includes(next))return fail('BLOCK_CURSOR_LOOP','Cursor repeats an already requested page');
   if(body.results.length===0)return fail('BLOCK_EMPTY_NONTERMINAL','Empty page advertises continuation; verify source response');
  }
  // Evaluate whole page before advancing: no half-page acceptance or silent duplicate collapse.
  const seen=new Map();
  for(const r of body.results){
   const old=seen.get(r.id)||all.get(r.id);
   if(old)return fail(stable(old)===stable(r)?'BLOCK_DUPLICATE_ID':'BLOCK_PAYLOAD_DRIFT',stable(old)===stable(r)?'Duplicate record ID across or within pages; omission cannot be ruled out':'Same ID has conflicting payload; review source snapshot', {recordId:r.id});
   seen.set(r.id,r);
  }
  for(const r of body.results)all.set(r.id,copy(r));
  accepted.push(expected);acceptedFrames.push(copy(f));
  events.push({frame:ix+1,action:'ACCEPT_PAGE',records:body.results.length,nextAfter:next});
  expected=next;
  if(next===null)finished=true;
 }
 if(finished)return finish('COMPLETE','Valid HTTP 200 success envelope with no paging field, after a verified cursor chain');
 return finish('INCOMPLETE','No valid terminal page. Staged records are not a complete export');
}
return {verify,retryHint};
});
