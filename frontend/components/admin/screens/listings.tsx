"use client";
/* eslint-disable @next/next/no-img-element -- listing photos come from Supabase Storage or local demo files */
import { useState } from "react";
import { ExternalLink, FileText, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { fmtDateTime } from "@shared/driver/lib/time";
import { errorMessage } from "@/driver/services";
import { adminService } from "@/admin/service";
import type { ListingSubmission } from "@shared/admin/types";
import { cn } from "@/lib/utils";
import { Badge, Button, Card, EmptyState, ErrorState, Field, MockBadge, Sheet, Skeleton, Tabs, Textarea } from "@/components/driver/ui";
import { AdminHeader, Check2, DemoNote, KV, StatusBadge, ago, inr, useMediaQuery } from "../bits";

type Tab = "pending" | "reviewed";

export function AdminListingsScreen() {
  const [tab, setTab] = useState<Tab>("pending");
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useAsync(() => adminService.submissions(tab), [tab]);
  const wide = useMediaQuery("(min-width: 1024px)");
  const list = rows.data ?? [];
  const current = list.find((r) => r.id === selected) ?? (wide ? list[0] : undefined);

  function onReviewed(updated: ListingSubmission) {
    toast.success(updated.status === "approved" ? `Approved: ${updated.title}` : `Sent back to ${updated.host.name}`);
    setSelected(null);
    void rows.reload(true);
  }

  return (
    <>
      <AdminHeader title="Listings" subtitle="Check photos, the pin and documents before a space goes live. Oldest first." />
      <DemoNote>The waiting listings are invented, and the photos are map views reused from the demo spaces. In shared mode this queue reads the database and approving publishes the listing.</DemoNote>
      <Tabs label="Listing queue" value={tab} onValueChange={(v) => { setTab(v); setSelected(null); }} className="mb-4 max-w-xs" items={[{ value: "pending", label: "Waiting", count: tab === "pending" ? list.length : undefined }, { value: "reviewed", label: "Reviewed" }]} />
      {rows.error ? <ErrorState message={rows.error} onRetry={() => void rows.reload()} /> : rows.loading && !rows.data ? <Skeleton className="h-72 w-full" /> : list.length === 0 ? (
        <Card><EmptyState icon={<ShieldCheck />} title={tab === "pending" ? "Queue is clear" : "Nothing reviewed yet"} description={tab === "pending" ? "New listings show up here when hosts submit them." : undefined} /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
          <Card className="divide-y divide-border self-start overflow-hidden">
            {list.map((r) => {
              const failing = r.checks.filter((c) => !c.ok).length;
              const on = current?.id === r.id;
              return (
                <button key={r.id} type="button" onClick={() => setSelected(r.id)} aria-current={on ? "true" : undefined}
                  className={cn("flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-field", on && "bg-field")}>
                  <img src={r.photos[0]?.url ?? "/icons/icon-192.png"} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="block truncate text-sm text-muted-foreground">{r.area} · {r.host.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {tab === "pending" ? <>{ago(r.submitted_at)}{failing > 0 ? <Badge tone="warning">{failing} to check</Badge> : <Badge tone="success">Checks pass</Badge>}</> : <StatusBadge status={r.status} />}
                    </span>
                  </span>
                </button>
              );
            })}
          </Card>
          {current && wide && <Card className="self-start p-5"><SubmissionDetail key={current.id} s={current} onReviewed={onReviewed} /></Card>}
        </div>
      )}
      {!wide && (
        <Sheet open={Boolean(current)} onOpenChange={(o) => !o && setSelected(null)} title={current?.title ?? "Listing"}>
          {current && <SubmissionDetail key={current.id} s={current} onReviewed={onReviewed} />}
        </Sheet>
      )}
    </>
  );
}

function SubmissionDetail({ s, onReviewed }: { s: ListingSubmission; onReviewed: (s: ListingSubmission) => void }) {
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = s.status === "pending";

  async function decide(approve: boolean) {
    setBusy(approve ? "approve" : "reject");
    setError(null);
    try {
      onReviewed(await adminService.reviewSubmission(s.id, { approve, notes }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[20px] font-semibold tracking-[-0.015em]">{s.title}</h2>
          <p className="text-sm text-muted-foreground">{s.area} · submitted {fmtDateTime(s.submitted_at)}</p>
        </div>
        <div className="flex items-center gap-2">{s.is_demo && <MockBadge>Demo listing</MockBadge>}<StatusBadge status={s.status} /></div>
      </div>

      {s.photos.length > 0 && (
        <ul className="no-scrollbar mt-4 flex gap-2 overflow-x-auto" aria-label="Photos">
          {s.photos.map((p) => <li key={p.url} className="shrink-0"><img src={p.url} alt={p.alt} className="h-36 w-56 rounded-xl object-cover" /></li>)}
        </ul>
      )}
      {s.review_href && <a href={s.review_href} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent-text">Photos and documents <ExternalLink className="size-3.5" /></a>}

      <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
        <section aria-label="Before you approve">
          <h3 className="mb-2 font-semibold">Checks</h3>
          <ul className="space-y-2">{s.checks.map((c) => <Check2 key={c.label} ok={c.ok}>{c.label}</Check2>)}</ul>
          <h3 className="mb-2 mt-5 font-semibold">Documents</h3>
          {s.documents.length === 0 ? <p className="text-sm text-muted-foreground">None uploaded.</p> : (
            <ul className="space-y-1.5">{s.documents.map((d) => <li key={d.name} className="flex items-center gap-2 text-sm"><FileText className="size-4 text-muted-foreground" />{d.name}</li>)}</ul>
          )}
        </section>
        <dl className="divide-y divide-border">
          <KV label="Host">{s.host.name}{s.host.live_listings ? ` · ${s.host.live_listings} live` : " · first listing"}</KV>
          {s.host.joined_at && <KV label="Joined">{ago(s.host.joined_at)}</KV>}
          {s.address && <KV label="Address">{s.address}</KV>}
          {s.lat != null && s.lng != null && (
            <KV label="Pin">
              <a className="inline-flex items-center gap-1 text-accent-text" href={`https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=19/${s.lat}/${s.lng}`} target="_blank" rel="noreferrer">
                {s.lat.toFixed(5)}, {s.lng.toFixed(5)} <ExternalLink className="size-3.5" />
              </a>
            </KV>
          )}
          {s.hourly_paise != null && <KV label="Price">{inr(s.hourly_paise)}/h</KV>}
          {s.bays != null && <KV label="Bays">{s.bays}</KV>}
          {s.vehicle_types.length > 0 && <KV label="Vehicles">{s.vehicle_types.map((v) => VEHICLE_LABEL[v as keyof typeof VEHICLE_LABEL] ?? v).join(", ")}</KV>}
        </dl>
      </div>

      {pending ? (
        <div className="mt-6 border-t border-border pt-5">
          <Field label="Note to the host" htmlFor={`notes-${s.id}`} optional hint="Needed when you send it back. The host sees it.">
            <Textarea id={`notes-${s.id}`} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Please upload the society's NOC for an apartment bay." />
          </Field>
          {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="outline" loading={busy === "reject"} disabled={busy !== null} onClick={() => void decide(false)}>Send back</Button>
            <Button loading={busy === "approve"} disabled={busy !== null} onClick={() => void decide(true)}>Approve and publish</Button>
          </div>
        </div>
      ) : (
        <p className="mt-6 border-t border-border pt-4 text-sm text-muted-foreground">
          {s.status === "approved" ? "Approved" : "Sent back"} by {s.reviewed_by ?? "an admin"}{s.reviewed_at ? ` · ${fmtDateTime(s.reviewed_at)}` : ""}{s.notes ? `: “${s.notes}”` : ""}
        </p>
      )}
    </div>
  );
}
