import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type AssistantReply } from "../api";
import Icon from "./Icon";

const usd = (value: number) => "$" + value.toFixed(6).replace(/0{1,4}$/, "");

export default function CreativeAssistant({ prof, slug, scene, shot, mode, draft, apply, close, plan, models }: {
  models: Record<string, string>;
  plan?: (reply: AssistantReply) => void;
  prof: string; slug: string; scene: string; shot: string | null;
  mode: "image" | "video"; draft: string; apply?: (text: string) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [task, setTask] = useState(plan ? "shots" : "prompt");
  const [model, setModel] = useState(() => Object.keys(models)[0]);
  const [request, instruct] = useState("");
  const [reply, setReply] = useState<AssistantReply>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [original] = useState(draft);
  const changed = draft !== original;
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function reset() { setReply(undefined); setError(""); }
  async function ask() {
    const confirmation = reply?.confirmation;
    setBusy(true);
    reset();
    try {
      setReply(await api.assistant(prof, slug, { scene_id: scene, shot, mode, draft, request, model, task, confirmation }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to reach the assistant.");
    } finally {
      setBusy(false);
      if (confirmation) {
        for (const queryKey of [["project", prof, slug], ["beta-budget"], ["profile", prof]]) {
          void cache.invalidateQueries({ queryKey });
        }
      }
    }
  }
  return <dialog className="creative-assistant" aria-label="Creative assistant" ref={dialog}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div className="section-line"><strong>Creative assistant</strong>
      <button disabled={busy} aria-label="Close assistant" onClick={close}><Icon name="close" /></button>
    </div>
    {plan ? <p>Plan three shots from this scene and the project brief. Review the prompts before adding them.</p> : <>
    <p>Get text suggestions for this {mode === "video" ? "motion" : "image"} prompt. You decide what to keep.</p>
    <div className="catalog-filters">
      {Object.entries({prompt:"Refine prompt", ideas:"Explore ideas", shots:"Plan shots"}).map(([key, label]) =>
        <button key={key} disabled={busy} aria-pressed={task === key}
          onClick={() => {reset(); setTask(key);}}>{label}</button>)}
    </div>
    </>}
    <label>Instructions
      <textarea disabled={busy} maxLength={1000} value={request}
        placeholder="What should change? What should stay consistent?"
        onChange={e => {reset(); instruct(e.target.value);}} />
    </label>
    <label>Text model
      <select disabled={busy} value={model} onChange={e => {reset(); setModel(e.target.value);}}>
        {Object.entries(models).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    {error && <p role="alert">{error}</p>}
    {changed && <p role="alert">The prompt changed. Reopen the assistant to use the latest version.</p>}
    {!models[model] && <p role="alert">This model is no longer available. Choose another text model.</p>}
    {models[model] && reply?.confirmation && <>
      <details><summary>Review text sent through OpenRouter</summary>
        <pre>{reply.context}</pre></details>
      <p>Reserve <b>{usd(reply.reservation)}</b> for one text request. The final cost depends on usage.
        Reference labels are included. Images and videos stay in Studio.</p>
      {reply.priced_at != null && <small>Price checked {new Date(reply.priced_at * 1000).toLocaleString()}</small>}
      <div>{[
        ["Project", reply.project_remaining], ["Profile", reply.profile_remaining], ["Shared beta", reply.beta_remaining],
      ].map(([label, value]) => typeof value === "number" && <div key={label}>{label} remaining {usd(value)}</div>)}</div>
    </>}
    {reply?.suggestions && <>
      <small>{reply.cost == null ? usd(reply.reservation) + " held pending verification" : usd(reply.cost) + " charged"}</small>
      {reply.suggestions.map((line,i) => <div key={i} className="suggestion">
        <p>{line}</p>
        {apply && <button disabled={changed || line.length > 4000} onClick={() => apply(line)}>Use as draft</button>}
      </div>)}
      {plan && <button disabled={changed} onClick={() => plan(reply)}>Edit storyboard</button>}
    </>}
    <button className="action" disabled={busy || changed || !models[model]} onClick={ask}>
      {busy ? "Working…" : reply?.confirmation ? "Confirm text request · " + usd(reply.reservation) : "Review cost"}
    </button>
    <small>Suggestions never start image or video generation.</small>
  </dialog>;
}
