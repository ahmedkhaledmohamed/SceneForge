import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../AuthProvider";
import { useIsDemo } from "../DemoContext";
import { toastError, toastOk } from "../components/toast";

export default function Settings() {
  const { prof = "" } = useParams();
  return <ProfileSettings key={prof} prof={prof} />;
}

function ProfileSettings({ prof }: { prof: string }) {
  const isDemo = useIsDemo();
  const personal = prof.startsWith("_personal-");
  const client = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();

  const { data: profile, error: profileError } = useQuery({
    queryKey: ["profile", prof],
    queryFn: () => api.profile(prof),
    enabled: !isDemo,
  });

  const { data: settings, error: settingsError } = useQuery({
    queryKey: ["settings", prof],
    queryFn: () => api.getSettings(prof),
    enabled: !isDemo && !!profile?.owned,
    retry: false,
  });

  const [text, setText] = useState<{ text_provider: string; text_model: string }>();
  const [togetherKey, setTogetherKey] = useState("");
  const [openrouterKey, setOpenrouterKey] = useState("");
  const [runpodApi, setRunpodApi] = useState("");
  const [runpodEndpoint, setRunpodEndpoint] = useState("");

  const { data: balance } = useQuery({
    queryKey: ["balance", prof],
    queryFn: () => api.getBalance(prof),
    enabled: !isDemo && !!settings,
    retry: false,
    staleTime: 60000,
  });

  const deleteProf = useMutation({
    mutationFn: () => api.deleteProfile(prof),
    onSuccess: () => navigate("/app"),
    onError: (e) => toastError(String(e)),
  });

  const saveKeys = useMutation({
    mutationFn: () => {
      const keys: Record<string, string> = {};
      if (togetherKey.trim()) keys.together = togetherKey;
      if (openrouterKey.trim()) keys.openrouter = openrouterKey;
      if (runpodApi.trim()) keys.runpod_api = runpodApi;
      if (runpodEndpoint.trim()) keys.runpod_endpoint = runpodEndpoint;
      return api.patchSettings(prof, keys, text);
    },
    onSuccess: async () => {
      setTogetherKey("");
      setOpenrouterKey("");
      setRunpodApi("");
      setRunpodEndpoint("");
      await Promise.all(["settings", "balance", "profile", "director-estimate"].map(key =>
        client.invalidateQueries({ queryKey: [key, prof] })
      ));
      setText(undefined);
      toastOk("Provider settings saved");
    },
    onError: (e) => toastError(String(e)),
  });

  if (isDemo) {
    return (
      <>
        <p><Link to={personal ? "/app" : `/${prof}`}>← {personal ? "Projects" : prof}</Link></p>
        <h1>Settings <span className="pill gold">demo</span></h1>
        <p className="muted">Settings are not available in demo mode.</p>
      </>
    );
  }

  if (profile?.owned === false) {
    return (
      <>
        <p><Link to={`/${prof}`}>← {profile.name}</Link></p>
        <h1>Shared profile</h1>
        <p>You can edit and export projects. {profile.can_generate
          ? "The owner has also allowed you to use this profile’s providers. Requests may charge their account."
          : "Ask the owner to enable provider access before generating."}</p>
      </>
    );
  }

  if (profileError || settingsError || !settings) {
    const error = profileError ?? settingsError;
    return (
      <>
        <p><Link to={personal ? "/app" : `/${prof}`}>← {personal ? "Projects" : prof}</Link></p>
        <h1>Settings</h1>
        <p role="status">{error ? error.message : "Loading settings…"}</p>
      </>
    );
  }

  const provider = text?.text_provider ?? settings.text_provider;
  const model = text?.text_model ?? settings.text_model;
  const router = provider === "openrouter";
  const local = provider === "ollama";
  const unavailable = local && (!settings.ollama_model || model !== settings.ollama_model);
  const hasKey = router ? settings.has_openrouter || openrouterKey.trim() : settings.has_together || togetherKey.trim();
  const editedKeys = [togetherKey, openrouterKey, runpodApi, runpodEndpoint].some(key => key.trim());

  return (
    <>
      <p><Link to={personal ? "/app" : `/${prof}`}>← {personal ? "Projects" : prof}</Link></p>
      <h1>Settings</h1>

      {personal && <p className="muted">Provider keys apply to your personal projects only.</p>}
      {/* Account info */}
      {user && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Account</h2>
          <div className="row" style={{ gap: 12 }}>
            {user.avatar_url && (
              <img src={user.avatar_url} alt="" style={{ width: 36, height: 36, borderRadius: "50%" }} />
            )}
            <div>
              <div><b>{user.name}</b></div>
              <div className="mono muted" style={{ fontSize: "0.78rem" }}>{user.email}</div>
            </div>
            <span className="pill" style={{ marginLeft: "auto" }}>{user.provider}</span>
          </div>
        </div>
      )}

      {!personal && <EditorAccess prof={prof} />}
      {/* Account balance */}
      {balance && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Account Status</h2>
          <div className="row" style={{ gap: 24 }}>
            <div>
              <label htmlFor="togetherKey">Together AI</label>
              {balance.together.status === "active" ? (
                <div className="row" style={{ gap: 8 }}>
                  <span className="pill gold">active</span>
                  <a href={balance.together.dashboard} target="_blank" rel="noreferrer"
                     className="mono muted" style={{ fontSize: "0.72rem" }}>
                    view billing →
                  </a>
                </div>
              ) : balance.together.status === "invalid_key" ? (
                <span className="pill" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>invalid key</span>
              ) : (
                <span className="pill">not configured</span>
              )}
            </div>
            <div>
              <label>RunPod</label>
              {balance.runpod.status === "active" ? (
                <div>
                  <span className="pill gold">
                    ${balance.runpod.credit_balance?.toFixed(2) ?? "?"} credits
                  </span>
                  {balance.runpod.spend_per_hr != null && balance.runpod.spend_per_hr > 0 && (
                    <span className="mono muted" style={{ marginLeft: 8, fontSize: "0.72rem" }}>
                      ${balance.runpod.spend_per_hr.toFixed(4)}/hr active
                    </span>
                  )}
                </div>
              ) : balance.runpod.status === "not_configured" ? (
                <span className="pill">not configured</span>
              ) : (
                <span className="pill" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>error</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* API Keys section */}
      {settings && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Text generation</h2>
          <p className="muted">This provider receives the brief and relevant context for AI Director,
            brainstorming, shot lists, prompt enhancement and captions. Image and video providers stay unchanged.</p>
          <label htmlFor="textProvider">Text provider</label>
          <select id="textProvider" value={provider} disabled={saveKeys.isPending}
            onChange={event => setText({
              text_provider: event.target.value,
              text_model: event.target.value === "ollama" ? settings.ollama_model :
                event.target.value === settings.text_provider ? settings.text_model : "",
            })}>
            <option value="together">Together AI</option>
            <option value="openrouter">OpenRouter</option>
            {(settings.ollama_model || local) && (
              <option value="ollama" disabled={!settings.ollama_model}>Ollama on the Studio server</option>
            )}
          </select>
          <label htmlFor="textModel">Text model ID</label>
          <input id="textModel" readOnly={local} value={model} maxLength={200} disabled={saveKeys.isPending}
            placeholder={router ? "publisher/model" : settings.default_text_model}
            onChange={event => setText({ text_provider: provider, text_model: event.target.value })} />
          <p className="muted" style={{ overflowWrap: "anywhere" }}>
            {local ? "Ollama runs on the machine hosting Studio. Text generation uses no provider key. Media generation may still send prompts to paid services." :
              router ? "Enter the OpenRouter model ID, including its publisher." :
              `Leave blank to use ${settings.default_text_model}.`}
            {!local && !hasKey && " Add the corresponding API key below before generating text."}
          </p>
          {unavailable && <p role="alert">The previous local model is unavailable. Choose a provider again.</p>}
          <h2>API keys</h2>
          <p className="muted">{personal ? "These keys apply to your standalone projects." : "These keys apply to projects in this profile."} Studio only uses the keys you save here.</p>

          <label htmlFor="togetherKey">Together AI</label>
          <div className="row">
            {settings.has_together && (
              <span className="mono muted">{settings.keys.together}</span>
            )}
            <input id="togetherKey" type="password" disabled={saveKeys.isPending} autoComplete="off" value={togetherKey}
                   onChange={(e) => setTogetherKey(e.target.value)}
                   placeholder={settings.has_together ? "replace key" : "paste Together API key"}
                   style={{ flex: 1 }} />
          </div>

          <label htmlFor="openrouterKey">OpenRouter</label>
          <div className="row">
            {settings.has_openrouter && (
              <span className="mono muted">{settings.keys.openrouter}</span>
            )}
            <input id="openrouterKey" type="password" disabled={saveKeys.isPending} autoComplete="off" value={openrouterKey}
                   onChange={(e) => setOpenrouterKey(e.target.value)}
                   placeholder={settings.has_openrouter ? "replace key" : "paste OpenRouter API key"}
                   style={{ flex: 1 }} />
          </div>

          <label htmlFor="runpodApi">RunPod API Key</label>
          <div className="row">
            {settings.has_runpod && (
              <span className="mono muted">{settings.keys.runpod_api}</span>
            )}
            <input id="runpodApi" type="password" disabled={saveKeys.isPending} autoComplete="off" value={runpodApi}
                   onChange={(e) => setRunpodApi(e.target.value)}
                   placeholder={settings.has_runpod ? "replace key" : "paste RunPod API key"}
                   style={{ flex: 1 }} />
          </div>

          <label htmlFor="runpodEndpoint">RunPod Endpoint ID</label>
          <div className="row">
            {settings.keys.runpod_endpoint && (
              <span className="mono muted">{settings.keys.runpod_endpoint}</span>
            )}
            <input id="runpodEndpoint" type="text" disabled={saveKeys.isPending} autoComplete="off" value={runpodEndpoint}
                   onChange={(e) => setRunpodEndpoint(e.target.value)}
                   placeholder="endpoint ID"
                   style={{ flex: 1 }} />
          </div>

          <div className="row" style={{ marginTop: 14 }}>
            <button onClick={() => saveKeys.mutate()}
                    disabled={saveKeys.isPending || (!text && !editedKeys) || (router && !model.trim())}>
              {saveKeys.isPending ? "Saving…" : "Save provider settings"}
            </button>
          </div>
        </div>
      )}

      {!settings && <p className="muted">Loading settings…</p>}

      {!personal && <div className="card" style={{ borderColor: "var(--danger, #c44)", marginTop: 24 }}>
        <h2 style={{ marginTop: 0, color: "var(--danger)" }}>Danger zone</h2>
        <p className="muted">Permanently delete this profile and all its projects, images, and clips.</p>
        <button
          className="ghost"
          style={{ color: "var(--danger)" }}
          onClick={() => {
            if (confirm(`Delete profile "${prof}" and ALL its data? This cannot be undone.`))
              deleteProf.mutate();
          }}
        >
          delete profile
        </button>
      </div>}
    </>
  );
}

