import { describe, expect, it } from "vitest";
import {
  availabilityOf, classToVehicleType, firstNameOf, ratingOf, termsVersion, toParkingDetails, toParkingSummary, vehicleTypeToClass, vehicleTypesOf, type SearchRow,
} from "@backend/lib/driver-parking";
import { applyFilters, sortResults } from "@shared/driver/lib/search";
import { driverSearchSchema } from "@backend/lib/driver-parking-query";

const row = (over: Partial<SearchRow> = {}): SearchRow => ({
  property_id: "11111111-1111-4111-8111-111111111111", title: "Driveway near JP Nagar Metro", locality: "JP Nagar 6th Phase",
  property_type: "independent_house", approx_lat: 12.9068, approx_lng: 77.5762, distance_m: 400,
  hourly_paise: 4000, daily_paise: null, weekly_paise: null, monthly_paise: null, weekend_hourly_paise: null, long_stay_discount_bps: 0,
  min_duration_minutes: 60, max_duration_minutes: 720,
  covered: false, ev_charging: false, cctv: true, security_guard: false, lighting: true, gated: true, instant_book: true, is_demo: false,
  cover_path: null, fitting_spaces: 2, free_spaces: 2, ...over,
});

// 2027-01-13 is a Wednesday.
const START = "2027-01-13T10:00:00+05:30", END = "2027-01-13T12:00:00+05:30";

describe("vehicle type mapping", () => {
  it("maps the app's 'other' to the database's 'muv' and back", () => {
    expect(vehicleTypeToClass("other")).toBe("muv");
    expect(vehicleTypeToClass("sedan")).toBe("sedan");
    expect(vehicleTypeToClass(undefined)).toBeNull();
    expect(classToVehicleType("muv")).toBe("other");
    expect(classToVehicleType("bus")).toBeNull();
  });
  it("collects the types any bay supports, in the app's order", () => {
    expect(vehicleTypesOf([{ supported_classes: ["suv", "hatchback"] }, { supported_classes: ["two_wheeler", "muv"] }, { supported_classes: null }]))
      .toEqual(["two_wheeler", "hatchback", "suv", "other"]);
  });
});

describe("toParkingSummary", () => {
  it("turns a search_parking row into a card, priced for the window", () => {
    const s = toParkingSummary(row(), { coverUrl: "https://x.supabase.co/a.jpg", startsAt: START, endsAt: END, now: Date.parse(START) - 3 * 3600_000,
      extras: { vehicle_types: ["sedan"], rating: 4.8, review_count: 5 } });
    expect(s).toMatchObject({
      id: row().property_id, approx_area: "JP Nagar 6th Phase", approx_location: { lat: 12.9068, lng: 77.5762 },
      hourly_paise: 4000, estimate_paise: 8000, walk_minutes: 5, distance_m: 400, availability: "available",
      available_now: false, verified: true, is_mock: false, spaces_count: 2, rating: 4.8, vehicle_types: ["sedan"],
    });
    expect(s.cover_photo.url).toBe("https://x.supabase.co/a.jpg");
  });
  it("marks one bay left on a multi-bay site as limited, and a window starting now as available now", () => {
    const s = toParkingSummary(row({ free_spaces: 1, fitting_spaces: 3 }), { coverUrl: null, startsAt: START, endsAt: END, now: Date.parse(START) });
    expect(s.availability).toBe("limited");
    expect(s.available_now).toBe(true);
    expect(s.cover_photo.url).toBe("");
  });
  it("has no estimate without a window, and labels demo listings as mock", () => {
    const s = toParkingSummary(row({ is_demo: true, locality: null }), { coverUrl: null });
    expect(s.estimate_paise).toBeNull();
    expect(s.is_mock).toBe(true);
    expect(s.approx_area).toBe("Bengaluru");
  });
  it("works with the driver app's own filters and sort", () => {
    const near = toParkingSummary(row({ property_id: "a", distance_m: 200, hourly_paise: 9000 }), { coverUrl: null, startsAt: START, endsAt: END });
    const far = toParkingSummary(row({ property_id: "b", distance_m: 1800, hourly_paise: 3000 }), { coverUrl: null, startsAt: START, endsAt: END });
    expect(sortResults([near, far], "price").map((p) => p.id)).toEqual(["b", "a"]);
    expect(applyFilters([near, far], { max_distance_m: 1000 }).map((p) => p.id)).toEqual(["a"]);
  });
});

