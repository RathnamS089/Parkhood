import { APP_MODE } from "@/driver/config";
import { adminApi } from "@/lib/admin/auth";
import { paymentsStatus } from "@/lib/admin/server";
import { ok } from "@/lib/payments/route-helpers";

/**
 * Payment gateway status for the admin space: provider, test or live, a hint
 * of the public key id and whether the webhook and cron secrets are set.
 * Booleans only, never a secret. Shared mode: admins only.
 */
export async function GET(req: Request) {
  if (APP_MODE === "shared") {
    const a = await adminApi(req);
    if (!a.ok) return a.response;
  }
  return ok(paymentsStatus(), { headers: { "Cache-Control": "no-store" } });
}
