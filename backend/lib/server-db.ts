import "server-only";
import { NextResponse } from "next/server";
import { apiAuth, sameOrigin } from "@backend/lib/api";
import { publicEnv } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";
import { createAdminClient } from "@backend/lib/supabase/admin";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/bookings/booking-dto";

/**
 * Shared bits for the server routes that call database functions with the
 * service role: the contract envelope, the RPC wrapper and the signed-in
 * context. Callers authorise first; the functions are service-role only.
 */

/** A thin wrapper over supabase.rpc, so tests can run the same calls on pg. */
export interface ServerDb {
  call<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
}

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
export function adminDb(): ServerDb {
  const admin = createAdminClient();
  return {
    async call<T>(fn: string, args: Record<string, unknown>) {
      const { data, error } = await admin.rpc(fn, args);
      if (error) throw new DbCallError(error.message, error.code);
      return data as T;
    },
  };
}

export async function loadDriverBooking(db: ServerDb, bookingId: string, driverId: string) {
  const row = await db.call<DriverBookingRow | null>("driver_booking_json", { p_booking: bookingId, p_driver: driverId });
  if (!row) return null;
  return toDriverBooking(row, { supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "", accessSecret: serverEnv.ACCESS_TOKEN_SECRET });
}

/** Turn database errors into contract error responses. */
export function errorResponse(e: unknown, where: string) {
  if (e instanceof DbCallError && e.code === "P0002") return fail(404, "Booking not found.", "not_found");
  console.error(`[api] ${where}:`, e instanceof Error ? e.message : e);
  return fail(500, "Something went wrong on our side.", "server_error");
}

/**
 * Signed-in shared-mode routes: same origin, a signed-in driver and the
 * Supabase service role. Returns the pieces or a ready error response.
 */
export async function backendContext(req: Request, opts: { limit?: number } = {}) {
  if (!sameOrigin(req)) return { ok: false as const, response: fail(403, "Cross-site request blocked") };
  if (!serverEnv.SUPABASE_SERVICE_ROLE_KEY) return { ok: false as const, response: fail(503, "SUPABASE_SERVICE_ROLE_KEY is not configured", "unavailable") };
  const a = await apiAuth(req, { limit: opts.limit ?? 30 });
  if (!a.ok) return a;
  return { ok: true as const, user: a.user, db: adminDb() };
}
