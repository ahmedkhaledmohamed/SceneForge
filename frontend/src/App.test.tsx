import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, test, vi } from "vitest";
import App from "./App";

vi.mock("./AuthProvider", () => ({
  useAuth: () => ({ user: { name: "Creator" }, loading: false, preferences: {} }),
}));

test("renders the profile list shell", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    new Response(JSON.stringify(url.endsWith("/dashboard")
      ? { profiles: 0, projects: 0, total_spend_usd: 0, recent_projects: [] }
      : []), {
      headers: { "content-type": "application/json" },
    }),
  ));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("heading", { name: "Profiles" })).toBeTruthy();
});
