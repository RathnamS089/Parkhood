import { adminApi } from "@backend/lib/admin/auth";
import { adminError, money } from "@backend/lib/admin/server";
import { ok } from "@backend/lib/payments/route-helpers";

/** Commission, refunds and host payouts for the last ?days (7, 30 or 90). Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req);
  if (!a.ok) return a.response;
  const asked = Number(new URL(req.url).searchParams.get("days"));
  const days = [7, 30, 90].includes(asked) ? asked : 30;
  try {
    return ok(await money(a.supabase, days), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "money");
  }
}
