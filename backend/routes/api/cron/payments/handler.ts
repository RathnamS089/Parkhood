import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@backend/lib/env.server";
import { paymentsConfig, razorpayFor } from "@backend/lib/payments/config";
import { retryUnsentRefunds } from "@backend/lib/payments/flow";
import { adminDb, errorResponse, fail, ok } from "@backend/lib/payments/route-helpers";

/**
 * Reconciliation: re-sends refunds that were opened but never reached
 * Razorpay (network error, crash). Vercel Cron calls it with
 * `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  const secret = serverEnv.CRON_SECRET;
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    return fail(401, "Unauthorized");
  }
  const cfg = paymentsConfig();
  const rzp = razorpayFor(cfg);
  if (cfg.flow !== "backend" || !rzp || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) return ok({ skipped: "payments backend not configured" });
  try {
    return ok(await retryUnsentRefunds({ db: adminDb(), rzp }));
  } catch (e) {
    return errorResponse(e, "cron refunds");
  }
}
