import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../AuthProvider";
import { toastError, toastOk } from "../components/toast";
import { SkeletonGrid } from "../components/Skeleton";
import { timeAgo } from "../util";
import { DEMO_PROFILES } from "../demo";
import { useIsDemo } from "../DemoContext";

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
  const isDemo = useIsDemo();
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
    if (isExplicitNav || isDemo || isLoading || !profiles) return;
    const lastProfile = preferences.last_profile || localStorage.getItem("sf_last_profile");
    if (lastProfile && profiles.some((p) => p.slug === lastProfile)) {
      navigate(`/${lastProfile}`, { replace: true });
    }
  }, [profiles, isDemo, isLoading, isExplicitNav, preferences]);
  const client = useQueryClient();

  const create = useMutation({
    mutationFn: (name: string) => api.createProfile(name),
    onSuccess: (result) => {
      client.invalidateQueries({ queryKey: ["profiles"] });
      navigate(`/${result.slug}`);
    },
  });

  const [template, setTemplate] = useState("");
  const personal = useQuery({
    queryKey: ["personal-templates"],
    queryFn: api.personalTemplates,
    enabled: starting && !isDemo,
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
    enabled: !isDemo,
    staleTime: 0,
  });
  const dash = dashQuery.data;

  return (
    <>
      {!isDemo && <>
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
              aspect: String(form.get("aspect")),
            });
          }}>
            <h2>New personal project</h2>
            <p className="muted">Only you can open this project.</p>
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
              <p>{selected.scenes} scenes · {selected.shots} shots{selected.aspect && " · " + selected.aspect}</p>
              {selected.concept && <p>{selected.concept}</p>}
              <p className="muted">Reuses style and direction. Shots start unlocked, with no media or generation history.</p>
            </div> : <>
              <label htmlFor="project-brief">Brief (optional)</label>
              <textarea id="project-brief" name="concept" rows={3} maxLength={4000}
                placeholder="Describe the story, audience or first scene." style={{ width: "100%" }} />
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
      </>}

      {dash && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 12, marginBottom: 20 }}>
          <div className="card" style={{ padding: 14, textAlign: "center", marginBottom: 0 }}>
            <div className="mono" style={{ fontSize: "1.3rem" }}>{dash.profiles}</div>
            <div className="muted" style={{ fontSize: "0.72rem" }}>Profiles</div>
          </div>
          <div className="card" style={{ padding: 14, textAlign: "center", marginBottom: 0 }}>
            <div className="mono" style={{ fontSize: "1.3rem" }}>{dash.projects}</div>
            <div className="muted" style={{ fontSize: "0.72rem" }}>Projects</div>
          </div>
          <div className="card" style={{ padding: 14, textAlign: "center", marginBottom: 0 }}>
            <div className="mono" style={{ fontSize: "1.3rem", color: "var(--gold)" }}>${dash.total_spend_usd.toFixed(2)}</div>
            <div className="muted" style={{ fontSize: "0.72rem" }}>Estimated cost</div>
          </div>
        </div>
      )}

      {dashQuery.error && <p role="alert">{dashQuery.error.message}</p>}
      {!!dash?.personal_projects?.length && (
        <>
          <h2>Personal projects</h2>
          <div className="grid-cards">
            {dash.personal_projects.map(project => (
              <Link key={project.slug} className="card" to={`/${project.profile}/p/${project.slug}`}>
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
        Create a profile to reuse characters, direction and style across projects.
      </p>
      {!isDemo && (
        <div className="row" style={{ margin: "14px 0" }}>
          <button onClick={() => setCreating(true)}>New profile</button>
        </div>
      )}

      {creating && !isDemo && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const name = new FormData(e.currentTarget).get("name") as string;
            if (name?.trim()) create.mutate(name.trim());
          }}
        >
          <label>Profile name</label>
          <input name="name" required placeholder="e.g. Documentary series" style={{ width: "100%" }} />
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" disabled={create.isPending}>Create</button>
            <button type="button" className="ghost" onClick={() => setCreating(false)}>Cancel</button>
            {create.isError && <span className="muted">{String(create.error)}</span>}
          </div>
        </form>
      )}

      {isLoading && !isDemo && <SkeletonGrid count={3} />}
      {isDemo && (
        <div className="card" style={{ borderColor: "var(--gold-dim, #b06f24)", marginBottom: 14 }}>
          <b>Demo mode</b> — exploring with sample data.
          Run <code>sceneforge studio</code> locally to create real content.
        </div>
      )}
      <div className="grid-cards">
        {(profiles ?? (isDemo ? DEMO_PROFILES : []))?.map((p) => (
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
