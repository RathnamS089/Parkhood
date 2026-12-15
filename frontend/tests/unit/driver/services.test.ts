/**
 * The mock adapters end to end: the same lifecycle the shared backend must
 * honour (see docs/driver-api-contract.md). Time is pinned with fake Date.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authService, availabilityService, bookingService, mockBooking, notificationService, parkingService,
  identityService, mockWaitlist, resetMockStore, reviewService, vehicleService, waitlistService,
} from "@/driver/services";
import type { DayAvailability } from "@shared/driver/types";

const DRIVEWAY = "6b1f0c2e-8a4d-4c7e-9f00-000000000009"; // self check-in, 24 h, instant book
const REQUEST_ONLY = "6b1f0c2e-8a4d-4c7e-9f00-000000000006"; // needs the owner's approval
const JP_NAGAR = { name: "JP Nagar", location: { lat: 12.9063, lng: 77.5857 } };
const T0 = Date.parse("2027-01-11T08:05:00+05:30");

const at = (ms: number) => vi.setSystemTime(ms);
const hours = (h: number) => h * 3_600_000;

/** First run of `n` free slots at or after `from`. */
function freeRun(day: DayAvailability, n: number, from = 0) {
  const s = day.slots;
  for (let i = 0; i + n <= s.length; i++) {
    if (Date.parse(s[i].starts_at) < from) continue;
    if (s.slice(i, i + n).every((x) => x.state === "available")) return { starts_at: s[i].starts_at, ends_at: s[i + n - 1].ends_at };
  }
  throw new Error("no free run");
}

const termsOf = async (id: string) => (await parkingService.get(id)).site.terms_version;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(T0);
  resetMockStore();
  await authService.signIn("driver@parkfee.dev", "ParkFee2026");
});
afterEach(() => vi.useRealTimers());

