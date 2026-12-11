import { z } from "zod";
import type { RefundResult } from "@shared/admin/types";
import { adminApi } from "@backend/lib/admin/auth";
import { adminError, bookingById, rpc, sendRefund } from "@backend/lib/admin/server";
import { parseJson, sameOrigin } from "@backend/lib/api";
import { fail, ok } from "@backend/lib/payments/route-helpers";

const Refund = z.object({
  booking_id: z.uuid(),
  amount_paise: z.number().int().min(100).max(10_000_000),
  reason: z.string().min(1).max(300),
});

/** Manual refund on a paid booking, outside a dispute. Admins only. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Cross-site request blocked");
  const a = await adminApi(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, Refund);
  if (!body.ok) return body.response;
  try {
    const r = await rpc<{ refund_id: string; amount_paise: number; provider_payment_id: string | null }>(a.supabase, "admin_refund", {
      p_booking: body.data.booking_id, p_amount_paise: body.data.amount_paise, p_reason: body.data.reason,
    });
    const sent_via = await sendRefund(r, "admin_refund");
    const booking = await bookingById(a.supabase, body.data.booking_id);
    if (!booking) return fail(404, "Booking not found", "not_found");
    const out: RefundResult = { booking, refund_paise: r.amount_paise, sent_via };
    return ok(out);
  } catch (e) {
    return adminError(e, "refund");
  }
}
