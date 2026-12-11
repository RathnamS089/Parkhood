import { afterAll, describe, expect, it } from "vitest";
import { refundFor } from "@/driver/lib/rules";
import { POLICIES } from "@shared/driver/lib/labels";
import { asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";

let n = 0;
const email = () => `pay${Date.now()}_${n++}@example.test`;
afterAll(() => pool.end());

const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
/** A 2-hour window starting `hoursAhead` from now (each test makes its own listing, so no overlaps). */
function windowAt(hoursAhead: number) {
  const start = Date.now() + hoursAhead * H;
  return { start: iso(start), end: iso(start + 2 * H) };
}

async function setup(hoursAhead = 48, status = "payment_pending") {
  const host = await makeHostWithListing(email());
  const driverId = await createUser(email(), "Driver Person");
  const w = windowAt(hoursAhead);
  const bookingId = await insertBooking(pool, { ...host, spaceId: host.spaceA, driverId, start: w.start, end: w.end, status });
  return { ...host, driverId, bookingId };
}

const rpc = async <T = Record<string, unknown>>(sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0] as T;

async function orderFor(bookingId: string, driverId: string, orderId: string) {
  const prep = await rpc<{ r: { amount_paise: number; error?: string } }>(
    "select public.payment_prepare_order($1, $2, 'booking') as r", [bookingId, driverId]);
  expect(prep.r.error).toBeUndefined();
  await pool.query("select public.payment_record_order($1, 'booking', null, $2, $3)", [bookingId, orderId, prep.r.amount_paise]);
  return prep.r.amount_paise;
}

const capture = (orderId: string, paymentId: string, amount: number) =>
  rpc<{ r: { outcome: string; refund_id: string | null; refund_paise: number } }>(
    "select public.payment_capture($1, $2, $3, 'card') as r", [orderId, paymentId, amount]).then((x) => x.r);

describe("payment orders", () => {
  it("prices the order from the stored booking and reuses an open order", async () => {
    const s = await setup();
    const amount = await orderFor(s.bookingId, s.driverId, `order_${s.bookingId.slice(0, 8)}A`);
    expect(amount).toBe(10000);
    const again = await rpc<{ r: { open_order_id: string } }>("select public.payment_prepare_order($1, $2, 'booking') as r", [s.bookingId, s.driverId]);
    expect(again.r.open_order_id).toBe(`order_${s.bookingId.slice(0, 8)}A`);
  });

  it("refuses another driver's booking, a confirmed booking and an expired hold", async () => {
    const s = await setup();
    const stranger = await createUser(email());
    await expect(pool.query("select public.payment_prepare_order($1, $2, 'booking')", [s.bookingId, stranger])).rejects.toThrow(/booking not found/);
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [s.bookingId]);
    const expired = await rpc<{ r: { error: string } }>("select public.payment_prepare_order($1, $2, 'booking') as r", [s.bookingId, s.driverId]);
    expect(expired.r.error).toBe("hold_expired");
    const c = await setup(48, "confirmed");
    const paid = await rpc<{ r: { error: string } }>("select public.payment_prepare_order($1, $2, 'booking') as r", [c.bookingId, c.driverId]);
    expect(paid.r.error).toBe("not_payable");
  });

  it("is not callable by signed-in users, only by the server", async () => {
    const s = await setup();
    await expect(asUser(s.driverId, (c) => c.query("select public.payment_capture('order_x', 'pay_x', 1)"))).rejects.toThrow(/permission denied/);
    await expect(asUser(s.driverId, (c) => c.query("select public.booking_cancel_by_driver($1, $2, 'x')", [s.bookingId, s.driverId]))).rejects.toThrow(/permission denied/);
    await expect(asUser(null, (c) => c.query("select public.webhook_event_claim('e', 'razorpay', 't', '{}')"))).rejects.toThrow(/permission denied/);
  });
});

