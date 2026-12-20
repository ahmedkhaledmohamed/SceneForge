import { useGenerationReview } from "../components/GenerationReview";
import { ModelPills } from "../components/ModelPills";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { Project, Scene } from "../types";
import { api, media } from "../api";
import { resultCost } from "../util";
import JobBanner from "../components/JobBanner";
import { toastError, toastOk } from "../components/toast";
import { useInvalidateProject, useModels, useProject } from "../hooks";

export default function TakeCompare() {
  const { prof = "", slug = "", sid = "" } = useParams();
  const { data: proj, isLoading, error } = useProject(prof, slug);
  const scene = proj?.scenes.find(s => s.id === sid);
  if (isLoading) return <p className="muted">Loading…</p>;
  if (!proj || !scene) return <p role="alert">{error?.message ?? "Shot unavailable."}</p>;
  return <TakeList key={`${prof}/${slug}/${sid}/${scene.active_shot ?? ""}`} {...{ prof, slug, sid, proj, scene }} />;
}

function TakeList({ prof, slug, sid, proj, scene }: {
  prof: string; slug: string; sid: string; proj: Project; scene: Scene;
}) {
  const refresh = useInvalidateProject(prof, slug);
  const { data: models } = useModels();
  const [model, setModel] = useState<string | null>(null);
  const [requestedCount, setCount] = useState(3);
  const [imageFile, setImageFile] = useState<string | null>(null);
  const [motion, setMotion] = useState("");
  const clipImportRef = useRef<HTMLInputElement>(null);

  const videoModel = model ?? proj.settings.video_model;
  const price = models?.[videoModel]?.estimates[models[videoModel].default_seconds ?? 5];
  const local = videoModel === "local-camera";
  const count = local ? 1 : requestedCount;
  const active = scene.shots?.find(shot => shot.id === scene.active_shot);
  const sourceIndex = imageFile !== null
    ? scene.images.findIndex(img => img.file === imageFile)
    : scene.selected_image ?? scene.images.findIndex(img =>
        (img.meta.context?.shot_id ?? null) === (scene.active_shot ?? null));
  const source = scene.images[sourceIndex];

  const generate = useGenerationReview(refresh);
  const reviewTakes = () => generate.open(() => api.takes(prof, slug, sid, {
    count, model: videoModel, image_index: sourceIndex, source_file: source.file,
    prompt_override: motion || undefined,
  }));
  const keep = useMutation({
    mutationFn: ({ index, kept }: { index: number; kept: boolean }) =>
      api.keep(prof, slug, sid, index, kept),
    onSuccess: refresh,
    onError: (e) => toastError(String(e)),
  });
  const importClip = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.set("file", file);
      return api.importClip(prof, slug, sid, form);
    },
    onSuccess: () => { toastOk("clip imported"); refresh(); },
    onError: (e) => toastError(String(e)),
  });

  const append = useMutation({
    mutationFn: (index: number) => {
      const take = scene.clips[index];
      return api.appendTake(prof, slug, sid, index, take.file, take.created_at);
    },
    retry: false,
    onSuccess: async () => { await refresh(); toastOk("Take added to the sequence"); },
    onError: error => { toastError(error.message); refresh(); },
  });
  const busy = proj.job?.status === "running" || generate.pending ||
    keep.isPending || importClip.isPending || append.isPending;
  const board = `/${prof}/p/${slug}`;
  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <Link to={board}>← {proj.name}</Link>
        <Link to={board + "?tab=sequence"}>Open sequence ({proj.sequence.length})</Link>
      </div>
      <h1>{sid} takes</h1>
      <p className="muted">{scene.description}{scene.pose ? ` — ${scene.pose}` : ""}</p>
      <JobBanner job={proj.job} />

      <div className="card">
        <div className="gallery">
          {scene.images.map((img, i) => (
            <div
              key={i}
              className={`thumb${sourceIndex === i ? " selected" : ""}`}
              onClick={() => setImageFile(img.file)}
              role="button"
              tabIndex={0}
              aria-pressed={sourceIndex === i}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setImageFile(img.file);
                }
              }}
              title="animate this image"
            >
              <img src={media(prof, slug, img.file)} alt={`option ${i + 1}`} />
              <div className="cap">{img.meta.context?.shot_name ?? "Source"} · {i + 1}</div>
            </div>
          ))}
        </div>
        <p className="muted" aria-live="polite">
          {source ? `Source · ${source.meta.context?.shot_name ?? "Original angle"} · image ${sourceIndex + 1}`
            : active ? `Choose an image. No source is selected for ${active.name}.` : "Choose a source image."}
        </p>
        {local && <p className="muted">Render one camera move over the still. Change the motion direction to compare another move.</p>}
        <div className="row">
          <ModelPills kind="video" value={videoModel} onChange={setModel} />
          <input
            aria-label="Number of takes" disabled={local} type="number" min={1} max={6} value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            style={{ width: 60 }}
          />
          <input
            placeholder="motion direction (optional prompt override)"
            value={motion}
            onChange={(e) => setMotion(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
          {generate.dialog}
          <button onClick={reviewTakes} disabled={busy || !!models?.[videoModel]?.preview_reason || !source || !models?.[videoModel] || !Number.isInteger(count) || count < 1 || count > 6}>
            Review {count} {count === 1 ? "take" : "takes"}{price != null && ` (~$${(count * price).toFixed(4)})`}
          </button>
          <input
            ref={clipImportRef}
            type="file"
            accept="video/mp4,video/quicktime,.mov"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) importClip.mutate(file);
              e.target.value = "";
            }}
          />
          <button className="ghost" disabled={busy} onClick={() => clipImportRef.current?.click()}>
            import clip
          </button>
        </div>
      </div>

      {scene.clips.length > 0 && (
        <div className="row" style={{ margin: "10px 0" }}>
          <span className="mono muted">
            {scene.clips.filter((c) => c.status === "completed").length} completed
            {" · "}{scene.clips.filter((c) => c.kept).length} kept
            {" · "}{scene.clips.filter((c) => c.status === "failed").length} failed
          </span>
        </div>
      )}
      <div className="takes" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 12 }}>
        {scene.clips.map((clip, index) => {
          const inSequence = proj.clips.some(c => {
            const source = c.meta.take_source;
            return source?.scene_id === sid && source.file === clip.file &&
              source.created_at === clip.created_at && proj.sequence.includes(c.id);
          });
          return (
          <div key={index} className={`take${clip.kept ? " kept" : ""}`} style={{ width: "auto" }}>
            {clip.status === "completed" ? (
              <video controls preload="metadata" src={media(prof, slug, clip.file)}
                     style={{ width: "100%", borderRadius: 8, border: clip.kept ? "3px solid var(--gold)" : "1px solid var(--line)" }} />
            ) : (
              <div className="muted mono" style={{ padding: 12 }}>take {clip.take}: {clip.status === "pending" && proj.job?.status !== "running" ? "unfinished" : clip.status}
                {clip.error && <div style={{ color: "var(--danger)", fontSize: "0.7rem" }}>{clip.error}</div>}
              </div>
            )}
            <div className="row" style={{ justifyContent: "space-between", marginTop: 4 }}>
              <span className="mono muted" style={{ fontSize: "0.68rem" }}>
                take {clip.take ?? index + 1} · {clip.model}{typeof clip.meta.camera === "string" && " · " + clip.meta.camera}
                {clip.meta.context?.shot_name && ` · ${clip.meta.context.shot_name}`}
                {clip.file && " · " + resultCost(clip.meta.cost_usd, clip.meta.reserved_usd)}
              </span>
              {clip.status === "completed" && (
                <button
                  className={clip.kept ? "btn" : "ghost"}
                  style={{ padding: "3px 10px", fontSize: "0.7rem" }}
                  disabled={busy}
                  onClick={() => keep.mutate({ index, kept: !clip.kept })}
                >
                  {clip.kept ? "✓ kept" : "keep"}
                </button>
              )}
            </div>
            {clip.status === "completed" && (
              <button disabled={busy || inSequence} style={{ marginTop: 8 }}
                onClick={() => append.mutate(index)}>
                {inSequence ? "In sequence" : append.isPending && append.variables === index
                  ? "Adding…" : "Add to sequence"}
              </button>
            )}
          </div>
          );
        })}
        {scene.clips.length === 0 && <p className="muted">No takes yet — generate some above.</p>}
      </div>
    </>
  );
}
