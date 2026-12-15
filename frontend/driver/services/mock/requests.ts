/**
 * MOCK: request-to-book spaces. The booking waits for the owner
 * (pending_approval) until answerBy(): RULES.ownerAnswerMinutes after the
 * request, never past the start. The owner accepts (confirmed) or declines
 * (cancelled); no answer in time means expired. Nothing was paid, so nothing
 * is refunded: the time is simply free again. Same rules as the shared
 * backend (migration 000018).
 */
import { RULES } from "@shared/driver/config";
import { findListing } from "./engine";
import { notify, setRequestsHook, type MockBooking, type MockState } from "./store";

/** When the owner has to answer a request made at `now`. */
export const answerBy = (now: number, startsAt: string) => new Date(Math.min(now + RULES.ownerAnswerMinutes * 60_000, Date.parse(startsAt))).toISOString();

/** The owner declined, or nobody answered in time. Frees the time. */
export function closeRequest(s: MockState, b: MockBooking, why: "declined" | "expired", now: number) {
  if (b.status !== "pending_approval") return false;
  b.status = why === "declined" ? "cancelled" : "expired";
  b.cancelled_by = why === "declined" ? "owner" : null;
  b.hold_expires_at = null;
  b.cash_status = "none";
  const owner = findListing(b.listing_id)?.owner.first_name ?? "The owner";
  notify(s, b.driver_id, {
    kind: "booking",
    title: why === "declined" ? `${owner} declined your request` : `No answer from ${owner}`,
    body: why === "declined" ? `${owner} can't host you at that time. You haven't paid anything.` : `${owner} didn't answer in time, so the request lapsed. You haven't paid anything.`,
    href: `/bookings/${b.id}`,
  });
  void now;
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
