import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { MediaAction } from "../api";
import { toastError } from "./toast";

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
        <p>{quote.models.join(" → ")}</p>
        {quote.rows.map((row, i) => (
          <details key={i} open={quote.rows.length === 1}>
            <summary>{row.scene} · {row.count} × {row.seconds ? row.seconds + "s video" : "image"}</summary>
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
        {quote.beta && <p>{quote.beta.unavailable ? "Shared credit unavailable" : `Shared beta remaining $${quote.beta.remaining.toFixed(4)}`}</p>}
        <div className="row">
          <button disabled={busy} onClick={() => submit.mutate()}>{busy ? "Submitting…" : "Confirm generation"}</button>
          <button className="ghost" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
        </div>
      </dialog>
    ),
  };
}
