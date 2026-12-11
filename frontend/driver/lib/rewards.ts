/**
 * ParkFee cash: cashback rules shared by the mock store and (later) the
 * backend. Every paid booking earns one scratch card. Its cashback unlocks
 * when the driver checks out, so booking and cancelling can't farm it, and
 * expires 6 months after that. Cashback is ParkFee's cost, paid from its 15 %
 * commission, so the host's payout never changes. Integer paise throughout.
 */
export const REWARDS = {
  /** Cashback is 3–10 % of the parking charge, picked per booking. */
  minPercent: 3,
  maxPercent: 10,
  minPaise: 200, // ₹2
  maxPaise: 5_000, // ₹50
  expiryDays: 180,
  /** Razorpay's smallest payment is ₹1, so ParkFee cash can't cover the last rupee. */
  minToPayPaise: 100,
  /** One-time gift on the demo account so there's a card to scratch straight away. */
  welcomePaise: 2_500,
} as const;

/** Deterministic [0,1) from a string (FNV-1a), so a booking's cashback never changes. */
function unit(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

/** The cashback a booking's scratch card holds: whole rupees, ₹2 to ₹50. */
export function cashbackFor(bookingId: string, parkingFeePaise: number) {
  if (parkingFeePaise <= 0) return 0;
  const pct = REWARDS.minPercent + unit(`cashback:${bookingId}`) * (REWARDS.maxPercent - REWARDS.minPercent);
  const rupees = Math.floor((parkingFeePaise * pct) / 100 / 100);
  return Math.min(REWARDS.maxPaise, Math.max(REWARDS.minPaise, rupees * 100));
}

/** How much ParkFee cash an order can take: all of it, but at least ₹1 is still paid. */
export function cashApplicable(balancePaise: number, totalPaise: number) {
  return Math.max(0, Math.min(balancePaise, totalPaise - REWARDS.minToPayPaise));
}

/**
 * A cancellation refund on a booking paid partly with ParkFee cash goes back
 * the way it came, in proportion: the cash share returns as ParkFee cash, the
 * rest goes to the card or UPI.
 */
export function splitRefund(refundPaise: number, totalPaise: number, cashUsedPaise: number) {
  if (refundPaise <= 0 || cashUsedPaise <= 0 || totalPaise <= 0) return { to_payment: Math.max(0, refundPaise), to_cash: 0 };
  const toCash = Math.min(cashUsedPaise, Math.round((refundPaise * cashUsedPaise) / totalPaise));
  return { to_payment: refundPaise - toCash, to_cash: toCash };
}

export const expiryFrom = (unlockedAt: number) => new Date(unlockedAt + REWARDS.expiryDays * 86_400_000).toISOString();
