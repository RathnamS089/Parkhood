/**
 * MOCK ParkFee cash ledger (rules in lib/rewards.ts). Cashback entries hold
 * what was earned; spends hold what checkout took, allocated soonest-expiring
 * first. A spend is held while the driver pays and released if they don't, so
 * the balance is never counted twice.
 */
import { cashbackFor, expiryFrom } from "@/driver/lib/rewards";
import type { CashbackStatus, RewardsActivity, RewardsSummary, ScratchCard } from "@shared/driver/types";
import { ServiceError } from "../errors";
import { findListing } from "./engine";
import { notify, setRewardsHook, uuid, type MockBooking, type MockCashback, type MockState } from "./store";

const left = (c: MockCashback) => c.amount_paise - c.used_paise;
const live = (c: MockCashback, now: number) => !c.expires_at || Date.parse(c.expires_at) > now;
const usable = (c: MockCashback, now: number) => c.status === "available" && !!c.scratched_at && left(c) > 0 && live(c, now);
const rupees = (p: number) => `₹${(p / 100).toFixed(p % 100 ? 2 : 0)}`;

export function cashBalance(s: MockState, uid: string, now = Date.now()) {
  return s.cashback.filter((c) => c.user_id === uid && usable(c, now)).reduce((a, c) => a + left(c), 0);
}

/** A paid booking earns one scratch card. Its cashback unlocks at check-out. */
export function earnCashback(s: MockState, b: MockBooking, now = Date.now()) {
  if (s.cashback.some((c) => c.source === "booking" && c.booking_id === b.id)) return null;
  const amount = cashbackFor(b.id, b.parking_fee_paise);
  if (amount <= 0) return null;
  const c: MockCashback = {
    id: uuid(), user_id: b.driver_id, source: "booking", booking_id: b.id, amount_paise: amount, used_paise: 0,
    scratched_at: null, status: "pending", created_at: new Date(now).toISOString(), unlocked_at: null, expires_at: null,
  };
  s.cashback.push(c);
  notify(s, b.driver_id, { kind: "payment", title: "You won a scratch card", body: "Scratch it to see your cashback. It unlocks after you check out.", href: `/bookings/${b.id}` });
  return c;
}

export function unlockCashback(s: MockState, bookingId: string, now = Date.now()) {
  for (const c of s.cashback) {
    if (c.source !== "booking" || c.booking_id !== bookingId || c.status !== "pending") continue;
    c.status = "available";
    c.unlocked_at = new Date(now).toISOString();
    c.expires_at = expiryFrom(now);
    notify(s, c.user_id, c.scratched_at
      ? { kind: "payment", title: `${rupees(c.amount_paise)} ParkFee cash unlocked`, body: "Use it on your next booking.", href: "/rewards" }
      : { kind: "payment", title: "Your scratch card is ready", body: "Scratch it to claim your cashback.", href: "/rewards" });
  }
}

export function voidCashback(s: MockState, bookingId: string) {
  for (const c of s.cashback) if (c.source === "booking" && c.booking_id === bookingId && c.status === "pending") c.status = "void";
}

/** Release cash held for a booking's unpaid order. */
export function releaseCash(s: MockState, bookingId: string) {
  for (const sp of s.cashSpends) {
    if (sp.booking_id !== bookingId || sp.state !== "held") continue;
    for (const a of sp.allocations) {
      const c = s.cashback.find((x) => x.id === a.cashback_id);
      if (c) c.used_paise = Math.max(0, c.used_paise - a.paise);
    }
    sp.state = "released";
  }
}

/** Hold up to `want` of the driver's ParkFee cash for a booking's order. Returns what was held. */
export function holdCash(s: MockState, uid: string, bookingId: string, want: number, now = Date.now()) {
  releaseCash(s, bookingId);
  if (want <= 0) return 0;
  const pool = s.cashback.filter((c) => c.user_id === uid && usable(c, now)).sort((a, b) => Date.parse(a.expires_at ?? "9999") - Date.parse(b.expires_at ?? "9999"));
  const allocations: { cashback_id: string; paise: number }[] = [];
  let need = want;
  for (const c of pool) {
    if (need <= 0) break;
    const take = Math.min(left(c), need);
    c.used_paise += take;
    allocations.push({ cashback_id: c.id, paise: take });
    need -= take;
  }
  const held = want - need;
  if (held > 0) s.cashSpends.push({ id: uuid(), user_id: uid, booking_id: bookingId, amount_paise: held, state: "held", allocations, created_at: new Date(now).toISOString(), used_at: null });
  return held;
}

/** The booking is paid: the held cash is spent. Returns how much. */
export function commitCash(s: MockState, bookingId: string, now = Date.now()) {
  let total = 0;
  for (const sp of s.cashSpends) {
    if (sp.booking_id !== bookingId || sp.state !== "held") continue;
    sp.state = "used";
    sp.used_at = new Date(now).toISOString();
    total += sp.amount_paise;
  }
  return total;
}

/** A cancellation gives the ParkFee cash share of the refund back, usable straight away. */
export function returnCash(s: MockState, b: MockBooking, amount: number, now = Date.now()) {
  if (amount <= 0) return;
  const at = new Date(now).toISOString();
  s.cashback.push({ id: uuid(), user_id: b.driver_id, source: "return", booking_id: b.id, amount_paise: amount, used_paise: 0, scratched_at: at, status: "available", created_at: at, unlocked_at: at, expires_at: expiryFrom(now) });
}

