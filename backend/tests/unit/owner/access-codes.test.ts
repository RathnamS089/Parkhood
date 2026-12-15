/** Check-in codes derived from ACCESS_TOKEN_SECRET (backend/lib/bookings/access-codes.ts). */
import { describe, expect, it } from "vitest";
import { QR_PREFIX, checkInCredentialMatches, checkInOtp, checkInQr } from "@backend/lib/bookings/access-codes";

const B1 = "b0000000-0000-4000-8000-000000000001";
const B2 = "b0000000-0000-4000-8000-000000000002";
const ENDS = "2030-01-11T12:00:00.000Z";
/** The shape the owner app accepts from its scanner (apps/parkfee-owner/lib/owner/checkIn.ts). */
const OWNER_APP_QR = /^parkfee:check-in:v1:[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

describe("check-in codes", () => {
  it("gives each booking its own stable 6-digit code", () => {
    expect(checkInOtp("s", B1)).toMatch(/^\d{6}$/);
    expect(checkInOtp("s", B1)).toBe(checkInOtp("s", B1));
    expect(checkInOtp("s", B1)).not.toBe(checkInOtp("s", B2));
    expect(checkInOtp("s", B1)).not.toBe(checkInOtp("other", B1));
  });

  it("accepts the right code (spaces ignored) and nothing else", () => {
    const otp = checkInOtp("s", B1);
    expect(checkInCredentialMatches("s", B1, { method: "otp", otp })).toBe(true);
    expect(checkInCredentialMatches("s", B1, { method: "otp", otp: `${otp.slice(0, 3)} ${otp.slice(3)}` })).toBe(true);
    expect(checkInCredentialMatches("s", B2, { method: "otp", otp })).toBe(false);
    expect(checkInCredentialMatches("s", B1, { method: "otp", otp: "12345" })).toBe(false);
  });

  it("signs a QR payload the owner app can scan, for this booking only, until it ends", () => {
    const qr = checkInQr("s", B1, ENDS);
    expect(qr.startsWith(QR_PREFIX)).toBe(true);
    expect(qr).toMatch(OWNER_APP_QR);
    expect(checkInCredentialMatches("s", B1, { method: "qr", qr_payload: qr }, Date.parse("2030-01-11T10:00:00Z"))).toBe(true);
    expect(checkInCredentialMatches("s", B2, { method: "qr", qr_payload: qr }, Date.parse("2030-01-11T10:00:00Z"))).toBe(false);
    expect(checkInCredentialMatches("s", B1, { method: "qr", qr_payload: qr }, Date.parse("2030-01-11T12:00:01Z"))).toBe(false);
    expect(checkInCredentialMatches("other", B1, { method: "qr", qr_payload: qr }, Date.parse("2030-01-11T10:00:00Z"))).toBe(false);
    // A payload edited to name another booking fails the signature.
    const [head, , sig] = qr.slice(QR_PREFIX.length).split(".");
    const forged = `${QR_PREFIX}${head}.${Buffer.from(JSON.stringify({ bid: B2, use: "check_in", exp: 2e9 })).toString("base64url")}.${sig}`;
    expect(checkInCredentialMatches("s", B2, { method: "qr", qr_payload: forged }, Date.parse("2030-01-11T10:00:00Z"))).toBe(false);
    expect(checkInCredentialMatches("s", B1, { method: "qr", qr_payload: `parkfee:mock:${B1}` })).toBe(false);
  });
});
