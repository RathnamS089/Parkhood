/**
 * The owner's side of a booking in shared mode (Supabase). Drivers pay the
 * owner in cash on arrival (docs/cash-payments.md): ParkFee takes no fee,
 * refunds nothing and pays nothing out.
 *
 *   answerRequest     accept or decline a request (nothing was paid either way)
 *   expireRequests    requests nobody answered in time: expired, the slot is
 *                     free again (cron, and before anyone reads their bookings)
 *   ownerBookings     the owner's bookings, plates masked, with the cash
 *   checkInBooking    the driver is here: collect the cash
 *   markCash          the owner got the cash, or says they didn't (a dispute
 *                     for ParkFee support)
 *   departBooking / cancelBooking
 *
 * SQL: backend/supabase/migrations/20261214000016_owner_answer_payouts.sql,
 * 20261215000017_owner_workspace.sql and 20261215000018_cash_on_arrival.sql.
 * `db.call` is a thin wrapper over supabase.rpc so tests can run it on pg.
 */
import type { BookingStatus, CashStatus } from "@shared/driver/types";
import { OWNER_VEHICLE } from "@shared/lib/owner-link/transitions";
import { maskPlate } from "@shared/lib/plates";
import type { OwnerBooking } from "@shared/owner/types";
import { appStatus } from "@backend/lib/bookings/booking-dto";
import type { ServerDb } from "@backend/lib/server-db";

export class OwnerFlowError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = "OwnerFlowError";
  }
}

export interface OwnerDeps {
  db: ServerDb;
}

/** What booking_request_close() / owner_booking_answer() / booking_cancel_by_host() return. */
interface Close {
  booking_id: string;
  outcome: string;
  error?: string;
  status?: string;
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
  answer_by: string | null;
  parking_fee_paise: number;
  total_paise: number;
  /** Cash on arrival (000018): parking fee plus extensions and overstay. */
  cash: { amount_paise: number; status: CashStatus; received_at: string | null; reported_at: string | null };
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
  const cash = row.cash ?? { amount_paise: row.total_paise, status: "due", received_at: null, reported_at: null };
  return {
    id: row.id, listingId: row.property_id, listingTitle: row.property_title, reference: row.reference,
    customer: { name: first, initials: initials(row.driver_name) },
    vehicle: {
      type: OWNER_VEHICLE[row.vehicle_class ?? ""] ?? "Sedan", model: row.make_model?.trim() || "Vehicle",
      plate_masked: row.registration_number ? maskPlate(row.registration_number) : null,
    },
    startsAt: row.starts_at, endsAt: row.ends_at, status: appStatus(row.db_status) as BookingStatus,
    expectedPaise: cash.amount_paise, parkingFeePaise: row.parking_fee_paise,
    cash: { amountPaise: cash.amount_paise, status: cash.status, receivedAt: cash.received_at, reportedAt: cash.reported_at },
    bay: Math.max(1, Number(row.bay) || 1), answerBy: row.answer_by,
    ...(c ? { cancellation: c } : {}),
    checkedInAt: row.checked_in_at, checkedOutAt: row.checked_out_at, createdAt: row.created_at,
  };
}

/* ---------------------------------- flows --------------------------------- */

export async function ownerBookings(db: ServerDb, hostId: string, bookingId: string | null = null): Promise<OwnerBooking[]> {
  const rows = await db.call<OwnerBookingRow[] | null>("owner_bookings_json", { p_host: hostId, p_booking: bookingId, p_limit: 200 });
  return (rows ?? []).map(toOwnerBooking);
}

async function mustLoad(db: ServerDb, hostId: string, bookingId: string) {
  const [b] = await ownerBookings(db, hostId, bookingId);
  if (!b) throw new OwnerFlowError("This booking could not be found.", 404, "not_found");
  return b;
}

/** Expire unanswered requests (all of them, or one owner's or one driver's). The slots are free again; nothing was paid. */
export async function expireRequests(deps: OwnerDeps, scope: { hostId?: string; driverId?: string } = {}) {
  const closes = await deps.db.call<Close[] | null>("owner_requests_expire", { p_host: scope.hostId ?? null, p_driver: scope.driverId ?? null });
  return { expired: closes?.length ?? 0 };
}

