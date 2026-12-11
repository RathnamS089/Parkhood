import "server-only";
import { z } from "zod";
import { apiAuth, jsonError, sameOrigin } from "@backend/lib/api";

const idSchema = z.uuid();

/**
 * Auth + ownership check shared by every /api/host/listings/[id] route.
 * Returns the user-scoped (RLS) client and the listing's id/status.
 */
export async function ownedListing(req: Request, id: string, limit = 60) {
  if (req.method !== "GET" && !sameOrigin(req)) return { ok: false as const, response: jsonError(403, "Cross-site request blocked") };
  if (!idSchema.safeParse(id).success) return { ok: false as const, response: jsonError(404, "Listing not found") };
  const a = await apiAuth(req, { limit });
  if (!a.ok) return a;
  const { data } = await a.supabase.from("properties").select("id, host_id, status, title").eq("id", id).maybeSingle();
  if (!data || data.host_id !== a.user.id) return { ok: false as const, response: jsonError(404, "Listing not found") };
  return { ...a, id, property: data as { id: string; host_id: string; status: string; title: string } };
}
