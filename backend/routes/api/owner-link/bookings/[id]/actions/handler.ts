import { handle, preflight } from "@backend/lib/owner-link/http";
import { ownerActionSchema } from "@shared/lib/owner-link/schemas";
import { ownerAction } from "@backend/lib/owner-link/store";

type Ctx = RouteContext<"/api/owner-link/bookings/[id]/actions">;

/**
 * Owner app (mock mode): approve, decline, check in, mark departed or cancel a
 * driver's booking. Check-in needs the driver's 6-digit code or QR text.
 * Returns the booking as the owner app shows it.
 */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return handle(req, ownerActionSchema, ({ owner_id, ...input }) => ownerAction(id, { owner_id, ...input }));
}
export const OPTIONS = preflight;
