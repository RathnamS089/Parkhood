import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";

const schema = z.object({
  auto_accept: z.boolean().optional(),
  default_cancellation_policy: z.enum(["flexible", "moderate", "strict"]).optional(),
  vacation_mode: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  const { data, error } = await a.supabase.from("hosts").update(body.data).eq("user_id", a.user.id).select("*").maybeSingle();
  if (error) return dbError(error);
  if (!data) return jsonError(403, "Host account required");
  return NextResponse.json({ host: data });
}
