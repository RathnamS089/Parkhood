import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { settingsSchema, updateOwnerSettings } from "@backend/lib/owner/workspace";

/** Theme, defaults for new spaces, automatic approval, vacation mode and email/push choices. Returns the Preferences. */
export async function PATCH(req: Request) {
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const parsed = settingsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Check your settings and try again.", "validation");
  try {
    return ownerOk(req, await updateOwnerSettings(ctx.supabase, ctx.user, parsed.data));
  } catch (e) {
    return ownerError(req, e, "settings");
  }
}
export const OPTIONS = ownerPreflight;
