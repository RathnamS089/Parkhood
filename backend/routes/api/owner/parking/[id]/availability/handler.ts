import { availabilitySchema, saveOwnerAvailability } from "@backend/lib/owner/listings";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

/**
 * Weekly hours, blocked time, the gap between bookings and notice for one
 * space (vacation mode covers all the owner's spaces). Time a driver has
 * booked can't be taken away. Returns the Listing.
 */
export async function PUT(req: Request, rc: RouteContext<"/api/owner/parking/[id]/availability">) {
  const { id } = await rc.params;
  const ctx = await ownerContext(req, { limit: 30 });
  if (!ctx.ok) return ctx.response;
  const parsed = availabilitySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Check the hours and blocked times and try again.", "validation");
  try {
    return ownerOk(req, await saveOwnerAvailability(ctx.supabase, ctx.hostId, id, parsed.data));
  } catch (e) {
    return ownerError(req, e, "availability");
  }
}
export const OPTIONS = ownerPreflight;
