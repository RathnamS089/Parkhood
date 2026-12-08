import { afterAll, describe, expect, it } from "vitest";
import { asService, asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";

let n = 0;
const email = () => `user${Date.now()}_${n++}@example.test`;

afterAll(() => pool.end());

describe("signup and roles", () => {
  it("creates a profile and only the driver role, ignoring role metadata", async () => {
    const id = await createUser(email(), "Asha Rao");
    const roles = await asUser(id, (c) => c.query("select role from public.user_roles"));
    expect(roles.rows.map((r) => r.role)).toEqual(["driver"]);
    const prof = await asUser(id, (c) => c.query("select full_name, active_mode from public.profiles"));
    expect(prof.rows[0]).toEqual({ full_name: "Asha Rao", active_mode: "driver" });
  });

  it("does not let a user grant themselves admin", async () => {
    const id = await createUser(email());
    await expect(
      asUser(id, (c) => c.query("insert into public.user_roles (user_id, role) values ($1, 'admin')", [id])),
    ).rejects.toThrow(/row-level security/);
  });

  it("requires the host role before switching to host mode", async () => {
    const id = await createUser(email());
    await expect(asUser(id, (c) => c.query("select public.set_active_mode('host')"))).rejects.toThrow(/host role required/);
    await expect(
      asUser(id, (c) => c.query("update public.profiles set active_mode = 'host' where id = $1", [id])),
    ).rejects.toThrow(/host role required/);
    await asUser(id, (c) => c.query("select public.become_host()"));
    await asUser(id, (c) => c.query("select public.set_active_mode('host')"));
    const r = await asUser(id, (c) => c.query("select active_mode from public.profiles"));
    expect(r.rows[0].active_mode).toBe("host");
  });

  it("hides other users' profiles", async () => {
    const a = await createUser(email());
    await createUser(email());
    const r = await asUser(a, (c) => c.query("select id from public.profiles"));
    expect(r.rows).toHaveLength(1);
  });
});

describe("listings and verification", () => {
  it("keeps new listings unpublished until an admin approves", async () => {
    const { hostId, propertyId } = await makeHostWithListing(email());
    await expect(
      asUser(hostId, (c) => c.query("update public.properties set status='published' where id=$1", [propertyId])),
    ).rejects.toThrow(/invalid listing status/);
    await expect(
      asUser(hostId, (c) => c.query("update public.properties set status='pending_verification' where id=$1", [propertyId])),
    ).rejects.toThrow(/declarations/);
    await asUser(hostId, (c) =>
      c.query(
        `update public.properties set declared_owner_or_permitted=true, declared_accurate=true,
           declared_not_public_land=true, status='pending_verification' where id=$1`,
        [propertyId],
      ),
    );
    const anon = await asUser(null, (c) => c.query("select id from public.properties where id=$1", [propertyId]));
    expect(anon.rows).toHaveLength(0);
    await asService((c) =>
      c.query("update public.properties set status='published', verified_at=now() where id=$1", [propertyId]),
    );
    const anon2 = await asUser(null, (c) => c.query("select id from public.properties where id=$1", [propertyId]));
    expect(anon2.rows).toHaveLength(1);
  });

  it("publishes only an approximate location and hides the address", async () => {
    const { propertyId } = await makeHostWithListing(email());
    await asService((c) => c.query("update public.properties set status='published', verified_at=now() where id=$1", [propertyId]));
    const stranger = await createUser(email());
    const priv = await asUser(stranger, (c) => c.query("select * from public.property_private where property_id=$1", [propertyId]));
    expect(priv.rows).toHaveLength(0);
    const { rows } = await pool.query(
      `select extensions.st_distance(p.approx_location, pp.location) as d
         from public.properties p join public.property_private pp on pp.property_id = p.id where p.id=$1`,
      [propertyId],
    );
    expect(Number(rows[0].d)).toBeGreaterThan(0);
    expect(Number(rows[0].d)).toBeLessThan(150);
  });
});

describe("booking engine constraints", () => {
  it("rejects overlapping bookings for the same physical space", async () => {
    const l = await makeHostWithListing(email());
    const d1 = await createUser(email());
    const d2 = await createUser(email());
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d1, start: "2027-01-10T10:00+05:30", end: "2027-01-10T12:00+05:30" });
    await expect(
      insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d2, start: "2027-01-10T11:00+05:30", end: "2027-01-10T13:00+05:30" }),
    ).rejects.toMatchObject({ code: "23P01" });
    // Another physical space in the same property is fine.
    await insertBooking(pool, { ...l, spaceId: l.spaceB, driverId: d2, start: "2027-01-10T11:00+05:30", end: "2027-01-10T13:00+05:30" });
    // Back-to-back (half-open ranges) is fine.
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d2, start: "2027-01-10T12:00+05:30", end: "2027-01-10T13:00+05:30" });
  });

  it("enforces the host's buffer time between bookings", async () => {
    const l = await makeHostWithListing(email());
    const d = await createUser(email());
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-02-01T09:00Z", end: "2027-02-01T10:00Z", buffer: 15 });
    await expect(
      insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-02-01T10:10Z", end: "2027-02-01T11:00Z", buffer: 15 }),
    ).rejects.toMatchObject({ code: "23P01" });
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-02-01T10:15Z", end: "2027-02-01T11:00Z", buffer: 15 });
  });

  it("lets exactly one of many simultaneous attempts win", async () => {
    const l = await makeHostWithListing(email());
    const drivers = await Promise.all(Array.from({ length: 8 }, () => createUser(email())));
    const results = await Promise.allSettled(
      drivers.map((driverId) =>
        insertBooking(pool, { ...l, spaceId: l.spaceA, driverId, start: "2027-03-05T18:00+05:30", end: "2027-03-05T21:00+05:30" }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(r.reason.code).toBe("23P01");
  });

  it("frees the space when a hold expires or is cancelled", async () => {
    const l = await makeHostWithListing(email());
    const d = await createUser(email());
    const id = await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-04-01T10:00Z", end: "2027-04-01T12:00Z" });
    await pool.query("update public.bookings set status='expired' where id=$1", [id]);
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-04-01T10:00Z", end: "2027-04-01T12:00Z" });
  });

  it("rejects invalid status transitions and records valid ones", async () => {
    const l = await makeHostWithListing(email());
    const d = await createUser(email());
    const id = await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-05-01T10:00Z", end: "2027-05-01T12:00Z" });
    await expect(pool.query("update public.bookings set status='completed' where id=$1", [id])).rejects.toThrow(
      /invalid booking transition payment_pending -> completed/,
    );
    await pool.query("update public.bookings set status='confirmed' where id=$1", [id]);
    await pool.query("update public.bookings set status='active' where id=$1", [id]);
    await pool.query("update public.bookings set status='completed' where id=$1", [id]);
    const ev = await pool.query("select to_status from public.booking_events where booking_id=$1 order by id", [id]);
    expect(ev.rows.map((r) => r.to_status)).toEqual(["payment_pending", "confirmed", "active", "completed"]);
  });

  it("does not let clients write bookings or read other people's bookings", async () => {
    const l = await makeHostWithListing(email());
    const d = await createUser(email());
    const other = await createUser(email());
    await expect(
      asUser(d, (c) => insertBooking(c, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-06-01T10:00Z", end: "2027-06-01T11:00Z" })),
    ).rejects.toThrow(/row-level security/);
    const id = await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-06-01T10:00Z", end: "2027-06-01T11:00Z" });
    expect((await asUser(d, (c) => c.query("select id from public.bookings where id=$1", [id]))).rows).toHaveLength(1);
    expect((await asUser(l.hostId, (c) => c.query("select id from public.bookings where id=$1", [id]))).rows).toHaveLength(1);
    expect((await asUser(other, (c) => c.query("select id from public.bookings where id=$1", [id]))).rows).toHaveLength(0);
  });

  it("reveals the exact address only to a driver with a confirmed booking", async () => {
    const l = await makeHostWithListing(email());
    const d = await createUser(email());
    const id = await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: new Date(Date.now() + 3600e3).toISOString(), end: new Date(Date.now() + 7200e3).toISOString() });
    const q = (c: import("pg").PoolClient) => c.query("select address_line from public.property_private where property_id=$1", [l.propertyId]);
    expect((await asUser(d, q)).rows).toHaveLength(0); // unpaid hold
    await pool.query("update public.bookings set status='confirmed' where id=$1", [id]);
    expect((await asUser(d, q)).rows[0].address_line).toMatch(/JP Nagar/);
  });

  it("allows reviews only after a completed booking, once per side", async () => {
    const l = await makeHostWithListing(email());
    const d = await createUser(email());
    const id = await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: d, start: "2027-07-01T10:00Z", end: "2027-07-01T11:00Z" });
    const review = (c: import("pg").PoolClient) =>
      c.query(
        `insert into public.reviews (booking_id, author_id, subject_id, direction, ratings, overall)
         values ($1, $2, $3, 'driver_to_host', '{"accuracy":5}', 5)`,
        [id, d, l.hostId],
      );
    await expect(asUser(d, review)).rejects.toThrow(/only completed bookings/);
    for (const s of ["confirmed", "active", "completed"]) await pool.query("update public.bookings set status=$2 where id=$1", [id, s]);
    await asUser(d, review);
    await expect(asUser(d, review)).rejects.toThrow(/duplicate key/);
  });
});
