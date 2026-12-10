"use client";

import { useEffect, useRef, useState } from "react";
import { loadGoogle } from "./googleMaps";
import { InlineMessage } from "./ui";

type Point = { lat: number; lng: number };
type Maps = NonNullable<Window["google"]>["maps"];

export function PinMap({ apiKey, point, onPick }: { apiKey: string; point: Point | null; onPick: (point: Point) => void }) {
  const target = useRef<HTMLDivElement>(null);
  const map = useRef<InstanceType<Maps["Map"]> | null>(null);
  const marker = useRef<InstanceType<Maps["Marker"]> | null>(null);
  const current = useRef(point);
  const pick = useRef(onPick);
  const [error, setError] = useState(false);

  useEffect(() => {
    pick.current = onPick;
    current.current = point;
    marker.current?.setPosition(point);
    if (point) map.current?.setCenter(point);
  }, [point?.lat, point?.lng, onPick]);

  useEffect(() => {
    let alive = true;
    let detach: (() => void) | undefined;
    void loadGoogle(apiKey).then(() => {
      if (!alive || !target.current) return;
      const maps = window.google?.maps;
      if (!maps?.Map) throw new Error("Map unavailable");
      map.current = new maps.Map(target.current, {
        center: current.current ?? { lat: 12.9716, lng: 77.5946 },
        zoom: current.current ? 16 : 13,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      marker.current = new maps.Marker({ map: map.current, position: current.current, title: "Parking entrance" });
      const listener = map.current.addListener("click", event => {
        if (event.latLng) pick.current({ lat: Number(event.latLng.lat().toFixed(6)), lng: Number(event.latLng.lng().toFixed(6)) });
      });
      detach = () => listener.remove();
    }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; detach?.(); marker.current?.setMap(null); marker.current = null; map.current = null; };
  }, [apiKey]);

  return error ? <InlineMessage>The interactive map could not load. Enter the coordinates above.</InlineMessage> : <>
    <p className="body-copy">Select the parking entrance on the map.</p>
    <div className="pin-map" ref={target} aria-label="Parking entrance map" />
  </>;
}
