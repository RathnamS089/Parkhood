import { RULES } from "@shared/driver/config";
import type { PriceLine, Quote } from "@shared/driver/types";

export function formatINR(paise: number, opts: { decimals?: boolean } = {}) {
  const decimals = opts.decimals ?? paise % 100 !== 0;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: decimals ? 2 : 0 }).format(paise / 100);
}

/** Bill in 30-minute blocks at the hourly rate. Integer paise throughout. */
export function parkingFee(hourlyPaise: number, minutes: number, slotMinutes = RULES.slotMinutes) {
  const blocks = Math.ceil(Math.max(0, minutes) / slotMinutes);
  return Math.round((hourlyPaise * blocks * slotMinutes) / 60);
}

export function platformFee(parkingFeePaise: number) {
  if (parkingFeePaise <= 0) return 0;
  return Math.max(RULES.platformFeeMinPaise, Math.round((parkingFeePaise * RULES.platformFeeBps) / 10_000));
}

/** GST applies to ParkFee's platform fee, not the owner's parking charge. */
export function taxOn(platformFeePaise: number) {
  return Math.round((platformFeePaise * RULES.gstBps) / 10_000);
}

export function buildQuote(args: { parkingId: string; hourlyPaise: number; startsAt: string; endsAt: string; source: Quote["source"] }): Quote {
  const minutes = Math.round((Date.parse(args.endsAt) - Date.parse(args.startsAt)) / 60_000);
  const fee = parkingFee(args.hourlyPaise, minutes);
  const pf = platformFee(fee);
  const tax = taxOn(pf);
  const hours = minutes / 60;
  const lines: PriceLine[] = [
    { label: `${formatINR(args.hourlyPaise)} × ${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`, paise: fee },
    { label: "Platform fee", paise: pf },
    { label: "GST (18% on platform fee)", paise: tax },
  ];
  return {
    parking_id: args.parkingId, starts_at: args.startsAt, ends_at: args.endsAt, minutes,
    parking_fee_paise: fee, platform_fee_paise: pf, tax_paise: tax, total_paise: fee + pf + tax, lines, source: args.source,
  };
}

/** Overstay: billed per started 30-minute block at 1.5× the hourly rate, after a grace period. */
export function overstayCharge(hourlyPaise: number, overstayMinutes: number) {
  const billable = overstayMinutes - RULES.overstayGraceMinutes;
  if (billable <= 0) return 0;
  return Math.round(parkingFee(hourlyPaise, billable) * 1.5);
}
