/**
 * Server price for a booking window (contract: POST /driver/bookings/quote).
 *
 * - Parking fee: the listing's pricing row through shared/lib/pricing.ts (hourly
 *   per started 30 minutes, weekend rate, daily/weekly/monthly caps, long-stay
 *   discount). For a plain hourly listing this is the contract's "per started
 *   30 minutes at the hourly rate".
 * - Platform fee: 10% of the parking fee, at least ₹5 (RULES).
 * - GST: 18% of the platform fee only.
 *
 * The 15% commission (the host's side) is added by the database from
 * platform_config when the booking is created; it never changes what the
 * driver pays.
 */
import { RULES } from "@shared/driver/config";
import type { PriceLine, Quote } from "@shared/driver/types";
import { quotePrice, type PricingRow } from "@shared/lib/pricing";

export function platformFeePaise(parkingFeePaise: number) {
  if (parkingFeePaise <= 0) return 0;
  return Math.max(RULES.platformFeeMinPaise, Math.round((parkingFeePaise * RULES.platformFeeBps) / 10_000));
}

export function gstPaise(platformFeePaise: number) {
  return Math.round((platformFeePaise * RULES.gstBps) / 10_000);
}

const inr = (paise: number) => {
  const digits = paise % 100 ? 2 : 0;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(paise / 100);
};

const hoursLabel = (minutes: number) => {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
};

export function serverQuote(parkingId: string, pricing: PricingRow, startsAt: string, endsAt: string): Quote {
  const q = quotePrice(pricing, startsAt, endsAt);
  const fee = q.feePaise;
  const pf = platformFeePaise(fee);
  const tax = gstPaise(pf);
  // A plain hourly price reads like the app's own estimate ("₹40 × 2 h"); weekend
  // rates, day caps and discounts keep the pricing module's lines.
  const plain = q.lines.length === 1 && fee === Math.round((pricing.hourly_paise * q.minutes) / 60);
  const parkingLines: PriceLine[] = plain
    ? [{ label: `${inr(pricing.hourly_paise)} × ${hoursLabel(q.minutes)}`, paise: fee }]
    : q.lines.map((l) => ({ label: `Parking, ${l.label}`, paise: l.paise }));
  return {
    parking_id: parkingId, starts_at: startsAt, ends_at: endsAt, minutes: q.minutes,
    parking_fee_paise: fee, platform_fee_paise: pf, tax_paise: tax, total_paise: fee + pf + tax,
    lines: [...parkingLines, { label: "Platform fee", paise: pf }, { label: "GST (18% on platform fee)", paise: tax }],
    source: "backend",
  };
}

/** The price as driver_booking_create() takes it. */
export function priceForDb(q: Quote) {
  return {
    parking_fee_paise: q.parking_fee_paise, service_fee_paise: q.platform_fee_paise, tax_paise: q.tax_paise, total_paise: q.total_paise,
    breakdown: { minutes: q.minutes, lines: q.lines, source: q.source },
  };
}
