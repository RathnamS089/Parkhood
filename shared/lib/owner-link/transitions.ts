/**
 * What an owner's action does to a driver's booking. On a request-to-book
 * space "approve" books it and "reject" frees the time. Nothing is paid in
 * the app: once the driver has arrived the owner marks the cash received, or
 * reports that it wasn't (docs/cash-payments.md). The link store applies
 * it to its copy straight away (so the owner sees the result), and the driver
 * app applies the same rule to the real booking when it next syncs, so both
 * sides always agree. An action that no longer fits the booking (the driver
 * cancelled first, say) does nothing on either side.
 */
import type { BookingStatus, CashStatus } from "@shared/driver/types";
import type { OwnerAction } from "./types";

export interface ActionTarget {
  status: BookingStatus;
  checked_in_at: string | null;
  checked_out_at: string | null;
  /** pending_approval: when the owner must answer by. */
  hold_expires_at?: string | null;
  /** Cash on arrival. Older bookings don't have it: read as "due". */
  cash_status?: CashStatus;
  cash_received_at?: string | null;
  cash_reported_at?: string | null;
}

const FROM: Record<OwnerAction, BookingStatus[]> = {
  approve: ["pending_approval"],
  reject: ["pending_approval"],
  check_in: ["confirmed"],
  depart: ["active"],
  cancel: ["pending_approval", "confirmed"],
  // Cash changes hands once the driver has arrived.
  cash_received: ["active", "completed"],
  cash_not_received: ["active", "completed"],
};

export function canApply(b: Pick<ActionTarget, "status" | "cash_status">, action: OwnerAction) {
  if (!FROM[action].includes(b.status)) return false;
  const cash = b.cash_status ?? "due";
  // Received is final; "not received" can still turn into received (the driver paid later).
  if (action === "cash_received") return cash === "due" || cash === "not_received";
  if (action === "cash_not_received") return cash === "due";
  return true;
}

/** Applies the action in place. Returns false (and changes nothing) when it doesn't fit any more. */
export function applyOwnerAction(b: ActionTarget, action: OwnerAction, at: string): boolean {
  if (!canApply(b, action)) return false;
  switch (action) {
    case "approve":
      b.status = "confirmed";
      b.hold_expires_at = null;
      break;
    case "reject":
      b.status = "cancelled";
      b.hold_expires_at = null;
      b.cash_status = "none";
      break;
    case "check_in":
      b.status = "active";
      b.checked_in_at = at;
      break;
    case "depart":
      b.status = "completed";
      b.checked_out_at = at;
      break;
    case "cancel":
      b.status = "cancelled";
      b.cash_status = "none";
      break;
    case "cash_received":
      b.cash_status = "received";
      b.cash_received_at = at;
      break;
    case "cash_not_received":
      b.cash_status = "not_received";
      b.cash_reported_at = at;
      break;
  }
  return true;
}

/** Host workspace vehicle names. */
export const OWNER_VEHICLE: Record<string, string> = {
  two_wheeler: "Motorcycle", hatchback: "Hatchback", sedan: "Sedan", suv: "SUV", other: "SUV",
};
