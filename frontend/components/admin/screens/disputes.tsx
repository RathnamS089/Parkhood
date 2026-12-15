"use client";
import { useState } from "react";
import { LifeBuoy } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtDateTime, fmtTime } from "@shared/driver/lib/time";
import { errorMessage } from "@/driver/services";
import { adminService } from "@/admin/service";
import type { AdminBooking, AdminDispute } from "@shared/admin/types";
import { cn } from "@/lib/utils";
import { Button, Card, EmptyState, ErrorState, Field, Sheet, Skeleton, Tabs, Textarea } from "@/components/driver/ui";
import { AdminHeader, DemoNote, KV, StatusBadge, ago, inr, useMediaQuery } from "../bits";

type Tab = "open" | "closed";

export function AdminDisputesScreen() {
  const [tab, setTab] = useState<Tab>("open");
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useAsync(() => adminService.disputes(tab), [tab]);
  const wide = useMediaQuery("(min-width: 1024px)");
  const list = rows.data ?? [];
  const current = list.find((r) => r.id === selected) ?? (wide ? list[0] : undefined);

  function onDone(d: AdminDispute, msg: string) {
    toast.success(msg);
    if (d.status === "resolved" || d.status === "rejected") setSelected(null);
    void rows.reload(true);
  }

  return (
    <>
      <AdminHeader title="Disputes" subtitle="Problems drivers reported on a booking, and cash hosts say they didn't get. Oldest first." />
      <DemoNote>Reports on the demo driver's own bookings come from this browser (Report a problem on a booking, or a host marking cash as not received in Host mode). The others are invented. Drivers pay hosts in cash, so there is nothing to refund: follow up and record what happened.</DemoNote>
      <Tabs label="Dispute queue" value={tab} onValueChange={(v) => { setTab(v); setSelected(null); }} className="mb-4 max-w-xs" items={[{ value: "open", label: "Open", count: tab === "open" ? list.length : undefined }, { value: "closed", label: "Closed" }]} />
      {rows.error ? <ErrorState message={rows.error} onRetry={() => void rows.reload()} /> : rows.loading && !rows.data ? <Skeleton className="h-72 w-full" /> : list.length === 0 ? (
        <Card><EmptyState icon={<LifeBuoy />} title={tab === "open" ? "No open disputes" : "Nothing closed yet"} /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
          <Card className="divide-y divide-border self-start overflow-hidden">
            {list.map((d) => {
              const on = current?.id === d.id;
              return (
                <button key={d.id} type="button" onClick={() => setSelected(d.id)} aria-current={on ? "true" : undefined}
                  className={cn("block w-full px-4 py-3.5 text-left transition-colors hover:bg-field", on && "bg-field")}>
                  <span className="flex items-center justify-between gap-2"><span className="font-medium">{d.category}</span><StatusBadge status={d.status} /></span>
                  <span className="mt-0.5 block truncate text-sm text-muted-foreground">{d.booking.reference} · {d.raised_by} · {d.booking.listing_title}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{ago(d.raised_at)}</span>
                </button>
              );
            })}
          </Card>
          {current && wide && <Card className="self-start p-5"><DisputeDetail key={current.id} d={current} onDone={onDone} /></Card>}
        </div>
      )}
      {!wide && (
        <Sheet open={Boolean(current)} onOpenChange={(o) => !o && setSelected(null)} title={current?.category ?? "Dispute"}>
          {current && <DisputeDetail key={current.id} d={current} onDone={onDone} />}
        </Sheet>
      )}
    </>
  );
}

export function BookingFacts({ b }: { b: AdminBooking }) {
  return (
    <dl className="divide-y divide-border">
      <KV label="Booking">{b.reference} <StatusBadge status={b.status} /></KV>
      <KV label="Space">{b.listing_title} · host {b.host_name}</KV>
      <KV label="Driver">{b.driver_name}</KV>
      <KV label="When">{fmtDateTime(b.starts_at)}–{fmtTime(b.ends_at)}</KV>
      <KV label="Cash on arrival">{inr(b.cash.amount_paise)} <StatusBadge status={b.cash.status} /></KV>
      {b.cash.received_at && <KV label="Marked received">{fmtDateTime(b.cash.received_at)}</KV>}
      {b.cash.reported_at && <KV label="Reported not received">{fmtDateTime(b.cash.reported_at)}</KV>}
    </dl>
  );
}

function DisputeDetail({ d, onDone }: { d: AdminDispute; onDone: (d: AdminDispute, msg: string) => void }) {
  const b = d.booking;
  const closed = d.status === "resolved" || d.status === "rejected";
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(kind: "investigate" | "resolve" | "reject") {
    setBusy(kind);
    setError(null);
    try {
      const out = await adminService.actOnDispute(d.id, kind === "investigate" ? { action: "investigate", note } : { action: kind, note });
      onDone(out, kind === "resolve" ? `Resolved ${b.reference}` : kind === "reject" ? "Closed" : "Marked as investigating");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.015em]">{d.category}</h2>
          <p className="text-sm text-muted-foreground">Reported by {d.raised_by} · {fmtDateTime(d.raised_at)}</p>
        </div>
        <StatusBadge status={d.status} />
      </div>
      <blockquote className="mt-4 rounded-xl bg-field px-4 py-3 text-[15px]">{d.message}</blockquote>
      <div className="mt-4"><BookingFacts b={b} /></div>

      {closed ? (
        <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">
          {d.status === "resolved" ? "Resolved" : "Closed"}{d.resolved_at ? ` · ${fmtDateTime(d.resolved_at)}` : ""}{d.resolution ? `: “${d.resolution}”` : ""}
        </p>
      ) : (
        <div className="mt-5 space-y-4 border-t border-border pt-5">
          {d.resolution && <p className="text-sm text-muted-foreground">Investigation note: “{d.resolution}”</p>}
          <Field label="Note" htmlFor={`note-${d.id}`} hint="Needed to resolve or close it. The driver sees it.">
            <Textarea id={`note-${d.id}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Spoke to both. The driver paid the host's family member at the gate; the host confirmed." />
          </Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {d.status === "open" && <Button variant="ghost" loading={busy === "investigate"} disabled={busy !== null} onClick={() => void act("investigate")}>Mark investigating</Button>}
            <Button variant="outline" loading={busy === "reject"} disabled={busy !== null} onClick={() => void act("reject")}>Close</Button>
            <Button loading={busy === "resolve"} disabled={busy !== null} onClick={() => void act("resolve")}>Resolve</Button>
          </div>
        </div>
      )}
    </div>
  );
}
