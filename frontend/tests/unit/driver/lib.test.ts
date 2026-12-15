import { describe, expect, it } from "vitest";
import { buildQuote, formatINR, overstayCharge, parkingFee } from "@/driver/lib/money";
import { cashSummary } from "@/driver/lib/cash";
import { firstBlocked, selectionFromTimes, tapSlot, viewState } from "@/driver/lib/slots";
import { applyFilters, activeFilterCount, sortResults } from "@shared/driver/lib/search";
import { bookingActions, checkInOpensAt } from "@/driver/lib/rules";
import { addDays, countdown, fromIST, istParts, syncServerClock, serverNow } from "@shared/driver/lib/time";
import { POLICIES } from "@shared/driver/lib/labels";
import type { Booking, ParkingSummary, Slot } from "@shared/driver/types";

describe("pricing (integer paise)", () => {
  it("bills in 30-minute blocks", () => {
    expect(parkingFee(4000, 60)).toBe(4000);
    expect(parkingFee(4000, 61)).toBe(6000); // a started block is billed
    expect(parkingFee(4500, 90)).toBe(6750);
    expect(parkingFee(4000, 0)).toBe(0);
  });
  it("builds a quote with no fee or tax on top: the total is the cash the driver pays the owner", () => {
    const q = buildQuote({ parkingId: "p", hourlyPaise: 4500, startsAt: "2027-01-11T10:00:00+05:30", endsAt: "2027-01-11T11:30:00+05:30", source: "mock" });
    expect(q.minutes).toBe(90);
    expect(q.parking_fee_paise).toBe(6750);
    expect(q.total_paise).toBe(6750);
    expect(q).not.toHaveProperty("platform_fee_paise");
    expect(q).not.toHaveProperty("tax_paise");
    expect(q.lines.reduce((a, l) => a + l.paise, 0)).toBe(q.total_paise);
    expect(Number.isInteger(q.total_paise)).toBe(true);
  });
  it("charges overstay at 1.5× only after the 10-minute grace", () => {
    expect(overstayCharge(4000, 10)).toBe(0);
    expect(overstayCharge(4000, 11)).toBe(3000); // one 30-min block × 1.5
    expect(overstayCharge(4000, 45)).toBe(6000);
  });
  it("formats rupees for India", () => {
    expect(formatINR(6750)).toBe("₹67.50");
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
  const b = { total_paise: 6750, parking_fee_paise: 6750, starts_at: new Date(start).toISOString() };
  it("says cancelling is free in every policy, since nothing is paid upfront", () => {
    for (const p of Object.values(POLICIES)) expect(p.summary).toMatch(/^Nothing is paid upfront, so cancelling is free\./);
  });
  it("sums up the cash for cards and lists", () => {
    const base = { owner: { id: "o", first_name: "Ravi", avatar_url: null }, status: "confirmed" as const, checked_in_at: null };
    const c = (status: Booking["cash"]["status"]) => ({ amount_paise: 12000, status, received_at: null, reported_at: null });
    expect(cashSummary({ ...base, cash: c("due") })).toBe("₹120 cash to Ravi on arrival");
    expect(cashSummary({ ...base, status: "active", checked_in_at: "2027-01-11T04:30:00Z", cash: c("due") })).toBe("Pay Ravi ₹120 in cash now");
    expect(cashSummary({ ...base, cash: c("received") })).toBe("₹120 paid in cash");
    expect(cashSummary({ ...base, cash: c("not_received") })).toBe("₹120 cash: Ravi says it wasn't received");
    expect(cashSummary({ ...base, status: "cancelled", cash: c("none") })).toBe("Nothing to pay");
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

import { maskLicence, parseIdNumber, parseLicence, toStoredDetails, verhoeffDigit, verhoeffValid } from "@/driver/lib/identity";
import { checkFit, vehicleDims } from "@/driver/lib/fit";
import { googleCalendarUrl, icsFor } from "@/driver/lib/calendar";

describe("licence and ID", () => {
  it("parses Indian driving licence numbers", () => {
    expect(parseLicence("KA01 20190012345")).toEqual({ ok: true, value: "KA0120190012345" });
    expect(parseLicence("ZZ0120190012345").ok).toBe(false);
    expect(parseLicence("KA0130190012345", new Date("2026-12-09")).ok).toBe(false); // year 3019
    expect(maskLicence("KA0120190012345")).toBe("KA •••• 2345");
  });
  it("checks ID formats, including the Aadhaar check digit", () => {
    const base = "23456789012";
    const good = base + verhoeffDigit(base);
    expect(verhoeffValid(good)).toBe(true);
    expect(parseIdNumber("aadhaar", good).ok).toBe(true);
    expect(parseIdNumber("aadhaar", base + ((Number(verhoeffDigit(base)) + 1) % 10))).toMatchObject({ ok: false, error: expect.stringMatching(/typo/) });
    expect(parseIdNumber("aadhaar", "123456789012").ok).toBe(false);
    expect(parseIdNumber("pan", "ABCDE1234F").ok).toBe(true);
    expect(parseIdNumber("passport", "K1234567").ok).toBe(true);
    expect(parseIdNumber("voter_id", "ABC1234567").ok).toBe(true);
  });
  it("stores only the last 4 of the ID", () => {
    const r = toStoredDetails({ licence_number: "KA0120190012345", id_type: "passport", id_number: "k1234567" });
    expect(r).toEqual({ ok: true, value: { licence_number: "KA0120190012345", id_type: "passport", id_last4: "4567" } });
  });
});

describe("vehicle fits the bay", () => {
  const bay = { id: "b", label: "Driveway bay", length_cm: 450, width_cm: 250, height_cm: 200, covered: false, vehicle_types: ["hatchback", "sedan", "suv"] as const };
  const space = { ...bay, vehicle_types: [...bay.vehicle_types] };
  it("uses catalog sizes and checks length, width, height and the gate", () => {
    expect(vehicleDims({ type: "hatchback", make: "Maruti Suzuki", model: "Swift" })).toMatchObject({ length_cm: 386, source: "catalog" });
    expect(checkFit({ type: "hatchback", make: "Maruti Suzuki", model: "Swift" }, [space], { width_cm: 260, height_cm: null }).fits).toBe(true);
    const r = checkFit({ type: "sedan", make: null, model: null, length_cm: 470, width_cm: 180 }, [space], { width_cm: 190, height_cm: null });
    expect(r.fits).toBe(false);
    expect(r.spaces[0].issues.join(" ")).toMatch(/too short.*Gate is 190 cm/);
    expect(checkFit({ type: "two_wheeler", make: null, model: null }, [space], { width_cm: 260, height_cm: null }).spaces[0].issues[0]).toMatch(/Takes/);
  });
});

describe("calendar export", () => {
  const b = { id: "x", reference: "PF-AB12", parking: { title: "Driveway", approx_area: "JP Nagar" }, vehicle: { registration_number: "KA05MN4821" }, starts_at: "2027-01-11T04:30:00.000Z", ends_at: "2027-01-11T06:00:00.000Z", access: null } as never;
  it("builds a Google Calendar link and an .ics event", () => {
    const u = new URL(googleCalendarUrl(b));
    expect(u.searchParams.get("dates")).toBe("20270111T043000Z/20270111T060000Z");
    expect(u.searchParams.get("text")).toBe("Parking: Driveway");
    expect(icsFor(b)).toContain("DTSTART:20270111T043000Z");
    expect(icsFor(b)).toContain("TRIGGER:-PT30M");
  });
});
