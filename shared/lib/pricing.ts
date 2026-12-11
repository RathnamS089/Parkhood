/**
 * Parking fee for a time window, from a listing's pricing row. Pure function,
 * shared by search results, the details page and (in Phase 4) checkout.
 *
 * Rules:
 * - Billed in 30-minute blocks at the hourly rate (weekend rate on Sat/Sun,
 *   Bengaluru time, when the host set one).
 * - A daily rate, when set, caps each 24-hour stretch.
 * - Weekly and monthly rates, when set, apply to whole weeks / 30-day months.
 * - The long-stay discount applies to bookings of 7 days or more.
 */
export interface PricingRow {
  hourly_paise: number;
  daily_paise?: number | null;
  weekly_paise?: number | null;
  monthly_paise?: number | null;
  weekend_hourly_paise?: number | null;
  long_stay_discount_bps?: number | null;
}
export interface Quote {
  minutes: number;
  feePaise: number;
  lines: { label: string; paise: number }[];
}

const BLOCK_MIN = 30;
const DAY_MIN = 1440;
const WEEK_MIN = 7 * DAY_MIN;
const MONTH_MIN = 30 * DAY_MIN;

function istWeekday(ms: number) {
  return new Date(ms + 330 * 60_000).getUTCDay();
}

/** Hourly-rate cost of [startMs, startMs + minutes), with weekend rates. */
function hourlyCost(p: PricingRow, startMs: number, minutes: number) {
  let total = 0;
  for (let m = 0; m < minutes; m += BLOCK_MIN) {
    const wd = istWeekday(startMs + m * 60_000);
    const rate = (wd === 0 || wd === 6) && p.weekend_hourly_paise ? p.weekend_hourly_paise : p.hourly_paise;
    total += rate / 2;
  }
  return Math.round(total);
}

/** Cost of a stretch shorter than a week: hourly, with each full or partial day capped at the daily rate. */
function dayCost(p: PricingRow, startMs: number, minutes: number) {
  if (!p.daily_paise) return hourlyCost(p, startMs, minutes);
  let total = 0;
  for (let m = 0; m < minutes; m += DAY_MIN) {
    const chunk = Math.min(DAY_MIN, minutes - m);
    total += Math.min(p.daily_paise, hourlyCost(p, startMs + m * 60_000, chunk));
  }
  return total;
}

export function quotePrice(p: PricingRow, start: Date | string, end: Date | string): Quote {
  const s = new Date(start).getTime(), e = new Date(end).getTime();
  const raw = Math.max(0, Math.round((e - s) / 60_000));
  const minutes = Math.ceil(raw / BLOCK_MIN) * BLOCK_MIN;
  const lines: Quote["lines"] = [];
  let rest = minutes, cursor = s, fee = 0;

  if (p.monthly_paise && rest >= MONTH_MIN) {
    const months = Math.floor(rest / MONTH_MIN);
    fee += months * p.monthly_paise;
    lines.push({ label: `${months} × 30 days`, paise: months * p.monthly_paise });
    rest -= months * MONTH_MIN; cursor += months * MONTH_MIN * 60_000;
  }
  if (p.weekly_paise && rest >= WEEK_MIN) {
    const weeks = Math.floor(rest / WEEK_MIN);
    fee += weeks * p.weekly_paise;
    lines.push({ label: `${weeks} × week`, paise: weeks * p.weekly_paise });
    rest -= weeks * WEEK_MIN; cursor += weeks * WEEK_MIN * 60_000;
  }
  if (rest > 0) {
    let c = dayCost(p, cursor, rest);
    // Never charge more for the remainder than a whole extra week/month would cost.
    if (p.weekly_paise) c = Math.min(c, p.weekly_paise);
    if (p.monthly_paise) c = Math.min(c, p.monthly_paise);
    fee += c;
    const h = rest / 60;
    lines.push({ label: h >= 24 ? `${Math.floor(h / 24)} d ${h % 24 ? `${h % 24} h` : ""}`.trim() : `${h} h`, paise: c });
  }
  if (minutes >= WEEK_MIN && p.long_stay_discount_bps) {
    const d = Math.round((fee * p.long_stay_discount_bps) / 10000);
    fee -= d;
    lines.push({ label: `Long-stay discount ${p.long_stay_discount_bps / 100}%`, paise: -d });
  }
  return { minutes, feePaise: fee, lines };
}

export function formatDuration(minutes: number) {
  const d = Math.floor(minutes / DAY_MIN), h = Math.floor((minutes % DAY_MIN) / 60), m = minutes % 60;
  return [d && `${d} day${d > 1 ? "s" : ""}`, h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ") || "0 min";
}