/**
 * Accept or decline a request on one of the owner's spaces. Nothing was paid,
 * so a decline (or an answer that came too late) just frees the slot. An
 * accepted request is confirmed: the driver pays the owner in cash on arrival.
 */
export async function answerRequest(
  deps: OwnerDeps,
  input: { hostId: string; bookingId: string; accept: boolean; reason?: string | null },
): Promise<OwnerBooking> {
  const r = await deps.db.call<Close>("owner_booking_answer", {
    p_booking: input.bookingId, p_host: input.hostId, p_accept: input.accept, p_reason: input.reason?.trim() || null,
  });
  if (r.error === "not_pending") throw new OwnerFlowError("This booking isn't waiting for your answer any more.", 409, "not_pending");
  if (r.error === "expired") throw new OwnerFlowError("This request ran out before you answered, so the slot is free again.", 409, "expired");
  return mustLoad(deps.db, input.hostId, input.bookingId);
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
 * the driver's code or QR against this booking (access-codes.ts). The owner
 * then collects the cash and marks it (markCash).
 */
export async function checkInBooking(db: ServerDb, input: { hostId: string; bookingId: string; method: "otp" | "qr" }): Promise<OwnerBooking> {
  const r = await db.call<{ error?: string }>("owner_booking_check_in", { p_booking: input.bookingId, p_host: input.hostId, p_method: input.method });
  if (r.error) {
    const [message, status, code] = CHECK_IN_ERRORS[r.error] ?? ["Only confirmed bookings can be checked in.", 409, "not_confirmed"];
    throw new OwnerFlowError(message, status, code);
  }
  return mustLoad(db, input.hostId, input.bookingId);
}

/** The owner confirms the car has left: the stay is checked out (any overstay goes on the driver's bill). */
export async function departBooking(db: ServerDb, input: { hostId: string; bookingId: string }): Promise<OwnerBooking> {
  const r = await db.call<{ error?: string }>("owner_booking_depart", { p_booking: input.bookingId, p_host: input.hostId });
  if (r.error) throw new OwnerFlowError("Only a car that is parked now can be checked out.", 409, "not_active");
  return mustLoad(db, input.hostId, input.bookingId);
}

/**
 * The owner cancels. A request they haven't answered is declined; a confirmed
 * booking that hasn't ended is cancelled. Nothing was paid, so nothing is
 * refunded; the driver is told.
 */
export async function cancelBooking(deps: OwnerDeps, input: { hostId: string; bookingId: string; reason: string }): Promise<OwnerBooking> {
  const r = await deps.db.call<Close>("booking_cancel_by_host", { p_booking: input.bookingId, p_host: input.hostId, p_reason: input.reason });
  if (r.error || r.outcome === "unchanged") throw new OwnerFlowError("This booking can't be cancelled any more.", 409, "not_cancellable");
  return mustLoad(deps.db, input.hostId, input.bookingId);
}

/* ---------------------------------- cash ---------------------------------- */

const CASH_ERRORS: Record<string, [string, number, string]> = {
  not_arrived: ["The driver hasn't checked in yet. Collect the cash when they arrive.", 409, "not_arrived"],
  already: ["You've already marked this cash as received.", 409, "already_received"],
  reported: ["You've already reported this cash as not received. ParkFee support is following it up.", 409, "already_reported"],
  none: ["Nothing is owed on this booking.", 409, "nothing_owed"],
};

/**
 * The owner marks the driver's cash: received (the driver sees it), or not
 * received, which opens a dispute for ParkFee support and tells the driver.
 * A "not received" can still become received later; received is final.
 */
export async function markCash(db: ServerDb, input: { hostId: string; bookingId: string; received: boolean; note?: string | null }): Promise<OwnerBooking> {
  const r = await db.call<{ error?: string }>("owner_booking_cash", {
    p_booking: input.bookingId, p_host: input.hostId, p_received: input.received, p_note: input.note?.trim() || null,
  });
  if (r.error) {
    const [message, status, code] = CASH_ERRORS[r.error] ?? ["This booking's cash can't be changed now.", 409, "not_allowed"];
    throw new OwnerFlowError(message, status, code);
  }
  return mustLoad(db, input.hostId, input.bookingId);
}