describe("auth (mock)", () => {
  it("rejects a wrong password and signs out", async () => {
    await expect(authService.signIn("driver@parkfee.dev", "nope")).rejects.toMatchObject({ code: "unauthenticated" });
    await authService.signOut();
    expect(await authService.getSession()).toBeNull();
    await expect(bookingService.list()).rejects.toMatchObject({ code: "unauthenticated" });
  });
  it("registers a new driver who then onboards", async () => {
    await authService.signOut();
    const { session } = await authService.signUp({ full_name: "Asha", email: "Asha@Example.com", password: "Parking2026x" });
    expect(session?.user.email).toBe("asha@example.com");
    expect(session?.user.onboarded_at).toBeNull();
    const u = await authService.completeOnboarding({ full_name: "Asha K", phone: "+919876543210", accepted_terms: true });
    expect(u.onboarded_at).not.toBeNull();
    await expect(authService.signUp({ full_name: "x", email: "asha@example.com", password: "Parking2026x" })).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("search and details", () => {
  it("finds spaces near the destination, filters and sorts them", async () => {
    const q = { destination: JP_NAGAR, radius_m: 10_000, starts_at: new Date(T0 + hours(2)).toISOString(), ends_at: new Date(T0 + hours(4)).toISOString() };
    const all = await parkingService.search(q);
    expect(all.items.length).toBeGreaterThan(2);
    const covered = await parkingService.search(q, { covered: true });
    expect(covered.items.every((p) => p.covered)).toBe(true);
    const cheap = await parkingService.search(q, {}, "price");
    // Free spaces first, each group sorted by price; booked ones are still listed (for the waiting queue).
    const free = cheap.items.filter((p) => p.availability !== "unavailable").map((p) => p.hourly_paise);
    expect(free).toEqual([...free].sort((a, b) => a - b));
    const firstBooked = cheap.items.findIndex((p) => p.availability === "unavailable");
    if (firstBooked !== -1) expect(cheap.items.slice(firstBooked).every((p) => p.availability === "unavailable")).toBe(true);
    expect(all.items.every((p) => typeof p.spaces_count === "number")).toBe(true);
    await expect(parkingService.search({ ...q, ends_at: q.starts_at })).rejects.toMatchObject({ code: "validation" });
  });
  it("never reveals the exact address before booking", async () => {
    const d = await parkingService.get(DRIVEWAY);
    const json = JSON.stringify(d);
    expect(json).not.toMatch(/Kodihalli|demo address|gate code/i);
    expect(d.approx_area).toBeTruthy();
  });
  it("saves and unsaves a space", async () => {
    await parkingService.setSaved(DRIVEWAY, true);
    expect(await parkingService.savedIds()).toContain(DRIVEWAY);
    await parkingService.setSaved(DRIVEWAY, false);
    expect(await parkingService.savedIds()).not.toContain(DRIVEWAY);
  });
});

describe("booking lifecycle", () => {
  it("books, pays, checks in, extends, checks out with overstay and reviews", async () => {
    const [vehicle] = await vehicleService.list();
    const day = await availabilityService.day(DRIVEWAY, "2027-01-11");
    const win = freeRun(day, 4, T0 + hours(1)); // 2 h, starting an hour or more from now
    const quote = await availabilityService.quote(DRIVEWAY, win.starts_at, win.ends_at);
    expect(quote.minutes).toBe(120);

    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "key-1");
    // Instant book: confirmed straight away, nothing to pay now, the price is the cash for the owner.
    expect(b.status).toBe("confirmed");
    expect(b.total_paise).toBe(quote.total_paise);
    expect(quote.total_paise).toBe(quote.parking_fee_paise);
    expect(b.cash).toEqual({ amount_paise: quote.total_paise, status: "due", received_at: null, reported_at: null });
    expect(b.access?.address).toMatch(/demo address/);
    // Retrying with the same idempotency key does not double-book.
    expect((await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "key-1")).id).toBe(b.id);
    // The slot is now taken for anyone else.
    await expect(bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "key-2")).rejects.toMatchObject({ code: "conflict" });

    expect((await notificationService.list()).find((n) => n.title === "You're booked")?.body).toMatch(/in cash when you arrive/);
    // No cash changes hands before the driver arrives.
    await expect(mockBooking.simulateCash(b.id, true)).rejects.toMatchObject({ code: "conflict" });

    // Check-in opens 30 minutes before arrival, with this space's method only.
    const start = Date.parse(win.starts_at), end = Date.parse(win.ends_at);
    at(start - 31 * 60_000);
    await expect(bookingService.checkIn(b.id, { method: "self" })).rejects.toMatchObject({ code: "conflict" });
    at(start - 10 * 60_000);
    await expect(bookingService.checkIn(b.id, { method: "otp" })).rejects.toMatchObject({ code: "validation" });
    const active = await bookingService.checkIn(b.id, { method: "self" });
    expect(active.status).toBe("active");
    expect((await bookingService.active())?.id).toBe(b.id);
    expect((await notificationService.list()).some((n) => n.kind === "cash" && /in cash$/.test(n.title))).toBe(true);

    // Extend by 30 minutes when the next slot is free (checked server-side); the extra goes on the cash.
    const newEnd = new Date(end + 30 * 60_000).toISOString();
    const check = await availabilityService.checkExtension(b.id, newEnd);
    if (check.ok) {
      const r = await bookingService.extend(b.id, newEnd);
      expect(r.ends_at).toBe(newEnd);
      expect(r.cash.amount_paise).toBe(b.total_paise + check.quote!.total_paise);
    } else {
      expect(check.reason).toMatch(/booked or closed/);
    }
    const finalEnd = Date.parse((await bookingService.get(b.id)).ends_at);

    // Leave 25 minutes late: 15 billable minutes after the grace = one block at 1.5×.
    at(finalEnd + 25 * 60_000);
    const out = await bookingService.checkOut(b.id);
    expect(out.booking.status).toBe("completed");
    expect(out.additional_charges).toHaveLength(1);
    expect(out.additional_charges[0].paise).toBe(Math.round(4500 * 0.5 * 1.5));
    expect(out.final_amount_paise).toBeGreaterThan(b.total_paise);
    expect(out.final_amount_paise).toBe(out.booking.cash.amount_paise);
    // The owner marks the cash received (simulated here: demo spaces have no owner).
    expect((await mockBooking.simulateCash(b.id, true)).cash).toMatchObject({ status: "received", received_at: expect.any(String) });

    await expect(reviewService.submit({ booking_id: b.id, parking_rating: 6, owner_rating: 5, comment: null })).rejects.toMatchObject({ code: "validation" });
    const review = await reviewService.submit({ booking_id: b.id, parking_rating: 5, owner_rating: 4, comment: "Easy to find." });
    expect(review.parking_rating).toBe(5);
    expect((await bookingService.get(b.id)).reviewed).toBe(true);
    expect((await notificationService.list()).some((n) => n.title === "Checked out")).toBe(true);
  });

  it("cancels for free before arrival: nothing was paid", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-13"), 2);
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "cancel");
    const c = await bookingService.cancel(b.id, "Plans changed");
    expect(c).toMatchObject({ status: "cancelled", cancelled_by: "driver", access: null, cash: { status: "none" } });
    // The time is free again.
    expect((await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "again")).status).toBe("confirmed");
  });

  it("sends a request on request-to-book spaces, with nothing to pay now, and the owner answers", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(REQUEST_ONLY, "2027-01-12"), 4);
    const b = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(REQUEST_ONLY) }, "req");
    expect(b).toMatchObject({ status: "pending_approval", needs_approval: true, access: null, cash: { status: "due", amount_paise: b.total_paise } });
    // The owner has 15 minutes to answer.
    expect(Date.parse(b.hold_expires_at!)).toBe(T0 + 15 * 60_000);
    const accepted = await mockBooking.simulateOwnerApproval(b.id);
    expect(accepted).toMatchObject({ status: "confirmed", hold_expires_at: null });
    expect(accepted.access).not.toBeNull();
    expect((await notificationService.list()).find((n) => /accepted\. You're booked/.test(n.title))?.body).toMatch(/in cash when you arrive/);
  });

  it("frees the time when the owner declines or doesn't answer; nothing to refund", async () => {
    const [vehicle] = await vehicleService.list();
    const day = await availabilityService.day(REQUEST_ONLY, "2027-01-12");
    const terms = await termsOf(REQUEST_ONLY);
    const first = freeRun(day, 4);
    const a = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...first, terms_version: terms }, "req-a");
    const declined = await mockBooking.simulateOwnerDecline(a.id);
    expect(declined).toMatchObject({ status: "cancelled", cancelled_by: "owner", cash: { status: "none" } });
    // The time is free again.
    const again = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...first, terms_version: terms }, "req-b");
    at(T0 + 16 * 60_000);
    expect(await bookingService.get(again.id)).toMatchObject({ status: "expired", cash: { status: "none" } });
    await expect(mockBooking.simulateOwnerApproval(again.id)).rejects.toMatchObject({ code: "conflict" });
    expect((await notificationService.list()).some((n) => /^No answer from/.test(n.title))).toBe(true);
  });

  it("lets the driver withdraw a request for free", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(REQUEST_ONLY, "2027-01-11"), 4, T0 + hours(1));
    const b = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(REQUEST_ONLY) }, "req-w");
    const withdrawn = await bookingService.cancel(b.id, "Found somewhere closer");
    expect(withdrawn).toMatchObject({ status: "cancelled", cancelled_by: "driver", cash: { status: "none" } });
  });

  it("shows the driver when the owner reports the cash as not received, and when it's sorted", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-11"), 2, T0 + hours(1));
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "cash-no");
    at(Date.parse(win.starts_at) - 5 * 60_000);
    await bookingService.checkIn(b.id, { method: "self" });
    const reported = await mockBooking.simulateCash(b.id, false);
    expect(reported.cash).toMatchObject({ status: "not_received", reported_at: expect.any(String) });
    expect((await mockBooking.simulateCash(b.id, true)).cash.status).toBe("received");
    await expect(mockBooking.simulateCash(b.id, true)).rejects.toMatchObject({ code: "conflict" });
  });

  it("refuses a vehicle the space doesn't take", async () => {
    const bike = await vehicleService.create({ type: "two_wheeler", registration_number: "KA 51 EX 1234", make: "Honda", model: "Activa", colour: "Grey", is_default: false } as never);
    const win = freeRun(await availabilityService.day(REQUEST_ONLY, "2027-01-12"), 4);
    await expect(bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: bike.id, ...win, terms_version: await termsOf(REQUEST_ONLY) }, "bike")).rejects.toMatchObject({ code: "validation" });
  });
});

