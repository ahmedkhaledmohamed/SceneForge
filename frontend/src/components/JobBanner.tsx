import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { api } from "../api";
import type { Job } from "../types";

const outcomes = {
  pending: "Still processing. Wait before generating again.",
  completed: "Completed at the provider. Check for a saved result before regenerating.",
  failed: "The provider reported failure or cancellation. Check billing before retrying.",
  unknown: "Status unavailable. Check the provider before retrying.",
};

function CheckSubmission({ jobId, index, restorable }: {
  jobId: string; index: number; restorable?: boolean;
}) {
  const client = useQueryClient();
  const { prof = "", slug = "_quick" } = useParams();
  const check = useMutation({
    mutationFn: () => api.submissionStatus(prof, slug, jobId, index),
    retry: false,
  });

  const download = useMutation({
    mutationFn: () => api.downloadSubmission(prof, slug, jobId, index),
    retry: false,
  });

  const restore = useMutation({
    mutationFn: () => api.restoreSubmission(prof, slug, jobId, index),
    retry: false,
    onSuccess: () => client.invalidateQueries({
      queryKey: slug === "_quick" ? ["quick-results", prof] : ["project", prof, slug],
    }),
  });
  const busy = check.isPending || download.isPending || restore.isPending;

  return (
    <div className="row">
      <button className="ghost" disabled={busy}
        onClick={() => { restore.reset(); download.reset(); check.mutate(); }}>
        {check.isPending ? "Checking…" : "Check provider status"}
      </button>
      {check.data?.status === "completed" && (
        <button disabled={busy} onClick={() => download.mutate()}>
          {download.isPending ? "Retrieving…" : "Download result"}
        </button>
      )}
      {check.data?.status === "completed" && restorable && !restore.isSuccess && (
        <button disabled={busy} onClick={() => restore.mutate()}>
          {restore.isPending ? "Restoring…" : "Restore original clip"}
        </button>
      )}
      <span aria-live="polite">
        {restore.isSuccess ? "Restored " + restore.data.clip_id + " without regenerating."
          : restore.error?.message ?? download.error?.message ?? check.error?.message
            ?? (check.data && outcomes[check.data.status])}
      </span>
    </div>
  );
}

export default function JobBanner({ job }: { job: Job | null }) {
  if (!job || job.status === "idle") return null;
  if (job.status === "done") return null;
  const receipts = job.submissions?.map(({ provider, job_id, step, clip_id, shot_name, restorable }, index) => (
    <div key={[job.id, index, provider, job_id].join("/")}>
      {[shot_name, clip_id || step, provider].filter(Boolean).join(" · ")} · <code>{job_id}</code>
      {job.id && <CheckSubmission jobId={job.id} index={index} restorable={restorable} />}
    </div>
  ));
  if (job.status === "interrupted") {
    return (
      <div className="job-banner failed" role="alert">
        <strong>Interrupted · {job.name}</strong>
        {job.current && <div>Last step · {job.current}</div>}
        {!!job.results?.length && <div>{job.results.length} results recorded</div>}
        {receipts}
        <p>SceneForge stopped before confirming the outcome. Check saved assets and provider
          activity before generating again. The provider may have accepted the request.</p>
      </div>
    );
  }
  const failed = job.status === "failed";
  const pct = job.total > 0 ? Math.round((job.completed / job.total) * 100) : 0;

  return (
    <div className={`job-banner${failed ? " failed" : ""}`} role="status">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span>
          {failed ? "Failed" : "Running"}: {job.name}
          {job.total > 0 && !failed && (
            <span className="muted"> — {job.completed}/{job.total}{job.current ? ` (${job.current})` : ""}</span>
          )}
        </span>
      </div>
      {job.total > 0 && !failed && (
        <div style={{
          marginTop: 6, height: 4, borderRadius: 2,
          background: "var(--line)", overflow: "hidden",
        }}>
          <div style={{
            width: `${pct}%`, height: "100%",
            background: "var(--gold)", borderRadius: 2,
            transition: "width 0.3s ease",
          }} />
        </div>
      )}
      {failed && receipts}
      {job.log.length > 0 && <pre>{job.log.slice(-4).join("\n")}</pre>}
    </div>
  );
}
