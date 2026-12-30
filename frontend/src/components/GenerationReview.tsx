import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, type MediaAction, type ReviewBalances } from "../api";
import type { Project } from "../types";
import { toastError } from "./toast";
import { reviewName } from "./ModelPills";
import { useModels } from "../hooks";
import { formatUsd } from "../util";
import Icon from "./Icon";

export function ReviewCost({ amount, planned, free, reservation = true }: {
  amount?: number; planned?: number | null; free?: boolean; reservation?: boolean;
}) {
  if (amount == null) return null;
  return <div className="review-total">
    {free ? <strong>Free · No budget used</strong> : <>
      <strong>{planned != null ? "Estimate " + formatUsd(planned) :
        (reservation ? "Reserve " : "Estimate ") + formatUsd(amount)}</strong>
      <small>{planned != null && reservation ? "Reserve " + formatUsd(amount) + " · " : ""}USD</small>
    </>}
  </div>;
}

export function ReviewPrompt({ prompt, title, references = [], omitted = [], expand = true }: {
  prompt: string; title: string; references?: string[]; omitted?: string[]; expand?: boolean;
}) {
  return <>
    <details className="review-prompt" open={expand && prompt.length <= 320}>
      <summary>{title}
        {references.length > 0 && ` · ${references.length} ${references.length === 1 ? "reference" : "references"}`}
        <span>{prompt}</span>
      </summary>
      {references.length > 0 && <p>Included · {references.join(", ")}</p>}
      <p>{prompt}</p>
    </details>
    {omitted.length > 0 && <p className="omitted">Skipped · {omitted.join(", ")}</p>}
  </>;
}

export function shotLabel(id: string) {
  return id.replace(/^scene-(\d+)$/, "Shot $1");
}

