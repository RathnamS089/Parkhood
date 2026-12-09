"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bookmark, BookmarkCheck, Car, Check, Clock, X } from "lucide-react";
import { toast } from "sonner";
import { WhenPicker } from "@/components/explore/when-picker";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/misc";
import { fitIssues, spaceSize, type FitSpace, type FitVehicle } from "@/lib/fit";
import { formatDuration, quotePrice, type PricingRow } from "@/lib/pricing";
import { cn, formatINR } from "@/lib/utils";

export interface CardSpace extends FitSpace { id: string; label: string; covered: boolean }
export interface CardVehicle extends FitVehicle { id: string; label: string }

export function BookingCard({
  propertyId, pricing, spaces, vehicles, initial, saved: savedInitial, instantBook,
}: {
  propertyId: string;
  pricing: PricingRow & { min_duration_minutes: number; max_duration_minutes: number };
  spaces: CardSpace[];
  vehicles: CardVehicle[];
  initial: { start: string; minutes: number; vehicle: string | null };
  saved: boolean;
  instantBook: boolean;
}) {
  const [start, setStart] = useState(() => new Date(initial.start));
  const [minutes, setMinutes] = useState(initial.minutes);
  const [vehicleId, setVehicleId] = useState(initial.vehicle);
  // Availability is tagged with the window it answers, so a stale answer never shows.
  const [avail, setAvail] = useState<{ key: string; free?: Record<string, boolean>; error?: string } | null>(null);
  const [saved, setSaved] = useState(savedInitial);
  const end = useMemo(() => new Date(start.getTime() + minutes * 60_000), [start, minutes]);
  const vehicle = vehicles.find((v) => v.id === vehicleId) ?? null;
  const quote = useMemo(() => quotePrice(pricing, start, end), [pricing, start, end]);

  const windowKey = `${start.toISOString()}/${end.toISOString()}`;
  const free = avail?.key === windowKey ? avail.free ?? null : null;
  const availError = avail?.key === windowKey ? avail.error ?? null : null;

  useEffect(() => {
    const ctl = new AbortController();
    const [s, e] = windowKey.split("/");
    fetch(`/api/spaces/${propertyId}/availability?${new URLSearchParams({ start: s, end: e })}`, { signal: ctl.signal })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? "Couldn't check availability");
        setAvail({ key: windowKey, free: Object.fromEntries((body.spaces as { space_id: string; free: boolean }[]).map((x) => [x.space_id, x.free])) });
      })
      .catch((err: Error) => { if (err.name !== "AbortError") setAvail({ key: windowKey, error: err.message }); });
    return () => ctl.abort();
  }, [propertyId, windowKey]);

  // Keep the URL in step so a shared link opens the same window.
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("start", start.toISOString());
    u.searchParams.set("mins", String(minutes));
    if (vehicleId) u.searchParams.set("vehicle", vehicleId); else u.searchParams.delete("vehicle");
    window.history.replaceState(null, "", u);
  }, [start, minutes, vehicleId]);

  const rows = spaces.map((s) => ({ s, issues: vehicle ? fitIssues(s, vehicle) : [], free: free?.[s.id] }));
  const usable = rows.filter((r) => r.issues.length === 0 && r.free);
  const tooShort = minutes < pricing.min_duration_minutes;
  const tooLong = minutes > pricing.max_duration_minutes;

  async function toggleSave() {
    const was = saved;
    setSaved(!was);
    const res = await fetch(`/api/saved/${propertyId}`, { method: was ? "DELETE" : "POST" });
    if (!res.ok) { setSaved(was); toast.error("Couldn't update saved spaces"); }
    else if (!was) toast.success("Saved for later");
  }

  return (
    <div className="pf-ticket grid gap-4 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <p><span className="font-display text-3xl">{formatINR(pricing.hourly_paise)}</span> <span className="text-sm text-muted-foreground">/ hour</span></p>
        <button type="button" onClick={toggleSave} aria-pressed={saved} className="flex items-center gap-1.5 rounded-full px-2 py-1 text-sm font-medium hover:bg-muted">
          {saved ? <BookmarkCheck className="size-4 text-pop" /> : <Bookmark className="size-4" />} {saved ? "Saved" : "Save"}
        </button>
      </div>

      <WhenPicker start={start} minutes={minutes} onChange={(s, m) => { setStart(s); setMinutes(m); }} />

      {vehicles.length > 0 ? (
        <label className="flex items-center gap-2 rounded-full border-2 border-foreground/15 bg-card px-3 py-1.5 text-sm">
          <Car className="size-4" aria-hidden /><span className="sr-only">Vehicle</span>
          <select value={vehicleId ?? ""} onChange={(e) => setVehicleId(e.target.value || null)} className="w-full bg-transparent font-medium outline-none">
            <option value="">Any vehicle</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>
      ) : (
        <p className="text-sm text-muted-foreground"><Link href="/vehicles" className="pf-underline">Add your vehicle</Link> to check it fits.</p>
      )}

      <ul className="grid gap-2" aria-label="Spaces">
        {rows.map(({ s, issues, free: f }) => (
          <li key={s.id} className={cn("rounded-xl border-2 p-3 text-sm", issues.length === 0 && f ? "border-pop/60" : "border-foreground/10")}>
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">{s.label}<span className="ml-2 font-normal text-muted-foreground">{spaceSize(s)}{s.covered ? " · covered" : ""}</span></p>
              {f == null && !availError ? <Skeleton className="h-4 w-14" />
                : f ? <span className="font-mono text-[11px] uppercase text-accent-text">Free</span>
                : <span className="font-mono text-[11px] uppercase text-muted-foreground">Taken</span>}
            </div>
            {vehicle && (issues.length === 0
              ? <p className="mt-1 flex items-center gap-1 text-accent-text"><Check className="size-3.5" /> Your {vehicle.label} fits</p>
              : issues.map((i) => <p key={i} className="mt-1 flex items-center gap-1 text-red-700 dark:text-red-300"><X className="size-3.5 shrink-0" /> {i}</p>))}
          </li>
        ))}
      </ul>
      {availError && <Notice tone="warning" title="Availability unknown">{availError}</Notice>}

      <div className="grid gap-1 border-t border-dashed border-foreground/20 pt-3 text-sm">
        {quote.lines.length > 1 && quote.lines.map((l, i) => (
          <p key={i} className="flex justify-between gap-3"><span className="text-muted-foreground">{l.label}</span><span>{formatINR(l.paise)}</span></p>
        ))}
        <p className="flex justify-between gap-3 font-semibold"><span>Parking fee · {formatDuration(quote.minutes)}</span><span>{formatINR(quote.feePaise)}</span></p>
        <p className="text-xs text-muted-foreground">A small service fee and GST are added at checkout.</p>
      </div>

      {tooShort && <Notice tone="warning" title={`Minimum stay here is ${formatDuration(pricing.min_duration_minutes)}`} />}
      {tooLong && <Notice tone="warning" title={`Maximum stay here is ${formatDuration(pricing.max_duration_minutes)}`} />}

      <Button variant="accent" size="lg" disabled>
        <Clock /> {instantBook ? "Book" : "Request to book"} · opens soon
      </Button>
      <p className="-mt-2 text-center text-xs text-muted-foreground">
        {free == null ? "Checking spaces…" : usable.length ? `${usable.length} space${usable.length === 1 ? "" : "s"} ready for you. Online booking and payment are being switched on next.` : "No space fits these times and vehicle. Try other times."}
      </p>
    </div>
  );
}
