import { Pool, type PoolClient } from "pg";

export const pool = new Pool({
  connectionString: process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/parkfee_test",
  max: 10,
});

/** Run `fn` inside a transaction as a Supabase `authenticated` user (or anon). */
export async function asUser<T>(userId: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query(`set local role ${userId ? "authenticated" : "anon"}`);
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Run as the service role / migration owner (bypasses RLS). */
export async function asService<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    return await fn(c);
  } finally {
    c.release();
  }
}

export async function createUser(email: string, name = "Test User"): Promise<string> {
  const { rows } = await pool.query(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [email, { full_name: name, role: "admin" /* must be ignored */ }],
  );
  return rows[0].id;
}

export async function makeHostWithListing(email: string) {
  const hostId = await createUser(email, "Host Person");
  await asUser(hostId, (c) => c.query("select public.become_host()"));
  const propertyId = await asUser(hostId, async (c) => {
    const { rows } = await c.query(
      `insert into public.properties (host_id, title, locality) values ($1, 'Covered spot near metro', 'JP Nagar') returning id`,
      [hostId],
    );
    const pid = rows[0].id;
    await c.query(
      `insert into public.property_private (property_id, address_line, location)
       values ($1, '12, 5th Cross, JP Nagar 6th Phase', 'SRID=4326;POINT(77.5855 12.9063)')`,
      [pid],
    );
    return pid as string;
  });
  const { rows } = await pool.query(
    `insert into public.parking_spaces (property_id, label, length_cm, width_cm, supported_classes)
     values ($1, 'A', 500, 250, '{hatchback,sedan,suv}'), ($1, 'B', 450, 230, '{hatchback,sedan}') returning id`,
    [propertyId],
  );
  return { hostId, propertyId, spaceA: rows[0].id as string, spaceB: rows[1].id as string };
}

export async function insertBooking(
  c: PoolClient | Pool,
  b: { propertyId: string; spaceId: string; hostId: string; driverId: string; start: string; end: string; buffer?: number; status?: string },
) {
  const { rows } = await c.query(
    `insert into public.bookings (property_id, space_id, host_id, driver_id, starts_at, ends_at, buffer_minutes, status,
       hold_expires_at, parking_fee_paise, total_paise, commission_paise, host_payout_paise)
     values ($1,$2,$3,$4,$5,$6,$7,$8, now() + interval '10 minutes', 10000, 10000, 1500, 8500) returning id`,
    [b.propertyId, b.spaceId, b.hostId, b.driverId, b.start, b.end, b.buffer ?? 0, b.status ?? "payment_pending"],
  );
  return rows[0].id as string;
}
