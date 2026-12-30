'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {quote,enabled,sameOrigin,run,status,receiptCost,MODEL,RESERVATION,RECEIPT,STORE}=require('./server.cjs');
const env={VERCEL_ENV:'preview',VERCEL_URL:'benchmark.vercel.app',SCENEFORGE_BETA_WAVESPEED_KEY:'fake',AMESROOM_WAN_BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_'+STORE+'_fake'};
function fixture({failSubmission=false,exactPrice=.05,wrongPrediction=false}={}){
 const data=new Map(),calls=[];
 const ledger={async put(k,v){if(data.has(k))throw Error('duplicate');data.set(k,v);},async get(k){return data.get(k)||null;}};
 const call=async (route,input)=>{calls.push(route);
  if(route==='model/price')return {model_id:MODEL,currency:'USD',price:input.input.image.includes('example.com/upload')?exactPrice:.05,discounted_price:input.input.image.includes('example.com/upload')?exactPrice:.05};
  if(route==='balance')return {balance:1};
  if(route==='billings/search')return {has_more:false,items:input.prediction_uuids[0]==='job'? [{prediction:{uuid:'job',model_uuid:MODEL},billing_type:'deduct',price:.05}]:[]};
  if(route==='media/upload/binary')return {download_url:'https://example.com/upload.jpg'};
  if(route===MODEL){if(failSubmission)throw Error('timeout');return {id:'job'};}
  if(route==='predictions/job/result')return {id:'job',model:wrongPrediction?'other':MODEL,status:'completed',outputs:['https://example.com/clip.mp4']};
  throw Error('unknown '+route);
 };
 return {data,calls,ledger,call,env,image:Buffer.from('sample')};
}
test('strict quote verifies model, currency, price ceiling',()=>{
 const good={model_id:MODEL,currency:'USD',price:.05,discounted_price:.05};
 assert.equal(quote(good),.05);
 for(const change of [{price:.051},{discounted_price:.06},{currency:'CAD'},{model_id:'wrong'},{discounted_price:NaN},{discounted_price:0}])assert.throws(()=>quote({...good,...change}));
});
test('requires preview, dedicated store and own origin',()=>{
 assert.equal(enabled(env),true);
 assert.equal(enabled({...env,VERCEL_ENV:'production'}),false);
 assert.equal(enabled({...env,AMESROOM_WAN_BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_production_other'}),false);
 assert.equal(sameOrigin({headers:{origin:'https://benchmark.vercel.app','content-type':'application/json'}},env),true);
 assert.equal(sameOrigin({headers:{origin:'https://evil.test','content-type':'application/json'}},env),false);
});
test('one durable reservation despite concurrent requests',async()=>{
 const f=fixture();const results=await Promise.allSettled([run(f),run(f)]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(f.calls.filter(x=>x===MODEL).length,1);assert.ok(f.data.has(RESERVATION));assert.ok(f.data.has(RECEIPT));
 assert.equal((await status(f)).receiptUsd,.05);
});
test('ambiguous paid submission consumes slot without retry',async()=>{
 const f=fixture({failSubmission:true});await assert.rejects(run(f));await assert.rejects(run(f));
 assert.equal(f.calls.filter(x=>x===MODEL).length,1);assert.equal((await status(f)).status,'reserved_or_unknown');
});
test('changed exact quote stops before paid submission',async()=>{
 const f=fixture({exactPrice:.04});await assert.rejects(run(f));assert.equal(f.calls.filter(x=>x===MODEL).length,0);
});
test('missing or different receipt fails closed',()=>{
 const row={prediction:{uuid:'job',model_uuid:MODEL},billing_type:'deduct',price:.05};
 assert.equal(receiptCost({items:[row],has_more:false},'job','completed'),.05);
 assert.equal(receiptCost({items:[row,row],has_more:false},'job','completed'),null);
 assert.equal(receiptCost({items:[row],has_more:true},'job','completed'),null);
 assert.equal(receiptCost({items:[row],has_more:false},'other','completed'),null);
});
test('cross-model prediction is rejected',async()=>{
 const f=fixture({wrongPrediction:true});await run(f);await assert.rejects(status(f));
});
