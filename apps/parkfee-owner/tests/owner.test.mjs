import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertListingChange, atLocal, availableWindows, canAct, chartDays, defaultAvailability, entriesBetween,
  localDate, net, totalNet, validateAvailability, weekStart,
} from "../lib/owner/domain.ts";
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
  assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { otp: demoOtp }), /unavailable/);
});

test("requires the demo OTP and settles a departure once", () => {
  const state = demoWorkspace(now);
  const [booking] = state.bookings;
  assert.throws(() => transitionMockBooking(state, booking.id, "check_in", { otp: "123456" }), /does not match/);
  assert.equal(booking.status, "confirmed");
  assert.equal(transitionMockBooking(state, booking.id, "check_in", { otp: demoOtp }).status, "active");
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
