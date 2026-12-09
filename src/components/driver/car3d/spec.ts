/**
 * What a 3D car looks like, derived from the driver's vehicle: body style
 * from the type, size from the model's published dimensions (vehicle
 * catalog), paint from the colour. Pure data, no three.js, so it is cheap to
 * import and easy to test. The models are generic shapes drawn in code: no
 * brand logos, badges or licensed 3D assets.
 */
import { vehicleDims } from "@/driver/lib/fit";
import type { Vehicle, VehicleType } from "@/driver/types";

export type BodyStyle = "hatchback" | "sedan" | "suv" | "muv" | "scooter" | "motorcycle";

export interface CarSpec {
  style: BodyStyle;
  /** Metres. */
  length: number;
  width: number;
  height: number;
  paint: string;
  electric: boolean;
  /** Stable key for caching snapshots. */
  key: string;
}

export const PAINT: Record<string, string> = {
  White: "#f1f1ee", Silver: "#bfc4c9", Grey: "#6b7178", Black: "#1c1e21", Red: "#c4202b", Blue: "#2a5db0",
  Brown: "#6b4a32", Beige: "#d6c4a1", Green: "#2f7d4f", Yellow: "#e6b822", Orange: "#e2691f", Maroon: "#6d1b2a",
};
export const DEFAULT_PAINT = "#12b886";

const SCOOTERS = /activa|dio|jupiter|ntorq|access|fascino|ray|pleasure|maestro|burgman|chetak|ather|ola|iqube|vida|zest|destini|aerox|avenis|xoom/i;

function styleFor(type: VehicleType, model: string | null, lengthCm: number): BodyStyle {
  if (type === "two_wheeler") return (model && SCOOTERS.test(model)) || lengthCm < 192 ? "scooter" : "motorcycle";
  if (type === "other") return "muv";
  return type;
}

type V = Pick<Vehicle, "type" | "make" | "model" | "colour"> & Partial<Pick<Vehicle, "fuel" | "length_cm" | "width_cm" | "height_cm">>;

export function carSpecFor(v: V): CarSpec {
  const d = vehicleDims(v);
  const style = styleFor(v.type, v.model, d.length_cm);
  const paint = (v.colour && PAINT[v.colour]) || DEFAULT_PAINT;
  const electric = v.fuel === "electric";
  const spec = { style, length: d.length_cm / 100, width: d.width_cm / 100, height: d.height_cm / 100, paint, electric };
  return { ...spec, key: `${style}:${d.length_cm}x${d.width_cm}x${d.height_cm}:${paint}:${electric ? "ev" : "ice"}` };
}

export const STYLE_LABEL: Record<BodyStyle, string> = {
  hatchback: "Hatchback", sedan: "Sedan", suv: "SUV", muv: "MUV", scooter: "Scooter", motorcycle: "Motorcycle",
};
