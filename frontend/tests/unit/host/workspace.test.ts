/**
 * The host workspace's rules (shared/owner/domain.ts) and its mock engine
 * (frontend/host/mock): the cash ledger, hours, check-in, answers and cash on arrival.
 * Ported from the separate owner app's tests when it moved into /host.
 */
import assert from "node:assert/strict";
import { describe, it as test } from "vitest";
import {
  assertListingChange, atLocal, availableWindows, canAct, cashEntries, chartDays, collectNow, defaultAvailability, displayPlate, entriesBetween,
  hoursSummary, localDate, totalCollected, totalDue, totalNotReceived, validateAvailability, weekStart,
} from "@shared/owner/domain";
import { readCheckInQr, type CheckInCredential } from "@shared/owner/check-in";
import { demoOtp, demoWorkspace } from "@/host/mock/demo";
import { expireMockRequests, transitionMockBooking } from "@/host/mock/engine";

/** The demo driver account's sample workspace (the signed-in mock account hosts it). */
const demo = (at: number) => demoWorkspace({ id: "11111111-2222-4333-8444-555555555555", name: "Demo Driver", email: "driver@parkfee.dev" }, at);

describe("host workspace rules", () => {
  const now = Date.parse("2026-12-10T09:30:00Z");

  test("uses Kolkata calendar dates and Monday-start weeks", () => {
    assert.equal(localDate("2026-12-09T20:00:00Z"), "2026-12-10");
    assert.equal(atLocal("2026-12-10", "09:00"), "2026-12-10T03:30:00.000Z");
    assert.equal(weekStart("2026-12-13"), "2026-12-07");
  });

  test("the cash ledger counts collected cash and keeps a not-received report apart", () => {
    const { entries } = demo(now);
    const filtered = entriesBetween(entries, "2026-11-01", "2026-11-30");
    assert.ok(filtered.some(item => item.status === "not_received"), "last month has one report");
    assert.equal(totalCollected(filtered), filtered.filter(item => item.status === "received").reduce((sum, item) => sum + item.amountPaise, 0));
    assert.equal(totalNotReceived(filtered), filtered.filter(item => item.status === "not_received").reduce((sum, item) => sum + item.amountPaise, 0));
    assert.equal(chartDays(entries, "2026-11-01", "2026-11-30").reduce((sum, item) => sum + item.amount, 0), totalCollected(filtered));
    assert.ok(entries.every(item => !("commissionPaise" in item) && !("refundPaise" in item)), "no commission, no refunds");
  });

  test("charts one point per day and labels grouped days by their range", () => {
    const { entries } = demo(now);
    const month = chartDays(entries, "2026-12-01", "2026-12-10");
    assert.equal(month.length, 10);
    assert.deepEqual(month.slice(0, 2).map(point => point.label), ["1 Dec", "2 Dec"]);
    for (const [index, point] of month.entries()) {
      const day = "2026-12-" + String(index + 1).padStart(2, "0");
      assert.equal(point.amount, totalCollected(entriesBetween(entries, day, day)));
    }
    assert.deepEqual(chartDays(entries, "2026-12-07", "2026-12-09").map(point => point.label), ["Mon", "Tue", "Wed"]);
    const grouped = chartDays(entries, "2026-11-01", "2026-12-10");
    assert.equal(grouped.length, 31);
    assert.ok(grouped.every(point => /^\d+–\d+ [A-Z][a-z]{2}$|^\d+ [A-Z][a-z]{2}( – \d+ [A-Z][a-z]{2})?$/.test(point.label)), grouped.map(point => point.label).join(", "));
    assert.equal(grouped.reduce((sum, point) => sum + point.amount, 0), totalCollected(entriesBetween(entries, "2026-11-01", "2026-12-10")));
  });

  test("summarises weekly hours by grouping matching days", () => {
    const week = defaultAvailability().week;
    assert.equal(hoursSummary(week), "Mon–Fri 09:00–18:00");
    week[5] = { ...week[5], enabled: true, opens: "10:00", closes: "14:00" };
    week[2] = { ...week[2], enabled: false };
    assert.equal(hoursSummary(week), "Mon–Tue 09:00–18:00 · Thu–Fri 09:00–18:00 · Sat 10:00–14:00");
    assert.equal(hoursSummary(week.map(day => ({ ...day, enabled: false }))), "Closed every day");
  });

  test("displays overnight windows on each affected day", () => {
    const availability = defaultAvailability();
    availability.week[0] = { day: "Mon", enabled: true, opens: "18:00", closes: "03:00", overnight: true };
    validateAvailability(availability);
    const monday = availableWindows("2026-12-07", availability.week);
    const tuesday = availableWindows("2026-12-08", availability.week);
    assert.equal(monday[0].end, atLocal("2026-12-08"));
    assert.equal(tuesday[0].end, atLocal("2026-12-08", "03:00"));
    assert.throws(() => validateAvailability({ ...availability, week: availability.week.map(value => ({ ...value, opens: "10:00", closes: "20:00", overnight: true })) }), /closing times/);
  });

  test("preserves confirmed bookings when bays or blocks change", () => {
    const state = demo(now);
    const [listing] = state.listings;
    const [next] = state.bookings;
    assert.throws(() => assertListingChange(listing, { ...listing, capacity: 1 }, state.bookings), /bay/);
    assert.throws(() => assertListingChange(listing, { ...listing, availability: { ...listing.availability, blocks: [{ id: "block", startsAt: next.startsAt, endsAt: next.endsAt }] } }, state.bookings), /overlaps/);
    assert.doesNotThrow(() => assertListingChange(listing, { ...listing, capacity: 3 }, state.bookings));
  });

  test("accepting a request books it with cash due on arrival; declining or no answer frees the time", () => {
    const state = demo(now);
    const booking = state.bookings[2];
    assert.equal(booking.status, "pending_approval");
    assert.equal(booking.cash.status, "due");
    assert.equal(booking.cash.amountPaise, 24_000);
    assert.equal(transitionMockBooking(state, booking.id, "approve", {}, now).status, "confirmed");
    assert.equal(booking.cash.status, "due");
    assert.equal(state.entries.filter(item => item.bookingId === booking.id).length, 0, "nothing on the ledger until the driver arrives");
    assert.equal(collectNow(booking), false);

    const declined = demo(now);
    const request = declined.bookings[2];
    transitionMockBooking(declined, request.id, "reject", {}, now);
    assert.equal(request.status, "cancelled");
    assert.equal(request.cash.status, "none", "nothing was paid, so nothing to refund");

    const late = demo(now);
    const lapsed = late.bookings[2];
    assert.throws(() => transitionMockBooking(late, lapsed.id, "approve", {}, Date.parse(lapsed.answerBy!) + 1), /ran out/);
    assert.equal(lapsed.status, "expired");
    assert.equal(lapsed.cash.status, "none");
    assert.equal(expireMockRequests(late, Date.parse(lapsed.answerBy!) + 2), false, "expires once");
  });

  test("on arrival the owner is told to collect the cash, then marks it received", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    assert.equal(canAct(booking, "cash_received", now), false, "not before the driver arrives");
    assert.throws(() => transitionMockBooking(state, booking.id, "cash_received", {}, now), /unavailable/);
    transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now);
    assert.equal(state.notifications[0].kind, "arrival");
    assert.match(state.notifications[0].title, /arrived: collect ₹[\d,]+ cash$/);
    assert.equal(collectNow(booking), true);
    const [entry] = state.entries.filter(item => item.bookingId === booking.id);
    assert.equal(entry.status, "due");
    assert.equal(entry.amountPaise, booking.cash.amountPaise);
    const dueBefore = totalDue(state.entries);
    const collectedBefore = totalCollected(state.entries);

    transitionMockBooking(state, booking.id, "cash_received", {}, now + 60_000);
    assert.equal(booking.cash.status, "received");
    assert.ok(booking.cash.receivedAt);
    assert.equal(state.notifications[0].kind, "cash");
    assert.match(state.notifications[0].title, /^Cash received: ₹/);
    assert.equal(collectNow(booking), false);
    assert.equal(totalDue(state.entries), dueBefore - booking.cash.amountPaise);
    assert.equal(totalCollected(state.entries), collectedBefore + booking.cash.amountPaise);
    assert.throws(() => transitionMockBooking(state, booking.id, "cash_received", {}, now), /unavailable/, "only once");
    assert.throws(() => transitionMockBooking(state, booking.id, "cash_not_received", {}, now), /unavailable/);
  });

  test("cash not received is reported once and can still be marked received later", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now);
    transitionMockBooking(state, booking.id, "cash_not_received", {}, now);
    assert.equal(booking.cash.status, "not_received");
    assert.ok(booking.cash.reportedAt);
    assert.equal(state.notifications[0].title, "Reported: cash not received");
    assert.equal(state.entries.find(item => item.bookingId === booking.id)?.status, "not_received");
    assert.throws(() => transitionMockBooking(state, booking.id, "cash_not_received", {}, now), /unavailable/, "reported once");
    transitionMockBooking(state, booking.id, "cash_received", {}, now);
    assert.equal(booking.cash.status, "received");
  });

  test("an approved extension adds to the cash the driver owes", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    const listing = state.listings.find(item => item.id === booking.listingId)!;
    const before = booking.cash.amountPaise;
    booking.extension = { endsAt: new Date(Date.parse(booking.endsAt) + 3_600_000).toISOString() };
    transitionMockBooking(state, booking.id, "approve_extension", {}, now);
    assert.equal(booking.cash.amountPaise, before + listing.hourlyPaise);
    assert.equal(booking.expectedPaise, booking.cash.amountPaise);
  });

  test("the ledger only lists bookings where the driver arrived and owes or paid cash", () => {
    const state = demo(now);
    const listed = new Set(cashEntries(state.bookings).map(item => item.bookingId));
    for (const booking of state.bookings) {
      const owes = ["active", "completed", "disputed"].includes(booking.status) && booking.cash.status !== "none";
      if (owes) assert.ok(listed.has(booking.id), booking.reference);
      if (booking.status === "pending_approval" || booking.cash.status === "none") assert.equal(listed.has(booking.id), false, booking.reference);
    }
  });

  test("requires the demo OTP and settles a departure once", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: "123456" } }, now), /does not match/);
    assert.equal(booking.status, "confirmed");
    // Confirmed but not here yet: nothing to collect, so nothing on the ledger.
    assert.equal(state.entries.filter(item => item.bookingId === booking.id).length, 0);
    assert.equal(transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now).status, "active");
    assert.equal(transitionMockBooking(state, booking.id, "depart", {}, now).status, "completed");
    assert.throws(() => transitionMockBooking(state, booking.id, "depart"), /unavailable/);
    const entries = state.entries.filter(item => item.bookingId === booking.id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].status, "due", "still to collect after the stay");
    assert.equal(entries[0].amountPaise, booking.expectedPaise);
    assert.equal(collectNow(booking), true);
  });

  test("requires a cancellation reason; a cancelled booking owes no cash", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    assert.throws(() => transitionMockBooking(state, booking.id, "cancel"), /reason/);
    assert.equal(booking.status, "confirmed");
    transitionMockBooking(state, booking.id, "cancel", { reason: "Maintenance", details: " Gate repairs. " });
    assert.equal(booking.status, "cancelled");
    assert.equal(booking.cash.status, "none");
    assert.deepEqual(booking.cancellation, { reason: "Maintenance", details: "Gate repairs." });
  });


  test("enforces the driver's check-in window at the exact boundaries", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    const start = Date.parse(booking.startsAt);
    assert.equal(canAct(booking, "check_in", start - 30 * 60_000 - 1), false);
    assert.equal(canAct(booking, "check_in", start - 30 * 60_000), true);
    assert.equal(canAct(booking, "check_in", start + 10 * 60_000 - 1), true);
    assert.equal(canAct(booking, "check_in", start + 10 * 60_000), false);
    const earlyDeparture = { ...booking, endsAt: new Date(start + 60_000).toISOString() };
    assert.equal(canAct(earlyDeparture, "check_in", start + 60_000), false);
    const credential: CheckInCredential = { method: "otp", otp: demoOtp };
    assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential }, start - 31 * 60_000), /unavailable/);
    assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential }, start + 10 * 60_000), /unavailable/);
    assert.equal(booking.status, "confirmed");
  });

  test("accepts matching driver demo QR credentials while keeping production tokens separate", () => {
    const state = demo(now);
    const [booking, other] = state.bookings;
    const payload = "parkfee:mock:" + booking.id;
    const wrong = "parkfee:mock:" + other.id;
    const sharedPayload = "parkfee:check-in:v1:header.payload.signature";
    assert.equal(readCheckInQr(wrong, booking, true), null);
    assert.equal(readCheckInQr(demoOtp, booking, true), null);
    assert.equal(readCheckInQr(payload, booking, false), null);
    assert.equal(readCheckInQr(sharedPayload, booking, false), sharedPayload);
    assert.equal(readCheckInQr(sharedPayload, booking, true), null);
    assert.equal(readCheckInQr("parkfee:demo:PF-DEMO11", { ...booking, reference: "PF-DEMO11" }, true), "parkfee:demo:PF-DEMO11");
    assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential: { method: "qr", qr_payload: wrong } }, now), /does not match/);
    assert.equal(transitionMockBooking(state, booking.id, "check_in", { credential: { method: "qr", qr_payload: payload } }, now).status, "active");
    assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential: { method: "qr", qr_payload: payload } }, now), /unavailable/);
  });

  test("fixtures and arrival notifications use only masked plates", () => {
    const state = demo(now);
    const [booking] = state.bookings;
    assert.equal(booking.vehicle.plate_masked, "KA •••• 4821");
    assert.equal(displayPlate("KA 03 MN 4821"), "Plate unavailable");
    assert.ok(state.bookings.every(item => !("registration" in item.vehicle)));
    transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now);
    assert.match(state.notifications[0].description, /KA •••• 4821/);
    assert.doesNotMatch(JSON.stringify(state), /KA \d{2} [A-Z]+ \d{4}/);
  });
});
