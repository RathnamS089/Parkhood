import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LatLng, ParkingDetails, ParkingSummary, VehicleType } from "@shared/driver/types";
import { publicEnv } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";
import { listingPhotoUrl } from "@shared/lib/listing";
import { supabaseConfigured } from "@shared/lib/env";
import { rateLimit } from "@backend/lib/rate-limit";
import { createAdminClient } from "@backend/lib/supabase/admin";
import { createClient } from "@backend/lib/supabase/server";
import {
  firstNameOf, ratingOf, toParkingDetails, toParkingSummary, vehicleTypeToClass, vehicleTypesOf, type SearchRow, type SummaryExtras,
} from "./driver-parking";

const photoUrl = (path: string) => listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, path);

export class SearchInputError extends Error {}

/**
 * Database access for read-only driver browsing. Browsing stays public (see
 * src/proxy.ts), so signed-out visitors read through the service role. Every
 * query below filters to published listings and published reviews itself, and
 * never reads property_private, so the service role sees nothing RLS would hide.
 */
export async function driverReadContext(req: Request, limit: number):
  Promise<{ ok: true; supabase: SupabaseClient } | { ok: false; status: number; message: string }> {
  if (!supabaseConfigured) return { ok: false, status: 503, message: "Supabase is not configured" };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const who = data.user?.id ?? `ip:${req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"}`;
  if (!rateLimit(`${who}:${new URL(req.url).pathname}`, limit).ok) return { ok: false, status: 429, message: "Too many requests, slow down a little" };
  if (data.user) return { ok: true, supabase };
  if (!serverEnv.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, status: 401, message: "Sign in to search parking" };
  return { ok: true, supabase: createAdminClient() };
}

export interface ListingSearch {
  at: LatLng;
  query?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  vehicleType?: VehicleType | null;
  radiusM?: number;
  maxHourlyPaise?: number | null;
  covered?: boolean;
  cctv?: boolean;
  limit?: number;
}

/** Published listings near a point, via public.search_parking() (RLS and booking overlaps decided in the database). */
export async function searchListings(supabase: SupabaseClient, s: ListingSearch): Promise<ParkingSummary[]> {
  const { data, error } = await supabase.rpc("search_parking", {
    p_lat: s.at.lat, p_lng: s.at.lng, p_radius_m: s.radiusM ?? 3000,
    p_starts: s.startsAt ?? null, p_ends: s.endsAt ?? null,
    p_vehicle_class: vehicleTypeToClass(s.vehicleType),
    p_vehicle_length_cm: null, p_vehicle_width_cm: null, p_vehicle_height_cm: null,
    p_max_hourly_paise: s.maxHourlyPaise ?? null,
    p_covered: s.covered ?? false, p_ev: false, p_cctv: s.cctv ?? false, p_security: false, p_instant: false,
    p_query: s.query ?? null, p_limit: s.limit ?? 60,
  });
  if (error) {
    if (error.code === "22023") throw new SearchInputError(error.message);
    throw new Error(error.message);
  }
  const rows = (data ?? []) as SearchRow[];
  const extras = await summaryExtras(supabase, rows.map((r) => r.property_id));
  const now = Date.now();
  return rows.map((r) => toParkingSummary(r, {
    extras: extras.get(r.property_id), coverUrl: r.cover_path ? photoUrl(r.cover_path) : null,
    startsAt: s.startsAt, endsAt: s.endsAt, now,
  }));
}

/** Vehicle types and review stats for a batch of listings, in two queries. Missing data degrades to empty. */
async function summaryExtras(supabase: SupabaseClient, ids: string[]): Promise<Map<string, SummaryExtras>> {
  const out = new Map<string, SummaryExtras>();
  if (!ids.length) return out;
  const [spaces, reviews] = await Promise.all([
    supabase.from("parking_spaces").select("property_id, supported_classes").in("property_id", ids).eq("is_active", true),
    supabase.from("reviews").select("property_id, overall").in("property_id", ids).eq("direction", "driver_to_host").eq("status", "published"),
  ]);
  for (const id of ids) {
    const sp = (spaces.data ?? []).filter((x) => x.property_id === id);
    const rv = (reviews.data ?? []).filter((x) => x.property_id === id).map((x) => Number(x.overall));
    out.set(id, { vehicle_types: vehicleTypesOf(sp), ...ratingOf(rv) });
  }
  return out;
}

/** One published listing for the details page. Never touches property_private (the exact address). */
export async function loadParkingDetails(supabase: SupabaseClient, id: string): Promise<ParkingDetails | null> {
  const { data: property } = await supabase.from("properties").select("*").eq("id", id).eq("status", "published").maybeSingle();
  if (!property) return null;
  const [spaces, images, facilities, pricing, schedule, reviews] = await Promise.all([
    supabase.from("parking_spaces").select("*").eq("property_id", id).eq("is_active", true).order("created_at"),
    supabase.from("parking_images").select("id, storage_path, kind, caption, sort_order").eq("property_id", id).order("sort_order").order("created_at"),
    supabase.from("property_facilities").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("property_pricing").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("availability_schedules").select("weekday, start_time, end_time").eq("property_id", id).order("weekday").order("start_time"),
    supabase.from("reviews").select("id, booking_id, author_id, overall, ratings, comment, created_at")
      .eq("property_id", id).eq("direction", "driver_to_host").eq("status", "published").order("created_at", { ascending: false }).limit(50),
  ]);
  if (!pricing.data) return null;
  const names = await firstNames([property.host_id, ...(reviews.data ?? []).slice(0, 10).map((r) => r.author_id)]);
  return toParkingDetails({
    property,
    spaces: spaces.data ?? [],
    images: images.data ?? [],
    facilities: facilities.data,
    pricing: pricing.data,
    schedule: schedule.data ?? [],
    reviews: (reviews.data ?? []).map((r) => ({ ...r, author_name: names.get(r.author_id)?.first ?? "Driver" })),
    hostFirstName: names.get(property.host_id)?.first ?? "Host",
    hostJoinedAt: names.get(property.host_id)?.joined ?? null,
    photoUrl,
  });
}

/**
 * Profiles aren't readable by other users (RLS), so first names come through
 * the service role. Only the first word of the name leaves the server.
 */
async function firstNames(ids: string[]): Promise<Map<string, { first: string; joined: string | null }>> {
  const out = new Map<string, { first: string; joined: string | null }>();
  if (!serverEnv.SUPABASE_SERVICE_ROLE_KEY || !ids.length) return out;
  const { data } = await createAdminClient().from("profiles").select("id, full_name, created_at").in("id", [...new Set(ids)]);
  for (const p of data ?? []) out.set(p.id, { first: firstNameOf(p.full_name), joined: p.created_at ?? null });
  return out;
}
