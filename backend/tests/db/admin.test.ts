import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";

let n = 0;
const email = () => `adm${Date.now()}_${n++}@example.test`;
afterAll(() => pool.end());

const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const one = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0] as T;

async function makeAdmin() {
  const id = await createUser(email(), "Asha Ops");
  await pool.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [id]);
  return id;
}

/** As a signed-in user, call one admin function and return its jsonb result. */
const call = <T = unknown>(userId: string, sql: string, args: unknown[] = []) =>
  asUser(userId, async (c) => (await c.query(`select ${sql} as r`, args)).rows[0].r as T);

/** A host with a published listing, a driver and a confirmed booking 48 hours out (cash on arrival). */
async function paidBooking(hoursAhead = 48) {
  const host = await makeHostWithListing(email());
  await pool.query("update public.properties set status = 'published', verified_at = now() where id = $1", [host.propertyId]);
  const driverId = await createUser(email(), "Driver Person");
  const start = Date.now() + hoursAhead * H;
  const bookingId = await insertBooking(pool, { ...host, spaceId: host.spaceA, driverId, start: iso(start), end: iso(start + 2 * H), status: "confirmed" });
  const { code } = await one<{ code: string }>("select code from public.bookings where id = $1", [bookingId]);
  return { ...host, driverId, bookingId, code, amount: 10000 };
}

describe("admin role", () => {
  it("refuses every admin function to a non-admin", async () => {
    const someone = await createUser(email());
    for (const sql of ["public.admin_users()", "public.admin_disputes(false)", "public.admin_listings(false)", "public.admin_live()", "public.admin_audit(5)"]) {
      await expect(call(someone, sql)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(call(someone, "public.admin_set_suspension($1, true, 'No reason at all')", [someone])).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(null, (c) => c.query("select public.admin_users()"))).rejects.toMatchObject({ code: "42501" });
  });
});

describe("suspension", () => {
  it("pauses a host's live listings, blocks re-publishing and bookings, and lifting puts them back", async () => {
    const admin = await makeAdmin();
    const s = await paidBooking();
    await expect(call(admin, "public.admin_set_suspension($1, true, 'x')", [s.hostId])).rejects.toMatchObject({ code: "23514" });
    const r = await call<{ listings_paused: number }>(admin, "public.admin_set_suspension($1, true, 'Space reported as a public lane')", [s.hostId]);
    expect(r.listings_paused).toBe(1);
    expect((await one("select status from public.properties where id = $1", [s.propertyId])).status).toBe("paused");

    // The host can neither republish nor clear their own suspension.
    await expect(asUser(s.hostId, (c) => c.query("update public.properties set status = 'published' where id = $1", [s.propertyId]))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(s.hostId, (c) => c.query("update public.profiles set suspended_at = null where id = $1", [s.hostId]))).rejects.toMatchObject({ code: "42501" });

    // A suspended driver can't start a booking.
    await call(admin, "public.admin_set_suspension($1, true, 'Three no-show complaints')", [s.driverId]);
    const start = Date.now() + 72 * H;
    await expect(insertBooking(pool, { ...s, spaceId: s.spaceB, driverId: s.driverId, start: iso(start), end: iso(start + H) })).rejects.toMatchObject({ code: "42501" });

    const users = await call<{ id: string; status: string; suspended_reason: string | null }[]>(admin, "public.admin_users()");
    expect(users.find((u) => u.id === s.hostId)).toMatchObject({ status: "suspended", suspended_reason: "Space reported as a public lane" });

    const lift = await call<{ listings_restored: number }>(admin, "public.admin_set_suspension($1, false)", [s.hostId]);
    expect(lift.listings_restored).toBe(1);
    expect((await one("select status from public.properties where id = $1", [s.propertyId])).status).toBe("published");
    expect((await one("select suspended_at from public.profiles where id = $1", [s.hostId])).suspended_at).toBeNull();
    const audit = await call<{ action: string }[]>(admin, "public.admin_audit(10)");
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["admin.user_suspended", "admin.user_reinstated"]));
  });
  it("won't suspend yourself or another admin", async () => {
    const admin = await makeAdmin();
    const other = await makeAdmin();
    await expect(call(admin, "public.admin_set_suspension($1, true, 'Testing myself here')", [admin])).rejects.toMatchObject({ code: "23514" });
    await expect(call(admin, "public.admin_set_suspension($1, true, 'Testing another admin')", [other])).rejects.toMatchObject({ code: "42501" });
  });
});

describe("bookings", () => {
  it("finds a booking by reference with its cash, and no payment fields", async () => {
    const admin = await makeAdmin();
    const s = await paidBooking();
    const [found] = await call<Record<string, unknown>[]>(admin, "public.admin_bookings(null, $1)", [`pf-${s.code.toLowerCase()}`]);
    expect(found).toMatchObject({ id: s.bookingId, total_paise: 10000, cash: { amount_paise: 10000, status: "due", received_at: null, reported_at: null } });
    for (const key of ["payment", "refunded_paise", "refundable_paise", "platform_fee_paise", "tax_paise"]) expect(found).not.toHaveProperty(key);
    await pool.query("update public.bookings set status = 'cancelled' where id = $1", [s.bookingId]);
    const [cancelled] = await call<{ cash: { status: string } }[]>(admin, "public.admin_bookings(null, $1)", [s.code]);
    expect(cancelled.cash.status).toBe("none");
  });
});

