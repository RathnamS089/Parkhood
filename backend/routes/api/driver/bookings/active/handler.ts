import { activeBooking } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, ok } from "@backend/lib/payments/route-helpers";

/** The parking session in progress, else the next confirmed booking, else null. */
export async function GET(req: Request) {
  const ctx = await backendContext(req, { needRazorpay: false, limit: 120 });
  if (!ctx.ok) return ctx.response;
  try {
    return ok(await activeBooking(bookingDeps(ctx), ctx.user.id));
  } catch (e) {
    return bookingErrorResponse(e, "active");
  }
}
