import { describe, expect, it } from "vitest";
import { parseMultirange, parseRange } from "@shared/lib/ranges";
import { hostTakeHome, listingPatchSchema, windowSchema } from "@shared/lib/listing";
import { parseCoords } from "@/components/listings/location-picker";

describe("range parsing", () => {
  it("parses tstzrange and tstzmultirange literals from Postgres", () => {
    expect(parseRange('["2027-01-10 09:30:00+05:30","2027-01-10 12:30:00+05:30")')).toEqual({
      start: "2027-01-10T04:00:00.000Z", end: "2027-01-10T07:00:00.000Z",
    });
    expect(parseMultirange('{["2026-12-08 03:30:00+00","2026-12-08 12:30:00+00"),["2026-12-09 03:30:00.5+00","2026-12-09 12:30:00+00")}')).toEqual([
      { start: "2026-12-08T03:30:00.000Z", end: "2026-12-08T12:30:00.000Z" },
      { start: "2026-12-09T03:30:00.500Z", end: "2026-12-09T12:30:00.000Z" },
    ]);
    expect(parseMultirange("{}")).toEqual([]);
  });
});

describe("listing validation", () => {
  it("computes host take-home from commission", () => {
    expect(hostTakeHome(4000, 1500)).toEqual({ commission: 600, payout: 3400 });
  });
  it("accepts 24:00 only as an end time", () => {
    expect(windowSchema.safeParse({ weekday: 1, start_time: "00:00", end_time: "24:00" }).success).toBe(true);
    expect(windowSchema.safeParse({ weekday: 1, start_time: "24:00", end_time: "06:00" }).success).toBe(false);
    expect(windowSchema.safeParse({ weekday: 1, start_time: "09:00", end_time: "09:00" }).success).toBe(false);
  });
  it("rejects pins outside Bengaluru and duplicate space names", () => {
    const loc = { property_type: "apartment", locality: "JP Nagar", address_line: "12, 5th Cross", pincode: "560078", lat: 19.07, lng: 72.87 };
    expect(listingPatchSchema.safeParse({ step: "location", data: loc }).success).toBe(false);
    expect(listingPatchSchema.safeParse({ step: "location", data: { ...loc, lat: 12.9, lng: 77.58 } }).success).toBe(true);
    const sp = { label: "A", length_cm: 500, width_cm: 250, supported_classes: ["sedan"], covered: false };
    expect(listingPatchSchema.safeParse({ step: "spaces", data: { spaces: [sp, { ...sp, label: "a" }] } }).success).toBe(false);
  });
});

describe("Google Maps link parsing", () => {
  it("finds coordinates in common link formats", () => {
    expect(parseCoords("https://www.google.com/maps/@12.9063,77.5855,18z")).toEqual({ lat: 12.9063, lng: 77.5855 });
    expect(parseCoords("https://maps.google.com/?q=12.91,77.58")).toEqual({ lat: 12.91, lng: 77.58 });
    expect(parseCoords("https://www.google.com/maps/place/x/data=!3d12.9001!4d77.6002")).toEqual({ lat: 12.9001, lng: 77.6002 });
    expect(parseCoords("12.9, 77.5")).toEqual({ lat: 12.9, lng: 77.5 });
    expect(parseCoords("JP Nagar")).toBeNull();
  });
});
