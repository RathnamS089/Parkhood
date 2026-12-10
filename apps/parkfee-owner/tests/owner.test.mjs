import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertListingChange, atLocal, availableWindows, canAct, chartDays, defaultAvailability, displayPlate, entriesBetween,
  hoursSummary, localDate, net, totalNet, validateAvailability, weekStart,
} from "../lib/owner/domain.ts";
import { readCheckInQr } from "../lib/owner/checkIn.ts";
import { newPasswordIssue } from "../lib/owner/password.ts";
import { demoOtp, demoWorkspace } from "../lib/owner/mock.ts";
import { transitionMockBooking } from "../lib/owner/services.ts";

const now = Date.parse("2026-12-10T09:30:00Z");

test("uses Kolkata calendar dates and Monday-start weeks", () => {
  assert.equal(localDate("2026-12-09T20:00:00Z"), "2026-12-10");
  assert.equal(atLocal("2026-12-10", "09:00"), "2026-12-10T03:30:00.000Z");
  assert.equal(weekStart("2026-12-13"), "2026-12-07");
});

test("aggregates net integer paise after commissions and refunds", () => {
  const { entries } = demoWorkspace(now);
  const filtered = entriesBetween(entries, "2026-11-01", "2026-11-30");
  assert.ok(filtered.some(item => item.refundPaise > 0));
  assert.equal(totalNet(filtered), filtered.reduce((sum, item) => sum + item.grossPaise - item.commissionPaise - item.refundPaise, 0));
  assert.equal(chartDays(entries, "2026-11-01", "2026-11-30").reduce((sum, item) => sum + item.amount, 0), totalNet(filtered));
});

test("charts one point per day and labels grouped days by their range", () => {
  const { entries } = demoWorkspace(now);
  const month = chartDays(entries, "2026-12-01", "2026-12-10");
  assert.equal(month.length, 10);
  assert.deepEqual(month.slice(0, 2).map(point => point.label), ["1 Dec", "2 Dec"]);
  for (const [index, point] of month.entries()) {
    const day = "2026-12-" + String(index + 1).padStart(2, "0");
    assert.equal(point.amount, totalNet(entriesBetween(entries, day, day)));
  }
  assert.deepEqual(chartDays(entries, "2026-12-07", "2026-12-09").map(point => point.label), ["Mon", "Tue", "Wed"]);
  const grouped = chartDays(entries, "2026-11-01", "2026-12-10");
  assert.equal(grouped.length, 31);
  assert.ok(grouped.every(point => /^\d+–\d+ [A-Z][a-z]{2}$|^\d+ [A-Z][a-z]{2}( – \d+ [A-Z][a-z]{2})?$/.test(point.label)), grouped.map(point => point.label).join(", "));
  assert.equal(grouped.reduce((sum, point) => sum + point.amount, 0), totalNet(entriesBetween(entries, "2026-11-01", "2026-12-10")));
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
  const state = demoWorkspace(now);
  const [listing] = state.listings;
  const [next] = state.bookings;
  assert.throws(() => assertListingChange(listing, { ...listing, capacity: 1 }, state.bookings), /bay/);
  assert.throws(() => assertListingChange(listing, { ...listing, availability: { ...listing.availability, blocks: [{ id: "block", startsAt: next.startsAt, endsAt: next.endsAt }] } }, state.bookings), /overlaps/);
  assert.doesNotThrow(() => assertListingChange(listing, { ...listing, capacity: 3 }, state.bookings));
});

test("approves a request and waits for payment before OTP check-in", () => {
  const state = demoWorkspace(now);
  const booking = state.bookings[2];
  assert.equal(transitionMockBooking(state, booking.id, "approve").status, "payment_pending");
  assert.equal(booking.paymentStatus, "unpaid");
  assert.equal(canAct(booking, "check_in"), false);
  assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now), /unavailable/);
});

test("requires the demo OTP and settles a departure once", () => {
  const state = demoWorkspace(now);
  const [booking] = state.bookings;
  assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: "123456" } }, now), /does not match/);
  assert.equal(booking.status, "confirmed");
  assert.equal(transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now).status, "active");
  const previous = state.payout.pendingPaise;
  assert.equal(transitionMockBooking(state, booking.id, "depart").status, "completed");
  assert.throws(() => transitionMockBooking(state, booking.id, "depart"), /unavailable/);
  const entries = state.entries.filter(item => item.bookingId === booking.id);
  assert.equal(entries.length, 1);
  assert.equal(state.payout.pendingPaise - previous, net(entries[0]));
});

test("requires a cancellation reason and keeps the refund state separate", () => {
  const state = demoWorkspace(now);
  const [booking] = state.bookings;
  assert.throws(() => transitionMockBooking(state, booking.id, "cancel"), /reason/);
  assert.equal(booking.status, "confirmed");
  transitionMockBooking(state, booking.id, "cancel", { reason: "Maintenance", details: " Gate repairs. " });
  assert.equal(booking.status, "cancelled");
  assert.equal(booking.paymentStatus, "refund_pending");
  assert.deepEqual(booking.cancellation, { reason: "Maintenance", details: "Gate repairs." });
});


test("enforces the driver's check-in window at the exact boundaries", () => {
  const state = demoWorkspace(now);
  const [booking] = state.bookings;
  const start = Date.parse(booking.startsAt);
  assert.equal(canAct(booking, "check_in", start - 30 * 60_000 - 1), false);
  assert.equal(canAct(booking, "check_in", start - 30 * 60_000), true);
  assert.equal(canAct(booking, "check_in", start + 10 * 60_000 - 1), true);
  assert.equal(canAct(booking, "check_in", start + 10 * 60_000), false);
  const earlyDeparture = { ...booking, endsAt: new Date(start + 60_000).toISOString() };
  assert.equal(canAct(earlyDeparture, "check_in", start + 60_000), false);
  const credential = { method: "otp", otp: demoOtp };
  assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential }, start - 31 * 60_000), /unavailable/);
  assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { credential }, start + 10 * 60_000), /unavailable/);
  assert.equal(booking.status, "confirmed");
});

test("accepts matching driver demo QR credentials while keeping production tokens separate", () => {
  const state = demoWorkspace(now);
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
  const state = demoWorkspace(now);
  const [booking] = state.bookings;
  assert.equal(booking.vehicle.plate_masked, "KA •••• 4821");
  assert.equal(displayPlate("KA 03 MN 4821"), "Plate unavailable");
  assert.ok(state.bookings.every(item => !("registration" in item.vehicle)));
  transitionMockBooking(state, booking.id, "check_in", { credential: { method: "otp", otp: demoOtp } }, now);
  assert.match(state.notifications[0].description, /KA •••• 4821/);
  assert.doesNotMatch(JSON.stringify(state), /KA \d{2} [A-Z]+ \d{4}/);
});

test("new owner passwords match the shared auth minimum", () => {
  assert.match(newPasswordIssue("Abcdefg7"), /10 characters/);
  assert.match(newPasswordIssue("nocapslong7"), /uppercase/);
  assert.match(newPasswordIssue("MissingDigits"), /number/);
  assert.equal(newPasswordIssue("LimeOrbit9Up"), null);
});
