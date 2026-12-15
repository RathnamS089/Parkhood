import { describe, expect, it } from "vitest";
import { cashBucket, DISPUTE_CATEGORY, moneyFrom } from "@shared/admin/lib";
import type { AdminBooking } from "@shared/admin/types";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-11T12:00:00+05:30");

function booking(p: Partial<AdminBooking> & { id: string }): AdminBooking {
  return {
    reference: `PF-${p.id}`, listing_id: "l1", listing_title: "Driveway", host_id: "h1", host_name: "Priya",
    driver_id: "d1", driver_name: "Rohan", starts_at: new Date(NOW - 3 * DAY).toISOString(), ends_at: new Date(NOW - 3 * DAY + 2 * 3_600_000).toISOString(),
    status: "completed", parking_fee_paise: 10_000, total_paise: 10_000,
    cash: { amount_paise: 10_000, status: "received", received_at: new Date(NOW - 3 * DAY + 600_000).toISOString(), reported_at: null },
    hold_expires_at: null, created_at: new Date(NOW - 4 * DAY).toISOString(), source: "seed",
    ...p,
  };
}

const cash = (status: AdminBooking["cash"]["status"], amount = 10_000): AdminBooking["cash"] =>
  ({ amount_paise: amount, status, received_at: status === "received" ? new Date(NOW - DAY).toISOString() : null, reported_at: status === "not_received" ? new Date(NOW - DAY).toISOString() : null });

describe("cashBucket", () => {
  it("files each booking's cash: received, due once the driver arrived, reported not received, or still to come", () => {
    expect(cashBucket(booking({ id: "a" }))).toBe("received");
    expect(cashBucket(booking({ id: "b", status: "active", cash: cash("due") }))).toBe("due");
    expect(cashBucket(booking({ id: "c", cash: cash("not_received") }))).toBe("not_received");
    expect(cashBucket(booking({ id: "d", status: "confirmed", cash: cash("due") }))).toBe("upcoming");
    expect(cashBucket(booking({ id: "e", status: "pending_approval", cash: cash("due") }))).toBe("upcoming");
    expect(cashBucket(booking({ id: "f", status: "cancelled", cash: cash("none") }))).toBeNull();
  });
});

describe("moneyFrom", () => {
  it("totals the cash for the period by host, worst first, and lists the latest", () => {
    const rows = [
      booking({ id: "a" }),
      booking({ id: "b", status: "active", cash: cash("due", 6_000) }),
      booking({ id: "c", host_id: "h2", host_name: "Ravi", cash: cash("not_received", 8_000) }),
      booking({ id: "next", status: "confirmed", starts_at: new Date(NOW + DAY).toISOString(), ends_at: new Date(NOW + DAY + 3_600_000).toISOString(), cash: cash("due", 4_000) }),
      booking({ id: "old", starts_at: new Date(NOW - 40 * DAY).toISOString() }),
      booking({ id: "gone", status: "cancelled", cash: cash("none") }),
    ];
    const m = moneyFrom(rows, { now: NOW, periodDays: 30, suspendedHosts: new Set(["h2"]) });
    expect(m.totals).toEqual({ bookings: 3, received_paise: 10_000, due_paise: 6_000, not_received_paise: 8_000, upcoming_paise: 4_000 });
    expect(m.hosts.map((h) => h.host_id)).toEqual(["h2", "h1"]);
    expect(m.hosts[0]).toMatchObject({ host_name: "Ravi", bookings: 1, not_received_paise: 8_000, suspended: true });
    expect(m.hosts[1]).toMatchObject({ bookings: 2, received_paise: 10_000, due_paise: 6_000, not_received_paise: 0, suspended: false });
    expect(m.cash.map((c) => c.reference).sort()).toEqual(["PF-a", "PF-b", "PF-c"]);
    expect(m.cash.find((c) => c.reference === "PF-c")).toMatchObject({ amount_paise: 8_000, status: "not_received", host_name: "Ravi" });
  });
});

describe("dispute categories", () => {
  it("names a host's cash report", () => {
    expect(DISPUTE_CATEGORY.cash_not_received).toBe("Cash not received");
  });
});
