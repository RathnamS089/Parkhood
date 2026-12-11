/**
 * MOCK admin adapter (NEXT_PUBLIC_APP_MODE=mock). Works over the driver app's
 * mock store in this browser, so what an admin does shows up for the demo
 * driver: a refund lands on their booking with a notification, a suspension
 * stops their sign-in, a suspended host's spaces leave search. Listing
 * submissions, other drivers' bookings and payouts are invented history,
 * seeded once and labelled as demo data in the UI. The live lines come from
 * the server's in-process rush engine (/api/rush/overview).
 */
import { RULES } from "@shared/driver/config";
import { addDays, fromIST, istParts } from "@shared/driver/lib/time";
import type { IssueReport, PaymentStatus } from "@shared/driver/types";
import { ServiceError } from "@/driver/services/errors";
import { findListing } from "@/driver/services/mock/engine";
import { MOCK_LISTINGS } from "@shared/mock/fixtures";
import { hashUnit, latency, mutate, notify, sweep, uuid, type MockAdminState, type MockBooking, type MockState } from "@/driver/services/mock/store";
import { COMMISSION_BPS, DISPUTE_CATEGORY, moneyFrom, refundedStatus } from "@shared/admin/lib";
import { fetchPaymentsStatus, local, type AdminService } from "./service";
import type { AdminBooking, AdminDispute, AdminUser, AppRole, ListingSubmission, LiveLine, RefundResult } from "@shared/admin/types";

const DAY = 86_400_000;

/* ------------------------------------------------------------------ seed -- */

const DRIVERS = ["Rohan K.", "Sneha P.", "Imran S.", "Ananya R.", "Vikram N.", "Pooja M.", "Kiran B.", "Nisha T.", "Aditya G.", "Fatima Z."];
const driverId = (i: number) => `22222222-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`;
const hostId = (n: number) => `00000000-0000-4000-a000-0000000001${String(n).padStart(2, "0")}`;

function fees(hourly: number, hours: number) {
  const parking = hourly * hours;
  const platform = Math.max(Math.round((parking * RULES.platformFeeBps) / 10_000), RULES.platformFeeMinPaise);
  const tax = Math.round((platform * RULES.gstBps) / 10_000);
  return { parking, platform, tax, total: parking + platform + tax };
}

/** Other drivers' bookings over the last two weeks (and a few upcoming), deterministic per day. */
function seedLedger(now: number): AdminBooking[] {
  const today = istParts(now).date;
  const out: AdminBooking[] = [];
  for (let i = 0; i < 30; i++) {
    const l = MOCK_LISTINGS[(i * 5 + 3) % MOCK_LISTINGS.length];
    const daysAgo = i >= 27 ? -1 : 13 - Math.floor((i * 14) / 27);
    const date = addDays(today, -daysAgo);
    const startH = 8 + ((i * 3) % 11);
    const hours = 1 + (i % 4);
    const starts = fromIST(date, `${String(startH).padStart(2, "0")}:00`).getTime();
    const ends = starts + hours * 3_600_000;
    const f = fees(l.hourly_paise, hours);
    const upcoming = starts > now;
    const cancelled = !upcoming && i % 11 === 5;
    const noShow = !upcoming && !cancelled && i % 13 === 7;
    const status = upcoming ? "confirmed" : cancelled ? "cancelled" : noShow ? "no_show" : "completed";
    const refunded = cancelled ? f.total : 0;
    const d = i % DRIVERS.length;
    out.push({
      id: `33333333-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`,
      reference: `PF-${(0x4a3c + i * 977).toString(36).toUpperCase().slice(-4)}${10 + ((i * 7) % 89)}`,
      listing_id: l.id, listing_title: l.title, host_id: l.owner.id, host_name: l.owner.first_name,
      driver_id: driverId(d), driver_name: DRIVERS[d],
      starts_at: new Date(starts).toISOString(), ends_at: new Date(ends).toISOString(), status,
      parking_fee_paise: f.parking, platform_fee_paise: f.platform, tax_paise: f.tax, total_paise: f.total,
      refunded_paise: refunded, refundable_paise: f.total - refunded,
      payment: { provider: "mock", payment_id: `mock_pay_${Math.floor(hashUnit(`pay${i}`) * 1e8).toString(36)}`, test_mode: true, status: refundedStatus(refunded, f.total) },
      hold_expires_at: null, created_at: new Date(starts - DAY - (i % 5) * 3_600_000).toISOString(), source: "seed",
    });
  }
  // Three of today's bookings around the seed time, so the live view has people parked and arriving.
  const quarter = 15 * 60_000;
  const base = Math.floor(now / quarter) * quarter;
  [[-75, 3], [45, 2], [190, 4]].forEach(([offsetMin, hours], k) => {
    const i = 30 + k;
    const l = MOCK_LISTINGS[(k * 4 + 1) % MOCK_LISTINGS.length];
    const starts = base + offsetMin * 60_000;
    const f = fees(l.hourly_paise, hours);
    const d = (k * 4 + 2) % DRIVERS.length;
    out.push({
      id: `33333333-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`,
      reference: `PF-${(0x4a3c + i * 977).toString(36).toUpperCase().slice(-4)}${10 + ((i * 7) % 89)}`,
      listing_id: l.id, listing_title: l.title, host_id: l.owner.id, host_name: l.owner.first_name,
      driver_id: driverId(d), driver_name: DRIVERS[d],
      starts_at: new Date(starts).toISOString(), ends_at: new Date(starts + hours * 3_600_000).toISOString(), status: "confirmed",
      parking_fee_paise: f.parking, platform_fee_paise: f.platform, tax_paise: f.tax, total_paise: f.total,
      refunded_paise: 0, refundable_paise: f.total,
      payment: { provider: "mock", payment_id: `mock_pay_${Math.floor(hashUnit(`pay${i}`) * 1e8).toString(36)}`, test_mode: true, status: "captured" },
      hold_expires_at: null, created_at: new Date(starts - (6 + k * 5) * 3_600_000).toISOString(), source: "seed",
    });
  });
  return out;
}

