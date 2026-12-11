import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { createBookingOrder } from "@backend/lib/payments/flow";
import { backendContext, errorResponse, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  booking_id: z.uuid(),
  purpose: z.enum(["booking", "extension"]).default("booking"),
  extension_ends_at: z.iso.datetime({ offset: true }).optional().nullable(),
});

/** Creates (or reuses) a Razorpay order for the booking's stored total. */
export async function POST(req: Request) {
  const ctx = await backendContext(req, { needRazorpay: true, limit: 20 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    const order = await createBookingOrder({ db: ctx.db, rzp: ctx.rzp! }, {
      driverId: ctx.user.id, bookingId: body.data.booking_id, purpose: body.data.purpose, extensionEndsAt: body.data.extension_ends_at,
    });
    return ok(order);
  } catch (e) {
    return errorResponse(e, "create order");
  }
}
