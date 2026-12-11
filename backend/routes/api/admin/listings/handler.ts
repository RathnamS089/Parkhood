import { adminApi } from "@backend/lib/admin/auth";
import { adminError, listings } from "@backend/lib/admin/server";
import { ok } from "@backend/lib/payments/route-helpers";

/** Listings waiting for review (?tab=pending, default) or already reviewed (?tab=reviewed). Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req);
  if (!a.ok) return a.response;
  try {
    const reviewed = new URL(req.url).searchParams.get("tab") === "reviewed";
    return ok(await listings(a.supabase, reviewed), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "listings");
  }
}