/** A seeded booking's status right now (seeded statuses would go stale as the demo clock moves on). */
function ledgerNow(b: AdminBooking, now: number): AdminBooking {
  if (b.status !== "confirmed" && b.status !== "active") return b;
  if (Date.parse(b.ends_at) <= now) return { ...b, status: "completed" };
  if (Date.parse(b.starts_at) <= now) return { ...b, status: "active" };
  return b;
}

const SUBMISSION_PHOTOS = (n: number, area: string) => [
  { url: `/demo/places/l${n}-street.jpg`, alt: `Street view near the space, ${area}` },
  { url: `/demo/places/l${n}-entrance.jpg`, alt: `The entrance with the pin on the bay, ${area}` },
  { url: `/demo/places/l${n}-area.jpg`, alt: `Area view, ${area}` },
];

function seedSubmissions(now: number): ListingSubmission[] {
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const base = { notes: null, reviewed_at: null, reviewed_by: null, is_demo: true, status: "pending" as const };
  const ok = (label: string) => ({ label, ok: true });
  const no = (label: string) => ({ label, ok: false });
  return [
    {
      ...base, id: "44444444-0000-4000-8000-000000000001", title: "Covered driveway behind the bakery", area: "JP Nagar 3rd Phase",
      address: "No. 42, 9th Cross, 3rd Phase, JP Nagar, Bengaluru 560078 (demo address)", lat: 12.9102, lng: 77.5864,
      host: { id: hostId(1), name: "Meena R.", joined_at: at(24 * 9), live_listings: 0 }, submitted_at: at(26),
      hourly_paise: 3500, bays: 1, vehicle_types: ["hatchback", "sedan", "suv"], photos: SUBMISSION_PHOTOS(2, "JP Nagar"),
      documents: [{ name: "Sale deed, page 1.pdf", kind: "ownership" }, { name: "Electricity bill, Nov 2026.pdf", kind: "utility_bill" }],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), ok("Ownership proof"), ok("Price in the area's range (₹20–₹80/h)")],
    },
    {
      ...base, id: "44444444-0000-4000-8000-000000000002", title: "Basement bay B-12, Sobha Daffodil", area: "HSR Layout Sector 4",
      address: "Bay B-12, Sobha Daffodil, 27th Main, Sector 4, HSR Layout, Bengaluru 560102 (demo address)", lat: 12.9117, lng: 77.6474,
      host: { id: hostId(2), name: "Arvind S.", joined_at: at(24 * 3), live_listings: 0 }, submitted_at: at(20),
      hourly_paise: 6000, bays: 1, vehicle_types: ["hatchback", "sedan"], photos: SUBMISSION_PHOTOS(8, "HSR Layout"),
      documents: [{ name: "Rental agreement.pdf", kind: "ownership" }],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), no("Apartment listing without the society's NOC"), ok("Price in the area's range (₹20–₹80/h)")],
    },
    {
      ...base, id: "44444444-0000-4000-8000-000000000003", title: "Two-wheeler corner by the temple", area: "Basavanagudi",
      address: "No. 7, Bull Temple Road, Basavanagudi, Bengaluru 560004 (demo address)", lat: 12.9431, lng: 77.5689,
      host: { id: hostId(3), name: "Govind H.", joined_at: at(24 * 40), live_listings: 1 }, submitted_at: at(9),
      hourly_paise: 1500, bays: 3, vehicle_types: ["two_wheeler"], photos: SUBMISSION_PHOTOS(7, "Basavanagudi"),
      documents: [{ name: "Khata certificate.pdf", kind: "ownership" }, { name: "Aadhaar (last 4: 7731).pdf", kind: "id_proof" }],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), ok("Ownership proof"), ok("Price in the area's range (₹10–₹30/h for two-wheelers)")],
    },
    {
      ...base, id: "44444444-0000-4000-8000-000000000004", title: "Gated plot near Forum Mall", area: "Koramangala 7th Block",
      address: "Site 18, 80 Feet Road, 7th Block, Koramangala, Bengaluru 560095 (demo address)", lat: 12.9352, lng: 77.6146,
      host: { id: hostId(4), name: "Sunita P.", joined_at: at(24 * 2), live_listings: 0 }, submitted_at: at(4),
      hourly_paise: 14000, bays: 4, vehicle_types: ["hatchback", "sedan", "suv"], photos: SUBMISSION_PHOTOS(5, "Koramangala"),
      documents: [],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), no("No ownership or rent proof uploaded"), no("₹140/h is far above the area's range (₹30–₹90/h)")],
    },
    {
      ...base, id: "44444444-0000-4000-8000-000000000005", title: "Stilt parking, office hours only", area: "Indiranagar 2nd Stage",
      address: "No. 615, 12th Main, HAL 2nd Stage, Indiranagar, Bengaluru 560038 (demo address)", lat: 12.9719, lng: 77.6412,
      host: { id: hostId(5), name: "Rahul D.", joined_at: at(24 * 15), live_listings: 0 }, submitted_at: at(1.5),
      hourly_paise: 5000, bays: 2, vehicle_types: ["hatchback", "sedan", "suv", "two_wheeler"], photos: SUBMISSION_PHOTOS(6, "Indiranagar"),
      documents: [{ name: "Property tax receipt 2026.pdf", kind: "ownership" }, { name: "Society NOC.pdf", kind: "society_noc" }],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), ok("Ownership proof and society NOC"), ok("Price in the area's range (₹30–₹90/h)")],
    },
    {
      ...base, id: "44444444-0000-4000-8000-000000000006", title: "Open driveway, 5th Cross", area: "Jayanagar 3rd Block",
      address: "No. 31, 5th Cross, 3rd Block, Jayanagar, Bengaluru 560011 (demo address)", lat: 12.9304, lng: 77.5838,
      host: { id: hostId(6), name: "Lalitha V.", joined_at: at(24 * 30), live_listings: 1 }, submitted_at: at(24 * 3),
      hourly_paise: 3000, bays: 1, vehicle_types: ["hatchback", "sedan"], photos: SUBMISSION_PHOTOS(3, "Jayanagar"),
      documents: [{ name: "Sale deed.pdf", kind: "ownership" }],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), ok("Ownership proof"), ok("Price in the area's range (₹20–₹80/h)")],
      status: "approved", notes: "Photos and deed match the pin.", reviewed_at: at(24 * 2.5), reviewed_by: "Asha (ParkFee ops)",
    },
    {
      ...base, id: "44444444-0000-4000-8000-000000000007", title: "Shared lane behind the PG", area: "Whitefield",
      address: "Lane off ITPL Main Road, Whitefield, Bengaluru 560066 (demo address)", lat: 12.9851, lng: 77.7365,
      host: { id: hostId(7), name: "Prakash M.", joined_at: at(24 * 6), live_listings: 0 }, submitted_at: at(24 * 4),
      hourly_paise: 2500, bays: 2, vehicle_types: ["hatchback"], photos: SUBMISSION_PHOTOS(11, "Whitefield"),
      documents: [{ name: "Photo of a gate.jpg", kind: "other" }],
      checks: [ok("Pin inside the service area"), ok("3 photos, entrance included"), no("No ownership or rent proof uploaded"), ok("Price in the area's range (₹20–₹60/h)")],
      status: "rejected", notes: "A shared public lane can't be rented out. Asked the host for proof the space is theirs.", reviewed_at: at(24 * 3.5), reviewed_by: "Asha (ParkFee ops)",
    },
  ];
}

