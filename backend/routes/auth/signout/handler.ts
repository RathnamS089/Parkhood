import { NextResponse } from "next/server";
import { createClient } from "@backend/lib/supabase/server";
import { sameOrigin } from "@backend/lib/api";
import { supabaseConfigured } from "@shared/lib/env";

/** POST-only sign out (GET would allow cross-site logout via <img>). */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new NextResponse("Forbidden", { status: 403 });
  if (supabaseConfigured) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  return NextResponse.redirect(new URL("/", request.url), { status: 303 });
}
