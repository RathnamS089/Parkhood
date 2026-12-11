import { paymentsConfig } from "@backend/lib/payments/config";
import { ok } from "@backend/lib/payments/route-helpers";

/** Public payment settings for the browser: provider, test/live, public key id. Never a secret. */
export function GET() {
  const c = paymentsConfig();
  if (c.problem) console.warn(`[payments] Razorpay is off: ${c.problem}`);
  return ok({ provider: c.provider, mode: c.mode, key_id: c.keyId, flow: c.flow }, { headers: { "Cache-Control": "no-store" } });
}
