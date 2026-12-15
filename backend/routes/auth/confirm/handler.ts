import { handleAuthLink } from "@backend/lib/auth/email-link";

/**
 * Email links (sign-up confirmation, password reset, magic link): the
 * token_hash templates in docs/authentication.md, or Supabase's default
 * templates (?code=). See backend/lib/auth/email-link.ts.
 */
export async function GET(request: Request) {
  return handleAuthLink(request, { fallback: "/onboarding" });
}
