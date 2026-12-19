import { useRef, useState } from "react";
import type { ModelInfo } from "../types";
import { useModels } from "../hooks";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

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

export function ModelCatalog({ kind, value, duration, remaining, onChange }: {
  kind: MediaKind; value: string; duration?: number; remaining?: number;
  onChange: (id: string, kind: MediaKind) => void;
}) {
  const models = useModels();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, search] = useState("");
  const [filter, setFilter] = useState<MediaKind | "all">("all");
  const [available, onlyAvailable] = useState(false);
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
      "~" + usd.format(cost) + (model.kind === "video" ? " / " + seconds + "s" : "");
    const reason = preview || (cost > 0 && remaining == null ? "Waiting for a verified budget" :
      cost > (remaining ?? Infinity) ? "Exceeds available budget" : "");
    return { key, model, maker, price, preview, name: displayName(key), reason };
  }
  const rows = Object.entries(models.data ?? {})
    .filter(([, m]) => m.kind === "image" || (m.kind === "video" && (m.supports_i2v !== false || m.backend === "fake")))
    .map(row);
  const selected = rows.find(r => r.key === value && r.model.kind === kind);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = rows.filter(r => (filter === "all" || filter === r.model.kind) &&
    (!available || !r.reason) && terms.every(term =>
      [r.maker, r.name, r.key, r.model.backend, r.model.id].join(" ").toLowerCase().includes(term)))
    .sort((a,b) => Number(!!a.preview) - Number(!!b.preview) || a.name.localeCompare(b.name));
  return <>
    <button type="button" className="model-trigger" id="shot-model" aria-haspopup="dialog"
      onClick={() => {
        search(""); setFilter("all"); onlyAvailable(false); dialog.current?.showModal(); input.current?.focus();
      }}>
      <span><small>Browse models</small>{selected?.name ?? (models.isLoading ? "Checking prices…" : "Choose model")}</span>
      <span>{selected?.price} ⌄</span>
    </button>
    <dialog className="model-browser" ref={dialog} aria-label="Model catalog">
      <div className="section-line"><strong>Model catalog</strong>
        <button type="button" aria-label="Close catalog" onClick={() => dialog.current?.close()}>✕</button></div>
      <input ref={input} type="search" aria-label="Search models" placeholder="Search models or providers" value={query}
        onChange={e => search(e.target.value)} />
      <div className="catalog-filters">
        {(["all","image","video"] as const).map(k => <button type="button" key={k} aria-pressed={filter === k}
          onClick={() => setFilter(k)}>{k === "all" ? "All" : k === "image" ? "Images" : "Video"}</button>)}
        <button type="button" aria-pressed={available} onClick={() => onlyAvailable(!available)}>Available only</button>
      </div>
      <div className="catalog-rows" key={query + filter + available}>
        {!results.length && <p>{models.isLoading ? "Loading models…" : models.isError ? "Couldn’t load models." : "No matches. Try another name or filter."}</p>}
        {results.map(({key, name, maker, model, price, preview, reason}) =>
          <button type="button" key={key} aria-pressed={key === value && kind === model.kind}
            onClick={() => { onChange(key, model.kind); dialog.current?.close(); }}>
            <span><strong>{name}</strong><small>{maker} · {model.kind}
              {model.kind === "image" && model.max_refs ? " · " + model.max_refs + " refs" : ""}</small>
              {preview && <small className="reason">Preview only · {preview}</small>}
              {!preview && reason && <small className="reason">{reason}</small>}</span>
            <span>{price}</span>
          </button>)}
      </div>
      <small>USD per take · Choosing a model never starts a generation.</small>
    </dialog>
  </>;
}
