/**
 * The owner's side of a booking in shared mode (Supabase + Razorpay):
 *
 *   answerRequest     accept or decline a paid request; a decline refunds the
 *                     driver in full straight away
 *   expireRequests    requests nobody answered in time: expired and refunded
 *                     in full (cron, and before anyone reads their bookings)
 *   ownerBookings     the owner's bookings, plates masked
 *   ownerEarnings     the earnings ledger and payout records
 *   requestPayout     records a payout of what is ready (no money moves:
 *                     ParkFee pays by hand until Razorpay Route is set up)
 *
 * SQL: backend/supabase/migrations/20261214000016_owner_answer_payouts.sql.
 * `db.call` is a thin wrapper over supabase.rpc so tests can run it on pg.
 */
import type { BookingStatus } from "@shared/driver/types";
import { COMMISSION_BPS } from "@shared/lib/commission";
import { OWNER_VEHICLE, ownerPaymentStatus } from "@shared/lib/owner-link/transitions";
import { maskPlate } from "@shared/lib/plates";
import type { OwnerBooking, OwnerEarnings, OwnerEntry, OwnerEntryStatus, OwnerPayout } from "@shared/owner/types";
import { appStatus } from "@backend/lib/payments/booking-dto";
import { issueRefund, type PaymentsDb } from "@backend/lib/payments/flow";
import type { RazorpayClient } from "@backend/lib/payments/razorpay";
import type { PaymentStatus } from "@shared/driver/types";

export class OwnerFlowError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = "OwnerFlowError";
  }
}

export interface OwnerDeps {
  db: PaymentsDb;
  /** Null when Razorpay isn't configured: refunds stay open for /api/cron/payments to send. */
  rzp: RazorpayClient | null;
}

/** What booking_request_close() / owner_booking_answer() return. */
interface Close {
  booking_id: string;
  outcome: string;
  refund_id?: string | null;
  refund_paise?: number;
  provider_payment_id?: string | null;
  error?: string;
  status?: string;
}

async function sendRefund(deps: OwnerDeps, c: Close, reason: string) {
  if (!c.refund_id || !c.provider_payment_id || !c.refund_paise || !deps.rzp) return false;
  return (await issueRefund({ db: deps.db, rzp: deps.rzp }, { refundId: c.refund_id, paymentId: c.provider_payment_id, amount: c.refund_paise, reason })).sent;
}

/* --------------------------------- mapping -------------------------------- */

export interface OwnerBookingRow {
  id: string;
  reference: string;
  property_id: string;
  property_title: string;
  bay: number;
  driver_name: string;
  vehicle_class: string | null;
  registration_number: string | null;
  make_model: string | null;
  starts_at: string;
  ends_at: string;
  db_status: string;
  payment_status: PaymentStatus;
  answer_by: string | null;
  parking_fee_paise: number;
  commission_paise: number;
  host_payout_paise: number;
  total_paise: number;
  refund_paise: number;
  cancelled_by: string | null;
  cancel_reason: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  created_at: string;
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0] ?? "").join("").toUpperCase() || "D";

function cancellation(row: OwnerBookingRow): OwnerBooking["cancellation"] {
  if (row.db_status !== "cancelled" && row.db_status !== "refund_pending" && row.db_status !== "refunded") return undefined;
  if (row.cancelled_by === "host") return { reason: row.cancel_reason || "You declined the request", details: "" };
  if (row.cancelled_by === "driver") return { reason: "Cancelled by the driver", details: "" };
  return { reason: "Cancelled by ParkFee", details: row.cancel_reason ?? "" };
}

/** A row from owner_bookings_json() in the host workspace's Booking shape. Only the masked plate leaves the server. */
export function toOwnerBooking(row: OwnerBookingRow): OwnerBooking {
  const first = row.driver_name.trim().split(/\s+/)[0] || "Driver";
  const c = cancellation(row);
  return {
    id: row.id, listingId: row.property_id, listingTitle: row.property_title, reference: row.reference,
    customer: { name: first, initials: initials(row.driver_name) },
    vehicle: {
      type: OWNER_VEHICLE[row.vehicle_class ?? ""] ?? "Sedan", model: row.make_model?.trim() || "Vehicle",
      plate_masked: row.registration_number ? maskPlate(row.registration_number) : null,
    },
    startsAt: row.starts_at, endsAt: row.ends_at, status: appStatus(row.db_status) as BookingStatus,
    paymentStatus: ownerPaymentStatus(row.payment_status), expectedPaise: row.host_payout_paise, parkingFeePaise: row.parking_fee_paise,
    bay: Math.max(1, Number(row.bay) || 1), answerBy: row.answer_by, refundPaise: row.refund_paise,
    ...(c ? { cancellation: c } : {}),
    checkedInAt: row.checked_in_at, checkedOutAt: row.checked_out_at, createdAt: row.created_at,
  };
}

