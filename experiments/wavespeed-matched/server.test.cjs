'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {quote,enabled,sameOrigin,run,status,receiptCost,inputs,slotById,SLOTS,CAP,WAN,SEEDANCE,STORE,reservationPath,receiptPath}=require('./server.cjs');
const env={VERCEL_ENV:'preview',VERCEL_URL:'benchmark.vercel.app',SCENEFORGE_BETA_WAVESPEED_KEY:'fake',AMESROOM_WAN_BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_'+STORE+'_fake'};
const wan=slotById('dolly-wan'),seed=slotById('dolly-seedance');
function fixture({fail=false,changed=false,wrong=false}={}){
 const data=new Map(),calls=[],jobs=new Map();let n=0;
 const ledger={async put(k,v){if(data.has(k))throw Error('duplicate');data.set(k,v);},async get(k){return data.get(k)||null;}};
 const amount=m=>m===WAN?.05:.384;
 const call=async(route,input)=>{
  calls.push(route);
  if(route==='model/price'){const m=input.model_id;return {model_id:m,currency:'USD',price:m===WAN?.05:.48,discounted_price:changed&&input.input.image.includes('upload')?amount(m)-.01:amount(m)};}
  if(route==='balance')return {balance:3};
  if(route==='billings/search'){const id=input.prediction_uuids[0],m=jobs.get(id);return {has_more:false,items:m?[{prediction:{uuid:id,model_uuid:m},billing_type:'deduct',price:amount(m)}]:[]};}
  if(route==='media/upload/binary')return {download_url:'https://example.com/upload.jpg'};
  if([WAN,SEEDANCE].includes(route)){if(fail)throw Error('timeout');const id='job-'+(++n);jobs.set(id,route);return {id};}
  if(route.startsWith('predictions/')){const id=route.split('/')[1];return {id,model:wrong?'other':jobs.get(id),status:'completed',outputs:['https://example.com/clip.mp4']};}
  throw Error('unknown route');
 };
 return {data,calls,ledger,call,env,image:Buffer.from('sample')};
}
test('exact four allowlisted slots, cumulative ceiling, matching prompts and documented controls',()=>{
 assert.equal(CAP,1.06);assert.equal(SLOTS.length,4);assert.throws(()=>slotById('arbitrary'));
 assert.equal(inputs('img',wan).prompt,inputs('img',seed).prompt);
 assert.equal(inputs('img',seed).duration,4);assert.equal(inputs('img',seed).generate_audio,false);
 assert.equal(inputs('img',seed).resolution,'720p');assert.equal(inputs('img',wan).duration,undefined);
});
test('quote validates model, currency, list and discounted maximum',()=>{
 const good={model_id:SEEDANCE,currency:'USD',price:.48,discounted_price:.384};assert.equal(quote(good,seed),.384);
 for(const change of [{price:.481},{discounted_price:.49},{currency:'CAD'},{model_id:WAN},{discounted_price:NaN}])assert.throws(()=>quote({...good,...change},seed));
});
test('preview only, distinct private store, same origin',()=>{
 assert.equal(enabled(env),true);assert.equal(enabled({...env,VERCEL_ENV:'production'}),false);
 assert.equal(enabled({...env,AMESROOM_WAN_BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_prod_fake'}),false);
 assert.equal(sameOrigin({headers:{origin:'https://benchmark.vercel.app','content-type':'application/json'}},env),true);
 assert.equal(sameOrigin({headers:{origin:'https://other.test','content-type':'application/json'}},env),false);
});
test('one durable reservation per concurrent slot, independent second model',async()=>{
 const f=fixture();const results=await Promise.allSettled([run({...f,id:wan.id}),run({...f,id:wan.id})]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.calls.filter(x=>x===WAN).length,1);
 await run({...f,id:seed.id});assert.equal(f.calls.filter(x=>x===SEEDANCE).length,1);
 assert.ok(f.data.has(reservationPath(wan)));assert.ok(f.data.has(receiptPath(seed)));
 assert.equal((await status({...f,slot:seed})).receiptUsd,.384);
});
test('second pair blocked until both first pair receipts verified',async()=>{
 const f=fixture();await assert.rejects(run({...f,id:'orbit-wan'}));await run({...f,id:wan.id});
 await assert.rejects(run({...f,id:'orbit-wan'}));await run({...f,id:seed.id});await run({...f,id:'orbit-wan'});
 assert.equal(f.calls.filter(x=>x===WAN).length,2);
});
test('unknown paid submission consumes slot and prevents repeat',async()=>{
 const f=fixture({fail:true});await assert.rejects(run({...f,id:wan.id}));await assert.rejects(run({...f,id:wan.id}));
 assert.equal(f.calls.filter(x=>x===WAN).length,1);assert.equal((await status({...f,slot:wan})).status,'reserved_or_unknown');
});
test('changed price and cross-model prediction fail closed',async()=>{
 const f=fixture({changed:true});await assert.rejects(run({...f,id:wan.id}));assert.equal(f.calls.filter(x=>x===WAN).length,0);
 const g=fixture({wrong:true});await run({...g,id:wan.id});await assert.rejects(status({...g,slot:wan}));
});
test('reject wrong receipts and duplicate rows',()=>{
 const row={prediction:{uuid:'job',model_uuid:WAN},billing_type:'deduct',price:.05};
 assert.equal(receiptCost({items:[row],has_more:false},'job','completed',wan),.05);
 assert.equal(receiptCost({items:[row,row],has_more:false},'job','completed',wan),null);
 assert.equal(receiptCost({items:[row],has_more:false},'job','completed',seed),null);
});
