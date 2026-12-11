import { NextResponse } from "next/server";
import { jsonError } from "@backend/lib/api";
import { publicEnv } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";
import { suggestListing } from "@backend/lib/ai/listing-assistant";
import { ownedListing } from "@backend/lib/listing-api";
import { loadListing } from "@backend/lib/listing-data";
import { createAdminClient } from "@backend/lib/supabase/admin";

const DAILY_LIMIT = 20;

/** Listing assistant: editable title/description suggestions plus photo feedback. */
export async function POST(req: Request, ctx: RouteContext<"/api/host/listings/[id]/assist">) {
  const o = await ownedListing(req, (await ctx.params).id, 6);
  if (!o.ok) return o.response;
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await o.supabase.from("ai_usage").select("id", { count: "exact", head: true })
    .eq("user_id", o.user.id).eq("feature", "listing_assistant").gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT) return jsonError(429, "You've used the assistant 20 times today. Try again tomorrow.");

  const bundle = await loadListing(o.supabase, o.id);
  if (!bundle) return jsonError(404, "Listing not found");
  const { result, usage, error } = await suggestListing(bundle, publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "");

  if (serverEnv.GEMINI_API_KEY && serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    await createAdminClient().from("ai_usage").insert({
      user_id: o.user.id, feature: "listing_assistant", model: serverEnv.GEMINI_MODEL,
      input_tokens: usage?.input ?? null, output_tokens: usage?.output ?? null, success: !error, error: error ?? null,
    }).then(({ error: e }) => e && console.error("[ai_usage]", e.message));
  }
  if (error && error !== "not_configured") console.error("[listing-assistant]", error);
  return NextResponse.json({ suggestions: result, aiConfigured: Boolean(serverEnv.GEMINI_API_KEY) });
}
