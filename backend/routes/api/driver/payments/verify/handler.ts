import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { keySecret } from "@backend/lib/payments/config";
import { verifyCheckout } from "@backend/lib/payments/flow";
import { backendContext, errorResponse, fail, loadDriverBooking, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  order_id: z.string().min(1).max(64),
  provider: z.literal("razorpay"),
  razorpay_payment_id: z.string().min(1).max(64),
  razorpay_order_id: z.string().max(64).optional(),
  razorpay_signature: z.string().min(1).max(256),
});

/**
 * Checkout's success handler lands here. The booking is confirmed only after
 * the signature checks out and Razorpay's own record says the money was
 * captured. The webhook does the same work if this request never arrives.
 */
export async function POST(req: Request) {
  const ctx = await backendContext(req, { needRazorpay: true, limit: 20 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    const { result, bookingId } = await verifyCheckout({ db: ctx.db, rzp: ctx.rzp!, keySecret: keySecret() }, {
      driverId: ctx.user.id, orderId: body.data.order_id, paymentId: body.data.razorpay_payment_id,
      signature: body.data.razorpay_signature, echoedOrderId: body.data.razorpay_order_id,
    });
    const booking = await loadDriverBooking(ctx.db, bookingId, ctx.user.id, ctx.cfg.keyId);
    if (!booking) return fail(404, "Booking not found.", "not_found");
    return ok({ result, booking });
  } catch (e) {
    return errorResponse(e, "verify");
  }
}
