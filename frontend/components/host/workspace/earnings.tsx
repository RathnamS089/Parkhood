"use client";

import Link from "next/link";
import { ReceiptText } from "lucide-react";
import { useState } from "react";
import {
  chartDays, collectNow, entriesBetween, formatDate, formatTime, localDate, money, monthOffset, totalCollected, totalDue, totalNotReceived, weekStart, type Entry, type Workspace,
} from "@shared/owner/domain";
import { isMock } from "@/host/services";
import { Badge, EarningsChart, EmptyState, Field, InlineMessage, PageTitle, SectionTitle } from "./ui";

const filters = ["Today", "This week", "This month", "Custom range"] as const;
type Filter = (typeof filters)[number];

function usePeriod() {
  const today = localDate();
  const [period, setPeriod] = useState<Filter>("This month");
  const [start, setStart] = useState(monthOffset(today, 0));
  const [end, setEnd] = useState(today);
  const from = period === "Today" ? today : period === "This week" ? weekStart(today) : period === "This month" ? monthOffset(today, 0) : start;
  const to = period === "Custom range" ? end : today;
  const valid = Boolean(from && to && from <= to);
  return { period, setPeriod, start, setStart, end, setEnd, from, to, valid };
}

function PeriodFilter({ state }: { state: ReturnType<typeof usePeriod> }) {
  return <div className="period-filter">
    <div className="segmented" aria-label="Earnings period">{filters.map(filter => <button key={filter} aria-pressed={state.period === filter}
      className={state.period === filter ? "selected" : ""} onClick={() => state.setPeriod(filter)}>{filter}</button>)}</div>
    {state.period === "Custom range" && <div className="form-grid date-filter"><Field label="From"><input type="date" value={state.start} onChange={event => state.setStart(event.target.value)} /></Field>
      <Field label="To"><input type="date" value={state.end} onChange={event => state.setEnd(event.target.value)} /></Field></div>}
    {!state.valid && <InlineMessage type="error">Select both dates with the end date on or after the start.</InlineMessage>}
  </div>;
}

/**
 * Earnings, paid in cash: drivers hand the owner the parking fee on arrival
 * and the owner marks it received (docs/cash-payments.md). ParkFee takes no
 * cut and pays nothing out, so this is a ledger of cash, not a balance.
 */
export function Revenue({ data }: { data: Workspace }) {
  const range = usePeriod();
  const selected = range.valid ? entriesBetween(data.entries, range.from, range.to) : [];
  const today = localDate();
  const sums = [
    ["Today", totalCollected(entriesBetween(data.entries, today, today))],
    ["This week", totalCollected(entriesBetween(data.entries, weekStart(today), today))],
    ["All time", totalCollected(data.entries)],
  ] as const;
  const toCollect = data.bookings.filter(collectNow);
  const notReceived = data.entries.filter(entry => entry.status === "not_received");
  return <>
    <PageTitle title="Earnings" subtitle="Cash you collected from drivers. You keep all of it: ParkFee takes no fee and pays nothing out." />
    {isMock && <InlineMessage>Demo bookings and cash. All amounts are sample data.</InlineMessage>}
    <div className="stat-strip">{sums.map(([label, amount]) => <div className="stat" key={label}><span className="stat-label">{label}</span><strong className="stat-value">{money(amount)}</strong></div>)}</div>
    <div className="dashboard-grid">
      <section className="card detail-card earnings-chart">
        <SectionTitle title="Cash collected by day" />
        <PeriodFilter state={range} />
        <div className="chart-total"><strong>{money(totalCollected(selected))}</strong>{range.valid && <span>{range.period === "Custom range" ? "in this range" : range.period.toLowerCase()}</span>}</div>
        {range.valid && <EarningsChart data={chartDays(selected, range.from, range.to)} height={250} />}
      </section>
      <aside className="card detail-card action-card">
        <SectionTitle title="Cash" />
        <BalanceLine label="To collect now" amount={totalDue(data.entries)} />
        <BalanceLine label="Collected" amount={totalCollected(data.entries)} />
        {!!notReceived.length && <BalanceLine label="Reported not received" amount={totalNotReceived(data.entries)} />}
        {toCollect.length ? <ul className="cash-due-list">{toCollect.map(booking => <li key={booking.id}>
          <Link href={"/host/bookings/" + booking.id}><strong>{booking.customer.name}</strong><span>{booking.checkedInAt ? "Arrived " + formatTime(booking.checkedInAt) : formatDate(booking.startsAt)}</span></Link>
          <strong>{money(booking.cash.amountPaise)}</strong></li>)}</ul>
          : <p className="body-copy">Nothing to collect right now. When a driver checks in you get a notification to collect their cash.</p>}
        {!!notReceived.length && <p className="body-copy">ParkFee support follows up on cash you reported as not received.</p>}
      </aside>
    </div>
    <section className="card detail-card transactions-card"><SectionTitle title="Latest cash" href="/host/transactions" linkLabel="All cash" />
      <TransactionList data={data} entries={selected.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)} />
    </section>
  </>;
}

function BalanceLine({ label, amount }: { label: string; amount: number }) {
  return <div className="balance-line"><span>{label}</span><strong>{money(amount)}</strong></div>;
}

const entryLabels: Record<Entry["status"], string> = { due: "To collect", received: "Collected", not_received: "Not received" };
const entryTones: Record<Entry["status"], "green" | "amber" | "red"> = { due: "amber", received: "green", not_received: "red" };

function TransactionList({ data, entries }: { data: Workspace; entries: Entry[] }) {
  if (!entries.length) return <EmptyState title="No cash in this period" icon={<ReceiptText size={21} />} />;
  return <div className="table-scroll"><table className="owner-table"><thead><tr><th scope="col">Booking</th><th scope="col">Date</th>
    <th scope="col" className="num">Cash</th><th scope="col">Status</th></tr></thead>
    <tbody>{entries.map(item => {
      const booking = data.bookings.find(entry => entry.id === item.bookingId);
      const space = data.listings.find(entry => entry.id === item.listingId);
      return <tr key={item.id}><td><Link href={"/host/bookings/" + item.bookingId}>{booking?.customer.name ?? item.description}<small>{[space?.title, item.reference].filter(Boolean).join(" · ")}</small></Link></td>
        <td>{formatDate(item.at)}</td><td className="num"><strong>{money(item.amountPaise)}</strong></td>
        <td><Badge tone={entryTones[item.status] ?? "neutral"}>{entryLabels[item.status] ?? item.status}</Badge></td></tr>;
    })}</tbody></table></div>;
}

export function Transactions({ data }: { data: Workspace }) {
  const state = usePeriod();
  const filtered = state.valid ? entriesBetween(data.entries, state.from, state.to).sort((a, b) => b.at.localeCompare(a.at)) : [];
  return <>
    <PageTitle title="Cash" back={{ href: "/host/revenue", label: "Earnings" }} />
    <section className="card detail-card"><PeriodFilter state={state} /><TransactionList data={data} entries={filtered} /></section>
  </>;
}
