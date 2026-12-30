import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, media } from "../api";
import type { Comparison, ModelInfo, Project, VideoSettings } from "../types";
import { formatUsd } from "../util";
import { useModels } from "../hooks";
import { Picker } from "./Controls";
import Icon from "./Icon";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6 });
const kleinLimit = "No images or personal data of anyone under 18";

function studioTrial(model: ModelInfo) {
  const trial = model.studio_trial;
  if (!trial || !model.expires_at || model.expires_at * 1000 <= Date.now()) return;
  if (trial.revision[0] !== model.route_revision?.[0] || trial.revision[1] !== model.route_revision[1]) return;
  const date = new Date(trial.verified_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const count = trial.samples ?? 1;
  const one = trial.with_one_reference ?? 0;
  const two = trial.with_two_references ?? 0;
  const task = trial.input === "first_frame"
    ? [count === 1 ? "One clip from a start frame" : count + " clips from start frames"]
    : [count + (count === 1 ? " image" : " images"), count > one + two && (count - one - two) + " from text",
       one > 0 && one + " with one reference", two > 0 && two + " with two references"];
  const audio = trial.audio == null ? "" : trial.audio ? "Audio on" : "Audio off";
  return ["Last tested " + date, ...task, trial.resolution, trial.aspect,
    trial.seconds && trial.seconds + "s", audio].filter(Boolean).join(" · ");
}

export function ModelPills({ kind, value, onChange, duration }: {
  duration?: number;
  kind: "image" | "video" | "inpaint";
  value: string;
  onChange: (v: string) => void;
}) {
  const { data: models, isError } = useModels();
  const entries = Object.entries(models ?? {}).filter(([, m]) => m.kind === kind);

  const selected = entries.find(([key]) => key === value)?.[1];
  const trial = selected && !isError ? studioTrial(selected) : undefined;
  const providers = [...new Set(entries.map(([, m]) => m.backend ?? "Demo"))];
  return (
    <div style={{ minWidth: 0, maxWidth: "100%" }}>
      <select aria-label={kind + " model"} value={value} disabled={!entries.length}
        style={{ width: "100%", maxWidth: "100%" }} onChange={e => onChange(e.target.value)}>
        {!selected && <option disabled value={value}>{models ? (kind === "video" && value === "auto" ? "Automatic selection" : value + " unavailable · choose a model") : "Loading models…"}</option>}
        {providers.map(provider => (
          <optgroup key={provider} label={provider === "openrouter" ? "OpenRouter" : provider === "wavespeed" ? "WaveSpeed" : provider === "local" ? "On this server" : provider === "fake" ? "Free previews" : provider}>
            {entries.filter(([, m]) => (m.backend ?? "Demo") === provider).map(([key, m]) => {
              const seconds = duration && m.estimates?.[duration] !== undefined
                ? duration : m.default_seconds ?? 5;
              const price = m.estimates?.[seconds] ?? m.price;
              return <option key={key} value={key} disabled={!!m.preview_reason}>
                {reviewName(key)}{m.preview_reason && " · Preview only"} · {m.backend === "fake" ? "Free" : m.price_unavailable ? "Price unavailable" : `~${usd.format(price)}`}{kind === "video" ? " / " + seconds + "s" : ""}
                {m.max_refs ? " · " + m.max_refs + " refs" : ""}
              </option>;
            })}
          </optgroup>
        ))}
      </select>
      {selected && <small className="muted" style={{ display: "block", marginTop: 4 }}>
        {selected.preview_reason ?? selected.notes}
        {selected.price_unavailable ? " · Pricing unavailable. Paid generation is blocked." :
          selected.priced_at ? ` · ${selected.backend === "runpod" ? "Operator allowance reviewed" : "Rates checked"} ${new Date(selected.priced_at * 1000).toLocaleString()}` : ""}
        {selected.variable && " · Token use can change the total."}
        {trial && <span style={{ display: "block" }}>{trial}</span>}
      </small>}
    </div>
  );
}

export function CostBadge({ model, count = 1 }: { model: string; count?: number }) {
  const { data: models } = useModels();
  const entry = models?.[model];
  const price = entry?.estimates?.[entry.default_seconds ?? 5] ?? entry?.price ?? 0;
  const total = price * count;
  if (entry?.price_unavailable) return <span>Price unavailable</span>;
  if (total === 0) return null;
  return (
    <span className="mono" style={{ fontSize: "0.72rem", color: "var(--gold)" }}>
      ~{usd.format(total)}
    </span>
  );
}

type MediaKind = "image" | "video";
const makers: Record<string, string> = {
  google: "Google", openai: "OpenAI", bytedance: "ByteDance", "bytedance-seed": "ByteDance",
  "black-forest-labs": "Black Forest Labs", "x-ai": "xAI", minimax: "MiniMax",
};
export function reviewName(key: string) {
  if (key === "fake-image") return "Layout preview (non-AI)";
  if (key === "fake-video") return "Camera preview (non-AI)";
  if (key === "seedance-mini-480p") return "Seedance 2.0 Mini · 480p draft";
  if (key === "seedance-mini-720p") return "Premium · Seedance 2.0 Mini · 720p";
  if (key === "wan-2.2-5b-economy") return "Economy · Wan 2.2 5B · 720p";
  if (key === "flux-3-klein") return "FLUX 3 Image Klein";
  if (key === "seedream-5-flash") return "Seedream 5.0 Flash";
  if (key === "grok-imagine-1.5-lite") return "Grok Imagine 1.5 Lite";
  return displayName(key);
}
function displayName(key: string) {
  return key.replace(/-or$/, "").replace(/^fake-/, "demo-").replace(/-/g, " ")
    .replace(/\b\w/g, c => c.toUpperCase()).replace("Gpt ", "GPT ").replace("Nano Banana", "Gemini Nano Banana");
}

export function plannedPrice(model: ModelInfo, seconds: number, refs: number) {
  if (model.reference_prices?.length) {
    return model.reference_prices[Math.min(refs, model.reference_prices.length - 1)];
  }
  return model.planned_per_s != null ? model.planned_per_s * seconds + (model.input_fee ?? 0) :
    model.planned_price ?? model.estimates[seconds];
}

export function withAudioPrice(model: ModelInfo, audio?: boolean) {
  const estimates = audio == null ? undefined : model.audio_estimates?.[audio ? "on" : "off"];
  return estimates ? { ...model, estimates } : model;
}

export function SingleImage({ count, estimate, disabled, choose }: {
  count: number; estimate?: number; disabled: boolean; choose: () => void;
}) {
  if (count < 2 || !estimate || estimate <= 0 || !Number.isFinite(estimate)) return null;
  return <button type="button" className="single-image" onClick={choose} disabled={disabled}>
    Try one for ~{formatUsd(estimate)} · {formatUsd(estimate * (count - 1))} less
  </button>;
}

// Compare the same briefs for every candidate. Apply observed selection rates
// to the latest quote so an old discount cannot determine today's choice.
function matchedCosts<T extends { key: string; estimate: number }>(groups: Comparison[], candidates: T[], quantity: number) {
  if (candidates.length < 2) return;
  const keys = new Set(candidates.map(r => r.key));
  const shared = groups.filter(g => candidates.every(r => g.results.some(t => t.model === r.key)) &&
    g.results.every(t => !keys.has(t.model) || t.state === "confirmed"));
  if (shared.length < 3) return;
  const costs = candidates.map(candidate => {
    const runs = shared.flatMap(g => g.results.filter(t => t.model === candidate.key));
    const kept = runs.filter(t => t.accepted).length;
    const perSelection = kept ? candidate.estimate / quantity * runs.length / kept : Infinity;
    return { candidate, kept, count: runs.length, perSelection };
  });
  if (costs.some(item => !item.kept)) return;
  costs.sort((a,b) => a.perSelection - b.perSelection);
  if (costs[0].perSelection + 1e-9 >= costs[1].perSelection) return;
  return { ...costs[0], briefs: shared.length };
}

export function ModelCatalog({ kind, value, duration, remaining, onChange, project, quick, refs, quantity, textOnly, endFrame, audio, saved }: (
  { project: Project; quick?: never } | { quick: { profile: string; aspect: string }; project?: never }
) & {
  refs: number; quantity: number; textOnly: boolean; endFrame: boolean; audio?: boolean;
  kind: MediaKind; value: string; duration?: number; remaining?: number;
  saved?: { aspect: string; video?: VideoSettings; disabled: boolean };
  onChange: (id: string, kind: MediaKind) => void;
}) {
  const profile = project ? project.profile : quick.profile;
  const aspect = saved?.aspect ?? (project ? project.settings.aspect : quick.aspect);
  const models = useModels();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, search] = useState("");
  const [filter, setFilter] = useState<MediaKind | "all">("all");
  const [compatible, setCompatible] = useState(false);
  const [available, onlyAvailable] = useState(false);
  const [compare, setCompare] = useState<string[]>([]);
  const [opened, setOpened] = useState(false);
  const [task, setTask] = useState("");
  const [favoritesOnly, limitFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const storageKey = "sf:favorite-models:" + profile;
  const directory = useQuery({
    queryKey: ["model-directory", profile], queryFn: () => api.directory(profile),
    enabled: opened, staleTime: 60000, refetchInterval: opened ? 300000 : false, retry: false,
  });
  function toggleFavorite(key: string) {
    const next = favorites.includes(key) ? favorites.filter(id => id !== key) : [...favorites, key];
    setFavorites(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Private browser session */ }
  }
  const [sort, setSort] = useState("fit");
  const examples = opened && project ? [
    ...project.scenes.flatMap(scene => [...scene.images, ...scene.clips.filter(c => c.status === "completed")]),
    ...project.clips.filter(c => c.status === "completed"),
  ].sort((a,b) => b.created_at.localeCompare(a.created_at)) : [];
  function row([key, model]: [string, ModelInfo]) {
    model = withAudioPrice(model, audio);
    const vendor = model.id?.split("/")[0] ?? "";
    const maker = model.backend === "fake" ? "Demo" : model.backend === "runpod" ? "RunPod" :
      makers[vendor] ?? vendor.replace(/^./, c => c.toUpperCase());
    const seconds = model.kind === "video" && duration && model.estimates[duration] != null
      ? duration : model.default_seconds ?? 5;
    const video = model.kind === "video";
    const count = video ? 1 : quantity;
    const extra = video && endFrame && model.supports_last_frame ? model.input_fee ?? 0 : 0;
    const cost = (model.estimates[seconds] + extra) * count;
    const estimate = (plannedPrice(model, seconds, refs) + extra) * count;
    const expired = model.expires_at != null && model.expires_at * 1000 <= Date.now();
    const noPrice = model.price_unavailable || !Number.isFinite(cost) || expired ||
      ((model.backend === "openrouter" || model.backend === "wavespeed") && (!model.priced_at || models.isError));
    const backend = model.backend ?? "";
    const info = directory.data;
    const catalog = info?.catalog[model.kind];
    const listing = catalog?.[model.id ?? ""];
    const configured = info?.configured[backend];
    const changed = listing && model.route_revision && (listing.revision !== model.route_revision[0] ||
      (listing.created ?? null) !== model.route_revision[1]);
    const preview = model.preview_reason ||
      (expired ? "Price expired. Refresh models." : noPrice ? "No current price" :
       changed ? "Model revision changed. Refresh prices." :
       backend === "openrouter" && directory.isError ? "Unable to verify provider availability" :
       info && !info.allowed ? "This profile hasn’t granted generation access" :
       configured === false ? "Provider is not configured for this profile" :
       backend === "openrouter" && info && !catalog ? "Provider listing unavailable" :
       backend === "openrouter" && catalog && !listing ? "No longer in the provider catalog" :
       !info && backend !== "fake" ? directory.isError ? "Unable to check configuration" : "Checking configuration…" : "");
    const route = [backend, model.id, backend === "openrouter" && listing?.revision !== model.id && listing?.revision].filter(Boolean).join(" · ");
    const rate = model.priced_at ? "Price checked " + new Date(model.priced_at * 1000).toLocaleString() : "";
    const roles = model.reference_only ? "Reference image" : model.supports_last_frame ? "Start + end frames" :
      model.supports_i2v === true ? "Start frame" : "Text only";
    const price = model.backend === "fake" ? "Free" : noPrice || changed ? "No price" :
      "~" + usd.format(estimate) + (video ? " / " + seconds + "s" : count > 1 ? " / " + count + " images" : "");
    const capacity = model.max_refs ?? 0;
    const mismatch = model.aspect_ratios?.length && !model.aspect_ratios.includes(aspect)
      ? "Doesn’t support " + aspect :
      !video ? (capacity < refs ? capacity === 0 ? "Doesn’t accept references" : "Only " + capacity + " of " + refs + " references fit" : "") :
      endFrame && !model.supports_last_frame ? "Doesn’t support an ending frame" :
      audio != null && !model.supports_audio ? "Can’t apply the selected audio setting" :
      textOnly && !model.supports_text_video ? "Requires a starting frame" :
      !textOnly && model.supports_i2v === false ? "Skips the starting frame" :
      duration && model.estimates[duration] == null ? "Changes duration to " + seconds + "s" : "";
    const fits = !mismatch;
    const reason = preview || mismatch || (cost > 0 && remaining == null ? "Waiting for a verified budget" :
      cost > 0 && cost > (remaining ?? Infinity) + 1e-9 ? "Exceeds available budget" : "");
    const samples = examples.filter(t => t.model === key && t.file);
    const sample = samples[0];
    const time = sample?.meta.elapsed_seconds;
    const resolution = model.kind === "video" ? model.resolutions?.[0] : model.image_options?.resolution;
    const trial = listing && !changed && !directory.isError && !noPrice ? studioTrial(model) : undefined;
    const detail = video ? roles + (extra ? " · Ending frame included" : "") : capacity + (capacity === 1 ? " ref" : " refs");
    const specs = [maker, model.kind, resolution, model.image_options?.quality, detail].filter(Boolean).join(" · ");
    return { key, model, maker, price, preview, route, rate, trial, resolution, showHold: !noPrice && !changed && (model.planned_price != null || estimate < cost),
      evidence: sample ? "Latest example · inputs may differ · " + sample.created_at.slice(0,10) : project ? "No project result yet" : "",
      name: reviewName(key), reason, fits, cost, specs,
      estimate, seconds,
      time: typeof time === "number" ? time : undefined,
      src: sample && project ? media(profile, project.slug, sample.file) : undefined };
  }
  const rows = Object.entries(models.data ?? {})
    .filter(([, m]) => m.kind === "image" || (m.kind === "video" && (m.supports_i2v !== false || m.backend === "fake")))
    .map(row);
  const selected = rows.find(r => r.key === value && r.model.kind === kind);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const other = (["image","video"] as const).flatMap(type => Object.entries(directory.data?.catalog[type] ?? {})
    .filter(([id]) => !rows.some(r => r.model.backend === "openrouter" && r.model.id === id))
    .map(([id, entry]) => ({ id, type, label: entry.name, detail: [entry.inputs.join(", "), ...entry.roles].filter(Boolean).join(" · "),
      reason: "Listed by OpenRouter · Studio has not verified the adapter and price." })))
    .concat((directory.data?.retired ?? []).map(item => ({ id: item.id, type: item.kind, label: displayName(item.key),
      detail: item.backend, reason: "Retired route · Choose another model." })))
    .filter(item => terms.every(term => [item.id, item.label, item.type, item.detail].join(" ").toLowerCase().includes(term)));
  const matchesTask = (r: typeof rows[number]) => !task ||
    (task === "tested" && !!r.trial) ||
    (task === "references" && r.model.kind === "image" && (r.model.max_refs ?? 0) >= Math.max(1, refs)) ||
    (task === "animate" && r.model.supports_i2v === true) ||
    (task === "frames" && r.model.supports_last_frame) ||
    (task === "text" && r.model.kind === "video" && (r.model.supports_text_video || r.model.backend === "fake"));
  const results = rows.filter(r => (filter === "all" || filter === r.model.kind) &&
    matchesTask(r) && (!favoritesOnly || favorites.includes(r.key)) &&
    (!compatible || (r.model.kind === "image" && r.fits)) &&
    (!available || (!r.reason && r.fits)) && terms.every(term =>
      [r.maker, r.name, r.key, r.model.backend, r.model.id].join(" ").toLowerCase().includes(term)))
    .sort((a,b) => Number(!!a.reason) - Number(!!b.reason) ||
      (sort === "cost" ? a.estimate - b.estimate :
       sort === "speed" ? (a.time ?? Infinity) - (b.time ?? Infinity) :
       Number(b.model.kind === kind) - Number(a.model.kind === kind) || Number(b.fits) - Number(a.fits) ||
       Number(!!b.src) - Number(!!a.src)) || a.name.localeCompare(b.name));
  const role = saved?.video?.frame_role ?? (textOnly ? "none" : selected?.model.reference_only ? "reference" : "start");
  const seconds = duration ?? selected?.seconds;
  const paid = rows.filter(r => !r.reason && r.cost > 0 && Number.isFinite(r.estimate) && r.estimate > 0 &&
    r.model.kind === kind && !r.model.fallback && !models.isError && !directory.isError &&
    (kind === "image" || ((!seconds || r.seconds === seconds) &&
      (role === "none" || (role === "reference" ? r.model.reference_only : r.model.supports_i2v && !r.model.reference_only)) &&
      (!saved?.video || r.resolution === saved.video.resolution))))
    .sort((a,b) => a.estimate - b.estimate);
  const history = useQuery({
    queryKey: ["analytics", profile, "catalog"], queryFn: () => api.profileAnalytics(profile),
    enabled: opened && !saved && (paid.length > 1 || compare.length === 2), staleTime: 0, gcTime: 0, retry: false,
  });
  const groups = !opened || history.isError || history.isFetching ? [] : (history.data?.comparisons ?? []);
  const similar = groups.filter(g => g.kind === kind && g.aspect === aspect && (kind === "image"
    ? !g.mask && g.references === refs : g.seconds === seconds && g.frame_role === role &&
      g.end_frame === endFrame && (g.audio ?? undefined) === audio && paid.every(r => r.resolution === g.resolution)));
  const observed = matchedCosts(similar, paid, kind === "image" ? quantity : 1);
  const suggested = observed?.candidate ?? paid[0];
  const klein = paid.find(r => r.key === "flux-3-klein");
  const seedream = paid.find(r => r.key === "seedream-5-flash");
  const savings = klein?.trial && seedream?.trial && !models.isFetching && !directory.isFetching &&
    klein.resolution === seedream.resolution && !klein.model.variable && !seedream.model.variable
    ? seedream.estimate - klein.estimate : 0;
  const savingLabel = savings > 1e-8 && seedream
    ? formatUsd(savings) + " less than " + seedream.name + " for " + quantity + (quantity === 1 ? " image" : " images")
    : "";
  const reason = observed
    ? "Suggested · ~" + formatUsd(observed.perSelection) + (kind === "image" ? " per favorite" : " per kept clip") +
      " at current prices · " + observed.kept + " of " + observed.count + " selected across " + observed.briefs + " matched briefs"
    : paid.length === 1 ? "Only paid match for these settings" : "Lowest paid estimate for these settings";
  if (suggested && sort === "fit" && results.includes(suggested)) {
    const first = results.findIndex(r => r.model.kind === kind && r.cost > 0);
    results.splice(results.indexOf(suggested), 1);
    results.splice(first, 0, suggested);
  }
  const pair = rows.filter(r => compare.includes(r.key));
  const comparing = pair.length === 2;
  const match = comparing && groups.find(g => g.slug === (project?.slug ?? "_quick") &&
    pair.every(r => g.results.some(t => t.model === r.key)));
  if (match) for (const item of pair) {
    const take = match.results.find(t => t.model === item.key)!;
    item.src = media(profile, match.slug, take.file);
    item.evidence = "Same inputs · " + formatUsd(take.usd) + " " + take.state + (take.accepted ? " · Selected" : "");
    item.time = undefined;
  }
  function choose(r: typeof rows[number]) {
    onChange(r.key, r.model.kind);
    dialog.current?.close();
  }
  function example(r: typeof rows[number], full = false) {
    if (!opened || !r.src) return <span className="sample-placeholder">{full ? "No project take yet" : r.maker.slice(0,2).toUpperCase()}</span>;
    return r.model.kind === "image" ? <img loading="lazy" alt={r.name + " project example"} src={r.src} /> :
      <video muted playsInline controls={full} preload="metadata" src={r.src} />;
  }
  if (saved) {
    const alternatives = paid.filter(r => r.key !== value);
    return <details className="matched-choices" onToggle={e => setOpened(e.currentTarget.open)}>
      <summary>Try another model with these inputs</summary>
      <p>Reuse the saved prompt, format and files for one {kind === "image" ? "image" : "clip"}. Review the cost before generating.</p>
      {opened && (directory.isFetching || models.isFetching ? <small>Checking prices…</small> :
        directory.isError || models.isError ? <small>Couldn’t verify prices. Reopen to try again.</small> :
        !alternatives.length ? <small>No other paid model fits these inputs and the available budget.</small> :
        alternatives.map(r => <button key={r.key} type="button" disabled={saved.disabled} onClick={() => choose(r)}>
          Review {r.name} · {r.price}{r === klein && <small>{kleinLimit}</small>}</button>))}
    </details>;
  }
  return <>
    <button ref={trigger} type="button" className="model-trigger" id="shot-model" aria-haspopup="dialog"
      onClick={() => {
        try {
          const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
          setFavorites(Array.isArray(saved) ? saved.filter(id => typeof id === "string") : []);
        } catch { setFavorites([]); }
        limitFavorites(false); setTask("");
        setOpened(true); setCompare([]); search(""); setFilter(quick ? kind : "all"); onlyAvailable(false); setCompatible(false);
        dialog.current?.showModal();
        if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
      }}>
      <span><small>Browse models</small>{selected?.name ?? (models.isLoading ? "Checking prices…" : "Choose model")}</span>
      <span>{quick ? (kind === "image" ? selected?.model.image_options?.resolution :
        selected && [selected.model.resolutions?.[0], selected.seconds + "s"].filter(Boolean).join(" · ")) :
        selected?.price}<Icon name="down" size={14} /></span>
    </button>
    <dialog className="model-browser" ref={dialog} onClick={event => {
      if (event.target === event.currentTarget && event.clientX !== 0) {
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)
          event.currentTarget.close();
      }
    }} onCancel={event => event.stopPropagation()}
      onClose={event => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        setOpened(false);
        setCompare([]);
        trigger.current?.focus({ preventScroll: true });
      }}
      aria-label="Model catalog">
      <div className="section-line"><strong>{comparing ? "Compare models" : "Model catalog"}</strong>
        <button className="icon-close" type="button" aria-label="Close catalog" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
      {!comparing && <>
      <input ref={input} type="search" aria-label="Search models" placeholder="Search models or providers" value={query}
        onChange={e => search(e.target.value)} />
      <div className="catalog-filters">
        {(["all","image","video"] as const).map(k => <button type="button" key={k} aria-pressed={filter === k}
          onClick={() => { setFilter(k); setTask(""); if (k === "video") setCompatible(false); }}>{k === "all" ? "All" : k === "image" ? "Images" : "Video"}</button>)}
        <button type="button" aria-pressed={available} onClick={() => { onlyAvailable(!available); if (task === "other") setTask(""); }}>Available only</button>
        <button type="button" aria-pressed={favoritesOnly} onClick={() => {
          setCompare([]); limitFavorites(!favoritesOnly); if (task === "other") setTask("");
        }}>Favorites</button>
        {refs > 0 && <button type="button" aria-pressed={compatible} onClick={() => {
          setCompare([]); setFilter("image"); setTask(""); setCompatible(!compatible);
        }}>{refs === 1 ? "Fits 1 reference" : "Fits all " + refs + " refs"}</button>}
      </div>
      </>}
      <div className="catalog-tasks">
        {comparing ? <button type="button" autoFocus onClick={() => setCompare([])}>Back to models</button> :
        <Picker label="Generation task" value={task} onChange={next => {
          setTask(next); setFilter("all"); setCompare([]); setCompatible(false);
          if (next === "other") { limitFavorites(false); onlyAvailable(false); }
        }} options={[
          {value:"", label:"All tasks"}, {value:"references", label:"Image with references"},
          {value:"tested", label:"Tested by Amesroom Studio"}, {value:"animate", label:"Animate a frame"},
          {value:"frames", label:"Start and end frames"}, {value:"text", label:"Text to video"},
          {value:"other", label:"Unverified and retired routes"},
        ]} />}
        <button type="button" disabled={directory.isFetching || models.isFetching}
          onClick={() => { directory.refetch(); models.refetch(); if (history.isEnabled) history.refetch(); }}>Refresh</button>
      </div>
      {!comparing && task !== "other" && <div className="catalog-order">
        <Picker label="Model order" value={sort} onChange={setSort}
          options={[{value:"fit", label:quick ? "Best match" : "Fit for this shot"}, {value:"cost", label:"Lowest estimate"},
            ...(project ? [{value:"speed", label:"Fastest last take"}] : [])]} />
        <small>{pair.length ? "Pick another" : "Compare two"}</small>
        {!!pair.length && <button onClick={() => setCompare([])}>Clear</button>}
      </div>}
      {task === "other" ? <div className="catalog-rows">
        {directory.isFetching && <p>Checking provider listings…</p>}
        {(directory.error || (directory.data && Object.values(directory.data.catalog).some(c => !c))) &&
          <p role="alert">Some provider listings are unavailable. Refresh to retry.</p>}
        {!directory.isFetching && !other.length && <p>No matching listings.</p>}
        {other.map(item => <article className="catalog-listing" key={item.type+item.id+item.detail}>
          <strong>{item.label}</strong><small>{item.type} · {item.id} · {item.detail}</small><small>{item.reason}</small>
        </article>)}
      </div> : comparing ? <div className="compare-models">
        {pair.map(r => <article key={r.key}>
          {pair.some(item => item.src) && <div className="model-sample">{example(r,true)}</div>}
          <strong>{r.name}</strong><small>{r.specs}</small>
          <b>{r.price}</b>
          {r === klein && savingLabel && pair.some(item => item === seedream) && <small className="model-fit">{savingLabel}</small>}
          {r.key === "flux-3-klein" && <small className="reason">{kleinLimit}</small>}
          {r.showHold && <small>{usd.format(r.cost)} reserved · token billing</small>}
          {r.trial && <small>{r.trial}</small>}
          {r.reason && <small className="reason">{r.preview && "Preview only · "}{r.reason}</small>}
          {r.trial && r.model.studio_trial?.observation && <small>{r.model.studio_trial.observation}</small>}
          {r.rate && <small>{r.rate}</small>}
          {r.evidence && <small>{r.evidence}{r.time != null && " · " + r.time + "s for last take"}</small>}
          <details><summary>Model ID</summary><small>{r.route}</small></details>
          <button className="action" onClick={() => choose(r)}>{r.preview ? "Preview model" : "Use model"}</button>
        </article>)}
      </div> : <div className="catalog-rows" key={query + filter + available + sort}>
        {!results.length && <p>{models.isLoading ? "Loading models…" : models.isError ? "Couldn’t load models." : "No matches. Try another name or filter."}</p>}
        {results.map(r => <div key={r.key} className="catalog-entry">
          <button type="button" aria-pressed={r.key === value && kind === r.model.kind} onClick={() => choose(r)}
            title={[r.evidence, r.trial, r.rate].filter(Boolean).join(" · ")}>
            <span className="model-sample">{example(r)}</span>
            <span><strong>{r.name}</strong><small>{r.specs}</small>
              {r === suggested && <small className="model-fit">{r === klein && savingLabel && !observed ? savingLabel : reason}</small>}
              {r.key === "flux-3-klein" && <small className="reason">{kleinLimit}</small>}
              <small>{[r.trial && "Tested", r.rate].filter(Boolean).join(" · ")}</small>
              {r.reason && <small className="reason">{r.preview && "Preview only · "}{r.reason}</small>}
              {r.time != null && <small>Last take · {r.time}s</small>}</span>
            <span>{r.price}{r.showHold && <small>Hold {usd.format(r.cost)}</small>}</span>
          </button>
          <div className="catalog-actions">
          <button type="button" className="catalog-star" aria-label={"Favorite " + r.name} aria-pressed={favorites.includes(r.key)}
            onClick={() => toggleFavorite(r.key)}>{favorites.includes(r.key) ? "★" : "☆"}</button>
          <label className="catalog-compare"><input type="checkbox" aria-label={"Compare " + r.name} checked={compare.includes(r.key)}
            onChange={e => setCompare(e.target.checked ? [...compare,r.key] : compare.filter(k => k !== r.key))} /></label>
          </div>
        </div>)}
      </div>}
      <small>Estimates in USD. Compare models to see trial details{project && " and project examples"}.</small>
    </dialog>
  </>;
}
