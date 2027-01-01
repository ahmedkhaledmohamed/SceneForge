import { CreativeDetails } from "../components/DirectionField";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, media } from "../api";
import { useAuth } from "../AuthProvider";
import { toastError, toastOk } from "../components/toast";
import { SkeletonGrid } from "../components/Skeleton";
import type { PublishedWork } from "../types";
import { timeAgo } from "../util";

export function setLastProfile(slug: string) {
  localStorage.setItem("sf_last_profile", slug);
}

export function ImportZipButton({ prof, onImport }: { prof?: string; onImport?: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const client = useQueryClient();
  const restore = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.set("file", file);
      return api.importZip(prof, form);
    },
    onSuccess: project => {
      client.invalidateQueries({ queryKey: ["dashboard"] });
      client.invalidateQueries({ queryKey: ["profiles"] });
      onImport?.();
      if (project.restored_count > 1) {
        toastOk(`Restored ${project.restored_count} projects`);
      } else {
        toastOk(`Restored "${project.name}"`);
        navigate(`/${project.profile}/p/${project.slug}`);
      }
    },
    onError: error => toastError(error.message),
  });
  return (
    <>
      <button className="ghost" disabled={restore.isPending} onClick={() => fileRef.current?.click()}>
        {restore.isPending ? "Restoring…" : "Restore backup"}
      </button>
      <input ref={fileRef} type="file" aria-label="Project backup" accept=".zip" hidden
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) restore.mutate(file);
          e.target.value = "";
        }} />
    </>
  );
}

