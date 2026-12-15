import { z } from "zod";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { createAdminClient } from "@backend/lib/supabase/admin";

const subscription = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith("https://"), "https only"),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

/**
 * Saves this browser's web push subscription for the owner (one row per
 * endpoint: a browser that was signed in as someone else moves to this
 * owner). DELETE { endpoint } removes it.
 */
export async function POST(req: Request) {
  const ctx = await ownerContext(req, { limit: 10 });
  if (!ctx.ok) return ctx.response;
  const parsed = subscription.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "This browser's push subscription isn't valid. Try turning push on again.", "validation");
  try {
    const { error } = await createAdminClient().from("device_subscriptions").upsert({
      user_id: ctx.hostId, kind: "webpush", endpoint: parsed.data.endpoint, keys: parsed.data.keys,
      user_agent: req.headers.get("user-agent")?.slice(0, 300) ?? null, last_used_at: new Date().toISOString(),
    }, { onConflict: "endpoint" });
    if (error) throw error;
    return ownerOk(req, undefined);
  } catch (e) {
    return ownerError(req, e, "push");
  }
}

export async function DELETE(req: Request) {
  const ctx = await ownerContext(req, { limit: 10 });
  if (!ctx.ok) return ctx.response;
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Which subscription?", "validation");
  const { error } = await ctx.supabase.from("device_subscriptions").delete().eq("user_id", ctx.hostId).eq("endpoint", parsed.data.endpoint);
  if (error) return ownerError(req, error, "push");
  return ownerOk(req, undefined);
}
export const OPTIONS = ownerPreflight;
