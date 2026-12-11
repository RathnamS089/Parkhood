import { z } from "zod";
import { adminApi } from "@backend/lib/admin/auth";
import { adminError, disputes, rpc, sendRefund } from "@backend/lib/admin/server";
import { parseJson, sameOrigin } from "@backend/lib/api";
import { fail, ok } from "@backend/lib/payments/route-helpers";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("investigate"), note: z.string().max(500).optional().nullable() }),
  z.object({ action: z.literal("refund"), amount_paise: z.number().int().min(100).max(10_000_000), note: z.string().min(1).max(500) }),
  z.object({ action: z.literal("reject"), note: z.string().min(1).max(500) }),
]);

/**
 * Act on a dispute: mark it investigating, refund (and resolve) it, or close
 * it without a refund. A refund is opened in the database and sent to
 * Razorpay straight away when this server has the keys; otherwise the refund
 * retry job sends it. Admins only.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/disputes/[id]">) {
  if (!sameOrigin(req)) return fail(403, "Cross-site request blocked");
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Dispute not found", "not_found");
  const a = await adminApi(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, Action);
  if (!body.ok) return body.response;
  const act = body.data;
  try {
    const r = await rpc<{ refund: { refund_id: string; amount_paise: number; provider_payment_id: string | null } | null }>(a.supabase, "admin_dispute_action", {
      p_dispute: id, p_action: act.action, p_note: act.note ?? null, p_amount_paise: act.action === "refund" ? act.amount_paise : null,
    });
    if (r.refund) await sendRefund(r.refund, "admin_dispute");
    const all = [...(await disputes(a.supabase, false)), ...(await disputes(a.supabase, true))];
    const d = all.find((x) => x.id === id);
    if (!d) return fail(404, "Dispute not found", "not_found");
    return ok(d);
  } catch (e) {
    return adminError(e, "dispute action");
  }
}
