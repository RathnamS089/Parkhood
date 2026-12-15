/**
 * Cash on arrival: nothing is paid in ParkFee. The driver hands the owner the
 * amount in cash at the space and the owner marks it received
 * (docs/cash-payments.md). Copy for the booking screens.
 */
import type { Booking, CashStatus } from "@shared/driver/types";
import { formatINR } from "./money";

/** What the driver still has to hand over, or has handed over. */
export const cashAmount = (b: Pick<Booking, "cash">) => b.cash.amount_paise;

export const CASH_LABEL: Record<CashStatus, string> = {
  due: "Pay in cash on arrival",
  received: "Cash received by the owner",
  not_received: "Owner says cash not received",
  none: "Nothing to pay",
};

/** One line for cards and lists: "₹120 cash to Ravi on arrival", "₹120 paid in cash". */
export function cashSummary(b: Pick<Booking, "cash" | "owner" | "status" | "checked_in_at">) {
  const amount = formatINR(b.cash.amount_paise);
  switch (b.cash.status) {
    case "received": return `${amount} paid in cash`;
    case "not_received": return `${amount} cash: ${b.owner.first_name} says it wasn't received`;
    case "none": return "Nothing to pay";
    default: return b.checked_in_at ? `Pay ${b.owner.first_name} ${amount} in cash now` : `${amount} cash to ${b.owner.first_name} on arrival`;
  }
}
