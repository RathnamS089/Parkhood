import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { z } from "zod";
import type {
  OwnerAvailability, OwnerNotice, OwnerNoticeKind, OwnerPreferences, OwnerProfile, OwnerVerification, OwnerWorkspace,
} from "@shared/owner/types";
import { OWNER_WEEKDAYS } from "@shared/owner/types";
import { cashEntries } from "@shared/owner/domain";
import { expireRequests, ownerBookings, OwnerFlowError, type OwnerDeps } from "./flow";
import { checkWeek, type Row } from "./listing-map";
import { availabilitySchema, dbFail, loadOwnerListings } from "./listings";

/**
 * The owner's profile, settings and notifications in shared mode, and the
 * whole workspace the /host screens load. Reads and writes go
 * through a client acting as the owner (RLS: their own rows only).
 */

const defaultAvailability = (): OwnerAvailability => ({
  week: OWNER_WEEKDAYS.map((day, i) => ({ day, enabled: i < 5, opens: "09:00", closes: "18:00", overnight: false })),
  blocks: [], vacation: false, bufferMinutes: 15, noticeMinutes: 30,
});

const VERIFICATION: Record<string, OwnerVerification> = { pending: "pending", approved: "approved", rejected: "rejected" };

async function profileRows(sb: SupabaseClient, userId: string) {
  const [profile, host, prefs] = await Promise.all([
    sb.from("profiles").select("full_name, phone, theme, host_onboarded_at").eq("id", userId).maybeSingle(),
    sb.from("hosts").select("*").eq("user_id", userId).maybeSingle(),
    sb.from("notification_preferences").select("email_enabled, push_enabled").eq("user_id", userId).maybeSingle(),
  ]);
  if (!host.data) throw new OwnerFlowError("This account isn't set up to host yet.", 403, "forbidden");
  return { profile: (profile.data ?? {}) as Row, host: host.data as Row, prefs: prefs.data as Row | null };
}

export function toOwnerProfile(user: Pick<User, "id" | "email">, r: { profile: Row; host: Row; prefs: Row | null }): OwnerProfile {
  const onboarded = Boolean(r.profile.host_onboarded_at);
  const parsed = availabilitySchema.safeParse(r.host.default_availability);
  const availability = parsed.success ? { ...parsed.data, blocks: [], vacation: Boolean(r.host.vacation_mode) } : { ...defaultAvailability(), vacation: Boolean(r.host.vacation_mode) };
  return {
    id: user.id, role: "owner", name: r.profile.full_name ?? "", email: user.email ?? "", phone: r.profile.phone ?? "",
    bio: r.host.bio ?? "", property: r.host.property_note ?? "", permission: Boolean(r.host.permission_confirmed), onboarded,
    // ParkFee approves spaces one by one; the profile shows as in review once it has been sent.
    verification: VERIFICATION[r.host.verification_status] ?? (onboarded ? "pending" : "unsubmitted"),
    preferences: {
      theme: (["light", "dark", "system"].includes(r.profile.theme) ? r.profile.theme : "system") as OwnerPreferences["theme"],
      hourlyPaise: r.host.default_hourly_paise ?? 5000, availability, autoApprove: Boolean(r.host.auto_accept),
      email: r.prefs?.email_enabled ?? true, push: r.prefs?.push_enabled ?? false,
    },
  };
}

export async function loadOwnerProfile(sb: SupabaseClient, user: Pick<User, "id" | "email">) {
  return toOwnerProfile(user, await profileRows(sb, user.id));
}

export const profileSchema = z.object({
  name: z.string().trim().max(120),
  phone: z.string().trim().max(24),
  bio: z.string().trim().max(500).default(""),
  property: z.string().trim().max(300).default(""),
  permission: z.boolean(),
  submit: z.boolean().optional(),
});

/** Saves the owner's details; `submit` (onboarding) needs name, phone, property and the permission confirmation. */
export async function updateOwnerProfile(sb: SupabaseClient, user: Pick<User, "id" | "email">, input: z.infer<typeof profileSchema>) {
  const phone = input.phone.replace(/[\s-]/g, "");
  if (phone && !/^\+?[0-9]{10,15}$/.test(phone)) throw new OwnerFlowError("Enter a phone number of 10 to 15 digits.", 422, "validation");
  if (input.submit && (!input.name || !phone || !input.property || !input.permission)) {
    throw new OwnerFlowError("Add your name, phone and property, then confirm your permission.", 422, "validation");
  }
  const { profile } = await profileRows(sb, user.id);
  const { error: e1 } = await sb.from("profiles").update({
    ...(input.name ? { full_name: input.name } : {}), phone: phone || null,
    ...(input.submit && !profile.host_onboarded_at ? { host_onboarded_at: new Date().toISOString() } : {}),
  }).eq("id", user.id);
  if (e1) throw dbFail(e1);
  const { error: e2 } = await sb.from("hosts").update({ bio: input.bio || null, property_note: input.property || null, permission_confirmed: input.permission }).eq("user_id", user.id);
  if (e2) throw dbFail(e2);
  return loadOwnerProfile(sb, user);
}

