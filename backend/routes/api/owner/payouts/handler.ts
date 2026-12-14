import { ownerEarnings } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

/**
 * The owner's balance, ledger and payout records ({ entries, payout }).
 * Earnings become ready to pay out a day after each booking ends.
 */
export async function GET(req: Request) {
  const ctx = await ownerContext(req, { limit: 60 });
  if (!ctx.ok) return ctx.response;
  try {
    return ownerOk(req, await ownerEarnings(ctx.db, ctx.hostId));
  } catch (e) {
    return ownerError(req, e, "payouts");
  }
}
export const OPTIONS = ownerPreflight;
