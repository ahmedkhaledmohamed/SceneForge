// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CreditLab from "./CreditLab";

afterEach(cleanup);
describe("credit lab screen", () => {
  it("shows quote and updates balance on a simulated click", () => {
    render(<CreditLab />);
    fireEvent.change(screen.getByLabelText("Model price scenario"), {target:{value:"1"}});
    expect(screen.getByText("39 credits")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Simulate generation"}));
    expect(screen.getByText("149",{exact:false,selector:".cl-balance"})).toBeTruthy();
    expect(screen.getByText("Success")).toBeTruthy();
  });
  it("retains timeout holds, refunds on confirmed failure, and resets on tier selection", () => {
    render(<CreditLab />);
    fireEvent.change(screen.getByLabelText("Mock provider outcome"), {target:{value:"timeout"}});
    fireEvent.click(screen.getByRole("button",{name:"Simulate generation"}));
    expect(screen.getByText("Pending receipt")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Confirm failure"}));
    expect(screen.getByText("0 · refunded")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:/Agency/}));
    expect(screen.getByText("No simulated generations yet.")).toBeTruthy();
  });
});
