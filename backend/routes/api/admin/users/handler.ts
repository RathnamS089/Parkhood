import { adminApi } from "@backend/lib/admin/auth";
import { adminError, users } from "@backend/lib/admin/server";
import { ok } from "@backend/lib/payments/route-helpers";

/** Everyone with a profile, suspended first. Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req);
  if (!a.ok) return a.response;
  try {
    return ok(await users(a.supabase), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "users");
  }
}
