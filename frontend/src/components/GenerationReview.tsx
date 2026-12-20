import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, type MediaAction, type ReviewBalances } from "../api";
import type { Project } from "../types";
import { toastError } from "./toast";
import { reviewName } from "./ModelPills";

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
    {quote.profile_remaining != null && <p>Profile remaining ${quote.profile_remaining.toFixed(4)}</p>}
    {paid && credit != null && <p>Shared beta remaining ${credit.toFixed(4)}</p>}
    {blocked && <p role="alert">{shared.isFetching ? "Checking the shared budget…" :
      credit == null ? "Shared credit unavailable. Check the balance before generating." :
      "This request exceeds the remaining shared credit."}</p>}
  </> };
}

export function BetaMediaNotice({ models }: { models: string[] }) {
  const seed = models.includes("seedream-5-flash");
  const grok = models.includes("grok-imagine-1.5-lite");
  return <div className="muted">
    <p>OpenRouter sends your prompt and included files to the model provider. Use only material you have permission to share.
      We request routes that exclude training on media requests. Providers may still retain data.</p>
    <p>Review the applicable terms before generating or sharing results.{" "}
      <a href="https://openrouter.ai/terms" target="_blank" rel="noreferrer">OpenRouter terms</a>
      {" · "}<a href="https://openrouter.ai/privacy" target="_blank" rel="noreferrer">Privacy</a>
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
      <dialog ref={ref} aria-label="Review generation" style={{ overflowWrap: "anywhere" }}
        onCancel={event => { event.preventDefault(); if (!busy) setAction(null); }}>
        <h2>Review generation</h2>
        <p>{quote.models.map(reviewName).join(" → ")}</p>
        {quote.rows.map((row, i) => (
          <details key={i} open={quote.rows.length === 1}>
            <summary>{row.scene} · {row.count} × {row.seconds ? row.seconds + "s video" : "image"}</summary>
            {row.saved_aspect && <p>Saved inputs · {row.saved_aspect}. This creates a new take using the original
              prompt and references. Changes to memory won’t apply.</p>}
            <p style={{ whiteSpace: "pre-wrap" }}>{row.prompt}</p>
            {row.references.length > 0 && <p>Included · {row.references.join(", ")}</p>}
            {row.omitted_references.length > 0 && <p>Skipped · {row.omitted_references.join(", ")}</p>}
          </details>
        ))}
        {quote.text_usd > 0 && <p>Includes ${quote.text_usd.toFixed(6)} for prompt enhancement.</p>}
        <p><strong>{quote.cost_usd ? `Budget reservation $${quote.cost_usd.toFixed(6)}` : "Free"}</strong></p>
        {quote.priced_at && <p className="muted">Price checked {new Date(quote.priced_at * 1000).toLocaleString()}</p>}
        {quote.budget_usd > 0 && <p>Project remaining ${(quote.budget_usd - quote.spent_usd).toFixed(4)}</p>}
        {quote.profile_remaining != null && <p>Profile remaining ${quote.profile_remaining.toFixed(4)}</p>}
        {quote.beta && quote.cost_usd > 0 && <BetaMediaNotice models={quote.models} />}
        {quote.beta && <p>{quote.beta.unavailable ? "Shared credit unavailable" : `Shared beta remaining $${quote.beta.remaining.toFixed(4)}`}</p>}
        <div className="row">
          <button disabled={busy} onClick={() => submit.mutate()}>{busy ? "Submitting…" : "Confirm generation"}</button>
          <button className="ghost" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
        </div>
      </dialog>
    ),
  };
}
