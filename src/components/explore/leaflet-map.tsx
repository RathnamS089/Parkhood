"use client";
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapPin { id: string; lat: number; lng: number; label: string; muted?: boolean }

/**
 * OpenStreetMap via Leaflet: works with no API key. Swap for Google Maps when
 * NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is set (Phase 8 checklist).
 */
export default function LeafletMap({
  center, pins = [], activeId, onPinClick, radiusM, areaCircle, zoom = 15, className,
}: {
  center: { lat: number; lng: number; label?: string };
  pins?: MapPin[];
  activeId?: string | null;
  onPinClick?: (id: string) => void;
  radiusM?: number;
  /** Draw a soft circle instead of a pin (approximate location). */
  areaCircle?: { lat: number; lng: number; radiusM: number };
  zoom?: number;
  className?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const click = useRef(onPinClick);
  const refit = useRef<(() => void) | null>(null);
  useEffect(() => { click.current = onPinClick; }, [onPinClick]);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: true }).setView([center.lat, center.lng], zoom);
    L.control.zoom({ position: "bottomright" }).addTo(map.current);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    // The map may start hidden (mobile list view): re-measure when it gets a size.
    let hidden = el.current.clientWidth === 0;
    const ro = new ResizeObserver(([entry]) => {
      map.current?.invalidateSize({ animate: false });
      const nowHidden = entry.contentRect.width === 0;
      if (hidden && !nowHidden) refit.current?.();
      hidden = nowHidden;
    });
    ro.observe(el.current);
    // Stop any pan/zoom animation first: an animation frame that fires after
    // remove() throws "_leaflet_pos" when the page changes mid-animation.
    return () => { ro.disconnect(); const m = map.current; map.current = null; layer.current = null; refit.current = null; if (m) { m.stop(); m.off(); m.remove(); } };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; updates below
  }, []);

  // Destination, radius and pins.
  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    markers.current.clear();
    if (areaCircle) {
      L.circle([areaCircle.lat, areaCircle.lng], { radius: areaCircle.radiusM, color: "#12b886", weight: 2, fillColor: "#12b886", fillOpacity: 0.18, dashArray: "6 6" }).addTo(g);
    } else {
      L.marker([center.lat, center.lng], {
        icon: L.divIcon({ className: "pf-dest", html: '<span class="pf-dest-dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        keyboard: false, title: center.label ?? "Destination",
      }).addTo(g);
      if (radiusM) L.circle([center.lat, center.lng], { radius: radiusM, color: "#0b1f3f", weight: 1.5, fill: false, dashArray: "4 6", opacity: 0.6 }).addTo(g);
    }
    for (const p of pins) {
      const mk = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: "pf-pin-wrap", html: `<button type="button" class="pf-pin${p.muted ? " is-muted" : ""}" aria-label="${p.label}">${p.label}</button>`, iconSize: undefined as unknown as L.PointExpression, iconAnchor: [28, 34] }),
        riseOnHover: true,
      }).addTo(g);
      mk.on("click", () => click.current?.(p.id));
      markers.current.set(p.id, mk);
    }
    refit.current = () => {
      if (pins.length && !areaCircle) {
        const b = L.latLngBounds(pins.map((p) => [p.lat, p.lng] as [number, number]).concat([[center.lat, center.lng]]));
        m.fitBounds(b, { padding: [48, 48], maxZoom: 16, animate: false });
      } else {
        m.setView([center.lat, center.lng], zoom, { animate: false });
      }
    };
    refit.current();
  }, [center.lat, center.lng, center.label, pins, radiusM, areaCircle, zoom]);

  // Highlight the active pin.
  useEffect(() => {
    for (const [id, mk] of markers.current) {
      const node = mk.getElement()?.querySelector(".pf-pin");
      node?.classList.toggle("is-active", id === activeId);
      if (id === activeId) mk.setZIndexOffset(1000); else mk.setZIndexOffset(0);
    }
  }, [activeId, pins]);

  return <div ref={el} className={className} role="region" aria-label="Map of parking near your destination" />;
}
