import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { keySecret } from "@backend/lib/payments/config";
import { verifyDemoPayment } from "@backend/lib/payments/demo";
import { demoContext } from "@backend/lib/payments/demo-route";
import { errorResponse, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  order_id: z.string().max(64),
  razorpay_payment_id: z.string().max(64),
  razorpay_signature: z.string().max(256),
});

/** Demo app only: checks Checkout's signature and that Razorpay captured the test payment. */
export async function POST(req: Request) {
  const ctx = demoContext(req);
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await verifyDemoPayment(ctx.rzp, keySecret(), { orderId: body.data.order_id, paymentId: body.data.razorpay_payment_id, signature: body.data.razorpay_signature }));
  } catch (e) {
    return errorResponse(e, "demo verify");
  }
}
