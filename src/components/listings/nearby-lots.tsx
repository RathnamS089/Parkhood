"use client";
import { useEffect, useState } from "react";
import { Bike, Car, Check } from "lucide-react";
import { lotFacts } from "@/components/driver/public-lots";
import type { PublicLotsResponse } from "@/driver/services/public-parking";
import { lotLabel, type PublicLot } from "@/lib/osm-parking";
import { cn } from "@/lib/utils";
import type { Pt } from "./location-picker";

const near = (m?: number) => (m == null ? "" : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/**
 * Real parking lots from OpenStreetMap around the pin (or the area searched).
 * If the host's lot is already on the map, one tap puts the pin on it and
 * fills in its name, so they don't have to find it again by hand.
 */
export function NearbyLots({ around, selectedId, onPick }: { around: Pt; selectedId: string | null; onPick: (lot: PublicLot) => void }) {
  const [data, setData] = useState<PublicLotsResponse | null>(null);
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  // Round so small pin drags don't refetch; the route caches per area anyway.
  const lat = Math.round(around.lat * 1000) / 1000, lng = Math.round(around.lng * 1000) / 1000;

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ lat: String(lat), lng: String(lng), radius_m: "800", limit: "6" });
    fetch(`/api/public-parking?${qs}`, { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { data: PublicLotsResponse }) => { if (alive) { setData(j.data); setState("done"); } })
      .catch(() => { if (alive) { setData(null); setState("error"); } });
    return () => { alive = false; };
  }, [lat, lng]);

  if (state === "error" || (state === "done" && !data?.lots.length)) return null;
  return (
    <section aria-labelledby="nearby-lots-title" className="space-y-1.5">
      <p id="nearby-lots-title" className="text-sm font-semibold">Is it one of these lots on the map?</p>
      <p className="text-xs text-muted-foreground">Real parking lots near your pin. Pick yours to move the pin there and use its name.</p>
      {state === "loading" ? (
        <p className="text-xs text-muted-foreground">Looking for lots nearby…</p>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-foreground/15">
          {data!.lots.map((l) => {
            const on = l.id === selectedId;
            return (
              <li key={l.id} className="border-b border-foreground/10 last:border-b-0">
                <button type="button" onClick={() => onPick(l)} aria-pressed={on}
                  className={cn("flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted", on && "bg-muted")}>
                  {l.vehicle === "two_wheeler" ? <Bike aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : <Car aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{lotLabel(l)}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[near(l.distance_m), lotFacts(l)].filter(Boolean).join(" · ")}</span>
                  </span>
                  {on && <Check aria-hidden className="size-4 shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {data && (
        <p className="text-[11px] text-muted-foreground">
          Lot data <a href={data.attribution.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{data.attribution.text}</a>. Only list a lot you own or run.
        </p>
      )}
    </section>
  );
}
