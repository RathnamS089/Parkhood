import { z } from "zod";

/** Query params for /api/search and the explore page URL. */
export const searchParamsSchema = z.object({
  lat: z.coerce.number().min(12.6).max(13.4),
  lng: z.coerce.number().min(77.2).max(78.0),
  q: z.string().max(120).optional(),
  radius: z.coerce.number().int().min(100).max(5000).default(1500),
  start: z.iso.datetime({ offset: true }).optional(),
  end: z.iso.datetime({ offset: true }).optional(),
  vehicle: z.uuid().optional(),
  max: z.coerce.number().int().min(500).max(100000).optional(),
  covered: z.stringbool().optional(),
  ev: z.stringbool().optional(),
  cctv: z.stringbool().optional(),
  guard: z.stringbool().optional(),
  instant: z.stringbool().optional(),
}).refine((p) => (p.start == null) === (p.end == null) && (!p.start || new Date(p.end!) > new Date(p.start)), {
  message: "Choose a start and an end time", path: ["end"],
});
export type SearchParams = z.infer<typeof searchParamsSchema>;

export interface SearchResult {
  property_id: string;
  title: string;
  locality: string | null;
  property_type: string;
  approx_lat: number;
  approx_lng: number;
  distance_m: number;
  walk_min: number;
  hourly_paise: number;
  fee_paise: number | null;
  covered: boolean;
  ev_charging: boolean;
  cctv: boolean;
  security_guard: boolean;
  lighting: boolean;
  gated: boolean;
  instant_book: boolean;
  is_demo: boolean;
  cover_url: string | null;
  fitting_spaces: number;
  free_spaces: number;
}

/** Next half hour, Bengaluru time irrelevant (UTC offsets are whole/half hours). */
export function nextHalfHour(from = new Date()) {
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d;
}

/** Start time from a URL param: kept if valid and not in the past (15 min grace), else the next half hour. */
export function startFromParam(param: string | undefined, now = Date.now()) {
  const t = param ? Date.parse(param) : NaN;
  return !Number.isNaN(t) && t > now - 15 * 60_000 ? new Date(t) : nextHalfHour(new Date(now));
}
