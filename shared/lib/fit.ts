import type { VehicleClass } from "@shared/types/db";

export const CLASS_PLURAL: Record<VehicleClass, string> = {
  two_wheeler: "two-wheelers", hatchback: "hatchbacks", sedan: "sedans", suv: "SUVs", muv: "MUVs",
};

/** "hatchbacks, sedans and SUVs" */
export function classList(classes: VehicleClass[]) {
  const w = classes.map((c) => CLASS_PLURAL[c]);
  return w.length > 1 ? `${w.slice(0, -1).join(", ")} and ${w.at(-1)}` : w[0] ?? "";
}

export interface FitSpace {
  length_cm: number; width_cm: number; max_height_cm: number | null; entrance_width_cm: number | null;
  supported_classes: VehicleClass[];
}
export interface FitVehicle {
  vehicle_class: VehicleClass; length_cm: number | null; width_cm: number | null; height_cm: number | null;
}

/** Gate must be this much wider than the vehicle (same rule as search_parking). */
export const GATE_MARGIN_CM = 20;

/**
 * Reasons a vehicle won't fit a space, in plain words. Empty means it fits.
 * Mirrors the `fit` step of public.search_parking, so search and details agree.
 */
export function fitIssues(space: FitSpace, v: FitVehicle): string[] {
  const out: string[] = [];
  if (!space.supported_classes.includes(v.vehicle_class)) out.push(`Takes ${classList(space.supported_classes)} only`);
  if (v.length_cm != null && space.length_cm < v.length_cm) out.push(`Space is ${v.length_cm - space.length_cm} cm too short`);
  if (v.width_cm != null && space.width_cm < v.width_cm) out.push(`Space is ${v.width_cm - space.width_cm} cm too narrow`);
  if (v.height_cm != null && space.max_height_cm != null && space.max_height_cm < v.height_cm) out.push(`Roof is ${v.height_cm - space.max_height_cm} cm too low`);
  if (v.width_cm != null && space.entrance_width_cm != null && space.entrance_width_cm < v.width_cm + GATE_MARGIN_CM)
    out.push(`Gate is ${space.entrance_width_cm} cm, tight for a ${v.width_cm} cm wide vehicle`);
  return out;
}

/** "4.2 × 2.4 m, 2.1 m high" */
export function spaceSize(s: Pick<FitSpace, "length_cm" | "width_cm" | "max_height_cm">) {
  const m = (cm: number) => (cm / 100).toFixed(1);
  return `${m(s.length_cm)} × ${m(s.width_cm)} m${s.max_height_cm ? `, ${m(s.max_height_cm)} m high` : ""}`;
}
