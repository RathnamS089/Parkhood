import { handle, preflight } from "@/lib/owner-link/http";
import { ownerPublishSchema, ownerViewSchema } from "@/lib/owner-link/schemas";
import { LinkError, ownerView, publishOwner } from "@/lib/owner-link/store";

/**
 * Owner app (mock mode): publish this owner's spaces and the bays their own
 * bookings hold, and get back the drivers' bookings, reviews and messages.
 * Body: OwnerPublish (src/lib/owner-link/types.ts). Returns OwnerView.
 */
export const POST = (req: Request) => handle(req, ownerPublishSchema, (body) => publishOwner(body));

/** Read-only view without publishing: `?owner_id=`. */
export const GET = (req: Request) => {
  const parsed = ownerViewSchema.safeParse({ owner_id: new URL(req.url).searchParams.get("owner_id") });
  return handle(req, null, () => {
    if (!parsed.success) throw new LinkError(422, "owner_id is required");
    return ownerView(parsed.data.owner_id);
  });
};

export const OPTIONS = preflight;
