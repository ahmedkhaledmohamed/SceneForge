import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 8 });

export default function CostHistory({ prof, slug }: { prof: string; slug?: string }) {
  const [open, setOpen] = useState(false);
  const history = useQuery({
    queryKey: ["cost-history", prof, slug],
    queryFn: () => api.costHistory(prof, slug),
    enabled: open, staleTime: 0, gcTime: 0, retry: false,
  });
  const data = history.data;
  function download() {
    const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = slug ? "project-costs.json" : "profile-costs.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <details style={{ marginBlock: 12, overflowWrap: "anywhere" }} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary style={{ cursor: "pointer" }}>{slug ? "Project" : "Profile"} cost history</summary>
      {open && (history.isFetching ? <p role="status">Checking costs…</p> : history.isError ?
        <p role="alert">Could not load costs. <button type="button" onClick={() => history.refetch()}>Retry</button></p> :
        data && <>
          <p><strong>{usd.format(data.total_usd)} used or reserved</strong> · All time</p>
          <p>{usd.format(data.totals.confirmed)} confirmed · {usd.format(data.totals.estimated)} estimated · {usd.format(data.totals.reserved)} reserved</p>
          {data.deleted_usd > 0 && <p>Includes {usd.format(data.deleted_usd)} from deleted projects. Only the total remains.</p>}
          <div style={{ maxHeight: "24vh", overflowY: "auto" }}>
            {data.rows.map((row, index) => (
              <div key={index} style={{ paddingBlock: 8, borderTop: "1px solid var(--line)" }}>
                <strong>{usd.format(row.usd)} {row.status}</strong> · {row.model}
                <div className="muted">{!slug && row.project + " · "}{new Date(row.date).toLocaleString()}</div>
                {!!row.adjustment_usd && row.original_usd != null &&
                  <div>Originally reserved {usd.format(row.original_usd)} · Adjustment {usd.format(row.adjustment_usd)}</div>}
              </div>
            ))}
          </div>
          <p className="muted">The private download includes project names, models and amounts. Prompts and media are excluded.</p>
          <button type="button" className="ghost" onClick={download}>Download costs (JSON)</button>
        </>)}
    </details>
  );
}
