/**
 * Owner link (mock mode): host listings -> driver listings, the link
 * store's two sides, the shared owner-action rule, and the driver app's mock
 * services booking an host space.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OWNER_LINK_FILE = "off";
});

import { authService, availabilityService, bookingService, parkingService, resetMockStore, vehicleService } from "@/driver/services";
import { findListing } from "@/driver/services/mock/engine";
import { hoursFrom, snap, toMockListing, vehicleTypesFrom } from "@shared/lib/owner-link/convert";
import { driverNote, driverSync, ownerAction, ownerView, publishOwner, resetOwnerLink } from "@backend/lib/owner-link/store";
import { applyOwnerAction } from "@shared/lib/owner-link/transitions";
import type { DriverBookingPush, OwnerListing, OwnerProfile, OwnerWeekday } from "@shared/lib/owner-link/types";

const OWNER: OwnerProfile = { id: "fef39496-2ce6-415b-b8b1-5792c0845a57", name: "Arjun Mehta", bio: "Two covered bays.", verification: "approved" };
const SPACE = "4af41294-7b49-4930-b626-95f7412e9651";
const T0 = Date.parse("2027-01-11T08:05:00+05:30"); // a Monday

const week = (opens = "06:00", closes = "23:00"): OwnerWeekday[] =>
  (["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const).map((day) => ({ day, enabled: true, opens, closes, overnight: false }));

function listing(over: Partial<OwnerListing> = {}): OwnerListing {
  return {
    id: SPACE, ownerId: OWNER.id, status: "live", verification: "approved", updatedAt: "2027-01-01T00:00:00.000Z",
    title: "Indiranagar Driveway", description: "Quiet, covered parking with easy entry from 12th Main Road.",
    address: "12th Main Road, Indiranagar, Bengaluru", area: "Indiranagar, Bengaluru", entranceLocation: "Black gate on 12th Main",
    latitude: 12.9698, longitude: 77.6449, propertyType: "Independent house", capacity: 2,
    length: 5.5, width: 2.7, clearance: 2.4, entranceWidth: 3.2, vehicles: ["Hatchback", "Sedan", "SUV"], facilities: ["Covered parking", "CCTV", "Gate"],
    photos: [
      { id: "p1", url: "http://localhost:3001/parking-1.webp", category: "Parking space" },
      { id: "p2", url: "http://localhost:3001/gate.webp", category: "Entrance" },
    ],
    hourlyPaise: 8000, dailyPaise: 55000, monthlyPaise: null, minMinutes: 60, maxMinutes: 720,
    availability: { week: week(), blocks: [], vacation: false, bufferMinutes: 0, noticeMinutes: 0 },
    access: "owner_assisted", entryInstructions: "Pull up to the black gate and use the intercom.", gateInstructions: "Press the button marked Parking.",
    restrictions: "Keep the walkway clear.", autoApprove: false,
    ...over,
  };
}

const iso = (ms: number) => new Date(ms).toISOString();
const hours = (h: number) => h * 3_600_000;

function push(over: Partial<DriverBookingPush> = {}): DriverBookingPush {
  return {
    id: "b0000000-0000-4000-8000-000000000001", reference: "PF-TEST1", listing_id: SPACE, driver_name: "Demo Driver",
    vehicle: { type: "hatchback", make: "Maruti Suzuki", model: "Swift", plate_masked: "KA •••• 4821" },
    starts_at: iso(T0 + hours(2)), ends_at: iso(T0 + hours(4)), status: "pending_approval", hold_expires_at: iso(T0 + 15 * 60_000),
    parking_fee_paise: 16000, total_paise: 16000, cash_paise: 16000, cash_status: "due", cash_received_at: null, cash_reported_at: null,
    checked_in_at: null, checked_out_at: null,
    otp: "123456", qr_payload: "parkfee:mock:b0000000-0000-4000-8000-000000000001", created_at: iso(T0), review: null, link_epoch: null, link_seq: 0,
    ...over,
  };
}
const DRIVER = { id: "11111111-2222-4333-8444-555555555555", name: "Demo Driver" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  resetOwnerLink();
});
afterEach(() => vi.useRealTimers());

describe("owner listing -> driver listing", () => {
  it("maps the owner's fields, hides the exact spot and keeps the entrance photo for bookings", () => {
    const m = toMockListing({ listing: listing(), owner: OWNER, reviews: [], busy: [], ownerSince: "2026-06-01T00:00:00.000Z" });
    expect(m).toMatchObject({
      title: "Indiranagar Driveway", approx_area: "Indiranagar", hourly_paise: 8000, instant_book: false, verified: true,
      vehicle_types: ["hatchback", "sedan", "suv", "other"], facilities: ["covered", "cctv", "gated"],
      dimensions: { length_cm: 550, width_cm: 270, height_cm: 240 }, entrance: { width_cm: 320, height_cm: 240 },
      access_method: "host_assisted", check_in_method: "otp", house_rules: ["Keep the walkway clear"],
      exact: { lat: 12.9698, lng: 77.6449, address: "12th Main Road, Indiranagar, Bengaluru" },
    });
    expect(m.owner.first_name).toBe("Arjun");
    expect(m.approx).toEqual({ lat: snap(12.9698), lng: snap(77.6449) });
    expect(m.approx).not.toEqual({ lat: 12.9698, lng: 77.6449 });
    expect(m.linked?.site.spaces.map((s) => s.label)).toEqual(["Bay 1", "Bay 2"]);
    expect(m.linked?.photos.map((p) => p.kind)).toEqual(["space"]);
    expect(m.linked?.entrance_photo?.kind).toBe("entrance");
    expect(m.linked?.bookable).toBe(true);
    expect(toMockListing({ listing: listing({ status: "paused" }), owner: OWNER, reviews: [], busy: [], ownerSince: "" }).linked?.bookable).toBe(false);
  });

  it("turns overnight and vacation hours into day windows", () => {
    const night: OwnerWeekday[] = [{ day: "Sun", enabled: true, opens: "20:00", closes: "06:00", overnight: true }];
    expect(hoursFrom(night, false)).toEqual([{ weekday: 0, start: "20:00", end: "24:00" }, { weekday: 1, start: "00:00", end: "06:00" }]);
    expect(hoursFrom(week(), true)).toEqual([]);
  });

  it("changes the terms version when the owner's rules change", () => {
    const a = toMockListing({ listing: listing(), owner: OWNER, reviews: [], busy: [], ownerSince: "" });
    const b = toMockListing({ listing: listing({ restrictions: "No two-wheelers on the ramp." }), owner: OWNER, reviews: [], busy: [], ownerSince: "" });
    expect(a.linked?.site.terms_version).not.toBe(b.linked?.site.terms_version);
    expect(vehicleTypesFrom(["EV"])).toEqual(["hatchback", "sedan", "suv"]);
    expect(vehicleTypesFrom(["Motorcycle"])).toEqual(["two_wheeler"]);
  });
});

describe("link store", () => {
  it("publishes live spaces to drivers and drivers' bookings to the owner, plates masked", () => {
    publishOwner({ owner: OWNER, listings: [listing(), listing({ id: "affc9b07-ed16-4be8-ac50-017f296c960d", status: "paused" })], reserved: [] });
    const first = driverSync({ driver: DRIVER, bookings: [push()] });
    expect(first.listings.map((l) => [l.id, l.linked?.bookable])).toEqual([[SPACE, true], ["affc9b07-ed16-4be8-ac50-017f296c960d", false]]);
    const view = ownerView(OWNER.id);
    expect(view.bookings).toHaveLength(1);
    expect(view.bookings[0]).toMatchObject({ customer: { name: "Demo Driver", initials: "DD" }, vehicle: { type: "Hatchback", model: "Maruti Suzuki Swift", plate_masked: "KA •••• 4821" }, status: "pending_approval", bay: 1, expectedPaise: 16000, cash: { amountPaise: 16000, status: "due" } });
    expect(JSON.stringify(view)).not.toContain("123456");
    // A full plate never gets stored.
    driverSync({ driver: DRIVER, bookings: [push({ vehicle: { type: "hatchback", make: null, model: null, plate_masked: "KA05MN4821" } })] });
    expect(ownerView(OWNER.id).bookings[0].vehicle.plate_masked).toBeNull();
  });

  it("gives overlapping bookings different bays and marks the time taken for other drivers", () => {
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [{ bookingId: "own-1", listingId: SPACE, bay: 1, startsAt: iso(T0 + hours(1)), endsAt: iso(T0 + hours(5)) }] });
    const view = driverSync({ driver: DRIVER, bookings: [push({ status: "confirmed", hold_expires_at: null })] });
    expect(ownerView(OWNER.id).bookings[0].bay).toBe(2);
    const busy = view.listings[0].linked!.busy.map((b) => b.id).sort();
    expect(busy).toEqual(["b0000000-0000-4000-8000-000000000001", "own-1"]);
  });

  it("request to book: booked when the owner accepts, freed when they decline, expired when they don't answer; nothing to refund", () => {
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [] });
    const asked = push();
    const answerBy = asked.hold_expires_at;
    driverSync({ driver: DRIVER, bookings: [asked] });
    expect(ownerView(OWNER.id).bookings[0]).toMatchObject({ status: "pending_approval", answerBy, expectedPaise: 16000, cash: { status: "due" } });
    // Accept: booked straight away, on the owner's side and (once applied) the driver's.
    expect(ownerAction(asked.id, { owner_id: OWNER.id, action: "approve" })).toMatchObject({ status: "confirmed", answerBy: null, cash: { status: "due" } });
    const [event] = driverSync({ driver: DRIVER, bookings: [asked] }).events;
    const mine = { ...asked };
    expect(applyOwnerAction(mine, event.action, event.at)).toBe(true);
    expect(mine).toMatchObject({ status: "confirmed", hold_expires_at: null });

    // Decline: the time is free and nothing is owed.
    resetOwnerLink();
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [] });
    driverSync({ driver: DRIVER, bookings: [asked] });
    expect(ownerAction(asked.id, { owner_id: OWNER.id, action: "reject" })).toMatchObject({ status: "cancelled", cash: { status: "none" } });

    // No answer: shown as expired, and a late answer is refused.
    resetOwnerLink();
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [] });
    driverSync({ driver: DRIVER, bookings: [asked] });
    vi.setSystemTime(T0 + 15 * 60_000);
    expect(ownerView(OWNER.id).bookings[0]).toMatchObject({ status: "expired", cash: { status: "none" }, answerBy: null });
    expect(() => ownerAction(asked.id, { owner_id: OWNER.id, action: "approve" })).toThrow(/ran out before you answered/);
    // The time is free again for other drivers.
    expect(driverSync({ driver: DRIVER, bookings: [asked] }).listings[0].linked!.busy).toEqual([]);
  });

  it("passes the owner's actions to the driver once, checks the driver's code at check-in, and then the cash", () => {
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [] });
    driverSync({ driver: DRIVER, bookings: [push()] });
    expect(ownerAction("b0000000-0000-4000-8000-000000000001", { owner_id: OWNER.id, action: "approve" }).status).toBe("confirmed");
    expect(() => ownerAction("b0000000-0000-4000-8000-000000000001", { owner_id: "someone-else", action: "approve" })).toThrow(/could not be found/);
    const pulled = driverSync({ driver: DRIVER, bookings: [push()] });
    expect(pulled.events.map((e) => e.action)).toEqual(["approve"]);
    // The driver applied it; the event isn't sent again.
    const booked = push({ status: "confirmed", hold_expires_at: null, link_epoch: pulled.epoch, link_seq: pulled.events[0].seq });
    expect(driverSync({ driver: DRIVER, bookings: [booked] }).events).toEqual([]);
    expect(ownerView(OWNER.id).bookings[0]).toMatchObject({ status: "confirmed" });
    // Cash only once the driver is here.
    expect(() => ownerAction(booked.id, { owner_id: OWNER.id, action: "cash_received" })).toThrow();
    // Check-in opens 30 minutes before the start and needs the driver's code.
    expect(() => ownerAction(booked.id, { owner_id: OWNER.id, action: "check_in", credential: { method: "otp", otp: "123456" } })).toThrow(/closed/);
    vi.setSystemTime(T0 + hours(2) - 10 * 60_000);
    expect(() => ownerAction(booked.id, { owner_id: OWNER.id, action: "check_in", credential: { method: "otp", otp: "000000" } })).toThrow(/doesn't match/);
    expect(ownerAction(booked.id, { owner_id: OWNER.id, action: "check_in", credential: { method: "qr", qr_payload: booked.qr_payload } }, Date.now()))
      .toMatchObject({ status: "active", cash: { status: "due", amountPaise: 16000 } });
    // The owner collects the cash; the driver's app hears about it on its next sync.
    expect(ownerAction(booked.id, { owner_id: OWNER.id, action: "cash_received" })).toMatchObject({ cash: { status: "received", receivedAt: expect.any(String) } });
    expect(driverSync({ driver: DRIVER, bookings: [booked] }).events.map((e) => e.action)).toEqual(["check_in", "cash_received"]);
    expect(() => ownerAction(booked.id, { owner_id: OWNER.id, action: "cash_not_received" })).toThrow();
    expect(driverNote({ driver: DRIVER, booking_id: booked.id, kind: "message", text: "Running 5 min late" })).toHaveProperty("id");
    expect(ownerView(OWNER.id).notes[0]).toMatchObject({ from: "Demo Driver", text: "Running 5 min late", reference: "PF-TEST1" });
  });

  it("can report cash not received, and still mark it received if it turns up", () => {
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [] });
    driverSync({ driver: DRIVER, bookings: [push({ status: "active", hold_expires_at: null, checked_in_at: iso(T0) })] });
    const id = "b0000000-0000-4000-8000-000000000001";
    expect(ownerAction(id, { owner_id: OWNER.id, action: "cash_not_received" })).toMatchObject({ cash: { status: "not_received", reportedAt: expect.any(String) } });
    expect(() => ownerAction(id, { owner_id: OWNER.id, action: "cash_not_received" })).toThrow();
    expect(ownerAction(id, { owner_id: OWNER.id, action: "cash_received" })).toMatchObject({ cash: { status: "received" } });
  });

  it("frees the time when the owner cancels (nothing to refund), and keeps booked spaces when the owner drops them", () => {
    publishOwner({ owner: OWNER, listings: [listing()], reserved: [] });
    driverSync({ driver: DRIVER, bookings: [push({ status: "confirmed", hold_expires_at: null })] });
    expect(() => ownerAction("b0000000-0000-4000-8000-000000000001", { owner_id: OWNER.id, action: "cancel" })).toThrow(/reason/);
    const cancelled = ownerAction("b0000000-0000-4000-8000-000000000001", { owner_id: OWNER.id, action: "cancel", reason: "Emergency", details: "Family visiting" });
    expect(cancelled).toMatchObject({ status: "cancelled", cash: { status: "none" }, cancellation: { reason: "Emergency", details: "Family visiting" } });
    publishOwner({ owner: OWNER, listings: [], reserved: [] });
    const [kept] = driverSync({ driver: DRIVER, bookings: [] }).listings;
    expect(kept.linked).toMatchObject({ owner_listing_status: "archived", bookable: false });
    expect(() => publishOwner({ owner: { ...OWNER, id: "another-owner" }, listings: [listing({ ownerId: "another-owner" })], reserved: [] })).toThrow(/Another owner/);
  });

  it("applies an action only while it still fits the booking", () => {
    const b = { status: "cancelled" as const, cash_status: "none" as const, checked_in_at: null, checked_out_at: null };
    expect(applyOwnerAction(b, "approve", iso(T0))).toBe(false);
    expect(b.status).toBe("cancelled");
    const here = { status: "active" as const, checked_in_at: iso(T0), checked_out_at: null };
    // Older bookings have no cash field: read as due.
    expect(applyOwnerAction(here, "cash_received", iso(T0))).toBe(true);
    expect(here).toMatchObject({ cash_status: "received", cash_received_at: iso(T0) });
  });
});

describe("driver app with an host space (mock services)", () => {
  beforeEach(async () => {
    resetMockStore();
    await authService.signIn("driver@parkfee.dev", "ParkFee2026");
  });

  it("finds the space, honours its bays, blocks and notice, and books it as a request", async () => {
    publishOwner({
      owner: OWNER,
      listings: [listing({ availability: { week: week(), blocks: [{ id: "x", startsAt: iso(T0 + hours(26)), endsAt: iso(T0 + hours(30)) }], vacation: false, bufferMinutes: 0, noticeMinutes: 60 } })],
      reserved: [{ bookingId: "own-1", listingId: SPACE, bay: 1, startsAt: iso(T0 + hours(3)), endsAt: iso(T0 + hours(5)) }, { bookingId: "own-2", listingId: SPACE, bay: 2, startsAt: iso(T0 + hours(4)), endsAt: iso(T0 + hours(5)) }],
    });
    expect(findListing(SPACE)?.linked).toBeTruthy();
    const near = { name: "Indiranagar", location: { lat: 12.9719, lng: 77.6412 } };
    const res = await parkingService.search({ destination: near, radius_m: 3000, starts_at: iso(T0 + hours(2)), ends_at: iso(T0 + hours(3)) });
    expect(res.items.some((p) => p.id === SPACE && p.availability !== "unavailable")).toBe(true);

    const day = await availabilityService.day(SPACE, "2027-01-11");
    const state = (ms: number) => day.slots.find((s) => Date.parse(s.starts_at) === ms)?.state;
    expect(state(Date.parse("2027-01-11T08:30:00+05:30"))).toBe("unavailable"); // inside the hour of notice
    expect(state(T0 + hours(3) - 5 * 60_000)).toBe("available"); // 11:00: one bay still free
    expect(state(Date.parse("2027-01-11T12:30:00+05:30"))).toBe("booked"); // both bays taken
    const tomorrow = await availabilityService.day(SPACE, "2027-01-12");
    expect(tomorrow.slots.find((s) => s.starts_at === iso(Date.parse("2027-01-12T11:00:00+05:30")))?.state).toBe("unavailable"); // owner's block

    const details = await parkingService.get(SPACE);
    expect(details.photos.every((p) => p.kind !== "entrance")).toBe(true);
    const [vehicle] = await vehicleService.list();
    const b = await bookingService.create({ parking_id: SPACE, vehicle_id: vehicle.id, starts_at: "2027-01-11T10:00:00+05:30", ends_at: "2027-01-11T12:00:00+05:30", terms_version: details.site.terms_version }, "k1");
    // A request: nothing to pay now, the owner answers within 15 minutes, then the driver pays cash on arrival.
    expect(b).toMatchObject({ status: "pending_approval", needs_approval: true, access: null, cash: { amount_paise: 16000, status: "due" } });
    expect(Date.parse(b.hold_expires_at!)).toBe(T0 + 15 * 60_000);
  });
});

describe("owner link switch", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("is on in development, off in shared mode, and off in production builds unless OWNER_LINK=on", async () => {
    const { linkEnabled } = await import("@backend/lib/owner-link/http");
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "mock");
    vi.stubEnv("NODE_ENV", "development");
    expect(linkEnabled()).toBe(true);
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "shared");
    expect(linkEnabled()).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "mock");
    vi.stubEnv("NODE_ENV", "production");
    expect(linkEnabled()).toBe(false);
    vi.stubEnv("OWNER_LINK", "on");
    expect(linkEnabled()).toBe(true);
  });
});
