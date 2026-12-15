import { cashEntries } from "@shared/owner/domain";
import { ownerBookings } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerOk } from "@backend/lib/owner/http";

/**
 * The owner's cash ledger (host workspace `Entry[]`): one line per booking
 * where the driver has arrived, with the cash and whether the owner marked it
 * received. All of it is the owner's: ParkFee takes no fee.
 */
export async function GET(req: Request) {
  const ctx = await ownerContext(req, { limit: 60 });
  if (!ctx.ok) return ctx.response;
  try {
    return ownerOk(req, cashEntries(await ownerBookings(ctx.db, ctx.hostId)));
  } catch (e) {
    return ownerError(req, e, "transactions");
  }
}
