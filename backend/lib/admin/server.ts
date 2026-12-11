import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { COMMISSION_BPS, DISPUTE_CATEGORY, keyHint, moneyFrom } from "@shared/admin/lib";
import type {
  AdminBooking, AdminDispute, AdminUser, AppRole, AuditEntry, ListingSubmission, MoneyOverview, PaymentsStatus, RefundResult,
} from "@shared/admin/types";
import { publicEnv } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";
import { listingPhotoUrl } from "@shared/lib/listing";
import { paymentsConfig, razorpayFor } from "@backend/lib/payments/config";
import { issueRefund } from "@backend/lib/payments/flow";
import { adminDb, fail } from "@backend/lib/payments/route-helpers";
import { createAdminClient } from "@backend/lib/supabase/admin";

/**
 * Shared-mode admin routes: thin wrappers over the admin_* SQL functions
 * (backend/supabase/migrations/20261211000012_admin.sql). Each call runs with the
 * admin's own session, so the database checks the role again.
 */

export class AdminDbError extends Error {
  constructor(message: string, readonly code: string | undefined) {
    super(message);
  }
}

export async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new AdminDbError(error.message, error.code);
  return data as T;
}

/** Database errors as the contract's `{ error }` responses (the SQL messages are written for people). */
export function adminError(e: unknown, where: string) {
  if (e instanceof AdminDbError) {
    if (e.code === "42501") return fail(403, e.message, "forbidden");
    if (e.code === "P0002") return fail(404, e.message, "not_found");
    if (e.code === "23514" || e.code === "22023") return fail(422, e.message, "validation");
  }
  console.error(`[admin] ${where}:`, e instanceof Error ? e.message : e);
  return fail(500, "Something went wrong on our side.", "server_error");
}

export function paymentsStatus(): PaymentsStatus {
  const c = paymentsConfig();
  return {
    provider: c.provider, mode: c.mode, key_hint: keyHint(c.keyId), flow: c.flow,
    webhook_secret_set: c.webhookConfigured, cron_secret_set: Boolean(serverEnv.CRON_SECRET), payouts: "manual", problem: c.problem,
  };
}

/** The SQL doesn't know whether Razorpay keys are test keys; the server does. */
export function withTestMode<T extends AdminBooking | null>(b: T): T {
  if (!b?.payment) return b;
  return { ...b, payment: { ...b.payment, test_mode: paymentsConfig().mode !== "live" } };
}

export async function bookings(db: SupabaseClient, q: { since?: Date; reference?: string }) {
  const rows = await rpc<AdminBooking[]>(db, "admin_bookings", { p_since: q.since?.toISOString() ?? null, p_reference: q.reference ?? null });
  return rows.map(withTestMode);
}

export async function bookingById(db: SupabaseClient, id: string) {
  const { data } = await db.from("bookings").select("code").eq("id", id).maybeSingle();
  if (!data) return null;
  return (await bookings(db, { reference: data.code as string }))[0] ?? null;
}

type DisputeRow = Omit<AdminDispute, "category"> & { category: string };
export async function disputes(db: SupabaseClient, closed: boolean): Promise<AdminDispute[]> {
  const rows = await rpc<DisputeRow[]>(db, "admin_disputes", { p_closed: closed });
  return rows.map((d) => ({ ...d, category: DISPUTE_CATEGORY[d.category] ?? d.category, booking: withTestMode(d.booking) }));
}

export async function users(db: SupabaseClient): Promise<AdminUser[]> {
  const rows = await rpc<(Omit<AdminUser, "roles"> & { roles: string[] })[]>(db, "admin_users");
  return rows.map((u) => ({ ...u, roles: u.roles.filter((r): r is AppRole => r === "driver" || r === "host" || r === "admin") }));
}

const MISSING_LABEL: Record<string, string> = {
  title: "A clear title", description: "A description of 40 characters or more", location: "Address and pin",
  spaces: "At least one bay with its size", photo_space: "A photo of the bay", photo_entrance: "A photo of the entrance",
  availability: "Opening hours", pricing: "An hourly price", access: "Entry instructions", declarations: "Host declarations",
};

interface ListingRow extends Omit<ListingSubmission, "photos" | "documents" | "checks" | "vehicle_types"> {
  vehicle_types: string[];
  photo_paths: { path: string; kind: string }[];
  document_paths: string[];
  missing: string[];
}

