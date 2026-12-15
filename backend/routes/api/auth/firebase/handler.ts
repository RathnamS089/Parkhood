import { NextResponse } from "next/server";
import { z } from "zod";
import { BridgeError, oneTimeSignIn } from "@backend/lib/auth/google-bridge";
import { FirebaseTokenError, verifyFirebaseIdToken } from "@backend/lib/auth/firebase-token";
import { serverEnv } from "@backend/lib/env.server";
import { rateLimit } from "@backend/lib/rate-limit";
import { createAdminClient } from "@backend/lib/supabase/admin";
import { createClient } from "@backend/lib/supabase/server";
import { publicEnv, supabaseConfigured } from "@shared/lib/env";

/**
 * POST /api/auth/firebase  { idToken }
 *
 * Google sign-in through Firebase Authentication. The browser signs in with
 * Google in a Firebase popup and sends the Firebase ID token here. This checks
 * the token, finds or creates the ParkFee account with the same verified
 * email, signs that account in to Supabase and sets the session cookie, and
 * returns { data: { user_id, created } }. Same origin only: the session is a
 * cookie of this app (driving and hosting alike), never tokens in a response.
 * Roles are never taken from the token: a new account gets the driver role
 * from the signup trigger, like any other sign-up.
 */

const body = z.object({ idToken: z.string().min(20).max(8192) });

const fail = (status: number, message: string, code?: string) =>
  NextResponse.json({ error: { message, code }, message }, { status, headers: { "Cache-Control": "no-store" } });

function firebaseProjectId() {
  return serverEnv.FIREBASE_PROJECT_ID || publicEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null;
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return fail(403, "Origin not allowed", "forbidden");

  const projectId = firebaseProjectId();
  if (!projectId) return fail(503, "Google sign-in isn't set up yet: add the Firebase project to this server's settings.", "unavailable");
  if (!supabaseConfigured || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    return fail(503, "Google sign-in needs the shared backend: Supabase and SUPABASE_SERVICE_ROLE_KEY.", "unavailable");
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "local";
  if (!rateLimit(`firebase-auth:${ip}`, 20).ok) return fail(429, "Too many sign-in attempts. Wait a minute and try again.", "rate_limited");

  let input: z.infer<typeof body>;
  try {
    input = body.parse(await req.json());
  } catch {
    return fail(400, "Send the Google sign-in token as { idToken }.", "validation");
  }

  try {
    const who = await verifyFirebaseIdToken(input.idToken, { projectId });
    const link = await oneTimeSignIn(createAdminClient().auth.admin, who);

    // The cookie-backed client stores the new session as cookies on the response.
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    if (error) throw signInError(error);
    return NextResponse.json({ data: { user_id: link.userId, created: link.created } }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof FirebaseTokenError) return fail(401, e.message, e.reason);
    if (e instanceof BridgeError) return fail(e.status, e.message);
    console.error("[auth] firebase sign-in", e);
    return fail(500, "Google sign-in failed on our side. Try again.");
  }
}

function signInError(error: { message?: string; code?: string } | null) {
  if (error?.code === "user_banned" || /banned/i.test(error?.message ?? "")) {
    return new BridgeError("This account is suspended. Contact ParkFee support to appeal.", 403);
  }
  console.error("[auth] verifyOtp", error);
  return new BridgeError("ParkFee couldn't sign you in. Try again.", 502);
}
