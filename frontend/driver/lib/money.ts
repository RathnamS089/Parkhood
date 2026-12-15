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

/** The price of a stay: the owner's parking charges and nothing else (paid to the owner in cash on arrival). */
export function buildQuote(args: { parkingId: string; hourlyPaise: number; startsAt: string; endsAt: string; source: Quote["source"] }): Quote {
  const minutes = Math.round((Date.parse(args.endsAt) - Date.parse(args.startsAt)) / 60_000);
  const fee = parkingFee(args.hourlyPaise, minutes);
  const hours = minutes / 60;
  const lines: PriceLine[] = [
    { label: `${formatINR(args.hourlyPaise)} × ${Number.isInteger(hours) ? hours : hours.toFixed(1)} h`, paise: fee },
  ];
  return {
    parking_id: args.parkingId, starts_at: args.startsAt, ends_at: args.endsAt, minutes,
    parking_fee_paise: fee, total_paise: fee, lines, source: args.source,
  };
}

/** Overstay: billed per started 30-minute block at 1.5× the hourly rate, after a grace period. */
export function overstayCharge(hourlyPaise: number, overstayMinutes: number) {
  const billable = overstayMinutes - RULES.overstayGraceMinutes;
  if (billable <= 0) return 0;
  return Math.round(parkingFee(hourlyPaise, billable) * 1.5);
}
