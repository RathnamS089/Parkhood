import { serverEnv } from "@backend/lib/env.server";
import { ownerContext, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

/** The VAPID public key the owner app subscribes to web push with. */
export async function GET(req: Request) {
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  if (!serverEnv.VAPID_PUBLIC_KEY) return ownerFail(req, 503, "Push notifications aren't set up on ParkFee yet.", "unavailable");
  return ownerOk(req, { publicKey: serverEnv.VAPID_PUBLIC_KEY });
}
export const OPTIONS = ownerPreflight;
