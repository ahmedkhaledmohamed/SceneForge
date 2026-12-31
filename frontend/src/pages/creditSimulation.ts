export const tiers = [
  { name: "Entry", egp: 149, credits: 60 },
  { name: "Creator", egp: 299, credits: 188 },
  { name: "Pro", egp: 499, credits: 326 },
  { name: "Agency", egp: 1699, credits: 1200 },
] as const;
export const quotes = [
  { name: "Economy", micros: 50_000, provider: "economy" },
  { name: "Premium", micros: 384_000, provider: "premium" },
  { name: "Premium · stress rate", micros: 480_000, provider: "premium" },
] as const;
export type Provider = typeof quotes[number]["provider"];
export type Outcome = "success" | "failed" | "timeout" | "overage";
export type Job = {
  id: number; model: string; provider: Provider; quote: number; credits: number;
  status: "pending" | "success" | "failed"; actual: number | null;
};
export type State = { tier: number; jobs: Job[]; quarantined: Provider[]; notice: string };
const caps = { economy: 15_000_000, premium: 15_000_000 };
export const globalCap = 20_000_000;
export const creditCost = (micros: number) => Math.ceil(micros / 10_000);
export const initial = (tier = 1): State => ({ tier, jobs: [], quarantined: [], notice: "Ready for a simulated generation." });
export const available = (s: State) => tiers[s.tier].credits - s.jobs.reduce((sum, j) => sum + (j.status === "failed" ? 0 : j.credits), 0);
export const exposure = (s: State, provider?: Provider) => s.jobs.reduce((sum, j) =>
  sum + (provider && provider !== j.provider ? 0 : j.actual ?? j.quote), 0);
export const spent = (s: State) => s.jobs.reduce((sum, j) => sum + (j.actual ?? 0), 0);
export function restriction(s: State, model: number) {
  const q = quotes[model];
  if (s.quarantined.includes(q.provider)) return "Provider paused after a simulated overcharge.";
  if (available(s) < creditCost(q.micros)) return "Not enough simulated credits.";
  if (exposure(s, q.provider) + q.micros > caps[q.provider]) return "Simulated provider cap reached.";
  if (exposure(s) + q.micros > globalCap) return "Simulated global cap reached.";
  return "";
}
export function settle(s: State, id: number, outcome: Exclude<Outcome, "timeout">): State {
  const j = s.jobs.find(job => job.id === id);
  if (!j || j.status !== "pending") return s;
  const actual = outcome === "failed" ? Math.floor(j.quote * 0.8) : outcome === "overage" ? j.quote + 10_000 : j.quote;
  const status = outcome === "failed" ? "failed" : "success";
  return { ...s, jobs: s.jobs.map(job => job.id === id ? { ...job, status, actual } : job),
    quarantined: actual > j.quote ? [...new Set([...s.quarantined, j.provider])] : s.quarantined,
    notice: outcome === "failed" ? "Confirmed failure: credits returned; simulated provider charge retained." :
      outcome === "overage" ? "Overcharge recorded in full. Provider paused; no extra customer credits deducted." :
      "Simulated generation succeeded. Quoted credits consumed." };
}
export function submit(s: State, model: number, outcome: Outcome): State {
  const blocked = restriction(s, model);
  if (blocked) return { ...s, notice: blocked };
  const q = quotes[model], id = (s.jobs.at(-1)?.id ?? 0) + 1;
  const held: State = { ...s, jobs: [...s.jobs, { id, model: q.name, provider: q.provider, quote: q.micros,
    credits: creditCost(q.micros), status: "pending", actual: null }],
    notice: "Receipt unresolved: both the credit and provider cost holds remain." };
  return outcome === "timeout" ? held : settle(held, id, outcome);
}
