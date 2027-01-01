import { describe, expect, it } from "vitest";
import { buildChatContext } from "./chatContext";
import type { ProfileDoc } from "./types";

const profile = {
  name: "Test Brand",
  slug: "test-brand-private-slug",
  direction: { text: "Product on a clean background", mode: "extend", details: { audience: "Adults", tone: "Warm", unexpected: "PRIVATE_EXTRA" } },
  style: { anchor: "Soft natural light", suffix: "PRIVATE_SUFFIX" },
  defaults: { aspect: "9:16", image_model: "PRIVATE_MODEL" },
  seeds: [{ text: "PRIVATE_SEED" }],
  characters: [{ description: "PRIVATE_CHARACTER" }],
  visual_memory: [{ versions: [{ files: ["PRIVATE_FILE"] }] }],
  has_keys: true,
  private_key: "PRIVATE_SECRET",
} as unknown as ProfileDoc;

describe("buildChatContext", () => {
  it("includes saved creative direction and aspect, but excludes all other fields", () => {
    const output = buildChatContext(profile);
    for (const value of ["Test Brand", "Adults", "Warm", "Product on a clean background", "Soft natural light", "9:16"]) {
      expect(output).toContain(value);
    }
    expect(output).not.toContain("PRIVATE_");
    expect(output).not.toContain("test-brand-private-slug");
    expect(output).not.toContain("has_keys");
  });
  it("accepts profiles with no direction and escapes embedded newlines in data", () => {
    const output = buildChatContext({ ...profile, direction: undefined, name: "Line 1\n```\nLine 2" });
    const json = output.split("```json\n")[1].split("\n```")[0];
    expect(JSON.parse(json).profile).toBe("Line 1\n```\nLine 2");
    expect(JSON.parse(json).creative_direction.audience).toBe("");
  });
});
