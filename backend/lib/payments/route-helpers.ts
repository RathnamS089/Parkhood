import "server-only";
import { NextResponse } from "next/server";
import { apiAuth, sameOrigin } from "@backend/lib/api";
import { publicEnv } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";
import { createAdminClient } from "@backend/lib/supabase/admin";
import { toDriverBooking, type DriverBookingRow } from "./booking-dto";
import { paymentsConfig, razorpayFor } from "./config";
import { PaymentFlowError, type PaymentsDb } from "./flow";
import { RazorpayError } from "./razorpay";

/** Contract envelope: `{ data, server_now }`. */
export function ok(data: unknown, init?: ResponseInit) {
  return NextResponse.json({ data, server_now: new Date().toISOString() }, init);
}

export function fail(status: number, message: string, code?: string) {
  return NextResponse.json({ error: { message, code } }, { status });
}

class DbCallError extends Error {
  constructor(message: string, readonly code: string | undefined) {
    super(message);
  }
}

/** Service-role RPC wrapper (bypasses RLS: callers authorise first). */
export function adminDb(): PaymentsDb {
  const admin = createAdminClient();
  return {
    async call<T>(fn: string, args: Record<string, unknown>) {
      const { data, error } = await admin.rpc(fn, args);
      if (error) throw new DbCallError(error.message, error.code);
      return data as T;
    },
  };
}

export async function loadDriverBooking(db: PaymentsDb, bookingId: string, driverId: string, razorpayKeyId: string | null) {
  const row = await db.call<DriverBookingRow | null>("driver_booking_json", { p_booking: bookingId, p_driver: driverId });
  if (!row) return null;
  return toDriverBooking(row, { supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "", razorpayKeyId, accessSecret: serverEnv.ACCESS_TOKEN_SECRET });
}

/** Turn flow / Razorpay / database errors into contract error responses. */
export function errorResponse(e: unknown, where: string) {
  if (e instanceof PaymentFlowError) return fail(e.status, e.message, e.code);
  if (e instanceof DbCallError && e.code === "P0002") return fail(404, "Booking not found.", "not_found");
  if (e instanceof RazorpayError) {
    console.error(`[payments] ${where}: razorpay ${e.status} ${e.code ?? ""} ${e.reason ?? ""}`);
    if (e.status === 401) return fail(503, "Payments are misconfigured. Check the Razorpay keys.", "unavailable");
    return fail(502, "The payment provider didn't respond as expected. Try again in a moment.", "provider_error");
  }
  console.error(`[payments] ${where}:`, e instanceof Error ? e.message : e);
  return fail(500, "Something went wrong on our side.", "server_error");
}

/**
 * Shared-mode driver payment routes: signed-in driver, Supabase service role
 * and Razorpay all configured. Returns the pieces or a ready error response.
 */
export async function backendContext(req: Request, opts: { needRazorpay: boolean; limit?: number }) {
  if (!sameOrigin(req)) return { ok: false as const, response: fail(403, "Cross-site request blocked") };
  const cfg = paymentsConfig();
  if (opts.needRazorpay && cfg.flow !== "backend") {
    return { ok: false as const, response: fail(503, cfg.problem ?? "Payments aren't set up yet. Add the Razorpay keys and use NEXT_PUBLIC_APP_MODE=shared.", "unavailable") };
  }
  if (!serverEnv.SUPABASE_SERVICE_ROLE_KEY) return { ok: false as const, response: fail(503, "SUPABASE_SERVICE_ROLE_KEY is not configured", "unavailable") };
  const a = await apiAuth(req, { limit: opts.limit ?? 30 });
  if (!a.ok) return a;
  return { ok: true as const, user: a.user, db: adminDb(), rzp: cfg.flow === "backend" ? razorpayFor(cfg) : null, cfg };
}