function seedPayouts(ledger: AdminBooking[], now: number) {
  // Last Monday's manual payout run: earnings from bookings that ended more than 8 days ago.
  const cutoff = now - 8 * DAY;
  const at = new Date(now - 7 * DAY).toISOString();
  const byHost = new Map<string, number>();
  for (const b of ledger) {
    if (!["completed", "no_show"].includes(b.status) || Date.parse(b.ends_at) > cutoff) continue;
    const net = b.parking_fee_paise - Math.round((b.parking_fee_paise * COMMISSION_BPS) / 10_000);
    byHost.set(b.host_id, (byHost.get(b.host_id) ?? 0) + net);
  }
  return [...byHost].map(([host_id, amount_paise], i) => ({ id: `55555555-0000-4000-8000-0000000000${String(i + 1).padStart(2, "0")}`, host_id, amount_paise, at }));
}

function ensureAdmin(s: MockState, now = Date.now()): MockAdminState {
  if (s.admin) return s.admin;
  const ledger = seedLedger(now);
  const done = ledger.filter((b) => b.status === "completed");
  const demo = s.bookings.find((b) => b.reference === "PF-DEMO11");
  if (demo && !s.issues.some((x) => x.booking_id === demo.id)) {
    s.issues.push({ id: "66666666-0000-4000-8000-000000000001", booking_id: demo.id, category: "space_taken", message: "Another car was in the bay when I arrived, so I parked on the street for 20 minutes until the host moved it.", created_at: new Date(Date.parse(demo.ends_at) + 3_600_000).toISOString() });
  }
  s.admin = {
    seeded_at: new Date(now).toISOString(),
    submissions: seedSubmissions(now),
    ledger,
    disputes: {},
    issues: [
      { id: "66666666-0000-4000-8000-000000000002", booking_id: done[3].id, category: "access", message: "Gate was padlocked when I arrived at 7 PM. I waited 25 minutes and the host didn't pick up, so I left.", created_at: new Date(Date.parse(done[3].starts_at) + 1_800_000).toISOString(), raised_by: done[3].driver_name },
      { id: "66666666-0000-4000-8000-000000000003", booking_id: done[8].id, category: "payment", message: "My bank shows two debits for this booking. Please check and refund the extra one.", created_at: new Date(Date.parse(done[8].ends_at) + 5_400_000).toISOString(), raised_by: done[8].driver_name },
    ],
    suspensions: {},
    payouts: seedPayouts(ledger, now),
    audit: [
      { id: uuid(), at: new Date(now - 2.5 * DAY).toISOString(), actor: "Asha (ParkFee ops)", action: "Approved listing", target: "Open driveway, 5th Cross", detail: "Photos and deed match the pin." },
      { id: uuid(), at: new Date(now - 3.5 * DAY).toISOString(), actor: "Asha (ParkFee ops)", action: "Rejected listing", target: "Shared lane behind the PG", detail: "A shared public lane can't be rented out." },
      { id: uuid(), at: new Date(now - 7 * DAY).toISOString(), actor: "Asha (ParkFee ops)", action: "Payout run (manual)", target: "All hosts", detail: "Earnings from bookings that ended before last Sunday." },
    ],
  };
  return s.admin;
}

