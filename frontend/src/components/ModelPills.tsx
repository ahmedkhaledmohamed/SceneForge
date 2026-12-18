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
              return <option key={key} value={key}>
                {key} · {m.price_unavailable ? "Price unavailable" : `~${usd.format(price)}`}{kind === "video" ? " / " + seconds + "s" : ""}
                {m.max_refs ? " · " + m.max_refs + " refs" : ""}
              </option>;
            })}
          </optgroup>
        ))}
      </select>
      {selected && <small className="muted" style={{ display: "block", marginTop: 4 }}>
        {selected.backend === "openrouter" ? "OpenRouter · " : ""}{selected.notes}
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
