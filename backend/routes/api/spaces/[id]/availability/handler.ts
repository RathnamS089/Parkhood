import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, dbError, jsonError } from "@backend/lib/api";

const schema = z.object({
  start: z.iso.datetime({ offset: true }),
  end: z.iso.datetime({ offset: true }),
}).refine((p) => new Date(p.end) > new Date(p.start), { message: "End must be after start", path: ["end"] });

/** Which spaces of a published listing are free for a time window. */
export async function GET(req: Request, ctx: RouteContext<"/api/spaces/[id]/availability">) {
  const a = await apiAuth(req, { limit: 60 });
  if (!a.ok) return a.response;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "Space not found");
  const parsed = schema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return jsonError(422, "Invalid time window", z.flattenError(parsed.error).fieldErrors);
  const { data, error } = await a.supabase.rpc("listing_availability", { p_property_id: id, p_starts: parsed.data.start, p_ends: parsed.data.end });
  if (error) return dbError(error);
  return NextResponse.json({ spaces: data ?? [] }, { headers: { "cache-control": "private, no-store" } });
}
