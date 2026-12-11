import { rushRuntime } from "@backend/lib/rush/server";
import { err, isShared, ok, who } from "@backend/lib/rush/http";

export async function GET(req: Request, ctx: RouteContext<"/api/rush/holds/[id]">) {
  if (isShared) return err(404, "Not found");
  const { id } = await ctx.params;
  const w = await who(req, new URL(req.url).searchParams.get("client_id"));
  if (!w.ok) return w.response;
  const h = rushRuntime().engine.getHold(id, w.userId);
  return h ? ok(h) : err(404, "Hold not found");
}
