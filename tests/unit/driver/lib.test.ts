import { describe, expect, it } from "vitest";
import { buildQuote, formatINR, overstayCharge, parkingFee, platformFee, taxOn } from "@/driver/lib/money";
import { firstBlocked, selectionFromTimes, tapSlot, viewState } from "@/driver/lib/slots";
import { applyFilters, activeFilterCount, sortResults } from "@/driver/lib/search";
import { bookingActions, checkInOpensAt, refundFor } from "@/driver/lib/rules";
import { addDays, countdown, fromIST, istParts, syncServerClock, serverNow } from "@/driver/lib/time";
import { POLICIES } from "@/driver/lib/labels";
import type { Booking, ParkingSummary, Slot } from "@/driver/types";

describe("pricing (integer paise)", () => {
  it("bills in 30-minute blocks", () => {
    expect(parkingFee(4000, 60)).toBe(4000);
    expect(parkingFee(4000, 61)).toBe(6000); // a started block is billed
    expect(parkingFee(4500, 90)).toBe(6750);
    expect(parkingFee(4000, 0)).toBe(0);
  });
  it("platform fee is 10% with a ₹5 minimum, GST 18% on the fee only", () => {
    expect(platformFee(2000)).toBe(500);
    expect(platformFee(10000)).toBe(1000);
    expect(platformFee(0)).toBe(0);
    expect(taxOn(1000)).toBe(180);
  });
  it("builds a quote whose lines add up to the total", () => {
    const q = buildQuote({ parkingId: "p", hourlyPaise: 4500, startsAt: "2027-01-11T10:00:00+05:30", endsAt: "2027-01-11T11:30:00+05:30", source: "mock" });
    expect(q.minutes).toBe(90);
    expect(q.parking_fee_paise).toBe(6750);
    expect(q.platform_fee_paise).toBe(675);
    expect(q.tax_paise).toBe(122);
    expect(q.total_paise).toBe(7547);
    expect(q.lines.reduce((a, l) => a + l.paise, 0)).toBe(q.total_paise);
    expect(Number.isInteger(q.total_paise)).toBe(true);
  });
  it("charges overstay at 1.5× only after the 10-minute grace", () => {
    expect(overstayCharge(4000, 10)).toBe(0);
    expect(overstayCharge(4000, 11)).toBe(3000); // one 30-min block × 1.5
    expect(overstayCharge(4000, 45)).toBe(6000);
  });
  it("formats rupees for India", () => {
    expect(formatINR(7547)).toBe("₹75.47");
    expect(formatINR(120000)).toBe("₹1,200");
  });
});

const mk = (states: Slot["state"][]): Slot[] => states.map((state, i) => ({
  state, starts_at: new Date(Date.UTC(2027, 0, 11, 4, 30) + i * 1_800_000).toISOString(), ends_at: new Date(Date.UTC(2027, 0, 11, 5, 0) + i * 1_800_000).toISOString(),
}));

