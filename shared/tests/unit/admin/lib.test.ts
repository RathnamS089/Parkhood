import { describe, expect, it } from "vitest";
import { keyHint, moneyFrom, payable, refundedStatus, splitBooking } from "@shared/admin/lib";
import type { AdminBooking } from "@shared/admin/types";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-11T12:00:00+05:30");

function booking(p: Partial<AdminBooking> & { id: string }): AdminBooking {
  return {
    reference: `PF-${p.id}`, listing_id: "l1", listing_title: "Driveway", host_id: "h1", host_name: "Priya",
    driver_id: "d1", driver_name: "Rohan", starts_at: new Date(NOW - 3 * DAY).toISOString(), ends_at: new Date(NOW - 3 * DAY + 2 * 3_600_000).toISOString(),
    status: "completed", parking_fee_paise: 10_000, platform_fee_paise: 1_000, tax_paise: 180, total_paise: 11_180,
    refunded_paise: 0, refundable_paise: 11_180, hold_expires_at: null, created_at: new Date(NOW - 4 * DAY).toISOString(), source: "seed",
    payment: { provider: "mock", payment_id: "mock_pay_1", test_mode: true, status: "captured" },
    ...p,
  };
}

describe("splitBooking", () => {
  it("takes 15% of the parking fee from the host", () => {
    expect(splitBooking(booking({ id: "a" }))).toMatchObject({ refund: 0, keptParking: 10_000, keptPlatform: 1_000, gst: 180, commission: 1_500, hostNet: 8_500 });
  });
  it("takes a refund out of the parking fee first, then the platform fee", () => {
    expect(splitBooking(booking({ id: "b", refunded_paise: 4_000 }))).toMatchObject({ keptParking: 6_000, commission: 900, hostNet: 5_100, keptPlatform: 1_000 });
    expect(splitBooking(booking({ id: "c", refunded_paise: 10_500 }))).toMatchObject({ keptParking: 0, commission: 0, hostNet: 0, keptPlatform: 500, gst: 90 });
    expect(splitBooking(booking({ id: "d", refunded_paise: 11_180 }))).toMatchObject({ keptParking: 0, keptPlatform: 0, gst: 0 });
  });
});

describe("payable", () => {
  it("pays hosts a day after a booking ends, never for an unpaid or upcoming one", () => {
    expect(payable(booking({ id: "a" }), NOW)).toBe(true);
    expect(payable(booking({ id: "b", ends_at: new Date(NOW - 3_600_000).toISOString() }), NOW)).toBe(false);
    expect(payable(booking({ id: "c", status: "confirmed", starts_at: new Date(NOW + DAY).toISOString(), ends_at: new Date(NOW + DAY + 3_600_000).toISOString() }), NOW)).toBe(false);
    expect(payable(booking({ id: "d", payment: null }), NOW)).toBe(false);
  });
});

describe("moneyFrom", () => {
  it("totals the period, nets payouts already made and holds a suspended host's payout", () => {
    const rows = [
      booking({ id: "a" }),
      booking({ id: "b", refunded_paise: 4_000, payment: { provider: "mock", payment_id: "p2", test_mode: true, status: "partially_refunded" } }),
      booking({ id: "c", host_id: "h2", host_name: "Ravi" }),
      booking({ id: "old", created_at: new Date(NOW - 40 * DAY).toISOString() }),
      booking({ id: "unpaid", payment: null }),
    ];
    const m = moneyFrom(rows, [{ host_id: "h1", amount_paise: 5_000, at: new Date(NOW - 2 * DAY).toISOString() }], { now: NOW, periodDays: 30, suspendedHosts: new Set(["h2"]) });
    expect(m.totals.bookings).toBe(3);
    expect(m.totals.gross_paise).toBe(30_000);
    expect(m.totals.commission_paise).toBe(1_500 + 900 + 1_500);
    expect(m.totals.refunds_paise).toBe(4_000);
    const priya = m.hosts.find((h) => h.host_id === "h1")!;
    expect(priya).toMatchObject({ bookings: 2, net_paise: 8_500 + 5_100, paid_paise: 5_000, due_paise: 8_500 + 5_100 - 5_000, status: "due" });
    expect(m.hosts.find((h) => h.host_id === "h2")).toMatchObject({ suspended: true, status: "on_hold", due_paise: 8_500 });
    expect(m.totals.payout_due_paise).toBe(8_600 + 8_500);
    expect(m.payments.map((p) => p.reference)).not.toContain("PF-old");
  });
});

describe("small helpers", () => {
  it("shows a key hint without the secret part", () => {
    expect(keyHint("rzp_test_AbCdEfGh1234")).toBe("rzp_test_…1234");
    expect(keyHint(null)).toBeNull();
  });
  it("names the payment status after a refund", () => {
    expect(refundedStatus(0, 100)).toBe("captured");
    expect(refundedStatus(40, 100)).toBe("partially_refunded");
    expect(refundedStatus(100, 100)).toBe("refunded");
  });
});
