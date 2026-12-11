import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PublicLot } from "@/lib/osm-parking";
import { databaseLotsNear, publicLotsNear } from "@/lib/osm-parking-source";
import { closestPhoto, fromLotRow, photoBbox, photoPageUrl, photoSearchUrl, toLotRow, type PublicLotRow } from "@/lib/public-lots";

// Test values, not real OSM features or Mapillary images.
const lot: PublicLot = {
  id: "osm:way/42", name: "Test Lot", lat: 12.9001234567, lng: 77.6001234567, vehicle: "car", layout: "surface",
  access: "public", fee: "paid", capacity: 40, operator: null, opening_hours: "24/7",
};

describe("public_lots rows", () => {
  it("makes an upsert row without photo columns, so a re-seed keeps photos", () => {
    const row = toLotRow(lot);
    expect(row).toMatchObject({ id: "osm:way/42", name: "Test Lot", lat: 12.900123, lng: 77.600123, capacity: 40 });
    expect(row).not.toHaveProperty("photo_id");
    expect(Date.parse(row.last_seen_at)).not.toBeNaN();
  });

  it("reads a row back as a lot, with or without a photo", () => {
    const row: PublicLotRow = { ...toLotRow(lot), photo_id: "123", photo_creator: "someone", distance_m: 80 };
    expect(fromLotRow(row)).toMatchObject({ id: "osm:way/42", distance_m: 80, photo: { id: "123", creator: "someone" } });
    expect(fromLotRow({ ...row, photo_id: null }).photo).toBeNull();
  });
});

describe("Mapillary photo lookup", () => {
  it("searches a small box around the lot, with the token kept out of the URL", () => {
    const [w, s, e, n] = photoBbox(lot).split(",").map(Number);
    expect(w).toBeLessThan(lot.lng); expect(e).toBeGreaterThan(lot.lng);
    expect(s).toBeLessThan(lot.lat); expect(n).toBeGreaterThan(lot.lat);
    expect(n - s).toBeCloseTo(120 / 111_320, 4);
    expect(photoSearchUrl(lot)).not.toMatch(/access_token/);
  });

  it("picks the closest photo within 60 m and ignores the rest", () => {
    const near = { id: "1", computed_geometry: { coordinates: [77.6003, 12.9003] as [number, number] }, creator: { username: "a" } };
    const nearer = { id: "2", geometry: { coordinates: [77.6001, 12.9001] as [number, number] } };
    const far = { id: "3", computed_geometry: { coordinates: [77.61, 12.91] as [number, number] } };
    const bad = { id: "x/../y", computed_geometry: { coordinates: [77.6001, 12.9001] as [number, number] } };
    expect(closestPhoto([near, far, nearer, bad], lot)).toEqual({ id: "2", creator: null });
    expect(closestPhoto([far], lot)).toBeNull();
    expect(photoPageUrl("2")).toBe("https://www.mapillary.com/app/?pKey=2");
  });
});

function fakeDb(rows: PublicLotRow[] | null, count = rows?.length ?? 0) {
  return {
    rpc: async () => (rows ? { data: rows, error: null } : { data: null, error: { message: "missing" } }),
    from: () => ({ select: async () => ({ count }) }),
  } as unknown as SupabaseClient;
}

describe("lots from the database", () => {
  const row: PublicLotRow = { ...toLotRow(lot), photo_id: "9", photo_creator: null, distance_m: 12 };
  const noFetch = (async () => { throw new Error("should not call Overpass"); }) as unknown as typeof fetch;

  it("uses the table when it has lots nearby", async () => {
    const r = await publicLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, noFetch, fakeDb([row]));
    expect(r.source).toBe("database");
    expect(r.lots[0]).toMatchObject({ id: "osm:way/42", photo: { id: "9" } });
  });

  it("answers empty when the table is seeded but nothing is nearby", async () => {
    expect(await databaseLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, fakeDb([], 5000))).toEqual([]);
  });

  it("falls back when the table is empty, missing or not set up", async () => {
    expect(await databaseLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, fakeDb([], 0))).toBeNull();
    expect(await databaseLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, fakeDb(null))).toBeNull();
    expect(await databaseLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, null)).toBeNull();
  });
});
