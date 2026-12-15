import { z } from "zod";
import { checkInCredentialMatches } from "@backend/lib/bookings/access-codes";
import { serverEnv } from "@backend/lib/env.server";
import { answerRequest, cancelBooking, checkInBooking, departBooking, markCash, ownerBookings } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerFail, ownerOk } from "@backend/lib/owner/http";
import { limitReached, rateLimit } from "@backend/lib/rate-limit";

const credential = z.discriminatedUnion("method", [
  z.object({ method: z.literal("otp"), otp: z.string().trim().min(4).max(12) }),
  z.object({ method: z.literal("qr"), qr_payload: z.string().trim().min(10).max(2048) }),
]);

const schema = z.object({
  action: z.enum(["approve", "reject", "check_in", "depart", "approve_extension", "reject_extension", "cancel", "cash_received", "cash_not_received"]),
  reason: z.string().max(500).optional(),
  details: z.string().max(1000).optional(),
  credential: credential.optional(),
});

/** Wrong codes allowed per booking in 15 minutes, so a 6-digit code can't be guessed. */
const WRONG_CODES = 5;

/**
 * The owner acts on a booking on one of their spaces. Returns the booking as
 * the host workspace shows it.
 *   approve / reject   answer a request (nothing was paid either way)
 *   check_in           the driver is here: needs the code or QR from their booking;
 *                      the owner then collects the cash
 *   cash_received      the owner has the driver's cash (the driver sees it)
 *   cash_not_received  the driver didn't pay: a dispute for ParkFee support
 *   depart             the car has left (any overstay is added to the cash)
 *   cancel             cancel a confirmed booking (or decline a request)
 * Drivers pay the owner in cash on arrival (docs/cash-payments.md).
 * Extensions don't wait for the owner in shared mode: a driver extends when
 * the space is free and pays the extra in cash.
 */
export async function POST(req: Request, rc: RouteContext<"/api/owner/bookings/[id]/actions">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return ownerFail(req, 404, "This booking could not be found.", "not_found");
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Check what you entered and try again.", "validation");
  const { action, reason, details } = parsed.data;
  const why = [reason?.trim(), details?.trim()].filter(Boolean).join(": ") || null;
  try {
    switch (action) {
      case "approve":
      case "reject":
        return ownerOk(req, await answerRequest(ctx, { hostId: ctx.hostId, bookingId: id, accept: action === "approve", reason: why }));
      case "check_in": {
        const secret = serverEnv.ACCESS_TOKEN_SECRET;
        if (!secret) return ownerFail(req, 503, "Check-in codes aren't set up on ParkFee yet (ACCESS_TOKEN_SECRET).", "unavailable");
        const c = parsed.data.credential;
        if (!c) return ownerFail(req, 422, "Enter the driver's code or scan their QR code.", "validation");
        // Only the owner of this booking gets to try a code.
        if (!(await ownerBookings(ctx.db, ctx.hostId, id)).length) return ownerFail(req, 404, "This booking could not be found.", "not_found");
        const key = `owner-check-in-wrong:${id}`;
        if (limitReached(key, WRONG_CODES)) {
          return ownerFail(req, 429, "Too many wrong codes for this booking. Wait 15 minutes, or ask the driver to show their booking.", "rate_limited");
        }
        if (!checkInCredentialMatches(secret, id, c)) {
          rateLimit(key, WRONG_CODES, 15 * 60_000);
          return ownerFail(req, 422, c.method === "otp" ? "That code doesn't match this booking. Check it with the driver." : "That QR code isn't for this booking.", "credential");
        }
        return ownerOk(req, await checkInBooking(ctx.db, { hostId: ctx.hostId, bookingId: id, method: c.method }));
      }
      case "depart":
        return ownerOk(req, await departBooking(ctx.db, { hostId: ctx.hostId, bookingId: id }));
      case "cancel":
        if (!reason?.trim()) return ownerFail(req, 422, "Choose a cancellation reason.", "validation");
        return ownerOk(req, await cancelBooking(ctx, { hostId: ctx.hostId, bookingId: id, reason: why ?? reason }));
      case "cash_received":
      case "cash_not_received":
        return ownerOk(req, await markCash(ctx.db, { hostId: ctx.hostId, bookingId: id, received: action === "cash_received", note: why }));
      default:
        return ownerFail(req, 409, "There's no extension waiting for your answer. Drivers extend when your space is free and pay the extra in cash.", "no_extension");
    }
  } catch (e) {
    return ownerError(req, e, action);
  }
}
