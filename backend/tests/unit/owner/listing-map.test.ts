/**
 * The host workspace's listing form <-> the listing tables (listing-map.ts). The
 * writes themselves go through Supabase with the owner's session; the SQL
 * meaning of the weekly windows is covered by backend/tests/db/owner-workspace.test.ts.
 */
import { describe, expect, it } from "vitest";
import {
  accessMethod, checkListingInput, facilityRow, listingStatus, missingMessage, ownerForm, photoRows, spaceSpec, toOwnerListing,
  vehicleClasses, weekToWindows, windowsToWeek, type ListingRows,
} from "@backend/lib/owner/listing-map";
import { OWNER_WEEKDAYS, type OwnerListingInput, type OwnerWeekday } from "@shared/owner/types";

const OWNER = "11111111-1111-4111-8111-111111111111";
const PID = "22222222-2222-4222-8222-222222222222";

const week = (over: Partial<Record<OwnerWeekday["day"], Partial<OwnerWeekday>>> = {}): OwnerWeekday[] =>
  OWNER_WEEKDAYS.map((day, i) => ({ day, enabled: i < 5, opens: "09:00", closes: "18:00", overnight: false, ...over[day] }));

function input(over: Partial<OwnerListingInput> = {}): OwnerListingInput {
  return {
    title: "Covered driveway near Indiranagar metro", description: "A covered driveway bay with CCTV, two minutes from the metro station.",
    address: "12, 5th Cross, HAL 2nd Stage", area: "Indiranagar", entranceLocation: "Black gate off 12th Main",
    latitude: 12.9719, longitude: 77.6412, propertyType: "Independent house", capacity: 2, length: 5.5, width: 2.7, clearance: 2.4, entranceWidth: 3.2,
    vehicles: ["Hatchback", "Sedan", "EV"], facilities: ["Covered parking", "CCTV", "Gate"],
    photos: [{ id: "33333333-3333-4333-8333-333333333333", url: "", category: "Parking space", storagePath: `${OWNER}/33333333.webp` }],
    hourlyPaise: 8000, dailyPaise: 55000, monthlyPaise: null, minMinutes: 60, maxMinutes: 720,
    availability: { week: week(), blocks: [], vacation: false, bufferMinutes: 15, noticeMinutes: 30 },
    access: "owner_assisted", entryInstructions: "Pull up to the black gate and ring the bell.", gateInstructions: "Press the button marked Parking.",
    restrictions: "Keep the walkway clear.", autoApprove: false, permission: true, ...over,
  };
}

/** What listings.ts writes for this input, read back as the database returns it. */
function rowsFor(f: OwnerListingInput, over: Partial<ListingRows> = {}): ListingRows {
  const spec = spaceSpec(f);
  return {
    property: {
      id: PID, host_id: OWNER, title: f.title, description: f.description, property_type: "independent_house", locality: f.area,
      status: "published", verified_at: "2027-01-01T00:00:00Z", access_method: accessMethod(f.access), instant_book: f.autoApprove,
      restrictions: f.restrictions, buffer_minutes: 15, min_notice_minutes: 30, declared_owner_or_permitted: true, declared_accurate: true,
      declared_not_public_land: true, updated_at: "2027-01-02T00:00:00Z", rejection_reason: null, owner_form: ownerForm(f),
    },
    priv: { address_line: f.address, landmark: f.entranceLocation, lat: f.latitude, lng: f.longitude, entry_instructions: f.entryInstructions, gate_code_hint: f.gateInstructions },
    spaces: Array.from({ length: f.capacity }, (_, i) => ({ id: `s${i}`, label: `Space ${i + 1}`, is_active: true, ...spec })),
    images: [{ id: "33333333-3333-4333-8333-333333333333", storage_path: `${OWNER}/33333333.webp`, kind: "space" }],
    facilities: facilityRow(f.facilities),
    pricing: { hourly_paise: f.hourlyPaise, daily_paise: f.dailyPaise, monthly_paise: f.monthlyPaise, min_duration_minutes: 60, max_duration_minutes: 720 },
    schedule: weekToWindows(f.availability.week).map((w) => ({ ...w, start_time: `${w.start_time}:00`, end_time: `${w.end_time}:00` })),
    exceptions: [],
    ...over,
  };
}

