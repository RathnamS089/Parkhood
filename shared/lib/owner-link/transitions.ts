/**
 * What an owner's action does to a driver's booking. The link store applies
 * it to its copy straight away (so the owner sees the result), and the driver
 * app applies the same rule to the real booking when it next syncs, so both
 * sides always agree. An action that no longer fits the booking (the driver
 * cancelled first, say) does nothing on either side.
 */
import type { BookingStatus, PaymentStatus } from "@shared/driver/types";
import type { OwnerAction } from "./types";

export interface ActionTarget {
  status: BookingStatus;
  payment_status: PaymentStatus;
  checked_in_at: string | null;
  checked_out_at: string | null;
  refund_paise: number;
  total_paise: number;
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
      b.status = "payment_pending";
      break;
    case "reject":
      b.status = "cancelled";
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

/** The owner app tracks payment as unpaid, paid, refund_pending or refunded. */
export function ownerPaymentStatus(p: PaymentStatus): "unpaid" | "paid" | "refund_pending" | "refunded" {
  if (p === "captured") return "paid";
  if (p === "refund_pending") return "refund_pending";
  if (p === "refunded" || p === "partially_refunded") return "refunded";
  return "unpaid";
}

/** Owner app vehicle names. */
export const OWNER_VEHICLE: Record<string, string> = {
  two_wheeler: "Motorcycle", hatchback: "Hatchback", sedan: "Sedan", suv: "SUV", other: "SUV",
};

/** The owner app's own rule: 10% commission on the parking fee (apps/parkfee-owner/lib/owner/services.ts). */
export const OWNER_COMMISSION_BPS = 1000;
export const ownerPayout = (parkingFeePaise: number) => parkingFeePaise - Math.round((parkingFeePaise * OWNER_COMMISSION_BPS) / 10_000);
