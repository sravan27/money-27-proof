'use strict';

// Read-only evidence screen for the documented 7.0 native collection envelope.
// It deliberately cannot certify a 7.2 revision, infer fields, or produce ERP payloads.
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const has=(o,k)=>isObject(o)&&Object.hasOwn(o,k);
const nonblank=x=>typeof x==='string'&&x.trim().length>0;
const typed=(x,t,check)=>isObject(x)&&x.type===t&&check(x.value);
const validDate=x=>typeof x==='string'&&/^\d{8}$/.test(x)&&(()=>{
 const iso=x.slice(0,4)+'-'+x.slice(4,6)+'-'+x.slice(6);
 const ms=Date.parse(iso);return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===iso;
})();
const decimal=x=>typeof x==='string'&&/^[+-]?\d+(?:\.\d+)?$/.test(x);

function screen(value){
 const findings=[], rows=[];
 const add=(code,path,detail)=>findings.push({code,path,detail});
 const req=(o,k,path,check,label)=>{
  const target=path+'.'+k;
  if(!has(o,k)) {add('MISSING_DOCUMENTED_FIELD',target,label);return false;}
  if(!check(o[k])){add('INVALID_DOCUMENTED_FIELD',target,label);return false;}
  return true;
 };
 if(!isObject(value)){add('INVALID_ENVELOPE','$','Expected JSON object');return result();}
 if(value.status!=='1')add('UNVERIFIED_STATUS','$.status','Documented successful response status is string 1; do not treat failure or unknown as a snapshot.');
 if(!isObject(value.data)){add('INVALID_COLLECTION','$.data','Expected data object');return result();}
 if(!isObject(value.data.metadata))add('MISSING_DOCUMENTED_FIELD','$.data.metadata','Expected data metadata object');
 if(!Array.isArray(value.data.collection)){add('INVALID_COLLECTION','$.data.collection','Expected array; absence is not deletion evidence');return result();}
 if(value.data.collection.length===0)add('EMPTY_COLLECTION','$.data.collection','No records; completeness and deletion cannot be inferred');
 const seen=new Map();
 value.data.collection.forEach((v,i)=>{
  const p='$.data.collection['+i+']',start=findings.length;
  if(!isObject(v)){add('INVALID_VOUCHER',p,'Expected voucher object');rows.push({index:i,shapeValid:false});return;}
  const validGuid=req(v,'guid',p,nonblank,'Required nonempty source GUID string');
  if(validGuid){const key=v.guid.trim().toLowerCase();if(seen.has(key)){add('DUPLICATE_GUID',p+'.guid','Repeated identity at record '+seen.get(key)+'; no revision evidence available to resolve duplicate');}else seen.set(key,i);}
  req(v,'metadata',p,x=>isObject(x)&&x.type==='Voucher','Expected documented Voucher metadata');
  req(v,'date',p,x=>typed(x,'Date',validDate),'Expected typed calendar date YYYYMMDD');
  req(v,'amount',p,x=>typed(x,'Amount',decimal),'Expected typed decimal string; preserve sign and precision');
  req(v,'vouchertypename',p,nonblank,'Expected type name string; no ERP type inference');
  req(v,'vouchernumber',p,nonblank,'Expected voucher number string; not a revision identity');
  req(v,'isdeleted',p,x=>typeof x==='boolean','Expected deletion flag boolean, not a cancellation flag');
  req(v,'isdeletedvchretained',p,x=>typeof x==='boolean','Expected retained deletion flag boolean');
  if(v.isdeleted===true||v.isdeletedvchretained===true)add('DELETION_REVIEW',p,'Deletion or retained-deletion marker requires lifecycle evidence; never cancel/delete automatically');
  if(!['allledgerentries','ledgerentries','allinventoryentries'].some(k=>Array.isArray(v[k])))add('MISSING_DOCUMENTED_FIELD',p,'No documented ledger/inventory array; no financial interpretation');
  const shapeValid=findings.length===start;
  // Names below are candidate names only. Their input appearance does not validate
  // field semantics or attest them as native 7.2 export properties.
  for(const [name,code] of [['alterid','ALTER_ID'],['iscancelled','CANCELLATION'],['currency','CURRENCY']]){
   add(has(v,name)?'UNVERIFIED_CANDIDATE_'+code:'MISSING_EXPLICIT_'+code,p+'.'+name,
       has(v,name)?'Candidate field present but not established by published sample; require explicit authorized 7.2 capture and semantics':'Required evidence absent; published collection sample does not establish this field or spelling');
  }
  rows.push({index:i,shapeValid});
 });
 add('UNVERIFIED_COMPANY_SCOPE','$.data.metadata','Published response lacks company GUID/name; verify stable company identity separately. Request company selection is not response proof.');
 add('UNVERIFIED_COMPLETENESS','$.data.collection','No verified extraction scope, page/count coverage or complete-snapshot boundary.');
 add('UNVERIFIED_ACCOUNTING_MAPPING','$.data.collection','No approved currency, ledger/customer/party, invoice-reference, tax/HSN/IRN mappings or allocation state.');
 return result();
 function result(){return {schema:'tally-native-collection-screen-v1',decision:'BLOCK_NORMALIZATION',notice:'Shape screening only. Published 7.0 example does not establish the missing 7.2 revision/lifecycle/company contract. No ERP mapping, accounting interpretation, identity values, API payload or posting. Input contents not returned.',recordCount:rows.length,rows,findings};}
}
module.exports={screen};
if(require.main===module){
 const fs=require('node:fs');
 try{
  if(process.argv.length!==3)throw new Error('Usage: node screen.js <synthetic-collection.json>');
  const input=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  console.log(JSON.stringify(screen(input),null,2));process.exitCode=2;
 }catch(e){console.error('Screening failed: '+e.message);process.exitCode=1;}
}