describe("weekly hours", () => {
  it("maps Monday-first days to Sunday-first windows and back", () => {
    const w = weekToWindows(week());
    expect(w).toHaveLength(5);
    expect(w[0]).toEqual({ weekday: 1, start_time: "09:00", end_time: "18:00" });
    expect(windowsToWeek(w)).toEqual(week());
  });

  it("keeps overnight days, and splits a 24-hour overnight day in two", () => {
    const w = weekToWindows(week({ Sat: { enabled: true, opens: "20:00", closes: "06:00", overnight: true }, Sun: { enabled: true, opens: "07:00", closes: "07:00", overnight: true } }));
    expect(w).toContainEqual({ weekday: 6, start_time: "20:00", end_time: "06:00" });
    expect(w).toContainEqual({ weekday: 0, start_time: "07:00", end_time: "24:00" });
    expect(w).toContainEqual({ weekday: 1, start_time: "00:00", end_time: "07:00" });
    // Read back without the host workspace's own copy: Saturday is overnight, the 24-hour Sunday shows as overnight to midnight.
    const back = windowsToWeek(w);
    expect(back[5]).toEqual({ day: "Sat", enabled: true, opens: "20:00", closes: "06:00", overnight: true });
    expect(back[6]).toEqual({ day: "Sun", enabled: true, opens: "07:00", closes: "00:00", overnight: true });
  });
});

describe("toOwnerListing", () => {
  it("reads back what the host workspace saved, EV and all, in metres", () => {
    const f = input();
    const l = toOwnerListing(rowsFor(f), { supabaseUrl: "https://x.supabase.co", vacation: true });
    expect(l).toMatchObject({
      id: PID, ownerId: OWNER, status: "live", verification: "approved", title: f.title, area: "Indiranagar", entranceLocation: f.entranceLocation,
      capacity: 2, length: 5.5, width: 2.7, clearance: 2.4, entranceWidth: 3.2, vehicles: f.vehicles, facilities: f.facilities,
      propertyType: "Independent house", access: "owner_assisted", gateInstructions: f.gateInstructions, permission: true, autoApprove: false,
    });
    expect(l.availability).toEqual({ ...f.availability, vacation: true });
    expect(l.photos[0]).toEqual({
      id: "33333333-3333-4333-8333-333333333333", category: "Parking space", storagePath: `${OWNER}/33333333.webp`,
      url: `https://x.supabase.co/storage/v1/object/public/listing-photos/${OWNER}/33333333.webp`,
    });
  });

  it("goes by the columns once the space was changed in Host mode of the ParkFee app", () => {
    const f = input();
    const rows = rowsFor(f, {
      facilities: { ...facilityRow(f.facilities), weather_protection: false, lighting: true },
      schedule: [{ weekday: 0, start_time: "10:00:00", end_time: "14:00:00" }],
    });
    rows.spaces = rows.spaces.map((s) => ({ ...s, supported_classes: ["suv"], covered: false }));
    const l = toOwnerListing(rows, { supabaseUrl: "", vacation: false });
    expect(l.vehicles).toEqual(["SUV"]);
    expect(l.facilities.sort()).toEqual(["CCTV", "Gate", "Lighting", "Open parking"]);
    expect(l.availability.week.filter((d) => d.enabled)).toEqual([{ day: "Sun", enabled: true, opens: "10:00", closes: "14:00", overnight: false }]);
  });

  it("shows a fresh draft with empty fields and a rejected space as a draft to fix", () => {
    const rows = rowsFor(input(), { priv: null, spaces: [], pricing: null, images: [], facilities: null, schedule: [] });
    rows.property = { ...rows.property, title: "Untitled parking", status: "draft", verified_at: null, owner_form: null };
    const l = toOwnerListing(rows, { supabaseUrl: "", vacation: false });
    expect(l).toMatchObject({ title: "", status: "draft", verification: "unsubmitted", capacity: 0, latitude: null, hourlyPaise: 0, photos: [] });
    expect(listingStatus({ status: "rejected", verified_at: null })).toEqual({ status: "draft", verification: "rejected" });
    expect(listingStatus({ status: "pending_verification" })).toEqual({ status: "pending", verification: "pending" });
    expect(listingStatus({ status: "paused", verified_at: "x" })).toEqual({ status: "paused", verification: "approved" });
  });
});

