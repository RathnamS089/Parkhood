import { describe, expect, it } from "vitest";
import { formatDuration, quotePrice } from "@shared/lib/pricing";
import { fitIssues, spaceSize } from "@shared/lib/fit";
import type { VehicleClass } from "@shared/types/db";

// 2027-01-13 is a Wednesday; 2027-01-16 a Saturday.
const at = (s: string) => new Date(`${s}+05:30`);

describe("quotePrice", () => {
  it("bills 30-minute blocks at the hourly rate", () => {
    expect(quotePrice({ hourly_paise: 4000 }, at("2027-01-13T10:00:00"), at("2027-01-13T12:00:00")).feePaise).toBe(8000);
    expect(quotePrice({ hourly_paise: 4000 }, at("2027-01-13T10:00:00"), at("2027-01-13T10:40:00"))).toMatchObject({ minutes: 60, feePaise: 4000 });
    expect(quotePrice({ hourly_paise: 4000 }, at("2027-01-13T10:00:00"), at("2027-01-13T10:30:00")).feePaise).toBe(2000);
  });
  it("uses the weekend rate on Saturday and Sunday in Bengaluru time", () => {
    const p = { hourly_paise: 4000, weekend_hourly_paise: 6000 };
    expect(quotePrice(p, at("2027-01-16T10:00:00"), at("2027-01-16T12:00:00")).feePaise).toBe(12000);
    // Friday 23:00 to Saturday 01:00: one hour each.
    expect(quotePrice(p, at("2027-01-15T23:00:00"), at("2027-01-16T01:00:00")).feePaise).toBe(10000);
  });
  it("caps each day at the daily rate", () => {
    const p = { hourly_paise: 4000, daily_paise: 30000 };
    expect(quotePrice(p, at("2027-01-13T08:00:00"), at("2027-01-13T20:00:00")).feePaise).toBe(30000);
    expect(quotePrice(p, at("2027-01-13T08:00:00"), at("2027-01-14T10:00:00")).feePaise).toBe(30000 + 8000);
  });
  it("applies weekly, monthly and long-stay discount", () => {
    const p = { hourly_paise: 4000, daily_paise: 30000, weekly_paise: 150000, monthly_paise: 500000, long_stay_discount_bps: 1000 };
    const w = quotePrice(p, at("2027-01-13T08:00:00"), at("2027-01-21T08:00:00")); // 8 days
    expect(w.feePaise).toBe(Math.round((150000 + 30000) * 0.9));
    const m = quotePrice(p, at("2027-01-01T00:00:00"), at("2027-02-05T00:00:00")); // 35 days
    expect(m.feePaise).toBe(Math.round((500000 + 150000) * 0.9));
  });
  it("formats durations", () => {
    expect(formatDuration(90)).toBe("1 h 30 min");
    expect(formatDuration(1500)).toBe("1 day 1 h");
  });
});

import { haversine, searchPlaces, walkMinutes } from "@shared/content/places";
describe("places", () => {
  it("finds places by prefix, words and alias", () => {
    expect(searchPlaces("jayadeva")[0].name).toMatch(/Jayadeva/);
    expect(searchPlaces("silk board")[0].name).toBe("Central Silk Board Metro");
    expect(searchPlaces("jp nagar metro")[0].name).toBe("JP Nagar Metro");
    expect(searchPlaces("zzzz")).toEqual([]);
  });
  it("estimates distance and walking time", () => {
    const d = haversine({ lat: 12.9063, lng: 77.5857 }, { lat: 12.9073, lng: 77.5733 });
    expect(d).toBeGreaterThan(1200);
    expect(d).toBeLessThan(1500);
    expect(walkMinutes(400)).toBe(7);
  });
});

describe("fitIssues", () => {
  const space = { length_cm: 450, width_cm: 230, max_height_cm: 200, entrance_width_cm: 210, supported_classes: ["hatchback", "sedan"] as VehicleClass[] };
  it("fits a hatchback", () => {
    expect(fitIssues(space, { vehicle_class: "hatchback", length_cm: 380, width_cm: 168, height_cm: 152 })).toEqual([]);
  });
  it("explains every reason an SUV doesn't fit", () => {
    const r = fitIssues(space, { vehicle_class: "suv", length_cm: 470, width_cm: 195, height_cm: 210 });
    expect(r).toHaveLength(4);
    expect(r[0]).toBe("Takes hatchbacks and sedans only");
    expect(r[1]).toBe("Space is 20 cm too short");
    expect(r[3]).toMatch(/Gate is 210 cm/);
  });
  it("ignores unknown dimensions", () => {
    expect(fitIssues({ ...space, max_height_cm: null, entrance_width_cm: null }, { vehicle_class: "sedan", length_cm: null, width_cm: null, height_cm: 300 })).toEqual([]);
  });
  it("formats sizes", () => expect(spaceSize(space)).toBe("4.5 × 2.3 m, 2.0 m high"));
});
