"use client";
import Link from "next/link";
import { useState } from "react";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtDateTime, fmtLongDay } from "@shared/driver/lib/time";
import { adminService } from "@/admin/service";
import { Card, ErrorState, Skeleton } from "@/components/driver/ui";
import { AdminHeader, DemoNote, KV, RazorpayStatus, StatRow, ago, inr } from "../bits";

export function AdminOverviewScreen() {
  const [today] = useState(() => Date.now());
  const o = useAsync(() => adminService.overview(), []);
  const d = o.data;
  return (
    <>
      <AdminHeader title="Overview" subtitle={fmtLongDay(today)} />
      <DemoNote />
      {o.error ? <ErrorState message={o.error} onRetry={() => void o.reload()} /> : !d ? <Skeleton className="h-[104px] w-full" /> : (
        <StatRow items={[
          { label: "Listings to review", value: d.pending_listings, href: "/admin/listings", tone: d.pending_listings ? "attention" : undefined },
          { label: "Open disputes", value: d.open_disputes, href: "/admin/disputes", tone: d.open_disputes ? "attention" : undefined },
          { label: "On hold right now", value: d.live.holds, href: "/admin/live" },
          { label: "Waiting in a line", value: d.live.waiting, href: "/admin/live" },
          { label: "Parked now", value: d.live.parked, href: "/admin/live" },
          { label: "Suspended users", value: d.suspended_users, href: "/admin/users" },
        ]} />
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">Money, last 30 days</h2>
            <Link href="/admin/money" className="text-sm font-medium text-accent-text">Commission and payouts</Link>
          </div>
          {!d ? <Skeleton className="mt-4 h-40 w-full" /> : (
            <dl className="mt-2 divide-y divide-border">
              <KV label="Paid bookings">{d.money.bookings}</KV>
              <KV label="Parking fees drivers paid">{inr(d.money.gross_paise)}</KV>
              <KV label="ParkFee revenue (platform fees + 15% commission)"><span className="font-semibold">{inr(d.money.platform_fee_paise + d.money.commission_paise)}</span></KV>
              <KV label="Refunded to drivers">{inr(d.money.refunds_paise)}</KV>
              <KV label="Owed to hosts now">{inr(d.money.payout_due_paise)}</KV>
            </dl>
          )}
        </Card>
        <RazorpayStatus status={d?.razorpay} />
      </div>

      <section className="mt-8" aria-labelledby="recent">
        <h2 id="recent" className="mb-3 text-[20px] font-semibold tracking-[-0.015em]">Recent admin actions</h2>
        <Card className="divide-y divide-border">
          {!d ? <Skeleton className="h-40 w-full" /> : d.recent.length === 0 ? <p className="p-5 text-sm text-muted-foreground">Nothing yet.</p> : d.recent.map((e) => (
            <div key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-3 text-sm">
              <span className="font-medium">{e.action}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{e.target}{e.detail ? ` · ${e.detail}` : ""}</span>
              <span className="text-xs text-muted-foreground" title={fmtDateTime(e.at)}>{e.actor} · {ago(e.at)}</span>
            </div>
          ))}
        </Card>
      </section>
    </>
  );
}
