import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FileText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge, Notice } from "@/components/ui/misc";
import { ReviewForm } from "@/components/admin/review-form";
import { requireAdmin } from "@backend/lib/auth";
import { publicEnv } from "@shared/lib/env";
import { ACCESS_METHODS, FACILITIES, PHOTO_KINDS, PROPERTY_TYPES, STATUS_LABEL, WEEKDAYS, hm, listingPhotoUrl } from "@shared/lib/listing";
import { loadListing } from "@backend/lib/listing-data";
import { createClient } from "@backend/lib/supabase/server";
import { formatINR, formatIST } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS, type VehicleClass } from "@shared/types/db";

export const metadata: Metadata = { title: "Review listing" };

export default async function AdminListingPage({ params }: PageProps<"/admin/listings/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const b = await loadListing(supabase, id);
  if (!b) notFound();
  const p = b.property;
  const [{ data: host }, { data: reqs }, { data: audit }] = await Promise.all([
    supabase.from("profiles").select("full_name, phone, created_at").eq("id", p.host_id).maybeSingle(),
    supabase.from("verification_requests").select("*").eq("property_id", id).order("created_at", { ascending: false }),
    supabase.from("audit_logs").select("action, created_at, details, actor_id").eq("entity_type", "property").eq("entity_id", id).order("created_at", { ascending: false }).limit(20),
  ]);
  const docPaths = (reqs ?? []).flatMap((r) => r.document_paths as string[]);
  const signed = docPaths.length
    ? (await supabase.storage.from("verification").createSignedUrls(docPaths, 600)).data ?? []
    : [];
  const st = STATUS_LABEL[p.status];
  const pin = b.priv?.lat != null ? `${b.priv.lat},${b.priv.lng}` : null;

  return (
    <>
      <Link href="/admin/listings" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Queue</Link>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Badge tone={st.tone}>{st.label}</Badge>
        {p.is_demo && <Badge tone="demo">Demo listing</Badge>}
      </div>
      <h1 className="font-display text-5xl font-black leading-[0.9]">{p.title}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">{p.description}</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-2 font-display text-2xl font-extrabold">Photos</h2>
            {b.images.length ? (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {b.images.map((i) => (
                  <li key={i.id} className="relative overflow-hidden rounded-2xl">
                    <a href={listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, i.storage_path)} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, i.storage_path)} alt={PHOTO_KINDS[i.kind as keyof typeof PHOTO_KINDS]} className="aspect-[4/3] w-full object-cover" />
                    </a>
                    <span className="absolute left-2 top-2 rounded-full bg-night/80 px-2 py-0.5 font-mono text-[11px] text-paper">{PHOTO_KINDS[i.kind as keyof typeof PHOTO_KINDS]}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No photos.</p>}
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <Card className="p-4 text-sm">
              <h3 className="mb-2 font-semibold">Location (private)</h3>
              <p>{b.priv?.address_line}</p>
              <p className="text-muted-foreground">{[b.priv?.landmark, p.locality, b.priv?.pincode].filter(Boolean).join(" · ")}</p>
              <p className="mt-1 text-muted-foreground">{PROPERTY_TYPES[p.property_type as keyof typeof PROPERTY_TYPES]}</p>
              {pin && <a className="mt-2 inline-flex items-center gap-1 underline" href={`https://www.google.com/maps/search/?api=1&query=${pin}`} target="_blank" rel="noreferrer">Open pin in Google Maps <ExternalLink className="size-3" /></a>}
            </Card>
            <Card className="p-4 text-sm">
              <h3 className="mb-2 font-semibold">Access</h3>
              <p>{ACCESS_METHODS[p.access_method as keyof typeof ACCESS_METHODS]}</p>
              <p className="mt-1 text-muted-foreground">{b.priv?.entry_instructions}</p>
              <p className="mt-1">Cancellation: {p.cancellation_policy} · {p.instant_book ? "Instant book" : "Request to book"}</p>
            </Card>
            <Card className="p-4 text-sm">
              <h3 className="mb-2 font-semibold">Spaces</h3>
              <ul className="space-y-1">
                {b.spaces.map((s) => (
                  <li key={s.id}>
                    <strong>{s.label}</strong> {s.length_cm}×{s.width_cm} cm{s.entrance_width_cm ? `, gate ${s.entrance_width_cm} cm` : ""}{s.covered ? ", covered" : ""}
                    <span className="block text-muted-foreground">{(s.supported_classes as VehicleClass[]).map((c) => VEHICLE_CLASS_LABELS[c]).join(", ")}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="p-4 text-sm">
              <h3 className="mb-2 font-semibold">Price and hours</h3>
              <p>{b.pricing ? `${formatINR(b.pricing.hourly_paise)} / hour` : "No price"}</p>
              <ul className="mt-1 text-muted-foreground">
                {b.schedule.map((w) => <li key={w.id}>{WEEKDAYS[w.weekday]} {hm(w.start_time)}–{w.end_time.startsWith("24") ? "24:00" : hm(w.end_time)}</li>)}
              </ul>
              <p className="mt-1">{Object.entries(FACILITIES).filter(([k]) => b.facilities?.[k]).map(([, v]) => v).join(", ") || "No facilities ticked"}</p>
            </Card>
          </section>

          <section>
            <h2 className="mb-2 font-display text-2xl font-extrabold">History</h2>
            <ul className="space-y-1 font-mono text-xs">
              {(audit ?? []).map((a, i) => <li key={i}>{formatIST(a.created_at)} · {a.action}{a.details?.notes ? ` · ${a.details.notes}` : ""}</li>)}
            </ul>
          </section>
        </div>

        <aside className="space-y-4">
          <Card className="p-4 text-sm">
            <h3 className="mb-2 font-semibold">Host</h3>
            <p>{host?.full_name ?? "Unknown"}</p>
            <p className="text-muted-foreground">{host?.phone ?? "No phone"} · joined {host ? formatIST(host.created_at, { dateStyle: "medium" }) : "–"}</p>
            <p className="mt-2">Declarations: {p.declared_owner_or_permitted && p.declared_accurate && p.declared_not_public_land ? "all three confirmed" : "incomplete"}</p>
          </Card>
          <Card className="p-4 text-sm">
            <h3 className="mb-2 font-semibold">Documents</h3>
            {signed.length ? (
              <ul className="space-y-1">
                {signed.map((d, i) => d.signedUrl && (
                  <li key={i}><a className="inline-flex items-center gap-1 underline" href={d.signedUrl} target="_blank" rel="noreferrer"><FileText className="size-3.5" /> Document {i + 1}</a></li>
                ))}
              </ul>
            ) : <p className="text-muted-foreground">None attached.</p>}
            <p className="mt-2 text-xs text-muted-foreground">Links expire in 10 minutes.</p>
          </Card>
          {p.status === "pending_verification" ? (
            <Card className="p-4"><ReviewForm id={p.id} /></Card>
          ) : (
            <Notice title={`This listing is ${st.label.toLowerCase()}`}>{p.rejection_reason ?? (p.verified_at ? `Verified ${formatIST(p.verified_at)}` : null)}</Notice>
          )}
        </aside>
      </div>
    </>
  );
}
