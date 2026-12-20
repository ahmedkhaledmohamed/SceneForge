import { BetaMediaNotice, ReviewCost, ReviewPrompt } from "../components/GenerationReview";
import GenerationLibrary from "../components/GenerationLibrary";
import JobBanner from "../components/JobBanner";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, media } from "../api";
import { formatUsd, resultCost } from "../util";
import { ModelPills, plannedPrice, reviewName } from "../components/ModelPills";
import { toastError, toastOk } from "../components/toast";
import SaveResult from "../components/SaveResult";
import { useModels } from "../hooks";

export default function QuickGenerate() {
  const { prof = "" } = useParams();
  return <QuickComposer key={prof} prof={prof} />;
}

function QuickComposer({ prof }: { prof: string }) {
  const [mode, setMode] = useState<"image" | "video">("image");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [aspect, setAspect] = useState("");
  const [options, setOptions] = useState(1);
  const [useCharacter, setCharacter] = useState(true);
  const [useStyle, setStyle] = useState(true);
  const [useDirection, setDirection] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [library, setLibrary] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<{
    profile: string; form: FormData; estimate: Awaited<ReturnType<typeof api.quickEstimate>>;
  } | null>(null);
  const quote = review?.estimate;
  const row = quote?.rows[0];
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: models } = useModels();

  const { data: profile } = useQuery({ queryKey: ["profile", prof], queryFn: () => api.profile(prof) });
  const model = choices[mode] ?? (mode === "image" ? profile?.defaults.image_model : profile?.defaults.video_model) ?? "";
  const character = profile?.characters.find(c => c.main) ?? profile?.characters[0];
  const format = aspect || profile?.defaults.aspect || "9:16";
  const count = mode === "image" ? options : 1;
  const entry = models?.[model];
  const refs = Number(!!file) + (mode === "image" && useCharacter ? character?.reference_images.length ?? 0 : 0);
  const price = entry && !entry.price_unavailable ?
    plannedPrice(entry, entry.default_seconds ?? 5, Math.min(refs, entry.max_refs ?? 0)) : undefined;
  const available = models?.[model]?.kind === mode && !models[model].preview_reason;

  const resultsQuery = useQuery({
    queryKey: ["quick-results", prof],
    queryFn: () => api.quickResults(prof),
    refetchInterval: query => query.state.data?.job?.status === "running" ? 2000 : false,
  });

  const results = resultsQuery.data;

  const generating = submitting || results?.job?.status === "running";

  const handleGenerate = async () => {
    if (generating || review || !available || !profile) return;
    if (!prompt.trim() && mode === "image") {
      toastError("Enter a prompt");
      return;
    }
    if (mode === "video" && !file) {
      toastError("Upload a start image for video");
      return;
    }
    setSubmitting(true);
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
      }
      if (file) form.set("file", file);
      const estimate = await api.quickEstimate(prof, form);
      setReview({ profile: prof, form, estimate });
      dialog.current?.showModal();
    } catch (e) {
      toastError(String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const confirm = async () => {
    if (!review || review.profile !== prof || generating) return;
    setSubmitting(true);
    dialog.current?.close();
    try {
      review.form.set("confirmation", review.estimate.confirmation);
      await api.quickGenerate(prof, review.form);
      toastOk("Generation submitted");
    } catch (e) {
      toastError(String(e));
    } finally {
      await resultsQuery.refetch();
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
    <div style={{ display: "flex", flexDirection: "column", minHeight: "calc(100vh - 80px)" }}>
      <JobBanner job={results?.job ?? null} />
      <dialog className="generation-review" ref={dialog} aria-label="Review generation" onClose={() => setReview(null)}>
        {quote && row && <>
          <h2>Review {row.seconds ? "video" : quote.images === 1 ? "image" : quote.images + " images"} · {quote.aspect}</h2>
          <div className="review-body">
          <p>{(quote.models ?? row.models)?.map(reviewName).join(" → ")}{row.seconds && ` · ${row.seconds}s`}</p>
          {row.settings?.preview_move && <p>Camera move · {row.settings.preview_move}. The subject stays still.</p>}
          {quote.models?.includes("fake-image") && <p>This creates sample landscapes to try the layout. It won’t depict your subject.</p>}
          <ReviewPrompt title="Prompt" prompt={row.prompt} />
          {row.source && <p>{quote.frame_role === "skipped" ? "Image omitted" : quote.frame_role === "reference" ? "Visual reference" : "Starting image"} · {row.source.split("/").pop()}</p>}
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
            <button disabled={generating || review?.profile !== prof || (!!quote.cost_usd && !!quote.beta &&
              (quote.beta.unavailable || quote.beta.remaining < quote.cost_usd))} onClick={confirm}>Confirm generation</button>
            <button className="ghost" onClick={() => dialog.current?.close()}>Cancel</button>
          </div>
        </>}
      </dialog>
      {/* Results area */}
      <div style={{ flex: 1, overflowY: "auto", paddingBottom: 24 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h1>Quick Generate</h1>
          <button className="ghost" style={{ minHeight: 44 }} onClick={() => setLibrary(true)}>Library</button>
        </div>
        {library && <GenerationLibrary profile={prof} close={() => setLibrary(false)} />}
        <p className="muted" style={{ marginBottom: 20 }}>
          You can start without a project. Results appear here for up to 24 hours and stay in this profile’s Library.
        </p>

        {/* Image results */}
        {results && results.images.length > 0 && (
          <>
            <h2>Images</h2>
            <div className="gallery">
              {results.images.map((img, i) => (
                <div key={`${prof}-${img.scene_id}-${i}`} className="thumb">
                  <img
                    src={media(prof, "_quick", img.file)}
                    style={{aspectRatio: img.aspect === "16:9" ? "16 / 9" : "9 / 16", objectFit: "contain"}}
                    alt={img.prompt}
                    loading="lazy"
                  />
                  <div className="cap">
                    {reviewName(img.model)} · {resultCost(img.cost_usd, img.reserved_usd)}
                  </div>
                  <SaveResult prof={prof} file={img.file} />
                </div>
              ))}
            </div>
          </>
        )}

        {/* Video results */}
        {results && results.clips.length > 0 && (
          <>
            <h2>Videos</h2>
            <div className="takes">
              {results.clips.map((clip) => (
                <div key={prof + clip.id} className="take">
                  <video
                    controls
                    preload="metadata"
                    src={media(prof, "_quick", clip.file)}
                    style={{ width: "100%", borderRadius: 10 }}
                  />
                  <div className="cap" style={{ fontSize: "0.68rem", color: "var(--taupe)", padding: 4 }}>
                    {reviewName(clip.model)}{clip.camera && " · " + clip.camera} · {clip.duration_s?.toFixed(1)}s · {resultCost(clip.cost_usd, clip.reserved_usd)}
                  </div>
                  <SaveResult prof={prof} file={clip.file} />
                </div>
              ))}
            </div>
          </>
        )}

        {results && results.images.length === 0 && results.clips.length === 0 && !generating && (
          <div className="quick-empty">
            <h2>{mode === "image" ? "What should the image show?" : "How should the clip move?"}</h2>
            <p>{mode === "image" ? "Describe the subject, setting and light. Add a reference if you have one." :
              "Choose a frame and describe the motion. Review how the model uses the frame before generating."}</p>
          </div>
        )}

        {generating && (
          <div style={{ textAlign: "center", padding: "40px 0", color: "var(--gold)" }}>
            <div className="skeleton" style={{ width: 190, height: 280, margin: "0 auto", borderRadius: 10 }} />
            <p className="mono" style={{ marginTop: 12, fontSize: "0.78rem" }}>Generating...</p>
          </div>
        )}
      </div>

      <div className="quick-composer" style={{
        background: "rgba(10, 10, 15, 0.85)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        borderTop: "1px solid var(--glass-border)",
        padding: "16px 0 20px",
        zIndex: 20,
      }}>
        <div style={{ maxWidth: 1160, margin: "0 auto" }}>
          {/* Mode toggle + model pills */}
          <div className="row" style={{ marginBottom: 10, justifyContent: "space-between" }}>
            <div className="row" style={{ gap: 0 }}>
              <button
                className={mode === "image" ? "" : "ghost"}
                style={{ borderRadius: "20px 0 0 20px", fontSize: "0.72rem" }}
                onClick={() => setMode("image")}
              >
                Image
              </button>
              <button
                className={mode === "video" ? "" : "ghost"}
                style={{ borderRadius: "0 20px 20px 0", fontSize: "0.72rem" }}
                onClick={() => setMode("video")}
              >
                Video
              </button>
            </div>

            <ModelPills kind={mode} value={model} onChange={key => setChoices({ ...choices, [mode]: key })} />
          </div>

          {/* Upload area + prompt + generate */}
          <div className="quick-defaults">
            <select aria-label="Format" value={format} onChange={e => setAspect(e.target.value)}>
              <option value="9:16">9:16 portrait</option>
              <option value="16:9">16:9 landscape</option>
            </select>
            {file && <button className="ghost" onClick={() => setFile(null)}>Remove image</button>}
            {mode === "image" && <>
              <select aria-label="Variations" value={options} onChange={e => setOptions(Number(e.target.value))}>
                {[1,2,3,4].map(n => <option key={n} value={n}>{n} {n === 1 ? "image" : "images"}</option>)}
              </select>
              {character && <label><input type="checkbox" checked={useCharacter && !!character.reference_images.length}
                disabled={!character.reference_images.length} onChange={e => setCharacter(e.target.checked)} /> {character.name}{!character.reference_images.length && " · no views"}</label>}
              {(profile?.style.anchor || profile?.style.suffix) && <label><input type="checkbox" checked={useStyle}
                onChange={e => setStyle(e.target.checked)} /> Profile style</label>}
              {profile?.direction?.mode !== "exclude" && (profile?.direction?.text || Object.keys(profile?.direction?.details ?? {}).length > 0) &&
                <label><input type="checkbox" checked={useDirection}
                  onChange={e => setDirection(e.target.checked)} /> Profile direction</label>}
              {!!refs && entry && <small>{Math.min(refs, entry.max_refs ?? 0)} of {refs} references included</small>}
            </>}
          </div>
          <div className="row quick-prompt" style={{ gap: 10 }}>
            {/* File upload */}
            <button
              className="ghost"
              onClick={() => fileRef.current?.click()}
              style={{ flexShrink: 0, fontSize: "0.72rem", padding: "8px 12px" }}
              title={mode === "image" ? "Add reference image (optional)" : "Start image (required)"}
            >
              {file ? file.name.slice(0, 15) : (mode === "image" ? "+ ref" : "+ image")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />

            {/* Prompt */}
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={mode === "image"
                ? "Describe the image you want to generate…"
                : "Describe the motion (e.g. gentle wind, camera pan)..."}
              rows={1}
              style={{
                flex: 1,
                resize: "none",
                fontSize: "0.88rem",
                padding: "10px 14px",
                minHeight: 40,
                maxHeight: 80,
              }}
            />

            {/* Generate button */}
            <button
              onClick={handleGenerate}
              disabled={generating || !available || !profile}
              style={{ flexShrink: 0, padding: "10px 20px", fontSize: "0.85rem" }}
            >
              {generating ? "..." : "Review"}
              {!generating && (
                <span style={{ marginLeft: 6, fontWeight: 400 }}> · {price == null ? "Price unavailable" : price === 0 ? "Free" : "~" + formatUsd(price * count)}
                </span>
              )}
            </button>
          </div>

          <div className="mono muted" style={{ fontSize: "0.62rem", marginTop: 6, textAlign: "right" }}>
            Cmd+Enter to review
          </div>
        </div>
      </div>
    </div>
  );
}
