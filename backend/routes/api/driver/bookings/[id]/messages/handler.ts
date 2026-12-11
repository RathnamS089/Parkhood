import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { messageOwner } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({ message: z.string().trim().min(1).max(500) });

/** Message the owner; it reaches them as a notification in their app. */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/messages">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 10 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await messageOwner(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id, message: body.data.message }));
  } catch (e) {
    return bookingErrorResponse(e, "message");
  }
}
