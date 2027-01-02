import { Picker } from "./components/Controls";
import Icon, { Brand } from "./components/Icon";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, NavLink, Route, Routes, useLocation, useMatch, useNavigate, useParams } from "react-router-dom";
import { api } from "./api";
import { useAuth } from "./AuthProvider";
import { Toaster } from "./components/toast";
import Analytics from "./pages/Analytics";
import Operator from "./pages/Operator";
import HistoryView from "./pages/HistoryView";
import Login from "./pages/Login";
import ProfileList from "./pages/ProfileList";
import ProjectBoard from "./pages/ProjectBoard";
import ProjectGuide from "./pages/ProjectGuide";
import ProjectList from "./pages/ProjectList";
import QuickGenerate from "./pages/QuickGenerate";
import Settings from "./pages/Settings";
import TakeCompare from "./pages/TakeCompare";

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div className="shell"><p className="muted">Loading...</p></div>;
  if (!user) return <Navigate to="/login" state={{ from: pathname }} replace />;
  return <>{children}</>;
}

function ProfileSwitcher({ currentProf }: { currentProf?: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: profiles } = useQuery({
    queryKey: ["profiles"],
    queryFn: api.profiles,
    enabled: !!user,
    staleTime: 30000,
  });

  if (!profiles || profiles.length === 0) return null;

  const switchProfile = (slug: string) => {
    if (currentProf && currentProf !== slug) {
      queryClient.removeQueries({ queryKey: ["project", currentProf] });
      queryClient.removeQueries({ queryKey: ["projects", currentProf] });
      queryClient.removeQueries({ queryKey: ["profile", currentProf] });
      queryClient.removeQueries({ queryKey: ["stats", currentProf] });
      queryClient.removeQueries({ queryKey: ["sources", currentProf] });
      queryClient.removeQueries({ queryKey: ["analytics", currentProf] });
      queryClient.removeQueries({ queryKey: ["settings", currentProf] });
      queryClient.removeQueries({ queryKey: ["balance", currentProf] });
      queryClient.removeQueries({ queryKey: ["templates", currentProf] });
      queryClient.removeQueries({ queryKey: ["assets", currentProf] });
      queryClient.removeQueries({ queryKey: ["prompts", currentProf] });
      queryClient.removeQueries({ queryKey: ["sequence", currentProf] });
    }
    if (slug) navigate(`/${slug}`);
    else navigate("/app");
  };

  return (
    <Picker className="profile-switch" label="Switch profile" value={currentProf || ""} onChange={switchProfile}
      options={[{value: "", label: "All profiles"}, ...profiles.map(p => ({
        value: p.slug, label: p.name, detail: p.projects === 1 ? "1 project" : p.projects + " projects",
      }))]} />
  );
}

const guidePath = "/:prof/p/:slug/watch";

function TopBar() {
  const { prof, slug } = useParams();
  const watching = useMatch(guidePath);
  const { user, logout } = useAuth();
  const personal = prof?.startsWith("_personal-");
  return (
    <header className="topbar">
      <NavLink className="mark" to="/app" aria-label="Amesroom Studio">
        <Brand />
      </NavLink>
      <nav>
        {!watching && (personal ? <NavLink to="/app">Projects</NavLink> : <ProfileSwitcher currentProf={prof} />)}
        {prof && !watching && <div className="app-links">
          {personal && <NavLink to={`/${prof}/settings`}>Provider settings</NavLink>}
          {prof && !personal && <NavLink to={`/${prof}`} end>Profile</NavLink>}
          {prof && !personal && (
            <>
              <NavLink to={`/${prof}/generate`}>
                Quick Generate
              </NavLink>
              <NavLink to={`/${prof}/settings`}>
                Settings
              </NavLink>
            </>
          )}
          <NavLink to={`/${prof}/analytics`}>Analytics</NavLink>
          {prof && slug && (
            <>
              <NavLink to={`/${prof}/p/${slug}`} end>
                Create
              </NavLink>
              <NavLink to={`/${prof}/p/${slug}/history`}>History</NavLink>
            </>
          )}
        </div>}
        {user && (
          <button
            onClick={logout}
            className="ghost account-exit" aria-label="Sign out" title="Sign out"
          >
            <span>{user.name || user.email}</span><span className="exit-label">Sign out</span><Icon name="exit" />
          </button>
        )}
      </nav>
    </header>
  );
}

function WithBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <TopBar />
      {children}
      <Toaster />
    </div>
  );
}

function AuthRoute({ children, profileOnly }: { children: React.ReactNode; profileOnly?: boolean }) {
  const { prof } = useParams();
  if (profileOnly && prof?.startsWith("_personal-")) {
    return <Navigate to="/app" replace />;
  }
  return (
    <RequireAuth>
      <WithBar>{children}</WithBar>
    </RequireAuth>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<AuthRoute><ProfileList /></AuthRoute>} />
      <Route path="/app" element={<AuthRoute><ProfileList /></AuthRoute>} />
      <Route path="/operator" element={<AuthRoute><Operator /></AuthRoute>} />
      <Route path="/:prof" element={<AuthRoute profileOnly><ProjectList /></AuthRoute>} />
      <Route path="/:prof/generate" element={<AuthRoute profileOnly><QuickGenerate /></AuthRoute>} />
      <Route path="/:prof/settings" element={<AuthRoute><Settings /></AuthRoute>} />
      <Route path="/:prof/analytics" element={<AuthRoute><Analytics /></AuthRoute>} />
      <Route path="/:prof/p/:slug" element={<AuthRoute><ProjectBoard /></AuthRoute>} />
      <Route path={guidePath} element={<AuthRoute><ProjectGuide /></AuthRoute>} />
      <Route path="/:prof/p/:slug/scenes/:sid/takes" element={<AuthRoute><TakeCompare /></AuthRoute>} />
      <Route path="/:prof/p/:slug/history" element={<AuthRoute><HistoryView /></AuthRoute>} />
    </Routes>
  );
}
