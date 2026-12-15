import { decodeProtectedHeader, importX509, jwtVerify, type CryptoKey, type JWTPayload } from "jose";

/**
 * Checks a Firebase Authentication ID token the way Firebase documents for
 * "a third-party JWT library" (firebase.google.com/docs/auth/admin/verify-id-tokens):
 * RS256, signed by one of Google's securetoken certificates, aud = project id,
 * iss = https://securetoken.google.com/<project id>, exp in the future, iat and
 * auth_time in the past, sub non-empty. Only the project id is needed: no
 * Firebase service account, no firebase-admin.
 *
 * On top of that, ParkFee only accepts Google sign-ins with a verified email,
 * because the email is what ties the person to their ParkFee account.
 */

export const FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export interface FirebaseIdentity {
  /** Firebase uid (not the ParkFee user id). */
  uid: string;
  email: string;
  name: string | null;
  picture: string | null;
  /** firebase.sign_in_provider, e.g. "google.com". */
  provider: string;
}

export class FirebaseTokenError extends Error {
  constructor(message: string, readonly reason: string) {
    super(message);
  }
}

type Certs = Record<string, string>;
/** The public key for a token's `kid`, or null if Google doesn't list it. */
export type KeySource = (kid: string) => Promise<CryptoKey | null>;

let cached: { certs: Certs; expires: number } | null = null;

/** Google's current signing certificates, cached for as long as Cache-Control max-age says. */
async function googleCerts(): Promise<Certs> {
  if (cached && cached.expires > Date.now()) return cached.certs;
  const res = await fetch(FIREBASE_CERTS_URL, { cache: "no-store" });
  if (!res.ok) throw new FirebaseTokenError("Couldn't reach Google to check the sign-in. Try again.", "certs_unavailable");
  const certs = (await res.json()) as Certs;
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  cached = { certs, expires: Date.now() + Math.max(60, maxAge) * 1000 };
  return certs;
}

export const googleKeys: KeySource = async (kid) => {
  const pem = (await googleCerts())[kid];
  return pem ? importX509(pem, "RS256") : null;
};

/** Seconds of clock difference tolerated between this server and Google. */
const SKEW = 60;

export async function verifyFirebaseIdToken(
  token: string,
  opts: { projectId: string; keys?: KeySource; now?: Date; providers?: string[] },
): Promise<FirebaseIdentity> {
  const bad = (reason: string) => new FirebaseTokenError("Google sign-in couldn't be checked. Try again.", reason);
  if (!token || token.split(".").length !== 3) throw bad("malformed");

  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    throw bad("malformed");
  }
  if (header.alg !== "RS256") throw bad("alg");
  if (!header.kid) throw bad("kid");
  const key = await (opts.keys ?? googleKeys)(header.kid);
  if (!key) throw bad("kid");

  let payload: JWTPayload & Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(token, key, {
      algorithms: ["RS256"],
      audience: opts.projectId,
      issuer: `https://securetoken.google.com/${opts.projectId}`,
      clockTolerance: SKEW,
      currentDate: opts.now,
    }));
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    throw bad(code === "ERR_JWT_EXPIRED" ? "expired" : code === "ERR_JWT_CLAIM_VALIDATION_FAILED" ? "claims" : "signature");
  }

  const now = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  if (typeof payload.exp !== "number") throw bad("exp");
  if (typeof payload.iat !== "number" || payload.iat > now + SKEW) throw bad("iat");
  if (typeof payload.auth_time !== "number" || payload.auth_time > now + SKEW) throw bad("auth_time");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) throw bad("sub");

  const firebase = (payload.firebase ?? {}) as { sign_in_provider?: string };
  const provider = firebase.sign_in_provider ?? "";
  if (!(opts.providers ?? ["google.com"]).includes(provider)) {
    throw new FirebaseTokenError("Only Google sign-in is turned on for ParkFee.", "provider");
  }
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email || payload.email_verified !== true) {
    throw new FirebaseTokenError("Your Google account needs a verified email address to sign in to ParkFee.", "email");
  }
  return {
    uid: payload.sub,
    email,
    name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim().slice(0, 120) : null,
    picture: typeof payload.picture === "string" && /^https:\/\//.test(payload.picture) ? payload.picture : null,
    provider,
  };
}
