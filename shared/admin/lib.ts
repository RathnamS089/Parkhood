/**
 * Admin space rules shared by both adapters (pure functions, integer paise).
 * Cash on arrival (docs/cash-payments.md): drivers pay hosts in cash, ParkFee
 * takes no fee and pays nothing out, so "money" is a picture of the cash.
 */
import type { AdminBooking, CashRow, CashTotals, HostCashRow } from "./types";

/** The driver has arrived (or been), so the cash has changed hands or should have. */
const ARRIVED = new Set(["active", "completed", "disputed"]);

/** Where one booking's cash stands, for the totals. */
export function cashBucket(b: AdminBooking): "received" | "due" | "not_received" | "upcoming" | null {
  if (b.cash.status === "none") return null;
  if (b.cash.status === "received") return "received";
  if (b.cash.status === "not_received") return "not_received";
  if (ARRIVED.has(b.status)) return "due";
  return b.status === "confirmed" || b.status === "pending_approval" ? "upcoming" : null;
}

export function moneyFrom(
  bookings: AdminBooking[],
  opts: { now: number; periodDays: number; suspendedHosts?: Set<string> },
): { totals: CashTotals; hosts: HostCashRow[]; cash: CashRow[] } {
  const since = opts.now - opts.periodDays * 86_400_000;
  const recent = bookings.filter((b) => Date.parse(b.starts_at) >= since && cashBucket(b));
  const totals: CashTotals = { bookings: 0, received_paise: 0, due_paise: 0, not_received_paise: 0, upcoming_paise: 0 };
  const hosts = new Map<string, HostCashRow>();
  for (const b of recent) {
    const bucket = cashBucket(b)!;
    const amount = b.cash.amount_paise;
    if (bucket === "upcoming") { totals.upcoming_paise += amount; continue; }
    totals.bookings += 1;
    const h = hosts.get(b.host_id) ?? {
      host_id: b.host_id, host_name: b.host_name, bookings: 0, received_paise: 0, due_paise: 0, not_received_paise: 0,
      suspended: Boolean(opts.suspendedHosts?.has(b.host_id)),
    };
    h.bookings += 1;
    if (bucket === "received") { totals.received_paise += amount; h.received_paise += amount; }
    else if (bucket === "due") { totals.due_paise += amount; h.due_paise += amount; }
    else { totals.not_received_paise += amount; h.not_received_paise += amount; }
    hosts.set(b.host_id, h);
  }
  const cash: CashRow[] = recent
    .filter((b) => cashBucket(b) !== "upcoming")
    .map((b) => ({
      booking_id: b.id, reference: b.reference, driver_name: b.driver_name, host_name: b.host_name, listing_title: b.listing_title,
      amount_paise: b.cash.amount_paise, status: b.cash.status, at: b.cash.received_at ?? b.cash.reported_at ?? b.starts_at,
    }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 25);
  return {
    totals,
    hosts: [...hosts.values()].sort((a, b) => b.not_received_paise - a.not_received_paise || b.due_paise - a.due_paise || b.received_paise - a.received_paise),
    cash,
  };
}

export const DISPUTE_CATEGORY: Record<string, string> = {
  access: "Couldn't get in",
  space_taken: "Space was taken",
  safety: "Safety",
  payment: "Cash or price",
  cash_not_received: "Cash not received",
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
