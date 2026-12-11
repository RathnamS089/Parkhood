/**
 * The admin space's mock adapter over the demo store: the role check, listing
 * review, dispute refunds that reach the driver, and suspensions that stop a
 * sign-in and hide a host's spaces. Time is pinned with fake Date.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAdmin } from "@/admin/mock";
import { authService, notificationService, parkingService, resetMockStore } from "@/driver/services";
import { MOCK_LISTINGS } from "@/driver/services/mock/fixtures";

const T0 = Date.parse("2027-01-11T10:05:00+05:30");
const PAYMENTS_STATUS = { provider: "mock", mode: "mock", key_hint: null, flow: "mock", webhook_secret_set: false, cron_secret_set: false, payouts: "manual", problem: null };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const data = url.includes("payments-status") ? PAYMENTS_STATUS : url.includes("/api/rush/overview") ? { lines: [] } : null;
    return new Response(JSON.stringify({ data }), { status: data ? 200 : 404, headers: { "Content-Type": "application/json" } });
  }));
  resetMockStore();
  await authService.signIn("admin@parkfee.dev", "ParkFee2026");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("admin role", () => {
  it("lets only admins in", async () => {
    await authService.signOut();
    await authService.signIn("driver@parkfee.dev", "ParkFee2026");
    await expect(mockAdmin.overview()).rejects.toMatchObject({ code: "forbidden" });
    await authService.signOut();
    await expect(mockAdmin.users()).rejects.toMatchObject({ code: "unauthenticated" });
  });
  it("starts with a labelled demo queue and the gateway status", async () => {
    const o = await mockAdmin.overview();
    expect(o.pending_listings).toBe(5);
    expect(o.open_disputes).toBe(3);
    expect(o.razorpay.provider).toBe("mock");
    expect(o.live.parked).toBeGreaterThan(0);
  });
});

describe("listing approval", () => {
  it("approves one, and needs a note to send one back", async () => {
    const [first, second] = await mockAdmin.submissions("pending");
    const ok = await mockAdmin.reviewSubmission(first.id, { approve: true });
    expect(ok.status).toBe("approved");
    await expect(mockAdmin.reviewSubmission(first.id, { approve: true })).rejects.toMatchObject({ code: "conflict" });
    await expect(mockAdmin.reviewSubmission(second.id, { approve: false, notes: "no" })).rejects.toMatchObject({ code: "validation" });
    const back = await mockAdmin.reviewSubmission(second.id, { approve: false, notes: "Please add the society's NOC." });
    expect(back).toMatchObject({ status: "rejected", notes: "Please add the society's NOC." });
    expect(await mockAdmin.submissions("pending")).toHaveLength(3);
    expect((await mockAdmin.overview()).recent[0].action).toMatch(/listing/i);
  });
});

describe("disputes and refunds", () => {
  it("refunds the demo driver's dispute and tells them", async () => {
    const d = (await mockAdmin.disputes("open")).find((x) => x.booking.reference === "PF-DEMO11")!;
    expect(d).toBeTruthy();
    await expect(mockAdmin.actOnDispute(d.id, { action: "refund", amount_paise: d.booking.refundable_paise + 100, note: "Sorry about that." })).rejects.toMatchObject({ code: "validation" });
    await expect(mockAdmin.actOnDispute(d.id, { action: "refund", amount_paise: 5_000, note: "" })).rejects.toMatchObject({ code: "validation" });
    const done = await mockAdmin.actOnDispute(d.id, { action: "refund", amount_paise: 5_000, note: "Sorry about the blocked bay." });
    expect(done).toMatchObject({ status: "resolved", refund_paise: 5_000 });
    const b = await mockAdmin.findBooking("pf-demo11");
    expect(b).toMatchObject({ refunded_paise: 5_000 });
    expect(b!.payment?.status).toBe("partially_refunded");
    await expect(mockAdmin.actOnDispute(d.id, { action: "reject", note: "Too late now." })).rejects.toMatchObject({ code: "conflict" });

    await authService.signOut();
    await authService.signIn("driver@parkfee.dev", "ParkFee2026");
    const notes = await notificationService.list();
    expect(notes.some((n) => n.title === "Refund from ParkFee support")).toBe(true);
  });
  it("refunds a seeded booking by hand, up to what is left", async () => {
    const [, d2] = await mockAdmin.disputes("open");
    const b = d2.booking;
    const r = await mockAdmin.manualRefund(b.id, b.refundable_paise, "Goodwill refund, double debit.");
    expect(r).toMatchObject({ refund_paise: b.refundable_paise, sent_via: "mock" });
    await expect(mockAdmin.manualRefund(b.id, 100, "One more rupee please.")).rejects.toMatchObject({ code: "validation" });
    const money = await mockAdmin.money(30);
    expect(money.totals.refunds_paise).toBeGreaterThanOrEqual(b.refundable_paise);
  });
});

describe("suspension", () => {
  it("stops a driver signing in until it is lifted", async () => {
    const driver = (await mockAdmin.users()).find((u) => u.email === "driver@parkfee.dev")!;
    await expect(mockAdmin.setSuspended(driver.id, true, "x")).rejects.toMatchObject({ code: "validation" });
    const s = await mockAdmin.setSuspended(driver.id, true, "Three no-show complaints.");
    expect(s.status).toBe("suspended");
    await authService.signOut();
    await expect(authService.signIn("driver@parkfee.dev", "ParkFee2026")).rejects.toMatchObject({ code: "forbidden" });
    await authService.signIn("admin@parkfee.dev", "ParkFee2026");
    await mockAdmin.setSuspended(driver.id, false);
    await authService.signOut();
    await expect(authService.signIn("driver@parkfee.dev", "ParkFee2026")).resolves.toBeTruthy();
  });
  it("takes a suspended host's spaces out of search and holds their payout", async () => {
    const listing = MOCK_LISTINGS[0];
    await mockAdmin.setSuspended(listing.owner.id, true, "Space reported as a public lane.");
    await expect(parkingService.get(listing.id)).rejects.toMatchObject({ code: "not_found" });
    const near = await parkingService.nearby(listing.approx, 50);
    expect(near.some((p) => p.id === listing.id)).toBe(false);
    const host = (await mockAdmin.money(90)).hosts.find((h) => h.host_id === listing.owner.id);
    if (host && host.due_paise > 0) expect(host.status).toBe("on_hold");
    await mockAdmin.setSuspended(listing.owner.id, false);
    await expect(parkingService.get(listing.id)).resolves.toBeTruthy();
  });
  it("won't suspend an admin or yourself", async () => {
    const me = (await mockAdmin.users()).find((u) => u.email === "admin@parkfee.dev")!;
    await expect(mockAdmin.setSuspended(me.id, true, "Trying it on myself.")).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("live view", () => {
  it("shows today's seeded drivers parked and arriving", async () => {
    const v = await mockAdmin.live();
    expect(v.parked.length).toBeGreaterThan(0);
    expect(v.upcoming.length).toBeGreaterThan(0);
    vi.setSystemTime(T0 + 8 * 3_600_000);
    const later = await mockAdmin.live();
    expect(later.parked.every((b) => Date.parse(b.ends_at) > T0 + 8 * 3_600_000)).toBe(true);
  });
});
