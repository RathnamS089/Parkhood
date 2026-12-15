import { z } from "zod";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { markOwnerNoticesRead } from "@backend/lib/owner/workspace";

const schema = z.object({ id: z.uuid().optional() });

/** Marks one notification read, or all of them when no id is given. */
export async function POST(req: Request) {
  const ctx = await ownerContext(req, { limit: 60 });
  if (!ctx.ok) return ctx.response;
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return ownerFail(req, 422, "This notification could not be found.", "validation");
  try {
    await markOwnerNoticesRead(ctx.supabase, ctx.hostId, parsed.data.id);
    return ownerOk(req, undefined);
  } catch (e) {
    return ownerError(req, e, "notifications");
  }
}
export const OPTIONS = ownerPreflight;
