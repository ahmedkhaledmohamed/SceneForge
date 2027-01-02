import { ClipModes, MotionCues } from "../components/MotionTools";
import { BetaMediaNotice, ReviewCost, ReviewFrame, ReviewPrompt, useGenerationReview } from "../components/GenerationReview";
import GenerationLibrary from "../components/GenerationLibrary";
import JobBanner from "../components/JobBanner";
import { useAuth } from "../AuthProvider";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, media, profileMedia, getAuthToken } from "../api";
import { formatUsd, resultCost } from "../util";
import { ModelCatalog, plannedPrice, reviewName, SingleImage } from "../components/ModelPills";
import { toastError, toastOk } from "../components/toast";
import SaveResult from "../components/SaveResult";
import { Picker, useDecision } from "../components/Controls";
import Icon from "../components/Icon";
import { useModels } from "../hooks";
import type { QuickImage, QuickClip, ProfileDoc } from "../types";

type Take = QuickImage | QuickClip;
type Draft = { prompt: string; aspect?: string; source?: File | Pick<QuickImage, "file" | "scene_id" | "model" | "index"> };

type Kind = "image" | "video";
type Workspace = {
  mode: Kind; drafts: Record<Kind, Draft>; choices: Record<string, string>; against: Record<string, string>;
  options: number; duration?: number; useCharacter: boolean; useStyle: boolean; useDirection: boolean;
};
type SavedDraft = { revision: string; state: Workspace | null; files: Record<string, File> };

export default function QuickGenerate() {
  const { prof = "" } = useParams();
  const { user } = useAuth();
  const draft = useQuery({
    queryKey: ["quick-draft", user?.id, prof], queryFn: () => api.quickDraft<Workspace>(prof),
    staleTime: Infinity, gcTime: 0, retry: false,
  });
  if (!draft.data) return <div className="quick-create" role="status">
    {draft.isError ? <>Couldn’t restore your private draft. <button onClick={() => draft.refetch()}>Retry</button></>
      : "Loading your draft…"}
  </div>;
  return <QuickComposer key={JSON.stringify([user?.id, prof, draft.data.revision])} prof={prof}
    initial={draft.data} reload={() => draft.refetch()} />;
}

