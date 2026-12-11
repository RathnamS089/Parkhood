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

  it("returns stored street photos and lists lots with photos first among close ones", async () => {
    await seed();
    const photos = [{ id: "555", path: "node-900001/555.jpg", creator: "tester", captured_at: null, heading: 10, distance_m: 12 }];
    await asService((c) => c.query("update public.public_lots set photos = $1::jsonb where id = 'osm:way/900002'", [JSON.stringify(photos)]));
    try {
      const r = await asUser(null, (c) => c.query("select id, photos from public.public_lots_near(12.9064, 77.5856, 1500, 10)"));
      const mine = r.rows.filter((x) => x.id.includes("90000"));
      expect(mine.map((x) => x.id)).toEqual(["osm:node/900001", "osm:way/900002"]);
      expect(mine[1].photos).toEqual(photos);
      expect(mine[0].photos).toEqual([]);
      // Same 100 m band: the lot with photos comes first.
      const near = await asUser(null, (c) => c.query("select id from public.public_lots_near(12.9067, 77.5858, 1500, 10)"));
      expect(near.rows.map((x) => x.id).filter((id: string) => id.includes("90000"))).toEqual(["osm:way/900002", "osm:node/900001"]);
    } finally {
      await asService((c) => c.query("update public.public_lots set photos = '[]' where id = 'osm:way/900002'"));
    }
  });

  it("keeps the photo list short and an array", async () => {
    const many = JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ id: String(i), path: `way-1/${i}.jpg` })));
    await expect(asService((c) => c.query("update public.public_lots set photos = $1::jsonb where id = 'osm:node/900001'", [many]))).rejects.toThrow(/public_lots_photos_shape/);
    await expect(asService((c) => c.query(`update public.public_lots set photos = '{"a":1}'::jsonb where id = 'osm:node/900001'`))).rejects.toThrow(/public_lots_photos_shape/);
  });

  it("has a public bucket for lot photos that only the service role writes", async () => {
    const b = await asService((c) => c.query("select public, allowed_mime_types from storage.buckets where id = 'public-lot-photos'"));
    expect(b.rows[0]).toMatchObject({ public: true, allowed_mime_types: ["image/jpeg"] });
    await expect(asUser("00000000-0000-0000-0000-000000000001", (c) => c.query(
      "insert into storage.objects (bucket_id, name) values ('public-lot-photos', 'way-1/1.jpg')",
    ))).rejects.toThrow();
  });

  it("rejects bad ids and points outside Bengaluru", async () => {
    await expect(asService((c) => c.query("insert into public.public_lots (id, vehicle, lat, lng) values ('evil', 'car', 12.9, 77.6)"))).rejects.toThrow();
    await expect(asService((c) => c.query("insert into public.public_lots (id, vehicle, lat, lng) values ('osm:node/1', 'car', 28.6, 77.2)"))).rejects.toThrow();
  });
});
