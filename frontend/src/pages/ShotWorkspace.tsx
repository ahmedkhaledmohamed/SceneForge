import { ClipModes, MotionCues } from "../components/MotionTools";
import { Picker, useDecision } from "../components/Controls";
import { RegionMask } from "../components/MaskEditor";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, media, profileMedia } from "../api";
import { formatUsd as money, resultCost } from "../util";
import { CreativeDetails } from "../components/DirectionField";
import MemoryPicker from "../components/MemoryPicker";
import GenerationLibrary from "../components/GenerationLibrary";
import Storyboard from "../components/Storyboard";
import CreativeAssistant from "../components/CreativeAssistant";
import { useGenerationReview } from "../components/GenerationReview";
import { ModelCatalog, plannedPrice, reviewName, SingleImage, withAudioPrice } from "../components/ModelPills";
import { useModels } from "../hooks";
import type { Direction, Project, ProfileDoc } from "../types";
import Icon, { Brand } from "../components/Icon";
import JobBanner, { hasPendingCharge } from "../components/JobBanner";
import { toastError, toastOk } from "../components/toast";

const number = (i: number) => String(i + 1).padStart(2, "0");
const label = reviewName;
const layerName = (scope: string) => scope === "scene" ? "Shot" : scope === "shot" ? "Angle" : label(scope);
type Props = {
  project: Project;
  profile?: ProfileDoc;
  editing: boolean;
  reviewingImages: boolean;
  children: ReactNode;
  refresh: () => Promise<void>;
  openSettings: () => void;
  reviewImage: (batch: {
    scene_id: string;
    active_shot: string | null;
    model: string;
    additional: boolean;
    queue: boolean;
    refine?: { file: string; instruction: string; mask?: string };
    options: number;
  }) => void;
  reviewVideo: (id: string, compare?: { model: string; compare_from: string }) => void;
  openDirection: (id: string) => void;
};
type MotionControls = { subject?: string; camera?: string; end?: string; audio?: boolean };
const cameraMoves = ["Locked camera", "Slow push in", "Pull back", "Pan left", "Pan right", "Orbit subject"];
const previewMoves = [...cameraMoves.slice(0, -1), "Tilt up", "Tilt down"];
type MotionDraft = { basis: "frame" | "current" | "custom" | "clip"; custom?: string };
type Draft = { text: string; base: string };

