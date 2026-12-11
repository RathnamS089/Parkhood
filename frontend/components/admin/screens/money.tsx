"use client";
import { useState } from "react";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtShortDate } from "@shared/driver/lib/time";
import { adminService } from "@/admin/service";
import { Badge, Card, ErrorState, MockBadge, Segmented, Skeleton } from "@/components/driver/ui";
import { AdminHeader, DemoNote, RazorpayStatus, StatRow, StatusBadge, inr } from "../bits";

const PERIODS = [{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }] as const;

export function AdminMoneyScreen() {
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const m = useAsync(() => adminService.money(Number(days)), [days]);
  const d = m.data;
  const pct = d ? `${d.commission_bps / 100}%` : "15%";
  return (
    <>
      <AdminHeader title="Commission and payouts" subtitle="Bookings paid in the period, after refunds."
        actions={<Segmented label="Period" size="sm" className="w-64" value={days} onChange={setDays} options={PERIODS.map((p) => ({ value: p.value, label: p.label }))} />} />
      <DemoNote>Other drivers' bookings and last week's payout run are invented; the demo driver's own bookings in this browser count too. The Razorpay card shows this server's real settings.</DemoNote>
      {m.error ? <ErrorState message={m.error} onRetry={() => void m.reload()} /> : !d ? <Skeleton className="h-[104px] w-full" /> : (
        <StatRow items={[
          { label: "Paid bookings", value: d.totals.bookings },
          { label: "Parking fees", value: inr(d.totals.gross_paise) },
          { label: `Commission (${pct})`, value: inr(d.totals.commission_paise) },
          { label: "Platform fees", value: inr(d.totals.platform_fee_paise), hint: `+ ${inr(d.totals.gst_paise)} GST` },
          { label: "Refunds", value: inr(d.totals.refunds_paise) },
          { label: "Owed to hosts", value: inr(d.totals.payout_due_paise), tone: d.totals.payout_due_paise ? "attention" : undefined },
        ]} />
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="hosts">
          <h2 id="hosts" className="mb-3 text-[20px] font-semibold tracking-[-0.015em]">Host payouts</h2>
          <Card className="relative overflow-x-auto">
            <table className="w-full min-w-[740px] text-sm">
              <thead className="text-left text-[13px] text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-4 py-3 font-medium">Host</th>
                  <th className="px-2.5 py-3 text-right font-medium">Bookings</th>
                  <th className="px-2.5 py-3 text-right font-medium">Parking fees</th>
                  <th className="px-2.5 py-3 text-right font-medium">Refunds</th>
                  <th className="px-2.5 py-3 text-right font-medium">Commission</th>
                  <th className="px-2.5 py-3 text-right font-medium">Earned</th>
                  <th className="px-2.5 py-3 text-right font-medium">Paid out</th>
                  <th className="px-2.5 py-3 text-right font-medium">Due</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {!d ? <tr><td colSpan={9} className="p-4"><Skeleton className="h-40 w-full" /></td></tr> : d.hosts.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">No paid bookings in this period.</td></tr>
                ) : d.hosts.map((h) => (
                  <tr key={h.host_id}>
                    <td className="px-4 py-3 font-medium">{h.host_name}{h.suspended && <Badge tone="danger" className="ml-2">Suspended</Badge>}</td>
                    <td className="px-2.5 py-3 text-right">{h.bookings}</td>
                    <td className="px-2.5 py-3 text-right">{inr(h.gross_paise)}</td>
                    <td className="px-2.5 py-3 text-right text-muted-foreground">{h.refunds_paise ? `−${inr(h.refunds_paise)}` : "–"}</td>
                    <td className="px-2.5 py-3 text-right text-muted-foreground">{inr(h.commission_paise)}</td>
                    <td className="px-2.5 py-3 text-right">{inr(h.net_paise)}</td>
                    <td className="px-2.5 py-3 text-right text-muted-foreground">{h.paid_paise ? inr(h.paid_paise) : "–"}</td>
                    <td className="px-2.5 py-3 text-right font-semibold">{inr(h.due_paise)}</td>
                    <td className="px-4 py-3"><StatusBadge status={h.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="mt-2 text-[13px] text-muted-foreground">Earned counts bookings that ended a day ago or more, after refunds and the {pct} commission on what was kept. Payouts are manual until Razorpay Route is enabled.</p>
        </section>
        <div className="self-start xl:mt-[42px]"><RazorpayStatus status={d?.razorpay} /></div>
      </div>

      <section className="mt-8" aria-labelledby="payments">
        <h2 id="payments" className="mb-3 text-[20px] font-semibold tracking-[-0.015em]">Latest payments</h2>
        <Card className="relative overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-3 font-medium">Booking</th>
                <th className="px-3 py-3 font-medium">Driver</th>
                <th className="px-3 py-3 font-medium">Space</th>
                <th className="px-3 py-3 text-right font-medium">Amount</th>
                <th className="px-3 py-3 font-medium">Provider</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {!d ? <tr><td colSpan={7} className="p-4"><Skeleton className="h-40 w-full" /></td></tr> : d.payments.map((p) => (
                <tr key={p.booking_id}>
                  <td className="px-4 py-3 font-medium">{p.reference}</td>
                  <td className="px-3 py-3">{p.driver_name}</td>
                  <td className="max-w-[220px] truncate px-3 py-3 text-muted-foreground">{p.listing_title}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{inr(p.amount_paise)}{p.refunded_paise ? <span className="block text-xs text-muted-foreground">−{inr(p.refunded_paise)}</span> : null}</td>
                  <td className="px-3 py-3">
                    {p.provider === "razorpay" ? <Badge tone="info">Razorpay{p.test_mode ? " test" : ""}</Badge> : <MockBadge>Mock</MockBadge>}
                    {p.payment_id && <code className="mt-0.5 block text-xs text-muted-foreground">{p.payment_id}</code>}
                  </td>
                  <td className="px-3 py-3"><StatusBadge status={p.status} /></td>
                  <td className="px-4 py-3 text-muted-foreground">{fmtShortDate(p.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </>
  );
}
