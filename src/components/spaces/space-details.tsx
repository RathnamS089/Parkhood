import Link from "next/link";
import { ArrowLeft, BadgeCheck, Footprints, KeyRound, ScrollText, ShieldCheck } from "lucide-react";
import { AreaMap } from "@/components/spaces/area-map";
import { BookingCard, type CardSpace, type CardVehicle } from "@/components/spaces/booking-card";
import { Badge } from "@/components/ui/misc";
import { publicEnv } from "@/lib/env";
import { ACCESS_METHODS, FACILITIES, PHOTO_KINDS, PROPERTY_TYPES, WEEKDAYS, listingPhotoUrl } from "@/lib/listing";
import type { PricingRow } from "@/lib/pricing";
import { haversine, walkMinutes, walkingDirectionsUrl } from "@/content/places";
import { LEGAL_DOCS } from "@/content/legal";
import { classList } from "@/lib/fit";
import type { VehicleClass } from "@/types/db";

/** The policy text from the published Cancellation and Refund Policy, so the two never drift. */
function cancellationText(policy: string) {
  const row = LEGAL_DOCS.cancellation.sections.find(([name]) => name.toLowerCase() === policy);
  return row ? `${row[0]}. ${row[1]}` : "";
}

const hm = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  if (h === 24) return "midnight";
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: m ? "2-digit" : undefined, timeZone: "UTC" });
};
const slotText = (s: { start_time: string; end_time: string }) =>
  s.start_time.startsWith("00:00") && s.end_time.startsWith("24:00") ? "Open 24 hours" : `${hm(s.start_time)} – ${hm(s.end_time)}`;

export interface SpaceDetailsProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST row, columns in the migrations
  p: Record<string, any>;
  spaces: CardSpace[];
  images: { id: string; storage_path: string; kind: string; caption: string | null }[];
  facilities: Record<string, unknown> | null;
  pricing: PricingRow & { min_duration_minutes: number; max_duration_minutes: number };
  schedule: { weekday: number; start_time: string; end_time: string }[];
  hostName: string | null;
  vehicles: CardVehicle[];
  initial: { start: string; minutes: number; vehicle: string | null };
  saved: boolean;
  dest: { lat: number; lng: number; label?: string } | null;
  backHref: string;
}

