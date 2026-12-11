import { NextResponse } from "next/server";
import { apiAuth, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { deleteAccountSchema } from "@shared/lib/validation";
import { createAdminClient } from "@backend/lib/supabase/admin";

const LIVE_STATUSES = ["pending_approval", "payment_pending", "confirmed", "checked_in", "active", "extension_requested", "overstayed", "disputed", "refund_pending"];

/**
 * Account deletion. Blocked while the user has live bookings. Users with
 * booking history are anonymised (financial records must be retained);
 * users without history are deleted outright.
 */
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 5 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, deleteAccountSchema);
  if (!body.ok) return body.response;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return jsonError(503, "Account deletion needs SUPABASE_SERVICE_ROLE_KEY on the server");
  }
  const uid = a.user.id;
  const { count: live } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .or(`driver_id.eq.${uid},host_id.eq.${uid}`)
    .in("status", LIVE_STATUSES);
  if ((live ?? 0) > 0) return jsonError(409, "Finish or cancel your active bookings before deleting your account");

  const { count: history } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .or(`driver_id.eq.${uid},host_id.eq.${uid}`);

  await admin.from("audit_logs").insert({ actor_id: uid, action: "account.delete", entity_type: "user", entity_id: uid, details: { had_history: (history ?? 0) > 0 } });

  if ((history ?? 0) > 0) {
    await admin.from("properties").update({ status: "archived" }).eq("host_id", uid);
    await admin.from("vehicles").delete().eq("owner_id", uid);
    await admin.from("device_subscriptions").delete().eq("user_id", uid);
    await admin
      .from("profiles")
      .update({ full_name: "Deleted user", phone: null, avatar_url: null, deletion_requested_at: new Date().toISOString() })
      .eq("id", uid);
    await admin.auth.admin.updateUserById(uid, { email: `deleted+${uid}@parkfee.invalid`, ban_duration: "876000h" });
  } else {
    const { error } = await admin.auth.admin.deleteUser(uid);
    if (error) return jsonError(500, "Could not delete the account, please contact support");
  }
  await a.supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
