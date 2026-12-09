import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CardSpace, CardVehicle } from "@/components/spaces/booking-card";
import { SpaceDetails } from "@/components/spaces/space-details";
import { requireOnboarded } from "@/lib/auth";
import { formatPlateInput } from "@/lib/plates";
import { startFromParam } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const num = (v: string | undefined) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(id: string) {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data: p } = await supabase.from("properties")
    .select("id, host_id, title, description, property_type, locality, approx_lat, approx_lng, status, access_method, instant_book, cancellation_policy, house_rules, restrictions, buffer_minutes, min_notice_minutes, is_demo, verified_at")
    .eq("id", id).eq("status", "published").maybeSingle();
  if (!p) return null;
  const [spaces, images, facilities, pricing, schedule, host] = await Promise.all([
    supabase.from("parking_spaces").select("id, label, length_cm, width_cm, max_height_cm, entrance_width_cm, supported_classes, covered").eq("property_id", id).eq("is_active", true).order("label"),
    supabase.from("parking_images").select("id, storage_path, kind, caption").eq("property_id", id).order("sort_order").order("created_at"),
    supabase.from("property_facilities").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("property_pricing").select("*").eq("property_id", id).maybeSingle(),
    supabase.from("availability_schedules").select("weekday, start_time, end_time").eq("property_id", id).order("weekday").order("start_time"),
    supabase.from("public_profiles").select("display_name, created_at").eq("id", p.host_id).maybeSingle(),
  ]);
  if (!pricing.data) return null;
  return { supabase, p, spaces: spaces.data ?? [], images: images.data ?? [], facilities: facilities.data, pricing: pricing.data, schedule: schedule.data ?? [], host: host.data };
}

export async function generateMetadata(props: PageProps<"/spaces/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const d = await load(id);
  return { title: d ? d.p.title : "Space not found" };
}

export default async function SpacePage(props: PageProps<"/spaces/[id]">) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  await requireOnboarded(`/spaces/${id}`);
  const d = await load(id);
  if (!d) notFound();
  const { supabase, p, spaces, images, facilities, pricing, schedule, host } = d;

  const [{ data: vehicles }, { data: savedRow }] = await Promise.all([
    supabase.from("vehicles").select("id, vehicle_class, registration_number, make, model, make_model, length_cm, width_cm, height_cm, is_default").order("created_at"),
    supabase.from("saved_properties").select("property_id").eq("property_id", id).maybeSingle(),
  ]);
  const cardVehicles: CardVehicle[] = (vehicles ?? []).map((v) => ({
    id: v.id, vehicle_class: v.vehicle_class, length_cm: v.length_cm, width_cm: v.width_cm, height_cm: v.height_cm,
    label: `${[v.make, v.model].filter(Boolean).join(" ") || v.make_model} ${formatPlateInput(v.registration_number).slice(-4)}`.trim(),
  }));
  const vParam = one(sp.vehicle);
  const vehicle = cardVehicles.find((v) => v.id === vParam)?.id
    ?? cardVehicles.find((v) => (vehicles ?? []).find((x) => x.id === v.id)?.is_default)?.id ?? cardVehicles[0]?.id ?? null;
  const start = startFromParam(one(sp.start));
  const mins = Math.round(Math.min(Math.max(num(one(sp.mins)) ?? 120, 30), 43200) / 30) * 30;

  // Where the driver is going, if they came from search: for distance and a walking route.
  const dLat = num(one(sp.lat)), dLng = num(one(sp.lng));
  const destLabel = one(sp.place)?.slice(0, 80);
  const dest = dLat != null && dLng != null ? { lat: dLat, lng: dLng } : null;

  const back = new URLSearchParams();
  for (const k of ["lat", "lng", "place", "start", "mins", "vehicle"]) { const v = one(sp[k]); if (v) back.set(k, v); }

  return (
    <SpaceDetails
      p={p} spaces={spaces as CardSpace[]} images={images} facilities={facilities} pricing={pricing} schedule={schedule}
      hostName={host?.display_name ?? null} vehicles={cardVehicles}
      initial={{ start: start.toISOString(), minutes: mins, vehicle }} saved={!!savedRow}
      dest={dest ? { ...dest, label: destLabel } : null} backHref={`/explore${back.size ? `?${back}` : ""}`}
    />
  );
}
