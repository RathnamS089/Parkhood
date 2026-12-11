import { z } from "zod";
import { adminApi } from "@backend/lib/admin/auth";
import { adminError, rpc, setSignInBan, users } from "@backend/lib/admin/server";
import { parseJson, sameOrigin } from "@backend/lib/api";
import { fail, ok } from "@backend/lib/payments/route-helpers";

const Body = z.object({ suspended: z.boolean(), reason: z.string().max(500).optional().nullable() });

/**
 * Suspend or lift. The database pauses a host's live listings and blocks new
 * bookings; this route also bans the sign-in in Supabase Auth (needs the
 * service role key). Existing bookings stay. Admins only.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/users/[id]/suspension">) {
  if (!sameOrigin(req)) return fail(403, "Cross-site request blocked");
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "User not found", "not_found");
  const a = await adminApi(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, Body);
  if (!body.ok) return body.response;
  try {
    await rpc(a.supabase, "admin_set_suspension", { p_user: id, p_suspend: body.data.suspended, p_reason: body.data.reason ?? null });
    await setSignInBan(id, body.data.suspended);
    const u = (await users(a.supabase)).find((x) => x.id === id);
    if (!u) return fail(404, "User not found", "not_found");
    return ok(u);
  } catch (e) {
    return adminError(e, "suspension");
  }
}
