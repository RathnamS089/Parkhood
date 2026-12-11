/**
 * adminService: the admin space's only door to data, like the driver app's
 * services. NEXT_PUBLIC_APP_MODE picks the adapter:
 * - mock:   in this browser over the mock store (labelled demo data), plus the
 *           server's in-process rush engine for the live lines
 * - shared: /api/admin/* on the shared backend; every route checks the admin
 *           role on the server and RLS checks it again. Nothing here is trusted
 *           as proof of a role.
 */
import { APP_MODE } from "@shared/driver/config";
import { request } from "@/driver/services/http";
import { ServiceError } from "@/driver/services/errors";
import type {
  AdminBooking, AdminDispute, AdminOverview, AdminUser, DisputeAction, ListingSubmission, LiveView, MoneyOverview, PaymentsStatus, RefundResult,
} from "@shared/admin/types";

export interface AdminService {
  overview(): Promise<AdminOverview>;
  submissions(tab: "pending" | "reviewed"): Promise<ListingSubmission[]>;
  reviewSubmission(id: string, decision: { approve: boolean; notes?: string }): Promise<ListingSubmission>;
  disputes(tab: "open" | "closed"): Promise<AdminDispute[]>;
  actOnDispute(id: string, action: DisputeAction): Promise<AdminDispute>;
  findBooking(reference: string): Promise<AdminBooking | null>;
  manualRefund(bookingId: string, amountPaise: number, reason: string): Promise<RefundResult>;
  money(periodDays?: number): Promise<MoneyOverview>;
  users(): Promise<AdminUser[]>;
  setSuspended(userId: string, suspended: boolean, reason?: string): Promise<AdminUser>;
  live(): Promise<LiveView>;
}

/** Server-side status of the payment gateway (booleans and a key hint, never a secret). Same route in both modes. */
export async function fetchPaymentsStatus(): Promise<PaymentsStatus> {
  return local<PaymentsStatus>("/api/admin/payments-status");
}

/** GET a route of this app (not the shared backend base URL), unwrapping `{ data }`. */
export async function local<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { Accept: "application/json" }, credentials: "include", cache: "no-store" });
  } catch {
    throw new ServiceError("You seem to be offline. Check your connection and try again.", "network", 0);
  }
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
  if (!res.ok) throw new ServiceError(json?.error?.message ?? `Request failed (${res.status})`, res.status === 403 ? "forbidden" : res.status === 404 ? "not_found" : "unavailable", res.status);
  return (json?.data ?? json) as T;
}

export const sharedAdmin: AdminService = {
  overview: () => request<AdminOverview>("/admin/overview"),
  submissions: (tab) => request<ListingSubmission[]>("/admin/listings", { query: { tab } }),
  async reviewSubmission(id, decision) {
    await request(`/admin/listings/${id}/review`, { method: "POST", body: { approve: decision.approve, notes: decision.notes || null } });
    const all = await request<ListingSubmission[]>("/admin/listings", { query: { tab: "reviewed" } });
    const row = all.find((x) => x.id === id);
    if (!row) throw new ServiceError("The listing was reviewed, but couldn't be reloaded.", "unknown", 500);
    return row;
  },
  disputes: (tab) => request<AdminDispute[]>("/admin/disputes", { query: { tab } }),
  actOnDispute: (id, action) => request<AdminDispute>(`/admin/disputes/${id}`, { method: "POST", body: action }),
  findBooking: (reference) => request<AdminBooking | null>("/admin/bookings", { query: { reference } }),
  manualRefund: (bookingId, amount_paise, reason) => request<RefundResult>("/admin/refunds", { method: "POST", body: { booking_id: bookingId, amount_paise, reason } }),
  money: (periodDays = 30) => request<MoneyOverview>("/admin/money", { query: { days: periodDays } }),
  users: () => request<AdminUser[]>("/admin/users"),
  setSuspended: (userId, suspended, reason) => request<AdminUser>(`/admin/users/${userId}/suspension`, { method: "POST", body: { suspended, reason: reason ?? null } }),
  live: () => request<LiveView>("/admin/live"),
};

let mockAdapter: Promise<AdminService> | null = null;

/** The mock adapter loads on first use, so shared builds don't carry the demo data into the admin pages' first paint. */
function mock(): Promise<AdminService> {
  mockAdapter ??= import("./mock").then((m) => m.mockAdmin);
  return mockAdapter;
}

const lazy = <K extends keyof AdminService>(k: K) =>
  (async (...args: Parameters<AdminService[K]>) => ((await mock())[k] as (...a: Parameters<AdminService[K]>) => ReturnType<AdminService[K]>)(...args)) as AdminService[K];

export const adminService: AdminService = APP_MODE === "shared"
  ? sharedAdmin
  : {
      overview: lazy("overview"), submissions: lazy("submissions"), reviewSubmission: lazy("reviewSubmission"), disputes: lazy("disputes"),
      actOnDispute: lazy("actOnDispute"), findBooking: lazy("findBooking"), manualRefund: lazy("manualRefund"), money: lazy("money"),
      users: lazy("users"), setSuspended: lazy("setSuspended"), live: lazy("live"),
    };
