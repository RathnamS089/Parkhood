import { expireRequests, ownerBookings } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

/**
 * The signed-in owner's bookings, newest start first: paid requests waiting
 * for an answer (with answerBy), upcoming, past and cancelled. Requests that
 * ran out are expired and refunded first. Plates are masked.
 */
export async function GET(req: Request) {
  const ctx = await ownerContext(req, { limit: 120 });
  if (!ctx.ok) return ctx.response;
  try {
    await expireRequests(ctx, { hostId: ctx.hostId });
    return ownerOk(req, await ownerBookings(ctx.db, ctx.hostId));
  } catch (e) {
    return ownerError(req, e, "bookings");
  }
}
export const OPTIONS = ownerPreflight;