describe("capture", () => {
  it("confirms the booking once, creates 15% commission host earnings, and is idempotent", async () => {
    const s = await setup();
    const order = `order_${s.bookingId.slice(0, 8)}B`;
    const amount = await orderFor(s.bookingId, s.driverId, order);
    expect((await capture(order, "pay_TEST000000001", amount)).outcome).toBe("confirmed");
    expect((await capture(order, "pay_TEST000000001", amount)).outcome).toBe("already");

    const b = await rpc<{ status: string; hold_expires_at: string | null }>("select status, hold_expires_at from public.bookings where id = $1", [s.bookingId]);
    expect(b).toEqual({ status: "confirmed", hold_expires_at: null });
    const e = await rpc("select gross_paise, commission_paise, net_paise, status from public.host_earnings where booking_id = $1", [s.bookingId]);
    expect(e).toEqual({ gross_paise: 10000, commission_paise: 1500, net_paise: 8500, status: "pending" });
    const p = await rpc("select status, provider_payment_id, method from public.payments where provider_order_id = $1", [order]);
    expect(p).toEqual({ status: "captured", provider_payment_id: "pay_TEST000000001", method: "card" });
    const notes = await pool.query("select user_id from public.notifications where booking_id = $1 order by title", [s.bookingId]);
    expect(notes.rows.map((r) => r.user_id).sort()).toEqual([s.driverId, s.hostId].sort());
    const ps = await rpc<{ s: string }>("select public.booking_payment_status($1) as s", [s.bookingId]);
    expect(ps.s).toBe("captured");
  });

  it("flags a second payment on a paid order as a duplicate", async () => {
    const s = await setup();
    const order = `order_${s.bookingId.slice(0, 8)}C`;
    const amount = await orderFor(s.bookingId, s.driverId, order);
    await capture(order, "pay_TEST000000002", amount);
    expect((await capture(order, "pay_TEST000000003", amount)).outcome).toBe("duplicate");
  });

  it("refuses an amount that doesn't match the order", async () => {
    const s = await setup();
    const order = `order_${s.bookingId.slice(0, 8)}D`;
    await orderFor(s.bookingId, s.driverId, order);
    await expect(capture(order, "pay_TEST000000004", 1)).rejects.toThrow(/amount mismatch/);
  });

  it("ignores orders it doesn't know (demo-mode orders)", async () => {
    expect((await capture("order_unknownDemo1", "pay_TEST000000005", 5000)).outcome).toBe("unknown_order");
  });

  it("opens a full refund when money arrives after the hold expired", async () => {
    const s = await setup();
    const order = `order_${s.bookingId.slice(0, 8)}E`;
    const amount = await orderFor(s.bookingId, s.driverId, order);
    await pool.query("update public.bookings set status = 'expired' where id = $1", [s.bookingId]);
    const r = await capture(order, "pay_TEST000000006", amount);
    expect(r.outcome).toBe("refund_due");
    expect(r.refund_paise).toBe(10000);
    const rf = await rpc("select amount_paise, status, provider_refund_id from public.refunds where id = $1", [r.refund_id]);
    expect(rf).toEqual({ amount_paise: 10000, status: "pending", provider_refund_id: null });
    const unsent = await pool.query("select * from public.refunds_unsent(interval '0 seconds') where refund_id = $1", [r.refund_id]);
    expect(unsent.rows[0]).toMatchObject({ provider_payment_id: "pay_TEST000000006", amount_paise: 10000 });
  });

  it("marks failures without blocking a later successful retry on the same order", async () => {
    const s = await setup();
    const order = `order_${s.bookingId.slice(0, 8)}F`;
    const amount = await orderFor(s.bookingId, s.driverId, order);
    const f = await rpc<{ r: { outcome: string } }>("select public.payment_fail($1, 'pay_TEST000000007', 'Card declined') as r", [order]);
    expect(f.r.outcome).toBe("failed");
    expect((await rpc<{ s: string }>("select public.booking_payment_status($1) as s", [s.bookingId])).s).toBe("failed");
    expect((await capture(order, "pay_TEST000000008", amount)).outcome).toBe("confirmed");
    const f2 = await rpc<{ r: { outcome: string } }>("select public.payment_fail($1, 'pay_TEST000000009', 'late failure') as r", [order]);
    expect(f2.r.outcome).toBe("ignored");
  });

  it("applies a paid extension and refunds one whose time was taken", async () => {
    const s = await setup(-1, "active");
    const b = await rpc<{ ends_at: Date }>("select ends_at from public.bookings where id = $1", [s.bookingId]);
    const newEnd = iso(b.ends_at.getTime() + H);
    await pool.query("insert into public.host_earnings (booking_id, host_id, gross_paise, commission_paise, net_paise) values ($1, $2, 10000, 1500, 8500)", [s.bookingId, s.hostId]);
    await pool.query(
      `insert into public.booking_extensions (booking_id, previous_ends_at, requested_ends_at, status, extra_parking_fee_paise, extra_total_paise)
       values ($1, $2, $3, 'payment_pending', 5000, 5590)`, [s.bookingId, b.ends_at, newEnd]);
    const prep = await rpc<{ r: { amount_paise: number; extension_id: string } }>("select public.payment_prepare_order($1, $2, 'extension', $3) as r", [s.bookingId, s.driverId, newEnd]);
    expect(prep.r.amount_paise).toBe(5590);
    const order = `order_${s.bookingId.slice(0, 8)}X`;
    await pool.query("select public.payment_record_order($1, 'extension', $2, $3, $4)", [s.bookingId, prep.r.extension_id, order, 5590]);
    expect((await capture(order, "pay_TEST00000000X", 5590)).outcome).toBe("extended");
    const after = await rpc<{ ends_at: Date }>("select ends_at from public.bookings where id = $1", [s.bookingId]);
    expect(after.ends_at.toISOString()).toBe(newEnd);
    const e = await rpc("select gross_paise, commission_paise, net_paise from public.host_earnings where booking_id = $1", [s.bookingId]);
    expect(e).toEqual({ gross_paise: 15000, commission_paise: 2250, net_paise: 12750 });

    // Second extension collides with another driver's booking on the same bay.
    const other = await createUser(email());
    const blockedEnd = iso(Date.parse(newEnd) + H);
    await insertBooking(pool, { ...s, spaceId: s.spaceA, driverId: other, start: newEnd, end: blockedEnd, status: "confirmed" });
    await pool.query(
      `insert into public.booking_extensions (booking_id, previous_ends_at, requested_ends_at, status, extra_parking_fee_paise, extra_total_paise)
       values ($1, $2, $3, 'payment_pending', 5000, 5590)`, [s.bookingId, newEnd, blockedEnd]);
    const prep2 = await rpc<{ r: { extension_id: string } }>("select public.payment_prepare_order($1, $2, 'extension', $3) as r", [s.bookingId, s.driverId, blockedEnd]);
    const order2 = `order_${s.bookingId.slice(0, 8)}Y`;
    await pool.query("select public.payment_record_order($1, 'extension', $2, $3, 5590)", [s.bookingId, prep2.r.extension_id, order2]);
    const r = await capture(order2, "pay_TEST00000000Y", 5590);
    expect(r.outcome).toBe("refund_due");
    const ext = await rpc<{ status: string }>("select status from public.booking_extensions where id = $1", [prep2.r.extension_id]);
    expect(ext.status).toBe("rejected");
  });
});