describe("helpers", () => {
  it("availabilityOf", () => {
    expect(availabilityOf(0, 2)).toBe("unavailable");
    expect(availabilityOf(1, 1)).toBe("available");
    expect(availabilityOf(1, 4)).toBe("limited");
  });
  it("ratingOf rounds to one decimal", () => {
    expect(ratingOf([])).toEqual({ rating: null, review_count: 0 });
    expect(ratingOf([5, 4, 4])).toEqual({ rating: 4.3, review_count: 3 });
  });
  it("firstNameOf never leaks a surname", () => {
    expect(firstNameOf("  Lakshmi Narayan ")).toBe("Lakshmi");
    expect(firstNameOf(null)).toBe("Host");
  });
  it("termsVersion changes when the terms change", () => {
    expect(termsVersion(["a", "b"])).toBe(termsVersion(["a", "b"]));
    expect(termsVersion(["a", "b"])).not.toBe(termsVersion(["a", "c"]));
  });
});

describe("toParkingDetails", () => {
  const base = {
    property: {
      id: "p1", host_id: "h1", title: "Covered carport", description: "Quiet street", locality: "Jayanagar", city: "Bengaluru",
      approx_lat: 12.925, approx_lng: 77.584, status: "published", verified_at: "2026-12-10T10:00:00Z", instant_book: false,
      cancellation_policy: "strict", access_method: "security_assisted", house_rules: "- No honking\n- Engine off", restrictions: "Max 2.1 m",
      buffer_minutes: 15, is_demo: false, created_at: "2026-12-01T10:00:00Z",
    },
    spaces: [
      { id: "s1", label: "B-7", length_cm: 480, width_cm: 240, max_height_cm: 210, entrance_width_cm: 320, supported_classes: ["hatchback", "sedan"], covered: true, is_active: true },
      { id: "s2", label: "B-8", length_cm: 500, width_cm: 250, max_height_cm: null, supported_classes: ["suv"], covered: false, is_active: false },
    ],
    images: [{ id: "i1", storage_path: "p1/a.jpg", kind: "entrance", caption: null }, { id: "i2", storage_path: "p1/b.jpg", kind: "space", caption: "Bay" }],
    facilities: { cctv: true, security_guard: true, lighting: false, ev_charging: false, weather_protection: false, gated: true, independent_access: false },
    pricing: { hourly_paise: 6000, min_duration_minutes: 60, max_duration_minutes: 1440 },
    schedule: [{ weekday: 1, start_time: "08:00:00", end_time: "00:00:00" }],
    reviews: [{ id: "r1", booking_id: "b1", overall: 5, ratings: { communication: 4 }, comment: "Safe", created_at: "2026-12-05T10:00:00Z", author_name: "Nisha" }],
    hostFirstName: "Farhan", hostJoinedAt: "2025-03-20T10:00:00Z",
    photoUrl: (p: string) => `https://cdn/${p}`,
  };

  it("builds the details page from listing tables, without any exact address", () => {
    const d = toParkingDetails(base);
    expect(d).toMatchObject({
      id: "p1", approx_area: "Jayanagar", approx_location: { lat: 12.925, lng: 77.584 }, hourly_paise: 6000,
      vehicle_types: ["hatchback", "sedan"], covered: true, cctv: true, verified: true, spaces_count: 1,
      check_in_method: "qr", access_method: "security_assisted", cancellation_policy: { key: "strict" },
      house_rules: ["No honking", "Engine off"], dimensions: { length_cm: 480, width_cm: 240, height_cm: 210 }, entrance: { width_cm: 320 },
      owner: { first_name: "Farhan", joined_at: "2025-03-20T10:00:00Z" }, rating: 5, review_count: 1,
      hours: [{ weekday: 1, start: "08:00", end: "24:00" }],
    });
    expect(d.cover_photo.url).toBe("https://cdn/p1/b.jpg");
    expect(d.site.spaces.map((s) => s.label)).toEqual(["B-7"]);
    expect(d.site.terms).toEqual(["No honking", "Engine off", "Max 2.1 m"]);
    expect(d.reviews[0]).toMatchObject({ author_name: "Nisha", parking_rating: 5, owner_rating: 4 });
    expect(JSON.stringify(d)).not.toMatch(/address_line|gate_code/);
  });
});

describe("driverSearchSchema", () => {
  it("accepts the contract's query and applies defaults", () => {
    const p = driverSearchSchema.parse({ lat: "12.9", lng: "77.58", starts_at: START, ends_at: END, covered: "true" });
    expect(p).toMatchObject({ radius_m: 3000, sort: "recommended", covered: true });
  });
  it("rejects searches outside Bengaluru and backwards windows", () => {
    expect(driverSearchSchema.safeParse({ lat: "19.07", lng: "72.87", starts_at: START, ends_at: END }).success).toBe(false);
    expect(driverSearchSchema.safeParse({ lat: "12.9", lng: "77.58", starts_at: END, ends_at: START }).success).toBe(false);
  });
});