function EditorAccess({ prof }: { prof: string }) {
  const client = useQueryClient();
  const queryKey = ["editors", prof];
  const editors = useQuery({ queryKey, queryFn: () => api.editors(prof), retry: false });
  const change = useMutation({
    mutationFn: ({ id, access, previous }: {
      id: string; access: "edit" | "generate" | "remove"; previous: boolean;
    }) => api.changeAccess(prof, id, access, previous),
    onError: error => toastError(String(error)),
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  if (editors.error) return <p role="alert">{editors.error.message}</p>;
  if (!editors.data?.length) return null;
  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Shared profile access</h2>
      <p>Editors can change and export projects. Provider access lets them generate content across the profile
        and may charge your accounts. Requests already submitted can still finish.</p>
      {editors.data.map(({ id, email, can_generate: previous }) => (
        <div className="row" style={{ flexWrap: "wrap", marginTop: 12 }} key={id}>
          <b>{email}</b>
          <span className="pill">{previous ? "Editing and generation" : "Editing only"}</span>
          <button className="ghost" disabled={change.isPending} onClick={() => {
            if (!previous && !window.confirm(`Allow ${email} to use your providers for all projects in this profile? This may incur charges.`)) return;
            change.mutate({ id, previous, access: previous ? "edit" : "generate" });
          }}>{previous ? "Disable generation" : "Allow generation"}</button>
          <button className="ghost" disabled={change.isPending} onClick={() => {
            if (window.confirm(`Remove ${email} from this profile and all its projects?`)) {
              change.mutate({ id, previous, access: "remove" });
            }
          }}>Remove access</button>
        </div>
      ))}
    </div>
  );
}
