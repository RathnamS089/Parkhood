/**
 * Owner link, host side (frontend/host/link.ts): what Host mode publishes for
 * drivers in mock mode, and how drivers' bookings, messages and cash on
 * arrival land in the workspace. Ported from the separate owner app's tests.
 */
import assert from "node:assert/strict";
import { describe, it as test } from "vitest";
import { collectNow, type Workspace } from "@shared/owner/domain";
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
    startsAt: "2026-12-15T08:30:00.000Z", endsAt: "2026-12-15T10:30:00.000Z", status: "pending_approval",
    expectedPaise: 16_000, cash: { amountPaise: 16_000, status: "due", receivedAt: null, reportedAt: null }, parkingFeePaise: 16_000, bay: 2, answerBy: at(15), linked: true, createdAt: at(0), checkedInAt: null, checkedOutAt: null, review: null,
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

  test("turns drivers' changes into notifications, the cash ledger and messages, once each", () => {
    const state = demo(now);
    const before = state.notifications.length;
    const view = (booking: LinkedBooking, notes: View["notes"] = []): View => ({ epoch: "e1", version: 1, bookings: [booking], notes, listings: [{ id: booking.listingId, visibleToDrivers: true }] });
    const id = driverBooking(state).id;

    // The request arrives with nothing paid: the driver pays cash on arrival.
    mergeView(state, view(driverBooking(state)), { now: at(1) });
    assert.equal(state.notifications[0].title, "New booking request");
    assert.match(state.notifications[0].description, /Accept by/);
    assert.match(state.notifications[0].description, /₹160 in cash on arrival/);
    assert.equal(state.link!.state, "connected");
    assert.equal(state.link!.visible[driverBooking(state).listingId], true);
    assert.equal(state.entries.filter(entry => entry.bookingId === id).length, 0, "nothing to collect yet");

    mergeView(state, view(driverBooking(state)), { now: at(2) });
    assert.equal(state.notifications.length, before + 1, "no repeat for an unchanged booking");

    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null })), { now: at(3) });
    assert.equal(state.notifications[0].title, "Request accepted");
    assert.match(state.notifications[0].description, /pays you ₹160 in cash on arrival/);
    assert.equal(state.entries.filter(entry => entry.bookingId === id).length, 0, "still nothing to collect before arrival");

    const note: View["notes"][number] = { id: "n1", bookingId: id, listingId: driverBooking(state).listingId, reference: "PF-LINK01", from: "Demo", kind: "message", category: null, text: "Running ten minutes late", at: at(5) };
    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null }), [note]), { now: at(5) });
    mergeView(state, view(driverBooking(state, { status: "confirmed", answerBy: null }), [note]), { now: at(6) });
    assert.equal(state.notifications.filter(item => item.kind === "message").length, 1);
    assert.match(state.notifications[0].description, /Running ten minutes late/);

    // The driver checks in: the owner is told to collect the cash.
    const here = driverBooking(state, { status: "active", answerBy: null, checkedInAt: at(10) });
    mergeView(state, view(here, [note]), { now: at(10) });
    assert.equal(state.notifications[0].kind, "arrival");
    assert.equal(state.notifications[0].title, "Demo Driver arrived: collect ₹160 cash");
    assert.match(state.notifications[0].description, /KA •••• 4821/);
    let entries = state.entries.filter(entry => entry.bookingId === id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].status, "due");
    assert.equal(entries[0].amountPaise, 16_000);
    assert.equal(collectNow(state.bookings.find(item => item.id === id)!), true);

    // The owner marks the cash received (through the link); the driver side reports it back.
    const paid = driverBooking(state, { status: "active", answerBy: null, checkedInAt: at(10), cash: { amountPaise: 16_000, status: "received", receivedAt: at(12), reportedAt: null } });
    mergeView(state, view(paid, [note]), { now: at(12) });
    mergeView(state, view(paid, [note]), { now: at(13) });
    assert.equal(state.notifications[0].title, "Cash received: ₹160");
    assert.equal(state.notifications.filter(item => item.title === "Cash received: ₹160").length, 1, "once");
    entries = state.entries.filter(entry => entry.bookingId === id);
    assert.equal(entries[0].status, "received");
    assert.equal(entries[0].at, at(12));

    const done = { ...paid, status: "completed" as const, checkedOutAt: at(200) };
    mergeView(state, view(done, [note]), { now: at(201) });
    assert.equal(state.notifications[0].title, "Demo Driver has left");
    assert.equal(state.entries.filter(entry => entry.bookingId === id).length, 1);

    // A booking the driver side no longer reports leaves the workspace; the owner's own bookings stay.
    const own = state.bookings.filter(booking => !booking.linked).length;
    mergeView(state, { epoch: "e1", version: 2, bookings: [], notes: [], listings: [] }, { now: at(203) });
    assert.equal(state.bookings.filter(booking => booking.linked).length, 0);
    assert.equal(state.bookings.length, own);
  });

  test("a declined, withdrawn or unanswered request tells the owner and owes no cash", () => {
    const view = (booking: LinkedBooking): View => ({ epoch: "e1", version: 1, bookings: [booking], notes: [], listings: [] });
    const none = { amountPaise: 16_000, status: "none", receivedAt: null, reportedAt: null } as const;
    for (const [after, title] of [
      [{ status: "cancelled", cash: none, cancellation: { reason: "Owner declined the booking request", details: "" } }, "Request declined"],
      [{ status: "cancelled", cash: none, cancellation: { reason: "Cancelled by the driver", details: "" } }, "Request withdrawn"],
      [{ status: "expired", cash: none }, "Request PF-LINK01 expired"],
    ] as [Partial<LinkedBooking>, string][]) {
      const state = demo(now);
      mergeView(state, view(driverBooking(state)), { now: at(1) });
      mergeView(state, view(driverBooking(state, { ...after, answerBy: null })), { now: at(2) });
      assert.equal(state.notifications[0].title, title);
      assert.equal(state.entries.filter(entry => entry.bookingId === driverBooking(state).id).length, 0);
    }
  });

  test("a not-received report stays on the ledger for ParkFee to follow up", () => {
    const state = demo(now);
    const view = (booking: LinkedBooking): View => ({ epoch: "e1", version: 1, bookings: [booking], notes: [], listings: [] });
    mergeView(state, view(driverBooking(state, { status: "active", answerBy: null, checkedInAt: at(1) })), { now: at(1) });
    mergeView(state, view(driverBooking(state, { status: "completed", answerBy: null, checkedInAt: at(1), checkedOutAt: at(120) })), { now: at(120) });
    mergeView(state, view(driverBooking(state, { status: "completed", answerBy: null, checkedInAt: at(1), checkedOutAt: at(120), cash: { amountPaise: 16_000, status: "not_received", receivedAt: null, reportedAt: at(121) } })), { now: at(121) });
    assert.equal(state.notifications[0].title, "Reported: cash not received");
    const [entry] = state.entries.filter(item => item.bookingId === driverBooking(state).id);
    assert.equal(entry.status, "not_received");
    assert.equal(entry.amountPaise, 16_000);
  });

  test("links to Google Maps without a key", () => {
    assert.equal(googleMapsDirectionsUrl({ lat: 12.9705, lng: 77.6445 }), "https://www.google.com/maps/dir/?api=1&destination=12.970500,77.644500");
    assert.equal(googleMapsPinUrl({ lat: 12.9705, lng: 77.6445 }), "https://www.google.com/maps/search/?api=1&query=12.970500,77.644500");
  });
});
