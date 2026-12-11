"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- Google Maps JS is loaded at runtime without type packages. */
import { useEffect, useRef, useState } from "react";
import { Crosshair, Link2, MapPin, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { photonSearch } from "@/lib/photon";
import { cn } from "@/lib/utils";
import type { Place } from "@/driver/types";

export interface Pt { lat: number; lng: number }
const JP_NAGAR: Pt = { lat: 12.9063, lng: 77.5855 };

/** Pull coordinates out of a pasted Google Maps link or "12.9, 77.5" text. */
export function parseCoords(text: string): Pt | null {
  const t = decodeURIComponent(text.trim());
  const pats = [/@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|query|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/];
  for (const re of pats) {
    const m = t.match(re);
    if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
  }
  return null;
}

let mapsPromise: Promise<any> | null = null;
function loadMaps(key: string) {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if ((window as any).google?.maps?.importLibrary) return Promise.resolve((window as any).google);
  mapsPromise ??= new Promise((resolve, reject) => {
    (window as any).__pfMapsReady = () => resolve((window as any).google);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__pfMapsReady`;
    s.async = true;
    s.onerror = () => { mapsPromise = null; reject(new Error("Google Maps failed to load")); };
    document.head.appendChild(s);
  });
  return mapsPromise;
}

/**
 * Find the street or building by name (free OpenStreetMap search, no key),
 * then fine-tune the pin. Picking a result moves the selected pin there.
 */
function AddressSearch({ near, onPick }: { near: Pt; onPick: (p: Place) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Place[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "empty" | "error">("idle");
  useEffect(() => {
    const term = q.trim();
    if (term.length < 3) return;
    let alive = true;
    const t = window.setTimeout(() => {
      setState("loading");
      photonSearch(term, { near, limit: 5 })
        .then((r) => { if (alive) { setItems(r); setState(r.length ? "idle" : "empty"); } })
        .catch(() => { if (alive) { setItems([]); setState("error"); } });
    }, 300);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q, near]);
  const list = q.trim().length >= 3 ? items : [];
  return (
    <div className="space-y-1.5">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your street, building or landmark" className="h-9 pl-9" aria-label="Search for your address" />
      </div>
      {list.length > 0 && (
        <ul className="overflow-hidden rounded-xl border border-foreground/15" aria-label="Address results">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { onPick(p); setQ(""); setItems([]); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-muted">
                <span className="font-medium">{p.name}</span>{p.secondary && <span className="text-muted-foreground"> · {p.secondary}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 3 && state === "empty" && <p className="text-xs text-muted-foreground">No match. Try the area name, then drop the pin yourself.</p>}
      {q.trim().length >= 3 && state === "error" && <p className="text-xs text-muted-foreground">Address search isn't reachable right now. Use your location or paste a map link.</p>}
      <p className="text-[11px] text-muted-foreground">Search results © OpenStreetMap contributors. Check the pin is on the exact spot before you continue.</p>
    </div>
  );
}

export function LocationPicker({
  mapsKey, mapId, value, entrance, onChange, onEntrance,
}: {
  mapsKey?: string;
  mapId?: string;
  value: Pt | null;
  entrance: Pt | null;
  onChange: (p: Pt) => void;
  onEntrance: (p: Pt | null) => void;
}) {
  const [target, setTarget] = useState<"space" | "entrance">("space");
  const [paste, setPaste] = useState("");
  const [mapFailed, setMapFailed] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const markers = useRef<{ space?: any; entrance?: any }>({});
  const targetRef = useRef(target);
  useEffect(() => { targetRef.current = target; }, [target]);
  const cb = useRef({ onChange, onEntrance });
  useEffect(() => { cb.current = { onChange, onEntrance }; }, [onChange, onEntrance]);

  const useMap = Boolean(mapsKey) && !mapFailed;

  useEffect(() => {
    if (!useMap || !el.current || map.current) return;
    let cancelled = false;
    loadMaps(mapsKey!).then(async (g) => {
      if (cancelled || !el.current) return;
      const { Map } = await g.maps.importLibrary("maps");
      await g.maps.importLibrary("marker");
      map.current = new Map(el.current, {
        center: value ?? JP_NAGAR, zoom: value ? 18 : 15, mapId: mapId || "DEMO_MAP_ID",
        streetViewControl: false, mapTypeControl: true, clickableIcons: false, gestureHandling: "greedy",
      });
      map.current.addListener("click", (e: any) => {
        const p = { lat: e.latLng.lat(), lng: e.latLng.lng() };
        if (targetRef.current === "space") cb.current.onChange(p); else cb.current.onEntrance(p);
      });
    }).catch(() => setMapFailed(true));
    return () => { cancelled = true; };
  }, [useMap, mapsKey, mapId, value]);

  // Keep markers in sync with props.
  useEffect(() => {
    const g = (window as any).google;
    if (!map.current || !g?.maps?.marker) return;
    const sync = (k: "space" | "entrance", pos: Pt | null, color: string, label: string) => {
      if (!pos) { if (markers.current[k]) markers.current[k].map = null; markers.current[k] = undefined; return; }
      if (!markers.current[k]) {
        const pin = new g.maps.marker.PinElement({ background: color, borderColor: "#0b1f3f", glyphColor: "#0b1f3f", glyph: label });
        const m = new g.maps.marker.AdvancedMarkerElement({ map: map.current, position: pos, gmpDraggable: true, content: pin.element, title: k });
        m.addListener("dragend", () => {
          const p = { lat: m.position.lat, lng: m.position.lng };
          if (k === "space") cb.current.onChange(p); else cb.current.onEntrance(p);
        });
        markers.current[k] = m;
      } else {
        markers.current[k].position = pos;
      }
    };
    sync("space", value, "#12b886", "P");
    if (value) map.current.panTo(value);
    sync("entrance", entrance, "#f6d365", "E");
  }, [value, entrance]);

  function locate() {
    if (!navigator.geolocation) return toast.error("Your browser can't share location");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (target === "space") onChange(p); else onEntrance(p);
        map.current?.panTo(p);
        map.current?.setZoom(19);
      },
      () => toast.error("Couldn't get your location. Check location permission."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function pickAddress(p: Place) {
    if (target === "space") onChange(p.location); else onEntrance(p.location);
    map.current?.panTo(p.location);
    map.current?.setZoom(19);
  }

  function applyPaste() {
    const p = parseCoords(paste);
    if (!p) return toast.error("Couldn't find coordinates in that. Paste a Google Maps link or '12.90, 77.58'.");
    if (target === "space") onChange(p); else onEntrance(p);
    map.current?.panTo(p);
    setPaste("");
  }

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Which pin to place" className="inline-flex rounded-full bg-muted p-1 text-sm">
        {(["space", "entrance"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={target === k} onClick={() => setTarget(k)}
            className={cn("rounded-full px-4 py-1.5 font-semibold transition-colors", target === k ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
            {k === "space" ? "Parking spot (P)" : "Entrance (E)"}
          </button>
        ))}
      </div>
      {useMap ? (
        <div ref={el} className="h-80 w-full overflow-hidden rounded-[22px] border-2 border-foreground/15 bg-muted" aria-label="Map. Click to place the selected pin." />
      ) : (
        <div className="rounded-[22px] border-2 border-dashed border-foreground/25 p-4 text-sm text-muted-foreground">
          <p className="flex items-center gap-2 font-medium text-foreground"><MapPin className="size-4" /> {mapsKey ? "The map didn't load." : "The map isn't set up yet."}</p>
          <p className="mt-1">Search your address below, stand at the spot and tap “Use my location”, or open Google Maps, long-press the spot and paste the link here.</p>
        </div>
      )}
      <AddressSearch near={value ?? JP_NAGAR} onPick={pickAddress} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={locate}><Crosshair /> Use my location</Button>
        <div className="flex min-w-0 flex-1 gap-2">
          <Input value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste a Google Maps link or coordinates" className="h-9" aria-label="Google Maps link or coordinates" />
          <Button type="button" size="sm" variant="ghost" onClick={applyPaste} disabled={!paste}><Link2 /> Use</Button>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-2 font-mono text-xs">
        <div className="rounded-xl bg-muted p-2"><dt className="text-muted-foreground">Parking spot</dt><dd>{value ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}` : "Not set"}</dd></div>
        <div className="flex items-start justify-between rounded-xl bg-muted p-2">
          <div><dt className="text-muted-foreground">Entrance (optional)</dt><dd>{entrance ? `${entrance.lat.toFixed(5)}, ${entrance.lng.toFixed(5)}` : "Same as spot"}</dd></div>
          {entrance && <button type="button" className="underline" onClick={() => onEntrance(null)}>Clear</button>}
        </div>
      </dl>
    </div>
  );
}