/* ------------------------------------------------------------ helpers -- */

function requireAdmin(s: MockState) {
  const acc = s.accounts.find((a) => a.user.id === s.sessionUserId);
  if (!acc) throw new ServiceError("Please sign in again.", "unauthenticated", 401);
  if (!acc.user.roles?.includes("admin")) throw new ServiceError("Only ParkFee admins can open this.", "forbidden", 403);
  return acc.user.full_name ?? acc.user.email;
}

/** Load the store as the signed-in admin, with the admin data seeded and time moved on. */
function withAdmin<T>(fn: (s: MockState, a: MockAdminState, actor: string, now: number) => T): T {
  return mutate((s) => {
    const actor = requireAdmin(s);
    const now = Date.now();
    sweep(s, now);
    // Callers get copies, never live store objects (a later change mustn't rewrite what a screen already holds).
    return structuredClone(fn(s, ensureAdmin(s, now), actor, now));
  });
}

function audit(a: MockAdminState, actor: string, action: string, target: string, detail: string | null = null) {
  a.audit.unshift({ id: uuid(), at: new Date().toISOString(), actor, action, target, detail });
  a.audit.length = Math.min(a.audit.length, 200);
}

const PAID_STATUSES: PaymentStatus[] = ["captured", "refunded", "partially_refunded", "refund_pending"];

