import { requestPayout } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

/**
 * Ask for a payout of everything that is ready. This records the payout
 * (204); no money moves automatically. ParkFee pays it by bank transfer and
 * marks it paid (public.payout_mark) until Razorpay Route, which needs the
 * owner's KYC, is set up.
 */
export async function POST(req: Request) {
  const ctx = await ownerContext(req, { limit: 5 });
  if (!ctx.ok) return ctx.response;
  try {
    await requestPayout(ctx.db, ctx.hostId);
    return ownerOk(req, undefined);
  } catch (e) {
    return ownerError(req, e, "payout request");
  }
}
export const OPTIONS = ownerPreflight;
