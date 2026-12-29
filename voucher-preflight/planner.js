/* Offline, synthetic revision planner. No I/O, network or mutations. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VoucherPlanner = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const validTypes = new Set(['sale','receipt','payment','contra','journal','credit']);
  const isInt = Number.isSafeInteger;
  const sum = xs => xs.reduce((a,b) => a + b, 0);
  const byGuid = (a,b) => a.guid.localeCompare(b.guid,'en');
  function canonical(value) {
    if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
    if (value && typeof value==='object') return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
    return JSON.stringify(value);
  }
  const block = (guid, action, note, alterId = null) => ({guid,alterId,action,note});
  function validate(v) {
    if(!v || typeof v!=='object'||typeof v.guid!=='string'||!v.guid.trim()||!isInt(v.alterId)||v.alterId<0) return 'Invalid GUID or AlterID';
    if(!validTypes.has(v.type)) return 'Unsupported voucher type';
    if(Object.hasOwn(v,'currency')&&v.currency!=='INR') return 'Unsupported currency: synthetic fixture permits INR only';
    if(!['active','cancelled'].includes(v.status)) return 'Invalid voucher status';
    if(typeof v.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||Number.isNaN(Date.parse(v.date))||new Date(v.date).toISOString().slice(0,10)!==v.date) return 'Invalid posting date';
    if(!isInt(v.totalPaise)) return 'Total must be safe integer paise';
    if(v.status==='cancelled') return null;
    if(v.type==='sale'||v.type==='credit') {
      if(typeof v.party!=='string'||!v.party.trim()||!Array.isArray(v.items)||!v.items.length||!Array.isArray(v.taxes)) return 'Invoice missing party/items/taxes';
      if(v.items.some(i=>!i||typeof i.itemCode!=='string'||!i.itemCode||typeof i.hsn!=='string'||!i.hsn||!isInt(i.qty)||!i.qty||!isInt(i.ratePaise)||i.ratePaise<0||!isInt(i.qty*i.ratePaise))) return 'Invalid item or HSN';
      if(v.items.some(i=>v.type==='credit'?i.qty>0:i.qty<0)) return 'Incorrect item quantity sign';
      if(v.taxes.some(t=>!t||typeof t.account!=='string'||!t.account||!isInt(t.amountPaise)||(v.type==='credit'?t.amountPaise>0:t.amountPaise<0))) return 'Invalid tax row or sign';
      const computed=sum(v.items.map(i=>i.qty*i.ratePaise))+sum(v.taxes.map(t=>t.amountPaise));
      if(!isInt(computed)||computed!==v.totalPaise) return 'Item + tax total differs from stated total';
      if(v.type==='credit'&&(typeof v.invoiceGuid!=='string'||!v.invoiceGuid.trim()||v.totalPaise>=0)) return 'Credit requires referenced invoice and negative total';
      if(v.type==='sale'&&v.totalPaise<=0) return 'Sale total must be positive';
    } else if(v.type==='receipt'||v.type==='payment') {
      if(typeof v.party!=='string'||!v.party.trim()||typeof v.invoiceGuid!=='string'||!v.invoiceGuid.trim()||v.totalPaise<=0) return 'Payment requires party, invoice and positive amount';
    } else {
      if(!Array.isArray(v.entries)||v.entries.length<2||v.entries.some(e=>!e||typeof e.account!=='string'||!e.account||!isInt(e.debitPaise)||!isInt(e.creditPaise)||e.debitPaise<0||e.creditPaise<0||((e.debitPaise>0)===(e.creditPaise>0)))) return 'Invalid journal rows';
      const d=sum(v.entries.map(e=>e.debitPaise)),c=sum(v.entries.map(e=>e.creditPaise));
      if(!isInt(d)||!isInt(c)||d!==c||d!==v.totalPaise||d<=0) return 'Journal debit/credit or stated total differs';
    }
    return null;
  }
  function draft(v) {
    const base={posting_date:v.date,docstatus:0,review_currency:'INR',review_total_paise:v.totalPaise,source_guid:v.guid,source_alter_id:v.alterId};
    if(v.type==='sale'||v.type==='credit') return {...base,doctype:'Sales Invoice',customer:v.party,items:v.items.map(i=>({item_code:i.itemCode,qty:i.qty,rate_paise:i.ratePaise,hsn_review:i.hsn})),tax_review:v.taxes.map(t=>({...t})),is_return:v.type==='credit'?1:0,return_against_source_guid:v.invoiceGuid||null,source_tax_metadata_review:v.taxMetadata||null};
    if(v.type==='receipt'||v.type==='payment') return {...base,doctype:'Payment Entry',payment_type:v.type==='receipt'?'Receive':'Pay',party:v.party,invoice_source_guid:v.invoiceGuid,allocated_amount_paise:v.totalPaise};
    return {...base,doctype:'Journal Entry',accounts:v.entries.map(e=>({...e}))};
  }
  function plan(input) {
    if(!input||!['partial','complete'].includes(input.snapshotKind)||!Array.isArray(input.vouchers)||!Array.isArray(input.prior)) throw new TypeError('Expected snapshotKind, vouchers[], prior[]');
    const priorMap=new Map(), priorConflicts=new Set(), priorInvalid=new Map(), docnameOwners=new Map(), buckets=new Map(), rows=[];
    for(const p of input.prior) {
      if(!p||typeof p.guid!=='string'||!p.guid.trim()||!isInt(p.alterId)||p.alterId<0||![0,1,2].includes(p.docstatus)||typeof p.docname!=='string'||!p.docname||!validTypes.has(p.type)) throw new TypeError('Invalid prior ERP state');
      if(priorMap.has(p.guid)) priorConflicts.add(p.guid);
      else priorMap.set(p.guid,p);
      const owner=docnameOwners.get(p.docname);
      if(owner&&owner!==p.guid){priorConflicts.add(owner);priorConflicts.add(p.guid);}
      else docnameOwners.set(p.docname,p.guid);
      try {
        if(typeof p.payloadSignature!=='string'||!p.payloadSignature) throw new Error('Missing prior payload signature');
        const signed=JSON.parse(p.payloadSignature);
        const err=validate(signed);
        if(err||canonical(signed)!==p.payloadSignature) throw new Error('Prior payload signature is invalid or not canonical');
        if(signed.guid!==p.guid||signed.alterId!==p.alterId||signed.type!==p.type||signed.party!==p.party) throw new Error('Prior signature does not agree with GUID/AlterID/type/party');
        if(Object.hasOwn(p,'currency')&&(p.currency!=='INR'||p.currency!==(signed.currency||'INR'))) throw new Error('Prior currency conflicts with signed voucher');
        if(signed.status==='cancelled'&&p.docstatus!==2) throw new Error('Cancelled source signature conflicts with prior ERP status');
      } catch(err) {priorInvalid.set(p.guid,err.message);}
    }
    for(const v of input.vouchers) {
      if(!v||typeof v.guid!=='string'||!v.guid.trim()) { rows.push(block('(missing GUID)','BLOCK_INVALID','Voucher missing GUID')); continue; }
      if(!buckets.has(v.guid)) buckets.set(v.guid,[]);
      buckets.get(v.guid).push(v);
    }
    const current=new Map(), bad=new Map();
    for(const [guid, records] of buckets) {
      const versions=new Map();
      for(const v of records) {
        const err=validate(v);
        if(err) { const reason='Invalid record: '+err; if(!bad.has(guid)||reason<bad.get(guid)) bad.set(guid,reason); continue; }
        const sig=canonical(v);
        if(versions.has(v.alterId)&&versions.get(v.alterId).sig!==sig) {const reason='Conflicting payloads share an AlterID';if(!bad.has(guid)||reason<bad.get(guid))bad.set(guid,reason);}
        else versions.set(v.alterId,{record:v,sig});
      }
      if(versions.size) {
        const ids=[...versions.keys()].sort((a,b)=>b-a);
        current.set(guid,{v:versions.get(ids[0]).record,sig:versions.get(ids[0]).sig,observed:records.length,versions:versions.size});
      }
    }
    const actions=new Map();
    const ordered=[...new Set([...buckets.keys(),...priorMap.keys()])].sort((a,b)=>a.localeCompare(b,'en'));
    for(const guid of ordered) {
      const c=current.get(guid), p=priorMap.get(guid);
      let row;
      if(priorConflicts.has(guid)) row=block(guid,'BLOCK_PRIOR_CONFLICT','Multiple prior records for GUID or shared ERP document name');
      else if(priorInvalid.has(guid)) row=block(guid,'BLOCK_PRIOR_STATE',priorInvalid.get(guid),p?.alterId??null);
      else if(bad.has(guid)) row=block(guid,'BLOCK_INVALID_OR_CONFLICT',bad.get(guid),c?.v.alterId??null);
      else if(!c) row=block(guid,input.snapshotKind==='complete'?'REVIEW_ABSENCE':'NO_ACTION_PARTIAL',input.snapshotKind==='complete'?'GUID absent from complete snapshot; verify export scope before any correction':'Partial snapshot cannot establish deletion',p?.alterId??null);
      else {
        const v=c.v;
        const base={guid,alterId:v.alterId,duplicateObservations:c.observed-c.versions,olderVersionsObserved:c.versions-1};
        const add=(action,note,proposal)=>({...base,action,note,...(proposal?{proposal}:{}),...(p?{priorDocname:p.docname}:{})});
        if(p&&v.alterId<p.alterId) row=add('NO_ACTION_STALE','Older Tally version than prior state');
        else if(p&&v.alterId===p.alterId&&p.payloadSignature!==c.sig) row=add('BLOCK_SAME_VERSION_CHANGED','Prior normalized payload signature missing or differs at same AlterID; cannot establish equality');
        else if(p&&p.docstatus===2&&v.status==='active') row=add('REVIEW_PREVIOUSLY_CANCELLED','Prior ERP record is cancelled while source is active; no automatic recreation');
        else if(p&&v.alterId===p.alterId) row=add('NOOP','Same normalized version and payload already recorded');
        else if(p&&p.type!==v.type) row=add('BLOCK_TYPE_CHANGED','Voucher type differs from prior state');
        else if(v.status==='cancelled') row=add('REVIEW_CANCEL','Explicit cancellation; human review only, no cancellation instruction');
        else if(p&&p.docstatus===2) row=add('REVIEW_PREVIOUSLY_CANCELLED','Prior ERP record is cancelled; no automatic recreation');
        else if(p&&p.docstatus===1) row=add('REVIEW_AMEND','Changed submitted record; human review only, no cancellation or amendment executed',draft(v));
        else row=add(p?'PROPOSE_DRAFT_UPDATE':'PROPOSE_DRAFT_CREATE',p?'Changed draft; review proposed mapping':'New voucher; review proposed mapping',draft(v));
      }
      actions.set(guid,row);
    }
    // Payments/credits must resolve to already-submitted active invoice (or prior submitted
    // invoice not disputed by incoming data). Never treat a proposed draft as a dependency.
    for(const guid of ordered) {
      const c=current.get(guid), row=actions.get(guid);
      if(!c||!row.proposal||!['receipt','payment','credit'].includes(c.v.type)) continue;
      const v=c.v, dep=priorMap.get(v.invoiceGuid), depAction=actions.get(v.invoiceGuid), depCurrent=current.get(v.invoiceGuid);
      // Fixture uses Sales Invoice references for incoming receipt/credit and flags payments
      // with no known supported invoice; actual supplier Purchase Invoice mapping is out of scope.
      if(v.type==='payment') { actions.set(guid,{...row,action:'REVIEW_SUPPLIER_PAYMENT',note:'Supplier payment mapping requires Purchase Invoice/account configuration; no executable payload',proposal:undefined}); continue; }
      if(!dep||dep.type!=='sale'||dep.docstatus!==1||priorConflicts.has(v.invoiceGuid)||!['NOOP','NO_ACTION_PARTIAL','NO_ACTION_STALE'].includes(depAction?.action)||depCurrent?.v.status==='cancelled'||dep.party!==v.party) {
        actions.set(guid,{...row,action:'REVIEW_DEPENDENCY',note:'Referenced invoice not a verified submitted sale for same party; hold this voucher',proposal:undefined});
      } else {
        actions.set(guid,{...row,action:'REVIEW_ALLOCATION',note:'Invoice dependency identified, but outstanding balance, previous receipts/returns and cumulative allocation are not verified; hold for human review',proposal:undefined});
      }
    }
    rows.push(...[...actions.values()]);
    rows.sort((a,b)=>byGuid(a,b)||a.action.localeCompare(b.action,'en')||a.note.localeCompare(b.note,'en'));
    const counts={}; for(const r of rows) counts[r.action]=(counts[r.action]||0)+1;
    return {schema:'synthetic-v1',snapshotKind:input.snapshotKind,notice:'Offline review only. Synthetic INR only (omitted currency assumes INR); no verified allocation or outstanding balance. No network, API credentials, financial posting, automatic cancel/amend or tax compliance assessment. Draft fields are illustrative, not API payloads.',counts,rows};
  }
  return {plan,canonical};
}));
