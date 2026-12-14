/**
 * Mapping owner_bookings_json() and owner_earnings_json() rows to the owner
 * app's shapes (the SQL itself is covered by backend/tests/db/owner-answer.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toOwnerBooking, toOwnerEarnings, type EarningsRow, type OwnerBookingRow } from "@backend/lib/owner/flow";

function row(over: Partial<OwnerBookingRow> = {}): OwnerBookingRow {
  return {
    id: "b1", reference: "PF-ABC123", property_id: "p1", property_title: "Indiranagar Driveway", bay: 2,
    driver_name: "Priya Sharma", vehicle_class: "hatchback", registration_number: "KA05MN4821", make_model: "Maruti Swift",
    starts_at: "2027-01-11T10:00:00.000Z", ends_at: "2027-01-11T12:00:00.000Z", db_status: "pending_approval", payment_status: "captured",
    answer_by: "2027-01-11T08:20:00.000Z", parking_fee_paise: 8000, commission_paise: 1200, host_payout_paise: 6800, total_paise: 9440,
    refund_paise: 0, cancelled_by: null, cancel_reason: null, checked_in_at: null, checked_out_at: null, created_at: "2027-01-11T08:05:00.000Z",
    ...over,
  };
}

describe("toOwnerBooking", () => {
  it("shows a paid request with its answer-by time, the driver's first name and a masked plate only", () => {
    const b = toOwnerBooking(row());
    expect(b).toMatchObject({
      status: "pending_approval", paymentStatus: "paid", answerBy: "2027-01-11T08:20:00.000Z", expectedPaise: 6800, parkingFeePaise: 8000,
      customer: { name: "Priya", initials: "PS" }, vehicle: { type: "Hatchback", model: "Maruti Swift", plate_masked: "KA •••• 4821" }, bay: 2,
    });
    expect(JSON.stringify(b)).not.toContain("KA05MN4821");
    expect(b.cancellation).toBeUndefined();
  });

  it("says who cancelled", () => {
    expect(toOwnerBooking(row({ db_status: "refunded", payment_status: "refunded", cancelled_by: "host", cancel_reason: "Gate repairs", answer_by: null })).cancellation)
      .toEqual({ reason: "Gate repairs", details: "" });
    expect(toOwnerBooking(row({ db_status: "cancelled", cancelled_by: "driver" })).cancellation?.reason).toBe("Cancelled by the driver");
  });
});

describe("toOwnerEarnings", () => {
  const entry = (over: Partial<EarningsRow["entries"][number]> = {}): EarningsRow["entries"][number] => ({
    id: "e1", booking_id: "b1", reference: "PF-ABC123", property_id: "p1", property_title: "Indiranagar Driveway", driver_name: "Priya Sharma",
    starts_at: "2027-01-11T10:00:00.000Z", ends_at: "2027-01-11T12:00:00.000Z", booking_status: "completed", gross_paise: 8000, commission_paise: 1200,
    adjustments_paise: 0, net_paise: 6800, status: "eligible", eligible_at: "2027-01-12T12:00:00.000Z", payout_id: null, created_at: "2027-01-11T08:05:00.000Z",
    ...over,
  });

  it("adds up the balance lines and lets the owner ask for what is ready", () => {
    const out = toOwnerEarnings({
      commission_bps: 1500, payout_hold_hours: 24, payout_account_status: "not_started",
      entries: [
        entry(),
        entry({ id: "e2", booking_id: "b2", status: "pending", net_paise: 3400, gross_paise: 4000, commission_paise: 600 }),
        entry({ id: "e3", booking_id: "b3", status: "paid", payout_id: "po1" }),
        entry({ id: "e4", booking_id: "b4", status: "reversed", gross_paise: 0, commission_paise: 0, net_paise: 0 }),
      ],
      payouts: [{ id: "po1", amount_paise: 6800, status: "processed", reference: "UTR123", created_at: "2027-01-05T00:00:00.000Z", processed_at: "2027-01-06T00:00:00.000Z", bookings: 1 }],
    }, new Map([["b2", 8000], ["b4", 8000]]));
    expect(out.payout).toMatchObject({ eligiblePaise: 6800, pendingPaise: 3400, inPayoutPaise: 0, paidPaise: 6800, canRequest: true, manual: true, commissionBps: 1500, payoutHoldHours: 24 });
    expect(out.payout.account).toBeUndefined();
    // A late cancellation: half the fee was refunded, the owner keeps the rest less 15%.
    expect(out.entries[1]).toMatchObject({ grossPaise: 8000, refundPaise: 4000, commissionPaise: 600, status: "pending", customerName: "Priya" });
    // A full refund: nothing kept.
    expect(out.entries[3]).toMatchObject({ grossPaise: 8000, refundPaise: 8000, commissionPaise: 0, status: "reversed" });
    expect(out.payout.history[0]).toEqual({ id: "po1", amountPaise: 6800, at: "2027-01-06T00:00:00.000Z", status: "settled", reference: "UTR123", bookings: 1 });
  });

  it("waits for an open payout request before taking another", () => {
    const out = toOwnerEarnings({
      commission_bps: 1500, payout_hold_hours: 24, payout_account_status: "active",
      entries: [entry(), entry({ id: "e2", booking_id: "b2", status: "in_payout", payout_id: "po2" })],
      payouts: [{ id: "po2", amount_paise: 6800, status: "pending", reference: null, created_at: "2027-01-13T00:00:00.000Z", processed_at: null, bookings: 1 }],
    });
    expect(out.payout).toMatchObject({ eligiblePaise: 6800, inPayoutPaise: 6800, canRequest: false });
    expect(out.payout.history[0].status).toBe("processing");
    expect(out.payout.account).toBeDefined();
  });
});