export async function listings(db: SupabaseClient, reviewed: boolean): Promise<ListingSubmission[]> {
  const rows = await rpc<ListingRow[]>(db, "admin_listings", { p_reviewed: reviewed });
  return rows.map(({ photo_paths, document_paths, missing, ...r }) => ({
    ...r,
    photos: photo_paths.map((p) => ({ url: listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, p.path), alt: `${p.kind.replace("_", " ")} photo` })),
    // Documents stay in the private bucket; the full review page opens them with signed links.
    documents: document_paths.map((p) => ({ name: p.split("/").pop() ?? p, kind: "document" })),
    checks: [
      ...(missing.length ? missing.map((m) => ({ label: MISSING_LABEL[m] ?? m, ok: false })) : [{ label: "Everything the listing form asks for", ok: true }]),
      { label: `${photo_paths.length} photo${photo_paths.length === 1 ? "" : "s"}${photo_paths.some((p) => p.kind === "entrance") ? ", entrance included" : ""}`, ok: photo_paths.length >= 3 },
      { label: "Ownership proof", ok: document_paths.length > 0 },
    ],
    review_href: `/admin/listings/${r.id}`,
  }));
}

const ACTION_LABEL: Record<string, string> = {
  "listing.approved": "Approved listing", "listing.rejected": "Sent back listing", "admin.user_suspended": "Suspended",
  "admin.user_reinstated": "Lifted suspension", "admin.refund": "Refunded", "admin.dispute_investigate": "Investigating dispute",
  "admin.dispute_refund": "Refunded dispute", "admin.dispute_reject": "Closed dispute",
};

export async function audit(db: SupabaseClient, limit = 8): Promise<AuditEntry[]> {
  const rows = await rpc<{ id: string; at: string; actor: string; action: string; entity_type: string; target: string | null; details: Record<string, unknown> }[]>(db, "admin_audit", { p_limit: limit });
  return rows.map((a) => {
    const d = a.details ?? {};
    const detail = [d.reason, d.note, d.notes].find((x) => typeof x === "string" && x) as string | undefined;
    const amount = typeof d.amount_paise === "number" ? `₹${Math.round(d.amount_paise / 100)}` : null;
    return { id: a.id, at: a.at, actor: a.actor, action: ACTION_LABEL[a.action] ?? a.action, target: [amount, a.target].filter(Boolean).join(" on ") || a.entity_type, detail: detail ?? null };
  });
}

async function commissionBps(db: SupabaseClient) {
  const { data } = await db.from("platform_config").select("value").eq("key", "commission_bps").maybeSingle();
  const n = Number(data?.value);
  return Number.isFinite(n) && n > 0 ? n : COMMISSION_BPS;
}

export async function money(db: SupabaseClient, days: number): Promise<MoneyOverview> {
  const now = Date.now();
  const since = new Date(now - days * 86_400_000);
  const [rows, payouts, people, bps] = await Promise.all([
    bookings(db, { since }),
    rpc<{ host_id: string; amount_paise: number; at: string }[]>(db, "admin_payouts", { p_since: since.toISOString() }),
    users(db),
    commissionBps(db),
  ]);
  const suspendedHosts = new Set(people.filter((u) => u.status === "suspended").map((u) => u.id));
  return { period_days: days, commission_bps: bps, ...moneyFrom(rows, payouts, { now, periodDays: days, suspendedHosts, commissionBps: bps }), razorpay: paymentsStatus() };
}

/** Send a refund the database opened to Razorpay, when this server can. */
export async function sendRefund(r: { refund_id: string; amount_paise: number; provider_payment_id: string | null }, reason: string): Promise<RefundResult["sent_via"]> {
  const cfg = paymentsConfig();
  const rzp = cfg.flow === "backend" ? razorpayFor(cfg) : null;
  if (!rzp || !r.provider_payment_id || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) return "queued";
  const sent = await issueRefund({ db: adminDb(), rzp }, { refundId: r.refund_id, paymentId: r.provider_payment_id, amount: r.amount_paise, reason });
  return !sent.sent ? "queued" : cfg.mode === "live" ? "razorpay" : "razorpay_test";
}

/** Ban or unban the sign-in itself (Supabase Auth), on top of the profile flag. Best effort without the service key. */
export async function setSignInBan(userId: string, banned: boolean) {
  if (!serverEnv.SUPABASE_SERVICE_ROLE_KEY) return false;
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, { ban_duration: banned ? "876000h" : "none" });
  if (error) console.error("[admin] sign-in ban", error.message);
  return !error;
}
