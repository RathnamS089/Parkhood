import { describe, expect, it } from "vitest";
import { lotPrefillParams, parseLotPrefill, prefillQuery } from "@/lib/lot-prefill";
import type { PublicLot } from "@/lib/osm-parking";

// Test values, not a real OSM feature.
const lot: PublicLot = {
  id: "osm:way/123456", name: "Test Lot Parking", lat: 12.977612, lng: 77.581234,
  vehicle: "car", layout: "multi_storey", access: "public", fee: "paid", capacity: 500, operator: null, opening_hours: null,
};

describe("lot prefill", () => {
  it("round-trips a lot through the query string", () => {
    const p = parseLotPrefill(new URLSearchParams(lotPrefillParams(lot).toString()));
    expect(p).toEqual({ lotId: "osm:way/123456", lat: 12.977612, lng: 77.581234, name: "Test Lot Parking", capacity: 500 });
  });

  it("uses a descriptive label for unnamed lots and leaves out unknown capacity", () => {
    const sp = lotPrefillParams({ ...lot, name: null, capacity: null, vehicle: "two_wheeler" });
    expect(sp.get("name")).toBe("Two-wheeler parking");
    expect(sp.has("cap")).toBe(false);
  });

  it("reads Next.js searchParams objects, including arrays", () => {
    expect(parseLotPrefill({ lot: ["osm:node/9"], lat: "12.9", lng: "77.6", name: "Lot" })?.lotId).toBe("osm:node/9");
  });

  it("rejects bad ids and points outside Bengaluru", () => {
    expect(parseLotPrefill({ lot: "javascript:alert(1)", lat: "12.9", lng: "77.6" })).toBeNull();
    expect(parseLotPrefill({ lot: "osm:way/1", lat: "28.6", lng: "77.2" })).toBeNull();
    expect(parseLotPrefill({ lot: "osm:way/1", lat: "abc", lng: "77.6" })).toBeNull();
    expect(parseLotPrefill({})).toBeNull();
  });

  it("cleans the name and ignores a silly capacity", () => {
    const p = parseLotPrefill({ lot: "osm:way/1", lat: "12.9", lng: "77.6", name: "  <b>Lot</b>\n  A ".concat("x".repeat(200)), cap: "-4" });
    expect(p?.name.startsWith("bLot/b A")).toBe(true);
    expect(p?.name.length).toBe(120);
    expect(p?.capacity).toBeNull();
  });

  it("builds the wizard query, empty when there is no lot", () => {
    expect(prefillQuery(null)).toBe("");
    const q = prefillQuery({ lotId: "osm:way/1", lat: 12.9, lng: 77.6, name: "A & B", capacity: 20 });
    expect(q.startsWith("&")).toBe(true);
    expect(parseLotPrefill(new URLSearchParams(q.slice(1)))).toEqual({ lotId: "osm:way/1", lat: 12.9, lng: 77.6, name: "A & B", capacity: 20 });
  });
});
