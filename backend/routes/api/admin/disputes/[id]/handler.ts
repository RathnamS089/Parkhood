import { z } from "zod";
import { adminApi } from "@backend/lib/admin/auth";
import { adminError, disputes, rpc } from "@backend/lib/admin/server";
import { parseJson, sameOrigin } from "@backend/lib/api";
import { fail, ok } from "@backend/lib/server-db";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("investigate"), note: z.string().max(500).optional().nullable() }),
  z.object({ action: z.literal("resolve"), note: z.string().min(1).max(500) }),
  z.object({ action: z.literal("reject"), note: z.string().min(1).max(500) }),
]);

/**
 * Act on a dispute: mark it investigating, resolve it or close it, with a
 * note the driver sees. No refunds: drivers pay hosts in cash, so ParkFee
 * holds no money (docs/cash-payments.md). Admins only.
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
    await rpc(a.supabase, "admin_dispute_action", { p_dispute: id, p_action: act.action, p_note: act.note ?? null, p_amount_paise: null });
    const all = [...(await disputes(a.supabase, false)), ...(await disputes(a.supabase, true))];
    const d = all.find((x) => x.id === id);
    if (!d) return fail(404, "Dispute not found", "not_found");
    return ok(d);
  } catch (e) {
    return adminError(e, "dispute action");
  }
}
