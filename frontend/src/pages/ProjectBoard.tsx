import { BetaMediaNotice, ReviewCost, ReviewFrame, ReviewPrompt, shotLabel, useBatchBalance, useGenerationReview } from "../components/GenerationReview";
import { Picker, useDecision } from "../components/Controls";
import Icon from "../components/Icon";
import { RegionMask } from "../components/MaskEditor";
import CostHistory from "../components/CostHistory";
import { Timeline, type SequenceItem } from "../components/Timeline";
import ShotWorkspace from "./ShotWorkspace";
import { CreativeDetails, DirectionField, inherited } from "../components/DirectionField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { type SavedImageBatch, RequestRejected, api, exportForPlatform, media, type SuggestedItem } from "../api";
import EmptyState from "../components/EmptyState";
import JobBanner from "../components/JobBanner";
import { formatUsd, resultCost } from "../util";
import Lightbox from "../components/Lightbox";
import MaskEditor from "../components/MaskEditor";
import { SkeletonProjectBoard } from "../components/Skeleton";
import { toastError, toastOk } from "../components/toast";
import { ModelPills, CostBadge, reviewName } from "../components/ModelPills";
import { useInvalidateProject, useModels, useProject } from "../hooks";
import type { CaptionResult, Character, ClipTarget, PlatformSpec, Project, ProjectClip, SavedPrompt, Scene, ShotListItem } from "../types";

type ImageTarget = [scene: string, shot: string | null, count: number];

function DirectionChanges({ changes }: { changes?: string[] }) {
  if (!changes?.length) return null;
  return (
    <span className="pill">
      {changes.includes("removed shot") ? "Original shot removed" : `Direction changed · ${changes.join(", ")}`}
    </span>
  );
}

function missingImages(project: Project, named: boolean): ImageTarget[] {
  const targets: ImageTarget[] = [];
  for (const scene of project.scenes) {
    const counts = new Map<string | null, number>();
    for (const image of scene.images) {
      const id = image.meta.context?.shot_id ?? null;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const ids = named ? (scene.shots ?? []).map(shot => shot.id) : [scene.active_shot ?? null];
    for (const id of ids) {
      const needed = project.settings.image_options - (counts.get(id) ?? 0) - (scene.unresolved_images?.[id ?? ""] ?? 0);
      if (needed > 0) targets.push([scene.id, id, needed]);
    }
  }
  return targets;
}

function CharacterPicker({ characters, value, onChange }: {
  characters: Character[]; value: string; onChange: (v: string) => void;
}) {
  if (!characters.length && !value) return null;
  return (
    <select style={{ maxWidth: "100%" }} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">no character</option>
      {value && !characters.some(c => c.id === value) && <option disabled value={value}>Missing character ({value})</option>}
      {characters.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} · {c.id.startsWith("pchar-") ? "Profile" : "Project"} · {c.reference_images.length} {c.reference_images.length === 1 ? "ref" : "refs"}{c.main ? " ★" : ""}
          {characters.some(other => other.id !== c.id && other.name === c.name) && ` (${c.id})`}
        </option>
      ))}
    </select>
  );
}

function useStudioDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return ref;
}

