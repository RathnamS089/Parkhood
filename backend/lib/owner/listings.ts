import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { publicEnv } from "@shared/lib/env";
import { OWNER_WEEKDAYS, type OwnerAvailability, type OwnerListing, type OwnerListingInput } from "@shared/owner/types";
import { OwnerFlowError } from "./flow";
import {
  PROPERTY_TYPES, UNTITLED, accessMethod, checkAvailability, checkListingInput, facilityRow, isUuid, missingMessage,
  ownerForm, photoRows, spaceSpec, toOwnerListing, weekToWindows, type ListingRows, type Row, type Window,
} from "./listing-map";

/**
 * The owner's spaces in shared mode, read and written with a client acting as
 * the owner (RLS and the listing guards in the database apply: they can only
 * touch their own spaces, can't verify them, and can't take away time or bays
 * that drivers have booked). Mapping: listing-map.ts.
 */

const weekday = z.object({ day: z.enum(OWNER_WEEKDAYS), enabled: z.boolean(), opens: z.string().max(5), closes: z.string().max(5), overnight: z.boolean() });
export const availabilitySchema = z.object({
  week: z.array(weekday).length(7),
  blocks: z.array(z.object({ id: z.string().max(64), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }) })).max(100),
  vacation: z.boolean(),
  bufferMinutes: z.number().int().min(0).max(10080),
  noticeMinutes: z.number().int().min(0).max(10080),
});
const money = z.number().int().min(0).max(100_000_000);
export const listingInputSchema = z.object({
  title: z.string().max(100), description: z.string().max(2000), address: z.string().max(300), area: z.string().max(80),
  entranceLocation: z.string().max(200), latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(),
  propertyType: z.string().max(40), capacity: z.number().int().min(0).max(50),
  length: z.number().min(0).max(50), width: z.number().min(0).max(50), clearance: z.number().min(0).max(50), entranceWidth: z.number().min(0).max(50),
  vehicles: z.array(z.string().max(30)).max(10), facilities: z.array(z.string().max(40)).max(20),
  photos: z.array(z.object({
    id: z.string().max(64), url: z.string().max(4096).optional().default(""),
    category: z.enum(["Parking space", "Entrance", "Access route", "Additional"]), storagePath: z.string().max(300).optional(),
  })).max(12),
  hourlyPaise: money, dailyPaise: money.nullable(), monthlyPaise: money.nullable(),
  minMinutes: z.number().int().min(0).max(132_480), maxMinutes: z.number().int().min(0).max(132_480),
  availability: availabilitySchema,
  access: z.enum(["self_service", "owner_assisted"]),
  entryInstructions: z.string().max(2000), gateInstructions: z.string().max(1200), restrictions: z.string().max(1200),
  autoApprove: z.boolean(), permission: z.boolean(),
});

type DbError = { message: string; code?: string } | null;

/** A database refusal as a message for the owner. The guards raise plain sentences; constraint names are not for people. */
export function dbFail(error: NonNullable<DbError>): OwnerFlowError {
  if (error.code === "42501") return new OwnerFlowError("That change isn't allowed for this space.", 403, "forbidden");
  const plain = error.code === "23514" || error.code === "P0001";
  if (plain && !/violates|constraint|relation/i.test(error.message)) return new OwnerFlowError(error.message.replace(/^Listing is incomplete: .*/, "This space isn't complete yet."), 422, "rejected");
  if (error.code === "23505") return new OwnerFlowError("Two bays or photos clash. Reload and try again.", 409, "conflict");
  if (error.code === "23P01") return new OwnerFlowError("That overlaps a booking. Choose a different time.", 409, "conflict");
  return new OwnerFlowError("Check the details and try again.", 422, "validation");
}

async function must(p: PromiseLike<{ error: DbError }>) {
  const { error } = await p;
  if (error) throw dbFail(error);
}

async function vacationOf(sb: SupabaseClient, hostId: string) {
  const { data } = await sb.from("hosts").select("vacation_mode").eq("user_id", hostId).maybeSingle();
  return Boolean(data?.vacation_mode);
}

