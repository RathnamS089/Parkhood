import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { modeSchema } from "@shared/lib/validation";

/** Switch between Driver Mode and Host Mode (host mode needs the host role). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, modeSchema);
  if (!body.ok) return body.response;
  const { error } = await a.supabase.rpc("set_active_mode", { p_mode: body.data.mode });
  if (error) return dbError(error);
  return NextResponse.json({ mode: body.data.mode });
}