function fromMock(s: MockState, b: MockBooking): AdminBooking {
  const l = findListing(b.listing_id);
  const driver = s.accounts.find((a) => a.user.id === b.driver_id)?.user;
  const ext = b.extensions.reduce((n, e) => n + e.amount_paise, 0);
  const total = b.total_paise + ext;
  const refunded = b.refund_paise ?? 0;
  const paid = PAID_STATUSES.includes(b.payment_status);
  return {
    id: b.id, reference: b.reference, listing_id: b.listing_id, listing_title: l?.title ?? "Removed listing", host_id: l?.owner.id ?? "", host_name: l?.owner.first_name ?? "Host",
    driver_id: b.driver_id, driver_name: driver?.full_name ?? "Driver", starts_at: b.starts_at, ends_at: b.ends_at, status: b.status,
    parking_fee_paise: b.parking_fee_paise + ext, platform_fee_paise: b.platform_fee_paise, tax_paise: b.tax_paise, total_paise: total,
    refunded_paise: refunded, refundable_paise: paid ? Math.max(0, total - (b.cashback_used_paise ?? 0) - refunded) : 0,
    payment: paid ? { provider: b.payment?.provider ?? "mock", payment_id: b.payment?.payment_id ?? null, test_mode: b.payment?.test_mode ?? true, status: b.payment_status } : null,
    hold_expires_at: b.hold_expires_at, created_at: b.created_at, source: "app",
  };
}

function allBookings(s: MockState, a: MockAdminState, now = Date.now()) {
  return [...s.bookings.map((b) => fromMock(s, b)), ...a.ledger.map((b) => ledgerNow(b, now))];
}

function bookingById(s: MockState, a: MockAdminState, id: string) {
  const b = s.bookings.find((x) => x.id === id);
  if (b) return fromMock(s, b);
  return a.ledger.find((x) => x.id === id) ?? null;
}

type AnyIssue = IssueReport & { id: string; created_at: string; raised_by?: string };

function toDispute(s: MockState, a: MockAdminState, issue: AnyIssue): AdminDispute | null {
  const booking = bookingById(s, a, issue.booking_id);
  if (!booking) return null;
  const d = a.disputes[issue.id];
  return {
    id: issue.id, booking, category: DISPUTE_CATEGORY[issue.category] ?? issue.category, message: issue.message,
    raised_by: issue.raised_by ?? booking.driver_name, raised_at: issue.created_at,
    status: d?.status ?? "open", resolution: d?.resolution ?? null, refund_paise: d?.refund_paise ?? null, resolved_at: d?.resolved_at ?? null,
  };
}

const allIssues = (s: MockState, a: MockAdminState): AnyIssue[] => [...s.issues, ...a.issues];

function money(s: MockState, a: MockAdminState, now: number, periodDays: number) {
  const suspendedHosts = new Set(Object.keys(a.suspensions));
  return moneyFrom(allBookings(s, a, now), a.payouts, { now, periodDays, suspendedHosts });
}

