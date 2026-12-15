/**
 * What an owner's action does to a driver's booking. On a request-to-book
 * space the driver pays first, so "approve" books it and "reject" refunds it
 * in full (docs/owner-answer-and-payouts.md). The link store applies
 * it to its copy straight away (so the owner sees the result), and the driver
 * app applies the same rule to the real booking when it next syncs, so both
 * sides always agree. An action that no longer fits the booking (the driver
 * cancelled first, say) does nothing on either side.
 */
import type { BookingStatus, PaymentStatus } from "@shared/driver/types";
import { hostPayout } from "@shared/lib/commission";
import type { OwnerAction } from "./types";

export interface ActionTarget {
  status: BookingStatus;
  payment_status: PaymentStatus;
  checked_in_at: string | null;
  checked_out_at: string | null;
  refund_paise: number;
  total_paise: number;
  /** pending_approval: when the owner must answer by. */
  hold_expires_at?: string | null;
}

const FROM: Record<OwnerAction, BookingStatus[]> = {
  approve: ["pending_approval"],
  reject: ["pending_approval"],
  check_in: ["confirmed"],
  depart: ["active"],
  cancel: ["pending_approval", "payment_pending", "confirmed"],
};

export function canApply(b: Pick<ActionTarget, "status" | "payment_status">, action: OwnerAction) {
  if (!FROM[action].includes(b.status)) return false;
  return action !== "check_in" || b.payment_status === "captured";
}

/** Applies the action in place. Returns false (and changes nothing) when it doesn't fit any more. */
export function applyOwnerAction(b: ActionTarget, action: OwnerAction, at: string): boolean {
  if (!canApply(b, action)) return false;
  switch (action) {
    case "approve":
      // Pay first: a paid request is booked. A request from before pay-first
      // (unpaid) goes on to a payment hold, as it used to.
      b.status = b.payment_status === "captured" ? "confirmed" : "payment_pending";
      b.hold_expires_at = null;
      break;
    case "reject":
      // A paid request comes back in full, fees included.
      if (b.payment_status === "captured") {
        b.refund_paise = b.total_paise;
        b.payment_status = "refunded";
      }
      b.status = "cancelled";
      b.hold_expires_at = null;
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
      // The owner cancelled, so a paid booking is refunded in full, fees included.
      if (b.payment_status === "captured") {
        b.refund_paise = b.total_paise;
        b.payment_status = "refunded";
      }
      b.status = "cancelled";
      break;
  }
  return true;
}

/** The host workspace tracks payment as unpaid, paid, refund_pending or refunded. */
export function ownerPaymentStatus(p: PaymentStatus): "unpaid" | "paid" | "refund_pending" | "refunded" {
  if (p === "captured") return "paid";
  if (p === "refund_pending") return "refund_pending";
  if (p === "refunded" || p === "partially_refunded") return "refunded";
  return "unpaid";
}

/** Host workspace vehicle names. */
export const OWNER_VEHICLE: Record<string, string> = {
  two_wheeler: "Motorcycle", hatchback: "Hatchback", sedan: "Sedan", suv: "SUV", other: "SUV",
};

/** What the owner earns from a driver's parking fee: ParkFee's one commission rule (shared/lib/commission.ts). */
export const ownerPayout = (parkingFeePaise: number) => hostPayout(parkingFeePaise);
