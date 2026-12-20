const usd = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 8,
});

export function formatUsd(amount: number): string {
  return amount > 0 && amount < 1e-8 ? "<$0.00000001" : usd.format(amount);
}

export function resultCost(cost: unknown, reserved?: unknown): string {
  if (typeof reserved === "number") return `Pending · ${formatUsd(reserved)} reserved`;
  if (typeof cost !== "number" || !Number.isFinite(cost)) return "Cost unavailable";
  return cost === 0 ? "Free" : formatUsd(cost);
}

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return `${Math.floor(d / 30)}mo ago`;
}
