import { DEFAULT_CENTER, RULES } from "@shared/driver/config";
import type { VehicleType } from "@shared/driver/types";
import { VEHICLE_TYPES } from "@shared/driver/types";
import { ceilToSlot } from "@shared/driver/lib/time";

/** A planned trip: where, when, which vehicle. Lives in the URL so screens can be shared and refreshed. */
export interface Trip {
  dest: { name: string; lat: number; lng: number } | null;
  start: string; // ISO
  end: string; // ISO
  vehicleId: string | null;
  vehicleType: VehicleType | null;
}

export function defaultTrip(now = Date.now()): Trip {
  const start = ceilToSlot(now + 5 * 60_000, RULES.slotMinutes);
  return { dest: null, start: new Date(start).toISOString(), end: new Date(start + 2 * 3_600_000).toISOString(), vehicleId: null, vehicleType: null };
}

const num = (v: string | null) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

export function tripFromParams(sp: URLSearchParams, now = Date.now()): Trip {
  const d = defaultTrip(now);
  const lat = num(sp.get("lat")), lng = num(sp.get("lng"));
  const name = sp.get("dest");
  const s = Date.parse(sp.get("start") ?? ""), e = Date.parse(sp.get("end") ?? "");
  const validTimes = !Number.isNaN(s) && !Number.isNaN(e) && e > s && e > now;
  const vt = sp.get("vtype");
  return {
    dest: lat != null && lng != null ? { name: name || "Pinned location", lat, lng } : null,
    start: validTimes ? new Date(s).toISOString() : d.start,
    end: validTimes ? new Date(e).toISOString() : d.end,
    vehicleId: sp.get("vehicle") || null,
    vehicleType: vt && (VEHICLE_TYPES as readonly string[]).includes(vt) ? (vt as VehicleType) : null,
  };
}

export function tripToParams(t: Trip, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  if (t.dest) {
    p.set("dest", t.dest.name);
    p.set("lat", t.dest.lat.toFixed(5));
    p.set("lng", t.dest.lng.toFixed(5));
  }
  p.set("start", t.start);
  p.set("end", t.end);
  if (t.vehicleId) p.set("vehicle", t.vehicleId);
  if (t.vehicleType) p.set("vtype", t.vehicleType);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p.toString();
}

export const fallbackDest = { name: DEFAULT_CENTER.name, lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng };
