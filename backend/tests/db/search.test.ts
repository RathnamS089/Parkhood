import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, insertBooking, makeHostWithListing, pool } from "./helpers";

let n = 0;
const email = () => `srch${Date.now()}_${n++}@example.test`;
afterAll(() => pool.end());

// Listing from makeHostWithListing sits at 12.9063, 77.5855 (JP Nagar 6th Phase).
const NEAR = { lat: 12.9075, lng: 77.5860 };
const FAR = { lat: 12.9352, lng: 77.6245 }; // Koramangala, ~5 km away

/** Tomorrow at hh:mm Bengaluru time, as an ISO string. */
function tomorrowIST(hh: number, mm = 0) {
  const d = new Date(Date.now() + 86_400_000);
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
  return new Date(`${ymd}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).toISOString();
}

async function publishedListing(hours: [string, string] = ["08:00", "20:00"]) {
  const l = await makeHostWithListing(email());
  await pool.query(
    `update public.properties set status = 'published', verified_at = now(), title = 'Covered spot near metro' where id = $1`,
    [l.propertyId],
  );
  await pool.query("insert into public.property_pricing (property_id, hourly_paise) values ($1, 4000)", [l.propertyId]);
  await pool.query(
    `insert into public.availability_schedules (property_id, weekday, start_time, end_time)
     select $1, d, $2::time, $3::time from generate_series(0, 6) d`,
    [l.propertyId, hours[0], hours[1]],
  );
  return l;
}

type Opts = Partial<{ lat: number; lng: number; radius: number; starts: string; ends: string; cls: string; len: number; wid: number; covered: boolean; maxHourly: number }>;
async function search(userId: string, o: Opts = {}) {
  const r = await asUser(userId, (c) => c.query(
    `select * from public.search_parking(p_lat => $1, p_lng => $2, p_radius_m => $3, p_starts => $4, p_ends => $5,
       p_vehicle_class => $6::public.vehicle_class, p_vehicle_length_cm => $7, p_vehicle_width_cm => $8,
       p_covered => $9, p_max_hourly_paise => $10, p_query => 'test')`,
    [o.lat ?? NEAR.lat, o.lng ?? NEAR.lng, o.radius ?? 1500, o.starts ?? null, o.ends ?? null, o.cls ?? null,
     o.len ?? null, o.wid ?? null, o.covered ?? false, o.maxHourly ?? null],
  ));
  return r.rows as { property_id: string; distance_m: number; free_spaces: number; fitting_spaces: number; hourly_paise: number }[];
}
const ids = (rows: { property_id: string }[]) => rows.map((r) => r.property_id);

describe("search_parking", () => {
  it("finds published listings near the destination, by approximate distance", async () => {
    const l = await publishedListing();
    const driver = await createUser(email());
    const rows = await search(driver);
    const hit = rows.find((r) => r.property_id === l.propertyId);
    expect(hit).toBeDefined();
    expect(hit!.distance_m).toBeLessThan(400);
    expect(ids(await search(driver, FAR))).not.toContain(l.propertyId);
  });

  it("hides drafts and hosts on vacation", async () => {
    const draft = await makeHostWithListing(email());
    const l = await publishedListing();
    const driver = await createUser(email());
    expect(ids(await search(driver))).not.toContain(draft.propertyId);
    await pool.query("update public.hosts set vacation_mode = true where user_id = $1", [l.hostId]);
    expect(ids(await search(driver))).not.toContain(l.propertyId);
  });

  it("only shows spaces the vehicle fits", async () => {
    const l = await publishedListing(); // spaces: A 500x250 hatch/sedan/suv, B 450x230 hatch/sedan
    const driver = await createUser(email());
    expect(ids(await search(driver, { cls: "muv" }))).not.toContain(l.propertyId);
    const suv = (await search(driver, { cls: "suv", len: 470, wid: 190 })).find((r) => r.property_id === l.propertyId);
    expect(suv?.fitting_spaces).toBe(1);
    expect(ids(await search(driver, { cls: "suv", len: 520 }))).not.toContain(l.propertyId);
  });

  it("respects opening hours, bookings and buffers for a time window", async () => {
    const l = await publishedListing(["08:00", "20:00"]);
    const driver = await createUser(email());
    const win = { starts: tomorrowIST(10), ends: tomorrowIST(12) };
    expect((await search(driver, win)).find((r) => r.property_id === l.propertyId)?.free_spaces).toBe(2);
    // Closed at night.
    expect(ids(await search(driver, { starts: tomorrowIST(21), ends: tomorrowIST(23) }))).not.toContain(l.propertyId);
    // One space booked: still listed with one free space.
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: driver, status: "confirmed", start: tomorrowIST(9), end: tomorrowIST(11) });
    expect((await search(driver, win)).find((r) => r.property_id === l.propertyId)?.free_spaces).toBe(1);
    // Other space booked too (ending at 09:50 + 15 min buffer overlaps 10:00): gone.
    await insertBooking(pool, { ...l, spaceId: l.spaceB, driverId: driver, status: "confirmed", start: tomorrowIST(8), end: tomorrowIST(9, 50), buffer: 15 });
    expect(ids(await search(driver, win))).not.toContain(l.propertyId);
  });

  it("filters by price and covered, and logs an anonymous search event", async () => {
    const l = await publishedListing();
    const driver = await createUser(email());
    expect(ids(await search(driver, { maxHourly: 3000 }))).not.toContain(l.propertyId);
    expect(ids(await search(driver, { covered: true }))).not.toContain(l.propertyId);
    await pool.query("update public.parking_spaces set covered = true where id = $1", [l.spaceA]);
    expect(ids(await search(driver, { covered: true }))).toContain(l.propertyId);
    const ev = await pool.query("select query_text, extensions.st_y(destination::extensions.geometry) lat from public.search_events order by id desc limit 1");
    expect(ev.rows[0]).toEqual({ query_text: "test", lat: 12.91 });
  });

  it("rejects searches outside Bengaluru and from signed-out users", async () => {
    const driver = await createUser(email());
    await expect(search(driver, { lat: 19.07, lng: 72.87 })).rejects.toThrow(/Bengaluru/);
    await expect(asUser(null, (c) => c.query("select * from public.search_parking(12.9, 77.58)"))).rejects.toThrow(/permission denied/);
  });
});

describe("listing_availability", () => {
  it("says which spaces are free for a window, and hides unpublished listings", async () => {
    const l = await publishedListing(["08:00", "20:00"]);
    const driver = await createUser(email());
    const avail = async (starts: string, ends: string, pid = l.propertyId) =>
      (await asUser(driver, (c) => c.query("select space_id, free from public.listing_availability($1, $2, $3)", [pid, starts, ends]))).rows as { space_id: string; free: boolean }[];
    expect((await avail(tomorrowIST(10), tomorrowIST(12))).every((r) => r.free)).toBe(true);
    await insertBooking(pool, { ...l, spaceId: l.spaceA, driverId: driver, status: "confirmed", start: tomorrowIST(11), end: tomorrowIST(13) });
    const rows = await avail(tomorrowIST(10), tomorrowIST(12));
    expect(rows.find((r) => r.space_id === l.spaceA)?.free).toBe(false);
    expect(rows.find((r) => r.space_id === l.spaceB)?.free).toBe(true);
    // Outside opening hours nothing is free.
    expect((await avail(tomorrowIST(21), tomorrowIST(22))).some((r) => r.free)).toBe(false);
    await pool.query("update public.properties set status = 'paused' where id = $1", [l.propertyId]);
    expect(await avail(tomorrowIST(10), tomorrowIST(12))).toEqual([]);
  });
});
