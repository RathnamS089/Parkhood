"use client";
import Link from "next/link";
import { useState } from "react";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtDateTime, fmtLongDay } from "@shared/driver/lib/time";
import { adminService } from "@/admin/service";
import { Card, ErrorState, Skeleton } from "@/components/driver/ui";
import { AdminHeader, DemoNote, KV, StatRow, ago, inr } from "../bits";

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
          { label: "Requests waiting", value: d.live.requests, href: "/admin/live" },
          { label: "Waiting in a line", value: d.live.waiting, href: "/admin/live" },
          { label: "Parked now", value: d.live.parked, href: "/admin/live" },
          { label: "Suspended users", value: d.suspended_users, href: "/admin/users" },
        ]} />
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold">Cash, last 30 days</h2>
            <Link href="/admin/money" className="text-sm font-medium text-accent-text">Cash overview</Link>
          </div>
          {!d ? <Skeleton className="mt-4 h-40 w-full" /> : (
            <dl className="mt-2 divide-y divide-border">
              <KV label="Bookings where the driver arrived">{d.money.bookings}</KV>
              <KV label="Cash hosts marked received"><span className="font-semibold">{inr(d.money.received_paise)}</span></KV>
              <KV label="Not marked yet">{inr(d.money.due_paise)}</KV>
              <KV label="Hosts say not received">{inr(d.money.not_received_paise)}</KV>
              <KV label="Booked, cash to come">{inr(d.money.upcoming_paise)}</KV>
            </dl>
          )}
        </Card>
        <Card className="p-5">
          <h2 className="text-[17px] font-semibold">How money works</h2>
          <p className="mt-2 text-sm text-muted-foreground">Drivers pay hosts in cash when they arrive. ParkFee takes no fee and handles no money, so there are no payments, refunds or payouts. A host who says the cash didn&apos;t arrive opens a dispute.</p>
        </Card>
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
