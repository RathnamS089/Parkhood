import "server-only";
import { NextResponse } from "next/server";
import { sameOrigin } from "@backend/lib/api";
import { publicEnv, supabaseConfigured } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";
import { toDriverBooking } from "@backend/lib/payments/booking-dto";
import type { PaymentsDb } from "@backend/lib/payments/flow";
import { adminDb, errorResponse } from "@backend/lib/payments/route-helpers";
import { rateLimit } from "@backend/lib/rate-limit";
import { createClient } from "@backend/lib/supabase/server";
import { BookingFlowError, type BookingDeps } from "./flow";

/**
 * Shared bits for the /api/driver/bookings routes. Signed-in routes use
 * backendContext() from the payments routes (same origin, signed-in driver,
 * service role); errors use the contract envelope with `details` so the app
 * can read `details.code` / `details.ticket` / `details.blocker`.
 */

export function bookingDeps(ctx: { db: PaymentsDb; cfg: { keyId: string | null } }): BookingDeps {
  return {
    db: ctx.db,
    toBooking: (row) => toDriverBooking(row, {
      supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "", razorpayKeyId: ctx.cfg.keyId, accessSecret: serverEnv.ACCESS_TOKEN_SECRET,
    }),
  };
}

export function failWith(status: number, message: string, code?: string, details?: unknown) {
  return NextResponse.json({ error: { message, code, details }, server_now: new Date().toISOString() }, { status });
}

export function bookingErrorResponse(e: unknown, where: string) {
  if (e instanceof BookingFlowError) return failWith(e.status, e.message, e.code, e.details);
  // bookings_suspension_guard (admin suspension) refuses the insert.
  if (e && typeof e === "object" && (e as { code?: unknown }).code === "42501") {
    return failWith(403, "Your account can't make bookings right now. Contact ParkFee support.", "forbidden");
  }
  return errorResponse(e, `bookings ${where}`);
}

const KEY = /^[A-Za-z0-9._:-]{8,100}$/;

/** The optional Idempotency-Key header of POST /driver/bookings. */
export function idempotencyKey(req: Request): { ok: true; key: string | null } | { ok: false; response: NextResponse } {
  const key = req.headers.get("idempotency-key");
  if (key === null || key === "") return { ok: true, key: null };
  if (!KEY.test(key)) return { ok: false, response: failWith(422, "Idempotency-Key must be 8 to 100 letters, digits or - _ . :", "validation") };
  return { ok: true, key };
}

/**
 * Quotes are public, like the listing pages they appear on: a signed-out
 * visitor can price a time before signing in. Rate-limited by user, or by IP
 * when signed out; reads only published listings' pricing.
 */
export async function quoteContext(req: Request, limit = 60) {
  if (!sameOrigin(req)) return { ok: false as const, response: failWith(403, "Cross-site request blocked", "forbidden") };
  if (!supabaseConfigured || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false as const, response: failWith(503, "Bookings aren't set up yet: Supabase and SUPABASE_SERVICE_ROLE_KEY are needed.", "unavailable") };
  }
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const who = data.user?.id ?? `ip:${req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"}`;
  if (!rateLimit(`${who}:${new URL(req.url).pathname}`, limit).ok) {
    return { ok: false as const, response: failWith(429, "Too many requests, slow down a little", "rate_limited") };
  }
  return { ok: true as const, db: adminDb() };
}
