/**
 * Admin space rules shared by both adapters (pure functions, integer paise).
 * Commission matches the database default (`platform_config.commission_bps`,
 * 15% of the parking fee, taken from the host side).
 */
import { COMMISSION_BPS } from "@shared/lib/commission";
import type { AdminBooking, HostPayoutRow, MoneyTotals, PaymentRow } from "./types";

export { COMMISSION_BPS };
export const GST_BPS = 1800;
/** A booking's earnings can be paid out a day after it ends. */
export const PAYOUT_DELAY_MS = 24 * 3_600_000;

const PAID = new Set(["captured", "refunded", "partially_refunded", "refund_pending"]);

/** Paid at some point (so it counts towards money, refunds included). */
export const isPaid = (b: AdminBooking) => Boolean(b.payment && PAID.has(b.payment.status));

/**
 * Split one paid booking after refunds. A refund comes out of the parking fee
 * first, then the platform fee (and its GST); the host's commission is on the
 * parking fee that was kept.
 */
export function splitBooking(b: AdminBooking, commissionBps = COMMISSION_BPS) {
  const refund = Math.min(b.refunded_paise, b.total_paise);
  const keptParking = Math.max(0, b.parking_fee_paise - refund);
  const overflow = Math.max(0, refund - b.parking_fee_paise);
  const keptPlatform = Math.max(0, b.platform_fee_paise - overflow);
  const gst = Math.round((keptPlatform * GST_BPS) / 10_000);
  const commission = Math.round((keptParking * commissionBps) / 10_000);
  return { refund, keptParking, keptPlatform, gst, commission, hostNet: keptParking - commission };
}

/** Earnings a host can be paid for: the booking has ended (completed, no-show) or was cancelled with money kept. */
export function payable(b: AdminBooking, now: number) {
  if (!isPaid(b)) return false;
  if (["completed", "no_show", "cancelled"].includes(b.status)) return Date.parse(b.ends_at) + PAYOUT_DELAY_MS <= now || b.status === "cancelled";
  return false;
}

export function moneyFrom(
  bookings: AdminBooking[],
  payouts: { host_id: string; amount_paise: number; at: string }[],
  opts: { now: number; periodDays: number; suspendedHosts?: Set<string>; commissionBps?: number },
): { totals: MoneyTotals; hosts: HostPayoutRow[]; payments: PaymentRow[] } {
  const since = opts.now - opts.periodDays * 86_400_000;
  const paid = bookings.filter((b) => isPaid(b) && Date.parse(b.created_at) >= since);
  const totals: MoneyTotals = { bookings: 0, gross_paise: 0, platform_fee_paise: 0, commission_paise: 0, gst_paise: 0, refunds_paise: 0, host_net_paise: 0, paid_out_paise: 0, payout_due_paise: 0 };
  const hosts = new Map<string, HostPayoutRow>();
  for (const b of paid) {
    const s = splitBooking(b, opts.commissionBps);
    totals.bookings += 1;
    totals.gross_paise += b.parking_fee_paise;
    totals.platform_fee_paise += s.keptPlatform;
    totals.gst_paise += s.gst;
    totals.commission_paise += s.commission;
    totals.refunds_paise += s.refund;
    totals.host_net_paise += s.hostNet;
    const h = hosts.get(b.host_id) ?? {
      host_id: b.host_id, host_name: b.host_name, bookings: 0, gross_paise: 0, commission_paise: 0, refunds_paise: 0,
      net_paise: 0, paid_paise: 0, due_paise: 0, status: "paid_up" as const, last_payout_at: null, suspended: Boolean(opts.suspendedHosts?.has(b.host_id)),
    };
    h.bookings += 1;
    h.gross_paise += b.parking_fee_paise;
    h.commission_paise += s.commission;
    h.refunds_paise += Math.min(s.refund, b.parking_fee_paise);
    if (payable(b, opts.now)) h.net_paise += s.hostNet;
    hosts.set(b.host_id, h);
  }
  for (const p of payouts) {
    const h = hosts.get(p.host_id);
    if (!h) continue;
    h.paid_paise += p.amount_paise;
    if (!h.last_payout_at || p.at > h.last_payout_at) h.last_payout_at = p.at;
  }
  for (const h of hosts.values()) {
    h.due_paise = Math.max(0, h.net_paise - h.paid_paise);
    h.status = h.suspended && h.due_paise > 0 ? "on_hold" : h.due_paise > 0 ? "due" : "paid_up";
    totals.paid_out_paise += h.paid_paise;
    totals.payout_due_paise += h.due_paise;
  }
  const payments: PaymentRow[] = [...paid]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 25)
    .map((b) => ({
      booking_id: b.id, reference: b.reference, driver_name: b.driver_name, listing_title: b.listing_title,
      amount_paise: b.total_paise, refunded_paise: b.refunded_paise, provider: b.payment!.provider, payment_id: b.payment!.payment_id,
      status: b.payment!.status, test_mode: b.payment!.test_mode, at: b.created_at,
    }));
  return { totals, hosts: [...hosts.values()].sort((a, b) => b.due_paise - a.due_paise || b.gross_paise - a.gross_paise), payments };
}

/** Payment status after a refund of `refunded` out of `total`. */
export const refundedStatus = (refunded: number, total: number) => (refunded >= total ? "refunded" : refunded > 0 ? "partially_refunded" : "captured");

/** "rzp_test_ABCD…WXYZ" style hint of a public key id. */
export function keyHint(keyId: string | null | undefined) {
  if (!keyId) return null;
  const m = /^(rzp_(?:test|live)_)(.+)$/.exec(keyId);
  return m ? `${m[1]}…${m[2].slice(-4)}` : `…${keyId.slice(-4)}`;
}

export const DISPUTE_CATEGORY: Record<string, string> = {
  access: "Couldn't get in",
  space_taken: "Space was taken",
  safety: "Safety",
  payment: "Payment",
  damage: "Damage",
  other: "Other",
  host_no_show: "Host didn't show",
  gate_closed: "Gate closed",
  space_occupied: "Space was taken",
  vehicle_does_not_fit: "Vehicle didn't fit",
  wrong_space: "Wrong space",
  overstay: "Overstay",
  overcharge: "Overcharged",
};
