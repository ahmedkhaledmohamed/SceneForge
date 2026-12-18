import type { HistoryRow } from "../types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, media } from "../api";
import { DEMO_HISTORY } from "../demo";
import { useIsDemo } from "../DemoContext";

export default function HistoryView() {
  const { prof = "", slug = "" } = useParams();
  const isDemo = useIsDemo();
  const [type, setType] = useState("");
  const params = type ? `?type=${type}` : "";
  const { data: rows } = useQuery({
    queryKey: ["history", prof, slug, type],
    queryFn: () => api.history(prof, slug, params),
    enabled: !isDemo,
  });

  const effectiveRows: HistoryRow[] = rows ?? (isDemo ? DEMO_HISTORY : []);
  const filtered = type ? effectiveRows.filter((r) => r.type === type) : effectiveRows;
  const spend = filtered.reduce((sum, r) => sum + (r.cost_usd ?? 0), 0);

  return (
    <>
      <p><Link to={`/${prof}/p/${slug}`}>← board</Link></p>
      <h1>History {isDemo && <span className="pill gold">demo</span>}</h1>
      <div className="row" style={{ margin: "10px 0" }}>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">everything</option>
          <option value="image">images</option>
          <option value="clip">clips</option>
        </select>
        {spend > 0 && <span className="mono muted">tracked GPU spend: ${spend.toFixed(2)}</span>}
      </div>
      <table>
        <thead>
          <tr>
            <th></th><th>Scene</th><th>Model</th><th>Prompt</th><th>Cost</th><th>When</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((row, i) => (
            <tr key={i}>
              <td>
                {row.type === "image" ? (
                  isDemo ? <span className="pill">img</span> :
                  <img src={media(prof, slug, row.file)} alt="" style={{ width: 44, borderRadius: 4 }} loading="lazy" />
                ) : (
                  <span className="pill">{row.kept ? "clip ✓" : "clip"}</span>
                )}
              </td>
              <td className="mono">{row.scene_id}{row.take ? ` t${row.take}` : ""}</td>
              <td className="mono">{row.model}</td>
              <td className="muted" style={{ maxWidth: 420 }}>
                {row.shot_name && <strong>{row.shot_name}<br /></strong>}
                {row.prompt}
                {row.type === "image" && (
                  <details>
                    <summary>
                      {row.reference_changes == null ? "Reference comparison unavailable"
                        : row.reference_changes.length ? `References changed (${row.reference_changes.length})`
                        : row.references?.length ? "References unchanged" : "No reference images"}
                    </summary>
                    {row.reference_changes?.map(({ position, current }) => {
                      const previous = row.references?.[position - 1];
                      return (
                        <p key={position}>
                          #{position} · {previous === current ? `${current} · content changed`
                            : `${previous ?? "Empty"} → ${current ?? "Removed"}`}
                        </p>
                      );
                    })}
                    {row.references?.length ? (
                      <>
                        <strong>Generation order</strong>
                        <ol>{row.references.map((name, index) => <li key={index}>{name}</li>)}</ol>
                      </>
                    ) : <p>No reference filenames recorded.</p>}
                  </details>
                )}
              </td>
              <td className="mono">{row.cost_usd ? `$${row.cost_usd.toFixed(3)}` : "–"}</td>
              <td className="mono muted">{row.created_at.slice(0, 16).replace("T", " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {filtered.length === 0 && <p className="muted">Nothing generated yet.</p>}
    </>
  );
}
