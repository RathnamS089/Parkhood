/** The owner's profile and notifications in the host workspace's shapes (backend/lib/owner/workspace.ts). */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toOwnerNotice, toOwnerProfile } from "@backend/lib/owner/workspace";

const B = "b0000000-0000-4000-8000-000000000001";
const P = "a0000000-0000-4000-8000-000000000001";
const notice = (over: Record<string, unknown>) => ({ id: "n1", kind: "booking", title: "", body: "Body", link: "/host/bookings", booking_id: null, read_at: null, created_at: "2027-01-01T00:00:00Z", ...over });

describe("toOwnerNotice", () => {
  it("sorts the backend's notifications into the host workspace's kinds and links", () => {
    expect(toOwnerNotice(notice({ title: "New booking request", booking_id: B }))).toMatchObject({ kind: "approval", href: `/host/bookings/${B}`, read: false });
    expect(toOwnerNotice(notice({ title: "New booking", booking_id: B }))).toMatchObject({ kind: "new_booking" });
    expect(toOwnerNotice(notice({ title: "Driver checked in" }))).toMatchObject({ kind: "arrival" });
    expect(toOwnerNotice(notice({ title: "Driver checked out" }))).toMatchObject({ kind: "ending" });
    expect(toOwnerNotice(notice({ title: "Booking request expired" }))).toMatchObject({ kind: "cancellation" });
    // Cash on arrival: "Driver arrived: collect ₹80 cash" opens the booking; old payout notices read as cash.
    expect(toOwnerNotice(notice({ kind: "cash", title: "Driver arrived: collect ₹80 cash", link: `/host/bookings/${B}`, booking_id: B })))
      .toMatchObject({ kind: "cash", href: `/host/bookings/${B}` });
    expect(toOwnerNotice(notice({ kind: "payout", title: "Payout sent", link: "/host/earnings" }))).toMatchObject({ kind: "cash", href: "/host/revenue" });
    expect(toOwnerNotice(notice({ kind: "listing_review", title: "Your listing is live", link: `/host/listings/${P}`, read_at: "x" })))
      .toMatchObject({ kind: "verification", href: `/host/parking/${P}`, read: true, description: "Body" });
    expect(toOwnerNotice(notice({ kind: "message", title: "Message from Ravi", link: "/host/bookings" })).href).toBeUndefined();
  });
});

describe("toOwnerProfile", () => {
  it("fills in defaults for a new owner and shows a sent profile as in review", () => {
    const fresh = toOwnerProfile({ id: "u1", email: "o@example.test" }, { profile: { full_name: "Asha" }, host: { verification_status: "not_started", auto_accept: true }, prefs: null });
    expect(fresh).toMatchObject({
      id: "u1", role: "owner", name: "Asha", email: "o@example.test", onboarded: false, verification: "unsubmitted", permission: false,
      preferences: { theme: "system", hourlyPaise: 5000, autoApprove: true, email: true, push: false },
    });
    expect(fresh.preferences.availability.week).toHaveLength(7);
    const sent = toOwnerProfile({ id: "u1", email: null as unknown as string }, {
      profile: { host_onboarded_at: "2027-01-01", theme: "dark", phone: "+919876543210" },
      host: { verification_status: "not_started", bio: "Retired teacher", property_note: "Two-car driveway", permission_confirmed: true, default_hourly_paise: 6000, vacation_mode: true },
      prefs: { email_enabled: false, push_enabled: true },
    });
    expect(sent).toMatchObject({ onboarded: true, verification: "pending", bio: "Retired teacher", property: "Two-car driveway", permission: true, phone: "+919876543210",
      preferences: { theme: "dark", hourlyPaise: 6000, email: false, push: true, availability: { vacation: true } } });
  });
});