export default function ProfileList() {
  const { preferences } = useAuth();
  const { data: profiles, isLoading, error } = useQuery({
    queryKey: ["profiles"],
    queryFn: api.profiles,
  });
  const [starting, setStarting] = useState(false);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const isExplicitNav = location.pathname === "/app";

  useEffect(() => {
    if (isExplicitNav || isLoading || !profiles) return;
    const lastProfile = preferences.last_profile || localStorage.getItem("sf_last_profile");
    if (lastProfile && profiles.some((p) => p.slug === lastProfile)) {
      navigate(`/${lastProfile}`, { replace: true });
    }
  }, [profiles, isLoading, isExplicitNav, preferences]);
  const client = useQueryClient();

  const [starter, setStarter] = useState({ name: "", audience: "", tone: "", anchor: "", direction: "" });
  const [sources, setSources] = useState<PublishedWork>();
  const [reading, setReading] = useState(false);
  async function readStarter(file: File) {
    setReading(true);
    try {
      if (file.size > 3 * 1024 ** 2) throw new Error();
      const data = JSON.parse(await file.text());
      const fields = { name: 100, audience: 240, tone: 240, anchor: 1000, direction: 4000 };
      if (data?.format !== "sceneforge-profile-v1" || Object.entries(fields).some(([key, max]) =>
        typeof data[key] !== "string" || data[key].length > max)) throw new Error();
      if (data.sources !== undefined && (!Array.isArray(data.sources?.channels) || !Array.isArray(data.sources.entries))) throw new Error();
      setSources(data.sources);
      setStarter({ name: data.name, audience: data.audience, tone: data.tone, anchor: data.anchor, direction: data.direction });
    } catch {
      toastError("Choose a valid starter profile up to 3 MB. Your draft is unchanged.");
    } finally {
      setReading(false);
    }
  }
  const create = useMutation({
    mutationFn: api.createProfile,
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ["profiles"] });
      navigate(`/${result.slug}`);
    },
  });

  const [template, setTemplate] = useState("");
  const personal = useQuery({
    queryKey: ["personal-templates"],
    queryFn: api.personalTemplates,
    enabled: starting,
  });
  const selected = personal.data?.find(item => item.slug === template);

  const start = useMutation({
    mutationFn: api.createStandalone,
    onSuccess: (project) => {
      client.invalidateQueries({ queryKey: ["dashboard"] });
      navigate(`/${project.profile}/p/${project.slug}`);
    },
  });

  const dashQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: api.dashboard,
    staleTime: 0,
  });
  const dash = dashQuery.data;

  return (
    <>
      <>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h1>Projects</h1>
          {!starting && <div className="row">
            <ImportZipButton />
            <button onClick={() => { start.reset(); setTemplate(""); setStarting(true); }}>New project</button>
          </div>}
        </div>
        {starting && (
          <form className="card" onSubmit={event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const name = String(form.get("name")).trim();
            start.mutate(template ? { name, template } : {
              name,
              concept: String(form.get("concept")).trim(),
              details: {goal: String(form.get("goal") ?? ""), delivery: String(form.get("delivery") ?? "")},
              first_scene: form.has("first_scene"),
              shared_direction: String(form.get("shared_direction")).trim(),
              aspect: String(form.get("aspect")),
            });
          }}>
            <h2>New personal project</h2>
            <p className="muted">Only you can open this project. Start with a first shot or import an image in Studio.</p>
            <label htmlFor="project-name">Project name</label>
            <input id="project-name" name="name" required autoFocus maxLength={100} style={{ width: "100%" }} />
            {!!personal.data?.length && <>
              <label htmlFor="project-template">Start from</label>
              <select id="project-template" value={template} style={{ width: "100%" }}
                onChange={event => setTemplate(event.target.value)}>
                <option value="">Blank project</option>
                {personal.data.map(item => <option key={item.slug} value={item.slug}>{item.name}</option>)}
              </select>
            </>}
            {personal.error && <p role="alert">Could not load personal templates.</p>}
            {selected ? <div style={{ overflowWrap: "anywhere" }}>
              <p>{selected.scenes} shots · {selected.shots} angles{selected.aspect && " · " + selected.aspect}</p>
              {selected.concept && <p>{selected.concept}</p>}
              <p className="muted">Reuses style and direction. Shots start unlocked, with no media or generation history.</p>
            </div> : <>
              <label htmlFor="project-brief">Brief (optional)</label>
              <textarea id="project-brief" name="concept" rows={3} maxLength={4000}
                placeholder="Describe the story, audience or first shot." style={{ width: "100%" }} />
              <label style={{display:"flex",alignItems:"center",gap:8}}>
                <input type="checkbox" name="first_scene" defaultChecked /> Use this brief for the first shot
              </label>
              <details className="project-memory">
                <summary>Shared direction for all shots</summary>
                <CreativeDetails scope="project" />
                <label htmlFor="shared-direction">Shared direction (optional)</label>
                <textarea id="shared-direction" name="shared_direction" rows={2} maxLength={4000}
                  placeholder="What should stay consistent? For example, soft coastal light and muted blues."
                  style={{ width: "100%" }} />
              </details>
              <select name="aspect" aria-label="Aspect ratio">
                <option value="16:9">Landscape · 16:9</option>
                <option value="9:16">Portrait · 9:16</option>
              </select>
            </>}
            <div className="row" style={{ marginTop: 12 }}>
              <button disabled={start.isPending || (!!template && !selected)}>Create project</button>
              <button type="button" className="ghost" disabled={start.isPending} onClick={() => setStarting(false)}>Cancel</button>
            </div>
            {start.error && <p role="alert">{start.error.message}</p>}
          </form>
        )}
      </>

      {dash && !dash.projects && !starting && <div className="first-project">
        <h2>Create your first clip</h2>
        <p>Choose New project and describe a shot. Generate a few frames, pick one and select Animate.</p>
        <small>Demo models are free. Review the estimated cost before submitting a paid request.</small>
      </div>}
      {dash && <div className="library-stats">{dash.projects} projects · {dash.profiles} profiles · ${dash.total_spend_usd.toFixed(4)} used or reserved</div>}
      {dashQuery.error && <p role="alert">{dashQuery.error.message}</p>}
      {!!dash?.personal_projects?.length && (
        <>
          <h2>Personal projects</h2>
          <div className="grid-cards">
            {dash.personal_projects.map(project => (
              <Link key={project.slug} className="card" to={`/${project.profile}/p/${project.slug}`}>
                {project.thumbnail && <img className="project-cover" loading="lazy"
                  src={media(project.profile, project.slug, project.thumbnail)} alt="" />}
                <b>{project.name}</b>
                {project.concept && <p className="muted">{project.concept.slice(0, 120)}</p>}
                <small>{timeAgo(project.updated_at)}</small>
              </Link>
            ))}
          </div>
        </>
      )}
      {dash && dash.recent_projects.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ margin: "0 0 10px" }}>Recent profile projects</h2>
          <div style={{ display: "flex", gap: 10, overflowX: "auto", paddingBottom: 6 }}>
            {dash.recent_projects.map((rp) => (
              <Link
                key={`${rp.profile}/${rp.slug}`}
                to={`/${rp.profile}/p/${rp.slug}`}
                className="card"
                style={{ flex: "0 0 200px", padding: 12, marginBottom: 0 }}
              >
                {rp.thumbnail && (
                  <img
                    src={`${import.meta.env.VITE_API_BASE ?? "/api"}/profiles/${rp.profile}/projects/${rp.slug}/media/${rp.thumbnail}`}
                    alt=""
                    style={{ width: "100%", height: 80, objectFit: "cover", borderRadius: 6, marginBottom: 8, border: "1px solid var(--glass-border)" }}
                    loading="lazy"
                  />
                )}
                <b style={{ fontSize: "0.85rem" }}>{rp.name}</b>
                <div className="mono muted" style={{ fontSize: "0.62rem", marginTop: 4 }}>
                  {rp.profile} · {timeAgo(rp.updated_at)}
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <h2>Profiles</h2>
      <p className="muted">
        Create a profile for each client, brand or creative world. Reuse assets, characters, direction and style across its projects.
      </p>
      <div className="row" style={{ margin: "14px 0" }}>
        <button onClick={() => setCreating(true)} disabled={creating}>New profile</button>
      </div>

      {creating && (
        <form
          className="card profile-setup"
          onSubmit={(e) => {
            e.preventDefault();
            const {name, anchor, direction, audience, tone} = starter;
            if (name.trim() && !reading) create.mutate({name: name.trim(), anchor, sources, direction: {text: direction, details: {audience, tone}}});
          }}
        >
          <label>Load a starter profile (optional)
            <input type="file" accept=".json" disabled={reading || create.isPending} onChange={e => {
              const file = e.target.files?.[0];
              if (file) void readStarter(file);
              e.target.value = "";
            }} />
          </label>
          <p className="muted">Review the details before creating a new profile. Existing profiles stay unchanged.</p>
          {sources && <div className="starter-sources">
            <strong>{sources.entries.length} entries · {sources.channels.length} channels</strong>
            <p>Members of this profile can browse the archive. It stays separate from generation prompts.</p>
            <button type="button" className="ghost" onClick={() => setSources(undefined)}>Leave out published work</button>
          </div>}
          <label>Profile name<input name="name" required maxLength={100} placeholder="e.g. Client brand or documentary series"
            value={starter.name} onChange={e => setStarter({...starter, name:e.target.value})} /></label>
          <CreativeDetails scope="profile" value={{audience: starter.audience, tone: starter.tone}} onChange={details => setStarter(current => ({...current, ...details}))} />
          <label>Visual style<textarea rows={3} maxLength={1000} value={starter.anchor}
            onChange={e => setStarter({...starter, anchor:e.target.value})} /></label>
          <label>Shared direction<textarea rows={6} maxLength={4000} value={starter.direction}
            onChange={e => setStarter({...starter, direction:e.target.value})} /></label>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" disabled={create.isPending || reading}>{reading ? "Loading…" : "Create profile"}</button>
            <button type="button" disabled={reading || create.isPending} className="ghost" onClick={() => { setSources(undefined); setStarter({name: "", audience: "", tone: "", anchor: "", direction: ""}); create.reset(); setCreating(false); }}>Cancel</button>
            {create.isError && <span className="muted">{String(create.error)}</span>}
          </div>
        </form>
      )}

      {isLoading && <SkeletonGrid count={3} />}
      <div className="grid-cards">
        {profiles?.map((p) => (
          <Link key={p.slug} to={`/${p.slug}`} className="card" style={{ display: "block" }}>
            <b>{p.name}</b>
            <div className="row" style={{ marginTop: 10 }}>
              <span className="pill">{p.projects} projects</span>
              <span className="pill">{p.characters} characters</span>
              {p.seeds > 0 && <span className="pill">{p.seeds} seeds</span>}
              {(p.spent_usd ?? 0) > 0 && <span className="pill gold">${p.spent_usd!.toFixed(2)}</span>}
            </div>
            {p.updated_at && (
              <div className="mono muted" style={{ fontSize: "0.68rem", marginTop: 8 }}>
                updated {timeAgo(p.updated_at)}
              </div>
            )}
          </Link>
        ))}
      </div>
    </>
  );
}
