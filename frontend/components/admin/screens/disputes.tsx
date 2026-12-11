"use client";
import { useState } from "react";
import { LifeBuoy, Search } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtDateTime, fmtTime } from "@shared/driver/lib/time";
import { errorMessage } from "@/driver/services";
import { adminService } from "@/admin/service";
import type { AdminBooking, AdminDispute, RefundResult } from "@shared/admin/types";
import { cn } from "@/lib/utils";
import { AffixInput, Badge, Button, Card, EmptyState, ErrorState, Field, Input, MockBadge, Segmented, Sheet, Skeleton, Tabs, Textarea } from "@/components/driver/ui";
import { AdminHeader, DemoNote, KV, StatusBadge, ago, inr, rupeesToPaise, useMediaQuery } from "../bits";

type Tab = "open" | "closed";

const sentLabel = (r: RefundResult) => (r.sent_via === "razorpay_test" ? "Razorpay test refund" : r.sent_via === "razorpay" ? "sent to Razorpay" : r.sent_via === "queued" ? "queued for Razorpay" : "mock, no money moved");

export function AdminDisputesScreen() {
  const [tab, setTab] = useState<Tab>("open");
  const [selected, setSelected] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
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
      <AdminHeader title="Disputes and refunds" subtitle="Problems drivers reported on a booking, oldest first."
        actions={<Button variant="outline" onClick={() => setManual(true)}>Manual refund</Button>} />
      <DemoNote>Reports on the demo driver's own bookings come from this browser (Report a problem on a booking). The others are invented. Refunds on Razorpay test payments go to Razorpay in test mode; everything else is mock.</DemoNote>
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
      <ManualRefund open={manual} onOpenChange={setManual} onRefunded={() => void rows.reload(true)} />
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
      <KV label="Paid">{b.payment ? inr(b.total_paise) : "Not paid"}{b.refunded_paise ? ` · ${inr(b.refunded_paise)} refunded` : ""}</KV>
      {b.payment && (
        <KV label="Payment">
          <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
            {b.payment.provider === "razorpay" ? <Badge tone="info">Razorpay{b.payment.test_mode ? " test" : ""}</Badge> : <MockBadge>Mock</MockBadge>}
            {b.payment.payment_id && <code className="text-[13px]">{b.payment.payment_id}</code>}
          </span>
        </KV>
      )}
    </dl>
  );
}

