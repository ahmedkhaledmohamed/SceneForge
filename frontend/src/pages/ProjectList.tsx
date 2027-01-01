import { CreativeDetails } from "../components/DirectionField";
import { ModelPills } from "../components/ModelPills";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, media, profileMedia } from "../api";
import { useAuth } from "../AuthProvider";
import EmptyState from "../components/EmptyState";
import { SkeletonGrid } from "../components/Skeleton";
import { useProfileScope } from "../hooks";
import { ImportZipButton, setLastProfile } from "./ProfileList";
import { toastError, toastOk } from "../components/toast";
import type { ProfileDoc } from "../types";
import { timeAgo, formatUsd } from "../util";
import { useDecision } from "../components/Controls";
import Icon from "../components/Icon";
import PublishedArchive from "../components/PublishedArchive";
import BrandAssets from "../components/BrandAssets";
import ChatContextExport from "../components/ChatContextExport";

function ProfileHeader({ prof, profile }: { prof: string; profile: ProfileDoc }) {
  const client = useQueryClient();
  const decision = useDecision();
  const memories = profile.visual_memory?.filter(item => !item.archived && item.versions.length) ?? [];
  const refresh = () => client.invalidateQueries({ queryKey: ["profile", prof] });
  const [editingStyle, setEditingStyle] = useState(false);
  const [common, setCommon] = useState(profile.direction?.text ?? "");
  const [details, setDetails] = useState(profile.direction?.details);
  const [anchor, setAnchor] = useState(profile.style.anchor);

  const addChar = useMutation({
    mutationFn: (form: FormData) => api.addProfileCharacter(prof, form),
    onSuccess: () => { toastOk("character added"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const deleteChar = useMutation({
    mutationFn: (cid: string) => api.deleteProfileCharacter(prof, cid),
    onSuccess: () => { toastOk("character removed"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const addRef = useMutation({
    mutationFn: ({ cid, form }: { cid: string; form: FormData }) =>
      api.addProfileCharacterRef(prof, cid, form),
    onSuccess: () => { toastOk("ref added"); refresh(); },
    onError: (e) => toastError(String(e)),
  });
  const patchStyle = useMutation({
    mutationFn: () => api.patchProfile(prof, { anchor, direction: { ...profile.direction, text: common, details } }),
    onSuccess: () => { client.invalidateQueries({ queryKey: ["project", prof] }); toastOk("profile direction saved"); setEditingStyle(false); refresh(); },
    onError: (e) => toastError(String(e)),
  });

  return (
    <div className="profile-brief">
      {decision.dialog}
      <h2>Creative direction</h2>
      <p className="muted">Set shared audience, tone, visual style, brand colours, typography notes and creative constraints. These are prompt guidance, not enforced artwork.</p>
      <div className="row" style={{ justifyContent: "space-between" }}>
        {editingStyle ? (
          <div className="brief-editor">
            <CreativeDetails scope="profile" value={details} onChange={setDetails} />
            <label>Shared direction<textarea style={{ width: "100%" }} rows={4} maxLength={4000}
              placeholder="Shared instructions for all projects in this profile"
              aria-label="Profile direction" value={common} onChange={e => setCommon(e.target.value)} /></label>
            <label>Visual style<textarea value={anchor} rows={3} maxLength={1000}
              onChange={e => setAnchor(e.target.value)} /></label>
            <div className="row">
              <button onClick={() => patchStyle.mutate()} disabled={patchStyle.isPending}>Save direction</button>
              <button className="ghost" onClick={() => setEditingStyle(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <dl className="brief-details">
              {Object.entries(profile.direction?.details ?? {}).map(([field,text]) =>
                <div key={field}><dt>{field}</dt><dd>{text}</dd></div>)}
              {profile.direction?.text && <div><dt>Shared direction</dt><dd>{profile.direction.text}</dd></div>}
              <div><dt>Visual style</dt><dd>{profile.style.anchor || "No shared style yet"}</dd></div>
            </dl>
            <div className="brief-models">
              <button className="ghost" onClick={() => { setDetails(profile.direction?.details); setCommon(profile.direction?.text ?? ""); setAnchor(profile.style.anchor); setEditingStyle(true); }}>
                Edit direction
              </button>
              <ModelPills kind="image" value={profile.defaults.image_model}
                onChange={key => api.patchProfile(prof, { image_model: key }).then(refresh)
                  .catch(e => toastError(String(e)))} />
              <ModelPills kind="video" value={profile.defaults.video_model}
                onChange={key => api.patchProfile(prof, { video_model: key }).then(refresh)
                  .catch(e => toastError(String(e)))} />
            </div>
          </>
        )}
      </div>
      <BrandAssets prof={prof} name={profile.name} />
      {profile.owned === true && <ChatContextExport key={profile.slug} profile={profile} />}
      {!!memories.length && <>
        <h2>Visual memory</h2>
        <p className="muted">Available in every project here. Choose what to include in each shot.</p>
        <div className="profile-memories">{memories.map(item => {
          const saved = item.versions[item.versions.length - 1];
          return <figure key={item.id}>
            <img loading="lazy" src={profileMedia(prof, saved.files[0])} alt="" />
            <figcaption><small>{saved.kind} · v{item.versions.length}</small>
              <strong>{saved.name}</strong><p>{saved.instructions}</p></figcaption>
          </figure>;
        })}</div>
      </>}
      <h2>Characters</h2>
      {profile.characters.length > 0 && (
        <div style={{ marginTop: 8 }}>
          {profile.characters.map((c) => (
            <span key={c.id} className="row" style={{ display: "inline-flex", gap: 4, marginRight: 8, marginBottom: 4 }}>
              <span className="pill">
                {c.name} ({c.reference_images.length} refs){c.main ? " ★" : ""}
              </span>
              <label className="ghost" style={{ cursor: "pointer", fontSize: "0.7rem", padding: "2px 4px" }}>
                Add reference
                <input type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const form = new FormData();
                    form.set("files", file);
                    addRef.mutate({ cid: c.id, form });
                  }
                  e.target.value = "";
                }} />
              </label>
              <button
                className="ghost"
                style={{ padding: "0 4px", fontSize: "0.7rem", color: "var(--red, #c44)" }}
                aria-label={"Remove " + c.name} onClick={() => decision.ask({
                  title: "Remove " + c.name + "?", detail: "This removes the character from the shared profile.",
                  accept: "Remove character", destructive: true, apply: () => deleteChar.mutate(c.id),
                })}
              >×</button>
            </span>
          ))}
        </div>
      )}
      {profile.seeds.length > 0 && (
        <div className="gallery" style={{ marginTop: 8 }}>
          {profile.seeds.filter((s) => s.file).map((s) => (
            <img key={s.id} src={profileMedia(prof, s.file!)} alt="" style={{ width: 48, borderRadius: 4 }} />
          ))}
          {profile.seeds.filter((s) => s.kind === "note").map((s) => (
            <span key={s.id} className="pill">{s.text}</span>
          ))}
        </div>
      )}
      <form
        className="row"
        style={{ marginTop: 10 }}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          addChar.mutate(form);
          e.currentTarget.reset();
        }}
      >
        <input name="name" aria-label="Character name" placeholder="Character name" style={{ width: 130 }} />
        <input name="files" aria-label="Character references" type="file" accept="image/*" multiple className="mono" style={{ width: 170 }} />
        <button className="ghost" disabled={addChar.isPending}>Add character</button>
      </form>
    </div>
  );
}

export default function ProjectList() {
  const { prof = "" } = useParams();
  useProfileScope(prof);
  return <ProfileProjects key={prof} prof={prof} />;
}

function ProfileProjects({ prof }: { prof: string }) {

  const { updatePreferences } = useAuth();
  useEffect(() => {
    if (prof) {
      setLastProfile(prof);
      updatePreferences({ last_profile: prof });
    }
  }, [prof]);
  const { data: profile } = useQuery({
    queryKey: ["profile", prof],
    queryFn: () => api.profile(prof),
  });
  const { data: projects, isLoading } = useQuery({
    queryKey: ["projects", prof],
    queryFn: () => api.projects(prof),
  });
  const { data: stats } = useQuery({
    queryKey: ["stats", prof],
    queryFn: () => api.profileStats(prof),
  });
  const [creating, setCreating] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const navigate = useNavigate();
  const client = useQueryClient();
  const { data: templates } = useQuery({
    queryKey: ["templates", prof],
    queryFn: () => api.templates(prof),
    enabled: showTemplates,
  });

  const chosenTemplate = templates?.find(t => t.slug === selectedTemplate);
  const templateGroups = [
    { title: "Your templates", items: (templates ?? []).filter(t => !t.builtin) },
    { title: "Advertising starters", items: (templates ?? []).filter(t => t.builtin && t.category === "advertising") },
    { title: "Creative templates", items: (templates ?? []).filter(t => t.builtin && t.category !== "advertising") },
  ];

  const invalidateAll = () => {
    client.invalidateQueries({ queryKey: ["projects", prof] });
    client.invalidateQueries({ queryKey: ["stats", prof] });
    client.invalidateQueries({ queryKey: ["profiles"] });
  };

  const create = useMutation({
    mutationFn: (body: Parameters<typeof api.createProject>[1]) => api.createProject(prof, body),
    onSuccess: (project: { slug: string }) => {
      invalidateAll();
      navigate(`/${prof}/p/${project.slug}`);
    },
  });
  const { hash } = useLocation();
  const createFromTemplate = useMutation({
    mutationFn: ({ template, name, concept }: { template: string; name: string; concept: string }) =>
      api.createFromTemplate(prof, template, name, concept),
    onSuccess: (project: { slug: string }) => {
      invalidateAll();
      navigate(`/${prof}/p/${project.slug}`);
    },
    onError: (e) => toastError(String(e)),
  });

  return (
    <>
      <header className="client-heading">
        <div>
          <small>{profile?.owned === false ? "Shared profile" : "Profile"}</small>
          <h1>{profile?.name ?? prof}</h1>
        </div>
        {hash !== "#characters" && hash !== "#published" && <div className="project-actions">
          <button className="ghost" onClick={() => { setShowTemplates(true); setCreating(false); }}>From template</button>
          <button onClick={() => { setCreating(true); setShowTemplates(false); }}><Icon name="plus" size={16} />New project</button>
        </div>}
      </header>
      <nav aria-label="Profile sections" className="profile-tabs">
        <Link aria-current={!hash || hash === "#projects" ? "page" : undefined} to={`/${prof}`}>Projects</Link>
        {profile?.has_sources && <Link aria-current={hash === "#published" ? "page" : undefined} to="#published">Published work</Link>}
        <Link aria-current={hash === "#characters" ? "page" : undefined} to="#characters">Brand kit & memory</Link>
      </nav>
      {hash === "#characters" ? profile && <ProfileHeader prof={prof} profile={profile} /> :
      hash === "#published" && profile?.has_sources ? <PublishedArchive prof={prof} /> : <>
      <div className="project-tools">
        {stats && <span>{stats.projects} {stats.projects === 1 ? "project" : "projects"} · {stats.images} {stats.images === 1 ? "image" : "images"} · {stats.clips_completed} {stats.clips_completed === 1 ? "clip" : "clips"}</span>}
        <div>
          <button className="ghost" onClick={() => api.backupAll(prof).then(() => toastOk("Project backup downloaded")).catch(e => toastError(String(e)))}>
            Back up projects
          </button>
          <ImportZipButton prof={prof} onImport={invalidateAll} />
        </div>
      </div>

      {creating && (
        <form
          className="card new-project"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            create.mutate({
              name: String(data.get("name") ?? ""),
              concept: String(data.get("concept") ?? ""),
              first_scene: data.has("first_scene"),
              details: {goal: String(data.get("goal") ?? ""), delivery: String(data.get("delivery") ?? "")},
              anchor: String(data.get("anchor") ?? ""),
            });
          }}
        >
          <h2>New project</h2>
          <label>Project name<input autoFocus name="name" maxLength={100} required placeholder="Project title" /></label>
          <label>Brief or script<textarea name="concept" rows={3} maxLength={4000} placeholder="Paste your script, describe the story, or start with one shot" /></label>
          <label><input type="checkbox" name="first_scene" defaultChecked /> Use this brief for the first shot</label>
          <p className="muted">Uncheck to build your own shot list. Create or import opening and closing frames, animate with a compatible model, and compare takes in Studio.</p>
          <CreativeDetails scope="project" />
          <label>Visual style <span className="muted">Optional · applies to this project</span>
            <textarea name="anchor" rows={2} maxLength={1000} placeholder={profile?.style.anchor || "Describe the look"} />
          </label>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" disabled={create.isPending}>Create project</button>
            <button type="button" className="ghost" onClick={() => setCreating(false)}>Cancel</button>
            {create.isError && <span className="muted">{String(create.error)}</span>}
          </div>
        </form>
      )}

      {showTemplates && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <b>Start from template</b>
            <button className="ghost" onClick={() => { setShowTemplates(false); setSelectedTemplate(null); }}>cancel</button>
          </div>
          <p className="muted" style={{ margin: "4px 0 10px" }}>Use a starter when it saves time, or create a blank project from your script. Every starter opens the same Studio with editable shots, image and video models, frames and take history. Nothing is generated automatically.</p>
          {templateGroups.filter(group => group.items.length > 0).map(group => (
            <section key={group.title} aria-label={group.title} style={{ marginBottom: 12 }}>
              <h3>{group.title}</h3>
              <div className="grid-cards">
                {group.items.map(t => (
                  <button type="button" aria-pressed={selectedTemplate === t.slug} key={t.slug}
                    className="card" disabled={createFromTemplate.isPending}
                    style={{
                      cursor: "pointer",
                      borderColor: selectedTemplate === t.slug ? "var(--gold)" : undefined,
                      background: selectedTemplate === t.slug ? "var(--bg-raised, #2a2520)" : undefined,
                    }}
                    onClick={() => setSelectedTemplate(t.slug)}>
                    <b>{t.name}</b>
                    <div className="row" style={{ marginTop: 6 }}>
                      <span className="pill">{t.scenes} shots</span>
                      {!!t.shots && <span className="pill">{t.shots} angles</span>}
                      {t.aspect && <span className="pill">{t.aspect}</span>}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {chosenTemplate && (
            <form key={chosenTemplate.slug}
              className="new-project"
              onSubmit={e => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const name = String(data.get("name") ?? "").trim();
                const concept = String(data.get("concept") ?? "");
                if (name) createFromTemplate.mutate({ template: chosenTemplate.slug, name, concept });
              }}>
              <label>Project name<input name="name" required maxLength={100} placeholder="Project name" /></label>
              <label>Brief or script<textarea name="concept" rows={3} maxLength={4000}
                defaultValue={chosenTemplate.concept} /></label>
              <p className="muted">Shots start unlocked. No media, generation history or model requests are copied. Edit the brief and shots to fit your vision.</p>
              <button type="submit" disabled={createFromTemplate.isPending}>Create editable project</button>
            </form>
          )}
        </div>
      )}

      {isLoading && <SkeletonGrid count={4} />}
      <div className="project-gallery">
        {projects?.map(p => {
          const frames = p.covers ?? (p.thumbnail ? [p.thumbnail] : []);
          return <Link key={p.slug} to={`/${prof}/p/${p.slug}`} className="project-tile">
            <div className="project-frames">
              {frames.length ? frames.map((frame, i) => (
                <img key={i} src={media(prof, p.slug, frame)} alt="" loading="lazy" />
              )) : <span><Icon name="frame" size={24} /> No preview yet</span>}
            </div>
            <div className="project-caption">
              <strong>{p.name}</strong>
              {p.updated_at && <small>{timeAgo(p.updated_at)}</small>}
            </div>
            {p.concept && <p>{p.concept}</p>}
            <div className="project-facts">
              <span><Icon name="frame" /> {p.scenes} {p.scenes === 1 ? "shot" : "shots"}</span>
              <span><Icon name="video" /> {p.clips} {p.clips === 1 ? "clip" : "clips"}</span>
              {p.kept > 0 && <span>{p.kept} kept</span>}
              {!!p.spent_usd && <span>{formatUsd(p.spent_usd)}</span>}
            </div>
          </Link>;
        })}
      </div>
      {projects?.length === 0 && !creating && (
        <EmptyState
          title="Start your first project"
          description="Start with a brief or a template. Add shots, choose images and turn them into clips."
          action="New project"
          onAction={() => setCreating(true)}
        />
      )}
      </>}
    </>
  );
}
