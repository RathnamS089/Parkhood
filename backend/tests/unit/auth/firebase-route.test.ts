/** POST /api/auth/firebase: who may call it, and what each app gets back (Supabase and Firebase mocked). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtpCookie = vi.fn();
const verifyOtpAnon = vi.fn();
const verifyToken = vi.fn();
const signIn = vi.fn();
const env = { FIREBASE_PROJECT_ID: "parkfee-demo" as string | undefined, SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-0000" };

vi.mock("server-only", () => ({}));
vi.mock("@shared/lib/env", () => ({
  supabaseConfigured: true,
  publicEnv: { NEXT_PUBLIC_SUPABASE_URL: "https://ref.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-for-tests-000000" },
}));
vi.mock("@backend/lib/env.server", () => ({ serverEnv: env }));
vi.mock("@backend/lib/supabase/admin", () => ({ createAdminClient: () => ({ auth: { admin: {} } }) }));
vi.mock("@backend/lib/supabase/server", () => ({ createClient: async () => ({ auth: { verifyOtp: verifyOtpCookie } }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { verifyOtp: verifyOtpAnon } }) }));
vi.mock("@backend/lib/auth/firebase-token", async (orig) => ({ ...(await orig<object>()), verifyFirebaseIdToken: verifyToken }));
vi.mock("@backend/lib/auth/google-bridge", async (orig) => ({ ...(await orig<object>()), oneTimeSignIn: signIn }));

const { POST, OPTIONS } = await import("@backend/routes/api/auth/firebase/handler");
const { FirebaseTokenError } = await import("@backend/lib/auth/firebase-token");
const { BridgeError } = await import("@backend/lib/auth/google-bridge");

const call = (origin: string | null, body: unknown = { idToken: "x".repeat(40) }, ip = "1.2.3.4") =>
  POST(new Request("https://parkfee.app/api/auth/firebase", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip, ...(origin ? { origin } : {}) },
    body: JSON.stringify(body),
  }));

let ipSeq = 0;
beforeEach(() => {
  vi.clearAllMocks();
  env.FIREBASE_PROJECT_ID = "parkfee-demo";
  verifyToken.mockResolvedValue({ uid: "fb1", email: "priya@example.com", name: "Priya", picture: null, provider: "google.com" });
  signIn.mockResolvedValue({ userId: "u1", tokenHash: "hash", type: "magiclink", created: true });
  verifyOtpCookie.mockResolvedValue({ data: { session: { access_token: "a" } }, error: null });
  verifyOtpAnon.mockResolvedValue({ data: { session: { access_token: "acc", refresh_token: "ref", expires_at: 123 } }, error: null });
  ipSeq += 1;
});
const ip = () => `10.0.0.${ipSeq}`;

describe("POST /api/auth/firebase", () => {
  it("signs this app in with a cookie and never returns tokens", async () => {
    const res = await call("https://parkfee.app", undefined, ip());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({ data: { user_id: "u1", created: true } });
    expect(verifyOtpCookie).toHaveBeenCalledWith({ token_hash: "hash", type: "magiclink" });
    expect(verifyOtpAnon).not.toHaveBeenCalled();
    expect(verifyToken).toHaveBeenCalledWith("x".repeat(40), { projectId: "parkfee-demo" });
  });

  it("hands the owner app (an allowed origin) its own session, with CORS", async () => {
    const res = await call("http://localhost:3001", undefined, ip());
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://localhost:3001");
    expect(await res.json()).toMatchObject({ access_token: "acc", refresh_token: "ref", user_id: "u1" });
    expect(verifyOtpCookie).not.toHaveBeenCalled();
  });

  it("refuses other origins before looking at the token", async () => {
    const res = await call("https://evil.example", undefined, ip());
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it("says when Firebase isn't configured", async () => {
    env.FIREBASE_PROJECT_ID = undefined;
    expect((await call(null, undefined, ip())).status).toBe(503);
  });

  it("maps a bad token to 401 and a suspended account to 403", async () => {
    verifyToken.mockRejectedValueOnce(new FirebaseTokenError("Google sign-in couldn't be checked. Try again.", "expired"));
    const bad = await call(null, undefined, ip());
    expect(bad.status).toBe(401);
    expect((await bad.json()).error.code).toBe("expired");
    signIn.mockRejectedValueOnce(new BridgeError("This account is suspended. Contact ParkFee support to appeal.", 403));
    expect((await call(null, undefined, ip())).status).toBe(403);
  });

  it("rejects a missing token and slows down repeated attempts", async () => {
    expect((await call(null, {}, ip())).status).toBe(400);
    const same = ip();
    for (let i = 0; i < 19; i += 1) await call(null, undefined, same);
    expect((await call(null, undefined, same)).status).toBe(429);
  });

  it("answers the owner app's preflight", async () => {
    const res = OPTIONS(new Request("https://parkfee.app/api/auth/firebase", { method: "OPTIONS", headers: { origin: "http://localhost:3001" } }));
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
  });
});
