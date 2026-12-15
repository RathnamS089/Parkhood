/**
 * Owner link, host side (frontend/host/link.ts): what Host mode publishes for
 * drivers in mock mode, and how drivers' bookings, messages and payments
 * land in the workspace. Ported from the separate owner app's tests.
 */
import assert from "node:assert/strict";
import { describe, it as test } from "vitest";
import { net, type Workspace } from "@shared/owner/domain";
import { googleMapsDirectionsUrl, googleMapsPinUrl } from "@shared/lib/directions";
import { demoWorkspace } from "@/host/mock/demo";
import { mergeView, publishShape } from "@/host/link";

type View = Parameters<typeof mergeView>[1] & { epoch: string; version: number; notes: NonNullable<Parameters<typeof mergeView>[1]["notes"]>; listings: NonNullable<Parameters<typeof mergeView>[1]["listings"]> };
type LinkedBooking = View["bookings"][number];

const now = Date.parse("2026-12-14T05:00:00Z");
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
const demo = (time: number) => demoWorkspace({ id: "11111111-2222-4333-8444-555555555555", name: "Demo Driver", email: "driver@parkfee.dev" }, time);

function driverBooking(state: Workspace, patch: Partial<LinkedBooking> = {}): LinkedBooking {
  const listing = state.listings.find(item => item.status === "live")!;
  return {
    id: "b1111111-2222-4333-8444-555555555555", listingId: listing.id, reference: "PF-LINK01",
    customer: { name: "Demo Driver", initials: "DD" }, vehicle: { type: "Hatchback", model: "Maruti Suzuki Swift", plate_masked: "KA •••• 4821" },
    startsAt: "2026-12-15T08:30:00.000Z", endsAt: "2026-12-15T10:30:00.000Z", status: "pending_approval", paymentStatus: "paid",
    expectedPaise: 13_600, parkingFeePaise: 16_000, bay: 2, answerBy: at(15), refundPaise: 0, linked: true, createdAt: at(0), checkedInAt: null, checkedOutAt: null, review: null,
    ...patch,
  } as LinkedBooking;
}

