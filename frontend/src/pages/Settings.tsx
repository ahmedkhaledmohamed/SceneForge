import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import CostHistory from "../components/CostHistory";
import { api } from "../api";
import { useAuth } from "../AuthProvider";
import { toastError, toastOk } from "../components/toast";

function TextCost({ prof, provider, model }: { prof: string; provider: string; model: string }) {
  const [input, setInput] = useState("1000");
  const [output, setOutput] = useState("500");
  const rates = useQuery({
    queryKey: ["text-rates", prof, provider, model],
    queryFn: () => api.textRates(prof, provider, model),
    staleTime: 60_000, refetchInterval: 300_000, retry: false,
  });
  if (rates.isError) return <p role="alert">No current price. Text requests will wait for verified rates.</p>;
  const r = rates.data;
  if (!r) return <p>Checking token prices…</p>;
  const price = (a: number, b: number) =>
    (Math.max(0, Number(input)) * a + Math.max(0, Number(output)) * b).toFixed(6);
  const low = price(r.low_input, r.low_output);
  const high = price(r.input, r.output);
  return <div style={{ marginBottom: 16 }}>
    <div className="row" style={{ flexWrap: "wrap" }}>
      <label>Input tokens<input type="number" min="0" value={input} onChange={e => setInput(e.target.value)} /></label>
      <label>Output tokens<input type="number" min="0" value={output} onChange={e => setOutput(e.target.value)} /></label>
    </div>
    <b>Estimated per request ${low}{low !== high && ` – $${high}`}</b>
    <p className="muted">Example only. Rates checked {new Date(r.priced_at * 1000).toLocaleTimeString()}.
      Actual cost depends on the route and tokens used.</p>
  </div>;
}

export default function Settings() {
  const { prof = "" } = useParams();
  return <ProfileSettings key={prof} prof={prof} />;
}

