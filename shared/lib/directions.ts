/**
 * Google Maps directions links. Plain https://www.google.com/maps/dir/ URLs
 * (Google's "Maps URLs"), so they need no API key and no billing: on a phone
 * they open the Google Maps app, elsewhere maps.google.com.
 * Docs: https://developers.google.com/maps/documentation/urls/get-started
 */
export interface LatLngLike { lat: number; lng: number }
export type TravelMode = "driving" | "walking" | "two-wheeler" | "transit" | "bicycling";

const coord = (p: LatLngLike) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** Directions to a point. Leave out the origin to start from where the person is. */
export function googleMapsDirectionsUrl(destination: LatLngLike, opts: { origin?: LatLngLike | null; mode?: TravelMode } = {}) {
  const q = new URLSearchParams({ api: "1", destination: coord(destination) });
  if (opts.origin) q.set("origin", coord(opts.origin));
  if (opts.mode) q.set("travelmode", opts.mode);
  // URLSearchParams escapes the comma; Google accepts both, but keep the documented form.
  return `https://www.google.com/maps/dir/?${q.toString().replace(/%2C/g, ",")}`;
}

/** A pin at a point, for checking where something is (not a route). */
export function googleMapsPinUrl(point: LatLngLike) {
  return `https://www.google.com/maps/search/?api=1&query=${coord(point)}`;
}
