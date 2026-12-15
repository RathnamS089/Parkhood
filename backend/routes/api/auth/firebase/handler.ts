import { NextResponse } from "next/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { BridgeError, oneTimeSignIn } from "@backend/lib/auth/google-bridge";
import { FirebaseTokenError, verifyFirebaseIdToken } from "@backend/lib/auth/firebase-token";
import { serverEnv } from "@backend/lib/env.server";
import { allowedOrigin } from "@backend/lib/owner-link/http";
import { rateLimit } from "@backend/lib/rate-limit";
import { createAdminClient } from "@backend/lib/supabase/admin";
import { createClient } from "@backend/lib/supabase/server";
import { publicEnv, supabaseConfigured } from "@shared/lib/env";

/**
 * POST /api/auth/firebase  { idToken }
 *
 * Google sign-in through Firebase Authentication, for both apps. The browser
 * signs in with Google in a Firebase popup and sends the Firebase ID token
 * here. This checks the token, finds or creates the ParkFee account with the
 * same verified email, and signs that account in to Supabase:
 *   - from this app (same origin): sets the Supabase session cookie, returns { data: { user_id, created } }
 *   - from the owner app (an allowed origin, see OWNER_APP_ORIGINS): returns
 *     { access_token, refresh_token, expires_at, user_id, created } for its own
 *     Supabase client (supabase.auth.setSession)
 * Roles are never taken from the token: a new account gets the driver role
 * from the signup trigger, like any other sign-up.
 */

const body = z.object({ idToken: z.string().min(20).max(8192) });

function cors(req: Request, res: NextResponse) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin && allowedOrigin(origin)) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type");
    res.headers.set("Access-Control-Max-Age", "600");
    res.headers.append("Vary", "Origin");
  }
  res.headers.set("Cache-Control", "no-store");
  return res;
}

const fail = (req: Request, status: number, message: string, code?: string) =>
  cors(req, NextResponse.json({ error: { message, code }, message }, { status }));

export function OPTIONS(req: Request) {
  return cors(req, new NextResponse(null, { status: 204 }));
}

function firebaseProjectId() {
  return serverEnv.FIREBASE_PROJECT_ID || publicEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID || null;
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const sameSite = !origin || origin === new URL(req.url).origin;
  if (!sameSite && !allowedOrigin(origin)) return fail(req, 403, "Origin not allowed", "forbidden");

  const projectId = firebaseProjectId();
  if (!projectId) return fail(req, 503, "Google sign-in isn't set up yet: add the Firebase project to this server's settings.", "unavailable");
  if (!supabaseConfigured || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    return fail(req, 503, "Google sign-in needs the shared backend: Supabase and SUPABASE_SERVICE_ROLE_KEY.", "unavailable");
  }

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "local";
  if (!rateLimit(`firebase-auth:${ip}`, 20).ok) return fail(req, 429, "Too many sign-in attempts. Wait a minute and try again.", "rate_limited");

  let input: z.infer<typeof body>;
  try {
    input = body.parse(await req.json());
  } catch {
    return fail(req, 400, "Send the Google sign-in token as { idToken }.", "validation");
  }

  try {
    const who = await verifyFirebaseIdToken(input.idToken, { projectId });
    const link = await oneTimeSignIn(createAdminClient().auth.admin, who);

    if (sameSite) {
      // This app: the cookie-backed client stores the new session as cookies on the response.
      const supabase = await createClient();
      const { error } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
      if (error) throw signInError(error);
      return cors(req, NextResponse.json({ data: { user_id: link.userId, created: link.created } }));
    }

    // The owner app keeps its own session: hand it the tokens over this CORS response only.
    const anon = createSupabaseClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL!, publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await anon.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
    if (error || !data.session) throw signInError(error);
    return cors(req, NextResponse.json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at ?? null,
      user_id: link.userId,
      created: link.created,
    }));
  } catch (e) {
    if (e instanceof FirebaseTokenError) return fail(req, 401, e.message, e.reason);
    if (e instanceof BridgeError) return fail(req, e.status, e.message);
    console.error("[auth] firebase sign-in", e);
    return fail(req, 500, "Google sign-in failed on our side. Try again.");
  }
}

function signInError(error: { message?: string; code?: string } | null) {
  if (error?.code === "user_banned" || /banned/i.test(error?.message ?? "")) {
    return new BridgeError("This account is suspended. Contact ParkFee support to appeal.", 403);
  }
  console.error("[auth] verifyOtp", error);
  return new BridgeError("ParkFee couldn't sign you in. Try again.", 502);
}