/** The owner's spaces (or some of them), newest first, in the host workspace's shape. */
export async function loadOwnerListings(sb: SupabaseClient, hostId: string, ids?: string[]): Promise<OwnerListing[]> {
  let q = sb.from("properties").select("*").eq("host_id", hostId).order("created_at", { ascending: false });
  if (ids) q = q.in("id", ids);
  const { data: props, error } = await q;
  if (error) throw dbFail(error);
  if (!props?.length) return [];
  const pid = props.map((p) => p.id as string);
  const [priv, spaces, images, facilities, pricing, schedule, exceptions, vacation] = await Promise.all([
    sb.from("property_private").select("property_id, address_line, landmark, lat, lng, entry_instructions, gate_code_hint").in("property_id", pid),
    sb.from("parking_spaces").select("*").in("property_id", pid).order("created_at"),
    sb.from("parking_images").select("id, property_id, storage_path, kind, sort_order").in("property_id", pid).order("sort_order").order("created_at"),
    sb.from("property_facilities").select("*").in("property_id", pid),
    sb.from("property_pricing").select("*").in("property_id", pid),
    sb.from("availability_schedules").select("property_id, weekday, start_time, end_time").in("property_id", pid),
    sb.from("availability_exceptions").select("id, property_id, kind, during").in("property_id", pid).order("created_at"),
    vacationOf(sb, hostId),
  ]);
  const by = <T extends Row>(rows: T[] | null, id: string) => (rows ?? []).filter((r) => r.property_id === id);
  const supabaseUrl = publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return props.map((property) => {
    const rows: ListingRows = {
      property,
      priv: by(priv.data, property.id)[0] ?? null,
      spaces: by(spaces.data, property.id),
      images: by(images.data, property.id),
      facilities: by(facilities.data, property.id)[0] ?? null,
      pricing: by(pricing.data, property.id)[0] ?? null,
      schedule: by(schedule.data, property.id) as unknown as Window[],
      exceptions: by(exceptions.data, property.id),
    };
    return toOwnerListing(rows, { supabaseUrl, vacation });
  });
}

async function loadOne(sb: SupabaseClient, hostId: string, id: string) {
  const [listing] = await loadOwnerListings(sb, hostId, [id]);
  if (!listing) throw new OwnerFlowError("This parking space could not be found.", 404, "not_found");
  return listing;
}

async function ownedProperty(sb: SupabaseClient, hostId: string, id: string) {
  if (!isUuid(id)) throw new OwnerFlowError("This parking space could not be found.", 404, "not_found");
  const { data } = await sb.from("properties").select("id, host_id, status, access_method").eq("id", id).maybeSingle();
  if (!data || data.host_id !== hostId) throw new OwnerFlowError("This parking space could not be found.", 404, "not_found");
  return data as { id: string; host_id: string; status: string; access_method: string };
}

/** Bays: the first `capacity` stay (or come back), extra ones are switched off (the guard refuses if they're booked). */
async function syncSpaces(sb: SupabaseClient, propertyId: string, input: OwnerListingInput) {
  if (!input.capacity || !input.length || !input.width) return;
  const spec = spaceSpec(input);
  const { data: existing } = await sb.from("parking_spaces").select("id, label, is_active").eq("property_id", propertyId).order("created_at");
  const all = existing ?? [];
  const order = [...all.filter((s) => s.is_active), ...all.filter((s) => !s.is_active)];
  const labels = new Set(all.map((s) => String(s.label).toLowerCase()));
  for (let i = 0; i < Math.max(input.capacity, order.length); i++) {
    const s = order[i];
    if (i < input.capacity && s) await must(sb.from("parking_spaces").update({ ...spec, is_active: true }).eq("id", s.id));
    else if (i < input.capacity) {
      let n = i + 1;
      while (labels.has(`space ${n}`)) n += 1;
      labels.add(`space ${n}`);
      await must(sb.from("parking_spaces").insert({ ...spec, property_id: propertyId, label: `Space ${n}`, is_active: true }));
    } else if (s?.is_active) await must(sb.from("parking_spaces").update({ is_active: false }).eq("id", s.id));
  }
}

/** Blocked periods: the host workspace's list replaces the blocked exceptions (extra open time added in the ParkFee app stays). */
async function syncBlocks(sb: SupabaseClient, propertyId: string, blocks: OwnerAvailability["blocks"]) {
  const { data: existing } = await sb.from("availability_exceptions").select("id, during").eq("property_id", propertyId).eq("kind", "blocked");
  const want = new Map(blocks.map((b) => [b.id, b]));
  const keep = new Set<string>();
  for (const e of existing ?? []) {
    const b = want.get(String(e.id));
    if (b && sameRange(String(e.during), b.startsAt, b.endsAt)) keep.add(String(e.id));
    else await must(sb.from("availability_exceptions").delete().eq("id", e.id));
  }
  for (const b of blocks) {
    if (keep.has(b.id)) continue;
    await must(sb.from("availability_exceptions").insert({
      ...(isUuid(b.id) ? { id: b.id } : {}), property_id: propertyId, kind: "blocked",
      during: `[${new Date(b.startsAt).toISOString()},${new Date(b.endsAt).toISOString()})`, reason: "Blocked in the host workspace",
    }));
  }
}

