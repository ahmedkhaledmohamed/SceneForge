import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, media } from "../api";
import { formatUsd, resultCost } from "../util";

export default function HistoryView() {
  const { prof = "", slug = "" } = useParams();
  const [type, setType] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const { data: rows = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["history", prof, slug],
    queryFn: () => api.history(prof, slug, ""),
    gcTime: 0,
  });

  const filtered = isError ? [] : rows.filter(row => (!type || row.type === type)
    && (!changedOnly || row.reference_changes?.length));
  const spend = filtered.reduce((sum, r) => sum + (r.cost_usd ?? 0), 0);
  const reserved = filtered.reduce((sum, r) => sum + (r.reserved_usd ?? 0), 0);

  return (
    <main className="history-page">
      <p><Link to={`/${prof}/p/${slug}`}>← board</Link></p>
      <h1>Generation history</h1>
      <p className="muted">Compare the references used for each image with those in the project today. Clips show changes to their source image’s references.</p>
      <div className="row" style={{ margin: "10px 0" }}>
        <select aria-label="Media type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All media</option>
          <option value="image">Images</option>
          <option value="clip">Clips</option>
        </select>
        <label className="row">
          <input type="checkbox" checked={changedOnly} onChange={e => setChangedOnly(e.target.checked)} />
          Changed references only
        </label>
        <button className="ghost" disabled={isFetching} onClick={() => refetch()}>Refresh</button>
        {spend > 0 && <span className="mono muted">Estimated cost of priced items {formatUsd(spend)}</span>}
        {reserved > 0 && <span className="mono muted">{formatUsd(reserved)} reserved</span>}
      </div>
      {isLoading && <p>Loading history…</p>}
      {isError && <p role="alert">Couldn’t refresh the history. Try again.</p>}
      <table className="generation-history">
        <thead>
          <tr>
            <th>Media</th><th>Source</th><th>Model</th><th>Prompt</th><th>Cost</th><th>When</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(row => (
            <tr key={JSON.stringify([row.type, row.scene_id, row.file, row.clip_id, row.take, row.created_at])}>
              <td>
                {row.type === "image" ? (
                  <img src={media(prof, slug, row.file)} alt="" style={{ width: 44, borderRadius: 4 }} loading="lazy" />
                ) : (
                  <span className="pill">{row.status === "completed" ? (row.kept ? "Kept clip" : "Clip") : row.status}</span>
                )}
              </td>
              <td className="mono">
                {row.scene_id ?? "Project"}
                {row.take != null && <div>Take {row.take}</div>}
                {row.clip_id && <div>{row.clip_id}</div>}
                {row.source_image && <a href={media(prof, slug, row.source_image)} target="_blank" rel="noreferrer">Source image</a>}
              </td>
              <td className="mono">{row.model}</td>
              <td className="muted" style={{ maxWidth: 420 }}>
                {row.shot_name && <strong>{row.shot_name}<br /></strong>}
                {row.prompt}
                {(row.type === "image" || row.source_image) && (
                  <details>
                    <summary className={row.reference_changes?.length ? "changed" : undefined}>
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
              <td className="mono">{resultCost(row.cost_usd, row.reserved_usd)}</td>
              <td className="mono muted">{row.created_at.slice(0, 16).replace("T", " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!isLoading && !isError && !filtered.length && (
        <p className="muted">{rows.length ? "No items match these filters." : "Nothing generated yet."}</p>
      )}
    </main>
  );
}