function DraftSync({ prof, initial, value, reload }: {
  prof: string; initial: SavedDraft; value: Workspace; reload: () => void;
}) {
  const decision = useDecision();
  const token = useRef(getAuthToken());
  const { image, video } = value.drafts;
  const picture = image.source instanceof File ? image.source : undefined;
  const frame = video.source instanceof File ? video.source : undefined;
  const state = JSON.stringify(value, (key, v) => {
    if (v instanceof File) return undefined;
    if (key === "source" && v) return { file: v.file, scene_id: v.scene_id, model: v.model, index: v.index };
    return v;
  });
  const [saved, setSaved] = useState({ state, picture, frame, revision: initial.revision });
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const dirty = state !== saved.state || picture !== saved.picture || frame !== saved.frame;
  async function save(clear = false) {
    if (inFlight.current || token.current !== getAuthToken()) return;
    inFlight.current = true;
    const form = new FormData();
    form.set("revision", saved.revision);
    if (!clear) {
      form.set("state", state);
      if (picture) picture === saved.picture ? form.set("keep_image", "true") : form.set("image", picture);
      if (frame) frame === saved.frame ? form.set("keep_video", "true") : form.set("video", frame);
    }
    setSaving(true);
    try {
      const { revision } = await api.saveQuickDraft(prof, form);
      if (clear) reload();
      else setSaved({ revision, state, picture, frame });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save draft.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  // Flush the debounce on internal navigation, but never after an account change.
  const flush = useRef<(() => void) | undefined>();
  useEffect(() => () => flush.current?.(), []);
  useEffect(() => {
    flush.current = dirty && !saving && !error ? () => { void save(); } : undefined;
    if (!flush.current) return;
    const timeout = window.setTimeout(flush.current, 900);
    return () => clearTimeout(timeout);
  }, [state, picture, frame, dirty, saving, error]);
  useEffect(() => {
    if (!dirty && !saving) return;
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);
  return <div className="draft-sync">
    {decision.dialog}
    <small role="status">{error ? "Draft not saved. " + error : saving ? "Saving private draft…" :
      dirty ? "Unsaved changes" : initial.state || saved.revision !== initial.revision ?
        "Private draft saved" : "Drafts are private to you"}</small>
    {error && <button className="ghost" onClick={() => decision.ask({ title: "Reload saved draft?",
      detail: "This replaces your local changes with the last saved draft.", accept: "Reload", apply: reload })}>Reload</button>}
    {dirty && <button className="ghost" disabled={saving} onClick={() => { setError(""); void save(); }}>Save now</button>}
    {!error && (initial.state || dirty || initial.revision !== saved.revision) &&
      <button className="ghost" disabled={saving} onClick={() => decision.ask({ title: "Clear private draft?",
        detail: "Remove both prompts, references and settings from this draft on all devices. Your takes and profile memory stay saved.",
        destructive: true, accept: "Clear draft", apply: () => void save(true) })}>Clear draft</button>}
  </div>;
}

function QuickComposer({ prof, initial, reload }: { prof: string; initial: SavedDraft; reload: () => void }) {
  const saved = initial.state;
  const [mode, setMode] = useState<Kind>(saved?.mode ?? "image");
  const [against, setAgainst] = useState<Record<string, string>>(saved?.against ?? {});
  const [history, setHistory] = useState("");
  const [focus, setFocus] = useState("");
  const [instruction, setInstruction] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>(saved?.choices ?? {});
  function chooseModel(key: string, kind: "image" | "video") {
    setMode(kind);
    setChoices(current => ({ ...current, [kind]: key }));
    setAgainst(current => current[kind] === key ? { ...current, [kind]: "" } : current);
  }
  const [drafts, setDrafts] = useState<Record<Kind, Draft>>(() => ({
    image: { prompt: "", ...saved?.drafts.image, source: initial.files.image },
    video: { prompt: "", ...saved?.drafts.video, source: initial.files.video ?? saved?.drafts.video.source },
  }));
  const { prompt, aspect, source } = drafts[mode];
  const file = source instanceof File ? source : undefined;
  const result = source instanceof File ? undefined : source;
  const promptInput = useRef<HTMLTextAreaElement>(null);
  function edit(change: Partial<Draft>) {
    setDrafts(current => ({ ...current, [mode]: { ...current[mode], ...change } }));
  }
  const [options, setOptions] = useState(saved?.options ?? 1);
  const [duration, setDuration] = useState<number | undefined>(saved?.duration);
  const [useCharacter, setCharacter] = useState(saved?.useCharacter ?? true);
  const [useStyle, setStyle] = useState(saved?.useStyle ?? true);
  const [useDirection, setDirection] = useState(saved?.useDirection ?? true);
  const [checking, setChecking] = useState(false);
  const [memory, setMemory] = useState<{ take?: QuickImage }>();
  const [library, setLibrary] = useState<{ file?: string }>();
  const [dragging, setDragging] = useState(false);
  const { user } = useAuth();
  const client = useQueryClient();
  const mutationKey = ["quick-submit", user?.id, prof];
  const submitting = useIsMutating({ mutationKey }) > 0;
  const [secondStarted, setSecondStarted] = useState(false);
  const submission = useMutation({
    mutationKey, retry: false, networkMode: "always", gcTime: 0,
    mutationFn: async (form: FormData) => {
      const receipt = await api.quickGenerate(prof, form);
      if (!receipt?.started) throw new Error("Check your recent takes before submitting again.");
      if (receipt.note) throw new Error(receipt.note);
      if (receipt.next_clip && receipt.next_confirmation) {
        setSecondStarted(true);
        await api.startVideoBatch(prof, "_quick", { cid: receipt.next_clip, action: "generate" },
          { confirmation: receipt.next_confirmation });
      }
    },
    onSettled: async () => {
      setSecondStarted(false);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["quick-results", prof] }),
        client.invalidateQueries({ queryKey: ["generation-library", prof] }),
        client.invalidateQueries({ queryKey: ["beta-budget"] }),
      ]);
    },
  });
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
  const second = against[mode] ?? "";
  const count = mode === "image" && !second ? options : 1;
  const entry = models?.[model];
  const refs = Number(!!source) + (mode === "image" && useCharacter ? character?.reference_images.length ?? 0 : 0);
  const chosenDuration = mode === "video" && duration && entry?.estimates[duration] != null ? duration : undefined;
  const seconds = chosenDuration ?? entry?.default_seconds ?? 5;
  const estimated = entry && plannedPrice(entry, seconds, Math.min(refs, entry.max_refs ?? 0));
  const stale = entry?.expires_at != null && entry.expires_at * 1000 <= Date.now();
  const alternatives = Object.entries(models ?? {}).flatMap(([key, m]) => {
    if (!entry || key === model || m.kind !== mode || m.preview_reason || m.price_unavailable ||
        (entry.backend === "fake") !== (m.backend === "fake") ||
        (m.expires_at && m.expires_at * 1000 <= Date.now()) ||
        ((m.backend === "openrouter" || m.backend === "wavespeed") && !m.priced_at) ||
        (m.aspect_ratios?.length && !m.aspect_ratios.includes(format)) ||
        (mode === "image" && refs > Math.min(entry.max_refs ?? 0, m.max_refs ?? 0)) ||
        (mode === "video" && (m.supports_i2v === false || entry.supports_i2v === false ||
          !!entry.reference_only !== !!m.reference_only))) return [];
    const price = plannedPrice(m, seconds, refs);
    if (!Number.isFinite(price) || !Number.isFinite(m.estimates[seconds])) return [];
    return [{ value: key, label: reviewName(key), detail: price ? "+" + formatUsd(price) : "Free",
      price, max: m.estimates[seconds] }];
  });
  const extra = alternatives.find(option => option.value === second);
  const total = estimated != null && Number.isFinite(estimated) && !entry?.price_unavailable && !stale &&
    !((entry?.backend === "openrouter" || entry?.backend === "wavespeed") && (modelsFailed || !entry.priced_at)) ? estimated * count + (extra?.price ?? 0) : undefined;
  function clipQuote(length: number) {
    if (!entry || total == null || entry.preview_reason) return "Price unavailable";
    const price = plannedPrice(entry, length, refs);
    return price === 0 ? "Free" : "~" + formatUsd(price);
  }
  const resultsQuery = useQuery({
    queryKey: ["quick-results", prof, history],
    queryFn: () => api.quickResults(prof, history),
    refetchInterval: query => query.state.data?.job?.status === "running" ? 2000 :
      query.state.data?.profile_remaining != null || query.state.data?.project_remaining != null ? 30000 : false,
  });

  const results = resultsQuery.data;

  const running = results?.job?.status === "running";
  const [remix, setRemix] = useState<Take>();
  const [revision, setRevision] = useState("");
  const [route, setRoute] = useState("");
  const editor = useRef<HTMLDialogElement>(null);
  const [anchor, setAnchor] = useState<Take>();
  const [pair, setPair] = useState<[Take, Take]>();
  const [keepers, setKeepers] = useState(false);
  const repeatImage = useGenerationReview(() => {
    setKeepers(false);
    void client.invalidateQueries({ queryKey: ["quick-results", prof] });
    editor.current?.close();
    void resultsQuery.refetch();
    void refreshBudget();
  });
  const generating = submitting || checking || running || repeatImage.pending;
  const recent = [...(results?.images ?? []), ...(results?.clips ?? [])]
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const mark = useMutation({
    mutationFn: (item: typeof recent[number]) => "scene_id" in item
      ? api.favoriteImage(prof, "_quick", item.scene_id, item.file, item.created_at, !item.favorite)
      : api.keepClip(prof, "_quick", item.id, !item.kept, item),
    onSuccess: async () => { await Promise.all([client.invalidateQueries({ queryKey: ["quick-results", prof] }), client.invalidateQueries({ queryKey: ["analytics", prof] })]); },
    onError: error => toastError(error.message), retry: false,
  });
  const newest = recent[0]?.file;
  const previousFile = useRef<string>();
  const gallery = useRef<HTMLDivElement>(null);
  function browse(file?: string) {
    setLibrary({ file });
    requestAnimationFrame(() => gallery.current?.scrollIntoView({ block: "start" }));
  }
  function reuse(kind: "image" | "video", change: Partial<Draft>) {
    setDrafts(current => ({ ...current, [kind]: { ...current[kind], ...change } }));
    setMode(kind);
    promptInput.current?.focus({ preventScroll: true });
    promptInput.current?.scrollIntoView({ block: "center" });
  }
  function attach(files: FileList) {
    if (files.length !== 1 || !files[0].type.startsWith("image/")) {
      toastError("Choose one image file.");
      return;
    }
    edit({ source: files[0] });
  }
  useEffect(() => {
    if (newest && !running) void client.invalidateQueries({ queryKey: ["generation-library", prof] });
  }, [newest, running, prof, client]);
  useEffect(() => {
    if (previousFile.current == null || generating) return;
    if (!library && document.activeElement !== promptInput.current && newest && newest !== previousFile.current) {
      gallery.current?.scrollIntoView({ block: "start" });
    }
    previousFile.current = undefined;
  }, [generating, newest, library]);
  const { data: budget, isError: budgetError, refetch: refreshBudget } = useQuery({
    queryKey: ["beta-budget", "quick", prof, results?.job?.status],
    queryFn: api.betaBudget, refetchInterval: query => query.state.data === null ? false : 30000, retry: false,
  });
  // A local Studio returns null because it has no shared beta allowance.
  const shared = budget === null ? Infinity : budget?.remaining;
  const remaining = budgetError || budget?.unavailable || shared == null || !results || resultsQuery.isError
    ? undefined : Math.min(shared, results.profile_remaining ?? Infinity, results.project_remaining ?? Infinity);
  const reservation = (entry?.estimates[seconds] ?? Infinity) * count + (extra?.max ?? 0);
  const problem = profile?.can_generate === false ? "The profile owner needs to allow generation in Settings." :
    !models ? (modelsFailed ? "Couldn’t load models. Open the catalog to refresh." : "Checking prices…") :
    entry?.kind !== mode ? "Choose an available model." :
    second && !extra ? "Choose a compatible second model or switch back to one model." :
    entry.preview_reason || (total == null || !Number.isFinite(reservation) ? "Price unavailable. Refresh the model catalog." :
      entry.aspect_ratios?.length && !entry.aspect_ratios.includes(format) ? "Choose a format supported by this model." :
      reservation > 0 && remaining == null ? (budgetError || budget?.unavailable || resultsQuery.isError ?
        "Budget unavailable. Try again in a moment." : "Waiting for the budget.") :
      Math.max(total, reservation) > (remaining ?? Infinity) + 1e-9 ? "This request exceeds the available budget." : "");
  const available = !problem && !!entry;
  const ready = mode === "image" ? !!prompt.trim() : !!source;

  const visible = keepers ? recent.filter(item => "scene_id" in item ? item.favorite : item.kept) : recent;
  const remixRoutes = Object.entries(models ?? {}).filter(([, m]) =>
    remix && (!focus || "id" in remix || !!m.max_refs) && m.kind === ("scene_id" in remix ? "image" : "video") &&
    (m.kind !== "video" || m.supports_i2v !== false) && !m.preview_reason && !m.price_unavailable &&
    (!m.expires_at || m.expires_at * 1000 > Date.now()) && ((m.backend !== "openrouter" && m.backend !== "wavespeed") || !!m.priced_at))
    .map(([key, m]) => {
      const seconds = remix && "id" in remix && remix.seconds && m.estimates[remix.seconds] != null
        ? remix.seconds : m.default_seconds ?? 5;
      const cost = m.kind === "video" ? m.estimates[seconds] : m.price;
      const price = cost == null ? "Check price" : cost ? formatUsd(cost) : "Free";
      const detail = m.kind === "video" ? seconds + "s · " + price : price + " per image";
      return { value: key, label: reviewName(key), detail };
    });
  function pick(item: Take) {
    return <button type="button" className="ghost quick-mark" disabled={generating || mark.isPending}
      onClick={() => mark.mutate(item)} aria-pressed={!!("scene_id" in item ? item.favorite : item.kept)}>
      {"scene_id" in item ? (item.favorite ? "★ Favorite" : "☆ Favorite") : item.kept ? "Kept" : "Keep clip"}
    </button>;
  }
  function remixButton(item: Take) {
    return <button className="ghost" disabled={generating || profile?.can_generate === false} onClick={() => {
      setPair(undefined);
      setFocus("");
      setInstruction("");
      setRemix(item);
      setRevision(item.prompt);
      setRoute(item.model);
      editor.current?.showModal();
    }}>Remix</button>;
  }
  function compareActions(take: Take) {
    const item = recent.find(row => row.file === take.file);
    if (!item) return <small>Take unavailable</small>;
    return <div className="take-tools">
      {pick(item)}
      {"scene_id" in item && <button className="ghost" disabled={generating} onClick={() => {
        setPair(undefined);
        requestAnimationFrame(() => reuse("video", { aspect: item.aspect, source: item }));
      }}>Animate</button>}
      {remixButton(item)}
      <DownloadTake prof={prof} item={item} />
    </div>;
  }
  function showHistory(file: string) {
    setAnchor(undefined);
    setKeepers(false);
    setHistory(file);
    gallery.current?.scrollIntoView({ block: "start" });
  }
  function parentOf(item: Take) {
    return item.parent ? recent.find(other => "scene_id" in item
      ? other.file === item.parent : "id" in other && other.id === item.parent) : undefined;
  }
  const earlier = pair && parentOf(pair[0]);
  function compare(item: Take) {
    if (!anchor) setAnchor(item);
    else {
      if (anchor.file !== item.file) setPair([anchor, item]);
      setAnchor(undefined);
    }
  }

  async function repeat(item: Take, change?: { text: string; model: string }) {
    if (generating || review) return;
    if (change && focus && "scene_id" in item) {
      const form = new FormData();
      form.set("mode", "image");
      form.set("vary_image", item.file);
      form.set("aspect", item.aspect!);
      form.set("model", change.model);
      form.set("prompt", change.text);
      setChecking(true);
      try {
        const estimate = await api.quickEstimate(prof, form);
        setFrameStatus(undefined);
        setReview({ profile: prof, form, estimate, frame: media(prof, "_quick", item.file) });
        dialog.current?.showModal();
      } catch (error) {
        toastError(String(error));
      } finally {
        setChecking(false);
      }
      return;
    }
    if ("scene_id" in item) {
      const model = change?.model ?? item.model;
      repeatImage.open(() => api.upgradeImage(prof, "_quick", item.scene_id, item.index,
        { model, [model === item.model ? "repeat_from" : "compare_from"]: item.file,
          remix_prompt: change?.text }));
      return;
    }
    const form = new FormData();
    form.set("mode", "video");
    form.set("model", change?.model ?? item.model);
    form.set("repeat_clip", item.id);
    if (change) form.set("remix_motion", change.text);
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
      if (second) form.set("compare_model", second);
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
    editor.current?.close();
    dialog.current?.close();
    try {
      review.form.set("confirmation", review.estimate.confirmation);
      await submission.mutateAsync(review.form);
      setKeepers(false);
      if (!review.form.has("vary_image") && !review.form.has("repeat_clip")) {
        setHistory("");
        setAnchor(undefined);
      }
      previousFile.current = newest ?? "";
      toastOk("Generation submitted");
    } catch (e) {
      toastError(review.form.has("compare_model")
        ? `${String(e)} Check your saved takes before submitting another comparison.` : String(e));
    }
  };

  const variation = !focus ? revision : remix && "scene_id" in remix
    ? `Change only the ${focus.toLowerCase()}. Keep all other details of the reference image unchanged.\n${instruction.trim()}`
    : `${revision.trim()}\nChange only the ${focus.toLowerCase()}. ${instruction.trim()}`;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleGenerate();
    }
  };

  return (
    <div className="quick-create">
      {repeatImage.dialog}
      {memory && profile && <QuickMemory prof={prof} profile={profile} take={memory.take}
        replacing={!!source} close={() => setMemory(undefined)}
        apply={(image, note) => edit({ ...(image && { source: image }),
          prompt: note && !prompt.includes(note) ? [prompt.trim(), note].filter(Boolean).join("\n") : prompt })} />}
      <JobBanner job={results?.job ?? null} />
      <dialog className="generation-review" ref={dialog} aria-label="Review generation" onClose={() => {
        setReview(null);
        reviewButton.current?.focus({ preventScroll: true });
      }}>
        {quote && row && <>
          <h2>Review {row.seconds ? quote.comparison ? "2 clips" : "video" : quote.images === 1 ? "image" : quote.images + " images"} · {quote.aspect}</h2>
          <div className="review-body">
          <small>Generating saves the take and its inputs to this profile. Anyone with profile access can see them.</small>
          {review.form.has("repeat_clip") && <p>A new take using the saved frame with the settings below. Your current draft stays unchanged.</p>}
          {quote.comparison ? <>
            <p>One take per model{row.seconds && ` · ${row.seconds}s each`}. Both use the same prompt and references.</p>
            {quote.comparison.map(part => <div className="model-subtotal" key={part.model}>
              <strong>{reviewName(part.model)}{part.resolution && !reviewName(part.model).includes(part.resolution) && " · " + part.resolution}</strong>
              <span>{part.planned_usd < part.cost_usd && `~${formatUsd(part.planned_usd)} · max `}{formatUsd(part.cost_usd)}</span>
            </div>)}
            <small>Runs in order. If one fails, completed takes still count toward your budget.</small>
          </> : <p>{(quote.models ?? row.models)?.map(reviewName).join(" → ")}{row.seconds && ` · ${row.seconds}s`}{row.settings?.resolution && " · " + row.settings.resolution}</p>}
          {review.frame && <ReviewFrame src={review.frame} onStatus={setFrameStatus}
            filename={row.source?.split("/").pop()} original={quote.frame_preview}
            label={review.form.has("vary_image") ? "Original image" : quote.frame_role === "reference" ? "Visual reference" : "Start frame"}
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
      <dialog ref={editor} className="generation-review take-editor" onClose={() => setRemix(undefined)}
        aria-label="Remix take">
        {remix && <>
          <h2>Remix {"scene_id" in remix ? "image" : "clip"}</h2>
          <div className="review-body">
            <TakeMedia prof={prof} item={remix} />
            {("id" in remix || remix.aspect) && <Picker label="What to change" value={focus} onChange={setFocus}
              options={[{value:"", label:"Edit full prompt"}, ...("scene_id" in remix
                ? ["Pose", "Camera angle", "Lighting", "Background"] : ["Camera movement", "Subject motion", "Pace"])
                .map(value => ({ value, label: value }))]} />}
            {focus ? <label>Describe the new {focus.toLowerCase()}
              <textarea rows={3} value={instruction} onChange={e => setInstruction(e.target.value)} maxLength={1500} />
            </label> : <label>{"scene_id" in remix ? "Image prompt" : "Motion"}
              <textarea rows={5} value={revision} onChange={e => setRevision(e.target.value)}
                maxLength={"scene_id" in remix ? 12000 : 4000} />
            </label>}
            <Picker label="Model" value={route} onChange={setRoute} options={remixRoutes} />
            <strong>{remixRoutes.find(option => option.value === route)?.detail ?? "Choose an available model"}</strong>
            {focus && "id" in remix && variation.length > 4000 && <small role="alert">Shorten the motion prompt to 4,000 characters.</small>}
            {focus && <small>Other details may still change. Review the full prompt before generating.</small>}
            <small>{focus && "scene_id" in remix ? "Use this image as the visual reference with its saved direction and format." : "scene_id" in remix ? "Keep the saved references and format. Switch models to try a different finish."
              : "Keep the original frame. If the new model needs a different duration, review its default before confirming."} The original take stays in your gallery.</small>
          </div>
          <div className="review-controls">
            <button disabled={generating || !(focus ? instruction : revision).trim() || variation.length > ("id" in remix ? 4000 : 12000) || !remixRoutes.some(option => option.value === route)}
              onClick={() => repeat(remix, { text: variation, model: route })}>Review new take</button>
            <button className="ghost" onClick={() => editor.current?.close()}>Cancel</button>
          </div>
        </>}
      </dialog>
      {pair && <CompareTakes key={pair[0].file} prof={prof} pair={pair} actions={compareActions}
        previous={earlier && earlier.file !== pair[1].file ? () => setPair([earlier, pair[0]]) : undefined} close={() => setPair(undefined)} />}
      <div className="quick-heading">
        <h1>Quick Generate</h1>
        <button className="ghost" onClick={() => browse()}><Icon name="grid" /> Library</button>
      </div>
      <DraftSync prof={prof} initial={initial} reload={reload}
        value={{ mode, drafts, choices, against, options, duration, useCharacter, useStyle, useDirection }} />
      {submitting && <p className="quick-progress" role="status">
        {secondStarted ? "First clip saved. Generating the second clip…" :
          submission.variables?.get("compare_model") && submission.variables.get("mode") === "video"
            ? "Keep this tab open so the second clip can start after the first."
            : "Generating in this tab. You can browse the gallery or write your next prompt."}
      </p>}
      <section className="quick-composer" aria-label="Quick generation">
        <div className="quick-idea">
          <div className="quick-tabs" role="group" aria-label="Create">
            <button aria-pressed={mode === "image"} onClick={() => setMode("image")}><Icon name="photo" /> Image</button>
            <button aria-pressed={mode === "video"} onClick={() => setMode("video")}><Icon name="video" /> Video</button>
            <small>⌘ / Ctrl + Enter to review</small>
          </div>
          <div className={"quick-input" + (dragging ? " drop-ready" : "")}
            onDragOver={e => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={e => {
              setDragging(false);
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                attach(e.dataTransfer.files);
              }
            }}>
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
              {!source && <button className="ghost" onClick={() => browse()}>From gallery</button>}
              {source && <button className="icon-close" aria-label="Remove image" onClick={() => edit({ source: undefined })}><Icon name="close" /></button>}
              <input aria-label="Upload image" ref={fileRef} type="file" accept="image/*" hidden onChange={e => {
                if (e.target.files?.length) attach(e.target.files);
                e.target.value = "";
              }} />
            </div>
          </div>
          {profile && profile.visual_memory?.some(item => !item.archived) &&
            <button type="button" className="ghost memory-open" onClick={() => setMemory({})}>
              <Icon name="grid" /> Use profile memory</button>}
          {mode === "video" && (entry?.backend === "openrouter" || entry?.backend === "wavespeed") &&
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
              onChange={chooseModel} />
          </div>
          <div className="quick-settings">
            <Picker label="Format" value={format} onChange={aspect => edit({ aspect })} options={[
              {value:"9:16", label:"9:16 portrait"}, {value:"16:9", label:"16:9 landscape"},
            ]} />
            {mode === "image" && !second && <Picker label="Variations" value={String(options)} onChange={v => setOptions(Number(v))}
              options={[1,2,3,4,8].map(n => ({value:String(n), label:n + (n === 1 ? " image" : " images")}))} />}
            {mode === "video" && entry && Object.keys(entry.estimates).length > 1 &&
              <Picker label="Clip length" value={String(seconds)} onChange={v => setDuration(Number(v))}
                options={Object.keys(entry.estimates).map(value => ({
                  value, label: value + "s", detail: clipQuote(Number(value)),
                }))} />}
          </div>
          {(!!alternatives.length || !!second) && <div className="quick-compare-model">
            <Picker label="Compare models" value={second} disabled={generating}
              options={[{value:"", label:second ? "Use primary model only" : "Compare with another model"}, ...alternatives]}
              onChange={key => setAgainst({ ...against, [mode]: key })} />
            {extra && <small>{mode === "image" ? "One image per model" : `One ${seconds}s clip per model`} · {reviewName(model)} + {extra.label}</small>}
          </div>}
          {mode === "image" && entry?.backend === "openrouter" && !modelsFailed &&
            <div className="clip-modes" role="group" aria-label="Image presets">
              {([["Draft", "flux-3-klein"], ["Standard", "seedream-5-flash"], ["Final", "flux-3.1"]] as const)
                .map(([label, key]) => {
                  const route = models?.[key];
                  if (!route?.priced_at || route.preview_reason || route.price_unavailable || !route.expires_at ||
                    route.expires_at * 1000 <= Date.now() || refs > (route.max_refs ?? 0) ||
                    (route.aspect_ratios?.length && !route.aspect_ratios.includes(format))) return null;
                  const cost = plannedPrice(route, 5, refs) * count;
                  if (!Number.isFinite(cost)) return null;
                  return <button key={key} type="button" aria-pressed={model === key}
                    title={reviewName(key)} onClick={() => chooseModel(key, "image")}>
                    <strong>{label}</strong><span>{reviewName(key)} · {formatUsd(cost)}</span>
                  </button>;
                })}
            </div>}
          {(entry?.backend === "wavespeed" || models?.[second]?.backend === "wavespeed") &&
            <small>WaveSpeed receives your starting image and prompt for a silent clip at the selected duration.</small>}
          {mode === "video" && entry?.backend === "openrouter" &&
            <ClipModes model={entry} seconds={seconds} change={setDuration} quote={clipQuote} disabled={generating} />}
          {problem ? <p className="quick-note" role="status">{problem}</p> :
            entry?.backend === "fake" ? <small>{mode === "image"
              ? "Preview a sample landscape. Your prompt won’t change the picture."
              : "Preview camera movement over your image. The subject stays still."}</small> :
            !!entry?.priced_at && <small>Price checked {new Date(entry.priced_at * 1000).toLocaleString()}</small>}
          {!problem && total != null && total < reservation && !entry?.variable &&
            <small>The estimate includes the selected references. Up to {formatUsd(reservation)} will be reserved.</small>}
          {!problem && entry?.variable && <small>Usage can change the final charge. Check the reservation before you confirm.</small>}
          {entry && reservation > 0 && (budgetError || budget?.unavailable || resultsQuery.isError) &&
            <button type="button" className="ghost" onClick={() => { refreshBudget(); resultsQuery.refetch(); }}>Check budget again</button>}
          {!second && total != null && !entry?.preview_reason && !modelsFailed && <SingleImage count={count} estimate={estimated}
            disabled={generating} choose={() => setOptions(1)} />}
          {mode === "image" && entry && refs > (entry.max_refs ?? 0) &&
            <small className="reference-warning">{entry.max_refs ? "Only " + entry.max_refs + " of " + refs +
              " references fit. Check the included files before confirming." : "This model won’t use your references."}</small>}
          <div className="quick-submit">
            {!resultsQuery.isError && results?.profile_remaining != null && <small>Profile remaining <b>{formatUsd(results.profile_remaining)}</b></small>}
            {!resultsQuery.isError && results?.project_remaining != null && <small>Quick Generate remaining <b>{formatUsd(results.project_remaining)}</b></small>}
            {budget && !budgetError && !budget.unavailable && <small>Shared budget remaining <b>{formatUsd(budget.remaining)}</b></small>}
            <button ref={reviewButton} aria-live="polite" onClick={handleGenerate} disabled={generating || !available || !profile || !ready}>
              {running || submitting ? "Generating…" : checking ? "Checking price…" : extra ? "Review both" : "Review"}
              {!generating && (!second || extra) && total != null && !entry?.preview_reason &&
                <span> · {total === 0 ? "Free" : "~" + formatUsd(total)}</span>}
            </button>
          </div>
        </div>
      </section>
      <div className="quick-recent" ref={gallery}>
        {library ? <GenerationLibrary key={library.file ?? "all"} profile={prof} close={() => setLibrary(undefined)}
          workspace={{ initialFile: library.file, useImage: (source, kind) => reuse(kind, { source }),
            usePrompt: (prompt, kind) => reuse(kind, { prompt }) }} /> : <>
        <div className="quick-heading">
          <h2>{history ? "Take history" : "Recent takes"}</h2>
          {history && <button className="ghost" onClick={() => showHistory("")}>Back to recent</button>}
          {!history && <button className="ghost" onClick={() => browse()}>All projects <Icon name="right" /></button>}
        </div>
        <small>{results?.total_usd != null && <>Quick Generate total including holds · {formatUsd(results.total_usd)}<br /></>}
          {history ? "Original batch, variations and clips from these frames." :
            "Latest 20 images and 20 clips, plus up to 20 favorites and 20 kept clips. Find older takes in Library."}</small>
        {history && resultsQuery.isError && <p role="alert">Couldn’t load this history.</p>}
        {!!recent.length && <div className="take-tools">
          <button className="ghost" aria-pressed={keepers} onClick={() => setKeepers(!keepers)}>
            {keepers ? "Show all takes" : "Favorites & kept clips"}</button>
          {anchor && <button className="ghost" onClick={() => setAnchor(undefined)}>Cancel comparison</button>}
        </div>}
        {anchor && <p role="status">Choose another {"scene_id" in anchor ? "image" : "clip"} to compare.</p>}
        {keepers && !visible.length && <p>Favorite an image or keep a clip to see it here.</p>}
        {!!visible.length && <div className="quick-gallery">
          {visible.map(item => {
            const parent = parentOf(item);
            const frame = "id" in item && results?.images.find(image => image.file === item.frame);
            return (
              <article key={item.file} data-selected={history === item.file}>
                {history && <small>{history === item.file && "Selected · "}{"scene_id" in item
                  ? `Image ${item.index + 1}${parent && "scene_id" in parent ? " from image " + (parent.index + 1) : ""}`
                  : frame ? "Clip from image " + (frame.index + 1) : "Clip from upload"}</small>}
                <div className="quick-preview">
                  <TakeMedia prof={prof} item={item} />
                  <button type="button" aria-label="Open large preview" onClick={() => browse(item.file)}>
                    <Icon name="expand" />
                  </button>
                </div>
                <div>
                  <strong>{reviewName(item.model)}</strong>
                  <small>
                    {"camera" in item && item.camera && item.camera + " · "}
                    {"output_size" in item && item.output_size && item.output_size + " · "}
                    {"duration_s" in item && item.duration_s != null && item.duration_s.toFixed(1) + "s · "}
                    {resultCost(item.cost_usd, item.reserved_usd)}
                  </small>
                </div>
                {parent ? <button className="take-parent" onClick={() => setPair([parent, item])}>
                  Compare with original · {reviewName(parent.model)}</button> : item.parent && <small>Original outside recent takes</small>}
                <div className="take-tools">
                  {remixButton(item)}
                  <button className="ghost" aria-pressed={anchor?.file === item.file}
                    disabled={!!anchor && ("scene_id" in anchor) !== ("scene_id" in item)}
                    onClick={() => compare(item)}>{anchor?.file === item.file ? "Selected" : "Compare"}</button>
                </div>
                <button type="button" className="ghost" disabled={generating || profile?.can_generate === false}
                  onClick={() => repeat(item)}>Regenerate</button>
                {"scene_id" in item && <button type="button" className="ghost" disabled={generating} onClick={() => {
                  reuse("video", { aspect: item.aspect, source: item });
                }}>Use as start frame</button>}
                {pick(item)}
                {!history && <button className="ghost" onClick={() => showHistory(item.file)}>View history</button>}
                <DownloadTake prof={prof} item={item} />
                {"scene_id" in item && profile && <button className="ghost" disabled={generating}
                  onClick={() => setMemory({ take: item })}>Save to memory</button>}
                <SaveResult prof={prof} file={item.file} />
              </article>
            );
          })}
        </div>}
        </>}
      </div>
    </div>
  );
}

function TakeMedia({ prof, item, paired = false }: { prof: string; item: Take; paired?: boolean }) {
  const src = media(prof, "_quick", item.file);
  return "scene_id" in item
    ? <img src={src} alt={item.prompt} loading="lazy" style={{ aspectRatio: item.aspect?.replace(":", " / ") }} />
    : <video controls={!paired} muted={paired} playsInline preload="metadata"
        aria-label={item.prompt || "Generated clip"} src={src + "#t=0.001"} />;
}

function DownloadTake({ prof, item }: { prof: string; item: Take }) {
  return <a className="take-download" href={media(prof, "_quick", item.file)}
    download={item.file.split("/").slice(-2).join("-")}>Download</a>;
}

function CompareTakes({ prof, pair, previous, close, actions }: {
  actions: (item: Take) => React.ReactNode;
  prof: string; pair: [Take, Take]; previous?: () => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function toggle() {
    const clips = Array.from(dialog.current!.querySelectorAll("video"));
    if (playing) {
      clips.forEach(clip => clip.pause());
      setPlaying(false);
      return;
    }
    clips.forEach(clip => { clip.currentTime = 0; });
    setPlaying(true);
    try {
      await Promise.all(clips.map(clip => clip.play()));
    } catch {
      clips.forEach(clip => clip.pause());
      setPlaying(false);
      toastError("Couldn’t play both clips. Check that each one loads.");
    }
  }
  return <dialog ref={dialog} className="generation-review take-compare" aria-label="Compare takes"
    onClose={close} onTimeUpdateCapture={() => {
      if (!playing) return;
      const [a, b] = dialog.current!.querySelectorAll("video");
      if (a && b && !a.seeking && !b.seeking && Math.abs(a.currentTime - b.currentTime) > .12) {
        const ahead = a.currentTime > b.currentTime ? a : b;
        ahead.currentTime = Math.min(a.currentTime, b.currentTime);
      }
    }} onEndedCapture={() => {
      dialog.current?.querySelectorAll("video").forEach(clip => clip.pause());
      setPlaying(false);
    }}>
    <h2>Compare takes</h2>
    <div className="review-body">
      {previous && <button className="ghost" onClick={previous}>Earlier version of A</button>}
      <div className="take-pair">
        {pair.map((item, i) => <section key={item.file} aria-label={i ? "Take B" : "Take A"}>
          <TakeMedia prof={prof} item={item} paired />
          <strong>{i ? "B" : "A"} · {reviewName(item.model)}</strong>
          <small>{resultCost(item.cost_usd, item.reserved_usd)}</small>
          {actions(item)}
          <p>{item.prompt}</p>
        </section>)}
      </div>
    </div>
    <div className="review-controls">
      {"id" in pair[0] && <button onClick={toggle}>{playing ? "Pause both" : "Play both from start"}</button>}
      <button className="ghost" onClick={() => dialog.current?.close()}>Close</button>
    </div>
  </dialog>;
}

function QuickMemory({ prof, profile, take, replacing, apply, close }: {
  prof: string; profile: ProfileDoc; take?: QuickImage; replacing: boolean;
  apply: (file: File | undefined, instructions: string) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const [creation] = useState(() => crypto.randomUUID().replaceAll("-", ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState("Character");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const items = (profile.visual_memory ?? []).filter(item => !item.archived)
    .map(item => ({ id: item.id, ...item.versions[item.versions.length - 1] }))
    .filter(item => (item.name + " " + item.kind).toLowerCase().includes(search.trim().toLowerCase()));

  async function image(url: string, name: string) {
    const response = await fetch(url);
    if (!response.ok) throw Error("The saved image is unavailable. Refresh and choose another.");
    const blob = await response.blob();
    return new File([blob], name, { type: blob.type });
  }
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
      close();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return <dialog ref={dialog} className="generation-review quick-memory" aria-label="Profile memory"
    onCancel={e => { if (busy) e.preventDefault(); }} onClose={close}>
    <h2>{take ? "Save to profile memory" : "Profile memory"}</h2>
    <div className="review-body">
      {take ? <form id="save-visual" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        data.set("kind", kind);
        data.set("scope", "profile");
        data.set("creation_id", creation);
        run(async () => {
          data.set("files", await image(media(prof, "_quick", take.file), take.file.split("/").pop()!));
          try {
            await api.saveMemory(prof, "_quick", data);
          } catch (e) {
            const list = await api.memory(prof, "_quick");
            if (!list.some(item => item.creation_id === creation)) throw e;
          }
          await Promise.all(["profile", "visual-memory"].map(key =>
            client.invalidateQueries({ queryKey: [key, prof] })));
          toastOk("Saved to profile memory");
        });
      }}>
        <TakeMedia prof={prof} item={take} />
        <p>Everyone with access to {profile.name} can use this image and its instructions across projects.</p>
        <label>Name<input name="name" required maxLength={80} placeholder="e.g. Green ceramic cup" /></label>
        <Picker label="Category" value={kind} onChange={setKind}
          options={["Character", "Product", "Place", "Style", "Object", "Reference"].map(value => ({ value, label:value }))} />
        <label>Instructions (optional)<textarea name="instructions" maxLength={1000} rows={3}
          placeholder="What should stay consistent?" /></label>
      </form> : <>
        <input type="search" aria-label="Find a memory" placeholder="Search by name or category"
          value={search} onChange={e => setSearch(e.target.value)} />
        <p>Choose a view to {replacing ? "replace your current image" : "use as a reference"}. Saved instructions are added to your prompt for review.</p>
        {!items.length && <p>No matching memories.</p>}
        {items.map(item => <section key={item.id}>
          <strong>{item.name}</strong> · {item.kind}
          {item.instructions && <p>{item.instructions}</p>}
          <div className="memory-views">
            {item.files.map((file, i) => <button className="ghost" disabled={busy} key={file} onClick={() =>
              run(async () => apply(await image(profileMedia(prof, file), file.split("/").pop()!), item.instructions))}>
              <img loading="lazy" src={profileMedia(prof, file)} alt={item.name + " view " + (i + 1)} />
              Use view {i + 1}</button>)}
          </div>
          {!item.files.length && item.instructions && <button className="ghost" onClick={() => {
            apply(undefined, item.instructions); close();
          }}>Use instructions</button>}
        </section>)}
      </>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="review-controls">
      {take && <button type="submit" form="save-visual" disabled={busy}>Save to profile</button>}
      <button className="ghost" disabled={busy} onClick={close}>Cancel</button>
    </div>
  </dialog>;
}
