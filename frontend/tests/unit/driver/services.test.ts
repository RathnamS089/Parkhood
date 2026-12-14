/**
 * The mock adapters end to end: the same lifecycle the shared backend must
 * honour (see docs/driver-api-contract.md). Time is pinned with fake Date.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  authService, availabilityService, bookingService, mockBooking, notificationService, parkingService,
  identityService, mockWaitlist, paymentService, resetMockStore, reviewService, vehicleService, waitlistService,
} from "@/driver/services";
import type { Booking, DayAvailability } from "@shared/driver/types";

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

async function payFor(b: Booking) {
  const order = await paymentService.createOrder(b.id);
  return paymentService.confirm(order, { provider: "mock", mock_outcome: "success" });
}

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
    expect(b.status).toBe("payment_pending");
    expect(b.total_paise).toBe(quote.total_paise);
    expect(b.access).toBeNull();
    // Retrying with the same idempotency key does not double-book.
    expect((await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "key-1")).id).toBe(b.id);
    // The slot is now taken for anyone else.
    await expect(bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "key-2")).rejects.toMatchObject({ code: "conflict" });

    // A failed (simulated) payment leaves it unpaid; a successful one confirms it.
    const order = await paymentService.createOrder(b.id);
    expect(order.amount_paise).toBe(b.total_paise);
    expect(order.provider).toBe("mock");
    const failed = await paymentService.confirm(order, { provider: "mock", mock_outcome: "failure" });
    expect(failed.result.status).toBe("failed");
    expect(failed.booking.status).toBe("payment_pending");
    const paid = await payFor(b);
    expect(paid.booking.status).toBe("confirmed");
    expect(paid.booking.payment_status).toBe("captured");
    expect(paid.booking.access?.address).toMatch(/demo address/);

    // Check-in opens 30 minutes before arrival, with this space's method only.
    const start = Date.parse(win.starts_at), end = Date.parse(win.ends_at);
    at(start - 31 * 60_000);
    await expect(bookingService.checkIn(b.id, { method: "self" })).rejects.toMatchObject({ code: "conflict" });
    at(start - 10 * 60_000);
    await expect(bookingService.checkIn(b.id, { method: "otp" })).rejects.toMatchObject({ code: "validation" });
    const active = await bookingService.checkIn(b.id, { method: "self" });
    expect(active.status).toBe("active");
    expect((await bookingService.active())?.id).toBe(b.id);

    // Extend by 30 minutes when the next slot is free (checked server-side).
    const newEnd = new Date(end + 30 * 60_000).toISOString();
    const check = await availabilityService.checkExtension(b.id, newEnd);
    if (check.ok) {
      const ext = await paymentService.createOrder(b.id, "extension", newEnd);
      expect(ext.amount_paise).toBe(check.quote!.total_paise);
      const r = await paymentService.confirm(ext, { provider: "mock", mock_outcome: "success" });
      expect(r.booking.ends_at).toBe(newEnd);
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

    await expect(reviewService.submit({ booking_id: b.id, parking_rating: 6, owner_rating: 5, comment: null })).rejects.toMatchObject({ code: "validation" });
    const review = await reviewService.submit({ booking_id: b.id, parking_rating: 5, owner_rating: 4, comment: "Easy to find." });
    expect(review.parking_rating).toBe(5);
    expect((await bookingService.get(b.id)).reviewed).toBe(true);
    expect((await notificationService.list()).some((n) => n.title === "Checked out")).toBe(true);
  });

  it("expires an unpaid hold after 10 minutes", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-12"), 2);
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "hold");
    at(T0 + 11 * 60_000);
    expect((await bookingService.get(b.id)).status).toBe("expired");
    await expect(paymentService.createOrder(b.id)).rejects.toMatchObject({ code: "conflict" });
  });

  it("cancels with a full refund well before arrival", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-13"), 2);
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "cancel");
    await payFor(b);
    const c = await bookingService.cancel(b.id, "Plans changed");
    expect(c.status).toBe("cancelled");
    expect(c.refund_paise).toBe(b.total_paise);
    expect(c.payment_status).toBe("refunded");
    expect(c.access).toBeNull();
  });

  it("pays first on request-to-book spaces, then waits for the owner", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(REQUEST_ONLY, "2027-01-12"), 4);
    const b = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(REQUEST_ONLY) }, "req");
    expect(b).toMatchObject({ status: "payment_pending", needs_approval: true });
    const { booking: paid } = await payFor(b);
    expect(paid).toMatchObject({ status: "pending_approval", payment_status: "captured", access: null });
    // The owner has 15 minutes to answer.
    expect(Date.parse(paid.hold_expires_at!)).toBe(T0 + 15 * 60_000);
    const accepted = await mockBooking.simulateOwnerApproval(b.id);
    expect(accepted).toMatchObject({ status: "confirmed", hold_expires_at: null });
    expect(accepted.access).not.toBeNull();
    expect((await notificationService.list()).some((n) => /accepted\. You're booked/.test(n.title))).toBe(true);
  });

  it("refunds a paid request in full when the owner declines or doesn't answer", async () => {
    const [vehicle] = await vehicleService.list();
    const day = await availabilityService.day(REQUEST_ONLY, "2027-01-12");
    const terms = await termsOf(REQUEST_ONLY);
    const first = freeRun(day, 4);
    const a = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...first, terms_version: terms }, "req-a");
    await payFor(a);
    const declined = await mockBooking.simulateOwnerDecline(a.id);
    expect(declined).toMatchObject({ status: "cancelled", cancelled_by: "owner", payment_status: "refunded", refund_paise: a.total_paise });
    // The time is free again.
    const again = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...first, terms_version: terms }, "req-b");
    await payFor(again);
    at(T0 + 16 * 60_000);
    const lapsed = await bookingService.get(again.id);
    expect(lapsed).toMatchObject({ status: "expired", payment_status: "refunded", refund_paise: again.total_paise });
    await expect(mockBooking.simulateOwnerApproval(again.id)).rejects.toMatchObject({ code: "conflict" });
    expect((await notificationService.list()).some((n) => /^No answer from/.test(n.title))).toBe(true);
  });

  it("gives everything back when the driver withdraws a paid request", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(REQUEST_ONLY, "2027-01-11"), 4, T0 + hours(1));
    const b = await bookingService.create({ parking_id: REQUEST_ONLY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(REQUEST_ONLY) }, "req-w");
    await payFor(b);
    const withdrawn = await bookingService.cancel(b.id, "Found somewhere closer");
    expect(withdrawn).toMatchObject({ status: "cancelled", cancelled_by: "driver", refund_paise: b.total_paise });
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
  it("cancels a booking not checked in 10 minutes after start, with no refund", async () => {
    const [vehicle] = await vehicleService.list();
    const win = freeRun(await availabilityService.day(DRIVEWAY, "2027-01-11"), 2, T0 + hours(1));
    const b = await bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: await termsOf(DRIVEWAY) }, "ns");
    await payFor(b);
    at(Date.parse(win.starts_at) + 9 * 60_000);
    expect((await bookingService.get(b.id)).status).toBe("confirmed");
    at(Date.parse(win.starts_at) + 10 * 60_000);
    const after = await bookingService.get(b.id);
    expect(after.status).toBe("no_show");
    expect(after.refund_paise).toBe(0);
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
    expect(b.status).toBe("payment_pending");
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
