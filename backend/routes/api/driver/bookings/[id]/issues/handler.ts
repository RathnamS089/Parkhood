import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { reportIssue } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  booking_id: z.uuid().optional(),
  category: z.enum(["access", "space_taken", "safety", "payment", "damage", "other"]),
  message: z.string().trim().min(10).max(1000),
});

/** Report a problem. It lands in the admin space's disputes queue and the owner is told. */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/issues">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 5 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  if (body.data.booking_id && body.data.booking_id !== id) return fail(422, "booking_id doesn't match the booking in the address.", "validation");
  try {
    return ok(await reportIssue(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id, category: body.data.category, message: body.data.message }), { status: 201 });
  } catch (e) {
    return bookingErrorResponse(e, "issue");
  }
}
