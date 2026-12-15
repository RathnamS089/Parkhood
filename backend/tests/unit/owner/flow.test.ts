/**
 * Mapping owner_bookings_json() rows to the host workspace's Booking shape,
 * and the owner's cash actions (the SQL itself is covered by
 * backend/tests/db/owner-answer.test.ts and owner-workspace.test.ts).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { markCash, OwnerFlowError, toOwnerBooking, type OwnerBookingRow } from "@backend/lib/owner/flow";
import type { ServerDb } from "@backend/lib/server-db";

function row(over: Partial<OwnerBookingRow> = {}): OwnerBookingRow {
  return {
    id: "b1", reference: "PF-ABC123", property_id: "p1", property_title: "Indiranagar Driveway", bay: 2,
    driver_name: "Priya Sharma", vehicle_class: "hatchback", registration_number: "KA05MN4821", make_model: "Maruti Swift",
    starts_at: "2027-01-11T10:00:00.000Z", ends_at: "2027-01-11T12:00:00.000Z", db_status: "pending_approval",
    answer_by: "2027-01-11T08:20:00.000Z", parking_fee_paise: 8000, total_paise: 8000,
    cash: { amount_paise: 8000, status: "due", received_at: null, reported_at: null },
    cancelled_by: null, cancel_reason: null, checked_in_at: null, checked_out_at: null, created_at: "2027-01-11T08:05:00.000Z",
    ...over,
  };
}

describe("toOwnerBooking", () => {
  it("shows a request with its answer-by time, the cash to collect, the driver's first name and a masked plate only", () => {
    const b = toOwnerBooking(row());
    expect(b).toMatchObject({
      status: "pending_approval", answerBy: "2027-01-11T08:20:00.000Z", expectedPaise: 8000, parkingFeePaise: 8000,
      cash: { amountPaise: 8000, status: "due", receivedAt: null, reportedAt: null },
      customer: { name: "Priya", initials: "PS" }, vehicle: { type: "Hatchback", model: "Maruti Swift", plate_masked: "KA •••• 4821" }, bay: 2,
    });
    expect(JSON.stringify(b)).not.toContain("KA05MN4821");
    expect(b.cancellation).toBeUndefined();
  });

  it("adds extensions and overstay to the cash, as the SQL works it out", () => {
    const b = toOwnerBooking(row({ db_status: "completed", cash: { amount_paise: 15000, status: "received", received_at: "2027-01-11T10:05:00.000Z", reported_at: null } }));
    expect(b).toMatchObject({ status: "completed", expectedPaise: 15000, cash: { amountPaise: 15000, status: "received", receivedAt: "2027-01-11T10:05:00.000Z" } });
  });

  it("says who cancelled", () => {
    expect(toOwnerBooking(row({ db_status: "refunded", cancelled_by: "host", cancel_reason: "Gate repairs", answer_by: null })).cancellation)
      .toEqual({ reason: "Gate repairs", details: "" });
    expect(toOwnerBooking(row({ db_status: "cancelled", cancelled_by: "driver" })).cancellation?.reason).toBe("Cancelled by the driver");
  });
});

describe("markCash", () => {
  const db = (answer: unknown): ServerDb & { calls: { fn: string; args: Record<string, unknown> }[] } => {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    return {
      calls,
      async call<T>(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args });
        return (fn === "owner_bookings_json" ? [row({ db_status: "active", cash: { amount_paise: 8000, status: "received", received_at: "x", reported_at: null } })] : answer) as T;
      },
    };
  };

  it("sends the owner's answer and returns the updated booking", async () => {
    const d = db({ booking_id: "b1" });
    const b = await markCash(d, { hostId: "h1", bookingId: "b1", received: false, note: "  Said they'd pay later  " });
    expect(d.calls[0]).toEqual({ fn: "owner_booking_cash", args: { p_booking: "b1", p_host: "h1", p_received: false, p_note: "Said they'd pay later" } });
    expect(b.cash.status).toBe("received");
  });

  it("words every refusal", async () => {
    const cases: [string, string, string][] = [
      ["not_arrived", "not_arrived", "The driver hasn't checked in yet. Collect the cash when they arrive."],
      ["already", "already_received", "You've already marked this cash as received."],
      ["reported", "already_reported", "You've already reported this cash as not received. ParkFee support is following it up."],
      ["none", "nothing_owed", "Nothing is owed on this booking."],
    ];
    for (const [error, code, message] of cases) {
      const e = await markCash(db({ error }), { hostId: "h1", bookingId: "b1", received: true }).catch((x) => x);
      expect(e).toBeInstanceOf(OwnerFlowError);
      expect(e).toMatchObject({ status: 409, code, message });
    }
  });
});
