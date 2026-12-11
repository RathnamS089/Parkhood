import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { createDemoOrder } from "@backend/lib/payments/demo";
import { demoContext } from "@backend/lib/payments/demo-route";
import { errorResponse, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  amount_paise: z.number().int(),
  purpose: z.enum(["booking", "extension"]),
  booking_reference: z.string().max(40),
});

/** Demo app only (rzp_test_ keys): a Razorpay test order for a browser-side demo booking. */
export async function POST(req: Request) {
  const ctx = demoContext(req);
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    const o = await createDemoOrder(ctx.rzp, { amountPaise: body.data.amount_paise, purpose: body.data.purpose, reference: body.data.booking_reference });
    return ok({ ...o, key_id: ctx.cfg.keyId });
  } catch (e) {
    return errorResponse(e, "demo order");
  }
}
