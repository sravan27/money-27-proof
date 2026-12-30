(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.PageFixtures=factory()})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const record=i=>({id:String(i),createdAt:'2026-12-01T10:00:00Z',updatedAt:'2026-12-01T10:00:00Z',archived:false,properties:{firstname:'Synthetic',lastname:'Contact '+i,email:'sample'+i+'@example.invalid'}});
 const query={limit:100,archived:false};
 const page=(requestAfter,results,next,endpoint='contacts')=>({endpoint,query,requestAfter,httpStatus:200,body:next===undefined?{results}:{results,paging:{next:{after:next}}}});
 const first=page(null,Array.from({length:100},(_,i)=>record(i+1)),'opaque-100');
 const last=page('opaque-100',[record(101)]);
 const examples={
   success:{endpoint:'contacts',query,frames:[first,last]},
   limited:{endpoint:'contacts',query,frames:[first,{endpoint:'contacts',query,requestAfter:'opaque-100',httpStatus:429,headers:{'Retry-After':'12'},observedAt:'2026-12-29T10:00:00Z',body:{status:'error',message:'Synthetic limit'}}]},
   error:{endpoint:'contacts',query,frames:[first,{endpoint:'contacts',query,requestAfter:'opaque-100',httpStatus:401,body:{status:'error',message:'Synthetic denied'}}]},
   drift:{endpoint:'contacts',query,frames:[first,page('opaque-100',[{...record(100),properties:{firstname:'Changed'}}])]},
   incomplete:{endpoint:'contacts',query,frames:[first]}
 };
 return {record,page,first,last,examples,query};
});
