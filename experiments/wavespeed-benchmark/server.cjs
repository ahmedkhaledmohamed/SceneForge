'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const MODEL = 'wavespeed-ai/wan-2.2/i2v-5b-720p';
const API = 'https://api.wavespeed.ai/api/v3/';
const STORE = '6KBhkIi2CPujW4ZI';
const ROOT = 'amesroom-wan-20261230/initial-portrait';
const RESERVATION = ROOT + '/reservation.json';
const RECEIPT = ROOT + '/receipt.json';
const STORAGE_PROBE = ROOT + '/storage-probe.json';
const STORAGE_VERIFIED = ROOT + '/storage-verified.json';
const CAP = .05;
const PROMPT = 'Slow cinematic dolly push-in on the amber bottle, maintaining exact label, cap, bottle shape and lighting, no cuts, no text changes, stable product photography.';
const SAMPLE = 'https://interactive-examples.mdn.mozilla.net/media/cc0-images/painted-hand-298-332.jpg';
function quote(data) {
  if (data.model_id !== MODEL || data.currency !== 'USD' ||
      typeof data.price !== 'number' || typeof data.discounted_price !== 'number' ||
      !Number.isFinite(data.price) || !Number.isFinite(data.discounted_price) ||
      !(data.discounted_price > 0 && data.discounted_price <= data.price && data.price <= CAP) ||
      data.discounted_price !== Math.round(data.discounted_price * 1e6) / 1e6) {
    throw Error('price_not_verified');
  }
  return data.discounted_price;
}
function enabled(env = process.env) {
  return env.VERCEL_ENV === 'preview' && !!env.SCENEFORGE_BETA_WAVESPEED_KEY &&
    typeof env.AMESROOM_WAN_BLOB_READ_WRITE_TOKEN === 'string' &&
    env.AMESROOM_WAN_BLOB_READ_WRITE_TOKEN.startsWith('vercel_blob_rw_' + STORE + '_');
}
function jobId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw Error('invalid_job_id');
  return id;
}
function inputs(image) { return {image,prompt:PROMPT,seed:12345}; }
async function request(route, input) {
  if (!(route === 'model/price' || route === 'balance' || route === 'billings/search' ||
        route === 'media/upload/binary' || route === MODEL ||
        /^predictions\/[A-Za-z0-9_-]{1,128}\/result$/.test(route))) throw Error('route_not_allowed');
  const multipart = input instanceof FormData;
  const response = await fetch(API + route, {
    method: input === undefined ? 'GET' : 'POST',
    headers: {Authorization:'Bearer '+process.env.SCENEFORGE_BETA_WAVESPEED_KEY,
      ...(multipart ? {} : {'Content-Type':'application/json'})},
    body: input === undefined ? undefined : multipart ? input : JSON.stringify(input),
    redirect:'error', signal:AbortSignal.timeout(route === MODEL || multipart ? 45000 : 8000)
  });
  if (!response.ok) throw Error('provider_http_' + response.status);
  const body = await response.json();
  if (body.code !== 200 || !body.data || typeof body.data !== 'object') throw Error('provider_response');
  return body.data;
}
function sameOrigin(req, env = process.env) {
  return env.VERCEL_ENV === 'preview' && typeof env.VERCEL_URL === 'string' &&
    env.VERCEL_URL.endsWith('.vercel.app') && req.headers.origin === 'https://' + env.VERCEL_URL &&
    req.headers['content-type'] === 'application/json';
}
async function storage() {
  if (!enabled()) throw Error('isolated_storage_not_configured');
  const token = process.env.AMESROOM_WAN_BLOB_READ_WRITE_TOKEN;
  const sdk = await import('@vercel/blob');
  return {
    async put(name, value) {
      await sdk.put(name,JSON.stringify(value),{token,access:'private',addRandomSuffix:false,
        allowOverwrite:false,contentType:'application/json'});
    },
    async get(name) {
      const r = await sdk.get(name,{token,access:'private',useCache:false});
      if (r === null) return null;
      if (r.statusCode !== 200) throw Error('storage_read_unverified');
      return new Response(r.stream).json();
    }
  };
}
async function preflight(call = request, env = process.env) {
  const result = {preview:env.VERCEL_ENV === 'preview', keyConfigured:!!env.SCENEFORGE_BETA_WAVESPEED_KEY,
    isolatedStorageConfigured:enabled(env), maximumOneAttemptUsd:CAP};
  if (!result.preview || !result.keyConfigured) return result;
  try { result.quoteUsd = quote(await call('model/price',{model_id:MODEL,input:inputs(SAMPLE)})); }
  catch { result.priceVerified=false; }
  try {
    const bal = (await call('balance')).balance;
    result.sufficientBalance = typeof bal === 'number' && Number.isFinite(bal) && bal >= CAP;
  } catch { result.sufficientBalance=false; }
  try {
    const rows = await call('billings/search',{prediction_uuids:['0'.repeat(32)],page:1,page_size:10});
    result.billingReadable=Array.isArray(rows.items)&&rows.has_more===false;
  } catch { result.billingReadable=false; }
  return result;
}
async function verifyStorage(ledger) {
  const recorded=await ledger.get(STORAGE_VERIFIED);
  if(recorded?.verified===true) return;
  // Concurrent same-path create-only writes must produce exactly one winner;
  // a following overwrite attempt must also fail and the original stay intact.
  const candidates=[{probe:'A'},{probe:'B'}];
  const outcomes=await Promise.allSettled(candidates.map(v=>ledger.put(STORAGE_PROBE,v)));
  const winners=outcomes.map((v,i)=>v.status==='fulfilled'?i:-1).filter(i=>i>=0);
  if(winners.length!==1)throw Error('atomic_probe_failed');
  const winner=candidates[winners[0]].probe;
  if((await ledger.get(STORAGE_PROBE))?.probe!==winner)throw Error('probe_read_mismatch');
  let rejected=false;
  try{await ledger.put(STORAGE_PROBE,{probe:'overwrite'});}catch{rejected=true;}
  if(!rejected||(await ledger.get(STORAGE_PROBE))?.probe!==winner)throw Error('overwrite_probe_failed');
  await ledger.put(STORAGE_VERIFIED,{verified:true,at:new Date().toISOString()});
}
async function run({call, ledger, env=process.env, image}){
  if (!enabled(env)) throw Error('disabled');
  const pre = await preflight(call,env);
  if (!pre.quoteUsd || !pre.sufficientBalance || !pre.billingReadable) throw Error('preflight_failed');
  await verifyStorage(ledger);
  // Atomic create-only durable reservation. Any failed/ambiguous invocation
  // consumes the single slot. No automatic retry or resetting the ledger.
  await ledger.put(RESERVATION,{model:MODEL,maximumUsd:CAP,at:new Date().toISOString()});
  const form = new FormData();
  form.append('file',new Blob([image],{type:'image/jpeg'}),'fictional-portrait-bottle.jpg');
  const upload = await call('media/upload/binary',form);
  if (typeof upload.download_url !== 'string' || !upload.download_url.startsWith('https://')) throw Error('upload_invalid');
  const payload = inputs(upload.download_url);
  const price = quote(await call('model/price',{model_id:MODEL,input:payload}));
  if (price !== pre.quoteUsd) throw Error('price_changed');
  const started = new Date().toISOString();
  // Exactly one paid POST; do not retry even if the result is ambiguous.
  const id = jobId((await call(MODEL,payload)).id);
  await ledger.put(RECEIPT,{id,model:MODEL,quoteUsd:price,started});
  return {id,quoteUsd:price,status:'submitted'};
}
function receiptCost(rows,id,status) {
  if (rows.has_more !== false || !Array.isArray(rows.items)) return null;
  const charges={};
  for (const row of rows.items) {
    const p=row.prediction,kind=row.billing_type,price=row.price;
    if (!p||p.uuid!==id||p.model_uuid!==MODEL||!['deduct','refund'].includes(kind)||
        Object.hasOwn(charges,kind)||typeof price!=='number'||!Number.isFinite(price)||price<0) return null;
    charges[kind]=price;
  }
  if(status==='completed'&&Object.keys(charges).length===1&&charges.deduct>0) return charges.deduct;
  if(status==='failed'&&Object.hasOwn(charges,'refund')&&charges.refund===charges.deduct) return 0;
  return null;
}
async function status({call,ledger}) {
  const reservation=await ledger.get(RESERVATION);
  if (!reservation) return {status:'not_started',maximumUsd:CAP};
  const recorded=await ledger.get(RECEIPT);
  if (!recorded) return {status:'reserved_or_unknown',retryAllowed:false,maximumUsd:CAP};
  if (recorded.model!==MODEL) throw Error('record_mismatch');
  const id=jobId(recorded.id);
  const data=await call('predictions/'+id+'/result');
  if(data.id!==id||data.model!==MODEL) throw Error('wrong_prediction');
  const state=['deleted','timeout','failed'].includes(data.status)?'failed':data.status;
  const result={id,status:state,quoteUsd:recorded.quoteUsd,submittedAt:recorded.started};
  if (['completed','failed'].includes(state)) {
    try {
      result.receiptUsd=receiptCost(await call('billings/search',{prediction_uuids:[id],page:1,page_size:10}),id,state);
      result.overCeiling=result.receiptUsd!==null&&result.receiptUsd>CAP;
    } catch {result.receiptUsd=null;}
    if(state==='completed'&&Array.isArray(data.outputs)) result.outputs=data.outputs.filter(x=>typeof x==='string'&&x.startsWith('https://'));
  }
  return result;
}
const page=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Amesroom • Wan benchmark</title><style>body{font:16px system-ui;max-width:660px;margin:40px auto;padding:0 20px;background:#101516;color:#edf4f0}h1{font-size:27px}button{padding:12px 16px;background:#a5ecd0;border:0;border-radius:8px;color:#13221f;font-weight:600;margin-right:8px}button:disabled{opacity:.45}pre{white-space:pre-wrap;font:14px monospace;line-height:1.55}img{height:235px;border-radius:8px}video{max-width:100%;max-height:420px}</style>
<h1>Wan 2.2 5B · portrait smoke test</h1><p>One synthetic test clip. Maximum authorized quote: $0.05 USD. No retries.</p><img src="/fixture.jpg" alt="Fictional amber bottle input"><p><button id="run" disabled>Generate one clip ($0.05 max)</button><button id="refresh">Refresh status</button></p><pre id="status">Checking…</pre><video id="video" controls hidden></video>
<script>const out=document.getElementById('status'),run=document.getElementById('run'),v=document.getElementById('video');
async function refresh(){try{const p=await(await fetch('/api/preflight')).json(),s=await(await fetch('/api/status')).json();out.textContent=JSON.stringify({preflight:p,prediction:s},null,2);run.disabled=!(p.isolatedStorageConfigured&&p.quoteUsd&&p.billingReadable&&p.sufficientBalance&&s.status==='not_started');if(s.outputs?.[0]){v.src=s.outputs[0];v.hidden=false;}}catch{out.textContent='Could not verify state. Do not retry generation.';run.disabled=true;}}
run.onclick=async()=>{run.disabled=true;out.textContent='Submitting a single reserved request…';try{await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"confirm":"one-clip"}'});}finally{await refresh();}};
document.getElementById('refresh').onclick=refresh;refresh();</script>`;
function send(res,code,body,kind='application/json; charset=utf-8'){
  res.writeHead(code,{'Content-Type':kind,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  res.end(kind.startsWith('application/json')?JSON.stringify(body):body);
}
if(require.main===module){
 const image=fs.readFileSync(path.join(__dirname,'fixture.jpg'));
 http.createServer(async(req,res)=>{
  try{
   if(process.env.VERCEL_ENV!=='preview') return send(res,403,{error:'preview_only'});
   if(req.method==='GET'&&req.url==='/') return send(res,200,page,'text/html; charset=utf-8');
   if(req.method==='GET'&&req.url==='/fixture.jpg') return send(res,200,image,'image/jpeg');
   if(req.method==='GET'&&req.url==='/api/preflight') return send(res,200,await preflight());
   if(req.method==='GET'&&req.url==='/api/status') return send(res,200,await status({call:request,ledger:await storage()}));
   if(req.method==='POST'&&req.url==='/api/run'&&sameOrigin(req)){
    let body=''; for await(const chunk of req){body+=chunk;if(body.length>100)throw Error('body_too_large');}
    if(JSON.parse(body).confirm!=='one-clip')return send(res,400,{error:'confirmation_required'});
    return send(res,200,await run({call:request,ledger:await storage(),image}));
   }
   return send(res,404,{error:'not_found'});
  }catch{return send(res,409,{error:'Unavailable or already reserved. Check status; do not retry.'});}
 }).listen(Number(process.env.PORT||8000),'0.0.0.0');
}
module.exports={quote,enabled,sameOrigin,run,status,receiptCost,verifyStorage,MODEL,RESERVATION,RECEIPT,STORE};
