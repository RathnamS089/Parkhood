"use client";
/**
 * Free 3D map: MapLibre GL with OpenFreeMap's vector tiles (no key, no card;
 * buildings come up as 3D blocks) and a deck.gl overlay (Uber's open-source
 * WebGL layers) that stands each parking space up as a column coloured by
 * whether it's free or booked right now. Price tags are plain HTML markers so
 * they read the same as on the 2D map.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { ColumnLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { MapController, MapPadding } from "@/components/explore/leaflet-map";
import type { LatLng } from "@/driver/types";
import { cn } from "@/lib/utils";
import type { Pin } from "./map-view";

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
// The worker is copied into public/ (scripts/copy-maplibre-worker.mjs): bundlers don't keep it beside the library.
if (typeof window !== "undefined") maplibregl.setWorkerUrl(new URL("/vendor/maplibre/maplibre-gl-worker.mjs", window.location.origin).href);
const PITCH = 58;
const BEARING = -24;
const FREE: [number, number, number] = [16, 150, 100];
const BOOKED: [number, number, number] = [222, 74, 74];
const ACTIVE: [number, number, number] = [20, 24, 28];

interface Props {
  center: LatLng & { label?: string };
  pins?: Pin[];
  activeId?: string | null;
  onPinClick?: (id: string) => void;
  radiusM?: number;
  areaCircle?: { lat: number; lng: number; radiusM: number };
  zoom?: number;
  className?: string;
  controllerRef?: React.RefObject<MapController | null>;
  padding?: MapPadding;
}

export default function Map3D({ center, pins = [], activeId, onPinClick, radiusM, areaCircle, zoom = 15, className, controllerRef, padding }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const overlay = useRef<MapboxOverlay | null>(null);
  const markers = useRef(new Map<string, { m: maplibregl.Marker; btn: HTMLButtonElement }>());
  const click = useRef(onPinClick);
  useEffect(() => { click.current = onPinClick; }, [onPinClick]);
  const pad = { top: padding?.top ?? 40, right: padding?.right ?? 40, bottom: padding?.bottom ?? 40, left: padding?.left ?? 40 };

  const fit = (m: maplibregl.Map, animate: boolean) => {
    const pts = [center, ...pins];
    if (pts.length < 2) { m.easeTo({ center: [center.lng, center.lat], zoom: Math.max(zoom, 15.5), pitch: PITCH, bearing: BEARING, padding: pad, duration: animate ? 600 : 0 }); return; }
    const b = new maplibregl.LngLatBounds();
    pts.forEach((p) => b.extend([p.lng, p.lat]));
    // Extra room at the top for the price tags that stand above each column.
    const cam = m.cameraForBounds(b, { padding: { ...pad, top: pad.top + 56 }, bearing: BEARING, maxZoom: 16.5 });
    if (cam) m.easeTo({ ...cam, zoom: Math.max(14, (cam.zoom ?? 15) - 0.15), pitch: PITCH, bearing: BEARING, duration: animate ? 600 : 0 });
  };

  // Create the map once.
  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({
      container: el.current, style: STYLE, center: [center.lng, center.lat], zoom: Math.max(zoom, 15), pitch: PITCH, bearing: BEARING,
      maxPitch: 75, attributionControl: { compact: true }, canvasContextAttributes: { antialias: true },
    });
    const o = new MapboxOverlay({ interleaved: false, layers: [] });
    m.addControl(o);
    map.current = m; overlay.current = o;
    const tags = markers.current;
    return () => { tags.forEach(({ m: mk }) => mk.remove()); tags.clear(); m.remove(); map.current = null; overlay.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map is created once; later changes are applied below
  }, []);

  // Frame the results whenever they change.
  const key = `${center.lat},${center.lng}|${pins.map((p) => p.id).join(",")}`;
  useEffect(() => {
    const m = map.current; if (!m) return;
    const go = () => fit(m, false);
    if (m.loaded()) go(); else m.once("load", go);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reframe only when the set of places changes
  }, [key]);

  // Price tags.
  useEffect(() => {
    const m = map.current; if (!m) return;
    const seen = new Set<string>();
    for (const p of pins) {
      seen.add(p.id);
      let entry = markers.current.get(p.id);
      if (!entry) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.addEventListener("click", () => click.current?.(p.id));
        const mk = new maplibregl.Marker({ element: btn, anchor: "bottom", offset: [0, -34] }).setLngLat([p.lng, p.lat]).addTo(m);
        entry = { m: mk, btn };
        markers.current.set(p.id, entry);
      }
      entry.m.setLngLat([p.lng, p.lat]);
      entry.btn.className = cn("pf-pin", p.muted && "is-muted", p.status === "booked" && "is-booked", p.id === activeId && "is-active");
      entry.btn.textContent = p.label;
      entry.btn.setAttribute("aria-label", `${p.label}${p.status === "booked" ? ", booked right now" : ""}`);
    }
    markers.current.forEach((v, id) => { if (!seen.has(id)) { v.m.remove(); markers.current.delete(id); } });
  }, [pins, activeId]);

  // deck.gl layers: the search radius, the destination and a column per bookable space (muted pins, like public lots, stay flat).
  useEffect(() => {
    const o = overlay.current; if (!o) return;
    const circle = areaCircle ?? (radiusM ? { ...center, radiusM } : null);
    o.setProps({
      layers: [
        circle && new ScatterplotLayer({
          id: "pf-radius", data: [circle], getPosition: (d: typeof circle) => [d.lng, d.lat], getRadius: (d: typeof circle) => d.radiusM,
          filled: true, stroked: true, getFillColor: [20, 24, 28, 14], getLineColor: [20, 24, 28, 120], lineWidthMinPixels: 1.5,
        }),
        new ScatterplotLayer({
          id: "pf-dest", data: [center], getPosition: (d: LatLng) => [d.lng, d.lat], getRadius: 9, radiusMinPixels: 7,
          getFillColor: [20, 24, 28, 255], stroked: true, getLineColor: [255, 255, 255, 255], lineWidthMinPixels: 3,
        }),
        new ColumnLayer<Pin>({
          id: "pf-spaces", data: pins.filter((p) => !p.muted), diskResolution: 28, radius: 30, extruded: true, pickable: true,
          getPosition: (p) => [p.lng, p.lat],
          getElevation: (p) => (p.status === "booked" ? 90 : 140),
          getFillColor: (p) => (p.id === activeId ? ACTIVE : p.status === "booked" ? BOOKED : FREE),
          material: { ambient: 0.55, diffuse: 0.6, shininess: 24 },
          onClick: (info) => { if (info.object) click.current?.(info.object.id); },
          updateTriggers: { getFillColor: [activeId] },
        }),
      ],
    });
  }, [pins, activeId, center, radiusM, areaCircle]);

  // Glass map buttons drive this map too.
  useEffect(() => {
    if (!controllerRef) return;
    controllerRef.current = {
      zoomIn: () => map.current?.zoomIn(),
      zoomOut: () => map.current?.zoomOut(),
      recenter: () => { if (map.current) fit(map.current, true); },
      panTo: (lat: number, lng: number) => map.current?.easeTo({ center: [lng, lat] }),
    };
    return () => { controllerRef.current = null; };
  });

  return <div ref={el} className={cn("pf-map3d size-full", className)} />;
}
