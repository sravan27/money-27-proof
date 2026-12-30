'use strict';
const voucher=(guid='synthetic-guid-001',type='Sales')=>({
 metadata:{type:'Voucher',remoteid:'SYNTHETIC-ID',vchkey:'SYNTHETIC-KEY',vchtype:type,objview:'SYNTHETIC'},
 date:{type:'Date',value:'20261220'},guid,vouchertypename:type,vouchernumber:'SYNTHETIC-001',
 isdeleted:false,isdeletedvchretained:false,masterid:{type:'Number',value:'1001'},voucherkey:{type:'Number',value:'2001'},
 amount:{type:'Amount',value:'-123.45'},ledgerentries:[{ledgername:'Synthetic Ledger',amount:{type:'Amount',value:'-123.45'}}]
});
const collection=(...records)=>({status:'1',data:{metadata:{is_cmp_dep_type:true,cmp_locus:4,cmp_dep_type:64},collection:records}});
module.exports={voucher,collection};
