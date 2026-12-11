import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { onboardingSchema, withEv } from "@shared/lib/validation";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 10 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, onboardingSchema);
  if (!body.ok) return body.response;
  const { full_name, phone, vehicle } = body.data;

  const { data: cfg } = await a.supabase.from("platform_config").select("value").eq("key", "terms_version").single();
  const version = String(cfg?.value ?? "unknown");
  const now = new Date().toISOString();

  if (vehicle) {
    const { error } = await a.supabase
      .from("vehicles")
      .insert({ ...withEv(vehicle), owner_id: a.user.id, is_default: true });
    if (error && error.code !== "23505") return dbError(error);
  }
  const { error: consentErr } = await a.supabase.from("consent_records").insert([
    { user_id: a.user.id, consent_type: "terms", version, granted: true },
    { user_id: a.user.id, consent_type: "privacy", version, granted: true },
  ]);
  if (consentErr) return dbError(consentErr);
  const { error } = await a.supabase
    .from("profiles")
    .update({ full_name, phone, terms_accepted_at: now, terms_version: version, driver_onboarded_at: now })
    .eq("id", a.user.id);
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
