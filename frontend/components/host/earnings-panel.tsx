"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { OwnerEarnings, OwnerEntryStatus, OwnerPayout } from "@shared/owner/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, Notice, Skeleton } from "@/components/ui/misc";
import { formatINR } from "@/lib/utils";
import { ownerApi } from "./owner-api";

const day = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(iso));

const ENTRY: Record<OwnerEntryStatus, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  pending: { label: "Not ready yet", tone: "warning" },
  available: { label: "Ready to pay out", tone: "success" },
  in_payout: { label: "Requested", tone: "neutral" },
  settled: { label: "Paid out", tone: "neutral" },
  reversed: { label: "Refunded", tone: "danger" },
};
const PAYOUT: Record<OwnerPayout["status"], { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  processing: { label: "Being paid", tone: "warning" },
  settled: { label: "Paid", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};

/**
 * The host's ledger: one line per paid booking (fee, ParkFee's commission,
 * refunds, what they keep), the balance, and payout requests. Payouts are
 * records for now: ParkFee pays them by bank transfer and marks them paid.
 */
export function EarningsPanel() {
  const [data, setData] = useState<OwnerEarnings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let live = true;
    ownerApi<OwnerEarnings>("/payouts").then(
      (d) => { if (live) { setData(d); setError(null); } },
      (e) => { if (live) setError(e instanceof Error ? e.message : "Couldn't load your earnings."); },
    );
    return () => { live = false; };
  }, [refresh]);

  async function requestPayout() {
    setBusy(true);
    try {
      await ownerApi("/payouts/requests", {});
      toast.success("Payout requested. ParkFee will send it to your bank account.");
      setRefresh((n) => n + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't request a payout.");
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Notice tone="danger" title="Couldn't load your earnings">{error}</Notice>;
  if (!data) return <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;
  const p = data.payout;
  const open = p.history.some((h) => h.status === "processing");
  return (
    <div className="space-y-6">
      <Notice title="Payouts are recorded, then paid by bank transfer">
        You keep the parking fee less ParkFee&apos;s {p.commissionBps / 100}% commission. Earnings are ready to pay out {p.payoutHoldHours} hours after each stay ends.
        Automatic payouts to your bank need Razorpay Route and identity checks (KYC), which aren&apos;t set up yet, so ParkFee pays each request by hand.
      </Notice>
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Ready to pay out", p.eligiblePaise],
          ["Not ready yet", p.pendingPaise],
          ["Requested", p.inPayoutPaise],
          ["Paid out", p.paidPaise],
        ].map(([label, paise]) => (
          <Card key={label as string} className="p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 font-display text-3xl font-black leading-none">{formatINR(paise as number)}</p>
          </Card>
        ))}
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="font-medium">Request a payout</p>
          <p className="text-sm text-muted-foreground">
            {open ? "Your last request is still being paid. You can ask again once it's done."
              : p.eligiblePaise > 0 ? `${formatINR(p.eligiblePaise)} is ready.` : "Nothing is ready to pay out yet."}
          </p>
        </div>
        <Button loading={busy} disabled={!p.canRequest || busy} onClick={() => void requestPayout()}>Request payout</Button>
      </Card>

      <section className="space-y-2">
        <h2 className="font-display text-2xl font-extrabold">Bookings</h2>
        {data.entries.length ? (
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr><th className="p-3">Booking</th><th className="p-3">Ends</th><th className="p-3 text-right">Parking fee</th><th className="p-3 text-right">Commission</th><th className="p-3 text-right">Refunded</th><th className="p-3 text-right">You keep</th><th className="p-3">Status</th></tr>
              </thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={e.id} className="border-t border-border">
                    <td className="p-3"><span className="font-medium">{e.customerName}</span><span className="block text-xs text-muted-foreground">{e.listingTitle} · {e.reference}</span></td>
                    <td className="p-3">{day(e.at)}</td>
                    <td className="p-3 text-right">{formatINR(e.grossPaise)}</td>
                    <td className="p-3 text-right">{formatINR(e.commissionPaise)}</td>
                    <td className="p-3 text-right">{e.refundPaise ? formatINR(e.refundPaise) : "–"}</td>
                    <td className="p-3 text-right font-semibold">{formatINR(e.grossPaise - e.commissionPaise - e.refundPaise)}</td>
                    <td className="p-3"><Badge tone={ENTRY[e.status].tone}>{ENTRY[e.status].label}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : <EmptyState title="No earnings yet" description="Each paid booking shows up here once it's confirmed." />}
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-2xl font-extrabold">Payouts</h2>
        {p.history.length ? (
          <Card className="divide-y divide-border p-0">
            {p.history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span>{day(h.at)} · {h.bookings} booking{h.bookings === 1 ? "" : "s"}{h.reference ? ` · ref ${h.reference}` : ""}</span>
                <span className="flex items-center gap-2 font-semibold">{formatINR(h.amountPaise)}<Badge tone={PAYOUT[h.status].tone}>{PAYOUT[h.status].label}</Badge></span>
              </div>
            ))}
          </Card>
        ) : <EmptyState title="No payouts yet" />}
      </section>
    </div>
  );
}