describe("form -> database", () => {
  it("turns vehicle types into classes (EV alone means cars) and facilities into columns", () => {
    expect(vehicleClasses(["Sedan", "SUV", "EV"])).toEqual(["muv", "sedan", "suv"]);
    expect(vehicleClasses(["EV"])).toEqual(["hatchback", "sedan"]);
    expect(vehicleClasses(["Motorcycle"])).toEqual(["two_wheeler"]);
    expect(facilityRow(["Covered parking", "Security", "Open parking"])).toMatchObject({ weather_protection: true, security_guard: true, cctv: false });
    expect(spaceSpec(input({ clearance: 0 }))).toMatchObject({ length_cm: 550, width_cm: 270, max_height_cm: null, entrance_width_cm: 320, covered: true });
  });

  it("keeps a security-assisted space as it is when the host workspace says owner-assisted", () => {
    expect(accessMethod("owner_assisted", "security_assisted")).toBe("security_assisted");
    expect(accessMethod("owner_assisted", "open_access")).toBe("host_assisted");
    expect(accessMethod("self_service", "host_assisted")).toBe("open_access");
  });

  it("only takes photos from the owner's own folder", () => {
    expect(photoRows(input().photos, OWNER, PID)[0]).toEqual({
      id: "33333333-3333-4333-8333-333333333333", property_id: PID, storage_path: `${OWNER}/33333333.webp`, kind: "space", sort_order: 0,
    });
    const foreign = input({ photos: [{ id: "x", url: "", category: "Entrance", storagePath: "someone-else/a.webp" }] }).photos;
    expect(() => photoRows(foreign, OWNER, PID)).toThrow(/Upload the photos again/);
    expect(() => photoRows([{ id: "x", url: "", category: "Entrance", storagePath: `${OWNER}/../x.webp` }], OWNER, PID)).toThrow();
  });

  it("says which database limit a value breaks", () => {
    expect(() => checkListingInput(input({ hourlyPaise: 300 }), "draft")).toThrow("Set an hourly price between ₹5 and ₹1,000.");
    expect(() => checkListingInput(input({ gateInstructions: "x".repeat(201) }), "draft")).toThrow(/200 characters/);
    expect(() => checkListingInput(input({ length: 1 }), "draft")).toThrow(/1.5 m and 15 m/);
    expect(() => checkListingInput(input({ permission: false }), "submit")).toThrow(/allowed to list/);
    expect(() => checkListingInput(input({ latitude: null, longitude: null }), "submit")).toThrow(/drop the pin/);
    expect(() => checkListingInput(input({ availability: { ...input().availability, bufferMinutes: 300 } }), "edit")).toThrow(/240 minutes/);
    // A draft can leave things out.
    expect(() => checkListingInput(input({ title: "", hourlyPaise: 0, length: 0, width: 0, latitude: null, longitude: null, permission: false }), "draft")).not.toThrow();
    expect(() => checkListingInput(input(), "submit")).not.toThrow();
  });

  it("lists what a space still needs before review in the host workspace's words", () => {
    expect(missingMessage(["photo_entrance", "description"])).toBe(
      "Before ParkFee can review it, add a photo of the entrance, a description of at least 40 characters.");
  });
});
