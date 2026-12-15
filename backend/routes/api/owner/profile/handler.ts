import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { profileSchema, updateOwnerProfile } from "@backend/lib/owner/workspace";

/** The owner's details. `submit: true` finishes onboarding (name, phone, property and the permission confirmation). Returns the Owner. */
export async function PATCH(req: Request) {
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const parsed = profileSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Check your details and try again.", "validation");
  try {
    return ownerOk(req, await updateOwnerProfile(ctx.supabase, ctx.user, parsed.data));
  } catch (e) {
    return ownerError(req, e, "profile");
  }
}
export const OPTIONS = ownerPreflight;
