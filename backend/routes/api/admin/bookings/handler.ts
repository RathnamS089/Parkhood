import { adminApi } from "@backend/lib/admin/auth";
import { adminError, bookings } from "@backend/lib/admin/server";
import { fail, ok } from "@backend/lib/payments/route-helpers";

/** Find one booking by its reference (?reference=PF-AB12CD34 or AB12CD34). Admins only. */
export async function GET(req: Request) {
  const a = await adminApi(req);
  if (!a.ok) return a.response;
  const reference = new URL(req.url).searchParams.get("reference")?.trim() ?? "";
  if (!/^(PF-)?[A-Z0-9]{4,12}$/i.test(reference)) return fail(422, "Enter a booking reference like PF-AB12CD34", "validation");
  try {
    return ok((await bookings(a.supabase, { reference }))[0] ?? null, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return adminError(e, "booking lookup");
  }
}
