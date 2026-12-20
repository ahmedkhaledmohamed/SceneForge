import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, media, profileMedia, type LibraryItem } from "../api";
import type { Project, Scene } from "../types";
import { toastOk } from "./toast";
import { reviewName } from "./ModelPills";

const filters = ["project", "kind", "scene", "character", "style", "model", "status"] as const;
const filename = (row: LibraryItem, index: number) =>
  String(index + 1).padStart(4, "0") + "." + row.file.split(".").at(-1)?.toLowerCase();

export default function GenerationLibrary({ project, scene, locked, refresh, close }: {
  project: Project; scene?: Scene; locked: boolean; refresh: () => Promise<void>; close: () => void;
}) {
  const { profile, slug } = project;
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, search] = useState("");
  const [favorite, favorites] = useState(false);
  const [filter, change] = useState<Record<string, string>>({});
  const [day, date] = useState("");
  const [focus, preview] = useState("");
  const [order, select] = useState<LibraryItem[]>([]);
  const [review, show] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const library = useQuery({
    queryKey: ["generation-library", profile], queryFn: () => api.library(profile),
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const rows = library.data ?? [];
  const current = rows.find(row => row.id === focus);
  const chosen = new Set(order.map(row => row.id));
  const available = new Set(rows.filter(row => row.available).map(row => row.id));
  const visible = rows.filter(row =>
    (!favorite || row.favorite) && (!day || row.created.startsWith(day)) &&
    filters.every(key => !filter[key] || filter[key] === (key === "project" ? row.project || "@profile" : row[key])) &&
    [row.title, row.scene, row.project_name, row.prompt, row.model, reviewName(row.model), row.character, row.style]
      .some(text => text?.toLowerCase().includes(query.trim().toLowerCase())));
  const url = (row: LibraryItem) => row.project ? media(profile, row.project, row.file) : profileMedia(profile, row.file);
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
  async function copy(row: LibraryItem) {
    const response = await fetch(url(row));
    if (!response.ok) throw new Error("Could not read this original. Refresh the library.");
    const checked = await library.refetch();
    if (checked.isError || !checked.data?.some(r => r.id === row.id && r.available))
      throw new Error("The original changed. Review the new file before copying.");
    const file = new File([await response.blob()], row.file.split("/").at(-1)!, { type: response.headers.get("content-type") ?? "" });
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
    const relation = !current ? "" : row.file && row.file === current.source ? "Source" :
      row.source && row.source === current.file ? (video ? "Child clip" : "Variation") : "Related take";
    return <article key={row.id}>
      <button className="asset-preview" onClick={() => { preview(row.id); dialog.current?.scrollTo(0, 0); }}>
        {!row.available ? <span>{row.status}</span> : video ?
          <video preload="metadata" muted playsInline src={url(row) + "#t=0.001"} /> :
          <img loading="lazy" src={url(row)} alt="" />}
        <strong>{row.title}</strong>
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
  return <dialog className="generation-library" aria-label="Generation library" ref={dialog}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header>
      <strong>Library</strong>
      {(review || current) && <button disabled={busy} onClick={() => { preview(""); show(false); fail(""); }}>Browse</button>}
      {!review && !!order.length && <button disabled={busy} onClick={() => {
        show(true); dialog.current?.scrollTo(0,0); library.refetch();
      }}>Review {order.length} clips</button>}
      <button disabled={busy} onClick={close}>Close</button>
    </header>
    {library.isFetching && <p role="status">Checking files…</p>}
    {library.error && <p role="alert">Could not load the library. <button onClick={() => library.refetch()}>Retry</button></p>}
    {error && <p role="alert">{error}</p>}
    {review ? <>
      <h2>Download original clips</h2>
      <p>Only the numbered video files go into the ZIP. Your sequence stays unchanged.</p>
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
          {current.available && <>
            <a href={url(current)} download={current.file.split("/").at(-1)}>Download original</a>
            {current.kind === "clip" && <button disabled={busy} onClick={() => toggle(current)}>
              {chosen.has(current.id) ? "Remove from download" : "Add to download"}</button>}
            {current.kind === "clip" ? current.project !== slug && <button disabled={busy || locked}
              onClick={() => run(() => copy(current))}>Copy and append to {project.name}</button> :
              scene && <button disabled={busy || locked} onClick={() => run(() => copy(current))}>
                Copy as a take in {project.name} · {scene.description}</button>}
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
        <div className="asset-filters">{filters.map(key => {
          const values = new Map(rows.map(row => [key === "project" ? row.project || "@profile" : row[key],
            key === "project" ? row.project ? row.project_name : "Profile references" : row[key]]));
          return <select key={key} aria-label={key} value={filter[key] ?? ""} onChange={e => change({...filter,[key]:e.target.value})}>
            <option value="">Any {key}</option>
            {[...values].filter(([value]) => value).map(([value,label]) => <option key={value} value={value}>{key === "model" ? reviewName(label) : label}</option>)}
          </select>;
        })}
        <input type="date" aria-label="Created on" value={day} onChange={e => date(e.target.value)}/>
        <button onClick={() => { change({}); date(""); favorites(false); search(""); }}>Clear filters</button></div>
      </details>
      {!visible.length && !library.isFetching && <p>No matching assets.</p>}
      <div className="asset-grid">{visible.map(tile)}</div>
    </>}
  </dialog>;
}
