import { describe, expect, it } from "vitest";
import { available, creditCost, exposure, initial, restriction, settle, spent, submit } from "./creditSimulation";

describe("offline credit lab", () => {
  it("rounds historical and stress quotes to whole credits", () => {
    expect([50000, 384000, 480000].map(creditCost)).toEqual([5,39,48]);
  });
  it("deducts the displayed quote", () => {
    const s = submit(initial(), 1, "success");
    expect(available(s)).toBe(149);
    expect(spent(s)).toBe(384000);
  });
  it("refunds credit but retains charged failure", () => {
    const s = submit(initial(), 0, "failed");
    expect(available(s)).toBe(188);
    expect(spent(s)).toBe(40000);
  });
  it("holds unresolved exposure and allows exactly one settlement", () => {
    const s = submit(initial(), 1, "timeout");
    expect(available(s)).toBe(149);
    expect(exposure(s)).toBe(384000);
    expect(spent(s)).toBe(0);
    const final = settle(s, 1, "failed");
    expect(available(final)).toBe(188);
    expect(settle(final, 1, "success")).toBe(final);
  });
  it("blocks insufficient credits", () => {
    const s = submit(initial(0), 2, "success");
    expect(restriction(s, 1)).toMatch(/not enough/i);
    expect(submit(s, 1, "success").jobs).toHaveLength(1);
  });
  it("records overage and pauses only its simulated provider", () => {
    const s = submit(initial(), 1, "overage");
    expect(available(s)).toBe(149);
    expect(spent(s)).toBe(394000);
    expect(restriction(s, 2)).toMatch(/paused/i);
    expect(restriction(s, 0)).toBe("");
  });
  it("blocks repeated charged failures at provider cap", () => {
    let s = initial(3);
    for (let i=0; i<500; i++) s=submit(s, 0, "failed");
    expect(available(s)).toBe(1200);
    expect(exposure(s)).toBeLessThanOrEqual(15000000);
    expect(restriction(s, 0)).toMatch(/provider cap/i);
  });
  it("enforces global cap across providers", () => {
    let s = initial(3);
    for (let i=0; i<350; i++) s=submit(s, 0, "failed");
    for (let i=0; i<50; i++) s=submit(s, 2, "failed");
    expect(available(s)).toBe(1200);
    expect(exposure(s)).toBeLessThanOrEqual(20000000);
    expect(restriction(s, 2)).toMatch(/global cap/i);
  });
  it("isolates reset scenarios", () => {
    const s=submit(initial(3), 0, "success");
    expect(available(s)).toBe(1195);
    expect(available(initial(0))).toBe(60);
  });
});
