import type { Booking } from "./domain";

export type CheckInCredential = { method: "otp"; otp: string } | { method: "qr"; qr_payload: string };

const sharedQr = /^parkfee:check-in:v1:[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Checks a scanned check-in QR's format only. In shared mode the backend
 * (backend/lib/bookings/access-codes.ts) signs and checks the code itself;
 * in mock mode the driver side's demo QR for the same booking is accepted.
 */
export function readCheckInQr(value: string, booking: Pick<Booking, "id" | "reference">, mock: boolean) {
  if (mock) {
    return value === `parkfee:mock:${booking.id}` || value === `parkfee:demo:${booking.reference}` && /^PF-DEMO\d+$/.test(booking.reference)
      ? value
      : null;
  }
  return value.length <= 2048 && sharedQr.test(value) ? value : null;
}
