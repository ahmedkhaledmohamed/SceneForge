import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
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
        <label>Project<select aria-label="Project" value={slug} disabled={busy}
          onChange={e => { choose(e.target.value); select(""); setShot(""); setError(""); }}>
          <option value="">Choose a project</option>
          {projects.data.filter(p => p.slug !== "_quick").map(p => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select></label>}
      {slug && (project.isError ? <button onClick={() => project.refetch()}>Reload scenes</button> : project.data &&
        <label>Scene<select aria-label="Scene" value={scene} disabled={busy} onChange={e => { select(e.target.value); setShot(""); }}>
          <option value="">New scene · Quick Generate</option>
          {scenes.map((s, i) => <option key={s.id} value={s.id}>{i+1} · {s.description}</option>)}
        </select></label>)}
      {!!shots.length && <label>Shot<select aria-label="Shot" value={shot} disabled={busy} onChange={e => setShot(e.target.value)}>
        <option value="">Scene only</option>
        {shots.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>}
      {error && <p role="alert">{error}</p>}
      <div className="row" style={{marginTop:16}}>
        <button className="ghost" disabled={busy} onClick={() => modal.current?.close()}>Cancel</button>
        <button disabled={busy || !slug || !project.data || project.isError} onClick={save}>{busy ? "Saving…" : "Save take"}</button>
      </div>
    </dialog>
  </>;
}
