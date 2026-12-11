import type { LiveSlotState } from "@shared/lib/rush/types";
import type { Slot } from "@shared/driver/types";

export type SlotView = Slot["state"] | "selected";

export interface Selection { start: number; end: number } // inclusive slot indices

/** First non-available slot index inside [a, b], or -1 when the whole range is free. */
export function firstBlocked(slots: Slot[], a: number, b: number) {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  for (let i = lo; i <= hi; i++) if (slots[i]?.state !== "available") return i;
  return -1;
}

/**
 * Tap-to-select on the timeline: the first tap picks one slot, the second tap
 * extends to a continuous range. A range that crosses a booked or unavailable
 * slot is refused with a reason instead of being silently trimmed.
 */
export function tapSlot(slots: Slot[], current: Selection | null, idx: number): { selection: Selection | null; error: string | null } {
  const slot = slots[idx];
  if (!slot) return { selection: current, error: null };
  if (slot.state === "booked") return { selection: current, error: "That slot is already booked." };
  if (slot.state === "held") return { selection: current, error: "Someone is paying for that time right now. It comes back if they don't finish." };
  if (slot.state === "unavailable") return { selection: current, error: "The space isn't available then." };
  if (!current || current.start !== current.end) return { selection: { start: idx, end: idx }, error: null };
  if (idx === current.start) return { selection: null, error: null };
  const a = Math.min(current.start, idx), b = Math.max(current.start, idx);
  const blocked = firstBlocked(slots, a, b);
  if (blocked !== -1) {
    return { selection: current, error: blockedReason(slots[blocked].state, "Your time can't run through someone else's booking.", "Your time can't run through hours when the space is closed.") };
  }
  return { selection: { start: a, end: b }, error: null };
}

export function selectionTimes(slots: Slot[], sel: Selection) {
  return { starts_at: slots[sel.start].starts_at, ends_at: slots[sel.end].ends_at };
}

/** Index of the slot starting at the instant, or -1. */
export function slotIndexAt(slots: Slot[], iso: string) {
  const t = Date.parse(iso);
  return slots.findIndex((s) => Date.parse(s.starts_at) === t);
}
/** Index of the slot ending at the instant, or -1. */
export function slotIndexEndingAt(slots: Slot[], iso: string) {
  const t = Date.parse(iso);
  return slots.findIndex((s) => Date.parse(s.ends_at) === t);
}

/** Validate a start/end picked with the time selectors. */
export function selectionFromTimes(slots: Slot[], startsAt: string, endsAt: string, limits: { min: number; max: number }, slotMinutes: number):
  { selection: Selection | null; error: string | null } {
  const a = slotIndexAt(slots, startsAt), b = slotIndexEndingAt(slots, endsAt);
  if (a === -1 || b === -1) return { selection: null, error: "Pick times on this day." };
  if (b < a) return { selection: null, error: "Departure must be after arrival." };
  const minutes = (b - a + 1) * slotMinutes;
  if (minutes < limits.min) return { selection: null, error: `Minimum stay is ${limits.min / 60} h.` };
  if (minutes > limits.max) return { selection: null, error: `Maximum stay is ${limits.max / 60} h.` };
  const blocked = firstBlocked(slots, a, b);
  if (blocked !== -1) return { selection: null, error: blockedReason(slots[blocked].state, "Part of that time is already booked.", "The space is closed for part of that time.") };
  return { selection: { start: a, end: b }, error: null };
}

export function viewState(slots: Slot[], sel: Selection | null, i: number): SlotView {
  if (sel && i >= sel.start && i <= sel.end) return "selected";
  return slots[i].state;
}

function blockedReason(state: Slot["state"], booked: string, closed: string) {
  return state === "held" ? "Someone is paying for part of that time right now." : state === "booked" ? booked : closed;
}

/**
 * Overlay live holds and bookings from the rush line on the day's slots.
 * Closed time stays closed; the driver's own hold (`mine`) is left as it was.
 */
export function mergeLive(slots: Slot[], live: LiveSlotState[] | null | undefined, mine: number[] = []): Slot[] {
  if (!live) return slots;
  const own = new Set(mine);
  return slots.map((s, i) => {
    const l = live[i];
    if (!l || l === "free" || own.has(i) || s.state === "unavailable") return s;
    if (l === "booked") return s.state === "booked" ? s : { ...s, state: "booked" };
    return s.state === "available" ? { ...s, state: "held" } : s;
  });
}
