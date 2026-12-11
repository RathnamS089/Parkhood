/**
 * Booking rush in Postgres (migration 000011): the waiting room and race-safe
 * holds under real concurrency. Each test fires many transactions at once
 * through their own connections and then checks the bookings table directly.
 */
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, makeHostWithListing, pool } from "./helpers";

const flood = new Pool({ connectionString: process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/parkfee_test", max: 40 });
let n = 0;
const email = () => `rush${Date.now()}_${n++}@example.test`;
const PRICE = { parking_fee_paise: 10000, service_fee_paise: 0, tax_paise: 0, total_paise: 10000, commission_paise: 1500, host_payout_paise: 8500 };

function dayIST(offsetDays = 1) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + offsetDays * 86_400_000));
}
const at = (day: string, hh: number, mm = 0) => new Date(`${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).toISOString();

async function setConfig(key: string, value: number) {
  await pool.query("update public.platform_config set value = to_jsonb($2::int) where key = $1", [key, value]);
}

async function rushListing(opts: { spaces?: 1 | 2 } = {}) {
  const l = await makeHostWithListing(email());
  await pool.query("update public.properties set status = 'published', verified_at = now(), buffer_minutes = 0 where id = $1", [l.propertyId]);
  await pool.query(
    "insert into public.availability_schedules (property_id, weekday, start_time, end_time) select $1, d, '06:00'::time, '23:00'::time from generate_series(0, 6) d",
    [l.propertyId],
  );
  if (opts.spaces === 1) await pool.query("update public.parking_spaces set is_active = false where id = $1", [l.spaceB]);
  return l;
}

async function drivers(count: number) {
  const out: { id: string; vehicle: string }[] = [];
  for (let i = 0; i < count; i++) {
    const id = await createUser(email());
    const { rows } = await pool.query(
      "insert into public.vehicles (owner_id, vehicle_class, registration_number, make_model) values ($1, 'hatchback', $2, 'Test car') returning id",
      [id, `KA01AB${String(i % 10000).padStart(4, "0")}`],
    );
    out.push({ id, vehicle: rows[0].id });
  }
  return out;
}

async function hold(c: Pool, d: { id: string; vehicle: string }, property: string, starts: string, ends: string, ticket: string | null = null) {
  const { rows } = await c.query("select public.booking_hold_create($1, $2, $3, $4, $5, $6, $7) as r", [d.id, property, d.vehicle, starts, ends, ticket, PRICE]);
  return rows[0].r as { booking_id?: string; error?: string; ticket?: { state: string; position: number | null } };
}

/** Pairs of live bookings on the same space whose blocked time overlaps. Must always be 0. */
async function overlaps(property: string) {
  const { rows } = await pool.query(
    `select count(*)::int as n from public.bookings a join public.bookings b
       on a.space_id = b.space_id and a.id < b.id
      and tstzrange(a.starts_at, a.blocked_until, '[)') && tstzrange(b.starts_at, b.blocked_until, '[)')
    where a.property_id = $1 and public.booking_is_blocking(a.status) and public.booking_is_blocking(b.status)`,
    [property],
  );
  return rows[0].n as number;
}

beforeAll(async () => {
  await setConfig("rush_capacity", 10);
});
afterAll(async () => {
  await setConfig("rush_capacity", 10);
  await flood.end();
  await pool.end();
});

describe("booking rush: race-safe holds", () => {
  it("everyone wants 6 PM: of 60 simultaneous holds on a 2-space listing, exactly 2 win", async () => {
    await setConfig("rush_capacity", 1000);
    const l = await rushListing({ spaces: 2 });
    const ds = await drivers(60);
    const day = dayIST(1);
    const results = await Promise.all(ds.map((d) => hold(flood, d, l.propertyId, at(day, 18), at(day, 20))));
    expect(results.filter((r) => r.booking_id)).toHaveLength(2);
    expect(results.filter((r) => r.error === "taken")).toHaveLength(58);
    expect(await overlaps(l.propertyId)).toBe(0);
  });

  it("200 drivers grabbing random windows at once on one space: zero double bookings", async () => {
    await setConfig("rush_capacity", 1000);
    const l = await rushListing({ spaces: 1 });
    const ds = await drivers(200);
    const day = dayIST(2);
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const results = await Promise.all(ds.map((d) => {
      const startSlot = 12 + Math.floor(rand() * 28); // 06:00 – 19:30
      const len = 2 + Math.floor(rand() * 4);
      const s = new Date(Date.parse(at(day, 0)) + startSlot * 1_800_000).toISOString();
      const e = new Date(Date.parse(s) + len * 1_800_000).toISOString();
      return hold(flood, d, l.propertyId, s, e);
    }));
    const won = results.filter((r) => r.booking_id).length;
    expect(won).toBeGreaterThan(0);
    expect(won + results.filter((r) => r.error === "taken").length).toBe(200);
    expect(await overlaps(l.propertyId)).toBe(0);
    const { rows } = await pool.query("select count(*)::int as n from public.bookings where property_id = $1 and status = 'payment_pending'", [l.propertyId]);
    expect(rows[0].n).toBe(won);
  });

  it("even without the room lock, the exclusion constraint lets exactly one of 100 simultaneous inserts win", async () => {
    const l = await rushListing({ spaces: 1 });
    const ds = await drivers(100);
    const day = dayIST(3);
    const settled = await Promise.allSettled(ds.map((d) => flood.query(
      `insert into public.bookings (property_id, space_id, host_id, driver_id, starts_at, ends_at, status, hold_expires_at,
         parking_fee_paise, total_paise, commission_paise, host_payout_paise)
       values ($1, $2, $3, $4, $5, $6, 'payment_pending', now() + interval '10 minutes', 10000, 10000, 1500, 8500)`,
      [l.propertyId, l.spaceA, l.hostId, d.id, at(day, 19), at(day, 21)],
    )));
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of settled) if (r.status === "rejected") expect((r.reason as { code: string }).code).toBe("23P01");
  });

  it("an expired hold goes back on sale; a paid one stays booked", async () => {
    await setConfig("rush_capacity", 1000);
    const l = await rushListing({ spaces: 1 });
    const [a, b, c] = await drivers(3);
    const day = dayIST(4);
    const h = await hold(flood, a, l.propertyId, at(day, 10), at(day, 12));
    expect(h.booking_id).toBeTruthy();
    expect((await hold(flood, b, l.propertyId, at(day, 11), at(day, 13))).error).toBe("taken");
    await pool.query("update public.bookings set hold_expires_at = now() - interval '1 second' where id = $1", [h.booking_id]);
    const again = await hold(flood, b, l.propertyId, at(day, 11), at(day, 13));
    expect(again.booking_id).toBeTruthy();
    const { rows } = await pool.query("select status from public.bookings where id = $1", [h.booking_id]);
    expect(rows[0].status).toBe("expired");
    await pool.query("update public.bookings set status = 'confirmed', hold_expires_at = null where id = $1", [again.booking_id]);
    expect((await hold(flood, c, l.propertyId, at(day, 12), at(day, 14))).error).toBe("taken");
  });

  it("refuses closed hours, other people's vehicles and windows off the 30-minute grid", async () => {
    const l = await rushListing({ spaces: 1 });
    const [a, b] = await drivers(2);
    const day = dayIST(5);
    expect((await hold(flood, a, l.propertyId, at(day, 4), at(day, 7))).error).toBe("closed");
    expect((await hold(flood, { id: a.id, vehicle: b.vehicle }, l.propertyId, at(day, 9), at(day, 10))).error).toBe("vehicle");
    expect((await hold(flood, a, l.propertyId, at(day, 9, 15), at(day, 10))).error).toBe("invalid");
  });

  it("drivers can't create holds themselves; only the server (service role) can", async () => {
    const l = await rushListing({ spaces: 1 });
    const [a] = await drivers(1);
    const day = dayIST(1);
    await expect(asUser(a.id, (c) => c.query("select public.booking_hold_create($1, $2, $3, $4, $5, null, $6)", [a.id, l.propertyId, a.vehicle, at(day, 9), at(day, 10), PRICE])))
      .rejects.toMatchObject({ code: "42501" });
  });
});

describe("booking rush: the waiting room", () => {
  it("40 drivers arriving at once: exactly 5 let in, the rest get distinct places in line", async () => {
    await setConfig("rush_capacity", 5);
    const l = await rushListing({ spaces: 1 });
    const ds = await drivers(40);
    const day = dayIST(1);
    const tickets = await Promise.all(ds.map((d) => asUser(d.id, async (c) => (await c.query("select public.rush_enter($1, $2) as t", [l.propertyId, day])).rows[0].t)));
    const admitted = tickets.filter((t) => t.state === "admitted");
    const waiting = tickets.filter((t) => t.state === "waiting");
    expect(admitted).toHaveLength(5);
    expect(waiting).toHaveLength(35);
    // Positions as of each driver's own arrival are unique and in arrival order.
    const now = await Promise.all(waiting.map((t, i) => asUser(ds[tickets.indexOf(t)].id, async (c) => (await c.query("select public.rush_ticket($1) as t", [t.id])).rows[0].t as { position: number; id: string }).then((x) => ({ ...x, i }))));
    expect(new Set(now.map((x) => x.position)).size).toBe(35);
    expect(Math.min(...now.map((x) => x.position))).toBe(1);
    expect(Math.max(...now.map((x) => x.position))).toBe(35);

    // Joining again returns the same ticket (a reload keeps your place).
    const first = ds[tickets.indexOf(waiting[0])];
    const again = await asUser(first.id, async (c) => (await c.query("select public.rush_enter($1, $2) as t", [l.propertyId, day])).rows[0].t);
    expect(again.id).toBe(waiting[0].id);

    // Someone inside leaves: the driver at the front is let in.
    const next = now.find((x) => x.position === 1)!;
    const leaver = ds[tickets.indexOf(admitted[0])];
    await asUser(leaver.id, (c) => c.query("select public.rush_leave($1)", [admitted[0].id]));
    const moved = await asUser(ds[tickets.findIndex((t) => t.id === next.id)].id, async (c) => (await c.query("select public.rush_ticket($1) as t", [next.id])).rows[0].t);
    expect(moved.state).toBe("admitted");
    expect(moved.admit_ms_left).toBeGreaterThan(0);
  });

  it("a driver still in line can't hold; one let in can, and paying finishes their turn", async () => {
    await setConfig("rush_capacity", 1);
    const l = await rushListing({ spaces: 1 });
    const [a, b] = await drivers(2);
    const day = dayIST(2);
    const ta = await asUser(a.id, async (c) => (await c.query("select public.rush_enter($1, $2) as t", [l.propertyId, day])).rows[0].t);
    const tb = await asUser(b.id, async (c) => (await c.query("select public.rush_enter($1, $2) as t", [l.propertyId, day])).rows[0].t);
    expect([ta.state, tb.state]).toEqual(["admitted", "waiting"]);
    expect((await hold(flood, b, l.propertyId, at(day, 9), at(day, 10), tb.id)).error).toBe("queue");
    const h = await hold(flood, a, l.propertyId, at(day, 9), at(day, 10), ta.id);
    expect(h.booking_id).toBeTruthy();
    // Live slot view: b sees 9:00 held; a sees it as their own.
    const viewB = await asUser(b.id, async (c) => (await c.query("select public.rush_slot_states($1, $2) as s", [l.propertyId, day])).rows[0].s);
    expect(viewB.slots[18]).toBe("held");
    expect(viewB.mine).toEqual([]);
    const viewA = await asUser(a.id, async (c) => (await c.query("select public.rush_slot_states($1, $2) as s", [l.propertyId, day])).rows[0].s);
    expect(viewA.mine).toEqual([18, 19]);
    // a pays (PR 6's payment_capture does this): their turn ends and b is let in.
    await pool.query("update public.bookings set status = 'confirmed', hold_expires_at = null where id = $1", [h.booking_id]);
    const tb2 = await asUser(b.id, async (c) => (await c.query("select public.rush_ticket($1) as t", [tb.id])).rows[0].t);
    expect(tb2.state).toBe("admitted");
    const viewB2 = await asUser(b.id, async (c) => (await c.query("select public.rush_slot_states($1, $2) as s", [l.propertyId, day])).rows[0].s);
    expect(viewB2.slots[18]).toBe("booked");
  });

  it("releasing a hold gives the time back and keeps the driver's turn", async () => {
    await setConfig("rush_capacity", 10);
    const l = await rushListing({ spaces: 1 });
    const [a] = await drivers(1);
    const day = dayIST(3);
    const h = await hold(flood, a, l.propertyId, at(day, 15), at(day, 16));
    const r = await pool.query("select public.booking_hold_release($1, $2) as r", [h.booking_id, a.id]);
    expect(r.rows[0].r.released).toBe(true);
    const t = await asUser(a.id, async (c) => (await c.query("select public.rush_enter($1, $2) as t", [l.propertyId, day])).rows[0].t);
    expect(t.state).toBe("admitted");
    expect((await hold(flood, a, l.propertyId, at(day, 15), at(day, 16), t.id)).booking_id).toBeTruthy();
  });
});
