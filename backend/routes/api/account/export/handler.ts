import { NextResponse } from "next/server";
import { apiAuth } from "@backend/lib/api";

/** Data download: everything this user can see about themselves, as JSON. */
export async function GET(req: Request) {
  const a = await apiAuth(req, { limit: 5 });
  if (!a.ok) return a.response;
  const s = a.supabase;
  const [profile, roles, vehicles, bookings, consents, prefs, saved, reviews] = await Promise.all([
    s.from("profiles").select("*").eq("id", a.user.id).single(),
    s.from("user_roles").select("role, created_at"),
    s.from("vehicles").select("*"),
    s.from("bookings").select("*").or(`driver_id.eq.${a.user.id},host_id.eq.${a.user.id}`),
    s.from("consent_records").select("*"),
    s.from("notification_preferences").select("*"),
    s.from("saved_properties").select("*"),
    s.from("reviews").select("*").eq("author_id", a.user.id),
  ]);
  const body = {
    exported_at: new Date().toISOString(),
    account: { id: a.user.id, email: a.user.email, phone: a.user.phone, created_at: a.user.created_at },
    profile: profile.data,
    roles: roles.data,
    vehicles: vehicles.data,
    bookings: bookings.data,
    consents: consents.data,
    notification_preferences: prefs.data,
    saved_properties: saved.data,
    reviews_written: reviews.data,
  };
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "content-type": "application/json",
      "content-disposition": `attachment; filename="parkfee-data-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "no-store",
    },
  });
}