/** A published listing as drivers see it. Only the approximate area is shown. */
export function SpaceDetails({ p, spaces, images, facilities, pricing, schedule, hostName, vehicles, initial, saved, dest, backHref }: SpaceDetailsProps) {
  const distance = dest ? haversine(dest, { lat: p.approx_lat, lng: p.approx_lng }) : null;
  const destLabel = dest?.label;
  const photoUrl = (path: string) => listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, path);
  const facilityList = Object.entries(FACILITIES).filter(([k]) => facilities?.[k]).map(([, v]) => v);
  const classes = [...new Set(spaces.flatMap((s) => s.supported_classes as VehicleClass[]))];
  const byDay = WEEKDAYS.map((label, wd) => ({ label, slots: schedule.filter((s) => s.weekday === wd) }));

  return (
    <div className="grid gap-6">
      <Link href={backHref} className="flex w-fit items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to search
      </Link>

      {/* Photos */}
      {images.length > 0 ? (
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {images.map((img) => (
            <figure key={img.id} className="relative w-[85%] shrink-0 snap-start overflow-hidden rounded-2xl border-2 border-foreground sm:w-[46%]">
              {/* eslint-disable-next-line @next/next/no-img-element -- Supabase storage URL */}
              <img src={photoUrl(img.storage_path)} alt={img.caption ?? PHOTO_KINDS[img.kind as keyof typeof PHOTO_KINDS]} className="aspect-[4/3] w-full object-cover" />
              <figcaption className="absolute bottom-2 left-2 rounded-full bg-night/80 px-2.5 py-0.5 font-mono text-[11px] text-paper">
                {PHOTO_KINDS[img.kind as keyof typeof PHOTO_KINDS]}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <div className="pf-halftone grid h-48 place-items-center rounded-2xl border-2 border-foreground bg-deep font-display text-6xl text-paper/80">P</div>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <div className="grid min-w-0 gap-8">
          <header className="grid gap-2">
            <div className="flex flex-wrap gap-1.5">
              {p.is_demo && <Badge tone="demo">Demo listing</Badge>}
              {p.verified_at && <Badge tone="success"><BadgeCheck className="size-3" /> Verified by ParkFee</Badge>}
              {p.instant_book && <Badge>Instant book</Badge>}
            </div>
            <h1 className="font-display text-4xl uppercase leading-none sm:text-5xl">{p.title}</h1>
            <p className="text-muted-foreground">
              {PROPERTY_TYPES[p.property_type as keyof typeof PROPERTY_TYPES]} in {p.locality ?? "Bengaluru"} · hosted by {hostName ?? "a ParkFee host"}
            </p>
            {distance != null && (
              <p className="flex items-center gap-1.5 text-sm">
                <Footprints className="size-4" /> About {walkMinutes(distance)} min walk to {destLabel ?? "your destination"}
                {dest && <a className="pf-underline ml-1" target="_blank" rel="noreferrer" href={walkingDirectionsUrl({ lat: p.approx_lat, lng: p.approx_lng }, dest)}>Walking route</a>}
              </p>
            )}
          </header>

          {p.description && <section className="grid gap-2"><h2 className="font-display text-2xl uppercase">About</h2><p className="whitespace-pre-line leading-relaxed">{p.description}</p></section>}

          <section className="grid gap-3">
            <h2 className="font-display text-2xl uppercase">Spaces</h2>
            <p className="text-sm text-muted-foreground">Takes {classList(classes)}.</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {spaces.map((s) => (
                <li key={s.id} className="rounded-xl border-2 border-foreground/10 bg-card p-3 text-sm">
                  <p className="font-semibold">{s.label}{s.covered && <span className="ml-2 font-normal text-muted-foreground">covered</span>}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {(s.length_cm / 100).toFixed(1)} m long · {(s.width_cm / 100).toFixed(1)} m wide
                    {s.max_height_cm ? ` · ${(s.max_height_cm / 100).toFixed(1)} m high` : ""}
                    {s.entrance_width_cm ? ` · gate ${(s.entrance_width_cm / 100).toFixed(1)} m` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          {facilityList.length > 0 && (
            <section className="grid gap-3">
              <h2 className="font-display text-2xl uppercase">Facilities</h2>
              <ul className="flex flex-wrap gap-2">
                {facilityList.map((f) => <li key={f} className="flex items-center gap-1.5 rounded-full border-2 border-foreground/15 px-3 py-1 text-sm"><ShieldCheck className="size-3.5 text-pop" /> {f}</li>)}
              </ul>
            </section>
          )}

          <section className="grid gap-3">
            <h2 className="font-display text-2xl uppercase">Where</h2>
            <AreaMap lat={p.approx_lat} lng={p.approx_lng} />
            <p className="text-sm text-muted-foreground">The circle shows the area. The exact address, gate and entry instructions are shared once your booking is confirmed.</p>
          </section>

          <section className="grid gap-3">
            <h2 className="font-display text-2xl uppercase">Hours</h2>
            <dl className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
              {byDay.map(({ label, slots }) => (
                <div key={label} className="contents">
                  <dt className="font-mono text-xs uppercase leading-6 text-muted-foreground">{label}</dt>
                  <dd className="leading-6">{slots.length ? slots.map(slotText).join(", ") : <span className="text-muted-foreground">Closed</span>}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">Times are Bengaluru time. Book at least {p.min_notice_minutes >= 60 ? `${Math.round(p.min_notice_minutes / 60)} h` : `${p.min_notice_minutes} min`} ahead.</p>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-1">
              <h3 className="flex items-center gap-1.5 font-semibold"><KeyRound className="size-4" /> Getting in</h3>
              <p className="text-sm text-muted-foreground">{ACCESS_METHODS[p.access_method as keyof typeof ACCESS_METHODS]}</p>
            </div>
            <div className="grid content-start gap-1">
              <h3 className="flex items-center gap-1.5 font-semibold"><ScrollText className="size-4" /> Cancellation</h3>
              <p className="text-sm text-muted-foreground">{cancellationText(p.cancellation_policy)} <Link href="/legal/cancellation" className="pf-underline">Policy</Link></p>
            </div>
            {p.house_rules && <div className="grid content-start gap-1 sm:col-span-2"><h3 className="font-semibold">House rules</h3><p className="whitespace-pre-line text-sm text-muted-foreground">{p.house_rules}</p></div>}
            {p.restrictions && <div className="grid content-start gap-1 sm:col-span-2"><h3 className="font-semibold">Restrictions</h3><p className="whitespace-pre-line text-sm text-muted-foreground">{p.restrictions}</p></div>}
          </section>
        </div>

        <aside className="lg:sticky lg:top-20">
          <BookingCard
            propertyId={p.id}
            pricing={pricing}
            spaces={spaces}
            vehicles={vehicles}
            initial={initial}
            saved={saved}
            instantBook={p.instant_book}
          />
        </aside>
      </div>
    </div>
  );
}
