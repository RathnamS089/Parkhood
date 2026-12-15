import { z } from "zod";
import { listingInputSchema, saveOwnerListing } from "@backend/lib/owner/listings";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

export const saveSchema = z.object({ input: listingInputSchema, intent: z.enum(["draft", "submit", "edit"]) });

/** A new space from the owner app's form: saved as a draft, or sent to ParkFee for review (intent "submit"). Returns the Listing. */
export async function POST(req: Request) {
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const parsed = saveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Check the space's details and try again.", "validation");
  try {
    return ownerOk(req, await saveOwnerListing(ctx.supabase, { hostId: ctx.hostId, listing: parsed.data.input, intent: parsed.data.intent }));
  } catch (e) {
    return ownerError(req, e, "parking");
  }
}
export const OPTIONS = ownerPreflight;
