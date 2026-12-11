import { rushRuntime } from "@backend/lib/rush/server";
import { body, err, holdError, isShared, ok, who } from "@backend/lib/rush/http";

/** MOCK backend: payment went through, so the hold becomes a booking. 409 if it already ran out. */
export async function POST(req: Request, ctx: RouteContext<"/api/rush/holds/[id]/confirm">) {
  if (isShared) return err(404, "Not found");
  const { id } = await ctx.params;
  const w = await who(req, (await body(req)).client_id);
  if (!w.ok) return w.response;
  const r = rushRuntime().engine.confirm(id, w.userId);
  return r.ok ? ok({ hold: r.hold, ticket: r.ticket }) : holdError(r);
}
