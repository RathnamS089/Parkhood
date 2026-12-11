import { z } from "zod";
import { applyFilters, sortResults } from "@shared/driver/lib/search";
import { SearchInputError, driverReadContext, searchListings } from "@backend/lib/driver-parking-data";
import { driverSearchSchema } from "@backend/lib/driver-parking-query";
import { fail, ok } from "@backend/lib/payments/route-helpers";

/**
 * Driver search on real listings: published spaces near a destination that
 * are open and free for the whole window, for the driver's vehicle type.
 * Availability comes from Parkhood's own bookings and holds.
 */
export async function GET(req: Request) {
  const a = await driverReadContext(req, 60);
  if (!a.ok) return fail(a.status, a.message);
  const parsed = driverSearchSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return fail(422, z.prettifyError(parsed.error), "validation");
  const q = parsed.data;
  try {
    const found = await searchListings(a.supabase, {
      at: { lat: q.lat, lng: q.lng }, query: q.q, startsAt: q.starts_at, endsAt: q.ends_at,
      vehicleType: q.vehicle_type, radiusM: q.radius_m, maxHourlyPaise: q.max_hourly_paise, covered: q.covered, cctv: q.cctv,
    });
    const items = sortResults(applyFilters(found, {
      max_distance_m: q.max_distance_m, verified: q.verified, available_now: q.available_now,
    }), q.sort);
    return ok({ items, total: items.length, server_now: new Date().toISOString() }, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    if (e instanceof SearchInputError) return fail(422, e.message, "validation");
    console.error("[driver search]", e instanceof Error ? e.message : e);
    return fail(500, "Search failed on our side. Try again.", "server_error");
  }
}
