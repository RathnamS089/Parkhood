"use client";
import { Download } from "lucide-react";
import { useAsync } from "@/driver/hooks/use-async";
import { CASH_STATUS, VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { fmtDateTime, fmtLongDay, fmtTime } from "@shared/driver/lib/time";
import { bookingService } from "@/driver/services";
import { AppLogo } from "../brand";
import { AppHeader } from "../shell";
import { Button, Card, ErrorState, Skeleton } from "../ui";
import { maskPlate } from "@shared/lib/plates";

export function ReceiptScreen({ id }: { id: string }) {
  const q = useAsync(() => bookingService.get(id), [id]);
  const b = q.data;
  const lines = b ? [
    ["Parking charges", b.parking_fee_paise],
    ...b.extensions.map((e) => [`Extension to ${fmtTime(e.new_ends_at)}`, e.amount_paise] as const),
    ...b.additional_charges.map((c) => [c.label, c.paise] as const),
  ] as [string, number][] : [];
  const total = lines.reduce((a, [, p]) => a + p, 0);
  return (
    <div>
      <div className="print:hidden"><AppHeader title="Receipt" back={`/bookings/${id}`} actions={b && <Button size="sm" variant="outline" onClick={() => window.print()}><Download />Download</Button>} /></div>
      <div className="mx-auto max-w-md px-4 pt-4 print:max-w-none print:p-0">
        {q.error ? <ErrorState message={q.error} /> : !b ? <Skeleton className="h-96" /> : (
          <Card className="space-y-4 p-6 print:border-0 print:shadow-none">
            <div className="flex items-center justify-between"><AppLogo href="/" /><span className="font-mono text-sm">{b.reference}</span></div>
            <p className="rounded-lg border border-dashed border-border p-2 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">{b.cash.status === "received" ? "Paid in cash to the owner" : "Cash on arrival"} · not a tax invoice</p>
            <div className="text-sm">
              <p className="font-semibold">{b.parking.title}</p>
              {b.access && <p className="text-muted-foreground">{b.access.address}</p>}
              <p className="mt-2">{fmtLongDay(b.starts_at)}, {fmtTime(b.starts_at)} – {fmtTime(b.ends_at)}</p>
              <p className="text-muted-foreground">{VEHICLE_LABEL[b.vehicle.type]} · {maskPlate(b.vehicle.registration_number)}</p>
            </div>
            <table className="w-full text-sm"><tbody>
              {lines.map(([l, p]) => <tr key={l}><td className="py-1 text-muted-foreground">{l}</td><td className="py-1 text-right">{formatINR(p)}</td></tr>)}
              <tr className="border-t border-border font-semibold"><td className="pt-2">Total</td><td className="pt-2 text-right">{formatINR(total)}</td></tr>
            </tbody></table>
            <p className="text-xs text-muted-foreground">Cash: {CASH_STATUS[b.cash.status].label}{b.cash.received_at ? ` on ${fmtDateTime(b.cash.received_at)}` : ""} · Paid to {b.owner.first_name}, not to ParkFee · Issued {fmtDateTime(b.server_now)} IST · Amounts in INR</p>
          </Card>
        )}
      </div>
    </div>
  );
}
