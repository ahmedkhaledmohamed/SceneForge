import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { api } from "../api";
import type { Job } from "../types";

const outcomes = {
  pending: "Still processing. Wait before generating again.",
  completed: "Completed at the provider. Check for a saved result before regenerating.",
  failed: "The provider reported that the job failed, expired or was cancelled. Check billing before retrying.",
  unknown: "Status unavailable. Check the provider before retrying.",
};

function CheckSubmission({ jobId, index, receipt }: {
  jobId: string; index: number; receipt: NonNullable<Job["submissions"]>[number];
}) {
  const client = useQueryClient();
  const { prof = "", slug = "_quick" } = useParams();
  const { restorable, kind, recorded_usd, confirmed } = receipt;
  const [charge, setCharge] = useState("");
  const check = useQuery({
    queryKey: ["submission-status", prof, slug, jobId, index],
    queryFn: () => api.submissionStatus(prof, slug, jobId, index),
    enabled: !!receipt.job_id && (!!restorable || !!receipt.shared_hold) && ["OpenRouter", "WaveSpeed"].includes(receipt.provider),
    refetchInterval: query => query.state.data?.status === "pending" && !query.state.error ? 30000 : false,
    refetchOnWindowFocus: false, staleTime: 15000, retry: false,
  });

  const download = useMutation({
    mutationFn: () => api.downloadSubmission(prof, slug, jobId, index),
    retry: false,
  });

  const refresh = () => Promise.all([
    client.invalidateQueries({
      queryKey: slug === "_quick" ? ["quick-results", prof] : ["project", prof, slug],
    }),
    client.invalidateQueries({ queryKey: ["job-history", prof, slug] }),
    client.invalidateQueries({ queryKey: ["beta-budget"] }),
  ]);
  useEffect(() => {
    if (check.data?.status === "failed" || check.data?.status === "completed") void refresh();
  }, [check.dataUpdatedAt]);
  const restore = useMutation({
    mutationFn: () => api.restoreSubmission(prof, slug, jobId, index),
    retry: false,
    onSuccess: refresh,
  });
  const record = useMutation({
    mutationFn: () => api.confirmCharge(prof, slug, jobId, index, Number(charge)),
    retry: false,
    onSuccess: refresh,
  });
  const busy = check.isFetching || download.isPending || restore.isPending || record.isPending;

  return (
    <div className="row">
      {receipt.job_id === null ? (
        <span>No provider job ID was recorded. Check your provider’s billing before retrying.</span>
      ) : <button className="ghost" disabled={busy}
        onClick={() => { restore.reset(); download.reset(); check.refetch(); }}>
        {check.isFetching ? "Checking…" : "Check provider status"}
      </button>}
      {check.data?.status === "completed" && (
        <button disabled={busy} onClick={() => download.mutate()}>
          {download.isPending ? "Retrieving…" : "Download result"}
        </button>
      )}
      {check.data?.status === "completed" && restorable && !restore.isSuccess && (
        <button disabled={busy} onClick={() => restore.mutate()}>
          {restore.isPending ? "Restoring…" : kind === "take" ? "Restore take" : kind === "image" ? "Restore image option" : "Restore original clip"}
        </button>
      )}
      {receipt.shared_hold && !confirmed && recorded_usd != null &&
        <span>${recorded_usd.toFixed(4)} reserved until {receipt.job_id
          ? "the provider reports the charge. Check status again later."
          : "the beta operator verifies the charge."}</span>}
      {recorded_usd != null && !restore.isSuccess && (!receipt.shared_hold || confirmed) && (
        confirmed || record.isSuccess
          ? <span>Recorded ${(record.data?.recorded_usd ?? recorded_usd).toFixed(4)}</span>
          : <details>
              <summary style={{ cursor: "pointer" }}>${recorded_usd.toFixed(4)} estimated · Record provider charge</summary>
              <p>Check your provider bill first. This replaces the estimate once, even if you restore the result later.</p>
              <form className="row" onSubmit={event => {
                event.preventDefault();
                if (!busy && charge.trim()) record.mutate();
              }}>
                <label>Charge in USD <input required type="number" min="0" step="0.00000001"
                  placeholder="0 if free" value={charge} onChange={event => setCharge(event.target.value)} /></label>
                <button disabled={busy || !charge.trim()}>Save charge</button>
              </form>
              {record.error && <span role="alert">{record.error.message}</span>}
            </details>
      )}
      <span aria-live="polite">
        {restore.isSuccess ? ("take" in restore.data
          ? `Restored take ${restore.data.take} to ${restore.data.scene_id}.`
          : "image_index" in restore.data
          ? `Added image ${restore.data.image_index + 1} to ${restore.data.scene_id} without changing the selection.`
          : "Restored " + restore.data.clip_id + " without regenerating.")
          : restore.error?.message ?? download.error?.message ?? check.error?.message
            ?? (check.data && outcomes[check.data.status])}
      </span>
    </div>
  );
}

