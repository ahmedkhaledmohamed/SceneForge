import { useRef, useState } from "react";
import { media } from "../api";
import type { ModelInfo, Project } from "../types";
import { useModels } from "../hooks";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6 });

export function ModelPills({ kind, value, onChange, duration }: {
  duration?: number;
  kind: "image" | "video" | "inpaint";
  value: string;
  onChange: (v: string) => void;
}) {
  const { data: models } = useModels();
  const entries = Object.entries(models ?? {}).filter(([, m]) => m.kind === kind);

  const selected = entries.find(([key]) => key === value)?.[1];
  const providers = [...new Set(entries.map(([, m]) => m.backend ?? "Demo"))];
  return (
    <div style={{ minWidth: 0, maxWidth: "100%" }}>
      <select aria-label={kind + " model"} value={value} disabled={!entries.length}
        style={{ width: "100%", maxWidth: "100%" }} onChange={e => onChange(e.target.value)}>
        {!selected && <option disabled value={value}>{models ? (kind === "video" && value === "auto" ? "Automatic selection" : value + " unavailable · choose a model") : "Loading models…"}</option>}
        {providers.map(provider => (
          <optgroup key={provider} label={provider === "openrouter" ? "OpenRouter" : provider === "local" ? "On this server" : provider}>
            {entries.filter(([, m]) => (m.backend ?? "Demo") === provider).map(([key, m]) => {
              const seconds = duration && m.estimates?.[duration] !== undefined
                ? duration : m.default_seconds ?? 5;
              const price = m.estimates?.[seconds] ?? m.price;
              return <option key={key} value={key} disabled={!!m.preview_reason}>
                {key}{m.preview_reason && " · Preview only"} · {m.price_unavailable ? "Price unavailable" : `~${usd.format(price)}`}{kind === "video" ? " / " + seconds + "s" : ""}
                {m.max_refs ? " · " + m.max_refs + " refs" : ""}
              </option>;
            })}
          </optgroup>
        ))}
      </select>
      {selected && <small className="muted" style={{ display: "block", marginTop: 4 }}>
        {selected.preview_reason ?? selected.notes}
        {selected.price_unavailable ? " · Pricing unavailable. Paid generation is blocked." :
          selected.priced_at ? ` · ${selected.backend === "runpod" ? "Operator allowance reviewed" : "Rates checked"} ${new Date(selected.priced_at * 1000).toLocaleString()}` : ""}
        {selected.variable && " · Token use can change the total."}
      </small>}
    </div>
  );
}

export function CostBadge({ model, count = 1 }: { model: string; count?: number }) {
  const { data: models } = useModels();
  const entry = models?.[model];
  const price = entry?.estimates?.[entry.default_seconds ?? 5] ?? entry?.price ?? 0;
  const total = price * count;
  if (entry?.price_unavailable) return <span>Price unavailable</span>;
  if (total === 0) return null;
  return (
    <span className="mono" style={{ fontSize: "0.72rem", color: "var(--gold)" }}>
      ~{usd.format(total)}
    </span>
  );
}

type MediaKind = "image" | "video";
const makers: Record<string, string> = {
  google: "Google", openai: "OpenAI", bytedance: "ByteDance", "bytedance-seed": "ByteDance",
  "black-forest-labs": "Black Forest Labs", "x-ai": "xAI", minimax: "MiniMax",
};
function displayName(key: string) {
  return key.replace(/-or$/, "").replace(/^fake-/, "demo-").replace(/-/g, " ")
    .replace(/\b\w/g, c => c.toUpperCase()).replace("Gpt ", "GPT ").replace("Nano Banana", "Gemini Nano Banana");
}

export function plannedPrice(model: ModelInfo, seconds: number, refs: number) {
  if (model.planned_price != null && model.reference_prices?.length) {
    return model.reference_prices[Math.min(refs, model.reference_prices.length - 1)];
  }
  return model.planned_per_s != null ? model.planned_per_s * seconds + (model.input_fee ?? 0) :
    model.planned_price ?? model.estimates[seconds];
}

