/**
 * Firebase ID token checks (Google sign-in through Firebase). Tokens are signed
 * here with a throwaway RSA key standing in for Google's securetoken keys.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT, generateKeyPair, type CryptoKey } from "jose";
import { FirebaseTokenError, verifyFirebaseIdToken } from "@backend/lib/auth/firebase-token";

const PROJECT = "parkfee-demo";
const NOW = new Date("2026-12-15T06:00:00Z");
const t = (d: Date) => Math.floor(d.getTime() / 1000);

let priv: CryptoKey;
let pub: CryptoKey;
let other: CryptoKey;
beforeAll(async () => {
  ({ privateKey: priv, publicKey: pub } = await generateKeyPair("RS256"));
  ({ privateKey: other } = await generateKeyPair("RS256"));
});
const keys = async (kid: string) => (kid === "k1" ? pub : null);

async function token(over: Record<string, unknown> = {}, opts: { kid?: string; key?: CryptoKey; alg?: string } = {}) {
  const claims = {
    email: "Priya.S@Example.com", email_verified: true, name: "Priya Sharma", picture: "https://lh3.googleusercontent.com/a/x",
    auth_time: t(NOW) - 30, firebase: { sign_in_provider: "google.com", identities: {} },
    ...over,
  };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1" })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(PROJECT)
    .setSubject("fb-uid-123")
    .setIssuedAt(t(NOW) - 30)
    .setExpirationTime(t(NOW) + 3600)
    .sign(opts.key ?? priv);
}

const verify = (tok: string, now = NOW) => verifyFirebaseIdToken(tok, { projectId: PROJECT, keys, now });
async function reason(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(FirebaseTokenError);
    return (e as FirebaseTokenError).reason;
  }
  throw new Error("expected the token to be rejected");
}

describe("verifyFirebaseIdToken", () => {
  it("accepts a Google sign-in and returns the verified, lower-cased email", async () => {
    await expect(verify(await token())).resolves.toEqual({
      uid: "fb-uid-123", email: "priya.s@example.com", name: "Priya Sharma", picture: "https://lh3.googleusercontent.com/a/x", provider: "google.com",
    });
  });

  it("rejects tokens for another Firebase project, issuer or signing key", async () => {
    expect(await reason(verifyFirebaseIdToken(await token(), { projectId: "someone-else", keys, now: NOW }))).toBe("claims");
    const wrongIss = await new SignJWT({ email: "a@b.co", email_verified: true, auth_time: t(NOW), firebase: { sign_in_provider: "google.com" } })
      .setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer("https://evil.example").setAudience(PROJECT).setSubject("u").setIssuedAt(t(NOW)).setExpirationTime(t(NOW) + 60).sign(priv);
    expect(await reason(verify(wrongIss))).toBe("claims");
    expect(await reason(verify(await token({}, { key: other })))).toBe("signature");
    expect(await reason(verify(await token({}, { kid: "unknown" })))).toBe("kid");
  });

  it("rejects expired tokens and ones issued in the future", async () => {
    expect(await reason(verify(await token(), new Date(NOW.getTime() + 2 * 3600_000)))).toBe("expired");
    expect(await reason(verify(await token({ auth_time: t(NOW) + 3600 })))).toBe("auth_time");
  });

  it("rejects malformed tokens and other algorithms", async () => {
    expect(await reason(verify("not-a-token"))).toBe("malformed");
    const hs = await new SignJWT({}).setProtectedHeader({ alg: "HS256", kid: "k1" }).sign(new TextEncoder().encode("x".repeat(32)));
    expect(await reason(verify(hs))).toBe("alg");
  });

  it("only takes Google sign-ins with a verified email", async () => {
    expect(await reason(verify(await token({ firebase: { sign_in_provider: "password" } })))).toBe("provider");
    expect(await reason(verify(await token({ firebase: { sign_in_provider: "anonymous" }, email: undefined })))).toBe("provider");
    expect(await reason(verify(await token({ email_verified: false })))).toBe("email");
    expect(await reason(verify(await token({ email: undefined })))).toBe("email");
  });

  it("drops a non-https picture and trims the name", async () => {
    const who = await verify(await token({ picture: "javascript:alert(1)", name: "  Priya  " }));
    expect(who.picture).toBeNull();
    expect(who.name).toBe("Priya");
  });
});