export interface EarningsRow {
  commission_bps: number;
  payout_hold_hours: number;
  payout_account_status: string | null;
  entries: {
    id: string; booking_id: string; reference: string; property_id: string; property_title: string; driver_name: string;
    starts_at: string; ends_at: string; booking_status: string; gross_paise: number; commission_paise: number;
    adjustments_paise: number; net_paise: number; status: string; eligible_at: string | null; payout_id: string | null; created_at: string;
  }[];
  payouts: { id: string; amount_paise: number; status: string; reference: string | null; created_at: string; processed_at: string | null; bookings: number }[];
}

const ENTRY_STATUS: Record<string, OwnerEntryStatus> = { pending: "pending", eligible: "available", in_payout: "in_payout", paid: "settled", reversed: "reversed" };
const PAYOUT_STATUS: Record<string, OwnerPayout["status"]> = { pending: "processing", processing: "processing", processed: "settled", failed: "failed", reversed: "failed" };

/**
 * The ledger as the host workspace reads it. host_earnings keeps the parking fee
 * that was kept (after a partial refund) as gross; the host workspace shows the
 * full fee and the refunded part, so the refund is the difference.
 */
export function toOwnerEarnings(row: EarningsRow, bookingFees: Map<string, number> = new Map()): OwnerEarnings {
  const entries: OwnerEntry[] = row.entries
    .map((e) => {
      const fee = Math.max(bookingFees.get(e.booking_id) ?? e.gross_paise, e.gross_paise);
      return {
        id: e.id, bookingId: e.booking_id, reference: e.reference, listingId: e.property_id, listingTitle: e.property_title,
        customerName: e.driver_name.trim().split(/\s+/)[0] || "Driver", description: "Parking booking", at: e.ends_at,
        grossPaise: fee, commissionPaise: e.commission_paise, refundPaise: fee - e.gross_paise - e.adjustments_paise,
        status: ENTRY_STATUS[e.status] ?? "pending", payoutId: e.payout_id,
      };
    });
  const sum = (s: OwnerEntryStatus) => row.entries.filter((e) => ENTRY_STATUS[e.status] === s).reduce((a, e) => a + e.net_paise, 0);
  const history: OwnerPayout[] = row.payouts.map((p) => ({
    id: p.id, amountPaise: p.amount_paise, at: p.processed_at ?? p.created_at, status: PAYOUT_STATUS[p.status] ?? "processing",
    reference: p.reference, bookings: Number(p.bookings) || 0,
  }));
  const eligible = sum("available");
  const open = row.payouts.some((p) => p.status === "pending");
  return {
    entries,
    payout: {
      eligiblePaise: eligible, pendingPaise: sum("pending"), inPayoutPaise: sum("in_payout"), paidPaise: sum("settled"),
      ...(row.payout_account_status === "active" ? { account: { label: "Razorpay Route account", masked: "Connected" } } : {}),
      history, canRequest: eligible > 0 && !open, manual: true,
      commissionBps: row.commission_bps ?? COMMISSION_BPS, payoutHoldHours: row.payout_hold_hours ?? 24,
    },
  };
}

/* ---------------------------------- flows --------------------------------- */

export async function ownerBookings(db: PaymentsDb, hostId: string, bookingId: string | null = null): Promise<OwnerBooking[]> {
  const rows = await db.call<OwnerBookingRow[] | null>("owner_bookings_json", { p_host: hostId, p_booking: bookingId, p_limit: 200 });
  return (rows ?? []).map(toOwnerBooking);
}

async function mustLoad(db: PaymentsDb, hostId: string, bookingId: string) {
  const [b] = await ownerBookings(db, hostId, bookingId);
  if (!b) throw new OwnerFlowError("This booking could not be found.", 404, "not_found");
  return b;
}

/** Expire unanswered requests (all of them, or one owner's or one driver's) and send their refunds. */
export async function expireRequests(deps: OwnerDeps, scope: { hostId?: string; driverId?: string } = {}) {
  const closes = await deps.db.call<Close[] | null>("owner_requests_expire", { p_host: scope.hostId ?? null, p_driver: scope.driverId ?? null });
  let refunded = 0;
  for (const c of closes ?? []) if (await sendRefund(deps, c, "owner_no_answer")) refunded += 1;
  return { expired: closes?.length ?? 0, refunded };
}