describe("timeline selection", () => {
  const slots = mk(["available", "available", "available", "booked", "available", "unavailable"]);
  it("first tap picks a slot, second tap makes a continuous range", () => {
    const a = tapSlot(slots, null, 0);
    expect(a.selection).toEqual({ start: 0, end: 0 });
    const b = tapSlot(slots, a.selection, 2);
    expect(b.selection).toEqual({ start: 0, end: 2 });
    expect(viewState(slots, b.selection, 1)).toBe("selected");
    expect(viewState(slots, b.selection, 3)).toBe("booked");
  });
  it("refuses a range across someone else's booking", () => {
    const r = tapSlot(slots, { start: 2, end: 2 }, 4);
    expect(r.selection).toEqual({ start: 2, end: 2 });
    expect(r.error).toMatch(/someone else's booking/);
    expect(firstBlocked(slots, 0, 4)).toBe(3);
  });
  it("refuses booked and closed slots on tap", () => {
    expect(tapSlot(slots, null, 3).error).toMatch(/already booked/);
    expect(tapSlot(slots, null, 5).error).toMatch(/isn't available/);
  });
  it("validates times picked with the selectors", () => {
    const ok = selectionFromTimes(slots, slots[0].starts_at, slots[2].ends_at, { min: 60, max: 600 }, 30);
    expect(ok.selection).toEqual({ start: 0, end: 2 });
    expect(selectionFromTimes(slots, slots[0].starts_at, slots[0].ends_at, { min: 60, max: 600 }, 30).error).toMatch(/Minimum stay/);
    expect(selectionFromTimes(slots, slots[0].starts_at, slots[4].ends_at, { min: 60, max: 600 }, 30).error).toMatch(/already booked/);
  });
});

const p = (o: Partial<ParkingSummary>): ParkingSummary => ({
  id: o.id ?? "x", title: "t", approx_area: "a", approx_location: { lat: 0, lng: 0 }, cover_photo: { url: "", alt: "" },
  hourly_paise: 3000, rating: 4.5, review_count: 10, distance_m: 500, walk_minutes: 6, covered: false, cctv: false, verified: true,
  available_now: true, availability: "available", vehicle_types: ["hatchback"], instant_book: true, facilities: [], ...o,
} as ParkingSummary);

describe("search filters and sorting", () => {
  const items = [
    p({ id: "a", hourly_paise: 5000, covered: true, distance_m: 900, rating: 4.9 }),
    p({ id: "b", hourly_paise: 2000, cctv: true, distance_m: 200, rating: 4.1 }),
    p({ id: "c", hourly_paise: 3000, verified: false, available_now: false, vehicle_types: ["two_wheeler"], distance_m: 1500, rating: null }),
  ];
  it("applies each filter", () => {
    expect(applyFilters(items, { covered: true }).map((x) => x.id)).toEqual(["a"]);
    expect(applyFilters(items, { cctv: true }).map((x) => x.id)).toEqual(["b"]);
    expect(applyFilters(items, { max_hourly_paise: 3000 }).map((x) => x.id)).toEqual(["b", "c"]);
    expect(applyFilters(items, { max_distance_m: 1000 }).map((x) => x.id)).toEqual(["a", "b"]);
    expect(applyFilters(items, { verified: true, available_now: true }).map((x) => x.id)).toEqual(["a", "b"]);
    expect(applyFilters(items, { vehicle_type: "two_wheeler" }).map((x) => x.id)).toEqual(["c"]);
    expect(activeFilterCount({ covered: true, cctv: false, max_hourly_paise: 3000 })).toBe(2);
  });
  it("sorts by price, distance and rating", () => {
    expect(sortResults(items, "price").map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(sortResults(items, "distance").map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(sortResults(items, "rating").map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});

describe("booking rules", () => {
  const start = Date.parse("2027-01-11T10:00:00+05:30");
  const b = { total_paise: 7547, parking_fee_paise: 6750, starts_at: new Date(start).toISOString() };
  it("refunds per cancellation policy", () => {
    expect(refundFor(POLICIES.flexible, b, start - 2 * 3_600_000)).toEqual({ paise: 7547, full: true });
    expect(refundFor(POLICIES.flexible, b, start - 30 * 60_000)).toEqual({ paise: 3375, full: false });
    expect(refundFor(POLICIES.flexible, b, start + 60_000)).toEqual({ paise: 0, full: false });
  });
  it("opens check-in 30 minutes before arrival", () => {
    expect(checkInOpensAt(b)).toBe(start - 30 * 60_000);
    const booking = { ...b, status: "confirmed", ends_at: new Date(start + 7_200_000).toISOString(), access: null, reviewed: false } as unknown as Booking;
    expect(bookingActions(booking, start - 31 * 60_000).checkIn).toBe(false);
    expect(bookingActions(booking, start - 29 * 60_000).checkIn).toBe(true);
    expect(bookingActions(booking, start - 29 * 60_000).cancel).toBe(true);
    expect(bookingActions({ ...booking, status: "active" }, start).extend).toBe(true);
    expect(bookingActions({ ...booking, status: "completed" }, start).review).toBe(true);
  });
});

describe("time (Asia/Kolkata) and server clock", () => {
  it("converts IST wall time", () => {
    expect(fromIST("2027-01-11", "10:00").toISOString()).toBe("2027-01-11T04:30:00.000Z");
    expect(istParts("2027-01-10T20:00:00Z")).toMatchObject({ date: "2027-01-11" });
    expect(addDays("2027-01-31", 1)).toBe("2027-02-01");
  });
  it("counts down from server time, not the phone clock", () => {
    const realNow = Date.now();
    syncServerClock(new Date(realNow + 5 * 60_000).toISOString(), realNow); // phone is 5 min slow
    expect(serverNow() - Date.now()).toBeGreaterThan(4 * 60_000);
    const c = countdown(new Date(realNow + 65 * 60_000).toISOString(), realNow + 5 * 60_000);
    expect(c.label).toBe("1:00:00");
    expect(countdown(new Date(realNow).toISOString(), realNow + 90_000)).toMatchObject({ overdue: true, label: "-0:01:30" });
    syncServerClock(new Date().toISOString());
  });
});
