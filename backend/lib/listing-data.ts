import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
export { parseMultirange, parseRange } from "@shared/lib/ranges";

// Rows come straight from PostgREST; columns are documented in the migrations.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export interface ListingBundle {
  property: Row;
  priv: Row | null;
  spaces: Row[];
  images: Row[];
  facilities: Row | null;
  pricing: Row | null;
  schedule: { id: string; weekday: number; start_time: string; end_time: string }[];
  exceptions: { id: string; kind: "blocked" | "open"; during: string; reason: string | null }[];
  missing: string[];
}

/** Everything about one listing that the caller is allowed to see (RLS applies). */
export async function loadListing(supabase: SupabaseClient, id: string): Promise<ListingBundle | null> {
  const { data: property } = await supabase.from("properties").select("*").eq("id", id).maybeSingle();
  if (!property) return null;
  const [priv, spaces, images, facilities, pricing, schedule, exceptions, missing] = await Promise.all([
    supabase.from("property_private").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("parking_spaces").select("*").eq("property_id", id).order("created_at"),
    supabase.from("parking_images").select("*").eq("property_id", id).order("sort_order").order("created_at"),
    supabase.from("property_facilities").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("property_pricing").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("availability_schedules").select("id, weekday, start_time, end_time").eq("property_id", id).order("weekday").order("start_time"),
    supabase.from("availability_exceptions").select("id, kind, during, reason").eq("property_id", id).order("created_at"),
    supabase.rpc("listing_missing_items", { p_property_id: id }),
  ]);
  return {
    property,
    priv: priv.data,
    spaces: spaces.data ?? [],
    images: images.data ?? [],
    facilities: facilities.data,
    pricing: pricing.data,
    schedule: schedule.data ?? [],
    exceptions: exceptions.data ?? [],
    missing: (missing.data as string[] | null) ?? [],
  };
}

export async function commissionBps(supabase: SupabaseClient) {
  const { data } = await supabase.from("platform_config").select("value").eq("key", "commission_bps").maybeSingle();
  return Number(data?.value ?? 1500);
}
