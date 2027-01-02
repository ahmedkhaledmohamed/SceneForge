import { useEffect, useState } from "react";
import { api, type OperatorAccounts, type OperatorAccount } from "../api";
import { useAuth } from "../AuthProvider";

const usd = (value:number) => "$" + value.toFixed(2);

export default function Operator() {
  const {user} = useAuth();
  return <Console key={user?.id ?? "signed-out"} />;
}

function Console() {
  const [status,setStatus] = useState<{user_id:string;allowed:boolean}>();
  const [data,setData] = useState<OperatorAccounts>();
  const [email,setEmail] = useState("");
  const [link,setLink] = useState<{email:string;invite_url:string}>();
  const [caps,setCaps] = useState<Record<string,string>>({});
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [failure,setFailure] = useState("");
  async function refresh() {
    const s = await api.operatorStatus();
    setStatus(s);
    if (s.allowed) setData(await api.operatorAccounts());
    else {setData(undefined);setLink(undefined);}
  }
  useEffect(() => {
    let active = true;
    api.operatorStatus().then(async s => {
      if (!active) return;
      setStatus(s);
      if (s.allowed) {
        const result = await api.operatorAccounts();
        if (active) setData(result);
      }
    }).catch(e => {if(active) setFailure(String(e));});
    return () => {active=false;};
  },[]);
  async function run(action:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);setFailure("");setMessage("");
    try {await action();} catch(e){setFailure(String(e));} finally {setBusy(false);}
  }
  function invite(address:string, replace=false) {
    if (replace && !window.confirm("Reissue for "+address+"? The old link stops working.")) return;
    void run(async()=>{setLink(undefined);setLink(await api.operatorInvite(address,replace));setEmail("");await refresh();});
  }
  function revoke(a:OperatorAccount) {
    if (!window.confirm("Revoke access for "+a.email+"? Work is retained; sessions are withdrawn.")) return;
    void run(async()=>{await api.operatorRevoke(a.email);if(link?.email===a.email)setLink(undefined);setMessage("Access revoked.");await refresh();});
  }
  function save(a:OperatorAccount) {
    const id=a.user_id;if(!id)return;
    const raw=caps[id]??String((a.wan?.cap_cents??0)/100);
    const cents=Math.round(Number(raw)*100);
    if (!/^\d+(\.\d{1,2})?$/.test(raw)||!Number.isSafeInteger(cents)||cents<0) {
      setFailure("Enter a nonnegative USD amount with at most two decimals.");return;
    }
    if(!window.confirm("Set "+a.email+"'s Wan allowance to "+usd(cents/100)+"?"))return;
    void run(async()=>{await api.operatorWan(id,cents);setCaps(old=>{const next={...old};delete next[id];return next;});setMessage("Allowance updated.");await refresh();});
  }
  return <main style={{maxWidth:960,margin:"24px auto",padding:"0 16px"}}>
    <div className="row" style={{justifyContent:"space-between"}}><h1>Beta administration</h1>
      <button className="ghost" disabled={busy} onClick={()=>void run(refresh)}>Refresh</button></div>
    {failure&&<p role="alert">{failure}</p>}{message&&<p role="status">{message}</p>}
    {!status&&!failure&&<p>Checking access…</p>}
    {status&&!status.allowed&&<div className="card"><h2>Operator access disabled</h2>
      <p>Only the deployment owner can enable operator access for this authenticated account.</p>
      <label>Your account ID<input readOnly value={status.user_id}/></label></div>}
    {status?.allowed&&data&&<>
      <div className="card"><h2>Invite a tester</h2>
        <form className="row" style={{flexWrap:"wrap"}} onSubmit={e=>{e.preventDefault();invite(email);}}>
          <label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <button disabled={busy||!email.trim()}>Create invitation</button></form>
        {link&&<div><p>Copy this single-use, 48-hour link privately for {link.email}. It is not recoverable here.</p>
          <label>Invitation link<input readOnly value={link.invite_url} onFocus={e=>e.target.select()}/></label>
          <button onClick={()=>navigator.clipboard.writeText(link.invite_url).then(()=>setMessage("Copied")).catch(()=>setFailure("Select and copy the link manually."))}>Copy link</button>
          <button className="ghost" onClick={()=>setLink(undefined)}>Hide link</button></div>}</div>
      <div className="card" style={{marginTop:16}}><h2>Spending controls</h2>
        {data.shared_budget&&!data.shared_budget.unavailable?<p>Shared {data.shared_budget.monthly?"monthly":"lifetime"} limit: {usd(data.shared_budget.limit)} · {usd(data.shared_budget.remaining)} remaining · {usd(data.shared_budget.pending??0)} reserved</p>:<p>Shared budget unavailable.</p>}
        <p>Wan: {data.wan_route_enabled?"enabled for eligible accounts":"disabled globally"}. {data.managed_wan?"Managed allowances apply to Wan only.":"Account grants are deployment-controlled."}</p>
        <p className="muted">Other models retain existing project, profile and shared limits. Earlier charges are not retrospectively attributed.</p></div>
      <h2>Accounts ({data.accounts.length})</h2>
      {data.accounts.map(a=><div className="card" key={a.email} style={{marginTop:12}}>
        <div className="row" style={{justifyContent:"space-between",flexWrap:"wrap"}}><b>{a.email}</b><span>{a.status}{a.operator&&" · operator"}</span></div>
        {a.user_id&&<label>Account ID<input readOnly value={a.user_id}/></label>}
        {(a.status==="pending"||a.status==="expired")&&<button className="ghost" disabled={busy} onClick={()=>invite(a.email,true)}>Reissue invitation</button>}
        {a.status==="active"&&<><p>Economy Wan: {a.wan_enabled?"available":"not enabled"}</p>
          {data.managed_wan&&a.wan&&a.user_id&&<><p>{usd(a.wan.confirmed_usd)} confirmed · {usd(a.wan.reserved_usd)} reserved</p>
          <div className="row" style={{flexWrap:"wrap"}}><label>Wan allowance (USD; 0 disables)<input type="number" min="0" step="0.01" value={caps[a.user_id]??String(a.wan.cap_cents/100)} onChange={e=>setCaps({...caps,[a.user_id!]:e.target.value})}/></label>
          <button disabled={busy} onClick={()=>save(a)}>Save allowance</button></div></>}</>}
        {!a.operator&&a.status!=="revoked"&&<button className="ghost" disabled={busy} onClick={()=>revoke(a)}>Revoke access</button>}</div>)}
    </>}
  </main>;
}
