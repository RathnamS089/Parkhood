import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { releaseHold } from "@backend/lib/bookings/flow";
import { cancelBooking } from "@backend/lib/payments/flow";
import { backendContext, errorResponse, fail, loadDriverBooking, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({ reason: z.string().max(500).default("") });

/**
 * Driver cancellation. An unpaid instant-book hold is handed straight back
 * (booking_hold_release), so a driver who changes the time keeps their turn
 * in the rush line. Otherwise the database applies the booking's
 * cancellation policy and opens the refund; the refund is then sent to
 * Razorpay (retried by /api/cron/payments if Razorpay can't be reached now).
 */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/cancel">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 10 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    const before = await loadDriverBooking(ctx.db, id, ctx.user.id, ctx.cfg.keyId);
    if (!before) return fail(404, "Booking not found.", "not_found");
    const released = before.status === "payment_pending" && await releaseHold(ctx.db, { driverId: ctx.user.id, bookingId: id });
    if (!released) await cancelBooking({ db: ctx.db, rzp: ctx.rzp }, { driverId: ctx.user.id, bookingId: id, reason: body.data.reason });
    const booking = await loadDriverBooking(ctx.db, id, ctx.user.id, ctx.cfg.keyId);
    if (!booking) return fail(404, "Booking not found.", "not_found");
    return ok(booking);
  } catch (e) {
    return errorResponse(e, "cancel");
  }
}