describe("cancellation refunds", () => {
  async function paid(hoursAhead: number, policy = "moderate") {
    const s = await setup(hoursAhead);
    await pool.query("update public.bookings set cancellation_policy = $2 where id = $1", [s.bookingId, policy]);
    const order = `order_${s.bookingId.slice(0, 8)}P`;
    const amount = await orderFor(s.bookingId, s.driverId, order);
    await capture(order, `pay_${s.bookingId.replace(/-/g, "").slice(0, 14)}`, amount);
    return s;
  }
  const cancel = (s: { bookingId: string; driverId: string }) =>
    rpc<{ r: { refund_id: string | null; refund_paise: number; provider_payment_id: string; error?: string } }>(
      "select public.booking_cancel_by_driver($1, $2, 'Plans changed') as r", [s.bookingId, s.driverId]).then((x) => x.r);

  it("refunds everything well before the start and reverses the host's earnings", async () => {
    const s = await paid(48);
    const r = await cancel(s);
    expect(r.refund_paise).toBe(10000);
    expect(r.provider_payment_id).toMatch(/^pay_/);
    const e = await rpc("select gross_paise, commission_paise, net_paise, status from public.host_earnings where booking_id = $1", [s.bookingId]);
    expect(e).toEqual({ gross_paise: 0, commission_paise: 0, net_paise: 0, status: "reversed" });
    const b = await rpc("select status, cancelled_by, cancel_reason from public.bookings where id = $1", [s.bookingId]);
    expect(b).toEqual({ status: "cancelled", cancelled_by: "driver", cancel_reason: "Plans changed" });
    expect((await rpc<{ s: string }>("select public.booking_payment_status($1) as s", [s.bookingId])).s).toBe("refund_pending");

    await pool.query("select public.refund_mark($1, 'rfnd_TEST0000001', 'pending')", [r.refund_id]);
    expect((await rpc<{ status: string }>("select status from public.payments where booking_id = $1", [s.bookingId])).status).toBe("refunded");
    // Webhook finds it by Razorpay's refund id.
    const m = await rpc<{ r: { outcome: string } }>("select public.refund_mark(null, 'rfnd_TEST0000001', 'processed') as r", []);
    expect(m.r.outcome).toBe("updated");
    expect((await rpc<{ s: string }>("select public.booking_payment_status($1) as s", [s.bookingId])).s).toBe("refunded");
    const sent = await pool.query("select 1 from public.notifications where dedupe_key = $1", [`refund:${r.refund_id}`]);
    expect(sent.rowCount).toBe(1);
    // A late "pending" doesn't undo "processed".
    await pool.query("select public.refund_mark(null, 'rfnd_TEST0000001', 'pending')");
    expect((await rpc<{ status: string }>("select status from public.refunds where id = $1", [r.refund_id])).status).toBe("processed");
  });

  it("refunds half the parking fee late, and the host keeps the rest minus commission", async () => {
    const s = await paid(3, "moderate");
    const r = await cancel(s);
    expect(r.refund_paise).toBe(5000);
    const e = await rpc("select gross_paise, commission_paise, net_paise, status from public.host_earnings where booking_id = $1", [s.bookingId]);
    expect(e).toEqual({ gross_paise: 5000, commission_paise: 750, net_paise: 4250, status: "pending" });
    await pool.query("select public.refund_mark($1, 'rfnd_TEST0000002', 'pending')", [r.refund_id]);
    expect((await rpc<{ status: string }>("select status from public.payments where booking_id = $1", [s.bookingId])).status).toBe("partially_refunded");
  });

  it("refunds nothing late on a strict policy and nothing for an unpaid hold", async () => {
    const strict = await paid(3, "strict");
    expect((await cancel(strict)).refund_id).toBeNull();
    const unpaid = await setup(48);
    const r = await cancel(unpaid);
    expect(r).toMatchObject({ refund_id: null, refund_paise: 0 });
  });

  it("can't cancel after the start or twice", async () => {
    const s = await paid(48);
    await cancel(s);
    expect((await cancel(s)).error).toBe("not_cancellable");
    const started = await setup(-1, "confirmed");
    expect((await cancel(started)).error).toBe("not_cancellable");
  });

  it("finds a refund by the receipt we sent Razorpay", async () => {
    const s = await paid(48);
    const r = await cancel(s);
    const m = await rpc<{ r: { refund_id: string } }>("select public.refund_mark(null, 'rfnd_TEST0000003', 'pending', $1) as r", [r.refund_id!.replace(/-/g, "")]);
    expect(m.r.refund_id).toBe(r.refund_id);
  });

  it("matches the driver app's refund rule for every policy", async () => {
    const start = Date.parse("2026-12-20T10:00:00Z");
    const b = { total_paise: 11180, parking_fee_paise: 10001, starts_at: iso(start) };
    for (const key of ["flexible", "moderate", "strict"] as const) {
      for (const hoursBefore of [30, 24, 23.9, 6, 5.5, 1, 0.5, 0, -1]) {
        const at = start - hoursBefore * H;
        const sql = await rpc<{ v: number }>("select public.refund_due_paise($1, $2, $3, $4, $5) as v", [key, b.starts_at, b.total_paise, b.parking_fee_paise, iso(at)]);
        expect(sql.v, `${key} ${hoursBefore}h`).toBe(refundFor(POLICIES[key], b, at).paise);
      }
    }
  });
});