function DraftModelDialog({ project, clip, onClose, refresh }: {
  project: Project; clip: ProjectClip; onClose: () => void; refresh: () => void;
}) {
  const dialog = useStudioDialog();
  const { data: models } = useModels();
  const [model, setModel] = useState(clip.model || project.settings.video_model);
  const [seconds, setSeconds] = useState(clip.seconds);
  const rates = models?.[model]?.kind === "video" ? models[model].estimates : undefined;
  const price = rates?.[seconds];
  const save = useMutation({
    mutationFn: () => api.patchClip(project.profile, project.slug, clip.id, {
      model, seconds, previous_model: clip.model, previous_seconds: clip.seconds,
    }),
    onSuccess: () => { refresh(); onClose(); },
    onError: () => refresh(),
  });

  return (
    <dialog ref={dialog} onCancel={event => { if (event.currentTarget === event.target) onClose(); }} aria-label="Edit draft model">
      <h2 style={{ marginTop: 0 }}>Video settings · {clip.id}</h2>
      <p>Saving updates this draft only. You can review the cost before generating.</p>
      <ModelPills kind="video" value={model} duration={seconds} onChange={key => {
        setModel(key);
        if (models?.[key]?.estimates[seconds] === undefined) setSeconds(models?.[key]?.default_seconds ?? 5);
      }} />
      {rates && <div className="row" style={{ margin: "16px 0" }}>
        <label htmlFor="draft-duration">Duration</label>
        <select id="draft-duration" value={seconds} onChange={e => setSeconds(Number(e.target.value))}>
          {price === undefined && <option value={seconds} disabled>{seconds}s unavailable</option>}
          {Object.keys(rates).map(s => <option key={s} value={s}>{s}s</option>)}
        </select>
      </div>}
      {save.error && <p role="alert">{save.error.message}</p>}
      <div className="row" style={{ marginTop: 16 }}>
        <button disabled={save.isPending || price === undefined} onClick={() => save.mutate()}>Save draft</button>
        <button className="ghost" disabled={save.isPending} onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

function SettingsDialog({ prof, slug, project, owner, onClose, refresh }: {
  owner: boolean;
  prof: string; slug: string; project: Project; onClose: () => void; refresh: () => void;
}) {
  const dialog = useStudioDialog();
  const [common, setCommon] = useState(project.direction ?? inherited);
  const [imageModel, setImageModel] = useState(project.settings.image_model);
  const [videoModel, setVideoModel] = useState(project.settings.video_model);
  const [options, setOptions] = useState(project.settings.image_options);
  const [anchor, setAnchor] = useState(project.style.anchor);
  const [budget, setBudget] = useState(String(project.budget_usd ?? 0));
  const validBudget = budget !== "" && Number.isFinite(Number(budget)) && Number(budget) >= 0;
  const [autoEnhance, setAutoEnhance] = useState(project.settings.auto_enhance ?? false);

  const save = useMutation({
    mutationFn: () =>
      api.patchProject(prof, slug, {
        direction: common,
        previous_direction: project.direction,
        image_model: imageModel,
        video_model: videoModel,
        image_options: options,
        anchor,
        budget_usd: Number(budget),
        auto_enhance: autoEnhance,
      }),
    onSuccess: () => { toastOk("settings saved"); onClose(); refresh(); },
    onError: (e) => toastError(String(e)),
  });

  return (
    <dialog ref={dialog} onCancel={event => { if (event.currentTarget === event.target) onClose(); }}>
      <h2 style={{ marginTop: 0 }}>Project settings</h2>
      {project.profile_direction?.text && <p>{project.saved_profile_direction ? "Saved profile" : "Profile"} · {project.profile_direction.text}</p>}
      <CreativeDetails scope="project" value={common.details} onChange={details => setCommon({...common, details})} />
      <DirectionField label="Project direction" value={common} onChange={setCommon}
        placeholder="Shared instructions for every shot" />
      <label>Style anchor</label>
      <input value={anchor} onChange={(e) => setAnchor(e.target.value)} style={{ width: "100%" }} />
      <label>Default image model</label>
      <ModelPills kind="image" value={imageModel} onChange={setImageModel} />
      <label>Default video model</label>
      <ModelPills kind="video" value={videoModel} onChange={setVideoModel} />
      <label>Image options per shot</label>
      <input type="number" min={1} max={6} value={options}
             onChange={(e) => setOptions(Number(e.target.value))} style={{ width: 60 }} />
      {owner && <CostHistory prof={prof} slug={slug} />}
      <label htmlFor="media-budget">Project budget for text and media (USD, 0 = unlimited)</label>
      <input id="media-budget" type="number" min={0} step="any" value={budget}
             onChange={e => setBudget(e.target.value)} style={{ width: 100 }} />
      {!validBudget && <span role="alert">Enter zero or a positive amount.</span>}
      <p className="muted">Studio checks estimated image and video costs, including possible fallback models.
        Text requests are separate. Actual provider charges can differ.</p>
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
        <input type="checkbox" checked={autoEnhance}
               onChange={(e) => setAutoEnhance(e.target.checked)} />
        Auto-enhance prompts with AI
      </label>
      <span className="muted" style={{ fontSize: "0.72rem" }}>
        Uses LLM to expand shot descriptions before image generation
      </span>
      <div className="row" style={{ marginTop: 14 }}>
        <button onClick={() => save.mutate()} disabled={save.isPending || !validBudget}>save</button>
        <button className="ghost" onClick={onClose}>cancel</button>
      </div>
    </dialog>
  );
}

function sceneFields({ description, pose, style_override, direction, active_shot }: Scene) {
  return { description, pose, style_override, direction, active_shot };
}

function RefineDialog({ prof, slug, scene, project, onClose, refresh }: {
  prof: string; slug: string; scene: Scene; project: Project;
  onClose: () => void; refresh: () => void;
}) {
  const [description, setDescription] = useState(scene.description);
  const characters = [...project.characters, ...project.profile_characters];
  const [character, setCharacter] = useState(scene.character_id ?? "");
  const previousCharacter = useRef(scene.character_id);
  const [pose, setPose] = useState(scene.pose ?? "");
  const [styleOverride, setStyleOverride] = useState(scene.style_override ?? "");
  const [model, setModel] = useState(project.settings.image_model);
  const [options, setOptions] = useState(1);
  const { data: models } = useModels();
  const price = models?.[model]?.estimates[5];

  const dialog = useStudioDialog();
  const [direction, setDirection] = useState(scene.direction ?? inherited);
  const [shots, setShots] = useState(scene.shots ?? []);
  const previousScene = useRef(sceneFields(scene));
  const previousShots = useRef(scene.shots ?? []);
  const [active, setActive] = useState(scene.active_shot ?? null);
  const shot = shots.find(item => item.id === active);
  const [locks, setLocks] = useState(new Map<string, boolean>());
  const savedLocks = new Map(scene.shots?.map(item => [item.id, item.locked_layers]));
  const locked = shot && (locks.get(shot.id) ?? (savedLocks.get(shot.id) != null));
  const editedShots = shots.map(({ locked_layers, ...item }) => {
    const lock = locks.get(item.id);
    return lock === undefined || lock === (savedLocks.get(item.id) != null)
      ? item : { ...item, lock_direction: lock };
  });
  const changes = {
    description, pose: pose || null, style_override: styleOverride || null,
    direction, shots: editedShots, active_shot: active,
  };
  const dirty =
    direction.text !== (scene.direction?.text ?? "") ||
    direction.mode !== (scene.direction?.mode ?? "extend") ||
    JSON.stringify(editedShots) !== JSON.stringify((scene.shots ?? []).map(({ locked_layers, ...item }) => item)) ||
    character !== (scene.character_id ?? "") ||
    active !== (scene.active_shot ?? null) ||
    description !== scene.description ||
    pose !== (scene.pose ?? "") ||
    styleOverride !== (scene.style_override ?? "");

  const [saveError, setSaveError] = useState("");
  const saveChanges = async () => {
    setSaveError("");
    const saved = await api.patchScene(prof, slug, scene.id, {
      ...changes, previous_scene: previousScene.current, previous_shots: previousShots.current,
      previous_character_id: previousCharacter.current,
      ...(character !== (previousCharacter.current ?? "") && { character_id: character || null }),
    }).catch((error) => {
      setSaveError(String(error));
      refresh();
      throw error;
    });
    previousScene.current = sceneFields(saved);
    previousShots.current = saved.shots ?? [];
    previousCharacter.current = saved.character_id;
  };
  const save = useMutation({
    mutationFn: saveChanges,
    onSuccess: () => { toastOk("Shot updated"); refresh(); },
    onError: (e) => toastError(String(e)),
  });

  const enhance = useMutation({
    mutationFn: async () => {
      if (dirty) {
        await saveChanges();
      }
      return api.enhancePrompt(prof, slug, scene.id);
    },
    onSuccess: (data) => {
      setDescription(data.enhanced_prompt);
      toastOk("prompt enhanced");
    },
    onError: (e) => toastError(String(e)),
  });

  const regen = useGenerationReview(() => { onClose(); refresh(); });

  return (
    <dialog ref={dialog} onCancel={event => { if (event.currentTarget === event.target) onClose(); }} className="side-panel context-sheet" aria-labelledby="context-title">
      <header className="sheet-head">
        <h2 id="context-title">{shotLabel(scene.id)} · Context</h2>
        <button className="icon-close" aria-label="Close context" onClick={onClose}><Icon name="close" /></button>
      </header>
      {project.profile_direction?.text && <p>{project.saved_profile_direction ? "Saved profile" : "Profile"} · {project.profile_direction.text}</p>}
      {project.direction?.text && <p>Project ({project.direction.mode}) · {project.direction.text}</p>}
      {(characters.length > 0 || scene.character_id) && <label>Shot character
        <CharacterPicker characters={characters} value={character} onChange={setCharacter} />
      </label>}
      <DirectionField label="Shot direction" value={direction} onChange={setDirection}
        placeholder="Location, time of day, continuity" />
      <div className="shot-controls">
        <div className="row">
          <Picker label="Active angle" value={active ?? ""} onChange={id => setActive(id || null)}
            options={[{value:"", label:"Original angle"}, ...shots.map(s => ({value:s.id,label:s.name}))]} />
          <button className="ghost" disabled={shots.length >= 100} onClick={() => {
            const id = crypto.randomUUID();
            setShots([...shots, { id, name: "Angle " + (shots.length + 1), direction: inherited }]);
            setActive(id);
          }}>+ Angle</button>
        </div>
        {shot && <>
          <input aria-label="Angle name" value={shot.name} maxLength={100}
            onChange={e => setShots(shots.map(item => item === shot ? { ...item, name: e.target.value } : item))} />
          <button className="ghost" aria-pressed={locked} onClick={() => {
            setLocks(new Map(locks).set(shot.id, !locked));
          }}>{locked ? "Unlock shared direction" : "Lock shared direction"}</button>
          <p className="muted">
            {shot.direction.mode === "replace"
              ? "Replace ignores shared direction, including any locked instructions."
              : locked
                ? "This angle will keep a copy of the current profile, project and shot direction."
                : "This angle follows changes to the profile, project and shot direction."}
          </p>
          {locked && savedLocks.get(shot.id) && (
            <details>
              <summary>Locked instructions</summary>
              <div className="prompt-preview">
                {Object.values(savedLocks.get(shot.id) ?? {}).join("\n") || "No shared instructions"}
              </div>
            </details>
          )}
          <DirectionField label="Angle direction" value={shot.direction}
            placeholder="Framing, camera movement, action"
            onChange={value => setShots(shots.map(item => item === shot ? { ...item, direction: value } : item))} />
          <button className="ghost" onClick={() => {
            setShots(shots.filter(item => item !== shot));
            setActive(null);
          }}>Remove angle · keep images</button>
        </>}
      </div>
      <p className="muted">Each angle shares this shot’s description and style. Its own instructions change the framing or action.</p>
      <label>Shot description</label>
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={3}
        style={{ width: "100%" }}
      />
      <div className="row" style={{ marginTop: 4 }}>
        {!project.private_beta && <button
          className="ghost"
          style={{ fontSize: "0.72rem" }}
          onClick={() => enhance.mutate()}
          disabled={enhance.isPending}
        >
          {enhance.isPending ? "enhancing…" : "✦ enhance with AI"}
        </button>}
        {description !== scene.description && (
          <button
            className="ghost"
            style={{ fontSize: "0.72rem" }}
            onClick={() => setDescription(scene.description)}
          >
            revert
          </button>
        )}
      </div>
      <label>Pose / framing</label>
      <input value={pose} onChange={(e) => setPose(e.target.value)} style={{ width: "100%" }} />
      <label>Visual style for this shot</label>
      <input
        value={styleOverride}
        onChange={(e) => setStyleOverride(e.target.value)}
        placeholder={project.style.anchor}
        style={{ width: "100%" }}
      />
      {scene.prompt_preview && (
        <>
          <label>{dirty ? "Saved prompt · save to refresh" : "Prompt before optional enhancement"}</label>
          <div className="prompt-preview">{scene.prompt_preview}</div>
        </>
      )}
      <label>Model &amp; options</label>
      <div className="row">
        <ModelPills kind="image" value={model} onChange={setModel} />
        <input
          type="number" min={1} max={4} value={options}
          onChange={(e) => setOptions(Number(e.target.value))}
          style={{ width: 56 }}
        />
      </div>
      {saveError && <p role="alert">{saveError}</p>}
      <div className="row" style={{ marginTop: 14 }}>
        {regen.dialog}
        <button onClick={() => regen.open(async () => {
          if (dirty) await saveChanges();
          return api.regenerateImage(prof, slug, scene.id, { model, options });
        })} disabled={regen.pending || !!models?.[model]?.preview_reason}>
          Review {options} {options === 1 ? "image" : "images"}{price != null && ` (~${formatUsd(price * options)})`}
        </button>
        {dirty && (
          <button className="ghost" onClick={() => save.mutate()} disabled={save.isPending}>
            Save without generating
          </button>
        )}
        <button className="ghost" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}

function AssetPicker({ prof, slug, sceneId, onAdd }: {
  prof: string; slug: string; sceneId: string; onAdd: () => void;
}) {
  const [roleFilter, setRoleFilter] = useState("");
  const assetsQuery = useQuery({
    queryKey: ["assets", prof, roleFilter],
    queryFn: () => api.assets(prof, undefined, roleFilter || undefined),
  });
  const assets = assetsQuery.data ?? [];

  const addFromAsset = async (aid: string) => {
    try {
      await api.refFromAsset(prof, slug, sceneId, aid);
      toastOk("Added from library");
      onAdd();
    } catch (e) {
      toastError(String(e));
    }
  };

  const roles = ["garment", "style", "background", "prop", "other"];

  return (
    <div style={{ padding: "8px 0", marginBottom: 6 }}>
      <div className="row" style={{ gap: 6, marginBottom: 8 }}>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={{ fontSize: "0.78rem" }}>
          <option value="">All roles</option>
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </div>
      {assets.length === 0 && (
        <p className="muted" style={{ fontSize: "0.78rem", margin: 0 }}>
          No assets in library. Upload assets from the profile page.
        </p>
      )}
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {assets.map((asset) => (
          <div
            key={asset.id}
            style={{ cursor: "pointer", textAlign: "center" }}
            onClick={() => addFromAsset(asset.id)}
            title={`${asset.label} — click to add`}
          >
            <img
              src={`${import.meta.env.VITE_API_BASE ?? "/api"}/profiles/${prof}/media/${asset.file}`}
              alt={asset.label}
              style={{ width: 60, height: 60, objectFit: "cover", borderRadius: 6, border: "1px solid var(--line)" }}
            />
            <div className="mono muted" style={{ fontSize: "0.62rem", maxWidth: 60, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {asset.label}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}


function SceneCard({ prof, slug, scene, project, refresh, busy, isFirst, isLast, onMove }: {
  prof: string; slug: string; scene: Scene; project: Project; refresh: () => void; busy: boolean;
  isFirst: boolean; isLast: boolean; onMove: (dir: -1 | 1) => void;
}) {
  const [refineOpen, setRefineOpen] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [comparing, setComparing] = useState(false);
  const [copiedLinks, setCopiedLinks] = useState(false);
  const decision = useDecision();
  const [refDropHighlight, setRefDropHighlight] = useState(false);
  const [showAssetPicker, setShowAssetPicker] = useState(false);
  const [editingImage, setEditingImage] = useState<number | null>(null);
  const [editPrompt, setEditPrompt] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const imgImportRef = useRef<HTMLInputElement>(null);

  const select = useMutation({
    mutationFn: (index: number) => api.select(prof, slug, scene.id, index, imageShot(index), selectionFor(index)),
    onSuccess: () => { toastOk("selected"); refresh(); },
    onError: (e) => { toastError(String(e)); refresh(); },
  });
  const importImg = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.set("active_shot", scene.active_shot ?? "");
      form.set("file", file);
      return api.importImage(prof, slug, scene.id, form);
    },
    onSuccess: () => { toastOk("image imported"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const deleteScene = useMutation({
    mutationFn: () => api.deleteScene(prof, slug, scene.id),
    onSuccess: () => { toastOk("Shot deleted"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const addRefsBulk = useMutation({
    mutationFn: (files: FileList) => {
      const form = new FormData();
      for (const f of files) form.append("files", f);
      return api.addSceneRefsBulk(prof, slug, scene.id, form);
    },
    onSuccess: () => { toastOk("refs added"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const deleteRef = useMutation({
    mutationFn: (index: number) => api.deleteSceneRef(prof, slug, scene.id, index),
    onSuccess: refresh,
    onError: (e) => toastError(String(e)),
  });
  const { data: sceneModels } = useModels();
  const upgrade = useGenerationReview(() => { toastOk("Upgrade submitted"); refresh(); setViewing(null); });
  const [sceneOverride, setSceneModel] = useState<string | null>(null);
  const sceneModel = sceneOverride ?? project.settings.image_model;
  const [request, setRequest] = useState<ImageBatch | null>(null);
  const active = scene.active_shot ?? null;
  const outstanding = scene.unresolved_images?.[active ?? ""] ?? 0;
  const completed = scene.images.filter(image => (image.meta.context?.shot_id ?? null) === active).length;
  const missing = Math.max(0, project.settings.image_options - completed - outstanding);
  function reviewImages(model: string, additional: boolean) {
    setRequest({ scene_id: scene.id, active_shot: active, model, additional });
  }

  useEffect(() => {
    if (!comparing) return;
    const handler = (e: KeyboardEvent) => {
      const n = parseInt(e.key);
      if (n >= 1 && n <= scene.images.length) select.mutate(n - 1);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [comparing, scene.images.length]);

  const completedTakes = scene.clips.filter((c) => c.status === "completed").length;
  function imageShot(index: number) {
    return scene.images[index].meta.context?.shot_id ?? null;
  }
  function selectionFor(index: number) {
    const id = imageShot(index);
    return id === (scene.active_shot ?? null)
      ? scene.selected_image : scene.shot_selections?.[id ?? ""] ?? null;
  }
  function isSelected(index: number) {
    return selectionFor(index) === index;
  }
  const viewingImage = viewing !== null ? scene.images[viewing] : null;
  const hasRefUrls = scene.refs.some((r) => r.url);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <div className="row" style={{ marginBottom: 4 }}>
            {decision.dialog}
            <b>{shotLabel(scene.id)}</b>
            {scene.character_id && <span className="pill">
              {[...project.characters, ...project.profile_characters].find(c => c.id === scene.character_id)?.name ?? "Missing character"}
            </span>}
            {!!scene.shots?.length && (
              <span className="pill">{scene.shots.length} {scene.shots.length === 1 ? "angle" : "angles"} · {scene.shots.find(s => s.id === scene.active_shot)?.name ?? "Original angle"}</span>
            )}
            <span className="pill">{scene.refs.length} refs</span>
            <span className="pill">{scene.images.length} images</span>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>{scene.description}</p>
          {scene.pose && <div className="mono muted" style={{ fontSize: "0.72rem" }}>{scene.pose}</div>}
        </div>
        <div className="row">
          <Link to={`/${prof}/p/${slug}/scenes/${scene.id}/takes`}>
            Takes ({completedTakes})
          </Link>
          <button className="ghost" onClick={() => setRefineOpen(true)}>Angles &amp; direction</button>
          {!isFirst && <button className="ghost" onClick={() => onMove(-1)} title="move up">↑</button>}
          {!isLast && <button className="ghost" onClick={() => onMove(1)} title="move down">↓</button>}
          <button
            className="ghost"
            style={{ color: "var(--danger, #c44)" }}
            onClick={() => decision.ask({ title: "Delete " + shotLabel(scene.id) + "?",
              detail: "This removes the shot and its images from the project.", accept: "Delete shot",
              destructive: true, apply: () => deleteScene.mutate() })}
          >
            ×
          </button>
        </div>
      </div>

      {/* Scene refs: pills + drop zone */}
      <div style={{ marginTop: 6 }}>
        {scene.refs.length > 0 && (
          <div className="row" style={{ gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
            {scene.refs.map((ref, i) => (
              <span
                key={i}
                className="pill"
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                {ref.file && (
                  <img
                    src={media(prof, slug, ref.file)}
                    alt=""
                    style={{ width: 18, height: 18, borderRadius: 3, objectFit: "cover" }}
                  />
                )}
                {ref.role}: {ref.label || ref.file.split("/").pop()}
                {ref.url && (
                  <a
                    href={ref.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: "0.65rem" }}
                    title={ref.url}
                  >
                    ↗
                  </a>
                )}
                <button
                  className="ghost"
                  style={{ padding: "0 3px", fontSize: "0.65rem", color: "var(--danger, var(--red, #c44))" }}
                  onClick={() => deleteRef.mutate(i)}
                >
                  ×
                </button>
              </span>
            ))}
            {hasRefUrls && (
              <button
                className="ghost"
                style={{ fontSize: "0.72rem" }}
                onClick={async () => {
                  const text = await api.sceneLinks(prof, slug, scene.id);
                  await navigator.clipboard.writeText(text);
                  setCopiedLinks(true);
                  setTimeout(() => setCopiedLinks(false), 1500);
                }}
              >
                {copiedLinks ? "copied" : "copy links"}
              </button>
            )}
            <button
              className="ghost"
              style={{ fontSize: "0.72rem" }}
              onClick={() => setShowAssetPicker(!showAssetPicker)}
            >
              {showAssetPicker ? "close library" : "from library"}
            </button>
          </div>
        )}
        {showAssetPicker && (
          <AssetPicker prof={prof} slug={slug} sceneId={scene.id} onAdd={() => { setShowAssetPicker(false); refresh(); }} />
        )}
        <div
          style={{
            padding: "8px 12px", borderRadius: 8,
            border: `1px dashed ${refDropHighlight ? "var(--gold)" : "var(--line)"}`,
            textAlign: "center", fontSize: "0.72rem", color: "var(--taupe)",
            cursor: "pointer",
          }}
          onDragOver={(e) => { e.preventDefault(); setRefDropHighlight(true); }}
          onDragLeave={() => setRefDropHighlight(false)}
          onDrop={(e) => {
            e.preventDefault();
            setRefDropHighlight(false);
            if (e.dataTransfer.files.length) addRefsBulk.mutate(e.dataTransfer.files);
          }}
          onClick={() => {
            const input = document.createElement("input");
            input.type = "file"; input.accept = "image/*"; input.multiple = true;
            input.onchange = () => { if (input.files?.length) addRefsBulk.mutate(input.files); };
            input.click();
          }}
        >
          {addRefsBulk.isPending ? "uploading…" : "drop reference images here"}
        </div>
      </div>

      <div className="row" style={{ margin: "8px 0" }}>
        <ModelPills kind="image" value={sceneModel} onChange={setSceneModel} />
        <button onClick={() => reviewImages(sceneModel, !missing)}
          disabled={busy || !sceneModels?.[sceneModel]} style={{ fontSize: "0.78rem" }}>
          {missing ? `Review ${missing} missing image${missing === 1 ? "" : "s"}` : "Request another image"}
        </button>
        {upgrade.dialog}
        {request && <ImageBatchDialog project={project} batch={request}
          onClose={() => setRequest(null)} refresh={refresh} />}
        <input ref={imgImportRef} type="file" hidden accept="image/png,image/jpeg,image/webp"
          aria-label={`Import image for ${scene.id}`} onChange={event => {
            const file = event.target.files?.[0];
            if (file) importImg.mutate(file);
            event.target.value = "";
          }} />
        <button className="ghost" disabled={busy || importImg.isPending}
          onClick={() => imgImportRef.current?.click()}>
          {importImg.isPending ? "Importing…" : "Import image"}
        </button>
        {scene.images.length > 0 && scene.images.every((img) => img.model !== "nano-banana-3") && (
          <button className="ghost" style={{ fontSize: "0.72rem" }}
            onClick={() => reviewImages("nano-banana-3", true)}
            disabled={busy || !sceneModels?.["nano-banana-3"]}>
            Review premium image
          </button>
        )}
        <span className="mono muted" style={{ fontSize: "0.68rem" }}>
          {scene.refs.length} refs · {scene.images.length} images
        </span>
      </div>

      {outstanding > 0 && <p role="status">
        {outstanding} image {outstanding === 1 ? "request has" : "requests have"} no saved result for this shot.
        Check job history before requesting more. Automatic generation counts these requests toward the image total.
      </p>}
      {scene.images.length === 0 ? (
        <p className="muted" style={{ margin: "4px 0" }}>
          {outstanding ? "You can also import an image." : "Add reference images above, then generate."}
        </p>
      ) : (() => {
        const lanes = new Map<string, { images: typeof scene.images; indices: number[] }>();
        scene.images.forEach((img, i) => {
          const gid = JSON.stringify([img.generation_id, img.model, img.prompt, img.meta.context]);
          if (!lanes.has(gid)) lanes.set(gid, { images: [], indices: [] });
          lanes.get(gid)!.images.push(img);
          lanes.get(gid)!.indices.push(i);
        });
        const laneEntries = [...lanes.entries()].reverse();
        return laneEntries.map(([gid, lane]) => (
          <div key={gid} style={{ marginBottom: 8 }}>
            {lane.images[0].meta.context?.shot_name && <strong>{lane.images[0].meta.context.shot_name}</strong>}
            <DirectionChanges changes={lane.images[0].direction_changes} />
            {laneEntries.length > 1 && (
              <div className="mono muted" style={{ fontSize: "0.65rem", marginBottom: 4 }}>
                {lane.images[0].generation_id || "initial generation"} · {lane.images[0].model}
              </div>
            )}
            {lane.images[0].meta.context && (
              <details className="generation-context">
                <summary>Generation context</summary>
                {Object.entries(lane.images[0].meta.context.layers).map(([scope, text]) => (
                  <div key={scope}><strong>{scope}</strong> · {text}</div>
                ))}
                {lane.images[0].model !== "import" && <>
                  <label>Submitted prompt</label>
                  <div className="prompt-preview">{lane.images[0].prompt}</div>
                </>}
              </details>
            )}
            <div className="gallery">
              {lane.images.map((img, j) => {
                const globalIdx = lane.indices[j];
                return (
                  <div
                    key={j}
                    className={`thumb${isSelected(globalIdx) ? " selected" : ""}${busy ? " busy" : ""}`}
                    onClick={() => setViewing(globalIdx)}
                    role="button"
                    tabIndex={0}
                    title="click to view, then select"
                  >
                    <img src={media(prof, slug, img.file)} alt={`option ${globalIdx + 1}`} loading="lazy" />
                    <div className="cap">
                      {isSelected(globalIdx) ? "✓ " : ""}opt {globalIdx + 1} · {img.model}
                      {img.enhanced_prompt && <span style={{ color: "var(--gold)", fontSize: "0.55rem" }}> ✦</span>}
                      <a
                        href={media(prof, slug, img.file)}
                        download
                        onClick={(e) => e.stopPropagation()}
                        className="ghost"
                        style={{ padding: "1px 5px", fontSize: "0.55rem", marginLeft: 2 }}
                        title="download image"
                      >↓</a>
                      <button
                        className="ghost"
                        style={{ padding: "1px 5px", fontSize: "0.55rem", marginLeft: 2 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          api.createClip(prof, slug, {
                            source_images: [img.file],
                            prompt: "",
                            model: project.settings.video_model,
                          }).then(refresh).catch((err) => toastError(String(err)));
                          toastOk("clip created");
                        }}
                      >+ clip</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ));
      })()}

      {scene.clips.length > 0 && (() => {
        const completed = scene.clips.filter((c) => c.status === "completed");
        const best = completed.find((c) => c.kept) ?? completed[completed.length - 1];
        return best ? (
          <div style={{ marginTop: 6 }}>
            <video
              controls
              preload="metadata"
              src={media(prof, slug, best.file)}
              style={{ width: 170, borderRadius: 8, border: "1px solid var(--line)" }}
            />
            <div className="mono muted" style={{ fontSize: "0.65rem" }}>
              {best.kept ? "✓ " : ""}take {best.take ?? "–"} · {best.model}
            </div>
          </div>
        ) : null;
      })()}

      {viewingImage && viewing !== null && (
        <Lightbox
          src={media(prof, slug, viewingImage.file)}
          caption={`opt ${viewing + 1} · ${viewingImage.model}`}
          onClose={() => setViewing(null)}
          actions={
            <>
              <button disabled={busy || select.isPending || viewingImage.direction_changes?.includes("removed shot")}
                onClick={() => { select.mutate(viewing); setViewing(null); }}>
                {isSelected(viewing) ? "✓ selected" : "select this"}
              </button>
              {isSelected(viewing) && (
                <button className="ghost" onClick={() => {
                  api.select(prof, slug, scene.id, null, imageShot(viewing), viewing).then(refresh).catch(e => { toastError(String(e)); refresh(); });
                  setViewing(null);
                }}>
                  deselect
                </button>
              )}
              <a href={media(prof, slug, viewingImage.file)} download className="ghost"
                 style={{ display: "inline-block", padding: "7px 14px", borderRadius: 7,
                          border: "1px solid var(--line)", textDecoration: "none" }}>
                download
              </a>
              <button className="ghost" onClick={() => {
                api.createClip(prof, slug, {
                  source_images: [viewingImage.file],
                  prompt: "",
                  model: project.settings.video_model,
                }).then(() => { toastOk("clip created"); refresh(); setViewing(null); })
                  .catch((e) => toastError(String(e)));
              }}>
                + clip
              </button>
              {viewingImage.model !== "nano-banana-3" && viewingImage.model !== "import" && !viewingImage.inpainted_from && !viewingImage.direction_changes?.includes("removed shot") && (
                <button className="ghost" disabled={upgrade.pending || !!sceneModels?.["nano-banana-3"]?.preview_reason}
                  onClick={() => upgrade.open(() => api.upgradeImage(prof, slug, scene.id, viewing, { model: "nano-banana-3" }))}>
                  Review Nano Banana 3 <CostBadge model="nano-banana-3" />
                </button>
              )}
              {sceneModels?.["flux-fill"] && <button className="ghost" onClick={() => { setEditingImage(viewing); setViewing(null); }}>
                Edit region <CostBadge model="flux-fill" />
              </button>}
              {viewingImage.upgraded_from && (
                <span className="pill gold" style={{ fontSize: "0.68rem" }}>
                  upgraded from {viewingImage.upgraded_from}
                </span>
              )}
              {viewingImage.inpainted_from && (
                <span className="pill gold" style={{ fontSize: "0.68rem" }}>
                  edited
                </span>
              )}
            </>
          }
        />
      )}

      {editingImage !== null && editingImage < scene.images.length && (
        <div>
          <MaskEditor
            imageUrl={media(prof, slug, scene.images[editingImage].file)}
            busy={editBusy}
            onCancel={() => { setEditingImage(null); setEditPrompt(""); }}
            onApply={async (maskBlob) => {
              setEditBusy(true);
              try {
                const form = new FormData();
                form.set("mask", maskBlob, "mask.png");
                form.set("prompt", editPrompt || "maintain the existing style");
                await api.inpaintImage(prof, slug, scene.id, editingImage, form);
                toastOk("Edit applied — new image added");
                setEditingImage(null);
                setEditPrompt("");
                refresh();
              } catch (e) {
                toastError(String(e));
              } finally {
                setEditBusy(false);
              }
            }}
          />
          <div style={{
            position: "fixed", bottom: 80, left: "50%", transform: "translateX(-50%)",
            zIndex: 55, width: "min(500px, 90vw)",
          }}>
            <input
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              placeholder="What should the painted area become? (e.g. white sneakers, blue background)"
              style={{ width: "100%", fontSize: "0.88rem", padding: "10px 14px" }}
              autoFocus
            />
          </div>
        </div>
      )}

      {refineOpen && (
        <RefineDialog
          prof={prof}
          slug={slug}
          scene={scene}
          project={project}
          onClose={() => setRefineOpen(false)}
          refresh={refresh}
        />
      )}
    </div>
  );
}

type ImageBatch = { refine?: { file: string; instruction: string; mask?: string }; scene_id: string; active_shot: string | null; model: string; additional: boolean; queue?: boolean; options?: number } | {
  model: string; options: number; named_shots: boolean; targets: ImageTarget[]; unit_price: number;
} | SavedImageBatch;

function UnconfirmedGeneration({ onClose }: { onClose: () => void }) {
  const dialog = useStudioDialog();
  return (
    <dialog ref={dialog} aria-labelledby="unconfirmed-title" onCancel={event => { if (event.currentTarget === event.target) onClose(); }}>
      <h2 id="unconfirmed-title">Generation status unknown</h2>
      <p role="alert">Your request may still be running, or the result may already be saved.</p>
      <p>Check your saved takes and job history before trying again.</p>
      <button style={{ minHeight: 44 }} onClick={onClose}>Back to project</button>
    </dialog>
  );
}

function useGenerationRecovery(refresh: () => void, recheck: () => void, onClose: () => void) {
  const [unconfirmed, setUnconfirmed] = useState(false);
  return {
    onError(error: Error) {
      refresh();
      // A fresh quote here could turn a lost response into a second generation.
      if (error instanceof RequestRejected) recheck();
      else setUnconfirmed(true);
    },
    notice: unconfirmed && <UnconfirmedGeneration onClose={onClose} />,
  };
}

function ImageBatchDialog({ project, batch, onClose, refresh }: {
  project: Project; batch: ImageBatch; onClose: () => void; refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { profile, slug } = project;
  const quote = useQuery({
    queryKey: ["image-batch", profile, slug, batch],
    queryFn: () => api.imageBatchEstimate(profile, slug, batch),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0,
  });
  const estimate = quote.data;
  const balance = useBatchBalance(project, estimate);
  const freePreview = estimate?.cost_usd === 0 && estimate.images > 0 &&
    estimate.models.length === 1 && estimate.models[0] === "fake-image";
  const cancel = useRef(false);
  const explicitStop = useRef(false);
  const [position, setPosition] = useState(0);
  useEffect(() => () => { cancel.current = true; }, []);
  const recovery = useGenerationRecovery(refresh, quote.refetch, onClose);
  const start = useMutation({
    retry: false,
    mutationFn: async () => {
      cancel.current = false;
      explicitStop.current = false;
      if (!estimate?.serial) return api.generateAllScenes(profile, slug, { ...batch, confirmation: estimate?.confirmation });
      let confirmation = estimate.confirmation;
      for (let options = estimate.images; options > 0; options--) {
        setPosition(estimate.images - options + 1);
        const rest = "regenerate" in batch ? { ...batch, regenerate: batch.regenerate.slice(-options) } : { ...batch, options };
        const result = await api.generateAllScenes(profile, slug, { ...rest, confirmation });
        if (explicitStop.current && result.queue_id) {
          await api.cancelImageQueue(profile, slug, result.queue_id);
          break;
        }
        if (!result.next_confirmation) return result;
        if (cancel.current) break;
        confirmation = result.next_confirmation;
      }
      return { note: "Queue stopped. Completed images are saved." };
    },
    onSuccess: data => { toastOk(data.note ?? "Image generation started"); refresh(); onClose(); },
    onError: recovery.onError,
  });
  const queued = estimate?.serial && start.isPending;
  useEffect(() => {
    const el = dialog.current;
    if (!queued) el?.showModal();
    return () => el?.close();
  }, [queued]);
  if (recovery.notice) return recovery.notice;
  if (queued) return (
    <div className="generation-queue">
      <span role="status">{position ? `Generating image ${position} of ${estimate.images}…` : "Stopping after this image…"}</span>
      <progress value={position ? position - 1 : undefined} max={estimate.images} aria-label="Images saved" />
      <button className="ghost" disabled={!position || position === estimate.images}
        onClick={() => { explicitStop.current = true; cancel.current = true; setPosition(0); }}>Stop remaining requests</button>
    </div>
  );
  return (
    <dialog className="generation-review" ref={dialog} aria-labelledby="batch-title" onCancel={event => {
      if (start.isPending) event.preventDefault();
      else onClose();
    }}>
      <h2 id="batch-title">{"scene_id" in batch ? "Review images" : "Review image batch"}</h2>
      <div className="review-body">
      {quote.isFetching ? <p role="status">Checking the batch…</p> : quote.error ? (
        <p role="alert">{quote.error.message}</p>
      ) : estimate && <>
        <p>{estimate.images} {estimate.images === 1 ? "image" : "images"} with {estimate.models.map(reviewName).join(" or ")}.
          Existing images and selections stay in place.</p>
        {estimate.models.includes("fake-image") && <p>These sample landscapes show different layouts. They won’t depict your subject.</p>}
        {estimate.serial && <p>
          Each image saves separately. If you close this tab, you can review and resume the batch when you return.
          {" "}Stopping cancels unsent requests.{estimate.cost_usd > 0 && " The current image may still be billed."}
        </p>}
        {"refine" in batch && batch.refine && (batch.refine.mask ? <>
          <RegionMask source={media(profile, slug, batch.refine.file)} mask={batch.refine.mask} />
          <p>Region edit · Inverted colors show the area sent for editing. The original stays in place.</p>
          <p>{batch.refine.instruction}</p>
        </> : <p>Full image refinement uses the selected frame as its only reference. The original stays in place.</p>)}
        {!estimate.images && <p>There are no missing images. Check the board for outstanding requests.</p>}
        {estimate.rows.some(row => row.unresolved > 0) && <p role="alert">
          Earlier image requests may still finish or incur charges. Check job history before paying for more.
        </p>}
        {estimate.enhancement && <p>
          {estimate.enhancement.provider} ({estimate.enhancement.model}) will expand the base prompts before generation.
          {estimate.enhancement.provider !== "ollama" && " Text estimates are included."}
        </p>}
        {estimate.rows.map((row, index) => (
          <ReviewPrompt key={index} expand={"scene_id" in batch} prompt={row.prompt}
            title={[shotLabel(row.scene), row.shot, row.images + (row.images === 1 ? " image" : " images")].filter(Boolean).join(" · ")}
            references={row.references} omitted={row.omitted_references} />
        ))}
        {estimate.rows.some(row => row.omitted_references.length > 0) && <p>
          The model’s reference limit excludes some files. Expand each entry to review the included references.
        </p>}
        {estimate.serial && !freePreview && <p>Each image has its own reservation. The amount below covers the full batch.</p>}
        {!!estimate.text_usd && <p>Includes {formatUsd(estimate.text_usd)} for prompt enhancement.</p>}
        {estimate.budget_usd > 0 && <p>Project remaining {formatUsd(Math.max(0, estimate.budget_usd - estimate.spent_usd))}</p>}
        {balance.details}
        {project.beta_media && estimate.cost_usd > 0 && <BetaMediaNotice models={estimate.models} />}
      </>}
      {start.error && <p role="alert">{start.error.message}
        {estimate?.serial && " Check saved takes and history before starting another batch."}
        {estimate?.serial && estimate.cost_usd > 0 && " Earlier requests may have been billed."}</p>}
      </div>
      <div className="review-controls">
        {!quote.error && !quote.isFetching && !!estimate?.images && <ReviewCost amount={estimate.cost_usd}
          planned={estimate.planned_usd} free={freePreview}
          reservation={!!(estimate.serial || project.beta_media || estimate.planned_usd != null)} />}
        <button disabled={!estimate?.images || balance.blocked || !!quote.error || quote.isFetching || start.isPending}
          onClick={() => start.mutate()}>{start.isPending ? "Starting…" : estimate?.images === 1 ? "Generate image" : "Generate images"}</button>
        <button className="ghost" disabled={start.isPending} onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

type VideoBatch = { cid: string; action: "generate" | "upgrade"; model?: string; compare_from?: string } | { pending: true; queue_id?: string } | {
  pending: false; model: string; seconds: number; named_shots: boolean; targets: ClipTarget[]; unit_price: number;
};

function clipLabel(clip: ProjectClip) {
  const label = typeof clip.meta?.source_name === "string" ? clip.meta.source_name : clip.model;
  return typeof clip.meta?.camera === "string" ? label + " · " + clip.meta.camera : label;
}

function LocalCameraNote() {
  return <p className="muted">For local camera clips, Ollama reads the motion prompt on the Studio server.
    FFmpeg moves the camera over the image. Subjects stay still.</p>;
}

function VideoBatchDialog({ project, batch, onClose, refresh }: {
  project: Project; batch: VideoBatch; onClose: () => void; refresh: () => void;
}) {
  const dialog = useStudioDialog();
  const { profile, slug } = project;
  const single = "cid" in batch;
  const upgrade = single && batch.action === "upgrade";
  const quote = useQuery({
    queryKey: ["video-batch", profile, slug, batch],
    queryFn: () => api.videoBatchEstimate(profile, slug, batch, batch),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0,
  });
  const estimate = quote.data;
  const shared = useQuery({
    queryKey: ["beta-budget", project.spent_usd, project.job?.status],
    queryFn: api.betaBudget, enabled: !!project.beta_media, retry: false, refetchInterval: 30000,
  });
  const planned = estimate?.rows.reduce((sum, row) => sum + (row.planned_usd ?? row.unit_usd), 0);
  const freePreview = estimate?.cost_usd === 0 && estimate.rows.length > 0 &&
    estimate.rows.every(row => row.models.length === 1 && row.models[0] === "fake-video");
  const blocked = !!project.beta_media && !!estimate?.cost_usd && (shared.isError || !shared.data ||
    shared.data.unavailable || shared.data.remaining < estimate.cost_usd);
  const pause = useRef(false);
  const [position, setPosition] = useState(0);
  const [pausing, setPausing] = useState(false);
  useEffect(() => () => { pause.current = true; }, []);
  const [previews, setPreviews] = useState<Record<string, "ready" | "error">>({});
  const frameKey = (path: string) => estimate?.confirmation + ":" + path;
  const required = estimate?.rows.flatMap(row => row.source && row.settings.frame_role !== "skipped"
    ? [row.source, ...(row.settings.end_frame ? [row.settings.end_frame] : [])] : []) ?? [];
  const waiting = required.some(path => previews[frameKey(path)] !== "ready");
  const missing = required.some(path => previews[frameKey(path)] === "error");
  function preview(path: string, label: string, aspect?: string) {
    return <ReviewFrame key={frameKey(path) + label} src={media(profile, slug, path)} label={label} aspect={aspect}
      onStatus={state => setPreviews(all => ({...all, [frameKey(path)]: state}))} />;
  }
  const recovery = useGenerationRecovery(refresh, quote.refetch, onClose);
  const start = useMutation({
    retry: false,
    mutationFn: async () => {
      pause.current = false;
      setPausing(false);
      if (!estimate) throw new Error("Review the current price before generating.");
      let route = batch;
      let confirmation = estimate.confirmation;
      for (let i = 1; i <= estimate.rows.length; i++) {
        setPosition(i);
        const result = await api.startVideoBatch(profile, slug, route, { ...route, confirmation });
        if (!result.next_confirmation || !result.queue_id) return result;
        if (pause.current) break;
        route = { pending: true, queue_id: result.queue_id };
        confirmation = result.next_confirmation;
      }
      return { note: "Clip queue paused. Review remaining clips when ready." };
    },
    onSuccess: data => { toastOk(data.note ?? "Video generation started"); refresh(); onClose(); },
    onError: recovery.onError,
  });
  if (recovery.notice) return recovery.notice;
  return (
    <dialog className="generation-review" ref={dialog} aria-labelledby="video-title" onCancel={event => {
      if (start.isPending) event.preventDefault();
      else onClose();
    }}>
      <h2 id="video-title">{upgrade && batch.compare_from ? "Review model comparison" :
        upgrade ? "Review clip upgrade" : single ? "Review clip" : "Review video batch"}</h2>
      <div className="review-body">
      {quote.isFetching ? <p role="status">Checking the batch…</p> : quote.error ? (
        <p role="alert">{quote.error.message}</p>
      ) : estimate && <>
        {!estimate.rows.length && <p>No clips are waiting for generation.</p>}
        {estimate.rows.some(row => row.models.includes("local-camera")) && <LocalCameraNote />}
        {estimate.rows.map(row => (
          <div key={row.clip_id} className="clip-review-row">
            <b>{[row.scene_id && shotLabel(row.scene_id), row.shot, row.clip_id].filter(Boolean).join(" · ")}</b>
            <div>{row.seconds}s · {row.models.map(reviewName).join(" or ")}{!freePreview && <> · {row.planned_usd != null &&
              <>Est. {formatUsd(row.planned_usd)} · Max </>}{formatUsd(row.unit_usd)}</>}</div>
            <div>{[row.settings.aspect, row.settings.resolution, row.settings.quality].filter(Boolean).join(" · ")}</div>
            {row.source && row.settings.frame_role !== "skipped" && <>
              {row.settings.frame_role === "reference" ? preview(row.source, "Visual reference")
                : preview(row.source, "Start frame", row.settings.aspect)}
              {row.settings.end_frame && preview(row.settings.end_frame, "Ending frame", row.settings.aspect)}
            </>}
            {row.settings.preview_move && <p>Camera move · {row.settings.preview_move} over {row.source
              ? "your selected frame" : "a sample landscape"}. The subject stays still.</p>}
            {!row.source && !row.settings.preview_move && <p>Text to video · no frame will be sent.</p>}
            {row.source && !row.settings.preview_move && !row.settings.end_frame && <p>{row.settings.frame_role === "skipped" ? "This model skips the selected frame." :
              row.settings.frame_role === "reference" ? "Sent as a visual reference. The first frame may differ." :
              "Sent as the starting frame."} No separate image references will be sent.</p>}
            {row.settings.end_frame && <p>The model receives both frames in this order.</p>}
            {row.settings.generate_audio != null && <p>Generated audio · {row.settings.generate_audio ? "On" : "Off"}</p>}
            {row.extra_sources && <p>The end image won’t be sent.</p>}
            {row.original && <p>This creates a separate version. {row.original} stays in place.</p>}
            {row.previous_attempt && <p role="alert">The previous request may still finish or incur a charge.
              Check job history before paying for another generation.</p>}
            <ReviewPrompt title="Motion prompt" prompt={row.prompt} expand={single} />
          </div>
        ))}
        {estimate.priced_at != null && <div>Prices checked {new Date(estimate.priced_at * 1000).toLocaleString()}</div>}
        {estimate.budget_usd > 0 && <div>Project remaining {formatUsd(Math.max(0, estimate.budget_usd - estimate.spent_usd))}</div>}
        {estimate.profile_remaining != null && <div>Profile remaining {formatUsd(estimate.profile_remaining)}</div>}
        {project.beta_media && shared.data && !shared.isError && !shared.data.unavailable &&
          <div>Shared beta remaining {formatUsd(shared.data.remaining)}</div>}
        {blocked && <p role="alert">{shared.isFetching ? "Checking the shared budget…" :
          "Insufficient verified beta credit. Check the balance before generating."}</p>}
      </>}
      {project.beta_media && estimate && estimate.cost_usd > 0 && <BetaMediaNotice models={estimate.rows.flatMap(row => row.models)} />}
      {missing ? <p role="alert">A frame could not load. Cancel and choose an available image.</p> :
        waiting && <p role="status">Loading frame previews…</p>}
      {estimate?.serial && <p>Clips run one at a time. Closing this tab pauses the queue after the current request.</p>}
      {start.error && <p role="alert">{start.error.message}</p>}
      </div>
      <div className="review-controls">
        {!quote.error && !quote.isFetching && !!estimate?.rows.length &&
          <ReviewCost amount={estimate.cost_usd} planned={planned} free={freePreview} reservation={!!project.beta_media} />}
        {estimate?.serial && start.isPending ? <>
          <span role="status">Generating clip {position} of {estimate.rows.length}</span>
          <button className="ghost" style={{ minHeight: 44 }} disabled={pausing} onClick={() => {
            pause.current = true;
            setPausing(true);
          }}>{pausing ? "Pausing…" : "Pause after this clip"}</button>
        </> : <>
          <button disabled={blocked || waiting || !estimate?.rows.length || !!quote.error || quote.isFetching || start.isPending}
            onClick={() => start.mutate()}>{start.isPending ? "Starting…" : single ? "Generate clip" : "Generate clips"}</button>
          <button className="ghost" disabled={start.isPending} onClick={onClose}>Cancel</button>
        </>}
      </div>
    </dialog>
  );
}

function ProductionDialog({ project, onClose, refresh }: {
  project: Project; onClose: () => void; refresh: () => void;
}) {
  const dialog = useStudioDialog();
  const { profile, slug } = project;
  const quote = useQuery({
    queryKey: ["production", profile, slug],
    queryFn: () => api.productionEstimate(profile, slug),
    retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, gcTime: 0,
  });
  const plan = quote.data;
  const balance = useBatchBalance(project, plan);
  const recovery = useGenerationRecovery(refresh, quote.refetch, onClose);
  const start = useMutation({
    mutationFn: () => api.produce(profile, slug, { confirmation: plan?.confirmation }),
    onSuccess: data => { toastOk(data.note ?? "Production started"); refresh(); onClose(); },
    onError: recovery.onError,
  });
  const changes = plan && (plan.images || plan.clips || plan.rows.some(row => row.auto_select));
  if (recovery.notice) return recovery.notice;
  return (
    <dialog ref={dialog} aria-labelledby="production-title" onCancel={event => {
      if (start.isPending) event.preventDefault();
      else onClose();
    }}>
      <h2 id="production-title">Review production</h2>
      {quote.isFetching ? <p role="status">Checking selections and prices…</p> : quote.error ? (
        <p role="alert">{quote.error.message}</p>
      ) : plan && <>
        {!changes && <p>No new requests are needed. Review existing clips and job history.</p>}
        {plan.images > 0 && <p>{plan.images} new {plan.images === 1 ? "image" : "images"} with {plan.image.models.map(reviewName).join(" or ")}
          {" "}at {formatUsd(plan.image.unit_usd)} each.</p>}
        {plan.images > 0 && plan.image.enhancement && <p>
          {plan.image.enhancement.provider} ({plan.image.enhancement.model}) will expand the base prompts.
          {plan.image.enhancement.provider !== "ollama" && " Text estimates are included."}
        </p>}
        {plan.clips > 0 && <p>{plan.clips} new {plan.clips === 1 ? "clip" : "clips"} of {plan.seconds} seconds
          {" "}with {plan.video.models.map(reviewName).join(" or ")} at {formatUsd(plan.video.unit_usd)} each.</p>}
        {plan.clips > 0 && plan.video.models.includes("local-camera") && <LocalCameraNote />}
        {plan.rows.map(row => {
          const image = plan.image.rows.find(item => item.scene === row.scene_id);
          return <div key={row.scene_id} style={{ display: "flex", gap: 12, marginBottom: 16, overflowWrap: "anywhere" }}>
            {row.source && <img alt={`Starting image for ${shotLabel(row.scene_id)}`} src={media(profile, slug, row.source)}
              style={{ width: 76, height: 92, objectFit: "contain", background: "#08090c", borderRadius: 6 }} />}
            <div style={{ minWidth: 0 }}>
              <b>{[shotLabel(row.scene_id), row.shot].filter(Boolean).join(" · ")}</b>
              {row.unresolved > 0 && <p>{row.unresolved} outstanding image {row.unresolved === 1 ? "request" : "requests"}.
                Check job history for results and charges.</p>}
              {!row.source && !row.auto_select ? <div>Skip this shot until an image is available.</div> : <>
                <div>{!row.source ? "Select the first new image" : row.auto_select ? "Select the first existing image" : "Keep the selected image"}</div>
                <div>{row.generate ? "Generate a clip" : "Skip video generation. A clip or draft already exists."}</div>
              </>}
              {image && <details>
                <summary>{image.images} new {image.images === 1 ? "image" : "images"} · base prompt</summary>
                <p style={{ whiteSpace: "pre-wrap" }}>{image.prompt}</p>
                {!!image.references.length && <p>References included — {image.references.join(", ")}</p>}
                {!!image.omitted_references.length && <p>Skipped — {image.omitted_references.join(", ")}</p>}
              </details>}
              {row.generate && <details><summary>Motion prompt</summary>
                <p style={{ whiteSpace: "pre-wrap" }}>{row.prompt}</p>
              </details>}
            </div>
          </div>;
        })}
        <b>{project.beta_media ? "Maximum reservation" : "Estimated total"} {formatUsd(plan.cost_usd)}</b>
        {!!plan.image.text_usd && <p>Includes {formatUsd(plan.image.text_usd)} for prompt enhancement.</p>}
        {plan.image.budget_usd > 0 && <p>Project remaining {formatUsd(Math.max(0, plan.image.budget_usd - plan.image.spent_usd))}</p>}
        {balance.details}
        {project.beta_media && plan.cost_usd > 0 && <BetaMediaNotice models={[...(plan.images ? plan.image.models : []), ...(plan.clips ? plan.video.models : [])]} />}
      </>}
      {start.error && <p role="alert">{start.error.message}</p>}
      <div className="row" style={{ marginTop: 16 }}>
        <button disabled={!changes || balance.blocked || !!quote.error || quote.isFetching || start.isPending}
          onClick={() => start.mutate()}>{start.isPending ? "Starting…" : "Start production"}</button>
        <button className="ghost" disabled={start.isPending} onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

function DirectorDialog({ project, character, onClose, refresh }: {
  project: Project; character?: string; onClose: () => void; refresh: () => void;
}) {
  const dialog = useStudioDialog();
  const [count, setCount] = useState(8);
  const { profile, slug, settings } = project;
  const { data: models } = useModels();
  const plan = {
    num_scenes: count, seconds: models?.[settings.video_model]?.default_seconds ?? 5, image_model: settings.image_model,
    video_model: settings.video_model, character_id: character || undefined,
  };
  const quote = useQuery({
    queryKey: ["director-estimate", profile, slug, plan, project.concept, settings.image_options],
    enabled: !!models,
    queryFn: () => api.directorEstimate(profile, slug, plan),
    retry: false,
  });
  const estimate = quote.data;
  const balance = useBatchBalance(project, estimate);
  const recovery = useGenerationRecovery(refresh, quote.refetch, onClose);
  const start = useMutation({
    mutationFn: () => api.direct(profile, slug, { ...plan, confirmation: estimate?.confirmation }),
    onSuccess: () => { toastOk("Director started"); refresh(); onClose(); },
    onError: recovery.onError,
  });
  if (recovery.notice) return recovery.notice;
  return (
    <dialog ref={dialog} aria-labelledby="director-title" onCancel={event => {
      if (start.isPending) event.preventDefault();
      else onClose();
    }}>
      <h2 id="director-title">Review AI Director</h2>
      <label htmlFor="director-count">Shots</label>
      <select id="director-count" value={count} disabled={start.isPending}
        onChange={event => { start.reset(); setCount(Number(event.target.value)); }}>
        {Array.from({ length: 20 }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
      </select>
      {quote.isFetching ? <p role="status">Checking estimate…</p> : quote.error ? (
        <p role="alert">{quote.error.message}</p>
      ) : estimate && <>
        <details>
          <summary>Brief and direction sent to the planner</summary>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{estimate.brief}</p>
          {estimate.style && <p>Visual style — {estimate.style}</p>}
          {estimate.character && <p>Character — {estimate.character}</p>}
        </details>
        {estimate.references.length > 0 && <p style={{ overflowWrap: "anywhere" }}>
          Each image request includes {estimate.references.length} reference{estimate.references.length === 1 ? "" : "s"}
          {" "}({estimate.references.join(", ")}).
        </p>}
        {estimate.omitted_references.length > 0 && <p style={{ overflowWrap: "anywhere" }}>
          The selected model will skip {estimate.omitted_references.join(", ")} because of its reference limit.
        </p>}
        <p>Generate up to {estimate.images} images with {estimate.image.models.map(reviewName).join(" or ")}.
          Use the first image in each shot for up to {estimate.clips} clips of {estimate.seconds} seconds
          each with {estimate.video.models.map(reviewName).join(" or ")}.</p>
        {estimate.video.models.includes("local-camera") && <LocalCameraNote />}
        <b>{project.beta_media ? "Budget reservation" : "Estimated total"} {formatUsd(estimate.cost_usd)}</b>
        {!!estimate.text_usd && <p>Includes {formatUsd(estimate.text_usd)} for text generation.</p>}
        {estimate.budget_usd > 0 && <p>Project remaining {formatUsd(Math.max(0, estimate.budget_usd - estimate.spent_usd))}</p>}
        {balance.details}
        {project.beta_media && estimate.cost_usd > 0 && <BetaMediaNotice models={[...(estimate.images ? estimate.image.models : []), ...(estimate.clips ? estimate.video.models : [])]} />}
        <p className="muted">Includes the higher price when a fallback is available.
          {estimate.text_provider === "ollama" ? (
            <> Planning runs on the Studio server with Ollama ({estimate.planner}). Media providers may still receive prompts and charge for generation.</>
          ) : (
            <> Planning via {estimate.text_provider === "openrouter" ? "OpenRouter" : "Together AI"} with {estimate.planner} (up to two requests){estimate.auto_enhance ? " and prompt enhancement" : ""} is included in this estimate.</>
          )} Actual provider prices may vary.</p>
      </>}
      {start.error && <p role="alert">{start.error.message}</p>}
      <div className="row">
        <button disabled={!estimate || balance.blocked || !!quote.error || quote.isFetching || start.isPending}
          onClick={() => start.mutate()}>{start.isPending ? "Starting…" : "Plan and generate"}</button>
        <button className="ghost" disabled={start.isPending} onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

function DuplicateDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const dialog = useStudioDialog();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [includeMedia, setIncludeMedia] = useState(false);
  const duplicate = useMutation({
    mutationFn: (name: string) => api.duplicateProject(project.profile, project.slug, {
      name, include_media: includeMedia,
    }),
    onSuccess: (copy) => {
      for (const key of ["dashboard", "profiles", "projects", "stats"]) {
        client.invalidateQueries({ queryKey: [key] });
      }
      onClose();
      navigate(`/${copy.profile}/p/${copy.slug}`);
    },
  });
  return (
    <dialog ref={dialog} aria-labelledby="copy-title" onCancel={event => {
      if (duplicate.isPending) event.preventDefault();
      else onClose();
    }}>
      <form onSubmit={event => {
        event.preventDefault();
        duplicate.mutate(String(new FormData(event.currentTarget).get("name")).trim());
      }}>
        <h2 id="copy-title">Duplicate project</h2>
        <label htmlFor="copy-name">Project name</label>
        <input id="copy-name" name="name" autoFocus required maxLength={100} style={{ width: "100%" }}
          defaultValue={`${project.name.slice(0, 95)} copy`} />
        <p>Copy shots, angles, direction and project references. Shared profile resources stay linked.</p>
        <label>
          <input type="checkbox" checked={includeMedia} onChange={e => setIncludeMedia(e.target.checked)} />
          {" "}Include takes, audio and sequence edits
        </label>
        <p className="muted">
          {includeMedia ? "This uses additional storage. Render the copy to export it." : "The copy starts without generated media."}
          {" "}Jobs and previous spending stay with the original.
        </p>
        {duplicate.error && <p role="alert">{duplicate.error.message}</p>}
        <div className="row">
          <button disabled={duplicate.isPending}>{duplicate.isPending ? "Copying…" : "Create copy"}</button>
          <button type="button" className="ghost" disabled={duplicate.isPending} onClick={onClose}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}

export default function ProjectBoard() {
  const { prof = "", slug = "" } = useParams();
  const { data: project, isLoading, error } = useProject(prof, slug);
  const refresh = useInvalidateProject(prof, slug);
  const navigate = useNavigate();
  const [imageModel, setImageModel] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);
  const [addingScene, setAddingScene] = useState(false);
  const [savingScene, setSavingScene] = useState(false);
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab");
  const activeTab = tab === "clips" ? tab : "scenes";
  const setActiveTab = (next: string) => {
    const query = new URLSearchParams(params);
    query.set("tab", next);
    setParams(query, { replace: true });
  };
  const footageInput = useRef<HTMLInputElement>(null);
  const importFootage = useMutation({
    mutationFn: (file: File) => api.importFootage(prof, slug, file),
    onSuccess: async () => {
      await refresh();
      setActiveTab("sequence");
      toastOk("Footage added to the end of the sequence");
    },
    onError: error => toastError(String(error)),
  });
  const [directionScene, setDirectionScene] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sceneCharacter, setSceneCharacter] = useState("");
  const [promptLibOpen, setPromptLibOpen] = useState(false);
  const { data: profileDoc } = useQuery({
    queryKey: ["profile", prof],
    queryFn: () => api.profile(prof),
    enabled: !!prof,
    staleTime: 60000,
  });
  const [consistencyScore, setConsistencyScore] = useState<{score: number; outliers: {scene_id: string; similarity: number}[]} | null>(null);
  const [scoringBusy, setScoringBusy] = useState(false);
  const [brainstormResults, setBrainstormResults] = useState<string[] | null>(null);
  const [planScene, setPlanScene] = useState("");
  const [planCount, setPlanCount] = useState(3);
  const [shotListResults, setShotListResults] = useState<ShotListItem[] | null>(null);
  const [clipCount, setClipCount] = useState(2);
  const [creatingClip, setCreatingClip] = useState(false);
  const [clipStartImage, setClipStartImage] = useState("");
  const [clipPrompt, setClipPrompt] = useState("");
  const [editingDraft, setEditingDraft] = useState<ProjectClip | null>(null);
  const [clipModel, setClipModel] = useState("");
  const [requestedSeconds, setClipSeconds] = useState(5);
  const [clipShotType, setClipShotType] = useState("");
  const { data: models } = useModels();
  const { data: shotTypes } = useQuery({ queryKey: ["shot-types"], queryFn: api.shotTypes, staleTime: Infinity });

  const cancelClips = useMutation({
    mutationFn: (id: string) => api.cancelClipQueue(prof, slug, id),
    retry: false,
    onSuccess: () => { toastOk("Queue canceled. Unsent clips are saved as drafts."); refresh(); },
    onError: error => { toastError(error.message); refresh(); },
  });
  const [videoBatch, setVideoBatch] = useState<VideoBatch | null>(null);
  const [imageBatch, setImageBatch] = useState<ImageBatch | null>(null);
  const queue = useQuery({
    queryKey: ["image-queue", prof, slug, project?.job?.id, project?.job?.status],
    queryFn: () => api.imageQueue(prof, slug),
    enabled: !!project && !imageBatch && project.job?.status !== "running",
    staleTime: 0, gcTime: 0, retry: false,
  });
  const discard = useMutation({
    mutationFn: (id: string) => api.cancelImageQueue(prof, slug, id),
    onSuccess: () => queue.refetch(),
    onError: e => toastError(e.message),
  });
  const remainingBatch = queue.data?.remaining;
  const addRef = useMutation({
    mutationFn: (form: FormData) => api.addProjectRef(prof, slug, form),
    onSuccess: () => { toastOk("reference added"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const addScene = useMutation({
    mutationFn: (body: { description: string; pose?: string; character_id?: string }) =>
      api.addScene(prof, slug, body),
    onSuccess: () => { setAddingScene(false); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const runExport = useMutation({
    mutationFn: () => api.export(prof, slug),
    onSuccess: (result) => { setExported(result.dir); toastOk("exported"); },
    onError: (e) => toastError(String(e)),
  });
  const runStitch = useMutation({
    mutationFn: () => api.stitch(prof, slug),
    onSuccess: () => { toastOk("stitching started"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const queryClient = useQueryClient();
  const deleteProject = useMutation({
    mutationFn: () => api.deleteProject(prof, slug),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stats", prof] });
      queryClient.invalidateQueries({ queryKey: ["projects", prof] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      navigate(prof.startsWith("_personal-") ? "/app" : `/${prof}`);
    },
    onError: (e) => toastError(String(e)),
  });
  const [producing, setProducing] = useState(false);
  const [directing, setDirecting] = useState(false);
  const decision = useDecision();
  const [duplicating, setDuplicating] = useState(false);
  const saveAsTemplate = useMutation({
    mutationFn: (name: string) => api.saveAsTemplate(prof, slug, name),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["templates", prof] });
      queryClient.invalidateQueries({ queryKey: ["personal-templates"] });
      toastOk(`Saved template "${r.name}" (${r.scenes} shots)`);
    },
    onError: (e) => toastError(String(e)),
  });
  const brainstorm = useMutation({
    mutationFn: () => api.brainstorm(prof, slug, { count: 6 }),
    onSuccess: (data) => setBrainstormResults(data.descriptions),
    onError: (e) => toastError(String(e)),
  });
  const acceptBrainstorm = useMutation({
    mutationFn: (descriptions: string[]) =>
      api.addScenesBulk(prof, slug, { descriptions, character_id: defaultChar || undefined }),
    onSuccess: () => { setBrainstormResults(null); toastOk("Shots added"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const shotList = useMutation({
    mutationFn: () => api.generateShotList(prof, slug, {
      scene_id: planScene || undefined, num_scenes: planCount,
      character_id: planScene ? undefined : defaultChar || undefined,
    }),
    retry: false,
    onSuccess: (data) => setShotListResults(data.shots),
    onError: (e) => toastError(String(e)),
  });
  const applyShotList = useMutation({
    mutationFn: (shots: ShotListItem[]) =>
      api.applyShotList(prof, slug, {
        shots, revision: shotList.data?.revision, scene_id: planScene || undefined,
        character_id: planScene ? undefined : defaultChar || undefined,
      }),
    onSuccess: async () => {
      await refresh();
      setShotListResults(null);
      toastOk(planScene ? "Angles added to " + shotLabel(planScene) : "Shots added to the project");
    },
    onError: (e) => toastError(String(e)),
  });
  const selectAll = useMutation({
    mutationFn: () => api.selectAll(prof, slug),
    onSuccess: (r) => { toastOk(`auto-selected ${r.selected} shots`); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const takesAll = useMutation({
    mutationFn: () => api.generateTakesAll(prof, slug, {
      model: project?.settings.video_model,
      count: project?.settings.video_model === "local-camera" ? 1 : clipCount,
    }),
    onSuccess: () => { toastOk("generating images for all shots"); refresh(); },
    onError: (e) => toastError(String(e)),
  });

  if (isLoading) return <SkeletonProjectBoard />;
  if (!project) return <p className="muted">{String(error ?? "not found")}</p>;
  const proj = project;
  const busy = !!imageBatch || proj.job?.status === "running" || importFootage.isPending;
  const keptCount = proj.scenes.flatMap((s) => s.clips).filter((c) => c.kept).length;
  const allClipsReady = proj.scenes.length > 0 &&
    proj.scenes.every((s) => s.clips.some((c) => c.status === "completed"));
  const allChars = [...proj.characters, ...proj.profile_characters];
  const defaultChar = allChars.find((c) => c.main)?.id ?? allChars[0]?.id ?? "";
  const selectedCount = proj.scenes.filter((s) => s.selected_image !== null).length;
  const unselectedWithImages = proj.scenes.filter((s) => s.selected_image === null && s.images.length > 0).length;
  const imgModelKey = imageModel ?? proj.settings.image_model;
  const imgPrice = models?.[imgModelKey]?.estimates[5] ?? 0;
  const activeTargets = missingImages(proj, false);
  const shotTargets = missingImages(proj, true);
  const hasShots = proj.scenes.some(s => s.shots?.length);
  function batchButton(named: boolean, targets: ImageTarget[]) {
    if (!targets.length) return null;
    const count = targets.reduce((sum, target) => sum + target[2], 0);
    const estimate = (count * imgPrice).toFixed(2);
    const label = named ? "Fill missing angle images" : hasShots ? "Fill active angles" : "Generate all shots";
    return (
      <button disabled={busy || !models?.[imgModelKey]}
        onClick={() => setImageBatch({
          model: imgModelKey, options: proj.settings.image_options,
          named_shots: named, targets, unit_price: imgPrice,
        })}>
        {label} · {count} (~${estimate})
      </button>
    );
  }
  const vidSeconds = models?.[proj.settings.video_model]?.default_seconds ?? 5;
  const vidPrice = models?.[proj.settings.video_model]?.estimates[vidSeconds] ?? 0;
  function videoBatchButton(named: boolean, targets: ClipTarget[] = []) {
    if (!targets.length) return null;
    const estimate = (targets.length * vidPrice).toFixed(2);
    const label = named ? "Generate selected shots" : hasShots ? "Generate active selections" : "Generate scene clips";
    const model = proj.settings.video_model;
    return (
      <button disabled={busy || !!queueId || !models?.[model]}
        onClick={() => setVideoBatch({
          pending: false, model, seconds: vidSeconds, named_shots: named, targets, unit_price: vidPrice,
        })}>
        {label} · {targets.length} (~${estimate})
      </button>
    );
  }
  const clipInfo = models?.[clipModel || proj.settings.video_model];
  const clipRates = clipInfo?.estimates;
  const clipSeconds = clipRates?.[requestedSeconds] === undefined ? clipInfo?.default_seconds ?? 5 : requestedSeconds;
  const pending = proj.clips.filter(c => c.status === "pending" && !c.meta.attempt);
  const queued = pending.filter(c => typeof c.meta.video_queue === "string");
  const queueId = queued[0]?.meta.video_queue;
  const savedClips = queueId ? proj.clips.filter(c => c.meta.video_queue === queueId && c.status === "completed").length : 0;
  const checkClips = queueId && proj.clips.some(c => c.meta.video_queue === queueId &&
    (c.status === "failed" || (c.status === "pending" && c.meta.attempt)));
  const clipQueue = !videoBatch && typeof queueId === "string" && (
    <div className="generation-queue" style={{ flexWrap: "wrap", gap: 8 }}>
      <span>{savedClips} {savedClips === 1 ? "clip" : "clips"} saved · {queued.length} unsent
        {checkClips ? " · Check job history for earlier requests." : ""}
      </span>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        <button style={{ minHeight: 44 }} disabled={busy || cancelClips.isPending}
          onClick={() => setVideoBatch({ pending: true, queue_id: queueId })}>Review remaining clips</button>
        <button className="ghost" style={{ minHeight: 44 }} disabled={busy || cancelClips.isPending}
          onClick={() => cancelClips.mutate(queueId)}>Cancel queue</button>
      </div>
    </div>
  );
  const ratesFor = (model: string) => {
    const info = models?.[model || proj.settings.video_model];
    return info?.kind === "video" ? info.estimates : undefined;
  };
  const needsModel = (clip: ProjectClip) => (clip.model || proj.settings.video_model) !== "auto"
    && ratesFor(clip.model)?.[clip.seconds] === undefined;
  const pendingRates = pending.map(c => ratesFor(c.model)?.[c.seconds]);
  const pendingTotal = pendingRates.every(rate => rate !== undefined)
    ? pendingRates.reduce((sum, rate) => sum + rate, 0) : undefined;
  const takesCost = selectedCount * clipCount * vidPrice;
  if (!tab || tab === "sequence") {
    return <>
      {imageBatch && <ImageBatchDialog project={proj} batch={imageBatch} onClose={() => setImageBatch(null)} refresh={refresh} />}
      {clipQueue}
      {!imageBatch && queue.data && remainingBatch && <div className="generation-queue saved-queue">
        <span>{queue.data.items.filter(i => i.state === "completed").length} of {queue.data.items.length} images saved
          {" · "}{reviewName(remainingBatch.model)}
          {queue.data.items.some(i => ["uncertain", "interrupted"].includes(i.state)) && " · Check job history for the interrupted image."}
        </span>
        <button disabled={discard.isPending || queue.isFetching || busy} onClick={() => setImageBatch(remainingBatch)}>
          Review remaining {queue.data.items.filter(i => i.state === "queued" || i.state === "failed").length}
        </button>
        <button className="ghost" disabled={discard.isPending || queue.isFetching || busy}
          onClick={() => discard.mutate(queue.data!.id)}>Cancel remaining</button>
      </div>}
      {queue.isError && !imageBatch && <div className="generation-queue" role="alert">
        Could not check unfinished images. <button onClick={() => queue.refetch()}>Retry</button>
      </div>}
      <ShotWorkspace reviewingImages={!!imageBatch} key={prof + "/" + slug} project={proj} profile={profileDoc} refresh={refresh}
        openSettings={() => setSettingsOpen(true)}
        reviewImage={setImageBatch}
        reviewVideo={(cid, compare) => setVideoBatch(compare ? { cid, action: "upgrade", ...compare } : { cid, action: "generate" })}
        openDirection={setDirectionScene}
        editing={tab === "sequence"}>
        <div className="section-line sequence-tools"><h1>Sequence</h1>
          <button className="ghost" disabled={busy}
            title="Import an editing copy of an MP4 or MOV up to 200 MB; keep your camera master separately."
            onClick={() => footageInput.current?.click()}>Import footage</button>
          <input hidden aria-label="Import footage file" ref={footageInput} type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov" disabled={busy}
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (file.size > 200 * 1024 * 1024) return toastError("Choose a video up to 200 MB.");
              importFootage.mutate(file);
            }} />
          <Link to="?tab=clips">Clip library</Link>
        </div>
        <SequenceTab allowSuggestions={!!profileDoc?.has_keys && !!profileDoc.can_generate}
          prof={prof} slug={slug} project={proj} refresh={refresh} busy={busy} />
      </ShotWorkspace>
      {proj.scenes.filter(scene => scene.id === directionScene).map(scene =>
        <RefineDialog key={scene.id} prof={prof} slug={slug} scene={scene} project={proj}
          refresh={refresh} onClose={() => setDirectionScene(null)} />)}
      {settingsOpen && <SettingsDialog owner={!!profileDoc?.owned} prof={prof} slug={slug} project={proj} onClose={() => setSettingsOpen(false)} refresh={refresh} />}
      {videoBatch && <VideoBatchDialog project={proj} batch={videoBatch} onClose={() => setVideoBatch(null)} refresh={refresh} />}
    </>;
  }

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        {decision.dialog}
        <h1>{proj.name}</h1>
        {profileDoc?.owned === false && <span className="pill">
          {profileDoc.can_generate ? "Shared · Provider use allowed" : "Shared · Editing and export only"}
        </span>}
        <div className="row">
          <button className="ghost" onClick={() => setSettingsOpen(true)}>settings</button>
          <button className="ghost" onClick={() => decision.ask({
            title: "Save project as a template?",
            detail: (prof.startsWith("_personal-") ? "Only you can use this template." : "Everyone with profile access can use this template.") +
              " It includes the brief, style, format, shots, angles and direction. Media, notes and jobs stay here.",
            field: {label: "Template name", initial: proj.name}, accept: "Save template",
            apply: name => saveAsTemplate.mutate(name),
          })}>Save as template</button>
          <button className="ghost" disabled={busy} onClick={() => setDuplicating(true)}>duplicate</button>
          {duplicating && <DuplicateDialog project={proj} onClose={() => setDuplicating(false)} />}
          <button className="ghost" onClick={() => api.backupProject(prof, slug).then(() => toastOk("Backup downloaded")).catch(e => toastError(String(e)))}>backup zip</button>
          <button
            className="ghost"
            style={{ color: "var(--red, #c44)" }}
            onClick={() => {
              decision.ask({title: "Delete " + proj.name + "?", detail: "All files in this project will be removed. This cannot be undone.",
                accept: "Delete project", destructive: true, apply: () => deleteProject.mutate()});
            }}
          >
            delete project
          </button>
        </div>
      </div>
      <p className="muted">
        {proj.concept && <>{proj.concept} · </>}
        {proj.style.anchor && <span className="mono">{proj.style.anchor} · </span>}
        <span className="mono" style={{ color: "var(--gold)" }}>{formatUsd(proj.spent_usd)} used or reserved{proj.budget_usd > 0 ? ` · $${(proj.budget_usd - proj.spent_usd).toFixed(4)} remaining` : ""}
          {!!proj.profile_budget_usd && ` · $${(proj.profile_budget_usd - (proj.profile_spent_usd ?? 0)).toFixed(4)} shared remaining`}</span>
        {consistencyScore && (() => {
          const s = consistencyScore.score;
          const color = s > 0.8 ? "var(--green, #4a4)" : s > 0.6 ? "var(--gold, #daa520)" : "var(--danger, #c44)";
          return (
            <> · <span className="pill" style={{ background: color, color: "#fff", fontSize: "0.72rem" }}>
              consistency {(s * 100).toFixed(0)}%
            </span>
            {consistencyScore.outliers.length > 0 && (
              <span className="muted" style={{ fontSize: "0.72rem" }}>
                {" "}({consistencyScore.outliers.length} outlier{consistencyScore.outliers.length !== 1 ? "s" : ""})
              </span>
            )}
            </>
          );
        })()}
      </p>
      <div className="row" style={{ marginBottom: 8, gap: 8 }}>
        {proj.scenes.filter(s => s.selected_image != null).length >= 2 && (
          <button
            className="ghost"
            style={{ fontSize: "0.78rem" }}
            disabled={scoringBusy}
            onClick={async () => {
              setScoringBusy(true);
              try {
                const result = await api.scoreConsistency(prof, slug);
                setConsistencyScore(result);
                toastOk(`Consistency: ${(result.score * 100).toFixed(0)}%`);
              } catch (e) {
                toastError(String(e));
              } finally {
                setScoringBusy(false);
              }
            }}
          >
            {scoringBusy ? "Scoring..." : "Check consistency"}
          </button>
        )}
      </div>
      <JobBanner job={proj.job} />

      {profileDoc && !profileDoc.has_keys && (
        <div className="card" style={{ borderColor: "var(--danger)", padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <b style={{ color: "var(--danger)" }}>
              {profileDoc.text_provider === "ollama" ? "Local model unavailable" :
                profileDoc.text_provider === "openrouter" ? "OpenRouter key missing" : "Together AI key missing"}
            </b>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.82rem" }}>
              Check your text provider in Settings to use AI Director and prompt enhancement.
            </p>
          </div>
          <Link to={`/${prof}/settings`} style={{ flexShrink: 0 }}>
            <button>Go to Settings</button>
          </Link>
        </div>
      )}

      {proj.concept && proj.scenes.length === 0 && proj.clips.every(clip => clip.meta?.imported) && (
        <div style={{
          display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10,
          padding: "10px 14px", borderRadius: 8,
          background: "var(--bg-raised, #2a2520)",
          border: "1px solid var(--gold-dim, #665c3a)",
          marginBottom: 12,
        }}>
          <button
            style={{ fontWeight: 600, fontSize: "0.9rem" }}
            disabled={busy}
            onClick={() => setDirecting(true)}
          >
            AI Director
          </button>
          {directing && <DirectorDialog project={proj} character={defaultChar}
            refresh={refresh} onClose={() => setDirecting(false)} />}
          <button className="ghost" disabled={busy || addScene.isPending}
            onClick={() => addScene.mutate({ description: proj.concept })}>
            Use brief as first shot
          </button>
          <span className="mono muted" style={{ fontSize: "0.72rem" }}>
            AI plans shots, generates images &amp; clips from your concept
          </span>
        </div>
      )}

      {proj.scenes.length > 0 && <div className="row" style={{ marginBottom: 12 }}>
        <button disabled={busy} onClick={() => setProducing(true)}>Review production</button>
        <span className="muted">Fill missing images and create clips for active shots.</span>
        {producing && <ProductionDialog project={proj} onClose={() => setProducing(false)} refresh={refresh} />}
      </div>}

      {(proj.notes || null) && (
        <div className="mono muted" style={{ fontSize: "0.75rem", margin: "6px 0", whiteSpace: "pre-wrap" }}>
          {proj.notes}
        </div>
      )}
      <textarea
        className="mono"
        placeholder="project notes — context, decisions, ideas..."
        defaultValue={proj.notes}
        rows={2}
        style={{ width: "100%", fontSize: "0.75rem", resize: "vertical", marginBottom: 8 }}
        onBlur={(e) => {
          const v = e.target.value;
          if (v !== proj.notes) api.patchProject(prof, slug, { notes: v }).then(refresh);
        }}
      />

      {settingsOpen && (
        <SettingsDialog owner={!!profileDoc?.owned}
          prof={prof}
          slug={slug}
          project={proj}
          onClose={() => setSettingsOpen(false)}
          refresh={refresh}
        />
      )}

      <div className="tab-bar" style={{ flexWrap: "wrap" }}>
        <button
          className={activeTab === "scenes" ? "active" : ""}
          onClick={() => setActiveTab("scenes")}
        >
          Shots ({proj.scenes.length})
        </button>
        <button
          className={activeTab === "clips" ? "active" : ""}
          onClick={() => setActiveTab("clips")}
        >
          Clips ({proj.clips.length})
        </button>
        <button
          onClick={() => setActiveTab("sequence")}
        >
          Sequence ({proj.sequence.length})
        </button>
        <input type="file" hidden aria-label="Import footage file" ref={footageInput}
          accept="video/mp4,video/quicktime,.mp4,.mov" disabled={busy}
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (file.size > 200 * 1024 * 1024) return toastError("Choose a video up to 200 MB.");
            importFootage.mutate(file);
          }} />
        <button style={{ marginLeft: "auto" }} disabled={busy}
          title="Append an editing copy of an MP4 or MOV (up to 200 MB); keep your camera master separately."
          onClick={() => footageInput.current?.click()}>
          {importFootage.isPending ? "Processing footage…" : "+ Import footage"}
        </button>
      </div>

      {activeTab === "scenes" && <>

      <div className="row" style={{ marginBottom: 10 }}>
        <button className="ghost" onClick={() => setAddingScene(true)}>+ shot</button>
        {proj.concept && (
          <button className="ghost" onClick={() => brainstorm.mutate()} disabled={busy || brainstorm.isPending}>
            {brainstorm.isPending ? "thinking…" : "brainstorm"}
          </button>
        )}

        {batchButton(false, activeTargets)}
        {batchButton(true, shotTargets)}
        {imageBatch && <ImageBatchDialog project={proj} batch={imageBatch}
          onClose={() => setImageBatch(null)} refresh={refresh} />}
        <button className="ghost" onClick={() => setPromptLibOpen(!promptLibOpen)}>
          {promptLibOpen ? "close prompts" : "prompt library"}
        </button>
      </div>

      {promptLibOpen && (
        <PromptLibrary prof={prof} />
      )}

      {brainstormResults && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>Brainstormed shots</b>
            <button className="ghost" onClick={() => setBrainstormResults(null)}>dismiss</button>
          </div>
          <p className="muted">Edit or remove shots before adding. Click a shot to edit it.</p>
          {brainstormResults.map((desc, i) => (
            <div key={i} className="row" style={{ marginBottom: 6 }}>
              <input
                value={desc}
                onChange={(e) => {
                  const next = [...brainstormResults];
                  next[i] = e.target.value;
                  setBrainstormResults(next);
                }}
                style={{ flex: 1 }}
              />
              <button
                className="ghost"
                style={{ color: "var(--red, #c44)" }}
                onClick={() => setBrainstormResults(brainstormResults.filter((_, j) => j !== i))}
              >
                ×
              </button>
            </div>
          ))}
          <div className="row" style={{ marginTop: 10 }}>
            <button
              onClick={() => acceptBrainstorm.mutate(brainstormResults.filter((d) => d.trim()))}
              disabled={acceptBrainstorm.isPending}
            >
              add {brainstormResults.filter((d) => d.trim()).length} shots
            </button>
            <button className="ghost" onClick={() => setBrainstormResults(null)}>cancel</button>
          </div>
        </div>
      )}

      {(proj.concept || proj.scenes.length > 0) && (
        <div className="card">
          <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
            <label>Plan shots for{" "}
              <select aria-label="Shot destination" style={{ maxWidth: "min(320px, 65vw)" }}
                value={planScene} disabled={shotList.isPending || !!shotListResults}
                onChange={e => setPlanScene(e.target.value)}>
                <option value="" disabled={!proj.concept}>New shots</option>
                {proj.scenes.map(scene => (
                  <option key={scene.id} value={scene.id}>{shotLabel(scene.id)} · {scene.description.slice(0, 50)}</option>
                ))}
              </select>
            </label>
            <label>Shots{" "}
              <select aria-label="Number of shots" value={planCount}
                disabled={shotList.isPending || !!shotListResults}
                onChange={e => setPlanCount(Number(e.target.value))}>
                {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </label>
            <button className="ghost" onClick={() => shotList.mutate()}
              disabled={busy || shotList.isPending || !!shotListResults ||
                (planScene ? !proj.scenes.some(s => s.id === planScene) : !proj.concept)}>
              {shotList.isPending ? "Planning…" : "Plan shots"}
            </button>
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            {profileDoc?.text_provider === "ollama" ? "Uses your local model." :
              "Your text provider may charge for up to two requests."} Review the plan before adding shots. No images or clips are generated.
          </div>
        </div>
      )}

      {shotListResults && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>Shot list ({shotListResults.length} shots)</b>
            <button className="ghost" disabled={applyShotList.isPending} onClick={() => setShotListResults(null)}>dismiss</button>
          </div>
          <p className="muted">{planScene
            ? `Add these angles to ${shotLabel(planScene)} with its shared direction. Existing selections stay in place.`
            : "Each shot has its own framing and composition."}</p>
          <fieldset disabled={applyShotList.isPending} style={{ border: 0, padding: 0, minWidth: 0 }}>
          {shotListResults.map((shot, i) => (
            <div key={i} className="card" style={{ marginBottom: 8, padding: "8px 12px" }}>
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 4 }}>
                <div className="row" style={{ gap: 6, alignItems: "center" }}>
                  <span style={{
                    fontSize: 11, fontWeight: 600, textTransform: "uppercase",
                    padding: "1px 6px", borderRadius: 4,
                    background: "var(--surface, #333)", color: "var(--fg, #eee)",
                  }}>
                    {shot.shot_type}
                  </span>
                  {i > 0 && (
                    <button className="ghost" style={{ fontSize: 11, padding: "0 4px" }}
                      onClick={() => {
                        const next = [...shotListResults];
                        [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        setShotListResults(next);
                      }}>↑</button>
                  )}
                  {i < shotListResults.length - 1 && (
                    <button className="ghost" style={{ fontSize: 11, padding: "0 4px" }}
                      onClick={() => {
                        const next = [...shotListResults];
                        [next[i], next[i + 1]] = [next[i + 1], next[i]];
                        setShotListResults(next);
                      }}>↓</button>
                  )}
                </div>
                <button
                  className="ghost"
                  style={{ color: "var(--red, #c44)" }}
                  onClick={() => setShotListResults(shotListResults.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
              <input
                aria-label={`Shot ${i + 1} description`}
                value={shot.description}
                onChange={(e) => {
                  const next = [...shotListResults];
                  next[i] = { ...next[i], description: e.target.value };
                  setShotListResults(next);
                }}
                style={{ width: "100%", marginBottom: 4 }}
                placeholder="Description"
              />
              <div className="row" style={{ gap: 8 }}>
                <input
                  aria-label={`Shot ${i + 1} composition`}
                  value={shot.composition}
                  onChange={(e) => {
                    const next = [...shotListResults];
                    next[i] = { ...next[i], composition: e.target.value };
                    setShotListResults(next);
                  }}
                  style={{ flex: 1 }}
                  placeholder="Composition"
                />
                <select
                  aria-label={`Shot ${i + 1} type`}
                  value={shot.shot_type}
                  onChange={(e) => {
                    const next = [...shotListResults];
                    next[i] = { ...next[i], shot_type: e.target.value };
                    setShotListResults(next);
                  }}
                  style={{ width: 120 }}
                >
                  {["hero", "detail", "transition", "broll", "wide", "overhead"].map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            </div>
          ))}
          <div className="row" style={{ marginTop: 10 }}>
            <button
              onClick={() => applyShotList.mutate(shotListResults)}
              disabled={busy || !shotListResults.length || shotListResults.some(s => !s.description.trim())}
            >
              {planScene ? "Add angles to " + shotLabel(planScene) : "Create shots"}
            </button>
            <button className="ghost" onClick={() => setShotListResults(null)}>cancel</button>
          </div>
          </fieldset>
        </div>
      )}

      {addingScene && (() => {
        const allImages = proj.scenes.flatMap((s) =>
          s.images.map((img) => ({ file: img.file, scene: s.id, model: img.model }))
        );
        return (
          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const description = String(data.get("description") ?? "").trim();
              if (!description || busy || savingScene) return;
              const files = (e.currentTarget.querySelector('input[type="file"]') as HTMLInputElement)?.files;
              const checked = e.currentTarget.querySelectorAll<HTMLInputElement>('input[name="existing_ref"]:checked');
              setSavingScene(true);
              let created = false;
              try {
                const scene = await api.addScene(prof, slug, {
                  description,
                  pose: String(data.get("pose") ?? "") || undefined,
                  character_id: sceneCharacter || undefined,
                }) as { id: string };
                created = true;
                if (files?.length) {
                  const refForm = new FormData();
                  refForm.set("role", String(data.get("reference_role") ?? "other"));
                  for (const f of files) refForm.append("files", f);
                  await api.addSceneRefsBulk(prof, slug, scene.id, refForm);
                }
                for (const cb of checked) {
                  const refForm = new FormData();
                  refForm.set("role", "style");
                  refForm.set("label", "from " + cb.dataset.scene);
                  const resp = await fetch(media(prof, slug, cb.value));
                  const blob = await resp.blob();
                  refForm.set("file", blob, cb.value.split("/").pop() || "ref.png");
                  await api.addSceneRef(prof, slug, scene.id, refForm);
                }
              } catch (err) {
                toastError(created ? "Shot saved. Check its references before adding more. " + String(err) : String(err));
              } finally {
                if (created) {
                  setAddingScene(false);
                  await refresh();
                }
                setSavingScene(false);
              }
            }}
          >
            <label>Shot description</label>
            <input name="description" required style={{ width: "100%" }}
                   placeholder="A train crosses a bridge at sunrise" />
            <label>Pose / framing (optional)</label>
            <input name="pose" style={{ width: "100%" }}
                   placeholder="Wide shot from the riverbank" />
            {allChars.length > 0 && (
              <>
                <label>Character</label>
                <CharacterPicker characters={allChars} value={sceneCharacter} onChange={setSceneCharacter} />
              </>
            )}
            <label htmlFor="reference-role">Reference type</label>
            <select id="reference-role" name="reference_role">
              <option value="other">General</option>
              <option value="style">Style</option>
              <option value="background">Background</option>
              <option value="prop">Prop</option>
              <option value="garment">Garment</option>
            </select>
            <label>Upload new reference images</label>
            <input type="file" accept="image/*" multiple className="mono" style={{ width: "100%" }} />

            {allImages.length > 0 && (
              <>
                <label>Or use generated images from this project</label>
                <div className="gallery" style={{ maxHeight: 200, overflowY: "auto" }}>
                  {allImages.map((img, i) => (
                    <label key={i} style={{ cursor: "pointer", position: "relative" }}>
                      <input type="checkbox" name="existing_ref" value={img.file}
                             data-scene={img.scene}
                             style={{ position: "absolute", top: 4, left: 4, zIndex: 1 }} />
                      <img src={media(prof, slug, img.file)}
                           alt={`${img.scene} ${img.model}`}
                           style={{ width: 80, borderRadius: 6, border: "1px solid var(--line)" }}
                           loading="lazy" />
                    </label>
                  ))}
                </div>
              </>
            )}
            <div className="row" style={{ marginTop: 10 }}>
              <button type="submit" disabled={busy || savingScene}>{savingScene ? "Saving…" : "Add shot"}</button>
              {busy && <span className="muted">You can save this shot when the current job finishes.</span>}
              <button type="button" className="ghost" disabled={savingScene} onClick={() => setAddingScene(false)}>cancel</button>
            </div>
          </form>
        );
      })()}

      {allChars.length > 0 && (
        <p className="muted mono" style={{ marginTop: 10 }}>
          characters: {allChars.map((c) =>
            `${c.main ? "★ " : ""}${c.name} (${c.id}, ${c.reference_images.length} refs)`
          ).join(" · ")}
        </p>
      )}

      {proj.refs.length > 0 && (
        <div className="row" style={{ marginTop: 6, gap: 8, flexWrap: "wrap" }}>
          <span className="mono muted" style={{ fontSize: "0.72rem" }}>refs:</span>
          {proj.refs.map((r, i) => (
            <span key={i} className="pill" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              {r.role}: {r.label || r.file.split("/").pop()}
              <button
                className="ghost"
                style={{ padding: "0 3px", fontSize: "0.65rem", color: "var(--danger)" }}
                onClick={() => api.deleteProjectRef(prof, slug, i).then(refresh)}
              >×</button>
            </span>
          ))}
        </div>
      )}

      {proj.scenes.length === 0 && (
        <div className="card" style={{ borderColor: "var(--gold-dim)", marginTop: 14 }}>
          <b>Getting started</b>
          <p className="muted" style={{ margin: "4px 0" }}>
            1. Click <b>+ shot</b> and describe a visual moment &nbsp; 2. Drop reference images onto the shot card &nbsp;
            3. Click <b>Generate</b> — images appear automatically
          </p>
        </div>
      )}

      <h2>Shots</h2>
      {proj.scenes.length === 0 && (
        <EmptyState
          title="Add your first shot"
          description="Describe a shot, add references and generate your first images."
          action="+ shot"
          onAction={() => setAddingScene(true)}
        />
      )}
      {proj.scenes.map((scene, idx) => (
        <SceneCard
          key={scene.id}
          prof={prof}
          slug={slug}
          scene={scene}
          project={proj}
          refresh={refresh}
          busy={!!busy}
          isFirst={idx === 0}
          isLast={idx === proj.scenes.length - 1}
          onMove={(dir) => {
            const previous = proj.scenes.map((s) => s.id);
            const ids = [...previous];
            const j = idx + dir;
            [ids[idx], ids[j]] = [ids[j], ids[idx]];
            api.reorderScenes(prof, slug, ids, previous).then(refresh).catch((e) => {
              toastError(String(e));
              refresh();
            });
          }}
        />
      ))}

      </>}

      {activeTab === "clips" && <>
      {clipQueue}
      {editingDraft && <DraftModelDialog project={proj} clip={editingDraft}
        onClose={() => setEditingDraft(null)} refresh={refresh} />}
      <div className="row" style={{ marginBottom: 10 }}>
        <button className="ghost" onClick={() => setCreatingClip(true)}>+ clip</button>
        {videoBatch && <VideoBatchDialog project={proj} batch={videoBatch}
          onClose={() => setVideoBatch(null)} refresh={refresh} />}
        <button className="ghost" onClick={() => setVideoBatch({ pending: true })}
          disabled={busy || !!queueId || pending.length === 0 || !models || pending.some(needsModel)}>
          Generate {pending.length} pending{pending.length > 0 && pendingTotal !== undefined && ` (~$${pendingTotal.toFixed(3)})`}
        </button>
        {videoBatchButton(false, proj.clip_targets)}
        {videoBatchButton(true, proj.shot_clip_targets)}
      </div>

      {creatingClip && (() => {
        const allImages = proj.scenes.flatMap((s) =>
          s.images.map((img) => ({ file: img.file, scene: s.id }))
        );
        return (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Create clip</h3>
            <label>Start image (required)</label>
            <div className="gallery" style={{ maxHeight: 160, overflowY: "auto" }}>
              {allImages.map((img, i) => (
                <div key={i}
                  className={`thumb${clipStartImage === img.file ? " selected" : ""}`}
                  style={{ width: 80, cursor: "pointer" }}
                  onClick={() => setClipStartImage(img.file)}>
                  <img src={media(prof, slug, img.file)} alt={img.scene} loading="lazy" />
                  <div className="cap">{shotLabel(img.scene)}</div>
                </div>
              ))}
            </div>
            <label>Motion prompt</label>
            <input value={clipPrompt} onChange={(e) => setClipPrompt(e.target.value)}
                   placeholder="e.g. gentle sway, slow turn, walk forward"
                   style={{ width: "100%" }} />
            <label>Shot type</label>
            <select value={clipShotType} onChange={(e) => setClipShotType(e.target.value)}
                    style={{ marginBottom: 6 }}>
              <option value="">none</option>
              {Object.entries(shotTypes ?? {}).map(([key, st]) => (
                <option key={key} value={key}>{st.label}</option>
              ))}
            </select>
            {clipShotType && shotTypes?.[clipShotType] && (
              <span className="muted" style={{ fontSize: "0.72rem" }}>
                {shotTypes[clipShotType].description}
              </span>
            )}
            <label>Video model</label>
            <div className="row">
              <ModelPills kind="video" duration={clipSeconds} value={clipModel || proj.settings.video_model} onChange={key => {
                setClipModel(key);
                if (models?.[key]?.estimates[clipSeconds] === undefined) setClipSeconds(models?.[key]?.default_seconds ?? 5);
              }} />
              {(clipModel || proj.settings.video_model) === "auto" && clipShotType && shotTypes?.[clipShotType] && (
                <span className="mono muted" style={{ fontSize: "0.68rem" }}>
                  → {shotTypes[clipShotType].recommended_video}
                </span>
              )}
              <label style={{ margin: 0 }}>Length</label>
              <select aria-label="Clip length" value={clipSeconds} onChange={e => setClipSeconds(Number(e.target.value))}>
                {Object.keys(clipRates ?? {}).map(seconds =>
                  <option key={seconds} value={seconds}>{seconds}s</option>)}
              </select>
              {clipRates?.[clipSeconds] !== undefined && (
                <span className="mono muted" style={{ fontSize: "0.72rem" }}>
                  ~${clipRates[clipSeconds].toFixed(3)}
                </span>
              )}
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button disabled={!clipStartImage || clipRates?.[clipSeconds] === undefined} onClick={() => {
                const sources = [clipStartImage];
                api.createClip(prof, slug, {
                  source_images: sources,
                  prompt: clipPrompt,
                  model: clipModel || proj.settings.video_model,
                  seconds: clipSeconds,
                  shot_type: clipShotType || undefined,
                }).then(() => {
                  setCreatingClip(false);
                  setClipStartImage("");
                  setClipPrompt("");
                  setClipModel("");
                  setClipSeconds(5);
                  setClipShotType("");
                  refresh();
                }).catch((e) => toastError(String(e)));
              }}>create clip</button>
              <button className="ghost" onClick={() => setCreatingClip(false)}>cancel</button>
            </div>
          </div>
        );
      })()}

      {proj.clips.length === 0 && !creatingClip && (
        <p className="muted">No clips yet — click "+ clip" or use the "+ clip" button on shot images.</p>
      )}
      {proj.clips.map((clip) => (
        <div key={clip.id} className="card">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row" style={{ marginBottom: 6 }}>
                <b>{clip.id}</b>
                {clip.context?.shot_name && <span className="pill">{clip.context.shot_name}</span>}
                <DirectionChanges changes={clip.direction_changes} />
                {clip.shot_type && shotTypes?.[clip.shot_type] && (
                  <span className="pill" style={{
                    borderColor: shotTypes[clip.shot_type].color,
                    color: shotTypes[clip.shot_type].color,
                  }}>{shotTypes[clip.shot_type].label}</span>
                )}
                <span className="pill">{clipLabel(clip)}</span>
                <span className="pill">{clip.duration_s?.toFixed(2) ?? clip.seconds}s</span>
                {clip.source_images.length > 1 && <span className="pill gold">Only the first image is used</span>}
                {clip.status === "pending" && <span className="pill">{clip.meta.attempt ? "Previously started" : "pending"}</span>}
                {typeof clip.meta.refined_from === "string" && <span className="pill">Version of {clip.meta.refined_from}</span>}
                {clip.status === "pending" && !clip.meta.attempt && models && (
                  <>
                    {needsModel(clip) && <span role="alert">
                      {ratesFor(clip.model) ? "Choose a supported duration." : "Choose an available video model."}
                    </span>}
                    <button className="ghost" disabled={busy} onClick={() => setEditingDraft(clip)}>
                      Edit model and duration
                    </button>
                  </>
                )}
                {clip.status === "failed" && <span className="pill" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>failed</span>}
                {clip.kept && <span className="pill gold">✓ kept</span>}
                {clip.upgraded_from && (
                  <span className="pill gold" style={{ fontSize: "0.65rem" }}>↑ from {clip.upgraded_from}</span>
                )}
                {clip.file && (
                  <span className="mono muted" style={{ fontSize: "0.72rem" }}>{resultCost(clip.meta.cost_usd, clip.meta.reserved_usd)}</span>
                )}
              </div>

              {!!clip.meta.attempt && !busy && <p>Check job history for a result before starting another version.
                Refine creates a separate draft and keeps this request available for recovery.</p>}
              {clip.status === "pending" && !clip.meta.attempt ? (
                <input
                  className="mono"
                  defaultValue={clip.prompt}
                  placeholder="motion prompt (e.g. gentle sway, slow turn)"
                  style={{ width: "100%", fontSize: "0.8rem", marginBottom: 6 }}
                  onBlur={(e) => {
                    if (e.target.value !== clip.prompt)
                      api.patchClip(prof, slug, clip.id, { prompt: e.target.value }).then(refresh).catch(e => toastError(String(e)));
                  }}
                />
              ) : clip.prompt ? (
                <p className="muted" style={{ margin: "0 0 6px", fontSize: "0.85rem" }}>{clip.prompt}</p>
              ) : null}

              {clip.status === "failed" && clip.error && (
                <p className="muted" style={{ color: "var(--danger)", fontSize: "0.78rem", margin: "0 0 6px" }}>{clip.error}</p>
              )}

              {clip.source_images.length > 0 && (
                <div className="row" style={{ gap: 6, marginBottom: 6 }}>
                  <span className="mono muted" style={{ fontSize: "0.68rem" }}>source:</span>
                  {clip.source_images.map((src, i) => (
                    <img key={i} src={media(prof, slug, src)} alt=""
                         style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 4, border: "1px solid var(--line)" }} />
                  ))}
                </div>
              )}

              <div className="row">
                <select
                  className="mono"
                  style={{ fontSize: "0.68rem", padding: "3px 6px", width: "auto" }}
                  disabled={busy || !!clip.meta.attempt}
                  value={clip.shot_type || ""}
                  onChange={(e) => api.patchClip(prof, slug, clip.id, { shot_type: e.target.value }).then(refresh).catch((err) => toastError(String(err)))}
                >
                  <option value="">type…</option>
                  {Object.entries(shotTypes ?? {}).map(([key, st]) => (
                    <option key={key} value={key}>{st.label}</option>
                  ))}
                </select>
                {clip.status === "completed" && (
                  <>
                    <button
                      className={clip.kept ? "btn" : "ghost"}
                      onClick={() => api.keepClip(prof, slug, clip.id, !clip.kept).then(refresh).catch((e) => toastError(String(e)))}
                    >
                      {clip.kept ? "✓ kept" : "keep"}
                    </button>
                    <a href={media(prof, slug, clip.file)} download className="ghost"
                       style={{ padding: "7px 14px", borderRadius: 7, border: "1px solid var(--line)", textDecoration: "none" }}>
                      download
                    </a>
                  </>
                )}
                {!clip.meta?.take_source && !clip.meta?.imported && (clip.status === "completed" || clip.status === "failed" || !!clip.meta.attempt) && (
                  <button className="ghost" disabled={busy}
                    onClick={() => api.refineClip(prof, slug, clip.id)
                      .then(draft => { toastOk(`Created ${draft.id} from ${clip.id}`); refresh(); })
                      .catch(e => toastError(String(e)))}>
                    Refine in new draft
                  </button>
                )}
                {!clip.meta?.take_source && !clip.meta?.imported && clip.status === "completed" && clip.model !== "seedance-2.5" && (
                  <button className="ghost"
                    disabled={busy}
                    onClick={() => setVideoBatch({ cid: clip.id, action: "upgrade", model: "seedance-2.5" })}>
                    ↑ upgrade
                  </button>
                )}
                {clip.status === "pending" && !clip.meta.attempt && (
                  <button onClick={() => setVideoBatch({ cid: clip.id, action: "generate" })}
                    disabled={busy || !models || needsModel(clip)}>
                    generate {ratesFor(clip.model)?.[clip.seconds] !== undefined &&
                      `(~$${ratesFor(clip.model)?.[clip.seconds].toFixed(3)})`}
                  </button>
                )}
                <button className="ghost" style={{ color: "var(--danger)" }}
                  aria-label={`Delete ${clip.id}`} disabled={busy}
                  onClick={() => {
                    const uses = proj.sequence.filter(id => id === clip.id).length;
                    const message = uses ? `Delete ${clip.id} and remove ${uses} use${uses === 1 ? "" : "s"} from the sequence?` :
                      `Delete ${clip.id}?`;
                    decision.ask({title: message, detail: "This cannot be undone.", accept: "Delete clip", destructive: true,
                      apply: () => api.deleteClip(prof, slug, clip.id, uses)
                        .then(refresh).catch(error => { toastError(String(error)); refresh(); })});
                  }}>
                  ×
                </button>
              </div>
            </div>

            {clip.status === "completed" && clip.file && (
              <video controls preload="metadata" src={media(prof, slug, clip.file)}
                     style={{ width: 240, borderRadius: 8, marginLeft: 16,
                              border: clip.kept ? "2px solid var(--gold)" : "1px solid var(--line)" }} />
            )}
          </div>
          {clip.status === "completed" && (
            <ClipAudioSection prof={prof} slug={slug} clip={clip} refresh={refresh} />
          )}
        </div>
      ))}
      </>}

      {/* Persistent cost bar */}
      <div style={{
        position: "fixed", bottom: 0, left: 0, right: 0,
        background: "rgba(10, 10, 15, 0.8)",
        backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
        borderTop: "1px solid var(--glass-border)",
        padding: "8px 24px",
        zIndex: 15,
        display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "6px 24px",
        maxHeight: "22vh", overflowY: "auto", overflowWrap: "anywhere",
        fontSize: "0.76rem",
      }}>
        <span className="mono" style={{ color: "var(--gold)" }}>
          ${(proj.confirmed_usd ?? 0).toFixed(4)} confirmed · ${Math.max(0, proj.spent_usd - (proj.confirmed_usd ?? 0) - (proj.unresolved_usd ?? 0)).toFixed(4)} estimated
        </span>
        {!!proj.unresolved_usd && (
          <div className="muted">
            {formatUsd(proj.unresolved_usd)} reserved pending verification
          </div>
        )}
        {proj.pending_text?.map(row => (
          <div key={row.attempt}>
            {row.model} · {new Date(row.created_at).toLocaleString()} · {formatUsd(row.usd)} reserved
            {profileDoc?.owned && (proj.private_beta ?
              <button className="ghost" disabled={!!busy} onClick={() =>
                api.confirmTextCharge(prof, slug, row.attempt).then(refresh).catch(e => toastError(String(e)))
              }>Check shared charge</button> :
              <button className="ghost" disabled={!!busy} onClick={() => {
                decision.ask({
                  title: "Record a text charge", detail: "Check your provider’s activity first. Enter 0 only if there was no charge.",
                  field: { label: "Actual cost in USD" }, accept: "Record charge",
                  apply: value => {
                    const amount = Number(value);
                    if (!Number.isFinite(amount) || amount < 0) return toastError("Enter a nonnegative amount.");
                    api.confirmTextCharge(prof, slug, row.attempt, amount).then(refresh).catch(e => toastError(String(e)));
                  },
                });
              }}>Record charge</button>)}
          </div>
        ))}
        {!!proj.prior_cost_usd && (
          <span className="mono muted">
            Includes ${proj.prior_cost_usd.toFixed(2)} from earlier work
          </span>
        )}
        {proj.budget_usd > 0 && (
          <span className="mono muted">
            ${(proj.budget_usd - proj.spent_usd).toFixed(2)} remaining
          </span>
        )}
        <span className="mono muted">
          {proj.scenes.length} shots · {proj.clips.filter(c => c.status === "completed").length} clips · {proj.clips.filter(c => c.kept).length} kept
        </span>
      </div>
    </>
  );
}

function ClipAudioSection({ prof, slug, clip, refresh }: {
  prof: string; slug: string; clip: { id: string; audio_file?: string; audio_type?: string; original_video?: string }; refresh: () => void;
}) {
  const [audioType, setAudioType] = useState(clip.audio_type || "ambient");
  const fileRef = useRef<HTMLInputElement>(null);

  const hasAudio = !!clip.audio_file;

  const handleUpload = async (file: File) => {
    const form = new FormData();
    form.set("file", file);
    form.set("audio_type", audioType);
    try {
      await api.addClipAudio(prof, slug, clip.id, form);
      toastOk("Audio attached");
      refresh();
    } catch (e) {
      toastError(String(e));
    }
  };

  const handleMerge = async () => {
    try {
      await api.mergeClipAudio(prof, slug, clip.id);
      toastOk("Audio merged into clip");
      refresh();
    } catch (e) {
      toastError(String(e));
    }
  };

  const handleRemove = async () => {
    try {
      await api.removeClipAudio(prof, slug, clip.id);
      toastOk(clip.original_video ? "Original audio restored" : "Audio removed");
      refresh();
    } catch (e) {
      toastError(String(e));
    }
  };

  return (
    <div style={{ padding: "6px 16px 0", fontSize: "0.78rem" }}>
      <div className="row" style={{ gap: 6 }}>
        {hasAudio ? (
          <>
            <span className="pill" style={{ fontSize: "0.7rem" }}>
              {clip.audio_type}: {clip.audio_file?.split("/").pop()}
            </span>
            {!clip.original_video && (
              <button className="ghost" style={{ fontSize: "0.72rem" }} onClick={handleMerge}>
                Replace clip audio
              </button>
            )}
            <button className="ghost" style={{ fontSize: "0.72rem", color: "var(--danger, #c44)" }} onClick={handleRemove}>
              {clip.original_video ? "Restore original audio" : "Remove audio"}
            </button>
          </>
        ) : (
          <>
            <select value={audioType} onChange={(e) => setAudioType(e.target.value)} style={{ fontSize: "0.72rem" }}>
              <option value="ambient">Ambient</option>
              <option value="music">Music</option>
              <option value="voiceover">Voiceover</option>
            </select>
            <button className="ghost" style={{ fontSize: "0.72rem" }} onClick={() => fileRef.current?.click()}>
              Add audio
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".mp3,.wav,.m4a,.mp4"
              aria-label="Audio file"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUpload(f);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}


function PromptLibrary({ prof }: { prof: string }) {
  const [filterTag, setFilterTag] = useState("");
  const [newText, setNewText] = useState("");
  const [newTags, setNewTags] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const promptsQuery = useQuery({
    queryKey: ["prompts", prof, filterTag],
    queryFn: () => api.prompts(prof, filterTag || undefined),
  });
  const prompts = promptsQuery.data ?? [];

  const allTags = [...new Set(prompts.flatMap((p) => p.tags))].sort();

  const savePrompt = useMutation({
    mutationFn: () =>
      api.savePrompt(prof, {
        text: newText.trim(),
        tags: newTags.split(",").map((t) => t.trim()).filter(Boolean),
        model: "",
      }),
    onSuccess: () => {
      toastOk("Prompt saved");
      setNewText("");
      setNewTags("");
      promptsQuery.refetch();
    },
    onError: (e) => toastError(String(e)),
  });

  const deletePrompt = useMutation({
    mutationFn: (pid: string) => api.deletePrompt(prof, pid),
    onSuccess: () => { toastOk("Deleted"); promptsQuery.refetch(); },
    onError: (e) => toastError(String(e)),
  });

  const usePrompt = async (pid: string) => {
    try {
      const result = await api.usePrompt(prof, pid);
      await navigator.clipboard.writeText(result.text);
      setCopied(pid);
      setTimeout(() => setCopied(null), 2000);
      toastOk("Copied to clipboard — paste into the shot description");
      promptsQuery.refetch();
    } catch (e) {
      toastError(String(e));
    }
  };

  return (
    <div className="card" style={{ padding: 16, marginBottom: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <b>Prompt Library</b>
        {allTags.length > 0 && (
          <select value={filterTag} onChange={(e) => setFilterTag(e.target.value)}>
            <option value="">All tags</option>
            {allTags.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        )}
      </div>

      {prompts.length === 0 && (
        <p className="muted" style={{ fontSize: "0.82rem" }}>
          No saved prompts yet. Save prompts you want to reuse.
        </p>
      )}

      {prompts.map((prompt) => (
        <div key={prompt.id} className="card" style={{ padding: "8px 12px", marginBottom: 8 }}>
          <p style={{ margin: "0 0 6px", fontSize: "0.85rem" }}>{prompt.text}</p>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {prompt.tags.map((t) => (
              <span key={t} className="pill" style={{ fontSize: "0.72rem" }}>{t}</span>
            ))}
            <span className="mono muted" style={{ fontSize: "0.72rem", marginLeft: "auto" }}>
              used {prompt.times_used}x
            </span>
            <button
              className="ghost"
              style={{ fontSize: "0.78rem" }}
              onClick={() => usePrompt(prompt.id)}
            >
              {copied === prompt.id ? "Copied!" : "Use"}
            </button>
            <button
              className="ghost"
              style={{ fontSize: "0.78rem", color: "var(--danger, #c44)" }}
              onClick={() => deletePrompt.mutate(prompt.id)}
            >
              x
            </button>
          </div>
        </div>
      ))}

      <div style={{ marginTop: 12, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
        <input
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="Prompt text..."
          style={{ width: "100%", marginBottom: 6 }}
        />
        <div className="row" style={{ gap: 8 }}>
          <input
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            placeholder="Tags (comma-separated)"
            style={{ flex: 1 }}
          />
          <button
            onClick={() => savePrompt.mutate()}
            disabled={!newText.trim() || savePrompt.isPending}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function TrimDialog({ src, item, duration, onClose, onApply }: {
  src: string; item: SequenceItem; duration: number;
  onClose: () => void; onApply: (trim: SequenceItem["trim"]) => void;
}) {
  const dialog = useStudioDialog();
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [start, setStart] = useState(String(item.trim?.[0] ?? 0));
  const [end, setEnd] = useState(String(item.trim?.[1] ?? duration));
  const from = Number(start);
  const to = Number(end);
  const valid = start !== "" && end !== "" && from >= 0 && to <= duration && to - from >= 0.1 - 1e-8;
  useEffect(() => {
    const video = player.current;
    if (!video || !playing || !valid) return;
    let frame: number;
    const watch = () => {
      if (video.currentTime >= to) video.pause();
      else frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    return () => cancelAnimationFrame(frame);
  }, [playing, to, valid]);
  const seek = (time: number) => {
    if (player.current && Number.isFinite(time)) {
      player.current.pause();
      player.current.currentTime = Math.max(0, Math.min(time, duration));
    }
  };
  return (
    <dialog ref={dialog} aria-labelledby="trim-title" onCancel={event => { if (event.currentTarget === event.target) onClose(); }}>
      <h2 id="trim-title" style={{ marginTop: 0 }}>Trim {item.id}</h2>
      <video ref={player} src={src} controls playsInline preload="auto"
        style={{ width: "100%", maxHeight: "36vh", background: "black", borderRadius: 6 }}
        onLoadedMetadata={event => { event.currentTarget.volume = item.volume / 100; seek(from); }}
        onPause={() => setPlaying(false)}
        onPlay={event => {
          setPlaying(true);
          const video = event.currentTarget;
          if (valid && (video.currentTime < from || video.currentTime >= to)) video.currentTime = from;
        }} />
      <p className="muted">Only this use of the clip changes. Times are in source seconds.</p>
      {(["Start", "End"] as const).map(label => {
        const first = label === "Start";
        const value = first ? start : end;
        const change = (next: string) => {
          (first ? setStart : setEnd)(next);
          seek(Number(next) - (first ? 0 : 0.03));
        };
        return (
          <div className="row" key={label} style={{ marginBottom: 10 }}>
            <label htmlFor={label} style={{ width: 48 }}>{label}</label>
            <input aria-label={label + " slider"} type="range" min={0} max={duration} step={0.01}
              value={value || 0} onChange={event => change(event.target.value)}
              style={{ flex: 1, minWidth: 60, accentColor: "var(--gold)" }} />
            <input id={label} type="number" step="any" min={0} max={duration} value={value}
              style={{ width: 85 }} onChange={event => change(event.target.value)} />
          </div>
        );
      })}
      {valid ? <p>{(to - from).toFixed(2)}s selected of {duration.toFixed(2)}s</p> :
        <p role="alert">Choose at least 0.1 seconds within the clip.</p>}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="ghost" disabled={!valid} onClick={() => {
          const video = player.current;
          if (!video) return;
          if (playing) video.pause();
          else {
            video.currentTime = from;
            video.play().catch(() => toastError("Could not play the clip."));
          }
        }}>{playing ? "Pause" : "Preview trim"}</button>
        <button disabled={!valid} onClick={() => onApply(from === 0 && to === duration ? null : [from, to])}>Apply trim</button>
        <button className="ghost" onClick={() => { setStart("0"); setEnd(String(duration)); seek(0); }}>Use full clip</button>
        <button className="ghost" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

function SequenceEditDialog({ project, original, editor, locked, onClose, onApply }: {
  project: Project; original: SequenceItem[]; editor: NonNullable<Project["sequence_editor"]>;
  locked: boolean; onClose: () => void; onApply: (items: SequenceItem[]) => void;
}) {
  const dialog = useStudioDialog();
  const [instruction, setInstruction] = useState("");
  const [drafts, setDrafts] = useState<{ instruction: string; items: SuggestedItem[] }[]>([]);
  const draft = drafts.at(-1);
  const stale = editor.revision !== project.sequence_editor?.revision;
  const suggest = useMutation({
    mutationFn: () => api.suggestEdit(project.profile, project.slug, editor.revision, instruction.trim(), draft?.items),
    onSuccess: response => {
      setDrafts(previous => [...previous, { instruction, items: response.items }]);
      setInstruction("");
    },
    retry: false,
  });
  const local = editor.provider === "ollama";
  const provider = local ? "Ollama" : editor.provider === "openrouter" ? "OpenRouter" : "Together AI";
  const describe = (item: Pick<SequenceItem, "trim" | "volume">) =>
    `${item.trim ? item.trim.join("–") + "s" : "Full clip"} · ${item.volume ? item.volume + "%" : "Muted"}`;
  const next = draft?.items.map(({ position, trim, volume }) => ({ id: original[position - 1].id, volume, trim }));
  const removed = original.flatMap((_, i) => draft?.items.some(item => item.position === i + 1) ? [] : [i + 1]);
  const disabled = stale || locked || suggest.isPending;
  return (
    <dialog ref={dialog} aria-labelledby="edit-title" onCancel={event => { if (event.currentTarget === event.target) onClose(); }}
      style={{ maxWidth: 590, overflowWrap: "anywhere" }}>
      <h2 id="edit-title">Edit by instruction</h2>
      <p className="muted">{provider} ({editor.model}) receives your instruction and numbered timeline settings.
        {local ? " Runs locally on the Studio server." : " Each suggestion may incur a text charge."}
        {" "}No footage is sent.</p>
      <details open={!draft}>
        <summary>Current sequence</summary>
        <ol>{original.map((item, index) => <li key={index}>{item.id} · {describe(item)}</li>)}</ol>
      </details>
      {draft && <section aria-label="Proposed sequence">
        <h3>Proposed sequence</h3>
        {drafts.length > 1 && <details>
          <summary>Earlier instructions</summary>
          <ol>{drafts.slice(0, -1).map((entry, i) => <li key={i}>{entry.instruction}</li>)}</ol>
        </details>}
        <p>{draft.instruction}</p>
        <ol>{draft.items.map((item, index) => {
          const before = original[item.position - 1];
          return <li key={index} style={{ marginBottom: 8 }}>
            <b>{before.id}</b> · from #{item.position}
            <div>{describe(before) !== describe(item) && <><del className="muted">{describe(before)}</del>{" → "}</>}{describe(item)}</div>
          </li>;
        })}</ol>
        {removed.length > 0 && <p>Removed from the cut — {removed.map(i => "#" + i).join(", ")}</p>}
        <button className="ghost" disabled={disabled} onClick={() => {
          setDrafts(drafts.slice(0, -1)); suggest.reset(); setInstruction("");
        }}>Undo suggestion</button>
      </section>}
      <label htmlFor="edit-instruction" style={{ display: "block", marginTop: 14 }}>
        {draft ? "Adjust the proposed sequence" : "Describe your edit"}
      </label>
      <textarea id="edit-instruction" rows={3} maxLength={2000} style={{ width: "100%" }}
        value={instruction} disabled={disabled} onChange={event => setInstruction(event.target.value)}
        placeholder={draft ? "Trim the second item to its first two seconds." : "Move the last clip to the start and mute it."} />
      <p className="muted">Use item numbers to move, repeat, remove, trim or adjust volume. Trims use source seconds.</p>
      {stale ? <p role="alert">The sequence or text model changed. Close this review and try again.</p>
        : suggest.error && <p role="alert">{suggest.error.message}</p>}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button disabled={disabled || !instruction.trim()} onClick={() => suggest.mutate()}>
          {suggest.isPending ? "Preparing edit…" : draft ? "Revise suggestion" : "Suggest edit"}
        </button>
        {next && <button disabled={disabled || !!instruction.trim() || JSON.stringify(next) === JSON.stringify(original)}
          onClick={() => onApply(next)}>Apply edit</button>}
        <button className="ghost" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

function ExportFrameDialog({ spec, format, preview, horizontal, busy, onExport, onClose }: {
  spec: PlatformSpec; format: string; preview: string; horizontal: boolean; busy: boolean;
  onExport: (position?: number) => void; onClose: () => void;
}) {
  const dialog = useStudioDialog();
  const [fill, setFill] = useState(false);
  const [position, setPosition] = useState(50);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const ratio = spec.width / spec.height;
  return (
    <dialog ref={dialog} aria-labelledby="export-heading" onCancel={event => { if (event.currentTarget === event.target) onClose(); }}>
      <h2 id="export-heading" style={{ margin: 0 }}>Export for {spec.label}</h2>
      <p className="muted">{spec.width} × {spec.height} · {spec.aspect} · {spec.max_duration}s max</p>
      <video src={preview} aria-label="Export preview" controls playsInline preload="auto"
        onLoadedData={() => setReady(true)} onError={() => setFailed(true)}
        style={{ display: "block", margin: "0 auto", background: "#000", borderRadius: 8,
          aspectRatio: String(ratio), width: `${44 * ratio}vh`, maxWidth: "100%",
          objectFit: fill ? "cover" : "contain", objectPosition: fill ? `${position}% ${position}%` : "center" }} />
      {failed && <p role="alert">Preview unavailable. Refresh the project and check the render.</p>}
      <div className="row" style={{ marginTop: 14 }}>
        <button disabled={busy} aria-pressed={!fill} className={fill ? "ghost" : ""} onClick={() => setFill(false)}>Fit entire frame</button>
        <button disabled={busy} aria-pressed={fill} className={fill ? "" : "ghost"} onClick={() => setFill(true)}>Crop to fill</button>
      </div>
      {fill ? <>
        <p className="muted">This crop applies to every shot in this download.</p>
        <div className="row">
          <span>{horizontal ? "Left" : "Top"}</span>
          <input type="range" min={0} max={100} value={position} disabled={busy} aria-label="Crop position"
            style={{ flex: 1, minWidth: 0, padding: 0, accentColor: "var(--gold)" }}
            onChange={event => setPosition(Number(event.target.value))} />
          <span>{horizontal ? "Right" : "Bottom"}</span>
        </div>
      </> : <p className="muted">Keep the whole picture and add black bars to fit.</p>}
      <div className="row" style={{ marginTop: 16 }}>
        <button disabled={busy || (fill && (!ready || failed))} onClick={() => onExport(fill ? position : undefined)}>
          {busy ? "Exporting…" : "Download " + format}
        </button>
        <button className="ghost" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}

function SequenceTab({ prof, slug, project, refresh, busy, allowSuggestions }: {
  allowSuggestions: boolean;
  prof: string; slug: string; project: Project; refresh: () => void; busy: boolean;
}) {
  const [cursor, setCursor] = useState(0);
  const localSeq: SequenceItem[] = project.sequence.map((id, index) => ({
    id, volume: project.sequence_volumes?.[index] ?? 100, trim: project.sequence_trims?.[index] ?? null,
  }));
  const [editing, setEditing] = useState<{ index: number; original: SequenceItem[] } | null>(null);
  const [exporting, setExporting] = useState(false);
  const history = project.sequence_history;
  const stepHistory = useMutation({
    mutationFn: ({ action, revision }: { action: "undo" | "redo"; revision: string }) =>
      api.stepSequenceHistory(prof, slug, action, revision),
    onError: error => toastError(String(error)),
    onSettled: () => refresh(),
    retry: false,
  });
  const platformsQuery = useQuery({
    queryKey: ["platforms"],
    queryFn: () => api.platforms(),
  });

  const completedClips = project.clips.filter((c) => c.status === "completed");
  const clipsById = Object.fromEntries(completedClips.map((c) => [c.id, c]));
  const inSequence = new Set(project.sequence);
  const available = completedClips.filter((c) => !inSequence.has(c.id));

  const valid = localSeq.filter(({ id }) => clipsById[id]);
  const missing = valid.length !== localSeq.length;
  const sourceScenes = new Map(project.scenes.flatMap(scene =>
    scene.images.map(image => [image.file, shotLabel(scene.id)] as const)));
  const additions: string[] = [];
  let ambiguous = 0;
  for (const shot of project.selected_shots ?? []) {
    const takes = completedClips.filter(c => c.source_images[0] === shot.file);
    if (!takes.length || takes.some(c => inSequence.has(c.id))) continue;
    const choices = takes.length === 1 ? takes : takes.filter(c => c.kept);
    if (choices.length === 1) additions.push(choices[0].id);
    else ambiguous++;
  }

  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState<{
    original: SequenceItem[]; editor: NonNullable<Project["sequence_editor"]>;
  } | null>(null);
  const saveSequence = async (items: SequenceItem[], revision?: string) => {
    // Disable edits in this event, before another action can reuse the old sequence.
    setSaving(true);
    try {
      await api.setSequence(prof, slug, items.map(item => item.id),
        project.sequence, items.map(item => item.trim), project.sequence_trims ?? [],
        items.map(item => item.volume), project.sequence_volumes ?? [], revision, history?.revision);
      if (revision) setReview(null);
    } catch (error) {
      toastError(String(error));
    } finally {
      await refresh();
      setSaving(false);
    }
  };

  const doRender = useMutation({
    mutationFn: () => api.renderSequence(prof, slug),
    onSuccess: () => { toastOk("Rendering started"); return refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const speed = project.settings.clip_speed ?? 1;
  const fade = project.settings.crossfade ?? 0;
  const timing = useMutation({
    mutationFn: ([clip_speed, crossfade]: [number, number]) =>
      api.patchProject(prof, slug, { clip_speed, crossfade, previous_timing: [speed, fade], history_revision: history?.revision }),
    onSuccess: () => refresh(),
    onError: error => { toastError(String(error)); refresh(); },
  });
  const downloadClips = useMutation({
    mutationFn: () => api.downloadClips(prof, slug, history!.revision),
    onError: error => { toastError(String(error)); refresh(); },
  });
  const [trimming, setTrimming] = useState(false);
  const pending = busy || saving || downloadClips.isPending || doRender.isPending || exporting || timing.isPending || stepHistory.isPending;
  const locked = pending || trimming;
  const render = project.sequence_render;
  const preview = render && media(prof, slug, "output/sequence.mp4") + "?v=" + render.revision;

  const moveItem = (index: number, dir: -1 | 1) => {
    const next = [...localSeq];
    const j = index + dir;
    [next[index], next[j]] = [next[j], next[index]];
    saveSequence(next);
  };

  const addToSequence = (clipId: string) => {
    const next = [...localSeq, { id: clipId, volume: 100, trim: null }];
    saveSequence(next);
  };

  const removeFromSequence = (index: number) => {
    const next = localSeq.filter((_, i) => i !== index);
    saveSequence(next);
  };

  const [framing, setFraming] = useState<{ platform: string; revision: string } | null>(null);
  const target = framing && platformsQuery.data?.[framing.platform];
  const { width, height } = project.settings;
  const handlePlatformExport = async (platform: string, position?: number) => {
    const revision = render?.revision ?? project.kept_revision;
    if (!revision) return;
    setExporting(true);
    try {
      if (!await exportForPlatform(prof, slug, platform, revision, position)) return;
      setFraming(null);
      toastOk(`exported for ${platform}`);
    } catch (e) {
      toastError(String(e));
    } finally {
      setExporting(false);
    }
  };

  const secondsFor = ({ id, trim }: SequenceItem) =>
    trim ? trim[1] - trim[0] : clipsById[id]?.duration_s ?? 0;
  const totalDuration = localSeq.reduce((sum, item) => sum + secondsFor(item), 0);
  const known = localSeq.length > 0 && !missing && localSeq.every(secondsFor);
  const tooLong = localSeq.length > 1 && fade > 0 && localSeq.some((item, index) => {
    const seconds = secondsFor(item);
    if (!seconds) return false;
    const middle = index > 0 && index < localSeq.length - 1;
    return seconds / speed <= fade || (middle && seconds / speed < 2 * fade);
  });
  const estimated = totalDuration / speed - fade * (localSeq.length - 1);

  return (
    <>
      <div className="row" style={{ marginBottom: 10, justifyContent: "space-between" }}>
        <span className="mono muted">
          {localSeq.length} clip{localSeq.length !== 1 ? "s" : ""}{known && <> · {totalDuration.toFixed(1)}s source footage</>}
          {known && !tooLong && <> · {render ? `${render.duration.toFixed(1)}s rendered` : `≈ ${estimated.toFixed(1)}s after edits`}</>}
        </span>
        <div className="row" style={{ gap: 8 }}>
          {additions.length > 0 && (
            <button disabled={locked || missing} onClick={() => saveSequence([...localSeq, ...additions.map(id => ({ id, volume: 100, trim: null }))])}>
              Append {additions.length} selected shot{additions.length === 1 ? "" : "s"} in order
            </button>
          )}
          {known && <button className="ghost" disabled={locked || !allowSuggestions || !project.sequence_editor}
            title={allowSuggestions ? "Preview a proposed cut" : "Enable a text model and provider access in Settings"}
            onClick={() => project.sequence_editor && setReview({ original: localSeq, editor: project.sequence_editor })}>
            Edit by instruction
          </button>}
          {review && <SequenceEditDialog project={project} original={review.original} editor={review.editor}
            locked={locked} onClose={() => setReview(null)} onApply={items => saveSequence(items, review.editor.revision)} />}
          {history && (["undo", "redo"] as const).map(action => history[action] > 0 && (
            <button key={action} className="ghost" disabled={locked}
              aria-label={action === "undo" ? "Undo last edit" : "Redo last edit"}
              title="Sequence history is shared by project editors"
              onClick={() => stepHistory.mutate({ action, revision: history.revision })}>
              {action === "undo" ? "Undo" : "Redo"} · {history[action]}
            </button>
          ))}
          <button
            onClick={() => doRender.mutate()}
            disabled={locked || missing || tooLong || !localSeq.length}
          >
            Render sequence
          </button>
          <button className="ghost" disabled={locked || missing || !history || !localSeq.length}
            onClick={() => downloadClips.mutate()}>
            {downloadClips.isPending ? "Preparing clips…" : "Download sequence clips"}
          </button>
          <Picker label="Export for platform" value="" disabled={locked || !(render || project.kept_revision)}
            options={[{ value: "", label: exporting ? "Exporting…" : "Export for…" },
              ...Object.entries(platformsQuery.data ?? {}).map(([value, spec]) => ({
                value, label: spec.label, detail: `${spec.width} × ${spec.height} · ${spec.max_duration}s max`,
              }))]}
            onChange={platform => {
              const spec = platformsQuery.data?.[platform];
              if (!spec) return;
              if (render && width * spec.height !== height * spec.width) {
                setFraming({ platform, revision: render.revision });
              } else {
                handlePlatformExport(platform);
              }
            }} />
        </div>
      </div>

      <div className="row" style={{ marginBottom: 14, gap: 12, flexWrap: "wrap" }}>
        <label htmlFor="sequence-speed">Playback speed</label>
        <select id="sequence-speed" value={speed} disabled={locked}
          onChange={event => timing.mutate([Number(event.target.value), fade])}>
          {[...new Set([0.5, 0.75, 1, 1.25, 1.5, 2, speed])].sort((a, b) => a - b).map(value =>
            <option key={value} value={value}>{value}×{value === 1 ? " (normal)" : ""}</option>)}
        </select>
        <label htmlFor="sequence-transition">Transition</label>
        <select id="sequence-transition" value={fade} disabled={locked}
          onChange={event => timing.mutate([speed, Number(event.target.value)])}>
          {[...new Set([0, 0.1, 0.3, 0.5, 1, fade])].sort((a, b) => a - b).map(value =>
            <option key={value} value={value}>{value ? `${value}s crossfade` : "Straight cut"}</option>)}
        </select>
        {(speed !== 1 || fade !== 0) &&
          <button className="ghost" disabled={locked} onClick={() => timing.mutate([1, 0])}>Reset timing</button>}
      </div>
      {tooLong && <p role="alert">The crossfade is too long for a clip at this speed. Shorten it or choose straight cuts.</p>}
      {missing && (
        <div className="row" role="alert">
          Some clips are unavailable. Restore them or remove them from this sequence.
          <button disabled={locked} onClick={() => saveSequence(valid)}>Remove unavailable clips</button>
        </div>
      )}
      {ambiguous > 0 && (
        <p className="muted">{ambiguous} shot{ambiguous === 1 ? " has" : "s have"} multiple takes. Mark one as kept or add a take manually.</p>
      )}
      {framing && target && preview && framing.revision === render?.revision && (
        <ExportFrameDialog spec={target} format={framing.platform === "pinterest" ? "ZIP" : "MP4"} preview={preview} horizontal={width * target.height > height * target.width}
          busy={locked} onClose={() => setFraming(null)}
          onExport={position => handlePlatformExport(framing.platform, position)} />
      )}
      {known && localSeq.every(({ id }) => clipsById[id].file && (clipsById[id].duration_s ?? 0) >= 0.1) && (
        <Timeline key={history?.revision ?? JSON.stringify(localSeq)} profile={prof} slug={slug}
          items={localSeq} clips={clipsById} speed={speed} fade={fade} locked={pending} onDraft={setTrimming}
          index={Math.min(cursor, localSeq.length - 1)} select={setCursor} save={saveSequence} />
      )}
      {preview && render ? (
        <div className="card">
          <video controls preload="metadata" aria-label="Rendered sequence" src={preview}
            style={{ width: "100%", maxHeight: "45vh" }} />
          <a href={preview} download={slug + ".mp4"}>Download MP4 · {render.duration.toFixed(1)}s</a>
        </div>
      ) : localSeq.length > 0 && !missing && (
        <p className="muted">Render to download the finished edit as an MP4.</p>
      )}

      {localSeq.length > 0 && <p className="muted">
        Editing clips are numbered in sequence order for CapCut or another editor. Imported footage may be re-encoded; keep camera masters separately.
        Render the sequence to include trims, timing and volume changes.
      </p>}
      {localSeq.length === 0 && (
        <p className="muted">
          Import an editing copy of an MP4 or MOV up to 200 MB, or add completed clips from below. Keep original camera files separately.
        </p>
      )}

      {localSeq.map(({ id: cid, trim, volume }, idx) => {
        const clip = clipsById[cid];
        if (!clip) return null;
        return (
          <div key={`${cid}-${idx}`} className="card" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "8px 12px" }}>
            <span className="mono" style={{ width: 24, textAlign: "center", fontSize: "0.85rem", color: "var(--taupe)" }}>
              {idx + 1}
            </span>
            {clip.file && (
              <video
                preload="metadata"
                src={media(prof, slug, clip.file) + (trim ? `#t=${trim[0]},${trim[1]}` : "")}
                style={{ width: 100, borderRadius: 6, border: "1px solid var(--line)" }}
              />
            )}
            {editing?.index === idx && clip.file && !!clip.duration_s && (
              <TrimDialog src={media(prof, slug, clip.file)} item={editing.original[idx]}
                duration={clip.duration_s} onClose={() => setEditing(null)}
                onApply={range => {
                  setEditing(null);
                  if (locked || JSON.stringify(editing.original) !== JSON.stringify(localSeq)) {
                    toastError("Sequence changed. Review the latest edit.");
                    return;
                  }
                  const next = [...localSeq];
                  next[idx] = { ...next[idx], trim: range };
                  saveSequence(next);
                }} />
            )}
            <div style={{ flex: 1 }}>
              <div className="row" style={{ marginBottom: 4 }}>
                <b>{clip.id}</b>
                {clip.context?.shot_name && (
                  <span>{[sourceScenes.get(clip.source_images[0]), clip.context.shot_name].filter(Boolean).join(" · ")}</span>
                )}
                <span className="pill">{clipLabel(clip)}</span>
                {clip.duration_s && <span className="mono muted" style={{ fontSize: "0.72rem" }}>{trim ? `${trim[0]}–${trim[1]}s` : `${clip.duration_s.toFixed(1)}s`}</span>}
                {clip.kept && <span className="pill gold">kept</span>}
              </div>
              {clip.prompt && <p className="muted" style={{ margin: 0, fontSize: "0.78rem" }}>{clip.prompt}</p>}
            </div>
            <div className="row" style={{ gap: 4 }}>
              <label>Volume{" "}
                <select aria-label={`Volume for sequence item ${idx + 1}`} value={volume}
                  disabled={locked || missing}
                  onChange={event => {
                    const next = [...localSeq];
                    next[idx] = { ...next[idx], volume: Number(event.target.value) };
                    saveSequence(next);
                  }}>
                  {Array.from(new Set([100, 75, 50, 25, 10, 0, volume])).sort((a, b) => b - a).map(level =>
                    <option key={level} value={level}>{level ? `${level}%` : "Mute"}</option>)}
                </select>
              </label>
              {clip.file && clip.duration_s && (
                <button className="ghost" disabled={locked || missing}
                  onClick={() => setEditing({ index: idx, original: localSeq })}>Trim</button>
              )}
              <button className="ghost" disabled={locked || missing} onClick={() => {
                const next = [...localSeq];
                next.splice(idx + 1, 0, localSeq[idx]);
                saveSequence(next);
              }}>Repeat</button>
              {idx > 0 && (
                <button className="ghost" disabled={locked || missing} onClick={() => moveItem(idx, -1)} title="move up">^</button>
              )}
              {idx < localSeq.length - 1 && (
                <button className="ghost" disabled={locked || missing} onClick={() => moveItem(idx, 1)} title="move down">v</button>
              )}
              <button
                className="ghost"
                style={{ color: "var(--danger, #c44)" }}
                disabled={locked || missing} onClick={() => removeFromSequence(idx)}
                title="remove from sequence"
              >
                x
              </button>
            </div>
          </div>
        );
      })}

      {available.length > 0 && (
        <>
          <h3 style={{ marginTop: 16 }}>Available clips</h3>
          {available.map((clip) => (
            <div key={clip.id} className="card" style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 12px", opacity: 0.8 }}>
              {clip.file && (
                <video
                  preload="metadata"
                  src={media(prof, slug, clip.file)}
                  style={{ width: 80, borderRadius: 6, border: "1px solid var(--line)" }}
                />
              )}
              <div style={{ flex: 1 }}>
                <div className="row" style={{ marginBottom: 4 }}>
                  <b>{clip.id}</b>
                {clip.context?.shot_name && (
                  <span>{[sourceScenes.get(clip.source_images[0]), clip.context.shot_name].filter(Boolean).join(" · ")}</span>
                )}
                  <span className="pill">{clipLabel(clip)}</span>
                  {clip.duration_s && <span className="mono muted" style={{ fontSize: "0.72rem" }}>{clip.duration_s.toFixed(1)}s</span>}
                  {clip.kept && <span className="pill gold">kept</span>}
                </div>
              </div>
              <button className="ghost" disabled={locked || missing} onClick={() => addToSequence(clip.id)}>
                + add
              </button>
            </div>
          ))}
        </>
      )}

      <CaptionSection key={prof + "/" + slug} prof={prof} slug={slug} project={project} refresh={refresh} busy={busy} />
      <LinkCardSection prof={prof} slug={slug} project={project} busy={busy} />
    </>
  );
}


function LinkCardSection({ prof, slug, project, busy }: {
  prof: string; slug: string; project: Project; busy: boolean;
}) {
  const [generating, setGenerating] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [linksCopied, setLinksCopied] = useState(false);

  const hasProductRefs = project.scenes.some((s) => s.refs.some((r) => r.url));

  const handleGenerateCard = async () => {
    setGenerating(true);
    try {
      await api.generateLinkCard(prof, slug);
      toastOk("Link card downloaded");
      setShowPreview(true);
    } catch (e) {
      toastError(String(e));
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyLinks = async () => {
    try {
      const text = await api.getLinksText(prof, slug);
      await navigator.clipboard.writeText(text);
      setLinksCopied(true);
      setTimeout(() => setLinksCopied(false), 2000);
    } catch (e) {
      toastError(String(e));
    }
  };

  const handleDownloadOverlay = async () => {
    try {
      await api.generateLinksOverlay(prof, slug);
      toastOk("Links overlay downloaded");
    } catch (e) {
      toastError(String(e));
    }
  };

  if (!hasProductRefs) return null;

  return (
    <>
      <h3 style={{ marginTop: 24 }}>Shop Links</h3>
      <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <button
          onClick={handleGenerateCard}
          disabled={busy || generating}
        >
          {generating ? "Generating..." : "Generate link card"}
        </button>
        <button className="ghost" onClick={handleCopyLinks}>
          {linksCopied ? "Copied!" : "Copy link list"}
        </button>
        <button className="ghost" onClick={handleDownloadOverlay}>
          Download overlay (.srt)
        </button>
      </div>
      {showPreview && (
        <div className="card" style={{ padding: 12 }}>
          <img
            src={api.getLinkCardPreview(prof, slug)}
            alt="Link card preview"
            style={{ maxWidth: "100%", borderRadius: 6 }}
            onError={() => setShowPreview(false)}
          />
        </div>
      )}
    </>
  );
}


function CaptionSection({ prof, slug, project, refresh, busy }: {
  prof: string; slug: string; project: Project; refresh: () => void; busy: boolean;
}) {
  const captions = project.captions ?? {};
  const platforms = ["instagram", "tiktok", "youtube", "pinterest"];
  const [platform, setPlatform] = useState(() => platforms.find(p => captions[p]) ?? "instagram");
  const [tone, setTone] = useState("playful");
  const [draft, setDraft] = useState<{ previous: CaptionResult | null; value: CaptionResult } | null>(null);
  const saved = captions[platform] ?? null;
  const value = draft?.value ?? saved ?? { caption: "", hashtags: [], cta: "" };
  const stale = draft && JSON.stringify(draft.previous) !== JSON.stringify(saved);
  const edit = (patch: Partial<CaptionResult>) => {
    setDraft({ previous: draft ? draft.previous : saved, value: { ...value, ...patch } });
  };

  const generate = useMutation({
    mutationFn: (previous: CaptionResult | null) =>
      api.generateCaption(prof, slug, { platform, tone }).then(value => ({ previous, value })),
    onSuccess: setDraft,
    onError: error => toastError(String(error)),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => api.saveCaption(prof, slug, platform, value, draft!.previous),
    onSuccess: async () => {
      await refresh();
      setDraft(null);
      toastOk("Caption saved");
    },
    onError: error => { toastError(String(error)); refresh(); },
  });
  const remove = useMutation({
    mutationFn: () => api.deleteCaption(prof, slug, platform, saved!),
    onSuccess: () => refresh(),
    onError: error => { toastError(String(error)); refresh(); },
  });
  const locked = busy || generate.isPending || save.isPending || remove.isPending;
  const copy = async () => {
    const hashtags = value.hashtags.map(tag => "#" + tag).join(" ");
    try {
      await navigator.clipboard.writeText([value.caption, hashtags, value.cta].filter(Boolean).join("\n\n"));
      toastOk("Caption copied");
    } catch {
      toastError("Could not copy the caption");
    }
  };

  return (
    <>
      <h3 style={{ marginTop: 24 }}>Post caption</h3>
      <div className="card" style={{ display: "grid", gap: 12, padding: 16 }}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <select aria-label="Caption platform" value={platform} disabled={locked || !!draft}
            onChange={e => setPlatform(e.target.value)}>
            {platforms.map(p => (
              <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}{captions[p] ? " · Saved" : ""}</option>
            ))}
          </select>
          <select aria-label="Caption tone" value={tone} disabled={locked || !!draft}
            onChange={e => setTone(e.target.value)}>
            {["playful", "professional", "casual", "minimal"].map(t => (
              <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
            ))}
          </select>
          <button className="ghost" onClick={() => generate.mutate(saved)}
            disabled={locked || !!draft || !project.concept}
            title={project.concept ? "Preview a new draft" : "Set a concept first"}>
            {generate.isPending ? "Generating…" : "Generate caption"}
          </button>
        </div>
        <textarea aria-label="Caption text" placeholder="Write a caption or generate a draft"
          disabled={locked} value={value.caption} rows={4} style={{ resize: "vertical" }}
          onChange={e => edit({ caption: e.target.value })} />
        {value.hashtags.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap" }}>
            {value.hashtags.map((tag, index) => (
              <button key={index} className="pill" aria-label={"Remove hashtag " + tag} disabled={locked}
                onClick={() => edit({ hashtags: value.hashtags.filter((_, i) => i !== index) })}>
                #{tag} ×
              </button>
            ))}
          </div>
        )}
        <input aria-label="Call to action" placeholder="Call to action (optional)" disabled={locked}
          value={value.cta} onChange={e => edit({ cta: e.target.value })} />
        {draft && <span role="status" className="muted">
          {stale ? "The saved caption changed. Copy your draft before discarding it to see the latest version."
            : "Unsaved draft. Save before leaving the sequence."}
        </span>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button disabled={locked || !draft || !!stale || !value.caption.trim()} onClick={() => save.mutate()}>
            Save caption
          </button>
          {draft && <button className="ghost" disabled={locked} onClick={() => setDraft(null)}>Discard draft</button>}
          <button className="ghost" disabled={!value.caption.trim()} onClick={copy}>Copy to clipboard</button>
          {saved && !draft && <button className="ghost" disabled={locked}
            onClick={() => { if (window.confirm("Delete the saved " + platform + " caption?")) remove.mutate(); }}>
            Delete caption
          </button>}
        </div>
      </div>
    </>
  );
}