describe("owner link, host side", () => {
  test("publishes every space but drafts, and only the owner's own held bays", () => {
    const state = demo(now);
    const parked = state.listings.find(listing => listing.status !== "live")!;
    parked.status = "draft";
    state.bookings.push(driverBooking(state, { status: "confirmed" }));
    const shape = publishShape(state);
    assert.ok(shape.listings.length > 0);
    assert.ok(shape.listings.every(listing => listing.status !== "draft"));
    assert.ok(!shape.listings.some(listing => listing.id === parked.id));
    // A driver's own booking comes from the driver side, so it is never sent back as an owner hold.
    assert.ok(!shape.reserved.some(hold => hold.bookingId === "b1111111-2222-4333-8444-555555555555"));
    for (const hold of shape.reserved) {
      const booking = state.bookings.find(item => item.id === hold.bookingId)!;
      assert.ok(["confirmed", "active"].includes(booking.status));
    }
    assert.deepEqual(Object.keys(shape.owner).sort(), ["bio", "id", "name", "verification"]);
  });

  test("turns drivers' changes into notifications, earnings and messages, once each", () => {
    const state = demo(now);
    const before = state.notifications.length;
    const view = (booking: LinkedBooking, notes: View["notes"] = []): View => ({ epoch: "e1", version: 1, bookings: [booking], notes, listings: [{ id: booking.listingId, visibleToDrivers: true }] });

    // Pay first: the request arrives paid, with the time to answer by.
    mergeView(state, view(driverBooking(state)), { now: at(1) });
    assert.equal(state.notifications[0].title, "New paid booking request");
    assert.match(state.notifications[0].description, /Accept by/);
    assert.equal(state.link!.state, "connected");
    assert.equal(state.link!.visible[driverBooking(state).listingId], true);
    assert.equal(state.entries.filter(entry => entry.bookingId === driverBooking(state).id).length, 0, "no earnings before the owner accepts");

    mergeView(state, view(driverBooking(state)), { now: at(2) });
    assert.equal(state.notifications.length, before + 1, "no repeat for an unchanged booking");

    const pending = state.payout.pendingPaise;
    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null })), { now: at(3) });
    assert.equal(state.notifications[0].title, "Request accepted");
    let entries = state.entries.filter(entry => entry.bookingId === driverBooking(state).id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].grossPaise, 16_000);
    assert.equal(entries[0].commissionPaise, 2_400, "ParkFee's 15%");
    assert.equal(entries[0].status, "pending");
    assert.equal(state.payout.pendingPaise, pending + 13_600);

    const note: View["notes"][number] = { id: "n1", bookingId: driverBooking(state).id, listingId: driverBooking(state).listingId, reference: "PF-LINK01", from: "Demo", kind: "message", category: null, text: "Running ten minutes late", at: at(5) };
    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null }), [note]), { now: at(5) });
    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null }), [note]), { now: at(6) });
    assert.equal(state.notifications.filter(item => item.kind === "message").length, 1);
    assert.match(state.notifications[0].description, /Running ten minutes late/);

    const done = driverBooking(state, { status: "completed", answerBy: null, checkedOutAt: at(200) });
    mergeView(state, view(done, [note]), { now: at(201) });
    mergeView(state, view(done, [note]), { now: at(202) });
    entries = state.entries.filter(entry => entry.bookingId === done.id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].at, at(200));
    assert.equal(entries[0].status, "pending");
    assert.equal(net(entries[0]), 13_600);
    // A day after the stay it's ready to pay out.
    mergeView(state, view(done, [note]), { now: at(200 + 24 * 60) });
    assert.equal(state.entries.find(entry => entry.bookingId === done.id)!.status, "available");

    // A booking the driver side no longer reports leaves the workspace; the owner's own bookings stay.
    const own = state.bookings.filter(booking => !booking.linked).length;
    mergeView(state, { epoch: "e1", version: 2, bookings: [], notes: [], listings: [] }, { now: at(203) });
    assert.equal(state.bookings.filter(booking => booking.linked).length, 0);
    assert.equal(state.bookings.length, own);
  });

  test("a declined, withdrawn or unanswered request tells the owner and earns nothing", () => {
    const view = (booking: LinkedBooking): View => ({ epoch: "e1", version: 1, bookings: [booking], notes: [], listings: [] });
    for (const [after, title] of [
      [{ status: "cancelled", paymentStatus: "refunded", refundPaise: 18_880, cancellation: { reason: "Owner declined the booking request", details: "" } }, "Request declined"],
      [{ status: "cancelled", paymentStatus: "refunded", refundPaise: 18_880, cancellation: { reason: "Cancelled by the driver", details: "" } }, "Request withdrawn"],
      [{ status: "expired", paymentStatus: "refunded", refundPaise: 18_880 }, "Request PF-LINK01 expired"],
    ] as [Partial<LinkedBooking>, string][]) {
      const state = demo(now);
      mergeView(state, view(driverBooking(state)), { now: at(1) });
      mergeView(state, view(driverBooking(state, { ...after, answerBy: null })), { now: at(2) });
      assert.equal(state.notifications[0].title, title);
      assert.equal(state.entries.filter(entry => entry.bookingId === driverBooking(state).id).length, 0);
    }
  });

  test("waits for a request space's payment before telling the owner, and keeps a late cancellation's share", () => {
    const state = demo(now);
    const listing = state.listings.find(item => item.status === "live")!;
    listing.autoApprove = false;
    const before = state.notifications.length;
    const view = (booking: LinkedBooking): View => ({ epoch: "e1", version: 1, bookings: [booking], notes: [], listings: [] });
    mergeView(state, view(driverBooking(state, { status: "payment_pending", paymentStatus: "unpaid", answerBy: null })), { now: at(1) });
    assert.equal(state.notifications.length, before, "the driver is still paying");
    mergeView(state, view(driverBooking(state)), { now: at(2) });
    assert.equal(state.notifications[0].title, "New paid booking request");
    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null })), { now: at(3) });
    // The driver cancels late: half the parking fee comes back, the owner keeps the rest less 15%.
    mergeView(state, view(driverBooking(state, { status: "cancelled", answerBy: null, paymentStatus: "refunded", refundPaise: 8_000, cancellation: { reason: "Cancelled by the driver", details: "" } })), { now: at(4) });
    const [entry] = state.entries.filter(item => item.bookingId === driverBooking(state).id);
    assert.equal(entry.refundPaise, 8_000);
    assert.equal(entry.commissionPaise, 1_200);
    assert.equal(net(entry), 6_800);
  });

  test("links to Google Maps without a key", () => {
    assert.equal(googleMapsDirectionsUrl({ lat: 12.9705, lng: 77.6445 }), "https://www.google.com/maps/dir/?api=1&destination=12.970500,77.644500");
    assert.equal(googleMapsPinUrl({ lat: 12.9705, lng: 77.6445 }), "https://www.google.com/maps/search/?api=1&query=12.970500,77.644500");
  });
});
