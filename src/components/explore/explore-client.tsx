"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { Bookmark, BookmarkCheck, Camera, Car, Footprints, List, Map as MapIcon, ShieldCheck, SlidersHorizontal, Umbrella, Zap } from "lucide-react";
import { toast } from "sonner";
import { DestinationSearch, type Destination } from "@/components/explore/destination-search";
import { WhenPicker } from "@/components/explore/when-picker";
import { Badge, EmptyState, Notice, Skeleton } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/pricing";
import type { SearchResult } from "@/lib/search";
import { cn, formatINR } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS, type VehicleClass } from "@/types/db";

const LeafletMap = dynamic(() => import("@/components/explore/leaflet-map"), {
  ssr: false,
  loading: () => <Skeleton className="size-full rounded-none" />,
});

export interface ExploreVehicle { id: string; label: string; vehicle_class: VehicleClass; is_default: boolean }
export interface Filters { max?: number; covered: boolean; ev: boolean; cctv: boolean; guard: boolean; instant: boolean }
export interface ExploreInitial {
  dest: Destination; start: string; minutes: number; vehicle: string | null; radius: number; filters: Filters;
}

const RADII = [500, 1000, 1500, 2000, 3000];
const PRICE_CAPS = [2000, 4000, 6000, 10000];
const TOGGLES: { key: Exclude<keyof Filters, "max">; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "covered", label: "Covered", icon: Umbrella },
  { key: "ev", label: "EV charging", icon: Zap },
  { key: "cctv", label: "CCTV", icon: Camera },
  { key: "guard", label: "Guard", icon: ShieldCheck },
  { key: "instant", label: "Instant book", icon: Zap },
];
type Sort = "near" | "cheap";