describe("disputes", () => {
  it("lists open disputes, investigates one and resolves it with a note for whoever reported it", async () => {
    const admin = await makeAdmin();
    const s = await paidBooking();
    const { id } = await one<{ id: string }>(
      "insert into public.disputes (booking_id, raised_by, reason, description) values ($1, $2, 'gate_closed', 'The gate was padlocked when I arrived.') returning id",
      [s.bookingId, s.driverId]);

    const open = await call<{ id: string; category: string; booking: { reference: string } }[]>(admin, "public.admin_disputes(false)");
    expect(open.find((d) => d.id === id)).toMatchObject({ category: "gate_closed", booking: { reference: s.code } });

    await call(admin, "public.admin_dispute_action($1, 'investigate', null, null)", [id]);
    expect((await one("select status from public.disputes where id = $1", [id])).status).toBe("investigating");
    await expect(call(admin, "public.admin_dispute_action($1, 'resolve', '', null)", [id])).rejects.toMatchObject({ code: "23514" });
    // Refunds are gone: drivers pay hosts in cash.
    await expect(call(admin, "public.admin_dispute_action($1, 'refund', 'Sorry about that.', 5000)", [id])).rejects.toMatchObject({ code: "22023" });
    expect(await call(admin, "public.admin_dispute_action($1, 'resolve', 'The host opened the gate for you.', null)", [id])).toEqual({ dispute_id: id });
    expect(await one("select status, resolution from public.disputes where id = $1", [id])).toEqual({ status: "resolved", resolution: "The host opened the gate for you." });
    expect(await one("select title, link from public.notifications where dedupe_key = $1", [`dispute_closed:${id}`]))
      .toEqual({ title: "Update on your report", link: `/bookings/${s.bookingId}` });
    const closed = await call<{ id: string }[]>(admin, "public.admin_disputes(true)");
    expect(closed.some((d) => d.id === id)).toBe(true);
    await expect(call(admin, "public.admin_dispute_action($1, 'reject', 'Changed my mind here', null)", [id])).rejects.toMatchObject({ code: "23514" });
  });

  it("shows a host's 'cash not received' report, and sends the host's update to Host mode", async () => {
    const admin = await makeAdmin();
    const s = await paidBooking();
    const { id } = await one<{ id: string }>(
      "insert into public.disputes (booking_id, raised_by, reason, description) values ($1, $2, 'cash_not_received', 'The owner says the ₹100 cash was not received.') returning id",
      [s.bookingId, s.hostId]);
    const open = await call<{ id: string; category: string }[]>(admin, "public.admin_disputes(false)");
    expect(open.find((d) => d.id === id)).toMatchObject({ category: "cash_not_received" });
    await call(admin, "public.admin_dispute_action($1, 'reject', 'The driver showed a payment receipt.', null)", [id]);
    expect(await one("select link from public.notifications where dedupe_key = $1", [`dispute_closed:${id}`])).toEqual({ link: `/host/bookings/${s.bookingId}` });
  });
});

describe("read models", () => {
  it("shows a listing waiting for review with its checks", async () => {
    const admin = await makeAdmin();
    const host = await makeHostWithListing(email());
    await pool.query("update public.properties set status = 'pending_verification' where id = $1", [host.propertyId]);
    await pool.query("insert into public.verification_requests (property_id, host_id, kind, document_paths) values ($1, $2, 'listing', '{deed.pdf}')", [host.propertyId, host.hostId]);
    const rows = await call<{ id: string; status: string; host: { id: string }; document_paths: string[]; missing: string[]; lat: number }[]>(admin, "public.admin_listings(false)");
    const row = rows.find((r) => r.id === host.propertyId);
    expect(row).toMatchObject({ status: "pending", host: { id: host.hostId }, document_paths: ["deed.pdf"] });
    expect(Array.isArray(row!.missing)).toBe(true);
    expect(row!.lat).toBeCloseTo(12.9063, 3);
  });
  it("shows requests waiting for a host and arrivals in the live view", async () => {
    const admin = await makeAdmin();
    const host = await makeHostWithListing(email());
    const driverId = await createUser(email());
    const start = Date.now() + 3 * H;
    const request = await insertBooking(pool, { ...host, spaceId: host.spaceA, driverId, start: iso(start), end: iso(start + H), status: "pending_approval" });
    const soon = await insertBooking(pool, { ...host, spaceId: host.spaceB, driverId, start: iso(start), end: iso(start + H), status: "confirmed" });
    const live = await call<{ requests: { id: string }[]; upcoming: { id: string }[]; parked: unknown[]; lines: unknown[] }>(admin, "public.admin_live()");
    expect(live).not.toHaveProperty("holds");
    expect(live.requests.map((b) => b.id)).toContain(request);
    expect(live.upcoming.map((b) => b.id)).toContain(soon);
    expect(Array.isArray(live.lines)).toBe(true);
  });
});
