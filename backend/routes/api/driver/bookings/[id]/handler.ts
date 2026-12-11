import { z } from "zod";
import { backendContext, errorResponse, fail, loadDriverBooking, ok } from "@backend/lib/payments/route-helpers";

/** One of the caller's bookings, in the driver app's Booking shape. */
export async function GET(req: Request, rc: RouteContext<"/api/driver/bookings/[id]">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 120 });
  if (!ctx.ok) return ctx.response;
  try {
    const booking = await loadDriverBooking(ctx.db, id, ctx.user.id, ctx.cfg.keyId);
    return booking ? ok(booking) : fail(404, "Booking not found.", "not_found");
  } catch (e) {
    return errorResponse(e, "get booking");
  }
}