export default function ShotWorkspace(props: Props) {
  const { project: p, profile, refresh, editing } = props;
  const { profile: prof, slug, scenes, settings } = p;
  const [params, setParams] = useSearchParams();
  const sc = scenes.find((item) => item.id === params.get("scene")) ?? scenes[0];
  const shotId = sc?.active_shot ?? null;
  const shot = sc?.shots?.find((s) => s.id === shotId);
  const path = "/" + prof + "/p/" + slug;
  const file = (f: string) => media(prof, slug, f);
  const namedProfile = !prof.startsWith("_personal-");
  const cache = useQueryClient();
  const decision = useDecision();
  const [collection, setCollection] = useState("");
  const [library, openAssets] = useState<"browse" | "export" | null>(null);
  const [board, showBoard] = useState(false);
  const [showMemory, setShowMemory] = useState(false);
  const memories = useQuery({
    queryKey: ["prompts", prof, "direction"],
    queryFn: () => api.prompts(prof, "direction"),
    enabled: showMemory && !editing,
  });
  const [showLibrary, setShowLibrary] = useState(false);
  const [allScenes, setAllScenes] = useState(false);
  const [saveFrame, setSaveFrame] = useState(false);
  const [filter, setFilter] = useState("");
  const [direction, setDirection] = useState<{ text: string; details?: Direction["details"]; base: Project["direction"] }>();
  useEffect(() => {
    setCollection("");
    setFilter("");
    setAllScenes(false);
    setSaveFrame(false);
  }, [sc?.id, shotId, prof, slug]);
  useEffect(() => setDirection(undefined), [prof, slug]);
  const assets = useQuery({
    queryKey: ["assets", prof, ""],
    queryFn: () => api.assets(prof),
    enabled: showLibrary && !editing,
  });
  const characters = [...p.characters, ...p.profile_characters];
  const character = characters.find(c => c.id === sc?.character_id);
  const layers = Object.entries(sc?.applied_direction ?? {});
  const style = sc?.style_override || p.style.anchor;
  const home = prof.startsWith("_personal-") ? "/app" : "/" + prof;
  const [mode, setMode] = useState<"image" | "video">("image");
  const video = mode === "video";
  const [choices, choose] = useState({ image: settings.image_model, video: settings.video_model });
  const [length, setLength] = useState<number>();
  useEffect(() => {
    choose(current => ({ ...current, image: settings.image_model }));
  }, [settings.image_model]);
  useEffect(() => {
    choose(current => ({ ...current, video: settings.video_model }));
    setLength(undefined);
  }, [settings.video_model]);
  const models = useModels();
  const { data: providers } = useQuery({
    queryKey: ["settings", prof],
    queryFn: () => api.getSettings(prof),
    enabled: !!profile?.owned,
  });
  const { data: budget, isError: budgetError } = useQuery({
    queryKey: ["beta-budget", p.spent_usd, p.job?.status],
    queryFn: api.betaBudget,
    enabled: !!p.beta_media,
    refetchInterval: 30000,
  });
  const model = choices[mode];
  const info = models.data?.[model];
  const kept = p.clips.filter(c => c.kept && c.status === "completed" && c.model === choices.video);
  const firstDuration = kept[0]?.seconds;
  const projectDuration = firstDuration && kept.every(c => c.seconds === firstDuration) &&
    models.data?.[choices.video]?.estimates[firstDuration] != null ? firstDuration : undefined;
  const duration = length ?? projectDuration;
  const seconds = video ? duration ?? info?.default_seconds ?? 5 : 5;
  const [assistant, openAssistant] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [textModes, setTextModes] = useState<Record<string, boolean>>({});
  const [controls, setControls] = useState<Record<string, MotionControls>>({});
  const player = useRef<HTMLDivElement>(null);
  const [motion, setMotion] = useState<Record<string, MotionDraft>>({});
  const [missingFrame, setMissingFrame] = useState("");
  const [picked, pick] = useState("");
  const [pinned, pin] = useState("");
  const [variations, setVariations] = useState(1);
  const quantity = video ? 1 : variations;
  useEffect(() => {
    pin("");
    setVariations(1);
  }, [prof, slug, sc?.id, shotId]);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [expanded, expand] = useState(false);
  const [adding, setAdding] = useState<"scene" | "shot" | null>(null);
  const [entry, setEntry] = useState("");
  const [drag, setDrag] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const refs = useRef<HTMLInputElement>(null);
  const refineDialog = useRef<HTMLDialogElement>(null);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const [historyOpen, showHistory] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const repeat = useGenerationReview(() => { void refresh(); });
  const locked = pending || repeat.pending || props.reviewingImages || p.job?.status === "running";
  const stills = (sc?.images ?? [])
    .map((img, index) => ({ ...img, index }))
    .filter((img) => (img.meta.context?.shot_id ?? null) === shotId);
  const clips = [
    ...p.clips.filter(
      (c) =>
        c.status === "completed" && !c.meta.take_source && (c.source_images.length
          ? stills.some((i) => c.source_images[0] === i.file)
          : c.context?.scene_id === sc?.id && (c.context?.shot_id ?? null) === shotId),
    ),
    ...(sc?.clips ?? []).flatMap((take, index) =>
      take.status === "completed" &&
      (take.source_image ? stills.some((i) => i.file === take.source_image) : !shotId)
        ? [{ ...take, takeIndex: index, source_images: take.source_image ? [take.source_image] : [] }]
        : [],
    ),
  ];
  const takes = [...stills, ...clips];
  const takeName = (i: number) => i < stills.length ? "Image " + (i + 1) : "Clip " + (i - stills.length + 1);
  const lastCount = useRef({ scene: sc?.id, shotId, count: takes.length });
  useEffect(() => {
    const last = lastCount.current;
    if (sc && last.scene === sc.id && last.shotId === shotId && takes.length > last.count) {
      const newest = [...takes].reverse().sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      pick(newest.file);
    }
    lastCount.current = { scene: sc?.id, shotId, count: takes.length };
  }, [sc?.id, shotId, takes.length]);
  const selected = stills.find((i) => i.index === sc?.selected_image);
  const view = takes.find((t) => t.file === picked) ?? selected ?? stills.at(-1) ?? clips.at(-1);
  const playing = view && "source_images" in view ? view : undefined;
  const frame = playing
    ? stills.find((i) => playing.source_images[0] === i.file)
    : view && "index" in view
      ? view
      : undefined;
  const parentImage = frame?.meta.parent_image ?? frame?.meta.refined_from;
  const [draftRegion, setRegion] = useState<{file: string; model: string; mask: string} | null>(null);
  const region = draftRegion && draftRegion.file === frame?.file ? draftRegion : null;
  const incompatibleRegion = region && (model !== region.model || !info?.supports_mask);
  const anchor = takes.find(t => t.file === pinned && t !== view);
  const other = anchor ?? (selected && selected !== view ? selected : takes.find((t) => t !== view));
  const compare = !!anchor;
  function takeCost(take: typeof view) {
    const amount = take?.meta.cost_usd ?? take?.meta.original_cost_usd;
    return resultCost(amount, take?.meta.reserved_usd);
  }
  const candidates = takes.filter(t => t !== anchor);
  function toggleComparison() {
    if (!view || !other) return;
    if (compare) pin("");
    else {
      pin(view.file);
      pick(other.file);
    }
  }
  function step(delta: number) {
    if (!view || takes.length < 2) return;
    const next = candidates[(candidates.indexOf(view) + delta + candidates.length) % candidates.length];
    pick(next.file);
  }
  const priorClip = playing && "id" in playing ? playing : undefined;
  const clipInput = priorClip?.meta.video_input;
  const draftKey = (kind: string) => JSON.stringify([sc?.id, shotId, kind, kind === "video" && frame?.file,
    kind === "video" && priorClip?.id]);
  const key = draftKey(mode);
  const savedControls = priorClip?.context?.controls;
  const originalMotion: MotionControls = { subject: savedControls?.subject, camera: savedControls?.camera,
    end: savedControls?.end_frame ? priorClip?.source_images[1] : undefined, audio: savedControls?.generate_audio };
  const videoDraft = draftKey("video");
  const movement = controls[videoDraft] ?? originalMotion;
  function adjust(patch: MotionControls) {
    setControls(all => ({...all, [key]: {...movement, ...patch}}));
  }
  const endFee = video && movement.end ? info?.input_fee ?? 0 : 0;
  const priced = info && withAudioPrice(info, movement.audio);
  const basePrice = priced?.estimates[seconds];
  const price = basePrice == null ? undefined : basePrice + endFee;
  const endChoices = scenes.flatMap((scene, i) => scene.images.map((image, j) => ({
    file: image.file, name: "Shot " + (i+1) + " · Image " + (j+1),
  })));
  const [unreadableEnd, setUnreadableEnd] = useState("");
  const absentEnd = movement.end && !endChoices.some(item => item.file === movement.end);
  const missingEnd = absentEnd || (!!movement.end && unreadableEnd === movement.end);
  const incompatibleAspect = !!info?.aspect_ratios?.length && !info.aspect_ratios.includes(settings.aspect);
  const unsupportedMotion = incompatibleAspect || (movement.end && (!info?.supports_last_frame || missingEnd)) ||
    (movement.audio != null && !info?.supports_audio);
  const textOnly = video && (textModes[key] ?? !frame);
  const frameLayers = frame?.meta.context?.layers;
  const clipLayers = priorClip?.context?.layers;
  const useSavedText = !!priorClip && !priorClip.source_images.length && !!clipLayers;
  const choice: MotionDraft = textOnly ? { basis: useSavedText && motion[key]?.basis !== "current" ? "clip" : "current" } :
    motion[key] ?? { basis: clipLayers ? "clip" : "frame" };
  const changeMotion = (patch: MotionDraft) => setMotion(all => ({ ...all, [key]: patch }));
  const inherited = choice.basis === "current" ? sc?.applied_direction :
    choice.basis === "custom" ? (choice.custom ? { custom: choice.custom } : {}) :
    choice.basis === "clip" ? clipLayers : frameLayers;
  const context = { basis: choice.basis, layers: inherited ?? {},
    ...(textOnly ? { scene_id: sc?.id, shot_id: shotId } : {}),
    parent_clip: choice.basis === "clip" ? priorClip?.id : undefined };
  const activeLayers = Object.values(context.layers).filter(Boolean).length;
  const frameName = typeof frame?.meta.character_name === "string" ? frame.meta.character_name : characters.find(c => c.id === frame?.meta.character_id)?.name;
  const references = Array.isArray(frame?.meta.reference_images) ? frame.meta.reference_images : [];
  const skipped = Array.isArray(frame?.meta.skipped_references) ? frame.meta.skipped_references : [];
  const originalLayers = clipLayers ?? frameLayers ?? {};
  const frameRole = info?.supports_i2v === false ? "Frame skipped" : info?.reference_only ? "Visual reference" : "Starting frame";
  const saved = video ? priorClip?.prompt ?? "" : shot?.direction.text ?? sc?.description ?? "";
  const draft = drafts[key];
  const text = draft?.text ?? saved;
  const motionText = [movement.subject?.trim() && "Subject: " + movement.subject.trim(),
    movement.camera?.trim() && "Camera: " + movement.camera.trim(), text].filter(Boolean).join("\n") || "gentle motion";
  const dirty = !video && text !== saved;
  const collections = [...new Set(assets.data?.flatMap(a => a.tags))].sort();
  const members = assets.data?.filter(a => a.tags.includes(collection)) ?? [];
  const visibleAssets = (collection ? members : assets.data)?.filter(asset =>
    [asset.label, asset.role, ...asset.tags, asset.role === "background" ? "location" : "",
      asset.role === "prop" ? "object product" : ""].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  const characterRefs = character?.reference_images ?? [];
  const memoryViews = sc?.memory_pins?.filter(pin => pin.shot_id === shotId).flatMap(pin =>
    pin.files.map(path => ({ path, label: pin.name + " · v" + pin.version + " · view " +
      ((pin.all_views ?? pin.files).indexOf(path) + 1) }))) ?? [];
  const referenceNames = [
    ...characterRefs.map((_, i) => character!.name + " " + (i + 1)),
    ...memoryViews.map(view => view.label),
    ...(sc?.refs ?? []).filter(r => r.file).map(r => r.label || r.file),
    ...p.refs.map(r => r.label || r.file),
    ...(p.style.reference_image ? ["Project style"] : []),
  ];
  const refCount = referenceNames.length;
  const projectText = direction?.text ?? p.direction?.text ?? "";
  const remaining = Math.min(
    p.beta_media ? budget?.remaining ?? 0 : Infinity,
    p.budget_usd ? p.budget_usd - p.spent_usd : Infinity,
    p.profile_budget_usd ? p.profile_budget_usd - (p.profile_spent_usd ?? 0) : Infinity,
  );
  const budgetPending = p.beta_media && (budgetError || !budget || budget.unavailable);
  const over = !budgetPending && price != null && price > 0 && quantity * price > remaining + 1e-9;
  const source = sc?.shots ?? [];
  const previous = sc && {
    previous_scene: {
      description: sc.description,
      pose: sc.pose,
      style_override: sc.style_override,
      direction: sc.direction,
      active_shot: shotId,
    },
    previous_shots: source,
  };
  const patch = (body: object) => api.patchScene(prof, slug, sc.id, { ...previous, ...body });

  async function run(action: () => Promise<unknown>) {
    if (locked || submitting.current) return;
    submitting.current = true;
    setPending(true);
    try {
      await action();
    } catch (e) {
      toastError(String(e));
    } finally {
      await refresh();
      submitting.current = false;
      setPending(false);
    }
  }
  function focusScene(id: string) {
    setParams({ scene: id }, { replace: true });
    pick("");
    pin("");
    setMode("image");
  }
  function add(kind: "scene" | "shot") {
    setEntry(kind === "scene" && scenes.length === 0 ? p.concept : "");
    setAdding(kind);
    dialog.current?.showModal();
  }
  async function create() {
    if (!entry.trim()) return;
    if (adding === "scene") {
      const created = await api.addScene(prof, slug, { description: entry.trim() });
      focusScene(created.id);
    } else {
      const id = crypto.randomUUID();
      await patch({
        shots: [...source, { id, name: entry.trim(), direction: { mode: "extend", text: "" } }],
        active_shot: id,
      });
      focusScene(sc.id);
    }
    dialog.current?.close();
  }
  async function save() {
    if (!dirty) return;
    if (draft.base !== saved)
      throw new Error("This prompt changed elsewhere. Reset the draft to see the latest version.");
    if (shot) {
      await patch({
        shots: source.map((s) => (s.id === shotId ? { ...s, direction: { ...s.direction, text } } : s)),
      });
    } else {
      if (!text.trim()) throw new Error("Describe the shot first.");
      await patch({ description: text });
    }
    await refresh();
    const refreshed = cache.getQueryData<Project>(["project", prof, slug])?.scenes.find(s => s.id === sc.id);
    const current = shot ? refreshed?.shots?.find(s => s.id === shotId)?.direction.text : refreshed?.description;
    if (current !== text)
      throw new Error("Couldn’t verify the saved prompt. Check the shot before generating.");
    reset();
  }
  function reset() {
    setDrafts((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    });
  }
  function attach(files: FileList) {
    if (!files.length || !sc) return;
    const form = new FormData();
    for (const f of files) form.append("files", f);
    run(() => api.addSceneRefsBulk(prof, slug, sc.id, form));
  }
  async function generate() {
    if (!video) {
      await save();
      props.reviewImage({ model, scene_id: sc.id, active_shot: shotId, additional: true, options: variations, queue: variations > 1 });
    } else if (frame || textOnly) {
      const clip = await api.createClip(prof, slug, {
        text_video: textOnly, source_images: textOnly || !frame ? [] : movement.end ? [frame.file, movement.end] : [frame.file],
        end_frame: !!movement.end, generate_audio: movement.audio, subject: movement.subject, camera: movement.camera,
        prompt: text, model, seconds, motion_context: context,
      });
      await refresh();
      props.reviewVideo(clip.id);
    }
  }
  function remix(confirmed = false) {
    if (!view) return;
    const kind = playing ? "video" : "image";
    const id = draftKey(kind);
    const original = !playing && typeof view.meta.draft === "string" ? view.meta.draft : view.prompt;
    const replaceDraft = drafts[id] && drafts[id].text !== original;
    const fullPrompt = !playing && typeof view.meta.draft !== "string";
    if (!confirmed && (replaceDraft || fullPrompt)) {
      decision.ask({
        title: replaceDraft ? "Replace your draft?" : "Use the full prompt?",
        detail: (replaceDraft ? "Your unsaved draft will be replaced. " : "") +
          (fullPrompt ? "This older image has the full prompt. Check for repeated direction before generating."
            : "The existing result will stay in this shot."),
        accept: replaceDraft ? "Replace draft" : "Use prompt", apply: () => remix(true),
      });
      return;
    }
    setMode(kind);
    if (playing) setTextModes(all => ({...all, [id]: !playing.source_images.length}));
    if (playing) setControls(all => ({ ...all, [id]: originalMotion }));
    if (playing) setMotion(all => ({ ...all, [id]: { basis: clipLayers ? "clip" : "frame" } }));
    setDrafts(current => ({ ...current, [id]: { text: original, base: playing ? "" : shot?.direction.text ?? sc.description } }));
    const prior = models.data?.[view.model];
    if (prior?.kind === kind && !prior.preview_reason) {
      choose(current => ({ ...current, [kind]: view.model }));
      if (playing && "seconds" in playing && prior.estimates[playing.seconds] != null) setLength(playing.seconds);
    }
    setVariations(1);
    requestAnimationFrame(() => document.getElementById("shot-prompt")?.focus());
    toastOk(playing ? "Motion restored. Review direction and model settings before generating." :
      "Prompt restored. Current context and references still apply.");
  }
  function renderTake(t: typeof view) {
    return (
      t &&
      ("source_images" in t ? (
        <video key={t.file} src={file(t.file)} controls playsInline preload="auto" />
      ) : (
        <img src={file(t.file)} alt={t.prompt || "Selected image"} />
      ))
    );
  }
  const sequenceUrl = path + "?tab=sequence" + (sc ? "&scene=" + encodeURIComponent(sc.id) : "");
  const noPrice = models.isError || info?.kind !== mode || info.price_unavailable || price == null ||
    (info.expires_at != null && info.expires_at * 1000 <= Date.now());
  function estimateFor(duration: number, count: number) {
    if (noPrice || !priced || priced.estimates[duration] == null) return "Price unavailable";
    const estimate = count * (plannedPrice(priced, duration, refCount) + endFee);
    return estimate === 0 ? "Free" : "~" + money(estimate);
  }
  const needsProvider =
    providers &&
    ((info?.backend === "runpod" && !providers.has_runpod) ||
      (info?.backend === "openrouter" && !providers.has_openrouter) ||
      (info?.backend === "together" && !providers.has_together));
  const denied = profile?.can_generate === false;
  const canAssist = Object.keys(p.assistant_models ?? {}).length > 0;
  const unsupported = p.private_beta && info && info.backend !== "fake" &&
    (!!info.preview_reason || !(p.beta_media && (info.backend === "openrouter" || info.backend === "wavespeed") && (info.variable === false || info.planned_price != null)));
  const blocked = unsupported || (budgetPending && info?.backend !== "fake") || (!video && !!direction) ||
    locked || denied || noPrice || over || (video ? !!unsupportedMotion ||
      (textOnly ? !info?.supports_text_video || !!movement.end || ![text, movement.subject, movement.camera].some(v => v?.trim())
        : !frame || missingFrame === frame.file) || (choice.basis === "current" && !sc?.applied_direction) : !shot && !text.trim());
  return (
    <div
      className="studio"
      onKeyDown={(e) => {
        if (e.key === "Escape") expand(false);
        if (
          !editing &&
          (e.target as HTMLElement).closest(".take-list,.view-actions") &&
          (e.key === "ArrowLeft" || e.key === "ArrowRight")
        ) {
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      {decision.dialog}
      {repeat.dialog}
      {board && sc && <Storyboard project={p} scene={sc} locked={locked} canPlan={!denied}
        models={models.data} choices={choices} seconds={duration} remaining={budgetPending ? undefined : remaining}
        refresh={refresh} close={() => showBoard(false)}
        open={id => { focusScene(id); showBoard(false); }} />}
      {library && <GenerationLibrary key={`${prof}/${slug}/${library}`} project={p} scene={sc} locked={locked} refresh={refresh}
        exportProject={library === "export"} close={() => openAssets(null)} />}
      <header className="studio-head">
        <div className="crumb">
          <Link to={home} aria-label="Projects">
            <Brand />
          </Link>
          <span>/</span>
          <div className="project-crumb">
            {namedProfile && <Link to={home}>{profile?.name ?? prof}</Link>}
            <button onClick={props.openSettings} title="Project settings and costs">
              <span>{p.name}</span>
              <Icon name="down" size={14} />
            </button>
          </div>
        </div>
        <nav>
          <Link
            aria-current={!editing ? "page" : undefined}
            to={sc ? path + "?scene=" + encodeURIComponent(sc.id) : path}
          >
            <Icon name="spark" />
            Create
          </Link>
          {sc && !editing && <button className="open-board" onClick={() => showBoard(true)}>Storyboard</button>}
          <button className="open-board" onClick={() => openAssets("browse")}>Library</button>
          <Link aria-current={editing ? "page" : undefined} to={sequenceUrl}>
            <Icon name="timeline" />
            Sequence{p.sequence.length > 0 && <small>{p.sequence.length}</small>}
          </Link>
        </nav>
        <div className="head-tools">
          {p.guide && <Link to={path + "/watch"} title="Watch the project guide" aria-label="Watch the project guide">
            <Icon name="play" />
            <span>Guide</span>
          </Link>}
          <Link to={path + "/history"} title="Generation history">
            <Icon name="clock" />
            <span>History</span>
          </Link>
          <Link to={path + "?tab=scenes"} title="Production tools, batch jobs and spending">
            <Icon name="grid" />
            <span>Tools</span>
          </Link>
          <Link className="avatar" title="Provider settings" to={"/" + prof + "/settings"}>
            {(profile?.name || p.name).slice(0, 1).toUpperCase()}
          </Link>
        </div>
      </header>
      {p.job && p.job.status !== "idle" && (p.job.status !== "done" || p.job.has_history || hasPendingCharge(p.job)) && (
        <div className="job-line">
          <JobBanner job={p.job} />
        </div>
      )}
      {editing ? (
        <section className="studio-sequence">{props.children}</section>
      ) : (
        <main className="work-grid">
          <aside className="scene-list" aria-label="Shots">
            <div className="section-line">
              <strong>Shots <small>{scenes.length}</small></strong>
              <button aria-label="New shot" title="New shot" disabled={locked} onClick={() => add("scene")}>
                <Icon name="plus" />
              </button>
            </div>
            <div className="scene-items">
              {scenes.map((s, i) => {
                const thumb = s.images[s.selected_image ?? -1] ?? s.images[0];
                const count = (s.clips ?? []).filter(c => c.status === "completed").length +
                  p.clips.filter(c => c.status === "completed" && !c.meta.take_source &&
                    (c.source_images.length ? s.images.some(image => c.source_images[0] === image.file)
                      : c.context?.scene_id === s.id)).length;
                const images = s.images.length;
                return (
                  <button key={s.id} className="scene-item" aria-pressed={s === sc} title={s.description}
                    aria-label={"Shot " + number(i)} onClick={() => { if (sc !== s) focusScene(s.id); }}>
                    <span className="scene-thumb">
                      {thumb ? <img loading="lazy" src={file(thumb.file)} alt="" /> : <Icon name="photo" />}
                      <b>{number(i)}</b>
                    </span>
                    <span className="shot-info">
                      <strong>Shot {number(i)}</strong>
                      <small>{images ? images + (images === 1 ? " image" : " images") : "No images"}</small>
                      {count > 0 && <small><Icon name="play" size={12} />{count} {count === 1 ? "clip" : "clips"}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
            <Link className="all-projects" to={home}>
              <Icon name="back" /> Projects
            </Link>
          </aside>
          {!sc ? (
            <div className="empty-stage">
              <Icon name="frame" size={36} />
              <h1>What’s the opening shot?</h1>
              <button className="action" onClick={() => add("scene")}>
                Create first shot
              </button>
              {!p.private_beta && <Link to={path + "?tab=scenes"}>Plan shots with AI Director</Link>}
            </div>
          ) : (
            <>
              <section className="screen">
                <div className="section-line">
                  <div className="shot-title">
                    <strong>Shot {number(scenes.indexOf(sc))}</strong>
                    {!!source.length && <Picker label="Current angle" value={shotId ?? ""} disabled={locked}
                      options={[{value: "", label: "Original angle"}, ...source.map(s => ({value:s.id, label:s.name}))]}
                      onChange={id => run(async () => {
                        await patch({ active_shot: id || null });
                        focusScene(sc.id);
                      })} />}
                    <button className="new-angle" title="Try a new angle with the same shot direction"
                      aria-label="Add angle" disabled={locked} onClick={() => add("shot")}>
                      <Icon name="plus" size={15} /><span>Angle</span>
                    </button>
                  </div>
                  <button className="jump-prompt" onClick={() => document.getElementById("shot-prompt")?.focus()}>
                    Prompt
                  </button>
                  <button disabled={locked} onClick={() => props.openDirection(sc.id)}>
                    <Icon name="layers" />
                    Context
                  </button>
                </div>
                <div ref={player} className={"viewer" + (expanded ? " expanded" : "") + (compare && other ? " comparing" : "")}>
                  {view ? (
                    <>
                      {compare && other && renderTake(other)}
                      {renderTake(view)}
                      {compare && other && <div className="compare-labels">
                        <span>Pinned · {takes.indexOf(other) + 1}</span>
                        <span>{takeName(takes.indexOf(view))}</span>
                      </div>}
                      <div className="view-actions">
                        {expanded && other && <>
                          <button aria-label="Previous in preview" onClick={() => step(-1)}><Icon name="left" /></button>
                          <button aria-label="Next in preview" onClick={() => step(1)}><Icon name="right" /></button>
                        </>}
                        <a title="Download take" download href={file(view.file)}>
                          <Icon name="download" />
                        </a>
                        <button
                          aria-label={expanded ? "Exit large preview" : "Expand preview"}
                          onClick={() => expand(!expanded)}
                        >
                          <Icon name={expanded ? "close" : "expand"} />
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="empty-stage canvas-start">
                      <span className="canvas-format">{settings.aspect} · {settings.width} × {settings.height}</span>
                      <strong>Start with a prompt or image</strong>
                      <span>Generate a frame, then choose Animate to make a clip.</span>
                      <button onClick={() => upload.current?.click()} disabled={locked}>
                        <Icon name="upload" />
                        Import an image
                      </button>
                    </div>
                  )}
                </div>
                {compare && other && view && <details className="take-differences">
                  <summary>{other.prompt === view.prompt ? "Same prompt" : "Compare prompts"} · {takeCost(other)} / {takeCost(view)}</summary>
                  <div>{[other, view].map(t => <section key={t.file}>
                    <b>{takeName(takes.indexOf(t))} · {label(t.model)}</b>
                    <p>{t.prompt}</p>
                  </section>)}</div>
                </details>}
                <div className="under-screen">
                  <span>
                    {view && takeName(takes.indexOf(view)) + " · " + label(view.model)}{" "}
                    {view &&
                      (playing
                        ? " · " + (playing.duration_s ?? seconds).toFixed(1) + "s"
                        : typeof view.meta.aspect === "string" ? " · " + view.meta.aspect : "")}
                  </span>
                  {frame && !playing && !frame.meta.imported && !frame.inpainted_from && frame.prompt &&
                    <button disabled={locked || denied}
                      onClick={() => repeat.open(() => api.upgradeImage(prof, slug, sc.id, frame.index,
                        { model: frame.model, repeat_from: frame.file }))}
                      aria-label="Use saved inputs" title="Review the saved prompt, references, format and model">Repeat</button>}
                  {(view?.prompt || clipInput) && <button onClick={() => remix()}
                    disabled={pending || (playing ? !frame && !priorClip?.context?.scene_id : shot?.direction.mode === "exclude")}
                    title={playing ? "Reuse the motion and available model settings" :
                      "Edit the prompt with current memory and references"}>{playing ? "Remix clip" : "Remix"}</button>}
                  {priorClip && <>
                    <button disabled={locked} aria-pressed={priorClip.kept}
                      onClick={() => run(() => api.keepClip(prof, slug, priorClip.id, !priorClip.kept))}>
                      {priorClip.kept ? "Kept" : "Keep clip"}</button>
                    <button disabled={locked || (!frame && !priorClip.context?.scene_id)}
                      title="Extract the last frame to start a separate clip"
                      onClick={() => run(async () => {
                        const result = await api.lastFrame(prof, slug, priorClip.id,
                          {scene:sc.id, shot:shotId, file:priorClip.file, created_at:priorClip.created_at});
                        pin(""); pick(result.file); setMode("video");
                        toastOk("Last frame ready. Review a new clip when you’re ready.");
                      })}>Continue from last frame</button>
                  </>}
                  {playing ? (
                    <button
                      disabled={locked}
                      onClick={() =>
                        run(async () => {
                          if ("takeIndex" in playing) {
                            await api.appendTake(
                              prof,
                              slug,
                              sc.id,
                              playing.takeIndex,
                              playing.file,
                              playing.created_at,
                            );
                          } else
                            await api.setSequence(
                              prof,
                              slug,
                              [...p.sequence, playing.id],
                              p.sequence,
                              [...p.sequence.map((_, i) => p.sequence_trims?.[i] ?? null), null],
                              p.sequence_trims ?? [],
                              [...p.sequence.map((_, i) => p.sequence_volumes?.[i] ?? 100), 100],
                              p.sequence_volumes ?? [],
                              undefined,
                              p.sequence_history?.revision,
                            );
                          toastOk("Added to sequence");
                        })
                      }
                    >
                      <Icon name="plus" />
                      Add to sequence
                    </button>
                  ) : (
                    frame && (
                      <>
                        <button
                          aria-pressed={!!frame.meta.favorite}
                          disabled={locked} onClick={() => run(() => api.favoriteImage(prof, slug, sc.id,
                            frame.file, frame.created_at, !frame.meta.favorite))}>
                          {frame.meta.favorite ? "★ Favorite" : "☆ Favorite"}
                        </button>
                        {!video && <button disabled={locked} onClick={() => refineDialog.current?.showModal()}>Refine image</button>}
                        <button
                          disabled={locked || selected === frame}
                          onClick={() =>
                            run(() => api.select(prof, slug, sc.id, frame.index, shotId, sc.selected_image))
                          }
                        >
                          <Icon name="check" />
                          {selected === frame ? "Selected" : "Select frame"}
                        </button>
                        <button className="animate-frame"
                          onClick={() => {
                            setMode("video");
                            document.getElementById("shot-prompt")?.focus();
                          }}
                        >
                          <Icon name="video" />
                          Animate
                        </button>
                      </>
                    )
                  )}
                </div>
                {compare && other && playing && "source_images" in other && <div className="motion-compare">
                  <button onClick={() => {
                    const videos = Array.from(player.current?.querySelectorAll("video") ?? []);
                    for (const v of videos) { v.pause(); v.currentTime = 0; }
                    Promise.all(videos.map(v => v.play())).catch(() => {
                      videos.forEach(v => v.pause());
                      toastError("Could not play both clips. Check the video files.");
                    });
                  }}>Restart both</button>
                  {[other, playing].map(clip => <div key={clip.file}>
                    {clip.source_images[0] && <img alt="Parent frame" src={file(clip.source_images[0])} />}
                    <b>{label(clip.model)} · {clip.duration_s?.toFixed(1)}s
                      {typeof clip.meta.output_size === "string" && " · " + clip.meta.output_size}</b>
                    <p>{"id" in clip ? clip.meta.video_input?.prompt || clip.prompt : clip.prompt}</p>
                    <a download href={file(clip.file)}>Download</a>
                  </div>)}
                </div>}
                <div className="section-line take-controls">
                  <strong>
                    {stills.length} {stills.length === 1 ? "image" : "images"} · {clips.length} {clips.length === 1 ? "clip" : "clips"}
                  </strong>
                  <button onClick={() => openAssets("export")} title="Choose original clips for CapCut or another editor">
                    <Icon name="download" /> Export clips
                  </button>
                  {view && <button onClick={() => { showHistory(true); historyDialog.current?.showModal(); }}>Details</button>}
                  {other && (
                    <>
                      <button title="Previous take" aria-label="Previous take" onClick={() => step(-1)}>
                        <Icon name="left" />
                      </button>
                      <button title="Next take" aria-label="Next take" onClick={() => step(1)}>
                        <Icon name="right" />
                      </button>
                      <button aria-pressed={compare} onClick={() => toggleComparison()}>
                        <Icon name="compare" />
                        {compare ? "Single view" : "Compare"}
                      </button>
                    </>
                  )}
                </div>
                {frame && !playing && !video && <dialog className="take-history" ref={refineDialog} aria-label="Refine image">
                  <form key={frame.file} onSubmit={event => {
                    event.preventDefault();
                    const instruction = String(new FormData(event.currentTarget).get("instruction") ?? "").trim();
                    if (!instruction || incompatibleRegion || (region && !region.mask)) return;
                    refineDialog.current?.close();
                    props.reviewImage({ model, scene_id: sc.id, active_shot: shotId, additional: true,
                      options: region ? 1 : variations, queue: !region && variations > 1,
                      refine: { file: frame.file, instruction, mask: region?.mask } });
                  }}>
                    <div className="section-line"><b>Refine image · {label(model)}</b>
                      <button type="button" onClick={() => refineDialog.current?.close()}>Close</button></div>
                    {region ? <>
                      <RegionMask source={file(frame.file)} mask={region.mask}
                        change={mask => setRegion({ ...region, mask })} />
                      <button type="button" onClick={() => setRegion(null)}>Discard mask</button>
                      {incompatibleRegion ? <p role="alert">Switch back to {label(region.model)} or discard the mask to refine the full image.</p>
                        : <p>Paint the area to change. Inverted colors show the selection. Review one edit at a time.</p>}
                    </> : <>
                      <img src={file(frame.file)} alt="Image to refine" style={{width:"100%",height:"24vh",objectFit:"contain"}} />
                      <p>This frame is the only reference. The model can redraw the entire image.</p>
                      {info?.supports_mask ? <button type="button"
                        onClick={() => setRegion({ file: frame.file, model, mask: "" })}>Edit region</button>
                        : <p>Region editing is unavailable with this model.</p>}
                    </>}
                    <label>What should change?<textarea name="instruction" maxLength={4000} required /></label>
                    {!info?.max_refs ? <p>Choose an image model that accepts a reference first.</p> :
                      <button disabled={locked || denied || noPrice || !!unsupported || !!incompatibleRegion ||
                        (region ? !region.mask || (price != null && price > 0 && price > remaining + 1e-9) : over)}>
                        {region ? "Review region edit" : `Review ${variations} ${variations === 1 ? "image" : "images"}`}
                      </button>}
                  </form>
                </dialog>}
                <dialog ref={historyDialog} className="take-history" aria-label="Take history" onClose={() => showHistory(false)}>
                  <div className="section-line"><strong>Take history</strong>
                    <button onClick={() => historyDialog.current?.close()}>Close</button></div>
                  {historyOpen && view && !denied && typeof view.meta.cost_usd === "number" && view.meta.cost_usd > 0 &&
                    (priorClip && clipInput && clipInput.frame_role !== "skipped" && clipInput.aspect === settings.aspect ?
                      <ModelCatalog key={view.file} project={p} kind="video" value={view.model} quantity={1}
                        saved={{ aspect: clipInput.aspect, disabled: locked, video: clipInput }} duration={clipInput.seconds}
                        refs={0} textOnly={clipInput.frame_role === "none"} endFrame={!!clipInput.end_frame}
                        audio={clipInput.generate_audio} remaining={budgetPending ? undefined : remaining}
                        onChange={model => {
                          historyDialog.current?.close();
                          props.reviewVideo(priorClip.id, { model, compare_from: view.file });
                        }} /> :
                      !playing && frame && !frame.inpainted_from && frame.prompt && typeof frame.meta.aspect === "string" &&
                      Array.isArray(frame.meta.reference_hashes) &&
                      <ModelCatalog key={view.file} project={p} kind="image" value={view.model} quantity={1}
                        saved={{ aspect: frame.meta.aspect, disabled: locked }} refs={frame.meta.reference_hashes.length}
                        textOnly={false} endFrame={false} remaining={budgetPending ? undefined : remaining}
                        onChange={model => {
                          historyDialog.current?.close();
                          repeat.open(() => api.upgradeImage(prof, slug, sc.id, frame.index, { model, compare_from: frame.file }));
                        }} />)}
                  {takes.map((t,i) => <article key={t.file}>
                    <div className="section-line">
                      <button disabled={t === anchor} onClick={() => { pick(t.file); historyDialog.current?.close(); }}>
                        {takeName(i)} · {label(t.model)}
                      </button>
                      <a download href={file(t.file)}>Download</a>
                    </div>
                    <small>{new Date(t.created_at).toLocaleString()}
                      {t.file && " · " + resultCost(t.meta.cost_usd ?? t.meta.original_cost_usd, t.meta.reserved_usd)}</small>
                    {"id" in t && t.meta.video_input ? <>
                      <p>{t.meta.video_input.prompt}</p>
                      <small>{t.meta.video_input.seconds}s · {t.meta.video_input.aspect} · {t.meta.video_input.resolution}</small>
                    </> : <p>{t.prompt || "Imported media"}</p>}
                  </article>)}
                </dialog>
                {frame && !playing && typeof parentImage === "string" && stills.some(t => t.file === parentImage) &&
                  <button onClick={() => { pin(parentImage); pick(frame.file); }}>Compare with original</button>}
                <div className="take-list" hidden={!takes.length}>
                  {takes.map((t, i) => (
                    <button
                      key={t.file}
                      title={t === anchor ? "Pinned for comparison" : label(t.model)}
                      disabled={t === anchor}
                      draggable={!("source_images" in t)}
                      onDragStart={e => {
                        if ("source_images" in t) { e.preventDefault(); return; }
                        e.dataTransfer.setData("application/x-sceneforge-take", t.file);
                      }}
                      aria-label={"View " + takeName(i).toLowerCase()}
                      aria-pressed={t === view}
                      onClick={() => {
                        pick(t.file);
                        setMode("source_images" in t ? "video" : "image");
                      }}
                    >
                      {"source_images" in t ? (
                        <>
                          <video muted playsInline preload="metadata" src={file(t.file) + "#t=0.001"} />
                          <Icon name="play" />
                        </>
                      ) : (
                        <img src={file(t.file)} draggable={false} alt="" />
                      )}
                      <span className="take-number">{t.meta.favorite ? "★ " : ""}{t === anchor ? "Pinned" : takeName(i)}</span>
                      {t === selected && (
                        <b>
                          <Icon name="check" size={13} />
                        </b>
                      )}
                    </button>
                  ))}
                  <button className="import-frame" disabled={locked} onClick={() => upload.current?.click()}>
                    <Icon name="upload" />
                    Import
                  </button>
                  <input
                    hidden
                    ref={upload}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const body = new FormData();
                      body.set("file", f);
                      body.set("active_shot", shotId ?? "");
                      run(() => api.importImage(prof, slug, sc.id, body));
                      e.target.value = "";
                    }}
                  />
                </div>
              </section>
              <aside
                className={"composer" + (drag ? " dragging" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!video) setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  if (video) return;
                  const take = stills.find(t => t.file === e.dataTransfer.getData("application/x-sceneforge-take"));
                  if (take) {
                    run(async () => {
                      const result = await fetch(file(take.file));
                      if (!result.ok) throw new Error("Could not load the reference.");
                      const data = new FormData();
                      data.append("files", await result.blob(), "take-" + (take.index + 1) + ".png");
                      await api.addSceneRefsBulk(prof, slug, sc.id, data);
                    });
                  } else attach(e.dataTransfer.files);
                }}
              >
                <div className="composer-fields">
                <div className="mode">
                  <button aria-pressed={!video} onClick={() => setMode("image")}>
                    <Icon name="photo" />
                    Image
                  </button>
                  <button aria-pressed={video} onClick={() => setMode("video")}>
                    <Icon name="video" />
                    Video
                  </button>
                </div>
                {video && <section className="motion-context" aria-label="Video direction">
                  {frame && (info?.supports_text_video || textOnly) && <label className="text-mode">
                    <input type="checkbox" checked={textOnly} disabled={locked}
                      onChange={e => setTextModes(all => ({...all, [key]:e.target.checked}))} /> Text to video · omit frame
                  </label>}
                  {incompatibleAspect && <span role="alert">Choose a supported project format · {info?.aspect_ratios?.join(" or ")}</span>}
                  {textOnly && <small>{!info?.supports_text_video ? "Choose a text-to-video model or select an image." :
                    movement.end ? "Remove the ending frame to use text only." :
                    "No images will be sent. Describe your shot in the motion prompt."}</small>}
                  {frame && !textOnly && <div className="motion-source">
                    <img key={frame.file} src={file(frame.file)} alt="Source frame"
                      onLoad={() => setMissingFrame("")} onError={() => setMissingFrame(frame.file)} />
                    <div>
                      <strong>{frameRole} · {label(frame.model)}</strong>
                      {frameName && <small>Character · {frameName}</small>}
                      {!frameName && typeof frame.meta.character_id === "string" && <small>Original character unavailable</small>}
                      {info?.reference_only && <small>The video may start on a different frame.</small>}
                      {info?.supports_i2v === false && <small>This model uses no image input.</small>}
                      {missingFrame === frame.file && <small role="alert">Missing {frame.file}. Select another frame or import a replacement.</small>}
                    </div>
                  </div>}
                  {!textOnly && frame?.meta.continued_from != null && <small>New continuation clip from an extracted last frame.</small>}
                  {priorClip?.context?.continued_from && <small>Continued from {priorClip.context.continued_from.id}</small>}
                  {((!textOnly && info?.supports_last_frame) || movement.end) && <label>Ending frame
                    <select aria-label="Ending frame" disabled={locked} value={movement.end ?? ""}
                      onChange={e => adjust({end:e.target.value})}>
                      <option value="">No ending frame</option>
                      {absentEnd && <option value={movement.end}>Unavailable</option>}
                      {endChoices.map(item => <option key={item.file} value={item.file}>{item.name}</option>)}
                    </select>
                    {!!endFee && <small>Ending frame adds {money(endFee)} to this clip.</small>}
                    {movement.end && !absentEnd && <img key={movement.end} className="end-preview" hidden={!!missingEnd}
                      src={file(movement.end)} alt="Ending frame preview"
                      onLoad={() => setUnreadableEnd("")} onError={() => setUnreadableEnd(movement.end!)} />}
                    {movement.end && (!info?.supports_last_frame || missingEnd) &&
                      <span role="alert">{missingEnd ? "Ending frame unavailable. Choose another image or select No ending frame."
                          : "Remove the ending frame or choose a compatible model."}</span>}
                  </label>}
                  {(info?.supports_audio || movement.audio != null) && <label>Generated audio
                    <select aria-label="Generated audio" disabled={locked} value={movement.audio == null ? "" : String(movement.audio)}
                      onChange={e => adjust({audio:e.target.value === "" ? undefined : e.target.value === "true"})}>
                      <option value="">Model default</option><option value="true">On</option><option value="false">Off</option>
                    </select>
                    {!info?.supports_audio && <span role="alert">Restore the model default or switch back to a compatible model.</span>}
                  </label>}
                  <label>Visual direction
                    <select aria-label="Visual direction" value={choice.basis} disabled={locked}
                      onChange={e => changeMotion({ basis: e.target.value as MotionDraft["basis"],
                        custom: choice.custom ?? Object.values(context.layers).join("\n") })}>
                      {clipLayers && (!textOnly || useSavedText) && <option value="clip">Saved with this clip</option>}
                      {frame && !textOnly && <option value="frame">{frame.meta.imported ? "Saved at import" : frameLayers ? "Saved with the frame" : "Motion only"}</option>}
                      <option value="current">Current project and shot</option>
                      {!textOnly && <option value="custom">Override for this clip</option>}
                    </select>
                  </label>
                  {!textOnly && !!frame?.meta.imported && <small>Original image instructions are unknown. Import settings reflect this project.</small>}
                  {frame && !textOnly && !frameLayers && !frame.meta.imported && <small>This frame has no saved direction.</small>}
                  {choice.basis === "current" && shot?.locked_layers != null && <small>This shot keeps its locked layers.</small>}
                  {choice.basis === "custom" && <textarea aria-label="One-time visual direction" maxLength={16000}
                    placeholder="Leave empty for motion only" value={choice.custom ?? ""} disabled={locked}
                    onChange={e => changeMotion({ basis: "custom", custom: e.target.value })} />}
                  <details className="memory" key={key + choice.basis} open={choice.basis === "current" || choice.basis === "custom"}>
                    <summary>Compare inputs · {activeLayers} active {activeLayers === 1 ? "layer" : "layers"}</summary>
                    {JSON.stringify(originalLayers) !== JSON.stringify(context.layers) &&
                      <p><b>Before</b> · {Object.values(originalLayers).join("\n") || "Motion only"}</p>}
                    {Object.entries(context.layers).map(([scope, value]) => value &&
                      <p key={scope}><b>{layerName(scope)}</b> · {value}</p>)}
                    <p><b>Proposed prompt</b> · {[...Object.values(context.layers), motionText].filter(Boolean).join("\n")}</p>
                    {!textOnly && !!references.length && <p>Used to create the image · {references.join(", ")}. These files are not sent separately.</p>}
                    {!textOnly && !!skipped.length && <p>Skipped when creating the image · {skipped.join(", ")}</p>}
                    {clipInput && <p><b>Previous clip</b> · {clipInput.model} · {clipInput.seconds}s · {clipInput.aspect} · {clipInput.resolution}
                      {"\n"}{clipInput.prompt}</p>}
                  </details>
                </section>}
                {video && <div className="motion-fields">
                  <label>Subject action<input maxLength={1000} disabled={locked} placeholder="The boat turns toward shore"
                    value={movement.subject ?? ""} onChange={e => adjust({subject:e.target.value})} /></label>
                  <label>Camera movement<input maxLength={1000} disabled={locked} placeholder="Describe a camera move"
                    value={movement.camera ?? ""} onChange={e => adjust({camera:e.target.value})} /></label>
                  <div>{(info?.backend === "fake" ? previewMoves : cameraMoves).map(move => <button key={move} disabled={locked} aria-pressed={movement.camera === move}
                    onClick={() => adjust({camera: movement.camera === move ? "" : move})}>{move}</button>)}</div>
                </div>}
                {canAssist && assistant === key && sc && <CreativeAssistant key={key} prof={prof} slug={slug}
                  models={p.assistant_models}
                  scene={sc.id} shot={shotId} mode={mode} draft={text} close={() => openAssistant("")}
                  apply={suggestion => {
                    setDrafts(current => ({ ...current, [key]: {text: suggestion, base: draft?.base ?? saved} }));
                    openAssistant("");
                  }} />}
                {sc && <MemoryPicker key={JSON.stringify([prof, slug, sc.id, shotId, mode])}
                  prof={prof} slug={slug} scene={sc} frame={frame?.file} video={video}
                  count={refCount} limit={info?.max_refs ?? 0} disabled={locked}
                  run={run} pick={pick} />}
                <div className="prompt">
                  <div className="section-line">
                    <label htmlFor="shot-prompt">
                      {video ? "Motion prompt" : shot ? "Angle direction" : "Prompt"}
                    </label>
                    {canAssist && <button disabled={locked || denied || (!video && (!!direction || shot?.direction.mode === "exclude"))}
                      onClick={() => openAssistant(key)}>Assistant</button>}
                    {draft && <button onClick={reset}>Reset</button>}
                    {dirty && (
                      <button disabled={locked} onClick={() => run(save)}>
                        Save
                      </button>
                    )}
                  </div>
                  <textarea
                    id="shot-prompt"
                    disabled={pending || (!video && shot?.direction.mode === "exclude")}
                    maxLength={!video && shot ? 4000 : undefined}
                    placeholder={
                      video
                        ? "Describe the action and camera movement…"
                        : shot
                          ? "Describe how this angle differs…"
                          : "Describe the shot…"
                    }
                    value={text}
                    onChange={(e) =>
                      setDrafts({ ...drafts, [key]: { text: e.target.value, base: draft?.base ?? saved } })
                    }
                    onKeyDown={(e) => {
                      if (!blocked && (e.metaKey || e.ctrlKey) && e.key === "Enter") run(generate);
                    }}
                  />
                  {video && (info?.backend === "openrouter" || info?.backend === "wavespeed") &&
                    <MotionCues text={text} disabled={locked}
                      edit={text => setDrafts({ ...drafts, [key]: { text, base: draft?.base ?? saved } })} />}
                  {shot && !video && (
                    <small>
                      {shot.direction.mode === "exclude"
                        ? "Angle direction excluded. Change it in Context."
                        : sc.description}
                    </small>
                  )}
                </div>
                <div className="model-field">
                  <ModelCatalog project={p} refs={refCount} quantity={variations}
                    textOnly={textModes[videoDraft] ?? !frame} endFrame={!!movement.end} audio={movement.audio}
                    kind={mode} value={model} duration={video ? seconds : length} remaining={budgetPending ? undefined : remaining}
                    onChange={(id, kind) => {
                      setMode(kind);
                      choose({ ...choices, [kind]: id });
                      if (kind === "video") {
                        const preferred = video ? seconds : length;
                        setLength(preferred != null && models.data?.[id].estimates[preferred] != null ? preferred : undefined);
                      }
                    }} />
                  <div className="format">
                    <Picker label="Project aspect ratio" disabled={locked} value={settings.aspect}
                      options={[{value:"9:16", label:"9:16", detail:"Portrait"}, {value:"16:9", label:"16:9", detail:"Landscape"}]}
                      onChange={aspect => decision.ask({
                        title: "Switch to " + aspect + "?",
                        detail: "New images and clips in this project will use the new format. Existing files keep their dimensions.",
                        accept: "Change format",
                        apply: () => run(() => api.patchProject(prof, slug, { aspect, previous_aspect: settings.aspect })),
                      })} />
                    {video ? (
                      <Picker label="Duration" value={String(seconds)} disabled={locked}
                        options={Object.keys(info?.estimates ?? {}).map(s => ({
                          value:s, label:s + (s === "1" ? " second" : " seconds"),
                          detail: estimateFor(Number(s), 1),
                        }))} onChange={s => setLength(Number(s))} />
                    ) : (
                      <Picker label="Image variations" value={String(variations)} disabled={locked}
                        options={[1,2,3,4].map(n => ({value:String(n), label:n + (n === 1 ? " image" : " images"),
                          detail:estimateFor(seconds, n)}))} onChange={n => setVariations(Number(n))} />
                    )}
                  </div>
                  {info?.backend === "wavespeed" &&
                    <small>WaveSpeed receives your starting image and prompt for a silent clip at the selected duration.</small>}
                  {video && priced?.backend === "openrouter" &&
                    <ClipModes model={priced} seconds={seconds} change={setLength} disabled={locked}
                      quote={s => estimateFor(s, 1)} />}
                  {info?.backend === "fake" && (
                    <small>{video
                      ? "Free non-AI preview. Only the camera moves. Choose a preset or try the default slow push in."
                      : "Free non-AI preview. Compare sample landscapes to try the workflow. They won’t depict your subject."}</small>
                  )}
                  {info?.backend === "local" && (
                    <small>Local camera movement over this still via Ollama and FFmpeg.</small>
                  )}
                </div>
                {!video && (
                  <details className="memory" open={showMemory} onToggle={e => setShowMemory(e.currentTarget.open)}>
                    <summary>Saved context{character ? " · " + character.name : layers.length ? " · " + layers.map(([scope]) => layerName(scope)).join(", ") : ""}</summary>
                    <p>Changes apply to future images. Review the final prompt and references before generating.</p>
                    {characters.length > 0 && (
                      <label>Character for this shot
                        <select disabled={locked} value={sc.character_id ?? ""} onChange={event => {
                          const id = event.target.value;
                          run(() => patch({ character_id: id || null, previous_character_id: sc.character_id }));
                        }}>
                          <option value="">None</option>
                          {characters.map(c => <option key={c.id} value={c.id}>{c.name} · {c.id.startsWith("pchar-") ? "Profile" : "Project"}</option>)}
                        </select>
                      </label>
                    )}
                    {character && <p>{character.description} · {character.reference_images.length} reference images</p>}
                    {character?.reference_images.length === 0 && <p>Add a character image to include this character in generation.</p>}
                    {namedProfile && <Link to={home + "#characters"}>Manage profile characters</Link>}
                    {p.saved_profile_direction && shot?.locked_layers == null && <p>This restored project keeps the profile direction from its backup.</p>}
                    {shot?.locked_layers != null && <strong>This shot uses a saved copy of shared direction.</strong>}
                    {layers.map(([scope, value]) => <div key={scope}><strong>{layerName(scope)}</strong><p>{value}</p></div>)}
                    {style && <div><strong>Visual style</strong><p>{style}</p></div>}
                    {!layers.length && !style && <p>No shared direction applied.</p>}
                    <button disabled={locked} onClick={() => props.openDirection(sc.id)}>Edit shot and angle context</button>
                    {p.direction && p.direction.mode !== "exclude" && (
                      <div className="shared-direction">
                        <CreativeDetails scope="project" value={direction?.details ?? p.direction.details}
                          onChange={details => setDirection({ text: direction?.text ?? p.direction!.text, details,
                            base: direction?.base ?? p.direction })} />
                        <label htmlFor="studio-direction">Direction for all shots</label>
                        <textarea id="studio-direction" maxLength={4000} disabled={locked}
                          placeholder="Lighting, location, palette or details to keep across shots"
                          value={direction?.text ?? p.direction.text}
                          onChange={e => setDirection({ ...direction, text: e.target.value, base: direction?.base ?? p.direction })} />
                        <button disabled={locked || !projectText.trim() || memories.isLoading ||
                          memories.data?.some(m => m.text === projectText.trim())}
                          onClick={() => run(async () => {
                            await api.savePrompt(prof, { text: projectText.trim(), tags: ["direction"], model: "" });
                            await cache.invalidateQueries({ queryKey: ["prompts", prof] });
                            toastOk("Direction saved for reuse across projects");
                          })}>Save text to profile library</button>
                        {memories.isError && <p>Could not load saved direction.</p>}
                        {!!memories.data?.length && <details>
                          <summary>Reusable direction · {memories.data.length}</summary>
                          <p>Append text to your draft, then save direction to apply it to all shots.</p>
                          {memories.data.map(entry => {
                            const next = [projectText.trim(), entry.text].filter(Boolean).join("\n");
                            return <div className="memory-entry" key={entry.id}>
                              <p>{entry.text}</p>
                              <div className="row">
                                <button disabled={locked || next.length > 4000 || projectText.includes(entry.text)}
                                  onClick={() => setDirection({ ...direction, text: next, base: direction?.base ?? p.direction })}>
                                  {next.length > 4000 ? "Over 4,000 characters" : projectText.includes(entry.text) ? "Already included" : "Append to draft"}
                                </button>
                                <button disabled={locked} onClick={() => {
                                  decision.ask({
                                    title: "Remove saved direction?", detail: "Existing projects will keep their copies.",
                                    accept: "Remove", destructive: true, apply: () => run(async () => {
                                      await api.deletePrompt(prof, entry.id);
                                      await cache.invalidateQueries({ queryKey: ["prompts", prof] });
                                    }),
                                  });
                                }}>Remove</button>
                              </div>
                            </div>;
                          })}
                        </details>}
                        {direction && <div className="row">
                          <button disabled={locked} onClick={() => run(async () => {
                            await api.patchProject(prof, slug, {
                              direction: { ...direction.base, text: direction.text, details: direction.details ?? direction.base?.details },
                              previous_direction: direction.base,
                            });
                            setDirection(undefined);
                            toastOk("Project direction saved");
                          })}>Save direction</button>
                          <button disabled={locked} onClick={() => setDirection(undefined)}>Reset</button>
                        </div>}
                      </div>
                    )}
                    <button disabled={locked} onClick={props.openSettings}>Project settings</button>
                    {sc.prompt_preview && <details><summary>Saved image prompt</summary><p>{sc.prompt_preview}</p></details>}
                  </details>
                )}
                <div className="inputs" hidden={video && (!!frame || textOnly)}>
                  <label>{video ? "Start frame" : "References" + (refCount ? ` · ${refCount}` : "")}</label>
                  <div className="ref-strip">
                    {video ? (
                      frame ? (
                        <img src={file(frame.file)} alt="Start frame" />
                      ) : (
                        <span>Start with an image. <button onClick={() => setMode("image")}>Create image</button>
                          <button disabled={locked} onClick={() => upload.current?.click()}>Import</button></span>
                      )
                    ) : (
                      <>
                        {characterRefs.map(ref => (
                          <img key={ref} src={character?.id.startsWith("pchar-") ? profileMedia(prof, ref) : file(ref)}
                            alt={character?.name} title={"Character · " + character?.name} />
                        ))}
                        {memoryViews.map(({ path, label }, i) => (
                          <img key={path + i} src={file(path)} alt={label} title={label} />
                        ))}
                        {sc.refs.map((r, i) => r.file && (
                          <button
                            key={r.file}
                            disabled={locked}
                            aria-label={"Remove reference " + r.label}
                            onClick={() => run(() => api.deleteSceneRef(prof, slug, sc.id, i))}
                          >
                            <img src={file(r.file)} alt={r.label} />
                            <Icon name="close" size={14} />
                          </button>
                        ))}
                        {p.refs.map((r, i) => (
                          <button key={r.file} disabled={locked} title={"All shots · " + r.label}
                            aria-label={"Remove project reference " + r.label}
                            onClick={() => {
                              decision.ask({
                                title: "Remove " + (r.label || "this reference") + "?",
                                detail: "This will remove it from every shot in this project.",
                                accept: "Remove reference", destructive: true,
                                apply: () => run(() => api.deleteProjectRef(prof, slug, i, r.file)),
                              });
                            }}>
                            <img src={file(r.file)} alt={r.label} />
                            <Icon name="close" size={14} />
                          </button>
                        ))}
                        {p.style.reference_image && <img src={file(p.style.reference_image)} alt="Project style" />}
                        <button
                          disabled={locked}
                          aria-label="Add references"
                          onClick={() => refs.current?.click()}
                        >
                          <Icon name="plus" size={20} />
                        </button>
                        {refCount === 0 && (
                          <span>
                            Drop images or <button onClick={() => refs.current?.click()}>browse</button>
                          </span>
                        )}
                        <input
                          type="file"
                          hidden
                          multiple
                          accept="image/*"
                          ref={refs}
                          onChange={(e) => {
                            if (e.target.files) attach(e.target.files);
                            e.target.value = "";
                          }}
                        />
                      </>
                    )}
                  </div>
                  {!video && (
                    <details className="memory" open={showLibrary} onToggle={e => setShowLibrary(e.currentTarget.open)}>
                      <summary>Visual library</summary>
                      <p>Save images for reuse across {namedProfile ? "this profile’s projects" : "your personal projects"}.</p>
                      {frame && <div className="scope-switch">
                        <button type="button" aria-pressed={!saveFrame} onClick={() => setSaveFrame(false)}>Upload</button>
                        <button type="button" aria-pressed={saveFrame} onClick={() => setSaveFrame(true)}>Current frame</button>
                      </div>}
                      <form onSubmit={event => {
                        event.preventDefault();
                        const form = event.currentTarget;
                        const data = new FormData(form);
                        run(async () => {
                          if (saveFrame && frame) {
                            const response = await fetch(file(frame.file));
                            if (!response.ok) throw new Error("Could not load this frame.");
                            data.set("file", await response.blob(), "frame.png");
                          }
                          await api.addAsset(prof, data);
                          form.reset();
                          setCollection(String(data.get("tags") ?? "").split(",")[0].trim());
                          setFilter("");
                          await cache.invalidateQueries({ queryKey: ["assets", prof] });
                          toastOk("Saved to visual library");
                        });
                      }}>
                        <input type="text" name="label" required maxLength={100} placeholder="Reference name" aria-label="Reference name" />
                        <select name="role" aria-label="Reference category">
                          <option value="style">Style or colour reference</option>
                          <option value="logo">Logo</option>
                          <option value="background">Location</option>
                          <option value="prop">Product or object</option>
                          <option value="other">Other visual</option>
                        </select>
                        <input type="text" name="tags" maxLength={160} list="collection-names"
                          placeholder="Collections, separated by commas" aria-label="Collections" />
                        <datalist id="collection-names">{collections.map(c => <option key={c} value={c} />)}</datalist>
                        {saveFrame && frame ? <img className="library-source" src={file(frame.file)} alt="Frame to save" /> :
                          <input type="file" name="file" required accept="image/*" aria-label="Library image" />}
                        <button type="submit" disabled={locked}>Save to library</button>
                      </form>
                      {assets.isError && <p>Could not load the library.</p>}
                      {!!assets.data?.length && <>
                        <label>Apply the next reference to</label>
                        <div className="scope-switch">
                          <button aria-pressed={!allScenes} onClick={() => setAllScenes(false)}>This shot</button>
                          <button aria-pressed={allScenes} onClick={() => setAllScenes(true)}>All shots</button>
                        </div>
                        {!!collections.length && <select value={collection} aria-label="Reference collection"
                          onChange={e => { setCollection(e.target.value); setFilter(""); }}>
                          <option value="">All collections</option>
                          {collections.map(c => <option key={c}>{c}</option>)}
                        </select>}
                        {!!members.length && <div className="memory-entry">
                          <button disabled={locked || members.length > 32} onClick={() => run(async () => {
                            await api.applyCollection(prof, slug, allScenes ? null : sc.id, members.map(a => a.id));
                            toastOk("Added " + members.length + " references to " + (allScenes ? "all shots" : "this shot"));
                          })}>Add entire collection ({members.length}) to {allScenes ? "all shots" : "this shot"}</button>
                          {members.length > 32 ? <p>Add up to 32 at once. Select individual images below.</p> :
                            info && <p>This shot will use {Math.min(refCount + members.length, info.max_refs ?? 0)} of {refCount + members.length} references
                              {!noPrice && " · ~" + money(plannedPrice(info, seconds, refCount + members.length)) + " per image"}.</p>}
                        </div>}
                        <input type="search" aria-label="Search visual library" placeholder="Search by name or category"
                          value={filter} onChange={e => setFilter(e.target.value)} />
                      </>}
                      {!!assets.data?.length && !visibleAssets?.length && <p>No matching references.</p>}
                      <div className="visual-list">
                        {visibleAssets?.map(asset => (
                          <button key={asset.id} disabled={locked} title={"Add " + asset.label}
                            onClick={() => run(async () => {
                              if (allScenes) await api.projectRefFromAsset(prof, slug, asset.id);
                              else await api.refFromAsset(prof, slug, sc.id, asset.id);
                              toastOk(allScenes ? "Added to all shots" : "Added to this shot");
                            })}>
                            <img loading="lazy" src={profileMedia(prof, asset.file)} alt="" />
                            {asset.label}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                  {!video && info && refCount > (info.max_refs ?? 0) && (
                    <small>
                      {info.max_refs ? `Only the first ${info.max_refs} of ${refCount} references will be sent.` :
                        "This model does not use reference images."}
                      {" "}Skipped: {referenceNames.slice(info.max_refs ?? 0).join(", ")}. Browse models to find a better fit.
                    </small>
                  )}
                </div>
                <div className="submit-area generation-notes">
                  {video && <small>A clip draft is saved when you open review.</small>}
                  {!!p.unresolved_usd && (
                    <Link to={path + "?tab=scenes"}>{money(p.unresolved_usd)} pending verification</Link>
                  )}
                  {models.isError && <button onClick={() => models.refetch()}>Retry price lookup</button>}
                  {!video && direction && <small>Save or reset your changes in Saved context before generating.</small>}
                  {unsupported && <small>{info?.preview_reason ?? "Choose an available model to generate."}</small>}
                  {!video && !noPrice && !unsupported && !denied && info &&
                    <SingleImage count={quantity} estimate={plannedPrice(info, seconds, refCount)} disabled={locked}
                      choose={() => setVariations(1)} />}
                  {!noPrice && info && (info.planned_price != null || info.reference_prices) && price != null &&
                    <small>Estimated {money(quantity * (plannedPrice(info, seconds, refCount) + endFee))} · {money(quantity * price)} reserved at submission.
                      Unconfirmed amounts stay reserved.</small>}
                  {over && <p role="alert">This request exceeds the remaining budget.</p>}
                  {denied && <p>Editing only. Ask the owner for generation access.</p>}
                  {info?.price_unavailable && (
                    <small>
                      {info.backend === "runpod" && !p.private_beta ? info.notes : "Pricing unavailable. Choose another model."}
                    </small>
                  )}
                  {needsProvider && !p.private_beta && (
                    <Link to={"/" + prof + "/settings"}>
                      Connect {info?.backend === "runpod" ? "RunPod" : info?.backend === "openrouter" ? "OpenRouter" : "Together"} in Settings <Icon name="right" size={14} />
                    </Link>
                  )}
                </div>
                </div>
                <div className="submit-area cost-review">
                  {p.beta_media && (budget && !budget.unavailable ? (
                    <small className="monthly-left">Shared {budget.monthly ? "monthly (UTC)" : "budget"} · {money(budget.remaining)} of {money(budget.limit)} left
                      {budget.pending > 0 && ` · ${money(budget.pending)} reserved`}</small>
                  ) : <small>{budget?.unavailable ? "Couldn’t verify the shared budget." : "Checking shared beta credit."} Paid generation is paused.</small>)}
                  <button className="ledger" onClick={props.openSettings}>
                    <Icon name="coin" />
                    {money(p.spent_usd)} used or reserved in project
                    {Number.isFinite(remaining) && (!p.beta_media || remaining !== budget?.remaining) &&
                      <span>{money(remaining)} left</span>}
                  </button>
                </div>
                <div className="submit-area review-action">
                  {p.job?.status === "running" && <button className="queue-link" onClick={() =>
                    document.querySelector(".job-line")?.scrollIntoView({ block: "start" })}>
                    View generation queue{p.job.total > 0 && " · " + p.job.completed + "/" + p.job.total}
                  </button>}
                  <button className="action" disabled={blocked} onClick={() => run(generate)}>
                    <Icon name="spark" size={19} />
                    {locked ? "Working…" : unsupported ? "Preview only" : needsProvider ? "Review estimate" : video ? "Generate video" : quantity === 1 ? "Generate image" : "Generate " + quantity + " images"}
                    {!noPrice && <b>{price === 0 ? "Free" : "~" + money(quantity * (plannedPrice(priced!, seconds, refCount) + endFee))}</b>}
                  </button>
                  <small>
                    {!video && settings.auto_enhance && info?.backend !== "fake"
                      ? "Image only. Text added at review"
                      : "Review before submitting"}
                    {info?.priced_at &&
                      " · " +
                        new Date(info.priced_at * 1000).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                  </small>
                </div>
              </aside>
            </>
          )}
        </main>
      )}

      <dialog ref={dialog} className="new-item" aria-labelledby="add-shot-heading" onClose={() => setAdding(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(create);
          }}
        >
          <div className="section-line sheet-head">
            <strong id="add-shot-heading">{adding === "shot" ? "New angle" : "New shot"}</strong>
            <button type="button" aria-label="Cancel" onClick={() => dialog.current?.close()}>
              <Icon name="close" />
            </button>
          </div>
          <p>{adding === "shot" ? "Try another view of this shot. It shares the main prompt and has its own images and clips." :
            "Describe the opening frame. You can generate images and turn them into clips here."}</p>
          <textarea
            autoFocus
            value={entry}
            maxLength={adding === "shot" ? 100 : 4000}
            onChange={(e) => setEntry(e.target.value)}
            placeholder={adding === "shot" ? "e.g. Low angle" : "Describe the shot"}
            aria-label={adding === "shot" ? "Angle name" : "Shot description"}
          />
          <button className="action" disabled={locked || !entry.trim()}>
            {adding === "shot" ? "Add angle" : "Add shot"}
          </button>
        </form>
      </dialog>
    </div>
  );
}
