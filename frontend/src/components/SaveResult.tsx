import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Picker } from "./Controls";
import { api } from "../api";

export default function SaveResult({ prof, file }: { prof: string; file: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [slug, choose] = useState("");
  const [scene, select] = useState("");
  const [shot, setShot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const projects = useQuery({
    queryKey: ["projects", prof], queryFn: () => api.projects(prof), enabled: open,
  });
  const project = useQuery({
    queryKey: ["project", prof, slug], queryFn: () => api.project(prof, slug), enabled: open && !!slug,
  });
  const scenes = project.data?.scenes ?? [];
  const shots = scenes.find(s => s.id === scene)?.shots ?? [];
  async function save() {
    if (!slug || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api.saveQuickToProject(prof, file, slug, scene, shot);
      setSaved(`/${prof}/p/${slug}?scene=${encodeURIComponent(result.scene)}`);
      await Promise.all([cache.invalidateQueries({ queryKey: ["project", prof, slug] }),
        cache.invalidateQueries({ queryKey: ["projects", prof] })]);
      modal.current?.close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button className="ghost" onClick={() => { setOpen(true); modal.current?.showModal(); }}>Save to project</button>
    {saved && <Link to={saved}>Open project</Link>}
    <dialog className="save-result" ref={modal} aria-label="Save to project" onClose={() => setOpen(false)}>
      <h2>Save to project</h2>
      <p>Save the take with its prompt, settings and any available upload used to make it.
        This keeps the current selection and leaves other prompts unchanged.</p>
      {projects.isLoading ? <p>Loading projects…</p> : projects.isError ? <button onClick={() => projects.refetch()}>Reload projects</button> :
        !projects.data?.some(p => p.slug !== "_quick") ? <Link to={`/${prof}`}>Create a project first</Link> :
        <div className="save-field">Project<Picker label="Project" value={slug} disabled={busy}
          onChange={value => { choose(value); select(""); setShot(""); setError(""); }}
          options={[{value:"", label:"Choose a project"}, ...projects.data.filter(p => p.slug !== "_quick")
            .map(p => ({value:p.slug, label:p.name}))]} /></div>}
      {slug && (project.isError ? <button onClick={() => project.refetch()}>Reload shots</button> : project.data &&
        <div className="save-field">Shot<Picker label="Shot" value={scene} disabled={busy}
          onChange={value => { select(value); setShot(""); }}
          options={[{value:"", label:"New shot · Quick Generate"}, ...scenes.map((s, i) =>
            ({value:s.id, label:"Shot " + (i + 1), detail:s.description.slice(0, 120)}))]} /></div>)}
      {!!shots.length && <div className="save-field">Angle<Picker label="Angle" value={shot} disabled={busy} onChange={setShot}
        options={[{value:"", label:"Original angle"}, ...shots.map(s => ({value:s.id, label:s.name}))]} /></div>}
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button className="ghost" disabled={busy} onClick={() => modal.current?.close()}>Cancel</button>
        <button disabled={busy || !slug || !project.data || project.isError} onClick={save}>{busy ? "Saving…" : "Save take"}</button>
      </div>
    </dialog>
  </>;
}
