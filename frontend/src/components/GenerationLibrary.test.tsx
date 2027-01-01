import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, type LibraryItem } from "../api";
import type { Project } from "../types";
import GenerationLibrary from "./GenerationLibrary";

const project = { profile: "agency", slug: "bottle", name: "Bottle ad" } as Project;
const row = (id: string, overrides: Partial<LibraryItem> = {}): LibraryItem => ({
  id, file: "clips/" + id + ".mp4", title: id, project: "bottle", project_name: "Bottle ad",
  kind: "clip", source: "", shot: "", scene: "", character: "", style: "",
  favorite: false, model: "fake", prompt: "", created: "2027-01-01T00:00:00Z",
  status: "completed", available: true, ...overrides,
});
const fixtures = [
  row("take-a"), row("take-b"),
  row("foreign-take", { project: "other", project_name: "Other ad" }),
  row("still-frame", { kind: "image", file: "images/still.png" }),
  row("missing-take", { available: false }),
];
const show = (exportProject: boolean) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <GenerationLibrary project={project} locked={false} refresh={async () => {}} close={() => {}} exportProject={exportProject} />
  </QueryClientProvider>,
);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("editor export scopes clips to this project and sends reviewed order", async () => {
  vi.spyOn(api, "library").mockResolvedValue(fixtures);
  const download = vi.spyOn(api, "originals").mockResolvedValue(undefined);
  show(true);
  expect(await screen.findByText("take-a")).toBeTruthy();
  expect(screen.getByRole("dialog", { name: "Export project clips" })).toBeTruthy();
  expect(screen.queryByText("foreign-take")).toBeNull();
  expect(screen.queryByText("still-frame")).toBeNull();
  const add = screen.getAllByRole("button", { name: "Add to download" }) as HTMLButtonElement[];
  expect(add).toHaveLength(3);
  expect(add[2].disabled).toBe(true);
  fireEvent.click(add[0]);
  fireEvent.click(add[1]);
  fireEvent.click(screen.getByRole("button", { name: "Review 2 clips" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Earlier" })[1]);
  const zip = screen.getByRole("button", { name: "Download ZIP" }) as HTMLButtonElement;
  await waitFor(() => expect(zip.disabled).toBe(false));
  fireEvent.click(zip);
  await waitFor(() => expect(download).toHaveBeenCalledWith("agency", ["take-b", "take-a"]));
});

test("editor export blocks a selected clip that disappears during review", async () => {
  const library = vi.spyOn(api, "library").mockResolvedValueOnce(fixtures)
    .mockResolvedValue(fixtures.filter(r => r.id !== "take-a"));
  const download = vi.spyOn(api, "originals").mockResolvedValue(undefined);
  show(true);
  await screen.findByText("take-a");
  fireEvent.click(screen.getAllByRole("button", { name: "Add to download" })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Review 1 clips" }));
  await screen.findByText("Missing or changed. Remove this clip to continue.");
  expect((screen.getByRole("button", { name: "Download ZIP" }) as HTMLButtonElement).disabled).toBe(true);
  expect(library).toHaveBeenCalledTimes(2);
  expect(download).not.toHaveBeenCalled();
});

test("ordinary library retains cross-project clips and images", async () => {
  vi.spyOn(api, "library").mockResolvedValue(fixtures);
  show(false);
  expect(await screen.findByText("foreign-take")).toBeTruthy();
  expect(screen.getByText("still-frame")).toBeTruthy();
});
