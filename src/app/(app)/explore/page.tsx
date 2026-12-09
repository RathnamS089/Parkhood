import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { ExploreClient, type ExploreInitial } from "@/components/explore/explore-client";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { startFromParam } from "@/lib/search";
import { formatPlateInput } from "@/lib/plates";
import { PLACES, searchPlaces } from "@/content/places";

export const metadata: Metadata = { title: "Explore" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const num = (v: string | undefined) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const DEFAULT_PLACE = PLACES.find((p) => p.name === "JP Nagar Metro") ?? PLACES[0];

export default async function ExplorePage(props: PageProps<"/explore">) {
  const s = await requireOnboarded("/explore");
  const sp = await props.searchParams;
  const supabase = await createClient();
  const [{ data: vehicles }, { data: saved }] = await Promise.all([
    supabase.from("vehicles").select("id, vehicle_class, registration_number, make, model, make_model, is_default").order("created_at"),
    supabase.from("saved_properties").select("property_id"),
  ]);

  // Destination: explicit coordinates, else the landing-page text query, else JP Nagar Metro.
  const lat = num(one(sp.lat)), lng = num(one(sp.lng));
  const q = one(sp.q)?.trim();
  const match = q ? searchPlaces(q, 1)[0] : undefined;
  const inCity = lat != null && lng != null && lat > 12.6 && lat < 13.4 && lng > 77.2 && lng < 78.0;
  const dest = inCity
    ? { lat: lat!, lng: lng!, label: one(sp.place)?.slice(0, 80) || "Pinned spot" }
    : match ? { lat: match.lat, lng: match.lng, label: match.name }
    : { lat: DEFAULT_PLACE.lat, lng: DEFAULT_PLACE.lng, label: DEFAULT_PLACE.name };

  const startDate = startFromParam(one(sp.start));
  const mins = Math.min(Math.max(num(one(sp.mins)) ?? 120, 30), 60 * 24 * 30);

  const list = (vehicles ?? []).map((v) => ({
    id: v.id as string,
    vehicle_class: v.vehicle_class,
    is_default: v.is_default as boolean,
    label: `${[v.make, v.model].filter(Boolean).join(" ") || v.make_model} ${formatPlateInput(v.registration_number).slice(-4)}`.trim(),
  }));
  const vehicleParam = one(sp.vehicle);
  const vehicle = list.find((v) => v.id === vehicleParam)?.id ?? list.find((v) => v.is_default)?.id ?? list[0]?.id ?? null;

  const bool = (k: string) => one(sp[k]) === "true";
  const initial: ExploreInitial = {
    dest,
    start: startDate.toISOString(),
    minutes: Math.round(mins / 30) * 30,
    vehicle,
    radius: Math.min(Math.max(num(one(sp.radius)) ?? 1500, 300), 5000),
    filters: { max: num(one(sp.max)), covered: bool("covered"), ev: bool("ev"), cctv: bool("cctv"), guard: bool("guard"), instant: bool("instant") },
  };

  return (
    <>
      <PageHeader title={`Hi ${s.profile.full_name?.split(" ")[0] ?? "there"}`}
        description={q && !match ? `We couldn't place "${q}" yet, so we started at ${dest.label}. Pick a place below.` : "Where are you heading?"} />
      <ExploreClient vehicles={list} savedIds={(saved ?? []).map((r) => r.property_id as string)} initial={initial} />
    </>
  );
}
