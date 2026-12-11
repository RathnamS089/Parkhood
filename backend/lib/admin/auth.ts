import "server-only";
import { apiAuth, jsonError } from "@backend/lib/api";

/**
 * Shared mode: the signed-in user must hold the admin role (user_roles, read
 * through RLS with their own session). Every admin route calls this first;
 * the SQL functions check public.is_admin() again.
 */
export async function adminApi(req: Request, opts: { limit?: number } = {}) {
  const a = await apiAuth(req, { limit: opts.limit ?? 120 });
  if (!a.ok) return a;
  const { data, error } = await a.supabase.from("user_roles").select("role").eq("user_id", a.user.id).eq("role", "admin").maybeSingle();
  if (error || !data) return { ok: false as const, response: jsonError(403, "Only ParkFee admins can do this") };
  return a;
}
