import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dbError, jsonError, parseJson } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";
import { listingPatchSchema, type ListingPatch } from "@shared/lib/listing";
import { loadListing } from "@backend/lib/listing-data";

type Ctx = RouteContext<"/api/host/listings/[id]">;

export async function GET(req: Request, ctx: Ctx) {
  const o = await ownedListing(req, (await ctx.params).id);
  if (!o.ok) return o.response;
  return NextResponse.json(await loadListing(o.supabase, o.id));
}

export async function PATCH(req: Request, ctx: Ctx) {
  const o = await ownedListing(req, (await ctx.params).id);
  if (!o.ok) return o.response;
  if (o.property.status === "archived") return jsonError(422, "Archived listings cannot be edited");
  const body = await parseJson(req, listingPatchSchema);
  if (!body.ok) return body.response;
  const err = await applyStep(o.supabase, o.id, body.data);
  if (err) return err;
  const { data: missing } = await o.supabase.rpc("listing_missing_items", { p_property_id: o.id });
  return NextResponse.json({ ok: true, missing: missing ?? [] });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const o = await ownedListing(req, (await ctx.params).id, 20);
  if (!o.ok) return o.response;
  if (!["draft", "rejected"].includes(o.property.status)) {
    return jsonError(422, "Only drafts can be deleted. Archive a listing instead.");
  }
  const { data: imgs } = await o.supabase.from("parking_images").select("storage_path").eq("property_id", o.id);
  const { error } = await o.supabase.from("properties").delete().eq("id", o.id);
  if (error) return dbError(error);
  if (imgs?.length) await o.supabase.storage.from("listing-photos").remove(imgs.map((i) => i.storage_path));
  return NextResponse.json({ ok: true });
}

async function applyStep(sb: SupabaseClient, id: string, patch: ListingPatch): Promise<Response | null> {
  const run = async (p: PromiseLike<{ error: { message: string; code?: string } | null }>) => {
    const { error } = await p;
    return error ? dbError(error) : null;
  };
  switch (patch.step) {
    case "location": {
      const d = patch.data;
      const entrance = d.entrance_lat != null && d.entrance_lng != null ? `SRID=4326;POINT(${d.entrance_lng} ${d.entrance_lat})` : null;
      return (
        (await run(sb.from("properties").update({ property_type: d.property_type, locality: d.locality }).eq("id", id))) ??
        (await run(sb.from("property_private").upsert({
          property_id: id, address_line: d.address_line, landmark: d.landmark ?? null, pincode: d.pincode,
          location: `SRID=4326;POINT(${d.lng} ${d.lat})`, entrance_location: entrance,
        })))
      );
    }
    case "spaces": {
      const { data: existing } = await sb.from("parking_spaces").select("id").eq("property_id", id);
      const keep = new Set(patch.data.spaces.flatMap((s) => (s.id ? [s.id] : [])));
      for (const old of existing ?? []) {
        if (!keep.has(old.id)) {
          const e = await run(sb.from("parking_spaces").delete().eq("id", old.id));
          if (e) return e;
        }
      }
      for (const s of patch.data.spaces) {
        const row = { ...s, property_id: id, max_height_cm: s.max_height_cm ?? null, entrance_width_cm: s.entrance_width_cm ?? null, turning_clearance_cm: s.turning_clearance_cm ?? null };
        const e = s.id
          ? await run(sb.from("parking_spaces").update(row).eq("id", s.id).eq("property_id", id))
          : await run(sb.from("parking_spaces").insert({ ...row, id: undefined }));
        if (e) return e;
      }
      return null;
    }
    case "facilities":
      return run(sb.from("property_facilities").upsert({ property_id: id, ...patch.data }));
    case "availability": {
      const { windows, ...rest } = patch.data;
      return (
        (await run(sb.rpc("set_weekly_schedule", { p_property_id: id, p_windows: windows }))) ??
        (await run(sb.from("properties").update(rest).eq("id", id)))
      );
    }
    case "pricing":
      return run(sb.from("property_pricing").upsert({
        property_id: id, ...patch.data,
        daily_paise: patch.data.daily_paise ?? null, weekly_paise: patch.data.weekly_paise ?? null,
        monthly_paise: patch.data.monthly_paise ?? null, weekend_hourly_paise: patch.data.weekend_hourly_paise ?? null,
      }));
    case "access": {
      const d = patch.data;
      const { data: priv } = await sb.from("property_private").select("property_id").eq("property_id", id).maybeSingle();
      if (!priv) return jsonError(422, "Add the location (step 1) before access details");
      return (
        (await run(sb.from("properties").update({
          access_method: d.access_method, instant_book: d.instant_book, cancellation_policy: d.cancellation_policy,
          house_rules: d.house_rules ?? null, restrictions: d.restrictions ?? null,
        }).eq("id", id))) ??
        (await run(sb.from("property_private").update({
          entry_instructions: d.entry_instructions, gate_code_hint: d.gate_code_hint ?? null,
          emergency_contact_phone: d.emergency_contact_phone ?? null, emergency_procedure: d.emergency_procedure ?? null,
        }).eq("property_id", id)))
      );
    }
    case "declarations":
      return run(sb.from("properties").update(patch.data).eq("id", id));
    case "details":
      return run(sb.from("properties").update(patch.data).eq("id", id));
  }
}
