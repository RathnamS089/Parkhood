/**
 * The host workspace's listing form (shared/owner/domain.ts, ListingInput) and the
 * listing tables (properties, property_private, parking_spaces,
 * parking_images, property_facilities, property_pricing,
 * availability_schedules, availability_exceptions), both ways. Pure, so the
 * unit tests cover it; listings.ts does the reads and writes.
 *
 * Where the form has more detail than a column (vehicle types such as EV,
 * "Open parking", the weekly hours as typed), properties.owner_form keeps what
 * the host workspace last saved, and it is used only while it still matches the
 * columns: an edit in Host mode of the ParkFee app always wins.
 */
import { parseRange } from "@shared/lib/ranges";
import {
  OWNER_WEEKDAYS, type OwnerAvailability, type OwnerListing, type OwnerListingInput, type OwnerListingStatus,
  type OwnerPhoto, type OwnerPhotoCategory, type OwnerVerification, type OwnerWeekday,
} from "@shared/owner/types";
import { OwnerFlowError } from "./flow";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export const PROPERTY_TYPES: Record<string, string> = {
  "Independent house": "independent_house", Apartment: "apartment", "Gated community": "villa", "Commercial property": "commercial", Other: "other",
};
const PROPERTY_LABEL: Record<string, string> = Object.fromEntries(Object.entries(PROPERTY_TYPES).map(([k, v]) => [v, k]));

/** Host workspace facility label -> property_facilities column. "Open parking" just means not covered. */
export const FACILITY_COLUMNS: Record<string, string> = {
  "Covered parking": "weather_protection", CCTV: "cctv", Lighting: "lighting", Security: "security_guard", Gate: "gated",
  "EV charging": "ev_charging", "Independent access": "independent_access",
};
export const FACILITY_KEYS = ["cctv", "security_guard", "lighting", "ev_charging", "weather_protection", "independent_access", "gated"] as const;

/** Host workspace vehicle type -> vehicle_class. EV is a powertrain, not a size: on its own it means cars. */
const VEHICLE_CLASSES: Record<string, string[]> = { Hatchback: ["hatchback"], Sedan: ["sedan"], SUV: ["suv", "muv"], Motorcycle: ["two_wheeler"] };
const CLASS_LABEL: Record<string, string> = { hatchback: "Hatchback", sedan: "Sedan", suv: "SUV", muv: "SUV", two_wheeler: "Motorcycle" };

const PHOTO_KIND: Record<OwnerPhotoCategory, string> = { "Parking space": "space", Entrance: "entrance", "Access route": "access_route", Additional: "other" };
const PHOTO_CATEGORY: Record<string, OwnerPhotoCategory> = { space: "Parking space", entrance: "Entrance", access_route: "Access route", other: "Additional" };

export const UNTITLED = "Untitled parking";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/* --------------------------------- checks --------------------------------- */

function fail(message: string): never {
  throw new OwnerFlowError(message, 422, "validation");
}
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const rupees = (paise: number) => "₹" + (paise / 100).toLocaleString("en-IN");

export function checkWeek(week: OwnerWeekday[]) {
  if (week.length !== 7 || new Set(week.map((d) => d.day)).size !== 7 || week.some((d) => !OWNER_WEEKDAYS.includes(d.day))) fail("Include each weekday once.");
  for (const d of week.filter((x) => x.enabled)) {
    if (!HHMM.test(d.opens) || !HHMM.test(d.closes)) fail(`Enter both times for ${d.day}.`);
    if ((!d.overnight && d.opens >= d.closes) || (d.overnight && d.opens < d.closes)) fail(`Check the opening and closing times for ${d.day}.`);
  }
}

export function checkAvailability(a: OwnerAvailability) {
  checkWeek(a.week);
  if (a.blocks.some((b) => !(Date.parse(b.startsAt) < Date.parse(b.endsAt)))) fail("A blocked period must end after it begins.");
  if (!Number.isInteger(a.noticeMinutes) || a.noticeMinutes < 0 || a.noticeMinutes > 10080) fail("Set a notice period from 0 to 10,080 minutes (a week).");
  if (!Number.isInteger(a.bufferMinutes) || a.bufferMinutes < 0 || a.bufferMinutes > 240) fail("Set a gap between bookings from 0 to 240 minutes.");
}

