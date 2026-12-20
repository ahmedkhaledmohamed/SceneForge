import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { setAuthToken } from "../api";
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
  // Only resume a Studio project or Quick Generate, without query strings or invite fragments.
  const from = state?.from;
  const destination = typeof from === "string" && /^\/[a-z0-9-]+\/(?:p\/[a-z0-9-]+|generate)$/.test(from)
    ? from : "/app";
  const [invite] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("invite"));
  const [tab, setMode] = useState<"login" | "signup">(invite ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [providers, setProviders] = useState<{ google: boolean; github: boolean; invite_only?: boolean; google_client_id?: string; paid_media?: boolean; paid_text?: boolean }>({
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
      setError("Network error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="shell"><p className="muted">Loading...</p></div>;

  return (
    <div className="shell login" style={{ maxWidth: 420, paddingTop: 60 }}>
      <h1 style={{ textAlign: "center", marginBottom: 32 }}>
        Scene<span style={{ color: "var(--gold)" }}>Forge</span> Studio
      </h1>

      {(providers.google || providers.github) && (
        <div style={{ marginBottom: 20 }}>
          {providers.google && (
            <a
              href={`${API_BASE}/auth/google`}
              className="btn"
              style={{
                display: "block",
                textAlign: "center",
                marginBottom: 10,
                background: "var(--surface-2)",
                color: "var(--cream)",
                borderColor: "var(--line)",
              }}
            >
              Continue with Google
            </a>
          )}
          {providers.github && (
            <a
              href={`${API_BASE}/auth/github`}
              className="btn"
              style={{
                display: "block",
                textAlign: "center",
                background: "var(--surface-2)",
                color: "var(--cream)",
                borderColor: "var(--line)",
              }}
            >
              Continue with GitHub
            </a>
          )}
          <div
            style={{
              textAlign: "center",
              margin: "18px 0",
              color: "var(--taupe)",
              fontSize: "0.82rem",
            }}
          >
            or
          </div>
        </div>
      )}

      {providers.google_client_id && <InvitedGoogle clientId={providers.google_client_id} destination={destination} />}
      {providers.invite_only && (
        <p className="muted">
          {providers.google_client_id ? "Use your invited Google account or sign in with email." : invite ? "Use your invited email to create a private workspace." : "Use your invitation link to create an account."}
          {" "}{providers.paid_media === false && providers.paid_text === false
            ? "Try free, non-AI image and camera previews. All paid generation is off."
            : <>
                {providers.paid_media ? "Paid media uses the shared beta budget." : "Paid image and video generation is off."}
                {providers.paid_text && " Text suggestions use the shared beta budget."}
              </>}
        </p>
      )}
      {canSignUp && <div className="row" style={{ gap: 0, marginBottom: 16 }}>
        <button
          className={mode === "login" ? "btn" : "ghost"}
          style={{ flex: 1, borderRadius: "8px 0 0 8px" }}
          onClick={() => setMode("login")}
        >
          Log in
        </button>
        <button
          className={mode === "signup" ? "btn" : "ghost"}
          style={{ flex: 1, borderRadius: "0 8px 8px 0" }}
          onClick={() => setMode("signup")}
        >
          {invite ? "Accept invitation" : "Sign up"}
        </button>
      </div>}

      <form className="card" onSubmit={handleSubmit}>
        {mode === "signup" && (
          <>
            <label htmlFor="login-name">Name</label>
            <input
              id="login-name"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="your name"
              style={{ width: "100%" }}
            />
          </>
        )}
        <label htmlFor="login-email">Email</label>
        <input
          id="login-email"
          autoComplete="username"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          required
          autoFocus
          style={{ width: "100%" }}
        />
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={mode === "signup" ? "at least 8 characters" : "your password"}
          required
          style={{ width: "100%" }}
        />
        {error && (
          <p style={{ color: "var(--danger)", margin: "6px 0 0", fontSize: "0.85rem" }}>
            {error}
          </p>
        )}
        <div className="row" style={{ marginTop: 14 }}>
          <button type="submit" disabled={busy}>
            {busy ? "..." : mode === "login" ? "Log in" : "Create account"}
          </button>
        </div>
      </form>

      <p style={{ textAlign: "center", marginTop: 20, fontSize: "0.82rem" }}>
        <a href="/landing/" style={{ color: "var(--taupe)" }}>
          Back to landing page
        </a>
      </p>
    </div>
  );
}
