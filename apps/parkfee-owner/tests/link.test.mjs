import assert from "node:assert/strict";
import { test } from "node:test";
import { demoWorkspace } from "../lib/owner/mock.ts";
import { mapsDirectionsUrl, mapsPinUrl, mergeView, publishShape } from "../lib/owner/link.ts";

const now = Date.parse("2026-12-14T05:00:00Z");
const at = (minutes) => new Date(now + minutes * 60_000).toISOString();

function driverBooking(state, patch = {}) {
  const listing = state.listings.find(item => item.status === "live");
  return {
    id: "11111111-2222-4333-8444-555555555555", listingId: listing.id, reference: "PF-LINK01",
    customer: { name: "Demo Driver", initials: "DD" }, vehicle: { type: "Hatchback", model: "Maruti Suzuki Swift", plate_masked: "KA •••• 4821" },
    startsAt: "2026-12-15T08:30:00.000Z", endsAt: "2026-12-15T10:30:00.000Z", status: "pending_approval", paymentStatus: "pending",
    expectedPaise: 14_400, parkingFeePaise: 16_000, bay: 2, linked: true, createdAt: at(0), checkedInAt: null, checkedOutAt: null, review: null,
    ...patch,
  };
}

test("publishes every space but drafts, and only the owner's own held bays", () => {
  const state = demoWorkspace(now);
  const parked = state.listings.find(listing => listing.status !== "live");
  parked.status = "draft";
  state.bookings.push(driverBooking(state, { status: "confirmed" }));
  const shape = publishShape(state);
  assert.ok(shape.listings.length > 0);
  assert.ok(shape.listings.every(listing => listing.status !== "draft"));
  assert.ok(!shape.listings.some(listing => listing.id === parked.id));
  // A driver's own booking comes from the driver app, so it is never sent back as an owner hold.
  assert.ok(!shape.reserved.some(hold => hold.bookingId === "11111111-2222-4333-8444-555555555555"));
  for (const hold of shape.reserved) {
    const booking = state.bookings.find(item => item.id === hold.bookingId);
    assert.ok(["confirmed", "active"].includes(booking.status));
  }
  assert.deepEqual(Object.keys(shape.owner).sort(), ["bio", "id", "name", "verification"]);
});

test("turns drivers' changes into notifications, earnings and messages, once each", () => {
  const state = demoWorkspace(now);
  const before = state.notifications.length;
  const view = (booking, notes = []) => ({ epoch: "e1", version: 1, bookings: [booking], notes, listings: [{ id: booking.listingId, visibleToDrivers: true }] });

  mergeView(state, view(driverBooking(state)), { now: at(1) });
  assert.equal(state.notifications[0].title, "New booking request");
  assert.equal(state.link.state, "connected");
  assert.equal(state.link.visible[driverBooking(state).listingId], true);

  mergeView(state, view(driverBooking(state)), { now: at(2) });
  assert.equal(state.notifications.length, before + 1, "no repeat for an unchanged booking");

  mergeView(state, view(driverBooking(state, { status: "payment_pending" })), { now: at(3) });
  assert.equal(state.notifications[0].title, "Request accepted");
  mergeView(state, view(driverBooking(state, { status: "confirmed", paymentStatus: "paid" })), { now: at(4) });
  assert.equal(state.notifications[0].title, "Booking paid");

  const note = { id: "n1", bookingId: driverBooking(state).id, listingId: driverBooking(state).listingId, reference: "PF-LINK01", from: "Demo", kind: "message", category: null, text: "Running ten minutes late", at: at(5) };
  mergeView(state, view(driverBooking(state, { status: "confirmed", paymentStatus: "paid" }), [note]), { now: at(5) });
  mergeView(state, view(driverBooking(state, { status: "confirmed", paymentStatus: "paid" }), [note]), { now: at(6) });
  assert.equal(state.notifications.filter(item => item.kind === "message").length, 1);
  assert.match(state.notifications[0].description, /Running ten minutes late/);

  const pending = state.payout.pendingPaise;
  const done = driverBooking(state, { status: "completed", paymentStatus: "paid", checkedOutAt: at(200) });
  mergeView(state, view(done, [note]), { now: at(201) });
  mergeView(state, view(done, [note]), { now: at(202) });
  const entries = state.entries.filter(entry => entry.bookingId === done.id);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].grossPaise, 16_000);
  assert.equal(entries[0].commissionPaise, 1_600);
  assert.equal(state.payout.pendingPaise, pending + 14_400);

  // A booking the driver app no longer reports leaves the workspace; the owner's own bookings stay.
  const own = state.bookings.filter(booking => !booking.linked).length;
  mergeView(state, { epoch: "e1", version: 2, bookings: [], notes: [], listings: [] }, { now: at(203) });
  assert.equal(state.bookings.filter(booking => booking.linked).length, 0);
  assert.equal(state.bookings.length, own);
});

test("links to Google Maps without a key", () => {
  assert.equal(mapsDirectionsUrl(12.9705, 77.6445), "https://www.google.com/maps/dir/?api=1&destination=12.970500,77.644500");
  assert.equal(mapsPinUrl(12.9705, 77.6445), "https://www.google.com/maps/search/?api=1&query=12.970500,77.644500");
});
