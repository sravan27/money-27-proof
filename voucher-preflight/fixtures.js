(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./planner'));else root.VoucherFixtures=factory(root.VoucherPlanner)})(typeof globalThis!=='undefined'?globalThis:this,function(P){
 const sale=(guid='S1',alterId=10,totalPaise=118000)=>({guid,alterId,type:'sale',currency:'INR',status:'active',date:'2026-12-01',party:'Synthetic Customer',totalPaise,items:[{itemCode:'DEMO',qty:2,ratePaise:50000,hsn:'SAMPLE'}],taxes:[{account:'Synthetic tax A',amountPaise:9000},{account:'Synthetic tax B',amountPaise:9000}],taxMetadata:{irn:'SYNTHETIC-IRN-NOT-VALID',ackNo:'DEMO',ewayBill:'DEMO'}})
 const receipt={guid:'R1',alterId:1,type:'receipt',currency:'INR',status:'active',date:'2026-12-02',party:'Synthetic Customer',invoiceGuid:'S1',totalPaise:59000}
 const credit={guid:'C1',alterId:1,type:'credit',currency:'INR',status:'active',date:'2026-12-03',party:'Synthetic Customer',invoiceGuid:'S1',totalPaise:-59000,items:[{itemCode:'DEMO',qty:-1,ratePaise:50000,hsn:'SAMPLE'}],taxes:[{account:'Synthetic tax A',amountPaise:-4500},{account:'Synthetic tax B',amountPaise:-4500}]}
 const journal={guid:'J1',alterId:1,type:'contra',currency:'INR',status:'active',date:'2026-12-04',totalPaise:50000,entries:[{account:'Example Bank',debitPaise:50000,creditPaise:0},{account:'Example Cash',debitPaise:0,creditPaise:50000}]}
 const prior=v=>({guid:v.guid,alterId:v.alterId,type:v.type,currency:v.currency,party:v.party,docname:'DEMO-'+v.guid,docstatus:1,payloadSignature:P.canonical(v)})
 const s1=sale(), s2=sale('S2'), s3=sale('S3'), s4=sale('S4'), s5=sale('S5');
 const changed={...s2,alterId:11,date:'2026-12-02'}, cancelled={...s3,alterId:11,status:'cancelled'};
 const demo={snapshotKind:'partial',prior:[s1,s2,s3,s4].map(prior),vouchers:[s1,s1,receipt,credit,journal,changed,cancelled,s5,{...sale('BAD'),totalPaise:100},{...sale('CONFLICT'),alterId:8},{...sale('CONFLICT'),alterId:8,date:'2026-12-05'},{...receipt,guid:'MISSING',invoiceGuid:'DOES-NOT-EXIST'},{...receipt,guid:'P1',type:'payment',invoiceGuid:'MISSING-PURCHASE'}]};
 return {sale,receipt,credit,journal,prior,demo}
});
