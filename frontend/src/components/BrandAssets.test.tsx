import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "../api";
import type { Asset } from "../types";
import BrandAssets from "./BrandAssets";

vi.mock("./toast", () => ({ toastOk: vi.fn() }));

const asset = (id: string, label: string, role: string, tags: string[] = []): Asset => ({
  id, label, role, tags, file: "assets/" + id + ".png", url: "", created_at: "2027-01-01", projects_used: [],
});
const logo = asset("logo", "Primary logo", "logo", ["identity"]);
const product = asset("product", "Product front", "prop", ["spring"]);
const venue = asset("venue", "Venue image", "background", ["location"]);

function show(prof: string, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(<QueryClientProvider client={client}><BrandAssets prof={prof} name={prof} /></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("brand assets are profile scoped; search and collection use the shared visual library", async () => {
  const list = vi.spyOn(api, "assets").mockImplementation(async prof => prof === "client-a" ? [logo, product] : [venue]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const first = show("client-a", client);
  expect(await screen.findByText("Primary logo")).toBeTruthy();
  expect(screen.getByText("Product front")).toBeTruthy();
  expect(screen.getByAltText("Primary logo").getAttribute("src")).toContain("/profiles/client-a/");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "logo" } });
  expect(screen.queryByText("Product front")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("Brand asset collection"), { target: { value: "spring" } });
  expect(screen.queryByText("Primary logo")).toBeNull();
  expect(screen.getByText("Product front")).toBeTruthy();
  first.unmount();
  show("client-b", client);
  expect(await screen.findByText("Venue image")).toBeTruthy();
  expect(screen.queryByText("Primary logo")).toBeNull();
  expect(list).toHaveBeenCalledWith("client-a");
  expect(list).toHaveBeenCalledWith("client-b");
});

test("upload targets existing profile asset endpoint and refreshes the shared cache", async () => {
  const list = vi.spyOn(api, "assets").mockResolvedValueOnce([]).mockResolvedValue([logo]);
  const send = vi.spyOn(api, "addAsset").mockResolvedValue(logo);
  show("client-a");
  await screen.findByText("No brand assets yet.");
  const body = new FormData();
  body.set("label", " Primary logo ");
  body.set("role", "logo");
  body.set("tags", "identity");
  body.set("file", new File(["fixture"], "logo.png", { type: "image/png" }));
  // Supply a synthetic form payload; server-side tests own actual media validation.
  vi.spyOn(globalThis, "FormData").mockImplementation(() => body);
  fireEvent.submit(screen.getByRole("button", { name: "Save brand asset" }).closest("form")!);
  await waitFor(() => expect(send).toHaveBeenCalledWith("client-a", body));
  expect(body.get("label")).toBe("Primary logo");
  expect(body.get("role")).toBe("logo");
  expect(await screen.findByText("Primary logo")).toBeTruthy();
  expect(list).toHaveBeenCalledTimes(2);
});
