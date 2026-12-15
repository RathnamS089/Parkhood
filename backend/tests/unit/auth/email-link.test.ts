/** Where /auth/confirm and /auth/callback send people after an email link or Google redirect. */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@backend/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { resolveNext, linkErrorReason } = await import("@backend/lib/auth/email-link");

const SITE = "https://parkfee.app";

describe("resolveNext", () => {
  it("keeps paths on this site and falls back when there is no next", () => {
    expect(resolveNext("/bookings?tab=past", SITE, "/onboarding")).toEqual({ to: "/bookings?tab=past", external: false });
    expect(resolveNext(null, SITE, "/onboarding")).toEqual({ to: "/onboarding", external: false });
  });

  it("accepts full addresses on this site ({{ .RedirectTo }}) and unwraps one that points back at /auth/confirm", () => {
    expect(resolveNext("https://parkfee.app/onboarding", SITE, "/")).toEqual({ to: "/onboarding", external: false });
    expect(resolveNext("https://parkfee.app/auth/confirm?next=/onboarding", SITE, "/")).toEqual({ to: "/onboarding", external: false });
    expect(resolveNext("https://parkfee.app/auth/callback?next=/reset-password", SITE, "/")).toEqual({ to: "/reset-password", external: false });
    // Supabase puts the bare Site URL there when the redirect isn't allow-listed: use the default.
    expect(resolveNext("https://parkfee.app", SITE, "/onboarding")).toEqual({ to: "/onboarding", external: false });
  });

  it("sends owner-app sign-ups back to an allowed owner-app origin only", () => {
    const before = process.env.OWNER_APP_ORIGINS;
    process.env.OWNER_APP_ORIGINS = "https://owner.parkfee.app";
    try {
      expect(resolveNext("https://owner.parkfee.app/login", SITE, "/")).toEqual({ to: "https://owner.parkfee.app/login", external: true });
      expect(resolveNext("http://localhost:3001/login", SITE, "/")).toEqual({ to: "http://localhost:3001/login", external: true });
      expect(resolveNext("https://evil.example/steal", SITE, "/onboarding")).toEqual({ to: "/onboarding", external: false });
    } finally {
      process.env.OWNER_APP_ORIGINS = before;
    }
  });

  it("refuses open redirects", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "javascript:alert(1)", "https://parkfee.app.evil.example/"]) {
      expect(resolveNext(bad, SITE, "/onboarding")).toEqual({ to: "/onboarding", external: false });
    }
  });
});

describe("linkErrorReason", () => {
  it("names expired links and cancelled sign-ins", () => {
    expect(linkErrorReason(new URLSearchParams("error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired"))).toBe("link_expired");
    expect(linkErrorReason(new URLSearchParams("error=access_denied"))).toBe("access_denied");
    expect(linkErrorReason(new URLSearchParams("code=abc"))).toBeNull();
  });
});
