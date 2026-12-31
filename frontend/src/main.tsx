import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import AuthProvider from "./AuthProvider";
import HarbourDemo from "./pages/HarbourDemo";
import CreditLab from "./pages/CreditLab";
import App from "./App";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      throwOnError: false,
    },
    mutations: { throwOnError: false },
  },
});

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 40, maxWidth: 600 }}>
          <h1>Amesroom Studio</h1>
          <div className="card" style={{ borderColor: "var(--danger)" }}>
            <b>Amesroom couldn’t display this page.</b>
            <p className="muted">{this.state.error.message}</p>
            <button onClick={() => { this.setState({ error: null }); window.location.reload(); }}>
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route path="/credit-lab" element={<CreditLab />} />
            <Route path="/demo" element={<HarbourDemo />} />
            <Route path="/demo/:prof" element={<HarbourDemo />} />
            <Route path="/demo/:prof/p/:slug/*" element={<HarbourDemo />} />
            <Route path="*" element={<AuthProvider><App /></AuthProvider>} />
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
