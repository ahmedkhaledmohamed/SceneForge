'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const WAN = 'wavespeed-ai/wan-2.2/i2v-5b-720p';
const SEEDANCE = 'bytedance/seedance-2.0-mini/image-to-video';
const PROMPTS = [
  'A clearly visible smooth cinema dolly push-in from the starting frame, enlarging the jar by about 15% over the shot. The stone and background exhibit natural parallax. Preserve the exact NILA lettering, lid, jar shape, color and composition. Keep jar upright and centered. One continuous shot, natural light, no morphing, no new objects or text.',
  'A slow but clearly visible 12-degree camera orbit to the right around the upright product, with realistic parallax between jar, stone plinth, background and olive branch. Preserve exact NILA lettering, lid, jar shape and color. Keep product centered and sharp, continuous shot, no morphing, no new objects or text.'
];
const SLOTS = Object.freeze([
  {id:'dolly-wan',label:'Dolly · Wan',model:WAN,cap:.05,prompt:PROMPTS[0],pair:1},
  {id:'dolly-seedance',label:'Dolly · Seedance',model:SEEDANCE,cap:.48,prompt:PROMPTS[0],pair:1},
  {id:'orbit-wan',label:'Orbit · Wan',model:WAN,cap:.05,prompt:PROMPTS[1],pair:2},
  {id:'orbit-seedance',label:'Orbit · Seedance',model:SEEDANCE,cap:.48,prompt:PROMPTS[1],pair:2}
].map(Object.freeze));
const CAP = SLOTS.reduce((n,s)=>n+Math.round(s.cap*100),0)/100;
function slotById(id){const slot=SLOTS.find(s=>s.id===id);if(!slot)throw Error('unknown_slot');return slot;}
function reservationPath(slot){return ROOT+'/'+slot.id+'/reservation.json';}
function receiptPath(slot){return ROOT+'/'+slot.id+'/receipt.json';}
const API = 'https://api.wavespeed.ai/api/v3/';
const STORE = '6KBhkIi2CPujW4ZI';
const ROOT = 'amesroom-wan-20261230/matched-v1';
const STORAGE_PROBE = ROOT + '/storage-probe.json';
const STORAGE_VERIFIED = ROOT + '/storage-verified.json';
const SAMPLE = 'https://interactive-examples.mdn.mozilla.net/media/cc0-images/painted-hand-298-332.jpg';
function quote(data,slot) {
  if (data.model_id !== slot.model || data.currency !== 'USD' ||
      typeof data.price !== 'number' || typeof data.discounted_price !== 'number' ||
      !Number.isFinite(data.price) || !Number.isFinite(data.discounted_price) ||
      !(data.discounted_price > 0 && data.discounted_price <= data.price && data.price <= slot.cap) ||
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
function inputs(image,slot) { const common={image,prompt:slot.prompt}; return slot.model===WAN?{...common,seed:12345}:{...common,aspect_ratio:'9:16',resolution:'720p',duration:4,generate_audio:false}; }
async function request(route, input) {
  if (!(route === 'model/price' || route === 'balance' || route === 'billings/search' ||
        route === 'media/upload/binary' || (route === WAN || route === SEEDANCE) ||
        /^predictions\/[A-Za-z0-9_-]{1,128}\/result$/.test(route))) throw Error('route_not_allowed');
  const multipart = input instanceof FormData;
  const response = await fetch(API + route, {
    method: input === undefined ? 'GET' : 'POST',
    headers: {Authorization:'Bearer '+process.env.SCENEFORGE_BETA_WAVESPEED_KEY,
      ...(multipart ? {} : {'Content-Type':'application/json'})},
    body: input === undefined ? undefined : multipart ? input : JSON.stringify(input),
    redirect:'error', signal:AbortSignal.timeout((route === WAN || route === SEEDANCE) || multipart ? 45000 : 8000)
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
  const result={preview:env.VERCEL_ENV==='preview',keyConfigured:!!env.SCENEFORGE_BETA_WAVESPEED_KEY,
    isolatedStorageConfigured:enabled(env),maximumBatchUsd:CAP,quotes:{}};
  if(!result.preview||!result.keyConfigured)return result;
  await Promise.all(SLOTS.map(async slot=>{
    try{result.quotes[slot.id]=quote(await call('model/price',{model_id:slot.model,input:inputs(SAMPLE,slot)}),slot);}
    catch{result.quotes[slot.id]=null;}
  }));
  try{const bal=(await call('balance')).balance;result.sufficientBalance=typeof bal==='number'&&Number.isFinite(bal)&&bal>=CAP;}catch{result.sufficientBalance=false;}
  try{const rows=await call('billings/search',{prediction_uuids:['0'.repeat(32)],page:1,page_size:10});result.billingReadable=Array.isArray(rows.items)&&rows.has_more===false;}catch{result.billingReadable=false;}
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
async function run({call, ledger, env=process.env, image, id}){
  const slot=slotById(id);
  if(!enabled(env))throw Error('disabled');
  // Second pair requires both first-pair provider receipts, with exact charges.
  // Operator reviews first-pair visual quality before choosing the second pair.
  if(slot.pair===2){
    const earlier=await Promise.all(SLOTS.filter(s=>s.pair===1).map(s=>status({call,ledger,slot:s})));
    if(!earlier.every(r=>r.status==='completed'&&r.receiptUsd===r.quoteUsd&&!r.overCeiling&&r.outputs?.length))throw Error('first_pair_unverified');
  }
  const pre=await preflight(call,env);
  if(!pre.quotes[id]||!pre.sufficientBalance||!pre.billingReadable)throw Error('preflight_failed');
  await verifyStorage(ledger);
  await ledger.put(reservationPath(slot),{model:slot.model,maximumUsd:slot.cap,at:new Date().toISOString()});
  const form=new FormData();form.append('file',new Blob([image],{type:'image/jpeg'}),'nila-portrait.jpg');
  const upload=await call('media/upload/binary',form);
  if(typeof upload.download_url!=='string'||!upload.download_url.startsWith('https://'))throw Error('upload_invalid');
  const payload=inputs(upload.download_url,slot);
  const price=quote(await call('model/price',{model_id:slot.model,input:payload}),slot);
  if(price!==pre.quotes[id])throw Error('price_changed');
  const started=new Date().toISOString();
  const job=jobId((await call(slot.model,payload)).id);
  await ledger.put(receiptPath(slot),{id:job,slot:id,model:slot.model,quoteUsd:price,started});
  return {id:job,quoteUsd:price,status:'submitted'};
}
function receiptCost(rows,id,status,slot) {
  if (rows.has_more !== false || !Array.isArray(rows.items)) return null;
  const charges={};
  for (const row of rows.items) {
    const p=row.prediction,kind=row.billing_type,price=row.price;
    if (!p||p.uuid!==id||p.model_uuid!==slot.model||!['deduct','refund'].includes(kind)||
        Object.hasOwn(charges,kind)||typeof price!=='number'||!Number.isFinite(price)||price<0) return null;
    charges[kind]=price;
  }
  if(status==='completed'&&Object.keys(charges).length===1&&charges.deduct>0) return charges.deduct;
  if(status==='failed'&&Object.hasOwn(charges,'refund')&&charges.refund===charges.deduct) return 0;
  return null;
}
async function status({call,ledger,slot}) {
  const reservation=await ledger.get(reservationPath(slot));
  if (!reservation) return {status:'not_started',maximumUsd:slot.cap};
  const recorded=await ledger.get(receiptPath(slot));
  if (!recorded) return {status:'reserved_or_unknown',retryAllowed:false,maximumUsd:slot.cap};
  if (recorded.model!==slot.model||recorded.slot!==slot.id) throw Error('record_mismatch');
  const id=jobId(recorded.id);
  const data=await call('predictions/'+id+'/result');
  if(data.id!==id||data.model!==slot.model) throw Error('wrong_prediction');
  const state=['deleted','timeout','failed'].includes(data.status)?'failed':data.status;
  const result={id,status:state,quoteUsd:recorded.quoteUsd,submittedAt:recorded.started};
  if (['completed','failed'].includes(state)) {
    try {
      result.receiptUsd=receiptCost(await call('billings/search',{prediction_uuids:[id],page:1,page_size:10}),id,state,slot);
      result.overCeiling=result.receiptUsd!==null&&result.receiptUsd>slot.cap;
    } catch {result.receiptUsd=null;}
    if(state==='completed'&&Array.isArray(data.outputs)) result.outputs=data.outputs.filter(x=>typeof x==='string'&&x.startsWith('https://'));
  }
  return result;
}
const page=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Amesroom • Matched model benchmark</title><style>body{font:16px system-ui;max-width:900px;margin:32px auto;padding:0 20px;background:#101516;color:#edf4f0}h1{font-size:27px}button{padding:10px 14px;background:#a5ecd0;border:0;border-radius:8px;color:#13221f;font-weight:600}button:disabled{opacity:.45}pre{white-space:pre-wrap;font:13px monospace;line-height:1.5}img{height:230px;border-radius:8px}video{max-width:100%;max-height:360px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}article{border:1px solid #42534e;padding:14px;border-radius:12px}article h2{font-size:18px}</style>
<h1>Wan vs Seedance · matched portrait test</h1><p>Same fictional product, exact paired prompts, native output. Four fixed slots, $1.06 maximum quoted total; no retries.</p><img src="/fixture.jpg" alt="Fictional NILA skincare product photograph"><p><button id="refresh">Refresh status</button></p><pre id="pre">Checking…</pre><section id="slots"></section>
<script>const slots=${JSON.stringify(SLOTS.map(({id,label,cap,pair})=>({id,label,cap,pair})))},wrap=document.getElementById('slots'),pre=document.getElementById('pre');let busy=false;
for(const s of slots){let a=document.createElement('article');a.innerHTML='<h2>'+s.label+'</h2><button disabled>Generate '+s.label+' ($'+s.cap.toFixed(2)+' max)</button><pre>Checking…</pre><video controls muted hidden></video>';a.id=s.id;wrap.append(a);a.querySelector('button').onclick=async()=>{busy=true;for(const b of wrap.querySelectorAll('button'))b.disabled=true;a.querySelector('pre').textContent='Submitting one reserved request…';try{await fetch('/api/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:s.id,confirm:'one-clip'})});}finally{busy=false;await refresh();}};}
async function refresh(){try{const p=await(await fetch('/api/preflight')).json(),all=await(await fetch('/api/status')).json();pre.textContent=JSON.stringify(p,null,2);const first=slots.filter(s=>s.pair===1).every(s=>all[s.id]?.status==='completed'&&all[s.id]?.receiptUsd===all[s.id]?.quoteUsd&&!all[s.id]?.overCeiling);for(const s of slots){const a=document.getElementById(s.id),r=all[s.id]||{status:'unavailable'};a.querySelector('pre').textContent=JSON.stringify(r,null,2);a.querySelector('button').disabled=busy||!(p.isolatedStorageConfigured&&p.quotes?.[s.id]&&p.billingReadable&&p.sufficientBalance&&r.status==='not_started'&&(s.pair===1||first));const v=a.querySelector('video');if(r.outputs?.[0]&&v.src!==r.outputs[0]){v.src=r.outputs[0];v.hidden=false;}}}catch{pre.textContent='Could not verify state. Do not retry generation.';for(const b of wrap.querySelectorAll('button'))b.disabled=true;}}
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
   if(req.method==='GET'&&req.url==='/api/status') {const ledger=await storage();const entries=await Promise.all(SLOTS.map(async slot=>[slot.id,await status({call:request,ledger,slot})]));return send(res,200,Object.fromEntries(entries));}
   if(req.method==='POST'&&req.url==='/api/run'&&sameOrigin(req)){
    let body=''; for await(const chunk of req){body+=chunk;if(body.length>100)throw Error('body_too_large');}
    const parsed=JSON.parse(body);if(parsed.confirm!=='one-clip')return send(res,400,{error:'confirmation_required'});
    return send(res,200,await run({call:request,ledger:await storage(),image,id:parsed.id}));
   }
   return send(res,404,{error:'not_found'});
  }catch{return send(res,409,{error:'Unavailable or already reserved. Check status; do not retry.'});}
 }).listen(Number(process.env.PORT||8000),'0.0.0.0');
}
module.exports={quote,enabled,sameOrigin,run,status,receiptCost,verifyStorage,inputs,slotById,SLOTS,CAP,WAN,SEEDANCE,STORE,reservationPath,receiptPath};
