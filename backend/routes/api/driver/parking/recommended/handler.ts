import { z } from "zod";
import { sortResults } from "@shared/driver/lib/search";
import { driverReadContext, searchListings } from "@backend/lib/driver-parking-data";
import { nearSchema } from "@backend/lib/driver-parking-query";
import { fail, ok } from "@backend/lib/payments/route-helpers";

/** Well-rated published spaces near a point (no time window). */
export async function GET(req: Request) {
  const a = await driverReadContext(req, 60);
  if (!a.ok) return fail(a.status, a.message);
  const parsed = nearSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return fail(422, z.prettifyError(parsed.error), "validation");
  const { lat, lng, limit } = parsed.data;
  try {
    const found = await searchListings(a.supabase, { at: { lat, lng }, radiusM: 5000, limit: 60 });
    const items = sortResults(found.filter((p) => (p.rating ?? 0) >= 4.5 || p.review_count === 0), "rating").slice(0, limit);
    return ok(items, { headers: { "cache-control": "private, no-store" } });
  } catch (e) {
    console.error("[driver recommended]", e instanceof Error ? e.message : e);
    return fail(500, "Couldn't load parking nearby. Try again.", "server_error");
  }
}