/** Refund part of a paid booking: Razorpay test payments are refunded for real (test mode) first. */
async function refund(bookingId: string, amount: number, reason: string, actorTitle: string): Promise<RefundResult> {
  if (!Number.isInteger(amount) || amount < 100) throw new ServiceError("Refund at least ₹1.", "validation", 422);
  const pre = withAdmin((s, a) => bookingById(s, a, bookingId));
  if (!pre) throw new ServiceError("Booking not found.", "not_found", 404);
  if (!pre.payment) throw new ServiceError("This booking wasn't paid, so there's nothing to refund.", "conflict", 409);
  if (amount > pre.refundable_paise) throw new ServiceError(`At most ₹${(pre.refundable_paise / 100).toFixed(0)} can still be refunded on this booking.`, "validation", 422);
  let sentVia: RefundResult["sent_via"] = "mock";
  if (pre.source === "app" && pre.payment.provider === "razorpay" && pre.payment.payment_id) {
    const res = await fetch("/api/payments/demo/refunds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payment_id: pre.payment.payment_id, amount_paise: amount, reason: "admin_refund" }) });
    const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (!res.ok) throw new ServiceError(json?.error?.message ?? "Razorpay didn't accept the refund. Try again.", "unavailable", res.status);
    sentVia = "razorpay_test";
  }
  return withAdmin((s, a, actor) => {
    const rupees = `₹${(amount / 100).toFixed(0)}`;
    const own = s.bookings.find((x) => x.id === bookingId);
    if (own) {
      own.refund_paise = (own.refund_paise ?? 0) + amount;
      const total = own.total_paise + own.extensions.reduce((n, e) => n + e.amount_paise, 0);
      own.payment_status = refundedStatus(own.refund_paise, total) as PaymentStatus;
      notify(s, own.driver_id, {
        kind: "payment", title: "Refund from ParkFee support",
        body: `${rupees} refunded for booking ${own.reference} (${sentVia === "razorpay_test" ? "Razorpay test refund, no real money" : "mock, no money moved"}). ${reason}`,
        href: `/bookings/${own.id}`,
      });
    } else {
      const led = a.ledger.find((x) => x.id === bookingId)!;
      led.refunded_paise += amount;
      led.refundable_paise = Math.max(0, led.total_paise - led.refunded_paise);
      if (led.payment) led.payment.status = refundedStatus(led.refunded_paise, led.total_paise);
    }
    audit(a, actor, actorTitle, `${pre.reference} · ${pre.driver_name}`, `${rupees}: ${reason}`);
    return { booking: bookingById(s, a, bookingId)!, refund_paise: amount, sent_via: sentVia };
  });
}

/* ----------------------------------------------------------- adapter -- */

export const mockAdmin: AdminService = {
  async overview() {
    await latency(260);
    const [payments, lines] = await Promise.all([fetchPaymentsStatus(), liveLines()]);
    return withAdmin((s, a, _actor, now) => {
      const open = allIssues(s, a).filter((i) => !["resolved", "rejected"].includes(a.disputes[i.id]?.status ?? "open")).length;
      const live = liveBookings(s, a, now);
      return {
        pending_listings: a.submissions.filter((x) => x.status === "pending").length,
        open_disputes: open,
        suspended_users: Object.keys(a.suspensions).length,
        users: usersOf(s, a).length,
        // Holds in the server's lines include other browsers' drivers; this browser's own holds are among them.
        live: { holds: Math.max(live.holds.length, lines.reduce((n, l) => n + l.holding, 0)), waiting: lines.reduce((n, l) => n + l.waiting, 0), parked: live.parked.length, upcoming: live.upcoming.length },
        money: money(s, a, now, 30).totals,
        razorpay: payments,
        recent: a.audit.slice(0, 6),
      };
    });
  },

  async submissions(tab) {
    await latency(240);
    return withAdmin((_s, a) => {
      const rows = a.submissions.filter((x) => (tab === "pending" ? x.status === "pending" : x.status !== "pending"));
      return tab === "pending" ? rows.sort((x, y) => x.submitted_at.localeCompare(y.submitted_at)) : rows.sort((x, y) => (y.reviewed_at ?? "").localeCompare(x.reviewed_at ?? ""));
    });
  },

  async reviewSubmission(id, { approve, notes }) {
    await latency(380);
    const why = notes?.trim() ?? "";
    if (!approve && why.length < 5) throw new ServiceError("Tell the host why, so they can fix it (at least a few words).", "validation", 422);
    return withAdmin((_s, a, actor, now) => {
      const sub = a.submissions.find((x) => x.id === id);
      if (!sub) throw new ServiceError("Listing not found.", "not_found", 404);
      if (sub.status !== "pending") throw new ServiceError("Someone already reviewed this listing.", "conflict", 409);
      sub.status = approve ? "approved" : "rejected";
      sub.notes = why || null;
      sub.reviewed_at = new Date(now).toISOString();
      sub.reviewed_by = actor;
      if (approve) sub.host.live_listings += 1;
      audit(a, actor, approve ? "Approved listing" : "Rejected listing", sub.title, why || null);
      return sub;
    });
  },

  async disputes(tab) {
    await latency(240);
    return withAdmin((s, a) => {
      const rows = allIssues(s, a).map((i) => toDispute(s, a, i)).filter((d): d is AdminDispute => Boolean(d));
      const closed = (d: AdminDispute) => d.status === "resolved" || d.status === "rejected";
      return rows.filter((d) => (tab === "open" ? !closed(d) : closed(d))).sort((x, y) => (tab === "open" ? x.raised_at.localeCompare(y.raised_at) : (y.resolved_at ?? "").localeCompare(x.resolved_at ?? "")));
    });
  },

  async actOnDispute(id, act) {
    await latency(300);
    const issue = withAdmin((s, a) => allIssues(s, a).find((i) => i.id === id) ?? null);
    if (!issue) throw new ServiceError("Dispute not found.", "not_found", 404);
    const current = withAdmin((_s, a) => a.disputes[id]?.status ?? "open");
    if (current === "resolved" || current === "rejected") throw new ServiceError("This dispute is already closed.", "conflict", 409);
    const note = (act.note ?? "").trim();
    if (act.action !== "investigate" && note.length < 5) throw new ServiceError("Add a short note for the driver (at least a few words).", "validation", 422);
    if (act.action === "refund") await refund(issue.booking_id, act.amount_paise, note, "Refunded dispute");
    return withAdmin((s, a, actor, now) => {
      const at = new Date(now).toISOString();
      a.disputes[id] = act.action === "investigate"
        ? { status: "investigating", resolution: note || null, refund_paise: null, resolved_at: null }
        : { status: act.action === "refund" ? "resolved" : "rejected", resolution: note, refund_paise: act.action === "refund" ? act.amount_paise : null, resolved_at: at };
      const d = toDispute(s, a, issue)!;
      if (act.action === "investigate") audit(a, actor, "Started investigating", `${d.booking.reference} · ${d.category}`, note || null);
      if (act.action === "reject") {
        audit(a, actor, "Closed dispute without refund", `${d.booking.reference} · ${d.category}`, note);
        if (d.booking.source === "app") notify(s, d.booking.driver_id, { kind: "system", title: "We looked into your report", body: `Booking ${d.booking.reference}: ${note}`, href: `/bookings/${d.booking.id}` });
      }
      return d;
    });
  },

  async findBooking(reference) {
    await latency(200);
    const ref = reference.trim().toUpperCase();
    return withAdmin((s, a) => allBookings(s, a).find((b) => b.reference.toUpperCase() === ref) ?? null);
  },

  async manualRefund(bookingId, amount, reason) {
    await latency(300);
    if (reason.trim().length < 5) throw new ServiceError("Add a reason (at least a few words). The driver sees it.", "validation", 422);
    return refund(bookingId, amount, reason.trim(), "Manual refund");
  },

  async money(periodDays = 30) {
    await latency(260);
    const razorpay = await fetchPaymentsStatus();
    return withAdmin((s, a, _actor, now) => ({ period_days: periodDays, commission_bps: COMMISSION_BPS, ...money(s, a, now, periodDays), razorpay }));
  },

  async users() {
    await latency(240);
    return withAdmin((s, a) => usersOf(s, a));
  },

  async setSuspended(userId, suspended, reason) {
    await latency(320);
    const why = reason?.trim() ?? "";
    if (suspended && why.length < 5) throw new ServiceError("Add a reason (at least a few words). It goes in the audit log.", "validation", 422);
    return withAdmin((s, a, actor, now) => {
      if (userId === s.sessionUserId) throw new ServiceError("You can't suspend your own account.", "conflict", 409);
      const u = usersOf(s, a).find((x) => x.id === userId);
      if (!u) throw new ServiceError("User not found.", "not_found", 404);
      if (u.roles.includes("admin")) throw new ServiceError("Admins can't be suspended from here.", "forbidden", 403);
      if (suspended) a.suspensions[userId] = { reason: why, at: new Date(now).toISOString(), by: actor };
      else delete a.suspensions[userId];
      audit(a, actor, suspended ? "Suspended user" : "Lifted suspension", u.name, suspended ? why : null);
      return usersOf(s, a).find((x) => x.id === userId)!;
    });
  },

  async live() {
    const lines = await liveLines();
    return withAdmin((s, a, _actor, now) => ({ server_now: new Date(now).toISOString(), lines, ...liveBookings(s, a, now) }));
  },
};

function usersOf(s: MockState, a: MockAdminState): AdminUser[] {
  const bookingsBy = new Map<string, number>();
  const hostBookings = new Map<string, number>();
  for (const b of allBookings(s, a)) {
    bookingsBy.set(b.driver_id, (bookingsBy.get(b.driver_id) ?? 0) + 1);
    hostBookings.set(b.host_id, (hostBookings.get(b.host_id) ?? 0) + 1);
  }
  const suspension = (id: string) => a.suspensions[id] ?? null;
  const row = (u: Omit<AdminUser, "status" | "suspended_reason" | "suspended_at">): AdminUser => {
    const sp = suspension(u.id);
    return { ...u, status: sp ? "suspended" : "active", suspended_reason: sp?.reason ?? null, suspended_at: sp?.at ?? null };
  };
  const accounts = s.accounts.map((acc) => row({
    id: acc.user.id, name: acc.user.full_name ?? acc.user.email, email: acc.user.email, phone: acc.user.phone,
    roles: (acc.user.roles?.length ? acc.user.roles : ["driver"]) as AppRole[], joined_at: acc.user.created_at,
    bookings: bookingsBy.get(acc.user.id) ?? 0, listings: 0, kind: "account",
  }));
  const hosts = new Map<string, AdminUser>();
  for (const l of MOCK_LISTINGS) {
    const h = hosts.get(l.owner.id) ?? row({ id: l.owner.id, name: l.owner.first_name, email: null, phone: null, roles: ["host"], joined_at: l.owner.joined_at, bookings: hostBookings.get(l.owner.id) ?? 0, listings: 0, kind: "demo" });
    h.listings += 1;
    hosts.set(l.owner.id, h);
  }
  const drivers = DRIVERS.map((name, i) => row({ id: driverId(i), name, email: null, phone: null, roles: ["driver"], joined_at: new Date(Date.parse(a.seeded_at) - (40 + i * 9) * DAY).toISOString(), bookings: bookingsBy.get(driverId(i)) ?? 0, listings: 0, kind: "demo" }));
  return [...accounts, ...hosts.values(), ...drivers];
}

function liveBookings(s: MockState, a: MockAdminState, now: number) {
  const mine = s.bookings.map((b) => fromMock(s, b));
  const all = allBookings(s, a, now);
  const soon = now + DAY;
  return {
    holds: mine.filter((b) => b.status === "payment_pending" && (!b.hold_expires_at || Date.parse(b.hold_expires_at) > now)),
    parked: all.filter((b) => b.status === "active").sort((x, y) => x.ends_at.localeCompare(y.ends_at)),
    upcoming: all.filter((b) => b.status === "confirmed" && Date.parse(b.starts_at) <= soon && Date.parse(b.ends_at) > now).sort((x, y) => x.starts_at.localeCompare(y.starts_at)),
  };
}

async function liveLines(): Promise<LiveLine[]> {
  try {
    return (await local<{ lines: LiveLine[] }>("/api/rush/overview")).lines;
  } catch {
    return [];
  }
}
