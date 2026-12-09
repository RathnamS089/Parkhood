"use client";
import { useId, useMemo, useRef, useState } from "react";
import { Building2, Crosshair, GraduationCap, Hospital, MapPin, Search, ShoppingBag, TrainFront, X } from "lucide-react";
import { toast } from "sonner";
import { PLACE_KIND_LABEL, searchPlaces, type PlaceKind } from "@/content/places";
import { cn } from "@/lib/utils";

export interface Destination { lat: number; lng: number; label: string }

const ICON: Record<PlaceKind, React.ComponentType<{ className?: string }>> = {
  metro: TrainFront, station: TrainFront, hospital: Hospital, mall: ShoppingBag, office: Building2,
  landmark: MapPin, area: MapPin, college: GraduationCap,
};
const POPULAR = ["JP Nagar Metro", "Jayadeva Institute of Cardiology", "Forum South Bengaluru (Konanakunte)", "Nexus Koramangala (Forum)", "Central Silk Board Metro"];

/** Combobox over the offline Bengaluru place list, plus "use my location". */
export function DestinationSearch({ value, onChange, className }: { value: Destination | null; onChange: (d: Destination) => void; className?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => (q.trim() ? searchPlaces(q) : POPULAR.flatMap((n) => searchPlaces(n, 1))), [q]);

  function choose(i: number) {
    const p = results[i];
    if (!p) return;
    onChange({ lat: p.lat, lng: p.lng, label: p.name });
    setQ(""); setOpen(false); input.current?.blur();
  }
  function locate() {
    if (!navigator.geolocation) return toast.error("Your browser can't share location");
    navigator.geolocation.getCurrentPosition(
      (pos) => { onChange({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: "My location" }); setOpen(false); },
      () => toast.error("Couldn't get your location. Check location permission."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className={cn("relative", className)}>
      <div className="flex h-13 items-center gap-2 rounded-full border-2 border-foreground bg-card pl-5 pr-2 shadow-[4px_4px_0_var(--deep)] focus-within:shadow-[6px_6px_0_var(--pop)] transition-shadow">
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={input} value={q} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          placeholder={value ? value.label : "Metro station, hospital, mall, area…"}
          aria-label="Where are you going?"
          onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); choose(active); }
            else if (e.key === "Escape") setOpen(false);
          }}
          className={cn("h-full min-w-0 flex-1 bg-transparent text-base outline-none", value && !q ? "placeholder:text-foreground placeholder:font-semibold" : "placeholder:text-muted-foreground")}
        />
        {q && <button type="button" aria-label="Clear" onClick={() => setQ("")} className="grid size-8 place-items-center rounded-full hover:bg-muted"><X className="size-4" /></button>}
        <button type="button" onClick={locate} aria-label="Use my location" title="Use my location" className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-90">
          <Crosshair className="size-4" />
        </button>
      </div>
      {open && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-[1100] mt-2 max-h-80 overflow-auto rounded-[22px] border-2 border-foreground bg-card p-1.5 shadow-[6px_6px_0_var(--deep)]">
          {!q.trim() && <li className="px-3 pb-1 pt-2 font-mono text-[11px] text-muted-foreground" role="presentation">Popular around JP Nagar</li>}
          {results.length === 0 && <li className="px-3 py-3 text-sm text-muted-foreground" role="presentation">No match yet. Try a metro station, hospital or area, or use your location.</li>}
          {results.map((p, i) => {
            const Icon = ICON[p.kind];
            return (
              <li key={p.name} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); choose(i); }} onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 text-sm", i === active && "bg-muted")}>
                <Icon className="size-4 shrink-0 text-accent-text" />
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                <span className="font-mono text-[10px] text-muted-foreground">{PLACE_KIND_LABEL[p.kind]}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