describe("webhook events", () => {
  it("processes each event id once, and retries one that failed", async () => {
    const id = `evt_${Date.now()}`;
    const claim = () => rpc<{ c: boolean }>("select public.webhook_event_claim($1, 'razorpay', 'payment.captured', '{}') as c", [id]).then((x) => x.c);
    expect(await claim()).toBe(true);
    await pool.query("select public.webhook_event_done($1, 'boom')", [id]);
    expect(await claim()).toBe(true);
    await pool.query("select public.webhook_event_done($1)", [id]);
    expect(await claim()).toBe(false);
  });
});

describe("driver booking json", () => {
  it("returns the driver's booking with access details only after payment", async () => {
    const s = await setup();
    const before = await rpc<{ j: Record<string, unknown> }>("select public.driver_booking_json($1, $2) as j", [s.bookingId, s.driverId]);
    expect(before.j).toMatchObject({ db_status: "payment_pending", payment_status: "not_started", total_paise: 10000, access: null });
    const order = `order_${s.bookingId.slice(0, 8)}J`;
    await capture(order, "pay_TEST0000000J", await orderFor(s.bookingId, s.driverId, order));
    const after = await rpc<{ j: { access: { address: string; lat: number }; payment: { provider: string } } }>("select public.driver_booking_json($1, $2) as j", [s.bookingId, s.driverId]);
    expect(after.j.access.address).toContain("JP Nagar");
    expect(after.j.access.lat).toBeCloseTo(12.9063, 3);
    expect(after.j.payment).toMatchObject({ provider: "razorpay", payment_id: "pay_TEST0000000J" });
    const other = await createUser(email());
    const none = await rpc<{ j: unknown }>("select public.driver_booking_json($1, $2) as j", [s.bookingId, other]);
    expect(none?.j ?? null).toBeNull();
  });
});
