import { ClipModes, MotionCues } from "../components/MotionTools";
import { BetaMediaNotice, ReviewCost, ReviewFrame, ReviewPrompt, useGenerationReview } from "../components/GenerationReview";
import GenerationLibrary from "../components/GenerationLibrary";
import JobBanner from "../components/JobBanner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, media } from "../api";
import { formatUsd, resultCost } from "../util";
import { ModelCatalog, plannedPrice, reviewName, SingleImage } from "../components/ModelPills";
import { toastError, toastOk } from "../components/toast";
import SaveResult from "../components/SaveResult";
import { Picker } from "../components/Controls";
import Icon from "../components/Icon";
import { useModels } from "../hooks";
import type { QuickImage } from "../types";

type Draft = { prompt: string; aspect?: string; source?: File | QuickImage };

export default function QuickGenerate() {
  const { prof = "" } = useParams();
  return <QuickComposer key={prof} prof={prof} />;
}

function QuickComposer({ prof }: { prof: string }) {
  const [mode, setMode] = useState<"image" | "video">("image");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<"image" | "video", Draft>>({ image: { prompt: "" }, video: { prompt: "" } });
  const { prompt, aspect, source } = drafts[mode];
  const file = source instanceof File ? source : undefined;
  const result = source instanceof File ? undefined : source;
  const promptInput = useRef<HTMLTextAreaElement>(null);
  function edit(change: Partial<Draft>) {
    setDrafts(current => ({ ...current, [mode]: { ...current[mode], ...change } }));
  }
  const [options, setOptions] = useState(1);
  const [duration, setDuration] = useState<number>();
  const [useCharacter, setCharacter] = useState(true);
  const [useStyle, setStyle] = useState(true);
  const [useDirection, setDirection] = useState(true);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [library, setLibrary] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const [review, setReview] = useState<{
    profile: string; form: FormData; estimate: Awaited<ReturnType<typeof api.quickEstimate>>; frame?: string;
  } | null>(null);
  const quote = review?.estimate;
  const row = quote?.rows[0];
  const [frameStatus, setFrameStatus] = useState<"ready" | "error">();
  const waitingForFrame = !!review?.frame && frameStatus !== "ready";
  useEffect(() => {
    const frame = review?.frame;
    return () => { if (frame?.startsWith("blob:")) URL.revokeObjectURL(frame); };
  }, [review?.frame]);
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: models, isError: modelsFailed } = useModels();
  const [thumbnail, setThumbnail] = useState("");
  useEffect(() => {
    if (!file) { setThumbnail(""); return; }
    const url = URL.createObjectURL(file);
    setThumbnail(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const sourceName = result ? reviewName(result.model) + " · Image " + (result.index + 1) : file?.name;
  const sourcePreview = result ? media(prof, "_quick", result.file) : file && thumbnail;

  const { data: profile } = useQuery({ queryKey: ["profile", prof], queryFn: () => api.profile(prof) });
  const model = choices[mode] ?? (mode === "image" ? profile?.defaults.image_model : profile?.defaults.video_model) ?? "";
  const character = profile?.characters.find(c => c.main) ?? profile?.characters[0];
  const format = aspect || profile?.defaults.aspect || "9:16";
  const count = mode === "image" ? options : 1;
  const entry = models?.[model];
  const refs = Number(!!source) + (mode === "image" && useCharacter ? character?.reference_images.length ?? 0 : 0);
  const chosenDuration = mode === "video" && duration && entry?.estimates[duration] != null ? duration : undefined;
  const seconds = chosenDuration ?? entry?.default_seconds ?? 5;
  const estimated = entry && plannedPrice(entry, seconds, Math.min(refs, entry.max_refs ?? 0));
  const stale = entry?.expires_at != null && entry.expires_at * 1000 <= Date.now();
  const total = estimated != null && Number.isFinite(estimated) && !entry?.price_unavailable && !stale &&
    !(entry?.backend === "openrouter" && (modelsFailed || !entry.priced_at)) ? estimated * count : undefined;
  function clipQuote(length: number) {
    if (!entry || total == null || entry.preview_reason) return "Price unavailable";
    const price = plannedPrice(entry, length, refs);
    return price === 0 ? "Free" : "~" + formatUsd(price);
  }
  const resultsQuery = useQuery({
    queryKey: ["quick-results", prof],
    queryFn: () => api.quickResults(prof),
    refetchInterval: query => query.state.data?.job?.status === "running" ? 2000 :
      query.state.data?.profile_remaining != null || query.state.data?.project_remaining != null ? 30000 : false,
  });

  const results = resultsQuery.data;

  const running = results?.job?.status === "running";
  const repeatImage = useGenerationReview(() => {
    void resultsQuery.refetch();
    void refreshBudget();
  });
  const generating = submitting || checking || running || repeatImage.pending;
  const recent = [...(results?.images ?? []), ...(results?.clips ?? [])]
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const client = useQueryClient();
  const mark = useMutation({
    mutationFn: (item: typeof recent[number]) => "scene_id" in item
      ? api.favoriteImage(prof, "_quick", item.scene_id, item.file, item.created_at, !item.favorite)
      : api.keepClip(prof, "_quick", item.id, !item.kept, item),
    onSuccess: async () => { await Promise.all([resultsQuery.refetch(), client.invalidateQueries({ queryKey: ["analytics", prof] })]); },
    onError: error => toastError(error.message), retry: false,
  });
  const newest = recent[0]?.file;
  const previousFile = useRef<string>();
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (previousFile.current == null || generating) return;
    if (newest && newest !== previousFile.current) gallery.current?.scrollIntoView({ block: "start" });
    previousFile.current = undefined;
  }, [generating, newest]);
  const { data: budget, isError: budgetError, refetch: refreshBudget } = useQuery({
    queryKey: ["beta-budget", "quick", prof, results?.job?.status],
    queryFn: api.betaBudget, refetchInterval: query => query.state.data === null ? false : 30000, retry: false,
  });
  // A local Studio returns null because it has no shared beta allowance.
  const shared = budget === null ? Infinity : budget?.remaining;
  const remaining = budgetError || budget?.unavailable || shared == null || !results || resultsQuery.isError
    ? undefined : Math.min(shared, results.profile_remaining ?? Infinity, results.project_remaining ?? Infinity);
  const reservation = (entry?.estimates[seconds] ?? Infinity) * count;
  const problem = profile?.can_generate === false ? "The profile owner needs to allow generation in Settings." :
    !models ? (modelsFailed ? "Couldn’t load models. Open the catalog to refresh." : "Checking prices…") :
    entry?.kind !== mode ? "Choose an available model." :
    entry.preview_reason || (total == null || !Number.isFinite(reservation) ? "Price unavailable. Refresh the model catalog." :
      entry.aspect_ratios?.length && !entry.aspect_ratios.includes(format) ? "Choose a format supported by this model." :
      reservation > 0 && remaining == null ? (budgetError || budget?.unavailable || resultsQuery.isError ?
        "Budget unavailable. Try again in a moment." : "Waiting for the budget.") :
      Math.max(total, reservation) > (remaining ?? Infinity) + 1e-9 ? "This request exceeds the available budget." : "");
  const available = !problem && !!entry;
  const ready = mode === "image" ? !!prompt.trim() : !!source;

  async function repeat(item: typeof recent[number]) {
    if (generating || review) return;
    if ("scene_id" in item) {
      repeatImage.open(() => api.upgradeImage(prof, "_quick", item.scene_id, item.index,
        { model: item.model, repeat_from: item.file }));
      return;
    }
    const form = new FormData();
    form.set("mode", "video");
    form.set("model", item.model);
    form.set("repeat_clip", item.id);
    setChecking(true);
    try {
      const estimate = await api.quickEstimate(prof, form);
      const source = estimate.rows[0]?.source;
      if (!source) throw new Error("The original frame is unavailable.");
      setFrameStatus(undefined);
      setReview({ profile: prof, form, estimate, frame: media(prof, "_quick", source) });
      dialog.current?.showModal();
    } catch (error) {
      toastError(String(error));
    } finally {
      setChecking(false);
    }
  }

  const handleGenerate = async () => {
    if (generating || review || !available || !profile) return;
    if (!prompt.trim() && mode === "image") {
      toastError("Enter a prompt");
      return;
    }
    if (mode === "video" && !source) {
      toastError("Choose a recent image or upload a starting frame");
      return;
    }
    setChecking(true);
    try {
      const form = new FormData();
      form.set("prompt", prompt);
      form.set("model", model);
      form.set("mode", mode);
      form.set("aspect", format);
      form.set("options", String(count));
      if (mode === "image") {
        form.set("use_character", String(useCharacter && !!character?.reference_images.length));
        form.set("use_style", String(useStyle && !!profile));
        form.set("use_direction", String(useDirection && !!profile));
      } else {
        form.set("seconds", String(seconds));
      }
      if (file) form.set("file", file);
      if (result) form.set("start_image", result.file);
      const estimate = await api.quickEstimate(prof, form);
      // Keep the frame tied to the request even if the draft changed while checking prices.
      const frame = mode === "video" && estimate.frame_role !== "skipped"
        ? estimate.frame_preview?.src ?? (file ? URL.createObjectURL(file) : sourcePreview) : undefined;
      setFrameStatus(undefined);
      setReview({ profile: prof, form, estimate, frame });
      dialog.current?.showModal();
    } catch (e) {
      toastError(String(e));
    } finally {
      setChecking(false);
    }
  };

  const confirm = async () => {
    if (!review || review.profile !== prof || generating || waitingForFrame) return;
    setSubmitting(true);
    dialog.current?.close();
    try {
      review.form.set("confirmation", review.estimate.confirmation);
      await api.quickGenerate(prof, review.form);
      previousFile.current = newest ?? "";
      toastOk("Generation submitted");
    } catch (e) {
      toastError(String(e));
    } finally {
      await Promise.all([resultsQuery.refetch(), review.estimate.beta && refreshBudget()]);
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleGenerate();
    }
  };

  return (
    <div className="quick-create">
      {repeatImage.dialog}
      <JobBanner job={results?.job ?? null} />
      <dialog className="generation-review" ref={dialog} aria-label="Review generation" onClose={() => {
        setReview(null);
        reviewButton.current?.focus({ preventScroll: true });
      }}>
        {quote && row && <>
          <h2>Review {row.seconds ? "video" : quote.images === 1 ? "image" : quote.images + " images"} · {quote.aspect}</h2>
          <div className="review-body">
          {review.form.has("repeat_clip") && <p>A new take using the saved frame, motion and settings. Your current draft stays unchanged.</p>}
          <p>{(quote.models ?? row.models)?.map(reviewName).join(" → ")}{row.seconds && ` · ${row.seconds}s`}</p>
          {review.frame && <ReviewFrame src={review.frame} onStatus={setFrameStatus}
            filename={row.source?.split("/").pop()} original={quote.frame_preview}
            label={quote.frame_role === "reference" ? "Visual reference" : "Start frame"}
            aspect={quote.frame_role === "start" ? quote.aspect : undefined} />}
          {waitingForFrame && (frameStatus === "error"
            ? <p role="alert">This frame couldn’t be displayed. Cancel and choose a JPEG or PNG to review it.</p>
            : <p role="status">Loading the frame…</p>)}
          {row.settings?.preview_move && <p>Camera move · {row.settings.preview_move}. The subject stays still.</p>}
          {quote.models?.includes("fake-image") && <p>This creates sample landscapes to try the layout. It won’t depict your subject.</p>}
          <ReviewPrompt title={row.seconds ? "Motion prompt" : "Prompt"} prompt={row.prompt} />
          {row.source && !review.frame && <p>Image omitted · {row.source.split("/").pop()}</p>}
          {!!row.references?.length && <p>Included references · {row.references.join(", ")}</p>}
          {!!row.omitted_references?.length && <p>Skipped by this model · {row.omitted_references.join(", ")}</p>}
          {quote.budget_usd > 0 && <p>Project remaining {formatUsd((quote.budget_usd - quote.spent_usd))}</p>}
          {quote.profile_remaining != null && <p>Profile remaining {formatUsd(quote.profile_remaining)}</p>}
          {quote.beta && quote.cost_usd > 0 && <BetaMediaNotice models={quote.models ?? row.models ?? []} />}
          {quote.beta && <p>{quote.beta.unavailable ? "Shared credit unavailable" : `Shared beta remaining ${formatUsd(quote.beta.remaining)}`}</p>}
          {quote.priced_at && <p className="muted">Price checked {new Date(quote.priced_at * 1000).toLocaleString()}</p>}
          </div>
          <div className="review-controls">
            <ReviewCost amount={quote.cost_usd} planned={quote.planned_usd} free={quote.cost_usd === 0} />
            <button disabled={generating || waitingForFrame || review.profile !== prof || (!!quote.cost_usd && !!quote.beta &&
              (quote.beta.unavailable || quote.beta.remaining < quote.cost_usd))} onClick={confirm}>Confirm generation</button>
            <button className="ghost" onClick={() => dialog.current?.close()}>Cancel</button>
          </div>
        </>}
      </dialog>
      <div className="quick-heading">
        <h1>Quick Generate</h1>
        <button className="ghost" onClick={() => setLibrary(true)}><Icon name="grid" /> Library</button>
      </div>
      {library && <GenerationLibrary profile={prof} close={() => setLibrary(false)} />}
      <section className="quick-composer" aria-label="Quick generation">
        <div className="quick-idea">
          <div className="quick-tabs" role="group" aria-label="Create">
            <button aria-pressed={mode === "image"} onClick={() => setMode("image")}><Icon name="photo" /> Image</button>
            <button aria-pressed={mode === "video"} onClick={() => setMode("video")}><Icon name="video" /> Video</button>
            <small>⌘ / Ctrl + Enter to review</small>
          </div>
          <div className="quick-input">
            <textarea
              ref={promptInput} value={prompt} onChange={e => edit({ prompt: e.target.value })} onKeyDown={handleKeyDown}
              aria-label={mode === "image" ? "Image prompt" : "Motion prompt"}
              placeholder={mode === "image" ? "Describe the subject, setting and light…" : "Describe how the subject or camera should move…"}
              rows={4}
            />
            <div className="quick-reference">
              <button className="ghost" onClick={() => fileRef.current?.click()} title={sourceName}>
                {sourcePreview ? <img src={sourcePreview} alt="" /> : <Icon name="plus" />}
                <span>{sourceName ?? (mode === "image" ? "Add reference" : "Choose a starting image")}</span>
              </button>
              {source && <button className="icon-close" aria-label="Remove image" onClick={() => edit({ source: undefined })}><Icon name="close" /></button>}
              <input aria-label="Upload image" ref={fileRef} type="file" accept="image/*" hidden onChange={e => {
                if (e.target.files?.[0]) edit({ source: e.target.files[0] });
                e.target.value = "";
              }} />
            </div>
          </div>
          {mode === "video" && entry?.backend === "openrouter" &&
            <MotionCues text={prompt} edit={prompt => edit({ prompt })} disabled={generating} />}
          {mode === "image" && <div className="quick-context">
            {character && <label><input type="checkbox" checked={useCharacter && !!character.reference_images.length}
              disabled={!character.reference_images.length} onChange={e => setCharacter(e.target.checked)} /> {character.name}{!character.reference_images.length && " · no views"}</label>}
            {(profile?.style.anchor || profile?.style.suffix) && <label><input type="checkbox" checked={useStyle}
              onChange={e => setStyle(e.target.checked)} /> Profile style</label>}
            {profile?.direction?.mode !== "exclude" && (profile?.direction?.text || Object.keys(profile?.direction?.details ?? {}).length > 0) &&
              <label><input type="checkbox" checked={useDirection}
                onChange={e => setDirection(e.target.checked)} /> Profile direction</label>}
            {!!refs && entry && <small>{Math.min(refs, entry.max_refs ?? 0)} of {refs} references included</small>}
          </div>}
        </div>
        <div className="quick-controls">
          <div className="studio quick-catalog">
            <ModelCatalog quick={{profile: prof, aspect: format}} kind={mode} value={model} quantity={count} duration={chosenDuration}
              refs={refs} textOnly={false} endFrame={false} remaining={remaining}
              onChange={(key, kind) => { setMode(kind); setChoices({ ...choices, [kind]: key }); }} />
          </div>
          <div className="quick-settings">
            <Picker label="Format" value={format} onChange={aspect => edit({ aspect })} options={[
              {value:"9:16", label:"9:16 portrait"}, {value:"16:9", label:"16:9 landscape"},
            ]} />
            {mode === "image" && <Picker label="Variations" value={String(options)} onChange={v => setOptions(Number(v))}
              options={[1,2,3,4].map(n => ({value:String(n), label:n + (n === 1 ? " image" : " images")}))} />}
            {mode === "video" && entry && Object.keys(entry.estimates).length > 1 &&
              <Picker label="Clip length" value={String(seconds)} onChange={v => setDuration(Number(v))}
                options={Object.keys(entry.estimates).map(value => ({
                  value, label: value + "s", detail: clipQuote(Number(value)),
                }))} />}
          </div>
          {mode === "video" && entry?.backend === "openrouter" &&
            <ClipModes model={entry} seconds={seconds} change={setDuration} quote={clipQuote} disabled={generating} />}
          {problem ? <p className="quick-note" role="status">{problem}</p> :
            entry?.backend === "fake" ? <small>{mode === "image"
              ? "Preview a sample landscape. Your prompt won’t change the picture."
              : "Preview camera movement over your image. The subject stays still."}</small> :
            !!entry?.priced_at && <small>Price checked {new Date(entry.priced_at * 1000).toLocaleString()}</small>}
          {!problem && entry?.variable && <small>Usage can change the final charge. Check the reservation before you confirm.</small>}
          {entry && reservation > 0 && (budgetError || budget?.unavailable || resultsQuery.isError) &&
            <button type="button" className="ghost" onClick={() => { refreshBudget(); resultsQuery.refetch(); }}>Check budget again</button>}
          {total != null && !entry?.preview_reason && !modelsFailed && <SingleImage count={count} estimate={estimated}
            disabled={generating} choose={() => setOptions(1)} />}
          {mode === "image" && entry && refs > (entry.max_refs ?? 0) &&
            <small className="reference-warning">{entry.max_refs ? "Only " + entry.max_refs + " of " + refs +
              " references fit. Check the included files before confirming." : "This model won’t use your references."}</small>}
          <div className="quick-submit">
            {!resultsQuery.isError && results?.profile_remaining != null && <small>Profile remaining <b>{formatUsd(results.profile_remaining)}</b></small>}
            {!resultsQuery.isError && results?.project_remaining != null && <small>Quick Generate remaining <b>{formatUsd(results.project_remaining)}</b></small>}
            {budget && !budgetError && !budget.unavailable && <small>Shared budget remaining <b>{formatUsd(budget.remaining)}</b></small>}
            <button ref={reviewButton} aria-live="polite" onClick={handleGenerate} disabled={generating || !available || !profile || !ready}>
              {running || submitting ? "Generating…" : checking ? "Checking price…" : "Review"}
              {!generating && total != null && !entry?.preview_reason &&
                <span> · {total === 0 ? "Free" : "~" + formatUsd(total)}</span>}
            </button>
          </div>
        </div>
      </section>
      <div className="quick-recent" ref={gallery}>
        <small>Results appear here for up to 24 hours. Find older generations in this profile’s Library.</small>
        {!!recent.length && <div className="quick-gallery">
          {recent.map(item => (
            <article key={item.file}>
              {"scene_id" in item ?
                <img src={media(prof, "_quick", item.file)} alt={item.prompt} loading="lazy"
                  style={{aspectRatio: item.aspect === "16:9" ? "16 / 9" : "9 / 16"}} /> :
                <video controls playsInline preload="metadata" aria-label={item.prompt || "Generated clip"}
                  src={media(prof, "_quick", item.file) + "#t=0.001"} />}
              <div>
                <strong>{reviewName(item.model)}</strong>
                <small>
                  {"camera" in item && item.camera && item.camera + " · "}
                  {"duration_s" in item && item.duration_s != null && item.duration_s.toFixed(1) + "s · "}
                  {resultCost(item.cost_usd, item.reserved_usd)}
                </small>
              </div>
              <button type="button" className="ghost" disabled={generating || profile?.can_generate === false}
                onClick={() => repeat(item)}>Regenerate</button>
              {"scene_id" in item && <button type="button" className="ghost" disabled={generating} onClick={() => {
                setDrafts(current => ({ ...current, video: { ...current.video, aspect: item.aspect, source: item } }));
                setMode("video");
                promptInput.current?.focus({ preventScroll: true });
                promptInput.current?.scrollIntoView({ block: "center" });
              }}>Use as start frame</button>}
              <button type="button" className="ghost quick-mark" disabled={generating || mark.isPending}
                onClick={() => mark.mutate(item)} aria-pressed={!!("scene_id" in item ? item.favorite : item.kept)}>
                {"scene_id" in item ? (item.favorite ? "★ Favorite" : "☆ Favorite") : item.kept ? "Kept" : "Keep clip"}
              </button>
              <SaveResult prof={prof} file={item.file} />
            </article>
          ))}
        </div>}
      </div>
    </div>
  );
}