export function ReviewFrame({ src, label, aspect, filename, original, onStatus }: {
  src: string; label: string; aspect?: string; filename?: string; original?: { width: number; height: number };
  onStatus: (status: "ready" | "error") => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [w, h] = (aspect ?? "").split(":").map(Number);
  const ratio = size && w && h ? (size.width * h) / (size.height * w) : 1;
  // Ignore small differences caused by rounding generated dimensions to whole blocks.
  const crop = ratio > 1.01 ? "the sides" : ratio < 0.99 ? "the top or bottom" : "";
  return <div className="frame-check">
    <button type="button" className="ghost" aria-expanded={expanded} disabled={!size}
      aria-label={(expanded ? "Collapse " : "Inspect ") + label.toLowerCase()} onClick={() => setExpanded(!expanded)}>
      <img src={src} alt={label} onLoad={event => {
        setSize(original ?? { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
        onStatus("ready");
      }} onError={() => { setSize(undefined); onStatus("error"); }} />
      <span><strong>{label}</strong>
        {filename && <small>{filename}</small>}
        {size && <small>{size.width} × {size.height} px</small>}
        <span><Icon name="expand" size={14} />{expanded ? "Collapse" : "Inspect frame"}</span>
      </span>
    </button>
    {crop && <small className="frame-warning">The {aspect} clip may crop {crop}. Check the framing before generating.</small>}
  </div>;
}

export function useBatchBalance(project: Project, quote?: ReviewBalances) {
  const paid = !!project.beta_media && !!quote?.cost_usd;
  const shared = useQuery({
    queryKey: ["beta-budget", project.spent_usd, project.job?.status],
    queryFn: api.betaBudget, enabled: paid, retry: false, refetchInterval: 30000, refetchOnMount: "always",
  });
  const credit = shared.isError || shared.data?.unavailable ? undefined : shared.data?.remaining;
  const blocked = paid && (credit == null || credit < quote.cost_usd);
  return { blocked, details: quote && <>
    {quote.media_priced_at != null && <p>Media prices checked {new Date(quote.media_priced_at * 1000).toLocaleString()}</p>}
    {quote.profile_remaining != null && <p>Profile remaining {formatUsd(quote.profile_remaining)}</p>}
    {paid && credit != null && <p>Shared beta remaining {formatUsd(credit)}</p>}
    {blocked && <p role="alert">{shared.isFetching ? "Checking the shared budget…" :
      credit == null ? "Shared credit unavailable. Check the balance before generating." :
      "This request exceeds the remaining shared credit."}</p>}
  </> };
}

export function BetaMediaNotice({ models }: { models: string[] }) {
  const { data: catalog } = useModels();
  // A review can open before the catalog loads. The private beta routes
  // Seedance Mini and experimental Wan through WaveSpeed; other paid media through OpenRouter.
  const providers = models.filter(key => key !== "fake-image" && key !== "fake-video").map(key =>
    catalog?.[key]?.backend ?? (key === "seedance-mini-480p" || key === "seedance-mini-720p" || key === "wan-2.2-5b-experiment" ? "wavespeed" : "openrouter"));
  const wave = providers.includes("wavespeed");
  const router = providers.includes("openrouter");
  const seed = models.includes("seedream-5-flash");
  const klein = models.includes("flux-3-klein");
  const grok = models.includes("grok-imagine-1.5-lite");
  return <div className="muted sharing-notice">
    {klein && <p className="klein-notice"><strong>FLUX 3 Image Klein</strong>
      Don’t send images, video or personal data about anyone under 18. Check saved references too.
      Get permission from anyone pictured.{" "}
      <a href="https://openrouter.ai/provider/black-forest-labs" target="_blank" rel="noreferrer">OpenRouter</a> lists
      up to 30 days of prompt retention for Black Forest Labs.</p>}
    {wave && <p>WaveSpeed receives your prompt and starting image for its selected video model.</p>}
    {router && <p>OpenRouter sends your prompt and included files to the model provider.
      We request OpenRouter routes that exclude training on media requests. Providers may still retain data.</p>}
    <p>Use only material you have permission to share.</p>
    <p>Review the applicable terms before generating or sharing results.{" "}
      {wave && <><a href="https://wavespeed.ai/static/terms" target="_blank" rel="noreferrer">WaveSpeed terms</a>
        {" · "}<a href="https://wavespeed.ai/static/privacy" target="_blank" rel="noreferrer">WaveSpeed privacy</a></>}
      {wave && router && " · "}
      {router && <><a href="https://openrouter.ai/terms" target="_blank" rel="noreferrer">OpenRouter terms</a>
      {" · "}<a href="https://openrouter.ai/privacy" target="_blank" rel="noreferrer">OpenRouter privacy</a></>}
      {klein && <>{" · "}<a href="https://bfl.ai/legal/developer-terms-of-service" target="_blank" rel="noreferrer">FLUX terms</a>
        {" · "}<a href="https://bfl.ai/legal/flux-api-service-terms" target="_blank" rel="noreferrer">API terms</a>
        {" · "}<a href="https://bfl.ai/legal/usage-policy" target="_blank" rel="noreferrer">Usage policy</a>
        {" · "}<a href="https://bfl.ai/legal/privacy-policy" target="_blank" rel="noreferrer">FLUX privacy</a></>}
      {seed && <>{" · "}<a href="https://docs.byteplus.com/en/docs/legal/docs-terms-of-service" target="_blank" rel="noreferrer">Seed terms</a>
        {" · "}<a href="https://docs.byteplus.com/en/docs/legal/docs-service-specific-terms" target="_blank" rel="noreferrer">ModelArk terms</a></>}
      {grok && <>{" · "}<a href="https://x.ai/legal/terms-of-service-enterprise" target="_blank" rel="noreferrer">Grok API terms</a></>}
    </p>
  </div>;
}

export function useGenerationReview(onStarted: () => void) {
  const [action, setAction] = useState<MediaAction | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const review = useMutation({
    mutationFn: async (prepare: () => Promise<MediaAction> | MediaAction) => {
      const request = await prepare();
      return { request, quote: await request.estimate() };
    },
    retry: false,
    onSuccess: ({ request }) => setAction(request),
    onError: error => toastError(error.message),
  });
  const submit = useMutation({
    mutationFn: () => action!.submit(review.data!.quote.confirmation),
    retry: false,
    onSuccess: () => { setAction(null); onStarted(); },
    onError: error => { setAction(null); toastError(error.message); },
  });
  useEffect(() => {
    if (action) ref.current?.showModal();
  }, [action]);
  const quote = review.data?.quote;
  const busy = submit.isPending;
  return {
    open: review.mutate,
    pending: review.isPending || !!action,
    dialog: action && quote && (
      <dialog className="generation-review" ref={ref} aria-label="Review generation"
        onCancel={event => { event.stopPropagation(); event.preventDefault(); if (!busy) setAction(null); }}>
        <h2>Review generation</h2>
        <div className="review-body">
        <p>{quote.models.map(reviewName).join(" → ")}</p>
        {quote.rows.map((row, i) => (
          <div key={i}>
            {row.saved_aspect && <p>Saved inputs · {row.saved_aspect}. This creates a new take using the prompt below and the saved references. Changes to memory won’t apply.</p>}
            <ReviewPrompt title={shotLabel(row.scene) + " · " + row.count + " × " + (row.seconds ? row.seconds + "s video" : "image")}
              prompt={row.prompt} references={row.references} omitted={row.omitted_references} expand={quote.rows.length === 1} />
          </div>
        ))}
        {quote.text_usd > 0 && <p>Includes {formatUsd(quote.text_usd)} for prompt enhancement.</p>}
        {quote.priced_at && <p className="muted">Price checked {new Date(quote.priced_at * 1000).toLocaleString()}</p>}
        {quote.budget_usd > 0 && <p>Project remaining {formatUsd((quote.budget_usd - quote.spent_usd))}</p>}
        {quote.profile_remaining != null && <p>Profile remaining {formatUsd(quote.profile_remaining)}</p>}
        {quote.beta && quote.cost_usd > 0 && <BetaMediaNotice models={quote.models} />}
        {quote.beta && <p>{quote.beta.unavailable ? "Shared credit unavailable" : `Shared beta remaining ${formatUsd(quote.beta.remaining)}`}</p>}
        </div>
        <div className="review-controls">
          <ReviewCost amount={quote.cost_usd} free={quote.cost_usd === 0} />
          <button disabled={busy} onClick={() => submit.mutate()}>{busy ? "Submitting…" : "Confirm generation"}</button>
          <button className="ghost" autoFocus disabled={busy} onClick={() => setAction(null)}>Cancel</button>
        </div>
      </dialog>
    ),
  };
}
