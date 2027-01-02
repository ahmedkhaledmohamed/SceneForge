import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import { api } from "../api";
import type { ModelInfo } from "../types";
import { ModelPills } from "./ModelPills";
import { BetaMediaNotice } from "./GenerationReview";

const premium = "seedance-mini-720p";
const economy = "wan-2.2-5b-economy";
const model = (seconds: number, price: number): ModelInfo => ({
  kind: "video", backend: "wavespeed", default_seconds: seconds,
  price, estimates: { [seconds]: price }, aspect_ratios: ["9:16"], supports_i2v: true,
});
const normal = { [premium]: model(4, 0.384) };
const pilot = { ...normal, [economy]: model(5, 0.05) };

function show(child: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{child}</QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("normal catalog does not expose an unregistered Economy route", async () => {
  vi.spyOn(api, "models").mockResolvedValue(normal);
  const change = vi.fn();
  show(<ModelPills kind="video" value={premium} onChange={change} />);
  await screen.findByRole("option", { name: /Premium.*Seedance.*\$0\.384.*4s/ });
  expect(screen.queryByRole("option", { name: /Economy/ })).toBeNull();
  expect((screen.getByLabelText("video model") as HTMLSelectElement).value).toBe(premium);
  expect(change).not.toHaveBeenCalled();
});

test("pilot shows different native durations and changes model only on explicit selection", async () => {
  vi.spyOn(api, "models").mockResolvedValue(pilot);
  const change = vi.fn();
  show(<ModelPills kind="video" value={premium} duration={4} onChange={change} />);
  const option = await screen.findByRole("option", { name: /Economy.*Wan.*\$0\.05.*5s/ });
  expect((option as HTMLOptionElement).disabled).toBe(false);
  expect((screen.getByLabelText("video model") as HTMLSelectElement).value).toBe(premium);
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("video model"), { target: { value: economy } });
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith(economy);
});

test("a preview-blocked Economy listing cannot be selected", async () => {
  vi.spyOn(api, "models").mockResolvedValue({
    ...pilot, [economy]: { ...pilot[economy], preview_reason: "Pilot disabled" },
  });
  show(<ModelPills kind="video" value={premium} onChange={vi.fn()} />);
  const option = await screen.findByRole("option", { name: /Economy.*Preview only/ });
  expect((option as HTMLOptionElement).disabled).toBe(true);
});

test("Economy review discloses WaveSpeed even before the model catalog has loaded", () => {
  vi.spyOn(api, "models").mockResolvedValue({});
  show(<BetaMediaNotice models={[economy]} />);
  expect(screen.getByText(/WaveSpeed receives your prompt and starting image/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "WaveSpeed terms" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "OpenRouter terms" })).toBeNull();
});
