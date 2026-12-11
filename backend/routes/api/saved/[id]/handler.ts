import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, dbError, jsonError, sameOrigin } from "@backend/lib/api";

type Ctx = RouteContext<"/api/saved/[id]">;

async function prep(req: Request, ctx: Ctx) {
  if (!sameOrigin(req)) return { ok: false as const, response: jsonError(403, "Cross-site request blocked") };
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return { ok: false as const, response: jsonError(404, "Not found") };
  const a = await apiAuth(req, { limit: 60 });
  if (!a.ok) return a;
  return { ...a, id };
}

/** Save a published listing for later. */
export async function POST(req: Request, ctx: Ctx) {
  const o = await prep(req, ctx);
  if (!o.ok) return o.response;
  const { data: p } = await o.supabase.from("properties").select("id").eq("id", o.id).eq("status", "published").maybeSingle();
  if (!p) return jsonError(404, "Not found");
  const { error } = await o.supabase.from("saved_properties").upsert({ user_id: o.user.id, property_id: o.id }, { onConflict: "user_id,property_id", ignoreDuplicates: true });
  if (error) return dbError(error);
  return NextResponse.json({ saved: true });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const o = await prep(req, ctx);
  if (!o.ok) return o.response;
  const { error } = await o.supabase.from("saved_properties").delete().eq("property_id", o.id).eq("user_id", o.user.id);
  if (error) return dbError(error);
  return NextResponse.json({ saved: false });
}
