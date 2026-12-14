/**
 * ParkFee's commission: the one rule every part of the product uses.
 *
 * The database is the source of truth (`platform_config.commission_bps`,
 * read by driver_booking_create() and payment_capture() when a booking is
 * priced and paid). This constant is its default, for the code that has no
 * database to ask: the mock adapters, the owner link and the admin demo. The
 * owner app (apps/parkfee-owner/lib/owner/domain.ts) keeps a copy because it
 * is its own package; shared/tests/unit/commission.test.ts fails if the two
 * ever differ.
 *
 * The commission is taken from the parking fee only (never the platform fee
 * or GST), rounded to the nearest paisa; the owner keeps the rest.
 */
export const COMMISSION_BPS = 1500;

/** Commission and owner take-home for a parking fee. */
export function hostTakeHome(feePaise: number, commissionBps = COMMISSION_BPS) {
  const commission = Math.round((feePaise * commissionBps) / 10_000);
  return { commission, payout: feePaise - commission };
}

/** What the owner earns from a parking fee. */
export const hostPayout = (feePaise: number, commissionBps = COMMISSION_BPS) => hostTakeHome(feePaise, commissionBps).payout;
