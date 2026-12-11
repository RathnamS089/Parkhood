import { maskPlate } from "@shared/lib/plates";
import type { Booking } from "@shared/driver/types";

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function text(b: Booking) {
  return {
    title: `Parking: ${b.parking.title}`,
    details: `ParkFee booking ${b.reference}. Vehicle ${maskPlate(b.vehicle.registration_number)}. Check in within 10 minutes of the start or the booking is cancelled as a no-show.`,
    location: b.access?.address ?? b.parking.approx_area,
  };
}

/** Google Calendar "add event" link. Needs no API key. */
export function googleCalendarUrl(b: Booking) {
  const t = text(b);
  const p = new URLSearchParams({ action: "TEMPLATE", text: t.title, dates: `${stamp(b.starts_at)}/${stamp(b.ends_at)}`, details: t.details, location: t.location, ctz: "Asia/Kolkata" });
  return `https://calendar.google.com/calendar/render?${p}`;
}

const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");

/** iCalendar file for Apple/Outlook calendars, with a reminder 30 minutes before. */
export function icsFor(b: Booking, now = new Date()) {
  const t = text(b);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ParkFee//Driver//EN", "BEGIN:VEVENT",
    `UID:${b.id}@parkfee`, `DTSTAMP:${stamp(now.toISOString())}`, `DTSTART:${stamp(b.starts_at)}`, `DTEND:${stamp(b.ends_at)}`,
    `SUMMARY:${esc(t.title)}`, `DESCRIPTION:${esc(t.details)}`, `LOCATION:${esc(t.location)}`,
    "BEGIN:VALARM", "TRIGGER:-PT30M", "ACTION:DISPLAY", `DESCRIPTION:${esc(t.title)}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}