export function ModelCatalog({ kind, value, duration, remaining, onChange, project, refs }: {
  project: Project; refs: number;
  kind: MediaKind; value: string; duration?: number; remaining?: number;
  onChange: (id: string, kind: MediaKind) => void;
}) {
  const models = useModels();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, search] = useState("");
  const [filter, setFilter] = useState<MediaKind | "all">("all");
  const [compatible, setCompatible] = useState(false);
  const [available, onlyAvailable] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [opened, setOpened] = useState(false);
  const [sort, setSort] = useState("fit");
  const examples = opened ? [
    ...project.scenes.flatMap(scene => [...scene.images, ...scene.clips.filter(c => c.status === "completed")]),
    ...project.clips.filter(c => c.status === "completed"),
  ].sort((a,b) => b.created_at.localeCompare(a.created_at)) : [];
  function row([key, model]: [string, ModelInfo]) {
    const vendor = model.id?.split("/")[0] ?? "";
    const maker = model.backend === "fake" ? "Demo" : model.backend === "runpod" ? "RunPod" :
      makers[vendor] ?? vendor.replace(/^./, c => c.toUpperCase());
    const seconds = model.kind === "video" && duration && model.estimates[duration] != null
      ? duration : model.default_seconds ?? 5;
    const cost = model.estimates[seconds];
    const preview = model.preview_reason || (model.price_unavailable || cost == null ? "No current price" : "");
    const price = model.backend === "fake" ? "Free" : cost == null || model.price_unavailable ||
      (model.backend === "openrouter" && !model.priced_at) ? "No price" :
      "~" + usd.format(plannedPrice(model, seconds, refs)) + (model.kind === "video" ? " / " + seconds + "s" : "");
    const reason = preview || (cost > 0 && remaining == null ? "Waiting for a verified budget" :
      cost > (remaining ?? Infinity) ? "Exceeds available budget" : "");
    const sample = examples.find(t => t.model === key && t.file);
    const time = sample?.meta.elapsed_seconds;
    const resolution = model.kind === "video" ? model.resolutions?.[0] : model.image_options?.resolution;
    const capacity = model.kind === "image" ? model.max_refs ?? 0 : 0;
    const fits = model.kind === "image" ? capacity >= refs : !duration || model.estimates[duration] != null;
    const detail = model.kind === "image" ? (fits ? capacity + " refs" : "Only " + capacity + " of " + refs + " refs")
      : (fits ? "Start frame" : "Changes duration to " + seconds + "s");
    const specs = [maker, model.kind, resolution, model.image_options?.quality, detail].filter(Boolean).join(" · ");
    return { key, model, maker, price, preview, name: displayName(key), reason, fits, cost, specs,
      estimate: plannedPrice(model, seconds, refs), seconds,
      time: typeof time === "number" ? time : undefined,
      src: sample ? media(project.profile, project.slug, sample.file) : undefined };
  }
  const rows = Object.entries(models.data ?? {})
    .filter(([, m]) => m.kind === "image" || (m.kind === "video" && (m.supports_i2v !== false || m.backend === "fake")))
    .map(row);
  const selected = rows.find(r => r.key === value && r.model.kind === kind);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = rows.filter(r => (filter === "all" || filter === r.model.kind) &&
    (!compatible || (r.model.kind === "image" && r.fits)) &&
    (!available || !r.reason) && terms.every(term =>
      [r.maker, r.name, r.key, r.model.backend, r.model.id].join(" ").toLowerCase().includes(term)))
    .sort((a,b) => Number(!!a.reason) - Number(!!b.reason) ||
      (sort === "cost" ? a.estimate - b.estimate :
       sort === "speed" ? (a.time ?? Infinity) - (b.time ?? Infinity) :
       Number(b.model.kind === kind) - Number(a.model.kind === kind) || Number(b.fits) - Number(a.fits) ||
       Number(!!b.src) - Number(!!a.src)) || a.name.localeCompare(b.name));
  const bestValue = rows.filter(r => r.fits && !r.reason && r.cost > 0 && r.model.kind === kind)
    .sort((a,b) => a.estimate - b.estimate)[0];
  const pair = rows.filter(r => compare.includes(r.key));
  function choose(r: typeof rows[number]) {
    onChange(r.key, r.model.kind);
    dialog.current?.close();
  }
  function example(r: typeof rows[number], full = false) {
    if (!opened || !r.src) return <span className="sample-placeholder">{full ? "No project take yet" : r.maker.slice(0,2).toUpperCase()}</span>;
    return r.model.kind === "image" ? <img loading="lazy" alt={r.name + " project example"} src={r.src} /> :
      <video muted playsInline controls={full} preload="metadata" src={r.src} />;
  }
  return <>
    <button type="button" className="model-trigger" id="shot-model" aria-haspopup="dialog"
      onClick={() => {
        setOpened(true); setCompare([]); search(""); setFilter("all"); onlyAvailable(false); setCompatible(false); dialog.current?.showModal(); input.current?.focus();
      }}>
      <span><small>Browse models</small>{selected?.name ?? (models.isLoading ? "Checking prices…" : "Choose model")}</span>
      <span>{selected?.price} ⌄</span>
    </button>
    <dialog className="model-browser" ref={dialog} onClose={() => setOpened(false)} aria-label="Model catalog">
      <div className="section-line"><strong>Model catalog</strong>
        <button type="button" aria-label="Close catalog" onClick={() => dialog.current?.close()}>✕</button></div>
      <input ref={input} type="search" aria-label="Search models" placeholder="Search models or providers" value={query}
        onChange={e => { if (pair.length === 2) setCompare([]); search(e.target.value); }} />
      <div className="catalog-filters">
        {(["all","image","video"] as const).map(k => <button type="button" key={k} aria-pressed={filter === k}
          onClick={() => { if (pair.length === 2) setCompare([]); setFilter(k); if (k === "video") setCompatible(false); }}>{k === "all" ? "All" : k === "image" ? "Images" : "Video"}</button>)}
        <button type="button" aria-pressed={available} onClick={() => { if (pair.length === 2) setCompare([]); onlyAvailable(!available); }}>Available only</button>
        {refs > 0 && <button type="button" aria-pressed={compatible} onClick={() => {
          setCompare([]); setFilter("image"); setCompatible(!compatible);
        }}>Fits all {refs} refs</button>}
      </div>
      <div className="catalog-order">
        <select aria-label="Model order" value={sort} onChange={e => { if (pair.length === 2) setCompare([]); setSort(e.target.value); }}>
          <option value="fit">Fit for this shot</option>
          <option value="cost">Lowest estimate</option>
          <option value="speed">Fastest last take</option>
        </select>
        <small>{pair.length === 2 ? "Comparison" : pair.length ? "Pick another" : "Compare two"}</small>
        {!!pair.length && <button onClick={() => setCompare([])}>Clear</button>}
      </div>
      {pair.length === 2 ? <div className="compare-models">
        {pair.map(r => <article key={r.key}>
          <div className="model-sample">{example(r,true)}</div>
          <strong>{r.name}</strong><small>{r.specs}</small>
          <b>{r.price}</b>
          {r.model.planned_price != null && <small>{usd.format(r.cost)} reserved · token billing</small>}
          <small>{r.time == null ? "No timing yet" : r.time + "s for last take"}</small>
          {r.reason && <small className="reason">{r.reason}</small>}
          <button className="action" onClick={() => choose(r)}>Use model</button>
        </article>)}
      </div> : <div className="catalog-rows" key={query + filter + available + sort}>
        {!results.length && <p>{models.isLoading ? "Loading models…" : models.isError ? "Couldn’t load models." : "No matches. Try another name or filter."}</p>}
        {results.map(r => <div key={r.key} className="catalog-entry">
          <button type="button" aria-pressed={r.key === value && kind === r.model.kind} onClick={() => choose(r)}>
            <span className="model-sample">{example(r)}</span>
            <span><strong>{r.name}</strong><small>{r.specs}</small>
              {r === bestValue && <small className="model-fit">Lowest estimate for this {kind === "video" ? "duration" : "reference count"}</small>}
              {r.reason && <small className="reason">{r.preview && "Preview only · "}{r.reason}</small>}
              {r.time != null && <small>Last take · {r.time}s</small>}</span>
            <span>{r.price}{r.model.planned_price != null && <small>Hold {usd.format(r.cost)}</small>}</span>
          </button>
          <input type="checkbox" aria-label={"Compare " + r.name} checked={compare.includes(r.key)}
            onChange={e => setCompare(e.target.checked ? [...compare,r.key] : compare.filter(k => k !== r.key))} />
        </div>)}
      </div>}
      <small>USD per take · Examples and timings come from this project.</small>
    </dialog>
  </>;
}