function sameRange(during: string, startsAt: string, endsAt: string) {
  const m = during.match(/^[[(]"?([^",]+)"?,"?([^")\]]+)"?[)\]]$/);
  if (!m) return false;
  const t = (s: string) => Date.parse(s.trim().replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  return t(m[1]) === Date.parse(startsAt) && t(m[2]) === Date.parse(endsAt);
}

async function syncPhotos(sb: SupabaseClient, hostId: string, propertyId: string, input: OwnerListingInput) {
  const rows = photoRows(input.photos, hostId, propertyId);
  const { data: existing } = await sb.from("parking_images").select("id, storage_path").eq("property_id", propertyId);
  const keepPaths = new Set(rows.map((r) => r.storage_path));
  const gone = (existing ?? []).filter((e) => !keepPaths.has(e.storage_path));
  if (gone.length) {
    await must(sb.from("parking_images").delete().in("id", gone.map((g) => g.id)));
    // Best effort: the files are the owner's own (their folder), so they may remove them.
    await sb.storage.from("listing-photos").remove(gone.map((g) => g.storage_path)).catch(() => undefined);
  }
  const byPath = new Map((existing ?? []).map((e) => [e.storage_path as string, e.id as string]));
  for (const r of rows) {
    const id = byPath.get(r.storage_path);
    if (id) await must(sb.from("parking_images").update({ kind: r.kind, sort_order: r.sort_order }).eq("id", id));
    else await must(sb.from("parking_images").insert(r));
  }
}

/** Weekly hours, gaps and notice (and the owner's vacation mode, which covers all their spaces). */
async function writeAvailability(sb: SupabaseClient, hostId: string, propertyId: string, a: OwnerAvailability) {
  await must(sb.rpc("set_weekly_schedule", { p_property_id: propertyId, p_windows: weekToWindows(a.week) }));
  await syncBlocks(sb, propertyId, a.blocks);
  await must(sb.from("properties").update({ buffer_minutes: a.bufferMinutes, min_notice_minutes: a.noticeMinutes }).eq("id", propertyId));
  if (a.vacation !== (await vacationOf(sb, hostId))) await must(sb.from("hosts").update({ vacation_mode: a.vacation }).eq("user_id", hostId));
}

/**
 * Create or update a space from the host workspace's form. "draft" saves what is
 * there; "submit" also sends it to ParkFee for review (submit_listing checks
 * it is complete); "edit" saves changes to a space that is live or in review.
 * Not one transaction: a refusal part way (say, a block over a booking)
 * leaves the earlier parts saved, and the message says what to fix.
 */
export async function saveOwnerListing(
  sb: SupabaseClient,
  input: { hostId: string; id?: string; listing: OwnerListingInput; intent: "draft" | "submit" | "edit" },
): Promise<OwnerListing> {
  const { hostId, listing: f, intent } = input;
  checkListingInput(f, intent);
  if (f.propertyType && !PROPERTY_TYPES[f.propertyType]) throw new OwnerFlowError("Choose a property type from the list.", 422, "validation");

  let current: { id: string; status: string; access_method: string | null };
  if (input.id) {
    current = await ownedProperty(sb, hostId, input.id);
    if (current.status === "archived") throw new OwnerFlowError("Archived spaces cannot be edited.", 409, "archived");
  } else {
    const { count } = await sb.from("properties").select("id", { count: "exact", head: true }).eq("host_id", hostId).eq("status", "draft");
    if ((count ?? 0) >= 10) throw new OwnerFlowError("Finish or archive one of your 10 drafts first.", 409, "too_many_drafts");
    const { data, error } = await sb.from("properties").insert({ host_id: hostId }).select("id, status, access_method").single();
    if (error) throw error.code === "42501" ? new OwnerFlowError("Turn on hosting for this account first.", 403, "forbidden") : dbFail(error);
    current = data;
  }
  const id = current.id;
  const title = f.title.trim();

  await must(sb.from("properties").update({
    title: title.length >= 3 ? title : UNTITLED, description: f.description.trim() || null,
    ...(f.propertyType ? { property_type: PROPERTY_TYPES[f.propertyType] } : {}),
    locality: f.area.trim() || null, access_method: accessMethod(f.access, current.access_method),
    instant_book: f.autoApprove, restrictions: f.restrictions.trim() || null,
    declared_owner_or_permitted: f.permission, declared_accurate: f.permission, declared_not_public_land: f.permission,
    owner_form: ownerForm(f),
  }).eq("id", id));

  const text = {
    landmark: f.entranceLocation.trim() || null, entry_instructions: f.entryInstructions.trim() || null,
    gate_code_hint: f.gateInstructions.trim() || null,
  };
  if (f.latitude != null && f.longitude != null && f.address.trim().length >= 5) {
    await must(sb.from("property_private").upsert({
      property_id: id, address_line: f.address.trim(), location: `SRID=4326;POINT(${f.longitude} ${f.latitude})`, ...text,
    }));
  } else {
    // No pin yet: keep what can be kept (the address needs the pin).
    await must(sb.from("property_private").update(text).eq("property_id", id));
  }

  await syncSpaces(sb, id, f);
  await must(sb.from("property_facilities").upsert({ property_id: id, ...facilityRow(f.facilities) }));
  if (f.hourlyPaise) {
    await must(sb.from("property_pricing").upsert({
      property_id: id, hourly_paise: f.hourlyPaise, daily_paise: f.dailyPaise, monthly_paise: f.monthlyPaise,
      min_duration_minutes: f.minMinutes || 60, max_duration_minutes: Math.max(f.maxMinutes || 720, f.minMinutes || 60, 60),
    }));
  }
  if (intent !== "draft" || f.availability.week.some((d) => d.enabled)) {
    try {
      checkAvailability(f.availability);
      await writeAvailability(sb, hostId, id, f.availability);
    } catch (e) {
      if (intent !== "draft") throw e;
    }
  }
  await syncPhotos(sb, hostId, id, f);

  if (intent === "submit" && ["draft", "rejected"].includes(current.status)) {
    const { data: missing } = await sb.rpc("listing_missing_items", { p_property_id: id });
    const codes = (missing as string[] | null) ?? [];
    if (codes.length) throw new OwnerFlowError(missingMessage(codes), 422, "incomplete");
    await must(sb.rpc("submit_listing", { p_property_id: id, p_document_paths: [], p_notes: "Sent from the host workspace" }));
  }
  return loadOne(sb, hostId, id);
}

/** Weekly hours and blocked time on their own (the host workspace's calendar). */
export async function saveOwnerAvailability(sb: SupabaseClient, hostId: string, id: string, a: OwnerAvailability) {
  checkAvailability(a);
  const current = await ownedProperty(sb, hostId, id);
  if (current.status === "archived") throw new OwnerFlowError("Archived spaces cannot be edited.", 409, "archived");
  await writeAvailability(sb, hostId, id, a);
  const { data: form } = await sb.from("properties").select("owner_form").eq("id", id).single();
  await must(sb.from("properties").update({ owner_form: { ...(form?.owner_form ?? { v: 1 }), week: a.week } }).eq("id", id));
  return loadOne(sb, hostId, id);
}

const STATUS = { live: "published", paused: "paused", archived: "archived" } as const;

/** Pause, resume (approved spaces only) or archive (not while drivers have upcoming bookings). */
export async function setOwnerListingStatus(sb: SupabaseClient, hostId: string, id: string, status: keyof typeof STATUS) {
  const current = await ownedProperty(sb, hostId, id);
  if (current.status === "archived") throw new OwnerFlowError("This space is already archived.", 409, "archived");
  if (status === "live" && current.status === "pending_verification") throw new OwnerFlowError("ParkFee is still reviewing this space.", 409, "in_review");
  if (status === "live" && !["published", "paused"].includes(current.status)) throw new OwnerFlowError("This space must be approved before it can go live.", 409, "not_approved");
  if (status === "paused" && current.status !== "published") throw new OwnerFlowError("Only live spaces can be paused.", 409, "not_live");
  if (STATUS[status] !== current.status) await must(sb.from("properties").update({ status: STATUS[status] }).eq("id", id));
  return loadOne(sb, hostId, id);
}
