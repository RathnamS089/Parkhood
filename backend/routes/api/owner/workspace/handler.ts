import { ownerContext, ownerError, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { ownerWorkspace } from "@backend/lib/owner/workspace";

/**
 * Everything the owner app shows after sign-in, in one call: the owner's
 * profile and settings, their spaces, bookings (plates masked), earnings,
 * payout summary and notifications. Bare JSON (Workspace in
 * apps/parkfee-owner/lib/owner/domain.ts).
 */
export async function GET(req: Request) {
  const ctx = await ownerContext(req, { limit: 120 });
  if (!ctx.ok) return ctx.response;
  try {
    return ownerOk(req, await ownerWorkspace(ctx));
  } catch (e) {
    return ownerError(req, e, "workspace");
  }
}
export const OPTIONS = ownerPreflight;
