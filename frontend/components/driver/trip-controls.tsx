"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Clock, Coffee, History, Hospital, Landmark, Loader2, MapPin, Search, ShoppingBag, TrainFront, X } from "lucide-react";
import { RULES, hasGoogleMaps } from "@shared/driver/config";
import { PLACE_CATEGORY_LABEL, VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { addDays, ceilToSlot, fmtTime, formatMinutes, fromIST, istParts, relativeDay } from "@shared/driver/lib/time";
import { placesService, recentSearches } from "@/driver/services";
import type { Place, PlaceCategory, Vehicle, VehicleType } from "@shared/driver/types";
import { VEHICLE_TYPES } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { CarThumb } from "./car3d";
import { VehicleIcon } from "./parking-card";
import { Button, Chip, MockBadge, Select, Sheet } from "./ui";

const CAT_ICON: Record<PlaceCategory, typeof MapPin> = {
  restaurant: Coffee, office: Building2, hospital: Hospital, metro: TrainFront, shopping: ShoppingBag, address: MapPin, landmark: Landmark, area: MapPin,
};
export const SEARCH_CATEGORIES: PlaceCategory[] = ["restaurant", "office", "hospital", "metro", "shopping", "landmark"];

/** Destination search with autocomplete, recent searches and category shortcuts. */
export function DestinationSearch({ value, onSelect, autoFocus, className, placeholder = "Where are you going?" }: {
  value?: string; onSelect: (p: Place) => void; autoFocus?: boolean; className?: string; placeholder?: string;
}) {
  const [q, setQ] = useState(value ?? "");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [category, setCategory] = useState<PlaceCategory | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const recent = useMemo(() => (open ? recentSearches.list() : []), [open]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
  useEffect(() => { setQ(value ?? ""); }, [value]);
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (!term || term === value) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
      setItems(category ? placesService.popular(category) : []); setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    // Network search can answer out of order: only the latest term may update the list.
    let alive = true;
    const t = setTimeout(() => {
      placesService.autocomplete(term)
        .then((r) => { if (alive) { setItems(r); setActive(0); } })
        .catch(() => { if (alive) setError("Search is unavailable. Try again."); })
        .finally(() => { if (alive) setLoading(false); });
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q, open, category, value]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  async function choose(p: Place) {
    setOpen(false);
    setQ(p.name);
    try {
      const resolved = await placesService.resolve(p);
      recentSearches.add(resolved);
      onSelect(resolved);
    } catch {
      setError("Couldn't load that place.");
    }
  }

  const list = items.length ? items : !q.trim() || q === value ? recent.map((r) => r.place) : [];
  const listId = "pf-dest-list";

  return (
    <div ref={boxRef} className={cn("relative", className)}>
      <div className="flex h-14 items-center gap-2 rounded-2xl border border-input bg-card px-4 shadow-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="Destination"
          autoFocus={autoFocus}
          value={q}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setCategory(null); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter" && list[active]) { e.preventDefault(); void choose(list[active]); }
            if (e.key === "Escape") setOpen(false);
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
        {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
        {q && !loading && <button type="button" aria-label="Clear" onClick={() => { setQ(""); setOpen(true); }} className="rounded-full p-1 text-muted-foreground hover:bg-muted"><X className="size-4" /></button>}
      </div>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }} className="absolute inset-x-0 top-16 z-[60] overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
            <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-border p-3">
              {SEARCH_CATEGORIES.map((c) => {
                const Icon = CAT_ICON[c];
                return <Chip key={c} active={category === c} onClick={() => { setCategory(category === c ? null : c); setQ(""); }}><Icon />{PLACE_CATEGORY_LABEL[c]}</Chip>;
              })}
            </div>
            <ul id={listId} role="listbox" aria-label="Suggestions" className="max-h-80 overflow-y-auto py-1">
              {!items.length && list.length > 0 && <li className="px-4 pb-1 pt-2 text-[13px] font-medium text-muted-foreground">Recent</li>}
              {list.map((p, i) => {
                const Icon = items.length ? CAT_ICON[p.category] : History;
                return (
                  <li key={p.id} role="option" aria-selected={i === active}>
                    <button type="button" onMouseEnter={() => setActive(i)} onClick={() => void choose(p)} className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left", i === active && "bg-muted")}>
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Icon className="size-4" /></span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{p.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{PLACE_CATEGORY_LABEL[p.category]}{p.secondary ? ` · ${p.secondary}` : ""}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {!loading && q.trim() && q !== value && !items.length && (
                <li className="px-4 py-6 text-center text-sm text-muted-foreground">{error ?? (hasGoogleMaps ? "No places found." : "Not in the offline place list. Try an area, metro station, hospital or mall.")}</li>
              )}
            </ul>
            {!hasGoogleMaps && <div className="flex items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground"><MockBadge>Dev search</MockBadge>Offline Bengaluru list. Google Places replaces this when a Maps key is set.</div>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------ Time range ------------------------------ */

export function timeOptions(date: string, from: number, count: number) {
  const out: { iso: string; label: string }[] = [];
  const base = fromIST(date).getTime();
  for (let i = 0; i < count; i++) {
    const t = base + i * RULES.slotMinutes * 60_000;
    if (t < from) continue;
    out.push({ iso: new Date(t).toISOString(), label: fmtTime(t) });
  }
  return out;
}

export function TimeRangeButton({ start, end, onClick, className }: { start: string; end: string; onClick: () => void; className?: string }) {
  const mins = (Date.parse(end) - Date.parse(start)) / 60_000;
  const sameDay = istParts(start).date === istParts(end).date;
  return (
    <button type="button" onClick={onClick} className={cn("flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left shadow-card hover:bg-muted/50", className)}>
      <Clock className="size-5 shrink-0 text-accent-text" aria-hidden />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{relativeDay(istParts(start).date)} · {fmtTime(start)} → {sameDay ? "" : `${relativeDay(istParts(end).date)} `}{fmtTime(end)}</span>
        <span className="block text-xs text-muted-foreground">Arrive and leave · {formatMinutes(mins)}</span>
      </span>
    </button>
  );
}

export function TimeRangeSheet({ open, onOpenChange, start, end, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; start: string; end: string; onApply: (s: string, e: string) => void }) {
  const [clock] = useState(() => Date.now());
  const today = istParts(clock).date;
  const [date, setDate] = useState(istParts(start).date);
  const [s, setS] = useState(start);
  const [e, setE] = useState(end);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
  useEffect(() => { if (open) { setDate(istParts(start).date); setS(start); setE(end); } }, [open, start, end]);
  const nowSlot = ceilToSlot(clock, RULES.slotMinutes);
  const starts = timeOptions(date, date === today ? nowSlot : 0, 48);
  const ends = useMemo(() => {
    const out: { iso: string; label: string }[] = [];
    for (let i = 1; i <= 48; i++) {
      const t = Date.parse(s) + i * RULES.slotMinutes * 60_000;
      const nextDay = istParts(t).date !== istParts(s).date;
      out.push({ iso: new Date(t).toISOString(), label: `${fmtTime(t)}${nextDay ? " (next day)" : ""} · ${formatMinutes(i * RULES.slotMinutes)}` });
    }
    return out;
  }, [s]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));

  function pickDate(d: string) {
    setDate(d);
    const tm = istParts(s).time;
    let ns = fromIST(d, tm).getTime();
    if (ns < nowSlot) ns = nowSlot;
    const dur = Date.parse(e) - Date.parse(s);
    setS(new Date(ns).toISOString());
    setE(new Date(ns + dur).toISOString());
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="When do you need parking?" footer={<Button block size="lg" onClick={() => { onApply(s, e); onOpenChange(false); }}>Apply · {formatMinutes((Date.parse(e) - Date.parse(s)) / 60_000)}</Button>}>
      <div className="space-y-5">
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5" role="radiogroup" aria-label="Date">
          {days.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={d === date} onClick={() => pickDate(d)} className={cn("flex w-16 shrink-0 flex-col items-center rounded-2xl border py-2", d === date ? "border-primary bg-primary text-primary-foreground" : "border-border")}>
              <span className="text-xs opacity-80">{relativeDay(d) === "Today" ? "Today" : new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }).format(fromIST(d, "12:00"))}</span>
              <span className="text-lg font-semibold">{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5"><span className="text-sm font-medium">Arrival</span>
            <Select value={s} onChange={(ev) => { const dur = Date.parse(e) - Date.parse(s); setS(ev.target.value); setE(new Date(Date.parse(ev.target.value) + dur).toISOString()); }}>
              {starts.map((o) => <option key={o.iso} value={o.iso}>{o.label}</option>)}
            </Select>
          </label>
          <label className="space-y-1.5"><span className="text-sm font-medium">Departure</span>
            <Select value={e} onChange={(ev) => setE(ev.target.value)}>
              {ends.map((o) => <option key={o.iso} value={o.iso}>{o.label}</option>)}
            </Select>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {[60, 120, 180, 240, 480].map((m) => (
            <Chip key={m} active={Date.parse(e) - Date.parse(s) === m * 60_000} onClick={() => setE(new Date(Date.parse(s) + m * 60_000).toISOString())}>{formatMinutes(m)}</Chip>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Times are in Bengaluru time (IST). Bookings run in {RULES.slotMinutes}-minute steps.</p>
      </div>
    </Sheet>
  );
}

/* ------------------------------ Vehicle pick ------------------------------ */

export function VehicleChips({ vehicles, value, type, onChange }: {
  vehicles: Vehicle[] | undefined; value: string | null; type: VehicleType | null; onChange: (v: { id: string | null; type: VehicleType | null }) => void;
}) {
  if (vehicles && vehicles.length) {
    return (
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" aria-label="Vehicle">
        {vehicles.map((v) => (
          <Chip key={v.id} role="radio" aria-checked={value === v.id} active={value === v.id} onClick={() => onChange({ id: v.id, type: v.type })}>
            <CarThumb vehicle={v} className="-my-1 -ml-1 h-7 w-11" />{v.make && v.model ? `${v.model}` : VEHICLE_LABEL[v.type]} · {v.registration_number.slice(-4)}
          </Chip>
        ))}
      </div>
    );
  }
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" aria-label="Vehicle type">
      {VEHICLE_TYPES.map((t) => (
        <Chip key={t} role="radio" aria-checked={type === t} active={type === t} onClick={() => onChange({ id: null, type: type === t ? null : t })}>
          <VehicleIcon type={t} />{VEHICLE_LABEL[t]}
        </Chip>
      ))}
    </div>
  );
}
