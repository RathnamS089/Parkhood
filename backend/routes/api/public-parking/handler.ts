import { z } from "zod";
import { OSM_ATTRIBUTION, OSM_COPYRIGHT_URL } from "@shared/lib/osm-parking";
import { publicLotsNear } from "@backend/lib/osm-parking-source";
import { fail, ok } from "@backend/lib/payments/route-helpers";
import { rateLimit } from "@backend/lib/rate-limit";

const schema = z.object({
  lat: z.coerce.number().min(12.6).max(13.4),
  lng: z.coerce.number().min(77.2).max(78.0),
  radius_m: z.coerce.number().int().min(100).max(5000).default(1500),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/**
 * Real public parking lots near a point, from OpenStreetMap. Public map data,
 * so no sign-in: works in mock and shared mode. Not bookable and with no live
 * occupancy; the response carries the attribution the UI must show.
 */
export async function GET(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`public-parking:${ip}`, 60).ok) return fail(429, "Too many requests, slow down a little", "rate_limited");
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return fail(422, z.prettifyError(parsed.error), "validation");
  const { lat, lng, radius_m, limit } = parsed.data;
  const { lots, source } = await publicLotsNear({ lat, lng }, radius_m, limit);
  return ok(
    { lots, source, attribution: { text: OSM_ATTRIBUTION, url: OSM_COPYRIGHT_URL } },
    { headers: { "cache-control": source === "unavailable" ? "no-store" : "public, max-age=3600" } },
  );
}