export const settingsSchema = z.object({
  theme: z.enum(["light", "dark", "system"]),
  hourlyPaise: z.number().int(),
  availability: availabilitySchema,
  autoApprove: z.boolean(),
  email: z.boolean(),
  push: z.boolean(),
});

/** Theme, defaults for new spaces, automatic approval and how to be told. */
export async function updateOwnerSettings(sb: SupabaseClient, user: Pick<User, "id" | "email">, input: z.infer<typeof settingsSchema>) {
  checkWeek(input.availability.week);
  if (input.hourlyPaise < 500 || input.hourlyPaise > 100_000) throw new OwnerFlowError("Set a default hourly price between ₹5 and ₹1,000.", 422, "validation");
  const { bufferMinutes, noticeMinutes, week } = input.availability;
  if (bufferMinutes > 240) throw new OwnerFlowError("Set a gap between bookings from 0 to 240 minutes.", 422, "validation");
  const results = await Promise.all([
    sb.from("profiles").update({ theme: input.theme }).eq("id", user.id),
    sb.from("hosts").update({
      default_hourly_paise: input.hourlyPaise, auto_accept: input.autoApprove, vacation_mode: input.availability.vacation,
      default_availability: { week, blocks: [], vacation: false, bufferMinutes, noticeMinutes },
    }).eq("user_id", user.id),
    sb.from("notification_preferences").upsert({ user_id: user.id, email_enabled: input.email, push_enabled: input.push }),
  ]);
  const failed = results.find((r) => r.error)?.error;
  if (failed) throw dbFail(failed);
  return (await loadOwnerProfile(sb, user)).preferences;
}

/* ------------------------------ notifications ------------------------------ */

function noticeKind(kind: string, title: string): OwnerNoticeKind {
  // Cash on arrival: "collect ₹X cash" and cash updates. Old payment and payout notices read as cash too.
  if (kind === "cash" || kind === "payment" || kind === "payout") return "cash";
  if (kind === "listing_review") return "verification";
  if (kind === "review") return "review";
  if (kind === "message") return "message";
  if (/checked in|arriv/i.test(title)) return "arrival";
  if (/checked out|left/i.test(title)) return "ending";
  if (/cancel|withdrawn|expired|declined/i.test(title)) return "cancellation";
  if (/request/i.test(title)) return "approval";
  if (/booking/i.test(title)) return "new_booking";
  return "message";
}

function noticeHref(row: Row): string | undefined {
  if (row.booking_id) return `/host/bookings/${row.booking_id}`;
  const listing = typeof row.link === "string" ? row.link.match(/^\/host\/listings\/([0-9a-f-]{36})/) : null;
  if (listing) return `/host/parking/${listing[1]}`;
  if (row.kind === "payout" || row.kind === "cash") return "/host/revenue";
  return undefined;
}

export function toOwnerNotice(row: Row): OwnerNotice {
  return {
    id: row.id, kind: noticeKind(String(row.kind), String(row.title)), title: row.title, description: row.body,
    at: row.created_at, read: Boolean(row.read_at), ...(noticeHref(row) ? { href: noticeHref(row) } : {}),
  };
}

/** Notifications about hosting: the driver ones of the same account stay on the driver side. */
const OWNER_SIDE = "link.like./host*,kind.in.(payout,listing_review,review)";

export async function loadOwnerNotices(sb: SupabaseClient, userId: string, limit = 50): Promise<OwnerNotice[]> {
  const { data, error } = await sb.from("notifications").select("id, kind, title, body, link, booking_id, read_at, created_at")
    .eq("user_id", userId).or(OWNER_SIDE)
    .order("created_at", { ascending: false }).limit(limit);
  if (error) throw dbFail(error);
  return (data ?? []).map(toOwnerNotice);
}

export async function markOwnerNoticesRead(sb: SupabaseClient, userId: string, id?: string) {
  let q = sb.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null);
  q = id ? q.eq("id", id) : q.or(OWNER_SIDE);
  const { error } = await q;
  if (error) throw dbFail(error);
}

/* -------------------------------- workspace -------------------------------- */

/** Everything the host workspace shows after sign-in. Requests that ran out are expired first. The cash ledger comes from the bookings. */
export async function ownerWorkspace(ctx: OwnerDeps & { hostId: string; supabase: SupabaseClient; user: Pick<User, "id" | "email"> }): Promise<OwnerWorkspace> {
  await expireRequests(ctx, { hostId: ctx.hostId });
  const [owner, listings, bookings, notifications] = await Promise.all([
    loadOwnerProfile(ctx.supabase, ctx.user),
    loadOwnerListings(ctx.supabase, ctx.hostId),
    ownerBookings(ctx.db, ctx.hostId),
    loadOwnerNotices(ctx.supabase, ctx.hostId),
  ]);
  return { owner, listings, bookings, entries: cashEntries(bookings), notifications };
}
