import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PublicLot } from "@shared/lib/osm-parking";
import { lotIdFromSlug, lotSlug } from "@shared/lib/osm-parking";
import { databaseLotsNear, publicLotById, publicLotsNear } from "@backend/lib/osm-parking-source";
import {
  bearing, fromLotRow, lotPhotoPath, lotPhotoUrl, photoBbox, photoPageUrl, photoSearchUrl, pickLotPhotos, toLotRow,
  type MapillaryImage, type PublicLotRow,
} from "@shared/lib/public-lots";

// Test values, not real OSM features or Mapillary images.
const lot: PublicLot = {
  id: "osm:way/42", name: "Test Lot", lat: 12.9001234567, lng: 77.6001234567, vehicle: "car", layout: "surface",
  access: "public", fee: "paid", capacity: 40, operator: null, opening_hours: "24/7", photos: [],
};
const SB = "https://abc.supabase.co";

describe("public_lots rows", () => {
  it("makes an upsert row without photo columns, so a re-seed keeps photos", () => {
    const row = toLotRow(lot);
    expect(row).toMatchObject({ id: "osm:way/42", name: "Test Lot", lat: 12.900123, lng: 77.600123, capacity: 40 });
    expect(row).not.toHaveProperty("photo_id");
    expect(row).not.toHaveProperty("photos");
    expect(Date.parse(row.last_seen_at)).not.toBeNaN();
  });

  it("reads stored photos back as Storage links, best first", () => {
    const row: PublicLotRow = {
      ...toLotRow(lot), distance_m: 80, photo_id: "123", photo_creator: "someone",
      photos: [
        { id: "123", path: "way-42/123.jpg", creator: "someone", captured_at: "2025-03-01T00:00:00.000Z", heading: 90, distance_m: 12 },
        { id: "124", path: "way-42/124.jpg", creator: null, captured_at: null, heading: null, distance_m: 30 },
        // Never trusted: a path outside the lot's folder shape.
        { id: "125", path: "../secret.jpg", creator: null, captured_at: null, heading: null, distance_m: 5 },
      ],
    };
    const l = fromLotRow(row, SB);
    expect(l).toMatchObject({ id: "osm:way/42", distance_m: 80 });
    expect(l.photos.map((p) => p.url)).toEqual([
      `${SB}/storage/v1/object/public/public-lot-photos/way-42/123.jpg`,
      `${SB}/storage/v1/object/public/public-lot-photos/way-42/124.jpg`,
    ]);
    expect(l.photos[0]).toMatchObject({ id: "123", creator: "someone", heading: 90, distance_m: 12 });
  });

  it("falls back to the Mapillary redirect for lots seeded before photos were stored", () => {
    const row: PublicLotRow = { ...toLotRow(lot), photo_id: "123", photo_creator: "someone", photos: [] };
    expect(fromLotRow(row, SB).photos).toEqual([{ id: "123", url: "/api/public-parking/photo/123", creator: "someone" }]);
    expect(fromLotRow({ ...row, photo_id: null }, SB).photos).toEqual([]);
  });

  it("turns lot ids into page slugs and back, refusing anything else", () => {
    expect(lotSlug("osm:way/42")).toBe("way-42");
    expect(lotIdFromSlug("way-42")).toBe("osm:way/42");
    expect(lotIdFromSlug("relation-7")).toBe("osm:relation/7");
    for (const bad of ["way/42", "evil-1", "way-", "node-1.5", "way-42;drop"]) expect(lotIdFromSlug(bad)).toBeNull();
    expect(lotPhotoPath("way-42", "123")).toBe("way-42/123.jpg");
    expect(lotPhotoUrl(`${SB}/`, "way-42/1.jpg")).toBe(`${SB}/storage/v1/object/public/public-lot-photos/way-42/1.jpg`);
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

  it("asks Mapillary for the heading, date and picture of each photo", () => {
    const url = photoSearchUrl(lot);
    for (const f of ["compass_angle", "computed_compass_angle", "captured_at", "is_pano", "thumb_1024_url"]) expect(url).toContain(f);
  });

  it("works out compass bearings", () => {
    expect(bearing({ lat: 12.9, lng: 77.6 }, { lat: 12.91, lng: 77.6 })).toBeCloseTo(0, 0);
    expect(bearing({ lat: 12.9, lng: 77.6 }, { lat: 12.9, lng: 77.61 })).toBeCloseTo(90, 0);
    expect(bearing({ lat: 12.9, lng: 77.6 }, { lat: 12.89, lng: 77.6 })).toBeCloseTo(180, 0);
  });

  // A camera ~33 m south of the lot (lot is at bearing 0 from it).
  const south = { lat: lot.lat - 0.0003, lng: lot.lng };
  const img = (id: string, at: { lat: number; lng: number }, extra: Partial<MapillaryImage> = {}): MapillaryImage => ({
    id, computed_geometry: { coordinates: [at.lng, at.lat] }, thumb_1024_url: `https://img.example/${id}.jpg`, captured_at: Date.parse("2025-01-01"), ...extra,
  });
  const NOW = Date.parse("2026-01-01");

  it("prefers photos taken facing the lot, then the closest", () => {
    const facing = img("1", south, { compass_angle: 10 });
    const away = img("2", { lat: south.lat + 0.00005, lng: south.lng }, { compass_angle: 180 });
    const picks = pickLotPhotos([away, facing], lot, 3, NOW);
    expect(picks.map((p) => p.id)).toEqual(["1", "2"]);
    expect(picks[0]).toMatchObject({ heading: 10, captured_at: "2025-01-01T00:00:00.000Z", thumb_url: "https://img.example/1.jpg" });
    expect(picks[0].distance_m).toBeGreaterThan(25);
    expect(picks[0].distance_m).toBeLessThan(40);
  });

  it("drops panoramas, far photos, bad ids, missing pictures and near-duplicates", () => {
    const good = img("1", south, { compass_angle: 0 });
    const twin = img("2", { lat: south.lat - 0.00001, lng: south.lng }, { compass_angle: 5 });
    const otherSide = img("3", { lat: lot.lat + 0.0003, lng: lot.lng }, { compass_angle: 180 });
    const pano = img("4", south, { is_pano: true });
    const far = img("5", { lat: lot.lat + 0.01, lng: lot.lng }, { compass_angle: 180 });
    const badId = img("x/../y", south, { compass_angle: 0 });
    const noPicture = img("6", south, { compass_angle: 0, thumb_1024_url: undefined });
    const plainHttp = img("7", south, { compass_angle: 0, thumb_1024_url: "http://img.example/7.jpg" });
    const picks = pickLotPhotos([good, twin, otherSide, pano, far, badId, noPicture, plainHttp], lot, 3, NOW);
    expect(picks.map((p) => p.id)).toEqual(["1", "3"]);
    expect(pickLotPhotos([far, pano], lot, 3, NOW)).toEqual([]);
    expect(pickLotPhotos([good, otherSide], lot, 1, NOW).map((p) => p.id)).toEqual(["1"]);
    expect(photoPageUrl("2")).toBe("https://www.mapillary.com/app/?pKey=2");
  });
});

function fakeDb(rows: PublicLotRow[] | null, count = rows?.length ?? 0) {
  return {
    rpc: async () => (rows ? { data: rows, error: null } : { data: null, error: { message: "missing" } }),
    from: () => ({
      select: (_cols: string, opts?: { head?: boolean }) => (opts?.head
        ? Promise.resolve({ count })
        : { eq: (_k: string, v: string) => ({ maybeSingle: async () => ({ data: rows?.find((r) => r.id === v) ?? null, error: null }) }) }),
    }),
  } as unknown as SupabaseClient;
}

describe("lots from the database", () => {
  const row: PublicLotRow = { ...toLotRow(lot), photo_id: "9", photo_creator: null, photos: [], distance_m: 12 };
  const noFetch = (async () => { throw new Error("should not call Overpass"); }) as unknown as typeof fetch;

  it("uses the table when it has lots nearby", async () => {
    const r = await publicLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, noFetch, fakeDb([row]));
    expect(r.source).toBe("database");
    expect(r.lots[0]).toMatchObject({ id: "osm:way/42", photos: [{ id: "9" }] });
  });

  it("finds one lot by id, with the distance from the destination", async () => {
    const found = await publicLotById("osm:way/42", { lat: 12.9, lng: 77.6 }, fakeDb([row]));
    expect(found).toMatchObject({ id: "osm:way/42", photos: [{ id: "9" }] });
    expect(found!.distance_m).toBeGreaterThan(5);
    expect(found!.distance_m).toBeLessThan(30);
    expect(await publicLotById("osm:way/1", null, fakeDb([row]))).toBeNull();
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