function ProfileSettings({ prof }: { prof: string }) {
  const personal = prof.startsWith("_personal-");
  const client = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();

  const { data: profile, error: profileError } = useQuery({
    queryKey: ["profile", prof],
    queryFn: () => api.profile(prof),
  });

  const { data: settings, error: settingsError } = useQuery({
    queryKey: ["settings", prof],
    queryFn: () => api.getSettings(prof),
    enabled: !!profile?.owned,
    retry: false,
  });

  type TextSettings = { text_provider: string; text_model: string };
  const [text, setTextDraft] = useState<TextSettings>();
  const [budget, setBudget] = useState<string>();
  const [revision, setRevision] = useState<string>();
  // Null means explicit removal. Clearing the input leaves a saved key alone.
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  const setText = (value: TextSettings) => {
    setRevision(revision ?? settings?.revision);
    setTextDraft(value);
  };
  const edit = (key: string, value: string | null) => {
    setRevision(revision ?? settings?.revision);
    setDraft({ ...draft, [key]: value });
  };

  const { data: balance } = useQuery({
    queryKey: ["balance", prof],
    queryFn: () => api.getBalance(prof),
    refetchInterval: 60_000,
    enabled: !!settings,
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
      for (const [key, value] of Object.entries(draft)) {
        if (value === null || value.trim()) keys[key] = value ?? "";
      }
      if (revision === undefined) throw new Error("Reload provider settings.");
      return api.patchSettings(prof, revision, keys, text, budget === undefined ? undefined : Number(budget));
    },
    onSuccess: async () => {
      setDraft({});
      setRevision(undefined);
      await Promise.all(["settings", "balance", "profile", "director-estimate"].map(key =>
        client.invalidateQueries({ queryKey: [key, prof] })
      ));
      setTextDraft(undefined);
      setBudget(undefined);
      toastOk("Provider settings saved");
    },
    onError: (e) => toastError(String(e)),
  });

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
  const presets = Object.entries(settings.openrouter_text_models ?? {});
  const preset = router && presets.some(([id]) => id === model);
  const local = provider === "ollama";
  const unavailable = local && (!settings.ollama_model || model !== settings.ollama_model);
  const activeKey = router ? "openrouter" : "together";
  const hasKey = draft[activeKey] !== null && (draft[activeKey]?.trim() || settings.keys[activeKey]);
  const editedKeys = Object.values(draft).some(value => value === null || value.trim());
  const credentials = [
    ["together", "togetherKey", "Together AI", "paste Together API key"],
    ["openrouter", "openrouterKey", "OpenRouter", "paste OpenRouter API key"],
    ["runpod_api", "runpodApi", "RunPod API Key", "paste RunPod API key"],
    ["runpod_endpoint", "runpodEndpoint", "RunPod Endpoint ID", "endpoint ID"],
  ] as const;

  return (
    <>
      <p><Link to={personal ? "/app" : `/${prof}`}>← {personal ? "Projects" : prof}</Link></p>
      <h1>Settings</h1>

      {personal && <p className="muted">Provider keys apply to your personal projects only.</p>}
      <nav className="settings-nav">
        <a href="#providers">Providers</a><a href="#shared">Budget</a><a href="#keys">API keys</a><a href="#account">Account</a>
      </nav>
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
              {balance.runpod.status === "active" && balance.runpod.credit_balance != null ? (
                <div>
                  <span className="pill gold">
                    {balance.runpod.credit_balance.toLocaleString("en-US", {
                      style: "currency", currency: "USD", maximumFractionDigits: 4,
                    })} credits
                  </span>
                  {balance.runpod.credit_balance <= 0 && (
                    <p role="alert">No RunPod credit available. Check billing before starting a worker.</p>
                  )}
                  {balance.runpod.spend_per_hr != null && balance.runpod.spend_per_hr > 0 && (
                    <span className="mono muted" style={{ marginLeft: 8, fontSize: "0.72rem" }}>
                      ${balance.runpod.spend_per_hr.toFixed(4)}/hr active
                    </span>
                  )}
                </div>
              ) : balance.runpod.status === "not_configured" ? (
                <span className="pill">not configured</span>
              ) : (
                <span className="pill" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>Balance unavailable</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* API Keys section */}
      {settings && (
        <div className="card">
          <h2 id="providers" style={{ marginTop: 0 }}>Text generation</h2>
          <p className="muted">This provider receives the brief and relevant context for AI Director,
            brainstorming, shot lists, prompt enhancement and captions. For images and video, choose OpenRouter or a configured RunPod worker in project settings.</p>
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
          {router && presets.length > 0 && <>
            <label htmlFor="textPreset">Planning and editing model</label>
            <select id="textPreset" disabled={saveKeys.isPending} value={preset ? model : ""}
              onChange={event => setText({ text_provider: provider, text_model: event.target.value })}>
              {presets.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              <option value="">Custom model ID</option>
            </select>
          </>}
          {!preset && <>
            <label htmlFor="textModel">Text model ID</label>
            <input id="textModel" readOnly={local} value={model} maxLength={200} disabled={saveKeys.isPending}
              placeholder={router ? "publisher/model" : settings.default_text_model}
              onChange={event => setText({ text_provider: provider, text_model: event.target.value })} />
          </>}
          <p className="muted" style={{ overflowWrap: "anywhere" }}>
            {local ? "Ollama runs on the machine hosting Studio. Text generation uses no provider key. Media generation may still send prompts to paid services." :
              preset ? `OpenRouter will use ${model}. Availability and pricing depend on your account.` :
              router ? "Choose a model or enter its OpenRouter ID, including the publisher." :
              `Leave blank to use ${settings.default_text_model}.`}
            {!local && !hasKey && " Add the corresponding API key below before generating text."}
          </p>
          {unavailable && <p role="alert">The previous local model is unavailable. Choose a provider again.</p>}
          {!local && (router || settings.has_together) && (preset || (!text && model) || (!router && !model)) &&
            <TextCost prof={prof} provider={provider} model={model || settings.default_text_model} />}
          <h2 id="shared">Shared budget</h2>
          <CostHistory prof={prof} />
          <label htmlFor="sharedBudget">Across all projects (USD, 0 = unlimited)</label>
          <input id="sharedBudget" type="number" min="0" step="0.01" disabled={saveKeys.isPending}
            value={budget ?? settings.budget_usd ?? 0} onChange={event => {
              setRevision(revision ?? settings.revision);
              setBudget(event.target.value);
            }} />
          <p className="muted">${(settings.shared_spent_usd ?? 0).toFixed(4)} used or reserved.
            Project limits still apply. This does not change your provider account.</p>
          <h2 id="keys">API keys</h2>
          <p className="muted">{personal ? "These keys apply to your standalone projects." : "These keys apply to projects in this profile."} Studio only uses the keys you save here.</p>

          {credentials.map(([key, id, label, placeholder]) => {
            const saved = settings.keys[key];
            const removing = draft[key] === null;
            const endpoint = key === "runpod_endpoint";
            return (
              <Fragment key={key}>
                <label htmlFor={id}>{label}</label>
                <div className="row">
                  {saved && <span className="mono muted" style={{ overflowWrap: "anywhere" }}>{saved}</span>}
                  {removing ? <span role="status">Will remove on save</span> : (
                    <input id={id} type={endpoint ? "text" : "password"} disabled={saveKeys.isPending}
                      autoComplete="off" value={draft[key] ?? ""} onChange={event => edit(key, event.target.value)}
                      placeholder={saved && !endpoint ? "replace key" : placeholder} style={{ flex: 1, minWidth: 120 }} />
                  )}
                  {saved && (
                    <button type="button" className="ghost" disabled={saveKeys.isPending}
                      aria-label={`${removing ? "Keep" : "Remove"} ${label}`}
                      onClick={() => edit(key, removing ? "" : null)}>
                      {removing ? "Keep" : "Remove"}
                    </button>
                  )}
                </div>
              </Fragment>
            );
          })}
          {(editedKeys || text) && <p className="muted">
            Changing provider settings stops active generation batches after the current request.
            Accepted requests may still incur charges.
            {Object.values(draft).includes(null) && " Removing a key here leaves it active with the provider."}
          </p>}
          <div className="row" style={{ marginTop: 14 }}>
            <button onClick={() => saveKeys.mutate()}
                    disabled={saveKeys.isPending || (!text && !editedKeys && budget === undefined) ||
                      (budget !== undefined && (!budget || !Number.isFinite(Number(budget)) || Number(budget) < 0)) || (router && !model.trim())}>
              {saveKeys.isPending ? "Saving…" : "Save provider settings"}
            </button>
          </div>
        </div>
      )}

      {!settings && <p className="muted">Loading settings…</p>}
      <section id="account">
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
      </section>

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
