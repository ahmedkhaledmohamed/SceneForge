import { useState } from "react";
import { available, creditCost, exposure, globalCap, initial, quotes, restriction, settle, spent, submit, tiers, type Outcome } from "./creditSimulation";
import "./CreditLab.css";

const dollars = (micros: number) => "$" + (micros / 1_000_000).toFixed(3);
const outcomes: { value: Outcome; label: string }[] = [
  { value: "success", label: "Successful generation" },
  { value: "failed", label: "Charged provider failure" },
  { value: "timeout", label: "Unresolved receipt" },
  { value: "overage", label: "Provider overcharge" },
];

export default function CreditLab() {
  const [state, setState] = useState(() => initial());
  const [model, setModel] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>("success");
  const tier = tiers[state.tier], quote = quotes[model], cost = creditCost(quote.micros);
  const balance = available(state), blocked = restriction(state, model);
  return <main className="credit-lab">
    <header className="cl-header"><span className="cl-brand">amesroom</span><span className="cl-preview">Simulation · No real spend</span></header>
    <div className="cl-intro"><h1>Credit lab</h1><p>Explore how a subscription would pay for creative work. All balances, prices, and receipts are hypothetical. No media is generated.</p></div>
    <section aria-label="Subscription scenario" className="cl-tiers">
      {tiers.map((t, i) => <button key={t.name} type="button" aria-pressed={i===state.tier} onClick={() => setState(initial(i))}>
        <span>{t.name}</span><strong>{t.egp.toLocaleString("en-US")} EGP<small>/mo</small></strong><span>{t.credits} credits</span>
      </button>)}
    </section>
    <p className="cl-note">Selecting a tier resets the synthetic scenario. These are research hypotheses, not purchasable plans.</p>
    <div className="cl-layout">
      <section className="cl-panel cl-composer">
        <h2>Simulate generation</h2>
        <label htmlFor="cl-model">Model price scenario</label>
        <select id="cl-model" value={model} onChange={e=>setModel(Number(e.target.value))}>{quotes.map((q,i)=><option key={q.name} value={i}>{q.name} · {creditCost(q.micros)} credits</option>)}</select>
        <label htmlFor="cl-outcome">Mock provider outcome</label>
        <select id="cl-outcome" value={outcome} onChange={e=>setOutcome(e.target.value as Outcome)}>{outcomes.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>
        <div className="cl-quote"><div><span>Quoted generation cost</span><strong>{cost} credits</strong></div><div><span>Balance after reservation</span><strong>{blocked ? "—" : balance-cost}</strong></div></div>
        <button className="cl-primary" disabled={!!blocked} onClick={()=>setState(s=>submit(s,model,outcome))}>Simulate generation</button>
        {blocked && <p className="cl-alert" role="alert">{blocked}</p>}
        <p role="status" className="cl-status">{state.notice}</p>
      </section>
      <section className="cl-panel cl-wallet">
        <h2>{tier.name} balance</h2><div className="cl-balance">{balance}<small> / {tier.credits} credits</small></div>
        <progress value={balance} max={tier.credits} aria-label="Remaining simulated credits"/>
        <dl><div><dt>Economy attempts remaining</dt><dd>{Math.floor(balance/5)}</dd></div><div><dt>Historical premium attempts remaining</dt><dd>{Math.floor(balance/39)}</dd></div></dl>
        <h3>Operator view · simulated USD</h3>
        <dl><div><dt>Settled provider cost</dt><dd>{dollars(spent(state))}</dd></div><div><dt>Pending provider holds</dt><dd>{dollars(exposure(state)-spent(state))}</dd></div><div><dt>Exposure / global cap</dt><dd>{dollars(exposure(state))} / {dollars(globalCap)}</dd></div></dl>
        {state.quarantined.length>0 && <p className="cl-alert">Paused simulated provider: {state.quarantined.join(", ")}</p>}
        <button className="cl-secondary" onClick={()=>setState(initial(state.tier))}>Reset scenario</button>
      </section>
    </div>
    <section className="cl-panel cl-history"><h2>Simulated activity</h2>
      {state.jobs.length===0 ? <p>No simulated generations yet.</p> : <div className="cl-scroll"><table><thead><tr><th>Attempt</th><th>Model</th><th>Credits</th><th>Status</th><th>Simulated provider cost</th><th>Reconcile</th></tr></thead><tbody>
        {[...state.jobs].reverse().map(j=><tr key={j.id}><td>#{j.id}</td><td>{j.model}</td><td>{j.status==="failed"?"0 · refunded":j.credits}</td><td>{j.status==="pending"?"Pending receipt":j.status==="failed"?"Failed":"Success"}</td><td>{j.actual===null?dollars(j.quote)+" held":dollars(j.actual)}</td><td>{j.status==="pending"?<div className="cl-actions"><button onClick={()=>setState(s=>settle(s,j.id,"success"))}>Confirm success</button><button onClick={()=>setState(s=>settle(s,j.id,"failed"))}>Confirm failure</button></div>:"—"}</td></tr>)}
      </tbody></table></div>}
    </section>
    <footer>Historical model prices are illustrative, not live quotes. The sandbox resets on reload. No account, payment, provider API or production ledger is connected.</footer>
  </main>;
}
