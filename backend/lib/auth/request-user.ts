import "server-only";
import { createClient as createSupabaseClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createClient } from "@backend/lib/supabase/server";
import { publicEnv, supabaseConfigured } from "@shared/lib/env";

/**
 * Who is calling: the same Supabase account either way.
 *   - Browser pages of this app (driving and hosting) send the Supabase session cookie.
 *   - Other clients (scripts, tests, a future native app) send the Supabase
 *     access token as `Authorization: Bearer <token>`.
 * The returned client acts as that user, so RLS and auth.uid() apply.
 */

export function bearerToken(req: Request) {
  return /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;
}

/** A Supabase client that acts as the holder of this access token (RLS applies). */
export function clientForToken(token: string): SupabaseClient {
  return createSupabaseClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL!, publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export interface RequestUser {
  user: User;
  supabase: SupabaseClient;
  via: "bearer" | "cookie";
}

export async function userFromRequest(req: Request): Promise<RequestUser | null> {
  if (!supabaseConfigured) return null;
  const token = bearerToken(req);
  if (token) {
    const supabase = clientForToken(token);
    // getUser(token) asks Supabase Auth, so a signed-out or banned user's token stops working.
    const { data } = await supabase.auth.getUser(token);
    return data.user ? { user: data.user, supabase, via: "bearer" } : null;
  }
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const { data } = await supabase.auth.getUser();
  return data.user ? { user: data.user, supabase, via: "cookie" } : null;
}
