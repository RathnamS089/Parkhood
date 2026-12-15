import { saveOwnerListing } from "@backend/lib/owner/listings";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { saveSchema } from "../handler";

/** Saves changes to one of the owner's spaces; intent "submit" also sends a draft for review. Returns the Listing. */
export async function PATCH(req: Request, rc: RouteContext<"/api/owner/parking/[id]">) {
  const { id } = await rc.params;
  const ctx = await ownerContext(req, { limit: 30 });
  if (!ctx.ok) return ctx.response;
  const parsed = saveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Check the space's details and try again.", "validation");
  try {
    return ownerOk(req, await saveOwnerListing(ctx.supabase, { hostId: ctx.hostId, id, listing: parsed.data.input, intent: parsed.data.intent }));
  } catch (e) {
    return ownerError(req, e, "parking");
  }
}
export const OPTIONS = ownerPreflight;