const between = (v: number, lo: number, hi: number) => v >= lo && v <= hi;

/**
 * The limits the database holds the listing to, as messages for the owner.
 * A draft may leave things out; whatever it does give must fit.
 */
export function checkListingInput(input: OwnerListingInput, intent: "draft" | "submit" | "edit") {
  const t = input.title.trim();
  if (t && t.length < 3) fail("Use at least 3 characters for the title.");
  if (input.address.trim() && input.address.trim().length < 5) fail("Enter the full address.");
  if (input.capacity && (!Number.isInteger(input.capacity) || !between(input.capacity, 1, 50))) fail("Set from 1 to 50 bays.");
  if (input.length && !between(input.length, 1.5, 15)) fail("Bay length must be between 1.5 m and 15 m.");
  if (input.width && !between(input.width, 0.8, 6)) fail("Bay width must be between 0.8 m and 6 m.");
  if (input.clearance && !between(input.clearance, 1, 6)) fail("Height clearance must be between 1 m and 6 m.");
  if (input.entranceWidth && !between(input.entranceWidth, 0.8, 10)) fail("Entrance width must be between 0.8 m and 10 m.");
  if (input.hourlyPaise && !between(input.hourlyPaise, 500, 100_000)) fail(`Set an hourly price between ${rupees(500)} and ${rupees(100_000)}.`);
  if (input.dailyPaise != null && !between(input.dailyPaise, 1000, 500_000)) fail(`Set a daily price between ${rupees(1000)} and ${rupees(500_000)}, or leave it empty.`);
  if (input.monthlyPaise != null && !between(input.monthlyPaise, 10_000, 5_000_000)) fail(`Set a monthly price between ${rupees(10_000)} and ${rupees(5_000_000)}, or leave it empty.`);
  if (input.minMinutes && !between(input.minMinutes, 30, 43_200)) fail("The shortest booking must be from 30 minutes to 30 days.");
  if (input.maxMinutes && !between(input.maxMinutes, 60, 132_480)) fail("The longest booking must be from 1 hour to 92 days.");
  if (input.minMinutes && input.maxMinutes && input.maxMinutes < input.minMinutes) fail("The longest booking must be at least the shortest.");
  if (input.gateInstructions.trim().length > 200) fail("Keep the gate instructions to 200 characters.");
  if (input.restrictions.trim().length > 1000) fail("Keep the restrictions to 1,000 characters.");
  if ((input.latitude == null) !== (input.longitude == null)) fail("Drop the pin on the map again.");
  if (intent !== "draft") checkAvailability(input.availability);
  if (intent === "submit") {
    if (!input.permission) fail("Confirm that you are allowed to list this property.");
    if (input.latitude == null || !input.address.trim() || !input.area.trim()) fail("Add the address and locality, and drop the pin on the map.");
    if (!input.length || !input.width) fail("Add the bay length and width.");
    if (!input.hourlyPaise) fail("Set an hourly price.");
  }
}

/* ---------------------------- form -> database ---------------------------- */

export function vehicleClasses(vehicles: string[]) {
  const out = new Set(vehicles.flatMap((v) => VEHICLE_CLASSES[v] ?? []));
  if (!out.size && vehicles.includes("EV")) ["hatchback", "sedan"].forEach((c) => out.add(c));
  return [...out].sort();
}

export function facilityRow(facilities: string[]) {
  const on = new Set(facilities.map((f) => FACILITY_COLUMNS[f]).filter(Boolean));
  return Object.fromEntries(FACILITY_KEYS.map((k) => [k, on.has(k)])) as Record<(typeof FACILITY_KEYS)[number], boolean>;
}

export interface Window { weekday: number; start_time: string; end_time: string }

/**
 * Weekly hours as schedule windows (weekday 0 = Sunday, Asia/Kolkata wall
 * clock). The database reads an end at or before the start as the next day;
 * a 24-hour overnight day becomes two windows.
 */
export function weekToWindows(week: OwnerWeekday[]): Window[] {
  const out: Window[] = [];
  for (const d of week) {
    if (!d.enabled) continue;
    const wd = (OWNER_WEEKDAYS.indexOf(d.day) + 1) % 7;
    if (d.overnight && d.opens === d.closes) {
      out.push({ weekday: wd, start_time: d.opens, end_time: "24:00" });
      if (d.opens !== "00:00") out.push({ weekday: (wd + 1) % 7, start_time: "00:00", end_time: d.closes });
    } else out.push({ weekday: wd, start_time: d.opens, end_time: d.closes });
  }
  return out;
}

