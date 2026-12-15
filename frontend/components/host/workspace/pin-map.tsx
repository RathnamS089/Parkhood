"use client";
/**
 * Pin picker for a listing's entrance: MapLibre GL with OpenFreeMap's street
 * style (no key, no Google). Click the map or drag the pin; coordinates typed
 * into the form or found with "Use my location" move the pin too.
 */
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import { InlineMessage } from "./ui";

type Point = { lat: number; lng: number };

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const BENGALURU: [number, number] = [77.5946, 12.9716];
const round = (value: number) => Number(value.toFixed(6));

export function PinMap({ point, onPick, onError }: { point: Point | null; onPick: (point: Point) => void; onError?: () => void }) {
  const target = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const placed = useRef(false);
  const latest = useRef(point);
  const pick = useRef(onPick);
  const failed = useRef(onError);
  const [error, setError] = useState(false);
  const lat = point?.lat;
  const lng = point?.lng;

  useEffect(() => {
    latest.current = lat === undefined || lng === undefined ? null : { lat, lng };
    pick.current = onPick;
    failed.current = onError;
  });

  // Create the map once. MapLibre is loaded on demand, so only this step of the wizard carries it.
  useEffect(() => {
    let alive = true;
    void import("maplibre-gl").then(maplibregl => {
      if (!alive || !target.current) return;
      // Bundlers don't keep MapLibre's worker beside it: scripts/copy-maplibre-worker.mjs puts it in public/.
      maplibregl.setWorkerUrl(new URL("/vendor/maplibre/maplibre-gl-worker.mjs", window.location.origin).href);
      const start = latest.current;
      const instance = new maplibregl.Map({
        container: target.current, style: STYLE, center: start ? [start.lng, start.lat] : BENGALURU, zoom: start ? 17 : 11,
        attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false,
      });
      instance.touchZoomRotate.disableRotation();
      instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      const pin = new maplibregl.Marker({ color: "#0e8459", draggable: true });
      if (start) { pin.setLngLat([start.lng, start.lat]).addTo(instance); placed.current = true; }
      pin.on("dragend", () => { const spot = pin.getLngLat(); pick.current({ lat: round(spot.lat), lng: round(spot.lng) }); });
      instance.on("click", event => pick.current({ lat: round(event.lngLat.lat), lng: round(event.lngLat.lng) }));
      map.current = instance;
      marker.current = pin;
    }).catch(() => {
      if (!alive) return;
      setError(true);
      failed.current?.();
    });
    return () => {
      alive = false;
      marker.current?.remove();
      map.current?.remove();
      marker.current = null;
      map.current = null;
      placed.current = false;
    };
  }, []);

  // Follow coordinates that change outside the map, and zoom in so the pin can be placed precisely.
  useEffect(() => {
    const instance = map.current;
    const pin = marker.current;
    if (!instance || !pin || lat === undefined || lng === undefined) return;
    pin.setLngLat([lng, lat]);
    if (!placed.current) { pin.addTo(instance); placed.current = true; }
    if (instance.getZoom() < 16 || !instance.getBounds().contains([lng, lat])) instance.easeTo({ center: [lng, lat], zoom: Math.max(instance.getZoom(), 17), duration: 500 });
  }, [lat, lng]);

  return error ? <InlineMessage>The map couldn’t load. Enter the coordinates below instead.</InlineMessage>
    : <div className="pin-map" ref={target} role="region" aria-label="Map for placing the parking entrance pin" />;
}
