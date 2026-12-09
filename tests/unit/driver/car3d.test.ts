import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildCar, clipAbove } from "@/components/driver/car3d/build";
import { carSpecFor, DEFAULT_PAINT, PAINT } from "@/components/driver/car3d/spec";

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
