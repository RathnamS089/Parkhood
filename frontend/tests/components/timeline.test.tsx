// @vitest-environment jsdom
import "./setup";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Timeline } from "@/components/driver/timeline";
import { tapSlot, type Selection } from "@/driver/lib/slots";
import type { Slot } from "@shared/driver/types";

const base = Date.parse("2027-01-11T10:00:00+05:30");
const slots: Slot[] = (["available", "available", "available", "booked", "unavailable"] as const).map((state, i) => ({
  state, starts_at: new Date(base + i * 1_800_000).toISOString(), ends_at: new Date(base + (i + 1) * 1_800_000).toISOString(),
}));

function Harness() {
  const [sel, setSel] = useState<Selection | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (<>
    <Timeline slots={slots} selection={sel} onTap={(i) => { const r = tapSlot(slots, sel, i); setSel(r.selection); setErr(r.error); }} />
    <p role="status">{err}</p>
  </>);
}

describe("<Timeline>", () => {
  it("labels each slot by time and state, and selects a continuous range", async () => {
    render(<Harness />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(5);
    expect(buttons[0]).toHaveAccessibleName(/10:00 AM to 10:30 AM, Available/);
    expect(buttons[3]).toHaveAttribute("data-state", "booked");
    await userEvent.click(buttons[0]);
    await userEvent.click(buttons[2]);
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(3);
  });
  it("explains why a booked slot can't be picked", async () => {
    render(<Harness />);
    await userEvent.click(screen.getAllByRole("button")[3]);
    expect(screen.getByRole("status")).toHaveTextContent("already booked");
  });
});
