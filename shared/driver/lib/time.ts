/** Bengaluru time helpers. India has no DST, so +05:30 is constant. */
export const IST_TZ = "Asia/Kolkata";
export const IST_OFFSET = "+05:30";
const IST_MS = 330 * 60_000;

/** YYYY-MM-DD and HH:MM in Bengaluru for an instant. */
export function istParts(d: Date | string | number) {
  const t = new Date(d).getTime() + IST_MS;
  const x = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`,
    time: `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`,
    weekday: x.getUTCDay(),
    minutesOfDay: x.getUTCHours() * 60 + x.getUTCMinutes(),
  };
}

/** Instant for a Bengaluru date + HH:MM. */
export function fromIST(date: string, time = "00:00") {
  return new Date(`${date}T${time}:00${IST_OFFSET}`);
}

export function addDays(date: string, days: number) {
  const d = fromIST(date);
  return istParts(d.getTime() + days * 86_400_000).date;
}

export function toISO(d: Date | number) {
  return new Date(d).toISOString();
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: IST_TZ, ...opts });
const timeF = fmt({ hour: "numeric", minute: "2-digit", hour12: true });
const dayF = fmt({ weekday: "short", day: "numeric", month: "short" });
const longDayF = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const dtF = fmt({ day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const shortDateF = fmt({ day: "numeric", month: "short", year: "numeric" });

export const fmtTime = (d: Date | string | number) => timeF.format(new Date(d)).replace(" ", " ").toUpperCase();
export const fmtDay = (d: Date | string | number) => dayF.format(new Date(d));
export const fmtLongDay = (d: Date | string | number) => longDayF.format(new Date(d));
export const fmtDateTime = (d: Date | string | number) => dtF.format(new Date(d)).replace(/am|pm/, (m) => m.toUpperCase());
/** "8 Jun 2027" */
export const fmtShortDate = (d: Date | string | number) => shortDateF.format(new Date(d));

/** "Today", "Tomorrow" or "Mon, 14 Dec" for a Bengaluru date. */
export function relativeDay(date: string, now = Date.now()) {
  const today = istParts(now).date;
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return fmtDay(fromIST(date, "12:00"));
}

export function formatMinutes(min: number) {
  const m = Math.max(0, Math.round(min));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
  return [d && `${d}d`, h && `${h}h`, r && `${r}m`].filter(Boolean).join(" ") || "0m";
}

/** Next slot boundary at or after `from`. */
export function ceilToSlot(from: number, slotMinutes = 30) {
  const step = slotMinutes * 60_000;
  return Math.ceil(from / step) * step;
}

/**
 * Server clock: countdowns use server-provided timestamps plus the measured
 * offset between the server and this device, so a wrong phone clock or a page
 * refresh never changes the remaining time.
 */
let offsetMs = 0;
export function syncServerClock(serverNow: string | undefined | null, receivedAt = Date.now()) {
  if (!serverNow) return;
  const t = Date.parse(serverNow);
  if (!Number.isNaN(t)) offsetMs = t - receivedAt;
}
export const serverNow = () => Date.now() + offsetMs;
export const clockOffset = () => offsetMs;

/** Remaining time split into parts for a countdown. Negative remaining = overstay. */
export function countdown(endsAt: string, now = serverNow()) {
  const diff = Date.parse(endsAt) - now;
  const abs = Math.abs(diff);
  const h = Math.floor(abs / 3_600_000), m = Math.floor((abs % 3_600_000) / 60_000), s = Math.floor((abs % 60_000) / 1000);
  return { ms: diff, overdue: diff < 0, h, m, s, label: `${diff < 0 ? "-" : ""}${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` };
}
