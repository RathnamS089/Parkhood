import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Check-in codes for spaces where someone lets the driver in (host_assisted:
 * a 6-digit code; security_assisted: a QR code). Both are derived from the
 * booking id with ACCESS_TOKEN_SECRET, so nothing is stored: the driver's
 * booking shows them once it is confirmed, and the owner app sends what the
 * owner typed or scanned to POST /api/owner/bookings/:id/actions (check_in),
 * where checkInCredentialMatches() checks it. The arrival window is checked
 * in SQL (booking_check_in).
 *
 * QR payload: parkfee:check-in:v1:<header>.<payload>.<signature>, an HS256
 * JWT with { bid: booking id, use: "check_in", exp: booking end }. The owner
 * app only checks this shape (apps/parkfee-owner/lib/owner/checkIn.ts).
 */
export const QR_PREFIX = "parkfee:check-in:v1:";

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
/** A key for this purpose only, so the secret can be shared with other signed tokens. */
const keyFor = (secret: string) => createHmac("sha256", secret).update("parkfee/check-in/v1").digest();

export function checkInOtp(secret: string, bookingId: string) {
  const mac = createHmac("sha256", keyFor(secret)).update(`otp:${bookingId}`).digest();
  return String(mac.readUInt32BE(0) % 1_000_000).padStart(6, "0");
}

export function checkInQr(secret: string, bookingId: string, endsAt: string) {
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ bid: bookingId, use: "check_in", exp: Math.floor(Date.parse(endsAt) / 1000) }));
  const sig = b64url(createHmac("sha256", keyFor(secret)).update(`${head}.${body}`).digest());
  return `${QR_PREFIX}${head}.${body}.${sig}`;
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export type CheckInCredential = { method: "otp"; otp: string } | { method: "qr"; qr_payload: string };

/** Does the code the owner typed, or the QR they scanned, belong to this booking? */
export function checkInCredentialMatches(secret: string, bookingId: string, c: CheckInCredential, now = Date.now()) {
  if (c.method === "otp") return same(c.otp.replace(/\s+/g, ""), checkInOtp(secret, bookingId));
  const raw = c.qr_payload.trim();
  if (!raw.startsWith(QR_PREFIX)) return false;
  const [head, body, sig, extra] = raw.slice(QR_PREFIX.length).split(".");
  if (!head || !body || !sig || extra !== undefined) return false;
  if (!same(sig, b64url(createHmac("sha256", keyFor(secret)).update(`${head}.${body}`).digest()))) return false;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { bid?: unknown; use?: unknown; exp?: unknown };
    return claims.bid === bookingId && claims.use === "check_in" && typeof claims.exp === "number" && claims.exp * 1000 > now;
  } catch {
    return false;
  }
}
