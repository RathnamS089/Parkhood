import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";

/**
 * Service-role client. Bypasses RLS: only use in server routes after the
 * caller has been authenticated and authorised explicitly.
 */
export function createAdminClient() {
  if (!publicEnv.NEXT_PUBLIC_SUPABASE_URL || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
  }
  return createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, serverEnv.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