const hhmm = (t: string) => t.slice(0, 5);
const windowKey = (w: Window) => `${w.weekday}|${hhmm(w.start_time)}|${hhmm(w.end_time)}`;
const sameWindows = (a: Window[], b: Window[]) => a.map(windowKey).sort().join(",") === b.map(windowKey).sort().join(",");

/** The schedule as the host workspace's week: the first window of each day. */
export function windowsToWeek(windows: Window[]): OwnerWeekday[] {
  return OWNER_WEEKDAYS.map((day, i) => {
    const w = windows.filter((x) => x.weekday === (i + 1) % 7).sort((a, b) => a.start_time.localeCompare(b.start_time))[0];
    if (!w) return { day, enabled: false, opens: "09:00", closes: "18:00", overnight: false };
    const opens = hhmm(w.start_time);
    const end = hhmm(w.end_time);
    const closes = end === "24:00" ? "00:00" : end;
    return { day, enabled: true, opens, closes, overnight: end === "24:00" || closes <= opens };
  });
}

export function photoPathAllowed(path: string, ownerId: string) {
  return path.startsWith(`${ownerId}/`) && !path.includes("..") && /^[A-Za-z0-9._/-]{10,300}$/.test(path);
}

export function photoRows(photos: OwnerPhoto[], ownerId: string, propertyId: string) {
  return photos.map((p, i) => {
    if (!p.storagePath || !photoPathAllowed(p.storagePath, ownerId)) fail("Upload the photos again, then save.");
    return {
      ...(isUuid(p.id) ? { id: p.id } : {}),
      property_id: propertyId, storage_path: p.storagePath, kind: PHOTO_KIND[p.category] ?? "other", sort_order: i,
    };
  });
}

/** What owner_form keeps: the form's own words for fields without an exact column. */
export const ownerForm = (input: OwnerListingInput) => ({ v: 1, vehicles: input.vehicles, facilities: input.facilities, week: input.availability.week });

export const accessMethod = (access: OwnerListingInput["access"], current?: string | null) =>
  access === "self_service" ? "open_access" : current === "security_assisted" ? "security_assisted" : "host_assisted";

const cm = (m: number) => Math.round(m * 100);
export function spaceSpec(input: OwnerListingInput) {
  return {
    length_cm: cm(input.length), width_cm: cm(input.width),
    max_height_cm: input.clearance ? cm(input.clearance) : null, entrance_width_cm: input.entranceWidth ? cm(input.entranceWidth) : null,
    supported_classes: vehicleClasses(input.vehicles), covered: input.facilities.includes("Covered parking"),
  };
}

/* ---------------------------- database -> form ---------------------------- */

export interface ListingRows {
  property: Row;
  priv: Row | null;
  spaces: Row[];
  images: Row[];
  facilities: Row | null;
  pricing: Row | null;
  schedule: Window[];
  exceptions: Row[];
}

export function listingStatus(p: Row): { status: OwnerListingStatus; verification: OwnerVerification } {
  const verification: OwnerVerification = p.verified_at ? "approved" : p.status === "pending_verification" ? "pending" : p.status === "rejected" ? "rejected" : "unsubmitted";
  const status: OwnerListingStatus = ({ draft: "draft", rejected: "draft", pending_verification: "pending", published: "live", paused: "paused", archived: "archived" } as const)[p.status as string] ?? "draft";
  return { status, verification };
}

const photoUrl = (supabaseUrl: string, path: string) =>
  `${supabaseUrl}/storage/v1/object/public/listing-photos/${path.split("/").map(encodeURIComponent).join("/")}`;
const metres = (v: unknown) => (typeof v === "number" ? v / 100 : 0);
const sameSet = (a: string[], b: string[]) => [...new Set(a)].sort().join() === [...new Set(b)].sort().join();

