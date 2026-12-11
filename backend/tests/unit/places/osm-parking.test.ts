import { afterEach, describe, expect, it, vi } from "vitest";
import { BENGALURU_BBOX, directionsUrl, lotLabel, lotsNear, overpassQuery, slimElement, toPublicLot, toPublicLots, type OsmElement } from "@shared/lib/osm-parking";
import { liveLotsAround, publicLotsNear, resetPublicLotsCache } from "@backend/lib/osm-parking-source";
import snapshot from "@backend/content/osm-parking.json";

// Shaped like Overpass "out center tags" output. Ids and coordinates are test values, not real OSM features.
const elements: OsmElement[] = [
  { type: "node", id: 1, lat: 12.9001, lon: 77.6001, tags: { amenity: "parking", name: "Test Mall Parking", fee: "yes", access: "customers", parking: "multi-storey", capacity: "300" } },
  { type: "way", id: 2, center: { lat: 12.905, lon: 77.6 }, tags: { amenity: "parking", fee: "no", parking: "surface" } },
  { type: "way", id: 3, center: { lat: 12.9002, lon: 77.6002 }, tags: { amenity: "parking", access: "private", name: "Apartment residents" } },
  { type: "node", id: 4, lat: 12.9003, lon: 77.6003, tags: { amenity: "motorcycle_parking", capacity: "lots" } },
  { type: "relation", id: 5, tags: { amenity: "parking" } },
  { type: "node", id: 6, lat: 12.95, lon: 77.65, tags: { amenity: "fuel" } },
  { type: "node", id: 1, lat: 12.9001, lon: 77.6001, tags: { amenity: "parking" } },
];

afterEach(() => resetPublicLotsCache());

describe("toPublicLot", () => {
  it("reads name, fee, access, layout and capacity from OSM tags", () => {
    expect(toPublicLot(elements[0])).toEqual({
      id: "osm:node/1", name: "Test Mall Parking", lat: 12.9001, lng: 77.6001, vehicle: "car", layout: "multi_storey",
      access: "customers", fee: "paid", capacity: 300, operator: null, opening_hours: null, photos: [],
    });
    expect(toPublicLot(elements[1])).toMatchObject({ id: "osm:way/2", lat: 12.905, lng: 77.6, fee: "free", layout: "surface", access: "public", name: null });
    expect(toPublicLot(elements[3])).toMatchObject({ vehicle: "two_wheeler", capacity: null, fee: "unknown" });
  });
  it("drops private lots, features without a position, other amenities and duplicates", () => {
    expect(toPublicLot(elements[2])).toBeNull();
    expect(toPublicLot(elements[4])).toBeNull();
    expect(toPublicLot(elements[5])).toBeNull();
    expect(toPublicLots(elements).map((l) => l.id)).toEqual(["osm:node/1", "osm:way/2", "osm:node/4"]);
  });
});

describe("lotsNear", () => {
  it("keeps lots in the radius, closest first, with distances", () => {
    const lots = toPublicLots(elements);
    const near = lotsNear(lots, { lat: 12.9, lng: 77.6 }, 300);
    expect(near.map((l) => l.id)).toEqual(["osm:node/1", "osm:node/4"]);
    expect(near[0].distance_m).toBeLessThan(30);
    expect(lotsNear(lots, { lat: 12.9, lng: 77.6 }, 1000, 1)).toHaveLength(1);
  });
});

describe("overpass helpers", () => {
  it("builds bbox and around queries for both kinds of parking", () => {
    const q = overpassQuery({ bbox: BENGALURU_BBOX });
    expect(q).toContain('nwr["amenity"="parking"](12.83,77.45,13.14,77.78)');
    expect(q).toContain('nwr["amenity"="motorcycle_parking"]');
    expect(q).toMatch(/out center tags;$/);
    expect(overpassQuery({ around: { lat: 12.9, lng: 77.6, radiusM: 1500.4 } }, 15)).toContain("(around:1500,12.90000,77.60000)");
  });
  it("slims elements to a point and the tags the app reads", () => {
    expect(slimElement({ type: "way", id: 9, center: { lat: 12.1234567, lon: 77.7654321 }, tags: { amenity: "parking", name: "X", "addr:street": "Y" } }))
      .toEqual({ type: "way", id: 9, lat: 12.123457, lon: 77.765432, tags: { amenity: "parking", name: "X" } });
    expect(slimElement({ type: "relation", id: 1 })).toBeNull();
  });
  it("labels unnamed lots by what they are, and links directions by coordinates", () => {
    expect(lotLabel(toPublicLot(elements[1])!)).toBe("Public parking");
    expect(lotLabel(toPublicLot(elements[3])!)).toBe("Two-wheeler parking");
    expect(directionsUrl({ lat: 12.9, lng: 77.6 })).toBe("https://www.google.com/maps/dir/?api=1&destination=12.900000,77.600000");
  });
});

describe("publicLotsNear", () => {
  it("ships an empty snapshot until npm run data:osm-parking fills it", () => {
    expect(Array.isArray(snapshot.elements)).toBe(true);
  });
  it("falls back to a live Overpass lookup, cached per area", async () => {
    if (snapshot.elements.length) return; // a saved snapshot answers instead
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ elements }), { status: 200 }));
    const r = await publicLotsNear({ lat: 12.9, lng: 77.6 }, 500, 10, fetchImpl as unknown as typeof fetch);
    expect(r.source).toBe("live");
    expect(r.lots.map((l) => l.id)).toEqual(["osm:node/1", "osm:node/4"]);
    await publicLotsNear({ lat: 12.9004, lng: 77.6004 }, 500, 10, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const body = String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(decodeURIComponent(body)).toContain("around:");
  });
  it("reports unavailable when Overpass fails, without throwing", async () => {
    if (snapshot.elements.length) return;
    const down = vi.fn(async () => { throw new TypeError("network down"); });
    expect(await liveLotsAround({ lat: 12.9, lng: 77.6 }, 500, down as unknown as typeof fetch)).toBeNull();
    const busy = vi.fn(async () => new Response("rate limited", { status: 429 }));
    expect(await publicLotsNear({ lat: 12.97, lng: 77.64 }, 500, 10, busy as unknown as typeof fetch)).toEqual({ lots: [], source: "unavailable" });
  });
});
