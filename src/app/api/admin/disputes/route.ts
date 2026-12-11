import { adminApi } from "@/lib/admin/auth";
import { adminError, disputes } from "@/lib/admin/server";
import { ok } from "@/lib/payments/route-helpers";

/** Open disputes (?tab=open, default) or closed ones (?tab=closed), oldest first. Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req);
  if (!a.ok) return a.response;
  try {
    const closed = new URL(req.url).searchParams.get("tab") === "closed";
    return ok(await disputes(a.supabase, closed), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "disputes");
  }
}
