import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { checkIn } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/payments/route-helpers";

// arrival_photo is in the contract but not stored yet (Phase 5).
const schema = z.object({ method: z.enum(["otp", "qr", "self"]), arrival_photo: z.string().max(500).nullable().optional() });

/** Check in: confirmed bookings only, from 30 minutes before the start until 10 minutes after it. */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/check-in">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 20 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await checkIn(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id, method: body.data.method }));
  } catch (e) {
    return bookingErrorResponse(e, "check-in");
  }
}