function km(m: number) { return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`; }

export function ExploreClient({ vehicles, savedIds, initial }: { vehicles: ExploreVehicle[]; savedIds: string[]; initial: ExploreInitial }) {
  const reduce = useReducedMotion();
  const [dest, setDest] = useState<Destination>(initial.dest);
  const [start, setStart] = useState(() => new Date(initial.start));
  const [minutes, setMinutes] = useState(initial.minutes);
  const [vehicle, setVehicle] = useState<string | null>(initial.vehicle);
  const [radius, setRadius] = useState(initial.radius);
  const [filters, setFilters] = useState<Filters>(initial.filters);
  const [sort, setSort] = useState<Sort>("near");
  const [view, setView] = useState<"list" | "map">("list");
  const [showFilters, setShowFilters] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [saved, setSaved] = useState(() => new Set(savedIds));
  const cards = useRef(new Map<string, HTMLElement>());

  const end = useMemo(() => new Date(start.getTime() + minutes * 60_000), [start, minutes]);

  const query = useMemo(() => {
    const p = new URLSearchParams({
      lat: dest.lat.toFixed(5), lng: dest.lng.toFixed(5), radius: String(radius),
      start: start.toISOString(), end: end.toISOString(),
    });
    if (vehicle) p.set("vehicle", vehicle);
    if (filters.max) p.set("max", String(filters.max));
    for (const t of TOGGLES) if (filters[t.key]) p.set(t.key, "true");
    return p;
  }, [dest, radius, start, end, vehicle, filters]);

  // Keep the URL shareable without a server round trip.
  useEffect(() => {
    const u = new URLSearchParams(query);
    u.delete("end"); u.set("mins", String(minutes)); u.set("place", dest.label);
    window.history.replaceState(null, "", `/explore?${u}`);
  }, [query, minutes, dest.label]);

  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true); setError(null);
      try {
        const res = await fetch(`/api/search?${query}`, { signal: ctl.signal });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? "Search failed");
        setResults(body.results);
      } catch (e) {
        if ((e as Error).name !== "AbortError") { setError((e as Error).message); setResults(null); }
      } finally {
        if (!ctl.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [query]);

  const sorted = useMemo(() => {
    if (!results) return [];
    const list = [...results];
    if (sort === "cheap") list.sort((a, b) => (a.fee_paise ?? a.hourly_paise) - (b.fee_paise ?? b.hourly_paise));
    return list;
  }, [results, sort]);

  const pins = useMemo(() => sorted.map((r) => ({
    id: r.property_id, lat: r.approx_lat, lng: r.approx_lng,
    label: formatINR(r.fee_paise ?? r.hourly_paise), muted: r.free_spaces === 0,
  })), [sorted]);

  const onPinClick = useCallback((id: string) => {
    setActiveId(id);
    setView("list");
    requestAnimationFrame(() => cards.current.get(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" }));
  }, [reduce]);

  async function toggleSave(id: string) {
    const was = saved.has(id);
    setSaved((s) => { const n = new Set(s); if (was) n.delete(id); else n.add(id); return n; });
    const res = await fetch(`/api/saved/${id}`, { method: was ? "DELETE" : "POST" });
    if (!res.ok) {
      setSaved((s) => { const n = new Set(s); if (was) n.add(id); else n.delete(id); return n; });
      toast.error("Couldn't update saved spaces");
    } else if (!was) toast.success("Saved for later");
  }

  const activeFilters = TOGGLES.filter((t) => filters[t.key]).length + (filters.max ? 1 : 0);
  const detailQs = (id: string) => {
    const p = new URLSearchParams({ start: start.toISOString(), mins: String(minutes), lat: dest.lat.toFixed(5), lng: dest.lng.toFixed(5), place: dest.label });
    if (vehicle) p.set("vehicle", vehicle);
    return `/spaces/${id}?${p}`;
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
      {/* Controls + list */}
      <div className="grid min-w-0 gap-4">
        <section className="pf-ticket grid gap-4 p-4 sm:p-5" aria-label="Search">
          <DestinationSearch value={dest} onChange={(d) => { setDest(d); setActiveId(null); }} />
          <WhenPicker start={start} minutes={minutes} onChange={(s, m) => { setStart(s); setMinutes(m); }} />
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 rounded-full border-2 border-foreground/15 bg-card px-3 py-1.5 text-sm">
              <Car className="size-4" aria-hidden />
              <span className="sr-only">Vehicle</span>
              <select value={vehicle ?? ""} onChange={(e) => setVehicle(e.target.value || null)} className="max-w-48 bg-transparent font-medium outline-none">
                <option value="">Any vehicle</option>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label} · {VEHICLE_CLASS_LABELS[v.vehicle_class]}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 rounded-full border-2 border-foreground/15 bg-card px-3 py-1.5 text-sm">
              <Footprints className="size-4" aria-hidden />
              <span className="sr-only">Distance</span>
              <select value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="bg-transparent font-medium outline-none">
                {RADII.map((r) => <option key={r} value={r}>Within {km(r)}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}
              className={cn("flex items-center gap-2 rounded-full border-2 px-3 py-1.5 text-sm font-medium transition-colors",
                activeFilters ? "border-foreground bg-foreground text-background" : "border-foreground/15 bg-card hover:border-foreground/40")}>
              <SlidersHorizontal className="size-4" aria-hidden /> Filters{activeFilters ? ` · ${activeFilters}` : ""}
            </button>
          </div>
          {showFilters && (
            <div className="grid gap-3 border-t border-dashed border-foreground/20 pt-3">
              <div className="flex flex-wrap gap-2">
                {TOGGLES.map(({ key, label, icon: Icon }) => (
                  <button key={key} type="button" aria-pressed={filters[key]} onClick={() => setFilters((f) => ({ ...f, [key]: !f[key] }))}
                    className={cn("flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-sm transition-colors",
                      filters[key] ? "border-pop bg-pop/15 font-semibold" : "border-foreground/15 hover:border-foreground/40")}>
                    <Icon className="size-3.5" aria-hidden /> {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">Max / hour</span>
                {[undefined, ...PRICE_CAPS].map((c) => (
                  <button key={c ?? "any"} type="button" aria-pressed={filters.max === c} onClick={() => setFilters((f) => ({ ...f, max: c }))}
                    className={cn("rounded-full border-2 px-3 py-1 transition-colors",
                      filters.max === c ? "border-foreground bg-foreground text-background" : "border-foreground/15 hover:border-foreground/40")}>
                    {c ? formatINR(c) : "Any"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="min-w-0 basis-full font-mono text-xs uppercase tracking-wider text-muted-foreground sm:basis-auto" aria-live="polite">
            {loading ? "Searching…" : results ? `${results.length} space${results.length === 1 ? "" : "s"} near ${dest.label}` : ""}
          </p>
          <div className="ml-auto flex items-center gap-2">
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort"
              className="rounded-full border-2 border-foreground/15 bg-card px-3 py-1 text-sm">
              <option value="near">Nearest</option>
              <option value="cheap">Cheapest</option>
            </select>
            <div className="flex rounded-full border-2 border-foreground/15 p-0.5 lg:hidden" role="tablist" aria-label="View">
              {(["list", "map"] as const).map((v) => (
                <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
                  className="relative flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium">
                  {view === v && <motion.span layoutId="explore-view" className="absolute inset-0 rounded-full bg-foreground" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 40 }} />}
                  <span className={cn("relative flex items-center gap-1", view === v && "text-background")}>
                    {v === "list" ? <List className="size-3.5" /> : <MapIcon className="size-3.5" />} {v === "list" ? "List" : "Map"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={cn("grid gap-3", view === "map" && "max-lg:hidden")}>
          {error && <Notice tone="danger" title="Search didn't work">{error}</Notice>}
          {loading && !results && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
          {results && results.length === 0 && !loading && (
            <EmptyState icon={<MapIcon />} title="No spaces match yet"
              description={`Try a wider distance, a different time or fewer filters. ParkFee is starting in JP Nagar, so other areas may have few hosts so far.`}
              action={radius < 3000 ? <Button variant="outline" onClick={() => setRadius(3000)}>Search within 3 km</Button> : undefined} />
          )}
          {sorted.map((r) => (
            <article key={r.property_id} ref={(n) => { if (n) cards.current.set(r.property_id, n); else cards.current.delete(r.property_id); }}
              onMouseEnter={() => setActiveId(r.property_id)}
              className={cn("pf-lift relative grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 rounded-2xl border-2 bg-card p-3 sm:grid-cols-[8rem_minmax(0,1fr)]",
                activeId === r.property_id ? "border-pop" : "border-foreground/10", loading && "opacity-60")}>
              <div className="pf-halftone relative aspect-square overflow-hidden rounded-xl bg-deep">
                {r.cover_url
                  // eslint-disable-next-line @next/next/no-img-element -- Supabase storage URL
                  ? <img src={r.cover_url} alt="" className="size-full object-cover" loading="lazy" />
                  : <span className="absolute inset-0 grid place-items-center font-display text-3xl text-paper/80">P</span>}
                {r.is_demo && <Badge tone="demo" className="absolute left-1.5 top-1.5">Demo</Badge>}
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="min-w-0 font-semibold leading-snug">
                    <Link href={detailQs(r.property_id)} className="after:absolute after:inset-0 hover:underline">{r.title}</Link>
                  </h3>
                  <button type="button" onClick={() => toggleSave(r.property_id)} aria-pressed={saved.has(r.property_id)}
                    aria-label={saved.has(r.property_id) ? "Remove from saved" : "Save"} className="relative z-10 -m-1 rounded-full p-1 hover:bg-muted">
                    {saved.has(r.property_id) ? <BookmarkCheck className="size-5 text-pop" /> : <Bookmark className="size-5" />}
                  </button>
                </div>
                <p className="truncate text-sm text-muted-foreground">{r.locality ?? "Bengaluru"}</p>
                <p className="flex items-center gap-1 text-sm"><Footprints className="size-3.5" aria-hidden /> {r.walk_min} min walk · {km(r.distance_m)}</p>
                <div className="flex flex-wrap gap-1">
                  {r.covered && <Badge>Covered</Badge>}
                  {r.ev_charging && <Badge>EV</Badge>}
                  {r.cctv && <Badge>CCTV</Badge>}
                  {r.security_guard && <Badge>Guard</Badge>}
                  {r.instant_book && <Badge tone="success">Instant</Badge>}
                </div>
                <div className="mt-auto flex items-end justify-between gap-2 pt-1">
                  <p className={cn("text-xs", r.free_spaces ? "text-accent-text" : "text-muted-foreground")}>
                    {r.free_spaces ? `${r.free_spaces} of ${r.fitting_spaces} free` : "Booked for these times"}
                  </p>
                  <p className="text-right leading-tight">
                    {r.fee_paise != null && <span className="block font-display text-xl">{formatINR(r.fee_paise)}</span>}
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {formatINR(r.hourly_paise)}/h{r.fee_paise != null ? ` · ${formatDuration(minutes)}` : ""}
                    </span>
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Map */}
      <div className={cn("pf-map relative h-[65vh] min-h-80 overflow-hidden rounded-2xl border-2 border-foreground lg:sticky lg:top-20 lg:h-[calc(100vh-7rem)]",
        view === "list" && "max-lg:hidden")}>
        <LeafletMap center={dest} pins={pins} activeId={activeId} onPinClick={onPinClick} radiusM={radius} className="size-full" />
        <p className="pointer-events-none absolute left-3 top-3 z-[500] max-w-[70%] rounded-full bg-paper/90 px-3 py-1 font-mono text-[11px] text-ink shadow">
          Pins show the area, not the gate. You get the exact address after booking.
        </p>
      </div>
    </div>
  );
}
