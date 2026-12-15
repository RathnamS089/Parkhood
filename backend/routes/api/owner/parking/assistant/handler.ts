import { z } from "zod";
import { publicEnv } from "@shared/lib/env";
import { suggestListing } from "@backend/lib/ai/listing-assistant";
import { serverEnv } from "@backend/lib/env.server";
import type { ListingBundle } from "@backend/lib/listing-data";
import { photoPathAllowed } from "@backend/lib/owner/listing-map";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { createAdminClient } from "@backend/lib/supabase/admin";

const DAILY_LIMIT = 20;
const KIND: Record<string, string> = { "Parking space": "space", Entrance: "entrance", "Access route": "access_route", Additional: "other" };
const schema = z.object({
  photos: z.array(z.object({ category: z.string().max(40), storagePath: z.string().max(300).optional() })).min(1).max(7),
});

/** Owner app labels for what the assistant saw (its words are free text). */
const FACILITY_WORDS: [RegExp, string][] = [
  [/cctv|camera/i, "CCTV"], [/light/i, "Lighting"], [/guard|security/i, "Security"], [/gate/i, "Gate"],
  [/cover|roof|shed|canopy/i, "Covered parking"], [/\bev\b|charg/i, "EV charging"], [/independent|private entrance/i, "Independent access"],
];

/**
 * The listing assistant for the owner app's form: a title, a description,
 * facilities it can see in the photos, possible obstacles and missing photos.
 * Works from the photos alone (the form isn't saved yet); without
 * GEMINI_API_KEY it answers from simple rules. 20 a day per owner.
 */
export async function POST(req: Request) {
  const ctx = await ownerContext(req, { limit: 6 });
  if (!ctx.ok) return ctx.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Add a photo to use the listing assistant.", "validation");
  const photos = parsed.data.photos.filter((p) => p.storagePath && photoPathAllowed(p.storagePath, ctx.hostId));
  if (!photos.length) return ownerFail(req, 422, "Upload a photo first, then ask the assistant.", "validation");
  try {
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await ctx.supabase.from("ai_usage").select("id", { count: "exact", head: true })
      .eq("user_id", ctx.hostId).eq("feature", "listing_assistant").gte("created_at", since);
    if ((count ?? 0) >= DAILY_LIMIT) return ownerFail(req, 429, "You've used the assistant 20 times today. Try again tomorrow.", "rate_limited");

    const bundle: ListingBundle = {
      property: { title: "Untitled parking", description: null, property_type: "independent_house", locality: null, access_method: "host_assisted" },
      priv: null, spaces: [], facilities: null, pricing: null, schedule: [], exceptions: [], missing: [],
      images: photos.map((p, i) => ({ id: String(i), storage_path: p.storagePath, kind: KIND[p.category] ?? "other" })),
    };
    const { result, usage, error } = await suggestListing(bundle, publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (serverEnv.GEMINI_API_KEY) {
      await createAdminClient().from("ai_usage").insert({
        user_id: ctx.hostId, feature: "listing_assistant", model: serverEnv.GEMINI_MODEL,
        input_tokens: usage?.input ?? null, output_tokens: usage?.output ?? null, success: !error, error: error ?? null,
      }).then(({ error: e }) => e && console.error("[ai_usage]", e.message));
    }
    if (error && error !== "not_configured") console.error("[owner listing-assistant]", error);
    const facilities = [...new Set(result.visible_features.flatMap((f) => FACILITY_WORDS.filter(([re]) => re.test(f)).map(([, label]) => label)))];
    return ownerOk(req, {
      title: result.source === "ai" ? result.title : "Private parking with driveway access",
      description: result.source === "ai" ? result.description : "Private parking with direct driveway access. Check the confirmed bay dimensions before booking.",
      facilities,
      obstacles: [...result.possible_obstacles, ...(result.narrow_entrance ? ["The entrance looks narrow for larger cars."] : [])],
      missingPhotos: result.missing_photos,
    });
  } catch (e) {
    return ownerError(req, e, "assistant");
  }
}
export const OPTIONS = ownerPreflight;
