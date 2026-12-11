import type { SiteSpace, Vehicle, VehicleType } from "@shared/driver/types";
import { findModel } from "@/content/vehicle-catalog";
import { fitIssues } from "@shared/lib/fit";
import type { VehicleClass } from "@shared/types/db";

/** Typical outer sizes when the model is unknown (cm). Deliberately on the large side. */
const TYPICAL: Record<VehicleType, [number, number, number]> = {
  two_wheeler: [200, 80, 115], hatchback: [390, 175, 160], sedan: [450, 178, 152], suv: [440, 182, 175], other: [450, 180, 180],
};

const toClass = (t: VehicleType): VehicleClass => (t === "other" ? "muv" : t);

export type DimsSource = "vehicle" | "catalog" | "typical";
export interface VehicleDims { length_cm: number; width_cm: number; height_cm: number; source: DimsSource }

type V = Pick<Vehicle, "type" | "make" | "model"> & Partial<Pick<Vehicle, "length_cm" | "width_cm" | "height_cm">>;

/** The vehicle's size: what the driver entered, else the catalog model, else a typical size for its type. */
export function vehicleDims(v: V): VehicleDims {
  if (v.length_cm && v.width_cm) return { length_cm: v.length_cm, width_cm: v.width_cm, height_cm: v.height_cm ?? TYPICAL[v.type][2], source: "vehicle" };
  const m = v.make && v.model ? findModel(v.make, v.model) : null;
  if (m) return { length_cm: m.dims[0], width_cm: m.dims[1], height_cm: m.dims[2], source: "catalog" };
  const [l, w, h] = TYPICAL[v.type];
  return { length_cm: l, width_cm: w, height_cm: h, source: "typical" };
}

export interface SpaceFit { space: SiteSpace; issues: string[]; fits: boolean }
export interface FitResult { dims: VehicleDims; spaces: SpaceFit[]; fits: boolean; best: SiteSpace | null }

/**
 * Does the vehicle fit the site? Same rules as search (`shared/lib/fit.ts`):
 * vehicle type, length, width, roof height, and a gate 20 cm wider than the car.
 */
export function checkFit(v: V, spaces: SiteSpace[], entrance: { width_cm: number; height_cm: number | null }): FitResult {
  const dims = vehicleDims(v);
  const out = spaces.map((space) => {
    const issues = fitIssues(
      { length_cm: space.length_cm, width_cm: space.width_cm, max_height_cm: minNullable(space.height_cm, entrance.height_cm), entrance_width_cm: entrance.width_cm, supported_classes: space.vehicle_types.map(toClass) },
      { vehicle_class: toClass(v.type), length_cm: dims.length_cm, width_cm: dims.width_cm, height_cm: dims.height_cm },
    );
    return { space, issues, fits: issues.length === 0 };
  });
  const best = out.find((f) => f.fits)?.space ?? null;
  return { dims, spaces: out, fits: !!best, best };
}

function minNullable(a: number | null, b: number | null) {
  if (a == null) return b;
  if (b == null) return a;
  return Math.min(a, b);
}

export const metres = (cm: number) => `${(cm / 100).toFixed(1)} m`;
