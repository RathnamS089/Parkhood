/** Where /auth/confirm and /auth/callback send people after an email link or Google redirect. */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@backend/lib/supabase/server", () => ({ createClient: vi.fn() }));
const { resolveNext, linkErrorReason } = await import("@backend/lib/auth/email-link");

const SITE = "https://parkfee.app";

describe("resolveNext", () => {
  it("keeps paths on this site and falls back when there is no next", () => {
    expect(resolveNext("/bookings?tab=past", SITE, "/onboarding")).toEqual("/bookings?tab=past");
    expect(resolveNext(null, SITE, "/onboarding")).toEqual("/onboarding");
  });

  it("accepts full addresses on this site ({{ .RedirectTo }}) and unwraps one that points back at /auth/confirm", () => {
    expect(resolveNext("https://parkfee.app/onboarding", SITE, "/")).toEqual("/onboarding");
    expect(resolveNext("https://parkfee.app/auth/confirm?next=/onboarding", SITE, "/")).toEqual("/onboarding");
    expect(resolveNext("https://parkfee.app/auth/callback?next=/reset-password", SITE, "/")).toEqual("/reset-password");
    // Supabase puts the bare Site URL there when the redirect isn't allow-listed: use the default.
    expect(resolveNext("https://parkfee.app", SITE, "/onboarding")).toEqual("/onboarding");
  });

  it("never leaves this site, not even for localhost (one app: hosting is /host here)", () => {
    expect(resolveNext("https://evil.example/steal", SITE, "/onboarding")).toBe("/onboarding");
    expect(resolveNext("http://localhost:3001/login", SITE, "/")).toBe("/");
    expect(resolveNext("https://parkfee.app/host", SITE, "/")).toBe("/host");
  });

  it("refuses open redirects", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "javascript:alert(1)", "https://parkfee.app.evil.example/"]) {
      expect(resolveNext(bad, SITE, "/onboarding")).toEqual("/onboarding");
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
