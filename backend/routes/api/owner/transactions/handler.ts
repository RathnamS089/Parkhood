import { ownerEarnings } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

/** The owner's earnings ledger (owner app `Entry[]`): one line per booking, after commission and refunds. */
export async function GET(req: Request) {
  const ctx = await ownerContext(req, { limit: 60 });
  if (!ctx.ok) return ctx.response;
  try {
    return ownerOk(req, (await ownerEarnings(ctx.db, ctx.hostId)).entries);
  } catch (e) {
    return ownerError(req, e, "transactions");
  }
}
export const OPTIONS = ownerPreflight;
