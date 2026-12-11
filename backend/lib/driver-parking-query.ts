import { z } from "zod";
import { VEHICLE_TYPES } from "@shared/driver/types";

const bool = z.stringbool().optional();
const lat = z.coerce.number().min(12.6).max(13.4);
const lng = z.coerce.number().min(77.2).max(78.0);

/** GET /api/driver/parking/search query (docs/driver-api-contract.md). */
export const driverSearchSchema = z.object({
  lat, lng,
  q: z.string().max(120).optional(),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }),
  vehicle_type: z.enum(VEHICLE_TYPES).optional(),
  radius_m: z.coerce.number().int().min(100).max(5000).default(3000),
  max_hourly_paise: z.coerce.number().int().min(500).max(100000).optional(),
  max_distance_m: z.coerce.number().int().min(100).max(5000).optional(),
  covered: bool, cctv: bool, verified: bool, available_now: bool,
  sort: z.enum(["recommended", "distance", "price", "rating"]).default("recommended"),
}).refine((p) => Date.parse(p.ends_at) > Date.parse(p.starts_at), { message: "Departure must be after arrival.", path: ["ends_at"] });

/** Query for nearby / recommended. */
export const nearSchema = z.object({ lat, lng, limit: z.coerce.number().int().min(1).max(30).default(6) });
