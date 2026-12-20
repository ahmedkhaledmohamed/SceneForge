import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { setAuthToken } from "../api";
import { Brand } from "../components/Icon";
import { useAuth } from "../AuthProvider";

const API_BASE = import.meta.env.VITE_API_BASE ?? "/api";

type GoogleIdentity = {
  initialize(options: {
    client_id: string;
    nonce: string;
    callback: (response: { credential: string }) => void;
  }): void;
  renderButton(target: HTMLElement, options: { theme: string; size: string }): void;
};

function InvitedGoogle({ clientId, destination }: { clientId: string; destination: string }) {
  const button = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const target = button.current;
    if (!target) return;
    let active = true;
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onerror = () => { if (active) setFailed(true); };
    script.onload = async () => {
      if (!active) return;
      try {
        const result = await fetch(`${API_BASE}/auth/invited-google/challenge`, { method: "POST" });
        if (!result.ok) throw new Error();
        const { nonce } = await result.json();
        if (!active) return;
        const google = (window as Window & { google?: { accounts: { id: GoogleIdentity } } }).google;
        if (!google) throw new Error();
        google.accounts.id.initialize({
          client_id: clientId, nonce,
          callback: async ({ credential }) => {
            if (!active) return;
            try {
              const response = await fetch(`${API_BASE}/auth/invited-google`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ credential }),
              });
              if (!response.ok) throw new Error();
              const { token } = await response.json();
              if (active && token) {
                setAuthToken(token);
                window.location.replace(destination);
              }
            } catch {
              if (active) setFailed(true);
            }
          },
        });
        google.accounts.id.renderButton(target, { theme: "outline", size: "large" });
      } catch {
        if (active) setFailed(true);
      }
    };
    document.head.appendChild(script);
    return () => { active = false; target.replaceChildren(); script.remove(); };
  }, [clientId, destination, retry]);
  return <>
    <div hidden={failed} ref={button} />
    {failed && <p role="alert">Google sign-in failed. Use your invited Google account.{" "}
      <button className="ghost" onClick={() => { setFailed(false); setRetry(n => n + 1); }}>Try again</button>
    </p>}
  </>;
}

export default function Login() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  // Only resume a project, its guide or Quick Generate, without queries or invite fragments.
  const from = state?.from;
  const destination = typeof from === "string" && /^\/[a-z0-9-]+\/(?:p\/[a-z0-9-]+(?:\/watch)?|generate)$/.test(from)
    ? from : "/app";
  const [invite] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("invite"));
  const [tab, setMode] = useState<"login" | "signup">(invite ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<{ google: boolean; github: boolean; invite_only?: boolean; google_client_id?: string; paid_media?: boolean; paid_text?: boolean }>({
    invite_only: true,
    google: false,
    github: false,
  });
  const canSignUp = !providers.invite_only || !!invite;
  const mode = canSignUp ? tab : "login";

  useEffect(() => {
    if (invite) window.history.replaceState(null, "", window.location.pathname);
    if (!loading && user) navigate(destination, { replace: true });
  }, [loading, user, navigate, invite, destination]);

  useEffect(() => {
    fetch(`${API_BASE}/auth/providers`)
      .then((r) => r.json())
      .then(setProviders)
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const endpoint = mode === "signup" ? "/auth/signup" : "/auth/login";
      const body = mode === "signup"
        ? { email, password, invite, name: name || email.split("@")[0] }
        : { email, password };
      const r = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await r.json();
      if (!r.ok) {
        setError(data?.error?.message || data?.detail?.message || "Failed");
        return;
      }
      setAuthToken(data.token);
      window.location.replace(destination);
    } catch {
      setError("Couldn’t connect. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="shell"><p className="muted">Loading...</p></div>;

  const connected = !!(providers.google || providers.github || providers.google_client_id);
  return (
    <main className="login">
      <section className="login-panel">
        <a className="login-home" href="/landing/" aria-label="Amesroom Studio home"><Brand /></a>
        <div className="login-fields">
          <h1>{mode === "signup" ? (invite ? "Accept your invitation" : "Create an account") : "Sign in"}</h1>
          {providers.invite_only && (
            <p className="muted">
              {invite ? "Use the email address on your invitation."
                : providers.google_client_id ? "Use your invited Google account or sign in with email."
                : "New to the private beta? Open your invitation link to create an account."}
            </p>
          )}

          {canSignUp && <div className="login-tabs">
            <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>Sign in</button>
            <button type="button" aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>
              {invite ? "Accept invitation" : "Sign up"}
            </button>
          </div>}

          {connected && <div className="login-providers">
            {providers.google && <a className="btn" href={API_BASE + "/auth/google"}>Continue with Google</a>}
            {providers.github && <a className="btn" href={API_BASE + "/auth/github"}>Continue with GitHub</a>}
            {providers.google_client_id && <InvitedGoogle clientId={providers.google_client_id} destination={destination} />}
            <span>or use email</span>
          </div>}

          <form onSubmit={handleSubmit}>
            {mode === "signup" && <label>Name
              <input autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
            </label>}
            <label>Email
              <input autoComplete="username" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            </label>
            <label>Password
              <input autoComplete={mode === "signup" ? "new-password" : "current-password"}
                type="password" value={password} onChange={e => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "At least 8 characters" : undefined} required />
            </label>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
          {providers.invite_only && providers.paid_media !== undefined &&
            <p className="login-cost">
              {providers.paid_media
                ? "AI images and video use the shared beta budget. You’ll review the price before generating."
                : "Image and camera previews are free. Paid image and video generation is off."}
              {providers.paid_text && " Text suggestions also use the shared budget."}
            </p>}
        </div>
        <a className="login-guide" href="/landing/getting-started.html">Getting started ↗</a>
      </section>
      <div className="login-still" aria-hidden="true" style={{ backgroundImage: "url(/landing/images/tide.webp)" }} />
    </main>
  );
}
