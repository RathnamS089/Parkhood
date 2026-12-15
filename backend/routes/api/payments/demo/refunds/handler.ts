import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { refundDemoPayment } from "@backend/lib/payments/demo";
import { demoContext } from "@backend/lib/payments/demo-route";
import { errorResponse, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  payment_id: z.string().max(64),
  amount_paise: z.number().int().positive(),
  reason: z.enum(["cancellation", "late_payment", "admin_refund", "owner_declined"]),
});

/** Demo app only: refunds a Razorpay test payment when a demo booking is cancelled, the owner declines or doesn't answer a paid request, or an admin refunds it. */
export async function POST(req: Request) {
  const ctx = demoContext(req, 10);
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await refundDemoPayment(ctx.rzp, { paymentId: body.data.payment_id, amountPaise: body.data.amount_paise, reason: body.data.reason }));
  } catch (e) {
    return errorResponse(e, "demo refund");
  }
}
