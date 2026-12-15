"use client";
import { useState } from "react";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtShortDate } from "@shared/driver/lib/time";
import { adminService } from "@/admin/service";
import { Badge, Card, ErrorState, Segmented, Skeleton } from "@/components/driver/ui";
import { AdminHeader, DemoNote, StatRow, StatusBadge, inr } from "../bits";

const PERIODS = [{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }] as const;

/** Cash on arrival (docs/cash-payments.md): what hosts collected, what's unmarked, and what they say never arrived. */
export function AdminMoneyScreen() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const m = useAsync(() => adminService.money(Number(days)), [days]);
  const d = m.data;
  return (
    <>
      <AdminHeader title="Cash" subtitle="Drivers pay hosts in cash on arrival. ParkFee takes no fee and pays nothing out."
        actions={<Segmented label="Period" size="sm" className="w-64" value={days} onChange={setDays} options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} />} />
      <DemoNote>Other drivers' bookings are invented; the demo driver's own bookings in this browser count too.</DemoNote>
      {m.error ? <ErrorState message={m.error} onRetry={() => void m.reload()} /> : !d ? <Skeleton className="h-[104px] w-full" /> : (
        <StatRow items={[
          { label: "Drivers arrived", value: d.totals.bookings },
          { label: "Cash received", value: inr(d.totals.received_paise) },
          { label: "Not marked yet", value: inr(d.totals.due_paise) },
          { label: "Not received", value: inr(d.totals.not_received_paise), href: "/admin/disputes", tone: d.totals.not_received_paise ? "attention" : undefined },
          { label: "Booked, to come", value: inr(d.totals.upcoming_paise) },
        ]} />
      )}

      <section className="mt-6" aria-labelledby="hosts">
        <h2 id="hosts" className="mb-3 text-[20px] font-semibold tracking-[-0.015em]">By host</h2>
        <Card className="relative overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-3 font-medium">Host</th>
                <th className="px-2.5 py-3 text-right font-medium">Arrivals</th>
                <th className="px-2.5 py-3 text-right font-medium">Received</th>
                <th className="px-2.5 py-3 text-right font-medium">Not marked</th>
                <th className="px-4 py-3 text-right font-medium">Not received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {!d ? <tr><td colSpan={5} className="p-4"><Skeleton className="h-40 w-full" /></td></tr> : d.hosts.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No arrivals in this period.</td></tr>
              ) : d.hosts.map((h) => (
                <tr key={h.host_id}>
                  <td className="px-4 py-3 font-medium">{h.host_name}{h.suspended && <Badge tone="danger" className="ml-2">Suspended</Badge>}</td>
                  <td className="px-2.5 py-3 text-right">{h.bookings}</td>
                  <td className="px-2.5 py-3 text-right">{inr(h.received_paise)}</td>
                  <td className="px-2.5 py-3 text-right text-muted-foreground">{h.due_paise ? inr(h.due_paise) : "–"}</td>
                  <td className={h.not_received_paise ? "px-4 py-3 text-right font-semibold text-destructive" : "px-4 py-3 text-right text-muted-foreground"}>{h.not_received_paise ? inr(h.not_received_paise) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <p className="mt-2 text-[13px] text-muted-foreground">Not marked: the driver has arrived but the host hasn&apos;t tapped Cash received yet. Not received opens a dispute for support to follow up.</p>
      </section>

      <section className="mt-8" aria-labelledby="cash">
        <h2 id="cash" className="mb-3 text-[20px] font-semibold tracking-[-0.015em]">Latest cash</h2>
        <Card className="relative overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-3 font-medium">Booking</th>
                <th className="px-3 py-3 font-medium">Driver</th>
                <th className="px-3 py-3 font-medium">Host</th>
                <th className="px-3 py-3 font-medium">Space</th>
                <th className="px-3 py-3 text-right font-medium">Cash</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!d ? <tr><td colSpan={7} className="p-4"><Skeleton className="h-40 w-full" /></td></tr> : d.cash.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No cash in this period.</td></tr>
              ) : d.cash.map((c) => (
                <tr key={c.booking_id}>
                  <td className="px-4 py-3 font-medium">{c.reference}</td>
                  <td className="px-3 py-3">{c.driver_name}</td>
                  <td className="px-3 py-3">{c.host_name}</td>
                  <td className="max-w-[220px] truncate px-3 py-3 text-muted-foreground">{c.listing_title}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(c.amount_paise)}</td>
                  <td className="px-3 py-3"><StatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtShortDate(c.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </>
  );
}
