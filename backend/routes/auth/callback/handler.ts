import { handleAuthLink } from "@backend/lib/auth/email-link";

/** Supabase's own Google sign-in (OAuth, PKCE) and older email links: exchanges the code for a session cookie. */
export async function GET(request: Request) {
  return handleAuthLink(request, { fallback: "/" });
}
