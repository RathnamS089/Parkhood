/**
 * MOCK: request-to-book spaces, pay first. The driver pays straight away;
 * the booking then waits for the owner (pending_approval) until
 * answerBy(): RULES.ownerAnswerMinutes after payment, never past the start.
 * The owner accepts (confirmed) or declines (cancelled); no answer in time
 * means expired. A decline or no answer refunds everything the driver paid,
 * fees included. Same rules as the shared backend (migration 000016).
 */
import { RULES } from "@shared/driver/config";
import { findListing } from "./engine";
import { returnCash, voidCashback } from "./rewards";
import { notify, setRequestsHook, type MockBooking, type MockState } from "./store";
import { splitRefund } from "@/driver/lib/rewards";

/** When the owner has to answer a request paid at `now`. */
export const answerBy = (now: number, startsAt: string) => new Date(Math.min(now + RULES.ownerAnswerMinutes * 60_000, Date.parse(startsAt))).toISOString();

const rupees = (paise: number) => `₹${(paise / 100).toFixed(paise % 100 ? 2 : 0)}`;

/**
 * Side effects of refunding a paid booking in full, once refund_paise and
 * payment_status say so: ParkFee cash used comes back as cash, the cashback
 * card is void, and a Razorpay test payment is queued for a real test refund.
 * Returns what goes back to the card/UPI.
 */
export function settleFullRefund(s: MockState, b: MockBooking, now: number) {
  const split = splitRefund(b.refund_paise, b.total_paise, b.cashback_used_paise ?? 0);
  b.cashback_returned_paise = split.to_cash;
  returnCash(s, b, split.to_cash, now);
  voidCashback(s, b.id);
  if (b.payment?.provider === "razorpay" && b.payment.payment_id && split.to_payment > 0) {
    (s.demoRefunds ??= []).push({ booking_id: b.id, payment_id: b.payment.payment_id, amount_paise: split.to_payment });
  }
  return split.to_payment;
}

/** The owner declined, or nobody answered in time. Frees the time and refunds a paid request in full. */
export function closeRequest(s: MockState, b: MockBooking, why: "declined" | "expired", now: number) {
  if (b.status !== "pending_approval") return false;
  const paid = b.payment_status === "captured";
  b.status = why === "declined" ? "cancelled" : "expired";
  b.cancelled_by = why === "declined" ? "owner" : null;
  b.hold_expires_at = null;
  let back = 0;
  if (paid) {
    b.refund_paise = b.total_paise;
    b.payment_status = "refunded";
    back = settleFullRefund(s, b, now);
  }
  const owner = findListing(b.listing_id)?.owner.first_name ?? "The owner";
  const how = b.payment?.provider === "razorpay" ? "Razorpay test refund, no real money" : "mock, no money moved";
  const cash = b.cashback_returned_paise ? ` ${rupees(b.cashback_returned_paise)} went back to your ParkFee cash.` : "";
  notify(s, b.driver_id, {
    kind: "booking",
    title: why === "declined" ? `${owner} declined your request` : `No answer from ${owner}`,
    body: paid ? `Full refund of ${rupees(back)} (${how}).${cash}` : "Nothing was charged.",
    href: `/bookings/${b.id}`,
  });
  return true;
}

/** Runs with every sweep. */
export function sweepRequests(s: MockState, now: number) {
  for (const b of s.bookings) {
    if (b.status !== "pending_approval") continue;
    const deadline = Math.min(b.hold_expires_at ? Date.parse(b.hold_expires_at) : Infinity, Date.parse(b.starts_at));
    if (deadline <= now) closeRequest(s, b, "expired", now);
  }
}
setRequestsHook(sweepRequests);