export function toOwnerListing(r: ListingRows, opts: { supabaseUrl: string; vacation: boolean }): OwnerListing {
  const p = r.property;
  const form = (p.owner_form ?? null) as { vehicles?: string[]; facilities?: string[]; week?: OwnerWeekday[] } | null;
  const active = r.spaces.filter((s) => s.is_active);
  const first = active[0];
  const classes = [...new Set(active.flatMap((s) => (s.supported_classes as string[]) ?? []))];
  const fac = r.facilities ?? {};
  const covered = Boolean(fac.weather_protection) || active.some((s) => s.covered);

  const derivedVehicles = [...new Set(classes.map((c) => CLASS_LABEL[c]).filter(Boolean))];
  const vehicles = form?.vehicles && sameSet(vehicleClasses(form.vehicles), classes) ? form.vehicles : derivedVehicles;
  const derivedFacilities = [
    ...Object.entries(FACILITY_COLUMNS).filter(([label, col]) => (label === "Covered parking" ? covered : fac[col])).map(([label]) => label),
    ...(covered ? [] : ["Open parking"]),
  ];
  const formFacilitiesMatch = form?.facilities
    && FACILITY_KEYS.every((k) => facilityRow(form.facilities!)[k] === Boolean(k === "weather_protection" ? covered : fac[k]));
  const facilities = formFacilitiesMatch ? form!.facilities! : derivedFacilities;
  const week = form?.week && sameWindows(weekToWindows(form.week), r.schedule) ? form.week : windowsToWeek(r.schedule);

  const blocks = r.exceptions.filter((e) => e.kind === "blocked").flatMap((e) => {
    const range = parseRange(String(e.during));
    return range ? [{ id: String(e.id), startsAt: range.start, endsAt: range.end }] : [];
  });
  const photos: OwnerPhoto[] = r.images.map((i) => ({
    id: String(i.id), url: photoUrl(opts.supabaseUrl, i.storage_path), category: PHOTO_CATEGORY[i.kind] ?? "Additional", storagePath: i.storage_path,
  }));
  const { status, verification } = listingStatus(p);
  return {
    id: p.id, ownerId: p.host_id, status, verification, updatedAt: p.updated_at, rejectionReason: p.rejection_reason ?? null,
    title: p.title === UNTITLED ? "" : p.title, description: p.description ?? "",
    address: r.priv?.address_line ?? "", area: p.locality ?? "", entranceLocation: r.priv?.landmark ?? "",
    latitude: r.priv?.lat ?? null, longitude: r.priv?.lng ?? null,
    propertyType: PROPERTY_LABEL[p.property_type] ?? "",
    capacity: active.length, length: metres(first?.length_cm), width: metres(first?.width_cm),
    clearance: metres(first?.max_height_cm), entranceWidth: metres(first?.entrance_width_cm),
    vehicles, facilities, photos,
    hourlyPaise: r.pricing?.hourly_paise ?? 0, dailyPaise: r.pricing?.daily_paise ?? null, monthlyPaise: r.pricing?.monthly_paise ?? null,
    minMinutes: r.pricing?.min_duration_minutes ?? 60, maxMinutes: r.pricing?.max_duration_minutes ?? 720,
    availability: { week, blocks, vacation: opts.vacation, bufferMinutes: p.buffer_minutes ?? 15, noticeMinutes: p.min_notice_minutes ?? 30 },
    access: p.access_method === "open_access" ? "self_service" : "owner_assisted",
    entryInstructions: r.priv?.entry_instructions ?? "", gateInstructions: r.priv?.gate_code_hint ?? "",
    restrictions: p.restrictions ?? "", autoApprove: Boolean(p.instant_book),
    permission: Boolean(p.declared_owner_or_permitted && p.declared_accurate && p.declared_not_public_land),
  };
}

/** listing_missing_items() codes, as the host workspace's words. */
const MISSING: Record<string, string> = {
  title: "a title of at least 8 characters",
  description: "a description of at least 40 characters",
  location: "the address, locality and map pin",
  spaces: "the bay size and vehicle types",
  photo_space: "a photo of the parking space",
  photo_entrance: "a photo of the entrance",
  availability: "weekly hours",
  pricing: "an hourly price",
  access: "entry instructions of at least 10 characters",
  declarations: "your confirmation that you may list this property",
};

export function missingMessage(codes: string[]) {
  const items = codes.map((c) => MISSING[c] ?? c);
  return items.length ? `Before ParkFee can review it, add ${items.join(", ")}.` : "";
}
