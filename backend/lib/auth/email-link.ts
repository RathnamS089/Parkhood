import "server-only";
import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@backend/lib/supabase/server";
import { safeNext } from "./index";

/**
 * Where email links and Google's redirect land: /auth/confirm and /auth/callback
 * share this. It takes whichever proof the link carries:
 *   - ?code=...                      Supabase's default email templates and OAuth (PKCE; same browser only)
 *   - ?token_hash=...&type=...       the custom templates in docs/authentication.md (any device)
 * signs the person in, then sends them on:
 *   - `next` may be a path here or a full address on this site (what
 *     `next={{ .RedirectTo }}` in the templates holds), never another site;
 *   - a driver who hasn't finished onboarding goes to /onboarding first.
 */

const TYPES = new Set<EmailOtpType>(["signup", "invite", "magiclink", "recovery", "email_change", "email"]);
const SELF = new Set(["/auth/confirm", "/auth/callback"]);

/**
 * Turns the `next` parameter into a safe path on this site. Accepts a relative
 * path or an absolute URL on this site; anything else gets the fallback. A
 * `next` that points back at the confirm/callback route itself (what
 * `{{ .RedirectTo }}` holds when the app asked for /auth/confirm?next=/onboarding)
 * is unwrapped once.
 */
export function resolveNext(raw: string | null, siteOrigin: string, fallback: string, depth = 0): string {
  if (!raw) return fallback;
  let url: URL;
  try {
    url = new URL(raw, siteOrigin);
  } catch {
    return fallback;
  }
  const relative = raw.startsWith("/");
  if (relative && safeNext(raw, "") === "") return fallback;
  if (url.origin !== siteOrigin) return fallback;
  if (SELF.has(url.pathname)) return depth === 0 ? resolveNext(url.searchParams.get("next"), siteOrigin, fallback, 1) : fallback;
  const path = `${url.pathname}${url.search}${url.hash}`;
  return path === "/" && fallback !== "/" && !relative ? fallback : path;
}

/** Supabase's own error codes on a failed link become a short reason for the sign-in page. */
export function linkErrorReason(params: URLSearchParams) {
  const code = params.get("error_code") ?? params.get("error");
  if (!code) return null;
  if (code === "otp_expired" || /expired/i.test(params.get("error_description") ?? "")) return "link_expired";
  if (code === "access_denied") return "access_denied";
  return "auth";
}

const toLogin = (origin: string, reason: string) => NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(reason)}`, origin));

export async function handleAuthLink(request: Request, defaults: { fallback: string }) {
  const url = new URL(request.url);
  const p = url.searchParams;
  const reason = linkErrorReason(p);
  if (reason) return toLogin(url.origin, reason);

  const code = p.get("code");
  const tokenHash = p.get("token_hash");
  const rawType = p.get("type") as EmailOtpType | null;
  const type = rawType && TYPES.has(rawType) ? rawType : null;
  const fallback = type === "recovery" ? "/reset-password" : defaults.fallback;
  const dest = resolveNext(p.get("next"), url.origin, fallback);

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch {
    return toLogin(url.origin, "auth");
  }
  let userId: string | null = null;
  if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return toLogin(url.origin, error.code === "otp_expired" ? "link_expired" : "auth");
    userId = data.user?.id ?? null;
  } else if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return toLogin(url.origin, error.code === "flow_state_not_found" || error.code === "bad_code_verifier" ? "other_device" : "auth");
    userId = data.user?.id ?? null;
  } else {
    return toLogin(url.origin, "auth");
  }

  // Drivers finish onboarding before anything else (a password reset doesn't wait for it).
  let to = dest;
  if (userId && type !== "recovery" && !to.startsWith("/reset-password") && !to.startsWith("/onboarding")) {
    const { data: profile } = await supabase.from("profiles").select("driver_onboarded_at").eq("id", userId).maybeSingle();
    if (profile && !profile.driver_onboarded_at) to = `/onboarding?next=${encodeURIComponent(to)}`;
  }
  return NextResponse.redirect(new URL(to, url.origin));
}
