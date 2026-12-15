import type { AdminOverview, LiveView } from "@shared/admin/types";
import { adminApi } from "@backend/lib/admin/auth";
import { adminError, audit, disputes, listings, money, rpc, users } from "@backend/lib/admin/server";
import { ok } from "@backend/lib/server-db";

/** Counts, the last 30 days of cash and recent admin actions. Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req);
  if (!a.ok) return a.response;
  try {
    const [pending, open, people, live, m, recent] = await Promise.all([
      listings(a.supabase, false), disputes(a.supabase, false), users(a.supabase),
      rpc<Omit<LiveView, "server_now">>(a.supabase, "admin_live"), money(a.supabase, 30), audit(a.supabase, 8),
    ]);
    const out: AdminOverview = {
      pending_listings: pending.length,
      open_disputes: open.length,
      suspended_users: people.filter((u) => u.status === "suspended").length,
      users: people.length,
      live: {
        requests: (live.requests ?? []).length,
        waiting: live.lines.reduce((n, l) => n + l.waiting, 0),
        parked: live.parked.length,
        upcoming: live.upcoming.length,
      },
      money: m.totals,
      recent,
    };
    return ok(out, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "overview");
  }
}
