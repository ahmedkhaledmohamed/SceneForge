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
import { timeAgo } from "../util";

function ProfileHeader({ prof, profile }: { prof: string; profile: ProfileDoc }) {
  const client = useQueryClient();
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
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        {editingStyle ? (
          <div className="row" style={{ flex: 1 }}>
            <CreativeDetails scope="profile" value={details} onChange={setDetails} />
            <textarea style={{ width: "100%" }} rows={2} maxLength={4000}
              placeholder="Shared instructions for all projects in this profile"
              aria-label="Profile direction" value={common} onChange={e => setCommon(e.target.value)} />
            <input value={anchor} onChange={(e) => setAnchor(e.target.value)}
                   style={{ flex: 1 }} placeholder="style anchor" />
            <button onClick={() => patchStyle.mutate()} disabled={patchStyle.isPending}>save</button>
            <button className="ghost" onClick={() => setEditingStyle(false)}>cancel</button>
          </div>
        ) : (
          <>
            <div>
              {Object.entries(profile.direction?.details ?? {}).map(([field,text]) =>
                <div key={field}><b>{field}</b> · {text}</div>)}
              {profile.direction?.text && <div>{profile.direction.text}</div>}
              <span className="mono muted">style: </span>
              {profile.style.anchor || <em className="muted">none set</em>}
            </div>
            <div className="row">
              <button className="ghost" onClick={() => { setDetails(profile.direction?.details); setCommon(profile.direction?.text ?? ""); setAnchor(profile.style.anchor); setEditingStyle(true); }}>
                edit profile direction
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
      {profile.characters.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <span className="mono muted">characters: </span>
          {profile.characters.map((c) => (
            <span key={c.id} className="row" style={{ display: "inline-flex", gap: 4, marginRight: 8, marginBottom: 4 }}>
              <span className="pill">
                {c.name} ({c.reference_images.length} refs){c.main ? " ★" : ""}
              </span>
              <label className="ghost" style={{ cursor: "pointer", fontSize: "0.7rem", padding: "2px 4px" }}>
                +ref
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
                onClick={() => { if (confirm(`Remove character "${c.name}"?`)) deleteChar.mutate(c.id); }}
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
        <input name="name" placeholder="character name" style={{ width: 130 }} />
        <input name="files" type="file" accept="image/*" multiple className="mono" style={{ width: 170 }} />
        <button className="ghost" disabled={addChar.isPending}>+ profile character</button>
      </form>
    </div>
  );
}

export default function ProjectList() {
  const { prof = "" } = useParams();
  useProfileScope(prof);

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
    mutationFn: ({ template, name }: { template: string; name: string }) =>
      api.createFromTemplate(prof, template, name),
    onSuccess: (project: { slug: string }) => {
      invalidateAll();
      navigate(`/${prof}/p/${project.slug}`);
    },
    onError: (e) => toastError(String(e)),
  });

  return (
    <>
      <div className="library-heading">
        <h1>{profile?.name ?? prof}</h1>
        {profile && <details id="characters" open={hash === "#characters"}><summary>Shared direction and characters</summary>
          <ProfileHeader prof={prof} profile={profile} />
        </details>}
      </div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>Projects</h2>
        <div className="row">
          <button className="ghost" onClick={() => api.backupAll(prof).then(() => toastOk("Full backup downloaded")).catch(e => toastError(String(e)))}>
            Backup all
          </button>
          <ImportZipButton prof={prof} onImport={invalidateAll} />
          <button onClick={() => { setShowTemplates(true); setCreating(false); }}>From template</button>
          <button onClick={() => { setCreating(true); setShowTemplates(false); }}>New project</button>
        </div>
      </div>
      <div className="library-stats">{stats && <span>{stats.projects} projects · {stats.images} images · {stats.clips_completed} clips</span>}</div>

      {creating && (
        <form
          className="card"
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
          <label>Name</label>
          <input name="name" required placeholder="Project title" style={{ width: "100%" }} />
          <label>Concept</label>
          <input name="concept" placeholder="Describe the story or the opening shot" style={{ width: "100%" }} />
          <label><input type="checkbox" name="first_scene" defaultChecked /> Use the brief as the first scene</label>
          <CreativeDetails scope="project" />
          <label>Style anchor (overrides profile default)</label>
          <input name="anchor" placeholder={profile?.style.anchor || "soft studio light, muted pastels"} style={{ width: "100%" }} />
          {profile?.defaults && (
            <div className="muted" style={{ fontSize: "0.72rem", marginTop: 10, lineHeight: 1.8 }}>
              <span className="mono">from profile:</span>{" "}
              image model: <b>{profile.defaults.image_model}</b> ·{" "}
              video model: <b>{profile.defaults.video_model}</b> ·{" "}
              aspect: <b>{profile.defaults.aspect}</b> ·{" "}
              options: <b>{profile.defaults.image_options}</b>
            </div>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" disabled={create.isPending}>Create</button>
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
          <p className="muted" style={{ margin: "4px 0 10px" }}>Choose a template, then name your project. Shots start unlocked and follow the current profile. Media and generation history stay behind.</p>
          <div className="grid-cards" style={{ marginBottom: 12 }}>
            {templates?.map((t) => (
              <div
                key={t.slug}
                className="card"
                style={{
                  cursor: "pointer",
                  borderColor: selectedTemplate === t.slug ? "var(--gold)" : undefined,
                  background: selectedTemplate === t.slug ? "var(--bg-raised, #2a2520)" : undefined,
                }}
                onClick={() => setSelectedTemplate(t.slug)}
              >
                <b>{t.name}</b>
                <div className="row" style={{ marginTop: 6 }}>
                  <span className="pill">{t.scenes} scenes</span>
                  <span className="pill">{t.shots} shots</span>
                  {t.aspect && <span className="pill">{t.aspect}</span>}
                  {t.builtin && <span className="pill muted">built-in</span>}
                </div>
                {selectedTemplate === t.slug && t.concept && <p style={{ overflowWrap: "anywhere" }}>{t.concept}</p>}
              </div>
            ))}
          </div>
          {selectedTemplate && (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
                if (name && selectedTemplate) {
                  createFromTemplate.mutate({ template: selectedTemplate, name });
                }
              }}
            >
              <input name="name" required placeholder="Project name" style={{ flex: 1 }} />
              <button type="submit" disabled={createFromTemplate.isPending}>Create</button>
            </form>
          )}
        </div>
      )}

      {isLoading && <SkeletonGrid count={4} />}
      <div className="grid-cards">
        {projects?.map((p) => (
          <Link key={p.slug} to={`/${prof}/p/${p.slug}`} className="project-tile">
            {p.thumbnail ? (
              <img
                src={media(prof, p.slug, p.thumbnail)}
                alt=""

                loading="lazy"
              />
            ) : <span className="blank-cover">No preview yet</span>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{p.name}</b>
              <div className="muted" style={{ fontSize: "0.85rem" }}>{p.concept || "no concept yet"}</div>
              <div className="row" style={{ marginTop: 8 }}>
                <span className="pill">{p.scenes} scenes</span>
                <span className="pill">{p.clips} clips</span>
                {p.kept > 0 && <span className="pill gold">{p.kept} kept</span>}
                {(p.spent_usd ?? 0) > 0 && <span className="pill">${p.spent_usd!.toFixed(2)}</span>}
              </div>
              {p.updated_at && (
                <div className="mono muted" style={{ fontSize: "0.68rem", marginTop: 6 }}>
                  updated {timeAgo(p.updated_at)}
                </div>
              )}
            </div>
          </Link>
        ))}
      </div>
      {projects?.length === 0 && !creating && (
        <EmptyState
          title="Start your first project"
          description="Start with a brief or choose a template. You can add scenes and shots as you go."
          action="New project"
          onAction={() => setCreating(true)}
        />
      )}
    </>
  );
}
