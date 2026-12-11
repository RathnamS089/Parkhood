import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, dbError, jsonError } from "@backend/lib/api";
import { publicEnv } from "@shared/lib/env";
import { listingPhotoUrl } from "@shared/lib/listing";
import { quotePrice } from "@shared/lib/pricing";
import { searchParamsSchema, type SearchResult } from "@shared/lib/search";
import { walkMinutes } from "@shared/content/places";

/** Driver search: GET /api/search?lat&lng[&start&end&vehicle&radius&max&covered&ev&cctv&guard&instant&q] */
export async function GET(req: Request) {
  const a = await apiAuth(req, { limit: 40 });
  if (!a.ok) return a.response;
  const parsed = searchParamsSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return jsonError(422, "Invalid search", z.flattenError(parsed.error).fieldErrors);
  const p = parsed.data;

  let vehicle: { vehicle_class: string; length_cm: number | null; width_cm: number | null; height_cm: number | null } | null = null;
  if (p.vehicle) {
    const { data } = await a.supabase.from("vehicles").select("vehicle_class, length_cm, width_cm, height_cm").eq("id", p.vehicle).maybeSingle();
    if (!data) return jsonError(404, "Vehicle not found");
    vehicle = data;
  }

  const { data, error } = await a.supabase.rpc("search_parking", {
    p_lat: p.lat, p_lng: p.lng, p_radius_m: p.radius,
    p_starts: p.start ?? null, p_ends: p.end ?? null,
    p_vehicle_class: vehicle?.vehicle_class ?? null,
    p_vehicle_length_cm: vehicle?.length_cm ?? null, p_vehicle_width_cm: vehicle?.width_cm ?? null, p_vehicle_height_cm: vehicle?.height_cm ?? null,
    p_max_hourly_paise: p.max ?? null,
    p_covered: p.covered ?? false, p_ev: p.ev ?? false, p_cctv: p.cctv ?? false, p_security: p.guard ?? false, p_instant: p.instant ?? false,
    p_query: p.q ?? null, p_limit: 60,
  });
  if (error) return error.code === "22023" ? jsonError(422, error.message) : dbError(error);

  const results: SearchResult[] = (data ?? []).map((r: Record<string, never>) => {
    const row = r as unknown as SearchResult & { cover_path: string | null; daily_paise: number | null; weekly_paise: number | null; monthly_paise: number | null; weekend_hourly_paise: number | null; long_stay_discount_bps: number };
    return {
      property_id: row.property_id, title: row.title, locality: row.locality, property_type: row.property_type,
      approx_lat: row.approx_lat, approx_lng: row.approx_lng, distance_m: row.distance_m, walk_min: walkMinutes(row.distance_m),
      hourly_paise: row.hourly_paise,
      fee_paise: p.start && p.end ? quotePrice(row, p.start, p.end).feePaise : null,
      covered: row.covered, ev_charging: row.ev_charging, cctv: row.cctv, security_guard: row.security_guard,
      lighting: row.lighting, gated: row.gated, instant_book: row.instant_book, is_demo: row.is_demo,
      cover_url: row.cover_path ? listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, row.cover_path) : null,
      fitting_spaces: row.fitting_spaces, free_spaces: row.free_spaces,
    };
  });
  return NextResponse.json({ results }, { headers: { "cache-control": "private, no-store" } });
}