/** Runs with every sweep: cancelled or missed bookings lose their card, old cash expires, stale holds go back. */
export function sweepRewards(s: MockState, now: number) {
  for (const c of s.cashback) {
    if (c.source === "booking" && c.status === "pending") {
      const b = s.bookings.find((x) => x.id === c.booking_id);
      if (!b || ["cancelled", "no_show", "expired"].includes(b.status)) c.status = "void";
    }
    if (c.status === "available" && !live(c, now)) c.status = "expired";
  }
  for (const sp of s.cashSpends) {
    if (sp.state !== "held") continue;
    const b = s.bookings.find((x) => x.id === sp.booking_id);
    if (!b || b.status !== "payment_pending") releaseCash(s, sp.booking_id);
  }
}
setRewardsHook(sweepRewards);

function statusOf(c: MockCashback): CashbackStatus {
  return c.status === "available" && left(c) <= 0 ? "used" : c.status;
}

function titleOf(s: MockState, c: MockCashback) {
  if (c.source === "welcome") return "Welcome to ParkFee";
  const b = s.bookings.find((x) => x.id === c.booking_id);
  return b ? (findListing(b.listing_id)?.title ?? "Parking") : "Parking";
}

function toCard(s: MockState, c: MockCashback): ScratchCard {
  const b = c.booking_id ? s.bookings.find((x) => x.id === c.booking_id) : undefined;
  return {
    id: c.id, kind: c.source === "welcome" ? "welcome" : "cashback", booking_id: c.booking_id, booking_reference: b?.reference ?? null,
    title: titleOf(s, c), scratched: !!c.scratched_at, amount_paise: c.scratched_at ? c.amount_paise : null, status: statusOf(c),
    created_at: c.created_at, unlocked_at: c.unlocked_at, expires_at: c.expires_at,
  };
}

export function cardForBooking(s: MockState, uid: string, bookingId: string) {
  const c = s.cashback.find((x) => x.user_id === uid && x.source === "booking" && x.booking_id === bookingId);
  return c ? toCard(s, c) : null;
}

export function scratchCard(s: MockState, uid: string, cardId: string, now = Date.now()) {
  const c = s.cashback.find((x) => x.id === cardId && x.user_id === uid && x.source !== "return");
  if (!c) throw new ServiceError("Scratch card not found.", "not_found", 404);
  if (c.scratched_at) return toCard(s, c);
  if (c.status === "void") throw new ServiceError("This booking was cancelled, so its scratch card is gone.", "conflict", 409);
  if (c.status === "expired") throw new ServiceError("This scratch card has expired.", "conflict", 409);
  c.scratched_at = new Date(now).toISOString();
  return toCard(s, c);
}

export function rewardsSummary(s: MockState, uid: string, now = Date.now()): RewardsSummary {
  const mine = s.cashback.filter((c) => c.user_id === uid);
  const spends = s.cashSpends.filter((x) => x.user_id === uid && x.state === "used");
  const scratched = mine.filter((c) => c.scratched_at);
  const earned = scratched.filter((c) => c.source !== "return" && c.status !== "void");
  const returned = mine.filter((c) => c.source === "return").reduce((a, c) => a + c.amount_paise, 0);
  const spent = spends.reduce((a, x) => a + x.amount_paise, 0);
  const soonest = mine.filter((c) => usable(c, now)).sort((a, b) => Date.parse(a.expires_at ?? "9999") - Date.parse(b.expires_at ?? "9999"))[0];

  const activity: RewardsActivity[] = [
    ...scratched.map((c): RewardsActivity => {
      const b = c.booking_id ? s.bookings.find((x) => x.id === c.booking_id) : undefined;
      return {
        id: c.id, kind: c.source === "booking" ? "cashback" : c.source === "welcome" ? "welcome" : "returned",
        title: c.source === "return" ? `Back from ${b?.reference ?? "a cancelled booking"}` : titleOf(s, c),
        detail: c.source === "welcome" ? "Sign-up gift" : c.source === "return" ? "Cancelled booking" : (b?.reference ?? ""),
        amount_paise: c.amount_paise, status: statusOf(c), at: c.scratched_at!, expires_at: c.expires_at, booking_id: c.booking_id,
      };
    }),
    ...spends.map((x): RewardsActivity => {
      const b = s.bookings.find((y) => y.id === x.booking_id);
      return {
        id: x.id, kind: "used", title: b ? (findListing(b.listing_id)?.title ?? "Parking") : "Parking", detail: `Used on ${b?.reference ?? "a booking"}`,
        amount_paise: -x.amount_paise, status: "used", at: x.used_at ?? x.created_at, expires_at: null, booking_id: x.booking_id,
      };
    }),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const cards = mine.filter((c) => c.source !== "return").map((c) => toCard(s, c))
    .sort((a, b) => Number(a.scratched) - Number(b.scratched) || Date.parse(b.created_at) - Date.parse(a.created_at));

  return {
    balance_paise: cashBalance(s, uid, now),
    lifetime_paise: earned.reduce((a, c) => a + c.amount_paise, 0),
    used_paise: Math.max(0, spent - returned),
    expired_paise: mine.filter((c) => c.status === "expired" && c.scratched_at).reduce((a, c) => a + left(c), 0),
    pending_paise: earned.filter((c) => c.status === "pending").reduce((a, c) => a + c.amount_paise, 0),
    unscratched: mine.filter((c) => !c.scratched_at && (c.status === "pending" || c.status === "available")).length,
    next_expiry: soonest ? { amount_paise: left(soonest), expires_at: soonest.expires_at! } : null,
    cards,
    activity,
  };
}
