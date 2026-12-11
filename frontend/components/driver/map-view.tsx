"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { MapController, MapPadding } from "@/components/explore/leaflet-map";
import { GOOGLE_MAPS_API_KEY, hasGoogleMaps } from "@shared/driver/config";
import type { LatLng } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { MockBadge, Skeleton } from "./ui";

export interface Pin {
  id: string; lat: number; lng: number; label: string; muted?: boolean;
  /** Live activity: booked right now, or free. */
  status?: "free" | "booked";
}
interface Props {
  center: LatLng & { label?: string };
  pins?: Pin[];
  activeId?: string | null;
  onPinClick?: (id: string) => void;
  radiusM?: number;
  areaCircle?: { lat: number; lng: number; radiusM: number };
  zoom?: number;
  className?: string;
  /** Hide the "dev map" label (e.g. on tiny previews that show it elsewhere). */
  compactLabel?: boolean;
  /** Where the "dev map" label sits (classes); top-left by default. */
  labelClassName?: string;
  controllerRef?: RefObject<MapController | null>;
  padding?: MapPadding;
  zoomControl?: boolean;
  /** "3d": the free MapLibre + deck.gl map with 3D buildings (OpenFreeMap tiles, no key). */
  mode?: "2d" | "3d";
}
export type { MapController, MapPadding };

const Map3D = dynamic(() => import("./map-3d"), { ssr: false, loading: () => <Skeleton className="size-full rounded-none" /> });
const Leaflet = dynamic(() => import("@/components/explore/leaflet-map"), { ssr: false, loading: () => <Skeleton className="size-full rounded-none" /> });

/**
 * Google Maps when NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is set, otherwise the
 * OpenStreetMap/Leaflet DEVELOPMENT FALLBACK, labelled as such on the map.
 */
export function MapView(props: Props) {
  return (
    <div className={cn("pf-map relative isolate overflow-hidden", props.className)}>
      {props.mode === "3d" ? <Map3D {...props} className="size-full" /> : hasGoogleMaps ? <GoogleMap {...props} /> : <Leaflet {...props} className="pf-map size-full" />}
      {!hasGoogleMaps && props.mode !== "3d" && (
        <div className={cn("pointer-events-none absolute left-2 top-2 z-[500]", props.labelClassName)}>
          <MockBadge>{props.compactLabel ? "Dev map" : "Dev map · OpenStreetMap"}</MockBadge>
        </div>
      )}
    </div>
  );
}

/* ---------------------------- Google Maps JS ---------------------------- */
type G = { maps: { Map: new (el: HTMLElement, o: object) => GMap; Marker: new (o: object) => GMarker; Circle: new (o: object) => { setMap(m: GMap | null): void }; LatLngBounds: new () => { extend(p: object): void } } };
type GMap = { setCenter(p: object): void; setZoom(z: number): void; getZoom(): number; panTo(p: object): void; panBy(x: number, y: number): void; fitBounds(b: object, pad?: number | object): void };
type GMarker = { setMap(m: GMap | null): void; addListener(e: string, cb: () => void): void; setZIndex(z: number): void; setLabel(l: object): void };

let loader: Promise<G> | null = null;
export function loadGoogle(): Promise<G> {
  const w = window as unknown as { google?: G; __pfGmaps?: () => void };
  if (w.google?.maps) return Promise.resolve(w.google);
  loader ??= new Promise((resolve, reject) => {
    w.__pfGmaps = () => resolve(w.google!);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&v=weekly&loading=async&callback=__pfGmaps`;
    s.async = true;
    s.onerror = () => reject(new Error("Google Maps failed to load"));
    document.head.appendChild(s);
  });
  return loader;
}

function GoogleMap({ center, pins = [], activeId, onPinClick, radiusM, areaCircle, zoom = 15, controllerRef, padding, zoomControl = true }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const padT = padding?.top ?? 48, padR = padding?.right ?? 48, padB = padding?.bottom ?? 48, padL = padding?.left ?? 48;
  const [g, setG] = useState<{ google: G; map: GMap } | null>(null);
  const [failed, setFailed] = useState(false);
  const click = useRef(onPinClick);
  useEffect(() => { click.current = onPinClick; }, [onPinClick]);

  useEffect(() => {
    let alive = true;
    loadGoogle().then((google) => {
      if (!alive || !el.current) return;
      const map = new google.maps.Map(el.current, { center, zoom, disableDefaultUI: true, zoomControl, clickableIcons: false, gestureHandling: "greedy" });
      setG({ google, map });
    }).catch(() => setFailed(true));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- create once
  }, []);

  useEffect(() => {
    if (!g) return;
    const { google, map } = g;
    const objs: { setMap(m: GMap | null): void }[] = [];
    if (areaCircle) {
      objs.push(new google.maps.Circle({ map, center: { lat: areaCircle.lat, lng: areaCircle.lng }, radius: areaCircle.radiusM, strokeColor: "#0f8a5f", fillColor: "#0f8a5f", fillOpacity: 0.15, strokeWeight: 2 }));
    } else {
      objs.push(new google.maps.Marker({ map, position: center, title: center.label ?? "Destination" }));
      if (radiusM) objs.push(new google.maps.Circle({ map, center, radius: radiusM, strokeColor: "#1e2226", strokeOpacity: 0.4, fillOpacity: 0, strokeWeight: 1 }));
    }
    const bounds = new google.maps.LatLngBounds();
    bounds.extend(center);
    for (const p of pins) {
      const m = new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, label: { text: p.label, fontWeight: "600", fontSize: "12px", color: p.id === activeId ? "#ffffff" : "#1e2226" }, opacity: p.muted ? 0.6 : 1, zIndex: p.id === activeId ? 10 : 1 });
      m.addListener("click", () => click.current?.(p.id));
      objs.push(m);
      bounds.extend({ lat: p.lat, lng: p.lng });
    }
    const pad = { top: padT, right: padR, bottom: padB, left: padL };
    const fit = () => {
      if (pins.length && !areaCircle) map.fitBounds(bounds, pad);
      else { map.setCenter(center); map.setZoom(zoom); map.panBy(-(pad.left - pad.right) / 2, -(pad.top - pad.bottom) / 2); }
    };
    fit();
    if (controllerRef) controllerRef.current = {
      zoomIn: () => map.setZoom(map.getZoom() + 1),
      zoomOut: () => map.setZoom(map.getZoom() - 1),
      recenter: fit,
      panTo: (lat, lng) => map.panTo({ lat, lng }),
    };
    return () => objs.forEach((o) => o.setMap(null));
  }, [g, center, pins, activeId, radiusM, areaCircle, zoom, controllerRef, padT, padR, padB, padL]);

  if (failed) return <div className="flex size-full items-center justify-center bg-muted text-sm text-muted-foreground">Map unavailable</div>;
  return <div ref={el} className="size-full" role="region" aria-label="Map" />;
}
