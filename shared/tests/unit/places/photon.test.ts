import { afterEach, describe, expect, it, vi } from "vitest";
import { dedupePlaces, photonCategory, photonReverse, photonSearch, photonToPlace, type PhotonFeature } from "@shared/lib/photon";
import { osmPlaces } from "@/driver/services/places";

const f = (props: PhotonFeature["properties"], lng = 77.61, lat = 12.93): PhotonFeature => ({ geometry: { type: "Point", coordinates: [lng, lat] }, properties: props });

afterEach(() => vi.unstubAllGlobals());

describe("photonToPlace", () => {
  it("maps a named place with its area", () => {
    expect(photonToPlace(f({ osm_type: "W", osm_id: 42, osm_key: "shop", osm_value: "mall", name: "Test Mall", locality: "Koramangala", city: "Bengaluru" })))
      .toEqual({ id: "osm:W42", name: "Test Mall", secondary: "Koramangala, Bengaluru", category: "shopping", location: { lat: 12.93, lng: 77.61 }, source: "osm" });
  });
  it("names an address from its house number and street", () => {
    const p = photonToPlace(f({ osm_type: "N", osm_id: 7, osm_key: "building", osm_value: "house", housenumber: "14", street: "24th Main", district: "JP Nagar" }));
    expect(p).toMatchObject({ name: "14, 24th Main", secondary: "JP Nagar", category: "address" });
  });
  it("skips features with no name and no coordinates", () => {
    expect(photonToPlace(f({ osm_key: "highway" }))).toBeNull();
    expect(photonToPlace({ geometry: { type: "Point", coordinates: [NaN, NaN] }, properties: { name: "X" } })).toBeNull();
  });
  it("picks categories the destination search uses", () => {
    expect(photonCategory(f({ osm_key: "railway", osm_value: "station", name: "Indiranagar Metro Station" }))).toBe("metro");
    expect(photonCategory(f({ osm_key: "amenity", osm_value: "hospital" }))).toBe("hospital");
    expect(photonCategory(f({ osm_key: "amenity", osm_value: "cafe" }))).toBe("restaurant");
    expect(photonCategory(f({ osm_key: "place", osm_value: "suburb" }))).toBe("area");
    expect(photonCategory(f({ osm_key: "tourism", osm_value: "attraction" }))).toBe("landmark");
  });
});

describe("photonSearch", () => {
  it("asks Photon within Bengaluru, near the point, and dedupes", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ features: [
      f({ osm_type: "W", osm_id: 1, osm_key: "shop", osm_value: "mall", name: "Test Mall" }),
      f({ osm_type: "N", osm_id: 2, osm_key: "shop", osm_value: "mall", name: "Test Mall" }, 77.6101, 12.9301),
    ] })));
    const r = await photonSearch("test mall", { near: { lat: 12.9, lng: 77.6 }, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r).toHaveLength(1);
    const url = new URL(String((fetchImpl.mock.calls[0] as unknown as [string])[0]));
    expect(url.origin + url.pathname).toBe("https://photon.komoot.io/api/");
    expect(url.searchParams.get("bbox")).toBe("77.45,12.83,77.78,13.14");
    expect(url.searchParams.get("lat")).toBe("12.9000");
  });
  it("doesn't call out for one letter", async () => {
    const fetchImpl = vi.fn();
    expect(await photonSearch("a", { fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("reverse geocodes to a neighbourhood name", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ features: [f({ district: "Basavanagudi", name: "Some Road" })] })));
    expect(await photonReverse({ lat: 12.94, lng: 77.57 }, fetchImpl as unknown as typeof fetch)).toBe("Basavanagudi");
  });
  it("dedupePlaces keeps same names that are far apart", () => {
    const a = photonToPlace(f({ osm_type: "N", osm_id: 1, name: "Cafe" }, 77.6, 12.9))!;
    const b = photonToPlace(f({ osm_type: "N", osm_id: 2, name: "Cafe" }, 77.7, 13.0))!;
    expect(dedupePlaces([a, b])).toHaveLength(2);
  });
});

describe("osmPlaces", () => {
  it("puts the curated offline matches first, then OpenStreetMap results", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ features: [f({ osm_type: "N", osm_id: 9, osm_key: "amenity", osm_value: "cafe", name: "Jayanagar Test Cafe" })] }))));
    const r = await osmPlaces.autocomplete("jayanagar");
    expect(r[0].source).toBe("offline");
    expect(r.some((p) => p.source === "osm" && p.name === "Jayanagar Test Cafe")).toBe(true);
  });
  it("falls back to the offline list when Photon can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    const r = await osmPlaces.autocomplete("jayanagar");
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((p) => p.source === "offline")).toBe(true);
    expect(await osmPlaces.reverse({ lat: 12.925, lng: 77.5838 })).toMatch(/Jayanagar/);
  });
});
