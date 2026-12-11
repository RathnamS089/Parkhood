import { z } from "zod";
import { checkOut } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/payments/route-helpers";

/** Check out: ends the session and records any overstay (10-minute grace, then 1.5x per started 30 minutes). */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/check-out">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 20 });
  if (!ctx.ok) return ctx.response;
  try {
    return ok(await checkOut(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id }));
  } catch (e) {
    return bookingErrorResponse(e, "check-out");
  }
}