function DisputeDetail({ d, onDone }: { d: AdminDispute; onDone: (d: AdminDispute, msg: string) => void }) {
  const b = d.booking;
  const closed = d.status === "resolved" || d.status === "rejected";
  const [mode, setMode] = useState<"full" | "parking" | "custom">("full");
  const [custom, setCustom] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const parking = Math.min(b.parking_fee_paise - Math.min(b.refunded_paise, b.parking_fee_paise), b.refundable_paise);
  const amount = mode === "full" ? b.refundable_paise : mode === "parking" ? parking : rupeesToPaise(custom);

  async function act(kind: "investigate" | "refund" | "reject") {
    setBusy(kind);
    setError(null);
    try {
      const out = await adminService.actOnDispute(d.id, kind === "refund" ? { action: "refund", amount_paise: amount, note } : kind === "reject" ? { action: "reject", note } : { action: "investigate", note });
      onDone(out, kind === "refund" ? `Refunded ${inr(amount)} on ${b.reference}` : kind === "reject" ? "Closed without a refund" : "Marked as investigating");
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
          {d.status === "resolved" ? `Refunded ${inr(d.refund_paise ?? 0)}` : "Closed without a refund"}{d.resolved_at ? ` · ${fmtDateTime(d.resolved_at)}` : ""}{d.resolution ? `: “${d.resolution}”` : ""}
        </p>
      ) : (
        <div className="mt-5 space-y-4 border-t border-border pt-5">
          {d.resolution && <p className="text-sm text-muted-foreground">Investigation note: “{d.resolution}”</p>}
          {b.refundable_paise > 0 ? (
            <div className="space-y-3">
              <Segmented label="Refund amount" value={mode} onChange={setMode} options={[
                { value: "full", label: `All ${inr(b.refundable_paise)}` },
                ...(parking > 0 && parking < b.refundable_paise ? [{ value: "parking" as const, label: `Parking fee ${inr(parking)}` }] : []),
                { value: "custom", label: "Other amount" },
              ]} />
              {mode === "custom" && (
                <Field label="Amount" htmlFor={`amt-${d.id}`} hint={`Up to ${inr(b.refundable_paise)}`}>
                  <AffixInput id={`amt-${d.id}`} prefix="₹" inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="0" />
                </Field>
              )}
            </div>
          ) : <p className="text-sm text-muted-foreground">Nothing left to refund on this booking.</p>}
          <Field label="Note to the driver" htmlFor={`note-${d.id}`} hint="Needed to refund or close it. The driver sees it.">
            <Textarea id={`note-${d.id}`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Sorry about the locked gate. We've refunded the parking fee and spoken to the host." />
          </Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {d.status === "open" && <Button variant="ghost" loading={busy === "investigate"} disabled={busy !== null} onClick={() => void act("investigate")}>Mark investigating</Button>}
            <Button variant="outline" loading={busy === "reject"} disabled={busy !== null} onClick={() => void act("reject")}>Close, no refund</Button>
            {b.refundable_paise > 0 && <Button loading={busy === "refund"} disabled={busy !== null || !(amount > 0)} onClick={() => void act("refund")}>Refund {amount > 0 ? inr(amount) : ""}</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

function ManualRefund({ open, onOpenChange, onRefunded }: { open: boolean; onOpenChange: (o: boolean) => void; onRefunded: () => void }) {
  const [ref, setRef] = useState("");
  const [booking, setBooking] = useState<AdminBooking | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset(o: boolean) {
    if (!o) { setRef(""); setBooking(null); setAmount(""); setReason(""); setError(null); }
    onOpenChange(o);
  }
  async function find(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const b = await adminService.findBooking(ref);
      if (!b) setError(`No booking with reference ${ref.trim().toUpperCase()}.`);
      setBooking(b);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!booking) return;
    setBusy(true);
    setError(null);
    try {
      const r = await adminService.manualRefund(booking.id, rupeesToPaise(amount), reason);
      toast.success(`Refunded ${inr(r.refund_paise)} on ${booking.reference} (${sentLabel(r)})`);
      onRefunded();
      reset(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={reset} title="Manual refund" description="Refund part or all of a paid booking, outside a dispute."
      footer={booking ? <Button block loading={busy} disabled={!(rupeesToPaise(amount) > 0)} onClick={() => void submit()}>Refund {rupeesToPaise(amount) > 0 ? inr(rupeesToPaise(amount)) : ""}</Button> : undefined}>
      <form onSubmit={find} className="flex items-end gap-2">
        <Field label="Booking reference" htmlFor="ref" className="flex-1"><Input id="ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="PF-DEMO11" autoComplete="off" /></Field>
        <Button type="submit" variant="outline" disabled={!ref.trim() || busy} aria-label="Find booking"><Search /></Button>
      </form>
      {booking && (
        <div className="mt-4 space-y-4">
          <BookingFacts b={booking} />
          {booking.refundable_paise > 0 ? (
            <>
              <Field label="Amount" htmlFor="m-amount" hint={`Up to ${inr(booking.refundable_paise)}`}>
                <AffixInput id="m-amount" prefix="₹" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
              </Field>
              <Field label="Reason" htmlFor="m-reason" hint="The driver sees it, and it goes in the audit log.">
                <Textarea id="m-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Goodwill refund: host was late opening the gate." />
              </Field>
            </>
          ) : <p className="text-sm text-muted-foreground">Nothing left to refund on this booking.</p>}
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </Sheet>
  );
}
