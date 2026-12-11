import type { LiveView } from "@shared/admin/types";
import { adminApi } from "@backend/lib/admin/auth";
import { adminError, rpc, withTestMode } from "@backend/lib/admin/server";
import { ok } from "@backend/lib/payments/route-helpers";

/** Read-only: holds being paid, people parked, arrivals in the next day and the booking lines. Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req, { limit: 240 });
  if (!a.ok) return a.response;
  try {
    const v = await rpc<Omit<LiveView, "server_now">>(a.supabase, "admin_live");
    const out: LiveView = { server_now: new Date().toISOString(), lines: v.lines, holds: v.holds.map(withTestMode), parked: v.parked.map(withTestMode), upcoming: v.upcoming.map(withTestMode) };
    return ok(out, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "live");
  }
}
