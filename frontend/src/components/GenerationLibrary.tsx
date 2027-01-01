import { Picker } from "./Controls";
import Icon from "./Icon";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, media, type LibraryItem } from "../api";
import type { Project, Scene } from "../types";
import { toastOk } from "./toast";
import { reviewName } from "./ModelPills";

const filters = ["project", "kind", "scene", "character", "style", "model", "status"] as const;
const filename = (row: LibraryItem, index: number) =>
  String(index + 1).padStart(4, "0") + "." + row.file.split(".").at(-1)?.toLowerCase();

type LibraryProps = { close: () => void } & (
  | { profile: string; workspace?: {
      useImage: (file: File, mode: "image" | "video") => void;
      usePrompt: (prompt: string, mode: "image" | "video") => void;
      initialFile?: string;
    } }
  | { project: Project; scene?: Scene; locked: boolean; refresh: () => Promise<void>; exportProject?: boolean }
);

export default function GenerationLibrary({ close, ...scope }: LibraryProps) {
  const profile = "profile" in scope ? scope.profile : scope.project.profile;
  const workspace = "profile" in scope ? scope.workspace : undefined;
  const exportSlug = "project" in scope && scope.exportProject ? scope.project.slug : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, search] = useState("");
  const [favorite, favorites] = useState(false);
  const [filter, change] = useState<Record<string, string>>({});
  const [day, date] = useState("");
  const [focus, preview] = useState<string>();
  const [limit, setLimit] = useState(24);
  useEffect(() => { setLimit(24); }, [query, favorite, filter, day]);
  const [order, select] = useState<LibraryItem[]>([]);
  const [review, show] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const library = useQuery({
    queryKey: ["generation-library", profile], queryFn: () => api.library(profile),
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (workspace) return;
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  // Export mode is a project-scoped selection, even after clearing search filters.
  const allRows = library.data ?? [];
  const rows = exportSlug === null ? allRows : allRows.filter(row => row.project === exportSlug && row.kind === "clip");
  const current = focus === undefined && workspace?.initialFile
    ? rows.find(row => row.project === "_quick" && row.file === workspace.initialFile)
    : rows.find(row => row.id === focus);
  function top() {
    if (workspace) dialog.current?.scrollIntoView({ block: "start" });
    else dialog.current?.scrollTo(0, 0);
  }
  const chosen = new Set(order.map(row => row.id));
  const available = new Set(rows.filter(row => row.available).map(row => row.id));
  const visible = rows.filter(row =>
    (!favorite || row.favorite) && (!day || row.created.startsWith(day)) &&
    filters.every(key => !filter[key] || filter[key] === (key === "project" ? row.project || "@profile" : row[key])) &&
    [row.title, row.scene, row.project_name, row.prompt, row.model, reviewName(row.model), row.character, row.style]
      .some(text => text?.toLowerCase().includes(query.trim().toLowerCase())));
  const url = (row: LibraryItem) => media(profile, row.project, row.file);
  const images = new Map(allRows.filter(r => r.kind === "image" && r.available)
    .map(r => [r.project + "/" + r.file, r]));
  function toggle(row: LibraryItem) {
    select(chosen.has(row.id) ? order.filter(r => r.id !== row.id) : [...order, row]);
  }
  function move(index: number, delta: number) {
    const next = order.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    select(next);
  }
  async function run(action: () => Promise<void>) {
    wait(true);
    fail("");
    try { await action(); }
    catch (e) { fail(String(e)); await library.refetch(); }
    finally { wait(false); }
  }
  async function checkOriginal(row: LibraryItem) {
    const checked = await library.refetch();
    if (checked.isError) throw new Error("Could not verify the original. Refresh the library.");
    if (!checked.data?.some(r => r.id === row.id && r.available))
      throw new Error("The original changed or was removed. Choose it again in the library.");
  }
  async function originalFile(row: LibraryItem) {
    const response = await fetch(url(row));
    if (!response.ok) throw new Error("Could not read this original. Refresh the library.");
    const blob = await response.blob();
    await checkOriginal(row);
    return new File([blob], row.file.split("/").at(-1)!, { type: blob.type });
  }
  async function copy(row: LibraryItem) {
    if (!("project" in scope) || scope.locked) return;
    const { project, scene, refresh } = scope;
    const { slug } = project;
    const file = await originalFile(row);
    if (row.kind === "clip") {
      await api.importFootage(profile, slug, file);
    } else if (scene) {
      const form = new FormData();
      form.set("file", file);
      form.set("active_shot", scene.active_shot ?? "");
      await api.importImage(profile, slug, scene.id, form);
    } else return;
    await refresh();
    toastOk("Copied to " + project.name);
    close();
  }
  function tile(row: LibraryItem) {
    const video = row.kind === "clip";
    const poster = video && row.source ? images.get(row.project + "/" + row.source) : undefined;
    const relation = !current ? "" : row.file && row.file === current.source ? "Source" :
      row.source && row.source === current.file ? (video ? "Child clip" : "Variation") : "Related take";
    return <article key={row.id}>
      <button className="asset-preview" onClick={() => { preview(row.id); top(); }}>
        {!row.available ? <span>{row.status}</span> : video && !poster ?
          <video preload="metadata" muted playsInline src={url(row) + "#t=0.001"} /> :
          <img loading="lazy" src={url(poster ?? row)} alt="" />}
        {video && row.available && <b className="clip-badge" title={poster ? "Source image · open to play the clip" : "Play clip"}>
          <Icon name="video" size={15} />Clip
        </b>}
        <strong>{video ? row.title.replace(/^clip-(\d+)$/, "Clip $1") : row.title}</strong>
        <small>{row.favorite && "★ "}{relation || row.kind} · {row.project_name}</small>
      </button>
      {video && <button disabled={!row.available || busy} aria-pressed={chosen.has(row.id)} onClick={() => toggle(row)}>
        {chosen.has(row.id) ? "Remove #" + (order.findIndex(r => r.id === row.id) + 1) : "Add to download"}
      </button>}
    </article>;
  }
  const related = current ? rows.filter(row => row.project === current.project && row.id !== current.id && (
    (current.shot && current.shot === row.shot && current.kind === row.kind) ||
    (current.file && row.source === current.file) || (current.source && [row.file, row.source].includes(current.source))
  )) : [];
  return <dialog open={workspace ? true : undefined} className={"generation-library" + (workspace ? " inline-library" : "")} aria-label={exportSlug !== null ? "Export project clips" : "Generation library"} ref={dialog}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header>
      <strong>{exportSlug !== null ? "Export clips" : workspace ? "Profile gallery" : "Library"}</strong>
      {(review || current) && <button disabled={busy} onClick={() => { preview(""); show(false); fail(""); }}>Browse</button>}
      {!review && !!order.length && <button disabled={busy} onClick={() => {
        show(true); top(); library.refetch();
      }}>Review {order.length} clips</button>}
      <button disabled={busy} onClick={close}>{workspace ? "Recent takes" : "Close"}</button>
    </header>
    {exportSlug !== null && !review && !current && <p>Choose takes from this project, then review their order. Download a ZIP, extract the numbered originals, and import them into CapCut or another editor. No generation or sequence changes.</p>}
    {library.isFetching && <p role="status">Checking files…</p>}
    {library.error && <p role="alert">Could not load the library. <button onClick={() => library.refetch()}>Retry</button></p>}
    {error && <p role="alert">{error}</p>}
    {review ? <>
      <h2>Download original clips</h2>
      <p>Only the numbered original video files go into the ZIP. Extract it before importing into CapCut or another editor. Your sequence stays unchanged; trims, transitions and audio edits are not included.</p>
      {order.map((row, i) => <div className="asset-order" key={row.id}>
        <div>{available.has(row.id) && <video preload="metadata" playsInline muted src={url(row) + "#t=0.001"} />}
          <strong>{filename(row,i)} · {row.title}</strong><small>{row.project_name}</small>
          {!available.has(row.id) && <span role="alert">Missing or changed. Remove this clip to continue.</span>}</div>
        <button disabled={busy || !i} onClick={() => move(i,-1)}>Earlier</button>
        <button disabled={busy || i === order.length - 1} onClick={() => move(i,1)}>Later</button>
        <button disabled={busy} onClick={() => toggle(row)}>Remove</button>
      </div>)}
      <button className="action" disabled={busy || library.isFetching || library.isError || !order.length || order.some(r => !available.has(r.id))}
        onClick={() => run(() => api.originals(profile, order.map(r => r.id)))}>{busy ? "Preparing files…" : "Download ZIP"}</button>
    </> : current ? <>
      <div className="asset-detail">
        {current.available ? current.kind === "clip" ?
          <video key={current.id} controls playsInline src={url(current)} /> :
          <img src={url(current)} alt={current.title}/> : <p>{current.status}</p>}
        <div>
          <h2>{current.title}</h2>
          <small>{[current.project_name, current.kind, reviewName(current.model), current.created.slice(0,10)].filter(Boolean).join(" · ")}</small>
          <p>{current.prompt}</p>
          {workspace && current.prompt && <button disabled={busy}
            onClick={() => workspace.usePrompt(current.prompt, current.kind === "clip" ? "video" : "image")}>
            Use {current.kind === "clip" ? "motion" : "prompt"}</button>}
          {workspace && current.available && current.kind !== "clip" && <>
            <button className="action" disabled={busy} onClick={() => run(async () =>
              workspace.useImage(await originalFile(current), "image"))}>Use as reference</button>
            <button disabled={busy} onClick={() => run(async () =>
              workspace.useImage(await originalFile(current), "video"))}>Use as start frame</button>
          </>}
          {current.available && <>
            <button disabled={busy} onClick={() => run(() => api.original(profile, current, () => checkOriginal(current)))}>
              Download original
            </button>
            {current.kind === "clip" && <button disabled={busy} onClick={() => toggle(current)}>
              {chosen.has(current.id) ? "Remove from download" : "Add to download"}</button>}
            {exportSlug === null && "project" in scope && (current.kind === "clip"
              ? current.project !== scope.project.slug && <button disabled={busy || scope.locked}
                  onClick={() => run(() => copy(current))}>Copy and append to {scope.project.name}</button>
              : scope.scene && <button disabled={busy || scope.locked}
                  onClick={() => run(() => copy(current))}>
                  Copy as a take in {scope.project.name} · {scope.scene.description}</button>)}
          </>}
        </div>
      </div>
      {!!related.length && <><h3>Source and related takes</h3><div className="asset-grid">{related.map(tile)}</div></>}
    </> : <>
      <div className="asset-search">
        <input type="search" aria-label="Search library" placeholder="Search titles and prompts" value={query} onChange={e => search(e.target.value)}/>
        <label><input type="checkbox" checked={favorite} onChange={e => favorites(e.target.checked)}/> Favorites</label>
        <button disabled={library.isFetching || busy} onClick={() => library.refetch()}>Refresh</button>
      </div>
      <details><summary>Filters · {visible.length} results</summary>
        <div className="asset-filters">{filters.filter(key => exportSlug === null || (key !== "project" && key !== "kind")).map(key => {
          const values = new Map(rows.map(row => [key === "project" ? row.project || "@profile" : row[key],
            key === "project" ? row.project ? row.project_name : "Profile references" : row[key]]));
          const name = key === "scene" ? "shot" : key;
          return <Picker key={key} label={"Filter by " + name} value={filter[key] ?? ""}
            onChange={value => change({...filter,[key]:value})}
            options={[{value:"", label:"Any " + name}, ...[...values].filter(([value]) => value)
              .map(([value,label]) => ({value, label:key === "model" ? reviewName(label) : label}))]} />;
        })}
        <input type="date" aria-label="Created on" value={day} onChange={e => date(e.target.value)}/>
        <button onClick={() => { change({}); date(""); favorites(false); search(""); }}>Clear filters</button></div>
      </details>
      {!visible.length && !library.isFetching && <p>{exportSlug !== null ? "No matching project clips." : "No matching assets."}</p>}
      <div className="asset-grid">{visible.slice(0, limit).map(tile)}</div>
      {visible.length > limit && <button className="asset-more" onClick={() => setLimit(n => n + 24)}>
        Show more · {visible.length - limit} remaining</button>}
    </>}
  </dialog>;
}
