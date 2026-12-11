import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { notificationPrefsSchema } from "@shared/lib/validation";

export async function PUT(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, notificationPrefsSchema);
  if (!body.ok) return body.response;
  const { data, error } = await a.supabase
    .from("notification_preferences")
    .upsert({ ...body.data, user_id: a.user.id, updated_at: new Date().toISOString() })
    .select("*")
    .single();
  if (error) return dbError(error);
  return NextResponse.json({ preferences: data });
}
