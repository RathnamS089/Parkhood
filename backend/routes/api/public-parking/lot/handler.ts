import { z } from "zod";
import { OSM_ATTRIBUTION, OSM_COPYRIGHT_URL, lotIdFromSlug } from "@shared/lib/osm-parking";
import { publicLotById } from "@backend/lib/osm-parking-source";
import { fail, ok } from "@backend/lib/payments/route-helpers";
import { rateLimit } from "@backend/lib/rate-limit";

const schema = z.object({
  slug: z.string().max(40),
  lat: z.coerce.number().min(12.6).max(13.4).optional(),
  lng: z.coerce.number().min(77.2).max(78.0).optional(),
});

/**
 * One public parking lot with its street photos, for the lot page
 * (/lots/way-123). Public data, no sign-in. `lat`/`lng` (the driver's
 * destination) add the distance from it.
 */
export async function GET(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`public-lot:${ip}`, 120).ok) return fail(429, "Too many requests, slow down a little", "rate_limited");
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return fail(422, z.prettifyError(parsed.error), "validation");
  const id = lotIdFromSlug(parsed.data.slug);
  if (!id) return fail(404, "No such parking lot", "not_found");
  const { lat, lng } = parsed.data;
  const lot = await publicLotById(id, lat != null && lng != null ? { lat, lng } : null);
  if (!lot) return fail(404, "No such parking lot", "not_found");
  return ok({ lot, attribution: { text: OSM_ATTRIBUTION, url: OSM_COPYRIGHT_URL } }, { headers: { "cache-control": "public, max-age=3600" } });
}
