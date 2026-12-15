/**
 * The admin space's mock adapter over the demo store: the role check, listing
 * review, disputes (including a host's "cash not received" report) whose
 * outcome reaches the driver, the cash picture, and suspensions that stop a
 * sign-in and hide a host's spaces. Time is pinned with fake Date.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAdmin } from "@/admin/mock";
import { authService, notificationService, parkingService, resetMockStore } from "@/driver/services";
import { MOCK_LISTINGS } from "@shared/mock/fixtures";

const T0 = Date.parse("2027-01-11T10:05:00+05:30");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const data = url.includes("/api/rush/overview") ? { lines: [] } : null;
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
  it("starts with a labelled demo queue and the cash picture, with no payment gateway", async () => {
    const o = await mockAdmin.overview();
    expect(o.pending_listings).toBe(5);
    expect(o.open_disputes).toBe(3);
    expect(o).not.toHaveProperty("razorpay");
    expect(o.money.received_paise).toBeGreaterThan(0);
    expect(o.money.not_received_paise).toBeGreaterThan(0);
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

describe("disputes", () => {
  it("resolves the demo driver's dispute with a note and tells them; no refunds", async () => {
    const d = (await mockAdmin.disputes("open")).find((x) => x.booking.reference === "PF-DEMO11")!;
    expect(d).toBeTruthy();
    expect(d).not.toHaveProperty("refund_paise");
    await expect(mockAdmin.actOnDispute(d.id, { action: "resolve", note: "" })).rejects.toMatchObject({ code: "validation" });
    expect(await mockAdmin.actOnDispute(d.id, { action: "investigate" })).toMatchObject({ status: "investigating" });
    const done = await mockAdmin.actOnDispute(d.id, { action: "resolve", note: "The host has been told to keep the bay clear." });
    expect(done).toMatchObject({ status: "resolved", resolution: "The host has been told to keep the bay clear." });
    await expect(mockAdmin.actOnDispute(d.id, { action: "reject", note: "Too late now." })).rejects.toMatchObject({ code: "conflict" });
    const b = await mockAdmin.findBooking("pf-demo11");
    expect(b).not.toHaveProperty("payment");
    expect(b!.cash).toMatchObject({ amount_paise: expect.any(Number) });

    await authService.signOut();
    await authService.signIn("driver@parkfee.dev", "ParkFee2026");
    const notes = await notificationService.list();
    expect(notes.some((n) => n.title === "We looked into your report")).toBe(true);
  });

  it("shows a host's 'cash not received' report with the booking's cash", async () => {
    const d = (await mockAdmin.disputes("open")).find((x) => x.category === "Cash not received")!;
    expect(d).toBeTruthy();
    expect(d.booking.cash.status).toBe("not_received");
    expect(d.raised_by).toMatch(/\(host\)$/);
    const money = await mockAdmin.money(30);
    expect(money.totals.not_received_paise).toBeGreaterThanOrEqual(d.booking.cash.amount_paise);
    expect(money.cash.some((c) => c.reference === d.booking.reference && c.status === "not_received")).toBe(true);
    expect((await mockAdmin.actOnDispute(d.id, { action: "reject", note: "The driver showed a UPI receipt." })).status).toBe("rejected");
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
  it("takes a suspended host's spaces out of search and flags them on the cash page", async () => {
    const listing = MOCK_LISTINGS[0];
    await mockAdmin.setSuspended(listing.owner.id, true, "Space reported as a public lane.");
    await expect(parkingService.get(listing.id)).rejects.toMatchObject({ code: "not_found" });
    const near = await parkingService.nearby(listing.approx, 50);
    expect(near.some((p) => p.id === listing.id)).toBe(false);
    const host = (await mockAdmin.money(90)).hosts.find((h) => h.host_id === listing.owner.id);
    if (host) expect(host.suspended).toBe(true);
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