/**
 * Accept or decline a request on one of the owner's spaces. A decline (or an
 * answer that came too late) refunds the driver in full; if Razorpay can't
 * be reached the refund stays open and /api/cron/payments sends it.
 */
export async function answerRequest(
  deps: OwnerDeps,
  input: { hostId: string; bookingId: string; accept: boolean; reason?: string | null },
): Promise<OwnerBooking> {
  const r = await deps.db.call<Close>("owner_booking_answer", {
    p_booking: input.bookingId, p_host: input.hostId, p_accept: input.accept, p_reason: input.reason?.trim() || null,
  });
  if (r.error === "not_pending") {
    throw new OwnerFlowError(
      r.status === "payment_pending" ? "The driver hasn't paid yet. You can answer once they have." : "This booking isn't waiting for your answer any more.",
      409, "not_pending");
  }
  await sendRefund(deps, r, r.outcome === "declined" ? "owner_declined" : "owner_no_answer");
  if (r.error === "expired") throw new OwnerFlowError("This request ran out before you answered, so the driver got a full refund.", 409, "expired");
  return mustLoad(deps.db, input.hostId, input.bookingId);
}

export async function ownerEarnings(db: PaymentsDb, hostId: string): Promise<OwnerEarnings> {
  const row = await db.call<EarningsRow>("owner_earnings_json", { p_host: hostId });
  // The full parking fee of each booking, so a partial refund shows as such.
  const fees = new Map((await ownerBookings(db, hostId)).map((b) => [b.id, b.parkingFeePaise]));
  return toOwnerEarnings(row, fees);
}

export async function requestPayout(db: PaymentsDb, hostId: string): Promise<OwnerEarnings> {
  const r = await db.call<{ error?: string }>("owner_payout_request", { p_host: hostId });
  if (r.error === "open") throw new OwnerFlowError("Your last payout request is still being paid. You can ask again once it's done.", 409, "open");
  if (r.error === "nothing") throw new OwnerFlowError("Nothing is ready to pay out yet. Earnings are ready a day after each booking ends.", 409, "nothing");
  return ownerEarnings(db, hostId);
}

/* ------------------------------- at the space ------------------------------ */

const CHECK_IN_ERRORS: Record<string, [string, number, string]> = {
  too_early: ["Check-in opens 30 minutes before the booking starts.", 409, "too_early"],
  ended: ["This booking has ended.", 409, "ended"],
  closed: ["Check-in closed 10 minutes after the start time.", 409, "check_in_closed"],
  method: ["Enter the driver's code or scan their QR code.", 422, "validation"],
};

/**
 * The owner confirms the driver has arrived. The caller has already checked
 * the driver's code or QR against this booking (access-codes.ts).
 */
export async function checkInBooking(db: PaymentsDb, input: { hostId: string; bookingId: string; method: "otp" | "qr" }): Promise<OwnerBooking> {
  const r = await db.call<{ error?: string }>("owner_booking_check_in", { p_booking: input.bookingId, p_host: input.hostId, p_method: input.method });
  if (r.error) {
    const [message, status, code] = CHECK_IN_ERRORS[r.error] ?? ["Only confirmed bookings can be checked in.", 409, "not_confirmed"];
    throw new OwnerFlowError(message, status, code);
  }
  return mustLoad(db, input.hostId, input.bookingId);
}

/** The owner confirms the car has left: the stay is checked out (any overstay goes on the driver's bill). */
export async function departBooking(db: PaymentsDb, input: { hostId: string; bookingId: string }): Promise<OwnerBooking> {
  const r = await db.call<{ error?: string }>("owner_booking_depart", { p_booking: input.bookingId, p_host: input.hostId });
  if (r.error) throw new OwnerFlowError("Only a car that is parked now can be checked out.", 409, "not_active");
  return mustLoad(db, input.hostId, input.bookingId);
}

/**
 * The owner cancels. A request they haven't answered is declined; a confirmed
 * booking that hasn't ended is cancelled. Either way the driver gets back
 * everything they paid and the owner earns nothing on it.
 */
export async function cancelBooking(deps: OwnerDeps, input: { hostId: string; bookingId: string; reason: string }): Promise<OwnerBooking> {
  const r = await deps.db.call<Close>("booking_cancel_by_host", { p_booking: input.bookingId, p_host: input.hostId, p_reason: input.reason });
  if (r.error === "paying") throw new OwnerFlowError("The driver is paying for this booking right now. Try again in a few minutes.", 409, "paying");
  if (r.error || r.outcome === "unchanged") throw new OwnerFlowError("This booking can't be cancelled any more.", 409, "not_cancellable");
  await sendRefund(deps, r, "owner_cancelled");
  return mustLoad(deps.db, input.hostId, input.bookingId);
}
