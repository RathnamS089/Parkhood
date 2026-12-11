import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildCar, clipAbove } from "@/components/driver/car3d/build";
import { carSpecFor, DEFAULT_PAINT, PAINT } from "@/components/driver/car3d/spec";
import { repaintPixels } from "@/components/driver/car3d/models";

describe("carSpecFor", () => {
  it("uses the catalog model's size and the vehicle's colour", () => {
    const s = carSpecFor({ type: "hatchback", make: "Maruti Suzuki", model: "Swift", colour: "Red", fuel: "petrol" });
    expect(s.style).toBe("hatchback");
    expect(s.length).toBeGreaterThan(3.7);
    expect(s.length).toBeLessThan(4.0);
    expect(s.paint).toBe(PAINT.Red);
    expect(s.electric).toBe(false);
  });
  it("tells scooters from motorcycles and maps other to MUV", () => {
    expect(carSpecFor({ type: "two_wheeler", make: "Honda", model: "Activa 6G", colour: null }).style).toBe("scooter");
    expect(carSpecFor({ type: "two_wheeler", make: "Royal Enfield", model: "Classic 350", colour: null }).style).toBe("motorcycle");
    expect(carSpecFor({ type: "other", make: null, model: null, colour: null }).style).toBe("muv");
  });
  it("falls back to the house colour and marks EVs", () => {
    const s = carSpecFor({ type: "suv", make: null, model: null, colour: null, fuel: "electric" });
    expect(s.paint).toBe(DEFAULT_PAINT);
    expect(s.electric).toBe(true);
    expect(s.key).toContain("ev");
  });
});

describe("buildCar", () => {
  it("clips a profile at the beltline", () => {
    const out = clipAbove([[0, 0], [0, 1], [1, 1], [1, 0]], 0.5);
    expect(out.every(([, y]) => y >= 0.5)).toBe(true);
    expect(out).toHaveLength(4);
  });
  for (const type of ["hatchback", "sedan", "suv", "other"] as const) {
    it(`builds a ${type} close to its real size`, () => {
      const spec = carSpecFor({ type, make: null, model: null, colour: "Blue" });
      const size = new THREE.Box3().setFromObject(buildCar(spec)).getSize(new THREE.Vector3());
      expect(size.x).toBeGreaterThan(spec.length * 0.97);
      expect(size.x).toBeLessThan(spec.length * 1.06);
      expect(size.z).toBeGreaterThan(spec.width * 0.9);
      expect(size.z).toBeLessThan(spec.width * 1.12);
      expect(size.y).toBeGreaterThan(spec.height * 0.9);
      expect(size.y).toBeLessThan(spec.height * 1.08);
    });
  }
  it("builds two-wheelers within their length", () => {
    for (const model of ["Activa 6G", "Classic 350"]) {
      const spec = carSpecFor({ type: "two_wheeler", make: null, model, colour: null });
      const size = new THREE.Box3().setFromObject(buildCar(spec)).getSize(new THREE.Vector3());
      expect(size.x).toBeLessThan(spec.length * 1.08);
      expect(size.x).toBeGreaterThan(spec.length * 0.8);
    }
  });
});

describe("repaintPixels", () => {
  const fill = (cells: [number, number, number, number][]) => {
    const px = new Uint8ClampedArray(cells.reduce((n, c) => n + c[3], 0) * 4);
    let o = 0;
    for (const [r, g, b, count] of cells) for (let i = 0; i < count; i++) { px.set([r, g, b, 255], o); o += 4; }
    return px;
  };
  it("repaints the factory colour and leaves trims and chrome", () => {
    const px = fill([[230, 210, 20, 400], [20, 20, 20, 100], [240, 240, 240, 100]]);
    repaintPixels(px, [200, 30, 40]);
    expect([...px.slice(0, 3)]).toEqual([200, 30, 40]);
    expect([...px.slice(400 * 4, 400 * 4 + 3)]).toEqual([20, 20, 20]);
    expect([...px.slice(500 * 4, 500 * 4 + 3)]).toEqual([240, 240, 240]);
  });
  it("repaints a black factory paint by brightness", () => {
    const px = fill([[55, 55, 55, 400], [12, 12, 12, 100], [245, 245, 245, 100]]);
    repaintPixels(px, [200, 30, 40]);
    expect(px[0]).toBeGreaterThan(120);
    expect(px[1]).toBeLessThan(40);
    expect([...px.slice(400 * 4, 400 * 4 + 3)]).toEqual([12, 12, 12]);
    expect([...px.slice(500 * 4, 500 * 4 + 3)]).toEqual([245, 245, 245]);
  });
  it("follows a hue hint for pale paint", () => {
    const px = fill([[190, 225, 210, 300], [235, 110, 70, 300]]);
    repaintPixels(px, [40, 80, 200], { hue: 155, minSat: 0.08 });
    expect(px[2]).toBeGreaterThan(px[0]);
    expect([...px.slice(300 * 4, 300 * 4 + 3)]).toEqual([235, 110, 70]);
  });
});