function Receipts({ job }: { job: Job }) {
  return job.submissions?.map((receipt, index) => {
    const { provider, job_id, step, clip_id, scene_id, take, shot_name } = receipt;
    if (receipt.restored && !receipt.shared_hold) {
      return <div key={index}>
        {job.submissions?.length !== 1 && "Restored · "}{clip_id || scene_id || step} · {provider}
      </div>;
    }
    if (job.status === "done" && receipt.recorded_usd == null) return null;
    if (job_id === null && receipt.recorded_usd == null) return null;
    return (
      <div key={[job.id, index, provider, job_id].join("/")}>
        {[scene_id, shot_name, take && `Take ${take}`, clip_id || (!scene_id && step), provider].filter(Boolean).join(" · ")}{job_id && <> · <code style={{ overflowWrap: "anywhere" }}>{job_id}</code></>}
        {job.id && <CheckSubmission jobId={job.id} index={index} receipt={receipt} />}
      </div>
    );
  }) ?? null;
}

function recoveryLabel(job: Job) {
  if (job.status !== "failed" && job.status !== "interrupted") return;
  const receipts = job.submissions ?? [];
  if (receipts.some(item => item.shared_hold && !item.job_id)) return "Submission uncertain · Charge pending";
  if (receipts.some(item => item.restorable)) return "Check provider status before retrying";
  const count = receipts.filter(item => item.restored).length;
  if (!count) return;
  const label = count === 1 ? "Result restored" : count + " results restored";
  return hasPendingCharge(job) ? label + " · Charge pending" : label;
}

function RecoveryHistory() {
  const { prof = "", slug = "_quick" } = useParams();
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const history = useQuery({
    queryKey: ["job-history", prof, slug, offset],
    queryFn: () => api.jobHistory(prof, slug, offset),
    enabled: open,
    staleTime: 0,
  });
  return (
    <details className="job-banner" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary style={{ cursor: "pointer" }}>Earlier jobs and provider charges</summary>
      {open && (
        <>
          {history.isLoading && <p>Loading earlier jobs…</p>}
          {history.error && <p role="alert">{history.error.message}</p>}
          {history.data?.items.map(job => (
            <section key={job.id} style={{ marginTop: 12 }}>
              <strong>{job.name}</strong> · {recoveryLabel(job) ?? job.status}
              <div className="muted">Archived {new Date(job.archived_at * 1000).toLocaleString()}</div>
              <Receipts job={job} />
            </section>
          ))}
          <div className="row">
            {offset > 0 && <button onClick={() => setOffset(offset - 10)}>Newer jobs</button>}
            {history.data?.more && <button onClick={() => setOffset(offset + 10)}>Older jobs</button>}
          </div>
        </>
      )}
    </details>
  );
}

export default function JobBanner({ job }: { job: Job | null }) {
  return (
    <>
      <CurrentJob job={job} />
      {job?.has_history && job.status !== "running" && <RecoveryHistory key={job.id} />}
    </>
  );
}

function StopGeneration({ id, requested }: { id: string; requested?: boolean }) {
  const client = useQueryClient();
  const { prof = "", slug = "" } = useParams();
  const stop = useMutation({
    mutationFn: () => api.stopJob(prof, slug, id),
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: ["project", prof, slug] }),
  });
  return (
    <div>
      {requested || stop.isSuccess ? (
        <span>Stopping after the current request…</span>
      ) : (
        <button type="button" disabled={stop.isPending} onClick={() => stop.mutate()}>
          Stop remaining requests
        </button>
      )}
      <div className="muted">For paid jobs, the provider may still charge for requests already sent.</div>
      {stop.error && !requested && <div role="alert">{stop.error.message}</div>}
    </div>
  );
}

export function hasPendingCharge(job: Job) {
  return job.submissions?.some(item => item.shared_hold && !item.confirmed);
}

function CurrentJob({ job }: { job: Job | null }) {
  if (!job || job.status === "idle") return null;
  const receipts = <Receipts job={job} />;
  if (job.status === "done") {
    if (!hasPendingCharge(job)) return null;
    return <div className="job-banner" role="status">
      <strong>Result saved · Charge pending</strong>
      {receipts}
    </div>;
  }
  if (job.status === "stopped") {
    return (
      <div className="job-banner" role="status">
        <strong>Stopped · {job.name}</strong>
        <div>Completed results were kept. For paid jobs, the provider may still charge for requests already sent.</div>
        {receipts}
      </div>
    );
  }
  const recovery = recoveryLabel(job);
  if (recovery) {
    return <div className="job-banner" role="status">
      <strong>{recovery}</strong>
      {receipts}
      <details>
        <summary>Original job · {job.status}</summary>
        <div>{job.name}</div>
        {job.current && <div>Last step · {job.current}</div>}
        {job.log.length > 0 && <pre>{job.log.slice(-4).join("\n")}</pre>}
      </details>
    </div>;
  }
  if (job.status === "interrupted") {
    return (
      <div className="job-banner failed" role="alert">
        <strong>Interrupted · {job.name}</strong>
        {job.current && <div>Last step · {job.current}</div>}
        {!!job.results?.length && <div>{job.results.length} results recorded</div>}
        {receipts}
        {!job.submissions?.length && <p>Check saved results and provider activity before generating again.</p>}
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
      {job.status === "running" && job.stoppable && job.id && (
        <StopGeneration key={job.id} id={job.id} requested={job.stop_requested} />
      )}
      {failed && receipts}
      {job.log.length > 0 && <pre>{job.log.slice(-4).join("\n")}</pre>}
    </div>
  );
}
