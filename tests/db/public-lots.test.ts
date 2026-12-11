import { afterAll, describe, expect, it } from "vitest";
import { asService, asUser, pool } from "./helpers";

afterAll(() => pool.end());

// Test values, not real OSM features.
const lots = [
  ["osm:node/900001", "Test Lot A", 12.9063, 77.5855, "123"],
  ["osm:way/900002", null, 12.9070, 77.5860, null],
  ["osm:way/900003", "Far Lot", 12.9352, 77.6245, null],
] as const;

async function seed() {
  await asService((c) => c.query(
    `insert into public.public_lots (id, name, vehicle, lat, lng, photo_id)
     select * from unnest($1::text[], $2::text[], array['car','car','two_wheeler'], $3::float8[], $4::float8[], $5::text[])
     on conflict (id) do update set name = excluded.name`,
    [lots.map((l) => l[0]), lots.map((l) => l[1]), lots.map((l) => l[2]), lots.map((l) => l[3]), lots.map((l) => l[4])],
  ));
}

describe("public_lots", () => {
  it("lets anyone read lots near a point, closest first", async () => {
    await seed();
    const r = await asUser(null, (c) => c.query("select * from public.public_lots_near(12.9064, 77.5856, 1500, 10)"));
    const ids = r.rows.map((x) => x.id).filter((id: string) => id.startsWith("osm:") && id.includes("90000"));
    expect(ids).toEqual(["osm:node/900001", "osm:way/900002"]);
    expect(r.rows[0].photo_id).toBe("123");
    expect(r.rows[0].distance_m).toBeLessThan(50);
  });

  it("doesn't let drivers or anon write lots", async () => {
    for (const role of [null, "00000000-0000-0000-0000-000000000001"]) {
      await expect(asUser(role, (c) => c.query(
        "insert into public.public_lots (id, vehicle, lat, lng) values ('osm:node/900009', 'car', 12.9, 77.6)",
      ))).rejects.toThrow(/permission denied/);
      await expect(asUser(role, (c) => c.query("update public.public_lots set name = 'x'"))).rejects.toThrow(/permission denied/);
    }
  });

  it("rejects bad ids and points outside Bengaluru", async () => {
    await expect(asService((c) => c.query("insert into public.public_lots (id, vehicle, lat, lng) values ('evil', 'car', 12.9, 77.6)"))).rejects.toThrow();
    await expect(asService((c) => c.query("insert into public.public_lots (id, vehicle, lat, lng) values ('osm:node/1', 'car', 28.6, 77.2)"))).rejects.toThrow();
  });
});
