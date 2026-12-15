import { z } from "zod";
import { expireRequests } from "@backend/lib/owner/flow";
import { backendContext, errorResponse, fail, loadDriverBooking, ok } from "@backend/lib/server-db";

/**
 * One of the caller's bookings, in the driver app's Booking shape. The app
 * polls this while a request waits for the owner, so the answer (or the
 * expiry, applied here) shows up within seconds.
 */
export async function GET(req: Request, rc: RouteContext<"/api/driver/bookings/[id]">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { limit: 120 });
  if (!ctx.ok) return ctx.response;
  try {
    await expireRequests(ctx, { driverId: ctx.user.id });
    const booking = await loadDriverBooking(ctx.db, id, ctx.user.id);
    return booking ? ok(booking) : fail(404, "Booking not found.", "not_found");
  } catch (e) {
    return errorResponse(e, "get booking");
  }
}