describe("vehicles", () => {
  it("adds, edits, sets default and removes", async () => {
    const v = await vehicleService.create({ type: "suv", registration_number: "ka-01-ab-1234", make: "Mahindra", model: "XUV700", colour: "White", is_default: false } as never);
    expect(v.registration_number).toBe("KA01AB1234");
    await expect(vehicleService.create({ type: "suv", registration_number: "KA01AB1234", make: "x", model: "y", colour: null, is_default: false } as never)).rejects.toMatchObject({ code: "conflict" });
    await expect(vehicleService.create({ type: "suv", registration_number: "123", make: "x", model: "y", colour: null, is_default: false } as never)).rejects.toMatchObject({ code: "validation" });
    expect((await vehicleService.update(v.id, { colour: "Black" })).colour).toBe("Black");
    await vehicleService.setDefault(v.id);
    expect((await vehicleService.list())[0].id).toBe(v.id);
    await vehicleService.remove(v.id);
    const left = await vehicleService.list();
    expect(left.some((x) => x.id === v.id)).toBe(false);
    expect(left.filter((x) => x.is_default)).toHaveLength(1);
  });
});

describe("booking details: licence, ID, terms and fit", () => {
  it("keeps only the ID's last 4 characters", async () => {
    const saved = await identityService.save({ licence_number: "ka-01 2019 0012345", id_type: "pan", id_number: "abcde1234f" });
    expect(saved).toMatchObject({ licence_number: "KA0120190012345", id_type: "pan", id_last4: "234F" });
    expect(JSON.stringify(await identityService.get())).not.toContain("ABCDE");
    await expect(identityService.save({ licence_number: "123", id_type: "pan", id_number: "ABCDE1234F" })).rejects.toMatchObject({ code: "validation" });
  });
  it("records the accepted terms and shows the owner a masked licence", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-12"), 2);
    await expect(bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: "old" }, "t0")).rejects.toMatchObject({ code: "conflict" });
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "t1");
    expect(b.terms_version).toBe(await termsOf(DRIVEWAY));
    expect(b.driver_details?.licence_masked).toBe("KA •••• 2345");
    expect(b.check_in_deadline).toBe(new Date(Date.parse(win.starts_at) + 10 * 60_000).toISOString());
  });
  it("refuses a vehicle too big for the bay", async () => {
    const van = await vehicleService.create({ type: "suv", registration_number: "KA03MM7777", make: "Toyota", model: "Fortuner", colour: null, fuel: null, is_default: false, length_cm: 600, width_cm: 300, height_cm: 190 } as never);
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-12"), 2);
    await expect(bookingService.create({ parking_id: DRIVEWAY, vehicle_id: van.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "van")).rejects.toMatchObject({ code: "validation", message: expect.stringMatching(/doesn't fit/) });
  });
});

describe("no-show and the waiting queue", () => {
  it("marks a booking not checked in 10 minutes after start as a no-show, with nothing owed", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-11"), 2, T0 + hours(1));
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "ns");
    at(Date.parse(win.starts_at) + 9 * 60_000);
    expect((await bookingService.get(b.id)).status).toBe("confirmed");
    at(Date.parse(win.starts_at) + 10 * 60_000);
    const after = await bookingService.get(b.id);
    expect(after.status).toBe("no_show");
    expect(after.cash.status).toBe("none");
    await expect(bookingService.checkIn(b.id, { method: "self" })).rejects.toMatchObject({ code: "conflict" });
  });

  it("offers released time to the first driver waiting, who has 5 minutes to accept", async () => {
    const [vehicle] = await vehicleService.list();
    const day = await availabilityService.day(DRIVEWAY, "2027-01-12");
    const i = day.slots.findIndex((s) => s.state === "booked");
    expect(i).toBeGreaterThan(-1);
    let j = i; while (day.slots[j + 1]?.state === "booked") j++;
    if (j === i) j = i + 1; // min stay is 1 h
    const range = { starts_at: day.slots[i].starts_at, ends_at: day.slots[j].ends_at };
    const terms = await termsOf(DRIVEWAY);
    await expect(waitlistService.join({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...freeRun(day, 2), terms_version: terms })).rejects.toMatchObject({ code: "conflict" });
    const w = await waitlistService.join({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...range, terms_version: terms });
    expect(w).toMatchObject({ status: "waiting", position: 1 });
    await expect(waitlistService.accept(w.id)).rejects.toMatchObject({ code: "conflict" });

    const offered = await mockWaitlist.simulateRelease(w.id);
    expect(offered.status).toBe("offered");
    expect(Date.parse(offered.offer_expires_at!)).toBe(T0 + 5 * 60_000);
    const b = await waitlistService.accept(w.id);
    expect(b.status).toBe("confirmed");
    expect(b.starts_at).toBe(range.starts_at);
    expect((await waitlistService.list())[0].status).toBe("accepted");
  });

  it("passes a lapsed offer on", async () => {
    const [vehicle] = await vehicleService.list();
    const day = await availabilityService.day(DRIVEWAY, "2027-01-12");
    const i = day.slots.findIndex((s) => s.state === "booked");
    const range = { starts_at: day.slots[i].starts_at, ends_at: day.slots[i + 1].ends_at };
    const w = await waitlistService.join({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...range, terms_version: await termsOf(DRIVEWAY) });
    await mockWaitlist.simulateRelease(w.id);
    at(T0 + 6 * 60_000);
    expect((await waitlistService.list())[0].status).toBe("expired");
    await expect(waitlistService.accept(w.id)).rejects.toMatchObject({ code: "conflict" });
  });
});
