import type { ParkingSummary, SearchFilters, SortKey } from "@shared/driver/types";

export function applyFilters(items: ParkingSummary[], f: SearchFilters): ParkingSummary[] {
  return items.filter((p) =>
    (f.max_hourly_paise == null || p.hourly_paise <= f.max_hourly_paise) &&
    (f.max_distance_m == null || (p.distance_m ?? 0) <= f.max_distance_m) &&
    (!f.covered || p.covered) &&
    (!f.cctv || p.cctv) &&
    (!f.verified || p.verified) &&
    (!f.available_now || p.available_now) &&
    (!f.vehicle_type || p.vehicle_types.includes(f.vehicle_type)),
  );
}

/** Recommended: available first, then a blend of walk time, rating and price. */
function score(p: ParkingSummary) {
  const avail = p.availability === "available" ? 0 : p.availability === "limited" ? 40 : 400;
  const walk = (p.walk_minutes ?? 10) * 4;
  const rating = p.rating ? (5 - p.rating) * 12 : 18;
  const price = p.hourly_paise / 500;
  return avail + walk + rating + price + (p.verified ? 0 : 10);
}

export function sortResults(items: ParkingSummary[], key: SortKey): ParkingSummary[] {
  const out = [...items];
  const by = {
    recommended: (a: ParkingSummary, b: ParkingSummary) => score(a) - score(b),
    distance: (a: ParkingSummary, b: ParkingSummary) => (a.distance_m ?? 0) - (b.distance_m ?? 0),
    price: (a: ParkingSummary, b: ParkingSummary) => a.hourly_paise - b.hourly_paise,
    rating: (a: ParkingSummary, b: ParkingSummary) => (b.rating ?? 0) - (a.rating ?? 0) || b.review_count - a.review_count,
  }[key];
  return out.sort(by);
}

export const SORT_LABELS: Record<SortKey, string> = {
  recommended: "Recommended", distance: "Nearest", price: "Lowest price", rating: "Top rated",
};

export function activeFilterCount(f: SearchFilters) {
  return Object.values(f).filter((v) => v !== undefined && v !== false).length;
}
