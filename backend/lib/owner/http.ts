import "server-only";
import { NextResponse } from "next/server";
import { sameOrigin } from "@backend/lib/api";
import { serverEnv } from "@backend/lib/env.server";
import { paymentsConfig, razorpayFor } from "@backend/lib/payments/config";
import { adminDb, errorResponse } from "@backend/lib/payments/route-helpers";
import { rateLimit } from "@backend/lib/rate-limit";
import { createAdminClient } from "@backend/lib/supabase/admin";
import { bearerToken, userFromRequest, type RequestUser } from "@backend/lib/auth/request-user";
import { supabaseConfigured } from "@shared/lib/env";
import { OwnerFlowError } from "./flow";

/**
 * Shared bits for the /api/owner routes (shared mode): the host workspace at
 * /host in this app. The caller is the signed-in session cookie, same origin
 * only (a Supabase access token as `Authorization: Bearer` also works, for
 * scripts and tests; browsers on other origins get no CORS, so they can't
 * use it). The user must be a host (a public.hosts row). Booking and money
 * work runs with the service role, scoped to that host; spaces, profile and
 * settings go through a client acting as the owner, so RLS and the listing
 * guards apply.
 */

function noStore(res: NextResponse) {
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/** Bare JSON (docs/owner-api.md); errors carry a user-facing `message`. */
export const ownerOk = (_req: Request, data: unknown) => noStore(data === undefined ? new NextResponse(null, { status: 204 }) : NextResponse.json(data));
export const ownerFail = (_req: Request, status: number, message: string, code?: string) =>
  noStore(NextResponse.json({ error: { message, code }, message }, { status }));

export function ownerError(req: Request, e: unknown, where: string) {
  if (e instanceof OwnerFlowError) return ownerFail(req, e.status, e.message, e.code);
  const res = errorResponse(e, `owner ${where}`);
  return ownerFail(req, res.status, res.status === 404 ? "This booking could not be found." : "Something went wrong on our side.");
}

/**
 * The signed-in account behind a host workspace request, before any host
 * check: this app's cookie from this origin, or a bearer token sent without a
 * foreign Origin.
 */
export async function ownerCaller(req: Request): Promise<{ ok: true; who: RequestUser } | { ok: false; response: NextResponse }> {
  const no = (status: number, message: string, code?: string) => ({ ok: false as const, response: ownerFail(req, status, message, code) });
  if (!supabaseConfigured) return no(503, "Hosting needs the shared backend: Supabase isn't configured.", "unavailable");
  const origin = req.headers.get("origin");
  if (bearerToken(req)) {
    if (origin && origin !== new URL(req.url).origin) return no(403, "Origin not allowed", "forbidden");
  } else if (!sameOrigin(req)) return no(403, "Cross-site request blocked", "forbidden");
  const who = await userFromRequest(req);
  if (!who) return no(401, "Sign in to continue.", "unauthorized");
  return { ok: true, who };
}

export async function ownerContext(req: Request, opts: { limit?: number } = {}) {
  const no = (status: number, message: string, code?: string) => ({ ok: false as const, response: ownerFail(req, status, message, code) });
  if (!supabaseConfigured || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    return no(503, "Owner bookings need the shared backend: Supabase and SUPABASE_SERVICE_ROLE_KEY.", "unavailable");
  }
  const caller = await ownerCaller(req);
  if (!caller.ok) return caller;
  const userId = caller.who.user.id;
  if (!rateLimit(`${userId}:${new URL(req.url).pathname}`, opts.limit ?? 60).ok) return no(429, "Too many requests, slow down a little", "rate_limited");
  const { data: host } = await createAdminClient().from("hosts").select("user_id").eq("user_id", userId).maybeSingle();
  if (!host) return no(403, "This account isn't set up to host yet.", "forbidden");
  const cfg = paymentsConfig();
  return {
    ok: true as const, hostId: userId, db: adminDb(), rzp: cfg.flow === "backend" ? razorpayFor(cfg) : null,
    /** The signed-in owner and a client acting as them (RLS applies): for their spaces and settings. */
    user: caller.who.user, supabase: caller.who.supabase,
  };
}
